/**
 * Seasonal storefront effects scheduling helpers.
 *
 * December snowfall window:
 *   Starts: December 1st at 12:01 AM (00:01:00) local time
 *   Ends:   January 1st at 12:00 AM (00:00:00) local time (runs through Dec 31 23:59:59)
 */

const MAX_TIMEOUT_MS = 2_147_483_647; // Max safe 32-bit signed int for setTimeout (~24.8 days)

/**
 * Returns true if the given date/time falls within the December snowfall window:
 * December 1st 00:01:00 (12:01 AM) through December 31st 23:59:59.999.
 */
export function isDecemberSnowfallActive(now: Date = new Date()): boolean {
  if (now.getMonth() !== 11) {
    return false;
  }

  // On December 1st, hold off during the first minute (00:00:00 – 00:00:59)
  // so snowfall begins precisely at 12:01 AM (00:01:00).
  if (now.getDate() === 1 && now.getHours() === 0 && now.getMinutes() < 1) {
    return false;
  }

  return true;
}

/**
 * Returns milliseconds until the next start or end boundary of the December snowfall window,
 * clamped to MAX_TIMEOUT_MS so a single timer can safely re-evaluate live state transitions
 * (e.g., Nov 30 23:59 -> Dec 1 00:01 AM, or Dec 31 23:59 -> Jan 1 00:00 AM).
 */
export function getMsUntilNextSnowfallTransition(now: Date = new Date()): number {
  const year = now.getFullYear();

  if (isDecemberSnowfallActive(now)) {
    // Active now -> ends at Jan 1st 00:00:00 of next year
    const endOfDecember = new Date(year + 1, 0, 1, 0, 0, 0, 0);
    return Math.min(Math.max(1000, endOfDecember.getTime() - now.getTime() + 50), MAX_TIMEOUT_MS);
  }

  // Inactive now -> next start is Dec 1st 00:01:00 of current year
  const dec1Start = new Date(year, 11, 1, 0, 1, 0, 0);
  const diff = dec1Start.getTime() - now.getTime();
  if (diff > 0) {
    return Math.min(Math.max(1000, diff + 50), MAX_TIMEOUT_MS);
  }

  // Fallback (should not happen since if >= dec1Start in Dec it's active)
  const nextYearStart = new Date(year + 1, 11, 1, 0, 1, 0, 0);
  return Math.min(Math.max(1000, nextYearStart.getTime() - now.getTime() + 50), MAX_TIMEOUT_MS);
}
