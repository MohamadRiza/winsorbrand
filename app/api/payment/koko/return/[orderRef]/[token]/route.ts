import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { resolvePublicOrigin } from '@/lib/paymentsLk';
import {
  getKokoModeSafe,
  normalizeKokoStatus,
  signKokoResultToken,
  verifyKokoCallbackCode,
  verifyKokoCallbackSignature,
  verifyKokoResultToken,
} from '@/lib/koko';
import type { CheckoutSource } from '@/types';
import {
  finalizePaidKokoOrder,
  markPendingCardOrderFailed,
  verifyAndSyncKokoOrder,
} from '@/lib/orderFulfillment';

async function extractReturnParams(req: NextRequest): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  req.nextUrl.searchParams.forEach((v, k) => {
    out[k] = v;
  });

  if (req.method === 'POST') {
    try {
      const raw = await req.text();
      if (raw && raw.length <= 65_536) {
        const ct = (req.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              if (v !== undefined && v !== null) out[k] = String(v);
            }
          }
        } else {
          const sp = new URLSearchParams(raw);
          sp.forEach((v, k) => {
            out[k] = v;
          });
        }
      }
    } catch {
      // ignore body parse errors
    }
  }

  return out;
}

function stripInjectedQueryFromSegment(segment: string): { clean: string; extra: URLSearchParams } {
  const qIdx = segment.indexOf('?');
  if (qIdx === -1) return { clean: segment, extra: new URLSearchParams() };
  return {
    clean: segment.slice(0, qIdx),
    extra: new URLSearchParams(segment.slice(qIdx + 1)),
  };
}

async function handleKokoReturn(
  req: NextRequest,
  context: { params: Promise<{ orderRef: string; token: string }> }
) {
  const rawParams = await context.params;
  const orderRefClean = stripInjectedQueryFromSegment(decodeURIComponent(rawParams.orderRef || '')).clean.trim();
  const tokenExtracted = stripInjectedQueryFromSegment(decodeURIComponent(rawParams.token || ''));
  const tokenClean = tokenExtracted.clean.trim();

  const params = await extractReturnParams(req);
  tokenExtracted.extra.forEach((v, k) => {
    if (!params[k]) params[k] = v;
  });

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
          const cbOrderId = (params.orderId || params._orderId || order.kokoOrderId || '').trim();
          const cbTrnId = (params.trnId || '').trim();
          const cbStatus = (params.status || '').trim();
          const cbDesc = typeof params.desc === 'string' ? params.desc : '';
          const cbSig = (params.signature || '').trim();
          const normalized = normalizeKokoStatus(cbStatus);

          let fulfilledViaSignedReturn = false;
          if (normalized === 'SUCCESS' && cbSig && cbOrderId && cbTrnId) {
            const validSig = verifyKokoCallbackSignature({
              orderId: cbOrderId,
              trnId: cbTrnId,
              status: cbStatus,
              desc: cbDesc,
              signature: cbSig,
            });
            if (validSig) {
              const res = await finalizePaidKokoOrder({
                order,
                kokoOrderId: cbOrderId,
                trnId: cbTrnId,
                mode: getKokoModeSafe(),
              });
              fulfilledViaSignedReturn = res.ok;
            }
          }

          if (!fulfilledViaSignedReturn) {
            if (normalized === 'CANCELED' || normalized === 'FAILED') {
              await markPendingCardOrderFailed({
                orderId: order._id.toString(),
                reason:
                  normalized === 'CANCELED'
                    ? 'Koko payment was cancelled before completion.'
                    : 'Koko payment was not completed.',
              });
            } else {
              try {
                await verifyAndSyncKokoOrder(order.toObject());
              } catch (syncErr) {
                console.warn('[Koko Return] Live orderView check deferred to result page:', (syncErr as Error)?.message);
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('[Koko Return] Non-fatal return processing warning:', err);
    }
  }

  if (!redirectResultToken) {
    return NextResponse.redirect(`${origin}/cart`, { status: 303 });
  }

  const normalizedHint = normalizeKokoStatus(params.status);
  const flowParam =
    normalizedHint === 'CANCELED'
      ? '&flow=cancel'
      : normalizedHint === 'FAILED'
      ? '&flow=failed'
      : '';

  const dest = `${origin}/checkout/result?provider=koko&ref=${encodeURIComponent(orderRefClean)}&token=${encodeURIComponent(redirectResultToken)}${flowParam}`;
  return NextResponse.redirect(dest, { status: 303 });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderRef: string; token: string }> }
) {
  return handleKokoReturn(req, context);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orderRef: string; token: string }> }
) {
  return handleKokoReturn(req, context);
}
