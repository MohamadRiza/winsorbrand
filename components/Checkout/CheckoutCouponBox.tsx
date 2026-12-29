'use client';

import React, { useRef } from 'react';
import { ClientCouponResult, normalizeCouponInput } from '@/lib/couponClient';

export interface CheckoutCouponBoxProps {
  value: string;
  onChange: (nextCode: string) => void;
  onApply: () => void;
  onRemove: () => void;
  appliedCoupon: ClientCouponResult | null;
  discountAmount: number;
  formatAmount?: (amountLkr: number) => string;
  loading?: boolean;
  error?: string | null;
  compact?: boolean;
  style?: React.CSSProperties;
}

export default function CheckoutCouponBox({
  value,
  onChange,
  onApply,
  onRemove,
  appliedCoupon,
  discountAmount,
  formatAmount,
  loading = false,
  error = null,
  compact = false,
  style,
}: CheckoutCouponBoxProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasCode = Boolean(value.trim());
  const savingsLabel = formatAmount
    ? formatAmount(discountAmount)
    : `LKR ${discountAmount.toLocaleString()}`;

  const handleActionClick = () => {
    if (loading) return;
    if (!hasCode) {
      inputRef.current?.focus();
      onApply();
      return;
    }
    onApply();
  };

  return (
    <div
      className={`ccb-wrap${compact ? ' ccb-compact' : ''}${appliedCoupon ? ' ccb-applied' : ''}`}
      style={style}
    >
      <style>{`
        .ccb-wrap {
          border-radius: 13px;
          background: linear-gradient(135deg, #FFFDF7 0%, #FAF2DF 100%);
          border: 1.5px solid rgba(139, 105, 20, 0.44);
          box-shadow: 0 6px 18px rgba(139, 105, 20, 0.11), inset 0 1px 0 rgba(255, 255, 255, 0.85);
          padding: 14px 16px;
          position: relative;
          overflow: hidden;
          box-sizing: border-box;
          width: 100%;
        }
        .ccb-wrap::before {
          content: '';
          position: absolute;
          left: 0;
          top: 0;
          bottom: 0;
          width: 4px;
          background: linear-gradient(180deg, #B59247 0%, #8B6914 100%);
        }
        .ccb-wrap.ccb-compact {
          padding: 12px 14px;
        }
        .ccb-wrap.ccb-applied {
          background: linear-gradient(135deg, #F3FBF6 0%, #E7F6EC 100%);
          border-color: rgba(21, 128, 61, 0.42);
          box-shadow: 0 4px 14px rgba(21, 128, 61, 0.1);
        }
        .ccb-wrap.ccb-applied::before {
          background: linear-gradient(180deg, #22C55E 0%, #15803D 100%);
        }

        .ccb-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
        }
        .ccb-head-left {
          display: flex;
          align-items: center;
          gap: 9px;
          min-width: 0;
        }
        .ccb-icon-badge {
          width: 28px;
          height: 28px;
          border-radius: 8px;
          background: linear-gradient(135deg, #A9863D 0%, #8B6914 100%);
          color: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          box-shadow: 0 3px 8px rgba(139, 105, 20, 0.28);
        }
        .ccb-title {
          font-family: 'Jost', sans-serif;
          font-size: 13px;
          font-weight: 700;
          color: #1A140A;
          letter-spacing: 0.01em;
          line-height: 1.25;
        }
        .ccb-subtitle {
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          color: #6B5A3E;
          line-height: 1.3;
          margin-top: 1px;
        }
        .ccb-pill {
          font-family: 'Jost', sans-serif;
          font-size: 9.5px;
          font-weight: 700;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: #7A5C10;
          background: rgba(139, 105, 20, 0.13);
          border: 1px solid rgba(139, 105, 20, 0.3);
          border-radius: 999px;
          padding: 3px 9px;
          white-space: nowrap;
          flex-shrink: 0;
        }

        .ccb-row {
          display: flex;
          align-items: stretch;
          gap: 8px;
          width: 100%;
        }
        .ccb-input-wrap {
          position: relative;
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: center;
        }
        .ccb-input {
          width: 100%;
          height: 44px;
          box-sizing: border-box;
          padding: 0 12px;
          border-radius: 9px;
          border: 1.5px solid rgba(139, 105, 20, 0.42);
          background: #ffffff;
          color: #141414;
          font-family: 'Jost', sans-serif;
          font-size: 14px;
          font-weight: 600;
          letter-spacing: 0.08em;
          outline: none;
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
          -webkit-appearance: none;
        }
        .ccb-input.ccb-has-clear {
          padding-right: 34px;
        }
        .ccb-input::placeholder {
          color: #7D6E57;
          font-size: 13.5px;
          font-weight: 500;
          letter-spacing: 0.02em;
        }
        .ccb-input:focus {
          border-color: #8B6914;
          box-shadow: 0 0 0 3px rgba(139, 105, 20, 0.18);
        }
        .ccb-input.ccb-input-error {
          border-color: #DC2626;
          box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.12);
        }

        .ccb-clear-btn {
          position: absolute;
          right: 8px;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          border: none;
          background: rgba(20, 20, 20, 0.08);
          color: #444444;
          font-size: 13px;
          line-height: 1;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .ccb-clear-btn:hover {
          background: rgba(20, 20, 20, 0.16);
          color: #141414;
        }

        .ccb-apply-btn {
          height: 44px;
          min-width: 94px;
          padding: 0 18px;
          border-radius: 9px;
          border: none;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 700;
          letter-spacing: 0.11em;
          text-transform: uppercase;
          cursor: pointer;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          transition: transform 0.16s ease, box-shadow 0.2s ease, background 0.2s ease;
          background: #1F1B16;
          color: #ffffff;
          box-shadow: 0 3px 10px rgba(20, 16, 10, 0.16);
        }
        .ccb-apply-btn.ccb-ready {
          background: linear-gradient(135deg, #A9863D 0%, #8B6914 100%);
          color: #ffffff;
          box-shadow: 0 5px 14px rgba(139, 105, 20, 0.32);
        }
        .ccb-apply-btn:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 6px 16px rgba(139, 105, 20, 0.36);
        }
        .ccb-apply-btn:active:not(:disabled) {
          transform: translateY(0);
        }
        .ccb-apply-btn:disabled {
          opacity: 0.68;
          cursor: wait;
        }

        .ccb-error {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-top: 8px;
          padding: 7px 10px;
          border-radius: 7px;
          background: #FEF2F2;
          border: 1px solid rgba(220, 38, 38, 0.24);
          color: #B91C1C;
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 500;
          line-height: 1.35;
        }

        .ccb-applied-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        .ccb-applied-left {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .ccb-check-circle {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          background: #15803D;
          color: #ffffff;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          box-shadow: 0 3px 8px rgba(21, 128, 61, 0.26);
        }
        .ccb-applied-code {
          font-family: 'Jost', sans-serif;
          font-size: 13px;
          font-weight: 700;
          color: #14532D;
          letter-spacing: 0.06em;
          overflow-wrap: anywhere;
        }
        .ccb-applied-savings {
          font-family: 'Jost', sans-serif;
          font-size: 11.5px;
          font-weight: 600;
          color: #15803D;
          margin-top: 1px;
        }
        .ccb-remove-btn {
          min-height: 34px;
          padding: 6px 12px;
          border-radius: 7px;
          border: 1px solid rgba(220, 38, 38, 0.34);
          background: #ffffff;
          color: #B91C1C;
          font-family: 'Jost', sans-serif;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.04em;
          cursor: pointer;
          flex-shrink: 0;
          transition: background 0.16s ease, border-color 0.16s ease;
        }
        .ccb-remove-btn:hover {
          background: #FEF2F2;
          border-color: #DC2626;
        }

        @keyframes ccb-spin {
          to { transform: rotate(360deg); }
        }
        .ccb-spinner {
          width: 14px;
          height: 14px;
          border: 2px solid rgba(255, 255, 255, 0.35);
          border-top-color: #ffffff;
          border-radius: 50%;
          animation: ccb-spin 0.7s linear infinite;
        }

        @media (max-width: 520px) {
          .ccb-wrap {
            padding: 13px 13px 13px 15px;
          }
          .ccb-input {
            font-size: 16px;
            height: 44px;
            padding: 0 11px;
          }
          .ccb-input.ccb-has-clear {
            padding-right: 32px;
          }
          .ccb-input::placeholder {
            font-size: 13.5px;
          }
          .ccb-apply-btn {
            min-width: 82px;
            padding: 0 14px;
            font-size: 11px;
          }
          .ccb-pill {
            display: none;
          }
          .ccb-applied-code {
            font-size: 12.5px;
          }
        }
        @media (max-width: 340px) {
          .ccb-row {
            flex-direction: column;
          }
          .ccb-apply-btn {
            width: 100%;
          }
        }
      `}</style>

      {!appliedCoupon ? (
        <>
          <div className="ccb-head">
            <div className="ccb-head-left">
              <div className="ccb-icon-badge" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                  <line x1="7" y1="7" x2="7.01" y2="7" />
                </svg>
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="ccb-title">Have a Coupon Code?</div>
                <div className="ccb-subtitle">Apply for instant savings on your order</div>
              </div>
            </div>
            <span className="ccb-pill">Promo Code</span>
          </div>

          <div className="ccb-row">
            <div className="ccb-input-wrap">
              <input
                ref={inputRef}
                type="text"
                className={`ccb-input${hasCode ? ' ccb-has-clear' : ''}${error ? ' ccb-input-error' : ''}`}
                placeholder="Enter promo code"
                aria-label="Coupon or promo code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={value}
                maxLength={24}
                onChange={(e) => onChange(normalizeCouponInput(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleActionClick();
                  }
                }}
              />
              {hasCode && !loading && (
                <button
                  type="button"
                  className="ccb-clear-btn"
                  aria-label="Clear coupon input"
                  onClick={() => {
                    onChange('');
                    inputRef.current?.focus();
                  }}
                >
                  ×
                </button>
              )}
            </div>

            <button
              type="button"
              className={`ccb-apply-btn${hasCode ? ' ccb-ready' : ''}`}
              onClick={handleActionClick}
              disabled={loading}
            >
              {loading ? <span className="ccb-spinner" aria-hidden="true" /> : 'Apply'}
            </button>
          </div>

          {error && (
            <div className="ccb-error" role="alert">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ flexShrink: 0 }}>
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{error}</span>
            </div>
          )}
        </>
      ) : (
        <div className="ccb-applied-row">
          <div className="ccb-applied-left">
            <div className="ccb-check-circle" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="ccb-applied-code">
                {appliedCoupon.code} · <span style={{ whiteSpace: 'nowrap' }}>{appliedCoupon.discountPercent}% OFF</span>
              </div>
              <div className="ccb-applied-savings">
                Discount applied — You save {savingsLabel}
              </div>
            </div>
          </div>
          <button type="button" className="ccb-remove-btn" onClick={onRemove}>
            Remove
          </button>
        </div>
      )}
    </div>
  );
}
