'use client';

import { useEffect, useRef, useState } from 'react';
import {
  getMsUntilNextSnowfallTransition,
  isDecemberSnowfallActive,
} from '@/lib/seasonalEffects';

type FlakeKind = 'bokeh' | 'frost' | 'crystal';

interface Snowflake {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  driftX: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  rotation: number;
  rotationSpeed: number;
  baseOpacity: number;
  twinkleFreq: number;
  twinklePhase: number;
  kind: FlakeKind;
  spriteIdx: number;
  depth: number; // 0.35 (far) .. 1.0 (near)
}

interface SpriteSet {
  bokeh: HTMLCanvasElement[];
  frost: HTMLCanvasElement[];
  crystal: HTMLCanvasElement[];
}

/**
 * Pre-render crisp offscreen snowflake sprites so every frame is pure GPU-accelerated
 * `drawImage` compositing at 60fps — and every flake remains luminous & legible on BOTH
 * white/marble sections and deep obsidian/black luxury sections of the storefront.
 */
function buildSnowSprites(dpr: number): SpriteSet {
  const scale = Math.min(Math.max(dpr, 1), 2);

  // 1. Soft snow-flurry bokeh (smooth monotonic fade — luminous on dark, delicate frost on white, no ring artifact)
  const bokeh = [
    {
      core: 'rgba(255, 255, 255, 0.98)',
      inner: 'rgba(232, 241, 252, 0.82)',
      mid: 'rgba(186, 206, 232, 0.42)',
      edge: 'rgba(186, 206, 232, 0)',
    },
    {
      core: 'rgba(252, 254, 255, 0.95)',
      inner: 'rgba(224, 235, 248, 0.76)',
      mid: 'rgba(176, 198, 226, 0.36)',
      edge: 'rgba(176, 198, 226, 0)',
    },
  ].map((palette) => {
    const size = 28;
    const canvas = document.createElement('canvas');
    canvas.width = size * scale;
    canvas.height = size * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(scale, scale);
      const half = size / 2;

      const outer = ctx.createRadialGradient(half, half, 0, half, half, half);
      outer.addColorStop(0, palette.core);
      outer.addColorStop(0.32, palette.inner);
      outer.addColorStop(0.66, palette.mid);
      outer.addColorStop(1, palette.edge);

      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(half, half, half, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas;
  });

  // 2. Midground delicate 6-ray frost star (soft crystalline glint)
  const frost = [0, 1].map((variant) => {
    const size = 40;
    const canvas = document.createElement('canvas');
    canvas.width = size * scale;
    canvas.height = size * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(scale, scale);
      const half = size / 2;
      const arm = half * 0.62;

      // Soft ambient aura
      const glow = ctx.createRadialGradient(half, half, 0, half, half, half);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
      glow.addColorStop(0.45, 'rgba(182, 206, 234, 0.34)');
      glow.addColorStop(0.78, 'rgba(122, 152, 190, 0.16)');
      glow.addColorStop(1, 'rgba(122, 152, 190, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(half, half, half, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(half, half);

      // Subtle dark-ice under-stroke for dual light/dark contrast
      for (const pass of [
        { stroke: 'rgba(104, 134, 174, 0.48)', width: 2.3 },
        { stroke: variant === 0 ? 'rgba(255, 255, 255, 0.96)' : 'rgba(246, 250, 255, 0.96)', width: 1.25 },
      ]) {
        ctx.strokeStyle = pass.stroke;
        ctx.lineWidth = pass.width;
        ctx.lineCap = 'round';

        for (let i = 0; i < 6; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 3);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -arm);
          // Delicate V-barb near tip
          ctx.moveTo(0, -arm * 0.56);
          ctx.lineTo(-arm * 0.24, -arm * 0.78);
          ctx.moveTo(0, -arm * 0.56);
          ctx.lineTo(arm * 0.24, -arm * 0.78);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Luminous center crystal core
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return canvas;
  });

  // 3. Foreground intricate horology-grade 6-point dendrite crystals (3 bespoke geometries)
  const crystal = [0, 1, 2].map((variant) => {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size * scale;
    canvas.height = size * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.scale(scale, scale);
      const half = size / 2;
      const arm = half * 0.72;

      // Translucent ice halo for crisp contrast on white backgrounds and luminous bloom on dark
      const halo = ctx.createRadialGradient(half, half, 0, half, half, half);
      halo.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
      halo.addColorStop(0.5, 'rgba(176, 202, 232, 0.22)');
      halo.addColorStop(0.85, 'rgba(116, 146, 186, 0.08)');
      halo.addColorStop(1, 'rgba(116, 146, 186, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(half, half, half, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(half, half);

      const passes = [
        // Outer glacial-silver edge shadow (gives definition on light marble/white sections)
        {
          stroke: variant === 2 ? 'rgba(148, 134, 108, 0.42)' : 'rgba(98, 128, 168, 0.48)',
          width: 2.8,
        },
        // Inner pure frost-white crystalline needle
        {
          stroke: variant === 2 ? 'rgba(255, 252, 245, 0.98)' : 'rgba(255, 255, 255, 0.98)',
          width: 1.35,
        },
      ];

      for (const pass of passes) {
        ctx.strokeStyle = pass.stroke;
        ctx.lineWidth = pass.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Inner hexagonal crystal ring
        const hexR = arm * (variant === 1 ? 0.34 : 0.28);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = (i * Math.PI) / 3 - Math.PI / 2;
          const hx = Math.cos(angle) * hexR;
          const hy = Math.sin(angle) * hexR;
          if (i === 0) ctx.moveTo(hx, hy);
          else ctx.lineTo(hx, hy);
        }
        ctx.closePath();
        ctx.stroke();

        // 6 symmetrical crystalline arms
        for (let i = 0; i < 6; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 3);
          ctx.beginPath();
          // Main spine
          ctx.moveTo(0, -hexR * 0.5);
          ctx.lineTo(0, -arm);

          // Lower dendritic branches
          const b1 = arm * 0.46;
          const b1Len = arm * (variant === 0 ? 0.3 : 0.25);
          ctx.moveTo(0, -b1);
          ctx.lineTo(-b1Len * 0.82, -(b1 + b1Len * 0.68));
          ctx.moveTo(0, -b1);
          ctx.lineTo(b1Len * 0.82, -(b1 + b1Len * 0.68));

          // Upper dendritic branches
          const b2 = arm * 0.72;
          const b2Len = arm * (variant === 1 ? 0.22 : 0.19);
          ctx.moveTo(0, -b2);
          ctx.lineTo(-b2Len * 0.85, -(b2 + b2Len * 0.65));
          ctx.moveTo(0, -b2);
          ctx.lineTo(b2Len * 0.85, -(b2 + b2Len * 0.65));

          // Optional diamond tip accent on variant 2
          if (variant === 2) {
            ctx.moveTo(0, -arm * 0.88);
            ctx.lineTo(-2.3, -arm * 0.96);
            ctx.lineTo(0, -arm * 1.04);
            ctx.lineTo(2.3, -arm * 0.96);
            ctx.closePath();
          }

          ctx.stroke();
          ctx.restore();
        }
      }

      // Crisp diamond center glint
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
    return canvas;
  });

  return { bokeh, frost, crystal };
}

function getFlakeCount(width: number): number {
  if (width < 640) return 34;
  if (width < 1024) return 52;
  if (width < 1536) return 72;
  return 88;
}

function createFlake(width: number, height: number, scatterY: boolean): Snowflake {
  const sizeScale = width < 640 ? 0.76 : width < 1024 ? 0.88 : 1;
  const roll = Math.random();
  let kind: FlakeKind;
  let radius: number;
  let speedY: number;
  let depth: number;
  let baseOpacity: number;
  let spriteIdx: number;

  if (roll < 0.48) {
    // Far atmospheric snow dust (soft bokeh)
    kind = 'bokeh';
    depth = 0.35 + Math.random() * 0.25;
    radius = (2.6 + Math.random() * 2.8) * sizeScale;
    speedY = 18 + Math.random() * 18;
    baseOpacity = 0.54 + Math.random() * 0.28;
    spriteIdx = Math.floor(Math.random() * 2);
  } else if (roll < 0.84) {
    // Midground delicate frost stars
    kind = 'frost';
    depth = 0.6 + Math.random() * 0.22;
    radius = (6.0 + Math.random() * 4.2) * sizeScale;
    speedY = 30 + Math.random() * 22;
    baseOpacity = 0.6 + Math.random() * 0.28;
    spriteIdx = Math.floor(Math.random() * 2);
  } else {
    // Foreground intricate crystalline snowflakes
    kind = 'crystal';
    depth = 0.82 + Math.random() * 0.18;
    radius = (9.8 + Math.random() * 5.8) * sizeScale;
    speedY = 40 + Math.random() * 24;
    baseOpacity = 0.66 + Math.random() * 0.26;
    spriteIdx = Math.floor(Math.random() * 3);
  }

  return {
    x: Math.random() * (width + 40) - 20,
    y: scatterY ? Math.random() * height : -radius * 2 - Math.random() * 60,
    radius,
    speedY,
    driftX: (Math.random() - 0.42) * 14 * depth, // Gentle slight rightward winter drift
    swayAmp: (12 + Math.random() * 24) * depth,
    swayFreq: 0.4 + Math.random() * 0.65,
    swayPhase: Math.random() * Math.PI * 2,
    rotation: Math.random() * Math.PI * 2,
    rotationSpeed: (Math.random() - 0.5) * (kind === 'bokeh' ? 0.2 : 0.72),
    baseOpacity,
    twinkleFreq: 0.8 + Math.random() * 1.4,
    twinklePhase: Math.random() * Math.PI * 2,
    kind,
    spriteIdx,
    depth,
  };
}

export default function DecemberSnowfall() {
  const [isActive, setIsActive] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [visible, setVisible] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Track prefers-reduced-motion live in both directions
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
    };
  }, []);

  // Schedule exact activation on Dec 1st at 12:01 AM through Dec 31st 11:59:59 PM
  // Defer initial activation slightly (~450ms) so mobile Hero LCP paints first without canvas contention
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let startDelay: ReturnType<typeof setTimeout> | null = null;

    const evaluateSchedule = () => {
      const now = new Date();
      const active = isDecemberSnowfallActive(now);
      setIsActive(active);

      const nextMs = getMsUntilNextSnowfallTransition(now);
      timer = setTimeout(evaluateSchedule, nextMs);
    };

    startDelay = setTimeout(evaluateSchedule, 450);

    return () => {
      if (startDelay) clearTimeout(startDelay);
      if (timer) clearTimeout(timer);
    };
  }, []);

  const shouldRender = isActive && !reducedMotion;

  // Run GPU-composited snowfall canvas only when active & user allows motion
  useEffect(() => {
    if (!shouldRender) {
      setVisible(false);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let sprites = buildSnowSprites(dpr);
    let flakes: Snowflake[] = [];
    let lastTs = performance.now();
    let elapsed = 0;
    let isPaused = document.hidden;

    // Very subtle cursor breeze on pointer devices
    let pointerX = -9999;
    let pointerY = -9999;
    let pointerVx = 0;
    let lastPointerX = -9999;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextDpr !== dpr) {
        dpr = nextDpr;
        sprites = buildSnowSprites(dpr);
      }

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = getFlakeCount(width);
      if (flakes.length === 0) {
        flakes = Array.from({ length: targetCount }, () => createFlake(width, height, true));
      } else if (flakes.length < targetCount) {
        while (flakes.length < targetCount) {
          flakes.push(createFlake(width, height, true));
        }
      } else if (flakes.length > targetCount) {
        flakes.length = targetCount;
      }
    };

    resize();

    // Gentle fade-in after initial mount
    const fadeTimer = setTimeout(() => setVisible(true), 60);

    const onVisibilityChange = () => {
      isPaused = document.hidden;
      if (!isPaused) {
        lastTs = performance.now();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (lastPointerX !== -9999) {
        const dx = e.clientX - lastPointerX;
        pointerVx = Math.max(-28, Math.min(28, dx * 0.45));
      }
      pointerX = e.clientX;
      pointerY = e.clientY;
      lastPointerX = e.clientX;
    };

    const onPointerLeave = () => {
      pointerX = -9999;
      pointerY = -9999;
      lastPointerX = -9999;
      pointerVx = 0;
    };

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      if (isPaused) return;

      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      elapsed += dt;

      // Decay pointer air current smoothly
      pointerVx *= 0.92;

      // Soft rolling winter breeze wave (22-second natural cycle)
      const globalWind =
        Math.sin(elapsed * 0.28) * 14 + Math.sin(elapsed * 0.11 + 1.4) * 7;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];

        // Vertical fall + organic horizontal sway + soft global breeze
        const swayVelocity =
          Math.cos(elapsed * f.swayFreq + f.swayPhase) * f.swayAmp * f.swayFreq;

        f.y += f.speedY * dt;
        f.x += (f.driftX + globalWind * f.depth + swayVelocity) * dt;
        f.rotation += f.rotationSpeed * dt;

        // Subtle air-current swirl near cursor on desktop
        if (pointerX > -999 && f.depth > 0.55) {
          const dx = f.x - pointerX;
          const dy = f.y - pointerY;
          const distSq = dx * dx + dy * dy;
          const influenceR = 120;
          if (distSq < influenceR * influenceR && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const force = (1 - dist / influenceR) * 16 * f.depth;
            f.x += ((dx / dist) * force + pointerVx * 0.45) * dt;
            f.y += (dy / dist) * force * 0.35 * dt;
          }
        }

        // Wrap cleanly around viewport edges
        const margin = f.radius * 2 + 12;
        if (f.y > height + margin) {
          f.y = -margin;
          f.x = Math.random() * (width + 40) - 20;
        }
        if (f.x > width + margin) {
          f.x = -margin;
        } else if (f.x < -margin) {
          f.x = width + margin;
        }

        // Smooth edge fade near top & very bottom of viewport + subtle crystalline shimmer
        const topFade = f.y < 36 ? Math.max(0, (f.y + margin) / (36 + margin)) : 1;
        const bottomFade =
          f.y > height - 48 ? Math.max(0, (height + margin - f.y) / (48 + margin)) : 1;
        const shimmer =
          f.kind === 'bokeh'
            ? 1
            : 0.86 + 0.14 * Math.sin(elapsed * f.twinkleFreq + f.twinklePhase);

        const alpha = f.baseOpacity * topFade * bottomFade * shimmer;
        if (alpha <= 0.01) continue;

        const sprite = sprites[f.kind][f.spriteIdx];
        const drawSize = f.radius * 2;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(f.x, f.y);
        if (f.kind !== 'bokeh') {
          ctx.rotate(f.rotation);
        }
        ctx.drawImage(sprite, -f.radius, -f.radius, drawSize, drawSize);
        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(tick);

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });

    return () => {
      clearTimeout(fadeTimer);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [shouldRender]);

  if (!shouldRender) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="december-snowfall"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        zIndex: 9992,
        opacity: visible ? 1 : 0,
        transition: 'opacity 1.2s ease-out',
      }}
    />
  );
}
