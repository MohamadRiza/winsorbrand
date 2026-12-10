import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { verifyPermissions } from '@/lib/authHelper';
import {
  enrichOrdersForAdmin,
  isPlacedOrder,
  PLACED_ORDER_DB_FILTER,
  reconcilePaymentsLkOrders,
  scheduleBackgroundGatewayReconciliation,
} from '@/lib/orderFulfillment';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['orders_read', 'orders_manage'], 'any');
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();

    const forceLiveSync = req.nextUrl.searchParams.get('sync') === '1';

    if (forceLiveSync) {
      // Explicit manual Sync button: synchronously reconcile pending/recent online checkouts
      const orders = await Order.find({}).sort({ createdAt: -1 }).lean();
      const syncedById = await reconcilePaymentsLkOrders(orders);
      const placedOrders = orders
        .map((o: any) => syncedById.get(String(o._id)) || o)
        .filter(isPlacedOrder);
      const enrichedOrders = await enrichOrdersForAdmin(placedOrders);
      return NextResponse.json({ success: true, data: enrichedOrders });
    }

    // Default fast path: return placed orders immediately from MongoDB and trigger
    // throttled non-blocking gateway reconciliation in the background
    scheduleBackgroundGatewayReconciliation();

    const placedOrders = await Order.find(PLACED_ORDER_DB_FILTER)
      .sort({ createdAt: -1 })
      .lean();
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
