import mongoose, { Schema, Document } from 'mongoose';
import { IOrder } from '@/types';

export interface IOrderDocument extends Omit<IOrder, '_id'>, Document {}

const OrderItemSchema = new Schema({
  productId: { type: String, required: true },
  productTitle: { type: String, required: true },
  productModelNo: { type: String, required: true },
  productThumbnail: { type: String, required: true },
  colorVariant: { type: String, trim: true },
  quantity: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 0 },
  isGift: { type: Boolean, default: false },
  giftNote: { type: String, trim: true, default: '' },
  canvaLink: { type: String, trim: true, default: '' },
  giftAttachmentUrl: { type: String, trim: true, default: '' },
  giftAttachmentName: { type: String, trim: true, default: '' },
}, { _id: false });

const OrderShippingAddressSchema = new Schema({
  address: { type: String, required: true },
  city: { type: String, required: true },
  postalCode: { type: String, required: true },
  country: { type: String, required: true },
  mobile: { type: String, required: true },
  mobileCode: { type: String, required: true },
}, { _id: false });

const OrderSchema = new Schema<IOrderDocument>({
  clerkId: {
    type: String,
    required: false,   // Optional — null for guest orders
    default: null,
    index: true,
  },
  orderRef: {
    type: String,
    required: [true, 'Order reference is required'],
    unique: true,
    index: true,
  },
  items: {
    type: [OrderItemSchema],
    required: true,
    validate: {
      validator: (v: any[]) => v.length >= 1,
      message: 'An order must contain at least one timepiece',
    }
  },
  shippingAddress: {
    type: OrderShippingAddressSchema,
    required: true,
  },
  subtotal: {
    type: Number,
    required: true,
    min: 0,
  },
  status: {
    type: String,
    enum: ['pending', 'processing', 'shipped', 'delivered', 'cancelled', 'cancel_requested'],
    default: 'pending',
    required: true,
    index: true,
  },
  cancelReason: {
    type: String,
    trim: true,
  },
  isGift: {
    type: Boolean,
    default: false,
  },
  // ── Guest Order Fields ─────────────────────────────────────
  isGuestOrder: {
    type: Boolean,
    default: false,
    index: true,
  },
  guestName: {
    type: String,
    trim: true,
    default: null,
  },
  guestEmail: {
    type: String,
    trim: true,
    lowercase: true,
    default: null,
    index: true,
  },
  guestMobile: {
    type: String,
    trim: true,
    default: null,
  },
  // ── Customer Info Fields ────────────────────────────────────
  customerName: {
    type: String,
    trim: true,
    default: null,
  },
  customerEmail: {
    type: String,
    trim: true,
    lowercase: true,
    default: null,
  },
  customerMobile: {
    type: String,
    trim: true,
    default: null,
  },
  // ── Coupon / Discount Fields ───────────────────────────────
  couponCode: {
    type: String,
    trim: true,
    uppercase: true,
    default: null,
  },
  couponDiscountPercent: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },
  couponDiscountAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  finalTotal: {
    type: Number,
    default: null,
    min: 0,
  },
  // ── Delivery Tracking ─────────────────────────────────────────────────
  deliveredAt: {
    type: Date,
    default: null,
  },
  // ── Payment Fields ────────────────────────────────────────────────────
  paymentMethod: {
    type: String,
    enum: ['card', 'koko', 'bank_transfer'],
    default: 'card',
    index: true,
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'paid', 'failed'],
    default: 'pending',
    index: true,
  },
  paymentProvider: {
    type: String,
    enum: ['payments_lk', 'koko', 'bank_transfer', null],
    default: null,
  },
  paymentsLkCheckoutId: {
    type: String,
    trim: true,
    default: null,
    index: true,
  },
  paymentsLkPaymentId: {
    type: String,
    trim: true,
    default: null,
    index: true,
  },
  paymentsLkEventId: {
    type: String,
    trim: true,
    default: null,
  },
  paymentsLkMode: {
    type: String,
    enum: ['test', 'live', null],
    default: null,
  },
  paymentsLkCardScheme: {
    type: String,
    trim: true,
    default: null,
  },
  paymentsLkCardLast4: {
    type: String,
    trim: true,
    default: null,
  },
  paymentsLkFeeCents: {
    type: Number,
    default: null,
  },
  paymentsLkNetCents: {
    type: Number,
    default: null,
  },
  paymentsLkRefundedCents: {
    type: Number,
    default: null,
  },
  paymentsLkVerifiedAt: {
    type: Date,
    default: null,
  },
  kokoOrderId: {
    type: String,
    trim: true,
    default: null,
    index: true,
  },
  kokoTrnId: {
    type: String,
    trim: true,
    default: null,
    index: true,
  },
  kokoMode: {
    type: String,
    enum: ['qa', 'live', null],
    default: null,
  },
  kokoVerifiedAt: {
    type: Date,
    default: null,
  },
  checkoutSource: {
    type: String,
    enum: ['cart', 'buy_now', 'guest_cart', 'guest_buy_now', null],
    default: null,
  },
  inventoryCommitted: {
    type: Boolean,
    default: true,
  },
  couponCommitted: {
    type: Boolean,
    default: true,
  },
  paidAt: {
    type: Date,
    default: null,
  },
  paymentFailureReason: {
    type: String,
    trim: true,
    default: null,
  },
  receiptUrl: {
    type: String,
    trim: true,
    default: null,
  },
  receiptPublicId: {
    type: String,
    trim: true,
    default: null,
  },
}, { timestamps: true });


// Clear cached model in dev
delete (mongoose.models as any).Order;

export default mongoose.models.Order || mongoose.model<IOrderDocument>('Order', OrderSchema);
