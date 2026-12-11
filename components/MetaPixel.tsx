'use client';

import { Suspense, useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import { trackCompleteRegistration } from '@/lib/metaPixel';

const META_PIXEL_ID = (process.env.NEXT_PUBLIC_META_PIXEL_ID || '1891893468826684').replace(/[^0-9]/g, '');
const INTERNAL_PORTAL_RE = /^\/(admin|staff)(\/|$)/;

let hasConsumedBootPageView = false;
let lastTrackedUrl = '';

interface FbqFunction {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  push?: FbqFunction;
  loaded?: boolean;
  version?: string;
  queue?: unknown[][];
}

declare global {
  interface Window {
    fbq?: FbqFunction;
    _fbq?: FbqFunction;
    __winsorMetaPixelBooted?: boolean;
  }
}

function ensureMetaPixelLoaded(pixelId: string): boolean {
  if (typeof window === 'undefined' || !pixelId) return false;
  if (typeof window.fbq === 'function') return true;

  // Fallback init if the user landed on /admin or /staff first (where <head> skipped init)
  // and later navigated client-side into the public storefront.
  const n: FbqFunction = function (...args: unknown[]) {
    if (n.callMethod) {
      n.callMethod(...args);
    } else if (n.queue) {
      n.queue.push(args);
    }
  };
  if (!window._fbq) window._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = '2.0';
  n.queue = [];
  window.fbq = n;

  const t = document.createElement('script');
  t.async = true;
  t.src = 'https://connect.facebook.net/en_US/fbevents.js';
  const s = document.getElementsByTagName('script')[0];
  if (s?.parentNode) {
    s.parentNode.insertBefore(t, s);
  } else {
    document.head.appendChild(t);
  }

  n('init', pixelId);
  return true;
}

function MetaPixelRouteTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { isLoaded, isSignedIn, user } = useUser();
  const isInternalPortal = INTERNAL_PORTAL_RE.test(pathname || '');

  useEffect(() => {
    if (!META_PIXEL_ID) return;

    if (isInternalPortal) {
      lastTrackedUrl = '';
      return;
    }

    const query = searchParams?.toString();
    const currentUrl = query ? `${pathname}?${query}` : pathname || '/';

    // On initial storefront load, the <head> base script already called fbq('init') and fbq('track', 'PageView').
    // Consume that initial boot once so PageView is never double-counted (even under React Strict Mode).
    if (
      typeof window !== 'undefined' &&
      window.__winsorMetaPixelBooted &&
      !hasConsumedBootPageView
    ) {
      hasConsumedBootPageView = true;
      lastTrackedUrl = currentUrl;
      return;
    }

    if (lastTrackedUrl === currentUrl) return;
    lastTrackedUrl = currentUrl;

    if (ensureMetaPixelLoaded(META_PIXEL_ID)) {
      window.fbq?.('track', 'PageView');
    }
  }, [pathname, searchParams, isInternalPortal]);

  // Track CompleteRegistration once when a newly created Clerk user completes sign-up
  useEffect(() => {
    if (!META_PIXEL_ID || isInternalPortal || !isLoaded || !isSignedIn || !user?.id || !user.createdAt) {
      return;
    }
    const createdAtMs = new Date(user.createdAt).getTime();
    if (!Number.isFinite(createdAtMs)) return;
    const ageMs = Date.now() - createdAtMs;
    if (ageMs >= 0 && ageMs < 5 * 60 * 1000) {
      if (ensureMetaPixelLoaded(META_PIXEL_ID)) {
        trackCompleteRegistration(user.id);
      }
    }
  }, [isLoaded, isSignedIn, user?.id, user?.createdAt, isInternalPortal]);

  return null;
}

export default function MetaPixel() {
  const pathname = usePathname();
  const isInternalPortal = INTERNAL_PORTAL_RE.test(pathname || '');

  if (!META_PIXEL_ID) {
    return null;
  }

  return (
    <>
      {!isInternalPortal && (
        <noscript>
          <img
            height="1"
            width="1"
            style={{ display: 'none' }}
            src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
            alt=""
          />
        </noscript>
      )}
      <Suspense fallback={null}>
        <MetaPixelRouteTracker />
      </Suspense>
    </>
  );
}
