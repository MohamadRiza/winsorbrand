import mongoose, { Schema, Document } from 'mongoose';

export interface ITrackingLockout extends Document {
  ip: string;
  failedAttempts: number;
  windowStartedAt: Date;
  blockedUntil: Date | null;
  expiresAt: Date;
}

const TrackingLockoutSchema = new Schema<ITrackingLockout>(
  {
    ip: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      maxlength: 64,
    },
    failedAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    windowStartedAt: {
      type: Date,
      default: Date.now,
    },
    blockedUntil: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 }, // MongoDB TTL auto-cleanup after 24h
    },
  },
  { timestamps: true }
);

const TrackingLockout =
  mongoose.models.TrackingLockout ||
  mongoose.model<ITrackingLockout>('TrackingLockout', TrackingLockoutSchema);

export default TrackingLockout;
