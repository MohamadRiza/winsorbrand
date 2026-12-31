import mongoose, { Schema, Document } from 'mongoose';

export type CheckoutLeadSource =
  | 'buy_now_guest'
  | 'buy_now_member'
  | 'cart_guest'
  | 'cart_member';

export type CheckoutLeadStage =
  | 'delivery_form'
  | 'review'
  | 'payment'
  | 'payment_initiated'
  | 'order_placed';

export interface ICheckoutLeadItem {
  productId: string;
  productTitle: string;
  productModelNo?: string;
  productThumbnail?: string;
  colorVariant?: string;
  quantity: number;
  price: number;
}

export interface ICheckoutLead extends Document {
  sessionId: string;
  source: CheckoutLeadSource;
  stage: CheckoutLeadStage;
  customer: {
    name: string;
    email: string;
    mobileCode: string;
    mobile: string;
    fullPhone: string;
    address: string;
    city: string;
    postalCode: string;
    country: string;
  };
  items: ICheckoutLeadItem[];
  subtotal: number;
  couponCode: string | null;
  discountAmount: number;
  finalTotal: number;
  paymentMethod: 'card' | 'koko' | 'bank_transfer' | null;
  orderRef: string | null;
  pageUrl: string;
  clerkId: string | null;
  isCompleted: boolean;
  completedAt: Date | null;
  completedBy: string | null;
  expiresAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const CheckoutLeadItemSchema = new Schema<ICheckoutLeadItem>(
  {
    productId: { type: String, default: '' },
    productTitle: { type: String, default: 'Timepiece' },
    productModelNo: { type: String, default: '' },
    productThumbnail: { type: String, default: '' },
    colorVariant: { type: String, default: '' },
    quantity: { type: Number, default: 1, min: 1 },
    price: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const CheckoutLeadSchema = new Schema<ICheckoutLead>(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    source: {
      type: String,
      enum: ['buy_now_guest', 'buy_now_member', 'cart_guest', 'cart_member'],
      required: true,
      index: true,
    },
    stage: {
      type: String,
      enum: ['delivery_form', 'review', 'payment', 'payment_initiated', 'order_placed'],
      default: 'delivery_form',
      index: true,
    },
    customer: {
      name: { type: String, default: '', trim: true },
      email: { type: String, default: '', trim: true, lowercase: true },
      mobileCode: { type: String, default: '', trim: true },
      mobile: { type: String, default: '', trim: true },
      fullPhone: { type: String, default: '', trim: true },
      address: { type: String, default: '', trim: true },
      city: { type: String, default: '', trim: true },
      postalCode: { type: String, default: '', trim: true },
      country: { type: String, default: '', trim: true },
    },
    items: {
      type: [CheckoutLeadItemSchema],
      default: [],
    },
    subtotal: { type: Number, default: 0 },
    couponCode: { type: String, default: null },
    discountAmount: { type: Number, default: 0 },
    finalTotal: { type: Number, default: 0 },
    paymentMethod: {
      type: String,
      enum: ['card', 'koko', 'bank_transfer', null],
      default: null,
    },
    orderRef: {
      type: String,
      default: null,
      index: true,
    },
    pageUrl: {
      type: String,
      default: '',
    },
    clerkId: {
      type: String,
      default: null,
    },
    isCompleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    completedBy: {
      type: String,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

CheckoutLeadSchema.index({ isCompleted: 1, updatedAt: -1 });
CheckoutLeadSchema.index({ isCompleted: 1, completedAt: 1 });
CheckoutLeadSchema.index({ isCompleted: 1, createdAt: 1 });
CheckoutLeadSchema.index({ updatedAt: -1 });
CheckoutLeadSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.CheckoutLead ||
  mongoose.model<ICheckoutLead>('CheckoutLead', CheckoutLeadSchema);
