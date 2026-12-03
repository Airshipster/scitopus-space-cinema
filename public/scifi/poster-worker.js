const IMAGE_CACHE = "space-atlas-posters-v1", META_CACHE = "space-atlas-poster-times-v1", DAY = 864e5, MAX_IMAGES = 1600;

const HOSTS = new Set([ "st.kp.yandex.net", "avatars.mds.yandex.net", "m.media-amazon.com", "images-na.ssl-images-amazon.com", "static.tvmaze.com", "images.metahub.space", "live.metahub.space", "image.tmdb.org", "upload.wikimedia.org", "thumb.wikimedia.org" ]);

const inflight = new Map, preparedFallback = new Map;

let hits = 0, misses = 0, storageFallbacks = 0, imageCount = null, countLoading = null;

const networkWaiters = [];

let networkActive = 0, nextNetworkStart = 0;

const metaKey = url => new URL("/__poster_time/" + encodeURIComponent(url), self.location.origin).href;

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

async function trim(cache, number = 1) {
    const keys = await cache.keys(), removed = keys.slice(0, number);
    for (const key of removed) await cache.delete(key);
    imageCount = Math.max(0, keys.length - removed.length);
}

async function countImages(cache) {
    if (imageCount != null) return imageCount;
    if (!countLoading) countLoading = cache.keys().then(keys => {
        imageCount = keys.length;
        return imageCount;
    });
    return countLoading;
}

async function canCacheMore() {
    try {
        const estimate = await (self.navigator.storage?.estimate?.());
        if (!Number.isFinite(estimate?.quota) || !Number.isFinite(estimate?.usage)) return true;
        const reserve = Math.max(256 * 1024 * 1024, estimate.quota * .15) + 24 * 1024 * 1024;
        return estimate.quota - estimate.usage > reserve;
    } catch {
        return true;
    }
}

async function fetchLimited(request, cache) {
    await new Promise(resolve => {
        if (networkActive < 3) {
            networkActive++;
            resolve();
        } else networkWaiters.push(resolve);
    });
    try {
        const delay = Math.max(0, nextNetworkStart - Date.now());
        nextNetworkStart = Math.max(Date.now(), nextNetworkStart) + 150;
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const controller = new AbortController, timer = setTimeout(() => controller.abort(), request.url.includes("kp.yandex") ? 4e3 : 6300);
        try {
            return await fetch(new Request(request, {
                cache: cache,
                signal: controller.signal
            }));
        } finally {
            clearTimeout(timer);
        }
    } finally {
        const next = networkWaiters.shift();
        if (next) next(); else networkActive--;
    }
}

async function cachedPoster(url) {
    const [images, times] = await Promise.all([ caches.open(IMAGE_CACHE), caches.open(META_CACHE) ]), stamp = await times.match(metaKey(url));
    let savedAt = 0;
    if (stamp) try {
        savedAt = (await stamp.json()).savedAt || 0;
    } catch {}
    if (savedAt && Date.now() - savedAt < DAY && await images.match(url, {
        ignoreVary: true
    })) return {
        cached: true,
        expiresAt: savedAt + DAY
    };
    return {
        cached: false,
        canStore: await canCacheMore()
    };
}

async function getPoster(request) {
    const imageCache = await caches.open(IMAGE_CACHE), times = await caches.open(META_CACHE), key = metaKey(request.url), stamp = await times.match(key);
    let time = 0;
    if (stamp) try {
        time = (await stamp.json()).savedAt || 0;
    } catch {}
    const fresh = time && Date.now() - time < DAY, reset = !time && await times.match(new URL("/__poster_reset", self.location.origin).href);
    if (fresh) {
        const stored = await imageCache.match(request, {
            ignoreVary: true
        });
        if (stored) {
            hits++;
            return stored;
        }
    }
    const response = await fetchLimited(request, fresh ? "force-cache" : time || reset ? "reload" : "default");
    if (response.type === "opaque" || response.ok) {
        misses++;
        if (await canCacheMore()) {
            try {
                const existing = await imageCache.match(request, {
                    ignoreVary: true
                });
                if (!existing && await countImages(imageCache) >= MAX_IMAGES) await trim(imageCache, 32);
                await imageCache.put(request, response.clone());
                if (!existing) imageCount = await countImages(imageCache) + 1;
                await times.put(key, new Response(JSON.stringify({
                    savedAt: fresh ? time : Date.now()
                }), {
                    headers: {
                        "Content-Type": "application/json"
                    }
                }));
            } catch {
                storageFallbacks++;
            }
        } else storageFallbacks++;
    }
    return response;
}

function sharedPoster(request) {
    let pending = inflight.get(request.url);
    if (!pending) {
        pending = getPoster(request).finally(() => inflight.delete(request.url));
        inflight.set(request.url, pending);
    }
    return pending;
}

self.addEventListener("fetch", event => {
    const request = event.request, url = new URL(request.url);
    if (request.method !== "GET" || request.destination !== "image" || !HOSTS.has(url.hostname)) return;
    url.searchParams.delete("__space_cache");
    const normalized = new Request(url.href, {
        mode: "no-cors",
        credentials: "omit",
        referrerPolicy: "no-referrer"
    });
    const fallback = preparedFallback.get(url.href);
    if (fallback) {
        preparedFallback.delete(url.href);
        if (fallback.expiresAt > Date.now()) {
            event.respondWith(Promise.resolve(fallback.response.clone()));
            return;
        }
    }
    const pending = sharedPoster(normalized);
    event.respondWith(pending.then(response => response.clone()));
});

self.addEventListener("message", event => {
    const data = event.data || {};
    if (data.type === "poster-probe" && HOSTS.has(new URL(data.url).hostname)) event.waitUntil(cachedPoster(data.url).then(result => event.ports[0]?.postMessage(result)).catch(() => event.ports[0]?.postMessage({
        cached: false
    })));
    if (data.type === "poster-prepare" && HOSTS.has(new URL(data.url).hostname)) {
        const request = new Request(data.url, {
            mode: "no-cors",
            credentials: "omit",
            referrerPolicy: "no-referrer"
        });
        event.waitUntil(sharedPoster(request).then(async response => {
            const cached = await cachedPoster(data.url), device = !!cached.cached, ok = response.type === "opaque" || response.ok;
            if (ok && !device) {
                if (preparedFallback.size >= 32) preparedFallback.delete(preparedFallback.keys().next().value);
                preparedFallback.set(data.url, {
                    response: response.clone(),
                    expiresAt: Date.now() + 12e3
                });
            }
            event.ports[0]?.postMessage({
                ok: ok,
                device: device,
                expiresAt: cached.expiresAt || Date.now() + DAY
            });
        }).catch(() => event.ports[0]?.postMessage({
            ok: false
        })));
    }
    if (data.type === "poster-failed") event.waitUntil(caches.open(IMAGE_CACHE).then(cache => cache.delete(data.url)));
    if (data.type === "poster-cache-clear") event.waitUntil(Promise.all([ caches.delete(IMAGE_CACHE), caches.delete(META_CACHE) ]).then(async () => {
        imageCount = 0;
        countLoading = null;
        const cache = await caches.open(META_CACHE);
        await cache.put(new URL("/__poster_reset", self.location.origin).href, new Response(JSON.stringify({
            resetAt: Date.now()
        })));
        event.ports[0]?.postMessage({
            ok: true
        });
    }));
    if (data.type === "poster-cache-stats") event.waitUntil(caches.open(IMAGE_CACHE).then(cache => cache.keys()).then(keys => event.ports[0]?.postMessage({
        cached: keys.length,
        hits: hits,
        misses: misses,
        storageFallbacks: storageFallbacks,
        ttlHours: 24
    })));
});