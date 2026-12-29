import ProductDetailsClient from './ProductDetailsClient';
import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import mongoose from 'mongoose';
import { isAccessoryProduct } from '@/lib/productUrl';
import { getCachedProductById, getCachedApprovedReviews } from '@/lib/productPageData';

const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://winsorbrand.com';

function formatCleanTitle(raw: string): string {
  if (!raw) return 'Winsor Timepiece';
  const trimmed = raw.trim();
  if (trimmed.toLowerCase() === 'winsor') return 'Winsor Classic';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;

  if (!id || !mongoose.isValidObjectId(id)) {
    return {
      title: 'Timepiece Not Found | Winsor',
      robots: {
        index: false,
        follow: false,
        googleBot: {
          index: false,
          follow: false,
        },
      },
    };
  }

  try {
    const product: any = await getCachedProductById(id);

    if (!product || product.isActive === false) {
      return {
        title: 'Timepiece Not Found | Winsor',
        robots: {
          index: false,
          follow: false,
          googleBot: {
            index: false,
            follow: false,
          },
        },
      };
    }

    const isAccessory = isAccessoryProduct(product);
    const cleanTitle = formatCleanTitle(product.title);
    const title = isAccessory
      ? `${cleanTitle} (Ref. ${product.modelNo}) — Winsor Luxury Accessory`
      : `${cleanTitle} (Ref. ${product.modelNo}) — Winsor Luxury Timepiece`;
    const description = product.description
      ? product.description.replace(/<[^>]*>/g, '').trim().slice(0, 160)
      : isAccessory
        ? `Discover the ${cleanTitle} (Model #${product.modelNo}) from Winsor Accessories. Curated leather goods & lifestyle essentials crafted to pair effortlessly with every Winsor timepiece.`
        : `Discover the ${cleanTitle} (Model #${product.modelNo}) by Winsor. Precision Japan movement timepiece crafted across Dubai, India, and Sri Lanka with 1-year international warranty & nationwide fixed MRP.`;

    const canonicalUrl = isAccessory ? `${baseUrl}/accessories/${id}` : `${baseUrl}/collections/${id}`;

    // Collect all high-resolution product images
    const imageSet = new Set<string>();
    if (product.thumbnail?.url) imageSet.add(product.thumbnail.url);
    if (Array.isArray(product.images)) {
      product.images.forEach((img: any) => {
        if (img?.url) imageSet.add(img.url);
      });
    }
    if (Array.isArray(product.colorVariants)) {
      product.colorVariants.forEach((v: any) => {
        if (v?.image?.url) imageSet.add(v.image.url);
      });
    }

    const imageList = Array.from(imageSet).map((url) =>
      url.startsWith('http') ? url : `${baseUrl}${url}`
    );
    const primaryImage = imageList[0] || `${baseUrl}/winsor_hero_backgroundremoved.webp`;

    return {
      title,
      description,
      alternates: {
        canonical: canonicalUrl,
      },
      robots: {
        index: true,
        follow: true,
        nocache: false,
        googleBot: {
          index: true,
          follow: true,
          'max-video-preview': -1,
          'max-image-preview': 'large',
          'max-snippet': -1,
        },
      },
      openGraph: {
        title,
        description,
        url: canonicalUrl,
        siteName: 'Winsor',
        locale: 'en_US',
        type: 'website',
        images: imageList.slice(0, 6).map((url) => ({
          url,
          alt: `${cleanTitle} — Winsor Luxury Timepiece`,
        })),
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: [primaryImage],
      },
      keywords: [
        cleanTitle,
        `Winsor ${product.modelNo}`,
        'Winsor watch',
        'Japan movement watch',
        'luxury timepiece Sri Lanka',
        'sports chronographs',
        'Dubai watch brand',
        'fixed MRP watch Sri Lanka',
      ],
    };
  } catch (err) {
    return {
      title: 'Timepiece Collection | Winsor',
      robots: {
        index: false,
        follow: false,
        googleBot: {
          index: false,
          follow: false,
        },
      },
    };
  }
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let productJsonLd: any = null;
  let breadcrumbJsonLd: any = null;
  let redirectToAccessory = false;
  let initialProduct: any = null;
  let initialReviews: any[] | undefined = undefined;

  if (id && mongoose.isValidObjectId(id)) {
    try {
      const product: any = await getCachedProductById(id);

      if (product && product.isActive !== false) {
        if (isAccessoryProduct(product)) {
          redirectToAccessory = true;
        } else {
          initialProduct = product;
          const cleanTitle = formatCleanTitle(product.title);
          const canonicalUrl = `${baseUrl}/collections/${id}`;

          // Collect all images for Google Product search carousel
          const imageSet = new Set<string>();
          if (product.thumbnail?.url) imageSet.add(product.thumbnail.url);
          if (Array.isArray(product.images)) {
            product.images.forEach((img: any) => {
              if (img?.url) imageSet.add(img.url);
            });
          }
          if (Array.isArray(product.colorVariants)) {
            product.colorVariants.forEach((v: any) => {
              if (v?.image?.url) imageSet.add(v.image.url);
            });
          }

          const fullImages = Array.from(imageSet).map((url) =>
            url.startsWith('http') ? url : `${baseUrl}${url}`
          );
          if (fullImages.length === 0) {
            fullImages.push(`${baseUrl}/winsor_hero_backgroundremoved.webp`);
          }

          // Fetch approved client reviews once (shared with client SSR props + JSON-LD)
          let aggregateRating: any = undefined;
          let reviewList: any = undefined;
          try {
            const approvedReviews = await getCachedApprovedReviews(id);
            initialReviews = approvedReviews;

            if (approvedReviews && approvedReviews.length > 0) {
              const sumRating = approvedReviews.reduce(
                (acc: number, r: any) => acc + (Number(r.rating) || 5),
                0
              );
              const avgRating = (sumRating / approvedReviews.length).toFixed(1);
              aggregateRating = {
                '@type': 'AggregateRating',
                ratingValue: avgRating,
                reviewCount: approvedReviews.length,
                bestRating: '5',
                worstRating: '1',
              };
              reviewList = approvedReviews.slice(0, 5).map((r: any) => ({
                '@type': 'Review',
                author: {
                  '@type': 'Person',
                  name: r.username || 'Verified Client',
                },
                datePublished: r.createdAt
                  ? new Date(r.createdAt).toISOString().split('T')[0]
                  : undefined,
                reviewBody: r.comment || 'Exceptional craftsmanship and precision.',
                reviewRating: {
                  '@type': 'Rating',
                  ratingValue: r.rating || 5,
                  bestRating: '5',
                  worstRating: '1',
                },
              }));
            }
          } catch {
            // Reviews fetch error non-blocking
          }

          const productDescription = product.description
            ? product.description.replace(/<[^>]*>/g, '').trim()
            : `Discover the ${cleanTitle} (Model #${product.modelNo}) by Winsor. Precision Japan movement timepiece crafted across Dubai, India, and Sri Lanka with 1-year international warranty & nationwide fixed MRP.`;

          productJsonLd = {
            '@context': 'https://schema.org/',
            '@type': 'Product',
            name: cleanTitle,
            image: fullImages,
            description: productDescription,
            sku: product.modelNo || id,
            mpn: product.modelNo || id,
            category: 'Watches',
            brand: {
              '@type': 'Brand',
              name: product.brand || 'Winsor',
            },
            countryOfAssembly: ['AE', 'IN', 'LK'],
            offers: {
              '@type': 'Offer',
              url: canonicalUrl,
              priceCurrency: 'LKR',
              price: product.price,
              priceValidUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
                .toISOString()
                .split('T')[0],
              itemCondition: 'https://schema.org/NewCondition',
              availability: product.isSoldOut
                ? 'https://schema.org/OutOfStock'
                : 'https://schema.org/InStock',
              seller: {
                '@type': 'Organization',
                name: 'Winsor',
                url: baseUrl,
              },
              hasMerchantReturnPolicy: {
                '@type': 'MerchantReturnPolicy',
                applicableCountry: 'LK',
                returnPolicyCategory:
                  'https://schema.org/MerchantReturnFiniteReturnWindow',
                merchantReturnDays: 14,
                returnMethod: 'https://schema.org/ReturnByMail',
                returnFees: 'https://schema.org/FreeReturn',
              },
              shippingDetails: {
                '@type': 'OfferShippingDetails',
                shippingRate: {
                  '@type': 'MonetaryAmount',
                  value: '0',
                  currency: 'LKR',
                },
                shippingDestination: {
                  '@type': 'DefinedRegion',
                  addressCountry: 'LK',
                },
                deliveryTime: {
                  '@type': 'ShippingDeliveryTime',
                  handlingTime: {
                    '@type': 'QuantitativeValue',
                    minValue: 0,
                    maxValue: 1,
                    unitCode: 'DAY',
                  },
                  transitTime: {
                    '@type': 'QuantitativeValue',
                    minValue: 1,
                    maxValue: 3,
                    unitCode: 'DAY',
                  },
                },
              },
            },
            ...(aggregateRating && { aggregateRating }),
            ...(reviewList && reviewList.length > 0 && { review: reviewList }),
          };

          breadcrumbJsonLd = {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: 'Home',
                item: baseUrl,
              },
              {
                '@type': 'ListItem',
                position: 2,
                name: 'Collections',
                item: `${baseUrl}/collections`,
              },
              {
                '@type': 'ListItem',
                position: 3,
                name: cleanTitle,
                item: canonicalUrl,
              },
            ],
          };
        }
      }
    } catch (e) {
      // Ignore structured data error on fallback
    }
  }

  if (redirectToAccessory) {
    redirect(`/accessories/${id}`);
  }

  const safeJsonLd = (data: unknown) =>
    JSON.stringify(data)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');

  return (
    <>
      {productJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(productJsonLd) }}
        />
      )}
      {breadcrumbJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
        />
      )}
      <ProductDetailsClient
        id={id}
        initialProduct={initialProduct}
        initialReviews={initialReviews}
      />
    </>
  );
}
