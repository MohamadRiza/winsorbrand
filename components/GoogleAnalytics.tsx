'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import { GA_MEASUREMENT_ID, trackGaSignUp } from '@/lib/googleAnalytics';

const INTERNAL_PORTAL_RE = /^\/(admin|staff)(\/|$)/;

function setGaDisableFlag(measurementId: string, disabled: boolean) {
  if (typeof window === 'undefined' || !measurementId) return;
  (window as unknown as Record<string, unknown>)[`ga-disable-${measurementId}`] = disabled;
}

function ensureGoogleAnalyticsLoaded(measurementId: string): boolean {
  if (typeof window === 'undefined' || !measurementId) return false;
  setGaDisableFlag(measurementId, false);

  if (typeof window.gtag === 'function' && window.__winsorGaBooted) {
    return true;
  }

  // Fallback init if the user landed on /admin or /staff first (where <head> skipped init)
  // and later navigated client-side into the public storefront.
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    // GA4 gtag.js expects the native Arguments object pushed into dataLayer
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments);
  }
  const typedGtag = gtag as (...args: unknown[]) => void;
  window.gtag = typedGtag;

  const existingScript = document.querySelector<HTMLScriptElement>(
    `script[src*="googletagmanager.com/gtag/js?id=${measurementId}"]`
  );
  if (!existingScript) {
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`;
    document.head.appendChild(script);
  }

  typedGtag('js', new Date());
  typedGtag('config', measurementId);
  window.__winsorGaBooted = true;
  return true;
}

export default function GoogleAnalytics() {
  const pathname = usePathname();
  const { isLoaded, isSignedIn, user } = useUser();
  const isInternalPortal = INTERNAL_PORTAL_RE.test(pathname || '');

  // Keep GA4 completely disabled on /admin/* and /staff/* (including SPA transitions into them),
  // and lazy-boot gtag.js only if the user landed on /admin or /staff first and later entered the storefront.
  // Regular storefront SPA page views are tracked automatically by GA4 Enhanced Measurement
  // (browser history events) without double-counting.
  useEffect(() => {
    if (!GA_MEASUREMENT_ID) return;

    if (isInternalPortal) {
      setGaDisableFlag(GA_MEASUREMENT_ID, true);
      return;
    }

    ensureGoogleAnalyticsLoaded(GA_MEASUREMENT_ID);
  }, [pathname, isInternalPortal]);

  // Track sign_up once when a newly created Clerk user completes registration
  useEffect(() => {
    if (!GA_MEASUREMENT_ID || isInternalPortal || !isLoaded || !isSignedIn || !user?.id || !user.createdAt) {
      return;
    }
    const createdAtMs = new Date(user.createdAt).getTime();
    if (!Number.isFinite(createdAtMs)) return;
    const ageMs = Date.now() - createdAtMs;
    if (ageMs >= 0 && ageMs < 5 * 60 * 1000) {
      if (ensureGoogleAnalyticsLoaded(GA_MEASUREMENT_ID)) {
        trackGaSignUp(user.id);
      }
    }
  }, [isLoaded, isSignedIn, user?.id, user?.createdAt, isInternalPortal]);

  return null;
}
