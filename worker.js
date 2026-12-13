/**
 * AlRahma Customer Reception API — Cloudflare Worker
 *
 * Initial safe scaffold only.
 * This file deliberately does NOT read or write Firebase yet.
 * The current index.html contains a staged reception UI; API contracts,
 * Firebase data model, and server-side role checks must be wired before
 * enabling ticket creation, invoice lookup, complaints, or admin actions.
 *
 * Required Cloudflare bindings:
 * - FIREBASE_PROJECT_ID (plain variable)
 * - FIREBASE_DATABASE_URL (plain variable)
 * - ALLOWED_ORIGINS (comma-separated origins)
 * - GOOGLE_SERVICE_ACCOUNT_JSON (Secret; add only after rotating any exposed key)
 */

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = allowedOrigins(env);
  const headers = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowed = allowedOrigins(env);
    const headers = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      if (origin && !allowed.includes(origin)) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers });
    }

    if (origin && !allowed.includes(origin)) {
      return json({ ok: false, error: "origin_not_allowed" }, 403, headers);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        ok: true,
        service: "alrahma-customer-reception",
        stage: "scaffold",
        firebaseConfigured: Boolean(env.FIREBASE_PROJECT_ID && env.FIREBASE_DATABASE_URL),
        serviceAccountSecretPresent: Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON),
        apiReady: false,
        message: "Reception API is not enabled until authentication, authorization, and data paths are implemented.",
      }, 200, headers);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({
        ok: false,
        error: "not_implemented",
        message: "This endpoint is intentionally disabled until secure Firebase authentication and role checks are implemented.",
      }, 501, headers);
    }

    return json({ ok: false, error: "not_found" }, 404, headers);
  },
};
