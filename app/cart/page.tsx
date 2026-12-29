'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useUser, useAuth, SignInButton } from '@clerk/nextjs';
import { useCart, CartItem } from '@/app/context/CartContext';
import { useCurrency } from '@/app/context/CurrencyContext';
import toast from 'react-hot-toast';
import GuestCheckoutModal from '@/components/Checkout/GuestCheckoutModal';
import CheckoutCouponBox from '@/components/Checkout/CheckoutCouponBox';
import CartRecommendations from '@/components/Cart/CartRecommendations';
import { IProduct } from '@/types';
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
  const { cartItems, loading: cartLoading, addToCart, updateQuantity, removeFromCart, clearCart } = useCart();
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
  const effectiveFinalTotal = appliedCoupon ? selectedFinalTotal : selectedSubtotal;
  const kokoInstallmentAmount = Math.round((effectiveFinalTotal / 3) * 100) / 100;

  const handleRemoveSelected = () => {
    if (selectedItemsList.length === 0) return;
    const count = selectedItemsList.length;
    selectedItemsList.forEach(item => {
      removeFromCart(item.productId, item.colorVariant);
    });
    toast.success(`Removed ${count} selected item${count > 1 ? 's' : ''} from bag`);
  };

  const handleQuickAddRecommendation = (prod: IProduct) => {
    if (!prod._id) return;
    const defaultVariant = prod.colorVariants?.[0]?.colorName || '';
    addToCart(prod._id, 1, defaultVariant, prod);
  };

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
          background-color: #F7F6F2;
          min-height: 100vh;
          padding: 132px 4% 96px;
          font-family: 'Jost', sans-serif;
          color: #141414;
        }

        .cart-wrapper {
          max-width: 1280px;
          margin: 0 auto;
        }

        /* HEADER BLOCK + 3-STEP CHECKOUT PROGRESS */
        .cart-header-section {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 16px 24px;
          padding-bottom: 20px;
          margin-bottom: 22px;
          border-bottom: 1px solid rgba(20, 16, 10, 0.08);
        }

        .cart-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-family: 'Jost', sans-serif;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: #8B6914;
          margin-bottom: 6px;
        }

        .cart-eyebrow::before {
          content: '';
          width: 22px;
          height: 1.5px;
          background: #8B6914;
          display: inline-block;
        }

        .cart-title-row {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }

        .cart-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: clamp(32px, 3.8vw, 42px);
          font-weight: 500;
          letter-spacing: 0.02em;
          color: #141414;
          margin: 0;
          line-height: 1.08;
        }

        .cart-count-pill {
          display: inline-flex;
          align-items: center;
          padding: 4px 11px;
          border-radius: 999px;
          background: rgba(139, 105, 20, 0.12);
          border: 1px solid rgba(139, 105, 20, 0.28);
          color: #7A5C10;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .cart-subtitle {
          font-family: 'Jost', sans-serif;
          font-size: 13px;
          color: rgba(20, 20, 20, 0.58);
          letter-spacing: 0.01em;
          margin: 6px 0 0;
        }

        /* 3-STEP JOURNEY STRIP (Desktop) */
        .cart-progress-steps {
          display: flex;
          align-items: center;
          gap: 10px;
          background: #FFFFFF;
          border: 1px solid rgba(20, 16, 10, 0.08);
          border-radius: 999px;
          padding: 7px 16px;
          box-shadow: 0 2px 10px rgba(20, 16, 10, 0.03);
        }

        .cart-pstep {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          font-size: 11.5px;
          font-weight: 500;
          color: rgba(20, 20, 20, 0.45);
          white-space: nowrap;
        }

        .cart-pstep.active {
          color: #141414;
          font-weight: 700;
        }

        .cart-pstep-num {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 10.5px;
          font-weight: 700;
          background: rgba(20, 20, 20, 0.08);
          color: rgba(20, 20, 20, 0.5);
        }

        .cart-pstep.active .cart-pstep-num {
          background: linear-gradient(135deg, #A9863D 0%, #8B6914 100%);
          color: #FFFFFF;
          box-shadow: 0 2px 8px rgba(139, 105, 20, 0.3);
        }

        .cart-pstep-sep {
          width: 20px;
          height: 1px;
          background: rgba(20, 20, 20, 0.14);
        }

        .cart-continue-link {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.12em;
          text-transform: uppercase;
          color: #7A5C10;
          text-decoration: none;
          padding: 9px 15px;
          border: 1px solid rgba(139, 105, 20, 0.3);
          border-radius: 999px;
          background: #FFFFFF;
          transition: all 0.22s ease;
          white-space: nowrap;
        }

        .cart-continue-link:hover {
          background: #FAF5E8;
          border-color: #8B6914;
          transform: translateX(2px);
        }

        /* FREE SHIPPING + COMPLIMENTARY GIFT PERKS BANNER */
        .cart-perks-bar {
          background: #FFFFFF;
          border: 1px solid rgba(139, 105, 20, 0.18);
          border-radius: 14px;
          padding: 13px 18px;
          margin-bottom: 16px;
          box-shadow: 0 4px 16px rgba(20, 16, 10, 0.03);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .cart-perks-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px 20px;
          flex-wrap: wrap;
        }

        .cart-perk-chip {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          font-size: 12.5px;
          color: #141414;
          font-weight: 500;
        }

        .cart-perk-check {
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: rgba(21, 128, 61, 0.12);
          color: #15803D;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .cart-perk-gift-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 4px 12px 4px 5px;
          border-radius: 999px;
          background: linear-gradient(135deg, #FFFDF7 0%, #FAF1DC 100%);
          border: 1px solid rgba(139, 105, 20, 0.3);
          font-size: 11.5px;
          font-weight: 600;
          color: #6B5010;
        }

        .cart-perk-gift-thumb {
          width: 26px;
          height: 26px;
          border-radius: 50%;
          object-fit: cover;
          border: 1px solid rgba(139, 105, 20, 0.3);
          flex-shrink: 0;
        }

        .cart-shipping-track {
          width: 100%;
          height: 4px;
          border-radius: 999px;
          background: rgba(21, 128, 61, 0.12);
          overflow: hidden;
        }

        .cart-shipping-fill {
          width: 100%;
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #16A34A 0%, #8B6914 100%);
        }

        /* LAYOUT GRID */
        .cart-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 416px;
          gap: 26px;
          align-items: flex-start;
        }

        /* LEFT BLOCK - ITEMS CONTAINER */
        .cart-items-panel {
          background: #FFFFFF;
          border-radius: 16px;
          border: 1px solid rgba(20, 16, 10, 0.08);
          box-shadow: 0 8px 28px rgba(20, 16, 10, 0.04);
          overflow: visible;
        }

        /* ALIEXPRESS-STYLE MASTER SELECT BAR */
        .select-all-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 15px 24px;
          background: linear-gradient(180deg, #FDFCF9 0%, #FAF8F3 100%);
          border-top-left-radius: 16px;
          border-top-right-radius: 16px;
          border-bottom: 1px solid rgba(20, 16, 10, 0.08);
          font-size: 13px;
          color: #141414;
          font-weight: 600;
        }

        .select-all-right {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .select-count-tag {
          font-size: 11px;
          color: #7A5C10;
          font-weight: 700;
          letter-spacing: 0.07em;
          text-transform: uppercase;
        }

        .remove-selected-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 5px 10px;
          border-radius: 6px;
          border: 1px solid rgba(220, 38, 38, 0.25);
          background: #FFFFFF;
          color: #B91C1C;
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .remove-selected-btn:hover {
          background: #FEF2F2;
          border-color: #DC2626;
        }

        /* PREMIUM CHECKBOX SYSTEM */
        .custom-checkbox {
          width: 21px;
          height: 21px;
          border: 1.6px solid rgba(139, 105, 20, 0.42);
          border-radius: 6px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          background: #FFFFFF;
          transition: all 0.18s ease;
          flex-shrink: 0;
        }

        .custom-checkbox:hover {
          border-color: #8B6914;
          background: rgba(139, 105, 20, 0.06);
        }

        .custom-checkbox.checked {
          background: linear-gradient(135deg, #A9863D 0%, #8B6914 100%);
          border-color: #8B6914;
          box-shadow: 0 2px 6px rgba(139, 105, 20, 0.26);
        }

        /* AMAZON / ALIEXPRESS PRECISION ITEM CARD */
        .cart-item-card {
          display: grid;
          grid-template-columns: auto auto minmax(0, 1fr) auto;
          align-items: flex-start;
          gap: 20px;
          padding: 22px 24px;
          border-bottom: 1px solid rgba(20, 16, 10, 0.07);
          background-color: #FFFFFF;
          transition: background-color 0.2s ease, opacity 0.2s ease;
        }

        .cart-item-card.unchecked {
          opacity: 0.62;
          background-color: #FCFCFA;
        }

        .cart-item-card:last-child {
          border-bottom: none;
          border-bottom-left-radius: 16px;
          border-bottom-right-radius: 16px;
        }

        .cart-item-card:hover {
          background-color: #FEFDFB;
        }

        .cart-item-check-wrap {
          padding-top: 44px;
        }

        .cart-item-img-container {
          width: 116px;
          height: 116px;
          position: relative;
          border-radius: 12px;
          border: 1px solid rgba(139, 105, 20, 0.16);
          overflow: hidden;
          background-color: #FAF8F4;
          flex-shrink: 0;
          display: block;
          transition: all 0.25s ease;
        }

        .cart-item-img-container:hover {
          transform: scale(1.03);
          border-color: rgba(139, 105, 20, 0.42);
          box-shadow: 0 8px 20px rgba(139, 105, 20, 0.12);
        }

        .cart-item-img-container img {
          width: 100%;
          height: 100%;
          object-fit: contain;
          padding: 6px;
          box-sizing: border-box;
        }

        .cart-item-info {
          display: flex;
          flex-direction: column;
          gap: 7px;
          min-width: 0;
        }

        .item-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: 21px;
          font-weight: 600;
          color: #141414;
          margin: 0;
          line-height: 1.24;
          transition: color 0.18s;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
          overflow-wrap: anywhere;
        }

        .item-title:hover {
          color: #8B6914;
        }

        .item-meta-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 7px;
          font-size: 11.5px;
          color: rgba(20, 20, 20, 0.6);
        }

        .item-meta-pill {
          display: inline-flex;
          align-items: center;
          padding: 2.5px 8px;
          border-radius: 6px;
          background: #F7F6F2;
          border: 1px solid rgba(20, 16, 10, 0.08);
          font-size: 11px;
          font-weight: 500;
          color: #4A443A;
        }

        .item-variant-tag {
          display: inline-flex;
          align-items: center;
          padding: 2.5px 9px;
          border-radius: 6px;
          background: rgba(139, 105, 20, 0.1);
          border: 1px solid rgba(139, 105, 20, 0.22);
          font-size: 11px;
          color: #7A5C10;
          font-weight: 700;
          letter-spacing: 0.03em;
        }

        .item-stock-status {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 11.5px;
          color: #15803D;
          font-weight: 600;
        }

        .item-stock-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: #16A34A;
          display: inline-block;
        }

        .item-stock-status.sold-out {
          color: #B91C1C;
        }
        .item-stock-status.sold-out .item-stock-dot {
          background: #DC2626;
        }

        .item-delivery-note {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 11.5px;
          color: #5C5447;
        }

        /* MOBILE INLINE PRICE (hidden on desktop, shown cleanly next to qty on mobile) */
        .item-mobile-price-qty {
          display: none;
        }

        /* ACTIONS PANEL (Qty + Remove) */
        .item-actions-panel {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 14px;
          margin-top: 8px;
        }

        .qty-controller {
          display: inline-flex;
          align-items: center;
          border: 1.4px solid rgba(20, 16, 10, 0.15);
          border-radius: 999px;
          overflow: hidden;
          background: #FFFFFF;
          box-shadow: 0 1px 4px rgba(20, 16, 10, 0.04);
        }

        .qty-btn {
          width: 34px;
          height: 32px;
          border: none;
          background: transparent;
          cursor: pointer;
          font-size: 15px;
          color: #141414;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background 0.15s, color 0.15s;
          font-weight: 600;
        }

        .qty-btn:hover:not(:disabled) {
          background: rgba(139, 105, 20, 0.1);
          color: #8B6914;
        }

        .qty-btn:disabled {
          color: rgba(20, 20, 20, 0.22);
          cursor: not-allowed;
        }

        .qty-val {
          min-width: 32px;
          padding: 0 4px;
          text-align: center;
          font-size: 13px;
          font-weight: 700;
          color: #141414;
          border-left: 1px solid rgba(20, 16, 10, 0.08);
          border-right: 1px solid rgba(20, 16, 10, 0.08);
          font-variant-numeric: tabular-nums;
          line-height: 32px;
        }

        .text-action-btn {
          background: transparent;
          border: 1px solid transparent;
          border-radius: 999px;
          color: rgba(20, 20, 20, 0.52);
          cursor: pointer;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 600;
          transition: all 0.18s;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 6px 11px;
        }

        .text-action-btn:hover {
          color: #8B6914;
          background: rgba(139, 105, 20, 0.06);
        }

        .text-action-btn.delete:hover {
          color: #B91C1C;
          background: #FEF2F2;
          border-color: rgba(220, 38, 38, 0.18);
        }

        /* PRICING ALIGNMENT (Desktop Far Right — Amazon Style) */
        .item-price-column {
          text-align: right;
          min-width: 148px;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 4px;
          padding-top: 2px;
        }

        .item-price-total {
          font-size: 19px;
          font-weight: 700;
          color: #141414;
          letter-spacing: -0.01em;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }

        .item-price-unit {
          font-size: 11.5px;
          color: rgba(20, 20, 20, 0.48);
          font-variant-numeric: tabular-nums;
        }

        .item-koko-mini {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          margin-top: 2px;
          padding: 2px 7px;
          border-radius: 5px;
          background: rgba(91, 33, 182, 0.06);
          border: 1px solid rgba(91, 33, 182, 0.14);
          font-size: 10.5px;
          color: #5B21B6;
          font-weight: 600;
          white-space: nowrap;
        }

        /* RIGHT BLOCK - AMAZON-STYLE STICKY ORDER SUMMARY */
        .cart-summary-panel {
          background: #FFFFFF;
          border: 1px solid rgba(20, 16, 10, 0.08);
          border-top: 3px solid #8B6914;
          border-radius: 16px;
          padding: 26px 24px 24px;
          position: sticky;
          top: 108px;
          box-shadow: 0 12px 34px rgba(20, 16, 10, 0.055);
        }

        .summary-head-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          border-bottom: 1px solid rgba(20, 16, 10, 0.08);
          padding-bottom: 14px;
          margin-bottom: 18px;
        }

        .summary-title {
          font-family: 'Cormorant Garamond', serif;
          font-size: 26px;
          font-weight: 600;
          letter-spacing: 0.01em;
          margin: 0;
          color: #141414;
          line-height: 1.1;
        }

        .summary-count-badge {
          font-size: 11px;
          font-weight: 700;
          color: #7A5C10;
          background: #FAF5E8;
          border: 1px solid rgba(139, 105, 20, 0.25);
          border-radius: 999px;
          padding: 3px 10px;
        }

        .summary-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          font-size: 13.5px;
          color: rgba(20, 20, 20, 0.72);
          margin-bottom: 11px;
          font-variant-numeric: tabular-nums;
        }

        .shipping-free-pill {
          display: inline-flex;
          align-items: center;
          padding: 2px 8px;
          border-radius: 999px;
          background: rgba(21, 128, 61, 0.1);
          color: #15803D;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.06em;
        }

        .summary-total-box {
          margin-top: 14px;
          margin-bottom: 16px;
          padding: 14px 16px;
          border-radius: 12px;
          background: #FAF8F3;
          border: 1px solid rgba(139, 105, 20, 0.18);
        }

        .summary-total-line {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          gap: 12px;
        }

        .summary-total-label {
          font-size: 15px;
          font-weight: 700;
          color: #141414;
        }

        .summary-total-amount {
          font-size: 22px;
          font-weight: 700;
          color: #141414;
          font-variant-numeric: tabular-nums;
          letter-spacing: -0.01em;
        }

        .summary-savings-strip {
          margin-top: 8px;
          padding: 5px 10px;
          border-radius: 7px;
          background: rgba(21, 128, 61, 0.1);
          color: #15803D;
          font-size: 11.5px;
          font-weight: 700;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .summary-koko-strip {
          margin-top: 10px;
          padding-top: 10px;
          border-top: 1px dashed rgba(20, 16, 10, 0.1);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 11.5px;
          color: #4C1D95;
          font-weight: 500;
        }

        .summary-koko-tag {
          background: #5B21B6;
          color: #FFFFFF;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.08em;
          padding: 2px 7px;
          border-radius: 4px;
          text-transform: uppercase;
        }

        .checkout-action-btn {
          width: 100%;
          height: 50px;
          box-sizing: border-box;
          background: linear-gradient(135deg, #A9863D 0%, #8B6914 100%);
          color: #FFFFFF;
          border: 1px solid #8B6914;
          border-radius: 10px;
          padding: 0 20px;
          font-family: 'Jost', sans-serif;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          cursor: pointer;
          transition: all 0.22s cubic-bezier(0.4, 0, 0.2, 1);
          text-align: center;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          box-shadow: 0 8px 22px rgba(139, 105, 20, 0.26);
        }

        .checkout-action-btn:hover:not(:disabled) {
          background: linear-gradient(135deg, #8B6914 0%, #6E520E 100%);
          border-color: #6E520E;
          box-shadow: 0 10px 26px rgba(139, 105, 20, 0.36);
          transform: translateY(-1px);
        }

        .checkout-action-btn:disabled {
          background: rgba(139, 105, 20, 0.15);
          border-color: transparent;
          color: rgba(20, 20, 20, 0.36);
          cursor: not-allowed;
          box-shadow: none;
        }

        /* BUYER PROTECTION LIST */
        .buyer-protection-box {
          margin-top: 18px;
          padding: 13px 14px;
          border-radius: 10px;
          background: #FAF9F6;
          border: 1px solid rgba(20, 16, 10, 0.07);
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .bp-item {
          display: flex;
          align-items: center;
          gap: 9px;
          font-size: 11.5px;
          color: #4A443A;
          font-weight: 500;
        }

        /* MOBILE STICKY BOTTOM CHECKOUT DOCK (AliExpress / Amazon Style) */
        .mobile-sticky-checkout-dock {
          display: none;
        }

        /* GUARD BANNER BLOCKS INSIDE SIDEBAR */
        .guard-banner {
          border-radius: 10px;
          padding: 15px;
          margin-bottom: 16px;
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
            padding: 108px 18px 116px;
          }
          .cart-progress-steps {
            display: none;
          }
          .cart-grid {
            grid-template-columns: 1fr;
            gap: 18px;
          }
          .cart-summary-panel {
            position: static;
          }
          .mobile-sticky-checkout-dock {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            position: fixed;
            left: 0;
            right: 0;
            bottom: 0;
            z-index: 950;
            padding: 11px 16px calc(11px + env(safe-area-inset-bottom, 0px));
            background: rgba(255, 255, 255, 0.96);
            backdrop-filter: blur(14px);
            -webkit-backdrop-filter: blur(14px);
            border-top: 1px solid rgba(139, 105, 20, 0.22);
            box-shadow: 0 -8px 28px rgba(20, 16, 10, 0.11);
          }
          .msd-left {
            display: flex;
            align-items: center;
            gap: 10px;
            min-width: 0;
          }
          .msd-total-wrap {
            display: flex;
            flex-direction: column;
            min-width: 0;
          }
          .msd-total-label {
            font-size: 10.5px;
            font-weight: 600;
            color: #6B6356;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            line-height: 1.2;
          }
          .msd-total-val {
            font-size: 17px;
            font-weight: 700;
            color: #141414;
            font-variant-numeric: tabular-nums;
            line-height: 1.2;
            white-space: nowrap;
          }
          .msd-sub-badge {
            font-size: 10.5px;
            font-weight: 600;
            color: #15803D;
            line-height: 1.2;
          }
          .msd-cta-btn {
            height: 46px;
            padding: 0 22px;
            border-radius: 999px;
            border: none;
            background: linear-gradient(135deg, #A9863D 0%, #8B6914 100%);
            color: #FFFFFF;
            font-family: 'Jost', sans-serif;
            font-size: 12px;
            font-weight: 700;
            letter-spacing: 0.1em;
            text-transform: uppercase;
            cursor: pointer;
            white-space: nowrap;
            flex-shrink: 0;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 7px;
            box-shadow: 0 6px 18px rgba(139, 105, 20, 0.3);
            text-decoration: none;
          }
          .msd-cta-btn:disabled {
            background: rgba(139, 105, 20, 0.2);
            color: rgba(20, 20, 20, 0.4);
            box-shadow: none;
            cursor: not-allowed;
          }
        }

        /* ── Large Mobile / Native AliExpress-Amazon Card ≤ 768px ── */
        @media (max-width: 768px) {
          .cart-container {
            padding: 96px 12px 112px;
            overflow-x: hidden;
          }

          .cart-header-section {
            margin-bottom: 14px;
            padding-bottom: 14px;
            gap: 10px;
          }

          .cart-title {
            font-size: 28px;
          }

          .cart-continue-link {
            padding: 7px 12px;
            font-size: 10.5px;
          }

          .cart-perks-bar {
            padding: 11px 13px;
            border-radius: 12px;
            margin-bottom: 12px;
          }

          .cart-perk-chip {
            font-size: 11.5px;
          }

          .cart-perk-gift-pill {
            font-size: 11px;
            width: 100%;
            box-sizing: border-box;
          }

          .select-all-row {
            padding: 12px 14px;
            font-size: 12px;
          }

          /* ─────────────────────────────────────────────────
             NATIVE ALIEXPRESS / AMAZON MOBILE CARD:
             Row 1: [checkbox] [88px thumb] [title + pills + inline price & qty]
             ───────────────────────────────────────────────── */
          .cart-item-card {
            display: grid;
            grid-template-columns: 22px 88px minmax(0, 1fr);
            gap: 10px 12px;
            padding: 15px 13px;
            align-items: start;
          }

          .cart-item-check-wrap {
            padding-top: 34px;
          }

          .cart-item-img-container {
            width: 88px !important;
            height: 88px !important;
            border-radius: 10px;
          }

          /* Hide desktop right-hand pricing column; show sleek inline mobile price+qty bar */
          .item-price-column {
            display: none !important;
          }

          .item-actions-panel.desktop-only-actions {
            display: none !important;
          }

          .item-mobile-price-qty {
            display: flex;
            flex-direction: column;
            gap: 8px;
            margin-top: 4px;
          }

          .item-mobile-pq-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            flex-wrap: nowrap;
          }

          .item-mobile-price {
            font-size: 14.5px;
            font-weight: 700;
            color: #141414;
            font-variant-numeric: tabular-nums;
            white-space: nowrap;
          }

          .item-mobile-util-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding-top: 6px;
            border-top: 1px dashed rgba(20, 16, 10, 0.08);
          }

          .item-title {
            font-size: 16.5px;
            line-height: 1.24;
          }

          .item-meta-row {
            gap: 5px;
          }

          .item-meta-pill,
          .item-variant-tag {
            font-size: 10px;
            padding: 2px 6px;
          }

          .item-delivery-note {
            display: none;
          }

          .qty-btn {
            width: 26px;
            height: 26px;
            font-size: 13.5px;
          }

          .qty-val {
            min-width: 22px;
            line-height: 26px;
            font-size: 12px;
          }

          .cart-summary-panel {
            padding: 20px 16px;
            border-radius: 14px;
          }

          .summary-title {
            font-size: 22px;
          }

          .summary-total-amount {
            font-size: 20px;
          }

          .empty-cart-view {
            padding: 44px 20px 36px;
            margin: 12px 0 0;
          }
        }

        /* ── Very small phones ≤ 380px ── */
        @media (max-width: 380px) {
          .cart-container {
            padding: 88px 10px 110px;
          }

          .cart-item-card {
            grid-template-columns: 21px 76px minmax(0, 1fr);
            gap: 8px 10px;
            padding: 13px 11px;
          }

          .cart-item-img-container {
            width: 76px !important;
            height: 76px !important;
          }

          .item-title {
            font-size: 15px;
          }

          .msd-cta-btn {
            padding: 0 16px;
            font-size: 11px;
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
          /* Gifting trigger btn: crisp single-line pill on mobile */
          .gifting-trigger-btn {
            width: auto;
            justify-content: center;
            font-size: 10px;
            padding: 6px 10px;
            border-radius: 7px;
            white-space: nowrap;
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

                  {/* HIGH-VISIBILITY COUPON CODE CARD */}
                  <CheckoutCouponBox
                    value={couponInput}
                    onChange={(nextCode) => {
                      setCouponInput(nextCode);
                      if (couponError) setCouponError(null);
                    }}
                    onApply={handleApplyCoupon}
                    onRemove={handleRemoveCoupon}
                    appliedCoupon={appliedCoupon}
                    discountAmount={selectedDiscountAmount}
                    formatAmount={convertPrice}
                    loading={couponValidating}
                    error={couponError}
                    style={{ marginBottom: 14 }}
                  />

                  {/* ORDER TOTAL CARD */}
                  <div className="bnm-card" style={{ display: 'flex', flexDirection: 'column', gap: appliedCoupon ? 8 : 0 }}>
                    {appliedCoupon && (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: '#666666' }}>
                          <span>Subtotal</span>
                          <span>{convertPrice(selectedSubtotal)}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', color: '#15803d', fontWeight: 600 }}>
                          <span>Coupon ({appliedCoupon.code} · {appliedCoupon.discountPercent}%)</span>
                          <span>−{convertPrice(selectedDiscountAmount)}</span>
                        </div>
                        <div style={{ borderTop: '1px dashed rgba(20,20,20,0.1)', margin: '2px 0' }} />
                      </>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <div style={{ width: 38, height: 38, borderRadius: 8, background: 'rgba(139,105,20,0.09)', border: '1px solid rgba(139,105,20,0.16)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8B6914' }}>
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
                            <div style={{ fontSize: '11.5px', color: '#888888', textDecoration: 'line-through' }}>{convertPrice(selectedSubtotal)}</div>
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
              {/* PAGE HEADER + 3-STEP CHECKOUT PROGRESS */}
              <div className="cart-header-section">
                <div>
                  <div className="cart-eyebrow">Winsor Client Atelier</div>
                  <div className="cart-title-row">
                    <h1 className="cart-title">Shopping Bag</h1>
                    {cartItems.length > 0 && (
                      <span className="cart-count-pill">
                        {cartItems.reduce((sum, i) => sum + i.quantity, 0)}{' '}
                        {cartItems.reduce((sum, i) => sum + i.quantity, 0) === 1 ? 'Item' : 'Items'}
                      </span>
                    )}
                  </div>
                  <p className="cart-subtitle">
                    {cartItems.length === 0
                      ? 'Your personal selection awaits inside the Winsor boutique.'
                      : 'Review your curated pieces, apply any promo code, and check out securely.'}
                  </p>
                </div>

                {cartItems.length > 0 && (
                  <div className="cart-progress-steps" aria-label="Checkout progress">
                    <div className="cart-pstep active">
                      <span className="cart-pstep-num">1</span>
                      <span>Bag</span>
                    </div>
                    <span className="cart-pstep-sep" aria-hidden="true" />
                    <div className="cart-pstep">
                      <span className="cart-pstep-num">2</span>
                      <span>Review &amp; Delivery</span>
                    </div>
                    <span className="cart-pstep-sep" aria-hidden="true" />
                    <div className="cart-pstep">
                      <span className="cart-pstep-num">3</span>
                      <span>Payment</span>
                    </div>
                  </div>
                )}

                {cartItems.length > 0 && (
                  <Link href="/collections" className="cart-continue-link">
                    <span>Continue Shopping</span>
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
                      <span>1-Year International Warranty</span>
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

                  <CartRecommendations
                    excludeIds={[]}
                    convertPrice={convertPrice}
                    onQuickAdd={handleQuickAddRecommendation}
                  />
                </>
              ) : (
                /* CART LAYOUT GRID */
                <>
                <div className="cart-grid">

                  {/* Left Column: Free Shipping & Perks Bar + Items Panel */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0px', minWidth: 0 }}>

                    {/* Amazon-Style Free Shipping & Complimentary Gift Strip */}
                    <div className="cart-perks-bar">
                      <div className="cart-perks-row">
                        <div className="cart-perk-chip">
                          <span className="cart-perk-check" aria-hidden="true">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          </span>
                          <span>
                            Your order qualifies for <strong style={{ color: '#15803D' }}>FREE Insured Island-Wide Delivery</strong>
                          </span>
                        </div>
                        <div className="cart-perk-gift-pill">
                          <img
                            src="/promo-free-diary-pen.webp"
                            alt="Complimentary Winsor Diary and Pen"
                            className="cart-perk-gift-thumb"
                          />
                          <span>Free Winsor Diary &amp; Pen Included</span>
                        </div>
                      </div>
                      <div className="cart-shipping-track" aria-hidden="true">
                        <div className="cart-shipping-fill" />
                      </div>
                    </div>

                    <div className="cart-items-panel">

                      {/* AliExpress-Style Master Select All & Bulk Delete Bar */}
                      <div className="select-all-row" onClick={toggleSelectAll} style={{ cursor: 'pointer' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '11px' }}>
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
                          <span>Select All ({cartItems.length})</span>
                        </div>
                        <div className="select-all-right">
                          <span className="select-count-tag">
                            {selectedItemsList.length} of {cartItems.length} Selected
                          </span>
                          {selectedItemsList.length > 0 && (
                            <button
                              type="button"
                              className="remove-selected-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveSelected();
                              }}
                            >
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              </svg>
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Cart Items List */}
                      {cartItems.map(item => {
                        const itemKey = `${item.productId}-${item.colorVariant || ''}`;
                        const isChecked = !!selectedItems[itemKey];
                        const productPrice = item.product?.price || 0;
                        const productTotal = productPrice * item.quantity;
                        const itemKokoEach = Math.round((productTotal / 3) * 100) / 100;
                        const isProductSoldOut = item.product?.isSoldOut;

                        return (
                          <div key={itemKey} className={`cart-item-card${isChecked ? '' : ' unchecked'}`}>

                            {/* Row Checkbox */}
                            <div className="cart-item-check-wrap">
                              <button
                                type="button"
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
                            </div>

                            {/* Studio Image Frame */}
                            <Link
                              href={item.product ? getProductHref(item.product) : '/collections'}
                              className="cart-item-img-container"
                              aria-label={item.product?.title || 'View timepiece'}
                            >
                              {getItemImage(item) ? (
                                <img
                                  src={getItemImage(item)}
                                  alt={item.product?.title || 'Winsor product'}
                                />
                              ) : (
                                <div className="w-full h-full bg-[#1a1209]/5" />
                              )}
                            </Link>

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
                                {item.product?.modelNo && (
                                  <span className="item-meta-pill">Ref. {item.product.modelNo}</span>
                                )}
                                {item.colorVariant && (
                                  <span className="item-variant-tag">{item.colorVariant}</span>
                                )}
                                <span className={`item-stock-status ${isProductSoldOut ? 'sold-out' : ''}`}>
                                  <span className="item-stock-dot" aria-hidden="true" />
                                  {isProductSoldOut ? 'Sold Out' : 'In Stock'}
                                </span>
                              </div>

                              <div className="item-delivery-note">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <rect x="1" y="3" width="15" height="13" />
                                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                                  <circle cx="5.5" cy="18.5" r="2.5" />
                                  <circle cx="18.5" cy="18.5" r="2.5" />
                                </svg>
                                <span>Dispatches in 1–2 business days · Free Insured Delivery</span>
                              </div>

                              {/* MOBILE INLINE PRICE + QTY + REMOVE ROW (Native AliExpress / Amazon Style) */}
                              <div className="item-mobile-price-qty">
                                <div className="item-mobile-pq-top">
                                  <span className="item-mobile-price">{convertPrice(productTotal)}</span>
                                  <div className="qty-controller">
                                    <button
                                      type="button"
                                      onClick={() => updateQuantity(item.productId, item.quantity - 1, item.colorVariant)}
                                      disabled={item.quantity <= 1}
                                      className="qty-btn"
                                      aria-label="Decrease quantity"
                                    >
                                      −
                                    </button>
                                    <span className="qty-val">{item.quantity}</span>
                                    <button
                                      type="button"
                                      onClick={() => updateQuantity(item.productId, item.quantity + 1, item.colorVariant)}
                                      className="qty-btn"
                                      aria-label="Increase quantity"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                                <div className="item-mobile-util-row">
                                  <span style={{ fontSize: '10.5px', color: '#5B21B6', fontWeight: 600 }}>
                                    3 × {convertPrice(itemKokoEach)} via Koko
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => removeFromCart(item.productId, item.colorVariant)}
                                    className="text-action-btn delete"
                                    style={{ padding: '4px 8px', fontSize: '11px' }}
                                  >
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                      <polyline points="3 6 5 6 21 6" />
                                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                    </svg>
                                    Remove
                                  </button>
                                </div>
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

                              {/* Desktop Row Action Controls */}
                              <div className="item-actions-panel desktop-only-actions">
                                {/* Quantity Control Pill */}
                                <div className="qty-controller">
                                  <button
                                    type="button"
                                    onClick={() => updateQuantity(item.productId, item.quantity - 1, item.colorVariant)}
                                    disabled={item.quantity <= 1}
                                    className="qty-btn"
                                    aria-label="Decrease quantity"
                                  >
                                    −
                                  </button>
                                  <span className="qty-val">{item.quantity}</span>
                                  <button
                                    type="button"
                                    onClick={() => updateQuantity(item.productId, item.quantity + 1, item.colorVariant)}
                                    className="qty-btn"
                                    aria-label="Increase quantity"
                                  >
                                    +
                                  </button>
                                </div>

                                {/* Remove Link Button */}
                                <button
                                  type="button"
                                  onClick={() => removeFromCart(item.productId, item.colorVariant)}
                                  className="text-action-btn delete"
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="3 6 5 6 21 6" />
                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                  </svg>
                                  Remove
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
                                  {convertPrice(productPrice)} each
                                </span>
                              )}
                              <span className="item-koko-mini">
                                3 × {convertPrice(itemKokoEach)} Koko
                              </span>
                            </div>

                          </div>
                        );
                      })}

                    </div>
                  </div>

                  {/* Right Column: Amazon-Style Sticky Order Summary */}
                  <div className="cart-summary-panel">
                    <div className="summary-head-row">
                      <h3 className="summary-title">Order Summary</h3>
                      <span className="summary-count-badge">
                        {selectedCount} {selectedCount === 1 ? 'item' : 'items'}
                      </span>
                    </div>

                    <div className="summary-row">
                      <span>Subtotal ({selectedCount} {selectedCount === 1 ? 'item' : 'items'})</span>
                      <span style={{ fontWeight: 600, color: '#141414' }}>{convertPrice(selectedSubtotal)}</span>
                    </div>

                    <div className="summary-row">
                      <span>Insured Express Shipping</span>
                      <span className="shipping-free-pill">FREE</span>
                    </div>

                    <div className="summary-row">
                      <span>Duties &amp; Taxes</span>
                      <span style={{ color: 'rgba(26,18,9,0.55)', fontWeight: 500 }}>Included</span>
                    </div>

                    {appliedCoupon && (
                      <div className="summary-row" style={{ color: '#15803D', fontWeight: 600 }}>
                        <span>Promo ({appliedCoupon.code} · {appliedCoupon.discountPercent}%)</span>
                        <span>−{convertPrice(selectedDiscountAmount)}</span>
                      </div>
                    )}

                    {/* Highlighted Grand Total & Koko 3x Strip */}
                    <div className="summary-total-box">
                      <div className="summary-total-line">
                        <span className="summary-total-label">Order Total</span>
                        <div style={{ textAlign: 'right' }}>
                          {appliedCoupon && (
                            <div style={{ fontSize: '12px', color: '#888888', textDecoration: 'line-through', fontVariantNumeric: 'tabular-nums' }}>
                              {convertPrice(selectedSubtotal)}
                            </div>
                          )}
                          <span className="summary-total-amount">
                            {convertPrice(effectiveFinalTotal)}
                          </span>
                        </div>
                      </div>

                      {appliedCoupon && selectedDiscountAmount > 0 && (
                        <div className="summary-savings-strip">
                          <span>Total Savings Applied</span>
                          <span>−{convertPrice(selectedDiscountAmount)}</span>
                        </div>
                      )}

                      {effectiveFinalTotal > 0 && (
                        <div className="summary-koko-strip">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span className="summary-koko-tag">Koko</span>
                            <span>3 interest-free payments</span>
                          </span>
                          <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                            {convertPrice(kokoInstallmentAmount)}/mo
                          </strong>
                        </div>
                      )}
                    </div>

                    {/* ── HIGH-VISIBILITY COUPON CODE SECTION (Available to Guests & Signed-In Customers) ── */}
                    <CheckoutCouponBox
                      value={couponInput}
                      onChange={(nextCode) => {
                        setCouponInput(nextCode);
                        if (couponError) setCouponError(null);
                      }}
                      onApply={handleApplyCoupon}
                      onRemove={handleRemoveCoupon}
                      appliedCoupon={appliedCoupon}
                      discountAmount={selectedDiscountAmount}
                      formatAmount={convertPrice}
                      loading={couponValidating}
                      error={couponError}
                      style={{ marginBottom: 18 }}
                    />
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
                        <Link href="/profile" className="checkout-action-btn" style={{ fontSize: '11px', height: '42px', borderRadius: '8px', textDecoration: 'none' }}>
                          Complete Shipping Info
                        </Link>
                      </div>
                    )}

                    {/* CHECKOUT PROMPT CTA */}
                    <button
                      type="button"
                      onClick={handleCheckoutClick}
                      disabled={selectedItemsList.length === 0 || (isSignedIn && !isProfileComplete)}
                      className="checkout-action-btn"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                      {selectedItemsList.length === 0
                        ? 'Select Timepieces'
                        : (isSignedIn && !isProfileComplete)
                          ? 'Complete Shipping Info'
                          : `Proceed to Checkout (${selectedCount}) →`}
                    </button>

                    {/* Winsor Buyer Protection Assurances */}
                    <div className="buyer-protection-box">
                      <div className="bp-item">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" style={{ flexShrink: 0 }}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>
                        <span>1-Year International Warranty &amp; Authenticity</span>
                      </div>
                      <div className="bp-item">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" style={{ flexShrink: 0 }}><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" /></svg>
                        <span>14-Day Hassle-Free Exchange &amp; Returns</span>
                      </div>
                      <div className="bp-item">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B6914" strokeWidth="2" style={{ flexShrink: 0 }}><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                        <span>256-Bit Encrypted Payments · Card, Koko &amp; Bank</span>
                      </div>
                    </div>

                    {/* Secure Checkout details */}
                    <div className="security-badges" style={{ marginTop: '16px', paddingTop: '16px' }}>
                      <div className="security-badge-title">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                        <span>Accepted Payment Methods</span>
                      </div>
                      <div className="payment-logo-row" style={{ flexWrap: 'wrap', gap: '8px' }}>
                        <img
                          src="https://cdn.jsdelivr.net/gh/datatrans/payment-logos@master/assets/cards/visa.svg"
                          alt="Visa"
                          className="payment-logo"
                          style={{ width: '38px', height: '24px', display: 'block', objectFit: 'contain' }}
                        />
                        <img
                          src="https://cdn.jsdelivr.net/gh/datatrans/payment-logos@master/assets/cards/mastercard.svg"
                          alt="Mastercard"
                          className="payment-logo"
                          style={{ width: '38px', height: '24px', display: 'block', objectFit: 'contain' }}
                        />
                        <img
                          src="https://cdn.jsdelivr.net/gh/aaronfagan/svg-credit-card-payment-icons@master/flat/amex.svg"
                          alt="American Express"
                          className="payment-logo"
                          style={{ width: '38px', height: '24px', display: 'block', objectFit: 'contain' }}
                        />
                        <span style={{ display: 'inline-flex', alignItems: 'center', height: '24px', padding: '0 8px', borderRadius: '4px', background: '#5B21B6', color: '#FFFFFF', fontSize: '9.5px', fontWeight: 800, letterSpacing: '0.07em' }}>
                          KOKO
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', height: '24px', padding: '0 8px', borderRadius: '4px', background: '#FAF8F3', border: '1px solid rgba(139,105,20,0.28)', color: '#7A5C10', fontSize: '9.5px', fontWeight: 700, letterSpacing: '0.04em' }}>
                          BANK
                        </span>
                      </div>
                    </div>

                    {/* Legal Policy Links Notice */}
                    <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid rgba(20,20,20,0.06)', fontSize: '11px', color: 'rgba(20,20,20,0.55)', textAlign: 'center', lineHeight: '1.6' }}>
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

                {/* Amazon / AliExpress Cross-Sell Shelf */}
                <CartRecommendations
                  excludeIds={cartItems.map(i => i.productId)}
                  convertPrice={convertPrice}
                  onQuickAdd={handleQuickAddRecommendation}
                />

                {/* AliExpress / Amazon Sticky Mobile Bottom Checkout Dock */}
                {!showConfirmModal && !showGuestCheckoutModal && !activeGiftKey && (
                  <div className="mobile-sticky-checkout-dock" role="region" aria-label="Quick checkout bar">
                    <div className="msd-left">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        className={`custom-checkbox ${allSelected ? 'checked' : ''}`}
                        aria-label="Toggle select all items"
                      >
                        {allSelected && (
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        )}
                      </button>
                      <div className="msd-total-wrap">
                        <span className="msd-total-label">Total ({selectedCount})</span>
                        <span className="msd-total-val">{convertPrice(effectiveFinalTotal)}</span>
                        <span className="msd-sub-badge">
                          {appliedCoupon && selectedDiscountAmount > 0
                            ? `Saved ${convertPrice(selectedDiscountAmount)}`
                            : 'Free Insured Delivery'}
                        </span>
                      </div>
                    </div>

                    {isSignedIn && !profileLoading && !isProfileComplete ? (
                      <Link href="/profile" className="msd-cta-btn">
                        Complete Info →
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCheckoutClick}
                        disabled={selectedItemsList.length === 0}
                        className="msd-cta-btn"
                      >
                        {selectedItemsList.length === 0
                          ? 'Select Items'
                          : `Checkout (${selectedCount}) →`}
                      </button>
                    )}
                  </div>
                )}
                </>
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
