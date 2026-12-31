'use client';

import {
  trackGaAddPaymentInfo,
  trackGaAddToCart,
  trackGaAddToWishlist,
  trackGaBeginCheckout,
  trackGaBuyNowClick,
  trackGaCheckoutAuthChoice,
  trackGaContact,
  trackGaFindLocation,
  trackGaLead,
  trackGaPurchase,
  trackGaSearch,
  trackGaSignUp,
  trackGaSubmitApplication,
  trackGaViewItem,
} from '@/lib/googleAnalytics';
import {
  trackTikTokAddPaymentInfo,
  trackTikTokAddToCart,
  trackTikTokAddToWishlist,
  trackTikTokCompleteRegistration,
  trackTikTokContact,
  trackTikTokInitiateCheckout,
  trackTikTokLead,
  trackTikTokPlaceAnOrder,
  trackTikTokPurchase,
  trackTikTokSearch,
  trackTikTokSubmitApplication,
  trackTikTokViewContent,
} from '@/lib/tiktokPixel';

const INTERNAL_PORTAL_RE = /^\/(admin|staff)(\/|$)/;
const DEFAULT_CURRENCY = 'LKR';

const trackedPurchaseRefs = new Set<string>();

export interface MetaPixelLineItem {
  id: string;
  name?: string;
  price?: number;
  quantity?: number;
  variant?: string;
  modelNo?: string;
  category?: string;
}

interface FbqEventOptions {
  eventID?: string;
}

function isTrackableBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  if (INTERNAL_PORTAL_RE.test(window.location.pathname)) return false;
  return typeof window.fbq === 'function';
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

function buildItemsPayload(items: MetaPixelLineItem[], overrideTotal?: number) {
  const normalized = items
    .filter((item) => item && item.id)
    .map((item) => ({
      id: String(item.id),
      quantity: toSafeQty(item.quantity),
      item_price: toSafeMoney(item.price),
    }));

  const contentIds = normalized.map((i) => i.id);
  const numItems = normalized.reduce((sum, i) => sum + i.quantity, 0);
  const computedTotal = normalized.reduce((sum, i) => sum + i.item_price * i.quantity, 0);
  const value = overrideTotal !== undefined ? toSafeMoney(overrideTotal) : toSafeMoney(computedTotal);

  return {
    content_ids: contentIds,
    content_type: 'product' as const,
    contents: normalized,
    num_items: numItems,
    value,
    currency: DEFAULT_CURRENCY,
  };
}

export function trackMetaStandardEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: FbqEventOptions
): boolean {
  if (!isTrackableBrowser()) return false;
  try {
    const cleaned = params ? cleanParams(params) : undefined;
    if (options?.eventID) {
      window.fbq?.('track', eventName, cleaned || {}, { eventID: options.eventID });
    } else if (cleaned && Object.keys(cleaned).length > 0) {
      window.fbq?.('track', eventName, cleaned);
    } else {
      window.fbq?.('track', eventName);
    }
    return true;
  } catch {
    return false;
  }
}

export function trackMetaCustomEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: FbqEventOptions
): boolean {
  if (!isTrackableBrowser()) return false;
  try {
    const cleaned = params ? cleanParams(params) : undefined;
    if (options?.eventID) {
      window.fbq?.('trackCustom', eventName, cleaned || {}, { eventID: options.eventID });
    } else if (cleaned && Object.keys(cleaned).length > 0) {
      window.fbq?.('trackCustom', eventName, cleaned);
    } else {
      window.fbq?.('trackCustom', eventName);
    }
    return true;
  } catch {
    return false;
  }
}

export function trackViewContent(item: MetaPixelLineItem): boolean {
  if (!item?.id) return false;
  const price = toSafeMoney(item.price);
  const metaSent = trackMetaStandardEvent('ViewContent', {
    content_ids: [String(item.id)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    contents: [{ id: String(item.id), quantity: 1, item_price: price }],
    value: price,
    currency: DEFAULT_CURRENCY,
    model_no: item.modelNo,
    variant: item.variant,
  });
  const gaSent = trackGaViewItem(item);
  const ttSent = trackTikTokViewContent(item);
  return metaSent || gaSent || ttSent;
}

export function trackAddToCart(item: MetaPixelLineItem): boolean {
  if (!item?.id) return false;
  const quantity = toSafeQty(item.quantity);
  const unitPrice = toSafeMoney(item.price);
  const metaSent = trackMetaStandardEvent('AddToCart', {
    content_ids: [String(item.id)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    contents: [{ id: String(item.id), quantity, item_price: unitPrice }],
    value: toSafeMoney(unitPrice * quantity),
    currency: DEFAULT_CURRENCY,
    num_items: quantity,
    model_no: item.modelNo,
    variant: item.variant,
  });
  const gaSent = trackGaAddToCart(item);
  const ttSent = trackTikTokAddToCart(item);
  return metaSent || gaSent || ttSent;
}

export function trackAddToWishlist(item: MetaPixelLineItem): boolean {
  if (!item?.id) return false;
  const price = item.price !== undefined ? toSafeMoney(item.price) : undefined;
  const metaSent = trackMetaStandardEvent('AddToWishlist', {
    content_ids: [String(item.id)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    value: price,
    currency: price !== undefined ? DEFAULT_CURRENCY : undefined,
  });
  const gaSent = trackGaAddToWishlist(item);
  const ttSent = trackTikTokAddToWishlist(item);
  return metaSent || gaSent || ttSent;
}

export function trackBuyNowClick(
  item: MetaPixelLineItem & { userType: 'signed_in' | 'guest' }
): boolean {
  if (!item?.id) return false;
  const quantity = toSafeQty(item.quantity);
  const unitPrice = toSafeMoney(item.price);
  const metaSent = trackMetaCustomEvent('BuyNowClick', {
    content_ids: [String(item.id)],
    content_name: item.name,
    content_category: item.category,
    content_type: 'product',
    contents: [{ id: String(item.id), quantity, item_price: unitPrice }],
    value: toSafeMoney(unitPrice * quantity),
    currency: DEFAULT_CURRENCY,
    num_items: quantity,
    model_no: item.modelNo,
    variant: item.variant,
    user_type: item.userType,
  });
  const gaSent = trackGaBuyNowClick(item);
  return metaSent || gaSent;
}

export function trackInitiateCheckout(params: {
  items: MetaPixelLineItem[];
  value?: number;
  checkoutFlow: 'buy_now' | 'cart';
  userType: 'signed_in' | 'guest';
  couponCode?: string | null;
}): boolean {
  if (!params.items || params.items.length === 0) return false;
  const base = buildItemsPayload(params.items, params.value);
  const metaSent = trackMetaStandardEvent('InitiateCheckout', {
    ...base,
    checkout_flow: params.checkoutFlow,
    user_type: params.userType,
    coupon_code: params.couponCode || undefined,
  });
  const gaSent = trackGaBeginCheckout(params);
  const ttSent = trackTikTokInitiateCheckout(params);
  return metaSent || gaSent || ttSent;
}

export function trackCheckoutAuthChoice(params: {
  choice: 'sign_in_register' | 'continue_as_guest';
  items: MetaPixelLineItem[];
  value?: number;
  checkoutSource?: 'guest_cart' | 'guest_buy_now';
}): boolean {
  const base = buildItemsPayload(params.items || [], params.value);
  const eventName =
    params.choice === 'sign_in_register'
      ? 'CheckoutSignInClick'
      : 'CheckoutContinueAsGuest';
  const metaSent = trackMetaCustomEvent(eventName, {
    ...base,
    checkout_source: params.checkoutSource || 'guest_buy_now',
  });
  const gaSent = trackGaCheckoutAuthChoice(params);
  return metaSent || gaSent;
}

export function trackAddPaymentInfo(params: {
  items: MetaPixelLineItem[];
  value?: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
  checkoutFlow: 'buy_now' | 'cart' | 'guest_buy_now' | 'guest_cart';
  couponCode?: string | null;
}): boolean {
  if (!params.items || params.items.length === 0) return false;
  const base = buildItemsPayload(params.items, params.value);
  const metaSent = trackMetaStandardEvent('AddPaymentInfo', {
    ...base,
    payment_method: params.paymentMethod,
    checkout_flow: params.checkoutFlow,
    coupon_code: params.couponCode || undefined,
  });
  const gaSent = trackGaAddPaymentInfo(params);
  const ttSent = trackTikTokAddPaymentInfo(params);
  return metaSent || gaSent || ttSent;
}

export function trackPurchase(params: {
  orderRef: string;
  items: MetaPixelLineItem[];
  value: number;
  paymentMethod: 'payments_lk' | 'koko' | 'bank_transfer';
  checkoutFlow?: string | null;
  couponCode?: string | null;
}): boolean {
  const ref = String(params.orderRef || '').trim();
  if (!ref) return false;

  const gaSent = trackGaPurchase(params);
  // For bank transfers, payment isn't confirmed until admin verifies the receipt:
  // fire PlaceAnOrder now (deduped with server via place_order_<ref>); admin receipt
  // approval later fires server-side Purchase (purchase_<ref>). Card/Koko are already
  // paid when trackPurchase runs on /checkout/result, so fire Purchase immediately.
  const ttSent =
    params.paymentMethod === 'bank_transfer'
      ? trackTikTokPlaceAnOrder(params)
      : trackTikTokPurchase(params);

  const storageKey = `winsor_meta_purchase_${ref}`;
  if (trackedPurchaseRefs.has(ref)) return gaSent || ttSent;

  if (typeof window !== 'undefined') {
    try {
      if (
        window.sessionStorage.getItem(storageKey) === '1' ||
        window.localStorage.getItem(storageKey) === '1'
      ) {
        trackedPurchaseRefs.add(ref);
        return gaSent || ttSent;
      }
    } catch {
      // Storage may be unavailable in strict privacy modes
    }
  }

  const base = buildItemsPayload(params.items || [], params.value);
  const metaSent = trackMetaStandardEvent(
    'Purchase',
    {
      ...base,
      order_id: ref,
      payment_method: params.paymentMethod,
      checkout_flow: params.checkoutFlow || undefined,
      coupon_code: params.couponCode || undefined,
    },
    { eventID: `purchase_${ref}` }
  );

  if (metaSent) {
    trackedPurchaseRefs.add(ref);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(storageKey, '1');
        window.localStorage.setItem(storageKey, '1');
      } catch {
        // Ignore storage write errors
      }
    }
  }

  return metaSent || gaSent || ttSent;
}

export function trackSearch(searchString: string, resultsCount?: number): boolean {
  const query = searchString.trim();
  if (query.length < 2) return false;
  const metaSent = trackMetaStandardEvent('Search', {
    search_string: query,
    content_category: 'Watches',
    results_count: resultsCount,
  });
  const gaSent = trackGaSearch(query, resultsCount);
  const ttSent = trackTikTokSearch(query);
  return metaSent || gaSent || ttSent;
}

export function trackContact(params: {
  channel: 'customer_care_form' | 'whatsapp';
  contentName?: string;
  productId?: string;
  price?: number;
}): boolean {
  const metaSent = trackMetaStandardEvent('Contact', {
    contact_channel: params.channel,
    content_name: params.contentName,
    content_ids: params.productId ? [params.productId] : undefined,
    content_type: params.productId ? 'product' : undefined,
    value: params.price !== undefined ? toSafeMoney(params.price) : undefined,
    currency: params.price !== undefined ? DEFAULT_CURRENCY : undefined,
  });
  const gaSent = trackGaContact(params);
  const ttSent = trackTikTokContact(params);
  return metaSent || gaSent || ttSent;
}

export function trackLead(contentName = 'VIP Newsletter'): boolean {
  const metaSent = trackMetaStandardEvent('Lead', {
    content_name: contentName,
  });
  const gaSent = trackGaLead(contentName);
  const ttSent = trackTikTokLead(contentName);
  return metaSent || gaSent || ttSent;
}

export function trackSubmitApplication(jobTitle: string, vacancyId?: string): boolean {
  const metaSent = trackMetaStandardEvent('SubmitApplication', {
    content_name: jobTitle || 'Career Application',
    vacancy_id: vacancyId,
  });
  const gaSent = trackGaSubmitApplication(jobTitle, vacancyId);
  const ttSent = trackTikTokSubmitApplication(jobTitle);
  return metaSent || gaSent || ttSent;
}

export function trackFindLocation(params: {
  action: 'gps_search' | 'google_maps_directions';
  locationName?: string;
  city?: string;
}): boolean {
  const metaSent = trackMetaStandardEvent('FindLocation', {
    action: params.action,
    content_name: params.locationName || 'Winsor Boutique',
    city: params.city,
  });
  const gaSent = trackGaFindLocation(params);
  return metaSent || gaSent;
}

export function trackCompleteRegistration(userId: string): boolean {
  const id = String(userId || '').trim();
  if (!id || typeof window === 'undefined') return false;

  const gaSent = trackGaSignUp(id);
  const ttSent = trackTikTokCompleteRegistration(id);

  const storageKey = `winsor_meta_reg_${id}`;
  try {
    if (window.localStorage.getItem(storageKey) === '1') {
      return gaSent || ttSent;
    }
  } catch {
    // Ignore storage read errors
  }

  const metaSent = trackMetaStandardEvent(
    'CompleteRegistration',
    { status: 'registered' },
    { eventID: `reg_${id}` }
  );

  if (metaSent) {
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage write errors
    }
  }

  return metaSent || gaSent || ttSent;
}
