import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { connectDB } from '@/lib/db';
import Cart from '@/lib/models/Cart';
// Import Product model to register it in Mongoose schemas for populate
import Product from '@/lib/models/Product';

export async function GET(req: NextRequest) {
  try {
    const userId = await getVerifiedClerkUserId(req);
    const queryClerkId = req.nextUrl.searchParams.get('clerkId')?.trim();

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Please sign in.' },
        { status: 401 }
      );
    }

    if (queryClerkId && queryClerkId !== userId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden. Account session mismatch.' },
        { status: 403 }
      );
    }

    await connectDB();

    // Populate the product details
    const cart = await Cart.findOne({ clerkId: userId }).populate({
      path: 'items.productId',
      model: Product,
    });

    if (!cart) {
      return NextResponse.json({ success: true, data: { clerkId: userId, items: [] } });
    }

    // Filter out items where the product no longer exists
    const validItems = cart.items.filter((item: any) => item.productId !== null);
    if (validItems.length !== cart.items.length) {
      cart.items = validItems;
      await cart.save();
    }

    return NextResponse.json({ success: true, data: cart });
  } catch (error: any) {
    console.error('Fetch customer cart API error:', error);
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getVerifiedClerkUserId(req);

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Please sign in.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 }
      );
    }

    const { items, clerkId } = body;

    if (typeof clerkId === 'string' && clerkId.trim() && clerkId.trim() !== userId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden. Account session mismatch.' },
        { status: 403 }
      );
    }

    if (!Array.isArray(items)) {
      return NextResponse.json(
        { success: false, error: 'Items array is required' },
        { status: 400 }
      );
    }

    if (items.length > 50) {
      return NextResponse.json(
        { success: false, error: 'Cart cannot contain more than 50 line items' },
        { status: 400 }
      );
    }

    // Validate items strictly
    const formattedItems: { productId: string; quantity: number; colorVariant: string }[] = [];
    for (const item of items) {
      const productId = typeof item?.productId === 'string' ? item.productId.trim() : '';
      if (!/^[a-fA-F0-9]{24}$/.test(productId)) {
        return NextResponse.json(
          { success: false, error: 'Each cart item must have a valid productId' },
          { status: 400 }
        );
      }
      formattedItems.push({
        productId,
        quantity: Math.min(99, Math.max(1, Math.floor(Number(item?.quantity) || 1))),
        colorVariant: typeof item?.colorVariant === 'string' ? item.colorVariant.trim().slice(0, 100) : '',
      });
    }

    await connectDB();

    // Find and update or create
    const cart = await Cart.findOneAndUpdate(
      { clerkId: userId },
      { items: formattedItems },
      { new: true, upsert: true }
    ).populate({
      path: 'items.productId',
      model: Product,
    });

    return NextResponse.json({ success: true, data: cart });
  } catch (error: any) {
    console.error('Save customer cart API error:', error);
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}
