'use client';

import { Suspense, useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import {
  TIKTOK_PIXEL_ID,
  TtqQueue,
  setTikTokClientIdentity,
  trackTikTokCompleteRegistration,
} from '@/lib/tiktokPixel';

const INTERNAL_PORTAL_RE = /^\/(admin|staff)(\/|$)/;

let hasConsumedBootPageView = false;
let lastTrackedUrl = '';

function ensureTikTokPixelLoaded(pixelId: string): boolean {
  if (typeof window === 'undefined' || !pixelId) return false;
  if (typeof window.ttq?.page === 'function' && window.__winsorTikTokPixelBooted) {
    return true;
  }

  // Fallback init if the visitor landed on /admin or /staff first (where <head> skipped init)
  // and later navigated client-side into the public storefront.
  const w = window as unknown as Record<string, any>;
  const t = 'ttq';
  w.TiktokAnalyticsObject = t;
  const ttq: any = (w[t] = w[t] || []);
  ttq.methods = [
    'page',
    'track',
    'identify',
    'instances',
    'debug',
    'on',
    'off',
    'once',
    'ready',
    'alias',
    'group',
    'enableCookie',
    'disableCookie',
    'holdConsent',
    'revokeConsent',
    'grantConsent',
  ];
  ttq.setAndDefer = function (target: any, method: string) {
    target[method] = function (...args: unknown[]) {
      target.push([method, ...args]);
    };
  };
  for (let i = 0; i < ttq.methods.length; i++) {
    ttq.setAndDefer(ttq, ttq.methods[i]);
  }
  ttq.instance = function (id: string) {
    const e = ttq._i[id] || [];
    for (let n = 0; n < ttq.methods.length; n++) {
      ttq.setAndDefer(e, ttq.methods[n]);
    }
    return e as TtqQueue;
  };
  ttq.load = function (e: string, n?: Record<string, unknown>) {
    const r = 'https://analytics.tiktok.com/i18n/pixel/events.js';
    ttq._i = ttq._i || {};
    ttq._i[e] = [];
    ttq._i[e]._u = r;
    ttq._t = ttq._t || {};
    ttq._t[e] = +new Date();
    ttq._o = ttq._o || {};
    ttq._o[e] = n || {};
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src*="analytics.tiktok.com/i18n/pixel/events.js?sdkid=${e}"]`
    );
    if (!existing) {
      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.async = true;
      script.src = `${r}?sdkid=${e}&lib=${t}`;
      const firstScript = document.getElementsByTagName('script')[0];
      if (firstScript?.parentNode) {
        firstScript.parentNode.insertBefore(script, firstScript);
      } else {
        document.head.appendChild(script);
      }
    }
  };

  ttq.load(pixelId);
  window.__winsorTikTokPixelBooted = true;
  return true;
}

function TikTokPixelRouteTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isLoaded, isSignedIn, user } = useUser();
  const isInternalPortal = INTERNAL_PORTAL_RE.test(pathname || '');

  useEffect(() => {
    if (!TIKTOK_PIXEL_ID) return;

    if (isInternalPortal) {
      lastTrackedUrl = '';
      return;
    }

    const query = searchParams?.toString();
    const currentUrl = query ? `${pathname}?${query}` : pathname || '/';

    // Consume initial <head> boot ttq.page() once so PageView is never double-counted (even in Strict Mode).
    if (
      typeof window !== 'undefined' &&
      window.__winsorTikTokPixelBooted &&
      !hasConsumedBootPageView
    ) {
      hasConsumedBootPageView = true;
      lastTrackedUrl = currentUrl;
      return;
    }

    if (lastTrackedUrl === currentUrl) return;
    lastTrackedUrl = currentUrl;

    if (ensureTikTokPixelLoaded(TIKTOK_PIXEL_ID)) {
      window.ttq?.page();
    }
  }, [pathname, searchParams, isInternalPortal]);

  // Persist TikTok click attribution ID (?ttclid=...) in sessionStorage + first-party cookie
  // so server-side Events API calls (checkout, orders, bridge) preserve TikTok ad attribution.
  useEffect(() => {
    if (isInternalPortal || typeof window === 'undefined') return;
    const ttclid = searchParams?.get('ttclid')?.trim();
    if (!ttclid || ttclid.length > 200) return;
    try {
      window.sessionStorage.setItem('winsor_ttclid', ttclid);
      const secure = window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `winsor_ttclid=${encodeURIComponent(ttclid)}; Path=/; Max-Age=${30 * 24 * 60 * 60}; SameSite=Lax${secure}`;
    } catch {
      // Ignore storage/cookie restrictions
    }
  }, [searchParams, isInternalPortal]);

  // Sync signed-in user identity (in-memory only) so server Events API can SHA-256 hash email/externalId
  useEffect(() => {
    if (isInternalPortal || !isLoaded) return;
    if (isSignedIn && user?.id) {
      setTikTokClientIdentity({
        externalId: user.id,
        email: user.primaryEmailAddress?.emailAddress || null,
      });
    } else {
      setTikTokClientIdentity({ externalId: null, email: null });
    }
  }, [isLoaded, isSignedIn, user?.id, user?.primaryEmailAddress?.emailAddress, isInternalPortal]);

  // Track CompleteRegistration once when a newly created Clerk user signs up
  useEffect(() => {
    if (
      !TIKTOK_PIXEL_ID ||
      isInternalPortal ||
      !isLoaded ||
      !isSignedIn ||
      !user?.id ||
      !user.createdAt
    ) {
      return;
    }
    const createdAtMs = new Date(user.createdAt).getTime();
    if (!Number.isFinite(createdAtMs)) return;
    const ageMs = Date.now() - createdAtMs;
    if (ageMs >= 0 && ageMs < 5 * 60 * 1000) {
      if (ensureTikTokPixelLoaded(TIKTOK_PIXEL_ID)) {
        trackTikTokCompleteRegistration(user.id);
      }
    }
  }, [isLoaded, isSignedIn, user?.id, user?.createdAt, isInternalPortal]);

  return null;
}

export default function TikTokPixel() {
  if (!TIKTOK_PIXEL_ID) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <TikTokPixelRouteTracker />
    </Suspense>
  );
}
