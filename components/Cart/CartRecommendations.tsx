'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { IProduct } from '@/types';
import { getProductHref } from '@/lib/productUrl';

interface CartRecommendationsProps {
  excludeIds: string[];
  convertPrice: (priceLkr: number) => string;
  onQuickAdd: (product: IProduct) => void;
}

export default function CartRecommendations({
  excludeIds,
  convertPrice,
  onQuickAdd,
}: CartRecommendationsProps) {
  const [items, setItems] = useState<IProduct[]>([]);
  const [addedId, setAddedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    fetch('/api/products?type=watch&fields=card&limit=8', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.success || !Array.isArray(data.data)) return;
        setItems(data.data as IProduct[]);
      })
      .catch(() => {});

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const visibleItems = items
    .filter((p) => p._id && !p.isSoldOut && !excludeIds.includes(p._id))
    .slice(0, 4);

  if (visibleItems.length === 0) return null;

  const handleAdd = (prod: IProduct) => {
    onQuickAdd(prod);
    if (prod._id) {
      setAddedId(prod._id);
      setTimeout(() => setAddedId((prev) => (prev === prod._id ? null : prev)), 1400);
    }
  };

  return (
    <section className="cart-recs-section" aria-label="Recommended timepieces">
      <style>{`
        .cart-recs-section {
          margin-top: 44px;
          padding-top: 32px;
          border-top: 1px solid rgba(20, 16, 10, 0.08);
        }
        .cart-recs-head {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 20px;
          flex-wrap: wrap;
        }
        .cart-recs-eyebrow {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.2em;
          text-transform: uppercase;
          color: #8B6914;
          margin: 0 0 4px;
        }
        .cart-recs-title {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: clamp(24px, 2.8vw, 30px);
          font-weight: 500;
          color: #141414;
          margin: 0;
          line-height: 1.15;
        }
        .cart-recs-all-link {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: #8B6914;
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .cart-recs-all-link:hover {
          text-decoration: underline;
        }

        .cart-recs-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 18px;
        }
        .cart-rec-card {
          background: #FFFFFF;
          border: 1px solid rgba(20, 16, 10, 0.08);
          border-radius: 14px;
          padding: 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          transition: transform 0.22s ease, box-shadow 0.22s ease, border-color 0.22s ease;
        }
        .cart-rec-card:hover {
          transform: translateY(-2px);
          border-color: rgba(139, 105, 20, 0.34);
          box-shadow: 0 12px 26px rgba(20, 16, 10, 0.07);
        }
        .cart-rec-thumb {
          display: block;
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 10px;
          background: #FAF8F4;
          border: 1px solid rgba(139, 105, 20, 0.1);
          overflow: hidden;
          position: relative;
        }
        .cart-rec-thumb img {
          width: 100%;
          height: 100%;
          object-fit: contain;
          padding: 10px;
          box-sizing: border-box;
          transition: transform 0.3s ease;
        }
        .cart-rec-card:hover .cart-rec-thumb img {
          transform: scale(1.05);
        }
        .cart-rec-name {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: 17px;
          font-weight: 600;
          color: #141414;
          text-decoration: none;
          line-height: 1.25;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
          min-height: 42px;
        }
        .cart-rec-name:hover {
          color: #8B6914;
        }
        .cart-rec-footer {
          margin-top: auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding-top: 8px;
          border-top: 1px solid rgba(20, 16, 10, 0.06);
        }
        .cart-rec-price {
          font-family: 'Jost', sans-serif;
          font-size: 14px;
          font-weight: 700;
          color: #141414;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }
        .cart-rec-add-btn {
          height: 32px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1.2px solid rgba(139, 105, 20, 0.45);
          background: #FFFDF7;
          color: #7A5C10;
          font-family: 'Jost', sans-serif;
          font-size: 10.5px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          cursor: pointer;
          white-space: nowrap;
          transition: all 0.18s ease;
        }
        .cart-rec-add-btn:hover {
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          border-color: #8B6914;
          color: #ffffff;
        }
        .cart-rec-add-btn.added {
          background: #15803D;
          border-color: #15803D;
          color: #ffffff;
        }

        @media (max-width: 960px) {
          .cart-recs-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 12px;
          }
        }
        @media (max-width: 560px) {
          .cart-recs-section {
            margin-top: 28px;
            padding-top: 22px;
          }
          .cart-recs-grid {
            display: flex;
            overflow-x: auto;
            gap: 12px;
            padding-bottom: 6px;
            scroll-snap-type: x mandatory;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
          }
          .cart-recs-grid::-webkit-scrollbar {
            display: none;
          }
          .cart-rec-card {
            flex: 0 0 185px;
            scroll-snap-align: start;
            padding: 11px;
          }
          .cart-rec-name {
            font-size: 15px;
            min-height: 36px;
          }
          .cart-rec-price {
            font-size: 13px;
          }
          .cart-rec-add-btn {
            padding: 0 10px;
            font-size: 10px;
          }
        }
      `}</style>

      <div className="cart-recs-head">
        <div>
          <p className="cart-recs-eyebrow">Complete Your Collection</p>
          <h2 className="cart-recs-title">Customers Also Paired With</h2>
        </div>
        <Link href="/collections" className="cart-recs-all-link">
          View All Timepieces →
        </Link>
      </div>

      <div className="cart-recs-grid">
        {visibleItems.map((prod) => {
          const thumb =
            prod.colorVariants?.[0]?.image?.url ||
            prod.thumbnail?.url ||
            '/winsor_hero_backgroundremoved.webp';
          const isAdded = addedId === prod._id;

          return (
            <div key={prod._id} className="cart-rec-card">
              <Link href={getProductHref(prod)} className="cart-rec-thumb">
                <img src={thumb} alt={prod.title} loading="lazy" />
              </Link>
              <Link href={getProductHref(prod)} className="cart-rec-name">
                {prod.title}
              </Link>
              <div className="cart-rec-footer">
                <span className="cart-rec-price">{convertPrice(prod.price)}</span>
                <button
                  type="button"
                  className={`cart-rec-add-btn${isAdded ? ' added' : ''}`}
                  onClick={() => handleAdd(prod)}
                >
                  {isAdded ? '✓ Added' : '+ Add'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
