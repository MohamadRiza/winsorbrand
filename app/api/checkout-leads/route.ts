import { NextRequest, NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { connectDB } from '@/lib/db';
import CheckoutLead, {
  CheckoutLeadSource,
  CheckoutLeadStage,
} from '@/lib/models/CheckoutLead';
import {
  UNCOMPLETED_LEAD_RETENTION_MS,
  runCheckoutLeadRetentionCleanup,
} from '@/lib/checkoutLeadRetention';
import { getClientIp } from '@/lib/clientIp';

const leadLimiter = new RateLimiterMemory({
  points: 50,     // 50 debounced upserts
  duration: 600,  // per 10 minutes per IP
});

const VALID_SOURCES: CheckoutLeadSource[] = [
  'buy_now_guest',
  'buy_now_member',
  'cart_guest',
  'cart_member',
];

const STAGE_RANK: Record<CheckoutLeadStage, number> = {
  delivery_form: 1,
  review: 2,
  payment: 3,
  payment_initiated: 4,
  order_placed: 5,
};

const VALID_STAGES = Object.keys(STAGE_RANK) as CheckoutLeadStage[];
const VALID_PAY_METHODS = ['card', 'koko', 'bank_transfer'] as const;

function cleanStr(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

// POST /api/checkout-leads — Upsert live checkout details (abandoned or completed)
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    try {
      await leadLimiter.consume(ip);
    } catch {
      return NextResponse.json(
        { success: false, error: 'Too many requests' },
        { status: 429 }
      );
    }

    let body: any = null;
    try {
      const rawText = await req.text();
      if (!rawText) {
        return NextResponse.json({ success: false, error: 'Empty payload' }, { status: 400 });
      }
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
    }

    const sessionId = cleanStr(body?.sessionId, 100);
    if (!sessionId || sessionId.length < 8) {
      return NextResponse.json({ success: false, error: 'Invalid sessionId' }, { status: 400 });
    }

    const source: CheckoutLeadSource = VALID_SOURCES.includes(body?.source)
      ? body.source
      : 'buy_now_guest';

    const incomingStage: CheckoutLeadStage = VALID_STAGES.includes(body?.stage)
      ? body.stage
      : 'delivery_form';

    const rawCust = body?.customer || {};
    const name = cleanStr(rawCust.name, 80);
    const email = cleanStr(rawCust.email, 120).toLowerCase();
    const mobileCode = cleanStr(rawCust.mobileCode, 12);
    const mobile = cleanStr(rawCust.mobile, 25);
    const fullPhone = [mobileCode, mobile].filter(Boolean).join(' ').trim();
    const address = cleanStr(rawCust.address, 240);
    const city = cleanStr(rawCust.city, 100);
    const postalCode = cleanStr(rawCust.postalCode, 25);
    const country = cleanStr(rawCust.country, 60);

    // Require at least one meaningful customer field so empty modals aren't logged
    const mobileDigits = mobile.replace(/\D/g, '');
    const hasMeaningfulInfo =
      name.length >= 2 ||
      email.length >= 3 ||
      mobileDigits.length >= 5 ||
      address.length >= 4;

    if (!hasMeaningfulInfo) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const rawItems = Array.isArray(body?.items) ? body.items.slice(0, 30) : [];
    const items = rawItems.map((i: any) => ({
      productId: cleanStr(i?.productId, 60),
      productTitle: cleanStr(i?.productTitle, 160) || 'Timepiece',
      productModelNo: cleanStr(i?.productModelNo, 60),
      productThumbnail: cleanStr(i?.productThumbnail, 400),
      colorVariant: cleanStr(i?.colorVariant, 60),
      quantity: Math.max(1, Math.min(99, Number(i?.quantity) || 1)),
      price: Math.max(0, Number(i?.price) || 0),
    }));

    const subtotal = Math.max(0, Number(body?.subtotal) || 0);
    const discountAmount = Math.max(0, Number(body?.discountAmount) || 0);
    const finalTotal = Math.max(0, Number(body?.finalTotal) || subtotal);
    const couponCode = cleanStr(body?.couponCode, 40) || null;
    const paymentMethod = VALID_PAY_METHODS.includes(body?.paymentMethod)
      ? body.paymentMethod
      : null;
    const orderRef = cleanStr(body?.orderRef, 60) || null;
    const pageUrl = cleanStr(body?.pageUrl, 200);
    const clerkId = cleanStr(body?.clerkId, 80) || null;

    await connectDB();

    const existing = await CheckoutLead.findOne({ sessionId })
      .select('stage orderRef paymentMethod customer')
      .lean() as any;

    // Never downgrade stage if a delayed autosave arrives after advancing/ordering
    let resolvedStage: CheckoutLeadStage = incomingStage;
    if (existing?.stage && STAGE_RANK[existing.stage as CheckoutLeadStage] > STAGE_RANK[incomingStage]) {
      resolvedStage = existing.stage as CheckoutLeadStage;
    }

    const updateSet: Record<string, any> = {
      source,
      stage: resolvedStage,
      customer: {
        name: name || existing?.customer?.name || '',
        email: email || existing?.customer?.email || '',
        mobileCode: mobileCode || existing?.customer?.mobileCode || '',
        mobile: mobile || existing?.customer?.mobile || '',
        fullPhone: fullPhone || existing?.customer?.fullPhone || '',
        address: address || existing?.customer?.address || '',
        city: city || existing?.customer?.city || '',
        postalCode: postalCode || existing?.customer?.postalCode || '',
        country: country || existing?.customer?.country || '',
      },
      subtotal,
      couponCode,
      discountAmount,
      finalTotal,
      pageUrl,
    };

    if (items.length > 0) {
      updateSet.items = items;
    }
    if (paymentMethod) {
      updateSet.paymentMethod = paymentMethod;
    }
    if (orderRef) {
      updateSet.orderRef = orderRef;
    }
    if (clerkId) {
      updateSet.clerkId = clerkId;
    }

    await CheckoutLead.findOneAndUpdate(
      { sessionId },
      {
        $set: updateSet,
        $setOnInsert: {
          sessionId,
          isCompleted: false,
          completedAt: null,
          completedBy: null,
          expiresAt: new Date(Date.now() + UNCOMPLETED_LEAD_RETENTION_MS),
        },
      },
      { upsert: true, new: true }
    );

    // Non-blocking hourly background retention sweep (backfills legacy leads & purges expired leads)
    void runCheckoutLeadRetentionCleanup({ minIntervalMs: 60 * 60 * 1000 });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[CheckoutLead POST]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to capture checkout lead' },
      { status: 500 }
    );
  }
}
