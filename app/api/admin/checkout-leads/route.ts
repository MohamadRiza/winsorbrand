import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import CheckoutLead from '@/lib/models/CheckoutLead';
import Order from '@/lib/models/Order';
import { verifyPermissions } from '@/lib/authHelper';
import {
  COMPLETED_LEAD_RETENTION_DAYS,
  UNCOMPLETED_LEAD_RETENTION_DAYS,
  computeCheckoutLeadExpiresAt,
  runCheckoutLeadRetentionCleanup,
} from '@/lib/checkoutLeadRetention';

export const dynamic = 'force-dynamic';

// GET /api/admin/checkout-leads — Read-only list of all captured checkout leads
export async function GET(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['orders_read', 'orders_manage'], 'any');
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();

    // Enforce retention policy before listing so expired leads are never returned
    const cleanup = await runCheckoutLeadRetentionCleanup({ force: true });

    const leads = await CheckoutLead.find({})
      .sort({ updatedAt: -1 })
      .limit(500)
      .lean();

    // Batch-enrich with live Order payment/order status when an orderRef exists
    const orderRefs = Array.from(
      new Set(
        leads
          .map((l: any) => l.orderRef)
          .filter((ref: any): ref is string => typeof ref === 'string' && ref.trim().length > 0)
      )
    );

    const orderMap = new Map<string, any>();
    if (orderRefs.length > 0) {
      const orders = await Order.find({ orderRef: { $in: orderRefs } })
        .select('orderRef status paymentStatus paymentMethod finalTotal createdAt')
        .lean();
      for (const ord of orders as any[]) {
        if (ord?.orderRef) {
          orderMap.set(ord.orderRef, {
            orderRef: ord.orderRef,
            status: ord.status,
            paymentStatus: ord.paymentStatus,
            paymentMethod: ord.paymentMethod,
            finalTotal: ord.finalTotal,
          });
        }
      }
    }

    const enriched = (leads as any[]).map((lead) => {
      const linkedOrder = lead.orderRef ? orderMap.get(lead.orderRef) || null : null;
      const isPurchased =
        lead.stage === 'order_placed' ||
        linkedOrder?.paymentStatus === 'paid' ||
        (linkedOrder?.paymentMethod === 'bank_transfer' && linkedOrder?.status !== 'cancelled');

      const resolvedExpiresAt = lead.expiresAt
        ? new Date(lead.expiresAt)
        : computeCheckoutLeadExpiresAt(lead);

      return {
        ...lead,
        expiresAt: resolvedExpiresAt.toISOString(),
        linkedOrder,
        isPurchased: !!isPurchased,
      };
    });

    const total = enriched.length;
    const completed = enriched.filter((l) => l.isCompleted).length;
    const uncompleted = total - completed;
    const purchased = enriched.filter((l) => l.isPurchased).length;
    const abandoned = total - purchased;

    return NextResponse.json(
      {
        success: true,
        data: enriched,
        stats: { total, uncompleted, completed, abandoned, purchased },
        retentionPolicy: {
          completedDays: COMPLETED_LEAD_RETENTION_DAYS,
          uncompletedDays: UNCOMPLETED_LEAD_RETENTION_DAYS,
        },
        purgedCount: cleanup.deletedCount,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('[Admin CheckoutLeads GET]', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}

// PATCH /api/admin/checkout-leads — ONLY toggles isCompleted (Completed / Uncompleted)
export async function PATCH(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['orders_read', 'orders_manage'], 'any');
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const body = await req.json().catch(() => null);
    const leadId = typeof body?.leadId === 'string' ? body.leadId.trim() : '';
    const isCompleted = body?.isCompleted;

    if (!leadId || !mongoose.Types.ObjectId.isValid(leadId) || typeof isCompleted !== 'boolean') {
      return NextResponse.json(
        { success: false, error: 'Valid leadId and boolean isCompleted are required' },
        { status: 400 }
      );
    }

    await connectDB();

    const existing = await CheckoutLead.findById(leadId)
      .select('_id createdAt updatedAt isCompleted completedAt')
      .lean() as any;

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Checkout lead not found' }, { status: 404 });
    }

    const now = new Date();
    const nextCompletedAt = isCompleted ? now : null;
    const nextExpiresAt = computeCheckoutLeadExpiresAt(
      {
        isCompleted,
        completedAt: nextCompletedAt,
        createdAt: existing.createdAt,
        updatedAt: now,
      },
      now
    );

    const updated = await CheckoutLead.findByIdAndUpdate(
      leadId,
      {
        $set: {
          isCompleted,
          completedAt: nextCompletedAt,
          completedBy: isCompleted ? (auth.payload?.username || 'admin') : null,
          expiresAt: nextExpiresAt,
        },
      },
      { new: true }
    ).lean();

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Checkout lead not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('[Admin CheckoutLeads PATCH]', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
