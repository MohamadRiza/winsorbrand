import crypto from 'node:crypto';
import https from 'node:https';
import jwt from 'jsonwebtoken';
import type { CheckoutSource } from '@/types';
import { sanitizeInternalReturnPath } from '@/lib/paymentsLk';

if (typeof window !== 'undefined') {
  throw new Error('lib/koko must only be imported on the server.');
}

export type KokoMode = 'qa' | 'live';

const KOKO_HOSTS: Record<KokoMode, string> = {
  qa: 'qaapi.paykoko.com',
  live: 'prodapi.paykoko.com',
};

const KOKO_TIMEOUT_MS = 15_000;

export interface KokoConfig {
  mode: KokoMode;
  merchantId: string;
  apiKey: string;
  publicKey: string;
  privateKey: string;
  pluginName: string;
  pluginVersion: string;
  orderCreateUrl: string;
  orderViewUrl: string;
}

export class KokoApiError extends Error {
  status: number;
  code: string;

  constructor(params: { status: number; message: string; code?: string }) {
    super(params.message);
    this.name = 'KokoApiError';
    this.status = params.status;
    this.code = params.code || 'KOKO_ERROR';
  }
}

/**
 * Normalize PEM keys stored in .env files (handles literal `\n`, CRLF, quotes, or unwrapped base64).
 */
export function normalizePemKey(raw: string, defaultHeader: 'PUBLIC KEY' | 'RSA PRIVATE KEY' | 'PRIVATE KEY'): string {
  let cleaned = (raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!cleaned) return '';

  if (cleaned.includes('-----BEGIN ')) {
    const match = cleaned.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]+?)-----END \1-----/);
    if (match) {
      const label = match[1];
      const base64Body = match[2].replace(/\s+/g, '');
      const wrapped = base64Body.match(/.{1,64}/g)?.join('\n') || base64Body;
      return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----`;
    }
    return cleaned;
  }

  const base64Only = cleaned.replace(/\s+/g, '');
  const wrapped = base64Only.match(/.{1,64}/g)?.join('\n') || base64Only;
  return `-----BEGIN ${defaultHeader}-----\n${wrapped}\n-----END ${defaultHeader}-----`;
}

export function getKokoConfig(): KokoConfig {
  const rawMode = (process.env.KOKO_MODE || 'qa').trim().toLowerCase();
  const mode: KokoMode = rawMode === 'live' || rawMode === 'prod' || rawMode === 'production' ? 'live' : 'qa';

  const merchantId = (process.env.KOKO_MERCHANT_ID || '').trim();
  const apiKey = (process.env.KOKO_API_KEY || '').trim();
  const publicKey = normalizePemKey(process.env.KOKO_PUBLIC_KEY || '', 'PUBLIC KEY');
  const privateKey = normalizePemKey(process.env.KOKO_PRIVATE_KEY || '', 'RSA PRIVATE KEY');
  const pluginName = (process.env.KOKO_PLUGIN_NAME || 'customapi').trim() || 'customapi';
  const pluginVersion = (process.env.KOKO_PLUGIN_VERSION || '1').trim() || '1';

  if (!merchantId || !apiKey || !publicKey || !privateKey) {
    throw new KokoApiError({
      status: 500,
      code: 'KOKO_NOT_CONFIGURED',
      message: 'Koko payment gateway credentials are not configured on the server.',
    });
  }

  const host = KOKO_HOSTS[mode];
  return {
    mode,
    merchantId,
    apiKey,
    publicKey,
    privateKey,
    pluginName,
    pluginVersion,
    orderCreateUrl: `https://${host}/api/merchants/orderCreate`,
    orderViewUrl: `https://${host}/api/merchants/orderView`,
  };
}

export function getKokoModeSafe(): KokoMode {
  const rawMode = (process.env.KOKO_MODE || 'qa').trim().toLowerCase();
  return rawMode === 'live' || rawMode === 'prod' || rawMode === 'production' ? 'live' : 'qa';
}

export function isTrustedKokoActionUrl(rawUrl: unknown): rawUrl is string {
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

/**
 * Sign a Koko request dataString with the merchant RSA Private Key (SHA-256, base64).
 */
export function signKokoDataString(dataString: string, privateKeyPem?: string): string {
  const key = privateKeyPem || getKokoConfig().privateKey;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(dataString, 'utf8');
  signer.end();
  return signer.sign(key, 'base64');
}

/**
 * Verify a Koko callback / orderView signature using Koko's RSA Public Key (SHA-256).
 * Checks both `orderId + trnId + status + desc` and `orderId + trnId + status` (when desc is empty/omitted).
 */
export function verifyKokoCallbackSignature(params: {
  orderId: string;
  trnId: string;
  status: string;
  desc?: string | null;
  signature: string | null | undefined;
  publicKeyPem?: string;
}): boolean {
  const sigRaw = (params.signature || '').trim();
  if (!sigRaw) return false;

  const pubKey = params.publicKeyPem || getKokoConfig().publicKey;
  if (!pubKey) return false;

  let sigBuf: Buffer;
  try {
    // Handle URL-decoded spaces if `+` was converted by form parser, though URLSearchParams preserves `+` when `%2B`
    const normalizedB64 = sigRaw.includes(' ') && !sigRaw.includes('+') ? sigRaw.replace(/ /g, '+') : sigRaw;
    sigBuf = Buffer.from(normalizedB64, 'base64');
    if (sigBuf.length === 0) return false;
  } catch {
    return false;
  }

  const candidates = new Set<string>([
    `${params.orderId}${params.trnId}${params.status}${params.desc ?? ''}`,
    `${params.orderId}${params.trnId}${params.status}`,
  ]);

  for (const candidate of candidates) {
    try {
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(candidate, 'utf8');
      verifier.end();
      if (verifier.verify(pubKey, sigBuf)) {
        return true;
      }
    } catch {
      // try next candidate
    }
  }

  return false;
}

export function normalizeSriLankanMobileForKoko(mobileCode?: string, mobile?: string): string {
  const digits = (mobile || '').replace(/\D/g, '');
  if (!digits) return '';
  const code = (mobileCode || '').replace(/[^\d+]/g, '');
  if ((!code || code === '+94' || code === '94') && digits.length === 9 && digits[0] === '7') {
    return `0${digits}`;
  }
  if (digits.startsWith('94') && digits.length === 11 && digits[2] === '7') {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return digits;
  }
  return `${code}${digits}`;
}

export function splitCustomerFullName(fullName?: string | null): { firstName: string; lastName: string } {
  const cleaned = (fullName || '')
    .replace(/[^A-Za-z0-9 .'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { firstName: 'Winsor', lastName: 'Client' };
  }

  const parts = cleaned.split(' ');
  const firstName = (parts[0] || 'Winsor').slice(0, 40);
  const lastName = (parts.slice(1).join(' ') || 'Client').slice(0, 40);
  return { firstName, lastName };
}

export interface KokoOrderCreateFormPayload {
  actionUrl: string;
  mode: KokoMode;
  fields: Record<string, string>;
}

/**
 * Build the signed POST form payload for Koko `orderCreate`.
 * Exact dataString concatenation order per Koko API v1.06 spec & official PHP reference:
 * mId + amount + currency + pluginName + pluginVersion + returnUrl + cancelUrl +
 * orderId + reference + firstName + lastName + email + description + apiKey + responseUrl
 */
export function buildKokoOrderCreatePayload(params: {
  amountLkr: number;
  kokoOrderId: string;
  reference: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  responseUrl: string;
}): KokoOrderCreateFormPayload {
  if (!Number.isFinite(params.amountLkr) || params.amountLkr < 50 || params.amountLkr > 1_000_000) {
    throw new KokoApiError({
      status: 400,
      code: 'AMOUNT_OUT_OF_RANGE',
      message: 'Koko Buy Now Pay Later requires an order total between LKR 50 and LKR 1,000,000.',
    });
  }

  const cfg = getKokoConfig();
  const amount = params.amountLkr.toFixed(2);
  const currency = 'LKR';
  const orderId = params.kokoOrderId.trim();
  const reference = params.reference.trim();
  const firstName = params.firstName.trim() || 'Winsor';
  const lastName = params.lastName.trim() || 'Client';
  const email = (params.email || '').trim().toLowerCase() || 'orders@winsorbrand.com';
  const description = params.description.replace(/\s+/g, ' ').trim().slice(0, 100) || '1 Product';
  const mobile = params.mobile.trim();

  const dataString =
    cfg.merchantId +
    amount +
    currency +
    cfg.pluginName +
    cfg.pluginVersion +
    params.returnUrl +
    params.cancelUrl +
    orderId +
    reference +
    firstName +
    lastName +
    email +
    description +
    cfg.apiKey +
    params.responseUrl;

  const signature = signKokoDataString(dataString, cfg.privateKey);

  const fields: Record<string, string> = {
    _mId: cfg.merchantId,
    api_key: cfg.apiKey,
    _returnUrl: params.returnUrl,
    _responseUrl: params.responseUrl,
    _cancelUrl: params.cancelUrl,
    _currency: currency,
    _amount: amount,
    _reference: reference,
    _pluginName: cfg.pluginName,
    _pluginVersion: cfg.pluginVersion,
    _orderId: orderId,
    _firstName: firstName,
    _lastName: lastName,
    _email: email,
    _description: description,
    ...(mobile ? { _mobileNo: mobile } : {}),
    dataString,
    signature,
  };

  return {
    actionUrl: cfg.orderCreateUrl,
    mode: cfg.mode,
    fields,
  };
}

export interface KokoOrderViewResult {
  orderId: string;
  trnId: string | null;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELED' | 'UNKNOWN';
  rawStatus: string;
  desc: string;
  signatureVerified: boolean;
  mode: KokoMode;
}

function sendFormPostHttps(
  urlStr: string,
  formParams: Record<string, string>
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const encoded = new URLSearchParams(formParams).toString();

    const req = https.request(
      {
        hostname: parsed.hostname,
        port: 443,
        path: parsed.pathname + parsed.search,
        method: 'POST',
        timeout: KOKO_TIMEOUT_MS,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(encoded).toString(),
          Accept: 'application/json',
          'User-Agent': 'winsorbrand-nextjs/1.0',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 500,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Koko orderView API timeout after ${KOKO_TIMEOUT_MS}ms`));
    });
    req.on('error', reject);
    req.write(encoded);
    req.end();
  });
}

export function normalizeKokoStatus(raw?: string | null): 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELED' | 'UNKNOWN' {
  const upper = (raw || '').trim().toUpperCase();
  if (upper === 'SUCCESS' || upper === 'APPROVED' || upper === 'COMPLETED') return 'SUCCESS';
  if (upper === 'CANCELED' || upper === 'CANCELLED') return 'CANCELED';
  if (upper === 'FAILED' || upper === 'FAILURE' || upper === 'DECLINED') return 'FAILED';
  if (upper === 'PENDING' || upper === 'PROCESSING' || upper === 'INITIATED') return 'PENDING';
  return 'UNKNOWN';
}

/**
 * Authoritatively query Koko Merchant Order View API (`POST /api/merchants/orderView`).
 * DataString per Koko Order View v1.0 spec:
 * MerchantID + PluginName + PluginVersion + OrderID + APIKey
 */
export async function queryKokoOrderView(kokoOrderId: string): Promise<KokoOrderViewResult> {
  const cfg = getKokoConfig();
  const cleanOrderId = kokoOrderId.trim();
  if (!cleanOrderId) {
    throw new KokoApiError({
      status: 400,
      code: 'INVALID_ORDER_ID',
      message: 'Missing Koko order ID.',
    });
  }

  const dataString = `${cfg.merchantId}${cfg.pluginName}${cfg.pluginVersion}${cleanOrderId}${cfg.apiKey}`;
  const signature = signKokoDataString(dataString, cfg.privateKey);

  const res = await sendFormPostHttps(cfg.orderViewUrl, {
    _mId: cfg.merchantId,
    _pluginName: cfg.pluginName,
    _pluginVersion: cfg.pluginVersion,
    api_key: cfg.apiKey,
    _orderId: cleanOrderId,
    signature,
  });

  let parsed: any = null;
  try {
    parsed = res.body ? JSON.parse(res.body) : null;
  } catch {
    parsed = null;
  }

  if (res.status < 200 || res.status >= 300 || !parsed) {
    throw new KokoApiError({
      status: res.status,
      code: parsed?.status || 'KOKO_VIEW_FAILED',
      message: parsed?.message || `Koko orderView returned HTTP ${res.status}`,
    });
  }

  const content = parsed.content && typeof parsed.content === 'object' ? parsed.content : parsed;
  const returnedOrderId = String(content.orderId ?? cleanOrderId).trim();
  if (returnedOrderId && returnedOrderId !== cleanOrderId) {
    throw new KokoApiError({
      status: 400,
      code: 'ORDER_ID_MISMATCH',
      message: 'Koko orderView returned a mismatched order ID.',
    });
  }

  const rawStatus = String(content.status || '').trim();
  if (!rawStatus) {
    throw new KokoApiError({
      status: 502,
      code: 'MISSING_STATUS',
      message: 'Koko orderView response did not contain a payment status.',
    });
  }

  const trnId = content.trnId ? String(content.trnId).trim() : null;
  const desc = typeof content.desc === 'string' ? content.desc : '';
  const signatureVerified = content.signature
    ? verifyKokoCallbackSignature({
        orderId: returnedOrderId,
        trnId: trnId || '',
        status: rawStatus,
        desc,
        signature: String(content.signature),
        publicKeyPem: cfg.publicKey,
      })
    : true;

  return {
    orderId: returnedOrderId,
    trnId,
    status: normalizeKokoStatus(rawStatus),
    rawStatus,
    desc,
    signatureVerified,
    mode: cfg.mode,
  };
}

function getAppSigningSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be configured (min 32 chars).');
  }
  return secret;
}

export function signKokoCallbackCode(orderRef: string, kokoOrderId: string): string {
  return crypto
    .createHmac('sha256', getAppSigningSecret())
    .update(`koko-callback:${orderRef}:${kokoOrderId}`)
    .digest('hex')
    .slice(0, 24);
}

export function verifyKokoCallbackCode(
  orderRef: string,
  kokoOrderId: string,
  candidate: string
): boolean {
  if (!orderRef || !kokoOrderId || !candidate) return false;
  const expected = signKokoCallbackCode(orderRef, kokoOrderId);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(candidate.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface KokoResultTokenPayload {
  type: 'koko_result';
  orderRef: string;
  kokoOrderId: string;
  source: CheckoutSource;
  returnPath: string;
}

export function signKokoResultToken(params: {
  orderRef: string;
  kokoOrderId: string;
  source: CheckoutSource;
  returnPath: string;
}): string {
  return jwt.sign(
    {
      type: 'koko_result',
      orderRef: params.orderRef,
      kokoOrderId: params.kokoOrderId,
      source: params.source,
      returnPath: sanitizeInternalReturnPath(params.returnPath),
    },
    getAppSigningSecret(),
    { algorithm: 'HS256', expiresIn: '4h' }
  );
}

export function verifyKokoResultToken(token: string): KokoResultTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getAppSigningSecret(), {
      algorithms: ['HS256'],
    }) as Partial<KokoResultTokenPayload>;
    if (
      !decoded ||
      decoded.type !== 'koko_result' ||
      typeof decoded.orderRef !== 'string' ||
      !decoded.orderRef ||
      typeof decoded.kokoOrderId !== 'string' ||
      !decoded.kokoOrderId
    ) {
      return null;
    }
    return {
      type: 'koko_result',
      orderRef: decoded.orderRef,
      kokoOrderId: decoded.kokoOrderId,
      source: (decoded.source as CheckoutSource) || 'cart',
      returnPath: sanitizeInternalReturnPath(decoded.returnPath, '/cart'),
    };
  } catch {
    return null;
  }
}
