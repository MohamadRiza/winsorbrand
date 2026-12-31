import { NextRequest, NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { getClientIp } from '@/lib/clientIp';
import {
  TikTokServerContent,
  TikTokServerEventName,
  sendTikTokServerEvent,
} from '@/lib/tiktokEventsApi';

const INTERNAL_PORTAL_RE = /\/(admin|staff)(\/|$)/i;

// Public browser relay ONLY accepts storefront behavioral/funnel events.
// Order-value conversion events (`PlaceAnOrder` & `Purchase`) are emitted exclusively
// by authoritative server routes after verified order creation / payment confirmation
// so external callers cannot spoof fake order revenue.
const PUBLIC_BRIDGE_ALLOWED_EVENTS = new Set<TikTokServerEventName>([
  'ViewContent',
  'AddToWishlist',
  'Search',
  'AddToCart',
  'InitiateCheckout',
  'AddPaymentInfo',
  'CompleteRegistration',
]);

const tiktokBridgeLimiter = new RateLimiterMemory({
  points: 80,     // 80 storefront events
  duration: 300,  // per 5 minutes per IP
});

// POST /api/analytics/tiktok — First-party server-side TikTok Events API v1.3 relay
// Receives deduplicated `event_id` from browser Pixel, enriches with server IP, User-Agent,
// `_ttp` cookie, `ttclid`, and SHA-256 hashed user fields, then forwards to TikTok Events API.
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    try {
      await tiktokBridgeLimiter.consume(ip);
    } catch {
      return NextResponse.json({ success: false, error: 'Rate limit exceeded' }, { status: 429 });
    }

    let body: any = null;
    try {
      const text = await req.text();
      if (!text || text.length > 32_768) {
        return NextResponse.json({ success: false, error: 'Invalid payload size' }, { status: 400 });
      }
      body = JSON.parse(text);
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
    }

    const event = typeof body?.event === 'string' ? body.event.trim() : '';
    if (!PUBLIC_BRIDGE_ALLOWED_EVENTS.has(event as TikTokServerEventName)) {
      return NextResponse.json({ success: false, error: 'Unsupported event' }, { status: 400 });
    }

    const eventId = typeof body?.eventId === 'string' ? body.eventId.trim().slice(0, 128) : '';
    if (!eventId) {
      return NextResponse.json({ success: false, error: 'Missing eventId' }, { status: 400 });
    }

    const pageUrl = typeof body?.pageUrl === 'string' ? body.pageUrl.trim().slice(0, 500) : '';
    if (pageUrl) {
      try {
        const parsed = new URL(pageUrl);
        if (INTERNAL_PORTAL_RE.test(parsed.pathname)) {
          return NextResponse.json({ success: true, skipped: 'internal_portal' });
        }
      } catch {
        // Ignore malformed URL
      }
    }

    const referrer = typeof body?.referrer === 'string' ? body.referrer.trim().slice(0, 500) : undefined;
    const ttpCookie = req.cookies.get('_ttp')?.value || null;
    const ttclidCookie = req.cookies.get('winsor_ttclid')?.value || null;
    const bodyTtclid = typeof body?.ttclid === 'string' ? body.ttclid.trim().slice(0, 200) : null;
    const userAgent = req.headers.get('user-agent');

    const rawContents = Array.isArray(body?.contents) ? body.contents.slice(0, 30) : [];
    const contents: TikTokServerContent[] = rawContents
      .filter((c: any) => c && c.content_id)
      .map((c: any) => ({
        content_id: String(c.content_id).slice(0, 80),
        content_type: 'product',
        content_name: typeof c.content_name === 'string' ? c.content_name.slice(0, 180) : undefined,
        content_category: typeof c.content_category === 'string' ? c.content_category.slice(0, 80) : undefined,
        quantity: typeof c.quantity === 'number' && c.quantity >= 1 ? Math.floor(c.quantity) : 1,
        price: typeof c.price === 'number' && Number.isFinite(c.price) && c.price >= 0 ? c.price : 0,
      }));

    const value =
      typeof body?.value === 'number' && Number.isFinite(body.value) && body.value >= 0
        ? body.value
        : undefined;

    const result = await sendTikTokServerEvent({
      event: event as TikTokServerEventName,
      eventId,
      user: {
        email: typeof body?.email === 'string' ? body.email : null,
        phone: typeof body?.phone === 'string' ? body.phone : null,
        externalId: typeof body?.externalId === 'string' ? body.externalId : null,
        ip,
        userAgent,
        ttp: ttpCookie,
        ttclid: bodyTtclid || ttclidCookie,
      },
      contents,
      value,
      currency: typeof body?.currency === 'string' ? body.currency : 'USD',
      searchString: typeof body?.searchString === 'string' ? body.searchString : undefined,
      description: typeof body?.description === 'string' ? body.description : undefined,
      pageUrl: pageUrl || undefined,
      referrer,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    console.warn('[TikTok Bridge POST] Non-fatal error:', err);
    return NextResponse.json({ success: true, sent: false });
  }
}
