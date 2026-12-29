'use client';

import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCurrency } from '@/app/context/CurrencyContext';
import { useCart } from '@/app/context/CartContext';
import { IProduct } from '@/types';
import NewsletterCard from '@/components/NewsletterCard';
import ProductCard from '@/components/ProductCard';
import ProductCardSkeletonGrid from '@/components/ProductCardSkeletonGrid';
import WinsorLoader from '@/components/WinsorLoader';
import { showWishlistToast } from '@/components/WinsorToaster';
import { getProductHref } from '@/lib/productUrl';

type AccessoryTypeFilter = 'all' | 'belts' | 'wallets' | 'straps' | 'essentials';
type AccessoryAudienceFilter = 'all' | 'him' | 'her' | 'unisex';

// Optimized Winsor Accessories hero film (H.264 faststart primary 1.36 MB + VP9 WebM fallback 1.59 MB + 56 KB first-frame poster)
const ACCESSORIES_HERO_VIDEO_MP4 = '/winsor_accessories_vid.mp4';
const ACCESSORIES_HERO_VIDEO_WEBM = '/winsor_accessories_vid.webm';
const ACCESSORIES_HERO_POSTER_URL = '/accessories_hero_poster.webp';

const ACCESSORY_KEYWORDS = [
  'belt',
  'wallet',
  'cardholder',
  'card holder',
  'bifold',
  'strap',
  'watch band',
  'cufflink',
  'keychain',
  'pouch',
  'watch box',
  'watch roll',
  'winder',
  'bracelet',
  'sunglass',
  'perfume',
  'diary',
  'pen',
  'accessory',
  'accessories',
];

const UPCOMING_PILLARS = [
  {
    num: '01',
    title: 'Leather Belts',
    tag: 'FULL-GRAIN LEATHER',
    desc: 'Reversible & classic dress belts finished with brushed gold and steel buckles.',
  },
  {
    num: '02',
    title: 'Bifold Wallets',
    tag: 'SAFFIANO & CALFSKIN',
    desc: 'Slim silhouette billfolds stitched for everyday refinement and durability.',
  },
  {
    num: '03',
    title: 'Cardholders',
    tag: 'MINIMALIST CARRY',
    desc: 'Ultra-thin pocket card cases tailored for effortless modern carry.',
  },
  {
    num: '04',
    title: 'Straps & Care',
    tag: 'HOROLOGICAL ESSENTIALS',
    desc: 'Interchangeable watch straps, travel pouches, and timepiece care kits.',
  },
];

function isAccessoryProduct(p: IProduct): boolean {
  if (p.productType === 'accessory') return true;
  if (p.collectionSections?.includes('accessories')) return true;
  const haystack = `${p.title || ''} ${p.description || ''} ${p.stickerText || ''}`.toLowerCase();
  // Exclude items that are clearly watches unless explicitly tagged in `accessories`
  if (/\bwatch(es)?\b|\bchronograph\b|\btimepiece\b/.test(haystack) && !/\bstrap\b|\bbox\b|\broll\b|\bpouch\b|\bwinder\b/.test(haystack)) {
    return false;
  }
  return ACCESSORY_KEYWORDS.some((kw) => haystack.includes(kw));
}

function matchesAccessorySubType(p: IProduct, type: AccessoryTypeFilter): boolean {
  if (type === 'all') return true;
  const cat = (p.accessoryCategory || '').toLowerCase();
  if (cat) {
    if (type === 'belts') return cat === 'belts';
    if (type === 'wallets') return cat === 'wallets' || cat === 'cardholders';
    if (type === 'straps') return cat === 'straps';
    if (type === 'essentials') return cat === 'essentials';
  }
  const haystack = `${p.title || ''} ${p.description || ''} ${p.stickerText || ''} ${p.specifications?.['Accessory Type'] || ''}`.toLowerCase();
  if (type === 'belts') {
    return /\bbelt(s)?\b|\bbuckle\b/.test(haystack);
  }
  if (type === 'wallets') {
    return /\bwallet(s)?\b|\bcard\s?holder(s)?\b|\bbifold\b|\bbillfold\b|\bpurse\b/.test(haystack);
  }
  if (type === 'straps') {
    return /\bstrap(s)?\b|\bband\b|\bpouch\b|\broll\b|\bbox\b|\bwinder\b|\bcase\b|\bcare\b/.test(haystack);
  }
  // essentials: anything in accessories that isn't belts/wallets/straps
  return (
    !matchesAccessorySubType(p, 'belts') &&
    !matchesAccessorySubType(p, 'wallets') &&
    !matchesAccessorySubType(p, 'straps')
  );
}

function getAccessoryAudience(p: IProduct): 'him' | 'her' | 'unisex' {
  const specs = p.specifications || {};
  for (const key of Object.keys(specs)) {
    if (key.toLowerCase() === 'gender') {
      const val = String(specs[key] || '').toLowerCase();
      if (/\b(ladies|lady|women|woman|female|her)\b/.test(val)) return 'her';
      if (/\b(gents|gent|men|man|male|him)\b/.test(val)) return 'him';
      if (/\b(unisex|both)\b/.test(val)) return 'unisex';
    }
  }
  const haystack = `${p.title || ''} ${p.description || ''} ${p.stickerText || ''}`.toLowerCase();
  if (/\b(ladies|women|woman|for her|clutch|handbag|purse)\b/.test(haystack)) return 'her';
  if (/\b(gents|men's|mens|for him|gentleman)\b/.test(haystack)) return 'him';
  return 'unisex';
}

function matchesAccessoryAudience(p: IProduct, audience: AccessoryAudienceFilter): boolean {
  if (audience === 'all') return true;
  const itemAudience = getAccessoryAudience(p);
  if (audience === 'him') return itemAudience === 'him' || itemAudience === 'unisex';
  if (audience === 'her') return itemAudience === 'her' || itemAudience === 'unisex';
  return itemAudience === 'unisex';
}

function AccessoriesCollectionContent() {
  const { convertPrice } = useCurrency();
  const { addToCart } = useCart();
  const searchParams = useSearchParams();

  const initialTypeParam = (searchParams.get('type') || 'all').toLowerCase();
  const validInitialType: AccessoryTypeFilter =
    initialTypeParam === 'belts' ||
    initialTypeParam === 'wallets' ||
    initialTypeParam === 'straps' ||
    initialTypeParam === 'essentials'
      ? initialTypeParam
      : 'all';

  const initialForParam = (searchParams.get('for') || searchParams.get('gender') || 'all').toLowerCase();
  const validInitialAudience: AccessoryAudienceFilter =
    initialForParam === 'him' || initialForParam === 'men' || initialForParam === 'gents'
      ? 'him'
      : initialForParam === 'her' || initialForParam === 'women' || initialForParam === 'ladies'
        ? 'her'
        : initialForParam === 'unisex'
          ? 'unisex'
          : 'all';

  const PAGE_SIZE = 50;
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedType, setSelectedType] = useState<AccessoryTypeFilter>(validInitialType);
  const [selectedAudience, setSelectedAudience] = useState<AccessoryAudienceFilter>(validInitialAudience);
  const [priceSort, setPriceSort] = useState<'none' | 'low-to-high' | 'high-to-low'>('none');
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [isMuted, setIsMuted] = useState(true);
  const [isFilmModalOpen, setIsFilmModalOpen] = useState(false);
  const heroSectionRef = useRef<HTMLElement | null>(null);
  const heroVideoRef = useRef<HTMLVideoElement | null>(null);
  const isHeroVisibleRef = useRef(true);

  useEffect(() => {
    const video = heroVideoRef.current;
    if (!video) return;
    video.muted = isMuted;
  }, [isMuted]);

  // Pause hero video when off-screen or when Watch Film modal is open (saves mobile GPU/battery & avoids double decode)
  useEffect(() => {
    const video = heroVideoRef.current;
    if (!video) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || isFilmModalOpen || !isHeroVisibleRef.current) {
      video.pause();
    } else {
      video.play().catch(() => {});
    }
  }, [isFilmModalOpen]);

  useEffect(() => {
    const section = heroSectionRef.current;
    const video = heroVideoRef.current;
    if (!section || !video || typeof IntersectionObserver === 'undefined') return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      video.pause();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = entries[0]?.isIntersecting ?? true;
        isHeroVisibleRef.current = isVisible;
        if (!isVisible) {
          video.pause();
        } else if (!isFilmModalOpen) {
          video.play().catch(() => {});
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, [isFilmModalOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFilmModalOpen(false);
    };
    if (isFilmModalOpen) {
      window.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isFilmModalOpen]);

  const [products, setProducts] = useState<IProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalAccessories, setTotalAccessories] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [catalogEmpty, setCatalogEmpty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewRatings, setReviewRatings] = useState<Record<string, { averageRating: number; reviewCount: number }>>({});

  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const requestGenRef = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const fetchedRatingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 260);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setSelectedType(validInitialType);
  }, [validInitialType]);

  useEffect(() => {
    setSelectedAudience(validInitialAudience);
  }, [validInitialAudience]);

  useEffect(() => {
    const savedWishlist = localStorage.getItem('winsor_wishlist');
    if (savedWishlist) {
      try {
        setWishlist(JSON.parse(savedWishlist));
      } catch {}
    }
  }, []);

  const buildAccessoriesUrl = useCallback(
    (pageNum: number) => {
      const params = new URLSearchParams();
      params.set('type', 'accessory');
      params.set('fields', 'card');
      params.set('page', String(pageNum));
      params.set('limit', String(PAGE_SIZE));
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (selectedAudience !== 'all') params.set('audience', selectedAudience);
      if (selectedType !== 'all') params.set('accessoryType', selectedType);
      if (priceSort !== 'none') params.set('sort', priceSort);
      return `/api/products?${params.toString()}`;
    },
    [debouncedSearch, selectedAudience, selectedType, priceSort]
  );

  // Load first 50 accessories whenever filters/sort change
  useEffect(() => {
    const gen = ++requestGenRef.current;
    isLoadingMoreRef.current = false;
    const hasActiveFilters =
      Boolean(debouncedSearch) || selectedAudience !== 'all' || selectedType !== 'all';

    async function loadFirstPage() {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(buildAccessoriesUrl(1));
        const data = await res.json();
        if (gen !== requestGenRef.current) return;

        if (data.success) {
          const list: IProduct[] = data.data || [];
          const total = data.pagination?.total ?? list.length;
          setProducts(list);
          setCurrentPage(1);
          setTotalAccessories(total);
          setHasMore(Boolean(data.pagination?.hasMore));
          if (!hasActiveFilters) {
            setCatalogEmpty(total === 0);
          } else if (total > 0) {
            setCatalogEmpty(false);
          }
        } else {
          setError(data.error || 'Failed to load accessories');
        }
      } catch (err: any) {
        if (gen === requestGenRef.current) {
          setError(err?.message || 'An error occurred');
        }
      } finally {
        if (gen === requestGenRef.current) {
          setLoading(false);
        }
      }
    }

    loadFirstPage();
  }, [buildAccessoriesUrl, debouncedSearch, selectedAudience, selectedType]);

  // Load next 50 accessories automatically near bottom of grid
  const loadMoreAccessories = useCallback(async () => {
    if (isLoadingMoreRef.current || !hasMore || loading) return;
    isLoadingMoreRef.current = true;
    setLoadingMore(true);
    const gen = requestGenRef.current;
    const nextPage = currentPage + 1;

    try {
      const res = await fetch(buildAccessoriesUrl(nextPage));
      const data = await res.json();
      if (gen !== requestGenRef.current) return;

      if (data.success) {
        const incoming: IProduct[] = data.data || [];
        setProducts((prev) => {
          const seen = new Set(prev.map((p) => p._id));
          const uniqueNew = incoming.filter((p) => p._id && !seen.has(p._id));
          return [...prev, ...uniqueNew];
        });
        setCurrentPage(nextPage);
        if (typeof data.pagination?.total === 'number') {
          setTotalAccessories(data.pagination.total);
        }
        setHasMore(Boolean(data.pagination?.hasMore) && incoming.length > 0);
      }
    } catch {
      // ignore transient pagination error
    } finally {
      if (gen === requestGenRef.current) {
        setLoadingMore(false);
      }
      isLoadingMoreRef.current = false;
    }
  }, [hasMore, loading, currentPage, buildAccessoriesUrl]);

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMore || loading) return;

    const checkPosition = () => {
      const rect = sentinel.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 700) {
        loadMoreAccessories();
      }
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            loadMoreAccessories();
          }
        },
        { rootMargin: '700px 0px' }
      );
      observer.observe(sentinel);
    }

    window.addEventListener('scroll', checkPosition, { passive: true });
    checkPosition();

    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('scroll', checkPosition);
    };
  }, [hasMore, loading, loadMoreAccessories]);

  // Incrementally fetch review ratings ONLY for newly loaded accessory IDs
  useEffect(() => {
    if (products.length === 0) return;
    const missingIds = products
      .map((p) => p._id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0 && !fetchedRatingIdsRef.current.has(id));
    if (missingIds.length === 0) return;

    missingIds.forEach((id) => fetchedRatingIdsRef.current.add(id));
    fetch(`/api/reviews/ratings?ids=${missingIds.join(',')}`)
      .then((r) => r.json())
      .then((data) => {
        if (data.success && data.data) {
          setReviewRatings((prev) => ({ ...prev, ...data.data }));
        }
      })
      .catch(() => {});
  }, [products]);

  const filteredProducts = products;

  const toggleWishlist = (productId: string) => {
    const prod = products.find((p) => p._id === productId);
    const isFav = wishlist.includes(productId);
    let updated: string[];
    if (isFav) {
      updated = wishlist.filter((id) => id !== productId);
      showWishlistToast({ added: false, title: prod?.title, image: prod?.thumbnail?.url, productId, href: prod ? getProductHref(prod) : `/accessories/${productId}` });
    } else {
      updated = [...wishlist, productId];
      showWishlistToast({ added: true, title: prod?.title, image: prod?.thumbnail?.url, productId, price: prod?.price, href: prod ? getProductHref(prod) : `/accessories/${productId}` });
    }
    setWishlist(updated);
    localStorage.setItem('winsor_wishlist', JSON.stringify(updated));
  };

  const scrollToCatalog = () => {
    setSelectedType('all');
    setSelectedAudience('all');
    setTimeout(() => {
      const el = document.getElementById('accessories-catalog');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const AUDIENCE_TABS: { key: AccessoryAudienceFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'him', label: 'For Him' },
    { key: 'her', label: 'For Her' },
    { key: 'unisex', label: 'Unisex' },
  ];

  const FILTER_TABS: { key: AccessoryTypeFilter; label: string }[] = [
    { key: 'all', label: 'All Accessories' },
    { key: 'belts', label: 'Belts' },
    { key: 'wallets', label: 'Wallets' },
    { key: 'straps', label: 'Straps & Care' },
    { key: 'essentials', label: 'Essentials' },
  ];

  return (
    <div style={{ backgroundColor: '#ffffff', color: '#141414', minHeight: '100vh', fontFamily: "'Jost', sans-serif", paddingBottom: '20px' }}>
      <style>{`
        /* ── HERO VIDEO BANNER (MATCHES /collections CINEMATIC SPLIT ARCHITECTURE) ── */
        .acc-hero-section {
          position: relative;
          background: radial-gradient(circle at right, #1c1a17 0%, #0c0b09 100%);
          color: #ffffff;
          display: flex;
          align-items: center;
          justify-content: space-between;
          overflow: hidden;
          padding: 138px 6% 74px;
          min-height: 540px;
          margin-bottom: 0;
        }
        .acc-hero-content {
          max-width: 48%;
          position: relative;
          z-index: 10;
        }
        .acc-hero-tag {
          color: #D4AF63;
          font-size: 10.5px;
          letter-spacing: 0.3em;
          font-weight: 600;
          text-transform: uppercase;
          margin-bottom: 18px;
          display: inline-flex;
          align-items: center;
          gap: 10px;
        }
        .acc-hero-tag::before {
          content: '';
          width: 24px;
          height: 1px;
          background: #D4AF63;
          display: inline-block;
        }
        .acc-hero-title {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: clamp(34px, 4.2vw, 56px);
          line-height: 1.1;
          font-weight: 400;
          letter-spacing: -0.01em;
          margin: 0 0 20px;
          color: #ffffff;
        }
        .acc-hero-desc {
          font-family: 'Jost', sans-serif;
          font-size: clamp(14px, 1.4vw, 15.5px);
          font-weight: 300;
          color: rgba(255, 255, 255, 0.8);
          line-height: 1.65;
          margin: 0 0 32px;
          max-width: 520px;
        }
        .acc-hero-actions {
          display: flex;
          gap: 14px;
          align-items: center;
          flex-wrap: wrap;
        }
        .acc-hero-btn-primary {
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          color: #ffffff;
          border: 1px solid #8B6914;
          padding: 14px 30px;
          font-size: 11px;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
          border-radius: 4px;
          box-shadow: 0 6px 20px rgba(139, 105, 20, 0.28);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          text-decoration: none;
        }
        .acc-hero-btn-primary:hover {
          background: linear-gradient(135deg, #B58F49 0%, #9C7A3C 100%);
          border-color: #B58F49;
          color: #ffffff;
          transform: translateY(-2px);
          box-shadow: 0 8px 24px rgba(160, 124, 39, 0.42);
        }
        .acc-hero-btn-secondary {
          background: rgba(16, 14, 10, 0.52);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          color: #ffffff;
          border: 1px solid rgba(255, 255, 255, 0.34);
          padding: 14px 28px;
          font-size: 11px;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          border-radius: 4px;
          text-decoration: none;
        }
        .acc-hero-btn-secondary .play-icon {
          color: #D4AF63;
          font-size: 10px;
          transition: transform 0.3s ease, color 0.3s ease;
        }
        .acc-hero-btn-secondary:hover {
          border-color: #9C7A3C;
          background: rgba(139, 105, 20, 0.24);
          color: #ffffff;
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(139, 105, 20, 0.25);
        }
        .acc-hero-btn-secondary:hover .play-icon {
          color: #ffffff;
          transform: scale(1.15);
        }
        .acc-hero-video-container {
          position: absolute;
          right: 0;
          top: 0;
          height: 100%;
          width: 52%;
          z-index: 1;
          overflow: hidden;
        }
        .acc-hero-video-el {
          width: 100%;
          height: 100%;
          object-fit: cover;
          object-position: 54% center;
        }
        .acc-hero-video-scrim {
          position: absolute;
          inset: 0;
          background: linear-gradient(to right, #0c0b09 0%, rgba(12, 11, 9, 0.65) 28%, transparent 58%);
          z-index: 2;
          pointer-events: none;
        }
        .acc-hero-mute-btn {
          position: absolute;
          right: 6%;
          bottom: 58px;
          background: rgba(16, 14, 10, 0.55);
          border: 1px solid rgba(255, 255, 255, 0.25);
          color: #ffffff;
          width: 40px;
          height: 40px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.3s ease;
          z-index: 12;
          backdrop-filter: blur(6px);
          -webkit-backdrop-filter: blur(6px);
        }
        .acc-hero-mute-btn:hover {
          background: #8B6914;
          border-color: #8B6914;
          transform: scale(1.06);
        }
        .acc-audience-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 18px;
        }
        .acc-audience-group {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .acc-audience-label {
          font-size: 10.5px;
          font-weight: 600;
          letter-spacing: 0.2em;
          text-transform: uppercase;
          color: rgba(20, 20, 20, 0.5);
          margin-right: 4px;
        }
        .acc-audience-pills {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .acc-audience-btn {
          padding: 9px 20px;
          border-radius: 999px;
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          cursor: pointer;
          border: 1px solid rgba(20, 20, 20, 0.12);
          background: #ffffff;
          color: rgba(20, 20, 20, 0.72);
          transition: all 0.22s ease;
          white-space: nowrap;
        }
        .acc-audience-btn:hover:not(.active) {
          border-color: #8B6914;
          color: #8B6914;
          background: #FAF8F4;
        }
        .acc-audience-btn.active {
          background: #141414;
          color: #ffffff;
          border-color: #8B6914;
          box-shadow: 0 6px 16px rgba(20, 16, 10, 0.16);
        }
        .acc-toolbar-container {
          background: #ffffff;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-radius: 10px;
          padding: 18px 24px;
          margin-bottom: 36px;
          display: flex;
          flex-wrap: wrap;
          gap: 16px;
          align-items: center;
          justify-content: space-between;
        }
        .acc-toolbar-search {
          flex: 1 1 240px;
          min-width: 220px;
          position: relative;
        }
        .acc-toolbar-pills {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          align-items: center;
          scrollbar-width: none !important;
          -ms-overflow-style: none !important;
        }
        .acc-toolbar-pills::-webkit-scrollbar {
          display: none !important;
        }
        .acc-toolbar-select {
          padding: 9px 14px;
          border-radius: 6px;
          border: 1px solid rgba(20, 20, 20, 0.1);
          font-size: 12px;
          background: #F8F7F4;
          color: #141414;
          cursor: pointer;
          outline: none;
          height: 40px;
          transition: border-color 0.2s ease;
        }
        .acc-toolbar-select:focus {
          border-color: #8B6914;
          background: #ffffff;
        }

        /* ── ATTACHED BENEFITS BAR ── */
        .hero-attached-benefits-wrapper {
          position: relative;
          z-index: 30;
          max-width: 1400px;
          margin: -34px auto 32px;
          padding: 0 24px;
          width: 100%;
          box-sizing: border-box;
        }
        .hero-attached-benefits-bar {
          background: #ffffff;
          border-radius: 12px;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-top: 2px solid #8B6914;
          box-shadow: 0 14px 36px rgba(20, 16, 10, 0.06);
          padding: 20px 28px;
          overflow: hidden;
          position: relative;
        }
        .hero-attached-benefit-item {
          display: flex;
          align-items: center;
          gap: 13px;
          color: #141414;
        }
        .hero-attached-benefit-item svg {
          color: #8b6914;
          flex-shrink: 0;
        }
        .hero-attached-benefit-item h4 {
          font-family: 'Jost', sans-serif;
          font-size: 12.5px;
          font-weight: 600;
          color: #141414;
          margin: 0 0 2px;
          letter-spacing: 0.02em;
          white-space: nowrap;
        }
        .hero-attached-benefit-item span {
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          color: rgba(20, 20, 20, 0.56);
          display: block;
          white-space: nowrap;
        }
        @keyframes hero-benefits-marquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @media (min-width: 1025px) {
          .hero-attached-benefits-marquee-container {
            display: block;
          }
          .hero-attached-benefits-track {
            display: grid;
            grid-template-columns: repeat(5, 1fr);
            gap: 16px;
            align-items: center;
            width: 100%;
          }
          .hero-attached-benefits-track .hero-attached-benefit-item:not(:last-child) {
            border-right: 1px solid rgba(20, 20, 20, 0.07);
            padding-right: 14px;
          }
          .hero-attached-benefits-track.duplicate {
            display: none !important;
          }
        }
        @media (max-width: 1024px) {
          .hero-attached-benefits-wrapper {
            margin: -26px auto 22px;
            padding: 0 16px;
          }
          .hero-attached-benefits-bar {
            padding: 15px 0;
            display: flex;
            box-shadow: 0 10px 28px rgba(20, 16, 10, 0.07);
          }
          .hero-attached-benefits-bar::before,
          .hero-attached-benefits-bar::after {
            content: '';
            position: absolute;
            top: 0;
            bottom: 0;
            width: 24px;
            z-index: 5;
            pointer-events: none;
          }
          .hero-attached-benefits-bar::before {
            left: 0;
            background: linear-gradient(to right, #ffffff 0%, transparent 100%);
          }
          .hero-attached-benefits-bar::after {
            right: 0;
            background: linear-gradient(to left, #ffffff 0%, transparent 100%);
          }
          .hero-attached-benefits-marquee-container {
            display: flex;
            width: max-content;
            animation: hero-benefits-marquee 26s linear infinite;
            will-change: transform;
          }
          .hero-attached-benefits-marquee-container:hover {
            animation-play-state: paused;
          }
          .hero-attached-benefits-track {
            display: flex;
            align-items: center;
            gap: 32px;
            padding-right: 32px;
            flex-shrink: 0;
          }
          .hero-attached-benefit-item {
            flex-shrink: 0;
          }
        }

        /* ── PRODUCT GRID & CARD STYLES ── */
        .product-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 30px;
        }
        .watch-card-container {
          background: #ffffff;
          border-radius: 10px;
          border: 1px solid rgba(20, 20, 20, 0.08);
          overflow: hidden;
          display: flex;
          flex-direction: column;
          height: 100%;
          transition: all 0.35s cubic-bezier(0.25, 0.46, 0.45, 0.94);
          box-shadow: 0 2px 10px rgba(0, 0, 0, 0.02);
          text-decoration: none;
          color: inherit;
          position: relative;
        }
        .watch-card-container:hover {
          transform: translateY(-4px);
          box-shadow: 0 14px 32px rgba(0, 0, 0, 0.06);
          border-color: rgba(139, 105, 20, 0.28);
        }
        .watch-img-container {
          position: relative;
          aspect-ratio: 1 / 1.05;
          background: #FAF9F6;
          overflow: hidden;
          display: block;
        }
        .watch-card-image {
          object-fit: cover;
          transition: transform 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94);
        }
        .watch-card-container:hover .watch-card-image {
          transform: scale(1.05);
        }
        .watch-card-badge {
          position: absolute;
          top: 12px;
          left: 12px;
          z-index: 3;
          background: rgba(20, 20, 20, 0.85);
          color: #ffffff;
          font-size: 9px;
          font-weight: 600;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          padding: 4px 9px;
          border-radius: 4px;
        }
        .watch-card-info {
          padding: 16px;
          display: flex;
          flex-direction: column;
          flex: 1;
        }
        .watch-card-title-link {
          text-decoration: none;
          color: inherit;
        }
        .watch-card-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: 17px;
          font-weight: 600;
          color: #141414;
          margin: 0 0 4px;
          line-height: 1.25;
        }
        .watch-card-specs {
          font-size: 11.5px;
          color: rgba(20, 20, 20, 0.55);
          margin: 0;
        }
        .watch-card-footer {
          margin-top: auto;
          padding-top: 14px;
          border-top: 1px solid rgba(20, 20, 20, 0.06);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .watch-card-price {
          font-size: 14px;
          font-weight: 600;
          color: #141414;
        }
        .watch-card-actions {
          display: flex;
          gap: 6px;
        }
        .card-action-btn {
          width: 32px;
          height: 32px;
          border-radius: 6px;
          border: 1px solid rgba(20, 20, 20, 0.12);
          background: #ffffff;
          color: #141414;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .card-action-btn:hover {
          background: #8B6914;
          border-color: #8B6914;
          color: #ffffff;
        }

        /* ── COMING SOON / CURATED SHOWCASE GRID ── */
        .acc-upcoming-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 18px;
          margin-top: 28px;
        }
        .acc-upcoming-card {
          background: #FAF8F4;
          border: 1px solid rgba(139, 105, 20, 0.18);
          border-radius: 12px;
          padding: 22px 20px;
          text-align: left;
          transition: border-color 0.25s ease, transform 0.25s ease;
        }
        .acc-upcoming-card:hover {
          border-color: rgba(139, 105, 20, 0.45);
          transform: translateY(-2px);
        }

        @media (max-width: 1024px) {
          .acc-hero-section {
            flex-direction: column;
            justify-content: center;
            align-items: center;
            padding: 120px 24px 72px;
            text-align: center;
            min-height: 480px;
          }
          .acc-hero-content {
            max-width: 560px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
          }
          .acc-hero-tag {
            justify-content: center;
          }
          .acc-hero-actions {
            justify-content: center;
          }
          .acc-hero-video-container {
            position: absolute !important;
            top: 0;
            left: 0;
            width: 100% !important;
            height: 100% !important;
            z-index: 1;
          }
          .acc-hero-video-scrim {
            background: linear-gradient(to bottom, rgba(10, 9, 8, 0.6) 0%, rgba(10, 9, 8, 0.54) 50%, rgba(10, 9, 8, 0.84) 100%) !important;
          }
          .acc-hero-mute-btn {
            right: 16px;
            bottom: 34px;
            width: 36px;
            height: 36px;
          }
          .product-grid {
            grid-template-columns: repeat(3, 1fr);
            gap: 20px;
          }
          .acc-upcoming-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }
        @media (max-width: 768px) {
          .product-grid {
            grid-template-columns: repeat(2, 1fr);
            gap: 14px;
          }
        }
        @media (max-width: 640px) {
          .acc-hero-section {
            padding: 112px 18px 66px;
            min-height: 440px;
          }
          .acc-hero-btn-primary,
          .acc-hero-btn-secondary {
            padding: 12px 18px;
            font-size: 10px;
            letter-spacing: 0.12em;
          }
          #accessories-catalog {
            padding: 16px 14px 72px !important;
          }
          .acc-audience-row {
            margin-bottom: 14px;
          }
          .acc-audience-group {
            width: 100%;
            flex-direction: column;
            align-items: stretch;
            gap: 8px;
          }
          .acc-audience-label {
            margin-right: 0;
          }
          .acc-audience-pills {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 6px;
            width: 100%;
          }
          .acc-audience-btn {
            padding: 9px 6px;
            font-size: 10px;
            letter-spacing: 0.08em;
            text-align: center;
          }
          .acc-toolbar-container {
            padding: 14px !important;
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 12px !important;
            margin-bottom: 24px !important;
          }
          .acc-toolbar-search {
            flex: none !important;
            width: 100% !important;
            min-width: 0 !important;
          }
          .acc-toolbar-pills {
            justify-content: flex-start !important;
            overflow-x: auto !important;
            flex-wrap: nowrap !important;
            padding: 2px !important;
            width: 100% !important;
          }
          .acc-toolbar-pills button {
            flex-shrink: 0 !important;
            white-space: nowrap !important;
          }
          .acc-toolbar-select {
            width: 100% !important;
          }
          .acc-upcoming-grid {
            grid-template-columns: 1fr;
            gap: 12px;
          }
        }
      `}</style>

      {/* ── HERO VIDEO BANNER (MATCHES /collections) ── */}
      <section ref={heroSectionRef} className="acc-hero-section">
        {/* Left Editorial Content */}
        <div className="acc-hero-content">
          <span className="acc-hero-tag">WINSOR LIFESTYLE &amp; LEATHER GOODS</span>
          <h1 className="acc-hero-title">
            Refined <span style={{ color: '#DFB15B', fontStyle: 'italic' }}>Accessories</span>
            <br />
            Built to Pair.
          </h1>
          <p className="acc-hero-desc">
            Full-grain leather belts, slim &amp; executive wallets, cardholders, and bespoke essentials crafted with the same quiet elegance as every Winsor timepiece.
          </p>
          <div className="acc-hero-actions">
            <button
              type="button"
              className="acc-hero-btn-primary"
              onClick={scrollToCatalog}
            >
              EXPLORE ACCESSORIES
            </button>
            <button
              type="button"
              className="acc-hero-btn-secondary"
              onClick={() => setIsFilmModalOpen(true)}
            >
              <span className="play-icon">▶</span> WATCH FILM
            </button>
          </div>
        </div>

        {/* Right Full-Bleed Cinematic Accessories Video Stage */}
        <div className="acc-hero-video-container">
          <div className="acc-hero-video-scrim" />
          <video
            ref={heroVideoRef}
            poster={ACCESSORIES_HERO_POSTER_URL}
            autoPlay
            loop
            playsInline
            muted={isMuted}
            preload="metadata"
            disablePictureInPicture
            className="acc-hero-video-el"
          >
            <source src={ACCESSORIES_HERO_VIDEO_MP4} type="video/mp4" />
            <source src={ACCESSORIES_HERO_VIDEO_WEBM} type="video/webm" />
            <track kind="captions" label="English" />
          </video>
        </div>

        {/* Mute / Unmute Audio Toggle */}
        <button
          type="button"
          className="acc-hero-mute-btn"
          onClick={(e) => {
            e.stopPropagation();
            setIsMuted(!isMuted);
          }}
          aria-label={isMuted ? 'Unmute video' : 'Mute video'}
        >
          {isMuted ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H2v6h4l5 4V5zM19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
            </svg>
          )}
        </button>

        {/* Brand Film Lightbox Modal */}
        {isFilmModalOpen && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              backgroundColor: 'rgba(5, 5, 5, 0.92)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '20px',
            }}
            onClick={() => setIsFilmModalOpen(false)}
          >
            <div
              style={{
                position: 'relative',
                width: '100%',
                maxWidth: '960px',
                backgroundColor: '#0c0c0c',
                borderRadius: '12px',
                overflow: 'hidden',
                border: '1px solid rgba(139, 105, 20, 0.35)',
                boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85), 0 0 40px rgba(139, 105, 20, 0.25)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '16px 24px',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                  backgroundColor: '#121212',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#8B6914', display: 'inline-block' }} />
                  <span style={{ fontFamily: "'Jost', sans-serif", fontSize: '11px', letterSpacing: '0.2em', textTransform: 'uppercase', color: '#DFB15B', fontWeight: 600 }}>
                    WINSOR ACCESSORIES FILM
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFilmModalOpen(false)}
                  aria-label="Close film modal"
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#aaaaaa',
                    fontSize: '24px',
                    lineHeight: 1,
                    cursor: 'pointer',
                    padding: '4px',
                  }}
                >
                  ×
                </button>
              </div>
              <div style={{ position: 'relative', aspectRatio: '16 / 9', backgroundColor: '#000' }}>
                <video
                  poster={ACCESSORIES_HERO_POSTER_URL}
                  controls
                  autoPlay
                  playsInline
                  preload="auto"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                >
                  <source src={ACCESSORIES_HERO_VIDEO_MP4} type="video/mp4" />
                  <source src={ACCESSORIES_HERO_VIDEO_WEBM} type="video/webm" />
                  <track kind="captions" label="English" />
                </video>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ── ATTACHED BENEFITS BAR ── */}
      <div className="hero-attached-benefits-wrapper">
        <div className="hero-attached-benefits-bar">
          <div className="hero-attached-benefits-marquee-container">
            {[0, 1].map((trackIdx) => (
              <div
                key={trackIdx}
                className={`hero-attached-benefits-track${trackIdx === 1 ? ' duplicate' : ''}`}
                aria-hidden={trackIdx === 1}
              >
                <div className="hero-attached-benefit-item">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12l4 6-10 12L2 9z" /></svg>
                  <div>
                    <h4>Genuine Leather</h4>
                    <span>Full-Grain &amp; Saffiano Craft</span>
                  </div>
                </div>
                <div className="hero-attached-benefit-item">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>
                  <div>
                    <h4>1-Year Warranty</h4>
                    <span>Official Winsor Craft Coverage</span>
                  </div>
                </div>
                <div className="hero-attached-benefit-item">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="2" ry="2" /><line x1="16" y1="8" x2="20" y2="8" /><line x1="16" y1="12" x2="22" y2="12" /></svg>
                  <div>
                    <h4>Free Shipping</h4>
                    <span>Insured Island-Wide Delivery</span>
                  </div>
                </div>
                <div className="hero-attached-benefit-item">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>
                  <div>
                    <h4>14-Day Exchange</h4>
                    <span>Easy Hassle-Free Returns</span>
                  </div>
                </div>
                <div className="hero-attached-benefit-item">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                  <div>
                    <h4>Secure Checkout</h4>
                    <span>Payments.lk &amp; Koko BNPL</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── MAIN CATALOG ── */}
      <main id="accessories-catalog" style={{ maxWidth: '1400px', margin: '0 auto', padding: '20px 24px 96px' }}>
        {/* Audience Filter Row (All / For Him / For Her / Unisex) */}
        <div className="acc-audience-row">
          <div className="acc-audience-group">
            <span className="acc-audience-label">Shop For</span>
            <div className="acc-audience-pills" role="group" aria-label="Filter accessories by audience">
              {AUDIENCE_TABS.map((aud) => {
                const active = selectedAudience === aud.key;
                return (
                  <button
                    key={aud.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedAudience(aud.key)}
                    className={`acc-audience-btn${active ? ' active' : ''}`}
                  >
                    {aud.label}
                  </button>
                );
              })}
            </div>
          </div>
          {!loading && totalAccessories > 0 && (
            <span style={{ fontSize: '12px', color: 'rgba(20, 20, 20, 0.52)', letterSpacing: '0.03em' }}>
              Showing <strong style={{ color: '#141414' }}>{filteredProducts.length}</strong> of {totalAccessories} {totalAccessories === 1 ? 'accessory' : 'accessories'}
            </span>
          )}
        </div>

        {/* Toolbar & Filters */}
        <div className="acc-toolbar-container">
          <div className="acc-toolbar-search">
            <div style={{ position: 'relative', width: '100%' }}>
              <input
                type="text"
                placeholder="Search belts, wallets & accessories..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search belts, wallets and accessories"
                style={{
                  width: '100%',
                  height: '42px',
                  boxSizing: 'border-box',
                  padding: '10px 14px 10px 38px',
                  borderRadius: '6px',
                  border: '1px solid rgba(20,20,20,0.1)',
                  fontSize: '12.5px',
                  outline: 'none',
                  background: '#F8F7F4',
                  color: '#141414',
                  display: 'block',
                }}
              />
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="rgba(20,20,20,0.45)"
                strokeWidth="2"
                style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
            </div>
          </div>

          <div className="acc-toolbar-pills">
            {FILTER_TABS.map((tab) => {
              const isActive = selectedType === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setSelectedType(tab.key)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 500,
                    letterSpacing: '0.1em',
                    cursor: 'pointer',
                    border: isActive ? '1px solid #8B6914' : '1px solid rgba(20,20,20,0.1)',
                    background: isActive ? 'linear-gradient(135deg, #A6843E 0%, #8B6914 100%)' : '#F8F7F4',
                    color: isActive ? '#ffffff' : '#555555',
                    transition: 'all 0.2s ease',
                    textTransform: 'uppercase',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <select
            className="acc-toolbar-select"
            value={priceSort}
            onChange={(e) => setPriceSort(e.target.value as 'none' | 'low-to-high' | 'high-to-low')}
            aria-label="Sort accessories by price"
          >
            <option value="none">Sort by Price</option>
            <option value="low-to-high">Price: Low to High</option>
            <option value="high-to-low">Price: High to Low</option>
          </select>
        </div>

        {/* Product Grid or Refined Showcase Empty State */}
        {loading ? (
          <ProductCardSkeletonGrid count={8} />
        ) : error ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#c93b2b' }}>
            <p>{error}</p>
          </div>
        ) : catalogEmpty ? (
          <div
            style={{
              background: '#ffffff',
              border: '1px solid rgba(139, 105, 20, 0.2)',
              borderRadius: '16px',
              padding: '44px 28px',
              textAlign: 'center',
              boxShadow: '0 10px 34px rgba(20, 16, 10, 0.04)',
            }}
          >
            <span
              style={{
                display: 'inline-block',
                fontSize: '10px',
                fontWeight: 600,
                letterSpacing: '0.24em',
                textTransform: 'uppercase',
                color: '#8B6914',
                background: '#FAF8F3',
                border: '1px solid rgba(139, 105, 20, 0.24)',
                borderRadius: '999px',
                padding: '6px 16px',
                marginBottom: '16px',
              }}
            >
              NEW WINSOR LINE — ARRIVING SOON
            </span>
            <h2
              style={{
                fontFamily: "'Cormorant Garamond', Georgia, serif",
                fontSize: 'clamp(26px, 4vw, 38px)',
                fontWeight: 500,
                color: '#141414',
                margin: '0 0 10px',
              }}
            >
              Curated Leather Goods &amp; Accessories
            </h2>
            <p
              style={{
                fontSize: '14px',
                color: 'rgba(20, 20, 20, 0.65)',
                maxWidth: '580px',
                margin: '0 auto',
                lineHeight: 1.7,
              }}
            >
              Our upcoming collection of handcrafted leather belts, bifold wallets, cardholders, and horological essentials is being prepared for release. Check back shortly or explore our signature watch collections in the meantime.
            </p>

            <div className="acc-upcoming-grid">
              {UPCOMING_PILLARS.map((item) => (
                <div key={item.num} className="acc-upcoming-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.16em', color: '#8B6914' }}>{item.num}</span>
                    <span style={{ fontSize: '9px', fontWeight: 600, letterSpacing: '0.14em', color: '#7A5C10', textTransform: 'uppercase' }}>{item.tag}</span>
                  </div>
                  <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '21px', fontWeight: 600, color: '#141414', margin: '0 0 6px' }}>
                    {item.title}
                  </h3>
                  <p style={{ fontSize: '12.5px', color: 'rgba(20, 20, 20, 0.65)', lineHeight: 1.55, margin: 0 }}>
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>

            <div style={{ marginTop: '30px' }}>
              <Link
                href="/collections"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '13px 30px',
                  background: 'linear-gradient(135deg, #A6843E 0%, #8B6914 100%)',
                  color: '#ffffff',
                  borderRadius: '6px',
                  textDecoration: 'none',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  letterSpacing: '0.16em',
                  textTransform: 'uppercase',
                  boxShadow: '0 8px 22px rgba(139, 105, 20, 0.24)',
                }}
              >
                <span>Explore Timepiece Collections</span>
                <span>→</span>
              </Link>
            </div>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '72px 20px', background: '#ffffff', borderRadius: '14px', border: '1px dashed rgba(26,18,9,0.16)' }}>
            <p style={{ fontSize: '15px', color: 'rgba(26,18,9,0.55)', margin: 0 }}>
              No accessories matched your selected filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedType('all');
                setSelectedAudience('all');
                setPriceSort('none');
              }}
              style={{
                marginTop: '16px',
                padding: '10px 24px',
                background: 'linear-gradient(135deg, #A6843E 0%, #8B6914 100%)',
                color: '#fff',
                border: 'none',
                borderRadius: '6px',
                fontSize: '12px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Show All Accessories
            </button>
          </div>
        ) : (
          <>
            <div className="product-grid">
              {filteredProducts.map((p, idx) => (
                <ProductCard
                  key={p._id}
                  product={p}
                  convertPrice={convertPrice}
                  addToCart={addToCart}
                  toggleWishlist={toggleWishlist}
                  isWishlisted={Boolean(p._id && wishlist.includes(p._id))}
                  ratingData={p._id ? reviewRatings[p._id] : undefined}
                  priority={idx < 4}
                />
              ))}
            </div>

            {/* 50-by-50 Infinite Scroll Sentinel & Load More Fallback */}
            {hasMore && (
              <div
                ref={loadMoreSentinelRef}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '34px 16px 10px',
                  gap: '12px',
                }}
              >
                {loadingMore ? (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', fontSize: '12px', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#8B6914', fontWeight: 600 }}>
                    <span
                      style={{
                        width: '16px',
                        height: '16px',
                        borderRadius: '50%',
                        border: '2px solid rgba(139,105,20,0.25)',
                        borderTopColor: '#8B6914',
                        display: 'inline-block',
                        animation: 'accSpin 0.8s linear infinite',
                      }}
                    />
                    Loading more accessories…
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={loadMoreAccessories}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid rgba(139, 105, 20, 0.35)',
                      color: '#8B6914',
                      padding: '11px 28px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 600,
                      letterSpacing: '0.16em',
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                    }}
                  >
                    Load More ({Math.max(0, totalAccessories - filteredProducts.length)} remaining)
                  </button>
                )}
                <style>{`@keyframes accSpin { to { transform: rotate(360deg); } }`}</style>
              </div>
            )}
          </>
        )}
      </main>

      <NewsletterCard
        marqueeVariant="accessories"
        imageSrc="/accessories_hero_v3.webp"
        imageAlt="Winsor Luxury Leather Belts, Wallets and Accessories"
        imageStyle={{ objectPosition: '56% center', filter: 'brightness(1.2) contrast(1.04)' }}
        badgeText="WINSOR LEATHER & LIFESTYLE"
        description="Be the first to know about new leather belts, bifold wallets, cardholders, private accessory releases, and exclusive member offers."
      />
    </div>
  );
}

export default function AccessoriesPage() {
  return (
    <Suspense
      fallback={
        <>
          <h1 className="sr-only">Winsor Luxury Belts, Wallets &amp; Accessories</h1>
          <WinsorLoader fullScreen size="lg" label="Loading Accessories…" />
        </>
      }
    >
      <AccessoriesCollectionContent />
    </Suspense>
  );
}
