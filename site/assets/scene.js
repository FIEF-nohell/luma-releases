// Luma landing page scene, plain WebGL2, no libraries.
// A ribbon sculpture built from triangles and sampled into a point cloud. Two canvases use it:
// - the hero viewport (#scene): on first load every point flies out of the video frame it was "filmed" in, past the
//   capture cameras. The visitor can orbit and zoom, switch the look (colour, depth, splat, mesh), show the capture
//   cameras, run a laser scan that reveals the colour, and measure between two points; points part around the
//   pointer like dust, far points are softer and dimmer.
// - the pinned run in "How it works" (#story): the scroll scrubs the stages of a run in both directions (frames,
//   camera poses and a sparse cloud, dense depth, the fused cloud, the mesh, the splat).
// Each loop sleeps while its canvas is off screen or the tab is hidden. With reduced motion the hero shows its final
// state without motion and the run stays a plain list.

const root = document.documentElement;
// Motion follows html.fx: the head script sets it from the visitor's choice (the Motion button, kept in
// localStorage), "?motion" or "?nomotion", else from the system's reduced motion setting. The Motion button changes
// it at run time and sends "luma-motion".
const reduce = { get matches() { return !root.classList.contains("fx"); } };
const context = (c) => c && c.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: "high-performance" });

const heroCanvas = document.getElementById("scene");
const heroGl = context(heroCanvas);
if (!heroGl) root.classList.add("no-gl");
else start(heroCanvas, heroGl, "hero");

const storyCanvas = document.getElementById("story");
let storyStarted = false;
function startStory() {
  if (storyStarted || !storyCanvas || reduce.matches) return;
  const storyGl = context(storyCanvas);
  if (storyGl) { storyStarted = true; start(storyCanvas, storyGl, "story"); }
}
startStory();
window.addEventListener("luma-motion", startStory);

function start(canvas, gl, mode) {
  // ---------- helpers ----------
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
  const sstep = (a, b, x) => smooth(clamp((x - a) / (b - a), 0, 1));
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const LIGHT = norm([0.35, 1, 0.45]);
  const HALF = norm([0.35 + 0.2, 1 + 0.5, 0.45 + 1]);

  // ---------- triangle builders ----------
  // A builder collects triangles, each with a colour function of (point, normal) and a sampling weight.
  function builder() {
    const tris = [];
    const tri = (a, b, c, col, w) => tris.push({ a, b, c, col, w });
    const quad = (a, b, c, d, col, w) => { tri(a, b, c, col, w); tri(a, c, d, col, w); };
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
    // Icosphere scaled per axis; noise pushes the surface in and out (foliage, stone).
    function ellipsoid(c, r, noise, col, w = 1, subdiv = 2) {
      const t = (1 + Math.sqrt(5)) / 2;
      const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
      let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
      for (let s = 0; s < subdiv; s++) {
        const nf = [], cache = new Map();
        const mid = (i, j) => { const k = i < j ? i + "_" + j : j + "_" + i; if (!cache.has(k)) { cache.set(k, v.length); v.push(norm([(v[i][0] + v[j][0]) / 2, (v[i][1] + v[j][1]) / 2, (v[i][2] + v[j][2]) / 2])); } return cache.get(k); };
        for (const [a, b, cc] of f) { const ab = mid(a, b), bc = mid(b, cc), ca = mid(cc, a); nf.push([a, ab, ca], [b, bc, ab], [cc, ca, bc], [ab, bc, ca]); }
        f = nf;
      }
      const ph = rnd() * 10;
      const pts = v.map(([x, y, z]) => { const k = 1 + noise * Math.sin(x * 5 + ph) * Math.sin(y * 4 + ph * 0.7) * Math.sin(z * 6 - ph); return [c[0] + x * r[0] * k, c[1] + y * r[1] * k, c[2] + z * r[2] * k]; });
      for (const [a, b, cc] of f) tri(pts[a], pts[b], pts[cc], col, w);
    }
    // A surface from a grid of points: rows[i][j], quads between neighbours.
    function grid(rows, col, w = 1, wrap = false) {
      for (let i = 0; i < rows.length - 1; i++) {
        const n = rows[i].length;
        for (let j = 0; j < (wrap ? n : n - 1); j++) {
          const j1 = (j + 1) % n;
          quad(rows[i][j], rows[i + 1][j], rows[i + 1][j1], rows[i][j1], col, w);
        }
      }
    }
    // A wheel or disc around the z axis: tread band plus two faces.
    function wheel(cx, cy, cz, r, width, segs, tread, face, w = 1) {
      const z0 = cz - width / 2, z1 = cz + width / 2, rim = [];
      for (let i = 0; i <= segs; i++) { const a = (i / segs) * Math.PI * 2; rim.push([Math.cos(a), Math.sin(a)]); }
      for (let i = 0; i < segs; i++) {
        const [c0, s0] = rim[i], [c1, s1] = rim[i + 1];
        quad([cx + c0 * r, cy + s0 * r, z0], [cx + c1 * r, cy + s1 * r, z0], [cx + c1 * r, cy + s1 * r, z1], [cx + c0 * r, cy + s0 * r, z1], tread, w);
        for (const z of [z0, z1]) for (const [ra, rb] of [[0, 0.5], [0.5, 1]]) {
          quad([cx + c0 * r * ra, cy + s0 * r * ra, z], [cx + c0 * r * rb, cy + s0 * r * rb, z], [cx + c1 * r * rb, cy + s1 * r * rb, z], [cx + c1 * r * ra, cy + s1 * r * ra, z], face, w);
        }
      }
    }
    return { tris, tri, quad, box, lathe, ellipsoid, grid, wheel };
  }

  // ---------- the subject: a ribbon sculpture ----------
  // A Moebius ribbon swept along a trefoil knot: the band turns three half turns on its way round, so it has one
  // side and one edge. It breathes in width, has a little thickness, and is coloured like Luma's own viewer: neutral
  // greys from near white to graphite that shift with the surface direction, with soft highlights. It stands on a low
  // round plinth on a round, ring patterned floor that fades out at the edge.
  function buildSculpture() {
    const B = builder();
    const stops = [[0.9, 0.9, 0.9], [0.5, 0.5, 0.51], [0.74, 0.74, 0.74]];
    const palette = (t) => { t = ((t % 1) + 1) % 1; const f = t * stops.length, i = Math.floor(f), k = smooth(f - i); return mix3(stops[i], stops[(i + 1) % stops.length], k); };
    const finish = (u, edge) => (p, n) => {
      const iri = 0.09 * dot(n, norm([0.6, 0.3, 0.75]));
      let c = palette(u / (Math.PI * 2) + iri);
      if (edge) c = mix3(c, [1, 1, 1], 0.35);
      const spec = Math.pow(Math.abs(dot(n, HALF)), 24) * 0.55, rim = Math.pow(1 - Math.abs(n[1]), 3) * 0.08;
      return [c[0] * 0.86 + spec + rim, c[1] * 0.86 + spec + rim, c[2] * 0.86 + spec + rim];
    };
    const cy = 0.74, sc = 0.128;
    const curve = (u) => [sc * (Math.sin(u) + 2 * Math.sin(2 * u)), cy + sc * 1.05 * (Math.cos(u) - 2 * Math.cos(2 * u)), sc * 1.2 * -Math.sin(3 * u)];
    const centre = [0, cy, 0];
    const NU = small ? 420 : 640, NV = 8, TH = 0.009;
    const frames = [];
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * Math.PI * 2, p = curve(u), T = norm(sub(curve(u + 0.002), curve(u - 0.002)));
      const r = sub(p, centre), N = norm(sub(r, T.map((x) => x * dot(r, T)))), Bv = cross(T, N);
      const tw = 1.5 * u, d = [0, 1, 2].map((k) => Math.cos(tw) * N[k] + Math.sin(tw) * Bv[k]);
      const nr = cross(T, d), wdt = 0.085 + 0.035 * Math.sin(3 * u + 0.6);
      frames.push({ u, p, d, nr, wdt });
    }
    const at = (f, s, side) => [0, 1, 2].map((k) => f.p[k] + f.d[k] * f.wdt * s + f.nr[k] * TH * side);
    for (let i = 0; i < NU; i++) {
      const f0 = frames[i], f1 = frames[i + 1];
      for (let j = 0; j < NV; j++) {
        const s0 = -1 + (2 * j) / NV, s1 = -1 + (2 * (j + 1)) / NV;
        for (const side of [1, -1]) B.quad(at(f0, s0, side), at(f1, s0, side), at(f1, s1, side), at(f0, s1, side), finish(f0.u, false), 4.2);
      }
      for (const s of [-1, 1]) B.quad(at(f0, s, 1), at(f1, s, 1), at(f1, s, -1), at(f0, s, -1), finish(f0.u, true), 4.2);
    }
    // Plinth: a low turned stone drum with a thin light inlay.
    const stone = (p) => { const r = Math.hypot(p[0], p[2]); if (p[1] > 0.205 && p[1] < 0.215 && r > 0.25) return [0.91, 0.91, 0.91]; const g = 0.5 + 0.5 * Math.sin(p[1] * 140); return [0.14 + g * 0.025, 0.14 + g * 0.025, 0.14 + g * 0.025]; };
    B.lathe(0, 0, [[0, 0.24], [0.27, 0.24], [0.29, 0.22], [0.29, 0.2], [0.25, 0.185], [0.22, 0.07], [0.3, 0.05], [0.32, 0.0]], 64, stone, 1.1);
    // Round floor: rings that thin out and darken towards the edge.
    const floor = (p) => { const r = Math.hypot(p[0], p[2]), ring = Math.abs(((r * 6.5) % 1) - 0.5) < 0.06 ? 1 : 0, fade = 1 - sstep(0.4, 1.6, r); const v = (0.13 + ring * 0.18) * fade + 0.05; return [v, v, v]; };
    const firstFloor = B.tris.length;
    for (let i = 0; i < 10; i++) {
      const r0 = 0.32 + i * 0.13, r1 = r0 + 0.13;
      B.lathe(0, 0, [[r0, 0.002], [r1, 0.002]], 72, floor, 0.42 * Math.pow(1 - i / 10, 1.6));
    }
    for (let i = firstFloor; i < B.tris.length; i++) B.tris[i].noMesh = true; // the floor stays points in the mesh look
    return { tris: B.tris, target: [0, 0.6, 0], height: 1.2, scale: 1.0, unit: 1.6, yaw: 0.35 };
  }

  // ---------- turn a subject into GPU buffers ----------
  const small = Math.min(window.innerWidth, window.innerHeight) < 700 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  const N = small ? 36000 : 82000;
  const NCAM = 11, FOV = 0.9, ASPECT = 16 / 9, PLANE = 0.42;

  function makeCloud(def) {
    seed = 11;
    const tris = def.tris, areas = []; let total = 0;
    for (const t of tris) {
      t.n = norm(cross(sub(t.b, t.a), sub(t.c, t.a)));
      t.area = len(cross(sub(t.b, t.a), sub(t.c, t.a))) / 2;
      total += t.area * t.w; areas.push(total);
    }
    const target = def.target, rad = 2.25 * def.scale, cams = [];
    for (let i = 0; i < NCAM; i++) {
      const a = -2.35 + (i / (NCAM - 1)) * 4.0;
      const eye = [Math.sin(a) * rad, target[1] + 0.7 * def.scale + 0.22 * Math.sin(i * 1.3), Math.cos(a) * rad];
      const fwd = norm(sub(target, eye)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
      cams.push({ eye, fwd, right, up, th: Math.tan(FOV / 2) });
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
      const c = t.col(p, t.n);
      const shade = 0.74 + 0.26 * Math.abs(dot(t.n, LIGHT));
      aPos.set(p, i * 3);
      aCol.set(c.map((ch) => clamp(ch * shade + (rnd() - 0.5) * 0.05, 0, 1)), i * 3);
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
      aRnd[i * 2 + 1] = rnd() * 0.6 + 0.4 * (1 - clamp(p[1] / def.height, 0, 1));
    }
    const lines = [], fills = [];
    const addLine = (a, b) => lines.push(...a, ...b);
    for (const k of cams) {
      const h = k.th * PLANE, w = h * ASPECT, c = k.fwd.map((f, i) => k.eye[i] + f * PLANE);
      const corner = (sx2, sy2, g = 1) => c.map((ci, i) => ci + k.right[i] * w * sx2 * g + k.up[i] * h * sy2 * g);
      const q = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      for (let i = 0; i < 4; i++) { addLine(k.eye, q[i]); addLine(q[i], q[(i + 1) % 4]); }
      const f = [corner(-1, -1, 1.02), corner(1, -1, 1.02), corner(1, 1, 1.02), corner(-1, 1, 1.02)].map((pp) => pp.map((ci, i) => ci + k.fwd[i] * 0.004));
      fills.push(...f[0], ...f[1], ...f[2], ...f[0], ...f[2], ...f[3]);
    }
    for (let i = 0; i < NCAM - 1; i++) addLine(cams[i].eye, cams[i + 1].eye);
    const mt = tris.filter((t) => t.area > 1e-7 && !t.noMesh);
    const mPos = new Float32Array(mt.length * 9), mNrm = new Float32Array(mt.length * 9), mCol = new Float32Array(mt.length * 9), mBar = new Float32Array(mt.length * 9);
    mt.forEach((t, i) => {
      const cen = [0, 1, 2].map((k) => (t.a[k] + t.b[k] + t.c[k]) / 3), col = t.col(cen, t.n);
      [t.a, t.b, t.c].forEach((v, j) => {
        mPos.set(v, i * 9 + j * 3); mNrm.set(t.n, i * 9 + j * 3); mCol.set(col, i * 9 + j * 3);
        mBar.set([j === 0 ? 1 : 0, j === 1 ? 1 : 0, j === 2 ? 1 : 0], i * 9 + j * 3);
      });
    });
    return {
      def, aPos,
      pointVao: vao([[aPos, 3], [aFrame, 3], [aCol, 3], [aRnd, 2]]),
      lineVao: vao([[new Float32Array(lines), 3]]), lineCount: lines.length / 3,
      fillVao: vao([[new Float32Array(fills), 3]]), fillCount: fills.length / 3,
      meshVao: vao([[mPos, 3], [mNrm, 3], [mCol, 3], [mBar, 3]]), meshCount: mt.length * 3,
    };
  }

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
    uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uDepth; uniform vec3 uHover; uniform float uAspect;
    uniform float uAssemble, uSparse, uViridis, uMesh, uSplat, uScale, uSize, uSweep;
    out vec3 vCol; out float vAlpha; out float vSplat;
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
      // Scan sweep: points above the laser are not scanned yet and show as faint grey dust; the band at the laser
      // glows; below it the colour is revealed.
      float scanned = step(aPos.y, uSweep);
      float band = exp(-abs(aPos.y - uSweep) * 38.0) * step(uSweep, 50.0);
      float dn = clamp((distance(p, uEye) - uDepth.x) / (uDepth.y - uDepth.x), 0.0, 1.0);
      vCol = mix(aCol, viridis(1.0 - dn), uViridis * t);
      vCol = mix(vec3(dot(vCol, vec3(0.3, 0.59, 0.11)) * 0.7), vCol, scanned);
      vCol = mix(vCol, vec3(0.91), band * 0.9);
      // Depth of field: far points are dimmer and smaller.
      vCol *= mix(1.06, 0.6, dn);
      vAlpha = vis * mix(0.6, 1.0, scanned) * (1.0 - 0.8 * uMesh);
      gl_Position = shifted(uVP * vec4(p, 1.0));
      // Pointer: points near the cursor light up a little and part around it like dust, then settle.
      vec2 nd = gl_Position.xy / gl_Position.w;
      vec2 off = (nd - uHover.xy) * vec2(uAspect, 1.0);
      float r2 = dot(off, off);
      float glow = uHover.z * (1.0 - smoothstep(0.0, 0.16, sqrt(r2)));
      vec2 away = r2 > 1e-6 ? off / sqrt(r2) : vec2(0.0);
      gl_Position.xy += away / vec2(uAspect, 1.0) * uHover.z * 0.045 * exp(-r2 * 60.0) * (0.6 + 0.8 * aRnd.x) * gl_Position.w;
      vCol = mix(vCol, vec3(0.91), glow * 0.3);
      vSplat = uSplat;
      float size = uSize * mix(0.6, 1.0, t) * mix(1.0, 2.4, uSparse * t) * (1.0 + glow * 0.4 + band * 0.6) * mix(1.0, 2.7, uSplat) * mix(1.15, 0.75, dn);
      gl_PointSize = vAlpha < 0.01 ? 0.0 : max(1.0, size * uScale / gl_Position.w);
    }`, head + `
    in vec3 vCol; in float vAlpha; in float vSplat; out vec4 o;
    void main(){
      vec2 c = gl_PointCoord * 2.0 - 1.0; float r = dot(c, c);
      if (r > 1.0 || vAlpha < 0.01) discard;
      float a = mix(vAlpha, vAlpha * exp(-r * 3.0) * 0.85, vSplat);
      o = vec4(vCol * mix(1.0 - 0.25 * r, 1.08, vSplat), a);
    }`);

  const lineProg = program(head + shift + `
    layout(location=0) in vec3 aPos; uniform mat4 uVP;
    void main(){ gl_Position = shifted(uVP * vec4(aPos, 1.0)); }`, head + `
    uniform float uAlpha; uniform vec3 uColor; out vec4 o;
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
      vec3 c = mix(vCol * l, vec3(0.91), wire * 0.5);
      o = vec4(c, uAlpha);
    }`);

  // Dynamic lines: the sweep square and the measuring tape.
  const dynBuf = gl.createBuffer(), dynVao = gl.createVertexArray();
  gl.bindVertexArray(dynVao); gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf); gl.bufferData(gl.ARRAY_BUFFER, 256 * 3 * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
  function drawDyn(verts, color, alpha, vp, shiftV) {
    gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(verts));
    gl.useProgram(lineProg.p);
    gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); gl.uniform2fv(lineProg.u.uShift, shiftV);
    gl.uniform1f(lineProg.u.uAlpha, alpha); gl.uniform3fv(lineProg.u.uColor, color);
    gl.bindVertexArray(dynVao); gl.drawArrays(gl.LINES, 0, verts.length / 3);
  }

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

  // ---------- subjects, built on demand ----------
  const cloud = makeCloud(buildSculpture());

  // ---------- stages, driven by scroll ----------
  const S = (assemble, sparse, frust, viridis, mesh, splat, dist, elev, yaw, dim) => ({ assemble, sparse, frust, viridis, mesh, splat, dist, elev, yaw, dim });
  const look = { mode: "color", cams: false };
  const heroStage = () => S(1, 0, look.cams ? 1 : 0, look.mode === "depth" ? 1 : 0, look.mode === "mesh" ? 1 : 0, look.mode === "splat" ? 1 : 0, look.cams ? 3.7 : 2.6, look.cams ? 0.5 : 0.36, 0.0, 0);
  const stages = [
    null,                                      // hero, from the look buttons
    S(0, 0, 1, 0, 0, 0, 5.4, 0.62, 0.35, 0),   // 1 frames
    S(1, 1, 1, 0, 0, 0, 4.6, 0.55, 0.85, 0),   // 2 camera poses
    S(1, 0, 0.2, 1, 0, 0, 3.0, 0.34, 1.45, 0), // 3 dense depth
    S(1, 0, 0, 0, 0, 0, 2.7, 0.30, 2.05, 0),   // 4 fusion
    S(1, 0, 0, 0, 1, 0, 2.8, 0.48, 2.65, 0),   // 5 mesh
    S(1, 0, 0, 0, 0, 1, 2.9, 0.40, 3.3, 0),    // 6 splat
  ];
  const keys = Object.keys(heroStage());
  // The hero always shows the hero stage; the story maps the scroll through its pinned block onto stages 1 to 6.
  const storyBlock = mode === "story" ? canvas.closest(".story") : null;
  const captions = storyBlock ? [...storyBlock.querySelectorAll(".story-steps li")] : [];
  let shownCaption = -1;
  function scrollStage() {
    if (!storyBlock) return 0;
    const r = storyBlock.getBoundingClientRect(), span = Math.max(1, r.height - window.innerHeight);
    return 1 + clamp(-r.top / span, 0, 1) * 5;
  }
  function stateAt(s) {
    const i = clamp(Math.floor(s), 0, stages.length - 1), j = Math.min(i + 1, stages.length - 1);
    const a = stages[i] || heroStage(), b = stages[j] || heroStage();
    const f = smooth(clamp((s - i - 0.3) / 0.4, 0, 1));
    const o = {}; for (const k of keys) o[k] = lerp(a[k], b[k], f); return o;
  }

  // ---------- interaction in the hero ----------
  const hero = mode === "hero" ? canvas.closest(".viewport") : null;
  const box = () => canvas.getBoundingClientRect();
  const user = { yaw: 0, pitch: 0, zoom: 1, vyaw: 0, idleUntil: 0 };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0, ndc: [0, 0], sn: [0, 0], k: 0, over: false };
  const pointers = new Map();
  let drag = null, pinch = null, heroWeight = 1;
  const interactive = (el) => el.closest("a, button, code, .cmd, .viewer, input");
  const label = hero ? document.getElementById("measure-label") : null;
  const measure = { on: false, pts: [] };
  let lastVP = null, lastShift = [0, 0];

  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") {
      const b = box(), fx = (e.clientX - b.left) / Math.max(1, b.width), fy = (e.clientY - b.top) / Math.max(1, b.height);
      pointer.over = fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 && !interactive(e.target);
      pointer.x = pointer.over ? fx - 0.5 : 0; pointer.y = pointer.over ? fy - 0.5 : 0;
      pointer.ndc = [fx * 2 - 1, 1 - fy * 2];
    }
  }, { passive: true });
  document.addEventListener("pointerleave", () => { pointer.over = false; });

  if (hero) {
  hero.addEventListener("pointerdown", (e) => {
    if (interactive(e.target) || heroWeight < 0.5) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: false, mouse: e.pointerType === "mouse" };
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: user.zoom }; drag = null; }
    if (e.pointerType === "mouse") hero.setPointerCapture(e.pointerId);
  });
  hero.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      user.zoom = clamp(pinch.zoom * pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), 0.5, 1.9);
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) drag.moved = true;
    user.yaw -= dx * 0.008; user.vyaw = -dx * 0.008 / Math.max(1, performance.now() - drag.t) * 16;
    if (drag.mouse) user.pitch = clamp(user.pitch + dy * 0.005, -0.3, 0.75);
    drag.x = e.clientX; drag.y = e.clientY; drag.t = performance.now();
    user.idleUntil = performance.now() + 4000;
    hero.classList.add("orbiting");
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (drag && !drag.moved && e.type === "pointerup" && measure.on) pick(e.clientX, e.clientY);
    if (pointers.size < 2) pinch = null;
    drag = null; hero.classList.remove("orbiting");
  };
  hero.addEventListener("pointerup", end);
  hero.addEventListener("pointercancel", end);
  hero.addEventListener("dblclick", (e) => { if (!interactive(e.target)) { user.yaw = 0; user.pitch = 0; user.zoom = 1; user.vyaw = 0; } });
  // Ctrl + wheel (and a trackpad pinch, which arrives as one) zooms; a plain wheel keeps scrolling the page.
  hero.addEventListener("wheel", (e) => {
    if (!e.ctrlKey || heroWeight < 0.5) return;
    e.preventDefault();
    user.zoom = clamp(user.zoom * Math.exp(e.deltaY * 0.004), 0.5, 1.9);
  }, { passive: false });

  }

  // Measure: the front-most point within reach of the tap, on screen.
  function pick(cx, cy) {
    if (!lastVP) return;
    const b = box(), W = b.width, H = b.height, m = lastVP, P = cloud.aPos, R2 = 18 * 18;
    cx -= b.left; cy -= b.top;
    let best = -1, bestW = Infinity;
    for (let i = 0; i < N; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w <= 0.05) continue;
      const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + lastShift[0] + 1) * 0.5 * W;
      const sy = (1 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w + lastShift[1])) * 0.5 * H;
      const d2 = (sx - cx) * (sx - cx) + (sy - cy) * (sy - cy);
      if (d2 < R2 && w < bestW) { bestW = w; best = i; }
    }
    if (best < 0) return;
    const p = [P[best * 3], P[best * 3 + 1], P[best * 3 + 2]];
    measure.pts = measure.pts.length >= 2 ? [p] : [...measure.pts, p];
    updateMeasureHint();
  }

  // ---------- the viewer bar ----------
  const bar = hero ? hero.querySelector(".viewer") : null;
  const hint = hero ? document.getElementById("viewer-hint") : null;
  function press(group, btn) { group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn))); }
  // The laser sweep of the old page is off: the first load assembles the cloud from the video frames instead.
  let sweep = null;
  if (bar) {
    bar.querySelectorAll("[data-look]").forEach((b) => b.addEventListener("click", () => { press(b.parentElement, b); look.mode = b.dataset.look; status(); }));
    const sb = bar.querySelector("[data-scan]");
    if (sb) sb.addEventListener("click", () => { sweep = { t0: performance.now(), ms: reduce.matches ? 1 : 2600 }; });
    const cb = bar.querySelector("[data-cams]");
    if (cb) cb.addEventListener("click", () => { look.cams = !look.cams; cb.setAttribute("aria-pressed", String(look.cams)); status(); });
    const mb = bar.querySelector("[data-measure]");
    mb.addEventListener("click", () => {
      measure.on = !measure.on; measure.pts = [];
      mb.setAttribute("aria-pressed", String(measure.on));
      hero.classList.toggle("measuring", measure.on);
      updateMeasureHint();
    });
  }
  // The status bar under the viewport, like the app's: what is shown and how many points.
  const statusEl = hero ? document.getElementById("viewer-status") : null;
  const names = { color: "Color", depth: "Depth", splat: "Splat", mesh: "Mesh" };
  function status() {
    if (!statusEl) return;
    const what = look.mode === "mesh" ? (cloud.meshCount / 3).toLocaleString("en-US") + " triangles" : look.mode === "splat" ? N.toLocaleString("en-US") + " splats" : N.toLocaleString("en-US") + " points";
    statusEl.textContent = names[look.mode] + ", " + what + (look.cams ? ", " + NCAM + " capture cameras" : "");
  }
  status();
  function updateMeasureHint() {
    if (!hint) return;
    hint.textContent = measure.pts.length === 1 ? "Tap a second point" : measure.pts.length === 2 ? "Tap again to start over" : "Tap two points on the sculpture";
  }

  // ---------- loop ----------
  let cur = stateAt(scrollStage()), w = 0, h = 0, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  resize();
  window.addEventListener("resize", resize);
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas);

  let t0 = performance.now();
  let introDone = reduce.matches, yawAuto = 0, last = t0;
  // Motion switched at run time: on replays the assembly from the frames, off shows the final state at once.
  window.addEventListener("luma-motion", () => {
    if (reduce.matches) { introDone = true; sweep = null; }
    else if (mode === "hero") { t0 = performance.now(); introDone = false; }
  });
  root.classList.add(mode === "hero" ? "gl-ready" : "story-ready");
  const ACCENT = [0.91, 0.91, 0.91]; // the Graphite accent #E8E8E8

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const s = scrollStage();
    const target = stateAt(s);
    const k = reduce.matches ? 1 : 1 - Math.exp(-dt * 5);
    for (const key of keys) cur[key] = lerp(cur[key], target[key], k);
    heroWeight = 1 - sstep(0.15, 0.7, s);
    if (captions.length) {
      const k = clamp(Math.round(s) - 1, 0, captions.length - 1);
      if (k !== shownCaption) { captions.forEach((c, i) => c.classList.toggle("on", i === k)); shownCaption = k; }
    }
    const def = cloud.def;

    if (!reduce.matches && now > user.idleUntil && !drag) yawAuto += dt * 0.06;
    if (!drag) { user.yaw += user.vyaw; user.vyaw *= reduce.matches ? 0 : Math.exp(-dt * 4); }
    pointer.sx = lerp(pointer.sx, pointer.x, 1 - Math.exp(-dt * 3)); pointer.sy = lerp(pointer.sy, pointer.y, 1 - Math.exp(-dt * 3));

    let intro = 1;
    if (!introDone) { intro = clamp((now - t0 - 350) / 2600, 0, 1); if (intro >= 1) introDone = true; }
    const introE = smooth(intro);
    const assemble = Math.min(cur.assemble, introE);
    const frust = Math.max(cur.frust, (1 - introE) * 0.9);
    let sweepY = 1e3;
    if (sweep) {
      const st = clamp((now - sweep.t0) / sweep.ms, 0, 1);
      sweepY = lerp(-0.04, def.height + 0.06, smooth(st));
      if (st >= 1) sweep = null;
    }

    const aspect = w / Math.max(1, h);
    const yaw = def.yaw + cur.yaw + yawAuto + (user.yaw + pointer.sx * 0.35) * heroWeight + pointer.sx * 0.35 * (1 - heroWeight);
    const elev = clamp(cur.elev + user.pitch * heroWeight - pointer.sy * 0.2, 0.05, 1.25);
    const zoom = lerp(1, user.zoom, heroWeight);
    const dist = cur.dist * def.scale * zoom * (aspect >= 1.1 ? 1 : clamp(Math.pow(1.1 / aspect, 0.55), 1.0, 1.6));
    const tg = def.target;
    const eye = [tg[0] + Math.sin(yaw) * Math.cos(elev) * dist, tg[1] + Math.sin(elev) * dist, tg[2] + Math.cos(yaw) * Math.cos(elev) * dist];
    const proj = perspective(0.75, aspect, 0.03, 40);
    const vp = mul(proj, lookAt(eye, tg));
    // The story keeps the scene right of its captions on wide screens.
    const shiftV = mode !== "story" ? [0, 0] : aspect > 1.2 ? [0.3, 0] : [0, 0.28];
    lastVP = vp; lastShift = shiftV;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    if (cur.mesh > 0.01) {
      gl.useProgram(meshProg.p);
      gl.uniformMatrix4fv(meshProg.u.uVP, false, vp); gl.uniform2fv(meshProg.u.uShift, shiftV); gl.uniform1f(meshProg.u.uAlpha, cur.mesh * (sweep ? 0.25 : 1));
      gl.depthMask(cur.mesh > 0.5 && !sweep);
      gl.bindVertexArray(cloud.meshVao); gl.drawArrays(gl.TRIANGLES, 0, cloud.meshCount);
    }
    if (frust > 0.01) {
      gl.useProgram(lineProg.p);
      gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); gl.uniform2fv(lineProg.u.uShift, shiftV);
      gl.uniform1f(lineProg.u.uAlpha, frust * (1 - assemble) * 0.6); gl.uniform3f(lineProg.u.uColor, 0.08, 0.08, 0.08);
      gl.depthMask(false);
      gl.bindVertexArray(cloud.fillVao); gl.drawArrays(gl.TRIANGLES, 0, cloud.fillCount);
    }

    gl.useProgram(pointProg.p);
    const u = pointProg.u;
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform2fv(u.uShift, shiftV);
    gl.uniform3fv(u.uEye, eye); gl.uniform2f(u.uDepth, dist - 1.1 * def.scale, dist + 0.9 * def.scale);
    gl.uniform1f(u.uAssemble, assemble); gl.uniform1f(u.uSparse, cur.sparse); gl.uniform1f(u.uViridis, cur.viridis);
    gl.uniform1f(u.uMesh, sweep ? 0 : cur.mesh); gl.uniform1f(u.uSplat, cur.splat); gl.uniform1f(u.uSweep, sweepY);
    // The pointer field follows the cursor with a short lag and fades in and out, so the points part and settle.
    const fk = 1 - Math.exp(-dt * 10);
    pointer.sn = [lerp(pointer.sn[0], pointer.ndc[0], fk), lerp(pointer.sn[1], pointer.ndc[1], fk)];
    pointer.k = lerp(pointer.k, pointer.over && !measure.on && !reduce.matches ? heroWeight * assemble : 0, 1 - Math.exp(-dt * 4));
    gl.uniform3f(u.uHover, pointer.sn[0], pointer.sn[1], pointer.k); gl.uniform1f(u.uAspect, aspect);
    gl.uniform1f(u.uScale, (canvas.height * proj[5]) / 2); gl.uniform1f(u.uSize, small ? 0.0125 : 0.0095);
    gl.depthMask(cur.mesh < 0.05 && cur.splat < 0.5);
    gl.bindVertexArray(cloud.pointVao); gl.drawArrays(gl.POINTS, 0, N);

    if (frust > 0.01) {
      gl.useProgram(lineProg.p);
      gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); gl.uniform2fv(lineProg.u.uShift, shiftV);
      gl.uniform1f(lineProg.u.uAlpha, frust * 0.8); gl.uniform3fv(lineProg.u.uColor, ACCENT);
      gl.depthMask(false);
      gl.bindVertexArray(cloud.lineVao); gl.drawArrays(gl.LINES, 0, cloud.lineCount);
    }
    gl.depthMask(false);
    if (sweep) {
      const r = 0.62, y = sweepY, ring = [];
      for (let i = 0; i < 64; i++) { const a0 = (i / 64) * Math.PI * 2, a1 = ((i + 1) / 64) * Math.PI * 2; ring.push(Math.cos(a0) * r, y, Math.sin(a0) * r, Math.cos(a1) * r, y, Math.sin(a1) * r); }
      drawDyn(ring, ACCENT, 0.75, vp, shiftV);
    }
    // Measuring tape: crosses on the picked points and the line between them, drawn on top.
    let labelShown = false;
    if (measure.pts.length && heroWeight > 0.3) {
      gl.disable(gl.DEPTH_TEST);
      const v = [], c = 0.025 * def.scale;
      for (const p of measure.pts) v.push(p[0] - c, p[1], p[2], p[0] + c, p[1], p[2], p[0], p[1] - c, p[2], p[0], p[1] + c, p[2], p[0], p[1], p[2] - c, p[0], p[1], p[2] + c);
      if (measure.pts.length === 2) {
        const [a, b] = measure.pts; v.push(...a, ...b);
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        const cw = vp[3] * mid[0] + vp[7] * mid[1] + vp[11] * mid[2] + vp[15];
        if (cw > 0 && label) {
          const sx = ((vp[0] * mid[0] + vp[4] * mid[1] + vp[8] * mid[2] + vp[12]) / cw + shiftV[0] + 1) * 0.5 * w;
          const sy = (1 - ((vp[1] * mid[0] + vp[5] * mid[1] + vp[9] * mid[2] + vp[13]) / cw + shiftV[1])) * 0.5 * h;
          label.textContent = (len(sub(a, b)) * def.unit).toFixed(2) + " m";
          label.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -140%)`; // inside the viewport
          labelShown = true;
        }
      }
      drawDyn(v, ACCENT, heroWeight, vp, shiftV);
      gl.enable(gl.DEPTH_TEST);
    }
    if (label) label.hidden = !labelShown;
    gl.depthMask(true);
    if (visible && !document.hidden) requestAnimationFrame(frame); else running = false;
  }
  // Sleep while the viewport is off screen.
  let visible = true, running = true;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0].isIntersecting;
      if (visible && !running && !document.hidden) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    }).observe(canvas);
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && visible && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
  });
  requestAnimationFrame(frame);
}
