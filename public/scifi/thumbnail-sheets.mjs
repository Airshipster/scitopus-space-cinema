const entries = new Map, pending = new Map, ready = new Map, queue = [];

let active = 0, nextStart = 0, pumpTimer = 0, requests = 0, retries = 0;

const GAP = 100, MAX_ACTIVE = 4;

export function setThumbnailSheets(manifest) {
    if (manifest?.width !== 72 || manifest?.height !== 108 || manifest?.columns !== 16 || !Array.isArray(manifest.sheets)) throw Error("Invalid thumbnail sheet index");
    const blocked = new Set(manifest.blockedIds || []);
    entries.clear();
    for (const sheet of manifest.sheets) {
        if (!/^sheet-[0-9a-f]{20}\.webp$/.test(sheet.file) || sheet.smallFile && !/^sheet-[0-9a-f]{20}\.webp$/.test(sheet.smallFile) || !Array.isArray(sheet.ids) || sheet.ids.length > 256) throw Error("Invalid thumbnail sheet");
        sheet.ids.forEach((id, slot) => {
            if (!blocked.has(id)) entries.set(id, {
                file: sheet.file,
                smallFile: sheet.smallFile || null,
                col: slot % 16,
                row: Math.floor(slot / 16),
                provider: manifest.providers?.[id]
            });
        });
    }
    return entries.size;
}

export const thumbnailInfo = id => entries.get(id);

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchSheet(file, full, alreadySmall) {
    const url = new URL("./thumbs/" + file, document.baseURI);
    for (let attempt = 0; attempt < 6; attempt++) {
        try {
            const response = await fetch(url, {
                cache: "force-cache"
            });
            requests++;
            if (response.status === 429 || response.status === 503) {
                retries++;
                const seconds = Number(response.headers.get("Retry-After"));
                const delay = Math.min(15e3, Number.isFinite(seconds) && seconds > 0 ? seconds * 1e3 : 1e3 * 2 ** attempt);
                nextStart = Math.max(nextStart, Date.now() + delay);
                await wait(delay);
                continue;
            }
            if (!response.ok) {
                const error = Error("HTTP " + response.status);
                if (response.status === 404) error.noRetry = true;
                throw error;
            }
            const blob = await response.blob();
            return full || alreadySmall ? await createImageBitmap(blob) : await createImageBitmap(blob, {
                resizeWidth: 576,
                resizeHeight: 864,
                resizeQuality: "high"
            });
        } catch (error) {
            if (error.noRetry || attempt === 5) throw error;
            retries++;
            await wait(Math.min(8e3, 500 * 2 ** attempt));
        }
    }
    throw Error("Thumbnail temporarily unavailable");
}

function pump() {
    if (pumpTimer) return;
    while (active < MAX_ACTIVE && queue.length) {
        const delay = Math.max(0, nextStart - Date.now());
        if (delay) {
            pumpTimer = setTimeout(() => {
                pumpTimer = 0;
                pump();
            }, delay);
            return;
        }
        const item = queue.shift();
        active++;
        nextStart = Date.now() + GAP;
        fetchSheet(item.file, item.full, item.alreadySmall).then(image => {
            ready.set(item.key, image);
            if (item.full) {
                const full = [ ...ready.keys() ].filter(k => k.endsWith(":full"));
                while (full.length > 8) {
                    const key = full.shift(), old = ready.get(key);
                    ready.delete(key);
                    old?.close();
                }
            }
            item.resolve(image);
        }, item.reject).finally(() => {
            active--;
            pending.delete(item.key);
            pump();
        });
    }
}

function sheet(file, priority, alreadySmall = false) {
    const key = file + (priority ? ":full" : ":small");
    if (ready.has(key)) {
        const image = ready.get(key);
        ready.delete(key);
        ready.set(key, image);
        return Promise.resolve(image);
    }
    let item = pending.get(key);
    if (!item) {
        let resolve, reject;
        const promise = new Promise((a, b) => {
            resolve = a;
            reject = b;
        });
        item = {
            file: file,
            key: key,
            full: priority,
            alreadySmall: alreadySmall,
            promise: promise,
            resolve: resolve,
            reject: reject
        };
        pending.set(key, item);
        priority ? queue.unshift(item) : queue.push(item);
        pump();
    } else if (priority) {
        const i = queue.indexOf(item);
        if (i > 0) {
            queue.splice(i, 1);
            queue.unshift(item);
        }
    }
    return item.promise;
}

export async function loadThumbnail(id, {priority: priority = false} = {}) {
    const item = entries.get(id);
    if (!item) throw Error("No thumbnail");
    let image;
    try {
        image = await sheet(!priority && item.smallFile ? item.smallFile : item.file, priority, !priority && !!item.smallFile);
    } catch (error) {
        if (priority || !item.smallFile) throw error;
        image = await sheet(item.file, false, false);
    }
    const sw = priority ? 72 : 36, sh = priority ? 108 : 54;
    return {
        sheet: image,
        sx: item.col * sw,
        sy: item.row * sh,
        sw: sw,
        sh: sh,
        width: 72,
        height: 108
    };
}

export function drawThumbnail(context, tile, x, y, w, h) {
    if (tile.sheet) context.drawImage(tile.sheet, tile.sx, tile.sy, tile.sw, tile.sh, x, y, w, h); else context.drawImage(tile, x, y, w, h);
}

export const sheetStats = () => ({
    sheets: ready.size,
    requests: requests,
    retries: retries,
    active: active,
    queued: queue.length
});