import { NextRequest, NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { getClientIp } from '@/lib/clientIp';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { uploadToCloudinary } from '@/lib/models/uploadToCloudinary';

// ──────────────────────────────────────────────────────────────────────────────
// POST /api/payment/bank-receipt
//
// Security controls:
//   • Per-IP rate limiting (15 uploads / 15 min)
//   • MIME type validated server-side (and matched against data-URI header if present)
//   • File size limited to 10 MB
//   • Strict order ownership verification (signed-in users cannot claim guest orders)
//   • Blocks overwriting receipts on already-paid or cancelled orders
// ──────────────────────────────────────────────────────────────────────────────

const receiptLimiter = new RateLimiterMemory({
  points: 15,
  duration: 900, // 15 minutes
});

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    try {
      await receiptLimiter.consume(ip);
    } catch (rlErr: any) {
      const retrySecs = Math.max(1, Math.round((rlErr?.msBeforeNext || 60000) / 1000));
      return NextResponse.json(
        { success: false, error: 'Too many receipt upload attempts. Please wait and try again.' },
        { status: 429, headers: { 'Retry-After': String(retrySecs) } }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request body.' },
        { status: 400 }
      );
    }

    const { orderRef, fileBase64, mimeType, isGuest = false, guestEmail, clerkId } = body;

    // ── 1. Presence validation ────────────────────────────────────────────────
    if (
      typeof orderRef !== 'string' ||
      !orderRef.trim() ||
      typeof fileBase64 !== 'string' ||
      !fileBase64.trim() ||
      typeof mimeType !== 'string' ||
      !mimeType.trim()
    ) {
      return NextResponse.json(
        { success: false, error: 'orderRef, fileBase64, and mimeType are required.' },
        { status: 400 }
      );
    }

    const cleanOrderRef = orderRef.trim().slice(0, 60);
    const normalizedMime = mimeType.toLowerCase().trim();

    // ── 2. MIME type whitelist (server-enforced + data-URI prefix validation) ─
    if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
      return NextResponse.json(
        { success: false, error: 'Invalid file type. Only PDF, JPG, PNG, or WEBP are accepted.' },
        { status: 400 }
      );
    }

    if (fileBase64.startsWith('data:')) {
      const headerMatch = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,/i.exec(fileBase64);
      if (!headerMatch || !ALLOWED_MIME_TYPES.has(headerMatch[1].toLowerCase())) {
        return NextResponse.json(
          { success: false, error: 'Invalid file encoding. Only PDF, JPG, PNG, or WEBP are accepted.' },
          { status: 400 }
        );
      }
    }

    // ── 3. File size check (approximate via base64 length) ────────────────────
    const base64Data = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const estimatedBytes = Math.ceil(base64Data.length * 0.75);
    if (estimatedBytes > MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: 'File too large. Maximum allowed size is 10 MB.' },
        { status: 400 }
      );
    }

    await connectDB();

    // ── 4. Strict order ownership verification ────────────────────────────────
    let order;

    if (!isGuest) {
      const userId = await getVerifiedClerkUserId(req);

      if (!userId) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized. Please sign in.' },
          { status: 401 }
        );
      }

      if (typeof clerkId === 'string' && clerkId.trim() && clerkId.trim() !== userId) {
        return NextResponse.json(
          { success: false, error: 'Account session mismatch.' },
          { status: 403 }
        );
      }

      order = await Order.findOne({ orderRef: cleanOrderRef });
      if (!order) {
        return NextResponse.json(
          { success: false, error: 'Order not found.' },
          { status: 404 }
        );
      }

      // Signed-in users must strictly own the order and can NEVER claim/hijack guest orders
      if (order.isGuestOrder || !order.clerkId || order.clerkId !== userId) {
        return NextResponse.json(
          { success: false, error: 'You are not authorised to submit a receipt for this order.' },
          { status: 403 }
        );
      }
    } else {
      if (!guestEmail || typeof guestEmail !== 'string') {
        return NextResponse.json(
          { success: false, error: 'guestEmail is required for guest receipt uploads.' },
          { status: 400 }
        );
      }
      order = await Order.findOne({
        orderRef: cleanOrderRef,
        isGuestOrder: true,
        guestEmail: guestEmail.trim().toLowerCase(),
      });
    }

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found or you are not authorised to submit a receipt for this order.' },
        { status: 404 }
      );
    }

    if (order.paymentMethod !== 'bank_transfer') {
      return NextResponse.json(
        { success: false, error: 'Receipt upload is only valid for bank transfer orders.' },
        { status: 400 }
      );
    }

    if (order.paymentStatus === 'paid' || order.status === 'cancelled') {
      return NextResponse.json(
        { success: false, error: 'Cannot upload a receipt for an order that is already confirmed or cancelled.' },
        { status: 400 }
      );
    }

    // ── 5. Upload receipt to storage ──────────────────────────────────────────
    const cloudinaryResourceType =
      normalizedMime === 'application/pdf' ? 'auto' : 'image';

    const asset = await uploadToCloudinary(fileBase64, {
      folder: 'winsor/receipts',
      resourceType: cloudinaryResourceType,
    });

    // ── 6. Persist receipt URL on the order ───────────────────────────────────
    await Order.findByIdAndUpdate(order._id, {
      receiptUrl: asset.url,
      receiptPublicId: asset.publicId,
      paymentStatus: 'pending', // Admin must manually verify before marking paid & deducting stock
    });

    return NextResponse.json({
      success: true,
      data: { receiptUrl: asset.url },
    });
  } catch (error: any) {
    console.error('[Bank Receipt] Upload failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to upload receipt. Please try again.' },
      { status: 500 }
    );
  }
}
