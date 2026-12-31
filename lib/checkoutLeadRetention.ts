import CheckoutLead from '@/lib/models/CheckoutLead';

/**
 * Checkout Lead Auto-Retention Policy
 * - Completed leads (marked completed by admin): retained for 30 days from `completedAt`, then auto-deleted.
 * - Uncompleted leads (not marked completed):    retained for 60 days (2 months) from `createdAt`, then auto-deleted.
 *
 * SAFETY: This module ONLY operates on the `CheckoutLead` collection.
 * Real customer orders (`Order`), customers (`Customer`), and products (`Product`) are NEVER touched.
 */
export const COMPLETED_LEAD_RETENTION_DAYS = 30;
export const UNCOMPLETED_LEAD_RETENTION_DAYS = 60;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const COMPLETED_LEAD_RETENTION_MS = COMPLETED_LEAD_RETENTION_DAYS * DAY_MS;
export const UNCOMPLETED_LEAD_RETENTION_MS = UNCOMPLETED_LEAD_RETENTION_DAYS * DAY_MS;

function toValidDate(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export interface LeadExpiryInput {
  isCompleted?: boolean | null;
  completedAt?: Date | string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

/**
 * Computes the exact automatic expiration timestamp (`expiresAt`) for a checkout lead.
 * - Completed   -> `completedAt` (fallback `updatedAt` || `createdAt` || `now`) + 30 days
 * - Uncompleted -> `createdAt` (fallback `now`) + 60 days
 */
export function computeCheckoutLeadExpiresAt(
  lead: LeadExpiryInput,
  now: Date = new Date()
): Date {
  if (lead?.isCompleted === true) {
    const anchor =
      toValidDate(lead.completedAt) ||
      toValidDate(lead.updatedAt) ||
      toValidDate(lead.createdAt) ||
      now;
    return new Date(anchor.getTime() + COMPLETED_LEAD_RETENTION_MS);
  }

  const anchor = toValidDate(lead?.createdAt) || now;
  return new Date(anchor.getTime() + UNCOMPLETED_LEAD_RETENTION_MS);
}

/**
 * Pure check mirroring the MongoDB deletion predicate (useful for unit verification and UI guards).
 */
export function isCheckoutLeadExpired(
  lead: LeadExpiryInput,
  now: Date = new Date()
): boolean {
  const nowMs = now.getTime();
  const completedCutoffMs = nowMs - COMPLETED_LEAD_RETENTION_MS;
  const uncompletedCutoffMs = nowMs - UNCOMPLETED_LEAD_RETENTION_MS;

  if (lead?.isCompleted === true) {
    const completedDate = toValidDate(lead.completedAt);
    if (completedDate) {
      return completedDate.getTime() <= completedCutoffMs;
    }
    // Legacy completed document without completedAt: fall back to updatedAt
    const updatedDate = toValidDate(lead.updatedAt);
    return updatedDate ? updatedDate.getTime() <= completedCutoffMs : false;
  }

  const createdDate = toValidDate(lead?.createdAt);
  return createdDate ? createdDate.getTime() <= uncompletedCutoffMs : false;
}

/**
 * Builds the strict, defensive MongoDB filter for expired `CheckoutLead` documents.
 * Uses `$type: 'date'` on every date field so null/missing/malformed dates can NEVER be matched accidentally.
 */
export function buildExpiredCheckoutLeadsFilter(now: Date = new Date()): Record<string, any> {
  const completedCutoff = new Date(now.getTime() - COMPLETED_LEAD_RETENTION_MS);
  const uncompletedCutoff = new Date(now.getTime() - UNCOMPLETED_LEAD_RETENTION_MS);

  return {
    $or: [
      // Rule 1: Completed leads marked completed >= 30 days ago
      {
        isCompleted: true,
        completedAt: { $type: 'date', $lte: completedCutoff },
      },
      // Rule 1 legacy safety fallback: Completed leads missing completedAt whose updatedAt >= 30 days ago
      {
        isCompleted: true,
        completedAt: null,
        updatedAt: { $type: 'date', $lte: completedCutoff },
      },
      // Rule 2: Uncompleted leads captured >= 60 days (2 months) ago
      {
        isCompleted: { $ne: true },
        createdAt: { $type: 'date', $lte: uncompletedCutoff },
      },
    ],
  };
}

interface RetentionGlobalState {
  lastRunAt: number;
  inFlight: Promise<{ deletedCount: number; backfilledCount: number }> | null;
}

const globalForRetention = globalThis as unknown as {
  __winsorCheckoutLeadRetention?: RetentionGlobalState;
};

if (!globalForRetention.__winsorCheckoutLeadRetention) {
  globalForRetention.__winsorCheckoutLeadRetention = {
    lastRunAt: 0,
    inFlight: null,
  };
}

/**
 * Safely purges expired checkout leads and backfills `expiresAt` on any legacy leads
 * so MongoDB's native TTL index (`expiresAt`, `expireAfterSeconds: 0`) maintains them automatically.
 *
 * Throttled by default (10 min) and deduplicated against concurrent calls.
 * Pass `{ force: true }` on explicit admin list views to guarantee zero stale expired rows.
 */
export async function runCheckoutLeadRetentionCleanup(options?: {
  force?: boolean;
  minIntervalMs?: number;
}): Promise<{ deletedCount: number; backfilledCount: number }> {
  const state = globalForRetention.__winsorCheckoutLeadRetention!;
  const force = Boolean(options?.force);
  const minIntervalMs = options?.minIntervalMs ?? 10 * 60 * 1000;
  const nowMs = Date.now();

  if (state.inFlight) {
    return state.inFlight;
  }

  if (!force && nowMs - state.lastRunAt < minIntervalMs) {
    return { deletedCount: 0, backfilledCount: 0 };
  }

  const task = (async () => {
    try {
      const now = new Date();

      // 1. Delete strictly expired CheckoutLead documents only
      const deleteResult = await CheckoutLead.deleteMany(
        buildExpiredCheckoutLeadsFilter(now)
      );
      const deletedCount = deleteResult?.deletedCount ?? 0;

      // 2. Backfill `expiresAt` on legacy leads missing it so MongoDB TTL handles them 24/7
      let backfilledCount = 0;
      const missingExpiryLeads = await CheckoutLead.find({
        $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }],
      })
        .select('_id isCompleted completedAt createdAt updatedAt')
        .limit(200)
        .lean();

      if (missingExpiryLeads.length > 0) {
        const ops = (missingExpiryLeads as any[]).map((doc) => ({
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: {
                expiresAt: computeCheckoutLeadExpiresAt(doc, now),
              },
            },
          },
        }));
        const bulkRes = await CheckoutLead.bulkWrite(ops, { ordered: false });
        backfilledCount = bulkRes?.modifiedCount ?? 0;
      }

      state.lastRunAt = Date.now();

      if (deletedCount > 0 || backfilledCount > 0) {
        console.info(
          `[CheckoutLead Retention] Purged ${deletedCount} expired lead(s), backfilled expiresAt on ${backfilledCount} legacy lead(s).`
        );
      }

      return { deletedCount, backfilledCount };
    } catch (err) {
      // Never break storefront checkout capture or admin viewing if cleanup encounters a transient DB error
      console.error('[CheckoutLead Retention] Cleanup error (non-fatal):', err);
      return { deletedCount: 0, backfilledCount: 0 };
    } finally {
      state.inFlight = null;
    }
  })();

  state.inFlight = task;
  return task;
}
