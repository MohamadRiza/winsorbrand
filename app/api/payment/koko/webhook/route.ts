import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import {
  getKokoConfig,
  normalizeKokoStatus,
  verifyKokoCallbackSignature,
} from '@/lib/koko';
import {
  finalizePaidKokoOrder,
  markPendingCardOrderFailed,
} from '@/lib/orderFulfillment';

function parseCallbackParams(rawBody: string, contentType: string, reqUrl: string): Record<string, string> {
  const out: Record<string, string> = {};

  // Also include query string params if any
  try {
    const u = new URL(reqUrl);
    u.searchParams.forEach((v, k) => {
      out[k] = v;
    });
  } catch {
    // ignore
  }

  if (!rawBody) return out;

  if (contentType.toLowerCase().includes('application/json')) {
    try {
      const json = JSON.parse(rawBody);
      if (json && typeof json === 'object') {
        for (const [k, v] of Object.entries(json)) {
          if (v !== undefined && v !== null) out[k] = String(v);
        }
      }
      return out;
    } catch {
      // fall through to URLSearchParams
    }
  }

  const sp = new URLSearchParams(rawBody);
  sp.forEach((v, k) => {
    out[k] = v;
  });
  return out;
}

/**
 * POST /api/payment/koko/webhook
 *
 * Koko `_responseUrl` backend callback endpoint (`application/x-www-form-urlencoded` or JSON).
 * Verifies Koko's RSA-SHA256 signature with Koko's Public Key over `orderId + trnId + status (+ desc)`
 * before fulfilling or updating any order.
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    if (rawBody.length > 131_072) {
      return new NextResponse('Payload too large', { status: 413 });
    }

    const contentType = req.headers.get('content-type') || '';
    const params = parseCallbackParams(rawBody, contentType, req.url);

    const orderId = (params.orderId || params._orderId || '').trim();
    const trnId = (params.trnId || '').trim();
    const rawStatus = (params.status || '').trim();
    const desc = typeof params.desc === 'string' ? params.desc : '';
    const signature = (params.signature || '').trim();

    if (!orderId || !rawStatus) {
      return new NextResponse('OK', { status: 200 });
    }

    let cfg;
    try {
      cfg = getKokoConfig();
    } catch (cfgErr) {
      console.error('[Koko Webhook] Koko configuration error:', cfgErr);
      return new NextResponse('Server configuration error', { status: 500 });
    }

    const sigValid = verifyKokoCallbackSignature({
      orderId,
      trnId,
      status: rawStatus,
      desc,
      signature,
      publicKeyPem: cfg.publicKey,
    });

    if (!sigValid) {
      console.warn(`[Koko Webhook] Rejected invalid signature for orderId=${orderId} status=${rawStatus}`);
      return new NextResponse('OK', { status: 200 });
    }

    await connectDB();

    const order = await Order.findOne({
      paymentMethod: 'koko',
      $or: [{ kokoOrderId: orderId }, { orderRef: orderId }],
    });

    if (!order) {
      console.warn(`[Koko Webhook] Verified callback for unknown orderId=${orderId}`);
      return new NextResponse('OK', { status: 200 });
    }

    const normalized = normalizeKokoStatus(rawStatus);

    if (normalized === 'SUCCESS') {
      const result = await finalizePaidKokoOrder({
        order,
        kokoOrderId: orderId,
        trnId: trnId || `koko_${orderId}`,
        mode: cfg.mode,
      });

      if (!result.ok) {
        console.warn(`[Koko Webhook] Fulfillment rejected for ${order.orderRef}: ${result.reason}`);
      } else {
        console.log(
          `[Koko Webhook] Order ${order.orderRef} confirmed PAID via Koko (trnId=${trnId}, alreadyPaid=${result.alreadyPaid})`
        );
      }
    } else if (normalized === 'CANCELED' || normalized === 'FAILED') {
      const reason =
        normalized === 'CANCELED'
          ? 'Koko payment was cancelled by customer.'
          : `Koko payment failed (${rawStatus}).`;
      await markPendingCardOrderFailed({
        orderId: order._id.toString(),
        reason,
      });
      console.log(`[Koko Webhook] Order ${order.orderRef} marked failed: ${reason}`);
    }

    return new NextResponse('OK', { status: 200 });
  } catch (error) {
    console.error('[Koko Webhook] Unexpected error:', error);
    return new NextResponse('Error', { status: 500 });
  }
}
