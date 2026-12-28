import { IProduct } from '@/types';

type ProductRouteLike = Pick<
  Partial<IProduct>,
  '_id' | 'productType' | 'collectionSections'
> & {
  id?: string;
};

/**
 * Single source of truth for identifying whether a product belongs to
 * Winsor Accessories (belts, wallets, cardholders, straps, lifestyle essentials)
 * rather than the core watch collections.
 */
export function isAccessoryProduct(product?: ProductRouteLike | null): boolean {
  if (!product) return false;
  if (product.productType === 'accessory') return true;
  if (
    Array.isArray(product.collectionSections) &&
    product.collectionSections.includes('accessories')
  ) {
    return true;
  }
  return false;
}

/**
 * Canonical detail page route:
 * - Accessories -> /accessories/[id]
 * - Watches     -> /collections/[id]
 */
export function getProductHref(product?: ProductRouteLike | null): string {
  const id = product?._id || product?.id;
  if (!id) {
    return isAccessoryProduct(product) ? '/accessories' : '/collections';
  }
  return isAccessoryProduct(product) ? `/accessories/${id}` : `/collections/${id}`;
}
