"use strict";

(function(root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api; else root.StarshipLinks = api;
})(typeof globalThis === "object" ? globalThis : this, function() {
    const DEFAULT_COMPARE = [ "star-wars-inexpugnable-class-tactical-command-ship", "star-trek-galaxy-class", "firefly-serenity" ];
    const pick = (v, allowed, fallback) => allowed.includes(v) ? v : fallback;
    const text = (v, max) => String(v || "").slice(0, max);
    const number = v => v !== null && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 1e12 ? String(Number(v)) : "";
    const vector = (v, count, bound) => {
        const parts = String(v || "").split(",");
        if (parts.length !== count || parts.some(x => x.trim() === "" || !Number.isFinite(Number(x)) || Math.abs(Number(x)) > bound)) return null;
        return parts.map(Number);
    };
    function parse(hash) {
        const p = new URLSearchParams(String(hash || "").replace(/^#/, ""));
        const mapCamera = vector(p.get("mapCamera"), 3, 30);
        const graphCamera = vector(p.get("camera"), 6, 1e7);
        const rawCompare = p.has("compare") ? (p.get("compare") || "").split("|").filter(Boolean).slice(0, 4) : DEFAULT_COMPARE;
        return {
            view: pick(p.get("view"), [ "poster", "graph", "cards", "compare" ], "poster"),
            q: text(p.get("q"), 200),
            universe: text(p.get("universe"), 200),
            media: pick(p.get("media"), [ "screen", "game" ], ""),
            size: pick(p.get("size"), [ "known", "unknown", "small", "medium", "large", "huge", "giant", "custom" ], ""),
            min: number(p.get("min")),
            max: number(p.get("max")),
            sort: pick(p.get("sort"), [ "large", "small", "name" ], "large"),
            map: pick(p.get("map"), [ "readable", "scale" ], "readable"),
            graphSize: pick(p.get("graphSize"), [ "readable", "linear" ], "readable"),
            conflicts: p.get("conflicts") === "1",
            allies: p.get("allies") !== "0",
            rivals: p.get("rivals") !== "0",
            links: p.get("links") !== "0",
            motion: p.has("motion") ? p.get("motion") === "1" : null,
            lang: pick(p.get("lang"), [ "ru", "en" ], ""),
            ship: text(p.get("ship"), 200),
            compare: rawCompare.map(v => text(v, 200)),
            mapCamera: mapCamera && mapCamera[0] >= 1 && mapCamera[0] <= 30 && mapCamera[1] >= 0 && mapCamera[1] <= 1 && mapCamera[2] >= 0 && mapCamera[2] <= 1 ? mapCamera : null,
            camera: graphCamera && Math.hypot(graphCamera[0] - graphCamera[3], graphCamera[1] - graphCamera[4], graphCamera[2] - graphCamera[5]) > .01 ? graphCamera : null
        };
    }
    function format(value) {
        const s = {
            ...parse(""),
            ...value
        }, p = new URLSearchParams;
        if (s.view !== "poster") p.set("view", s.view);
        for (const key of [ "q", "universe", "media", "size", "min", "max" ]) if (s[key]) p.set(key, s[key]);
        if (s.sort !== "large") p.set("sort", s.sort);
        if (s.map !== "readable") p.set("map", s.map);
        if (s.graphSize !== "readable") p.set("graphSize", s.graphSize);
        if (s.conflicts) p.set("conflicts", "1");
        if (!s.allies) p.set("allies", "0");
        if (!s.rivals) p.set("rivals", "0");
        if (!s.links) p.set("links", "0");
        if (s.motion !== null && s.motion !== undefined) p.set("motion", s.motion ? "1" : "0");
        if (s.lang) p.set("lang", s.lang);
        if (s.ship) p.set("ship", s.ship);
        if (s.compare && s.compare.join("|") !== DEFAULT_COMPARE.join("|")) p.set("compare", s.compare.join("|"));
        for (const [key, values] of [ [ "mapCamera", s.mapCamera ], [ "camera", s.camera ] ]) if (values) p.set(key, values.map(n => Number(n.toFixed(key === "camera" ? 2 : 4))).join(","));
        return p.toString();
    }
    return {
        parse: parse,
        format: format,
        DEFAULT_COMPARE: DEFAULT_COMPARE
    };
});