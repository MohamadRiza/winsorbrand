import { NextRequest, NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { uploadToCloudinary } from '@/lib/models/uploadToCloudinary';
import { verifyPermissions } from '@/lib/authHelper';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { getClientIp } from '@/lib/clientIp';

// Per-IP rate limiters (memory-backed, lightweight)
const adminUploadLimiter = new RateLimiterMemory({ points: 120, duration: 600 }); // 120 / 10 min
const customerUploadLimiter = new RateLimiterMemory({ points: 25, duration: 600 }); // 25 / 10 min
const guestDocUploadLimiter = new RateLimiterMemory({ points: 6, duration: 900 }); // 6 / 15 min

const ADMIN_ONLY_TYPES = new Set(['thumbnail', 'colorImage', 'video']);
const ALLOWED_TYPES = new Set(['thumbnail', 'gallery', 'colorImage', 'video', 'document']);

// POST /api/upload
// Body: { file: base64string, type: "thumbnail"|"gallery"|"colorImage"|"video"|"document", name: string }
export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const body = await req.json().catch(() => null);
    const file = body?.file;
    const type = typeof body?.type === 'string' ? body.type.trim() : '';

    if (!file || typeof file !== 'string') {
      return NextResponse.json({ success: false, error: 'Missing file payload.' }, { status: 400 });
    }

    if (!ALLOWED_TYPES.has(type)) {
      return NextResponse.json({ success: false, error: 'Invalid upload type.' }, { status: 400 });
    }

    // 1. Check Admin/Staff auth first (fast cookie check before DB lookup)
    let isAdminOrStaff = false;
    if (req.cookies.get('admin_access_token')?.value) {
      const adminAuth = await verifyPermissions(req);
      isAdminOrStaff = adminAuth.authorized;
    }

    // 2. Check Customer (Clerk) auth if not admin/staff
    let clerkUserId: string | null = null;
    if (!isAdminOrStaff) {
      clerkUserId = await getVerifiedClerkUserId(req);
    }

    // 3. Enforce role-based upload permissions
    if (ADMIN_ONLY_TYPES.has(type)) {
      if (!isAdminOrStaff) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized. Admin authentication required.' },
          { status: 401 }
        );
      }
    } else if (type === 'gallery') {
      // Used by Admin (products/reviews) and signed-in customers (profile review photos)
      if (!isAdminOrStaff && !clerkUserId) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized. Please sign in to upload images.' },
          { status: 401 }
        );
      }
    } else if (type === 'document') {
      // Used by Cart gifting wishing cards (signed-in or guest); enforce strict 5MB cap for guests
      if (!isAdminOrStaff && !clerkUserId) {
        // Base64 overhead is ~4/3, so 5MB binary ≈ 6.8MB base64
        if (file.length > 7_200_000) {
          return NextResponse.json(
            { success: false, error: 'Document must not exceed 5 MB.' },
            { status: 413 }
          );
        }
      }
    }

    // 4. Apply rate limiting by trust tier
    try {
      if (isAdminOrStaff) {
        await adminUploadLimiter.consume(`adm:${ip}`);
      } else if (clerkUserId) {
        await customerUploadLimiter.consume(`usr:${clerkUserId}`);
      } else {
        await guestDocUploadLimiter.consume(`gst:${ip}`);
      }
    } catch (rlErr: any) {
      const retrySecs = Math.max(1, Math.round((rlErr?.msBeforeNext || 60000) / 1000));
      return NextResponse.json(
        { success: false, error: 'Too many uploads. Please wait a moment and try again.' },
        { status: 429, headers: { 'Retry-After': String(retrySecs) } }
      );
    }

    const folderMap: Record<string, string> = {
      thumbnail:  'winsor/thumbnails',
      gallery:    'winsor/gallery',
      colorImage: 'winsor/colors',
      video:      'winsor/videos',
      document:   'winsor/documents',
    };

    const asset = await uploadToCloudinary(file, {
      folder:       folderMap[type],
      resourceType: type === 'video' ? 'video' : (type === 'document' ? 'auto' : 'image'),
    });

    return NextResponse.json({ success: true, data: asset });
  } catch (error: any) {
    console.error('Upload API Error:', error);
    const msg = error?.message || (typeof error === 'string' ? error : 'Upload failed');
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
