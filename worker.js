// Self-contained GitHub Worker entry point. Validation helpers are inlined so this stays a single-file deploy.
const PHONE_DIGITS = Object.freeze({
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'
});

function asText(value, max = 200) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function latinDigits(value) {
  return String(value == null ? '' : value).replace(/[٠-٩۰-۹]/g, ch => PHONE_DIGITS[ch] || ch);
}

function normalizePhone(value) {
  let digits = latinDigits(value).replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('20') && digits.length >= 12) digits = '0' + digits.slice(2);
  else if (digits.length === 10 && digits.startsWith('1')) digits = '0' + digits;
  return digits;
}

function parseInvoiceNumber(value) {
  const digits = latinDigits(asText(value, 40));
  if (!/^\d{1,12}$/.test(digits)) return null;
  const number = Number(digits);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function cairoDayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function isValidDay(value) {
  const day = String(value == null ? '' : value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [year, month, date] = day.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === date;
}

function isSafeKey(value) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(String(value == null ? '' : value));
}

function numeric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function listValues(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return Object.values(value);
  return [];
}

function invoicePhones(invoice) {
  const phones = [];
  for (const entry of listValues(invoice && invoice.customerPhones)) {
    const phone = normalizePhone(typeof entry === 'string' ? entry : entry && entry.phone);
    if (phone) phones.push(phone);
  }
  const fallback = normalizePhone(invoice && invoice.customerPhone);
  if (fallback) phones.push(fallback);
  return [...new Set(phones)];
}

function permissionAllowed(permissions, permission) {
  if (Array.isArray(permissions)) return permissions.includes(permission);
  if (!permissions || typeof permissions !== 'object') return false;
  const key = String(permission).replace(/\./g, '_');
  return permissions[key] === true;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/firebase.database'
].join(' ');
const MAX_BODY_BYTES = 64 * 1024;

const jwksCache = new Map();
const accessTokenCache = new Map();

export class ApiError extends Error {
  constructor(code, message, status = 500) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const QUEUE_STATUSES = new Set(['waiting', 'called', 'in_service', 'completed', 'cancelled']);
const QUEUE_DEPARTMENTS = new Set(['A', 'B', 'C', 'D']);
// The kiosk shows a clearly-labelled estimate, using a conservative configurable baseline.
const QUEUE_WAIT_MINUTES_PER_TICKET = 10;
const QUEUE_ACTIVE_STATUSES = new Set(['waiting', 'called', 'in_service']);
const QUEUE_TRANSITIONS = {
  waiting: new Set(['called', 'cancelled']),
  called: new Set(['waiting', 'in_service', 'cancelled']),
  in_service: new Set(['waiting', 'completed', 'cancelled']),
  completed: new Set(),
  cancelled: new Set()
};
const COMPLAINT_STATUSES = new Set(['new', 'in_progress', 'resolved', 'rejected']);
const COMPLAINT_STATUS_LABELS = {
  new: 'جديدة', in_progress: 'قيد المتابعة', resolved: 'تم الحل', rejected: 'مغلقة'
};
const VISITOR_ARRIVAL_STATUSES = new Set(['waiting', 'claimed', 'completed']);
const VISITOR_ARRIVAL_STAGES = new Set(['representative', 'computer', 'cashier', 'shipping', 'closed']);
const VISITOR_STAGE_PERMISSIONS = {
  computer: 'reception.visitors.computer',
  cashier: 'reception.visitors.cashier',
  shipping: 'reception.visitors.shipping'
};
const VISITOR_SHIPPING_CAR_COUNT = 15;
const PUSH_ENDPOINT_HOSTS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com'
];
const CALLABLE_NAMES = new Set([
  'customerQueueHealth',
  'getQueueRepresentatives',
  'lookupCustomerInvoice',
  'createCustomerQueueTicket',
  'submitCustomerComplaint',
  'getCustomerQueueToday',
  'updateCustomerQueueTicket',
  'getCustomerComplaints',
  'updateCustomerComplaint',
  'createVisitorArrival',
  'getVisitorArrivalsToday',
  'getVisitorArrivalReports',
  'getVisitorArrivalStatus',
  'claimVisitorArrival',
  'autoClaimVisitorArrival',
  'completeVisitorArrival',
  'transferVisitorArrival',
  'getVisitorShippingOptions',
  'assignVisitorShipping',
  'registerVisitorPushSubscription',
  'removeVisitorPushSubscription',
  'getMeasurementCatalog',
  'saveMeasurementCatalog'
]);

const MEASUREMENT_CATALOG_PATH = 'customerQueueSettings/measurementCatalog';
const DEFAULT_MEASUREMENT_CATEGORIES = [
  { id: 'ceramic', label: 'سيراميك', unitType: 'area', active: true, builtIn: true },
  { id: 'porcelain', label: 'بورسلين', unitType: 'area', active: true, builtIn: true },
  { id: 'sanitary', label: 'صحي', unitType: 'piece', active: true, builtIn: true },
  { id: 'doors', label: 'أبواب', unitType: 'piece', active: true, builtIn: true }
];

function normalizeMeasurementCatalog(input, options = {}) {
  const strict = options.strict === true;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    if (strict) throw new ApiError('invalid-argument', 'بيانات كتالوج المنتجات غير صالحة.', 400);
    input = {};
  }
  const rawCategories = Array.isArray(input.categories) ? input.categories : [];
  const rawProducts = Array.isArray(input.products) ? input.products : [];
  if (strict && (!Array.isArray(input.categories) || !Array.isArray(input.products))) {
    throw new ApiError('invalid-argument', 'أرسل أنواع المنتجات والأصناف في الكتالوج.', 400);
  }
  if (rawCategories.length > 24 || rawProducts.length > 100) {
    throw new ApiError('invalid-argument', 'الكتالوج يتجاوز الحد المسموح للأنواع أو الأصناف.', 400);
  }
  const categories = new Map(DEFAULT_MEASUREMENT_CATEGORIES.map(category => [category.id, { ...category }]));
  for (const raw of rawCategories) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError('invalid-argument', 'أحد أنواع المنتجات غير صالح.', 400);
    const id = asText(raw.id, 128);
    const label = asText(raw.label, 60);
    const unitType = asText(raw.unitType, 16);
    if (!isSafeKey(id) || !label || !['area', 'piece'].includes(unitType)) {
      throw new ApiError('invalid-argument', 'راجع اسم النوع وطريقة حسابه (بالمتر أو بالقطعة).', 400);
    }
    categories.set(id, {
      id, label, unitType, active: raw.active !== false,
      builtIn: DEFAULT_MEASUREMENT_CATEGORIES.some(category => category.id === id)
    });
  }
  const categoryRows = [...categories.values()];
  const productIds = new Set();
  const products = rawProducts.map(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ApiError('invalid-argument', 'أحد أصناف الكتالوج غير صالح.', 400);
    const id = asText(raw.id, 128);
    const categoryId = asText(raw.categoryId, 128);
    const label = asText(raw.label, 80);
    const color = asText(raw.color, 40);
    const price = Number(raw.price);
    const tileWidthCm = Number(raw.tileWidthCm || 0);
    const tileLengthCm = Number(raw.tileLengthCm || 0);
    const category = categoryRows.find(row => row.id === categoryId);
    if (!isSafeKey(id) || productIds.has(id) || !category || !label || !color
      || !Number.isFinite(price) || price < 0 || price > 1_000_000_000) {
      throw new ApiError('invalid-argument', 'راجع اسم الصنف واللون والسعر والنوع المرتبط به.', 400);
    }
    if (category.unitType === 'area' && (!Number.isFinite(tileWidthCm) || !Number.isFinite(tileLengthCm)
      || tileWidthCm < 1 || tileLengthCm < 1 || tileWidthCm > 300 || tileLengthCm > 300)) {
      throw new ApiError('invalid-argument', 'أدخل مقاس البلاطة للصنف المساحي من 1 إلى 300 سم.', 400);
    }
    productIds.add(id);
    return {
      id, categoryId, label, color, price,
      tileWidthCm: category.unitType === 'area' ? tileWidthCm : 0,
      tileLengthCm: category.unitType === 'area' ? tileLengthCm : 0,
      active: raw.active !== false
    };
  });
  return {
    schemaVersion: 1,
    categories: categoryRows,
    products,
    updatedAt: asText(input.updatedAt, 40)
  };
}

function base64UrlEncode(value) {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}

function base64Decode(value) {
  const normalized = String(value).replace(/\s/g, '');
  const binary = atob(normalized);
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}

function parseJwtPart(value) {
  return JSON.parse(decoder.decode(base64UrlDecode(value)));
}

function maxAgeFromCacheControl(value) {
  const match = String(value || '').match(/(?:^|,)\s*max-age=(\d+)/i);
  return match ? Math.max(60, Number(match[1]) || 0) : 1800;
}

async function getFirebaseJwks(fetchImpl = fetch, url = JWKS_URL, now = Date.now) {
  const cached = jwksCache.get(url);
  if (cached && cached.expiresAt > now()) return cached.keys;

  let response;
  try {
    response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError('unavailable', 'تعذر التحقق من جلسة Firebase حاليًا.', 503);
  }
  if (!response.ok) throw new ApiError('unavailable', 'تعذر التحقق من جلسة Firebase حاليًا.', 503);

  const body = await response.json().catch(() => null);
  if (!body || !Array.isArray(body.keys)) throw new ApiError('unavailable', 'تعذر قراءة مفاتيح التحقق من Firebase.', 503);
  const ttl = maxAgeFromCacheControl(response.headers.get('Cache-Control'));
  jwksCache.set(url, { keys: body.keys, expiresAt: now() + ttl * 1000 });
  return body.keys;
}

export async function verifyFirebaseIdToken(token, projectId, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const jwksUrl = options.jwksUrl || JWKS_URL;
  const nowMs = (options.now || Date.now)();
  const nowSeconds = Math.floor(nowMs / 1000);
  const invalid = () => { throw new ApiError('unauthenticated', 'سجّل الدخول بحساب الاستقبال أولاً.', 401); };

  if (!token || typeof token !== 'string' || token.length > 12000) invalid();
  const parts = token.split('.');
  if (parts.length !== 3) invalid();

  let header;
  let claims;
  try {
    header = parseJwtPart(parts[0]);
    claims = parseJwtPart(parts[1]);
  } catch {
    invalid();
  }
  if (!header || header.alg !== 'RS256' || !header.kid || !claims) invalid();
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) invalid();
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128) invalid();
  if (!Number.isFinite(Number(claims.exp)) || Number(claims.exp) <= nowSeconds) invalid();
  if (!Number.isFinite(Number(claims.iat)) || Number(claims.iat) > nowSeconds + 300) invalid();
  if (!Number.isFinite(Number(claims.auth_time)) || Number(claims.auth_time) > nowSeconds + 300) invalid();

  const keys = await getFirebaseJwks(fetchImpl, jwksUrl, options.now || Date.now);
  const jwk = keys.find(key => key && key.kid === header.kid && (!key.alg || key.alg === 'RS256') && (!key.use || key.use === 'sig'));
  if (!jwk) invalid();

  let publicKey;
  try {
    publicKey = await crypto.subtle.importKey(
      'jwk', jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      base64UrlDecode(parts[2]),
      encoder.encode(`${parts[0]}.${parts[1]}`)
    );
    if (!valid) invalid();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    invalid();
  }

  return claims;
}

function readServiceAccount(env) {
  let account;
  try { account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || ''); }
  catch { throw new ApiError('failed-precondition', 'إعداد مفتاح حساب الخدمة غير مكتمل.', 503); }
  if (!account || !account.client_email || !account.private_key || !account.project_id) {
    throw new ApiError('failed-precondition', 'إعداد مفتاح حساب الخدمة غير مكتمل.', 503);
  }
  if (account.project_id !== env.FIREBASE_PROJECT_ID) {
    throw new ApiError('failed-precondition', 'حساب الخدمة لا يطابق مشروع Firebase المحدد.', 503);
  }
  return account;
}

export async function createGoogleAccessToken(env, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = (options.now || Date.now)();
  const account = readServiceAccount(env);
  const cached = accessTokenCache.get(account.client_email);
  if (cached && cached.expiresAt > now + 60_000) return cached.accessToken;

  const privateKeyText = String(account.private_key).replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '');
  let privateKey;
  try {
    privateKey = await crypto.subtle.importKey(
      'pkcs8', base64Decode(privateKeyText),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
  } catch {
    throw new ApiError('failed-precondition', 'مفتاح حساب الخدمة غير صالح.', 503);
  }

  const issuedAt = Math.floor(now / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  if (account.private_key_id) header.kid = account.private_key_id;
  const claims = {
    iss: account.client_email,
    scope: GOOGLE_SCOPES,
    aud: OAUTH_TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600
  };
  const unsigned = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}`;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, encoder.encode(unsigned)));
  const assertion = `${unsigned}.${base64UrlEncode(signature)}`;

  let response;
  try {
    response = await fetchImpl(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion
      })
    });
  } catch {
    throw new ApiError('unavailable', 'تعذر الاتصال بخدمة Firebase حاليًا.', 503);
  }
  const tokenBody = await response.json().catch(() => null);
  if (!response.ok || !tokenBody || !tokenBody.access_token) {
    throw new ApiError('unavailable', 'تعذر إنشاء جلسة آمنة لقاعدة البيانات.', 503);
  }

  const expiresIn = Math.max(60, Number(tokenBody.expires_in) || 3600);
  accessTokenCache.set(account.client_email, {
    accessToken: tokenBody.access_token,
    expiresAt: now + expiresIn * 1000
  });
  return tokenBody.access_token;
}

function encodePath(path) {
  return String(path).split('/').filter(Boolean).map(segment => encodeURIComponent(segment)).join('/');
}

function queryString(query = {}) {
  const params = new URLSearchParams();
  if (query.orderBy !== undefined) params.set('orderBy', JSON.stringify(query.orderBy));
  for (const key of ['equalTo', 'startAt', 'endAt']) {
    if (query[key] !== undefined) params.set(key, JSON.stringify(query[key]));
  }
  for (const key of ['limitToFirst', 'limitToLast']) {
    if (query[key] !== undefined) params.set(key, String(query[key]));
  }
  const result = params.toString();
  return result ? `?${result}` : '';
}

export function createRtdbClient(env, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || Date.now;
  const baseUrl = String(env.FIREBASE_DATABASE_URL || '').replace(/\/+$/, '');
  if (!/^https:\/\//i.test(baseUrl)) throw new ApiError('failed-precondition', 'رابط قاعدة Firebase غير صالح.', 503);

  async function request(path, method, config = {}) {
    const safePath = encodePath(path);
    const url = `${baseUrl}/${safePath}.json${queryString(config.query)}`;
    const headers = new Headers({ Accept: 'application/json' });
    if (config.body !== undefined) headers.set('Content-Type', 'application/json');
    if (config.wantEtag) headers.set('X-Firebase-ETag', 'true');
    if (config.ifMatch !== undefined) headers.set('If-Match', config.ifMatch);

    for (let authAttempt = 0; authAttempt < 2; authAttempt++) {
      const accessToken = await createGoogleAccessToken(env, { fetchImpl, now });
      headers.set('Authorization', `Bearer ${accessToken}`);
      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers,
          body: config.body === undefined ? undefined : JSON.stringify(config.body)
        });
      } catch {
        throw new ApiError('unavailable', 'تعذر الاتصال بقاعدة البيانات حاليًا.', 503);
      }
      if (response.status === 401 && authAttempt === 0) {
        const account = readServiceAccount(env);
        accessTokenCache.delete(account.client_email);
        continue;
      }
      const text = await response.text().catch(() => '');
      let data = null;
      if (text) {
        try { data = JSON.parse(text); }
        catch { throw new ApiError('internal', 'استجابة قاعدة البيانات غير صالحة.'); }
      }
      if (response.status === 412) return { status: 412, data, etag: response.headers.get('ETag') };
      if (!response.ok) {
        throw new ApiError('unavailable', 'تعذر إكمال العملية على قاعدة البيانات.', 503);
      }
      return { status: response.status, data, etag: response.headers.get('ETag') };
    }
    throw new ApiError('unavailable', 'انتهت جلسة قاعدة البيانات. أعد المحاولة.', 503);
  }

  return {
    async get(path, query = undefined) {
      return (await request(path, 'GET', { query })).data;
    },
    async getWithEtag(path) {
      const result = await request(path, 'GET', { wantEtag: true });
      if (!result.etag) throw new ApiError('unavailable', 'تعذر بدء تحديث آمن للبيانات.', 503);
      return { data: result.data, etag: result.etag };
    },
    async put(path, value, options = {}) {
      return request(path, 'PUT', { body: value, ifMatch: options.ifMatch });
    },
    async post(path, value) {
      const result = await request(path, 'POST', { body: value });
      const key = result.data && result.data.name;
      if (!key || !isSafeKey(key)) throw new ApiError('unavailable', 'تعذر إنشاء معرّف للسجل.', 503);
      return key;
    }
  };
}

async function runTransaction(db, path, update, maxAttempts = 20) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const snapshot = await db.getWithEtag(path);
    const next = update(snapshot.data);
    if (next === undefined) return { committed: false, value: snapshot.data };
    const result = await db.put(path, next, { ifMatch: snapshot.etag });
    if (result.status === 412) continue;
    return { committed: true, value: next };
  }
  throw new ApiError('aborted', 'تعارضت عدة تحديثات متزامنة؛ حاول مرة أخرى.', 409);
}

async function uidHash(uid) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(String(uid))));
  return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function concatBytes(...parts) {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function pushEndpointUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const allowedHost = PUSH_ENDPOINT_HOSTS.some(suffix => host === suffix || (suffix === 'notify.windows.com' && host.endsWith('.notify.windows.com')));
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowedHost) return null;
  return url;
}

function decodePushKey(value, expectedLength, label) {
  let bytes;
  try { bytes = base64UrlDecode(String(value || '')); }
  catch { throw new ApiError('invalid-argument', `${label} غير صالح.`, 400); }
  if (bytes.length !== expectedLength) throw new ApiError('invalid-argument', `${label} غير صالح.`, 400);
  return bytes;
}

function readVapidJwk(env) {
  const raw = String(env.VAPID_PRIVATE_JWK || '').trim();
  if (!raw) return null;
  let jwk;
  try { jwk = JSON.parse(raw); }
  catch { throw new ApiError('failed-precondition', 'إعداد مفتاح إشعارات Push غير صالح.', 503); }
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y || !jwk.d) {
    throw new ApiError('failed-precondition', 'إعداد مفتاح إشعارات Push غير مكتمل.', 503);
  }
  return jwk;
}

function vapidPublicKeyBytes(jwk) {
  const x = base64UrlDecode(jwk.x);
  const y = base64UrlDecode(jwk.y);
  if (x.length !== 32 || y.length !== 32) throw new ApiError('failed-precondition', 'مفتاح Push غير صالح.', 503);
  return concatBytes(new Uint8Array([4]), x, y);
}

async function hmacSha256(keyBytes, inputBytes) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, inputBytes));
}

async function hkdfExpand(prk, info, length) {
  let output = new Uint8Array(0);
  let previous = new Uint8Array(0);
  for (let counter = 1; output.length < length; counter++) {
    previous = await hmacSha256(prk, concatBytes(previous, info, new Uint8Array([counter])));
    output = concatBytes(output, previous);
  }
  return output.slice(0, length);
}

async function encryptWebPushPayload(subscription, payload) {
  const clientPublicBytes = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  if (clientPublicBytes.length !== 65 || clientPublicBytes[0] !== 4 || authSecret.length !== 16) {
    throw new ApiError('invalid-argument', 'اشتراك Push غير صالح.', 400);
  }

  const clientPublicKey = await crypto.subtle.importKey(
    'raw', clientPublicBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []
  );
  const ephemeral = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPublicBytes = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: clientPublicKey }, ephemeral.privateKey, 256
  ));

  const authPrk = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(encoder.encode('WebPush: info\0'), clientPublicBytes, serverPublicBytes);
  const inputKeyMaterial = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, inputKeyMaterial);
  const contentKey = await hkdfExpand(prk, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, encoder.encode('Content-Encoding: nonce\0'), 12);
  const plain = concatBytes(encoder.encode(String(payload)), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', contentKey, { name: 'AES-GCM' }, false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, plain));
  const recordSize = new Uint8Array([0, 0, 16, 0]); // 4096 bytes
  return concatBytes(salt, recordSize, new Uint8Array([serverPublicBytes.length]), serverPublicBytes, cipher);
}

async function createVapidAuthorization(url, jwk, now, tokenCache = new Map(), subjectValue = '') {
  const publicKeyBytes = vapidPublicKeyBytes(jwk);
  const audience = url.origin;
  const cached = tokenCache.get(audience);
  if (cached && cached.expiresAt > now + 30_000) return { token: cached.token, publicKey: base64UrlEncode(publicKeyBytes) };
  const subject = String(subjectValue || '').trim() || 'https://alikhalfali1.github.io/List-of-Factories/';
  const header = base64UrlEncode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = base64UrlEncode(JSON.stringify({ aud: audience, exp: Math.floor(now / 1000) + 12 * 60 * 60, sub: subject }));
  const signingInput = `${header}.${body}`;
  const privateKey = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, privateKey, encoder.encode(signingInput)
  ));
  if (signature.length !== 64) throw new ApiError('failed-precondition', 'تعذر توقيع إشعار Push.', 503);
  const token = `${signingInput}.${base64UrlEncode(signature)}`;
  tokenCache.set(audience, { token, expiresAt: now + 12 * 60 * 60 * 1000 });
  return { token, publicKey: base64UrlEncode(publicKeyBytes) };
}

async function sendWebPush(subscription, payload, jwk, now, fetchImpl = fetch, tokenCache = new Map(), subject = '') {
  const endpoint = pushEndpointUrl(subscription.endpoint);
  if (!endpoint) throw new ApiError('invalid-argument', 'عنوان Push غير مسموح.', 400);
  const authorization = await createVapidAuthorization(endpoint, jwk, now, tokenCache, subject);
  const body = await encryptWebPushPayload(subscription, payload);
  let response;
  try {
    response = await fetchImpl(endpoint.toString(), {
      method: 'POST',
      headers: {
        Authorization: `vapid t=${authorization.token}, k=${authorization.publicKey}`,
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        TTL: '60',
        Urgency: 'high'
      },
      body
    });
  } catch {
    return { status: 0 };
  }
  return { status: response.status };
}

async function notifyActiveRepresentatives(db, env, arrival, now, fetchImpl = fetch) {
  const jwk = readVapidJwk(env);
  if (!jwk) return;
  const subject = String(env.VAPID_SUBJECT || 'https://alikhalfali1.github.io/List-of-Factories/').trim();
  if (!(subject.startsWith('mailto:') && subject.length > 7) && !(subject.startsWith('https://') && subject.length > 8)) {
    throw new ApiError('failed-precondition', 'عنوان جهة اتصال Push غير صالح.', 503);
  }
  const targetRepId = asText(arrival && arrival.assignedRepId, 128);
  const repsRequest = targetRepId
    ? db.get(`custReps/${targetRepId}`).then(value => value ? { [targetRepId]: value } : {})
    : db.get('custReps', { orderBy: '$key', limitToLast: 500 });
  const [reps, subscriptions] = await Promise.all([
    repsRequest,
    db.get('visitorPushSubscriptions')
  ]);
  const repMap = new Map(entries(reps).map(([id, value]) => [id, value || {}]));
  const tasks = [];
  const tokenCache = new Map();
  for (const [repId, subRows] of entries(subscriptions)) {
    if (tasks.length >= 200) break;
    if (targetRepId && repId !== targetRepId) continue;
    const rep = repMap.get(repId);
    if (!rep) continue;
    for (const [subscriptionId, subscription] of entries(subRows).slice(0, 20)) {
      if (tasks.length >= 200) break;
      const uid = asText(subscription && subscription.uid, 128);
      if (!uid || !isSafeKey(uid) || subscription.repId !== repId) continue;
      tasks.push((async () => {
        const user = await db.get(`users/${uid}`);
        if (!user || user.active !== true || user.repId !== repId || rep.uid !== uid) return;
        const result = await sendWebPush(subscription, JSON.stringify({
          title: 'وصل زائر جديد',
          body: `${arrival.visitNo ? `كود الزيارة ${arrival.visitNo} · ` : ''}رقم الوصول ${arrival.entryNo} · آخر ٣ أرقام ${arrival.phoneLast3}`,
          url: '#/reception/arrivals',
          tag: `visitor-arrival-${arrival.id}`,
          visitNo: arrival.visitNo || '',
          entryNo: arrival.entryNo
        }), jwk, now, fetchImpl, tokenCache, subject);
        if (result.status === 404 || result.status === 410) {
          await db.put(`visitorPushSubscriptions/${repId}/${subscriptionId}`, null).catch(() => {});
        }
      })());
    }
  }
  await Promise.allSettled(tasks.slice(0, 200));
}

async function consumeRateLimit(db, actor, action, limit, windowMs, now) {
  const path = `customerQueueSecurity/rateLimits/${action}/${await uidHash(actor.uid)}`;
  const result = await runTransaction(db, path, current => {
    const startAt = Number(current && current.startAt) || 0;
    const count = Number(current && current.count) || 0;
    if (!startAt || now - startAt >= windowMs) return { startAt: now, count: 1 };
    if (count >= limit) return undefined;
    return { startAt, count: count + 1 };
  });
  if (!result.committed) throw new ApiError('resource-exhausted', 'تم تجاوز عدد المحاولات المسموح به مؤقتًا.', 429);
}

async function nextDailyNumber(db, path, day) {
  const result = await runTransaction(db, `${path}/${day}`, current => (Number(current) || 0) + 1);
  if (!result.committed) throw new ApiError('aborted', 'تعذر تخصيص رقم فريد. حاول مرة أخرى.', 409);
  return Number(result.value) || 0;
}

async function ensureVisitorArrivalActiveDay(db, day) {
  const current = await db.get('visitorArrivalState/currentDay');
  if (current !== day) await db.put('visitorArrivalState/currentDay', day);
}

async function ensureVisitorArrivalOwner(db, path, uid, createdAt) {
  const result = await runTransaction(db, path, current => {
    if (current) return undefined;
    return { uid, createdAt };
  });
  const owner = result.value;
  if (!owner || owner.uid !== uid) throw new ApiError('permission-denied', 'محاولة الوصول مرتبطة بحساب آخر.', 403);
  return owner;
}

async function requireRole(claims, allowedPermissions, db) {
  const uid = claims && claims.sub;
  if (!uid) throw new ApiError('unauthenticated', 'سجّل الدخول بحساب الاستقبال أولاً.', 401);
  if (!isSafeKey(uid)) throw new ApiError('permission-denied', 'معرّف الحساب غير صالح.', 403);

  const user = await db.get(`users/${uid}`);
  if (!user || user.active !== true || !user.roleId) {
    throw new ApiError('permission-denied', 'الحساب غير مفعّل.', 403);
  }
  const roleId = String(user.roleId == null ? '' : user.roleId);
  if (!isSafeKey(roleId)) throw new ApiError('permission-denied', 'الحساب غير مهيأ بصلاحية صحيحة.', 403);
  const role = await db.get(`roles/${roleId}`) || {};
  const isAdmin = roleId === 'admin' || role.locked === true;
  const permissions = role.permissions || {};
  const allowed = (allowedPermissions || []).some(permission => permissionAllowed(permissions, permission));
  if (!isAdmin && !allowed) throw new ApiError('permission-denied', 'لا توجد صلاحية لهذه العملية.', 403);

  return { uid, name: asText(user.name, 80) || 'موظف الاستقبال', roleId, isAdmin };
}

function normalizeVisitorWindow(value) {
  const digits = String(value == null ? '' : value)
    .replace(/[٠-٩۰-۹]/g, ch => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(ch) % 10))
    .replace(/\D/g, '')
    .slice(0, 3);
  return digits ? `شباك ${Number(digits)}` : '';
}

function visitorWindowNumber(value) {
  const digits = String(value == null ? '' : value)
    .replace(/[٠-٩۰-۹]/g, ch => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(ch) % 10))
    .replace(/\D/g, '')
    .slice(0, 3);
  return digits ? String(Number(digits)) : '';
}

async function requireVisitorActor(claims, db, options = {}) {
  const uid = claims && claims.sub;
  if (!uid) throw new ApiError('unauthenticated', 'سجّل الدخول بحساب المندوب أولاً.', 401);
  if (!isSafeKey(uid)) throw new ApiError('permission-denied', 'معرّف الحساب غير صالح.', 403);
  const user = await db.get(`users/${uid}`);
  if (!user || user.active !== true || !user.roleId) throw new ApiError('permission-denied', 'الحساب غير مفعّل.', 403);

  const roleId = String(user.roleId == null ? '' : user.roleId);
  if (!isSafeKey(roleId)) throw new ApiError('permission-denied', 'الحساب غير مهيأ بصلاحية صحيحة.', 403);
  const role = await db.get(`roles/${roleId}`) || {};
  const permissions = role.permissions || {};
  const isAdmin = roleId === 'admin' || role.locked === true;
  const canManageQueue = isAdmin || permissionAllowed(permissions, 'reception.queue.manage');
  const canManageVisitors = canManageQueue || permissionAllowed(permissions, 'reception.visitors.manage');
  const canViewAll = canManageVisitors || permissionAllowed(permissions, 'reception.visitors.view');
  const canViewReports = canManageVisitors || permissionAllowed(permissions, 'reception.visitors.reports');
  const visitorStages = {
    computer: permissionAllowed(permissions, VISITOR_STAGE_PERMISSIONS.computer),
    cashier: permissionAllowed(permissions, VISITOR_STAGE_PERMISSIONS.cashier),
    shipping: permissionAllowed(permissions, VISITOR_STAGE_PERMISSIONS.shipping)
  };

  let repId = '';
  let repName = '';
  const candidateRepId = asText(user.repId, 128);
  if (candidateRepId && isSafeKey(candidateRepId)) {
    const rep = await db.get(`custReps/${candidateRepId}`);
    if (rep && rep.uid === uid) {
      repId = candidateRepId;
      repName = asText(rep.name, 80);
    }
  }
  const isRep = !!(repId && repName);
  const canClaim = canManageVisitors || permissionAllowed(permissions, 'reception.visitors.claim');
  const canComplete = canManageVisitors || permissionAllowed(permissions, 'reception.visitors.complete');
  const canTransfer = canManageVisitors || permissionAllowed(permissions, 'reception.visitors.transfer');
  const hasStageAccess = isRep || Object.values(visitorStages).some(Boolean);

  const allowManager = options.allowManager === true && canManageVisitors;
  const allowRep = options.allowRep === true && isRep;
  const allowStage = options.allowStage === true && hasStageAccess;
  const allowView = options.allowView === true && canViewAll;
  const allowReports = options.allowReports === true && canViewReports;
  if (options.requireRep === true && !allowRep) throw new ApiError('permission-denied', 'يجب استخدام حساب مندوب فعّال ومرتبط لاستلام الزائر.', 403);
  if (!allowManager && !allowRep && !allowStage && !allowView && !allowReports) {
    throw new ApiError('permission-denied', 'لا توجد صلاحية لقائمة حركة زوار المعرض.', 403);
  }

  return {
    uid,
    name: asText(user.name, 80) || repName || 'موظف الاستقبال',
    roleId,
    isAdmin,
    isRep,
    canManageQueue,
    canManageVisitors,
    canViewAll,
    canViewReports,
    canClaim,
    canComplete,
    canTransfer,
    visitorStages,
    visitorWindow: normalizeVisitorWindow(user.visitorWindow),
    repId: isRep ? repId : '',
    repName: isRep ? repName : ''
  };
}

function visitorStageOf(row) {
  if (row && VISITOR_ARRIVAL_STAGES.has(row.stage)) return row.stage;
  return row && row.status === 'completed' ? 'closed' : 'representative';
}

function isRepresentativeFollowUp(row) {
  if (!row || visitorStageOf(row) !== 'representative') return false;
  if (row.representativeFollowUp === true) return true;
  if (!asText(row.assignedRepId, 128)) return false;
  const history = listValues(row.history || row.stageHistory);
  const returnedFromComputer = history.some(event => event
    && event.stage === 'computer'
    && event.action === 'transferred'
    && event.toStage === 'representative');
  if (returnedFromComputer) return true;
  // Older Worker versions may have returned the visit without writing the explicit
  // flag/history marker. A saved order number or purchase outcome on the already
  // assigned, waiting visit prevents presenting a second claim.
  return row.status === 'waiting'
    && (!!asText(row.orderNo, 30) || row.outcome === 'purchased');
}

function visitorStageCanView(actor, stage) {
  if (!actor) return false;
  if (actor.canViewAll || actor.canManageVisitors) return true;
  if (stage === 'representative') return actor.isRep === true;
  return !!(actor.visitorStages && actor.visitorStages[stage]);
}

function visitorStageCanClaim(actor, stage) {
  if (!actor) return false;
  if (stage === 'representative') return actor.isRep === true || actor.canManageVisitors === true;
  return !!(actor.canManageVisitors || (actor.canClaim && actor.visitorStages && actor.visitorStages[stage]));
}

function visitorCanReadCompletedResult(actor, row) {
  return actor?.canManageVisitors === true
    || (actor?.isRep === true && row?.assignedRepId === actor.repId)
    || row?.completedByUid === actor?.uid;
}

function visitorStageCanComplete(actor, stage) {
  if (!actor) return false;
  if (actor.canManageVisitors) return true;
  if (stage === 'representative') return actor.isRep === true;
  return !!(actor.canComplete && actor.visitorStages && actor.visitorStages[stage]);
}

function visitorStageCanTransfer(actor, stage) {
  if (!actor) return false;
  if (actor.canManageVisitors) return true;
  if (stage === 'representative') return actor.isRep === true;
  return !!(actor.canTransfer && actor.visitorStages && actor.visitorStages[stage]);
}

function visitorStageOwnedByActor(actor, row, stage) {
  if (actor && actor.canManageVisitors) return true;
  if (stage === 'representative') return !!(actor && actor.isRep && row && row.assignedRepId === actor.repId);
  return !!(actor && row && row.currentStageAssigneeUid === actor.uid);
}

function visitorHistoryEvent(stage, action, actor, at, extras = {}) {
  return {
    stage,
    action,
    byName: asText(actor && actor.name, 80) || 'النظام',
    ...(actor && actor.visitorWindow ? { window: actor.visitorWindow } : {}),
    at,
    ...extras
  };
}

function visitorHistoryWith(current, event) {
  const history = listValues(current && (current.history || current.stageHistory));
  history.push(event);
  return history.slice(-100);
}

function clearVisitorStageAssignee(record) {
  const next = { ...record };
  delete next.currentStageAssigneeUid;
  delete next.currentStageAssigneeName;
  delete next.currentStageWindow;
  delete next.currentStageAssignedAt;
  return next;
}

function entries(value) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value);
}

function queueRepresentativeDirectory(rows) {
  const seen = new Set();
  return entries(rows)
    .map(([id, value]) => ({ id: String(id || ''), name: asText(value && value.name, 80) }))
    .filter(rep => isSafeKey(rep.id) && rep.name)
    .filter(rep => { if (seen.has(rep.id)) return false; seen.add(rep.id); return true; })
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

async function getQueueRepresentativeDirectory(db) {
  const rows = await db.get('custReps', { orderBy: '$key', limitToLast: 500 });
  return queueRepresentativeDirectory(rows);
}

function visitorArrivalPhoneLookupValues(phone) {
  const normalized = normalizePhone(phone);
  const values = new Set([normalized]);
  if (normalized.startsWith('0') && normalized.length >= 8) {
    const national = normalized.slice(1);
    values.add(national);
    values.add(`20${national}`);
    values.add(`0020${national}`);
  }
  return [...values].filter(Boolean);
}

function receptionVisitTimestamp(visit) {
  for (const key of ['createdAt', 'visitDate', 'updatedAt']) {
    const value = asText(visit && visit[key], 40);
    if (!value) continue;
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp)) return timestamp;
  }
  return 0;
}

function representativeNameKey(value) {
  return asText(value, 80).replace(/\s+/g, ' ').toLocaleLowerCase();
}

async function findPriorVisitorRepresentative(db, phone) {
  const snapshots = await Promise.all(visitorArrivalPhoneLookupValues(phone).map(value =>
    db.get('receptionVisits', { orderBy: 'phone', equalTo: value })
  ));
  const matches = new Map();
  for (const rows of snapshots) {
    for (const [id, value] of entries(rows)) {
      if (!value || typeof value !== 'object' || normalizePhone(value.phone) !== phone) continue;
      const repId = asText(value.repId || value.assignedRepId, 128);
      const repName = asText(value.repName || value.assignedRepName, 80);
      if (!repId && !repName) continue;
      const candidate = { ...value, id, repId, repName };
      const current = matches.get(id);
      if (!current || receptionVisitTimestamp(candidate) > receptionVisitTimestamp(current)) matches.set(id, candidate);
    }
  }

  const visits = [...matches.values()].sort((a, b) =>
    receptionVisitTimestamp(b) - receptionVisitTimestamp(a)
      || String(b.visitNo || b.id).localeCompare(String(a.visitNo || a.id), 'en', { numeric: true })
  );
  let representativeDirectory = null;
  for (const visit of visits) {
    if (visit.repId) {
      if (!isSafeKey(visit.repId)) continue;
      const representative = await db.get(`custReps/${visit.repId}`);
      const name = asText(representative && representative.name, 80);
      if (name) return { id: visit.repId, name };
      continue;
    }
    if (!visit.repName) continue;
    if (!representativeDirectory) representativeDirectory = await getQueueRepresentativeDirectory(db);
    const nameKey = representativeNameKey(visit.repName);
    const namedMatches = representativeDirectory.filter(rep => representativeNameKey(rep.name) === nameKey);
    if (namedMatches.length === 1) return namedMatches[0];
  }
  return null;
}

function randomQueueRepresentativeIndex(length) {
  if (!Number.isInteger(length) || length < 1) return -1;
  const range = 0x100000000;
  const limit = Math.floor(range / length) * length;
  const values = new Uint32Array(1);
  let value;
  do {
    crypto.getRandomValues(values);
    value = values[0];
  } while (value >= limit);
  return value % length;
}

async function resolveQueueRepresentative(db, repId, randomRep = false) {
  if (repId && randomRep) {
    throw new ApiError('invalid-argument', 'لا يمكن الجمع بين إسناد مندوب عشوائي ومندوب محدد.', 400);
  }
  if (repId) {
    if (!isSafeKey(repId)) throw new ApiError('invalid-argument', 'معرّف المندوب غير صالح.', 400);
    const rep = await db.get(`custReps/${repId}`);
    const name = asText(rep && rep.name, 80);
    if (!name) throw new ApiError('invalid-argument', 'المندوب المختار غير متاح.', 400);
    return { id: repId, name };
  }
  if (!randomRep) return { id: '', name: '' };
  const reps = await getQueueRepresentativeDirectory(db);
  if (!reps.length) throw new ApiError('failed-precondition', 'لا يوجد مندوبون متاحون للإسناد العشوائي.', 412);
  const index = randomQueueRepresentativeIndex(reps.length);
  return reps[index];
}

function queueWaitEstimate(ticketRows, service, ticketNumber, excludeId = '') {
  if (!QUEUE_DEPARTMENTS.has(service)) return { aheadCount: 0, estimatedWaitMinutes: 0 };
  const number = numeric(ticketNumber);
  const aheadCount = entries(ticketRows).filter(([id, ticket]) => id !== excludeId && ticket
    && ticket.service === service
    && QUEUE_ACTIVE_STATUSES.has(QUEUE_STATUSES.has(ticket.status) ? ticket.status : 'waiting')
    && numeric(ticket.number) < number).length;
  return {
    aheadCount,
    estimatedWaitMinutes: Math.min(180, aheadCount * QUEUE_WAIT_MINUTES_PER_TICKET)
  };
}

function invoiceNumber(value) {
  const number = parseInvoiceNumber(value);
  if (number === null) throw new ApiError('invalid-argument', 'رقم الفاتورة غير صالح.', 400);
  return number;
}

function validateDay(value) {
  const day = asText(value, 10);
  if (!isValidDay(day)) throw new ApiError('invalid-argument', 'التاريخ غير صالح.', 400);
  return day;
}

function safeKey(value) {
  const key = String(value == null ? '' : value);
  if (!isSafeKey(key)) throw new ApiError('invalid-argument', 'معرّف السجل غير صالح.', 400);
  return key;
}

function complaintCategory(value) {
  const allowed = new Set(['factory', 'rep', 'driver', 'other']);
  const category = asText(value, 20);
  if (!allowed.has(category)) throw new ApiError('invalid-argument', 'تصنيف الشكوى غير صالح.', 400);
  return category;
}

function kioskReceptionVisitId(arrivalId) {
  return `KIOSK-${arrivalId}`;
}

async function nextReceptionVisitNumber(db, year) {
  const existingVisits = await db.get('receptionVisits');
  const existingMaximum = entries(existingVisits).reduce((maximum, [, visit]) => {
    const match = String(visit && visit.visitNo || '').match(/(\d+)$/);
    return match ? Math.max(maximum, Number(match[1]) || 0) : maximum;
  }, 0);
  const allocated = await runTransaction(db, 'receptionVisitCounters/global', current =>
    Math.max(Number(current) || 0, existingMaximum) + 1
  );
  if (!allocated.committed) throw new ApiError('aborted', 'تعذر تخصيص كود زيارة فريد. حاول مرة أخرى.', 409);
  return `VIS-${year}-${String(Number(allocated.value) || 0).padStart(4, '0')}`;
}

async function ensureKioskReceptionVisit(db, { arrivalId, phone, day, actor, number, entryNo, createdAt }) {
  const id = kioskReceptionVisitId(arrivalId);
  const path = `receptionVisits/${id}`;
  const existing = await db.get(path);
  if (existing && (existing.workflowSource !== 'customer_kiosk' || existing.workflowArrivalId !== arrivalId)) {
    throw new ApiError('already-exists', 'تعذر ربط كود الزيارة بسجل الاستقبال؛ راجع الإدارة.', 409);
  }
  if (!existing) {
    const visitNo = await nextReceptionVisitNumber(db, day.slice(0, 4));
    const allocatedNumber = Math.max(0, Number(number) || 0);
    const allocatedEntryNo = asText(entryNo, 12) || String(allocatedNumber).padStart(3, '0');
    const candidate = {
      id,
      visitNo,
      visitDate: day,
      createdAt,
      updatedAt: createdAt,
      createdBy: 'شاشة استقبال العملاء',
      createdByUid: asText(actor && actor.uid, 128),
      customerName: 'زائر شاشة الاستقبال',
      phone,
      phoneLast3: phone.slice(-3),
      visitorType: 'زائر شاشة الاستقبال',
      source: 'شاشة استقبال العملاء',
      interests: [],
      requestedDetails: '',
      estArea: 0,
      estBudget: 0,
      repId: '',
      repName: '',
      temperature: 'warm',
      status: 'in_showroom',
      purchaseAmt: 0,
      invoiceNo: '',
      boughtAt: '',
      lossReason: '',
      missedProduct: '',
      nextFollowUp: '',
      notes: 'تم إنشاء سجل الزيارة تلقائيًا من رقم الموبايل على شاشة الاستقبال.',
      followUps: [],
      workflowSource: 'customer_kiosk',
      workflowArrivalId: arrivalId,
      workflowStage: 'representative',
      workflowStatus: 'waiting',
      workflowRevision: 0,
      workflowOutcome: '',
      workflowEntryNo: allocatedEntryNo,
      workflowArrivalNumber: allocatedNumber,
      workflowOrderNo: '',
      workflowQueueTicketNo: '',
      workflowUpdatedAt: createdAt
    };
    const result = await runTransaction(db, path, current => current ? undefined : candidate);
    const saved = result.value || (result.committed ? candidate : null);
    if (!saved || saved.workflowSource !== 'customer_kiosk' || saved.workflowArrivalId !== arrivalId) {
      throw new ApiError('already-exists', 'تعذر إنشاء سجل الزيارة؛ أعد المحاولة.', 409);
    }
    return saved;
  }

  const updated = await runTransaction(db, path, current => {
    if (!current || current.workflowSource !== 'customer_kiosk' || current.workflowArrivalId !== arrivalId) return undefined;
    const canCorrectPhone = current.workflowStage === 'representative'
      && current.workflowStatus === 'waiting'
      && current.status === 'in_showroom'
      && !current.repId;
    const next = { ...current };
    let changed = false;
    if (!next.visitNo) { next.visitNo = existing.visitNo; changed = true; }
    if (!next.workflowEntryNo && entryNo) { next.workflowEntryNo = asText(entryNo, 12); changed = true; }
    if (!next.workflowArrivalNumber && Number(number) > 0) { next.workflowArrivalNumber = Number(number); changed = true; }
    if (canCorrectPhone && next.phone !== phone) {
      next.phone = phone;
      next.phoneLast3 = phone.slice(-3);
      changed = true;
    }
    if (changed) next.updatedAt = createdAt;
    return changed ? next : undefined;
  });
  const saved = updated.value || existing;
  if (!saved || saved.workflowSource !== 'customer_kiosk' || saved.workflowArrivalId !== arrivalId) {
    throw new ApiError('already-exists', 'تعذر ربط كود الزيارة بسجل الاستقبال؛ راجع الإدارة.', 409);
  }
  if (!saved.visitNo) throw new ApiError('failed-precondition', 'سجل الزيارة لا يحتوي كودًا صالحًا.', 409);
  return saved;
}

async function syncKioskReceptionVisit(db, arrivalId, arrival, actor, now) {
  if (!arrival || !arrival.visitNo) return false;
  const path = `receptionVisits/${kioskReceptionVisitId(arrivalId)}`;
  const stage = visitorStageOf(arrival);
  const workflowStatus = VISITOR_ARRIVAL_STATUSES.has(arrival.status) ? arrival.status : 'waiting';
  const history = listValues(arrival.history || arrival.stageHistory);
  const workflowRevision = history.length;
  const changedAt = asText(arrival.lastMovementAt || arrival.updatedAt, 40) || new Date(now).toISOString();
  const result = await runTransaction(db, path, current => {
    if (!current || current.workflowSource !== 'customer_kiosk' || current.workflowArrivalId !== arrivalId) return undefined;
    const currentRevision = Number(current.workflowRevision) || 0;
    if (currentRevision > workflowRevision) return undefined;
    const next = {
      ...current,
      workflowRevision: Math.max(currentRevision, workflowRevision),
      workflowStage: stage,
      workflowStatus,
      workflowOutcome: ['order', 'purchased', 'no_purchase'].includes(arrival.outcome)
        ? arrival.outcome
        : current.workflowOutcome || '',
      workflowCompletedAt: workflowStatus === 'completed'
        ? asText(arrival.completedAt, 40) || current.workflowCompletedAt || changedAt
        : current.workflowCompletedAt || '',
      workflowEntryNo: asText(arrival.entryNo, 12) || current.workflowEntryNo || '',
      workflowOrderNo: asText(arrival.orderNo, 30),
      workflowQueueTicketNo: asText(arrival.queueTicketNo, 12) || current.workflowQueueTicketNo || '',
      workflowQueueService: QUEUE_DEPARTMENTS.has(arrival.queueService) ? arrival.queueService : current.workflowQueueService || '',
      workflowDeliveryRequired: arrival.deliveryRequired === true,
      workflowWindow: asText(arrival.currentStageWindow, 24),
      workflowUpdatedAt: changedAt,
      updatedAt: changedAt,
      updatedBy: asText(actor && actor.name, 80) || current.updatedBy || 'النظام'
    };
    const shippingAssignment = visitorShippingAssignmentView(arrival.shippingAssignment);
    if (shippingAssignment) {
      next.workflowShippingAssignment = shippingAssignment;
      next.workflowShippingLoadedAt = shippingAssignment.loadedAt || asText(arrival.shippingLoadedAt, 40) || current.workflowShippingLoadedAt || '';
    }
    if (arrival.assignedRepId) next.repId = asText(arrival.assignedRepId, 128);
    if (arrival.assignedRepName) next.repName = asText(arrival.assignedRepName, 80);
    if (arrival.outcome === 'no_purchase') {
      next.status = 'not_bought';
      next.lossReason = next.lossReason || 'لم يشترِ من زيارة المعرض';
      next.nextFollowUp = '';
      next.boughtAt = '';
    } else if (arrival.outcome === 'purchased' || arrival.outcome === 'order') {
      next.status = 'bought';
      next.boughtAt = asText(arrival.boughtAt, 40) || current.boughtAt || changedAt;
      next.nextFollowUp = '';
    } else if (workflowStatus === 'claimed' && stage === 'representative' && current.status === 'in_showroom') {
      next.status = 'follow_up';
    }

    const followUps = listValues(current.followUps);
    const known = new Set(followUps.map(event => asText(event && event.workflowEventKey, 300)).filter(Boolean));
    for (const event of history) {
      const eventAt = asText(event && event.at, 40);
      const eventStage = VISITOR_ARRIVAL_STAGES.has(event && event.stage) ? event.stage : 'representative';
      const action = asText(event && event.action, 24);
      const toStage = VISITOR_ARRIVAL_STAGES.has(event && event.toStage) ? event.toStage : '';
      const byName = asText(event && event.byName, 80) || 'النظام';
      const eventKey = `${eventAt}|${eventStage}|${action}|${toStage}|${byName}`.slice(0, 300);
      if (!eventAt || !action || known.has(eventKey)) continue;
      const stageNames = { representative: 'المندوب', computer: 'الكمبيوتر', cashier: 'الخزينة', shipping: 'النقل', closed: 'إغلاق الزيارة' };
      let label = 'تحديث حركة الزائر';
      if (action === 'arrived') label = 'تسجيل زائر من شاشة الاستقبال';
      else if (action === 'claimed') label = `استلام العميل في ${stageNames[eventStage] || 'القسم'}`;
      else if (action === 'transferred') label = `تحويل العميل إلى ${stageNames[toStage] || 'القسم التالي'}`;
      else if (action === 'completed') label = `إتمام الخدمة في ${stageNames[eventStage] || 'القسم'}`;
      else if (action === 'no_purchase') label = 'إغلاق الزيارة — لم يشترِ';
      else if (action === 'scheduled') label = 'تسجيل سيارة وموعد النقل';
      followUps.push({
        t: eventAt,
        by: byName,
        action: label,
        note: `${asText(arrival.visitNo, 32)}${arrival.entryNo ? ` · رقم الوصول ${asText(arrival.entryNo, 12)}` : ''}${toStage ? ` · القسم التالي ${stageNames[toStage] || ''}` : ''}${action === 'scheduled' && arrival.shippingAssignment ? ` · عربية ${arrival.shippingAssignment.car || ''} · ${arrival.shippingAssignment.time || ''}` : ''}`,
        workflowEventKey: eventKey
      });
      known.add(eventKey);
    }
    next.followUps = followUps.slice(-40);
    return next;
  });
  return !!(result.value && result.value.workflowArrivalId === arrivalId);
}

async function syncKioskReceptionVisitForResponse(db, arrivalId, arrival, actor, now, execution = {}) {
  const ctx = execution && execution.ctx;
  if (!ctx || typeof ctx.waitUntil !== 'function') {
    return syncKioskReceptionVisit(db, arrivalId, arrival, actor, now);
  }
  const syncJob = syncKioskReceptionVisit(db, arrivalId, arrival, actor, now).catch(error => {
    console.warn('visitor arrival legacy mirror sync failed:', error && (error.code || error.message) || 'error');
    return false;
  });
  ctx.waitUntil(syncJob);
  return true;
}

async function publishVisitorArrivalSignal(db, day, now, execution = {}) {
  const revision = `${Math.max(0, Math.trunc(Number(now) || Date.now()))}-${Math.random().toString(36).slice(2, 12)}`;
  const publishJob = db.put(`visitorArrivalSignals/${day}`, revision).then(() => true).catch(error => {
    console.warn('visitor arrival realtime signal failed:', error && (error.code || error.message) || 'error');
    return false;
  });
  const ctx = execution && execution.ctx;
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(publishJob);
    return true;
  }
  return publishJob;
}

function visitorArrivalKioskStatusView(id, value) {
  const row = value && typeof value === 'object' ? value : {};
  const view = visitorArrivalView(id, row);
  return {
    id: view.id,
    visitNo: view.visitNo,
    entryNo: view.entryNo,
    queueTicketNo: view.queueTicketNo,
    queueService: view.queueService,
    phoneLast3: view.phoneLast3,
    arrivedAt: view.arrivedAt,
    status: view.status,
    stage: view.stage,
    outcome: view.outcome,
    assignedRepName: view.assignedRepName,
    currentStageAssigneeName: view.currentStageAssigneeName,
    currentStageWindow: view.currentStageWindow,
    lastMovementAt: view.lastMovementAt
  };
}

function visitorArrivalReportsView(day, rows) {
  const stageKeys = ['representative', 'computer', 'cashier', 'shipping', 'closed'];
  const actionKeys = ['arrived', 'claimed', 'transferred', 'completed', 'no_purchase'];
  const blankStage = () => ({ arrivals: 0, current: 0, waiting: 0, inService: 0, claimed: 0, completed: 0, claims: 0, transfers: 0, completions: 0, noPurchase: 0 });
  const byStage = Object.fromEntries(stageKeys.map(stage => [stage, blankStage()]));
  const employeeMap = new Map();
  const statusCounts = { waiting: 0, claimed: 0, completed: 0 };
  const outcomeCounts = { order: 0, purchased: 0, no_purchase: 0 };
  let total = 0;

  for (const [, raw] of entries(rows)) {
    if (!raw || typeof raw !== 'object') continue;
    total++;
    const status = VISITOR_ARRIVAL_STATUSES.has(raw.status) ? raw.status : 'waiting';
    const stage = visitorStageOf(raw);
    const stageStats = byStage[stage] || byStage.representative;
    statusCounts[status]++;
    stageStats.current++;
    if (status === 'waiting') stageStats.waiting++;
    else if (status === 'claimed') { stageStats.claimed++; stageStats.inService++; }
    else stageStats.completed++;
    if (outcomeCounts[raw.outcome] !== undefined) outcomeCounts[raw.outcome]++;
    const currentEmployeeName = status === 'claimed'
      ? asText(raw.currentStageAssigneeName || raw.assignedRepName, 80) || 'غير محدد'
      : status === 'waiting' ? 'بانتظار الاستلام' : '';
    if (currentEmployeeName) {
      const employeeKey = `${stage}\u0000${currentEmployeeName}`;
      let employee = employeeMap.get(employeeKey);
      if (!employee) {
        employee = { stage, name: currentEmployeeName, arrivals: 0, waiting: 0, inService: 0, actions: 0, claims: 0, transfers: 0, completions: 0, noPurchase: 0 };
        employeeMap.set(employeeKey, employee);
      }
      if (status === 'waiting') employee.waiting++;
      else if (status === 'claimed') employee.inService++;
    }

    for (const event of listValues(raw.history || raw.stageHistory)) {
      const action = asText(event && event.action, 24);
      if (!actionKeys.includes(action)) continue;
      const eventStage = VISITOR_ARRIVAL_STAGES.has(event && event.stage) ? event.stage : 'representative';
      const stats = byStage[eventStage] || byStage.representative;
      const employeeName = asText(event && event.byName, 80) || 'غير محدد';
      const employeeKey = `${eventStage}\u0000${employeeName}`;
      let employee = employeeMap.get(employeeKey);
      if (!employee) {
        employee = { stage: eventStage, name: employeeName, arrivals: 0, waiting: 0, inService: 0, actions: 0, claims: 0, transfers: 0, completions: 0, noPurchase: 0 };
        employeeMap.set(employeeKey, employee);
      }
      employee.actions++;
      if (action === 'arrived') { stats.arrivals++; employee.arrivals++; }
      else if (action === 'claimed') { stats.claims++; employee.claims++; }
      else if (action === 'transferred') { stats.transfers++; employee.transfers++; }
      else if (action === 'completed' || action === 'no_purchase') {
        stats.completions++;
        employee.completions++;
        if (action === 'no_purchase') { stats.noPurchase++; employee.noPurchase++; }
      }
    }
  }

  const purchased = outcomeCounts.purchased;
  const noPurchase = outcomeCounts.no_purchase;
  const completed = statusCounts.completed;
  return {
    day,
    total,
    waiting: statusCounts.waiting,
    inService: statusCounts.claimed,
    completed,
    purchased,
    noPurchase,
    conversionPercent: total ? Math.round((purchased / total) * 100) : 0,
    statusCounts,
    outcomeCounts,
    byStage: stageKeys.map(stage => ({ stage, ...byStage[stage] })),
    byEmployee: [...employeeMap.values()].sort((a, b) => b.actions - a.actions || a.name.localeCompare(b.name, 'ar') || a.stage.localeCompare(b.stage))
  };
}

function visitorShippingAssignmentView(value) {
  if (!value || typeof value !== 'object') return null;
  const car = Number(value.car) || 0;
  return {
    day: asText(value.day, 10),
    car,
    plate: asText(value.plate, 40),
    model: asText(value.model, 80),
    driver: asText(value.driver, 80),
    slotId: asText(value.slotId, 80),
    time: asText(value.time, 10),
    slotLabel: asText(value.slotLabel, 80),
    cellKey: asText(value.cellKey, 120),
    assignedAt: asText(value.assignedAt, 40),
    loadedAt: asText(value.loadedAt, 40)
  };
}

function visitorArrivalView(id, value, actor = {}, arrivalDay = '') {
  const row = value && typeof value === 'object' ? value : {};
  const status = VISITOR_ARRIVAL_STATUSES.has(row.status) ? row.status : 'waiting';
  const stage = visitorStageOf(row);
  const assignedRepId = asText(row.assignedRepId, 128);
  const currentStageAssigneeUid = asText(row.currentStageAssigneeUid, 128);
  const claimedByMe = stage === 'representative'
    ? !!(assignedRepId && actor.repId && assignedRepId === actor.repId)
    : !!(currentStageAssigneeUid && actor.uid && currentStageAssigneeUid === actor.uid);
  const stageHistory = listValues(row.history || row.stageHistory).slice(-20).map(event => ({
    stage: VISITOR_ARRIVAL_STAGES.has(event && event.stage) ? event.stage : 'representative',
    action: asText(event && event.action, 24),
    byName: asText(event && event.byName, 80),
    window: asText(event && event.window, 24),
    at: asText(event && event.at, 40),
    toStage: VISITOR_ARRIVAL_STAGES.has(event && event.toStage) ? event.toStage : ''
  }));
  const representativeFollowUp = isRepresentativeFollowUp(row);
  const canProcessStage = status === 'claimed'
    ? claimedByMe || actor.canManageVisitors === true
    : representativeFollowUp && status === 'waiting'
      && (actor.canManageVisitors === true || !!(actor.isRep && actor.repId === assignedRepId));
  const canViewShippingAssignment = actor.canManageVisitors === true
    || !!(actor.visitorStages && actor.visitorStages.shipping === true);
  const shippingAssignment = canViewShippingAssignment ? visitorShippingAssignmentView(row.shippingAssignment) : null;
  return {
    id,
    arrivalDay: asText(arrivalDay, 10),
    visitNo: asText(row.visitNo, 40),
    entryNo: asText(row.entryNo, 12),
    queueTicketNo: asText(row.queueTicketNo, 12),
    queueService: QUEUE_DEPARTMENTS.has(row.queueService) ? row.queueService : '',
    phoneLast3: asText(row.phoneLast3, 3),
    arrivedAt: asText(row.createdAt, 40),
    status,
    stage,
    representativeFollowUp,
    outcome: ['order', 'no_purchase', 'purchased'].includes(row.outcome) ? row.outcome : '',
    orderNo: asText(row.orderNo, 30),
    deliveryRequired: row.deliveryRequired === true,
    assignedRepId,
    assignedRepName: asText(row.assignedRepName, 80),
    assignedAt: asText(row.assignedAt, 40),
    currentStageAssigneeName: asText(row.currentStageAssigneeName, 80),
    currentStageWindow: asText(row.currentStageWindow, 24),
    currentStageAssignedAt: asText(row.currentStageAssignedAt, 40),
    lastMovementAt: asText(row.lastMovementAt, 40),
    stageHistory,
    ...(shippingAssignment ? { shippingAssignment } : {}),
    canClaim: status === 'waiting'
      && !(actor.isRep && !actor.canManageVisitors && assignedRepId && assignedRepId !== actor.repId)
      && (!representativeFollowUp || !assignedRepId)
      && visitorStageCanView(actor, stage) && visitorStageCanClaim(actor, stage),
    canComplete: canProcessStage && visitorStageCanComplete(actor, stage),
    canTransfer: canProcessStage && visitorStageCanTransfer(actor, stage),
    claimedByMe
  };
}

function visitorArrivalOtherRepAssignedInfoView(item) {
  return {
    id: item.id,
    visitNo: item.visitNo,
    entryNo: item.entryNo,
    stage: item.stage,
    status: item.status,
    representativeFollowUp: item.representativeFollowUp === true,
    assignedRepName: item.assignedRepName,
    otherRepReadOnlyInfo: true,
    canClaim: false,
    canComplete: false,
    canTransfer: false
  };
}

async function restoreVisitorArrivalQueueTicket(db, day, id, row, now) {
  if (!row || asText(row.queueTicketNo, 12)) return row;
  const matches = entries(await db.get(`customerQueue/${day}`)).filter(([, ticket]) => ticket
    && ticket.visitorArrivalId === id
    && (!ticket.visitorArrivalDay || ticket.visitorArrivalDay === day)
    && asText(ticket.ticketNo, 12));
  if (matches.length !== 1) return row;
  const [ticketId, ticket] = matches[0];
  const ticketNo = asText(ticket.ticketNo, 12);
  const result = await runTransaction(db, `visitorArrivals/${day}/${id}`, current => {
    if (!current || asText(current.queueTicketNo, 12)) return undefined;
    if (current.visitNo && ticket.visitNo && current.visitNo !== ticket.visitNo) return undefined;
    return {
      ...current,
      queueTicketNo: ticketNo,
      queueTicketId: ticketId,
      ...(QUEUE_DEPARTMENTS.has(ticket.service) ? { queueService: ticket.service } : {}),
      updatedAt: new Date(now).toISOString()
    };
  });
  return result.value || row;
}

function visitorWindowLockPath(day, stage, windowNo) {
  return `visitorWindowLocks/${day}/${stage}/w${windowNo}`;
}

async function visitorWindowLockIsActive(db, day, stage, lock) {
  if (!lock || !isSafeKey(lock.arrivalId) || !isSafeKey(lock.uid)) return false;
  const row = await db.get(`visitorArrivals/${day}/${lock.arrivalId}`);
  return !!(row && row.status === 'claimed' && visitorStageOf(row) === stage
    && row.currentStageAssigneeUid === lock.uid);
}

async function clearStaleVisitorWindowLock(db, day, stage, windowNo, lock) {
  if (!lock) return false;
  const path = visitorWindowLockPath(day, stage, windowNo);
  const expectedUid = asText(lock.uid, 128);
  const expectedArrivalId = asText(lock.arrivalId, 128);
  const result = await runTransaction(db, path, current => {
    if (!current || current.uid !== expectedUid || current.arrivalId !== expectedArrivalId) return undefined;
    return null;
  });
  return result.committed;
}

async function reserveVisitorWindow(db, day, stage, actor, arrivalId, now) {
  const windowNo = visitorWindowNumber(actor && actor.visitorWindow);
  if (!windowNo) throw new ApiError('failed-precondition', 'عيّن رقم الشباك لهذا الحساب قبل تفعيل شاشة النداء.', 412);
  const path = visitorWindowLockPath(day, stage, windowNo);
  const existing = await db.get(path);
  if (existing && existing.uid === actor.uid && existing.arrivalId === arrivalId) return path;
  if (existing && await visitorWindowLockIsActive(db, day, stage, existing)) {
    const message = existing.uid === actor.uid
      ? 'أنه الخدمة المسندة إلى هذا الشباك قبل استلام زائر آخر.'
      : 'هذا الشباك مسند إلى حساب موظف آخر.';
    throw new ApiError('already-exists', message, 409);
  }
  const expectedUid = existing ? asText(existing.uid, 128) : '';
  const expectedArrivalId = existing ? asText(existing.arrivalId, 128) : '';
  const updatedAt = new Date(now).toISOString();
  const lock = { uid: actor.uid, arrivalId, window: asText(actor.visitorWindow, 24), updatedAt };
  const result = await runTransaction(db, path, current => {
    if (!expectedUid && !expectedArrivalId) return current ? undefined : lock;
    if (!current || current.uid !== expectedUid || current.arrivalId !== expectedArrivalId) return undefined;
    return lock;
  });
  if (result.committed) return path;
  const current = result.value;
  if (current && current.uid === actor.uid && current.arrivalId === arrivalId) return path;
  if (current && await visitorWindowLockIsActive(db, day, stage, current)) {
    throw new ApiError('already-exists', current.uid === actor.uid
      ? 'أنه الخدمة المسندة إلى هذا الشباك قبل استلام زائر آخر.'
      : 'هذا الشباك مسند إلى حساب موظف آخر.', 409);
  }
  throw new ApiError('aborted', 'تغيرت حالة الشباك بالتزامن؛ حدّث شاشة النداء وحاول مرة أخرى.', 409);
}

async function releaseVisitorWindowLock(db, day, stage, actor, arrivalId) {
  const windowNo = visitorWindowNumber(actor && actor.visitorWindow);
  if (!windowNo || !actor || !actor.uid) return false;
  const path = visitorWindowLockPath(day, stage, windowNo);
  const result = await runTransaction(db, path, current => {
    if (!current || current.uid !== actor.uid || current.arrivalId !== arrivalId) return undefined;
    return null;
  });
  return result.committed;
}

function visitorArrivalSequence(row) {
  const entry = Number(String(row && row.entryNo || '').replace(/\D/g, '')) || 0;
  return Number(row && row.number) || entry;
}

function visitorAssertShippingOwner(actor, row) {
  if (!actor || (!actor.canManageVisitors && !actor.visitorStages?.shipping)) {
    throw new ApiError('permission-denied', 'لا توجد صلاحية لربط موعد النقل بهذه الزيارة.', 403);
  }
  if (!row || visitorStageOf(row) !== 'shipping' || row.status !== 'claimed') {
    throw new ApiError('failed-precondition', 'يجب استلام الزيارة في قسم النقل أولاً.', 412);
  }
  if (!visitorStageOwnedByActor(actor, row, 'shipping')) {
    throw new ApiError('permission-denied', 'هذه الزيارة مسندة إلى موظف نقل آخر.', 403);
  }
}

async function autoClaimVisitorArrival(db, actor, data, now, execution = {}) {
  const stage = asText(data && data.stage, 24);
  if (!['representative', 'computer', 'cashier', 'shipping'].includes(stage)) {
    throw new ApiError('invalid-argument', 'القسم المطلوب لشاشة النداء غير صالح.', 400);
  }
  if (!visitorStageCanClaim(actor, stage)) {
    throw new ApiError('permission-denied', 'لا يمكن لهذا الحساب تشغيل شاشة نداء هذا القسم.', 403);
  }
  const windowNo = visitorWindowNumber(actor && actor.visitorWindow);
  if (!windowNo) throw new ApiError('failed-precondition', 'عيّن رقم الشباك لهذا الحساب قبل تفعيل شاشة النداء.', 412);
  const day = cairoDayKey(new Date(now));
  await ensureVisitorArrivalActiveDay(db, day);
  const path = `visitorArrivals/${day}`;
  const rows = entries(await db.get(path));
  const myActive = rows
    .filter(([, row]) => row && row.status === 'claimed' && visitorStageOf(row) === stage && row.currentStageAssigneeUid === actor.uid)
    .sort((a, b) => visitorArrivalSequence(a[1]) - visitorArrivalSequence(b[1]));
  if (myActive.length) {
    const [id, row] = myActive[0];
    await reserveVisitorWindow(db, day, stage, actor, id, now);
    const withTicket = await restoreVisitorArrivalQueueTicket(db, day, id, row, now);
    return { ok: true, alreadyClaimed: true, arrival: visitorArrivalView(id, withTicket, actor, day) };
  }

  const windowPath = visitorWindowLockPath(day, stage, windowNo);
  const currentLock = await db.get(windowPath);
  if (currentLock && await visitorWindowLockIsActive(db, day, stage, currentLock)) {
    const activeForLockedWindow = rows.find(([id, row]) => id === currentLock.arrivalId
      && row && row.status === 'claimed' && visitorStageOf(row) === stage);
    if (activeForLockedWindow) {
      const [id, row] = activeForLockedWindow;
      const withTicket = await restoreVisitorArrivalQueueTicket(db, day, id, row, now);
      return {
        ok: true,
        alreadyClaimed: true,
        callScreenOnly: true,
        arrival: visitorArrivalView(id, withTicket, actor, day)
      };
    }
  }
  const activeForWindow = rows
    .filter(([, row]) => row && row.status === 'claimed' && visitorStageOf(row) === stage
      && normalizeVisitorWindow(row.currentStageWindow) === actor.visitorWindow)
    .sort((a, b) => visitorArrivalSequence(a[1]) - visitorArrivalSequence(b[1]));
  if (activeForWindow.length) {
    const [id, row] = activeForWindow[0];
    const withTicket = await restoreVisitorArrivalQueueTicket(db, day, id, row, now);
    return {
      ok: true,
      alreadyClaimed: true,
      callScreenOnly: true,
      arrival: visitorArrivalView(id, withTicket, actor, day)
    };
  }
  if (currentLock && !(await visitorWindowLockIsActive(db, day, stage, currentLock))) {
    await clearStaleVisitorWindowLock(db, day, stage, windowNo, currentLock);
  }
  const waiting = rows
    .filter(([, row]) => row && row.status === 'waiting' && visitorStageOf(row) === stage
      && (stage !== 'representative' || (!row.assignedRepId && !isRepresentativeFollowUp(row))))
    .sort((a, b) => visitorArrivalSequence(a[1]) - visitorArrivalSequence(b[1])
      || String(a[1].createdAt || '').localeCompare(String(b[1].createdAt || ''))
      || a[0].localeCompare(b[0]));

  for (const [id] of waiting) {
    await reserveVisitorWindow(db, day, stage, actor, id, now);
    const updatedAt = new Date(now).toISOString();
    const result = await runTransaction(db, `${path}/${id}`, current => {
      if (!current || current.status !== 'waiting' || visitorStageOf(current) !== stage) return undefined;
      const assigneeName = stage === 'representative' ? actor.repName : actor.name;
      const next = {
        ...current,
        status: 'claimed',
        currentStageAssigneeUid: actor.uid,
        currentStageAssigneeName: assigneeName,
        currentStageWindow: actor.visitorWindow || '',
        currentStageAssignedAt: updatedAt,
        lastMovementAt: updatedAt,
        history: visitorHistoryWith(current, visitorHistoryEvent(stage, 'claimed', { ...actor, name: assigneeName }, updatedAt))
      };
      if (stage === 'representative') {
        next.assignedRepId = actor.repId;
        next.assignedRepName = actor.repName;
        next.assignedAt = updatedAt;
      }
      return next;
    });
    if (!result.committed) {
      await releaseVisitorWindowLock(db, day, stage, actor, id);
      const current = result.value;
      if (current && current.status === 'claimed' && visitorStageOf(current) === stage && current.currentStageAssigneeUid === actor.uid) {
        await reserveVisitorWindow(db, day, stage, actor, id, now);
        const withTicket = await restoreVisitorArrivalQueueTicket(db, day, id, current, now);
        return { ok: true, alreadyClaimed: true, arrival: visitorArrivalView(id, withTicket, actor, day) };
      }
      continue;
    }
    const withTicket = await restoreVisitorArrivalQueueTicket(db, day, id, result.value, now);
    await publishVisitorArrivalSignal(db, day, now, execution);
    await syncKioskReceptionVisitForResponse(db, id, withTicket, actor, now, execution);
    return { ok: true, called: true, arrival: visitorArrivalView(id, withTicket, actor, day) };
  }
  return { ok: true, called: false, arrival: null };
}

async function visitorInvoiceForOrder(db, orderNo) {
  const number = parseInvoiceNumber(orderNo);
  if (number === null) throw new ApiError('failed-precondition', 'لا تحتوي الزيارة على رقم طلبية صالح للنقل.', 412);
  const [numericRows, stringRows] = await Promise.all([
    db.get('custOrders', { orderBy: 'no', equalTo: number, limitToFirst: 3 }),
    db.get('custOrders', { orderBy: 'no', equalTo: String(number), limitToFirst: 3 })
  ]);
  const matches = new Map([...entries(numericRows), ...entries(stringRows)]);
  if (matches.size !== 1) throw new ApiError('failed-precondition', 'لم يتم العثور على طلبية واحدة مطابقة في سجل طلبيات العملاء.', 412);
  const [id, invoice] = [...matches.entries()][0];
  return { id, number, invoice: invoice || {} };
}

async function getVisitorShippingOptions(db, actor, data, now) {
  const arrivalDay = validateDay(data && data.day);
  const today = cairoDayKey(new Date(now));
  if (arrivalDay !== today) throw new ApiError('failed-precondition', 'يمكن اختيار خانة النقل لزيارات اليوم فقط.', 412);
  const id = safeKey(data && data.arrivalId);
  const row = await db.get(`visitorArrivals/${arrivalDay}/${id}`);
  visitorAssertShippingOwner(actor, row);
  const { id: custId, number, invoice } = await visitorInvoiceForOrder(db, row.orderNo);
  const [rawSlots, rawCars, cells] = await Promise.all([
    db.get('shippingConfig/slots'),
    db.get('shippingConfig/cars'),
    db.get(`shipping/${today}`)
  ]);
  const slots = entries(rawSlots).map(([slotId, value]) => ({
    id: slotId,
    time: asText(value && value.time, 10),
    order: Number(value && value.order) || 0,
    label: asText(value && value.label, 80)
  })).filter(slot => isSafeKey(slot.id) && /^\d{1,2}:\d{2}$/.test(slot.time))
    .sort((a, b) => a.order - b.order || a.time.localeCompare(b.time));
  const options = [];
  for (let car = 1; car <= VISITOR_SHIPPING_CAR_COUNT; car++) {
    const carKey = `c${String(car).padStart(2, '0')}`;
    const rawCar = rawCars && rawCars[carKey] && typeof rawCars[carKey] === 'object' ? rawCars[carKey] : {};
    const carInfo = {
      car,
      model: asText(rawCar.model, 80),
      plate: asText(rawCar.plate, 40),
      driver: asText(rawCar.driver, 80)
    };
    for (const slot of slots) {
      const cellKey = `c${String(car).padStart(2, '0')}_${slot.id}`;
      const current = cells && cells[cellKey] && typeof cells[cellKey] === 'object' ? cells[cellKey] : null;
      const sameInvoice = !!(current && current.custId === custId
        && (!current.visitorArrivalId || current.visitorArrivalId === id));
      if (current && !sameInvoice) continue;
      if (current && current.stage === 'delivered' && !sameInvoice) continue;
      options.push({ ...carInfo, slotId: slot.id, time: slot.time, slotLabel: slot.label, cellKey, alreadyScheduled: sameInvoice });
    }
  }
  return {
    day: today,
    orderNo: String(number),
    customer: asText(invoice.customer, 120),
    options
  };
}

async function assignVisitorShipping(db, actor, data, now, env = {}, execution = {}) {
  const arrivalDay = validateDay(data && data.day);
  const today = cairoDayKey(new Date(now));
  if (arrivalDay !== today) throw new ApiError('failed-precondition', 'يمكن ربط خانة النقل بزيارة اليوم فقط.', 412);
  const id = safeKey(data && data.arrivalId);
  const car = Number(data && data.car);
  const slotId = safeKey(data && data.slotId);
  if (!Number.isInteger(car) || car < 1 || car > VISITOR_SHIPPING_CAR_COUNT) {
    throw new ApiError('invalid-argument', 'رقم السيارة المختار غير صالح.', 400);
  }
  const arrivalPath = `visitorArrivals/${arrivalDay}/${id}`;
  const initial = await db.get(arrivalPath);
  visitorAssertShippingOwner(actor, initial);
  const existingAssignment = visitorShippingAssignmentView(initial.shippingAssignment);
  const carKey = `c${String(car).padStart(2, '0')}`;
  const cellKey = `${carKey}_${slotId}`;
  if (existingAssignment && (existingAssignment.day !== today || existingAssignment.cellKey !== cellKey)) {
    throw new ApiError('failed-precondition', 'هذه الزيارة مرتبطة بالفعل بخانة نقل أخرى.', 412);
  }
  const [slot, rawCar] = await Promise.all([
    db.get(`shippingConfig/slots/${slotId}`),
    db.get(`shippingConfig/cars/${carKey}`)
  ]);
  if (!slot || !/^\d{1,2}:\d{2}$/.test(asText(slot.time, 10))) {
    throw new ApiError('failed-precondition', 'الموعد المحدد لم يعد موجودًا في جدول الشحن.', 412);
  }
  const { id: custId, number, invoice } = await visitorInvoiceForOrder(db, initial.orderNo);
  const assignedAt = asText(existingAssignment && existingAssignment.assignedAt, 40) || new Date(now).toISOString();
  const assignment = {
    day: today,
    car,
    plate: asText(rawCar && rawCar.plate, 40),
    model: asText(rawCar && rawCar.model, 80),
    driver: asText(rawCar && rawCar.driver, 80),
    slotId,
    time: asText(slot.time, 10),
    slotLabel: asText(slot.label, 80),
    cellKey,
    assignedAt,
    assignedByUid: actor.uid,
    assignedByName: asText(actor.name, 80),
    loadedAt: asText(existingAssignment && existingAssignment.loadedAt, 40)
  };
  const cellPath = `shipping/${today}/${cellKey}`;
  const originalCell = await db.get(cellPath);
  const candidateCell = {
    ...(originalCell && typeof originalCell === 'object' ? originalCell : {}),
    custId,
    no: asText(invoice.no, 30) || String(number),
    customer: asText(invoice.customer, 200),
    phone: asText(invoice.customerPhone, 40),
    stage: originalCell && asText(originalCell.stage, 24) || 'waiting',
    cargoType: asText(originalCell && originalCell.cargoType, 60),
    cargoText: asText(originalCell && originalCell.cargoText, 200),
    note: asText(originalCell && originalCell.note, 500) || `مرتبط بزيارة ${asText(initial.visitNo, 40)}`,
    at: asText(originalCell && originalCell.at, 40) || new Date(now).toISOString(),
    by: asText(actor.name, 80),
    visitorArrivalId: id,
    visitorArrivalDay: arrivalDay,
    visitorVisitNo: asText(initial.visitNo, 40),
    visitorShippingAssignment: assignment
  };
  const cellResult = await runTransaction(db, cellPath, current => {
    if (current && current.custId !== custId) return undefined;
    if (current && current.visitorArrivalId && current.visitorArrivalId !== id) return undefined;
    if (current && current.stage === 'delivered') return undefined;
    return { ...(current || {}), ...candidateCell };
  });
  if (!cellResult.committed && !(cellResult.value && cellResult.value.custId === custId
    && cellResult.value.visitorArrivalId === id && cellResult.value.stage !== 'delivered')) {
    throw new ApiError('already-exists', 'الخانة المختارة أصبحت مشغولة أو لم تعد متاحة.', 409);
  }

  const updatedAt = new Date(now).toISOString();
  const rowResult = await runTransaction(db, arrivalPath, current => {
    if (!current || current.status !== 'claimed' || visitorStageOf(current) !== 'shipping'
      || !visitorStageOwnedByActor(actor, current, 'shipping')) return undefined;
    const currentAssignment = visitorShippingAssignmentView(current.shippingAssignment);
    if (currentAssignment && (currentAssignment.day !== today || currentAssignment.cellKey !== cellKey)) return undefined;
    if (currentAssignment && currentAssignment.cellKey === cellKey && currentAssignment.time === assignment.time
      && currentAssignment.plate === assignment.plate && currentAssignment.driver === assignment.driver) return undefined;
    return {
      ...current,
      shippingAssignment: assignment,
      lastMovementAt: updatedAt,
      history: visitorHistoryWith(current, visitorHistoryEvent('shipping', 'scheduled', actor, updatedAt, {
        shippingCellKey: cellKey,
        shippingDay: today,
        shippingTime: assignment.time
      }))
    };
  });
  const saved = rowResult.value || initial;
  const savedAssignment = visitorShippingAssignmentView(saved && saved.shippingAssignment);
  if (!saved || !savedAssignment || savedAssignment.day !== today || savedAssignment.cellKey !== cellKey) {
    if (!originalCell) {
      await runTransaction(db, cellPath, current => current && current.visitorArrivalId === id ? null : undefined);
    }
    throw new ApiError('failed-precondition', 'تغيرت حالة الزيارة؛ حدّث قائمة النقل قبل الحفظ.', 412);
  }
  await publishVisitorArrivalSignal(db, arrivalDay, now, execution);
  await syncKioskReceptionVisitForResponse(db, id, saved, actor, now, execution);
  return { ok: true, assignment: savedAssignment, arrival: visitorArrivalView(id, saved, actor, arrivalDay) };
}

async function markVisitorShippingCellLoaded(db, arrivalDay, arrivalId, arrival, actor, loadedAt) {
  const assignment = visitorShippingAssignmentView(arrival && arrival.shippingAssignment);
  const today = cairoDayKey(new Date(loadedAt));
  if (!assignment || assignment.day !== today || arrivalDay !== today) {
    throw new ApiError('failed-precondition', 'اختَر خانة في جدول اليوم وسجّل «تم التحميل» في يومها.', 412);
  }
  const cellPath = `shipping/${assignment.day}/${safeKey(assignment.cellKey)}`;
  const result = await runTransaction(db, cellPath, current => {
    if (!current || current.visitorArrivalId !== arrivalId || current.visitorArrivalDay !== arrivalDay) return undefined;
    if (current.stage === 'delivered') return undefined;
    if (current.stage === 'loaded' && current.loadedAt) return undefined;
    return {
      ...current,
      stage: 'loaded',
      loadedAt,
      loadedByUid: actor.uid,
      loadedByName: asText(actor.name, 80)
    };
  });
  const cell = result.value;
  if (!cell || cell.visitorArrivalId !== arrivalId || cell.visitorArrivalDay !== arrivalDay) {
    throw new ApiError('failed-precondition', 'تعذر التحقق من خانة الشحن المرتبطة بهذه الزيارة.', 412);
  }
  return asText(cell.loadedAt, 40) || loadedAt;
}

async function executeCall(name, data, actor, db, now, env = {}, execution = {}) {
  switch (name) {
    case 'customerQueueHealth':
      return { ready: true, provider: 'cloudflare-worker' };

    case 'getMeasurementCatalog': {
      const saved = await db.get(MEASUREMENT_CATALOG_PATH);
      return { catalog: normalizeMeasurementCatalog(saved) };
    }

    case 'saveMeasurementCatalog': {
      const catalog = normalizeMeasurementCatalog(data.catalog, { strict: true });
      catalog.updatedAt = new Date(now).toISOString();
      await db.put(MEASUREMENT_CATALOG_PATH, catalog);
      return { ok: true, catalog };
    }

    case 'createVisitorArrival': {
      const phone = normalizePhone(data.phone);
      if (phone.length < 8 || phone.length > 13) throw new ApiError('invalid-argument', 'رقم الهاتف غير صالح.', 400);
      const idempotencyKey = asText(data.idempotencyKey, 80);
      if (!/^[A-Za-z0-9_-]{24,80}$/.test(idempotencyKey)) {
        throw new ApiError('invalid-argument', 'معرّف محاولة الوصول غير صالح.', 400);
      }
      await consumeRateLimit(db, actor, 'visitorArrival', 120, 10 * 60 * 1000, now);

      const day = cairoDayKey(new Date(now));
      const createdAt = new Date(now).toISOString();
      await ensureVisitorArrivalActiveDay(db, day);
      const path = `visitorArrivals/${day}/${idempotencyKey}`;
      const ownerPath = `visitorArrivalOwners/${day}/${idempotencyKey}`;
      const phoneLast3 = phone.slice(-3);
      const [existing] = await Promise.all([db.get(path)]);
      const owner = await ensureVisitorArrivalOwner(db, ownerPath, actor.uid, createdAt);
      if (owner.uid !== actor.uid) throw new ApiError('permission-denied', 'محاولة الوصول مرتبطة بحساب آخر.', 403);

      if (existing && typeof existing === 'object') {
        let saved = existing;
        if (existing.status === 'waiting' && visitorStageOf(existing) === 'representative' && !existing.assignedRepId && existing.phoneLast3 !== phoneLast3) {
          const update = await runTransaction(db, path, current => {
            if (!current || current.status !== 'waiting' || visitorStageOf(current) !== 'representative' || current.assignedRepId) return undefined;
            return { ...current, phoneLast3, updatedAt: createdAt };
          });
          saved = update.value || existing;
        }
        const legacy = await ensureKioskReceptionVisit(db, {
          arrivalId: idempotencyKey,
          phone,
          day,
          actor,
          number: Number(saved.number) || 0,
          entryNo: asText(saved.entryNo, 12),
          createdAt
        });
        const linkUpdate = await runTransaction(db, path, current => {
          if (!current || (current.visitNo === legacy.visitNo && current.phoneLast3 === saved.phoneLast3)) return undefined;
          return {
            ...current,
            visitNo: current.visitNo || legacy.visitNo,
            phoneLast3: current.status === 'waiting' && visitorStageOf(current) === 'representative' && !current.assignedRepId
              ? phoneLast3 : current.phoneLast3,
            updatedAt: createdAt
          };
        });
        saved = linkUpdate.value || saved;
        await syncKioskReceptionVisit(db, idempotencyKey, saved, actor, now);
        return { day, arrival: visitorArrivalKioskStatusView(idempotencyKey, saved) };
      }

      const priorRepresentative = await findPriorVisitorRepresentative(db, phone);
      const legacyPath = `receptionVisits/${kioskReceptionVisitId(idempotencyKey)}`;
      const existingLegacy = await db.get(legacyPath);
      const number = Number(existingLegacy && existingLegacy.workflowArrivalNumber)
        || await nextDailyNumber(db, 'visitorArrivalCounters', day);
      const entryNo = asText(existingLegacy && existingLegacy.workflowEntryNo, 12) || String(number).padStart(3, '0');
      const legacy = await ensureKioskReceptionVisit(db, {
        arrivalId: idempotencyKey,
        phone,
        day,
        actor,
        number,
        entryNo,
        createdAt
      });
      const arrivalNumber = Number(legacy.workflowArrivalNumber) || number;
      const arrivalEntryNo = asText(legacy.workflowEntryNo, 12) || entryNo;
      const candidate = {
        number: arrivalNumber,
        entryNo: arrivalEntryNo,
        visitNo: legacy.visitNo,
        phoneLast3,
        createdAt,
        updatedAt: createdAt,
        lastMovementAt: createdAt,
        stage: 'representative',
        status: 'waiting',
        history: [visitorHistoryEvent('representative', 'arrived', actor, createdAt)],
        ...(priorRepresentative ? {
          assignedRepId: priorRepresentative.id,
          assignedRepName: priorRepresentative.name,
          assignedAt: createdAt
        } : {})
      };
      const result = await runTransaction(db, path, current => current ? undefined : candidate);
      if (!result.committed && (!result.value || typeof result.value !== 'object')) {
        throw new ApiError('aborted', 'تعذر تسجيل الوصول؛ أعد المحاولة.', 409);
      }
      const saved = result.value || candidate;
      if (result.committed) {
        const arrival = visitorArrivalView(idempotencyKey, saved);
        const pushJob = Promise.resolve()
          .then(() => notifyActiveRepresentatives(db, env, { ...arrival, id: idempotencyKey }, now, execution.fetchImpl || fetch))
          .catch(error => console.warn('visitor arrival push delivery failed:', error && error.code || error && error.message || 'error'));
        if (execution.ctx && typeof execution.ctx.waitUntil === 'function') execution.ctx.waitUntil(pushJob);
        else await pushJob;
        await publishVisitorArrivalSignal(db, day, now, execution);
      }
      await syncKioskReceptionVisit(db, idempotencyKey, saved, actor, now);
      return { day, arrival: visitorArrivalKioskStatusView(idempotencyKey, saved) };
    }

    case 'getVisitorArrivalReports': {
      const day = data.day ? validateDay(data.day) : cairoDayKey(new Date(now));
      if (day > cairoDayKey(new Date(now))) throw new ApiError('invalid-argument', 'تاريخ التقرير لا يمكن أن يكون في المستقبل.', 400);
      const rows = await db.get(`visitorArrivals/${day}`);
      return { report: visitorArrivalReportsView(day, rows) };
    }

    case 'getVisitorArrivalStatus': {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError('failed-precondition', 'يمكن متابعة زوار اليوم فقط.', 412);
      const id = safeKey(data.arrivalId);
      const [row, owner] = await Promise.all([
        db.get(`visitorArrivals/${day}/${id}`),
        db.get(`visitorArrivalOwners/${day}/${id}`)
      ]);
      if (!row || typeof row !== 'object') throw new ApiError('not-found', 'رقم الدخول غير موجود.', 404);
      if (!actor.isAdmin && (!owner || owner.uid !== actor.uid)) {
        throw new ApiError('permission-denied', 'لا يمكن متابعة حركة هذا العميل من هذا الحساب.', 403);
      }
      return { day, arrival: visitorArrivalKioskStatusView(id, row) };
    }

    case 'getVisitorArrivalsToday': {
      const day = cairoDayKey(new Date(now));
      await ensureVisitorArrivalActiveDay(db, day);
      const rows = await db.get(`visitorArrivals/${day}`);
      const rowEntries = entries(rows);
      const allItems = rowEntries.map(([id, value]) => visitorArrivalView(id, value, actor, day));
      const visibleItems = actor.canManageVisitors
        ? allItems
        : actor.isRep
          ? allItems.filter((item, index) => {
            const raw = rowEntries[index][1] && typeof rowEntries[index][1] === 'object' ? rowEntries[index][1] : {};
            const isAvailableForRep = item.stage === 'representative'
              && item.status === 'waiting'
              && !item.assignedRepId;
            const isAssignedToRep = item.assignedRepId === actor.repId;
            const isAssignedToOtherRep = item.status !== 'completed'
              && !!item.assignedRepId
              && item.assignedRepId !== actor.repId;
            const hasDepartmentAccess = item.stage !== 'representative'
              && visitorStageCanView(actor, item.stage)
              && (item.status !== 'claimed' || raw.currentStageAssigneeUid === actor.uid)
              && (!item.assignedRepId || item.assignedRepId === actor.repId);
            return isAvailableForRep || isAssignedToRep || isAssignedToOtherRep || hasDepartmentAccess;
          })
          : actor.canViewAll
            ? allItems
            : allItems.filter((item, index) => {
              const raw = rowEntries[index][1] && typeof rowEntries[index][1] === 'object' ? rowEntries[index][1] : {};
              return visitorStageCanView(actor, item.stage)
                && (item.status !== 'claimed' || raw.currentStageAssigneeUid === actor.uid);
            });
      visibleItems.sort((a, b) => String(b.arrivedAt).localeCompare(String(a.arrivedAt)) || a.entryNo.localeCompare(b.entryNo, 'en', { numeric: true }));
      const items = actor.isRep && !actor.canManageVisitors
        ? visibleItems.map(item => item.status !== 'completed'
          && !!item.assignedRepId
          && item.assignedRepId !== actor.repId
          ? visitorArrivalOtherRepAssignedInfoView(item)
          : item)
        : visibleItems;
      return { day, totalToday: items.length, items, realtimeSignals: true };
    }

    case 'autoClaimVisitorArrival':
      return autoClaimVisitorArrival(db, actor, data, now, execution);

    case 'getVisitorShippingOptions':
      return getVisitorShippingOptions(db, actor, data, now);

    case 'assignVisitorShipping':
      return assignVisitorShipping(db, actor, data, now, env, execution);

    case 'claimVisitorArrival': {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError('failed-precondition', 'يمكن استلام زوار اليوم فقط.', 412);
      const id = safeKey(data.arrivalId);
      const path = `visitorArrivals/${day}/${id}`;
      const initial = await db.get(path);
      if (!initial || typeof initial !== 'object') throw new ApiError('not-found', 'العميل غير موجود في قائمة اليوم.', 404);
      const stage = visitorStageOf(initial);
      if (!visitorStageCanClaim(actor, stage)) throw new ApiError('permission-denied', 'لا توجد صلاحية لاستلام عميل في هذه المرحلة.', 403);
      if (stage === 'representative' && actor.isRep && !actor.canManageVisitors
        && initial.assignedRepId && initial.assignedRepId !== actor.repId) {
        throw new ApiError('permission-denied', 'هذه الزيارة مسندة إلى مندوب آخر؛ لا يمكن استلامها.', 403);
      }
      if (stage === 'representative' && isRepresentativeFollowUp(initial) && initial.assignedRepId) {
        throw new ApiError('failed-precondition', 'هذه متابعة للمندوب الأصلي؛ استخدم «نقل / إتمام» دون استلام جديد.', 412);
      }
      if (initial.status !== 'waiting') {
        if (initial.status === 'claimed' && visitorStageOwnedByActor(actor, initial, stage)) {
          await syncKioskReceptionVisitForResponse(db, id, initial, actor, now, execution);
          return { ok: true, alreadyClaimed: true, arrival: visitorArrivalView(id, initial, actor, day) };
        }
        if (initial.status === 'completed') throw new ApiError('failed-precondition', 'أُغلقت حركة هذا العميل بالفعل.', 412);
        throw new ApiError('already-exists', 'استلم موظف آخر هذا العميل في المرحلة ذاتها.', 409);
      }

      const updatedAt = new Date(now).toISOString();
      const result = await runTransaction(db, path, current => {
        if (!current || visitorStageOf(current) !== stage || current.status !== 'waiting'
          || (stage === 'representative' && actor.isRep && !actor.canManageVisitors
            && current.assignedRepId && current.assignedRepId !== actor.repId)
          || (stage === 'representative' && isRepresentativeFollowUp(current) && current.assignedRepId)) return undefined;
        const assigneeName = stage === 'representative' && actor.isRep ? actor.repName : actor.name;
        const next = {
          ...current,
          status: 'claimed',
          currentStageAssigneeUid: actor.uid,
          currentStageAssigneeName: assigneeName,
          currentStageWindow: actor.visitorWindow || '',
          currentStageAssignedAt: updatedAt,
          lastMovementAt: updatedAt,
          history: visitorHistoryWith(current, visitorHistoryEvent(stage, 'claimed', { ...actor, name: assigneeName }, updatedAt))
        };
        if (stage === 'representative') {
          next.assignedRepId = actor.repId;
          next.assignedRepName = actor.repName;
          next.assignedAt = updatedAt;
        }
        return next;
      });
      if (!result.committed) {
        const current = result.value;
        if (!current) throw new ApiError('not-found', 'العميل غير موجود في قائمة اليوم.', 404);
        if (current.status === 'claimed' && visitorStageOf(current) === stage && visitorStageOwnedByActor(actor, current, stage)) {
          await syncKioskReceptionVisitForResponse(db, id, current, actor, now, execution);
          return { ok: true, alreadyClaimed: true, arrival: visitorArrivalView(id, current, actor, day) };
        }
        if (current.status === 'completed') throw new ApiError('failed-precondition', 'أُغلقت حركة هذا العميل بالفعل.', 412);
        throw new ApiError('already-exists', 'استلم موظف آخر هذا العميل في المرحلة ذاتها؛ حدّث القائمة.', 409);
      }
      await publishVisitorArrivalSignal(db, day, now, execution);
      await syncKioskReceptionVisitForResponse(db, id, result.value, actor, now, execution);
      return { ok: true, arrival: visitorArrivalView(id, result.value, actor, day) };
    }

    case 'completeVisitorArrival': {
      const day = validateDay(data.day);
      const id = safeKey(data.arrivalId);
      const path = `visitorArrivals/${day}/${id}`;
      const initial = await db.get(path);
      if (!initial || typeof initial !== 'object') throw new ApiError('not-found', 'العميل غير موجود في قائمة اليوم.', 404);
      const today = cairoDayKey(new Date(now));
      const scheduledShippingToday = visitorStageOf(initial) === 'shipping'
        && initial.status === 'claimed'
        && initial.shippingAssignment && initial.shippingAssignment.day === today;
      if (day !== today && !scheduledShippingToday) throw new ApiError('failed-precondition', 'يمكن إنهاء حركة زوار اليوم فقط؛ استثناء النقل متاح في يوم التحميل المحدد.', 412);
      if (initial.status === 'completed') {
        if (!visitorCanReadCompletedResult(actor, initial)) throw new ApiError('permission-denied', 'لا توجد صلاحية لقراءة نتيجة هذه الحركة.', 403);
        await syncKioskReceptionVisitForResponse(db, id, initial, actor, now, execution);
        return { ok: true, alreadyCompleted: true, arrival: visitorArrivalView(id, initial, actor, day) };
      }
      const stage = visitorStageOf(initial);
      const representativeFollowUpPending = stage === 'representative'
        && isRepresentativeFollowUp(initial) && initial.status === 'waiting';
      if (!visitorStageCanComplete(actor, stage)) throw new ApiError('permission-denied', 'لا توجد صلاحية لإتمام هذه المرحلة.', 403);
      if (initial.status !== 'claimed' && !representativeFollowUpPending) throw new ApiError('failed-precondition', 'استلم العميل في هذه المرحلة قبل إتمامها.', 412);
      if (!visitorStageOwnedByActor(actor, initial, stage)) throw new ApiError('permission-denied', 'هذه الحركة مسندة إلى موظف آخر.', 403);

      const outcomeInput = asText(data.outcome, 24);
      let outcome = '';
      let completionAction = 'completed';
      if (stage === 'representative') {
        if (isRepresentativeFollowUp(initial)) {
          if (initial.deliveryRequired === true) throw new ApiError('failed-precondition', 'هذا العميل يحتاج إلى النقل للخزينة ثم قسم النقل؛ لا يمكن إغلاق الزيارة قبل إتمامهما.', 412);
          if (outcomeInput !== 'purchased') throw new ApiError('invalid-argument', 'نتيجة المتابعة بعد الكمبيوتر غير صالحة.', 400);
          outcome = 'purchased';
          completionAction = 'completed';
        } else {
          if (outcomeInput !== 'no_purchase') throw new ApiError('invalid-argument', 'اختر نتيجة خدمة العميل؛ الطلب الجديد يجب نقله إلى الكمبيوتر.', 400);
          outcome = 'no_purchase';
          completionAction = 'no_purchase';
        }
      } else if (stage === 'cashier') {
        if (initial.deliveryRequired === true) throw new ApiError('failed-precondition', 'هذا العميل يحتاج إلى النقل؛ انقله إلى قسم النقل أولاً.', 412);
        if (outcomeInput && outcomeInput !== 'purchased') throw new ApiError('invalid-argument', 'نتيجة الإتمام غير صالحة.', 400);
        outcome = 'purchased';
      } else if (stage === 'shipping') {
        if (outcomeInput && outcomeInput !== 'purchased') throw new ApiError('invalid-argument', 'نتيجة الإتمام غير صالحة.', 400);
        outcome = 'purchased';
      } else {
        throw new ApiError('failed-precondition', 'يجب نقل العميل للمرحلة التالية قبل إتمام الحركة.', 412);
      }

      const completedAt = new Date(now).toISOString();
      const shippingLoadedAt = stage === 'shipping'
        ? await markVisitorShippingCellLoaded(db, day, id, initial, actor, completedAt)
        : '';
      const result = await runTransaction(db, path, current => {
        const currentRepresentativeFollowUp = stage === 'representative'
          && current && isRepresentativeFollowUp(current);
        const currentRepresentativeFollowUpPending = currentRepresentativeFollowUp && current.status === 'waiting';
        if (!current || visitorStageOf(current) !== stage
          || (current.status !== 'claimed' && !currentRepresentativeFollowUpPending)) return undefined;
        if (!visitorStageOwnedByActor(actor, current, stage)) return undefined;
        if ((stage === 'cashier' || currentRepresentativeFollowUp) && current.deliveryRequired === true) return undefined;
        const next = clearVisitorStageAssignee(current);
        return {
          ...next,
          status: 'completed',
          stage: 'closed',
          representativeFollowUp: false,
          outcome,
          ...(outcome === 'purchased' ? { boughtAt: completedAt } : {}),
          completedAt,
          completedByUid: actor.uid,
          ...(stage === 'shipping' ? {
            shippingLoadedAt,
            shippingAssignment: { ...current.shippingAssignment, loadedAt: shippingLoadedAt }
          } : {}),
          lastMovementAt: completedAt,
          history: visitorHistoryWith(current, visitorHistoryEvent(stage, completionAction, actor, completedAt, { toStage: 'closed' }))
        };
      });
      if (!result.committed) {
        const current = result.value;
        if (!current) throw new ApiError('not-found', 'العميل غير موجود في قائمة اليوم.', 404);
        if (current.status === 'completed') {
          if (!visitorCanReadCompletedResult(actor, current)) throw new ApiError('permission-denied', 'لا توجد صلاحية لقراءة نتيجة هذه الحركة.', 403);
          await syncKioskReceptionVisitForResponse(db, id, current, actor, now, execution);
          return { ok: true, alreadyCompleted: true, arrival: visitorArrivalView(id, current, actor, day) };
        }
        if (!visitorStageOwnedByActor(actor, current, stage)) throw new ApiError('permission-denied', 'هذه الحركة مسندة إلى موظف آخر.', 403);
        if (stage === 'cashier' && current.deliveryRequired === true) throw new ApiError('failed-precondition', 'هذا العميل يحتاج إلى النقل؛ انقله إلى قسم النقل أولاً.', 412);
        throw new ApiError('failed-precondition', 'تغيرت مرحلة العميل أو لم يبدأ الموظف خدمته بعد؛ حدّث القائمة.', 412);
      }
      await releaseVisitorWindowLock(db, day, stage, actor, id);
      await publishVisitorArrivalSignal(db, day, now, execution);
      await syncKioskReceptionVisitForResponse(db, id, result.value, actor, now, execution);
      return { ok: true, arrival: visitorArrivalView(id, result.value, actor, day) };
    }

    case 'transferVisitorArrival': {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError('failed-precondition', 'يمكن نقل زوار اليوم فقط.', 412);
      const id = safeKey(data.arrivalId);
      const path = `visitorArrivals/${day}/${id}`;
      const initial = await db.get(path);
      if (!initial || typeof initial !== 'object') throw new ApiError('not-found', 'العميل غير موجود في قائمة اليوم.', 404);
      const stage = visitorStageOf(initial);
      const representativeFollowUpPending = stage === 'representative'
        && isRepresentativeFollowUp(initial) && initial.status === 'waiting';
      if (!visitorStageCanTransfer(actor, stage)) throw new ApiError('permission-denied', 'لا توجد صلاحية لنقل العميل من هذه المرحلة.', 403);
      if (initial.status !== 'claimed' && !representativeFollowUpPending) throw new ApiError('failed-precondition', 'استلم العميل في هذه المرحلة قبل نقله.', 412);
      if (!visitorStageOwnedByActor(actor, initial, stage)) throw new ApiError('permission-denied', 'هذه الحركة مسندة إلى موظف آخر.', 403);

      let nextStage = '';
      let orderNo = '';
      let deliveryRequired = initial.deliveryRequired === true;
      if (stage === 'representative') {
        if (representativeFollowUpPending || isRepresentativeFollowUp(initial)) nextStage = 'cashier';
        else {
          nextStage = 'computer';
          deliveryRequired = data.deliveryRequired === true;
        }
      } else if (stage === 'computer') {
        nextStage = 'representative';
        const parsedOrderNo = parseInvoiceNumber(data.orderNo);
        if (parsedOrderNo === null) throw new ApiError('invalid-argument', 'اكتب رقم الطلبية الذي أُدخل على الكمبيوتر.', 400);
        orderNo = String(parsedOrderNo);
      } else if (stage === 'cashier' && initial.deliveryRequired === true) {
        nextStage = 'shipping';
      } else if (stage === 'cashier') {
        throw new ApiError('failed-precondition', 'لا يحتاج العميل إلى النقل؛ استخدم إتمام الشراء.', 412);
      } else {
        throw new ApiError('failed-precondition', 'لا توجد مرحلة تالية لنقل العميل إليها.', 412);
      }

      const transferredAt = new Date(now).toISOString();
      const result = await runTransaction(db, path, current => {
        const currentRepresentativeFollowUp = stage === 'representative'
          && current && isRepresentativeFollowUp(current) && current.status === 'waiting';
        if (!current || visitorStageOf(current) !== stage
          || (current.status !== 'claimed' && !currentRepresentativeFollowUp)) return undefined;
        if (!visitorStageOwnedByActor(actor, current, stage)) return undefined;
        if (stage === 'cashier' && current.deliveryRequired !== true) return undefined;
        const next = clearVisitorStageAssignee(current);
        const updated = {
          ...next,
          stage: nextStage,
          status: 'waiting',
          lastMovementAt: transferredAt,
          history: visitorHistoryWith(current, visitorHistoryEvent(stage, 'transferred', actor, transferredAt, { toStage: nextStage }))
        };
        if (stage === 'representative') {
          if (isRepresentativeFollowUp(current)) {
            updated.representativeFollowUp = false;
          } else {
            updated.outcome = 'purchased';
            updated.boughtAt = current.boughtAt || transferredAt;
            updated.deliveryRequired = deliveryRequired;
          }
        }
        if (stage === 'computer') {
          updated.orderNo = orderNo;
          updated.representativeFollowUp = true;
        }
        return updated;
      });
      if (!result.committed) {
        const current = result.value;
        if (!current) throw new ApiError('not-found', 'العميل غير موجود في قائمة اليوم.', 404);
        if (!visitorStageOwnedByActor(actor, current, stage)) throw new ApiError('permission-denied', 'هذه الحركة مسندة إلى موظف آخر.', 403);
        if (current.status === 'completed') throw new ApiError('failed-precondition', 'أُغلقت حركة هذا العميل بالفعل.', 412);
        throw new ApiError('failed-precondition', 'تغيرت مرحلة العميل أو لم تعد قابلة للنقل؛ حدّث القائمة.', 412);
      }
      await releaseVisitorWindowLock(db, day, stage, actor, id);
      await publishVisitorArrivalSignal(db, day, now, execution);
      await syncKioskReceptionVisitForResponse(db, id, result.value, actor, now, execution);
      return { ok: true, arrival: visitorArrivalView(id, result.value, actor, day) };
    }

    case 'registerVisitorPushSubscription': {
      const endpoint = asText(data.endpoint, 2048);
      if (!pushEndpointUrl(endpoint)) throw new ApiError('invalid-argument', 'عنوان إشعار Push غير مدعوم.', 400);
      const p256dh = asText(data.p256dh, 256);
      const auth = asText(data.auth, 128);
      decodePushKey(p256dh, 65, 'مفتاح الجهاز');
      decodePushKey(auth, 16, 'مفتاح التحقق');
      const subscriptionId = await uidHash(endpoint);
      const path = `visitorPushSubscriptions/${actor.repId}/${subscriptionId}`;
      const record = { uid: actor.uid, repId: actor.repId, endpoint, p256dh, auth, updatedAt: new Date(now).toISOString() };
      const result = await runTransaction(db, path, current => {
        if (current && current.uid !== actor.uid) return undefined;
        return { ...(current || {}), ...record, createdAt: current && current.createdAt || record.updatedAt };
      });
      if (!result.committed && result.value && result.value.uid !== actor.uid) {
        throw new ApiError('permission-denied', 'هذا الجهاز مرتبط بحساب مندوب آخر.', 403);
      }
      return { ok: true };
    }

    case 'removeVisitorPushSubscription': {
      const endpoint = asText(data.endpoint, 2048);
      if (!pushEndpointUrl(endpoint)) throw new ApiError('invalid-argument', 'عنوان إشعار Push غير مدعوم.', 400);
      const subscriptionId = await uidHash(endpoint);
      const path = `visitorPushSubscriptions/${actor.repId}/${subscriptionId}`;
      const result = await runTransaction(db, path, current => current && current.uid === actor.uid ? null : undefined);
      return { ok: true, removed: result.committed };
    }

    case 'getQueueRepresentatives': {
      const items = await getQueueRepresentativeDirectory(db);
      return { items };
    }

    case 'lookupCustomerInvoice': {
      const number = invoiceNumber(data.invoiceNo);
      const phone = normalizePhone(data.phone);
      if (phone.length < 8 || phone.length > 13) throw new ApiError('invalid-argument', 'رقم الهاتف غير صالح.', 400);
      await consumeRateLimit(db, actor, 'invoiceLookup', 20, 10 * 60 * 1000, now);

      const [numericRows, stringRows] = await Promise.all([
        db.get('custOrders', { orderBy: 'no', equalTo: number, limitToFirst: 3 }),
        db.get('custOrders', { orderBy: 'no', equalTo: String(number), limitToFirst: 3 })
      ]);
      const matches = new Map();
      for (const [id, invoice] of [...entries(numericRows), ...entries(stringRows)]) matches.set(id, invoice || {});
      if (matches.size !== 1) return { found: false };

      const invoice = [...matches.values()][0];
      if (!invoicePhones(invoice).includes(phone)) return { found: false };
      const amount = numeric(invoice.amount);
      const paid = numeric(invoice.paid);
      return {
        found: true,
        invoice: {
          invoiceNo: String(Math.trunc(numeric(invoice.no)) || number).padStart(4, '0'),
          customer: asText(invoice.customer, 100),
          date: asText(invoice.date, 20),
          category: asText(invoice.category, 40),
          completeness: asText(invoice.completeness, 40),
          delivery: asText(invoice.delivery, 40),
          validUntil: asText(invoice.validUntil, 20),
          amount,
          paid,
          remaining: Math.max(0, amount - paid)
        }
      };
    }

    case 'createCustomerQueueTicket': {
      const name = asText(data.name, 80);
      const phone = normalizePhone(data.phone);
      const requestedRepId = asText(data.repId, 128);
      const randomRep = data.randomRep === true;
      const requestedService = asText(data.service, 20);
      if (requestedService && !QUEUE_DEPARTMENTS.has(requestedService)) {
        throw new ApiError('invalid-argument', 'قسم الطابور غير صالح.', 400);
      }
      const service = requestedService || 'new_visitor';
      if (requestedRepId && randomRep) {
        throw new ApiError('invalid-argument', 'لا يمكن الجمع بين إسناد مندوب عشوائي ومندوب محدد.', 400);
      }
      if (requestedRepId && !isSafeKey(requestedRepId)) throw new ApiError('invalid-argument', 'معرّف المندوب غير صالح.', 400);
      if (phone.length < 8 || phone.length > 13) throw new ApiError('invalid-argument', 'رقم الهاتف غير صالح.', 400);
      await consumeRateLimit(db, actor, 'queueTicket', 60, 10 * 60 * 1000, now);

      let resolvedRep = null;
      let linkedRepresentative = null;
      const selectedRepresentative = async () => {
        if (linkedRepresentative) return linkedRepresentative;
        if (!requestedRepId && !randomRep) return null;
        if (!resolvedRep) resolvedRep = await resolveQueueRepresentative(db, requestedRepId, randomRep);
        return resolvedRep;
      };

      const day = cairoDayKey(new Date(now));
      const createdAt = new Date(now).toISOString();
      const arrivalId = asText(data.arrivalId, 80);
      const arrivalDayInput = asText(data.arrivalDay || data.day, 10);
      let linkedArrival = null;
      let linkedLegacyVisit = null;
      if (arrivalId || arrivalDayInput) {
        if (!arrivalId || !arrivalDayInput || !/^[A-Za-z0-9_-]{24,80}$/.test(arrivalId)) {
          throw new ApiError('invalid-argument', 'بيانات ربط رقم الدور بالزيارة غير صالحة.', 400);
        }
        const arrivalDay = validateDay(arrivalDayInput);
        if (arrivalDay !== day) throw new ApiError('failed-precondition', 'يمكن إصدار دور اليوم للزيارة النشطة فقط.', 412);
        const [arrival, owner, legacy] = await Promise.all([
          db.get(`visitorArrivals/${arrivalDay}/${arrivalId}`),
          db.get(`visitorArrivalOwners/${arrivalDay}/${arrivalId}`),
          db.get(`receptionVisits/${kioskReceptionVisitId(arrivalId)}`)
        ]);
        if (!arrival || !owner || owner.uid !== actor.uid) {
          throw new ApiError('permission-denied', 'لا يمكن ربط رقم الدور بمحاولة وصول من حساب آخر.', 403);
        }
        if (!legacy || legacy.workflowSource !== 'customer_kiosk' || legacy.workflowArrivalId !== arrivalId
          || normalizePhone(legacy.phone) !== phone || !/^VIS-\d{4}-\d{4,}$/.test(String(arrival.visitNo || ''))) {
          throw new ApiError('failed-precondition', 'لم يكتمل سجل الزيارة المرتبط برقم الهاتف؛ أعد تسجيل الوصول.', 412);
        }
        linkedArrival = { id: arrivalId, day: arrivalDay, row: arrival };
        linkedLegacyVisit = legacy;
        const assignedRepId = asText(arrival.assignedRepId, 128);
        if (assignedRepId) {
          if (!isSafeKey(assignedRepId)) throw new ApiError('failed-precondition', 'إسناد المندوب المرتبط بالزيارة غير صالح.', 412);
          const assignedRepName = asText(arrival.assignedRepName, 80);
          linkedRepresentative = assignedRepName
            ? { id: assignedRepId, name: assignedRepName }
            : await resolveQueueRepresentative(db, assignedRepId);
        }
      }

      let ticket;
      let ticketId = '';
      if (linkedArrival) {
        ticketId = `KIOSK-${linkedArrival.id}`;
        const ticketPath = `customerQueue/${day}/${ticketId}`;
        const existingTicket = await db.get(ticketPath);
        if (existingTicket && existingTicket.createdByUid !== actor.uid) {
          throw new ApiError('permission-denied', 'رقم الدور مرتبط بمحاولة استقبال أخرى.', 403);
        }
        if (existingTicket) {
          ticket = existingTicket;
          // Migrate an idempotently-reused ticket from older kiosk versions to the selected section.
          if (QUEUE_DEPARTMENTS.has(service) && !QUEUE_DEPARTMENTS.has(ticket.service)) {
            const migration = await runTransaction(db, ticketPath, current => {
              if (!current || current.createdByUid !== actor.uid || QUEUE_DEPARTMENTS.has(current.service)) return undefined;
              const next = { ...current, service };
              if (name && !asText(current.name, 80)) next.name = name;
              return next;
            });
            ticket = migration.value || ticket;
          }
          const ticketRepId = asText(ticket.repId, 128);
          if (linkedRepresentative || (!ticketRepId && (requestedRepId || randomRep))) {
            const representative = await selectedRepresentative();
            if (representative && representative.id) {
              const assignment = await runTransaction(db, ticketPath, current => {
                if (!current || current.createdByUid !== actor.uid) return undefined;
                if (!linkedRepresentative && asText(current.repId, 128)) return undefined;
                if (asText(current.repId, 128) === representative.id && asText(current.repName, 80) === representative.name) return undefined;
                return { ...current, repId: representative.id, repName: representative.name };
              });
              ticket = assignment.value || ticket;
            }
          }
        } else {
          const representative = await selectedRepresentative();
          const number = await nextDailyNumber(db, 'customerQueueCounters', day);
          const candidate = {
            day,
            number,
            ticketNo: String(number).padStart(3, '0'),
            phone,
            service,
            status: 'waiting',
            statusHistory: [{ status: 'waiting', at: createdAt, by: 'الكشك', byUid: actor.uid }],
            createdAt,
            createdByUid: actor.uid,
            visitorArrivalId: linkedArrival.id,
            visitorArrivalDay: linkedArrival.day,
            visitNo: linkedLegacyVisit.visitNo,
            arrivalEntryNo: asText(linkedArrival.row.entryNo, 12)
          };
          if (name) candidate.name = name;
          if (representative && representative.id) {
            candidate.repId = representative.id;
            candidate.repName = representative.name;
          }
          const result = await runTransaction(db, ticketPath, current => current ? undefined : candidate);
          ticket = result.value || (result.committed ? candidate : null);
          if (!ticket || ticket.createdByUid !== actor.uid || ticket.visitorArrivalId !== linkedArrival.id) {
            throw new ApiError('already-exists', 'تعذر تثبيت رقم الدور على الزيارة؛ أعد المحاولة.', 409);
          }
        }

        const arrivalPath = `visitorArrivals/${linkedArrival.day}/${linkedArrival.id}`;
        const arrivalUpdate = await runTransaction(db, arrivalPath, current => {
          if (!current || current.visitNo !== linkedLegacyVisit.visitNo) return undefined;
          if (current.queueTicketNo === ticket.ticketNo && current.queueTicketId === ticketId
            && (!QUEUE_DEPARTMENTS.has(ticket.service) || current.queueService === ticket.service)) return undefined;
          return {
            ...current,
            queueTicketNo: ticket.ticketNo,
            queueTicketId: ticketId,
            ...(QUEUE_DEPARTMENTS.has(ticket.service) ? { queueService: ticket.service } : {}),
            updatedAt: createdAt
          };
        });
        const savedArrival = arrivalUpdate.value || linkedArrival.row;
        await syncKioskReceptionVisit(db, linkedArrival.id, savedArrival, actor, now);
      } else {
        const representative = await selectedRepresentative();
        const number = await nextDailyNumber(db, 'customerQueueCounters', day);
        ticket = {
          day,
          number,
          ticketNo: String(number).padStart(3, '0'),
          phone,
          service,
          status: 'waiting',
          statusHistory: [{ status: 'waiting', at: createdAt, by: 'الكشك', byUid: actor.uid }],
          createdAt,
          createdByUid: actor.uid
        };
        if (name) ticket.name = name; // Retain compatibility for older trusted clients.
        if (representative && representative.id) {
          ticket.repId = representative.id;
          ticket.repName = representative.name;
        }
        ticketId = await db.post(`customerQueue/${day}`, ticket);
      }

      const publicTicket = { ticketNo: asText(ticket.ticketNo, 12), createdAt: asText(ticket.createdAt, 40) };
      const repName = asText(ticket.repName, 80);
      if (repName) publicTicket.repName = repName;
      if (QUEUE_DEPARTMENTS.has(ticket.service)) {
        const todayRows = await db.get(`customerQueue/${day}`, { orderBy: '$key', limitToLast: 500 });
        Object.assign(publicTicket, {
          service: ticket.service,
          ...queueWaitEstimate(todayRows, ticket.service, ticket.number, ticketId)
        });
      }
      if (linkedArrival) {
        publicTicket.visitNo = linkedLegacyVisit.visitNo;
        publicTicket.entryNo = asText(linkedArrival.row.entryNo, 12);
      }
      return { ticket: publicTicket };
    }

    case 'submitCustomerComplaint': {
      const name = asText(data.name, 80);
      const phone = normalizePhone(data.phone);
      const category = complaintCategory(data.category);
      const details = asText(data.details, 1500);
      if (phone.length < 8 || phone.length > 13) throw new ApiError('invalid-argument', 'رقم الهاتف غير صالح.', 400);
      if (details.length < 8) throw new ApiError('invalid-argument', 'تفاصيل الشكوى قصيرة جدًا.', 400);
      await consumeRateLimit(db, actor, 'customerComplaint', 12, 10 * 60 * 1000, now);

      const day = cairoDayKey(new Date(now));
      const sequence = await nextDailyNumber(db, 'customerComplaintCounters', day);
      const complaintNo = `C-${day.replace(/-/g, '')}-${String(sequence).padStart(3, '0')}`;
      const createdAt = new Date(now).toISOString();
      const complaint = {
        complaintNo,
        day,
        phone,
        category,
        details,
        status: 'new',
        createdAt,
        createdByUid: actor.uid
      };
      if (name) complaint.name = name; // Optional for compatibility; the kiosk collects phone only.
      await db.post('customerComplaints', complaint);
      return { complaintNo, createdAt };
    }

    case 'getCustomerQueueToday': {
      const day = cairoDayKey(new Date(now));
      const [ticketRows, counter] = await Promise.all([
        db.get(`customerQueue/${day}`, { orderBy: '$key', limitToLast: 500 }),
        db.get(`customerQueueCounters/${day}`)
      ]);
      const items = entries(ticketRows).map(([id, ticket]) => ({ id, ...(ticket || {}) }));
      items.sort((a, b) => numeric(a.number) - numeric(b.number));
      for (const item of items) {
        if (QUEUE_DEPARTMENTS.has(item.service)) {
          const status = QUEUE_STATUSES.has(item.status) ? item.status : 'waiting';
          Object.assign(item, QUEUE_ACTIVE_STATUSES.has(status)
            ? queueWaitEstimate(ticketRows, item.service, item.number, item.id)
            : { aheadCount: 0, estimatedWaitMinutes: 0 });
        }
      }
      return { day, totalToday: Number(counter) || items.length, items };
    }

    case 'getCustomerComplaints': {
      const rows = await db.get('customerComplaints', { orderBy: '$key', limitToLast: 250 });
      const items = entries(rows).map(([id, value]) => {
        const complaint = value || {};
        return {
          id,
          complaintNo: asText(complaint.complaintNo, 40),
          day: asText(complaint.day, 10),
          name: asText(complaint.name, 80),
          phone: asText(complaint.phone, 20),
          category: asText(complaint.category, 20),
          details: asText(complaint.details, 1500),
          status: COMPLAINT_STATUSES.has(complaint.status) ? complaint.status : 'new',
          createdAt: asText(complaint.createdAt, 40),
          updatedAt: asText(complaint.updatedAt, 40),
          followUps: listValues(complaint.followUps).slice(-30).map(item => ({
            at: asText(item && item.at, 40),
            by: asText(item && item.by, 80),
            note: asText(item && item.note, 1000),
            status: COMPLAINT_STATUSES.has(item && item.status) ? item.status : ''
          }))
        };
      });
      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { items };
    }

    case 'updateCustomerQueueTicket': {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError('failed-precondition', 'يمكن تحديث تذاكر اليوم فقط.', 412);
      const id = safeKey(data.ticketId);
      const status = asText(data.status, 20);
      if (!QUEUE_STATUSES.has(status)) throw new ApiError('invalid-argument', 'حالة التذكرة غير صالحة.', 400);
      const updatedAt = new Date(now).toISOString();
      const result = await runTransaction(db, `customerQueue/${day}/${id}`, current => {
        if (!current || typeof current !== 'object') return undefined;
        const currentStatus = QUEUE_STATUSES.has(current.status) ? current.status : 'waiting';
        if (currentStatus !== status && !QUEUE_TRANSITIONS[currentStatus].has(status)) return undefined;
        if (currentStatus === status) return current;
        const history = listValues(current.statusHistory);
        // Preserve a legacy call event the first time an older ticket is advanced from called.
        if (!history.length && currentStatus === 'called' && current.updatedAt) {
          history.push({
            status: 'called',
            at: asText(current.updatedAt, 40),
            by: asText(current.updatedBy, 80) || 'الاستقبال',
            byUid: asText(current.updatedByUid, 128)
          });
        }
        history.push({
          status,
          at: updatedAt,
          by: asText(actor.name, 80) || 'موظف الاستقبال',
          byUid: asText(actor.uid, 128)
        });
        return {
          ...current,
          status,
          statusHistory: history.slice(-60),
          updatedAt,
          updatedBy: actor.name,
          updatedByUid: actor.uid
        };
      });
      if (!result.committed) throw new ApiError('failed-precondition', 'تغيرت حالة التذكرة أو لم تعد متاحة؛ حدّث القائمة.', 412);
      return { ok: true };
    }

    case 'updateCustomerComplaint': {
      const id = safeKey(data.complaintId);
      const status = asText(data.status, 20);
      const note = asText(data.followUpNote, 1000);
      if (!COMPLAINT_STATUSES.has(status)) throw new ApiError('invalid-argument', 'حالة الشكوى غير صالحة.', 400);
      if (!note && status === 'in_progress') throw new ApiError('invalid-argument', 'اكتب ملاحظة المتابعة.', 400);
      const updatedAt = new Date(now).toISOString();
      const result = await runTransaction(db, `customerComplaints/${id}`, current => {
        if (!current || typeof current !== 'object') return undefined;
        const history = listValues(current.followUps);
        history.push({
          at: updatedAt,
          by: actor.name,
          byUid: actor.uid,
          note: note || `تم تحديث الحالة إلى: ${COMPLAINT_STATUS_LABELS[status]}`,
          status
        });
        return {
          ...current,
          status,
          updatedAt,
          updatedBy: actor.name,
          updatedByUid: actor.uid,
          followUps: history.slice(-30)
        };
      });
      if (!result.committed) throw new ApiError('not-found', 'الشكوى غير موجودة.', 404);
      return { ok: true };
    }

    default:
      throw new ApiError('not-found', 'العملية غير معروفة.', 404);
  }
}

function configuredOrigins(env) {
  return String(env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean);
}

function responseHeaders(request, env) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Origin'
  });
  const origin = request.headers.get('Origin');
  if (origin && configuredOrigins(env).includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Access-Control-Max-Age', '600');
  }
  return headers;
}

function jsonResponse(request, env, body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(request, env) });
}

function errorStatus(error) {
  if (Number.isInteger(error && error.status)) return error.status;
  return 500;
}

export async function handleApiRequest(request, env, dependencies = {}) {
  const origin = request.headers.get('Origin');
  if (origin && !configuredOrigins(env).includes(origin)) {
    return jsonResponse(request, env, { error: { code: 'permission-denied', message: 'مصدر الطلب غير مسموح.' } }, 403);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: responseHeaders(request, env) });
  }
  if (request.method !== 'POST') {
    return jsonResponse(request, env, { error: { code: 'invalid-argument', message: 'استخدم POST لهذه العملية.' } }, 405);
  }

  const url = new URL(request.url);
  const routeMatch = url.pathname.match(/^\/api\/([A-Za-z][A-Za-z0-9]+)\/?$/);
  const name = routeMatch && routeMatch[1];
  if (!name || !CALLABLE_NAMES.has(name)) {
    return jsonResponse(request, env, { error: { code: 'not-found', message: 'العملية غير معروفة.' } }, 404);
  }

  const contentLength = Number(request.headers.get('Content-Length')) || 0;
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse(request, env, { error: { code: 'invalid-argument', message: 'حجم الطلب أكبر من المسموح.' } }, 413);
  }

  let data;
  try {
    const text = await request.text();
    if (encoder.encode(text).byteLength > MAX_BODY_BYTES) {
      return jsonResponse(request, env, { error: { code: 'invalid-argument', message: 'حجم الطلب أكبر من المسموح.' } }, 413);
    }
    data = text ? JSON.parse(text) : {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
  } catch {
    return jsonResponse(request, env, { error: { code: 'invalid-argument', message: 'صيغة الطلب غير صالحة.' } }, 400);
  }

  const authorization = request.headers.get('Authorization') || '';
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return jsonResponse(request, env, { error: { code: 'unauthenticated', message: 'سجّل الدخول بحساب الاستقبال أولاً.' } }, 401);
  }

  try {
    const fetchImpl = dependencies.fetchImpl || fetch;
    const claims = dependencies.verifyToken
      ? await dependencies.verifyToken(tokenMatch[1])
      : await verifyFirebaseIdToken(tokenMatch[1], env.FIREBASE_PROJECT_ID, {
        fetchImpl,
        jwksUrl: dependencies.jwksUrl,
        now: dependencies.now
      });
    const db = dependencies.db || createRtdbClient(env, { fetchImpl, now: dependencies.now });
    let actor;
    if (name === 'getVisitorArrivalsToday') {
      actor = await requireVisitorActor(claims, db, { allowManager: true, allowRep: true, allowStage: true, allowView: true });
    } else if (name === 'getVisitorArrivalReports') {
      actor = await requireVisitorActor(claims, db, { allowManager: true, allowReports: true });
    } else if (name === 'getVisitorArrivalStatus') {
      actor = await requireRole(claims, ['reception.kiosk'], db);
    } else if (name === 'registerVisitorPushSubscription' || name === 'removeVisitorPushSubscription') {
      actor = await requireVisitorActor(claims, db, { allowRep: true, requireRep: true });
    } else if (name === 'claimVisitorArrival' || name === 'autoClaimVisitorArrival'
      || name === 'completeVisitorArrival' || name === 'transferVisitorArrival'
      || name === 'getVisitorShippingOptions' || name === 'assignVisitorShipping') {
      actor = await requireVisitorActor(claims, db, { allowManager: true, allowRep: true, allowStage: true });
    } else {
      const allowedPermissions = name === 'customerQueueHealth'
        ? ['reception.kiosk', 'reception.queue.manage', 'reception.measurement.catalog.manage']
        : name === 'getMeasurementCatalog'
          ? ['reception.kiosk', 'reception.queue.manage', 'reception.measurement.catalog.manage']
          : name === 'saveMeasurementCatalog'
            ? ['reception.measurement.catalog.manage']
            : name === 'getQueueRepresentatives' || name === 'lookupCustomerInvoice' ||
              name === 'createCustomerQueueTicket' || name === 'submitCustomerComplaint' || name === 'createVisitorArrival'
              ? ['reception.kiosk']
              : ['reception.queue.manage'];
      actor = await requireRole(claims, allowedPermissions, db);
    }
    const now = (dependencies.now || Date.now)();
    const result = await executeCall(name, data, actor, db, now, env, {
      ctx: dependencies.ctx,
      fetchImpl: dependencies.pushFetchImpl || fetchImpl
    });
    return jsonResponse(request, env, result, 200);
  } catch (error) {
    const apiError = error instanceof ApiError
      ? error
      : new ApiError('internal', 'حدث خطأ داخلي. حاول مرة أخرى أو راجع مسؤول النظام.', 500);
    return jsonResponse(request, env, {
      error: { code: apiError.code, message: apiError.message }
    }, errorStatus(apiError));
  }
}

export function resetCachesForTests() {
  jwksCache.clear();
  accessTokenCache.clear();
}

export default {
  fetch(request, env, ctx) {
    return handleApiRequest(request, env, { ctx });
  }
};
