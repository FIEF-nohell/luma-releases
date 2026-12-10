// Luma landing page scene, plain WebGL2, no libraries.
// Three subjects (a sports car on a turntable, a room corner, a marble bust) built from triangles and sampled into a
// coloured point cloud. On first load every point flies out of the video frame it was "filmed" in; the scroll walks
// the run stages (frames, camera poses, dense depth, fusion, mesh). In the hero the visitor can orbit and zoom,
// switch the subject (a laser sweep rescans it), switch the look (colour, depth, splat, mesh) and measure between
// two points.

const canvas = document.getElementById("scene");
const root = document.documentElement;
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
const gl = canvas && canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: "high-performance" });

if (!gl) root.classList.add("no-gl");
else start();

function start() {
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

  // ---------- subjects ----------
  function buildCar() {
    const B = builder();
    const L = 1.9, WX = [0.62, -0.6], R = 0.175, WZ = 0.385;
    // Paint: deep ultramarine metallic with a hard highlight and fine flake.
    const paintBase = [0.05, 0.08, 0.34];
    const gloss = (n) => Math.pow(Math.max(0, dot(n, HALF)), 18) * 0.75;
    const yt = (t) => 0.28 + 0.13 * sstep(0, 1, clamp((1 - t) / 0.6, 0, 1)) - 0.05 * sstep(0, 1, clamp((0.1 - t) / 0.1, 0, 1));
    const yb = (t) => 0.11 + 0.05 * Math.pow(Math.abs(2 * t - 1), 6);
    const hw = (t) => {
      const x = (t - 0.5) * L;
      let w = 0.42 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * t - 1), 4)), 0.3) * (1 - 0.07 * t);
      for (const wx of WX) w += 0.03 * Math.exp(-Math.pow((x - wx) / 0.22, 2));
      return w;
    };
    const body = (p, n) => {
      const x = p[0], y = p[1], az = Math.abs(p[2]);
      for (const wx of WX) if (az > 0.22 && Math.hypot(x - wx, y - R) < R + 0.04) return [0.025, 0.025, 0.03];
      if (x > L / 2 - 0.07 && y > 0.21 && y < 0.27 && az > 0.13 && az < 0.33) return [0.96, 0.96, 1.0];
      if (x > L / 2 - 0.05 && y < 0.2) return [0.04, 0.04, 0.05];
      if (x < -L / 2 + 0.06 && y > 0.3 && y < 0.345) return [0.95, 0.12, 0.2];
      if (y < 0.15) return [0.05, 0.05, 0.06];
      // Car paint look: dark base, the sky reflected on upward faces, a bright horizon line, a hard highlight.
      const flake = (Math.sin(p[0] * 311 + p[2] * 173) * Math.sin(p[1] * 257)) * 0.025;
      const up = Math.max(0, n[1]), sky = up * up;
      const horizon = Math.exp(-Math.pow((n[1] - 0.12) / 0.07, 2)) * 0.45;
      const g = gloss(n) + horizon;
      const c = mix3(paintBase, [0.32, 0.42, 0.95], sky * 0.8);
      return [c[0] + g + flake, c[1] + g + flake, c[2] + g * 0.9 + flake];
    };
    const rows = [], NT = 96, NA = 48;
    for (let i = 0; i <= NT; i++) {
      const t = i / NT, x = (t - 0.5) * L, h = hw(t), y0 = yb(t), y1 = yt(t), yc = (y0 + y1) / 2, hh = (y1 - y0) / 2, row = [];
      for (let j = 0; j < NA; j++) {
        const a = (j / NA) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const sy = Math.sign(s) * Math.pow(Math.abs(s), 2 / 3.2), sz = Math.sign(c) * Math.pow(Math.abs(c), 2 / 3.2);
        row.push([x, yc + hh * sy, h * sz * (1 - 0.14 * Math.max(0, s))]);
      }
      rows.push(row);
    }
    B.grid(rows, body, 1.5, true);
    // Cabin: a fastback glasshouse with a painted roof strip.
    const cabin = [], NC = 40;
    for (let i = 0; i <= NC; i++) {
      const u = i / NC, t = lerp(0.26, 0.7, u), x = (t - 0.5) * L, base = yt(t) - 0.02;
      const hump = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.55), top = 0.17 * hump, hwc = 0.33 * Math.pow(Math.sin(Math.PI * u), 0.3) + 0.001, row = [];
      for (let j = 0; j <= 24; j++) {
        const a = (j / 24) * Math.PI, c = Math.cos(a), s = Math.sin(a);
        row.push([x, base + top * Math.pow(s, 2 / 3), hwc * Math.sign(c) * Math.pow(Math.abs(c), 2 / 3)]);
      }
      cabin.push(row);
    }
    const glass = (p, n) => {
      const t = p[0] / L + 0.5, u = clamp((t - 0.26) / 0.44, 0, 1), hump = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.55);
      const roofY = yt(t) - 0.02 + 0.17 * hump;
      if (p[1] > roofY - 0.025 && Math.abs(p[2]) < 0.2) return body(p, n);
      const streak = Math.pow(Math.max(0, Math.sin(p[0] * 9 + p[1] * 14)), 30) * 0.35 + Math.pow(Math.max(0, dot(n, HALF)), 10) * 0.4;
      const sk = Math.max(0, n[1]) * 0.12;
      return [0.06 + streak + sk, 0.08 + streak + sk, 0.13 + streak + sk * 1.6];
    };
    B.grid(cabin, glass, 1.3);
    // Spoiler, mirrors.
    B.box(-0.86, 0.445, 0, 0.1, 0.018, 0.7, body, 2);
    for (const z of [-0.2, 0.2]) B.box(-0.84, 0.42, z, 0.03, 0.05, 0.03, body, 2);
    for (const z of [-0.37, 0.37]) B.box(0.22, 0.42, z, 0.06, 0.035, 0.08, body, 3);
    // Wheels: tyre tread, sidewall and a five spoke rim.
    const tyre = () => [0.06, 0.06, 0.07];
    for (const wx of WX) for (const side of [-1, 1]) {
      const cz = side * WZ;
      const face = (p) => {
        const dx = p[0] - wx, dy = p[1] - R, r = Math.hypot(dx, dy) / R;
        if (r > 0.68) return r > 0.95 ? [0.05, 0.05, 0.06] : [0.09, 0.09, 0.1];
        const spoke = Math.cos(Math.atan2(dy, dx) * 5);
        if (r < 0.14) return [0.55, 0.56, 0.6];
        return spoke > 0.55 || r > 0.6 ? [0.74, 0.76, 0.8] : r > 0.4 && r < 0.55 && spoke < -0.5 ? [0.85, 0.75, 0.15] : [0.06, 0.06, 0.07];
      };
      B.wheel(wx, R, cz, R, 0.11, 30, tyre, face, 2.2);
    }
    // Turntable on a garage floor.
    const table = (p) => { const r = Math.hypot(p[0], p[2]); if (Math.abs(r - 1.18) < 0.012) return [0.6, 0.55, 1.0]; const s = 0.5 + 0.5 * Math.sin(Math.atan2(p[2], p[0]) * 60); return [0.16 + s * 0.03, 0.16 + s * 0.03, 0.19 + s * 0.03]; };
    B.lathe(0, 0, Array.from({ length: 9 }, (_, i) => [(i / 8) * 1.25, 0.012]), 48, table, 0.3);
    const floor = (p) => { const gx = Math.abs(((p[0] + 10) % 0.4) - 0.2), gz = Math.abs(((p[2] + 10) % 0.4) - 0.2); return gx > 0.19 || gz > 0.19 ? [0.3, 0.3, 0.36] : [0.12, 0.12, 0.15]; };
    B.quad([-1.6, 0, -1.6], [-1.6, 0, 1.6], [1.6, 0, 1.6], [1.6, 0, -1.6], floor, 0.12);
    return { tris: B.tris, target: [0, 0.27, 0], height: 0.65, scale: 1.05, unit: 2.35, yaw: 0.9 };
  }

  function buildRoom() {
    const B = builder();
    const wood = (p) => { const s = 0.5 + 0.5 * Math.sin(p[0] * 60 + Math.sin(p[2] * 9) * 3 + p[1] * 8); return [lerp(0.47, 0.62, s), lerp(0.30, 0.41, s), lerp(0.17, 0.24, s)]; };
    const rug = (p) => { const r = Math.hypot(p[0], p[2]); const band = Math.floor(r * 7.5 + 1e-4) % 3; return band === 0 ? hex(0x34345a) : band === 1 ? hex(0x6e6a92) : hex(0xb8b2c9); };
    const floorC = (p) => { const s = 0.5 + 0.5 * Math.sin(p[0] * 11) * Math.sin(p[2] * 13); return [0.22 + s * 0.05, 0.22 + s * 0.05, 0.25 + s * 0.05]; };
    const solid = (h) => { const c = hex(h); return () => c; };
    const leaf = (p) => { const s = 0.5 + 0.5 * Math.sin(p[0] * 40 + p[1] * 31 + p[2] * 27); return [lerp(0.2, 0.36, s), lerp(0.42, 0.6, s), lerp(0.18, 0.26, s)]; };
    B.quad([-1.2, 0, -1.2], [-1.2, 0, 1.2], [1.2, 0, 1.2], [1.2, 0, -1.2], floorC, 0.35);
    B.lathe(0, 0, Array.from({ length: 9 }, (_, i) => [i / 7.5, 0.004]), 40, rug, 0.9);
    const cx = -0.3, cz = 0.05;
    B.box(cx, 0.45, cz, 0.48, 0.05, 0.46, wood, 1.4);
    for (const [dx, dz] of [[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]]) B.box(cx + dx, 0.215, cz + dz, 0.04, 0.43, 0.04, wood, 2.5);
    for (const dx of [-0.21, 0.21]) B.box(cx + dx, 0.71, cz - 0.2, 0.045, 0.48, 0.04, wood, 2.5);
    for (const y of [0.62, 0.76, 0.9]) B.box(cx, y, cz - 0.2, 0.42, 0.06, 0.025, wood, 2.2);
    B.box(cx + 0.03, 0.4925, cz + 0.04, 0.3, 0.035, 0.22, solid(0x8a3b4a), 3);
    B.box(cx + 0.01, 0.5275, cz + 0.05, 0.26, 0.035, 0.19, solid(0xd9d2bf), 3);
    B.box(cx + 0.04, 0.56, cz + 0.03, 0.22, 0.03, 0.17, solid(0x3b6ea5), 3);
    const px = 0.5, pz = -0.2;
    B.lathe(px, pz, [[0.0, 0.0], [0.12, 0.0], [0.16, 0.06], [0.17, 0.3], [0.19, 0.33], [0.15, 0.33]], 28, solid(0x3f5f8a), 2.2);
    B.ellipsoid([px, 0.5, pz], [0.17, 0.153, 0.17], 0.18, leaf, 2.2);
    B.ellipsoid([px + 0.12, 0.62, pz + 0.05], [0.13, 0.117, 0.13], 0.18, leaf, 2.2);
    B.ellipsoid([px - 0.08, 0.7, pz - 0.04], [0.12, 0.108, 0.12], 0.18, leaf, 2.2);
    B.ellipsoid([px + 0.02, 0.8, pz + 0.02], [0.09, 0.081, 0.09], 0.18, leaf, 2.2);
    const sx = 0.45, sz = 0.42;
    B.lathe(sx, sz, [[0, 0.36], [0.17, 0.36], [0.17, 0.33], [0.04, 0.32], [0.035, 0.02], [0.12, 0.0]], 24, solid(0x2b2b33), 1.6);
    B.lathe(sx + 0.02, sz, [[0, 0.361], [0.045, 0.361], [0.045, 0.45], [0.04, 0.45]], 18, solid(0xe8e4dc), 4);
    return { tris: B.tris, target: [0, 0.38, 0], height: 1.0, scale: 1, unit: 1, yaw: 0 };
  }

  function buildStatue() {
    const B = builder();
    const marble = (p, n) => {
      const v = Math.pow(Math.abs(Math.sin(p[0] * 13 + Math.sin(p[1] * 9 + p[2] * 7) * 2.5 + p[2] * 8)), 16);
      const g = Math.pow(Math.max(0, dot(n, HALF)), 14) * 0.25;
      return [0.88 - v * 0.4 + g, 0.87 - v * 0.38 + g, 0.85 - v * 0.3 + g];
    };
    const stone = (p) => { const s2 = 0.5 + 0.5 * Math.sin(p[1] * 90) * Math.sin(p[0] * 7 + p[2] * 5); return [0.2 + s2 * 0.04, 0.2 + s2 * 0.04, 0.23 + s2 * 0.04]; };
    B.box(0, 0.05, 0, 0.7, 0.1, 0.7, stone, 1);
    B.box(0, 0.24, 0, 0.56, 0.28, 0.56, stone, 1);
    B.box(0, 0.4, 0, 0.62, 0.04, 0.62, stone, 1.2);
    // A (2,3) torus knot swept with a round tube: a marble sculpture, standing on the plinth.
    const cy = 0.78, Rk = 0.21, tube = 0.075, NU = 260, NV = 18;
    const knot = (u) => { const r = Rk * (1 + 0.45 * Math.cos(3 * u)); return [r * Math.cos(2 * u), cy + Rk * 0.9 * Math.sin(3 * u) * 1.2, r * Math.sin(2 * u)]; };
    const rows = [];
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * Math.PI * 2, p = knot(u), q = knot(u + 0.01);
      const T = norm(sub(q, p)), Nn = norm(cross(T, [0.3, 1, 0.2])), Bn = cross(T, Nn), row = [];
      for (let j = 0; j < NV; j++) {
        const a = (j / NV) * Math.PI * 2, c = Math.cos(a) * tube, sn = Math.sin(a) * tube;
        row.push([p[0] + Nn[0] * c + Bn[0] * sn, p[1] + Nn[1] * c + Bn[1] * sn, p[2] + Nn[2] * c + Bn[2] * sn]);
      }
      rows.push(row);
    }
    B.grid(rows, marble, 2.6, true);
    const floor = (p) => { const s2 = (Math.floor((p[0] + 10) / 0.3) + Math.floor((p[2] + 10) / 0.3)) % 2; return s2 ? [0.17, 0.17, 0.21] : [0.24, 0.24, 0.29]; };
    B.quad([-1.2, 0, -1.2], [-1.2, 0, 1.2], [1.2, 0, 1.2], [1.2, 0, -1.2], floor, 0.22);
    return { tris: B.tris, target: [0, 0.6, 0], height: 1.15, scale: 1.0, unit: 1.4, yaw: 0.35 };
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
    const mt = tris.filter((t) => t.area > 1e-7);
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
      // Scan sweep: points above the laser are not scanned yet; the band at the laser glows.
      vis *= step(aPos.y, uSweep);
      float band = exp(-abs(aPos.y - uSweep) * 38.0) * step(uSweep, 50.0);
      float dn = (distance(p, uEye) - uDepth.x) / (uDepth.y - uDepth.x);
      vCol = mix(aCol, viridis(1.0 - dn), uViridis * t);
      vCol = mix(vCol, vec3(0.86, 0.82, 1.0), band * 0.9);
      vAlpha = vis * (1.0 - 0.8 * uMesh);
      gl_Position = shifted(uVP * vec4(p, 1.0));
      // Hover glow: points near the cursor light up in the accent.
      vec2 nd = gl_Position.xy / gl_Position.w;
      float glow = uHover.z * (1.0 - smoothstep(0.0, 0.16, length((nd - uHover.xy) * vec2(uAspect, 1.0))));
      vCol = mix(vCol, vec3(0.78, 0.72, 1.0), glow * 0.55);
      vSplat = uSplat;
      float size = uSize * mix(0.6, 1.0, t) * mix(1.0, 2.4, uSparse * t) * (1.0 + glow * 0.5 + band * 0.6) * mix(1.0, 2.7, uSplat);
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
      vec3 c = mix(vCol * l, vec3(0.663, 0.608, 1.0), wire * 0.5);
      o = vec4(c, uAlpha);
    }`);

  // Dynamic lines: the sweep square and the measuring tape.
  const dynBuf = gl.createBuffer(), dynVao = gl.createVertexArray();
  gl.bindVertexArray(dynVao); gl.bindBuffer(gl.ARRAY_BUFFER, dynBuf); gl.bufferData(gl.ARRAY_BUFFER, 64 * 3 * 4, gl.DYNAMIC_DRAW);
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
  const builders = { car: buildCar, room: buildRoom, statue: buildStatue };
  const clouds = {};
  const cloudFor = (name) => clouds[name] || (clouds[name] = makeCloud(builders[name]()));
  let cloud = cloudFor("car");

  // ---------- stages, driven by scroll ----------
  const S = (assemble, sparse, frust, viridis, mesh, splat, dist, elev, yaw, dim) => ({ assemble, sparse, frust, viridis, mesh, splat, dist, elev, yaw, dim });
  const look = { mode: "color" };
  const heroStage = () => S(1, 0, 0, look.mode === "depth" ? 1 : 0, look.mode === "mesh" ? 1 : 0, look.mode === "splat" ? 1 : 0, 3.0, 0.36, 0.0, 0);
  const stages = [
    null,                                      // hero, from the look buttons
    S(0, 0, 1, 0, 0, 0, 5.4, 0.62, 0.35, 0),   // 1 frames
    S(1, 1, 1, 0, 0, 0, 4.6, 0.55, 0.85, 0),   // 2 camera poses
    S(1, 0, 0.2, 1, 0, 0, 3.0, 0.34, 1.45, 0), // 3 dense depth
    S(1, 0, 0, 0, 0, 0, 2.7, 0.30, 2.05, 0),   // 4 fusion
    S(1, 0, 0, 0, 1, 0, 2.8, 0.48, 2.65, 0),   // 5 mesh
    S(1, 0, 0, 0, 0.55, 0, 3.3, 0.42, 3.2, 1), // the rest of the page
  ];
  const keys = Object.keys(heroStage());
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
    const a = stages[i] || heroStage(), b = stages[j] || heroStage();
    const f = smooth(clamp((s - i - 0.3) / 0.4, 0, 1));
    const o = {}; for (const k of keys) o[k] = lerp(a[k], b[k], f); return o;
  }

  // ---------- interaction in the hero ----------
  const hero = document.querySelector(".hero");
  const user = { yaw: 0, pitch: 0, zoom: 1, vyaw: 0, idleUntil: 0 };
  const pointer = { x: 0, y: 0, sx: 0, sy: 0, ndc: [0, 0], over: false };
  const pointers = new Map();
  let drag = null, pinch = null, heroWeight = 1;
  const interactive = (el) => el.closest("a, button, code, .cmd, .viewer, input");
  const label = document.getElementById("measure-label");
  const measure = { on: false, pts: [] };
  let lastVP = null, lastShift = [0, 0];

  window.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") {
      pointer.x = e.clientX / window.innerWidth - 0.5; pointer.y = e.clientY / window.innerHeight - 0.5;
      pointer.ndc = [(e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2];
      pointer.over = !interactive(e.target) && e.clientY > 0;
    }
  }, { passive: true });
  document.addEventListener("pointerleave", () => { pointer.over = false; });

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

  // Measure: the front-most point within reach of the tap, on screen.
  function pick(cx, cy) {
    if (!lastVP) return;
    const W = window.innerWidth, H = window.innerHeight, m = lastVP, P = cloud.aPos, R2 = 18 * 18;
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
  const bar = document.querySelector(".viewer");
  const hint = document.getElementById("viewer-hint");
  if (hint && window.matchMedia("(pointer: coarse)").matches) hint.textContent = "Swipe sideways to orbit. Pinch to zoom.";
  const defaultHint = hint ? hint.textContent : "";
  function press(group, btn) { group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn))); }
  let sweep = null, sceneName = "car";
  if (bar) {
    bar.querySelectorAll("[data-scene]").forEach((b) => b.addEventListener("click", () => {
      press(b.parentElement, b);
      sceneName = b.dataset.scene;
      cloud = cloudFor(sceneName);
      measure.pts = []; updateMeasureHint();
      user.yaw = 0; user.pitch = 0; user.vyaw = 0;
      if (!reduce.matches) sweep = { t0: performance.now() };
    }));
    bar.querySelectorAll("[data-look]").forEach((b) => b.addEventListener("click", () => { press(b.parentElement, b); look.mode = b.dataset.look; }));
    const mb = bar.querySelector("[data-measure]");
    mb.addEventListener("click", () => {
      measure.on = !measure.on; measure.pts = [];
      mb.setAttribute("aria-pressed", String(measure.on));
      hero.classList.toggle("measuring", measure.on);
      updateMeasureHint();
    });
  }
  function updateMeasureHint() {
    if (!hint) return;
    hint.textContent = !measure.on ? defaultHint : measure.pts.length === 1 ? "Now tap a second point." : measure.pts.length === 2 ? "Tap again to start a new measurement." : "Tap two points on the subject.";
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

  const t0 = performance.now();
  let introDone = reduce.matches, yawAuto = 0, last = t0;
  root.classList.add("gl-ready");
  const IRIS = [0.663, 0.608, 1.0];

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const s = scrollStage();
    const target = stateAt(s);
    const k = reduce.matches ? 1 : 1 - Math.exp(-dt * 5);
    for (const key of keys) cur[key] = lerp(cur[key], target[key], k);
    heroWeight = 1 - sstep(0.15, 0.7, s);
    const def = cloud.def;

    if (!reduce.matches && now > user.idleUntil && !drag) yawAuto += dt * 0.07;
    if (!drag) { user.yaw += user.vyaw; user.vyaw *= reduce.matches ? 0 : Math.exp(-dt * 4); }
    pointer.sx = lerp(pointer.sx, pointer.x, 1 - Math.exp(-dt * 3)); pointer.sy = lerp(pointer.sy, pointer.y, 1 - Math.exp(-dt * 3));

    let intro = 1;
    if (!introDone) { intro = clamp((now - t0 - 350) / 2600, 0, 1); if (intro >= 1) introDone = true; }
    const introE = smooth(intro);
    const assemble = Math.min(cur.assemble, introE);
    const frust = Math.max(cur.frust, (1 - introE) * 0.9);
    let sweepY = 1e3;
    if (sweep) {
      const st = clamp((now - sweep.t0) / 1700, 0, 1);
      sweepY = lerp(-0.04, def.height + 0.06, smooth(st));
      if (st >= 1) sweep = null;
    }

    const wide = w >= 900, aspect = w / h;
    const yaw = def.yaw + cur.yaw + yawAuto + (user.yaw + pointer.sx * 0.35) * heroWeight + pointer.sx * 0.35 * (1 - heroWeight);
    const elev = clamp(cur.elev + user.pitch * heroWeight - pointer.sy * 0.2, 0.05, 1.25);
    const zoom = lerp(1, user.zoom, heroWeight);
    const dist = cur.dist * def.scale * zoom * (wide ? 1 : clamp(Math.pow(1.05 / aspect, 0.55), 1.1, 1.6));
    const tg = def.target;
    const eye = [tg[0] + Math.sin(yaw) * Math.cos(elev) * dist, tg[1] + Math.sin(elev) * dist, tg[2] + Math.cos(yaw) * Math.cos(elev) * dist];
    const proj = perspective(0.75, aspect, 0.03, 40);
    const vp = mul(proj, lookAt(eye, tg));
    const shiftV = wide ? [0.34 * (1 - cur.dim * 0.6), 0] : [0, lerp(0.3, 0.24, heroWeight)];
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
      gl.uniform1f(lineProg.u.uAlpha, frust * (1 - assemble) * 0.6); gl.uniform3f(lineProg.u.uColor, 0.07, 0.07, 0.1);
      gl.depthMask(false);
      gl.bindVertexArray(cloud.fillVao); gl.drawArrays(gl.TRIANGLES, 0, cloud.fillCount);
    }

    gl.useProgram(pointProg.p);
    const u = pointProg.u;
    gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform2fv(u.uShift, shiftV);
    gl.uniform3fv(u.uEye, eye); gl.uniform2f(u.uDepth, dist - 1.1 * def.scale, dist + 0.9 * def.scale);
    gl.uniform1f(u.uAssemble, assemble); gl.uniform1f(u.uSparse, cur.sparse); gl.uniform1f(u.uViridis, cur.viridis);
    gl.uniform1f(u.uMesh, sweep ? 0 : cur.mesh); gl.uniform1f(u.uSplat, cur.splat); gl.uniform1f(u.uSweep, sweepY);
    gl.uniform3f(u.uHover, pointer.ndc[0], pointer.ndc[1], pointer.over && !measure.on ? heroWeight * assemble : 0); gl.uniform1f(u.uAspect, aspect);
    gl.uniform1f(u.uScale, (canvas.height * proj[5]) / 2); gl.uniform1f(u.uSize, small ? 0.0125 : 0.0095);
    gl.depthMask(cur.mesh < 0.05 && cur.splat < 0.5);
    gl.bindVertexArray(cloud.pointVao); gl.drawArrays(gl.POINTS, 0, N);

    if (frust > 0.01) {
      gl.useProgram(lineProg.p);
      gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); gl.uniform2fv(lineProg.u.uShift, shiftV);
      gl.uniform1f(lineProg.u.uAlpha, frust * 0.55); gl.uniform3fv(lineProg.u.uColor, IRIS);
      gl.depthMask(false);
      gl.bindVertexArray(cloud.lineVao); gl.drawArrays(gl.LINES, 0, cloud.lineCount);
    }
    gl.depthMask(false);
    if (sweep) {
      const r = 1.3 * def.scale, y = sweepY;
      drawDyn([-r, y, -r, r, y, -r, r, y, -r, r, y, r, r, y, r, -r, y, r, -r, y, r, -r, y, -r], IRIS, 0.9, vp, shiftV);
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
          label.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px) translate(-50%, -140%)`;
          labelShown = true;
        }
      }
      drawDyn(v, [0.93, 0.93, 0.97], heroWeight, vp, shiftV);
      gl.enable(gl.DEPTH_TEST);
    }
    if (label) label.hidden = !labelShown;
    gl.depthMask(true);
    canvas.style.opacity = String(1 - cur.dim * 0.62);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
