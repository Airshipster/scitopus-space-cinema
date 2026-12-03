"use strict";

const $ = selector => document.querySelector(selector);

const tr = (ru, en) => typeof window !== "undefined" && window.atlasT ? window.atlasT(ru, en) : ru;

const localText = value => typeof window !== "undefined" && window.atlasText ? window.atlasText(value) : String(value ?? "");

const escapeHtml = value => localText(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
}[char]));

const hasSize = ship => typeof ship.length === "number" && Number.isFinite(ship.length) && ship.length > 0;

const artworkClass = ship => ship.whiteMatte && ship.imageMedium ? "matte-white" : ship.darkMatte || ship.image.includes("fractalsponge.net") ? "matte-dark" : "";

function artworkMarkup(ship, alt = "", lazy = false) {
    const image = `<img src="${escapeHtml(ship.imageMedium || ship.image)}" class="${artworkClass(ship)}" alt="${escapeHtml(alt)}" ${lazy ? 'loading="lazy"' : ""} referrerpolicy="no-referrer">`;
    const b = ship.imageBounds;
    if (!b || ![ b.x, b.y, b.w, b.h, ship.imageWidth, ship.imageHeight ].every(Number.isFinite) || b.w <= 0 || b.h <= 0) return image;
    const style = `--art-ratio:${b.w}/${b.h};--art-width:${100 * ship.imageWidth / b.w}%;--art-x:${-100 * b.x / b.w}%;--art-y:${-100 * b.y / b.h}%`;
    return `<span class="bounded-art" style="${style}">${image}</span>`;
}

const formatSize = value => typeof value === "number" && Number.isFinite(value) && value > 0 ? `${new Intl.NumberFormat(tr("ru-RU", "en-US"), {
    maximumFractionDigits: 3
}).format(value)} ${tr("м", "m")}` : tr("Размер не указан", "Size unknown");

const formatShipSize = ship => `${ship.sizeApproximate && hasSize(ship) ? "≈ " : ""}${formatSize(ship.length)}`;

const aliases = {
    "Star Wars": "звездные войны звёздные войны стар варс",
    "Star Trek": "звездный путь звёздный путь стар трек",
    "Babylon 5": "вавилон 5 вавилон пять",
    Firefly: "светлячок серенити",
    Alien: "чужой чужие",
    "Battlestar Galactica": "звездный крейсер галактика звёздный крейсер галактика",
    "2001: A Space Odyssey": "космическая одиссея",
    "Starship Troopers": "звездный десант звёздный десант",
    "Space: 1999": "космос 1999",
    LEXX: "лексс",
    Farscape: "на краю вселенной",
    Halo: "хало хейло",
    "Mass Effect": "масс эффект",
    Homeworld: "хоумворлд хомворлд",
    StarCraft: "старкрафт стар крафт",
    "Elite Dangerous": "элит дейнджерес элита",
    "Sins of a Solar Empire": "синс оф э солар эмпайр грехи солнечной империи",
    "Doctor Who": "доктор кто тардис",
    Gundam: "гандам гандама"
};

const gameUniverses = new Set([ "EVE Online", "Elite Dangerous", "Halo", "Crysis", "FreeSpace", "Warhammer 40,000", "Mass Effect", "Homeworld", "StarCraft", "Sins of a Solar Empire", "No Man's Sky" ]);

const screenUniverses = new Set([ "Star Trek", "Star Wars", "Babylon 5", "Stargate", "Battlestar Galactica", "The Expanse", "Farscape", "Firefly", "Macross", "Robotech", "Alien", "2001: A Space Odyssey", "Andromeda", "Doctor Who", "Event Horizon", "Forbidden Planet", "Independence Day", "Jupiter Ascending", "LEXX", "Silent Running", "Space: 1999", "Space: Above and Beyond", "Starship Troopers", "The Last Starfighter", "Titan A.E.", "V", "Close Encounters" ]);

function mediaMatches(ship, media) {
    if (!media) return true;
    if (Array.isArray(ship.media)) return ship.media.includes(media);
    return media === "game" ? gameUniverses.has(ship.universe) : media === "screen" && screenUniverses.has(ship.universe);
}

const el = {
    grid: $("#grid"),
    search: $("#search"),
    universe: $("#universe"),
    size: $("#size"),
    sort: $("#sort"),
    sizeRange: $("#sizeRange"),
    sizeMin: $("#sizeMin"),
    sizeMax: $("#sizeMax"),
    media: $("#media"),
    graphConflicts: $("#graphConflicts"),
    graphReset: $("#graphReset"),
    posterResetHost: $("#posterResetHost"),
    graphResetHost: $("#graphResetHost"),
    toolbarResetHost: $("#toolbarResetHost"),
    poster: $("#poster"),
    posterViewport: $("#posterViewport"),
    compare: $("#comparison"),
    drawer: $("#drawer"),
    drawerBody: $("#drawerBody"),
    scrim: $("#scrim"),
    toast: $("#toast")
};

let ships = [], byId = new Map, selected = [], activeId = null, lastFocus = null, toastTimer, view = "poster", filtered = [], spacePoster, atlasGraph;

let linkReady = false, linkRestoring = false, linkTimer, graphSizeChoice = "readable", lastMapCamera = null, lastGraphCamera = null;

let factionsById = new Map, factionByShip = new Map, secondaryFactionsByShip = new Map, factionOppositions = [], factionAlliances = [], shipCooperations = [], catalogEvents = [];

const hasDisagreement = ship => new Set(ship.lengths.map(v => Number(v.value))).size > 1;

const link = (url, label) => `<a class="inline" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(label)} </a>`;

function mapCameraForLink() {
    if (!spacePoster || el.posterViewport.hidden) return lastMapCamera;
    if (!spacePoster.interacted || !spacePoster.fitScale || !spacePoster.boardWidth || !spacePoster.boardHeight) return null;
    const p = spacePoster, zoom = Math.min(30, Math.max(1, p.scale / p.fitScale));
    return [ zoom, Math.max(0, Math.min(1, (p.viewport.clientWidth / 2 - p.x) / p.scale / p.boardWidth)), Math.max(0, Math.min(1, (p.usableHeight() / 2 - p.y) / p.scale / p.boardHeight)) ];
}

function graphCameraForLink() {
    if (atlasGraph?.linkCamera) return atlasGraph.linkCamera;
    if (!atlasGraph?.active || !atlasGraph.graph) return lastGraphCamera;
    const camera = atlasGraph.graph.camera()?.position, target = atlasGraph.graph.controls()?.target;
    const values = [ camera?.x, camera?.y, camera?.z, target?.x, target?.y, target?.z ];
    return values.every(Number.isFinite) && Math.hypot(values[0] - values[3], values[1] - values[4], values[2] - values[5]) > .01 ? values : lastGraphCamera;
}

function scheduleLink() {
    if (!linkReady || linkRestoring) return;
    clearTimeout(linkTimer);
    linkTimer = setTimeout(() => {
        lastMapCamera = mapCameraForLink();
        lastGraphCamera = graphCameraForLink();
        const hash = StarshipLinks.format({
            view: view,
            q: el.search.value.trim(),
            universe: el.universe.value,
            media: el.media.value,
            size: el.size.value,
            min: el.sizeMin.value,
            max: el.sizeMax.value,
            sort: el.sort.value,
            map: spacePoster?.mode || "readable",
            graphSize: graphSizeChoice,
            conflicts: el.graphConflicts.checked,
            allies: $("#graphAlliances").checked,
            rivals: $("#graphOppositions").checked,
            links: $("#graphMembership").checked,
            motion: $("#graphMotion").dataset.linkExplicit ? $("#graphMotion").checked : null,
            lang: window.atlasLanguage?.() || "ru",
            ship: activeId || "",
            compare: selected,
            mapCamera: lastMapCamera,
            camera: lastGraphCamera
        });
        history.replaceState(null, "", location.pathname + location.search + (hash ? "#" + hash : ""));
    }, 300);
}

function applyMapCamera(camera) {
    const p = spacePoster;
    if (!camera || !p || el.posterViewport.hidden || !p.fitScale) return;
    p.scale = p.fitScale * camera[0];
    p.interacted = true;
    p.x = p.viewport.clientWidth / 2 - camera[1] * p.boardWidth * p.scale;
    p.y = p.usableHeight() / 2 - camera[2] * p.boardHeight * p.scale;
    p.apply();
}

function restoreLink() {
    if (!linkReady) return;
    clearTimeout(linkTimer);
    linkRestoring = true;
    try {
        const s = StarshipLinks.parse(location.hash);
        if (atlasGraph?.active) atlasGraph.deactivate();
        el.search.value = s.q;
        el.universe.value = s.universe;
        el.media.value = s.media;
        el.size.value = s.size;
        el.sizeMin.value = s.min;
        el.sizeMax.value = s.max;
        el.sort.value = s.sort;
        el.graphConflicts.checked = s.conflicts;
        $("#graphAlliances").checked = s.allies;
        $("#graphOppositions").checked = s.rivals;
        $("#graphMembership").checked = s.links;
        if (s.motion !== null) {
            $("#graphMotion").checked = s.motion;
            $("#graphMotion").dataset.linkExplicit = "1";
        } else {
            delete $("#graphMotion").dataset.linkExplicit;
            $("#graphMotion").checked = atlasGraph?.defaultMotion ?? !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        }
        graphSizeChoice = s.graphSize;
        lastMapCamera = s.mapCamera;
        lastGraphCamera = s.camera;
        selected = s.compare.filter(id => byId.has(id) && hasSize(byId.get(id)));
        if (s.lang && window.atlasLanguage?.() !== s.lang) window.setAtlasLanguage(s.lang);
        updateComparison();
        renderGrid();
        if (spacePoster.mode !== s.map) spacePoster.setMode(s.map);
        changeView(s.view);
        if (s.view === "poster") applyMapCamera(s.mapCamera);
        if (atlasGraph) {
            atlasGraph.setSizeMode(s.graphSize);
            atlasGraph.updateLinks();
            atlasGraph.updateMotion();
            atlasGraph.linkCamera = s.camera;
        }
        if (s.ship && byId.has(s.ship)) openDrawer(s.ship); else if (activeId) closeDrawer();
    } finally {
        linkRestoring = false;
    }
}

function notify(message) {
    el.toast.textContent = message;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 3e3);
}

function imageFallbacks(container) {
    container.querySelectorAll("img").forEach(img => img.addEventListener("error", () => img.classList.add("img-failed"), {
        once: true
    }));
}

function updateComparison() {
    const chosen = selected.map(id => byId.get(id)).filter(s => s && hasSize(s));
    if (!chosen.length) {
        el.compare.innerHTML = `<div class="compare-empty">${tr("Выберите корабли в коллекции ниже.", "Select ships from the catalogue.")}</div>`;
        $("#compareScale").textContent = "—";
        return;
    }
    const max = Math.max(...chosen.map(s => s.length));
    el.compare.innerHTML = chosen.map(s => `<div class="compare-row">\n    <span class="compare-name" title="${escapeHtml(s.name)}">${escapeHtml(s.name)}</span>\n    <div class="compare-track" role="img" aria-label="${escapeHtml(s.name)}: ${formatShipSize(s)}"><div class="compare-picture" style="width:${100 * s.length / max * (Number.isFinite(s.imagePhysicalRatio) && s.imagePhysicalRatio > 0 ? s.imagePhysicalRatio : s.imageAxis === "height" ? s.imageRatio : 1)}%">${artworkMarkup(s)}</div><div class="compare-bar" style="width:${100 * s.length / max}%"></div></div>\n    <span class="compare-value">${formatShipSize(s)}</span>\n    <button class="remove-compare" data-remove="${escapeHtml(s.id)}" aria-label="${tr("Убрать из сравнения", "Remove from comparison")}: ${escapeHtml(s.name)}">×</button>\n  </div>`).join("");
    imageFallbacks(el.compare);
    $("#compareScale").textContent = `${tr("ПОЛНАЯ ШКАЛА", "FULL SCALE")}: ${formatSize(max)}`;
}

function renderGrid(options = {}) {
    const q = el.search.value.trim().toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
    const universe = el.universe.value, size = el.size.value, order = el.sort.value, media = el.media.value;
    updateResetButton();
    el.sizeRange.hidden = size !== "custom";
    const min = el.sizeMin.value.trim() === "" ? null : Number(el.sizeMin.value);
    const max = el.sizeMax.value.trim() === "" ? null : Number(el.sizeMax.value);
    const result = ships.filter(s => {
        const additional = (secondaryFactionsByShip.get(s.id) || []).map(f => `${f.name} ${localText(f.name)}`).join(" ");
        const haystack = `${s.name} ${s.universe} ${s.origin} ${factionByShip.get(s.id)?.name || ""} ${additional} ${aliases[s.universe] || ""} ${s.note || ""} ${s.gallery.map(g => g.label).join(" ")} ${localText(s.origin)} ${localText(factionByShip.get(s.id)?.name || "")} ${localText(s.universe)}`.toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
        if (q && !haystack.includes(q)) return false;
        if (universe && s.universe !== universe) return false;
        if (!mediaMatches(s, media)) return false;
        if (size === "unknown" && hasSize(s)) return false;
        if (size && size !== "unknown" && !hasSize(s)) return false;
        if (size === "small" && s.length >= 100) return false;
        if (size === "medium" && (s.length < 100 || s.length >= 1e3)) return false;
        if (size === "large" && (s.length < 1e3 || s.length >= 1e4)) return false;
        if (size === "huge" && (s.length < 1e4 || s.length >= 1e5)) return false;
        if (size === "giant" && s.length < 1e5) return false;
        if (size === "custom" && (Number.isFinite(min) && s.length < min || Number.isFinite(max) && s.length > max)) return false;
        return true;
    });
    result.sort((a, b) => order === "name" ? a.name.localeCompare(b.name) : hasSize(a) !== hasSize(b) ? hasSize(a) ? -1 : 1 : !hasSize(a) ? a.name.localeCompare(b.name) : order === "small" ? a.length - b.length : b.length - a.length);
    filtered = result;
    $("#visibleCount").textContent = tr(`Показано ${result.length} из ${ships.length}`, `Showing ${result.length} of ${ships.length}`);
    $("#empty").hidden = result.length > 0 || view === "compare" || view === "graph";
    if (view === "poster") el.posterViewport.hidden = result.length === 0;
    if (view === "poster") {
        if (result.length) renderPoster(); else if (spacePoster) {
            spacePoster.key = "";
            el.poster.replaceChildren();
        }
        el.grid.innerHTML = "";
        return;
    }
    if (view === "compare") {
        el.grid.innerHTML = "";
        return;
    }
    if (view === "graph") {
        if (atlasGraph) atlasGraph.setShips(result, {
            preserveCamera: options?.preserveCamera === true
        });
        el.grid.innerHTML = "";
        return;
    }
    el.grid.innerHTML = result.map(s => `<article class="ship">\n    <button class="ship-main" data-open="${escapeHtml(s.id)}" aria-label="${tr("Открыть", "Open")} ${escapeHtml(s.name)}, ${escapeHtml(s.origin)}, ${formatShipSize(s)}">\n      <div class="visual">${artworkMarkup(s, "", true)}<span class="tip">${escapeHtml(s.name)} · ${escapeHtml(s.origin)} · ${formatShipSize(s)}</span></div>\n      <div class="ship-details"><div class="ship-universe">${escapeHtml(s.universe)}</div><div class="ship-name">${escapeHtml(s.name)}</div></div>\n    </button>\n    <div class="ship-footer"><span>${hasSize(s) ? s.dimension === "diameter" ? tr("Диаметр · ", "Diameter · ") : s.dimension === "height" ? tr("Высота · ", "Height · ") : s.dimension === "width" ? tr("Ширина · ", "Width · ") : s.dimension === "span" ? tr("Размах · ", "Wingspan · ") : s.dimension === "extent" ? tr("Габарит · ", "Extent · ") : tr("Длина · ", "Length · ") : ""}<strong>${formatShipSize(s)}</strong></span><button class="add ${selected.includes(s.id) ? "selected" : ""}" data-add="${escapeHtml(s.id)}" ${hasSize(s) ? "" : "disabled"} aria-label="${selected.includes(s.id) ? tr("Убрать из сравнения", "Remove from comparison") : tr("Добавить к сравнению", "Add to comparison")}: ${escapeHtml(s.name)}" title="${hasSize(s) ? selected.includes(s.id) ? tr("Убрать из сравнения", "Remove from comparison") : tr("Добавить к сравнению", "Add to comparison") : tr("Размер пока неизвестен", "Size unknown")}">${selected.includes(s.id) ? "✓" : "+"}</button></div>\n  </article>`).join("");
    imageFallbacks(el.grid);
}

function renderPoster() {
    if (spacePoster) spacePoster.setShips(filtered);
}

function updateResetButton() {
    el.graphReset.disabled = !(el.search.value.trim() || el.universe.value || el.size.value || el.media.value || view === "graph" && el.graphConflicts.checked);
}

function resetFilters() {
    const hadGraphFilter = view === "graph" && el.graphConflicts.checked;
    el.search.value = "";
    el.universe.value = "";
    el.size.value = "";
    el.sizeMin.value = "";
    el.sizeMax.value = "";
    el.media.value = "";
    if (view === "graph") el.graphConflicts.checked = false;
    renderGrid({
        preserveCamera: true
    });
    if (hadGraphFilter && view === "graph") atlasGraph?.scheduleDraw({
        preserveCamera: true
    });
}

function placeResetButton() {
    const host = view === "poster" ? el.posterResetHost : view === "graph" ? el.graphResetHost : el.toolbarResetHost;
    host.append(el.graphReset);
    el.toolbarResetHost.hidden = view === "poster" || view === "graph";
}

function changeView(next) {
    if (!linkRestoring && view === "poster") lastMapCamera = mapCameraForLink();
    if (!linkRestoring && view === "graph") lastGraphCamera = graphCameraForLink();
    view = next;
    const isPoster = next === "poster", isCards = next === "cards", isCompare = next === "compare", isGraph = next === "graph";
    placeResetButton();
    document.body.dataset.view = next;
    el.posterViewport.hidden = !isPoster;
    el.grid.hidden = !isCards;
    $("#posterHint").hidden = !isPoster;
    $("#compareSection").hidden = !isCompare;
    $("#graphSection").hidden = !isGraph;
    $("#sortControl").hidden = !isCards;
    for (const [id, on] of [ [ "posterView", isPoster ], [ "graphView", isGraph ], [ "cardsView", isCards ], [ "compareView", isCompare ] ]) {
        $("#" + id).classList.toggle("active", on);
        $("#" + id).setAttribute("aria-pressed", String(on));
    }
    if (isGraph) {
        if (!atlasGraph) {
            atlasGraph = new AtlasGraph({
                canvas: $("#graphCanvas"),
                status: $("#graphStatus"),
                stats: $("#graphStats"),
                info: $("#graphInfo"),
                onShip: openDrawer,
                onUniverse: name => {
                    el.universe.value = name;
                    el.universe.dispatchEvent(new Event("change"));
                }
            });
            atlasGraph.setSizeMode(graphSizeChoice);
        }
        atlasGraph.linkCamera = lastGraphCamera;
        atlasGraph.activate(filtered);
    } else atlasGraph?.deactivate();
    if (isPoster && spacePoster) spacePoster.key = "";
    renderGrid();
    if (isPoster) applyMapCamera(lastMapCamera);
    scheduleLink();
}

function toggleCompare(id) {
    const ship = byId.get(id);
    if (!ship) return;
    if (!hasSize(ship)) {
        notify(tr("Для сравнения сначала нужен подтверждённый размер.", "A known size is needed for comparison."));
        return;
    }
    const focusWasInDrawer = el.drawer.contains(document.activeElement);
    if (selected.includes(id)) selected = selected.filter(x => x !== id); else if (selected.length < 4) {
        selected.push(id);
        notify(tr(`${ship.name} добавлен к сравнению`, `${ship.name} added to comparison`));
    } else {
        notify(tr("В сравнении уже четыре объекта. Уберите один, чтобы добавить другой.", "Four objects are already selected. Remove one to add another."));
        return;
    }
    updateComparison();
    renderGrid();
    scheduleLink();
    if (activeId) {
        renderDrawer(byId.get(activeId));
        if (focusWasInDrawer) el.drawerBody.querySelector("[data-drawer-add]")?.focus();
    } else document.querySelector(`[data-add="${CSS.escape(id)}"]`)?.focus();
}

function renderDrawer(s) {
    if (!s) return;
    const faction = factionByShip.get(s.id), relatedEvents = catalogEvents.filter(e => e.source === s.id || e.target === s.id);
    const secondary = secondaryFactionsByShip.get(s.id) || [];
    const sideIds = new Set([ ...faction ? [ faction.id ] : [], ...secondary.map(f => f.id) ]);
    const rivals = factionOppositions.filter(o => sideIds.has(o.source) || sideIds.has(o.target));
    const allies = factionAlliances.filter(o => sideIds.has(o.source) || sideIds.has(o.target));
    const together = shipCooperations.filter(e => e.source === s.id || e.target === s.id);
    const factionHtml = faction ? `<p><strong>${tr("Принадлежность", "Affiliation")}: ${escapeHtml(faction.name)} · ${escapeHtml(faction.universe)}</strong> · ${link(faction.memberSources?.[s.id] || faction.url, tr("источник", "source"))}<br>${escapeHtml(faction.note)}</p>` : `<p>${tr("Принадлежность пока не определена.", "Affiliation has not yet been established.")}</p>`;
    const secondaryHtml = secondary.length ? `<p><strong>${tr("Также использовали", "Also operated by")}:</strong> ${secondary.map(f => `${escapeHtml(f.name)} · ${link(f.relatedMemberSources?.[s.id] || f.url, tr("источник", "source"))}`).join("; ")}</p>` : "";
    const battlesHtml = relatedEvents.length ? `<details class="drawer-events"><summary>${tr("Известные события", "Known events")}: ${relatedEvents.length}</summary><ul>${relatedEvents.map(e => `<li>${link(e.url, e.title)} · ${escapeHtml(e.work)}${e.directed === false ? tr(" (участие в одном эпизоде)", " (participated in the same episode)") : ""}</li>`).join("")}</ul></details>` : "";
    const rivalsHtml = rivals.length ? `<details class="drawer-events"><summary>${tr("Противостояния стороны", "Opposing sides")}: ${rivals.length}</summary><p>${tr("Стороны противостояли друг другу в указанную эпоху. Принадлежность к стороне не подтверждает участие этого корабля в каждой битве.", "These sides opposed each other during the stated period. Affiliation alone does not establish that this ship took part in every battle.")}</p><ul>${rivals.map(o => `<li>${escapeHtml(factionsById.get(sideIds.has(o.source) ? o.target : o.source)?.name || "")}: ${link(o.url, o.work)}</li>`).join("")}</ul></details>` : "";
    const alliesHtml = allies.length ? `<details class="drawer-events"><summary>${tr("Союзники стороны", "Allied sides")}: ${allies.length}</summary><p>${tr("Союзы относятся к указанным событиям и эпохам; принадлежность конкретного корабля может отличаться.", "Alliances apply to the stated events and periods; individual ships may have different affiliations.")}</p><ul>${allies.map(o => `<li>${escapeHtml(factionsById.get(sideIds.has(o.source) ? o.target : o.source)?.name || "")}: ${link(o.url, o.work)}</li>`).join("")}</ul></details>` : "";
    const togetherHtml = together.length ? `<details class="drawer-events"><summary>${tr("Совместные действия", "Cooperation")}: ${together.length}</summary><ul>${together.map(e => `<li>${link(e.url, e.title)} · ${escapeHtml(e.work)}</li>`).join("")}</ul></details>` : "";
    const galleryPages = [ ...new Map(s.gallery.filter(g => g.sourcePage).map(g => [ g.sourcePage, [ g.sourceTitle || g.sourcePage, g.sourceAuthor || "" ] ])).entries() ];
    const gallery = s.gallery.length ? `<h3>${s.galleryTitle ? escapeHtml(s.galleryTitle) : tr("Другие ракурсы", "Other views")}</h3><p>${tr("Нажмите, чтобы открыть изображение или страницу источника.", "Select an image to open it or its source page.")}</p>${s.gallerySource ? `<p>${tr("Страница галереи", "Gallery page")}: ${link(s.gallerySource.url, s.gallerySource.name)}. ${tr("Источник каждого изображения указан в подписи.", "Each image is credited in its caption.")}</p>` : ""}<div class="gallery">${s.gallery.map(g => `<a href="${escapeHtml(g.url)}" target="_blank" rel="noreferrer" title="${g.urlIsSourcePage ? tr("Открыть страницу источника", "Open source page") : tr("Открыть изображение", "Open image")}">${g.thumb ? `<img src="${escapeHtml(g.thumb)}" class="${g.thumb.startsWith("assets/eas/batch/thumb/") || g.thumb.startsWith("assets/eas/ships/") || g.thumb.includes("fractalsponge.net") ? "matte-dark" : ""}" loading="lazy" alt="${escapeHtml(g.label)}" referrerpolicy="no-referrer">` : ""}<span>${escapeHtml(g.label)} </span></a>`).join("")}</div>${galleryPages.length ? `<details><summary>${tr("Страницы дополнительных изображений", "Additional image sources")}</summary><ul>${galleryPages.map(([url, [title, author]]) => `<li>${link(url, localText(title) + (author ? " · " + localText(author) : ""))}</li>`).join("")}</ul></details>` : ""}` : "";
    const bounds = (s.sizeBounds || []).filter(b => [ "<", ">" ].includes(b.operator) && Number.isFinite(b.value) && b.value > 0);
    const explanation = hasDisagreement(s) ? `<p class="drawer-note">${hasSize(s) ? tr("Источники указывают разные значения. На шкале используется размер, показанный в карточке; оценки или модификации могут различаться.", "Sources give different values. The scale uses the size shown on this card; estimates or variants may differ.") : tr("Источники указывают разные значения. Размер не выбран: объект не показан на карте в масштабе.", "Sources give different values. No size has been chosen, so this object is excluded from the to-scale map.")}</p>` : "";
    el.drawerBody.innerHTML = `<div class="drawer-visual">${artworkMarkup(s, s.name)}</div>\n    <div class="drawer-universe">${escapeHtml(s.universe)}</div><h2 id="drawerTitle">${escapeHtml(s.name)}</h2><div class="origin">${escapeHtml(s.origin)}</div>\n    ${factionHtml}${secondaryHtml}${battlesHtml}${togetherHtml}${alliesHtml}${rivalsHtml}\n    ${s.description ? `<p>${escapeHtml(s.description)} ${link(s.descriptionSource, tr("Подробнее", "Read more"))}</p>` : ""}\n    ${s.originalDescription ? `<details class="drawer-events"><summary>${tr("Оригинал описания игры", "Original in-game description")}</summary><p>${escapeHtml(s.originalDescription)}</p></details>` : ""}\n    <div class="detail-stats"><div><small>${s.dimension === "diameter" ? tr("Диаметр", "Diameter") : s.dimension === "height" ? tr("Высота", "Height") : s.dimension === "width" ? tr("Ширина", "Width") : s.dimension === "span" ? tr("Размах", "Wingspan") : s.dimension === "extent" ? tr("Максимальный габарит", "Maximum extent") : tr("Длина", "Length")}</small><strong>${formatShipSize(s)}</strong></div><div><small>${tr("Источников размера", "Size sources")}</small><strong>${s.lengths.length + bounds.length}</strong></div></div>\n    <p>${escapeHtml(s.view)}.${s.artist ? ` ${tr("Автор изображения", "Image credit")}: ${escapeHtml(s.artist)}.${s.creditSource ? " " + link(s.creditSource, tr("Указание автора", "Artist credit")) : ""}` : ""}</p>\n    <h3>${tr("Размеры в источниках", "Sizes in the sources")}</h3>${s.lengths.length || bounds.length ? `<ul class="length-list">${s.lengths.map(l => `<li><span>${link(l.url, l.source)}</span><strong>${l.approximate ? "≈ " : ""}${formatSize(l.value)}</strong></li>`).join("")}${bounds.map(b => `<li><span>${link(b.url, b.source)}</span><strong>${b.operator === "<" ? "&lt;" : "&gt;"} ${formatSize(b.value)}</strong></li>`).join("")}</ul>` : `<p>${tr("Численный размер не указан. Корабль доступен в читаемом виде карты.", "No numerical size is specified. The ship remains available in readable view.")}</p>`}${explanation}\n    ${s.note ? `<p class="drawer-note">${escapeHtml(s.note)}</p>` : ""}\n    ${gallery}<h3>${tr("Происхождение изображения", "Image provenance")}</h3><p>${escapeHtml(s.provenance)}</p><p>${link(s.imageSource, s.imageSourceName)}${s.modelSource ? " · " + link(s.modelSource.url, tr("Открыть исходную 3D-модель", "Open source 3D model")) : s.imageOriginal ? " · " + link(s.imageOriginal, tr("Открыть оригинал изображения", "Open original image")) : ""}${s.artLicense ? " · " + link(s.artLicense.url, s.artLicense.name) : ""}</p>\n    <button class="drawer-compare" data-drawer-add="${escapeHtml(s.id)}" ${hasSize(s) ? "" : "disabled"}>${!hasSize(s) ? tr("Для сравнения нужен размер", "A size is needed to compare") : selected.includes(s.id) ? tr("✓ В сравнении · убрать", "✓ Comparing · remove") : tr("＋ Добавить к сравнению", "＋ Add to comparison")}</button>`;
    imageFallbacks(el.drawerBody);
    if (/^https?:\/\//i.test(s.imageOriginal || "")) {
        const displayed = el.drawerBody.querySelector(".drawer-visual img"), original = new Image;
        original.referrerPolicy = "no-referrer";
        original.onload = () => {
            if (displayed && activeId === s.id && displayed.isConnected) displayed.src = s.imageOriginal;
        };
        original.src = s.imageOriginal;
    }
}

function openDrawer(id) {
    const s = byId.get(id);
    if (!s) return;
    $(".about-menu").open = false;
    lastFocus = document.activeElement;
    activeId = id;
    renderDrawer(s);
    el.drawer.classList.add("open");
    el.drawer.setAttribute("aria-hidden", "false");
    el.scrim.hidden = false;
    el.drawer.scrollTop = 0;
    $("#closeDrawer").focus();
    scheduleLink();
}

function closeDrawer() {
    const closingId = activeId;
    activeId = null;
    el.drawer.classList.remove("open");
    el.drawer.setAttribute("aria-hidden", "true");
    el.scrim.hidden = true;
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); else if (closingId) document.querySelector(`[data-open="${CSS.escape(closingId)}"]`)?.focus();
    scheduleLink();
}

document.addEventListener("click", event => {
    if ($(".about-menu").open && !event.target.closest(".about-menu")) $(".about-menu").open = false;
    const open = event.target.closest("[data-open]"), add = event.target.closest("[data-add]"), remove = event.target.closest("[data-remove]"), drawerAdd = event.target.closest("[data-drawer-add]");
    if (open) openDrawer(open.dataset.open);
    if (add) toggleCompare(add.dataset.add);
    if (remove) toggleCompare(remove.dataset.remove);
    if (drawerAdd) toggleCompare(drawerAdd.dataset.drawerAdd);
});

$("#closeDrawer").addEventListener("click", closeDrawer);

$("#posterView").addEventListener("click", () => changeView("poster"));

$("#graphView").addEventListener("click", () => changeView("graph"));

$("#cardsView").addEventListener("click", () => changeView("cards"));

$("#compareView").addEventListener("click", () => changeView("compare"));

el.scrim.addEventListener("click", closeDrawer);

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && activeId) closeDrawer();
    if (event.key === "/" && ![ "INPUT", "TEXTAREA", "SELECT" ].includes(document.activeElement.tagName)) {
        event.preventDefault();
        el.search.focus();
    }
});

[ el.search, el.universe, el.size, el.sort, el.media ].forEach(node => node.addEventListener(node === el.search ? "input" : "change", () => {
    renderGrid();
    scheduleLink();
}));

[ el.sizeMin, el.sizeMax ].forEach(node => node.addEventListener("input", () => {
    renderGrid();
    scheduleLink();
}));

el.graphReset.addEventListener("click", resetFilters);

el.graphReset.addEventListener("click", scheduleLink);

el.graphConflicts.addEventListener("change", updateResetButton);

for (const id of [ "graphConflicts", "graphAlliances", "graphOppositions", "graphMembership", "graphMotion" ]) $("#" + id).addEventListener("change", () => {
    if (id === "graphMotion") $("#graphMotion").dataset.linkExplicit = "1";
    scheduleLink();
});

for (const [id, mode] of [ [ "graphSizeReadable", "readable" ], [ "graphSizeLinear", "linear" ] ]) $("#" + id).addEventListener("click", () => {
    graphSizeChoice = mode;
    scheduleLink();
});

for (const id of [ "readableMode", "trueScaleMode", "zoomIn", "zoomOut", "fitPoster" ]) $("#" + id).addEventListener("click", scheduleLink);

for (const event of [ "wheel", "pointerup", "keydown" ]) el.posterViewport.addEventListener(event, scheduleLink, {
    passive: true
});

window.addEventListener("starship-graph-camera", scheduleLink);

window.addEventListener("hashchange", restoreLink);

placeResetButton();

if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("atlas-language-change", () => {
    for (const option of el.universe.querySelectorAll("option")) if (option.value) option.textContent = localText(option.value);
    updateComparison();
    renderGrid();
    if (activeId) renderDrawer(byId.get(activeId));
    if (spacePoster && !el.posterViewport.hidden) spacePoster.layout(!spacePoster.interacted);
    atlasGraph?.refreshLanguage();
    scheduleLink();
});

Promise.all([ fetch("data/ships.json", {
    cache: "no-store"
}).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}), fetch("data/factions.json", {
    cache: "no-store"
}).then(r => r.ok ? r.json() : {
    factions: [],
    oppositions: []
}).catch(() => ({
    factions: [],
    oppositions: []
})), fetch("data/relations.json", {
    cache: "no-store"
}).then(r => r.ok ? r.json() : {
    events: []
}).catch(() => ({
    events: []
})), fetch("data/poster-atlas.json", {
    cache: "no-store"
}).then(r => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
}) ]).then(([data, factionsData, eventsData, posterAtlas]) => {
    factionsById = new Map(factionsData.factions.map(f => [ f.id, f ]));
    factionOppositions = factionsData.oppositions;
    factionAlliances = factionsData.alliances || [];
    shipCooperations = factionsData.cooperations || [];
    catalogEvents = eventsData.events;
    for (const faction of factionsData.factions) {
        for (const id of faction.members) if (!factionByShip.has(id)) factionByShip.set(id, faction);
        for (const id of faction.relatedMembers || []) {
            if (!secondaryFactionsByShip.has(id)) secondaryFactionsByShip.set(id, []);
            secondaryFactionsByShip.get(id).push(faction);
        }
    }
    ships = data.ships;
    byId = new Map(ships.map(s => [ s.id, s ]));
    selected = [ "star-wars-inexpugnable-class-tactical-command-ship", "star-trek-galaxy-class", "firefly-serenity" ].filter(id => byId.has(id));
    $("#totalCount").textContent = ships.length;
    [ ...new Set(ships.map(s => s.universe)) ].sort((a, b) => a.localeCompare(b)).forEach(name => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = localText(name);
        el.universe.append(option);
    });
    spacePoster = new SpacePoster(el.posterViewport, el.poster, $("#spaceTooltip"), $("#spaceStatus"), $("#zoomValue"), posterAtlas);
    updateComparison();
    linkReady = true;
    restoreLink();
}).catch(() => {
    el.grid.innerHTML = `<div class="empty">${tr("Не удалось загрузить каталог. Откройте страницу через локальный сервер, а не напрямую из файла.", "Could not load the catalogue. Open it through the local server rather than directly from a file.")}</div>`;
});