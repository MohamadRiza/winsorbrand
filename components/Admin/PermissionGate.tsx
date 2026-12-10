'use client';

import { ReactNode, useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import WinsorLoader from '@/components/WinsorLoader';
import {
  clearAdminMeCache,
  fetchAdminMeCached,
  getCachedAdminMeSync,
} from '@/lib/adminSessionClient';

interface PermissionGateProps {
  children: ReactNode;
  allowedRoles?: ('admin' | 'staff')[];
  permission?: string;
  permissions?: string[];
  mode?: 'all' | 'any';
}

interface ProfileData {
  username: string;
  role: 'admin' | 'staff';
  permissions: string[];
  isTemporary?: boolean;
  expiresAt?: string | null;
}

function evaluatePermissionAccess(
  data: ProfileData,
  allowedRoles?: ('admin' | 'staff')[],
  permission?: string,
  permissions?: string[],
  mode: 'all' | 'any' = 'all'
): { authorized: boolean; expired: boolean } {
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(data.role)) {
    return { authorized: false, expired: false };
  }

  if (data.role === 'admin') {
    return { authorized: true, expired: false };
  }

  if (data.role === 'staff') {
    if (data.isTemporary && data.expiresAt && new Date(data.expiresAt) < new Date()) {
      return { authorized: false, expired: true };
    }
    let isPermitted = true;
    if (permission) {
      isPermitted = data.permissions.includes(permission);
    }
    if (permissions && permissions.length > 0) {
      isPermitted =
        mode === 'any'
          ? permissions.some((p: string) => data.permissions.includes(p))
          : permissions.every((p: string) => data.permissions.includes(p));
    }
    return { authorized: isPermitted, expired: false };
  }

  return { authorized: false, expired: false };
}

export default function PermissionGate({
  children,
  allowedRoles,
  permission,
  permissions,
  mode = 'all',
}: PermissionGateProps) {
  const initialCached = getCachedAdminMeSync();
  const initialEval =
    initialCached?.status === 200 && initialCached.data?.success
      ? evaluatePermissionAccess(
          initialCached.data as ProfileData,
          allowedRoles,
          permission,
          permissions,
          mode
        )
      : null;

  const [loading, setLoading] = useState(!initialEval);
  const [authorized, setAuthorized] = useState(initialEval ? initialEval.authorized : false);
  const [expired, setExpired] = useState(initialEval ? initialEval.expired : false);
  const [profile, setProfile] = useState<ProfileData | null>(
    initialEval && initialCached?.data ? (initialCached.data as ProfileData) : null
  );

  const router = useRouter();
  const pathname = usePathname();

  // Stabilize inline array props (`permissions={['a','b']}`, `allowedRoles={['admin']}`)
  // so re-renders on pages like /admin/orders never re-trigger `/api/admin/me`!
  const permissionsKey = permissions ? permissions.join('|') : '';
  const rolesKey = allowedRoles ? allowedRoles.join('|') : '';

  useEffect(() => {
    let cancelled = false;
    const roleList = rolesKey ? (rolesKey.split('|') as ('admin' | 'staff')[]) : undefined;
    const permList = permissionsKey ? permissionsKey.split('|') : undefined;

    const checkAuth = async () => {
      try {
        const result = await fetchAdminMeCached();
        if (cancelled) return;

        if (result.status === 401) {
          clearAdminMeCache();
          const cookies = typeof document !== 'undefined' ? document.cookie.split('; ') : [];
          const userTypeCookie = cookies.find(row => row.startsWith('winsor_user_type='));
          const userType = userTypeCookie ? userTypeCookie.split('=')[1] : null;
          const loginPath = userType === 'staff' ? '/staff/login' : '/admin/login';

          router.push(`${loginPath}?redirect=${encodeURIComponent(pathname)}`);
          return;
        }

        const data = result.data;

        if (result.status === 403 && data?.expired) {
          setExpired(true);
          setLoading(false);
          return;
        }

        if (result.status !== 200 || !data?.success) {
          clearAdminMeCache();
          const cookies = typeof document !== 'undefined' ? document.cookie.split('; ') : [];
          const userTypeCookie = cookies.find(row => row.startsWith('winsor_user_type='));
          const userType = userTypeCookie ? userTypeCookie.split('=')[1] : null;
          const loginPath = userType === 'staff' ? '/staff/login' : '/admin/login';

          router.push(`${loginPath}?redirect=${encodeURIComponent(pathname)}`);
          return;
        }

        setProfile(data as ProfileData);
        const evalRes = evaluatePermissionAccess(
          data as ProfileData,
          roleList,
          permission,
          permList,
          mode
        );
        setExpired(evalRes.expired);
        setAuthorized(evalRes.authorized);
      } catch (err) {
        if (!cancelled) {
          console.error('Permission Gate auth check failed:', err);
          router.push('/admin/login');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    checkAuth();
    return () => {
      cancelled = true;
    };
  }, [permission, permissionsKey, rolesKey, mode, pathname, router]);

  // 1. Loading State (Signature Winsor Butterfly Crest Loader)
  if (loading) {
    return <WinsorLoader fullScreen size="lg" label="Verifying Credentials…" />;
  }

  // 2. Account Expired State (Temporary Staff expiration)
  if (expired) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '80vh',
          padding: '24px',
          fontFamily: "'Jost', sans-serif"
        }}
      >
        <div style={{
          width: '100%',
          maxWidth: '460px',
          background: '#fff',
          border: '1px solid rgba(220,50,50,0.3)',
          borderRadius: '16px',
          padding: '40px 32px',
          textAlign: 'center',
          boxShadow: '0 12px 30px rgba(220,50,50,0.08)'
        }}>
          <div style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'rgba(220,50,50,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#dc3232',
            margin: '0 auto 20px',
            fontSize: '32px'
          }}>
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#dc3232" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
          <h2 style={{
            fontFamily: "'Cormorant Garamond', serif",
            fontSize: '26px',
            fontWeight: 600,
            color: '#1a1209',
            margin: '0 0 12px'
          }}>
            Staff Account Expired
          </h2>
          <p style={{
            fontSize: '14px',
            color: 'rgba(26,18,9,0.6)',
            lineHeight: '1.6',
            margin: '0 0 28px'
          }}>
            Your temporary staff account credentials have expired. Access to the administration portal is blocked until an administrator updates your access parameters.
          </p>
          <button
            onClick={() => router.push('/staff/login')}
            style={{
              padding: '12px 28px',
              backgroundColor: '#1a1209',
              border: 'none',
              borderRadius: '8px',
              color: '#faf7f0',
              fontSize: '12px',
              fontWeight: 600,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#3a2815'}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#1a1209'}
          >
            Go to Staff Login
          </button>
        </div>
      </div>
    );
  }

  // 3. Unauthorized State (Premium Access Denied UI)
  if (!authorized) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '80vh',
          padding: '24px',
          fontFamily: "'Jost', sans-serif"
        }}
      >
        <div style={{
          width: '100%',
          maxWidth: '460px',
          background: '#fff',
          border: '1px solid rgba(201,161,74,0.3)',
          borderRadius: '16px',
          padding: '40px 32px',
          textAlign: 'center',
          boxShadow: '0 12px 30px rgba(139,105,20,0.06)'
        }}>
          {/* Glowing Lock Icon */}
          <div style={{
            width: '64px',
            height: '64px',
            borderRadius: '50%',
            background: 'rgba(139,105,20,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#8B6914',
            margin: '0 auto 20px',
          }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <h2 style={{
            fontFamily: "'Cormorant Garamond', serif",
            fontSize: '26px',
            fontWeight: 600,
            color: '#1a1209',
            margin: '0 0 12px'
          }}>
            Access Denied
          </h2>
          <p style={{
            fontSize: '14px',
            color: 'rgba(26,18,9,0.6)',
            lineHeight: '1.6',
            margin: '0 0 28px'
          }}>
            Your account does not possess the permissions required to access this resource. Please contact your administrator if you require access to this section.
          </p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <button
              onClick={() => router.back()}
              style={{
                padding: '12px 24px',
                backgroundColor: 'transparent',
                border: '1px solid rgba(26,18,9,0.15)',
                borderRadius: '8px',
                color: 'rgba(26,18,9,0.7)',
                fontSize: '12px',
                fontWeight: 500,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                transition: 'all 0.2s'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'rgba(26,18,9,0.4)';
                e.currentTarget.style.color = '#1a1209';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'rgba(26,18,9,0.15)';
                e.currentTarget.style.color = 'rgba(26,18,9,0.7)';
              }}
            >
              Go Back
            </button>
            <button
              onClick={() => router.push(profile?.role === 'staff' ? '/admin/settings' : '/admin/dashboard')}
              style={{
                padding: '12px 24px',
                backgroundColor: '#1a1209',
                border: 'none',
                borderRadius: '8px',
                color: '#faf7f0',
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                transition: 'all 0.2s'
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#3a2815'}
              onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#1a1209'}
            >
              {profile?.role === 'staff' ? 'Settings' : 'Dashboard'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Authorized State (Render Page Content)
  return <>{children}</>;
}
