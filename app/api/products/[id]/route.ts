import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import { verifyPermissions } from '@/lib/authHelper';
import { checkApprovalGate } from '@/lib/approvalGate';
import { GET as getCollections } from '../collections/route';
import { GET as getGifts } from '../gifts/route';

// GET
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  if (id === 'collections') {
    return getCollections(req);
  }
  if (id === 'gifts') {
    return getGifts(req);
  }

  try {
    await connectDB();
    if (!id || !/^[a-fA-F0-9]{24}$/.test(id)) {
      return NextResponse.json(
        { success: false, error: 'Invalid product ID' },
        { status: 400 }
      );
    }
    const product: any = await Product.findById(id).lean();

    if (!product) {
      return NextResponse.json(
        { success: false, error: 'Not found' },
        { status: 404 }
      );
    }

    // Hide inactive/draft products from public visitors; allow authenticated admin/staff
    if (product.isActive === false) {
      let allowInactive = false;
      if (req.cookies.get('admin_access_token')?.value) {
        const auth = await verifyPermissions(req);
        allowInactive = auth.authorized;
      }
      if (!allowInactive) {
        return NextResponse.json(
          { success: false, error: 'Not found' },
          { status: 404 }
        );
      }
    }

    const isAdminOrDraft =
      product.isActive === false || Boolean(req.cookies.get('admin_access_token')?.value);

    return NextResponse.json(
      { success: true, data: product },
      {
        headers: isAdminOrDraft
          ? { 'Cache-Control': 'no-store' }
          : { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' },
      }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}

// PUT
export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const auth = await verifyPermissions(req, ['products_update']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();
    const body = await req.json();

    // ── Approval Gate ─────────────────────────────────────────────────────────
    const gate = await checkApprovalGate(auth, 'product_update', body, id);
    if (gate.intercepted) return gate.response!;
    // ─────────────────────────────────────────────────────────────────────────

    const product = await Product.findByIdAndUpdate(id, body, {
      new: true,
      runValidators: true,
    });

    if (!product) {
      return NextResponse.json(
        { success: false, error: 'Not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: product });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Server error';

    return NextResponse.json(
      { success: false, error: msg },
      { status: 400 }
    );
  }
}

// DELETE
export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const auth = await verifyPermissions(req, ['products_delete']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    if (auth.requiresApproval) {
      return NextResponse.json(
        { success: false, error: 'Staff accounts subject to approval cannot delete products directly. Please request deletion from an administrator.' },
        { status: 403 }
      );
    }

    await connectDB();
    await Product.findByIdAndDelete(id);

    return NextResponse.json({ success: true, message: 'Deleted' });
  } catch {
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}