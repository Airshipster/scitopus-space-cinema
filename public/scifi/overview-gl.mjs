export function createOverviewRenderer() {
    const canvas = document.createElement("canvas"), gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true
    });
    if (!gl) return null;
    const shader = (type, source) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
    };
    let program;
    try {
        program = gl.createProgram();
        gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es\n   in vec2 position;in vec2 uv;in vec4 color;uniform vec2 screen;out vec2 tex;out vec4 tint;\n   void main(){gl_Position=vec4(position.x/screen.x*2.0-1.0,1.0-position.y/screen.y*2.0,0.0,1.0);tex=uv;tint=color;}`));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es\n   precision highp float;uniform sampler2D atlas;uniform sampler2D details;in vec2 tex;in vec4 tint;out vec4 frag;\n   void main(){if(tex.x < -1.5)frag=texture(details,vec2(-2.0-tex.x,tex.y))*tint;else if(tex.x<0.0)frag=tint;else frag=texture(atlas,tex)*tint;}`));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    } catch {
        return null;
    }
    const maximum = gl.getParameter(gl.MAX_TEXTURE_SIZE), smallDevice = (navigator.deviceMemory || 8) <= 4;
    const tileWidth = maximum >= 3024 && !smallDevice ? 18 : 12, tileHeight = tileWidth * 1.5, sheetWidth = 16 * tileWidth, sheetHeight = 16 * tileHeight, columns = 10, capacity = 70, atlasWidth = columns * sheetWidth, atlasHeight = 7 * sheetHeight;
    if (maximum < Math.max(atlasWidth, atlasHeight)) return null;
    const staging = document.createElement("canvas");
    staging.width = sheetWidth;
    staging.height = sheetHeight;
    const painter = staging.getContext("2d");
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, atlasWidth, atlasHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (gl.getError() !== gl.NO_ERROR) return null;
    const detailWidth = 36, detailHeight = 54, detailColumns = 32, detailCapacity = 1024, detailsWidth = detailWidth * detailColumns, detailsHeight = detailHeight * (detailCapacity / detailColumns), detailCanvas = document.createElement("canvas");
    detailCanvas.width = detailWidth;
    detailCanvas.height = detailHeight;
    const detailPainter = detailCanvas.getContext("2d");
    const detailTexture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, detailTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, detailsWidth, detailsHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const detailAvailable = gl.getError() === gl.NO_ERROR, detailCache = new Map;
    if (!detailAvailable) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    let detailCount = 0, detailUpdates = 0, pendingDetail = false;
    const buffer = gl.createBuffer(), sheets = new WeakMap;
    let sheetCount = 0, vertices = new Float32Array(1024 * 1024), used = 0;
    function slot(tile) {
        if (!tile?.sheet) return null;
        let index = sheets.get(tile.sheet);
        if (index === undefined) {
            if (sheetCount >= capacity) return null;
            index = sheetCount++;
            sheets.set(tile.sheet, index);
            painter.clearRect(0, 0, sheetWidth, sheetHeight);
            painter.imageSmoothingEnabled = true;
            painter.imageSmoothingQuality = "high";
            painter.drawImage(tile.sheet, 0, 0, sheetWidth, sheetHeight);
            painter.strokeStyle = "rgba(184,196,204,.55)";
            painter.lineWidth = .35;
            painter.beginPath();
            for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) painter.rect(x * tileWidth + .2, y * tileHeight + .2, tileWidth - .4, tileHeight - .4);
            painter.stroke();
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, index % columns * sheetWidth, Math.floor(index / columns) * sheetHeight, gl.RGBA, gl.UNSIGNED_BYTE, staging);
        }
        const x = index % columns * sheetWidth + Math.round(tile.sx / tile.sw) * tileWidth, y = Math.floor(index / columns) * sheetHeight + Math.round(tile.sy / tile.sh) * tileHeight;
        return {
            u0: (x + .5) / atlasWidth,
            v0: (y + .5) / atlasHeight,
            u1: (x + tileWidth - .5) / atlasWidth,
            v1: (y + tileHeight - .5) / atlasHeight
        };
    }
    function detailSlot(film, entry, desired, victims, area) {
        if (!detailAvailable || !desired.has(film.id)) return null;
        const tile = entry.tile;
        let record = detailCache.get(film.id);
        if (record && record.tile !== tile) record.tile = null;
        if (!record || !record.tile) {
            let index = record?.index, victimKey = null, usingNew = false;
            if (index === undefined) {
                if (detailCount < detailCapacity) {
                    index = detailCount;
                    usingNew = true;
                } else {
                    const victim = victims.items[victims.next];
                    if (!victim || victim.area > 0 && area < victim.area * 1.5) return null;
                    index = victim.index;
                    victimKey = victim.id;
                }
            }
            if (detailUpdates >= 12) {
                pendingDetail = true;
                return null;
            }
            if (usingNew) detailCount++;
            if (victimKey !== null) {
                detailCache.delete(victimKey);
                victims.next++;
            }
            detailPainter.clearRect(0, 0, detailWidth, detailHeight);
            detailPainter.imageSmoothingEnabled = true;
            detailPainter.imageSmoothingQuality = "high";
            if (tile.sheet) detailPainter.drawImage(tile.sheet, tile.sx, tile.sy, tile.sw, tile.sh, 0, 0, detailWidth, detailHeight); else detailPainter.drawImage(tile, 0, 0, detailWidth, detailHeight);
            const x = index % detailColumns * detailWidth, y = Math.floor(index / detailColumns) * detailHeight;
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, detailTexture);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, detailCanvas);
            detailCache.set(film.id, record = {
                index: index,
                tile: tile
            });
            detailUpdates++;
        }
        const x = record.index % detailColumns * detailWidth, y = Math.floor(record.index / detailColumns) * detailHeight;
        return {
            u0: -2 - (x + .5) / detailsWidth,
            v0: (y + .5) / detailsHeight,
            u1: -2 - (x + detailWidth - .5) / detailsWidth,
            v1: (y + detailHeight - .5) / detailsHeight
        };
    }
    function vertex(x, y, u, v, r, g, b, a) {
        if (used + 8 > vertices.length) {
            const next = new Float32Array(vertices.length * 2);
            next.set(vertices);
            vertices = next;
        }
        vertices[used++] = x;
        vertices[used++] = y;
        vertices[used++] = u;
        vertices[used++] = v;
        vertices[used++] = r;
        vertices[used++] = g;
        vertices[used++] = b;
        vertices[used++] = a;
    }
    function quad(p, uv, color) {
        const c = p.corners, [r, g, b, a] = color, u0 = uv?.u0 ?? -1, v0 = uv?.v0 ?? -1, u1 = uv?.u1 ?? -1, v1 = uv?.v1 ?? -1;
        vertex(c[0].x, c[0].y, u0, v0, r, g, b, a);
        vertex(c[1].x, c[1].y, u1, v0, r, g, b, a);
        vertex(c[2].x, c[2].y, u1, v1, r, g, b, a);
        vertex(c[0].x, c[0].y, u0, v0, r, g, b, a);
        vertex(c[2].x, c[2].y, u1, v1, r, g, b, a);
        vertex(c[3].x, c[3].y, u0, v1, r, g, b, a);
    }
    function line(from, to, width, color) {
        const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy);
        if (len < .01) return;
        const nx = -dy / len * width / 2, ny = dx / len * width / 2;
        quad({
            corners: [ {
                x: from.x + nx,
                y: from.y + ny
            }, {
                x: to.x + nx,
                y: to.y + ny
            }, {
                x: to.x - nx,
                y: to.y - ny
            }, {
                x: from.x - nx,
                y: from.y - ny
            } ]
        }, null, color);
    }
    return {
        canvas: canvas,
        get pendingDetail() {
            return pendingDetail;
        },
        get detailAvailable() {
            return detailAvailable;
        },
        stats() {
            return {
                overviewTile: [ tileWidth, tileHeight ],
                detailTile: [ detailWidth, detailHeight ],
                detailCapacity: detailCapacity,
                detailCached: detailCache.size,
                detailAvailable: detailAvailable,
                pendingDetail: pendingDetail
            };
        },
        draw({bins: bins, width: width, height: height, dpr: dpr, posterEntry: posterEntry, filmAlpha: filmAlpha}) {
            if (gl.isContextLost()) return false;
            try {
                const w = Math.round(width * dpr), h = Math.round(height * dpr);
                if (canvas.width !== w || canvas.height !== h) {
                    canvas.width = w;
                    canvas.height = h;
                }
                gl.viewport(0, 0, w, h);
                gl.clearColor(0, 0, 0, 0);
                gl.clear(gl.COLOR_BUFFER_BIT);
                used = 0;
                detailUpdates = 0;
                pendingDetail = false;
                const candidates = [];
                if (detailAvailable) for (const bin of bins) for (const layer of bin) if (layer.kind === "poster" && layer.poster.area >= 144) {
                    const p = layer.poster, e = posterEntry(p.film, p.area);
                    if (e.status === "ready" && e.tile?.sheet || e.status === "missing" && e.detailedFallback || e.status === "error" && p.area > 240) candidates.push(p);
                }
                candidates.sort((a, b) => b.area - a.area);
                const visibleAreas = new Map(candidates.map(p => [ p.film.id, p.area ])), desired = new Set(candidates.slice(0, detailCapacity).map(p => p.film.id));
                const victims = {
                    next: 0,
                    items: [ ...detailCache ].filter(([id]) => !desired.has(id)).map(([id, item]) => ({
                        id: id,
                        index: item.index,
                        area: visibleAreas.get(id) || 0
                    })).sort((a, b) => a.area - b.area)
                };
                for (const bin of bins) {
                    if (!bin.length) continue;
                    for (const kind of [ "thread", "beam", "beam-alt" ]) for (const layer of bin) if (layer.kind === kind) {
                        if (kind === "thread") line(layer.from, layer.to, 1.15, [ .94, .72, .51, .67 ]); else if (kind === "beam-alt") {
                            line(layer.from, layer.to, 19, [ .58, .26, 1, .18 ]);
                            line(layer.from, layer.to, 12, [ .62, .32, 1, .3 ]);
                            line(layer.from, layer.to, 5, [ .72, .43, 1, .78 ]);
                            line(layer.from, layer.to, 1.5, [ 1, .94, 1, 1 ]);
                        } else {
                            line(layer.from, layer.to, 19, [ .05, .63, 1, .2 ]);
                            line(layer.from, layer.to, 12, [ .08, .72, 1, .34 ]);
                            line(layer.from, layer.to, 5, [ .1, .74, 1, .75 ]);
                            line(layer.from, layer.to, 1.5, [ .94, 1, 1, 1 ]);
                        }
                    }
                    for (const layer of bin.filter(x => x.kind === "poster").sort((a, b) => b.depth - a.depth)) {
                        const p = layer.poster, entry = posterEntry(p.film, p.area), uv = detailSlot(p.film, entry, desired, victims, p.area) || (entry.status === "ready" ? slot(entry.tile) : null), alpha = filmAlpha(p.film);
                        if (uv) quad(p, uv, [ 1, 1, 1, alpha ]); else {
                            quad(p, null, [ .28, .36, .4, alpha ]);
                            if (p.area > 5) {
                                const c = p.corners, x = (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y = (c[0].y + c[1].y + c[2].y + c[3].y) / 4;
                                quad({
                                    corners: c.map(q => ({
                                        x: x + (q.x - x) * .78,
                                        y: y + (q.y - y) * .78
                                    }))
                                }, null, [ .045, .065, .08, alpha ]);
                            }
                        }
                    }
                }
                gl.useProgram(program);
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, texture);
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D, detailTexture);
                gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
                gl.bufferData(gl.ARRAY_BUFFER, vertices.subarray(0, used), gl.DYNAMIC_DRAW);
                const stride = 8 * 4;
                for (const [name, size, offset] of [ [ "position", 2, 0 ], [ "uv", 2, 2 ], [ "color", 4, 4 ] ]) {
                    const loc = gl.getAttribLocation(program, name);
                    gl.enableVertexAttribArray(loc);
                    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset * 4);
                }
                gl.uniform2f(gl.getUniformLocation(program, "screen"), width, height);
                gl.uniform1i(gl.getUniformLocation(program, "atlas"), 0);
                gl.uniform1i(gl.getUniformLocation(program, "details"), 1);
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                gl.drawArrays(gl.TRIANGLES, 0, used / 8);
                return true;
            } catch {
                return false;
            }
        }
    };
}