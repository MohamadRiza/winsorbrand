'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { IProduct } from '@/types';

export interface UsePaginatedProductsOptions {
  type?: 'watch' | 'accessory';
  gender?: string;
  section?: string;
  sectionMode?: 'strict' | 'fuzzy';
  gift?: string;
  search?: string;
  sort?: 'none' | 'low-to-high' | 'high-to-low';
  pageSize?: number;
}

export function usePaginatedProducts(options: UsePaginatedProductsOptions) {
  const {
    type = 'watch',
    gender,
    section,
    sectionMode = 'fuzzy',
    gift,
    search = '',
    sort = 'none',
    pageSize = 50,
  } = options;

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [products, setProducts] = useState<IProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [reviewRatings, setReviewRatings] = useState<
    Record<string, { averageRating: number; reviewCount: number }>
  >({});

  const fetchedRatingIdsRef = useRef<Set<string>>(new Set());
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const isLoadingMoreRef = useRef(false);
  const requestGenRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const buildUrl = useCallback(
    (targetPage: number) => {
      const params = new URLSearchParams({
        fields: 'card',
        page: String(targetPage),
        limit: String(pageSize),
      });
      if (type) params.set('type', type);
      if (gender && gender !== 'all') params.set('gender', gender);
      if (section && section !== 'all') {
        params.set('section', section);
        if (sectionMode === 'fuzzy') params.set('sectionMode', 'fuzzy');
      }
      if (gift && gift !== 'all') params.set('gift', gift);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (sort && sort !== 'none') params.set('sort', sort);
      return `/api/products?${params.toString()}`;
    },
    [type, gender, section, sectionMode, gift, debouncedSearch, sort, pageSize]
  );

  // Initial load & reset to page 1 when filters change
  useEffect(() => {
    const gen = ++requestGenRef.current;
    isLoadingMoreRef.current = false;
    const controller = new AbortController();

    async function loadFirstPage() {
      try {
        setLoading(true);
        setLoadingMore(false);
        setError(null);

        const res = await fetch(buildUrl(1), { signal: controller.signal });
        const prodData = await res.json();
        if (gen !== requestGenRef.current) return;

        if (!prodData.success) {
          throw new Error(prodData.error || 'Failed to fetch timepieces');
        }

        const incoming: IProduct[] = Array.isArray(prodData.data) ? prodData.data : [];
        setProducts(incoming);
        setPage(1);

        const pagination = prodData.pagination;
        if (pagination && typeof pagination.hasMore === 'boolean') {
          setHasMore(pagination.hasMore && incoming.length > 0);
          setTotalCount(typeof pagination.total === 'number' ? pagination.total : incoming.length);
        } else {
          setHasMore(false);
          setTotalCount(incoming.length);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError' || gen !== requestGenRef.current) return;
        setError(err?.message || 'Error loading products');
      } finally {
        if (gen === requestGenRef.current) {
          setLoading(false);
        }
      }
    }

    loadFirstPage();
    return () => controller.abort();
  }, [buildUrl]);

  const loadMore = useCallback(async () => {
    if (!hasMore || loading || isLoadingMoreRef.current) return;
    isLoadingMoreRef.current = true;
    const gen = requestGenRef.current;
    const nextPage = page + 1;

    try {
      setLoadingMore(true);
      const res = await fetch(buildUrl(nextPage));
      const prodData = await res.json();
      if (gen !== requestGenRef.current) return;

      if (prodData.success) {
        const incoming: IProduct[] = Array.isArray(prodData.data) ? prodData.data : [];
        setProducts((prev) => {
          const seen = new Set(prev.map((p) => p._id));
          const uniqueNew = incoming.filter((p) => p._id && !seen.has(p._id));
          return [...prev, ...uniqueNew];
        });
        setPage(nextPage);

        const pagination = prodData.pagination;
        if (pagination && typeof pagination.total === 'number') {
          setTotalCount(pagination.total);
        }
        setHasMore(Boolean(pagination?.hasMore) && incoming.length > 0);
      }
    } catch {
      // ignore transient pagination error
    } finally {
      if (gen === requestGenRef.current) {
        setLoadingMore(false);
      }
      isLoadingMoreRef.current = false;
    }
  }, [hasMore, loading, page, buildUrl]);

  // Auto-load next 50 products when shopper scrolls near (or fast-scrolls past) bottom of grid
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMore || loading) return;

    const checkPosition = () => {
      if (!sentinel) return;
      const rect = sentinel.getBoundingClientRect();
      if (rect.top <= window.innerHeight + 700) {
        loadMore();
      }
    };

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            loadMore();
          }
        },
        { rootMargin: '700px 0px', threshold: 0.01 }
      );
      observer.observe(sentinel);
    }

    window.addEventListener('scroll', checkPosition, { passive: true });
    checkPosition();

    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('scroll', checkPosition);
    };
  }, [hasMore, loading, loadMore]);

  // Incremental ratings fetch — only requests ratings for newly appended products
  useEffect(() => {
    if (products.length === 0) return;
    const missingIds = products
      .map((p) => p._id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0 && !fetchedRatingIdsRef.current.has(id));

    if (missingIds.length === 0) return;
    missingIds.forEach((id) => fetchedRatingIdsRef.current.add(id));

    for (let i = 0; i < missingIds.length; i += 100) {
      const batch = missingIds.slice(i, i + 100);
      fetch(`/api/reviews/ratings?ids=${batch.join(',')}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.success && data.data) {
            setReviewRatings((prev) => ({ ...prev, ...data.data }));
          }
        })
        .catch(() => {
          batch.forEach((id) => fetchedRatingIdsRef.current.delete(id));
        });
    }
  }, [products]);

  return {
    products,
    loading,
    loadingMore,
    error,
    hasMore,
    totalCount,
    reviewRatings,
    loadMore,
    loadMoreSentinelRef,
  };
}
