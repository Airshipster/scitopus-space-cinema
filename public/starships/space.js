"use strict";

const posterTr = (ru, en) => typeof window !== "undefined" && window.atlasT ? window.atlasT(ru, en) : ru;

const posterText = value => typeof window !== "undefined" && window.atlasText ? window.atlasText(value) : String(value ?? "");

const posterHasSize = s => typeof s.length === "number" && Number.isFinite(s.length) && s.length > 0;

function posterShelves(items, width, spread = false) {
    const rows = [];
    for (const item of [ ...items ].sort((a, b) => b.h - a.h || b.w - a.w || a.s.id.localeCompare(b.s.id))) {
        let best = null;
        for (const row of rows) if (item.h <= row.h && item.w <= width - row.used && (!best || width - row.used - item.w < width - best.used - item.w)) best = row;
        if (!best) {
            best = {
                y: rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : 0,
                h: item.h,
                used: 0,
                items: []
            };
            rows.push(best);
        }
        best.items.push(item);
        best.used += item.w;
    }
    const placed = [];
    for (const row of rows) {
        const gap = spread ? (width - row.used) / (row.items.length + 1) : 0;
        let x = gap;
        for (const item of row.items) {
            placed.push({
                ...item,
                x: x,
                y: row.y + (row.h - item.h) / 2,
                rowY: row.y
            });
            x += item.w + gap;
        }
    }
    return {
        placed: placed,
        height: rows.length ? rows[rows.length - 1].y + rows[rows.length - 1].h : 0
    };
}

function posterOrderedShelves(items, width, spread = true) {
    const rows = [];
    for (const item of [ ...items ].sort((a, b) => (posterHasSize(b.s) ? b.s.length : -1) - (posterHasSize(a.s) ? a.s.length : -1) || b.h - a.h || a.s.id.localeCompare(b.s.id))) {
        let row = rows[rows.length - 1];
        if (!row || row.used + item.w > width) {
            row = {
                used: 0,
                h: 0,
                items: []
            };
            rows.push(row);
        }
        row.items.push(item);
        row.used += item.w;
        row.h = Math.max(row.h, item.h);
    }
    const placed = [];
    let y = 0;
    for (const row of rows) {
        const rowY = y, gap = spread ? (width - row.used) / (row.items.length + 1) : 0;
        let x = gap;
        for (const item of row.items) {
            placed.push({
                ...item,
                x: x,
                y: rowY + (row.h - item.h) / 2,
                rowY: rowY
            });
            x += item.w + gap;
        }
        y += row.h;
    }
    return {
        placed: placed,
        height: y
    };
}

function posterPack(items, aspect, mode, imageRatios = new Map, targetWidth = 0) {
    const maxWidth = Math.max(1, ...items.map(p => p.w));
    const area = items.reduce((sum, p) => sum + p.w * p.h, 0);
    let width = targetWidth > 0 ? Math.max(maxWidth, targetWidth) : Math.max(maxWidth, Math.sqrt(area * aspect * 1.18));
    if (mode !== "scale") {
        const shapeRatio = item => imageRatios.get(item.s.id) || item.ih / item.iw;
        const isKnownLarge = p => posterHasSize(p.s) && p.s.length > 1e3;
        const isSquare = p => shapeRatio(p) >= .72 && shapeRatio(p) <= 1.25;
        const order = (a, b) => {
            const ak = posterHasSize(a.s), bk = posterHasSize(b.s);
            if (ak && bk) return b.s.length - a.s.length || b.iw - a.iw || a.s.id.localeCompare(b.s.id);
            if (ak !== bk) return ak ? -1 : 1;
            return b.iw * b.ih - a.iw * a.ih || a.s.id.localeCompare(b.s.id);
        };
        const largeOrder = (a, b) => isSquare(a) !== isSquare(b) ? isSquare(a) ? -1 : 1 : order(a, b);
        const verticalOrder = (a, b) => b.ih - a.ih || order(a, b);
        const overflowOrder = (a, b) => {
            const shape = p => shapeRatio(p) > 1.25 ? 2 : isSquare(p) ? 0 : 1;
            const diff = shape(a) - shape(b);
            return diff || (shape(a) === 2 ? verticalOrder(a, b) : order(a, b));
        };
        const large = [ ...items.filter(p => isKnownLarge(p) && shapeRatio(p) <= 1.25) ].sort(order);
        const smallSquares = [ ...items.filter(p => !isKnownLarge(p) && isSquare(p)) ].sort(order);
        const pinnedIds = [ "star-trek-yonada-generation-ship", "star-wars-death-star", "star-wars-death-star-ii" ];
        const pinnedItems = pinnedIds.map(id => items.find(p => p.s.id === id)).filter(Boolean);
        const pinnedLarge = pinnedIds.map(id => large.find(p => p.s.id === id)).filter(Boolean);
        const yonadaIndex = large.findIndex(p => p.s.id === "star-trek-yonada-generation-ship");
        const starDeathIndex = large.findIndex(p => p.s.id === "star-wars-death-star-ii");
        const stationIndex = smallSquares.findIndex(p => p.s.id === "2001-a-space-odyssey-station-v");
        const headLarge = pinnedItems.length === pinnedIds.length ? pinnedItems : pinnedLarge.length === pinnedIds.length ? pinnedLarge : yonadaIndex >= 0 && starDeathIndex >= yonadaIndex ? large.slice(yonadaIndex, starDeathIndex + 1) : starDeathIndex >= 0 ? large.slice(0, starDeathIndex + 1) : [];
        const headSmall = stationIndex >= 0 ? smallSquares.slice(0, stationIndex + 1) : [];
        const headLargeIds = new Set(headLarge.map(p => p.s.id));
        const largeRemainder = large.filter(p => !headLargeIds.has(p.s.id));
        const smallRemainder = smallSquares.slice(headSmall.length);
        const verticalOrderItems = items.filter(p => shapeRatio(p) > 1.25).sort(verticalOrder);
        const skybreakerIndex = verticalOrderItems.findIndex(p => p.s.id === "eve-online-skybreaker");
        const movedVerticals = skybreakerIndex >= 0 ? verticalOrderItems.slice(skybreakerIndex, skybreakerIndex + 4) : [];
        const movedVerticalIds = new Set(movedVerticals.map(p => p.s.id));
        const packAt = candidateWidth => {
            const rowGap = 4;
            let y = 0;
            const placed = [], overflow = [];
            const headItems = [ ...headLarge, ...headSmall ];
            let headUsed = headItems.reduce((sum, p) => sum + p.w, 0) + Math.max(0, headItems.length - 1) * rowGap;
            let extraHorizontalCount = 0;
            while (largeRemainder[extraHorizontalCount] && headUsed + rowGap + largeRemainder[extraHorizontalCount].w <= candidateWidth) {
                const item = largeRemainder[extraHorizontalCount++];
                headItems.push(item);
                headUsed += rowGap + item.w;
            }
            const headRow = {
                items: headItems,
                used: headUsed,
                h: Math.max(0, ...headItems.map(p => p.h))
            };
            const groups = [ {
                kind: "large",
                items: largeRemainder.slice(extraHorizontalCount)
            }, {
                kind: "small-square",
                items: smallRemainder
            }, {
                kind: "small-broad",
                items: items.filter(p => !isKnownLarge(p) && shapeRatio(p) < .72)
            }, {
                kind: "vertical",
                items: items.filter(p => shapeRatio(p) > 1.25 && !movedVerticalIds.has(p.s.id))
            } ].filter(group => group.items.length);
            const packedGroups = groups.map(({kind: kind, items: group}) => {
                const isLargeGroup = group.every(isKnownLarge);
                const isVerticalGroup = group.every(p => shapeRatio(p) > 1.25);
                const groupOrder = isLargeGroup ? largeOrder : isVerticalGroup ? verticalOrder : order;
                const groupRows = [];
                for (const item of [ ...group ].sort(groupOrder)) {
                    let best = null, bestScore = Infinity;
                    for (const row of groupRows) {
                        const usedGap = row.items.length ? rowGap : 0, remaining = candidateWidth - row.used - usedGap - item.w;
                        if (remaining < 0) continue;
                        const score = remaining + Math.max(0, item.h - row.h) * .08 + Math.max(0, row.h - item.h) * .015;
                        if (score < bestScore) {
                            best = row;
                            bestScore = score;
                        }
                    }
                    if (!best) {
                        best = {
                            used: 0,
                            h: 0,
                            items: []
                        };
                        groupRows.push(best);
                    }
                    best.used += (best.items.length ? rowGap : 0) + item.w;
                    best.h = Math.max(best.h, item.h);
                    best.items.push(item);
                }
                return {
                    kind: kind,
                    groupRows: groupRows
                };
            });
            for (let i = 0; i < packedGroups.length; i++) {
                const group = packedGroups[i], tail = group.groupRows[group.groupRows.length - 1];
                if (group.kind !== "vertical" && tail && tail.used / candidateWidth < .72) {
                    overflow.push(...group.groupRows.pop().items);
                }
            }
            const regularRows = packedGroups.flatMap(group => group.groupRows);
            const targetRow = regularRows[5] ?? regularRows[6] ?? regularRows[4] ?? null;
            const rowUsed = row => row.items.reduce((sum, p) => sum + p.w, 0) + Math.max(0, row.items.length - 1) * rowGap;
            if (targetRow && movedVerticals.length) {
                let required = movedVerticals.reduce((sum, p) => sum + p.w, 0) + rowGap * movedVerticals.length;
                while (targetRow.items.length && rowUsed(targetRow) + required > candidateWidth) {
                    const displaced = targetRow.items.pop();
                    overflow.push(displaced);
                }
                targetRow.used = rowUsed(targetRow);
                targetRow.h = Math.max(0, ...targetRow.items.map(p => p.h));
                targetRow.items.push(...movedVerticals);
                targetRow.used = rowUsed(targetRow);
                targetRow.h = Math.max(targetRow.h, ...movedVerticals.map(p => p.h));
            }
            const tailRows = [];
            for (const item of [ ...overflow ].sort(overflowOrder)) {
                let best = null, bestScore = Infinity;
                for (const row of tailRows) {
                    const usedGap = row.items.length ? rowGap : 0, remaining = candidateWidth - row.used - usedGap - item.w;
                    if (remaining < 0) continue;
                    const score = remaining + Math.max(0, item.h - row.h) * .08 + Math.max(0, row.h - item.h) * .015;
                    if (score < bestScore) {
                        best = row;
                        bestScore = score;
                    }
                }
                if (!best) {
                    best = {
                        used: 0,
                        h: 0,
                        items: []
                    };
                    tailRows.push(best);
                }
                best.used += (best.items.length ? rowGap : 0) + item.w;
                best.h = Math.max(best.h, item.h);
                best.items.push(item);
            }
            const layoutWidth = Math.max(candidateWidth, headRow.used);
            const placeRows = (rowsToPlace, alignTop = false) => {
                for (const row of rowsToPlace) {
                    const extra = row.items.length > 1 ? Math.min(12, Math.max(0, (layoutWidth - row.used) / (row.items.length - 1))) : 0;
                    let x = 0;
                    const rowY = y;
                    for (let i = 0; i < row.items.length; i++) {
                        const item = row.items[i], itemY = alignTop ? rowY : rowY + (row.h - item.h) / 2;
                        placed.push({
                            ...item,
                            x: x,
                            y: itemY,
                            rowY: rowY
                        });
                        x += item.w + (i < row.items.length - 1 ? rowGap + extra : 0);
                    }
                    y += row.h + rowGap;
                }
            };
            placeRows([ headRow ]);
            for (const {kind: kind, groupRows: groupRows} of packedGroups) if (kind !== "vertical") placeRows(groupRows);
            placeRows(tailRows);
            const verticalRows = packedGroups.find(group => group.kind === "vertical")?.groupRows || [];
            for (let i = 0; i < verticalRows.length; i++) placeRows([ verticalRows[i] ], i === verticalRows.length - 1);
            return {
                placed: placed,
                width: layoutWidth,
                height: Math.max(1, y - rowGap)
            };
        };
        const base = targetWidth > 0 ? Math.max(maxWidth, targetWidth) : Math.max(maxWidth, Math.sqrt(area * aspect * 1.18));
        let best = null;
        for (const factor of [ .75, .9, 1, 1.1, 1.2, 1.35, 1.5, 1.7, 1.9, 2.15, 2.5, 2.9, 3.4 ]) {
            const candidate = packAt(Math.max(maxWidth, base * factor));
            const fit = Math.min(aspect / candidate.width, 1 / candidate.height);
            const aspectError = Math.abs(Math.log(candidate.width / candidate.height / aspect));
            const fillsWidth = candidate.width / candidate.height >= aspect;
            if (!best || fillsWidth && !best.fillsWidth || fillsWidth === best.fillsWidth && (fit > best.fit + 1e-9 || Math.abs(fit - best.fit) <= 1e-9 && aspectError < best.aspectError)) best = {
                ...candidate,
                fit: fit,
                aspectError: aspectError,
                fillsWidth: fillsWidth
            };
        }
        return {
            placed: best.placed,
            width: best.width,
            height: best.height,
            labels: []
        };
    }
    const maxLength = Math.max(1, ...items.map(p => p.s.length));
    const bands = [ [], [], [], [] ];
    for (const item of items) {
        const relative = item.s.length / maxLength;
        bands[relative < .002 ? 0 : relative < .02 ? 1 : relative < .2 ? 2 : 3].push(item);
    }
    const placed = [];
    let x = 0, height = 0;
    for (const band of bands) {
        if (!band.length) continue;
        const maxBandWidth = Math.max(...band.map(p => p.w));
        const bandArea = band.reduce((sum, p) => sum + p.w * p.h, 0);
        const bandWidth = Math.max(maxBandWidth, Math.sqrt(bandArea * aspect));
        const packed = posterShelves(band, bandWidth);
        for (const item of packed.placed) placed.push({
            ...item,
            x: item.x + x
        });
        x += bandWidth + 18;
        height = Math.max(height, packed.height);
    }
    return {
        placed: placed,
        width: Math.max(1, x - 18),
        height: height
    };
}

class SpacePoster {
    constructor(viewport, board, tooltip, status, zoomValue, posterAtlas) {
        this.viewport = viewport;
        this.board = board;
        this.tooltip = tooltip;
        this.status = status;
        this.zoomValue = zoomValue;
        this.items = [];
        this.key = "";
        this.mode = "readable";
        this.atlas = posterAtlas || null;
        this.failedSpriteSheets = new Set;
        this.buttonsById = new Map;
        this.imageRatios = new Map(Object.entries(posterAtlas?.entries || {}).map(([id, tile]) => [ id, tile.width > 0 && tile.height > 0 ? tile.height / tile.width : 1 ]));
        this.scale = 1;
        this.fitScale = 1;
        this.x = 0;
        this.y = 0;
        this.pointers = new Map;
        this.drag = null;
        this.pinch = null;
        this.measure = document.createElement("canvas").getContext("2d");
        this.preloadSpriteSheets();
        this.viewport.addEventListener("wheel", e => {
            e.preventDefault();
            this.interacted = true;
            const r = this.viewport.getBoundingClientRect();
            this.zoomAt(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top);
        }, {
            passive: false
        });
        this.viewport.addEventListener("pointerdown", e => this.pointerDown(e));
        this.viewport.addEventListener("pointermove", e => this.pointerMove(e));
        this.viewport.addEventListener("pointerup", e => this.pointerUp(e));
        this.viewport.addEventListener("pointercancel", e => this.pointerUp(e));
        this.viewport.addEventListener("pointerleave", () => {
            if (!this.drag) this.tooltip.hidden = true;
        });
        this.viewport.addEventListener("click", e => {
            if (this.suppressClick) {
                this.suppressClick = false;
                if (e.target.closest(".map-controls, .poster-navigation, .mobile-map-fullscreen")) return;
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
        this.viewport.addEventListener("keydown", e => this.keyDown(e));
        document.querySelector("#zoomIn").addEventListener("click", () => this.zoomCenter(1.4));
        document.querySelector("#zoomOut").addEventListener("click", () => this.zoomCenter(1 / 1.4));
        document.querySelector("#fitPoster").addEventListener("click", () => {
            this.interacted = false;
            this.fit();
        });
        document.querySelector("#readableMode").addEventListener("click", () => this.setMode("readable"));
        document.querySelector("#trueScaleMode").addEventListener("click", () => this.setMode("scale"));
        const resize = () => {
            if (this.viewport.hidden || !this.viewport.clientWidth || !this.viewport.clientHeight) return;
            const size = `${this.viewport.clientWidth}x${this.viewport.clientHeight}`;
            if (size === this.lastViewportSize) return;
            this.lastViewportSize = size;
            if (!this.interacted) this.layout(true); else {
                const zoomRatio = this.scale / Math.max(this.fitScale, 1e-6);
                this.updateFitScale();
                this.scale = this.fitScale * zoomRatio;
                this.apply();
            }
        };
        if (typeof ResizeObserver === "function") {
            this.resizeObserver = new ResizeObserver(resize);
            this.resizeObserver.observe(this.viewport);
        } else window.addEventListener("resize", resize);
    }
    hasSize(s) {
        return posterHasSize(s);
    }
    preloadSpriteSheets() {
        if (!this.atlas?.sheets?.length || !this.atlas.entries) return;
        this.atlas.sheets.forEach((src, sheetIndex) => {
            const image = new Image;
            image.onerror = () => {
                this.failedSpriteSheets.add(sheetIndex);
                this.fallbackSpriteSheet(sheetIndex);
            };
            image.fetchPriority = "high";
            image.src = src;
        });
    }
    fallbackSpriteSheet(sheetIndex) {
        for (const [id, tile] of Object.entries(this.atlas?.entries || {})) {
            if (tile.sheet !== sheetIndex) continue;
            const button = this.buttonsById.get(id), image = button?._image, ship = button?._ship;
            if (!button || !image || !ship) continue;
            const fallback = ship.darkMatte ? ship.image : ship.imageMedium || ship.image;
            image.style.backgroundImage = "none";
            if (!fallback) {
                image.classList.add("img-failed");
                continue;
            }
            image.classList.add("space-sprite");
            if (ship.whiteMatte) image.classList.add("matte-white"); else if (ship.darkMatte) image.classList.add("matte-dark");
            image.dataset.desired = fallback;
            image.src = fallback;
        }
    }
    setMode(mode) {
        if (this.mode === mode) return;
        this.mode = mode;
        this.interacted = false;
        for (const [id, on] of [ [ "readableMode", mode === "readable" ], [ "trueScaleMode", mode === "scale" ] ]) {
            const button = document.getElementById(id);
            button.classList.toggle("active", on);
            button.setAttribute("aria-pressed", String(on));
        }
        this.layout(true);
    }
    setShips(items) {
        const key = items.map(s => s.id).join("|");
        if (key === this.key) return;
        this.key = key;
        this.items = items;
        this.interacted = false;
        this.layout(true);
    }
    layout(shouldFit) {
        const drawable = this.mode === "scale" ? this.items.filter(s => this.hasSize(s)) : this.items;
        const missing = this.items.length - drawable.length;
        const hasEstimates = drawable.some(s => s.sizeApproximate && this.hasSize(s));
        document.getElementById("scaleNotice").textContent = this.mode === "scale" ? posterTr(`В масштабе: ${drawable.length} из ${this.items.length}${missing ? ` · без размера: ${missing}` : ""}${hasEstimates ? " · ≈ оценка" : ""}`, `To scale: ${drawable.length} of ${this.items.length}${missing ? ` · size unknown: ${missing}` : ""}${hasEstimates ? " · ≈ estimate" : ""}`) : posterTr(`Читаемый вид: размеры условные${this.items.some(s => !this.hasSize(s)) ? " · объекты без размера расположены отдельно" : ""}${hasEstimates ? " · ≈ оценка" : ""}`, `Readable view: sizes are illustrative${this.items.some(s => !this.hasSize(s)) ? " · objects with unknown sizes are grouped separately" : ""}${hasEstimates ? " · ≈ estimate" : ""}`);
        if (!drawable.length) {
            this.board.replaceChildren();
            this.tooltip.hidden = true;
            this.status.textContent = this.items.length ? posterTr("Размер этих объектов не указан. Выберите «Читаемый вид».", "These objects have no known size. Select “Readable view”.") : posterTr("Нет объектов для отображения.", "No objects to display.");
            this.status.hidden = false;
            return;
        }
        this.status.hidden = true;
        const pad = 12;
        this.measure.font = "500 11px NeoSansPro, Arial, sans-serif";
        const maxKnownLength = Math.max(1, ...drawable.filter(s => this.hasSize(s)).map(s => s.length));
        const sizedLengths = drawable.filter(s => this.hasSize(s)).map(s => s.length).sort((a, b) => a - b);
        const thresholds = [];
        for (let i = 1; i < 4 && sizedLengths.length; i++) {
            const value = sizedLengths[Math.min(sizedLengths.length - 1, Math.floor(sizedLengths.length * i / 6))];
            if (!thresholds.length || value > thresholds[thresholds.length - 1]) thresholds.push(value);
        }
        const nearUpper = sizedLengths[Math.min(sizedLengths.length - 1, Math.floor(sizedLengths.length * 3.5 / 6))];
        if (Number.isFinite(nearUpper) && (!thresholds.length || nearUpper > thresholds[thresholds.length - 1])) thresholds.push(nearUpper);
        const giantBandCut = sizedLengths[Math.min(sizedLengths.length - 1, Math.floor(sizedLengths.length * 4 / 6))];
        if (Number.isFinite(giantBandCut) && (!thresholds.length || giantBandCut > thresholds[thresholds.length - 1])) thresholds.push(giantBandCut);
        const categoryWidths = [ 100, 145, 205, 290, 410, 560 ];
        const categoryWidth = s => {
            if (!this.hasSize(s)) return 180;
            let band = thresholds.findIndex(limit => s.length <= limit);
            if (band < 0) band = categoryWidths.length - 1;
            return categoryWidths[band];
        };
        const prepared = drawable.map(s => {
            const fallbackRatio = s.imageAxis === "height" && s.imageRatio > 0 ? 1 / s.imageRatio : /\.jpe?g(?:\?|$)/i.test(s.image) ? .563 : .23;
            const ratio = this.imageRatios.get(s.id) || fallbackRatio;
            const projection = Number.isFinite(s.imagePhysicalRatio) && s.imagePhysicalRatio > 0 ? s.imagePhysicalRatio : s.imageAxis === "height" ? s.imageRatio || 1 / ratio : 1;
            const physicalWidth = this.hasSize(s) ? s.length * projection : null;
            const readableWidth = categoryWidth(s);
            const iw = this.mode === "scale" ? physicalWidth * .075 : readableWidth;
            const ih = iw * ratio;
            const label = this.mode === "scale" && iw >= 55;
            const caption = `${s.name} · ${this.formatShip(s)}`;
            const textWidth = label ? Math.min(245, this.measure.measureText(caption).width + 8) : 12;
            return {
                s: s,
                iw: iw,
                ih: ih,
                label: label,
                w: Math.max(iw, label ? textWidth : 12) + pad,
                h: Math.max(ih, 12) + (label ? 17 : 0) + pad
            };
        });
        const aspect = 16 / 9;
        const targetWidth = 0;
        const packed = posterPack(prepared, aspect, this.mode, this.imageRatios, targetWidth), placed = packed.placed;
        if (this.mode !== "scale" && aspect > 1.2 && packed.width / packed.height > aspect && packed.width / aspect <= packed.height * 1.5) {
            const rowTops = [ ...new Set(placed.map(p => p.rowY ?? p.y)) ].sort((a, b) => a - b);
            if (rowTops.length > 1) {
                const targetHeight = packed.width / aspect, extra = (targetHeight - packed.height) / (rowTops.length - 1), offsets = new Map(rowTops.map((y, i) => [ y, i * extra ]));
                for (const p of placed) {
                    const baseRow = p.rowY ?? p.y, offset = offsets.get(baseRow) || 0;
                    p.y += offset;
                    p.rowY = baseRow + offset;
                }
                packed.height = targetHeight;
            }
        }
        this.boardWidth = Math.max(100, packed.width);
        this.boardHeight = Math.max(100, packed.height);
        this.board.style.width = `${this.boardWidth}px`;
        this.board.style.height = `${this.boardHeight}px`;
        const fragment = document.createDocumentFragment(), buttonsById = new Map;
        const sectionLabels = packed.labels || [];
        let nextSection = 0;
        const appendSection = section => {
            const heading = document.createElement("div");
            heading.className = "space-section-title";
            heading.setAttribute("role", "note");
            heading.style.position = "absolute";
            heading.style.left = "0";
            heading.style.top = `${section.y}px`;
            heading.style.width = `${packed.width}px`;
            heading.style.height = "22px";
            heading.style.paddingTop = "4px";
            heading.style.borderTop = "1px solid #65737d";
            heading.style.color = "#c4d3dc";
            heading.style.font = "500 15px NeoSansPro, Arial, sans-serif";
            heading.style.pointerEvents = "none";
            heading.textContent = posterTr(section.ru, section.en);
            fragment.append(heading);
        };
        for (const p of placed) {
            while (nextSection < sectionLabels.length && sectionLabels[nextSection].y <= p.y) appendSection(sectionLabels[nextSection++]);
            const {s: s} = p, btn = document.createElement("button");
            btn.className = "space-ship";
            btn.dataset.open = s.id;
            btn.setAttribute("aria-label", `${posterTr("Открыть", "Open")} ${posterText(s.name)}, ${posterText(s.origin)}, ${this.formatShip(s)}`);
            btn.style.left = `${p.x}px`;
            btn.style.top = `${p.y}px`;
            btn.style.width = `${p.w - pad}px`;
            btn.style.height = `${p.h - pad}px`;
            const tile = this.atlas?.entries?.[s.id];
            if (!tile) throw new Error(`Missing sprite atlas entry: ${s.id}`);
            const img = document.createElement("img");
            img.alt = "";
            img.loading = "eager";
            img.referrerPolicy = "no-referrer";
            img.draggable = false;
            const imageWidth = p.iw, imageHeight = p.ih;
            const factor = imageWidth / tile.width;
            img.style.width = `${imageWidth}px`;
            img.style.height = `${imageHeight}px`;
            img.style.left = `${(p.w - pad - p.iw) / 2}px`;
            img.style.top = "0";
            img.style.objectFit = "contain";
            img.style.backgroundImage = `url("${this.atlas.sheets[tile.sheet]}")`;
            img.style.backgroundRepeat = "no-repeat";
            img.style.backgroundSize = `${this.atlas.cols * this.atlas.tileWidth * factor}px ${this.atlas.rows * this.atlas.tileHeight * factor}px`;
            img.style.backgroundPosition = `${-(tile.column * this.atlas.tileWidth + tile.x) * factor}px ${-(tile.row * this.atlas.tileHeight + tile.y) * factor}px`;
            const spriteFallback = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
            img.dataset.fallback = spriteFallback;
            img.src = spriteFallback;
            img.addEventListener("error", () => {
                if (!img.dataset.desired) return;
                const sheetMissing = img.style.backgroundImage === "none";
                img.dataset.desired = "";
                if (sheetMissing) {
                    img.classList.add("img-failed");
                    return;
                }
                img.src = spriteFallback;
            });
            btn.append(img);
            if (p.label) {
                const label = document.createElement("span");
                label.className = "space-label";
                label.style.top = `${Math.max(p.ih, 12) + 2}px`;
                label.append(document.createTextNode(posterText(s.name)));
                const small = document.createElement("small");
                small.textContent = ` · ${this.formatShip(s)}`;
                label.append(small);
                btn.append(label);
            }
            btn._ship = s;
            btn._image = img;
            btn._imageWidth = p.iw;
            btn._imageHeight = p.ih;
            btn._rect = {
                x: p.x,
                y: p.y,
                w: p.w - pad,
                h: p.h - pad
            };
            buttonsById.set(s.id, btn);
            fragment.append(btn);
        }
        while (nextSection < sectionLabels.length) appendSection(sectionLabels[nextSection++]);
        this.board.replaceChildren(fragment);
        this.buttonsById = buttonsById;
        this.tooltip.hidden = true;
        for (const sheetIndex of this.failedSpriteSheets) this.fallbackSpriteSheet(sheetIndex);
        if (shouldFit) this.fit(); else this.apply();
    }
    format(n) {
        return typeof n === "number" && Number.isFinite(n) && n > 0 ? `${new Intl.NumberFormat(posterTr("ru-RU", "en-US"), {
            maximumFractionDigits: 2
        }).format(n)} ${posterTr("м", "m")}` : posterTr("размер не указан", "size unknown");
    }
    formatShip(s) {
        return `${s.sizeApproximate && this.hasSize(s) ? "≈ " : ""}${this.format(s.length)}`;
    }
    usableHeight() {
        return Math.max(1, this.viewport.clientHeight - Math.min(84, this.viewport.clientHeight * .2));
    }
    updateFitScale() {
        const width = this.viewport.clientWidth, height = this.usableHeight();
        if (!width || !height || !this.boardWidth || !this.boardHeight) {
            this.fitScale = 1;
            return;
        }
        this.fitScale = Math.max(1e-5, Math.min(width / this.boardWidth, height / this.boardHeight, 1.8));
    }
    fit() {
        if (!this.boardWidth || !this.boardHeight) return;
        this.updateFitScale();
        this.scale = this.fitScale;
        this.x = 0;
        this.y = 0;
        this.apply();
    }
    zoomCenter(factor) {
        this.interacted = true;
        this.zoomAt(factor, this.viewport.clientWidth / 2, this.viewport.clientHeight / 2);
    }
    zoomAt(factor, cx, cy) {
        const old = this.scale, next = Math.min(Math.max(old * factor, this.fitScale), Math.max(this.fitScale * 30, 4));
        this.x = cx - (cx - this.x) * (next / old);
        this.y = cy - (cy - this.y) * (next / old);
        this.scale = next;
        this.tooltip.hidden = true;
        this.apply();
    }
    apply() {
        const vw = this.viewport.clientWidth, vh = this.viewport.clientHeight, w = this.boardWidth * this.scale, h = this.boardHeight * this.scale;
        this.x = w <= vw ? (vw - w) / 2 : Math.max(vw - w, Math.min(0, this.x));
        const usable = this.usableHeight();
        this.y = h <= usable + 1e-6 ? Math.max(0, (usable - h) / 2) : h <= vh ? (vh - h) / 2 : Math.max(vh - h, Math.min(0, this.y));
        this.board.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
        this.board.style.setProperty("--label-size", `${Math.min(11, 14 / this.scale)}px`);
        this.board.style.setProperty("--label-line", `${Math.min(15, 18 / this.scale)}px`);
        this.zoomValue.textContent = `${Math.round(this.scale / this.fitScale * 100)}%`;
    }
    pointerDown(e) {
        if (e.target.closest(".map-controls, .poster-navigation, .mobile-map-fullscreen") || e.button > 0) return;
        this.pointers.set(e.pointerId, {
            x: e.clientX,
            y: e.clientY
        });
        this.moved = false;
        if (this.pointers.size === 1) this.drag = {
            id: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            x: this.x,
            y: this.y
        };
        if (this.pointers.size === 2) {
            const p = [ ...this.pointers.values() ], r = this.viewport.getBoundingClientRect();
            this.pinch = {
                dist: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y),
                cx: (p[0].x + p[1].x) / 2 - r.left,
                cy: (p[0].y + p[1].y) / 2 - r.top
            };
            this.drag = null;
            this.interacted = true;
            this.tooltip.hidden = true;
        }
    }
    pointerMove(e) {
        if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, {
            x: e.clientX,
            y: e.clientY
        });
        if (this.pinch && this.pointers.size >= 2) {
            const p = [ ...this.pointers.values() ], d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
            if (d > 0 && this.pinch.dist > 0) this.zoomAt(d / this.pinch.dist, this.pinch.cx, this.pinch.cy);
            this.pinch.dist = d;
            this.moved = true;
            return;
        }
        if (this.drag && e.pointerId === this.drag.id) {
            const dx = e.clientX - this.drag.startX, dy = e.clientY - this.drag.startY;
            if (Math.hypot(dx, dy) > 4) {
                this.moved = true;
                this.interacted = true;
                this.x = this.drag.x + dx;
                this.y = this.drag.y + dy;
                this.viewport.classList.add("dragging");
                this.tooltip.hidden = true;
                try {
                    this.viewport.setPointerCapture(e.pointerId);
                } catch {}
                this.apply();
            }
            return;
        }
        const btn = e.target.closest(".space-ship");
        if (!btn) {
            this.tooltip.hidden = true;
            return;
        }
        const s = btn._ship, r = this.viewport.getBoundingClientRect();
        this.tooltip.replaceChildren();
        const title = document.createElement("strong"), origin = document.createElement("small"), size = document.createElement("small");
        title.textContent = posterText(s.name);
        origin.textContent = posterText(s.origin);
        size.textContent = `${s.dimension === "diameter" ? posterTr("Диаметр", "Diameter") : s.dimension === "height" ? posterTr("Высота", "Height") : s.dimension === "width" ? posterTr("Ширина", "Width") : s.dimension === "span" ? posterTr("Размах", "Wingspan") : s.dimension === "extent" ? posterTr("Максимальный габарит", "Maximum extent") : posterTr("Размер", "Size")}: ${this.formatShip(s)} · ${posterTr("нажмите для подробностей", "select for details")}`;
        this.tooltip.append(title, origin, size);
        this.tooltip.hidden = false;
        const x = e.clientX - r.left + 16, y = e.clientY - r.top + 18;
        this.tooltip.style.left = `${Math.max(5, Math.min(x, r.width - this.tooltip.offsetWidth - 5))}px`;
        this.tooltip.style.top = `${Math.max(5, Math.min(y, r.height - this.tooltip.offsetHeight - 5))}px`;
    }
    pointerUp(e) {
        if (!this.pointers.has(e.pointerId)) return;
        this.pointers.delete(e.pointerId);
        if (this.moved) {
            this.suppressClick = true;
            setTimeout(() => {
                this.suppressClick = false;
            }, 200);
        }
        if (this.pointers.size < 2) this.pinch = null;
        if (!this.pointers.size) this.drag = null;
        this.viewport.classList.remove("dragging");
    }
    keyDown(e) {
        if (e.target.closest("button")) return;
        if (e.key === "+" || e.key === "=") {
            e.preventDefault();
            this.zoomCenter(1.4);
        } else if (e.key === "-") {
            e.preventDefault();
            this.zoomCenter(1 / 1.4);
        } else if (e.key === "Home") {
            e.preventDefault();
            this.interacted = false;
            this.fit();
        } else if (e.key.startsWith("Arrow")) {
            e.preventDefault();
            this.interacted = true;
            if (e.key === "ArrowLeft") this.x += 80;
            if (e.key === "ArrowRight") this.x -= 80;
            if (e.key === "ArrowUp") this.y += 80;
            if (e.key === "ArrowDown") this.y -= 80;
            this.apply();
        }
    }
}