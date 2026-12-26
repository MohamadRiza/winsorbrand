// app/api/admin/stats/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import Admin from '@/lib/models/Admin';
import { verifyPermissions } from '@/lib/authHelper';

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();

    const [totalProducts, totalCustomers, totalOrders] = await Promise.all([
      Product.countDocuments({ isActive: true }),
      Admin.countDocuments({ isActive: true }),
      // TODO: Replace with actual Order model when created
      Promise.resolve(0),
    ]);

    // Calculate revenue (placeholder - replace with actual calculation)
    const revenue = 0; // TODO: Calculate from orders

    return NextResponse.json({
      totalProducts,
      totalCustomers,
      totalOrders,
      revenue,
    });
  } catch (error: any) {
    console.error('Stats error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch stats' },
      { status: 500 }
    );
  }
}