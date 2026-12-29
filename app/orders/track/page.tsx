'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import Link from 'next/link';
import Image from 'next/image';
import toast from 'react-hot-toast';
import { useCurrency } from '@/app/context/CurrencyContext';
import { generateReceiptPdf } from '@/lib/utils/generateReceiptPdf';
import WinsorLoader from '@/components/WinsorLoader';
import TrackHeroTypewriter from './TrackHeroTypewriter';

const DIAL_CODES = [
  { code: '+94', label: 'LK (+94)', placeholder: '0771234567' },
  { code: '+971', label: 'AE (+971)', placeholder: '0501234567' },
  { code: '+44', label: 'UK (+44)', placeholder: '0791112345' },
  { code: '+1', label: 'US / CA (+1)', placeholder: '4155550192' },
  { code: '+91', label: 'IN (+91)', placeholder: '9876543210' },
  { code: '+61', label: 'AU (+61)', placeholder: '0412345678' },
  { code: '+960', label: 'MV (+960)', placeholder: '0771234567' },
  { code: '+65', label: 'SG (+65)', placeholder: '0812345678' },
  { code: '+60', label: 'MY (+60)', placeholder: '0123456789' },
  { code: '+974', label: 'QA (+974)', placeholder: '0331234567' },
  { code: '+966', label: 'SA (+966)', placeholder: '0501234567' },
  { code: '+33', label: 'FR (+33)', placeholder: '0612345678' },
  { code: '+49', label: 'DE (+49)', placeholder: '0151234567' },
  { code: '+39', label: 'IT (+39)', placeholder: '3123456789' },
  { code: '+41', label: 'CH (+41)', placeholder: '0791234567' },
  { code: '+64', label: 'NZ (+64)', placeholder: '0211234567' },
  { code: '+81', label: 'JP (+81)', placeholder: '0901234567' },
  { code: '+82', label: 'KR (+82)', placeholder: '0101234567' },
  { code: '+86', label: 'CN (+86)', placeholder: '1381234567' },
  { code: '+852', label: 'HK (+852)', placeholder: '0912345678' },
  { code: '+62', label: 'ID (+62)', placeholder: '0812345678' },
  { code: '+7', label: 'RU (+7)', placeholder: '9123456789' },
] as const;

const SORTED_DIAL_CODES = [...DIAL_CODES].sort((a, b) => b.code.length - a.code.length);

/**
 * Parses typed, pasted, or URL-provided phone input into:
 * - digits-only local number (max 10 digits)
 * - optional auto-detected country dial code when pasting "+94..." / "0094..." / "9477..."
 * For Sri Lanka (+94), automatically pads 9-digit national pastes (e.g. "+94 771234567" -> "0771234567")
 * so pasted international numbers & checkout redirect links seamlessly match the 10-digit format.
 */
function parseTrackMobileInput(
  rawValue: string,
  currentCode = '+94',
  isFromPasteOrUrl = false
): { mobile: string; detectedCode?: string } {
  const raw = String(rawValue || '').trim();
  if (!raw) return { mobile: '' };

  const compact = raw.replace(/[\s\-()]/g, '');
  const hasPlus = compact.startsWith('+');
  const hasDoubleZero = !hasPlus && /^00\d/.test(compact);

  // 1. Explicit international prefix ("+94...", "0094...", "+44...", etc.)
  if (hasPlus || hasDoubleZero) {
    const allDigits = compact.replace(/\D/g, '');
    const intlDigits = hasDoubleZero ? allDigits.slice(2) : allDigits;

    for (const item of SORTED_DIAL_CODES) {
      const codeDigits = item.code.slice(1);
      if (intlDigits.startsWith(codeDigits)) {
        let remainder = intlDigits.slice(codeDigits.length);
        if (remainder.length >= 7) {
          if (item.code === '+94' && remainder.length === 9 && !remainder.startsWith('0')) {
            remainder = `0${remainder}`;
          }
          return {
            mobile: remainder.slice(0, 10),
            detectedCode: item.code,
          };
        }
      }
    }
  }

  // 2. Digits-only extraction
  const digits = raw.replace(/\D/g, '');
  if (!digits) return { mobile: '' };

  // 2a. Sri Lanka pasted/typed with leading "94" (e.g. "94771234567" -> "0771234567")
  if (currentCode === '+94' && digits.startsWith('94') && digits.length >= 11) {
    let remainder = digits.slice(2);
    if (remainder.length === 9 && !remainder.startsWith('0')) {
      remainder = `0${remainder}`;
    }
    return { mobile: remainder.slice(0, 10) };
  }

  // 2b. Sri Lanka 9-digit national number coming from URL/paste (e.g. ?mobile=771234567 -> 0771234567)
  if (isFromPasteOrUrl && currentCode === '+94' && digits.length === 9 && !digits.startsWith('0')) {
    return { mobile: `0${digits}` };
  }

  // 2c. Other country pasted as "<countryCode><10-digit-number>" without "+"
  const currentCodeDigits = currentCode.replace(/\D/g, '');
  if (
    currentCode !== '+94' &&
    currentCodeDigits &&
    digits.startsWith(currentCodeDigits) &&
    digits.length === currentCodeDigits.length + 10
  ) {
    return { mobile: digits.slice(currentCodeDigits.length) };
  }

  // Standard typing: strict digits-only, max 10 digits
  return { mobile: digits.slice(0, 10) };
}

function buildApiMobileParam(mobileCode: string, localDigits: string): string {
  const cleanDigits = localDigits.replace(/\D/g, '');
  if (!cleanDigits) return '';
  const withoutLeadingZero = cleanDigits.replace(/^0+/, '');
  return `${mobileCode}${withoutLeadingZero || cleanDigits}`;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string }> = {
  pending: { label: 'Order Received', color: '#8b6914', bg: 'rgba(139,105,20,0.08)', border: 'rgba(139,105,20,0.25)' },
  processing: { label: 'Processing & Artisan Assembly', color: '#1d4ed8', bg: 'rgba(29,78,216,0.08)', border: 'rgba(29,78,216,0.25)' },
  shipped: { label: 'Dispatched & In Transit', color: '#047857', bg: 'rgba(4,120,87,0.08)', border: 'rgba(4,120,87,0.25)' },
  delivered: { label: 'Hand Delivered', color: '#15803d', bg: 'rgba(21,128,61,0.08)', border: 'rgba(21,128,61,0.25)' },
  cancelled: { label: 'Cancelled', color: '#b91c1c', bg: 'rgba(185,28,28,0.08)', border: 'rgba(185,28,28,0.25)' },
  cancel_requested: { label: 'Cancellation Requested', color: '#6d28d9', bg: 'rgba(109,40,217,0.08)', border: 'rgba(109,40,217,0.25)' },
};

const TRACKING_STEPS = [
  { key: 'pending', label: 'Order Placed', sub: 'Details Verified' },
  { key: 'processing', label: 'Artisan Assembly', sub: 'Quality Testing' },
  { key: 'shipped', label: 'In Transit', sub: 'Courier Dispatch' },
  { key: 'delivered', label: 'Delivered', sub: 'Enjoy Timepiece' },
];

function getStepIndex(status: string): number {
  switch (status.toLowerCase()) {
    case 'pending': return 0;
    case 'processing': return 1;
    case 'shipped': return 2;
    case 'delivered': return 3;
    case 'cancel_requested': return 0;
    case 'cancelled': return -1;
    default: return 0;
  }
}

function formatTitleCase(str?: string) {
  if (!str) return '';
  return str
    .trim()
    .split(/\s+/)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

interface OrderItemData {
  productTitle: string;
  productModelNo: string;
  productThumbnail: string;
  colorVariant?: string;
  quantity: number;
  price: number;
}

interface OrderData {
  orderRef: string;
  status: string;
  createdAt: string;
  subtotal: number;
  couponCode?: string | null;
  couponDiscountPercent?: number;
  couponDiscountAmount?: number;
  finalTotal?: number;
  mobile?: string;
  items: OrderItemData[];
  shippingAddress: {
    address: string;
    city: string;
    country: string;
    postalCode?: string;
    mobile?: string;
    mobileCode?: string;
  };
  guestName?: string;
  guestEmail?: string;
  guestMobile?: string;
  customerName?: string;
  customerEmail?: string;
  customerMobile?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  paymentProvider?: string | null;
}

function OrderTrackingContent() {
  const { convertPrice } = useCurrency();
  const { user, isLoaded } = useUser();
  const searchParams = useSearchParams();

  const urlRef = searchParams.get('ref')?.trim() || '';
  const urlMobileRaw = searchParams.get('mobile')?.trim() || searchParams.get('phone')?.trim() || '';
  const initialParsedMobile = parseTrackMobileInput(urlMobileRaw, '+94', true);

  const [orderRef, setOrderRef] = useState(urlRef ? urlRef.toUpperCase() : '');
  const [mobileCode, setMobileCode] = useState(initialParsedMobile.detectedCode || '+94');
  const [mobile, setMobile] = useState(initialParsedMobile.mobile || '');
  const [mobileFieldError, setMobileFieldError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<OrderData | null>(null);
  const [copied, setCopied] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const hasAutoTrackedRef = useRef(false);

  // Synchronize state if search parameters change in URL
  useEffect(() => {
    if (urlRef && !orderRef) setOrderRef(urlRef.toUpperCase());
    if (urlMobileRaw && !mobile) {
      const parsed = parseTrackMobileInput(urlMobileRaw, mobileCode, true);
      if (parsed.detectedCode) setMobileCode(parsed.detectedCode);
      if (parsed.mobile) setMobile(parsed.mobile);
    }
  }, [urlRef, urlMobileRaw]);

  // Execute tracking query
  const executeTrack = async (targetRef?: string, targetMob?: string, targetCode?: string) => {
    const ref = (targetRef !== undefined ? targetRef : orderRef).trim().toUpperCase();
    const activeCode = targetCode !== undefined ? targetCode : mobileCode;
    const rawMob = (targetMob !== undefined ? targetMob : mobile).trim();
    const digitsOnly = rawMob.replace(/\D/g, '');

    setError('');
    setMobileFieldError('');

    if (!ref) {
      setError('Please enter your order reference number.');
      return;
    }

    // Validate mobile number: required for guests, and whenever provided must be strictly 10 digits (numbers only)
    if (!digitsOnly && !user?.id) {
      setMobileFieldError('Please enter your 10-digit registered mobile number.');
      setError('Please enter your 10-digit registered mobile number to verify your order.');
      return;
    }

    if (digitsOnly && !/^\d{10}$/.test(digitsOnly)) {
      const msg = 'Mobile number must be exactly 10 digits (numbers only, e.g. 0771234567).';
      setMobileFieldError(msg);
      setError(msg);
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('ref', ref);
      if (digitsOnly) {
        params.set('mobile', buildApiMobileParam(activeCode, digitsOnly));
      }

      const res = await fetch(`/api/orders/guest-track?${params.toString()}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (data.success && data.data) {
        setOrder(data.data);
        if (data.data.orderRef) {
          setOrderRef(data.data.orderRef);
        }
        if (data.data.mobile) {
          const parsedReturned = parseTrackMobileInput(data.data.mobile, activeCode, true);
          if (parsedReturned.detectedCode) setMobileCode(parsedReturned.detectedCode);
          if (parsedReturned.mobile) setMobile(parsedReturned.mobile);
        }
        // Smooth scroll to tracking results card
        setTimeout(() => {
          resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 150);
      } else {
        setError(data.error || 'Order not found. Please verify your reference number & mobile.');
      }
    } catch {
      setError('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  // Automatically track on mount if order reference is present in URL
  useEffect(() => {
    if (!urlRef || hasAutoTrackedRef.current) return;

    // Once Clerk auth is resolved (isLoaded), attempt automatic tracking
    if (isLoaded) {
      hasAutoTrackedRef.current = true;
      const parsed = parseTrackMobileInput(urlMobileRaw, '+94', true);
      executeTrack(urlRef, parsed.mobile, parsed.detectedCode || '+94');
    }
  }, [urlRef, urlMobileRaw, isLoaded]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    executeTrack();
  };

  const handleMobileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const isLikelyPaste = raw.length - mobile.length > 2 || raw.includes('+') || raw.startsWith('00');
    const parsed = parseTrackMobileInput(raw, mobileCode, isLikelyPaste);
    if (parsed.detectedCode) {
      setMobileCode(parsed.detectedCode);
    }
    setMobile(parsed.mobile);
    if (mobileFieldError) setMobileFieldError('');
    if (error) setError('');
  };

  const handleMobilePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text') || '';
    const parsed = parseTrackMobileInput(pasted, mobileCode, true);
    if (parsed.detectedCode) {
      setMobileCode(parsed.detectedCode);
    }
    setMobile(parsed.mobile);
    if (mobileFieldError) setMobileFieldError('');
    if (error) setError('');
  };

  const handleMobileKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Allow navigation, editing shortcuts (Ctrl/Cmd+A/C/V/X), and digits only
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const allowedKeys = [
      'Backspace',
      'Delete',
      'Tab',
      'Enter',
      'Escape',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'Home',
      'End',
    ];
    if (allowedKeys.includes(e.key)) return;
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const handleCopyRef = () => {
    if (!order) return;
    navigator.clipboard.writeText(order.orderRef);
    setCopied(true);
    toast.success(`Reference code "${order.orderRef}" copied to clipboard!`);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleDownloadReceipt = () => {
    if (!order) return;
    const isBank = order.paymentMethod === 'bank_transfer' || (order.paymentMethod || '').toLowerCase().includes('bank');
    const isPaid = order.paymentStatus === 'paid';
    const resolvedMobile =
      order.customerMobile ||
      order.guestMobile ||
      order.mobile ||
      `${order.shippingAddress?.mobileCode || ''} ${order.shippingAddress?.mobile || ''}`.trim() ||
      (mobile ? `${mobileCode} ${mobile}` : 'N/A');

    generateReceiptPdf({
      orderRef: order.orderRef,
      date: new Date(order.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
      customer: {
        name: order.customerName || order.guestName || 'Valued Patron',
        email: order.customerEmail || order.guestEmail || 'N/A',
        mobile: resolvedMobile,
        address: order.shippingAddress.address,
        city: order.shippingAddress.city,
        postalCode: order.shippingAddress.postalCode || 'N/A',
        country: order.shippingAddress.country,
      },
      customerMobile: resolvedMobile,
      items: order.items.map(i => ({
        productTitle: i.productTitle,
        productModelNo: i.productModelNo,
        colorVariant: i.colorVariant,
        quantity: i.quantity,
        price: i.price,
      })),
      subtotal: order.subtotal,
      couponCode: order.couponCode || undefined,
      discountPercent: order.couponDiscountPercent || undefined,
      discountAmount: order.couponDiscountAmount || undefined,
      finalTotal: order.finalTotal ?? order.subtotal,
      paymentMethod: isBank
        ? 'Direct Bank Transfer'
        : order.paymentMethod === 'koko'
        ? 'Koko Buy Now Pay Later'
        : 'Payments.lk Card Payment',
      paymentStatus: isPaid ? 'paid' : 'pending',
    });
    toast.success('Official PDF Receipt downloaded!');
  };

  const statusInfo = order ? (STATUS_CONFIG[order.status] || { label: order.status, color: '#1a1209', bg: 'rgba(26,18,9,0.06)', border: 'rgba(26,18,9,0.2)' }) : null;
  const currentStepIndex = order ? getStepIndex(order.status) : 0;

  return (
    <main>
      <style>{`
        
        .track-page-container {
          min-height: 100vh;
          background: #F8F7F4;
          padding: 40px 20px 90px;
          font-family: 'Jost', sans-serif;
          color: #141414;
        }

        .track-wrapper {
          max-width: 680px;
          margin: 0 auto;
        }

        /* ── Card Container ── */
        .track-card {
          background: #FFFFFF;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-radius: 12px;
          padding: 36px;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.04);
          transition: all 0.25s ease;
        }

        .track-input {
          width: 100%;
          box-sizing: border-box;
          background: #F8F7F4;
          border: 1px solid rgba(20, 20, 20, 0.12);
          border-radius: 6px;
          padding: 14px 16px;
          font-family: 'Jost', sans-serif;
          font-size: 14px;
          color: #141414;
          outline: none;
          transition: all 0.2s ease;
        }
        .track-input:focus {
          border-color: #141414;
          background: #ffffff;
          box-shadow: 0 0 0 3px rgba(20, 20, 20, 0.06);
        }
        .track-input::placeholder {
          color: rgba(20, 20, 20, 0.38);
        }
        .track-input-error {
          border-color: #b91c1c !important;
          background: #fff9f9 !important;
        }
        .track-phone-group {
          display: flex;
          align-items: stretch;
          gap: 10px;
          width: 100%;
        }
        .track-dial-select {
          width: 138px;
          flex-shrink: 0;
          box-sizing: border-box;
          background-color: #F8F7F4;
          border: 1px solid rgba(20, 20, 20, 0.12);
          border-radius: 6px;
          padding: 14px 32px 14px 12px;
          font-family: 'Jost', sans-serif;
          font-size: 13.5px;
          font-weight: 500;
          color: #141414;
          outline: none;
          cursor: pointer;
          transition: all 0.2s ease;
          appearance: none;
          -webkit-appearance: none;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238b6914' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
          background-repeat: no-repeat;
          background-position: right 11px center;
        }
        .track-dial-select:focus {
          border-color: #141414;
          background-color: #ffffff;
          box-shadow: 0 0 0 3px rgba(20, 20, 20, 0.06);
        }
        .track-phone-meta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 7px;
          font-size: 11.5px;
        }

        .track-label {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 10.5px;
          font-weight: 600;
          color: #141414;
          text-transform: uppercase;
          letter-spacing: 0.14em;
          margin-bottom: 8px;
        }

        .track-btn {
          width: 100%;
          padding: 15px;
          background: #141414;
          color: #ffffff;
          border: 1px solid #141414;
          border-radius: 6px;
          cursor: pointer;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          transition: all 0.25s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
        }
        .track-btn:hover:not(:disabled) {
          background: #2C2C2C;
          border-color: #2C2C2C;
        }
        .track-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .item-card-row {
          display: flex;
          gap: 14px;
          align-items: center;
          padding: 14px 0;
          border-bottom: 1px solid rgba(20, 20, 20, 0.08);
        }
        .item-card-row:last-child {
          border-bottom: none;
        }

        @keyframes trackFadeIn {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-up {
          animation: trackFadeIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        @media (max-width: 640px) {
          .track-page-container { padding: 30px 14px 60px; }
          .track-card { padding: 24px 18px; border-radius: 10px; }
          .track-phone-group { gap: 8px; }
          .track-dial-select { width: 116px; padding: 13px 26px 13px 10px; font-size: 12.5px; }
          .track-input { padding: 13px 12px; }
        }
      `}</style>

      {/* 🌟 HERO BANNER */}
      <section className="order-tracking-hero relative w-full min-h-[380px] sm:min-h-[440px] bg-[#0a0a0a] overflow-hidden flex items-center justify-center text-center pt-28 sm:pt-36 pb-16 sm:pb-24">
        <Image
          src="/order_tracking_hero.jpg"
          alt="Winsor Order Tracking"
          fill
          priority
          sizes="100vw"
          className="object-cover object-center opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/45 to-black/70" />
        
        <div className="relative z-10 max-w-2xl px-6">
          <div className="inline-flex items-center gap-2 bg-white/10 border border-white/20 backdrop-blur-md px-4 py-1.5 rounded-full mb-4">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
            <span className="text-[10px] font-semibold text-[#d4af37] tracking-[0.22em] uppercase" style={{ fontFamily: "'Jost', sans-serif" }}>
              WINSOR ORDER TRACKING
            </span>
          </div>
          <TrackHeroTypewriter />
        </div>
      </section>

      <div className="track-page-container">
        <div className="track-wrapper">

          {/* 🌟 SEARCH FORM CARD */}
          <div className="track-card" style={{ marginBottom: 28 }}>
            <form onSubmit={handleTrack} noValidate>
              <div style={{ marginBottom: 20 }}>
                <label className="track-label">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="7" y1="8" x2="17" y2="8" /><line x1="7" y1="12" x2="13" y2="12" />
                  </svg>
                  Order Reference Code *
                </label>
                <input
                  className="track-input"
                  value={orderRef}
                  onChange={e => setOrderRef(e.target.value.toUpperCase())}
                  placeholder="e.g. WG-8F9A2B"
                  autoFocus
                  style={{ fontFamily: "'Cinzel', 'Jost', monospace", letterSpacing: '0.08em', fontWeight: 600 }}
                />
              </div>

              <div>
                <label className="track-label" htmlFor="track-mobile-input">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8b6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                  </svg>
                  Registered Mobile Number *
                </label>
                <div className="track-phone-group">
                  <select
                    aria-label="Country dial code"
                    className="track-dial-select"
                    value={mobileCode}
                    onChange={(e) => {
                      setMobileCode(e.target.value);
                      if (mobileFieldError) setMobileFieldError('');
                      if (error) setError('');
                    }}
                  >
                    {DIAL_CODES.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  <input
                    id="track-mobile-input"
                    className={`track-input${mobileFieldError ? ' track-input-error' : ''}`}
                    style={{ flex: 1, minWidth: 0, letterSpacing: '0.06em', fontVariantNumeric: 'tabular-nums' }}
                    value={mobile}
                    onChange={handleMobileChange}
                    onPaste={handleMobilePaste}
                    onKeyDown={handleMobileKeyDown}
                    placeholder={
                      DIAL_CODES.find((d) => d.code === mobileCode)?.placeholder || '0771234567'
                    }
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]{10}"
                    maxLength={10}
                    autoComplete="tel-national"
                    aria-invalid={Boolean(mobileFieldError)}
                  />
                </div>
                <div className="track-phone-meta">
                  <span style={{ color: mobileFieldError ? '#b91c1c' : 'rgba(20, 20, 20, 0.5)' }}>
                    {mobileFieldError || '10-digit mobile number, digits only'}
                  </span>
                  <span
                    style={{
                      fontWeight: 600,
                      fontVariantNumeric: 'tabular-nums',
                      whiteSpace: 'nowrap',
                      color:
                        mobile.length === 10
                          ? '#0f766e'
                          : mobileFieldError
                            ? '#b91c1c'
                            : 'rgba(20, 20, 20, 0.45)',
                    }}
                  >
                    {mobile.length === 10 ? '✓ 10 / 10' : `${mobile.length} / 10`}
                  </span>
                </div>
              </div>

              {error && error !== mobileFieldError && (
                <div style={{
                  marginTop: 18, background: 'rgba(185,28,28,0.05)',
                  border: '1px solid rgba(185,28,28,0.2)', borderRadius: 12,
                  padding: '14px 18px', fontSize: '13px', color: '#b91c1c',
                  display: 'flex', alignItems: 'center', gap: 10
                }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                  <span>{error}</span>
                </div>
              )}

              <button className="track-btn" type="submit" disabled={loading} style={{ marginTop: 22 }}>
                {loading ? (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                    </svg>
                    Searching Records...
                  </span>
                ) : (
                  <>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    Track Timepiece Order
                  </>
                )}
              </button>
              <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </form>
          </div>

          {/* 🌟 ORDER RESULTS CARD */}
          {order && statusInfo && (
            <div ref={resultsRef} className="track-card animate-fade-up">
              
              {/* Header Status & Action Buttons */}
              <div style={{
                background: statusInfo.bg,
                border: `1px solid ${statusInfo.border}`,
                borderRadius: 16,
                padding: '20px 24px',
                marginBottom: 28,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 14
              }}>
                <div>
                  <div style={{ fontSize: '9.5px', fontWeight: 700, color: 'rgba(26,18,9,0.5)', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 4 }}>
                    Current Order Status
                  </div>
                  <div style={{ fontSize: '22px', fontWeight: 600, color: statusInfo.color, fontFamily: "'Cormorant Garamond', serif" }}>
                    {statusInfo.label}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {/* Copy Ref Button */}
                  <button
                    type="button"
                    onClick={handleCopyRef}
                    style={{
                      background: '#ffffff',
                      border: '1px solid rgba(139,105,20,0.3)',
                      color: '#8b6914',
                      borderRadius: '10px',
                      padding: '9px 14px',
                      cursor: 'pointer',
                      fontSize: '11px',
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      transition: 'all 0.2s ease',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
                    }}
                  >
                    {copied ? (
                      <>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                        Copied!
                      </>
                    ) : (
                      <>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                        Copy Ref
                      </>
                    )}
                  </button>

                  {/* Download PDF Receipt Button */}
                  <button
                    type="button"
                    onClick={handleDownloadReceipt}
                    style={{
                      background: '#8b6914',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '10px',
                      padding: '9px 16px',
                      cursor: 'pointer',
                      fontSize: '11px',
                      fontWeight: 600,
                      letterSpacing: '0.04em',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      transition: 'all 0.2s ease',
                      boxShadow: '0 4px 12px rgba(139,105,20,0.25)'
                    }}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                    PDF Receipt
                  </button>
                </div>
              </div>

              {/* 🌟 4-STEP VISUAL PROGRESS TIMELINE */}
              {order.status !== 'cancelled' && (
                <div style={{ marginBottom: 32, padding: '20px 16px', background: '#faf7f0', borderRadius: 16, border: '1px solid rgba(139,105,20,0.12)' }}>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(26,18,9,0.45)', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 20, textAlign: 'center' }}>
                    Shipment Journey Progress
                  </div>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, position: 'relative', textAlign: 'center' }}>
                    {TRACKING_STEPS.map((step, idx) => {
                      const isCompleted = currentStepIndex >= idx;
                      const isCurrent = currentStepIndex === idx;

                      return (
                        <div key={step.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative', zIndex: 2 }}>
                          {/* Circle Node */}
                          <div style={{
                            width: 32, height: 32, borderRadius: '50%',
                            background: isCompleted ? '#8b6914' : '#ffffff',
                            color: isCompleted ? '#ffffff' : 'rgba(26,18,9,0.4)',
                            border: `2px solid ${isCompleted ? '#8b6914' : 'rgba(26,18,9,0.15)'}`,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: '11px', fontWeight: 700,
                            boxShadow: isCurrent ? '0 0 0 4px rgba(139,105,20,0.2)' : 'none',
                            transition: 'all 0.3s ease', marginBottom: 8
                          }}>
                            {isCompleted && currentStepIndex > idx ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                            ) : (
                              idx + 1
                            )}
                          </div>
                          
                          {/* Label */}
                          <div style={{
                            fontSize: '11px', fontWeight: isCurrent || isCompleted ? 700 : 500,
                            color: isCompleted ? '#1a1209' : 'rgba(26,18,9,0.4)',
                            lineHeight: 1.25, marginBottom: 2
                          }}>
                            {step.label}
                          </div>
                          <div style={{ fontSize: '9px', color: 'rgba(26,18,9,0.45)', display: 'none' }} className="sm:block">
                            {step.sub}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Grid Summary Info */}
              <div style={{ marginBottom: 28 }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(26,18,9,0.45)', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 12 }}>
                  Order Details Overview
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }} className="sm:grid-cols-4">
                  <div style={{ background: '#faf7f0', border: '1px solid rgba(139,105,20,0.12)', borderRadius: 12, padding: '14px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(26,18,9,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>Reference</div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#8b6914', fontFamily: "'Cinzel', monospace" }}>{order.orderRef}</div>
                  </div>

                  <div style={{ background: '#faf7f0', border: '1px solid rgba(139,105,20,0.12)', borderRadius: 12, padding: '14px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(26,18,9,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>Order Date</div>
                    <div style={{ fontSize: '12.5px', color: '#1a1209', fontWeight: 500 }}>
                      {new Date(order.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </div>
                  </div>

                  <div style={{ background: '#faf7f0', border: '1px solid rgba(139,105,20,0.12)', borderRadius: 12, padding: '14px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(26,18,9,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>Client Name</div>
                    <div style={{ fontSize: '12.5px', color: '#1a1209', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{order.guestName || 'Valued Client'}</div>
                  </div>

                  <div style={{ background: '#faf7f0', border: '1px solid rgba(139,105,20,0.12)', borderRadius: 12, padding: '14px' }}>
                    <div style={{ fontSize: '9px', fontWeight: 700, color: 'rgba(26,18,9,0.4)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>Grand Total</div>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#8b6914', fontFamily: "'Cinzel', sans-serif" }}>
                      {convertPrice(order.finalTotal ?? order.subtotal)}
                    </div>
                    {order.couponCode && (
                      <div style={{ fontSize: '10px', fontWeight: 600, color: '#15803d', marginTop: 2 }}>
                        Code {order.couponCode} (-{order.couponDiscountPercent || 0}%)
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div style={{ marginBottom: 28 }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(26,18,9,0.45)', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 12 }}>
                  Timepieces In This Order ({order.items.length})
                </div>
                <div style={{ border: '1px solid rgba(139,105,20,0.12)', borderRadius: 14, padding: '0 18px', background: '#faf7f0' }}>
                  {order.items.map((item, idx) => (
                    <div key={idx} className="item-card-row">
                      <div style={{ width: 52, height: 52, position: 'relative', borderRadius: 10, overflow: 'hidden', background: '#ffffff', border: '1px solid rgba(26,18,9,0.08)', flexShrink: 0 }}>
                        <Image
                          src={item.productThumbnail || '/winsor_hero_backgroundremoved.webp'}
                          alt={item.productTitle}
                          fill
                          sizes="52px"
                          style={{ objectFit: 'contain', padding: '4px' }}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#1a1209', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: "'Cormorant Garamond', serif" }}>
                          {item.productTitle}
                        </div>
                        <div style={{ fontSize: '11px', color: 'rgba(26,18,9,0.5)', marginTop: 2 }}>
                          Model: {item.productModelNo || 'N/A'} {item.colorVariant ? `· ${item.colorVariant}` : ''} · Qty: {item.quantity}
                        </div>
                      </div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#8b6914', fontFamily: "'Cinzel', sans-serif", flexShrink: 0 }}>
                        {convertPrice(item.price * item.quantity)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Delivery Destination */}
              <div style={{ marginBottom: 28 }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: 'rgba(26,18,9,0.45)', textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 8 }}>
                  Delivery Destination
                </div>
                <div style={{ fontSize: '13px', color: '#1a1209', lineHeight: 1.7, background: '#faf7f0', border: '1px solid rgba(139,105,20,0.12)', borderRadius: 12, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8b6914" strokeWidth="2" style={{ flexShrink: 0 }}>
                    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" />
                  </svg>
                  <span>{formatTitleCase(order.shippingAddress.address)}, {formatTitleCase(order.shippingAddress.city)}, {order.shippingAddress.country === 'LK' ? 'Sri Lanka' : formatTitleCase(order.shippingAddress.country)}</span>
                </div>
              </div>

              {/* Concierge Assistance Banner */}
              <div style={{
                background: '#1a1209', color: '#ffffff', borderRadius: 14, padding: '18px 20px',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12
              }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: '#d4af37', letterSpacing: '0.05em' }}>
                    Need Assistance With Your Shipment?
                  </div>
                  <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.7)', marginTop: 2 }}>
                    Our dedicated Concierge Service is available 24/7 for shipping inquiries.
                  </div>
                </div>
                <Link
                  href="/customer-care"
                  style={{
                    background: '#8b6914', color: '#ffffff', padding: '8px 16px', borderRadius: 8,
                    fontSize: '11px', fontWeight: 600, textDecoration: 'none', letterSpacing: '0.06em', textTransform: 'uppercase'
                  }}
                >
                  Contact Concierge →
                </Link>
              </div>

            </div>
          )}

          {/* Back Navigation */}
          <div style={{ textAlign: 'center', marginTop: 36 }}>
            <Link
              href="/collections"
              style={{
                fontSize: '11.5px', color: '#8b6914', textDecoration: 'none',
                letterSpacing: '0.1em', fontWeight: 600, textTransform: 'uppercase',
                borderBottom: '1px dashed rgba(139,105,20,0.4)', paddingBottom: 2,
                transition: 'all 0.2s ease'
              }}
            >
              ← Explore Winsor Timepiece Collections
            </Link>
          </div>

        </div>
      </div>
    </main>
  );
}

export default function GuestOrderTrackingPage() {
  return (
    <Suspense
      fallback={<WinsorLoader fullScreen size="lg" label="Loading Order Tracker…" />}
    >
      <OrderTrackingContent />
    </Suspense>
  );
}
