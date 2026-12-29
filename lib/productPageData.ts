import { cache } from 'react';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import Review from '@/lib/models/Review';

/**
 * Request-scoped deduplicated product lookup shared between `generateMetadata`
 * and the Server Component `Page` so MongoDB is queried ONCE per request instead of twice.
 */
export const getCachedProductById = cache(async (id: string): Promise<any | null> => {
  if (!id || !mongoose.isValidObjectId(id)) return null;
  try {
    await connectDB();
    const doc = await Product.findById(id).lean();
    if (!doc) return null;
    // Plain JSON-safe serialization for passing directly into Client Components
    return JSON.parse(JSON.stringify(doc));
  } catch {
    return null;
  }
});

/**
 * Request-scoped deduplicated approved reviews lookup for a product detail page.
 */
export const getCachedApprovedReviews = cache(async (productId: string): Promise<any[]> => {
  if (!productId || !mongoose.isValidObjectId(productId)) return [];
  try {
    await connectDB();
    const docs = await Review.find({ productId, status: 'approved' })
      .sort({ createdAt: -1 })
      .lean();
    return JSON.parse(JSON.stringify(docs || []));
  } catch {
    return [];
  }
});
