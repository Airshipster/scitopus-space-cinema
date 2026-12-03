import http from "node:http";

import fs from "node:fs";

import path from "node:path";

import { fileURLToPath } from "node:url";

import { Readable } from "node:stream";

const root = path.dirname(fileURLToPath(import.meta.url));

const publicRoot = path.join(root, "public");

const remoteCatalogues = new Set(["/scifi/data/catalog-public.json", "/scifi/data/imdb-candidates-v44.json"]);

const vendor = new Map([ [ "three.module.js", "three/build/three.module.js" ], [ "three.core.js", "three/build/three.core.js" ], [ "3d-force-graph.min.js", "3d-force-graph/dist/3d-force-graph.min.js" ] ]);

const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".woff2": "font/woff2"
};

http.createServer((request, response) => {
    let name;
    try {
        name = decodeURIComponent(new URL(request.url || "/", "https://example.invalid").pathname);
    } catch {
        response.writeHead(400);
        response.end();
        return;
    }
    if (name === "/") {
        response.writeHead(302, {
            Location: "/scifi/"
        });
        response.end();
        return;
    }
    if (name === "/scifi" || name === "/starships") {
        response.writeHead(302, {
            Location: name + "/"
        });
        response.end();
        return;
    }
    if (!name.startsWith("/scifi/") && !name.startsWith("/starships/")) {
        response.writeHead(404);
        response.end();
        return;
    }
    if (name.endsWith("/")) name += "index.html";
    let file = path.resolve(publicRoot, "." + name), safe = file.startsWith(publicRoot + path.sep);
    if (name.startsWith("/starships/vendor/")) {
        const item = vendor.get(name.slice("/starships/vendor/".length));
        safe = !!item;
        file = path.resolve(root, "node_modules", item || "missing");
    }
    if (!safe || name.split("/").some(part => part.startsWith("."))) {
        response.writeHead(404);
        response.end();
        return;
    }
    if (remoteCatalogues.has(name) && !fs.existsSync(file)) {
        fetch("https://scitopus.com" + name, { signal: AbortSignal.timeout(60000) }).then(upstream => {
            if (!upstream.ok || !upstream.body) throw Error("Catalogue unavailable");
            response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            const stream = Readable.fromWeb(upstream.body);
            stream.on("error", () => response.destroy());
            response.on("close", () => stream.destroy());
            stream.pipe(response);
        }).catch(() => {
            if (!response.headersSent) response.writeHead(502);
            response.end();
        });
        return;
    }
    fs.readFile(file, (error, data) => {
        if (error) {
            response.writeHead(404);
            response.end();
            return;
        }
        response.writeHead(200, {
            "Content-Type": types[path.extname(file)] || "application/octet-stream"
        });
        response.end(data);
    });
}).listen(Number(process.env.PORT || 4173));