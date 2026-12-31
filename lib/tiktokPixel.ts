'use client';

export const TIKTOK_PIXEL_ID = (
  process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || 'DCR3G4JC77UB8VN21MAG'
).replace(/[^A-Za-z0-9]/g, '');

const INTERNAL_PORTAL_RE = /^\/(admin|staff)(\/|$)/;
// TikTok Pixel & Events API do not natively support LKR for revenue/ROAS reporting,
// so monetary values are converted from LKR to USD using the live store rate
// (synced by CurrencyContext onto window.__winsorLkrToUsdRate, fallback ~0.0033).
const TIKTOK_CURRENCY = 'USD';
const FALLBACK_LKR_TO_USD = 0.0033;

// Behavioral events relayed via /api/analytics/tiktok with shared event_id.
// PlaceAnOrder & Purchase are emitted directly by authoritative server order/payment routes
// using deterministic event_id (`place_order_<ref>`, `purchase_<ref>`) so browser & server
// deduplicate cleanly without exposing a public revenue-injection bridge.
const SERVER_BRIDGE_EVENTS = new Set([
  'ViewContent',
  'AddToWishlist',
  'Search',
  'AddToCart',
  'InitiateCheckout',
  'AddPaymentInfo',
  'CompleteRegistration',
]);

const trackedTikTokPurchaseRefs = new Set<string>();
const trackedTikTokOrderRefs = new Set<string>();

// In-memory optional identity for logged-in Clerk users (sent to our own server bridge,
// where email & externalId are SHA-256 hashed before reaching TikTok Events API).
let clientIdentity: { externalId?: string; email?: string } = {};

export function setTikTokClientIdentity(identity: {
  externalId?: string | null;
  email?: string | null;
}): void {
  clientIdentity = {
    externalId: identity.externalId ? String(identity.externalId).trim() : undefined,
    email: identity.email ? String(identity.email).trim().toLowerCase() : undefined,
  };
}

export interface TikTokLineItem {
  id: string;
  name?: string;
  price?: number;
  quantity?: number;
  variant?: string;
  modelNo?: string;
  category?: string;
}

export interface TikTokContentItem {
  content_id: string;
  content_type: 'product';
  content_name?: string;
  content_category?: string;
  quantity: number;
  price: number;
}

export interface TtqQueue {
  page: () => void;
  track: (
    eventName: string,
    params?: Record<string, unknown>,
    options?: { event_id?: string }
  ) => void;
  identify?: (params: Record<string, unknown>) => void;
  load?: (pixelId: string, config?: Record<string, unknown>) => void;
  methods?: string[];
  setAndDefer?: (target: unknown, method: string) => void;
  instance?: (pixelId: string) => TtqQueue;
  _i?: Record<string, unknown>;
  _t?: Record<string, number>;
  _o?: Record<string, unknown>;
}

declare global {
  interface Window {
    TiktokAnalyticsObject?: string;
    ttq?: TtqQueue;
    __winsorTikTokPixelBooted?: boolean;
    __winsorLkrToUsdRate?: number;
  }
}

function isPublicStorefrontBrowser(): boolean {
  if (typeof window === 'undefined' || !TIKTOK_PIXEL_ID) return false;
  if (INTERNAL_PORTAL_RE.test(window.location.pathname)) return false;
  return true;
}

function generateEventId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `tt_${prefix}_${Date.now()}_${rand}`;
}

function getCapturedTtclid(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('ttclid')?.trim();
    if (fromUrl) return fromUrl;
    const fromSession = window.sessionStorage.getItem('winsor_ttclid')?.trim();
    if (fromSession) return fromSession;
  } catch {
    // Ignore storage errors
  }
  return undefined;
}

function getLkrToUsdRate(): number {
  if (typeof window !== 'undefined') {
    const live = window.__winsorLkrToUsdRate;
    if (typeof live === 'number' && Number.isFinite(live) && live > 0.0001 && live < 1) {
      return live;
    }
  }
  return FALLBACK_LKR_TO_USD;
}

function toSafeUsd(lkrValue: unknown): number {
  const num = Number(lkrValue);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Number((num * getLkrToUsdRate()).toFixed(2));
}

function toSafeQty(qty: unknown): number {
  const num = Math.floor(Number(qty));
  if (!Number.isFinite(num) || num < 1) return 1;
  return num;
}

function cleanParams(params: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function buildTikTokContents(
  items: TikTokLineItem[],
  overrideLkrTotal?: number
): {
  contents: TikTokContentItem[];
  value: number;
  currency: string;
} {
  const contents: TikTokContentItem[] = items
    .filter((item) => item && item.id)
    .map((item) => {
      const entry: TikTokContentItem = {
        content_id: String(item.id),
        content_type: 'product',
        quantity: toSafeQty(item.quantity),
        price: toSafeUsd(item.price),
      };
      const name = (item.name || item.modelNo || '').trim();
      if (name) entry.content_name = name;
      if (item.category) entry.content_category = item.category;
      return entry;
    });

  const value =
    overrideLkrTotal !== undefined
      ? toSafeUsd(overrideLkrTotal)
      : Number(
          contents
            .reduce((sum, item) => sum + item.price * item.quantity, 0)
            .toFixed(2)
        );

  return {
    contents,
    value,
    currency: TIKTOK_CURRENCY,
  };
}

function forwardToServerEventsApi(
  eventName: string,
  eventId: string,
  params?: Record<string, unknown>,
  overrideIdentity?: { externalId?: string; email?: string }
): void {
  if (!isPublicStorefrontBrowser() || !SERVER_BRIDGE_EVENTS.has(eventName)) return;
  try {
    const bridgeBody: Record<string, unknown> = {
      event: eventName,
      eventId,
      pageUrl: window.location.href,
      referrer: document.referrer || undefined,
      ttclid: getCapturedTtclid(),
      externalId: overrideIdentity?.externalId || clientIdentity.externalId,
      email: overrideIdentity?.email || clientIdentity.email,
      ...(params?.contents ? { contents: params.contents } : {}),
      ...(typeof params?.value === 'number' ? { value: params.value } : {}),
      ...(typeof params?.currency === 'string' ? { currency: params.currency } : {}),
      ...(typeof params?.search_string === 'string' ? { searchString: params.search_string } : {}),
      ...(typeof params?.description === 'string' ? { description: params.description } : {}),
    };

    const jsonStr = JSON.stringify(bridgeBody);
    // Non-blocking keepalive fetch ensures events survive page transitions/redirects without delaying UI
    fetch('/api/analytics/tiktok', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: jsonStr,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-fatal: analytics must never disrupt storefront interactions
  }
}

export function trackTikTokEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { event_id?: string; skipServerBridge?: boolean; externalId?: string; email?: string }
): boolean {
  if (!isPublicStorefrontBrowser()) return false;

  const cleaned = params ? cleanParams(params) : {};
  const eventId = options?.event_id || generateEventId(eventName.toLowerCase());
  let pixelSent = false;

  try {
    if (typeof window.ttq?.track === 'function') {
      window.ttq.track(eventName, cleaned, { event_id: eventId });
      pixelSent = true;
    }
  } catch {
    // Continue so server Events API still receives the event even if browser pixel fails
  }

  if (!options?.skipServerBridge) {
    forwardToServerEventsApi(eventName, eventId, cleaned, {
      externalId: options?.externalId,
      email: options?.email,
    });
  }

  return pixelSent;
}

export function trackTikTokViewContent(item: TikTokLineItem): boolean {
  if (!item?.id) return false;
  const payload = buildTikTokContents([{ ...item, quantity: 1 }]);
  return trackTikTokEvent('ViewContent', payload);
}

export function trackTikTokAddToCart(item: TikTokLineItem): boolean {
  if (!item?.id) return false;
  const payload = buildTikTokContents([item]);
  return trackTikTokEvent('AddToCart', payload);
}

export function trackTikTokAddToWishlist(item: TikTokLineItem): boolean {
  if (!item?.id) return false;
  const payload = buildTikTokContents([{ ...item, quantity: 1 }]);
  return trackTikTokEvent('AddToWishlist', payload);
}

export function trackTikTokInitiateCheckout(params: {
  items: TikTokLineItem[];
  value?: number;
  checkoutFlow?: string;
  couponCode?: string | null;
}): boolean {
  if (!params.items || params.items.length === 0) return false;
  const payload = buildTikTokContents(params.items, params.value);
  return trackTikTokEvent('InitiateCheckout', {
    ...payload,
    description: params.checkoutFlow ? `Checkout (${params.checkoutFlow})` : undefined,
  });
}

export function trackTikTokAddPaymentInfo(params: {
  items: TikTokLineItem[];
  value?: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
}): boolean {
  if (!params.items || params.items.length === 0) return false;
  const payload = buildTikTokContents(params.items, params.value);
  return trackTikTokEvent('AddPaymentInfo', {
    ...payload,
    description: `Payment method: ${params.paymentMethod}`,
  });
}

export function trackTikTokPlaceAnOrder(params: {
  orderRef: string;
  items: TikTokLineItem[];
  value: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
}): boolean {
  const ref = String(params.orderRef || '').trim();
  if (!ref) return false;

  const storageKey = `winsor_tt_order_${ref}`;
  if (trackedTikTokOrderRefs.has(ref)) return false;

  if (typeof window !== 'undefined') {
    try {
      if (
        window.sessionStorage.getItem(storageKey) === '1' ||
        window.localStorage.getItem(storageKey) === '1'
      ) {
        trackedTikTokOrderRefs.add(ref);
        return false;
      }
    } catch {
      // Ignore storage read errors
    }
  }

  const payload = buildTikTokContents(params.items || [], params.value);
  const sent = trackTikTokEvent(
    'PlaceAnOrder',
    {
      ...payload,
      description: `Order ${ref} (${params.paymentMethod})`,
    },
    { event_id: `place_order_${ref}`, skipServerBridge: true }
  );

  if (sent) {
    trackedTikTokOrderRefs.add(ref);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(storageKey, '1');
        window.localStorage.setItem(storageKey, '1');
      } catch {
        // Ignore storage write errors
      }
    }
  }

  return sent;
}

export function trackTikTokPurchase(params: {
  orderRef: string;
  items: TikTokLineItem[];
  value: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
  checkoutFlow?: string | null;
  couponCode?: string | null;
}): boolean {
  const ref = String(params.orderRef || '').trim();
  if (!ref) return false;

  const storageKey = `winsor_tt_purchase_${ref}`;
  if (trackedTikTokPurchaseRefs.has(ref)) return false;

  if (typeof window !== 'undefined') {
    try {
      if (
        window.sessionStorage.getItem(storageKey) === '1' ||
        window.localStorage.getItem(storageKey) === '1'
      ) {
        trackedTikTokPurchaseRefs.add(ref);
        return false;
      }
    } catch {
      // Storage may be unavailable in strict privacy modes
    }
  }

  const payload = buildTikTokContents(params.items || [], params.value);
  const sent = trackTikTokEvent(
    'Purchase',
    {
      ...payload,
      description: `Order ${ref} (${params.paymentMethod})`,
    },
    { event_id: `purchase_${ref}`, skipServerBridge: true }
  );

  if (sent) {
    trackedTikTokPurchaseRefs.add(ref);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(storageKey, '1');
        window.localStorage.setItem(storageKey, '1');
      } catch {
        // Ignore storage write errors
      }
    }
  }

  return sent;
}

export function trackTikTokSearch(searchString: string): boolean {
  const query = searchString.trim();
  if (query.length < 2) return false;
  return trackTikTokEvent('Search', {
    search_string: query,
  });
}

export function trackTikTokContact(params: {
  channel: 'customer_care_form' | 'whatsapp';
  contentName?: string;
  productId?: string;
  price?: number;
}): boolean {
  const itemPayload = params.productId
    ? buildTikTokContents([
        {
          id: params.productId,
          name: params.contentName,
          price: params.price,
          quantity: 1,
        },
      ])
    : {};

  return trackTikTokEvent(
    'Contact',
    {
      ...itemPayload,
      description: params.contentName
        ? `${params.channel}: ${params.contentName}`
        : params.channel,
    },
    { skipServerBridge: true }
  );
}

export function trackTikTokLead(contentName = 'VIP Newsletter'): boolean {
  return trackTikTokEvent(
    'Lead',
    {
      description: contentName,
    },
    { skipServerBridge: true }
  );
}

export function trackTikTokSubmitApplication(jobTitle: string): boolean {
  return trackTikTokEvent(
    'SubmitApplication',
    {
      description: jobTitle || 'Career Application',
    },
    { skipServerBridge: true }
  );
}

export function trackTikTokCompleteRegistration(userId: string): boolean {
  const id = String(userId || '').trim();
  if (!id || typeof window === 'undefined') return false;

  const storageKey = `winsor_tt_reg_${id}`;
  try {
    if (window.localStorage.getItem(storageKey) === '1') {
      return false;
    }
  } catch {
    // Ignore storage read errors
  }

  const sent = trackTikTokEvent(
    'CompleteRegistration',
    { status: 'registered' },
    { event_id: `reg_${id}`, externalId: id }
  );

  if (sent) {
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage write errors
    }
  }

  return sent;
}
