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
import { runCheckoutLeadRetentionCleanup } from '@/lib/checkoutLeadRetention';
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
    // Enforce checkout-lead auto-retention asynchronously (10m cooldown) so badges stay accurate
    void runCheckoutLeadRetentionCleanup({ minIntervalMs: 10 * 60 * 1000 });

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
      uncompletedLeadsCount,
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
      CheckoutLead.countDocuments({ isCompleted: false }),
      Order.find(PLACED_ORDER_DB_FILTER)
        .select('_id clerkId orderRef finalTotal subtotal items.quantity createdAt')
        .sort({ createdAt: -1 })
        .limit(6)
        .lean(),
      ContactMessage.find()
        .select('_id name subject createdAt')
        .sort({ createdAt: -1 })
        .limit(6)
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
        .limit(6)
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
      const email = customerMap.get(order.clerkId) || 'Guest Customer';
      const userName = email.includes('@') ? email.split('@')[0] : email;
      const itemCount = order.items?.reduce((sum: number, item: any) => sum + item.quantity, 0) || 1;
      const orderAmt =
        order.finalTotal !== null && order.finalTotal !== undefined
          ? order.finalTotal
          : order.subtotal || 0;
      activitiesList.push({
        id: `order-${order._id}`,
        user: userName,
        action: `placed order for ${itemCount} item${itemCount > 1 ? 's' : ''}`,
        target: `${order.orderRef} · LKR ${Math.round(orderAmt).toLocaleString()}`,
        time: order.createdAt.toISOString(),
        type: 'order',
      });
    }

    // Format recent contact messages
    for (const msg of recentMessages as any[]) {
      activitiesList.push({
        id: `msg-${msg._id}`,
        user: msg.name,
        action: 'sent an inquiry',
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

    // Format recent catalog updates
    for (const prod of recentProducts as any[]) {
      activitiesList.push({
        id: `prod-${prod._id}`,
        user: 'Catalog',
        action: 'updated listing',
        target: prod.title,
        time: (prod.updatedAt || prod.createdAt || new Date()).toISOString(),
        type: 'product',
      });
    }

    // Sort merged activities by date descending
    activitiesList.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
    const topActivities = activitiesList.slice(0, 14);

    // Date key helper anchored to Sri Lanka timezone (+05:30) so orders never collide across years
    const SL_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const toSLDateKey = (dt: Date) => {
      const shifted = new Date(dt.getTime() + SL_OFFSET_MS);
      return shifted.toISOString().slice(0, 10);
    };

    const now = new Date();
    const todayKey = toSLDateKey(now);

    // Build 30-day rolling calendar buckets
    const salesOverview30d: { date: string; isoDate: string; amount: number; orders: number }[] = [];
    const salesByKey = new Map<string, { date: string; isoDate: string; amount: number; orders: number }>();
    const oneDay = 24 * 60 * 60 * 1000;
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * oneDay);
      const isoKey = toSLDateKey(d);
      const shifted = new Date(d.getTime() + SL_OFFSET_MS);
      const dateStr = shifted.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      const entry = { date: dateStr, isoDate: isoKey, amount: 0, orders: 0 };
      salesOverview30d.push(entry);
      salesByKey.set(isoKey, entry);
    }

    // Single pass over all placed orders for revenue, trends, distribution, daily sales & top products
    let totalRevenue = 0;
    let nonCancelledCount = 0;
    let completedOrders = 0;
    let processingOrders = 0;
    let pendingOrders = 0;
    let cancelledOrders = 0;
    let todayRevenue = 0;
    let todayOrders = 0;
    let last7Revenue = 0;
    let prev7Revenue = 0;

    const sevenDaysAgoMs = now.getTime() - 7 * oneDay;
    const fourteenDaysAgoMs = now.getTime() - 14 * oneDay;

    const productSalesMap = new Map<
      string,
      { productId: string; title: string; thumbnail: string; sales: number; units: number }
    >();

    for (const order of allOrders as any[]) {
      if (order.status === 'delivered') completedOrders += 1;
      else if (order.status === 'processing' || order.status === 'shipped') processingOrders += 1;
      else if (order.status === 'pending') pendingOrders += 1;
      else if (order.status === 'cancelled') cancelledOrders += 1;

      if (order.status === 'cancelled') continue;

      nonCancelledCount += 1;
      const amount =
        order.finalTotal !== null && order.finalTotal !== undefined
          ? order.finalTotal
          : order.subtotal || 0;
      totalRevenue += amount;

      const createdDate = new Date(order.createdAt);
      const createdMs = createdDate.getTime();
      const orderKey = toSLDateKey(createdDate);

      if (orderKey === todayKey) {
        todayRevenue += amount;
        todayOrders += 1;
      }

      if (createdMs >= sevenDaysAgoMs) {
        last7Revenue += amount;
      } else if (createdMs >= fourteenDaysAgoMs) {
        prev7Revenue += amount;
      }

      const match = salesByKey.get(orderKey);
      if (match) {
        match.amount += amount;
        match.orders += 1;
      }

      if (order.items) {
        for (const item of order.items) {
          const key = String(item.productId || item.productTitle);
          const current = productSalesMap.get(key) || {
            productId: String(item.productId || ''),
            title: item.productTitle,
            thumbnail: item.productThumbnail || '',
            sales: 0,
            units: 0,
          };
          const qty = Number(item.quantity) || 0;
          const price = Number(item.price) || 0;
          current.sales += qty * price;
          current.units += qty;
          productSalesMap.set(key, current);
        }
      }
    }

    const salesOverview = salesOverview30d.slice(-14);
    const avgOrderValue = nonCancelledCount > 0 ? Math.round(totalRevenue / nonCancelledCount) : 0;
    const revenueChangePct =
      prev7Revenue > 0
        ? Math.round(((last7Revenue - prev7Revenue) / prev7Revenue) * 1000) / 10
        : null;

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.sales - a.sales)
      .slice(0, 5);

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
          uncompletedLeads: uncompletedLeadsCount,
          alertNotificationsEnabled: settings.alertNotificationsEnabled,
          hasLowStockOrOutOfStock: !!hasLowStockOrOutOfStock,
          totalRevenue,
          todayRevenue,
          todayOrders,
          avgOrderValue,
          revenueChangePct,
          last7Revenue,
          pendingApprovals: pendingApprovalsCount,
          ordersDistribution: {
            total: allOrders.length,
            completed: completedOrders,
            processing: processingOrders,
            pending: pendingOrders,
            cancelled: cancelledOrders,
          },
          salesOverview,
          salesOverview30d,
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
