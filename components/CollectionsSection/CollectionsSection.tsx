'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useCurrency } from '@/app/context/CurrencyContext';
import { showWishlistToast } from '@/components/WinsorToaster';

// ── Types ──────────────────────────────────────────────────────────────────
type SectionKey = 'sports' | 'luxury' | 'limited' | 'new' | 'ladies';

interface CloudinaryAsset { url: string; publicId: string; }
interface ColorVariant { colorName: string; colorHex: string; qty: number; image?: CloudinaryAsset; }

interface WatchProduct {
  _id: string;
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
  { key: 'ladies', label: 'Ladies', heading: 'Ladies Collection', sub: 'Timeless luxury for her' },
];

// ── Watch Specs Formatter ──────────────────────────────────────────────────
const formatWatchSpecs = (product: WatchProduct) => {
  if (product.specifications) {
    const specs = product.specifications instanceof Map
      ? Object.fromEntries(product.specifications)
      : (typeof product.specifications === 'string'
          ? (() => { try { return JSON.parse(product.specifications); } catch { return {}; } })()
          : product.specifications);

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
    <div style={{
      minWidth: '220px',
      maxWidth: '290px',
      width: '290px',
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
function CardImage({ src, alt, cardHovered, priority, isMobile }: { src: string, alt: string, cardHovered: boolean, priority: boolean, isMobile: boolean }) {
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

  const padSize = isMobile ? '14px' : '22px';

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#FFFFFF' }}>
      {/* Image Layer 1 */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: showImg2 ? 0 : 1,
          transition: 'opacity 0.55s ease-in-out',
          zIndex: showImg2 ? 1 : 2,
          padding: padSize,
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
          />
        </div>
      </div>
      {/* Image Layer 2 */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: showImg2 ? 1 : 0,
          transition: 'opacity 0.55s ease-in-out',
          zIndex: showImg2 ? 2 : 1,
          padding: padSize,
        }}
      >
        <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: '6px', overflow: 'hidden' }}>
          <Image
            src={img2 || src}
            alt={alt}
            fill
            sizes="(max-width: 768px) 220px, 290px"
            style={{
              objectFit: 'contain',
              transform: cardHovered ? 'scale(1.05)' : 'scale(1)',
              transition: 'transform 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
            }}
            priority={false}
          />
        </div>
      </div>
    </div>
  );
}

// ── Watch Card Component ───────────────────────────────────────────────────
function WatchCard({ product, index }: { product: WatchProduct; index: number }) {
  const { convertPrice } = useCurrency();
  const [cardHovered, setCardHovered] = useState(false);
  const [imgIndex, setImgIndex] = useState(0);
  const [isMobile, setIsMobile] = useState(false);
  const [isFav, setIsFav] = useState(false);
  const [reviews, setReviews] = useState<any[]>([]);

  // Fetch reviews for this product
  useEffect(() => {
    let active = true;
    fetch(`/api/reviews?productId=${product._id}`)
      .then(res => (res.ok && res.headers.get('content-type')?.includes('application/json') ? res.json() : { success: false, data: [] }))
      .then(data => {
        if (active && data.success) {
          setReviews(data.data || []);
        }
      })
      .catch(err => console.error(err));
    return () => {
      active = false;
    };
  }, [product._id]);

  // Compute average rating and count (only real reviews)
  const ratingStats = useMemo(() => {
    if (!reviews || reviews.length === 0) {
      return { count: 0, average: 0 };
    }
    const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
    return {
      count: reviews.length,
      average: Math.round(sum / reviews.length),
    };
  }, [reviews]);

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

  const cardWidth = isMobile ? '224px' : '290px';

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: cardWidth,
        minWidth: cardWidth,
        maxWidth: cardWidth,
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
      className="wn-card-fade"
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
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        style={{
          position: 'relative',
          width: '100%',
          height: isMobile ? '210px' : '276px',
          background: '#FFFFFF',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Link
          href={`/collections/${product._id}`}
          style={{ position: 'absolute', inset: 0, zIndex: 1 }}
        >
          <CardImage
            src={allImages[imgIndex] || product.thumbnail.url}
            alt={product.title}
            cardHovered={!isMobile && cardHovered}
            priority={index < 4}
            isMobile={isMobile}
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

        {/* Thumbnails Swatch Bar (Desktop ONLY, floats cleanly inside white stage bottom without layout shift) */}
        {allImages.length > 1 && !isMobile && (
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
      <Link href={`/collections/${product._id}`} style={{ textDecoration: 'none' }}>
        <div style={{
          padding: isMobile ? '14px 15px 18px' : '18px 22px 22px',
          display: 'flex',
          flexDirection: 'column',
          textAlign: 'left',
          boxSizing: 'border-box',
          background: '#FFFFFF',
          borderTop: '1px solid rgba(20, 20, 20, 0.06)',
        }}>
          {/* Watch Title */}
          <h3 style={{
            fontFamily: "'Jost', sans-serif",
            fontSize: isMobile ? '12.5px' : '13px',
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
  { key: 'ladies', label: 'LADIES', image: '/category_HomeS/ladies_nobg.webp', subLabel: 'COLLECTION' },
];

export default function CollectionsSection() {
  const [activeSection, setActiveSection] = useState<SectionKey>('sports');
  const [products, setProducts] = useState<WatchProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [allProducts, setAllProducts] = useState<Record<SectionKey, WatchProduct[]>>({} as Record<SectionKey, WatchProduct[]>);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [isMobile, setIsMobile] = useState(false);

  // Mobile check
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth <= 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Fetch all products for all sections on mount
  useEffect(() => {
    const fetchAllProducts = async () => {
      try {
        setLoading(true);
        const productsData: Record<SectionKey, WatchProduct[]> = {} as Record<SectionKey, WatchProduct[]>;

        // Fetch fallback products if any section ends up empty (only products marked for homepage)
        const fallbackRes = await fetch('/api/products?home=true');
        let fallbackProducts: any[] = [];
        if (fallbackRes.ok && fallbackRes.headers.get('content-type')?.includes('application/json')) {
          const fallbackData = await fallbackRes.json();
          if (fallbackData.success && Array.isArray(fallbackData.data)) {
            fallbackProducts = fallbackData.data;
          }
        }

        for (const section of SECTIONS) {
          if (section.key === 'ladies') {
            const res = await fetch(`/api/products?home=true`);
            if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
              productsData[section.key] = fallbackProducts.slice(0, 10);
              continue;
            }
            const data = await res.json();
            if (data.success && Array.isArray(data.data)) {
              const ladiesWatches = data.data.filter((p: any) => {
                const specs = p.specifications instanceof Map
                  ? Object.fromEntries(p.specifications)
                  : (p.specifications || {});

                const genderKey = Object.keys(specs).find(k => k.toLowerCase() === 'gender');
                if (genderKey) {
                  const val = String(specs[genderKey]).toLowerCase();
                  if (val.includes('lady') || val.includes('women') || val.includes('female') || val.includes('ladies')) {
                    return true;
                  }
                }

                const titleLower = (p.title || '').toLowerCase();
                const descLower = (p.description || '').toLowerCase();

                return titleLower.includes('women') ||
                  titleLower.includes('ladies') ||
                  titleLower.includes('lady') ||
                  descLower.includes('women') ||
                  descLower.includes('ladies') ||
                  descLower.includes('lady');
              });
              productsData[section.key] = ladiesWatches.length > 0 ? ladiesWatches.slice(0, 10) : fallbackProducts.slice(0, 10);
            } else {
              productsData[section.key] = fallbackProducts.slice(0, 10);
            }
          } else {
            const res = await fetch(`/api/products/collections?section=${section.key}&limit=10`);
            if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
              productsData[section.key] = fallbackProducts.slice(0, 10);
              continue;
            }
            const data = await res.json();
            if (data.success && Array.isArray(data.data) && data.data.length > 0) {
              productsData[section.key] = data.data;
            } else {
              productsData[section.key] = fallbackProducts.slice(0, 10);
            }
          }
        }

        setAllProducts(productsData);
        setProducts(productsData['sports'] || fallbackProducts.slice(0, 10));
      } catch (error) {
        console.error('Failed to fetch products', error);
      } finally {
        setLoading(false);
      }
    };

    fetchAllProducts();
  }, []);

  // Update products when active section changes
  useEffect(() => {
    if (allProducts[activeSection]) {
      setProducts(allProducts[activeSection]);
    }
  }, [activeSection, allProducts]);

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
          : 'LADIES';

  const wrapperPadding = isMobile ? '0 16px' : '0 80px';
  const cardGap = isMobile ? '12px' : '16px';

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
        @media (max-width: 768px) {
          .wn-card-fade {
            animation: none !important;
            opacity: 1 !important;
            transform: none !important;
          }
        }
        .wn-cat-card {
          transition: all 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94);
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
        <div style={{
          marginTop: isMobile ? '-24px' : '-90px',
          padding: isMobile ? '0 12px 12px' : '0 40px 28px',
          width: '100%',
          boxSizing: 'border-box',
          position: 'relative',
          background: 'transparent',
        }}>
          <div
            style={{
              display: 'flex',
              gap: isMobile ? '8px' : '18px',
              overflowX: isMobile ? 'auto' : 'visible',
              scrollBehavior: 'smooth',
              paddingBottom: isMobile ? '6px' : '6px',
              paddingLeft: isMobile ? '8px' : '0',
              paddingRight: isMobile ? '8px' : '0',
              justifyContent: isMobile ? 'flex-start' : 'center',
              alignItems: 'stretch',
              width: '100%',
              boxSizing: 'border-box',
            }}
            className="hide-scrollbar"
          >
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
                    borderRadius: isMobile ? '8px' : '10px',
                    border: isActive ? '1.5px solid #8B6914' : '1px solid rgba(20, 20, 20, 0.08)',
                    boxShadow: isActive
                      ? '0 12px 30px rgba(139, 105, 20, 0.12)'
                      : '0 4px 16px rgba(20, 16, 10, 0.04)',
                    padding: isMobile ? '8px 4px 7px' : '18px 12px 14px',
                    cursor: 'pointer',
                    outline: 'none',
                    flex: isMobile ? '0 0 92px' : '1 1 0px',
                    maxWidth: isMobile ? '92px' : '220px',
                    minWidth: isMobile ? '92px' : '180px',
                    minHeight: isMobile ? '118px' : '210px',
                    height: isMobile ? '118px' : 'auto',
                    boxSizing: 'border-box',
                    transition: 'all 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94)',
                    transform: (!isMobile && isActive) ? 'translateY(-4px)' : 'none',
                  }}
                  className="wn-cat-card"
                >
                  {/* Watch Image Area */}
                  <span style={{
                    width: '100%',
                    height: isMobile ? '62px' : '120px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                    overflow: 'hidden',
                  }}>
                    <Image
                      src={cat.image}
                      alt={cat.label}
                      width={isMobile ? 80 : 160}
                      height={isMobile ? 62 : 120}
                      style={{
                        maxHeight: '100%',
                        maxWidth: '100%',
                        objectFit: 'contain',
                        transform: isActive ? 'scale(1.06)' : 'scale(1)',
                        transition: 'transform 0.4s ease',
                      }}
                      className="wn-cat-img"
                    />
                  </span>

                  {/* Card Titles Inside at Bottom */}
                  <span style={{
                    marginTop: isMobile ? '4px' : '10px',
                    textAlign: 'center',
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: isMobile ? '1px' : '3px',
                  }}>
                    <span style={{
                      display: 'block',
                      fontFamily: "'Jost', sans-serif",
                      fontSize: isMobile ? '8.5px' : '11.5px',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      letterSpacing: isMobile ? '0.03em' : '0.1em',
                      color: isActive ? '#141414' : 'rgba(20, 20, 20, 0.75)',
                      transition: 'color 0.3s ease',
                      lineHeight: 1.15,
                    }}>
                      {cat.label}
                    </span>
                    <span style={{
                      display: 'block',
                      fontFamily: "'Jost', sans-serif",
                      fontSize: isMobile ? '7px' : '9px',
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
        <div style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          padding: isMobile ? '0 16px' : '0 80px',
          marginBottom: '26px',
          marginTop: '24px',
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <h2 style={{
                fontFamily: "'Cormorant Garamond', serif",
                fontSize: isMobile ? '22px' : '30px',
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
              <p style={{
                fontFamily: "'Jost', sans-serif",
                fontSize: isMobile ? '12px' : '13px',
                color: 'rgba(20, 20, 20, 0.52)',
                margin: '4px 0 0',
                letterSpacing: '0.015em',
              }}>
                {activeSectionObj.sub}
              </p>
            )}
          </div>
          <Link href="/collections" style={{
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
            style={{
              display: 'flex',
              gap: cardGap,
              overflowX: 'auto',
              padding: wrapperPadding,
              scrollBehavior: 'smooth',
              WebkitOverflowScrolling: 'touch',
              scrollPaddingLeft: isMobile ? '16px' : '24px',
              scrollPaddingRight: isMobile ? '16px' : '24px',
            }}
            className="hide-scrollbar"
          >
            {loading
              ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
              : (products && products.length > 0 ? (
                products.map((p, i) => (
                  <WatchCard key={p._id} product={p} index={i} />
                ))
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