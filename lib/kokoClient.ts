/**
 * Client-side helper to securely validate and auto-submit Koko's signed POST form
 * directly from the customer's browser to Koko's hosted BNPL gateway.
 */
export function isTrustedKokoCheckoutUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    return (
      (parsed.hostname === 'qaapi.paykoko.com' ||
        parsed.hostname === 'prodapi.paykoko.com' ||
        parsed.hostname === 'devapi.paykoko.com') &&
      parsed.pathname === '/api/merchants/orderCreate'
    );
  } catch {
    return false;
  }
}

export function submitKokoCheckoutForm(actionUrl: string, fields: Record<string, string>): void {
  if (typeof document === 'undefined') {
    throw new Error('Koko checkout redirect requires a browser environment.');
  }
  if (!isTrustedKokoCheckoutUrl(actionUrl)) {
    throw new Error('Unexpected Koko payment gateway URL.');
  }

  const form = document.createElement('form');
  form.method = 'POST';
  form.action = actionUrl;
  form.style.display = 'none';

  for (const [key, value] of Object.entries(fields || {})) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = key;
    input.value = String(value ?? '');
    form.appendChild(input);
  }

  document.body.appendChild(form);
  form.submit();
}
