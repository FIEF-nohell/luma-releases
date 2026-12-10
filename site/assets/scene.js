// Luma landing page scene: a small room corner (chair, books, plant, rug) shown the way Luma builds it.
// Every point starts on one of the video frames it was "filmed" in (the point projected onto that camera's image
// plane), flies out into 3D, and the scroll walks the stages: frames, camera poses (sparse), dense depth (viridis by
// distance, like Luma's depth view), fusion (true colour) and mesh. Plain WebGL2, no libraries.

const canvas = document.getElementById("scene");
const root = document.documentElement;
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
const gl = canvas && canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: "high-performance" });

if (!gl) {
  root.classList.add("no-gl");
} else {
  start();
}

function start() {
  // ---------- small helpers ----------
  let seed = 7;
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- the scene as triangles ----------
  // Each triangle: 3 vertices, its colour function and a sampling weight (points per square metre, relative).
  const tris = [];
  function tri(a, b, c, col, w) { tris.push({ a, b, c, col, w }); }
  function quad(a, b, c, d, col, w) { tri(a, b, c, col, w); tri(a, c, d, col, w); }
  function box(cx, cy, cz, sx, sy, sz, col, w = 1) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], col, w);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col, w * 0.3);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, w);
    quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, w);
    quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, w);
    quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, w);
  }
  function lathe(cx, cz, prof, segs, col, w = 1) {
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      for (let j = 0; j < prof.length - 1; j++) {
        const [r0, y0] = prof[j], [r1, y1] = prof[j + 1];
        const p = (r, y, a) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
        quad(p(r0, y0, a0), p(r0, y0, a1), p(r1, y1, a1), p(r1, y1, a0), col, w);
      }
    }
  }
  function blob(cx, cy, cz, r, col, w = 1) {
    // Icosphere, subdivided twice, pushed out by a smooth noise so it reads as foliage.
    const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < 2; s++) {
      const nf = [], cache = new Map();
      const mid = (i, j) => { const k = i < j ? i + "_" + j : j + "_" + i; if (!cache.has(k)) { cache.set(k, v.length); v.push(norm([(v[i][0] + v[j][0]) / 2, (v[i][1] + v[j][1]) / 2, (v[i][2] + v[j][2]) / 2])); } return cache.get(k); };
      for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      f = nf;
    }
    const ph = rnd() * 10;
    const pts = v.map(([x, y, z]) => { const k = 1 + 0.18 * Math.sin(x * 5 + ph) * Math.sin(y * 4 + ph * 0.7) * Math.sin(z * 6 - ph); return [cx + x * r * k, cy + y * r * k * 0.9, cz + z * r * k]; });
    for (const [a, b, c] of f) tri(pts[a], pts[b], pts[c], col, w);
  }

  // Colours (functions of the point so patterns survive in the cloud).
  const wood = (p) => { const s = 0.5 + 0.5 * Math.sin(p[0] * 60 + Math.sin(p[2] * 9) * 3 + p[1] * 8); return [lerp(0.47, 0.62, s), lerp(0.30, 0.41, s), lerp(0.17, 0.24, s)]; };
  const rug = (p) => { const r = Math.hypot(p[0], p[2]); const band = Math.floor(r * 7.5 + 1e-4) % 3; return band === 0 ? hex(0x34345a) : band === 1 ? hex(0x6e6a92) : hex(0xb8b2c9); };
  const floorC = (p) => { const s = 0.5 + 0.5 * Math.sin(p[0] * 11) * Math.sin(p[2] * 13); return [0.22 + s * 0.05, 0.22 + s * 0.05, 0.25 + s * 0.05]; };
  const solid = (h) => { const c = hex(h); return () => c; };
  const leaf = (p) => { const s = 0.5 + 0.5 * Math.sin(p[0] * 40 + p[1] * 31 + p[2] * 27); return [lerp(0.2, 0.36, s), lerp(0.42, 0.6, s), lerp(0.18, 0.26, s)]; };

  // Floor: a square slab under a round rug.
  quad([-1.2, 0, -1.2], [-1.2, 0, 1.2], [1.2, 0, 1.2], [1.2, 0, -1.2], floorC, 0.35);
  lathe(0, 0, Array.from({ length: 9 }, (_, i) => [i / 7.5, 0.004]), 40, rug, 0.9);
  // Chair.
  const cx = -0.3, cz = 0.05;
  box(cx, 0.45, cz, 0.48, 0.05, 0.46, wood, 1.4);
  for (const [dx, dz] of [[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]]) box(cx + dx, 0.215, cz + dz, 0.04, 0.43, 0.04, wood, 2.5);
  for (const dx of [-0.21, 0.21]) box(cx + dx, 0.71, cz - 0.2, 0.045, 0.48, 0.04, wood, 2.5);
  for (const y of [0.62, 0.76, 0.9]) box(cx, y, cz - 0.2, 0.42, 0.06, 0.025, wood, 2.2);
  // Books on the seat.
  box(cx + 0.03, 0.4925, cz + 0.04, 0.3, 0.035, 0.22, solid(0x8a3b4a), 3);
  box(cx + 0.01, 0.5275, cz + 0.05, 0.26, 0.035, 0.19, solid(0xd9d2bf), 3);
  box(cx + 0.04, 0.56, cz + 0.03, 0.22, 0.03, 0.17, solid(0x3b6ea5), 3);
  // Plant in a glazed pot.
  const px = 0.5, pz = -0.2;
  lathe(px, pz, [[0.0, 0.0], [0.12, 0.0], [0.16, 0.06], [0.17, 0.3], [0.19, 0.33], [0.15, 0.33]], 28, solid(0x3f5f8a), 2.2);
  blob(px, 0.5, pz, 0.17, leaf, 2.2);
  blob(px + 0.12, 0.62, pz + 0.05, 0.13, leaf, 2.2);
  blob(px - 0.08, 0.7, pz - 0.04, 0.12, leaf, 2.2);
  blob(px + 0.02, 0.8, pz + 0.02, 0.09, leaf, 2.2);
  // A side stool with a mug.
  const sx = 0.45, sz = 0.42;
  lathe(sx, sz, [[0, 0.36], [0.17, 0.36], [0.17, 0.33], [0.04, 0.32], [0.035, 0.02], [0.12, 0.0]], 24, solid(0x2b2b33), 1.6);
  lathe(sx + 0.02, sz, [[0, 0.361], [0.045, 0.361], [0.045, 0.45], [0.04, 0.45]], 18, solid(0xe8e4dc), 4);

  // ---------- cameras along the filmed path ----------
  const target = [0, 0.38, 0];
  const NCAM = 11, FOV = 0.9, ASPECT = 16 / 9, PLANE = 0.42;
  const cams = [];
  for (let i = 0; i < NCAM; i++) {
    const a = -2.35 + (i / (NCAM - 1)) * 4.0;
    const eye = [Math.sin(a) * 2.25, 1.05 + 0.22 * Math.sin(i * 1.3), Math.cos(a) * 2.25];
    const fwd = norm(sub(target, eye));
    const right = norm(cross(fwd, [0, 1, 0]));
    const up = cross(right, fwd);
    cams.push({ eye, fwd, right, up, th: Math.tan(FOV / 2) });
  }

  // ---------- sample the cloud ----------
  const small = Math.min(window.innerWidth, window.innerHeight) < 700 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  const N = small ? 34000 : 78000;
  const areas = []; let total = 0;
  for (const t of tris) {
    t.n = norm(cross(sub(t.b, t.a), sub(t.c, t.a)));
    t.area = len(cross(sub(t.b, t.a), sub(t.c, t.a))) / 2;
    total += t.area * t.w; areas.push(total);
  }
  const aPos = new Float32Array(N * 3), aFrame = new Float32Array(N * 3), aCol = new Float32Array(N * 3), aRnd = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const x = rnd() * total;
    let lo = 0, hi = areas.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (areas[m] < x) lo = m + 1; else hi = m; }
    const t = tris[lo];
    let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const j = (rnd() - 0.5) * 0.008;
    const p = [0, 1, 2].map((k) => t.a[k] + (t.b[k] - t.a[k]) * u + (t.c[k] - t.a[k]) * v + t.n[k] * j + (rnd() - 0.5) * 0.004);
    const c = t.col(p);
    const shade = 0.78 + 0.22 * Math.max(0, dot(t.n, norm([0.3, 1, 0.4])));
    aPos.set(p, i * 3);
    aCol.set(c.map((ch) => clamp(ch * shade + (rnd() - 0.5) * 0.06, 0, 1)), i * 3);
    // The frame it came from: a camera that sees it (in front, inside the picture, facing the camera).
    let cam = null;
    for (let tries = 0; tries < 8 && !cam; tries++) {
      const k = cams[Math.floor(rnd() * NCAM)];
      const d = sub(p, k.eye), z = dot(d, k.fwd);
      if (z <= 0.1) continue;
      const sx2 = dot(d, k.right) / z, sy2 = dot(d, k.up) / z;
      if (Math.abs(sx2) < k.th * ASPECT && Math.abs(sy2) < k.th && dot(t.n, d) < 0.05) cam = k;
    }
    if (!cam) cam = cams[Math.floor(rnd() * NCAM)];
    const d = sub(p, cam.eye), z = Math.max(dot(d, cam.fwd), 0.1), s = PLANE / z;
    aFrame.set([cam.eye[0] + d[0] * s, cam.eye[1] + d[1] * s, cam.eye[2] + d[2] * s], i * 3);
    aRnd[i * 2] = rnd();
    aRnd[i * 2 + 1] = rnd() * 0.6 + 0.4 * (1 - clamp(p[1] / 1.0, 0, 1)); // the floor lands first, the top last
  }

  // ---------- frustum and camera path lines ----------
  const lines = [];
  const addLine = (a, b) => lines.push(...a, ...b);
  for (const k of cams) {
    const h = k.th * PLANE, w = h * ASPECT, c = k.fwd.map((f, i) => k.eye[i] + f * PLANE);
    const corner = (sx2, sy2) => c.map((ci, i) => ci + k.right[i] * w * sx2 + k.up[i] * h * sy2);
    const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (let i = 0; i < 4; i++) { addLine(k.eye, q[i]); addLine(q[i], q[(i + 1) % 4]); }
  }
  for (let i = 0; i < NCAM - 1; i++) addLine(cams[i].eye, cams[i + 1].eye);
  // A dark backing for each frame, so the frames read as pictures.
  const fills = [];
  for (const k of cams) {
    const h = k.th * PLANE * 1.02, w = h * ASPECT, c = k.fwd.map((f, i) => k.eye[i] + f * PLANE * 1.01);
    const corner = (sx2, sy2) => c.map((ci, i) => ci + k.right[i] * w * sx2 + k.up[i] * h * sy2);
    fills.push(...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, 1), ...corner(-1, 1));
  }

  // ---------- mesh (non-indexed, with barycentrics for the wireframe) ----------
  const meshTris = tris.filter((t) => t.area > 1e-7);
  const mPos = new Float32Array(meshTris.length * 9), mNrm = new Float32Array(meshTris.length * 9), mCol = new Float32Array(meshTris.length * 9), mBar = new Float32Array(meshTris.length * 9);
  meshTris.forEach((t, i) => {
    const cen = [0, 1, 2].map((k) => (t.a[k] + t.b[k] + t.c[k]) / 3), col = t.col(cen);
    [t.a, t.b, t.c].forEach((v, j) => {
      mPos.set(v, i * 9 + j * 3); mNrm.set(t.n, i * 9 + j * 3); mCol.set(col, i * 9 + j * 3);
      mBar.set([j === 0 ? 1 : 0, j === 1 ? 1 : 0, j === 2 ? 1 : 0], i * 9 + j * 3);
    });
  });

  // ---------- GL programs ----------
  function program(vs, fs) {
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  function vao(attrs) {
    const a = gl.createVertexArray(); gl.bindVertexArray(a);
    attrs.forEach(([data, size], i) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0); });
    gl.bindVertexArray(null); return a;
  }
  const head = "#version 300 es\nprecision highp float;\n";
  const shift = "uniform vec2 uShift;\nvec4 shifted(vec4 p){ p.xy += uShift * p.w; return p; }\n";

  const pointProg = program(head + shift + `
    layout(location=0) in vec3 aPos; layout(location=1) in vec3 aFrame; layout(location=2) in vec3 aCol; layout(location=3) in vec2 aRnd;
    uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uDepth;
    uniform float uAssemble, uSparse, uViridis, uMesh, uScale, uSize;
    out vec3 vCol; out float vAlpha;
    vec3 viridis(float t){
      t = clamp(t, 0.0, 1.0);
      vec3 c0 = vec3(0.267,0.004,0.329), c1 = vec3(0.231,0.322,0.545), c2 = vec3(0.129,0.565,0.549), c3 = vec3(0.365,0.784,0.388), c4 = vec3(0.992,0.906,0.145);
      if (t < 0.25) return mix(c0, c1, t * 4.0);
      if (t < 0.5) return mix(c1, c2, (t - 0.25) * 4.0);
      if (t < 0.75) return mix(c2, c3, (t - 0.5) * 4.0);
      return mix(c3, c4, (t - 0.75) * 4.0);
    }
    void main(){
      float t = clamp(uAssemble * 1.6 - aRnd.y * 0.6, 0.0, 1.0);
      t = t * t * (3.0 - 2.0 * t);
      vec3 p = mix(aFrame, aPos, t) + vec3(0.0, sin(3.14159 * t) * 0.18, 0.0);
      float keep = mix(1.0, 0.06, uSparse);
      float vis = mix(1.0, 1.0 - smoothstep(keep - 0.015, keep, aRnd.x), t);
      float dn = (distance(p, uEye) - uDepth.x) / (uDepth.y - uDepth.x);
      vCol = mix(aCol, viridis(1.0 - dn), uViridis * t);
      vAlpha = vis * (1.0 - 0.8 * uMesh);
      gl_Position = shifted(uVP * vec4(p, 1.0));
      float size = uSize * mix(0.6, 1.0, t) * mix(1.0, 2.4, uSparse * t);
      gl_PointSize = vAlpha < 0.01 ? 0.0 : max(1.0, size * uScale / gl_Position.w);
    }`, head + `
    in vec3 vCol; in float vAlpha; out vec4 o;
    void main(){
      vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c);
      if (r > 1.0 || vAlpha < 0.01) discard;
      o = vec4(vCol * (1.0 - 0.25 * r), vAlpha);
    }`);

  const lineProg = program(head + shift + `
    layout(location=0) in vec3 aPos; uniform mat4 uVP;
    void main(){ gl_Position = shifted(uVP * vec4(aPos, 1.0)); }`, head + `
    uniform float uAlpha; out vec4 o;
    uniform vec3 uColor;
    void main(){ o = vec4(uColor, uAlpha); }`);

  const meshProg = program(head + shift + `
    layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aBar;
    uniform mat4 uVP; out vec3 vN; out vec3 vCol; out vec3 vBar;
    void main(){ vN = aNrm; vCol = aCol; vBar = aBar; gl_Position = shifted(uVP * vec4(aPos, 1.0)); }`, head + `
    in vec3 vN; in vec3 vCol; in vec3 vBar; uniform float uAlpha; out vec4 o;
    void main(){
      float l = 0.38 + 0.62 * abs(dot(normalize(vN), normalize(vec3(0.35, 1.0, 0.45))));
      vec3 d = fwidth(vBar); vec3 e = smoothstep(vec3(0.0), d * 1.0, vBar);
      float wire = 1.0 - min(min(e.x, e.y), e.z);
      vec3 c = mix(vCol * l, vec3(0.663, 0.608, 1.0), wire * 0.5);
      o = vec4(c, uAlpha);
    }`);

  const pointVao = vao([[aPos, 3], [aFrame, 3], [aCol, 3], [aRnd, 2]]);
  const lineVao = vao([[new Float32Array(lines), 3]]);
  const fillVao = vao([[new Float32Array(fills), 3]]);
  const meshVao = vao([[mPos, 3], [mNrm, 3], [mCol, 3], [mBar, 3]]);
  const lineCount = lines.length / 3, fillCount = fills.length / 3, meshCount = meshTris.length * 3;

  // ---------- matrices ----------
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function lookAt(eye, at) {
    const z = norm(sub(eye, at)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  }
  function mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o;
  }

  // ---------- stages, driven by scroll ----------
  // assemble: 0 = on the frames, 1 = in 3D. sparse: only the matched points. frust: cameras. viridis: depth colours.
  const S = (assemble, sparse, frust, viridis, mesh, dist, elev, yaw, dim) => ({ assemble, sparse, frust, viridis, mesh, dist, elev, yaw, dim });
  const stages = [
    S(1, 0, 0, 0, 0, 3.0, 0.36, 0.0, 0),     // hero
    S(0, 0, 1, 0, 0, 5.4, 0.62, 0.35, 0),    // 1 frames
    S(1, 1, 1, 0, 0, 4.6, 0.55, 0.85, 0),    // 2 camera poses
    S(1, 0, 0.2, 1, 0, 3.0, 0.34, 1.45, 0),  // 3 dense depth
    S(1, 0, 0, 0, 0, 2.7, 0.30, 2.05, 0),    // 4 fusion
    S(1, 0, 0, 0, 1, 2.8, 0.48, 2.65, 0),    // 5 mesh
    S(1, 0, 0, 0, 0.55, 3.3, 0.42, 3.2, 1),  // the rest of the page
  ];
  const keys = Object.keys(stages[0]);
  const anchors = [...document.querySelectorAll("[data-stage]")];
  function scrollStage() {
    const mid = window.innerHeight / 2;
    const ys = anchors.map((el) => { const r = el.getBoundingClientRect(); return r.top + Math.min(r.height, window.innerHeight) / 2; });
    if (!ys.length || mid <= ys[0]) return 0;
    for (let i = 0; i < ys.length - 1; i++) if (mid < ys[i + 1]) return i + (mid - ys[i]) / (ys[i + 1] - ys[i]);
    return ys.length - 1;
  }
  function stateAt(s) {
    const i = clamp(Math.floor(s), 0, stages.length - 1), j = Math.min(i + 1, stages.length - 1);
    // Hold each stage for the middle part of its panel, move in between.
    const f = smooth(clamp((s - i - 0.3) / 0.4, 0, 1));
    const o = {}; for (const k of keys) o[k] = lerp(stages[i][k], stages[j][k], f); return o;
  }

  // ---------- loop ----------
  let cur = stateAt(scrollStage()), w = 0, h = 0, dpr = 1;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  window.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { pointer.x = e.clientX / window.innerWidth - 0.5; pointer.y = e.clientY / window.innerHeight - 0.5; } }, { passive: true });

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  resize();
  window.addEventListener("resize", resize);

  const t0 = performance.now();
  let introDone = reduce.matches, yawAuto = 0, last = t0;
  root.classList.add("gl-ready");

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const target = stateAt(scrollStage());
    const k = reduce.matches ? 1 : 1 - Math.exp(-dt * 5);
    for (const key of keys) cur[key] = lerp(cur[key], target[key], k);
    if (!reduce.matches) yawAuto += dt * 0.07;
    pointer.sx = lerp(pointer.sx, pointer.x, 1 - Math.exp(-dt * 3)); pointer.sy = lerp(pointer.sy, pointer.y, 1 - Math.exp(-dt * 3));

    // Intro: on first load the points fly out of the frames into the room.
    let intro = 1;
    if (!introDone) { intro = clamp((now - t0 - 350) / 2600, 0, 1); if (intro >= 1) introDone = true; }
    const introE = smooth(intro);
    const assemble = Math.min(cur.assemble, introE);
    const frust = Math.max(cur.frust, (1 - introE) * 0.9);

    const wide = w >= 900;
    const yaw = cur.yaw + yawAuto + pointer.sx * 0.35;
    const elev = clamp(cur.elev - pointer.sy * 0.2, 0.08, 1.2);
    const aspect = w / h;
    const dist = cur.dist * (wide ? 1 : clamp(Math.pow(1.05 / aspect, 0.55), 1.1, 1.6));
    const eye = [target3[0] + Math.sin(yaw) * Math.cos(elev) * dist, target3[1] + Math.sin(elev) * dist, target3[2] + Math.cos(yaw) * Math.cos(elev) * dist];
    const proj = perspective(0.75, w / h, 0.05, 40);
    const vp = mul(proj, lookAt(eye, target3));
    const shiftV = wide ? [0.34 * (1 - cur.dim * 0.6), 0] : [0, 0.3];

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    if (cur.mesh > 0.01) {
      gl.useProgram(meshProg.p);
      gl.uniformMatrix4fv(meshProg.u.uVP, false, vp); gl.uniform2fv(meshProg.u.uShift, shiftV); gl.uniform1f(meshProg.u.uAlpha, cur.mesh);
      gl.depthMask(cur.mesh > 0.5);
      gl.bindVertexArray(meshVao); gl.drawArrays(gl.TRIANGLES, 0, meshCount);
    }

    if (frust > 0.01) {
      gl.useProgram(lineProg.p);
      gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); gl.uniform2fv(lineProg.u.uShift, shiftV);
      gl.uniform1f(lineProg.u.uAlpha, frust * (1 - assemble) * 0.6); gl.uniform3f(lineProg.u.uColor, 0.07, 0.07, 0.1);
      gl.depthMask(false);
      gl.bindVertexArray(fillVao); gl.drawArrays(gl.TRIANGLES, 0, fillCount);
    }

    gl.useProgram(pointProg.p);
    const u = pointProg.u;
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform2fv(u.uShift, shiftV);
    gl.uniform3fv(u.uEye, eye); gl.uniform2f(u.uDepth, dist - 1.1, dist + 0.9);
    gl.uniform1f(u.uAssemble, assemble); gl.uniform1f(u.uSparse, cur.sparse); gl.uniform1f(u.uViridis, cur.viridis); gl.uniform1f(u.uMesh, cur.mesh);
    gl.uniform1f(u.uScale, (canvas.height * proj[5]) / 2); gl.uniform1f(u.uSize, small ? 0.0125 : 0.0095);
    gl.depthMask(cur.mesh < 0.05);
    gl.bindVertexArray(pointVao); gl.drawArrays(gl.POINTS, 0, N);

    if (frust > 0.01) {
      gl.useProgram(lineProg.p);
      gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); gl.uniform2fv(lineProg.u.uShift, shiftV); gl.uniform1f(lineProg.u.uAlpha, frust * 0.55); gl.uniform3f(lineProg.u.uColor, 0.663, 0.608, 1.0);
      gl.depthMask(false);
      gl.bindVertexArray(lineVao); gl.drawArrays(gl.LINES, 0, lineCount);
    }
    gl.depthMask(true);
    canvas.style.opacity = String(1 - cur.dim * 0.62);
    requestAnimationFrame(frame);
  }
  const target3 = target;
  requestAnimationFrame(frame);
}
