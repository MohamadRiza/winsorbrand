'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useUser, useAuth, SignInButton } from '@clerk/nextjs';
import { useCart, CartItem } from '@/app/context/CartContext';
import { useCurrency } from '@/app/context/CurrencyContext';
import toast from 'react-hot-toast';
import GuestCheckoutModal from '@/components/Checkout/GuestCheckoutModal';
import WinsorLoader from '@/components/WinsorLoader';
import { buildClerkAuthHeaders } from '@/lib/clerkClientHeaders';
import { getProductHref } from '@/lib/productUrl';
import { submitKokoCheckoutForm } from '@/lib/kokoClient';
import {
  trackInitiateCheckout,
  trackAddPaymentInfo,
  trackPurchase,
} from '@/lib/metaPixel';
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
} from '@/lib/checkoutLeadClient';

// Helper to reliably extract the color variant image with fallback to main thumbnail
const getItemImage = (item: CartItem): string => {
  if (item.variantImage) return item.variantImage;
  const variant = item.product?.colorVariants?.find(v => v.colorName === item.colorVariant);
  return variant?.image?.url || item.product?.thumbnail?.url || '/winsor_hero_backgroundremoved.webp';
};

export default function CartPage() {
  const { isLoaded: userLoaded, isSignedIn, user } = useUser();
  const { getToken } = useAuth();
  const { cartItems, loading: cartLoading, updateQuantity, removeFromCart, clearCart } = useCart();
  const { convertPrice } = useCurrency();

  // Selection state
  const [selectedItems, setSelectedItems] = useState<{ [key: string]: boolean }>({});

  // Profile state
  const [profile, setProfile] = useState<any>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Modal & success states
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmStep, setConfirmStep] = useState<'details' | 'payment'>('details');
  const [orderSuccess, setOrderSuccess] = useState(false);
  const [orderRef, setOrderRef] = useState('');

  // Gifting Options States
  interface GiftConfig {
    isGift: boolean;
    giftNote: string;
    canvaLink: string;
    giftAttachmentUrl: string;
    giftAttachmentName: string;
  }
  const [giftDetails, setGiftDetails] = useState<{ [key: string]: GiftConfig }>({});
  const [activeGiftKey, setActiveGiftKey] = useState<string | null>(null);
  const [activeGiftInfoKey, setActiveGiftInfoKey] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);

  // Modal Editing States
  const [modalIsGift, setModalIsGift] = useState(false);
  const [modalGiftNote, setModalGiftNote] = useState('');
  const [modalCanvaLink, setModalCanvaLink] = useState('');
  const [modalAttachmentUrl, setModalAttachmentUrl] = useState('');
  const [modalAttachmentName, setModalAttachmentName] = useState('');
  const [modalUploadingFile, setModalUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // ── Coupon / Discount States ────────────────────────────────
  const [couponInput, setCouponInput] = useState('');
  const [couponValidating, setCouponValidating] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<ClientCouponResult | null>(null);

  // Guest checkout modal
  const [showGuestCheckoutModal, setShowGuestCheckoutModal] = useState(false);

  // ── Payment Method States ──────────────────────────────────────────
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'koko' | 'bank_transfer'>('card');
  const [bankReceipt, setBankReceipt] = useState<File | null>(null);
  const [bankReceiptName, setBankReceiptName] = useState('');
  const [bankReceiptUploading, setBankReceiptUploading] = useState(false);
  const [bankTransferConfirmed, setBankTransferConfirmed] = useState(false);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const cartLeadSessionIdRef = useRef<string>('');
  const latestCartLeadRef = useRef<CheckoutLeadPayload | null>(null);

  // Open Gifting Modal
  const openGiftingModal = (key: string) => {
    const existing = giftDetails[key] || {
      isGift: false,
      giftNote: '',
      canvaLink: '',
      giftAttachmentUrl: '',
      giftAttachmentName: ''
    };
    setModalIsGift(existing.isGift);
    setModalGiftNote(existing.giftNote);
    setModalCanvaLink(existing.canvaLink);
    setModalAttachmentUrl(existing.giftAttachmentUrl);
    setModalAttachmentName(existing.giftAttachmentName);
    setActiveGiftKey(key);
  };

  // Save Gifting Details
  const saveGiftingDetails = () => {
    if (!activeGiftKey) return;
    setGiftDetails(prev => ({
      ...prev,
      [activeGiftKey]: {
        isGift: modalIsGift,
        giftNote: modalGiftNote,
        canvaLink: modalCanvaLink,
        giftAttachmentUrl: modalAttachmentUrl,
        giftAttachmentName: modalAttachmentName
      }
    }));
    setActiveGiftKey(null);
    toast.success('Gifting options saved successfully.');
  };

  // Clear Gifting Details
  const clearGiftingDetails = (key: string) => {
    setGiftDetails(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    toast.success('Gifting options removed.');
  };

  // ── Bank Receipt File Selector ───────────────────────────────────────────
  const handleBankReceiptSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf'];
    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error('Invalid file. Please upload a PDF, JPG, PNG, or WEBP.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File too large. Maximum receipt size is 10 MB.');
      return;
    }
    setBankReceipt(file);
    setBankReceiptName(file.name);
  };

  // File Upload Handler (for Gifting Modal) with XHR progress calculation
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must not exceed 5MB.');
      return;
    }

    setModalUploadingFile(true);
    setUploadProgress(0);

    try {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = reader.result as string;

        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/upload', true);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Content-Type', 'application/json');

        // Track upload progress
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percent = Math.round((event.loaded / event.total) * 100);
            setUploadProgress(percent);
          }
        };

        xhr.onload = () => {
          setModalUploadingFile(false);
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const data = JSON.parse(xhr.responseText);
              if (data.success && data.data) {
                setModalAttachmentUrl(data.data.url);
                setModalAttachmentName(file.name);
                toast.success('Wishing card uploaded successfully.');
              } else {
                toast.error(data.error || 'Failed to upload document.');
              }
            } catch (err) {
              toast.error('Failed to parse upload response.');
            }
          } else {
            toast.error(`Upload failed with status ${xhr.status}`);
          }
        };

        xhr.onerror = () => {
          setModalUploadingFile(false);
          toast.error('Upload failed due to connection error.');
        };

        xhr.send(JSON.stringify({ file: base64, type: 'document', name: file.name }));
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.message || 'Failed to upload wishing card.');
      setModalUploadingFile(false);
    }
  };

  // Handle window resizing to detect mobile viewports
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Fetch customer profile details if signed in
  useEffect(() => {
    if (!isSignedIn) {
      setProfile(null);
      return;
    }

    async function loadProfile() {
      if (!user) return;
      setProfileLoading(true);
      try {
        const userEmail = user?.primaryEmailAddress?.emailAddress || '';
        const params = new URLSearchParams();
        if (user?.id) params.set('clerkId', user.id);
        if (userEmail) params.set('email', userEmail);
        const res = await fetch(`/api/customer/profile?${params.toString()}`);
        const data = await res.json();
        if (data.success && data.data) {
          setProfile(data.data);
        }
      } catch (err) {
        console.error('Failed to load profile details:', err);
      } finally {
        setProfileLoading(false);
      }
    }

    loadProfile();

    const handleWindowFocus = () => {
      loadProfile();
    };
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('storage', handleWindowFocus);
    return () => {
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('storage', handleWindowFocus);
    };
  }, [isSignedIn, user]);

  // Sync selection state when cart items change
  useEffect(() => {
    const nextSelected = { ...selectedItems };
    let changed = false;

    cartItems.forEach(item => {
      const key = `${item.productId}-${item.colorVariant || ''}`;
      if (nextSelected[key] === undefined) {
        nextSelected[key] = true; // Select by default when added
        changed = true;
      }
    });

    // Clean up keys for items no longer in cart
    Object.keys(nextSelected).forEach(key => {
      const exists = cartItems.some(item => `${item.productId}-${item.colorVariant || ''}` === key);
      if (!exists) {
        delete nextSelected[key];
        changed = true;
      }
    });

    if (changed) {
      setSelectedItems(nextSelected);
    }
  }, [cartItems]);

  // Check if profile is complete
  const isProfileComplete = !!(
    profile &&
    profile.mobile &&
    profile.mobileCode &&
    profile.address &&
    profile.city &&
    profile.postalCode &&
    profile.country
  );

  // Toggle selection
  const toggleItem = (productId: string, colorVariant?: string) => {
    const key = `${productId}-${colorVariant || ''}`;
    setSelectedItems(prev => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  // Select all / Deselect all
  const allSelected = cartItems.length > 0 && cartItems.every(item => {
    const key = `${item.productId}-${item.colorVariant || ''}`;
    return selectedItems[key];
  });

  const toggleSelectAll = () => {
    const nextVal = !allSelected;
    const nextSelected: { [key: string]: boolean } = {};
    cartItems.forEach(item => {
      const key = `${item.productId}-${item.colorVariant || ''}`;
      nextSelected[key] = nextVal;
    });
    setSelectedItems(nextSelected);
  };

  // Calculations for selected items
  const selectedItemsList = cartItems.filter(item => {
    const key = `${item.productId}-${item.colorVariant || ''}`;
    return selectedItems[key];
  });

  const selectedSubtotal = selectedItemsList.reduce((acc, item) => {
    const price = item.product?.price || 0;
    return acc + price * item.quantity;
  }, 0);

  const { discountAmount: selectedDiscountAmount, finalTotal: selectedFinalTotal } = computeCouponTotals(
    selectedSubtotal,
    appliedCoupon?.discountPercent
  );

  const selectedCount = selectedItemsList.reduce((acc, item) => acc + item.quantity, 0);

  const hasGiftItem = selectedItemsList.some(item =>
    item.product?.giftCategories && item.product.giftCategories.length > 0
  );

  // ── Non-blocking Checkout Lead Capture for Signed-In Cart Checkout ──
  latestCartLeadRef.current =
    isSignedIn && selectedItemsList.length > 0
      ? {
          sessionId: cartLeadSessionIdRef.current,
          source: 'cart_member',
          stage: confirmStep === 'payment' ? 'payment' : 'review',
          customer: {
            name:
              user?.fullName ||
              [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
              profile?.name ||
              '',
            email: user?.emailAddresses?.[0]?.emailAddress || profile?.email || '',
            mobileCode: profile?.mobileCode || '',
            mobile: profile?.mobile || '',
            address: profile?.address || '',
            city: profile?.city || '',
            postalCode: profile?.postalCode || '',
            country: profile?.country || '',
          },
          items: selectedItemsList.map(item => ({
            productId: item.productId,
            productTitle: item.product?.title || 'Timepiece',
            productModelNo: item.product?.modelNo || '',
            productThumbnail: getItemImage(item),
            colorVariant: item.colorVariant || '',
            quantity: item.quantity,
            price: item.product?.price || 0,
          })),
          subtotal: selectedSubtotal,
          couponCode: appliedCoupon?.code || null,
          discountAmount: selectedDiscountAmount,
          finalTotal: selectedFinalTotal,
          paymentMethod: confirmStep === 'payment' ? paymentMethod : null,
          orderRef: orderRef || null,
          clerkId: user?.id || profile?.clerkId || null,
        }
      : null;

  useEffect(() => {
    if (!showConfirmModal || !isSignedIn || !cartLeadSessionIdRef.current) return;
    const timer = setTimeout(() => {
      if (latestCartLeadRef.current) {
        sendCheckoutLead(latestCartLeadRef.current);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [showConfirmModal, confirmStep, paymentMethod, appliedCoupon?.code, isSignedIn, profile?.mobile, profile?.address]);

  // ── Apply Coupon Code (Available for both Guests & Signed-In Customers) ─────
  const handleApplyCoupon = async () => {
    const code = normalizeCouponInput(couponInput.trim());
    if (!code) {
      setCouponError('Please enter a coupon code');
      toast.error('Please enter a coupon code');
      return;
    }

    setCouponValidating(true);
    setCouponError(null);
    const result = await validateCouponCodeRequest(code, isSignedIn && user?.id ? user.id : null);
    setCouponValidating(false);

    if (result.ok) {
      setAppliedCoupon(result.data);
      setCouponError(null);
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
    toast.success('Coupon removed');
  };

  // Handle Checkout Click
  const handleCheckoutClick = () => {
    if (selectedItemsList.length === 0) {
      toast.error('Please select at least one timepiece to checkout.');
      return;
    }

    trackInitiateCheckout({
      items: selectedItemsList.map(item => ({
        id: item.productId,
        name: item.product?.title,
        price: item.product?.price || 0,
        quantity: item.quantity,
        variant: item.colorVariant,
        modelNo: item.product?.modelNo,
      })),
      value: selectedFinalTotal,
      checkoutFlow: 'cart',
      userType: isSignedIn ? 'signed_in' : 'guest',
      couponCode: appliedCoupon?.code || null,
    });

    if (!isSignedIn) {
      // Open guest checkout modal instead of blocking
      setShowGuestCheckoutModal(true);
      return;
    }

    // Reset payment state and set initial step each time modal opens
    cartLeadSessionIdRef.current = createCheckoutLeadSessionId('cm');
    setPaymentMethod('card');
    setBankReceipt(null);
    setBankReceiptName('');
    setBankTransferConfirmed(false);
    setConfirmStep('details');
    setShowConfirmModal(true);
  };

  // Place Order — handles both Card (Payments.lk) and Bank Transfer flows
  const handlePlaceOrder = async () => {
    // ── Pre-flight validation for bank transfer ─────────────────────────────
    if (paymentMethod === 'bank_transfer') {
      if (!bankTransferConfirmed) {
        toast.error('Please confirm you have made the bank transfer.');
        return;
      }
      if (!bankReceipt) {
        toast.error('Please upload your bank transfer receipt before placing the order.');
        return;
      }
    }

    const pixelItems = selectedItemsList.map(item => ({
      id: item.productId,
      name: item.product?.title,
      price: item.product?.price || 0,
      quantity: item.quantity,
      variant: item.colorVariant,
      modelNo: item.product?.modelNo,
    }));
    trackAddPaymentInfo({
      items: pixelItems,
      value: selectedFinalTotal,
      paymentMethod: paymentMethod === 'card' ? 'payments_lk' : paymentMethod,
      checkoutFlow: 'cart',
      couponCode: appliedCoupon?.code || null,
    });

    setPaymentProcessing(true);
    let isRedirecting = false;
    try {
      const orderItems = selectedItemsList.map(item => {
        const key = `${item.productId}-${item.colorVariant || ''}`;
        const gift = giftDetails[key];
        return {
          productId: item.productId,
          productTitle: item.product?.title || 'Unknown Timepiece',
          productModelNo: item.product?.modelNo || 'N/A',
          productThumbnail: getItemImage(item),
          colorVariant: item.colorVariant,
          quantity: item.quantity,
          price: item.product?.price || 0,
          isGift: !!gift?.isGift,
          giftNote: gift?.giftNote || '',
          canvaLink: gift?.canvaLink || '',
          giftAttachmentUrl: gift?.giftAttachmentUrl || '',
          giftAttachmentName: gift?.giftAttachmentName || '',
        };
      });

      const orderHasGifts = orderItems.some(i => i.isGift);
      const authHeaders = await buildClerkAuthHeaders(getToken);

      // ── Step 2a: Card / QR payment via Payments.lk ────────────────────────
      if (paymentMethod === 'card') {
        const checkoutRes = await fetch('/api/payment/payments-lk/checkout', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: user?.id,
            isGuest: false,
            checkoutSource: 'cart',
            returnPath: '/cart',
            items: orderItems,
            shippingAddress: {
              address: profile.address,
              city: profile.city,
              postalCode: profile.postalCode,
              country: profile.country,
              mobile: profile.mobile,
              mobileCode: profile.mobileCode,
            },
            isGift: orderHasGifts,
            couponCode: appliedCoupon?.code || null,
            validationToken: appliedCoupon?.validationToken || null,
            customerName:
              user?.fullName ||
              [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
              profile?.name ||
              'Valued Patron',
            customerEmail: user?.emailAddresses?.[0]?.emailAddress || profile?.email || '',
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
        if (latestCartLeadRef.current) {
          sendCheckoutLead(
            {
              ...latestCartLeadRef.current,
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

        // ── Step 2b: Koko Buy Now Pay Later (3 Instalments) ──────────────────
      } else if (paymentMethod === 'koko') {
        const kokoRes = await fetch('/api/payment/koko/checkout', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: user?.id,
            isGuest: false,
            checkoutSource: 'cart',
            returnPath: '/cart',
            items: orderItems,
            shippingAddress: {
              address: profile.address,
              city: profile.city,
              postalCode: profile.postalCode,
              country: profile.country,
              mobile: profile.mobile,
              mobileCode: profile.mobileCode,
            },
            isGift: orderHasGifts,
            couponCode: appliedCoupon?.code || null,
            validationToken: appliedCoupon?.validationToken || null,
            customerName:
              user?.fullName ||
              [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
              profile?.name ||
              'Valued Patron',
            customerEmail: user?.emailAddresses?.[0]?.emailAddress || profile?.email || '',
            customerMobile: `${profile?.mobileCode || ''} ${profile?.mobile || ''}`.trim(),
          }),
        });

        const kokoData = await kokoRes.json();
        if (!kokoRes.ok || !kokoData.success || !kokoData.data?.actionUrl || !kokoData.data?.fields) {
          throw new Error(kokoData.error || 'Failed to initiate Koko checkout.');
        }

        const nextOrderRef = kokoData.data.orderRef || '';
        setOrderRef(nextOrderRef);
        if (latestCartLeadRef.current) {
          sendCheckoutLead(
            {
              ...latestCartLeadRef.current,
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

        // ── Step 2c: Bank transfer receipt upload ────────────────────────────
      } else {
        const ref = `WNS-2026-${Math.floor(100000 + Math.random() * 900000)}`;
        setOrderRef(ref);

        const res = await fetch('/api/customer/orders', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: user?.id,
            orderRef: ref,
            checkoutSource: 'cart',
            items: orderItems,
            shippingAddress: {
              address: profile.address,
              city: profile.city,
              postalCode: profile.postalCode,
              country: profile.country,
              mobile: profile.mobile,
              mobileCode: profile.mobileCode,
            },
            subtotal: selectedSubtotal,
            isGift: orderHasGifts,
            couponCode: appliedCoupon?.code || null,
            validationToken: appliedCoupon?.validationToken || null,
            customerName: user?.fullName || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || profile?.name || 'Valued Patron',
            customerEmail: user?.emailAddresses?.[0]?.emailAddress || profile?.email || '',
            customerMobile: `${profile?.mobileCode || ''} ${profile?.mobile || ''}`.trim(),
            paymentMethod: 'bank_transfer',
            paymentStatus: 'pending',
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to record timepiece purchase');
        }

        setBankReceiptUploading(true);

        const reader = new FileReader();
        const fileBase64 = await new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error('Failed to read receipt file.'));
          reader.readAsDataURL(bankReceipt!);
        });

        const receiptRes = await fetch('/api/payment/bank-receipt', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            clerkId: user?.id,
            orderRef: ref,
            fileBase64,
            fileName: bankReceipt!.name,
            mimeType: bankReceipt!.type,
            isGuest: false,
          }),
        });

        setBankReceiptUploading(false);
        const receiptData = await receiptRes.json();
        if (!receiptData.success) {
          throw new Error(receiptData.error || 'Failed to upload payment receipt.');
        }

        trackPurchase({
          orderRef: ref,
          items: pixelItems,
          value: selectedFinalTotal,
          paymentMethod: 'bank_transfer',
          checkoutFlow: 'cart',
          couponCode: appliedCoupon?.code || null,
        });

        if (latestCartLeadRef.current) {
          sendCheckoutLead({
            ...latestCartLeadRef.current,
            stage: 'order_placed',
            paymentMethod: 'bank_transfer',
            orderRef: ref,
          });
        }
        await clearCart();
        setAppliedCoupon(null);
        setCouponInput('');
        setOrderSuccess(true);
        setShowConfirmModal(false);
        toast.success('Order placed! We will verify your bank transfer within 24 hours.');
      }
    } catch (err: any) {
      console.error('[handlePlaceOrder]', err);
      setBankReceiptUploading(false);
      toast.error(err?.message || 'Order placement failed. Please try again.');
    } finally {
      if (!isRedirecting) setPaymentProcessing(false);
    }
  };

  if (cartLoading || !userLoaded) {
    return (
      <>
        <h1 className="sr-only">Shopping Bag</h1>
        <WinsorLoader fullScreen size="lg" label="Loading Shopping Bag…" />
      </>
    );
  }

  return (
    <>
      <style>{`

        .cart-container {
          background-color: #FFFFFF;
          min-height: 100vh;
          padding: 142px 4% 96px;
          font-family: 'Jost', sans-serif;
          color: #141414;
        }

        .cart-wrapper {
          max-width: 1260px;
          margin: 0 auto;
        }

        /* HEADER BLOCK */
        .cart-header-section {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 16px;
          padding-bottom: 24px;
          margin-bottom: 36px;
          border-bottom: 1px solid rgba(20, 20, 20, 0.08);
        }

        .cart-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-family: 'Jost', sans-serif;
          font-size: 10.5px;
          font-weight: 600;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: #8B6914;
          margin-bottom: 8px;
        }

        .cart-eyebrow::before {
          content: '';
          width: 24px;
          height: 1px;
          background: #8B6914;
          display: inline-block;
        }
        
        .cart-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: clamp(34px, 4.2vw, 46px);
          font-weight: 400;
          letter-spacing: 0.03em;
          color: #141414;
          margin: 0 0 6px;
          line-height: 1.1;
        }

        .cart-subtitle {
          font-family: 'Jost', sans-serif;
          font-size: 13.5px;
          color: rgba(20, 20, 20, 0.58);
          letter-spacing: 0.02em;
          margin: 0;
        }

        .cart-continue-link {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: #8B6914;
          text-decoration: none;
          padding: 8px 14px;
          border: 1px solid rgba(139, 105, 20, 0.28);
          border-radius: 6px;
          background: #FFFFFF;
          transition: all 0.25s ease;
        }

        .cart-continue-link:hover {
          background: rgba(139, 105, 20, 0.06);
          border-color: #8B6914;
          transform: translateX(2px);
        }

        /* LAYOUT GRID */
        .cart-grid {
          display: grid;
          grid-template-columns: 1fr 400px;
          gap: 32px;
          align-items: flex-start;
        }

        /* LEFT BLOCK - ITEMS CONTAINER */
        .cart-items-panel {
          background: #FFFFFF;
          border-radius: 14px;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-top: 2.5px solid #8B6914;
          box-shadow: 0 10px 32px rgba(20, 16, 10, 0.035);
          overflow: visible;
        }

        /* SELECT ALL CONTROL ROW */
        .select-all-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          padding: 16px 28px;
          background-color: #FCFBF9;
          border-top-left-radius: 11px;
          border-top-right-radius: 11px;
          border-bottom: 1px solid rgba(20, 20, 20, 0.06);
          font-size: 12.5px;
          color: rgba(20, 20, 20, 0.7);
          font-weight: 500;
          letter-spacing: 0.02em;
        }

        /* PREMIUM CHECKBOX SYSTEM */
        .custom-checkbox {
          width: 20px;
          height: 20px;
          border: 1.5px solid rgba(139, 105, 20, 0.35);
          border-radius: 5px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          background: #FFFFFF;
          transition: all 0.22s ease;
          flex-shrink: 0;
        }

        .custom-checkbox:hover {
          border-color: #8B6914;
          background: rgba(139, 105, 20, 0.05);
        }

        .custom-checkbox.checked {
          background-color: #8B6914;
          border-color: #8B6914;
        }

        /* ITEM CARD ROW */
        .cart-item-card {
          display: grid;
          grid-template-columns: auto auto 1fr auto;
          align-items: center;
          gap: 24px;
          padding: 28px;
          border-bottom: 1px solid rgba(20, 20, 20, 0.06);
          background-color: #FFFFFF;
          transition: background-color 0.25s ease;
        }

        .cart-item-card:last-child {
          border-bottom: none;
          border-bottom-left-radius: 14px;
          border-bottom-right-radius: 14px;
        }

        .cart-item-card:hover {
          background-color: #FDFCF9;
        }

        .cart-item-img-container {
          width: 120px;
          height: 120px;
          position: relative;
          border-radius: 10px;
          border: 1px solid rgba(139, 105, 20, 0.14);
          overflow: hidden;
          background-color: #FAF8F4;
          flex-shrink: 0;
          transition: all 0.3s ease;
        }

        .cart-item-img-container:hover {
          transform: scale(1.03);
          border-color: rgba(139, 105, 20, 0.35);
          box-shadow: 0 8px 20px rgba(139, 105, 20, 0.1);
        }

        .cart-item-info {
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 0;
        }

        .item-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: 22px;
          font-weight: 500;
          color: #141414;
          margin: 0;
          line-height: 1.25;
          transition: color 0.2s;
          overflow-wrap: anywhere;
        }
        
        .item-title:hover {
          color: #8B6914;
        }

        .item-meta-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
          font-size: 11.5px;
          color: rgba(20, 20, 20, 0.58);
          margin-top: 2px;
        }

        .meta-divider {
          width: 1px;
          height: 12px;
          background-color: rgba(20, 20, 20, 0.14);
        }

        .item-variant-tag {
          font-size: 11.5px;
          color: #8B6914;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .item-stock-status {
          font-size: 11.5px;
          color: #15803d;
          font-weight: 600;
        }

        .item-stock-status.sold-out {
          color: #b91c1c;
        }

        /* ACTIONS PANEL (Qty + Remove) */
        .item-actions-panel {
          display: flex;
          align-items: center;
          gap: 20px;
          margin-top: 14px;
        }

        .qty-controller {
          display: flex;
          align-items: center;
          border: 1px solid rgba(20, 20, 20, 0.14);
          border-radius: 6px;
          overflow: hidden;
          background: #FFFFFF;
        }

        .qty-btn {
          width: 32px;
          height: 32px;
          border: none;
          background: none;
          cursor: pointer;
          font-size: 14px;
          color: #141414;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background 0.15s, color 0.15s;
          font-weight: 600;
        }

        .qty-btn:hover:not(:disabled) {
          background: rgba(139, 105, 20, 0.08);
          color: #8B6914;
        }

        .qty-btn:disabled {
          color: rgba(20, 20, 20, 0.2);
          cursor: not-allowed;
        }

        .qty-val {
          width: 36px;
          text-align: center;
          font-size: 13px;
          font-weight: 600;
          color: #141414;
          font-variant-numeric: tabular-nums;
        }

        .text-action-btn {
          background: none;
          border: none;
          color: rgba(20, 20, 20, 0.45);
          cursor: pointer;
          font-size: 11.5px;
          font-weight: 600;
          transition: all 0.2s;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 0;
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }

        .text-action-btn:hover {
          color: #8B6914;
        }
        
        .text-action-btn.delete:hover {
          color: #b91c1c;
        }

        /* PRICING ALIGNMENT */
        .item-price-column {
          text-align: right;
          min-width: 140px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .item-price-total {
          font-size: 18.5px;
          font-weight: 600;
          color: #8B6914;
          letter-spacing: 0.01em;
          font-variant-numeric: tabular-nums;
        }

        .item-price-unit {
          font-size: 11.5px;
          color: rgba(20, 20, 20, 0.45);
          font-variant-numeric: tabular-nums;
        }

        /* RIGHT BLOCK - SUMMARY SIDEBAR */
        .cart-summary-panel {
          background: #FFFFFF;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-top: 2.5px solid #8B6914;
          border-radius: 14px;
          padding: 32px 28px;
          position: sticky;
          top: 120px;
          box-shadow: 0 12px 36px rgba(20, 16, 10, 0.04);
        }

        .summary-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: 25px;
          font-weight: 500;
          letter-spacing: 0.02em;
          margin: 0 0 22px;
          color: #141414;
          border-bottom: 1px solid rgba(20, 20, 20, 0.08);
          padding-bottom: 14px;
        }

        .summary-row {
          display: flex;
          justify-content: space-between;
          font-size: 13.5px;
          color: rgba(20, 20, 20, 0.68);
          margin-bottom: 14px;
          font-variant-numeric: tabular-nums;
        }

        .summary-row.total-row {
          border-top: 1px solid rgba(20, 20, 20, 0.08);
          padding-top: 18px;
          margin-top: 18px;
          font-size: 19px;
          font-weight: 600;
          color: #141414;
          margin-bottom: 24px;
        }

        .shipping-detail-txt {
          color: #15803d;
          font-weight: 600;
        }

        .checkout-action-btn {
          width: 100%;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          color: #FFFFFF;
          border: 1px solid #8B6914;
          border-radius: 6px;
          padding: 15px 20px;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          cursor: pointer;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          text-align: center;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          box-shadow: 0 6px 20px rgba(139, 105, 20, 0.22);
        }

        .checkout-action-btn:hover:not(:disabled) {
          background: linear-gradient(135deg, #7A5C10 0%, #684E0D 100%);
          border-color: #684E0D;
          box-shadow: 0 8px 24px rgba(139, 105, 20, 0.34);
          transform: translateY(-1px);
        }

        .checkout-action-btn:disabled {
          background: rgba(139, 105, 20, 0.14);
          border-color: transparent;
          color: rgba(20, 20, 20, 0.35);
          cursor: not-allowed;
          box-shadow: none;
        }

        /* GUARD BANNER BLOCKS INSIDE SIDEBAR */
        .guard-banner {
          border-radius: 10px;
          padding: 16px;
          margin-bottom: 20px;
          font-size: 12px;
          line-height: 1.5;
          border: 1px solid transparent;
        }

        .banner-warning {
          background-color: #FCFBF8;
          border-color: rgba(139, 105, 20, 0.22);
          color: #8b6914;
        }

        .banner-title {
          font-weight: 700;
          margin: 0 0 8px;
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.06em;
        }

        .banner-text {
          margin: 0 0 14px;
          color: rgba(20, 20, 20, 0.72);
        }

        /* SECURITY BADGES */
        .security-badges {
          margin-top: 24px;
          border-top: 1px solid rgba(20, 20, 20, 0.08);
          padding-top: 20px;
          text-align: center;
        }

        .security-badge-title {
          font-size: 10.5px;
          font-weight: 600;
          color: rgba(20, 20, 20, 0.45);
          text-transform: uppercase;
          letter-spacing: 0.12em;
          margin-bottom: 14px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }

        .payment-logo-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
        }
        
        .payment-logo {
          border-radius: 4px;
          border: 1px solid rgba(139,105,20,0.15);
          box-shadow: 0 2px 6px rgba(0,0,0,0.03);
          transition: all 0.2s;
        }
        .payment-logo:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 10px rgba(139,105,20,0.15);
          border-color: #8b6914;
        }

        /* LUXURY CHECKOUT MODAL (BNM SYSTEM) */
        @keyframes bnm-fade-in { from{opacity:0;transform:scale(0.97) translateY(8px)}to{opacity:1;transform:scale(1) translateY(0)} }
        @keyframes bnm-spin { to{transform:rotate(360deg)} }

        .bnm-overlay {
          position: fixed; inset: 0; z-index: 10000;
          background: rgba(10, 6, 2, 0.65);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          display: flex; align-items: center; justify-content: center;
          padding: 16px;
        }

        .bnm-dialog {
          background: #FFFFFF;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-top: 2.5px solid #8B6914;
          border-radius: 14px;
          width: 100%; max-width: 490px;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 24px 64px rgba(20, 16, 10, 0.16);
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
          display: flex; align-items: flex-start; justify-content: space-between;
          position: sticky; top: 0; background: #FFFFFF; z-index: 5;
          border-bottom: 1px solid rgba(20, 20, 20, 0.06);
          margin-bottom: 18px;
        }

        .bnm-title {
          font-family: 'Cormorant Garamond', Georgia, serif;
          font-size: 24px; font-weight: 500;
          color: #141414; margin: 0; letter-spacing: 0.01em; line-height: 1.2;
        }
        .bnm-subtitle {
          font-family: 'Jost', sans-serif;
          font-size: 12.5px; color: #666666; margin: 4px 0 0; font-weight: 400;
        }

        .bnm-close {
          width: 32px; height: 32px; border-radius: 50%;
          border: 1px solid rgba(20, 20, 20, 0.12);
          background: #FCFBF9; color: #141414; cursor: pointer;
          display: flex; align-items: center; justify-content: center;
          font-size: 16px; flex-shrink: 0; transition: all 0.2s ease;
        }
        .bnm-close:hover { background: #8B6914; color: #FFFFFF; border-color: #8B6914; }

        .bnm-stepper-container { padding: 0 26px 16px; }
        .bnm-stepper-track { display: flex; align-items: center; justify-content: space-between; position: relative; }
        .bnm-stepper-line { flex: 1; height: 1.5px; background: rgba(20, 20, 20, 0.1); margin: 0 8px; transition: background 0.3s ease; }
        .bnm-stepper-line.active { background: #8B6914; height: 1.5px; }

        .bnm-step-dot { width: 8px; height: 8px; border-radius: 50%; background: rgba(20, 20, 20, 0.16); }
        .bnm-step-dot.completed {
          width: 22px; height: 22px; border-radius: 50%;
          background: #8B6914; display: flex; align-items: center; justify-content: center; color: #fff;
        }
        .bnm-step-badge {
          width: 28px; height: 28px; border-radius: 50%;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          display: flex; align-items: center; justify-content: center;
          color: #FFFFFF; box-shadow: 0 2px 10px rgba(139, 105, 20, 0.25);
        }

        .bnm-body { padding: 0 26px 24px; }
        .bnm-card {
          background: #FCFBF8; border: 1px solid rgba(139, 105, 20, 0.14);
          border-radius: 10px; padding: 16px 18px; margin-bottom: 14px;
          position: relative;
        }

        .bnm-section-label {
          font-size: 10.5px; font-weight: 600; color: #8B6914;
          text-transform: uppercase; letter-spacing: 0.12em; margin-bottom: 10px;
        }

        .bnm-pay-option {
          border: 1px solid rgba(20, 20, 20, 0.12); border-radius: 10px;
          padding: 16px 18px; cursor: pointer; transition: all 0.2s ease;
          background: #FFFFFF; display: flex; align-items: flex-start;
          gap: 14px; width: 100%; box-sizing: border-box; margin-bottom: 12px;
          text-align: left; position: relative; overflow: hidden;
        }
        .bnm-pay-option.active {
          border-color: #8B6914; border-width: 1.5px;
          background: #FDFCF9;
          box-shadow: 0 4px 16px rgba(139, 105, 20, 0.08);
        }
        .bnm-pay-option:hover { border-color: rgba(139, 105, 20, 0.45); }

        .bnm-corner-ribbon {
          position: absolute; top: 0; right: 0; width: 26px; height: 26px;
          background: #8B6914;
          border-bottom-left-radius: 8px; display: flex; align-items: center;
          justify-content: center; color: #FFFFFF;
        }

        .bnm-radio {
          width: 18px; height: 18px; border-radius: 50%;
          border: 1.5px solid rgba(139, 105, 20, 0.45); flex-shrink: 0;
          display: flex; align-items: center; justify-content: center;
          transition: all 0.2s ease; margin-top: 1px;
        }
        .bnm-radio.active { border-color: #8B6914; background: #8B6914; }
        .bnm-radio.active::after { content: ''; width: 6px; height: 6px; background: #FFFFFF; border-radius: 50%; }

        .bnm-bank-details {
          background: #FCFBF8; border: 1px solid rgba(139, 105, 20, 0.16);
          border-radius: 10px; padding: 14px 16px; margin-top: 12px;
        }

        .bnm-bank-row {
          display: flex; justify-content: space-between; font-size: 12px;
          line-height: 1.6; color: #141414;
        }
        .bnm-bank-row + .bnm-bank-row {
          border-top: 1px solid rgba(20, 20, 20, 0.06);
          margin-top: 6px; padding-top: 6px;
        }

        .bnm-info-box {
          background: rgba(139, 105, 20, 0.05); border: 1px solid rgba(139, 105, 20, 0.18);
          border-radius: 8px; padding: 12px 14px; margin-top: 12px;
          display: flex; gap: 10px; align-items: flex-start;
        }

        .bnm-receipt-upload {
          border: 1.5px dashed rgba(139, 105, 20, 0.35);
          border-radius: 8px; padding: 14px; text-align: center;
          cursor: pointer; transition: all 0.2s ease; position: relative;
          overflow: hidden; margin-top: 12px; background: #FFFFFF;
        }
        .bnm-receipt-upload:hover { border-color: #8B6914; background: #FCFBF8; }
        .bnm-receipt-upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; }

        .bnm-btn-primary {
          width: 100%; height: 46px; box-sizing: border-box;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          color: #FFFFFF; border: 1px solid #8B6914; border-radius: 6px;
          cursor: pointer; font-family: 'Jost', sans-serif; font-size: 11.5px;
          font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase;
          transition: all 0.2s ease; display: flex; align-items: center;
          justify-content: center; gap: 8px; box-shadow: 0 4px 16px rgba(139, 105, 20, 0.22);
          margin-top: 0;
        }
        .bnm-btn-primary:hover:not(:disabled) {
          background: linear-gradient(135deg, #7A5C10 0%, #684E0D 100%); border-color: #684E0D;
          box-shadow: 0 6px 20px rgba(139, 105, 20, 0.32); transform: translateY(-1px);
        }
        .bnm-btn-primary:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }

        .bnm-btn-outline {
          width: 100%; height: 46px; box-sizing: border-box; background: #FFFFFF;
          border: 1px solid rgba(20, 20, 20, 0.18); color: #141414;
          border-radius: 6px; cursor: pointer; font-family: 'Jost', sans-serif;
          font-size: 11.5px; font-weight: 500; letter-spacing: 0.08em;
          text-transform: uppercase; margin-top: 10px; transition: all 0.2s ease;
          display: flex; align-items: center; justify-content: center; gap: 8px;
        }
        .bnm-btn-outline:hover { border-color: #8B6914; background: #FCFBF9; color: #8B6914; }

        .bnm-checkbox-row {
          display: flex; align-items: flex-start; gap: 10px; padding: 8px 0 2px;
          cursor: pointer; margin-top: 8px;
        }
        .bnm-checkbox {
          width: 18px; height: 18px; border: 1.5px solid rgba(139, 105, 20, 0.4);
          border-radius: 4px; flex-shrink: 0; display: flex; align-items: center;
          justify-content: center; transition: all 0.2s ease; margin-top: 1px;
        }
        .bnm-checkbox.checked { background: #8B6914; border-color: #8B6914; }

        .bnm-trust-footer {
          display: flex; align-items: center; justify-content: space-around;
          margin-top: 20px; padding-top: 16px; border-top: 1px solid rgba(20, 20, 20, 0.08);
        }
        .bnm-trust-item {
          display: flex; align-items: center; gap: 6px; font-size: 11.5px;
          font-weight: 500; color: #666666;
        }

        /* MODALS */
        .modal-overlay {
          position: fixed;
          inset: 0;
          z-index: 10000;
          background-color: rgba(10, 8, 6, 0.5);
          backdrop-filter: blur(6px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px;
        }

        .modal-box {
          background-color: #ffffff;
          border-radius: 16px;
          width: 100%;
          max-width: 520px;
          padding: 28px 24px;
          box-shadow: 0 24px 60px rgba(26, 18, 9, 0.18);
          position: relative;
          border: 1px solid rgba(139, 105, 20, 0.18);
          animation: modal-enter 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
          max-height: min(88vh, 640px);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        
        @keyframes modal-enter {
          from { transform: scale(0.95); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }

        .modal-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: 28px;
          font-weight: 500;
          letter-spacing: 0.02em;
          color: #1a1209;
          margin: 0 0 10px;
          text-align: center;
          text-transform: uppercase;
        }

        .modal-subtitle {
          font-size: 13.5px;
          color: rgba(26, 18, 9, 0.5);
          text-align: center;
          margin: 0 0 28px;
          line-height: 1.5;
        }

        .modal-block {
          border: 1px solid rgba(139, 105, 20, 0.12);
          background-color: rgba(26, 18, 9, 0.01);
          border-radius: 8px;
          padding: 16px 20px;
          margin-bottom: 20px;
          font-size: 13px;
          line-height: 1.55;
        }

        .modal-block-header {
          font-size: 10.5px;
          font-weight: 700;
          color: #8b6914;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          margin-bottom: 8px;
          border-bottom: 1px dashed rgba(139, 105, 20, 0.15);
          padding-bottom: 4px;
        }

        .modal-actions {
          display: flex;
          gap: 14px;
          margin-top: 32px;
        }

        .modal-btn {
          flex: 1;
          padding: 14px;
          font-family: 'Jost', sans-serif;
          font-size: 12px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          border-radius: 30px;
          cursor: pointer;
          transition: all 0.25s ease;
          text-align: center;
        }

        .modal-btn.cancel {
          border: 1.5px solid rgba(26, 18, 9, 0.15);
          background: #ffffff;
          color: #1a1209;
        }

        .modal-btn.cancel:hover {
          background-color: rgba(26, 18, 9, 0.04);
          border-color: #1a1209;
        }

        .modal-btn.confirm {
          border: none;
          background: linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%);
          color: #ffffff;
          box-shadow: 0 4px 14px rgba(139,105,20,0.22);
        }

        .modal-btn.confirm:hover {
          background: linear-gradient(135deg, #7A5C10 0%, #684E0D 100%);
          box-shadow: 0 6px 18px rgba(139,105,20,0.32);
        }

        /* SUCCESS STATE SCREEN */
        .success-screen {
          max-width: 620px;
          margin: 40px auto 0;
          text-align: center;
          background: #FFFFFF;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-top: 2.5px solid #8B6914;
          border-radius: 14px;
          padding: 56px 40px;
          box-shadow: 0 14px 40px rgba(20, 16, 10, 0.04);
        }

        .success-tick {
          width: 64px;
          height: 64px;
          border-radius: 50%;
          background: rgba(21, 128, 61, 0.08);
          color: #15803d;
          display: flex;
          align-items: center;
          justify-content: center;
          margin: 0 auto 24px;
          border: 1px solid rgba(21, 128, 61, 0.2);
        }

        .ref-box {
          background: #FCFBF8;
          border: 1px solid rgba(139, 105, 20, 0.2);
          padding: 16px 24px;
          border-radius: 10px;
          margin-bottom: 32px;
          display: inline-block;
        }

        /* EMPTY STATE VIEW */
        .empty-cart-view {
          text-align: center;
          padding: 64px 40px 48px;
          background: #FFFFFF;
          border-radius: 14px;
          border: 1px solid rgba(20, 20, 20, 0.08);
          border-top: 2.5px solid #8B6914;
          box-shadow: 0 14px 42px rgba(20, 16, 10, 0.04);
          max-width: 660px;
          margin: 24px auto 0;
        }

        .empty-cart-medallion {
          width: 78px;
          height: 78px;
          border-radius: 50%;
          background: rgba(139, 105, 20, 0.06);
          border: 1px solid rgba(139, 105, 20, 0.2);
          color: #8B6914;
          margin: 0 auto 22px;
          display: flex;
          justify-content: center;
          align-items: center;
        }

        .empty-cart-eyebrow {
          font-size: 10px;
          font-weight: 600;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: #8B6914;
          margin: 0 0 10px;
        }
        
        .empty-cart-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: clamp(26px, 3vw, 32px);
          color: #141414;
          margin: 0 0 10px;
          font-weight: 500;
          line-height: 1.2;
        }

        .empty-collections-bar {
          margin-top: 36px;
          padding-top: 24px;
          border-top: 1px solid rgba(20, 20, 20, 0.06);
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: center;
          gap: 10px;
        }

        .empty-collection-pill {
          font-size: 11px;
          font-weight: 500;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: rgba(20, 20, 20, 0.72);
          background: #FCFBF9;
          border: 1px solid rgba(20, 20, 20, 0.09);
          padding: 7px 14px;
          border-radius: 999px;
          text-decoration: none;
          transition: all 0.2s ease;
        }

        .empty-collection-pill:hover {
          color: #8B6914;
          border-color: rgba(139, 105, 20, 0.4);
          background: rgba(139, 105, 20, 0.05);
        }

        .empty-assurances-strip {
          max-width: 660px;
          margin: 22px auto 0;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: center;
          gap: 18px 28px;
          font-size: 11.5px;
          color: rgba(20, 20, 20, 0.55);
        }

        .empty-assurance-item {
          display: inline-flex;
          align-items: center;
          gap: 7px;
        }

        /* ════════════════════════════════════════════════════
           RESPONSIVE — comprehensive mobile-first breakpoints
           ════════════════════════════════════════════════════ */

        /* Kill horizontal overflow at all costs */
        html, body {
          overflow-x: hidden;
          max-width: 100%;
        }

        /* ── Tablet / Small Laptop ≤ 1024px ── */
        @media (max-width: 1024px) {
          .cart-container {
            padding: 120px 20px 80px;
          }
          .cart-grid {
            grid-template-columns: 1fr;
            gap: 24px;
          }
          .cart-summary-panel {
            position: static;
          }
        }

        /* ── Large Mobile ≤ 768px ── */
        @media (max-width: 768px) {
          .cart-container {
            padding: 100px 14px 72px;
            overflow-x: hidden;
          }

          .select-all-row {
            padding: 13px 16px;
            font-size: 12px;
          }

          /* Summary panel padding */
          .cart-summary-panel {
            padding: 24px 18px;
          }

          .summary-title {
            font-size: 22px;
          }
        }

        /* ── Phone ≤ 640px — Main card restructure ── */
        @media (max-width: 640px) {
          .cart-container {
            padding: 96px 12px 64px;
          }

          .cart-header-section {
            margin-bottom: 24px;
            padding-bottom: 18px;
          }

          .cart-title {
            font-size: 30px;
          }

          .cart-continue-link {
            width: 100%;
            justify-content: center;
          }

          /* ─────────────────────────────────────────────────
             CART ITEM CARD: clean mobile layout
             Row 1: [check] [img] [info]
             Row 2:         [price spanning img + info]
             ───────────────────────────────────────────────── */
          .cart-item-card {
            display: grid;
            grid-template-columns: 24px 86px 1fr;
            grid-template-rows: auto auto;
            grid-template-areas:
              "check img   info"
              ".     price price";
            gap: 12px 12px;
            padding: 16px 14px;
            align-items: start;
          }

          /* Checkbox: col 1, row 1 */
          .cart-item-card > button:first-child {
            grid-area: check;
            margin-top: 3px;
            align-self: start;
          }

          /* Image: col 2, row 1 */
          .cart-item-img-container {
            grid-area: img;
            width: 86px !important;
            height: 86px !important;
          }

          /* Price: spans cols 2-3 on a clean bottom bar */
          .item-price-column {
            grid-area: price;
            min-width: unset !important;
            width: 100%;
            text-align: right;
            flex-direction: row-reverse;
            align-items: baseline;
            justify-content: space-between;
            gap: 8px;
            padding-top: 10px;
            border-top: 1px solid rgba(20, 20, 20, 0.06);
          }

          .item-price-total {
            font-size: 16px;
          }

          .item-price-unit {
            font-size: 11px;
          }

          /* Info: col 3, row 1 */
          .cart-item-info {
            grid-area: info;
            min-width: 0;
          }

          .item-title {
            font-size: 17px;
            line-height: 1.28;
            word-break: break-word;
            overflow-wrap: anywhere;
          }

          .item-meta-row {
            flex-wrap: wrap;
            gap: 6px;
            font-size: 11px;
          }

          .item-actions-panel {
            flex-wrap: wrap;
            gap: 12px;
            margin-top: 10px;
          }

          .qty-btn {
            width: 28px;
            height: 28px;
          }

          .qty-val {
            width: 30px;
          }

          .text-action-btn {
            font-size: 11px;
          }

          .empty-cart-view {
            padding: 44px 20px 36px;
            margin: 12px 0 0;
          }
        }

        /* ── Very small phones ≤ 380px ── */
        @media (max-width: 380px) {
          .cart-container {
            padding: 88px 10px 80px;
          }

          .cart-item-card {
            grid-template-columns: 24px 74px 1fr;
            padding: 12px;
          }

          .cart-item-img-container {
            width: 74px !important;
            height: 74px !important;
          }

          .item-title {
            font-size: 14px;
          }
        }


        /* GIFTING PANEL CARD */
        .gifting-panel-card {
          background: #ffffff;
          border-radius: 16px;
          border: 1px solid rgba(139, 105, 20, 0.12);
          box-shadow: 0 10px 30px rgba(26, 18, 9, 0.02);
          padding: 28px;
          display: flex;
          flex-direction: column;
          gap: 20px;
        }

        .gifting-checkbox-row {
          display: flex;
          align-items: center;
          gap: 12px;
          cursor: pointer;
          user-select: none;
        }

        .gifting-inputs-section {
          border-top: 1px dashed rgba(139, 105, 20, 0.15);
          padding-top: 20px;
          display: flex;
          flex-direction: column;
          gap: 16px;
          animation: slide-down 0.25s ease-out;
        }

        @keyframes slide-down {
          from { opacity: 0; transform: translateY(-10px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .gifting-input-group {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .gifting-label {
          font-size: 11px;
          font-weight: 700;
          color: #8b6914;
          text-transform: uppercase;
          letter-spacing: 0.08em;
        }

        .gifting-textarea {
          width: 100%;
          min-height: 100px;
          padding: 12px;
          border-radius: 8px;
          border: 1px solid rgba(26, 18, 9, 0.15);
          background: #fbf9f4;
          font-family: 'Jost', sans-serif;
          font-size: 13.5px;
          color: #1a1209;
          outline: none;
          resize: vertical;
          transition: border-color 0.2s;
        }

        .gifting-textarea:focus {
          border-color: #8b6914;
        }

        .gifting-text-input {
          width: 100%;
          padding: 10px 12px;
          border-radius: 8px;
          border: 1px solid rgba(26, 18, 9, 0.15);
          background: #fbf9f4;
          font-family: 'Jost', sans-serif;
          font-size: 13px;
          color: #1a1209;
          outline: none;
          transition: border-color 0.2s;
        }

        .gifting-text-input:focus {
          border-color: #8b6914;
        }

        .file-upload-zone {
          border: 2px dashed rgba(139, 105, 20, 0.25);
          border-radius: 8px;
          padding: 20px;
          text-align: center;
          cursor: pointer;
          background: rgba(139, 105, 20, 0.02);
          transition: all 0.2s;
          position: relative;
        }

        .file-upload-zone:hover {
          border-color: #8b6914;
          background: rgba(139, 105, 20, 0.04);
        }

        .file-upload-zone input {
          position: absolute;
          inset: 0;
          opacity: 0;
          cursor: pointer;
        }

        .file-preview-box {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 14px;
          background: rgba(139, 105, 20, 0.05);
          border: 1px solid rgba(139, 105, 20, 0.15);
          border-radius: 6px;
          font-size: 12px;
        }

        .gifting-trigger-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          border: 1.2px solid #8b6914;
          background: #ffffff;
          color: #8b6914;
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 650;
          padding: 8px 16px;
          border-radius: 4px;
          cursor: pointer;
          transition: all 0.2s ease;
          text-transform: uppercase;
          letter-spacing: 0.05em;
        }

        .gifting-trigger-btn:hover {
          background: #8b6914;
          color: #ffffff;
          box-shadow: 0 4px 12px rgba(139, 105, 20, 0.12);
        }

        .gifting-trigger-btn.added {
          background: rgba(139, 105, 20, 0.08);
          border-color: #8b6914;
          color: #8b6914;
        }

        .gifting-trigger-btn.added:hover {
          background: #8b6914;
          color: #ffffff;
        }

        .modal-custom-checkbox {
          width: 20px;
          height: 20px;
          border: 1.5px solid rgba(139, 105, 20, 0.4);
          border-radius: 4px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: #ffffff;
          transition: all 0.2s ease;
          cursor: pointer;
          flex-shrink: 0;
        }

        .modal-custom-checkbox:hover {
          border-color: #8b6914;
        }

        .modal-custom-checkbox.checked {
          background-color: #8b6914;
          border-color: #8b6914;
        }

        /* Modal on mobile */
        @media (max-width: 640px) {
          .modal-overlay {
            padding: 12px;
            align-items: flex-end;
          }
          .modal-box {
            padding: 22px 16px 28px;
            border-radius: 16px 16px 0 0;
            max-height: 92vh;
          }
          .modal-title {
            font-size: 22px;
          }
          .modal-actions {
            flex-direction: column;
            gap: 10px;
          }
          .modal-btn {
            width: 100%;
          }
          .empty-cart-view {
            padding: 60px 16px;
            margin: 20px 0 0;
          }
          .empty-cart-title {
            font-size: 22px;
          }
          /* Gifting trigger btn: full width on mobile */
          .gifting-trigger-btn {
            width: 100%;
            justify-content: center;
            font-size: 10.5px;
            padding: 8px 12px;
          }
        }
      `}</style>


      {/* GIFTING OPTIONS POP-UP MODAL */}
      {activeGiftKey !== null && (() => {
        const item = cartItems.find(i => `${i.productId}-${i.colorVariant || ''}` === activeGiftKey);
        return (
          <div className="modal-overlay" onClick={() => setActiveGiftKey(null)}>
            <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: '520px', padding: '24px 24px 16px', display: 'flex', flexDirection: 'column', maxHeight: 'min(88vh, 600px)', overflow: 'hidden' }}>

              {/* Fixed Header */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', borderBottom: '1px solid rgba(139,105,20,0.12)', paddingBottom: '12px', flexShrink: 0 }}>
                <div style={{ color: '#8b6914', marginBottom: '4px' }}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 12v10H4V12" />
                    <path d="M2 7h20v5H2z" />
                    <path d="M12 22V7" />
                    <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                    <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                  </svg>
                </div>
                <h3 className="modal-title" style={{ margin: 0, fontSize: '22px' }}>Gifting Options</h3>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: 'rgba(26,18,9,0.5)', fontFamily: "'Jost', sans-serif" }}>
                  For timepiece: <strong style={{ color: '#1a1209' }}>{item?.product?.title}</strong> {item?.colorVariant ? `(${item.colorVariant})` : ''}
                </p>
              </div>

              {/* Scrollable Middle Body Container */}
              <div style={{ flex: 1, overflowY: 'auto', paddingRight: '4px', display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', userSelect: 'none' }} onClick={() => setModalIsGift(!modalIsGift)}>
                  <button
                    className={`modal-custom-checkbox ${modalIsGift ? 'checked' : ''}`}
                    type="button"
                  >
                    {modalIsGift && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#1a1209', fontFamily: "'Jost', sans-serif" }}>
                    Enable Complimentary Gift Wrapping & Card
                  </span>
                </div>

                {modalIsGift && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', borderTop: '1px dashed rgba(139,105,20,0.15)', paddingTop: '14px' }}>
                    <div className="gifting-input-group">
                      <label className="gifting-label">Personal Greeting Note (Free)</label>
                      <textarea
                        value={modalGiftNote}
                        onChange={e => setModalGiftNote(e.target.value)}
                        placeholder="Write a greeting note wishing your recipient the best..."
                        className="gifting-textarea"
                        maxLength={300}
                        style={{ minHeight: '60px' }}
                      />
                      <span style={{ fontSize: '10.5px', color: 'rgba(26,18,9,0.4)', textAlign: 'right', marginTop: '2px' }}>
                        {modalGiftNote.length} / 300 characters
                      </span>
                    </div>

                    <div className="gifting-input-group">
                      <label className="gifting-label">Canva Card Design Link (Optional)</label>
                      <input
                        type="text"
                        value={modalCanvaLink}
                        onChange={e => setModalCanvaLink(e.target.value)}
                        placeholder="Paste your Canva card view link (https://canva.com/...)"
                        className="gifting-text-input"
                      />
                    </div>

                    <div className="gifting-input-group">
                      <label className="gifting-label">Upload Wishes Card / Image (PDF, JPG, PNG, Max 5MB, Optional)</label>
                      {modalUploadingFile ? (
                        <div className="file-upload-zone" style={{ padding: '14px' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8b6914" strokeWidth="2.5" style={{ animation: 'spin 1.2s linear infinite' }}>
                              <circle cx="12" cy="12" r="10" stroke="rgba(139,105,20,0.15)" strokeWidth="2.5" />
                              <path d="M12 2a10 10 0 0 1 10 10" stroke="#8b6914" strokeWidth="2.5" strokeLinecap="round" />
                            </svg>
                            <span style={{ fontSize: '11.5px', color: '#1a1209', fontWeight: 650 }}>
                              Uploading Wishes Card: {uploadProgress}%
                            </span>
                            <div style={{ width: '80%', height: '4px', background: 'rgba(139,105,20,0.12)', borderRadius: '2px', overflow: 'hidden', marginTop: '2px' }}>
                              <div style={{ width: `${uploadProgress}%`, height: '100%', background: '#8b6914', transition: 'width 0.15s ease-out' }} />
                            </div>
                          </div>
                        </div>
                      ) : modalAttachmentUrl ? (
                        <div className="file-preview-box" style={{ background: 'rgba(139, 105, 20, 0.04)', border: '1px solid rgba(139, 105, 20, 0.15)', borderRadius: '8px', padding: '10px 14px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#8B6914', fontWeight: 500, fontSize: '12px' }}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                              <polyline points="14 2 14 8 20 8" />
                            </svg>
                            <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '280px' }}>
                              {modalAttachmentName}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => { setModalAttachmentUrl(''); setModalAttachmentName(''); }}
                            style={{ background: 'none', border: 'none', color: '#c62828', fontSize: '11px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Jost', sans-serif" }}
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <div className="file-upload-zone" style={{ padding: '12px' }}>
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            onChange={handleFileUpload}
                            disabled={modalUploadingFile}
                          />
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="rgba(139,105,20,0.5)" strokeWidth="2" style={{ marginBottom: '2px' }}>
                              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                              <polyline points="17 8 12 3 7 8" />
                              <line x1="12" y1="3" x2="12" y2="15" />
                            </svg>
                            <span style={{ fontSize: '11.5px', color: '#1a1209', fontStyle: 'normal', fontWeight: 500 }}>
                              Choose file to upload wishes card
                            </span>
                            <span style={{ fontSize: '9.5px', color: 'rgba(26,18,9,0.38)' }}>
                              PDF, PNG, JPG (Max 5MB)
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Pinned Action Buttons Footer */}
              <div className="modal-actions" style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid rgba(26,18,9,0.06)', flexShrink: 0 }}>
                <button className="modal-btn cancel" onClick={() => setActiveGiftKey(null)} type="button">
                  Cancel
                </button>
                <button className="modal-btn confirm" onClick={saveGiftingDetails} type="button">
                  Save Gifting Wishes
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CONFIRMATION PURCHASE MODAL (2-STEP CHECKOUT FLOW) */}
      {showConfirmModal && (
        <div className="bnm-overlay" onClick={() => setShowConfirmModal(false)}>
          <div className="bnm-dialog" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="bnm-header">
              <div>
                <h2 className="bnm-title">
                  {confirmStep === 'details' ? 'Review Purchase' : 'Select Payment'}
                </h2>
                <p className="bnm-subtitle">
                  {confirmStep === 'details' ? 'Verify your delivery details' : 'Choose how you would like to pay'}
                </p>
              </div>
              <button className="bnm-close" onClick={() => setShowConfirmModal(false)} aria-label="Close modal">&#215;</button>
            </div>

            {/* Stepper Progress Bar */}
            <div className="bnm-stepper-container">
              <div className="bnm-stepper-track">
                {confirmStep === 'details' ? (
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

            <div className="bnm-body">
              {/* ── STEP 1: REVIEW PURCHASE ── */}
              {confirmStep === 'details' && (
                <>
                  {/* DELIVERING TO */}
                  <div className="bnm-section-label">Delivering To</div>
                  {isProfileComplete ? (
                    <div className="bnm-card">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ fontSize: '13.5px', color: '#141414', fontWeight: 600 }}>
                          {user?.fullName || profile?.name || 'Customer'}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2" style={{ flexShrink: 0, marginTop: 3 }}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                          <span style={{ fontSize: '13px', color: '#141414', lineHeight: 1.5 }}>
                            {profile?.address}, {profile?.city}, {profile?.postalCode}, {profile?.country}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2" style={{ flexShrink: 0 }}><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                          <span style={{ fontSize: '13px', color: '#141414' }}>{profile?.mobileCode} {profile?.mobile}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, paddingTop: 8, borderTop: '1px solid rgba(20,20,20,0.08)' }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#666666" strokeWidth="2" style={{ flexShrink: 0 }}><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                          <span style={{ fontSize: '11.5px', color: '#666666' }}>
                            To change your address, visit{' '}
                            <Link href="/profile" onClick={() => setShowConfirmModal(false)} style={{ color: '#141414', fontWeight: 600, textDecoration: 'underline' }}>Profile settings.</Link>
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ background: '#FFF5F5', border: '1px solid rgba(220,38,38,0.2)', borderRadius: 8, padding: '14px 16px', marginBottom: 14 }}>
                      <div style={{ fontSize: '13px', color: '#DC2626', fontWeight: 600, marginBottom: 4 }}>
                        Shipping address incomplete
                      </div>
                      <div style={{ fontSize: '12px', color: '#666666', marginBottom: 8 }}>
                        Please complete your address in <strong>Profile &rarr; Profile Details</strong> before purchasing.
                      </div>
                      <Link href="/profile" onClick={() => setShowConfirmModal(false)} style={{ display: 'inline-block', background: 'linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%)', color: '#fff', padding: '7px 15px', borderRadius: 6, fontSize: '11.5px', fontWeight: 600, letterSpacing: '0.06em', textDecoration: 'none' }}>
                        Complete Profile &rarr;
                      </Link>
                    </div>
                  )}

                  {/* YOUR ITEMS */}
                  <div className="bnm-section-label">Your Item{selectedItemsList.length > 1 ? 's' : ''} ({selectedCount})</div>
                  <div className="bnm-card">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {selectedItemsList.map((item, idx) => {
                        const key = `${item.productId}-${item.colorVariant || ''}`;
                        const gift = giftDetails[key];
                        return (
                          <div key={idx} style={{ display: 'flex', gap: 12, alignItems: 'center', borderBottom: idx < selectedItemsList.length - 1 ? '1px dashed rgba(20,20,20,0.1)' : 'none', paddingBottom: idx < selectedItemsList.length - 1 ? '10px' : '0' }}>
                            <img
                              src={getItemImage(item)}
                              alt={item.product?.title || 'Watch'}
                              style={{ width: 54, height: 54, objectFit: 'contain', borderRadius: 8, background: '#ffffff', flexShrink: 0, border: '1px solid rgba(20,20,20,0.08)' }}
                            />
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: '14px', fontWeight: 600, color: '#141414', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item.product?.title}
                              </div>
                              <div style={{ fontSize: '11.5px', color: '#666666', marginTop: 2 }}>
                                {item.colorVariant && `${item.colorVariant} · `}Qty {item.quantity}
                              </div>
                              {gift?.isGift && (
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '10.5px', color: '#8B6914', marginTop: 3, fontWeight: 600 }}>
                                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M20 12v10H4V12" /><path d="M2 7h20v5H2z" /><path d="M12 22V7" /></svg>
                                  <span>Gifting Configured</span>
                                </div>
                              )}
                            </div>
                            <div style={{ fontSize: '14px', fontWeight: 600, color: '#141414', flexShrink: 0 }}>
                              {convertPrice((item.product?.price || 0) * item.quantity)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* ORDER TOTAL CARD */}
                  <div className="bnm-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div style={{ width: 38, height: 38, borderRadius: 8, background: 'rgba(20,20,20,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#141414' }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="2" width="16" height="20" rx="2" ry="2" /><line x1="8" y1="6" x2="16" y2="6" /><line x1="8" y1="10" x2="16" y2="10" /><line x1="8" y1="14" x2="12" y2="14" /></svg>
                      </div>
                      <div>
                        <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#141414', letterSpacing: '0.06em', textTransform: 'uppercase' }}>Order Total</div>
                        <div style={{ fontSize: '11px', color: '#666666' }}>Inclusive of all taxes</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      {appliedCoupon ? (
                        <>
                          <div style={{ fontSize: '11px', color: '#666666', textDecoration: 'line-through' }}>{convertPrice(selectedSubtotal)}</div>
                          <div style={{ fontSize: '18px', fontWeight: 600, color: '#141414' }}>
                            {convertPrice(selectedFinalTotal)}
                          </div>
                        </>
                      ) : (
                        <div style={{ fontSize: '18px', fontWeight: 600, color: '#141414' }}>
                          {convertPrice(selectedSubtotal)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 16 }}>
                    <button className="bnm-btn-outline" onClick={() => setShowConfirmModal(false)} style={{ width: 110, flexShrink: 0, marginTop: 0 }}>
                      Cancel
                    </button>
                    <button
                      className="bnm-btn-primary"
                      onClick={() => {
                        if (!isProfileComplete) {
                          toast.error('Please complete your shipping profile address before proceeding.');
                          return;
                        }
                        setConfirmStep('payment');
                      }}
                      disabled={!isProfileComplete}
                      style={{ flex: 1 }}
                    >
                      Continue to Payment &#8594;
                    </button>
                  </div>

                  {/* Trust Badges Footer */}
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

              {/* ── STEP 2: SELECT PAYMENT ── */}
              {confirmStep === 'payment' && (
                <>
                  {/* Total Bar */}
                  <div className="bnm-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px' }}>
                    <span style={{ fontSize: '11.5px', color: '#666666', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Order Total</span>
                    <span style={{ fontSize: '18px', fontWeight: 600, color: '#141414' }}>
                      {convertPrice(appliedCoupon ? selectedFinalTotal : selectedSubtotal)}
                    </span>
                  </div>

                  <div className="bnm-section-label">Payment Method</div>

                  {/* Option 1: Pay Online via Payments.lk */}
                  <div
                    className={`bnm-pay-option ${paymentMethod === 'card' ? 'active' : ''}`}
                    onClick={() => { setPaymentMethod('card'); setBankReceipt(null); setBankReceiptName(''); setBankTransferConfirmed(false); }}
                  >
                    <div className={`bnm-radio ${paymentMethod === 'card' ? 'active' : ''}`} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2" /><line x1="1" y1="10" x2="23" y2="10" /></svg>
                        <span style={{ fontWeight: 600, fontSize: '13.5px', color: '#141414' }}>Pay Online via Payments.lk</span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#666666', marginTop: 3 }}>
                        Visa · Mastercard · Amex · LankaQR · Bank Pay
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                        {['VISA', 'Mastercard', 'AMEX', 'LankaQR', 'Bank Pay'].map((b) => (
                          <span key={b} style={{ fontSize: '9px', fontWeight: 600, color: '#141414', background: '#F8F7F4', border: '1px solid rgba(20,20,20,0.1)', borderRadius: 4, padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Option 2: Koko Buy Now Pay Later */}
                  <div
                    className={`bnm-pay-option ${paymentMethod === 'koko' ? 'active' : ''}`}
                    onClick={() => { setPaymentMethod('koko'); setBankReceipt(null); setBankReceiptName(''); setBankTransferConfirmed(false); }}
                  >
                    {paymentMethod === 'koko' && (
                      <div className="bnm-corner-ribbon" title="Selected">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                      </div>
                    )}
                    <div className={`bnm-radio ${paymentMethod === 'koko' ? 'active' : ''}`} />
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
                          3 × {convertPrice(Math.round(((appliedCoupon ? selectedFinalTotal : selectedSubtotal) / 3) * 100) / 100)}
                        </span>
                        <span style={{ fontSize: '9px', fontWeight: 600, color: '#141414', background: '#F8F7F4', border: '1px solid rgba(20,20,20,0.1)', borderRadius: 4, padding: '2px 6px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                          0% Interest
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Option 3: Direct Bank Transfer */}
                  <div
                    className={`bnm-pay-option ${paymentMethod === 'bank_transfer' ? 'active' : ''}`}
                    onClick={() => setPaymentMethod('bank_transfer')}
                  >
                    {paymentMethod === 'bank_transfer' && (
                      <div className="bnm-corner-ribbon" title="Selected">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                      </div>
                    )}
                    <div className={`bnm-radio ${paymentMethod === 'bank_transfer' ? 'active' : ''}`} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2"><line x1="3" y1="21" x2="21" y2="21" /><line x1="6" y1="18" x2="6" y2="11" /><line x1="10" y1="18" x2="10" y2="11" /><line x1="14" y1="18" x2="14" y2="11" /><line x1="18" y1="18" x2="18" y2="11" /><polygon points="12 3 2 10 22 10 12 3" /></svg>
                        <span style={{ fontWeight: 600, fontSize: '13.5px', color: '#141414' }}>Direct Bank Transfer</span>
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#666666', marginTop: 3 }}>
                        Transfer and upload receipt – verified within 24 hrs
                      </div>
                    </div>
                  </div>

                  {paymentMethod === 'bank_transfer' && (
                    <>
                      <div className="bnm-bank-details">
                        <div style={{ fontSize: '10px', fontWeight: 600, color: '#666666', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>Bank Transfer Details</div>
                        <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Bank</span><span style={{ fontWeight: 600 }}>NATIONS TRUST BANK</span></div>
                        <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Account No.</span><span style={{ fontWeight: 600, fontFamily: 'monospace' }}>100460045365</span></div>
                        <div className="bnm-bank-row"><span style={{ color: '#666666', fontSize: '12px' }}>Branch</span><span style={{ fontWeight: 600 }}>Bankshall Street (PETTAH)</span></div>
                        <div className="bnm-bank-row">
                          <span style={{ color: '#666666', fontSize: '12px' }}>Amount</span>
                          <span style={{ fontWeight: 700, color: '#141414' }}>
                            {convertPrice(appliedCoupon ? selectedFinalTotal : selectedSubtotal)}
                          </span>
                        </div>
                      </div>

                      <div className="bnm-info-box">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2" style={{ flexShrink: 0, marginTop: 1 }}><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
                        <span style={{ fontSize: '12px', color: '#444444', lineHeight: 1.5 }}>
                          Please upload your payment receipt after completing the transfer. Your order will be verified within 24 hours.
                        </span>
                      </div>

                      <div className="bnm-receipt-upload">
                        <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={handleBankReceiptSelect} />
                        {bankReceiptName ? (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                            <span style={{ fontSize: '13px', color: '#141414', fontWeight: 600 }}>{bankReceiptName}</span>
                          </div>
                        ) : (
                          <>
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#141414" strokeWidth="1.5" style={{ margin: '0 auto 6px', display: 'block' }}><polyline points="16 16 12 12 8 16" /><line x1="12" y1="12" x2="12" y2="21" /><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3" /></svg>
                            <div style={{ fontSize: '12.5px', color: '#141414', fontWeight: 600 }}>Click to upload transfer receipt</div>
                            <div style={{ fontSize: '11px', color: '#666666', marginTop: 3 }}>PDF, JPG, PNG, WEBP · Max 10 MB</div>
                          </>
                        )}
                      </div>

                      <div className="bnm-checkbox-row" onClick={() => setBankTransferConfirmed(v => !v)}>
                        <div className={`bnm-checkbox ${bankTransferConfirmed ? 'checked' : ''}`}>
                          {bankTransferConfirmed && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                        </div>
                        <span style={{ fontSize: '12.5px', color: '#141414', lineHeight: 1.5 }}>
                          I confirm I have transferred <strong>{convertPrice(appliedCoupon ? selectedFinalTotal : selectedSubtotal)}</strong> to the account above.
                        </span>
                      </div>
                    </>
                  )}

                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 16 }}>
                    <button className="bnm-btn-outline" onClick={() => setConfirmStep('details')} style={{ width: 110, flexShrink: 0, marginTop: 0 }}>
                      ← Back
                    </button>
                    <button
                      className="bnm-btn-primary"
                      onClick={handlePlaceOrder}
                      disabled={paymentProcessing || bankReceiptUploading || (paymentMethod === 'bank_transfer' && (!bankTransferConfirmed || !bankReceipt))}
                      style={{ flex: 1 }}
                    >
                      {(paymentProcessing || bankReceiptUploading) ? (
                        <>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'bnm-spin 1s linear infinite' }}><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" /></svg>
                          {bankReceiptUploading ? 'Uploading Receipt...' : 'Processing...'}
                        </>
                      ) : (
                        <>
                          {paymentMethod === 'card'
                            ? 'Continue to Payments.lk →'
                            : paymentMethod === 'koko'
                            ? 'Continue to Koko →'
                            : 'Place Order →'}
                        </>
                      )}
                    </button>
                  </div>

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
            </div>
          </div>
        </div>
      )}

      <div className="cart-container">
        <div className="cart-wrapper">
          {orderSuccess ? (
            /* PURCHASE SUCCESS SCREEN */
            <div className="success-screen">
              <div className="success-tick">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <h2 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '32px', color: '#1a1209', margin: '0 0 10px', fontWeight: 500 }}>
                Timepiece Order Placed!
              </h2>
              <p style={{ fontSize: '14.5px', color: 'rgba(26, 18, 9, 0.55)', margin: '0 0 24px', lineHeight: 1.5 }}>
                Thank you for choosing Winsor. Your handcrafted timepiece order has been successfully recorded. Our boutique dispatch will email courier information shortly.
              </p>

              <div className="ref-box">
                <p style={{ margin: '0 0 4px', fontSize: '10.5px', color: 'rgba(26,18,9,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 500 }}>
                  Transaction Reference
                </p>
                <p style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#8B6914', fontFamily: 'monospace' }}>
                  {orderRef}
                </p>
              </div>

              <div>
                <Link href="/collections" className="checkout-action-btn" style={{ width: 'auto', display: 'inline-flex', padding: '12px 36px', textDecoration: 'none' }}>
                  Continue Shopping
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* PAGE HEADER */}
              <div className="cart-header-section">
                <div>
                  <div className="cart-eyebrow">Winsor Client Atelier</div>
                  <h1 className="cart-title">Shopping Bag</h1>
                  <p className="cart-subtitle">
                    {cartItems.length === 0
                      ? 'Your personal selection awaits inside the Winsor boutique.'
                      : `You have ${cartItems.length} curated timepiece${cartItems.length > 1 ? 's' : ''} ready for dispatch.`}
                  </p>
                </div>
                {cartItems.length > 0 && (
                  <Link href="/collections" className="cart-continue-link">
                    <span>Continue Exploring</span>
                    <span aria-hidden="true">&#8594;</span>
                  </Link>
                )}
              </div>

              {cartItems.length === 0 ? (
                /* EMPTY BAG VIEW */
                <>
                  <div className="empty-cart-view">
                    <div className="empty-cart-medallion">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <path d="M16 10a4 4 0 0 1-8 0" />
                      </svg>
                    </div>
                    <p className="empty-cart-eyebrow">Personal Selection</p>
                    <h2 className="empty-cart-title">Your shopping bag is currently empty.</h2>
                    <p style={{ color: 'rgba(20,20,20,0.58)', fontSize: '14px', lineHeight: 1.65, maxWidth: '440px', margin: '0 auto 28px' }}>
                      Discover handcrafted Swiss-inspired silhouettes and Japanese precision movements curated for discerning collectors.
                    </p>
                    <Link href="/collections" className="checkout-action-btn" style={{ width: 'auto', display: 'inline-flex', padding: '14px 36px', textDecoration: 'none' }}>
                      <span>Discover Timepieces</span>
                      <span aria-hidden="true">&#8594;</span>
                    </Link>

                    <div className="empty-collections-bar">
                      <span style={{ width: '100%', fontSize: '10.5px', fontWeight: 600, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'rgba(20,20,20,0.4)', marginBottom: '4px' }}>
                        Browse Signature Collections
                      </span>
                      <Link href="/mens" className="empty-collection-pill">Gents</Link>
                      <Link href="/womens" className="empty-collection-pill">Ladies</Link>
                      <Link href="/gifts" className="empty-collection-pill">Gifts</Link>
                      <Link href="/limited-edition" className="empty-collection-pill">Limited Edition</Link>
                    </div>
                  </div>

                  <div className="empty-assurances-strip">
                    <div className="empty-assurance-item">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.8"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>
                      <span>2-Year International Warranty</span>
                    </div>
                    <div className="empty-assurance-item">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.8"><rect x="1" y="3" width="15" height="13" /><polygon points="16 8 20 8 23 11 23 16 16 16 16 8" /><circle cx="5.5" cy="18.5" r="2.5" /><circle cx="18.5" cy="18.5" r="2.5" /></svg>
                      <span>Free Insured Sri Lanka Delivery</span>
                    </div>
                    <div className="empty-assurance-item">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="1.8"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                      <span>100% Encrypted Checkout</span>
                    </div>
                  </div>
                </>
              ) : (
                /* CART LAYOUT GRID */
                <div className="cart-grid">

                  {/* Left Column: Items Panel & Gifting Options */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    <div className="cart-items-panel">

                      {/* Checkbox Select All Controls */}
                      <div className="select-all-row" onClick={toggleSelectAll} style={{ cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); toggleSelectAll(); }}
                            className={`custom-checkbox ${allSelected ? 'checked' : ''}`}
                            aria-label="Select all items"
                          >
                            {allSelected && (
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                          </button>
                          <span>Select All Timepieces ({cartItems.length})</span>
                        </div>
                        <span style={{ fontSize: '11px', color: '#8B6914', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                          {selectedItemsList.length} of {cartItems.length} Selected
                        </span>
                      </div>

                      {/* Cart Items List */}
                      {cartItems.map(item => {
                        const itemKey = `${item.productId}-${item.colorVariant || ''}`;
                        const isChecked = !!selectedItems[itemKey];
                        const productPrice = item.product?.price || 0;
                        const productTotal = productPrice * item.quantity;
                        const isProductSoldOut = item.product?.isSoldOut;

                        return (
                          <div key={itemKey} className="cart-item-card">

                            {/* Row Checkbox */}
                            <button
                              onClick={() => toggleItem(item.productId, item.colorVariant)}
                              className={`custom-checkbox ${isChecked ? 'checked' : ''}`}
                              aria-label={`Select ${item.product?.title || 'item'}`}
                            >
                              {isChecked && (
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              )}
                            </button>

                            {/* Image Container */}
                            <div className="cart-item-img-container">
                              {getItemImage(item) ? (
                                <img
                                  src={getItemImage(item)}
                                  alt={item.product?.title || 'Winsor product'}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full bg-[#1a1209]/5" />
                              )}
                            </div>

                            {/* Info Column */}
                            <div className="cart-item-info">
                              <h3 className="item-title">
                                {item.product ? (
                                  <Link href={getProductHref(item.product)} style={{ color: 'inherit', textDecoration: 'none' }}>
                                    {item.product.title}
                                  </Link>
                                ) : (
                                  'Product details unavailable'
                                )}
                              </h3>

                              <div className="item-meta-row">
                                <span>Model: {item.product?.modelNo || 'N/A'}</span>
                                {item.colorVariant && (
                                  <>
                                    <div className="meta-divider" />
                                    <span className="item-variant-tag">Edition: {item.colorVariant}</span>
                                  </>
                                )}
                                <div className="meta-divider" />
                                <span className={`item-stock-status ${isProductSoldOut ? 'sold-out' : ''}`}>
                                  {isProductSoldOut ? 'Sold Out' : 'In Stock'}
                                </span>
                              </div>

                              {/* Gifting Options Trigger (if gifts category product) */}
                              {item.product?.giftCategories && item.product.giftCategories.length > 0 && (
                                <div style={{ marginTop: '10px', display: 'flex' }}>
                                  {giftDetails[itemKey]?.isGift ? (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                      <button
                                        onClick={() => openGiftingModal(itemKey)}
                                        className="gifting-trigger-btn added"
                                        type="button"
                                      >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px' }}>
                                          <path d="M20 12v10H4V12" />
                                          <path d="M2 7h20v5H2z" />
                                          <path d="M12 22V7" />
                                          <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                                          <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                                        </svg>
                                        Gift Options Added (Edit)
                                      </button>
                                      <button
                                        onClick={() => clearGiftingDetails(itemKey)}
                                        style={{ background: 'none', border: 'none', color: '#c62828', fontSize: '11px', fontWeight: 600, cursor: 'pointer', fontFamily: "'Jost', sans-serif", textTransform: 'uppercase', letterSpacing: '0.04em' }}
                                        type="button"
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  ) : (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
                                      <button
                                        onClick={() => openGiftingModal(itemKey)}
                                        className="gifting-trigger-btn"
                                        type="button"
                                      >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '6px' }}>
                                          <path d="M20 12v10H4V12" />
                                          <path d="M2 7h20v5H2z" />
                                          <path d="M12 22V7" />
                                          <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                                          <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                                        </svg>
                                        Add Gift Options (Free)
                                      </button>

                                      {/* Gift Info Trigger */}
                                      <div style={{ position: 'relative' }}>
                                        <button
                                          type="button"
                                          onClick={() => setActiveGiftInfoKey(activeGiftInfoKey === itemKey ? null : itemKey)}
                                          onMouseEnter={() => !isMobile && setActiveGiftInfoKey(itemKey)}
                                          onMouseLeave={() => !isMobile && setActiveGiftInfoKey(null)}
                                          style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            width: '24px',
                                            height: '24px',
                                            borderRadius: '50%',
                                            border: '1.2px solid #8B6914',
                                            background: 'none',
                                            color: '#8B6914',
                                            cursor: 'pointer',
                                            fontSize: '12px',
                                            fontWeight: 600,
                                            fontFamily: 'serif',
                                            transition: 'all 0.2s',
                                          }}
                                        >
                                          i
                                        </button>

                                        {/* Gift Info Tooltip Pop-up */}
                                        {activeGiftInfoKey === itemKey && (
                                          isMobile ? (
                                            /* Mobile Modal Overlay Wrapper */
                                            <div
                                              onClick={() => setActiveGiftInfoKey(null)}
                                              style={{
                                                position: 'fixed',
                                                top: 0,
                                                left: 0,
                                                right: 0,
                                                bottom: 0,
                                                backgroundColor: 'rgba(26, 18, 9, 0.45)',
                                                backdropFilter: 'blur(3px)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                padding: '20px',
                                                zIndex: 2000,
                                                pointerEvents: 'auto',
                                              }}
                                            >
                                              {/* Centered Modal Card */}
                                              <div
                                                onClick={(e) => e.stopPropagation()} /* Prevent close when clicking inside card */
                                                style={{
                                                  width: '100%',
                                                  maxWidth: '320px',
                                                  background: '#ffffff',
                                                  border: '1px solid rgba(20,20,20,0.12)',
                                                  borderRadius: '12px',
                                                  padding: '16px',
                                                  boxShadow: '0 15px 35px rgba(26,18,9,0.3)',
                                                  position: 'relative',
                                                  display: 'flex',
                                                  flexDirection: 'column',
                                                }}
                                              >
                                                {/* Mobile Close Button */}
                                                <button
                                                  type="button"
                                                  onClick={() => setActiveGiftInfoKey(null)}
                                                  style={{
                                                    position: 'absolute',
                                                    top: '12px',
                                                    right: '12px',
                                                    background: 'none',
                                                    border: 'none',
                                                    fontSize: '16px',
                                                    fontWeight: 600,
                                                    color: '#1a1209',
                                                    cursor: 'pointer',
                                                    padding: '4px',
                                                  }}
                                                >
                                                  ✕
                                                </button>

                                                <img
                                                  src="/graduation_gift.webp"
                                                  alt="Winsor Premium Gift Presentation"
                                                  style={{
                                                    width: '100%',
                                                    height: '180px',
                                                    objectFit: 'cover',
                                                    borderRadius: '8px',
                                                    border: '1px solid rgba(139,105,20,0.12)',
                                                    marginBottom: '10px'
                                                  }}
                                                />
                                                <p style={{
                                                  margin: '0 0 4px',
                                                  fontFamily: "'Cormorant Garamond', serif",
                                                  fontSize: '16px',
                                                  fontWeight: 600,
                                                  color: '#8B6914'
                                                }}>
                                                  Signature Gift Presentation
                                                </p>
                                                <p style={{
                                                  margin: 0,
                                                  fontFamily: "'Jost', sans-serif",
                                                  fontSize: '12px',
                                                  lineHeight: '1.45',
                                                  color: 'rgba(26,18,9,0.75)'
                                                }}>
                                                  Every gift timepiece is shipped in our multi-slot leatherette watch case with velvet-cushions, wrapped in brand-textured protective paper, and accompanied by your wishes.
                                                </p>
                                              </div>
                                            </div>
                                          ) : (
                                            /* Desktop Tooltip Popover */
                                            <div
                                              style={{
                                                position: 'absolute',
                                                bottom: '34px',
                                                left: '50%',
                                                transform: 'translateX(-50%)',
                                                width: '280px',
                                                background: '#ffffff',
                                                border: '1px solid rgba(20,20,20,0.12)',
                                                borderRadius: '10px',
                                                padding: '12px',
                                                boxShadow: '0 10px 25px rgba(26,18,9,0.18)',
                                                zIndex: 100,
                                                textAlign: 'left',
                                                pointerEvents: 'auto',
                                              }}
                                              onMouseEnter={() => setActiveGiftInfoKey(itemKey)}
                                              onMouseLeave={() => setActiveGiftInfoKey(null)}
                                            >
                                              {/* Tooltip Arrow */}
                                              <div style={{
                                                position: 'absolute',
                                                bottom: '-8px',
                                                left: '50%',
                                                transform: 'translateX(-50%) rotate(45deg)',
                                                width: '14px',
                                                height: '14px',
                                                background: '#ffffff',
                                                borderRight: '1.5px solid #8B6914',
                                                borderBottom: '1.5px solid #8B6914',
                                              }} />

                                              <img
                                                src="/graduation_gift.webp"
                                                alt="Winsor Premium Gift Presentation"
                                                style={{
                                                  width: '100%',
                                                  height: '150px',
                                                  objectFit: 'cover',
                                                  borderRadius: '6px',
                                                  border: '1px solid rgba(139,105,20,0.12)',
                                                  marginBottom: '8px'
                                                }}
                                              />
                                              <p style={{
                                                margin: '0 0 4px',
                                                fontFamily: "'Cormorant Garamond', serif",
                                                fontSize: '14px',
                                                fontWeight: 600,
                                                color: '#8B6914'
                                              }}>
                                                Signature Gift Presentation
                                              </p>
                                              <p style={{
                                                margin: 0,
                                                fontFamily: "'Jost', sans-serif",
                                                fontSize: '11px',
                                                lineHeight: '1.45',
                                                color: 'rgba(26,18,9,0.75)'
                                              }}>
                                                Every gift timepiece is shipped in our multi-slot leatherette watch case with velvet-cushions, wrapped in brand-textured protective paper, and accompanied by your custom wishes.
                                              </p>
                                            </div>
                                          )
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Row Action Controls */}
                              <div className="item-actions-panel">
                                {/* Quantity Control Pill */}
                                <div className="qty-controller">
                                  <button
                                    onClick={() => updateQuantity(item.productId, item.quantity - 1, item.colorVariant)}
                                    disabled={item.quantity <= 1}
                                    className="qty-btn"
                                  >
                                    −
                                  </button>
                                  <span className="qty-val">{item.quantity}</span>
                                  <button
                                    onClick={() => updateQuantity(item.productId, item.quantity + 1, item.colorVariant)}
                                    className="qty-btn"
                                  >
                                    +
                                  </button>
                                </div>

                                {/* Remove Link Button */}
                                <button
                                  onClick={() => removeFromCart(item.productId, item.colorVariant)}
                                  className="text-action-btn delete"
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="3 6 5 6 21 6" />
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                  </svg>
                                  Delete
                                </button>
                              </div>
                            </div>

                            {/* Pricing Column (Far Right, Amazon-style) */}
                            <div className="item-price-column">
                              <span className="item-price-total">
                                {convertPrice(productTotal)}
                              </span>
                              {item.quantity > 1 && (
                                <span className="item-price-unit">
                                  ({convertPrice(productPrice)} / unit)
                                </span>
                              )}
                            </div>

                          </div>
                        );
                      })}

                    </div>
                  </div>

                  {/* Right Column: Checkout Summary & Sticky Actions */}
                  <div className="cart-summary-panel">
                    <h3 className="summary-title">Order Summary</h3>

                    <div className="summary-row">
                      <span>Items Selected ({selectedCount}):</span>
                      <span>{convertPrice(selectedSubtotal)}</span>
                    </div>

                    <div className="summary-row">
                      <span>Shipping & Transit:</span>
                      <span className="shipping-detail-txt">FREE</span>
                    </div>

                    <div className="summary-row">
                      <span>Customs Duties & Tax:</span>
                      <span style={{ color: 'rgba(26,18,9,0.5)', fontWeight: 500 }}>Included</span>
                    </div>

                    {appliedCoupon && (
                      <div className="summary-row" style={{ color: '#15803d' }}>
                        <span>Discount ({appliedCoupon.discountPercent}% off — {appliedCoupon.code}):</span>
                        <span>- {convertPrice(selectedDiscountAmount)}</span>
                      </div>
                    )}

                    <div className="summary-row total-row">
                      <span>Order Total:</span>
                      <span>{convertPrice(appliedCoupon ? selectedFinalTotal : selectedSubtotal)}</span>
                    </div>

                    {/* ── COUPON CODE SECTION (Available to Guests & Signed-In Customers) ── */}
                    <div style={{ marginTop: 12, marginBottom: 22, padding: '14px 16px', background: '#FCFBF8', border: '1px solid rgba(139,105,20,0.2)', borderRadius: 10 }}>
                      {!appliedCoupon ? (
                        <>
                          <p style={{ margin: '0 0 10px', fontSize: 11, fontWeight: 600, color: '#8B6914', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
                            Privilege / Coupon Code
                          </p>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <input
                              type="text"
                              placeholder="Enter code..."
                              value={couponInput}
                              maxLength={24}
                              onChange={e => {
                                setCouponInput(normalizeCouponInput(e.target.value));
                                if (couponError) setCouponError(null);
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleApplyCoupon();
                                }
                              }}
                              style={{
                                flex: 1, padding: '9px 12px',
                                border: couponError ? '1px solid #dc2626' : '1px solid rgba(20,20,20,0.14)', borderRadius: 6,
                                fontFamily: "'Jost', sans-serif", fontSize: 13,
                                fontWeight: 600, letterSpacing: '0.08em', color: '#141414',
                                background: '#ffffff', outline: 'none',
                              }}
                            />
                            <button
                              type="button"
                              onClick={handleApplyCoupon}
                              disabled={couponValidating || !couponInput.trim()}
                              style={{
                                padding: '9px 18px',
                                background: (couponValidating || !couponInput.trim()) ? 'rgba(139,105,20,0.16)' : 'linear-gradient(135deg, #9C7A3C 0%, #8B6914 100%)',
                                color: (couponValidating || !couponInput.trim()) ? 'rgba(20,20,20,0.4)' : '#ffffff',
                                border: 'none', borderRadius: 6,
                                fontFamily: "'Jost', sans-serif", fontSize: 11,
                                fontWeight: 600, cursor: (couponValidating || !couponInput.trim()) ? 'not-allowed' : 'pointer',
                                letterSpacing: '0.1em', whiteSpace: 'nowrap',
                                textTransform: 'uppercase',
                                transition: 'all 0.2s ease',
                              }}
                            >
                              {couponValidating ? '...' : 'Apply'}
                            </button>
                          </div>
                          {couponError && (
                            <p role="alert" style={{ margin: '8px 0 0', fontSize: 11.5, color: '#b91c1c', fontWeight: 500 }}>
                              {couponError}
                            </p>
                          )}
                        </>
                      ) : (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#15803d', letterSpacing: '0.08em' }}>
                              ✓ {appliedCoupon.code} Applied
                            </p>
                            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(20,20,20,0.55)' }}>
                              {appliedCoupon.discountPercent}% discount active
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleRemoveCoupon}
                            style={{
                              background: 'transparent', border: '1px solid rgba(220,38,38,0.3)',
                              borderRadius: 6, padding: '4px 10px', color: '#dc2626',
                              fontFamily: "'Jost', sans-serif", fontSize: 11, fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                    {/* GATE 2: INCOMPLETE PROFILE DETAILS (Signed-in only) */}
                    {isSignedIn && !profileLoading && !isProfileComplete && (
                      <div className="guard-banner banner-warning">
                        <div className="banner-title">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                          <span>Address Incomplete</span>
                        </div>
                        <p className="banner-text">
                          To dispatch high-value timepieces securely, we require a verified delivery address and contact number.
                        </p>
                        <Link href="/profile" className="checkout-action-btn" style={{ fontSize: '11px', padding: '10px 14px', borderRadius: '6px', textDecoration: 'none' }}>
                          Complete Shipping Info
                        </Link>
                      </div>
                    )}

                    {/* CHECKOUT PROMPT CTA */}
                    <button
                      onClick={handleCheckoutClick}
                      disabled={selectedItemsList.length === 0 || (isSignedIn && !isProfileComplete)}
                      className="checkout-action-btn"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                      {selectedItemsList.length === 0
                        ? 'Select Timepieces'
                        : (isSignedIn && !isProfileComplete)
                          ? 'Complete Shipping Info'
                          : 'Proceed to Checkout'}
                    </button>

                    {/* Secure Checkout details */}
                    <div className="security-badges">
                      <div className="security-badge-title">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                        <span>100% secure checkout with Payments.lk</span>
                      </div>
                      <div className="payment-logo-row">
                        {/* Visa */}
                        <img
                          src="https://cdn.jsdelivr.net/gh/datatrans/payment-logos@master/assets/cards/visa.svg"
                          alt="Visa"
                          className="payment-logo"
                          style={{ width: '38px', height: '24px', display: 'block', objectFit: 'contain' }}
                        />
                        {/* Mastercard */}
                        <img
                          src="https://cdn.jsdelivr.net/gh/datatrans/payment-logos@master/assets/cards/mastercard.svg"
                          alt="Mastercard"
                          className="payment-logo"
                          style={{ width: '38px', height: '24px', display: 'block', objectFit: 'contain' }}
                        />
                        {/* Amex */}
                        <img
                          src="https://cdn.jsdelivr.net/gh/aaronfagan/svg-credit-card-payment-icons@master/flat/amex.svg"
                          alt="American Express"
                          className="payment-logo"
                          style={{ width: '38px', height: '24px', display: 'block', objectFit: 'contain' }}
                        />
                      </div>
                    </div>

                    {/* Legal Policy Links Notice */}
                    <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid rgba(20,20,20,0.06)', fontSize: '11px', color: 'rgba(20,20,20,0.55)', textAlign: 'center', lineHeight: '1.6' }}>
                      By purchasing, you agree to Winsor&apos;s{' '}
                      <Link href="/terms" target="_blank" style={{ color: '#8B6914', textDecoration: 'underline', fontWeight: 500 }}>
                        Terms &amp; Conditions
                      </Link>
                      ,{' '}
                      <Link href="/privacy" target="_blank" style={{ color: '#8B6914', textDecoration: 'underline', fontWeight: 500 }}>
                        Privacy Policy
                      </Link>
                      , and{' '}
                      <Link href="/warranty" target="_blank" style={{ color: '#8B6914', textDecoration: 'underline', fontWeight: 500 }}>
                        Warranty Policy
                      </Link>
                      .
                    </div>
                  </div>

                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── Guest Checkout Modal (for non-signed-in cart checkout) ──── */}
      <GuestCheckoutModal
        isOpen={showGuestCheckoutModal}
        onClose={() => setShowGuestCheckoutModal(false)}
        checkoutSource="guest_cart"
        items={selectedItemsList.map(item => ({
          productId: item.productId,
          productTitle: item.product?.title || 'Timepiece',
          productModelNo: item.product?.modelNo || 'N/A',
          productThumbnail: getItemImage(item),
          colorVariant: item.colorVariant,
          quantity: item.quantity,
          price: item.product?.price || 0,
        }))}
        appliedCoupon={appliedCoupon}
        onCouponChange={(nextCoupon) => {
          setAppliedCoupon(nextCoupon);
          setCouponInput(nextCoupon ? nextCoupon.code : '');
          setCouponError(null);
        }}
        onLoginClick={() => setShowGuestCheckoutModal(false)}
        onOrderSuccess={() => {
          clearCart();
          setAppliedCoupon(null);
          setCouponInput('');
          setCouponError(null);
          // Keep modal open so step 4 success popup (ref code + copy button + PDF receipt) is displayed to guest
        }}
      />

    </>
  );
}
