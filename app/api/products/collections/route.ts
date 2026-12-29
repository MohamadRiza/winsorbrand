// app/api/products/collections/route.ts
// GET /api/products/collections?section=featured (1 random item from each of the 5 homepage collections — 2 fast DB queries)
// GET /api/products/collections?section=sports&limit=10 (products filtered by specific collection)

import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';

export type CollectionSection =
  | 'sports'
  | 'new'
  | 'luxury'
  | 'limited'
  | 'bestsellers'
  | 'accessories'
  | 'featured';

const PRODUCT_SELECT =
  'title modelNo price thumbnail colorVariants stickerEnabled stickerText collectionSections images specifications description productType accessoryCategory';

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function matchesWatchBucket(
  item: any,
  key: 'sports' | 'luxury' | 'limited' | 'new'
): boolean {
  if (Array.isArray(item?.collectionSections) && item.collectionSections.includes(key)) {
    return true;
  }
  const haystack = `${item?.stickerText || ''} ${item?.title || ''}`.toLowerCase();
  if (key === 'luxury') return /\b(luxury|classic)\b/.test(haystack);
  if (key === 'sports') return /\bsport(s)?\b/.test(haystack);
  if (key === 'limited') return /\blimited\b/.test(haystack);
  if (key === 'new') return /\bnew\b/.test(haystack);
  return false;
}

function pickRandomUnique(
  candidates: any[],
  usedIds: Set<string>,
  fallbackPool?: any[]
): any | null {
  const shuffled = shuffleArray(candidates || []);
  for (const item of shuffled) {
    const id = String(item?._id || '');
    if (id && !usedIds.has(id)) {
      usedIds.add(id);
      return item;
    }
  }
  if (fallbackPool && fallbackPool.length > 0) {
    const shuffledFallback = shuffleArray(fallbackPool);
    for (const item of shuffledFallback) {
      const id = String(item?._id || '');
      if (id && !usedIds.has(id)) {
        usedIds.add(id);
        return item;
      }
    }
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    await connectDB();

    const section = req.nextUrl.searchParams.get('section') as CollectionSection | null;
    const limit = parseInt(req.nextUrl.searchParams.get('limit') ?? '10', 10);

    // Strictly enforce isActive: true, showOnHome: true, and exclude accessories for watch collections
    const watchBaseFilter: Record<string, unknown> = {
      isActive: true,
      showOnHome: true,
      productType: { $ne: 'accessory' },
      collectionSections: { $ne: 'accessories' },
    };

    // Fast 2-query curated randomized homepage mix:
    // 1 Sports + 1 Classic + 1 Limited Edition + 1 New Arrivals + 1 Accessories (deduplicated)
    if (section === 'featured') {
      const [homeWatches, accessoriesPool] = await Promise.all([
        Product.find(watchBaseFilter).select(PRODUCT_SELECT).sort({ createdAt: -1 }).limit(60).lean(),
        Product.find({
          isActive: true,
          $or: [{ productType: 'accessory' }, { collectionSections: 'accessories' }],
        })
          .select(PRODUCT_SELECT)
          .sort({ showOnHome: -1, createdAt: -1 })
          .limit(20)
          .lean(),
      ]);

      // Fallback to any active watches only if showOnHome yielded fewer than 4 watches
      let watchPool: any[] = homeWatches || [];
      if (watchPool.length < 4) {
        watchPool = await Product.find({
          isActive: true,
          productType: { $ne: 'accessory' },
          collectionSections: { $ne: 'accessories' },
        })
          .select(PRODUCT_SELECT)
          .sort({ createdAt: -1 })
          .limit(30)
          .lean();
      }

      const usedIds = new Set<string>();
      const curatedSlots: Array<{
        key: 'sports' | 'luxury' | 'limited' | 'new' | 'accessories';
        label: string;
        pool: any[];
        allowWatchFallback: boolean;
      }> = [
        {
          key: 'sports',
          label: 'Sports',
          pool: watchPool.filter((w) => matchesWatchBucket(w, 'sports')),
          allowWatchFallback: true,
        },
        {
          key: 'luxury',
          label: 'Classic',
          pool: watchPool.filter((w) => matchesWatchBucket(w, 'luxury')),
          allowWatchFallback: true,
        },
        {
          key: 'limited',
          label: 'Limited Edition',
          pool: watchPool.filter((w) => matchesWatchBucket(w, 'limited')),
          allowWatchFallback: true,
        },
        {
          key: 'new',
          label: 'New Arrivals',
          pool: watchPool.filter((w) => matchesWatchBucket(w, 'new')),
          allowWatchFallback: true,
        },
        {
          key: 'accessories',
          label: 'Accessories',
          pool: accessoriesPool || [],
          allowWatchFallback: false,
        },
      ];

      const featuredList: any[] = [];
      for (const slot of curatedSlots) {
        const picked = pickRandomUnique(
          slot.pool,
          usedIds,
          slot.allowWatchFallback ? watchPool : undefined
        );
        if (picked) {
          featuredList.push({
            ...picked,
            featuredSection: slot.key,
            featuredSectionLabel: slot.label,
          });
        }
      }

      return NextResponse.json(
        { success: true, data: featuredList },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (section === 'accessories') {
      const accessories = await Product.find({
        isActive: true,
        $or: [{ productType: 'accessory' }, { collectionSections: 'accessories' }],
      })
        .select(PRODUCT_SELECT)
        .sort({ showOnHome: -1, createdAt: -1 })
        .limit(Math.min(limit, 10))
        .lean();

      return NextResponse.json({ success: true, data: accessories || [] });
    }

    const filter: Record<string, unknown> = { ...watchBaseFilter };

    if (section) {
      filter['$or'] = [
        { collectionSections: section },
        { stickerText: new RegExp(section, 'i') },
        { title: new RegExp(section, 'i') },
        { description: new RegExp(section, 'i') },
      ];
    }

    let products = await Product.find(filter)
      .select(PRODUCT_SELECT)
      .limit(Math.min(limit, 10))
      .sort({ createdAt: -1 })
      .lean();

    if (!products || products.length === 0) {
      products = await Product.find(watchBaseFilter)
        .select(PRODUCT_SELECT)
        .limit(Math.min(limit, 10))
        .sort({ createdAt: -1 })
        .lean();
    }

    return NextResponse.json({ success: true, data: products });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: String(error) },
      { status: 500 }
    );
  }
}
