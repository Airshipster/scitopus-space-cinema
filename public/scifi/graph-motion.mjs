export function prepareGraphMotion(graph) {
    const nodes = new Map(graph.nodes.map(n => [ n.id, n ]));
    graph.motion = {
        nodes: nodes,
        edges: graph.edges.map(e => {
            const a = nodes.get(e.source), b = nodes.get(e.target);
            return {
                a: a,
                b: b,
                rest: Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0))
            };
        }),
        awake: 0
    };
    for (const n of graph.nodes) {
        n.home = {
            x: n.x,
            y: n.y,
            z: n.z || 0
        };
        n.vx = n.vy = n.vz = 0;
    }
    return graph;
}

export function dragGraphNode(graph, id, point, pins, dimension) {
    const m = graph.motion, node = m?.nodes.get(id);
    if (!node) return;
    const delta = {
        x: point.x - node.x,
        y: point.y - node.y,
        z: point.z - node.z
    };
    if (node.kind === "hub") for (const edge of graph.edges.filter(e => e.source === id)) {
        const leaf = m.nodes.get(edge.target), owners = graph.edges.filter(e => e.target === leaf.id).length;
        for (const k of [ "x", "y", "z" ]) leaf.home[k] += delta[k] / Math.max(1, owners);
    }
    Object.assign(node, point);
    node.home = {
        ...point
    };
    node.vx = node.vy = node.vz = 0;
    pins.delete(dimension + id);
    m.awake = 3;
}

export function stepGraphMotion(graph, dt, pins, threeD, draggingId) {
    const m = graph.motion;
    if (!m || m.awake <= 0) return false;
    dt = Math.min(1 / 30, Math.max(0, dt));
    if (!dt) return true;
    const force = new Map(graph.nodes.map(n => {
        const pull = n.kind === "hub" ? .12 : 2;
        return [ n.id, {
            x: (n.home.x - n.x) * pull,
            y: (n.home.y - n.y) * pull,
            z: threeD ? (n.home.z - n.z) * pull : 0
        } ];
    }));
    for (const {a: a, b: b, rest: rest} of m.edges) {
        const dx = b.x - a.x, dy = b.y - a.y, dz = threeD ? b.z - a.z : 0, d = Math.max(1, Math.hypot(dx, dy, dz)), f = Math.max(-1800, Math.min(1800, (d - rest) * 14)) / d, fa = force.get(a.id), fb = force.get(b.id);
        for (const [k, v] of [ [ "x", dx ], [ "y", dy ], [ "z", dz ] ]) {
            fa[k] += v * f;
            fb[k] -= v * f;
        }
    }
    const grid = new Map, cell = 32, key = (x, y, z) => x + "," + y + "," + z;
    for (const n of graph.nodes) {
        const x = Math.floor(n.x / cell), y = Math.floor(n.y / cell), z = threeD ? Math.floor(n.z / cell) : 0;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = threeD ? -1 : 0; k <= (threeD ? 1 : 0); k++) for (const other of grid.get(key(x + i, y + j, z + k)) || []) {
            const dx = n.x - other.x, dy = n.y - other.y, dz = threeD ? n.z - other.z : 0, d = Math.max(.1, Math.hypot(dx, dy, dz));
            if (d >= 24) continue;
            const f = (24 - d) * 16 / d, a = force.get(n.id), b = force.get(other.id);
            a.x += dx * f;
            a.y += dy * f;
            a.z += dz * f;
            b.x -= dx * f;
            b.y -= dy * f;
            b.z -= dz * f;
        }
        const id = key(x, y, z);
        if (!grid.has(id)) grid.set(id, []);
        grid.get(id).push(n);
    }
    let energy = 0;
    const damping = Math.exp(-5.5 * dt);
    for (const n of graph.nodes) {
        if (n.id === draggingId) {
            n.vx = n.vy = n.vz = 0;
            continue;
        }
        const f = force.get(n.id), mass = n.kind === "hub" ? 1.6 : 1;
        for (const k of [ "x", "y", "z" ]) {
            const v = "v" + k;
            n[v] = (n[v] + f[k] / mass * dt) * damping;
            n[k] += n[v] * dt;
            energy += n[v] * n[v];
        }
        if (!threeD) n.z = 0;
    }
    m.awake = Math.max(0, m.awake - dt);
    if (energy > .6) m.awake = Math.max(m.awake, .25);
    return m.awake > 0;
}