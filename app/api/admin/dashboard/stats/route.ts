import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import Vacancy from '@/lib/models/Vacancy';
import JobApplication from '@/lib/models/JobApplication';
import InventorySettings from '@/lib/models/InventorySettings';
import Order from '@/lib/models/Order';
import ContactMessage from '@/lib/models/ContactMessage';
import Customer from '@/lib/models/Customer';
import PendingApproval from '@/lib/models/PendingApproval';
import CheckoutLead from '@/lib/models/CheckoutLead';
import { verifyAccessToken } from '@/lib/jwt';
import {
  PLACED_ORDER_DB_FILTER,
  scheduleBackgroundGatewayReconciliation,
} from '@/lib/orderFulfillment';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  // ✅ VERIFY AUTHENTICATION
  const accessToken = req.cookies.get('admin_access_token')?.value;

  if (!accessToken) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const payload = verifyAccessToken(accessToken);

  if (!payload) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const scope = req.nextUrl.searchParams.get('scope');
  const isSidebarOnly = scope === 'sidebar';

  try {
    await connectDB();

    // Reconcile pending online gateway checkouts asynchronously in the background
    // (single-flight, 30s cooldown) so admin pages never block waiting on external gateways
    scheduleBackgroundGatewayReconciliation();

    // Load Inventory settings for dynamic thresholds
    let settings = await InventorySettings.findOne().lean() as any;
    if (!settings) {
      const created = await InventorySettings.create({
        lowStockThreshold: 10,
        outOfStockThreshold: 0,
        alertNotificationsEnabled: true,
      });
      settings = created.toObject();
    }

    // Fast path for Sidebar badge polling: only query the small counts needed by the Sidebar
    if (isSidebarOnly) {
      const [
        lowStockCount,
        pendingApplicationsCount,
        pendingOrdersCount,
        newMessagesCount,
        hasLowStockOrOutOfStock,
        pendingApprovalsCount,
        uncompletedLeadsCount,
      ] = await Promise.all([
        Product.countDocuments({
          isActive: true,
          colorVariants: {
            $elemMatch: {
              qty: {
                $lte: settings.lowStockThreshold,
                $gt: settings.outOfStockThreshold,
              },
            },
          },
        }),
        JobApplication.countDocuments({ status: 'pending' }),
        Order.countDocuments({ status: 'pending', ...PLACED_ORDER_DB_FILTER }),
        ContactMessage.countDocuments({ read: false }),
        Product.exists({
          isActive: true,
          colorVariants: {
            $elemMatch: {
              qty: { $lte: settings.lowStockThreshold },
            },
          },
        }),
        PendingApproval.countDocuments({ status: 'pending' }),
        CheckoutLead.countDocuments({ isCompleted: false }),
      ]);

      return NextResponse.json({
        success: true,
        data: {
          stats: {
            pendingOrders: pendingOrdersCount,
            jobApplications: pendingApplicationsCount,
            newMessages: newMessagesCount,
            lowStockItems: lowStockCount,
            pendingApprovals: pendingApprovalsCount,
            uncompletedLeads: uncompletedLeadsCount,
            alertNotificationsEnabled: settings.alertNotificationsEnabled,
            hasLowStockOrOutOfStock: !!hasLowStockOrOutOfStock,
          },
        },
      });
    }

    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // Run ALL dashboard counts, recent activities, and projected orders in ONE parallel wave
    const [
      totalProducts,
      totalCustomers,
      lowStockCount,
      openVacanciesCount,
      pendingApplicationsCount,
      pendingOrdersCount,
      newMessagesCount,
      recentRegistrationsCount,
      hasLowStockOrOutOfStock,
      pendingApprovalsCount,
      recentOrders,
      recentMessages,
      recentApplications,
      recentProducts,
      allOrders,
    ] = await Promise.all([
      Product.countDocuments({ isActive: true }),
      Customer.countDocuments(),
      Product.countDocuments({
        isActive: true,
        colorVariants: {
          $elemMatch: {
            qty: {
              $lte: settings.lowStockThreshold,
              $gt: settings.outOfStockThreshold,
            },
          },
        },
      }),
      Vacancy.countDocuments({ status: 'active' }),
      JobApplication.countDocuments({ status: 'pending' }),
      Order.countDocuments({ status: 'pending', ...PLACED_ORDER_DB_FILTER }),
      ContactMessage.countDocuments({ read: false }),
      Customer.countDocuments({ createdAt: { $gte: last24h } }),
      Product.exists({
        isActive: true,
        colorVariants: {
          $elemMatch: {
            qty: { $lte: settings.lowStockThreshold },
          },
        },
      }),
      PendingApproval.countDocuments({ status: 'pending' }),
      Order.find(PLACED_ORDER_DB_FILTER)
        .select('_id clerkId orderRef subtotal items.quantity createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      ContactMessage.find()
        .select('_id name subject createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      JobApplication.find()
        .select('_id firstName lastName vacancyId createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .populate('vacancyId', 'title')
        .lean(),
      Product.find()
        .select('_id title updatedAt createdAt')
        .sort({ updatedAt: -1 })
        .limit(5)
        .lean(),
      Order.find(PLACED_ORDER_DB_FILTER)
        .select('status finalTotal subtotal createdAt items.productId items.productTitle items.productThumbnail items.quantity items.price')
        .sort({ createdAt: 1 })
        .lean(),
    ]);

    const clerkIds = recentOrders.map((o: any) => o.clerkId).filter(Boolean);
    const customersList =
      clerkIds.length > 0
        ? await Customer.find({ clerkId: { $in: clerkIds } }).select('clerkId email').lean()
        : [];
    const customerMap = new Map(customersList.map((c: any) => [c.clerkId, c.email]));

    const activitiesList: any[] = [];

    // Format recent orders
    for (const order of recentOrders as any[]) {
      const email = customerMap.get(order.clerkId) || 'Customer';
      const userName = email.split('@')[0];
      const itemCount = order.items?.reduce((sum: number, item: any) => sum + item.quantity, 0) || 0;
      activitiesList.push({
        id: `order-${order._id}`,
        user: userName,
        action: `placed order for ${itemCount} timepiece${itemCount > 1 ? 's' : ''}`,
        target: `${order.orderRef} ($${order.subtotal.toLocaleString()})`,
        time: order.createdAt.toISOString(),
        type: 'order',
      });
    }

    // Format recent contact messages
    for (const msg of recentMessages as any[]) {
      activitiesList.push({
        id: `msg-${msg._id}`,
        user: msg.name,
        action: 'sent contact message',
        target: `"${msg.subject}"`,
        time: msg.createdAt.toISOString(),
        type: 'message',
      });
    }

    // Format recent career applications
    for (const app of recentApplications as any[]) {
      const name = `${app.firstName} ${app.lastName}`;
      const title = (app.vacancyId as any)?.title || 'Career Position';
      activitiesList.push({
        id: `app-${app._id}`,
        user: name,
        action: 'applied for',
        target: title,
        time: app.createdAt.toISOString(),
        type: 'customer',
      });
    }

    // Format recent timepiece updates
    for (const prod of recentProducts as any[]) {
      activitiesList.push({
        id: `prod-${prod._id}`,
        user: 'Admin Manager',
        action: 'updated timepiece catalog',
        target: prod.title,
        time: (prod.updatedAt || prod.createdAt || new Date()).toISOString(),
        type: 'product',
      });
    }

    // Sort merged activities by date descending
    activitiesList.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
    const topActivities = activitiesList.slice(0, 8);

    // Calculate revenue & orders distribution (excluding unpaid/cancelled card checkout drafts)
    const totalRevenue = (allOrders as any[]).reduce((sum, order) => {
      if (order.status === 'cancelled') return sum;
      const val = order.finalTotal !== null && order.finalTotal !== undefined ? order.finalTotal : order.subtotal;
      return sum + (val || 0);
    }, 0);

    const completedOrders = (allOrders as any[]).filter(o => o.status === 'delivered').length;
    const processingOrders = (allOrders as any[]).filter(o => ['processing', 'shipped'].includes(o.status)).length;
    const pendingOrders = (allOrders as any[]).filter(o => o.status === 'pending').length;

    // Group sales overview (last 14 days)
    const salesOverview: { date: string; amount: number }[] = [];
    const salesByDate = new Map<string, { date: string; amount: number }>();
    const oneDay = 24 * 60 * 60 * 1000;
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * oneDay);
      const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const entry = { date: dateStr, amount: 0 };
      salesOverview.push(entry);
      salesByDate.set(dateStr, entry);
    }

    // Calculate top selling products in the same single pass
    const productSalesMap = new Map<string, { title: string; thumbnail: string; sales: number }>();
    for (const order of allOrders as any[]) {
      if (order.status === 'cancelled') continue;
      const orderDate = new Date(order.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const amount = order.finalTotal !== null && order.finalTotal !== undefined ? order.finalTotal : order.subtotal;
      const match = salesByDate.get(orderDate);
      if (match) {
        match.amount += (amount || 0);
      }
      if (order.items) {
        for (const item of order.items) {
          const current = productSalesMap.get(item.productId) || {
            title: item.productTitle,
            thumbnail: item.productThumbnail,
            sales: 0,
          };
          current.sales += (item.quantity * item.price);
          productSalesMap.set(item.productId, current);
        }
      }
    }

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 4);

    return NextResponse.json({
      success: true,
      data: {
        stats: {
          totalProducts,
          totalCustomers,
          pendingOrders: pendingOrdersCount,
          openVacancies: openVacanciesCount,
          jobApplications: pendingApplicationsCount,
          newMessages: newMessagesCount,
          lowStockItems: lowStockCount,
          onlineCustomers: recentRegistrationsCount,
          alertNotificationsEnabled: settings.alertNotificationsEnabled,
          hasLowStockOrOutOfStock: !!hasLowStockOrOutOfStock,
          totalRevenue,
          pendingApprovals: pendingApprovalsCount,
          ordersDistribution: {
            total: allOrders.length,
            completed: completedOrders,
            processing: processingOrders,
            pending: pendingOrders,
          },
          salesOverview,
          topProducts,
        },
        activities: topActivities,
      },
    });
  } catch (error: any) {
    console.error('Dashboard stats error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch dashboard stats' },
      { status: 500 }
    );
  }
}
