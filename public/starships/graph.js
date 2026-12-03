"use strict";

const graphTr = (ru, en) => typeof window !== "undefined" && window.atlasT ? window.atlasT(ru, en) : ru;

const graphText = value => typeof window !== "undefined" && window.atlasText ? window.atlasText(value) : String(value ?? "");

async function graphImportThree() {
    let last;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            return await import(`./vendor/three.module.js${attempt ? `?retry=${attempt}` : ""}`);
        } catch (error) {
            last = error;
            if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1e3 * (attempt + 1)));
        }
    }
    throw last;
}

const GRAPH_PREVIEWS = {
    "star-wars-millennium-falcon": "assets/graph-previews/millennium-falcon.gif",
    "star-wars-star-destroyer": "assets/graph-previews/star-destroyer.jpg",
    "star-wars-tantive-iv-blockade-runner": "assets/graph-previews/tantive-iv.gif",
    "star-wars-tie-advanced-x1": "assets/graph-previews/tie-advanced.jpg",
    "star-wars-tie-fighter": "assets/graph-previews/tie-fighter.jpg",
    "star-wars-x-wing": "assets/graph-previews/x-wing.gif"
};

const GRAPH_DIRECTIONS = Array.from({
    length: 32
}, (_, i) => {
    const z = 1 - 2 * (i + .5) / 32, angle = i * 2.399963229728653, ring = Math.sqrt(1 - z * z);
    return {
        x: Math.cos(angle) * ring,
        y: Math.sin(angle) * ring,
        z: z
    };
});

const GRAPH_MIN_SHIP_PIXELS = 12;

function packUniversesAroundCenter(items, gap = 140) {
    if (!items.length) return;
    packGraphVolumes(items, gap, "Star Trek");
    if (items.length === 1) return;
    const first = items.find(item => item.name === "Star Trek") || items[0];
    const second = items.find(item => item.name === "Star Wars" && item !== first) || items.find(item => item !== first);
    const delta = {
        x: second.center.x - first.center.x,
        y: second.center.y - first.center.y,
        z: second.center.z - first.center.z
    };
    const distance = Math.hypot(delta.x, delta.y, delta.z);
    const axis = {
        x: delta.x / distance,
        y: delta.y / distance,
        z: delta.z / distance
    };
    const along = (distance + first.radius - second.radius) / 2;
    const origin = {
        x: first.center.x + axis.x * along,
        y: first.center.y + axis.y * along,
        z: first.center.z + axis.z * along
    };
    const reference = Math.abs(axis.y) < .95 ? {
        x: 0,
        y: 1,
        z: 0
    } : {
        x: 0,
        y: 0,
        z: 1
    };
    const projection = axis.x * reference.x + axis.y * reference.y + axis.z * reference.z;
    const vertical = {
        x: reference.x - axis.x * projection,
        y: reference.y - axis.y * projection,
        z: reference.z - axis.z * projection
    };
    const length = Math.hypot(vertical.x, vertical.y, vertical.z);
    vertical.x /= length;
    vertical.y /= length;
    vertical.z /= length;
    const depth = {
        x: axis.y * vertical.z - axis.z * vertical.y,
        y: axis.z * vertical.x - axis.x * vertical.z,
        z: axis.x * vertical.y - axis.y * vertical.x
    };
    for (const item of items) {
        const p = {
            x: item.center.x - origin.x,
            y: item.center.y - origin.y,
            z: item.center.z - origin.z
        };
        const dot = v => p.x * v.x + p.y * v.y + p.z * v.z;
        item.center = {
            x: dot(axis),
            y: dot(vertical),
            z: dot(depth)
        };
    }
}

function packGraphVolumes(items, gap, preferredKey = null) {
    const placed = [];
    items.sort((a, b) => Number(b.key === preferredKey) - Number(a.key === preferredKey) || b.radius - a.radius || a.key.localeCompare(b.key));
    for (const item of items) {
        if (!placed.length) {
            item.center = {
                x: 0,
                y: 0,
                z: 0
            };
            placed.push(item);
            continue;
        }
        let best = null, bestScore = Infinity;
        for (const base of placed) for (const direction of GRAPH_DIRECTIONS) {
            const distance = base.radius + item.radius + gap;
            const candidate = {
                x: base.center.x + direction.x * distance,
                y: base.center.y + direction.y * distance,
                z: base.center.z + direction.z * distance
            };
            if (placed.some(other => {
                const x = candidate.x - other.center.x, y = candidate.y - other.center.y, z = candidate.z - other.center.z;
                const minimum = item.radius + other.radius + gap - .001;
                return x * x + y * y + z * z < minimum * minimum;
            })) continue;
            const radius = Math.hypot(candidate.x, candidate.y, candidate.z);
            const score = radius + Math.abs(Math.abs(candidate.z) - radius * .5) * .08;
            if (score < bestScore) {
                best = candidate;
                bestScore = score;
            }
        }
        if (!best) {
            const edge = Math.max(...placed.map(p => p.center.x + p.radius));
            best = {
                x: edge + item.radius + gap,
                y: 0,
                z: 0
            };
        }
        item.center = best;
        placed.push(item);
    }
    return placed.length ? Math.max(...placed.map(item => Math.hypot(item.center.x, item.center.y, item.center.z) + item.radius)) : 0;
}

function graphCloudPoints(count, key = "group") {
    if (count === 1) return [ {
        x: 0,
        y: 0,
        z: 0
    } ];
    let seed = 2166136261;
    for (const c of key) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
    const random = () => {
        seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
        return seed / 4294967296;
    };
    const points = [];
    let radius = 39 * Math.cbrt(count) + 18, attempts = 0;
    while (points.length < count) {
        if (++attempts > count * 180) {
            radius *= 1.1;
            attempts = 0;
        }
        const p = {
            x: (random() * 2 - 1) * radius,
            y: (random() * 2 - 1) * radius,
            z: (random() * 2 - 1) * radius
        };
        if (Math.hypot(p.x, p.y, p.z) > radius || points.some(q => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 34)) continue;
        points.push(p);
    }
    return points;
}

function graphVisualSize(ship, mode = "readable", maxLength = 32e4) {
    const length = Number(ship.length);
    if (!Number.isFinite(length) || length <= 0) return 24;
    if (mode === "linear") return 105 * length / Math.max(maxLength, 1);
    return Math.max(19, Math.min(52, 19 + 5.8 * Math.log10(length)));
}

function graphSpriteWidth(ship, entry, mode, maxLength, ratio = 1, minVisualSize = 0) {
    const fraction = ship.dimension === "height" ? entry?.contentHeight : entry?.contentWidth;
    const projection = mode === "linear" && Number.isFinite(ship.imagePhysicalRatio) && ship.imagePhysicalRatio > 0 ? ship.imagePhysicalRatio : 1;
    const visualSize = Math.max(graphVisualSize(ship, mode, maxLength) * projection, minVisualSize);
    return visualSize * (ship.dimension === "height" ? ratio : 1) / Math.max(.005, fraction || .75);
}

function graphTileViewport(atlas, tile) {
    const w = atlas.tileWidth, h = atlas.tileHeight;
    const clip = tile.clip || {
        x: 1,
        y: 1,
        w: w - 2,
        h: h - 2
    };
    return {
        u: (tile.column * w + clip.x) / (w * atlas.cols),
        v: 1 - (tile.row * h + clip.y + clip.h) / (h * atlas.rows),
        width: clip.w / (w * atlas.cols),
        height: clip.h / (h * atlas.rows),
        ratio: tile.clip ? clip.w / clip.h : w / h
    };
}

function graphConfigureSpriteMaterial(T, material, region, blackBackground) {
    material.onBeforeCompile = shader => {
        const key = blackBackground ? "\nif (max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) < 0.065) discard;" : "";
        if (region) {
            shader.uniforms.graphAtlasRegion = {
                value: new T.Vector4(region.u, region.v, region.width, region.height)
            };
            shader.fragmentShader = shader.fragmentShader.replace("#include <map_pars_fragment>", "#include <map_pars_fragment>\nuniform vec4 graphAtlasRegion;");
        }
        const map = region ? "#ifdef USE_MAP\nvec4 sampledDiffuseColor = texture2D( map, graphAtlasRegion.xy + vMapUv * graphAtlasRegion.zw );\ndiffuseColor *= sampledDiffuseColor;\n#endif" : "#include <map_fragment>";
        shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", map + key + "\ndiffuseColor.a = smoothstep(0.035, 0.35, diffuseColor.a);");
    };
    material.customProgramCacheKey = () => `${region ? "shared-atlas" : "individual"}-${blackBackground ? "black" : "transparent"}-v3`;
}

function graphCenterProjection(camera, rect, leftInset = 0, rightInset = 0) {
    if (!camera?.setViewOffset || !rect.width || !rect.height) return;
    if (rect.width <= 850) {
        camera.clearViewOffset();
        return;
    }
    const shift = Math.max(-rect.width * .2, Math.min(rect.width * .2, (leftInset - rightInset) / 2));
    camera.setViewOffset(rect.width, rect.height, -shift, 0, rect.width, rect.height);
}

function graphUniverseAt(T, graph, rect, clientX, clientY) {
    if (!T || !graph || !rect.width || !rect.height || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    const mouse = new T.Vector2((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    const camera = graph.camera(), ray = new T.Raycaster;
    camera.updateMatrixWorld();
    ray.setFromCamera(mouse, camera);
    let closest = null, best = Infinity;
    for (const node of graph.graphData().nodes) {
        if (node.kind !== "universe" || !node.cluster) continue;
        const sphere = new T.Sphere(new T.Vector3(node.x, node.y, node.z), Math.max(75, node.cluster.radius));
        const point = ray.ray.intersectSphere(sphere, new T.Vector3);
        if (!point) continue;
        const distance = ray.ray.origin.distanceToSquared(point);
        if (distance < best) {
            best = distance;
            closest = node;
        }
    }
    return closest;
}

function graphPaintUniverseSelectionLabel(label, name) {
    const ctx = label.userData.labelContext;
    ctx.clearRect(0, 0, 1024, 160);
    ctx.font = "600 78px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#edf6fc";
    ctx.shadowColor = "#101112";
    ctx.shadowBlur = 12;
    ctx.fillText(graphText(name), 512, 80, 980);
    label.material.map.needsUpdate = true;
}

function graphCreateUniverseSelectionLabel(T, node) {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 160;
    const texture = new T.CanvasTexture(canvas);
    const material = new T.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false
    });
    const label = new T.Sprite(material);
    label.userData.labelContext = canvas.getContext("2d");
    label.renderOrder = 501;
    label.frustumCulled = false;
    label.raycast = () => {};
    graphPaintUniverseSelectionLabel(label, node.name);
    return label;
}

function graphCreateUniverseRing(T, radius, opacity, order) {
    const geometry = new T.RingGeometry(.995, 1, 96);
    const material = new T.MeshBasicMaterial({
        color: 8702188,
        transparent: true,
        opacity: opacity,
        depthTest: false,
        depthWrite: false,
        side: T.DoubleSide
    });
    const ring = new T.Mesh(geometry, material);
    ring.scale.setScalar(radius);
    ring.raycast = () => {};
    ring.renderOrder = order;
    ring.frustumCulled = false;
    return ring;
}

function graphUniverseUnitsPerPixel(camera, position, height) {
    if (!camera || !height) return 0;
    const projectionY = Math.abs(camera.projectionMatrix.elements[5]);
    if (!projectionY) return 0;
    if (camera.isOrthographicCamera) return 2 / (projectionY * height);
    const depth = -position.clone().applyMatrix4(camera.matrixWorldInverse).z;
    return depth > 0 ? 2 * depth / (projectionY * height) : 0;
}

function graphResizeUniverseLabel(label, camera, height, radius, selected) {
    if (!label) return;
    const unit = graphUniverseUnitsPerPixel(camera, label.position, height);
    label.visible = unit > 0;
    if (!unit) return;
    const radiusPx = radius / unit;
    const fontPx = selected ? Math.max(14, Math.min(22, 14 + (radiusPx - 140) * .04)) : 14;
    const heightWorld = fontPx * (160 / 78) * unit;
    label.scale.set(heightWorld * (1024 / 160), heightWorld, 1);
}

function graphLinkDistance(link) {
    if (link.kind === "membership") return Math.max(34, (link.source?.cluster?.radius || 60) * .7);
    if (link.kind === "group") return Math.max(55, Math.hypot(link.source.x - link.target.x, link.source.y - link.target.y, link.source.z - link.target.z));
    return Math.max(60, Math.min(300, Math.hypot(link.source.x - link.target.x, link.source.y - link.target.y, link.source.z - link.target.z) * .85));
}

function graphLinkStrength(link) {
    if (link.kind === "universe-membership") return 0;
    return link.kind === "membership" ? .07 : link.kind === "group" ? .04 : link.kind === "opposition" ? .012 : .045;
}

function createGraphCenterForce() {
    let nodes = [];
    function force(alpha) {
        const children = new Map;
        for (const node of nodes) if (node.parentId) {
            let sum = children.get(node.parentId);
            if (!sum) children.set(node.parentId, sum = {
                x: 0,
                y: 0,
                z: 0,
                count: 0
            });
            sum.x += node.x;
            sum.y += node.y;
            sum.z += node.z;
            sum.count++;
        }
        for (const node of nodes) {
            const sum = children.get(node.id);
            if (sum) {
                const k = .045 * alpha;
                node.vx += (sum.x / sum.count - node.x) * k;
                node.vy += (sum.y / sum.count - node.y) * k;
                node.vz += (sum.z / sum.count - node.z) * k;
            }
            if (node.kind === "universe" && node.home) {
                const k = .002 * alpha;
                node.vx += (node.home.x - node.x) * k;
                node.vy += (node.home.y - node.y) * k;
                node.vz += (node.home.z - node.z) * k;
            }
        }
    }
    force.initialize = value => {
        nodes = value;
    };
    return force;
}

function graphRelationCurvature(link) {
    return link.curvature ?? (link.kind === "opposition" ? -.16 : link.kind === "alliance" ? .16 : link.kind === "cooperation" ? .1 : 0);
}

function graphPickOrbitTarget(THREE, graph, rect, clientX, clientY) {
    if (!rect.width || !rect.height) return null;
    const mouse = new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, 1 - (clientY - rect.top) / rect.height * 2);
    const camera = graph.camera(), controls = graph.controls(), ray = new THREE.Raycaster;
    camera.updateMatrixWorld();
    ray.setFromCamera(mouse, camera);
    const objects = graph.graphData().nodes.map(n => n.__threeObj).filter(Boolean);
    for (const hit of ray.intersectObjects(objects, true)) {
        let object = hit.object;
        while (object && !Object.prototype.hasOwnProperty.call(object, "__graphObjType")) object = object.parent;
        const node = object?.__graphObjType === "node" ? object.__data : null;
        if (node && [ node.x, node.y, node.z ].every(Number.isFinite)) return new THREE.Vector3(node.x, node.y, node.z);
    }
    const normal = camera.getWorldDirection(new THREE.Vector3);
    const plane = (new THREE.Plane).setFromNormalAndCoplanarPoint(normal, controls.target);
    return ray.ray.intersectPlane(plane, new THREE.Vector3);
}

function graphLayoutSignature(ships, factions, alliances = [], oppositions = [], events = []) {
    const byId = (a, b) => String(a[0]).localeCompare(String(b[0]));
    return JSON.stringify({
        version: 3,
        ships: ships.map(s => [ s.id, s.name, s.universe ]).sort(byId),
        factions: factions.map(f => [ f.id, f.name, f.universe, f.color, f.members, f.relatedMembers || [] ]),
        alliances: alliances.map(a => [ a.source, a.target, !!a.placement ]),
        oppositions: oppositions.map(a => [ a.source, a.target ]),
        events: events.map(e => [ e.source, e.target ])
    });
}

function graphRestoreLayout(cache, ships, factions, alliances, oppositions, events) {
    if (!cache || cache.signature !== graphLayoutSignature(ships, factions, alliances, oppositions, events)) return null;
    const byShip = new Map(ships.map(ship => [ ship.id, ship ]));
    const byFaction = new Map(factions.map(faction => [ faction.id, faction ]));
    const nodes = cache.layout.nodes.map(node => ({
        ...node,
        ...node.ship ? {
            ship: byShip.get(node.ship)
        } : {},
        ...node.faction ? {
            faction: byFaction.get(node.faction)
        } : {}
    }));
    if (nodes.some(n => n.kind === "ship" && !n.ship || n.kind === "faction" && !n.faction)) return null;
    return {
        ...cache.layout,
        nodes: nodes,
        links: cache.layout.links.map(link => ({
            ...link
        }))
    };
}

function buildGraphLayout(ships, factions, alliances = [], oppositions = [], events = []) {
    const byUniverse = new Map, shipFaction = new Map, universeCounts = new Map;
    const shipById = new Map(ships.map(ship => [ ship.id, ship ]));
    for (const ship of ships) universeCounts.set(ship.universe, (universeCounts.get(ship.universe) || 0) + 1);
    const importantSides = new Set([ ...alliances, ...oppositions ].flatMap(link => [ link.source, link.target ]));
    for (const faction of factions) for (const id of faction.members || []) if (!shipFaction.has(id)) shipFaction.set(id, faction);
    for (const event of events) for (const id of [ event.source, event.target ]) {
        const faction = shipFaction.get(id);
        if (faction) importantSides.add(faction.id);
    }
    for (const ship of ships) {
        if (!byUniverse.has(ship.universe)) byUniverse.set(ship.universe, new Map);
        const faction = shipFaction.get(ship.id), known = !!faction && faction.members.length === 1 && !importantSides.has(faction.id) && universeCounts.get(ship.universe) > 1;
        const id = known ? "known-singletons" : faction?.id || "unassigned";
        const groups = byUniverse.get(ship.universe);
        if (!groups.has(id)) groups.set(id, {
            faction: known ? null : faction,
            known: known,
            ships: []
        });
        groups.get(id).ships.push(ship);
    }
    for (const faction of factions) {
        const shared = (faction.relatedMembers || []).filter(id => shipById.get(id)?.universe === faction.universe && shipFaction.get(id)?.id !== faction.id);
        if (!shared.length) continue;
        const groups = byUniverse.get(faction.universe);
        if (!groups) continue;
        if (!groups.has(faction.id)) groups.set(faction.id, {
            faction: faction,
            known: false,
            ships: []
        });
        groups.get(faction.id).sharedShips = shared;
    }
    const universes = [];
    for (const [name, byFaction] of byUniverse) {
        const groups = [ ...byFaction.values() ].sort((a, b) => !a.faction - !b.faction || (a.faction?.name || "").localeCompare(b.faction?.name || ""));
        for (const group of groups) {
            group.ships.sort((a, b) => a.name.localeCompare(b.name));
            group.key = group.faction?.id || (group.known ? "known:" : "unassigned:") + name;
            group.points = graphCloudPoints(group.ships.length, group.key);
            group.radius = Math.max(22, ...group.points.map(p => Math.hypot(p.x, p.y, p.z) + 20));
        }
        const parents = new Map(groups.map(g => [ g.key, g.key ]));
        const root = id => {
            while (parents.get(id) !== id) id = parents.get(id);
            return id;
        };
        for (const ally of alliances) if (ally.placement && parents.has(ally.source) && parents.has(ally.target)) {
            const a = root(ally.source), b = root(ally.target);
            if (a !== b) parents.set(b, a);
        }
        const communities = new Map;
        for (const group of groups) {
            const id = root(group.key);
            group.community = id;
            if (!communities.has(id)) communities.set(id, {
                key: id,
                groups: []
            });
            communities.get(id).groups.push(group);
        }
        for (const community of communities.values()) community.radius = packGraphVolumes(community.groups, 18);
        const packed = [ ...communities.values() ], radius = packGraphVolumes(packed, 42);
        universes.push({
            key: name,
            name: name,
            groups: groups,
            communities: packed,
            radius: Math.max(165, radius + 25)
        });
    }
    if (!universes.length) return {
        nodes: [],
        links: [],
        universes: 0,
        factionCount: 0,
        assigned: 0
    };
    packUniversesAroundCenter(universes);
    const nodes = [], links = [];
    let assigned = 0, factionCount = 0;
    for (const universe of universes) {
        const {x: ux, y: uy, z: uz} = universe.center;
        const hub = {
            id: "universe:" + universe.name,
            name: universe.name,
            kind: "universe",
            x: ux,
            y: uy,
            z: uz,
            home: {
                x: ux,
                y: uy,
                z: uz
            },
            cluster: {
                x: ux,
                y: uy,
                z: uz,
                radius: universe.radius
            }
        };
        nodes.push(hub);
        const occupiedLabels = [ {
            x: ux,
            y: uy
        } ];
        for (const community of universe.communities) for (const group of community.groups) {
            const gx = ux + community.center.x + group.center.x, gy = uy + community.center.y + group.center.y, gz = uz + community.center.z + group.center.z;
            let parent = hub.id;
            if (group.faction || universe.groups.some(item => item.faction) || group.known && universe.groups.length > 1) {
                if (group.faction) factionCount++;
                parent = group.faction ? "faction:" + group.faction.id : (group.known ? "known:" : "unassigned:") + universe.name;
                const centroid = group.points.reduce((sum, p) => ({
                    x: sum.x + p.x / group.points.length,
                    y: sum.y + p.y / group.points.length,
                    z: sum.z + p.z / group.points.length
                }), {
                    x: 0,
                    y: 0,
                    z: 0
                });
                let mx = gx + centroid.x, my = gy + centroid.y, mz = gz + centroid.z;
                if (Math.abs(mx - ux) < 110 && Math.abs(my - uy) < 36 && Math.abs(mz - uz) < 60) {
                    const sign = mx < ux ? -1 : 1;
                    mx = ux + sign * 130;
                }
                const baseX = mx, baseY = my;
                for (let attempt = 1; attempt <= 512 && occupiedLabels.some(p => Math.abs(p.x - mx) < 110 && Math.abs(p.y - my) < 42); attempt++) {
                    const radius = Math.sqrt(attempt), angle = attempt * 2.399963229728653;
                    mx = baseX + 112 * radius * Math.cos(angle);
                    my = baseY + 44 * radius * Math.sin(angle);
                }
                occupiedLabels.push({
                    x: mx,
                    y: my
                });
                nodes.push({
                    id: parent,
                    name: group.faction?.name || (group.known ? "Другие известные группы" : "Принадлежность не определена"),
                    kind: group.faction ? "faction" : group.known ? "known" : "unassigned",
                    faction: group.faction,
                    universe: universe.name,
                    color: group.faction?.color || "#82939f",
                    x: mx,
                    y: my,
                    z: mz,
                    parentId: hub.id,
                    markerOffset: {
                        x: mx - gx - centroid.x,
                        y: my - gy - centroid.y,
                        z: mz - gz - centroid.z
                    },
                    community: group.community,
                    cluster: {
                        x: gx,
                        y: gy,
                        z: gz,
                        radius: group.radius
                    }
                });
                links.push({
                    source: hub.id,
                    target: parent,
                    kind: "group"
                });
            }
            group.ships.forEach((ship, i) => {
                const point = group.points[i], faction = shipFaction.get(ship.id);
                nodes.push({
                    id: ship.id,
                    name: ship.name,
                    kind: "ship",
                    ship: ship,
                    faction: faction,
                    color: faction?.color || "#9bb6ca",
                    x: gx + point.x,
                    y: gy + point.y,
                    z: gz + point.z,
                    parentId: parent
                });
                links.push({
                    source: parent,
                    target: ship.id,
                    kind: "membership"
                });
                if (parent !== hub.id) links.push({
                    source: hub.id,
                    target: ship.id,
                    kind: "universe-membership"
                });
                if (faction) assigned++;
            });
            for (const id of group.sharedShips || []) links.push({
                source: parent,
                target: id,
                kind: "membership"
            });
        }
    }
    return {
        nodes: nodes,
        links: links,
        universes: universes.length,
        factionCount: factionCount,
        assigned: assigned
    };
}

class AtlasGraph {
    constructor({canvas: canvas, status: status, stats: stats, info: info, onShip: onShip, onUniverse: onUniverse}) {
        Object.assign(this, {
            canvas: canvas,
            status: status,
            stats: stats,
            info: info,
            onShip: onShip,
            onUniverse: onUniverse
        });
        this.active = false;
        this.ships = [];
        this.events = [];
        this.graph = null;
        this.token = 0;
        this.onlyConflicts = document.querySelector("#graphConflicts");
        this.motion = document.querySelector("#graphMotion");
        this.showMembership = document.querySelector("#graphMembership");
        this.showOppositions = document.querySelector("#graphOppositions");
        this.showAlliances = document.querySelector("#graphAlliances");
        this.sizeMode = "readable";
        this.shipObjects = new Map;
        this.sizeButtons = {
            readable: document.querySelector("#graphSizeReadable"),
            linear: document.querySelector("#graphSizeLinear")
        };
        this.eventList = document.querySelector("#graphEvents");
        this.sourceList = document.querySelector("#graphSources");
        this.defaultMotion = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!this.motion.dataset.linkExplicit) this.motion.checked = this.defaultMotion;
        this.onlyConflicts.addEventListener("change", () => this.scheduleDraw());
        this.motion.addEventListener("change", () => this.updateMotion());
        this.showMembership.addEventListener("change", () => this.updateLinks());
        this.showOppositions.addEventListener("change", () => this.updateLinks());
        this.showAlliances.addEventListener("change", () => this.updateLinks());
        for (const [mode, button] of Object.entries(this.sizeButtons)) button.addEventListener("click", () => this.setSizeMode(mode));
        document.querySelector("#graphFit").addEventListener("click", () => this.fit());
        document.querySelector("#graphZoomIn").addEventListener("click", () => this.zoomBy(.72));
        document.querySelector("#graphZoomOut").addEventListener("click", () => this.zoomBy(1.38));
        this.zoomValue = document.querySelector("#graphZoomValue");
        this.pickCenterButton = document.querySelector("#graphPickCenter");
        this.pickCenterButton.addEventListener("click", () => this.setPickingCenter(!this.pickingCenter));
        this.canvas.addEventListener("click", event => {
            if (!this.pickingCenter) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            this.setOrbitCenter(event.clientX, event.clientY);
            this.setPickingCenter(false);
        }, true);
        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && this.pickingCenter) this.setPickingCenter(false);
        });
        document.addEventListener("visibilitychange", () => this.syncAnimation());
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(canvas);
        this.canvas.addEventListener("pointerdown", event => {
            if (this.pickingCenter) event.stopPropagation();
        }, true);
        this.canvas.addEventListener("pointerdown", () => {
            this.pendingFit = false;
        });
        this.canvas.addEventListener("pointermove", event => {
            if (event.pointerType === "touch" || event.buttons) {
                this.hoverPointer = null;
                this.clearUniverseHover();
                return;
            }
            this.hoverPointer = {
                clientX: event.clientX,
                clientY: event.clientY
            };
            this.scheduleUniverseHover();
        });
        this.canvas.addEventListener("pointerleave", () => {
            this.hoverPointer = null;
            this.clearUniverseHover();
        });
        this.canvas.addEventListener("wheel", () => {
            this.pendingFit = false;
        }, {
            passive: true
        });
    }
    async init() {
        if (this.loading) return this.loading;
        this.loading = (async () => {
            const [THREE, response, previews, factionData, atlas, sources, preparedLayout] = await Promise.all([ graphImportThree(), fetch("data/relations.json", {
                cache: "no-store"
            }), fetch("data/graph-previews.json", {
                cache: "no-store"
            }).then(r => r.ok ? r.json() : {}).catch(() => ({})), fetch("data/factions.json", {
                cache: "no-store"
            }).then(r => r.ok ? r.json() : {
                factions: [],
                oppositions: []
            }).catch(() => ({
                factions: [],
                oppositions: []
            })), fetch("data/graph-atlas.json", {
                cache: "no-store"
            }).then(r => r.ok ? r.json() : null).catch(() => null), fetch("data/universe-sources.json", {
                cache: "no-store"
            }).then(r => r.ok ? r.json() : {}).catch(() => ({})), fetch("data/graph-layout.json", {
                cache: "no-store"
            }).then(r => r.ok ? r.json() : null).catch(() => null) ]);
            if (!response.ok) throw new Error(graphTr("Не удалось загрузить сведения о связях", "Could not load relationship data"));
            this.THREE = THREE;
            window.THREE = THREE;
            const data = await response.json();
            this.events = data.events;
            this.previews = previews;
            this.factions = factionData.factions;
            this.oppositions = factionData.oppositions;
            this.alliances = factionData.alliances || [];
            this.cooperations = factionData.cooperations || [];
            this.atlas = atlas;
            this.universeSources = sources;
            this.preparedLayout = preparedLayout;
            this.factionByShip = new Map;
            for (const faction of this.factions) for (const id of faction.members) if (!this.factionByShip.has(id)) this.factionByShip.set(id, faction);
            this.secondaryFactionsByShip = new Map;
            for (const faction of this.factions) for (const id of faction.relatedMembers || []) {
                if (!this.secondaryFactionsByShip.has(id)) this.secondaryFactionsByShip.set(id, []);
                this.secondaryFactionsByShip.get(id).push(faction);
            }
            if (typeof window.ForceGraph3D !== "function") await new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = "vendor/3d-force-graph.min.js";
                script.onload = resolve;
                script.onerror = () => reject(new Error(graphTr("Не удалось загрузить 3D-движок", "Could not load the 3D engine")));
                document.head.append(script);
            });
            this.textureLoader = new THREE.TextureLoader;
            this.textureLoader.setCrossOrigin("anonymous");
            this.textureCache = new Map;
            this.nodeGeometry = new THREE.SphereGeometry(2.2, 10, 8);
            this.atlasPromise = atlas ? Promise.all(atlas.sheets.map(url => new Promise(resolve => {
                const current = atlas.revision ? `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(atlas.revision)}` : url;
                this.textureLoader.load(current, texture => {
                    texture.generateMipmaps = false;
                    texture.minFilter = THREE.LinearFilter;
                    resolve(texture);
                }, undefined, () => resolve(null));
            }))) : Promise.resolve([]);
            this.graph = window.ForceGraph3D({
                controlType: "orbit"
            })(this.canvas).backgroundColor("#101112").showNavInfo(false).numDimensions(3).nodeId("id").nodeLabel(n => this.nodeLabel(n)).nodeThreeObject(n => this.nodeObject(n)).linkColor(l => l.kind === "attack" ? "#ffae69" : l.kind === "battle" ? "#f3cf84" : l.kind === "opposition" ? "#e385a8" : l.kind === "alliance" || l.kind === "cooperation" ? "#6cdbba" : "#5a83a0").linkWidth(l => l.kind === "attack" || l.kind === "battle" ? .55 : [ "opposition", "alliance", "cooperation" ].includes(l.kind) ? .45 : l.kind === "universe-membership" ? .08 : .2).linkOpacity(.6).linkCurvature(graphRelationCurvature).linkDirectionalArrowLength(l => l.kind === "attack" ? 4 : 0).linkDirectionalArrowRelPos(.78).linkDirectionalParticleColor(() => "#fff1c2").linkDirectionalParticleWidth(3.5).linkDirectionalParticleSpeed(.009).linkLabel(l => l.title ? this.escape(l.title) : graphTr("Принадлежность к группе", "Membership")).onNodeClick(n => n.kind === "ship" ? this.onShip(n.ship.id) : n.kind === "faction" ? this.showFaction(n.faction) : n.kind === "unassigned" ? this.showUnassigned(n) : n.kind === "known" ? this.showKnown(n) : this.selectUniverse(n)).onBackgroundClick(event => this.focusUniverseAt(event)).onNodeRightClick(() => this.dismissUniverseSelection()).onLinkRightClick(() => this.dismissUniverseSelection()).onBackgroundRightClick(() => this.dismissUniverseSelection()).onNodeDrag((node, delta) => this.handleDrag(node, delta)).onLinkClick(l => this.showLink(l)).onEngineTick(() => {
                this.prunePassiveForceLinks();
                this.refreshMembershipLines();
                this.scheduleScaleRefresh();
            }).d3VelocityDecay(.42).d3AlphaDecay(.07).warmupTicks(0).cooldownTicks(0);
            const camera = this.graph.camera();
            const coarse = window.matchMedia("(pointer: coarse)"), small = window.matchMedia("(max-width: 639px)");
            const updateNodeDrag = () => this.graph.enableNodeDrag(!(coarse.matches || small.matches));
            coarse.addEventListener("change", updateNodeDrag);
            small.addEventListener("change", updateNodeDrag);
            updateNodeDrag();
            if (camera.far < 1e5) {
                camera.far = 1e5;
                camera.updateProjectionMatrix();
            }
            this.graph.d3Force("charge")?.strength(n => n.kind === "ship" ? -75 : -140).distanceMax(220);
            this.graph.d3Force("link")?.distance(graphLinkDistance).strength(graphLinkStrength);
            this.graph.d3Force("center", null);
            this.graph.d3Force("atlas-centers", createGraphCenterForce());
            this.graph.onEngineStop(() => {
                this.dragPhysicsActive = false;
                this.graph.cooldownTicks(0);
                this.refreshMembershipLines();
                this.scheduleScaleRefresh();
            });
            this.graph.controls().addEventListener("change", () => {
                this.scheduleScaleRefresh();
                this.updateZoomValue();
                this.updateUniverseOutline();
                if (this.hoverPointer) this.scheduleUniverseHover();
                if (this.active) window.dispatchEvent(new Event("starship-graph-camera"));
            });
            this.resize();
            this.updateMotion();
            this.updateLinks();
        })();
        try {
            return await this.loading;
        } catch (error) {
            this.loading = null;
            throw error;
        }
    }
    escape(v) {
        return graphText(v).replace(/[&<>"']/g, c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c]));
    }
    nodeLabel(n) {
        if (n.kind === "ship") {
            const size = Number(n.ship.length), unit = n.ship.dimension === "height" ? graphTr("Высота", "Height") : n.ship.dimension === "width" ? graphTr("Ширина", "Width") : n.ship.dimension === "diameter" ? graphTr("Диаметр", "Diameter") : n.ship.dimension === "span" ? graphTr("Размах", "Wingspan") : n.ship.dimension === "extent" ? graphTr("Максимальный габарит", "Maximum extent") : graphTr("Длина", "Length");
            const text = Number.isFinite(size) && size > 0 ? `${unit}: ${n.ship.sizeApproximate ? "≈ " : ""}${size.toLocaleString(graphTr("ru-RU", "en-US"))} ${graphTr("м", "m")}` : graphTr("Размер не указан", "Size unknown");
            const others = (this.secondaryFactionsByShip?.get(n.id) || []).map(f => this.escape(f.name));
            return `${this.escape(n.name)}<br>${this.escape(n.ship.universe)} · ${this.escape(n.ship.origin)}<br>${text}<br>${n.faction ? graphTr("Принадлежность: ", "Affiliation: ") + this.escape(n.faction.name) : graphTr("Принадлежность пока не определена", "Affiliation unknown")}${others.length ? "<br>" + graphTr("Также использовали: ", "Also operated by: ") + others.join(", ") : ""}`;
        }
        return `${n.kind === "faction" ? graphTr("Принадлежность", "Affiliation") : n.kind === "universe" ? graphTr("Вселенная", "Universe") : graphTr("Группа", "Group")}: ${this.escape(n.name)}${n.universe ? "<br>" + graphTr("Вселенная: ", "Universe: ") + this.escape(n.universe) : ""}`;
    }
    paintLabel(record) {
        const {ctx: ctx, node: node, texture: texture} = record;
        ctx.clearRect(0, 0, 512, 120);
        ctx.font = "600 31px Arial";
        ctx.textAlign = "center";
        ctx.fillStyle = "#e4f2fa";
        ctx.fillText(graphText(node.name), 256, 48, 495);
        if (node.universe) {
            ctx.font = "600 31px Arial";
            ctx.fillStyle = "#c5d6e0";
            ctx.fillText(graphText(node.universe), 256, 91, 495);
        }
        texture.needsUpdate = true;
    }
    enqueueTextureSetup(callback) {
        (this.textureQueue ||= []).push(callback);
        if (this.textureFrame) return;
        const run = () => {
            this.textureFrame = null;
            const started = performance.now();
            let count = 0;
            while (this.textureQueue.length && count < 48 && performance.now() - started < 5) {
                this.textureQueue.shift()();
                count++;
            }
            if (this.textureQueue.length) this.textureFrame = requestAnimationFrame(run);
        };
        this.textureFrame = requestAnimationFrame(run);
    }
    nodeObject(n) {
        const T = this.THREE, group = new T.Group;
        const color = new T.Color(n.color || "#8db7d1"), material = n.kind === "ship" ? this.shipMarkerMaterial ||= new T.MeshBasicMaterial : new T.MeshBasicMaterial({
            color: color
        });
        const sphere = new T.Mesh(this.nodeGeometry, material);
        if (n.kind === "ship") sphere.visible = false;
        if (n.kind === "universe") sphere.scale.setScalar(1.5);
        if (n.kind === "faction" || n.kind === "unassigned" || n.kind === "known") sphere.scale.setScalar(1.1);
        group.add(sphere);
        if (n.kind === "universe" || n.kind === "faction" || n.kind === "unassigned" || n.kind === "known") {
            const label = document.createElement("canvas");
            label.width = 512;
            label.height = 120;
            const ctx = label.getContext("2d"), texture = new T.CanvasTexture(label), record = {
                ctx: ctx,
                texture: texture,
                node: n
            };
            (this.labelRecords ||= []).push(record);
            this.paintLabel(record);
            const sprite = new T.Sprite(new T.SpriteMaterial({
                map: texture,
                transparent: true,
                depthTest: false,
                depthWrite: false
            }));
            sprite.renderOrder = 1e3;
            sprite.scale.set(n.kind === "universe" ? 125 : 110, n.kind === "universe" ? 29 : 26, 1);
            sprite.position.y = 15;
            group.add(sprite);
        } else {
            const revision = this.renderRevision;
            const attach = (texture, region = null) => {
                if (!texture || revision !== this.renderRevision) return;
                const spriteMaterial = new T.SpriteMaterial({
                    map: texture,
                    color: 16777215,
                    transparent: false,
                    depthTest: true,
                    depthWrite: true,
                    alphaTest: .025,
                    alphaToCoverage: true
                });
                const blackBackground = !!this.atlas?.entries?.[n.ship.id]?.blackBackground;
                graphConfigureSpriteMaterial(T, spriteMaterial, region, blackBackground);
                const sprite = new T.Sprite(spriteMaterial);
                const atlasTile = this.atlas?.entries?.[n.ship.id];
                const ratio = atlasTile ? graphTileViewport(this.atlas, atlasTile).ratio : Math.max(.35, Math.min(3, (n.ship.imageWidth || 240) / (n.ship.imageHeight || 100)));
                group.add(sprite);
                const record = {
                    ship: n.ship,
                    node: n,
                    sphere: sphere,
                    sprite: sprite,
                    ratio: ratio
                };
                this.shipObjects.set(n.ship.id, record);
                this.applyShipSize(record);
                this.scheduleScaleRefresh();
            };
            const cached = this.textureCache.get(n.ship.id);
            if (cached?.texture) {
                if (this.staggerSprites) this.enqueueTextureSetup(() => attach(cached.texture, cached.region)); else attach(cached.texture, cached.region);
            } else if (cached && !cached.failed) cached.callbacks.push(attach); else if (cached?.failed) return group; else {
                const entry = {
                    callbacks: [ attach ]
                };
                this.textureCache.set(n.ship.id, entry);
                const finish = (texture, region = null) => {
                    if (texture) {
                        entry.texture = texture;
                        entry.region = region;
                    } else entry.failed = true;
                    entry.callbacks.splice(0).forEach(fn => fn(texture, region));
                };
                const tile = this.atlas?.entries?.[n.ship.id];
                const loadTile = sheets => {
                    const base = tile && sheets[tile.sheet];
                    if (base) {
                        finish(base, graphTileViewport(this.atlas, tile));
                    } else {
                        const url = this.previews[n.ship.id] || GRAPH_PREVIEWS[n.ship.id] || n.ship.image;
                        this.textureLoader.load(url, finish, undefined, () => finish(null));
                    }
                };
                if (this.loadedAtlasSheets) {
                    if (this.staggerSprites) this.enqueueTextureSetup(() => loadTile(this.loadedAtlasSheets)); else loadTile(this.loadedAtlasSheets);
                } else this.atlasPromise.then(sheets => {
                    if (this.staggerSprites) this.enqueueTextureSetup(() => loadTile(sheets)); else loadTile(sheets);
                });
            }
        }
        return group;
    }
    applyShipSize(record) {
        const size = graphVisualSize(record.ship, this.sizeMode, this.maxLength || 32e4);
        const p = this.scaleProjection, node = record.node;
        const depth = p && node && [ node.x, node.y, node.z ].every(Number.isFinite) ? -(p.matrix[2] * node.x + p.matrix[6] * node.y + p.matrix[10] * node.z + p.matrix[14]) : 0;
        const minimum = depth > 0 ? depth * p.unitsPerPixel * GRAPH_MIN_SHIP_PIXELS : 0;
        const width = graphSpriteWidth(record.ship, this.atlas?.entries?.[record.ship.id], this.sizeMode, this.maxLength || 32e4, record.ratio, minimum);
        record.sprite.scale.set(width, width / record.ratio, 1);
        record.sprite.visible = size > 0;
        record.sphere.visible = false;
    }
    refreshShipSizes() {
        const camera = this.graph?.camera(), height = this.canvas.getBoundingClientRect().height;
        if (camera?.isPerspectiveCamera && height > 0) {
            camera.updateMatrixWorld();
            this.scaleProjection = {
                matrix: camera.matrixWorldInverse.elements,
                unitsPerPixel: 2 * Math.tan(camera.fov * Math.PI / 360) / height
            };
        } else this.scaleProjection = null;
        for (const record of this.shipObjects.values()) this.applyShipSize(record);
    }
    scheduleScaleRefresh() {
        if (!this.active || this.scaleRefreshScheduled || typeof requestAnimationFrame !== "function") return;
        this.scaleRefreshScheduled = true;
        requestAnimationFrame(() => {
            this.scaleRefreshScheduled = false;
            if (this.active && this.graph) this.refreshShipSizes();
        });
    }
    buildMembershipLines(nodes, links) {
        const scene = this.graph?.scene?.(), T = this.THREE;
        for (const batch of this.membershipBatches || []) {
            scene?.remove(batch.line);
            batch.line.geometry.dispose();
            batch.line.material.dispose();
        }
        this.membershipBatches = [];
        this.batchedMembership = !!(scene && T);
        if (!this.batchedMembership) return;
        const byId = new Map(nodes.map(node => [ node.id, node ]));
        for (const direct of [ false, true ]) {
            const edges = links.filter(link => direct ? link.kind === "universe-membership" : link.kind === "membership" || link.kind === "group").map(link => [ byId.get(typeof link.source === "object" ? link.source.id : link.source), byId.get(typeof link.target === "object" ? link.target.id : link.target) ]).filter(pair => pair[0] && pair[1]);
            if (!edges.length) continue;
            const geometry = new T.BufferGeometry, positions = new T.BufferAttribute(new Float32Array(edges.length * 6), 3);
            positions.setUsage(T.DynamicDrawUsage);
            geometry.setAttribute("position", positions);
            const material = new T.LineBasicMaterial({
                color: 5931936,
                transparent: true,
                opacity: direct ? .18 : .48,
                depthWrite: false
            });
            const line = new T.LineSegments(geometry, material);
            line.__graphObjType = "link";
            line.__data = {
                kind: direct ? "universe-membership" : "membership"
            };
            line.frustumCulled = false;
            line.visible = this.showMembership.checked;
            scene.add(line);
            this.membershipBatches.push({
                line: line,
                positions: positions,
                edges: edges
            });
        }
        this.refreshMembershipLines();
    }
    refreshMembershipLines() {
        for (const {line: line, positions: positions, edges: edges} of this.membershipBatches || []) {
            const array = positions.array;
            edges.forEach(([source, target], i) => {
                const p = i * 6;
                array[p] = source.x;
                array[p + 1] = source.y;
                array[p + 2] = source.z;
                array[p + 3] = target.x;
                array[p + 4] = target.y;
                array[p + 5] = target.z;
            });
            positions.needsUpdate = true;
            line.geometry.boundingSphere = null;
        }
    }
    prunePassiveForceLinks() {
        if (!this.needsForcePrune) return;
        const force = this.graph?.d3Force("link"), links = force?.links?.();
        if (!Array.isArray(links)) return;
        force.links(links.filter(link => link.kind !== "universe-membership").map(link => ({
            source: link.source,
            target: link.target,
            kind: link.kind
        })));
        this.needsForcePrune = false;
    }
    setSizeMode(mode) {
        if (![ "readable", "linear" ].includes(mode)) return;
        this.sizeMode = mode;
        for (const [key, button] of Object.entries(this.sizeButtons)) {
            const active = key === mode;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
        }
        this.refreshShipSizes();
    }
    renderDefaultInfo() {
        this.info.innerHTML = `<h2>${graphTr("Выберите корабль или связь", "Select a ship or link")}</h2>\n      <p>${graphTr("Группы относятся к конкретным вселенным. Принадлежность может означать сторону, тех, кто использовал корабль, или происхождение конструкции; для части объектов она ещё не определена.", "Groups belong to specific universes. A membership may describe a side, who used the ship, or its design origin; some objects are not yet classified.")}</p>\n      <p><span class="graph-dot conflict"></span> ${graphTr("Оранжевые стрелки — подтверждённые действия; золотые линии — участие в одной битве.", "Orange arrows show documented actions; gold lines show participation in the same battle.")}</p>\n      <p><span class="graph-dot alliance"></span> ${graphTr("Зелёные линии — совместные действия и союзы в указанные эпохи.", "Green lines show cooperation and alliances in the stated periods.")}</p>\n      <p><span class="graph-dot opposition"></span> ${graphTr("Розовые линии показывают противостояние сторон в определённую эпоху. Участие отдельных кораблей в каждой битве не обязательно подтверждено.", "Pink lines show opposing sides in a specific period. Individual ships did not necessarily take part in each battle.")}</p>`;
    }
    async activate(ships) {
        const activation = ++this.token;
        this.active = true;
        this.ships = ships;
        this.status.hidden = false;
        this.status.textContent = graphTr("Загружаем карту связей…", "Loading relationship map…");
        try {
            await this.init();
            this.loadedAtlasSheets = await this.atlasPromise;
            if (!this.active || activation !== this.token) return;
            this.draw();
            this.applyLinkCamera();
            this.syncAnimation();
        } catch (error) {
            if (activation !== this.token) return;
            this.status.hidden = false;
            this.status.textContent = graphTr("3D-режим недоступен: ", "3D view unavailable: ") + error.message;
        }
    }
    deactivate() {
        this.active = false;
        this.token++;
        clearTimeout(this.redrawTimer);
        this.hoverPointer = null;
        this.clearUniverseHover();
        this.setPickingCenter(false);
        this.syncAnimation();
    }
    applyLinkCamera() {
        const c = this.linkCamera;
        if (!c || !this.active || !this.graph || !this.loadedAtlasSheets) return;
        this.linkCamera = null;
        this.pendingFit = false;
        this.graph.cameraPosition({
            x: c[0],
            y: c[1],
            z: c[2]
        }, {
            x: c[3],
            y: c[4],
            z: c[5]
        }, 0);
    }
    setShips(ships, {preserveCamera: preserveCamera = false} = {}) {
        const same = this.ships.length === ships.length && this.ships.every((ship, i) => ship.id === ships[i].id);
        this.ships = ships;
        if (!same) this.scheduleDraw({
            preserveCamera: preserveCamera
        });
    }
    scheduleDraw({preserveCamera: preserveCamera = false} = {}) {
        if (!this.active || !this.graph || !this.loadedAtlasSheets) return;
        clearTimeout(this.redrawTimer);
        this.redrawTimer = setTimeout(() => this.draw({
            preserveCamera: preserveCamera
        }), 120);
    }
    draw({preserveCamera: preserveCamera = false} = {}) {
        if (!this.graph || !this.active) return;
        const allowed = new Set(this.ships.map(s => s.id));
        const events = this.events.filter(e => allowed.has(e.source) && allowed.has(e.target));
        const involved = new Set(events.flatMap(e => [ e.source, e.target ]));
        const visible = this.onlyConflicts.checked ? this.ships.filter(s => involved.has(s.id)) : this.ships;
        this.visibleCount = visible.length;
        this.maxLength = Math.max(1, ...visible.map(s => Number(s.length) || 0));
        const factions = this.factions || [], alliances = this.alliances || [], oppositions = this.oppositions || [];
        const layout = graphRestoreLayout(this.preparedLayout, visible, factions, alliances, oppositions, events) || buildGraphLayout(visible, factions, alliances, oppositions, events), {nodes: nodes, links: links} = layout;
        for (const node of nodes) {
            node.fx = node.x;
            node.fy = node.y;
            node.fz = node.z;
        }
        const factionIds = new Set(nodes.filter(n => n.kind === "faction").map(n => n.faction.id));
        for (const side of this.oppositions || []) if (factionIds.has(side.source) && factionIds.has(side.target)) links.push({
            ...side,
            source: "faction:" + side.source,
            target: "faction:" + side.target,
            kind: "opposition"
        });
        for (const ally of this.alliances || []) if (factionIds.has(ally.source) && factionIds.has(ally.target)) links.push({
            ...ally,
            source: "faction:" + ally.source,
            target: "faction:" + ally.target,
            kind: "alliance"
        });
        const visibleIds = new Set(visible.map(s => s.id));
        for (const ally of this.cooperations || []) if (visibleIds.has(ally.source) && visibleIds.has(ally.target)) links.push({
            ...ally,
            kind: "cooperation"
        });
        const bundles = new Map;
        for (const event of events) {
            const ids = [ event.source, event.target ].sort(), key = ids.join("|");
            if (!bundles.has(key)) bundles.set(key, []);
            bundles.get(key).push(event);
        }
        for (const bundle of bundles.values()) bundle.forEach((event, i) => {
            const direction = event.source < event.target ? 1 : -1;
            const curvature = bundle.length > 1 ? (i - (bundle.length - 1) / 2) * .16 * direction : .08;
            links.push({
                ...event,
                curvature: curvature,
                kind: event.directed === false ? "battle" : "attack"
            });
        });
        this.renderRevision = (this.renderRevision || 0) + 1;
        this.pendingFit = false;
        this.needsForcePrune = true;
        this.dragPhysicsActive = false;
        this.staggerSprites = false;
        this.clearUniverseSelection?.();
        this.clearUniverseHover?.();
        this.graph.cooldownTicks(0);
        this.shipObjects.clear();
        this.labelRecords = [];
        this.buildMembershipLines(nodes, links);
        this.updateLinks();
        this.graph.graphData({
            nodes: nodes,
            links: links
        });
        this.updateMotion();
        this.resize();
        if (nodes.length && !preserveCamera) this.fit(true);
        this.eventList.replaceChildren();
        for (const event of events) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = graphText(event.title);
            button.addEventListener("click", () => {
                this.showLink({
                    ...event,
                    kind: event.directed === false ? "battle" : "attack"
                });
                this.focusEvent(event);
            });
            this.eventList.append(button);
        }
        if (!events.length) this.eventList.textContent = graphTr("Для этой выборки сведений о событиях нет.", "No events are available for this selection.");
        this.renderSources(visible);
        this.status.hidden = nodes.length > 0;
        if (!nodes.length) this.status.textContent = this.onlyConflicts.checked ? graphTr("В этой выборке подтверждённых столкновений пока нет.", "No documented encounters in this selection yet.") : graphTr("В этой выборке корабли не найдены.", "No ships found in this selection.");
        const allyLinks = links.filter(l => l.kind === "alliance" || l.kind === "cooperation").length;
        const sized = visible.filter(ship => Number.isFinite(Number(ship.length)) && Number(ship.length) > 0).length;
        const estimated = visible.filter(ship => ship.sizeApproximate && Number.isFinite(Number(ship.length)) && Number(ship.length) > 0).length;
        this.lastVisible = visible;
        this.lastEvents = events;
        this.statsData = {
            visible: visible.length,
            universes: layout.universes,
            sized: sized,
            estimated: estimated,
            assigned: layout.assigned,
            events: events.length,
            allies: allyLinks
        };
        this.renderStats();
        this.syncAnimation();
    }
    renderStats() {
        if (!this.statsData) return;
        const s = this.statsData;
        this.stats.textContent = graphTr(`${s.visible} объектов · ${s.universes} вселенных\n${s.sized} с численным размером${s.estimated ? ` (из них ${s.estimated} оценок)` : ""} · ${s.assigned} с указанной принадлежностью\n${s.events} связей событий · ${s.allies} связей союзников`, `${s.visible} objects · ${s.universes} universes\n${s.sized} with numerical size${s.estimated ? ` (${s.estimated} estimates)` : ""} · ${s.assigned} with known affiliation\n${s.events} event links · ${s.allies} ally links`);
    }
    refreshLanguage() {
        this.setPickingCenter(this.pickingCenter);
        for (const record of this.labelRecords || []) this.paintLabel(record);
        if (this.universeSelectionLabel && this.selectedUniverse) graphPaintUniverseSelectionLabel(this.universeSelectionLabel, this.selectedUniverse.name);
        if (this.universeHoverLabel && this.hoveredUniverse) graphPaintUniverseSelectionLabel(this.universeHoverLabel, this.hoveredUniverse.name);
        (this.lastEvents || []).forEach((event, i) => {
            const button = this.eventList.children[i];
            if (button) button.textContent = graphText(event.title);
        });
        if (this.lastEvents && !this.lastEvents.length) this.eventList.textContent = graphTr("Для этой выборки сведений о событиях нет.", "No events are available for this selection.");
        if (this.lastVisible) this.renderSources(this.lastVisible);
        this.renderStats();
        if (this.infoSelection) {
            const {kind: kind, value: value} = this.infoSelection;
            if (kind === "link") this.showLink(value); else if (kind === "faction") this.showFaction(value); else if (kind === "known") this.showKnown(value); else if (kind === "unassigned") this.showUnassigned(value); else if (kind === "universe") this.showUniverse(value);
        } else this.renderDefaultInfo();
    }
    renderSources(ships) {
        const names = [ ...new Set(ships.map(ship => ship.universe)) ].sort((a, b) => a.localeCompare(b));
        this.sourceList.innerHTML = names.map(name => {
            const entries = this.universeSources?.[name] || [];
            return `<div><strong>${this.escape(name)}</strong>${entries.length ? entries.map(source => `<a href="${this.escape(source.url)}" target="_blank" rel="noopener noreferrer">${this.escape(source.name)} </a>`).join("") : `<small>${graphTr("Источник не указан.", "Source not specified.")}</small>`}</div>`;
        }).join("") || graphTr("Для этой выборки источники не найдены.", "No sources found for this selection.");
    }
    handleDrag(node, delta) {
        this.pendingFit = false;
        if (!this.graph || !delta || ![ delta.x, delta.y, delta.z ].every(Number.isFinite)) return;
        const nodes = this.graph.graphData().nodes;
        for (const other of nodes) {
            if (other === node) continue;
            const related = node.kind === "ship" ? other.kind === "ship" && other.parentId === node.parentId : node.kind === "universe" ? other.universe === node.name || other.ship?.universe === node.name : other.parentId === node.id;
            if (!related) continue;
            const distance = Math.hypot(other.x - node.x, other.y - node.y, other.z - node.z);
            const influence = node.kind === "ship" ? Math.max(0, 1 - distance / 220) * .16 : 1;
            other.x += delta.x * influence;
            other.y += delta.y * influence;
            other.z += delta.z * influence;
            other.fx = other.x;
            other.fy = other.y;
            other.fz = other.z;
            other.__threeObj?.position?.set(other.x, other.y, other.z);
        }
        this.refreshMembershipLines();
    }
    updateMotion() {
        if (this.graph) this.graph.linkDirectionalParticles(l => l.kind === "attack" && this.motion.checked ? 4 : 0);
    }
    updateLinks() {
        for (const batch of this.membershipBatches || []) batch.line.visible = this.showMembership.checked;
        if (this.graph) this.graph.linkVisibility(l => l.kind === "membership" || l.kind === "universe-membership" || l.kind === "group" ? !this.batchedMembership && this.showMembership.checked : l.kind === "opposition" ? this.showOppositions.checked && !this.onlyConflicts.checked : l.kind === "alliance" || l.kind === "cooperation" ? this.showAlliances.checked && !this.onlyConflicts.checked : true);
    }
    resize() {
        if (this.graph && this.active) {
            const r = this.canvas.getBoundingClientRect();
            if (r.width && r.height) {
                this.graph.width(r.width).height(r.height);
                const controls = document.querySelector(".graph-controls")?.getBoundingClientRect?.();
                const nav = document.querySelector(".graph-navigation")?.getBoundingClientRect?.();
                const info = document.querySelector(".graph-info")?.getBoundingClientRect?.();
                const left = Number.isFinite(r.left) ? Math.max(0, (controls?.right || r.left) - r.left, (nav?.right || r.left) - r.left) : 0;
                const right = Number.isFinite(r.right) && Number.isFinite(info?.left) ? Math.max(0, r.right - info.left) : 0;
                graphCenterProjection(this.graph.camera(), r, left, right);
                this.scheduleScaleRefresh();
                this.updateUniverseOutline();
            }
        }
    }
    fit(instant = false) {
        if (!this.graph || !this.active) return;
        const nodes = this.graph.graphData().nodes, rect = this.canvas.getBoundingClientRect();
        const points = nodes.filter(n => [ n.x, n.y, n.z ].every(Number.isFinite));
        if (!points.some(n => n.kind === "ship") || !rect.width || !rect.height) return;
        const minX = Math.min(...points.map(n => n.x)), maxX = Math.max(...points.map(n => n.x));
        const minY = Math.min(...points.map(n => n.y)), maxY = Math.max(...points.map(n => n.y));
        const minZ = Math.min(...points.map(n => n.z)), maxZ = Math.max(...points.map(n => n.z));
        const center = {
            x: (minX + maxX) / 2,
            y: (minY + maxY) / 2,
            z: (minZ + maxZ) / 2
        }, camera = this.graph.camera();
        const aspect = rect.width / rect.height, tan = Math.tan((camera.fov || 45) * Math.PI / 360);
        const usableWidth = Math.max(rect.width * .35, rect.width - (rect.width > 850 ? 690 : rect.width > 700 ? 360 : 240));
        const usableHeight = Math.max(rect.height * .5, rect.height - 60);
        let distance = Math.max(80, ...points.map(n => n.z - center.z + Math.max(Math.abs(n.x - center.x) / (tan * aspect * (usableWidth / rect.width)), Math.abs(n.y - center.y) / (tan * (usableHeight / rect.height))))) + 55;
        this.fitDistance = distance;
        this.clearUniverseSelection?.();
        if (this.zoomValue) this.zoomValue.textContent = "100%";
        this.graph.cameraPosition({
            x: center.x,
            y: center.y,
            z: center.z + distance
        }, center, instant ? 0 : 650);
    }
    updateZoomValue() {
        if (!this.graph || !this.fitDistance || !this.zoomValue) return;
        const position = this.graph.camera().position, target = this.graph.controls().target;
        if (!position || !target) return;
        const distance = Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z);
        if (distance > 0 && Number.isFinite(distance)) this.zoomValue.textContent = `${Math.round(this.fitDistance / distance * 100)}%`;
    }
    zoomBy(factor) {
        if (!this.graph || !this.active) return;
        this.pendingFit = false;
        const camera = this.graph.camera(), target = this.graph.controls().target;
        this.graph.cameraPosition({
            x: target.x + (camera.position.x - target.x) * factor,
            y: target.y + (camera.position.y - target.y) * factor,
            z: target.z + (camera.position.z - target.z) * factor
        }, {
            x: target.x,
            y: target.y,
            z: target.z
        }, 300);
    }
    setPickingCenter(active) {
        this.pickingCenter = !!active;
        if (this.pickingCenter) this.clearUniverseHover?.(); else if (this.hoverPointer) this.scheduleUniverseHover?.();
        this.pickCenterButton?.setAttribute("aria-pressed", String(this.pickingCenter));
        this.canvas.classList.toggle("pick-center", this.pickingCenter);
        const hint = document.querySelector("#graphNavHint");
        if (hint) hint.textContent = this.pickingCenter ? graphTr("Нажмите на корабль или на место на карте. Esc — отмена.", "Select a ship or a point on the map. Esc cancels.") : graphTr("Фон — вращать · ПКМ: перетаскивание — двигать, клик — снять выделение", "Drag background to rotate · right-drag to move, right-click to clear selection");
    }
    setOrbitCenter(clientX, clientY) {
        if (!this.graph || !this.active) return;
        const rect = this.canvas.getBoundingClientRect(), point = graphPickOrbitTarget(this.THREE, this.graph, rect, clientX, clientY);
        if (!point) return;
        const camera = this.graph.camera(), target = this.graph.controls().target;
        const dx = point.x - target.x, dy = point.y - target.y, dz = point.z - target.z;
        this.graph.cameraPosition({
            x: camera.position.x + dx,
            y: camera.position.y + dy,
            z: camera.position.z + dz
        }, {
            x: point.x,
            y: point.y,
            z: point.z
        }, 300);
    }
    focusUniverseAt(event) {
        if (!this.graph || !this.active || this.pickingCenter || !event || !this.THREE) return;
        const closest = graphUniverseAt(this.THREE, this.graph, this.canvas.getBoundingClientRect(), event.clientX, event.clientY);
        if (closest) this.selectUniverse(closest); else if (window.matchMedia("(pointer: coarse), (max-width: 639px)").matches) this.dismissUniverseSelection();
    }
    selectUniverse(node) {
        const mobile = window.matchMedia("(pointer: coarse), (max-width: 639px)").matches;
        if (mobile && this.selectedUniverse?.id === node?.id) {
            this.showUniverse(node);
            return;
        }
        this.focusUniverse(node, {
            showDetails: !mobile
        });
    }
    scheduleUniverseHover() {
        if (this.hoverFrame) return;
        this.hoverFrame = requestAnimationFrame(() => {
            this.hoverFrame = null;
            if (!this.active || this.pickingCenter || !this.hoverPointer || !this.graph) {
                this.clearUniverseHover();
                return;
            }
            const {clientX: clientX, clientY: clientY} = this.hoverPointer;
            const node = graphUniverseAt(this.THREE, this.graph, this.canvas.getBoundingClientRect(), clientX, clientY);
            this.showUniverseHover(node);
        });
    }
    showUniverseHover(node) {
        if (node === this.selectedUniverse) node = null;
        if (node === this.hoveredUniverse) return;
        this.clearUniverseHover();
        const scene = this.graph?.scene?.();
        if (!node?.cluster || !this.THREE || !scene) return;
        this.hoveredUniverse = node;
        const radius = Math.max(75, node.cluster.radius);
        this.universeHoverOutline = graphCreateUniverseRing(this.THREE, radius, .4, 490);
        this.universeHoverLabel = graphCreateUniverseSelectionLabel(this.THREE, node);
        scene.add(this.universeHoverOutline, this.universeHoverLabel);
        this.updateUniverseOutline();
    }
    clearUniverseHover() {
        if (this.universeHoverOutline) {
            this.graph?.scene?.()?.remove(this.universeHoverOutline);
            this.universeHoverOutline.geometry.dispose();
            this.universeHoverOutline.material.dispose();
        }
        if (this.universeHoverLabel) {
            this.graph?.scene?.()?.remove(this.universeHoverLabel);
            this.universeHoverLabel.material.map.dispose();
            this.universeHoverLabel.material.dispose();
        }
        this.universeHoverOutline = null;
        this.universeHoverLabel = null;
        this.hoveredUniverse = null;
    }
    focusUniverse(node, {showDetails: showDetails = true} = {}) {
        if (!this.graph || !this.active || !node?.cluster) return;
        this.pendingFit = false;
        const camera = this.graph.camera(), target = this.graph.controls().target;
        const dx = camera.position.x - target.x, dy = camera.position.y - target.y, dz = camera.position.z - target.z;
        const current = Math.hypot(dx, dy, dz) || 1, radius = Math.max(75, node.cluster.radius);
        const rect = this.canvas.getBoundingClientRect(), aspect = Math.max(.35, rect.width / Math.max(1, rect.height));
        const tan = Math.tan((camera.fov || 45) * Math.PI / 360);
        const distance = Math.max(140, radius / Math.max(.1, tan * Math.min(1, aspect)) * 1.55);
        const center = {
            x: node.x,
            y: node.y,
            z: node.z
        };
        this.graph.cameraPosition({
            x: center.x + dx / current * distance,
            y: center.y + dy / current * distance,
            z: center.z + dz / current * distance
        }, center, 650);
        this.clearUniverseHover?.();
        this.clearUniverseSelection();
        this.selectedUniverse = node;
        const T = this.THREE, scene = this.graph.scene?.();
        if (T && scene) {
            const ring = graphCreateUniverseRing(T, radius, .65, 500);
            const label = graphCreateUniverseSelectionLabel(T, node);
            scene.add(ring, label);
            this.universeOutline = ring;
            this.universeSelectionLabel = label;
            this.updateUniverseOutline();
        }
        if (showDetails) this.showUniverse(node); else {
            this.infoSelection = null;
            this.renderDefaultInfo();
        }
    }
    updateUniverseOutline() {
        const ring = this.universeOutline, node = this.selectedUniverse, camera = this.graph?.camera?.();
        if (!camera || !ring && !this.universeHoverOutline) return;
        camera.updateMatrixWorld();
        const height = this.canvas.getBoundingClientRect().height;
        const up = new this.THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
        if (ring && node) {
            ring.position.set(node.x, node.y, node.z);
            ring.quaternion.copy(camera.quaternion);
            this.universeSelectionLabel?.position.set(node.x, node.y, node.z).addScaledVector(up, ring.scale.x * 1.16);
            graphResizeUniverseLabel(this.universeSelectionLabel, camera, height, ring.scale.x, true);
        }
        const hover = this.hoveredUniverse;
        if (hover && this.universeHoverOutline) {
            const hoverRing = this.universeHoverOutline;
            hoverRing.position.set(hover.x, hover.y, hover.z);
            hoverRing.quaternion.copy(camera.quaternion);
            this.universeHoverLabel?.position.set(hover.x, hover.y, hover.z).addScaledVector(up, hoverRing.scale.x * 1.16);
            graphResizeUniverseLabel(this.universeHoverLabel, camera, height, hoverRing.scale.x, false);
        }
    }
    clearUniverseSelection() {
        if (this.universeOutline) {
            this.graph?.scene?.()?.remove(this.universeOutline);
            this.universeOutline.geometry.dispose();
            this.universeOutline.material.dispose();
        }
        if (this.universeSelectionLabel) {
            this.graph?.scene?.()?.remove(this.universeSelectionLabel);
            this.universeSelectionLabel.material.map.dispose();
            this.universeSelectionLabel.material.dispose();
        }
        this.universeOutline = null;
        this.universeSelectionLabel = null;
        this.selectedUniverse = null;
    }
    dismissUniverseSelection() {
        this.hoverPointer = null;
        this.clearUniverseHover();
        if (!this.selectedUniverse) return;
        this.clearUniverseSelection();
        if (this.infoSelection?.kind === "universe") {
            this.infoSelection = null;
            this.renderDefaultInfo();
        }
    }
    showUniverse(node) {
        this.infoSelection = {
            kind: "universe",
            value: node
        };
        const count = this.graph.graphData().nodes.filter(n => n.kind === "ship" && n.ship?.universe === node.name).length;
        const descriptions = {
            Andromeda: [ "«Андромеда» — научно-фантастический сериал 2000–2005 годов; Andromeda Ascendant — корабль капитана Дилана Ханта.", "Andromeda is a 2000–2005 science-fiction TV series; Andromeda Ascendant is Captain Dylan Hunt’s ship." ],
            Crysis: [ "Crysis — серия научно-фантастических игр, в которой человечество сталкивается с пришельцами цефами.", "Crysis is a science-fiction game series in which humanity encounters the alien Ceph." ]
        };
        const extra = descriptions[node.name];
        this.info.innerHTML = `<h2>${this.escape(node.name)}</h2>${extra ? "<p>" + this.escape(graphTr(extra[0], extra[1])) + "</p>" : ""}<p>${graphTr("Центр вращения установлен на эту группу.", "The rotation center is set to this group.")}</p><p>${graphTr("Объектов в текущей выборке", "Objects in the current selection")}: ${count}</p>`;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = graphTr("Показать только эту вселенную", "Show only this universe");
        button.addEventListener("click", () => this.onUniverse(node.name));
        this.info.append(button);
    }
    focusEvent(event) {
        if (!this.graph) return;
        this.pendingFit = false;
        const nodes = this.graph.graphData().nodes;
        const a = nodes.find(node => node.id === event.source), b = nodes.find(node => node.id === event.target);
        if (!a || !b || ![ a.x, a.y, a.z, b.x, b.y, b.z ].every(Number.isFinite)) return;
        const center = {
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            z: (a.z + b.z) / 2
        };
        const distance = Math.max(95, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * 2.4);
        this.graph.cameraPosition({
            x: center.x,
            y: center.y + distance * .25,
            z: center.z + distance
        }, center, 700);
    }
    syncAnimation() {
        if (!this.graph) return;
        if (this.active && !document.hidden) this.graph.resumeAnimation?.(); else this.graph.pauseAnimation?.();
    }
    showUnassigned(node) {
        this.infoSelection = {
            kind: "unassigned",
            value: node
        };
        this.info.innerHTML = `<h2>${graphTr("Принадлежность не определена", "Affiliation unknown")}</h2><p>${graphTr("Вселенная", "Universe")}: ${this.escape(node.universe)}.</p><p>${graphTr("Для этих объектов сторона, владелец или происхождение ещё не установлены. Это не означает нейтралитет.", "The side, owner or origin of these objects has not been established. This does not imply neutrality.")}</p>`;
    }
    showKnown(node) {
        this.infoSelection = {
            kind: "known",
            value: node
        };
        this.info.innerHTML = `<h2>${graphTr("Другие известные группы", "Other known groups")}</h2><p>${graphTr("Вселенная", "Universe")}: ${this.escape(node.universe)}.</p><p>${graphTr("Здесь собраны корабли с разной известной принадлежностью, у которых в каталоге пока нет других представителей своей группы. Откройте корабль, чтобы увидеть его принадлежность и источник.", "Ships with known affiliations are grouped here when their groups have no other entries in the catalogue. Open a ship for its affiliation and source.")}</p>`;
    }
    showFaction(faction) {
        this.infoSelection = {
            kind: "faction",
            value: faction
        };
        const enemies = (this.oppositions || []).filter(x => x.source === faction.id || x.target === faction.id);
        const allies = (this.alliances || []).filter(x => x.source === faction.id || x.target === faction.id);
        const names = new Map((this.factions || []).map(x => [ x.id, x.name ]));
        const list = enemies.length ? `<p>${graphTr("Противостояния в разные эпохи", "Opposition in different periods")}:</p><ul>${enemies.map(x => `<li>${this.escape(names.get(x.source === faction.id ? x.target : x.source))}: ${this.escape(x.work)}</li>`).join("")}</ul>` : `<p>${graphTr("Сведения о противостояниях отсутствуют.", "No opposition is documented for this group.")}</p>`;
        const together = allies.length ? `<p>${graphTr("Союзники в указанные эпохи", "Allies in the stated periods")}:</p><ul>${allies.map(x => `<li>${this.escape(names.get(x.source === faction.id ? x.target : x.source))}: <a href="${this.escape(x.url)}" target="_blank" rel="noreferrer">${this.escape(x.work)} </a></li>`).join("")}</ul>` : "";
        this.info.innerHTML = `<h2>${this.escape(faction.name)}</h2><p>${graphTr("Вселенная", "Universe")}: ${this.escape(faction.universe)}</p><p>${this.escape(faction.note)}</p>${together}${list}<p><a href="${this.escape(faction.url)}" target="_blank" rel="noreferrer">${this.escape(faction.sourceName)} </a></p>`;
    }
    showLink(link) {
        this.infoSelection = {
            kind: "link",
            value: link
        };
        if (![ "attack", "battle", "opposition", "alliance", "cooperation" ].includes(link.kind)) {
            this.info.innerHTML = `<h2>${graphTr("Принадлежность к группе", "Membership")}</h2><p>${graphTr("Линия связывает объект с вселенной или его типичной стороной. Она не означает сражение.", "The line connects an object to its universe or typical side. It does not indicate a battle.")}</p>`;
            return;
        }
        const explanation = link.kind === "attack" ? graphTr("Стрелка и движение показывают направление подтверждённого действия.", "The arrow and animation show the direction of a documented action.") : link.kind === "battle" ? graphTr("Участие сторон в одном эпизоде не доказывает обмен огнём между конкретными кораблями.", "Participation in the same episode does not prove that individual ships exchanged fire.") : link.kind === "cooperation" ? graphTr("Совместные действия или участие на одной стороне в указанном эпизоде.", "Cooperation or participation on the same side in this episode.") : link.kind === "alliance" ? graphTr("Союз относится к указанной эпохе. Сторона корабля и её союзники могли меняться.", "The alliance applies to the stated period. A ship’s side and its allies may have changed.") : graphTr("Противостояние относится к указанному периоду. Участие отдельных кораблей в каждой битве не обязательно подтверждено.", "The rivalry applies to the stated period. Individual ships did not necessarily take part in every battle.");
        this.info.innerHTML = `<h2>${this.escape(link.title)}</h2><p>${this.escape(link.work)}</p><p>${this.escape(link.description)}</p><p><a href="${this.escape(link.url)}" target="_blank" rel="noreferrer">${this.escape(link.sourceName)} </a></p><p>${explanation}</p>`;
    }
}