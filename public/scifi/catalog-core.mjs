export const TYPES = [ {
    key: "Фильм",
    label: "Фильмы",
    color: "#d5b78c"
}, {
    key: "Короткометражный фильм",
    label: "Короткометражные фильмы",
    color: "#c9ac86"
}, {
    key: "Аниме к/м",
    label: "Короткометражное аниме",
    color: "#ac91a5"
}, {
    key: "Сериал",
    label: "Сериалы",
    color: "#87b7c2"
}, {
    key: "ТВ-эпизод",
    label: "Телевизионные выпуски",
    color: "#a3b7c2"
}, {
    key: "Сериал ТВ",
    label: "Аниме-сериалы",
    color: "#6a9aa7"
}, {
    key: "Мультфильм п/м",
    label: "Полнометражная анимация",
    color: "#a5b791"
}, {
    key: "Мультфильм к/м",
    label: "Короткая анимация",
    color: "#c6c19a"
}, {
    key: "Мультсериал",
    label: "Мультсериалы",
    color: "#81ac9c"
}, {
    key: "Аниме п/м",
    label: "Полнометражное аниме",
    color: "#ba9baa"
}, {
    key: "OVA",
    label: "OVA",
    color: "#9e99b3"
}, {
    key: "Театр",
    label: "Театр",
    color: "#c49380"
}, {
    key: "Формат уточняется",
    label: "Формат уточняется",
    color: "#8997a5"
}, {
    key: "Неуточнённый без обложки и оценки",
    label: "Формат: без обложки и оценки",
    color: "#71808d"
} ];

export const SHORT_TYPES = new Set([ "Короткометражный фильм", "Мультфильм к/м", "Аниме к/м" ]);

export const WEAK_TYPE = "Неуточнённый без обложки и оценки";

export const RATING_PLATFORMS = [ "imdb", "kinopoisk" ];

export function releaseLabel(film, now = Date.now()) {
    if (film.releaseStatus === "unreleased") return "официально не выпущен";
    if (film.releaseStatus !== "announced") return "";
    const date = Date.parse(`${film.dateEvidence?.plannedDate || ""}T00:00:00Z`);
    return Number.isFinite(date) && now < date ? "ожидается" : "выход уточняется";
}

export const defaultTypes = () => new Set(TYPES.filter(t => !SHORT_TYPES.has(t.key) && t.key !== WEAK_TYPE).map(t => t.key));

export function displayCategory(film, coverIds = null) {
    if (film.format === "unknown") return !coverIds?.has(film.id) && !RATING_PLATFORMS.some(key => Number.isFinite(film.ratings?.[key]?.value)) ? WEAK_TYPE : "Формат уточняется";
    if (film.format === "short" && !SHORT_TYPES.has(film.category)) return film.medium === "anime" || film.category === "OVA" ? "Аниме к/м" : film.medium === "animation" ? "Мультфильм к/м" : "Короткометражный фильм";
    return film.category;
}

export const norm = value => String(value ?? "").normalize("NFC").toLowerCase().replaceAll("ё", "е").normalize("NFD").replace(/([a-z])[\u0300-\u036f]+/g, "$1").normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const normalizedFilmSearch = new WeakMap;

function filmSearchText(film) {
    const source = film.searchText || film.sourceTitle || film.aliases?.join(" ") || film.title;
    const cached = normalizedFilmSearch.get(film);
    if (cached && cached.source === source) return cached.value;
    const value = norm(source);
    normalizedFilmSearch.set(film, {
        source: source,
        value: value
    });
    return value;
}

export function matchesSubject(film, subject = "space") {
    if (film.scope === "excluded") return false;
    if (film.scope === "universe-extra") return false;
    if (subject === "all") return film.scope === "space" || film.scope === "science-fiction";
    if (subject === "non-space") return film.scope === "science-fiction" && film.spaceClassification === "non-space";
    if (subject === "unknown") return film.scope === "science-fiction" && film.spaceClassification === "unknown";
    return film.scope === "space" || !film.scope || film.scope === "science-fiction" && [ "space-candidate", "space-confirmed" ].includes(film.spaceClassification);
}

export function filmDataSource(film) {
    const evidence = [ ...film.metadataSources || [], ...film.releaseSources || [], ...Array.isArray(film.identityEvidence) ? film.identityEvidence.map(e => e.source) : [], film.metadataEvidence?.source, film.metadataEvidence?.sourceUrl, film.formatEvidence?.sourceUrl, film.ratings?.imdb?.source, film.ratings?.kinopoisk?.source ].filter(x => typeof x === "string");
    if (film.posterEvidence?.imdb?.basis === "previously-cached-exact-imdb-id-and-title-year-match") evidence.push("IMDb");
    if (evidence.some(x => /(?:^|[./])imdb(?:ws)?\.(?:com|org)|^imdb$/i.test(x))) return "IMDb";
    if (evidence.some(x => /(?:^|[./])kinopoisk\.ru|^кинопоиск$/i.test(x))) return "Кинопоиск";
    if (evidence.some(x => /(?:^|[./])seasonvar\.ru|^seasonvar$/i.test(x))) return "Seasonvar";
    if (evidence.some(x => /(?:^|[./])wikidata\.org|^wikidata$/i.test(x))) return "Wikidata";
    if (evidence.some(x => /(?:^|[./])tvmaze\.com|^tvmaze$/i.test(x))) return "TVmaze";
    for (const value of evidence) try {
        const url = new URL(value);
        if ([ "https:", "http:" ].includes(url.protocol)) return url.hostname.replace(/^www\./, "");
    } catch {}
    if (film.scope === "space") return "Авторский список";
    return "Уточняется";
}

export function shortType(category) {
    return {
        "Фильм": "Фильм",
        "Короткометражный фильм": "Короткометражка",
        "Аниме к/м": "Короткое аниме",
        "Сериал": "Сериал",
        "ТВ-эпизод": "ТВ-выпуск",
        "Сериал ТВ": "Аниме-сериал",
        "Мультфильм п/м": "Мультфильм",
        "Мультфильм к/м": "Короткий мультфильм",
        "Мультсериал": "Мультсериал",
        "Аниме п/м": "Аниме",
        OVA: "OVA",
        "Театр": "Театр",
        "Формат уточняется": "Формат уточняется",
        "Неуточнённый без обложки и оценки": "Формат не уточнён"
    }[category] || category;
}

export function filterFilms(films, {types: types, from: from, to: to, query: query = "", onlyCovers: onlyCovers = false, onlyRatings: onlyRatings = false, ratingPlatforms: ratingPlatforms = RATING_PLATFORMS, ratingMatch: ratingMatch = "any", cursor: cursor = Infinity, medium: medium = "", country: country = "", genre: genre = "", preset: preset = "all", universe: universe = "", subject: subject = "space", includeUndated: includeUndated = false, coverIds: coverIds = null}) {
    const terms = norm(query).split(" ").filter(Boolean);
    const platforms = [ ...ratingPlatforms ].filter(p => RATING_PLATFORMS.includes(p));
    return films.filter(f => f.scope !== "excluded" && (universe ? (f.universeIds || []).includes(universe) : matchesSubject(f, subject)) && types.has(displayCategory(f, coverIds)) && (f.year == null ? includeUndated : f.year >= from && f.year <= Math.min(to, cursor)) && (!onlyCovers || coverIds?.has(f.id)) && (!onlyRatings || platforms.length > 0 && (ratingMatch === "all" ? platforms.every(p => Number.isFinite(f.ratings?.[p]?.value)) : platforms.some(p => Number.isFinite(f.ratings?.[p]?.value)))) && (!medium || f.medium === medium) && (!country || f.countries?.includes(country)) && (!genre || f.genres?.includes(genre)) && (preset !== "films" || [ "feature", "short" ].includes(f.format)) && (preset !== "series" || [ "series", "miniseries" ].includes(f.format)) && (preset !== "animation" || [ "animation", "anime" ].includes(f.medium)) && terms.every(term => filmSearchText(f).includes(term)));
}

export function filterFilmYearPartitions(films, options) {
    const result = {
        dated: [],
        undated: []
    };
    for (const film of filterFilms(films, {
        ...options,
        cursor: Infinity,
        includeUndated: true
    })) {
        if (options.continuity && options.universe && (film.memberships || []).find(m => m.universeId === options.universe)?.continuity !== options.continuity) continue;
        (film.year == null ? result.undated : result.dated).push(film);
    }
    return result;
}

export function storyOrderCoverage(films, universe, continuity = "") {
    let total = 0, ordered = 0;
    for (const film of films) {
        if (!film.universeIds?.includes(universe)) continue;
        const membership = (film.memberships || []).find(m => m.universeId === universe);
        if (continuity && membership?.continuity !== continuity) continue;
        total++;
        if (membership?.storyOrder != null || membership?.seasonOrders?.some(s => s.storyOrder != null)) ordered++;
    }
    return {
        total: total,
        ordered: ordered
    };
}

export const SORTS = [ [ "year-asc", "Год: сначала ранние" ], [ "year-desc", "Год: сначала новые" ], [ "imdb", "Оценка IMDb" ], [ "kinopoisk", "Оценка Кинопоиска" ], [ "votes", "Число оценок IMDb" ], [ "title", "Название: А–Я" ] ];

const catalogCollator = new Intl.Collator("ru");

export function sortFilms(films, sort = "year-asc", universe = "", order = "release") {
    const score = (f, key) => {
        const v = f.ratings?.[key]?.value;
        return Number.isFinite(v) ? v : -Infinity;
    };
    const membership = f => (f.memberships || []).find(m => m.universeId === universe);
    return [ ...films ].sort((a, b) => {
        if (universe && order !== "custom") {
            const ma = membership(a), mb = membership(b), x = ma?.[order === "story" ? "storyOrder" : "releaseOrder"], y = mb?.[order === "story" ? "storyOrder" : "releaseOrder"];
            if (x != null || y != null) {
                if (x == null) return 1;
                if (y == null) return -1;
                if (order === "story" && ma?.continuity !== mb?.continuity) return catalogCollator.compare(String(ma?.continuity || ""), String(mb?.continuity || ""));
                if (x !== y) return x - y;
            }
        }
        const yearAsc = (a.year == null) - (b.year == null) || (a.year ?? 0) - (b.year ?? 0), yearDesc = (a.year == null) - (b.year == null) || (b.year ?? 0) - (a.year ?? 0);
        let d = sort === "year-desc" ? yearDesc : sort === "title" ? catalogCollator.compare(a.title, b.title) : sort === "imdb" ? score(b, "imdb") - score(a, "imdb") : sort === "kinopoisk" ? score(b, "kinopoisk") - score(a, "kinopoisk") : sort === "votes" ? (b.ratings?.imdb?.votes ?? -1) - (a.ratings?.imdb?.votes ?? -1) : yearAsc;
        return (Number.isFinite(d) && d !== 0 ? d : !Number.isFinite(d) && !Number.isNaN(d) ? Math.sign(d) : 0) || yearAsc || catalogCollator.compare(a.title, b.title);
    });
}

export function filmLinks(film) {
    const query = `${film.originalTitle || film.title} ${film.year}`;
    const kinopoiskKind = [ "film", "series" ].includes(film.kinopoiskKind) ? film.kinopoiskKind : [ "series", "miniseries" ].includes(film.format) ? "series" : "film";
    return {
        kinopoisk: film.kinopoiskId ? `https://www.kinopoisk.ru/${kinopoiskKind}/${film.kinopoiskId}/` : null,
        imdb: film.imdbId ? `https://www.imdb.com/title/${film.imdbId}/` : null
    };
}

export function originalPosterUrl(film) {
    try {
        const url = new URL(film.posters?.original);
        if (film.posterEvidence?.original?.rejected || /no[-_]poster|no[-_]photo|placeholder/i.test(url.href)) return null;
        return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

export function posterSourceLabel(film, src) {
    try {
        const url = new URL(src), original = originalPosterUrl(film);
        const withoutDeviceCache = value => {
            const parsed = new URL(value);
            parsed.searchParams.delete("__space_cache");
            return parsed.href;
        };
        if (original && withoutDeviceCache(url.href) === withoutDeviceCache(original)) return film.posterAttribution?.source || "Источник постера";
        const host = url.hostname.toLowerCase();
        if (host === "m.media-amazon.com" || host.endsWith(".media-amazon.com") || host === "ssl-images-amazon.com" || host.endsWith(".ssl-images-amazon.com")) return "IMDb";
        if (host === "tvmaze.com" || host.endsWith(".tvmaze.com")) return "TVmaze";
        if (host === "metahub.space" || host.endsWith(".metahub.space")) return "MetaHub";
        if (host === "image.tmdb.org") return "TMDB";
        if (host === "kinopoisk.ru" || host.endsWith(".kinopoisk.ru") || host === "st.kp.yandex.net") return "Кинопоиск";
        if (host === "upload.wikimedia.org" || host === "thumb.wikimedia.org") return url.pathname.startsWith("/wikipedia/commons/") ? "Викисклад" : "Википедия";
    } catch {}
    return "Источник постера";
}

export function posterUrls(film, provider = "kinopoisk", size = 140) {
    const urls = [];
    const imdb = film.posters?.imdb?.replace(/\._V1_[^/]*\.jpg$/i, `._V1_QL75_UX${size}_.jpg`);
    const candidate = film.scope === "science-fiction" && film.identityStatus !== "needs-review" && /^\d{1,10}$/.test(film.kinopoiskId || "") ? `https://st.kp.yandex.net/images/film_iphone/iphone360_${film.kinopoiskId}.jpg` : null;
    const kp = film.posterEvidence?.kinopoisk?.rejected ? null : film.posters?.kinopoisk || candidate;
    const commonsStep = [ 20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840 ].find(value => value >= size) || 3840;
    const commons = film.posters?.commons?.replace(/\/\d+px-/, `/${commonsStep}px-`);
    const tmdbStep = [ 92, 154, 185, 342, 500, 780 ].find(value => value >= size) || 780;
    const tmdb = film.posters?.tmdb?.replace(/\/t\/p\/w\d+\//, `/t/p/w${tmdbStep}/`);
    const original = originalPosterUrl(film);
    const kpEvidence = film.posterEvidence?.kinopoisk;
    const verifiedKp = kp && film.posters?.kinopoisk === kp && kpEvidence?.source === kp && !kpEvidence.rejected ? kp : null;
    const preferred = original ? provider === "kinopoisk" ? [ verifiedKp, imdb, original, verifiedKp ? null : kp ] : [ imdb, verifiedKp, original, verifiedKp ? null : kp ] : provider === "kinopoisk" ? [ kp, imdb ] : [ imdb, kp ];
    for (const value of [ ...preferred, film.posters?.tvmaze, film.posters?.cinemeta, commons, tmdb ]) if (value && !/no[-_]poster|no[-_]photo|placeholder/i.test(value) && !urls.includes(value)) urls.push(value);
    return urls;
}

export function chooseProvider(preference, probe) {
    return preference === "auto" ? probe === "reachable" ? "kinopoisk" : "imdb" : preference;
}

export function safeYears(from, to, min, max) {
    from = Math.max(min, Math.min(max, Math.round(Number(from) || min)));
    to = Math.max(from, Math.min(max, Math.round(Number(to) || max)));
    return {
        from: from,
        to: to
    };
}