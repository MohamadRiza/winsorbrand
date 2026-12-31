import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Order from '@/lib/models/Order';
import { verifyPermissions } from '@/lib/authHelper';
import { decrementStockForOrderItems, enrichOrdersForAdmin } from '@/lib/orderFulfillment';
import { sendTikTokOrderEvent } from '@/lib/tiktokEventsApi';
import { IOrderItem } from '@/types';

// ──────────────────────────────────────────────────────────────────────────────
// PATCH /api/admin/orders/[id]/verify-receipt
//
// Admin-only endpoint to confirm or reject a bank transfer receipt.
// - Approve: Atomically deducts inventory (if not yet committed), marks order as
//   paymentStatus = 'paid' with paidAt, and advances pending -> processing.
// - Reject: Marks order as paymentStatus = 'failed' without deducting stock.
// Protected by orders_manage permission.
// ──────────────────────────────────────────────────────────────────────────────

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await verifyPermissions(req, ['orders_manage']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();
    const { id } = await params;

    if (!id || !/^[a-fA-F0-9]{24}$/.test(id)) {
      return NextResponse.json(
        { success: false, error: 'Invalid order ID.' },
        { status: 400 }
      );
    }

    const order = await Order.findById(id);

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Order not found.' },
        { status: 404 }
      );
    }

    if (order.paymentMethod !== 'bank_transfer') {
      return NextResponse.json(
        { success: false, error: 'This order is not a direct bank transfer order.' },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action || 'approve';

    if (action === 'reject') {
      if (order.paymentStatus === 'paid') {
        return NextResponse.json(
          { success: false, error: 'Cannot reject a bank transfer order that is already verified as paid.' },
          { status: 409 }
        );
      }
      order.paymentStatus = 'failed';
      await order.save();
    } else {
      // Approve action
      if (order.status === 'cancelled') {
        return NextResponse.json(
          { success: false, error: 'Cannot approve receipt for a cancelled order.' },
          { status: 400 }
        );
      }

      if (order.paymentStatus === 'paid') {
        return NextResponse.json(
          { success: false, error: 'This bank transfer order has already been verified and marked as paid.' },
          { status: 409 }
        );
      }

      // Atomically commit inventory ONCE when admin confirms the bank transfer receipt
      if (order.inventoryCommitted === false) {
        const inventoryClaim = await Order.findOneAndUpdate(
          { _id: order._id, inventoryCommitted: false },
          { $set: { inventoryCommitted: true } },
          { new: true }
        );
        if (inventoryClaim) {
          await decrementStockForOrderItems(order.items as IOrderItem[]);
          order.inventoryCommitted = true;
        }
      }

      order.paymentStatus = 'paid';
      if (!order.paidAt) {
        order.paidAt = new Date();
      }
      // If currently in pending status, advance to processing for dispatch preparation
      if (order.status === 'pending') {
        order.status = 'processing';
      }
      await order.save();

      // Non-blocking server-side TikTok Events API Purchase once admin confirms payment receipt
      // (Intentionally omit admin req so only the customer's hashed email/phone/external_id are sent)
      void sendTikTokOrderEvent('Purchase', order, { paymentMethod: 'bank_transfer' });
    }

    const [enriched] = await enrichOrdersForAdmin([order.toObject()]);

    return NextResponse.json({ success: true, data: enriched });
  } catch (error: any) {
    console.error('[Admin Verify Receipt] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error verifying receipt.' },
      { status: 500 }
    );
  }
}
