'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  getMsUntilNextNewYearTransition,
  getNewYearCelebrationYear,
  isNewYearCelebrationActive,
} from '@/lib/seasonalEffects';

interface NavbarNewYearLogoProps {
  variant: 'desktop' | 'mobile';
  isWhite: boolean;
  logoSrc: string;
  logoStyle: React.CSSProperties;
  width: number;
  height: number;
  isNavbarVisible?: boolean;
}

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  trailX: number;
  trailY: number;
  twinklePhase: number;
  glint: boolean;
}

interface RocketStreak {
  x: number;
  y: number;
  targetY: number;
  vx: number;
  vy: number;
  color: string;
  burstScale: number;
}

// Dual-contrast luxury horology palettes so fireworks stay crisp on BOTH white & dark navbars
const PALETTE_ON_WHITE = ['#8B6914', '#B5841A', '#D49E2A', '#A17118', '#6D4E09', '#C98A2E'];
const PALETTE_ON_DARK = ['#FFFDF2', '#FFE49E', '#F3C65F', '#E5B44B', '#FFFFFF', '#F8D47C'];

export default function NavbarNewYearLogo({
  variant,
  isWhite,
  logoSrc,
  logoStyle,
  width,
  height,
  isNavbarVisible = true,
}: NavbarNewYearLogoProps) {
  const [celebrationActive, setCelebrationActive] = useState(false);
  const [celebrationYear, setCelebrationYear] = useState<number>(() => getNewYearCelebrationYear());
  const [phase, setPhase] = useState<'logo' | 'greeting'>('logo');
  const [reducedMotion, setReducedMotion] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isWhiteRef = useRef(isWhite);
  const isVisibleRef = useRef(isNavbarVisible);
  const triggerBurstRef = useRef<((style: 'fanfare' | 'ambient' | 'finale') => void) | null>(null);

  useEffect(() => {
    isWhiteRef.current = isWhite;
  }, [isWhite]);

  useEffect(() => {
    isVisibleRef.current = isNavbarVisible;
  }, [isNavbarVisible]);

  // 1. Schedule active window: Dec 31 00:00:00 through Jan 5 23:59:59.999 (+ optional ?previewNewYear=1)
  useEffect(() => {
    let boundaryTimer: ReturnType<typeof setTimeout> | null = null;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onMqChange);

    const evaluateSchedule = () => {
      const now = new Date();
      let previewForced = false;
      try {
        const sp = new URLSearchParams(window.location.search);
        previewForced = sp.get('previewNewYear') === '1';
      } catch {
        previewForced = false;
      }

      const active = previewForced || isNewYearCelebrationActive(now);
      setCelebrationActive(active);
      setCelebrationYear(getNewYearCelebrationYear(now));

      if (!previewForced) {
        const ms = getMsUntilNextNewYearTransition(now);
        boundaryTimer = setTimeout(evaluateSchedule, ms);
      }
    };

    evaluateSchedule();

    return () => {
      if (boundaryTimer) clearTimeout(boundaryTimer);
      mq.removeEventListener?.('change', onMqChange);
    };
  }, []);

  // 2. Refined 3-second cadence morph choreography:
  //    Winsor Logo (3s) -> fireworks burst & smooth morph -> Happy New Year YYYY (3s) -> morph back
  useEffect(() => {
    if (!celebrationActive) {
      setPhase('logo');
      return;
    }

    let timers: Array<ReturnType<typeof setTimeout>> = [];
    let cancelled = false;

    const clearAll = () => {
      timers.forEach((t) => clearTimeout(t));
      timers = [];
    };

    const runCycle = () => {
      if (cancelled) return;
      clearAll();

      const intervalMs = 3000;

      // Launch graceful twin fireworks just before morphing into Happy New Year
      timers.push(
        setTimeout(() => {
          if (!cancelled && !document.hidden) {
            triggerBurstRef.current?.('fanfare');
          }
        }, intervalMs - 450)
      );

      // Smoothly morph Winsor Logo -> Happy New Year YYYY at 3s
      timers.push(
        setTimeout(() => {
          if (!cancelled) setPhase('greeting');
        }, intervalMs)
      );

      // Mid-greeting luxury shimmer burst
      timers.push(
        setTimeout(() => {
          if (!cancelled && !document.hidden) {
            triggerBurstRef.current?.('ambient');
          }
        }, intervalMs + 1350)
      );

      // Finale sparkle right before morphing back to Winsor logo
      timers.push(
        setTimeout(() => {
          if (!cancelled && !document.hidden) {
            triggerBurstRef.current?.('finale');
          }
        }, intervalMs * 2 - 350)
      );

      // Morph back to Winsor Logo at 6s & repeat seamlessly every 3s
      timers.push(
        setTimeout(() => {
          if (!cancelled) {
            setPhase('logo');
            runCycle();
          }
        }, intervalMs * 2)
      );
    };

    runCycle();

    return () => {
      cancelled = true;
      clearAll();
    };
  }, [celebrationActive]);

  // 3. Lightweight GPU-friendly high-DPI fireworks canvas strictly scoped around the logo
  useEffect(() => {
    if (!celebrationActive || reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = variant === 'desktop' ? 248 : 162;
    const ch = variant === 'desktop' ? 68 : 54;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particles: SparkParticle[] = [];
    const rockets: RocketStreak[] = [];
    let rafId: number | null = null;
    let lastTime = performance.now();

    const pickColor = () => {
      const pal = isWhiteRef.current ? PALETTE_ON_DARK : PALETTE_ON_WHITE;
      return pal[Math.floor(Math.random() * pal.length)];
    };

    const spawnBurst = (cx: number, cy: number, scale = 1) => {
      const count = Math.round((variant === 'desktop' ? 18 : 13) * scale);
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.24;
        const speed = (18 + Math.random() * 28) * scale;
        particles.push({
          x: cx,
          y: cy,
          trailX: cx,
          trailY: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 4,
          life: 0,
          maxLife: 0.72 + Math.random() * 0.45,
          size: (1.05 + Math.random() * 1.05) * (variant === 'desktop' ? 1 : 0.88),
          color: pickColor(),
          twinklePhase: Math.random() * Math.PI * 2,
          glint: i % 4 === 0,
        });
      }
      // Subtle center star core flash
      for (let j = 0; j < 4; j++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 5 + Math.random() * 9;
        particles.push({
          x: cx,
          y: cy,
          trailX: cx,
          trailY: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 0.42 + Math.random() * 0.2,
          size: 1.45,
          color: isWhiteRef.current ? '#FFFFFF' : '#8B6914',
          twinklePhase: 0,
          glint: true,
        });
      }
    };

    const launchRocket = (xRatio: number, targetYRatio: number, burstScale = 1) => {
      const x = cw * xRatio;
      const startY = ch - 3;
      const targetY = ch * targetYRatio;
      rockets.push({
        x,
        y: startY,
        targetY,
        vx: (Math.random() - 0.5) * 8,
        vy: -(88 + Math.random() * 26),
        color: pickColor(),
        burstScale,
      });
    };

    const ensureLoop = () => {
      if (rafId !== null) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    triggerBurstRef.current = (style) => {
      if (document.hidden || !isVisibleRef.current || !canvas.offsetParent) return;
      if (style === 'fanfare') {
        launchRocket(0.16, 0.30, 0.92);
        setTimeout(() => {
          if (!document.hidden && isVisibleRef.current) {
            launchRocket(0.84, 0.28, 0.98);
            ensureLoop();
          }
        }, 210);
        setTimeout(() => {
          if (!document.hidden && isVisibleRef.current) {
            spawnBurst(cw * 0.52, ch * 0.24, 0.72);
            ensureLoop();
          }
        }, 420);
      } else if (style === 'ambient') {
        launchRocket(0.82, 0.32, 0.85);
        setTimeout(() => {
          if (!document.hidden && isVisibleRef.current) {
            spawnBurst(cw * 0.18, ch * 0.36, 0.76);
            ensureLoop();
          }
        }, 320);
      } else {
        spawnBurst(cw * 0.24, ch * 0.30, 0.75);
        setTimeout(() => {
          if (!document.hidden && isVisibleRef.current) {
            spawnBurst(cw * 0.78, ch * 0.32, 0.78);
            ensureLoop();
          }
        }, 160);
      }
      ensureLoop();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;

      ctx.clearRect(0, 0, cw, ch);

      if (document.hidden || !isVisibleRef.current) {
        rockets.length = 0;
        particles.length = 0;
        rafId = null;
        return;
      }

      // Update & draw ascending micro-rockets
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        const prevX = r.x;
        const prevY = r.y;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.vy *= 0.965;

        ctx.save();
        ctx.strokeStyle = r.color;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1.25;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(prevX, prevY);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();

        ctx.fillStyle = isWhiteRef.current ? '#FFFFFF' : '#8B6914';
        ctx.beginPath();
        ctx.arc(r.x, r.y, 1.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (r.y <= r.targetY || r.vy > -18) {
          spawnBurst(r.x, r.y, r.burstScale);
          rockets.splice(i, 1);
        }
      }

      // Update & draw luxury stardust sparks
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }

        p.trailX = p.x;
        p.trailY = p.y;
        p.vx *= 0.935;
        p.vy = p.vy * 0.935 + 30 * dt; // subtle realistic gravity droop
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const progress = p.life / p.maxLife;
        const fade = progress < 0.15 ? progress / 0.15 : Math.pow(1 - (progress - 0.15) / 0.85, 1.55);
        const twinkle = 0.76 + 0.24 * Math.sin(p.life * 26 + p.twinklePhase);
        const alpha = Math.max(0, Math.min(1, fade * twinkle));

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.7, p.size * 0.78);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.trailX, p.trailY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - progress * 0.4), 0, Math.PI * 2);
        ctx.fill();

        // Delicate 4-point diamond star glint on select particles
        if (p.glint && progress > 0.12 && progress < 0.72) {
          const arm = p.size * 2.3 * (1 - progress * 0.4);
          ctx.strokeStyle = isWhiteRef.current ? 'rgba(255,253,242,0.88)' : 'rgba(139,105,20,0.72)';
          ctx.lineWidth = 0.65;
          ctx.beginPath();
          ctx.moveTo(p.x - arm, p.y);
          ctx.lineTo(p.x + arm, p.y);
          ctx.moveTo(p.x, p.y - arm);
          ctx.lineTo(p.x, p.y + arm);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (rockets.length > 0 || particles.length > 0) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden && rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
        rockets.length = 0;
        particles.length = 0;
        ctx.clearRect(0, 0, cw, ch);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      triggerBurstRef.current = null;
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [celebrationActive, reducedMotion, variant]);

  // Outside Dec 31 – Jan 5: render the exact untouched Winsor logo with zero extra DOM or overhead
  if (!celebrationActive) {
    return (
      <Image
        src={logoSrc}
        alt={variant === 'desktop' ? 'Winsor Logo' : 'Winsor'}
        width={width}
        height={height}
        style={logoStyle}
        priority
      />
    );
  }

  const isGreeting = phase === 'greeting';
  const isDesktop = variant === 'desktop';

  return (
    <span
      className={`wn-ny-logo-stage wn-ny-${variant}${isWhite ? ' wn-ny-on-dark' : ' wn-ny-on-light'}${isGreeting ? ' wn-ny-show-greeting' : ''}`}
      data-new-year-active="true"
      data-new-year-phase={phase}
      data-new-year-year={celebrationYear}
    >
      <style>{`
        .wn-ny-logo-stage {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          overflow: visible;
          isolation: isolate;
        }

        .wn-ny-canvas {
          position: absolute;
          pointer-events: none;
          z-index: 3;
          will-change: contents;
        }
        .wn-ny-desktop .wn-ny-canvas {
          width: 248px;
          height: 68px;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%);
        }
        .wn-ny-mobile .wn-ny-canvas {
          width: 162px;
          height: 54px;
          left: -10px;
          top: 50%;
          transform: translateY(-50%);
        }

        .wn-ny-brand-layer {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition:
            opacity 0.62s cubic-bezier(0.22, 1, 0.36, 1),
            transform 0.62s cubic-bezier(0.22, 1, 0.36, 1),
            filter 0.62s cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform, opacity, filter;
        }
        .wn-ny-show-greeting .wn-ny-brand-layer {
          opacity: 0;
          transform: translateY(-5px) scale(0.95);
          filter: blur(2.5px);
        }

        .wn-ny-greeting-layer {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          pointer-events: none;
          opacity: 0;
          transform: translateY(6px) scale(0.94);
          filter: blur(2.5px);
          transition:
            opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1),
            transform 0.65s cubic-bezier(0.22, 1, 0.36, 1),
            filter 0.65s cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform, opacity, filter;
          white-space: nowrap;
          z-index: 2;
        }
        .wn-ny-show-greeting .wn-ny-greeting-layer {
          opacity: 1;
          transform: translateY(0) scale(1);
          filter: blur(0);
        }

        @keyframes wn-ny-gold-shimmer {
          0% { background-position: 180% 50%; }
          100% { background-position: -80% 50%; }
        }

        @keyframes wn-ny-star-pulse {
          0%, 100% { opacity: 0.55; transform: scale(0.88) rotate(0deg); }
          50% { opacity: 1; transform: scale(1.16) rotate(45deg); }
        }

        .wn-ny-kicker {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-family: 'Jost', sans-serif;
          font-weight: 600;
          text-transform: uppercase;
          line-height: 1;
        }
        .wn-ny-desktop .wn-ny-kicker {
          font-size: 8.5px;
          letter-spacing: 0.25em;
          margin-bottom: 1px;
        }
        .wn-ny-mobile .wn-ny-kicker {
          font-size: 7px;
          letter-spacing: 0.17em;
          margin-bottom: 1px;
        }

        .wn-ny-on-light .wn-ny-kicker {
          color: #8B6914;
        }
        .wn-ny-on-dark .wn-ny-kicker {
          color: #F6DF9F;
          text-shadow: 0 1px 6px rgba(0, 0, 0, 0.35);
        }

        .wn-ny-star {
          display: inline-block;
          line-height: 1;
          animation: wn-ny-star-pulse 2.2s ease-in-out infinite;
        }

        .wn-ny-year-row {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          line-height: 1;
        }
        .wn-ny-mobile .wn-ny-year-row {
          gap: 5px;
        }

        .wn-ny-rule {
          height: 1px;
          display: inline-block;
          border-radius: 1px;
        }
        .wn-ny-desktop .wn-ny-rule {
          width: 18px;
        }
        .wn-ny-mobile .wn-ny-rule {
          width: 11px;
        }
        .wn-ny-on-light .wn-ny-rule.left {
          background: linear-gradient(90deg, transparent 0%, rgba(139, 105, 20, 0.72) 100%);
        }
        .wn-ny-on-light .wn-ny-rule.right {
          background: linear-gradient(90deg, rgba(139, 105, 20, 0.72) 0%, transparent 100%);
        }
        .wn-ny-on-dark .wn-ny-rule.left {
          background: linear-gradient(90deg, transparent 0%, rgba(255, 232, 166, 0.85) 100%);
        }
        .wn-ny-on-dark .wn-ny-rule.right {
          background: linear-gradient(90deg, rgba(255, 232, 166, 0.85) 0%, transparent 100%);
        }

        .wn-ny-year {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-weight: 700;
          line-height: 1;
          background-size: 240% 100%;
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
          animation: wn-ny-gold-shimmer 3.2s linear infinite;
        }
        .wn-ny-desktop .wn-ny-year {
          font-size: 22px;
          letter-spacing: 0.2em;
          padding-left: 0.2em;
        }
        .wn-ny-mobile .wn-ny-year {
          font-size: 17px;
          letter-spacing: 0.16em;
          padding-left: 0.16em;
        }

        .wn-ny-on-light .wn-ny-year {
          background-image: linear-gradient(
            110deg,
            #6E4F0B 0%,
            #9A731B 32%,
            #DFB15B 50%,
            #8B6914 68%,
            #6E4F0B 100%
          );
        }
        .wn-ny-on-dark .wn-ny-year {
          background-image: linear-gradient(
            110deg,
            #E5BC5B 0%,
            #FFF7DE 46%,
            #FFFFFF 52%,
            #F5D076 66%,
            #E5BC5B 100%
          );
          filter: drop-shadow(0 1px 6px rgba(0, 0, 0, 0.35));
        }

        @media (prefers-reduced-motion: reduce) {
          .wn-ny-star,
          .wn-ny-year {
            animation: none;
          }
          .wn-ny-brand-layer,
          .wn-ny-greeting-layer {
            transition: opacity 0.4s ease;
            transform: none !important;
            filter: none !important;
          }
        }
      `}</style>

      {/* Delicate high-DPI luxury fireworks overlay */}
      {!reducedMotion && <canvas ref={canvasRef} className="wn-ny-canvas" aria-hidden="true" />}

      {/* Layer 1: Iconic Winsor Logo (preserves exact layout box -> 0.000 CLS) */}
      <span className="wn-ny-brand-layer">
        <Image
          src={logoSrc}
          alt={isDesktop ? 'Winsor Logo' : 'Winsor'}
          width={width}
          height={height}
          style={logoStyle}
          priority
        />
      </span>

      {/* Layer 2: Luxury Typographic "Happy New Year YYYY" Morph Lockup */}
      <span className="wn-ny-greeting-layer" aria-hidden={!isGreeting}>
        <span className="wn-ny-kicker">
          <span className="wn-ny-star" aria-hidden="true">✦</span>
          <span>Happy New Year</span>
          <span className="wn-ny-star" aria-hidden="true">✦</span>
        </span>
        <span className="wn-ny-year-row">
          <span className="wn-ny-rule left" aria-hidden="true" />
          <span className="wn-ny-year">{celebrationYear}</span>
          <span className="wn-ny-rule right" aria-hidden="true" />
        </span>
      </span>
    </span>
  );
}
