'use client';

export const GA_MEASUREMENT_ID = (
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || 'G-F2GDX19NEW'
).replace(/[^A-Za-z0-9-]/g, '');

const INTERNAL_PORTAL_RE = /^\/(admin|staff)(\/|$)/;
const DEFAULT_CURRENCY = 'LKR';

const trackedGaPurchaseRefs = new Set<string>();

export interface GaLineItem {
  id: string;
  name?: string;
  price?: number;
  quantity?: number;
  variant?: string;
  modelNo?: string;
  category?: string;
}

export interface GaEcommerceItem {
  item_id: string;
  item_name: string;
  item_brand: string;
  item_category?: string;
  item_variant?: string;
  price: number;
  quantity: number;
}

type GtagFunction = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagFunction;
    __winsorGaBooted?: boolean;
  }
}

function isGaDisabled(): boolean {
  if (typeof window === 'undefined' || !GA_MEASUREMENT_ID) return true;
  const flagKey = `ga-disable-${GA_MEASUREMENT_ID}`;
  return Boolean((window as unknown as Record<string, unknown>)[flagKey]);
}

function isGaTrackableBrowser(): boolean {
  if (typeof window === 'undefined' || !GA_MEASUREMENT_ID) return false;
  if (INTERNAL_PORTAL_RE.test(window.location.pathname)) return false;
  if (isGaDisabled()) return false;
  return typeof window.gtag === 'function';
}

function toSafeMoney(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Number(num.toFixed(2));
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

function toGaItems(items: GaLineItem[]): GaEcommerceItem[] {
  return items
    .filter((item) => item && item.id)
    .map((item) => {
      const entry: GaEcommerceItem = {
        item_id: String(item.id),
        item_name: (item.name || item.modelNo || String(item.id)).trim(),
        item_brand: 'Winsor',
        price: toSafeMoney(item.price),
        quantity: toSafeQty(item.quantity),
      };
      if (item.category) entry.item_category = item.category;
      const variant = item.variant || item.modelNo;
      if (variant) entry.item_variant = variant;
      return entry;
    });
}

function computeTotal(items: GaEcommerceItem[], overrideTotal?: number): number {
  if (overrideTotal !== undefined) return toSafeMoney(overrideTotal);
  const sum = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  return toSafeMoney(sum);
}

export function trackGaEvent(
  eventName: string,
  params?: Record<string, unknown>
): boolean {
  if (!isGaTrackableBrowser()) return false;
  try {
    const cleaned = params ? cleanParams(params) : undefined;
    if (cleaned && Object.keys(cleaned).length > 0) {
      window.gtag?.('event', eventName, cleaned);
    } else {
      window.gtag?.('event', eventName);
    }
    return true;
  } catch {
    return false;
  }
}

export function trackGaViewItem(item: GaLineItem): boolean {
  if (!item?.id) return false;
  const gaItems = toGaItems([{ ...item, quantity: 1 }]);
  const value = computeTotal(gaItems);
  return trackGaEvent('view_item', {
    currency: DEFAULT_CURRENCY,
    value,
    items: gaItems,
  });
}

export function trackGaAddToCart(item: GaLineItem): boolean {
  if (!item?.id) return false;
  const gaItems = toGaItems([item]);
  const value = computeTotal(gaItems);
  return trackGaEvent('add_to_cart', {
    currency: DEFAULT_CURRENCY,
    value,
    items: gaItems,
  });
}

export function trackGaAddToWishlist(item: GaLineItem): boolean {
  if (!item?.id) return false;
  const gaItems = toGaItems([{ ...item, quantity: 1 }]);
  const value = item.price !== undefined ? toSafeMoney(item.price) : undefined;
  return trackGaEvent('add_to_wishlist', {
    currency: value !== undefined ? DEFAULT_CURRENCY : undefined,
    value,
    items: gaItems,
  });
}

export function trackGaBuyNowClick(
  item: GaLineItem & { userType: 'signed_in' | 'guest' }
): boolean {
  if (!item?.id) return false;
  const gaItems = toGaItems([item]);
  const value = computeTotal(gaItems);
  return trackGaEvent('buy_now_click', {
    currency: DEFAULT_CURRENCY,
    value,
    user_type: item.userType,
    items: gaItems,
  });
}

export function trackGaBeginCheckout(params: {
  items: GaLineItem[];
  value?: number;
  checkoutFlow: 'buy_now' | 'cart';
  userType: 'signed_in' | 'guest';
  couponCode?: string | null;
}): boolean {
  if (!params.items || params.items.length === 0) return false;
  const gaItems = toGaItems(params.items);
  const value = computeTotal(gaItems, params.value);
  return trackGaEvent('begin_checkout', {
    currency: DEFAULT_CURRENCY,
    value,
    coupon: params.couponCode || undefined,
    checkout_flow: params.checkoutFlow,
    user_type: params.userType,
    items: gaItems,
  });
}

export function trackGaCheckoutAuthChoice(params: {
  choice: 'sign_in_register' | 'continue_as_guest';
  items: GaLineItem[];
  value?: number;
  checkoutSource?: 'guest_cart' | 'guest_buy_now';
}): boolean {
  const gaItems = toGaItems(params.items || []);
  const value = computeTotal(gaItems, params.value);
  const eventName =
    params.choice === 'sign_in_register'
      ? 'checkout_sign_in_click'
      : 'checkout_continue_as_guest';
  return trackGaEvent(eventName, {
    currency: DEFAULT_CURRENCY,
    value,
    checkout_source: params.checkoutSource || 'guest_buy_now',
    items: gaItems.length > 0 ? gaItems : undefined,
  });
}

export function trackGaAddPaymentInfo(params: {
  items: GaLineItem[];
  value?: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
  checkoutFlow: 'buy_now' | 'cart' | 'guest_buy_now' | 'guest_cart';
  couponCode?: string | null;
}): boolean {
  if (!params.items || params.items.length === 0) return false;
  const gaItems = toGaItems(params.items);
  const value = computeTotal(gaItems, params.value);
  return trackGaEvent('add_payment_info', {
    currency: DEFAULT_CURRENCY,
    value,
    payment_type: params.paymentMethod,
    coupon: params.couponCode || undefined,
    checkout_flow: params.checkoutFlow,
    items: gaItems,
  });
}

export function trackGaPurchase(params: {
  orderRef: string;
  items: GaLineItem[];
  value: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
  checkoutFlow?: string | null;
  couponCode?: string | null;
}): boolean {
  const ref = String(params.orderRef || '').trim();
  if (!ref) return false;

  const storageKey = `winsor_ga_purchase_${ref}`;
  if (trackedGaPurchaseRefs.has(ref)) return false;

  if (typeof window !== 'undefined') {
    try {
      if (
        window.sessionStorage.getItem(storageKey) === '1' ||
        window.localStorage.getItem(storageKey) === '1'
      ) {
        trackedGaPurchaseRefs.add(ref);
        return false;
      }
    } catch {
      // Storage may be unavailable in strict privacy modes
    }
  }

  const gaItems = toGaItems(params.items || []);
  const value = computeTotal(gaItems, params.value);
  const sent = trackGaEvent('purchase', {
    transaction_id: ref,
    currency: DEFAULT_CURRENCY,
    value,
    payment_type: params.paymentMethod,
    coupon: params.couponCode || undefined,
    checkout_flow: params.checkoutFlow || undefined,
    items: gaItems,
  });

  if (sent) {
    trackedGaPurchaseRefs.add(ref);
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

export function trackGaSearch(searchString: string, resultsCount?: number): boolean {
  const query = searchString.trim();
  if (query.length < 2) return false;
  return trackGaEvent('search', {
    search_term: query,
    results_count: resultsCount,
  });
}

export function trackGaContact(params: {
  channel: 'customer_care_form' | 'whatsapp';
  contentName?: string;
  productId?: string;
  price?: number;
}): boolean {
  return trackGaEvent('contact', {
    contact_channel: params.channel,
    content_name: params.contentName,
    item_id: params.productId,
    value: params.price !== undefined ? toSafeMoney(params.price) : undefined,
    currency: params.price !== undefined ? DEFAULT_CURRENCY : undefined,
  });
}

export function trackGaLead(contentName = 'VIP Newsletter'): boolean {
  return trackGaEvent('generate_lead', {
    lead_source: contentName,
  });
}

export function trackGaSubmitApplication(jobTitle: string, vacancyId?: string): boolean {
  return trackGaEvent('submit_application', {
    job_title: jobTitle || 'Career Application',
    vacancy_id: vacancyId,
  });
}

export function trackGaFindLocation(params: {
  action: 'gps_search' | 'google_maps_directions';
  locationName?: string;
  city?: string;
}): boolean {
  return trackGaEvent('find_location', {
    action: params.action,
    location_name: params.locationName || 'Winsor Boutique',
    city: params.city,
  });
}

export function trackGaSignUp(userId: string): boolean {
  const id = String(userId || '').trim();
  if (!id || typeof window === 'undefined') return false;

  const storageKey = `winsor_ga_reg_${id}`;
  try {
    if (window.localStorage.getItem(storageKey) === '1') {
      return false;
    }
  } catch {
    // Ignore storage read errors
  }

  const sent = trackGaEvent('sign_up', {
    method: 'clerk',
  });

  if (sent) {
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage write errors
    }
  }

  return sent;
}
