import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import Customer from '@/lib/models/Customer';
import { previewCouponForOrder } from '@/lib/couponHelper';
import {
  resolvePublicOrigin,
  sanitizeInternalReturnPath,
} from '@/lib/paymentsLk';
import {
  buildKokoOrderCreatePayload,
  KokoApiError,
  normalizeSriLankanMobileForKoko,
  signKokoCallbackCode,
  signKokoResultToken,
  splitCustomerFullName,
} from '@/lib/koko';
import {
  OrderValidationError,
  resolveOrderItemsFromDb,
  sanitizeOrderText,
} from '@/lib/orderFulfillment';
import { CheckoutSource } from '@/types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_REGEX = /^[\d\s\-+]{6,20}$/;

const kokoCheckoutLimiter = new RateLimiterMemory({
  points: 20,
  duration: 300,
});

function validateShippingAddress(raw: any): {
  address: string;
  city: string;
  postalCode: string;
  country: string;
  mobile: string;
  mobileCode: string;
} {
  if (!raw || typeof raw !== 'object') {
    throw new OrderValidationError('Complete shipping address is required.', 400);
  }
  const address = sanitizeOrderText(raw.address, 300);
  const city = sanitizeOrderText(raw.city, 120);
  const postalCode = sanitizeOrderText(raw.postalCode, 30);
  const country = sanitizeOrderText(raw.country, 80);
  const mobile = sanitizeOrderText(raw.mobile, 30);
  const mobileCode = sanitizeOrderText(raw.mobileCode, 10);

  if (!address || !city || !postalCode || !country || !mobile || !mobileCode) {
    throw new OrderValidationError('Complete shipping address is required.', 400);
  }
  return { address, city, postalCode, country, mobile, mobileCode };
}

export async function POST(req: NextRequest) {
  let createdOrderId: string | null = null;

  const clientIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  try {
    await kokoCheckoutLimiter.consume(clientIp);
  } catch {
    return NextResponse.json(
      { success: false, error: 'Too many checkout attempts. Please wait a few minutes and try again.' },
      { status: 429 }
    );
  }

  try {
    await connectDB();

    const body = await req.json();
    const isGuest = Boolean(body?.isGuest);
    const items = body?.items;
    const rawShippingAddress = body?.shippingAddress;
    const guestInfo = body?.guestInfo;
    const couponCode = body?.couponCode;
    const validationToken = body?.validationToken;
    const isGiftFlag = Boolean(body?.isGift);
    const requestedSource = body?.checkoutSource as CheckoutSource | undefined;

    const checkoutSource: CheckoutSource = isGuest
      ? (requestedSource === 'guest_cart' ? 'guest_cart' : 'guest_buy_now')
      : (requestedSource === 'buy_now' ? 'buy_now' : 'cart');

    const defaultReturnPath =
      checkoutSource === 'cart' || checkoutSource === 'guest_cart' ? '/cart' : '/collections';
    const returnPath = sanitizeInternalReturnPath(body?.returnPath, defaultReturnPath);

    let authenticatedClerkId: string | null = null;
    let resolvedName = '';
    let resolvedEmail = '';
    let resolvedMobile = '';

    if (!isGuest) {
      const userId = await getVerifiedClerkUserId(req);
      if (!userId) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized. Please sign in or continue as guest.' },
          { status: 401 }
        );
      }
      if (typeof body?.clerkId === 'string' && body.clerkId && body.clerkId !== userId) {
        return NextResponse.json(
          { success: false, error: 'Account session mismatch.' },
          { status: 403 }
        );
      }
      authenticatedClerkId = userId;

      resolvedName = sanitizeOrderText(body?.customerName, 80);
      resolvedEmail = sanitizeOrderText(body?.customerEmail, 254).toLowerCase();
      resolvedMobile = sanitizeOrderText(body?.customerMobile, 40);

      if (!resolvedEmail || !resolvedName || !resolvedMobile) {
        const customerDoc = await Customer.findOne({ clerkId: userId }).lean() as any;
        if (customerDoc) {
          if (!resolvedEmail && customerDoc.email) resolvedEmail = String(customerDoc.email).toLowerCase().trim();
          if (!resolvedName && customerDoc.name) resolvedName = sanitizeOrderText(customerDoc.name, 80);
          if (!resolvedMobile && customerDoc.mobile) {
            resolvedMobile = `${customerDoc.mobileCode || ''} ${customerDoc.mobile}`.trim();
          }
        }
      }
    } else {
      if (!guestInfo || typeof guestInfo !== 'object') {
        throw new OrderValidationError('Guest contact information is required.', 400);
      }
      resolvedName = sanitizeOrderText(guestInfo.name, 80);
      resolvedEmail = sanitizeOrderText(guestInfo.email, 254).toLowerCase();
      resolvedMobile = sanitizeOrderText(guestInfo.mobile, 40);

      if (!resolvedName || resolvedName.length < 2) {
        throw new OrderValidationError('Please provide your full name.', 400);
      }
      if (!EMAIL_REGEX.test(resolvedEmail)) {
        throw new OrderValidationError('Please provide a valid email address.', 400);
      }
      if (!MOBILE_REGEX.test(resolvedMobile)) {
        throw new OrderValidationError('Please provide a valid mobile number.', 400);
      }
    }

    const shippingAddress = validateShippingAddress(rawShippingAddress);
    if (!resolvedMobile) {
      resolvedMobile = `${shippingAddress.mobileCode} ${shippingAddress.mobile}`.trim();
    }

    // 1. Validate & price all items authoritatively from MongoDB
    const { validatedItems, serverSubtotal, hasGifts } = await resolveOrderItemsFromDb(items, {
      allowGiftMetadata: !isGuest,
    });

    // 2. Verify coupon read-only (consumed atomically ONLY when Koko confirms payment)
    const couponResult = await previewCouponForOrder({
      couponCode,
      validationToken,
      subtotal: serverSubtotal,
      expectedClerkId: authenticatedClerkId,
    });

    if (!couponResult.ok) {
      return NextResponse.json(
        { success: false, error: couponResult.error },
        { status: couponResult.status }
      );
    }

    const finalTotal = couponResult.appliedCouponCode ? couponResult.finalTotal : serverSubtotal;

    // 3. Generate unique server-authoritative order reference & unique Koko order ID
    const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const orderRef = isGuest
      ? `WG-${randomSuffix}`
      : checkoutSource === 'buy_now'
      ? `WN-${randomSuffix}`
      : `WNS-2026-${randomSuffix}`;

    const kokoOrderId = `WK${Date.now().toString().slice(-6)}${randomSuffix}`;

    // 4. Build compact HMAC callback URLs (< 100 chars, VARCHAR(255)-safe for Koko DB)
    //    and a signed result JWT for /checkout/result confirmation.
    const origin = resolvePublicOrigin(req);
    const callbackCode = signKokoCallbackCode(orderRef, kokoOrderId);
    const resultToken = signKokoResultToken({
      orderRef,
      kokoOrderId,
      source: checkoutSource,
      returnPath,
    });

    const returnUrl = `${origin}/api/payment/koko/return/${encodeURIComponent(orderRef)}/${callbackCode}`;
    const cancelUrl = `${origin}/api/payment/koko/cancel/${encodeURIComponent(orderRef)}/${callbackCode}`;
    const responseUrl = `${origin}/api/payment/koko/webhook`;

    const totalItems = validatedItems.reduce((sum, item) => sum + item.quantity, 0);
    const description = totalItems === 1 ? '1 Product' : `${totalItems} products`;
    const { firstName, lastName } = splitCustomerFullName(resolvedName);
    const kokoMobile = normalizeSriLankanMobileForKoko(
      shippingAddress.mobileCode,
      shippingAddress.mobile
    );

    // 5. Build and RSA-SHA256 sign Koko orderCreate form payload BEFORE creating order
    const formPayload = buildKokoOrderCreatePayload({
      amountLkr: finalTotal,
      kokoOrderId,
      reference: orderRef,
      firstName,
      lastName,
      email: resolvedEmail || 'orders@winsorbrand.com',
      mobile: kokoMobile,
      description,
      returnUrl,
      cancelUrl,
      responseUrl,
    });

    // 6. Create pending Koko order draft (hidden until Koko confirms payment)
    const newOrder = await Order.create({
      clerkId: authenticatedClerkId,
      isGuestOrder: isGuest,
      guestName: isGuest ? resolvedName : null,
      guestEmail: isGuest ? resolvedEmail : null,
      guestMobile: isGuest ? resolvedMobile : null,
      customerName: resolvedName || 'Valued Client',
      customerEmail: resolvedEmail || null,
      customerMobile: resolvedMobile || null,
      orderRef,
      items: validatedItems,
      shippingAddress,
      subtotal: serverSubtotal,
      status: 'pending',
      isGift: !isGuest && (isGiftFlag || hasGifts),
      couponCode: couponResult.appliedCouponCode,
      couponDiscountPercent: couponResult.couponDiscountPercent,
      couponDiscountAmount: couponResult.couponDiscountAmount,
      finalTotal,
      paymentMethod: 'koko',
      paymentStatus: 'pending',
      paymentProvider: 'koko',
      kokoOrderId,
      kokoMode: formPayload.mode,
      checkoutSource,
      inventoryCommitted: false,
      couponCommitted: false,
    });

    createdOrderId = newOrder._id.toString();

    return NextResponse.json({
      success: true,
      data: {
        actionUrl: formPayload.actionUrl,
        fields: formPayload.fields,
        orderRef,
        kokoOrderId,
        resultToken,
      },
    });
  } catch (error: any) {
    if (createdOrderId) {
      try {
        await Order.deleteOne({
          _id: createdOrderId,
          paymentStatus: 'pending',
          inventoryCommitted: false,
        });
      } catch (cleanupErr) {
        console.warn('[Koko Checkout] Cleanup failed for order:', createdOrderId, cleanupErr);
      }
    }

    if (error instanceof OrderValidationError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status }
      );
    }

    if (error instanceof KokoApiError) {
      console.error('[Koko Checkout] Configuration/validation error:', {
        status: error.status,
        code: error.code,
        message: error.message,
      });
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status >= 400 && error.status < 500 ? error.status : 500 }
      );
    }

    console.error('[Koko Checkout] Unexpected error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to initiate Koko checkout.' },
      { status: 500 }
    );
  }
}
