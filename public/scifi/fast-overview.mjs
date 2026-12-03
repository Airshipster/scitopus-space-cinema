export function createFastOverview(loadThumbnail, onReady, sheetHint = 70) {
    const canvas = document.createElement("canvas");
    canvas.className = "fast-overview";
    canvas.hidden = true;
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true
    });
    if (!gl) return null;
    const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
    };
    const link = (v, f) => {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, v));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, f));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
        return p;
    };
    const common = `\n uniform vec4 rotation;uniform vec4 camera;uniform vec3 screen;\n vec3 rotatePoint(vec3 v){float x=v.x*rotation.x+v.z*rotation.y;float z=-v.x*rotation.y+v.z*rotation.x;return vec3(x,v.y*rotation.z-z*rotation.w,v.y*rotation.w+z*rotation.z);}\n vec2 pixel(vec3 v){float d=max(60.0,camera.x+v.z),sc=camera.y/d;return vec2(screen.x*.5+v.x*sc+camera.z,screen.z-v.y*sc+camera.w);}\n vec4 clipPosition(vec2 px,float d){float z=clamp((d-60.0)/50000.0,0.0,1.0)*2.0-1.0;return vec4((px.x/screen.x*2.0-1.0)*d,(1.0-px.y/screen.y*2.0)*d,z*d,d);}\n `;
    let cards, lines;
    try {
        cards = link(`#version 300 es\n  precision highp float;in vec2 corner;in vec3 axis;in vec3 normal;in vec3 binormal;in vec3 tangent;in vec4 info;in vec4 bounds;\n  uniform float phase;uniform float cutoff;uniform float mode;uniform vec2 posterSize;${common}\n  out vec2 tex;out vec2 localPos;flat out float hasImage;\n  void main(){if(info.z>cutoff){gl_Position=vec4(3.,3.,3.,1.);return;}float a=info.x+phase;vec3 outward=normal*cos(a)+binormal*sin(a);vec3 u=mode<.5?(-normal*sin(a)+binormal*cos(a)):normal;vec3 v=tangent;vec3 center=axis+info.y*outward;\n   vec3 c=rotatePoint(center),n=rotatePoint(mode<.5?outward:cross(tangent,normal));float facing=dot(n,vec3(-c.x,-c.y,-camera.x-c.z));\n   vec3 world=center+u*corner.x*posterSize.x+v*corner.y*posterSize.y,p=rotatePoint(world);float d=max(60.,camera.x+p.z);gl_Position=clipPosition(pixel(p),d);\n   vec2 k=vec2(corner.x+.5,.5-corner.y);if(facing<0.)k.x=1.-k.x;localPos=k;hasImage=info.w;tex=mix(bounds.xy,bounds.zw,k);\n  }`, `#version 300 es\n  precision highp float;uniform sampler2D atlas;in vec2 tex;in vec2 localPos;flat in float hasImage;out vec4 frag;\n  void main(){vec4 p=hasImage>.5?texture(atlas,tex):vec4(0.);if(p.a<.1){float edge=step(localPos.x,.06)+step(localPos.y,.04)+step(.94,localPos.x)+step(.96,localPos.y);frag=edge>0.?vec4(.29,.37,.40,1.):vec4(.04,.065,.08,1.);}else frag=vec4(p.rgb,1.);}\n `);
        lines = link(`#version 300 es\n  precision highp float;in vec2 corner;in vec3 start;in vec3 finish;in float kind;uniform float thickness;uniform float intensity;uniform float ratio;${common}out vec4 color;\n  void main(){vec3 a=rotatePoint(start),b=rotatePoint(finish);vec2 x=pixel(a),y=pixel(b),dir=y-x;float len=max(.001,length(dir));vec2 perp=vec2(-dir.y,dir.x)/len;float m=corner.x+.5;float w=kind<.5?1.15:thickness;vec2 q=mix(x,y,m)+perp*corner.y*w;float d=max(60.,camera.x+mix(a.z,b.z,m));gl_Position=clipPosition(q,d);color=kind<.5?vec4(.94,.72,.51,intensity<.8?0.:.68):kind<1.5?vec4(.15,.78,1.,intensity):vec4(.72,.45,1.,intensity);}\n `, `#version 300 es\n  precision highp float;in vec4 color;out vec4 frag;void main(){frag=color;}\n `);
    } catch {
        return null;
    }
    const max = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), needed = Math.max(1, sheetHint), choices = (navigator.deviceMemory || 8) <= 4 ? [ 12, 8, 6 ] : [ 18, 12, 8, 6 ], tile = choices.find(n => Math.floor(max / (16 * n)) * Math.floor(max / (24 * n)) >= needed);
    if (!tile) return null;
    const tw = tile, th = tile * 1.5, sw = 16 * tw, sh = 16 * th, cols = Math.min(Math.floor(max / sw), Math.max(1, Math.ceil(Math.sqrt(needed * sh / sw)))), rows = Math.ceil(needed / cols), capacity = cols * rows, aw = cols * sw, ah = rows * sh;
    if (max < Math.max(aw, ah)) return null;
    const staging = document.createElement("canvas");
    staging.width = sw;
    staging.height = sh;
    const paint = staging.getContext("2d");
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, aw, ah, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    if (gl.getError() !== gl.NO_ERROR) return null;
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([ -.5, -.5, .5, -.5, .5, .5, -.5, -.5, .5, .5, -.5, .5 ]), gl.STATIC_DRAW);
    const instances = gl.createBuffer(), lineBuffer = gl.createBuffer(), sheetSlots = new Map, loaded = new Set;
    let count = 0, queued = 0;
    function sheetSlot(info, id) {
        let slot = sheetSlots.get(info.file);
        if (slot !== undefined) return slot;
        if (sheetSlots.size >= capacity) return -1;
        slot = sheetSlots.size;
        sheetSlots.set(info.file, slot);
        queued++;
        const fetchAndUpload = attempt => loadThumbnail(id).then(tile => {
            if (gl.isContextLost()) return;
            paint.clearRect(0, 0, sw, sh);
            paint.imageSmoothingEnabled = true;
            paint.imageSmoothingQuality = "high";
            paint.drawImage(tile.sheet, 0, 0, sw, sh);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, slot % cols * sw, Math.floor(slot / cols) * sh, gl.RGBA, gl.UNSIGNED_BYTE, staging);
            loaded.add(info.file);
            onReady();
        }).catch(() => {
            if (attempt < 2) return new Promise(resolve => setTimeout(resolve, 3e3 * (attempt + 1))).then(() => fetchAndUpload(attempt + 1));
        }).finally(() => {
            if (attempt === 0) queued--;
        });
        fetchAndUpload(0);
        return slot;
    }
    function setData(layout, timeline, infoOf, axisOf, mode) {
        const files = new Set;
        for (const n of layout) {
            const t = infoOf(n.film.id);
            if (t) files.add(t.file);
        }
        if (files.size > capacity) return false;
        const data = new Float32Array(layout.length * 20);
        let k = 0;
        for (const node of layout) {
            const p = node.target, a = mode === "spiral" ? axisOf(node.index, layout.length) : {
                center: p,
                normal: {
                    x: -Math.sin(p.angle),
                    y: 0,
                    z: Math.cos(p.angle)
                },
                binormal: {
                    x: 0,
                    y: 0,
                    z: 0
                },
                tangent: {
                    x: 0,
                    y: 1,
                    z: 0
                },
                posterIndex: 0,
                around: 8,
                tubeRadius: 0
            }, c = a.center, n = a.normal, b = a.binormal, t = a.tangent, ti = infoOf(node.film.id), slot = ti ? sheetSlot(ti, node.film.id) : -1;
            for (const x of [ c.x, c.y, c.z, n.x, n.y, n.z, b.x, b.y, b.z, t.x, t.y, t.z ]) data[k++] = x;
            data[k++] = (a.posterIndex ?? node.index) / (a.around || 8) * Math.PI * 2;
            data[k++] = a.tubeRadius || 0;
            data[k++] = timeline.byId.get(node.film.id)?.time ?? node.film.year + .5;
            data[k++] = slot >= 0 ? 1 : 0;
            const x = slot < 0 ? 0 : slot % cols * sw + ti.col * tw, y = slot < 0 ? 0 : Math.floor(slot / cols) * sh + ti.row * th;
            data[k++] = (x + .5) / aw;
            data[k++] = (y + .5) / ah;
            data[k++] = (x + tw - .5) / aw;
            data[k++] = (y + th - .5) / ah;
        }
        count = layout.length;
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return true;
    }
    function base(program, width, height, dpr, camera, projection, clip) {
        gl.useProgram(program);
        gl.uniform4f(gl.getUniformLocation(program, "rotation"), projection.cy, projection.sy, projection.cp, projection.sp);
        gl.uniform4f(gl.getUniformLocation(program, "camera"), camera.distance, projection.focal, camera.panX, camera.panY);
        gl.uniform3f(gl.getUniformLocation(program, "screen"), width, height, (clip.top + clip.bottom) / 2);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        const c = gl.getAttribLocation(program, "corner");
        gl.enableVertexAttribArray(c);
        gl.vertexAttribPointer(c, 2, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(c, 0);
    }
    function draw({width: width, height: height, dpr: dpr, camera: camera, projection: projection, clip: clip, phase: phase, cutoff: cutoff, mode: mode, segments: segments}) {
        if (gl.isContextLost()) return false;
        try {
            const w = Math.round(width * dpr), h = Math.round(height * dpr);
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
            gl.viewport(0, 0, w, h);
            gl.disable(gl.SCISSOR_TEST);
            gl.clearColor(0, 0, 0, 0);
            gl.clearDepth(1);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.SCISSOR_TEST);
            gl.scissor(Math.max(0, Math.floor(clip.left * dpr)), Math.max(0, Math.floor((height - clip.bottom) * dpr)), Math.max(0, Math.ceil((clip.right - clip.left) * dpr)), Math.max(0, Math.ceil((clip.bottom - clip.top) * dpr)));
            gl.enable(gl.DEPTH_TEST);
            gl.depthFunc(gl.LEQUAL);
            gl.depthMask(true);
            gl.disable(gl.CULL_FACE);
            gl.disable(gl.BLEND);
            base(cards, width, height, dpr, camera, projection, clip);
            gl.bindBuffer(gl.ARRAY_BUFFER, instances);
            const stride = 20 * 4;
            for (const [name, size, off] of [ [ "axis", 3, 0 ], [ "normal", 3, 3 ], [ "binormal", 3, 6 ], [ "tangent", 3, 9 ], [ "info", 4, 12 ], [ "bounds", 4, 16 ] ]) {
                const loc = gl.getAttribLocation(cards, name);
                gl.enableVertexAttribArray(loc);
                gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, off * 4);
                gl.vertexAttribDivisor(loc, 1);
            }
            gl.uniform1f(gl.getUniformLocation(cards, "phase"), mode === "spiral" ? phase : 0);
            gl.uniform1f(gl.getUniformLocation(cards, "cutoff"), cutoff);
            gl.uniform1f(gl.getUniformLocation(cards, "mode"), mode === "spiral" ? 0 : 1);
            gl.uniform2f(gl.getUniformLocation(cards, "posterSize"), mode === "spiral" ? 14 : 18, mode === "spiral" ? 21 : 27);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.uniform1i(gl.getUniformLocation(cards, "atlas"), 0);
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
            if (segments.length) {
                base(lines, width, height, dpr, camera, projection, clip);
                gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
                gl.bufferData(gl.ARRAY_BUFFER, segments, gl.DYNAMIC_DRAW);
                for (const [name, size, off] of [ [ "start", 3, 0 ], [ "finish", 3, 3 ], [ "kind", 1, 6 ] ]) {
                    const loc = gl.getAttribLocation(lines, name);
                    gl.enableVertexAttribArray(loc);
                    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 28, off * 4);
                    gl.vertexAttribDivisor(loc, 1);
                }
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                gl.depthMask(false);
                for (const [thickness, intensity] of [ [ 14, .12 ], [ 6, .3 ], [ 1.5, .95 ] ]) {
                    gl.uniform1f(gl.getUniformLocation(lines, "thickness"), thickness);
                    gl.uniform1f(gl.getUniformLocation(lines, "intensity"), intensity);
                    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, segments.length / 7);
                }
                gl.depthMask(true);
            }
            gl.disable(gl.SCISSOR_TEST);
            return true;
        } catch {
            return false;
        }
    }
    return {
        canvas: canvas,
        setData: setData,
        draw: draw,
        capacity: capacity,
        dispose: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
        stats: () => ({
            count: count,
            sheets: sheetSlots.size,
            loaded: loaded.size,
            queued: queued,
            capacity: capacity,
            tile: [ tw, th ]
        })
    };
}