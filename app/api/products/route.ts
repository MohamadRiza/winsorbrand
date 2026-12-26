import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import { verifyPermissions } from '@/lib/authHelper';
import { checkApprovalGate } from '@/lib/approvalGate';

// GET /api/products?home=true  (home=true returns homepage products only)
export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const home = req.nextUrl.searchParams.get('home');
    const includeInactiveParam = req.nextUrl.searchParams.get('includeInactive') === 'true';

    const isAdminCookie = Boolean(req.cookies.get('admin_access_token')?.value);
    let allowInactive = false;
    if (includeInactiveParam && isAdminCookie) {
      const auth = await verifyPermissions(req);
      allowInactive = auth.authorized;
    }

    const filter = home === 'true'
      ? { isActive: true, showOnHome: true }
      : allowInactive
        ? {}
        : { isActive: true };

    const products = await Product.find(filter).sort({ createdAt: -1 }).lean();
    return NextResponse.json(
      { success: true, data: products },
      {
        headers: isAdminCookie
          ? { 'Cache-Control': 'no-store' }
          : { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' },
      }
    );
  } catch (error: any) {
    console.error('API Products GET Error:', error);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}

// POST /api/products  — create new product (requires products_create permission)
export async function POST(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['products_create']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();
    const body = await req.json();

    // ── Approval Gate ─────────────────────────────────────────────────────────
    const gate = await checkApprovalGate(auth, 'product_create', body);
    if (gate.intercepted) return gate.response!;
    // ─────────────────────────────────────────────────────────────────────────

    const product = await Product.create(body);
    return NextResponse.json({ success: true, data: product }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Server error';
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}