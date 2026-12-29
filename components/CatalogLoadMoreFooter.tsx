'use client';

import React from 'react';

interface CatalogLoadMoreFooterProps {
  loadedCount: number;
  totalCount: number;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  itemLabel?: string;
}

export default function CatalogLoadMoreFooter({
  loadedCount,
  totalCount,
  hasMore,
  loadingMore,
  onLoadMore,
  sentinelRef,
  itemLabel = 'timepieces',
}: CatalogLoadMoreFooterProps) {
  if (loadedCount === 0) return null;

  return (
    <div ref={sentinelRef} style={{ marginTop: '36px', textAlign: 'center', minHeight: '24px' }}>
      {hasMore ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
          <p
            style={{
              margin: 0,
              fontSize: '12px',
              letterSpacing: '0.08em',
              color: 'rgba(20,20,20,0.55)',
              textTransform: 'uppercase',
            }}
          >
            Showing {loadedCount} of {totalCount} {itemLabel}
          </p>
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            style={{
              padding: '12px 28px',
              borderRadius: '6px',
              border: '1px solid rgba(20,20,20,0.18)',
              background: loadingMore ? '#f3f1ec' : '#141414',
              color: loadingMore ? '#666666' : '#ffffff',
              fontSize: '11px',
              fontWeight: 600,
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              cursor: loadingMore ? 'wait' : 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            {loadingMore ? `Loading more ${itemLabel}...` : `Load More ${itemLabel}`}
          </button>
        </div>
      ) : totalCount > 50 ? (
        <p
          style={{
            margin: 0,
            fontSize: '11.5px',
            letterSpacing: '0.1em',
            color: 'rgba(20,20,20,0.45)',
            textTransform: 'uppercase',
          }}
        >
          All {loadedCount} {itemLabel} loaded
        </p>
      ) : null}
    </div>
  );
}
