// Paste-ready single-file bundle for the Cloudflare Dashboard editor.
// Generated from src/index.js and src/validation.js with Wrangler; do not add secrets here.
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/validation.js
var PHONE_DIGITS = Object.freeze({
  "\u0660": "0",
  "\u0661": "1",
  "\u0662": "2",
  "\u0663": "3",
  "\u0664": "4",
  "\u0665": "5",
  "\u0666": "6",
  "\u0667": "7",
  "\u0668": "8",
  "\u0669": "9",
  "\u06F0": "0",
  "\u06F1": "1",
  "\u06F2": "2",
  "\u06F3": "3",
  "\u06F4": "4",
  "\u06F5": "5",
  "\u06F6": "6",
  "\u06F7": "7",
  "\u06F8": "8",
  "\u06F9": "9"
});
function asText(value, max = 200) {
  return String(value == null ? "" : value).trim().slice(0, max);
}
__name(asText, "asText");
function latinDigits(value) {
  return String(value == null ? "" : value).replace(/[٠-٩۰-۹]/g, (ch) => PHONE_DIGITS[ch] || ch);
}
__name(latinDigits, "latinDigits");
function normalizePhone(value) {
  let digits = latinDigits(value).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = "0" + digits.slice(4);
  else if (digits.startsWith("20") && digits.length >= 12) digits = "0" + digits.slice(2);
  else if (digits.length === 10 && digits.startsWith("1")) digits = "0" + digits;
  return digits;
}
__name(normalizePhone, "normalizePhone");
function parseInvoiceNumber(value) {
  const digits = latinDigits(asText(value, 40));
  if (!/^\d{1,12}$/.test(digits)) return null;
  const number = Number(digits);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}
__name(parseInvoiceNumber, "parseInvoiceNumber");
function cairoDayKey(date = /* @__PURE__ */ new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}
__name(cairoDayKey, "cairoDayKey");
function isValidDay(value) {
  const day = String(value == null ? "" : value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [year, month, date] = day.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === date;
}
__name(isValidDay, "isValidDay");
function isSafeKey(value) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(String(value == null ? "" : value));
}
__name(isSafeKey, "isSafeKey");
function numeric(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}
__name(numeric, "numeric");
function listValues(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") return Object.values(value);
  return [];
}
__name(listValues, "listValues");
function invoicePhones(invoice) {
  const phones = [];
  for (const entry of listValues(invoice && invoice.customerPhones)) {
    const phone = normalizePhone(typeof entry === "string" ? entry : entry && entry.phone);
    if (phone) phones.push(phone);
  }
  const fallback = normalizePhone(invoice && invoice.customerPhone);
  if (fallback) phones.push(fallback);
  return [...new Set(phones)];
}
__name(invoicePhones, "invoicePhones");
function permissionAllowed(permissions, permission) {
  if (Array.isArray(permissions)) return permissions.includes(permission);
  if (!permissions || typeof permissions !== "object") return false;
  const key = String(permission).replace(/\./g, "_");
  return permissions[key] === true;
}
__name(permissionAllowed, "permissionAllowed");

// src/index.js
var encoder = new TextEncoder();
var decoder = new TextDecoder();
var JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
var OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
var GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/firebase.database"
].join(" ");
var MAX_BODY_BYTES = 16 * 1024;
var jwksCache = /* @__PURE__ */ new Map();
var accessTokenCache = /* @__PURE__ */ new Map();
var ApiError = class extends Error {
  static {
    __name(this, "ApiError");
  }
  constructor(code, message, status = 500) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
};
var QUEUE_STATUSES = /* @__PURE__ */ new Set(["waiting", "called", "in_service", "completed", "cancelled"]);
var QUEUE_TRANSITIONS = {
  waiting: /* @__PURE__ */ new Set(["called", "cancelled"]),
  called: /* @__PURE__ */ new Set(["waiting", "in_service", "cancelled"]),
  in_service: /* @__PURE__ */ new Set(["waiting", "completed", "cancelled"]),
  completed: /* @__PURE__ */ new Set(),
  cancelled: /* @__PURE__ */ new Set()
};
var COMPLAINT_STATUSES = /* @__PURE__ */ new Set(["new", "in_progress", "resolved", "rejected"]);
var COMPLAINT_STATUS_LABELS = {
  new: "\u062C\u062F\u064A\u062F\u0629",
  in_progress: "\u0642\u064A\u062F \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629",
  resolved: "\u062A\u0645 \u0627\u0644\u062D\u0644",
  rejected: "\u0645\u063A\u0644\u0642\u0629"
};
var VISITOR_ARRIVAL_STATUSES = /* @__PURE__ */ new Set(["waiting", "claimed", "completed"]);
var VISITOR_ARRIVAL_STAGES = /* @__PURE__ */ new Set(["representative", "computer", "cashier", "shipping", "closed"]);
var VISITOR_STAGE_PERMISSIONS = {
  computer: "reception.visitors.computer",
  cashier: "reception.visitors.cashier",
  shipping: "reception.visitors.shipping"
};
var PUSH_ENDPOINT_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
  "notify.windows.com"
];
var CALLABLE_NAMES = /* @__PURE__ */ new Set([
  "customerQueueHealth",
  "getQueueRepresentatives",
  "lookupCustomerInvoice",
  "createCustomerQueueTicket",
  "submitCustomerComplaint",
  "getCustomerQueueToday",
  "updateCustomerQueueTicket",
  "getCustomerComplaints",
  "updateCustomerComplaint",
  "createVisitorArrival",
  "getVisitorArrivalsToday",
  "getVisitorArrivalReports",
  "getVisitorArrivalStatus",
  "claimVisitorArrival",
  "completeVisitorArrival",
  "transferVisitorArrival",
  "registerVisitorPushSubscription",
  "removeVisitorPushSubscription"
]);
function base64UrlEncode(value) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
__name(base64UrlEncode, "base64UrlEncode");
function base64UrlDecode(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}
__name(base64UrlDecode, "base64UrlDecode");
function base64Decode(value) {
  const normalized = String(value).replace(/\s/g, "");
  const binary = atob(normalized);
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}
__name(base64Decode, "base64Decode");
function parseJwtPart(value) {
  return JSON.parse(decoder.decode(base64UrlDecode(value)));
}
__name(parseJwtPart, "parseJwtPart");
function maxAgeFromCacheControl(value) {
  const match = String(value || "").match(/(?:^|,)\s*max-age=(\d+)/i);
  return match ? Math.max(60, Number(match[1]) || 0) : 1800;
}
__name(maxAgeFromCacheControl, "maxAgeFromCacheControl");
async function getFirebaseJwks(fetchImpl = fetch, url = JWKS_URL, now = Date.now) {
  const cached = jwksCache.get(url);
  if (cached && cached.expiresAt > now()) return cached.keys;
  let response;
  try {
    response = await fetchImpl(url, { headers: { Accept: "application/json" } });
  } catch {
    throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u062C\u0644\u0633\u0629 Firebase \u062D\u0627\u0644\u064A\u064B\u0627.", 503);
  }
  if (!response.ok) throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 \u062C\u0644\u0633\u0629 Firebase \u062D\u0627\u0644\u064A\u064B\u0627.", 503);
  const body = await response.json().catch(() => null);
  if (!body || !Array.isArray(body.keys)) throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0642\u0631\u0627\u0621\u0629 \u0645\u0641\u0627\u062A\u064A\u062D \u0627\u0644\u062A\u062D\u0642\u0642 \u0645\u0646 Firebase.", 503);
  const ttl = maxAgeFromCacheControl(response.headers.get("Cache-Control"));
  jwksCache.set(url, { keys: body.keys, expiresAt: now() + ttl * 1e3 });
  return body.keys;
}
__name(getFirebaseJwks, "getFirebaseJwks");
async function verifyFirebaseIdToken(token, projectId, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const jwksUrl = options.jwksUrl || JWKS_URL;
  const nowMs = (options.now || Date.now)();
  const nowSeconds = Math.floor(nowMs / 1e3);
  const invalid = /* @__PURE__ */ __name(() => {
    throw new ApiError("unauthenticated", "\u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u062D\u0633\u0627\u0628 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0623\u0648\u0644\u0627\u064B.", 401);
  }, "invalid");
  if (!token || typeof token !== "string" || token.length > 12e3) invalid();
  const parts = token.split(".");
  if (parts.length !== 3) invalid();
  let header;
  let claims;
  try {
    header = parseJwtPart(parts[0]);
    claims = parseJwtPart(parts[1]);
  } catch {
    invalid();
  }
  if (!header || header.alg !== "RS256" || !header.kid || !claims) invalid();
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) invalid();
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) invalid();
  if (!Number.isFinite(Number(claims.exp)) || Number(claims.exp) <= nowSeconds) invalid();
  if (!Number.isFinite(Number(claims.iat)) || Number(claims.iat) > nowSeconds + 300) invalid();
  if (!Number.isFinite(Number(claims.auth_time)) || Number(claims.auth_time) > nowSeconds + 300) invalid();
  const keys = await getFirebaseJwks(fetchImpl, jwksUrl, options.now || Date.now);
  const jwk = keys.find((key) => key && key.kid === header.kid && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
  if (!jwk) invalid();
  let publicKey;
  try {
    publicKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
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
__name(verifyFirebaseIdToken, "verifyFirebaseIdToken");
function readServiceAccount(env) {
  let account;
  try {
    account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || "");
  } catch {
    throw new ApiError("failed-precondition", "\u0625\u0639\u062F\u0627\u062F \u0645\u0641\u062A\u0627\u062D \u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644.", 503);
  }
  if (!account || !account.client_email || !account.private_key || !account.project_id) {
    throw new ApiError("failed-precondition", "\u0625\u0639\u062F\u0627\u062F \u0645\u0641\u062A\u0627\u062D \u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644.", 503);
  }
  if (account.project_id !== env.FIREBASE_PROJECT_ID) {
    throw new ApiError("failed-precondition", "\u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 \u0644\u0627 \u064A\u0637\u0627\u0628\u0642 \u0645\u0634\u0631\u0648\u0639 Firebase \u0627\u0644\u0645\u062D\u062F\u062F.", 503);
  }
  return account;
}
__name(readServiceAccount, "readServiceAccount");
async function createGoogleAccessToken(env, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = (options.now || Date.now)();
  const account = readServiceAccount(env);
  const cached = accessTokenCache.get(account.client_email);
  if (cached && cached.expiresAt > now + 6e4) return cached.accessToken;
  const privateKeyText = String(account.private_key).replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  let privateKey;
  try {
    privateKey = await crypto.subtle.importKey(
      "pkcs8",
      base64Decode(privateKeyText),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"]
    );
  } catch {
    throw new ApiError("failed-precondition", "\u0645\u0641\u062A\u0627\u062D \u062D\u0633\u0627\u0628 \u0627\u0644\u062E\u062F\u0645\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 503);
  }
  const issuedAt = Math.floor(now / 1e3);
  const header = { alg: "RS256", typ: "JWT" };
  if (account.private_key_id) header.kid = account.private_key_id;
  const claims = {
    iss: account.client_email,
    scope: GOOGLE_SCOPES,
    aud: OAUTH_TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600
  };
  const unsigned = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}`;
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, encoder.encode(unsigned)));
  const assertion = `${unsigned}.${base64UrlEncode(signature)}`;
  let response;
  try {
    response = await fetchImpl(OAUTH_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion
      })
    });
  } catch {
    throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u062E\u062F\u0645\u0629 Firebase \u062D\u0627\u0644\u064A\u064B\u0627.", 503);
  }
  const tokenBody = await response.json().catch(() => null);
  if (!response.ok || !tokenBody || !tokenBody.access_token) {
    throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u062C\u0644\u0633\u0629 \u0622\u0645\u0646\u0629 \u0644\u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A.", 503);
  }
  const expiresIn = Math.max(60, Number(tokenBody.expires_in) || 3600);
  accessTokenCache.set(account.client_email, {
    accessToken: tokenBody.access_token,
    expiresAt: now + expiresIn * 1e3
  });
  return tokenBody.access_token;
}
__name(createGoogleAccessToken, "createGoogleAccessToken");
function encodePath(path) {
  return String(path).split("/").filter(Boolean).map((segment) => encodeURIComponent(segment)).join("/");
}
__name(encodePath, "encodePath");
function queryString(query = {}) {
  const params = new URLSearchParams();
  if (query.orderBy !== void 0) params.set("orderBy", JSON.stringify(query.orderBy));
  for (const key of ["equalTo", "startAt", "endAt"]) {
    if (query[key] !== void 0) params.set(key, JSON.stringify(query[key]));
  }
  for (const key of ["limitToFirst", "limitToLast"]) {
    if (query[key] !== void 0) params.set(key, String(query[key]));
  }
  const result = params.toString();
  return result ? `?${result}` : "";
}
__name(queryString, "queryString");
function createRtdbClient(env, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || Date.now;
  const baseUrl = String(env.FIREBASE_DATABASE_URL || "").replace(/\/+$/, "");
  if (!/^https:\/\//i.test(baseUrl)) throw new ApiError("failed-precondition", "\u0631\u0627\u0628\u0637 \u0642\u0627\u0639\u062F\u0629 Firebase \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 503);
  async function request(path, method, config = {}) {
    const safePath = encodePath(path);
    const url = `${baseUrl}/${safePath}.json${queryString(config.query)}`;
    const headers = new Headers({ Accept: "application/json" });
    if (config.body !== void 0) headers.set("Content-Type", "application/json");
    if (config.wantEtag) headers.set("X-Firebase-ETag", "true");
    if (config.ifMatch !== void 0) headers.set("If-Match", config.ifMatch);
    for (let authAttempt = 0; authAttempt < 2; authAttempt++) {
      const accessToken = await createGoogleAccessToken(env, { fetchImpl, now });
      headers.set("Authorization", `Bearer ${accessToken}`);
      let response;
      try {
        response = await fetchImpl(url, {
          method,
          headers,
          body: config.body === void 0 ? void 0 : JSON.stringify(config.body)
        });
      } catch {
        throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0627\u0644\u0627\u062A\u0635\u0627\u0644 \u0628\u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u062D\u0627\u0644\u064A\u064B\u0627.", 503);
      }
      if (response.status === 401 && authAttempt === 0) {
        const account = readServiceAccount(env);
        accessTokenCache.delete(account.client_email);
        continue;
      }
      const text = await response.text().catch(() => "");
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          throw new ApiError("internal", "\u0627\u0633\u062A\u062C\u0627\u0628\u0629 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629.");
        }
      }
      if (response.status === 412) return { status: 412, data, etag: response.headers.get("ETag") };
      if (!response.ok) {
        throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0625\u0643\u0645\u0627\u0644 \u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u0639\u0644\u0649 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A.", 503);
      }
      return { status: response.status, data, etag: response.headers.get("ETag") };
    }
    throw new ApiError("unavailable", "\u0627\u0646\u062A\u0647\u062A \u062C\u0644\u0633\u0629 \u0642\u0627\u0639\u062F\u0629 \u0627\u0644\u0628\u064A\u0627\u0646\u0627\u062A. \u0623\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629.", 503);
  }
  __name(request, "request");
  return {
    async get(path, query = void 0) {
      return (await request(path, "GET", { query })).data;
    },
    async getWithEtag(path) {
      const result = await request(path, "GET", { wantEtag: true });
      if (!result.etag) throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0628\u062F\u0621 \u062A\u062D\u062F\u064A\u062B \u0622\u0645\u0646 \u0644\u0644\u0628\u064A\u0627\u0646\u0627\u062A.", 503);
      return { data: result.data, etag: result.etag };
    },
    async put(path, value, options2 = {}) {
      return request(path, "PUT", { body: value, ifMatch: options2.ifMatch });
    },
    async post(path, value) {
      const result = await request(path, "POST", { body: value });
      const key = result.data && result.data.name;
      if (!key || !isSafeKey(key)) throw new ApiError("unavailable", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0645\u0639\u0631\u0651\u0641 \u0644\u0644\u0633\u062C\u0644.", 503);
      return key;
    }
  };
}
__name(createRtdbClient, "createRtdbClient");
async function runTransaction(db, path, update, maxAttempts = 20) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const snapshot = await db.getWithEtag(path);
    const next = update(snapshot.data);
    if (next === void 0) return { committed: false, value: snapshot.data };
    const result = await db.put(path, next, { ifMatch: snapshot.etag });
    if (result.status === 412) continue;
    return { committed: true, value: next };
  }
  throw new ApiError("aborted", "\u062A\u0639\u0627\u0631\u0636\u062A \u0639\u062F\u0629 \u062A\u062D\u062F\u064A\u062B\u0627\u062A \u0645\u062A\u0632\u0627\u0645\u0646\u0629\u061B \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649.", 409);
}
__name(runTransaction, "runTransaction");
async function uidHash(uid) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(String(uid))));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
__name(uidHash, "uidHash");
function concatBytes(...parts) {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}
__name(concatBytes, "concatBytes");
function pushEndpointUrl(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const allowedHost = PUSH_ENDPOINT_HOSTS.some((suffix) => host === suffix || suffix === "notify.windows.com" && host.endsWith(".notify.windows.com"));
  if (url.protocol !== "https:" || url.username || url.password || url.port || !allowedHost) return null;
  return url;
}
__name(pushEndpointUrl, "pushEndpointUrl");
function decodePushKey(value, expectedLength, label) {
  let bytes;
  try {
    bytes = base64UrlDecode(String(value || ""));
  } catch {
    throw new ApiError("invalid-argument", `${label} \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.`, 400);
  }
  if (bytes.length !== expectedLength) throw new ApiError("invalid-argument", `${label} \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.`, 400);
  return bytes;
}
__name(decodePushKey, "decodePushKey");
function readVapidJwk(env) {
  const raw = String(env.VAPID_PRIVATE_JWK || "").trim();
  if (!raw) return null;
  let jwk;
  try {
    jwk = JSON.parse(raw);
  } catch {
    throw new ApiError("failed-precondition", "\u0625\u0639\u062F\u0627\u062F \u0645\u0641\u062A\u0627\u062D \u0625\u0634\u0639\u0627\u0631\u0627\u062A Push \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 503);
  }
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.x || !jwk.y || !jwk.d) {
    throw new ApiError("failed-precondition", "\u0625\u0639\u062F\u0627\u062F \u0645\u0641\u062A\u0627\u062D \u0625\u0634\u0639\u0627\u0631\u0627\u062A Push \u063A\u064A\u0631 \u0645\u0643\u062A\u0645\u0644.", 503);
  }
  return jwk;
}
__name(readVapidJwk, "readVapidJwk");
function vapidPublicKeyBytes(jwk) {
  const x = base64UrlDecode(jwk.x);
  const y = base64UrlDecode(jwk.y);
  if (x.length !== 32 || y.length !== 32) throw new ApiError("failed-precondition", "\u0645\u0641\u062A\u0627\u062D Push \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 503);
  return concatBytes(new Uint8Array([4]), x, y);
}
__name(vapidPublicKeyBytes, "vapidPublicKeyBytes");
async function hmacSha256(keyBytes, inputBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, inputBytes));
}
__name(hmacSha256, "hmacSha256");
async function hkdfExpand(prk, info, length) {
  let output = new Uint8Array(0);
  let previous = new Uint8Array(0);
  for (let counter = 1; output.length < length; counter++) {
    previous = await hmacSha256(prk, concatBytes(previous, info, new Uint8Array([counter])));
    output = concatBytes(output, previous);
  }
  return output.slice(0, length);
}
__name(hkdfExpand, "hkdfExpand");
async function encryptWebPushPayload(subscription, payload) {
  const clientPublicBytes = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  if (clientPublicBytes.length !== 65 || clientPublicBytes[0] !== 4 || authSecret.length !== 16) {
    throw new ApiError("invalid-argument", "\u0627\u0634\u062A\u0631\u0627\u0643 Push \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
  }
  const clientPublicKey = await crypto.subtle.importKey(
    "raw",
    clientPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: clientPublicKey },
    ephemeral.privateKey,
    256
  ));
  const authPrk = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(encoder.encode("WebPush: info\0"), clientPublicBytes, serverPublicBytes);
  const inputKeyMaterial = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmacSha256(salt, inputKeyMaterial);
  const contentKey = await hkdfExpand(prk, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, encoder.encode("Content-Encoding: nonce\0"), 12);
  const plain = concatBytes(encoder.encode(String(payload)), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", contentKey, { name: "AES-GCM" }, false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, plain));
  const recordSize = new Uint8Array([0, 0, 16, 0]);
  return concatBytes(salt, recordSize, new Uint8Array([serverPublicBytes.length]), serverPublicBytes, cipher);
}
__name(encryptWebPushPayload, "encryptWebPushPayload");
async function createVapidAuthorization(url, jwk, now, tokenCache = /* @__PURE__ */ new Map(), subjectValue = "") {
  const publicKeyBytes = vapidPublicKeyBytes(jwk);
  const audience = url.origin;
  const cached = tokenCache.get(audience);
  if (cached && cached.expiresAt > now + 3e4) return { token: cached.token, publicKey: base64UrlEncode(publicKeyBytes) };
  const subject = String(subjectValue || "").trim() || "https://alikhalfali1.github.io/List-of-Factories/";
  const header = base64UrlEncode(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const body = base64UrlEncode(JSON.stringify({ aud: audience, exp: Math.floor(now / 1e3) + 12 * 60 * 60, sub: subject }));
  const signingInput = `${header}.${body}`;
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    encoder.encode(signingInput)
  ));
  if (signature.length !== 64) throw new ApiError("failed-precondition", "\u062A\u0639\u0630\u0631 \u062A\u0648\u0642\u064A\u0639 \u0625\u0634\u0639\u0627\u0631 Push.", 503);
  const token = `${signingInput}.${base64UrlEncode(signature)}`;
  tokenCache.set(audience, { token, expiresAt: now + 12 * 60 * 60 * 1e3 });
  return { token, publicKey: base64UrlEncode(publicKeyBytes) };
}
__name(createVapidAuthorization, "createVapidAuthorization");
async function sendWebPush(subscription, payload, jwk, now, fetchImpl = fetch, tokenCache = /* @__PURE__ */ new Map(), subject = "") {
  const endpoint = pushEndpointUrl(subscription.endpoint);
  if (!endpoint) throw new ApiError("invalid-argument", "\u0639\u0646\u0648\u0627\u0646 Push \u063A\u064A\u0631 \u0645\u0633\u0645\u0648\u062D.", 400);
  const authorization = await createVapidAuthorization(endpoint, jwk, now, tokenCache, subject);
  const body = await encryptWebPushPayload(subscription, payload);
  let response;
  try {
    response = await fetchImpl(endpoint.toString(), {
      method: "POST",
      headers: {
        Authorization: `vapid t=${authorization.token}, k=${authorization.publicKey}`,
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        TTL: "60",
        Urgency: "high"
      },
      body
    });
  } catch {
    return { status: 0 };
  }
  return { status: response.status };
}
__name(sendWebPush, "sendWebPush");
async function notifyActiveRepresentatives(db, env, arrival, now, fetchImpl = fetch) {
  const jwk = readVapidJwk(env);
  if (!jwk) return;
  const subject = String(env.VAPID_SUBJECT || "https://alikhalfali1.github.io/List-of-Factories/").trim();
  if (!(subject.startsWith("mailto:") && subject.length > 7) && !(subject.startsWith("https://") && subject.length > 8)) {
    throw new ApiError("failed-precondition", "\u0639\u0646\u0648\u0627\u0646 \u062C\u0647\u0629 \u0627\u062A\u0635\u0627\u0644 Push \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 503);
  }
  const [reps, subscriptions] = await Promise.all([
    db.get("custReps", { orderBy: "$key", limitToLast: 500 }),
    db.get("visitorPushSubscriptions")
  ]);
  const repMap = new Map(entries(reps).map(([id, value]) => [id, value || {}]));
  const tasks = [];
  const tokenCache = /* @__PURE__ */ new Map();
  for (const [repId, subRows] of entries(subscriptions)) {
    if (tasks.length >= 200) break;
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
          title: "\u0648\u0635\u0644 \u0632\u0627\u0626\u0631 \u062C\u062F\u064A\u062F",
          body: `${arrival.visitNo ? `\u0643\u0648\u062F \u0627\u0644\u0632\u064A\u0627\u0631\u0629 ${arrival.visitNo} \xB7 ` : ""}\u0631\u0642\u0645 \u0627\u0644\u0648\u0635\u0648\u0644 ${arrival.entryNo} \xB7 \u0622\u062E\u0631 \u0663 \u0623\u0631\u0642\u0627\u0645 ${arrival.phoneLast3}`,
          url: "#/reception/arrivals",
          tag: `visitor-arrival-${arrival.id}`,
          visitNo: arrival.visitNo || "",
          entryNo: arrival.entryNo
        }), jwk, now, fetchImpl, tokenCache, subject);
        if (result.status === 404 || result.status === 410) {
          await db.put(`visitorPushSubscriptions/${repId}/${subscriptionId}`, null).catch(() => {
          });
        }
      })());
    }
  }
  await Promise.allSettled(tasks.slice(0, 200));
}
__name(notifyActiveRepresentatives, "notifyActiveRepresentatives");
async function consumeRateLimit(db, actor, action, limit, windowMs, now) {
  const path = `customerQueueSecurity/rateLimits/${action}/${await uidHash(actor.uid)}`;
  const result = await runTransaction(db, path, (current) => {
    const startAt = Number(current && current.startAt) || 0;
    const count = Number(current && current.count) || 0;
    if (!startAt || now - startAt >= windowMs) return { startAt: now, count: 1 };
    if (count >= limit) return void 0;
    return { startAt, count: count + 1 };
  });
  if (!result.committed) throw new ApiError("resource-exhausted", "\u062A\u0645 \u062A\u062C\u0627\u0648\u0632 \u0639\u062F\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0627\u062A \u0627\u0644\u0645\u0633\u0645\u0648\u062D \u0628\u0647 \u0645\u0624\u0642\u062A\u064B\u0627.", 429);
}
__name(consumeRateLimit, "consumeRateLimit");
async function nextDailyNumber(db, path, day) {
  const result = await runTransaction(db, `${path}/${day}`, (current) => (Number(current) || 0) + 1);
  if (!result.committed) throw new ApiError("aborted", "\u062A\u0639\u0630\u0631 \u062A\u062E\u0635\u064A\u0635 \u0631\u0642\u0645 \u0641\u0631\u064A\u062F. \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649.", 409);
  return Number(result.value) || 0;
}
__name(nextDailyNumber, "nextDailyNumber");
async function ensureVisitorArrivalActiveDay(db, day) {
  const current = await db.get("visitorArrivalState/currentDay");
  if (current !== day) await db.put("visitorArrivalState/currentDay", day);
}
__name(ensureVisitorArrivalActiveDay, "ensureVisitorArrivalActiveDay");
async function ensureVisitorArrivalOwner(db, path, uid, createdAt) {
  const result = await runTransaction(db, path, (current) => {
    if (current) return void 0;
    return { uid, createdAt };
  });
  const owner = result.value;
  if (!owner || owner.uid !== uid) throw new ApiError("permission-denied", "\u0645\u062D\u0627\u0648\u0644\u0629 \u0627\u0644\u0648\u0635\u0648\u0644 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u062D\u0633\u0627\u0628 \u0622\u062E\u0631.", 403);
  return owner;
}
__name(ensureVisitorArrivalOwner, "ensureVisitorArrivalOwner");
async function requireRole(claims, allowedPermissions, db) {
  const uid = claims && claims.sub;
  if (!uid) throw new ApiError("unauthenticated", "\u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u062D\u0633\u0627\u0628 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0623\u0648\u0644\u0627\u064B.", 401);
  if (!isSafeKey(uid)) throw new ApiError("permission-denied", "\u0645\u0639\u0631\u0651\u0641 \u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 403);
  const user = await db.get(`users/${uid}`);
  if (!user || user.active !== true || !user.roleId) {
    throw new ApiError("permission-denied", "\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644.", 403);
  }
  const roleId = String(user.roleId == null ? "" : user.roleId);
  if (!isSafeKey(roleId)) throw new ApiError("permission-denied", "\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0647\u064A\u0623 \u0628\u0635\u0644\u0627\u062D\u064A\u0629 \u0635\u062D\u064A\u062D\u0629.", 403);
  const role = await db.get(`roles/${roleId}`) || {};
  const isAdmin = roleId === "admin" || role.locked === true;
  const permissions = role.permissions || {};
  const allowed = (allowedPermissions || []).some((permission) => permissionAllowed(permissions, permission));
  if (!isAdmin && !allowed) throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629.", 403);
  return { uid, name: asText(user.name, 80) || "\u0645\u0648\u0638\u0641 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644", roleId, isAdmin };
}
__name(requireRole, "requireRole");
function normalizeVisitorWindow(value) {
  const digits = String(value == null ? "" : value).replace(/[٠-٩۰-۹]/g, (ch) => String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9".indexOf(ch) % 10)).replace(/\D/g, "").slice(0, 3);
  return digits ? `\u0634\u0628\u0627\u0643 ${Number(digits)}` : "";
}
__name(normalizeVisitorWindow, "normalizeVisitorWindow");
async function requireVisitorActor(claims, db, options = {}) {
  const uid = claims && claims.sub;
  if (!uid) throw new ApiError("unauthenticated", "\u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u062D\u0633\u0627\u0628 \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u0623\u0648\u0644\u0627\u064B.", 401);
  if (!isSafeKey(uid)) throw new ApiError("permission-denied", "\u0645\u0639\u0631\u0651\u0641 \u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 403);
  const user = await db.get(`users/${uid}`);
  if (!user || user.active !== true || !user.roleId) throw new ApiError("permission-denied", "\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0641\u0639\u0651\u0644.", 403);
  const roleId = String(user.roleId == null ? "" : user.roleId);
  if (!isSafeKey(roleId)) throw new ApiError("permission-denied", "\u0627\u0644\u062D\u0633\u0627\u0628 \u063A\u064A\u0631 \u0645\u0647\u064A\u0623 \u0628\u0635\u0644\u0627\u062D\u064A\u0629 \u0635\u062D\u064A\u062D\u0629.", 403);
  const role = await db.get(`roles/${roleId}`) || {};
  const permissions = role.permissions || {};
  const isAdmin = roleId === "admin" || role.locked === true;
  const canManageQueue = isAdmin || permissionAllowed(permissions, "reception.queue.manage");
  const canManageVisitors = canManageQueue || permissionAllowed(permissions, "reception.visitors.manage");
  const canViewAll = canManageVisitors || permissionAllowed(permissions, "reception.visitors.view");
  const canViewReports = canManageVisitors || permissionAllowed(permissions, "reception.visitors.reports");
  const visitorStages = {
    computer: permissionAllowed(permissions, VISITOR_STAGE_PERMISSIONS.computer),
    cashier: permissionAllowed(permissions, VISITOR_STAGE_PERMISSIONS.cashier),
    shipping: permissionAllowed(permissions, VISITOR_STAGE_PERMISSIONS.shipping)
  };
  let repId = "";
  let repName = "";
  const candidateRepId = asText(user.repId, 128);
  if (candidateRepId && isSafeKey(candidateRepId)) {
    const rep = await db.get(`custReps/${candidateRepId}`);
    if (rep && rep.uid === uid) {
      repId = candidateRepId;
      repName = asText(rep.name, 80);
    }
  }
  const isRep = !!(repId && repName);
  const canClaim = canManageVisitors || permissionAllowed(permissions, "reception.visitors.claim");
  const canComplete = canManageVisitors || permissionAllowed(permissions, "reception.visitors.complete");
  const canTransfer = canManageVisitors || permissionAllowed(permissions, "reception.visitors.transfer");
  const hasStageAccess = isRep || Object.values(visitorStages).some(Boolean);
  const allowManager = options.allowManager === true && canManageVisitors;
  const allowRep = options.allowRep === true && isRep;
  const allowStage = options.allowStage === true && hasStageAccess;
  const allowView = options.allowView === true && canViewAll;
  const allowReports = options.allowReports === true && canViewReports;
  if (options.requireRep === true && !allowRep) throw new ApiError("permission-denied", "\u064A\u062C\u0628 \u0627\u0633\u062A\u062E\u062F\u0627\u0645 \u062D\u0633\u0627\u0628 \u0645\u0646\u062F\u0648\u0628 \u0641\u0639\u0651\u0627\u0644 \u0648\u0645\u0631\u062A\u0628\u0637 \u0644\u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u0632\u0627\u0626\u0631.", 403);
  if (!allowManager && !allowRep && !allowStage && !allowView && !allowReports) {
    throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0642\u0627\u0626\u0645\u0629 \u062D\u0631\u0643\u0629 \u0632\u0648\u0627\u0631 \u0627\u0644\u0645\u0639\u0631\u0636.", 403);
  }
  return {
    uid,
    name: asText(user.name, 80) || repName || "\u0645\u0648\u0638\u0641 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644",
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
    repId: isRep ? repId : "",
    repName: isRep ? repName : ""
  };
}
__name(requireVisitorActor, "requireVisitorActor");
function visitorStageOf(row) {
  if (row && VISITOR_ARRIVAL_STAGES.has(row.stage)) return row.stage;
  return row && row.status === "completed" ? "closed" : "representative";
}
__name(visitorStageOf, "visitorStageOf");
function visitorStageCanView(actor, stage) {
  if (!actor) return false;
  if (actor.canViewAll || actor.canManageVisitors) return true;
  if (stage === "representative") return actor.isRep === true;
  return !!(actor.visitorStages && actor.visitorStages[stage]);
}
__name(visitorStageCanView, "visitorStageCanView");
function visitorStageCanClaim(actor, stage) {
  if (!actor) return false;
  if (stage === "representative") return actor.isRep === true || actor.canManageVisitors === true;
  return !!(actor.canManageVisitors || actor.canClaim && actor.visitorStages && actor.visitorStages[stage]);
}
__name(visitorStageCanClaim, "visitorStageCanClaim");
function visitorCanReadCompletedResult(actor, row) {
  return actor?.canManageVisitors === true || actor?.isRep === true && row?.assignedRepId === actor.repId || row?.completedByUid === actor?.uid;
}
__name(visitorCanReadCompletedResult, "visitorCanReadCompletedResult");
function visitorStageCanComplete(actor, stage) {
  if (!actor) return false;
  if (actor.canManageVisitors) return true;
  if (stage === "representative") return actor.isRep === true;
  return !!(actor.canComplete && actor.visitorStages && actor.visitorStages[stage]);
}
__name(visitorStageCanComplete, "visitorStageCanComplete");
function visitorStageCanTransfer(actor, stage) {
  if (!actor) return false;
  if (actor.canManageVisitors) return true;
  if (stage === "representative") return actor.isRep === true;
  return !!(actor.canTransfer && actor.visitorStages && actor.visitorStages[stage]);
}
__name(visitorStageCanTransfer, "visitorStageCanTransfer");
function visitorStageOwnedByActor(actor, row, stage) {
  if (actor && actor.canManageVisitors) return true;
  if (stage === "representative") return !!(actor && actor.isRep && row && row.assignedRepId === actor.repId);
  return !!(actor && row && row.currentStageAssigneeUid === actor.uid);
}
__name(visitorStageOwnedByActor, "visitorStageOwnedByActor");
function visitorHistoryEvent(stage, action, actor, at, extras = {}) {
  return {
    stage,
    action,
    byName: asText(actor && actor.name, 80) || "\u0627\u0644\u0646\u0638\u0627\u0645",
    ...actor && actor.visitorWindow ? { window: actor.visitorWindow } : {},
    at,
    ...extras
  };
}
__name(visitorHistoryEvent, "visitorHistoryEvent");
function visitorHistoryWith(current, event) {
  const history = listValues(current && (current.history || current.stageHistory));
  history.push(event);
  return history.slice(-100);
}
__name(visitorHistoryWith, "visitorHistoryWith");
function clearVisitorStageAssignee(record) {
  const next = { ...record };
  delete next.currentStageAssigneeUid;
  delete next.currentStageAssigneeName;
  delete next.currentStageWindow;
  delete next.currentStageAssignedAt;
  return next;
}
__name(clearVisitorStageAssignee, "clearVisitorStageAssignee");
function entries(value) {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value);
}
__name(entries, "entries");
function invoiceNumber(value) {
  const number = parseInvoiceNumber(value);
  if (number === null) throw new ApiError("invalid-argument", "\u0631\u0642\u0645 \u0627\u0644\u0641\u0627\u062A\u0648\u0631\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
  return number;
}
__name(invoiceNumber, "invoiceNumber");
function validateDay(value) {
  const day = asText(value, 10);
  if (!isValidDay(day)) throw new ApiError("invalid-argument", "\u0627\u0644\u062A\u0627\u0631\u064A\u062E \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
  return day;
}
__name(validateDay, "validateDay");
function safeKey(value) {
  const key = String(value == null ? "" : value);
  if (!isSafeKey(key)) throw new ApiError("invalid-argument", "\u0645\u0639\u0631\u0651\u0641 \u0627\u0644\u0633\u062C\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
  return key;
}
__name(safeKey, "safeKey");
function complaintCategory(value) {
  const allowed = /* @__PURE__ */ new Set(["factory", "rep", "driver", "other"]);
  const category = asText(value, 20);
  if (!allowed.has(category)) throw new ApiError("invalid-argument", "\u062A\u0635\u0646\u064A\u0641 \u0627\u0644\u0634\u0643\u0648\u0649 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
  return category;
}
__name(complaintCategory, "complaintCategory");
function kioskReceptionVisitId(arrivalId) {
  return `KIOSK-${arrivalId}`;
}
__name(kioskReceptionVisitId, "kioskReceptionVisitId");
async function nextReceptionVisitNumber(db, year) {
  const existingVisits = await db.get("receptionVisits");
  const existingMaximum = entries(existingVisits).reduce((maximum, [, visit]) => {
    const match = String(visit && visit.visitNo || "").match(/(\d+)$/);
    return match ? Math.max(maximum, Number(match[1]) || 0) : maximum;
  }, 0);
  const allocated = await runTransaction(
    db,
    "receptionVisitCounters/global",
    (current) => Math.max(Number(current) || 0, existingMaximum) + 1
  );
  if (!allocated.committed) throw new ApiError("aborted", "\u062A\u0639\u0630\u0631 \u062A\u062E\u0635\u064A\u0635 \u0643\u0648\u062F \u0632\u064A\u0627\u0631\u0629 \u0641\u0631\u064A\u062F. \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649.", 409);
  return `VIS-${year}-${String(Number(allocated.value) || 0).padStart(4, "0")}`;
}
__name(nextReceptionVisitNumber, "nextReceptionVisitNumber");
async function ensureKioskReceptionVisit(db, { arrivalId, phone, day, actor, number, entryNo, createdAt }) {
  const id = kioskReceptionVisitId(arrivalId);
  const path = `receptionVisits/${id}`;
  const existing = await db.get(path);
  if (existing && (existing.workflowSource !== "customer_kiosk" || existing.workflowArrivalId !== arrivalId)) {
    throw new ApiError("already-exists", "\u062A\u0639\u0630\u0631 \u0631\u0628\u0637 \u0643\u0648\u062F \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0628\u0633\u062C\u0644 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644\u061B \u0631\u0627\u062C\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629.", 409);
  }
  if (!existing) {
    const visitNo = await nextReceptionVisitNumber(db, day.slice(0, 4));
    const allocatedNumber = Math.max(0, Number(number) || 0);
    const allocatedEntryNo = asText(entryNo, 12) || String(allocatedNumber).padStart(3, "0");
    const candidate = {
      id,
      visitNo,
      visitDate: day,
      createdAt,
      updatedAt: createdAt,
      createdBy: "\u0634\u0627\u0634\u0629 \u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
      createdByUid: asText(actor && actor.uid, 128),
      customerName: "\u0632\u0627\u0626\u0631 \u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644",
      phone,
      phoneLast3: phone.slice(-3),
      visitorType: "\u0632\u0627\u0626\u0631 \u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644",
      source: "\u0634\u0627\u0634\u0629 \u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0627\u0644\u0639\u0645\u0644\u0627\u0621",
      interests: [],
      requestedDetails: "",
      estArea: 0,
      estBudget: 0,
      repId: "",
      repName: "",
      temperature: "warm",
      status: "in_showroom",
      purchaseAmt: 0,
      invoiceNo: "",
      boughtAt: "",
      lossReason: "",
      missedProduct: "",
      nextFollowUp: "",
      notes: "\u062A\u0645 \u0625\u0646\u0634\u0627\u0621 \u0633\u062C\u0644 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u062A\u0644\u0642\u0627\u0626\u064A\u064B\u0627 \u0645\u0646 \u0631\u0642\u0645 \u0627\u0644\u0645\u0648\u0628\u0627\u064A\u0644 \u0639\u0644\u0649 \u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644.",
      followUps: [],
      workflowSource: "customer_kiosk",
      workflowArrivalId: arrivalId,
      workflowStage: "representative",
      workflowStatus: "waiting",
      workflowRevision: 0,
      workflowOutcome: "",
      workflowEntryNo: allocatedEntryNo,
      workflowArrivalNumber: allocatedNumber,
      workflowOrderNo: "",
      workflowQueueTicketNo: "",
      workflowUpdatedAt: createdAt
    };
    const result = await runTransaction(db, path, (current) => current ? void 0 : candidate);
    const saved2 = result.value || (result.committed ? candidate : null);
    if (!saved2 || saved2.workflowSource !== "customer_kiosk" || saved2.workflowArrivalId !== arrivalId) {
      throw new ApiError("already-exists", "\u062A\u0639\u0630\u0631 \u0625\u0646\u0634\u0627\u0621 \u0633\u062C\u0644 \u0627\u0644\u0632\u064A\u0627\u0631\u0629\u061B \u0623\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629.", 409);
    }
    return saved2;
  }
  const updated = await runTransaction(db, path, (current) => {
    if (!current || current.workflowSource !== "customer_kiosk" || current.workflowArrivalId !== arrivalId) return void 0;
    const canCorrectPhone = current.workflowStage === "representative" && current.workflowStatus === "waiting" && current.status === "in_showroom" && !current.repId;
    const next = { ...current };
    let changed = false;
    if (!next.visitNo) {
      next.visitNo = existing.visitNo;
      changed = true;
    }
    if (!next.workflowEntryNo && entryNo) {
      next.workflowEntryNo = asText(entryNo, 12);
      changed = true;
    }
    if (!next.workflowArrivalNumber && Number(number) > 0) {
      next.workflowArrivalNumber = Number(number);
      changed = true;
    }
    if (canCorrectPhone && next.phone !== phone) {
      next.phone = phone;
      next.phoneLast3 = phone.slice(-3);
      changed = true;
    }
    if (changed) next.updatedAt = createdAt;
    return changed ? next : void 0;
  });
  const saved = updated.value || existing;
  if (!saved || saved.workflowSource !== "customer_kiosk" || saved.workflowArrivalId !== arrivalId) {
    throw new ApiError("already-exists", "\u062A\u0639\u0630\u0631 \u0631\u0628\u0637 \u0643\u0648\u062F \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0628\u0633\u062C\u0644 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644\u061B \u0631\u0627\u062C\u0639 \u0627\u0644\u0625\u062F\u0627\u0631\u0629.", 409);
  }
  if (!saved.visitNo) throw new ApiError("failed-precondition", "\u0633\u062C\u0644 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0644\u0627 \u064A\u062D\u062A\u0648\u064A \u0643\u0648\u062F\u064B\u0627 \u0635\u0627\u0644\u062D\u064B\u0627.", 409);
  return saved;
}
__name(ensureKioskReceptionVisit, "ensureKioskReceptionVisit");
async function syncKioskReceptionVisit(db, arrivalId, arrival, actor, now) {
  if (!arrival || !arrival.visitNo) return false;
  const path = `receptionVisits/${kioskReceptionVisitId(arrivalId)}`;
  const stage = visitorStageOf(arrival);
  const workflowStatus = VISITOR_ARRIVAL_STATUSES.has(arrival.status) ? arrival.status : "waiting";
  const history = listValues(arrival.history || arrival.stageHistory);
  const workflowRevision = history.length;
  const changedAt = asText(arrival.lastMovementAt || arrival.updatedAt, 40) || new Date(now).toISOString();
  const result = await runTransaction(db, path, (current) => {
    if (!current || current.workflowSource !== "customer_kiosk" || current.workflowArrivalId !== arrivalId) return void 0;
    const currentRevision = Number(current.workflowRevision) || 0;
    if (currentRevision > workflowRevision) return void 0;
    const next = {
      ...current,
      workflowRevision: Math.max(currentRevision, workflowRevision),
      workflowStage: stage,
      workflowStatus,
      workflowOutcome: ["order", "purchased", "no_purchase"].includes(arrival.outcome) ? arrival.outcome : current.workflowOutcome || "",
      workflowCompletedAt: workflowStatus === "completed" ? asText(arrival.completedAt, 40) || current.workflowCompletedAt || changedAt : current.workflowCompletedAt || "",
      workflowEntryNo: asText(arrival.entryNo, 12) || current.workflowEntryNo || "",
      workflowOrderNo: asText(arrival.orderNo, 30),
      workflowQueueTicketNo: asText(arrival.queueTicketNo, 12) || current.workflowQueueTicketNo || "",
      workflowDeliveryRequired: arrival.deliveryRequired === true,
      workflowWindow: asText(arrival.currentStageWindow, 24),
      workflowUpdatedAt: changedAt,
      updatedAt: changedAt,
      updatedBy: asText(actor && actor.name, 80) || current.updatedBy || "\u0627\u0644\u0646\u0638\u0627\u0645"
    };
    if (arrival.assignedRepId) next.repId = asText(arrival.assignedRepId, 128);
    if (arrival.assignedRepName) next.repName = asText(arrival.assignedRepName, 80);
    if (arrival.outcome === "no_purchase") {
      next.status = "not_bought";
      next.lossReason = next.lossReason || "\u0644\u0645 \u064A\u0634\u062A\u0631\u0650 \u0645\u0646 \u0632\u064A\u0627\u0631\u0629 \u0627\u0644\u0645\u0639\u0631\u0636";
      next.nextFollowUp = "";
      next.boughtAt = "";
    } else if (arrival.outcome === "purchased" || arrival.outcome === "order") {
      next.status = "bought";
      next.boughtAt = asText(arrival.boughtAt, 40) || current.boughtAt || changedAt;
      next.nextFollowUp = "";
    } else if (workflowStatus === "claimed" && stage === "representative" && current.status === "in_showroom") {
      next.status = "follow_up";
    }
    const followUps = listValues(current.followUps);
    const known = new Set(followUps.map((event) => asText(event && event.workflowEventKey, 300)).filter(Boolean));
    for (const event of history) {
      const eventAt = asText(event && event.at, 40);
      const eventStage = VISITOR_ARRIVAL_STAGES.has(event && event.stage) ? event.stage : "representative";
      const action = asText(event && event.action, 24);
      const toStage = VISITOR_ARRIVAL_STAGES.has(event && event.toStage) ? event.toStage : "";
      const byName = asText(event && event.byName, 80) || "\u0627\u0644\u0646\u0638\u0627\u0645";
      const eventKey = `${eventAt}|${eventStage}|${action}|${toStage}|${byName}`.slice(0, 300);
      if (!eventAt || !action || known.has(eventKey)) continue;
      const stageNames = { representative: "\u0627\u0644\u0645\u0646\u062F\u0648\u0628", computer: "\u0627\u0644\u0643\u0645\u0628\u064A\u0648\u062A\u0631", cashier: "\u0627\u0644\u062E\u0632\u064A\u0646\u0629", shipping: "\u0627\u0644\u0646\u0642\u0644", closed: "\u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0632\u064A\u0627\u0631\u0629" };
      let label = "\u062A\u062D\u062F\u064A\u062B \u062D\u0631\u0643\u0629 \u0627\u0644\u0632\u0627\u0626\u0631";
      if (action === "arrived") label = "\u062A\u0633\u062C\u064A\u0644 \u0632\u0627\u0626\u0631 \u0645\u0646 \u0634\u0627\u0634\u0629 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644";
      else if (action === "claimed") label = `\u0627\u0633\u062A\u0644\u0627\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A ${stageNames[eventStage] || "\u0627\u0644\u0642\u0633\u0645"}`;
      else if (action === "transferred") label = `\u062A\u062D\u0648\u064A\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0625\u0644\u0649 ${stageNames[toStage] || "\u0627\u0644\u0642\u0633\u0645 \u0627\u0644\u062A\u0627\u0644\u064A"}`;
      else if (action === "completed") label = `\u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u062E\u062F\u0645\u0629 \u0641\u064A ${stageNames[eventStage] || "\u0627\u0644\u0642\u0633\u0645"}`;
      else if (action === "no_purchase") label = "\u0625\u063A\u0644\u0627\u0642 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u2014 \u0644\u0645 \u064A\u0634\u062A\u0631\u0650";
      followUps.push({
        t: eventAt,
        by: byName,
        action: label,
        note: `${asText(arrival.visitNo, 32)}${arrival.entryNo ? ` \xB7 \u0631\u0642\u0645 \u0627\u0644\u0648\u0635\u0648\u0644 ${asText(arrival.entryNo, 12)}` : ""}${toStage ? ` \xB7 \u0627\u0644\u0642\u0633\u0645 \u0627\u0644\u062A\u0627\u0644\u064A ${stageNames[toStage] || ""}` : ""}`,
        workflowEventKey: eventKey
      });
      known.add(eventKey);
    }
    next.followUps = followUps.slice(-40);
    return next;
  });
  return !!(result.value && result.value.workflowArrivalId === arrivalId);
}
__name(syncKioskReceptionVisit, "syncKioskReceptionVisit");
function visitorArrivalKioskStatusView(id, value) {
  const row = value && typeof value === "object" ? value : {};
  const view = visitorArrivalView(id, row);
  return {
    id: view.id,
    visitNo: view.visitNo,
    entryNo: view.entryNo,
    queueTicketNo: view.queueTicketNo,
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
__name(visitorArrivalKioskStatusView, "visitorArrivalKioskStatusView");
function visitorArrivalReportsView(day, rows) {
  const stageKeys = ["representative", "computer", "cashier", "shipping", "closed"];
  const actionKeys = ["arrived", "claimed", "transferred", "completed", "no_purchase"];
  const blankStage = /* @__PURE__ */ __name(() => ({ arrivals: 0, current: 0, waiting: 0, inService: 0, claimed: 0, completed: 0, claims: 0, transfers: 0, completions: 0, noPurchase: 0 }), "blankStage");
  const byStage = Object.fromEntries(stageKeys.map((stage) => [stage, blankStage()]));
  const employeeMap = /* @__PURE__ */ new Map();
  const statusCounts = { waiting: 0, claimed: 0, completed: 0 };
  const outcomeCounts = { order: 0, purchased: 0, no_purchase: 0 };
  let total = 0;
  for (const [, raw] of entries(rows)) {
    if (!raw || typeof raw !== "object") continue;
    total++;
    const status = VISITOR_ARRIVAL_STATUSES.has(raw.status) ? raw.status : "waiting";
    const stage = visitorStageOf(raw);
    const stageStats = byStage[stage] || byStage.representative;
    statusCounts[status]++;
    stageStats.current++;
    if (status === "waiting") stageStats.waiting++;
    else if (status === "claimed") {
      stageStats.claimed++;
      stageStats.inService++;
    } else stageStats.completed++;
    if (outcomeCounts[raw.outcome] !== void 0) outcomeCounts[raw.outcome]++;
    const currentEmployeeName = status === "claimed" ? asText(raw.currentStageAssigneeName || raw.assignedRepName, 80) || "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F" : status === "waiting" ? "\u0628\u0627\u0646\u062A\u0638\u0627\u0631 \u0627\u0644\u0627\u0633\u062A\u0644\u0627\u0645" : "";
    if (currentEmployeeName) {
      const employeeKey = `${stage}\0${currentEmployeeName}`;
      let employee = employeeMap.get(employeeKey);
      if (!employee) {
        employee = { stage, name: currentEmployeeName, arrivals: 0, waiting: 0, inService: 0, actions: 0, claims: 0, transfers: 0, completions: 0, noPurchase: 0 };
        employeeMap.set(employeeKey, employee);
      }
      if (status === "waiting") employee.waiting++;
      else if (status === "claimed") employee.inService++;
    }
    for (const event of listValues(raw.history || raw.stageHistory)) {
      const action = asText(event && event.action, 24);
      if (!actionKeys.includes(action)) continue;
      const eventStage = VISITOR_ARRIVAL_STAGES.has(event && event.stage) ? event.stage : "representative";
      const stats = byStage[eventStage] || byStage.representative;
      const employeeName = asText(event && event.byName, 80) || "\u063A\u064A\u0631 \u0645\u062D\u062F\u062F";
      const employeeKey = `${eventStage}\0${employeeName}`;
      let employee = employeeMap.get(employeeKey);
      if (!employee) {
        employee = { stage: eventStage, name: employeeName, arrivals: 0, waiting: 0, inService: 0, actions: 0, claims: 0, transfers: 0, completions: 0, noPurchase: 0 };
        employeeMap.set(employeeKey, employee);
      }
      employee.actions++;
      if (action === "arrived") {
        stats.arrivals++;
        employee.arrivals++;
      } else if (action === "claimed") {
        stats.claims++;
        employee.claims++;
      } else if (action === "transferred") {
        stats.transfers++;
        employee.transfers++;
      } else if (action === "completed" || action === "no_purchase") {
        stats.completions++;
        employee.completions++;
        if (action === "no_purchase") {
          stats.noPurchase++;
          employee.noPurchase++;
        }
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
    conversionPercent: total ? Math.round(purchased / total * 100) : 0,
    statusCounts,
    outcomeCounts,
    byStage: stageKeys.map((stage) => ({ stage, ...byStage[stage] })),
    byEmployee: [...employeeMap.values()].sort((a, b) => b.actions - a.actions || a.name.localeCompare(b.name, "ar") || a.stage.localeCompare(b.stage))
  };
}
__name(visitorArrivalReportsView, "visitorArrivalReportsView");
function visitorArrivalView(id, value, actor = {}) {
  const row = value && typeof value === "object" ? value : {};
  const status = VISITOR_ARRIVAL_STATUSES.has(row.status) ? row.status : "waiting";
  const stage = visitorStageOf(row);
  const assignedRepId = asText(row.assignedRepId, 128);
  const currentStageAssigneeUid = asText(row.currentStageAssigneeUid, 128);
  const claimedByMe = stage === "representative" ? !!(assignedRepId && actor.repId && assignedRepId === actor.repId) : !!(currentStageAssigneeUid && actor.uid && currentStageAssigneeUid === actor.uid);
  const stageHistory = listValues(row.history || row.stageHistory).slice(-20).map((event) => ({
    stage: VISITOR_ARRIVAL_STAGES.has(event && event.stage) ? event.stage : "representative",
    action: asText(event && event.action, 24),
    byName: asText(event && event.byName, 80),
    window: asText(event && event.window, 24),
    at: asText(event && event.at, 40),
    toStage: VISITOR_ARRIVAL_STAGES.has(event && event.toStage) ? event.toStage : ""
  }));
  return {
    id,
    visitNo: asText(row.visitNo, 40),
    entryNo: asText(row.entryNo, 12),
    queueTicketNo: asText(row.queueTicketNo, 12),
    phoneLast3: asText(row.phoneLast3, 3),
    arrivedAt: asText(row.createdAt, 40),
    status,
    stage,
    outcome: ["order", "no_purchase", "purchased"].includes(row.outcome) ? row.outcome : "",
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
    canClaim: status === "waiting" && visitorStageCanView(actor, stage) && visitorStageCanClaim(actor, stage),
    canComplete: status === "claimed" && (claimedByMe || actor.canManageVisitors === true) && visitorStageCanComplete(actor, stage),
    canTransfer: status === "claimed" && (claimedByMe || actor.canManageVisitors === true) && visitorStageCanTransfer(actor, stage),
    claimedByMe
  };
}
__name(visitorArrivalView, "visitorArrivalView");
async function executeCall(name, data, actor, db, now, env = {}, execution = {}) {
  switch (name) {
    case "customerQueueHealth":
      return { ready: true, provider: "cloudflare-worker" };
    case "createVisitorArrival": {
      const phone = normalizePhone(data.phone);
      if (phone.length < 8 || phone.length > 13) throw new ApiError("invalid-argument", "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
      const idempotencyKey = asText(data.idempotencyKey, 80);
      if (!/^[A-Za-z0-9_-]{24,80}$/.test(idempotencyKey)) {
        throw new ApiError("invalid-argument", "\u0645\u0639\u0631\u0651\u0641 \u0645\u062D\u0627\u0648\u0644\u0629 \u0627\u0644\u0648\u0635\u0648\u0644 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
      }
      await consumeRateLimit(db, actor, "visitorArrival", 120, 10 * 60 * 1e3, now);
      const day = cairoDayKey(new Date(now));
      const createdAt = new Date(now).toISOString();
      await ensureVisitorArrivalActiveDay(db, day);
      const path = `visitorArrivals/${day}/${idempotencyKey}`;
      const ownerPath = `visitorArrivalOwners/${day}/${idempotencyKey}`;
      const phoneLast3 = phone.slice(-3);
      const [existing] = await Promise.all([db.get(path)]);
      const owner = await ensureVisitorArrivalOwner(db, ownerPath, actor.uid, createdAt);
      if (owner.uid !== actor.uid) throw new ApiError("permission-denied", "\u0645\u062D\u0627\u0648\u0644\u0629 \u0627\u0644\u0648\u0635\u0648\u0644 \u0645\u0631\u062A\u0628\u0637\u0629 \u0628\u062D\u0633\u0627\u0628 \u0622\u062E\u0631.", 403);
      if (existing && typeof existing === "object") {
        let saved2 = existing;
        if (existing.status === "waiting" && visitorStageOf(existing) === "representative" && !existing.assignedRepId && existing.phoneLast3 !== phoneLast3) {
          const update = await runTransaction(db, path, (current) => {
            if (!current || current.status !== "waiting" || visitorStageOf(current) !== "representative" || current.assignedRepId) return void 0;
            return { ...current, phoneLast3, updatedAt: createdAt };
          });
          saved2 = update.value || existing;
        }
        const legacy2 = await ensureKioskReceptionVisit(db, {
          arrivalId: idempotencyKey,
          phone,
          day,
          actor,
          number: Number(saved2.number) || 0,
          entryNo: asText(saved2.entryNo, 12),
          createdAt
        });
        const linkUpdate = await runTransaction(db, path, (current) => {
          if (!current || current.visitNo === legacy2.visitNo && current.phoneLast3 === saved2.phoneLast3) return void 0;
          return {
            ...current,
            visitNo: current.visitNo || legacy2.visitNo,
            phoneLast3: current.status === "waiting" && visitorStageOf(current) === "representative" && !current.assignedRepId ? phoneLast3 : current.phoneLast3,
            updatedAt: createdAt
          };
        });
        saved2 = linkUpdate.value || saved2;
        await syncKioskReceptionVisit(db, idempotencyKey, saved2, actor, now);
        return { day, arrival: visitorArrivalKioskStatusView(idempotencyKey, saved2) };
      }
      const legacyPath = `receptionVisits/${kioskReceptionVisitId(idempotencyKey)}`;
      const existingLegacy = await db.get(legacyPath);
      const number = Number(existingLegacy && existingLegacy.workflowArrivalNumber) || await nextDailyNumber(db, "visitorArrivalCounters", day);
      const entryNo = asText(existingLegacy && existingLegacy.workflowEntryNo, 12) || String(number).padStart(3, "0");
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
        stage: "representative",
        status: "waiting",
        history: [visitorHistoryEvent("representative", "arrived", actor, createdAt)]
      };
      const result = await runTransaction(db, path, (current) => current ? void 0 : candidate);
      if (!result.committed && (!result.value || typeof result.value !== "object")) {
        throw new ApiError("aborted", "\u062A\u0639\u0630\u0631 \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0648\u0635\u0648\u0644\u061B \u0623\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629.", 409);
      }
      const saved = result.value || candidate;
      if (result.committed) {
        const arrival = visitorArrivalView(idempotencyKey, saved);
        const pushJob = Promise.resolve().then(() => notifyActiveRepresentatives(db, env, { ...arrival, id: idempotencyKey }, now, execution.fetchImpl || fetch)).catch((error) => console.warn("visitor arrival push delivery failed:", error && error.code || error && error.message || "error"));
        if (execution.ctx && typeof execution.ctx.waitUntil === "function") execution.ctx.waitUntil(pushJob);
        else await pushJob;
      }
      await syncKioskReceptionVisit(db, idempotencyKey, saved, actor, now);
      return { day, arrival: visitorArrivalKioskStatusView(idempotencyKey, saved) };
    }
    case "getVisitorArrivalReports": {
      const day = data.day ? validateDay(data.day) : cairoDayKey(new Date(now));
      if (day > cairoDayKey(new Date(now))) throw new ApiError("invalid-argument", "\u062A\u0627\u0631\u064A\u062E \u0627\u0644\u062A\u0642\u0631\u064A\u0631 \u0644\u0627 \u064A\u0645\u0643\u0646 \u0623\u0646 \u064A\u0643\u0648\u0646 \u0641\u064A \u0627\u0644\u0645\u0633\u062A\u0642\u0628\u0644.", 400);
      const rows = await db.get(`visitorArrivals/${day}`);
      return { report: visitorArrivalReportsView(day, rows) };
    }
    case "getVisitorArrivalStatus": {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError("failed-precondition", "\u064A\u0645\u0643\u0646 \u0645\u062A\u0627\u0628\u0639\u0629 \u0632\u0648\u0627\u0631 \u0627\u0644\u064A\u0648\u0645 \u0641\u0642\u0637.", 412);
      const id = safeKey(data.arrivalId);
      const [row, owner] = await Promise.all([
        db.get(`visitorArrivals/${day}/${id}`),
        db.get(`visitorArrivalOwners/${day}/${id}`)
      ]);
      if (!row || typeof row !== "object") throw new ApiError("not-found", "\u0631\u0642\u0645 \u0627\u0644\u062F\u062E\u0648\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F.", 404);
      if (!actor.isAdmin && (!owner || owner.uid !== actor.uid)) {
        throw new ApiError("permission-denied", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0645\u062A\u0627\u0628\u0639\u0629 \u062D\u0631\u0643\u0629 \u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0646 \u0647\u0630\u0627 \u0627\u0644\u062D\u0633\u0627\u0628.", 403);
      }
      return { day, arrival: visitorArrivalKioskStatusView(id, row) };
    }
    case "getVisitorArrivalsToday": {
      const day = cairoDayKey(new Date(now));
      await ensureVisitorArrivalActiveDay(db, day);
      const rows = await db.get(`visitorArrivals/${day}`);
      const rowEntries = entries(rows);
      const allItems = rowEntries.map(([id, value]) => visitorArrivalView(id, value, actor));
      const items = actor.canManageVisitors ? allItems : actor.isRep ? allItems.filter((item, index) => {
        const raw = rowEntries[index][1] && typeof rowEntries[index][1] === "object" ? rowEntries[index][1] : {};
        const isAvailableForRep = item.stage === "representative" && item.status === "waiting" && !item.assignedRepId;
        const isAssignedToRep = item.assignedRepId === actor.repId;
        const hasDepartmentAccess = item.stage !== "representative" && visitorStageCanView(actor, item.stage) && (item.status !== "claimed" || raw.currentStageAssigneeUid === actor.uid) && (!item.assignedRepId || item.assignedRepId === actor.repId);
        return isAvailableForRep || isAssignedToRep || hasDepartmentAccess;
      }) : actor.canViewAll ? allItems : allItems.filter((item, index) => {
        const raw = rowEntries[index][1] && typeof rowEntries[index][1] === "object" ? rowEntries[index][1] : {};
        return visitorStageCanView(actor, item.stage) && (item.status !== "claimed" || raw.currentStageAssigneeUid === actor.uid);
      });
      items.sort((a, b) => String(b.arrivedAt).localeCompare(String(a.arrivedAt)) || a.entryNo.localeCompare(b.entryNo, "en", { numeric: true }));
      return { day, totalToday: items.length, items };
    }
    case "claimVisitorArrival": {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError("failed-precondition", "\u064A\u0645\u0643\u0646 \u0627\u0633\u062A\u0644\u0627\u0645 \u0632\u0648\u0627\u0631 \u0627\u0644\u064A\u0648\u0645 \u0641\u0642\u0637.", 412);
      const id = safeKey(data.arrivalId);
      const path = `visitorArrivals/${day}/${id}`;
      const initial = await db.get(path);
      if (!initial || typeof initial !== "object") throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u064A\u0648\u0645.", 404);
      const stage = visitorStageOf(initial);
      if (!visitorStageCanClaim(actor, stage)) throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0627\u0633\u062A\u0644\u0627\u0645 \u0639\u0645\u064A\u0644 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u0631\u062D\u0644\u0629.", 403);
      if (initial.status !== "waiting") {
        if (initial.status === "claimed" && visitorStageOwnedByActor(actor, initial, stage)) {
          await syncKioskReceptionVisit(db, id, initial, actor, now);
          return { ok: true, alreadyClaimed: true, arrival: visitorArrivalView(id, initial, actor) };
        }
        if (initial.status === "completed") throw new ApiError("failed-precondition", "\u0623\u064F\u063A\u0644\u0642\u062A \u062D\u0631\u0643\u0629 \u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u0641\u0639\u0644.", 412);
        throw new ApiError("already-exists", "\u0627\u0633\u062A\u0644\u0645 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631 \u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0630\u0627\u062A\u0647\u0627.", 409);
      }
      const updatedAt = new Date(now).toISOString();
      const result = await runTransaction(db, path, (current) => {
        if (!current || visitorStageOf(current) !== stage || current.status !== "waiting") return void 0;
        const assigneeName = stage === "representative" && actor.isRep ? actor.repName : actor.name;
        const next = {
          ...current,
          status: "claimed",
          currentStageAssigneeUid: actor.uid,
          currentStageAssigneeName: assigneeName,
          currentStageWindow: actor.visitorWindow || "",
          currentStageAssignedAt: updatedAt,
          lastMovementAt: updatedAt,
          history: visitorHistoryWith(current, visitorHistoryEvent(stage, "claimed", { ...actor, name: assigneeName }, updatedAt))
        };
        if (stage === "representative") {
          next.assignedRepId = actor.repId;
          next.assignedRepName = actor.repName;
          next.assignedAt = updatedAt;
        }
        return next;
      });
      if (!result.committed) {
        const current = result.value;
        if (!current) throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u064A\u0648\u0645.", 404);
        if (current.status === "claimed" && visitorStageOf(current) === stage && visitorStageOwnedByActor(actor, current, stage)) {
          await syncKioskReceptionVisit(db, id, current, actor, now);
          return { ok: true, alreadyClaimed: true, arrival: visitorArrivalView(id, current, actor) };
        }
        if (current.status === "completed") throw new ApiError("failed-precondition", "\u0623\u064F\u063A\u0644\u0642\u062A \u062D\u0631\u0643\u0629 \u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u0641\u0639\u0644.", 412);
        throw new ApiError("already-exists", "\u0627\u0633\u062A\u0644\u0645 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631 \u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0630\u0627\u062A\u0647\u0627\u061B \u062D\u062F\u0651\u062B \u0627\u0644\u0642\u0627\u0626\u0645\u0629.", 409);
      }
      await syncKioskReceptionVisit(db, id, result.value, actor, now);
      return { ok: true, arrival: visitorArrivalView(id, result.value, actor) };
    }
    case "completeVisitorArrival": {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError("failed-precondition", "\u064A\u0645\u0643\u0646 \u0625\u0646\u0647\u0627\u0621 \u062D\u0631\u0643\u0629 \u0632\u0648\u0627\u0631 \u0627\u0644\u064A\u0648\u0645 \u0641\u0642\u0637.", 412);
      const id = safeKey(data.arrivalId);
      const path = `visitorArrivals/${day}/${id}`;
      const initial = await db.get(path);
      if (!initial || typeof initial !== "object") throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u064A\u0648\u0645.", 404);
      if (initial.status === "completed") {
        if (!visitorCanReadCompletedResult(actor, initial)) throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0642\u0631\u0627\u0621\u0629 \u0646\u062A\u064A\u062C\u0629 \u0647\u0630\u0647 \u0627\u0644\u062D\u0631\u0643\u0629.", 403);
        await syncKioskReceptionVisit(db, id, initial, actor, now);
        return { ok: true, alreadyCompleted: true, arrival: visitorArrivalView(id, initial, actor) };
      }
      const stage = visitorStageOf(initial);
      if (!visitorStageCanComplete(actor, stage)) throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0625\u062A\u0645\u0627\u0645 \u0647\u0630\u0647 \u0627\u0644\u0645\u0631\u062D\u0644\u0629.", 403);
      if (initial.status !== "claimed") throw new ApiError("failed-precondition", "\u0627\u0633\u062A\u0644\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0642\u0628\u0644 \u0625\u062A\u0645\u0627\u0645\u0647\u0627.", 412);
      if (!visitorStageOwnedByActor(actor, initial, stage)) throw new ApiError("permission-denied", "\u0647\u0630\u0647 \u0627\u0644\u062D\u0631\u0643\u0629 \u0645\u0633\u0646\u062F\u0629 \u0625\u0644\u0649 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631.", 403);
      const outcomeInput = asText(data.outcome, 24);
      let outcome = "";
      let completionAction = "completed";
      if (stage === "representative") {
        if (outcomeInput !== "no_purchase") throw new ApiError("invalid-argument", "\u0627\u062E\u062A\u0631 \u0646\u062A\u064A\u062C\u0629 \u062E\u062F\u0645\u0629 \u0627\u0644\u0639\u0645\u064A\u0644\u061B \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u062C\u062F\u064A\u062F \u064A\u062C\u0628 \u0646\u0642\u0644\u0647 \u0625\u0644\u0649 \u0627\u0644\u0643\u0645\u0628\u064A\u0648\u062A\u0631.", 400);
        outcome = "no_purchase";
        completionAction = "no_purchase";
      } else if (stage === "cashier") {
        if (initial.deliveryRequired === true) throw new ApiError("failed-precondition", "\u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u064A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u0627\u0644\u0646\u0642\u0644\u061B \u0627\u0646\u0642\u0644\u0647 \u0625\u0644\u0649 \u0642\u0633\u0645 \u0627\u0644\u0646\u0642\u0644 \u0623\u0648\u0644\u0627\u064B.", 412);
        if (outcomeInput && outcomeInput !== "purchased") throw new ApiError("invalid-argument", "\u0646\u062A\u064A\u062C\u0629 \u0627\u0644\u0625\u062A\u0645\u0627\u0645 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629.", 400);
        outcome = "purchased";
      } else if (stage === "shipping") {
        if (outcomeInput && outcomeInput !== "purchased") throw new ApiError("invalid-argument", "\u0646\u062A\u064A\u062C\u0629 \u0627\u0644\u0625\u062A\u0645\u0627\u0645 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629.", 400);
        outcome = "purchased";
      } else {
        throw new ApiError("failed-precondition", "\u064A\u062C\u0628 \u0646\u0642\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0644\u0644\u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u062A\u0627\u0644\u064A\u0629 \u0642\u0628\u0644 \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u062D\u0631\u0643\u0629.", 412);
      }
      const completedAt = new Date(now).toISOString();
      const result = await runTransaction(db, path, (current) => {
        if (!current || visitorStageOf(current) !== stage || current.status !== "claimed") return void 0;
        if (!visitorStageOwnedByActor(actor, current, stage)) return void 0;
        if (stage === "cashier" && current.deliveryRequired === true) return void 0;
        const next = clearVisitorStageAssignee(current);
        return {
          ...next,
          status: "completed",
          stage: "closed",
          outcome,
          ...outcome === "purchased" ? { boughtAt: completedAt } : {},
          completedAt,
          completedByUid: actor.uid,
          lastMovementAt: completedAt,
          history: visitorHistoryWith(current, visitorHistoryEvent(stage, completionAction, actor, completedAt, { toStage: "closed" }))
        };
      });
      if (!result.committed) {
        const current = result.value;
        if (!current) throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u064A\u0648\u0645.", 404);
        if (current.status === "completed") {
          if (!visitorCanReadCompletedResult(actor, current)) throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0642\u0631\u0627\u0621\u0629 \u0646\u062A\u064A\u062C\u0629 \u0647\u0630\u0647 \u0627\u0644\u062D\u0631\u0643\u0629.", 403);
          await syncKioskReceptionVisit(db, id, current, actor, now);
          return { ok: true, alreadyCompleted: true, arrival: visitorArrivalView(id, current, actor) };
        }
        if (!visitorStageOwnedByActor(actor, current, stage)) throw new ApiError("permission-denied", "\u0647\u0630\u0647 \u0627\u0644\u062D\u0631\u0643\u0629 \u0645\u0633\u0646\u062F\u0629 \u0625\u0644\u0649 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631.", 403);
        if (stage === "cashier" && current.deliveryRequired === true) throw new ApiError("failed-precondition", "\u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u064A\u062D\u062A\u0627\u062C \u0625\u0644\u0649 \u0627\u0644\u0646\u0642\u0644\u061B \u0627\u0646\u0642\u0644\u0647 \u0625\u0644\u0649 \u0642\u0633\u0645 \u0627\u0644\u0646\u0642\u0644 \u0623\u0648\u0644\u0627\u064B.", 412);
        throw new ApiError("failed-precondition", "\u062A\u063A\u064A\u0631\u062A \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0648 \u0644\u0645 \u064A\u0628\u062F\u0623 \u0627\u0644\u0645\u0648\u0638\u0641 \u062E\u062F\u0645\u062A\u0647 \u0628\u0639\u062F\u061B \u062D\u062F\u0651\u062B \u0627\u0644\u0642\u0627\u0626\u0645\u0629.", 412);
      }
      await syncKioskReceptionVisit(db, id, result.value, actor, now);
      return { ok: true, arrival: visitorArrivalView(id, result.value, actor) };
    }
    case "transferVisitorArrival": {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError("failed-precondition", "\u064A\u0645\u0643\u0646 \u0646\u0642\u0644 \u0632\u0648\u0627\u0631 \u0627\u0644\u064A\u0648\u0645 \u0641\u0642\u0637.", 412);
      const id = safeKey(data.arrivalId);
      const path = `visitorArrivals/${day}/${id}`;
      const initial = await db.get(path);
      if (!initial || typeof initial !== "object") throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u064A\u0648\u0645.", 404);
      const stage = visitorStageOf(initial);
      if (!visitorStageCanTransfer(actor, stage)) throw new ApiError("permission-denied", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0635\u0644\u0627\u062D\u064A\u0629 \u0644\u0646\u0642\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0645\u0646 \u0647\u0630\u0647 \u0627\u0644\u0645\u0631\u062D\u0644\u0629.", 403);
      if (initial.status !== "claimed") throw new ApiError("failed-precondition", "\u0627\u0633\u062A\u0644\u0645 \u0627\u0644\u0639\u0645\u064A\u0644 \u0641\u064A \u0647\u0630\u0647 \u0627\u0644\u0645\u0631\u062D\u0644\u0629 \u0642\u0628\u0644 \u0646\u0642\u0644\u0647.", 412);
      if (!visitorStageOwnedByActor(actor, initial, stage)) throw new ApiError("permission-denied", "\u0647\u0630\u0647 \u0627\u0644\u062D\u0631\u0643\u0629 \u0645\u0633\u0646\u062F\u0629 \u0625\u0644\u0649 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631.", 403);
      let nextStage = "";
      let orderNo = "";
      let deliveryRequired = initial.deliveryRequired === true;
      if (stage === "representative") {
        nextStage = "computer";
        deliveryRequired = data.deliveryRequired === true;
      } else if (stage === "computer") {
        nextStage = "cashier";
        const parsedOrderNo = parseInvoiceNumber(data.orderNo);
        if (parsedOrderNo === null) throw new ApiError("invalid-argument", "\u0627\u0643\u062A\u0628 \u0631\u0642\u0645 \u0627\u0644\u0637\u0644\u0628\u064A\u0629 \u0627\u0644\u0630\u064A \u0623\u064F\u062F\u062E\u0644 \u0639\u0644\u0649 \u0627\u0644\u0643\u0645\u0628\u064A\u0648\u062A\u0631.", 400);
        orderNo = String(parsedOrderNo);
      } else if (stage === "cashier" && initial.deliveryRequired === true) {
        nextStage = "shipping";
      } else if (stage === "cashier") {
        throw new ApiError("failed-precondition", "\u0644\u0627 \u064A\u062D\u062A\u0627\u062C \u0627\u0644\u0639\u0645\u064A\u0644 \u0625\u0644\u0649 \u0627\u0644\u0646\u0642\u0644\u061B \u0627\u0633\u062A\u062E\u062F\u0645 \u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u0634\u0631\u0627\u0621.", 412);
      } else {
        throw new ApiError("failed-precondition", "\u0644\u0627 \u062A\u0648\u062C\u062F \u0645\u0631\u062D\u0644\u0629 \u062A\u0627\u0644\u064A\u0629 \u0644\u0646\u0642\u0644 \u0627\u0644\u0639\u0645\u064A\u0644 \u0625\u0644\u064A\u0647\u0627.", 412);
      }
      const transferredAt = new Date(now).toISOString();
      const result = await runTransaction(db, path, (current) => {
        if (!current || visitorStageOf(current) !== stage || current.status !== "claimed") return void 0;
        if (!visitorStageOwnedByActor(actor, current, stage)) return void 0;
        if (stage === "cashier" && current.deliveryRequired !== true) return void 0;
        const next = clearVisitorStageAssignee(current);
        const updated = {
          ...next,
          stage: nextStage,
          status: "waiting",
          lastMovementAt: transferredAt,
          history: visitorHistoryWith(current, visitorHistoryEvent(stage, "transferred", actor, transferredAt, { toStage: nextStage }))
        };
        if (stage === "representative") {
          updated.outcome = "purchased";
          updated.boughtAt = current.boughtAt || transferredAt;
          updated.deliveryRequired = deliveryRequired;
        }
        if (stage === "computer") updated.orderNo = orderNo;
        return updated;
      });
      if (!result.committed) {
        const current = result.value;
        if (!current) throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u064A\u0644 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F \u0641\u064A \u0642\u0627\u0626\u0645\u0629 \u0627\u0644\u064A\u0648\u0645.", 404);
        if (!visitorStageOwnedByActor(actor, current, stage)) throw new ApiError("permission-denied", "\u0647\u0630\u0647 \u0627\u0644\u062D\u0631\u0643\u0629 \u0645\u0633\u0646\u062F\u0629 \u0625\u0644\u0649 \u0645\u0648\u0638\u0641 \u0622\u062E\u0631.", 403);
        if (current.status === "completed") throw new ApiError("failed-precondition", "\u0623\u064F\u063A\u0644\u0642\u062A \u062D\u0631\u0643\u0629 \u0647\u0630\u0627 \u0627\u0644\u0639\u0645\u064A\u0644 \u0628\u0627\u0644\u0641\u0639\u0644.", 412);
        throw new ApiError("failed-precondition", "\u062A\u063A\u064A\u0631\u062A \u0645\u0631\u062D\u0644\u0629 \u0627\u0644\u0639\u0645\u064A\u0644 \u0623\u0648 \u0644\u0645 \u062A\u0639\u062F \u0642\u0627\u0628\u0644\u0629 \u0644\u0644\u0646\u0642\u0644\u061B \u062D\u062F\u0651\u062B \u0627\u0644\u0642\u0627\u0626\u0645\u0629.", 412);
      }
      await syncKioskReceptionVisit(db, id, result.value, actor, now);
      return { ok: true, arrival: visitorArrivalView(id, result.value, actor) };
    }
    case "registerVisitorPushSubscription": {
      const endpoint = asText(data.endpoint, 2048);
      if (!pushEndpointUrl(endpoint)) throw new ApiError("invalid-argument", "\u0639\u0646\u0648\u0627\u0646 \u0625\u0634\u0639\u0627\u0631 Push \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645.", 400);
      const p256dh = asText(data.p256dh, 256);
      const auth = asText(data.auth, 128);
      decodePushKey(p256dh, 65, "\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u062C\u0647\u0627\u0632");
      decodePushKey(auth, 16, "\u0645\u0641\u062A\u0627\u062D \u0627\u0644\u062A\u062D\u0642\u0642");
      const subscriptionId = await uidHash(endpoint);
      const path = `visitorPushSubscriptions/${actor.repId}/${subscriptionId}`;
      const record = { uid: actor.uid, repId: actor.repId, endpoint, p256dh, auth, updatedAt: new Date(now).toISOString() };
      const result = await runTransaction(db, path, (current) => {
        if (current && current.uid !== actor.uid) return void 0;
        return { ...current || {}, ...record, createdAt: current && current.createdAt || record.updatedAt };
      });
      if (!result.committed && result.value && result.value.uid !== actor.uid) {
        throw new ApiError("permission-denied", "\u0647\u0630\u0627 \u0627\u0644\u062C\u0647\u0627\u0632 \u0645\u0631\u062A\u0628\u0637 \u0628\u062D\u0633\u0627\u0628 \u0645\u0646\u062F\u0648\u0628 \u0622\u062E\u0631.", 403);
      }
      return { ok: true };
    }
    case "removeVisitorPushSubscription": {
      const endpoint = asText(data.endpoint, 2048);
      if (!pushEndpointUrl(endpoint)) throw new ApiError("invalid-argument", "\u0639\u0646\u0648\u0627\u0646 \u0625\u0634\u0639\u0627\u0631 Push \u063A\u064A\u0631 \u0645\u062F\u0639\u0648\u0645.", 400);
      const subscriptionId = await uidHash(endpoint);
      const path = `visitorPushSubscriptions/${actor.repId}/${subscriptionId}`;
      const result = await runTransaction(db, path, (current) => current && current.uid === actor.uid ? null : void 0);
      return { ok: true, removed: result.committed };
    }
    case "getQueueRepresentatives": {
      const snap = await db.get("custReps", { orderBy: "$key", limitToLast: 500 });
      const items = [];
      for (const [id, value] of entries(snap)) {
        const repName = asText(value && value.name, 80);
        if (repName) items.push({ id, name: repName });
      }
      items.sort((a, b) => a.name.localeCompare(b.name, "ar"));
      return { items };
    }
    case "lookupCustomerInvoice": {
      const number = invoiceNumber(data.invoiceNo);
      const phone = normalizePhone(data.phone);
      if (phone.length < 8 || phone.length > 13) throw new ApiError("invalid-argument", "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
      await consumeRateLimit(db, actor, "invoiceLookup", 20, 10 * 60 * 1e3, now);
      const [numericRows, stringRows] = await Promise.all([
        db.get("custOrders", { orderBy: "no", equalTo: number, limitToFirst: 3 }),
        db.get("custOrders", { orderBy: "no", equalTo: String(number), limitToFirst: 3 })
      ]);
      const matches = /* @__PURE__ */ new Map();
      for (const [id, invoice2] of [...entries(numericRows), ...entries(stringRows)]) matches.set(id, invoice2 || {});
      if (matches.size !== 1) return { found: false };
      const invoice = [...matches.values()][0];
      if (!invoicePhones(invoice).includes(phone)) return { found: false };
      const amount = numeric(invoice.amount);
      const paid = numeric(invoice.paid);
      return {
        found: true,
        invoice: {
          invoiceNo: String(Math.trunc(numeric(invoice.no)) || number).padStart(4, "0"),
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
    case "createCustomerQueueTicket": {
      const name2 = asText(data.name, 80);
      const phone = normalizePhone(data.phone);
      const repId = asText(data.repId, 128);
      if (repId && !isSafeKey(repId)) throw new ApiError("invalid-argument", "\u0645\u0639\u0631\u0651\u0641 \u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
      if (phone.length < 8 || phone.length > 13) throw new ApiError("invalid-argument", "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
      await consumeRateLimit(db, actor, "queueTicket", 60, 10 * 60 * 1e3, now);
      let repName = "";
      if (repId) {
        const rep = await db.get(`custReps/${repId}`);
        repName = asText(rep && rep.name, 80);
        if (!repName) throw new ApiError("invalid-argument", "\u0627\u0644\u0645\u0646\u062F\u0648\u0628 \u0627\u0644\u0645\u062E\u062A\u0627\u0631 \u063A\u064A\u0631 \u0645\u062A\u0627\u062D.", 400);
      }
      const day = cairoDayKey(new Date(now));
      const createdAt = new Date(now).toISOString();
      const arrivalId = asText(data.arrivalId, 80);
      const arrivalDayInput = asText(data.arrivalDay || data.day, 10);
      let linkedArrival = null;
      let linkedLegacyVisit = null;
      if (arrivalId || arrivalDayInput) {
        if (!arrivalId || !arrivalDayInput || !/^[A-Za-z0-9_-]{24,80}$/.test(arrivalId)) {
          throw new ApiError("invalid-argument", "\u0628\u064A\u0627\u0646\u0627\u062A \u0631\u0628\u0637 \u0631\u0642\u0645 \u0627\u0644\u062F\u0648\u0631 \u0628\u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629.", 400);
        }
        const arrivalDay = validateDay(arrivalDayInput);
        if (arrivalDay !== day) throw new ApiError("failed-precondition", "\u064A\u0645\u0643\u0646 \u0625\u0635\u062F\u0627\u0631 \u062F\u0648\u0631 \u0627\u0644\u064A\u0648\u0645 \u0644\u0644\u0632\u064A\u0627\u0631\u0629 \u0627\u0644\u0646\u0634\u0637\u0629 \u0641\u0642\u0637.", 412);
        const [arrival, owner, legacy] = await Promise.all([
          db.get(`visitorArrivals/${arrivalDay}/${arrivalId}`),
          db.get(`visitorArrivalOwners/${arrivalDay}/${arrivalId}`),
          db.get(`receptionVisits/${kioskReceptionVisitId(arrivalId)}`)
        ]);
        if (!arrival || !owner || owner.uid !== actor.uid) {
          throw new ApiError("permission-denied", "\u0644\u0627 \u064A\u0645\u0643\u0646 \u0631\u0628\u0637 \u0631\u0642\u0645 \u0627\u0644\u062F\u0648\u0631 \u0628\u0645\u062D\u0627\u0648\u0644\u0629 \u0648\u0635\u0648\u0644 \u0645\u0646 \u062D\u0633\u0627\u0628 \u0622\u062E\u0631.", 403);
        }
        if (!legacy || legacy.workflowSource !== "customer_kiosk" || legacy.workflowArrivalId !== arrivalId || normalizePhone(legacy.phone) !== phone || !/^VIS-\d{4}-\d{4,}$/.test(String(arrival.visitNo || ""))) {
          throw new ApiError("failed-precondition", "\u0644\u0645 \u064A\u0643\u062A\u0645\u0644 \u0633\u062C\u0644 \u0627\u0644\u0632\u064A\u0627\u0631\u0629 \u0627\u0644\u0645\u0631\u062A\u0628\u0637 \u0628\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641\u061B \u0623\u0639\u062F \u062A\u0633\u062C\u064A\u0644 \u0627\u0644\u0648\u0635\u0648\u0644.", 412);
        }
        linkedArrival = { id: arrivalId, day: arrivalDay, row: arrival };
        linkedLegacyVisit = legacy;
      }
      let ticket;
      if (linkedArrival) {
        const ticketId = `KIOSK-${linkedArrival.id}`;
        const ticketPath = `customerQueue/${day}/${ticketId}`;
        const existingTicket = await db.get(ticketPath);
        if (existingTicket && existingTicket.createdByUid !== actor.uid) {
          throw new ApiError("permission-denied", "\u0631\u0642\u0645 \u0627\u0644\u062F\u0648\u0631 \u0645\u0631\u062A\u0628\u0637 \u0628\u0645\u062D\u0627\u0648\u0644\u0629 \u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0623\u062E\u0631\u0649.", 403);
        }
        if (existingTicket) {
          ticket = existingTicket;
        } else {
          const number = await nextDailyNumber(db, "customerQueueCounters", day);
          const candidate = {
            day,
            number,
            ticketNo: String(number).padStart(3, "0"),
            phone,
            service: "new_visitor",
            status: "waiting",
            createdAt,
            createdByUid: actor.uid,
            visitorArrivalId: linkedArrival.id,
            visitorArrivalDay: linkedArrival.day,
            visitNo: linkedLegacyVisit.visitNo,
            arrivalEntryNo: asText(linkedArrival.row.entryNo, 12)
          };
          if (name2) candidate.name = name2;
          if (repId) {
            candidate.repId = repId;
            candidate.repName = repName;
          }
          const result = await runTransaction(db, ticketPath, (current) => current ? void 0 : candidate);
          ticket = result.value || (result.committed ? candidate : null);
          if (!ticket || ticket.createdByUid !== actor.uid || ticket.visitorArrivalId !== linkedArrival.id) {
            throw new ApiError("already-exists", "\u062A\u0639\u0630\u0631 \u062A\u062B\u0628\u064A\u062A \u0631\u0642\u0645 \u0627\u0644\u062F\u0648\u0631 \u0639\u0644\u0649 \u0627\u0644\u0632\u064A\u0627\u0631\u0629\u061B \u0623\u0639\u062F \u0627\u0644\u0645\u062D\u0627\u0648\u0644\u0629.", 409);
          }
        }
        const arrivalPath = `visitorArrivals/${linkedArrival.day}/${linkedArrival.id}`;
        const arrivalUpdate = await runTransaction(db, arrivalPath, (current) => {
          if (!current || current.visitNo !== linkedLegacyVisit.visitNo) return void 0;
          if (current.queueTicketNo === ticket.ticketNo && current.queueTicketId === ticketId) return void 0;
          return {
            ...current,
            queueTicketNo: ticket.ticketNo,
            queueTicketId: ticketId,
            updatedAt: createdAt
          };
        });
        const savedArrival = arrivalUpdate.value || linkedArrival.row;
        await syncKioskReceptionVisit(db, linkedArrival.id, savedArrival, actor, now);
      } else {
        const number = await nextDailyNumber(db, "customerQueueCounters", day);
        ticket = {
          day,
          number,
          ticketNo: String(number).padStart(3, "0"),
          phone,
          service: "new_visitor",
          status: "waiting",
          createdAt,
          createdByUid: actor.uid
        };
        if (name2) ticket.name = name2;
        if (repId) {
          ticket.repId = repId;
          ticket.repName = repName;
        }
        await db.post(`customerQueue/${day}`, ticket);
      }
      const publicTicket = { ticketNo: asText(ticket.ticketNo, 12), createdAt: asText(ticket.createdAt, 40) };
      if (repName) publicTicket.repName = repName;
      if (linkedArrival) {
        publicTicket.visitNo = linkedLegacyVisit.visitNo;
        publicTicket.entryNo = asText(linkedArrival.row.entryNo, 12);
      }
      return { ticket: publicTicket };
    }
    case "submitCustomerComplaint": {
      const name2 = asText(data.name, 80);
      const phone = normalizePhone(data.phone);
      const category = complaintCategory(data.category);
      const details = asText(data.details, 1500);
      if (phone.length < 8 || phone.length > 13) throw new ApiError("invalid-argument", "\u0631\u0642\u0645 \u0627\u0644\u0647\u0627\u062A\u0641 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D.", 400);
      if (details.length < 8) throw new ApiError("invalid-argument", "\u062A\u0641\u0627\u0635\u064A\u0644 \u0627\u0644\u0634\u0643\u0648\u0649 \u0642\u0635\u064A\u0631\u0629 \u062C\u062F\u064B\u0627.", 400);
      await consumeRateLimit(db, actor, "customerComplaint", 12, 10 * 60 * 1e3, now);
      const day = cairoDayKey(new Date(now));
      const sequence = await nextDailyNumber(db, "customerComplaintCounters", day);
      const complaintNo = `C-${day.replace(/-/g, "")}-${String(sequence).padStart(3, "0")}`;
      const createdAt = new Date(now).toISOString();
      const complaint = {
        complaintNo,
        day,
        phone,
        category,
        details,
        status: "new",
        createdAt,
        createdByUid: actor.uid
      };
      if (name2) complaint.name = name2;
      await db.post("customerComplaints", complaint);
      return { complaintNo, createdAt };
    }
    case "getCustomerQueueToday": {
      const day = cairoDayKey(new Date(now));
      const [ticketRows, counter] = await Promise.all([
        db.get(`customerQueue/${day}`, { orderBy: "$key", limitToLast: 500 }),
        db.get(`customerQueueCounters/${day}`)
      ]);
      const items = entries(ticketRows).map(([id, ticket]) => ({ id, ...ticket || {} }));
      items.sort((a, b) => numeric(a.number) - numeric(b.number));
      return { day, totalToday: Number(counter) || items.length, items };
    }
    case "getCustomerComplaints": {
      const rows = await db.get("customerComplaints", { orderBy: "$key", limitToLast: 250 });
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
          status: COMPLAINT_STATUSES.has(complaint.status) ? complaint.status : "new",
          createdAt: asText(complaint.createdAt, 40),
          updatedAt: asText(complaint.updatedAt, 40),
          followUps: listValues(complaint.followUps).slice(-30).map((item) => ({
            at: asText(item && item.at, 40),
            by: asText(item && item.by, 80),
            note: asText(item && item.note, 1e3),
            status: COMPLAINT_STATUSES.has(item && item.status) ? item.status : ""
          }))
        };
      });
      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { items };
    }
    case "updateCustomerQueueTicket": {
      const day = validateDay(data.day);
      if (day !== cairoDayKey(new Date(now))) throw new ApiError("failed-precondition", "\u064A\u0645\u0643\u0646 \u062A\u062D\u062F\u064A\u062B \u062A\u0630\u0627\u0643\u0631 \u0627\u0644\u064A\u0648\u0645 \u0641\u0642\u0637.", 412);
      const id = safeKey(data.ticketId);
      const status = asText(data.status, 20);
      if (!QUEUE_STATUSES.has(status)) throw new ApiError("invalid-argument", "\u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u0630\u0643\u0631\u0629 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629.", 400);
      const updatedAt = new Date(now).toISOString();
      const result = await runTransaction(db, `customerQueue/${day}/${id}`, (current) => {
        if (!current || typeof current !== "object") return void 0;
        const currentStatus = QUEUE_STATUSES.has(current.status) ? current.status : "waiting";
        if (currentStatus !== status && !QUEUE_TRANSITIONS[currentStatus].has(status)) return void 0;
        return { ...current, status, updatedAt, updatedBy: actor.name, updatedByUid: actor.uid };
      });
      if (!result.committed) throw new ApiError("failed-precondition", "\u062A\u063A\u064A\u0631\u062A \u062D\u0627\u0644\u0629 \u0627\u0644\u062A\u0630\u0643\u0631\u0629 \u0623\u0648 \u0644\u0645 \u062A\u0639\u062F \u0645\u062A\u0627\u062D\u0629\u061B \u062D\u062F\u0651\u062B \u0627\u0644\u0642\u0627\u0626\u0645\u0629.", 412);
      return { ok: true };
    }
    case "updateCustomerComplaint": {
      const id = safeKey(data.complaintId);
      const status = asText(data.status, 20);
      const note = asText(data.followUpNote, 1e3);
      if (!COMPLAINT_STATUSES.has(status)) throw new ApiError("invalid-argument", "\u062D\u0627\u0644\u0629 \u0627\u0644\u0634\u0643\u0648\u0649 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629.", 400);
      if (!note && status === "in_progress") throw new ApiError("invalid-argument", "\u0627\u0643\u062A\u0628 \u0645\u0644\u0627\u062D\u0638\u0629 \u0627\u0644\u0645\u062A\u0627\u0628\u0639\u0629.", 400);
      const updatedAt = new Date(now).toISOString();
      const result = await runTransaction(db, `customerComplaints/${id}`, (current) => {
        if (!current || typeof current !== "object") return void 0;
        const history = listValues(current.followUps);
        history.push({
          at: updatedAt,
          by: actor.name,
          byUid: actor.uid,
          note: note || `\u062A\u0645 \u062A\u062D\u062F\u064A\u062B \u0627\u0644\u062D\u0627\u0644\u0629 \u0625\u0644\u0649: ${COMPLAINT_STATUS_LABELS[status]}`,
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
      if (!result.committed) throw new ApiError("not-found", "\u0627\u0644\u0634\u0643\u0648\u0649 \u063A\u064A\u0631 \u0645\u0648\u062C\u0648\u062F\u0629.", 404);
      return { ok: true };
    }
    default:
      throw new ApiError("not-found", "\u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641\u0629.", 404);
  }
}
__name(executeCall, "executeCall");
function configuredOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
}
__name(configuredOrigins, "configuredOrigins");
function responseHeaders(request, env) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  const origin = request.headers.get("Origin");
  if (origin && configuredOrigins(env).includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return headers;
}
__name(responseHeaders, "responseHeaders");
function jsonResponse(request, env, body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(request, env) });
}
__name(jsonResponse, "jsonResponse");
function errorStatus(error) {
  if (Number.isInteger(error && error.status)) return error.status;
  return 500;
}
__name(errorStatus, "errorStatus");
async function handleApiRequest(request, env, dependencies = {}) {
  const origin = request.headers.get("Origin");
  if (origin && !configuredOrigins(env).includes(origin)) {
    return jsonResponse(request, env, { error: { code: "permission-denied", message: "\u0645\u0635\u062F\u0631 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0645\u0633\u0645\u0648\u062D." } }, 403);
  }
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders(request, env) });
  }
  if (request.method !== "POST") {
    return jsonResponse(request, env, { error: { code: "invalid-argument", message: "\u0627\u0633\u062A\u062E\u062F\u0645 POST \u0644\u0647\u0630\u0647 \u0627\u0644\u0639\u0645\u0644\u064A\u0629." } }, 405);
  }
  const url = new URL(request.url);
  const routeMatch = url.pathname.match(/^\/api\/([A-Za-z][A-Za-z0-9]+)\/?$/);
  const name = routeMatch && routeMatch[1];
  if (!name || !CALLABLE_NAMES.has(name)) {
    return jsonResponse(request, env, { error: { code: "not-found", message: "\u0627\u0644\u0639\u0645\u0644\u064A\u0629 \u063A\u064A\u0631 \u0645\u0639\u0631\u0648\u0641\u0629." } }, 404);
  }
  const contentLength = Number(request.headers.get("Content-Length")) || 0;
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse(request, env, { error: { code: "invalid-argument", message: "\u062D\u062C\u0645 \u0627\u0644\u0637\u0644\u0628 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u0633\u0645\u0648\u062D." } }, 413);
  }
  let data;
  try {
    const text = await request.text();
    if (encoder.encode(text).byteLength > MAX_BODY_BYTES) {
      return jsonResponse(request, env, { error: { code: "invalid-argument", message: "\u062D\u062C\u0645 \u0627\u0644\u0637\u0644\u0628 \u0623\u0643\u0628\u0631 \u0645\u0646 \u0627\u0644\u0645\u0633\u0645\u0648\u062D." } }, 413);
    }
    data = text ? JSON.parse(text) : {};
    if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
  } catch {
    return jsonResponse(request, env, { error: { code: "invalid-argument", message: "\u0635\u064A\u063A\u0629 \u0627\u0644\u0637\u0644\u0628 \u063A\u064A\u0631 \u0635\u0627\u0644\u062D\u0629." } }, 400);
  }
  const authorization = request.headers.get("Authorization") || "";
  const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
  if (!tokenMatch) {
    return jsonResponse(request, env, { error: { code: "unauthenticated", message: "\u0633\u062C\u0651\u0644 \u0627\u0644\u062F\u062E\u0648\u0644 \u0628\u062D\u0633\u0627\u0628 \u0627\u0644\u0627\u0633\u062A\u0642\u0628\u0627\u0644 \u0623\u0648\u0644\u0627\u064B." } }, 401);
  }
  try {
    const fetchImpl = dependencies.fetchImpl || fetch;
    const claims = dependencies.verifyToken ? await dependencies.verifyToken(tokenMatch[1]) : await verifyFirebaseIdToken(tokenMatch[1], env.FIREBASE_PROJECT_ID, {
      fetchImpl,
      jwksUrl: dependencies.jwksUrl,
      now: dependencies.now
    });
    const db = dependencies.db || createRtdbClient(env, { fetchImpl, now: dependencies.now });
    let actor;
    if (name === "getVisitorArrivalsToday") {
      actor = await requireVisitorActor(claims, db, { allowManager: true, allowRep: true, allowStage: true, allowView: true });
    } else if (name === "getVisitorArrivalReports") {
      actor = await requireVisitorActor(claims, db, { allowManager: true, allowReports: true });
    } else if (name === "getVisitorArrivalStatus") {
      actor = await requireRole(claims, ["reception.kiosk"], db);
    } else if (name === "registerVisitorPushSubscription" || name === "removeVisitorPushSubscription") {
      actor = await requireVisitorActor(claims, db, { allowRep: true, requireRep: true });
    } else if (name === "claimVisitorArrival" || name === "completeVisitorArrival" || name === "transferVisitorArrival") {
      actor = await requireVisitorActor(claims, db, { allowManager: true, allowRep: true, allowStage: true });
    } else {
      const allowedPermissions = name === "customerQueueHealth" ? ["reception.kiosk", "reception.queue.manage"] : name === "getQueueRepresentatives" || name === "lookupCustomerInvoice" || name === "createCustomerQueueTicket" || name === "submitCustomerComplaint" || name === "createVisitorArrival" ? ["reception.kiosk"] : ["reception.queue.manage"];
      actor = await requireRole(claims, allowedPermissions, db);
    }
    const now = (dependencies.now || Date.now)();
    const result = await executeCall(name, data, actor, db, now, env, {
      ctx: dependencies.ctx,
      fetchImpl: dependencies.pushFetchImpl || fetchImpl
    });
    return jsonResponse(request, env, result, 200);
  } catch (error) {
    const apiError = error instanceof ApiError ? error : new ApiError("internal", "\u062D\u062F\u062B \u062E\u0637\u0623 \u062F\u0627\u062E\u0644\u064A. \u062D\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062E\u0631\u0649 \u0623\u0648 \u0631\u0627\u062C\u0639 \u0645\u0633\u0624\u0648\u0644 \u0627\u0644\u0646\u0638\u0627\u0645.", 500);
    return jsonResponse(request, env, {
      error: { code: apiError.code, message: apiError.message }
    }, errorStatus(apiError));
  }
}
__name(handleApiRequest, "handleApiRequest");
function resetCachesForTests() {
  jwksCache.clear();
  accessTokenCache.clear();
}
__name(resetCachesForTests, "resetCachesForTests");
var index_default = {
  fetch(request, env, ctx) {
    return handleApiRequest(request, env, { ctx });
  }
};
export {
  ApiError,
  createGoogleAccessToken,
  createRtdbClient,
  index_default as default,
  handleApiRequest,
  resetCachesForTests,
  verifyFirebaseIdToken
};
//# sourceMappingURL=index.js.map
