const DAY = 864e5, FAIL_TTL = 36e5, MAX_NETWORK = 3, MAX_CACHED = 12, MAX_PROBES = 16, MAX_MEMORY = 256;

const ready = new Map, pending = new Map, failures = new Map, probes = [], cachedQueue = [], networkQueue = [];

let activeNetwork = 0, activeCached = 0, activeProbes = 0, cacheMode = "http", loaded = 0;

try {
    for (const [url, time] of JSON.parse(localStorage.getItem("space-poster-failures-v1") || "[]")) if (Date.now() - time < FAIL_TTL) failures.set(url, time);
} catch {}

function rememberFailure(url) {
    failures.set(url, Date.now());
    try {
        localStorage.setItem("space-poster-failures-v1", JSON.stringify([ ...failures ]));
    } catch {}
    navigator.serviceWorker?.controller?.postMessage({
        type: "poster-failed",
        url: url
    });
}

function workerRequest(type, url, timeout) {
    return new Promise(resolve => {
        const controller = navigator.serviceWorker?.controller;
        if (!controller) {
            resolve(null);
            return;
        }
        const channel = new MessageChannel;
        let done = false;
        const finish = value => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            channel.port1.close();
            resolve(value);
        };
        const timer = setTimeout(() => finish(null), timeout);
        channel.port1.onmessage = e => finish(e.data);
        try {
            controller.postMessage({
                type: type,
                url: url
            }, [ channel.port2 ]);
        } catch {
            finish(null);
        }
    });
}

function finishTask(task, ok, img, expiresAt, done) {
    if (ok) {
        ready.delete(task.url);
        ready.set(task.url, {
            image: img,
            expiresAt: expiresAt
        });
        if (ready.size > MAX_MEMORY) ready.delete(ready.keys().next().value);
        failures.delete(task.url);
        loaded++;
        task.resolve(img);
    } else {
        if (task.consumers) rememberFailure(task.url);
        task.reject(task.consumers ? new Error("Poster unavailable") : new DOMException("Cancelled", "AbortError"));
    }
    if (pending.get(task.url) === task) pending.delete(task.url);
    done();
    pump();
}

function discardUnused(task) {
    if (task.consumers) return false;
    if (pending.get(task.url) === task) pending.delete(task.url);
    task.reject(new DOMException("Cancelled", "AbortError"));
    return true;
}

function decodeTask(task, {device: device = false, expiresAt: expiresAt = Date.now() + DAY} = {}, done) {
    const img = new Image;
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    let settled = false;
    const finish = async ok => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        img.onload = img.onerror = null;
        if (ok) try {
            await img.decode();
        } catch {}
        finishTask(task, ok, img, expiresAt, done);
    };
    const timer = setTimeout(() => {
        finish(false);
        img.src = "";
    }, device ? 6500 : 1e4);
    img.onload = () => finish(img.naturalWidth > 2 && !(img.naturalWidth === 208 && img.naturalHeight === 304 && /iphone360_/.test(task.url)));
    img.onerror = () => finish(false);
    const source = new URL(task.url);
    if (device) source.searchParams.set("__space_cache", String(expiresAt));
    img.src = source.href;
}

function pump() {
    if (document.hidden) return;
    while (activeProbes < MAX_PROBES && probes.length) {
        const task = probes.shift();
        if (discardUnused(task)) continue;
        if (new URL(task.url, location.href).origin === location.origin) {
            task.local = true;
            cachedQueue.push(task);
            continue;
        }
        activeProbes++;
        workerRequest("poster-probe", task.url, 2500).then(result => {
            if (discardUnused(task)) return;
            if (result?.cached) {
                task.expiresAt = result.expiresAt;
                cachedQueue.push(task);
            } else {
                task.skipPrepare = result?.canStore === false;
                networkQueue.push(task);
            }
        }).finally(() => {
            activeProbes--;
            pump();
        });
    }
    while (activeCached < MAX_CACHED && cachedQueue.length) {
        const task = cachedQueue.shift();
        if (discardUnused(task)) continue;
        activeCached++;
        decodeTask(task, task.local ? {
            device: false
        } : {
            device: true,
            expiresAt: task.expiresAt
        }, () => activeCached--);
    }
    while (activeNetwork < MAX_NETWORK && networkQueue.length) {
        const task = networkQueue.shift();
        if (discardUnused(task)) continue;
        activeNetwork++;
        if (task.skipPrepare) {
            decodeTask(task, {
                device: false
            }, () => activeNetwork--);
            continue;
        }
        workerRequest("poster-prepare", task.url, 8e3).then(result => {
            if (!task.consumers) {
                finishTask(task, false, null, 0, () => activeNetwork--);
                return;
            }
            if (result && !result.ok) {
                finishTask(task, false, null, 0, () => activeNetwork--);
                return;
            }
            decodeTask(task, result || {
                device: false
            }, () => activeNetwork--);
        }).catch(() => finishTask(task, false, null, 0, () => activeNetwork--));
    }
}

function subscribe(task, signal) {
    task.consumers++;
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener("abort", abort);
            task.consumers--;
            fn(value);
        };
        const abort = () => finish(reject, new DOMException("Cancelled", "AbortError"));
        if (signal?.aborted) {
            abort();
            return;
        }
        signal?.addEventListener("abort", abort, {
            once: true
        });
        task.promise.then(value => finish(resolve, value), error => finish(reject, error));
    });
}

export function loadPoster(url, signal) {
    if (signal?.aborted) return Promise.reject(new DOMException("Cancelled", "AbortError"));
    if (ready.has(url)) {
        const entry = ready.get(url);
        ready.delete(url);
        if (Date.now() < entry.expiresAt) {
            ready.set(url, entry);
            return Promise.resolve(entry.image);
        }
    }
    if (failures.has(url) && Date.now() - failures.get(url) < FAIL_TTL) return Promise.reject(new Error("Poster cooldown"));
    let task = pending.get(url);
    if (!task) {
        task = {
            url: url,
            consumers: 0
        };
        task.promise = new Promise((resolve, reject) => {
            task.resolve = resolve;
            task.reject = reject;
        });
        task.promise.catch(() => {});
        pending.set(url, task);
        probes.push(task);
    }
    const result = subscribe(task, signal);
    pump();
    return result;
}

export async function initPosterCache() {
    if (!("serviceWorker" in navigator)) return cacheMode;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (navigator.serviceWorker.controller) cacheMode = "device-24h";
    });
    const attempt = async () => {
        try {
            await navigator.serviceWorker.register("./poster-worker.js", {
                scope: "./",
                updateViaCache: "none"
            });
            await navigator.serviceWorker.ready;
            if (!navigator.serviceWorker.controller) await new Promise(resolve => navigator.serviceWorker.addEventListener("controllerchange", resolve, {
                once: true
            }));
            if (navigator.serviceWorker.controller) cacheMode = "device-24h";
        } catch {}
    };
    await Promise.race([ attempt(), new Promise(resolve => setTimeout(resolve, 2500)) ]);
    return cacheMode;
}

function message(type) {
    return new Promise(resolve => {
        const controller = navigator.serviceWorker?.controller;
        if (!controller) {
            resolve({
                cached: 0,
                ttlHours: 24,
                mode: cacheMode
            });
            return;
        }
        const channel = new MessageChannel, timer = setTimeout(() => resolve({
            mode: cacheMode
        }), 1500);
        channel.port1.onmessage = e => {
            clearTimeout(timer);
            resolve({
                ...e.data,
                mode: cacheMode
            });
        };
        controller.postMessage({
            type: type
        }, [ channel.port2 ]);
    });
}

export const cacheStats = () => message("poster-cache-stats");

export async function clearPosterCache() {
    ready.clear();
    failures.clear();
    try {
        localStorage.removeItem("space-poster-failures-v1");
    } catch {}
    return message("poster-cache-clear");
}

export const loaderStats = () => ({
    active: activeNetwork + activeCached + activeProbes,
    network: activeNetwork,
    cached: activeCached,
    probes: activeProbes,
    queued: probes.length + cachedQueue.length + networkQueue.length,
    loaded: loaded,
    memory: ready.size,
    mode: cacheMode
});

document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pump();
});