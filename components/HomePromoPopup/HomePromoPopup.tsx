'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

const STORAGE_KEY = 'winsor_home_promo_diary_v1';
const SHOW_DELAY_MS = 4000;
const AUTO_CLOSE_MS = 8000;
const FADE_OUT_MS = 260;

export default function HomePromoPopup() {
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const autoCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    if (closing) return;
    setClosing(true);
    setVisible(false);

    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }

    try {
      window.sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors in strict privacy modes
    }

    fadeTimerRef.current = setTimeout(() => {
      setMounted(false);
    }, FADE_OUT_MS);
  }, [closing]);

  // Show once per session on the Home Page 4s after initial page load completes
  // so Hero LCP, FCP, and Speed Index finish cleanly without interference.
  useEffect(() => {
    if (pathname !== '/') return;

    try {
      if (window.sessionStorage.getItem(STORAGE_KEY) === '1') {
        return;
      }
    } catch {
      // Proceed if sessionStorage is unavailable
    }

    let cancelled = false;
    let showTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;

    const triggerPopup = () => {
      if (cancelled) return;
      try {
        window.sessionStorage.setItem(STORAGE_KEY, '1');
      } catch {
        // Ignore storage errors
      }
      setMounted(true);
      rafId = requestAnimationFrame(() => {
        if (!cancelled) {
          setVisible(true);
        }
      });
    };

    const scheduleAfterLoad = () => {
      if (cancelled) return;
      showTimer = setTimeout(() => {
        if (cancelled) return;
        // Preload the 59 KB promo WebP right before showing so fade-in is instant with zero blank flash
        const img = new window.Image();
        let revealed = false;
        const reveal = () => {
          if (revealed || cancelled) return;
          revealed = true;
          if (fallbackTimer) {
            clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
          triggerPopup();
        };
        img.onload = reveal;
        img.onerror = reveal;
        img.src = '/promo-free-diary-pen.webp';
        // Safety fallback in case decode takes longer on slow connections
        fallbackTimer = setTimeout(reveal, 600);
      }, SHOW_DELAY_MS);
    };

    if (document.readyState === 'complete') {
      scheduleAfterLoad();
    } else {
      window.addEventListener('load', scheduleAfterLoad, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', scheduleAfterLoad);
      if (showTimer) clearTimeout(showTimer);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [pathname]);

  // Auto-close after 8 seconds once visible
  useEffect(() => {
    if (!mounted || closing) return;

    autoCloseTimerRef.current = setTimeout(() => {
      dismiss();
    }, AUTO_CLOSE_MS);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
        autoCloseTimerRef.current = null;
      }
    };
  }, [mounted, closing, dismiss]);

  // Cleanup fade timer on unmount
  useEffect(() => {
    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (autoCloseTimerRef.current) clearTimeout(autoCloseTimerRef.current);
    };
  }, []);

  if (pathname !== '/' || !mounted) return null;

  const handleShopClick = () => {
    dismiss();
    router.push('/collections');
  };

  return (
    <>
      <style>{`
        @keyframes winsorPromoShrink {
          from { transform: scaleX(1); }
          to   { transform: scaleX(0); }
        }
        .winsor-promo-close:hover {
          background-color: #1c1914 !important;
          border-color: #d4af37 !important;
          transform: scale(1.07);
        }
        .winsor-promo-close:focus-visible {
          outline: 2px solid #d4af37;
          outline-offset: 2px;
        }
      `}</style>

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Winsor Special Offer — Free Diary & Pen with Every Purchase"
        onClick={dismiss}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9990,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
          backgroundColor: 'rgba(10, 10, 10, 0.62)',
          backdropFilter: 'blur(4px)',
          WebkitBackdropFilter: 'blur(4px)',
          opacity: visible ? 1 : 0,
          transition: `opacity ${FADE_OUT_MS}ms ease`,
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'relative',
            width: 'min(92vw, 680px)',
            maxHeight: '90vh',
            borderRadius: '14px',
            overflow: 'hidden',
            backgroundColor: '#12100e',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(212, 175, 55, 0.35)',
            transform: visible ? 'scale(1) translateY(0)' : 'scale(0.95) translateY(10px)',
            transition: `transform ${FADE_OUT_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          }}
        >
          {/* Clickable Promo Banner -> Collections */}
          <button
            type="button"
            onClick={handleShopClick}
            aria-label="Shop Now — Free Diary & Pen with Every Purchase from Our Website"
            style={{
              display: 'block',
              width: '100%',
              padding: 0,
              margin: 0,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              lineHeight: 0,
            }}
          >
            <img
              src="/promo-free-diary-pen.webp"
              alt="Winsor — Free Diary & Pen with Every Purchase from Our Website. Shop Now."
              width={960}
              height={639}
              decoding="async"
              loading="eager"
              style={{
                display: 'block',
                width: '100%',
                height: 'auto',
                aspectRatio: '960 / 639',
                objectFit: 'cover',
              }}
            />
          </button>

          {/* Interactive Close Button aligned cleanly over top-right corner */}
          <button
            type="button"
            className="winsor-promo-close"
            onClick={dismiss}
            aria-label="Close offer popup"
            title="Close"
            style={{
              position: 'absolute',
              top: '2.9%',
              right: '2.0%',
              width: 'clamp(30px, 5vw, 38px)',
              height: 'clamp(30px, 5vw, 38px)',
              borderRadius: '9999px',
              backgroundColor: '#0A0A0A',
              color: '#FFFFFF',
              border: '1.5px solid rgba(255, 255, 255, 0.28)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
              zIndex: 2,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.45)',
              transition: 'transform 160ms ease, background-color 160ms ease, border-color 160ms ease',
            }}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          {/* Subtle 8-second auto-close gold progress bar */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '3px',
              backgroundColor: 'rgba(255, 255, 255, 0.14)',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: '100%',
                height: '100%',
                background: 'linear-gradient(90deg, #B88A2E 0%, #F1D37E 55%, #C99B3B 100%)',
                transformOrigin: 'left center',
                animation: `winsorPromoShrink ${AUTO_CLOSE_MS}ms linear forwards`,
              }}
            />
          </div>
        </div>
      </div>
    </>
  );
}
