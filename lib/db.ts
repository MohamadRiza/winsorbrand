// lib/db.ts
import mongoose from 'mongoose';

// Cache connection across hot-reloads in dev and API routes in prod
interface CachedMongoose {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
  listenersAttached?: boolean;
}

const cached: CachedMongoose = (global as any).mongoose || {
  conn: null,
  promise: null,
  listenersAttached: false,
};
(global as any).mongoose = cached;

function attachConnectionListeners() {
  if (cached.listenersAttached) return;
  cached.listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Connection error:', err?.message || err);
    cached.conn = null;
    cached.promise = null;
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] Disconnected — clearing cached connection for auto-reconnect');
    cached.conn = null;
    cached.promise = null;
  });

  mongoose.connection.on('close', () => {
    cached.conn = null;
    cached.promise = null;
  });
}

export async function connectDB(): Promise<typeof mongoose> {
  const MONGODB_URI = process.env.MONGODB_URI;

  if (!MONGODB_URI) {
    throw new Error('Please define MONGODB_URI in .env.local');
  }

  attachConnectionListeners();

  // If already connected, return active connection immediately
  if (mongoose.connection.readyState === 1) {
    cached.conn = mongoose;
    return cached.conn;
  }

  // If previously resolved promise is stale (disconnected/disconnecting), clear it so we actually reconnect
  if (
    cached.promise &&
    mongoose.connection.readyState !== 2 // 2 = connecting
  ) {
    cached.promise = null;
    cached.conn = null;
  }

  if (!cached.promise) {
    const opts = {
      bufferCommands: false,
      maxPoolSize: 15,
      minPoolSize: 2,
      maxIdleTimeMS: 30000,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      heartbeatFrequencyMS: 10000,
    };

    cached.promise = mongoose.connect(MONGODB_URI, opts).then((m) => m);
  }

  try {
    cached.conn = await cached.promise;
    return cached.conn;
  } catch (error) {
    // Reset cached promise on failure so next request can retry
    cached.promise = null;
    cached.conn = null;
    throw error;
  }
}
