import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { getClientIp } from '@/lib/clientIp';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import Customer from '@/lib/models/Customer';
import Product from '@/lib/models/Product';
import TrackingLockout from '@/lib/models/TrackingLockout';
import {
  isPlacedOrder,
  verifyAndSyncKokoOrder,
  verifyAndSyncPaymentsLkOrder,
} from '@/lib/orderFulfillment';

const MAX_ALLOWED_WRONG_TRIES = 3; // Block only when wrong tries > 3 (i.e. on 4th failed attempt)
const LOCKOUT_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

function formatRemainingBlockTime(msLeft: number): string {
  const totalMinutes = Math.max(1, Math.ceil(msLeft / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours >= 1) {
    return mins > 0
      ? `${hours} hour${hours > 1 ? 's' : ''} ${mins} min${mins > 1 ? 's' : ''}`
      : `${hours} hour${hours > 1 ? 's' : ''}`;
  }
  return `${totalMinutes} minute${totalMinutes > 1 ? 's' : ''}`;
}

/**
 * Records a failed tracking attempt for an IP address.
 * Allows up to 3 wrong attempts; if wrong tries exceed 3 (> 3), blocks the IP for 24 hours.
 */
async function recordFailedTrackingAttempt(ip: string): Promise<{
  blocked: boolean;
  failedAttempts: number;
  retryAfterSec: number;
}> {
  const now = new Date();
  const nowMs = now.getTime();
  const next24h = new Date(nowMs + LOCKOUT_DURATION_MS);

  const existing = await TrackingLockout.findOne({ ip });

  // Start a fresh 24h tracking window if no record exists, the window expired, or a prior block elapsed
  const windowExpired =
    !existing ||
    (existing.blockedUntil && existing.blockedUntil.getTime() <= nowMs) ||
    nowMs - new Date(existing.windowStartedAt).getTime() >= LOCKOUT_DURATION_MS;

  if (windowExpired) {
    await TrackingLockout.findOneAndUpdate(
      { ip },
      {
        $set: {
          failedAttempts: 1,
          windowStartedAt: now,
          blockedUntil: null,
          expiresAt: next24h,
        },
      },
      { upsert: true, new: true }
    );
    return { blocked: false, failedAttempts: 1, retryAfterSec: 0 };
  }

  const nextAttempts = (existing.failedAttempts || 0) + 1;
  const shouldBlock = nextAttempts > MAX_ALLOWED_WRONG_TRIES;
  const blockedUntil = shouldBlock ? next24h : null;

  await TrackingLockout.updateOne(
    { _id: existing._id },
    {
      $set: {
        failedAttempts: nextAttempts,
        blockedUntil,
        expiresAt: next24h,
      },
    }
  );

  return {
    blocked: shouldBlock,
    failedAttempts: nextAttempts,
    retryAfterSec: shouldBlock ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
  };
}

function buildFailedAttemptResponse(result: {
  blocked: boolean;
  failedAttempts: number;
  retryAfterSec: number;
}) {
  if (result.blocked) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Too many failed tracking attempts. Your IP address has been blocked for 24 hours. Please try again later.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(result.retryAfterSec) },
      }
    );
  }

  const remaining = MAX_ALLOWED_WRONG_TRIES - result.failedAttempts;
  const suffix =
    remaining > 0
      ? ` (${remaining} attempt${remaining === 1 ? '' : 's'} remaining before 24-hour lockout.)`
      : ' (Final warning: next failed attempt will block your IP address for 24 hours.)';

  return NextResponse.json(
    {
      success: false,
      error: `Order reference or mobile number does not match our records.${suffix}`,
    },
    { status: 403 }
  );
}

/**
 * Strictly verify that a caller-supplied mobile number matches one of the order's stored phone numbers.
 * Never permits short substring matches (e.g. a single digit like "7").
 */
function matchesRegisteredMobile(inputMobile: string, candidates: string[]): boolean {
  const cleanDigits = (m?: string | null) => (m ? m.replace(/\D/g, '') : '');
  const stripZero = (s: string) => s.replace(/^0+/, '');

  const inputDigits = cleanDigits(inputMobile);
  if (inputDigits.length < 7 || inputDigits.length > 15) {
    return false;
  }
  const inputStripped = stripZero(inputDigits);
  if (inputStripped.length < 7) {
    return false;
  }

  return candidates.some((cand) => {
    const candDigits = cleanDigits(cand);
    if (candDigits.length < 7) return false;
    const candStripped = stripZero(candDigits);
    if (candStripped.length < 7) return false;

    if (candDigits === inputDigits || candStripped === inputStripped) {
      return true;
    }

    // Match full 9-digit national subscriber numbers across country-code formats
    // (e.g., 0771234567, +94771234567, 94771234567, 771234567 -> all share last 9 digits)
    if (candDigits.length >= 9 && inputDigits.length >= 9) {
      return candDigits.slice(-9) === inputDigits.slice(-9);
    }

    return false;
  });
}

export async function GET(req: NextRequest) {
  try {
    await connectDB();

    const ip = getClientIp(req).slice(0, 64);

    // 1. Check active 24-hour IP block BEFORE touching orders
    const lockout = await TrackingLockout.findOne({ ip }).lean() as any;
    if (lockout?.blockedUntil) {
      const msLeft = new Date(lockout.blockedUntil).getTime() - Date.now();
      if (msLeft > 0) {
        const retrySec = Math.max(1, Math.ceil(msLeft / 1000));
        return NextResponse.json(
          {
            success: false,
            error: `Too many failed tracking attempts. Your IP address is temporarily blocked for 24 hours. Please try again in ${formatRemainingBlockTime(msLeft)}.`,
          },
          {
            status: 429,
            headers: { 'Retry-After': String(retrySec) },
          }
        );
      }
    }

    const { searchParams } = new URL(req.url);
    const rawRef = (searchParams.get('ref')?.trim() || '').slice(0, 60);
    const mobile = (
      searchParams.get('mobile')?.trim() ||
      searchParams.get('phone')?.trim() ||
      ''
    ).slice(0, 32);

    // Strictly verify Clerk session cryptographically — NEVER trust `?clerkId=` query parameter
    const verifiedUserId = await getVerifiedClerkUserId(req);

    if (!rawRef) {
      return NextResponse.json(
        { success: false, error: 'Order reference is required.' },
        { status: 400 }
      );
    }

    // Require mobile number for unauthenticated guests before counting as a failed guess
    if (!verifiedUserId && !mobile) {
      return NextResponse.json(
        {
          success: false,
          error: 'Registered mobile number is required to view tracking records for this order.',
        },
        { status: 400 }
      );
    }

    // Case-insensitive exact match for orderRef
    const orderRefRegex = new RegExp(
      `^${rawRef.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&')}$`,
      'i'
    );

    let order: any = await Order.findOne({ orderRef: orderRefRegex });

    if (order && !isPlacedOrder(order)) {
      try {
        const plain = order.toObject ? order.toObject() : order;
        const synced =
          plain.paymentMethod === 'koko'
            ? await verifyAndSyncKokoOrder(plain)
            : await verifyAndSyncPaymentsLkOrder(plain);
        order = synced.order;
      } catch {
        // ignore transient gateway error; fall through to placed-order check
      }
    }

    if (!order || !isPlacedOrder(order)) {
      const failResult = await recordFailedTrackingAttempt(ip);
      return buildFailedAttemptResponse(failResult);
    }

    // Extract candidate mobile numbers stored on the order document
    const candidateNumbers = [
      order.customerMobile,
      order.guestMobile,
      order.shippingAddress?.mobile,
      order.shippingAddress?.mobileCode && order.shippingAddress?.mobile
        ? `${order.shippingAddress.mobileCode}${order.shippingAddress.mobile}`
        : null,
    ].filter(Boolean) as string[];

    const isOwnerAuthenticated = Boolean(
      verifiedUserId && order.clerkId && order.clerkId === verifiedUserId
    );
    const isMobileMatch = mobile ? matchesRegisteredMobile(mobile, candidateNumbers) : false;

    if (!isOwnerAuthenticated && !isMobileMatch) {
      if (!mobile) {
        return NextResponse.json(
          {
            success: false,
            error: 'Registered mobile number is required to view tracking records for this order.',
          },
          { status: 400 }
        );
      }
      const failResult = await recordFailedTrackingAttempt(ip);
      return buildFailedAttemptResponse(failResult);
    }

    // Successful verification — reset any non-blocked failed attempts for this IP
    if (lockout && !lockout.blockedUntil) {
      await TrackingLockout.deleteOne({ ip, blockedUntil: null }).catch(() => {});
    }

    // Extract formatted phone number with country code
    let orderMobile = order.customerMobile || order.guestMobile || '';
    if (!orderMobile && order.shippingAddress?.mobile) {
      const code = order.shippingAddress.mobileCode || '';
      orderMobile =
        code && !order.shippingAddress.mobile.startsWith('+')
          ? `${code} ${order.shippingAddress.mobile}`.trim()
          : order.shippingAddress.mobile;
    }

    if (!orderMobile && order.clerkId) {
      try {
        const cust = (await Customer.findOne({ clerkId: order.clerkId }).lean()) as any;
        if (cust?.mobile) {
          const code = cust.mobileCode || '';
          orderMobile =
            code && !cust.mobile.startsWith('+')
              ? `${code} ${cust.mobile}`.trim()
              : cust.mobile;
        }
      } catch {
        // ignore
      }
    }

    // Collect productIds to ensure variant image lookup fallback for historical orders
    const productIds = Array.from(
      new Set((order.items || []).map((i: any) => i.productId).filter(Boolean))
    );
    const products =
      productIds.length > 0
        ? await Product.find({ _id: { $in: productIds } } as any)
            .select('_id thumbnail colorVariants')
            .lean()
        : [];
    const productMap = new Map(products.map((p: any) => [p._id.toString(), p]));

    const enrichedItems = (order.items || []).map((item: any) => {
      let thumbnail = item.productThumbnail;
      if (item.productId && item.colorVariant) {
        const prod = productMap.get(item.productId.toString());
        const variant = prod?.colorVariants?.find((v: any) => v.colorName === item.colorVariant);
        if (variant?.image?.url) {
          thumbnail = variant.image.url;
        }
      }
      return {
        productId: item.productId,
        productTitle: item.productTitle,
        productModelNo: item.productModelNo,
        productThumbnail: thumbnail || item.productThumbnail,
        colorVariant: item.colorVariant,
        quantity: item.quantity,
        price: item.price,
      };
    });

    return NextResponse.json({
      success: true,
      data: {
        orderRef: order.orderRef,
        status: order.status || 'pending',
        createdAt: order.createdAt,
        subtotal: order.subtotal || 0,
        couponCode: order.couponCode || null,
        couponDiscountPercent: order.couponDiscountPercent || 0,
        couponDiscountAmount: order.couponDiscountAmount || 0,
        finalTotal: order.finalTotal ?? order.subtotal ?? 0,
        mobile: orderMobile,
        items: enrichedItems,
        shippingAddress: {
          address: order.shippingAddress?.address || '',
          city: order.shippingAddress?.city || '',
          country: order.shippingAddress?.country || 'LK',
          postalCode: order.shippingAddress?.postalCode || '',
          mobile: orderMobile,
          mobileCode: order.shippingAddress?.mobileCode || '',
        },
        guestName:
          order.guestName || (order.shippingAddress?.address ? 'Valued Client' : 'Customer'),
        customerName: order.customerName || order.guestName || 'Valued Client',
        customerEmail: order.customerEmail || order.guestEmail || '',
        customerMobile: order.customerMobile || order.guestMobile || orderMobile,
        paymentMethod: order.paymentMethod || 'card',
        paymentStatus:
          order.paymentStatus || (order.paymentMethod === 'bank_transfer' ? 'pending' : 'paid'),
      },
    });
  } catch (error: any) {
    console.error('Order tracking API error:', error);
    return NextResponse.json(
      { success: false, error: 'Server error while tracking order.' },
      { status: 500 }
    );
  }
}
