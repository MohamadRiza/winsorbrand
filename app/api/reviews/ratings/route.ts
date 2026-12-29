// app/api/reviews/ratings/route.ts
// GET /api/reviews/ratings?ids=id1,id2,id3
// Returns average rating and review count for each product

import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Review from '@/lib/models/Review';

const MAX_PRODUCT_IDS = 150;

export async function GET(req: NextRequest) {
  try {
    const idsParam = req.nextUrl.searchParams.get('ids');
    if (!idsParam) {
      return NextResponse.json({ success: false, error: 'No product IDs provided' }, { status: 400 });
    }

    const rawIds = idsParam
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[a-fA-F0-9]{24}$/.test(s));

    const uniqueIds = Array.from(new Set(rawIds)).slice(0, MAX_PRODUCT_IDS);
    const cacheHeaders = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' };
    if (uniqueIds.length === 0) {
      return NextResponse.json({ success: true, data: {} }, { headers: cacheHeaders });
    }

    await connectDB();

    const objectIds = uniqueIds.map((id) => new mongoose.Types.ObjectId(id));

    // Aggregate average rating and count per product in one DB query
    const agg = await Review.aggregate([
      {
        $match: {
          productId: { $in: objectIds },
          status: 'approved',
        },
      },
      {
        $group: {
          _id: { $toString: '$productId' },
          averageRating: { $avg: '$rating' },
          reviewCount: { $sum: 1 },
        },
      },
    ]);

    const ratingsMap: Record<string, { averageRating: number; reviewCount: number }> = {};
    for (const item of agg) {
      ratingsMap[item._id] = {
        averageRating: Math.round(item.averageRating * 10) / 10,
        reviewCount: item.reviewCount,
      };
    }

    return NextResponse.json({ success: true, data: ratingsMap }, { headers: cacheHeaders });
  } catch (error: any) {
    console.error('Bulk ratings fetch error:', error);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}
