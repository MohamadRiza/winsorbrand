'use client';

import { useEffect, useState, useMemo, useCallback } from 'react';
import toast from 'react-hot-toast';
import PermissionGate from '@/components/Admin/PermissionGate';
import WinsorLoader from '@/components/WinsorLoader';

interface LeadItem {
  productId: string;
  productTitle: string;
  productModelNo?: string;
  productThumbnail?: string;
  colorVariant?: string;
  quantity: number;
  price: number;
}

interface LinkedOrderInfo {
  orderRef: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  finalTotal?: number;
}

interface CheckoutLeadRecord {
  _id: string;
  sessionId: string;
  source: 'buy_now_guest' | 'buy_now_member' | 'cart_guest' | 'cart_member';
  stage: 'delivery_form' | 'review' | 'payment' | 'payment_initiated' | 'order_placed';
  customer: {
    name: string;
    email: string;
    mobileCode: string;
    mobile: string;
    fullPhone: string;
    address: string;
    city: string;
    postalCode: string;
    country: string;
  };
  items: LeadItem[];
  subtotal: number;
  couponCode: string | null;
  discountAmount: number;
  finalTotal: number;
  paymentMethod: 'card' | 'koko' | 'bank_transfer' | null;
  orderRef: string | null;
  pageUrl: string;
  isCompleted: boolean;
  completedAt: string | null;
  completedBy: string | null;
  expiresAt?: string | null;
  isPurchased: boolean;
  linkedOrder: LinkedOrderInfo | null;
  createdAt: string;
  updatedAt: string;
}

const SOURCE_LABELS: Record<CheckoutLeadRecord['source'], string> = {
  buy_now_guest: 'Buy Now · Guest',
  buy_now_member: 'Buy Now · Member',
  cart_guest: 'Cart · Guest',
  cart_member: 'Cart · Member',
};

const PAY_METHOD_LABELS: Record<string, string> = {
  card: 'Payments.lk',
  koko: 'Koko BNPL',
  bank_transfer: 'Bank Transfer',
};

function getOutcomeMeta(lead: CheckoutLeadRecord): {
  label: string;
  bg: string;
  text: string;
  border: string;
} {
  if (lead.linkedOrder?.paymentStatus === 'paid') {
    return {
      label: 'Purchased · Paid',
      bg: 'bg-emerald-50',
      text: 'text-emerald-800',
      border: 'border-emerald-200',
    };
  }
  if (lead.stage === 'order_placed' || (lead.linkedOrder?.paymentMethod === 'bank_transfer' && lead.linkedOrder?.status !== 'cancelled')) {
    return {
      label: 'Order Placed · Bank Transfer',
      bg: 'bg-emerald-50',
      text: 'text-emerald-800',
      border: 'border-emerald-200',
    };
  }
  if (lead.stage === 'payment_initiated') {
    const payState = lead.linkedOrder?.paymentStatus;
    if (payState === 'failed') {
      return {
        label: 'Payment Failed',
        bg: 'bg-rose-50',
        text: 'text-rose-800',
        border: 'border-rose-200',
      };
    }
    if (payState === 'cancelled' || lead.linkedOrder?.status === 'cancelled') {
      return {
        label: 'Payment Cancelled',
        bg: 'bg-rose-50',
        text: 'text-rose-800',
        border: 'border-rose-200',
      };
    }
    return {
      label: 'Abandoned at Gateway',
      bg: 'bg-orange-50',
      text: 'text-orange-800',
      border: 'border-orange-200',
    };
  }
  if (lead.stage === 'payment') {
    return {
      label: 'Abandoned · Payment Step',
      bg: 'bg-amber-50',
      text: 'text-amber-800',
      border: 'border-amber-200',
    };
  }
  if (lead.stage === 'review') {
    return {
      label: 'Abandoned · Review Step',
      bg: 'bg-amber-50',
      text: 'text-amber-800',
      border: 'border-amber-200',
    };
  }
  return {
    label: 'Abandoned · Delivery Form',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
  };
}

function buildWhatsAppUrl(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const COMPLETED_RETENTION_DAYS = 30;
const UNCOMPLETED_RETENTION_DAYS = 60;

function getRetentionMeta(lead: CheckoutLeadRecord): {
  dateLabel: string;
  daysLeft: number;
  isExpiringSoon: boolean;
} {
  let expiryMs: number;
  if (lead.expiresAt && !Number.isNaN(new Date(lead.expiresAt).getTime())) {
    expiryMs = new Date(lead.expiresAt).getTime();
  } else if (lead.isCompleted) {
    const base = lead.completedAt || lead.updatedAt || lead.createdAt;
    expiryMs = new Date(base).getTime() + COMPLETED_RETENTION_DAYS * DAY_MS;
  } else {
    expiryMs = new Date(lead.createdAt).getTime() + UNCOMPLETED_RETENTION_DAYS * DAY_MS;
  }

  const expiryDate = new Date(expiryMs);
  const diffMs = expiryMs - Date.now();
  const daysLeft = Math.max(0, Math.ceil(diffMs / DAY_MS));
  const dateLabel = expiryDate.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return {
    dateLabel,
    daysLeft,
    isExpiringSoon: daysLeft <= 5,
  };
}

export default function AdminCheckoutLeadsPage() {
  const [leads, setLeads] = useState<CheckoutLeadRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'uncompleted' | 'completed' | 'abandoned' | 'purchased'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | CheckoutLeadRecord['source']>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchLeads = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch('/api/admin/checkout-leads', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setLeads(data.data || []);
      } else {
        toast.error(data.error || 'Failed to load checkout leads');
      }
    } catch {
      toast.error('Network error loading checkout leads');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  const handleToggleCompleted = async (lead: CheckoutLeadRecord) => {
    const nextValue = !lead.isCompleted;

    // Protect admin from accidentally reverting a >60-day-old completed lead to uncompleted
    if (!nextValue && lead.createdAt) {
      const ageDays = (Date.now() - new Date(lead.createdAt).getTime()) / DAY_MS;
      if (ageDays >= UNCOMPLETED_RETENTION_DAYS) {
        const confirmed = window.confirm(
          'This lead was captured over 60 days ago. Marking it Uncompleted makes it eligible for automatic deletion under the 60-day uncompleted rule. Continue?'
        );
        if (!confirmed) return;
      }
    }

    setTogglingId(lead._id);

    const nowMs = Date.now();
    const optimisticExpiresAt = nextValue
      ? new Date(nowMs + COMPLETED_RETENTION_DAYS * DAY_MS).toISOString()
      : new Date(new Date(lead.createdAt).getTime() + UNCOMPLETED_RETENTION_DAYS * DAY_MS).toISOString();

    // Optimistic UI update
    setLeads(prev =>
      prev.map(item =>
        item._id === lead._id
          ? {
              ...item,
              isCompleted: nextValue,
              completedAt: nextValue ? new Date(nowMs).toISOString() : null,
              expiresAt: optimisticExpiresAt,
            }
          : item
      )
    );

    try {
      const res = await fetch('/api/admin/checkout-leads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ leadId: lead._id, isCompleted: nextValue }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.data) {
        setLeads(prev =>
          prev.map(item =>
            item._id === lead._id
              ? {
                  ...item,
                  isCompleted: data.data.isCompleted,
                  completedAt: data.data.completedAt,
                  completedBy: data.data.completedBy,
                  expiresAt: data.data.expiresAt ?? item.expiresAt,
                }
              : item
          )
        );
        toast.success(
          nextValue
            ? 'Marked as Completed (auto-deletes in 30 days)'
            : 'Marked as Uncompleted (kept up to 60 days from capture)'
        );
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('winsor:admin-refresh-stats'));
        }
      } else {
        toast.error(data.error || 'Failed to update status');
        fetchLeads(true);
      }
    } catch {
      toast.error('Network error updating status');
      fetchLeads(true);
    } finally {
      setTogglingId(null);
    }
  };

  // Summary counts
  const totalCount = leads.length;
  const completedCount = leads.filter(l => l.isCompleted).length;
  const uncompletedCount = totalCount - completedCount;
  const purchasedCount = leads.filter(l => l.isPurchased).length;
  const abandonedCount = totalCount - purchasedCount;

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter(lead => {
      if (statusFilter === 'uncompleted' && lead.isCompleted) return false;
      if (statusFilter === 'completed' && !lead.isCompleted) return false;
      if (statusFilter === 'abandoned' && lead.isPurchased) return false;
      if (statusFilter === 'purchased' && !lead.isPurchased) return false;
      if (sourceFilter !== 'all' && lead.source !== sourceFilter) return false;

      if (!q) return true;
      const c = lead.customer || ({} as CheckoutLeadRecord['customer']);
      const itemsText = (lead.items || [])
        .map(i => `${i.productTitle} ${i.productModelNo || ''} ${i.colorVariant || ''}`)
        .join(' ')
        .toLowerCase();

      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.fullPhone || '').toLowerCase().includes(q) ||
        (c.mobile || '').toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (lead.orderRef || '').toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [leads, statusFilter, sourceFilter, searchQuery]);

  return (
    <PermissionGate permissions={['orders_read', 'orders_manage']} mode="any">
      <div
        className="min-h-screen font-['Jost'] text-[#1a1209] p-4 sm:p-8"
        style={{
          backgroundImage: `linear-gradient(rgba(250, 247, 240, 0.93), rgba(250, 247, 240, 0.93)), url('/hero_bg_marble.jpg')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundAttachment: 'fixed',
        }}
      >
        <div className="max-w-7xl mx-auto space-y-6">
          {/* ── Page Header ── */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#8B6914]/20 pb-5">
            <div>
              <h1 className="font-['Cormorant_Garamond'] text-3xl font-semibold text-[#8B6914] tracking-wide uppercase">
                Checkout Leads &amp; Abandoned Checkouts
              </h1>
              <p className="text-sm text-[#1a1209]/65 mt-0.5">
                Read-only customer details auto-captured from Buy Now &amp; Cart (abandoned, payment failed/cancelled, and completed). Mark leads completed after follow-up.
              </p>
            </div>
            <button
              type="button"
              onClick={() => fetchLeads(true)}
              disabled={refreshing}
              className="self-start sm:self-center px-4 py-2.5 bg-[#1a1209] hover:bg-[#8B6914] text-[#faf7f0] text-xs font-bold uppercase tracking-wider rounded-xl transition-all shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <svg
                className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>

          {/* ── Auto-Retention Policy Notice ── */}
          <div className="bg-white/90 backdrop-blur-sm border border-[#8B6914]/25 rounded-2xl px-4 py-3 shadow-sm flex items-start sm:items-center gap-3 text-xs text-[#1a1209]/75">
            <svg className="w-4 h-4 text-[#8B6914] shrink-0 mt-0.5 sm:mt-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <p className="leading-relaxed">
              <strong className="text-[#1a1209] font-semibold">Auto-Cleanup Policy:</strong>{' '}
              Completed leads are automatically deleted <strong className="text-emerald-800">30 days</strong> after being marked completed.
              Uncompleted leads are kept for <strong className="text-amber-800">60 days (2 months)</strong> from capture before automatic deletion.
              Confirmed orders in <strong>Orders</strong> are never affected.
            </p>
          </div>

          {/* ── Metric Cards ── */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white/90 backdrop-blur-sm border border-[#8B6914]/20 rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-semibold tracking-wider text-[#8B6914] uppercase">Total Leads</p>
              <p className="font-mono text-3xl font-bold text-[#1a1209] mt-1 tabular-nums">{totalCount.toLocaleString()}</p>
            </div>
            <div className="bg-white/90 backdrop-blur-sm border border-amber-300/60 rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-semibold tracking-wider text-amber-800 uppercase">Uncompleted</p>
              <p className="font-mono text-3xl font-bold text-amber-700 mt-1 tabular-nums">{uncompletedCount.toLocaleString()}</p>
            </div>
            <div className="bg-white/90 backdrop-blur-sm border border-emerald-300/60 rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-semibold tracking-wider text-emerald-800 uppercase">Completed</p>
              <p className="font-mono text-3xl font-bold text-emerald-700 mt-1 tabular-nums">{completedCount.toLocaleString()}</p>
            </div>
            <div className="bg-white/90 backdrop-blur-sm border border-[#8B6914]/20 rounded-2xl p-4 shadow-sm">
              <p className="text-[11px] font-semibold tracking-wider text-[#8B6914] uppercase">Abandoned / Purchased</p>
              <p className="font-mono text-2xl font-bold text-[#1a1209] mt-1 tabular-nums">
                <span className="text-orange-700">{abandonedCount}</span>
                <span className="text-[#1a1209]/30 mx-1.5">/</span>
                <span className="text-emerald-700">{purchasedCount}</span>
              </p>
            </div>
          </div>

          {/* ── Search & Filter Toolbar ── */}
          <div className="bg-white/90 backdrop-blur-sm border border-[#1a1209]/10 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
              <div className="relative flex-1 max-w-lg">
                <svg className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#1a1209]/40 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  placeholder="Search by name, phone, email, address, city, watch, or order ref..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-xl text-sm text-[#1a1209] placeholder-[#1a1209]/40 focus:outline-none focus:border-[#8B6914]"
                />
              </div>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as any)}
                className="px-3.5 py-2.5 bg-[#fbf9f4] border border-[#1a1209]/15 rounded-xl text-xs font-semibold text-[#1a1209] focus:outline-none focus:border-[#8B6914]"
                aria-label="Filter by checkout source"
              >
                <option value="all">All Sources</option>
                <option value="buy_now_guest">Buy Now · Guest</option>
                <option value="buy_now_member">Buy Now · Member</option>
                <option value="cart_guest">Cart · Guest</option>
                <option value="cart_member">Cart · Member</option>
              </select>
            </div>

            <div className="flex bg-[#fbf9f4] border border-[#1a1209]/10 rounded-xl p-1 overflow-x-auto gap-1">
              {(
                [
                  { key: 'all', label: `All (${totalCount})` },
                  { key: 'uncompleted', label: `Uncompleted (${uncompletedCount})` },
                  { key: 'completed', label: `Completed (${completedCount})` },
                  { key: 'abandoned', label: `Abandoned (${abandonedCount})` },
                  { key: 'purchased', label: `Purchased (${purchasedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.key
                      ? 'bg-[#1a1209] text-white shadow-sm'
                      : 'text-[#1a1209]/65 hover:text-[#1a1209]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* ── Leads List ── */}
          {loading ? (
            <div className="min-h-[340px] flex items-center justify-center">
              <WinsorLoader label="Loading Checkout Leads…" />
            </div>
          ) : filteredLeads.length === 0 ? (
            <div className="bg-white/90 backdrop-blur-sm border border-dashed border-[#8B6914]/30 rounded-2xl p-14 text-center">
              <p className="text-base font-semibold text-[#1a1209]">No checkout leads found</p>
              <p className="text-xs text-[#1a1209]/55 mt-1">
                Customer details entered in Buy Now or Cart checkout will appear here automatically—even if they leave without completing payment.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredLeads.map((lead) => {
                const outcome = getOutcomeMeta(lead);
                const c = lead.customer || ({} as CheckoutLeadRecord['customer']);
                const phoneDisplay = c.fullPhone || [c.mobileCode, c.mobile].filter(Boolean).join(' ').trim();
                const waUrl = phoneDisplay ? buildWhatsAppUrl(phoneDisplay) : null;
                const addressParts = [c.address, c.city, c.postalCode, c.country].filter(Boolean);
                const isToggling = togglingId === lead._id;
                const retention = getRetentionMeta(lead);

                return (
                  <div
                    key={lead._id}
                    className={`bg-white/95 backdrop-blur-sm rounded-2xl p-5 sm:p-6 shadow-md border transition-all ${
                      lead.isCompleted
                        ? 'border-emerald-300/70'
                        : 'border-[#8B6914]/25 hover:border-[#8B6914]/50'
                    }`}
                  >
                    {/* Top Row: Badges + Mark Completed / Uncompleted Action */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#1a1209]/10 pb-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold uppercase tracking-wider border ${
                            lead.isCompleted
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : 'bg-amber-50 text-amber-800 border-amber-300'
                          }`}
                        >
                          {lead.isCompleted ? 'Completed' : 'Uncompleted'}
                        </span>

                        <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold uppercase tracking-wider border ${outcome.bg} ${outcome.text} ${outcome.border}`}>
                          {outcome.label}
                        </span>

                        <span className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold uppercase tracking-wider bg-[#faf7f0] text-[#8B6914] border border-[#8B6914]/25">
                          {SOURCE_LABELS[lead.source] || lead.source}
                        </span>

                        {lead.paymentMethod && (
                          <span className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-[#1a1209]/5 text-[#1a1209]/80 border border-[#1a1209]/10">
                            {PAY_METHOD_LABELS[lead.paymentMethod] || lead.paymentMethod}
                          </span>
                        )}

                        {lead.orderRef && (
                          <span className="px-2.5 py-1 rounded-full text-[10.5px] font-mono font-bold bg-[#1a1209] text-[#f3e3b8]">
                            Ref: {lead.orderRef}
                          </span>
                        )}
                      </div>

                      {/* ONLY allowed action: Mark Completed / Mark Uncompleted */}
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => handleToggleCompleted(lead)}
                        className={`self-start md:self-center px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center gap-2 ${
                          lead.isCompleted
                            ? 'bg-white border border-amber-400 text-amber-800 hover:bg-amber-50'
                            : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                        }`}
                      >
                        {lead.isCompleted ? (
                          <>
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                            </svg>
                            Mark Uncompleted
                          </>
                        ) : (
                          <>
                            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                            </svg>
                            Mark Completed
                          </>
                        )}
                      </button>
                    </div>

                    {/* Body Grid: Customer Info (Left) + Items & Totals (Right) */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-4">
                      {/* Customer Details */}
                      <div className="lg:col-span-6 bg-[#faf7f0]/80 border border-[#8B6914]/15 rounded-xl p-4 space-y-2.5">
                        <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#8B6914]">
                          Customer Details
                        </p>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div>
                            <span className="text-[#1a1209]/50 block text-[10px] uppercase font-semibold">Full Name</span>
                            <span className="font-bold text-sm text-[#1a1209]">{c.name || 'Not entered'}</span>
                          </div>

                          <div>
                            <span className="text-[#1a1209]/50 block text-[10px] uppercase font-semibold">Mobile Number</span>
                            {phoneDisplay ? (
                              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                <a href={`tel:${phoneDisplay.replace(/\s+/g, '')}`} className="font-mono font-bold text-[#1a1209] hover:text-[#8B6914] underline">
                                  {phoneDisplay}
                                </a>
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold uppercase tracking-wider"
                                  >
                                    WhatsApp
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-[#1a1209]/45 italic">Not entered</span>
                            )}
                          </div>

                          <div className="sm:col-span-2">
                            <span className="text-[#1a1209]/50 block text-[10px] uppercase font-semibold">Email Address</span>
                            {c.email ? (
                              <a href={`mailto:${c.email}`} className="font-semibold text-[#1a1209] hover:text-[#8B6914] underline break-all">
                                {c.email}
                              </a>
                            ) : (
                              <span className="text-[#1a1209]/45 italic">Not entered</span>
                            )}
                          </div>

                          <div className="sm:col-span-2">
                            <span className="text-[#1a1209]/50 block text-[10px] uppercase font-semibold">Delivery Address</span>
                            {addressParts.length > 0 ? (
                              <span className="font-medium text-[#1a1209] leading-relaxed">{addressParts.join(', ')}</span>
                            ) : (
                              <span className="text-[#1a1209]/45 italic">Not entered yet</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Products & Totals */}
                      <div className="lg:col-span-6 bg-[#faf7f0]/80 border border-[#8B6914]/15 rounded-xl p-4 flex flex-col justify-between gap-3">
                        <div className="space-y-2.5">
                          <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#8B6914]">
                            Selected Timepieces ({lead.items?.reduce((acc, i) => acc + (i.quantity || 1), 0) || 0})
                          </p>
                          {lead.items && lead.items.length > 0 ? (
                            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                              {lead.items.map((item, idx) => (
                                <div key={idx} className="flex items-center gap-3 bg-white border border-[#1a1209]/10 rounded-lg p-2">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={item.productThumbnail || '/winsor_hero_backgroundremoved.webp'}
                                    alt={item.productTitle}
                                    className="w-11 h-11 rounded-lg object-contain bg-[#faf7f0] border border-[#1a1209]/10 shrink-0"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-bold text-[#1a1209] truncate">{item.productTitle}</p>
                                    <p className="text-[11px] text-[#1a1209]/60">
                                      {item.productModelNo ? `Model: ${item.productModelNo}` : ''}
                                      {item.colorVariant ? ` · ${item.colorVariant}` : ''}
                                      {` · Qty ${item.quantity}`}
                                    </p>
                                  </div>
                                  <div className="text-xs font-mono font-bold text-[#1a1209] shrink-0">
                                    LKR {((item.price || 0) * (item.quantity || 1)).toLocaleString()}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-[#1a1209]/45 italic">No item snapshot</p>
                          )}
                        </div>

                        <div className="border-t border-[#8B6914]/15 pt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="space-x-2">
                            {lead.couponCode && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 text-[#8B6914] font-mono font-bold text-[10.5px]">
                                Coupon: {lead.couponCode} (-LKR {(lead.discountAmount || 0).toLocaleString()})
                              </span>
                            )}
                          </div>
                          <div className="font-mono font-bold text-sm text-[#1a1209]">
                            Total: LKR {(lead.finalTotal || lead.subtotal || 0).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer Meta */}
                    <div className="mt-3 pt-3 border-t border-[#1a1209]/5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#1a1209]/55">
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          Captured:{' '}
                          <strong className="font-mono text-[#1a1209]/75">
                            {new Date(lead.createdAt).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </strong>
                        </span>
                        <span>
                          Last Updated:{' '}
                          <strong className="font-mono text-[#1a1209]/75">
                            {new Date(lead.updatedAt).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </strong>
                        </span>
                        {lead.pageUrl && (
                          <span className="font-mono text-[#8B6914]">Page: {lead.pageUrl}</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {lead.isCompleted && lead.completedAt && (
                          <span className="text-emerald-700 font-semibold">
                            Completed{lead.completedBy ? ` by ${lead.completedBy}` : ''} on{' '}
                            {new Date(lead.completedAt).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold border ${
                            retention.isExpiringSoon
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-[#faf7f0] text-[#1a1209]/70 border-[#8B6914]/20'
                          }`}
                        >
                          Auto-deletes: {retention.dateLabel} ({retention.daysLeft === 0 ? 'today' : `${retention.daysLeft}d left`})
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </PermissionGate>
  );
}
