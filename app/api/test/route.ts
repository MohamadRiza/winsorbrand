import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';

export async function GET() {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json(
      { success: false, error: 'Disabled in production' },
      { status: 403 }
    );
  }

  try {
    await connectDB();
    return NextResponse.json({ success: true, message: 'MongoDB connected!' });
  } catch (error) {
    console.error('[API /api/test] DB connection error:', error);
    return NextResponse.json({ success: false, error: 'Database connection failed' }, { status: 500 });
  }
}