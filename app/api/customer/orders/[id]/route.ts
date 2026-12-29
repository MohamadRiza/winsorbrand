import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getVerifiedClerkUserId(req);

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Please sign in.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    if (!id || !/^[a-fA-F0-9]{24}$/.test(id)) {
      return NextResponse.json(
        { success: false, error: 'Invalid order ID' },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 }
      );
    }

    const { cancelReason, clerkId } = body;

    if (typeof clerkId === 'string' && clerkId.trim() && clerkId.trim() !== userId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden. Account session mismatch.' },
        { status: 403 }
      );
    }

    await connectDB();

    const order = await Order.findById(id);
    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found' },
        { status: 404 }
      );
    }

    // Strict ownership verification: must belong to this signed-in user (never allow cancelling guest orders)
    if (!order.clerkId || order.clerkId !== userId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden. You do not own this order.' },
        { status: 403 }
      );
    }

    // Restrict cancellation to pending/processing orders
    if (order.status !== 'pending' && order.status !== 'processing') {
      return NextResponse.json(
        { success: false, error: `Cannot request cancellation. Order is already ${order.status}.` },
        { status: 400 }
      );
    }

    const trimmedReason = typeof cancelReason === 'string' ? cancelReason.trim().slice(0, 500) : '';
    if (!trimmedReason) {
      return NextResponse.json(
        { success: false, error: 'Please provide a reason for cancelling the order.' },
        { status: 400 }
      );
    }

    order.status = 'cancel_requested';
    order.cancelReason = trimmedReason;
    await order.save();

    return NextResponse.json({ success: true, data: order });
  } catch (error: any) {
    console.error('Request order cancellation error:', error);
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}
