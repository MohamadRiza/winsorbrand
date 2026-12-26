'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@clerk/nextjs';
import toast from 'react-hot-toast';
import { generateReceiptPdf } from '@/lib/utils/generateReceiptPdf';
import { buildClerkAuthHeaders } from '@/lib/clerkClientHeaders';
import { submitKokoCheckoutForm } from '@/lib/kokoClient';
import { trackAddPaymentInfo, trackPurchase } from '@/lib/metaPixel';
import {
  ClientCouponResult,
  computeCouponTotals,
  normalizeCouponInput,
  validateCouponCodeRequest,
} from '@/lib/couponClient';
import {
  createCheckoutLeadSessionId,
  sendCheckoutLead,
  CheckoutLeadPayload,
  CheckoutLeadStageClient,
} from '@/lib/checkoutLeadClient';

export interface BuyNowItem {
  productId: string;
  productTitle: string;
  productModelNo: string;
  productThumbnail: string;
  colorVariant?: string;
  quantity: number;
  price: number;
}

interface CompletedReceiptSnapshot {
  subtotal: number;
  couponCode?: string;
  discountPercent?: number;
  discountAmount?: number;
  finalTotal: number;
}

interface BuyNowModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: BuyNowItem | null;
  profile: {
    clerkId?: string;
    name?: string;
    email?: string;
    address?: string;
    city?: string;
    postalCode?: string;
    country?: string;
    mobile?: string;
    mobileCode?: string;
  } | null;
  userFirstName?: string;
  userLastName?: string;
  userEmail?: string;
  onOrderSuccess?: (orderRef: string) => void;
}

type PayMethod = 'card' | 'koko' | 'bank_transfer';
type Step = 'confirm' | 'payment' | 'success';

const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];

export default function BuyNowModal({
  isOpen, onClose, item, profile,
  userFirstName, userLastName, userEmail, onOrderSuccess,
}: BuyNowModalProps) {
  const { getToken, userId: clerkUserId } = useAuth();
  const [step, setStep] = useState<Step>('confirm');
  const [submitting, setSubmitting] = useState(false);
  const [orderRef, setOrderRef] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedRef, setCopiedRef] = useState(false);

  const [payMethod, setPayMethod] = useState<PayMethod>('card');
  const [bankReceipt, setBankReceipt] = useState<File | null>(null);
  const [bankReceiptName, setBankReceiptName] = useState('');
  const [bankTransferConfirmed, setBankTransferConfirmed] = useState(false);
  const [bankReceiptUploading, setBankReceiptUploading] = useState(false);

  // Coupon state
  const [appliedCoupon, setAppliedCoupon] = useState<ClientCouponResult | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [receiptSnapshot, setReceiptSnapshot] = useState<CompletedReceiptSnapshot | null>(null);
  const leadSessionIdRef = useRef<string>('');
  const latestLeadRef = useRef<CheckoutLeadPayload | null>(null);

  useEffect(() => {
    if (isOpen) {
      leadSessionIdRef.current = createCheckoutLeadSessionId('bm');
      setStep('confirm'); setErrorMsg(''); setOrderRef('');
      setPayMethod('card'); setBankReceipt(null);
      setBankReceiptName(''); setBankTransferConfirmed(false);
      setAppliedCoupon(null); setCouponInput('');
      setCouponLoading(false); setCouponError(null);
      setReceiptSnapshot(null);
    }
  }, [isOpen]);

  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  // ── Non-blocking Checkout Lead Capture for Signed-In Buy Now ──
  const memberSubtotal = item ? item.price * item.quantity : 0;
  const { discountAmount: memberDiscount, finalTotal: memberFinalTotal } = computeCouponTotals(
    memberSubtotal,
    appliedCoupon?.discountPercent
  );
  const memberStage: CheckoutLeadStageClient =
    step === 'success' ? 'order_placed' : step === 'payment' ? 'payment' : 'review';

  latestLeadRef.current = item
    ? {
        sessionId: leadSessionIdRef.current,
        source: 'buy_now_member',
        stage: memberStage,
        customer: {
          name: [userFirstName, userLastName].filter(Boolean).join(' ') || profile?.name || '',
          email: userEmail || profile?.email || '',
          mobileCode: profile?.mobileCode || '',
          mobile: profile?.mobile || '',
          address: profile?.address || '',
          city: profile?.city || '',
          postalCode: profile?.postalCode || '',
          country: profile?.country || '',
        },
        items: [
          {
            productId: item.productId,
            productTitle: item.productTitle,
            productModelNo: item.productModelNo,
            productThumbnail: item.productThumbnail,
            colorVariant: item.colorVariant || '',
            quantity: item.quantity,
            price: item.price,
          },
        ],
        subtotal: memberSubtotal,
        couponCode: appliedCoupon?.code || null,
        discountAmount: memberDiscount,
        finalTotal: memberFinalTotal,
        paymentMethod: step === 'payment' || step === 'success' ? payMethod : null,
        orderRef: orderRef || null,
        clerkId: clerkUserId || profile?.clerkId || null,
      }
    : null;

  useEffect(() => {
    if (!isOpen || !item || !leadSessionIdRef.current) return;
    const timer = setTimeout(() => {
      if (latestLeadRef.current) {
        sendCheckoutLead(latestLeadRef.current);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [isOpen, item?.productId, step, appliedCoupon?.code, payMethod, profile?.mobile, profile?.address]);

  if (!isOpen || !item) return null;

  const isProfileComplete = !!(
    profile?.address && profile?.city && profile?.postalCode &&
    profile?.country && profile?.mobile && profile?.mobileCode
  );
  const subtotal = item.price * item.quantity;
  const { discountAmount, finalTotal } = computeCouponTotals(subtotal, appliedCoupon?.discountPercent);

  const handleApplyCoupon = async () => {
    const code = normalizeCouponInput(couponInput.trim());
    if (!code) {
      setCouponError('Please enter a coupon code');
      return;
    }

    setCouponLoading(true);
    setCouponError(null);
    const result = await validateCouponCodeRequest(code, clerkUserId || profile?.clerkId || null);
    setCouponLoading(false);

    if (result.ok) {
      setAppliedCoupon(result.data);
      setCouponInput(result.data.code);
      setCouponError(null);
      setBankTransferConfirmed(false);
      toast.success(`Coupon "${result.data.code}" applied — ${result.data.discountPercent}% off!`);
    } else {
      setAppliedCoupon(null);
      setCouponError(result.error);
      toast.error(result.error);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError(null);
    setBankTransferConfirmed(false);
    toast.success('Coupon removed');
  };

  const handleReceiptSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) { toast.error('Invalid file. Please upload a PDF, JPG, PNG, or WEBP.'); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error('File too large. Maximum receipt size is 10 MB.'); return; }
    setBankReceipt(file); setBankReceiptName(file.name);
  };

  const handleConfirm = () => {
    if (!isProfileComplete) {
      setErrorMsg('Please complete your shipping address in your Profile settings before purchasing.');
      return;
    }
    setErrorMsg(''); setStep('payment');
  };

  const handlePlaceOrder = async () => {
    setErrorMsg('');
    if (payMethod === 'bank_transfer') {
      if (!bankTransferConfirmed) { toast.error('Please confirm you have made the bank transfer.'); return; }
      if (!bankReceipt) { toast.error('Please upload your bank transfer receipt.'); return; }
    }
    const pixelItems = [{
      id: item.productId,
      name: item.productTitle,
      price: item.price,
      quantity: item.quantity,
      variant: item.colorVariant,
      modelNo: item.productModelNo,
    }];
    trackAddPaymentInfo({
      items: pixelItems,
      value: finalTotal,
      paymentMethod: payMethod === 'card' ? 'payments_lk' : payMethod,
      checkoutFlow: 'buy_now',
      couponCode: appliedCoupon?.code || null,
    });
    setSubmitting(true);
    let isRedirecting = false;
    try {
      const authHeaders = await buildClerkAuthHeaders(getToken);
      if (payMethod === 'card') {
        const checkoutRes = await fetch('/api/payment/payments-lk/checkout', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: clerkUserId || profile?.clerkId,
            isGuest: false,
            checkoutSource: 'buy_now',
            returnPath: typeof window !== 'undefined' ? window.location.pathname : '/collections',
            items: [{
              productId: item.productId,
              colorVariant: item.colorVariant || '',
              quantity: item.quantity,
              isGift: false,
              giftNote: '',
              canvaLink: '',
              giftAttachmentUrl: '',
              giftAttachmentName: '',
            }],
            shippingAddress: {
              address: profile!.address,
              city: profile!.city,
              postalCode: profile!.postalCode,
              country: profile!.country,
              mobile: profile!.mobile,
              mobileCode: profile!.mobileCode,
            },
            isGift: false,
            couponCode: appliedCoupon?.code || null,
            validationToken: appliedCoupon?.validationToken || null,
            customerName: [userFirstName, userLastName].filter(Boolean).join(' ') || profile?.name || 'Valued Client',
            customerEmail: userEmail || profile?.email || '',
            customerMobile: `${profile?.mobileCode || ''} ${profile?.mobile || ''}`.trim(),
          }),
        });
        const checkoutData = await checkoutRes.json();
        if (!checkoutRes.ok || !checkoutData.success || !checkoutData.data?.checkoutUrl) {
          throw new Error(checkoutData.error || 'Failed to initiate Payments.lk checkout.');
        }
        const checkoutUrl = String(checkoutData.data.checkoutUrl);
        if (!/^https:\/\/([a-z0-9-]+\.)?payments\.lk\//i.test(checkoutUrl)) {
          throw new Error('Unexpected payment gateway URL.');
        }
        const nextOrderRef = checkoutData.data.orderRef || '';
        setOrderRef(nextOrderRef);
        if (latestLeadRef.current) {
          sendCheckoutLead(
            {
              ...latestLeadRef.current,
              stage: 'payment_initiated',
              paymentMethod: 'card',
              orderRef: nextOrderRef || null,
            },
            { beacon: true }
          );
        }
        isRedirecting = true;
        toast.loading('Redirecting to Payments.lk secure checkout...');
        window.location.assign(checkoutUrl);
        return;
      } else if (payMethod === 'koko') {
        const kokoRes = await fetch('/api/payment/koko/checkout', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: clerkUserId || profile?.clerkId,
            isGuest: false,
            checkoutSource: 'buy_now',
            returnPath: typeof window !== 'undefined' ? window.location.pathname : '/collections',
            items: [{
              productId: item.productId,
              colorVariant: item.colorVariant || '',
              quantity: item.quantity,
              isGift: false,
              giftNote: '',
              canvaLink: '',
              giftAttachmentUrl: '',
              giftAttachmentName: '',
            }],
            shippingAddress: {
              address: profile!.address,
              city: profile!.city,
              postalCode: profile!.postalCode,
              country: profile!.country,
              mobile: profile!.mobile,
              mobileCode: profile!.mobileCode,
            },
            isGift: false,
            couponCode: appliedCoupon?.code || null,
            validationToken: appliedCoupon?.validationToken || null,
            customerName: [userFirstName, userLastName].filter(Boolean).join(' ') || profile?.name || 'Valued Client',
            customerEmail: userEmail || profile?.email || '',
            customerMobile: `${profile?.mobileCode || ''} ${profile?.mobile || ''}`.trim(),
          }),
        });
        const kokoData = await kokoRes.json();
        if (!kokoRes.ok || !kokoData.success || !kokoData.data?.actionUrl || !kokoData.data?.fields) {
          throw new Error(kokoData.error || 'Failed to initiate Koko checkout.');
        }
        const nextOrderRef = kokoData.data.orderRef || '';
        setOrderRef(nextOrderRef);
        if (latestLeadRef.current) {
          sendCheckoutLead(
            {
              ...latestLeadRef.current,
              stage: 'payment_initiated',
              paymentMethod: 'koko',
              orderRef: nextOrderRef || null,
            },
            { beacon: true }
          );
        }
        isRedirecting = true;
        toast.loading('Redirecting to Koko Buy Now Pay Later...');
        submitKokoCheckoutForm(kokoData.data.actionUrl, kokoData.data.fields);
        return;
      } else {
        const ref = `WN-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
        setOrderRef(ref);
        const res = await fetch('/api/customer/orders', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: clerkUserId || profile?.clerkId,
            orderRef: ref,
            checkoutSource: 'buy_now',
            items: [{
              productId: item.productId, productTitle: item.productTitle,
              productModelNo: item.productModelNo, productThumbnail: item.productThumbnail,
              colorVariant: item.colorVariant || '', quantity: item.quantity, price: item.price,
              isGift: false, giftNote: '', canvaLink: '', giftAttachmentUrl: '', giftAttachmentName: '',
            }],
            shippingAddress: {
              address: profile!.address, city: profile!.city, postalCode: profile!.postalCode,
              country: profile!.country, mobile: profile!.mobile, mobileCode: profile!.mobileCode,
            },
            subtotal,
            isGift: false,
            couponCode: appliedCoupon?.code || null,
            validationToken: appliedCoupon?.validationToken || null,
            customerName: [userFirstName, userLastName].filter(Boolean).join(' ') || profile?.name || 'Valued Client',
            customerEmail: userEmail || profile?.email || '',
            customerMobile: `${profile?.mobileCode || ''} ${profile?.mobile || ''}`.trim(),
            paymentMethod: 'bank_transfer',
            paymentStatus: 'pending',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to place order.');

        const createdOrder = data.data;
        const resolvedSubtotal = typeof createdOrder?.subtotal === 'number' ? createdOrder.subtotal : subtotal;
        const resolvedCouponCode = createdOrder?.couponCode || appliedCoupon?.code || undefined;
        const resolvedDiscountPercent =
          typeof createdOrder?.couponDiscountPercent === 'number' && createdOrder.couponDiscountPercent > 0
            ? createdOrder.couponDiscountPercent
            : appliedCoupon?.discountPercent;
        const resolvedDiscountAmount =
          typeof createdOrder?.couponDiscountAmount === 'number' && createdOrder.couponDiscountAmount > 0
            ? createdOrder.couponDiscountAmount
            : discountAmount > 0
            ? discountAmount
            : undefined;
        const resolvedFinalTotal =
          typeof createdOrder?.finalTotal === 'number' ? createdOrder.finalTotal : finalTotal;

        setReceiptSnapshot({
          subtotal: resolvedSubtotal,
          couponCode: resolvedCouponCode,
          discountPercent: resolvedDiscountPercent,
          discountAmount: resolvedDiscountAmount,
          finalTotal: resolvedFinalTotal,
        });

        setBankReceiptUploading(true);
        const fileBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error('Failed to read receipt file.'));
          reader.readAsDataURL(bankReceipt!);
        });
        const receiptRes = await fetch('/api/payment/bank-receipt', {
          method: 'POST', headers: authHeaders,
          body: JSON.stringify({ clerkId: clerkUserId || profile?.clerkId, orderRef: ref, fileBase64, fileName: bankReceipt!.name, mimeType: bankReceipt!.type, isGuest: false }),
        });
        setBankReceiptUploading(false);
        const receiptData = await receiptRes.json();
        if (!receiptData.success) throw new Error(receiptData.error || 'Failed to upload receipt.');
        trackPurchase({
          orderRef: ref,
          items: pixelItems,
          value: resolvedFinalTotal,
          paymentMethod: 'bank_transfer',
          checkoutFlow: 'buy_now',
          couponCode: resolvedCouponCode || null,
        });
        if (latestLeadRef.current) {
          sendCheckoutLead({
            ...latestLeadRef.current,
            stage: 'order_placed',
            paymentMethod: 'bank_transfer',
            orderRef: ref,
          });
        }
        if (onOrderSuccess) onOrderSuccess(ref);
        setStep('success');
        toast.success('Order placed! We will verify your bank transfer within 24 hours.');
      }
    } catch (err: any) {
      console.error('[BuyNowModal]', err);
      setBankReceiptUploading(false);
      setErrorMsg(err?.message || 'Order placement failed. Please try again.');
    } finally {
      if (!isRedirecting) setSubmitting(false);
    }
  };

  const handleCopyRef = () => {
    if (!orderRef) return;
    navigator.clipboard.writeText(orderRef);
    setCopiedRef(true);
    toast.success(`Reference code "${orderRef}" copied!`);
    setTimeout(() => setCopiedRef(false), 2500);
  };

  const handleDownloadReceipt = () => {
    if (!orderRef || !item) return;
    const resolvedMobile = `${profile?.mobileCode || ''} ${profile?.mobile || ''}`.trim() || 'N/A';
    const snapSubtotal = receiptSnapshot?.subtotal ?? subtotal;
    const snapFinalTotal = receiptSnapshot?.finalTotal ?? finalTotal;
    const snapCouponCode = receiptSnapshot?.couponCode || appliedCoupon?.code || undefined;
    const snapDiscountPercent = receiptSnapshot?.discountPercent ?? appliedCoupon?.discountPercent ?? undefined;
    const snapDiscountAmount = receiptSnapshot?.discountAmount ?? (appliedCoupon ? discountAmount : undefined);

    generateReceiptPdf({
      orderRef,
      customer: {
        name: profile?.name || 'Customer',
        email: profile?.email || userEmail || 'N/A',
        mobile: resolvedMobile,
        address: profile?.address || 'N/A',
        city: profile?.city || 'N/A',
        postalCode: profile?.postalCode || 'N/A',
        country: profile?.country || 'N/A',
      },
      customerMobile: resolvedMobile,
      items: [{ productTitle: item.productTitle, productModelNo: item.productModelNo, colorVariant: item.colorVariant, quantity: item.quantity, price: item.price }],
      subtotal: snapSubtotal,
      couponCode: snapCouponCode,
      discountPercent: snapDiscountPercent,
      discountAmount: snapDiscountAmount,
      finalTotal: snapFinalTotal,
      paymentMethod:
        payMethod === 'card'
          ? 'Payments.lk Card Payment'
          : payMethod === 'koko'
          ? 'Koko Buy Now Pay Later'
          : 'Direct Bank Transfer',
      paymentStatus: payMethod === 'bank_transfer' ? 'pending' : 'paid',
    });
    toast.success('PDF Receipt downloaded successfully!');
  };

  return (
    <>
      <style>{`
        @keyframes bnm-fade-in { from{opacity:0;transform:scale(0.97) translateY(8px)}to{opacity:1;transform:scale(1) translateY(0)} }
        @keyframes bnm-spin { to{transform:rotate(360deg)} }

        .bnm-overlay {
          position: fixed;
          inset: 0;
          z-index: 9998;
          background: rgba(16, 13, 9, 0.62);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
        }

        .bnm-dialog {
          background: #ffffff;
          border: 1px solid rgba(139, 105, 20, 0.18);
          border-radius: 18px;
          width: 100%;
          max-width: 480px;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 28px 72px rgba(20, 16, 10, 0.22);
          animation: bnm-fade-in 0.25s cubic-bezier(0.16, 1, 0.3, 1) forwards;
          font-family: 'Jost', sans-serif;
          scrollbar-width: thin;
          scrollbar-color: rgba(139, 105, 20, 0.25) transparent;
          position: relative;
        }

        .bnm-dialog::-webkit-scrollbar { width: 5px; }
        .bnm-dialog::-webkit-scrollbar-thumb { background: rgba(139, 105, 20, 0.25); border-radius: 4px; }

        .bnm-header {
          padding: 22px 26px 16px;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          position: sticky;
          top: 0;
          background: rgba(255, 255, 255, 0.96);
          backdrop-filter: blur(8px);
          z-index: 5;
          border-bottom: 1px solid rgba(139, 105, 20, 0.12);
          margin-bottom: 18px;
        }

        .bnm-title {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: 25px;
          font-weight: 500;
          color: #141414;
          margin: 0;
          letter-spacing: 0.01em;
          line-height: 1.2;
        }

        .bnm-subtitle {
          font-family: 'Jost', sans-serif;
          font-size: 12.5px;
          color: #666666;
          margin: 4px 0 0;
          font-weight: 400;
        }

        .bnm-close {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 1px solid rgba(139, 105, 20, 0.22);
          background: #FAF8F3;
          color: #6B5B3E;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 16px;
          flex-shrink: 0;
          transition: all 0.22s ease;
        }
        .bnm-close:hover {
          background: rgba(139, 105, 20, 0.1);
          color: #8B6914;
          border-color: rgba(139, 105, 20, 0.45);
        }

        .bnm-stepper-container {
          padding: 0 26px 16px;
        }
        .bnm-stepper-track {
          display: flex;
          align-items: center;
          justify-content: space-between;
          position: relative;
        }
        .bnm-stepper-line {
          flex: 1;
          height: 1.5px;
          background: rgba(20, 20, 20, 0.1);
          margin: 0 8px;
          transition: background 0.3s ease;
        }
        .bnm-stepper-line.active {
          background: linear-gradient(90deg, #9C7A3C, #8B6914);
          height: 1.5px;
        }

        .bnm-step-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: rgba(20, 20, 20, 0.18);
        }
        .bnm-step-dot.completed {
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          box-shadow: 0 2px 8px rgba(139, 105, 20, 0.22);
        }
        .bnm-step-badge {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #ffffff;
          box-shadow: 0 4px 12px rgba(139, 105, 20, 0.28);
        }

        .bnm-body {
          padding: 0 26px 24px;
        }

        .bnm-card {
          background: #FAF8F4;
          border: 1px solid rgba(139, 105, 20, 0.15);
          border-radius: 12px;
          padding: 16px 18px;
          margin-bottom: 14px;
          position: relative;
        }

        .bnm-section-label {
          font-size: 10.5px;
          font-weight: 600;
          color: #7A5C10;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          margin-bottom: 12px;
        }

        .bnm-pay-option {
          border: 1px solid rgba(139, 105, 20, 0.18);
          border-radius: 12px;
          padding: 16px 18px;
          cursor: pointer;
          transition: all 0.22s ease;
          background: #ffffff;
          display: flex;
          align-items: flex-start;
          gap: 14px;
          width: 100%;
          box-sizing: border-box;
          margin-bottom: 12px;
          text-align: left;
          position: relative;
          overflow: hidden;
        }
        .bnm-pay-option.active {
          border-color: #8B6914;
          border-width: 1.5px;
          background: #FFFEFA;
          box-shadow: 0 6px 18px rgba(139, 105, 20, 0.1);
        }
        .bnm-pay-option:hover {
          border-color: rgba(139, 105, 20, 0.45);
        }

        .bnm-corner-ribbon {
          position: absolute;
          top: 0;
          right: 0;
          width: 26px;
          height: 26px;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          border-bottom-left-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #ffffff;
        }

        .bnm-radio {
          width: 18px;
          height: 18px;
          border-radius: 50%;
          border: 1.5px solid rgba(139, 105, 20, 0.45);
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s ease;
          margin-top: 1px;
        }
        .bnm-radio.active {
          border-color: #8B6914;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
        }
        .bnm-radio.active::after {
          content: '';
          width: 6px;
          height: 6px;
          background: #ffffff;
          border-radius: 50%;
        }

        .bnm-bank-details {
          background: #FAF8F4;
          border: 1px solid rgba(139, 105, 20, 0.16);
          border-radius: 12px;
          padding: 14px 16px;
          margin-top: 12px;
        }

        .bnm-bank-row {
          display: flex;
          justify-content: space-between;
          font-size: 12px;
          line-height: 1.6;
          color: #141414;
        }
        .bnm-bank-row + .bnm-bank-row {
          border-top: 1px solid rgba(139, 105, 20, 0.1);
          margin-top: 6px;
          padding-top: 6px;
        }

        .bnm-info-box {
          background: #FAF8F4;
          border: 1px solid rgba(139, 105, 20, 0.18);
          border-radius: 10px;
          padding: 12px 14px;
          margin-top: 12px;
          display: flex;
          gap: 10px;
          align-items: flex-start;
        }

        .bnm-receipt-upload {
          border: 1.5px dashed rgba(139, 105, 20, 0.34);
          border-radius: 12px;
          padding: 14px;
          text-align: center;
          cursor: pointer;
          transition: all 0.22s ease;
          position: relative;
          overflow: hidden;
          margin-top: 12px;
          background: #FAF8F4;
        }
        .bnm-receipt-upload:hover {
          border-color: #8B6914;
          background: #F7F2E8;
        }
        .bnm-receipt-upload input {
          position: absolute;
          inset: 0;
          opacity: 0;
          cursor: pointer;
          width: 100%;
          height: 100%;
        }

        .bnm-btn-primary {
          width: 100%;
          height: 48px;
          box-sizing: border-box;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          color: #ffffff;
          border: 1px solid rgba(139, 105, 20, 0.45);
          border-radius: 999px;
          cursor: pointer;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.13em;
          text-transform: uppercase;
          transition: all 0.22s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          box-shadow: 0 8px 20px rgba(139, 105, 20, 0.24);
          margin-top: 0;
        }
        .bnm-btn-primary:hover:not(:disabled) {
          background: linear-gradient(135deg, #7A5C10 0%, #684E0D 100%);
          border-color: #684E0D;
          box-shadow: 0 10px 24px rgba(139, 105, 20, 0.32);
          transform: translateY(-1px);
        }
        .bnm-btn-primary:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          box-shadow: none;
        }

        .bnm-btn-outline {
          width: 100%;
          height: 48px;
          box-sizing: border-box;
          background: #FFFFFF;
          border: 1.5px solid rgba(139, 105, 20, 0.34);
          color: #7A5C10;
          border-radius: 999px;
          cursor: pointer;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 500;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          margin-top: 0;
          transition: all 0.2s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }
        .bnm-btn-outline:hover {
          border-color: #8B6914;
          background: #FAF8F3;
          color: #684E0D;
        }

        .bnm-checkbox-row {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 8px 0 2px;
          cursor: pointer;
          margin-top: 8px;
        }
        .bnm-checkbox {
          width: 18px;
          height: 18px;
          border: 1.5px solid rgba(139, 105, 20, 0.4);
          border-radius: 4px;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.2s ease;
          margin-top: 1px;
        }
        .bnm-checkbox.checked {
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          border-color: #8B6914;
        }

        .bnm-trust-footer {
          display: flex;
          align-items: center;
          justify-content: space-around;
          margin-top: 20px;
          padding-top: 16px;
          border-top: 1px solid rgba(139, 105, 20, 0.12);
        }
        .bnm-trust-item {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11.5px;
          font-weight: 500;
          color: #666666;
        }

        @media (max-width: 520px) {
          .bnm-dialog { border-radius: 16px; max-height: 92vh; }
          .bnm-header { padding: 18px 20px 14px; }
          .bnm-stepper-container { padding: 0 20px 14px; }
          .bnm-body { padding: 0 20px 20px; }
          .bnm-title { font-size: 22px; }
          .bnm-trust-footer { flex-wrap: wrap; gap: 10px; justify-content: center; }
          .bnm-btn-outline { width: 100%; }
          .bnm-actions-row .bnm-btn-outline { width: auto; min-width: 96px; padding-left: 18px; padding-right: 18px; }
        }
      `}</style>

      <div className="bnm-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="bnm-dialog">
          {/* Header */}
          <div className="bnm-header">
            <div>
              <h2 className="bnm-title">
                {step === 'confirm' ? 'Review Purchase' : step === 'payment' ? 'Select Payment' : 'Order Confirmed'}
              </h2>
              <p className="bnm-subtitle">
                {step === 'confirm' ? 'Verify your delivery details' : step === 'payment' ? 'Choose how you would like to pay' : 'Your timepiece order is placed'}
              </p>
            </div>
            <button className="bnm-close" onClick={onClose} aria-label="Close modal">&#215;</button>
          </div>

          {/* Stepper Progress Bar */}
          {step !== 'success' && (
            <div className="bnm-stepper-container">
              <div className="bnm-stepper-track">
                {step === 'confirm' ? (
                  <>
                    <div className="bnm-step-badge">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    </div>
                    <div className="bnm-stepper-line" />
                    <div className="bnm-step-dot" />
                    <div className="bnm-stepper-line" />
                    <div className="bnm-step-dot" />
                  </>
                ) : (
                  <>
                    <div className="bnm-step-dot completed">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    </div>
                    <div className="bnm-stepper-line active" />
                    <div className="bnm-step-badge">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    </div>
                    <div className="bnm-stepper-line" />
                    <div className="bnm-step-dot" />
                  </>
                )}
              </div>
            </div>
          )}

          <div className="bnm-body">
            {/* ── STEP 1: Review Purchase ── */}
            {step === 'confirm' && (
              <>
                {/* YOUR ITEM */}
                <div className="bnm-section-label">Your Item</div>
                <div className="bnm-card">
                  <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                    <img
                      src={item.productThumbnail || '/winsor_hero_backgroundremoved.webp'}
                      alt={item.productTitle}
                      style={{ width: 62, height: 62, objectFit: 'contain', borderRadius: 8, background: '#ffffff', flexShrink: 0, border: '1px solid rgba(20,20,20,0.08)' }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '15px', fontWeight: 600, color: '#141414' }}>{item.productTitle}</div>
                      <div style={{ fontSize: '12px', color: '#666666', marginTop: 2 }}>
                        Model: {item.productModelNo}{item.colorVariant && ` · ${item.colorVariant}`} · Qty: {item.quantity}
                      </div>
                      <div style={{ fontSize: '16px', fontWeight: 600, color: '#141414', marginTop: 6 }}>
                        LKR {subtotal.toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* DELIVERING TO */}
                <div className="bnm-section-label">Delivering To</div>
                {isProfileComplete ? (
                  <div className="bnm-card">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" style={{ flexShrink: 0, marginTop: 3 }}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                        <span style={{ fontSize: '13px', color: '#141414', lineHeight: 1.5 }}>
                          {profile?.address}, {profile?.city}, {profile?.postalCode}, {profile?.country}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" style={{ flexShrink: 0 }}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                        <span style={{ fontSize: '13px', color: '#141414' }}>{profile?.mobileCode} {profile?.mobile}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, paddingTop: 8, borderTop: '1px solid rgba(20,20,20,0.08)' }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" style={{ flexShrink: 0 }}><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                        <span style={{ fontSize: '11.5px', color: '#666666' }}>
                          To change your address, visit{' '}
                          <a href="/profile" style={{ color: '#8B6914', fontWeight: 600, textDecoration: 'underline' }}>Profile settings.</a>
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ background: '#FFF5F5', border: '1px solid rgba(220,38,38,0.2)', borderRadius: 8, padding: '14px 16px', marginBottom: 14 }}>
                    <div style={{ fontSize: '13px', color: '#DC2626', fontWeight: 600, marginBottom: 4 }}>
                      Shipping address incomplete
                    </div>
                    <div style={{ fontSize: '12px', color: '#666666' }}>
                      Please complete your address in{' '}
                      <a href="/profile" style={{ color: '#8B6914', fontWeight: 600, textDecoration: 'underline' }}>Profile settings</a>{' '}
                      before purchasing.
                    </div>
                  </div>
                )}

                {/* PRIVILEGE / COUPON CODE BOX */}
                <div className="bnm-section-label">Privilege / Coupon Code</div>
                <div className="bnm-card" style={{ padding: '14px 16px' }}>
                  {!appliedCoupon ? (
                    <>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input
                          type="text"
                          placeholder="Enter coupon code..."
                          aria-label="Coupon code"
                          value={couponInput}
                          maxLength={24}
                          onChange={(e) => {
                            setCouponInput(normalizeCouponInput(e.target.value));
                            if (couponError) setCouponError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleApplyCoupon();
                            }
                          }}
                          style={{
                            flex: 1,
                            minWidth: 0,
                            padding: '9px 12px',
                            border: couponError ? '1px solid #dc2626' : '1px solid rgba(20,20,20,0.14)',
                            borderRadius: 8,
                            fontFamily: "'Jost', sans-serif",
                            fontSize: '12.5px',
                            fontWeight: 600,
                            letterSpacing: '0.08em',
                            color: '#141414',
                            background: '#ffffff',
                            outline: 'none',
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleApplyCoupon}
                          disabled={couponLoading || !couponInput.trim()}
                          style={{
                            padding: '9px 16px',
                            background: (couponLoading || !couponInput.trim())
                              ? 'rgba(139,105,20,0.16)'
                              : 'linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%)',
                            color: (couponLoading || !couponInput.trim()) ? 'rgba(20,20,20,0.4)' : '#ffffff',
                            border: 'none',
                            borderRadius: 8,
                            fontFamily: "'Jost', sans-serif",
                            fontSize: '11px',
                            fontWeight: 600,
                            cursor: (couponLoading || !couponInput.trim()) ? 'not-allowed' : 'pointer',
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            flexShrink: 0,
                          }}
                        >
                          {couponLoading ? '...' : 'Apply'}
                        </button>
                      </div>
                      {couponError && (
                        <div style={{ fontSize: '11.5px', color: '#b91c1c', marginTop: 6, fontWeight: 500 }}>
                          {couponError}
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: 'rgba(21,128,61,0.06)', border: '1px solid rgba(21,128,61,0.22)', borderRadius: 8, padding: '9px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#15803d" strokeWidth="2.5" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12" /></svg>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#15803d', letterSpacing: '0.06em' }}>
                            {appliedCoupon.code} ({appliedCoupon.discountPercent}% OFF)
                          </div>
                          <div style={{ fontSize: '11px', color: '#166534' }}>
                            You save LKR {discountAmount.toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveCoupon}
                        style={{
                          background: 'transparent',
                          border: '1px solid rgba(220,38,38,0.28)',
                          color: '#b91c1c',
                          borderRadius: 6,
                          padding: '4px 10px',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                {/* ORDER TOTAL CARD */}
                <div className="bnm-card" style={{ display: 'flex', flexDirection: 'column', gap: appliedCoupon ? 8 : 0 }}>
                  {appliedCoupon && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: '#666666' }}>
                        <span>Subtotal</span>
                        <span>LKR {subtotal.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: '#15803d', fontWeight: 600 }}>
                        <span>Coupon ({appliedCoupon.code} · {appliedCoupon.discountPercent}%)</span>
                        <span>−LKR {discountAmount.toLocaleString()}</span>
                      </div>
                      <div style={{ borderTop: '1px dashed rgba(20,20,20,0.1)', margin: '2px 0' }} />
                    </>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(139,105,20,0.09)', border: '1px solid rgba(139,105,20,0.16)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B6914' }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="2" width="16" height="20" rx="2" ry="2" /><line x1="8" y1="6" x2="16" y2="6" /><line x1="8" y1="10" x2="16" y2="10" /><line x1="8" y1="14" x2="12" y2="14" /></svg>
                      </div>
                      <div>
                        <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#141414', letterSpacing: '0.06em', textTransform: 'uppercase' }}>Order Total</div>
                        <div style={{ fontSize: '11px', color: '#666666' }}>Inclusive of all taxes</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      {appliedCoupon && (
                        <div style={{ fontSize: '12px', color: '#888888', textDecoration: 'line-through' }}>
                          LKR {subtotal.toLocaleString()}
                        </div>
                      )}
                      <div style={{ fontSize: '18px', fontWeight: 600, color: '#141414' }}>
                        LKR {finalTotal.toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                {errorMsg && (
                  <div style={{ background: '#FFF5F5', border: '1px solid rgba(220,38,38,0.2)', borderRadius: 8, padding: '12px 14px', marginBottom: 14, fontSize: '12px', color: '#DC2626' }}>
                    {errorMsg}
                  </div>
                )}

                <div className="bnm-actions-row" style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 16 }}>
                  <button className="bnm-btn-outline" onClick={onClose} style={{ width: 110, flexShrink: 0 }}>
                    Cancel
                  </button>
                  <button className="bnm-btn-primary" onClick={handleConfirm} disabled={!isProfileComplete} style={{ flex: 1 }}>
                    Continue to Payment &#8594;
                  </button>
                </div>

                {/* Footer Trust Badges */}
                <div className="bnm-trust-footer">
                  <div className="bnm-trust-item">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>
                    <span>100% Authentic</span>
                  </div>
                  <div className="bnm-trust-item">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    <span>Secure Payment</span>
                  </div>
                  <div className="bnm-trust-item">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg>
                    <span>Easy Returns</span>
                  </div>
                </div>
              </>
            )}

            {/* ── STEP 2: Select Payment ── */}
            {step === 'payment' && (
              <>
                {/* ORDER TOTAL BAR */}
                <div className="bnm-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px' }}>
                  <div>
                    <span style={{ fontSize: '11.5px', color: '#666666', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Order Total</span>
                    {appliedCoupon && (
                      <div style={{ fontSize: '11px', color: '#15803d', fontWeight: 600, marginTop: 2 }}>
                        {appliedCoupon.code} applied (−LKR {discountAmount.toLocaleString()})
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {appliedCoupon && (
                      <div style={{ fontSize: '11.5px', color: '#888888', textDecoration: 'line-through' }}>
                        LKR {subtotal.toLocaleString()}
                      </div>
                    )}
                    <span style={{ fontSize: '18px', fontWeight: 600, color: '#141414' }}>LKR {finalTotal.toLocaleString()}</span>
                  </div>
                </div>

                <div className="bnm-section-label">Payment Method</div>

                {/* Option 1: Pay Online via Payments.lk */}
                <div
                  className={`bnm-pay-option ${payMethod === 'card' ? 'active' : ''}`}
                  onClick={() => setPayMethod('card')}
                >
                  {payMethod === 'card' && (
                    <div className="bnm-corner-ribbon" title="Selected">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    </div>
                  )}
                  <div className={`bnm-radio ${payMethod === 'card' ? 'active' : ''}`} />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2" /><line x1="1" y1="10" x2="23" y2="10" /></svg>
                      <span style={{ fontWeight: 600, fontSize: '13.5px', color: '#141414' }}>Pay Online via Payments.lk</span>
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#666666', marginTop: 3 }}>
                      Visa · Mastercard · Amex · LankaQR · Bank Pay
                    </div>
                    {/* Payment brand badges */}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      {['VISA', 'Mastercard', 'AMEX', 'LankaQR', 'Bank Pay'].map((b) => (
                        <span key={b} style={{ fontSize: '9px', fontWeight: 600, color: '#6B5B3E', background: '#FAF8F4', border: '1px solid rgba(139,105,20,0.18)', borderRadius: 4, padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          {b}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Option 2: Koko Buy Now Pay Later */}
                <div
                  className={`bnm-pay-option ${payMethod === 'koko' ? 'active' : ''}`}
                  onClick={() => { setPayMethod('koko'); setBankReceipt(null); setBankReceiptName(''); setBankTransferConfirmed(false); }}
                >
                  {payMethod === 'koko' && (
                    <div className="bnm-corner-ribbon" title="Selected">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    </div>
                  )}
                  <div className={`bnm-radio ${payMethod === 'koko' ? 'active' : ''}`} />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '10px', fontWeight: 800, letterSpacing: '0.08em', color: '#FFFFFF', background: 'linear-gradient(135deg, #6D28D9, #4F46E5)', borderRadius: 5, padding: '2px 7px' }}>
                        KOKO
                      </span>
                      <span style={{ fontWeight: 600, fontSize: '13.5px', color: '#141414' }}>Koko: Buy Now Pay Later</span>
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#666666', marginTop: 3 }}>
                      Pay in 3 interest free instalments with Koko.
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 7 }}>
                      <span style={{ fontSize: '10px', fontWeight: 700, color: '#4C1D95', background: '#F5F3FF', border: '1px solid rgba(109,40,217,0.2)', borderRadius: 4, padding: '2px 7px' }}>
                        3 × LKR {(finalTotal / 3).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span style={{ fontSize: '9px', fontWeight: 600, color: '#6B5B3E', background: '#FAF8F4', border: '1px solid rgba(139,105,20,0.18)', borderRadius: 4, padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        0% Interest
                      </span>
                    </div>
                  </div>
                </div>

                {/* Option 3: Direct Bank Transfer */}
                <div
                  className={`bnm-pay-option ${payMethod === 'bank_transfer' ? 'active' : ''}`}
                  onClick={() => setPayMethod('bank_transfer')}
                >
                  {/* Corner Checkmark Badge when active */}
                  {payMethod === 'bank_transfer' && (
                    <div className="bnm-corner-ribbon" title="Selected">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    </div>
                  )}
                  <div className={`bnm-radio ${payMethod === 'bank_transfer' ? 'active' : ''}`} />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><line x1="3" y1="21" x2="21" y2="21" /><line x1="6" y1="18" x2="6" y2="11" /><line x1="10" y1="18" x2="10" y2="11" /><line x1="14" y1="18" x2="14" y2="11" /><line x1="18" y1="18" x2="18" y2="11" /><polygon points="12 3 2 10 22 10 12 3" /></svg>
                      <span style={{ fontWeight: 600, fontSize: '13.5px', color: '#141414' }}>Direct Bank Transfer</span>
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#666666', marginTop: 3 }}>
                      Transfer and upload receipt – verified within 24 hrs
                    </div>
                  </div>
                </div>

                {payMethod === 'bank_transfer' && (
                  <>
                    {/* Bank details card */}
                    <div className="bnm-bank-details">
                      <div style={{ fontSize: '10px', fontWeight: 600, color: '#666666', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>Bank Transfer Details</div>
                      <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Bank</span><span style={{ fontWeight: 600 }}>NATIONS TRUST BANK</span></div>
                      <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Account No.</span><span style={{ fontWeight: 600, fontFamily: 'monospace' }}>100460045365</span></div>
                      <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Branch</span><span style={{ fontWeight: 600 }}>Bankshall Street (PETTAH)</span></div>
                      <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Amount</span><span style={{ fontWeight: 700, color: '#141414' }}>LKR {finalTotal.toLocaleString()}</span></div>
                    </div>

                    {/* Alert info box */}
                    <div className="bnm-info-box">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" style={{ flexShrink: 0, marginTop: 1 }}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                      <span style={{ fontSize: '12px', color: '#444444', lineHeight: 1.5 }}>
                        Please upload your payment receipt after completing the transfer. Your order will be verified within 24 hours.
                      </span>
                    </div>

                    {/* Receipt Upload Input */}
                    <div className="bnm-receipt-upload">
                      <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={handleReceiptSelect} />
                      {bankReceiptName ? (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#15803d" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                          <span style={{ fontSize: '13px', color: '#15803d', fontWeight: 600 }}>{bankReceiptName}</span>
                        </div>
                      ) : (
                        <>
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.6" style={{ margin: '0 auto 6px', display: 'block' }}><polyline points="16 16 12 12 8 16" /><line x1="12" y1="12" x2="12" y2="21" /><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" /></svg>
                          <div style={{ fontSize: '12.5px', color: '#141414', fontWeight: 600 }}>Click to upload transfer receipt</div>
                          <div style={{ fontSize: '11px', color: '#666666', marginTop: 3 }}>PDF, JPG, PNG, WEBP · Max 10 MB</div>
                        </>
                      )}
                    </div>

                    {/* Checkbox */}
                    <div className="bnm-checkbox-row" onClick={() => setBankTransferConfirmed(v => !v)}>
                      <div className={`bnm-checkbox ${bankTransferConfirmed ? 'checked' : ''}`}>
                        {bankTransferConfirmed && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                      </div>
                      <span style={{ fontSize: '12.5px', color: '#141414', lineHeight: 1.5 }}>
                        I confirm I have transferred <strong>LKR {finalTotal.toLocaleString()}</strong> to the account above.
                      </span>
                    </div>
                  </>
                )}

                {errorMsg && (
                  <div style={{ background: '#FFF5F5', border: '1px solid rgba(220,38,38,0.2)', borderRadius: 8, padding: '12px 14px', marginBottom: 14, fontSize: '12px', color: '#DC2626' }}>
                    {errorMsg}
                  </div>
                )}

                <div className="bnm-actions-row" style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 16 }}>
                  <button className="bnm-btn-outline" onClick={() => setStep('confirm')} style={{ width: 110, flexShrink: 0 }}>
                    ← Back
                  </button>
                  <button
                    className="bnm-btn-primary"
                    onClick={handlePlaceOrder}
                    disabled={submitting || bankReceiptUploading || (payMethod === 'bank_transfer' && (!bankTransferConfirmed || !bankReceipt))}
                    style={{ flex: 1 }}
                  >
                    {(submitting || bankReceiptUploading) ? (
                      <>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'bnm-spin 1s linear infinite' }}><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" /></svg>
                        {bankReceiptUploading ? 'Uploading Receipt...' : 'Processing...'}
                      </>
                    ) : (
                      <>
                        {payMethod === 'card'
                          ? 'Continue to Payments.lk →'
                          : payMethod === 'koko'
                          ? 'Continue to Koko →'
                          : 'Place Order →'}
                      </>
                    )}
                  </button>
                </div>

                {/* Trust Badges */}
                <div className="bnm-trust-footer">
                  <div className="bnm-trust-item">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>
                    <span>100% Authentic</span>
                  </div>
                  <div className="bnm-trust-item">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    <span>Secure Payment</span>
                  </div>
                  <div className="bnm-trust-item">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg>
                    <span>Easy Returns</span>
                  </div>
                </div>
              </>
            )}

            {/* ── STEP 3: Success ── */}
            {step === 'success' && (
              <div style={{ textAlign: 'center', padding: '10px 0 6px' }}>
                <div style={{ width: 62, height: 62, borderRadius: '50%', background: 'rgba(139,105,20,0.08)', border: '1.5px solid rgba(139,105,20,0.38)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', color: '#8B6914' }}>
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                </div>
                <h3 style={{ fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '26px', color: '#141414', fontWeight: 500, margin: '0 0 6px' }}>Order Confirmed</h3>
                <p style={{ fontSize: '13px', color: '#666666', lineHeight: 1.6, margin: '0 0 16px' }}>
                  {payMethod === 'card' ? 'Payment successful. Your timepiece order has been confirmed.' : 'Your order is placed. We will verify your bank transfer within 24 hours.'}
                </p>
                <div style={{ background: 'linear-gradient(135deg, #1E1912 0%, #2B241A 100%)', border: '1px solid rgba(184,150,78,0.4)', borderRadius: 14, padding: '18px 20px', marginBottom: 16, boxShadow: '0 10px 28px rgba(30,25,18,0.16)' }}>
                  <div style={{ fontSize: '10px', fontWeight: 600, color: '#D6BE88', textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 8 }}>Order Reference Code</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                    <span style={{ fontSize: '20px', fontFamily: 'monospace', color: '#FFFFFF', fontWeight: 700, letterSpacing: '0.06em' }}>{orderRef}</span>
                    <button type="button" onClick={handleCopyRef} style={{ background: copiedRef ? 'rgba(21,128,61,0.22)' : 'rgba(214,190,136,0.16)', border: `1px solid ${copiedRef ? '#15803d' : 'rgba(214,190,136,0.45)'}`, color: copiedRef ? '#86efac' : '#F3E5C2', borderRadius: '999px', padding: '5px 13px', cursor: 'pointer', fontSize: '11px', fontWeight: 500 }}>
                      {copiedRef ? 'Copied' : 'Copy Code'}
                    </button>
                  </div>
                </div>
                <button type="button" className="bnm-btn-primary" onClick={handleDownloadReceipt} style={{ marginBottom: 10 }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                  Download Receipt (PDF)
                </button>
                <button className="bnm-btn-outline" onClick={onClose} style={{ marginTop: 0 }}>Done</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
