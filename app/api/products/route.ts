import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import { verifyPermissions } from '@/lib/authHelper';
import { checkApprovalGate } from '@/lib/approvalGate';

const CARD_FIELDS_SELECT =
  '_id title modelNo price thumbnail colorVariants stickerEnabled stickerText isSoldOut isActive isNewArrival productType accessoryCategory collectionSections giftCategories specifications watchShape createdAt';

const CARD_FIELDS_WITH_DESC_SELECT = `${CARD_FIELDS_SELECT} description`;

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

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getSpecValue(specs: any, keyLower: string): string {
  if (!specs || typeof specs !== 'object') return '';
  if (specs instanceof Map) {
    for (const [k, v] of specs.entries()) {
      if (String(k).toLowerCase() === keyLower) return String(v || '');
    }
    return '';
  }
  for (const k of Object.keys(specs)) {
    if (k.toLowerCase() === keyLower) return String(specs[k] || '');
  }
  return '';
}

function isAccessoryDoc(p: any): boolean {
  if (p?.productType === 'accessory') return true;
  if (Array.isArray(p?.collectionSections) && p.collectionSections.includes('accessories')) return true;
  const haystack = `${p?.title || ''} ${p?.description || ''} ${p?.stickerText || ''}`.toLowerCase();
  if (
    /\bwatch(es)?\b|\bchronograph\b|\btimepiece\b/.test(haystack) &&
    !/\bstrap\b|\bbox\b|\broll\b|\bpouch\b|\bwinder\b/.test(haystack)
  ) {
    return false;
  }
  return ACCESSORY_KEYWORDS.some((kw) => haystack.includes(kw));
}

function getWatchGender(p: any): 'Gents' | 'Ladies' | 'Unisex' {
  const genderSpec = getSpecValue(p?.specifications, 'gender').toLowerCase();
  if (genderSpec) {
    if (genderSpec.includes('lady') || genderSpec.includes('women') || genderSpec.includes('female') || genderSpec.includes('ladies')) {
      return 'Ladies';
    }
    if (genderSpec.includes('gent') || genderSpec.includes('men') || genderSpec.includes('male') || genderSpec.includes('gents')) {
      return 'Gents';
    }
    return 'Unisex';
  }
  const titleLower = String(p?.title || '').toLowerCase();
  const descLower = String(p?.description || '').toLowerCase();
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
}

function getAccessoryAudience(p: any): 'him' | 'her' | 'unisex' {
  const genderSpec = getSpecValue(p?.specifications, 'gender').toLowerCase();
  if (genderSpec) {
    if (/\b(ladies|lady|women|woman|female|her)\b/.test(genderSpec)) return 'her';
    if (/\b(gents|gent|men|man|male|him)\b/.test(genderSpec)) return 'him';
    if (/\b(unisex|both)\b/.test(genderSpec)) return 'unisex';
  }
  const haystack = `${p?.title || ''} ${p?.description || ''} ${p?.stickerText || ''}`.toLowerCase();
  if (/\b(ladies|women|woman|for her|clutch|handbag|purse)\b/.test(haystack)) return 'her';
  if (/\b(gents|men's|mens|for him|gentleman)\b/.test(haystack)) return 'him';
  return 'unisex';
}

function matchesAccessorySubType(p: any, type: string): boolean {
  if (!type || type === 'all') return true;
  const cat = String(p?.accessoryCategory || '').toLowerCase();
  if (cat) {
    if (type === 'belts') return cat === 'belts';
    if (type === 'wallets') return cat === 'wallets' || cat === 'cardholders';
    if (type === 'straps') return cat === 'straps';
    if (type === 'essentials') return cat === 'essentials';
  }
  const accTypeSpec = getSpecValue(p?.specifications, 'accessory type');
  const haystack = `${p?.title || ''} ${p?.description || ''} ${p?.stickerText || ''} ${accTypeSpec}`.toLowerCase();
  if (type === 'belts') return /\bbelt(s)?\b|\bbuckle\b/.test(haystack);
  if (type === 'wallets') return /\bwallet(s)?\b|\bcard\s?holder(s)?\b|\bbifold\b|\bbillfold\b|\bpurse\b/.test(haystack);
  if (type === 'straps') return /\bstrap(s)?\b|\bband\b|\bpouch\b|\broll\b|\bbox\b|\bwinder\b|\bcase\b|\bcare\b/.test(haystack);
  return (
    !matchesAccessorySubType(p, 'belts') &&
    !matchesAccessorySubType(p, 'wallets') &&
    !matchesAccessorySubType(p, 'straps')
  );
}

function matchesSectionFuzzy(p: any, sec: string): boolean {
  if (!sec || sec === 'all') return true;
  if (Array.isArray(p?.collectionSections) && p.collectionSections.includes(sec)) return true;
  const titleLower = String(p?.title || '').toLowerCase();
  const descLower = String(p?.description || '').toLowerCase();
  if (sec === 'sports') {
    return (
      titleLower.includes('sport') ||
      titleLower.includes('diver') ||
      titleLower.includes('chronograph') ||
      descLower.includes('sport')
    );
  }
  if (sec === 'luxury') {
    return (
      titleLower.includes('classic') ||
      titleLower.includes('luxury') ||
      titleLower.includes('executive') ||
      descLower.includes('classic') ||
      descLower.includes('luxury')
    );
  }
  if (sec === 'new') {
    return (
      Boolean(p?.isNewArrival) ||
      titleLower.includes('new') ||
      titleLower.includes('2026') ||
      titleLower.includes('latest')
    );
  }
  if (sec === 'limited') {
    return (
      titleLower.includes('limited') ||
      titleLower.includes('reserve') ||
      titleLower.includes('anniversary') ||
      titleLower.includes('edition') ||
      descLower.includes('limited')
    );
  }
  return false;
}

// GET /api/products
// Supports full backward compatibility when called without pagination/filter params,
// plus opt-in fast 50-by-50 pagination, card projection (`fields=card`), type, filters, search, and sort.
export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const sp = req.nextUrl.searchParams;
    const home = sp.get('home');
    const includeInactiveParam = sp.get('includeInactive') === 'true';

    const typeParam = (sp.get('type') || '').toLowerCase().trim(); // 'watch' | 'accessory'
    const fieldsParam = (sp.get('fields') || '').toLowerCase().trim(); // 'card'
    const pageParam = sp.get('page');
    const limitParam = sp.get('limit');
    const searchParam = (sp.get('search') || '').trim().slice(0, 120);
    const genderParam = (sp.get('gender') || '').toLowerCase().trim(); // 'gents' | 'ladies' | 'gifts'
    const audienceParam = (sp.get('audience') || '').toLowerCase().trim(); // 'him' | 'her' | 'unisex'
    const accessoryTypeParam = (sp.get('accessoryType') || '').toLowerCase().trim(); // 'belts' | 'wallets' | 'straps' | 'essentials'
    const sectionParam = (sp.get('section') || '').toLowerCase().trim();
    const sectionModeParam = (sp.get('sectionMode') || '').toLowerCase().trim(); // 'strict' | 'fuzzy'
    const giftParam = (sp.get('gift') || '').trim();
    const sortParam = (sp.get('sort') || '').toLowerCase().trim(); // 'low-to-high' | 'high-to-low'
    const excludeParam = (sp.get('exclude') || '').trim();
    const preferGenderParam = (sp.get('preferGender') || '').toLowerCase().trim(); // 'gents' | 'ladies'

    const isAdminCookie = Boolean(req.cookies.get('admin_access_token')?.value);
    let allowInactive = false;
    if (includeInactiveParam && isAdminCookie) {
      const auth = await verifyPermissions(req);
      allowInactive = auth.authorized;
    }

    const cacheHeaders = isAdminCookie
      ? { 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' };

    const isEnhancedQuery = Boolean(
      typeParam ||
        fieldsParam ||
        pageParam !== null ||
        limitParam !== null ||
        searchParam ||
        (genderParam && genderParam !== 'all') ||
        (audienceParam && audienceParam !== 'all') ||
        (accessoryTypeParam && accessoryTypeParam !== 'all') ||
        (sectionParam && sectionParam !== 'all') ||
        (giftParam && giftParam !== 'all') ||
        (sortParam && sortParam !== 'none') ||
        excludeParam ||
        preferGenderParam
    );

    // ── Legacy fast path (100% backward compatible for Admin & existing callers) ──
    if (!isEnhancedQuery) {
      const filter =
        home === 'true'
          ? { isActive: true, showOnHome: true }
          : allowInactive
            ? {}
            : { isActive: true };

      const products = await Product.find(filter).sort({ createdAt: -1 }).lean();
      return NextResponse.json({ success: true, data: products }, { headers: cacheHeaders });
    }

    // ── Enhanced Paginated / Lightweight Storefront Query Path ──
    const page = Math.max(1, parseInt(pageParam || '1', 10) || 1);
    const hasPagination = pageParam !== null || limitParam !== null;
    const limit = hasPagination
      ? Math.min(100, Math.max(1, parseInt(limitParam || '50', 10) || 50))
      : 50;

    const filter: Record<string, any> =
      home === 'true'
        ? { isActive: true, showOnHome: true }
        : allowInactive
          ? {}
          : { isActive: true };

    if (typeParam === 'watch') {
      filter.productType = { $ne: 'accessory' };
      filter.collectionSections = { $ne: 'accessories' };
    }

    if (sectionParam && sectionParam !== 'all' && sectionModeParam !== 'fuzzy') {
      filter.collectionSections = sectionParam;
    }

    if (giftParam && giftParam !== 'all') {
      filter.giftCategories = giftParam;
    } else if (genderParam === 'gifts') {
      filter.giftCategories = { $exists: true, $ne: [] };
    }

    if (excludeParam && /^[a-fA-F0-9]{24}$/.test(excludeParam)) {
      filter._id = { $ne: new mongoose.Types.ObjectId(excludeParam) };
    }

    if (searchParam) {
      const re = new RegExp(escapeRegex(searchParam), 'i');
      filter.$or = [{ title: re }, { modelNo: re }, { description: re }];
    }

    const sortSpec: Record<string, 1 | -1> =
      sortParam === 'low-to-high'
        ? { price: 1, createdAt: -1 }
        : sortParam === 'high-to-low'
          ? { price: -1, createdAt: -1 }
          : { createdAt: -1 };

    const isCardOnly = fieldsParam === 'card';
    const useFuzzySection = sectionModeParam === 'fuzzy' && Boolean(sectionParam && sectionParam !== 'all');
    const needsJsPredicate =
      typeParam === 'accessory' ||
      genderParam === 'gents' ||
      genderParam === 'ladies' ||
      (audienceParam && audienceParam !== 'all') ||
      (accessoryTypeParam && accessoryTypeParam !== 'all') ||
      useFuzzySection ||
      Boolean(preferGenderParam);

    if (!needsJsPredicate) {
      // Pure indexed MongoDB skip + limit + countDocuments
      const skip = (page - 1) * limit;
      let query = Product.find(filter).sort(sortSpec).skip(skip).limit(limit);
      if (isCardOnly) {
        query = query.select(CARD_FIELDS_SELECT);
      }

      const [products, total] = await Promise.all([
        query.lean(),
        Product.countDocuments(filter),
      ]);

      return NextResponse.json(
        {
          success: true,
          data: products,
          pagination: {
            page,
            limit,
            total,
            hasMore: skip + products.length < total,
          },
        },
        { headers: cacheHeaders }
      );
    }

    // Filtered / legacy-compatible predicate path: fetch lightweight docs, filter accurately, paginate 50-by-50
    let candidateQuery = Product.find(filter).sort(sortSpec);
    if (isCardOnly) {
      candidateQuery = candidateQuery.select(CARD_FIELDS_WITH_DESC_SELECT);
    }
    let candidates: any[] = await candidateQuery.lean();

    if (typeParam === 'accessory') {
      candidates = candidates.filter(isAccessoryDoc);
    }

    if (genderParam === 'gents') {
      candidates = candidates.filter((p) => {
        const g = getWatchGender(p).toLowerCase();
        return g === 'gents' || g === 'unisex';
      });
    } else if (genderParam === 'ladies') {
      candidates = candidates.filter((p) => {
        const g = getWatchGender(p).toLowerCase();
        return g === 'ladies' || g === 'unisex';
      });
    }

    if (audienceParam && audienceParam !== 'all') {
      candidates = candidates.filter((p) => {
        const a = getAccessoryAudience(p);
        if (audienceParam === 'him') return a === 'him' || a === 'unisex';
        if (audienceParam === 'her') return a === 'her' || a === 'unisex';
        if (audienceParam === 'unisex') return a === 'unisex';
        return true;
      });
    }

    if (accessoryTypeParam && accessoryTypeParam !== 'all') {
      candidates = candidates.filter((p) => matchesAccessorySubType(p, accessoryTypeParam));
    }

    if (useFuzzySection) {
      candidates = candidates.filter((p) => matchesSectionFuzzy(p, sectionParam));
    }

    if (preferGenderParam === 'gents' || preferGenderParam === 'ladies') {
      const target = preferGenderParam === 'ladies' ? 'Ladies' : 'Gents';
      const preferred: any[] = [];
      const others: any[] = [];
      for (const p of candidates) {
        if (getWatchGender(p) === target) preferred.push(p);
        else others.push(p);
      }
      candidates = [...preferred, ...others];
    }

    const total = candidates.length;
    const skip = (page - 1) * limit;
    let sliced = candidates.slice(skip, skip + limit);

    // Strip heavy description before sending over the wire when `fields=card`
    if (isCardOnly) {
      sliced = sliced.map(({ description: _desc, ...rest }) => rest);
    }

    return NextResponse.json(
      {
        success: true,
        data: sliced,
        pagination: {
          page,
          limit,
          total,
          hasMore: skip + sliced.length < total,
        },
      },
      { headers: cacheHeaders }
    );
  } catch (error: any) {
    console.error('API Products GET Error:', error);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}

// POST /api/products  — create new product (requires products_create permission)
export async function POST(req: NextRequest) {
  try {
    const auth = await verifyPermissions(req, ['products_create']);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    await connectDB();
    const body = await req.json();

    // ── Approval Gate ─────────────────────────────────────────────────────────
    const gate = await checkApprovalGate(auth, 'product_create', body);
    if (gate.intercepted) return gate.response!;
    // ─────────────────────────────────────────────────────────────────────────

    const product = await Product.create(body);
    return NextResponse.json({ success: true, data: product }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Server error';
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
