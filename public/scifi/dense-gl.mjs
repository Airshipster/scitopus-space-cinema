export function createDenseRenderer() {
    const canvas = document.createElement("canvas");
    canvas.className = "dense-points";
    canvas.hidden = true;
    canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", {
        alpha: true,
        antialias: false,
        premultipliedAlpha: true,
        preserveDrawingBuffer: true
    });
    if (!gl) return createCanvasDenseRenderer();
    const shader = (kind, source) => {
        const s = gl.createShader(kind);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
    };
    let program;
    try {
        program = gl.createProgram();
        gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es\n  in vec3 axis;in vec3 normal;in vec3 binormal;in vec4 info;in vec3 pointColor;\n  uniform vec4 rotation;uniform vec4 camera;uniform vec3 screen;uniform vec2 posterSize;uniform float phase;uniform float cutoff;uniform float pixelRatio;uniform float twoSided;\n  out float opacity;out vec3 tint;\n  vec3 rotatePoint(vec3 v){float x=v.x*rotation.x+v.z*rotation.y;float z=-v.x*rotation.y+v.z*rotation.x;return vec3(x,v.y*rotation.z-z*rotation.w,v.y*rotation.w+z*rotation.z);}\n  void main(){\n   float a=info.x+phase;vec3 outward=normal*cos(a)+binormal*sin(a);vec3 p=rotatePoint(axis+info.y*outward),n=rotatePoint(outward);\n   float depth=max(60.0,camera.x+p.z),scale=camera.y/depth,area=posterSize.x*posterSize.y*scale*scale;\n   float facing=dot(n,vec3(-p.x,-p.y,-camera.x-p.z));\n   float detailThreshold=info.w>.5?16.0:64.0;\n   if(info.z>cutoff||(facing<0.0&&twoSided<.5)||area>=detailThreshold){gl_Position=vec4(3.0,3.0,0.0,1.0);opacity=0.0;return;}\n   vec2 xy=vec2(screen.x*.5+p.x*scale+camera.z,screen.z-p.y*scale+camera.w);\n   gl_Position=vec4(xy.x/screen.x*2.0-1.0,1.0-xy.y/screen.y*2.0,0.0,1.0);\n   gl_PointSize=clamp(max(1.0,posterSize.x*scale)*pixelRatio,1.0,5.0*pixelRatio);opacity=info.w>.5?.85:.42;tint=pointColor;\n  }`));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es\n   precision highp float;in float opacity;in vec3 tint;out vec4 color;void main(){color=vec4(tint,opacity);}`));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    } catch {
        return createCanvasDenseRenderer();
    }
    const buffer = gl.createBuffer();
    let count = 0, maxRadius = 0;
    return {
        canvas: canvas,
        get count() {
            return count;
        },
        get maxRadius() {
            return maxRadius;
        },
        setData(layout, timeline, thumbnailInfo, tubeAxisFrame, mode, colors) {
            const data = new Float32Array(layout.length * 16);
            let k = 0;
            maxRadius = 0;
            for (const node of layout) {
                const hasThumb = !!thumbnailInfo(node.film.id), a = mode === "cylinder" ? {
                    center: node.target,
                    normal: node.target.normal,
                    binormal: {
                        x: 0,
                        y: 0,
                        z: 0
                    },
                    posterIndex: 0,
                    around: 8,
                    tubeRadius: 0
                } : tubeAxisFrame(node.index, layout.length), n = a.normal, b = a.binormal, c = a.center, posterIndex = a.posterIndex ?? node.index, around = a.around || 8, radius = a.tubeRadius ?? 18.5;
                data[k++] = c.x;
                data[k++] = c.y;
                data[k++] = c.z;
                data[k++] = n.x;
                data[k++] = n.y;
                data[k++] = n.z;
                data[k++] = b.x;
                data[k++] = b.y;
                data[k++] = b.z;
                data[k++] = posterIndex / around * Math.PI * 2;
                data[k++] = radius;
                data[k++] = timeline.byId.get(node.film.id)?.time ?? node.film.year + .5;
                data[k++] = hasThumb ? 1 : 0;
                const hex = colors[node.film.category] || "#8babb7", v = parseInt(hex.slice(1), 16);
                data[k++] = hasThumb ? (v >> 16 & 255) / 255 : .34;
                data[k++] = hasThumb ? (v >> 8 & 255) / 255 : .48;
                data[k++] = hasThumb ? (v & 255) / 255 : .55;
                maxRadius = Math.max(maxRadius, Math.hypot(c.x, c.y, c.z) + radius + 22);
            }
            count = k / 16;
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, k), gl.STATIC_DRAW);
        },
        draw({width: width, height: height, dpr: dpr, camera: cam, projection: projection, clip: clip, phase: phase, cutoff: cutoff, mode: mode}) {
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
                gl.clear(gl.COLOR_BUFFER_BIT);
                gl.enable(gl.SCISSOR_TEST);
                gl.scissor(Math.max(0, Math.floor(clip.left * dpr)), Math.max(0, Math.floor((height - clip.bottom) * dpr)), Math.max(0, Math.ceil((clip.right - clip.left) * dpr)), Math.max(0, Math.ceil((clip.bottom - clip.top) * dpr)));
                gl.useProgram(program);
                gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
                const stride = 16 * 4;
                for (const [name, size, offset] of [ [ "axis", 3, 0 ], [ "normal", 3, 3 ], [ "binormal", 3, 6 ], [ "info", 4, 9 ], [ "pointColor", 3, 13 ] ]) {
                    const loc = gl.getAttribLocation(program, name);
                    gl.enableVertexAttribArray(loc);
                    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset * 4);
                }
                gl.uniform4f(gl.getUniformLocation(program, "rotation"), projection.cy, projection.sy, projection.cp, projection.sp);
                gl.uniform4f(gl.getUniformLocation(program, "camera"), cam.distance, projection.focal, cam.panX, cam.panY);
                gl.uniform3f(gl.getUniformLocation(program, "screen"), width, height, (clip.top + clip.bottom) / 2);
                gl.uniform2f(gl.getUniformLocation(program, "posterSize"), mode === "cylinder" ? 18 : 14, mode === "cylinder" ? 27 : 21);
                gl.uniform1f(gl.getUniformLocation(program, "phase"), mode === "cylinder" ? 0 : phase);
                gl.uniform1f(gl.getUniformLocation(program, "twoSided"), 1);
                gl.uniform1f(gl.getUniformLocation(program, "cutoff"), cutoff);
                gl.uniform1f(gl.getUniformLocation(program, "pixelRatio"), dpr);
                gl.enable(gl.BLEND);
                gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
                gl.drawArrays(gl.POINTS, 0, count);
                gl.disable(gl.SCISSOR_TEST);
                return true;
            } catch {
                return false;
            }
        }
    };
}

function createCanvasDenseRenderer() {
    const canvas = document.createElement("canvas");
    canvas.hidden = true;
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    let data = new Float32Array(0), groups = [], count = 0, maxRadius = 0;
    return {
        canvas: canvas,
        get count() {
            return count;
        },
        get maxRadius() {
            return maxRadius;
        },
        setData(layout, timeline, thumbnailInfo, tubeAxisFrame, mode, colors) {
            data = new Float32Array(layout.length * 15);
            const groupIndex = new Map;
            groups = [];
            let k = 0;
            maxRadius = 0;
            for (const node of layout) {
                const hasThumb = !!thumbnailInfo(node.film.id), a = mode === "cylinder" ? {
                    center: node.target,
                    normal: node.target.normal,
                    binormal: {
                        x: 0,
                        y: 0,
                        z: 0
                    },
                    posterIndex: 0,
                    around: 8,
                    tubeRadius: 0
                } : tubeAxisFrame(node.index, layout.length), c = a.center, n = a.normal, b = a.binormal, r = a.tubeRadius ?? 18.5, angle = (a.posterIndex ?? node.index) / (a.around || 8) * Math.PI * 2, style = hasThumb ? colors[node.film.category] || "#8babb7" : "#577a8c";
                if (!groupIndex.has(style)) {
                    groupIndex.set(style, groups.length);
                    groups.push({
                        style: style,
                        alpha: hasThumb ? .85 : .42
                    });
                }
                data[k++] = c.x;
                data[k++] = c.y;
                data[k++] = c.z;
                data[k++] = n.x;
                data[k++] = n.y;
                data[k++] = n.z;
                data[k++] = b.x;
                data[k++] = b.y;
                data[k++] = b.z;
                data[k++] = Math.cos(angle);
                data[k++] = Math.sin(angle);
                data[k++] = r;
                data[k++] = timeline.byId.get(node.film.id)?.time ?? node.film.year + .5;
                data[k++] = hasThumb ? 1 : 0;
                data[k++] = groupIndex.get(style);
                maxRadius = Math.max(maxRadius, Math.hypot(c.x, c.y, c.z) + r + 22);
            }
            count = layout.length;
        },
        draw({width: width, height: height, dpr: dpr, camera: camera, projection: projection, clip: clip, phase: phase, cutoff: cutoff, mode: mode}) {
            const w = Math.round(width * dpr), h = Math.round(height * dpr);
            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);
            ctx.save();
            ctx.beginPath();
            ctx.rect(clip.left, clip.top, clip.right - clip.left, clip.bottom - clip.top);
            ctx.clip();
            const paths = groups.map(() => new Path2D), cp = Math.cos(mode === "cylinder" ? 0 : phase), sp = Math.sin(mode === "cylinder" ? 0 : phase), {cy: cy, sy: sy, cp: pitchCos, sp: pitchSin, focal: focal} = projection, posterArea = mode === "cylinder" ? 486 : 294, posterWidth = mode === "cylinder" ? 18 : 14;
            for (let i = 0; i < data.length; i += 15) {
                if (data[i + 12] > cutoff) continue;
                const ca = data[i + 9] * cp - data[i + 10] * sp, sa = data[i + 10] * cp + data[i + 9] * sp, nx = data[i + 3] * ca + data[i + 6] * sa, ny = data[i + 4] * ca + data[i + 7] * sa, nz = data[i + 5] * ca + data[i + 8] * sa, r = data[i + 11], wx = data[i] + r * nx, wy = data[i + 1] + r * ny, wz = data[i + 2] + r * nz, x = wx * cy + wz * sy, z = -wx * sy + wz * cy, y = wy * pitchCos - z * pitchSin, depth = wy * pitchSin + z * pitchCos, rx = nx * cy + nz * sy, rz = -nx * sy + nz * cy, ry = ny * pitchCos - rz * pitchSin, rdepth = ny * pitchSin + rz * pitchCos, scale = focal / Math.max(60, camera.distance + depth);
                if (posterArea * scale * scale >= (data[i + 13] > .5 ? 16 : 64)) continue;
                const px = width * .5 + x * scale + camera.panX, py = (clip.top + clip.bottom) / 2 - y * scale + camera.panY;
                if (px < clip.left - 5 || px > clip.right + 5 || py < clip.top - 5 || py > clip.bottom + 5) continue;
                const size = Math.max(1, Math.min(5, posterWidth * scale));
                paths[data[i + 14]].rect(px - size / 2, py - size / 2, size, size);
            }
            groups.forEach((g, i) => {
                ctx.fillStyle = g.style;
                ctx.globalAlpha = g.alpha;
                ctx.fill(paths[i]);
            });
            ctx.globalAlpha = 1;
            ctx.restore();
            return true;
        }
    };
}