/* ==========================================================================
   AlRahma ERP — Lightweight PWA Offline Cache Service Worker (sw.js)
   - HTML / Navigation: Network-First (preserves instant Live OTA updates)
   - Static CDN / Fonts / Icons: Stale-While-Revalidate (fast mobile startup)
   - Firebase / Live FX APIs / non-GET: Network-Only (never cached)
   ========================================================================== */
const CACHE_NAME = 'alrahma-static-v2';
const APP_CACHE_PREFIX = 'alrahma-static-';

const STATIC_HOSTS = [
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'cdnjs.cloudflare.com',
    'cdn.tailwindcss.com',
    'cdn.jsdelivr.net',
    'www.gstatic.com'
];

const BYPASS_HOSTS = [
    'firebaseio.com',
    'firebasedatabase.app',
    'open.er-api.com',
    'identitytoolkit.googleapis.com',
    'securetoken.googleapis.com',
    'firebasestorage.googleapis.com'
];

self.addEventListener('install', event => {
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k.startsWith(APP_CACHE_PREFIX) && k !== CACHE_NAME).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('push', event => {
    let payload = {};
    try { payload = event.data ? event.data.json() : {}; }
    catch { payload = { body: event.data ? event.data.text() : '' }; }
    const title = String(payload.title || 'تنبيه وصول جديد');
    const body = String(payload.body || 'وصل زائر جديد إلى المعرض.');
    const icon = new URL('./assets/alrahma-logo-bw.png', self.registration.scope).toString();
    const windowClients = self.clients.matchAll({ type: 'window', includeUncontrolled: true }).catch(() => []);
    event.waitUntil(windowClients.then(clientList => {
        // A customer-facing call display must stay clean: do not float staff arrival
        // details over the public screen while it is open and visible.
        const publicCallScreenVisible = clientList.some(client => {
            if (client.visibilityState !== 'visible') return false;
            try {
                const clientUrl = new URL(client.url);
                return clientUrl.origin === self.location.origin
                    && /^#\/reception\/call\/(representative|computer|cashier|shipping)\/\d{1,3}$/.test(clientUrl.hash);
            } catch (_) { return false; }
        });
        if (publicCallScreenVisible) return;
        return self.registration.showNotification(title, {
            body,
            icon,
            badge: icon,
            tag: String(payload.tag || 'visitor-arrival'),
            renotify: true,
            dir: 'rtl',
            lang: 'ar',
            data: { url: String(payload.url || '#/reception/arrivals') }
        });
    }));
});

self.addEventListener('notificationclick', event => {
    event.notification.close();
    const scopeUrl = new URL(self.registration.scope);
    const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : `${scopeUrl.pathname}/`;
    const basePath = scopeUrl.pathname.replace(/\/$/, '');
    const isInAppPath = pathname => pathname === basePath || pathname.startsWith(scopePath);
    const fallbackTarget = new URL('#/reception/arrivals', scopeUrl);
    let targetUrl;
    try {
        targetUrl = new URL(String(event.notification.data && event.notification.data.url || '#/reception/arrivals'), scopeUrl);
        if (targetUrl.origin !== scopeUrl.origin || !isInAppPath(targetUrl.pathname)) targetUrl = fallbackTarget;
    } catch (_) { targetUrl = fallbackTarget; }
    const target = targetUrl.toString();
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
        const existing = clientList.find(client => {
            try {
                const clientUrl = new URL(client.url);
                return clientUrl.origin === scopeUrl.origin && isInAppPath(clientUrl.pathname);
            } catch (_) { return false; }
        });
        if (existing) {
            if (typeof existing.navigate === 'function') return existing.navigate(target).then(() => existing.focus());
            return existing.focus();
        }
        return self.clients.openWindow(target);
    }));
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;

    let url;
    try { url = new URL(req.url); } catch (e) { return; }
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') return;

    // Never intercept Firebase RTDB, Auth, Storage, or Live FX rates
    if (BYPASS_HOSTS.some(h => url.hostname.endsWith(h))) return;
    if (url.href.includes('currency-api')) return;

    // 1) Navigation / index.html -> Network-First (Live OTA always fresh!)
    if (req.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname.endsWith('/')) {
        event.respondWith(
            fetch(req)
                .then(res => {
                    if (res && res.ok) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
                    }
                    return res;
                })
                .catch(() => caches.match(req))
        );
        return;
    }

    // 2) Static CDN libraries, fonts, icons, local images -> Stale-While-Revalidate
    const isStaticCdn = STATIC_HOSTS.some(h => url.hostname === h || url.hostname.endsWith('.' + h));
    const isLocalAsset = url.origin === self.location.origin && /\.(css|js|png|jpg|jpeg|svg|webp|woff2?|ico|json)$/i.test(url.pathname);
    if (isStaticCdn || isLocalAsset) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(req).then(cached => {
                    const networkFetch = fetch(req).then(res => {
                        if (res && (res.ok || res.type === 'opaque')) {
                            cache.put(req, res.clone()).catch(() => {});
                        }
                        return res;
                    }).catch(() => cached);
                    return cached || networkFetch;
                })
            )
        );
    }
});
