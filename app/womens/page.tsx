'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { useCurrency } from '@/app/context/CurrencyContext';
import { useCart } from '@/app/context/CartContext';
import { showWishlistToast } from '@/components/WinsorToaster';
import { IProduct, IGiftCategory, CollectionSection } from '@/types';
import NewsletterCard from '@/components/NewsletterCard';
import ProductCard from '@/components/ProductCard';
import ProductCardSkeletonGrid from '@/components/ProductCardSkeletonGrid';
import WinsorLoader from '@/components/WinsorLoader';
import WomensHeroTypewriter from './WomensHeroTypewriter';

// Helper to determine product gender
const getProductGender = (product: IProduct): 'Gents' | 'Ladies' | 'Unisex' => {
  const specs = product.specifications || {};
  for (const key of Object.keys(specs)) {
    if (key.toLowerCase() === 'gender') {
      const val = specs[key].toLowerCase();
      if (val.includes('lady') || val.includes('women') || val.includes('female') || val.includes('ladies')) {
        return 'Ladies';
      }
      if (val.includes('gent') || val.includes('men') || val.includes('male') || val.includes('gents')) {
        return 'Gents';
      }
      return 'Unisex';
    }
  }

  const titleLower = product.title.toLowerCase();
  const descLower = product.description.toLowerCase();
  if (
    titleLower.includes('ladies') ||
    titleLower.includes('women') ||
    titleLower.includes('diamond') ||
    descLower.includes('ladies') ||
    descLower.includes('women')
  ) {
    return 'Ladies';
  }
  if (
    titleLower.includes('gents') ||
    titleLower.includes('men') ||
    descLower.includes('gents') ||
    descLower.includes('men')
  ) {
    return 'Gents';
  }
  return 'Unisex';
};

const getWatchImageUrl = (p: IProduct): string => {
  if (!p) return '/category_HomeS/ladies_nobg.webp';
  if (p.thumbnail?.url) return p.thumbnail.url;
  if (typeof p.thumbnail === 'string' && p.thumbnail) return p.thumbnail;
  if (Array.isArray((p as any).images) && (p as any).images.length > 0) {
    const img0 = (p as any).images[0];
    if (typeof img0 === 'string' && img0) return img0;
    if (img0?.url) return img0.url;
  }
  if (Array.isArray(p.colorVariants) && p.colorVariants.length > 0) {
    const v0 = p.colorVariants[0] as any;
    const vImgs = v0.images || v0.image;
    if (Array.isArray(vImgs) && vImgs.length > 0) {
      const vImg0 = vImgs[0];
      if (typeof vImg0 === 'string' && vImg0) return vImg0;
      if (vImg0?.url) return vImg0.url;
    }
  }
  return '/category_HomeS/ladies_nobg.webp';
};

function WomensCollectionContent() {
  const { convertPrice } = useCurrency();
  const { addToCart } = useCart();
  const searchParams = useSearchParams();

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSection, setSelectedSection] = useState<CollectionSection | 'all'>('all');
  const [selectedGift, setSelectedGift] = useState<string | 'all'>('all');
  const [priceSort, setPriceSort] = useState<'none' | 'low-to-high' | 'high-to-low'>('none');
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // API States
  const [products, setProducts] = useState<IProduct[]>([]);
  const [giftCategories, setGiftCategories] = useState<IGiftCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewRatings, setReviewRatings] = useState<Record<string, { averageRating: number; reviewCount: number }>>({});

  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        const [prodRes, catRes] = await Promise.all([
          fetch('/api/products'),
          fetch('/api/gift-categories')
        ]);
        const prodData = await prodRes.json();
        const catData = await catRes.json();

        if (prodData.success) {
          setProducts(prodData.data || []);
        } else {
          throw new Error(prodData.error || 'Failed to fetch timepieces');
        }

        if (catData.success) {
          setGiftCategories(catData.data || []);
        }
      } catch (err: any) {
        setError(err.message || 'Error loading products');
      } finally {
        setLoading(false);
      }
    }
    loadData();

    const savedWishlist = localStorage.getItem('winsor_wishlist');
    if (savedWishlist) {
      try { setWishlist(JSON.parse(savedWishlist)); } catch (e) {}
    }
  }, []);

  useEffect(() => {
    if (products.length === 0) return;
    const ids = products.map(p => p._id).filter(Boolean).join(',');
    fetch(`/api/reviews/ratings?ids=${ids}`)
      .then(r => r.json())
      .then(data => { if (data.success) setReviewRatings(data.data || {}); })
      .catch(() => {});
  }, [products]);

  const toggleWishlist = (productId: string) => {
    const prod = products.find(p => p._id === productId);
    const isFav = wishlist.includes(productId);
    let updated: string[];
    if (isFav) {
      updated = wishlist.filter(id => id !== productId);
      showWishlistToast({ added: false, title: prod?.title, image: prod?.thumbnail?.url, productId });
    } else {
      updated = [...wishlist, productId];
      showWishlistToast({ added: true, title: prod?.title, image: prod?.thumbnail?.url, productId, price: prod?.price });
    }
    setWishlist(updated);
    localStorage.setItem('winsor_wishlist', JSON.stringify(updated));
  };

  // Filtered Products Memo (strictly defaults to Ladies watches, excludes accessories)
  const filteredProducts = useMemo(() => {
    let result = products.filter(
      p => p.productType !== 'accessory' && !p.collectionSections?.includes('accessories')
    );

    // 1. Text Search Filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        p => p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
      );
    }

    // 2. Gender Filter (Strictly Women's & Unisex for Women's Page)
    result = result.filter(p => {
      const g = getProductGender(p).toLowerCase();
      return g === 'ladies' || g === 'unisex';
    });

    // 3. Collection Section Filter
    if (selectedSection !== 'all') {
      result = result.filter(p => {
        if (p.collectionSections?.includes(selectedSection)) return true;
        const titleLower = p.title.toLowerCase();
        const descLower = (p.description || '').toLowerCase();
        if (selectedSection === 'sports') {
          return titleLower.includes('sport') || descLower.includes('sport');
        }
        if (selectedSection === 'luxury') {
          return titleLower.includes('classic') || titleLower.includes('luxury') || titleLower.includes('executive') || descLower.includes('classic');
        }
        if (selectedSection === 'new') {
          return (p as any).isNewArrival || titleLower.includes('new') || titleLower.includes('2026') || titleLower.includes('latest');
        }
        if (selectedSection === 'limited') {
          return titleLower.includes('limited') || titleLower.includes('reserve') || titleLower.includes('edition');
        }
        return false;
      });
    }

    // 4. Seasonal / Occasion Filter
    if (selectedGift !== 'all') {
      result = result.filter(p => p.giftCategories?.includes(selectedGift));
    }

    // 5. Price Sorting
    if (priceSort === 'low-to-high') {
      result.sort((a, b) => a.price - b.price);
    } else if (priceSort === 'high-to-low') {
      result.sort((a, b) => b.price - a.price);
    }

    return result;
  }, [products, searchQuery, selectedSection, selectedGift, priceSort]);

  return (
    <div style={{ backgroundColor: '#ffffff', color: '#141414', minHeight: '100vh', fontFamily: "'Jost', sans-serif", paddingBottom: '20px' }}>
      <style>{`
        .womens-hero-grid {
          display: grid;
          grid-template-columns: 1.1fr 0.9fr;
          gap: 48px;
          align-items: center;
          max-width: 1320px;
          margin: 0 auto;
          position: relative;
          z-index: 10;
          width: 100%;
        }
        .womens-hero-img-card {
          position: relative;
          height: 380px;
          border-radius: 10px;
          overflow: hidden;
          border: 1px solid rgba(255,255,255,0.16);
          box-shadow: 0 24px 60px rgba(0,0,0,0.5);
          transition: transform 0.35s ease, border-color 0.35s ease;
        }
        .womens-hero-img-card:hover {
          transform: translateY(-3px);
          border-color: rgba(255,255,255,0.3);
        }
        .womens-toolbar-container {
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
        .womens-toolbar-search {
          flex: 1 1 240px;
          min-width: 220px;
          position: relative;
        }
        .womens-toolbar-pills {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          align-items: center;
          scrollbar-width: none !important;
          -ms-overflow-style: none !important;
        }
        .womens-toolbar-pills::-webkit-scrollbar {
          display: none !important;
          width: 0 !important;
          height: 0 !important;
        }
        .womens-toolbar-dropdowns {
          display: flex;
          gap: 10px;
          align-items: center;
        }
        .womens-toolbar-select {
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
        .womens-toolbar-select:focus {
          border-color: #141414;
          background: #ffffff;
        }
        @media (max-width: 900px) {
          .womens-hero-section {
            padding: 100px 16px 40px !important;
            min-height: auto !important;
          }
          .womens-hero-grid {
            grid-template-columns: 1fr;
            text-align: center;
            gap: 28px;
          }
          .womens-hero-text-block {
            text-align: center !important;
            display: flex;
            flex-direction: column;
            align-items: center;
          }
          .womens-hero-pills-row {
            justify-content: center !important;
          }
          .womens-hero-img-card {
            height: 260px;
            max-width: 440px;
            margin: 0 auto;
            width: 100%;
          }
        }
        @media (max-width: 640px) {
          .womens-hero-section {
            padding: 90px 16px 32px !important;
          }
          .womens-hero-img-card {
            height: 220px;
            border-radius: 10px;
          }
          .womens-hero-card-bottom {
            bottom: 12px !important;
            left: 14px !important;
            right: 14px !important;
          }
          .womens-hero-card-title {
            font-size: 16px !important;
          }
          .womens-hero-card-badge {
            font-size: 8px !important;
            padding: 3px 8px !important;
          }
          #womens-catalog {
            padding: 16px 14px 80px !important;
          }
          .womens-toolbar-container {
            padding: 14px !important;
            flex-direction: column !important;
            align-items: stretch !important;
            gap: 12px !important;
            margin-bottom: 24px !important;
          }
          .womens-toolbar-search {
            flex: none !important;
            width: 100% !important;
            min-width: 0 !important;
            height: auto !important;
          }
          .womens-toolbar-pills {
            justify-content: flex-start !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            padding: 4px 2px !important;
            flex-wrap: nowrap !important;
            -webkit-overflow-scrolling: touch !important;
            width: 100% !important;
            scrollbar-width: none !important;
            -ms-overflow-style: none !important;
            overscroll-behavior-x: contain !important;
          }
          .womens-toolbar-pills::-webkit-scrollbar {
            display: none !important;
            width: 0 !important;
            height: 0 !important;
          }
          .womens-toolbar-pills button {
            flex-shrink: 0 !important;
            white-space: nowrap !important;
          }
          .womens-toolbar-dropdowns {
            display: grid !important;
            grid-template-columns: 1fr 1fr !important;
            gap: 10px !important;
            width: 100% !important;
          }
          .womens-toolbar-select {
            width: 100% !important;
          }
        }

        /* ── PRODUCT GRID & WATCH CARD CONTAINER ── */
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
          border-color: rgba(20, 20, 20, 0.18);
          background: #ffffff;
        }
        .watch-img-container {
          position: relative;
          aspect-ratio: 1;
          background: #F6F5F2;
          padding: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }
        .watch-card-image {
          width: 100%;
          height: 100%;
          object-fit: contain;
          transition: transform 0.5s ease;
        }
        .watch-card-container:hover .watch-card-image {
          transform: scale(1.04);
        }
        .watch-card-badge {
          position: absolute;
          left: 14px;
          top: 14px;
          background: #141414;
          color: #fff;
          font-size: 9px;
          font-weight: 500;
          letter-spacing: 0.14em;
          padding: 4px 9px;
          border-radius: 2px;
          z-index: 2;
          text-transform: uppercase;
        }
        .watch-card-info {
          padding: 18px 20px;
          flex: 1;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          background: #ffffff;
        }
        .watch-card-title-link {
          text-decoration: none;
          color: inherit;
        }
        .watch-card-title {
          font-size: 14.5px;
          font-weight: 500;
          margin: 0 0 6px;
          color: #141414;
          letter-spacing: 0.01em;
          font-variant-numeric: lining-nums;
          font-feature-settings: "lnum" 1;
        }
        .watch-card-specs {
          font-size: 11.5px;
          color: #666666;
          margin: 0;
        }
        .watch-card-footer {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-top: 16px;
          border-top: 1px solid rgba(20, 20, 20, 0.06);
          padding-top: 14px;
        }
        .watch-card-price {
          font-size: 14px;
          font-weight: 600;
          color: #141414;
        }
        .watch-card-actions {
          display: flex;
          gap: 8px;
          align-items: center;
        }
        .card-action-btn {
          background: transparent;
          border: 1px solid rgba(20, 20, 20, 0.1);
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: rgba(20, 20, 20, 0.7);
          cursor: pointer;
          transition: all 0.25s ease;
        }
        .card-action-btn:hover {
          background: rgba(20, 20, 20, 0.04);
          color: #141414;
          border-color: #141414;
        }
        .card-action-btn.active {
          background: #ffebeb;
          color: #ff3b30;
          border-color: #ff3b30;
        }
        .card-action-btn.highlight:hover {
          background: #141414;
          color: #fff;
          border-color: #141414;
        }

        /* ── ATTACHED BENEFITS BAR ── */
        @keyframes hero-benefits-marquee {
          0% {
            transform: translate3d(0, 0, 0);
          }
          100% {
            transform: translate3d(-50%, 0, 0);
          }
        }
        .hero-attached-benefits-wrapper {
          position: relative;
          z-index: 30;
          max-width: 1400px;
          margin: -34px auto 20px;
          padding: 0 4%;
          width: 100%;
        }
        .hero-attached-benefits-bar {
          position: relative;
          background: #ffffff;
          border-radius: 14px;
          border: 1.5px solid rgba(139, 105, 20, 0.2);
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.09);
          padding: 20px 32px;
          backdrop-filter: blur(12px);
          overflow: hidden;
        }
        .hero-attached-benefit-item {
          display: flex;
          align-items: center;
          gap: 14px;
          color: #1a1209;
        }
        .hero-attached-benefit-item svg {
          color: #8b6914;
          flex-shrink: 0;
        }
        .hero-attached-benefit-item h4 {
          font-size: 13px;
          font-weight: 600;
          margin: 0;
          letter-spacing: 0.01em;
          color: #1a1209;
          white-space: nowrap;
        }
        .hero-attached-benefit-item span {
          font-size: 10.5px;
          color: rgba(26, 18, 9, 0.5);
          margin: 0;
          display: block;
          white-space: nowrap;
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
          .hero-attached-benefits-track.duplicate {
            display: none !important;
          }
        }

        @media (max-width: 1024px) {
          .hero-attached-benefits-wrapper {
            margin: -24px auto 16px;
            padding: 0 16px;
          }
          .hero-attached-benefits-bar {
            padding: 16px 0;
            display: flex;
            box-shadow: 0 8px 24px rgba(0,0,0,0.08);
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
            animation: hero-benefits-marquee 25s linear infinite;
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
          .product-grid {
            grid-template-columns: repeat(3, 1fr);
            gap: 20px;
          }
        }

        @media (max-width: 768px) {
          .product-grid {
            grid-template-columns: repeat(2, 1fr);
            gap: 16px;
          }
          .watch-img-container {
            padding: 12px;
          }
          .watch-card-info {
            padding: 12px;
          }
          .watch-card-title {
            font-size: 13.5px;
            margin-bottom: 4px;
          }
          .watch-card-specs {
            font-size: 11px;
          }
          .watch-card-footer {
            flex-direction: column;
            align-items: flex-start;
            gap: 10px;
            margin-top: 12px;
            padding-top: 10px;
          }
          .watch-card-price {
            font-size: 13px;
          }
          .watch-card-actions {
            width: 100%;
            justify-content: flex-end;
          }
          .card-action-btn {
            width: 28px;
            height: 28px;
          }
        }
      `}</style>

      {/* ── HERO BANNER (VIDEO + IMAGE COMBINED) ── */}
      <section 
        className="womens-hero-section"
        style={{ 
          position: 'relative', 
          minHeight: 'min(82vh, 680px)', 
          display: 'flex', 
          alignItems: 'center', 
          justifyContent: 'center', 
          overflow: 'hidden',
          color: '#ffffff',
          padding: '130px 24px 70px',
          background: '#0a0a0a'
        }}
      >
        {/* Background Video */}
        <video 
          src="/winsor_gir_vid.webm" 
          autoPlay 
          muted 
          loop 
          playsInline 
          style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: 1, opacity: 0.55 }}
        />

        {/* Gradient Overlay */}
        <div 
          style={{ position: 'absolute', inset: 0, zIndex: 2, background: 'linear-gradient(180deg, rgba(10,8,5,0.85) 0%, rgba(10,8,5,0.65) 50%, rgba(10,8,5,0.95) 100%)' }} 
        />

        {/* Foreground Content */}
        <div className="womens-hero-grid">
          {/* Left Column: Text & Badge */}
          <div style={{ textAlign: 'left' }} className="womens-hero-text-block">
            <div style={{ fontSize: '10px', letterSpacing: '0.28em', color: '#dfb15b', textTransform: 'uppercase', fontWeight: 600, marginBottom: '12px' }}>
              WINSOR WOMEN'S COLLECTION
            </div>
            {/* Clean Editorial Hero Title & Subtitle */}
            <WomensHeroTypewriter />
            <div className="womens-hero-pills-row" style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ padding: '8px 18px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '4px', fontSize: '10px', letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 500, color: '#ffffff' }}>
                {loading ? 'CURATED TIMEPIECES AVAILABLE' : `${filteredProducts.length} WOMEN'S TIMEPIECES AVAILABLE`}
              </div>
            </div>
          </div>

          {/* Right Column: Featured Image Card */}
          <div className="womens-hero-img-card">
            <Image 
              src="/winsor_girl_G.png" 
              alt="Winsor Women's Collection" 
              fill 
              sizes="(max-width: 900px) 100vw, 500px" 
              style={{ objectFit: 'cover', objectPosition: 'center top' }}
              priority
            />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(10,8,5,0.85) 0%, transparent 60%)' }} />
            <div className="womens-hero-card-bottom" style={{ position: 'absolute', bottom: '20px', left: '20px', right: '20px', zIndex: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <div>
                <span style={{ fontSize: '9px', letterSpacing: '0.25em', color: '#dfb15b', textTransform: 'uppercase', fontWeight: 600, display: 'block' }}>LADIES ELEGANCE</span>
                <span className="womens-hero-card-title" style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '20px', color: '#ffffff', fontWeight: 500 }}>Timeless & Graceful</span>
              </div>
              <span className="womens-hero-card-badge" style={{ fontSize: '10px', letterSpacing: '0.15em', color: 'rgba(255,255,255,0.7)', border: '1px solid rgba(255,255,255,0.2)', padding: '4px 10px', borderRadius: '4px' }}>EST. 2022</span>
            </div>
          </div>
        </div>
      </section>

      {/* ── ATTACHED BENEFITS BAR ── */}
      <div className="hero-attached-benefits-wrapper">
        <div className="hero-attached-benefits-bar">
          <div className="hero-attached-benefits-marquee-container">
            {/* Track 1 */}
            <div className="hero-attached-benefits-track">
              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="m12 6-2 4h4l-2 4" /></svg>
                <div>
                  <h4>Japan Movement</h4>
                  <span>UAE Registered Brand</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                <div>
                  <h4>International Warranty</h4>
                  <span>Sri Lanka & UAE</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="2" ry="2" /><line x1="16" y1="8" x2="20" y2="8" /><line x1="16" y1="12" x2="22" y2="12" /></svg>
                <div>
                  <h4>Free Shipping</h4>
                  <span>Island-wide in Sri Lanka</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>
                <div>
                  <h4>Easy Returns</h4>
                  <span>Within 14 Days</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                <div>
                  <h4>Secure Payments</h4>
                  <span>100% Secure Checkout with Payments.lk</span>
                </div>
              </div>
            </div>

            {/* Track 2 (Duplicate for Seamless Infinite Marquee Loop on Mobile) */}
            <div className="hero-attached-benefits-track duplicate" aria-hidden="true">
              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="m12 6-2 4h4l-2 4" /></svg>
                <div>
                  <h4>Japan Movement</h4>
                  <span>UAE Registered Brand</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                <div>
                  <h4>International Warranty</h4>
                  <span>Sri Lanka & UAE</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="2" ry="2" /><line x1="16" y1="8" x2="20" y2="8" /><line x1="16" y1="12" x2="22" y2="12" /></svg>
                <div>
                  <h4>Free Shipping</h4>
                  <span>Island-wide in Sri Lanka</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>
                <div>
                  <h4>Easy Returns</h4>
                  <span>Within 14 Days</span>
                </div>
              </div>

              <div className="hero-attached-benefit-item">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                <div>
                  <h4>Secure Payments</h4>
                  <span>100% Secure Checkout with Payments.lk</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── MAIN CONTENT ── */}
      <div id="womens-catalog" style={{ maxWidth: '1400px', margin: '0 auto', padding: '20px 24px 100px' }}>

        {/* ── FILTER TOOLBAR ── */}
        <div className="womens-toolbar-container">
          
          {/* Search Box */}
          <div className="womens-toolbar-search">
            <div style={{ position: 'relative', width: '100%' }}>
              <input 
                type="text" 
                placeholder="Search women's watches..." 
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                aria-label="Search women's watches"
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
                  display: 'block'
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

          {/* Section Pills */}
          <div className="womens-toolbar-pills no-scrollbar">
            {(['all', 'sports', 'luxury', 'new', 'limited'] as const).map(sec => (
              <button
                key={sec}
                onClick={() => setSelectedSection(sec)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 500,
                  letterSpacing: '0.1em',
                  cursor: 'pointer',
                  border: selectedSection === sec ? '1px solid #141414' : '1px solid rgba(20,20,20,0.1)',
                  background: selectedSection === sec ? '#141414' : '#F8F7F4',
                  color: selectedSection === sec ? '#ffffff' : '#555555',
                  transition: 'all 0.2s ease',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                {sec === 'all' ? 'All' : sec === 'sports' ? 'Sports' : sec === 'luxury' ? 'Classic' : sec === 'new' ? 'New Arrivals' : 'Limited'}
              </button>
            ))}
          </div>

          {/* Occasion & Price Dropdowns */}
          <div className="womens-toolbar-dropdowns">
            <select
              value={selectedGift}
              onChange={e => setSelectedGift(e.target.value)}
              aria-label="Filter by season and occasion"
              className="womens-toolbar-select"
            >
              <option value="all">All Seasons & Occasions</option>
              {giftCategories.map(cat => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.label}
                </option>
              ))}
            </select>

            <select 
              value={priceSort} 
              onChange={e => setPriceSort(e.target.value as any)}
              aria-label="Sort by price"
              className="womens-toolbar-select"
            >
              <option value="none">Sort by Price</option>
              <option value="low-to-high">Price: Low to High</option>
              <option value="high-to-low">Price: High to Low</option>
            </select>
          </div>
        </div>

        {/* ── PRODUCT GRID ── */}
        {loading ? (
          <ProductCardSkeletonGrid count={8} />
        ) : error ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#ff3b30' }}>
            <p>{error}</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '80px 20px', background: '#fff', borderRadius: '12px', border: '1px border rgba(26,18,9,0.06)' }}>
            <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '24px', margin: '0 0 10px' }}>No Timepieces Found</h3>
            <p style={{ color: 'rgba(26,18,9,0.5)', fontSize: '13px', margin: '0 0 20px' }}>Try resetting your filter selection or search query.</p>
            <button onClick={() => { setSelectedSection('all'); setSelectedGift('all'); setPriceSort('none'); setSearchQuery(''); }} style={{ padding: '10px 24px', background: '#8b6914', color: '#fff', border: 'none', borderRadius: '4px', fontSize: '11px', letterSpacing: '0.15em', textTransform: 'uppercase', cursor: 'pointer' }}>Reset All Filters</button>
          </div>
        ) : (
          <div className="product-grid">
            {filteredProducts.map(product => (
              <ProductCard
                key={product._id}
                product={product}
                convertPrice={convertPrice}
                addToCart={addToCart}
                toggleWishlist={toggleWishlist}
                isWishlisted={Boolean(product._id && wishlist.includes(product._id))}
                ratingData={product._id ? reviewRatings[product._id] : undefined}
              />
            ))}
          </div>
        )}

        {/* Black Moving Marquee Ribbon & VIP Newsletter Card */}
        <NewsletterCard imageSrc="/winsor_girl_G.png" badgeText="WINSOR LADIES CONCIERGE" />
      </div>
    </div>
  );
}

export default function WomensCollectionPage() {
  return (
    <Suspense fallback={
      <>
        <h1 className="sr-only">Women&apos;s Collection</h1>
        <WinsorLoader fullScreen size="lg" label="Loading Women's Collection…" />
      </>
    }>
      <WomensCollectionContent />
    </Suspense>
  );
}
