import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { verifyPermissions } from '@/lib/authHelper';
import {
  enrichOrdersForAdmin,
  isPlacedOrder,
  reconcilePaymentsLkOrders,
} from '@/lib/orderFulfillment';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['orders_read', 'orders_manage'], 'any');
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();

    // Fetch all order records sorted newest first so recent unpaid card checkouts can be reconciled first
    const orders = await Order.find({}).sort({ createdAt: -1 }).lean();

    // Reconcile pending/recent card sessions directly against Payments.lk API (promotes paid, purges expired unpaid drafts)
    const syncedById = await reconcilePaymentsLkOrders(orders);
    const placedOrders = orders
      .map((o: any) => syncedById.get(String(o._id)) || o)
      .filter(isPlacedOrder);

    const enrichedOrders = await enrichOrdersForAdmin(placedOrders);

    return NextResponse.json({ success: true, data: enrichedOrders });
  } catch (error: any) {
    console.error('Admin fetch orders error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
