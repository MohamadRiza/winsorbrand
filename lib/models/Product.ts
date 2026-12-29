// lib/models/Product.ts
import mongoose, { Schema, Document } from 'mongoose';
import { WarrantyOption, IProduct } from '@/types';

const CloudinaryAssetSchema = new Schema({
  url:      { type: String, required: true },
  publicId: { type: String, required: true },
}, { _id: false });

const ColorVariantSchema = new Schema({
  colorName: { type: String, required: true },
  colorHex:  { type: String, required: false, default: '' }, // Optional — admin uses swatch image
  qty:       { type: Number, required: true, min: 0, default: 0 },
  inStock:   { type: Boolean, default: true },
  image:     { type: CloudinaryAssetSchema, required: false },
}, { _id: true });

ColorVariantSchema.pre('save', function () {
  this.inStock = this.qty > 0;
});

const warrantyValues: WarrantyOption[] = [
  'no_warranty', '3_months', '6_months', '1_year', '2_years',
];

const ProductSchema = new Schema<IProduct & Document>(
  {
    productType:       { type: String, enum: ['watch', 'accessory'], default: 'watch' },
    accessoryCategory: { type: String, default: '', trim: true },
    title:      { type: String, required: true, trim: true },
    brand:      { type: String, default: 'Winsor', immutable: true },
    modelNo:    { type: String, required: true, trim: true },
    watchShape: { type: String, required: false, default: '', trim: true },

    price: { type: Number, required: true, min: 0 },
    description: {
      type:     String,
      required: true,
      validate: {
        validator: (v: string) => v.trim().split(/\s+/).length <= 500,
        message:   'Description must not exceed 500 words',
      },
    },
    warranty: {
      type:    String,
      enum:    warrantyValues,
      default: 'no_warranty',
    },
    specifications: {
      type:    Map,
      of:      String,
      default: {},
    },
    colorVariants: {
      type:     [ColorVariantSchema],
      required: true,
      validate: {
        validator: (v: unknown[]) => v.length >= 1,
        message:   'At least one color variant is required',
      },
    },

    thumbnail: { type: CloudinaryAssetSchema, required: true },
    images: {
      type:     [CloudinaryAssetSchema],
      default:  [],
      validate: {
        validator: (v: unknown[]) => v.length <= 10,
        message:   'Maximum 10 gallery images allowed',
      },
    },
    video: { type: CloudinaryAssetSchema, default: null },

    isActive:       { type: Boolean, default: true },
    isSoldOut:      { type: Boolean, default: false }, // ✅ NEW FIELD
    showOnHome:     { type: Boolean, default: false },
    showOnGiftHome: { type: Boolean, default: false }, // ✅ Celebrate Moments Gift Section Homepage Toggle
    stickerEnabled: { type: Boolean, default: false },
    stickerText:    { type: String,  default: '', trim: true, maxlength: 40 },

    collectionSections: {
      type:    [String],
      enum:    ['sports', 'new', 'luxury', 'limited', 'bestsellers', 'accessories'],
      default: [],
    },

    giftCategories: {
      type:    [String],
      default: [],
    },
  },
  { timestamps: true }
);

ProductSchema.index({ showOnHome: 1, isActive: 1, isSoldOut: 1 });
ProductSchema.index({ isActive: 1, productType: 1, createdAt: -1 });
ProductSchema.index({ isActive: 1, productType: 1, price: 1 });
ProductSchema.index({ brand: 1 });
ProductSchema.index({ collectionSections: 1, isActive: 1, showOnHome: 1 });
ProductSchema.index({ giftCategories: 1, isActive: 1, showOnGiftHome: 1 });

delete (mongoose.models as any).Product;

export default mongoose.model<IProduct & Document>('Product', ProductSchema);