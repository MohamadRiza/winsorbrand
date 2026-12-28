'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useCurrency } from '@/app/context/CurrencyContext';
import { showWishlistToast } from '@/components/WinsorToaster';
import { getProductHref } from '@/lib/productUrl';

// ── Types ──────────────────────────────────────────────────────────────────
type SectionKey = 'sports' | 'luxury' | 'limited' | 'new' | 'accessories';

interface CloudinaryAsset { url: string; publicId: string; }
interface ColorVariant { colorName: string; colorHex: string; qty: number; image?: CloudinaryAsset; }

interface WatchProduct {
  _id: string;
  productType?: 'watch' | 'accessory';
  title: string;
  modelNo: string;
  price: number;
  thumbnail: CloudinaryAsset;
  colorVariants: ColorVariant[];
  stickerEnabled: boolean;
  stickerText: string;
  collectionSections: SectionKey[];
  images?: CloudinaryAsset[];
  specifications?: any;
  description?: string;
}

interface Section {
  key: SectionKey;
  label: string;
  heading: string;
  sub: string;
}

// ── Section config ─────────────────────────────────────────────────────────
const SECTIONS: Section[] = [
  { key: 'sports', label: 'Sports', heading: 'Sports Collection', sub: 'Precision engineering for the active lifestyle' },
  { key: 'luxury', label: 'Classic', heading: 'Classic Collection', sub: 'Where style meets timeless design' },
  { key: 'limited', label: 'Limited Edition', heading: 'Limited Edition', sub: 'Exclusive editions crafted in finite numbers' },
  { key: 'new', label: 'New Arrivals', heading: 'New Arrivals Collection', sub: 'The latest masterpieces added to our collection' },
  { key: 'accessories', label: 'Accessories', heading: 'Accessories Collection', sub: 'Signature leather belts, wallets & refined everyday essentials' },
];

// ── Watch Specs Formatter ──────────────────────────────────────────────────
const formatWatchSpecs = (product: WatchProduct) => {
  if (product.specifications) {
    const specs = product.specifications instanceof Map
      ? Object.fromEntries(product.specifications)
      : (typeof product.specifications === 'string'
          ? (() => { try { return JSON.parse(product.specifications); } catch { return {}; } })()
          : product.specifications);

    const isAccessory = product.productType === 'accessory' || product.collectionSections?.includes('accessories');
    if (isAccessory) {
      const accType = specs['Accessory Type'];
      const mat = specs['Material'] || specs['material'];
      const detail = specs['Dimensions'] || specs['Finish'] || specs['Size / Waist Fit'] || specs['Size'];
      const accParts = [mat || accType, detail].filter(Boolean);
      if (accParts.length > 0) {
        return accParts.join(' - ');
      }
    }

    const diameter = specs['Case Size'] || specs['Diameter'] || specs['caseSize'] || specs['diameter'];
    const movement = specs['MovementType'] || specs['Movement'] || specs['movement'];
    const caseMaterial = specs['Case Material'] || specs['Material'] || specs['material'];

    const parts = [diameter, movement, caseMaterial].filter(Boolean);
    if (parts.length > 0) {
      return parts.join(' - ');
    }
  }

  if (product.description) {
    const firstSentence = product.description.split('.')[0]?.trim();
    if (firstSentence) {
      const clean = firstSentence.replace(/^Introducing\s+(the\s+)?/i, '').trim();
      if (clean.length <= 75) {
        return clean;
      }
      const truncated = clean.slice(0, 72);
      const lastSpace = truncated.lastIndexOf(' ');
      return (lastSpace > 30 ? truncated.slice(0, lastSpace) : truncated) + '...';
    }
  }

  if (product.modelNo) {
    return `Model: ${product.modelNo}`;
  }

  return '';
};

// ── Skeleton Card ──────────────────────────────────────────────────────────
function SkeletonCard() {
  return (
    <div className="wn-skel-card" style={{
      flexShrink: 0,
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
      background: '#FFFFFF',
      borderRadius: '10px',
      padding: '20px',
      border: '1px solid rgba(20, 20, 20, 0.08)',
      boxSizing: 'border-box',
    }}>
      <div style={{ aspectRatio: '4/4.2', background: 'rgba(20,20,20,0.04)', borderRadius: '6px', animation: 'wn-pulse 1.5s ease-in-out infinite' }} />
      <div style={{ height: '13px', width: '62%', background: 'rgba(20,20,20,0.045)', borderRadius: '3px', animation: 'wn-pulse 1.5s ease-in-out infinite' }} />
      <div style={{ height: '11px', width: '82%', background: 'rgba(20,20,20,0.035)', borderRadius: '3px', animation: 'wn-pulse 1.5s ease-in-out infinite' }} />
      <div style={{ height: '14px', width: '34%', background: 'rgba(139,105,20,0.08)', borderRadius: '3px', animation: 'wn-pulse 1.5s ease-in-out infinite' }} />
    </div>
  );
}

// ── Dual Layer Cross-Fading Card Image component (Slow Transition) ─────────
function CardImage({ src, alt, cardHovered, priority }: { src: string, alt: string, cardHovered: boolean, priority: boolean, isMobile?: boolean }) {
  const [img1, setImg1] = useState(src);
  const [img2, setImg2] = useState('');
  const [showImg2, setShowImg2] = useState(false);

  useEffect(() => {
    if (src === img1 && !showImg2) return;
    if (src === img2 && showImg2) return;

    if (showImg2) {
      setImg1(src);
      setShowImg2(false);
    } else {
      setImg2(src);
      setShowImg2(true);
    }
  }, [src, img1, img2, showImg2]);

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }}>
      {/* Image Layer 1 */}
      <div
        className="wn-card-img-layer"
        style={{
          position: 'absolute',
          inset: 0,
          opacity: showImg2 ? 0 : 1,
          transition: 'opacity 0.55s ease-in-out',
          zIndex: showImg2 ? 1 : 2,
        }}
      >
        <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: '6px', overflow: 'hidden' }}>
          <Image
            src={img1}
            alt={alt}
            fill
            sizes="(max-width: 768px) 220px, 290px"
            style={{
              objectFit: 'contain',
              transform: cardHovered ? 'scale(1.05)' : 'scale(1)',
              transition: 'transform 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            }}
            priority={priority}
            loading={priority ? 'eager' : 'lazy'}
          />
        </div>
      </div>
      {/* Image Layer 2 — mounted only after user switches image */}
      {img2 && (
        <div
          className="wn-card-img-layer"
          style={{
            position: 'absolute',
            inset: 0,
            opacity: showImg2 ? 1 : 0,
            transition: 'opacity 0.55s ease-in-out',
            zIndex: showImg2 ? 2 : 1,
          }}
        >
          <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: '6px', overflow: 'hidden' }}>
            <Image
              src={img2}
              alt={alt}
              fill
              sizes="(max-width: 768px) 220px, 290px"
              style={{
                objectFit: 'contain',
                transform: cardHovered ? 'scale(1.05)' : 'scale(1)',
                transition: 'transform 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
              }}
              priority={false}
              loading="lazy"
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Watch Card Component ───────────────────────────────────────────────────
function WatchCard({
  product,
  index,
  ratingData,
}: {
  product: WatchProduct;
  index: number;
  ratingData?: { averageRating: number; reviewCount: number };
}) {
  const { convertPrice } = useCurrency();
  const [cardHovered, setCardHovered] = useState(false);
  const [imgIndex, setImgIndex] = useState(0);
  const [isMobile, setIsMobile] = useState(false);
  const [isFav, setIsFav] = useState(false);

  // Compute average rating and count from batched ratings response
  const ratingStats = useMemo(() => {
    if (!ratingData || !ratingData.reviewCount) {
      return { count: 0, average: 0 };
    }
    return {
      count: ratingData.reviewCount,
      average: Math.round(ratingData.averageRating),
    };
  }, [ratingData]);

  // Sync wishlist state
  useEffect(() => {
    const checkWishlist = () => {
      const saved = localStorage.getItem('winsor_wishlist');
      if (saved) {
        try {
          const arr = JSON.parse(saved);
          setIsFav(arr.includes(product._id));
        } catch (e) {
          console.warn(e);
        }
      }
    };
    checkWishlist();
    window.addEventListener('storage', checkWishlist);
    return () => window.removeEventListener('storage', checkWishlist);
  }, [product._id]);

  const toggleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const saved = localStorage.getItem('winsor_wishlist');
    let updated: string[] = [];
    if (saved) {
      try {
        updated = JSON.parse(saved);
      } catch (e) {
        console.warn(e);
      }
    }

    if (isFav) {
      updated = updated.filter(id => id !== product._id);
      showWishlistToast({ added: false, title: product.title, image: product.thumbnail?.url, productId: product._id });
    } else {
      updated = [...updated, product._id];
      showWishlistToast({ added: true, title: product.title, image: product.thumbnail?.url, productId: product._id, price: product.price });
    }

    localStorage.setItem('winsor_wishlist', JSON.stringify(updated));
    setIsFav(!isFav);
    window.dispatchEvent(new Event('storage'));
  };

  // Mobile check
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Compile all unique images for this watch
  const allImages = useMemo(() => {
    const list: string[] = [];
    if (product.thumbnail?.url) {
      list.push(product.thumbnail.url);
    }
    if (Array.isArray(product.images)) {
      product.images.forEach((img) => {
        if (img?.url) list.push(img.url);
      });
    }
    if (Array.isArray(product.colorVariants)) {
      product.colorVariants.forEach((v) => {
        if (v?.image?.url) list.push(v.image.url);
      });
    }
    return list.filter((url, idx, self) => self.indexOf(url) === idx);
  }, [product]);

  // Reset image index on product change
  useEffect(() => {
    setImgIndex(0);
  }, [product]);

  const nextImage = () => {
    setImgIndex((prev) => (prev + 1) % allImages.length);
  };
  const prevImage = () => {
    setImgIndex((prev) => (prev - 1 + allImages.length) % allImages.length);
  };

  // Mobile swipe gestures
  const touchStartX = useRef<number | null>(null);
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const diffX = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;

    if (Math.abs(diffX) > 40) {
      if (diffX < 0) {
        nextImage();
      } else {
        prevImage();
      }
    }
  };

  const formattedSpecs = useMemo(() => formatWatchSpecs(product), [product]);

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        borderRadius: '10px',
        overflow: 'hidden',
        animationDelay: `${Math.min(index * 45, 180)}ms`,
        background: '#FFFFFF',
        transition: 'transform 0.35s cubic-bezier(0.25, 0.46, 0.45, 0.94), box-shadow 0.35s ease, border-color 0.35s ease',
        transform: (!isMobile && cardHovered) ? 'translateY(-4px)' : 'none',
        boxShadow: (!isMobile && cardHovered)
          ? '0 18px 40px rgba(20, 16, 10, 0.08)'
          : '0 4px 16px rgba(20, 16, 10, 0.025)',
        border: '1px solid',
        borderColor: (!isMobile && cardHovered) ? 'rgba(139, 105, 20, 0.42)' : 'rgba(20, 20, 20, 0.08)',
        boxSizing: 'border-box',
      }}
      className="wn-card-fade wn-watch-card"
      onMouseEnter={() => setCardHovered(true)}
      onMouseLeave={() => setCardHovered(false)}
    >
      {/* Subtle Top Signature Gold Hairline Accent on Hover */}
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: '2px',
        background: 'linear-gradient(90deg, #9C7A3C 0%, #8B6914 100%)',
        opacity: (!isMobile && cardHovered) ? 1 : 0,
        transition: 'opacity 0.3s ease',
        zIndex: 5,
        pointerEvents: 'none',
      }} />

      {/* Upper Image Stage (Pure White Seamless Showcase) */}
      <div
        className="wn-watch-stage"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        style={{
          position: 'relative',
          width: '100%',
          background: '#FFFFFF',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Link
          href={getProductHref(product)}
          style={{ position: 'absolute', inset: 0, zIndex: 1 }}
        >
          <CardImage
            src={allImages[imgIndex] || product.thumbnail.url}
            alt={product.title}
            cardHovered={!isMobile && cardHovered}
            priority={false}
          />
        </Link>

        {/* Wishlist Heart Button */}
        <button
          onClick={toggleWishlist}
          style={{
            position: 'absolute',
            top: '12px',
            right: '12px',
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            background: isFav ? '#8B6914' : 'rgba(255, 255, 255, 0.96)',
            border: isFav ? '1px solid #8B6914' : '1px solid rgba(20, 20, 20, 0.09)',
            boxShadow: isFav ? '0 4px 12px rgba(139, 105, 20, 0.25)' : '0 2px 8px rgba(0, 0, 0, 0.04)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            zIndex: 4,
            color: isFav ? '#FFFFFF' : '#141414',
            transition: 'all 0.25s ease',
          }}
          className={`wn-wishlist-btn${isFav ? ' is-fav' : ''}`}
          aria-label="Toggle Wishlist"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill={isFav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8">
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        </button>

        {/* Sticker badge */}
        {product.stickerEnabled && product.stickerText && (
          <div style={{
            position: 'absolute',
            top: '12px',
            left: '12px',
            background: 'linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%)',
            color: '#FFFFFF',
            fontFamily: "'Jost', sans-serif",
            fontSize: '9px',
            fontWeight: 600,
            letterSpacing: '0.14em',
            padding: '4px 10px',
            textTransform: 'uppercase',
            zIndex: 2,
            borderRadius: '3px',
            boxShadow: '0 2px 8px rgba(139, 105, 20, 0.2)',
          }}>
            {product.stickerText}
          </div>
        )}

        {/* Mini-Carousel Arrow Overlays (Desktop ONLY, visible on hover) */}
        {allImages.length > 1 && !isMobile && (
          <div style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0 10px',
            opacity: cardHovered ? 1 : 0,
            transition: 'opacity 0.25s ease',
            zIndex: 3,
            pointerEvents: 'none',
          }}>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                prevImage();
              }}
              style={miniArrowStyle}
              className="wn-mini-arrow"
              aria-label="Previous watch view"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                nextImage();
              }}
              style={miniArrowStyle}
              className="wn-mini-arrow"
              aria-label="Next watch view"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>
        )}

        {/* Thumbnails Swatch Bar (Desktop ONLY, mounted on hover to prevent eager image downloads) */}
        {allImages.length > 1 && !isMobile && cardHovered && (
          <div style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            display: 'flex',
            gap: '6px',
            padding: '8px 14px',
            justifyContent: 'center',
            overflowX: 'auto',
            opacity: cardHovered ? 1 : 0,
            transform: cardHovered ? 'translateY(0)' : 'translateY(6px)',
            transition: 'all 0.25s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            background: 'rgba(255, 255, 255, 0.94)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            borderTop: '1px solid rgba(20, 20, 20, 0.06)',
            zIndex: 4,
            pointerEvents: cardHovered ? 'auto' : 'none',
          }}>
            {allImages.slice(0, 5).map((imgUrl, i) => {
              const isActive = i === imgIndex;
              return (
                <button
                  key={i}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setImgIndex(i);
                  }}
                  style={{
                    width: '32px',
                    height: '32px',
                    flexShrink: 0,
                    border: isActive ? '1.5px solid #8B6914' : '1px solid rgba(20, 20, 20, 0.1)',
                    borderRadius: '4px',
                    background: '#FFFFFF',
                    padding: '2px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'border-color 0.2s ease',
                  }}
                >
                  <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                    <Image
                      src={imgUrl}
                      alt={`${product.title} view ${i + 1}`}
                      fill
                      sizes="32px"
                      style={{ objectFit: 'contain' }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Content Area */}
      <Link href={getProductHref(product)} style={{ textDecoration: 'none' }}>
        <div className="wn-watch-body" style={{
          display: 'flex',
          flexDirection: 'column',
          textAlign: 'left',
          boxSizing: 'border-box',
          background: '#FFFFFF',
          borderTop: '1px solid rgba(20, 20, 20, 0.06)',
        }}>
          {/* Watch Title */}
          <h3 className="wn-watch-title" style={{
            fontFamily: "'Jost', sans-serif",
            fontWeight: 600,
            color: cardHovered ? '#8B6914' : '#141414',
            letterSpacing: '0.07em',
            textTransform: 'uppercase',
            lineHeight: '1.4',
            margin: '0 0 6px 0',
            minHeight: '36px',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            transition: 'color 0.25s ease',
          }}>
            {product.title}
          </h3>

          {/* Specifications subtitle */}
          <p style={{
            fontFamily: "'Jost', sans-serif",
            fontSize: '11.5px',
            fontWeight: 400,
            letterSpacing: '0.02em',
            color: 'rgba(20, 20, 20, 0.54)',
            margin: '0 0 12px 0',
            lineHeight: 1.45,
            minHeight: '33px',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}>
            {formattedSpecs}
          </p>

          {/* Pricing & Rating Row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '12px', borderTop: '1px solid rgba(20, 20, 20, 0.06)' }}>
            <p style={{
              fontFamily: "'Jost', sans-serif",
              fontSize: '14.5px',
              fontWeight: 600,
              color: '#141414',
              margin: 0,
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '0.01em',
            }}>
              {convertPrice(product.price).replace('.00', '')}
            </p>

            {/* Rating Stars - Only displayed if real reviews exist; else subtle view cue */}
            {ratingStats.count > 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <div style={{ display: 'flex', gap: '1px' }}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <span
                      key={i}
                      style={{
                        color: i < ratingStats.average ? '#8B6914' : 'rgba(20,20,20,0.14)',
                        fontSize: '11px',
                        lineHeight: 1
                      }}
                    >
                      ★
                    </span>
                  ))}
                </div>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 500,
                  color: 'rgba(20,20,20,0.45)',
                  fontFamily: "'Jost', sans-serif"
                }}>
                  ({ratingStats.count})
                </span>
              </div>
            ) : (
              <span style={{
                fontSize: '10px',
                fontWeight: 600,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: cardHovered ? '#8B6914' : 'rgba(20, 20, 20, 0.36)',
                transition: 'color 0.25s ease',
              }}>
                Explore →
              </span>
            )}
          </div>
        </div>
      </Link>
    </div>
  );
}

const miniArrowStyle: React.CSSProperties = {
  width: '30px',
  height: '30px',
  borderRadius: '50%',
  border: '1px solid rgba(20, 20, 20, 0.1)',
  background: 'rgba(255, 255, 255, 0.96)',
  color: '#141414',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  boxShadow: '0 4px 12px rgba(20, 16, 10, 0.08)',
  pointerEvents: 'auto',
  transition: 'all 0.2s ease',
};

// ── Main Section Component ─────────────────────────────────────────────────
interface CategoryCard {
  key: SectionKey;
  label: string;
  image: string;
  subLabel: string;
}

const CATEGORIES: CategoryCard[] = [
  { key: 'sports', label: 'SPORTS', image: '/category_HomeS/sport_nobg.webp', subLabel: 'COLLECTION' },
  { key: 'luxury', label: 'CLASSIC', image: '/category_HomeS/classic_nobg.webp', subLabel: 'COLLECTION' },
  { key: 'limited', label: 'LIMITED EDITION', image: '/category_HomeS/limitted_nobg.webp', subLabel: 'COLLECTION' },
  { key: 'new', label: 'NEW ARRIVALS', image: '/category_HomeS/new_arrivals_nobg.webp', subLabel: 'COLLECTION' },
  { key: 'accessories', label: 'ACCESSORIES', image: '/category_HomeS/accessories_nobg_v2.webp', subLabel: 'COLLECTION' },
];

export default function CollectionsSection() {
  const [activeSection, setActiveSection] = useState<SectionKey>('sports');
  const [products, setProducts] = useState<WatchProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [allProducts, setAllProducts] = useState<Partial<Record<SectionKey, WatchProduct[]>>>({});
  const allProductsRef = useRef<Partial<Record<SectionKey, WatchProduct[]>>>({});
  const [ratingsMap, setRatingsMap] = useState<Record<string, { averageRating: number; reviewCount: number }>>({});
  const fallbackProductsRef = useRef<WatchProduct[]>([]);
  const fetchedRatingIdsRef = useRef<Set<string>>(new Set());
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [isMobile, setIsMobile] = useState(false);

  // Mobile check (used only for scroll button step distance)
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Batch fetch ratings once per set of product IDs (replaces N+1 per-card /api/reviews requests)
  const fetchRatingsForProducts = useCallback(async (items: WatchProduct[]) => {
    const missingIds = items
      .map((p) => p._id)
      .filter((id) => Boolean(id) && !fetchedRatingIdsRef.current.has(id));
    if (missingIds.length === 0) return;

    missingIds.forEach((id) => fetchedRatingIdsRef.current.add(id));
    try {
      const res = await fetch(`/api/reviews/ratings?ids=${encodeURIComponent(missingIds.join(','))}`);
      if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return;
      const data = await res.json();
      if (data.success && data.data && typeof data.data === 'object') {
        setRatingsMap((prev) => ({ ...prev, ...data.data }));
      }
    } catch {
      // Non-blocking ratings enhancement
    }
  }, []);

  const fetchSectionProducts = useCallback(async (sectionKey: SectionKey): Promise<WatchProduct[]> => {
    const fallback = fallbackProductsRef.current;
    try {
      const res = await fetch(`/api/products/collections?section=${sectionKey}&limit=10`);
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          if (sectionKey === 'accessories') {
            return data.data;
          }
          if (data.data.length > 0) {
            return data.data;
          }
        }
      }
    } catch {
      // Fall back cleanly below
    }
    if (sectionKey === 'accessories') {
      return [];
    }
    return fallback
      .filter((p) => p.productType !== 'accessory' && !p.collectionSections?.includes('accessories'))
      .slice(0, 10);
  }, []);

  // Fast 1-roundtrip mount fetch: fetch active 'sports' tab + home fallback in parallel,
  // then prefetch remaining tabs quietly in the background after initial paint settles.
  useEffect(() => {
    let cancelled = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;

    const loadInitial = async () => {
      try {
        setLoading(true);
        const [sportsRes, fallbackRes] = await Promise.all([
          fetch('/api/products/collections?section=sports&limit=10'),
          fetch('/api/products?home=true'),
        ]);

        let fallbackList: WatchProduct[] = [];
        if (fallbackRes.ok && fallbackRes.headers.get('content-type')?.includes('application/json')) {
          const fbJson = await fallbackRes.json().catch(() => null);
          if (fbJson?.success && Array.isArray(fbJson.data)) {
            fallbackList = fbJson.data;
          }
        }
        fallbackProductsRef.current = fallbackList;

        let sportsList: WatchProduct[] = fallbackList
          .filter((p) => p.productType !== 'accessory' && !p.collectionSections?.includes('accessories'))
          .slice(0, 10);
        if (sportsRes.ok && sportsRes.headers.get('content-type')?.includes('application/json')) {
          const spJson = await sportsRes.json().catch(() => null);
          if (spJson?.success && Array.isArray(spJson.data) && spJson.data.length > 0) {
            sportsList = spJson.data;
          }
        }

        if (cancelled) return;

        allProductsRef.current = { ...allProductsRef.current, sports: sportsList };
        setAllProducts((prev) => ({ ...prev, sports: sportsList }));
        setProducts(sportsList);
        setLoading(false);

        // Fetch batched ratings for visible Sports cards (1 request instead of 10+)
        fetchRatingsForProducts(sportsList);

        // Prefetch the other 4 tabs quietly in parallel after mobile initial load settles
        idleTimer = setTimeout(async () => {
          if (cancelled) return;
          const remaining: SectionKey[] = ['luxury', 'limited', 'new', 'accessories'];
          const results = await Promise.all(
            remaining.map(async (key) => [key, await fetchSectionProducts(key)] as const)
          );
          if (cancelled) return;
          setAllProducts((prev) => {
            const next = { ...prev };
            for (const [k, list] of results) {
              if (!next[k]) {
                next[k] = list;
                allProductsRef.current[k] = list;
              }
            }
            return next;
          });
        }, 2500);
      } catch (error) {
        console.error('Failed to fetch products', error);
        if (!cancelled) setLoading(false);
      }
    };

    loadInitial();
    return () => {
      cancelled = true;
      if (idleTimer) clearTimeout(idleTimer);
    };
  }, [fetchRatingsForProducts, fetchSectionProducts]);

  // Update products immediately when switching tabs (or fetch on-demand if clicked before prefetch)
  useEffect(() => {
    const cached = allProductsRef.current[activeSection];
    if (cached !== undefined) {
      setProducts(cached);
      setLoading(false);
      fetchRatingsForProducts(cached);
      return;
    }
    if (activeSection === 'sports' && !allProductsRef.current.sports) {
      return; // Initial mount effect handles 'sports'
    }

    let cancelled = false;
    setLoading(true);
    fetchSectionProducts(activeSection).then((list) => {
      if (cancelled) return;
      allProductsRef.current[activeSection] = list;
      setAllProducts((prev) => ({ ...prev, [activeSection]: list }));
      setProducts(list);
      setLoading(false);
      fetchRatingsForProducts(list);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSection, fetchRatingsForProducts, fetchSectionProducts]);

  const scrollRafRef = useRef<number | null>(null);

  // Track scrolling to update progress indicator bar
  const handleScroll = useCallback(() => {
    if (scrollRafRef.current) return;

    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (scrollContainerRef.current) {
        const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
        const maxScroll = scrollWidth - clientWidth;
        const progress = maxScroll > 0 ? (scrollLeft / maxScroll) * 100 : 0;
        setScrollProgress(progress);
      }
    });
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.addEventListener('scroll', handleScroll, { passive: true });
    }
    return () => {
      el?.removeEventListener('scroll', handleScroll);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, [products, handleScroll]);

  // Scroll left/right handlers for product carousel
  const scrollProducts = (direction: 'left' | 'right') => {
    if (scrollContainerRef.current) {
      const scrollAmount = isMobile ? 232 : 306; // card width + gap
      scrollContainerRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const activeSectionObj = SECTIONS.find(s => s.key === activeSection);
  const activeSectionLabel = activeSection === 'sports' ? 'SPORTS'
    : activeSection === 'luxury' ? 'CLASSIC'
      : activeSection === 'limited' ? 'LIMITED EDITION'
        : activeSection === 'new' ? 'NEW ARRIVALS'
          : 'ACCESSORIES';
  const viewAllHref = activeSection === 'accessories' ? '/accessories' : '/collections';

  return (
    <section id="collections" style={{
      background: '#ffffff',
      padding: '0 0 64px',
      fontFamily: "'Jost', sans-serif",
      borderBottom: '1px solid rgba(20, 20, 20, 0.06)',
    }}>
      <style>{`
        @keyframes wn-pulse {
          0%, 100% { opacity:1; }
          50%       { opacity:0.4; }
        }
        .wn-card-fade {
          opacity: 0;
          transform: translateY(16px);
          animation: wn-card-in 0.38s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards;
        }
        @keyframes wn-card-in {
          to { opacity:1; transform:translateY(0); }
        }
        .hide-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .hide-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        .wn-cat-outer {
          margin-top: -90px;
          padding: 0 40px 28px;
          width: 100%;
          box-sizing: border-box;
          position: relative;
          background: transparent;
        }
        .wn-cat-strip {
          display: flex;
          gap: 18px;
          overflow-x: visible;
          scroll-behavior: smooth;
          padding: 0 0 6px;
          justify-content: center;
          align-items: stretch;
          width: 100%;
          box-sizing: border-box;
        }
        .wn-cat-card {
          border-radius: 10px;
          padding: 18px 12px 14px;
          flex: 1 1 0px;
          max-width: 220px;
          min-width: 180px;
          min-height: 210px;
          height: auto;
          transition: all 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94);
        }
        .wn-cat-card.is-active {
          transform: translateY(-4px);
        }
        .wn-cat-img-box {
          width: 100%;
          height: 120px;
          padding: 0 6px;
          box-sizing: border-box;
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          overflow: hidden;
        }
        .wn-cat-meta {
          margin-top: 10px;
          gap: 3px;
        }
        .wn-cat-label {
          font-size: 11.5px;
          letter-spacing: 0.1em;
        }
        .wn-cat-sub {
          font-size: 9px;
        }
        .wn-sec-header {
          padding: 0 80px;
        }
        .wn-sec-title {
          font-size: 30px;
        }
        .wn-sec-sub {
          font-size: 13px;
        }
        .wn-carousel-track {
          display: flex;
          gap: 16px;
          overflow-x: auto;
          padding: 0 80px;
          scroll-behavior: smooth;
          -webkit-overflow-scrolling: touch;
          scroll-padding-left: 24px;
          scroll-padding-right: 24px;
        }
        .wn-watch-card,
        .wn-skel-card {
          width: 290px;
          min-width: 290px;
          max-width: 290px;
        }
        .wn-watch-stage {
          height: 276px;
        }
        .wn-card-img-layer {
          padding: 22px;
        }
        .wn-watch-body {
          padding: 18px 22px 22px;
        }
        .wn-watch-title {
          font-size: 13px;
        }
        @media (max-width: 768px) {
          .wn-card-fade {
            animation: none !important;
            opacity: 1 !important;
            transform: none !important;
          }
          .wn-cat-outer {
            margin-top: -24px;
            padding: 0 12px 12px;
          }
          .wn-cat-strip {
            gap: 8px;
            overflow-x: auto;
            padding: 0 8px 6px;
            justify-content: flex-start;
          }
          .wn-cat-card {
            border-radius: 8px;
            padding: 8px 4px 7px;
            flex: 0 0 92px;
            max-width: 92px;
            min-width: 92px;
            min-height: 118px;
            height: 118px;
          }
          .wn-cat-card.is-active {
            transform: none;
          }
          .wn-cat-img-box {
            height: 62px;
          }
          .wn-cat-meta {
            margin-top: 4px;
            gap: 1px;
          }
          .wn-cat-label {
            font-size: 8.5px;
            letter-spacing: 0.03em;
          }
          .wn-cat-sub {
            font-size: 7px;
          }
          .wn-sec-header {
            padding: 0 16px;
          }
          .wn-sec-title {
            font-size: 22px;
          }
          .wn-sec-sub {
            font-size: 12px;
          }
          .wn-carousel-track {
            gap: 12px;
            padding: 0 16px;
            scroll-padding-left: 16px;
            scroll-padding-right: 16px;
          }
          .wn-watch-card,
          .wn-skel-card {
            width: 224px;
            min-width: 224px;
            max-width: 224px;
          }
          .wn-watch-stage {
            height: 210px;
          }
          .wn-card-img-layer {
            padding: 14px;
          }
          .wn-watch-body {
            padding: 14px 15px 18px;
          }
          .wn-watch-title {
            font-size: 12.5px;
          }
        }
        .wn-cat-card:hover {
          background: #ffffff !important;
          border-color: rgba(139, 105, 20, 0.45) !important;
          box-shadow: 0 12px 28px rgba(20, 16, 10, 0.07) !important;
          transform: translateY(-4px) !important;
        }
        .wn-cat-card:hover .wn-cat-img {
          transform: scale(1.06) !important;
        }
        .wn-wishlist-btn:hover {
          transform: scale(1.06) !important;
          background: #FAF8F4 !important;
          color: #8B6914 !important;
          border-color: rgba(139, 105, 20, 0.5) !important;
        }
        .wn-wishlist-btn.is-fav:hover {
          background: #684E0D !important;
          color: #ffffff !important;
          border-color: #684E0D !important;
        }
        .wn-mini-arrow:hover {
          border-color: #8B6914 !important;
          color: #8B6914 !important;
          background: #FAF8F4 !important;
          transform: scale(1.06);
        }
      `}</style>

      <div style={{ maxWidth: '1400px', margin: '0 auto', position: 'relative', zIndex: 30 }}>

        {/* Category Cards Selector Grid - Floating Over Hero Section */}
        <div className="wn-cat-outer">
          <div className="wn-cat-strip hide-scrollbar">
            {CATEGORIES.map((cat) => {
              const isActive = activeSection === cat.key;
              return (
                <button
                  key={cat.key}
                  onClick={() => setActiveSection(cat.key)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: isActive
                      ? '#ffffff'
                      : 'rgba(255, 255, 255, 0.96)',
                    backdropFilter: 'blur(16px)',
                    WebkitBackdropFilter: 'blur(16px)',
                    border: isActive ? '1.5px solid #8B6914' : '1px solid rgba(20, 20, 20, 0.08)',
                    boxShadow: isActive
                      ? '0 12px 30px rgba(139, 105, 20, 0.12)'
                      : '0 4px 16px rgba(20, 16, 10, 0.04)',
                    cursor: 'pointer',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                  className={`wn-cat-card${isActive ? ' is-active' : ''}`}
                >
                  {/* Watch Image Area */}
                  <span className="wn-cat-img-box">
                    <Image
                      src={cat.image}
                      alt={cat.label}
                      width={160}
                      height={120}
                      sizes="(max-width: 768px) 84px, 160px"
                      style={{
                        maxHeight: '100%',
                        maxWidth: '100%',
                        width: 'auto',
                        height: 'auto',
                        objectFit: 'contain',
                        transform: isActive ? 'scale(1.06)' : 'scale(1)',
                        transition: 'transform 0.4s ease',
                      }}
                      className="wn-cat-img"
                    />
                  </span>

                  {/* Card Titles Inside at Bottom */}
                  <span className="wn-cat-meta" style={{
                    textAlign: 'center',
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                  }}>
                    <span className="wn-cat-label" style={{
                      display: 'block',
                      fontFamily: "'Jost', sans-serif",
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      color: isActive ? '#141414' : 'rgba(20, 20, 20, 0.75)',
                      transition: 'color 0.3s ease',
                      lineHeight: 1.15,
                    }}>
                      {cat.label}
                    </span>
                    <span className="wn-cat-sub" style={{
                      display: 'block',
                      fontFamily: "'Jost', sans-serif",
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      letterSpacing: '0.12em',
                      color: isActive ? '#8B6914' : 'rgba(20, 20, 20, 0.45)',
                      transition: 'color 0.3s ease',
                    }}>
                      {cat.subLabel}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section Header */}
        <div className="wn-sec-header" style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          marginBottom: '26px',
          marginTop: '24px',
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <h2 className="wn-sec-title" style={{
                fontFamily: "'Cormorant Garamond', serif",
                fontWeight: 500,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#141414',
                margin: 0
              }}>
                {activeSectionLabel}
              </h2>
              <div style={{ width: '32px', height: '1px', background: '#8B6914', opacity: 0.7 }} />
            </div>
            {activeSectionObj?.sub && (
              <p className="wn-sec-sub" style={{
                fontFamily: "'Jost', sans-serif",
                color: 'rgba(20, 20, 20, 0.52)',
                margin: '4px 0 0',
                letterSpacing: '0.015em',
              }}>
                {activeSectionObj.sub}
              </p>
            )}
          </div>
          <Link href={viewAllHref} style={{
            fontFamily: "'Jost', sans-serif",
            fontSize: '11px',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.12em',
            color: '#141414',
            textDecoration: 'none',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
            paddingBottom: '4px',
          }}>
            View All <span style={{ fontSize: '12px', color: '#8B6914' }}>→</span>
          </Link>
        </div>

        {/* Horizontal Carousel */}
        <div style={{
          position: 'relative',
          background: '#ffffff',
          padding: '10px 0 24px',
        }}>
          {/* Scroll Container */}
          <div
            ref={scrollContainerRef}
            className="wn-carousel-track hide-scrollbar"
          >
            {loading
              ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
              : (products && products.length > 0 ? (
                products.map((p, i) => (
                  <WatchCard key={p._id} product={p} index={i} ratingData={ratingsMap[p._id]} />
                ))
              ) : activeSection === 'accessories' ? (
                <div style={{
                  width: '100%',
                  background: '#FAF8F4',
                  border: '1px solid rgba(139, 105, 20, 0.22)',
                  borderRadius: '14px',
                  padding: isMobile ? '20px' : '26px 32px',
                  display: 'flex',
                  flexDirection: isMobile ? 'column' : 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: isMobile ? '18px' : '32px',
                  boxSizing: 'border-box',
                }}>
                  <div style={{
                    position: 'relative',
                    width: isMobile ? '100%' : '280px',
                    aspectRatio: '16 / 9',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    border: '1px solid rgba(20, 20, 20, 0.1)',
                    flexShrink: 0,
                  }}>
                    <Image
                      src="/accessories_hero_v3.webp"
                      alt="Winsor Leather Belts and Wallets"
                      fill
                      sizes="(max-width: 768px) 100vw, 280px"
                      style={{ objectFit: 'cover' }}
                    />
                  </div>
                  <div style={{ flex: 1, textAlign: isMobile ? 'center' : 'left' }}>
                    <span style={{
                      display: 'inline-block',
                      fontSize: '10px',
                      fontWeight: 600,
                      letterSpacing: '0.2em',
                      textTransform: 'uppercase',
                      color: '#8B6914',
                      marginBottom: '6px',
                    }}>
                      WINSOR LEATHER &amp; LIFESTYLE
                    </span>
                    <h3 style={{
                      fontFamily: "'Cormorant Garamond', serif",
                      fontSize: isMobile ? '22px' : '26px',
                      fontWeight: 500,
                      color: '#141414',
                      margin: '0 0 6px',
                    }}>
                      Belts, Wallets &amp; Refined Essentials
                    </h3>
                    <p style={{
                      fontFamily: "'Jost', sans-serif",
                      fontSize: '13px',
                      color: 'rgba(20, 20, 20, 0.62)',
                      margin: 0,
                      lineHeight: 1.6,
                      maxWidth: '520px',
                    }}>
                      Explore full-grain leather dress belts, compact &amp; executive long wallets, and horological care essentials built to pair with your Winsor timepiece.
                    </p>
                  </div>
                  <Link
                    href="/accessories"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '12px 24px',
                      background: 'linear-gradient(135deg, #A6843E 0%, #8B6914 100%)',
                      color: '#ffffff',
                      borderRadius: '6px',
                      textDecoration: 'none',
                      fontSize: '11px',
                      fontWeight: 600,
                      letterSpacing: '0.16em',
                      textTransform: 'uppercase',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      boxShadow: '0 8px 20px rgba(139, 105, 20, 0.22)',
                    }}
                  >
                    Explore Accessories <span>→</span>
                  </Link>
                </div>
              ) : (
                <div style={{
                  padding: '40px 16px',
                  width: '100%',
                  textAlign: 'center',
                  fontFamily: "'Jost', sans-serif",
                  fontSize: '13px',
                  color: 'rgba(20,20,20,0.52)'
                }}>
                  No timepieces found in this collection.
                </div>
              ))
            }
          </div>
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          maxWidth: '1400px',
          margin: '24px auto 0',
          padding: '0 80px',
        }} className="desktop-only">
          {/* Scroll progress line */}
          <div style={{
            flexGrow: 1,
            height: '2px',
            background: 'rgba(20, 20, 20, 0.08)',
            position: 'relative',
            marginRight: '40px',
          }}>
            <div style={{
              position: 'absolute',
              top: 0,
              left: `${(scrollProgress / 100) * 80}%`,
              width: '20%',
              height: '100%',
              background: '#8B6914',
              transition: 'left 0.1s ease-out',
            }} />
          </div>

          {/* Navigation Arrows */}
          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => scrollProducts('left')}
              aria-label="Scroll left"
              style={bottomArrowStyle}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#8B6914';
                e.currentTarget.style.background = '#8B6914';
                e.currentTarget.style.color = '#ffffff';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'rgba(20, 20, 20, 0.12)';
                e.currentTarget.style.background = '#ffffff';
                e.currentTarget.style.color = '#141414';
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <button
              onClick={() => scrollProducts('right')}
              aria-label="Scroll right"
              style={bottomArrowStyle}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#8B6914';
                e.currentTarget.style.background = '#8B6914';
                e.currentTarget.style.color = '#ffffff';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'rgba(20, 20, 20, 0.12)';
                e.currentTarget.style.background = '#ffffff';
                e.currentTarget.style.color = '#141414';
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>
        </div>

      </div>

      {/* Mobile Styles */}
      <style>{`
        @media (max-width: 768px) {
          .desktop-only {
            display: none !important;
          }
          .mobile-tab-arrow {
            display: none !important;
          }
        }
      `}</style>
    </section>
  );
}

const bottomArrowStyle: React.CSSProperties = {
  width: '40px',
  height: '40px',
  borderRadius: '50%',
  border: '1px solid rgba(20, 20, 20, 0.12)',
  background: '#ffffff',
  color: '#141414',
  fontSize: '18px',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'all 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
  outline: 'none',
};