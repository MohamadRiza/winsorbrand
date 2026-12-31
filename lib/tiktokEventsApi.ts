import crypto from 'crypto';
import type { NextRequest } from 'next/server';
import { getClientIp } from '@/lib/clientIp';

const TIKTOK_EVENTS_API_ENDPOINT =
  'https://business-api.tiktok.com/open_api/v1.3/event/track/';

export const ALLOWED_TIKTOK_SERVER_EVENTS = new Set([
  'ViewContent',
  'AddToWishlist',
  'Search',
  'AddToCart',
  'InitiateCheckout',
  'AddPaymentInfo',
  'PlaceAnOrder',
  'CompleteRegistration',
  'Purchase',
] as const);

export type TikTokServerEventName =
  | 'ViewContent'
  | 'AddToWishlist'
  | 'Search'
  | 'AddToCart'
  | 'InitiateCheckout'
  | 'AddPaymentInfo'
  | 'PlaceAnOrder'
  | 'CompleteRegistration'
  | 'Purchase';

export interface TikTokServerContent {
  content_id: string;
  content_type: 'product';
  content_name?: string;
  content_category?: string;
  quantity?: number;
  price?: number;
}

export interface TikTokServerUser {
  email?: string | null;
  phone?: string | null;
  externalId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  ttclid?: string | null;
  ttp?: string | null;
}

export interface TikTokServerEventPayload {
  event: TikTokServerEventName;
  eventId: string;
  eventTime?: number;
  user?: TikTokServerUser;
  contents?: TikTokServerContent[];
  value?: number;
  currency?: string;
  searchString?: string;
  description?: string;
  pageUrl?: string;
  referrer?: string;
}

// ── Live LKR -> USD rate cache (6h TTL, non-blocking fallback 0.0033) ────────
const FALLBACK_LKR_TO_USD = 0.0033;
let cachedUsdRate = FALLBACK_LKR_TO_USD;
let cachedUsdRateAt = 0;
const RATE_TTL_MS = 6 * 60 * 60 * 1000;

export async function getServerLkrToUsdRate(): Promise<number> {
  if (Date.now() - cachedUsdRateAt < RATE_TTL_MS && cachedUsdRateAt > 0) {
    return cachedUsdRate;
  }
  try {
    const res = await fetch(
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/lkr.json',
      { signal: AbortSignal.timeout(3000) }
    );
    if (res.ok) {
      const json = await res.json();
      const usd = Number(json?.lkr?.usd);
      if (Number.isFinite(usd) && usd > 0.0001 && usd < 1) {
        cachedUsdRate = usd;
        cachedUsdRateAt = Date.now();
        return cachedUsdRate;
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return cachedUsdRate;
}

export function lkrToUsd(lkrAmount: unknown, rate: number): number {
  const num = Number(lkrAmount);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Number((num * rate).toFixed(2));
}

// ── SHA-256 PII Normalization & Hashing (per TikTok Events API v1.3 spec) ────
function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hashEmailForTikTok(rawEmail?: string | null): string | undefined {
  if (!rawEmail || typeof rawEmail !== 'string') return undefined;
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return undefined;
  return sha256Hex(normalized);
}

export function hashPhoneForTikTok(rawPhone?: string | null): string | undefined {
  if (!rawPhone || typeof rawPhone !== 'string') return undefined;
  let cleaned = rawPhone.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return undefined;

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  } else if (/^0\d{9}$/.test(cleaned)) {
    // Sri Lankan local 10-digit mobile/landline (e.g. 0771234567 -> +94771234567)
    cleaned = `+94${cleaned.slice(1)}`;
  } else if (/^94\d{9}$/.test(cleaned)) {
    cleaned = `+${cleaned}`;
  } else if (/^\d{9}$/.test(cleaned)) {
    cleaned = `+94${cleaned}`;
  }

  // Keep leading '+' plus digits only (E.164 format)
  const e164 = cleaned.startsWith('+')
    ? `+${cleaned.slice(1).replace(/\D/g, '')}`
    : `+${cleaned.replace(/\D/g, '')}`;

  if (e164.length < 8 || e164.length > 16) return undefined;
  return sha256Hex(e164);
}

export function hashExternalIdForTikTok(rawId?: string | null): string | undefined {
  if (!rawId || typeof rawId !== 'string') return undefined;
  const normalized = rawId.trim();
  if (!normalized) return undefined;
  return sha256Hex(normalized);
}

// ── In-memory 24h event_id deduplication guard on server ─────────────────────
const DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const globalForTikTokDedup = globalThis as unknown as {
  __winsorTikTokSentEventIds?: Map<string, number>;
};
if (!globalForTikTokDedup.__winsorTikTokSentEventIds) {
  globalForTikTokDedup.__winsorTikTokSentEventIds = new Map<string, number>();
}

function claimEventIdOnce(eventId: string): boolean {
  const store = globalForTikTokDedup.__winsorTikTokSentEventIds!;
  const now = Date.now();
  // Prune old entries occasionally to keep memory bounded
  if (store.size > 5000) {
    for (const [k, ts] of store.entries()) {
      if (now - ts > DEDUP_TTL_MS) store.delete(k);
    }
  }
  const prev = store.get(eventId);
  if (prev && now - prev < DEDUP_TTL_MS) {
    return false;
  }
  store.set(eventId, now);
  return true;
}

function sanitizeOptionalStr(val: unknown, maxLen = 300): string | undefined {
  if (typeof val !== 'string') return undefined;
  const s = val.trim();
  return s ? s.slice(0, maxLen) : undefined;
}

function sanitizeIp(ip?: string | null): string | undefined {
  if (!ip || typeof ip !== 'string') return undefined;
  const cleaned = ip.trim();
  if (!cleaned || cleaned === 'unknown' || cleaned === '::1' || cleaned === '127.0.0.1') {
    return undefined;
  }
  return cleaned.slice(0, 64);
}

/**
 * Sends a single server-side event to TikTok Events API v1.3 (`/open_api/v1.3/event/track/`).
 * Strictly non-fatal: never throws and never blocks checkout/order flows.
 */
export async function sendTikTokServerEvent(
  payload: TikTokServerEventPayload
): Promise<{ sent: boolean; skipped?: string; status?: number; code?: number }> {
  const accessToken = (process.env.TIKTOK_EVENTS_API_ACCESS_TOKEN || '').trim();
  const pixelId = (
    process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || 'DCR3G4JC77UB8VN21MAG'
  ).replace(/[^A-Za-z0-9]/g, '');

  if (!accessToken || !pixelId) {
    return { sent: false, skipped: 'not_configured' };
  }

  if (!ALLOWED_TIKTOK_SERVER_EVENTS.has(payload.event)) {
    return { sent: false, skipped: 'unsupported_event' };
  }

  const eventId = sanitizeOptionalStr(payload.eventId, 128);
  if (!eventId) {
    return { sent: false, skipped: 'missing_event_id' };
  }

  if (!claimEventIdOnce(eventId)) {
    return { sent: false, skipped: 'duplicate_event_id' };
  }

  const u = payload.user || {};
  const userObj: Record<string, string> = {};
  const emailHash = hashEmailForTikTok(u.email);
  const phoneHash = hashPhoneForTikTok(u.phone);
  const externalIdHash = hashExternalIdForTikTok(u.externalId);
  const safeIp = sanitizeIp(u.ip);
  const safeUa = sanitizeOptionalStr(u.userAgent, 400);
  const safeTtclid = sanitizeOptionalStr(u.ttclid, 200);
  const safeTtp = sanitizeOptionalStr(u.ttp, 200);

  if (emailHash) userObj.email = emailHash;
  if (phoneHash) userObj.phone = phoneHash;
  if (externalIdHash) userObj.external_id = externalIdHash;
  if (safeTtclid) userObj.ttclid = safeTtclid;
  if (safeTtp) userObj.ttp = safeTtp;
  if (safeIp) userObj.ip = safeIp;
  if (safeUa) userObj.user_agent = safeUa;

  const properties: Record<string, unknown> = {};
  const contents = Array.isArray(payload.contents)
    ? payload.contents
        .filter((c) => c && c.content_id)
        .slice(0, 30)
        .map((c) => {
          const item: Record<string, unknown> = {
            content_id: String(c.content_id).slice(0, 80),
            content_type: 'product',
          };
          if (c.content_name) item.content_name = String(c.content_name).slice(0, 180);
          if (c.content_category) item.content_category = String(c.content_category).slice(0, 80);
          if (typeof c.quantity === 'number' && Number.isFinite(c.quantity) && c.quantity >= 1) {
            item.quantity = Math.floor(c.quantity);
          }
          if (typeof c.price === 'number' && Number.isFinite(c.price) && c.price >= 0) {
            item.price = Number(c.price.toFixed(2));
          }
          return item;
        })
    : [];

  if (contents.length > 0) {
    properties.contents = contents;
    properties.content_type = 'product';
  }
  if (typeof payload.value === 'number' && Number.isFinite(payload.value) && payload.value >= 0) {
    properties.value = Number(payload.value.toFixed(2));
    properties.currency = (payload.currency || 'USD').toUpperCase();
  }
  const searchStr = sanitizeOptionalStr(payload.searchString, 150);
  if (searchStr) {
    properties.search_string = searchStr;
  }
  const desc = sanitizeOptionalStr(payload.description, 200);
  if (desc) {
    properties.description = desc;
  }

  const pageUrl = sanitizeOptionalStr(payload.pageUrl, 500);
  const referrer = sanitizeOptionalStr(payload.referrer, 500);
  const eventEntry: Record<string, unknown> = {
    event: payload.event,
    event_time:
      typeof payload.eventTime === 'number' && Number.isFinite(payload.eventTime)
        ? Math.floor(payload.eventTime)
        : Math.floor(Date.now() / 1000),
    event_id: eventId,
    user: userObj,
    properties,
  };
  if (pageUrl) {
    eventEntry.page = referrer ? { url: pageUrl, referrer } : { url: pageUrl };
  }

  const testEventCode = (process.env.TIKTOK_TEST_EVENT_CODE || '').trim();
  const body: Record<string, unknown> = {
    event_source: 'web',
    event_source_id: pixelId,
    data: [eventEntry],
  };
  if (testEventCode) {
    body.test_event_code = testEventCode;
  }

  try {
    const res = await fetch(TIKTOK_EVENTS_API_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Access-Token': accessToken,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });

    const json = await res.json().catch(() => null);
    const ok = res.ok && (json?.code === 0 || json?.code === undefined);
    if (!ok) {
      console.warn(
        `[TikTok Events API] Non-zero response for ${payload.event} (${eventId}): HTTP ${res.status}`,
        json?.message || json
      );
    }
    return { sent: ok, status: res.status, code: json?.code };
  } catch (err: any) {
    console.warn(
      `[TikTok Events API] Network error sending ${payload.event} (${eventId}):`,
      err?.message || err
    );
    return { sent: false, skipped: 'network_error' };
  }
}

/**
 * Convenience server-to-server helper for real Order records (`PlaceAnOrder` & `Purchase`).
 * Uses deterministic `event_id` (`purchase_<orderRef>` / `place_order_<orderRef>`) matching
 * the browser pixel so TikTok deduplicates browser + server events cleanly.
 */
export async function sendTikTokOrderEvent(
  event: 'PlaceAnOrder' | 'Purchase',
  order: any,
  options?: {
    paymentMethod?: 'payments_lk' | 'koko' | 'bank_transfer';
    req?: NextRequest | Request | null;
  }
): Promise<void> {
  try {
    const orderRef = String(order?.orderRef || '').trim();
    if (!orderRef) return;

    const rate = await getServerLkrToUsdRate();
    const rawItems: any[] = Array.isArray(order?.items) ? order.items : [];
    const contents: TikTokServerContent[] = rawItems.map((item) => ({
      content_id: String(item?.productId || item?.productModelNo || item?.productTitle || 'item'),
      content_type: 'product',
      content_name: String(item?.productTitle || item?.productModelNo || 'Winsor Item'),
      quantity: Math.max(1, Math.floor(Number(item?.quantity) || 1)),
      price: lkrToUsd(item?.price, rate),
    }));

    const lkrTotal = Number(order?.finalTotal ?? order?.subtotal ?? 0);
    const usdTotal = lkrToUsd(lkrTotal, rate);

    const req = options?.req;
    let ip: string | null = null;
    let userAgent: string | null = null;
    let ttp: string | null = null;
    let ttclid: string | null = null;
    let pageUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'https://winsorbrand.com'}/checkout/result?orderRef=${encodeURIComponent(orderRef)}`;

    if (req) {
      ip = getClientIp(req);
      userAgent = req.headers.get('user-agent');
      const referer = req.headers.get('referer');
      if (referer && /^https?:\/\//i.test(referer)) {
        pageUrl = referer;
      }
      if ('cookies' in req && typeof (req as NextRequest).cookies?.get === 'function') {
        ttp = (req as NextRequest).cookies.get('_ttp')?.value || null;
        ttclid = (req as NextRequest).cookies.get('winsor_ttclid')?.value || null;
      }
    }

    const email = order?.customerEmail || order?.guestEmail || null;
    const phone =
      order?.customerMobile ||
      order?.guestMobile ||
      [order?.shippingAddress?.mobileCode, order?.shippingAddress?.mobile].filter(Boolean).join('') ||
      null;
    const externalId = order?.clerkId || null;

    const method = options?.paymentMethod || order?.paymentMethod || 'card';
    const eventId =
      event === 'Purchase' ? `purchase_${orderRef}` : `place_order_${orderRef}`;

    await sendTikTokServerEvent({
      event,
      eventId,
      user: {
        email,
        phone,
        externalId,
        ip,
        userAgent,
        ttp,
        ttclid,
      },
      contents,
      value: usdTotal,
      currency: 'USD',
      description: `Order ${orderRef} (${method})`,
      pageUrl,
    });
  } catch (err) {
    console.warn(`[TikTok Events API] Non-fatal error in sendTikTokOrderEvent(${event}):`, err);
  }
}
