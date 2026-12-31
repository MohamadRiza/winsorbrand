import { NextRequest, NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { KokoApiError, verifyKokoResultToken } from '@/lib/koko';
import {
  isOrderKokoConfirmed,
  markPendingCardOrderFailed,
  verifyAndSyncKokoOrder,
} from '@/lib/orderFulfillment';

function serializeKokoReceiptOrder(order: any, returnPath?: string) {
  const customerMobile =
    order.customerMobile ||
    order.guestMobile ||
    (order.shippingAddress?.mobileCode && order.shippingAddress?.mobile
      ? `${order.shippingAddress.mobileCode} ${order.shippingAddress.mobile}`.trim()
      : order.shippingAddress?.mobile || '');

  return {
    orderRef: order.orderRef,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod || 'koko',
    paymentProvider: 'koko',
    kokoOrderId: order.kokoOrderId || null,
    kokoTrnId: order.kokoTrnId || null,
    paymentsLkPaymentId: order.kokoTrnId || null,
    checkoutSource: order.checkoutSource || null,
    createdAt: order.createdAt,
    paidAt: order.paidAt || null,
    customerName: order.customerName || order.guestName || 'Valued Patron',
    customerEmail: order.customerEmail || order.guestEmail || '',
    customerMobile,
    shippingAddress: order.shippingAddress,
    items: (order.items || []).map((i: any) => ({
      productId: i.productId,
      productTitle: i.productTitle,
      productModelNo: i.productModelNo,
      productThumbnail: i.productThumbnail,
      colorVariant: i.colorVariant,
      quantity: i.quantity,
      price: i.price,
    })),
    subtotal: order.subtotal,
    couponCode: order.couponCode || null,
    couponDiscountPercent: order.couponDiscountPercent || 0,
    couponDiscountAmount: order.couponDiscountAmount || 0,
    finalTotal: order.finalTotal ?? order.subtotal,
    cardScheme: null,
    cardLast4: null,
    returnPath: returnPath || '/cart',
  };
}

const confirmRateLimiter = new RateLimiterMemory({
  points: 40,
  duration: 300,
});

export async function POST(req: NextRequest) {
  const clientIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown';
  try {
    await confirmRateLimiter.consume(clientIp);
  } catch {
    return NextResponse.json(
      { success: false, error: 'Too many payment verification attempts. Please wait a moment.' },
      { status: 429 }
    );
  }

  try {
    await connectDB();

    const body = await req.json();
    const orderRef = typeof body?.orderRef === 'string' ? body.orderRef.trim() : '';
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    const canceled = Boolean(body?.canceled);
    const failedHint = Boolean(body?.failed);

    if (!orderRef || !token) {
      return NextResponse.json(
        { success: false, error: 'Missing order confirmation credentials.' },
        { status: 400 }
      );
    }

    const tokenPayload = verifyKokoResultToken(token);
    if (!tokenPayload || tokenPayload.orderRef !== orderRef) {
      return NextResponse.json(
        { success: false, error: 'Invalid or expired Koko confirmation token.' },
        { status: 403 }
      );
    }

    const order = await Order.findOne({ orderRef });
    if (!order) {
      return NextResponse.json({
        success: true,
        data: {
          state: canceled ? 'canceled' : 'expired',
          reason: canceled
            ? 'Koko payment was cancelled before completion.'
            : 'This Koko checkout session expired before payment was completed.',
          canRetry: false,
          retryUrl: null,
          returnPath: tokenPayload.returnPath,
          orderRef,
          checkoutSource: tokenPayload.source,
        },
      });
    }

    if (order.paymentMethod !== 'koko') {
      return NextResponse.json(
        { success: false, error: 'This order is not linked to a Koko checkout session.' },
        { status: 400 }
      );
    }

    // 1. If already verified via signed webhook or return callback, return paid immediately
    if (isOrderKokoConfirmed(order)) {
      return NextResponse.json({
        success: true,
        data: {
          state: 'paid',
          order: serializeKokoReceiptOrder(order, tokenPayload.returnPath),
        },
      });
    }

    // 2. Query Koko orderView API authoritatively
    let syncResult: { confirmed: boolean; gatewayStatus: string; message: string; order: any } | null = null;
    try {
      syncResult = await verifyAndSyncKokoOrder(order.toObject(), req);
    } catch (viewErr) {
      console.warn('[Koko Confirm] orderView live query failed:', (viewErr as Error)?.message);
    }

    if (syncResult?.confirmed && syncResult.order) {
      return NextResponse.json({
        success: true,
        data: {
          state: 'paid',
          order: serializeKokoReceiptOrder(syncResult.order, tokenPayload.returnPath),
        },
      });
    }

    // Re-read DB in case concurrent webhook arrived while orderView ran
    const refreshed = await Order.findById(order._id).lean();
    if (refreshed && isOrderKokoConfirmed(refreshed)) {
      return NextResponse.json({
        success: true,
        data: {
          state: 'paid',
          order: serializeKokoReceiptOrder(refreshed, tokenPayload.returnPath),
        },
      });
    }

    const gwStatus = syncResult?.gatewayStatus || '';

    if (canceled || failedHint || gwStatus === 'canceled' || gwStatus === 'failed') {
      const reason =
        canceled || gwStatus === 'canceled'
          ? 'Koko payment was cancelled before completion.'
          : 'Koko payment could not be completed.';
      await markPendingCardOrderFailed({
        orderId: order._id.toString(),
        reason,
      });

      return NextResponse.json({
        success: true,
        data: {
          state: canceled || gwStatus === 'canceled' ? 'canceled' : 'failed',
          reason,
          canRetry: false,
          retryUrl: null,
          returnPath: tokenPayload.returnPath,
          orderRef: order.orderRef,
          checkoutSource: order.checkoutSource || tokenPayload.source,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        state: 'pending',
        gatewayStatus: gwStatus || 'processing',
        canRetry: false,
        retryUrl: null,
        returnPath: tokenPayload.returnPath,
        orderRef: order.orderRef,
        checkoutSource: order.checkoutSource || tokenPayload.source,
      },
    });
  } catch (error: any) {
    if (error instanceof KokoApiError) {
      return NextResponse.json(
        { success: false, error: error.message || 'Unable to verify payment status with Koko.' },
        { status: error.status >= 400 && error.status < 500 ? error.status : 502 }
      );
    }

    console.error('[Koko Confirm] Unexpected error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to confirm Koko payment.' },
      { status: 500 }
    );
  }
}
