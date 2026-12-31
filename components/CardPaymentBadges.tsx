'use client';

/**
 * Compact luxury payment-methods strip shown at the bottom of product cards across
 * Collections, Accessories, New Arrivals, Gents, Ladies, Sports, Limited Edition, and Gifts.
 *
 * Uses local static vector/WebP official logos from /public/payments/ so the browser
 * caches all 3 assets once across an entire 50-card catalog grid with 0 CLS.
 */
export default function CardPaymentBadges() {
  return (
    <div
      className="wn-card-pay-bar"
      aria-label="Accepted payment methods: Koko Buy Now Pay Later, Payments.lk instant online payment, and Nations Trust Bank direct transfer"
    >
      <span
        className="wn-card-pay-item"
        title="Koko — Buy Now, Pay Later (3 interest-free installments)"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/payments/koko-logo.webp"
          alt="Koko Buy Now Pay Later"
          width={39}
          height={12}
          loading="lazy"
          decoding="async"
          className="wn-card-pay-logo wn-card-pay-logo-koko"
        />
      </span>

      <span className="wn-card-pay-sep" aria-hidden="true" />

      <span
        className="wn-card-pay-item"
        title="Payments.lk — Pay Now (Instant Card & QR)"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/payments/payments-lk-logo.svg"
          alt="Payments.lk"
          width={66}
          height={10}
          loading="lazy"
          decoding="async"
          className="wn-card-pay-logo wn-card-pay-logo-plk"
        />
      </span>

      <span className="wn-card-pay-sep" aria-hidden="true" />

      <span
        className="wn-card-pay-item"
        title="Nations Trust Bank (NTB) — Direct Bank Transfer"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/payments/ntb-logo.svg"
          alt="Nations Trust Bank"
          width={81}
          height={10}
          loading="lazy"
          decoding="async"
          className="wn-card-pay-logo wn-card-pay-logo-ntb"
        />
      </span>
    </div>
  );
}
