import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await connectDB();
    const dbConnected = mongoose.connection.readyState === 1;
    return NextResponse.json(
      {
        success: dbConnected,
        status: dbConnected ? 'ok' : 'degraded',
        dbConnected,
        uptimeSec: Math.round(process.uptime()),
      },
      {
        status: dbConnected ? 200 : 503,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        status: 'error',
        dbConnected: false,
        error: err?.message || 'Database connection error',
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
}
