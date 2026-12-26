import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Review from '@/lib/models/Review';
import Product from '@/lib/models/Product';
import { verifyPermissions } from '@/lib/authHelper';
import { checkApprovalGate } from '@/lib/approvalGate';

// GET: List all reviews (with filters for fake vs real)
export async function GET(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['reviews_read', 'reviews_moderate', 'reviews_fake_manage', 'reviews_delete'], 'any');
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || 'all'; // 'all' | 'real' | 'fake'

    const filter: any = {};
    if (type === 'real') {
      filter.isFake = false;
    } else if (type === 'fake') {
      filter.isFake = true;
    }

    const reviews = await Review.find(filter)
      .populate({
        path: 'productId',
        select: 'title modelNo thumbnail',
        model: Product,
      })
      .sort({ createdAt: -1 });

    return NextResponse.json({ success: true, data: reviews });
  } catch (error: any) {
    console.error('Admin fetch reviews error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}

// POST: Create a fake/mock review
export async function POST(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['reviews_fake_manage']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();
    const body = await req.json();
    const { productId, rating, comment, username, userAvatar, images, isAnonymous, createdAt } = body;

    const trimmedComment = typeof comment === 'string' ? comment.trim() : '';
    const trimmedUsername =
      typeof username === 'string' && username.trim()
        ? username.trim()
        : isAnonymous
          ? 'Anonymous Patron'
          : '';
    const numericRating = Number(rating);

    if (!productId || !trimmedComment || !trimmedUsername || !Number.isFinite(numericRating)) {
      return NextResponse.json(
        { success: false, error: 'Missing required mock review fields' },
        { status: 400 }
      );
    }

    if (numericRating < 1 || numericRating > 5) {
      return NextResponse.json(
        { success: false, error: 'Rating must be between 1 and 5 stars' },
        { status: 400 }
      );
    }

    if (!mongoose.Types.ObjectId.isValid(String(productId))) {
      return NextResponse.json(
        { success: false, error: 'Invalid product ID' },
        { status: 400 }
      );
    }

    const safeImages = Array.isArray(images)
      ? images.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];
    if (safeImages.length > 2) {
      return NextResponse.json(
        { success: false, error: 'A review can have at most 2 images' },
        { status: 400 }
      );
    }

    let parsedDate: Date | null = null;
    if (createdAt) {
      const candidate = new Date(createdAt);
      if (Number.isNaN(candidate.getTime())) {
        return NextResponse.json(
          { success: false, error: 'Invalid review date provided' },
          { status: 400 }
        );
      }
      parsedDate = candidate;
    }

    // Verify product exists
    const product = await Product.findById(productId);
    if (!product) {
      return NextResponse.json({ success: false, error: 'Product not found' }, { status: 400 });
    }

    const normalizedPayload = {
      productId: String(productId),
      rating: Math.round(numericRating),
      comment: trimmedComment,
      username: trimmedUsername,
      userAvatar: userAvatar || null,
      images: safeImages,
      isAnonymous: !!isAnonymous,
      createdAt: parsedDate ? parsedDate.toISOString() : null,
    };

    // ── Approval Gate ─────────────────────────────────────────────────────────
    const gate = await checkApprovalGate(auth, 'fake_review_create', normalizedPayload);
    if (gate.intercepted) return gate.response!;
    // ─────────────────────────────────────────────────────────────────────────

    const reviewObj: any = {
      productId: normalizedPayload.productId,
      userId: 'admin_mock_user',
      username: normalizedPayload.username,
      userAvatar: normalizedPayload.userAvatar,
      rating: normalizedPayload.rating,
      comment: normalizedPayload.comment,
      images: normalizedPayload.images,
      isAnonymous: normalizedPayload.isAnonymous,
      isFake: true,
      status: 'approved', // Fake reviews are automatically approved
    };

    if (parsedDate) {
      reviewObj.createdAt = parsedDate;
    }

    const newReview = await Review.create(reviewObj);

    return NextResponse.json({ success: true, data: newReview });
  } catch (error: any) {
    console.error('Admin create mock review error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}

// PUT: Approve / reject customer reviews
export async function PUT(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['reviews_moderate']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    if (auth.requiresApproval) {
      return NextResponse.json(
        { success: false, error: 'Staff accounts subject to approval cannot moderate reviews directly. Admin approval required.' },
        { status: 403 }
      );
    }

    await connectDB();
    const body = await req.json();
    const { reviewId, status } = body;

    if (!reviewId || !['approved', 'rejected'].includes(status)) {
      return NextResponse.json(
        { success: false, error: 'Review ID and valid status (approved/rejected) are required' },
        { status: 400 }
      );
    }

    const updatedReview = await Review.findByIdAndUpdate(
      reviewId,
      { status },
      { new: true }
    );

    if (!updatedReview) {
      return NextResponse.json({ success: false, error: 'Review not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: updatedReview });
  } catch (error: any) {
    console.error('Admin update review status error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}

// DELETE: Delete a review (fake or real)
export async function DELETE(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['reviews_delete']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    if (auth.requiresApproval) {
      return NextResponse.json(
        { success: false, error: 'Staff accounts subject to approval cannot delete reviews directly.' },
        { status: 403 }
      );
    }

    await connectDB();
    const { searchParams } = new URL(req.url);
    const reviewId = searchParams.get('reviewId');

    if (!reviewId) {
      return NextResponse.json({ success: false, error: 'Review ID is required' }, { status: 400 });
    }

    const deletedReview = await Review.findByIdAndDelete(reviewId);
    if (!deletedReview) {
      return NextResponse.json({ success: false, error: 'Review not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, message: 'Review deleted successfully' });
  } catch (error: any) {
    console.error('Admin delete review error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
