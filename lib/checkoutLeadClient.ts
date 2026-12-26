'use client';

export type CheckoutLeadSourceClient =
  | 'buy_now_guest'
  | 'buy_now_member'
  | 'cart_guest'
  | 'cart_member';

export type CheckoutLeadStageClient =
  | 'delivery_form'
  | 'review'
  | 'payment'
  | 'payment_initiated'
  | 'order_placed';

export interface CheckoutLeadItemPayload {
  productId: string;
  productTitle: string;
  productModelNo?: string;
  productThumbnail?: string;
  colorVariant?: string;
  quantity: number;
  price: number;
}

export interface CheckoutLeadCustomerPayload {
  name?: string;
  email?: string;
  mobileCode?: string;
  mobile?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  country?: string;
}

export interface CheckoutLeadPayload {
  sessionId: string;
  source: CheckoutLeadSourceClient;
  stage: CheckoutLeadStageClient;
  customer: CheckoutLeadCustomerPayload;
  items: CheckoutLeadItemPayload[];
  subtotal: number;
  couponCode?: string | null;
  discountAmount?: number;
  finalTotal: number;
  paymentMethod?: 'card' | 'koko' | 'bank_transfer' | null;
  orderRef?: string | null;
  pageUrl?: string;
  clerkId?: string | null;
}

export function createCheckoutLeadSessionId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `cl_${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function hasCapturableLeadData(customer?: CheckoutLeadCustomerPayload | null): boolean {
  if (!customer) return false;
  const name = (customer.name || '').trim();
  const email = (customer.email || '').trim();
  const mobileDigits = (customer.mobile || '').replace(/\D/g, '');
  const address = (customer.address || '').trim();
  return (
    name.length >= 2 ||
    email.length >= 3 ||
    mobileDigits.length >= 5 ||
    address.length >= 4
  );
}

/**
 * Strictly non-blocking, fire-and-forget checkout lead capture.
 * Never throws and never interferes with checkout or payment flows.
 */
export function sendCheckoutLead(
  payload: CheckoutLeadPayload,
  options?: { beacon?: boolean }
): void {
  try {
    if (typeof window === 'undefined') return;
    if (!payload.sessionId || !hasCapturableLeadData(payload.customer)) return;

    const bodyStr = JSON.stringify({
      ...payload,
      pageUrl: payload.pageUrl || window.location.pathname || '',
    });

    if (options?.beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([bodyStr], { type: 'application/json' });
        const queued = navigator.sendBeacon('/api/checkout-leads', blob);
        if (queued) return;
      } catch {
        // Fall through to keepalive fetch
      }
    }

    fetch('/api/checkout-leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyStr,
      keepalive: true,
    }).catch(() => {
      // Silently ignore network errors so checkout UX is never affected
    });
  } catch {
    // Never propagate errors into checkout components
  }
}
