import { catalogueWindow } from "./catalog-window.mjs";

import { createTimeline, workWord, filmCountWord, russianCount } from "./timeline-model.mjs";

import { prepareGraphMotion, dragGraphNode, stepGraphMotion } from "./graph-motion.mjs";

import { loadPoster, initPosterCache, cacheStats, clearPosterCache, loaderStats } from "./poster-loader.mjs";

import { setThumbnailSheets, thumbnailInfo, loadThumbnail, drawThumbnail, sheetStats } from "./thumbnail-sheets.mjs";

import { createOverviewRenderer } from "./overview-gl.mjs";

import { createDenseRenderer } from "./dense-gl.mjs";

import { createFastOverview } from "./fast-overview.mjs";

import { TYPES, SHORT_TYPES, WEAK_TYPE, RATING_PLATFORMS, releaseLabel, defaultTypes, displayCategory, norm, filterFilms, filterFilmYearPartitions, storyOrderCoverage, matchesSubject, filmDataSource, shortType, filmLinks, posterUrls, posterSourceLabel, chooseProvider, safeYears, SORTS, sortFilms } from "./catalog-core.mjs";

import { VIEWS, VIEW_KEYS, basis, makeLayout, tubeFrame, tubeInterior, tubeAxisFrame, setTubeShape, getTubePartition, TUBE_POSTERS_AROUND, makeGraph, yearColumns, sampleScene, sampleSceneWithPriority } from "./scene-layout.mjs";

const $ = id => document.getElementById(id), reduced = matchMedia("(prefers-reduced-motion: reduce)");

const colors = Object.fromEntries(TYPES.map(t => [ t.key, t.color ]));

const DEFAULT_RATING_PLATFORMS = [ "imdb", "kinopoisk" ];

const DEFAULT_SUBJECT = "all";

const isTubeView = view => view === "spiral" || view === "cylinder";

const coverGroup = view => isTubeView(view) ? "tube" : "other";

const coverPreferences = {
    tube: true,
    other: false
};

const sameRatingDefaults = selected => selected.size === DEFAULT_RATING_PLATFORMS.length && DEFAULT_RATING_PLATFORMS.every(x => selected.has(x));

const state = {
    films: [],
    universes: [],
    meta: null,
    types: defaultTypes(),
    from: 1902,
    to: 2026,
    cursor: 2026,
    query: "",
    onlyCovers: false,
    onlyRatings: false,
    ratingPlatforms: new Set(DEFAULT_RATING_PLATFORMS),
    ratingMatch: "any",
    view: "wall",
    selected: null,
    preference: "auto",
    probe: "checking",
    rotate: !reduced.matches,
    flight: false,
    speed: 1,
    revealTime: null,
    returnView: "wall",
    filtered: [],
    sorted: [],
    preset: "recommended",
    medium: "",
    country: "",
    genre: "",
    subject: DEFAULT_SUBJECT,
    universe: "",
    order: "release",
    continuity: "",
    sort: "year-asc",
    graph3d: true,
    graphLabels: true,
    surface: true,
    orbit: true,
    threads: true,
    tubeShape: "funnel",
    phase: 0,
    rendered: 0,
    sceneSampled: false,
    sceneSampleCount: 0,
    sceneTotal: 0
};

const camera = {
    yaw: -.36,
    pitch: -.42,
    distance: 1180,
    panX: 0,
    panY: 0
};

const canvas = $("universe"), ctx = canvas.getContext("2d", {
    alpha: true,
    desynchronized: true
});

const number = n => Number(n).toLocaleString("ru-RU"), escape = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[c]));

let width = 1, height = 1, dpr = 1, frameId = 0, lastTime = 0, dirty = true, layout = [], graph = {
    nodes: [],
    edges: [],
    groups: []
}, projected = [], hubHits = [], growthHits = [], hovered = null, hoverPoint = null, refreshTimer, inFrame = false, flightClock = null, yearHover = null, wallBins = [], wallBaseFilms = [], wallRect = null, graphVisible = 0, timelineModel = createTimeline([]), allSorted = [], growthPoints = [], growthHover = null, posterBorders = null, labelCache = new Map, graphAwake = false, sceneClip = {
    left: 20,
    right: 1200,
    top: 210,
    bottom: 700
}, lastCatalogTick = 0, epochCells = {
    cells: [],
    types: [],
    decades: [],
    hits: []
}, epochHover = null, wallRaster = null, prefetchIds = new Set, loadingTiles = new Map, guideModels = new Map;

let projection = {
    cy: 1,
    sy: 0,
    cp: 1,
    sp: 0,
    focal: 1
}, frameDurations = [], lastFrameCost = 0;

let baseCatalog = null, expandedCatalog = null, expandedPromise = null, catalogLoadSequence = 0;

let catalogETag = null, catalogSignature = null, renderedCatalogRevision = null, wallScenePeak = 1, wallOverviewPeak = 1, catalogRange = null, catalogWindowRaf = 0, undatedFiltered = [], wallWindowKey = "";

const yearText = f => f.year == null ? "Год уточняется" : String(f.year);

function canShowUndated() {
    return state.view === "catalog" && state.from === state.meta?.yearMin && state.to === state.meta?.yearMax && state.cursor >= state.to && state.revealTime == null && !state.flight;
}

function catalogKey() {
    return JSON.stringify([ state.meta?.revision, state.from, state.to, state.cursor, state.revealTime, state.query, [ ...state.types ].sort(), state.onlyCovers, state.onlyRatings, [ ...state.ratingPlatforms ].sort(), state.ratingMatch, state.preset, state.medium, state.country, state.genre, state.subject, state.universe, state.order, state.continuity, state.sort ]);
}

function updateFilterReset() {
    const active = !!state.meta && (state.from !== state.meta.yearMin || state.to !== state.meta.yearMax || state.cursor < state.to || state.revealTime != null || !isDefaultTypes(state.types) || state.preset !== "recommended" || state.query || state.onlyCovers !== isTubeView(state.view) || state.onlyRatings || state.medium || state.country || state.genre || state.continuity || state.subject !== DEFAULT_SUBJECT);
    $("clear-active-filters").hidden = !active;
}

const isDefaultTypes = types => {
    const defaults = defaultTypes();
    return types.size === defaults.size && [ ...defaults ].every(t => types.has(t));
};

const pins = new Map, imageCache = new Map;

let imageQueue = [], activeImages = 0, loadedImages = 0, failedImages = 0, wallQueueRanks = new Map, projectedImageIds = null, lastImageQueueSort = -Infinity;

const MAX_SCENE_IMAGES = 256;

const catalogImageObserver = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) {
        catalogImageObserver.unobserve(e.target);
        e.target._beginPoster?.();
    }
}, {
    root: $("catalog-section"),
    rootMargin: "600px 0px"
});

const batchObserver = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting)) appendCatalogBatch();
}, {
    root: $("catalog-section"),
    rootMargin: "500px"
});

batchObserver.observe($("catalog-sentinel"));

const currentProvider = () => chooseProvider(state.preference, state.probe), posterProvider = () => state.preference === "auto" && state.probe === "checking" ? "kinopoisk" : currentProvider();

const selectedUniverse = () => state.universes.find(u => u.id === state.universe);

const membership = f => (f.memberships || []).find(m => m.universeId === state.universe);

const announce = s => $("live-region").textContent = s;

function requestRender() {
    dirty = true;
    if (!inFrame && !frameId) frameId = requestAnimationFrame(frame);
}

function stockPoster(image, url) {
    return /iphone360_/.test(url) && image.naturalWidth === 208 && image.naturalHeight === 304;
}

function confirmCandidatePoster(film, url) {
    if (film.scope === "science-fiction" && !film.posters?.kinopoisk && /^https:\/\/st\.kp\.yandex\.net\/images\/film_iphone\/iphone360_\d+\.jpg$/.test(url)) film.posters = {
        ...film.posters || {},
        kinopoisk: url
    };
}

function fallbackArt(film) {
    const c = document.createElement("canvas");
    c.width = 72;
    c.height = 108;
    const g = c.getContext("2d");
    g.fillStyle = "#151719";
    g.fillRect(0, 0, 72, 108);
    g.fillStyle = colors[film.category] || "#8babb7";
    g.fillRect(0, 0, 72, 2);
    g.fillStyle = "#819da9";
    g.font = "8px Consolas,monospace";
    g.fillText(film.year, 7, 17);
    g.strokeStyle = "#a2a7a944";
    g.beginPath();
    g.ellipse(36, 43, 24, 9, -.5, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "#bacbd2";
    g.font = "9px Segoe UI,Arial";
    let line = "", y = 72;
    for (const word of film.title.split(" ")) {
        if (g.measureText(line + word).width > 59 && line) {
            g.fillText(line, 7, y);
            line = word + " ";
            y += 11;
            if (y > 101) break;
        } else line += word + " ";
    }
    if (y <= 101) g.fillText(line, 7, y);
    return c;
}

const thumbnailIds = new Set, thumbnailProviders = new Map;

const categoryOf = film => displayCategory(film, thumbnailIds);

let thumbnailRetryTimer = 0, thumbnailManifestReady = false, thumbnailSheetTotal = 0;

function retryThumbnailManifest() {
    if (thumbnailRetryTimer) return;
    thumbnailRetryTimer = setTimeout(() => {
        thumbnailRetryTimer = 0;
        if (!document.hidden) loadThumbnailManifest(); else retryThumbnailManifest();
    }, 5e3);
}

async function loadThumbnailManifest() {
    try {
        const response = await fetch("./data/thumb-sheets-v20.json", {
            cache: "no-cache"
        });
        if (!response.ok) {
            retryThumbnailManifest();
            return;
        }
        const manifest = await response.json(), added = [], removed = [], blocked = new Set(manifest.blockedIds || []);
        setThumbnailSheets(manifest);
        thumbnailManifestReady = true;
        thumbnailSheetTotal = manifest.sheets.length;
        for (const sheet of manifest.sheets) for (const id of sheet.ids) {
            if (blocked.has(id)) continue;
            if (!thumbnailIds.has(id)) added.push(id);
            thumbnailIds.add(id);
            thumbnailProviders.set(id, manifest.providers?.[id]);
        }
        for (const id of blocked) {
            if (thumbnailIds.delete(id)) removed.push(id);
            thumbnailProviders.delete(id);
            const entry = imageCache.get(id);
            if (entry) {
                entry.status = "missing";
                entry.urls = [];
                entry.tile = fallbackArt(entry.film);
            }
        }
        if (state.meta && (added.length || removed.length)) applyFilters({
            write: false
        });
        if (!state.meta || !added.length) return;
        if (state.selected && added.includes(state.selected)) {
            const img = $("detail-content").querySelector("img"), film = state.films.find(f => f.id === state.selected);
            if (img?._posterWaitingForThumbnail && film) {
                img._posterCancel?.();
                loadDomPoster(img, film, 440, $("detail-content").querySelector(".poster-source"));
            }
        }
        const catalogTiles = state.view === "catalog" ? new Map([ ...$("catalog-grid").querySelectorAll(".film-tile") ].map(tile => [ tile.dataset.film, tile ])) : null, filmsById = catalogTiles ? new Map(state.films.map(f => [ f.id, f ])) : null;
        for (const id of added) {
            const entry = imageCache.get(id);
            if (entry?.status === "missing") {
                entry.urls = smallPosterUrls(entry.film);
                entry.attempt = 0;
                entry.status = "queued";
                imageQueue.push(entry);
            }
            if (catalogTiles) {
                const tile = catalogTiles.get(id), img = tile?.querySelector("img"), film = filmsById.get(id);
                if (img && film && !img.classList.contains("ready")) {
                    img._posterCancel?.();
                    loadDomPoster(img, film, 240, tile.querySelector(".poster-credit"));
                }
            }
        }
        requestRender();
    } catch {
        retryThumbnailManifest();
    }
}

function smallPosterUrls(film) {
    const info = thumbnailInfo(film.id);
    return info ? [ new URL("./thumbs/" + info.file, document.baseURI).href ] : [];
}

function posterEntry(film, area = 0) {
    let e = imageCache.get(film.id);
    const tentative = false;
    if (!e) {
        const urls = smallPosterUrls(film), defer = tentative && !urls.length, key = (urls.length ? "loading:" : "missing:") + film.category;
        let tile = loadingTiles.get(key);
        if (!tile) {
            tile = fallbackArt({
                title: "",
                year: "",
                category: film.category
            });
            loadingTiles.set(key, tile);
        }
        e = {
            film: film,
            tile: tile,
            urls: urls,
            attempt: 0,
            status: defer ? "deferred" : urls.length ? "queued" : "missing",
            tentative: tentative,
            detailedFallback: false
        };
        imageCache.set(film.id, e);
        if (e.status === "queued") imageQueue.push(e);
    } else if (e.status === "deferred") {
        e.urls = smallPosterUrls(film);
        if (e.urls.length) {
            e.attempt = 0;
            e.status = "queued";
            imageQueue.push(e);
        }
    } else if (e.status === "idle") {
        e.status = "queued";
        imageQueue.push(e);
    }
    if (e.status === "missing" && !e.detailedFallback && area > 240) {
        e.tile = fallbackArt(e.film);
        e.detailedFallback = true;
    }
    return e;
}

function pumpImages() {
    if (state.view === "catalog" || document.hidden || activeImages >= MAX_SCENE_IMAGES || !imageQueue.length || !projectedImageIds) return;
    while (activeImages < MAX_SCENE_IMAGES && imageQueue.length) {
        const entry = imageQueue.shift();
        if (entry.status !== "queued") continue;
        if (!projectedImageIds.has(entry.film.id) && !prefetchIds.has(entry.film.id)) {
            entry.status = "idle";
            continue;
        }
        if (!thumbnailInfo(entry.film.id)) {
            entry.status = "missing";
            continue;
        }
        entry.status = "loading";
        activeImages++;
        loadThumbnail(entry.film.id).then(tile => {
            if (!thumbnailInfo(entry.film.id)) {
                entry.status = "missing";
                entry.tile = fallbackArt(entry.film);
                return;
            }
            entry.tile = tile;
            entry.status = "ready";
            entry.loadedUrl = entry.urls[0];
            entry.errors = 0;
            loadedImages++;
        }).catch(() => {
            entry.status = "error";
            entry.tile = fallbackArt(entry.film);
            entry.errors = (entry.errors || 0) + 1;
            failedImages++;
            if (entry.errors <= 3) setTimeout(() => {
                if (entry.status === "error") {
                    entry.status = "idle";
                    requestRender();
                }
            }, Math.min(3e4, 3e3 * 2 ** (entry.errors - 1)));
        }).finally(() => {
            activeImages--;
            requestRender();
            pumpImages();
        });
    }
}

function loadDomPoster(img, film, size = 240, status) {
    const urls = size > 300 ? posterUrls(film, posterProvider(), 440) : smallPosterUrls(film), aborter = new AbortController;
    let cancelled = false, isThumb = false;
    img.hidden = true;
    img.classList.remove("ready");
    img.referrerPolicy = "no-referrer";
    const source = () => film.posterAttribution?.source || ({
        imdb: "IMDb",
        kinopoisk: "Кинопоиск",
        commons: "Викисклад",
        wikipedia: "Википедия",
        tvmaze: "TVmaze",
        cinemeta: "Cinemeta",
        metahub: "MetaHub",
        tmdb: "TMDB",
        entracte: "ENTR’ACTE",
        archive: "Hugging Face"
    }[thumbnailProviders.get(film.id)] || "Постер");
    const show = () => {
        if (cancelled) return;
        img._posterWaitingForThumbnail = false;
        img.hidden = false;
        img.classList.add("ready");
        img.dataset.posterLoaded = "1";
        img.previousElementSibling?.setAttribute("hidden", "");
        if (status) {
            status.hidden = false;
            status.textContent = isThumb ? (size > 300 ? "Миниатюра · " : "") + source() : posterSourceLabel(film, img.src);
        }
    };
    const begin = async () => {
        if (size > 300) for (const url of urls) {
            try {
                const loaded = await loadPoster(url, aborter.signal);
                if (cancelled) return;
                confirmCandidatePoster(film, url);
                img.loading = "eager";
                img.src = loaded.currentSrc || loaded.src;
                img.onload = show;
                try {
                    await img.decode();
                    show();
                } catch {}
                return;
            } catch {}
        }
        if (thumbnailInfo(film.id)) {
            try {
                const tile = await loadThumbnail(film.id, {
                    priority: true
                });
                if (cancelled) return;
                const c = document.createElement("canvas");
                c.width = 72;
                c.height = 108;
                drawThumbnail(c.getContext("2d"), tile, 0, 0, 72, 108);
                isThumb = true;
                img.loading = "eager";
                img.onload = show;
                img.src = c.toDataURL("image/png");
                try {
                    await img.decode();
                    show();
                } catch {}
                return;
            } catch {}
        }
        if (cancelled) return;
        img._posterWaitingForThumbnail = !thumbnailManifestReady;
        img.hidden = true;
        img.previousElementSibling?.removeAttribute("hidden");
        const text = img.previousElementSibling?.querySelector(".fallback-label");
        if (text) text.textContent = urls.length ? "Постер временно недоступен" : "Постер пока недоступен";
        if (status) status.hidden = true;
    };
    img._posterCancel = () => {
        cancelled = true;
        aborter.abort();
        img.onload = img.onerror = null;
        img._beginPoster = null;
        if (img._observeTarget) {
            catalogImageObserver.unobserve(img._observeTarget);
            img._observeTarget._beginPoster = null;
        }
    };
    if (urls.length || thumbnailInfo(film.id)) {
        img._beginPoster = () => {
            img._beginPoster = null;
            begin();
        };
        if (img.closest(".film-tile")) {
            const target = img.closest(".tile-art");
            img._observeTarget = target;
            target._beginPoster = () => img._beginPoster?.();
            catalogImageObserver.observe(target);
        } else img._beginPoster();
    } else {
        img._posterWaitingForThumbnail = !thumbnailManifestReady;
        if (status) status.hidden = true;
    }
}

function posterAttribution(f) {
    const a = f.posterAttribution;
    if (!a?.page) return "";
    const link = '<a href="' + escape(a.page) + '" target="_blank" rel="noopener noreferrer">' + escape(a.source) + "</a>";
    const license = a.license ? a.licenseUrl ? '<a href="' + escape(a.licenseUrl) + '" target="_blank" rel="noopener noreferrer">' + escape(a.license) + "</a>" : escape(a.license) : "";
    const edition = a.editionSource ? '<a href="' + escape(a.editionSource) + '" target="_blank" rel="noopener noreferrer">Состав издания</a>' : "";
    const dataLicense = a.dataLicense && a.dataLicenseUrl ? 'данные: <a href="' + escape(a.dataLicenseUrl) + '" target="_blank" rel="noopener noreferrer">' + escape(a.dataLicense) + "</a>" : "";
    return '<p class="poster-attribution">Миниатюра: ' + [ link, a.artist ? escape(a.artist) : "", license, a.changes ? escape(a.changes) : "", edition, dataLicense ].filter(Boolean).join(" · ") + "</p>";
}

function fallbackMarkup(f) {
    return '<div class="tile-fallback"><small>' + escape(yearText(f)) + " / SCITOPUS</small><b>" + escape(f.title) + '</b><span class="fallback-label">' + (smallPosterUrls(f).length ? "Загружаем постер…" : "Постер пока недоступен") + "</span></div>";
}

function ratingsMarkup(f, detail = false) {
    const platforms = [ [ "imdb", "IMDb" ], [ "kinopoisk", "КП" ] ];
    const rows = platforms.map(([key, label]) => {
        const v = f.ratings?.[key]?.value;
        return '<div class="rating-row ' + (key === "kinopoisk" ? "kp" : key === "tvmaze" ? "tvmaze" : "") + '" aria-label="' + label + ": " + (v != null ? v.toFixed(1) + " из 10" : "нет оценки") + '"><span>' + label + "</span>" + (v != null ? '<span class="rating-stars" aria-hidden="true">★★★★★<i style="width:' + v * 10 + '%">★★★★★</i></span><b>' + v.toFixed(1) + "</b>" : "<b>—</b>") + "</div>";
    }).join("");
    return '<div class="' + (detail ? "detail-ratings" : "ratings-overlay") + '">' + rows + "</div>";
}

function syncCatalogSort() {
    const select = $("catalog-sort"), active = state.universe && state.order !== "custom";
    let option = select.querySelector("[data-collection-order]");
    if (active) {
        if (!option) {
            option = new Option("", "collection-order");
            option.disabled = true;
            option.dataset.collectionOrder = "1";
            select.prepend(option);
        }
        option.textContent = state.order === "story" ? "Коллекция: по событиям" : "Коллекция: по выходу";
        select.value = "collection-order";
    } else {
        option?.remove();
        select.value = state.sort;
    }
}

function buildFilters() {
    const availableCategories = new Set(state.films.filter(f => f.scope !== "excluded").map(f => f.category));
    for (const category of Object.keys(state.meta.categories)) if (availableCategories.has(category) && !TYPES.some(t => t.key === category)) {
        TYPES.push({
            key: category,
            label: category,
            color: "#8ca7b3"
        });
        colors[category] = "#8ca7b3";
        state.types.add(category);
    }
    $("type-filters").innerHTML = TYPES.map(t => '<label class="type-row" style="--type-color:' + t.color + '"><input type="checkbox" value="' + escape(t.key) + '" ' + (state.types.has(t.key) ? "checked" : "") + '><span class="type-name">' + t.label + "</span><small>" + number(state.meta.categories[t.key] || 0) + "</small></label>").join("");
    $("type-filters").querySelectorAll("input").forEach(input => input.addEventListener("change", () => {
        input.checked ? state.types.add(input.value) : state.types.delete(input.value);
        applyFilters();
    }));
    $("catalog-sort").replaceChildren(...SORTS.map(([v, l]) => new Option(l, v)));
    $("catalog-sort").value = state.sort;
    $("universe-filter").replaceChildren(new Option("Вся космическая коллекция", ""), ...state.universes.map(u => new Option(u.label + " · " + u.workIds.length, u.id)));
    $("universe-filter").value = state.universe;
}

function baseFiltered({allYears: allYears = false} = {}) {
    let films = filterFilms(state.films, {
        ...state,
        cursor: Infinity,
        coverIds: thumbnailIds
    });
    if (state.continuity && state.universe) films = films.filter(f => membership(f)?.continuity === state.continuity);
    return allYears ? films : films.filter(filmVisible);
}

function setLayout() {
    projectedImageIds = null;
    lastImageQueueSort = -Infinity;
    wallWindowKey = "";
    wallQueueRanks = new Map;
    for (const entry of imageQueue) if (entry.status === "queued") entry.status = "idle";
    imageQueue = [];
    const partitions = filterFilmYearPartitions(state.films, {
        ...state,
        coverIds: thumbnailIds
    }), all = partitions.dated;
    undatedFiltered = partitions.undated;
    wallBaseFilms = all;
    wallBins = yearColumns(all, {
        from: state.from,
        to: state.to
    });
    timelineModel = createTimeline(all);
    const chronological = timelineModel.events.map(e => e.film);
    epochCells = state.view === "epochs" ? buildEpochCells(all) : {
        cells: [],
        types: [],
        decades: [],
        hits: []
    };
    allSorted = !state.universe && state.sort === "year-asc" ? chronological.concat(sortFilms(undatedFiltered)) : sortFilms([ ...all, ...undatedFiltered ], state.sort, state.universe, state.order);
    state.sceneTotal = all.length;
    state.sceneSampled = false;
    state.sceneSampleCount = all.length;
    wallScenePeak = 1;
    wallOverviewPeak = 1;
    if (state.view === "catalog" || state.view === "epochs") {
        layout = [];
        return;
    }
    if (state.view === "graph") {
        graph = prepareGraphMotion(makeGraph(all, state.universes, {
            threeD: state.graph3d,
            pins: pins,
            yearFrom: state.from,
            yearTo: state.to,
            contextFilms: state.films
        }));
        layout = [];
    } else {
        const sorted = chronological, sample = [ "spiral", "cylinder" ].includes(state.view) ? sorted : sampleScene(sorted, state.view === "wall" ? 2400 : 2400);
        state.sceneSampled = sample.length < sorted.length;
        state.sceneSampleCount = sample.length;
        if (state.view === "wall") {
            wallScenePeak = Math.max(1, ...yearColumns(sample, {
                from: state.from,
                to: state.to
            }).map(b => b.count));
            wallOverviewPeak = wallScenePeak;
            const byYear = new Map;
            for (const film of sample) {
                const rank = byYear.get(film.year) || 0;
                wallQueueRanks.set(film.id, {
                    rank: rank,
                    year: film.year
                });
                byYear.set(film.year, rank + 1);
            }
        }
        layout = makeLayout(sample, state.view, {
            from: state.from,
            to: state.to,
            phase: state.phase
        });
    }
}

function updateSceneDescription() {
    const legend = $("double-legend"), partition = getTubePartition(), show = state.view === "spiral" && state.tubeShape === "double" && !!partition;
    legend.hidden = !show;
    if (show) {
        $("double-movies").textContent = "Фильмы: " + number(partition.primary[0]) + " · другие: " + number(partition.other[0]);
        $("double-series").textContent = "Сериалы: " + number(partition.primary[1]) + " · другие: " + number(partition.other[1]);
    }
    if (state.view === "catalog") return;
    if (state.view === "wall" && width < 600) {
        $("scene-subtitle").textContent = "Столбец — год. Линия — накопление; её шкала зависит от видимых лет." + (state.subject === "all" ? " Данные неполные." : "");
        return;
    }
    const description = state.view === "spiral" ? state.tubeShape === "double" ? "Годы идут снизу вверх на каждой нити; высоты нитей показывают порядок, а не единую шкалу лет" : "Воронка расширяется от ранних лет к новым" : VIEWS[state.view]?.description || "";
    const shown = state.sceneSampled ? layout.filter(n => filmVisible(n.film)).length : state.filtered.length;
    $("scene-subtitle").textContent = description + (state.sceneSampled ? " · обзор: " + number(shown) + " из " + number(state.filtered.length) + (state.view === "wall" ? "; приблизьте нужные годы или сузьте фильтры для всех постеров" : "; сузьте фильтры, чтобы увидеть все постеры") : "") + ([ "spiral", "cylinder" ].includes(state.view) && layout.length > 12e3 ? " · в общем обзоре работы показаны точками; приблизьте, чтобы рассмотреть карточки" : "") + (state.subject === "all" ? state.meta?.coverageGap && state.from <= state.meta.coverageGap.to && state.to >= state.meta.coverageGap.from ? " · " + state.meta.coverageGap.from + "–" + state.meta.coverageGap.to + ": данные неполные" : " · данные по годам неполные" : "") + (undatedFiltered.length ? " · " + number(undatedFiltered.length) + " без уточнённого года доступны в каталоге без ограничения по годам" : "");
}

function applyFilters({write: write = true, announceResult: announceResult = false, temporalOnly: temporalOnly = false, skipCatalogRender: skipCatalogRender = false, skipCameraReset: skipCameraReset = false} = {}) {
    if (!temporalOnly) {
        setLayout();
        if ([ "spiral", "cylinder" ].includes(state.view)) {
            updateTopSpace();
            if (!skipCameraReset && width > 1 && height > 1) resetCamera();
        }
    }
    state.filtered = [ ...timelineModel.visibleAt(state.revealTime ?? state.cursor + 1), ...canShowUndated() ? undatedFiltered : [] ];
    state.sorted = !state.universe && state.sort === "year-asc" ? state.filtered : allSorted.filter(filmVisible);
    $("result-count").textContent = number(state.filtered.length);
    $("result-suffix").textContent = state.cursor < state.to || state.revealTime != null ? "· " + Math.floor(state.revealTime ?? state.cursor) : "";
    $("empty-state").hidden = state.filtered.length > 0 || state.flight;
    if (!temporalOnly) {
        updateSubjectUI();
        $("year-from").value = state.from;
        $("year-to").value = state.to;
        for (const b of document.querySelectorAll("[data-preset]")) {
            const active = b.dataset.preset === state.preset && (state.preset === "all" ? state.types.size === TYPES.length : state.preset === "recommended" ? isDefaultTypes(state.types) : true);
            b.classList.toggle("active", active);
            b.setAttribute("aria-pressed", active);
        }
        for (const input of $("type-filters").querySelectorAll("input")) input.checked = state.types.has(input.value);
        syncCatalogSort();
    } else if (!state.flight || performance.now() - lastAvailabilityUpdate > 800) updateSubjectUI();
    $("time-cursor").min = state.from;
    $("time-cursor").max = state.to;
    $("time-cursor").value = Math.floor(state.revealTime ?? state.cursor);
    renderYearTicks();
    updateTimeBanner();
    updateFilterReset();
    updateSceneDescription();
    if (state.view === "catalog" && !skipCatalogRender) renderCatalog({
        preserve: temporalOnly
    });
    if (state.selected && !temporalOnly) renderDetail();
    drawHistogram();
    requestRender();
    if (write) saveHash();
    if (announceResult) announce("Найдено " + number(state.filtered.length) + " " + filmCountWord(state.filtered.length) + ".");
}

function resetFilters({keepUniverse: keepUniverse = false, keepSubject: keepSubject = false, keepTypes: keepTypes = false, keepAvailability: keepAvailability = false} = {}) {
    catalogLoadSequence++;
    stopFlight(true);
    Object.assign(state, {
        types: keepTypes ? new Set(state.types) : defaultTypes(),
        from: state.meta.yearMin,
        to: state.meta.yearMax,
        cursor: state.meta.yearMax,
        query: "",
        onlyCovers: keepAvailability ? state.onlyCovers : isTubeView(state.view),
        onlyRatings: keepAvailability ? state.onlyRatings : false,
        ratingPlatforms: keepAvailability ? new Set(state.ratingPlatforms) : new Set(DEFAULT_RATING_PLATFORMS),
        ratingMatch: keepAvailability ? state.ratingMatch : "any",
        preset: keepTypes ? state.preset : "recommended",
        medium: "",
        country: "",
        genre: "",
        continuity: "",
        ...!keepSubject ? {
            subject: DEFAULT_SUBJECT
        } : {},
        ...!keepUniverse ? {
            universe: "",
            order: "release"
        } : {}
    });
    for (const id of [ "search", "medium-filter", "country-filter", "genre-filter" ]) $(id).value = "";
    $("universe-filter").value = state.universe;
    $("subject-filter").value = state.subject;
    $("only-covers").checked = state.onlyCovers;
    if (!keepAvailability) {
        coverPreferences.tube = true;
        coverPreferences.other = false;
    }
    coverPreferences[coverGroup(state.view)] = state.onlyCovers;
    renderRatingControls();
    renderUniversePanel();
    applyFilters();
    if (state.view === "epochs" || state.view === "wall") resetCamera();
}

async function resetDefaultFilters(options = {}) {
    if (!state.meta) return;
    if (!options.keepSubject && (!expandedCatalog || state.meta.revision !== expandedCatalog.catalog.meta.revision)) {
        const token = ++catalogLoadSequence;
        loadingSubject(true);
        try {
            const d = await expandedFor(baseCatalog);
            if (token !== catalogLoadSequence) return;
            useCatalog(d);
            buildFilters();
            renderMeta();
        } catch (err) {
            console.error(err);
            $("subject-note").hidden = false;
            $("subject-note").textContent = "Дополнительные работы не загрузились. Попробуйте ещё раз.";
            announce("Дополнительные работы не загрузились");
            return;
        } finally {
            loadingSubject(false);
        }
    }
    resetFilters(options);
}

function setUniverse(id, {view: view} = {}) {
    const valid = state.universes.some(u => u.id === id);
    if (valid && !state.universe) state.returnView = state.view;
    state.universe = valid ? id : "";
    state.order = "release";
    state.continuity = "";
    pins.clear();
    if (valid) state.graph3d = true;
    resetFilters({
        keepUniverse: true,
        keepSubject: true
    });
    setView(valid ? view === "graph" ? "graph" : "catalog" : state.returnView === "graph" ? "graph" : "catalog");
    announce(valid ? "Открыта коллекция " + selectedUniverse().label : "Все киновселенные");
}

function updateTopSpace() {
    const obs = document.querySelector(".observatory"), panel = $("universe-panel"), banner = $("time-banner"), tools = document.querySelector(".scene-toolbar");
    const a = tools.offsetTop + tools.offsetHeight + 16, b = panel.hidden ? 0 : panel.offsetHeight + 10, c = banner.hidden ? 0 : banner.offsetHeight + 10;
    obs.style.setProperty("--tools", a + "px");
    obs.style.setProperty("--collection", b + "px");
    obs.style.setProperty("--timebar", c + "px");
    wallRect = null;
    const options = $("mode-options"), mobile = width <= 600, extra = mobile ? options.hidden ? 8 : options.offsetHeight + 16 : options.hidden ? 72 : options.offsetHeight + 95;
    sceneClip = mobile ? {
        left: 8,
        right: Math.max(100, width - 8),
        top: Math.min(height - 100, a + b + c + extra),
        bottom: height - 16
    } : {
        left: 24,
        right: Math.max(100, width - 66),
        top: Math.min(height - 100, a + b + c + extra),
        bottom: height - 50
    };
}

function renderUniversePanel() {
    const u = selectedUniverse(), panel = $("universe-panel");
    panel.hidden = !u;
    if (!u) {
        panel.replaceChildren();
        updateTopSpace();
        return;
    }
    const works = state.films.filter(f => f.scope !== "excluded" && f.universeIds?.includes(u.id)), continuities = [ ...new Set(works.map(f => membership(f)?.continuity).filter(Boolean)) ], continuityLabel = id => u.continuities?.[id]?.label || u.continuities?.find?.(x => x.id === id)?.label || id;
    const coverage = storyOrderCoverage(works, u.id, state.continuity);
    if (!coverage.ordered && state.order === "story") state.order = "release";
    const orderNote = !coverage.ordered ? "Порядок событий пока не составлен." : coverage.ordered < coverage.total ? "Порядок событий указан для " + number(coverage.ordered) + " из " + number(coverage.total) + " работ; положение остальных уточняется." : "";
    panel.innerHTML = '<div class="universe-panel-top"><div><h2>' + escape(u.label) + '</h2><span class="collection-count">' + number(works.length) + " " + filmCountWord(works.length) + ' в коллекции</span></div><button class="universe-close" id="universe-close">× Все киновселенные</button></div><div class="order-controls"><button data-order="release" ' + (state.order === "release" ? 'class="active"' : "") + '>По выходу</button><button data-order="story" ' + (state.order === "story" ? 'class="active" ' : "") + (!coverage.ordered ? 'disabled title="Порядок событий пока не составлен"' : "") + ">По событиям</button>" + (continuities.length > 1 ? '<label>Ветка<select id="continuity-filter"><option value="">Все ветки · отдельно</option>' + continuities.map(c => '<option value="' + escape(c) + '" ' + (state.continuity === c ? "selected" : "") + ">" + escape(continuityLabel(c)) + "</option>").join("") + "</select></label>" : "") + "</div>" + (orderNote ? '<p class="coverage-note">' + escape(orderNote) + "</p>" : "") + '<details class="chronology-info"><summary>О коллекции, полноте и порядке просмотра</summary><p>' + escape(state.order === "story" ? u.chronologyNote || "Общая хронология подтверждена частично." : u.description || "Порядок первых премьер.") + "</p><p>" + escape(u.coverageNote || "") + '</p><div class="collection-sources">' + (u.sources || []).slice(0, 6).map(x => '<a href="' + escape(x.url) + '" target="_blank" rel="noopener noreferrer">' + escape(x.title || new URL(x.url).hostname) + "</a>").join("") + "</div></details>";
    $("universe-close").onclick = () => setUniverse("");
    panel.querySelectorAll("[data-order]").forEach(b => b.onclick = () => {
        state.order = b.dataset.order;
        state.sort = "year-asc";
        renderUniversePanel();
        applyFilters();
        if (state.view !== "catalog") setView("catalog");
    });
    if ($("continuity-filter")) $("continuity-filter").onchange = e => {
        state.continuity = e.target.value;
        renderUniversePanel();
        applyFilters();
    };
    updateTopSpace();
}

function updateTimeBanner() {
    const active = state.cursor < state.to || state.flight || state.revealTime != null, changed = $("time-banner").hidden === active;
    $("time-banner").hidden = !active;
    $("flight-stop").hidden = !active;
    $("time-pause").hidden = !state.flight;
    const year = Math.floor(state.revealTime ?? state.cursor);
    $("time-banner-title").textContent = (state.flight ? "Появляются истории" : "Ограничение по времени") + " · " + year;
    $("time-banner-count").textContent = number(state.filtered.length) + " из " + number(wallBaseFilms.length);
    if (changed) updateTopSpace();
}

function saveHash() {
    if (!state.meta) return;
    const p = new URLSearchParams;
    if (state.view !== "wall") p.set("view", state.view);
    if (state.tubeShape !== "funnel") p.set("shape", state.tubeShape);
    if (state.subject !== DEFAULT_SUBJECT) p.set("subject", state.subject);
    if (state.query) p.set("q", state.query);
    if (state.universe) p.set("universe", state.universe);
    if (state.universe && state.order !== "release") p.set("order", state.order);
    if (state.continuity) p.set("continuity", state.continuity);
    if (state.sort !== "year-asc") p.set("sort", state.sort);
    if (!state.graph3d) p.set("dim", "2");
    if (state.from !== state.meta.yearMin) p.set("from", state.from);
    if (state.to !== state.meta.yearMax) p.set("to", state.to);
    if (state.cursor < state.to || state.revealTime != null) p.set("until", Math.floor(state.revealTime ?? state.cursor));
    if (state.revealTime != null) p.set("progress", Math.round(state.revealTime % 1 * 1e3) / 1e3);
    if (!isDefaultTypes(state.types)) p.set("types", [ ...state.types ].join("|"));
    if (state.onlyCovers !== isTubeView(state.view)) p.set("covers", state.onlyCovers ? "1" : "0");
    if (state.onlyRatings) p.set("rated", "1");
    if (!sameRatingDefaults(state.ratingPlatforms)) p.set("ratingBy", [ ...state.ratingPlatforms ].join("|"));
    if (state.ratingMatch === "all") p.set("ratingMatch", "all");
    if (state.preset !== "recommended") p.set("preset", state.preset);
    for (const k of [ "medium", "country", "genre" ]) if (state[k]) p.set(k, state[k]);
    if (state.selected) p.set("film", state.selected);
    if (state.preference !== "auto") p.set("provider", state.preference);
    history.replaceState(null, "", location.pathname + location.search + (p.size ? "#" + p : ""));
}

function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    state.tubeShape = [ "double", "dna" ].includes(p.get("shape")) ? "double" : "funnel";
    setTubeShape(state.tubeShape);
    $("spiral-shape").value = state.tubeShape;
    state.view = p.get("view") === "growth" ? "wall" : p.get("view") === "galaxy" ? "graph" : VIEW_KEYS.includes(p.get("view")) ? p.get("view") : "wall";
    state.subject = p.get("subject") === "space" ? "space" : DEFAULT_SUBJECT;
    state.query = p.get("q") || "";
    state.types = p.has("types") ? new Set((p.get("types") || "").split("|").filter(t => TYPES.some(x => x.key === t))) : defaultTypes();
    Object.assign(state, safeYears(p.get("from") || state.meta.yearMin, p.get("to") || state.meta.yearMax, state.meta.yearMin, state.meta.yearMax));
    state.cursor = Math.max(state.from, Math.min(state.to, Number(p.get("until")) || state.to));
    state.revealTime = p.has("progress") ? state.cursor + Math.max(0, Math.min(.999, Number(p.get("progress")) || 0)) : null;
    state.onlyCovers = p.has("covers") ? p.get("covers") === "1" : isTubeView(state.view);
    coverPreferences[coverGroup(state.view)] = state.onlyCovers;
    state.onlyRatings = p.get("rated") === "1";
    state.ratingPlatforms = p.has("ratingBy") ? new Set((p.get("ratingBy") || "").split("|").filter(x => RATING_PLATFORMS.includes(x))) : new Set(DEFAULT_RATING_PLATFORMS);
    if (!state.ratingPlatforms.size && p.has("ratingBy") && (p.get("ratingBy") || "").includes("tvmaze")) state.ratingPlatforms = new Set(DEFAULT_RATING_PLATFORMS);
    state.ratingMatch = p.get("ratingMatch") === "all" ? "all" : "any";
    state.universe = state.universes.some(u => u.id === p.get("universe")) ? p.get("universe") : "";
    state.order = [ "release", "story", "custom" ].includes(p.get("order")) ? p.get("order") : "release";
    state.continuity = p.get("continuity") || "";
    state.sort = SORTS.some(([k]) => k === p.get("sort")) ? p.get("sort") : "year-asc";
    state.graph3d = p.get("dim") !== "2";
    state.preset = [ "recommended", "all", "films", "series", "animation" ].includes(p.get("preset")) ? p.get("preset") : p.has("types") && state.types.size === TYPES.length ? "all" : "recommended";
    for (const k of [ "medium", "country", "genre" ]) state[k] = p.get(k) || "";
    state.preference = [ "auto", "kinopoisk", "imdb" ].includes(p.get("provider")) ? p.get("provider") : "auto";
    const id = state.meta.idAliases?.[p.get("film")] || p.get("film");
    state.selected = state.films.some(f => f.id === id) ? id : null;
    $("search").value = state.query;
    $("only-covers").checked = state.onlyCovers;
    renderRatingControls();
    $("provider").value = state.preference;
    $("catalog-sort").value = state.sort;
    $("universe-filter").value = state.universe;
    $("subject-filter").value = state.subject;
}

function suspendCatalogLoads() {
    for (const img of $("catalog-grid").querySelectorAll("img:not([data-poster-loaded])")) {
        img._posterCancel?.();
        img.dataset.resumePoster = "1";
    }
}

function resumeCatalogLoads() {
    const films = new Map(state.films.map(f => [ f.id, f ]));
    for (const img of $("catalog-grid").querySelectorAll("img[data-resume-poster]")) {
        delete img.dataset.resumePoster;
        const tile = img.closest(".film-tile"), film = films.get(tile?.dataset.film);
        if (film) loadDomPoster(img, film, 240, tile.querySelector(".poster-credit"));
    }
}

let activeAnimationView = null;

function setView(view) {
    if (state.view === "catalog" && view !== "catalog") suspendCatalogLoads();
    const previousCoverGroup = coverGroup(state.view);
    state.view = VIEW_KEYS.includes(view) ? view : "wall";
    if (state.universe && ![ "catalog", "graph" ].includes(state.view)) state.view = "catalog";
    const nextCoverGroup = coverGroup(state.view);
    if (previousCoverGroup !== nextCoverGroup) {
        coverPreferences[previousCoverGroup] = state.onlyCovers;
        state.onlyCovers = coverPreferences[nextCoverGroup];
        $("only-covers").checked = state.onlyCovers;
    }
    const isCatalog = state.view === "catalog", rotatable = [ "spiral", "cylinder" ].includes(state.view) || state.view === "graph" && state.graph3d;
    document.body.dataset.atlasView = state.view;
    $("space-stage").dataset.mode = state.view;
    $("universe").setAttribute("aria-label", (state.view === "wall" ? "Произведения по годам" : "Интерактивная визуализация произведений") + ". Стрелки перемещают сцену; плюс и минус меняют масштаб; Enter открывает ближайший фильм. Полный каталог доступен по кнопке Каталог.");
    $("space-stage").hidden = isCatalog;
    $("catalog-section").hidden = !isCatalog;
    document.querySelector(".toolbar-sort").hidden = !isCatalog;
    for (const v of VIEW_KEYS) {
        const active = v === state.view, b = $(v + "-view");
        b.hidden = !!state.universe && ![ "catalog", "graph" ].includes(v);
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", active);
    }
    $("tube-options").hidden = ![ "spiral", "cylinder" ].includes(state.view);
    $("spiral-shape-wrap").hidden = state.view !== "spiral";
    $("spiral-shape").value = state.tubeShape;
    $("surface-motion").parentElement.hidden = state.view !== "spiral";
    $("orbit-motion").parentElement.hidden = state.view !== "spiral";
    $("graph-options").hidden = state.view !== "graph";
    document.querySelector("#graph-options .segmented").hidden = !!state.universe;
    $("mode-options").hidden = !rotatable && state.view !== "graph";
    $("motion-toggle").hidden = !rotatable;
    $("top-camera").hidden = ![ "spiral", "cylinder" ].includes(state.view);
    $("graph-unpin").hidden = state.view !== "graph";
    $("rotate").hidden = !rotatable;
    const animationView = state.view === "graph" ? "graph-" + (state.graph3d ? "3d" : "2d") : state.view;
    if (!rotatable) state.rotate = false; else if (activeAnimationView !== animationView) state.rotate = !reduced.matches;
    activeAnimationView = animationView;
    applyFilters({
        write: false,
        skipCatalogRender: true,
        skipCameraReset: true
    });
    if (isCatalog) {
        renderCatalog({
            preserve: catalogSignature === catalogKey()
        });
        resumeCatalogLoads();
    } else {
        $("scene-title").textContent = VIEWS[state.view].label;
        updateSceneDescription();
        const hint = document.querySelector(".navigation-hint span");
        hint.textContent = state.view === "graph" ? "Потяните центр — движется вся группа. Потяните постер — отзовутся соседи" : rotatable ? "Перетащите, чтобы вращать · Shift — сдвиг" : "Перетащите, чтобы переместить";
        resize();
        resetCamera();
    }
    updateGraphButtons();
    updateTopSpace();
    setRotation(state.rotate);
    saveHash();
}

function renderWatchOrder() {
    const container = $("watch-order");
    container.hidden = !state.universe;
    if (container.hidden) return;
    const rows = [];
    for (const f of allSorted) {
        const m = membership(f);
        if (!m) continue;
        if (state.order === "story" && m.seasonOrders?.length) {
            for (const season of m.seasonOrders) rows.push({
                film: f,
                order: season.storyOrder,
                continuity: m.continuity,
                label: f.title + " · сезон " + season.season
            });
        } else rows.push({
            film: f,
            order: state.order === "story" ? m.storyOrder : m.releaseOrder,
            continuity: state.order === "story" ? m.continuity : "release",
            label: f.title
        });
    }
    if (state.order === "story") rows.sort((a, b) => String(a.continuity).localeCompare(String(b.continuity)) || (a.order ?? 1e6) - (b.order ?? 1e6));
    container.querySelector("summary").textContent = state.order === "story" ? "Весь состав коллекции: по событиям" : "Весь состав коллекции: по выходу";
    let last = "";
    $("watch-order-list").innerHTML = "<p>Все позиции имеющейся коллекции: " + rows.length + ". Подробные маршруты с сезонами и переходами — ниже. Позиции без подтверждённой общей хронологии подписаны отдельно.</p>" + rows.map((r, i) => {
        const heading = state.order === "story" && r.continuity !== last ? "<h3>" + escape(selectedUniverse()?.continuities?.[r.continuity]?.label || r.continuity) + "</h3>" : "";
        last = r.continuity;
        return heading + '<button data-film="' + escape(r.film.id) + '"><span>' + (r.order ?? "—") + "</span>" + escape(r.label) + "<small>" + (r.order == null && state.order === "story" ? "Порядок уточняется" : r.film.year) + "</small></button>";
    }).join("");
    $("watch-order-list").querySelectorAll("[data-film]").forEach(b => b.onclick = () => openFilm(b.dataset.film));
}

function syncCollectionButton() {}

function renderEpisodeGuides() {
    guideModels.clear();
    const container = $("episode-guides"), full = (state.meta?.watchGuides || []).filter(g => g.universeId === state.universe), extra = (state.meta?.episodeGuides || []).filter(g => g.universeId === state.universe);
    container.hidden = !state.universe || !full.length && !extra.length;
    if (container.hidden) return;
    const official = extra.filter(g => g.guideId === "star-wars-clone-wars-official"), short = extra.filter(g => g.guideId !== "star-wars-clone-wars-official");
    container.innerHTML = (full.length || official.length ? "<h3>Порядок просмотра коллекции</h3>" + [ ...full, ...official ].map(g => guideMarkup(g, false)).join("") : "") + (short.length ? '<h3 class="guide-secondary">Переходы между сериалами и тематические маршруты</h3><p class="guide-intro">Это отдельные участки и подборки. Они дополняют основной порядок просмотра.</p>' + short.map(g => guideMarkup(g, true)).join("") : "");
    bindLazyGuides(container);
}

function makeTile(f) {
    const b = document.createElement("button");
    b.className = "film-tile";
    if (state.flight && !reduced.matches) b.classList.add("arriving");
    b.dataset.film = f.id;
    b.style.setProperty("--type-color", colors[f.category] || "#9ab2bd");
    b.setAttribute("aria-label", f.title + ", " + yearText(f) + (releaseLabel(f) ? ", " + releaseLabel(f) : ""));
    const m = membership(f), order = state.universe && state.order !== "custom" ? m?.[state.order === "story" ? "storyOrder" : "releaseOrder"] : null;
    b.innerHTML = '<div class="tile-art">' + fallbackMarkup(f) + '<img hidden draggable="false" alt="' + escape(f.title) + ' — постер" loading="lazy" width="140" height="210"><small class="poster-credit" hidden></small>' + (order != null ? '<span class="order-marker">' + (state.order === "story" ? "События " : "Выход ") + order + "</span>" : "") + ratingsMarkup(f) + '</div><div class="tile-caption"><h3>' + escape(f.title) + '</h3><p class="film-meta"><span title="' + escape(yearText(f) + " · " + categoryOf(f) + (releaseLabel(f) ? " · " + releaseLabel(f) : "")) + '">' + escape(yearText(f)) + " · " + escape(shortType(categoryOf(f))) + (f.versionShort ? " · " + escape(f.versionShort) : "") + (releaseLabel(f) ? " · " + escape(releaseLabel(f)) : "") + '</span><span class="film-source" title="По сохранённым сведениям; отдельные поля могут иметь другие источники.">Источник: ' + escape(filmDataSource(f)) + "</span></p></div>";
    loadDomPoster(b.querySelector("img"), f, 240, b.querySelector(".poster-credit"));
    b.onclick = () => openFilm(f.id);
    return b;
}

function syncTileOrder(tile, f) {
    const m = membership(f), order = state.universe && state.order !== "custom" ? m?.[state.order === "story" ? "storyOrder" : "releaseOrder"] : null, art = tile.querySelector(".tile-art");
    let marker = art.querySelector(".order-marker");
    if (order == null) {
        marker?.remove();
        return;
    }
    if (!marker) {
        marker = document.createElement("span");
        marker.className = "order-marker";
        art.append(marker);
    }
    marker.textContent = (state.order === "story" ? "События " : "Выход ") + order;
}

function fillCatalog(end, range = null) {
    const grid = $("catalog-grid"), old = new Map([ ...grid.querySelectorAll(".film-tile") ].map(b => [ b.dataset.film, b ])), dividers = new Map([ ...grid.querySelectorAll(".catalog-divider") ].map(d => [ d.dataset.group, d ])), desired = [];
    let group = null;
    const spacer = (kind, height) => {
        let node = grid.querySelector('.catalog-spacer[data-kind="' + kind + '"]');
        if (!node) {
            node = document.createElement("div");
            node.className = "catalog-spacer";
            node.dataset.kind = kind;
            node.setAttribute("aria-hidden", "true");
        }
        node.style.height = height + "px";
        return node;
    };
    if (range?.top > 0) desired.push(spacer("top", range.top));
    for (const f of state.sorted.slice(range?.start || 0, end)) {
        const m = membership(f), unknown = state.universe && state.order === "story" && m?.storyOrder == null, next = state.universe && state.order === "story" ? unknown ? "unknown" : m?.continuity || "main" : "";
        if (next && next !== group) {
            let divider = dividers.get(next);
            if (!divider) {
                divider = document.createElement("div");
                divider.className = "catalog-divider";
                divider.dataset.group = next;
            }
            divider.textContent = unknown ? "Порядок уточняется / параллельные сезоны" : selectedUniverse()?.continuities?.[next]?.label || next;
            desired.push(divider);
            group = next;
        }
        const tile = old.get(f.id) || makeTile(f);
        old.delete(f.id);
        syncTileOrder(tile, f);
        desired.push(tile);
    }
    if (range?.bottom > 0) desired.push(spacer("bottom", range.bottom));
    const keep = new Set(desired);
    for (const child of [ ...grid.children ]) if (!keep.has(child)) {
        for (const img of child.querySelectorAll("img")) img._posterCancel?.();
        child.remove();
    }
    let cursor = grid.firstChild;
    for (const node of desired) {
        if (node === cursor) cursor = cursor.nextSibling; else grid.insertBefore(node, cursor);
    }
    state.rendered = end;
    $("catalog-sentinel").hidden = !!range || end >= state.sorted.length;
}

function wallBounds() {
    if (wallRect) return wallRect;
    const obs = document.querySelector(".observatory"), style = getComputedStyle(obs), tools = parseFloat(style.getPropertyValue("--tools")) || 84, collection = parseFloat(style.getPropertyValue("--collection")) || 0, time = parseFloat(style.getPropertyValue("--timebar")) || 0, caption = document.querySelector(".scene-caption"), captionBottom = caption.offsetTop + caption.offsetHeight + 8;
    wallRect = width <= 600 ? {
        left: 8,
        right: width - 8,
        top: Math.max(90, Math.min(height - 130, tools + collection + time + 8)),
        bottom: height - 22
    } : {
        left: 34,
        right: width - 62,
        top: Math.max(110, Math.min(height - 140, Math.max(tools + collection + time + 68, captionBottom))),
        bottom: height - 65
    };
    return wallRect;
}

function wallScale() {
    return Math.min(width * 1.25, height * 1.48) / camera.distance;
}

function wallScaleX() {
    const r = wallBounds(), span = Math.max(1, (state.to - state.from + 1) * 13), focal = Math.min(width * 1.25, height * 1.48), home = focal / (state.homeDistance || camera.distance);
    const mobileFactor = width <= 900 ? Math.max(1, (width <= 600 ? 32 : 11) * (state.to - state.from + 1) / (r.right - r.left)) : 1, zoom = (state.homeDistance || camera.distance) / camera.distance;
    return (r.right - r.left) / span * zoom * mobileFactor;
}

function clampWall() {
    if (state.view !== "wall") return;
    const r = wallBounds(), scale = wallScaleX(), verticalScale = wallScale(), span = state.to - state.from, xmin = -span * 6.5 - 7, xmax = span * 6.5 + 7, content = (xmax - xmin) * scale, available = r.right - r.left;
    if (content <= available) {
        camera.panX = (r.left + r.right) / 2 - width / 2 - (xmin + xmax) * scale / 2;
    } else camera.panX = Math.max(r.right - width / 2 - xmax * scale, Math.min(r.left - width / 2 - xmin * scale, camera.panX));
    const peak = wallScenePeak, overflow = Math.max(0, peak * 17 * verticalScale + 26 - (r.bottom - r.top));
    camera.panY = Math.max(0, Math.min(overflow, camera.panY));
    wallRect = r;
}

function zoomAt(factor, x = width / 2, y = height / 2) {
    if (state.view === "wall") {
        const old = wallScale(), r = wallBounds(), min = state.homeDistance || camera.distance;
        camera.distance = Math.max(Math.max(width <= 600 ? 30 : 120, min / 18), Math.min(min, camera.distance * factor));
        const ratio = wallScale() / old;
        camera.panX = x - width / 2 - (x - width / 2 - camera.panX) * ratio;
        camera.panY = y - r.bottom - (y - r.bottom - camera.panY) * ratio;
        clampWall();
    } else if (state.view === "epochs" || state.view === "graph" && !state.graph3d) {
        const old = camera.distance;
        camera.distance = Math.max(160, Math.min(2e4, camera.distance * factor));
        const ratio = old / camera.distance;
        camera.panX = x - width / 2 - (x - width / 2 - camera.panX) * ratio;
        camera.panY = y - height * centerY() - (y - height * centerY() - camera.panY) * ratio;
    } else camera.distance = Math.max(160, Math.min(2e4, camera.distance * factor));
    requestRender();
}

function setYearHover(year) {
    if (year === yearHover) return;
    yearHover = year;
    drawHistogram();
    requestRender();
}

function refreshWallWindow() {
    if (state.view !== "wall" || !state.meta) return;
    const r = wallBounds(), scale = wallScaleX(), middle = (state.from + state.to) / 2, zoom = (state.homeDistance || camera.distance) / camera.distance;
    let lo = state.from, hi = state.to;
    if (zoom > 1.2 || width <= 900) {
        lo = Math.max(state.from, Math.floor((r.left - width * .5 - camera.panX) / (13 * scale) + middle) - 1);
        hi = Math.min(state.to, Math.ceil((r.right - width * .5 - camera.panX) / (13 * scale) + middle) + 1);
    }
    if (hi < lo) {
        lo = state.from;
        hi = state.to;
    }
    const key = [ lo, hi, state.from, state.to, wallBaseFilms.length ].join(":");
    if (key === wallWindowKey) return;
    wallWindowKey = key;
    const inWindow = lo === state.from && hi === state.to ? wallBaseFilms : wallBaseFilms.filter(f => f.year >= lo && f.year <= hi), sample = sampleScene(inWindow, 2400);
    for (const entry of imageQueue) if (entry.status === "queued") entry.status = "idle";
    imageQueue = [];
    wallQueueRanks = new Map;
    const byYear = new Map;
    for (const film of sample) {
        const rank = byYear.get(film.year) || 0;
        wallQueueRanks.set(film.id, {
            rank: rank,
            year: film.year
        });
        byYear.set(film.year, rank + 1);
    }
    wallScenePeak = Math.max(1, ...yearColumns(sample, {
        from: state.from,
        to: state.to
    }).map(b => b.count));
    layout = makeLayout(sample, "wall", {
        from: state.from,
        to: state.to
    });
    state.sceneSampled = sample.length < inWindow.length;
    state.sceneSampleCount = sample.length;
    clampWall();
    updateSceneDescription();
}

function paintWallPlot() {
    const r = wallBounds();
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.left, r.top, r.right - r.left, r.bottom - r.top);
    ctx.clip();
    drawWallGrowth(false);
    drawYearBands();
    for (const node of layout) {
        if (filmVisible(node.film)) addProjected(node.film, node.target);
    }
    projected.sort((a, b) => b.depth - a.depth);
    paintWallPosters();
    drawColumnCounts();
    if (growthHover) drawWallGrowth(true); else if (width <= 900) drawWallGrowth("mobile");
    ctx.restore();
    drawWallAxis();
}

function drawWallGrowth(front = false) {
    const r = wallBounds();
    let cumulative = 0;
    const current = Math.min(state.to, Math.floor(state.revealTime ?? state.cursor));
    const points = wallBins.filter(b => b.year <= current).map(b => {
        cumulative += visibleInYear(b);
        return {
            year: b.year,
            total: cumulative,
            x: project({
                x: (b.year - (state.from + state.to) / 2) * 13,
                y: 0,
                z: 0
            }).x
        };
    });
    const total = cumulative || 1;
    const valueAt = x => {
        if (!points.length || x < points[0].x) return 0;
        if (x >= points.at(-1).x) return points.at(-1).total;
        for (let i = 1; i < points.length; i++) if (x <= points[i].x) {
            const a = points[i - 1], b = points[i], t = (x - a.x) / (b.x - a.x || 1);
            return a.total + (b.total - a.total) * t;
        }
        return total;
    };
    const low = valueAt(r.left), high = valueAt(r.right), delta = high - low, zoomed = delta > 0 && (low > .01 || high < total - .01), padding = delta * .08;
    const min = zoomed ? Math.max(0, low - padding) : 0, max = zoomed ? Math.min(total, high + padding) : total, range = Math.max(1, max - min), chartHeight = Math.max(1, r.bottom - r.top - 26);
    growthPoints = points.map(p => ({
        ...p,
        y: r.bottom - (p.total - min) / range * chartHeight
    }));
    const line = () => {
        ctx.beginPath();
        growthPoints.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = "round";
    if (front) {
        ctx.strokeStyle = "#060a10";
        ctx.lineWidth = front === "mobile" ? 4.5 : 7;
        line();
        ctx.stroke();
        ctx.strokeStyle = front === "mobile" ? "#f3a56ab3" : "#f3a56a";
        ctx.lineWidth = front === "mobile" ? 1.8 : 2.6;
        line();
        ctx.stroke();
    } else {
        ctx.strokeStyle = width <= 900 ? "#deb28a70" : "#c3d0d544";
        ctx.lineWidth = width <= 900 ? 1.8 : 1.25;
        line();
        ctx.stroke();
    }
}

function drawWallAxis() {
    const r = wallBounds(), scale = wallScaleX(), raw = Math.ceil(9 / (13 * scale)), stride = [ 1, 2, 5, 10, 20, 25, 50, 100 ].find(n => n >= raw) || raw;
    let lastLabel = -Infinity;
    ctx.strokeStyle = "#adc3ce55";
    ctx.lineWidth = .7;
    ctx.beginPath();
    ctx.moveTo(r.left, r.bottom + 1);
    ctx.lineTo(r.right, r.bottom + 1);
    ctx.stroke();
    for (let i = 0; i < wallBins.length; i++) {
        const b = wallBins[i], x = project({
            x: (b.year - (state.from + state.to) / 2) * 13,
            y: 0,
            z: 0
        }).x;
        if (x < r.left || x > r.right) continue;
        ctx.strokeStyle = b.year === yearHover ? "#f1bb89" : "#8faab544";
        ctx.beginPath();
        ctx.moveTo(x, r.bottom + 2);
        ctx.lineTo(x, r.bottom + 6);
        ctx.stroke();
        if (b.year === yearHover || (b.year % stride === 0 || i === 0 || i === wallBins.length - 1) && x - lastLabel >= 8) {
            ctx.save();
            if (width <= 600) ctx.translate(x, r.bottom + 15); else {
                ctx.translate(x + 3, r.bottom + 9);
                ctx.rotate(Math.PI / 2);
            }
            ctx.font = "9px Exo 2,Arial";
            ctx.fillStyle = b.year === yearHover ? "#f1bd92" : "#b9cfdb";
            ctx.textAlign = width <= 600 ? "center" : "left";
            ctx.fillText(b.year, 0, 0);
            ctx.restore();
            lastLabel = x;
        }
    }
    ctx.textAlign = "left";
}

function renderCatalog({preserve: preserve = false} = {}) {
    const grid = $("catalog-grid"), scroll = $("catalog-section").scrollTop;
    if (renderedCatalogRevision && renderedCatalogRevision !== state.meta?.revision) {
        for (const img of grid.querySelectorAll("img")) img._posterCancel?.();
        grid.replaceChildren();
        state.rendered = 0;
        catalogRange = null;
        preserve = false;
    }
    if (!preserve) {
        state.rendered = 0;
        catalogRange = null;
        $("catalog-section").scrollTop = 0;
    }
    const ratingPlatform = state.sort === "imdb" || state.sort === "votes" ? "imdb" : state.sort === "kinopoisk" ? "kinopoisk" : state.sort === "tvmaze" ? "tvmaze" : null, rated = ratingPlatform ? state.sorted.filter(f => Number.isFinite(f.ratings?.[ratingPlatform]?.value)).length : 0;
    $("catalog-result-count").textContent = number(state.sorted.length) + " " + filmCountWord(state.sorted.length) + (ratingPlatform ? " · оценка " + (ratingPlatform === "imdb" ? "IMDb" : ratingPlatform === "kinopoisk" ? "Кинопоиска" : "TVmaze") + " есть у " + number(rated) : "");
    document.querySelector(".catalog-heading h2").textContent = state.universe ? selectedUniverse()?.label || "Коллекция" : "Все истории";
    if (!preserve) {
        renderWatchOrder();
        renderEpisodeGuides();
    }
    if (!state.universe && state.sorted.length > 1800) {
        const range = catalogRange && preserve ? {
            ...catalogRange,
            total: state.sorted.length,
            end: Math.min(catalogRange.end, state.sorted.length)
        } : {
            start: 0,
            end: Math.min(72, state.sorted.length),
            top: 0,
            bottom: 0,
            total: state.sorted.length
        };
        catalogRange = range;
        fillCatalog(range.end, range);
        scheduleCatalogWindow();
    } else {
        catalogRange = null;
        const end = Math.min(state.sorted.length, Math.max(36, preserve ? state.rendered : 0));
        fillCatalog(end);
    }
    if (preserve) $("catalog-section").scrollTop = scroll;
    catalogSignature = catalogKey();
    renderedCatalogRevision = state.meta?.revision;
    syncCollectionButton();
}

function appendCatalogBatch() {
    if (catalogRange) {
        scheduleCatalogWindow();
        return;
    }
    if (state.view !== "catalog" || state.rendered >= state.sorted.length) {
        $("catalog-sentinel").hidden = true;
        return;
    }
    fillCatalog(Math.min(state.sorted.length, state.rendered + 36));
}

function scheduleCatalogWindow() {
    if (catalogWindowRaf || !catalogRange) return;
    catalogWindowRaf = requestAnimationFrame(() => {
        catalogWindowRaf = 0;
        if (state.view !== "catalog" || !catalogRange) return;
        const grid = $("catalog-grid"), section = $("catalog-section"), tile = grid.querySelector(".film-tile");
        if (!tile) return;
        const style = getComputedStyle(grid), columns = style.gridTemplateColumns.split(" ").filter(Boolean).length, rowHeight = tile.getBoundingClientRect().height, gap = parseFloat(style.rowGap) || 0, relative = Math.max(0, section.getBoundingClientRect().top - grid.getBoundingClientRect().top);
        if (!rowHeight || !columns) return;
        const next = catalogueWindow({
            total: state.sorted.length,
            columns: columns,
            rowHeight: rowHeight,
            gap: gap,
            scrollOffset: relative,
            viewportHeight: section.clientHeight
        });
        if (catalogRange.start === next.start && catalogRange.end === next.end && catalogRange.columns === next.columns && Math.abs((catalogRange.bottom || 0) - next.bottom) < 1 && Math.abs((catalogRange.top || 0) - next.top) < 1) return;
        const scroll = section.scrollTop;
        catalogRange = next;
        fillCatalog(next.end, next);
        section.scrollTop = scroll;
    });
}

$("catalog-section").addEventListener("scroll", scheduleCatalogWindow, {
    passive: true
});

function openFilm(id) {
    state.selected = id;
    renderDetail(true);
    saveHash();
    requestRender();
}

function classificationEvidenceMarkup(f) {
    const e = f.classificationEvidence;
    if (f.format !== "feature" || e?.sourceUrl !== "https://huggingface.co/datasets/HenryWaltson/TMDB-IMDB-Movies-Dataset") return "";
    const label = f.category === "Аниме п/м" ? "полнометражное аниме" : f.category === "Мультфильм п/м" ? "полнометражная анимация" : "полнометражный фильм";
    const url = /^https:\/\/www\.themoviedb\.org\/movie\/\d+$/.test(e.sourceRecord || "") ? e.sourceRecord : e.sourceUrl;
    return '<p class="scope-note">Формат по снимку TMDB: ' + label + ' · <a href="' + escape(url) + '" target="_blank" rel="noopener noreferrer">Источник</a>.</p>';
}

function releaseEvidenceMarkup(f) {
    const e = f.releaseEvidence;
    if (f.releaseStatus === "unreleased" && /^https:\/\/(?:laist\.com|comicbook\.com)\//i.test(e?.sourceUrl || "")) return '<p class="scope-note">По опубликованным сведениям, официального выпуска не было' + (e.checkedAt ? " · проверено " + escape(e.checkedAt) : "") + ' · <a href="' + escape(e.sourceUrl) + '" target="_blank" rel="noopener noreferrer">Источник</a>.</p>';
    if (!e?.sourceDate) return "";
    const tmdb = "https://huggingface.co/datasets/HenryWaltson/TMDB-IMDB-Movies-Dataset", tvmaze = "https://huggingface.co/datasets/LeData/media-metadata-tvmaze-shows";
    if (f.releaseStatus === "unverified" && e.source === "Wikidata" && /^https:\/\/www\.wikidata\.org\/wiki\/Q\d+$/.test(e.sourceUrl || "")) return '<p class="scope-note">В Wikidata указана дата публикации (' + escape(e.sourceDate) + '); факт выхода не подтверждён. · <a href="' + escape(e.sourceUrl) + '" target="_blank" rel="noopener noreferrer">Источник</a>.</p>';
    if (f.releaseStatus !== "source-reported-released") return "";
    const label = e.sourceUrl === tmdb || e.sourceUrl === "https://huggingface.co/datasets/ada-datadruids/full_tmdb_movies_dataset" ? "В снимке TMDB работа указана как вышедшая" : e.sourceUrl === tvmaze ? "В снимке TVmaze указано начало показа" : "";
    if (!label) return "";
    return '<p class="scope-note">' + label + " (" + escape(e.sourceDate) + ') · <a href="' + escape(e.sourceUrl) + '" target="_blank" rel="noopener noreferrer">Источник</a>.</p>';
}

function renderDetail(moveFocus = false) {
    const f = state.films.find(f => f.id === state.selected);
    if (!f) return;
    if (f.scope === "excluded") {
        $("film-detail").hidden = false;
        $("detail-content").querySelector("img")?._posterCancel?.();
        $("detail-content").style.setProperty("--type-color", "#8997a5");
        const personal = f.exclusionEvidence?.kind === "personal-video", label = personal ? "Личное видеопослание" : "Архивная запись", note = personal ? "Личное видеопослание актёра сохранено в архиве и исключено из тематической коллекции." : "Запись сохранена в архиве и исключена из тематической коллекции.", refs = [ [ "The Guardian", "https://www.theguardian.com/tv-and-radio/2014/nov/10/peter-capaldi-doctor-who-video-autistic-boy" ], [ "ITV", "https://www.itv.com/news/2014-11-09/peter-capaldi-sends-heartwarming-message-to-grieving-autistic-boy" ], [ "Doctor Who News", "https://www.doctorwhonews.net/2014/11/peter-capaldi-video-message-071114223008.html" ] ].filter(([, url]) => (f.exclusionEvidence?.sourceUrls || []).includes(url));
        $("detail-content").innerHTML = '<div class="detail-text"><div class="detail-year">' + escape(f.yearLabel || f.year || "") + "</div><h2>" + escape(f.title) + '</h2><div class="detail-category"><i></i>' + escape(label) + '</div><p class="scope-note">' + escape(note) + '</p><div class="film-links">' + refs.map(([name, url]) => '<a href="' + escape(url) + '" target="_blank" rel="noopener noreferrer">Источник: ' + escape(name) + "</a>").join("") + "</div></div>";
        $("previous-film").disabled = true;
        $("next-film").disabled = true;
        if (moveFocus) {
            $("film-detail").scrollTop = 0;
            $("close-detail").focus({
                preventScroll: true
            });
            announce(f.title + ", " + yearText(f));
        }
        return;
    }
    const links = filmLinks(f), preferred = currentProvider(), primary = links[preferred] ? preferred : links.imdb ? "imdb" : links.kinopoisk ? "kinopoisk" : null, names = {
        kinopoisk: "Кинопоиск",
        imdb: "IMDb"
    }, m = membership(f), facts = [], magnifier = '<svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>';
    for (const [l, v] of [ [ "Страна", f.countries?.join(", ") ], [ "Жанр", f.genres?.join(", ") ], [ "Режиссёр", f.directors?.join(", ") ], [ "Хронометраж", f.durationMinutes ? f.durationMinutes + " мин" : null ], [ "Язык", f.languages?.join(", ") ] ]) if (v) facts.push("<div><dt>" + l + "</dt><dd>" + escape(v) + "</dd></div>");
    const platforms = primary ? [ primary, primary === "imdb" ? "kinopoisk" : "imdb" ] : [ "imdb", "kinopoisk" ];
    const actions = platforms.map(platform => {
        const exact = links[platform], query = (platform === "kinopoisk" ? f.title : f.originalTitle || f.title) + (f.year == null ? "" : " " + f.year), search = platform === "imdb" ? "https://www.imdb.com/find/?q=" + encodeURIComponent(query) + "&s=tt" : "https://www.kinopoisk.ru/index.php?kp_query=" + encodeURIComponent(query);
        return '<a class="' + (exact ? platform === primary ? "primary" : "" : "search-link") + '" href="' + escape(exact || search) + '" target="_blank" rel="noopener noreferrer">' + (exact ? names[platform] : magnifier + "Поиск на " + names[platform]) + "</a>";
    }).join("");
    $("film-detail").hidden = false;
    $("detail-content").style.setProperty("--type-color", colors[f.category] || "#9ab4be");
    $("detail-content").querySelector("img")?._posterCancel?.();
    $("detail-content").innerHTML = '<div class="detail-poster">' + fallbackMarkup(f) + '<img hidden draggable="false" alt="Постер: ' + escape(f.title) + '"></div><div class="detail-text"><div class="detail-year">' + escape(f.yearLabel || f.year) + (f.releaseStatus === "partially_released" ? " · сезон выходит" : releaseLabel(f) ? " · " + escape(releaseLabel(f)) : "") + "</div><h2>" + escape(f.title) + "</h2>" + (f.originalTitle && norm(f.originalTitle) !== norm(f.title) ? '<div class="detail-original">' + escape(f.originalTitle) + "</div>" : "") + '<div class="detail-category"><i></i>' + escape(TYPES.find(t => t.key === categoryOf(f))?.label || categoryOf(f)) + '</div><div class="poster-source" hidden></div>' + ratingsMarkup(f, true) + (f.scope === "universe-extra" ? '<p class="scope-note">Дополнение к киновселенной.</p>' : f.scope === "science-fiction" ? '<p class="scope-note">' + (f.spaceClassification === "unknown" ? "Жанр и связь с космосом ещё проверяются. " : f.spaceClassification === "space-candidate" ? "Космическая тематика предполагается по сведениям источника и требует проверки. " : f.spaceClassification === "space-confirmed" ? "Космическая тематика подтверждена опубликованным описанием. " : "Космическая тема не является основной по проверенному описанию. ") + (f.releaseStatus === "unverified" ? "Год и выход требуют дополнительной проверки. " : "") + "" + '<a href="' + escape(f.sourceUrl) + '" target="_blank" rel="noopener noreferrer">Данные ' + escape(f.metadataEvidence?.source === "TVmaze" ? "TVmaze" : f.metadataEvidence?.source === "IMDb" ? "IMDb" : "Wikidata") + "</a>" + (f.spaceClassification === "space-confirmed" && f.spaceEvidence?.sourceUrl ? ' · <a href="' + escape(f.spaceEvidence.sourceUrl) + '" target="_blank" rel="noopener noreferrer">Подтверждение темы</a>' : "") + "</p>" : "") + (f.identityStatus === "needs-review" ? '<p class="scope-note">Сопоставление названия или версии требует дополнительной проверки.</p>' : "") + (f.dateEvidence?.displayNote ? '<p class="scope-note">' + escape(f.dateEvidence.displayNote) + (f.dateEvidence.sourceUrl ? ' · <a href="' + escape(f.dateEvidence.sourceUrl) + '" target="_blank" rel="noopener noreferrer">Источник даты</a>' : "") + "</p>" : "") + releaseEvidenceMarkup(f) + (f.versionNote ? '<p class="scope-note">' + escape(f.versionNote) + "</p>" : "") + classificationEvidenceMarkup(f) + (f.formatEvidence ? '<p class="scope-note">Тип по IMDb: ' + escape({
        movie: "фильм",
        tvMovie: "телефильм",
        short: "короткометражка",
        tvShort: "короткий ТВ-выпуск",
        video: "видео",
        tvSeries: "сериал",
        tvMiniSeries: "мини-сериал",
        tvSpecial: "телевыпуск",
        tvEpisode: "телевыпуск"
    }[f.formatEvidence.titleType] || f.formatEvidence.titleType) + ' · <a href="https://data.imdb.com/non-commercial-datasets/" target="_blank" rel="noopener noreferrer">источник</a></p>' : "") + '<div class="detail-universes">' + (f.universeIds || []).map(id => '<button data-universe="' + escape(id) + '">' + escape(state.universes.find(u => u.id === id)?.label || id) + "</button>").join("") + "</div>" + (m?.orderNote ? '<p class="membership-note">' + escape(m.orderNote) + "</p>" : "") + (m?.seasonOrders?.length ? '<details class="season-order"><summary>Места сезонов в хронологии</summary>' + m.seasonOrders.map(x => "<span>Сезон " + escape(x.season) + " · позиция " + escape(x.storyOrder ?? "уточняется") + "</span>").join("") + "</details>" : "") + (facts.length ? '<dl class="film-facts">' + facts.join("") + "</dl>" : "") + (f.cast ? '<p class="detail-cast">' + escape(f.cast) + "</p>" : "") + '<div class="film-links">' + actions + "</div>" + posterAttribution(f) + (!links.imdb || !links.kinopoisk ? '<p class="match-note">Лупа обозначает поиск: точная ссылка этой площадки ещё не подтверждена.</p>' : "") + "</div>";
    loadDomPoster($("detail-content").querySelector("img"), f, 440, $("detail-content").querySelector(".poster-source"));
    $("detail-content").querySelectorAll("[data-universe]").forEach(b => b.onclick = () => {
        closeDetail();
        setUniverse(b.dataset.universe, {
            view: "catalog"
        });
    });
    $("previous-film").disabled = state.sorted.length < 2;
    $("next-film").disabled = state.sorted.length < 2;
    if (moveFocus) {
        $("film-detail").scrollTop = 0;
        $("close-detail").focus({
            preventScroll: true
        });
        announce(f.title + ", " + yearText(f));
    }
}

function closeDetail() {
    state.selected = null;
    $("film-detail").hidden = true;
    $("detail-content").querySelector("img")?._posterCancel?.();
    saveHash();
    requestRender();
}

function stepFilm(d) {
    if (!state.sorted.length) return;
    const i = state.sorted.findIndex(f => f.id === state.selected);
    openFilm(state.sorted[(Math.max(0, i) + d + state.sorted.length) % state.sorted.length].id);
}

function transform(p) {
    const {cy: cy, sy: sy, cp: cp, sp: sp} = projection, x = p.x * cy + (p.z || 0) * sy, z = -p.x * sy + (p.z || 0) * cy;
    return {
        x: x,
        y: p.y * cp - z * sp,
        z: p.y * sp + z * cp
    };
}

function centerY() {
    return (sceneClip.top + sceneClip.bottom) / 2 / height;
}

function project(point) {
    if (state.view === "wall") {
        const scale = wallScale(), r = wallBounds();
        return {
            x: width * .5 + point.x * wallScaleX() + camera.panX,
            y: r.bottom - point.y * scale + camera.panY,
            depth: 0,
            scale: scale
        };
    }
    const p = transform(point), scale = projection.focal / Math.max(60, camera.distance + p.z);
    return {
        x: width * .5 + p.x * scale + camera.panX,
        y: height * centerY() - p.y * scale + camera.panY,
        depth: p.z,
        scale: scale
    };
}

function quad(p) {
    const center = project(p), r = transform(p), {u: u, v: v} = basis(p), U = transform(u), V = transform(v), den = Math.max(60, camera.distance + r.z), scale = center.scale;
    const du = {
        x: (U.x - r.x * U.z / den) * scale * p.w / 2,
        y: -(U.y - r.y * U.z / den) * scale * p.w / 2
    }, dv = {
        x: (V.x - r.x * V.z / den) * scale * p.h / 2,
        y: -(V.y - r.y * V.z / den) * scale * p.h / 2
    };
    return {
        center: center,
        corners: [ {
            x: center.x - du.x + dv.x,
            y: center.y - du.y + dv.y
        }, {
            x: center.x + du.x + dv.x,
            y: center.y + du.y + dv.y
        }, {
            x: center.x + du.x - dv.x,
            y: center.y + du.y - dv.y
        }, {
            x: center.x - du.x - dv.x,
            y: center.y - du.y - dv.y
        } ]
    };
}

function addProjected(film, p, billboard = false) {
    let q;
    if (state.view === "wall" && !billboard) {
        const center = project(p), w = p.w * center.scale / 2, h = p.h * center.scale / 2;
        q = {
            center: center,
            fast: true,
            corners: [ {
                x: center.x - w,
                y: center.y - h
            }, {
                x: center.x + w,
                y: center.y - h
            }, {
                x: center.x + w,
                y: center.y + h
            }, {
                x: center.x - w,
                y: center.y + h
            } ]
        };
    }
    if (!q) q = billboard ? (() => {
        const c = project(p), minimum = width <= 600 && state.view === "graph", w = Math.max(p.w * c.scale / 2, minimum ? 4.5 : 0), h = Math.max(p.h * c.scale / 2, minimum ? 6.75 : 0);
        return {
            center: c,
            corners: [ {
                x: c.x - w,
                y: c.y - h
            }, {
                x: c.x + w,
                y: c.y - h
            }, {
                x: c.x + w,
                y: c.y + h
            }, {
                x: c.x - w,
                y: c.y + h
            } ]
        };
    })() : quad(p);
    const c = q.corners, x0 = Math.min(c[0].x, c[1].x, c[2].x, c[3].x), x1 = Math.max(c[0].x, c[1].x, c[2].x, c[3].x), y0 = Math.min(c[0].y, c[1].y, c[2].y, c[3].y), y1 = Math.max(c[0].y, c[1].y, c[2].y, c[3].y);
    const clip = state.view === "wall" ? wallBounds() : sceneClip;
    if (x1 < clip.left || x0 > clip.right || y1 < clip.top || y0 > clip.bottom || y1 - y0 < .2 && x1 - x0 < .2) return;
    let backface = false;
    if (p.normal) {
        const n = transform(p.normal), r = transform(p);
        backface = n.x * -r.x + n.y * -r.y + n.z * (-camera.distance - r.z) < 0;
        const twoSided = state.view === "cylinder" || state.view === "spiral";
        if (backface && !twoSided) return;
        if (backface && twoSided && !q.fast) q.corners = [ c[1], c[0], c[3], c[2] ];
    }
    projected.push({
        film: film,
        ...q,
        backface: backface,
        x0: x0,
        x1: x1,
        y0: y0,
        y1: y1,
        area: (x1 - x0) * (y1 - y0),
        depth: q.center.depth
    });
}

function pathQuad(c) {
    ctx.beginPath();
    c.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
}

function drawPoster(p) {
    const entry = posterEntry(p.film, p.area), c = p.corners;
    if (entry.status === "missing" && !entry.detailedFallback && p.area > 240) {
        entry.tile = fallbackArt(p.film);
        entry.detailedFallback = true;
    }
    const img = entry.tile, w = img.width, h = img.height;
    ctx.globalAlpha = filmAlpha(p.film);
    if (p.fast) {
        const pw = p.x1 - p.x0, ph = p.y1 - p.y0;
        if (entry.status === "missing") {
            ctx.fillStyle = "#0a1017";
            ctx.fillRect(p.x0, p.y0, pw, ph);
            if (p.area > 35) {
                ctx.fillStyle = colors[p.film.category] || "#8babb7";
                ctx.fillRect(p.x0, p.y0, pw, Math.min(1, ph));
            }
        } else drawThumbnail(ctx, img, p.x0, p.y0, pw, ph);
        posterBorders.rect(p.x0, p.y0, pw, ph);
        return;
    }
    if (Math.abs(c[0].y - c[1].y) < .01 && Math.abs(c[1].x - c[2].x) < .01) {
        drawThumbnail(ctx, img, c[0].x, c[0].y, c[1].x - c[0].x, c[3].y - c[0].y);
    } else if (Math.hypot(c[0].x + c[2].x - c[1].x - c[3].x, c[0].y + c[2].y - c[1].y - c[3].y) < .7) {
        const ux = (c[1].x + c[2].x - c[0].x - c[3].x) / 2, uy = (c[1].y + c[2].y - c[0].y - c[3].y) / 2, vx = (c[2].x + c[3].x - c[0].x - c[1].x) / 2, vy = (c[2].y + c[3].y - c[0].y - c[1].y) / 2, x = (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y = (c[0].y + c[1].y + c[2].y + c[3].y) / 4;
        const origin = {
            x: x - ux / 2 - vx / 2,
            y: y - uy / 2 - vy / 2
        };
        ctx.save();
        ctx.transform(ux / w, uy / w, vx / h, vy / h, origin.x, origin.y);
        drawThumbnail(ctx, img, 0, 0, w, h);
        ctx.restore();
    } else {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(c[0].x, c[0].y);
        ctx.lineTo(c[1].x, c[1].y);
        ctx.lineTo(c[2].x, c[2].y);
        ctx.closePath();
        ctx.clip();
        ctx.transform((c[1].x - c[0].x) / w, (c[1].y - c[0].y) / w, (c[2].x - c[1].x) / h, (c[2].y - c[1].y) / h, c[0].x, c[0].y);
        drawThumbnail(ctx, img, 0, 0, w, h);
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(c[0].x, c[0].y);
        ctx.lineTo(c[2].x, c[2].y);
        ctx.lineTo(c[3].x, c[3].y);
        ctx.closePath();
        ctx.clip();
        ctx.transform((c[2].x - c[3].x) / w, (c[2].y - c[3].y) / w, (c[3].x - c[0].x) / h, (c[3].y - c[0].y) / h, c[0].x, c[0].y);
        drawThumbnail(ctx, img, 0, 0, w, h);
        ctx.restore();
    }
    posterBorders.moveTo(c[0].x, c[0].y);
    for (let i = 1; i < c.length; i++) posterBorders.lineTo(c[i].x, c[i].y);
    posterBorders.closePath();
}

function cullCoveredPosters(items) {
    const cell = 3, cols = Math.ceil(width / cell), rows = Math.ceil(height / cell), covered = new Uint8Array(cols * rows), visible = [];
    for (let i = items.length - 1; i >= 0; i--) {
        const p = items[i], x0 = Math.max(0, p.x0), y0 = Math.max(0, p.y0), x1 = Math.min(width, p.x1), y1 = Math.min(height, p.y1), left = Math.max(0, Math.floor(x0 / cell)), right = Math.min(cols - 1, Math.floor((x1 - .001) / cell)), top = Math.max(0, Math.floor(y0 / cell)), bottom = Math.min(rows - 1, Math.floor((y1 - .001) / cell));
        let hidden = right >= left && bottom >= top;
        for (let y = top; hidden && y <= bottom; y++) for (let x = left; x <= right; x++) if (!covered[y * cols + x]) {
            hidden = false;
            break;
        }
        if (hidden) continue;
        visible.push(p);
        if (p.fast && filmAlpha(p.film) === 1) {
            const l = Math.max(0, Math.ceil(x0 / cell)), r = Math.min(cols, Math.floor(x1 / cell)), t = Math.max(0, Math.ceil(y0 / cell)), b = Math.min(rows, Math.floor(y1 / cell));
            for (let y = t; y < b; y++) covered.fill(1, y * cols + l, y * cols + r);
        }
    }
    return visible.reverse();
}

let cachedSceneLayout = null, cachedSceneThumbCount = -1, cachedScene = null;

function sceneNodes() {
    if (cachedSceneLayout === layout && cachedSceneThumbCount === thumbnailIds.size) return cachedScene;
    const drawable = [], linked = [], years = new Map, byId = new Map, paths = [ [], [] ];
    for (const node of layout) {
        const f = node.film;
        byId.set(f.id, node);
        if (!years.has(f.year)) years.set(f.year, node);
        if (f.universeIds?.length) drawable.push(node);
        if (f.universeIds?.length) linked.push(node);
        if (state.view === "spiral" && state.tubeShape === "double") paths[tubeAxisFrame(node.index, layout.length).lane || 0].push(node.index);
    }
    cachedSceneLayout = layout;
    cachedSceneThumbCount = thumbnailIds.size;
    return cachedScene = {
        drawable: drawable,
        linked: linked,
        years: years,
        byId: byId,
        paths: paths
    };
}

let denseRenderer = null, denseUnavailable = false, denseLayout = null, denseThumbCount = 0, densePointCount = 0;

function beginDense() {
    densePointCount = 0;
    if (![ "spiral", "cylinder" ].includes(state.view) || layout.length <= 12e3 || !thumbnailManifestReady || denseUnavailable) return null;
    try {
        if (!denseRenderer) {
            denseRenderer = createDenseRenderer();
            if (!denseRenderer) {
                denseUnavailable = true;
                return null;
            }
        }
        if (denseLayout !== layout || denseThumbCount !== thumbnailIds.size) {
            denseRenderer.setData(layout, timelineModel, thumbnailInfo, tubeAxisFrame, state.view, colors);
            denseLayout = layout;
            denseThumbCount = thumbnailIds.size;
        }
        const ok = denseRenderer.draw({
            width: width,
            height: height,
            dpr: dpr,
            camera: camera,
            projection: projection,
            clip: sceneClip,
            phase: state.phase,
            cutoff: state.revealTime ?? state.cursor + 1,
            mode: state.view
        });
        if (!ok) {
            denseUnavailable = true;
            return null;
        }
        ctx.globalAlpha = 1;
        ctx.drawImage(denseRenderer.canvas, 0, 0, width, height);
        densePointCount = denseRenderer.count;
        const maxScale = projection.focal / Math.max(60, camera.distance - denseRenderer.maxRadius);
        return {
            allSmall: maxScale * maxScale * (state.view === "cylinder" ? 486 : 294) < 12
        };
    } catch {
        denseUnavailable = true;
        return null;
    }
}

let fastOverview = null, fastUnavailable = false, fastLayout = null, fastThumbCount = 0, fastActive = false, fastError = "";

function fastScene() {
    const eligible = [ "spiral", "cylinder" ].includes(state.view) && layout.length >= 3e3 && thumbnailManifestReady && (state.homeDistance || camera.distance) / camera.distance <= (width <= 600 ? 6 : 1.55);
    if (!eligible || fastUnavailable) {
        fastActive = false;
        if (fastOverview) fastOverview.canvas.hidden = true;
        return false;
    }
    try {
        if (fastOverview && thumbnailSheetTotal > fastOverview.capacity) {
            fastOverview.dispose();
            fastOverview.canvas.remove();
            fastOverview = null;
            fastLayout = null;
        }
        if (!fastOverview) {
            fastOverview = createFastOverview(loadThumbnail, requestRender, thumbnailSheetTotal);
            if (!fastOverview) {
                fastUnavailable = true;
                return false;
            }
            interaction.insertBefore(fastOverview.canvas, canvas);
        }
        if (fastLayout !== layout || fastThumbCount !== thumbnailIds.size) {
            if (!fastOverview.setData(layout, timelineModel, thumbnailInfo, tubeAxisFrame, state.view)) {
                fastActive = false;
                fastOverview.canvas.hidden = true;
                return false;
            }
            fastLayout = layout;
            fastThumbCount = thumbnailIds.size;
        }
        const cache = sceneNodes(), visibleIndex = timelineModel.countAt(state.revealTime ?? state.cursor + 1), segments = [], records = [];
        sceneLinkSegments = [];
        spiralBeamCount = 0;
        spiralLinkCount = 0;
        const segment = (a, b, kind, link) => {
            segments.push(a.x, a.y, a.z || 0, b.x, b.y, b.z || 0, kind);
            if (link) {
                const from = project(a), to = project(b);
                sceneLinkSegments.push({
                    from: from,
                    to: to,
                    link: link
                });
            }
        };
        if (state.view === "spiral" && layout.length) {
            const stride = tubeAxisFrame(0, layout.length).around || TUBE_POSTERS_AROUND, last = Math.min(layout.length, visibleIndex) - 1, extend = (f, k) => ({
                x: f.center.x + f.tangent.x * k,
                y: f.center.y + f.tangent.y * k,
                z: f.center.z + f.tangent.z * k
            });
            const drawPath = (path, kind) => {
                let end = path.length;
                while (end > 0 && path[end - 1] > last) end--;
                if (end < 2) return;
                const first = tubeAxisFrame(path[0], layout.length), final = tubeAxisFrame(path[end - 1], layout.length);
                let prev = first.center;
                segment(extend(first, -38), prev, kind);
                for (let i = stride; i < end; i += stride) {
                    const next = tubeAxisFrame(path[i], layout.length).center;
                    segment(prev, next, kind);
                    prev = next;
                    spiralBeamCount++;
                }
                segment(prev, final.center, kind);
                segment(final.center, extend(final, 38), kind);
            };
            if (state.tubeShape === "double") cache.paths.forEach((path, i) => drawPath(path, i ? 2 : 1)); else if (last > 0) {
                const path = [];
                for (let i = 0; i <= last; i += stride) path.push(i);
                if (path.at(-1) !== last) path.push(last);
                const first = tubeAxisFrame(path[0], layout.length), final = tubeAxisFrame(path.at(-1), layout.length);
                let prev = first.center;
                segment(extend(first, -38), prev, 1);
                for (const i of path.slice(1)) {
                    const next = tubeAxisFrame(i, layout.length).center;
                    segment(prev, next, 1);
                    prev = next;
                    spiralBeamCount++;
                }
                segment(prev, extend(final, 38), 1);
            }
        }
        if (state.threads) {
            const groups = new Map;
            for (const node of cache.linked) {
                if (!filmVisible(node.film)) continue;
                const point = state.view === "spiral" ? tubeFrame(node.index, layout.length, state.phase) : node.target;
                node.target = point;
                for (const id of node.film.universeIds || []) {
                    if (!groups.has(id)) groups.set(id, []);
                    groups.get(id).push(node);
                }
            }
            for (const [id, nodes] of groups) for (let i = 1; i < nodes.length; i++) {
                const first = nodes[i - 1], second = nodes[i], a = first.target, b = second.target, control = {
                    x: (a.x + b.x) * .12,
                    y: (a.y + b.y) * .5,
                    z: (a.z + b.z) * .12
                }, link = {
                    id: id,
                    first: first.film,
                    second: second.film
                };
                let prev = a;
                for (let j = 1; j <= 8; j++) {
                    const t = j / 8, q = 1 - t, next = {
                        x: q * q * a.x + 2 * q * t * control.x + t * t * b.x,
                        y: q * q * a.y + 2 * q * t * control.y + t * t * b.y,
                        z: q * q * a.z + 2 * q * t * control.z + t * t * b.z
                    };
                    segment(prev, next, 0, link);
                    prev = next;
                }
                spiralLinkCount++;
            }
        }
        if (!fastOverview.draw({
            width: width,
            height: height,
            dpr: dpr,
            camera: camera,
            projection: projection,
            clip: sceneClip,
            phase: state.phase,
            cutoff: state.revealTime ?? state.cursor + 1,
            mode: state.view,
            segments: new Float32Array(segments)
        })) {
            fastUnavailable = true;
            fastOverview.canvas.hidden = true;
            return false;
        }
        fastOverview.canvas.hidden = false;
        fastActive = true;
        sceneRenderer = "webgl-instanced";
        if (hoverPoint || state.selected) {
            for (const node of layout) {
                if (!filmVisible(node.film)) continue;
                const forced = node.film.id === state.selected, axis = state.view === "spiral" ? tubeAxisFrame(node.index, layout.length) : null, center = axis?.center || node.target, q = project(center), reach = Math.max(14, ((axis?.tubeRadius || 0) + 45) * q.scale);
                if (forced || hoverPoint && Math.abs(q.x - hoverPoint.x) < reach && Math.abs(q.y - hoverPoint.y) < reach) {
                    const p = axis ? tubeFrame(node.index, layout.length, state.phase) : node.target;
                    addProjected(node.film, p);
                }
            }
            projected.sort((a, b) => b.depth - a.depth);
        }
        for (const node of cache.years.values()) if (state.view === "spiral") node.target = tubeFrame(node.index, layout.length, state.phase);
        drawYearLabels();
        return true;
    } catch (e) {
        fastError = String(e?.message || e);
        fastUnavailable = true;
        fastActive = false;
        if (fastOverview) fastOverview.canvas.hidden = true;
        console.warn("Overview fallback", e);
        return false;
    }
}

function drawScene() {
    projection = {
        cy: Math.cos(camera.yaw),
        sy: Math.sin(camera.yaw),
        cp: Math.cos(camera.pitch),
        sp: Math.sin(camera.pitch),
        focal: Math.min(width * 1.25, height * 1.48)
    };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    projected = [];
    hubHits = [];
    posterBorders = new Path2D;
    $("zoom-level").textContent = (state.homeDistance / camera.distance || 1).toFixed(1) + "×";
    if (fastScene()) {} else if (state.view === "wall") {
        refreshWallWindow();
        paintWallPlot();
    } else {
        const r = sceneClip;
        ctx.save();
        ctx.beginPath();
        ctx.rect(r.left, r.top, r.right - r.left, r.bottom - r.top);
        ctx.clip();
        if (state.view === "graph") drawGraph(); else if (state.view === "epochs") drawEpochs(); else {
            const dense = beginDense(), cache = sceneNodes();
            let drawable = dense?.allSmall ? cache.drawable : layout;
            if (dense?.allSmall && (state.selected || hovered)) {
                drawable = [ ...drawable ];
                for (const id of [ state.selected, hovered ]) {
                    const n = cache.byId.get(id);
                    if (n && !n.film.universeIds?.length && !drawable.includes(n)) drawable.push(n);
                }
            }
            for (const node of drawable) {
                const linked = !!(state.threads && node.film.universeIds?.length), hasThumb = !!thumbnailInfo(node.film.id), smallDot = !!(dense && node.film.id !== hovered && node.film.id !== state.selected);
                if (smallDot && dense.allSmall && !linked) continue;
                if (!filmVisible(node.film)) continue;
                let p = node.target;
                if (state.view === "spiral") {
                    const axis = tubeAxisFrame(node.index, layout.length), q = project(axis.center), den = Math.max(60, camera.distance + q.depth - (axis.tubeRadius || 18.5) - 26), safeScale = projection.focal / den, pad = ((axis.tubeRadius || 18.5) + 44) * safeScale * (1 + Math.hypot(q.x - width * .5 - camera.panX, q.y - height * centerY() - camera.panY) / Math.max(60, projection.focal));
                    const onScreen = q.x + pad >= sceneClip.left && q.x - pad <= sceneClip.right && q.y + pad >= sceneClip.top && q.y - pad <= sceneClip.bottom;
                    if (!onScreen && !linked) continue;
                    const dotOnly = smallDot && q.scale * q.scale * 294 < (hasThumb ? 13 : 48);
                    if (dotOnly && !linked) continue;
                    p = tubeFrame(node.index, layout.length, state.phase);
                    node.target = p;
                    if (!onScreen || dotOnly) continue;
                } else if (state.view === "cylinder") {
                    const q = project(p), den = Math.max(60, camera.distance + q.depth - 45), safeScale = projection.focal / den, pad = 62 * safeScale * (1 + Math.hypot(q.x - width * .5 - camera.panX, q.y - height * centerY() - camera.panY) / Math.max(60, projection.focal));
                    if (q.x + pad < sceneClip.left || q.x - pad > sceneClip.right || q.y + pad < sceneClip.top || q.y - pad > sceneClip.bottom) continue;
                    if (smallDot && q.scale * q.scale * 486 < (hasThumb ? 13 : 48)) continue;
                }
                addProjected(node.film, p);
            }
            projected.sort((a, b) => b.depth - a.depth);
            if (state.view === "spiral" || state.view === "cylinder") drawTubeLayers(); else {
                sceneLinkSegments = [];
                spiralLinkCount = spiralBeamCount = 0;
                drawDepthPosters(projected);
            }
            flushPosterBorders();
            drawYearLabels();
        }
        ctx.restore();
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (imageQueue.length || activeImages) projectedImageIds = new Set(projected.map(p => p.film.id));
    if (imageQueue.length && activeImages < MAX_SCENE_IMAGES && performance.now() - lastImageQueueSort >= 200) {
        lastImageQueueSort = performance.now();
        const areas = new Map(projected.map(p => [ p.film.id, p.area ]));
        imageQueue.sort((a, b) => {
            if (state.view === "wall") {
                const ar = wallQueueRanks.get(a.film.id), br = wallQueueRanks.get(b.film.id);
                if (ar || br) {
                    if (!ar) return 1;
                    if (!br) return -1;
                    return ar.rank - br.rank || ar.year - br.year;
                }
            }
            return (areas.get(b.film.id) || 0) - (areas.get(a.film.id) || 0);
        });
    }
    pumpImages();
    $("scene-status").classList.add("sr-only");
    $("scene-status").textContent = state.view === "graph" ? graphVisible + " " + workWord(graphVisible) + " · группы: " + graph.groups.length : number(state.filtered.length) + " " + workWord(state.filtered.length) + " · " + state.from + "—" + Math.floor(state.revealTime ?? state.cursor) + (state.sceneSampled ? " · обзор " + number(layout.filter(n => filmVisible(n.film)).length) + " из " + number(state.filtered.length) : "");
    if (hoverPoint && !dragging) updateHover(hoverPoint.x, hoverPoint.y);
}

function drawYearBands() {
    const r = wallBounds(), scale = wallScaleX(), middle = (state.from + state.to) / 2;
    for (const b of wallBins) {
        const x = project({
            x: (b.year - middle) * 13,
            y: 0,
            z: 0
        }).x, half = 6 * scale;
        if (x + half < r.left || x - half > r.right) continue;
        if (b.year === yearHover) {
            ctx.fillStyle = "#a4c8d31a";
            ctx.fillRect(x - half - 2, r.top, half * 2 + 4, r.bottom - r.top);
        }
    }
}

function drawYearLabels() {
    if (state.view === "wall" || state.view === "graph" || layout.length < 4) return;
    const years = wallBins.filter(b => visibleInYear(b) > 0).map(b => b.year), step = layout.length < 120 ? 1 : 5, placed = [];
    for (const y of years.filter(y => y % step === 0 || y === years[0] || y === years.at(-1))) {
        const node = sceneNodes().years.get(y);
        if (!node) continue;
        const p = project({
            ...node.target,
            y: node.target.y + 22
        });
        if (p.x < 50 || p.x > width - 65 || p.y < 140 || p.y > height - 65 || placed.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 55)) continue;
        placed.push(p);
        ctx.fillStyle = "#b4cbd6";
        ctx.font = "9px Consolas,monospace";
        ctx.fillText(y, p.x, p.y);
    }
}

let spiralLinkCount = 0, spiralBeamCount = 0, sceneLinkSegments = [], overviewRenderer = null, overviewUnavailable = false, sceneRenderer = "canvas";

function drawTubeLayers() {
    const layers = projected.map(p => ({
        kind: "poster",
        depth: p.depth,
        poster: p
    }));
    sceneLinkSegments = [];
    spiralBeamCount = 0;
    spiralLinkCount = 0;
    const segment = (from, to, kind, link) => {
        if (Math.max(from.x, to.x) < sceneClip.left || Math.min(from.x, to.x) > sceneClip.right || Math.max(from.y, to.y) < sceneClip.top || Math.min(from.y, to.y) > sceneClip.bottom) return;
        const layer = {
            kind: kind,
            depth: (from.depth + to.depth) / 2,
            from: from,
            to: to
        };
        layers.push(layer);
        if (link) sceneLinkSegments.push({
            ...layer,
            link: link
        });
    };
    if (state.view === "spiral") {
        const beamStride = tubeAxisFrame(0, layout.length).around || TUBE_POSTERS_AROUND;
        const last = Math.min(layout.length, timelineModel.countAt(state.revealTime ?? state.cursor + 1)) - 1;
        const extend = (f, k) => ({
            x: f.center.x + f.tangent.x * k,
            y: f.center.y + f.tangent.y * k,
            z: f.center.z + f.tangent.z * k
        });
        if (state.tubeShape === "double") {
            const paths = sceneNodes().paths;
            for (const [lane, path] of paths.entries()) {
                const beamKind = lane === 0 ? "beam" : "beam-alt";
                let lo = 0, hi = path.length;
                while (lo < hi) {
                    const mid = lo + hi >>> 1;
                    if (path[mid] <= last) lo = mid + 1; else hi = mid;
                }
                const length = lo;
                if (length > 1) {
                    const first = tubeAxisFrame(path[0], layout.length), final = tubeAxisFrame(path[length - 1], layout.length);
                    let previous = project(first.center);
                    segment(project(extend(first, -38)), previous, beamKind);
                    for (let k = beamStride; k < length; k += beamStride) {
                        const next = project(tubeAxisFrame(path[k], layout.length).center);
                        segment(previous, next, beamKind);
                        previous = next;
                        spiralBeamCount++;
                    }
                    segment(previous, project(final.center), beamKind);
                    segment(project(final.center), project(extend(final, 38)), beamKind);
                }
            }
        } else if (last > 0) {
            const first = tubeAxisFrame(0, layout.length), final = tubeAxisFrame(last, layout.length);
            let previous = project(first.center);
            segment(project(extend(first, -38)), previous, "beam");
            for (let i = beamStride; i <= last; i += beamStride) {
                const next = project(tubeAxisFrame(i, layout.length).center);
                segment(previous, next, "beam");
                previous = next;
                spiralBeamCount++;
            }
            segment(previous, project(final.center), "beam");
            segment(project(final.center), project(extend(final, 38)), "beam");
        }
    }
    if (state.threads) {
        const groups = new Map;
        for (const node of sceneNodes().linked) {
            if (!filmVisible(node.film)) continue;
            for (const id of node.film.universeIds || []) {
                if (!groups.has(id)) groups.set(id, []);
                groups.get(id).push(node);
            }
        }
        for (const [id, nodes] of groups) for (let i = 1; i < nodes.length; i++) {
            const first = nodes[i - 1], second = nodes[i], a = first.target, b = second.target, control = {
                x: (a.x + b.x) * .12,
                y: (a.y + b.y) * .5,
                z: (a.z + b.z) * .12
            };
            const link = {
                id: id,
                first: first.film,
                second: second.film
            };
            let previous = project(a);
            for (let k = 1; k <= 8; k++) {
                const t = k / 8, q = 1 - t, next = project({
                    x: q * q * a.x + 2 * q * t * control.x + t * t * b.x,
                    y: q * q * a.y + 2 * q * t * control.y + t * t * b.y,
                    z: q * q * a.z + 2 * q * t * control.z + t * t * b.z
                });
                segment(previous, next, "thread", link);
                previous = next;
            }
            spiralLinkCount++;
        }
    }
    let min = Infinity, max = -Infinity;
    for (const layer of layers) {
        min = Math.min(min, layer.depth);
        max = Math.max(max, layer.depth);
    }
    const bins = Array.from({
        length: 128
    }, () => []), span = Math.max(1, max - min);
    for (const layer of layers) bins[Math.min(127, Math.floor((max - layer.depth) / span * 128))].push(layer);
    const batched = projected.length >= 64 || densePointCount > 0;
    if (batched && !overviewUnavailable) {
        if (!overviewRenderer) {
            try {
                overviewRenderer = createOverviewRenderer();
            } catch {}
            if (!overviewRenderer) overviewUnavailable = true;
        }
        if (overviewRenderer?.draw({
            bins: bins,
            width: width,
            height: height,
            dpr: dpr,
            posterEntry: posterEntry,
            filmAlpha: filmAlpha
        })) {
            try {
                sceneRenderer = "webgl";
                ctx.globalAlpha = 1;
                ctx.drawImage(overviewRenderer.canvas, 0, 0, width, height);
                if (overviewRenderer.pendingDetail) requestRender();
                return;
            } catch {}
        }
        overviewUnavailable = true;
    }
    sceneRenderer = "canvas";
    for (const bin of bins) {
        if (!bin.length) continue;
        for (const kind of [ "thread", "beam", "beam-alt" ]) {
            ctx.beginPath();
            let found = false;
            for (const layer of bin) if (layer.kind === kind) {
                ctx.moveTo(layer.from.x, layer.from.y);
                ctx.lineTo(layer.to.x, layer.to.y);
                found = true;
            }
            if (found) {
                ctx.globalAlpha = 1;
                if (kind === "beam" || kind === "beam-alt") {
                    const alt = kind === "beam-alt";
                    ctx.save();
                    ctx.lineCap = "round";
                    ctx.strokeStyle = alt ? "#a05cff80" : "#1bbcff80";
                    ctx.lineWidth = 8;
                    ctx.shadowColor = alt ? "#a05cff" : "#14bbff";
                    ctx.shadowBlur = 9;
                    ctx.stroke();
                    ctx.shadowBlur = 0;
                    ctx.strokeStyle = alt ? "#ca8cff" : "#55ddff";
                    ctx.lineWidth = 3.5;
                    ctx.stroke();
                    ctx.strokeStyle = alt ? "#fff1ff" : "#efffff";
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                    ctx.restore();
                } else {
                    ctx.strokeStyle = "#efb782aa";
                    ctx.lineWidth = 1.15;
                    ctx.stroke();
                }
            }
        }
        for (const layer of bin.filter(x => x.kind === "poster").sort((a, b) => b.depth - a.depth)) drawPoster(layer.poster);
        flushPosterBorders();
    }
}

function drawDepthPosters(items) {
    if (!items.length) return;
    const max = items[0].depth, min = items.at(-1).depth, span = Math.max(1, max - min);
    let last = -1;
    for (const p of items) {
        const bin = Math.min(63, Math.floor((max - p.depth) / span * 64));
        if (bin !== last && last >= 0) flushPosterBorders();
        drawPoster(p);
        last = bin;
    }
    flushPosterBorders();
}

let graphLayers = [];

function drawGraph() {
    const activeNodes = graph.nodes.filter(n => n.film && filmVisible(n.film)), activeIds = new Set(activeNodes.map(n => n.id)), edges = graph.edges.filter(e => activeIds.has(e.target)), hubIds = new Set(edges.map(e => e.source)), byId = new Map(graph.nodes.map(n => [ n.id, n ])), counts = new Map;
    for (const e of edges) {
        counts.set(e.source, (counts.get(e.source) || 0) + 1);
        const a = byId.get(e.source), b = byId.get(e.target);
        if (!a || !b) continue;
        const p = project(a), q = project(b), active = hovered === b.id || state.selected === b.id;
        ctx.strokeStyle = e.type === "crossover" ? "#dbb489cc" : active ? "#e2c199aa" : "#8faeb045";
        ctx.lineWidth = e.type === "crossover" ? 1.4 : active ? 1.3 : .6;
        if (e.type === "crossover") ctx.setLineDash([ 4, 5 ]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    for (const n of activeNodes) addProjected(n.film, n, true);
    projected.sort((a, b) => b.depth - a.depth);
    graphVisible = activeNodes.length;
    graphLayers = projected.map(p => ({
        kind: "poster",
        depth: p.depth,
        poster: p
    }));
    for (const n of graph.nodes) if (n.kind === "hub" && hubIds.has(n.id)) {
        const p = project(n);
        graphLayers.push({
            kind: "hub",
            depth: p.depth,
            node: n,
            point: p
        });
    }
    graphLayers.sort((a, b) => b.depth - a.depth || (a.kind === b.kind ? 0 : a.kind === "hub" ? 1 : -1));
    const mobileLabels = [];
    for (const layer of graphLayers) {
        if (layer.kind === "poster") {
            drawPoster(layer.poster);
            continue;
        }
        flushPosterBorders();
        const n = layer.node, p = layer.point, r = width <= 600 ? 4 : state.universe ? 10 : 7;
        hubHits.push({
            id: n.id,
            node: n,
            x: p.x,
            y: p.y,
            depth: p.depth,
            r: Math.max(13, r * p.scale),
            drawnR: r
        });
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = "#12232c";
        ctx.fill();
        ctx.strokeStyle = "#d6b88d";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        if (state.graphLabels) {
            ctx.font = (width <= 600 ? "600 10px " : "600 12px ") + "Exo 2,Arial";
            const labelWidth = ctx.measureText(n.universe.label).width, box = {
                x: p.x - labelWidth / 2,
                y: p.y - 30,
                w: labelWidth,
                h: 43
            }, overlap = width <= 600 && mobileLabels.some(b => box.x < b.x + b.w + 4 && box.x + box.w + 4 > b.x && box.y < b.y + b.h && box.y + box.h > b.y);
            if (overlap) continue;
            mobileLabels.push(box);
            ctx.textAlign = "center";
            ctx.lineWidth = 5;
            ctx.strokeStyle = "#080d13";
            ctx.strokeText(n.universe.label, p.x, p.y - 18);
            ctx.fillStyle = "#e0e8e8";
            ctx.fillText(n.universe.label, p.x, p.y - 18);
            if (width > 600) {
                const count = counts.get(n.id) || 0;
                ctx.font = "9px Exo 2,Arial";
                ctx.fillStyle = "#b0c7cb";
                ctx.fillText(count + " " + workWord(count), p.x, p.y + 25);
            }
            ctx.textAlign = "left";
        }
    }
    flushPosterBorders();
    if (!activeNodes.length) {
        ctx.fillStyle = "#9eb3bd";
        ctx.font = "14px Exo 2,Arial";
        ctx.textAlign = "center";
        ctx.fillText("Для выбранного периода пока нет связанных работ", width / 2, height / 2);
        ctx.textAlign = "left";
    }
}

function drawGrowth() {}

function visibleInYear(bin) {
    if (state.revealTime == null) return bin.year <= state.cursor ? bin.count : 0;
    let lo = 0, hi = bin.count;
    while (lo < hi) {
        const mid = lo + hi >>> 1;
        if (bin.year + (mid + .5) / bin.count <= state.revealTime) lo = mid + 1; else hi = mid;
    }
    return lo;
}

let tickKey = "";

function renderYearTicks() {
    if (!state.meta) return;
    const min = state.from, max = state.to, span = Math.max(1, max - min), area = $("histogram").getBoundingClientRect().width || Math.max(1, width - 60), key = [ min, max, Math.round(area) ].join(":");
    if (key === tickKey) return;
    tickKey = key;
    const gap = width < 600 ? 48 : 38, target = Math.ceil(span / Math.max(1, area / gap)), step = [ 1, 2, 5, 10, 20, 25, 50, 100, 200 ].find(n => n >= target) || target, years = [ min ];
    for (let y = Math.ceil(min / step) * step; y < max; y += step) if (y > min && (y - years.at(-1)) * area / span >= gap && (max - y) * area / span >= gap) years.push(y);
    if (max > min) years.push(max);
    document.querySelector(".year-ticks").innerHTML = years.map((y, i) => '<span style="position:absolute;left:' + (y - min) / span * 100 + "%;transform:" + (i === 0 ? "none" : i === years.length - 1 ? "translateX(-100%)" : "translateX(-50%)") + '">' + y + "</span>").join("");
}

function drawHistogram() {
    if (!state.meta) return;
    const c = $("histogram"), r = c.getBoundingClientRect();
    if (!r.width) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    c.width = r.width * ratio;
    c.height = r.height * ratio;
    const g = c.getContext("2d");
    g.scale(ratio, ratio);
    const bins = wallBins.length ? wallBins : yearColumns(baseFiltered({
        allYears: true
    }), {
        from: state.from,
        to: state.to
    }), peak = Math.max(1, ...bins.map(b => b.count)), w = r.width / bins.length;
    bins.forEach((b, i) => {
        const h = b.count / peak * (r.height - 3), shown = visibleInYear(b) / peak * (r.height - 3);
        g.fillStyle = "#2d414f";
        g.fillRect(i * w, r.height - h, Math.max(1, w - 1.2), h);
        g.fillStyle = b.year === yearHover ? "#cee7ef" : "#a0bac3";
        g.fillRect(i * w, r.height - shown, Math.max(1, w - 1.2), shown);
    });
}

function resize() {
    const size = $("space-stage").getBoundingClientRect(), changed = size.width && size.height && (size.width !== width || size.height !== height);
    let saved = null;
    if (changed && state.view === "wall" && state.meta && width > 1 && height > 1 && Number.isFinite(state.homeDistance)) {
        const r = wallBounds(), scale = wallScale(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
        saved = {
            worldX: (cx - width / 2 - camera.panX) / wallScaleX(),
            worldY: (r.bottom - cy + camera.panY) / scale,
            zoom: state.homeDistance / camera.distance
        };
    }
    if (size.width && size.height) {
        width = size.width;
        height = size.height;
        dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        drawStars();
    }
    updateTopSpace();
    updateSceneDescription();
    if (saved) {
        const r = wallBounds(), focal = Math.min(width * 1.25, height * 1.48), span = Math.max(1, (state.to - state.from + 1) * 13), fit = Math.max(width <= 600 ? 3 : .01, (r.bottom - r.top - 26) / (wallOverviewPeak * 17 + 8) * .92);
        state.homeDistance = focal / fit;
        let zoom = saved.zoom;
        camera.distance = Math.max(Math.max(width <= 600 ? 30 : 120, state.homeDistance / 18), Math.min(state.homeDistance, state.homeDistance / zoom));
        const scale = wallScale();
        camera.panX = (r.left + r.right) / 2 - width / 2 - saved.worldX * wallScaleX();
        camera.panY = (r.top + r.bottom) / 2 - r.bottom + saved.worldY * scale;
        clampWall();
    }
    renderYearTicks();
    drawHistogram();
    requestRender();
}

function drawStars() {
    const c = $("stars"), g = c.getContext("2d");
    c.width = width * dpr;
    c.height = height * dpr;
    g.scale(dpr, dpr);
    let seed = 1902;
    const rand = () => {
        seed = seed * 1664525 + 1013904223 >>> 0;
        return seed / 4294967296;
    };
    for (let i = 0; i < Math.min(290, width * height / 3500); i++) {
        g.fillStyle = "rgba(165,195,205," + (.12 + rand() * .25) + ")";
        g.fillRect(rand() * width, rand() * height, 1, 1);
    }
}

function fitSpiralDistance(points, focal) {
    const halfWidth = Math.max(35, Math.min(width / 2 - sceneClip.left, sceneClip.right - width / 2) - 20);
    const halfHeight = Math.max(35, (sceneClip.bottom - sceneClip.top) / 2 - 20);
    const cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
    let distance = 450;
    for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, cy = Math.cos(a), sy = Math.sin(a);
        for (const p of points) {
            const x = p.x * cy + (p.z || 0) * sy, z = -p.x * sy + (p.z || 0) * cy, y = p.y * cp - z * sp, depth = p.y * sp + z * cp, margin = Math.hypot(p.w || 0, p.h || 0) / 2 + 4;
            distance = Math.max(distance, Math.max(focal * (Math.abs(x) + margin) / halfWidth, focal * (Math.abs(y) + margin) / halfHeight) - depth);
        }
    }
    return Math.min(18e3, distance + 20);
}

function resetCamera() {
    Object.assign(camera, {
        ...(VIEWS[state.view] || VIEWS.spiral).camera,
        panX: 0,
        panY: 0
    });
    if (state.view === "epochs") {
        const focal = Math.min(width * 1.25, height * 1.48), scale = Math.min((width - 225) / Math.max(1, epochCells.decades.length * 110), (sceneClip.bottom - sceneClip.top - 65) / Math.max(1, epochCells.types.length * 78));
        camera.distance = focal / Math.max(width <= 600 ? .32 : .02, scale);
        camera.panX = width <= 600 ? Math.min(140, width * .36) - width / 2 + ((epochCells.decades.length - 1) / 2 * 110 + 57) * Math.max(.32, scale) : 58;
        state.homeDistance = camera.distance;
        requestRender();
        return;
    }
    if (state.view === "wall") {
        const r = wallBounds(), focal = Math.min(width * 1.25, height * 1.48), span = Math.max(1, (state.to - state.from + 1) * 13), peak = wallOverviewPeak, scale = (r.bottom - r.top - 26) / (peak * 17 + 8);
        state.homeDistance = focal / Math.max(width <= 600 ? 3 : .01, scale * .92);
        camera.distance = state.homeDistance;
        if (width <= 900 && state.to - state.from > 35) {
            camera.panX = r.right - width / 2 - ((state.to - state.from) * 6.5 + 7) * wallScaleX();
            refreshWallWindow();
            const fit = (r.bottom - r.top - 26) / (wallScenePeak * 17 + 8);
            state.homeDistance = focal / Math.max(width <= 600 ? 3 : .01, fit * .92);
            camera.distance = state.homeDistance;
            camera.panX = r.right - width / 2 - ((state.to - state.from) * 6.5 + 7) * wallScaleX();
        }
        clampWall();
        requestRender();
        return;
    }
    if (state.view === "graph" && !state.graph3d) camera.yaw = camera.pitch = 0;
    let points = state.view === "graph" ? graph.nodes : layout.map(n => n.target);
    if (points.length) {
        const focal = Math.min(width * 1.25, height * 1.48), xmin = Math.min(...points.map(p => p.x)), xmax = Math.max(...points.map(p => p.x)), ymin = Math.min(...points.map(p => p.y)), ymax = Math.max(...points.map(p => p.y)), depth = Math.max(...points.map(p => Math.abs(p.z || 0))), availableHeight = Math.max(100, sceneClip.bottom - sceneClip.top - 45), scale = Math.min(Math.max(100, width - 140) / (xmax - xmin + 120), availableHeight / (ymax - ymin + 100));
        camera.distance = Math.max(450, Math.min(18e3, focal / scale + (state.view === "graph" && state.graph3d ? depth * .7 : 0)));
        if (state.universe) camera.panY = 55;
        if ([ "spiral", "cylinder" ].includes(state.view)) camera.distance = fitSpiralDistance(points, focal); else if (width <= 600 && state.view === "graph") camera.distance = Math.max(160, camera.distance * .58);
    }
    state.homeDistance = camera.distance;
    requestRender();
}

let dragging = false, dragStart = null, pointers = new Map, pinchStart = null, dragMoved = 0, dragNode = null, downTime = 0;

const interaction = $("space-stage");

function pointInside(x, y, c) {
    let v = false;
    for (let i = 0, j = c.length - 1; i < c.length; j = i++) if (c[i].y > y !== c[j].y > y && x < (c[j].x - c[i].x) * (y - c[i].y) / (c[j].y - c[i].y) + c[i].x) v = !v;
    return v;
}

function hitTest(x, y) {
    {
        const r = state.view === "wall" ? wallBounds() : sceneClip;
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    }
    for (let i = projected.length - 1; i >= 0; i--) {
        const p = projected[i];
        if (x >= p.x0 - 2 && x <= p.x1 + 2 && y >= p.y0 - 2 && y <= p.y1 + 2 && pointInside(x, y, p.corners)) return p;
    }
    return null;
}

function hubAt(x, y) {
    const poster = hitTest(x, y), hubs = hubHits.filter(h => Math.hypot(h.x - x, h.y - y) < h.r).sort((a, b) => a.depth - b.depth);
    for (const h of hubs) {
        if (state.graph3d && poster && poster.depth < h.depth) continue;
        if (Math.hypot(h.x - x, h.y - y) < (h.drawnR || 7) + 1 || !poster) return h;
    }
    return null;
}

function hitSceneLink(x, y) {
    if (!state.threads || ![ "spiral", "cylinder" ].includes(state.view) || x < sceneClip.left || x > sceneClip.right || y < sceneClip.top || y > sceneClip.bottom) return null;
    let best = null, bestSq = 36;
    for (const s of sceneLinkSegments) {
        const a = s.from, b = s.to;
        if (x < Math.min(a.x, b.x) - 6 || x > Math.max(a.x, b.x) + 6 || y < Math.min(a.y, b.y) - 6 || y > Math.max(a.y, b.y) + 6) continue;
        const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy, t = len ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0, d2 = (x - a.x - t * dx) ** 2 + (y - a.y - t * dy) ** 2;
        if (d2 < bestSq) {
            bestSq = d2;
            best = s.link;
        }
    }
    return best;
}

function updateHover(x, y) {
    const card = $("hover-card");
    if (state.view === "epochs") {
        const hit = epochHitAt(x, y);
        if (epochHover !== hit?.cell) {
            epochHover = hit?.cell || null;
            requestRender();
        }
        card.hidden = !hit;
        interaction.style.cursor = hit?.count ? "pointer" : "grab";
        if (hit) {
            card.innerHTML = "<strong>" + hit.cell.decade + "–" + (hit.cell.decade + 9) + " · " + escape(hit.cell.type.label) + "</strong><span>" + hit.count + " " + filmCountWord(hit.count) + "</span><em>Нажмите, чтобы открыть эту часть каталога</em>";
            placeHover(card, x, y);
        }
        return;
    }
    if (state.view === "wall") {
        const trend = trendAt(x, y), year = yearAtPlot(x, y);
        if (!!trend !== !!growthHover || trend?.year !== growthHover?.year) {
            growthHover = trend;
            requestRender();
        }
        setYearHover(trend ? null : year);
        if (trend) {
            hovered = null;
            card.hidden = false;
            card.innerHTML = "<strong>Накопленное число произведений</strong><span>К концу " + trend.year + " года — " + number(trend.total) + " " + filmCountWord(trend.total) + "</span><em>Сумма работ от начала выбранного периода по указанным годам. Вертикальный масштаб линии зависит от видимых лет.</em>";
            interaction.style.cursor = "help";
            placeHover(card, x, y);
            return;
        }
        if (year != null && y >= wallBounds().bottom) {
            hovered = null;
            const count = wallBins.find(b => b.year === year)?.count || 0;
            card.hidden = false;
            card.innerHTML = "<strong>" + year + "</strong><span>" + count + " " + filmCountWord(count) + "</span>";
            placeHover(card, x, y);
            return;
        }
    } else growthHover = null;
    const hub = state.view === "graph" ? hubAt(x, y) : null, hit = hub ? null : hitTest(x, y), link = hub || hit ? null : hitSceneLink(x, y), id = hit?.film.id || null;
    if (id !== hovered) {
        hovered = id;
        requestRender();
    }
    card.hidden = !hit && !hub && !link;
    interaction.style.cursor = hit || hub ? "pointer" : link ? "help" : "grab";
    if (link) {
        const universe = state.universes.find(u => u.id === link.id);
        card.innerHTML = "<strong>" + escape(universe?.label || link.id) + "</strong><span>" + escape(link.first.title) + " (" + escape(yearText(link.first)) + ") ↔ " + escape(link.second.title) + " (" + escape(yearText(link.second)) + ")</span><em>Обе работы входят в эту коллекцию; линия соединяет соседние по году работы.</em>";
    } else if (hub) card.innerHTML = "<strong>" + escape(hub.node.universe.label) + "</strong><span>Нажмите, чтобы открыть коллекцию</span><em>Потяните центр — обложки последуют за ним</em>"; else if (hit) {
        const entry = imageCache.get(hit.film.id), posterNote = !thumbnailManifestReady ? "" : !thumbnailInfo(hit.film.id) ? "Миниатюра пока не найдена в коллекции" : entry?.status === "error" ? "Миниатюра временно не загрузилась" : [ "queued", "loading", "idle" ].includes(entry?.status) ? "Миниатюра загружается" : "";
        card.innerHTML = "<strong>" + escape(hit.film.title) + "</strong><span>" + hit.film.year + " · " + escape(categoryOf(hit.film)) + "</span>" + (posterNote ? "<span>" + posterNote + "</span>" : "") + ratingsMarkup(hit.film, true) + "<em>Нажмите, чтобы открыть</em>";
    }
    placeHover(card, x, y);
}

function placeHover(card, x, y) {
    card.style.left = Math.max(12, Math.min(width - 250, x + 17)) + "px";
    card.style.top = Math.max(130, Math.min(height - card.offsetHeight - 15, y + 17)) + "px";
}

interaction.addEventListener("pointerdown", e => {
    if (e.target.closest(".scene-controls,.mode-options,#empty-state")) return;
    const r = interaction.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    hoverPoint = {
        x: x,
        y: y
    };
    if (e.pointerType === "touch") {
        growthHover = null;
        setYearHover(null);
    }
    e.preventDefault();
    interaction.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY
    });
    dragging = true;
    dragMoved = 0;
    downTime = performance.now();
    dragNode = null;
    if (state.view === "graph") {
        const hub = hubAt(x, y), hit = hitTest(x, y);
        const id = hub?.node.id || hit?.film.id;
        dragNode = graph.nodes.find(n => n.id === id) || null;
    }
    dragStart = {
        x: e.clientX,
        y: e.clientY,
        yaw: camera.yaw,
        pitch: camera.pitch,
        panX: camera.panX,
        panY: camera.panY,
        pan: ![ "spiral", "cylinder" ].includes(state.view) && !(state.view === "graph" && state.graph3d) || e.shiftKey || e.button === 2,
        node: dragNode ? {
            x: dragNode.x,
            y: dragNode.y,
            z: dragNode.z
        } : null
    };
    interaction.classList.add("dragging");
    $("hover-card").hidden = true;
    if (pointers.size === 2) {
        const [a, b] = [ ...pointers.values() ];
        pinchStart = {
            distance: Math.hypot(a.x - b.x, a.y - b.y),
            camera: camera.distance,
            x: (a.x + b.x) / 2 - r.left,
            y: (a.y + b.y) / 2 - r.top,
            panX: camera.panX,
            panY: camera.panY
        };
        dragNode = null;
    }
});

interaction.addEventListener("pointermove", e => {
    if (!dragging && e.target.closest(".scene-controls,.mode-options,#empty-state")) {
        hoverPoint = null;
        hovered = null;
        $("hover-card").hidden = true;
        requestRender();
        return;
    }
    const r = interaction.getBoundingClientRect();
    hoverPoint = {
        x: e.clientX - r.left,
        y: e.clientY - r.top
    };
    if (!dragging) {
        if (fastActive) requestRender(); else updateHover(hoverPoint.x, hoverPoint.y);
        return;
    }
    pointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY
    });
    if (pointers.size === 2 && pinchStart) {
        const [a, b] = [ ...pointers.values() ];
        const target = pinchStart.camera * pinchStart.distance / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        if (state.view === "wall") {
            const bounds = wallBounds(), home = state.homeDistance || camera.distance;
            camera.distance = Math.max(Math.max(width <= 600 ? 30 : 120, home / 18), Math.min(home, target));
            const ratio = pinchStart.camera / camera.distance, mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
            camera.panX = mx - width / 2 - (pinchStart.x - width / 2 - pinchStart.panX) * ratio;
            camera.panY = my - bounds.bottom - (pinchStart.y - bounds.bottom - pinchStart.panY) * ratio;
            clampWall();
        } else camera.distance = Math.max(160, Math.min(2e4, target));
        dragMoved = 20;
    } else if (dragStart) {
        const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
        dragMoved = Math.max(dragMoved, Math.hypot(dx, dy));
        if (dragNode) {
            if (dragMoved < 6) return;
            const scale = project(dragStart.node).scale, vx = dx / scale, vy = -dy / scale, cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw), cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch), z = -vy * sp;
            dragGraphNode(graph, dragNode.id, {
                x: dragStart.node.x + vx * cy - z * sy,
                y: dragStart.node.y + vy * cp,
                z: dragStart.node.z + vx * sy + z * cy
            }, pins, state.graph3d ? "3:" : "2:");
        } else if (dragStart.pan) {
            camera.panX = dragStart.panX + dx;
            camera.panY = dragStart.panY + dy;
            if (state.view === "wall") clampWall();
        } else {
            camera.yaw = dragStart.yaw - dx * .006;
            camera.pitch = Math.max(-1.5, Math.min(1.5, dragStart.pitch - dy * .004));
        }
    }
    requestRender();
});

function releasePointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size) {
        dragStart = null;
        pinchStart = null;
        dragNode = null;
        dragMoved = 20;
        return;
    }
    dragging = false;
    interaction.classList.remove("dragging");
    if (dragMoved < 6 && performance.now() - downTime < 800 && hoverPoint) {
        if (state.view === "epochs") {
            const hit = epochHitAt(hoverPoint.x, hoverPoint.y);
            if (hit?.count) openEpoch(hit.cell);
            dragStart = dragNode = pinchStart = null;
            return;
        }
        if (state.view === "wall" && e.pointerType === "touch" && trendAt(hoverPoint.x, hoverPoint.y)) {
            updateHover(hoverPoint.x, hoverPoint.y);
            dragStart = dragNode = pinchStart = null;
            return;
        }
        const hub = state.view === "graph" ? hubAt(hoverPoint.x, hoverPoint.y) : null;
        if (hub) setUniverse(hub.node.universe.collectionId || hub.node.universe.id); else if (false) {
            const b = growthHits.find(b => hoverPoint.x >= b.x0 && hoverPoint.x <= b.x1);
            if (b) {
                stopFlight();
                state.cursor = b.year;
                applyFilters();
            }
        } else {
            if (fastActive) drawScene();
            const hit = hitTest(hoverPoint.x, hoverPoint.y);
            if (hit) openFilm(hit.film.id);
        }
    }
    dragStart = null;
    dragNode = null;
    pinchStart = null;
}

interaction.addEventListener("pointerup", releasePointer);

interaction.addEventListener("pointercancel", () => {
    pointers.clear();
    dragging = false;
    dragStart = dragNode = pinchStart = null;
    interaction.classList.remove("dragging");
});

interaction.addEventListener("pointerleave", e => {
    if (e.pointerType === "touch") return;
    if (!dragging) {
        hoverPoint = null;
        hovered = null;
        growthHover = null;
        setYearHover(null);
        $("hover-card").hidden = true;
        requestRender();
    }
});

interaction.addEventListener("contextmenu", e => e.preventDefault());

interaction.addEventListener("wheel", e => {
    if (e.target.closest(".scene-controls,.mode-options")) return;
    e.preventDefault();
    const r = interaction.getBoundingClientRect();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1), rate = state.view === "graph" ? .0024 : .001;
    zoomAt(Math.exp(Math.max(-1, Math.min(1, delta * rate))), e.clientX - r.left, e.clientY - r.top);
}, {
    passive: false
});

canvas.addEventListener("keydown", e => {
    if ([ "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "Enter", "Home" ].includes(e.key)) e.preventDefault();
    const orbit = [ "spiral", "cylinder" ].includes(state.view) || state.view === "graph" && state.graph3d;
    if (e.key === "ArrowLeft") orbit ? camera.yaw += .12 : camera.panX -= 30;
    if (e.key === "ArrowRight") orbit ? camera.yaw -= .12 : camera.panX += 30;
    if (e.key === "ArrowUp") orbit ? camera.pitch = Math.max(-1.5, camera.pitch + .08) : camera.panY -= 30;
    if (e.key === "ArrowDown") orbit ? camera.pitch = Math.min(1.5, camera.pitch - .08) : camera.panY += 30;
    if (e.key === "+" || e.key === "=") zoomAt(.85);
    if (e.key === "-") zoomAt(1 / .85);
    if (e.key === "Home") resetCamera();
    if (state.view === "wall") clampWall();
    if (e.key === "Enter") {
        const id = hovered || [ ...projected ].sort((a, b) => Math.hypot(a.center.x - width / 2, a.center.y - height / 2) - Math.hypot(b.center.x - width / 2, b.center.y - height / 2))[0]?.film.id;
        if (id) openFilm(id);
    }
    requestRender();
});

function setRotation(v) {
    const allowed = [ "spiral", "cylinder" ].includes(state.view) || state.view === "graph" && state.graph3d;
    state.rotate = !!v && allowed;
    $("rotate").setAttribute("aria-pressed", state.rotate);
    $("rotate").setAttribute("aria-label", state.rotate ? "Остановить вращение" : "Включить вращение");
    const b = $("motion-toggle");
    b.setAttribute("aria-pressed", state.rotate);
    b.querySelector(".play-shape").classList.toggle("is-paused", state.rotate);
    b.lastElementChild.textContent = state.rotate ? "Остановить вращение" : "Включить вращение";
    requestRender();
}

function stopFlight(reset = false) {
    state.flight = false;
    flightClock = null;
    prefetchIds.clear();
    $("play-icon").classList.remove("is-paused");
    $("flight-label").textContent = "Просмотр по годам";
    if (reset) {
        state.cursor = state.to;
        state.revealTime = null;
    }
    if (state.meta) updateTimeBanner();
    requestRender();
}

function followTimelineInWall(year) {
    if (state.view !== "wall" || !Number.isFinite(year) || dragging) return;
    const r = wallBounds(), x = project({
        x: (year - (state.from + state.to) / 2) * 13,
        y: 0,
        z: 0
    }).x, margin = Math.min(48, (r.right - r.left) * .12);
    if (x < r.left + margin) camera.panX += r.left + margin - x; else if (x > r.right - margin) camera.panX += r.right - margin - x; else return;
    clampWall();
    requestRender();
}

function toggleFlight() {
    if (state.flight) {
        stopFlight();
        saveHash();
        return;
    }
    const start = state.revealTime != null ? state.revealTime : state.cursor >= state.to ? state.from : state.cursor + 1;
    state.revealTime = start;
    state.cursor = Math.min(state.to, Math.floor(start));
    state.flight = true;
    flightClock = {
        time: performance.now(),
        cursor: start
    };
    $("play-icon").classList.add("is-paused");
    applyFilters({
        temporalOnly: true
    });
    prefetchNearFuture();
    followTimelineInWall(start);
    lastTime = performance.now();
    requestRender();
}

function frame(now) {
    frameId = 0;
    inFrame = true;
    const start = performance.now(), dt = lastTime ? Math.max(0, Math.min(.05, (now - lastTime) / 1e3)) : 0;
    lastTime = now;
    if (state.rotate && !dragging && !document.hidden) {
        if (state.view !== "spiral" || state.surface) state.phase += dt * .5;
        if (state.view === "spiral") {
            if (state.orbit) camera.yaw += dt * .2;
        } else if (state.view === "cylinder" || state.view === "graph" && state.graph3d) camera.yaw += dt * .2;
        dirty = true;
    }
    if (state.view === "graph") {
        graphAwake = stepGraphMotion(graph, dt, pins, state.graph3d, dragNode?.id);
        if (graphAwake) dirty = true;
    }
    if (state.flight && !document.hidden && flightClock) {
        const oldCount = timelineModel.countAt(state.revealTime), oldYear = state.cursor;
        state.revealTime = Math.min(state.to + 1, flightClock.cursor + (now - flightClock.time) / 1e3 * state.speed);
        state.cursor = Math.min(state.to, Math.floor(state.revealTime));
        if (timelineModel.countAt(state.revealTime) !== oldCount || state.cursor !== oldYear) {
            applyFilters({
                write: false,
                temporalOnly: true
            });
            const year = Math.floor(state.revealTime), items = timelineModel.years.get(year) || [], done = items.filter(f => (timelineModel.byId.get(f.id)?.time ?? Infinity) <= state.revealTime).length;
            $("flight-label").textContent = year + " · " + done + "/" + items.length + " · Пауза";
        }
        if (state.cursor !== oldYear) prefetchNearFuture();
        if (state.view === "wall") followTimelineInWall(state.revealTime);
        if (state.view !== "catalog") dirty = true;
        if (state.revealTime >= state.to + 1) {
            stopFlight(true);
            applyFilters({
                write: false,
                temporalOnly: true
            });
            saveHash();
        }
    }
    if (dirty && state.view !== "catalog") {
        dirty = false;
        drawScene();
    } else dirty = false;
    lastFrameCost = performance.now() - start;
    frameDurations.push(lastFrameCost);
    if (frameDurations.length > 200) frameDurations.shift();
    inFrame = false;
    if (!frameId && (state.rotate || state.flight || graphAwake || dirty) && !document.hidden) frameId = requestAnimationFrame(frame);
}

function updateGraphButtons() {
    for (const [mode, v] of [ [ "2d", false ], [ "3d", true ] ]) {
        $("graph-" + mode).classList.toggle("active", state.graph3d === v);
        $("graph-" + mode).setAttribute("aria-pressed", state.graph3d === v);
    }
}

async function probeKinopoisk() {
    try {
        const old = JSON.parse(localStorage.getItem("space-provider-probe-v1") || "null");
        if (old && Date.now() - old.time < 9e5) {
            state.probe = old.probe;
            updateProvider();
            return;
        }
    } catch {}
    const c = new AbortController, timer = setTimeout(() => c.abort(), 1600);
    try {
        await fetch("https://www.kinopoisk.ru/robots.txt", {
            mode: "no-cors",
            credentials: "omit",
            cache: "no-cache",
            signal: c.signal
        });
        state.probe = "reachable";
    } catch {
        state.probe = "unavailable";
    } finally {
        clearTimeout(timer);
        try {
            localStorage.setItem("space-provider-probe-v1", JSON.stringify({
                time: Date.now(),
                probe: state.probe
            }));
        } catch {}
        updateProvider();
    }
}

function updateProvider() {
    const provider = currentProvider();
    $("provider-status").textContent = (provider === "kinopoisk" ? "Кинопоиск" : "IMDb") + (state.preference === "auto" ? " · авто" : "");
    for (const entry of imageQueue) if (entry.status === "queued") {
        entry.urls = smallPosterUrls(entry.film);
        entry.attempt = 0;
    }
    if (state.view === "catalog" && state.preference === "auto" && state.probe === "unavailable") for (const img of $("catalog-grid").querySelectorAll("img")) if (!img.complete || !img.getAttribute("src")) {
        const f = state.films.find(f => f.id === img.closest(".film-tile").dataset.film);
        img._posterCancel?.();
        catalogImageObserver.unobserve(img);
        if (f) loadDomPoster(img, f, 240, img.closest(".tile-art").querySelector(".poster-credit"));
    }
    if (state.selected) renderDetail();
    requestRender();
}

function renderRatingControls() {
    $("only-ratings").checked = state.onlyRatings;
    for (const input of $("rating-platforms").querySelectorAll("input")) {
        input.checked = state.ratingPlatforms.has(input.value);
        input.disabled = !state.onlyRatings;
    }
    $("rating-match").value = state.ratingMatch;
    $("rating-match").disabled = !state.onlyRatings;
    const names = {
        imdb: "IMDb",
        kinopoisk: "Кинопоиск"
    }, selected = [ ...state.ratingPlatforms ].map(x => names[x]).filter(Boolean);
    $("rating-summary").textContent = state.onlyRatings ? selected.length ? selected.join(" + ") : "Площадки не выбраны" : "Все работы";
    $("rating-help").textContent = !state.onlyRatings ? "Если нужна оценка, выберите площадки и способ совпадения." : !selected.length ? "Выберите хотя бы одну площадку." : state.ratingMatch === "all" ? "Нужны оценки на всех отмеченных площадках." : "Достаточно оценки хотя бы на одной отмеченной площадке.";
}

let lastAvailabilityUpdate = 0;

function updateSubjectUI() {
    if (!state.meta) return;
    lastAvailabilityUpdate = performance.now();
    const subset = state.films.filter(f => matchesSubject(f, state.subject));
    $("total-count").textContent = number(subset.length);
    document.querySelector(".catalog-total span").firstChild.textContent = filmCountWord(subset.length) + " в коллекции";
    const knownYears = subset.map(f => f.year).filter(Number.isFinite);
    if (knownYears.length) {
        const min = Math.min(...knownYears), max = Math.max(...knownYears);
        $("total-years").textContent = min + " — " + max;
        document.querySelector(".scene-coordinate span").textContent = min + " / " + max;
    }
    const allTypes = new Set(TYPES.map(t => t.key)), eligible = filterFilms(state.films, {
        ...state,
        types: allTypes,
        onlyCovers: false,
        cursor: state.cursor,
        includeUndated: canShowUndated(),
        coverIds: thumbnailIds
    }).filter(f => !state.continuity || !state.universe || membership(f)?.continuity === state.continuity), counts = new Map;
    let available = 0, selected = 0;
    for (const f of eligible) {
        const category = categoryOf(f), cover = thumbnailIds.has(f.id);
        let item = counts.get(category);
        if (!item) {
            item = {
                yes: 0,
                no: 0
            };
            counts.set(category, item);
        }
        item[cover ? "yes" : "no"]++;
        if (state.types.has(category)) {
            selected++;
            if (cover) available++;
        }
    }
    for (const row of $("type-filters").querySelectorAll(".type-row")) {
        const n = counts.get(row.querySelector("input").value) || {
            yes: 0,
            no: 0
        }, small = row.querySelector("small");
        small.textContent = thumbnailManifestReady ? number(n.yes) + " / " + number(n.no) : "— / —";
        small.title = "С миниатюрой: " + number(n.yes) + "; без подготовленной миниатюры: " + number(n.no);
        small.setAttribute("aria-label", small.title);
    }
    $("cover-total").textContent = thumbnailManifestReady ? number(available) + " из " + number(selected) + " в текущих фильтрах" : "Проверяем миниатюры…";
    $("only-covers").disabled = !thumbnailManifestReady;
    $("subject-filter").value = state.subject;
    const note = $("subject-note"), candidateCount = subset.filter(f => f.spaceClassification === "space-candidate").length;
    note.hidden = state.subject === "space" && !candidateCount;
    const gap = state.meta.coverageGap;
    note.textContent = state.subject === "space" ? number(candidateCount) + " " + workWord(candidateCount) + " " + russianCount(candidateCount, "добавлена", "добавлены", "добавлено") + " по космическим меткам или описаниям источников; связь с темой ещё проверяется." : (gap ? "Сбор за " + gap.from + "–" + gap.to + " годы прерван; столбцы за эти годы неполные. " : "Годы заполнены неравномерно. ") + "Жанр, космическая тема и выход части кандидатов ещё проверяются; без уточнённого года записи доступны в каталоге.";
}

function renderMeta() {
    const main = state.films.filter(f => matchesSubject(f, "space"));
    $("total-count").textContent = number(main.length);
    document.querySelector(".catalog-total span").firstChild.textContent = filmCountWord(main.length) + " в коллекции";
    $("total-years").textContent = state.meta.yearMin + " — " + state.meta.yearMax;
    for (const id of [ "year-from", "year-to" ]) {
        $(id).min = state.meta.yearMin;
        $(id).max = state.meta.yearMax;
    }
    document.querySelector(".scene-coordinate span").textContent = state.meta.yearMin + " / " + state.meta.yearMax;
    $("about-title").innerHTML = Math.max(...main.map(f => f.year)) - Math.min(...main.map(f => f.year)) + " года<br>за пределами Земли.";
    renderYearTicks();
    const covers = main.filter(f => Object.values(f.posters || {}).some(Boolean)).length;
    $("coverage").textContent = number(covers) + " из " + number(main.length) + " с известным адресом внешнего постера. Обновление " + (state.meta.asOf || "2026-10-26") + ".";
    const dates = key => [ ...new Set(state.films.map(f => f.ratings?.[key]?.asOf).filter(Boolean)) ].sort();
    const idates = dates("imdb"), kdates = dates("kinopoisk");
    $("rating-asof").textContent = "Снимок оценок IMDb: " + (idates[0] || "дата уточняется") + (idates.at(-1) !== idates[0] ? " — " + idates.at(-1) : "") + ". Кинопоиск: " + (kdates[0] || "дата уточняется") + (kdates.at(-1) !== kdates[0] ? " — " + kdates.at(-1) : "") + ".";
    $("about-data").textContent = "В космической теме: " + number(main.length) + " работ, включая " + number(state.films.filter(f => f.spaceClassification === "space-candidate").length) + " кандидатов по меткам и описаниям источников. Дополнения к киновселенным: " + number(state.films.filter(f => f.scope === "universe-extra").length) + ". Дополнительно собрано " + number(state.films.filter(f => f.scope === "science-fiction").length) + " кандидатов фантастики; они частично пересекаются с космической темой. Новые релизы проверяются с 2016 года. Коллекция пополняется; доступные источники не дают гарантии полного перечня. " + (state.meta.coverageNote || "");
    for (const [id, key, label] of [ [ "country-filter", "countries", "Любая" ], [ "genre-filter", "genres", "Любой" ] ]) {
        const select = $(id), current = state[key === "countries" ? "country" : "genre"];
        select.replaceChildren(new Option(label, ""), ...[ ...new Set(state.films.flatMap(f => f[key] || [])) ].sort((a, b) => a.localeCompare(b, "ru")).map(v => new Option(v, v)));
        select.value = current;
    }
    $("medium-filter").value = state.medium;
    renderUniversePanel();
}

function requestedExpanded() {
    return new URLSearchParams(location.hash.slice(1)).get("subject") !== "space";
}

async function expandedFor(base) {
    if (expandedCatalog?.baseRevision === base.meta.revision) return expandedCatalog.catalog;
    if (expandedPromise?.revision === base.meta.revision) return expandedPromise.promise;
    const promise = (async () => {
        const response = await fetch("./data/imdb-candidates-v44.json", {
            cache: "no-cache"
        });
        if (!response.ok) throw Error("IMDb HTTP " + response.status);
        const extra = await response.json();
        if (extra.baseRevision !== base.meta.revision || !Array.isArray(extra.films) || extra.meta.count !== base.films.length + extra.films.length) throw Error("Дополнение не соответствует каталогу");
        const ids = new Set(base.films.map(f => f.id));
        for (const film of extra.films) {
            if (ids.has(film.id)) throw Error("Повторный ID в дополнении");
            ids.add(film.id);
        }
        const catalog = {
            ...base,
            meta: extra.meta,
            films: [ ...base.films, ...extra.films ]
        };
        expandedCatalog = {
            baseRevision: base.meta.revision,
            catalog: catalog
        };
        return catalog;
    })();
    expandedPromise = {
        revision: base.meta.revision,
        promise: promise
    };
    try {
        return await promise;
    } finally {
        if (expandedPromise?.promise === promise) expandedPromise = null;
    }
}

function useCatalog(d) {
    state.films = d.films;
    state.meta = d.meta;
    state.universes = d.universes || [];
    if (state.selected && state.meta.idAliases?.[state.selected]) state.selected = state.meta.idAliases[state.selected];
    for (const category of Object.keys(state.meta.categories)) if (!TYPES.some(t => t.key === category)) {
        TYPES.push({
            key: category,
            label: category,
            color: "#8ca7b3"
        });
        colors[category] = "#8ca7b3";
        state.types.add(category);
    }
}

function loadingSubject(on) {
    $("subject-filter").disabled = on;
    if (on) {
        $("subject-note").hidden = false;
        $("subject-note").textContent = "Загружаем дополнительные работы научной фантастики…";
        announce("Загружаем дополнительные работы научной фантастики");
    }
}

async function refreshCatalog(initial = false) {
    try {
        const r = await fetch("./data/catalog-public.json", {
            cache: "no-cache",
            headers: catalogETag ? {
                "If-None-Match": catalogETag
            } : {}
        });
        if (r.status === 304) return;
        if (!r.ok) throw Error("HTTP " + r.status);
        const d = await r.json();
        if (!Array.isArray(d.films) || d.films.length !== d.meta.count) throw Error("Некорректный каталог");
        if (initial || d.meta.revision !== baseCatalog?.meta.revision) {
            const wantsExpanded = initial ? requestedExpanded() : state.subject === "all";
            let next = d, expandedFailed = false;
            if (wantsExpanded) {
                loadingSubject(true);
                try {
                    next = await expandedFor(d);
                } catch (e) {
                    if (!initial) throw e;
                    expandedFailed = true;
                    console.error(e);
                } finally {
                    loadingSubject(false);
                }
            }
            baseCatalog = d;
            catalogETag = r.headers.get("ETag");
            useCatalog(next);
            if (initial) {
                readHash();
                if (expandedFailed) state.subject = "space";
            }
            buildFilters();
            renderMeta();
            applyFilters({
                write: false
            });
            setView(state.view);
            if (state.selected) renderDetail();
            if (expandedFailed) {
                $("subject-note").hidden = false;
                $("subject-note").textContent = "Дополнительные работы не загрузились. Попробуйте выбрать общую тему ещё раз.";
                announce("Дополнительные работы не загрузились");
            }
        } else catalogETag = r.headers.get("ETag");
    } catch (e) {
        $("scene-status").classList.remove("sr-only");
        $("scene-status").textContent = initial ? "Каталог не загрузился. Обновите страницу." : "Обновить каталог не удалось; показана предыдущая версия.";
        console.error(e);
    }
}

$("search").oninput = e => {
    state.query = e.target.value;
    applyFilters();
};

$("only-covers").onchange = e => {
    state.onlyCovers = e.target.checked;
    coverPreferences[coverGroup(state.view)] = state.onlyCovers;
    applyFilters();
};

$("only-ratings").onchange = e => {
    state.onlyRatings = e.target.checked;
    renderRatingControls();
    applyFilters();
};

for (const input of $("rating-platforms").querySelectorAll("input")) input.onchange = () => {
    input.checked ? state.ratingPlatforms.add(input.value) : state.ratingPlatforms.delete(input.value);
    renderRatingControls();
    applyFilters();
};

$("rating-match").onchange = e => {
    state.ratingMatch = e.target.value;
    renderRatingControls();
    applyFilters();
};

for (const id of [ "year-from", "year-to" ]) $(id).onchange = () => {
    stopFlight();
    state.revealTime = null;
    Object.assign(state, safeYears($("year-from").value, $("year-to").value, state.meta.yearMin, state.meta.yearMax));
    state.cursor = state.to;
    applyFilters();
    if (state.view === "wall" || state.view === "epochs") resetCamera();
};

document.querySelectorAll("[data-preset]").forEach(b => b.onclick = () => {
    state.preset = b.dataset.preset;
    state.types = state.preset === "all" ? new Set(TYPES.map(t => t.key)) : state.preset === "recommended" ? defaultTypes() : new Set([ ...defaultTypes(), ...[ ...state.types ].filter(t => SHORT_TYPES.has(t) || t === WEAK_TYPE) ]);
    applyFilters();
    if (state.preset === "recommended" && state.view === "wall") resetCamera();
});

for (const [id, key] of [ [ "medium-filter", "medium" ], [ "country-filter", "country" ], [ "genre-filter", "genre" ] ]) $(id).onchange = e => {
    state[key] = e.target.value;
    applyFilters();
};

$("catalog-sort").onchange = e => {
    state.sort = e.target.value;
    if (state.universe) state.order = "custom";
    renderUniversePanel();
    syncCatalogSort();
    allSorted = sortFilms([ ...wallBaseFilms, ...undatedFiltered ], state.sort, state.universe, state.order);
    state.sorted = sortFilms(state.filtered, state.sort, state.universe, state.order);
    renderCatalog();
    saveHash();
};

$("universe-filter").onchange = e => setUniverse(e.target.value);

$("subject-filter").onchange = async e => {
    const requested = e.target.value, token = ++catalogLoadSequence;
    if (requested === "all" && state.meta.revision !== expandedCatalog?.catalog.meta.revision) {
        loadingSubject(true);
        try {
            const d = await expandedFor(baseCatalog);
            if (token !== catalogLoadSequence) return;
            useCatalog(d);
            buildFilters();
            renderMeta();
        } catch (err) {
            console.error(err);
            $("subject-filter").value = state.subject;
            $("subject-note").hidden = false;
            $("subject-note").textContent = "Дополнительные работы не загрузились. Попробуйте ещё раз.";
            announce("Дополнительные работы не загрузились");
            return;
        } finally {
            loadingSubject(false);
        }
    }
    if (token !== catalogLoadSequence) return;
    state.subject = requested;
    state.universe = "";
    state.order = "release";
    resetFilters({
        keepSubject: true,
        keepTypes: true,
        keepAvailability: true
    });
    setView(state.view);
};

$("reset-filters").onclick = () => resetDefaultFilters();

$("clear-active-filters").onclick = () => resetDefaultFilters({
    keepUniverse: !!state.universe
});

$("empty-reset").onclick = () => resetDefaultFilters();

for (const view of VIEW_KEYS) $(view + "-view").onclick = () => setView(view);

$("spiral-shape").onchange = e => {
    state.tubeShape = e.target.value === "double" ? "double" : "funnel";
    setTubeShape(state.tubeShape);
    setLayout();
    updateSceneDescription();
    updateTopSpace();
    resetCamera();
    requestRender();
    saveHash();
};

$("rotate").onclick = () => setRotation(!state.rotate);

$("reset-camera").onclick = resetCamera;

$("top-camera").onclick = () => {
    camera.pitch = -1.45;
    camera.yaw = -.25;
    requestRender();
};

$("zoom-in").onclick = () => zoomAt(.8);

$("zoom-out").onclick = () => zoomAt(1 / .8);

$("motion-toggle").onclick = () => setRotation(!state.rotate);

$("surface-motion").onchange = e => {
    state.surface = e.target.checked;
    requestRender();
};

$("orbit-motion").onchange = e => state.orbit = e.target.checked;

$("show-threads").onchange = e => {
    state.threads = e.target.checked;
    requestRender();
};

for (const [mode, value] of [ [ "2d", false ], [ "3d", true ] ]) $("graph-" + mode).onclick = () => {
    state.graph3d = value;
    setView("graph");
};

$("graph-labels").onchange = e => {
    state.graphLabels = e.target.checked;
    requestRender();
};

$("graph-unpin").onclick = () => {
    pins.clear();
    setLayout();
    resetCamera();
};

$("close-detail").onclick = closeDetail;

$("previous-film").onclick = () => stepFilm(-1);

$("next-film").onclick = () => stepFilm(1);

$("flight-play").onclick = toggleFlight;

for (const id of [ "flight-stop", "time-reset" ]) $(id).onclick = () => {
    stopFlight(true);
    applyFilters();
};

$("time-pause").onclick = () => {
    stopFlight();
    saveHash();
};

$("flight-speed").onchange = e => {
    if (state.flight) flightClock = {
        time: performance.now(),
        cursor: state.revealTime ?? state.cursor + 1
    };
    state.speed = Number(e.target.value);
};

$("time-cursor").oninput = e => {
    stopFlight();
    state.revealTime = null;
    state.cursor = Number(e.target.value);
    applyFilters({
        temporalOnly: true
    });
};

$("provider").onchange = e => {
    state.preference = e.target.value;
    updateProvider();
    saveHash();
};

$("about-button").onclick = () => $("about-dialog").showModal();

$("close-about").onclick = () => $("about-dialog").close();

$("mobile-filter").onclick = () => {
    document.body.classList.toggle("filters-open");
    $("mobile-filter").setAttribute("aria-expanded", document.body.classList.contains("filters-open"));
};

document.querySelector(".skip-link").onclick = e => {
    e.preventDefault();
    setView("catalog");
    $("catalog-section").tabIndex = -1;
    $("catalog-section").focus();
};

document.addEventListener("pointerdown", e => {
    if (state.rotate && !e.target.closest("#rotate,#motion-toggle")) setRotation(false);
    if (document.body.classList.contains("filters-open") && !e.target.closest(".sidebar,#mobile-filter")) document.body.classList.remove("filters-open");
});

document.addEventListener("wheel", () => {
    if (state.rotate) setRotation(false);
}, {
    capture: true,
    passive: true
});

document.addEventListener("keydown", e => {
    if (state.rotate && !e.target.closest("#rotate,#motion-toggle")) setRotation(false);
    if (e.key === "Escape") {
        if (state.selected) closeDetail(); else if (state.flight || state.cursor < state.to || state.revealTime != null) {
            stopFlight(true);
            applyFilters();
        }
        document.body.classList.remove("filters-open");
    }
    if (e.key === "/" && !e.target.matches("input,textarea,select")) {
        e.preventDefault();
        $("search").focus();
    }
});

document.addEventListener("visibilitychange", () => {
    lastTime = performance.now();
    if (state.flight) flightClock = {
        time: performance.now(),
        cursor: state.revealTime ?? state.cursor + 1
    };
    if (!document.hidden) requestRender();
});

window.addEventListener("resize", () => {
    resize();
    scheduleCatalogWindow();
});

new ResizeObserver(() => {
    updateTopSpace();
    requestRender();
}).observe($("universe-panel"));

new ResizeObserver(resize).observe($("space-stage"));

window.addEventListener("hashchange", async () => {
    if (!state.meta) return;
    const token = ++catalogLoadSequence;
    try {
        if (requestedExpanded() && state.meta.revision !== expandedCatalog?.catalog.meta.revision) {
            loadingSubject(true);
            const d = await expandedFor(baseCatalog);
            if (token !== catalogLoadSequence) return;
            useCatalog(d);
            buildFilters();
        }
        if (token !== catalogLoadSequence) return;
        stopFlight();
        readHash();
        renderMeta();
        applyFilters({
            write: false
        });
        setView(state.view);
        $("film-detail").hidden = !state.selected;
        updateProvider();
    } catch (e) {
        console.error(e);
        saveHash();
        $("subject-note").hidden = false;
        $("subject-note").textContent = "Дополнительные работы не загрузились. Попробуйте ещё раз.";
        announce("Дополнительные работы не загрузились");
    } finally {
        loadingSubject(false);
    }
});

window.__spaceAtlas = {
    getState: () => ({
        sceneClip: sceneClip,
        frameCount: frameDurations.length,
        revealTime: state.revealTime,
        timelineCount: timelineModel.countAt(state.revealTime ?? state.cursor + 1),
        growthHover: growthHover,
        graphAwake: graphAwake,
        sceneRenderer: sceneRenderer,
        densePointCount: densePointCount,
        overview: overviewRenderer?.stats() || null,
        fastOverview: fastOverview?.stats() || null,
        fastError: fastError,
        loader: {
            ...loaderStats(),
            thumbnailSheets: sheetStats()
        },
        yearHover: yearHover,
        wallBounds: state.view === "wall" ? wallBounds() : null,
        layoutCount: layout.length,
        sceneSampled: state.sceneSampled,
        sceneTotal: state.sceneTotal,
        count: state.films.length,
        filtered: state.filtered.length,
        rendered: state.rendered,
        catalogRange: catalogRange ? {
            ...catalogRange
        } : null,
        view: state.view,
        tubeShape: state.tubeShape,
        subject: state.subject,
        universe: state.universe,
        order: state.order,
        continuity: state.continuity,
        sort: state.sort,
        graph3d: state.graph3d,
        pinned: pins.size,
        cursor: state.cursor,
        from: state.from,
        to: state.to,
        selected: state.selected,
        speed: state.speed,
        flight: state.flight,
        rotate: state.rotate,
        phase: state.phase,
        provider: currentProvider(),
        probe: state.probe,
        loadedImages: loadedImages,
        failedImages: failedImages,
        activeImages: activeImages,
        queuedImages: imageQueue.length,
        visible: projected.length,
        camera: {
            ...camera
        },
        metadata: state.meta,
        frameCosts: [ ...frameDurations ]
    }),
    getSpiralDiagnostics: () => ({
        links: spiralLinkCount,
        beamSegments: spiralBeamCount
    }),
    getSceneConnections: () => sceneLinkSegments.map(s => ({
        from: s.from,
        to: s.to,
        universe: s.link.id,
        first: s.link.first.id,
        second: s.link.second.id
    })),
    getGraphLayers: () => graphLayers.map(l => ({
        kind: l.kind,
        id: l.kind === "hub" ? l.node.id : l.poster.film.id,
        depth: l.depth
    })),
    getProjected: () => projected.map(p => ({
        id: p.film.id,
        title: p.film.title,
        x: p.center.x,
        y: p.center.y,
        area: p.area,
        depth: p.depth,
        backface: p.backface,
        corners: p.corners
    })),
    getGraph: () => ({
        nodes: graph.nodes.map(n => ({
            id: n.id,
            kind: n.kind,
            context: n.context,
            bridge: n.bridge,
            x: n.x,
            y: n.y,
            z: n.z,
            screen: project(n)
        })),
        edges: graph.edges,
        unlinked: graph.unlinked
    }),
    getWallPoint: (year, row = 0) => project({
        x: (year - (state.from + state.to) / 2) * 13,
        y: (row + .5) * 17,
        z: 0
    }),
    getNodeTargets: () => layout.map(n => ({
        id: n.film.id,
        ...n.target
    })),
    resetMetrics: () => {
        frameDurations = [];
    },
    getTimeline: () => timelineModel.events.map(e => ({
        id: e.film.id,
        time: e.time
    })),
    getEpochCells: () => epochCells.hits.map(h => ({
        decade: h.cell.decade,
        type: h.cell.type.key,
        count: h.count,
        x: h.x,
        y: h.y,
        w: h.w,
        h: h.h
    })),
    getGrowthPoints: () => growthPoints,
    cacheStats: cacheStats,
    getPosterSources: () => Object.fromEntries([ ...imageCache ].filter(([, e]) => e.loadedUrl).map(([id, e]) => [ id, e.loadedUrl ])),
    getWallCountLabels: () => wallCountLabels.map(x => ({
        ...x
    })),
    getYearColumns: () => yearColumns(baseFiltered({
        allYears: true
    }), {
        from: state.from,
        to: state.to
    }).map(({year: year, count: count}) => ({
        year: year,
        count: count
    })),
    refresh: () => refreshCatalog()
};

Promise.all([ initPosterCache(), loadThumbnailManifest() ]).then(() => refreshCatalog(true)).then(() => {
    probeKinopoisk();
    refreshTimer = setInterval(() => {
        if (!document.hidden) {
            refreshCatalog();
            loadThumbnailManifest();
        }
    }, 18e4);
});

new ResizeObserver(() => {
    updateTopSpace();
    if (state.view === "wall") {
        clampWall();
        requestRender();
    }
}).observe(document.querySelector(".scene-toolbar"));

interaction.addEventListener("selectstart", e => e.preventDefault());

interaction.addEventListener("dragstart", e => e.preventDefault());

const timelineHover = document.querySelector(".histogram-wrapper");

timelineHover.addEventListener("pointermove", e => {
    const r = timelineHover.getBoundingClientRect(), fraction = Math.max(0, Math.min(.999, (e.clientX - r.left) / r.width)), year = state.from + Math.floor(fraction * (state.to - state.from + 1));
    setYearHover(year);
    const b = wallBins.find(b => b.year === year), preview = $("year-preview");
    preview.hidden = false;
    preview.textContent = year + " · " + (b?.count || 0) + " " + filmCountWord(b?.count || 0);
    preview.style.left = Math.max(0, Math.min(r.width - 150, e.clientX - r.left - 65)) + "px";
});

timelineHover.addEventListener("pointerleave", () => {
    setYearHover(null);
    $("year-preview").hidden = true;
});

$("about-button").addEventListener("click", async () => {
    const stats = await cacheStats();
    $("cache-state").textContent = stats.mode === "device-24h" ? "Кэш устройства включён · до 24 часов · " + (stats.cached ?? 0) + " сохранённых адресов." : "Используется HTTP-кэш браузера. Сервис кэширования пока недоступен.";
});

$("clear-poster-cache").onclick = async () => {
    await clearPosterCache();
    $("cache-state").textContent = "Кэш постеров очищен. Изображения загрузятся при следующем просмотре.";
};

function filmVisible(film) {
    if (film.year == null) return canShowUndated();
    if (state.revealTime != null) return (timelineModel.byId.get(film.id)?.time ?? film.year + .5) <= state.revealTime;
    return film.year <= state.cursor;
}

function filmAlpha(film) {
    if (!state.flight || reduced.matches || state.revealTime == null) return 1;
    const at = timelineModel.byId.get(film.id)?.time ?? film.year + .5;
    return Math.max(.08, Math.min(1, (state.revealTime - at) / (.12 * state.speed)));
}

function flushPosterBorders() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (posterBorders) {
        ctx.strokeStyle = "#b8c4cc88";
        ctx.lineWidth = .55;
        ctx.stroke(posterBorders);
        posterBorders = new Path2D;
    }
}

let wallCountLabels = [];

function drawColumnCounts() {
    const r = wallBounds(), scale = wallScaleX(), middle = (state.from + state.to) / 2, displayed = new Map, spacing = 13 * scale;
    for (const node of layout) if (filmVisible(node.film)) displayed.set(node.film.year, (displayed.get(node.film.year) || 0) + 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    wallCountLabels = [];
    const vertical = spacing < 36, fontSize = vertical ? Math.max(5, Math.min(9, spacing - 1)) : 10;
    ctx.font = fontSize + "px Exo 2,Arial";
    ctx.lineWidth = 2.7;
    ctx.strokeStyle = "#071019";
    ctx.lineJoin = "round";
    for (const b of wallBins) {
        const count = visibleInYear(b);
        if (!count) continue;
        const p = project({
            x: (b.year - middle) * 13,
            y: (displayed.get(b.year) || 0) * 17,
            z: 0
        });
        if (p.x < r.left || p.x > r.right) continue;
        const value = String(count), length = ctx.measureText(value).width;
        const anchor = Math.min(r.bottom - 2, Math.max(r.top + (vertical ? length + 4 : fontSize + 4), p.y - 3));
        ctx.fillStyle = b.year === yearHover ? "#f3b77e" : "#d4e1e6";
        ctx.save();
        if (vertical) {
            ctx.translate(p.x, anchor);
            ctx.rotate(-Math.PI / 2);
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.strokeText(value, 0, 0);
            ctx.fillText(value, 0, 0);
        } else {
            ctx.textAlign = "center";
            ctx.textBaseline = "bottom";
            ctx.strokeText(value, p.x, anchor);
            ctx.fillText(value, p.x, anchor);
        }
        ctx.restore();
        wallCountLabels.push({
            year: b.year,
            count: count,
            x: p.x,
            y: anchor,
            vertical: vertical,
            fontSize: fontSize
        });
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
}

function yearAtPlot(x, y) {
    const r = wallBounds();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom + 33) return null;
    const world = (x - width / 2 - camera.panX) / wallScaleX(), year = Math.round(world / 13 + (state.from + state.to) / 2);
    return year >= state.from && year <= state.to ? year : null;
}

function trendAt(x, y) {
    const r = wallBounds();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    let best = 8, result = null;
    for (let i = 1; i < growthPoints.length; i++) {
        const a = growthPoints[i - 1], b = growthPoints[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))), distance = Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
        if (distance < best) {
            best = distance;
            result = t > .5 ? b : a;
        }
    }
    return result;
}

function guideStepsMarkup(g) {
    return g.steps.map((step, i) => {
        const episodes = step.episodes?.length ? step.episodes.length > 1 && step.episodes.every((n, i) => n === step.episodes[0] + i) ? step.episodes[0] + "–" + step.episodes.at(-1) : step.episodes.join(", ") : step.episodeFrom != null ? step.episodeFrom + (step.episodeTo !== step.episodeFrom ? "–" + step.episodeTo : "") : "";
        return '<button class="episode-step" data-film="' + escape(step.catalogId || "") + '"><span class="step-number">' + (i + 1) + "</span><span>" + escape(step.title) + (step.season != null ? " · сезон " + step.season : "") + (episodes ? " · серии " + escape(episodes) : "") + (step.note ? "<small>" + escape(step.note) + "</small>" : "") + "</span></button>";
    }).join("");
}

function guideMarkup(g, short) {
    const key = "g" + guideModels.size;
    guideModels.set(key, g);
    return '<details data-guide="' + key + '" class="episode-guide ' + (short ? "transition-guide" : "full-guide") + '" id="guide-' + escape(g.guideId || g.universeId + "-" + g.label.slice(0, 8)) + '"><summary>' + escape(g.label) + '<span class="guide-kind">' + (g.kind === "official" ? "Официальный порядок" : "Рекомендуемый порядок") + " · " + g.steps.length + " " + russianCount(g.steps.length, "пункт", "пункта", "пунктов") + "</span></summary><p>" + escape(g.scope || "") + '</p><div class="guide-steps"></div><p>' + escape(Array.isArray(g.limitations) ? g.limitations.join(" ") : g.limitations || "") + "</p>" + (g.sourceUrls || []).map((url, i) => '<a class="guide-source" href="' + escape(url) + '" target="_blank" rel="noopener noreferrer">Источник ' + (i + 1) + "</a>").join("") + "</details>";
}

function bindLazyGuides(container) {
    for (const detail of container.querySelectorAll("[data-guide]")) detail.addEventListener("toggle", () => {
        if (!detail.open || detail.dataset.loaded) return;
        detail.dataset.loaded = "1";
        detail.querySelector(".guide-steps").innerHTML = guideStepsMarkup(guideModels.get(detail.dataset.guide));
        for (const button of detail.querySelectorAll("[data-film]")) {
            button.disabled = !state.films.some(f => f.id === button.dataset.film);
            button.onclick = () => openFilm(button.dataset.film);
        }
    });
}

function buildEpochCells(films) {
    const decades = [];
    for (let y = Math.floor(state.from / 10) * 10; y <= state.to; y += 10) decades.push(y);
    const types = TYPES.filter(t => films.some(f => categoryOf(f) === t.key)), lookup = new Map;
    for (const f of films) {
        const id = Math.floor(f.year / 10) * 10 + "|" + categoryOf(f);
        if (!lookup.has(id)) lookup.set(id, []);
        lookup.get(id).push(f);
    }
    return {
        decades: decades,
        types: types,
        cells: types.flatMap((type, row) => decades.map((decade, col) => ({
            type: type,
            decade: decade,
            items: lookup.get(decade + "|" + type.key) || [],
            x: (col - (decades.length - 1) / 2) * 110,
            y: ((types.length - 1) / 2 - row) * 78
        }))),
        hits: []
    };
}

function drawEpochs() {
    const r = sceneClip, max = Math.max(1, ...epochCells.cells.map(c => c.items.length));
    epochCells.hits = [];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const cell of epochCells.cells) {
        const p = project(cell), w = 98 * p.scale, h = 62 * p.scale, count = cell.items.filter(filmVisible).length;
        if (p.x + w / 2 < r.left || p.x - w / 2 > r.right || p.y + h / 2 < r.top || p.y - h / 2 > r.bottom) continue;
        ctx.globalAlpha = count ? .22 + .7 * Math.sqrt(count / max) : .045;
        ctx.fillStyle = cell.type.color || "#8db4c4";
        ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#9ab1be24";
        ctx.lineWidth = .6;
        ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
        if (count) {
            ctx.font = "500 " + Math.max(9, Math.min(20, h * .34)) + "px Exo 2,Arial";
            ctx.textAlign = "center";
            ctx.fillStyle = "#e7eff3";
            ctx.fillText(count, p.x, p.y + 4);
        }
        epochCells.hits.push({
            cell: cell,
            x: p.x - w / 2,
            y: p.y - h / 2,
            w: w,
            h: h,
            count: count
        });
    }
    ctx.font = "10px Exo 2,Arial";
    ctx.fillStyle = "#a6c0cd";
    let previousLabelEnd = -Infinity;
    for (let i = 0; i < epochCells.decades.length; i++) {
        const p = project({
            x: (i - (epochCells.decades.length - 1) / 2) * 110,
            y: (epochCells.types.length - 1) / 2 * 78 + 49,
            z: 0
        }), label = epochCells.decades[i] + "-е", w = ctx.measureText(label).width;
        if (width <= 600 && (p.x - w / 2 < r.left || p.x + w / 2 > r.right || p.x - w / 2 < previousLabelEnd + 7)) continue;
        previousLabelEnd = p.x + w / 2;
        ctx.textAlign = "center";
        ctx.fillText(label, p.x, p.y);
    }
    for (let i = 0; i < epochCells.types.length; i++) {
        const p = project({
            x: -(epochCells.decades.length - 1) / 2 * 110 - 57,
            y: ((epochCells.types.length - 1) / 2 - i) * 78,
            z: 0
        });
        ctx.textAlign = "right";
        ctx.font = "9px Exo 2,Arial";
        if (width <= 600) ctx.fillText(epochCells.types[i].label, p.x, p.y + 3, Math.max(1, p.x - r.left - 4)); else ctx.fillText(epochCells.types[i].label, p.x, p.y + 3);
    }
    ctx.textAlign = "left";
}

function epochHitAt(x, y) {
    return epochCells.hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
}

function openEpoch(cell) {
    stopFlight(true);
    state.from = Math.max(state.meta.yearMin, cell.decade);
    state.to = Math.min(state.meta.yearMax, cell.decade + 9);
    state.cursor = state.to;
    state.types = new Set([ cell.type.key ]);
    state.preset = "all";
    applyFilters();
    setView("catalog");
}

function paintWallPosters() {
    const r = wallBounds(), key = [ width, height, dpr, camera.distance, camera.panX, camera.panY, r.top, r.bottom ].join("|");
    if (!wallRaster || wallRaster.key !== key || wallRaster.layout !== layout || wallRaster.count > projected.length) {
        const image = document.createElement("canvas");
        image.width = Math.round(width * dpr);
        image.height = Math.round(height * dpr);
        wallRaster = {
            key: key,
            layout: layout,
            image: image,
            g: image.getContext("2d"),
            versions: new Map,
            count: 0
        };
        wallRaster.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const young = [];
    for (const p of projected) {
        const entry = posterEntry(p.film, p.area);
        if (entry.status === "missing" && !entry.detailedFallback && p.area > 240) {
            entry.tile = fallbackArt(p.film);
            entry.detailedFallback = true;
        }
        if (filmAlpha(p.film) < .999) {
            young.push(p);
            continue;
        }
        const version = entry.status + "|" + (entry.loadedUrl || "") + "|" + entry.detailedFallback;
        if (wallRaster.versions.get(p.film.id) === version) continue;
        const g = wallRaster.g, c = p.corners, x = c[0].x, y = c[0].y, w = c[1].x - x, h = c[3].y - y;
        g.clearRect(x, y, w, h);
        drawThumbnail(g, entry.tile, x, y, w, h);
        g.strokeStyle = "#b8c4cc88";
        g.lineWidth = .55;
        g.strokeRect(x, y, w, h);
        wallRaster.versions.set(p.film.id, version);
    }
    wallRaster.count = projected.length;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(wallRaster.image, 0, 0, width, height);
    for (const p of young) drawPoster(p);
    flushPosterBorders();
}

function prefetchNearFuture() {
    prefetchIds.clear();
    if (!state.flight || state.view === "catalog") return;
    for (const event of timelineModel.events.filter(e => e.time > state.revealTime && e.time < state.revealTime + 2).slice(0, 36)) {
        prefetchIds.add(event.film.id);
        posterEntry(event.film);
    }
    pumpImages();
}