import { MetadataRoute } from 'next';
import { connectDB } from '@/lib/db';
import Product from '@/lib/models/Product';
import Vacancy from '@/lib/models/Vacancy';
import { getProductHref } from '@/lib/productUrl';

// Ensure sitemap is re-evaluated dynamically so new products added by admin appear immediately
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://winsorbrand.com';

  // Static routes
  const staticRoutes = [
    '',
    '/collections',
    '/mens',
    '/womens',
    '/gifts',
    '/limited-edition',
    '/new-arrivals',
    '/sports',
    '/accessories',
    '/our-story',
    '/retailers',
    '/careers',
    '/warranty',
    '/faq',
    '/customer-care',
    '/contact',
    '/return',
    '/terms',
    '/privacy',
    '/cookies',
  ].map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: route === '' || route === '/collections' ? ('daily' as const) : ('weekly' as const),
    priority: route === '' ? 1.0 : route === '/collections' ? 0.9 : 0.8,
  }));

  // Dynamic product routes
  let productRoutes: MetadataRoute.Sitemap = [];
  try {
    await connectDB();
    const products = await Product.find({ isActive: { $ne: false } }).select('_id updatedAt productType collectionSections').lean();
    productRoutes = products.map((p: any) => ({
      url: `${baseUrl}${getProductHref(p)}`,
      lastModified: p.updatedAt ? new Date(p.updatedAt) : new Date(),
      changeFrequency: 'daily' as const,
      priority: 0.9,
    }));
  } catch (error) {
    console.error('Sitemap product fetch error:', error);
  }

  // Dynamic vacancy routes
  let vacancyRoutes: MetadataRoute.Sitemap = [];
  try {
    await connectDB();
    const vacancies = await Vacancy.find({ isActive: true }).select('_id updatedAt').lean();
    vacancyRoutes = vacancies.map((v: any) => ({
      url: `${baseUrl}/careers/${v._id}`,
      lastModified: v.updatedAt ? new Date(v.updatedAt) : new Date(),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    }));
  } catch (error) {
    console.error('Sitemap vacancy fetch error:', error);
  }

  return [...staticRoutes, ...productRoutes, ...vacancyRoutes];
}
