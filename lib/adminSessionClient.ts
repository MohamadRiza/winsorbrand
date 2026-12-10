'use client';

export interface AdminMeProfile {
  success: boolean;
  username: string;
  role: 'admin' | 'staff';
  adminId: string;
  permissions: string[];
  isTemporary?: boolean;
  expiresAt?: string | null;
  requiresApproval?: boolean;
  sessionExpiresAt?: number | null;
}

export interface AdminMeResult {
  status: number;
  data: (AdminMeProfile & { expired?: boolean; error?: string }) | null;
}

const CACHE_TTL_MS = 45_000;

let cachedResult: AdminMeResult | null = null;
let cachedAt = 0;
let inFlightPromise: Promise<AdminMeResult> | null = null;
let activeRequestSeq = 0;

export function getCachedAdminMeSync(): AdminMeResult | null {
  if (cachedResult && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedResult;
  }
  return null;
}

export function clearAdminMeCache(): void {
  cachedResult = null;
  cachedAt = 0;
  inFlightPromise = null;
  activeRequestSeq += 1;
}

/**
 * Single-flight, short-TTL cached fetcher for `/api/admin/me`.
 * Eliminates duplicate sequential `/api/admin/me` requests across
 * `SidebarClientWrapper` and `PermissionGate` on every admin navigation.
 */
export async function fetchAdminMeCached(force = false): Promise<AdminMeResult> {
  if (!force && cachedResult && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedResult;
  }

  if (!force && inFlightPromise) {
    return inFlightPromise;
  }

  const seq = ++activeRequestSeq;
  const reqPromise = (async (): Promise<AdminMeResult> => {
    try {
      const res = await fetch('/api/admin/me', {
        credentials: 'include',
        cache: 'no-store',
      });
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      const result: AdminMeResult = { status: res.status, data };
      if (seq === activeRequestSeq) {
        if (res.ok && data?.success) {
          cachedResult = result;
          cachedAt = Date.now();
        } else {
          cachedResult = null;
          cachedAt = 0;
        }
      }
      return result;
    } finally {
      if (seq === activeRequestSeq) {
        inFlightPromise = null;
      }
    }
  })();

  inFlightPromise = reqPromise;
  return reqPromise;
}
