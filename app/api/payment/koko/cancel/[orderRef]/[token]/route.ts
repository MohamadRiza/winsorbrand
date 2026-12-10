import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { resolvePublicOrigin } from '@/lib/paymentsLk';
import {
  signKokoResultToken,
  verifyKokoCallbackCode,
  verifyKokoResultToken,
} from '@/lib/koko';
import { markPendingCardOrderFailed } from '@/lib/orderFulfillment';
import type { CheckoutSource } from '@/types';

function cleanSegment(segment: string): string {
  const qIdx = segment.indexOf('?');
  return (qIdx === -1 ? segment : segment.slice(0, qIdx)).trim();
}

async function handleKokoCancel(
  req: NextRequest,
  context: { params: Promise<{ orderRef: string; token: string }> }
) {
  const rawParams = await context.params;
  const orderRefClean = cleanSegment(decodeURIComponent(rawParams.orderRef || ''));
  const tokenClean = cleanSegment(decodeURIComponent(rawParams.token || ''));

  const origin = resolvePublicOrigin(req);
  const legacyJwtPayload = verifyKokoResultToken(tokenClean);
  let redirectResultToken =
    legacyJwtPayload && legacyJwtPayload.orderRef === orderRefClean ? tokenClean : '';

  if (orderRefClean && tokenClean) {
    try {
      await connectDB();
      const order = await Order.findOne({ orderRef: orderRefClean, paymentMethod: 'koko' });
      const isAuthorized = Boolean(
        (legacyJwtPayload && legacyJwtPayload.orderRef === orderRefClean) ||
          (order &&
            order.kokoOrderId &&
            verifyKokoCallbackCode(orderRefClean, String(order.kokoOrderId), tokenClean))
      );

      if (isAuthorized && order) {
        if (!redirectResultToken && order.kokoOrderId) {
          const source = (order.checkoutSource as CheckoutSource) || (order.isGuestOrder ? 'guest_buy_now' : 'cart');
          const returnPath = source === 'cart' || source === 'guest_cart' ? '/cart' : '/collections';
          redirectResultToken = signKokoResultToken({
            orderRef: order.orderRef,
            kokoOrderId: String(order.kokoOrderId),
            source,
            returnPath,
          });
        }

        if (order.paymentStatus !== 'paid') {
          await markPendingCardOrderFailed({
            orderId: order._id.toString(),
            reason: 'Koko payment was cancelled before completion.',
          });
        }
      }
    } catch (err) {
      console.warn('[Koko Cancel] Non-fatal cancel update warning:', err);
    }
  }

  if (!redirectResultToken) {
    return NextResponse.redirect(`${origin}/cart`, { status: 303 });
  }

  const dest = `${origin}/checkout/result?provider=koko&flow=cancel&ref=${encodeURIComponent(orderRefClean)}&token=${encodeURIComponent(redirectResultToken)}`;
  return NextResponse.redirect(dest, { status: 303 });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderRef: string; token: string }> }
) {
  return handleKokoCancel(req, context);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderRef: string; token: string }> }
) {
  return handleKokoCancel(req, context);
}
