import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@clerk/nextjs/server';
import { getVerifiedClerkUserId } from '@/lib/clerkAuth';
import { connectDB } from '@/lib/db';
import Customer from '@/lib/models/Customer';
import { sanitizePhoneInput, sanitizePostalCodeInput } from '@/lib/contactInput';

function sanitizeProfileImageUrl(val: unknown): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== 'string') return '';
  const trimmed = val.trim().slice(0, 600);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // ignore invalid URLs
  }
  return '';
}

function cleanTextField(val: unknown, maxLen: number): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export async function GET(req: NextRequest) {
  try {
    const userId = await getVerifiedClerkUserId(req);
    const queryClerkId = req.nextUrl.searchParams.get('clerkId')?.trim();

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Please sign in.' },
        { status: 401 }
      );
    }

    if (queryClerkId && queryClerkId !== userId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden. Account session mismatch.' },
        { status: 403 }
      );
    }

    await connectDB();

    let customer = await Customer.findOne({ clerkId: userId });

    // Only auto-link by email using the cryptographically verified Clerk user profile
    // (never trust `?email=` query parameter) and never overwrite another user's clerkId
    if (!customer) {
      try {
        const clerkUser = await currentUser();
        const primaryEmail =
          clerkUser?.emailAddresses?.find((e) => e.id === clerkUser.primaryEmailAddressId)
            ?.emailAddress || clerkUser?.emailAddresses?.[0]?.emailAddress;

        if (primaryEmail) {
          const normalized = primaryEmail.toLowerCase().trim();
          const unlinked = await Customer.findOne({
            email: normalized,
            $or: [{ clerkId: null }, { clerkId: '' }, { clerkId: { $exists: false } }],
          });
          if (unlinked) {
            unlinked.clerkId = userId;
            await unlinked.save();
            customer = unlinked;
          }
        }
      } catch (e) {
        console.warn('Auto-link customer by verified Clerk email fallback warning:', e);
      }
    }

    return NextResponse.json({ success: true, data: customer || null });
  } catch (error: any) {
    console.error('Fetch customer profile API error:', error);
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getVerifiedClerkUserId(req);

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Please sign in.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 }
      );
    }

    const { clerkId, email, mobileCode, mobile, profileImage, country, address, city, postalCode } = body;

    if (typeof clerkId === 'string' && clerkId.trim() && clerkId.trim() !== userId) {
      return NextResponse.json(
        { success: false, error: 'Forbidden. Account session mismatch.' },
        { status: 403 }
      );
    }

    // Resolve verified email from Clerk session when available so a caller cannot spoof another customer's email
    let verifiedEmails: string[] = [];
    let primaryVerifiedEmail = '';
    try {
      const clerkUser = await currentUser();
      if (clerkUser?.emailAddresses?.length) {
        verifiedEmails = clerkUser.emailAddresses
          .map((e) => e.emailAddress?.toLowerCase().trim())
          .filter((e): e is string => Boolean(e));
        primaryVerifiedEmail =
          clerkUser.emailAddresses
            .find((e) => e.id === clerkUser.primaryEmailAddressId)
            ?.emailAddress?.toLowerCase()
            .trim() ||
          verifiedEmails[0] ||
          '';
      }
    } catch {
      // Non-fatal fallback if Clerk backend lookup is transiently unavailable
    }

    const submittedEmail = typeof email === 'string' ? email.toLowerCase().trim().slice(0, 160) : '';
    let normalizedEmail = '';
    if (verifiedEmails.length > 0) {
      normalizedEmail = submittedEmail && verifiedEmails.includes(submittedEmail)
        ? submittedEmail
        : primaryVerifiedEmail;
    } else {
      normalizedEmail = submittedEmail;
    }

    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return NextResponse.json(
        { success: false, error: 'A valid email address is required' },
        { status: 400 }
      );
    }

    await connectDB();

    const safeMobileCode = cleanTextField(mobileCode, 12);
    const resolvedDialCode = safeMobileCode || '+94';
    const sanitizedMobile =
      mobile !== undefined
        ? sanitizePhoneInput(String(mobile), resolvedDialCode).mobile
        : undefined;
    const sanitizedPostalCode =
      postalCode !== undefined
        ? sanitizePostalCodeInput(String(postalCode), 15).trim()
        : undefined;
    const safeProfileImage = sanitizeProfileImageUrl(profileImage);
    const safeCountry = cleanTextField(country, 80);
    const safeAddress = cleanTextField(address, 300);
    const safeCity = cleanTextField(city, 100);

    // Strictly look up the caller's own customer record (never hijack another clerkId's record)
    let customer = await Customer.findOne({ clerkId: userId });

    if (!customer) {
      const byEmail = await Customer.findOne({ email: normalizedEmail });
      if (byEmail) {
        if (byEmail.clerkId && byEmail.clerkId !== userId) {
          return NextResponse.json(
            { success: false, error: 'This email address is already linked to another account.' },
            { status: 409 }
          );
        }
        customer = byEmail;
      }
    }

    if (customer) {
      customer.clerkId = userId;
      customer.email = normalizedEmail;
      if (safeMobileCode !== undefined) customer.mobileCode = safeMobileCode;
      if (sanitizedMobile !== undefined) customer.mobile = sanitizedMobile;
      if (safeProfileImage !== undefined) customer.profileImage = safeProfileImage;
      if (safeCountry !== undefined) customer.country = safeCountry;
      if (safeAddress !== undefined) customer.address = safeAddress;
      if (safeCity !== undefined) customer.city = safeCity;
      if (sanitizedPostalCode !== undefined) customer.postalCode = sanitizedPostalCode;
      await customer.save();
    } else {
      customer = await Customer.create({
        clerkId: userId,
        email: normalizedEmail,
        mobileCode: safeMobileCode,
        mobile: sanitizedMobile || '',
        profileImage: safeProfileImage,
        country: safeCountry,
        address: safeAddress,
        city: safeCity,
        postalCode: sanitizedPostalCode || '',
      });
    }

    return NextResponse.json({ success: true, data: customer });
  } catch (error: any) {
    console.error('Save customer profile API error:', error);
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    );
  }
}
