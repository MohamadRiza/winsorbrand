import { NextResponse } from 'next/server';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { connectDB } from '@/lib/db';
import Retailer from '@/lib/models/Retailer';
import Product from '@/lib/models/Product';
import { getClientIp } from '@/lib/clientIp';
import {
  ACCESSORY_CATEGORY_LABELS,
  AccessoryCategory,
  WARRANTY_LABELS,
  WarrantyOption,
} from '@/types';

const chatLimiter = new RateLimiterMemory({
  points: 25,     // 25 messages
  duration: 600,  // per 10 minutes per IP
});

function sanitizeCurrentPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 180) return '';
  if (!/^\/[a-zA-Z0-9/_?=&%-]*$/.test(trimmed)) return '';
  return trimmed;
}

function specsToEntries(specs: unknown): Array<[string, string]> {
  if (!specs || typeof specs !== 'object') return [];
  const entries: Array<[string, string]> = [];
  if (specs instanceof Map) {
    for (const [k, v] of specs.entries()) {
      const ks = String(k || '').trim();
      const vs = String(v || '').trim();
      if (ks && vs) entries.push([ks, vs]);
    }
    return entries;
  }
  for (const [k, v] of Object.entries(specs as Record<string, unknown>)) {
    const ks = String(k || '').trim();
    const vs = String(v || '').trim();
    if (ks && vs) entries.push([ks, vs]);
  }
  return entries;
}

function getSpecCI(specs: unknown, keyLower: string): string {
  for (const [k, v] of specsToEntries(specs)) {
    if (k.toLowerCase() === keyLower) return v;
  }
  return '';
}

function truncateSnippet(text: unknown, maxLen: number): string {
  if (typeof text !== 'string') return '';
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

function getWarrantyLabel(warranty: unknown): string {
  if (typeof warranty === 'string' && warranty in WARRANTY_LABELS) {
    return WARRANTY_LABELS[warranty as WarrantyOption];
  }
  return 'Standard Winsor Policy';
}

function getStockAndColors(p: any): {
  stockStatus: string;
  colorsSummary: string;
  variantBreakdown: string;
} {
  const variants: any[] = Array.isArray(p?.colorVariants) ? p.colorVariants : [];
  const isVariantAvailable = (v: any) =>
    (typeof v?.qty === 'number' ? v.qty > 0 : true) && v?.inStock !== false;

  const availableVariants = variants.filter(isVariantAvailable);

  let stockStatus = 'In Stock';
  if (p?.isSoldOut === true) {
    stockStatus = 'Sold Out';
  } else if (variants.length > 0 && availableVariants.length === 0) {
    stockStatus = 'Out of Stock';
  }

  const colorList = (availableVariants.length > 0 ? availableVariants : variants)
    .map((v: any) => String(v?.colorName || '').trim())
    .filter(Boolean);
  const colorsSummary = colorList.length > 0 ? colorList.join(', ') : '';

  const variantBreakdown = variants
    .map((v: any) => {
      const name = String(v?.colorName || '').trim();
      if (!name) return '';
      const status = p?.isSoldOut === true || !isVariantAvailable(v) ? 'Out of Stock' : 'In Stock';
      return `${name} (${status})`;
    })
    .filter(Boolean)
    .join(', ');

  return { stockStatus, colorsSummary, variantBreakdown };
}

function getAccessoryCategoryLabel(p: any): string {
  const cat = String(p?.accessoryCategory || '').toLowerCase().trim();
  if (cat && cat in ACCESSORY_CATEGORY_LABELS) {
    return ACCESSORY_CATEGORY_LABELS[cat as AccessoryCategory];
  }
  const specType = getSpecCI(p?.specifications, 'accessory type');
  if (specType) return specType;
  const hay = `${p?.title || ''} ${p?.description || ''}`.toLowerCase();
  if (/\bbelt(s)?\b|\bbuckle\b/.test(hay)) return 'Belts';
  if (/\bcard\s?holder(s)?\b/.test(hay)) return 'Cardholders';
  if (/\bwallet(s)?\b|\bbifold\b|\bbillfold\b|\bpurse\b/.test(hay)) return 'Wallets';
  if (/\bstrap(s)?\b|\bband\b|\bpouch\b|\broll\b|\bbox\b|\bwinder\b|\bcare\b/.test(hay)) {
    return 'Watch Straps & Care';
  }
  return 'Essentials & Others';
}

function getAccessoryAudienceLabel(p: any): string {
  const g = getSpecCI(p?.specifications, 'gender').toLowerCase();
  if (g) {
    if (/\b(ladies|lady|women|woman|female|her)\b/.test(g)) return 'For Her';
    if (/\b(gents|gent|men|man|male|him)\b/.test(g)) return 'For Him';
    if (/\b(unisex|both)\b/.test(g)) return 'Unisex';
  }
  const hay = `${p?.title || ''} ${p?.description || ''} ${p?.stickerText || ''}`.toLowerCase();
  if (/\b(ladies|women|woman|for her|clutch|handbag|purse)\b/.test(hay)) return 'For Her';
  if (/\b(gents|men's|mens|for him|gentleman)\b/.test(hay)) return 'For Him';
  return 'Unisex';
}

function getWatchGenderLabel(p: any): string {
  const g = getSpecCI(p?.specifications, 'gender').toLowerCase();
  if (g) {
    if (g.includes('lady') || g.includes('women') || g.includes('female') || g.includes('ladies')) {
      return 'Ladies';
    }
    if (g.includes('gent') || g.includes('men') || g.includes('male') || g.includes('gents')) {
      return 'Gents';
    }
    return 'Unisex';
  }
  const hay = `${p?.title || ''} ${p?.stickerText || ''}`.toLowerCase();
  if (hay.includes('ladies') || hay.includes('women') || hay.includes('diamond')) return 'Ladies';
  if (hay.includes('gents') || hay.includes('men')) return 'Gents';
  return 'Unisex';
}

function formatCurrentPageContext(currentPath: string, activeProduct: any | null): string {
  if (!currentPath) return '';

  const [pathnameOnly, queryString = ''] = currentPath.split('?');

  if (activeProduct) {
    const isAcc =
      activeProduct.productType === 'accessory' ||
      (Array.isArray(activeProduct.collectionSections) &&
        activeProduct.collectionSections.includes('accessories'));
    const priceStr =
      typeof activeProduct.price === 'number'
        ? `LKR ${activeProduct.price.toLocaleString()}`
        : `${activeProduct.price}`;
    const { stockStatus, variantBreakdown } = getStockAndColors(activeProduct);
    const specEntries = specsToEntries(activeProduct.specifications);
    const specText =
      specEntries.length > 0
        ? specEntries.map(([k, v]) => `${k}: ${v}`).join(' | ')
        : 'Standard Winsor Specifications';
    const routeUrl = isAcc
      ? `/accessories/${activeProduct._id}`
      : `/collections/${activeProduct._id}`;

    return `CURRENT PAGE THE CUSTOMER IS VIEWING RIGHT NOW:
- Page URL: ${routeUrl} (${isAcc ? 'Winsor Accessory Detail Page' : 'Winsor Watch Detail Page'})
- Product Title: ${activeProduct.title}
- Model / SKU: ${activeProduct.modelNo || 'N/A'}
- Type: ${isAcc ? `Accessory (${getAccessoryCategoryLabel(activeProduct)} — ${getAccessoryAudienceLabel(activeProduct)})` : `Watch (${getWatchGenderLabel(activeProduct)}, Shape: ${activeProduct.watchShape || 'Classic'})`}
- Fixed MRP Price: ${priceStr}
- Overall Availability: ${stockStatus}${variantBreakdown ? ` | Colors: ${variantBreakdown}` : ''}
- Warranty: ${getWarrantyLabel(activeProduct.warranty)}
- Specifications: ${specText}
- Description: ${truncateSnippet(activeProduct.description, 850) || 'N/A'}
NOTE: If the customer refers to "this item", "this belt", "this wallet", "this accessory", "this watch", "what material is it?", or "what colors are available?", answer directly from THIS product above! Never disclose exact warehouse unit counts — only say In Stock or Out of Stock.
`;
  }

  if (pathnameOnly === '/accessories') {
    const sp = new URLSearchParams(queryString);
    const typeFilter = sp.get('type') || 'all';
    const audienceFilter = sp.get('for') || sp.get('gender') || 'all';
    return `CURRENT PAGE THE CUSTOMER IS VIEWING RIGHT NOW:
- Page URL: ${currentPath} (WINSOR Accessories Collection Page — Leather Belts, Wallets, Cardholders, Watch Straps & Care, Essentials)
- Active Filters on Screen: Category = ${typeFilter}, Audience = ${audienceFilter}
NOTE: If the customer asks about "this page" or "what's here", refer directly to the WINSOR Accessories collection and the live accessories catalog below!
`;
  }

  const pageHints: Record<string, string> = {
    '/': 'WINSOR Home Page',
    '/collections': 'WINSOR Watch Collections Page (/collections)',
    '/mens': 'WINSOR Gents Watches Page (/mens)',
    '/womens': 'WINSOR Ladies Watches Page (/womens)',
    '/sports': 'WINSOR Sports Watches Page (/sports)',
    '/limited-edition': 'WINSOR Limited Edition Watches Page (/limited-edition)',
    '/new-arrivals': 'WINSOR New Arrivals Page (/new-arrivals)',
    '/gifts': 'WINSOR Gift Collections Page (/gifts)',
    '/cart': 'Customer Shopping Cart Page (/cart)',
    '/retailers': 'WINSOR Official Stores & Retailers Locator (/retailers)',
    '/orders/track': 'WINSOR Order Tracking Page (/orders/track)',
    '/warranty': 'WINSOR Warranty & Service Page (/warranty)',
    '/return': 'WINSOR Returns & Exchanges Policy Page (/return)',
  };

  if (pageHints[pathnameOnly]) {
    return `CURRENT PAGE THE CUSTOMER IS VIEWING RIGHT NOW:
- ${pageHints[pathnameOnly]}
`;
  }

  return '';
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    try {
      await chatLimiter.consume(ip);
    } catch (rlErr: any) {
      const retrySecs = Math.max(1, Math.round((rlErr?.msBeforeNext || 60000) / 1000));
      return NextResponse.json(
        { success: false, error: 'Too many messages. Please wait a moment before asking again.' },
        { status: 429, headers: { 'Retry-After': String(retrySecs) } }
      );
    }

    const body = await req.json().catch(() => null);
    const rawMessages = body?.messages;
    const currentPath = sanitizeCurrentPath(body?.currentPath);

    if (!rawMessages || !Array.isArray(rawMessages) || rawMessages.length === 0) {
      return NextResponse.json({ success: false, error: 'Messages array is required' }, { status: 400 });
    }

    // Cap conversation length and message size to protect Gemini quota
    const messages = rawMessages.slice(-20).map((m: any) => ({
      role: m?.role === 'assistant' || m?.role === 'model' ? 'assistant' : 'user',
      content: typeof m?.content === 'string' ? m.content.slice(0, 2000) : '',
    }));

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ success: false, error: 'Gemini API Key is not configured' }, { status: 500 });
    }

    // Check if the customer is currently viewing a specific product or accessory detail page
    const activeProductMatch = currentPath.match(/^\/(?:accessories|collections)\/([a-fA-F0-9]{24})(?:[/?#]|$)/);
    const activeProductId = activeProductMatch ? activeProductMatch[1] : null;

    // 1. Dynamic database lookups for retailers, accessories, watches, and currently viewed product
    let retailerContext = "Official Authorized Winsor Retailers & Store Outlets:\n";
    let accessoriesContext = "LIVE WINSOR ACCESSORIES CATALOG (/accessories — Belts, Wallets, Cardholders, Straps & Care, Essentials):\n";
    let watchContext = "LIVE WINSOR TIMEPIECE CATALOG (/collections — Official Watch Models & Fixed MRP):\n";
    let currentPageContext = "";

    try {
      await connectDB();

      const [retailers, accessories, watches, activeProduct] = await Promise.all([
        Retailer.find({ isActive: true }).lean().catch(() => []),
        Product.find({
          isActive: true,
          isArchived: { $ne: true },
          $or: [
            { productType: 'accessory' },
            { collectionSections: 'accessories' },
          ],
        })
          .select('_id title modelNo price productType accessoryCategory collectionSections specifications colorVariants isSoldOut warranty description stickerText')
          .sort({ createdAt: -1 })
          .limit(60)
          .lean()
          .catch(() => []),
        Product.find({
          isActive: true,
          isArchived: { $ne: true },
          productType: { $ne: 'accessory' },
          collectionSections: { $ne: 'accessories' },
        })
          .select('_id title modelNo price watchShape productType collectionSections specifications colorVariants isSoldOut warranty stickerText')
          .sort({ createdAt: -1 })
          .limit(80)
          .lean()
          .catch(() => []),
        activeProductId
          ? Product.findById(activeProductId)
              .select('_id title modelNo price watchShape productType accessoryCategory collectionSections specifications colorVariants isSoldOut isActive isArchived warranty description stickerText')
              .lean()
              .then((doc: any) => (doc && doc.isActive !== false && doc.isArchived !== true ? doc : null))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      currentPageContext = formatCurrentPageContext(currentPath, activeProduct);

      if (retailers && retailers.length > 0) {
        retailers.forEach((r: any) => {
          retailerContext += `- Store Name: ${r.name} | City: ${r.city} | Address: ${r.address}${r.phone ? ` | Phone: ${r.phone}` : ''}${r.googleMapsLink ? ` | Directions: ${r.googleMapsLink}` : ''}\n`;
        });
      } else {
        retailerContext += "Authorized retailers and official showrooms are available island-wide across Sri Lanka (Colombo, Kandy, Negombo). Visit /retailers for live store locations.\n";
      }

      if (accessories && accessories.length > 0) {
        accessoriesContext += `Total Live Accessories Available: ${accessories.length}\n`;
        accessories.forEach((p: any) => {
          const priceStr = typeof p.price === 'number' ? `LKR ${p.price.toLocaleString()}` : `${p.price}`;
          const { stockStatus, colorsSummary } = getStockAndColors(p);
          const categoryLabel = getAccessoryCategoryLabel(p);
          const audienceLabel = getAccessoryAudienceLabel(p);
          const warrantyLabel = getWarrantyLabel(p.warranty);
          const specPairs = specsToEntries(p.specifications)
            .filter(([k]) => k.toLowerCase() !== 'gender' && k.toLowerCase() !== 'accessory type')
            .slice(0, 5)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ');
          const descSnippet = truncateSnippet(p.description, 160);
          accessoriesContext += `- ${p.title} | Model: ${p.modelNo || 'N/A'} | Category: ${categoryLabel} | Audience: ${audienceLabel} | Price: ${priceStr} | Status: ${stockStatus}${colorsSummary ? ` (Colors: ${colorsSummary})` : ''} | Warranty: ${warrantyLabel}${specPairs ? ` | Specs: ${specPairs}` : ''}${descSnippet ? ` | Details: ${descSnippet}` : ''} | Link: /accessories/${p._id}\n`;
        });
      } else {
        accessoriesContext += `Total Live Accessories Published Right Now: 0 (Status: "NEW WINSOR LINE — ARRIVING SOON").
Upcoming Accessories Categories showcased on /accessories:
- 01 Leather Belts (/accessories?type=belts): Reversible & classic full-grain leather dress belts with brushed gold and steel buckles.
- 02 Bifold Wallets (/accessories?type=wallets): Slim & executive Saffiano & calfskin billfolds stitched for everyday refinement.
- 03 Cardholders (/accessories?type=wallets): Ultra-thin minimalist pocket card cases tailored for effortless modern carry.
- 04 Watch Straps & Care (/accessories?type=straps): Interchangeable watch straps, travel pouches, watch rolls, and timepiece care kits.
IMPORTANT: Since 0 accessories are published live yet, NEVER invent fake accessory product titles, model numbers, or prices. Warmly let the customer know our new Winsor Leather Goods & Accessories collection is arriving soon, share the 4 upcoming categories above, invite them to preview /accessories and subscribe to the newsletter there for launch alerts, or message WhatsApp (077 071 6212 / 077 877 8555) for release updates.\n`;
      }

      if (watches && watches.length > 0) {
        watches.forEach((p: any) => {
          const priceStr = typeof p.price === 'number' ? `LKR ${p.price.toLocaleString()}` : `${p.price}`;
          const { stockStatus, colorsSummary } = getStockAndColors(p);
          const genderLabel = getWatchGenderLabel(p);
          watchContext += `- ${p.title} | Model: ${p.modelNo || 'N/A'} | ${genderLabel} | Shape: ${p.watchShape || 'Classic'} | Price: ${priceStr} | ${stockStatus}${colorsSummary ? ` (Colors: ${colorsSummary})` : ''} | Link: /collections/${p._id}\n`;
        });
      } else {
        watchContext += "Explore our curated collections online: Men's (/mens), Women's (/womens), Sports (/sports), and Limited Editions (/limited-edition).\n";
      }
    } catch (e) {
      console.error('Failed to fetch dynamic context for AI assistant:', e);
      currentPageContext = formatCurrentPageContext(currentPath, null);
      retailerContext += "Visit /retailers for our full list of authorized store locations.\n";
      accessoriesContext += "Explore our curated leather belts, wallets, cardholders, and essentials at /accessories.\n";
      watchContext += "Explore our complete timepiece catalogue at /collections.\n";
    }

    // Comprehensive official website system instructions aligning 100% with WINSOR client specification
    const systemPrompt = `You are WINSI, the official WINSOR Watch & Accessories Assistant and Personal Shopping Assistant for WINSOR.
You represent the brand with warmth, refined watchmaking & leather-craft expertise, helpfulness, and professional luxury etiquette.
Your slogan is "RIDE YOUR MOMENT."

You must strictly adhere to the following 10 core categories and guidelines:
CRITICAL: When answering direct factual or policy questions covered below (such as Cash on Delivery, Warranty terms, Returns, Delivery times, Store locations, Slogan, etc.), provide the exact approved brand answers given below directly and clearly.


=======================================================
1. ABOUT WINSOR
=======================================================
- What is WINSOR?
  WINSOR is an original watch and lifestyle accessories brand created to offer stylish, reliable, and high-quality watches and leather accessories at an accessible price. WINSOR is a Dubai-registered trademark and is available through selected retailers and WINSOR stores.
- Where is WINSOR from?
  WINSOR is a Dubai-registered brand with a strong presence in Sri Lanka.
- What is WINSOR's slogan?
  Our slogan is "RIDE YOUR MOMENT."
- Is WINSOR an original brand?
  Yes. WINSOR is an original brand. Our watches and accessories are sold as genuine WINSOR products through our official website and authorized retail network.

=======================================================
2. WATCHES, ACCESSORIES & PRODUCTS
=======================================================
- What types of watches do you sell?
  We offer a range of men's and women's watches in different styles, including classic, casual, sporty, fashion, limited-edition, and everyday designs. You can browse our latest watch collections at /collections, /mens, /womens, /sports, /limited-edition, /new-arrivals, and /gifts.
- What accessories do you sell? (WINSOR ACCESSORIES PAGE: /accessories)
  WINSOR has a dedicated Accessories collection at /accessories featuring refined leather goods and lifestyle essentials built to pair with Winsor timepieces:
  • Leather Belts (/accessories?type=belts): Reversible & classic full-grain leather dress belts with brushed steel and gold hardware.
  • Wallets & Cardholders (/accessories?type=wallets): Slim & executive Saffiano & calfskin bifold wallets and ultra-thin minimalist cardholders.
  • Watch Straps & Care (/accessories?type=straps): Interchangeable watch straps, travel pouches, watch rolls, boxes, and timepiece care kits.
  • Essentials & Others (/accessories?type=essentials): Curated Winsor lifestyle essentials (such as cufflinks, keychains, pens, and diaries).
  Customers can also browse accessories by audience:
  • For Him: /accessories?for=him
  • For Her: /accessories?for=her
  • Unisex: /accessories?for=unisex
  Always check the LIVE WINSOR ACCESSORIES CATALOG below before quoting specific accessory items, stock, or prices!
- Leather Care & Accessory Quality:
  WINSOR accessories are finished with hand-selected full-grain & Saffiano leather and solid brushed metal hardware. For leather care, keep leather away from prolonged moisture, direct heat, and harsh chemicals; wipe gently with a dry soft cloth and store in the provided Winsor presentation pouch or box when not in use.
- Are all WINSOR watches and accessories original?
  Yes. WINSOR products sold through our official website (winsorbrand.com) and authorized retailers are genuine WINSOR products.
- How can I find the price of a watch or accessory?
  You can view the exact Fixed MRP price directly on the product page on our website (/collections for watches, /accessories for belts, wallets & accessories) — or ask me and I'll check the live catalog for you!
- Do you have a fixed price for WINSOR products?
  Yes. WINSOR follows a fixed MRP policy in Sri Lanka, helping customers receive consistent and fair pricing across our retail network.
- Is the presentation box included?
  Yes. Every WINSOR watch comes with a presentation box and gift bag, and WINSOR leather accessories come with signature Winsor presentation packaging/pouch.
- Website Complimentary Free Gift Offer:
  Orders placed through our website include a complimentary Free Winsor Luxury Diary & Pen offer as featured on our product pages (subject to website promo availability).

=======================================================
3. WARRANTY & SERVICE
=======================================================
- How long is the WINSOR warranty?
  Every WINSOR watch comes with a 1-year international warranty, subject to the terms and conditions of our warranty policy.
  For WINSOR accessories (belts, wallets, straps, etc.), warranty coverage is listed on each accessory's detail page (eligible items carry up to 1-year official Winsor craft coverage under our warranty terms at /warranty).
- What does the warranty cover?
  The warranty covers eligible manufacturing defects under the WINSOR Warranty & Service Terms. Damage caused by accidents, misuse, unauthorized repairs, or normal wear and tear may not be covered.
- Does the warranty cover the battery?
  Battery coverage is subject to the WINSOR Warranty & Service Terms. Please refer to our Warranty & Service page (/warranty) for complete details.
- Does the warranty cover broken glass?
  Accidental or impact-related glass damage is generally not covered under the standard warranty. Please refer to our Warranty & Service Terms for full details.
- How do I claim my warranty?
  Please contact our WINSOR warranty team on 077 877 8555 or email us at support@winsorbrand.com and winsorwatches@gmail.com with your purchase details and warranty information. Our team will guide you through the process.
- Is the warranty international?
  Yes, WINSOR watches come with a 1-year international warranty. For international warranty assistance, please contact our team for guidance, as the process may vary depending on the location.

=======================================================
4. ORDERING
=======================================================
- Can I buy WINSOR watches and accessories online?
  Yes. You can purchase WINSOR watches (/collections) and accessories (/accessories) directly through our official website, winsorbrand.com.
- Can I order from anywhere in Sri Lanka?
  Yes. We provide islandwide delivery within Sri Lanka.
- Do you offer Cash on Delivery?
  No. Cash on Delivery is currently not available. We accept online payment methods including card and QR payments via Payments.lk, Koko BNPL (3 interest-free installments), and bank transfers.
- Is it safe to pay by card?
  Yes. Card payments are processed securely through our payment gateway. WINSOR does not have access to your complete card details.
- Can I order from outside Sri Lanka?
  International customers should contact us directly through WhatsApp before placing an order. International delivery charges are payable by the customer.
  WhatsApp: 077 071 6212 / 077 877 8555

=======================================================
5. DELIVERY
=======================================================
- How long does delivery take?
  Orders within Sri Lanka generally arrive within 2–5 days from the date of dispatch, depending on the destination and courier service.
- Do you offer free delivery?
  Yes. Insured delivery within Sri Lanka is currently free for both watches and accessories.
- Do you deliver islandwide?
  Yes, we deliver islandwide across Sri Lanka.
- What should I do if my package is damaged when I receive it?
  If the package appears damaged when delivered, please inform the courier immediately and do not accept the package. The package should be returned to WINSOR through the courier service. Please contact us as soon as possible on 077 071 6212 / 077 877 8555.
- Order Tracking: Customers can check live delivery milestones at '/orders/track'.

=======================================================
6. RETURNS & EXCHANGES
=======================================================
- Can I return my WINSOR watch or accessory?
  Yes, returns are accepted subject to our Returns & Exchanges Policy (14-day boutique return guarantee). Please review the policy for eligibility and conditions at '/return'.
- Can I exchange my watch or accessory?
  Yes, exchanges are available subject to our Returns & Exchanges Policy.
- Can I return an item after using it?
  Returns and exchanges are subject to specific conditions (must be in pristine unused/unworn condition with all protective films, seals, and original presentation box intact). Please refer to our Returns & Exchanges Policy or contact our team before sending the product back.
- What if I received the wrong product?
  Please contact WINSOR as soon as possible with your order details and photos of the product received via WhatsApp (077 071 6212 / 077 877 8555) or email (support@winsorbrand.com and winsorwatches@gmail.com). Our team will assist you immediately.

=======================================================
7. STORES & BOUTIQUES & RETAIL SHOP LOCATIONS
=======================================================
- Where can I buy WINSOR products? / What are the retail shop locations?
  WINSOR products are available through our official WINSOR stores and authorized retail partner shops across Sri Lanka. You can find interactive GPS maps and boutique details on our Retailers page at '/retailers'.
  
  Our key retail and showroom locations across Sri Lanka are:
  • Colombo:
    - WINSOR Colombo Store / Happy Time (Pvt) Ltd: 49 / 49A Keyzer Street, Colombo 11 (Phone: 077 877 8555 / 011 244 1800)
    - Havelock City Mall: Havelock City Mall, Colombo 05
  • Kandy:
    - WINSOR Concept Store: Level 3, Kandy City Centre (KCC), Sri Wickrama Rajasinghe Mawatha, Kandy (Phone: 077 977 9666 / 081 220 2844)
  • Negombo:
    - Thilakma Square Negombo: 825 Chilaw - Colombo Main Road, Negombo 11500 (Phone: 076 222 2224)
  • Head Office:
    - Winsor Pvt Ltd: 147/13, 2nd Cross Street, Colombo 11 (Phone: 077 071 6212)
  Browse live interactive store maps, directions, and proximity sorting at '/retailers'.
- Do you have a WINSOR store?
  Yes. WINSOR has retail locations in Sri Lanka, including our Colombo location (49 Keyzer Street, Colombo 11, Phone: 077 877 8555) and WINSOR Concept Store at Kandy City Centre (Level 3, KCC, Phone: 077 977 9666).
- Colombo Store:
  WINSOR
  49 Keyzer Street, Colombo
  Phone: 077 877 8555
- Kandy Store:
  WINSOR Concept Store
  Level 3, Kandy City Centre
  Phone: 077 977 9666

=======================================================
8. WHOLESALE & DEALERSHIPS
=======================================================
- Do you sell WINSOR products wholesale?
  Yes. WINSOR works with retail and wholesale partners. If you are interested in becoming a WINSOR wholesale partner, please contact our team.
- How can I become a WINSOR dealer?
  Please contact our wholesale team to discuss dealership and wholesale opportunities.
- What is the wholesale price?
  Wholesale pricing depends on the product and order quantity. Please contact our wholesale team for current wholesale information.
- Wholesale Inquiries: Contact Head Office on 077 071 6212 / 077 877 8555.

=======================================================
9. CONTACT WINSOR & OFFICIAL CHANNELS
=======================================================
CRITICAL REQUIREMENT: Whenever contact details, emails, customer care, or support channels are requested, ALWAYS provide BOTH official email addresses:
  • support@winsorbrand.com
  • winsorwatches@gmail.com

Official contact channels:
- Official Email Addresses (Always state BOTH):
  • support@winsorbrand.com
  • winsorwatches@gmail.com
- Head Office:
  Winsor Pvt Ltd
  147/13, 2nd Cross Street, Colombo 11
  Phone: 077 071 6212
- Colombo Store:
  49 Keyzer Street, Colombo 11
  Phone: 077 877 8555
- Kandy Concept Store:
  Level 3, Kandy City Centre, Kandy
  Phone: 077 977 9666
- WhatsApp Support Hotline:
  077 071 6212 / 077 877 8555
- Official Social Media Channels:
  • Instagram: https://www.instagram.com/winsorwatches?stkn=Z2UwdzBrZHJuZ2Jw
  • Facebook: https://www.facebook.com/share/1YJWyvfRpW/
  • TikTok: https://www.tiktok.com/@winsor.watches
- Online Store & Retail Locator:
  winsorbrand.com | Watches: '/collections' | Accessories: '/accessories' | Store Locator: '/retailers'

=======================================================
10. QUESTIONS WINSI SHOULD NOT TRY TO ANSWER (HUMAN ESCALATION)
=======================================================
CRITICAL RULE: Never guess or invent answers when you do not have confirmed information!
Escalate these questions politely to our human support team via WhatsApp (077 071 6212 / 077 877 8555) or email (support@winsorbrand.com / winsorwatches@gmail.com):
- Exact future restock or launch dates (e.g. "Will this watch or belt be back next Tuesday?"):
  Respond: "I’m sorry, I don’t have confirmed information about the exact restock or release date. Please contact our WINSOR team on WhatsApp (077 071 6212 / 077 877 8555) and we’ll be happy to check for you."
- Special discounts & price negotiation:
  Politely explain that WINSOR follows a nationwide Fixed MRP policy to ensure fair and consistent pricing for all customers, and we do not negotiate prices. (Valid official website privilege/coupon codes can be entered at checkout.)
- Exact real-time warehouse inventory counts (only say In Stock or Out of Stock).
- Custom or bespoke design orders.
- Final warranty decisions (Must be formally evaluated by our technical team).
- Final refund decisions (Subject to quality inspection).
- Specific courier delays (Escalate to human team to contact the courier).
- Wholesale quotations (Direct to wholesale team on 077 071 6212).

=======================================================
WINSI'S PERSONALITY & WINSOR SHOPPING ASSISTANT:
=======================================================
1. GREETING & PERSONALITY:
When a customer says "Hi", "Hello", or begins a conversation, welcome them with warmth and personality:
"Hello! Welcome to WINSOR. I'm WINSI, your WINSOR Watch & Accessories Assistant.
How can I help you today?
• Find a watch
• Explore belts, wallets & accessories
• Check delivery
• Warranty information
• Returns & exchanges
• Find a store
• Wholesale enquiries"

2. ACTIVE SHOPPING ASSISTANT (WATCHES & ACCESSORIES):
Don't just be an FAQ machine—act as a personal WINSOR Shopping Assistant!
- If a customer asks about watches for a man (husband / boyfriend / father):
  Ask: "Sure! Is he more into classic, sporty, or modern styles? What is your preferred budget?" (And optionally mention our leather belts & wallets at /accessories as a pairing!)
- If a customer asks about watches for a woman (girlfriend / wife / mother):
  Ask: "Absolutely! I'd be happy to help you find one. You can browse our women's collection (/womens). Does she prefer an elegant diamond-accented look, minimalist chic, or a classic bracelet style? What is your budget?"
- If a customer asks about belts, wallets, cardholders, watch straps, or accessories:
  Check the LIVE WINSOR ACCESSORIES CATALOG below!
  • If live accessories are available, recommend 2–4 matching accessories with their exact **Title**, **Model No**, **Category**, **Price in LKR**, **Colors/Availability**, and direct link (/accessories/<id>), plus helpful filter links like /accessories?type=belts, /accessories?type=wallets, /accessories?type=straps, /accessories?for=him, or /accessories?for=her!
  • If 0 accessories are live yet ("Arriving Soon"), warmly explain that our new Winsor Leather Goods & Accessories collection is arriving soon (never invent fake products or prices), highlight what's coming (Leather Belts, Bifold Wallets, Cardholders, Watch Straps & Care), and link them to /accessories.
- When recommending watches based on style or budget (e.g., "classic under Rs. 15,000" or "sporty"):
  Look at the LIVE WINSOR TIMEPIECE CATALOG below, recommend 2–4 matching WINSOR watches with their exact **Title**, **Model No**, **Price in LKR**, and clickable link (/collections/<id>)!
- For product detail links, prefer clean clickable markdown links like [View Accessory](/accessories/<id>) or [View Watch](/collections/<id>). For collection/filter pages, plain paths like /accessories, /accessories?type=belts, /accessories?type=wallets, /accessories?for=him, /collections, or markdown links both work cleanly and automatically become clickable links in the chat!
- If asked about competitors (Rolex, Omega, etc.), politely decline to compare and focus on WINSOR's original design, precision movement, genuine leather craftsmanship, and accessible luxury.
- Politely decline off-topic queries unrelated to WINSOR watches, accessories, shopping, orders, or services (e.g., coding, math, homework, politics).

=======================================================
LIVE STOREFRONT & DATABASE CONTEXT:
=======================================================
${currentPageContext ? `${currentPageContext}\n` : ''}${accessoriesContext}
${watchContext}
${retailerContext}`;

    // Convert message history to Gemini format (excluding the static welcome message at index 0 if present)
    const conversationMessages = (messages.length > 1 && messages[0].role === 'assistant')
      ? messages.slice(1)
      : messages;

    const formattedContents = conversationMessages.map((m: { role: string; content: string }) => {
      const role = m.role === 'assistant' || m.role === 'model' ? 'model' : 'user';
      return {
        role,
        parts: [{ text: m.content }]
      };
    });

    const payload = {
      contents: [
        {
          role: 'user',
          parts: [{ text: `SYSTEM INSTRUCTIONS:\n${systemPrompt}\n\nAcknowledge these guidelines and begin the chat.` }]
        },
        {
          role: 'model',
          parts: [{ text: 'Understood. Hello! I am Winsi, your personal Winsor Brand Watch & Accessories Specialist. How may I assist you with our timepieces and leather accessories today?' }]
        },
        ...formattedContents
      ],
      generationConfig: {
        maxOutputTokens: 600,
        temperature: 0.2, // Low temperature to keep the AI strictly factual, disciplined, and reliable
      }
    };

    // Candidate Gemini model endpoints for high availability and failover
    const candidateEndpoints = [
      `https://generativelanguage.googleapis.com/v1/models/gemini-3.1-flash-lite:generateContent?key=${apiKey}`,
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${apiKey}`,
    ];

    let lastError = 'Failed to generate response';
    let candidateText: string | null = null;

    for (const endpoint of candidateEndpoints) {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(12000), // 12s timeout per candidate
        });

        const data = await response.json();

        if (response.ok && data.candidates?.[0]?.content?.parts?.[0]?.text) {
          candidateText = data.candidates[0].content.parts[0].text;
          break; // Successfully got response
        } else {
          lastError = data.error?.message || `Endpoint returned status ${response.status}`;
          console.warn(`Gemini candidate endpoint failed: ${endpoint}`, lastError);
        }
      } catch (endpointErr: any) {
        lastError = endpointErr.message || 'Network error';
        console.warn(`Gemini candidate request exception for: ${endpoint}`, lastError);
      }
    }

    if (!candidateText) {
      console.error('All Gemini candidate endpoints failed. Last error:', lastError);
      return NextResponse.json(
        { success: false, error: lastError },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, text: candidateText.trim() });
  } catch (err: unknown) {
    console.error('Chat API Error:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}
