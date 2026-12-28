/**
 * Shared phone number and postal code sanitizers/validators used across
 * Guest Checkout, Customer Profile, and backend APIs.
 *
 * Handles pasting full international numbers (e.g. "+94771234567", "+94 77 123 4567",
 * "0094771234567", "94771234567", "0771234567", "+44 7911 123456", "+1 (415) 555-0192")
 * as well as international alphanumeric postal codes (e.g. "00100", "SW1A 1AA", "M5V 3L9").
 */

export const KNOWN_DIAL_CODES = [
  '+971',
  '+974',
  '+966',
  '+960',
  '+852',
  '+94',
  '+44',
  '+61',
  '+62',
  '+91',
  '+65',
  '+60',
  '+49',
  '+33',
  '+39',
  '+81',
  '+82',
  '+86',
  '+64',
  '+41',
  '+7',
  '+1',
] as const;

export function isSriLankaDialCode(dialCode?: string): boolean {
  const cleaned = String(dialCode || '').replace(/[^\d+]/g, '');
  return cleaned === '+94' || cleaned === '94';
}

export function getMaxMobileDigits(dialCode?: string): number {
  // Sri Lankan local numbers (without leading 0) are 9 digits (e.g. 771234567).
  // International local numbers allow up to 13 digits (keeps "+XXX <digits>" <= 18 chars,
  // safely within the backend MOBILE_REGEX {6,20} limit).
  return isSriLankaDialCode(dialCode) ? 9 : 13;
}

export interface SanitizedPhoneResult {
  mobile: string;
  detectedDialCode?: string;
}

export function sanitizePhoneInput(
  rawValue: string,
  currentDialCode = '+94',
  allowedDialCodes: readonly string[] = KNOWN_DIAL_CODES
): SanitizedPhoneResult {
  const raw = String(rawValue || '').trim();
  if (!raw) return { mobile: '' };

  const sortedCodes = Array.from(new Set(allowedDialCodes))
    .map((c) => c.trim())
    .filter((c) => /^\+\d{1,4}$/.test(c))
    .sort((a, b) => b.length - a.length); // longest prefix match first

  // 1. Explicit international prefix ("+..." or "00...")
  const hasPlusPrefix = raw.startsWith('+');
  const hasDoubleZeroPrefix = !hasPlusPrefix && /^00\d/.test(raw.replace(/[\s\-()]/g, ''));

  if (hasPlusPrefix || hasDoubleZeroPrefix) {
    const allDigits = raw.replace(/\D/g, '');
    const intlDigits = hasDoubleZeroPrefix ? allDigits.slice(2) : allDigits;

    for (const dial of sortedCodes) {
      const codeDigits = dial.slice(1);
      if (intlDigits.startsWith(codeDigits)) {
        const remainder = intlDigits.slice(codeDigits.length).replace(/^0+/, '');
        // Only switch/strip when there is a realistic local subscriber number (>= 6 digits)
        if (remainder.length >= 6) {
          const maxLen = getMaxMobileDigits(dial);
          return {
            mobile: remainder.slice(0, maxLen),
            detectedDialCode: dial,
          };
        }
      }
    }
  }

  // 2. Digits-only processing with current selected dial code
  const digits = raw.replace(/\D/g, '');
  if (!digits) return { mobile: '' };

  const currentCodeDigits = String(currentDialCode || '+94').replace(/\D/g, '');
  const maxLocal = getMaxMobileDigits(currentDialCode);

  // 2a. Sri Lanka special handling:
  // No valid local Sri Lankan number starts with "94" (mobile is 7X, landlines are 11/2X/3X/4X/5X/6X/81/91).
  // If the customer pastes or finishes typing "94771234567" (11 digits) or "940771234567" (12 digits),
  // automatically strip the leading "94" (and any extra leading 0) so the full 9-digit local number stays intact!
  if (isSriLankaDialCode(currentDialCode) && digits.startsWith('94')) {
    const after94 = digits.slice(2).replace(/^0+/, '');
    if (after94.length >= 9) {
      return { mobile: after94.slice(0, 9) };
    }
    // While typing "94771234567" one character at a time, allow up to 11 digits before snapping
    if (digits.length <= 11) {
      return { mobile: digits };
    }
  }

  // 2b. Non-LK country where user pasted "<countryCode><localNumber>" without "+"
  // (e.g. "447911123456", "919876543210", "14155550192")
  if (
    !isSriLankaDialCode(currentDialCode) &&
    currentCodeDigits &&
    digits.startsWith(currentCodeDigits) &&
    digits.length > 10
  ) {
    const afterCode = digits.slice(currentCodeDigits.length).replace(/^0+/, '');
    if (afterCode.length >= 6 && afterCode.length <= maxLocal) {
      return { mobile: afterCode };
    }
  }

  // 2c. Standard local number (strip leading 0s, e.g. "0771234567" -> "771234567")
  const localDigits = digits.replace(/^0+/, '').slice(0, maxLocal);
  return { mobile: localDigits };
}

export function validateMobileNumber(mobile: string, dialCode = '+94'): string | null {
  const trimmed = String(mobile || '').trim();
  const maxDigits = getMaxMobileDigits(dialCode);

  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return 'Valid mobile number is required';
  }
  if (isSriLankaDialCode(dialCode)) {
    if (trimmed.length < 6 || trimmed.length > 9) {
      return 'Valid Sri Lankan mobile number required (9 digits, e.g. 771234567)';
    }
    return null;
  }
  if (trimmed.length < 6 || trimmed.length > maxDigits) {
    return `Valid mobile number required (6–${maxDigits} digits)`;
  }
  return null;
}

export function sanitizePostalCodeInput(rawValue: string, maxLen = 15): string {
  return String(rawValue || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, '')
    .replace(/\s{2,}/g, ' ')
    .slice(0, maxLen);
}

export function isValidPostalCode(value: string): boolean {
  const trimmed = String(value || '').trim();
  return (
    trimmed.length >= 2 &&
    trimmed.length <= 15 &&
    /^[A-Za-z0-9][A-Za-z0-9\s-]{1,14}$/.test(trimmed)
  );
}
