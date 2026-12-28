// app/api/products/collections/route.ts
// GET /api/products/collections?section=sports&limit=10
// Returns products filtered by section flag (showOnHome must be true)

import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';

export type CollectionSection = 'sports' | 'new' | 'luxury' | 'limited' | 'bestsellers' | 'accessories';

export async function GET(req: NextRequest) {
  try {
    await connectDB();

    const section = req.nextUrl.searchParams.get('section') as CollectionSection | null;
    const limit   = parseInt(req.nextUrl.searchParams.get('limit') ?? '10', 10);

    if (section === 'accessories') {
      const accessories = await Product
        .find({
          isActive: true,
          $or: [
            { productType: 'accessory' },
            { collectionSections: 'accessories' },
          ],
        })
        .select('title modelNo price thumbnail colorVariants stickerEnabled stickerText collectionSections images specifications description productType accessoryCategory')
        .sort({ showOnHome: -1, createdAt: -1 })
        .limit(Math.min(limit, 10))
        .lean();

      return NextResponse.json({ success: true, data: accessories || [] });
    }

    // Strictly enforce isActive: true, showOnHome: true, and exclude accessories for watch collections
    const watchBaseFilter: Record<string, unknown> = {
      isActive: true,
      showOnHome: true,
      productType: { $ne: 'accessory' },
      collectionSections: { $ne: 'accessories' },
    };

    const filter: Record<string, unknown> = { ...watchBaseFilter };

    if (section) {
      filter['$or'] = [
        { collectionSections: section },
        { stickerText: new RegExp(section, 'i') },
        { title: new RegExp(section, 'i') },
        { description: new RegExp(section, 'i') }
      ];
    }

    let products = await Product
      .find(filter)
      .select('title modelNo price thumbnail colorVariants stickerEnabled stickerText collectionSections images specifications description productType')
      .limit(Math.min(limit, 10))
      .sort({ createdAt: -1 })
      .lean();

    if (!products || products.length === 0) {
      products = await Product
        .find(watchBaseFilter)
        .select('title modelNo price thumbnail colorVariants stickerEnabled stickerText collectionSections images specifications description productType')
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