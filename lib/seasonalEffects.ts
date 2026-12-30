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

/**
 * New Year Navbar celebration window:
 *   Starts: December 31st at 00:00:00 (12:00 AM) local time
 *   Ends:   January 6th at 00:00:00 (runs through all of January 5th until 23:59:59.999)
 */
export function isNewYearCelebrationActive(now: Date = new Date()): boolean {
  const month = now.getMonth(); // 0 = Jan, 11 = Dec
  const day = now.getDate();

  // December 31st (all day)
  if (month === 11 && day === 31) {
    return true;
  }

  // January 1st through January 5th (inclusive, all day)
  if (month === 0 && day >= 1 && day <= 5) {
    return true;
  }

  return false;
}

/**
 * Automatically resolves the celebrated New Year number:
 * - On December 31, 2026 -> returns 2027 (welcoming the incoming year)
 * - On January 1–5, 2027 -> returns 2027
 * - Works automatically for every future year (2028, 2029, ...).
 */
export function getNewYearCelebrationYear(now: Date = new Date()): number {
  const month = now.getMonth();
  const year = now.getFullYear();
  // In December (e.g. Dec 31 or preview in Dec), celebrate next year; otherwise current year
  return month === 11 ? year + 1 : year;
}

/**
 * Returns milliseconds until the next start (Dec 31 00:00) or end (Jan 6 00:00) boundary
 * of the New Year celebration window, clamped to MAX_TIMEOUT_MS for safe live transitions.
 */
export function getMsUntilNextNewYearTransition(now: Date = new Date()): number {
  const year = now.getFullYear();
  const month = now.getMonth();

  if (isNewYearCelebrationActive(now)) {
    // Active on Dec 31 -> ends Jan 6 of next year; active on Jan 1..5 -> ends Jan 6 of current year
    const endDate =
      month === 11
        ? new Date(year + 1, 0, 6, 0, 0, 0, 0)
        : new Date(year, 0, 6, 0, 0, 0, 0);
    return Math.min(Math.max(1000, endDate.getTime() - now.getTime() + 50), MAX_TIMEOUT_MS);
  }

  // Inactive -> next start is Dec 31 00:00:00 of the current year
  const dec31Start = new Date(year, 11, 31, 0, 0, 0, 0);
  const diff = dec31Start.getTime() - now.getTime();
  if (diff > 0) {
    return Math.min(Math.max(1000, diff + 50), MAX_TIMEOUT_MS);
  }

  const nextYearDec31 = new Date(year + 1, 11, 31, 0, 0, 0, 0);
  return Math.min(Math.max(1000, nextYearDec31.getTime() - now.getTime() + 50), MAX_TIMEOUT_MS);
}
