'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import PermissionGate from '@/components/Admin/PermissionGate';
import WinsorLoader from '@/components/WinsorLoader';
import { fetchAdminMeCached, getCachedAdminMeSync } from '@/lib/adminSessionClient';

// ── Types ──────────────────────────────────────────────────────────────────
interface SalesPoint {
  date: string;
  isoDate?: string;
  amount: number;
  orders?: number;
}

interface TopProduct {
  productId?: string;
  title: string;
  thumbnail: string;
  sales: number;
  units?: number;
}

interface Activity {
  id: string;
  user: string;
  action: string;
  target: string;
  time: string;
  type: 'order' | 'product' | 'customer' | 'message';
}

interface DashboardStats {
  totalProducts: number;
  totalCustomers: number;
  pendingOrders: number;
  openVacancies: number;
  jobApplications: number;
  newMessages: number;
  lowStockItems: number;
  onlineCustomers: number;
  uncompletedLeads: number;
  totalRevenue: number;
  todayRevenue: number;
  todayOrders: number;
  avgOrderValue: number;
  revenueChangePct: number | null;
  last7Revenue: number;
  pendingApprovals: number;
  ordersDistribution: {
    total: number;
    completed: number;
    processing: number;
    pending: number;
    cancelled?: number;
  };
  salesOverview: SalesPoint[];
  salesOverview30d?: SalesPoint[];
  topProducts: TopProduct[];
}

type RangeOption = '7d' | '14d' | '30d';
type ActivityFilter = 'all' | 'order' | 'product' | 'inquiry';

// ── Formatting Helpers ─────────────────────────────────────────────────────
const formatLKR = (amount: number): string =>
  `LKR ${Math.round(amount || 0).toLocaleString('en-US')}`;

const formatCompactLKR = (amount: number): string => {
  const val = Math.round(amount || 0);
  if (val >= 1_000_000) return `LKR ${(val / 1_000_000).toFixed(val >= 10_000_000 ? 0 : 1)}M`;
  if (val >= 1_000) return `LKR ${(val / 1_000).toFixed(val >= 100_000 ? 0 : 1)}k`;
  return `LKR ${val}`;
};

const formatRelativeTime = (dateStr: string): string => {
  try {
    const date = new Date(dateStr);
    const diffMs = Date.now() - date.getTime();
    if (diffMs < 0) return 'Just now';
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return 'Recently';
  }
};

const getGreeting = (): string => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

// Monotone-clamped smooth cubic bezier SVG path (never dips below baseline)
function buildSmoothPaths(
  points: { x: number; y: number }[],
  baselineY: number,
  topY: number
): { linePath: string; areaPath: string } {
  if (points.length === 0) return { linePath: '', areaPath: '' };
  if (points.length === 1) {
    const p = points[0];
    return {
      linePath: `M ${p.x} ${p.y}`,
      areaPath: `M ${p.x} ${p.y} L ${p.x} ${baselineY} Z`,
    };
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    // Flat segment along zero baseline stays crisp and flat
    if (Math.abs(p1.y - baselineY) < 0.5 && Math.abs(p2.y - baselineY) < 0.5) {
      d += ` L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
      continue;
    }

    const tension = 0.22;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = Math.max(topY, Math.min(baselineY, p1.y + (p2.y - p0.y) * tension));
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = Math.max(topY, Math.min(baselineY, p2.y - (p3.y - p1.y) * tension));

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  const last = points[points.length - 1];
  const first = points[0];
  const areaPath = `${d} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;

  return { linePath: d, areaPath };
}

// Safe product thumbnail with monogram fallback on broken URL
function ProductThumb({
  src,
  title,
  bg,
  border,
  accentColor,
}: {
  src?: string;
  title: string;
  bg: string;
  border: string;
  accentColor: string;
}) {
  const [imgError, setImgError] = useState(false);
  const showImg = Boolean(src) && !imgError;

  return (
    <div
      style={{
        width: '42px',
        height: '42px',
        borderRadius: '10px',
        background: bg,
        border: `1px solid ${border}`,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {showImg ? (
        <img
          src={src}
          alt={title}
          onError={() => setImgError(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <span style={{ fontSize: '14px', fontWeight: 700, color: accentColor }}>
          {title?.charAt(0)?.toUpperCase() || 'W'}
        </span>
      )}
    </div>
  );
}

// Compute crisp human-friendly Y-axis step & ceiling (3 clean intervals -> 4 ticks)
function computeNiceCeiling(rawMax: number): { ceiling: number; step: number } {
  if (rawMax <= 0) return { ceiling: 15000, step: 5000 };
  const target = (rawMax * 1.12) / 3;
  const magnitude = Math.pow(10, Math.floor(Math.log10(target)));
  const normalized = target / magnitude;
  const niceNorm =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = Math.max(1000, Math.round(niceNorm * magnitude));
  return { ceiling: step * 3, step };
}

// ── Activity Routing Helper ────────────────────────────────────────────────
const getActivityHref = (type: Activity['type']): string => {
  switch (type) {
    case 'order':
      return '/admin/orders';
    case 'product':
      return '/admin/products';
    case 'message':
      return '/admin/messages';
    case 'customer':
      return '/admin/careers/applications';
    default:
      return '/admin/dashboard';
  }
};

// ── Main Dashboard Page ───────────────────────────────────────────────────
export default function AdminDashboard(): React.JSX.Element {
  const [stats, setStats] = useState<DashboardStats>({
    totalProducts: 0,
    totalCustomers: 0,
    pendingOrders: 0,
    openVacancies: 0,
    jobApplications: 0,
    newMessages: 0,
    lowStockItems: 0,
    onlineCustomers: 0,
    uncompletedLeads: 0,
    totalRevenue: 0,
    todayRevenue: 0,
    todayOrders: 0,
    avgOrderValue: 0,
    revenueChangePct: null,
    last7Revenue: 0,
    pendingApprovals: 0,
    ordersDistribution: {
      total: 0,
      completed: 0,
      processing: 0,
      pending: 0,
      cancelled: 0,
    },
    salesOverview: [],
    salesOverview30d: [],
    topProducts: [],
  });

  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [adminName, setAdminName] = useState<string>(() => {
    const cached = getCachedAdminMeSync();
    return cached?.data?.username || 'Administrator';
  });

  const [chartRange, setChartRange] = useState<RangeOption>('14d');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [todayLabel, setTodayLabel] = useState<string>('');
  const [greeting, setGreeting] = useState<string>('Welcome back');

  const mountedRef = useRef(true);

  // Hydrate live date/greeting and cached admin profile safely on client
  useEffect(() => {
    mountedRef.current = true;

    setGreeting(getGreeting());
    setTodayLabel(
      new Date().toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    );

    fetchAdminMeCached()
      .then((res) => {
        if (mountedRef.current && res.status === 200 && res.data?.username) {
          setAdminName(res.data.username);
        }
      })
      .catch(() => {});

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchStats = useCallback(async (showFeedback = false) => {
    if (showFeedback) setRefreshing(true);
    try {
      const res = await fetch('/api/admin/dashboard/stats', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Failed to fetch stats');
      const data = await res.json();
      if (mountedRef.current && data.success) {
        const s = data.data.stats || {};
        setStats((prev) => ({
          ...prev,
          ...s,
          ordersDistribution: {
            ...prev.ordersDistribution,
            ...(s.ordersDistribution || {}),
          },
          salesOverview: s.salesOverview || [],
          salesOverview30d: s.salesOverview30d || s.salesOverview || [],
          topProducts: s.topProducts || [],
        }));
        setActivities(data.data.activities || []);
        setLastSyncedAt(
          new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
          })
        );
        if (showFeedback) {
          toast.success('Dashboard synced', { id: 'winsor-dash-sync' });
        }
      }
    } catch (err) {
      console.error('Error fetching dashboard stats:', err);
      if (showFeedback) {
        toast.error('Could not refresh dashboard data');
      } else {
        toast.error('Could not load dashboard data', { id: 'winsor-dash-load-err' });
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchStats(false);

    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchStats(false);
      }
    }, 60000);

    const onNewOrder = () => fetchStats(false);
    window.addEventListener('winsor:new-order-detected', onNewOrder);

    return () => {
      clearInterval(interval);
      window.removeEventListener('winsor:new-order-detected', onNewOrder);
    };
  }, [fetchStats]);

  // ── Derived Chart Series ─────────────────────────────────────────────────
  const activeSeries = useMemo<SalesPoint[]>(() => {
    const source30 =
      stats.salesOverview30d && stats.salesOverview30d.length > 0
        ? stats.salesOverview30d
        : stats.salesOverview || [];
    if (chartRange === '7d') return source30.slice(-7);
    if (chartRange === '14d') return source30.slice(-14);
    return source30;
  }, [stats.salesOverview, stats.salesOverview30d, chartRange]);

  // Reset hovered point when switching period
  useEffect(() => {
    setHoveredIdx(null);
  }, [chartRange]);

  const periodRevenue = useMemo(
    () => activeSeries.reduce((acc, d) => acc + (d.amount || 0), 0),
    [activeSeries]
  );

  const periodOrders = useMemo(
    () => activeSeries.reduce((acc, d) => acc + (d.orders || 0), 0),
    [activeSeries]
  );

  // SVG chart geometry
  const chartGeometry = useMemo(() => {
    const width = 680;
    const height = 228;
    const padLeft = 64;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 34;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const baselineY = height - padBottom;

    const rawMax = Math.max(...activeSeries.map((d) => d.amount || 0), 0);
    const { ceiling, step: yStep } = computeNiceCeiling(rawMax);
    const yTicks = [0, 1, 2, 3].map((idx) => ({
      value: yStep * idx,
      y: baselineY - (idx / 3) * plotH,
    }));

    const points = activeSeries.map((d, i) => {
      const denom = Math.max(1, activeSeries.length - 1);
      const x = activeSeries.length === 1 ? padLeft + plotW / 2 : padLeft + (i / denom) * plotW;
      const y = baselineY - ((d.amount || 0) / ceiling) * plotH;
      return { x, y, ...d };
    });

    const { linePath, areaPath } = buildSmoothPaths(points, baselineY, padTop);

    // Choose evenly spaced x-axis label indices so adjacent dates never collide
    const maxLabels = chartRange === '7d' ? 7 : chartRange === '14d' ? 6 : 6;
    const step = Math.max(1, Math.ceil((points.length - 1) / Math.max(1, maxLabels - 1)));
    const labelList: number[] = [];
    for (let i = 0; i < points.length; i += step) labelList.push(i);
    if (points.length > 0) {
      const lastIdx = points.length - 1;
      const prev = labelList[labelList.length - 1];
      if (prev !== lastIdx) {
        if (lastIdx - prev < Math.max(2, Math.ceil(step * 0.6)) && labelList.length > 1) {
          labelList[labelList.length - 1] = lastIdx;
        } else {
          labelList.push(lastIdx);
        }
      }
    }
    const xLabelIndices = new Set<number>(labelList);

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      baselineY,
      ceiling,
      rawMax,
      yTicks,
      points,
      linePath,
      areaPath,
      xLabelIndices,
    };
  }, [activeSeries, chartRange]);

  // ── Derived Fulfillment Metrics ──────────────────────────────────────────
  const totalOrders = stats.ordersDistribution?.total || 0;
  const completedCount = stats.ordersDistribution?.completed || 0;
  const processingCount = stats.ordersDistribution?.processing || 0;
  const pendingCount = stats.ordersDistribution?.pending || 0;
  const cancelledCount = stats.ordersDistribution?.cancelled || 0;

  const pct = (n: number) => (totalOrders > 0 ? Math.round((n / totalOrders) * 100) : 0);
  const completedPct = pct(completedCount);
  const processingPct = pct(processingCount);
  const pendingPct = pct(pendingCount);

  // Donut circumference math (r = 52 -> C = 326.73)
  const donutRadius = 52;
  const donutC = 2 * Math.PI * donutRadius;
  const completedArc = totalOrders > 0 ? (completedCount / totalOrders) * donutC : 0;
  const processingArc = totalOrders > 0 ? (processingCount / totalOrders) * donutC : 0;
  const pendingArc = totalOrders > 0 ? (pendingCount / totalOrders) * donutC : 0;

  // ── Urgent Radar Items ───────────────────────────────────────────────────
  const urgentAlerts = useMemo(() => {
    const items: { label: string; count: number; href: string; tone: 'red' | 'amber' | 'gold' }[] = [];
    if (stats.pendingOrders > 0) {
      items.push({
        label: stats.pendingOrders === 1 ? 'Pending Order' : 'Pending Orders',
        count: stats.pendingOrders,
        href: '/admin/orders',
        tone: 'red',
      });
    }
    if (stats.uncompletedLeads > 0) {
      items.push({
        label: stats.uncompletedLeads === 1 ? 'Checkout Lead' : 'Checkout Leads',
        count: stats.uncompletedLeads,
        href: '/admin/checkout-leads',
        tone: 'gold',
      });
    }
    if (stats.pendingApprovals > 0) {
      items.push({
        label: stats.pendingApprovals === 1 ? 'Pending Approval' : 'Pending Approvals',
        count: stats.pendingApprovals,
        href: '/admin/approvals',
        tone: 'red',
      });
    }
    if (stats.lowStockItems > 0) {
      items.push({
        label: stats.lowStockItems === 1 ? 'Low Stock Item' : 'Low Stock Items',
        count: stats.lowStockItems,
        href: '/admin/inventory',
        tone: 'amber',
      });
    }
    if (stats.newMessages > 0) {
      items.push({
        label: stats.newMessages === 1 ? 'Unread Message' : 'Unread Messages',
        count: stats.newMessages,
        href: '/admin/messages',
        tone: 'amber',
      });
    }
    return items;
  }, [
    stats.pendingOrders,
    stats.uncompletedLeads,
    stats.pendingApprovals,
    stats.lowStockItems,
    stats.newMessages,
  ]);

  // ── Filtered Activities ──────────────────────────────────────────────────
  const filteredActivities = useMemo(() => {
    if (activityFilter === 'all') return activities;
    if (activityFilter === 'inquiry') {
      return activities.filter((a) => a.type === 'message' || a.type === 'customer');
    }
    return activities.filter((a) => a.type === activityFilter);
  }, [activities, activityFilter]);

  const maxProductSales = useMemo(
    () => Math.max(...(stats.topProducts || []).map((p) => p.sales || 0), 1),
    [stats.topProducts]
  );

  // ── Atelier Light Design Tokens ──────────────────────────────────────────
  const T = {
    cardBg: '#FFFFFF',
    cardElevated: '#FAF8F4',
    cardBorder: '#E7E1D5',
    cardHoverBorder: '#C5A052',
    cardShadow: '0 1px 2px rgba(20, 17, 13, 0.04), 0 12px 28px -18px rgba(20, 17, 13, 0.14)',
    textPrimary: '#15120D',
    textSecondary: '#645C4F',
    textMuted: '#8E8475',
    gold: '#8F6A16',
    goldStrong: '#B58927',
    goldSoftBg: 'rgba(143, 106, 22, 0.09)',
    goldSoftBorder: 'rgba(143, 106, 22, 0.24)',
    divider: '#EFEBE2',
    pillBg: '#F4F1EA',
    pillActiveBg: '#16130E',
    pillActiveText: '#F6E7C3',
    gridStroke: '#ECE7DC',
    trackBg: '#EFEBE2',
    rowHover: '#FAF7F0',
    alertBarBg: '#FFFFFF',
    alertBarBorder: '#E5D8BC',
    emerald: '#0F8A5F',
    emeraldBg: 'rgba(15, 138, 95, 0.10)',
    coral: '#C93838',
    coralBg: 'rgba(201, 56, 56, 0.10)',
    amber: '#B4690E',
    amberBg: 'rgba(180, 105, 14, 0.11)',
  };

  // Operations Queue items
  const queueItems = [
    {
      label: 'Checkout Leads',
      sub: 'Uncompleted checkout drafts',
      count: stats.uncompletedLeads,
      href: '/admin/checkout-leads',
      tone: stats.uncompletedLeads > 0 ? 'gold' : 'idle',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 12h6" />
          <path d="M9 16h4" />
        </svg>
      ),
    },
    {
      label: 'Pending Approvals',
      sub: 'Staff changes awaiting sign-off',
      count: stats.pendingApprovals,
      href: '/admin/approvals',
      tone: stats.pendingApprovals > 0 ? 'red' : 'idle',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 12l2 2 4-4" />
          <circle cx="12" cy="12" r="9" />
        </svg>
      ),
    },
    {
      label: 'Low Stock Alerts',
      sub: 'Variants below threshold',
      count: stats.lowStockItems,
      href: '/admin/inventory',
      tone: stats.lowStockItems > 0 ? 'amber' : 'idle',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      ),
    },
    {
      label: 'Unread Messages',
      sub: 'Customer contact inquiries',
      count: stats.newMessages,
      href: '/admin/messages',
      tone: stats.newMessages > 0 ? 'amber' : 'idle',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      ),
    },
    {
      label: 'Career Applications',
      sub: `${stats.openVacancies} active ${stats.openVacancies === 1 ? 'vacancy' : 'vacancies'}`,
      count: stats.jobApplications,
      href: '/admin/careers/applications',
      tone: stats.jobApplications > 0 ? 'gold' : 'idle',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="7" width="20" height="14" rx="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </svg>
      ),
    },
  ] as const;

  const totalQueuePending =
    stats.uncompletedLeads +
    stats.pendingApprovals +
    stats.lowStockItems +
    stats.newMessages +
    stats.jobApplications;

  // Quick Launchpad links
  const quickActions = [
    {
      label: 'Add Watch',
      sub: 'New timepiece',
      href: '/admin/products/new',
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="6" />
          <polyline points="12 10 12 12 13.5 13" />
          <path d="M9 2h6l1 4H8l1-4zM8 18h8l-1 4H9l-1-4z" />
        </svg>
      ),
    },
    {
      label: 'Add Accessory',
      sub: 'Belt or wallet',
      href: '/admin/products/new-accessory',
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <path d="M16 12h.01" />
          <path d="M2 10h20" />
        </svg>
      ),
    },
    {
      label: 'Manage Orders',
      sub: `${stats.pendingOrders} pending`,
      href: '/admin/orders',
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
          <line x1="3" y1="6" x2="21" y2="6" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      ),
    },
    {
      label: 'Checkout Leads',
      sub: `${stats.uncompletedLeads} open`,
      href: '/admin/checkout-leads',
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <path d="M9 14l2 2 4-4" />
        </svg>
      ),
    },
    {
      label: 'Coupons',
      sub: 'Promo codes',
      href: '/admin/coupons',
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </svg>
      ),
    },
    {
      label: 'Inventory',
      sub: 'Stock levels',
      href: '/admin/inventory',
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      ),
    },
  ];

  if (loading) {
    return (
      <PermissionGate permission="dashboard_view">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '440px',
          }}
        >
          <WinsorLoader label="Loading Executive Overview…" />
        </div>
      </PermissionGate>
    );
  }

  const activePoint =
    hoveredIdx !== null && chartGeometry.points[hoveredIdx]
      ? chartGeometry.points[hoveredIdx]
      : null;

  return (
    <PermissionGate permission="dashboard_view">
      <div
        className="wd-root"
        style={{
          fontFamily: "'Jost', sans-serif",
          color: T.textPrimary,
          padding: '4px 0 28px',
          maxWidth: '1480px',
          margin: '0 auto',
        }}
      >
        <style>{`
          .wd-root * { box-sizing: border-box; }
          .wd-nums { font-variant-numeric: tabular-nums; }

          .wd-hero {
            position: relative;
            overflow: hidden;
            border-radius: 20px;
            background: linear-gradient(135deg, #12100C 0%, #1D1811 52%, #13110D 100%);
            border: 1px solid rgba(223, 177, 91, 0.28);
            box-shadow: 0 20px 44px -22px rgba(15, 11, 5, 0.65), inset 0 1px 0 rgba(255, 240, 200, 0.08);
            padding: 26px 30px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 20px;
            flex-wrap: wrap;
            margin-bottom: 18px;
          }
          .wd-hero::before {
            content: '';
            position: absolute;
            right: -60px;
            top: -80px;
            width: 340px;
            height: 340px;
            background: radial-gradient(circle, rgba(223, 177, 91, 0.16) 0%, rgba(223, 177, 91, 0) 70%);
            pointer-events: none;
          }

          .wd-hero-cta-primary {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 10px 16px;
            border-radius: 10px;
            background: linear-gradient(135deg, #E2BA68 0%, #C49336 100%);
            color: #14110A;
            font-size: 12.5px;
            font-weight: 600;
            letter-spacing: 0.03em;
            text-decoration: none;
            border: 1px solid rgba(255, 240, 200, 0.35);
            box-shadow: 0 8px 20px -8px rgba(212, 165, 74, 0.55);
            transition: transform 0.2s ease, box-shadow 0.2s ease, filter 0.2s ease;
            white-space: nowrap;
          }
          .wd-hero-cta-primary:hover {
            transform: translateY(-1px);
            filter: brightness(1.06);
            box-shadow: 0 12px 24px -8px rgba(212, 165, 74, 0.7);
          }

          .wd-hero-cta-secondary {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 10px 15px;
            border-radius: 10px;
            background: rgba(255, 255, 255, 0.07);
            color: #F5E8C7;
            font-size: 12.5px;
            font-weight: 500;
            letter-spacing: 0.03em;
            text-decoration: none;
            border: 1px solid rgba(223, 177, 91, 0.28);
            transition: background 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
            white-space: nowrap;
          }
          .wd-hero-cta-secondary:hover {
            background: rgba(223, 177, 91, 0.16);
            border-color: rgba(223, 177, 91, 0.52);
            transform: translateY(-1px);
          }

          .wd-hero-icon-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            height: 39px;
            padding: 0 12px;
            border-radius: 10px;
            background: rgba(255, 255, 255, 0.06);
            color: #E7DCC2;
            border: 1px solid rgba(255, 255, 255, 0.14);
            cursor: pointer;
            font-family: 'Jost', sans-serif;
            font-size: 12px;
            font-weight: 500;
            transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease;
            white-space: nowrap;
          }
          .wd-hero-icon-btn:hover {
            background: rgba(223, 177, 91, 0.16);
            border-color: rgba(223, 177, 91, 0.45);
            color: #FFF6DC;
          }

          .wd-grid-4 {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 16px;
            margin-bottom: 18px;
          }
          .wd-grid-analytics {
            display: grid;
            grid-template-columns: minmax(0, 1.85fr) minmax(300px, 1fr);
            gap: 18px;
            margin-bottom: 18px;
          }
          .wd-grid-mid {
            display: grid;
            grid-template-columns: minmax(300px, 1fr) minmax(0, 1.45fr);
            gap: 18px;
            margin-bottom: 18px;
          }
          .wd-grid-bottom {
            display: grid;
            grid-template-columns: minmax(0, 1.55fr) minmax(300px, 1fr);
            gap: 18px;
          }
          .wd-quick-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
          }

          .wd-card {
            min-width: 0;
            max-width: 100%;
            overflow: hidden;
            background: ${T.cardBg};
            border: 1px solid ${T.cardBorder};
            border-radius: 16px;
            box-shadow: ${T.cardShadow};
            transition: border-color 0.2s ease, box-shadow 0.2s ease;
          }

          .wd-card-pad {
            padding: 22px 24px;
          }

          .wd-card-pad-sm {
            padding: 22px 20px;
          }

          .wd-alert-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
            padding: 11px 16px;
            border-radius: 14px;
            background: ${T.alertBarBg};
            border: 1px solid ${T.alertBarBorder};
            margin-bottom: 18px;
          }

          .wd-fulfillment-body {
            display: flex;
            align-items: center;
            gap: 24px;
            flex-wrap: wrap;
            flex: 1;
          }

          .wd-kpi-card {
            position: relative;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            padding: 20px 20px 18px;
            border-radius: 16px;
            background: ${T.cardBg};
            border: 1px solid ${T.cardBorder};
            box-shadow: ${T.cardShadow};
            text-decoration: none;
            color: inherit;
            overflow: hidden;
            min-height: 142px;
            transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.22s ease, box-shadow 0.22s ease;
          }
          .wd-kpi-card:hover {
            transform: translateY(-2px);
            border-color: ${T.cardHoverBorder};
            box-shadow: 0 14px 30px -16px rgba(143,106,22,0.22);
          }

          .wd-queue-row {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 11px 12px;
            border-radius: 12px;
            text-decoration: none;
            color: inherit;
            border: 1px solid transparent;
            transition: background 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
          }
          .wd-queue-row:hover {
            background: ${T.rowHover};
            border-color: ${T.goldSoftBorder};
            transform: translateX(2px);
          }

          .wd-quick-tile {
            display: flex;
            align-items: center;
            gap: 11px;
            padding: 13px 13px;
            border-radius: 12px;
            text-decoration: none;
            color: inherit;
            background: ${T.cardElevated};
            border: 1px solid ${T.cardBorder};
            transition: transform 0.18s ease, border-color 0.18s ease, background 0.18s ease;
          }
          .wd-quick-tile:hover {
            transform: translateY(-2px);
            border-color: ${T.cardHoverBorder};
            background: ${T.rowHover};
          }

          .wd-activity-row {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 11px 12px;
            border-radius: 11px;
            text-decoration: none;
            color: inherit;
            transition: background 0.18s ease;
          }
          .wd-activity-row:hover {
            background: ${T.rowHover};
          }

          .wd-alert-chip {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 6px 11px;
            border-radius: 999px;
            font-size: 12px;
            font-weight: 500;
            text-decoration: none;
            transition: transform 0.18s ease, filter 0.18s ease;
            white-space: nowrap;
          }
          .wd-alert-chip:hover {
            transform: translateY(-1px);
            filter: brightness(0.97);
          }

          @keyframes wdLivePulse {
            0%, 100% { box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.55); }
            50% { box-shadow: 0 0 0 6px rgba(52, 211, 153, 0); }
          }
          @keyframes wdSpin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }

          @media (max-width: 1260px) {
            .wd-grid-4 {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }
            .wd-grid-analytics,
            .wd-grid-mid,
            .wd-grid-bottom {
              grid-template-columns: minmax(0, 1fr);
            }
          }

          @media (max-width: 640px) {
            .wd-hero {
              padding: 20px 16px;
              border-radius: 16px;
            }
            .wd-card-pad,
            .wd-card-pad-sm {
              padding: 18px 16px;
            }
            .wd-alert-bar {
              flex-direction: column;
              align-items: flex-start;
              padding: 12px 14px;
              gap: 10px;
            }
            .wd-fulfillment-body {
              flex-direction: column;
              align-items: stretch;
              gap: 18px;
            }
            .wd-grid-4 {
              grid-template-columns: minmax(0, 1fr);
              gap: 12px;
            }
            .wd-kpi-card {
              min-height: 124px;
              padding: 16px;
            }
            .wd-quick-grid {
              grid-template-columns: minmax(0, 1fr);
            }
            .wd-hero-watch-art {
              display: none !important;
            }
          }
        `}</style>

        {/* ══════════════════════════════════════════════════════════════════
            1. EXECUTIVE COMMAND HERO BANNER (OBSIDIAN & CHAMPAGNE GOLD)
           ══════════════════════════════════════════════════════════════════ */}
        <section className="wd-hero" aria-label="Executive Overview Header">
          {/* Subtle luxury timepiece watermark on desktop */}
          <div
            className="wd-hero-watch-art"
            aria-hidden="true"
            style={{
              position: 'absolute',
              right: '365px',
              top: '-18px',
              bottom: '-18px',
              width: '150px',
              opacity: 0.22,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img
              src="/winsor_hero_backgroundremoved.webp"
              alt=""
              style={{
                height: '132%',
                objectFit: 'contain',
                transform: 'rotate(14deg)',
                filter: 'drop-shadow(0 14px 24px rgba(0, 0, 0, 0.55))',
              }}
            />
          </div>

          <div style={{ position: 'relative', zIndex: 2, minWidth: 0, flex: '1 1 320px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                marginBottom: '10px',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  background: 'rgba(16, 185, 129, 0.14)',
                  border: '1px solid rgba(52, 211, 153, 0.34)',
                  color: '#6EE7B7',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    background: '#34D399',
                    animation: 'wdLivePulse 2.2s infinite',
                  }}
                />
                Store Live
              </span>

              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.18em',
                  color: '#DFB15B',
                  textTransform: 'uppercase',
                }}
              >
                Winsor Executive Suite
              </span>

              {lastSyncedAt && (
                <span
                  className="wd-nums"
                  style={{
                    fontSize: '11px',
                    color: 'rgba(245, 232, 199, 0.55)',
                  }}
                >
                  · Synced {lastSyncedAt}
                </span>
              )}
            </div>

            <h1
              style={{
                fontFamily: "'Cormorant Garamond', serif",
                fontSize: 'clamp(26px, 2.8vw, 36px)',
                fontWeight: 600,
                color: '#FAF6EE',
                margin: '0 0 6px',
                lineHeight: 1.12,
                letterSpacing: '0.01em',
              }}
            >
              {greeting}, {adminName}
            </h1>

            <p
              className="wd-nums"
              style={{
                margin: 0,
                fontSize: '13px',
                color: 'rgba(245, 238, 224, 0.72)',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span>{todayLabel || 'Executive Operations'}</span>
              <span style={{ opacity: 0.4 }}>•</span>
              <span style={{ color: '#F0CB7B', fontWeight: 500 }}>
                Today: {formatLKR(stats.todayRevenue)}{' '}
                <span style={{ opacity: 0.8, fontWeight: 400 }}>
                  ({stats.todayOrders} {stats.todayOrders === 1 ? 'order' : 'orders'})
                </span>
              </span>
            </p>
          </div>

          {/* Right Utility & Action Cluster */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              display: 'flex',
              alignItems: 'center',
              gap: '9px',
              flexWrap: 'wrap',
            }}
          >
            <Link href="/admin/products/new" className="wd-hero-cta-primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              Add Watch
            </Link>

            <Link href="/admin/products/new-accessory" className="wd-hero-cta-secondary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              Add Accessory
            </Link>

            <button
              type="button"
              onClick={() => fetchStats(true)}
              disabled={refreshing}
              className="wd-hero-icon-btn"
              title="Refresh live data"
              aria-label="Refresh live dashboard data"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ animation: refreshing ? 'wdSpin 0.8s linear infinite' : 'none' }}
              >
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
              <span>{refreshing ? 'Syncing' : 'Refresh'}</span>
            </button>
          </div>
        </section>

        {/* ══════════════════════════════════════════════════════════════════
            2. PRIORITY ATTENTION STRIP (SHOWN ONLY WHEN ACTION IS NEEDED)
           ══════════════════════════════════════════════════════════════════ */}
        {urgentAlerts.length > 0 && (
          <div className="wd-alert-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <span
                style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  background: T.coral,
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 600,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: T.textSecondary,
                }}
              >
                Needs Attention
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: 1 }}>
              {urgentAlerts.map((item) => {
                const badgeBg =
                  item.tone === 'red' ? T.coralBg : item.tone === 'amber' ? T.amberBg : T.goldSoftBg;
                const badgeColor =
                  item.tone === 'red' ? T.coral : item.tone === 'amber' ? T.amber : T.gold;
                return (
                  <Link
                    key={item.href + item.label}
                    href={item.href}
                    className="wd-alert-chip wd-nums"
                    style={{
                      background: badgeBg,
                      color: badgeColor,
                      border: `1px solid ${badgeColor}33`,
                    }}
                  >
                    <strong style={{ fontWeight: 700 }}>{item.count}</strong>
                    <span>{item.label}</span>
                    <span aria-hidden="true">→</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            3. TIER 1 — 4 PRIMARY EXECUTIVE KPI CARDS
           ══════════════════════════════════════════════════════════════════ */}
        <section className="wd-grid-4" aria-label="Primary Store KPIs">
          {/* KPI 1: Total Revenue */}
          <Link href="/admin/orders" className="wd-kpi-card">
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '3px',
                background: 'linear-gradient(90deg, #DFB15B, #9A741B)',
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: T.textSecondary,
                }}
              >
                Total Revenue
              </span>
              <span
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: T.goldSoftBg,
                  border: `1px solid ${T.goldSoftBorder}`,
                  color: T.gold,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                  <polyline points="17 6 23 6 23 12" />
                </svg>
              </span>
            </div>

            <div style={{ margin: '10px 0 8px' }}>
              <p
                className="wd-nums"
                style={{
                  margin: 0,
                  fontSize: formatLKR(stats.totalRevenue).length > 13 ? '21px' : '25px',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: T.textPrimary,
                  lineHeight: 1.15,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {formatLKR(stats.totalRevenue)}
              </p>
            </div>

            <div
              className="wd-nums"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              {stats.revenueChangePct !== null ? (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: stats.revenueChangePct >= 0 ? T.emeraldBg : T.coralBg,
                    color: stats.revenueChangePct >= 0 ? T.emerald : T.coral,
                  }}
                >
                  {stats.revenueChangePct >= 0 ? '↑' : '↓'} {Math.abs(stats.revenueChangePct)}% 7d
                </span>
              ) : (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 500,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: T.goldSoftBg,
                    color: T.gold,
                  }}
                >
                  7d: {formatCompactLKR(stats.last7Revenue)}
                </span>
              )}
              <span style={{ fontSize: '11.5px', color: T.textMuted }}>
                AOV {formatCompactLKR(stats.avgOrderValue)}
              </span>
            </div>
          </Link>

          {/* KPI 2: Pending Orders */}
          <Link href="/admin/orders" className="wd-kpi-card">
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '3px',
                background: stats.pendingOrders > 0 ? T.coral : T.emerald,
                opacity: 0.85,
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: T.textSecondary,
                }}
              >
                Pending Orders
              </span>
              <span
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: stats.pendingOrders > 0 ? T.coralBg : T.emeraldBg,
                  color: stats.pendingOrders > 0 ? T.coral : T.emerald,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              </span>
            </div>

            <div style={{ margin: '10px 0 8px' }}>
              <p
                className="wd-nums"
                style={{
                  margin: 0,
                  fontSize: '28px',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: T.textPrimary,
                  lineHeight: 1.1,
                }}
              >
                {stats.pendingOrders.toLocaleString()}
              </p>
            </div>

            <div
              className="wd-nums"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: stats.pendingOrders > 0 ? T.coralBg : T.emeraldBg,
                  color: stats.pendingOrders > 0 ? T.coral : T.emerald,
                }}
              >
                {stats.pendingOrders > 0 ? 'Action Needed' : 'All Caught Up'}
              </span>
              <span style={{ fontSize: '11.5px', color: T.textMuted }}>
                {totalOrders.toLocaleString()} total placed
              </span>
            </div>
          </Link>

          {/* KPI 3: Customers */}
          <Link href="/admin/customers" className="wd-kpi-card">
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '3px',
                background: 'linear-gradient(90deg, #3B82F6, #60A5FA)',
                opacity: 0.75,
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: T.textSecondary,
                }}
              >
                Customers
              </span>
              <span
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: 'rgba(59, 130, 246, 0.09)',
                  color: '#2563EB',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
            </div>

            <div style={{ margin: '10px 0 8px' }}>
              <p
                className="wd-nums"
                style={{
                  margin: 0,
                  fontSize: '28px',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: T.textPrimary,
                  lineHeight: 1.1,
                }}
              >
                {stats.totalCustomers.toLocaleString()}
              </p>
            </div>

            <div
              className="wd-nums"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: stats.onlineCustomers > 0 ? T.emeraldBg : T.pillBg,
                  color: stats.onlineCustomers > 0 ? T.emerald : T.textSecondary,
                }}
              >
                +{stats.onlineCustomers} in 24h
              </span>
              <span style={{ fontSize: '11.5px', color: T.textMuted }}>Directory →</span>
            </div>
          </Link>

          {/* KPI 4: Active Catalog */}
          <Link href="/admin/products" className="wd-kpi-card">
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '3px',
                background: stats.lowStockItems > 0 ? T.amber : T.gold,
                opacity: 0.85,
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: T.textSecondary,
                }}
              >
                Active Catalog
              </span>
              <span
                style={{
                  width: '34px',
                  height: '34px',
                  borderRadius: '10px',
                  background: T.goldSoftBg,
                  border: `1px solid ${T.goldSoftBorder}`,
                  color: T.gold,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                </svg>
              </span>
            </div>

            <div style={{ margin: '10px 0 8px' }}>
              <p
                className="wd-nums"
                style={{
                  margin: 0,
                  fontSize: '28px',
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  color: T.textPrimary,
                  lineHeight: 1.1,
                }}
              >
                {stats.totalProducts.toLocaleString()}
              </p>
            </div>

            <div
              className="wd-nums"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: stats.lowStockItems > 0 ? T.amberBg : T.emeraldBg,
                  color: stats.lowStockItems > 0 ? T.amber : T.emerald,
                }}
              >
                {stats.lowStockItems > 0 ? `${stats.lowStockItems} low stock` : 'Stock healthy'}
              </span>
              <span style={{ fontSize: '11.5px', color: T.textMuted }}>Manage →</span>
            </div>
          </Link>
        </section>

        {/* ══════════════════════════════════════════════════════════════════
            4. TIER 2 — REVENUE ANALYTICS CHART + OPERATIONS QUEUE
           ══════════════════════════════════════════════════════════════════ */}
        <section className="wd-grid-analytics" aria-label="Analytics and Operations Queue">
          {/* Left: Revenue Performance Chart */}
          <div className="wd-card wd-card-pad" style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
                marginBottom: '16px',
              }}
            >
              <div>
                <h2
                  style={{
                    fontFamily: "'Cormorant Garamond', serif",
                    fontSize: '22px',
                    fontWeight: 600,
                    margin: 0,
                    color: T.textPrimary,
                    lineHeight: 1.2,
                  }}
                >
                  Revenue Performance
                </h2>
                <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: T.textMuted }}>
                  Daily net sales trajectory in Sri Lankan Rupees (LKR)
                </p>
              </div>

              {/* Working Period Switcher */}
              <div
                role="tablist"
                aria-label="Revenue chart timeframe"
                style={{
                  display: 'inline-flex',
                  padding: '3px',
                  borderRadius: '10px',
                  background: T.pillBg,
                  border: `1px solid ${T.divider}`,
                  gap: '2px',
                }}
              >
                {(['7d', '14d', '30d'] as RangeOption[]).map((opt) => {
                  const active = chartRange === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setChartRange(opt)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '7px',
                        border: 'none',
                        cursor: 'pointer',
                        fontFamily: "'Jost', sans-serif",
                        fontSize: '11.5px',
                        fontWeight: 600,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        background: active ? T.pillActiveBg : 'transparent',
                        color: active ? T.pillActiveText : T.textSecondary,
                        transition: 'all 0.18s ease',
                      }}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Period Summary Strip */}
            <div
              className="wd-nums"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '24px',
                flexWrap: 'wrap',
                paddingBottom: '16px',
                marginBottom: '12px',
                borderBottom: `1px solid ${T.divider}`,
              }}
            >
              <div>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.09em', color: T.textMuted }}>
                  {chartRange === '7d' ? 'Last 7 Days' : chartRange === '14d' ? 'Last 14 Days' : 'Last 30 Days'}
                </span>
                <p style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 700, color: T.textPrimary }}>
                  {formatLKR(periodRevenue)}
                </p>
              </div>
              <div style={{ width: '1px', height: '30px', background: T.divider }} />
              <div>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.09em', color: T.textMuted }}>
                  Orders Placed
                </span>
                <p style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 700, color: T.textPrimary }}>
                  {periodOrders}
                </p>
              </div>
              <div style={{ width: '1px', height: '30px', background: T.divider }} />
              <div>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.09em', color: T.textMuted }}>
                  Avg. Order
                </span>
                <p style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 700, color: T.gold }}>
                  {periodOrders > 0 ? formatLKR(periodRevenue / periodOrders) : formatLKR(stats.avgOrderValue)}
                </p>
              </div>
            </div>

            {/* Smooth Interactive SVG Area Chart */}
            <div style={{ position: 'relative', width: '100%', flex: 1, minHeight: '220px' }}>
              <svg
                viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
                style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
                onMouseLeave={() => setHoveredIdx(null)}
                role="img"
                aria-label="Revenue performance line chart"
              >
                <defs>
                  <linearGradient id="wdSalesAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#B58927" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#B58927" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {/* Horizontal Gridlines & Y-axis Ticks */}
                {chartGeometry.yTicks.map((tick, idx) => (
                  <g key={idx}>
                    <line
                      x1={chartGeometry.padLeft}
                      y1={tick.y}
                      x2={chartGeometry.width - chartGeometry.padRight}
                      y2={tick.y}
                      stroke={T.gridStroke}
                      strokeDasharray={idx === 0 ? '0' : '4 4'}
                      strokeWidth="1"
                    />
                    <text
                      x={chartGeometry.padLeft - 10}
                      y={tick.y + 4}
                      textAnchor="end"
                      fontSize="10.5"
                      fill={T.textMuted}
                      fontFamily="'Jost', sans-serif"
                    >
                      {formatCompactLKR(tick.value)}
                    </text>
                  </g>
                ))}

                {/* Area Fill & Smooth Curve */}
                {chartGeometry.areaPath && (
                  <path d={chartGeometry.areaPath} fill="url(#wdSalesAreaGrad)" />
                )}
                {chartGeometry.linePath && (
                  <path
                    d={chartGeometry.linePath}
                    fill="none"
                    stroke="#9A741B"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Subtle data markers for 7d/14d */}
                {chartRange !== '30d' &&
                  chartGeometry.points.map((pt, i) => (
                    <circle
                      key={`dot-${i}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredIdx === i ? 5 : 2.8}
                      fill={hoveredIdx === i ? '#DFB15B' : T.cardBg}
                      stroke="#9A741B"
                      strokeWidth="2"
                      style={{ transition: 'r 0.12s ease' }}
                    />
                  ))}

                {/* Active Hover Crosshair & Glowing Dot */}
                {activePoint && (
                  <g pointerEvents="none">
                    <line
                      x1={activePoint.x}
                      y1={chartGeometry.padTop}
                      x2={activePoint.x}
                      y2={chartGeometry.baselineY}
                      stroke="rgba(154,116,27,0.45)"
                      strokeDasharray="3 3"
                      strokeWidth="1.2"
                    />
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r="9"
                      fill="rgba(154,116,27,0.16)"
                    />
                    <circle
                      cx={activePoint.x}
                      cy={activePoint.y}
                      r="4.5"
                      fill="#DFB15B"
                      stroke="#14110C"
                      strokeWidth="1.8"
                    />
                  </g>
                )}

                {/* X-axis Date Labels */}
                {chartGeometry.points.map((pt, i) =>
                  chartGeometry.xLabelIndices.has(i) ? (
                    <text
                      key={`x-${i}`}
                      x={pt.x}
                      y={chartGeometry.height - 8}
                      textAnchor="middle"
                      fontSize="10.5"
                      fill={hoveredIdx === i ? T.gold : T.textMuted}
                      fontWeight={hoveredIdx === i ? '600' : '400'}
                      fontFamily="'Jost', sans-serif"
                    >
                      {pt.date}
                    </text>
                  ) : null
                )}

                {/* Interactive Hover / Tap Hit Columns */}
                {chartGeometry.points.map((pt, i) => {
                  const colW = chartGeometry.plotW / Math.max(1, chartGeometry.points.length);
                  return (
                    <rect
                      key={`hit-${i}`}
                      x={Math.max(chartGeometry.padLeft, pt.x - colW / 2)}
                      y={chartGeometry.padTop}
                      width={colW}
                      height={chartGeometry.plotH + 10}
                      fill="transparent"
                      style={{ cursor: 'crosshair' }}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onClick={() => setHoveredIdx(hoveredIdx === i ? null : i)}
                    />
                  );
                })}
              </svg>

              {/* Floating Executive Tooltip */}
              {activePoint && (
                <div
                  className="wd-nums"
                  style={{
                    position: 'absolute',
                    top: '8px',
                    left: `${Math.min(72, Math.max(12, (activePoint.x / chartGeometry.width) * 100))}%`,
                    transform: 'translateX(-50%)',
                    background: '#14120E',
                    color: '#FAF6EE',
                    border: '1px solid rgba(223, 177, 91, 0.45)',
                    borderRadius: '10px',
                    padding: '8px 12px',
                    boxShadow: '0 14px 28px rgba(0, 0, 0, 0.32)',
                    pointerEvents: 'none',
                    zIndex: 10,
                    minWidth: '132px',
                  }}
                >
                  <div style={{ fontSize: '10.5px', color: '#DFB15B', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    {activePoint.date}
                  </div>
                  <div style={{ fontSize: '14.5px', fontWeight: 700, marginTop: '2px' }}>
                    {formatLKR(activePoint.amount)}
                  </div>
                  <div style={{ fontSize: '11px', color: 'rgba(250, 246, 238, 0.65)', marginTop: '1px' }}>
                    {activePoint.orders ?? 0} {(activePoint.orders ?? 0) === 1 ? 'order' : 'orders'}
                  </div>
                </div>
              )}

              {chartGeometry.rawMax === 0 && (
                <p
                  style={{
                    textAlign: 'center',
                    fontSize: '12px',
                    color: T.textMuted,
                    margin: '4px 0 0',
                  }}
                >
                  No completed sales recorded in this {chartRange} window yet.
                </p>
              )}
            </div>
          </div>

          {/* Right: Operations Queue */}
          <div className="wd-card wd-card-pad-sm" style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                marginBottom: '14px',
                paddingBottom: '12px',
                borderBottom: `1px solid ${T.divider}`,
              }}
            >
              <div>
                <h2
                  style={{
                    fontFamily: "'Cormorant Garamond', serif",
                    fontSize: '21px',
                    fontWeight: 600,
                    margin: 0,
                    color: T.textPrimary,
                    lineHeight: 1.2,
                  }}
                >
                  Operations Queue
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: T.textMuted }}>
                  Priority items across your store
                </p>
              </div>
              <span
                className="wd-nums"
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '11px',
                  fontWeight: 600,
                  background: totalQueuePending > 0 ? T.goldSoftBg : T.emeraldBg,
                  color: totalQueuePending > 0 ? T.gold : T.emerald,
                  border: `1px solid ${totalQueuePending > 0 ? T.goldSoftBorder : 'transparent'}`,
                }}
              >
                {totalQueuePending > 0 ? `${totalQueuePending} open` : 'All clear'}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
              {queueItems.map((item) => {
                const iconBg =
                  item.tone === 'red'
                    ? T.coralBg
                    : item.tone === 'amber'
                      ? T.amberBg
                      : item.tone === 'gold'
                        ? T.goldSoftBg
                        : T.pillBg;
                const iconColor =
                  item.tone === 'red'
                    ? T.coral
                    : item.tone === 'amber'
                      ? T.amber
                      : item.tone === 'gold'
                        ? T.gold
                        : T.textSecondary;

                return (
                  <Link key={item.label} href={item.href} className="wd-queue-row">
                    <span
                      style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        background: iconBg,
                        color: iconColor,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {item.icon}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '13.5px',
                          fontWeight: 600,
                          color: T.textPrimary,
                          lineHeight: 1.25,
                        }}
                      >
                        {item.label}
                      </div>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: T.textMuted,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.sub}
                      </div>
                    </div>

                    <span
                      className="wd-nums"
                      style={{
                        minWidth: '28px',
                        height: '24px',
                        padding: '0 8px',
                        borderRadius: '999px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '12px',
                        fontWeight: 700,
                        background: item.count > 0 ? iconBg : T.pillBg,
                        color: item.count > 0 ? iconColor : T.textMuted,
                      }}
                    >
                      {item.count}
                    </span>

                    <span style={{ color: T.textMuted, fontSize: '14px' }} aria-hidden="true">
                      ›
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        {/* ══════════════════════════════════════════════════════════════════
            5. TIER 3 — ORDER FULFILLMENT MIX + TOP SELLING PIECES
           ══════════════════════════════════════════════════════════════════ */}
        <section className="wd-grid-mid" aria-label="Order Fulfillment and Best Sellers">
          {/* Left: Order Fulfillment Breakdown */}
          <div className="wd-card wd-card-pad" style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '18px',
              }}
            >
              <div>
                <h2
                  style={{
                    fontFamily: "'Cormorant Garamond', serif",
                    fontSize: '21px',
                    fontWeight: 600,
                    margin: 0,
                    color: T.textPrimary,
                    lineHeight: 1.2,
                  }}
                >
                  Order Fulfillment
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: T.textMuted }}>
                  Distribution across all placed orders
                </p>
              </div>
              <Link
                href="/admin/orders"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: T.gold,
                  textDecoration: 'none',
                }}
              >
                All Orders →
              </Link>
            </div>

            <div className="wd-fulfillment-body">
              {/* Crisp Radial Donut */}
              <div style={{ position: 'relative', width: '132px', height: '132px', flexShrink: 0, margin: '0 auto' }}>
                <svg viewBox="0 0 132 132" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
                  <circle
                    cx="66"
                    cy="66"
                    r={donutRadius}
                    fill="none"
                    stroke={T.trackBg}
                    strokeWidth="12"
                  />
                  {completedArc > 0 && (
                    <circle
                      cx="66"
                      cy="66"
                      r={donutRadius}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="12"
                      strokeDasharray={`${completedArc} ${donutC}`}
                      strokeDashoffset={0}
                      strokeLinecap="butt"
                    />
                  )}
                  {processingArc > 0 && (
                    <circle
                      cx="66"
                      cy="66"
                      r={donutRadius}
                      fill="none"
                      stroke="#D4A449"
                      strokeWidth="12"
                      strokeDasharray={`${processingArc} ${donutC}`}
                      strokeDashoffset={-completedArc}
                      strokeLinecap="butt"
                    />
                  )}
                  {pendingArc > 0 && (
                    <circle
                      cx="66"
                      cy="66"
                      r={donutRadius}
                      fill="none"
                      stroke="#E05252"
                      strokeWidth="12"
                      strokeDasharray={`${pendingArc} ${donutC}`}
                      strokeDashoffset={-(completedArc + processingArc)}
                      strokeLinecap="butt"
                    />
                  )}
                </svg>
                <div
                  className="wd-nums"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span style={{ fontSize: '22px', fontWeight: 700, color: T.textPrimary, lineHeight: 1 }}>
                    {totalOrders}
                  </span>
                  <span
                    style={{
                      fontSize: '9.5px',
                      fontWeight: 600,
                      letterSpacing: '0.12em',
                      textTransform: 'uppercase',
                      color: T.textMuted,
                      marginTop: '4px',
                    }}
                  >
                    Orders
                  </span>
                </div>
              </div>

              {/* Status Bars */}
              <div className="wd-nums" style={{ flex: '1 1 170px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {[
                  { label: 'Delivered', count: completedCount, pctVal: completedPct, color: '#10B981' },
                  { label: 'Processing & Shipped', count: processingCount, pctVal: processingPct, color: '#D4A449' },
                  { label: 'Pending Review', count: pendingCount, pctVal: pendingPct, color: '#E05252' },
                ].map((row) => (
                  <div key={row.label}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '6px',
                        fontSize: '12.5px',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '7px', color: T.textSecondary, fontWeight: 500 }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: row.color }} />
                        {row.label}
                      </span>
                      <span style={{ color: T.textPrimary, fontWeight: 600 }}>
                        {row.count}{' '}
                        <span style={{ color: T.textMuted, fontWeight: 400, fontSize: '11.5px' }}>
                          ({row.pctVal}%)
                        </span>
                      </span>
                    </div>
                    <div
                      style={{
                        height: '5px',
                        borderRadius: '999px',
                        background: T.trackBg,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${row.pctVal}%`,
                          background: row.color,
                          borderRadius: '999px',
                          transition: 'width 0.4s ease',
                        }}
                      />
                    </div>
                  </div>
                ))}

                {cancelledCount > 0 && (
                  <div style={{ fontSize: '11.5px', color: T.textMuted, paddingTop: '2px' }}>
                    Excluded from revenue: {cancelledCount} cancelled
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Top Selling Pieces */}
          <div className="wd-card wd-card-pad" style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '16px',
              }}
            >
              <div>
                <h2
                  style={{
                    fontFamily: "'Cormorant Garamond', serif",
                    fontSize: '21px',
                    fontWeight: 600,
                    margin: 0,
                    color: T.textPrimary,
                    lineHeight: 1.2,
                  }}
                >
                  Top Performing Pieces
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: T.textMuted }}>
                  Best-selling timepieces &amp; accessories by revenue
                </p>
              </div>
              <Link
                href="/admin/products"
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  color: T.gold,
                  textDecoration: 'none',
                }}
              >
                Catalog →
              </Link>
            </div>

            {stats.topProducts.length === 0 ? (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '32px 16px',
                  color: T.textMuted,
                  fontSize: '13px',
                }}
              >
                Top selling products will appear here as orders are completed.
              </div>
            ) : (
              <div className="wd-nums" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {stats.topProducts.map((prod, idx) => {
                  const sharePct = Math.max(6, Math.round(((prod.sales || 0) / maxProductSales) * 100));
                  const itemHref = prod.productId
                    ? `/admin/products/edit/${prod.productId}`
                    : '/admin/products';

                  return (
                    <Link
                      key={`${prod.title}-${idx}`}
                      href={itemHref}
                      className="wd-activity-row"
                      style={{
                        padding: '8px 10px',
                        borderRadius: '12px',
                        border: `1px solid ${T.divider}`,
                      }}
                    >
                      {/* Rank Badge */}
                      <span
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '7px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '11px',
                          fontWeight: 700,
                          flexShrink: 0,
                          background: idx === 0 ? 'linear-gradient(135deg, #E2BA68, #B58927)' : T.pillBg,
                          color: idx === 0 ? '#14110A' : T.textSecondary,
                        }}
                      >
                        {idx + 1}
                      </span>

                      {/* Thumbnail */}
                      <ProductThumb
                        src={prod.thumbnail}
                        title={prod.title}
                        bg={T.cardElevated}
                        border={T.divider}
                        accentColor={T.gold}
                      />

                      {/* Title + Bar */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'baseline',
                            justifyContent: 'space-between',
                            gap: '10px',
                            marginBottom: '6px',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 600,
                              color: T.textPrimary,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {prod.title}
                          </span>
                          <span
                            style={{
                              fontSize: '13px',
                              fontWeight: 700,
                              color: T.gold,
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {formatLKR(prod.sales)}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div
                            style={{
                              flex: 1,
                              height: '4px',
                              borderRadius: '999px',
                              background: T.trackBg,
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                height: '100%',
                                width: `${sharePct}%`,
                                borderRadius: '999px',
                                background:
                                  idx === 0
                                    ? 'linear-gradient(90deg, #C49336, #E5C16C)'
                                    : 'rgba(143, 106, 22, 0.45)',
                              }}
                            />
                          </div>
                          {typeof prod.units === 'number' && prod.units > 0 && (
                            <span style={{ fontSize: '11px', color: T.textMuted, whiteSpace: 'nowrap' }}>
                              {prod.units} sold
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* ══════════════════════════════════════════════════════════════════
            6. TIER 4 — LIVE ACTIVITY FEED + QUICK LAUNCHPAD & SYSTEM PULSE
           ══════════════════════════════════════════════════════════════════ */}
        <section className="wd-grid-bottom" aria-label="Recent Activity and Quick Actions">
          {/* Left: Live Activity Stream */}
          <div className="wd-card wd-card-pad" style={{ display: 'flex', flexDirection: 'column' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
                paddingBottom: '14px',
                marginBottom: '10px',
                borderBottom: `1px solid ${T.divider}`,
              }}
            >
              <div>
                <h2
                  style={{
                    fontFamily: "'Cormorant Garamond', serif",
                    fontSize: '21px',
                    fontWeight: 600,
                    margin: 0,
                    color: T.textPrimary,
                    lineHeight: 1.2,
                  }}
                >
                  Live Activity Stream
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: T.textMuted }}>
                  Orders, catalog updates &amp; customer inquiries
                </p>
              </div>

              {/* Filter Tabs */}
              <div
                style={{
                  display: 'inline-flex',
                  padding: '3px',
                  borderRadius: '10px',
                  background: T.pillBg,
                  border: `1px solid ${T.divider}`,
                  gap: '2px',
                }}
              >
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'order', label: 'Orders' },
                    { key: 'product', label: 'Catalog' },
                    { key: 'inquiry', label: 'Inquiries' },
                  ] as { key: ActivityFilter; label: string }[]
                ).map((tab) => {
                  const active = activityFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActivityFilter(tab.key)}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '7px',
                        border: 'none',
                        cursor: 'pointer',
                        fontFamily: "'Jost', sans-serif",
                        fontSize: '11.5px',
                        fontWeight: 600,
                        background: active ? T.pillActiveBg : 'transparent',
                        color: active ? T.pillActiveText : T.textSecondary,
                        transition: 'all 0.16s ease',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredActivities.length === 0 ? (
              <div
                style={{
                  padding: '36px 16px',
                  textAlign: 'center',
                  color: T.textMuted,
                  fontSize: '13px',
                }}
              >
                No recent activity matching this filter.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {filteredActivities.slice(0, 8).map((act) => {
                  const styleByType =
                    act.type === 'order'
                      ? { bg: T.goldSoftBg, color: T.gold, tag: 'Order' }
                      : act.type === 'product'
                        ? { bg: 'rgba(79,70,229,0.09)', color: '#4F46E5', tag: 'Catalog' }
                        : act.type === 'message'
                          ? { bg: T.emeraldBg, color: T.emerald, tag: 'Message' }
                          : { bg: T.amberBg, color: T.amber, tag: 'Career' };

                  return (
                    <Link key={act.id} href={getActivityHref(act.type)} className="wd-activity-row">
                      <span
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '9px',
                          background: styleByType.bg,
                          color: styleByType.color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {act.type === 'order' ? (
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                            <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                            <line x1="3" y1="6" x2="21" y2="6" />
                          </svg>
                        ) : act.type === 'product' ? (
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                            <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                          </svg>
                        ) : act.type === 'message' ? (
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                          </svg>
                        ) : (
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                            <rect x="2" y="7" width="20" height="14" rx="2" />
                            <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                          </svg>
                        )}
                      </span>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p
                          style={{
                            margin: 0,
                            fontSize: '13px',
                            lineHeight: 1.4,
                            color: T.textSecondary,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                          }}
                        >
                          <strong style={{ color: T.textPrimary, fontWeight: 600 }}>{act.user}</strong>{' '}
                          <span>{act.action}</span>{' '}
                          <span style={{ color: T.gold, fontWeight: 600 }}>{act.target}</span>
                        </p>
                      </div>

                      <span
                        className="wd-nums"
                        style={{
                          fontSize: '11.5px',
                          color: T.textMuted,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {formatRelativeTime(act.time)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Quick Launchpad + System Pulse */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div className="wd-card wd-card-pad-sm">
              <div style={{ marginBottom: '14px' }}>
                <h2
                  style={{
                    fontFamily: "'Cormorant Garamond', serif",
                    fontSize: '21px',
                    fontWeight: 600,
                    margin: 0,
                    color: T.textPrimary,
                    lineHeight: 1.2,
                  }}
                >
                  Quick Launchpad
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: T.textMuted }}>
                  Jump directly into daily workflows
                </p>
              </div>

              <div className="wd-quick-grid">
                {quickActions.map((qa) => (
                  <Link key={qa.href} href={qa.href} className="wd-quick-tile">
                    <span
                      style={{
                        width: '34px',
                        height: '34px',
                        borderRadius: '9px',
                        background: T.goldSoftBg,
                        border: `1px solid ${T.goldSoftBorder}`,
                        color: T.gold,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {qa.icon}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: 600,
                          color: T.textPrimary,
                          lineHeight: 1.25,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {qa.label}
                      </div>
                      <div
                        style={{
                          fontSize: '11px',
                          color: T.textMuted,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {qa.sub}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            {/* Compact System Health & Storefront Card */}
            <div
              className="wd-card"
              style={{
                padding: '18px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <span
                    style={{
                      width: '8px',
                      height: '8px',
                      borderRadius: '50%',
                      background: '#10B981',
                      boxShadow: '0 0 0 4px rgba(16, 185, 129, 0.16)',
                    }}
                  />
                  <span style={{ fontSize: '13px', fontWeight: 600, color: T.textPrimary }}>
                    Storefront &amp; API Operational
                  </span>
                </div>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: T.emeraldBg,
                    color: T.emerald,
                  }}
                >
                  Auto-Sync 60s
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  paddingTop: '10px',
                  borderTop: `1px solid ${T.divider}`,
                  fontSize: '12px',
                  color: T.textMuted,
                }}
              >
                <span className="wd-nums">
                  {lastSyncedAt ? `Last updated ${lastSyncedAt}` : 'Live telemetry connected'}
                </span>
                <a
                  href="/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: T.gold,
                    fontWeight: 600,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  View Storefront ↗
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>
    </PermissionGate>
  );
}
