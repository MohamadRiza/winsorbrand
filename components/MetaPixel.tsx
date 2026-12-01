'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Script from 'next/script';

const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || '1167445189548187';

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
  }
}

function MetaPixelRouteTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const hasTrackedInitialRef = useRef(false);
  const lastUrlRef = useRef<string>('');

  const isInternalPortal =
    pathname?.startsWith('/admin') || pathname?.startsWith('/staff');

  useEffect(() => {
    if (isInternalPortal) return;

    const query = searchParams?.toString();
    const currentUrl = query ? `${pathname}?${query}` : pathname || '/';

    // Initial PageView is fired by the inline bootstrap script below (prevents duplicate PageView)
    if (!hasTrackedInitialRef.current) {
      hasTrackedInitialRef.current = true;
      lastUrlRef.current = currentUrl;
      return;
    }

    if (lastUrlRef.current === currentUrl) return;
    lastUrlRef.current = currentUrl;

    if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
      window.fbq('track', 'PageView');
    }
  }, [pathname, searchParams, isInternalPortal]);

  return null;
}

export default function MetaPixel() {
  const pathname = usePathname();
  const isInternalPortal =
    pathname?.startsWith('/admin') || pathname?.startsWith('/staff');

  if (isInternalPortal || !META_PIXEL_ID) {
    return null;
  }

  return (
    <>
      <Script
        id="meta-pixel"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${META_PIXEL_ID}');
            fbq('track', 'PageView');
          `,
        }}
      />
      <noscript>
        <img
          height="1"
          width="1"
          style={{ display: 'none' }}
          src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
      <Suspense fallback={null}>
        <MetaPixelRouteTracker />
      </Suspense>
    </>
  );
}
