const TAU = Math.PI * 2;

export const TUBE_POSTERS_AROUND = 8;

const TUBE_AXIS_RADIUS = 600, TUBE_RADIUS = 18.5, TUBE_ROW_SPACING = 22.4, TUBE_COIL_PITCH = 170;

const densityScale = count => Math.max(1, Math.sqrt(count / 9157));

const aroundFor = count => Math.max(TUBE_POSTERS_AROUND, Math.round(TUBE_POSTERS_AROUND * densityScale(count)));

let cachedTubeCount = -1, cachedTubeAxes = [], tubeShape = "funnel", tubeContext = null;

const tubeShapes = new Set([ "funnel", "double" ]);

export function setTubeShape(shape) {
    const next = tubeShapes.has(shape) ? shape : "funnel";
    if (next !== tubeShape) {
        tubeShape = next;
        cachedTubeCount = -1;
        cachedTubeAxes = [];
    }
}

export const VIEWS = {
    spiral: {
        label: "СПИРАЛЬ ИЗ ПОСТЕРОВ",
        description: "Обложки образуют пространственную спираль",
        camera: {
            yaw: -.36,
            pitch: -.42,
            distance: 1180
        },
        centerY: .54
    },
    cylinder: {
        label: "ВЕРТИКАЛЬНАЯ ЛЕНТА",
        description: "Вертикальная поверхность: от ранних историй к новым по виткам",
        camera: {
            yaw: -.2,
            pitch: -.18,
            distance: 1200
        },
        centerY: .54
    },
    graph: {
        label: "КАРТА КИНОВСЕЛЕННЫХ",
        description: "Произведения, франшизы и фильмы на пересечении вселенных",
        camera: {
            yaw: -.45,
            pitch: -.28,
            distance: 1250
        },
        centerY: .57
    },
    epochs: {
        label: "ЭПОХИ И ФОРМАТЫ",
        description: "Десятилетия и форматы: как менялся состав космического кино. Нажмите на ячейку",
        camera: {
            yaw: 0,
            pitch: 0,
            distance: 1400
        },
        centerY: .59
    },
    wall: {
        label: "ПО ГОДАМ",
        description: "Столбец — год. Линия показывает накопление коллекции; её масштаб зависит от видимых лет",
        camera: {
            yaw: 0,
            pitch: 0,
            distance: 1400
        },
        centerY: .59
    }
};

export const VIEW_KEYS = [ ...Object.keys(VIEWS), "catalog" ];

const unit = p => {
    const l = Math.hypot(p.x, p.y, p.z) || 1;
    return {
        x: p.x / l,
        y: p.y / l,
        z: p.z / l
    };
};

const cross = (a, b) => ({
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
});

function makeDoubleShape(count, scale, axisBase, span, radii, maxTotal) {
    const clearance = radii[0] + radii[1] + Math.hypot(14, 21) + 10 * scale;
    const wanted = TAU * 2 * Math.min(1, maxTotal / 350), top = Math.max(70 * scale, clearance, Math.min(axisBase, span * 2 * Math.log(2) / Math.max(1, wanted)));
    const fit = Math.min(1, count / 700), taper = top * .5 * fit * fit * (3 - 2 * fit), bottom = top - taper;
    const heightFor = angle => Math.max(50 * scale, top * 1.65, clearance * angle / Math.PI * 1.1);
    const lengthFor = angle => {
        const h = heightFor(angle);
        let sum = 0;
        for (let i = 0; i < 64; i++) {
            const r = bottom + taper * (i + .5) / 64;
            sum += Math.hypot(taper, h, angle * r) / 64;
        }
        return sum;
    };
    const target = Math.max(span, lengthFor(.8));
    let low = .8, high = 1;
    while (lengthFor(high) < target && high < 2048) high *= 2;
    for (let i = 0; i < 28; i++) {
        const mid = (low + high) / 2;
        if (lengthFor(mid) < target) low = mid; else high = mid;
    }
    const angle = (low + high) / 2, height = heightFor(angle), steps = 512, lengths = [ 0 ];
    let length = 0;
    for (let i = 0; i < steps; i++) {
        const r = bottom + taper * (i + .5) / steps;
        length += Math.hypot(taper, height, angle * r) / steps;
        lengths.push(length);
    }
    function at(fraction) {
        const target = Math.max(0, Math.min(1, fraction)) * length;
        let lo = 0, hi = steps;
        while (lo < hi) {
            const mid = lo + hi >>> 1;
            if (lengths[mid] < target) lo = mid + 1; else hi = mid;
        }
        if (lo === 0) return 0;
        const a = lengths[lo - 1], b = lengths[lo];
        return (lo - 1 + (target - a) / Math.max(1e-9, b - a)) / steps;
    }
    return {
        top: top,
        taper: taper,
        bottom: bottom,
        angle: angle,
        height: height,
        length: length,
        at: at
    };
}

function prepareTubeContext(films) {
    const count = films.length, scale = densityScale(count), around = aroundFor(count);
    cachedTubeCount = -1;
    cachedTubeAxes = [];
    tubeContext = {
        count: count,
        scale: scale,
        around: around
    };
    if (tubeShape === "double") {
        const assignments = new Int8Array(count).fill(-1), totals = [ 0, 0 ], primary = [ 0, 0 ], other = [ 0, 0 ];
        films.forEach((film, index) => {
            const series = [ "series", "miniseries" ].includes(film.format) || [ "Сериал", "Сериал ТВ", "Мультсериал" ].includes(film.category);
            const movie = film.format === "feature";
            if (series || movie) {
                const lane = series ? 1 : 0;
                assignments[index] = lane;
                totals[lane]++;
                primary[lane]++;
            }
        });
        const otherLane = primary[0] <= primary[1] ? 0 : 1;
        for (let i = 0; i < count; i++) if (assignments[i] < 0) {
            assignments[i] = otherLane;
            totals[otherLane]++;
            other[otherLane]++;
        }
        const ranks = [ 0, 0 ], lanes = new Array(count);
        for (let i = 0; i < count; i++) {
            const lane = assignments[i];
            lanes[i] = {
                lane: lane,
                rank: ranks[lane]++,
                total: totals[lane]
            };
        }
        const maxTotal = Math.max(...totals, 1);
        const laneAround = totals.map(() => around);
        const laneRadius = laneAround.map(n => TUBE_RADIUS * scale * n / around), sharedSpan = Math.max(1, ...totals.map((n, i) => Math.max(0, n - 1) * TUBE_ROW_SPACING / laneAround[i]));
        tubeContext.lanes = lanes;
        tubeContext.partition = {
            totals: totals,
            primary: primary,
            other: other
        };
        tubeContext.laneAround = laneAround;
        tubeContext.laneRadius = laneRadius;
        tubeContext.sharedSpan = sharedSpan;
        tubeContext.doubleShape = makeDoubleShape(count, scale, TUBE_AXIS_RADIUS * scale, sharedSpan, laneRadius, maxTotal);
    }
}

export function getTubePartition() {
    return tubeContext?.partition || null;
}

function frameFrom(center, tangent, reference, ring, theta, extra = {}) {
    tangent = unit(tangent);
    const dot = reference.x * tangent.x + reference.y * tangent.y + reference.z * tangent.z;
    const normal = unit({
        x: reference.x - dot * tangent.x,
        y: reference.y - dot * tangent.y,
        z: reference.z - dot * tangent.z
    });
    return {
        ring: ring,
        theta: theta,
        normal: normal,
        tangent: tangent,
        binormal: cross(tangent, normal),
        center: center,
        ...extra
    };
}

export function sampleScene(films, limit = 2400) {
    if (films.length <= limit) return films;
    const groups = new Map;
    for (const f of films) {
        if (!groups.has(f.year)) groups.set(f.year, []);
        groups.get(f.year).push(f);
    }
    const bins = [ ...groups.entries() ].sort((a, b) => a[0] - b[0]);
    if (bins.length > limit) return Array.from({
        length: limit
    }, (_, i) => bins[Math.floor((i + .5) * bins.length / limit)][1][0]);
    const remaining = limit - bins.length, pool = films.length - bins.length, alloc = bins.map(([year, items]) => {
        const exact = (items.length - 1) * remaining / pool, extra = Math.floor(exact);
        return {
            year: year,
            items: items,
            amount: 1 + extra,
            fraction: exact - extra
        };
    });
    let left = limit - alloc.reduce((sum, x) => sum + x.amount, 0);
    for (const x of [ ...alloc ].sort((a, b) => b.fraction - a.fraction || a.year - b.year)) {
        if (!left) break;
        if (x.amount < x.items.length) {
            x.amount++;
            left--;
        }
    }
    return alloc.flatMap(({items: items, amount: amount}) => Array.from({
        length: amount
    }, (_, i) => items[Math.min(items.length - 1, Math.floor((i + .5) * items.length / amount))]));
}

export function sampleSceneWithPriority(films, limit, isPriority) {
    if (films.length <= limit) return films;
    const required = films.filter(isPriority), ids = new Set(required.map(f => f.id));
    const remaining = Math.max(0, limit - required.length);
    if (remaining) {
        for (const film of sampleScene(films.filter(f => !ids.has(f.id)), remaining)) ids.add(film.id);
    }
    return films.filter(f => ids.has(f.id));
}

export function basis(node) {
    if (node.u && node.v) return {
        u: node.u,
        v: node.v
    };
    const a = node.angle ?? -Math.PI / 2, t = node.tilt || 0;
    return {
        u: {
            x: -Math.sin(a),
            y: 0,
            z: Math.cos(a)
        },
        v: {
            x: Math.cos(a) * Math.sin(t),
            y: Math.cos(t),
            z: Math.sin(a) * Math.sin(t)
        }
    };
}

export function tubeAxisFrame(index, count) {
    if (count !== cachedTubeCount) {
        cachedTubeCount = count;
        cachedTubeAxes = [];
    }
    if (cachedTubeAxes[index]) return cachedTubeAxes[index];
    const ctx = tubeContext?.count === count ? tubeContext : null, scale = ctx?.scale || densityScale(count), around = ctx?.around || aroundFor(count), axisBase = TUBE_AXIS_RADIUS * scale;
    const ring = Math.floor(index / around), naturalSpan = Math.max(0, count - 1) * TUBE_ROW_SPACING / around;
    if (tubeShape === "double" && ctx?.lanes) {
        const item = ctx.lanes[index], shape = ctx.doubleShape, u = item.total > 1 ? shape.at(item.rank / (item.total - 1)) : .5;
        const radius = shape.bottom + shape.taper * u, theta = shape.angle * (u - .5) + .4 + item.lane * Math.PI;
        const radial = {
            x: Math.cos(theta),
            y: 0,
            z: Math.sin(theta)
        };
        const tangent = unit({
            x: shape.taper * radial.x - shape.angle * radius * radial.z,
            y: shape.height,
            z: shape.taper * radial.z + shape.angle * radius * radial.x
        });
        const dot = radial.x * tangent.x + radial.z * tangent.z, normal = unit({
            x: radial.x - dot * tangent.x,
            y: -dot * tangent.y,
            z: radial.z - dot * tangent.z
        }), binormal = cross(tangent, normal);
        return cachedTubeAxes[index] = {
            ring: ring,
            theta: theta,
            normal: normal,
            tangent: tangent,
            binormal: binormal,
            around: ctx.laneAround[item.lane],
            lane: item.lane,
            posterIndex: item.rank,
            tubeRadius: ctx.laneRadius[item.lane],
            center: {
                x: radius * radial.x,
                y: (u - .5) * shape.height,
                z: radius * radial.z
            }
        };
    }
    const t = count > 1 ? index / (count - 1) : 0;
    const fit = Math.min(1, count / 700), taper = axisBase * .5 * fit * fit * (3 - 2 * fit);
    const axisRadius = axisBase - taper * (1 - t);
    const naturalAngle = taper > 1e-9 ? naturalSpan / taper * Math.log1p(taper / (axisBase - taper)) : naturalSpan / axisBase;
    const turnFit = Math.min(1, count / 1500), minimumAngle = TAU * 2.5 * turnFit * turnFit * (3 - 2 * turnFit), span = naturalSpan * Math.max(1, minimumAngle / Math.max(1e-4, naturalAngle));
    const fullAngle = taper > 1e-9 ? span / taper * Math.log1p(taper / (axisBase - taper)) : span / axisBase;
    const along = taper > 1e-9 ? span / taper * Math.log1p(taper * t / (axisBase - taper)) : span * t / axisBase;
    const desiredHeight = axisBase * 1.4 * Math.min(1, count / 700), rise = Math.max(TUBE_COIL_PITCH * scale / TAU, desiredHeight / Math.max(Math.PI / 2, fullAngle));
    const theta = along - fullAngle / 2 + .4, radialSlope = span > 0 ? taper * axisRadius / span : 0;
    const radial = {
        x: Math.cos(theta),
        y: 0,
        z: Math.sin(theta)
    };
    const tangent = unit({
        x: radialSlope * radial.x - axisRadius * radial.z,
        y: rise,
        z: radialSlope * radial.z + axisRadius * radial.x
    });
    const dot = radial.x * tangent.x + radial.z * tangent.z, normal = unit({
        x: radial.x - dot * tangent.x,
        y: -dot * tangent.y,
        z: radial.z - dot * tangent.z
    }), binormal = cross(tangent, normal);
    return cachedTubeAxes[index] = {
        ring: ring,
        theta: theta,
        normal: normal,
        tangent: tangent,
        binormal: binormal,
        around: around,
        tubeRadius: TUBE_RADIUS * scale,
        center: {
            x: axisRadius * radial.x,
            y: (along - fullAngle / 2) * rise,
            z: axisRadius * radial.z
        }
    };
}

export function tubeInterior(index, count, angle = 0, radius = 7) {
    const {theta: theta, normal: normal, binormal: binormal, center: center} = tubeAxisFrame(index, count), a = angle + theta * .6, cp = Math.cos(a), sp = Math.sin(a);
    return {
        x: center.x + radius * (cp * normal.x + sp * binormal.x),
        y: center.y + radius * (cp * normal.y + sp * binormal.y),
        z: center.z + radius * (cp * normal.z + sp * binormal.z)
    };
}

export function tubeFrame(index, count, phase = 0) {
    const {ring: ring, normal: normal, tangent: tangent, binormal: binormal, center: center, posterIndex: posterIndex = index, lane: lane, around: around = TUBE_POSTERS_AROUND, tubeRadius: tubeRadius = TUBE_RADIUS} = tubeAxisFrame(index, count);
    const phi = posterIndex / around * TAU + phase, radius = tubeRadius, cp = Math.cos(phi), sp = Math.sin(phi);
    const outward = {
        x: cp * normal.x + sp * binormal.x,
        y: cp * normal.y + sp * binormal.y,
        z: cp * normal.z + sp * binormal.z
    };
    return {
        x: center.x + radius * outward.x,
        y: center.y + radius * outward.y,
        z: center.z + radius * outward.z,
        u: {
            x: -sp * normal.x + cp * binormal.x,
            y: -sp * normal.y + cp * binormal.y,
            z: -sp * normal.z + cp * binormal.z
        },
        v: tangent,
        normal: outward,
        w: 14,
        h: 21,
        ring: ring,
        lane: lane
    };
}

export function referencePoint(t, count) {
    const p = tubeFrame(Math.min(count - 1, Math.max(0, Math.floor(t * Math.max(1, count - 1) / TUBE_POSTERS_AROUND) * TUBE_POSTERS_AROUND)), count);
    return {
        x: p.x,
        y: p.y,
        z: p.z
    };
}

export function yearColumns(films, {from: from, to: to} = {}) {
    const min = from ?? Math.min(...films.map(f => f.year)), max = to ?? Math.max(...films.map(f => f.year));
    const bins = new Map;
    for (let y = min; y <= max; y++) bins.set(y, []);
    for (const f of films) {
        if (!bins.has(f.year)) bins.set(f.year, []);
        bins.get(f.year).push(f);
    }
    return [ ...bins ].sort((a, b) => a[0] - b[0]).map(([year, items]) => ({
        year: year,
        items: items,
        count: items.length
    }));
}

export function makeLayout(films, mode = "spiral", options = {}) {
    if (mode === "spiral") {
        prepareTubeContext(films);
        return films.map((film, i) => ({
            film: film,
            index: i,
            target: tubeFrame(i, films.length, options.phase || 0)
        }));
    }
    if (mode === "cylinder") {
        const scale = densityScale(films.length), lanes = Math.max(5, Math.round(5 * scale)), columns = Math.ceil(films.length / lanes), radius = 600 * scale, step = 19.6 / radius;
        return films.map((film, i) => {
            const col = Math.floor(i / lanes), a = (col - (columns - 1) / 2) * step + .3;
            return {
                film: film,
                index: i,
                target: {
                    x: Math.cos(a) * radius,
                    y: -(a - .3) / TAU * 148 * scale + (i % lanes - (lanes - 1) / 2) * 28,
                    z: Math.sin(a) * radius,
                    angle: a,
                    w: 18,
                    h: 27,
                    normal: {
                        x: Math.cos(a),
                        y: 0,
                        z: Math.sin(a)
                    }
                }
            };
        });
    }
    const columns = yearColumns(films, options), peak = Math.max(1, ...columns.map(b => b.count)), middle = (columns[0]?.year + columns.at(-1)?.year) / 2 || 0;
    return columns.flatMap(b => b.items.map((film, i) => ({
        film: film,
        index: i,
        target: {
            x: (b.year - middle) * 13,
            y: (i + .5) * 17,
            z: 0,
            angle: -Math.PI / 2,
            w: 10,
            h: 15
        }
    })));
}

export function makeGraph(films, universes, {threeD: threeD = false, pins: pins = new Map, yearFrom: yearFrom = -Infinity, yearTo: yearTo = Infinity, contextFilms: contextFilms = []} = {}) {
    const visible = new Map(films.map(f => [ f.id, f ]));
    const mainIds = new Set(visible.keys()), crossoverIds = new Set(universes.find(u => u.id === "alien-predator")?.crossovers?.map(f => f.id) || []);
    const alienVisible = films.some(f => f.memberships?.some(m => m.universeId === "alien-predator" && /alien/.test(m.continuity))), predatorVisible = films.some(f => f.memberships?.some(m => m.universeId === "alien-predator" && /predator/.test(m.continuity)));
    if (alienVisible && predatorVisible) for (const film of contextFilms) if (film.scope !== "excluded" && crossoverIds.has(film.id) && film.year >= yearFrom && film.year <= yearTo) visible.set(film.id, film);
    const presentGroups = new Set(universes.filter(u => (u.workIds || []).some(id => mainIds.has(id))).map(u => u.id));
    for (const film of contextFilms) if (film.scope === "universe-extra" && film.year >= yearFrom && film.year <= yearTo && (film.universeIds || []).filter(id => presentGroups.has(id)).length > 1) {
        visible.set(film.id, film);
        crossoverIds.add(film.id);
    }
    const graphCollections = universes.flatMap(u => u.id === "alien-predator" ? [ "alien", "predator" ].map(branch => ({
        ...u,
        id: branch,
        collectionId: u.id,
        label: branch === "alien" ? "Чужой" : "Хищник",
        workIds: (u.workIds || []).filter(id => {
            const m = visible.get(id)?.memberships?.find(m => m.universeId === u.id);
            return m && (branch === "alien" ? /alien|avp/.test(m.continuity) : /predator|avp/.test(m.continuity));
        })
    })) : [ u ]);
    const groups = graphCollections.map(u => ({
        ...u,
        visible: (u.workIds || []).filter(id => visible.has(id))
    })).filter(u => u.visible.length);
    const nodes = [], edges = [], byId = new Map, centers = new Map, many = groups.length > 1;
    const parent = new Map(groups.map(u => [ u.id, u.id ])), root = id => parent.get(id) === id ? id : (parent.set(id, root(parent.get(id))), 
    parent.get(id));
    const owners = new Map;
    for (const u of groups) for (const id of u.visible) {
        const old = owners.get(id);
        if (old) parent.set(root(u.id), root(old)); else owners.set(id, u.id);
    }
    const components = new Map;
    for (const u of groups) {
        const id = root(u.id);
        if (!components.has(id)) components.set(id, []);
        components.get(id).push(u);
    }
    [ ...components.values() ].forEach((component, i) => {
        const count = components.size, a = i * Math.PI * (3 - Math.sqrt(5)), r = count > 1 ? Math.sqrt(i + .5) * 205 : 0, t = 1 - 2 * (i + .5) / Math.max(1, count), R = count > 1 ? Math.max(310, Math.sqrt(count) * 110) : 0, radial = Math.sqrt(Math.max(0, 1 - t * t)), anchor = threeD ? {
            x: Math.cos(a) * radial * R,
            y: t * R,
            z: Math.sin(a) * radial * R
        } : {
            x: Math.cos(a) * r,
            y: Math.sin(a) * r * .8,
            z: 0
        };
        component.forEach((u, j) => {
            const offset = (j - (component.length - 1) / 2) * 275, center = {
                x: anchor.x + offset,
                y: anchor.y,
                z: anchor.z + (threeD ? offset * .14 : 0)
            };
            centers.set(u.id, center);
            const hub = {
                id: "universe:" + u.id,
                universe: u,
                ...center,
                kind: "hub"
            };
            nodes.push(hub);
            byId.set(hub.id, hub);
        });
    });
    groups.forEach(u => {
        const center = centers.get(u.id), items = u.visible.map(id => visible.get(id)).sort((a, b) => a.year - b.year || a.title.localeCompare(b.title, "ru"));
        items.forEach((film, i) => {
            let node = byId.get(film.id);
            if (!node) {
                const a = i * Math.PI * (3 - Math.sqrt(5)), r = (many ? 23 : 45) + Math.sqrt(i + 1) * (many ? 9 : 18), t = 1 - 2 * (i + .5) / Math.max(1, items.length), R = (many ? 52 : 125) + Math.sqrt(items.length) * 7, rr = Math.sqrt(Math.max(0, 1 - t * t));
                node = {
                    id: film.id,
                    film: film,
                    kind: "film",
                    ...threeD ? {
                        x: center.x + Math.cos(a) * rr * R,
                        y: center.y + t * R,
                        z: center.z + Math.sin(a) * rr * R
                    } : {
                        x: center.x + Math.cos(a) * r,
                        y: center.y + Math.sin(a) * r,
                        z: 0
                    },
                    w: many ? 14 : 22,
                    h: many ? 21 : 33,
                    context: !mainIds.has(film.id),
                    bridge: crossoverIds.has(film.id)
                };
                nodes.push(node);
                byId.set(node.id, node);
            }
            edges.push({
                source: "universe:" + u.id,
                target: node.id,
                type: node.bridge ? "crossover" : "membership",
                universe: u.id,
                evidenceIds: node.bridge ? [ node.id ] : undefined
            });
        });
    });
    for (const node of nodes.filter(n => n.kind === "film")) {
        const hubs = edges.filter(e => e.target === node.id).map(e => byId.get(e.source));
        if (hubs.length > 1) {
            const center = hubs.reduce((a, h) => ({
                x: a.x + h.x / hubs.length,
                y: a.y + h.y / hubs.length,
                z: a.z + h.z / hubs.length
            }), {
                x: 0,
                y: 0,
                z: 0
            });
            const bridges = nodes.filter(n => n.bridge), offset = node.bridge ? (bridges.indexOf(node) - (bridges.length - 1) / 2) * 45 : 0;
            Object.assign(node, {
                x: center.x,
                y: center.y + offset,
                z: center.z
            });
        }
    }
    for (const node of nodes) {
        const pinned = pins.get((threeD ? "3:" : "2:") + node.id);
        if (pinned) Object.assign(node, pinned);
        if (!threeD) node.z = 0;
    }
    return {
        nodes: nodes,
        edges: edges,
        groups: groups,
        unlinked: films.length - nodes.filter(n => n.kind === "film" && mainIds.has(n.id)).length,
        contextCount: nodes.filter(n => n.context).length
    };
}