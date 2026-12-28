// types/index.ts

export type WarrantyOption =
  | 'no_warranty'
  | '3_months'
  | '6_months'
  | '1_year'
  | '2_years';

export const WARRANTY_LABELS: Record<WarrantyOption, string> = {
  no_warranty: 'No Warranty',
  '3_months':  '3 Months',
  '6_months':  '6 Months',
  '1_year':    '1 Year',
  '2_years':   '2 Years',
};

export type ProductType = 'watch' | 'accessory';

export type AccessoryCategory =
  | 'belts'
  | 'wallets'
  | 'cardholders'
  | 'straps'
  | 'essentials';

export const ACCESSORY_CATEGORY_LABELS: Record<AccessoryCategory, string> = {
  belts: 'Belts',
  wallets: 'Wallets',
  cardholders: 'Cardholders',
  straps: 'Watch Straps & Care',
  essentials: 'Essentials & Others',
};

export type CollectionSection =
  | 'sports'
  | 'new'
  | 'luxury'
  | 'limited'
  | 'bestsellers'
  | 'accessories';

export type GiftCategorySlug = string;

export interface CloudinaryAsset {
  url:      string;
  publicId: string;
}

export interface ColorVariant {
  colorName: string;
  colorHex?: string; // Optional — admin uploads swatch image instead
  qty:       number;
  inStock:   boolean;
  image?:    CloudinaryAsset;
}

export interface IGiftCategory {
  _id:       string;
  slug:      string;
  label:     string;
  emoji:     string;
  image?:    string;
  isActive:  boolean;
  sortOrder: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IProduct {
  _id?:        string;
  productType?: ProductType;
  accessoryCategory?: AccessoryCategory | string;
  title:       string;
  brand:       'Winsor';
  modelNo:     string;
  watchShape?: string;
  price:       number;
  description: string;
  warranty:    WarrantyOption;
  specifications: Record<string, string>;
  colorVariants:  ColorVariant[];

  collectionSections: CollectionSection[];
  giftCategories:     GiftCategorySlug[];

  thumbnail: CloudinaryAsset;
  images:    CloudinaryAsset[];
  video?:    CloudinaryAsset;

  isActive:       boolean;
  isSoldOut:      boolean; // ✅ NEW: Sold out status
  showOnHome:     boolean;
  showOnGiftHome?: boolean; // ✅ NEW: Celebrate Moments Gift section homepage toggle
  stickerEnabled: boolean;
  stickerText:    string;

  createdAt?: Date;
  updatedAt?: Date;
}

export interface ApiResponse<T> {
  success: boolean;
  data?:   T;
  error?:  string;
  message?: string;
}

export type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'cancel_requested';

export type PaymentMethod = 'card' | 'koko' | 'bank_transfer';
export type PaymentStatus = 'pending' | 'paid' | 'failed';

export interface IOrderItem {
  productId: string;
  productTitle: string;
  productModelNo: string;
  productThumbnail: string;
  colorVariant?: string;
  quantity: number;
  price: number;
  isGift?: boolean;
  giftNote?: string;
  canvaLink?: string;
  giftAttachmentUrl?: string;
  giftAttachmentName?: string;
}

export interface IOrderShippingAddress {
  address: string;
  city: string;
  postalCode: string;
  country: string;
  mobile: string;
  mobileCode: string;
}

export type PaymentProvider = 'payments_lk' | 'koko' | 'bank_transfer';
export type CheckoutSource = 'cart' | 'buy_now' | 'guest_cart' | 'guest_buy_now';

export interface IOrder {
  _id?: string;
  clerkId?: string | null;   // null for guest orders
  orderRef: string;
  items: IOrderItem[];
  shippingAddress: IOrderShippingAddress;
  subtotal: number;
  status: OrderStatus;
  cancelReason?: string;
  isGift?: boolean;
  // Guest order fields
  isGuestOrder?: boolean;
  guestName?: string | null;
  guestEmail?: string | null;
  guestMobile?: string | null;
  // Customer info fields
  customerName?: string | null;
  customerEmail?: string | null;
  customerMobile?: string | null;
  // Coupon / Discount fields
  couponCode?: string | null;
  couponDiscountPercent?: number;
  couponDiscountAmount?: number;
  finalTotal?: number | null;
  // Payment fields
  paymentMethod?: PaymentMethod;
  paymentStatus?: PaymentStatus;
  paymentProvider?: PaymentProvider | null;
  paymentsLkCheckoutId?: string | null;
  paymentsLkPaymentId?: string | null;
  paymentsLkEventId?: string | null;
  paymentsLkMode?: 'test' | 'live' | null;
  paymentsLkCardScheme?: string | null;
  paymentsLkCardLast4?: string | null;
  paymentsLkFeeCents?: number | null;
  paymentsLkNetCents?: number | null;
  paymentsLkRefundedCents?: number | null;
  paymentsLkVerifiedAt?: Date | null;
  kokoOrderId?: string | null;
  kokoTrnId?: string | null;
  kokoMode?: 'qa' | 'live' | null;
  kokoVerifiedAt?: Date | null;
  gatewayConfirmed?: boolean;
  checkoutSource?: CheckoutSource | null;
  inventoryCommitted?: boolean;
  couponCommitted?: boolean;
  paidAt?: Date | null;
  paymentFailureReason?: string | null;
  receiptUrl?: string | null;
  receiptPublicId?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
  deliveredAt?: Date | null;
}

export interface IReview {
  _id?: string;
  productId: string;
  orderId?: string;
  userId: string;
  username: string;
  userAvatar?: string;
  rating: number;
  comment: string;
  images?: string[];
  isAnonymous: boolean;
  isFake: boolean;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: Date;
  updatedAt?: Date;
}