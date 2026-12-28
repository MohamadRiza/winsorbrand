'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useCurrency } from '@/app/context/CurrencyContext';

// ── Types ─────────────────────────────────────────────────────────────────
interface GiftCategory {
  _id: string;
  slug: string;
  label: string;
  emoji: string;
  sortOrder: number;
  /** Optional: admin can attach a hero background per category */
  heroBackground?: string;
}
interface CloudinaryAsset { url: string; publicId: string; }
interface ColorVariant { colorName: string; colorHex: string; qty: number; }
interface GiftProduct {
  _id: string;
  title: string;
  modelNo: string;
  price: number;
  thumbnail: CloudinaryAsset;
  /** Optional transparent watch render for the hero stage */
  heroImage?: CloudinaryAsset;
  colorVariants: ColorVariant[];
  stickerEnabled: boolean;
  stickerText: string;
  giftCategories: string[];
  showOnGiftHome?: boolean;
}

// ── Fallback backgrounds (used only if a category has no heroBackground) ──
const FALLBACK_BACKGROUNDS = [
  '/hero_bg_marble.webp',
  '/category_HomeS/classic_bg.webp',
];

const OCCASION_BACKGROUNDS: Record<string, string> = {
  'eid': '/gift_categories/eid.webp',
  'new-year': '/gift_categories/new_year.webp',
  'valentines-day': '/gift_categories/valentines_day.webp',
  'christmas': '/gift_categories/xmass1.webp',
  'graduation': '/gift_categories/Graduation.webp',
  'womens-day': '/gift_categories/womens_day.avif',
  'easter-sunday': '/gift_categories/Easter_sunday.webp',
  'mothers-day': '/gift_categories/mothers_day.webp',
  'fathers-day': '/gift_categories/fathers_day.webp',
  'thai-pongal': '/gift_categories/taippongal.webp',
  'sinhala-tamil-new-year': '/gift_categories/sinhala_tamil_new_year.webp',
};

// ── Winsor Watch Craftsmanship Highlights ─────────────────────────────────
const CRAFTSMANSHIP_PILLARS = [
  {
    num: '01',
    shortLabel: 'Sapphire Glass',
    title: 'Sapphire Glass',
    badge: 'SCRATCH RESISTANT',
    desc: 'Scratch-resistant crystal clarity for everyday wear.',
    image: '/craftsmanship/sapphire_crystal1.webp',
  },
  {
    num: '02',
    shortLabel: 'Automatic & Quartz',
    title: 'Automatic & Quartz',
    badge: 'PRECISION CALIBRE',
    desc: 'Japanese movements tuned for lasting accuracy.',
    image: '/craftsmanship/precision_movement.webp',
  },
  {
    num: '03',
    shortLabel: 'Water Resistant',
    title: 'Water Resistant',
    badge: 'DAILY RESISTANCE',
    desc: 'Sealed case protection for confident daily wear.',
    image: '/craftsmanship/water_resistant1.webp',
  },
  {
    num: '04',
    shortLabel: 'Premium Quality',
    title: 'Premium Quality',
    badge: 'LUXURY FINISH',
    desc: 'Hand-finished cases built to enduring standards.',
    image: '/craftsmanship/premium_craft.webp',
  },
];

// ── Occasion Vibe SVG Icons ───────────────────────────────────────────────
const SnowflakeIcon = ({ size = 20, color = '#ffffff' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="2" x2="12" y2="22" />
    <line x1="2" y1="12" x2="22" y2="12" />
    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
    <line x1="4.93" y1="19.07" x2="19.07" y2="4.93" />
    <polyline points="10 4 12 6 14 4" />
    <polyline points="10 20 12 18 14 20" />
    <polyline points="20 10 18 12 20 14" />
    <polyline points="4 10 6 12 4 14" />
  </svg>
);

const GraduationCapIcon = ({ size = 20, color = '#dfb15b' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
    <path d="M6 12v5c0 2 2 3 6 3s6-1 6-3v-5" />
  </svg>
);

const CrownIcon = ({ size = 20, color = '#dfb15b' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={{ color }}>
    <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
  </svg>
);

const FireworkIcon = ({ size = 20, color = '#ffd700' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ color }}>
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    <path d="M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83" />
    <path d="M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
    <circle cx="12" cy="12" r="2" fill={color} />
  </svg>
);

const HeartIcon = ({ size = 20, color = '#ff4d6d' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={{ color }}>
    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
  </svg>
);

const SparkleIcon = ({ size = 20, color = '#ffd700' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={{ color }}>
    <path d="M12 2l2.4 6.6 6.6 2.4-6.6 2.4-2.4 6.6-2.4-6.6-6.6-2.4 6.6-2.4z" />
  </svg>
);

const BlossomIcon = ({ size = 20, color = '#fbcfe8' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
    <path d="M12 16a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0 3-3z" />
    <path d="M5 12a3 3 0 0 0 3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0-3-3z" />
    <path d="M19 12a3 3 0 0 0-3-3 3 3 0 0 0 3 3 3 3 0 0 0-3 3 3 3 0 0 0 3-3z" />
  </svg>
);

const LuxuryDotIcon = ({ size = 8, color = '#c9a14a' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 8 8" fill="currentColor" style={{ color }}>
    <circle cx="4" cy="4" r="3" />
  </svg>
);

// ── Occasion Vibe Particles Overlay ───────────────────────────────────────
function OccasionVibe({ slug }: { slug: string }) {
  const normalizedSlug = slug.toLowerCase();

  const config = useMemo(() => {
    switch (normalizedSlug) {
      case 'christmas':
        return {
          type: 'snow',
          count: 24,
          IconComponent: SnowflakeIcon,
          color: '#ffffff',
          glow: '0 0 8px rgba(255,255,255,0.6)',
          animationName: 'vibe-snow',
        };
      case 'valentines-day':
      case 'womens-day':
        return {
          type: 'hearts',
          count: 18,
          IconComponent: HeartIcon,
          color: '#ff4d6d',
          glow: '0 0 12px rgba(255,77,109,0.7)',
          animationName: 'vibe-swirl',
        };
      case 'graduation':
        return {
          type: 'confetti',
          count: 22,
          IconComponent: GraduationCapIcon,
          color: '#dfb15b',
          glow: '0 0 8px rgba(223,177,91,0.6)',
          animationName: 'vibe-swirl',
        };
      case 'new-year':
      case 'sinhala-tamil-new-year':
        return {
          type: 'fireworks',
          count: 24,
          IconComponent: FireworkIcon,
          color: '#ffd700',
          glow: '0 0 12px rgba(255,215,0,0.85)',
          animationName: 'vibe-snow',
        };
      case 'eid':
      case 'esala-perahera':
        return {
          type: 'sparkles',
          count: 20,
          IconComponent: SparkleIcon,
          color: '#ffd700',
          glow: '0 0 10px rgba(255,215,0,0.8)',
          animationName: 'vibe-snow',
        };
      case 'mothers-day':
        return {
          type: 'mother-royal',
          count: 22,
          icons: [HeartIcon, CrownIcon],
          colors: ['#ff4d6d', '#dfb15b'],
          glow: '0 0 10px rgba(255,77,109,0.6)',
          animationName: 'vibe-swirl',
        };
      case 'fathers-day':
        return {
          type: 'father-royal',
          count: 22,
          icons: [HeartIcon, CrownIcon],
          colors: ['#e11d48', '#dfb15b'],
          glow: '0 0 10px rgba(225,29,72,0.6)',
          animationName: 'vibe-swirl',
        };
      case 'easter-sunday':
      case 'thai-pongal':
        return {
          type: 'blossom',
          count: 16,
          IconComponent: BlossomIcon,
          color: '#fbcfe8',
          glow: '0 0 6px rgba(251,207,232,0.4)',
          animationName: 'vibe-swirl',
        };
      default:
        // Default luxury vibe: elegant gold sparkles
        return {
          type: 'luxury',
          count: 14,
          IconComponent: LuxuryDotIcon,
          color: '#c9a14a',
          glow: '0 0 6px rgba(201,161,74,0.5)',
          animationName: 'vibe-snow',
        };
    }
  }, [normalizedSlug]);

  const particles = useMemo(() => {
    return Array.from({ length: config.count }).map((_, i) => {
      const left = `${Math.random() * 100}%`;
      const delay = `${Math.random() * 8}s`;
      const duration = `${12 + Math.random() * 14}s`;
      const size = `${12 + Math.random() * 14}px`;
      const opacity = 0.15 + Math.random() * 0.45;

      const IconComp = (config as any).icons
        ? (config as any).icons[i % (config as any).icons.length]
        : config.IconComponent;

      const particleColor = (config as any).colors
        ? (config as any).colors[i % (config as any).colors.length]
        : (config as any).color;

      return { id: i, left, delay, duration, size, opacity, IconComp, particleColor };
    });
  }, [config]);

  return (
    <div style={{
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      zIndex: 2,
      overflow: 'hidden',
    }}>
      <style>{`
        @keyframes vibe-snow {
          0% { transform: translateY(-25px) rotate(0deg) translateX(0); opacity: 0; }
          15% { opacity: var(--op, 0.7); }
          85% { opacity: var(--op, 0.7); }
          100% { transform: translateY(105vh) rotate(360deg) translateX(-15px); opacity: 0; }
        }
        @keyframes vibe-float-up {
          0% { transform: translateY(105vh) rotate(0deg) scale(0.8); opacity: 0; }
          15% { opacity: var(--op, 0.7); }
          85% { opacity: var(--op, 0.7); }
          100% { transform: translateY(-25px) rotate(180deg) scale(1.2); opacity: 0; }
        }
        @keyframes vibe-swirl {
          0% { transform: translateY(-25px) rotate(0deg) translateX(0); opacity: 0; }
          15% { opacity: var(--op, 0.7); }
          85% { opacity: var(--op, 0.7); }
          100% { transform: translateY(105vh) rotate(360deg) translateX(15px); opacity: 0; }
        }
      `}</style>

      {particles.map(p => {
        const Icon = p.IconComp || (config as any).IconComponent;
        return (
          <span
            key={p.id}
            style={{
              position: 'absolute',
              top: '-25px',
              bottom: 'auto',
              left: p.left,
              animationName: config.animationName,
              animationDuration: p.duration,
              animationDelay: p.delay,
              animationIterationCount: 'infinite',
              animationTimingFunction: 'linear',
              opacity: 0,
              display: 'inline-block',
              transformOrigin: 'center',
              filter: config.glow ? `drop-shadow(${config.glow})` : 'none',
              ['--op' as any]: p.opacity,
            }}
          >
            <Icon size={parseInt(p.size)} color={p.particleColor || (config as any).color} />
          </span>
        );
      })}
    </div>
  );
}

// ── Hero stage: one big background + swipeable watch (book-page feel) ─────
function HeroStage({
  background,
  products,
  activeIndex,
  setActiveIndex,
  categoryLabel,
  categoryTagline,
  categorySlug,
  showParticles,
}: {
  background: string;
  products: GiftProduct[];
  activeIndex: number;
  setActiveIndex: (i: number) => void;
  categoryLabel: string;
  categoryTagline?: string;
  categorySlug: string;
  showParticles: boolean;
}) {
  const dragStartX = useRef<number | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);

  // States for background cross-fading
  const [bg1, setBg1] = useState(background);
  const [bg2, setBg2] = useState('');
  const [showBg2, setShowBg2] = useState(false);

  const ambientGlow = useMemo(() => {
    const slug = categorySlug.toLowerCase();
    switch (slug) {
      case 'christmas':
        return 'radial-gradient(circle at 10% 10%, rgba(220, 38, 38, 0.15) 0%, transparent 50%), radial-gradient(circle at 90% 90%, rgba(22, 101, 52, 0.15) 0%, transparent 50%)';
      case 'valentines-day':
        return 'radial-gradient(circle at 50% 50%, rgba(219, 39, 119, 0.18) 0%, transparent 80%)';
      case 'graduation':
        return 'radial-gradient(circle at 10% 90%, rgba(201, 161, 74, 0.15) 0%, transparent 60%)';
      default:
        return 'none';
    }
  }, [categorySlug]);

  useEffect(() => {
    if (background === bg1 && !showBg2) return;
    if (background === bg2 && showBg2) return;

    if (showBg2) {
      setBg1(background);
      setShowBg2(false);
    } else {
      setBg2(background);
      setShowBg2(true);
    }
  }, [background, bg1, bg2, showBg2]);

  const goTo = useCallback(
    (next: number) => {
      if (!products.length) return;
      const wrapped = (next + products.length) % products.length;
      setDirection(wrapped > activeIndex || (activeIndex === products.length - 1 && wrapped === 0) ? 1 : -1);
      setActiveIndex(wrapped);
    },
    [activeIndex, products.length, setActiveIndex],
  );

  const next = () => goTo(activeIndex + 1);
  const prev = () => goTo(activeIndex - 1);

  // Keyboard arrows
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, products.length]);

  const onPointerDown = (e: React.PointerEvent) => {
    dragStartX.current = e.clientX;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (dragStartX.current == null) return;
    const dx = e.clientX - dragStartX.current;
    dragStartX.current = null;
    if (Math.abs(dx) < 50) return;
    if (dx < 0) next();
    else prev();
  };

  const active = products[activeIndex];

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      style={{
        position: 'relative',
        width: '100%',
        minHeight: 'clamp(360px, 58vh, 560px)',
        height: '100%',
        flex: 1,
        overflow: 'hidden',
        userSelect: 'none',
        cursor: products.length > 1 ? 'grab' : 'default',
        background: '#0a0a0a',
      }}
    >
      {/* Background Layer 1 */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: showBg2 ? 0 : 1,
          transition: 'opacity 1.2s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
          zIndex: 0,
        }}
      >
        {bg1 && (
          <Image
            src={bg1}
            alt=""
            fill
            sizes="(max-width: 1023px) 100vw, 50vw"
            quality={75}
            loading="lazy"
            style={{ objectFit: 'cover', objectPosition: 'center' }}
          />
        )}
      </div>
      {/* Background Layer 2 */}
      {bg2 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: showBg2 ? 1 : 0,
            transition: 'opacity 1.2s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            zIndex: 0,
          }}
        >
          <Image
            src={bg2}
            alt=""
            fill
            sizes="(max-width: 1023px) 100vw, 50vw"
            quality={75}
            loading="lazy"
            style={{ objectFit: 'cover', objectPosition: 'center' }}
          />
        </div>
      )}

      {/* Soft vignette + dark overlay so text + watch read clearly on any image */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.25) 50%, rgba(0,0,0,0.65) 100%)',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />

      {/* Ambient Vibe light leak leak overlay */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: ambientGlow,
          pointerEvents: 'none',
          zIndex: 1,
          mixBlendMode: 'screen',
        }}
      />

      {/* Occasion Particle Effects Vibe overlay — active only while in view */}
      {showParticles && <OccasionVibe slug={categorySlug} />}

      {/* Giant ghost word — Rolex Oyster vibe */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      >
        <span
          style={{
            fontFamily: "'Jost', sans-serif",
            fontWeight: 700,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            fontSize: 'clamp(24px, 4vw, 56px)',
            color: 'rgba(255,255,255,0.12)',
            whiteSpace: 'nowrap',
            mixBlendMode: 'overlay',
            transform: 'translateY(-20px)',
          }}
        >
          {categoryLabel}
        </span>
      </div>

      {/* Watch stage — dedicated upper visual zone, safely elevated above the bottom caption area */}
      <div
        style={{
          position: 'absolute',
          top: 'clamp(14px, 2.5vh, 26px)',
          left: 'clamp(44px, 5.5vw, 68px)',
          right: 'clamp(44px, 5.5vw, 68px)',
          bottom: 'clamp(118px, 24%, 150px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
          zIndex: 2,
        }}
      >
        {/* Soft Radial Backing Glow behind the watch to enhance depth */}
        <div
          style={{
            position: 'absolute',
            width: 'min(280px, 45vw)',
            height: 'min(280px, 45vw)',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(139, 105, 20, 0.22) 0%, rgba(139, 105, 20, 0.06) 50%, rgba(0, 0, 0, 0) 70%)',
            filter: 'blur(26px)',
            pointerEvents: 'none',
            mixBlendMode: 'screen',
          }}
        />
        {active && (
          <div
            key={active._id}
            className="hero-watch-in"
            data-dir={direction === 1 ? 'right' : 'left'}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: 'min(250px, 38vw)',
              maxHeight: '100%',
              position: 'relative',
              filter: 'drop-shadow(0 26px 42px rgba(0,0,0,0.6))',
            }}
          >
            <Image
              src={active.heroImage?.url || active.thumbnail?.url || (typeof active.thumbnail === 'string' ? active.thumbnail : '') || '/placeholder.png'}
              alt={active.title || 'Winsor Timepiece'}
              fill
              sizes="(max-width: 768px) 60vw, 320px"
              style={{ objectFit: 'contain' }}
              loading="lazy"
            />
          </div>
        )}
      </div>

      {/* Bottom luxury boutique caption card — strictly confined in lower zone */}
      <div
        className="hero-caption-card"
        style={{
          position: 'absolute',
          left: 'clamp(12px, 2vw, 20px)',
          bottom: 'clamp(10px, 1.6vh, 16px)',
          color: '#fff',
          zIndex: 3,
          background: 'rgba(12, 9, 6, 0.78)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          border: '1px solid rgba(201, 161, 74, 0.28)',
          borderRadius: '12px',
          padding: '8px 14px',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
          pointerEvents: 'auto',
          boxSizing: 'border-box',
        }}
      >
        <h3
          title={active?.title ?? `Gifts for ${categoryLabel}`}
          style={{
            fontFamily: "'Jost', sans-serif",
            fontWeight: 600,
            fontSize: 'clamp(12px, 1.05vw, 14.5px)',
            margin: 0,
            letterSpacing: '0.015em',
            lineHeight: 1.25,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            wordBreak: 'break-word',
            overflowWrap: 'anywhere',
            color: '#ffffff',
            textShadow: '0 2px 6px rgba(0,0,0,0.6)',
          }}
        >
          {active?.title ?? `Gifts for ${categoryLabel}`}
        </h3>
        {(active?.modelNo || categoryTagline) && (
          <p
            style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '10.5px',
              fontWeight: 500,
              opacity: 0.95,
              marginTop: '3px',
              marginBottom: 0,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#dfb15b',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {active?.modelNo ? `Model: ${active.modelNo}` : categoryTagline}
          </p>
        )}
        {active && (
          <Link
            href={`/collections/${active._id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              marginTop: '6px',
              color: '#ffffff',
              fontFamily: "'Jost', sans-serif",
              fontSize: '10.5px',
              fontWeight: 500,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              textDecoration: 'none',
              borderBottom: '1px solid rgba(255,255,255,0.45)',
              paddingBottom: '1px',
              transition: 'all 0.2s ease',
            }}
          >
            Discover more ›
          </Link>
        )}
      </div>

      {/* Arrows */}
      {products.length > 1 && (
        <>
          <button
            onClick={prev}
            aria-label="Previous watch"
            style={{ ...arrowStyle('left'), zIndex: 5 }}
          >
            ‹
          </button>
          <button
            onClick={next}
            aria-label="Next watch"
            style={{ ...arrowStyle('right'), zIndex: 5 }}
          >
            ›
          </button>
        </>
      )}

      {/* Pagination dots */}
      {products.length > 1 && (
        <div
          style={{
            position: 'absolute',
            bottom: 'clamp(14px, 2.2vh, 22px)',
            right: 'clamp(14px, 2.5vw, 24px)',
            display: 'flex',
            gap: '6px',
            alignItems: 'center',
            zIndex: 4,
            background: 'rgba(12, 9, 6, 0.68)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            border: '1px solid rgba(201, 161, 74, 0.22)',
            borderRadius: '20px',
            padding: '6px 12px',
          }}
        >
          <span
            style={{
              color: '#fff',
              fontFamily: "'Jost', sans-serif",
              fontSize: '12px',
              letterSpacing: '0.1em',
              opacity: 0.85,
              marginRight: '10px',
            }}
          >
            {String(activeIndex + 1).padStart(2, '0')} /{' '}
            {String(products.length).padStart(2, '0')}
          </span>
          {products.map((_, i) => (
            <button
              key={i}
              onClick={() => goTo(i)}
              aria-label={`Go to watch ${i + 1}`}
              style={{
                width: i === activeIndex ? '22px' : '8px',
                height: '3px',
                background: i === activeIndex ? '#fff' : 'rgba(255,255,255,0.5)',
                border: 'none',
                borderRadius: '2px',
                cursor: 'pointer',
                transition: 'all 0.3s ease',
                padding: 0,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const arrowStyle = (side: 'left' | 'right'): React.CSSProperties => ({
  position: 'absolute',
  top: 'clamp(130px, 38%, 220px)',
  [side]: 'clamp(12px, 2vw, 24px)',
  transform: 'translateY(-50%)',
  width: '44px',
  height: '44px',
  borderRadius: '50%',
  border: '1px solid rgba(255,255,255,0.5)',
  background: 'rgba(0,0,0,0.3)',
  color: '#fff',
  fontSize: '22px',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backdropFilter: 'blur(6px)',
});

// ── Main component ─────────────────────────────────────────────────────────
export default function GiftSection() {
  const [categories, setCategories] = useState<GiftCategory[]>([]);
  const [activeSlug, setActiveSlug] = useState('');
  const [products, setProducts] = useState<GiftProduct[]>([]);
  const [loadingCats, setLoadingCats] = useState(true);
  const [loadingProds, setLoadingProds] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [activePillar, setActivePillar] = useState(0);
  const [isNearViewport, setIsNearViewport] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const craftTrackRef = useRef<HTMLDivElement>(null);
  const craftScrollRafRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef<{ targetIdx: number; targetLeft: number } | null>(null);
  const programmaticTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearProgrammaticLock = useCallback(() => {
    programmaticScrollRef.current = null;
    if (programmaticTimerRef.current) {
      clearTimeout(programmaticTimerRef.current);
      programmaticTimerRef.current = null;
    }
  }, []);

  const handleCraftScroll = useCallback(() => {
    if (craftScrollRafRef.current !== null) return;
    craftScrollRafRef.current = requestAnimationFrame(() => {
      craftScrollRafRef.current = null;
      const el = craftTrackRef.current;
      if (!el) return;

      // Ignore intermediate scroll positions while gliding from a pill/arrow click
      // so intermediate buttons (e.g. 02/03 when jumping 01 -> 04) NEVER flicker.
      const lock = programmaticScrollRef.current;
      if (lock) {
        if (Math.abs(el.scrollLeft - lock.targetLeft) <= 4) {
          clearProgrammaticLock();
        } else {
          if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
          programmaticTimerRef.current = setTimeout(clearProgrammaticLock, 140);
        }
        return;
      }

      const cards = el.querySelectorAll<HTMLElement>('.craft-card');
      if (!cards.length) return;
      const center = el.scrollLeft + el.clientWidth / 2;
      let closestIdx = 0;
      let minDist = Infinity;
      cards.forEach((card, idx) => {
        const cardCenter = card.offsetLeft + card.clientWidth / 2;
        const dist = Math.abs(cardCenter - center);
        if (dist < minDist) {
          minDist = dist;
          closestIdx = idx;
        }
      });
      setActivePillar((prev) => (prev === closestIdx ? prev : closestIdx));
    });
  }, [clearProgrammaticLock]);

  const scrollToPillar = useCallback((idx: number) => {
    const el = craftTrackRef.current;
    setActivePillar(idx);
    if (!el) return;
    const cards = el.querySelectorAll<HTMLElement>('.craft-card');
    const targetCard = cards[idx];
    if (!targetCard) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const targetLeft = Math.min(
      maxScroll,
      Math.max(0, targetCard.offsetLeft - (el.clientWidth - targetCard.clientWidth) / 2)
    );
    if (Math.abs(el.scrollLeft - targetLeft) <= 2) {
      clearProgrammaticLock();
      return;
    }
    programmaticScrollRef.current = { targetIdx: idx, targetLeft };
    if (programmaticTimerRef.current) clearTimeout(programmaticTimerRef.current);
    programmaticTimerRef.current = setTimeout(clearProgrammaticLock, 700);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }, [clearProgrammaticLock]);

  useEffect(() => {
    return () => {
      if (craftScrollRafRef.current !== null) {
        cancelAnimationFrame(craftScrollRafRef.current);
      }
      if (programmaticTimerRef.current) {
        clearTimeout(programmaticTimerRef.current);
      }
    };
  }, []);

  // Defer GiftSection API calls & particles until visitor scrolls toward it
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      setIsInView(true);
      return;
    }

    const prefetchObs = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setIsNearViewport(true);
          prefetchObs.disconnect();
        }
      },
      { rootMargin: '650px 0px', threshold: 0.01 }
    );
    prefetchObs.observe(el);

    const viewObs = new IntersectionObserver(
      ([entry]) => {
        setIsInView(Boolean(entry?.isIntersecting));
      },
      { rootMargin: '100px 0px', threshold: 0.01 }
    );
    viewObs.observe(el);

    return () => {
      prefetchObs.disconnect();
      viewObs.disconnect();
    };
  }, []);

  // Fetch categories once near viewport
  useEffect(() => {
    if (!isNearViewport) return;
    const fetchCats = async () => {
      setLoadingCats(true);
      try {
        const res = await fetch('/api/gift-categories');
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
          setLoadingCats(false);
          return;
        }
        const data = await res.json();
        if (data.success && Array.isArray(data.data) && data.data.length > 0) {
          setCategories(data.data);
          setActiveSlug(data.data[0].slug);
        }
      } catch (error) {
        console.error('Error fetching categories:', error);
      } finally {
        setLoadingCats(false);
      }
    };
    fetchCats();
  }, [isNearViewport]);

  // Fetch products for active category
  useEffect(() => {
    if (!activeSlug) return;
    const fetchProds = async () => {
      setLoadingProds(true);
      setProducts([]);
      setActiveIndex(0);
      try {
        let prods: GiftProduct[] = [];
        let endpointSucceeded = false;

        try {
          const res = await fetch(
            `/api/products/gifts?category=${activeSlug.toLowerCase()}&limit=20`,
          );
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            const data = await res.json();
            if (data.success && Array.isArray(data.data)) {
              prods = data.data;
              endpointSucceeded = true;
            }
          }
        } catch {
          endpointSucceeded = false;
        }

        // Only in the rare event that the dedicated gifts endpoint had a network/server crash,
        // use an emergency fallback from /api/products, still requiring showOnGiftHome !== false
        if (!endpointSucceeded) {
          const fallbackRes = await fetch('/api/products');
          if (fallbackRes.ok && fallbackRes.headers.get('content-type')?.includes('application/json')) {
            const fallbackData = await fallbackRes.json();
            if (fallbackData.success && Array.isArray(fallbackData.data)) {
              const matched = fallbackData.data.filter((p: any) =>
                p.isActive &&
                p.showOnGiftHome !== false &&
                Array.isArray(p.giftCategories) &&
                p.giftCategories.some(
                  (gc: string) => gc.toLowerCase() === activeSlug.toLowerCase()
                )
              );
              prods = matched;
            }
          }
        }

        setProducts(prods);
      } catch (error) {
        console.error('Error fetching products:', error);
        setProducts([]);
      } finally {
        setLoadingProds(false);
      }
    };
    fetchProds();
  }, [activeSlug]);

  const activeCat = useMemo(
    () => categories.find((c) => c.slug === activeSlug),
    [categories, activeSlug],
  );

  // One background per category. Use admin-provided heroBackground if present;
  // otherwise check the custom lookups for our 12 default presets, falling back
  // to a stable gradient fallback as needed.
  const background = useMemo(() => {
    if (activeCat?.heroBackground) return activeCat.heroBackground;
    if (!activeCat) return FALLBACK_BACKGROUNDS[0];
    const slugLower = activeCat.slug.toLowerCase();
    if (OCCASION_BACKGROUNDS[slugLower]) {
      return OCCASION_BACKGROUNDS[slugLower];
    }
    const idx =
      Math.abs(
        activeCat.slug.split('').reduce((a, c) => a + c.charCodeAt(0), 0),
      ) % FALLBACK_BACKGROUNDS.length;
    return FALLBACK_BACKGROUNDS[idx];
  }, [activeCat]);

  return (
    <section ref={sectionRef} style={{ background: '#ffffff' }}>
      <style>{`
        @keyframes hero-watch-from-right {
          from { opacity: 0; transform: translateX(60px) scale(0.96); }
          to   { opacity: 1; transform: translateX(0)    scale(1);    }
        }
        @keyframes hero-watch-from-left {
          from { opacity: 0; transform: translateX(-60px) scale(0.96); }
          to   { opacity: 1; transform: translateX(0)     scale(1);    }
        }
        .hero-watch-in[data-dir="right"] { animation: hero-watch-from-right 0.6s cubic-bezier(.2,.7,.2,1) both; }
        .hero-watch-in[data-dir="left"]  { animation: hero-watch-from-left  0.6s cubic-bezier(.2,.7,.2,1) both; }
        
        .gift-tabs {
          display: flex;
          gap: 10px;
          overflow-x: auto;
          padding: 12px 20px 24px;
          scrollbar-width: none;
          -ms-overflow-style: none;
          justify-content: center;
          flex-wrap: wrap;
        }
        .gift-tabs::-webkit-scrollbar {
          display: none;
        }
        .gift-tab-btn {
          background: #F8F7F4;
          border: 1px solid rgba(20, 20, 20, 0.08);
          color: #141414;
          padding: 8px 18px;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 500;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.25s ease;
          white-space: nowrap;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .gift-tab-btn.active {
          background: #141414;
          border-color: #141414;
          color: #fff;
        }
        .gift-tab-btn:hover:not(.active) {
          border-color: #141414;
          color: #141414;
          background: #ffffff;
        }
        @media (max-width: 768px) {
          .gift-tabs {
            justify-content: flex-start;
            flex-wrap: nowrap;
            -webkit-overflow-scrolling: touch;
            padding: 8px 16px 16px;
          }
          .gift-tab-btn {
            padding: 6px 14px;
            font-size: 11px;
          }
        }

        /* ── CELEBRATE DUAL 50/50 CONTAINER ── */
        .celebrate-dual-container {
          max-width: 1540px;
          margin: 28px auto 0;
          padding: 0 28px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 24px;
          align-items: stretch;
          box-sizing: border-box;
        }

        .celebrate-left-col {
          display: flex;
          flex-direction: column;
          border-radius: 18px;
          overflow: hidden;
          background: #0a0a0a;
          box-shadow: 0 16px 45px rgba(26, 18, 9, 0.12);
          border: 1px solid rgba(139, 105, 20, 0.2);
          position: relative;
          min-height: 600px;
        }

        .hero-caption-card {
          max-width: min(330px, 50%);
        }
        @media (max-width: 640px) {
          .hero-caption-card {
            max-width: calc(100% - 96px) !important;
            padding: 8px 12px !important;
          }
        }

        .celebrate-left-status {
          padding: 14px 24px;
          background: #120e0a;
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-top: 1px solid rgba(139, 105, 20, 0.2);
          font-family: 'Jost', sans-serif;
          font-size: 12.5px;
          color: rgba(255, 255, 255, 0.85);
          letter-spacing: 0.04em;
        }

        .celebrate-left-link {
          color: #dfb15b;
          text-decoration: none;
          font-weight: 500;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          transition: color 0.2s, transform 0.2s;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .celebrate-left-link:hover {
          color: #ffffff;
          transform: translateX(3px);
        }

        /* ── RIGHT COLUMN WRAPPER & MOBILE CRAFT CHROME ── */
        .craft-showcase-wrap {
          display: flex;
          flex-direction: column;
          height: 100%;
          min-width: 0;
        }

        .craft-mobile-head,
        .craft-mobile-controls,
        .craft-card-desc {
          display: none;
        }

        /* ── RIGHT COLUMN: 4 CRAFTSMANSHIP PILLARS ── */
        .celebrate-right-col {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          grid-template-rows: repeat(2, 1fr);
          gap: 16px;
          height: 100%;
          min-height: 600px;
        }

        .craft-card {
          position: relative;
          border-radius: 16px;
          overflow: hidden;
          background: #0c0805;
          border: 1px solid rgba(139, 105, 20, 0.28);
          box-shadow: 0 10px 30px rgba(26, 18, 9, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.06);
          transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1);
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 22px;
          min-height: 285px;
          box-sizing: border-box;
          cursor: default;
        }

        .craft-card:hover {
          transform: translateY(-4px);
          border-color: rgba(223, 177, 91, 0.65);
          box-shadow: 0 20px 42px rgba(12, 8, 5, 0.35), 0 0 24px rgba(223, 177, 91, 0.15);
        }

        .craft-card-img {
          object-fit: cover;
          transition: transform 0.8s cubic-bezier(0.25, 1, 0.5, 1);
          z-index: 0;
        }

        .craft-card:hover .craft-card-img {
          transform: scale(1.06);
        }

        .craft-card-overlay {
          position: absolute;
          inset: 0;
          background: linear-gradient(
            180deg,
            rgba(12, 8, 5, 0.4) 0%,
            rgba(12, 8, 5, 0.1) 32%,
            rgba(12, 8, 5, 0.45) 65%,
            rgba(12, 8, 5, 0.92) 100%
          );
          z-index: 1;
          transition: background 0.4s ease;
        }

        .craft-card:hover .craft-card-overlay {
          background: linear-gradient(
            180deg,
            rgba(12, 8, 5, 0.3) 0%,
            rgba(12, 8, 5, 0.05) 32%,
            rgba(12, 8, 5, 0.35) 65%,
            rgba(12, 8, 5, 0.88) 100%
          );
        }

        .craft-card-content {
          position: relative;
          z-index: 2;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          height: 100%;
        }

        .craft-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
        }

        .craft-card-num {
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 600;
          color: rgba(223, 177, 91, 0.85);
          letter-spacing: 0.18em;
          text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8);
        }

        .craft-card-badge {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          background: rgba(14, 10, 6, 0.72);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid rgba(212, 175, 55, 0.38);
          color: #dfb15b;
          font-family: 'Jost', sans-serif;
          font-size: 9.5px;
          font-weight: 600;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          padding: 4px 12px;
          border-radius: 9999px;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.12);
          transition: all 0.3s ease;
        }

        .craft-card:hover .craft-card-badge {
          border-color: rgba(223, 177, 91, 0.75);
          color: #ffd875;
          box-shadow: 0 4px 16px rgba(223, 177, 91, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.2);
        }

        .craft-card-footer {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
        }

        .craft-card-accent-line {
          width: 32px;
          height: 1.5px;
          background: linear-gradient(90deg, #dfb15b 0%, rgba(223, 177, 91, 0) 100%);
          margin-bottom: 9px;
          transition: width 0.4s cubic-bezier(0.16, 1, 0.3, 1), background 0.4s ease;
        }

        .craft-card:hover .craft-card-accent-line {
          width: 52px;
          background: linear-gradient(90deg, #ffd875 0%, rgba(255, 216, 117, 0) 100%);
        }

        .craft-card-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: clamp(23px, 1.8vw, 28px);
          font-weight: 500;
          color: #ffffff;
          letter-spacing: 0.03em;
          margin: 0;
          line-height: 1.15;
          text-shadow: 0 2px 12px rgba(0, 0, 0, 0.75);
          transition: color 0.3s ease;
        }

        .craft-card:hover .craft-card-title {
          color: #fcf9f2;
        }

        /* ── RESPONSIVE MOBILE VIEW ── */
        @media (max-width: 1023px) {
          .celebrate-dual-container {
            grid-template-columns: 1fr;
            gap: 20px;
            padding: 0 16px;
            margin-top: 20px;
          }
          .celebrate-left-col {
            min-height: 480px;
            height: auto;
          }
          .celebrate-right-col {
            grid-template-columns: repeat(2, 1fr);
            gap: 12px;
            min-height: auto;
          }
          .craft-card {
            min-height: 220px;
            padding: 16px;
          }
        }

        @media (max-width: 640px) {
          .celebrate-left-col {
            min-height: 480px;
          }

          /* Mobile-only luxury editorial header above craftsmanship carousel */
          .craft-showcase-wrap {
            margin-top: 10px;
          }

          .craft-mobile-head {
            display: flex;
            align-items: flex-end;
            justify-content: space-between;
            gap: 12px;
            padding: 6px 2px 14px;
          }

          .craft-mobile-eyebrow {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            font-family: 'Jost', sans-serif;
            font-size: 9.5px;
            font-weight: 600;
            letter-spacing: 0.22em;
            text-transform: uppercase;
            color: #8B6914;
            margin: 0 0 4px 0;
          }

          .craft-mobile-eyebrow::before {
            content: '';
            display: inline-block;
            width: 16px;
            height: 1.5px;
            background: #9C7A3C;
            border-radius: 2px;
          }

          .craft-mobile-heading {
            font-family: 'Cormorant Garamond', serif;
            font-size: 25px;
            font-weight: 500;
            color: #141414;
            letter-spacing: 0.02em;
            margin: 0;
            line-height: 1.1;
          }

          .craft-mobile-head-right {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
          }

          .craft-mobile-counter {
            font-family: 'Jost', sans-serif;
            font-size: 11px;
            font-weight: 600;
            letter-spacing: 0.12em;
            color: #7A5C10;
            background: #FAF8F3;
            border: 1px solid rgba(139, 105, 20, 0.24);
            border-radius: 999px;
            padding: 4px 10px;
          }

          .craft-mobile-arrow {
            width: 28px;
            height: 28px;
            border-radius: 999px;
            border: 1px solid rgba(139, 105, 20, 0.24);
            background: #FAF8F4;
            color: #7A5C10;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 15px;
            line-height: 1;
            cursor: pointer;
            padding: 0;
            -webkit-tap-highlight-color: transparent;
            transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
          }

          .craft-mobile-arrow:active {
            background: #8B6914;
            border-color: #8B6914;
            color: #ffffff;
          }

          /* Horizontal scroll-snap cinema carousel with right-edge peek & unclipped shadow */
          .celebrate-right-col {
            display: flex;
            flex-direction: row;
            gap: 12px;
            overflow-x: auto;
            overflow-y: hidden;
            scroll-snap-type: x mandatory;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
            -ms-overflow-style: none;
            margin: 0 -16px;
            padding: 6px 16px 20px;
            scroll-padding-left: 16px;
            scroll-padding-right: 16px;
            min-height: 0;
            height: auto;
          }

          .celebrate-right-col::-webkit-scrollbar {
            display: none;
          }

          .craft-card {
            flex: 0 0 84vw;
            max-width: 340px;
            min-height: 268px;
            padding: 20px;
            border-radius: 20px;
            scroll-snap-align: center;
            border: 1px solid rgba(184, 142, 60, 0.28);
            box-shadow: 0 10px 24px rgba(14, 10, 6, 0.14);
            transform: scale(0.96);
            opacity: 0.85;
            transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),
                        opacity 0.35s ease,
                        border-color 0.35s ease,
                        box-shadow 0.35s ease;
          }

          .craft-card.is-active-mobile {
            transform: scale(1);
            opacity: 1;
            border-color: rgba(223, 177, 91, 0.82);
            box-shadow: 0 14px 28px rgba(12, 8, 5, 0.24), 0 0 0 1px rgba(223, 177, 91, 0.24);
          }

          .craft-card:hover {
            transform: scale(1);
          }

          .craft-card-overlay {
            background: linear-gradient(
              180deg,
              rgba(10, 8, 5, 0.42) 0%,
              rgba(10, 8, 5, 0.08) 36%,
              rgba(10, 8, 5, 0.68) 64%,
              rgba(10, 8, 5, 0.96) 100%
            );
          }

          .craft-card-title {
            font-size: 27px;
            line-height: 1.1;
            letter-spacing: 0.02em;
          }

          .craft-card-desc {
            display: block;
            font-family: 'Jost', sans-serif;
            font-size: 12.5px;
            font-weight: 400;
            line-height: 1.45;
            color: rgba(255, 255, 255, 0.88);
            text-shadow: 0 1px 8px rgba(0, 0, 0, 0.85);
            margin: 6px 0 0 0;
            max-width: 100%;
          }

          /* Slim gold progress track + spacious 2x2 single-line luxury selector */
          .craft-mobile-controls {
            display: flex;
            flex-direction: column;
            gap: 12px;
            margin-top: -4px;
          }

          .craft-mobile-progress {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 6px;
            padding: 0 2px;
          }

          .craft-mobile-progress-seg {
            height: 3px;
            border-radius: 999px;
            background: rgba(139, 105, 20, 0.14);
            transition: background-color 0.28s ease;
          }

          .craft-mobile-progress-seg.active {
            background: linear-gradient(90deg, #9C7A3C 0%, #C9A34E 100%);
          }

          .craft-mobile-pills {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 8px;
          }

          .craft-mobile-pill {
            display: flex;
            flex-direction: row;
            align-items: center;
            justify-content: flex-start;
            gap: 9px;
            padding: 11px 12px;
            border-radius: 12px;
            border: 1px solid rgba(139, 105, 20, 0.16);
            background: #FAF8F4;
            color: #2E271E;
            font-family: 'Jost', sans-serif;
            font-size: 11.5px;
            font-weight: 500;
            line-height: 1.2;
            letter-spacing: 0.01em;
            text-align: left;
            white-space: nowrap;
            overflow: hidden;
            cursor: pointer;
            -webkit-tap-highlight-color: transparent;
            transition: background 0.24s ease, color 0.24s ease, border-color 0.24s ease, box-shadow 0.24s ease;
          }

          .craft-mobile-pill-num {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 22px;
            height: 22px;
            border-radius: 6px;
            background: rgba(139, 105, 20, 0.11);
            font-size: 9.5px;
            font-weight: 700;
            letter-spacing: 0.06em;
            color: #8B6914;
            flex-shrink: 0;
            transition: background-color 0.24s ease, color 0.24s ease;
          }

          .craft-mobile-pill-label {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .craft-mobile-pill.active {
            background: linear-gradient(135deg, #A6843E 0%, #8B6914 100%);
            border-color: #8B6914;
            color: #FFFFFF;
            font-weight: 600;
            box-shadow: 0 8px 20px rgba(139, 105, 20, 0.26);
          }

          .craft-mobile-pill.active .craft-mobile-pill-num {
            background: rgba(255, 255, 255, 0.22);
            color: #FFFFFF;
          }
        }
      `}</style>

      {/* Top tabs (categories from admin) */}
      <div style={{
        padding: '48px 20px 32px',
        textAlign: 'center',
        background: '#ffffff',
      }}>
        <h2 style={{
          fontFamily: "'Cormorant Garamond', serif",
          fontSize: 'clamp(28px, 5vw, 42px)',
          fontWeight: 400,
          color: '#141414',
          letterSpacing: '0.04em',
          margin: '0 0 10px 0',
          textTransform: 'uppercase',
          lineHeight: 1.2,
        }}>
          Celebrate moments with elegance
        </h2>
        <p style={{
          fontFamily: "'Cormorant Garamond', serif",
          fontSize: 'clamp(15px, 2.5vw, 18px)',
          fontStyle: 'italic',
          color: '#8B6914',
          letterSpacing: '0.08em',
          margin: 0,
          lineHeight: 1.5,
        }}>
          A gift that lasts forever
        </p>
      </div>

      <div
        style={{
          borderBottom: '1px solid rgba(20, 20, 20, 0.06)',
          background: '#ffffff',
          position: 'sticky',
          top: 0,
          zIndex: 20,
        }}
      >
        <div className="gift-tabs">
          {loadingCats
            ? Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                style={{
                  width: 120,
                  height: 36,
                  margin: '8px',
                  background: '#f5f5f5',
                  borderRadius: 30,
                  animation: 'pulse 1.4s infinite',
                }}
              />
            ))
            : categories.map((cat) => {
              const isActive = cat.slug === activeSlug;
              const getActiveTabStyle = (slug: string) => {
                const norm = slug.toLowerCase();
                switch (norm) {
                  case 'christmas':
                    return {
                      background: '#a81c1c',
                      borderColor: '#a81c1c',
                      color: '#ffffff',
                      boxShadow: '0 4px 15px rgba(168, 28, 28, 0.35)',
                    };
                  case 'valentines-day':
                    return {
                      background: '#db2777',
                      borderColor: '#db2777',
                      color: '#ffffff',
                      boxShadow: '0 4px 15px rgba(219, 39, 119, 0.35)',
                    };
                  case 'graduation':
                    return {
                      background: '#8b6914',
                      borderColor: '#8b6914',
                      color: '#ffffff',
                      boxShadow: '0 4px 15px rgba(139, 105, 20, 0.35)',
                    };
                  case 'new-year':
                  case 'sinhala-tamil-new-year':
                    return {
                      background: '#c9a14a',
                      borderColor: '#c9a14a',
                      color: '#ffffff',
                      boxShadow: '0 4px 15px rgba(201, 161, 74, 0.35)',
                    };
                  default:
                    return {
                      background: '#1a1209',
                      borderColor: '#1a1209',
                      color: '#ffffff',
                      boxShadow: '0 4px 15px rgba(26, 18, 9, 0.25)',
                    };
                }
              };

              return (
                <button
                  key={cat._id}
                  onClick={() => setActiveSlug(cat.slug)}
                  className={`gift-tab-btn ${isActive ? 'active' : ''}`}
                  style={isActive ? getActiveTabStyle(cat.slug) : {}}
                >
                  <span>{cat.label}</span>
                </button>
              );
            })}
        </div>
      </div>

      {/* 50/50 Dual Showcase: Left = Celebrate Moments Gift Stage, Right = 4 Horological Pillars */}
      <div className="celebrate-dual-container">
        {/* LEFT COLUMN: Celebrate Moments Gift Hero Stage */}
        <div className="celebrate-left-col">
          {activeCat && (
            <HeroStage
              background={background}
              products={products}
              activeIndex={activeIndex}
              setActiveIndex={setActiveIndex}
              categoryLabel={activeCat.label}
              categoryTagline={`Gift Ideas for ${activeCat.label}`}
              categorySlug={activeCat.slug}
              showParticles={isInView}
            />
          )}

          {/* Under stage footer status bar */}
          <div className="celebrate-left-status">
            <span>
              {loadingProds
                ? `Curating ${activeCat?.label || 'Gift'} Timepieces…`
                : products.length === 0 && activeCat
                  ? `Selections for ${activeCat.label} — Coming Soon`
                  : `Featured ${activeCat?.label || 'Gift'} Selections (${products.length})`}
            </span>
            <Link href="/gifts" className="celebrate-left-link">
              Explore Gifts ›
            </Link>
          </div>
        </div>

        {/* RIGHT COLUMN: 4 Pillars of Winsor Watch Craftsmanship */}
        <div className="craft-showcase-wrap">
          {/* Mobile-only luxury header with live slide counter & micro step arrows */}
          <div className="craft-mobile-head">
            <div>
              <p className="craft-mobile-eyebrow">The Winsor Standard</p>
              <h3 className="craft-mobile-heading">Crafted to Endure</h3>
            </div>
            <div className="craft-mobile-head-right">
              <button
                type="button"
                aria-label="Previous highlight"
                className="craft-mobile-arrow"
                onClick={() => scrollToPillar((activePillar - 1 + CRAFTSMANSHIP_PILLARS.length) % CRAFTSMANSHIP_PILLARS.length)}
              >
                ‹
              </button>
              <span className="craft-mobile-counter" aria-live="polite">
                0{activePillar + 1} / 0{CRAFTSMANSHIP_PILLARS.length}
              </span>
              <button
                type="button"
                aria-label="Next highlight"
                className="craft-mobile-arrow"
                onClick={() => scrollToPillar((activePillar + 1) % CRAFTSMANSHIP_PILLARS.length)}
              >
                ›
              </button>
            </div>
          </div>

          <div
            ref={craftTrackRef}
            onScroll={handleCraftScroll}
            onTouchStart={clearProgrammaticLock}
            onPointerDown={clearProgrammaticLock}
            className="celebrate-right-col"
            aria-label="Winsor Watch Craftsmanship Highlights"
          >
            {CRAFTSMANSHIP_PILLARS.map((pillar, idx) => (
              <div
                key={idx}
                onClick={() => scrollToPillar(idx)}
                className={`craft-card group${activePillar === idx ? ' is-active-mobile' : ''}`}
              >
                <Image
                  src={pillar.image}
                  alt={pillar.title}
                  fill
                  sizes="(max-width: 640px) 84vw, (max-width: 1023px) 50vw, 25vw"
                  className="craft-card-img"
                />
                <div className="craft-card-overlay" />
                <div className="craft-card-content">
                  <div className="craft-card-header">
                    <span className="craft-card-num">{pillar.num}</span>
                    <span className="craft-card-badge">{pillar.badge}</span>
                  </div>
                  <div className="craft-card-footer">
                    <div className="craft-card-accent-line" />
                    <h3 className="craft-card-title">{pillar.title}</h3>
                    <p className="craft-card-desc">{pillar.desc}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Mobile-only gold progress bar + spacious 2x2 single-line quick-switch selector */}
          <div className="craft-mobile-controls" role="tablist" aria-label="Select craftsmanship highlight">
            <div className="craft-mobile-progress" aria-hidden="true">
              {CRAFTSMANSHIP_PILLARS.map((pillar, idx) => (
                <span
                  key={pillar.num}
                  className={`craft-mobile-progress-seg${activePillar === idx ? ' active' : ''}`}
                />
              ))}
            </div>
            <div className="craft-mobile-pills">
              {CRAFTSMANSHIP_PILLARS.map((pillar, idx) => {
                const isActive = activePillar === idx;
                return (
                  <button
                    key={pillar.num}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => scrollToPillar(idx)}
                    className={`craft-mobile-pill${isActive ? ' active' : ''}`}
                  >
                    <span className="craft-mobile-pill-num">{pillar.num}</span>
                    <span className="craft-mobile-pill-label">{pillar.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* View All */}
      <div style={{ textAlign: 'center', padding: '32px 20px 64px' }}>
        <Link
          href="/gifts"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '13px 32px',
            border: '1px solid #141414',
            background: 'transparent',
            color: '#141414',
            borderRadius: '4px',
            textDecoration: 'none',
            fontFamily: "'Jost', sans-serif",
            fontSize: '12px',
            fontWeight: 600,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.04)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%)';
            e.currentTarget.style.borderColor = '#8B6914';
            e.currentTarget.style.color = '#FFFFFF';
            e.currentTarget.style.transform = 'translateY(-2px)';
            e.currentTarget.style.boxShadow = '0 8px 24px rgba(139, 105, 20, 0.32)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.borderColor = '#141414';
            e.currentTarget.style.color = '#141414';
            e.currentTarget.style.transform = 'translateY(0)';
            e.currentTarget.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.04)';
          }}
        >
          <span>View All Gift Collections</span>
          <span style={{ fontSize: '13px', transition: 'transform 0.3s ease' }}>→</span>
        </Link>
      </div>
    </section>
  );
}
