//НАЧАЛО НЕДОДЕЛАННОГО ВАРИАНТА

(function () {
  'use strict';
  const WM = window.WM = window.WM || {};
  if (WM.birdFlight && WM.birdFlight._loaded && WM.birdFlight.isActive && WM.birdFlight.isActive()) return;

  // ===========================================================================
  // 0. УТИЛИТЫ И МАТЕМАТИКА
  // ===========================================================================
  const PI = Math.PI, TAU = PI * 2, DEG = PI / 180;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / ((b - a) || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
  const damp = (cur, tgt, rate, dt) => cur + (tgt - cur) * (1 - Math.exp(-rate * dt));
  const wrapPi = a => { a %= TAU; if (a > PI) a -= TAU; else if (a < -PI) a += TAU; return a; };
  const dampAng = (cur, tgt, rate, dt) => cur + wrapPi(tgt - cur) * (1 - Math.exp(-rate * dt));

  const hash1 = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function ihash(x, y, s) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise2(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = ihash(xi, yi, s | 0), b = ihash(xi + 1, yi, s | 0);
    const c = ihash(xi, yi + 1, s | 0), d = ihash(xi + 1, yi + 1, s | 0);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  function fbm(x, y, s, oct) {
    let a = 0.5, f = 1, sum = 0, n = 0;
    for (let i = 0; i < oct; i++) { sum += a * vnoise2(x * f, y * f, (s | 0) + i * 17); n += a; a *= 0.5; f *= 2.03; }
    return sum / n;
  }
  const n1d = (t, s) => vnoise2(t, 0.37 + s * 3.1, s) * 2 - 1;
  const isTouchDevice = () => !!(('ontouchstart' in window) || navigator.maxTouchPoints > 0 || (window.matchMedia && matchMedia('(pointer:coarse)').matches));
  const srgbToLin3 = c => [Math.pow(clamp(c[0], 0, 1), 2.2), Math.pow(clamp(c[1], 0, 1), 2.2), Math.pow(clamp(c[2], 0, 1), 2.2)];

  const v3len = a => Math.hypot(a[0], a[1], a[2]);
  const v3norm = a => { const l = v3len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const v3cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // ---- mat4 (column-major) ----
  function mPerspective(o, fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2);
    o.fill(0);
    o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f);
    return o;
  }
  function mLookAt(o, e, c, u) {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz) || 1;
    zx /= l; zy /= l; zz /= l;
    let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
    o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
    o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
    o[12] = -(xx * e[0] + xy * e[1] + xz * e[2]);
    o[13] = -(yx * e[0] + yy * e[1] + yz * e[2]);
    o[14] = -(zx * e[0] + zy * e[1] + zz * e[2]);
    o[15] = 1;
    return o;
  }
  function mMul(o, a, b) {
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }

  // Базис птицы: F — вперёд, U — вверх, L — влево. roll > 0 = крен вправо (правое крыло вниз).
  function basis(yaw, pitch, roll, F, U, L) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
    F[0] = sy * cp; F[1] = sp; F[2] = cy * cp;
    const l0x = cy, l0z = -sy;
    const u0x = F[1] * l0z, u0y = F[2] * l0x - F[0] * l0z, u0z = -F[1] * l0x;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    U[0] = u0x * cr - l0x * sr; U[1] = u0y * cr; U[2] = u0z * cr - l0z * sr;
    L[0] = l0x * cr + u0x * sr; L[1] = u0y * sr; L[2] = l0z * cr + u0z * sr;
  }

  const LABELS = {
    flying: 'Полёт',
    gliding: 'Парение',
    soaring: 'Парение на потоке',
    sprint: 'Ускорение',
    climb: 'Набор высоты',
    dive: 'Пикирование',
    landing: 'Заход на посадку',
    flare: 'Выравнивание',
    ground: 'На земле',
    walk: 'Шаг',
    run: 'Бег',
    takeoff: 'Взлёт',
    skid: 'Пробег'
  };

  // ===========================================================================
  // 1. МИР: рельеф, коллайдеры, ветер (по умолчанию выключен)
  // ===========================================================================
  function resampleGrid(src, nx, ny) {
    const out = new Float32Array(nx * ny), sx = src.Nx - 1, sy = src.Ny - 1, h = src.heights;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const fx = i / (nx - 1) * sx, fy = j / (ny - 1) * sy;
      const x0 = Math.min(Math.floor(fx), sx - 1), y0 = Math.min(Math.floor(fy), sy - 1);
      const u = fx - x0, v = fy - y0, k = y0 * src.Nx + x0;
      out[j * nx + i] = lerp(lerp(h[k], h[k + 1], u), lerp(h[k + src.Nx], h[k + src.Nx + 1], u), v);
    }
    return out;
  }

  function defaultTerrainColor(y, slope, rel, aboveWater, n) {
    const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    let c = mixc([0.24, 0.40, 0.15], [0.40, 0.48, 0.20], n);
    c = mixc(c, [0.50, 0.46, 0.30], sstep(0.35, 0.7, rel) * 0.8);
    if (aboveWater < 3.5) c = mixc([0.74, 0.68, 0.48], c, sstep(0.3, 3.5, aboveWater));
    c = mixc(c, [0.46, 0.43, 0.39], sstep(0.30, 0.52, slope));
    c = mixc(c, [0.93, 0.95, 0.98], sstep(0.74, 0.86, rel + (n - 0.5) * 0.1) * (1 - sstep(0.5, 0.75, slope)));
    return c;
  }

  function icosphere(sub) {
    const t = (1 + Math.sqrt(5)) / 2;
    let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v3norm);
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let s = 0; s < sub; s++) {
      const cache = new Map(), nf = [];
      const mid = (a, b) => {
        const k = a < b ? a * 1000 + b : b * 1000 + a;
        let m = cache.get(k);
        if (m == null) { m = v.length; v.push(v3norm([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2])); cache.set(k, m); }
        return m;
      };
      for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
      f = nf;
    }
    return { v, f };
  }
  const ICO = icosphere(1);

  function pushTri(out, a, b, c, col, cen) {
    let n = v3norm(v3cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    const mx = (a[0] + b[0] + c[0]) / 3 - cen[0], my = (a[1] + b[1] + c[1]) / 3 - cen[1], mz = (a[2] + b[2] + c[2]) / 3 - cen[2];
    if (n[0] * mx + n[1] * my + n[2] * mz < 0) { n = [-n[0], -n[1], -n[2]]; const t = b; b = c; c = t; }
    for (const p of [a, b, c]) out.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]);
  }
  function pushCone(out, cx, cy, cz, r, h, seg, col) {
    const top = [cx, cy + h, cz], cen = [cx, cy + h * 0.35, cz], ring = [];
    for (let i = 0; i < seg; i++) { const a = i / seg * TAU; ring.push([cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r]); }
    for (let i = 0; i < seg; i++) {
      const a = ring[i], b = ring[(i + 1) % seg];
      pushTri(out, a, b, top, col, cen);
      pushTri(out, a, b, [cx, cy, cz], [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6], [cx, cy + 1, cz]);
    }
  }
  function pushPrism(out, cx, cy, cz, r, h, seg, col) {
    const cen = [cx, cy + h / 2, cz];
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * TAU, a1 = (i + 1) / seg * TAU;
      const p0 = [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r];
      const q0 = [p0[0], cy + h, p0[2]], q1 = [p1[0], cy + h, p1[2]];
      pushTri(out, p0, p1, q1, col, cen); pushTri(out, p0, q1, q0, col, cen);
    }
  }

  function makeProceduralWorld(o) {
    o = Object.assign({ size: 3200, n: 321, seed: 11, relief: 340, rocks: 160, trees: 560 }, o || {});
    const W = o.size, H = o.size, N = o.n, S = o.seed, R = o.relief, rnd = mulberry32(S * 7919 + 13);
    const hf = (x, z) => {
      const d = Math.max(Math.abs(x) / (W / 2), Math.abs(z) / (H / 2));
      let h = fbm(x * 0.0009 + 5, z * 0.0009 + 9, S, 5);
      const r = fbm(x * 0.0017 + 31, z * 0.0017 + 2, S + 3, 4), ridge = 1 - Math.abs(r * 2 - 1);
      h = 0.58 * h + 0.42 * Math.pow(ridge, 2.2) * sstep(0.3, 0.65, fbm(x * 0.0006 + 3, z * 0.0006 + 1, S + 9, 3));
      let y = (h - 0.30) * R * 1.55;
      y += (fbm(x * 0.012 + 7, z * 0.012 + 4, S + 21, 3) - 0.5) * R * 0.05;
      y += sstep(0.72, 1.0, d) * R * 1.15;
      return y;
    };
    const heights = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = hf(-W / 2 + i * W / (N - 1), -H / 2 + j * H / (N - 1));
    const inner = [];
    for (let j = N * 0.2 | 0; j < N * 0.8; j += 3) for (let i = N * 0.2 | 0; i < N * 0.8; i += 3) inner.push(heights[j * N + i]);
    inner.sort((a, b) => a - b);
    const waterY = inner[(inner.length * 0.14) | 0];

    const dx = W / (N - 1), dz = H / (N - 1), hx = W / 2, hz = H / 2;
    const hAt = (x, z) => {
      const fx = clamp((x + hx) / dx, 0, N - 1.0001), fz = clamp((z + hz) / dz, 0, N - 1.0001);
      const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i;
      const h00 = heights[k], h10 = heights[k + 1], h01 = heights[k + N], h11 = heights[k + N + 1];
      return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    };
    const nrmAt = (x, z) => {
      const e = Math.max(dx, 1);
      const gx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), gz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e);
      const l = Math.hypot(gx, 1, gz);
      return [-gx / l, 1 / l, -gz / l];
    };

    const out = [], colliders = [];
    for (let i = 0; i < o.rocks; i++) {
      const x = (rnd() - 0.5) * W * 0.9, z = (rnd() - 0.5) * H * 0.9, y0 = hAt(x, z);
      if (y0 < waterY + 0.6) continue;
      const r = 1.6 + Math.pow(rnd(), 2.4) * 11, sy = 0.55 + rnd() * 0.5, cy = y0 + r * sy * 0.35, sd = rnd() * 99;
      const tone = 0.34 + rnd() * 0.2, base = [tone, tone * 0.97, tone * 0.92];
      const vv = ICO.v.map(p => { const k = 0.78 + vnoise2(p[0] * 2.1 + sd, p[2] * 2.1 + p[1] * 1.7, 5) * 0.5; return [p[0] * r * k, p[1] * r * k * sy, p[2] * r * k]; });
      for (const [a, b, c] of ICO.f) pushTri(out, [vv[a][0] + x, vv[a][1] + cy, vv[a][2] + z], [vv[b][0] + x, vv[b][1] + cy, vv[b][2] + z], [vv[c][0] + x, vv[c][1] + cy, vv[c][2] + z], [base[0] * (0.85 + rnd() * 0.3), base[1] * (0.85 + rnd() * 0.3), base[2] * (0.85 + rnd() * 0.3)], [x, cy, z]);
      colliders.push({ type: 'sphere', x, y: cy, z, r: r * 0.86 });
      if (r > 7) colliders.push({ type: 'sphere', x, y: cy + r * sy * 0.4, z, r: r * 0.6 });
    }
    for (let i = 0; i < o.trees; i++) {
      const x = (rnd() - 0.5) * W * 0.92, z = (rnd() - 0.5) * H * 0.92, y0 = hAt(x, z);
      if (y0 < waterY + 3 || y0 > R * 0.85) continue;
      const nrm = nrmAt(x, z); if (nrm[1] < 0.84) continue;
      if (vnoise2(x * 0.004, z * 0.004, 77) < 0.42 && rnd() < 0.8) continue;
      const th = 9 + rnd() * 14, tr = th * 0.2, g = 0.22 + rnd() * 0.12;
      pushPrism(out, x, y0 - 0.5, z, th * 0.026, th * 0.4, 6, [0.28, 0.2, 0.13]);
      for (let k = 0; k < 3; k++) pushCone(out, x, y0 + th * (0.22 + k * 0.2), z, tr * (1 - k * 0.24), th * 0.42, 7, [g * 0.5, g + 0.08 + k * 0.02, g * 0.45]);
      colliders.push({ type: 'sphere', x, y: y0 + th * 0.15, z, r: th * 0.05 + 0.4 }, { type: 'sphere', x, y: y0 + th * 0.6, z, r: tr * 0.78 });
    }

    let best = null, bs = 1e9;
    for (let k = 0; k < 300; k++) {
      const x = (rnd() - 0.5) * W * 0.5, z = (rnd() - 0.5) * H * 0.5, y0 = hAt(x, z);
      if (y0 < waterY + 4) continue;
      const nrm = nrmAt(x, z);
      const sc = (1 - nrm[1]) * 100 + Math.hypot(x, z) * 0.01;
      if (sc < bs) { bs = sc; best = { x, z }; }
    }
    return {
      W, H, Nx: N, Ny: N, heights, waterY,
      wind: { dirDeg: 250, speed: 3.5, gust: 0.55 },
      colliders,
      decor: { data: new Float32Array(out) },
      start: best || { x: 0, z: 0 },
      _demo: true
    };
  }

  function worldFromSlice3d(S, zE, extra) {
    zE = zE != null ? zE : (S.zEff || 1);
    const n = S.Nx * S.Ny, hs = new Float32Array(n);
    for (let k = 0; k < n; k++) hs[k] = (S.height[k] - S.hMin) * zE;
    return Object.assign({ W: S.W, H: S.H, Nx: S.Nx, Ny: S.Ny, heights: hs }, extra || {});
  }

  // Единый рабочий мир (принимает как формат getHeight/bounds/collide, так и heights/Nx/Ny)
  function makeWorld(src, windCfg) {
    src = src || {};
    let heights = src.heights || null, Nx = src.Nx || 0, Ny = src.Ny || 0;
    let W0 = src.W || 0, H0 = src.H || 0;
    let bounds = src.bounds || null;

    if (heights && Nx >= 2 && Ny >= 2) {
      if (Nx > 420 || Ny > 420) {
        const k = Math.min(420 / Nx, 420 / Ny);
        const nx = Math.max(2, Math.round(Nx * k)), ny = Math.max(2, Math.round(Ny * k));
        heights = resampleGrid({ Nx, Ny, heights }, nx, ny);
        Nx = nx; Ny = ny;
      }
      if (!bounds) bounds = { minX: -W0 / 2, maxX: W0 / 2, minZ: -H0 / 2, maxZ: H0 / 2 };
    } else if (!bounds && W0 && H0) {
      bounds = { minX: -W0 / 2, maxX: W0 / 2, minZ: -H0 / 2, maxZ: H0 / 2 };
    }

    const B = bounds;
    const width = B ? (B.maxX - B.minX) : (W0 || 2000);
    const depth = B ? (B.maxZ - B.minZ) : (H0 || 2000);
    const waterY = src.waterY != null ? src.waterY : null;

    let gh;
    if (typeof src.getHeight === 'function') {
      gh = src.getHeight;
    } else if (heights && Nx >= 2 && Ny >= 2) {
      const dx = width / (Nx - 1), dz = depth / (Ny - 1), x0 = B.minX, z0 = B.minZ;
      gh = (x, z) => {
        const fx = clamp((x - x0) / dx, 0, Nx - 1.0001), fz = clamp((z - z0) / dz, 0, Ny - 1.0001);
        const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * Nx + i;
        const h00 = heights[k], h10 = heights[k + 1], h01 = heights[k + Nx], h11 = heights[k + Nx + 1];
        return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
      };
    } else {
      gh = () => 0;
    }

    let hMin = Infinity, hMax = -Infinity;
    if (heights) {
      for (let i = 0; i < heights.length; i++) {
        const v = heights[i];
        if (v < hMin) hMin = v;
        if (v > hMax) hMax = v;
      }
    } else {
      hMin = 0; hMax = 200;
    }

    const srcWind = src.wind || {};
    const windInit = Object.assign({
      enabled: false, // По умолчанию влияние ветра выключено
      speed: srcWind.speed != null ? srcWind.speed : 4.0,
      dirFrom: srcWind.dirFrom != null ? srcWind.dirFrom : (srcWind.dirDeg != null ? srcWind.dirDeg : 250),
      gust: srcWind.gust != null ? srcWind.gust : 0.6,
      ridgeLift: true,
      override: false
    }, windCfg || {});
    if (windCfg && windCfg.dirDeg != null && windCfg.dirFrom == null) windInit.dirFrom = windCfg.dirDeg;
    if (!windCfg || windCfg.enabled == null) windInit.enabled = false;

    const W = {
      raw: src,
      W: width,
      H: depth,
      bounds: B,
      cell: src.cell || (heights ? width / (Nx - 1) : 2),
      maxAlt: src.maxAlt != null ? src.maxAlt : Infinity,
      minH: hMin,
      maxH: hMax,
      waterY,
      decor: src.decor || null,
      list: [],
      grid: new Map(),
      custom: typeof src.collide === 'function' ? src.collide : null,
      getWind: typeof src.getWind === 'function' ? src.getWind : null,
      wind: windInit,
      spawn: src.spawn || src.start || null
    };

    W.height = (x, z) => {
      if (B) { x = clamp(x, B.minX, B.maxX); z = clamp(z, B.minZ, B.maxZ); }
      const h = gh(x, z);
      return (h === h && h > -1e8) ? h : 0;
    };
    W.heightAt = W.height;

    W.normal = (x, z, o) => {
      o = o || [0, 1, 0];
      if (src.getNormal) { const n = src.getNormal(x, z); o[0] = n[0]; o[1] = n[1]; o[2] = n[2]; return o; }
      const e = Math.max(W.cell, 0.75);
      const hx = W.height(x + e, z) - W.height(x - e, z), hz = W.height(x, z + e) - W.height(x, z - e);
      const nx = -hx / (2 * e), nz = -hz / (2 * e), l = Math.hypot(nx, 1, nz);
      o[0] = nx / l; o[1] = 1 / l; o[2] = nz / l;
      return o;
    };
    W.normalAt = W.normal;
    W.gradAt = (x, z, o) => {
      const e = Math.max(W.cell, 0.75);
      o[0] = (W.height(x + e, z) - W.height(x - e, z)) / (2 * e);
      o[1] = (W.height(x, z + e) - W.height(x, z - e)) / (2 * e);
      return o;
    };
    W.inside = (x, z, m) => {
      m = m || 0;
      if (!B) return true;
      return x >= B.minX + m && x <= B.maxX - m && z >= B.minZ + m && z <= B.maxZ - m;
    };
    W.canLand = (x, z) => {
      if (typeof src.canLand === 'function' && !src.canLand(x, z)) return false;
      if (waterY != null && W.height(x, z) < waterY - 0.05) return false;
      return true;
    };
    W.isWater = (x, z) => !W.canLand(x, z);

    // ---- Пространственная сетка коллайдеров (48 м) ----
    const CS = 48, MARGIN = 24;
    const key = (i, j) => i * 73856093 ^ j * 19349663;
    W.addCollider = c0 => {
      const c = Object.assign({}, c0);
      c.type = c.type || 'sphere';
      let x0, x1, z0, z1;
      if (c.type === 'sphere' || c.type === 'cyl') { x0 = c.x - c.r; x1 = c.x + c.r; z0 = c.z - c.r; z1 = c.z + c.r; }
      else if (c.type === 'box') { x0 = c.min[0]; x1 = c.max[0]; z0 = c.min[2]; z1 = c.max[2]; }
      else return null;
      W.list.push(c);
      for (let i = Math.floor((x0 - MARGIN) / CS); i <= Math.floor((x1 + MARGIN) / CS); i++) {
        for (let j = Math.floor((z0 - MARGIN) / CS); j <= Math.floor((z1 + MARGIN) / CS); j++) {
          const k = key(i, j);
          let a = W.grid.get(k);
          if (!a) W.grid.set(k, a = []);
          a.push(c);
        }
      }
      return c;
    };
    W.clearColliders = () => { W.list.length = 0; W.grid.clear(); };
    (src.colliders || []).forEach(W.addCollider);
    const bucket = (x, z) => W.grid.get(key(Math.floor(x / CS), Math.floor(z / CS)));
    const EMPTY = [], _n = [0, 1, 0], _cu = { nx: 0, ny: 1, nz: 0 };

    W.hasColliderNear = (px, py, pz, r) => {
      const a = bucket(px, pz);
      if (a) {
        for (let i = 0; i < a.length; i++) {
          const c = a[i];
          if (c.type === 'sphere') {
            const R = c.r + r;
            if (Math.abs(px - c.x) <= R && Math.abs(py - c.y) <= R && Math.abs(pz - c.z) <= R) return true;
          } else if (c.type === 'box') {
            if (px + r >= c.min[0] && px - r <= c.max[0] &&
                py + r >= c.min[1] && py - r <= c.max[1] &&
                pz + r >= c.min[2] && pz - r <= c.max[2]) return true;
          } else {
            const R = c.r + r;
            if (py + r >= c.y0 && py - r <= c.y1 && Math.abs(px - c.x) <= R && Math.abs(pz - c.z) <= R) return true;
          }
        }
      }
      if (W.custom) {
        _cu.nx = 0; _cu.ny = 1; _cu.nz = 0;
        if (W.custom(px, py, pz, r, _cu) > 0) return true;
      }
      return false;
    };

    const customTop = typeof src.getTopAt === 'function' ? src.getTopAt : (typeof src.topAt === 'function' ? src.topAt : null);

    W.topAt = (x, z, yRef) => {
      if (yRef === undefined) yRef = Infinity;
      let t = W.height(x, z);
      if (customTop) {
        const ct = customTop(x, z, yRef);
        if (ct <= yRef && ct > t) t = ct;
      }
      const a = bucket(x, z) || EMPTY;
      for (let i = 0; i < a.length; i++) {
        const c = a[i]; let ty = -Infinity;
        if (c.type === 'sphere') {
          const dx = x - c.x, dz = z - c.z, d2 = dx * dx + dz * dz;
          if (d2 < c.r * c.r) ty = c.y + Math.sqrt(c.r * c.r - d2);
        } else if (c.type === 'box') {
          if (x >= c.min[0] && x <= c.max[0] && z >= c.min[2] && z <= c.max[2]) ty = c.max[1];
        } else {
          const dx = x - c.x, dz = z - c.z;
          if (dx * dx + dz * dz < c.r * c.r) ty = c.y1;
        }
        if (ty <= yRef && ty > t) t = ty;
      }
      return t;
    };

    W.collideSphere = (px, py, pz, r, out) => {
      let best = 0;
      const h = W.height(px, pz);
      if (py - r < h + r) {
        const n = W.normal(px, pz, _n), ny = Math.max(n[1], 0.25);
        const dist = (py - h) * n[1], depth = r - dist;
        if (depth > 0 && py < h + r / ny + r) { best = depth; out.nx = n[0]; out.ny = n[1]; out.nz = n[2]; out.kind = 0; }
      }
      const a = bucket(px, pz) || EMPTY;
      for (let i = 0; i < a.length; i++) {
        const c = a[i]; let depth = 0, nx = 0, ny = 1, nz = 0;
        if (c.type === 'sphere') {
          const dx = px - c.x, dy = py - c.y, dz = pz - c.z, d2 = dx * dx + dy * dy + dz * dz, R = c.r + r;
          if (d2 < R * R) { const d = Math.sqrt(d2) || 1e-6; depth = R - d; nx = dx / d; ny = dy / d; nz = dz / d; if (d < 1e-5) { nx = 0; ny = 1; nz = 0; } }
        } else if (c.type === 'box') {
          const qx = clamp(px, c.min[0], c.max[0]), qy = clamp(py, c.min[1], c.max[1]), qz = clamp(pz, c.min[2], c.max[2]);
          const dx = px - qx, dy = py - qy, dz = pz - qz, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 1e-10) {
            if (d2 < r * r) { const d = Math.sqrt(d2); depth = r - d; nx = dx / d; ny = dy / d; nz = dz / d; }
          } else {
            const m = [px - c.min[0], c.max[0] - px, py - c.min[1], c.max[1] - py, pz - c.min[2], c.max[2] - pz];
            let k = 0; for (let q = 1; q < 6; q++) if (m[q] < m[k]) k = q;
            depth = m[k] + r;
            nx = k === 0 ? -1 : k === 1 ? 1 : 0;
            ny = k === 2 ? -1 : k === 3 ? 1 : 0;
            nz = k === 4 ? -1 : k === 5 ? 1 : 0;
          }
        } else {
          const dx = px - c.x, dz = pz - c.z, hd = Math.hypot(dx, dz), qy = clamp(py, c.y0, c.y1);
          const qh = Math.min(hd, c.r), qx = hd > 1e-6 ? c.x + dx / hd * qh : c.x, qz = hd > 1e-6 ? c.z + dz / hd * qh : c.z;
          const ex = px - qx, ey = py - qy, ez = pz - qz, d2 = ex * ex + ey * ey + ez * ez;
          if (d2 > 1e-10) { if (d2 < r * r) { const d = Math.sqrt(d2); depth = r - d; nx = ex / d; ny = ey / d; nz = ez / d; } }
          else { depth = r; nx = hd > 1e-6 ? dx / hd : 1; ny = 0; nz = hd > 1e-6 ? dz / hd : 0; }
        }
        if (depth > best) { best = depth; out.nx = nx; out.ny = ny; out.nz = nz; out.kind = 1; }
      }
      if (W.custom) {
        _cu.nx = 0; _cu.ny = 1; _cu.nz = 0;
        const d = W.custom(px, py, pz, r, _cu);
        if (d > best) { best = d; out.nx = _cu.nx; out.ny = _cu.ny; out.nz = _cu.nz; out.kind = 1; }
      }
      return best;
    };

    W.ray = (ox, oy, oz, dx, dy, dz, maxD, step) => {
      const coarse = Math.max(step || 1, 1.5);
      let prevD = 0;
      for (let d = coarse; ; d += coarse) {
        const curD = d > maxD ? maxD : d;
        const x = ox + dx * curD, y = oy + dy * curD, z = oz + dz * curD;
        if (W.topAt(x, z, Infinity) > y) {
          let lo = prevD, hi = curD;
          for (let it = 0; it < 3; it++) {
            const mid = (lo + hi) * 0.5;
            if (W.topAt(ox + dx * mid, oz + dz * mid, Infinity) > oy + dy * mid) hi = mid;
            else lo = mid;
          }
          return (lo + hi) * 0.5;
        }
        if (curD >= maxD) break;
        prevD = curD;
      }
      return -1;
    };

    W.windAt = (x, y, z, t, out) => {
      const c = W.wind;
      if (!c.enabled) { out[0] = 0; out[1] = 0; out[2] = 0; return out; }
      if (W.getWind && !c.override) {
        const w = W.getWind(x, y, z, t);
        out[0] = w[0] || 0; out[1] = w[1] || 0; out[2] = w[2] || 0;
        return out;
      }
      if (c.speed <= 0.01) { out[0] = 0; out[1] = 0; out[2] = 0; return out; }
      const d0 = c.dirFrom * DEG;
      const gx = x * 0.0035, gz = z * 0.0035;
      const g1 = n1d(t * 0.22 + gx + gz * 1.3, 1);
      const g2 = n1d(t * 0.85 + gx * 2.1 - gz, 2);
      const g3 = n1d(t * 2.3 + gz * 3.1, 3);
      const amp = Math.max(0, 1 + c.gust * (0.55 * g1 + 0.3 * g2 + 0.15 * g3));
      const alt = 1 + clamp(y / 250, 0, 0.7);
      const dir = d0 + 0.28 * c.gust * g1;
      const sp = c.speed * amp * alt;
      out[0] = -Math.sin(dir) * sp;
      out[2] = Math.cos(dir) * sp;
      out[1] = 0.25 * c.gust * c.speed * 0.15 * g2;
      if (c.ridgeLift !== false && c.speed > 0.2) {
        const n = W.normal(x, z, _n), agl = y - W.height(x, z);
        const into = -(out[0] * n[0] + out[2] * n[2]);
        if (into > 0 && n[1] < 0.98) out[1] += into * 0.9 * Math.exp(-Math.max(agl, 0) / 45);
      }
      return out;
    };

    W.buildMesh = function () {
      const b = B || { minX: -width / 2, maxX: width / 2, minZ: -depth / 2, maxZ: depth / 2 };
      const nx = heights ? Nx : clamp(Math.round(width / Math.max(W.cell, 2)), 48, 360) + 1;
      const nz = heights ? Ny : clamp(Math.round(depth / Math.max(W.cell, 2)), 48, 360) + 1;
      const cx = (b.maxX - b.minX) / (nx - 1), cz = (b.maxZ - b.minZ) / (nz - 1);
      const H = heights || new Float32Array(nx * nz);
      if (!heights) {
        hMin = 1e9; hMax = -1e9;
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
          const h = W.height(b.minX + i * cx, b.minZ + j * cz);
          H[j * nx + i] = h;
          if (h < hMin) hMin = h;
          if (h > hMax) hMax = h;
        }
        W.minH = hMin; W.maxH = hMax;
      }
      const V = new Float32Array(nx * nz * 9);
      const relSpan = Math.max(1, hMax - hMin), wy = waterY != null ? waterY : hMin - 1e3;
      const col = src.colors || null;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, o = k * 9;
        const x = b.minX + i * cx, z = b.minZ + j * cz, y = H[k];
        const hl = H[j * nx + Math.max(i - 1, 0)], hr = H[j * nx + Math.min(i + 1, nx - 1)];
        const hu = H[Math.max(j - 1, 0) * nx + i], hd = H[Math.min(j + 1, nz - 1) * nx + i];
        const gx = (hr - hl) / (cx * (i > 0 && i < nx - 1 ? 2 : 1)), gz = (hd - hu) / (cz * (j > 0 && j < nz - 1 ? 2 : 1));
        const l = Math.hypot(gx, 1, gz), nrmX = -gx / l, nrmY = 1 / l, nrmZ = -gz / l;
        V[o] = x; V[o + 1] = y; V[o + 2] = z; V[o + 3] = nrmX; V[o + 4] = nrmY; V[o + 5] = nrmZ;
        if (col && heights) {
          V[o + 6] = col[k * 3]; V[o + 7] = col[k * 3 + 1]; V[o + 8] = col[k * 3 + 2];
        } else {
          const c = defaultTerrainColor(y, 1 - nrmY, (y - hMin) / relSpan, y - wy, vnoise2(x * 0.01, z * 0.01, 3));
          V[o + 6] = c[0]; V[o + 7] = c[1]; V[o + 8] = c[2];
        }
      }
      const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
      let p = 0;
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b0 = a + 1, c0 = a + nx, d0 = c0 + 1;
        idx[p++] = a; idx[p++] = c0; idx[p++] = b0; idx[p++] = b0; idx[p++] = c0; idx[p++] = d0;
      }
      return { V, idx };
    };
    return W;
  }

  // ===========================================================================
  // 2. ПТИЦА И ПРУЖИННО-ДЕМПФИРОВАННЫЙ АНИМАТОР
  // ===========================================================================
  function getCore(opts) {
    if (opts && opts.core) return opts.core;
    const BE = WM.birdEditor;
    if (BE && BE.core) return BE.core;
    if (BE && BE.createBirdCore) return (BE.core = BE.createBirdCore());
    return null;
  }
  function loadBirdCore(src, cb) {
    const k = getCore();
    if (k) return cb(null, k);
    const s = document.createElement('script');
    s.src = src || 'js/birdEditor.js';
    s.async = true;
    s.onload = () => {
      const core = getCore();
      cb(core ? null : new Error('birdEditor.js загружен, но WM.birdEditor.core не найден'), core);
    };
    s.onerror = () => cb(new Error('Не удалось загрузить ' + s.src));
    document.head.appendChild(s);
  }

  const CUSTOM_KEY = 'wm_custom_bird_presets';
  function listBirds() {
    const out = [], BE = WM.birdEditor, S3 = WM.slice3d;
    try {
      const cat = (S3 && S3.getRawActiveBirdCatalog) ? S3.getRawActiveBirdCatalog() : [];
      cat.forEach((r, i) => out.push({ id: 'slot:' + i, group: '🐦 Птицы на карте', name: `#${i + 1}. ${r.name || 'Птица'}`, get: () => r }));
    } catch (e) {}
    try {
      const c = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '{}');
      Object.keys(c).forEach(k => out.push({ id: 'cust:' + k, group: '💾 Мои сохранённые', name: c[k].name || k, get: () => c[k] }));
    } catch (e) {}
    if (BE && BE.presets) {
      (BE.presetOrder || Object.keys(BE.presets)).forEach(k => {
        try { out.push({ id: 'def:' + k, group: '📦 Заготовки', name: BE.presets[k]().name || k, get: () => BE.presets[k]() }); } catch (e) {}
      });
    }
    return out;
  }
  function resolveRecipeEntry(src) {
    if (src && typeof src === 'object') return { id: null, recipe: src };
    const id = String(src || ''), list = listBirds();
    let f = list.find(b => b.id === id);
    if (!f && !id.includes(':')) f = list.find(b => b.id === 'def:' + id);
    if (f) return { id: f.id, recipe: f.get() };
    if (WM.birdEditor && typeof WM.birdEditor.getRecipe === 'function' && !src) {
      try { const r = WM.birdEditor.getRecipe(); if (r && r.body) return { id: '__cur', recipe: r }; } catch (e) {}
    }
    return list.length ? { id: list[0].id, recipe: list[0].get() } : null;
  }
  function resolveRecipe(src) {
    const e = resolveRecipeEntry(src);
    return e ? e.recipe : null;
  }

  function loadBird(Core, recipe, opts) {
    const lod = opts.lod != null ? opts.lod : (isTouchDevice() ? 1 : 0);
    const bird = Core.build(recipe, lod), R = bird.R;
    const mPerUnit = R.size / (R.body.len || 1);
    const sizeMulFactor = (typeof opts.sizeMul === 'number' && opts.scale === 'auto') ? (opts.sizeMul / 6) : 1;
    const scale = typeof opts.scale === 'number' ? opts.scale : clamp(1.5 / R.size, 1, 12) * sizeMulFactor;
    const U = mPerUnit * scale;
    const Cc = bird.bodyHull.Cc.slice();
    const fs = (bird.bones[bird.boneIdx.head].pivot[2] - bird.bones[bird.boneIdx.tail].pivot[2]) >= 0 ? 1 : -1;
    const out = new Float32Array(bird.count * 9);

    const view = Object.assign({}, bird);
    view.R = Object.assign({}, R);
    view.R.anim = Object.assign({}, R.anim, {
      speed: 1,
      fly: Object.assign({}, R.anim.fly, { height: 0, speed: 1 }),
      glide: Object.assign({}, R.anim.glide, { height: 0, speed: 1 })
    });
    const bbox = (pose, filt) => {
      Core.skin(bird, pose, out, 1);
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (let i = 0; i < bird.count; i++) {
        const o = i * 9;
        for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], out[o + k]); mx[k] = Math.max(mx[k], out[o + k]); }
        if (filt && filt(out[o], out[o + 1], out[o + 2])) { sx += out[o]; sy += out[o + 1]; sz += out[o + 2]; cnt++; }
      }
      return { mn, mx, c: cnt ? [sx / cnt, sy / cnt, sz / cnt] : null };
    };
    const pPerch = bbox(Core.evalPose(view, 'perch', 0));
    const pGl0 = bbox(Core.evalPose(view, 'glide', 0));
    const halfSpan = Math.max(-pGl0.mn[0], pGl0.mx[0]);
    const pGl = bbox(Core.evalPose(view, 'glide', 0), x => Math.abs(x) > halfSpan * 0.9);
    const lenUnits = (pGl0.mx[2] - pGl0.mn[2]) > 0 ? (pGl0.mx[2] - pGl0.mn[2]) : R.body.len;
    const hC = (Cc[1] - pPerch.mn[1]) * U;
    const lenM = Math.max(lenUnits * U, 0.2);
    const rb = Math.min(0.24 * bird.bodyHull.L * U, hC * 0.9);
    const tipY = pGl.c ? pGl.c[1] - Cc[1] : 0, tipZ = pGl.c ? pGl.c[2] - Cc[2] : 0;
    const samples = [
      { x: 0, y: 0, z: 0, r: rb },
      { x: 0, y: 0, z: (pGl0.mx[2] * 0.8 - Cc[2]) * U * fs, r: rb * 0.6 },
      { x: 0, y: 0, z: (pGl0.mn[2] * 0.85 - Cc[2]) * U * fs, r: rb * 0.45 },
      { x: halfSpan * 0.97 * U, y: tipY * U, z: fs * tipZ * U, r: Math.max(rb * 0.3, 0.05 * halfSpan * U) },
      { x: -halfSpan * 0.97 * U, y: tipY * U, z: fs * tipZ * U, r: Math.max(rb * 0.3, 0.05 * halfSpan * U) },
      { x: halfSpan * 0.55 * U, y: tipY * 0.5 * U, z: fs * tipZ * 0.5 * U, r: rb * 0.5 },
      { x: -halfSpan * 0.55 * U, y: tipY * 0.5 * U, z: fs * tipZ * 0.5 * U, r: rb * 0.5 }
    ];
    let boundR = rb;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const d = Math.hypot(s.x, s.y, s.z) + s.r;
      if (d > boundR) boundR = d;
    }
    bird.PART = null;
    return { Core, recipe, bird, R, view, U, Cc, fs, hC, lenM, rb, halfSpan: halfSpan * U, boundR, samples, mPerUnit, scale, lod, name: R.name || 'Птица' };
  }

  function blendPoses(list) {
    if (list.length === 1) return list[0].p;
    const keys = {};
    let sw = 0;
    for (const e of list) {
      sw += e.w;
      for (const n in e.p) {
        const o = keys[n] || (keys[n] = {});
        for (const k in e.p[n]) o[k] = 1;
      }
    }
    const out = {};
    for (const n in keys) {
      const dst = out[n] = {};
      for (const k in keys[n]) {
        const d = (k === 'sx' || k === 'sy' || k === 'sz') ? 1 : 0;
        let v = 0;
        for (const e of list) {
          const q = e.p[n];
          v += (q && q[k] != null ? q[k] : d) * e.w;
        }
        dst[k] = v / sw;
      }
    }
    return out;
  }

  function createAnimator(G, opts) {
    const Core = G.Core, bird = G.bird, R = G.R, A0 = R.anim, view = G.view;
    const fly0 = A0.fly, glide0 = A0.glide, pFly = view.R.anim.fly, pGlide = view.R.anim.glide;
    const nT = bird.tailCount;
    const man = Core.defaultManualPose(R);
    Object.assign(man, { fold: opts.diveFold != null ? opts.diveFold : 0.62, bodyPitch: R.body.tilt, neckPitch: 0, headPitch: -R.body.tilt, legsTuck: 1, tailSpread: 0, tailPitch: 0, antiClip: false, clipMargin: 0.012 });

    const tips = [], fans = [], tails = [], plumbs = [];
    bird.bones.forEach(b => {
      const n = tips.length + fans.length + tails.length + plumbs.length;
      const mk = extra => Object.assign({ n: b.name, ph: hash1(n * 2.3 + 1) * TAU, w: 5 + 8 * hash1(n * 4.1 + 2), x: 0, v: 0 }, extra);
      if (b.flex != null) tips.push(mk({ k: b.flex }));
      else if (b.fan != null) fans.push(mk({ sd: b.sd || 1 }));
      else if (/^tail\d+$/.test(b.name)) {
        const i = tails.length;
        tails.push(mk({ s: nT <= 1 ? 0 : (i - (nT - 1) / 2) / ((nT - 1) / 2) }));
      } else if (b.plum != null) {
        plumbs.push(mk({ u: b.plum.u, v: b.plum.v, cat: b.plum.cat, x2: 0, v2: 0 }));
      }
    });
    const A = {
      cyc: 0, tG: Math.random() * 10, tP: Math.random() * 10, hop: 0, step: 0,
      wF: 0, wG: 1, wD: 0, wP: 0, tailX: 0, tailY: 0, tailVX: 0, tailVY: 0, t: 0
    };
    const spring = (o, target, dt, k, damping) => {
      const steps = dt > 0.02 ? 2 : 1, h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const a = k * (target - o.x) - damping * o.v;
        o.v += a * h;
        o.x += o.v * h;
      }
    };
    const spring2 = (o, target, dt, k, damping) => {
      const steps = dt > 0.02 ? 2 : 1, h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const a = k * (target - o.x2) - damping * o.v2;
        o.v2 += a * h;
        o.x2 += o.v2 * h;
      }
    };
    
    A.update = function (dt, c) {
      A.t += dt;
      const f = clamp(c.flap, 0, 1.4), fc = Math.min(f, 1), fl = c.flare, tk = c.takeoff, climb = c.climb, br = c.brake;
      pFly.freq = fly0.freq * lerp(0.78, 1.32, fc) * (1 + 0.2 * fl + 0.28 * tk) * (1 + 0.15 * Math.max(0, f - 1));
      pFly.amp = fly0.amp * lerp(0.7, 1.14, fc) * (1 + 0.3 * fl + 0.3 * tk);
      pFly.up = fly0.up + 7 * fl - 3 * br;
      pFly.pitch = fly0.pitch + 32 * fl + 14 * tk + 8 * climb;
      pFly.legs = lerp(lerp(fly0.legs, -0.35, fl), 0.35, tk * (1 - fl));
      pFly.tailSpread = fly0.tailSpread + 40 * fl + 14 * br;
      pFly.tailPitch = fly0.tailPitch + 22 * fl;
      pFly.burst = fly0.burst * (1 - clamp(Math.max(fl, tk, climb, f > 0.9 ? 1 : 0), 0, 1));
      pFly.height = 0; pFly.speed = 1;
      pGlide.height = 0; pGlide.speed = 1; pGlide.tailSpread = glide0.tailSpread + 16 * br; pGlide.bank = glide0.bank * 0.4;
      A.cyc += dt * pFly.freq; A.tG += dt; A.tP += dt;

      const tg = c.ground ? [0, 0, 0, 1] : c.dive ? [0, 0, 1, 0] : c.glide ? [0, 1, 0, 0] : [1, 0, 0, 0];
      const rate = c.ground ? 6 : 5.5;
      A.wF = damp(A.wF, tg[0], rate, dt); A.wG = damp(A.wG, tg[1], rate, dt); A.wD = damp(A.wD, tg[2], rate, dt); A.wP = damp(A.wP, tg[3], rate, dt);
      if (tg[0] === 0 && A.wF < 0.025) A.wF = 0;
      if (tg[1] === 0 && A.wG < 0.025) A.wG = 0;
      if (tg[2] === 0 && A.wD < 0.025) A.wD = 0;
      if (tg[3] === 0 && A.wP < 0.025) A.wP = 0;
      const sw = A.wF + A.wG + A.wD + A.wP || 1;
      const wF = A.wF / sw, wG = A.wG / sw, wD = A.wD / sw, wP = A.wP / sw;

      const list = [];
      if (wF > 0.01) list.push({ p: Core.evalPose(view, 'fly', A.cyc / pFly.freq), w: wF });
      if (wG > 0.01) list.push({ p: Core.evalPose(view, 'glide', A.tG), w: wG });
      if (wD > 0.01) list.push({ p: Core.evalPose(view, 'pose', 0, man), w: wD });
      if (wP > 0.01) list.push({ p: Core.evalPose(view, 'perch', A.tP), w: wP });
      if (!list.length) list.push({ p: Core.evalPose(view, 'glide', A.tG), w: 1 });
      const pose = blendPoses(list);
      const g = n => pose[n] || (pose[n] = {});
      const add = (n, k, v) => { const o = g(n); o[k] = (o[k] || 0) + v; };

      const turn = clamp(c.roll, -1.2, 1.2), airW = 1 - wP;
      add('head', 'rz', -0.5 * turn * airW);
      add('head', 'ry', -0.35 * turn * airW);
      add('neck0', 'ry', -0.1 * turn * airW);

      if (wP > 0.02) {
        const wk = c.walk;
        A.step += dt * (4.5 + 3.5 * c.run) * (wk > 0.02 ? 1 : 0);
        A.hop = damp(A.hop, wk, 8, dt);
        const hp = Math.abs(Math.sin(A.step)) * A.hop * wP;
        g('root').ty = (g('root').ty || 0) + hp * 0.11;
        add('root', 'rx', 0.07 * A.hop * wP);
        const sl = Math.sin(A.step) * A.hop * wP;
        add('legL', 'rx', 0.55 * sl); add('legR', 'rx', -0.55 * sl);
        add('footL', 'rx', -0.3 * sl); add('footR', 'rx', 0.3 * sl);
        add('tail', 'rx', 0.12 * Math.sin(A.step * 2) * A.hop * wP);
      }

      const e = c.air;
      const V0 = c.V0, q = clamp((e[0] * e[0] + e[1] * e[1] + e[2] * e[2]) / (V0 * V0), 0, 2.5);
      const fold = clamp(wP * 0.7 + wD * 0.55, 0, 1);
      const turb = clamp(c.turb, 0, 2);
      const gustAmp = (0.035 + 0.14 * turb + 0.05 * Math.min(q, 2)) * (1 - 0.5 * fold);
      const lift = clamp(e[1] * 0.045, -0.5, 0.9), baseLoad = 0.10 * Math.min(q, 1.5) * (1 - fold);
      const side = clamp(e[0] * 0.03, -0.3, 0.3);
      const t = A.t;
      for (let i = 0; i < tips.length; i++) {
        const o = tips[i];
        const fl2 = Math.sin(TAU * o.w * 0.35 * t + o.ph) + 0.5 * Math.sin(TAU * o.w * 0.83 * t + o.ph * 1.7);
        const target = (baseLoad + lift) * o.k + gustAmp * o.k * fl2;
        spring(o, target, dt, 140, 2 * Math.sqrt(140) * 0.3);
        const p = g(o.n); p.ra = (p.ra || 0) + o.x;
      }
      for (let i = 0; i < fans.length; i++) {
        const o = fans[i];
        const target = (side * 0.5 + 0.04 * gustAmp * 10 * Math.sin(TAU * o.w * 0.3 * t + o.ph)) * (1 - 0.4 * fold);
        spring(o, target, dt, 90, 2 * Math.sqrt(90) * 0.35);
        const p = g(o.n); p.ry = (p.ry || 0) + o.x;
      }
      for (let i = 0; i < tails.length; i++) {
        const o = tails[i];
        const target = gustAmp * 1.6 * Math.sin(TAU * o.w * 0.28 * t + o.ph) + 0.18 * o.s * Math.min(q, 1.2) * 0.4;
        spring(o, target, dt, 110, 2 * Math.sqrt(110) * 0.3);
        const p = g('tail' + i); p.ra = (p.ra || 0) + o.x;
      }
      spring({ get x() { return A.tailX; }, set x(v) { A.tailX = v; }, get v() { return A.tailVX; }, set v(v) { A.tailVX = v; } }, clamp(e[1] * 0.04, -0.4, 0.5) + 0.03 * turb * Math.sin(TAU * 1.7 * t), dt, 60, 9);
      spring({ get x() { return A.tailY; }, set x(v) { A.tailY = v; }, get v() { return A.tailVY; }, set v(v) { A.tailVY = v; } }, -clamp(e[0] * 0.03, -0.35, 0.35) + 0.03 * turb * Math.sin(TAU * 1.3 * t + 1), dt, 60, 9);
      add('tail', 'rx', A.tailX);
      add('tail', 'ry', A.tailY);
      if (plumbs.length) {
        const Pl = R.plumage || {}, Lp = R.legPlumage || Pl;
        const flowSpd = 0.5 + 1.4 * Math.sqrt(q) + 0.5 * turb;
        const baseAir = -0.08 * Math.min(q, 1.8) + 0.24 * fl + 0.06 * br;
        const wakePh0 = TAU * A.cyc;
        for (let i = 0; i < plumbs.length; i++) {
          const o = plumbs[i];
          const srcP = o.cat === 'leg' ? Lp : Pl;
          const plFlut = srcP.flutter != null ? srcP.flutter : 1;
          const plWave = srcP.wave != null ? srcP.wave : 1;
          const plPuff = srcP.puff != null ? srcP.puff : 0;
          const plFlex = srcP.flex != null ? srcP.flex : 1;
          const baseRest = plPuff * (20 * DEG) + 0.06 * A.hop;
          const baseAngle = lerp(baseAir, baseRest, wP);
          const waveAmp = (0.025 + 0.13 * Math.min(q, 1.6) + 0.12 * turb) * plFlut;
          const gustAmpP = (0.015 + 0.085 * Math.min(q, 1.8) + 0.10 * turb) * plFlut;
          const swayAmpP = (0.025 + 0.085 * Math.min(q, 1.6) + 0.09 * turb) * plFlut;
          const wakeAmp = wF * (0.10 + 0.07 * fc) * plWave;

          const travelPh = t * (4.2 * flowSpd) - (1 - o.u) * 5.2 + o.ph * 0.45;
          const wave = (Math.sin(travelPh) + 0.45 * Math.sin(travelPh * 1.9 + o.ph)) * waveAmp;
          const wake = wakeAmp * Math.sin(wakePh0 - (1 - o.u) * 2.8 + o.ph * 0.3);
          const gustP = gustAmpP * (Math.sin(TAU * o.w * 0.44 * t + o.ph) + 0.5 * Math.sin(TAU * o.w * 0.93 * t + o.ph * 1.7));
          const targetLift = (baseAngle + wave + wake + gustP) * plFlex;
          const targetSway = (side * 0.45 + swayAmpP * Math.sin(travelPh * 0.95 + o.ph * 1.3)) * plFlex;
          spring(o, targetLift, dt, 130, 2 * Math.sqrt(130) * 0.28);
          spring2(o, targetSway, dt, 95, 2 * Math.sqrt(95) * 0.34);
          const p = g(o.n);
          p.ra = o.x;
          p.rb = o.x2;
        }
      }
      return pose;
    };
    return A;
  }

  // ===========================================================================
  // 3. ФИЗИКА ПОЛЁТА (без ударов/отскоков, с плавной и автоматической посадкой)
  // ===========================================================================
  function createSim(world, geo, V0) {
    const S = {
      t: 0, pos: [0, 100, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, speed: V0, state: 'fly',
      flap: 0.55, flapCmd: 0.55, glideLock: false, glideNow: false, flare: 0, brake: 0, climb: 0, takeoffT: 0, landReq: false,
      agl: 100, hAgl: 100, slide: [0, 0], walk: 0, run: 0, boost: 0, wind: [0, 0, 0], windSpeed: 0, rel: [0, 0, 0],
      touching: false, mode: 'flying', msg: '', msgT: 0, yawRate: 0, outside: false, outsideRoll: 0, pitchVis: 0,
      landSpot: null
    };
    const F = [0, 0, 1], Uu = [0, 1, 0], L = [1, 0, 0], MX = [1, 0, 0], MY = [0, 1, 0], MZ = [0, 0, 1];
    const hit = { nx: 0, ny: 1, nz: 0, kind: 0 }, nTmp = [0, 1, 0];
    const gE = 5 * (V0 / 14), Athr = 3.9 * (V0 / 14), cD = 0.6 * Athr / (V0 * V0), Vs = 0.42 * V0;
    const lenM = geo.lenM, hC = geo.hC, fs = geo.fs, samples = geo.samples;
    const boundR = geo.boundR || (Math.max(geo.halfSpan, lenM * 0.6) + geo.rb);
    const jump = 5.5 * (V0 / 14);
    // Запас для поиска опоры: птица могла чуть утонуть в плоскости скалы
    const supTol = Math.max(0.6 * hC, 0.35 * lenM);

    // Устойчивая проверка «можно ли сесть»: одна фасетная нормаль на шумной скале врёт,
    // поэтому дополнительно смотрим уклон по площадке вокруг лап
    function flatEnough(x, z, sup) {
      world.normal(x, z, nTmp);
      if (nTmp[1] > 0.72) return true;
      const e = Math.max(geo.rb * 1.2, 0.3 * lenM), ref = sup + 0.6 * lenM;
      const gx = (world.topAt(x + e, z, ref) - world.topAt(x - e, z, ref)) / (2 * e);
      const gz = (world.topAt(x, z + e, ref) - world.topAt(x, z - e, ref)) / (2 * e);
      return 1 / Math.sqrt(1 + gx * gx + gz * gz) > 0.72;
    }
    S.V0 = V0;

    function orient() {
      S.pitchVis = S.pitch + S.flare * 10 * DEG;
      basis(S.yaw, S.pitchVis, S.roll, F, Uu, L);
      MX[0] = L[0] * fs; MX[1] = L[1] * fs; MX[2] = L[2] * fs;
      MY[0] = Uu[0]; MY[1] = Uu[1]; MY[2] = Uu[2];
      MZ[0] = F[0] * fs; MZ[1] = F[1] * fs; MZ[2] = F[2] * fs;
    }
    const say = (m, d) => { S.msg = m; S.msgT = d || 2.0; };

    function pickSpot() {
      const sup = world.topAt(S.pos[0], S.pos[2], Infinity);
      const agl = Math.max(0, S.pos[1] - sup);
      const dmin = clamp(Math.max(8 * lenM, agl * 2.2), 10, 180);
      const probeR = Math.max(geo.rb * 1.25, lenM * 0.45);
      const edgeD = Math.max(geo.rb * 1.3, 0.45);
      let best = null, bs = 1e9;
      for (const da of [0, -0.28, 0.28, -0.6, 0.6, -1.0, 1.0]) {
        for (const k of [0.65, 1, 1.5, 2.2]) {
          const ang = S.yaw + da, dd = dmin * k;
          const x = S.pos[0] + Math.sin(ang) * dd, z = S.pos[2] + Math.cos(ang) * dd;
          if (!world.inside(x, z, 20)) continue;
          const y = world.topAt(x, z, Infinity);
          world.normal(x, z, nTmp);
          const drop = Math.max(
            y - world.topAt(x + edgeD, z, Infinity),
            y - world.topAt(x - edgeD, z, Infinity),
            y - world.topAt(x, z + edgeD, Infinity),
            y - world.topAt(x, z - edgeD, Infinity)
          );
          const tooNarrow = drop > 0.75 * lenM;
          const badSurface = !world.canLand(x, z) || !flatEnough(x, z, y) || tooNarrow;
          const blocked = world.hasColliderNear(x, y + hC + probeR + 0.08, z, probeR);
          const score = (1 - nTmp[1]) * 80 + (badSurface ? 200 : 0) + (blocked ? 150 : 0) + Math.abs(da) * 12 + k * 2;
          if (score < bs) { bs = score; best = { tx: x, tz: z, ty: y, ok: !badSurface && !blocked }; }
        }
      }
      return best && best.ok ? best : null;
    }

    S.place = function (x, z, alt, yaw, landed) {
      S.pos[0] = x; S.pos[2] = z; S.yaw = yaw || 0; S.pitch = 0; S.roll = 0; S.vel = [0, 0, 0];
      S.flare = 0; S.slide = [0, 0]; S.landSpot = null;
      const sup = world.topAt(x, z, Infinity);
      if (landed) {
        S.state = 'ground'; S.pos[1] = sup + hC; S.speed = 0;
      } else {
        S.state = 'fly'; S.pos[1] = Math.max(alt != null ? alt : sup + 50, sup + 6 * lenM);
        S.speed = V0; S.vel = [Math.sin(S.yaw) * V0, 0, Math.cos(S.yaw) * V0];
      }
      orient();
    };

    S.requestLand = function () {
      if (S.state === 'ground') return S.takeoff();
      if (S.state === 'landing') { S.state = 'fly'; S.landSpot = null; say('Заход отменён'); return; }
      if (S.state === 'fly') {
        S.state = 'landing';
        S.landSpot = pickSpot();
        say('Заход на посадку');
      }
    };
    S.takeoff = function () {
      if (S.state !== 'ground') return;
      orient();
      S.state = 'takeoff'; S.takeoffT = 0; S.pitch = 20 * DEG; S.roll = 0; S.speed = 0.45 * V0;
      S.landSpot = null;
      basis(S.yaw, S.pitch, 0, F, Uu, L);
      S.vel = [F[0] * S.speed, jump + F[1] * S.speed, F[2] * S.speed];
      S.pos[1] += 0.05 * lenM; S.slide = [0, 0];
      say('Взлёт');
    };
    S.toggleGlide = function () { S.glideLock = !S.glideLock; say(S.glideLock ? 'Парение' : 'Взмахи'); };

    function enterGround() {
      const slideMax = (S.state === 'landing' ? 0.25 : 0.6) * V0;
      S.state = 'ground';
      S.slide[0] = clamp(S.vel[0], -slideMax, slideMax);
      S.slide[1] = clamp(S.vel[2], -slideMax, slideMax);
      S.vel = [0, 0, 0]; S.speed = 0; S.flare = 0; S.boost = 0; S.landSpot = null;
      say('Приземление', 1.5);
    }

    // Мягкие 7-сферные коллизии без отскоков/ударов
    function collide() {
      const hC0 = world.topAt(S.pos[0], S.pos[2], Infinity);
      if (S.pos[1] - hC0 > Math.max(boundR * 3.0, geo.halfSpan * 3.0, 5.0) &&
          !world.hasColliderNear(S.pos[0], S.pos[1], S.pos[2], boundR + 0.25)) {
        return false;
      }
      let any = false;
      for (let it = 0; it < 2; it++) {
        orient(); let moved = false;
        for (let i = 0; i < samples.length; i++) {
          const s = samples[i];
          const px = S.pos[0] + MX[0] * s.x + MY[0] * s.y + MZ[0] * s.z;
          const py = S.pos[1] + MX[1] * s.x + MY[1] * s.y + MZ[1] * s.z;
          const pz = S.pos[2] + MX[2] * s.x + MY[2] * s.y + MZ[2] * s.z;
          const d = world.collideSphere(px, py, pz, s.r, hit);
          if (d > 0) {
            const dd = Math.min(d, s.r * 1.5);
            S.pos[0] += hit.nx * dd; S.pos[1] += hit.ny * dd; S.pos[2] += hit.nz * dd;
            const vn = S.vel[0] * hit.nx + S.vel[1] * hit.ny + S.vel[2] * hit.nz;
            if (vn < 0) {
              S.vel[0] -= hit.nx * vn;
              S.vel[1] -= hit.ny * vn;
              S.vel[2] -= hit.nz * vn;
            }
            if (hit.ny > 0.45) { S.touching = true; nTmp[0] = hit.nx; nTmp[1] = hit.ny; nTmp[2] = hit.nz; }
            any = true; moved = true;
          }
        }
        if (!moved) break;
      }
      return any;
    }

    function stepAir(dt, inp) {
      const landing = S.state === 'landing', takeoff = S.state === 'takeoff';
      let sup = world.topAt(S.pos[0], S.pos[2], S.pos[1] + supTol)
      S.agl = S.pos[1] - sup;
      S.hAgl = S.agl - hC;
      const s = S.speed;
      if (takeoff) S.takeoffT += dt;

      let rollCmd = clamp(inp.aimX + inp.turn, -1, 1);
      let pitchCmd = clamp(inp.aimY + inp.pitchKey, -1, 1);
      if (inp.dive) pitchCmd = Math.min(pitchCmd, 0) - 0.8;
      else if (inp.flap && !takeoff) pitchCmd += 0.35;

      let maxRoll = 62 * DEG, pitchTarget = null, flareNow = 0, sTarget = 0;

      if (landing) {
        const flareH = Math.max(3.2 * (V0 / 14), 2.4 * lenM);
        flareNow = sstep(flareH * 1.9, flareH * 0.45, S.hAgl);
        sTarget = lerp(0.28 * V0, 0.72 * V0, sstep(flareH * 1.5, 24 * (V0 / 14), S.hAgl));
        const vd = -clamp(S.hAgl * 0.55, 0.65, 0.55 * V0) * (1 - 0.55 * flareNow) - 0.3 * flareNow;
        pitchTarget = Math.asin(clamp(vd / Math.max(s, 2), -0.75, 0.75));
        maxRoll = lerp(22, 60, sstep(3, 25, S.hAgl)) * DEG;
        pitchCmd = 0;
        // Если пилот не рулит сам, плавно ведём к выбранной ровной площадке
        if (S.landSpot && Math.abs(rollCmd) < 0.08 && Math.abs(inp.turn) < 0.05) {
          const dx = S.landSpot.tx - S.pos[0], dz = S.landSpot.tz - S.pos[2];
          if (dx * dx + dz * dz > 9 * lenM * lenM) {
            const err = wrapPi(Math.atan2(dx, dz) - S.yaw);
            rollCmd = clamp(err * 1.2, -0.75, 0.75);
          }
        } else if (Math.abs(rollCmd) >= 0.08) {
          S.landSpot = null;
        }
        if (!world.canLand(S.pos[0], S.pos[2]) && S.hAgl < flareH * 1.2) {
          S.state = 'fly'; S.landSpot = null; S.vel[1] = Math.max(S.vel[1], 3.2);
          say('Здесь не сесть — уходим на второй круг', 2.8);
        }
      } else if (!takeoff && !inp.flap && !inp.dive && S.hAgl < 1.6 * lenM && S.vel[1] < 0 && inp.thrust < 0.48) {
        // Лёгкое автоматическое предвыравнивание перед быстрым касанием ровной поверхности
        world.normal(S.pos[0], S.pos[2], nTmp);
        if (nTmp[1] > 0.72 && world.canLand(S.pos[0], S.pos[2])) {
          flareNow = sstep(1.6 * lenM, 0.15 * lenM, S.hAgl) * 0.45;
        }
      }
      S.flare = damp(S.flare, flareNow, 6, dt);

      S.boost = !landing && !inp.dive && inp.boost ? 1 : 0;
      let f;
      if (takeoff) f = 1.35 - 0.4 * sstep(0.6, 1.6, S.takeoffT);
      else if (landing) f = Math.max(clamp(0.4 + (sTarget - s) * 0.15, 0.05, 1), 0.9 * S.flare);
      else {
        f = lerp(0.1, 1.0, inp.thrust);
        if (inp.flap || S.boost) f = Math.max(f, 1) + (S.boost ? 0.35 : 0.25);
        if (S.glideLock && !S.boost) f = 0;
        else {
          if (S.pitch < -10 * DEG && !inp.flap && !S.boost && inp.thrust <= 0.55) f *= clamp(1 - (-S.pitch - 10 * DEG) / (15 * DEG), 0, 1);
          if (S.pitch > 12 * DEG) f = Math.max(f, 0.8);
        }
        if (inp.dive) f = 0;
      }
      S.flapCmd = f;
      S.flap = damp(S.flap, f, 5, dt);
      S.glideNow = S.glideNow ? S.flap < 0.26 : S.flap < 0.16;
      S.brake = damp(S.brake, (inp.thrust < 0.25 && !landing ? 1 : 0) + (landing ? 0.5 + 0.5 * S.flare : 0), 4, dt);
      S.climb = damp(S.climb, clamp(S.pitch / (25 * DEG), 0, 1), 3, dt);

      const VsE = lerp(Vs, 0.3 * V0, S.flare);
      if (pitchTarget != null) S.pitch = damp(S.pitch, pitchTarget, 2.8, dt);
      else if (takeoff) S.pitch = damp(S.pitch, 22 * DEG - 12 * DEG * sstep(0.6, 1.6, S.takeoffT), 3, dt);
      else {
        const spdK = clamp(s / (0.5 * V0), 0.3, 1);
        let rate = pitchCmd * 75 * DEG * spdK;
        if (Math.abs(pitchCmd) < 0.06) rate = -S.pitch * 0.7 * clamp(1 - Math.abs(S.pitch) / (80 * DEG), 0.2, 1);
        S.pitch += rate * dt;
        const maxUp = lerp(10 * DEG, 70 * DEG, sstep(0.45 * V0, 0.9 * V0, s));
        S.pitch = clamp(S.pitch, -88 * DEG, maxUp + (inp.flap ? 8 * DEG : 0));
        if (s < VsE && pitchCmd < 0.3) S.pitch -= (VsE - s) / VsE * 45 * DEG * dt;
      }
      const ceil = world.maxAlt;
      if (S.pos[1] > ceil - 60) S.pitch = Math.min(S.pitch, Math.max(-10 * DEG, (ceil - S.pos[1]) / 60 * 10 * DEG));

      const rollTarget = clamp(rollCmd, -1, 1) * maxRoll;
      S.roll = damp(S.roll, S.outside ? S.outsideRoll : rollTarget, 5, dt);
      let yr = -(9.8 / Math.max(s, 0.4 * V0)) * Math.tan(clamp(S.roll, -70 * DEG, 70 * DEG)) * 0.8;
      yr = clamp(yr, -110 * DEG, 110 * DEG);
      S.yawRate = damp(S.yawRate, yr, 10, dt);
      S.yaw += S.yawRate * dt;

      // Плавный разворот от краёв карты (из варианта 1)
      const B = world.bounds;
      S.outside = false;
      if (B) {
        const mx = (B.maxX - B.minX) * 0.02, mz = (B.maxZ - B.minZ) * 0.02;
        if (S.pos[0] < B.minX + mx || S.pos[0] > B.maxX - mx || S.pos[2] < B.minZ + mz || S.pos[2] > B.maxZ - mz) {
          const cx = (B.minX + B.maxX) / 2 - S.pos[0], cz = (B.minZ + B.maxZ) / 2 - S.pos[2];
          const d = wrapPi(Math.atan2(cx, cz) - S.yaw);
          S.yaw += clamp(d, -1, 1) * 1.1 * dt;
          S.outside = true;
          S.outsideRoll = -clamp(d, -1, 1) * 35 * DEG;
          say('Край карты', 1.2);
        }
      }

      const dragMul = 1 + 1.4 * S.brake - 0.45 * (inp.dive ? 1 : 0);
      const A = Athr * S.flap * (takeoff ? 1.5 : 1) * (S.boost ? 1.38 : 1);
      S.speed += (A - cD * dragMul * s * s - gE * Math.sin(S.pitch)) * dt;
      S.speed = clamp(S.speed, 0.5, 3.4 * V0);

      const sinkBase = S.speed * 0.11 * (1 - sstep(0.15, 0.6, S.flap));
      const stall = Math.max(0, VsE - S.speed), sinkStall = stall * 1.8 + stall * stall * 0.2;
      const boostUp = (inp.flap || takeoff) ? (1 - clamp(S.speed / V0, 0, 1)) * 5 * (V0 / 14) * (takeoff ? 0.7 * (1 - sstep(0.3, 1.2, S.takeoffT)) + 0.3 : 1) : 0;
      const vyExtra = -sinkBase - sinkStall + boostUp;

      world.windAt(S.pos[0], S.pos[1], S.pos[2], S.t, S.wind);
      S.windSpeed = Math.hypot(S.wind[0], S.wind[2]);

      basis(S.yaw, S.pitch, S.roll, F, Uu, L);
      const tx = F[0] * S.speed, ty = F[1] * S.speed + vyExtra, tz = F[2] * S.speed;
      const k = 1 - Math.exp(-7 * dt);
      S.vel[0] += (tx - S.vel[0]) * k;
      S.vel[1] += (ty - S.vel[1]) * k;
      S.vel[2] += (tz - S.vel[2]) * k;

      const carry = 0.7;
      const vx = S.vel[0] + S.wind[0] * carry, vy = S.vel[1] + S.wind[1], vz = S.vel[2] + S.wind[2] * carry;
      const travel = Math.hypot(vx, vy, vz) * dt;
      const nx = S.pos[0] + vx * dt, ny = S.pos[1] + vy * dt, nz = S.pos[2] + vz * dt;
      const clearAlt = Math.max(boundR * 3.0, geo.halfSpan * 3.0, 5.0) + travel * 1.5;

      S.touching = false;
      if (travel * 0.5 + boundR < 20.0 &&
          Math.min(S.pos[1], ny) - Math.max(world.topAt(S.pos[0], S.pos[2], Infinity), world.topAt(nx, nz, Infinity)) > clearAlt &&
          !world.hasColliderNear((S.pos[0] + nx) * 0.5, (S.pos[1] + ny) * 0.5, (S.pos[2] + nz) * 0.5, boundR + travel * 0.5 + 0.5)) {
        S.pos[0] = nx; S.pos[1] = ny; S.pos[2] = nz;
      } else {
        const nSub = clamp(Math.ceil(travel / (0.45 * Math.max(geo.rb, 0.15))), 1, 8), h = dt / nSub;
        for (let i = 0; i < nSub; i++) {
          S.pos[0] += vx * h; S.pos[1] += vy * h; S.pos[2] += vz * h;
          collide();
        }
      }

      if (S.touching) {
        const fr = Math.exp(-1.6 * dt);
        S.vel[0] *= fr; S.vel[2] *= fr;
        const sl = Math.asin(clamp(-(nTmp[0] * Math.sin(S.yaw) + nTmp[2] * Math.cos(S.yaw)) / Math.max(nTmp[1], 0.2), -1, 1));
        S.pitch = Math.max(S.pitch, damp(S.pitch, sl, 6, dt));
        S.speed = Math.max(0.5, S.vel[0] * F[0] + S.vel[1] * F[1] + S.vel[2] * F[2]);
      }
      for (let i = 0; i < 3; i++) S.vel[i] = clamp(S.vel[i], -4 * V0, 4 * V0);

      const rx = S.wind[0] - S.vel[0], ry = S.wind[1] - S.vel[1], rz = S.wind[2] - S.vel[2];
      basis(S.yaw, S.pitch, S.roll, F, Uu, L);
      S.rel[0] = rx * L[0] + ry * L[1] + rz * L[2];
      S.rel[1] = rx * Uu[0] + ry * Uu[1] + rz * Uu[2];
      S.rel[2] = rx * F[0] + ry * F[1] + rz * F[2];

      // Посадка: плавная по F/E или быстрая автоматическая на подходящую поверхность
      sup = world.topAt(S.pos[0], S.pos[2], S.pos[1] + supTol);
      const feetH = S.pos[1] - sup - hC;
      if (!takeoff && (feetH <= 0.08 * lenM || (S.touching && feetH <= (landing ? 0.32 : 0.22) * lenM))) {
        const horiz = Math.hypot(S.vel[0], S.vel[2]);
        const ok = flatEnough(S.pos[0], S.pos[2], sup) && world.canLand(S.pos[0], S.pos[2]);
        if (window.BF_DEBUG) console.log('[bf land?]', { feetH, ny: nTmp[1], ok, horizV0: horiz / V0, flap: inp.flap, dive: inp.dive, pitchDeg: S.pitch / DEG, vyV0: S.vel[1] / V0, touching: S.touching, landing });
        if (landing && ok) {
          enterGround();
        } else if (!landing && ok && !inp.flap && !inp.dive && S.pitch > -42 * DEG && S.vel[1] > -0.75 * V0 &&
                   (horiz < 0.85 * V0 || S.touching || feetH <= 0.02 * lenM)) {
          enterGround();
        } else if (landing && !ok) {
          S.state = 'fly'; S.landSpot = null; S.vel[1] = Math.max(S.vel[1], 3.2);
          say('Здесь не сесть', 2.4);
        }
      }
      if (takeoff && (S.takeoffT > 1.6 || (S.speed > 0.75 * V0 && S.hAgl > 1.5 * lenM))) {
        S.state = 'fly';
      }
      S.landReq = S.state === 'landing';
    }

    function stepGround(dt, inp) {
      S.walk = 0; S.run = inp.boost ? 1 : 0; S.boost = 0;
      S.flare = damp(S.flare, 0, 8, dt);
      S.pitch = damp(S.pitch, 0, 5, dt); S.roll = damp(S.roll, 0, 5, dt); S.flap = damp(S.flap, 0.3, 4, dt);
      const turn = -(inp.turn * 110 + inp.aimX * 70) * DEG;
      S.yaw += turn * dt; S.yawRate = turn;
      if (S.slide[0] || S.slide[1]) {
        const k = Math.exp(-3.2 * dt);
        S.slide[0] *= k; S.slide[1] *= k;
        S.pos[0] += S.slide[0] * dt; S.pos[2] += S.slide[1] * dt;
        if (Math.hypot(S.slide[0], S.slide[1]) < 0.05) S.slide = [0, 0];
      }
      let sup = world.topAt(S.pos[0], S.pos[2], S.pos[1] + 0.5 * lenM);
      const mv = clamp(inp.walk, -1, 1);
      if (Math.abs(mv) > 0.05) {
        const spd = 0.9 * Math.sqrt(lenM) * (1 + 1.3 * S.run) * (mv < 0 ? 0.4 : 1), d = mv * spd * dt;
        const nx = S.pos[0] + Math.sin(S.yaw) * d, nz = S.pos[2] + Math.cos(S.yaw) * d;
        const ns = world.topAt(nx, nz, sup + 0.45 * lenM + 1e-3);
        if (ns - sup <= 0.45 * lenM) {
          if (ns < sup - 0.9 * lenM) {
            S.pos[0] = nx; S.pos[2] = nz; S.state = 'fly';
            S.vel = [Math.sin(S.yaw) * 2, -1, Math.cos(S.yaw) * 2]; S.speed = 2; S.pitch = 0;
            return;
          }
          S.pos[0] = nx; S.pos[2] = nz; sup = ns; S.walk = Math.abs(mv);
        } else {
          say('Не перелезть', 0.8);
        }
      }
      const targetY = sup + hC;
      if (S.pos[1] > targetY + 0.6 * lenM) { S.state = 'fly'; S.vel = [0, -1, 0]; S.speed = 2; return; }
      S.pos[1] = S.pos[1] > targetY ? Math.max(targetY, S.pos[1] - 12 * dt * lenM) : damp(S.pos[1], targetY, 18, dt);
      const e = 0.4 * lenM;
      const hf = world.topAt(S.pos[0] + Math.sin(S.yaw) * e, S.pos[2] + Math.cos(S.yaw) * e, sup + lenM) -
                 world.topAt(S.pos[0] - Math.sin(S.yaw) * e, S.pos[2] - Math.cos(S.yaw) * e, sup + lenM);
      S.pitch = damp(S.pitch, clamp(Math.atan2(hf, 2 * e) * 0.6, -0.5, 0.5), 5, dt);
      world.windAt(S.pos[0], S.pos[1], S.pos[2], S.t, S.wind);
      S.windSpeed = Math.hypot(S.wind[0], S.wind[2]);
      basis(S.yaw, 0, 0, F, Uu, L);
      S.rel[0] = S.wind[0] * L[0] + S.wind[2] * L[2];
      S.rel[1] = S.wind[1];
      S.rel[2] = S.wind[0] * F[0] + S.wind[2] * F[2];
      S.speed = 0; S.vel = [0, 0, 0]; S.touching = true;
      S.agl = S.pos[1] - sup; S.hAgl = S.agl - hC;
    }

    S.update = function (dt, inp) {
      S.t += dt;
      if (S.msgT > 0) { S.msgT -= dt; if (S.msgT <= 0) S.msg = ''; }
      if (S.state === 'ground') stepGround(dt, inp);
      else stepAir(dt, inp);

      const ground = S.state === 'ground';
      if (ground) S.mode = (S.slide[0] || S.slide[1]) ? 'skid' : S.walk > 0.05 ? (S.run ? 'run' : 'walk') : 'ground';
      else if (S.state === 'takeoff') S.mode = 'takeoff';
      else if (S.state === 'landing') S.mode = S.flare > 0.5 ? 'flare' : 'landing';
      else if (inp.dive || S.pitch < -35 * DEG) S.mode = 'dive';
      else if (S.glideNow) S.mode = S.vel[1] > 0.3 ? 'soaring' : 'gliding';
      else if (S.pitch > 14 * DEG) S.mode = 'climb';
      else if (S.boost || S.flap > 0.9) S.mode = 'sprint';
      else S.mode = 'flying';
      orient();
    };
    S.basis = () => ({ F, U: Uu, L, MX, MY, MZ });
    S.orient = orient;
    return S;
  }

  // ===========================================================================
  // 4. ЧАСТИЦЫ ВОЗДУШНОГО ПОТОКА
  // ===========================================================================
  function createStreaks(n) {
    const P = [], data = new Float32Array(n * 8), rnd = mulberry32(5);
    for (let i = 0; i < n; i++) P.push({ x: 0, y: 0, z: 0, ready: false, ph: rnd() });
    return {
      enabled: true,
      data,
      n: 0,
      update(dt, S, L, cam) {
        if (!this.enabled) { this.n = 0; return; }
        const R = 14 * L + 10;
        const relX = S.wind[0] - S.vel[0], relY = S.wind[1] - S.vel[1], relZ = S.wind[2] - S.vel[2];
        const sp = Math.hypot(relX, relY, relZ);
        if (sp < Math.max(2.0, S.V0 * 0.25)) { this.n = 0; return; }
        let c = 0;
        for (let i = 0; i < P.length; i++) {
          const p = P[i];
          const dxp = p.x - S.pos[0], dyp = p.y - S.pos[1], dzp = p.z - S.pos[2];
          if (!p.ready || dxp * dxp + dyp * dyp + dzp * dzp > R * R) {
            const a = Math.random() * TAU, b = (Math.random() - 0.45) * 1.4, r = R * (0.28 + 0.72 * Math.random());
            const fx = S.vel[0], fz = S.vel[2], fl = Math.hypot(fx, fz) || 1;
            p.x = S.pos[0] + Math.cos(a) * r * 0.78 + (fx / fl) * R * 0.4;
            p.z = S.pos[2] + Math.sin(a) * r * 0.78 + (fz / fl) * R * 0.4;
            p.y = S.pos[1] + b * r * 0.45;
            p.ready = true;
          }
          p.x += S.wind[0] * dt; p.y += S.wind[1] * dt; p.z += S.wind[2] * dt;
          const dx = p.x - cam.pos[0], dy = p.y - cam.pos[1], dz = p.z - cam.pos[2];
          const ahead = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
          if (ahead < 0.7 * L) continue;
          const dist = Math.hypot(dx, dy, dz);
          const spNorm = clamp((sp - S.V0 * 0.25) / (S.V0 * 1.2), 0, 1);
          const a = clamp(1 - dist / R, 0, 1) * spNorm * 0.55;
          if (a < 0.02) continue;
          const len = clamp(sp * 0.045, 0.08, 1.8) * (0.5 + p.ph * 0.7), k = len / sp, o = c * 8;
          data[o] = p.x; data[o + 1] = p.y; data[o + 2] = p.z; data[o + 3] = a;
          data[o + 4] = p.x - relX * k; data[o + 5] = p.y - relY * k; data[o + 6] = p.z - relZ * k; data[o + 7] = 0;
          c++;
        }
        this.n = c;
      }
    };
  }

  // ===========================================================================
  // 5. АТМОСФЕРА И РЕНДЕРЕРЫ (WebGL2: общий GPU-птица + автономный мир)
  // ===========================================================================
  const HDR = '#version 300 es\nprecision highp float;\n';

  function atmosphere(az, el) {
    const e = el * DEG, a = az * DEG;
    const mix3 = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];
    const mul3 = (p, k) => [p[0] * k, p[1] * k, p[2] * k];
    const day = sstep(-7, 16, el), dusk = 1 - clamp(Math.abs(el - 3) / 11, 0, 1);
    const zen = mix3([0.004, 0.008, 0.03], [0.10, 0.25, 0.62], day);
    let hor = mix3([0.01, 0.015, 0.04], [0.52, 0.66, 0.84], day);
    hor = mix3(hor, [0.95, 0.50, 0.26], dusk * 0.6);
    const sunCol = mul3(mix3([1.0, 0.42, 0.18], [1.0, 0.92, 0.80], sstep(2, 26, el)), 2.7 * sstep(-3, 9, el));
    const amb = mix3([0.012, 0.016, 0.04], [0.26, 0.34, 0.50], day);
    return {
      sunDir: [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)],
      zen, hor, sunCol, amb,
      gnd: mul3(mix3(amb, [0.30, 0.25, 0.18], 0.4), 0.55 + 0.25 * day),
      fog: mul3(hor, 0.96),
      night: 1 - day
    };
  }

  function compileProgram(gl, vsSrc, fsSrc) {
    const sh = (src, type) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('[BirdFlight] shader:', gl.getShaderInfoLog(s), src.slice(0, 120));
      return s;
    };
    const sv = sh(vsSrc, gl.VERTEX_SHADER), sf = sh(fsSrc, gl.FRAGMENT_SHADER);
    const p = gl.createProgram();
    gl.attachShader(p, sv); gl.attachShader(p, sf); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('[BirdFlight] link:', gl.getProgramInfoLog(p));
    gl.deleteShader(sv); gl.deleteShader(sf);
    return p;
  }

  function getUniforms(gl, p, names) {
    const o = {};
    names.forEach(n => { o[n] = gl.getUniformLocation(p, n); });
    return o;
  }

  // GPU-рендерер птицы, тени и частиц потока (работает и в своём, и во внешнем gl от slice3d)
  function createBirdGL(gl, cfg) {
    cfg = cfg || {};
    const external = !!cfg.external;
    // toneMode: 0 = без тонмапа, 1 = ACES (slice3d), 2 = exp (автономный мир)
    const toneMode = cfg.toneMode != null ? cfg.toneMode : (external ? (cfg.toneMap !== false ? 1 : 0) : 2);
    const boneUnit = external ? 15 : 0;
    const shadowUnit = external ? 4 : 1;
    const heightUnit = external ? 0 : 2;
    const restoreUnit = external ? gl.TEXTURE7 : gl.TEXTURE0;

    const pBird = compileProgram(gl, HDR + `
      layout(location=0) in vec3 aPos;
      layout(location=1) in vec3 aNrm;
      layout(location=2) in vec3 aCol;
      layout(location=3) in vec2 aBones;
      layout(location=4) in float aWeight;
      uniform highp sampler2D uBones;
      uniform highp sampler2D uShadow;
      uniform highp sampler2D uHeight;
      uniform float uHasShadow;
      uniform vec4 uSceneRect;
      uniform float uSnowOff;
      uniform vec3 uSun;
      uniform float uScale;
      uniform mat4 uVP;
      uniform mat4 uModel;
      out vec3 vN; out vec3 vC; out vec3 vW; out float vVis;
      void skinBone(int b, vec3 p, vec3 n, out vec3 op, out vec3 on){
        vec4 t0 = texelFetch(uBones, ivec2(0, b), 0);
        vec4 t1 = texelFetch(uBones, ivec2(1, b), 0);
        vec4 t2 = texelFetch(uBones, ivec2(2, b), 0);
        op = vec3(
          t0.x * p.x + t0.y * p.y + t0.z * p.z + t2.y,
          t0.w * p.x + t1.x * p.y + t1.y * p.z + t2.z,
          t1.z * p.x + t1.w * p.y + t2.x * p.z + t2.w
        );
        on = vec3(
          t0.x * n.x + t0.y * n.y + t0.z * n.z,
          t0.w * n.x + t1.x * n.y + t1.y * n.z,
          t1.z * n.x + t1.w * n.y + t2.x * n.z
        );
      }
      void main(){
        vec3 p0, n0;
        skinBone(int(aBones.x + 0.5), aPos, aNrm, p0, n0);
        if (aWeight > 0.0001) {
          vec3 p1, n1;
          skinBone(int(aBones.y + 0.5), aPos, aNrm, p1, n1);
          p0 = mix(p0, p1, aWeight);
          n0 = mix(n0, n1, aWeight);
        }
        vec4 w = uModel * vec4(p0 * uScale, 1.0);
        vW = w.xyz;
        vN = mat3(uModel) * normalize(n0);
        vC = aCol;

        float vis = 1.0;
        if (uHasShadow > 0.5) {
          vec2 shUV = clamp(w.xz / uSceneRect.xy + 0.5, 0.0, 1.0);
          float gy = (textureLod(uHeight, shUV, 0.0).r - uSceneRect.z) * uSceneRect.w + uSnowOff;
          float hAbove = max(0.0, w.y - gy);
          vec2 shS = textureLod(uShadow, shUV, 0.0).rg;
          vis = mix(shS.g, shS.r, smoothstep(4.0, 22.0, hAbove));
          if (hAbove > 2.0 && shS.r < 0.98 && uSun.y > 0.04) {
            float slide = min(hAbove / uSun.y, max(uSceneRect.x, uSceneRect.y) * 0.35);
            vec2 bUV = (w.xz - uSun.xz * slide) / uSceneRect.xy + 0.5;
            if (bUV.x >= 0.0 && bUV.x <= 1.0 && bUV.y >= 0.0 && bUV.y <= 1.0) {
              float gyB = (textureLod(uHeight, bUV, 0.0).r - uSceneRect.z) * uSceneRect.w + uSnowOff;
              if (gyB <= gy + hAbove * 0.65) {
                vis = max(vis, textureLod(uShadow, bUV, 0.0).r);
              }
            }
          }
        }
        vVis = vis;
        gl_Position = uVP * w;
      }`,
      HDR + `
      in vec3 vN; in vec3 vC; in vec3 vW; in float vVis;
      uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGnd;
      uniform vec3 uCloudGrade; uniform float uNight;
      uniform vec4 uMist; uniform vec3 uMistCol; uniform vec3 uSkyHor; uniform vec3 uWarmCol; uniform float uSceneSpan;
      uniform vec3 uFogCol; uniform float uFog; uniform vec3 uEye;
      uniform float uToneMode; uniform float uExposure;
      out vec4 o;
      vec3 lin(vec3 c){ return pow(max(c, vec3(0.0)), vec3(2.2)); }
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
      vec3 applySceneFog(vec3 col, vec3 pos){
        float mistS = uMist.x;
        if (uFog <= 1e-8 && mistS <= 0.001 && uNight <= 0.001) return col;
        vec3 rayVec = pos - uEye;
        float d = length(rayVec);
        float df = uToneMode > 1.5
          ? clamp(1.0 - exp(-pow(d * uFog, 1.25)), 0.0, 1.0)
          : clamp(1.0 - exp(-d * uFog), 0.0, 1.0);
        if (mistS > 0.001) {
          vec3 dir = rayVec / max(d, 1e-4);
          float topY = max(uMist.y, 1.0);
          float uPos = max(pos.y, 0.0) / topY;
          float uCam = max(uEye.y, 0.0) / topY;
          float sharp = clamp(uMist.z, 0.0, 1.0);
          float edgeW = mix(0.85, 0.05, sharp);
          float sharpMix = smoothstep(0.0, 0.35, sharp);
          float hPos = mix(exp(-uPos), 1.0 - smoothstep(max(1.0 - edgeW, 0.0), 1.0 + edgeW * 0.5, uPos), sharpMix);
          float hCam = mix(clamp(1.0 - uCam / 2.5, 0.15, 1.0), 1.0 - smoothstep(max(1.0 - edgeW, 0.0), 1.0 + edgeW * 0.5, uCam), sharpMix);
          float hLayer = clamp(mix(hPos, max(hPos, hCam * 0.45), 0.35), 0.0, 1.0);
          float horizK = mix(0.22, 1.0, 1.0 - smoothstep(0.18, 0.72, abs(dir.y)));
          float span = max(uSceneSpan, 100.0);
          float dNorm = d / (span * 0.65);
          float layerMist = (1.0 - exp(-dNorm * (1.25 + 2.40 * mistS) * hLayer * horizK)) * clamp(mistS, 0.0, 1.35);
          float nearVeil = hPos * clamp(mistS, 0.0, 1.2) * 0.18 * horizK * smoothstep(0.02, 0.25, dNorm);
          float totalMist = clamp(max(layerMist, nearVeil), 0.0, 0.93);
          float sunAlign = clamp(dot(dir, uSun) * 0.5 + 0.5, 0.0, 1.0);
          vec3 warmScatter = uWarmCol * (uMist.w * pow(sunAlign, 3.0) * 0.24 * (1.0 - hPos * 0.4));
          col = mix(col, uMistCol + warmScatter, totalMist);
          return mix(col, uFogCol, clamp(df * (1.0 - totalMist * 0.65), 0.0, 1.0));
        }
        if (uNight > 0.001) {
          vec3 dir = rayVec / max(d, 1e-4);
          float horizHaze = (1.0 - smoothstep(0.15, 0.65, abs(dir.y))) * uNight;
          float nightAerial = (1.0 - exp(-d / (max(uSceneSpan, 100.0) * 1.6))) * 0.28 * horizHaze;
          vec3 nightFogCol = max(uFogCol, uSkyHor * 0.50);
          return mix(col, mix(uFogCol, nightFogCol, horizHaze), max(df, nightAerial));
        }
        return mix(col, uFogCol, df);
      }
      void main(){
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(uEye - vW);

        float d = dot(N, uSun);
        float wrapK = mix(0.34, 0.72, uNight);
        float diff = clamp((d + wrapK) / (1.0 + wrapK), 0.0, 1.0);
        diff = mix(diff * diff, diff, 0.55);

        vec3 albedo = uToneMode > 0.5 ? lin(vC) : vC;
        float ambMul = uToneMode > 0.5 ? 1.0 : 0.55;
        float ao = mix(0.74, 1.0, N.y * 0.5 + 0.5);
        vec3 amb = mix(uGnd, uSky, N.y * 0.5 + 0.5) * (ambMul * ao);

        if (uNight > 0.01) {
          float ndv = max(dot(N, V), 0.0);
          float graze = pow(1.0 - ndv, 2.0) * (1.0 - smoothstep(0.85, 1.0, N.y));
          amb += (uSky * 1.15 + uSkyHor * 0.16) * (0.14 + 0.65 * graze) * ao * uNight;
        }

        float backSun = pow(max(dot(-V, uSun), 0.0), 4.0) * pow(1.0 - abs(dot(N, V)), 1.5);
        vec3 trans = albedo * uSunCol * (backSun * 0.16 * vVis * (1.0 - uNight));

        vec3 col = (albedo * (diff * uSunCol * vVis + amb) + trans) * uCloudGrade;
        col = applySceneFog(col, vW);
        if (uToneMode > 1.5) {
          col = 1.0 - exp(-col * 1.25 * max(uExposure, 0.01));
          col = pow(col, vec3(1.0 / 2.2));
        } else if (uToneMode > 0.5) {
          col = pow(aces(col * max(uExposure, 0.01)), vec3(1.0 / 2.2));
        }
        o = vec4(col, 1.0);
      }`
    );
    const uBird = getUniforms(gl, pBird, [
      'uVP', 'uModel', 'uBones', 'uShadow', 'uHeight', 'uHasShadow', 'uSceneRect', 'uSnowOff',
      'uScale', 'uSun', 'uSunCol', 'uSky', 'uGnd', 'uCloudGrade', 'uNight',
      'uMist', 'uMistCol', 'uSkyHor', 'uWarmCol', 'uSceneSpan',
      'uFogCol', 'uFog', 'uEye', 'uToneMode', 'uExposure'
    ]);

    const vaoBird = gl.createVertexArray(), vboBird = gl.createBuffer(), boneTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + boneUnit);
    gl.bindTexture(gl.TEXTURE_2D, boneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindVertexArray(vaoBird);
    gl.bindBuffer(gl.ARRAY_BUFFER, vboBird);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 48, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 48, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 48, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 48, 36);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 48, 44);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (external) gl.activeTexture(restoreUnit);

    const pFx = compileProgram(gl,
      HDR + `layout(location=0) in vec3 aPos; layout(location=1) in float aA; uniform mat4 uVP; out float vA; void main(){ vA = aA; gl_Position = uVP * vec4(aPos,1.0); }`,
      HDR + `in float vA; uniform vec4 uColor; out vec4 o; void main(){ o = vec4(uColor.rgb, uColor.a * vA); }`
    );
    const uFx = getUniforms(gl, pFx, ['uVP', 'uColor']);

    const shVao = gl.createVertexArray(), shVbo = gl.createBuffer(), SHN = 24;
    gl.bindVertexArray(shVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, shVbo);
    gl.bufferData(gl.ARRAY_BUFFER, (SHN + 2) * 16, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    const shData = new Float32Array((SHN + 2) * 4);

    const MAX_STREAK = 160;
    const stVao = gl.createVertexArray(), stVbo = gl.createBuffer();
    gl.bindVertexArray(stVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, stVbo);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_STREAK * 2 * 16, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    let birdCount = 0, boneCount = 1, birdScale = 1;
    const sunDef = [0.45, 0.75, 0.3], sl = Math.hypot(...sunDef);
    const env = {
      sun: sunDef.map(v => v / sl),
      sunCol: [2.2, 2.05, 1.8],
      sky: [0.26, 0.34, 0.50],
      gnd: [0.18, 0.16, 0.13],
      fogCol: [0.50, 0.63, 0.80],
      fog: 0.0003,
      overlayFog: 0,
      exposure: 1.0
    };

    function setEnv(e) {
      if (!e) return;
      const isLin = e.linear !== undefined ? !!e.linear : (e.exposure != null || toneMode === 0);
      const normCol = c => isLin ? c.slice() : srgbToLin3(c);
      if (e.sun) { const l = Math.hypot(e.sun[0], e.sun[1], e.sun[2]) || 1; env.sun = [e.sun[0] / l, e.sun[1] / l, e.sun[2] / l]; }
      if (e.sunCol) env.sunCol = normCol(e.sunCol);
      if (e.sky) env.sky = normCol(e.sky);
      if (e.gnd) env.gnd = normCol(e.gnd);
      if (e.fogCol) env.fogCol = normCol(e.fogCol);
      if (e.fog != null) env.overlayFog = e.fog;
      if (e.exposure != null) env.exposure = e.exposure;
    }

    function setMesh(bird, scale) {
      birdCount = bird.count;
      birdScale = scale || 1;
      boneCount = Math.max(1, bird.bones.length);
      const n = bird.count, vd = new Float32Array(n * 12);
      const P = bird.P, N = bird.N, C = bird.C, B0 = bird.B0, B1 = bird.B1, W = bird.W;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3, o = i * 12;
        vd[o] = P[i3]; vd[o + 1] = P[i3 + 1]; vd[o + 2] = P[i3 + 2];
        vd[o + 3] = N[i3]; vd[o + 4] = N[i3 + 1]; vd[o + 5] = N[i3 + 2];
        vd[o + 6] = C[i3]; vd[o + 7] = C[i3 + 1]; vd[o + 8] = C[i3 + 2];
        vd[o + 9] = B0[i]; vd[o + 10] = B1[i]; vd[o + 11] = W[i];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, vboBird);
      gl.bufferData(gl.ARRAY_BUFFER, vd, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      gl.activeTexture(gl.TEXTURE0 + boneUnit);
      gl.bindTexture(gl.TEXTURE_2D, boneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 3, boneCount, 0, gl.RGBA, gl.FLOAT, null);
      if (external) gl.activeTexture(restoreUnit);
    }

    function uploadBones(K) {
      gl.activeTexture(gl.TEXTURE0 + boneUnit);
      gl.bindTexture(gl.TEXTURE_2D, boneTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 3, boneCount, gl.RGBA, gl.FLOAT, K);
      if (external) gl.activeTexture(restoreUnit);
    }

    function drawShadow(vp, eye, shadow) {
      if (!shadow || shadow.a <= 0.01) return;
      const n = shadow.n;
      const dist = Math.hypot(shadow.c[0] - eye[0], shadow.c[1] - eye[1], shadow.c[2] - eye[2]);
      const lift = 0.06 + 0.0006 * dist;
      shData[0] = shadow.c[0] + n[0] * lift;
      shData[1] = shadow.c[1] + n[1] * lift;
      shData[2] = shadow.c[2] + n[2] * lift;
      shData[3] = shadow.a;
      for (let i = 0; i <= SHN; i++) {
        const a = i / SHN * TAU, ca = Math.cos(a) * shadow.r, sa = Math.sin(a) * shadow.r * 0.8, o = (i + 1) * 4;
        const dx = ca * shadow.fx - sa * shadow.fz, dz = ca * shadow.fz + sa * shadow.fx;
        const px = shadow.c[0] + dx, pz = shadow.c[2] + dz;
        shData[o] = px + n[0] * lift;
        shData[o + 1] = shadow.c[1] - ((px - shadow.c[0]) * n[0] + (pz - shadow.c[2]) * n[2]) / Math.max(n[1], 0.3) + n[1] * lift;
        shData[o + 2] = pz + n[2] * lift;
        shData[o + 3] = 0;
      }
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      gl.useProgram(pFx);
      gl.uniformMatrix4fv(uFx.uVP, false, vp);
      gl.uniform4f(uFx.uColor, 0, 0, 0, 1);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.bindVertexArray(shVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, shVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, shData);
      gl.drawArrays(gl.TRIANGLE_FAN, 0, SHN + 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    function drawStreaks(vp, streaks) {
      if (!streaks || streaks.n <= 0) return;
      const count = Math.min(streaks.n, MAX_STREAK);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(pFx);
      gl.uniformMatrix4fv(uFx.uVP, false, vp);
      gl.uniform4f(uFx.uColor, 1, 1, 1, 0.32);
      gl.bindVertexArray(stVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, stVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, streaks.data, 0, count * 8);
      gl.drawArrays(gl.LINES, 0, count * 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    function drawBird(fr) {
      if (!birdCount) return;
      const eCtx = fr.env || null;
      const isLin = !eCtx || (eCtx.linear !== undefined ? !!eCtx.linear : true);
      const pickCol = (c, def) => c ? (isLin ? c : srgbToLin3(c)) : def;
      const sun = (eCtx && eCtx.sun) || env.sun;
      const sunCol = pickCol(eCtx && eCtx.sunCol, env.sunCol);
      const sky = pickCol(eCtx && eCtx.sky, env.sky);
      const gnd = pickCol(eCtx && eCtx.gnd, env.gnd);
      const fogCol = pickCol(eCtx && eCtx.fogCol, env.fogCol);
      const fog = (eCtx && eCtx.fog != null) ? eCtx.fog : (fr.fog != null ? fr.fog : env.overlayFog);
      const exposure = (eCtx && eCtx.exposure != null) ? eCtx.exposure : env.exposure;
      const hasSh = !!(eCtx && eCtx.hasShadow && eCtx.shTex && eCtx.hTex && eCtx.sceneRect);

      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.useProgram(pBird);
      gl.activeTexture(gl.TEXTURE0 + boneUnit);
      gl.bindTexture(gl.TEXTURE_2D, boneTex);
      gl.uniform1i(uBird.uBones, boneUnit);
      gl.uniform1i(uBird.uShadow, shadowUnit);
      gl.uniform1i(uBird.uHeight, heightUnit);
      gl.uniform1f(uBird.uHasShadow, hasSh ? 1.0 : 0.0);
      if (hasSh) {
        gl.activeTexture(gl.TEXTURE0 + shadowUnit);
        gl.bindTexture(gl.TEXTURE_2D, eCtx.shTex);
        gl.activeTexture(gl.TEXTURE0 + heightUnit);
        gl.bindTexture(gl.TEXTURE_2D, eCtx.hTex);
        gl.uniform4fv(uBird.uSceneRect, eCtx.sceneRect);
        gl.uniform1f(uBird.uSnowOff, eCtx.snowOff || 0.0);
      }
      gl.uniform1f(uBird.uScale, birdScale);
      gl.uniformMatrix4fv(uBird.uVP, false, fr.vp);
      gl.uniformMatrix4fv(uBird.uModel, false, fr.model);
      gl.uniform3fv(uBird.uSun, sun);
      gl.uniform3fv(uBird.uSunCol, sunCol);
      gl.uniform3fv(uBird.uSky, sky);
      gl.uniform3fv(uBird.uGnd, gnd);
      gl.uniform3fv(uBird.uCloudGrade, (eCtx && eCtx.grade) || [1, 1, 1]);
      gl.uniform1f(uBird.uNight, (eCtx && eCtx.night != null) ? eCtx.night : 0.0);
      gl.uniform4fv(uBird.uMist, (eCtx && eCtx.mist) || [0, 1, 0, 0]);
      gl.uniform3fv(uBird.uMistCol, (eCtx && eCtx.mistCol) || fogCol);
      gl.uniform3fv(uBird.uSkyHor, (eCtx && eCtx.skyHor) || fogCol);
      gl.uniform3fv(uBird.uWarmCol, (eCtx && eCtx.warmCol) || [0.9, 0.4, 0.1]);
      gl.uniform1f(uBird.uSceneSpan, (eCtx && eCtx.sceneSpan) || 1000.0);
      gl.uniform3fv(uBird.uFogCol, fogCol);
      gl.uniform1f(uBird.uFog, fog);
      gl.uniform3fv(uBird.uEye, fr.eye);
      gl.uniform1f(uBird.uToneMode, toneMode);
      gl.uniform1f(uBird.uExposure, exposure);
      gl.bindVertexArray(vaoBird);
      gl.drawArrays(gl.TRIANGLES, 0, birdCount);
      gl.bindVertexArray(null);
      if (external) gl.activeTexture(fr.restoreTextureUnit != null ? fr.restoreTextureUnit : restoreUnit);
    }

    function drawFrame(fr) {
      if (fr.shadow) drawShadow(fr.vp, fr.eye, fr.shadow);
      drawBird(fr);
      if (fr.streaks) drawStreaks(fr.vp, fr.streaks);
      if (external) gl.activeTexture(fr.restoreTextureUnit != null ? fr.restoreTextureUnit : restoreUnit);
    }

    function dispose() {
      try {
        gl.deleteProgram(pBird); gl.deleteProgram(pFx);
        gl.deleteVertexArray(vaoBird); gl.deleteBuffer(vboBird); gl.deleteTexture(boneTex);
        gl.deleteVertexArray(shVao); gl.deleteBuffer(shVbo);
        gl.deleteVertexArray(stVao); gl.deleteBuffer(stVbo);
        if (external) gl.activeTexture(restoreUnit);
      } catch (e) {}
    }

    return { gl, pBird, env, setEnv, setMesh, uploadBones, drawFrame, dispose, get birdCount() { return birdCount; } };
  }

  // Полный автономный рендер мира (небо с облаками, детальный рельеф, деревья/скалы, вода + birdGL)
  function createRenderer(canvas, overlay, opts) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: !!overlay, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 недоступен');

    const birdGL = createBirdGL(gl, {
      external: false,
      toneMode: overlay ? (opts && opts.toneMap ? 1 : 0) : 2
    });
    const env = birdGL.env;

    const pSt = compileProgram(gl, HDR + `
      layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol;
      uniform mat4 uVP; out vec3 vN; out vec3 vCol; out vec3 vW;
      void main(){ vW = aPos; vN = aNrm; vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`,
      HDR + `
      in vec3 vN; in vec3 vCol; in vec3 vW; out vec4 oC;
      uniform vec3 uCam, uSunDir, uSunCol, uAmb, uGnd, uFogCol; uniform float uFogDen, uDetail;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
      void main(){
        vec3 N = normalize(vN);
        vec3 V = uCam - vW; float dist = length(V);
        vec3 alb = pow(vCol, vec3(2.2));
        if (uDetail > 0.5) { float n = vn(vW.xz * 0.35) * 0.55 + vn(vW.xz * 1.9) * 0.35 + vn(vW.xz * 8.0) * 0.25; alb *= 0.80 + 0.40 * n; }
        float ndl = max(dot(N, uSunDir), 0.0);
        vec3 amb = mix(uGnd, uAmb, N.y * 0.5 + 0.5);
        vec3 col = alb * (uSunCol * ndl + amb);
        float f = 1.0 - exp(-pow(dist * uFogDen, 1.25));
        col = mix(col, uFogCol, clamp(f, 0.0, 1.0));
        col = 1.0 - exp(-col * 1.25);
        oC = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
      }`
    );
    const uSt = getUniforms(gl, pSt, ['uVP', 'uCam', 'uSunDir', 'uSunCol', 'uAmb', 'uGnd', 'uFogCol', 'uFogDen', 'uDetail']);

    const pSky = compileProgram(gl,
      HDR + `out vec2 vNdc; void main(){ vec2 p = vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); vNdc = p*2.0-1.0; gl_Position = vec4(vNdc, 0.9999, 1.0); }`,
      HDR + `
      in vec2 vNdc; out vec4 oC;
      uniform vec3 uR, uU, uF, uSunDir, uZen, uHor, uSunCol; uniform vec2 uTan, uDrift; uniform float uCloud;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(uF + vNdc.x * uTan.x * uR + vNdc.y * uTan.y * uU);
        float y = d.y;
        vec3 col = mix(uHor, uZen, pow(clamp(y, 0.0, 1.0), 0.55));
        if (y < 0.0) col = mix(uHor, uHor * 0.75, clamp(-y * 5.0, 0.0, 1.0));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunCol * (pow(sd, 900.0) * 3.0 + pow(sd, 14.0) * 0.16 + pow(sd, 3.0) * 0.05);
        if (y > 0.0 && uCloud > 0.0) {
          vec2 p = d.xz / (y + 0.16) * 0.85 + uDrift;
          float c = fbm(p * 1.3), c2 = fbm(p * 1.3 + uSunDir.xz * 0.08);
          float dens = smoothstep(0.50, 0.78, c) * uCloud;
          float lit = clamp(0.62 + (c2 < c ? 0.38 : -0.1), 0.0, 1.0);
          vec3 cc = mix(uHor * 0.55 + uZen * 0.25, uSunCol * 0.45 + uHor * 0.7, lit);
          col = mix(col, cc, dens * smoothstep(0.0, 0.14, y));
        }
        col = 1.0 - exp(-col * 1.25);
        oC = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
      }`
    );
    const uSky = getUniforms(gl, pSky, ['uR', 'uU', 'uF', 'uTan', 'uSunDir', 'uZen', 'uHor', 'uSunCol', 'uDrift', 'uCloud']);

    const pWater = compileProgram(gl,
      HDR + `layout(location=0) in vec3 aPos; uniform mat4 uVP; out vec3 vW; void main(){ vW = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`,
      HDR + `
      in vec3 vW; out vec4 oC;
      uniform vec3 uCam, uSunDir, uSunCol, uZen, uHor, uFogCol; uniform float uFogDen, uTime;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
      void main(){
        vec3 V = uCam - vW; float dist = length(V); V /= max(dist, 1e-4);
        vec2 p = vW.xz;
        float a = vn(p * 0.22 + vec2(uTime * 0.35, uTime * 0.2)) + vn(p * 0.7 - vec2(uTime * 0.5, uTime * 0.3)) * 0.5 + vn(p * 2.3 + vec2(uTime * 0.9, -uTime * 0.7)) * 0.25;
        float b = vn(p * 0.25 + vec2(5.0, uTime * 0.3)) + vn(p * 0.8 + vec2(uTime * 0.4, 9.0)) * 0.5 + vn(p * 2.1 - uTime * 0.8) * 0.25;
        vec3 N = normalize(vec3((a - 0.875) * 0.22, 1.0, (b - 0.875) * 0.22));
        float fr = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHor, uZen, pow(clamp(R.y, 0.0, 1.0), 0.5));
        sky += uSunCol * pow(max(dot(R, uSunDir), 0.0), 220.0) * 2.0;
        vec3 deep = uZen * 0.25 + vec3(0.004, 0.03, 0.04);
        vec3 col = mix(deep, sky, clamp(fr, 0.0, 1.0));
        float f = 1.0 - exp(-pow(dist * uFogDen, 1.25));
        col = mix(col, uFogCol, clamp(f, 0.0, 1.0));
        col = 1.0 - exp(-col * 1.25);
        oC = vec4(pow(col, vec3(1.0 / 2.2)), 0.90);
      }`
    );
    const uWater = getUniforms(gl, pWater, ['uVP', 'uCam', 'uSunDir', 'uSunCol', 'uZen', 'uHor', 'uFogCol', 'uFogDen', 'uTime']);

    const vaoEmpty = gl.createVertexArray();
    let terr = null, decor = null, water = null, fogDen = 0.0004;

    const vaoStatic = (vbo, ebo) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
      if (ebo) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      return v;
    };

    const R = {
      gl, canvas, overlay, env,
      get birdCount() { return birdGL.birdCount; },
      setBirdMesh(bird, scale) { birdGL.setMesh(bird, scale); },
      uploadBones(K) { birdGL.uploadBones(K); },
      setEnv(e) { birdGL.setEnv(e); }
    };

    R.setWorld = function (world) {
      R.disposeWorld();
      if (overlay) return;
      const m = world.buildMesh();
      const vb = gl.createBuffer(), ib = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, m.V, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      terr = { vb, ib, vao: vaoStatic(vb, ib), n: m.idx.length };

      if (world.decor && world.decor.data && world.decor.data.length) {
        const dvb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, dvb); gl.bufferData(gl.ARRAY_BUFFER, world.decor.data, gl.STATIC_DRAW);
        decor = { vb: dvb, vao: vaoStatic(dvb, null), n: world.decor.data.length / 9 };
      }

      if (world.waterY != null) {
        const e = Math.max(world.W, world.H) * 0.9, y = world.waterY;
        const wb = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, wb);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-e, y, -e, e, y, -e, -e, y, e, e, y, e]), gl.STATIC_DRAW);
        const wvao = gl.createVertexArray();
        gl.bindVertexArray(wvao); gl.bindBuffer(gl.ARRAY_BUFFER, wb);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
        gl.bindVertexArray(null);
        water = { vb: wb, vao: wvao };
      }
      const diag = Math.hypot(world.W || 2000, world.H || 2000);
      fogDen = 2.4 / Math.max(1400, diag * 0.5);
    };

    R.disposeWorld = function () {
      if (terr) { gl.deleteVertexArray(terr.vao); gl.deleteBuffer(terr.vb); gl.deleteBuffer(terr.ib); terr = null; }
      if (decor) { gl.deleteVertexArray(decor.vao); gl.deleteBuffer(decor.vb); decor = null; }
      if (water) { gl.deleteVertexArray(water.vao); gl.deleteBuffer(water.vb); water = null; }
    };

    R.render = function (fr) {
      const w = canvas.width, h = canvas.height;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const cam = fr.cam, atm = fr.atm;
      let fogUsed = overlay ? (env.overlayFog || 0) : fogDen;
      let birdEnv = null;

      if (!overlay && atm) {
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        gl.useProgram(pSky); gl.bindVertexArray(vaoEmpty);
        gl.uniform3fv(uSky.uR, cam.right); gl.uniform3fv(uSky.uU, cam.up); gl.uniform3fv(uSky.uF, cam.fwd);
        gl.uniform2f(uSky.uTan, cam.tanHalf * cam.aspect, cam.tanHalf);
        gl.uniform3fv(uSky.uSunDir, atm.sunDir); gl.uniform3fv(uSky.uZen, atm.zen);
        gl.uniform3fv(uSky.uHor, atm.hor); gl.uniform3fv(uSky.uSunCol, atm.sunCol);
        gl.uniform2f(uSky.uDrift, fr.time * 0.004 * (1 + (fr.windSpeed || 0) * 0.05), fr.time * 0.002);
        gl.uniform1f(uSky.uCloud, fr.cloud != null ? fr.cloud : 0.8);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
        gl.useProgram(pSt);
        gl.uniformMatrix4fv(uSt.uVP, false, fr.vp);
        gl.uniform3fv(uSt.uCam, cam.pos);
        gl.uniform3fv(uSt.uSunDir, atm.sunDir);
        gl.uniform3fv(uSt.uSunCol, atm.sunCol);
        gl.uniform3fv(uSt.uAmb, atm.amb);
        gl.uniform3fv(uSt.uGnd, atm.gnd);
        gl.uniform3fv(uSt.uFogCol, atm.fog);
        gl.uniform1f(uSt.uFogDen, fogDen);
        if (terr) { gl.uniform1f(uSt.uDetail, 1); gl.bindVertexArray(terr.vao); gl.drawElements(gl.TRIANGLES, terr.n, gl.UNSIGNED_INT, 0); }
        if (decor) { gl.uniform1f(uSt.uDetail, 0); gl.bindVertexArray(decor.vao); gl.drawArrays(gl.TRIANGLES, 0, decor.n); }
        if (water) {
          gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          gl.useProgram(pWater);
          gl.uniformMatrix4fv(uWater.uVP, false, fr.vp);
          gl.uniform3fv(uWater.uCam, cam.pos);
          gl.uniform3fv(uWater.uSunDir, atm.sunDir);
          gl.uniform3fv(uWater.uSunCol, atm.sunCol);
          gl.uniform3fv(uWater.uZen, atm.zen);
          gl.uniform3fv(uWater.uHor, atm.hor);
          gl.uniform3fv(uWater.uFogCol, atm.fog);
          gl.uniform1f(uWater.uFogDen, fogDen);
          gl.uniform1f(uWater.uTime, fr.time);
          gl.bindVertexArray(water.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.disable(gl.BLEND);
        }
        gl.bindVertexArray(null);

        birdEnv = {
          linear: true,
          sun: atm.sunDir,
          sunCol: atm.sunCol,
          sky: atm.amb,
          gnd: atm.gnd,
          fogCol: atm.fog,
          fog: fogDen,
          night: atm.night,
          skyHor: atm.hor,
          exposure: 1.0
        };
      }

      birdGL.drawFrame({
        vp: fr.vp,
        eye: cam.pos,
        model: fr.model,
        shadow: fr.shadow,
        streaks: fr.streaks,
        fog: fogUsed,
        env: birdEnv
      });
    };

    R.dispose = function () {
      R.disposeWorld();
      birdGL.dispose();
      try { gl.deleteProgram(pSt); gl.deleteProgram(pSky); gl.deleteProgram(pWater); gl.deleteVertexArray(vaoEmpty); } catch (e) {}
      const e = gl.getExtension('WEBGL_lose_context');
      if (e) e.loseContext();
    };
    return R;
  }

  // ===========================================================================
  // 6. СТИЛИ И HUD
  // ===========================================================================
  const CSS = `
.bf-root{position:fixed;inset:0;z-index:99990;overflow:hidden;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#e8eef5;user-select:none;-webkit-user-select:none;touch-action:none}
.bf-root.bf-emb{position:absolute;inset:0;z-index:50;background:transparent}
.bf-root canvas.bf-gl,.bf-surface{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none}
.bf-surface.aim,.bf-gl.aim,.bf-surface.orb,.bf-gl.orb{cursor:none}
.bf-hud{position:absolute;left:12px;top:max(12px,env(safe-area-inset-top));background:rgba(10,16,24,.58);backdrop-filter:blur(7px);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:9px 13px;min-width:196px;pointer-events:none}
.bf-hud b{font-size:14px;display:block;margin-bottom:2px;letter-spacing:.2px}
.bf-hud .st{color:#f2b84b;font-weight:650;font-size:13px}
.bf-hud .warn{color:#ff9d5c;font-weight:600}
.bf-hud .grid{display:grid;grid-template-columns:auto auto;gap:2px 14px;margin-top:4px;font-variant-numeric:tabular-nums}
.bf-hud .grid span{opacity:.68}
.bf-hud .grid em{font-style:normal;font-weight:600;text-align:right}
.bf-top{position:absolute;right:12px;top:max(12px,env(safe-area-inset-top));display:flex;gap:6px;z-index:3}
.bf-btn{background:rgba(10,16,24,.64);backdrop-filter:blur(7px);color:#e8eef5;border:1px solid rgba(255,255,255,.2);border-radius:9px;padding:7px 11px;font:600 13px system-ui;cursor:pointer;touch-action:manipulation;transition:background .12s,border-color .12s}
.bf-btn:hover{background:rgba(40,70,110,.78)}
.bf-btn.on{background:#f2b84b;color:#1a1408;border-color:#f2b84b}
.bf-btn.warn{background:#e8704b;color:#fff;border-color:#e8704b}
.bf-set{position:absolute;right:12px;top:calc(max(12px,env(safe-area-inset-top)) + 44px);width:296px;max-height:calc(100% - 90px);overflow:auto;background:rgba(10,16,24,.84);backdrop-filter:blur(9px);border:1px solid rgba(255,255,255,.16);border-radius:12px;padding:10px 12px;display:none;z-index:4}
.bf-set.open{display:block}
.bf-set label{display:flex;align-items:center;gap:8px;margin:6px 0;justify-content:space-between;font-size:12.5px}
.bf-set input[type=range]{flex:1;min-width:0;accent-color:#f2b84b}
.bf-set input[type=checkbox]{accent-color:#f2b84b;width:15px;height:15px;cursor:pointer}
.bf-set select{flex:1;min-width:0;background:#0d131a;color:#e8eef5;border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:4px 6px;font:inherit}
.bf-set h4{margin:10px 0 4px;font-size:12px;color:#8fd3ff;font-weight:650;border-bottom:1px solid rgba(255,255,255,.08);padding-bottom:2px}
.bf-set h4:first-child{margin-top:2px}
.bf-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;transition:opacity .18s}
.bf-ret.off{opacity:.22}
.bf-ret .ring{position:absolute;left:-26px;top:-26px;width:52px;height:52px;border:1.5px solid rgba(255,244,214,.38);border-radius:50%}
.bf-ret .dot{position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;background:#f2b84b;box-shadow:0 0 0 2px rgba(0,0,0,.4)}
.bf-ret .ln{position:absolute;left:0;top:0;height:1.5px;background:rgba(242,184,75,.55);width:1px;will-change:transform;transform-origin:0 50%}
.bf-help{position:absolute;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);background:rgba(10,16,24,.66);backdrop-filter:blur(7px);border:1px solid rgba(255,255,255,.14);border-radius:11px;padding:8px 14px;text-align:center;pointer-events:none;transition:opacity .4s;max-width:92vw;font-size:12px;line-height:1.55}
.bf-help kbd{background:rgba(255,255,255,.13);border-radius:4px;padding:0 5px;font:600 11.5px system-ui}
.bf-root canvas.bf-wind{position:absolute;top:auto;left:auto;right:14px;bottom:max(16px,env(safe-area-inset-bottom));width:72px;height:72px;pointer-events:none;transition:opacity .25s}
.bf-toast{position:absolute;left:50%;top:18%;transform:translateX(-50%);padding:7px 16px;border-radius:99px;background:rgba(10,16,24,.76);backdrop-filter:blur(6px);border:1px solid rgba(242,184,75,.48);color:#f6dd9b;font-weight:600;opacity:0;transition:opacity .25s;pointer-events:none;white-space:nowrap;z-index:4}
.bf-toast.on{opacity:1}
.bf-alt{position:absolute;left:50%;transform:translateX(-50%);top:max(12px,env(safe-area-inset-top));padding:4px 14px;border-radius:99px;background:rgba(10,16,24,.65);border:1px solid rgba(242,184,75,.4);font-weight:600;color:#f2b84b;opacity:0;transition:opacity .25s;pointer-events:none;white-space:nowrap}
.bf-alt.on{opacity:1}
.bf-knob{position:absolute;width:90px;height:90px;border-radius:50%;border:1.5px solid rgba(255,244,214,.4);margin:-45px 0 0 -45px;display:none;pointer-events:none;z-index:3}
.bf-knob i{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px;border-radius:50%;background:rgba(242,184,75,.82)}
.bf-touch{position:absolute;left:0;right:0;bottom:0;height:0;pointer-events:none;z-index:3}
.bf-tb{position:absolute;pointer-events:auto;width:60px;height:60px;border-radius:50%;background:rgba(10,16,24,.58);border:1px solid rgba(255,255,255,.28);color:#fff;font:600 11px system-ui;display:flex;align-items:center;justify-content:center;text-align:center;touch-action:none}
.bf-tb.act{background:#f2b84b;color:#1a1408;border-color:#f2b84b}
.bf-rec{position:absolute;left:50%;transform:translateX(-50%);top:calc(max(12px,env(safe-area-inset-top)) + 34px);padding:5px 13px;border-radius:99px;background:rgba(165,22,26,.88);backdrop-filter:blur(6px);border:1px solid rgba(255,140,140,.55);color:#fff;font-weight:700;font-size:12px;pointer-events:none;display:none;z-index:5;white-space:nowrap;font-variant-numeric:tabular-nums}
.bf-rec.on{display:block}
@media (pointer:coarse){.bf-help{display:none!important}.bf-ret{display:none}}
`;

  function ensureStyle() {
    if (document.getElementById('bf-style-v2')) return;
    const s = document.createElement('style');
    s.id = 'bf-style-v2';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  // ===========================================================================
  // 7. ЭКЗЕМПЛЯР СЕССИИ
  // ===========================================================================
  const DEFAULTS = {
    container: null,
    onToggleRecord: null,
    onScreenshot: null,
    overlay: false,
    gl: null,
    manualStep: false,
    toneMap: null,
    bird: null,
    recipe: null,
    preset: 'eagle',
    world: null,
    scale: 'auto',
    sizeMul: 6,
    lod: null,
    speed: null,
    wind: null,
    fov: 62,
    fovBoost: null,
    dpr: null,
    maxDpr: 2,
    canRender: null,
    hud: true,
    invertY: false,
    sensitivity: 1,
    mouseMode: 'aim',
    mouseLock: false,
    diveFold: 0.62,
    camDistance: null,
    startLanded: false,
    startPerched: false,
    sunEl: 38,
    sunAz: 215,
    cloud: 0.8,
    onCamera: null,
    onExit: null,
    onClose: null,
    onState: null,
    core: null,
    birdEditorUrl: 'js/birdEditor.js',
    birdEditorSrc: 'js/birdEditor.js'
  };

  let current = null;

  function createInstance(opts) {
    const extGl = (opts.gl && typeof opts.gl.createProgram === 'function') ? opts.gl : null;
    const isOverlay = !!opts.overlay || !!extGl;
    const host = opts.container || document.body, fixed = host === document.body;
    if (!fixed && getComputedStyle(host).position === 'static') host.style.position = 'relative';

    const root = document.createElement('div');
    root.className = 'bf-root' + (isOverlay ? ' bf-emb' : '');
    if (!fixed) root.style.position = 'absolute';
    root.style.background = isOverlay ? 'transparent' : '#8eb3dc';

    let canvas = null, surface = null, renderer = null, birdGL = null;
    if (extGl) {
      surface = document.createElement('div');
      surface.className = 'bf-surface aim';
      surface.tabIndex = 0;
      root.appendChild(surface);
      host.appendChild(root);
      birdGL = createBirdGL(extGl, { external: true, toneMap: opts.toneMap != null ? !!opts.toneMap : true });
    } else {
      canvas = document.createElement('canvas');
      canvas.className = 'bf-gl aim';
      canvas.tabIndex = 0;
      surface = canvas;
      root.appendChild(canvas);
      host.appendChild(root);
      renderer = createRenderer(canvas, isOverlay, opts);
    }

    // --- Мир ---
    let worldSrc = opts.world || makeProceduralWorld();
    let world = makeWorld(worldSrc, opts.wind);
    if (renderer) renderer.setWorld(world);
    let atm = atmosphere(opts.sunAz, opts.sunEl);

    // --- Состояние инициализации ---
    let Core = getCore(opts);
    let G = null, anim = null, sim = null, curRecipe = null, curBirdId = null;
    let paused = false, running = true, ctxLost = false;
    const streaks = createStreaks(130);

    const V0 = () => (opts.speed || 14) * clamp(Math.pow((G ? G.lenM : 1.5) / 1.5, 0.25), 0.8, 1.5);
    const cam = {
      pos: [0, 0, 0], tgt: [0, 0, 0], up: [0, 1, 0],
      yaw: 0, pitch: 0, fov: opts.fov * DEG, dist: 0, distMul: 1, roll: 0,
      orbYaw: 0, orbPitch: 0, orbActive: false, orbSnap: false,
      fwd: [0, 0, 1], right: [1, 0, 0], upv: [0, 1, 0], tanHalf: 1, aspect: 1, init: false
    };
    const camBase = () => (opts.camDistance || (3.3 * (G ? G.lenM : 1.5) + 0.8));
    const view = new Float32Array(16), proj = new Float32Array(16), vp = new Float32Array(16), model = new Float32Array(16);
    const camInfo = { position: cam.pos, target: cam.tgt, up: cam.up, fovY: 1, aspect: 1, near: 0.1, far: 30000, view, proj, draw: null };

    const spawn = () => {
      if (!sim || !G) return;
      const sp = world.spawn || {}, B = world.bounds;
      const x = sp.x != null ? sp.x : (B ? (B.minX + B.maxX) / 2 : 0);
      const z = sp.z != null ? sp.z : (B ? (B.minZ + B.maxZ) / 2 : 0);
      const sup = world.topAt(x, z, Infinity);
      const alt = sp.alt != null ? sp.alt : sup + 12 * G.lenM + 25;
      sim.place(x, z, alt, sp.yaw || 0, !!(opts.startLanded || opts.startPerched));
      cam.init = false;
    };

    function initBird(recipe) {
      curRecipe = recipe;
      G = loadBird(Core, recipe, opts);
      anim = createAnimator(G, opts);
      if (renderer) renderer.setBirdMesh(G.bird, G.U);
      else if (birdGL) birdGL.setMesh(G.bird, G.U);
      sim = createSim(world, G, V0());
      spawn();
    }

    // --- Ввод (клавиатура, прицел ЛКМ/ПКМ, тач) ---
    const keys = new Set();
    const aim = { x: 0, y: 0 };
    const ptr = { x: 0, y: 0, has: false, overUI: false };
    const tbtn = { climb: false, dive: false, boost: false };
    let pointerLocked = false, touchId = null, touchOrg = [0, 0];
    let orbPtrId = null, orbLastX = 0, orbLastY = 0;
    let mouseAim = false;
    const dead = 0.07;
    const shape = v => { const a = Math.abs(v); return a < dead ? 0 : Math.sign(v) * Math.pow((a - dead) / (1 - dead), 1.35); };
    const inp = { aimX: 0, aimY: 0, turn: 0, pitchKey: 0, thrust: 0.5, flap: false, dive: false, boost: false, walk: 0 };

    const rectOf = () => surface.getBoundingClientRect();
    const updateAimFromClient = (cx, cy) => {
      const r = rectOf(), R = Math.min(r.width, r.height) * 0.42 || 1;
      ptr.x = cx - r.left - r.width / 2;
      ptr.y = cy - r.top - r.height / 2;
      ptr.has = true;
      aim.x = clamp((ptr.x / R) * opts.sensitivity, -1, 1);
      aim.y = clamp((-ptr.y / R) * opts.sensitivity, -1, 1);
    };
    const isPtrLocked = () => pointerLocked || document.pointerLockElement === surface;

    const updateCursorClass = () => {
      const uiOpen = setPanel.classList.contains('open') || paused;
      const locked = isPtrLocked();
      surface.classList.toggle('orb', cam.orbActive);
      surface.classList.toggle('aim', !cam.orbActive && !uiOpen && (mouseAim || locked) && !ptr.overUI);
      if (hud.ret) hud.ret.classList.toggle('off', (!mouseAim && !locked) || cam.orbActive || uiOpen);
    };

    const lockPointer = () => {
      setPanel.classList.remove('open');
      if (bSet) bSet.classList.remove('on');
      mouseAim = true;
      aim.x = 0; aim.y = 0;
      if (document.pointerLockElement !== surface && surface.requestPointerLock) {
        try {
          const p = surface.requestPointerLock();
          if (p && p.catch) p.catch(() => {});
        } catch (_) {}
      }
      showToast('Захват мыши (ЛКМ / Esc — курсор)', 1.2);
      updateCursorClass();
    };

    const unlockPointer = () => {
      mouseAim = false;
      aim.x = 0; aim.y = 0;
      if (document.pointerLockElement === surface && document.exitPointerLock) {
        document.exitPointerLock();
      }
      showToast('Режим курсора (ЛКМ — захват мыши)', 1.4);
      updateCursorClass();
    };

    const togglePointerLock = () => {
      if (isPtrLocked() || mouseAim) unlockPointer();
      else lockPointer();
    };

    const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyC', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE', 'KeyF', 'KeyG', 'KeyV', 'KeyR', 'KeyH', 'KeyL', 'KeyP', 'KeyO', 'KeyI', 'Escape']);
    const onKeyDown = e => {
      if (!running) return;
      const t = e.target && e.target.tagName;
      if ((t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT') && e.code !== 'Escape') return;
      if (GAME_KEYS.has(e.code)) { e.preventDefault(); e.stopPropagation(); }
      if (e.repeat && keys.has(e.code)) return;
      keys.add(e.code);
      switch (e.code) {
        case 'Space': if (sim && sim.state === 'ground') sim.takeoff(); break;
        case 'KeyF':
        case 'KeyE': if (sim) sim.requestLand(); break;
        case 'KeyG':
        case 'KeyQ': if (sim) sim.toggleGlide(); break;
        case 'KeyR': api.reset(); break;
        case 'KeyV': cam.distMul = cam.distMul >= 2.4 ? 0.6 : cam.distMul + 0.6; break;
        case 'KeyH': toggleHelp(); break;
        case 'KeyL': togglePointerLock(); break;
        case 'KeyP': togglePause(); break;
        case 'KeyO':
          if (opts.onToggleRecord) opts.onToggleRecord();
          else showToast('Запись видео доступна при полёте над 3D-срезом', 2.0);
          break;
        case 'KeyI':
          if (opts.onScreenshot) opts.onScreenshot();
          else if (canvas) {
            renderer && renderer.render && stepSimulation(0);
            const a = document.createElement('a');
            a.href = canvas.toDataURL('image/png');
            a.download = 'birdflight.png';
            document.body.appendChild(a);
            a.click();
            a.remove();
            showToast('📷 Скриншот сохранён', 1.6);
          }
          break;
        case 'Escape':
          if (document.pointerLockElement) document.exitPointerLock();
          else if (setPanel.classList.contains('open')) { setPanel.classList.remove('open'); updateCursorClass(); }
          else api.stop();
          break;
      }
    };
    const onKeyUp = e => keys.delete(e.code);
    const onBlur = () => { keys.clear(); cam.orbActive = false; orbPtrId = null; updateCursorClass(); };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);

    surface.addEventListener('pointerdown', e => {
      if (!running) return;
      surface.focus();
      helpHideTimer = Math.min(helpHideTimer, 2.0);
      ptr.overUI = false;

      if (e.pointerType === 'touch') {
        if (touchId != null) return;
        touchId = e.pointerId;
        touchOrg = [e.clientX, e.clientY];
        try { surface.setPointerCapture(e.pointerId); } catch (_) {}
        const r = rectOf();
        knob.style.display = 'block';
        knob.style.left = (e.clientX - r.left) + 'px';
        knob.style.top = (e.clientY - r.top) + 'px';
        knob.firstChild.style.transform = '';
        return;
      }

      const locked = isPtrLocked();

      // ПКМ или СКМ: осмотр птицы вокруг
      if (e.button === 2 || e.button === 1) {
        e.preventDefault();
        cam.orbActive = true;
        cam.orbSnap = false;
        orbPtrId = e.pointerId;
        orbLastX = e.clientX;
        orbLastY = e.clientY;
        if (!locked) {
          try { surface.setPointerCapture(e.pointerId); } catch (_) {}
        }
        updateCursorClass();
        return;
      }

      // ЛКМ: захват мыши (в центр), повторный клик — вернуть курсор
      if (e.button === 0) {
        const panelWasOpen = setPanel.classList.contains('open');
        setPanel.classList.remove('open');
        if (bSet) bSet.classList.remove('on');
        cam.orbActive = false;
        cam.orbSnap = true;
        orbPtrId = null;

        if (!paused) {
          if (panelWasOpen || (!locked && !mouseAim)) lockPointer();
          else unlockPointer();
        } else {
          updateCursorClass();
        }
      }
    });

    surface.addEventListener('pointermove', e => {
      if (!running) return;
      ptr.overUI = false;
      if (e.pointerType === 'touch') {
        if (e.pointerId !== touchId) return;
        const r = rectOf(), R = Math.min(r.width, r.height) * 0.2 || 1;
        aim.x = clamp((e.clientX - touchOrg[0]) / R, -1, 1);
        aim.y = clamp(-(e.clientY - touchOrg[1]) / R, -1, 1);
        knob.firstChild.style.transform = `translate(${aim.x * 38}px,${-aim.y * 38}px)`;
        return;
      }

      const locked = isPtrLocked();

      if (cam.orbActive && (e.pointerId === orbPtrId || locked)) {
        if ((e.buttons & 6) === 0) {
          cam.orbActive = false;
          orbPtrId = null;
          updateCursorClass();
        } else {
          const dx = locked ? (e.movementX || 0) : (e.clientX - orbLastX);
          const dy = locked ? (e.movementY || 0) : (e.clientY - orbLastY);
          cam.orbYaw -= dx * 0.0055;
          cam.orbPitch = clamp(cam.orbPitch + dy * 0.0045, -0.55, 1.05);
          orbLastX = e.clientX; orbLastY = e.clientY;
          return;
        }
      }
      if (locked) {
        if (!paused && !setPanel.classList.contains('open')) {
          aim.x = clamp(aim.x + (e.movementX || 0) * 0.004 * opts.sensitivity, -1, 1);
          aim.y = clamp(aim.y - (e.movementY || 0) * 0.004 * opts.sensitivity, -1, 1);
        }
        return;
      }
      if (mouseAim && !setPanel.classList.contains('open')) {
        updateAimFromClient(e.clientX, e.clientY);
      }
      updateCursorClass();
    });

    const endPointer = e => {
      if (e.pointerId === orbPtrId || (cam.orbActive && (e.button === 2 || e.button === 1))) {
        cam.orbActive = false;
        orbPtrId = null;
        try {
          if (surface.hasPointerCapture && surface.hasPointerCapture(e.pointerId)) {
            surface.releasePointerCapture(e.pointerId);
          }
        } catch (_) {}
        updateCursorClass();
      }
      if (e.pointerId === touchId) {
        touchId = null;
        aim.x = 0; aim.y = 0;
        knob.style.display = 'none';
      }
    };
    surface.addEventListener('pointerup', endPointer);
    surface.addEventListener('pointercancel', endPointer);
    surface.addEventListener('wheel', e => {
      e.preventDefault();
      cam.distMul = clamp(cam.distMul * (e.deltaY > 0 ? 1.1 : 0.9), 0.4, 3.5);
    }, { passive: false });
    root.addEventListener('contextmenu', e => e.preventDefault());

    const onLockChange = () => {
      const wasLocked = pointerLocked;
      pointerLocked = document.pointerLockElement === surface;
      if (pointerLocked) {
        mouseAim = true;
        aim.x = 0; aim.y = 0;
      } else if (wasLocked) {
        aim.x = 0; aim.y = 0;
        mouseAim = false;
        cam.orbActive = false;
        orbPtrId = null;
      }
      updateCursorClass();
    };
    document.addEventListener('pointerlockchange', onLockChange);


    // --- UI / HUD ---
    const knob = document.createElement('div');
    knob.className = 'bf-knob';
    knob.innerHTML = '<i></i>';
    root.appendChild(knob);

    const toastEl = document.createElement('div');
    toastEl.className = 'bf-toast';
    root.appendChild(toastEl);
    const recEl = document.createElement('div');
    recEl.className = 'bf-rec';
    root.appendChild(recEl);
    let toastT = 0, lastMsg = '';
    function showToast(txt, sec) {
      if (!txt) { toastEl.classList.remove('on'); toastT = 0; return; }
      toastEl.textContent = txt;
      toastEl.classList.add('on');
      toastT = sec || 1.8;
    }
    function fail(err) {
      console.error('[BirdFlight]', err);
      showToast('Ошибка: ' + ((err && err.message) || err), 6);
    }

    const hud = {};
    const top = document.createElement('div');
    top.className = 'bf-top';
    const setPanel = document.createElement('div');
    setPanel.className = 'bf-set';
    let helpEl = null, windEl = null, touchDiv = null;
    let bLand = null, bGlide = null, bPause = null, bHelp = null, bSet = null, bExit = null;
    let helpVisible = true, helpHideTimer = 11;

    function markUIEvents(el) {
      el.addEventListener('pointerdown', e => { e.stopPropagation(); ptr.overUI = true; updateCursorClass(); });
      el.addEventListener('pointerenter', () => { ptr.overUI = true; updateCursorClass(); });
      el.addEventListener('pointerleave', () => { ptr.overUI = false; updateCursorClass(); });
    }
    markUIEvents(top);
    markUIEvents(setPanel);
    setPanel.addEventListener('wheel', e => e.stopPropagation());

    function toggleHelp(force) {
      helpVisible = force != null ? !!force : !helpVisible;
      if (helpEl) helpEl.style.opacity = helpVisible ? '1' : '0';
      if (bHelp) bHelp.classList.toggle('on', helpVisible);
      helpHideTimer = helpVisible ? 12 : 0;
    }

    function togglePause() {
      paused = !paused;
      if (bPause) {
        bPause.textContent = paused ? '▶' : '⏸';
        bPause.classList.toggle('on', paused);
      }
      updateCursorClass();
    }

    if (opts.hud !== false) {
      const hudBox = document.createElement('div');
      hudBox.className = 'bf-hud';
      hudBox.innerHTML =
        '<b data-k="name"></b>' +
        '<span class="st" data-k="state"></span>' +
        '<div class="grid">' +
          '<span>Скорость</span><em data-k="spd"></em>' +
          '<span>Высота</span><em data-k="alt"></em>' +
          '<span>Ветер</span><em data-k="wind"></em>' +
        '</div>' +
        '<div data-k="hint" style="margin-top:4px;font-size:11.5px;opacity:.82"></div>';
      root.appendChild(hudBox);
      hud.name = hudBox.querySelector('[data-k=name]');
      hud.state = hudBox.querySelector('[data-k=state]');
      hud.spd = hudBox.querySelector('[data-k=spd]');
      hud.alt = hudBox.querySelector('[data-k=alt]');
      hud.wind = hudBox.querySelector('[data-k=wind]');
      hud.hint = hudBox.querySelector('[data-k=hint]');

      const mkTopBtn = (txt, title, fn) => {
        const b = document.createElement('button');
        b.className = 'bf-btn';
        b.textContent = txt;
        if (title) b.title = title;
        b.addEventListener('click', e => { e.stopPropagation(); fn(b); b.blur(); });
        top.appendChild(b);
        return b;
      };
      bLand = mkTopBtn('Посадка', 'Посадка / взлёт (F / E)', () => { if (sim) sim.requestLand(); });
      bGlide = mkTopBtn('Парить', 'Режим парения (G / Q)', () => { if (sim) sim.toggleGlide(); });
      bPause = mkTopBtn('⏸', 'Пауза (P)', togglePause);
      bHelp = mkTopBtn('?', 'Справка (H)', () => toggleHelp());
      bHelp.classList.add('on');
      bSet = mkTopBtn('⚙', 'Настройки', () => {
        setPanel.classList.toggle('open');
        bSet.classList.toggle('on', setPanel.classList.contains('open'));
        updateCursorClass();
      });
      bExit = mkTopBtn('✕', 'Выход (Esc)', () => api.stop());
      root.appendChild(top);
      root.appendChild(setPanel);

      hud.ret = document.createElement('div');
      hud.ret.className = 'bf-ret';
      hud.ret.innerHTML = '<div class="ln"></div><div class="ring"></div><div class="dot"></div>';
      hud.ln = hud.ret.querySelector('.ln');
      hud.dot = hud.ret.querySelector('.dot');
      root.appendChild(hud.ret);

      hud.altWarn = document.createElement('div');
      hud.altWarn.className = 'bf-alt';
      root.appendChild(hud.altWarn);

      helpEl = document.createElement('div');
      helpEl.className = 'bf-help';
      helpEl.innerHTML =
        '<kbd>W</kbd>/<kbd>S</kbd> скорость · <kbd>A</kbd>/<kbd>D</kbd> крен · <kbd>Space</kbd> взмах/взлёт · <kbd>Shift</kbd> рывок · <kbd>C</kbd> пике<br>' +
        'Мышь — курс и тангаж (<kbd>ЛКМ</kbd> курсор / управление) · <kbd>ПКМ</kbd> осмотр · <kbd>G</kbd>/<kbd>Q</kbd> парение · <kbd>F</kbd>/<kbd>E</kbd> посадка · <kbd>O</kbd> видео · <kbd>I</kbd> скрин 200% · <kbd>H</kbd> справка · <kbd>Esc</kbd> выход';
      root.appendChild(helpEl);

      windEl = document.createElement('canvas');
      windEl.className = 'bf-wind';
      windEl.width = 144;
      windEl.height = 144;
      root.appendChild(windEl);

      if (isTouchDevice()) {
        touchDiv = document.createElement('div');
        touchDiv.className = 'bf-touch';
        root.appendChild(touchDiv);
        const mkTouch = (txt, x, y, holdKey, onTap) => {
          const b = document.createElement('div');
          b.className = 'bf-tb';
          b.textContent = txt;
          b.style.cssText = `left:${x < 0 ? 'auto' : x + 'px'};right:${x < 0 ? (-x) + 'px' : 'auto'};bottom:${y}px`;
          b.addEventListener('pointerdown', e => {
            e.stopPropagation(); e.preventDefault();
            try { b.setPointerCapture(e.pointerId); } catch (_) {}
            if (holdKey) {
              tbtn[holdKey] = true;
              b.classList.add('act');
              if (holdKey === 'climb' && sim && sim.state === 'ground') sim.takeoff();
            }
            if (onTap) onTap();
          });
          const off = () => { if (holdKey) { tbtn[holdKey] = false; b.classList.remove('act'); } };
          b.addEventListener('pointerup', off);
          b.addEventListener('pointercancel', off);
          touchDiv.appendChild(b);
          return b;
        };
        mkTouch('⬆\nвзмах', 14, 94, 'climb');
        mkTouch('⬇\nпике', 14, 22, 'dive');
        mkTouch('⚡\nрывок', 86, 22, 'boost');
        mkTouch('🛬\nсесть', -14, 94, null, () => { if (sim) sim.requestLand(); });
        mkTouch('🕊\nпарить', -14, 22, null, () => { if (sim) sim.toggleGlide(); });
      }
    }

    // --- Панель настроек ---
    function refreshSettings() {
      setPanel.innerHTML = '';
      const head = t => { const h = document.createElement('h4'); h.textContent = t; setPanel.appendChild(h); };
      const addRow = (lbl, el) => {
        const l = document.createElement('label');
        const sp = document.createElement('span');
        sp.textContent = lbl;
        l.append(sp, el);
        setPanel.appendChild(l);
        return el;
      };
      const slider = (lbl, min, max, step, val, fn, fmt) => {
        const r = document.createElement('input');
        r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val;
        const s = document.createElement('span');
        s.style.minWidth = '42px'; s.style.textAlign = 'right';
        const upd = () => { s.textContent = fmt ? fmt(+r.value) : r.value; };
        upd();
        r.oninput = () => { upd(); fn(+r.value); };
        const l = document.createElement('label');
        l.append(lbl, r, s);
        setPanel.appendChild(l);
      };
      const chk = (lbl, val, fn) => {
        const c = document.createElement('input');
        c.type = 'checkbox'; c.checked = !!val;
        c.onchange = () => fn(c.checked);
        return addRow(lbl, c);
      };

      head('Птица' + (G ? ' — ' + G.name : ''));
      const sel = document.createElement('select');
      const birds = listBirds();
      const groups = {};
      if (opts.recipe) {
        const o0 = document.createElement('option');
        o0.value = '__cur';
        o0.textContent = '✨ ' + (opts.recipe.name || 'Текущая');
        sel.appendChild(o0);
      }
      birds.forEach(b => {
        let g = groups[b.group];
        if (!g) { g = groups[b.group] = document.createElement('optgroup'); g.label = b.group; sel.appendChild(g); }
        const o = document.createElement('option');
        o.value = b.id; o.textContent = b.name;
        g.appendChild(o);
      });
      if (curBirdId && [...sel.options].some(o => o.value === curBirdId)) sel.value = curBirdId;
      else if (opts.recipe && curRecipe === opts.recipe) sel.value = '__cur';
      else if (opts.bird && [...sel.options].some(o => o.value === opts.bird)) sel.value = opts.bird;
      sel.onchange = () => {
        api.setBird(sel.value);
        sel.blur();
      };
      addRow('Модель', sel);

      if (opts.scale === 'auto') {
        slider('Размер', 1, 24, 0.5, opts.sizeMul, v => {
          opts.sizeMul = v;
          if (curRecipe) api.setBird(curRecipe, true);
        }, v => '×' + (v / 6).toFixed(1));
      } else {
        slider('Масштаб', 0.5, 16, 0.25, opts.scale, v => {
          opts.scale = v;
          if (curRecipe) api.setBird(curRecipe, true);
        }, v => '×' + v.toFixed(1));
      }

      head('Ветер');
      chk('Влияние ветра', world.wind.enabled, v => {
        world.wind.enabled = v;
        if (!v && sim) { sim.wind[0] = sim.wind[1] = sim.wind[2] = 0; sim.windSpeed = 0; }
      });
      if (world.getWind) {
        chk('Ветер из 3D-сцены', !world.wind.override, v => { world.wind.override = !v; });
      }
      slider('Скорость', 0, 25, 0.5, world.wind.speed, v => {
        world.wind.speed = v; world.wind.override = true;
      }, v => v + ' м/с');
      slider('Откуда, °', 0, 360, 5, world.wind.dirFrom, v => {
        world.wind.dirFrom = v; world.wind.override = true;
      }, v => v + '°');
      slider('Порывы', 0, 1.5, 0.05, world.wind.gust, v => {
        world.wind.gust = v; world.wind.override = true;
      });

      if (!isOverlay) {
        head('Сцена');
        slider('Солнце', -8, 80, 1, opts.sunEl, v => {
          opts.sunEl = v; atm = atmosphere(opts.sunAz, v);
        }, v => v + '°');
        slider('Облака', 0, 1, 0.05, opts.cloud, v => { opts.cloud = v; });
      }

      head('Управление и вид');
      chk('Инверсия тангажа', opts.invertY, v => { opts.invertY = v; });
      slider('Чувствит.', 0.3, 2.5, 0.05, opts.sensitivity, v => { opts.sensitivity = v; }, v => v.toFixed(2));
      chk('Частицы потока', streaks.enabled, v => { streaks.enabled = v; if (!v) streaks.n = 0; });
      const bLock = document.createElement('button');
      bLock.className = 'bf-btn';
      bLock.style.width = '100%';
      bLock.style.marginTop = '6px';
      bLock.textContent = '🖱 Захват мыши (L)';
      bLock.onclick = () => { togglePointerLock(); setPanel.classList.remove('open'); updateCursorClass(); };
      setPanel.appendChild(bLock);
    }

    // --- Размер канваса ---
    let cachedW = 2, cachedH = 2, cssW = 2, cssH = 2;
    const dprMax = opts.dpr || opts.maxDpr || (isOverlay ? (isTouchDevice() ? 1.25 : 1.35) : (isTouchDevice() ? 1.5 : 2));
    const resize = () => {
      const r = root.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, dprMax);
      cssW = Math.max(2, r.width);
      cssH = Math.max(2, r.height);
      cachedW = Math.max(2, Math.round(cssW * dpr));
      cachedH = Math.max(2, Math.round(cssH * dpr));
      if (canvas && (canvas.width !== cachedW || canvas.height !== cachedH)) {
        canvas.width = cachedW;
        canvas.height = cachedH;
      }
    };
    const ro = window.ResizeObserver ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(root);
    window.addEventListener('resize', resize);
    resize();

    // --- Камера ---
    const wcol = [0, 0, 0];
    function updateCamera(dt) {
      if (!sim || !G) return;
      const S = sim;
      const base = camBase() * cam.distMul * (S.state === 'ground' ? 0.8 : 1);
      const k = S.state === 'ground' ? 2.5 : 3.6;
      if (!cam.init) {
        cam.yaw = S.yaw;
        cam.pitch = S.pitch * 0.4;
        cam.dist = base;
      }
      if (!cam.orbActive) {
        const orbRate = cam.orbSnap ? 12 : 3.5;
        cam.orbYaw = damp(cam.orbYaw, 0, orbRate, dt);
        cam.orbPitch = damp(cam.orbPitch, 0, orbRate, dt);
        if (cam.orbSnap && Math.abs(cam.orbYaw) < 0.004 && Math.abs(cam.orbPitch) < 0.004) {
          cam.orbYaw = 0; cam.orbPitch = 0; cam.orbSnap = false;
        }
      }
      cam.yaw = dampAng(cam.yaw, S.yaw, k, dt);
      cam.pitch = damp(cam.pitch, S.pitch * 0.45, 3, dt);
      cam.dist = damp(cam.dist, base * (1 + 0.1 * clamp(S.speed / sim.V0 - 1, 0, 1.5)), 3, dt);
      cam.roll = damp(cam.roll, -S.roll * 0.35 * (1 - clamp(Math.abs(cam.orbYaw) * 1.5, 0, 1)), 4, dt);

      const cYaw = cam.yaw + cam.orbYaw;
      const cPitch = clamp(cam.pitch - cam.orbPitch, -1.25, 0.78);
      const cp = Math.cos(cPitch), fx = Math.sin(cYaw) * cp, fy = Math.sin(cPitch), fz = Math.cos(cYaw) * cp;
      const orbMix = clamp(Math.hypot(cam.orbYaw, cam.orbPitch) * 2.5, 0, 1);
      const up = lerp(0.32 * G.lenM + 0.25 * cam.dist * (S.state === 'ground' ? 0.8 : 0.45), 0.18 * G.lenM, orbMix);
      const lead = 0.5 * G.lenM * (1 - orbMix);
      const tx = S.pos[0] + Math.sin(S.yaw) * lead;
      const ty = S.pos[1] + 0.14 * G.lenM;
      const tz = S.pos[2] + Math.cos(S.yaw) * lead;
      let px = S.pos[0] - fx * cam.dist, py = S.pos[1] - fy * cam.dist + up, pz = S.pos[2] - fz * cam.dist;

      const dx = px - S.pos[0], dy = py - S.pos[1], dz = pz - S.pos[2], dl = Math.hypot(dx, dy, dz) || 1;
      const hitD = world.ray(S.pos[0], S.pos[1] + 0.1 * G.lenM, S.pos[2], dx / dl, dy / dl, dz / dl, dl, Math.max(1.5, G.lenM));
      if (hitD >= 0) {
        const m = Math.max(hitD - 0.3, 0.6 * G.lenM) / dl;
        px = S.pos[0] + dx * m; py = S.pos[1] + dy * m; pz = S.pos[2] + dz * m;
      }
      const floor = world.topAt(px, pz, Infinity) + Math.max(0.5, 0.35 * G.lenM);
      if (py < floor) py = floor;

      if (!cam.init) {
        cam.pos[0] = px; cam.pos[1] = py; cam.pos[2] = pz; cam.init = true;
      } else {
        const a = 1 - Math.exp(-14 * dt);
        cam.pos[0] += (px - cam.pos[0]) * a;
        cam.pos[1] += (py - cam.pos[1]) * a;
        cam.pos[2] += (pz - cam.pos[2]) * a;
        if (cam.pos[1] < floor) cam.pos[1] = floor;
      }
      cam.tgt[0] = tx; cam.tgt[1] = ty; cam.tgt[2] = tz;

      const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
      const rx0 = Math.cos(cYaw), rz0 = -Math.sin(cYaw);
      cam.up[0] = -rx0 * sr; cam.up[1] = cr; cam.up[2] = -rz0 * sr;

      let fdx = tx - cam.pos[0], fdy = ty - cam.pos[1], fdz = tz - cam.pos[2];
      let fl = Math.hypot(fdx, fdy, fdz) || 1;
      fdx /= fl; fdy /= fl; fdz /= fl;
      cam.fwd[0] = fdx; cam.fwd[1] = fdy; cam.fwd[2] = fdz;
      let rrx = fdy * cam.up[2] - fdz * cam.up[1], rry = fdz * cam.up[0] - fdx * cam.up[2], rrz = fdx * cam.up[1] - fdy * cam.up[0];
      let rl = Math.hypot(rrx, rry, rrz) || 1;
      rrx /= rl; rry /= rl; rrz /= rl;
      cam.right[0] = rrx; cam.right[1] = rry; cam.right[2] = rrz;
      cam.upv[0] = rry * fdz - rrz * fdy;
      cam.upv[1] = rrz * fdx - rrx * fdz;
      cam.upv[2] = rrx * fdy - rry * fdx;

      const fbMax = typeof opts.fovBoost === 'number' ? opts.fovBoost : (isOverlay ? 5 : 9);
      const fbDive = typeof opts.fovBoost === 'number' ? opts.fovBoost * 0.5 : (isOverlay ? 3 : 5);
      const fovBoost = fbMax * clamp(S.speed / sim.V0 - 1, 0, 1.4) + (S.mode === 'dive' ? fbDive : 0) + (S.boost ? 2.5 : 0);
      cam.fov = damp(cam.fov, (opts.fov + fovBoost) * DEG, 3, dt);
      cam.tanHalf = Math.tan(cam.fov * 0.5);
    }

    // --- Шаг симуляции и рендера ---
    let raf = 0, last = performance.now(), acc = 0, hudT = 0;
    let pendingBones = null, bonesDirty = false, pendingShadow = null;
    const stepDt = 1 / 60;

    function readInput(dt) {
      const k = c => keys.has(c);
      inp.thrust = k('KeyW') ? 1 : (k('KeyS') ? 0 : 0.5);
      inp.walk = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
      inp.turn = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
      inp.pitchKey = ((k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0)) * (opts.invertY ? -1 : 1);
      inp.flap = k('Space') || tbtn.climb;
      inp.dive = k('KeyC') || k('ControlLeft') || k('ControlRight') || tbtn.dive;
      inp.boost = k('ShiftLeft') || k('ShiftRight') || tbtn.boost;
      const locked = isPtrLocked();
      const aimActive = (locked || mouseAim) && !setPanel.classList.contains('open') && !paused;
      inp.aimX = (aimActive || touchId != null) ? shape(aim.x) : 0;
      inp.aimY = (aimActive || touchId != null) ? shape(aim.y) * (opts.invertY ? -1 : 1) : 0;
      if (locked) {
        aim.x *= Math.exp(-0.9 * dt);
        aim.y *= Math.exp(-0.9 * dt);
      }
    }

    function stepSimulation(dt) {
      if (!running || !sim || !G || !anim) return;
      if (!paused) {
        readInput(dt);
        acc += dt;
        let n = 0;
        while (acc >= stepDt && n < 4) { sim.update(stepDt, inp); acc -= stepDt; n++; }
        if (n === 4) acc = 0;

        updateCamera(dt);

        const S = sim, gnd = S.state === 'ground';
        const pose = anim.update(dt, {
          flap: S.flap,
          flare: S.flare,
          takeoff: S.state === 'takeoff' ? 1 - sstep(0.6, 1.6, S.takeoffT) * 0.6 : 0,
          climb: S.climb,
          brake: S.brake,
          ground: gnd,
          dive: !gnd && (inp.dive || S.pitch < -38 * DEG) && S.state === 'fly',
          glide: S.glideNow && S.state === 'fly',
          roll: S.roll,
          walk: S.walk,
          run: S.run,
          V0: S.V0,
          air: S.rel,
          turb: world.wind.enabled ? clamp(S.windSpeed * 0.08 + (world.wind.gust || 0) * 0.35, 0, 2) : 0
        });
        pendingBones = G.Core.boneMatrices(G.bird, pose);
        bonesDirty = true;

        S.orient();
        const Bs = S.basis(), cc = G.Cc, U = G.U;
        const tx = S.pos[0] - (Bs.MX[0] * cc[0] + Bs.MY[0] * cc[1] + Bs.MZ[0] * cc[2]) * U;
        const ty = S.pos[1] - (Bs.MX[1] * cc[0] + Bs.MY[1] * cc[1] + Bs.MZ[1] * cc[2]) * U;
        const tz = S.pos[2] - (Bs.MX[2] * cc[0] + Bs.MY[2] * cc[1] + Bs.MZ[2] * cc[2]) * U;
        model.set([Bs.MX[0], Bs.MX[1], Bs.MX[2], 0, Bs.MY[0], Bs.MY[1], Bs.MY[2], 0, Bs.MZ[0], Bs.MZ[1], Bs.MZ[2], 0, tx, ty, tz, 1]);

        const sup = world.topAt(S.pos[0], S.pos[2], S.pos[1]);
        const hgt = Math.max(0, S.pos[1] - sup - (gnd ? G.hC : 0));
        const sa = 0.38 * (1 - clamp(hgt / (40 + 10 * G.lenM), 0, 1));
        if (sa > 0.01) {
          world.normal(S.pos[0], S.pos[2], wcol);
          pendingShadow = {
            c: [S.pos[0], sup, S.pos[2]],
            n: wcol.slice(),
            r: G.halfSpan * (gnd ? 0.35 : 0.8) * (1 + hgt * 0.01),
            a: sa,
            fx: Math.sin(S.yaw),
            fz: Math.cos(S.yaw)
          };
        } else {
          pendingShadow = null;
        }

        streaks.update(dt, S, G.lenM, cam);
      } else if (cam.orbActive || Math.abs(cam.orbYaw) > 0.002 || Math.abs(cam.orbPitch) > 0.002 || !cam.init) {
        updateCamera(dt || stepDt);
      }

      const vpW = canvas ? canvas.width : (extGl ? (extGl.drawingBufferWidth || (extGl.canvas && extGl.canvas.width) || cachedW) : cachedW);
      const vpH = canvas ? canvas.height : (extGl ? (extGl.drawingBufferHeight || (extGl.canvas && extGl.canvas.height) || cachedH) : cachedH);
      const aspect = Math.max(2, vpW) / Math.max(2, vpH);
      const near = Math.max(0.05, 0.04 * cam.dist), far = 40000;
      mPerspective(proj, cam.fov, aspect, near, far);
      mLookAt(view, cam.pos, cam.tgt, cam.up);
      mMul(vp, proj, view);
      cam.aspect = aspect;

      camInfo.fovY = cam.fov;
      camInfo.aspect = aspect;
      camInfo.near = near;
      camInfo.far = far;
      camInfo.draw = api.draw;
    }

    function frame(now) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (ctxLost) return;
      if (opts.canRender && !opts.canRender()) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (dt <= 0) return;

      stepSimulation(dt);

      if (renderer && sim && G) {
        if (bonesDirty && pendingBones) {
          renderer.uploadBones(pendingBones);
          bonesDirty = false;
        }
        const rc = {
          pos: cam.pos,
          fwd: cam.fwd,
          right: cam.right,
          up: cam.upv,
          tanHalf: cam.tanHalf,
          aspect: cam.aspect
        };
        renderer.render({
          vp,
          cam: rc,
          atm,
          model,
          time: sim.t,
          windSpeed: sim.windSpeed,
          cloud: opts.cloud,
          shadow: pendingShadow,
          streaks: streaks.n ? streaks : null
        });
      }

      if (opts.onCamera) {
        try { opts.onCamera(camInfo); } catch (e) { console.error('[BirdFlight] onCamera', e); }
      }
      updateHud(dt);
    }

    let lastMode = '';
    function updateHud(dt) {
      if (toastT > 0) {
        toastT -= dt;
        if (toastT <= 0) { toastEl.classList.remove('on'); lastMsg = ''; }
      }
      if (helpEl && helpVisible && helpHideTimer > 0) {
        helpHideTimer -= dt;
        if (helpHideTimer <= 0) {
          helpVisible = false;
          helpEl.style.opacity = '0';
          if (bHelp) bHelp.classList.remove('on');
        }
      }
      if (!sim || !G) return;
      const S = sim;
      if (S.msg && S.msg !== lastMsg) {
        lastMsg = S.msg;
        showToast(S.msg, 1.8);
      }
      if (opts.onState && S.mode !== lastMode) {
        try { opts.onState(S.mode, S); } catch (e) {}
      }
      lastMode = S.mode;
      if (!hud.name) return;

      if (hud.ret) {
        const r = Math.min(cssW, cssH) * 0.42 * 0.5;
        const px = clamp(aim.x, -1, 1) * r * 2;
        const py = -clamp(aim.y, -1, 1) * r * 2;
        if (Math.abs(px - (hud._lx || 0)) > 0.25 || Math.abs(py - (hud._ly || 0)) > 0.25) {
          hud._lx = px; hud._ly = py;
          hud.dot.style.transform = `translate(${px}px,${py}px)`;
          const len = Math.hypot(px, py);
          hud.ln.style.transform = `rotate(${Math.atan2(py, px)}rad) scaleX(${len})`;
        }
      }

      hudT += dt;
      if (hudT < 0.1) return;
      hudT = 0;

      if (hud._name !== G.name) { hud._name = G.name; hud.name.textContent = G.name; }
      const stTxt = LABELS[S.mode] || S.mode;
      if (hud._state !== stTxt) { hud._state = stTxt; hud.state.textContent = stTxt; }

      const spdMps = S.state === 'ground' ? Math.hypot(S.slide[0], S.slide[1]) : Math.hypot(S.vel[0], S.vel[1], S.vel[2]);
      const spdTxt = Math.round(spdMps * 3.6) + ' км/ч';
      if (hud._spd !== spdTxt) { hud._spd = spdTxt; hud.spd.textContent = spdTxt; }

      const altTxt = Math.max(0, Math.round(S.agl - G.hC)) + ' м';
      if (hud._alt !== altTxt) { hud._alt = altTxt; hud.alt.textContent = altTxt; }

      const wTxt = world.wind.enabled ? (S.windSpeed.toFixed(1) + ' м/с') : 'Выкл';
      if (hud._wTxt !== wTxt) { hud._wTxt = wTxt; hud.wind.textContent = wTxt; }

      const gnd = S.state === 'ground';
      let hintTxt = '';
      if (S.outside) hintTxt = 'Край карты';
      else if (S.state === 'landing') hintTxt = 'Заход… (F/E — отмена)';
      else if (gnd) hintTxt = 'Space / F — взлёт';
      if (hud._hint !== hintTxt) { hud._hint = hintTxt; hud.hint.textContent = hintTxt; }

      if (bLand) {
        const landTxt = gnd ? 'Взлёт' : S.state === 'landing' ? 'Отмена' : S.state === 'takeoff' ? 'Взлёт…' : 'Посадка';
        if (hud._land !== landTxt) { hud._land = landTxt; bLand.textContent = landTxt; }
        const warnOn = S.state === 'landing';
        if (hud._warn !== warnOn) { hud._warn = warnOn; bLand.classList.toggle('warn', warnOn); }
      }
      if (bGlide && hud._glide !== S.glideLock) {
        hud._glide = S.glideLock;
        bGlide.classList.toggle('on', S.glideLock);
      }

      if (hud.altWarn) {
        const low = !gnd && S.hAgl < 12 * G.lenM && S.state === 'fly';
        if (hud._low !== low) { hud._low = low; hud.altWarn.classList.toggle('on', low); }
        if (low) {
          const alt2Txt = Math.max(0, Math.round(S.hAgl)) + ' м до земли';
          if (hud._alt2 !== alt2Txt) { hud._alt2 = alt2Txt; hud.altWarn.textContent = alt2Txt; }
        }
      }

      if (windEl) {
        windEl.style.opacity = world.wind.enabled ? '1' : '0.35';
        const c = windEl.getContext('2d'), w = windEl.width, cx = w * 0.5;
        c.clearRect(0, 0, w, w);
        c.fillStyle = 'rgba(10,16,24,.56)';
        c.beginPath(); c.arc(cx, cx, cx - 4, 0, TAU); c.fill();
        c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 2; c.stroke();
        if (world.wind.enabled) {
          const a = Math.atan2(S.wind[0], S.wind[2]) - S.yaw;
          const len = Math.min(54, 14 + S.windSpeed * 4.5);
          c.save();
          c.translate(cx, cx);
          c.rotate(-a + PI);
          c.strokeStyle = '#f2b84b'; c.fillStyle = '#f2b84b'; c.lineWidth = 3;
          c.beginPath(); c.moveTo(0, len * 0.45); c.lineTo(0, -len * 0.45); c.stroke();
          c.beginPath(); c.moveTo(-6, -len * 0.45 + 9); c.lineTo(0, -len * 0.45 - 4); c.lineTo(6, -len * 0.45 + 9); c.fill();
          c.restore();
        }
        c.fillStyle = 'rgba(232,238,245,.8)';
        c.font = '600 17px system-ui';
        c.textAlign = 'center';
        c.fillText('ветер', cx, 22);
      }
    }

    function onApply(e) {
      try {
        if (e.detail && e.detail.recipe && running && Core) api.setBird(e.detail.recipe);
      } catch (_) {}
    }
    window.addEventListener('wm:bird-apply', onApply);

    // --- Публичный API экземпляра ---
    const api = {
      get sim() { return sim; },
      get world() { return world; },
      get bird() { return G; },
      step(dt) {
        if (!running) return camInfo;
        const d = clamp(dt || stepDt, 1e-4, 0.05);
        stepSimulation(d);
        updateHud(d);
        return camInfo;
      },
      toast(txt, sec) { showToast(txt, sec); },
      setRecordStatus(txt) {
        if (!recEl) return;
        if (txt) { recEl.textContent = txt; recEl.classList.add('on'); }
        else { recEl.textContent = ''; recEl.classList.remove('on'); }
      },
      draw(glArg, ctx) {
        if (!running || !sim || !G) return;
        const targetGL = glArg || (birdGL ? birdGL.gl : null);
        if (!targetGL) return;
        ctx = ctx || {};
        if (!birdGL || birdGL.gl !== targetGL || !targetGL.isProgram(birdGL.pBird)) {
          if (birdGL && birdGL.gl === targetGL) try { birdGL.dispose(); } catch (e) {}
          birdGL = createBirdGL(targetGL, {
            external: true,
            toneMap: opts.toneMap != null ? !!opts.toneMap : true
          });
          birdGL.setMesh(G.bird, G.U);
          bonesDirty = true;
        }
        if (bonesDirty && pendingBones) {
          birdGL.uploadBones(pendingBones);
          bonesDirty = false;
        }
        birdGL.drawFrame({
          vp: ctx.vp || vp,
          eye: ctx.eye || cam.pos,
          model,
          shadow: ctx.shadow === false ? null : (ctx.shadow || pendingShadow),
          streaks: ctx.streaks === false ? null : (streaks.n ? streaks : null),
          env: ctx,
          restoreTextureUnit: ctx.restoreTextureUnit
        });
      },
      setBird(src, keepSettings) {
        if (!Core) return;
        let rec = null, nextId = curBirdId;
        if (src === '__cur') {
          rec = opts.recipe;
          nextId = '__cur';
        } else if (typeof src === 'number') {
          const entry = listBirds()[src];
          if (entry) { rec = entry.get(); nextId = entry.id; }
        } else if (src && typeof src === 'object') {
          rec = src;
          if (!keepSettings) {
            opts.recipe = src;
            nextId = '__cur';
          }
        } else {
          const entry = resolveRecipeEntry(src);
          if (entry) { rec = entry.recipe; nextId = entry.id; }
        }
        if (!rec) return;
        try {
          const hadSim = !!sim;
          const keep = hadSim ? {
            pos: sim.pos.slice(), yaw: sim.yaw, state: sim.state,
            vel: sim.vel.slice(), speed: sim.speed, pitch: sim.pitch, roll: sim.roll
          } : null;
          curBirdId = nextId;
          initBird(rec);
          if (keep) {
            Object.assign(sim, {
              pos: keep.pos, yaw: keep.yaw, vel: keep.vel, speed: keep.speed,
              pitch: keep.pitch, roll: keep.roll,
              state: keep.state === 'takeoff' ? 'fly' : keep.state
            });
            if (sim.state === 'ground') sim.pos[1] = world.topAt(sim.pos[0], sim.pos[2], Infinity) + G.hC;
          }
          bonesDirty = true;
          cam.init = false;
          stepSimulation(0);
          if (!keepSettings) refreshSettings();
        } catch (e) {
          fail(e);
        }
      },
      setWorld(w) {
        worldSrc = w || makeProceduralWorld();
        const keepWind = world.wind;
        world = makeWorld(worldSrc, keepWind);
        if (renderer) renderer.setWorld(world);
        if (G) {
          sim = createSim(world, G, V0());
          spawn();
          stepSimulation(0);
        }
        refreshSettings();
      },
      setWind(w) { Object.assign(world.wind, w || {}); },
      setEnv(e) {
        if (!e) return;
        if (renderer) renderer.setEnv(e);
        if (birdGL) birdGL.setEnv(e);
      },
      land() { if (sim && sim.state === 'fly') sim.requestLand(); },
      takeoff() { if (sim) sim.takeoff(); },
      toggleLand() { if (sim) sim.requestLand(); },
      reset() {
        spawn();
        if (sim) { sim.flap = 0.55; showToast('Сброс', 1.4); }
        stepSimulation(0);
      },
      getState() {
        if (!sim || !G) return null;
        return {
          state: sim.state, mode: sim.mode, bird: G.name,
          pos: sim.pos.slice(), speed: sim.speed, yaw: sim.yaw,
          pitch: sim.pitch, roll: sim.roll, agl: sim.agl - G.hC, wind: sim.wind.slice()
        };
      },
      stop() {
        if (!running) return;
        running = false;
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('keyup', onKeyUp, true);
        window.removeEventListener('blur', onBlur);
        window.removeEventListener('resize', resize);
        window.removeEventListener('wm:bird-apply', onApply);
        document.removeEventListener('pointerlockchange', onLockChange);
        if (document.pointerLockElement === surface) {
          try { document.exitPointerLock(); } catch (_) {}
        }
        if (ro) ro.disconnect();
        if (renderer) renderer.dispose();
        if (birdGL) birdGL.dispose();
        renderer = null; birdGL = null; pendingBones = null; pendingShadow = null;
        G = null; anim = null; sim = null; world = null; worldSrc = null;
        root.remove();
        if (current === api) current = null;
        try { if (opts.onExit) opts.onExit(); } catch (e) { console.error(e); }
        try { if (opts.onClose) opts.onClose(); } catch (e) { console.error(e); }
        try { window.dispatchEvent(new CustomEvent('wm:birdflight-exit')); } catch (_) {}
      }
    };

    function finishInit(core) {
      if (!running) return;
      Core = core;
      let recipe = null;
      if (opts.recipe) {
        recipe = opts.recipe;
        curBirdId = '__cur';
      } else {
        const entry = resolveRecipeEntry(opts.bird || ('def:' + opts.preset));
        if (entry) {
          recipe = entry.recipe;
          curBirdId = entry.id;
        }
      }
      if (!recipe) { fail(new Error('Нет рецепта птицы')); return; }
      initBird(recipe);
      refreshSettings();
      updateCursorClass();
      stepSimulation(0);
      updateHud(0.15);
      if (!opts.manualStep) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
      surface.focus();
    }

    if (Core) {
      finishInit(Core);
    } else {
      loadBirdCore(opts.birdEditorUrl || opts.birdEditorSrc, (err, core) => {
        if (err) fail(err);
        else finishInit(core);
      });
    }

    return api;
  }

  // ===========================================================================
  // 8. ПУБЛИЧНОЕ API
  // ===========================================================================
  function start(userOpts) {
    if (current) current.stop();
    const opts = Object.assign({}, DEFAULTS, userOpts || {});
    ensureStyle();
    current = createInstance(opts);
    return current;
  }

  const isActive = () => !!current;
  WM.birdFlight = {
    _loaded: true,
    version: '2.0',
    start,
    stop() { if (current) current.stop(); },
    isActive,
    isRunning: isActive,
    getInstance: () => current,
    listBirds,
    setBird(r) { if (current) current.setBird(r); },
    setWorld(w) { if (current) current.setWorld(w); },
    setWind(o) { if (current) current.setWind(o); },
    getState() { return current ? current.getState() : null; },
    makeProceduralWorld,
    createDemoWorld: makeProceduralWorld,
    worldFromSlice3d,
    makeWorld,
    createWorld: makeWorld,
    _internals: { makeWorld, makeProceduralWorld, createSim, loadBird, createAnimator, blendPoses, basis, createStreaks }
  };

  WM.slice3d = WM.slice3d || {};
  WM.slice3d.openBirdFlight = WM.birdFlight.start;
})();
