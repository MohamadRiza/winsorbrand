// components/Admin/SidebarClientWrapper.tsx
'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { toast } from 'react-hot-toast';
import Sidebar from './Sidebar';
import { getUpcomingOccasions, SpecialOccasion } from '@/lib/occasionHelper';

export default function SidebarClientWrapper() {
  const [adminData, setAdminData] = useState<{ name?: string; role?: 'admin' | 'staff'; permissions?: string[] }>({});
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [stats, setStats] = useState<any>({
    pendingOrders: 0,
    newMessages: 0,
    lowStockItems: 0,
    jobApplications: 0,
    alertNotificationsEnabled: false,
    hasLowStockOrOutOfStock: false,
  });
  const [SidebarComp, setSidebarComp] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const hasLoggedOutRef = useRef(false);
  const hadActiveSessionRef = useRef(false);
  const roleRef = useRef<'admin' | 'staff' | undefined>(undefined);
  const prevPendingOrdersRef = useRef<number | null>(null);

  const getLoginPath = useCallback((roleHint?: 'admin' | 'staff') => {
    const resolvedRole = roleHint || roleRef.current;
    if (resolvedRole === 'staff') return '/staff/login';
    if (resolvedRole === 'admin') return '/admin/login';
    if (typeof document !== 'undefined') {
      const userTypeCookie = document.cookie
        .split('; ')
        .find(row => row.startsWith('winsor_user_type='));
      if (userTypeCookie?.split('=')[1] === 'staff') {
        return '/staff/login';
      }
    }
    return '/admin/login';
  }, []);

  const performAutoLogout = useCallback(async (roleHint?: 'admin' | 'staff', notifyExpired = true) => {
    if (hasLoggedOutRef.current) return;
    hasLoggedOutRef.current = true;
    setIsAuthenticated(false);

    const loginBase = getLoginPath(roleHint);
    const targetUrl =
      pathname && pathname.startsWith('/admin') && pathname !== '/admin/login'
        ? `${loginBase}?redirect=${encodeURIComponent(pathname)}`
        : loginBase;

    try {
      await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore network errors while clearing session cookies
    }

    if (notifyExpired) {
      toast.error('Session expired. Logged out automatically.', { id: 'session-expired-logout' });
    }

    router.replace(targetUrl);
    router.refresh();
  }, [getLoginPath, pathname, router]);

  // Responsive state management
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  // Occasion Reminder Modal state
  const [occasions, setOccasions] = useState<SpecialOccasion[]>([]);
  const [showOccasionModal, setShowOccasionModal] = useState(false);
  
  // Stock Alert state
  const [showInventoryAlert, setShowInventoryAlert] = useState(false);

  // Dynamically import Sidebar
  useEffect(() => {
    import('./Sidebar').then(mod => setSidebarComp(() => mod.default));
  }, []);

  // Manage CSS variables for main layout responsiveness
  useEffect(() => {
    const handleResize = () => {
      const isMob = window.innerWidth <= 1024;
      setIsMobile(isMob);
      document.documentElement.style.setProperty('--sidebar-width', isMob ? '0px' : (isCollapsed ? '72px' : '260px'));
      document.documentElement.style.setProperty('--main-padding', isMob ? '84px 16px 24px' : '24px 32px');
    };
    
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isCollapsed]);

  // Close mobile drawer on route change
  useEffect(() => {
    setIsMobileDrawerOpen(false);
  }, [pathname]);

  const fetchStatsOnly = useCallback(async () => {
    try {
      const statsRes = await fetch('/api/admin/dashboard/stats', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (statsRes.status === 401) {
        await performAutoLogout(roleRef.current, hadActiveSessionRef.current);
        return;
      }
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        if (statsData.success) {
          const nextStats = statsData.data?.stats || statsData.data || statsData;
          const nextPending = typeof nextStats?.pendingOrders === 'number' ? nextStats.pendingOrders : 0;
          if (
            prevPendingOrdersRef.current !== null &&
            nextPending > prevPendingOrdersRef.current
          ) {
            const diff = nextPending - prevPendingOrdersRef.current;
            toast.success(
              diff === 1 ? 'New order received!' : `${diff} new orders received!`,
              { id: 'winsor-new-order-toast' }
            );
            window.dispatchEvent(new CustomEvent('winsor:new-order-detected'));
          }
          prevPendingOrdersRef.current = nextPending;
          setStats(nextStats);
        }
      }
    } catch {
      // Ignore transient network errors during background stats poll
    }
  }, [performAutoLogout]);

  // Fetch admin profile & stats
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [profileRes, statsRes] = await Promise.all([
          fetch('/api/admin/me', { credentials: 'include', cache: 'no-store' }),
          fetch('/api/admin/dashboard/stats', { credentials: 'include', cache: 'no-store' }),
        ]);
        
        // Handle 401 Unauthorized (session expired or logged out)
        if (profileRes.status === 401 || statsRes.status === 401) {
          await performAutoLogout(roleRef.current, hadActiveSessionRef.current);
          return;
        }

        if (profileRes.ok) {
          const profile = await profileRes.json();
          hadActiveSessionRef.current = true;
          roleRef.current = profile.role;
          setAdminData({ 
            name: profile.username, 
            role: profile.role,
            permissions: profile.permissions || []
          });

          if (typeof profile.sessionExpiresAt === 'number') {
            let effectiveExpiry = profile.sessionExpiresAt;
            if (profile.role === 'staff' && profile.isTemporary && profile.expiresAt) {
              const accountExpiryMs = new Date(profile.expiresAt).getTime();
              if (!Number.isNaN(accountExpiryMs)) {
                effectiveExpiry = Math.min(effectiveExpiry, accountExpiryMs);
              }
            }
            setSessionExpiresAt(effectiveExpiry);
          }
        }
        
        if (statsRes.ok) {
          const statsData = await statsRes.json();
          if (statsData.success) {
            const nextStats = statsData.data?.stats || statsData.data || statsData;
            if (typeof nextStats?.pendingOrders === 'number') {
              prevPendingOrdersRef.current = nextStats.pendingOrders;
            }
            setStats(nextStats);
          }
        }
      } catch (err) {
        console.error('Failed to fetch admin data:', err);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    };
    
    fetchData();
    
    // Poll for live order/message stats every 15 seconds while tab is visible
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchStatsOnly();
      }
    }, 15000);

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchStatsOnly();
      }
    };

    const handleCustomStatsRefresh = (evt: Event) => {
      const customEvt = evt as CustomEvent<{ pendingOrders?: number }>;
      if (typeof customEvt.detail?.pendingOrders === 'number') {
        const exactCount = customEvt.detail.pendingOrders;
        prevPendingOrdersRef.current = exactCount;
        setStats((prev: any) => ({ ...prev, pendingOrders: exactCount }));
      } else {
        fetchStatsOnly();
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);
    window.addEventListener('winsor:admin-refresh-stats', handleCustomStatsRefresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      window.removeEventListener('winsor:admin-refresh-stats', handleCustomStatsRefresh);
    };
  }, [performAutoLogout, fetchStatsOnly]);

  // Refresh sidebar badge counts when navigating between admin routes
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      fetchStatsOnly();
    }
  }, [pathname, isLoading, isAuthenticated, fetchStatsOnly]);

  // Exact automatic logout timer when selected session duration elapses
  useEffect(() => {
    if (!sessionExpiresAt) return;

    const checkAndLogoutIfExpired = () => {
      if (Date.now() >= sessionExpiresAt) {
        performAutoLogout(roleRef.current, true);
      }
    };

    const msRemaining = sessionExpiresAt - Date.now();
    if (msRemaining <= 0) {
      performAutoLogout(roleRef.current, true);
      return;
    }

    const timer = setTimeout(() => {
      performAutoLogout(roleRef.current, true);
    }, Math.min(msRemaining, 2147483647));

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAndLogoutIfExpired();
      }
    };

    window.addEventListener('focus', checkAndLogoutIfExpired);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', checkAndLogoutIfExpired);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [sessionExpiresAt, performAutoLogout]);

  // Check for special occasions on mount
  useEffect(() => {
    const list = getUpcomingOccasions();
    if (list.length > 0) {
      const dismissed = sessionStorage.getItem('winsor_admin_occasions_dismissed');
      if (!dismissed) {
        setOccasions(list);
        setShowOccasionModal(true);
      }
    }
  }, []);

  const handleDismissOccasion = () => {
    setShowOccasionModal(false);
    sessionStorage.setItem('winsor_admin_occasions_dismissed', 'true');
  };

  const handleManageOccasions = () => {
    setShowOccasionModal(false);
    sessionStorage.setItem('winsor_admin_occasions_dismissed', 'true');
    router.push('/admin/products/categories');
  };

  // Check for low stock alert on stats load
  useEffect(() => {
    if (isLoading || !isAuthenticated) return;
    
    const isAuthorized = adminData.role === 'admin' || (adminData.permissions && adminData.permissions.includes('inventory_manage'));
    if (isAuthorized && stats.alertNotificationsEnabled && stats.hasLowStockOrOutOfStock) {
      const dismissed = sessionStorage.getItem('winsor_admin_inventory_dismissed');
      if (!dismissed) {
        setShowInventoryAlert(true);
      }
    }
  }, [isLoading, isAuthenticated, adminData, stats]);

  const handleDismissInventory = () => {
    setShowInventoryAlert(false);
    sessionStorage.setItem('winsor_admin_inventory_dismissed', 'true');
  };

  const handleManageInventory = () => {
    setShowInventoryAlert(false);
    sessionStorage.setItem('winsor_admin_inventory_dismissed', 'true');
    router.push('/admin/inventory');
  };

  // Show nothing while loading or if not authenticated
  if (isLoading || !isAuthenticated || !SidebarComp) {
    return null;
  }
  
  const currentOccasion = occasions[0];
  
  return (
    <>
      {/* Mobile Top Navigation Bar */}
      {isMobile && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '60px',
          backgroundColor: 'rgba(14, 11, 8, 0.82)',
          backdropFilter: 'blur(16px) saturate(180%)',
          WebkitBackdropFilter: 'blur(16px) saturate(180%)',
          borderBottom: '1px solid rgba(201, 161, 74, 0.2)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          zIndex: 30,
          boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
        }}>
          {/* Hamburger Menu Toggle Button */}
          <button
            onClick={() => setIsMobileDrawerOpen(true)}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#f3e3b8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '8px',
              borderRadius: '4px',
            }}
            aria-label="Open Menu"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          
          {/* Winsor Title & Logo */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{
              fontFamily: "'Cormorant Garamond', serif",
              fontSize: '18px',
              fontWeight: 600,
              color: '#f3e3b8',
              letterSpacing: '0.08em',
              textTransform: 'uppercase'
            }}>
              WINSOR WATCHES
            </span>
          </div>

          {/* Spacer/Profile indicator */}
          <div style={{
            width: '28px',
            height: '28px',
            borderRadius: '50%',
            background: 'rgba(139, 105, 20, 0.2)',
            border: '1.5px solid #8B6914',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#f3e3b8',
            fontSize: '11px',
            fontWeight: 600,
          }}>
            {adminData.name?.charAt(0).toUpperCase()}
          </div>
        </div>
      )}

      {/* Mobile Drawer Overlay Backdrop */}
      {isMobile && isMobileDrawerOpen && (
        <div 
          onClick={() => setIsMobileDrawerOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(14, 11, 8, 0.45)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            zIndex: 35,
          }}
        />
      )}

      {/* Sidebar Component */}
      <SidebarComp 
        adminName={adminData.name} 
        adminRole={adminData.role} 
        permissions={adminData.permissions}
        stats={stats} 
        isCollapsed={isCollapsed}
        setIsCollapsed={setIsCollapsed}
        isMobileDrawerOpen={isMobileDrawerOpen}
        setIsMobileDrawerOpen={setIsMobileDrawerOpen}
      />

      {/* Occasion Reminder Modal */}
      {showOccasionModal && currentOccasion && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(26, 18, 9, 0.7)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px',
        }}>
          <div style={{
            width: '100%',
            maxWidth: '440px',
            backgroundColor: '#1a1209',
            border: '1px solid rgba(201, 161, 74, 0.4)',
            borderRadius: '16px',
            padding: '32px 24px',
            boxShadow: '0 24px 48px rgba(0, 0, 0, 0.6), inset 0 0 20px rgba(139, 105, 20, 0.1)',
            textAlign: 'center',
            fontFamily: "'Jost', sans-serif",
            animation: 'scaleUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both',
          }}>
            {/* Pulsing Occasion Emoji */}
            <div style={{
              width: '80px',
              height: '80px',
              borderRadius: '50%',
              border: '2px solid #8B6914',
              backgroundColor: 'rgba(139, 105, 20, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '40px',
              margin: '0 auto 20px',
              boxShadow: '0 8px 20px rgba(139, 105, 20, 0.25)',
              userSelect: 'none',
            }}>
              {currentOccasion.emoji}
            </div>

            {/* Content Header */}
            <h2 style={{
              fontFamily: "'Cormorant Garamond', serif",
              fontSize: '24px',
              fontWeight: 600,
              color: '#f3e3b8',
              margin: '0 0 4px',
              letterSpacing: '0.02em',
            }}>
              {currentOccasion.isToday ? 'Celebration Today!' : 'Upcoming Celebration'}
            </h2>
            
            <p style={{
              fontSize: '11px',
              fontWeight: 600,
              letterSpacing: '0.15em',
              textTransform: 'uppercase',
              color: '#8B6914',
              margin: '0 0 20px',
            }}>
              {currentOccasion.label} — {currentOccasion.dateStr}
            </p>

            {/* Advice Text */}
            <p style={{
              fontSize: '13.5px',
              color: 'rgba(243, 227, 184, 0.85)',
              lineHeight: '1.6',
              margin: '0 0 28px',
              padding: '0 10px',
            }}>
              {currentOccasion.isToday 
                ? `Today is ${currentOccasion.label}! Please ensure that your storefront banner displays, product curations, and seasonal promotions are active for our visitors.`
                : `${currentOccasion.label} is coming up in ${currentOccasion.daysRemaining} days! Get ahead of the holiday by matching timepiece catalogs and updating related gift categories.`
              }
            </p>

            {/* Buttons Row */}
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={handleDismissOccasion}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  backgroundColor: 'transparent',
                  border: '1px solid rgba(243, 227, 184, 0.25)',
                  borderRadius: '8px',
                  color: 'rgba(243, 227, 184, 0.8)',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  fontFamily: "'Jost', sans-serif",
                  transition: 'all 0.2s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(243, 227, 184, 0.5)';
                  e.currentTarget.style.color = '#f3e3b8';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(243, 227, 184, 0.25)';
                  e.currentTarget.style.color = 'rgba(243, 227, 184, 0.8)';
                }}
              >
                Dismiss
              </button>
              
              <button
                onClick={handleManageOccasions}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  backgroundColor: '#8B6914',
                  border: 'none',
                  borderRadius: '8px',
                  color: '#1a1209',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: "'Jost', sans-serif",
                  transition: 'background-color 0.2s, transform 0.1s',
                  boxShadow: '0 4px 12px rgba(139, 105, 20, 0.3)',
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#c9a14a'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#8B6914'}
              >
                Configure
              </button>
            </div>
          </div>
          
          <style>{`
            @keyframes scaleUp {
              from { opacity: 0; transform: scale(0.95); }
              to { opacity: 1; transform: scale(1); }
            }
          `}</style>
        </div>
      )}

      {/* Inventory Stock Alert Modal */}
      {showInventoryAlert && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(26, 18, 9, 0.7)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9998,
          padding: '20px',
        }}>
          <div style={{
            width: '100%',
            maxWidth: '440px',
            backgroundColor: '#1a1209',
            border: '1px solid rgba(220, 50, 50, 0.4)',
            borderRadius: '16px',
            padding: '32px 24px',
            boxShadow: '0 24px 48px rgba(0, 0, 0, 0.6), inset 0 0 20px rgba(220, 50, 50, 0.05)',
            textAlign: 'center',
            fontFamily: "'Jost', sans-serif",
            animation: 'scaleUp 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both',
          }}>
            {/* Warning indicator */}
            <div style={{
              width: '80px',
              height: '80px',
              borderRadius: '50%',
              border: '2px solid #dc3232',
              backgroundColor: 'rgba(220, 50, 50, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '40px',
              margin: '0 auto 20px',
              boxShadow: '0 8px 20px rgba(220, 50, 50, 0.25)',
              userSelect: 'none',
            }}>
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#dc3232" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>

            {/* Header */}
            <h2 style={{
              fontFamily: "'Cormorant Garamond', serif",
              fontSize: '24px',
              fontWeight: 600,
              color: '#f3e3b8',
              margin: '0 0 6px',
              letterSpacing: '0.02em',
            }}>
              Refill Stock Required
            </h2>
            
            <p style={{
              fontSize: '11px',
              fontWeight: 600,
              letterSpacing: '0.15em',
              textTransform: 'uppercase',
              color: '#dc3232',
              margin: '0 0 20px',
            }}>
              Low / Out of Stock Alert
            </p>

            {/* Message */}
            <p style={{
              fontSize: '13.5px',
              color: 'rgba(243, 227, 184, 0.85)',
              lineHeight: '1.6',
              margin: '0 0 28px',
              padding: '0 10px',
            }}>
              Some timepiece variants have reached low stock thresholds or are completely out of stock. Please check the inventory catalog and restock them.
            </p>

            {/* Actions */}
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={handleDismissInventory}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  backgroundColor: 'transparent',
                  border: '1px solid rgba(243, 227, 184, 0.25)',
                  borderRadius: '8px',
                  color: 'rgba(243, 227, 184, 0.8)',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                  fontFamily: "'Jost', sans-serif",
                  transition: 'all 0.2s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(243, 227, 184, 0.5)';
                  e.currentTarget.style.color = '#f3e3b8';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(243, 227, 184, 0.25)';
                  e.currentTarget.style.color = 'rgba(243, 227, 184, 0.8)';
                }}
              >
                Ignore for now
              </button>
              
              <button
                onClick={handleManageInventory}
                style={{
                  flex: 1,
                  padding: '12px 16px',
                  backgroundColor: '#dc3232',
                  border: 'none',
                  borderRadius: '8px',
                  color: '#ffffff',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: "'Jost', sans-serif",
                  transition: 'background-color 0.2s, transform 0.1s',
                  boxShadow: '0 4px 12px rgba(220, 50, 50, 0.3)',
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#e54b4b'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#dc3232'}
              >
                Manage Stock
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}