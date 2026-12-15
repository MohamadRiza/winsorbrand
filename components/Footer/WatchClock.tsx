'use client';

import React, { useEffect, useState, useRef } from 'react';
import Image from 'next/image';
import { useCurrency } from '@/app/context/CurrencyContext';

function formatLocationLabel(tz: string, city?: string, countryCode?: string): string {
  if (city && countryCode) {
    const c = countryCode.toUpperCase();
    const ct = city.toUpperCase();
    if (c === 'LK') return 'SRI LANKA';
    if (c === 'GB' || c === 'UK') return `${ct}, UK`;
    if (c === 'US') return `${ct}, USA`;
    if (c === 'AE') return `${ct}, UAE`;
    if (c === 'CA') return `${ct}, CANADA`;
    if (c === 'AU') return `${ct}, AUSTRALIA`;
    if (c === 'CH') return `${ct}, SWITZERLAND`;
    if (c === 'FR') return `${ct}, FRANCE`;
    if (c === 'DE') return `${ct}, GERMANY`;
    if (c === 'IN') return `${ct}, INDIA`;
    if (c === 'JP') return `${ct}, JAPAN`;
    if (c === 'SG') return 'SINGAPORE';
    return `${ct}, ${c}`;
  }

  if (!tz) return 'LOCAL TIME';

  const map: Record<string, string> = {
    'Asia/Colombo': 'SRI LANKA',
    'Asia/Kolkata': 'INDIA',
    'Asia/Dubai': 'DUBAI, UAE',
    'Europe/London': 'LONDON, UK',
    'Europe/Paris': 'PARIS, FRANCE',
    'Europe/Berlin': 'BERLIN, GERMANY',
    'Europe/Zurich': 'ZURICH, SWITZERLAND',
    'Europe/Geneva': 'GENEVA, SWITZERLAND',
    'America/New_York': 'NEW YORK, USA',
    'America/Los_Angeles': 'LOS ANGELES, USA',
    'America/Chicago': 'CHICAGO, USA',
    'America/Denver': 'DENVER, USA',
    'America/Phoenix': 'PHOENIX, USA',
    'America/Detroit': 'DETROIT, USA',
    'America/Indiana/Indianapolis': 'INDIANAPOLIS, USA',
    'America/Toronto': 'TORONTO, CANADA',
    'America/Vancouver': 'VANCOUVER, CANADA',
    'Asia/Singapore': 'SINGAPORE',
    'Asia/Tokyo': 'TOKYO, JAPAN',
    'Australia/Sydney': 'SYDNEY, AUSTRALIA',
    'Australia/Melbourne': 'MELBOURNE, AUSTRALIA',
  };

  if (map[tz]) return map[tz];

  const parts = tz.split('/');
  if (parts.length >= 2) {
    const partCity = parts[parts.length - 1].replace(/_/g, ' ').toUpperCase();
    const region = parts[0].replace(/_/g, ' ').toUpperCase();
    if (region === 'AMERICA') return `${partCity}, USA`;
    return `${partCity}, ${region}`;
  }

  return tz.toUpperCase();
}

// Compute offset in ms between UTC and target timezone
function getTimezoneOffsetMs(timeZone: string): number {
  try {
    const now = new Date();
    const utcDate = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
    const tzDate = new Date(now.toLocaleString('en-US', { timeZone }));
    return tzDate.getTime() - utcDate.getTime();
  } catch {
    return 0;
  }
}

export default function WatchClock({ size }: { size?: number }) {
  const { geoInfo } = useCurrency();
  const [mounted, setMounted] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const offsetMsRef = useRef<number>(0);
  const activeTzRef = useRef<string>('Asia/Colombo');
  const locationNameRef = useRef<string>('LOCAL');

  const hourRef = useRef<HTMLImageElement>(null);
  const minRef = useRef<HTMLImageElement>(null);
  const secRef = useRef<HTMLImageElement>(null);
  const dayRef = useRef<HTMLDivElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);

  // Only animate the footer clock when it is near or inside the viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsVisible(Boolean(entry?.isIntersecting));
      },
      { rootMargin: '200px 0px', threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep target timezone and label in sync with geo detection
  useEffect(() => {
    setMounted(true);

    const targetTz = geoInfo?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Colombo';
    activeTzRef.current = targetTz;
    offsetMsRef.current = getTimezoneOffsetMs(targetTz);
    locationNameRef.current = formatLocationLabel(targetTz, geoInfo?.city, geoInfo?.countryCode);

    // Refresh offset periodically (every minute) to guard against DST edge transitions
    const tzInterval = setInterval(() => {
      offsetMsRef.current = getTimezoneOffsetMs(activeTzRef.current);
    }, 60000);

    return () => clearInterval(tzInterval);
  }, [geoInfo]);

  // Direct-DOM 60fps sweep ONLY while visible (zero React re-renders per frame)
  useEffect(() => {
    if (!isVisible) return;

    let animId: number;
    let lastSecondText = '';
    let lastDayText = '';

    const updateTime = () => {
      const nowUtc = Date.now();
      const targetDate = new Date(nowUtc + offsetMsRef.current);

      const ms = targetDate.getUTCMilliseconds();
      const s = targetDate.getUTCSeconds() + ms / 1000;
      const m = targetDate.getUTCMinutes() + s / 60;
      const h = (targetDate.getUTCHours() % 12) + m / 60;

      if (secRef.current) secRef.current.style.transform = `rotate(${s * 6}deg)`;
      if (minRef.current) minRef.current.style.transform = `rotate(${m * 6}deg)`;
      if (hourRef.current) hourRef.current.style.transform = `rotate(${h * 30}deg)`;

      const dayText = String(targetDate.getUTCDate());
      if (dayRef.current && dayText !== lastDayText) {
        lastDayText = dayText;
        dayRef.current.textContent = dayText;
      }

      const rawHours = targetDate.getUTCHours();
      const hour12 = rawHours % 12 || 12;
      const ampm = rawHours >= 12 ? 'PM' : 'AM';
      const pad = (n: number) => (n < 10 ? '0' + n : String(n));
      const nextCaption = `${pad(hour12)}:${pad(targetDate.getUTCMinutes())}:${pad(targetDate.getUTCSeconds())} ${ampm} • ${locationNameRef.current}`;

      if (captionRef.current && nextCaption !== lastSecondText) {
        lastSecondText = nextCaption;
        captionRef.current.textContent = nextCaption;
      }

      animId = requestAnimationFrame(updateTime);
    };

    animId = requestAnimationFrame(updateTime);
    return () => cancelAnimationFrame(animId);
  }, [isVisible]);

  const customStyle = size ? ({ '--clock-size': `${size}px` } as React.CSSProperties) : undefined;

  return (
    <div
      ref={containerRef}
      className="winsor-watch-clock-widget"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
        pointerEvents: 'none',
        ...customStyle
      }}
      aria-label="Winsor Real-Time Clock"
    >
      {/* ── Watch Case Stage ── */}
      <div
        className="winsor-clock-case"
        style={{
          position: 'relative',
          width: 'var(--clock-size, 180px)',
          height: 'var(--clock-size, 180px)',
          filter: 'drop-shadow(0 10px 24px rgba(26,18,9,0.14)) drop-shadow(0 2px 6px rgba(139,105,20,0.18))',
          transform: 'translateZ(0)',
          willChange: 'transform'
        }}
      >
        {/* Red Sunray Dial Face & Bezel */}
        <Image
          src="/clock/red/watch_dial.png"
          alt="Winsor Precision Dial"
          fill
          sizes="180px"
          loading="lazy"
          style={{
            objectFit: 'contain',
            display: 'block'
          }}
        />

        {/* Date Window Overlay (Authentic 3 o'clock position, reflects visitor's exact local date worldwide) */}
        {mounted && (
          <div
            ref={dayRef}
            style={{
              position: 'absolute',
              left: '72.5%',
              top: '50.33%',
              transform: 'translate(-50%, -50%)',
              width: '5.2%',
              height: '3.6%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: "'Jost', sans-serif",
              fontSize: 'calc(var(--clock-size, 180px) * 0.038)',
              fontWeight: 700,
              color: '#1a1209',
              background: '#ffffff',
              borderRadius: '0px',
              lineHeight: 1,
              letterSpacing: '-0.02em',
              zIndex: 1
            }}
          >
            5
          </div>
        )}

        {/* Gold Arrow Hour Hand */}
        <img
          ref={hourRef}
          src="/clock/red/watch_hour.png"
          alt=""
          loading="lazy"
          decoding="async"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            transform: 'rotate(305deg)',
            transformOrigin: '50% 50%',
            filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.28))',
            willChange: 'transform'
          }}
        />

        {/* Gold Sword Minute Hand */}
        <img
          ref={minRef}
          src="/clock/red/watch_minute.png"
          alt=""
          loading="lazy"
          decoding="async"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            transform: 'rotate(60deg)',
            transformOrigin: '50% 50%',
            filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.32))',
            willChange: 'transform'
          }}
        />

        {/* Needle Second Hand with Cyan Tip */}
        <img
          ref={secRef}
          src="/clock/red/watch_second.png"
          alt=""
          loading="lazy"
          decoding="async"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            transform: 'rotate(210deg)',
            transformOrigin: '50% 50%',
            filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.38))',
            willChange: 'transform'
          }}
        />

        {/* Center Pin Jewel Cap (Metallic Gold) */}
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: '4.2%',
            height: '4.2%',
            borderRadius: '50%',
            background: 'radial-gradient(circle at 35% 35%, #fff1b8 0%, #dfb15b 45%, #8b6914 100%)',
            boxShadow: '0 1px 3px rgba(0,0,0,0.45), inset 0 0.5px 1px rgba(255,255,255,0.8)'
          }}
        />
      </div>

      {/* ── Precision Caption & Live Digital Time with Auto-Detected City ── */}
      <div style={{ marginTop: '10px', textAlign: 'center' }}>
        <div
          style={{
            fontFamily: "'Jost', sans-serif",
            fontSize: '10.5px',
            fontWeight: 600,
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: '#8B6914',
            lineHeight: 1.3
          }}
        >
          Winsor Precision Time
        </div>
        <div
          ref={captionRef}
          style={{
            fontFamily: "'Jost', sans-serif",
            fontSize: '9.5px',
            fontWeight: 400,
            letterSpacing: '0.08em',
            color: 'rgba(20,20,20,0.55)',
            marginTop: '2px',
            fontVariantNumeric: 'lining-nums'
          }}
        >
          LIVE PRECISION
        </div>
      </div>
    </div>
  );
}
