'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import { toast } from 'react-hot-toast';
import { clearAdminMeCache } from '@/lib/adminSessionClient';

// Type alias for cleaner JSX usage throughout this file
type IconComponent = (props: { active: boolean }) => React.JSX.Element;

// ── Icon Components (SVG - no external deps) ───────────────────────────────
const DashboardIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </svg>
);

const ProductsIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
  </svg>
);

const OrdersIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
    <line x1="3" y1="6" x2="21" y2="6" />
    <path d="M16 10a4 4 0 0 1-8 0" />
  </svg>
);

const CheckoutLeadsIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
    <rect x="9" y="3" width="6" height="4" rx="1" />
    <path d="M9 12h6" />
    <path d="M9 16h4" />
  </svg>
);

const CustomersIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const MessagesIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const JobsIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
  </svg>
);

const StockIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
    <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
    <line x1="12" y1="22.08" x2="12" y2="12" />
  </svg>
);

const SettingsIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const RetailerIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const StaffIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M19 8v4c0 1.5 1.5 2.5 1.5 2.5s1.5-1 1.5-2.5V8l-1.5-.75L19 8z" stroke="#8d6d1b" strokeWidth="1.2" />
  </svg>
);

const ApprovalsIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 12l2 2 4-4" />
    <circle cx="12" cy="12" r="9" />
  </svg>
);


const CouponsIcon: IconComponent = ({ active }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
    <line x1="7" y1="7" x2="7.01" y2="7" />
  </svg>
);

const ReviewsIcon: IconComponent = ({ active }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={active ? '#8B6914' : '#8d6d1b'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    <path d="M9 10l2 2 4-4" />
  </svg>
);

const LogoutIcon = (): React.JSX.Element => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </svg>
);

const ChevronIcon = ({ open }: { open: boolean }): React.JSX.Element => (
  <svg 
    width="12" 
    height="12" 
    viewBox="0 0 24 24" 
    fill="none" 
    stroke="currentColor" 
    strokeWidth="2" 
    strokeLinecap="round"
    style={{ transition: 'transform 0.2s ease', transform: open ? 'rotate(180deg)' : 'rotate(0)' }}
  >
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

// ── Navigation Items ───────────────────────────────────────────────────────
interface NavItem {
  label: string;
  href: string;
  icon: IconComponent;
  badge?: number;
  children?: NavItem[];
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/admin/dashboard', icon: DashboardIcon },
  { 
    label: 'Products', 
    href: '/admin/products', 
    icon: ProductsIcon,
    children: [
      { label: 'All Products', href: '/admin/products', icon: () => <></> },
      { label: 'Add New Watches', href: '/admin/products/new', icon: () => <></> },
      { label: 'Add New Accessories', href: '/admin/products/new-accessory', icon: () => <></> },
      { label: 'Categories', href: '/admin/products/categories', icon: () => <></> },
    ]
  },
  { 
    label: 'Orders', 
    href: '/admin/orders', 
    icon: OrdersIcon,
    badge: 0
  },
  {
    label: 'Checkout Leads',
    href: '/admin/checkout-leads',
    icon: CheckoutLeadsIcon,
    badge: 0
  },
  { 
    label: 'Customers', 
    href: '/admin/customers', 
    icon: CustomersIcon 
  },
  { 
    label: 'Messages', 
    href: '/admin/messages', 
    icon: MessagesIcon,
    badge: 0
  },
  { 
    label: 'Careers', 
    href: '/admin/careers', 
    icon: JobsIcon,
    children: [
      { label: 'Applications', href: '/admin/careers/applications', icon: () => <></> },
      { label: 'Vacancies', href: '/admin/careers/vacancies', icon: () => <></> },
    ]
  },
  { 
    label: 'Inventory', 
    href: '/admin/inventory', 
    icon: StockIcon,
    badge: 0
  },
  { 
    label: 'Coupons', 
    href: '/admin/coupons', 
    icon: CouponsIcon
  },
  { 
    label: 'Reviews', 
    href: '/admin/reviews', 
    icon: ReviewsIcon
  },
  { 
    label: 'Retailers', 
    href: '/admin/retailers', 
    icon: RetailerIcon 
  },
  { 
    label: 'Staff Management', 
    href: '/admin/staff', 
    icon: StaffIcon 
  },
  { 
    label: 'Approvals', 
    href: '/admin/approvals', 
    icon: ApprovalsIcon
  },
  { label: 'Settings', href: '/admin/settings', icon: SettingsIcon },
];


// ── Sidebar Component ──────────────────────────────────────────────────────
interface SidebarProps {
  adminName?: string;
  adminRole?: 'admin' | 'staff';
  permissions?: string[];
  stats?: {
    pendingOrders?: number;
    newMessages?: number;
    lowStockItems?: number;
    jobApplications?: number;
    pendingApprovals?: number;
    uncompletedLeads?: number;
  };
  isCollapsed?: boolean;
  setIsCollapsed?: (collapsed: boolean) => void;
  isMobileDrawerOpen?: boolean;
  setIsMobileDrawerOpen?: (open: boolean) => void;
}

export default function Sidebar({ 
  adminName = 'Admin', 
  adminRole = 'admin', 
  permissions = [], 
  stats = {},
  isCollapsed = false,
  setIsCollapsed,
  isMobileDrawerOpen = false,
  setIsMobileDrawerOpen
}: SidebarProps): React.JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(() => {
    const matchedParent = NAV_ITEMS.find(
      item => item.children && (pathname === item.href || pathname?.startsWith(item.href + '/'))
    );
    return matchedParent ? matchedParent.label : null;
  });
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  useEffect(() => {
    const matchedParent = NAV_ITEMS.find(
      item => item.children && (pathname === item.href || pathname?.startsWith(item.href + '/'))
    );
    if (matchedParent) {
      setOpenSubmenu(matchedParent.label);
    }
  }, [pathname]);
  
  // Local state fallback if not managed by parent
  const [localCollapsed, setLocalCollapsed] = useState(false);
  const collapsed = setIsCollapsed ? isCollapsed : localCollapsed;
  const setCollapsed = setIsCollapsed || setLocalCollapsed;

  const handleLogout = async () => {
    try {
      clearAdminMeCache();
      await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
      toast.success('Logged out successfully');
      router.push(adminRole === 'staff' ? '/staff/login' : '/admin/login');
      router.refresh();
    } catch {
      toast.error('Logout failed');
    }
  };

  const toggleSubmenu = (label: string) => {
    setOpenSubmenu(openSubmenu === label ? null : label);
  };

  const isActive = (href: string) => pathname === href || pathname?.startsWith(href + '/');

  // Permission filtering logic
  const hasAccess = (itemLabel: string): boolean => {
    if (adminRole === 'admin') return true;
    const userPermissions = permissions || [];
    
    switch (itemLabel) {
      case 'Dashboard':
        return userPermissions.includes('dashboard_view');
      case 'Staff Management':
        return false; // Staff never gets access to staff management page
      case 'Approvals':
        return false; // Approvals page is admin-only
      case 'Products':
        return userPermissions.some(p => ['products_read', 'products_create', 'products_update', 'products_delete', 'categories_manage'].includes(p));
      case 'All Products':
        return userPermissions.includes('products_read');
      case 'Add New Watches':
      case 'Add New Accessories':
        return userPermissions.includes('products_create');
      case 'Categories':
        return userPermissions.includes('categories_manage');
      case 'Orders':
        return userPermissions.some(p => ['orders_read', 'orders_manage'].includes(p));
      case 'Checkout Leads':
        return userPermissions.some(p => ['orders_read', 'orders_manage'].includes(p));
      case 'Customers':
        return userPermissions.includes('customers_read');
      case 'Messages':
        return userPermissions.includes('messages_manage');
      case 'Careers':
        return userPermissions.some(p => ['careers_applications', 'careers_vacancies'].includes(p));
      case 'Applications':
        return userPermissions.includes('careers_applications');
      case 'Vacancies':
        return userPermissions.includes('careers_vacancies');
      case 'Inventory':
        return userPermissions.includes('inventory_manage');
      case 'Coupons':
        return userPermissions.some(p => ['coupons_read', 'coupons_manage'].includes(p));
      case 'Reviews':
        return userPermissions.some(p => ['reviews_read', 'reviews_moderate', 'reviews_fake_manage', 'reviews_delete'].includes(p));
      case 'Retailers':
        return userPermissions.includes('retailers_manage');
      case 'Settings':
        return true; // Always visible for self credentials management
      default:
        return false;
    }
  };

  const visibleNavItems = NAV_ITEMS.map(item => {
    if (item.children) {
      const filteredChildren = item.children.filter(child => hasAccess(child.label));
      return { ...item, children: filteredChildren };
    }
    return item;
  }).filter(item => {
    if (item.children && item.children.length === 0) {
      return false; // Hide parent if all children are hidden
    }
    return hasAccess(item.label);
  });

  return (
    <>
      <style>{`
        .sb-link { transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1); border: 1px solid transparent; margin: 0 8px; border-radius: 8px; }
        .sb-link:hover { background: rgba(139, 105, 20, 0.08); border-color: rgba(139, 105, 20, 0.18); color: #1a1209 !important; backdrop-filter: blur(8px); }
        .sb-link-active { 
          background: linear-gradient(90deg, rgba(139, 105, 20, 0.15) 0%, rgba(201, 161, 74, 0.05) 100%) !important; 
          border: 1px solid rgba(139, 105, 20, 0.32) !important;
          border-radius: 8px !important;
          box-shadow: 0 4px 15px rgba(139, 105, 20, 0.08);
          backdrop-filter: blur(8px);
        }
        .sb-scrollbar::-webkit-scrollbar { width: 4px; }
        .sb-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .sb-scrollbar::-webkit-scrollbar-thumb { background: rgba(139,105,20,0.3); border-radius: 2px; }
        .sb-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(139,105,20,0.5); }

        @media (max-width: 1024px) {
          .sb-aside {
            width: 280px !important;
            min-width: 280px !important;
            transform: ${isMobileDrawerOpen ? 'translateX(0)' : 'translateX(-100%)'} !important;
            left: 0 !important;
            transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1) !important;
            box-shadow: ${isMobileDrawerOpen ? '0 0 30px rgba(26,18,9,0.2)' : 'none'} !important;
          }
          .sb-aside-collapsed-btn {
            display: none !important;
          }
          .sb-mobile-close-btn {
            display: block !important;
          }
        }
      `}</style>

      <aside 
        style={{
          width: collapsed ? '72px' : '260px',
          minWidth: collapsed ? '72px' : '260px',
          height: '100vh',
          position: 'fixed',
          left: 0,
          top: 0,
          background: 'rgba(250, 247, 240, 0.88)',
          backdropFilter: 'blur(20px) saturate(180%)',
          WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          borderRight: '1px solid rgba(139, 105, 20, 0.18)',
          boxShadow: '4px 0 25px rgba(26, 18, 9, 0.05)',
          display: 'flex',
          flexDirection: 'column',
          transition: 'width 0.3s cubic-bezier(0.4, 0, 0.2, 1), transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          zIndex: 40,
          fontFamily: "'Jost', sans-serif",
        }}
        className="sb-scrollbar sb-aside"
      >
        {/* Header */}
        <div style={{ 
          padding: collapsed ? '12px 6px' : '20px 24px', 
          borderBottom: '1px solid rgba(139,105,20,0.15)',
          display: 'flex',
          flexDirection: collapsed ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: collapsed ? '8px' : '0',
          minHeight: '72px'
        }}>
          <Link href="/admin/dashboard" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Image 
              src="/yellow.webp" 
              alt="Winsor Logo" 
              width={collapsed ? 40 : 80} 
              height={collapsed ? 40 : 40} 
              style={{ objectFit: 'contain' }} 
              priority 
            />
          </Link>

          <div style={{ display: 'flex', flexDirection: collapsed ? 'column' : 'row', alignItems: 'center', gap: '12px' }}>
            {/* Mobile close button */}
            <button
              onClick={() => {
                if (setIsMobileDrawerOpen) setIsMobileDrawerOpen(false);
              }}
              className="sb-mobile-close-btn"
              style={{
                background: 'transparent',
                border: 'none',
                color: '#8B6914',
                fontSize: '18px',
                cursor: 'pointer',
                padding: '4px 8px',
                display: 'none',
              }}
              aria-label="Close menu"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            {/* Desktop collapse button */}
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="sb-aside-collapsed-btn"
              style={{
                background: 'rgba(139,105,20,0.1)',
                border: '1px solid rgba(139,105,20,0.2)',
                borderRadius: '6px',
                width: '28px',
                height: '28px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: '#8B6914',
                fontSize: '14px',
                transition: 'all 0.2s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(139,105,20,0.2)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(139,105,20,0.1)'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? '›' : '‹'}
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav style={{ 
          flex: 1, 
          overflowY: 'auto', 
          padding: '12px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }} className="sb-scrollbar">
          {visibleNavItems.map((item) => {
            const active = isActive(item.href);
            const hasChildren = item.children?.length;
            const submenuOpen = openSubmenu === item.label;
            const badge = item.label === 'Orders' ? (stats.pendingOrders || 0) :
              item.label === 'Checkout Leads' ? (stats.uncompletedLeads || 0) :
              item.label === 'Messages' ? (stats.newMessages || 0) :
              item.label === 'Careers' ? (stats.jobApplications || 0) :
              item.label === 'Inventory' ? (stats.lowStockItems || 0) :
              item.label === 'Approvals' ? (stats.pendingApprovals || 0) :
              undefined;

            return (
              <div key={item.href}>
                <Link
                  href={hasChildren ? '#' : item.href}
                  onClick={(e) => {
                    if (hasChildren) {
                      e.preventDefault();
                      toggleSubmenu(item.label);
                    }
                  }}
                  className={`sb-link ${active && !hasChildren ? 'sb-link-active' : ''}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: collapsed ? '10px' : '10px 14px',
                    color: active ? '#8B6914' : 'rgba(26, 18, 9, 0.75)',
                    textDecoration: 'none',
                    fontSize: '13px',
                    fontWeight: active ? 600 : 400,
                    letterSpacing: '0.03em',
                    position: 'relative',
                    whiteSpace: collapsed ? 'nowrap' : 'normal',
                    overflow: 'hidden'
                  }}
                  onMouseEnter={(e) => {
                    if (!active) {
                      e.currentTarget.style.background = 'rgba(139, 105, 20, 0.08)';
                      e.currentTarget.style.borderColor = 'rgba(139, 105, 20, 0.18)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!active) {
                      e.currentTarget.style.background = '';
                      e.currentTarget.style.borderColor = 'transparent';
                    }
                  }}
                >
                  <item.icon active={active} />
                  {collapsed && badge !== undefined && badge > 0 && (
                    <span style={{
                      position: 'absolute',
                      top: '3px',
                      right: '3px',
                      background: item.label === 'Approvals' ? '#dc2626' : '#8B6914',
                      color: '#ffffff',
                      fontSize: '9px',
                      fontWeight: 700,
                      padding: '1px 4px',
                      borderRadius: '999px',
                      minWidth: '15px',
                      lineHeight: '13px',
                      textAlign: 'center',
                    }}>
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                  {!collapsed && (
                    <>
                      <span style={{ flex: 1 }}>{item.label}</span>
                      {badge !== undefined && badge > 0 && (
                        <span style={{
                          background: item.label === 'Approvals' ? '#dc2626' : '#8B6914',
                          color: '#ffffff',
                          fontSize: '10px',
                          fontWeight: 600,
                          padding: '2px 7px',
                          borderRadius: '10px',
                          minWidth: '20px',
                          textAlign: 'center'
                        }}>
                          {badge > 99 ? '99+' : badge}
                        </span>
                      )}
                      {hasChildren && <ChevronIcon open={submenuOpen} />}
                    </>
                  )}
                </Link>
 
                {/* Submenu */}
                {!collapsed && hasChildren && submenuOpen && (
                  <div style={{ 
                    marginLeft: '34px', 
                    marginTop: '4px', 
                    display: 'flex', 
                    flexDirection: 'column', 
                    gap: '2px',
                    borderLeft: '1px dashed rgba(139,105,20,0.25)',
                    paddingLeft: '12px'
                  }}>
                    {item.children?.map((child) => {
                      const childActive = pathname === child.href;
                      return (
                        <Link
                          key={child.href}
                          href={child.href}
                          className={`sb-link ${childActive ? 'sb-link-active' : ''}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 12px',
                            color: childActive ? '#8B6914' : 'rgba(26, 18, 9, 0.65)',
                            textDecoration: 'none',
                            fontSize: '11px',
                            fontWeight: childActive ? 600 : 400,
                            letterSpacing: '0.05em',
                            borderRadius: '4px',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: childActive ? '#8B6914' : 'rgba(139,105,20,0.4)' }} />
                          {child.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
 
        {/* Footer / Profile Card */}
        <div style={{ 
          padding: '16px 20px', 
          borderTop: '1px solid rgba(139,105,20,0.15)',
          background: 'rgba(250, 247, 240, 0.9)',
          position: 'relative'
        }}>
          {/* Popover Menu */}
          {profileMenuOpen && (
            <div style={{
              position: 'absolute',
              bottom: '80px',
              left: collapsed ? '12px' : '20px',
              right: collapsed ? 'auto' : '20px',
              width: collapsed ? '180px' : 'auto',
              background: '#ffffff',
              border: '1px solid rgba(139, 105, 20, 0.25)',
              borderRadius: '8px',
              boxShadow: '0 10px 25px rgba(26,18,9,0.12)',
              padding: '6px',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              zIndex: 50,
            }}>
              <Link
                href="/admin/settings"
                onClick={() => setProfileMenuOpen(false)}
                style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  color: '#1a1209',
                  fontSize: '12px',
                  textDecoration: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  transition: 'background 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(139,105,20,0.06)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <SettingsIcon active={false} />
                <span>Account Settings</span>
              </Link>
              <button
                onClick={() => {
                  setProfileMenuOpen(false);
                  handleLogout();
                }}
                style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  color: '#dc3232',
                  background: 'transparent',
                  border: 'none',
                  fontSize: '12px',
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  width: '100%',
                  transition: 'background 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(220,50,50,0.08)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <LogoutIcon />
                <span>Logout</span>
              </button>
            </div>
          )}

          {/* Clickable Profile Card */}
          <div 
            onClick={() => setProfileMenuOpen(!profileMenuOpen)}
            style={{ 
              display: 'flex',
              alignItems: 'center',
              justifyContent: collapsed ? 'center' : 'space-between',
              gap: '12px',
              cursor: 'pointer',
              padding: '6px',
              borderRadius: '8px',
              transition: 'background 0.2s',
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(139, 105, 20, 0.06)'}
            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
          >
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #8B6914, #c9a14a)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              fontWeight: 600,
              fontSize: '13px',
              fontFamily: "'Jost', sans-serif",
              border: '1px solid rgba(139, 105, 20, 0.4)',
              flexShrink: 0
            }}>
              {adminName?.charAt(0).toUpperCase()}
            </div>
            
            {!collapsed && (
              <>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ 
                    color: '#1a1209', 
                    fontSize: '13px', 
                    fontWeight: 600, 
                    margin: 0,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}>
                    {adminName}
                  </p>
                  <p style={{ 
                    color: '#8B6914', 
                    fontSize: '11px', 
                    margin: 0,
                    textTransform: 'capitalize',
                    letterSpacing: '0.02em',
                    fontWeight: 500
                  }}>
                    {adminRole === 'admin' ? 'Super Admin' : 'Staff'}
                  </p>
                </div>

                <div style={{ color: '#8B6914', display: 'flex', alignItems: 'center' }}>
                  <svg 
                    width="12" 
                    height="12" 
                    viewBox="0 0 24 24" 
                    fill="none" 
                    stroke="currentColor" 
                    strokeWidth="2.5" 
                    strokeLinecap="round" 
                    strokeLinejoin="round"
                    style={{ transition: 'transform 0.2s', transform: profileMenuOpen ? 'rotate(180deg)' : 'rotate(0)' }}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
              </>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}