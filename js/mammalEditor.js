(function () {
  'use strict';
  const WM = window.WM = window.WM || {};

  // ===========================================================================
  // 1. MAMMAL CORE — ЧИСТАЯ ГЕОМЕТРИЯ И АНИМАЦИЯ (без DOM/GL). toString() этой функции уходит в экспорт.
  // ===========================================================================
  function createMammalCore() {
    const TAU = Math.PI * 2, DEG = Math.PI / 180;
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const lerp = (a, b, t) => a + (b - a) * t;
    const sstep = (a, b, x) => { const t = clamp((x - a) / ((b - a) || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
    const hsh = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const len3 = a => Math.hypot(a[0], a[1], a[2]);
    const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const rotX = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
    const rotZ = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; };
    const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    const clone = o => JSON.parse(JSON.stringify(o));
    const bump = (t, c, w) => Math.exp(-Math.pow((t - c) / w, 2));
    const fract = x => x - Math.floor(x);

    // ---------- цвета ----------
    const _hc = {};
    function hexc(h) {
      if (Array.isArray(h)) return h;
      let r = _hc[h]; if (r) return r;
      let s = String(h || '#888888').replace('#', '');
      if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
      const n = parseInt(s, 16) || 0;
      r = _hc[h] = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
      return r;
    }
    const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    const scal = (a, k) => [clamp(a[0] * k, 0, 1), clamp(a[1] * k, 0, 1), clamp(a[2] * k, 0, 1)];

    function dmerge(base, over) {
      if (over === undefined || over === null) return clone(base);
      if (Array.isArray(base) || typeof base !== 'object' || base === null) return clone(over);
      const out = {};
      for (const k in base) out[k] = (over && k in over) ? dmerge(base[k], over[k]) : clone(base[k]);
      for (const k in over) if (!(k in base)) out[k] = clone(over[k]);
      return out;
    }

    // ---------- профили туловища/головы (станции: [t, полуширина, полувысота, смещение Y]) ----------
    const S = {
      body: {
        canine: [[0, 0.05, 0.07, 0], [0.1, 0.1, 0.135, 0], [0.26, 0.115, 0.15, 0], [0.46, 0.1, 0.132, 0.01], [0.68, 0.115, 0.165, 0.005], [0.87, 0.12, 0.178, 0.005], [1, 0.085, 0.135, 0.005]],
        feline: [[0, 0.05, 0.065, 0], [0.1, 0.092, 0.12, 0], [0.28, 0.105, 0.132, 0], [0.5, 0.09, 0.112, 0.004], [0.7, 0.1, 0.13, 0.01], [0.88, 0.108, 0.145, 0.012], [1, 0.078, 0.11, 0]],
        bear: [[0, 0.085, 0.1, 0], [0.1, 0.15, 0.17, 0.01], [0.28, 0.17, 0.2, 0.02], [0.5, 0.17, 0.205, 0.03], [0.7, 0.18, 0.235, 0.04], [0.88, 0.17, 0.235, 0.03], [1, 0.12, 0.18, 0]],
        ungulate: [[0, 0.06, 0.09, 0], [0.1, 0.105, 0.15, 0], [0.3, 0.115, 0.168, 0], [0.5, 0.11, 0.168, 0], [0.7, 0.115, 0.178, 0.004], [0.88, 0.108, 0.17, 0.004], [1, 0.08, 0.14, 0]],
        horse: [[0, 0.08, 0.11, 0], [0.1, 0.13, 0.17, 0.005], [0.3, 0.14, 0.19, 0.005], [0.52, 0.135, 0.195, 0.005], [0.72, 0.14, 0.205, 0.01], [0.9, 0.125, 0.185, 0.01], [1, 0.095, 0.15, 0.005]],
        round: [[0, 0.08, 0.1, 0], [0.12, 0.13, 0.16, 0], [0.3, 0.15, 0.19, 0], [0.55, 0.135, 0.17, 0], [0.8, 0.105, 0.14, 0], [1, 0.07, 0.1, 0]],
        giraffe: [[0, 0.06, 0.09, 0], [0.12, 0.1, 0.14, 0], [0.3, 0.115, 0.17, 0.02], [0.5, 0.11, 0.17, 0.04], [0.7, 0.11, 0.18, 0.07], [0.88, 0.1, 0.17, 0.08], [1, 0.08, 0.14, 0.07]],
        stocky: [[0, 0.07, 0.09, 0], [0.12, 0.13, 0.16, 0], [0.3, 0.15, 0.185, 0], [0.55, 0.15, 0.19, 0], [0.78, 0.155, 0.2, 0.01], [0.92, 0.14, 0.18, 0.005], [1, 0.1, 0.14, 0]]
      },
      head: {
        canine: [[0, 0.62, 0.78, 0], [0.16, 0.95, 0.96, 0.02], [0.36, 1, 1, 0.02], [0.52, 0.7, 0.64, -0.05], [0.76, 0.5, 0.44, -0.1], [1, 0.38, 0.3, -0.12]],
        feline: [[0, 0.7, 0.8, 0], [0.2, 0.97, 1, 0.02], [0.45, 1, 0.95, 0], [0.7, 0.8, 0.66, -0.1], [1, 0.6, 0.46, -0.15]],
        bear: [[0, 0.65, 0.75, 0], [0.2, 0.95, 1, 0], [0.45, 1, 0.95, 0], [0.62, 0.68, 0.58, -0.1], [0.85, 0.55, 0.45, -0.16], [1, 0.46, 0.38, -0.18]],
        deer: [[0, 0.72, 0.85, 0], [0.2, 1, 1, 0], [0.5, 0.68, 0.7, -0.08], [0.8, 0.54, 0.54, -0.13], [1, 0.5, 0.5, -0.16]],
        horse: [[0, 0.7, 0.9, 0], [0.18, 1, 1, 0], [0.5, 0.62, 0.72, -0.1], [0.85, 0.54, 0.62, -0.18], [1, 0.6, 0.66, -0.2]],
        rodent: [[0, 0.7, 0.8, 0], [0.22, 1, 1, 0], [0.55, 0.85, 0.8, -0.05], [0.82, 0.55, 0.52, -0.1], [1, 0.4, 0.38, -0.12]],
        boar: [[0, 0.7, 0.85, 0], [0.2, 1, 1, 0.02], [0.5, 0.75, 0.7, -0.08], [0.8, 0.62, 0.55, -0.14], [1, 0.62, 0.55, -0.16]]
      }
    };

    const PAT = () => ({ type: 'none', col: '#2a1c12', scale: 8, amount: 0.3, v0: 0, v1: 1 });
    const CS = (top, mid, bot, extra) => Object.assign({ top, mid: mid || top, bot, a: 0.36, b: 0.64, soft: 0.14, layers: [], pattern: PAT() }, extra || {});

    // ---------- рецепт по умолчанию: серый волк ----------
    const DEFAULT = {
      name: 'Зверь', size: 0.95,
      style: { flat: true, faceColor: false, jitter: 0.05, detail: 1.0, ao: 0.16, metaball: true, fusion: 1.0 },
      body: { type: 'canine', len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, square: 2.2, seg: 9, rings: 10, stations: S.body.canine, colors: CS('#5d5851', '#8a8276', '#d3cab8') },
      neck: { type: 'canine', len: 0.3, segs: 3, a0: 34, a1: 22, s: 0, thick0: 0.115, thick1: 0.078, w: 0.95, attach: 0.9, drop: 0.25, seg: 8, colors: CS('#5d5851', '#8a8276', '#d3cab8') },
      head: {
        type: 'canine', len: 0.3, w: 0.075, h: 0.085, brow: 0, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0, crown: 0, square: 2.3,
        offsetZ: -0.03, offsetY: 0, pitch: 24, seg: 8, rings: 9, stations: S.head.canine,
        jaw: { len: 0.92, h: 0.8, w: 0.85 },
        nose: { on: true, size: 0.026, col: '#17120f' },
        eye: { size: 0.0165, col: '#17100a', iris: '#c98f2a', irisOn: true, pupil: 'round', u: 0.52, v: 0.34, glint: true },
        colors: CS('#5d5851', '#8a8276', '#d3cab8')
      },
      ears: { type: 'pointed', on: true, len: 0.13, w: 0.045, thick: 0.012, tip: 0.85, t: 0.2, v: 0.2, out: 22, back: 8, droop: 0, side: 0, seg: 6, outer: '#5d5851', inner: '#d9b9a3', rim: '#2e2a26', innerSize: 0.7 },
      horns: { type: 'none', len: 0.25, thick: 0.018, t: 0.2, v: 0.16, out: 35, back: 12, pitch: 40, inward: 20, tines: 4, tineLen: 0.45, tineStart: 0.3, tineAngle: 55, crown: 0, palm: 0, ridges: 0, seg: 6, base: '#d8cdb2', tip: '#a29676', ring: '#7e7258', tuft: '#2a2018', tuftSize: 0 },
      tail: { type: 'bushy', on: true, len: 0.5, segs: 4, a0: -12, a1: -48, s: 6, root: 0.045, mid: 0.075, tip: 0.016, midAt: 0.45, attach: 0.04, tuft: 0, seg: 7, colors: CS('#5d5851', '#8a8276', '#d3cab8') },
      legs: {
        type: 'canine', on: true, stance: 'digitigrade', segRings: 2, seg: 6, blend: 0.55, drop: 0.35, flat: 0.82, slack: 1.15,
        fore: { reach: 0.58, t: 0.8, x: 0.72, r: [0.062, 0.042, 0.03, 0.027], bulge: 1.1, ang: [-20, 18, -8], frac: [0.38, 0.36, 0.26], pawAng: 90, pawLen: 0.07, pawW: 0.034, pawH: 0.03 },
        hind: { reach: 0.6, t: 0.2, x: 0.78, r: [0.088, 0.05, 0.032, 0.028], bulge: 1.2, ang: [38, -48, 14], frac: [0.36, 0.34, 0.3], pawAng: 90, pawLen: 0.075, pawW: 0.034, pawH: 0.03 },
        paw: { type: 'paw', blend: 0, col: '#3a332d', claws: 0.4, clawLen: 0.022, clawCol: '#1f1a16', hoofH: 0.04, hoofW: 1.25, hoofCol: '#2a2420' },
        colors: CS('#5d5851', '#6f6a60', '#8f8878')
      },
      fur: [],
      anim: {
        speed: 1,
        idle: { breath: 0.02, breathRate: 0.35, look: 22, lookRate: 0.12, earTwitch: 1, earRate: 0.25, tailSway: 10, tailRate: 0.5, tailWag: 0, blinkEvery: 3.5, shift: 0.3, pant: 0 },
        graze: { depth: 0.9, bite: 8, biteRate: 0.4, tailSway: 8, earTwitch: 1 },
        walk: { crouch: 0.05, speed: 0, fr: 0.15, duty: 0.66, stride: 0.8, lift: 0.1, bob: 0.02, spine: 3, lateral: 5, nod: 5, headLevel: 0.7, tailSway: 10, tailLift: 0, toe: 25, metaSwing: 12, metaFlex: 20, offs: [0, 0.25, 0.5, 0.75] },
        trot: { crouch: 0.07, speed: 0, fr: 1.2, duty: 0.5, stride: 1.0, lift: 0.14, bob: 0.035, spine: 2, lateral: 2, nod: 3, headLevel: 0.85, tailSway: 6, tailLift: 8, toe: 30, metaSwing: 12, metaFlex: 28, offs: [0, 0.5, 0.5, 0] },
        gallop: { crouch: 0.09, speed: 0, fr: 4, duty: 0.33, stride: 1.25, lift: 0.2, bob: 0.08, spine: 16, lateral: 2, nod: 8, headLevel: 0.6, tailSway: 3, tailLift: 14, toe: 35, metaSwing: 14, metaFlex: 34, pitch: 6, offs: [0, 0.55, 0.15, 0.7] }
      }
    };

    const normLayer = L => Object.assign({ name: 'Акцент', shape: 'ellipse', u0: 0.3, u1: 0.6, v0: 0.4, v1: 0.9, col: '#ffffff', soft: 0.06, speck: 0, on: true, face: 'top' }, L || {});
    const normColors = c => { c.layers = (c.layers || []).map(normLayer); c.pattern = Object.assign(PAT(), c.pattern || {}); return c; };
    const FUR_DEF = { name: 'Шерсть', on: true, where: 'neck', u0: 0.1, u1: 0.95, v0: 0, v1: 0.5, rows: 4, cols: 3, len: 0.1, width: 0.045, out: 0.5, sweep: 0.9, droop: 0.2, curl: 0, lenEnd: 0.6, jitter: 0.25, col: '#3a2a1a', col2: '#2a1c10', mix: 0.3 };

    function prepare(recipe) {
      const rec = recipe || {};
      const R = dmerge(DEFAULT, rec);
      ['body', 'neck', 'head', 'tail', 'legs'].forEach(k => normColors(R[k].colors));
      R.body.stations = (rec.body && rec.body.stations) ? clone(rec.body.stations) : clone(DEFAULT.body.stations);
      R.head.stations = (rec.head && rec.head.stations) ? clone(rec.head.stations) : clone(DEFAULT.head.stations);
      R.fur = (rec.fur || []).map(f => Object.assign({}, FUR_DEF, f));
      return R;
    }

    // ---------- слои-акценты ----------
    const edge = (d, soft) => sstep(-soft, soft, d);
    function layerMask(L, u, v) {
      const soft = Math.max(0.004, L.soft != null ? L.soft : 0.05);
      const u0 = Math.min(L.u0, L.u1), u1 = Math.max(L.u0, L.u1), v0 = Math.min(L.v0, L.v1), v1 = Math.max(L.v0, L.v1);
      const eu0 = u0 <= 0.001, eu1 = u1 >= 0.999, ev0 = v0 <= 0.001, ev1 = v1 >= 0.999;
      let m;
      if (L.shape === 'rect') {
        m = (eu0 ? 1 : edge(u - u0, soft)) * (eu1 ? 1 : edge(u1 - u, soft)) * (ev0 ? 1 : edge(v - v0, soft)) * (ev1 ? 1 : edge(v1 - v, soft));
      } else {
        let cu = (u0 + u1) / 2, ru = Math.max(1e-3, (u1 - u0) / 2), cv = (v0 + v1) / 2, rv = Math.max(1e-3, (v1 - v0) / 2);
        if (eu0 && eu1) { cu = 0.5; ru = 1e3; } else if (eu0) { cu = 0; ru = Math.max(1e-3, u1); } else if (eu1) { cu = 1; ru = Math.max(1e-3, 1 - u0); }
        if (ev0 && ev1) { cv = 0.5; rv = 1e3; } else if (ev0) { cv = 0; rv = Math.max(1e-3, v1); } else if (ev1) { cv = 1; rv = Math.max(1e-3, 1 - v0); }
        const d = Math.hypot((u - cu) / ru, (v - cv) / rv);
        const sf = soft / Math.min(ru, rv, 0.5);
        m = 1 - sstep(1 - sf, 1 + sf, d);
      }
      if (L.speck > 0) m *= hsh(u * 53.1 + 1.7, v * 41.3 + 3.1) < L.speck ? 1 : 0;
      return m;
    }
    function applyLayers(col, layers, u, v) {
      if (!layers || !layers.length) return col;
      for (let i = 0; i < layers.length; i++) {
        const L = layers[i];
        if (L.on === false) continue;
        const m = layerMask(L, u, v);
        if (m > 0.003) col = mixc(col, hexc(L.col), m);
      }
      return col;
    }
    const vn = (x, y) => {
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      return lerp(lerp(hsh(ix, iy), hsh(ix + 1, iy), sx), lerp(hsh(ix, iy + 1), hsh(ix + 1, iy + 1), sx), sy);
    };

    // ---------- окраска поверхности (u вдоль части, v вокруг: 0 = верх, 1 = низ) ----------
    function paintSurface(c, u, v) {
      const s = Math.max(0.01, c.soft || 0.12);
      const a = c.a != null ? c.a : 0.36, b = c.b != null ? c.b : 0.64;
      let col = hexc(c.top);
      col = mixc(col, hexc(c.mid || c.top), sstep(a - s, a + s, v));
      col = mixc(col, hexc(c.bot || '#e8dcc4'), sstep(b - s, b + s, v));
      const pat = c.pattern;
      if (pat && pat.type && pat.type !== 'none' && pat.amount > 0) {
        let m = 0;
        const sc = Math.max(1, pat.scale);
        if (pat.type === 'bars') {
          const wob = (vn(u * 7.3, v * 4.1) - 0.5) * 0.12;
          m = sstep(1 - pat.amount - 0.06, 1 - pat.amount + 0.06, Math.sin((u + wob) * sc * TAU) * 0.5 + 0.5);
        } else if (pat.type === 'spots') {
          const cu = u * sc * 2, cv = v * sc * 1.1, iu = Math.floor(cu), iv = Math.floor(cv);
          const d = Math.hypot(cu - iu - 0.5, cv - iv - 0.5);
          m = (hsh(iu, iv) < pat.amount ? 1 : 0) * (1 - sstep(0.16, 0.34, d));
        } else if (pat.type === 'rosettes') {
          const cu = u * sc * 1.6, cv = v * sc * 0.9, iu = Math.floor(cu), iv = Math.floor(cv);
          const d = Math.hypot(cu - iu - 0.5, cv - iv - 0.5);
          m = (hsh(iu + 2.3, iv) < pat.amount * 1.3 ? 1 : 0) * sstep(0.15, 0.21, d) * (1 - sstep(0.27, 0.35, d));
        } else if (pat.type === 'streaks') {
          const cu = u * sc * 2.4, cv = v * sc * 0.9, iu = Math.floor(cu), iv = Math.floor(cv);
          const fu = cu - iu - 0.5, fv = cv - iv - 0.5;
          m = (hsh(iu + 3.1, iv) < pat.amount * 1.4 ? 1 : 0) * (1 - sstep(0.12, 0.3, Math.abs(fv))) * (1 - sstep(0.3, 0.5, Math.abs(fu)));
        } else if (pat.type === 'patches') {
          const n = 0.62 * vn(u * sc * 0.9, v * sc * 0.55) + 0.38 * vn(u * sc * 2.1 + 7, v * sc * 1.2 + 3);
          const th = 0.78 - pat.amount * 0.5;
          m = sstep(th - 0.035, th + 0.035, n);
        } else if (pat.type === 'giraffe') {
          const cu = u * sc * 1.5, cv = v * sc * 0.85, iu = Math.floor(cu), iv = Math.floor(cv);
          let d1 = 9, d2 = 9;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const px = iu + dx + hsh(iu + dx, iv + dy), py = iv + dy + hsh(iv + dy + 5.1, iu + dx);
            const d = Math.hypot(cu - px, cv - py);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          const gap = lerp(0.2, 0.04, clamp(pat.amount, 0, 1));
          m = sstep(gap * 0.45, gap, d2 - d1);
        }
        m *= sstep((pat.v0 || 0) - 0.06, (pat.v0 || 0) + 0.06, v) * (1 - sstep((pat.v1 == null ? 1 : pat.v1) - 0.06, (pat.v1 == null ? 1 : pat.v1) + 0.06, v));
        if (m > 0) col = mixc(col, hexc(pat.col), m * 0.92);
      }
      return applyLayers(col, c.layers, u, v);
    }

    // ---------- Catmull-Rom ----------
    const cr1 = (a, b, c, d, t) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
    function sampleList(list, count) {
      const m = list.length, out = [];
      for (let k = 0; k < count; k++) {
        const f = k / (count - 1) * (m - 1);
        const i = Math.min(m - 2, Math.floor(f)), t = f - i;
        const a = list[Math.max(i - 1, 0)], b = list[i], c = list[i + 1], d = list[Math.min(i + 2, m - 1)];
        const r = [];
        for (let q = 0; q < b.length; q++) r.push(cr1(a[q], b[q], c[q], d[q], t));
        out.push(r);
      }
      return out;
    }
    function stationAt(list, t) {
      const m = list.length;
      let i = 0; while (i < m - 2 && list[i + 1][0] < t) i++;
      const a = list[i], b = list[i + 1], k = clamp((t - a[0]) / ((b[0] - a[0]) || 1e-6), 0, 1);
      return a.map((v, q) => lerp(v, b[q], k));
    }
    // сглаживание цепочки точек и радиусов (как smoothPath в treeEditor)
    function smoothPath(pts, rad, subdiv) {
      subdiv = subdiv | 0;
      if (subdiv <= 0 || pts.length < 2) return { pts, rad };
      const outP = [], outR = [], n = pts.length;
      for (let i = 0; i < n - 1; i++) {
        const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, n - 1)];
        const r0 = rad[Math.max(i - 1, 0)], r1 = rad[i], r2 = rad[i + 1], r3 = rad[Math.min(i + 2, n - 1)];
        for (let k = 0; k <= subdiv; k++) {
          const t = k / (subdiv + 1);
          outP.push([cr1(p0[0], p1[0], p2[0], p3[0], t), cr1(p0[1], p1[1], p2[1], p3[1], t), cr1(p0[2], p1[2], p2[2], p3[2], t)]);
          outR.push(Math.max(0.0015, cr1(r0, r1, r2, r3, t)));
        }
      }
      outP.push(pts[n - 1].slice()); outR.push(rad[n - 1]);
      return { pts: outP, rad: outR };
    }

    // веса костей: до 4 влияний на вершину
    const BW1 = i => [[i, i, i, i], [1, 0, 0, 0]];
    const BW2 = (a, b, t) => (t <= 0.001 ? BW1(a) : t >= 0.999 ? BW1(b) : [[a, b, a, a], [1 - t, t, 0, 0]]);
    function BWmix(list) {
      const m = {};
      for (let k = 0; k < list.length; k++) { const w = list[k][1]; if (w > 1e-4) m[list[k][0]] = (m[list[k][0]] || 0) + w; }
      const e = Object.keys(m).map(k => [+k, m[k]]).sort((a, b) => b[1] - a[1]).slice(0, 4);
      let s = 0; for (let k = 0; k < e.length; k++) s += e[k][1];
      const I = [0, 0, 0, 0], W = [0, 0, 0, 0];
      if (!e.length) { W[0] = 1; return [I, W]; }
      for (let k = 0; k < e.length; k++) { I[k] = e[k][0]; W[k] = e[k][1] / s; }
      return [I, W];
    }
    const bwList = b => { const o = []; for (let k = 0; k < 4; k++) if (b[1][k] > 0) o.push([b[0][k], b[1][k]]); return o; };

    // =======================================================================
    // СБОРКА МЕША: рецепт -> {P,N,C,BI,BW,PART, bones, limbs}
    // part: 0 туловище, 1 шея, 2 голова, 3 нижняя челюсть, 4 уши, 5 хвост, 6 ноги, 7 глаза, 8 рога, 9 шерсть/грива, 10 лапы/копыта, 11 нос
    // =======================================================================
    function build(recipeIn, lod) {
      lod = lod | 0;
      const R = prepare(recipeIn);
      const flat = !!R.style.flat, faceCol = !!R.style.faceColor, jit = R.style.jitter || 0;
      const det = clamp(R.style.detail != null ? R.style.detail : 1, 0.2, 1.2);
      const df = det * ([1, 0.68, 0.45][lod] || 1);
      const segN = (base, mn) => Math.max(mn || 4, Math.round(base * df));
      const useMeta = R.style.metaball !== false;
      const fusion = clamp(R.style.fusion != null ? R.style.fusion : 1.0, 0, 2.5);

      const P = [], N = [], C = [], BI = [], BWt = [], PART = [];
      const bones = [], bi = {};
      function bone(name, parent, pivot) {
        bi[name] = bones.length;
        bones.push({ name, parent: parent == null ? -1 : (typeof parent === 'number' ? parent : bi[parent]), pivot: pivot.slice() });
        return bi[name];
      }
      let triCount = 0;
      const V = (p, n, c, b) => ({ p, n, c, b });
      function tri(a, b, c, part) {
        let na = a.n, nb = b.n, nc = c.n;
        if (flat) {
          let fn = nrm(cross(sub(b.p, a.p), sub(c.p, a.p)));
          if (dot(fn, add(add(na, nb), nc)) < 0) fn = [-fn[0], -fn[1], -fn[2]];
          na = nb = nc = fn;
        }
        let ca = a.c, cb = b.c, cc = c.c;
        if (faceCol) {
          const m = [(ca[0] + cb[0] + cc[0]) / 3, (ca[1] + cb[1] + cc[1]) / 3, (ca[2] + cb[2] + cc[2]) / 3];
          ca = cb = cc = m;
        }
        if (jit > 0 && (flat || faceCol)) {
          const k = 1 + (hsh(triCount * 0.731, 3.7) - 0.5) * 2 * jit;
          ca = scal(ca, k); cb = scal(cb, k); cc = scal(cc, k);
        }
        triCount++;
        const arr = [[a, na, ca], [b, nb, cb], [c, nc, cc]], pt = part || 0;
        for (let i = 0; i < 3; i++) {
          const v = arr[i][0], n = arr[i][1], col = arr[i][2];
          P.push(v.p[0], v.p[1], v.p[2]); N.push(n[0], n[1], n[2]); C.push(col[0], col[1], col[2]);
          BI.push(v.b[0][0], v.b[0][1], v.b[0][2], v.b[0][3]); BWt.push(v.b[1][0], v.b[1][1], v.b[1][2], v.b[1][3]);
          PART.push(pt);
        }
      }

      // ---------- лофт: суперэллиптические сечения вдоль пути (или только направляющая сетка при guideOnly) ----------
      function loft(st, o) {
        const n = st.length, seg = o.seg || segN(8, 4), part = o.part || 0, sq = o.square || 2;
        const sideRef = o.side || [1, 0, 0];
        const Xs = [], Ys = [], Ts = [];
        for (let i = 0; i < n; i++) {
          const t = nrm(sub(st[Math.min(i + 1, n - 1)].p, st[Math.max(i - 1, 0)].p));
          let s = sub(sideRef, mul(t, dot(sideRef, t)));
          if (len3(s) < 1e-4) s = sub([0, 1, 0], mul(t, t[1]));
          if (len3(s) < 1e-4) s = sub([1, 0, 0], mul(t, t[0]));
          const x = nrm(s), y = nrm(cross(t, x));
          Xs.push(x); Ys.push(y); Ts.push(t);
        }
        const G = [], exp = 2 / Math.max(1.2, sq);
        for (let i = 0; i < n; i++) {
          const row = [], s0 = st[i];
          for (let j = 0; j < seg; j++) {
            const a = j / seg * TAU, s0a = Math.sin(a), c0a = Math.cos(a);
            const sa = sq === 2 ? s0a : Math.sign(s0a) * Math.pow(Math.abs(s0a), exp);
            const ca = sq === 2 ? c0a : Math.sign(c0a) * Math.pow(Math.abs(c0a), exp);
            const pos = add(s0.p, add(mul(Xs[i], s0.rx * sa), mul(Ys[i], s0.ry * ca)));
            const v = (a <= Math.PI ? a : TAU - a) / Math.PI;
            const en = nrm(add(mul(Xs[i], sa / Math.max(s0.rx, 1e-4)), mul(Ys[i], ca / Math.max(s0.ry, 1e-4))));
            row.push({ pos, v, en, u: s0.u != null ? s0.u : i / (n - 1) });
          }
          G.push(row);
        }
        const VV = [];
        for (let i = 0; i < n; i++) {
          const row = [];
          for (let j = 0; j < seg; j++) {
            const g = G[i][j];
            const pa = sub(G[i][(j + 1) % seg].pos, G[i][(j + seg - 1) % seg].pos);
            const ps = sub(G[Math.min(i + 1, n - 1)][j].pos, G[Math.max(i - 1, 0)][j].pos);
            let nn = cross(ps, pa);
            if (len3(nn) < 1e-9) nn = g.en; else { nn = nrm(nn); if (dot(nn, sub(g.pos, st[i].p)) < 0) nn = mul(nn, -1); if (dot(nn, g.en) < 0.05) nn = nrm(add(nn, g.en)); }
            row.push(V(g.pos, nn, o.guideOnly ? [0, 0, 0] : o.color(g.u, g.v, i, j), o.wfn ? o.wfn(g.pos, g.u, g.v, i, j) : st[i].b));
          }
          VV.push(row);
        }
        if (o.guideOnly) return { n, seg, G, VV, st, Ts };
        for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
          const j1 = (j + 1) % seg;
          tri(VV[i][j], VV[i + 1][j], VV[i][j1], part); tri(VV[i][j1], VV[i + 1][j], VV[i + 1][j1], part);
        }
        const cap = (i, dir) => {
          const c = V(st[i].p.slice(), mul(Ts[i], dir), o.color(G[i][0].u, 0.5, i, 0), st[i].b);
          for (let j = 0; j < seg; j++) {
            const a = VV[i][j], b = VV[i][(j + 1) % seg];
            const a2 = V(a.p, mul(Ts[i], dir), a.c, a.b), b2 = V(b.p, mul(Ts[i], dir), b.c, b.b);
            if (dir < 0) tri(c, b2, a2, part); else tri(c, a2, b2, part);
          }
        };
        if (o.capStart !== false) cap(0, -1);
        if (o.capEnd !== false) cap(n - 1, 1);
        return { n, seg, G, VV, st, Ts };
      }

      // труба по точкам с эллиптическим сечением (рога, когти)
      function tubeLoft(pts, rx, ry, o) {
        const st = pts.map((p, i) => ({ p, rx: Math.max(0.0012, rx[i]), ry: Math.max(0.0012, ry != null ? ry[i] : rx[i]), b: o.b, u: i / (pts.length - 1) }));
        return loft(st, { seg: o.seg || segN(6, 3), part: o.part, side: o.side, square: o.square || 2, color: o.color, capStart: o.capStart !== false, capEnd: o.capEnd !== false });
      }

      // эллипсоид (глаза, нос, кончики)
      function blob(c, ax, ay, az, rx, ry, rz, b, col, part, seg, rings) {
        seg = seg || segN(6, 4); rings = rings || segN(4, 3);
        const rowsV = [];
        for (let i = 0; i <= rings; i++) {
          const th = i / rings * Math.PI, row = [];
          for (let j = 0; j < seg; j++) {
            const ph = j / seg * TAU;
            const lx = Math.sin(th) * Math.cos(ph), ly = Math.sin(th) * Math.sin(ph), lz = Math.cos(th);
            const p = add(c, add(add(mul(ax, lx * rx), mul(ay, ly * ry)), mul(az, lz * rz)));
            const n = nrm(add(add(mul(ax, lx / rx), mul(ay, ly / ry)), mul(az, lz / rz)));
            row.push(V(p, n, typeof col === 'function' ? col(lx, ly, lz, i / rings) : col, b));
          }
          rowsV.push(row);
        }
        for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
          const j1 = (j + 1) % seg;
          if (i > 0) tri(rowsV[i][j], rowsV[i + 1][j], rowsV[i][j1], part);
          if (i < rings - 1) tri(rowsV[i][j1], rowsV[i + 1][j], rowsV[i + 1][j1], part);
        }
      }

      // точка на поверхности лофта: f — индекс кольца (дробный), v — 0 верх … 1 низ, side ±1
      function surfPoint(Lf, f, v, side) {
        const n = Lf.n, seg = Lf.seg;
        f = clamp(f, 0, n - 1);
        const i0 = Math.min(n - 2, Math.floor(f)), ti = f - i0;
        const a = side > 0 ? v * Math.PI : TAU - v * Math.PI;
        const jf = a / TAU * seg, jb = Math.floor(jf), tj = jf - jb, j0 = ((jb % seg) + seg) % seg, j1 = (j0 + 1) % seg;
        const g = (i, j) => Lf.G[i][j].pos, q = (i, j) => Lf.VV[i][j].n;
        const bl = fn => lerp3(lerp3(fn(i0, j0), fn(i0, j1), tj), lerp3(fn(i0 + 1, j0), fn(i0 + 1, j1), tj), ti);
        const near = Lf.VV[ti > 0.5 ? i0 + 1 : i0][tj > 0.5 ? j1 : j0];
        return { p: bl(g), n: nrm(bl(q)), b: near.b, u: lerp(Lf.G[i0][0].u, Lf.G[i0 + 1][0].u, ti) };
      }

      // ======================== ТУЛОВИЩЕ И ПОЗИЦИИ ========================
      const Bd = R.body, L = Bd.len, Lg = R.legs, Fl = Lg.fore, Hl = Lg.hind;
      const bodyList = Bd.stations.map(s => {
        const t = s[0];
        let w = s[1] * Bd.w, h = s[2] * Bd.h, dy = s[3];
        const front = sstep(0.45, 0.95, t), rear = 1 - sstep(0.05, 0.55, t);
        w *= 1 + Bd.chest * front + Bd.rear * rear; h *= 1 + Bd.chest * front + Bd.rear * rear;
        dy += -Bd.sag * sstep(0.25, 0.8, t) * 0.1 + Bd.arch * 0.1 * Math.sin(Math.PI * t);
        return [t, w * L, h * L, dy * L];
      });
      const bAt = t => stationAt(bodyList, t);
      const rootLocal = (q, sg) => { const s = bAt(q.t); return [sg * s[1] * q.x, s[3] - s[2] * Lg.drop, (q.t - 0.5) * L]; };
      const reachF = Fl.reach * L, reachH = Hl.reach * L;

      // наклон корпуса и высота: оба «плеча» ног должны стоять на нужной высоте над землёй
      const rh = rootLocal(Hl, 1), rf = rootLocal(Fl, 1);
      const ca_ = rf[1] - rh[1], cb_ = rf[2] - rh[2], cc_ = reachF - reachH;
      const Rr_ = Math.hypot(ca_, cb_) || 1, ph0_ = Math.atan2(ca_, cb_);
      const tilt = Math.asin(clamp(cc_ / Rr_, -1, 1)) - ph0_;
      const cy = reachH - (rh[1] * Math.cos(tilt) + rh[2] * Math.sin(tilt));
      const Cc = [0, cy, 0];
      const toW = p => add(rotX(p, -tilt), Cc);

      const spU = [0.2, 0.42, 0.6, 0.8];
      const spPiv = u => toW([0, bAt(u)[3], (u - 0.5) * L]);
      bone('root', null, Cc);
      bone('pelvis', 'root', spPiv(spU[0]));
      bone('spine0', 'pelvis', spPiv(spU[1]));
      bone('spine1', 'spine0', spPiv(spU[2]));
      bone('chest', 'spine1', spPiv(spU[3]));
      const spB = [bi.pelvis, bi.spine0, bi.spine1, bi.chest];
      const spineW = u => {
        if (u <= spU[0]) return [[spB[0], 1]];
        for (let k = 0; k < 3; k++) if (u < spU[k + 1]) { const f = sstep(spU[k], spU[k + 1], u); return [[spB[k], 1 - f], [spB[k + 1], f]]; }
        return [[spB[3], 1]];
      };

      // --- шея ---
      const Nk = R.neck, nSeg = Math.max(1, Nk.segs | 0), nb = bAt(Nk.attach);
      const nPts = [toW([0, nb[3] + nb[2] * Nk.drop, (Nk.attach - 0.5) * L])];
      for (let j = 0; j < nSeg; j++) {
        const f = (j + 0.5) / nSeg, th = (lerp(Nk.a0, Nk.a1, f) + Nk.s * Math.sin(Math.PI * f)) * DEG;
        nPts.push(add(nPts[j], mul([0, Math.sin(th), Math.cos(th)], Nk.len / nSeg)));
      }
      for (let j = 0; j < nSeg; j++) bone('neck' + j, j === 0 ? 'chest' : 'neck' + (j - 1), nPts[j]);
      bone('head', 'neck' + (nSeg - 1), nPts[nSeg]);

      // --- голова ---
      const Hd = R.head, Lh = Hd.len;
      const hAng = (Nk.a1 - Hd.pitch) * DEG, hf = [0, Math.sin(hAng), Math.cos(hAng)], hu = [0, Math.cos(hAng), -Math.sin(hAng)];
      const S0 = add(add(nPts[nSeg], mul(hf, Hd.offsetZ)), mul(hu, Hd.offsetY));
      const hp = (t, dy) => add(add(S0, mul(hf, t * Lh)), mul(hu, dy));
      const hList = Hd.stations.map(s => {
        const t = s[0];
        let w = s[1] * Hd.w, h = s[2] * Hd.h, dy = s[3] * Hd.h;
        h *= 1 + Hd.brow * bump(t, 0.3, 0.14) + Hd.crown * bump(t, 0.1, 0.16);
        dy -= Hd.stop * Hd.h * 0.5 * bump(t, 0.5, 0.1); h *= 1 - Hd.stop * 0.25 * bump(t, 0.5, 0.1);
        const mz = sstep(0.35, 0.7, t);
        w *= lerp(1, Hd.muzzleW, mz); h *= lerp(1, Hd.muzzleH, mz);
        w *= 1 + Hd.cheeks * bump(t, 0.3, 0.2);
        return [t, w, h, dy];
      });
      const jawT0 = 0.36, jb = stationAt(hList, jawT0);
      bone('jaw', 'head', hp(jawT0, jb[3] - jb[2] * 0.9));
      bone('earL', 'head', hp(0.2, 0)); bone('earR', 'head', hp(0.2, 0));
      bone('eyeL', 'head', hp(0.5, 0)); bone('eyeR', 'head', hp(0.5, 0));

      // --- хвост ---
      const Tc = R.tail, tN = Math.max(1, Tc.segs | 0), attT = clamp(Tc.attach, 0.01, 0.25), tr = bAt(attT);
      const tPts = [toW([0, tr[3] + tr[2] * 0.3, (attT - 0.5) * L])];
      for (let j = 0; j < tN; j++) {
        const f = (j + 0.5) / tN, th = (lerp(Tc.a0, Tc.a1, f) + Tc.s * Math.sin(Math.PI * f)) * DEG;
        tPts.push(add(tPts[j], mul([0, Math.sin(th), -Math.cos(th)], Tc.len / tN)));
      }
      for (let j = 0; j < tN; j++) bone('tail' + j, j === 0 ? 'pelvis' : 'tail' + (j - 1), tPts[j]);

      // --- ноги: геометрия цепочек и кости ---
      const limbs = {};
      [['HL', 1, false], ['HR', -1, false], ['FL', 1, true], ['FR', -1, true]].forEach(([id, sg, fore]) => {
        const q = fore ? Fl : Hl, root = toW(rootLocal(q, sg)), reach = q.reach * L;
        const psi = q.ang.map(a => a * DEG), fr = q.frac, isPaw = Lg.paw.type === 'paw';
        const pawDrop = isPaw ? q.pawH : Lg.paw.hoofH;
        let sumv = 0; for (let k = 0; k < 3; k++) sumv += fr[k] * Math.cos(psi[k]);
        const kk = Math.max(0.01, reach - pawDrop) / Math.max(0.25, sumv), slack = Math.max(1, Lg.slack || 1);
        let lens = fr.map(f => f * kk * slack);
        // запас длины: подгибаем углы (λ), чтобы вертикаль по-прежнему совпадала с высотой плеча
        const want = Math.max(0.01, reach - pawDrop), vsum = lam => { let v = 0; for (let k = 0; k < 3; k++) v += lens[k] * Math.cos(lam * psi[k]); return v; };
        const maxA = Math.max(0.1, Math.max(Math.abs(psi[0]), Math.abs(psi[1]), Math.abs(psi[2]))), hi = Math.min(3, 1.45 / maxA);
        let lo = 1, hh = hi;
        if (vsum(hi) > want) { lens = lens.map(l => l * want / vsum(hi)); lo = hi; }
        else { for (let it = 0; it < 30; it++) { const mid = (lo + hh) / 2; if (vsum(mid) > want) lo = mid; else hh = mid; } lo = (lo + hh) / 2; }
        for (let k = 0; k < 3; k++) psi[k] *= lo;
        const J = [root];
        for (let k = 0; k < 3; k++) J.push(add(J[k], [0, -lens[k] * Math.cos(psi[k]), lens[k] * Math.sin(psi[k])]));
        const psi4 = (isPaw ? q.pawAng : (Lg.paw.hoofAng != null ? Lg.paw.hoofAng : 10)) * DEG;
        limbs[id] = { id, sg, fore, q, J, lens, psi: [psi[0], psi[1], psi[2], psi4], pawDrop, reach, parent: fore ? bi.chest : bi.pelvis };
      });
      ['HL', 'HR', 'FL', 'FR'].forEach(id => {
        const lb = limbs[id];
        for (let k = 0; k < 4; k++) bone(id + k, k === 0 ? (lb.fore ? 'chest' : 'pelvis') : id + (k - 1), lb.J[k]);
      });

      const parts = {};
      const hVoxel = (0.028 * L) / Math.pow(clamp(df, 0.22, 1.3), 0.72);
      const Pw = Lg.paw, isPaw = Pw.type === 'paw';
      const thinTailSeparate = Tc.on && Tc.mid < hVoxel * 0.65 && Tc.root < hVoxel * 0.75;

      // ---------- туловище ----------
      let bodySt;
      {
        const bRings = useMeta ? Math.max(10, Math.round(14 * Math.max(0.7, df))) : Math.max(4, Math.round(Bd.rings * df));
        const bSeg = Math.max(6, Math.round(Bd.seg * df));
        const ss = sampleList(bodyList, bRings);
        bodySt = ss.map(s => ({ p: toW([0, s[3], (s[0] - 0.5) * L]), rx: Math.max(0.004, s[1]), ry: Math.max(0.004, s[2]), b: BWmix(spineW(clamp(s[0], 0, 1))), u: clamp(s[0], 0, 1) }));
        const wfn = (pos, u) => {
          const ex = [];
          const wt = (1 - sstep(0, 0.14, u)) * 0.5; if (wt > 0.01) ex.push([bi.tail0, wt]);
          const wn = sstep(0.84, 1, u) * 0.4; if (wn > 0.01) ex.push([bi.neck0, wn]);
          if (Lg.on) for (const id in limbs) {
            const lb = limbs[id], J0 = lb.J[0];
            if (pos[0] * J0[0] < 0) continue;
            const d = len3(sub(pos, J0)), r0 = lb.q.r[0];
            const w = Lg.blend * (1 - sstep(r0 * 0.6, r0 * 2.4, d));
            if (w > 0.01) ex.push([bi[id + '0'], w]);
          }
          let sum = 0; for (let k = 0; k < ex.length; k++) sum += ex[k][1];
          const tot = Math.min(0.8, sum), list = spineW(u).map(e => [e[0], e[1] * (1 - tot)]);
          if (sum > 0) for (let k = 0; k < ex.length; k++) list.push([ex[k][0], ex[k][1] / sum * tot]);
          return BWmix(list);
        };
        parts.body = loft(bodySt, { seg: bSeg, square: Bd.square || 2, part: 0, wfn, guideOnly: useMeta, color: (u, v) => paintSurface(Bd.colors, u, v) });
      }

      // ---------- шея ----------
      let neckSt;
      {
        const ks = Math.max(1, Math.round(2 * (useMeta ? Math.max(0.7, df) : df))), np = nPts.length, total = nSeg * ks;
        neckSt = [];
        const nameAt = j => (j >= nSeg ? 'head' : 'neck' + j);
        for (let k = 0; k <= total; k++) {
          const q = k / ks, i = Math.min(np - 2, Math.floor(q)), t = q - i;
          const a = nPts[Math.max(i - 1, 0)], b = nPts[i], c = nPts[i + 1], d = nPts[Math.min(i + 2, np - 1)];
          const p = [cr1(a[0], b[0], c[0], d[0], t), cr1(a[1], b[1], c[1], d[1], t), cr1(a[2], b[2], c[2], d[2], t)];
          const f = q / nSeg, r = lerp(Nk.thick0, Nk.thick1, f), fl = Math.floor(q);
          let bw = BW2(bi[nameAt(fl)], bi[nameAt(Math.min(fl + 1, nSeg))], q - fl);
          if (k === 0) bw = BW2(bi.chest, bi.neck0, 0.5);
          neckSt.push({ p, rx: r * Nk.w, ry: r, b: bw, u: f });
        }
        parts.neck = loft(neckSt, { seg: segN(Nk.seg, 5), part: 1, capStart: false, capEnd: false, square: 2.1, guideOnly: useMeta, color: (u, v) => paintSurface(Nk.colors, u, v) });
      }

      // ---------- голова ----------
      let headSt;
      {
        const hr = useMeta ? Math.max(9, Math.round(12 * Math.max(0.7, df))) : Math.max(5, Math.round(Hd.rings * df));
        const hs = sampleList(hList, hr);
        headSt = hs.map(s => ({ p: hp(s[0], s[3]), rx: Math.max(0.004, s[1]), ry: Math.max(0.004, s[2]), b: BW1(bi.head), u: clamp(s[0], 0, 1) }));
        parts.head = loft(headSt, { seg: segN(Hd.seg, 5), square: Hd.square || 2, part: 2, guideOnly: useMeta, color: (u, v) => paintSurface(Hd.colors, u, v) });
      }
      // нижняя челюсть
      let jawSt = null;
      const jawPiv = bones[bi.jaw].pivot;
      if (Hd.jaw && Hd.jaw.len > 0.05) {
        const J = Hd.jaw, t1 = jawT0 + (1 - jawT0) * J.len, nj = useMeta ? 6 : Math.max(3, Math.round(4 * df));
        jawSt = [];
        for (let k = 0; k <= nj; k++) {
          const f = k / nj, t = lerp(jawT0, t1, f), s = stationAt(hList, t);
          const ry = Math.max(0.004, s[2] * J.h * 0.42 * (1 - 0.35 * sstep(0.5, 1, f))), rx = Math.max(0.004, s[1] * J.w * (1 - 0.4 * sstep(0.55, 1, f)));
          jawSt.push({ p: hp(t, s[3] - s[2] - ry * 0.75), rx, ry, b: BW1(bi.jaw), u: f });
        }
        if (!useMeta) loft(jawSt, { seg: segN(Hd.seg, 5), square: Hd.square || 2, part: 3, color: (u, v) => paintSurface(Hd.colors, lerp(jawT0, 1, u), 0.62 + 0.38 * v) });
      }

      // ---------- хвост ----------
      let tailSt = null;
      if (Tc.on) {
        const ks = Math.max(1, Math.round(2 * (useMeta ? Math.max(0.7, df) : df))), np = tPts.length, total = tN * ks;
        tailSt = [];
        const prof = f => (f < Tc.midAt ? lerp(Tc.root, Tc.mid, sstep(0, Math.max(0.01, Tc.midAt), f)) : lerp(Tc.mid, Tc.tip, Math.pow((f - Tc.midAt) / Math.max(0.01, 1 - Tc.midAt), 0.9)));
        const us = Tc.tuft > 0 ? 0.86 : 1;
        const d0 = nrm(sub(tPts[1], tPts[0]));
        tailSt.push({ p: sub(tPts[0], mul(d0, Tc.root * 0.8)), rx: Tc.root * 0.9, ry: Tc.root * 0.9, b: BW2(bi.pelvis, bi.tail0, 0.5), u: 0 });
        for (let k = 0; k <= total; k++) {
          const q = k / ks, i = Math.min(np - 2, Math.floor(q)), t = q - i;
          const a = tPts[Math.max(i - 1, 0)], b = tPts[i], c = tPts[i + 1], d = tPts[Math.min(i + 2, np - 1)];
          const p = [cr1(a[0], b[0], c[0], d[0], t), cr1(a[1], b[1], c[1], d[1], t), cr1(a[2], b[2], c[2], d[2], t)];
          const f = q / tN, r = prof(f), fl = Math.min(Math.floor(q), tN - 1);
          const bw = k === 0 ? BW2(bi.pelvis, bi.tail0, 0.5) : BW2(bi['tail' + fl], bi['tail' + Math.min(fl + 1, tN - 1)], q - Math.floor(q));
          tailSt.push({ p, rx: r, ry: r, b: bw, u: f * us });
        }
        if (Tc.tuft > 0) {
          const e = tPts[np - 1], de = nrm(sub(tPts[np - 1], tPts[np - 2])), tl = Tc.tuft * Tc.len * 0.3, r1 = Tc.tip + 0.045 * Tc.tuft, bl = BW1(bi['tail' + (tN - 1)]);
          tailSt.push({ p: add(e, mul(de, tl * 0.4)), rx: r1, ry: r1, b: bl, u: 0.93 });
          tailSt.push({ p: add(e, mul(de, tl)), rx: 0.003, ry: 0.003, b: bl, u: 1 });
        }
        parts.tail = loft(tailSt, { seg: segN(Tc.seg, 4), square: 2.1, part: 5, guideOnly: useMeta && !thinTailSeparate, color: (u, v) => paintSurface(Tc.colors, u, v) });
      }

      // =====================================================================
      // МЕТАБОЛЫ (SDF + smin + разреженная блочная сетка Surface Nets)
      // =====================================================================
      let snapSDF = null;
      if (useMeta) {
        function makeChain(partId, st, sq, sideRef, colorFn, extra) {
          const n = st.length, Xs = [], Ys = [], segs = [];
          const ref = sideRef || [1, 0, 0];
          for (let i = 0; i < n; i++) {
            const t = nrm(sub(st[Math.min(i + 1, n - 1)].p, st[Math.max(i - 1, 0)].p));
            let s = sub(ref, mul(t, dot(ref, t)));
            if (len3(s) < 1e-4) s = sub([0, 1, 0], mul(t, t[1]));
            if (len3(s) < 1e-4) s = sub([1, 0, 0], mul(t, t[0]));
            const x = nrm(s), y = nrm(cross(t, x));
            Xs.push(x); Ys.push(y);
          }
          const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
          for (let i = 0; i < n - 1; i++) {
            const A = st[i], B = st[i + 1], ab = sub(B.p, A.p), segLen = len3(ab);
            if (segLen < 1e-6) continue;
            const T = mul(ab, 1 / segLen);
            let X = lerp3(Xs[i], Xs[i + 1], 0.5);
            X = sub(X, mul(T, dot(X, T)));
            if (len3(X) < 1e-4) X = sub([1, 0, 0], mul(T, T[0]));
            if (len3(X) < 1e-4) X = sub([0, 1, 0], mul(T, T[1]));
            X = nrm(X);
            const Y = nrm(cross(T, X));
            const rMax = Math.max(A.rx, A.ry, B.rx, B.ry);
            const smn = [Math.min(A.p[0], B.p[0]) - rMax, Math.min(A.p[1], B.p[1]) - rMax, Math.min(A.p[2], B.p[2]) - rMax];
            const smx = [Math.max(A.p[0], B.p[0]) + rMax, Math.max(A.p[1], B.p[1]) + rMax, Math.max(A.p[2], B.p[2]) + rMax];
            for (let k = 0; k < 3; k++) { if (smn[k] < mn[k]) mn[k] = smn[k]; if (smx[k] > mx[k]) mx[k] = smx[k]; }
            segs.push({ p0: A.p, p1: B.p, T, X, Y, segLen, rx0: A.rx, rx1: B.rx, ry0: A.ry, ry1: B.ry, u0: A.u, u1: B.u, bw0: bwList(A.b), bw1: bwList(B.b), rMax, mn: smn, mx: smx });
          }
          return { partId, segs, sq: sq || 2, colorFn, mn, mx, kBlend: (extra && extra.kBlend) || 0, flatFloor: !!(extra && extra.flatFloor), jawW: (extra && extra.jawW) || 0, group: (extra && extra.group) || 'trunk' };
        }

        function evalChainDist(ch, px, py, pz, minR) {
          const segs = ch.segs, sq = ch.sq;
          let best = 1e9;
          for (let i = 0; i < segs.length; i++) {
            const g = segs[i];
            const rxx = px - g.p0[0], ryy = py - g.p0[1], rzz = pz - g.p0[2];
            const proj = rxx * g.T[0] + ryy * g.T[1] + rzz * g.T[2];
            const s = proj <= 0 ? 0 : proj >= g.segLen ? 1 : proj / g.segLen;
            const cx = g.p0[0] + g.T[0] * (s * g.segLen), cy = g.p0[1] + g.T[1] * (s * g.segLen), cz = g.p0[2] + g.T[2] * (s * g.segLen);
            const dx3 = px - cx, dy3 = py - cy, dz3 = pz - cz, dl2 = dx3 * dx3 + dy3 * dy3 + dz3 * dz3;
            if (best > 0 && best < 1e8) { const lim = best + g.rMax + minR; if (dl2 > lim * lim) continue; }
            const lx = dx3 * g.X[0] + dy3 * g.X[1] + dz3 * g.X[2];
            const ly = dx3 * g.Y[0] + dy3 * g.Y[1] + dz3 * g.Y[2];
            const lz = dx3 * g.T[0] + dy3 * g.T[1] + dz3 * g.T[2];
            let rx = g.rx0 + (g.rx1 - g.rx0) * s, ry = g.ry0 + (g.ry1 - g.ry0) * s;
            if (minR > 0) { if (rx < minR) rx = minR; if (ry < minR) ry = minR; }
            const rm = rx < ry ? rx : ry, dl = Math.sqrt(dl2);
            let dist;
            if (dl < 1e-6) {
              dist = -rm;
            } else {
              const ax = Math.abs(lx) / (rx > 1e-5 ? rx : 1e-5);
              const ay = Math.abs(ly) / (ry > 1e-5 ? ry : 1e-5);
              const az = lz !== 0 ? Math.abs(lz) / (rm > 1e-5 ? rm : 1e-5) : 0;
              let rn;
              if (sq === 2) rn = Math.sqrt(ax * ax + ay * ay + az * az);
              else rn = Math.sqrt(Math.pow(Math.pow(ax, sq) + Math.pow(ay, sq), 2 / sq) + az * az);
              dist = rn < 1e-6 ? -rm : (rn - 1) * dl / rn;
            }
            if (dist < best) best = dist;
          }
          if (ch.flatFloor && -py > best) best = -py;
          return best;
        }

        function evalChainFull(ch, px, py, pz) {
          const segs = ch.segs, sq = ch.sq;
          let best = 1e9, bSeg = null, bS = 0, bLx = 0, bLy = 0;
          for (let i = 0; i < segs.length; i++) {
            const g = segs[i];
            const rxx = px - g.p0[0], ryy = py - g.p0[1], rzz = pz - g.p0[2];
            const proj = rxx * g.T[0] + ryy * g.T[1] + rzz * g.T[2];
            const s = proj <= 0 ? 0 : proj >= g.segLen ? 1 : proj / g.segLen;
            const cx = g.p0[0] + g.T[0] * (s * g.segLen), cy = g.p0[1] + g.T[1] * (s * g.segLen), cz = g.p0[2] + g.T[2] * (s * g.segLen);
            const dx3 = px - cx, dy3 = py - cy, dz3 = pz - cz, dl2 = dx3 * dx3 + dy3 * dy3 + dz3 * dz3;
            const lx = dx3 * g.X[0] + dy3 * g.X[1] + dz3 * g.X[2];
            const ly = dx3 * g.Y[0] + dy3 * g.Y[1] + dz3 * g.Y[2];
            const lz = dx3 * g.T[0] + dy3 * g.T[1] + dz3 * g.T[2];
            const rx = g.rx0 + (g.rx1 - g.rx0) * s, ry = g.ry0 + (g.ry1 - g.ry0) * s;
            const rm = rx < ry ? rx : ry, dl = Math.sqrt(dl2);
            let dist;
            if (dl < 1e-6) dist = -rm;
            else {
              const ax = Math.abs(lx) / (rx > 1e-5 ? rx : 1e-5), ay = Math.abs(ly) / (ry > 1e-5 ? ry : 1e-5), az = lz !== 0 ? Math.abs(lz) / (rm > 1e-5 ? rm : 1e-5) : 0;
              const rn = sq === 2 ? Math.sqrt(ax * ax + ay * ay + az * az) : Math.sqrt(Math.pow(Math.pow(ax, sq) + Math.pow(ay, sq), 2 / sq) + az * az);
              dist = rn < 1e-6 ? -rm : (rn - 1) * dl / rn;
            }
            if (dist < best) { best = dist; bSeg = g; bS = s; bLx = lx; bLy = ly; }
          }
          if (ch.flatFloor && -py > best) best = -py;
          const u = bSeg ? lerp(bSeg.u0, bSeg.u1, bS) : 0;
          const v = clamp(Math.atan2(Math.abs(bLx), bLy) / Math.PI, 0, 1);
          const col = ch.colorFn(u, v);
          const list = [];
          if (bSeg) {
            for (let k = 0; k < bSeg.bw0.length; k++) list.push([bSeg.bw0[k][0], bSeg.bw0[k][1] * (1 - bS)]);
            for (let k = 0; k < bSeg.bw1.length; k++) list.push([bSeg.bw1[k][0], bSeg.bw1[k][1] * bS]);
          }
          return { d: best, u, v, col, bw: bwList(BWmix(list)), part: ch.partId, jawW: ch.jawW };
        }

        const sminVal = (a, b, k) => {
          if (k <= 1e-5) return a < b ? a : b;
          const h = clamp(0.5 + 0.5 * (a - b) / k, 0, 1);
          return a + (b - a) * h - k * h * (1 - h);
        };
        function sminFull(A, B, k) {
          if (!A) return B;
          if (!B) return A;
          if (k <= 1e-5) return B.d < A.d ? B : A;
          const h = clamp(0.5 + 0.5 * (A.d - B.d) / k, 0, 1);
          const d = A.d + (B.d - A.d) * h - k * h * (1 - h);
          const col = mixc(A.col, B.col, h);
          const list = [];
          for (let i = 0; i < A.bw.length; i++) list.push([A.bw[i][0], A.bw[i][1] * (1 - h)]);
          for (let i = 0; i < B.bw.length; i++) list.push([B.bw[i][0], B.bw[i][1] * h]);
          return { d, col, bw: bwList(BWmix(list)), part: h >= 0.5 ? B.part : A.part, jawW: A.jawW * (1 - h) + B.jawW * h };
        }

        // Собираем цепочки частей
        const chBody = makeChain(0, bodySt, Bd.square || 2, [1, 0, 0], (u, v) => paintSurface(Bd.colors, u, v), { group: 'body' });
        const chNeck = makeChain(1, neckSt, 2.1, [1, 0, 0], (u, v) => paintSurface(Nk.colors, u, v), { group: 'neck', kBlend: 0.45 * Nk.thick0 * fusion });
        const chHead = makeChain(2, headSt, Hd.square || 2, [1, 0, 0], (u, v) => paintSurface(Hd.colors, u, v), { group: 'head', kBlend: 0.4 * Nk.thick1 * fusion });
        let chJaw = null, jawOpenAng = 0, jawTipDir = hf, jawLenApprox = Lh * 0.6;
        if (jawSt) {
          jawOpenAng = clamp(0.32 + 1.5 * hVoxel / Math.max(0.06, Lh * Hd.jaw.len), 0.28, 0.55);
          const jawOpenSt = jawSt.map(s => Object.assign({}, s, { p: add(rotX(sub(s.p, jawPiv), jawOpenAng), jawPiv) }));
          chJaw = makeChain(3, jawOpenSt, Hd.square || 2, [1, 0, 0], (u, v) => paintSurface(Hd.colors, lerp(jawT0, 1, u), 0.62 + 0.38 * v), { group: 'jaw', jawW: 1, kBlend: 0.36 * Hd.h * fusion });
          const pEnd = jawOpenSt[jawOpenSt.length - 1].p, dv = sub(pEnd, jawPiv);
          jawLenApprox = Math.max(0.04, len3(dv));
          jawTipDir = nrm(dv);
        }
        const chTail = (Tc.on && !thinTailSeparate) ? makeChain(5, tailSt, 2.1, [1, 0, 0], (u, v) => paintSurface(Tc.colors, u, v), { group: 'tail', kBlend: 0.55 * Tc.root * fusion }) : null;

        const chLegs = [], chPaws = [];
        if (Lg.on) {
          ['HL', 'HR', 'FL', 'FR'].forEach(id => {
            const lb = limbs[id], q = lb.q, J = lb.J, rr = q.r, bn = k => bi[id + k];
            const st = [];
            // Внутренний мост в корпус, чтобы плечо/бедро гарантированно сливалось с телом
            const jIn = lerp3([0, J[0][1], J[0][2]], J[0], 0.35);
            st.push({ p: jIn, rx: rr[0] * Lg.flat * 0.95, ry: rr[0] * 0.95, b: BW1(bn(0)), u: 0 });
            st.push({ p: J[0], rx: rr[0] * Lg.flat, ry: rr[0], b: BW1(bn(0)), u: 0 });
            for (let i = 0; i < 3; i++) {
              const pMid = lerp3(J[i], J[i + 1], 0.5);
              let rMid = lerp(rr[i], rr[i + 1], 0.5);
              if (i === 0) rMid *= q.bulge;
              st.push({ p: pMid, rx: rMid * Lg.flat, ry: rMid, b: BW1(bn(i)), u: (i + 0.5) / 3 });
              const pEnd = (!isPaw && i === 2) ? add(J[3], [0, Math.min(0.01, Lg.paw.hoofH * 0.25), 0]) : J[i + 1];
              st.push({ p: pEnd, rx: rr[i + 1] * Lg.flat, ry: rr[i + 1], b: i < 2 ? BW2(bn(i), bn(i + 1), 0.5) : BW2(bn(2), bn(3), 0.5), u: (i + 1) / 3 });
            }
            const cLeg = makeChain(6, st, 2.1, [1, 0, 0], (u, v) => paintSurface(Lg.colors, u, v), { group: 'leg', kBlend: 0.55 * rr[0] * fusion });
            chLegs.push(cLeg);
            if (isPaw) {
              const A = J[3], x = A[0], hh = q.pawH * 0.5, pl = q.pawLen, pw = q.pawW;
              const stp = [
                { p: [x, hh, A[2] - pl * 0.15], rx: pw * 0.9, ry: hh, b: BW2(bn(2), bn(3), 0.5), u: 0 },
                { p: [x, hh, A[2] + pl * 0.5], rx: pw * 1.1, ry: hh, b: BW1(bn(3)), u: 0.5 },
                { p: [x, hh * 0.85, A[2] + pl], rx: pw * 0.8, ry: hh * 0.85, b: BW1(bn(3)), u: 1 }
              ];
              chPaws.push(makeChain(10, stp, 2.2, [1, 0, 0], (u, v) => mixc(paintSurface(Lg.colors, 1, v), hexc(Pw.col), Pw.blend), { group: 'paw', flatFloor: true, kBlend: 0.45 * q.pawH * fusion }));
            } else {
              chPaws.push(null);
            }
          });
        }

        const allChains = [chBody, chNeck, chHead];
        if (chJaw) allChains.push(chJaw);
        if (chTail) allChains.push(chTail);
        for (let i = 0; i < chLegs.length; i++) { allChains.push(chLegs[i]); if (chPaws[i]) allChains.push(chPaws[i]); }

        // Оценка SDF сцены на заданном подмножестве цепочек
        function evalSubsetDist(px, py, pz, list, minR) {
          let dBody = 1e9, dNeck = 1e9, dHead = 1e9, dJaw = 1e9, dTail = 1e9;
          let kNeck = 0, kHead = 0, kJaw = 0, kTail = 0;
          const legD = [1e9, 1e9, 1e9, 1e9], pawD = [1e9, 1e9, 1e9, 1e9];
          let hasLeg = 0;
          for (let i = 0; i < list.length; i++) {
            const ch = list[i];
            if (ch === chBody) dBody = evalChainDist(ch, px, py, pz, minR);
            else if (ch === chNeck) { dNeck = evalChainDist(ch, px, py, pz, minR); kNeck = ch.kBlend; }
            else if (ch === chHead) { dHead = evalChainDist(ch, px, py, pz, minR); kHead = ch.kBlend; }
            else if (ch === chJaw) { dJaw = evalChainDist(ch, px, py, pz, minR); kJaw = ch.kBlend; }
            else if (ch === chTail) { dTail = evalChainDist(ch, px, py, pz, minR); kTail = ch.kBlend; }
            else {
              for (let l = 0; l < chLegs.length; l++) {
                if (ch === chLegs[l]) { legD[l] = evalChainDist(ch, px, py, pz, minR); hasLeg = 1; break; }
                if (ch === chPaws[l]) { pawD[l] = evalChainDist(ch, px, py, pz, minR); hasLeg = 1; break; }
              }
            }
          }
          let dHeadJaw = dHead;
          if (dJaw < 1e8) {
            const uJ = clamp(((px - jawPiv[0]) * jawTipDir[0] + (py - jawPiv[1]) * jawTipDir[1] + (pz - jawPiv[2]) * jawTipDir[2]) / jawLenApprox, 0, 1);
            const kj = kJaw * (1 - sstep(0.22, 0.52, uJ));
            dHeadJaw = dHead < 1e8 ? sminVal(dHead, dJaw, kj) : dJaw;
          }
          let d = dBody;
          if (dNeck < 1e8) d = d < 1e8 ? sminVal(d, dNeck, kNeck) : dNeck;
          if (dHeadJaw < 1e8) d = d < 1e8 ? sminVal(d, dHeadJaw, kHead) : dHeadJaw;
          if (dTail < 1e8) d = d < 1e8 ? sminVal(d, dTail, kTail) : dTail;
          if (hasLeg) {
            for (let l = 0; l < chLegs.length; l++) {
              let dl = legD[l];
              if (pawD[l] < 1e8) dl = dl < 1e8 ? sminVal(dl, pawD[l], chPaws[l].kBlend) : pawD[l];
              if (dl < 1e8) d = d < 1e8 ? sminVal(d, dl, chLegs[l].kBlend) : dl;
            }
          }
          return d;
        }

        function evalSubsetFull(px, py, pz, list) {
          let rBody = null, rNeck = null, rHead = null, rJaw = null, rTail = null;
          let kNeck = 0, kHead = 0, kJaw = 0, kTail = 0;
          const rLeg = [null, null, null, null], rPaw = [null, null, null, null];
          let hasLeg = 0;
          for (let i = 0; i < list.length; i++) {
            const ch = list[i];
            if (ch === chBody) rBody = evalChainFull(ch, px, py, pz);
            else if (ch === chNeck) { rNeck = evalChainFull(ch, px, py, pz); kNeck = ch.kBlend; }
            else if (ch === chHead) { rHead = evalChainFull(ch, px, py, pz); kHead = ch.kBlend; }
            else if (ch === chJaw) { rJaw = evalChainFull(ch, px, py, pz); kJaw = ch.kBlend; }
            else if (ch === chTail) { rTail = evalChainFull(ch, px, py, pz); kTail = ch.kBlend; }
            else {
              for (let l = 0; l < chLegs.length; l++) {
                if (ch === chLegs[l]) { rLeg[l] = evalChainFull(ch, px, py, pz); hasLeg = 1; break; }
                if (ch === chPaws[l]) { rPaw[l] = evalChainFull(ch, px, py, pz); hasLeg = 1; break; }
              }
            }
          }
          let rHeadJaw = rHead;
          if (rJaw) {
            const uJ = clamp(((px - jawPiv[0]) * jawTipDir[0] + (py - jawPiv[1]) * jawTipDir[1] + (pz - jawPiv[2]) * jawTipDir[2]) / jawLenApprox, 0, 1);
            const kj = kJaw * (1 - sstep(0.22, 0.52, uJ));
            rHeadJaw = rHead ? sminFull(rHead, rJaw, kj) : rJaw;
          }
          let r = rBody;
          if (rNeck) r = r ? sminFull(r, rNeck, kNeck) : rNeck;
          if (rHeadJaw) r = r ? sminFull(r, rHeadJaw, kHead) : rHeadJaw;
          if (rTail) r = r ? sminFull(r, rTail, kTail) : rTail;
          if (hasLeg) {
            for (let l = 0; l < chLegs.length; l++) {
              let rl = rLeg[l];
              if (rPaw[l]) rl = rl ? sminFull(rl, rPaw[l], chPaws[l].kBlend) : rPaw[l];
              if (rl) r = r ? sminFull(r, rl, chLegs[l].kBlend) : rl;
            }
          }
          return r;
        }

        // Разреженная блочная сетка Surface Nets
        const h = hVoxel, minR = h * 0.52;
        let maxK = 0;
        const gMin = [1e9, 1e9, 1e9], gMax = [-1e9, -1e9, -1e9];
        for (let i = 0; i < allChains.length; i++) {
          const ch = allChains[i];
          if (ch.kBlend > maxK) maxK = ch.kBlend;
          for (let k = 0; k < 3; k++) {
            if (ch.mn[k] < gMin[k]) gMin[k] = ch.mn[k];
            if (ch.mx[k] > gMax[k]) gMax[k] = ch.mx[k];
          }
        }
        const pad = maxK + minR + h * 2.5;
        gMin[0] -= pad; gMin[1] = Math.min(gMin[1] - pad, -h * 2.5); gMin[2] -= pad;
        gMax[0] += pad; gMax[1] += pad; gMax[2] += pad;

        const BS = 8;
        const nx = Math.max(4, Math.ceil((gMax[0] - gMin[0]) / h));
        const ny = Math.max(4, Math.ceil((gMax[1] - gMin[1]) / h));
        const nz = Math.max(4, Math.ceil((gMax[2] - gMin[2]) / h));
        const bxN = Math.ceil(nx / BS), byN = Math.ceil(ny / BS), bzN = Math.ceil(nz / BS);
        const blocks = new Array(bxN * byN * bzN);
        const verts = [];
        const edgePairs = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
        const cVal = new Float64Array(8);
        const cPosX = new Float64Array(8), cPosY = new Float64Array(8), cPosZ = new Float64Array(8);
        const eps = h * 0.32;

        // Пасс 1: выбор активных блоков и размещение вершин в ячейках с пересечением d = 0
        for (let bz = 0; bz < bzN; bz++) {
          const iz0 = bz * BS, iz1 = Math.min(nz, iz0 + BS), czN = iz1 - iz0, sz = czN + 1;
          const bzMin = gMin[2] + iz0 * h, bzMax = gMin[2] + iz1 * h;
          for (let by = 0; by < byN; by++) {
            const iy0 = by * BS, iy1 = Math.min(ny, iy0 + BS), cyN = iy1 - iy0, sy = cyN + 1;
            const byMin = gMin[1] + iy0 * h, byMax = gMin[1] + iy1 * h;
            for (let bx = 0; bx < bxN; bx++) {
              const ix0 = bx * BS, ix1 = Math.min(nx, ix0 + BS), cxN = ix1 - ix0, sx = cxN + 1;
              const bxMin = gMin[0] + ix0 * h, bxMax = gMin[0] + ix1 * h;

              const list = [];
              for (let i = 0; i < allChains.length; i++) {
                const ch = allChains[i], mp = ch.kBlend + minR + h * 2.0;
                if (bxMax >= ch.mn[0] - mp && bxMin <= ch.mx[0] + mp &&
                    byMax >= ch.mn[1] - mp && byMin <= ch.mx[1] + mp &&
                    bzMax >= ch.mn[2] - mp && bzMin <= ch.mx[2] + mp) {
                  list.push(ch);
                }
              }
              if (!list.length) continue;

              const vals = new Float32Array(sx * sy * sz);
              let hasNeg = false, hasPos = false;
              for (let lz = 0; lz <= czN; lz++) {
                const pz = gMin[2] + (iz0 + lz) * h;
                for (let ly = 0; ly <= cyN; ly++) {
                  const py = gMin[1] + (iy0 + ly) * h;
                  const rowOff = (lz * sy + ly) * sx;
                  for (let lx = 0; lx <= cxN; lx++) {
                    const px = gMin[0] + (ix0 + lx) * h;
                    const v = evalSubsetDist(px, py, pz, list, minR);
                    vals[rowOff + lx] = v;
                    if (v <= 0) hasNeg = true; else hasPos = true;
                  }
                }
              }
              if (!hasNeg || !hasPos) continue;

              const cellV = new Int32Array(cxN * cyN * czN);
              cellV.fill(-1);
              for (let lz = 0; lz < czN; lz++) {
                const cz0 = gMin[2] + (iz0 + lz) * h;
                for (let ly = 0; ly < cyN; ly++) {
                  const cy0 = gMin[1] + (iy0 + ly) * h;
                  for (let lx = 0; lx < cxN; lx++) {
                    const cx0 = gMin[0] + (ix0 + lx) * h;
                    let mask = 0;
                    for (let c = 0; c < 8; c++) {
                      const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
                      const vv = vals[((lz + dz) * sy + (ly + dy)) * sx + (lx + dx)];
                      cVal[c] = vv;
                      if (vv <= 0) mask |= (1 << c);
                      cPosX[c] = cx0 + dx * h;
                      cPosY[c] = cy0 + dy * h;
                      cPosZ[c] = cz0 + dz * h;
                    }
                    if (mask === 0 || mask === 255) continue;

                    let ax = 0, ay = 0, az = 0, cnt = 0;
                    for (let e = 0; e < 12; e++) {
                      const e0 = edgePairs[e][0], e1 = edgePairs[e][1];
                      const d0 = cVal[e0], d1 = cVal[e1];
                      if ((d0 <= 0) === (d1 <= 0)) continue;
                      const t = clamp(d0 / ((d0 - d1) || 1e-9), 0, 1);
                      ax += lerp(cPosX[e0], cPosX[e1], t);
                      ay += lerp(cPosY[e0], cPosY[e1], t);
                      az += lerp(cPosZ[e0], cPosZ[e1], t);
                      cnt++;
                    }
                    if (!cnt) continue;
                    let px = ax / cnt, py = ay / cnt, pz = az / cnt;

                    const dC = evalSubsetDist(px, py, pz, list, minR);
                    const gx = evalSubsetDist(px + eps, py, pz, list, minR) - evalSubsetDist(px - eps, py, pz, list, minR);
                    const gy = evalSubsetDist(px, py + eps, pz, list, minR) - evalSubsetDist(px, py - eps, pz, list, minR);
                    const gz = evalSubsetDist(px, py, pz + eps, list, minR) - evalSubsetDist(px, py, pz - eps, list, minR);
                    const gl = Math.hypot(gx, gy, gz) || 1;
                    const nxv = gx / gl, nyv = gy / gl, nzv = gz / gl;
                    const stp = clamp(dC, -0.4 * h, 0.4 * h);
                    px = clamp(px - nxv * stp, cx0 + 0.02 * h, cx0 + 0.98 * h);
                    py = clamp(py - nyv * stp, cy0 + 0.02 * h, cy0 + 0.98 * h);
                    pz = clamp(pz - nzv * stp, cz0 + 0.02 * h, cz0 + 0.98 * h);

                    const info = evalSubsetFull(px, py, pz, list);
                    let pos = [px, py, pz], nn = [nxv, nyv, nzv];
                    if (info.jawW > 1e-4 && jawOpenAng !== 0) {
                      const ang = -jawOpenAng * info.jawW;
                      pos = add(rotX(sub(pos, jawPiv), ang), jawPiv);
                      nn = nrm(rotX(nn, ang));
                    }
                    const vt = V(pos, nn, info.col, BWmix(info.bw));
                    vt.part = info.part;
                    cellV[(lz * cyN + ly) * cxN + lx] = verts.length;
                    verts.push(vt);
                  }
                }
              }

              blocks[(bz * byN + by) * bxN + bx] = { ix0, iy0, iz0, cxN, cyN, czN, sx, sy, vals, cellV };
            }
          }
        }

        const getCell = (ix, iy, iz) => {
          if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return -1;
          const bx = (ix / BS) | 0, by = (iy / BS) | 0, bz = (iz / BS) | 0;
          const blk = blocks[(bz * byN + by) * bxN + bx];
          if (!blk) return -1;
          const lx = ix - blk.ix0, ly = iy - blk.iy0, lz = iz - blk.iz0;
          return blk.cellV[(lz * blk.cyN + ly) * blk.cxN + lx];
        };
        const qp = (a, b, c) => (a.part === b.part || a.part === c.part) ? a.part : b.part;
        const emitQuad = (i0, i1, i2, i3) => {
          if (i0 < 0 || i1 < 0 || i2 < 0 || i3 < 0) return;
          const v0 = verts[i0], v1 = verts[i1], v2 = verts[i2], v3 = verts[i3];
          const d02 = (v0.p[0] - v2.p[0]) ** 2 + (v0.p[1] - v2.p[1]) ** 2 + (v0.p[2] - v2.p[2]) ** 2;
          const d13 = (v1.p[0] - v3.p[0]) ** 2 + (v1.p[1] - v3.p[1]) ** 2 + (v1.p[2] - v3.p[2]) ** 2;
          if (d02 <= d13) { tri(v0, v1, v2, qp(v0, v1, v2)); tri(v0, v2, v3, qp(v0, v2, v3)); }
          else { tri(v1, v2, v3, qp(v1, v2, v3)); tri(v1, v3, v0, qp(v1, v3, v0)); }
        };

        // Пасс 2: генерация квадов для всех пересечённых рёбер
        for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
          const blk = blocks[bIdx];
          if (!blk) continue;
          for (let lz = 0; lz < blk.czN; lz++) {
            const iz = blk.iz0 + lz;
            for (let ly = 0; ly < blk.cyN; ly++) {
              const iy = blk.iy0 + ly;
              for (let lx = 0; lx < blk.cxN; lx++) {
                const ci = (lz * blk.cyN + ly) * blk.cxN + lx;
                const vc = blk.cellV[ci];
                if (vc < 0) continue;
                const ix = blk.ix0 + lx;
                const c0 = (lz * blk.sy + ly) * blk.sx + lx;
                const d0 = blk.vals[c0] <= 0;
                if (iy > 0 && iz > 0 && d0 !== (blk.vals[c0 + 1] <= 0)) {
                  const a = getCell(ix, iy - 1, iz - 1), b = getCell(ix, iy, iz - 1), d = getCell(ix, iy - 1, iz);
                  if (d0) emitQuad(a, b, vc, d); else emitQuad(a, d, vc, b);
                }
                if (ix > 0 && iz > 0 && d0 !== (blk.vals[c0 + blk.sx] <= 0)) {
                  const a = getCell(ix - 1, iy, iz - 1), b = getCell(ix - 1, iy, iz), d = getCell(ix, iy, iz - 1);
                  if (d0) emitQuad(a, b, vc, d); else emitQuad(a, d, vc, b);
                }
                if (ix > 0 && iy > 0 && d0 !== (blk.vals[c0 + blk.sx * blk.sy] <= 0)) {
                  const a = getCell(ix - 1, iy - 1, iz), b = getCell(ix, iy - 1, iz), d = getCell(ix - 1, iy, iz);
                  if (d0) emitQuad(a, b, vc, d); else emitQuad(a, d, vc, b);
                }
              }
            }
          }
        }

        snapSDF = p => {
          const near = [];
          for (let i = 0; i < allChains.length; i++) {
            const ch = allChains[i], padC = ch.kBlend + minR + h * 4;
            if (p[0] >= ch.mn[0] - padC && p[0] <= ch.mx[0] + padC &&
                p[1] >= ch.mn[1] - padC && p[1] <= ch.mx[1] + padC &&
                p[2] >= ch.mn[2] - padC && p[2] <= ch.mx[2] + padC) near.push(ch);
          }
          return near.length ? evalSubsetDist(p[0], p[1], p[2], near, minR) : 1e6;
        };
      }

      const snapSurface = (p, dir, maxDist) => {
        if (!snapSDF) return p;
        let q = p.slice();
        for (let it = 0; it < 3; it++) {
          const d = snapSDF(q);
          if (Math.abs(d) > maxDist * 1.5 || Math.abs(d) < 1e-4) break;
          q = sub(q, mul(dir, clamp(d, -maxDist, maxDist)));
        }
        return q;
      };

      // нос
      if (Hd.nose.on) {
        const ls = hList[hList.length - 1], ns = Hd.nose.size;
        const tip = snapSurface(hp(1, ls[3]), hf, Lh * 0.25);
        const nc = add(tip, mul(hf, ns * 0.3));
        blob(nc, [1, 0, 0], hu, hf, ns * 1.15, ns * 0.85, ns * 0.9, BW1(bi.head), hexc(Hd.nose.col), 11, segN(7, 5), segN(4, 3));
      }
      // глаза
      {
        const E = Hd.eye, nr = parts.head.n;
        for (const side of [1, -1]) {
          const sp = surfPoint(parts.head, E.u * (nr - 1), E.v, side), nm = side > 0 ? 'eyeL' : 'eyeR', eb = BW1(bi[nm]);
          const az = sp.n, pSurf = snapSurface(sp.p, az, Hd.w * 0.45), c = add(pSurf, mul(az, E.size * 0.25));
          const ax = nrm(sub(hf, mul(az, dot(hf, az)))), ay = cross(az, ax);
          bones[bi[nm]].pivot = c.slice();
          const eyeCol = hexc(E.irisOn ? E.iris : E.col);
          blob(c, ax, ay, az, E.size, E.size, E.size * 0.55, eb, eyeCol, 7, segN(7, 5), segN(4, 3));
          const pw = E.pupil === 'slit' ? E.size * 0.22 : E.size * 0.56, ph = E.pupil === 'slit' ? E.size * 0.85 : E.size * 0.56;
          blob(add(c, mul(az, E.size * 0.36)), ax, ay, az, pw, ph, E.size * 0.35, eb, hexc(E.col), 7, segN(6, 4), 3);
          if (E.glint) blob(add(add(add(c, mul(az, E.size * 0.52)), mul(ax, E.size * 0.28)), mul(ay, E.size * 0.3)), ax, ay, az, E.size * 0.17, E.size * 0.17, E.size * 0.12, eb, [1, 1, 1], 7, 5, 3);
        }
      }

      // ---------- уши ----------
      const Er = R.ears;
      if (Er.on && lod < 3) {
        const nr = parts.head.n, oo = Er.out * DEG, bb = Er.back * DEG;
        const dl = [Math.sin(oo), Math.cos(oo) * Math.cos(bb), -Math.cos(oo) * Math.sin(bb)];
        const e = lerp(6, 1.25, clamp(Er.tip, 0, 1)), prof = s => Math.pow(Math.max(0, 1 - Math.pow(s, e)), 0.55) * 0.96 + 0.04;
        const cO = hexc(Er.outer), cI = hexc(Er.inner), cR = hexc(Er.rim);
        for (const side of [1, -1]) {
          const sp = surfPoint(parts.head, Er.t * (nr - 1), Er.v, side), nm = side > 0 ? 'earL' : 'earR';
          const dir = add(add(mul([1, 0, 0], side * dl[0]), mul(hu, dl[1])), mul(hf, dl[2]));
          const pSurf = snapSurface(sp.p, sp.n, Hd.w * 0.5);
          const base = sub(pSurf, mul(sp.n, Er.w * 0.25));
          bones[bi[nm]].pivot = base.slice();
          const pts = [], rx = [], ry = [], nE = Math.max(3, Math.round(4 * df));
          for (let k = 0; k <= nE; k++) {
            const s = k / nE;
            pts.push(sub(add(base, mul(dir, Er.len * s)), [0, Er.droop * Er.len * s * s, 0]));
            rx.push(Er.w * prof(s)); ry.push(Er.thick * (1 - 0.45 * s) + 0.003);
          }
          const sideRef = Er.side ? [0, 0, side] : [1, 0, 0];
          const innerLo = Er.side ? (v => 1 - sstep(0.3, 0.46, v)) : (v => sstep(0.54, 0.7, v));
          tubeLoft(pts, rx, ry, {
            b: BW1(bi[nm]), part: 4, seg: Math.max(4, Er.seg | 0), side: sideRef, square: 2,
            color: (u, v) => {
              let c = cO;
              const mi = innerLo(v) * sstep(0.04, 0.2, u) * (1 - sstep(Er.innerSize - 0.1, Er.innerSize + 0.08, u));
              c = mixc(c, cI, mi);
              const edgeK = 1 - clamp(Math.abs(v - 0.5) * 4, 0, 1);
              return mixc(c, cR, edgeK * 0.55 * (0.4 + 0.6 * u));
            }
          });
        }
      }

      // ---------- рога / ветвистые рога ----------
      const Hn = R.horns;
      if (Hn.type !== 'none' && lod < 3) {
        const hb = BW1(bi.head), nr = parts.head.n;
        const cBase = hexc(Hn.base), cTip = hexc(Hn.tip), cRing = hexc(Hn.ring);
        const hcol = (u) => {
          let c = mixc(cBase, cTip, sstep(0.1, 1, u));
          if (Hn.ridges > 0) c = mixc(c, cRing, sstep(0.6, 0.92, Math.sin(u * Hn.ridges * TAU) * 0.5 + 0.5) * 0.55);
          return c;
        };
        const oo = Hn.out * DEG, bb = Hn.back * DEG;
        const beamPts = (d0, len, steps, pitchTot, inTot) => {
          const pts = [[0, 0, 0]]; let d = d0.slice();
          for (let k = 0; k < steps; k++) {
            const w = 0.4 + 1.2 * (k + 0.5) / steps;
            d = rotZ(d, inTot * DEG / steps * w); d = rotX(d, pitchTot * DEG / steps * w); d = nrm(d);
            pts.push(add(pts[k], mul(d, len / steps)));
          }
          return pts;
        };
        const flatPalm = Hn.palm > 0;
        for (const side of [1, -1]) {
          const sp = surfPoint(parts.head, Hn.t * (nr - 1), Hn.v, side);
          const pSurf = snapSurface(sp.p, sp.n, Hd.w * 0.5);
          const base = sub(pSurf, mul(sp.n, Hn.thick * 0.7));
          const W = q => [base[0] + side * q[0], base[1] + q[1], base[2] + q[2]];
          const d0 = nrm([Math.sin(oo), Math.cos(oo) * Math.cos(bb), -Math.cos(oo) * Math.sin(bb)]);
          const steps = Math.max(5, Math.round((Hn.type === 'spiral' ? 14 : 8) * Math.max(0.6, df)));
          const isAnt = Hn.type === 'antlers';
          const pitchTot = Hn.type === 'spikes' || Hn.type === 'ossicone' ? 0 : Hn.pitch, inTot = (Hn.type === 'spikes' || Hn.type === 'ossicone') ? 0 : Hn.inward;
          let bp = beamPts(d0, Hn.len, steps, pitchTot, inTot);
          let rad = bp.map((_, i) => Hn.thick * (1 - 0.78 * Math.pow(i / (bp.length - 1), 0.9)));
          const sm = smoothPath(bp, rad, lod === 0 ? 1 : 0); bp = sm.pts; rad = sm.rad;
          const wp = bp.map(W), nB = bp.length;
          const rx = rad.map((r, i) => { const s = i / (nB - 1); return r * (flatPalm ? 1 + Hn.palm * 5 * sstep(0.35, 0.6, s) * (1 - 0.3 * sstep(0.8, 1, s)) : 1); });
          const ryy = rad.map((r, i) => { const s = i / (nB - 1); return r * (flatPalm ? 1 - 0.5 * Hn.palm * sstep(0.35, 0.6, s) : 1); });
          tubeLoft(wp, rx, ryy, { b: hb, part: 8, seg: Math.max(4, Hn.seg | 0), side: flatPalm ? [0, 0, 1] : [1, 0, 0], color: u => hcol(u) });
          if (Hn.type === 'ossicone' && Hn.tuftSize > 0) {
            const tp = wp[nB - 1], ts = Hn.tuftSize;
            blob(tp, [1, 0, 0], [0, 0, 1], [0, 1, 0], ts, ts, ts * 1.1, hb, hexc(Hn.tuft), 8, segN(6, 4), segN(4, 3));
          }
          if (isAnt) {
            const at = f => {
              const q = f * (nB - 1), i = Math.min(nB - 2, Math.floor(q)), t = q - i;
              return { p: lerp3(bp[i], bp[i + 1], t), d: nrm(sub(bp[i + 1], bp[i])), r: lerp(rad[i], rad[i + 1], t) };
            };
            const tine = (p0, dir, tl, r0, up) => {
              const pts = [p0]; let d = dir;
              for (let k = 0; k < 3; k++) { d = nrm(add(mul(d, 0.68), mul(up, 0.32))); pts.push(add(pts[k], mul(d, tl / 3))); }
              const wpts = pts.map(W), rr = [r0, r0 * 0.78, r0 * 0.5, r0 * 0.16];
              tubeLoft(wpts, rr, rr, { b: hb, part: 8, seg: Math.max(4, (Hn.seg | 0) - 1), color: u => mixc(hcol(0.5 + u * 0.5), cTip, u * 0.5) });
            };
            const nT = Hn.tines | 0;
            for (let i = 0; i < nT; i++) {
              const s = nT <= 1 ? Hn.tineStart : lerp(Hn.tineStart, 0.9, i / (nT - 1)), a = at(s);
              const fw = nrm(sub([0, 0, 1], mul(a.d, a.d[2]))), ta = Hn.tineAngle * DEG;
              const dir = nrm(add(add(mul(a.d, Math.cos(ta)), mul(fw, Math.sin(ta))), [0.14, 0, 0]));
              const tl = Hn.len * Hn.tineLen * (i === 0 ? 1.15 : 1) * (1 - 0.3 * i / Math.max(1, nT));
              tine(a.p, dir, tl, Math.max(0.003, a.r * 0.62), [0, 1, 0]);
            }
            const cN = Hn.crown | 0;
            if (cN > 0) {
              const a = at(1), fw = nrm(sub([0, 0, 1], mul(a.d, a.d[2])));
              for (let k = 0; k < cN; k++) {
                const ang = (k - (cN - 1) / 2) * 0.75;
                const dir = nrm(add(a.d, mul(fw, Math.sin(ang) * 1.1)));
                tine(a.p, dir, Hn.len * Hn.tineLen * 0.7, Math.max(0.003, a.r * 0.9), [0, 1, 0]);
              }
            }
          }
        }
      }

      // ---------- ноги (лофт при useMeta=false; когти и копыта всегда) ----------
      if (Lg.on) {
        const segR = Math.max(1, Lg.segRings | 0);
        for (const id of ['HL', 'HR', 'FL', 'FR']) {
          const lb = limbs[id], q = lb.q, J = lb.J, rr = q.r, bn = k => bi[id + k];
          if (!useMeta) {
            const st = [], d0 = nrm(sub(J[1], J[0]));
            st.push({ p: sub(J[0], mul(d0, rr[0] * 0.9)), rx: rr[0] * Lg.flat, ry: rr[0], b: BW1(bn(0)), u: 0 });
            for (let i = 0; i < 3; i++) for (let k = 1; k <= segR; k++) {
              const f = k / segR;
              let r = lerp(rr[i], rr[i + 1], f);
              if (i === 0 && k < segR) r *= q.bulge;
              const b = k < segR ? BW1(bn(i)) : BW2(bn(i), bn(i + 1), 0.5);
              st.push({ p: lerp3(J[i], J[i + 1], f), rx: r * Lg.flat, ry: r, b, u: (i + f) / 3 });
            }
            loft(st, { seg: segN(Lg.seg, 4), square: 2.1, part: 6, capEnd: true, color: (u, v) => paintSurface(Lg.colors, u, v) });
          }
          const A = J[3], x = A[0], pcol = (v) => mixc(paintSurface(Lg.colors, 1, v), hexc(Pw.col), Pw.blend);
          if (isPaw) {
            const hh = q.pawH * 0.5, pl = q.pawLen, pw = q.pawW;
            if (!useMeta) {
              const pts = [[x, hh, A[2] - pl * 0.15], [x, hh, A[2] + pl * 0.5], [x, hh * 0.85, A[2] + pl]];
              const rxx = [pw * 0.9, pw * 1.1, pw * 0.8], ryy = [hh, hh, hh * 0.85];
              const bw = [BW2(bn(2), bn(3), 0.5), BW1(bn(3)), BW1(bn(3))];
              const stp = pts.map((p, i) => ({ p, rx: rxx[i], ry: ryy[i], b: bw[i], u: i / 2 }));
              loft(stp, { seg: segN(6, 4), square: 2.2, part: 10, color: (u, v) => pcol(v) });
            }
            if (Pw.claws > 0.02) {
              const cl = Pw.clawLen * Pw.claws, cc = hexc(Pw.clawCol), cr = Math.max(0.0035, pw * 0.14);
              [-0.55, 0, 0.55].forEach(o => {
                const b0 = [x + o * pw * 0.9, hh * 0.8, A[2] + pl * 0.98], b1 = add(b0, [0, -cl * 0.45, cl]);
                tubeLoft([b0, b1], [cr, 0.0012], [cr, 0.0012], { b: BW1(bn(3)), part: 10, seg: 3, color: () => cc, capStart: false, capEnd: false });
              });
            }
          } else {
            const nH = Pw.type === 'cloven' ? 2 : 1, hc = hexc(Pw.hoofCol), r3 = rr[3], toe = lb.pawDrop * 0.35;
            for (let h = 0; h < nH; h++) {
              const dx = nH === 2 ? (h === 0 ? -1 : 1) * r3 * 0.62 : 0, wsc = (nH === 2 ? 0.58 : 1) * Pw.hoofW;
              const pts = [[x + dx, A[1] + 0.002, A[2]], [x + dx, A[1] * 0.5, A[2] + toe * 0.35], [x + dx, 0.006, A[2] + toe]];
              const stp = pts.map((p, i) => ({ p, rx: r3 * [1.0, 1.18, 1.28][i] * wsc * Lg.flat * 1.1, ry: r3 * [1.0, 1.12, 1.2][i] * wsc, b: i === 0 ? BW2(bn(2), bn(3), 0.5) : BW1(bn(3)), u: i / 2 }));
              loft(stp, { seg: segN(6, 4), square: 2.6, part: 10, color: () => hc });
            }
          }
        }
      }

      // ---------- шерсть / грива: пучки-лезвия по поверхности частей ----------
      R.fur.forEach((g, gi) => {
        if (g.on === false || lod >= 3) return;
        const Lf = parts[g.where]; if (!Lf) return;
        const colSrc = { body: Bd.colors, neck: Nk.colors, head: Hd.colors, tail: Tc.colors }[g.where];
        const rows = Math.max(1, Math.round(g.rows * Math.max(0.5, Math.sqrt(df)))), cols = Math.max(1, Math.round(g.cols * Math.max(0.5, Math.sqrt(df))));
        const cTuft = hexc(g.col), cTip = hexc(g.col2);
        for (let r = 0; r < rows; r++) {
          const fr = rows === 1 ? 0.5 : r / (rows - 1), u = lerp(g.u0, g.u1, fr);
          for (let c = 0; c < cols; c++) {
            const v = lerp(g.v0, g.v1, cols === 1 ? 0.5 : c / (cols - 1));
            for (const side of (v <= 0.001 ? [1] : [1, -1])) {
              const fidx = u * (Lf.n - 1), sp = surfPoint(Lf, fidx, v, side), i0 = Math.min(Lf.n - 2, Math.floor(fidx));
              const back = nrm(sub(Lf.st[i0].p, Lf.st[i0 + 1].p)), seed = gi * 17.3 + r * 3.1 + c * 1.7 + side * 0.9;
              const jv = 1 + (hsh(seed, 1.3) - 0.5) * 2 * g.jitter;
              const dir = nrm(add(add(mul(sp.n, g.out), mul(back, g.sweep)), [0, -g.droop, 0]));
              const len = g.len * jv * lerp(1, g.lenEnd, fr), wd = g.width * (0.85 + 0.3 * hsh(seed, 5.5));
              const pSurf = (g.where === 'head' && v > 0.6) ? sp.p : snapSurface(sp.p, sp.n, 0.045 * L);
              const p0 = sub(pSurf, mul(sp.n, wd * 0.25));
              const side3 = nrm(cross(dir, sp.n)), curlV = mul(side3, g.curl * len * 0.5 * side);
              const p1 = add(add(p0, mul(dir, len * 0.55)), mul(curlV, 0.4)), p2 = add(add(p0, mul(dir, len)), curlV);
              const base = colSrc ? mixc(paintSurface(colSrc, sp.u, v), cTuft, g.mix) : cTuft;
              const stp = [[p0, 0.5, 0.35], [p1, 0.38, 0.26], [p2, 0.06, 0.05]].map(([p, w, t], i) => ({ p, rx: wd * w, ry: wd * t, b: sp.b, u: i / 2 }));
              loft(stp, { seg: 4, square: 2, part: 9, side: side3, capStart: false, capEnd: false, color: u2 => mixc(base, cTip, sstep(0.25, 1, u2) * 0.85) });
            }
          }
        }
      });

      // ---------- вертикальный градиент (дешёвое «затенение у земли») ----------
      const count = P.length / 3;
      if (R.style.ao > 0 && count) {
        let mn = 1e9, mx = -1e9;
        for (let i = 0; i < count; i++) { const pt = PART[i]; if (pt === 0 || pt === 1 || pt === 2 || pt === 6) { const y = P[i * 3 + 1]; if (y < mn) mn = y; if (y > mx) mx = y; } }
        const span = Math.max(0.01, mx - mn);
        for (let i = 0; i < count; i++) {
          const k = 1 - R.style.ao * Math.pow(1 - clamp((P[i * 3 + 1] - mn) / span, 0, 1), 1.6);
          C[i * 3] *= k; C[i * 3 + 1] *= k; C[i * 3 + 2] *= k;
        }
      }

      const scale = R.size / (L || 1);
      return {
        R, lod, count, bones, boneIdx: bi, limbs,
        P: new Float32Array(P), N: new Float32Array(N), C: new Float32Array(C),
        BI: new Uint16Array(BI), BW: new Float32Array(BWt), PART: new Float32Array(PART),
        tailCount: tN, neckSegs: nSeg, tilt, Cc, ground: 0, scale,
        dims: { L, reachF, reachH, wheelbase: Math.abs(rf[2] - rh[2]), track: Math.abs(rh[0]) || 0.1 }
      };
    }

    // =======================================================================
    // ПОЗА -> МАТРИЦЫ КОСТЕЙ -> СКИННИНГ (до 4 костей на вершину)
    // =======================================================================
    const _rm = new Float64Array(9), _aM = new Float64Array(9), _linM = new Float64Array(9);
    function eulerInto(o, rx, ry, rz) {
      const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
      o[0] = cz * cy; o[1] = cz * sy * sx - sz * cx; o[2] = cz * sy * cx + sz * sx;
      o[3] = sz * cy; o[4] = sz * sy * sx + cz * cx; o[5] = sz * sy * cx - cz * sx;
      o[6] = -sy;     o[7] = cy * sx;                o[8] = cy * cx;
    }
    function mm3Into(o, a, b, ao) {
      ao = ao || 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[ao + i * 3] * b[j] + a[ao + i * 3 + 1] * b[3 + j] + a[ao + i * 3 + 2] * b[6 + j];
    }
    // K[i*12..]: 3x3 (строками) + сдвиг так, что мировая точка = K*x_rest
    function boneMatrices(model, pose) {
      const bn = model.bones, nb = bn.length;
      const Wm = model._wm || (model._wm = new Float32Array(nb * 12)), K = model._k || (model._k = new Float32Array(nb * 12));
      for (let i = 0; i < nb; i++) {
        const b = bn[i], p = (pose && pose[b.name]) || null;
        eulerInto(_rm, p ? p.rx || 0 : 0, p ? p.ry || 0 : 0, p ? p.rz || 0 : 0);
        const sx = p && p.sx != null ? p.sx : 1, sy = p && p.sy != null ? p.sy : 1, sz = p && p.sz != null ? p.sz : 1;
        _aM[0] = _rm[0] * sx; _aM[1] = _rm[1] * sy; _aM[2] = _rm[2] * sz;
        _aM[3] = _rm[3] * sx; _aM[4] = _rm[4] * sy; _aM[5] = _rm[5] * sz;
        _aM[6] = _rm[6] * sx; _aM[7] = _rm[7] * sy; _aM[8] = _rm[8] * sz;
        const pv = b.pivot, par = b.parent >= 0 ? bn[b.parent] : null;
        const tx = (par ? pv[0] - par.pivot[0] : pv[0]) + (p ? p.tx || 0 : 0);
        const ty = (par ? pv[1] - par.pivot[1] : pv[1]) + (p ? p.ty || 0 : 0);
        const tz = (par ? pv[2] - par.pivot[2] : pv[2]) + (p ? p.tz || 0 : 0);
        const o = i * 12;
        if (par) {
          const po = b.parent * 12;
          mm3Into(_linM, Wm, _aM, po);
          for (let k = 0; k < 9; k++) Wm[o + k] = _linM[k];
          Wm[o + 9]  = Wm[po]     * tx + Wm[po + 1] * ty + Wm[po + 2] * tz + Wm[po + 9];
          Wm[o + 10] = Wm[po + 3] * tx + Wm[po + 4] * ty + Wm[po + 5] * tz + Wm[po + 10];
          Wm[o + 11] = Wm[po + 6] * tx + Wm[po + 7] * ty + Wm[po + 8] * tz + Wm[po + 11];
        } else {
          for (let k = 0; k < 9; k++) Wm[o + k] = _aM[k];
          Wm[o + 9] = tx; Wm[o + 10] = ty; Wm[o + 11] = tz;
        }
        for (let k = 0; k < 9; k++) K[o + k] = Wm[o + k];
        K[o + 9]  = Wm[o + 9]  - (Wm[o]     * pv[0] + Wm[o + 1] * pv[1] + Wm[o + 2] * pv[2]);
        K[o + 10] = Wm[o + 10] - (Wm[o + 3] * pv[0] + Wm[o + 4] * pv[1] + Wm[o + 5] * pv[2]);
        K[o + 11] = Wm[o + 11] - (Wm[o + 6] * pv[0] + Wm[o + 7] * pv[1] + Wm[o + 8] * pv[2]);
      }
      return K;
    }

    // out: Float32Array(count*9): pos3 nrm3 rgb3
    function skin(model, pose, out, scale) {
      scale = scale || 1;
      const K = boneMatrices(model, pose), n = model.count;
      const P = model.P, N = model.N, C = model.C, BI = model.BI, BW = model.BW;
      for (let i = 0; i < n; i++) {
        const i3 = i * 3, i4 = i * 4, x = P[i3], y = P[i3 + 1], z = P[i3 + 2], nx = N[i3], ny = N[i3 + 1], nz = N[i3 + 2];
        let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0;
        for (let k = 0; k < 4; k++) {
          const w = BW[i4 + k]; if (w <= 0) continue;
          const a = BI[i4 + k] * 12;
          px += w * (K[a] * x + K[a + 1] * y + K[a + 2] * z + K[a + 9]);
          py += w * (K[a + 3] * x + K[a + 4] * y + K[a + 5] * z + K[a + 10]);
          pz += w * (K[a + 6] * x + K[a + 7] * y + K[a + 8] * z + K[a + 11]);
          qx += w * (K[a] * nx + K[a + 1] * ny + K[a + 2] * nz);
          qy += w * (K[a + 3] * nx + K[a + 4] * ny + K[a + 5] * nz);
          qz += w * (K[a + 6] * nx + K[a + 7] * ny + K[a + 8] * nz);
        }
        const ql = Math.hypot(qx, qy, qz) || 1, o = i * 9;
        out[o] = px * scale; out[o + 1] = py * scale; out[o + 2] = pz * scale;
        out[o + 3] = qx / ql; out[o + 4] = qy / ql; out[o + 5] = qz / ql;
        out[o + 6] = C[i3]; out[o + 7] = C[i3 + 1]; out[o + 8] = C[i3 + 2];
      }
      return n;
    }

    // =======================================================================
    // ПОХОДКИ, IK, ПОЗЫ
    // режимы: 'rest', 'idle', 'graze', 'walk', 'trot', 'gallop', 'pose'
    // =======================================================================
    const LEG_IDS = ['HL', 'FL', 'HR', 'FR']; // порядок фаз в anim.<gait>.offs
    const MANUAL_KEYS = ['bodyPitch', 'bodyRoll', 'bodyYaw', 'crouch', 'shiftZ', 'spineArch', 'spineBend', 'neckPitch', 'neckYaw', 'headPitch', 'headYaw', 'headRoll', 'jaw', 'earL', 'earR', 'blink', 'tailLift', 'tailSway', 'tailCurl', 'liftHL', 'liftFL', 'liftHR', 'liftFR'];
    function defaultManualPose() { const m = {}; MANUAL_KEYS.forEach(k => { m[k] = 0; }); return m; }

    function gaitInfo(model, mode, speedMps) {
      const R = model.R, g = R.anim[mode];
      if (!g || g.duty == null) return null;
      const d = model.dims, reachAvg = (d.reachF + d.reachH) / 2, sc = model.scale;
      const vm = speedMps != null ? speedMps : (g.speed > 0 ? g.speed : Math.sqrt(Math.max(0.01, g.fr) * 9.81 * Math.max(0.02, d.reachH * sc)));
      const vu = vm / sc, S = Math.max(0.02, g.stride * reachAvg);
      return { speedMps: vm, speedUnits: vu, stride: S, freq: vu * g.duty / S, duty: g.duty };
    }

    function solvePlanar(zt, yt, L1, L2, bend) {
      const d = Math.hypot(zt, yt) || 1e-6, dc = clamp(d, Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-4);
      const psiT = Math.atan2(zt, -yt), A = Math.acos(clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1));
      const psi1 = psiT + bend * A, tz = zt * dc / d, ty = yt * dc / d;
      const kz = L1 * Math.sin(psi1), ky = -L1 * Math.cos(psi1);
      return [psi1, Math.atan2(tz - kz, -(ty - ky))];
    }

    // 2-костный IK + заданная ориентация плюсны/лапы; результат пишется в pose
    function solveLeg(model, K, lb, T, psi3w, psi4w, pose, abduct) {
      const o = lb.parent * 12;
      const a = K[o], b = K[o + 1], c = K[o + 2], d = K[o + 3], e = K[o + 4], f = K[o + 5], g = K[o + 6], h = K[o + 7], i = K[o + 8];
      const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) || 1e-9;
      const iv = [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det, (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det, (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det];
      const wx = T[0] - K[o + 9], wy = T[1] - K[o + 10], wz = T[2] - K[o + 11];
      const lx = iv[0] * wx + iv[1] * wy + iv[2] * wz, ly = iv[3] * wx + iv[4] * wy + iv[5] * wz, lz = iv[6] * wx + iv[7] * wy + iv[8] * wz;
      const H = lb.J[0], dx = lx - H[0], dy = ly - H[1], dz = lz - H[2];
      const alpha = clamp(Math.atan2(dx, -dy), -0.7, 0.7) * abduct;
      const yp = -dx * Math.sin(alpha) + dy * Math.cos(alpha);
      const phiP = Math.atan2(K[o + 7], K[o + 4]);
      const p3 = psi3w + phiP, p4 = psi4w + phiP;
      const L1 = lb.lens[0], L2 = lb.lens[1], L3 = lb.lens[2], ps = lb.psi;
      const hz = dz - L3 * Math.sin(p3), hy = yp + L3 * Math.cos(p3);
      const sol = solvePlanar(hz, hy, L1, L2, lb.fore ? -1 : 1);
      const d1 = sol[0] - ps[0], d2 = sol[1] - ps[1], d3 = p3 - ps[2], d4 = p4 - ps[3];
      pose[lb.id + '0'] = { rx: -d1, rz: alpha };
      pose[lb.id + '1'] = { rx: -(d2 - d1) };
      pose[lb.id + '2'] = { rx: -(d3 - d2) };
      pose[lb.id + '3'] = { rx: -(d4 - d3) };
    }

    function evalPose(model, mode, t, manual, env) {
      env = env || {};
      const R = model.R, A = R.anim, pose = {};
      if (!mode || mode === 'rest') return pose;
      const g = n => pose[n] || (pose[n] = {});
      const ad = (n, k, v) => { const o = g(n); o[k] = (o[k] || 0) + v; };
      const nS = model.neckSegs, nT = model.tailCount, limbs = model.limbs, d = model.dims;
      const reachAvg = (d.reachF + d.reachH) / 2;
      const GH = env.groundH || (() => 0);
      const isGait = !!(A[mode] && A[mode].duty != null);
      const gi = isGait ? gaitInfo(model, mode, env.speedMps) : null, ga = isGait ? A[mode] : null;
      const cyc = isGait ? (env.phase != null ? env.phase : t * gi.freq) : 0;
      const qf = r => Math.max(1, Math.round(r * 8)) / 8;
      const pulse = (rate, seed) => { const tt = t * qf(rate), k = Math.floor(tt), ph = tt - k; return hsh(k % Math.round(8 * qf(rate)), seed) < 0.5 ? Math.pow(Math.sin(Math.PI * clamp(ph / 0.22, 0, 1)), 2) : 0; };

      // --- наклон корпуса по рельефу (плоскость по четырём опорам) ---
      const fh = {};
      LEG_IDS.forEach(id => { const J3 = limbs[id].J[3]; fh[id] = GH(J3[0], J3[2]); });
      const hF = (fh.FL + fh.FR) / 2, hH = (fh.HL + fh.HR) / 2, hL = (fh.HL + fh.FL) / 2, hR = (fh.HR + fh.FR) / 2;
      let pitchB = -Math.atan2(hF - hH, Math.max(0.05, d.wheelbase)), rollB = Math.atan2(hL - hR, Math.max(0.05, d.track * 2));
      let yawB = 0, ty = (hF + hH) / 2, tz = 0;
      let flexS = 0, flexL = 0, neckP = 0, neckY = 0, headP = 0, headY = 0, headR = 0, jaw = 0, earL = 0, earR = 0, earLx = 0, earRx = 0, blink = 0;
      let tailY = 0, tailP = 0, tailC = 0, tailLag = 0.5, breath = 0;
      const lift = { HL: 0, FL: 0, HR: 0, FR: 0 };
      const dists = {};

      if (mode === 'idle') {
        const a = A.idle, sp = Math.sin(TAU * qf(a.breathRate) * t);
        breath = sp * a.breath;
        const look = a.look * DEG * (0.6 * Math.sin(TAU * qf(a.lookRate) * t) + 0.4 * Math.sin(TAU * qf(a.lookRate * 1.7) * t + 1.3));
        headY = look * 0.6; neckY = look * 0.4; headP = 4 * DEG * Math.sin(TAU * qf(a.lookRate * 0.8) * t + 0.5);
        tailY = a.tailSway * DEG * Math.sin(TAU * qf(a.tailRate) * t) + (a.tailWag > 0 ? a.tailWag * DEG * Math.sin(TAU * 3 * t) : 0);
        const p1 = pulse(a.earRate, 1.1) * a.earTwitch, p2 = pulse(a.earRate, 7.7) * a.earTwitch;
        earL = p1 * 0.5; earLx = p1 * 0.4; earR = -p2 * 0.5; earRx = p2 * 0.4;
        if (a.blinkEvery > 0) { const ph = fract(t / a.blinkEvery); blink = ph < 0.05 ? Math.sin(Math.PI * ph / 0.05) : 0; }
        rollB += a.shift * 2 * DEG * Math.sin(TAU * qf(0.1) * t);
        jaw = a.pant * (0.5 + 0.5 * Math.sin(TAU * qf(2.5) * t)) * 0.4;
      } else if (mode === 'graze') {
        const a = A.graze, dep = a.depth;
        neckP = dep * (R.neck.a0 + 40) * DEG; headP = dep * 22 * DEG;
        neckP += a.bite * DEG * Math.sin(TAU * qf(a.biteRate) * t) * 0.5; jaw = Math.max(0, Math.sin(TAU * qf(a.biteRate) * t * 2)) * 0.25 * dep;
        tailY = a.tailSway * DEG * Math.sin(TAU * qf(0.5) * t);
        const p1 = pulse(0.3, 2.2) * a.earTwitch; earL = p1 * 0.5; earLx = p1 * 0.4;
        breath = A.idle.breath * Math.sin(TAU * qf(0.35) * t);
        rollB += 1.5 * DEG * Math.sin(TAU * qf(0.12) * t);
      } else if (isGait) {
        const a = ga, TW = TAU;
        const nB = mode === 'walk' ? 4 : mode === 'trot' ? 2 : 1, bph = mode === 'walk' ? 0.08 : mode === 'trot' ? 0.25 : 0.5;
        ty += a.bob * reachAvg * Math.cos(TW * nB * (cyc - bph)) - (a.crouch != null ? a.crouch : 0.07) * reachAvg;
        if (mode === 'gallop') pitchB += (a.pitch || 0) * DEG * Math.sin(TW * (cyc - 0.2));
        flexS = a.spine * DEG * Math.sin(TW * (cyc - (mode === 'gallop' ? 0.3 : 0.1)));
        flexL = a.lateral * DEG * Math.sin(TW * (cyc + 0.15));
        yawB = -flexL * 0.25;
        const nod = a.nod * DEG * Math.sin(TW * (cyc - 0.05));
        neckP = nod; headP = -nod * 0.5;
        tailY = a.tailSway * DEG * Math.sin(TW * (cyc + 0.2)); tailP = a.tailLift * DEG;
        const ek = 0.3 * Math.sin(TW * cyc * 2); earLx = ek * 0.3; earRx = ek * 0.3;
        LEG_IDS.forEach((id, idx) => {
          const ph = fract(cyc + a.offs[idx]), duty = a.duty, S = gi.stride, lf = a.lift * reachAvg;
          let dz, dy = 0, mt, tt = 0, stance = ph < duty;
          if (stance) { const s = ph / duty; dz = S * (0.5 - s); mt = a.metaSwing * (2 * s - 1); }
          else {
            const u = (ph - duty) / (1 - duty), e = 0.5 * (u + u * u * (3 - 2 * u));
            dz = S * (-0.5 + e); dy = lf * Math.sin(Math.PI * Math.pow(u, 0.85));
            const bmp = Math.pow(Math.sin(Math.PI * u), 1.3);
            mt = lerp(a.metaSwing, -a.metaSwing, u) - a.metaFlex * bmp; tt = a.toe * bmp;
          }
          dists[id] = { dz, dy, mt, tt };
        });
      } else if (mode === 'pose') {
        const m = manual || {};
        pitchB += (m.bodyPitch || 0) * DEG; rollB += (m.bodyRoll || 0) * DEG; yawB = (m.bodyYaw || 0) * DEG;
        ty -= (m.crouch || 0) * reachAvg * 0.6; tz = (m.shiftZ || 0) * reachAvg * 0.3;
        flexS = (m.spineArch || 0) * DEG; flexL = (m.spineBend || 0) * DEG;
        neckP = (m.neckPitch || 0) * DEG; neckY = (m.neckYaw || 0) * DEG; headP = (m.headPitch || 0) * DEG; headY = (m.headYaw || 0) * DEG; headR = (m.headRoll || 0) * DEG;
        jaw = clamp(m.jaw || 0, 0, 1); earL = (m.earL || 0) * DEG; earR = -(m.earR || 0) * DEG; blink = clamp(m.blink || 0, 0, 1);
        tailP = (m.tailLift || 0) * DEG; tailY = (m.tailSway || 0) * DEG; tailC = (m.tailCurl || 0) * DEG;
        LEG_IDS.forEach(id => { lift[id] = m['lift' + id] || 0; });
      }

      // --- корпус ---
      const root = g('root');
      root.rx = -pitchB; root.rz = rollB; root.ry = yawB; root.ty = ty; root.tz = tz;
      const SW = [-0.5, 0.3, 0.3, 0.4], SN = ['pelvis', 'spine0', 'spine1', 'chest'], LW = [-0.4, 0.3, 0.3, 0.3];
      let spineSum = 0;
      SN.forEach((n, k) => { ad(n, 'rx', flexS * SW[k]); ad(n, 'ry', flexL * LW[k]); spineSum += flexS * SW[k]; });
      if (breath) { const o = g('spine0'); o.sx = 1 + 0.6 * breath; o.sy = 1 + breath; o.sz = 1 + 0.5 * breath; }
      const hl = isGait ? ga.headLevel : (mode === 'idle' ? 1 : 0.7);
      for (let j = 0; j < nS; j++) { ad('neck' + j, 'rx', neckP / nS); ad('neck' + j, 'ry', neckY / nS); }
      const head = g('head');
      head.rx = (headP || 0) - (pitchB * -1 + spineSum) * hl * (mode === 'graze' ? 0.3 : 1);
      head.ry = headY; head.rz = headR;
      g('jaw').rx = jaw * 0.6;
      g('earL').rz = earL; g('earL').rx = earLx; g('earR').rz = earR; g('earR').rx = earRx;
      if (blink > 0) { g('eyeL').sy = 1 - 0.92 * blink; g('eyeR').sy = 1 - 0.92 * blink; }
      for (let j = 0; j < nT; j++) {
        ad('tail' + j, 'ry', tailY / Math.max(1, nT) * 1.6 * Math.cos(j * tailLag * 0.6));
        ad('tail' + j, 'rx', -(tailP / nT)); ad('tail' + j, 'ry', tailC / nT);
      }

      // --- ноги: IK по целям ---
      const K = boneMatrices(model, pose);
      LEG_IDS.forEach(id => {
        const lb = limbs[id], J3 = lb.J[3], q = dists[id] || { dz: 0, dy: 0, mt: 0, tt: 0 };
        const x = J3[0], z = J3[2] + q.dz + lift[id] * reachAvg * 0.15;
        const y = lb.pawDrop + GH(x, z) + q.dy + lift[id] * reachAvg * 0.7;
        const slope = Math.atan2(GH(x, z + 0.05) - GH(x, z - 0.05), 0.1);
        const hoof = lb.psi[3] < 1.2;
        const psi3w = lb.psi[2] + q.mt * DEG, psi4w = lb.psi[3] + slope - q.tt * DEG * (hoof ? 0.5 : 1);
        solveLeg(model, K, lb, [x, y, z], psi3w, psi4w, pose, 0.8);
      });
      return pose;
    }

    function getClipPeriod(model, mode) {
      const gi = model && model.R && model.R.anim[mode] && model.R.anim[mode].duty != null ? gaitInfo(model, mode) : null;
      return gi ? 1 / gi.freq : 8;
    }

    function bake(recipe, mode, frames, lod, duration, env) {
      const m = build(recipe, lod || 0);
      const dur = duration || getClipPeriod(m, mode), n = m.count, buf = new Float32Array(n * 9), pos = [], nor = [];
      for (let i = 0; i < frames; i++) {
        skin(m, evalPose(m, mode, (i / frames) * dur, null, env), buf, 1);
        const p = new Float32Array(n * 3), q = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) { const o = k * 9, o3 = k * 3; p[o3] = buf[o]; p[o3 + 1] = buf[o + 1]; p[o3 + 2] = buf[o + 2]; q[o3] = buf[o + 3]; q[o3 + 1] = buf[o + 4]; q[o3 + 2] = buf[o + 5]; }
        pos.push(p); nor.push(q);
      }
      return { clip: mode, frames, duration: dur, vertexCount: n, pos, nor, col: m.C.slice(), part: m.PART.slice() };
    }

    function toMesh(recipe, lod, mode, t, scale, manual, env) {
      const m = build(recipe, lod || 0), out = new Float32Array(m.count * 9);
      skin(m, evalPose(m, mode || 'rest', t || 0, manual, env), out, scale || 1);
      return { v: out, count: m.count };
    }

    return {
      DEFAULT, S, MANUAL_KEYS, defaultManualPose, prepare, build, evalPose, boneMatrices, skin, toMesh, bake, gaitInfo,
      clipPeriod: getClipPeriod, paintSurface, applyLayers, hexc, mixc, dmerge, sampleList, stationAt, smoothPath, hsh, clone, CS, PAT
    };
  }

  const Core = createMammalCore();

  const clone = o => JSON.parse(JSON.stringify(o));

  // ===========================================================================
  // 2. БИБЛИОТЕКА ТИПОВ ЧАСТЕЙ
  // ===========================================================================
  const SB = Core.S.body, SH = Core.S.head;
  const BODY_TYPES = {
    canine: { label: 'Псовые (волк, лиса)', v: { len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, square: 2.2, stations: SB.canine } },
    feline: { label: 'Кошачьи (лев, кот)', v: { len: 1.08, w: 1, h: 1, chest: 0.02, rear: 0, sag: 0.1, arch: 0.05, square: 2.2, stations: SB.feline } },
    bear: { label: 'Медведь (горб)', v: { len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0.6, square: 2.3, stations: SB.bear } },
    ungulate: { label: 'Олень / антилопа', v: { len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, square: 2.2, stations: SB.ungulate } },
    horse: { label: 'Лошадь / зебра', v: { len: 1, w: 1, h: 1, chest: 0.04, rear: 0.04, sag: 0, arch: 0, square: 2.3, stations: SB.horse } },
    giraffe: { label: 'Жираф (скат спины)', v: { len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, square: 2.2, stations: SB.giraffe } },
    stocky: { label: 'Коренастое (кабан)', v: { len: 1, w: 1, h: 1, chest: 0.05, rear: 0, sag: 0.1, arch: 0.15, square: 2.4, stations: SB.stocky } },
    round: { label: 'Округлое (заяц, грызун)', v: { len: 0.9, w: 1, h: 1, chest: 0, rear: 0.1, sag: 0, arch: 0.4, square: 2.1, stations: SB.round } }
  };
  const NECK_TYPES = {
    canine: { label: 'Псовые', v: { len: 0.3, segs: 3, a0: 34, a1: 22, s: 0, thick0: 0.115, thick1: 0.078, w: 0.95, attach: 0.9, drop: 0.25 } },
    feline: { label: 'Кошачьи (короткая мощная)', v: { len: 0.24, segs: 3, a0: 30, a1: 22, s: 0, thick0: 0.115, thick1: 0.09, w: 1, attach: 0.9, drop: 0.2 } },
    bear: { label: 'Медведь (толстая)', v: { len: 0.2, segs: 2, a0: 18, a1: 8, s: 0, thick0: 0.17, thick1: 0.135, w: 1.05, attach: 0.9, drop: 0.2 } },
    deer: { label: 'Оленья (длинная, S-изгиб)', v: { len: 0.5, segs: 4, a0: 58, a1: 42, s: -8, thick0: 0.1, thick1: 0.055, w: 0.85, attach: 0.92, drop: 0.3 } },
    horse: { label: 'Лошадиная', v: { len: 0.56, segs: 4, a0: 52, a1: 36, s: -4, thick0: 0.13, thick1: 0.08, w: 0.9, attach: 0.92, drop: 0.3 } },
    giraffe: { label: 'Жираф (очень длинная)', v: { len: 1.4, segs: 6, a0: 72, a1: 62, s: -5, thick0: 0.085, thick1: 0.05, w: 0.85, attach: 0.94, drop: 0.35 } },
    short: { label: 'Короткая (кабан, грызун)', v: { len: 0.13, segs: 2, a0: 12, a1: 6, s: 0, thick0: 0.15, thick1: 0.125, w: 1, attach: 0.9, drop: 0.1 } }
  };
  const HEAD_TYPES = {
    canine: { label: 'Волчья / лисья', v: { len: 0.3, w: 0.075, h: 0.085, brow: 0, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0, crown: 0, pitch: 24, stations: SH.canine } },
    fox: { label: 'Лисья (тонкая морда)', v: { len: 0.27, w: 0.065, h: 0.072, brow: 0, stop: 0.2, muzzleW: 0.8, muzzleH: 0.85, cheeks: 0.25, crown: 0, pitch: 24, stations: SH.canine } },
    feline: { label: 'Кошачьья (круглая)', v: { len: 0.2, w: 0.09, h: 0.08, brow: 0.1, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0.2, crown: 0, pitch: 18, stations: SH.feline } },
    bear: { label: 'Медвежья', v: { len: 0.34, w: 0.115, h: 0.115, brow: 0.1, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0, crown: 0.1, pitch: 22, stations: SH.bear } },
    deer: { label: 'Оленья', v: { len: 0.38, w: 0.058, h: 0.068, brow: 0, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0, crown: 0, pitch: 40, stations: SH.deer } },
    horse: { label: 'Лошадиная', v: { len: 0.5, w: 0.075, h: 0.105, brow: 0, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0.1, crown: 0, pitch: 50, stations: SH.horse } },
    rodent: { label: 'Заячья / грызун', v: { len: 0.21, w: 0.07, h: 0.075, brow: 0, stop: 0.1, muzzleW: 0.9, muzzleH: 0.9, cheeks: 0.4, crown: 0, pitch: 20, stations: SH.rodent } },
    boar: { label: 'Кабанья (клин)', v: { len: 0.36, w: 0.09, h: 0.1, brow: 0, stop: 0, muzzleW: 1, muzzleH: 1, cheeks: 0.1, crown: 0, pitch: 30, stations: SH.boar } }
  };
  const EAR_TYPES = {
    pointed: { label: 'Острые (волк)', v: { on: true, len: 0.13, w: 0.045, thick: 0.012, tip: 0.85, t: 0.2, v: 0.2, out: 22, back: 8, droop: 0, side: 0 } },
    cat: { label: 'Кошачьи (треугольные)', v: { on: true, len: 0.085, w: 0.05, thick: 0.012, tip: 0.8, t: 0.2, v: 0.18, out: 25, back: 4, droop: 0, side: 0 } },
    round: { label: 'Круглые (медведь)', v: { on: true, len: 0.07, w: 0.05, thick: 0.02, tip: 0.0, t: 0.2, v: 0.28, out: 55, back: 10, droop: 0, side: 0 } },
    long: { label: 'Длинные (заяц)', v: { on: true, len: 0.26, w: 0.04, thick: 0.01, tip: 0.2, t: 0.18, v: 0.2, out: 12, back: 12, droop: 0.1, side: 0 } },
    deer: { label: 'Крупные (олень, осёл)', v: { on: true, len: 0.17, w: 0.045, thick: 0.011, tip: 0.45, t: 0.2, v: 0.25, out: 60, back: 4, droop: 0, side: 0 } },
    floppy: { label: 'Висячие (пёс)', v: { on: true, len: 0.15, w: 0.055, thick: 0.014, tip: 0.1, t: 0.2, v: 0.3, out: 78, back: 0, droop: 1.3, side: 1 } },
    small: { label: 'Маленькие (кабан)', v: { on: true, len: 0.09, w: 0.035, thick: 0.012, tip: 0.6, t: 0.2, v: 0.25, out: 40, back: 20, droop: 0.1, side: 0 } },
    none: { label: 'Нет', v: { on: false } }
  };
  const HORN_TYPES = {
    none: { label: 'Нет', v: { type: 'none' } },
    antlers: { label: 'Ветвистые рога (олень)', v: { type: 'antlers', len: 0.4, thick: 0.03, out: 50, back: 22, pitch: 70, inward: 4, tines: 4, tineLen: 0.5, tineStart: 0.25, tineAngle: 58, crown: 2, palm: 0, ridges: 0, base: '#d8cdb2', tip: '#b5a688' } },
    moose: { label: 'Лопатообразные (лось)', v: { type: 'antlers', len: 0.34, thick: 0.02, out: 75, back: 8, pitch: 20, inward: 25, tines: 5, tineLen: 0.34, tineStart: 0.55, tineAngle: 80, crown: 0, palm: 1.4, ridges: 0 } },
    curved: { label: 'Изогнутые (бык, козёл)', v: { type: 'curved', len: 0.3, thick: 0.026, out: 80, back: 5, pitch: 25, inward: 110, tines: 0, crown: 0, palm: 0, ridges: 0, base: '#cfc4a8', tip: '#3a3228' } },
    spiral: { label: 'Завитые (баран)', v: { type: 'spiral', len: 0.5, thick: 0.045, out: 70, back: 35, pitch: 0, inward: -250, tines: 0, crown: 0, palm: 0, ridges: 6, base: '#b09a74', tip: '#8a7650', ring: '#5e4e34' } },
    spikes: { label: 'Прямые рожки', v: { type: 'spikes', len: 0.2, thick: 0.02, out: 20, back: 12, pitch: 0, inward: 0, tines: 0, crown: 0, palm: 0, ridges: 0, base: '#d8cdb2', tip: '#7e7258' } },
    ossicone: { label: 'Рожки с кисточкой (жираф)', v: { type: 'ossicone', len: 0.11, thick: 0.017, out: 8, back: 12, pitch: 0, inward: 0, tines: 0, crown: 0, palm: 0, ridges: 0, tuftSize: 0.022, base: '#b99b6a', tip: '#a88858', tuft: '#2a2018' } }
  };
  const TAIL_TYPES = {
    bushy: { label: 'Пушистый (лиса, волк)', v: { on: true, len: 0.5, segs: 4, a0: -12, a1: -48, s: 6, root: 0.045, mid: 0.085, tip: 0.016, midAt: 0.45, attach: 0.04, tuft: 0 } },
    whip: { label: 'Тонкий длинный (кот)', v: { on: true, len: 0.7, segs: 5, a0: 8, a1: 30, s: 18, root: 0.045, mid: 0.04, tip: 0.03, midAt: 0.5, attach: 0.04, tuft: 0 } },
    lion: { label: 'С кисточкой (лев, корова)', v: { on: true, len: 0.8, segs: 4, a0: -18, a1: -60, s: 5, root: 0.034, mid: 0.026, tip: 0.02, midAt: 0.5, attach: 0.04, tuft: 1 } },
    horse: { label: 'Конский (пышный)', v: { on: true, len: 0.55, segs: 3, a0: 5, a1: -70, s: 0, root: 0.04, mid: 0.075, tip: 0.04, midAt: 0.35, attach: 0.04, tuft: 0 } },
    short: { label: 'Короткий (олень, медведь)', v: { on: true, len: 0.13, segs: 2, a0: 30, a1: 10, s: 0, root: 0.045, mid: 0.04, tip: 0.015, midAt: 0.4, attach: 0.04, tuft: 0 } },
    pom: { label: 'Помпон (заяц)', v: { on: true, len: 0.09, segs: 1, a0: 40, a1: 40, s: 0, root: 0.05, mid: 0.055, tip: 0.04, midAt: 0.5, attach: 0.04, tuft: 0 } },
    rat: { label: 'Голый тонкий (грызун)', v: { on: true, len: 0.7, segs: 5, a0: -5, a1: -25, s: 10, root: 0.022, mid: 0.014, tip: 0.006, midAt: 0.4, attach: 0.04, tuft: 0 } },
    none: { label: 'Нет', v: { on: false } }
  };
  const LEG_TYPES = {
    canine: { label: 'Псовые (пальцеходящие)', v: { stance: 'digitigrade', blend: 0.55, drop: 0.35, flat: 0.82,
      fore: { reach: 0.54, t: 0.8, x: 0.72, r: [0.082, 0.056, 0.041, 0.036], bulge: 1.1, ang: [-20, 18, -8], frac: [0.38, 0.36, 0.26], pawAng: 90, pawLen: 0.085, pawW: 0.04, pawH: 0.034 },
      hind: { reach: 0.56, t: 0.2, x: 0.78, r: [0.112, 0.064, 0.044, 0.037], bulge: 1.2, ang: [38, -48, 14], frac: [0.36, 0.34, 0.3], pawAng: 90, pawLen: 0.09, pawW: 0.04, pawH: 0.034 },
      paw: { type: 'paw', claws: 0.4 } } },
    feline: { label: 'Кошачьи', v: { stance: 'digitigrade', blend: 0.55, drop: 0.35, flat: 0.85,
      fore: { reach: 0.36, t: 0.8, x: 0.72, r: [0.085, 0.06, 0.046, 0.043], bulge: 1.1, ang: [-22, 22, -6], frac: [0.4, 0.38, 0.22], pawAng: 90, pawLen: 0.09, pawW: 0.05, pawH: 0.04 },
      hind: { reach: 0.38, t: 0.2, x: 0.78, r: [0.115, 0.066, 0.048, 0.043], bulge: 1.2, ang: [44, -55, 14], frac: [0.38, 0.36, 0.26], pawAng: 90, pawLen: 0.09, pawW: 0.05, pawH: 0.04 },
      paw: { type: 'paw', claws: 0 } } },
    bear: { label: 'Медведь (стопоходящие)', v: { stance: 'plantigrade', blend: 0.6, drop: 0.3, flat: 0.9,
      fore: { reach: 0.48, t: 0.8, x: 0.78, r: [0.125, 0.095, 0.075, 0.075], bulge: 1.05, ang: [-8, 8, 0], frac: [0.46, 0.44, 0.1], pawAng: 90, pawLen: 0.14, pawW: 0.08, pawH: 0.05 },
      hind: { reach: 0.48, t: 0.2, x: 0.82, r: [0.165, 0.1, 0.075, 0.075], bulge: 1.1, ang: [24, -24, 4], frac: [0.46, 0.4, 0.14], pawAng: 90, pawLen: 0.16, pawW: 0.08, pawH: 0.05 },
      paw: { type: 'paw', claws: 0.7 } } },
    deer: { label: 'Олень (копытные)', v: { stance: 'unguligrade', blend: 0.5, drop: 0.3, flat: 0.85,
      fore: { reach: 0.78, t: 0.8, x: 0.7, r: [0.08, 0.05, 0.034, 0.028], bulge: 1.05, ang: [-8, 10, -2], frac: [0.3, 0.3, 0.4], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      hind: { reach: 0.78, t: 0.2, x: 0.76, r: [0.11, 0.06, 0.036, 0.029], bulge: 1.2, ang: [32, -42, 10], frac: [0.3, 0.3, 0.4], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      paw: { type: 'cloven', hoofH: 0.045, hoofAng: 8, hoofW: 1.2 } } },
    horse: { label: 'Лошадь (копыто)', v: { stance: 'unguligrade', blend: 0.5, drop: 0.3, flat: 0.88,
      fore: { reach: 0.72, t: 0.8, x: 0.7, r: [0.1, 0.066, 0.048, 0.042], bulge: 1.05, ang: [-6, 8, -2], frac: [0.32, 0.32, 0.36], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      hind: { reach: 0.72, t: 0.2, x: 0.76, r: [0.14, 0.076, 0.05, 0.042], bulge: 1.2, ang: [28, -38, 8], frac: [0.32, 0.3, 0.38], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      paw: { type: 'hoof', hoofH: 0.055, hoofAng: 10, hoofW: 1.25 } } },
    giraffe: { label: 'Жираф (очень длинные)', v: { stance: 'unguligrade', blend: 0.5, drop: 0.3, flat: 0.85,
      fore: { reach: 1.45, t: 0.82, x: 0.7, r: [0.088, 0.062, 0.044, 0.038], bulge: 1.05, ang: [-5, 6, -1], frac: [0.32, 0.32, 0.36], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      hind: { reach: 1.2, t: 0.18, x: 0.76, r: [0.11, 0.066, 0.044, 0.036], bulge: 1.15, ang: [20, -28, 6], frac: [0.32, 0.32, 0.36], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      paw: { type: 'cloven', hoofH: 0.06, hoofAng: 8, hoofW: 1.3 } } },
    boar: { label: 'Кабан (короткие, копыта)', v: { stance: 'unguligrade', blend: 0.55, drop: 0.3, flat: 0.88,
      fore: { reach: 0.4, t: 0.8, x: 0.74, r: [0.09, 0.058, 0.042, 0.038], bulge: 1.05, ang: [-14, 14, -4], frac: [0.38, 0.34, 0.28], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      hind: { reach: 0.4, t: 0.2, x: 0.78, r: [0.115, 0.065, 0.044, 0.038], bulge: 1.15, ang: [30, -40, 10], frac: [0.38, 0.32, 0.3], pawAng: 90, pawLen: 0.06, pawW: 0.03, pawH: 0.03 },
      paw: { type: 'cloven', hoofH: 0.04, hoofAng: 10, hoofW: 1.3 } } },
    rabbit: { label: 'Заяц (длинные задние)', v: { stance: 'digitigrade', blend: 0.6, drop: 0.3, flat: 0.88,
      fore: { reach: 0.32, t: 0.8, x: 0.72, r: [0.05, 0.036, 0.028, 0.026], bulge: 1.05, ang: [-26, 26, -4], frac: [0.4, 0.38, 0.22], pawAng: 90, pawLen: 0.07, pawW: 0.03, pawH: 0.026 },
      hind: { reach: 0.38, t: 0.22, x: 0.8, r: [0.13, 0.06, 0.036, 0.032], bulge: 1.25, ang: [62, -78, 36], frac: [0.34, 0.34, 0.32], pawAng: 90, pawLen: 0.15, pawW: 0.035, pawH: 0.03 },
      paw: { type: 'paw', claws: 0 } } },
    short: { label: 'Коротконогие (такса)', v: { stance: 'digitigrade', blend: 0.55, drop: 0.35, flat: 0.85,
      fore: { reach: 0.22, t: 0.8, x: 0.72, r: [0.07, 0.05, 0.04, 0.038], bulge: 1.05, ang: [-25, 25, -8], frac: [0.4, 0.4, 0.2], pawAng: 90, pawLen: 0.09, pawW: 0.05, pawH: 0.036 },
      hind: { reach: 0.23, t: 0.2, x: 0.78, r: [0.09, 0.056, 0.042, 0.04], bulge: 1.15, ang: [40, -50, 12], frac: [0.4, 0.38, 0.22], pawAng: 90, pawLen: 0.09, pawW: 0.05, pawH: 0.036 },
      paw: { type: 'paw', claws: 0.3 } } }
  };
  const TYPE_LIB = { body: BODY_TYPES, neck: NECK_TYPES, head: HEAD_TYPES, ears: EAR_TYPES, horns: HORN_TYPES, tail: TAIL_TYPES, legs: LEG_TYPES };

  function applyType(recipe, part, key) {
    const t = TYPE_LIB[part] && TYPE_LIB[part][key]; if (!t) return;
    const target = recipe[part] = recipe[part] || {};
    const v = clone(t.v);
    for (const k in v) target[k] = (v[k] && typeof v[k] === 'object' && !Array.isArray(v[k]) && target[k] && typeof target[k] === 'object') ? Core.dmerge(target[k], v[k]) : v[k];
    target.type = key;
  }

  // быстрые слои-акценты
  const LY = (name, shape, u0, u1, v0, v1, col, soft, extra) => Object.assign({ name, shape, u0, u1, v0, v1, col, soft: soft != null ? soft : 0.06, speck: 0, on: true, face: 'top' }, extra || {});
  const QUICK_LAYERS = {
    body: [
      ['Светлое брюхо', LY('Брюхо', 'rect', 0.05, 0.95, 0.72, 1.0, '#efe6d2', 0.08)],
      ['Пятно на груди', LY('Грудь', 'ellipse', 0.6, 1.0, 0.45, 1.0, '#f1ead8', 0.12)],
      ['Тёмное седло', LY('Седло', 'ellipse', 0.2, 0.85, 0.0, 0.3, '#2c2622', 0.1)],
      ['Полоса вдоль спины', LY('Хребет', 'rect', 0.0, 1.0, 0.0, 0.1, '#2a2018', 0.04)],
      ['Подпалины на боках', LY('Подпалины', 'ellipse', 0.1, 0.8, 0.3, 0.62, '#b8742c', 0.12)],
      ['Крапинки', LY('Крапинки', 'ellipse', 0.1, 1.0, 0.0, 0.7, '#fff3dc', 0.05, { speck: 0.18 })],
      ['Белый зад (кабарга)', LY('Зеркало', 'ellipse', 0.0, 0.14, 0.2, 0.9, '#f4ecdc', 0.06)]
    ],
    neck: [
      ['Светлое горло', LY('Горло', 'ellipse', 0.1, 1.0, 0.55, 1.0, '#f1ead8', 0.1)],
      ['Тёмный ошейник', LY('Ошейник', 'rect', 0.3, 0.55, 0.0, 1.0, '#2a2018', 0.05)],
      ['Полоса на загривке', LY('Загривок', 'rect', 0.0, 1.0, 0.0, 0.14, '#2a2018', 0.04)]
    ],
    head: [
      ['Светлая морда', LY('Морда', 'ellipse', 0.55, 1.0, 0.35, 1.0, '#efe6d2', 0.1)],
      ['Тёмная переносица', LY('Переносица', 'rect', 0.45, 1.0, 0.0, 0.16, '#2a2420', 0.06)],
      ['Маска вокруг глаз', LY('Маска', 'ellipse', 0.3, 0.7, 0.22, 0.6, '#1c1814', 0.06)],
      ['Полоса через глаз', LY('Полоса через глаз', 'rect', 0.15, 1.0, 0.36, 0.5, '#1c1814', 0.03)],
      ['Светлые щёки', LY('Щёки', 'ellipse', 0.2, 0.55, 0.4, 0.95, '#f4ecdc', 0.07)],
      ['Тёмная верхняя часть', LY('Лоб', 'ellipse', 0.0, 0.7, 0.0, 0.3, '#3a2e24', 0.08)]
    ],
    tail: [
      ['Кончик хвоста', LY('Кончик', 'rect', 0.82, 1.0, 0.0, 1.0, '#f4f0e6', 0.04)],
      ['Тёмный кончик', LY('Тёмный кончик', 'rect', 0.84, 1.0, 0.0, 1.0, '#1c1612', 0.04)],
      ['Кольца', LY('Кольцо', 'rect', 0.5, 0.62, 0.0, 1.0, '#1c1612', 0.03)],
      ['Светлый низ', LY('Низ', 'rect', 0.0, 1.0, 0.7, 1.0, '#efe6d2', 0.06)]
    ],
    legs: [
      ['«Носочки»', LY('Носочки', 'rect', 0.72, 1.0, 0.0, 1.0, '#f1ead8', 0.05)],
      ['Тёмные «гольфы»', LY('Гольфы', 'rect', 0.55, 1.0, 0.0, 1.0, '#1c1612', 0.05)],
      ['Тёмная полоса спереди', LY('Передняя полоса', 'rect', 0.1, 0.7, 0.0, 0.25, '#2a2018', 0.05)],
      ['Светлые «штаны»', LY('Штаны', 'rect', 0.0, 0.3, 0.0, 1.0, '#e8dcc4', 0.1)]
    ]
  };
  const LAYER_AXES = {
    body: ['Хвост → грудь', 'Спина → брюхо'], neck: ['Основание → голова', 'Спина → горло'], head: ['Затылок → нос', 'Темя → горло'],
    tail: ['Основание → кончик', 'Верх → низ'], legs: ['Плечо/бедро → лапа', 'Перед → зад']
  };

  // ===========================================================================
  // 3. ПРЕСЕТЫ
  // ===========================================================================
  function mk(name, types, over) {
    const r = { name };
    for (const part in types) applyType(r, part, types[part]);
    return Core.dmerge(Core.dmerge(Core.DEFAULT, r), over || {});
  }
  const cols3 = (top, mid, bot, extra) => Core.CS(top, mid, bot, extra);
  const FUR = (o) => Object.assign({}, o);

  const PRESETS = {
    wolf: () => mk('Серый волк', { body: 'canine', neck: 'canine', head: 'canine', ears: 'pointed', tail: 'bushy', legs: 'canine' }, {
      size: 1.0,
      body: { colors: cols3('#4f4b46', '#8a8274', '#d8cfbc', { a: 0.34, b: 0.6, soft: 0.16, layers: [LY('Седло', 'ellipse', 0.15, 0.85, 0.0, 0.3, '#2b2825', 0.12)] }) },
      neck: { colors: cols3('#4f4b46', '#8a8274', '#d8cfbc') },
      head: { colors: cols3('#5a554d', '#8f877a', '#e2d9c6', { a: 0.4, b: 0.62, layers: [LY('Маска', 'ellipse', 0.3, 0.8, 0.0, 0.35, '#3a3631', 0.08), LY('Нос', 'ellipse', 0.82, 1.0, 0.0, 0.45, '#2a2622', 0.06)] }) },
      tail: { len: 0.55, colors: cols3('#4f4b46', '#7e776a', '#cfc6b2', { layers: [LY('Кончик', 'rect', 0.82, 1.0, 0.0, 1.0, '#26231f', 0.05)] }) },
      legs: { colors: cols3('#6a645b', '#8a8274', '#b9b09c', { layers: [LY('Передняя полоса', 'rect', 0.05, 0.85, 0.0, 0.3, '#3b3732', 0.06)] }) },
      ears: { outer: '#4f4b46', inner: '#cdb9a2', rim: '#2b2825' },
      fur: [FUR({ name: 'Загривок', where: 'neck', u0: 0.1, u1: 0.95, v0: 0, v1: 0.45, rows: 4, cols: 3, len: 0.075, width: 0.05, out: 0.55, sweep: 0.9, droop: 0.15, col: '#3a3631', col2: '#26231f', mix: 0.35 }),
        FUR({ name: 'Щёки (воротник)', where: 'head', u0: 0.05, u1: 0.3, v0: 0.45, v1: 0.95, rows: 2, cols: 3, len: 0.06, width: 0.04, out: 0.5, sweep: 1, droop: 0.2, col: '#e8dfcc', col2: '#d8cfbc', mix: 0.3 })]
    }),
    fox: () => mk('Лиса', { body: 'canine', neck: 'canine', head: 'fox', ears: 'pointed', tail: 'bushy', legs: 'canine' }, {
      size: 0.7,
      body: { len: 0.95, h: 0.92, w: 0.9, colors: cols3('#c4601c', '#d9772a', '#f3e9d6', { a: 0.4, b: 0.62, soft: 0.14 }) },
      neck: { len: 0.24, colors: cols3('#c4601c', '#d9772a', '#f6eedd', { a: 0.4, b: 0.55 }) },
      head: { colors: cols3('#c4601c', '#d9772a', '#f6eedd', { a: 0.42, b: 0.52, layers: [LY('Светлая морда', 'ellipse', 0.5, 1.0, 0.3, 1.0, '#f6eedd', 0.1), LY('Нос', 'ellipse', 0.85, 1.0, 0.0, 0.5, '#2a2018', 0.05)] }) },
      ears: { len: 0.14, outer: '#c4601c', inner: '#f2e6d2', rim: '#2a1e16' },
      tail: { len: 0.62, mid: 0.1, colors: cols3('#c4601c', '#d97a30', '#f3e9d6', { layers: [LY('Кончик', 'rect', 0.8, 1.0, 0.0, 1.0, '#f6f0e4', 0.05), LY('Низ', 'rect', 0.0, 0.5, 0.65, 1.0, '#e8d6b8', 0.1)] }) },
      legs: { colors: cols3('#c4601c', '#c4601c', '#c4601c', { layers: [LY('Чулки', 'rect', 0.5, 1.0, 0.0, 1.0, '#26201a', 0.05)] }) },
      fur: [FUR({ name: 'Щёки', where: 'head', u0: 0.08, u1: 0.3, v0: 0.5, v1: 0.95, rows: 2, cols: 3, len: 0.05, width: 0.04, out: 0.5, sweep: 1, droop: 0.2, col: '#f6eedd', col2: '#efe2c8', mix: 0.2 })]
    }),
    bear: () => mk('Бурый медведь', { body: 'bear', neck: 'bear', head: 'bear', ears: 'round', tail: 'short', legs: 'bear' }, {
      size: 1.9, style: { jitter: 0.07 },
      body: { colors: cols3('#4a3222', '#5f432e', '#6d513a', { a: 0.4, b: 0.7 }) },
      neck: { colors: cols3('#4a3222', '#5f432e', '#6d513a') },
      head: { colors: cols3('#4a3222', '#5f432e', '#6a4d38', { layers: [LY('Морда', 'ellipse', 0.6, 1.0, 0.3, 1.0, '#7a5a40', 0.1)] }) },
      ears: { outer: '#4a3222', inner: '#7a5a40', rim: '#33221a' },
      tail: { colors: cols3('#4a3222', '#4a3222', '#5f432e') },
      legs: { colors: cols3('#42291c', '#42291c', '#42291c') },
      fur: [FUR({ name: 'Холка', where: 'body', u0: 0.6, u1: 0.95, v0: 0, v1: 0.3, rows: 3, cols: 3, len: 0.07, width: 0.07, out: 0.6, sweep: 0.8, droop: 0.2, col: '#3a2418', col2: '#2e1c12', mix: 0.3 })]
    }),
    lion: () => mk('Лев', { body: 'feline', neck: 'feline', head: 'feline', ears: 'round', tail: 'lion', legs: 'feline' }, {
      size: 1.4,
      body: { colors: cols3('#c99a52', '#d6a95e', '#ecd5a2', { a: 0.45, b: 0.66 }) },
      neck: { thick0: 0.15, thick1: 0.125, len: 0.26, colors: cols3('#b9863f', '#c99a52', '#d6a95e') },
      head: { len: 0.2, colors: cols3('#c99a52', '#d6a95e', '#efdcae', { a: 0.4, layers: [LY('Морда', 'ellipse', 0.55, 1.0, 0.3, 1.0, '#ecd5a2', 0.1)] }) },
      ears: { len: 0.07, outer: '#b9863f', inner: '#e8c58f', rim: '#5a3a1a' },
      tail: { colors: cols3('#c99a52', '#c99a52', '#e8c58f', { layers: [LY('Кисть', 'rect', 0.86, 1.0, 0.0, 1.0, '#2e1d10', 0.05)] }) },
      legs: { colors: cols3('#c99a52', '#c99a52', '#d6a95e') },
      fur: [FUR({ name: 'Грива', where: 'neck', u0: 0.15, u1: 1.0, v0: 0, v1: 0.9, rows: 5, cols: 5, len: 0.2, width: 0.12, out: 0.85, sweep: 0.8, droop: 0.4, lenEnd: 0.8, col: '#6a3f1a', col2: '#3a2010', mix: 0.1 }),
        FUR({ name: 'Грива у головы', where: 'head', u0: 0.0, u1: 0.25, v0: 0.1, v1: 0.9, rows: 3, cols: 5, len: 0.15, width: 0.1, out: 0.9, sweep: 0.8, droop: 0.3, col: '#6a3f1a', col2: '#3a2010', mix: 0.1 }),
        FUR({ name: 'Грудь', where: 'body', u0: 0.75, u1: 1.0, v0: 0.6, v1: 1.0, rows: 2, cols: 3, len: 0.1, width: 0.07, out: 0.5, sweep: 0.7, droop: 0.5, col: '#6a3f1a', col2: '#3a2010', mix: 0.1 })]
    }),
    stag: () => mk('Олень', { body: 'ungulate', neck: 'deer', head: 'deer', ears: 'deer', horns: 'antlers', tail: 'short', legs: 'deer' }, {
      size: 1.7,
      body: { colors: cols3('#8a5a34', '#a06c3e', '#e4d2b0', { a: 0.5, b: 0.72, soft: 0.14 }) },
      neck: { colors: cols3('#6e4628', '#8a5a34', '#c9a77a', { layers: [] }) },
      head: { colors: cols3('#7a4e2c', '#9a6a3c', '#d8c298', { a: 0.4, layers: [LY('Нос', 'ellipse', 0.9, 1.0, 0.0, 0.5, '#2a1e16', 0.05), LY('Светлая морда', 'ellipse', 0.6, 1.0, 0.5, 1.0, '#efe0c0', 0.1)] }) },
      ears: { outer: '#8a5a34', inner: '#e4d2b0', rim: '#3a2418' },
      tail: { colors: cols3('#8a5a34', '#8a5a34', '#f1e6cc') },
      legs: { colors: cols3('#7a4e2c', '#8a5a34', '#5a3a22', { layers: [LY('Светлая внутренняя', 'rect', 0.0, 0.4, 0.5, 1.0, '#e4d2b0', 0.1)] }) },
      fur: [FUR({ name: 'Шея (грива)', where: 'neck', u0: 0.2, u1: 0.95, v0: 0.45, v1: 1.0, rows: 4, cols: 2, len: 0.07, width: 0.05, out: 0.4, sweep: 0.8, droop: 0.6, col: '#5a3a22', col2: '#3e2616', mix: 0.3 })]
    }),
    zebra: () => mk('Зебра', { body: 'horse', neck: 'horse', head: 'horse', ears: 'deer', tail: 'horse', legs: 'horse' }, {
      size: 2.1,
      body: { colors: cols3('#f1ece0', '#f1ece0', '#f1ece0', { pattern: { type: 'bars', col: '#1e1b19', scale: 11, amount: 0.5, v0: 0, v1: 0.85 } }) },
      neck: { colors: cols3('#f1ece0', '#f1ece0', '#f1ece0', { pattern: { type: 'bars', col: '#1e1b19', scale: 9, amount: 0.5, v0: 0, v1: 0.9 } }) },
      head: { colors: cols3('#f1ece0', '#f1ece0', '#f1ece0', { pattern: { type: 'bars', col: '#1e1b19', scale: 6, amount: 0.5, v0: 0, v1: 0.8 }, layers: [LY('Морда', 'ellipse', 0.75, 1.0, 0.2, 1.0, '#3a2e26', 0.1)] }) },
      ears: { len: 0.14, outer: '#f1ece0', inner: '#e0d4c0', rim: '#1e1b19' },
      tail: { colors: cols3('#1e1b19', '#1e1b19', '#1e1b19') },
      legs: { colors: cols3('#f1ece0', '#f1ece0', '#f1ece0', { pattern: { type: 'bars', col: '#1e1b19', scale: 9, amount: 0.5, v0: 0, v1: 1 } }), paw: { hoofCol: '#1e1b19' } },
      fur: [FUR({ name: 'Грива', where: 'neck', u0: 0.1, u1: 1.0, v0: 0, v1: 0.18, rows: 8, cols: 1, len: 0.075, width: 0.045, out: 0.5, sweep: 0.2, droop: 0.2, lenEnd: 1, col: '#1e1b19', col2: '#1e1b19', mix: 0 })]
    }),
    giraffe: () => mk('Жираф', { body: 'giraffe', neck: 'giraffe', head: 'deer', ears: 'deer', horns: 'ossicone', tail: 'lion', legs: 'giraffe' }, {
      size: 2.4,
      body: { colors: cols3('#e2b25a', '#e2b25a', '#f0dca8', { pattern: { type: 'giraffe', col: '#8a4c1c', scale: 7, amount: 0.5, v0: 0, v1: 0.9 } }) },
      neck: { colors: cols3('#e2b25a', '#e2b25a', '#f0dca8', { pattern: { type: 'giraffe', col: '#8a4c1c', scale: 10, amount: 0.5, v0: 0, v1: 0.95 } }) },
      head: { len: 0.3, w: 0.05, h: 0.058, colors: cols3('#d9a550', '#e2b25a', '#f0dca8', { layers: [LY('Морда', 'ellipse', 0.7, 1.0, 0.3, 1.0, '#7a5230', 0.1)] }) },
      ears: { len: 0.13, outer: '#d9a550', inner: '#f0dca8', rim: '#6a4220' },
      tail: { len: 0.75, colors: cols3('#e2b25a', '#e2b25a', '#e2b25a', { layers: [LY('Кисть', 'rect', 0.85, 1.0, 0.0, 1.0, '#2a1c10', 0.05)] }) },
      legs: { colors: cols3('#e2b25a', '#e2b25a', '#f0dca8', { pattern: { type: 'giraffe', col: '#8a4c1c', scale: 8, amount: 0.4, v0: 0, v1: 1 }, layers: [LY('Светлые ноги', 'rect', 0.5, 1.0, 0.0, 1.0, '#f0dca8', 0.1)] }), paw: { hoofCol: '#2a2018' } },
      fur: [FUR({ name: 'Грива', where: 'neck', u0: 0.05, u1: 1.0, v0: 0, v1: 0.15, rows: 9, cols: 1, len: 0.05, width: 0.03, out: 0.5, sweep: 0.2, droop: 0.1, lenEnd: 1, col: '#6a3f1a', col2: '#3a2010', mix: 0 })]
    }),
    boar: () => mk('Кабан', { body: 'stocky', neck: 'short', head: 'boar', ears: 'small', tail: 'short', legs: 'boar' }, {
      size: 1.3,
      body: { arch: 0.3, colors: cols3('#3e342c', '#5a4a3c', '#7a6652', { a: 0.4, b: 0.75 }) },
      neck: { colors: cols3('#3e342c', '#4e4034', '#6a5844') },
      head: { colors: cols3('#4a3e34', '#5a4a3c', '#7a6652', { layers: [LY('Пятачок', 'ellipse', 0.88, 1.0, 0.0, 1.0, '#a67a6c', 0.06)] }), nose: { size: 0.034, col: '#6a4a40' } },
      ears: { outer: '#3e342c', inner: '#7a6652', rim: '#2a221c' },
      tail: { colors: cols3('#3e342c', '#3e342c', '#3e342c') },
      legs: { colors: cols3('#3a3028', '#3a3028', '#3a3028') },
      fur: [FUR({ name: 'Щетина по хребту', where: 'body', u0: 0.15, u1: 1.0, v0: 0, v1: 0.12, rows: 8, cols: 1, len: 0.07, width: 0.04, out: 0.7, sweep: 0.4, droop: 0.0, lenEnd: 1.2, col: '#2a221c', col2: '#1a1410', mix: 0.1 }),
        FUR({ name: 'Хохол на шее', where: 'neck', u0: 0.1, u1: 1.0, v0: 0, v1: 0.2, rows: 3, cols: 1, len: 0.08, width: 0.05, out: 0.7, sweep: 0.5, droop: 0.0, col: '#2a221c', col2: '#1a1410', mix: 0.1 })]
    }),
    rabbit: () => mk('Заяц', { body: 'round', neck: 'short', head: 'rodent', ears: 'long', tail: 'pom', legs: 'rabbit' }, {
      size: 0.45,
      body: { colors: cols3('#9a8468', '#b39c7c', '#efe6d2', { a: 0.45, b: 0.66 }) },
      neck: { colors: cols3('#9a8468', '#b39c7c', '#efe6d2') },
      head: { colors: cols3('#9a8468', '#b39c7c', '#efe6d2', { layers: [LY('Светлая мордочка', 'ellipse', 0.6, 1.0, 0.5, 1.0, '#f2eadb', 0.1)] }), nose: { size: 0.018, col: '#a8745e' }, eye: { size: 0.014 } },
      ears: { outer: '#9a8468', inner: '#e8c8bc', rim: '#4a3c2c', len: 0.24 },
      tail: { colors: cols3('#f6f1e6', '#f6f1e6', '#f6f1e6') },
      legs: { colors: cols3('#9a8468', '#b39c7c', '#efe6d2') }
    }),
    cat: () => mk('Кот', { body: 'feline', neck: 'feline', head: 'feline', ears: 'cat', tail: 'whip', legs: 'feline' }, {
      size: 0.42,
      body: { colors: cols3('#a8672c', '#c98a4a', '#f0e0c4', { a: 0.4, b: 0.66, pattern: { type: 'bars', col: '#5a3418', scale: 9, amount: 0.38, v0: 0, v1: 0.6 } }) },
      neck: { colors: cols3('#a8672c', '#c98a4a', '#f4e8d2') },
      head: { colors: cols3('#a8672c', '#c98a4a', '#f4e8d2', { layers: [LY('Мордочка', 'ellipse', 0.6, 1.0, 0.4, 1.0, '#f4e8d2', 0.1)] }), nose: { size: 0.016, col: '#d98a8a' }, eye: { size: 0.019, iris: '#8fc03a', pupil: 'slit' } },
      ears: { outer: '#a8672c', inner: '#e8b8a8', rim: '#5a3418' },
      tail: { colors: cols3('#a8672c', '#c98a4a', '#c98a4a', { layers: [LY('Кольцо', 'rect', 0.3, 0.38, 0.0, 1.0, '#5a3418', 0.03), LY('Кольцо', 'rect', 0.55, 0.63, 0.0, 1.0, '#5a3418', 0.03), LY('Кончик', 'rect', 0.85, 1.0, 0.0, 1.0, '#5a3418', 0.04)] }) },
      legs: { colors: cols3('#a8672c', '#c98a4a', '#f0e0c4', { layers: [LY('Носочки', 'rect', 0.75, 1.0, 0.0, 1.0, '#f4e8d2', 0.05)] }) }
    }),
    dachshund: () => mk('Такса', { body: 'canine', neck: 'canine', head: 'canine', ears: 'floppy', tail: 'whip', legs: 'short' }, {
      size: 0.75, body: { len: 1.15, colors: cols3('#7a3e1c', '#8e4c24', '#a8643a', { a: 0.45, b: 0.7 }) },
      neck: { len: 0.2, a0: 30, a1: 20, colors: cols3('#7a3e1c', '#8e4c24', '#a8643a') },
      head: { len: 0.26, w: 0.065, h: 0.07, colors: cols3('#7a3e1c', '#8e4c24', '#a8643a', { layers: [LY('Нос', 'ellipse', 0.85, 1.0, 0.0, 0.5, '#2a1a12', 0.05)] }) },
      ears: { outer: '#6a3418', inner: '#8e4c24', rim: '#4a2410' },
      tail: { len: 0.5, a0: 10, a1: 35, colors: cols3('#7a3e1c', '#8e4c24', '#8e4c24') },
      legs: { colors: cols3('#7a3e1c', '#7a3e1c', '#7a3e1c') }
    })
  };
  const PRESET_ORDER = ['wolf', 'fox', 'bear', 'lion', 'cat', 'stag', 'zebra', 'giraffe', 'boar', 'rabbit', 'dachshund'];

  // ===========================================================================
  // 4. ЭКСПОРТ
  // ===========================================================================
  function cleanRecipe(r) { return JSON.parse(JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v))); }
  const safeName = r => (r.name || 'mammal').replace(/[^\w\-а-яА-Я]+/g, '_');

  // Меш для движка: Float32Array, 9 float на вершину (pos3 nrm3 rgb3), треугольники без индексов.
  // Масштаб по умолчанию как у птиц: size / body.len / 12 (при необходимости передайте worldScale сами).
  // Форматы: (recipe, lod, mode, t, worldScale, env) и (recipe, clip, t, lod).
  function recipeToMeshData(recipe, lod, mode, t, worldScale, env) {
    if (typeof lod === 'string') { const clip = lod; lod = typeof t === 'number' ? t : 0; t = typeof mode === 'number' ? mode : 0; mode = clip; }
    const R = Core.prepare(recipe);
    const sc = worldScale != null ? worldScale : R.size / R.body.len / 12;
    const m = Core.toMesh(recipe, lod || 0, mode || 'rest', t || 0, sc, null, env);
    return { data: m.v, count: m.count, stride: 9, scale: sc, size: R.size };
  }
  function generateJsCode(recipe) {
    const name = recipe.name || 'Зверь';
    return `// --- ${name} ---
// Самодостаточный код: ядро генерации, скиннинга (до 4 костей), походок и IK + рецепт.
const MammalCore = (${createMammalCore.toString()})();

const MAMMAL_RECIPE = ${JSON.stringify(cleanRecipe(recipe), null, 1)};

// Использование:
//   const m   = MammalCore.build(MAMMAL_RECIPE, 0);                 // lod 0..2, геометрия строится один раз
//   const out = new Float32Array(m.count * 9);                      // pos3 nrm3 rgb3 на вершину (треугольники)
//   // режимы: 'rest' | 'idle' | 'graze' | 'walk' | 'trot' | 'gallop' | 'pose'
//   // env (необязательно): { groundH: (x, z) => высота, phase: циклы (если шаг ведёт движок), speedMps: реальная скорость }
//   // Без скольжения лап: phase += dt * MammalCore.gaitInfo(m, 'trot', speedMps).freq
//   MammalCore.skin(m, MammalCore.evalPose(m, 'trot', t, null, env), out, 1);
//   // метров на юнит: MAMMAL_RECIPE.size / MAMMAL_RECIPE.body.len
//   // m.BI / m.BW (Uint16/Float32 ×4) и m.bones — данные для GPU-скиннинга (4 кости на вершину)
`;
  }
  function generateObj(recipe, scale, mode, t, manual) {
    const m = Core.toMesh(recipe, 0, mode || 'rest', t || 0, scale || 1, manual), d = m.v;
    let out = '# Mammal exported from MammalEditor (vertex colors: v x y z r g b)\no mammal\n', vs = '', ns = '', fs = '';
    for (let i = 0; i < m.count; i++) {
      const o = i * 9;
      vs += `v ${d[o].toFixed(5)} ${d[o + 1].toFixed(5)} ${d[o + 2].toFixed(5)} ${d[o + 6].toFixed(3)} ${d[o + 7].toFixed(3)} ${d[o + 8].toFixed(3)}\n`;
      ns += `vn ${d[o + 3].toFixed(4)} ${d[o + 4].toFixed(4)} ${d[o + 5].toFixed(4)}\n`;
      if (i % 3 === 2) fs += `f ${i - 1}//${i - 1} ${i}//${i} ${i + 1}//${i + 1}\n`;
    }
    return out + vs + ns + fs;
  }
  function b64(f32) {
    const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function bakeToJson(recipe, mode, frames, lod, dur) {
    const R = Core.prepare(recipe), b = Core.bake(R, mode, frames, lod, dur || 0);
    return JSON.stringify({
      format: 'mammal-bake-v1', name: R.name, size: R.size, clip: b.clip, frames: b.frames, duration: b.duration, vertexCount: b.vertexCount,
      note: 'Топология одинакова во всех кадрах (цикл по времени): интерполируйте pos/nor между соседними кадрами (float32 xyz на вершину, base64).',
      col: b64(b.col), part: b64(b.part), pos: b.pos.map(b64), nor: b.nor.map(b64)
    });
  }
  function download(name, text, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime || 'text/plain' }));
    a.download = name; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ===========================================================================
  // 5. CSS
  // ===========================================================================
  const CSS = `
.me-modal{position:fixed;inset:20px;background:#0d1117;border:1px solid #30363d;border-radius:12px;box-shadow:0 30px 90px rgba(0,0,0,.9);z-index:99999;display:flex;flex-direction:column;font:13px/1.4 system-ui,-apple-system,sans-serif;color:#c9d1d9;overflow:hidden}
.me-head{display:flex;align-items:center;justify-content:space-between;padding:6px 12px;background:#161b22;border-bottom:1px solid #30363d;gap:8px}
.me-head-left{display:flex;align-items:center;gap:6px;flex-shrink:0}.me-head-left b{font-size:13px;color:#f0f6fc;white-space:nowrap}
.me-head-center{display:flex;align-items:center;gap:6px;flex:1;justify-content:center;min-width:0}
.me-head-right{display:flex;align-items:center;gap:5px;flex-shrink:0}
.me-body{flex:1;min-height:0;display:flex}
.me-viewport{flex:1;position:relative;background:#090d13;min-width:0}
.me-viewport canvas{width:100%;height:100%;display:block;touch-action:none}
.me-side{width:455px;background:#161b22;border-left:1px solid #30363d;display:flex;flex-direction:column}
.me-tabs{display:flex;flex-wrap:wrap;background:#0d1117;border-bottom:1px solid #30363d}
.me-tab{flex:1 1 auto;padding:9px 5px;text-align:center;cursor:pointer;color:#8b949e;font-weight:600;font-size:11.5px;border-bottom:2px solid transparent;white-space:nowrap}
.me-tab.act{color:#58a6ff;border-bottom-color:#58a6ff;background:#161b22}
.me-content{flex:1;overflow-y:auto;padding:10px}
.me-sec{background:#21262d;border:1px solid #30363d;border-radius:8px;padding:0;margin-bottom:9px}
.me-sec>summary{cursor:pointer;list-style:none;padding:8px 10px;font-size:11.5px;text-transform:uppercase;color:#58a6ff;letter-spacing:.04em;font-weight:700;display:flex;justify-content:space-between;align-items:center}
.me-sec>summary::-webkit-details-marker{display:none}.me-sec>summary:before{content:'▸';margin-right:6px;color:#8b949e}.me-sec[open]>summary:before{content:'▾'}
.me-sec-in{padding:2px 10px 10px}
.me-row{display:flex;align-items:center;gap:8px;margin-bottom:5px}
.me-row label{flex:0 0 126px;font-size:12px;color:#8b949e}
.me-row input[type=range]{flex:1;accent-color:#58a6ff;height:5px;min-width:0}
.me-val{flex:0 0 54px;text-align:right;font-family:monospace;font-size:12px;color:#f0f6fc}
.me-num{flex:0 0 58px;width:58px;background:#0d1117;color:#f0f6fc;border:1px solid #30363d;border-radius:4px;padding:2px 4px;font:12px monospace;text-align:right;box-sizing:border-box}
.me-row input[type=color]{flex:0 0 40px;height:22px;padding:0;border:1px solid #30363d;background:none;border-radius:4px}
.me-row input[type=text]{flex:1;background:#0d1117;color:#f0f6fc;border:1px solid #30363d;border-radius:4px;padding:3px 6px;font-size:12px;min-width:0}
.me-row input[type=checkbox]{accent-color:#58a6ff}
.me-row select,.me-sec select{flex:1;background:#0d1117;color:#c9d1d9;border:1px solid #30363d;border-radius:5px;padding:3px 6px;font-size:12px;min-width:0}
.me-badge{position:absolute;left:12px;bottom:12px;background:rgba(13,17,23,.85);backdrop-filter:blur(8px);border:1px solid #30363d;padding:6px 14px;border-radius:8px;font-family:monospace;font-size:11.5px;pointer-events:none;color:#8b949e}
.me-badge b{color:#58a6ff}
.me-bar{position:absolute;left:12px;top:12px;background:rgba(22,27,34,.92);backdrop-filter:blur(8px);border:1px solid #30363d;padding:8px 10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;width:292px}
.me-bar h5{margin:0;font-size:11px;text-transform:uppercase;color:#8b949e;letter-spacing:.05em}
.me-bar .me-row{margin:0}.me-bar .me-row label{flex:0 0 62px}
.me-btn{background:#238636;color:#fff;border:1px solid rgba(240,246,252,.1);padding:5px 10px;border-radius:6px;cursor:pointer;font-weight:600;font-size:12px;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap}
.me-btn:hover{background:#2ea043}.me-btn:disabled{opacity:.4;cursor:not-allowed}
.me-btn.sm{padding:2px 7px;font-size:11px;height:24px}
.me-btn.danger{background:#da3633}.me-btn.danger:hover{background:#f85149}
.me-btn.sec{background:#30363d;color:#c9d1d9}.me-btn.sec:hover{background:#3c444d}
.me-btn.act{background:#1f6feb;color:#fff;border-color:#58a6ff}
.me-code{width:100%;height:240px;background:#090d13;color:#79c0ff;border:1px solid #30363d;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;padding:8px;resize:none;box-sizing:border-box}
.me-code.json{height:160px;color:#a5d6ff}
.me-sub{border-left:2px solid #388bfd;padding:4px 0 3px 8px;margin:6px 0 8px 2px;background:rgba(56,139,253,0.04);border-radius:0 6px 6px 0}
.me-item-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-size:11px;color:#79c0ff}
.me-item-head .btns{display:flex;gap:3px}
.me-swatch{width:13px;height:13px;border-radius:3px;border:1px solid #484f58;display:inline-block;vertical-align:middle;margin-right:5px}
.me-hint{font-size:11px;color:#8b949e;margin:0 0 8px;line-height:1.45}
.me-grp{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#8b949e;margin:10px 0 6px}
.me-cam{position:absolute;right:12px;top:12px;display:flex;gap:4px;background:rgba(22,27,34,.9);border:1px solid #30363d;padding:5px;border-radius:8px}
.me-toast{position:absolute;top:14px;left:50%;transform:translateX(-50%);background:rgba(13,17,23,0.95);border:1px solid #3fb950;color:#3fb950;padding:8px 16px;border-radius:8px;font-weight:600;font-size:12.5px;z-index:100;opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;box-shadow:0 8px 24px rgba(0,0,0,.6)}
.me-toast.on{opacity:1;transform:translateX(-50%) translateY(4px)}
.me-source-badge{font-size:11px;padding:2px 7px;border-radius:5px;font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;cursor:help}
.me-source-badge.on-map{background:rgba(63,185,80,.15);border:1px solid rgba(63,185,80,.4);color:#3fb950}
.me-source-badge.not-on-map{background:rgba(210,153,34,.15);border:1px solid rgba(210,153,34,.4);color:#e3b341}
.me-dropdown{position:relative;display:inline-block}
.me-dropdown-menu{display:none;position:absolute;top:100%;left:0;margin-top:4px;background:#161b22;border:1px solid #30363d;border-radius:6px;box-shadow:0 10px 30px rgba(0,0,0,.7);z-index:1000;min-width:230px;padding:4px;flex-direction:column;gap:2px}
.me-dropdown.open .me-dropdown-menu{display:flex}
.me-dropdown-item{background:none;border:none;color:#c9d1d9;text-align:left;padding:6px 10px;font-size:12px;border-radius:4px;cursor:pointer;display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box}
.me-dropdown-item:hover:not(:disabled){background:#21262d;color:#58a6ff}.me-dropdown-item:disabled{opacity:.4;cursor:not-allowed}
.me-head select.me-btn{background:#30363d;color:#c9d1d9;padding:3px 6px;font-size:12px;max-width:210px;text-overflow:ellipsis}
`;

  // ===========================================================================
  // 6. СОСТОЯНИЕ РЕДАКТОРА
  // ===========================================================================
  const ensureRecipe = r => { const x = Core.prepare(r); x.name = (r && r.name) || x.name; return x; };
  let currentRecipe = null, hasSessionRecipe = false, history = [], historyIdx = 0;
  let activeTab = 'body', currentTarget = { mode: 'template', key: 'wolf' };
  let editorWin = null, onKey = null, resizeObs = null, autoRotate = false, animId = 0;
  let opts = {}, model = null, outBuf = null, lastT = 0, notifyTimer = 0;
  let animMode = 'idle', playing = true, animT = 0, animSpeed = 1, autoPose = true, highlightPart = true, treadmill = true, toon = false;
  let slopeP = 0, slopeR = 0;
  let curLOD = 0, isWire = false, showGrid = true, updQueued = false, edited = false;
  let manualPose = Core.defaultManualPose();
  let gl, prog, uVP, uWire, uLight, uHl, uEye, uToon, vao, vbo, hProg, hVao, hVbo, hUVP, hCount = 0, drawCount = 0;
  let gProg, gVao, gVbo, gU = {}, vboData = null, vboCap = 0, framePending = false;
  let camYaw = 0.85, camPitch = 0.22, camDist = 3.2, camTarget = [0, 0.5, 0];
  let lastBBox = { mn: [-0.5, 0, -0.5], mx: [0.5, 1, 0.5] }, restSize = { w: 1, l: 1, h: 1 };
  let objScale = 1;
  const openState = {};
  const customKey = 'wm_custom_mammal_presets';
  const HL_MASK = { body: 1 << 0, head: (1 << 1) | (1 << 2) | (1 << 3) | (1 << 7) | (1 << 11), extras: (1 << 4) | (1 << 8), tail: 1 << 5, legs: (1 << 6) | (1 << 10), fur: 1 << 9 };
  const groundFn = () => { const tp = Math.tan(slopeP * Math.PI / 180), tr = Math.tan(slopeR * Math.PI / 180); return (x, z) => tp * z + tr * x; };
  const curEnv = () => ({ groundH: (slopeP || slopeR) ? groundFn() : null });

  function pushHistory() {
    const s = JSON.stringify(currentRecipe);
    if (history[historyIdx] === s) return;
    hasSessionRecipe = true;
    history = history.slice(0, historyIdx + 1); history.push(s);
    if (history.length > 80) history.shift();
    historyIdx = history.length - 1; updateUndoRedoBtns();
  }
  function restoreHistory() { currentRecipe = ensureRecipe(JSON.parse(history[historyIdx])); edited = true; renderInspector(activeTab); updateMesh(); updateUndoRedoBtns(); updateActionBar(); }
  const undo = () => { if (historyIdx > 0) { historyIdx--; restoreHistory(); } };
  const redo = () => { if (historyIdx < history.length - 1) { historyIdx++; restoreHistory(); } };
  function updateUndoRedoBtns() {
    if (!editorWin) return;
    const bu = editorWin.querySelector('#me-undo'), br = editorWin.querySelector('#me-redo');
    if (bu) bu.disabled = historyIdx <= 0;
    if (br) br.disabled = historyIdx >= history.length - 1;
  }
  function loadRecipe(r, target) {
    currentRecipe = ensureRecipe(clone(r));
    if (target) currentTarget = target;
    manualPose = Core.defaultManualPose();
    edited = true; pushHistory(); renderInspector(activeTab); updateMesh(); frameSoon(); updateActionBar();
  }
  const loadCustom = () => { try { return JSON.parse(localStorage.getItem(customKey) || '{}'); } catch (e) { return {}; } };
  const saveCustom = c => { try { localStorage.setItem(customKey, JSON.stringify(c)); } catch (e) { } };
  function notifyHost() {
    if (!editorWin) return;
    const rec = cleanRecipe(currentRecipe), S3 = window.WM && window.WM.slice3d;
    try { if (opts.onChange) opts.onChange(rec, currentTarget); } catch (e) { console.error('[MammalEditor] onChange', e); }
    if (S3 && S3.livePreviewMammal && currentTarget.mode === 'slot' && currentTarget.slot != null) { try { S3.livePreviewMammal(currentTarget.slot, rec); } catch (e) { console.error(e); } }
  }

  // ===========================================================================
  // 7. WEBGL
  // ===========================================================================
  function initGL(canvas) {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) return false;
    const compile = (src, type) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('[MammalEditor] shader:', gl.getShaderInfoLog(s)); return s; };
    const link = (a, b) => { const p = gl.createProgram(); gl.attachShader(p, compile(a, gl.VERTEX_SHADER)); gl.attachShader(p, compile(b, gl.FRAGMENT_SHADER)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('[MammalEditor] link:', gl.getProgramInfoLog(p)); return p; };

    prog = link(`#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in float aPart;
    uniform mat4 uVP; out vec3 vN; out vec3 vC; out float vPart; out vec3 vPos;
    void main(){ vN = aNrm; vC = aCol; vPart = aPart; vPos = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`,
    `#version 300 es
    precision highp float;
    in vec3 vN; in vec3 vC; in float vPart; in vec3 vPos;
    uniform bool uWire; uniform vec3 uLight; uniform vec3 uEye; uniform int uHl; uniform bool uToon;
    out vec4 fragColor;
    void main(){
      bool hl = (uHl & (1 << int(vPart + 0.5))) != 0;
      if (uWire) { fragColor = hl ? vec4(1.0, 0.85, 0.2, 1.0) : vec4(0.35, 0.75, 1.0, 1.0); return; }
      vec3 N = normalize(vN), L = normalize(uLight), V = normalize(uEye - vPos);
      float d = dot(N, L), diff = max(d, 0.0), wrap = clamp(d * 0.5 + 0.5, 0.0, 1.0);

      if (uToon) { diff = floor(diff * 3.0 + 0.5) / 3.0; wrap = floor(wrap * 4.0 + 0.5) / 4.0; }
      vec3 col = vC;
      if (hl) col = mix(col, vec3(1.0, 0.85, 0.2), 0.14);
      vec3 sky = mix(vec3(0.62, 0.55, 0.5), vec3(0.78, 0.86, 1.0), N.y * 0.5 + 0.5);
      vec3 amb = col * sky * 0.5;
      float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.12;
      fragColor = vec4(col * (diff * 0.78 + wrap * 0.26) * vec3(1.04, 1.0, 0.94) + amb + rim * vec3(0.7, 0.8, 1.0), 1.0);
    }`);
    uVP = gl.getUniformLocation(prog, 'uVP'); uWire = gl.getUniformLocation(prog, 'uWire'); uLight = gl.getUniformLocation(prog, 'uLight');
    uEye = gl.getUniformLocation(prog, 'uEye'); uHl = gl.getUniformLocation(prog, 'uHl'); uToon = gl.getUniformLocation(prog, 'uToon');
    vao = gl.createVertexArray(); vbo = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
    gl.bindVertexArray(null);

    // линии «вперёд» и оси
    hProg = link(`#version 300 es
    precision highp float; layout(location=0) in vec3 aPos; layout(location=1) in vec3 aCol; uniform mat4 uVP; out vec3 vCol;
    void main(){ vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`,
    `#version 300 es
    precision highp float; in vec3 vCol; out vec4 fragColor; void main(){ fragColor = vec4(vCol, 0.85); }`);
    hUVP = gl.getUniformLocation(hProg, 'uVP');
    hVao = gl.createVertexArray(); hVbo = gl.createBuffer();
    gl.bindVertexArray(hVao); gl.bindBuffer(gl.ARRAY_BUFFER, hVbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    const v = [], Ln = (x, y, z, r, g, b) => v.push(x, y, z, r, g, b), ar = [0.9, 0.6, 0.2];
    Ln(0, 0.002, 0.2, ...ar); Ln(0, 0.002, 1.3, ...ar); Ln(0, 0.002, 1.3, ...ar); Ln(0.07, 0.002, 1.15, ...ar); Ln(0, 0.002, 1.3, ...ar); Ln(-0.07, 0.002, 1.15, ...ar);
    hCount = v.length / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, hVbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);

    // земля: полосы бегут назад со скоростью походки («беговая дорожка»), мягкая тень, наклон по склону
    gProg = link(`#version 300 es
    precision highp float; layout(location=0) in vec2 aXZ; uniform mat4 uVP; uniform float uTP; uniform float uTR; out vec2 vXZ;
    void main(){ vXZ = aXZ; gl_Position = uVP * vec4(aXZ.x, uTP * aXZ.y + uTR * aXZ.x - 0.0015, aXZ.y, 1.0); }`,
    `#version 300 es
    precision highp float; in vec2 vXZ; uniform float uScroll; uniform vec4 uSh; uniform float uGrid; out vec4 fragColor;
    void main(){
      float r = length(vXZ);
      vec3 base = mix(vec3(0.115, 0.14, 0.17), vec3(0.06, 0.08, 0.11), smoothstep(1.0, 5.0, r));
      float z = vXZ.y + uScroll, line = 0.0;
      float fz = abs(fract(z / 0.25 + 0.5) - 0.5) * 0.25, fx = abs(fract(vXZ.x / 0.25 + 0.5) - 0.5) * 0.25;
      line = max(1.0 - smoothstep(0.0, 0.006, fz), 1.0 - smoothstep(0.0, 0.004, fx)) * uGrid * (1.0 - smoothstep(1.5, 5.0, r));
      float sh = exp(-(pow((vXZ.x - uSh.x) / uSh.z, 2.0) + pow((vXZ.y - uSh.y) / uSh.w, 2.0)) * 1.6) * 0.55;
      vec3 c = base + vec3(0.07, 0.09, 0.12) * line;
      fragColor = vec4(c * (1.0 - sh), 1.0);
    }`);
    ['uVP', 'uTP', 'uTR', 'uScroll', 'uSh', 'uGrid'].forEach(n => { gU[n] = gl.getUniformLocation(gProg, n); });
    gVao = gl.createVertexArray(); gVbo = gl.createBuffer();
    gl.bindVertexArray(gVao); gl.bindBuffer(gl.ARRAY_BUFFER, gVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-7, -7, 7, -7, -7, 7, -7, 7, 7, -7, 7, 7]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  function updateMesh() {
    if (!gl || updQueued) return;
    updQueued = true;
    requestAnimationFrame(() => { updQueued = false; if (gl && editorWin) rebuildNow(); });
  }
  function frameSoon() { framePending = true; }
  function rebuildNow() {
    if (!gl || !editorWin) return;
    model = Core.build(currentRecipe, curLOD);
    outBuf = new Float32Array(model.count * 9);
    Core.skin(model, {}, outBuf, 1);
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < model.count; i++) for (let k = 0; k < 3; k++) { const v = outBuf[i * 9 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
    restSize = { w: mx[0] - mn[0], h: mx[1] - mn[1], l: mx[2] - mn[2] };
    repose(true);
    if (edited) { edited = false; clearTimeout(notifyTimer); notifyTimer = setTimeout(notifyHost, 160); }
  }
  function gaitReadout() {
    const gi = model && Core.gaitInfo(model, animMode);
    return gi ? gi : null;
  }
  function repose(updateStats) {
    if (!gl || !editorWin || !model) return;
    Core.skin(model, Core.evalPose(model, animMode, animT, manualPose, curEnv()), outBuf, 1);
    const n = model.count, part = model.PART;
    const needFloats = isWire ? n * 20 : n * 10;
    if (!vboData || vboData.length < needFloats) vboData = new Float32Array(needFloats);
    const data = vboData;
    if (isWire) {
      for (let t = 0; t < n; t += 3) for (let e = 0; e < 3; e++) {
        const a = t + e, b = t + (e + 1) % 3, a9 = a * 9, b9 = b * 9, o = (t * 2 + e * 2) * 10;
        for (let k = 0; k < 9; k++) { data[o + k] = outBuf[a9 + k]; data[o + 10 + k] = outBuf[b9 + k]; }
        data[o + 9] = part[a]; data[o + 19] = part[b];
      }
    } else {
      for (let i = 0; i < n; i++) { const i9 = i * 9, i10 = i * 10; for (let k = 0; k < 9; k++) data[i10 + k] = outBuf[i9 + k]; data[i10 + 9] = part[i]; }
    }
    drawCount = needFloats / 10;
    const needBytes = needFloats * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    if (needBytes > vboCap) { vboCap = Math.ceil(needBytes * 1.25); gl.bufferData(gl.ARRAY_BUFFER, vboCap, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, needFloats));
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const v = outBuf[i * 9 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
    lastBBox = { mn, mx };
    if (framePending) { framePending = false; frameCamera(); }
    if (updateStats) {
      const badge = editorWin.querySelector('#me-stats');
      if (badge) {
        const m = currentRecipe.size / currentRecipe.body.len;
        badge.innerHTML = `LOD ${curLOD} &bull; Треугольников: <b>${(n / 3).toLocaleString()}</b> &bull; Костей: <b>${model.bones.length}</b> &bull; Длина: <b>${(restSize.l * m).toFixed(2)} м</b> &bull; Высота: <b>${(restSize.h * m).toFixed(2)} м</b>`;
      }
      syncCodeBoxes();
    }
    const gr = editorWin.querySelector('#me-gait'), gi = gaitReadout();
    if (gr) gr.textContent = gi ? `${(gi.speedMps).toFixed(2)} м/с • ${gi.freq.toFixed(2)} Гц • шаг ${(gi.stride * currentRecipe.size / currentRecipe.body.len).toFixed(2)} м` : '';
    renderFrame();
  }
  function frameCamera() {
    const w = Math.max(0.3, restSize.w), h = Math.max(0.3, restSize.h), l = Math.max(0.3, restSize.l);
    camTarget = [0, Math.max(0.2, h * 0.45), 0];
    camDist = Math.max(1.2, Math.max(w, h, l) * 1.6);
    renderFrame();
  }
  const M4 = {
    persp: (fovy, aspect, near, far, out) => { const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far); out.fill(0); out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf; },
    lookAt: (eye, c, up, out) => {
      let z0 = eye[0] - c[0], z1 = eye[1] - c[1], z2 = eye[2] - c[2], l = 1 / (Math.hypot(z0, z1, z2) || 1); z0 *= l; z1 *= l; z2 *= l;
      let x0 = up[1] * z2 - up[2] * z1, x1 = up[2] * z0 - up[0] * z2, x2 = up[0] * z1 - up[1] * z0; l = 1 / (Math.hypot(x0, x1, x2) || 1); x0 *= l; x1 *= l; x2 *= l;
      const y0 = z1 * x2 - z2 * x1, y1 = z2 * x0 - z0 * x2, y2 = z0 * x1 - z1 * x0;
      out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0; out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0; out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
      out[12] = -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]); out[13] = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]); out[14] = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]); out[15] = 1;
    },
    mul: (a, b, out) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3]; }
  };
  function renderFrame() {
    if (!gl || !editorWin) return;
    const cv = gl.canvas, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.06, 0.08, 0.11, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const eye = [camTarget[0] + camDist * Math.cos(camPitch) * Math.sin(camYaw), camTarget[1] + camDist * Math.sin(camPitch), camTarget[2] + camDist * Math.cos(camPitch) * Math.cos(camYaw)];
    const vp = new Float32Array(16), proj = new Float32Array(16), view = new Float32Array(16);
    M4.persp(45 * Math.PI / 180, w / h, 0.05, 80, proj); M4.lookAt(eye, camTarget, [0, 1, 0], view); M4.mul(proj, view, vp);
    // земля
    const gi = gaitReadout(), scroll = (treadmill && gi && playing) || (treadmill && gi) ? animT * gi.speedUnits : 0;
    const cx = (lastBBox.mn[0] + lastBBox.mx[0]) / 2, cz = (lastBBox.mn[2] + lastBBox.mx[2]) / 2;
    gl.useProgram(gProg); gl.uniformMatrix4fv(gU.uVP, false, vp);
    gl.uniform1f(gU.uTP, Math.tan(slopeP * Math.PI / 180)); gl.uniform1f(gU.uTR, Math.tan(slopeR * Math.PI / 180));
    gl.uniform1f(gU.uScroll, scroll); gl.uniform1f(gU.uGrid, showGrid ? 1 : 0);
    gl.uniform4f(gU.uSh, cx, cz, Math.max(0.2, restSize.w * 0.7), Math.max(0.3, restSize.l * 0.5));
    gl.bindVertexArray(gVao); gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (showGrid) { gl.useProgram(hProg); gl.uniformMatrix4fv(hUVP, false, vp); gl.bindVertexArray(hVao); gl.drawArrays(gl.LINES, 0, hCount); }
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uVP, false, vp); gl.uniform1i(uWire, isWire); gl.uniform1i(uToon, toon);
    gl.uniform3f(uLight, 0.55, 0.85, 0.45); gl.uniform3fv(uEye, eye);
    gl.uniform1i(uHl, highlightPart ? (HL_MASK[activeTab] || 0) : 0);
    gl.bindVertexArray(vao); gl.drawArrays(isWire ? gl.LINES : gl.TRIANGLES, 0, drawCount);
    gl.bindVertexArray(null);
  }
  function animLoop(now) {
    if (!editorWin) return;
    animId = requestAnimationFrame(animLoop);
    const dt = Math.min(0.1, (now - (lastT || now)) / 1000); lastT = now;
    let needRedraw = false;
    if (autoRotate) { camYaw += 0.012; needRedraw = true; }
    if (playing && animMode !== 'rest' && animMode !== 'pose') {
      animT += dt * animSpeed;
      const per = Core.clipPeriod(model, animMode), ts = editorWin.querySelector('#me-time');
      if (ts && document.activeElement !== ts) { ts.max = per; ts.value = (animT % per).toFixed(3); }
      const tv = editorWin.querySelector('#me-time-v'); if (tv) tv.textContent = animT.toFixed(2) + ' с';
      repose(false); needRedraw = false;
    }
    if (needRedraw) renderFrame();
  }

  // ===========================================================================
  // 8. ИНСПЕКТОР
  // ===========================================================================
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const TAB_CAM = { head: [0.75, 0.12], legs: [1.45, 0.08] };
  const TAB_POSE = { body: 'rest', head: 'idle', extras: 'idle', tail: 'idle', legs: 'rest', fur: 'rest' };
  const MODES = [['rest', 'Стойка (без анимации)'], ['idle', '🐾 Стоит, дышит'], ['graze', '🌿 Пасётся / нюхает'], ['walk', '🚶 Шаг'], ['trot', '🏃 Рысь'], ['gallop', '🐎 Галоп'], ['pose', '✋ Ручная поза']];

  const IDLE_DEFS = [['Дыхание', 'breath', 0, 0.06, 0.002], ['Частота дыхания', 'breathRate', 0.1, 1.5, 0.05], ['Осматривание (°)', 'look', 0, 80, 1], ['Частота осматривания', 'lookRate', 0.02, 0.6, 0.01],
    ['Подёргивание ушей', 'earTwitch', 0, 1.5, 0.05], ['Частота ушей', 'earRate', 0.05, 1, 0.05], ['Качание хвоста (°)', 'tailSway', 0, 45, 1], ['Частота хвоста', 'tailRate', 0.1, 1.5, 0.05],
    ['Виляние хвоста (°)', 'tailWag', 0, 40, 1], ['Моргание раз в … с (0 — выкл)', 'blinkEvery', 0, 10, 0.1], ['Перенос веса (крен °)', 'shift', 0, 2, 0.05], ['Дыхание ртом (пёс)', 'pant', 0, 1, 0.05]];
  const GRAZE_DEFS = [['Глубина (голова к земле)', 'depth', 0, 1.2, 0.02], ['Кивок (°)', 'bite', 0, 30, 1], ['Частота кивков', 'biteRate', 0.1, 1.5, 0.05], ['Качание хвоста (°)', 'tailSway', 0, 40, 1], ['Подёргивание ушей', 'earTwitch', 0, 1.5, 0.05]];
  const GAIT_DEFS = [['Скорость, м/с (0 — авто по Фруду)', 'speed', 0, 15, 0.1], ['Число Фруда (авто-скорость)', 'fr', 0.05, 8, 0.05], ['Доля опоры (duty)', 'duty', 0.2, 0.85, 0.01], ['Длина шага (× высота ноги)', 'stride', 0.3, 2, 0.02],
    ['Высота подъёма лапы', 'lift', 0, 0.5, 0.01], ['Качка корпуса (вверх-вниз)', 'bob', 0, 0.15, 0.005], ['Приседание в движении', 'crouch', 0, 0.2, 0.005], ['Изгиб позвоночника (°)', 'spine', 0, 30, 0.5], ['Боковой изгиб (°)', 'lateral', 0, 20, 0.5],
    ['Кивок шеи (°)', 'nod', 0, 25, 0.5], ['Голова держит горизонт', 'headLevel', 0, 1, 0.05], ['Мах хвоста (°)', 'tailSway', 0, 45, 1], ['Подъём хвоста (°)', 'tailLift', -30, 45, 1],
    ['Сгиб лапы в махе (°)', 'toe', 0, 60, 1], ['Качание плюсны в опоре (°)', 'metaSwing', 0, 30, 1], ['Подгибание плюсны в махе (°)', 'metaFlex', 0, 60, 1]];
  const MANUAL_DEFS = [['Наклон корпуса (°)', 'bodyPitch', -35, 35, 1], ['Крен корпуса (°)', 'bodyRoll', -30, 30, 1], ['Поворот корпуса (°)', 'bodyYaw', -45, 45, 1], ['Присесть', 'crouch', 0, 1, 0.02], ['Сдвиг корпуса вперёд-назад', 'shiftZ', -1, 1, 0.02],
    ['Выгиб спины (°)', 'spineArch', -40, 40, 1], ['Изгиб спины вбок (°)', 'spineBend', -35, 35, 1], ['Наклон шеи (°)', 'neckPitch', -40, 90, 1], ['Поворот шеи (°)', 'neckYaw', -70, 70, 1],
    ['Голова вверх/вниз (°)', 'headPitch', -50, 60, 1], ['Поворот головы (°)', 'headYaw', -80, 80, 1], ['Наклон головы набок (°)', 'headRoll', -45, 45, 1], ['Открыть пасть', 'jaw', 0, 1, 0.02],
    ['Левое ухо (°)', 'earL', -50, 60, 1], ['Правое ухо (°)', 'earR', -50, 60, 1], ['Закрыть глаза', 'blink', 0, 1, 0.02], ['Хвост вверх (°)', 'tailLift', -50, 80, 1], ['Хвост вбок (°)', 'tailSway', -60, 60, 1], ['Хвост завиток (°)', 'tailCurl', -90, 90, 1],
    ['Поднять лапу: зад-лев.', 'liftHL', 0, 1, 0.02], ['Поднять лапу: пер.-лев.', 'liftFL', 0, 1, 0.02], ['Поднять лапу: зад-прав.', 'liftHR', 0, 1, 0.02], ['Поднять лапу: пер.-прав.', 'liftFR', 0, 1, 0.02]];

  const FUR_QUICK = [
    ['Грива на шее (лев)', { name: 'Грива', where: 'neck', u0: 0.15, u1: 1, v0: 0, v1: 0.9, rows: 5, cols: 5, len: 0.2, width: 0.12, out: 0.85, sweep: 0.8, droop: 0.4, lenEnd: 0.8, col: '#6a3f1a', col2: '#3a2010', mix: 0.1 }],
    ['Загривок / холка', { name: 'Загривок', where: 'neck', u0: 0.1, u1: 0.95, v0: 0, v1: 0.45, rows: 4, cols: 3, len: 0.075, width: 0.05, out: 0.55, sweep: 0.9, droop: 0.15, col: '#3a3631', col2: '#26231f', mix: 0.35 }],
    ['Конская грива (гребень)', { name: 'Грива', where: 'neck', u0: 0.1, u1: 1, v0: 0, v1: 0.18, rows: 8, cols: 1, len: 0.08, width: 0.045, out: 0.5, sweep: 0.2, droop: 0.2, lenEnd: 1, col: '#1e1b19', col2: '#1e1b19', mix: 0 }],
    ['Щёки / воротник', { name: 'Щёки', where: 'head', u0: 0.05, u1: 0.3, v0: 0.45, v1: 0.95, rows: 2, cols: 3, len: 0.06, width: 0.04, out: 0.5, sweep: 1, droop: 0.2, col: '#e8dfcc', col2: '#d8cfbc', mix: 0.3 }],
    ['Щетина по хребту', { name: 'Щетина', where: 'body', u0: 0.15, u1: 1, v0: 0, v1: 0.12, rows: 8, cols: 1, len: 0.07, width: 0.04, out: 0.7, sweep: 0.4, droop: 0, lenEnd: 1.2, col: '#2a221c', col2: '#1a1410', mix: 0.1 }],
    ['Грудь / подгрудок', { name: 'Грудь', where: 'body', u0: 0.75, u1: 1, v0: 0.6, v1: 1, rows: 2, cols: 3, len: 0.1, width: 0.07, out: 0.5, sweep: 0.7, droop: 0.5, col: '#6a3f1a', col2: '#3a2010', mix: 0.1 }],
    ['Пушистый хвост (по бокам)', { name: 'Хвост', where: 'tail', u0: 0.1, u1: 0.9, v0: 0.2, v1: 0.9, rows: 4, cols: 2, len: 0.07, width: 0.05, out: 0.6, sweep: -0.8, droop: 0, col: '#d8cfbc', col2: '#c0b6a0', mix: 0.5 }]
  ];

  function renderInspector(tab) {
    if (!editorWin) return;
    tab = tab || activeTab;
    const pane = editorWin.querySelector('#me-pane'), keepScroll = pane.scrollTop;
    pane.innerHTML = '';
    const R = currentRecipe;

    const S = (label, obj, key, min, max, step, o) => {
      o = o || {};
      const row = el('div', 'me-row'), cur = obj[key] != null ? obj[key] : 0, isInt = step >= 1;
      row.innerHTML = `<label title="${label}">${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${cur}">` + (o.fmt ? '<span class="me-val"></span>' : `<input type="number" class="me-num" step="${step}">`);
      const rng = row.querySelector('input[type=range]'), num = row.querySelector('.me-num'), span = row.querySelector('.me-val');
      const show = v => { if (span) span.textContent = o.fmt(v); if (num) num.value = isInt ? Math.round(v) : +Number(v).toFixed(3); };
      const apply = () => {
        if (o.onInput) o.onInput(obj[key]);
        if (o.pose) repose(false);
        else if (o.anim) { if (model) model.R.anim = currentRecipe.anim; repose(false); }
        else { edited = true; updateMesh(); }
      };
      show(cur);
      rng.oninput = () => { const v = +rng.value; obj[key] = v; show(v); apply(); };
      rng.onchange = () => { if (!o.pose) pushHistory(); if (o.anim) { edited = true; clearTimeout(notifyTimer); notifyTimer = setTimeout(notifyHost, 120); } };
      if (num) num.onchange = () => {
        let v = parseFloat(num.value); if (!isFinite(v)) { show(obj[key] || 0); return; }
        if (isInt) v = Math.round(v);
        obj[key] = v; rng.value = v; apply();
        if (!o.pose) pushHistory();
        if (o.anim) { edited = true; clearTimeout(notifyTimer); notifyTimer = setTimeout(notifyHost, 120); }
      };
      return row;
    };
    const SL = (host, obj, defs, o) => defs.forEach(d => { if (obj[d[1]] === undefined) obj[d[1]] = 0; host.append(S(d[0], obj, d[1], d[2], d[3], d[4], Object.assign({}, o, d[5]))); });
    const sel = (label, obj, key, options, onChange) => {
      const row = el('div', 'me-row');
      row.innerHTML = `<label>${label}</label><select>${options.map(o => `<option value="${o[0]}"${obj[key] === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>`;
      row.querySelector('select').onchange = e => { obj[key] = e.target.value; if (onChange) onChange(e.target.value); edited = true; updateMesh(); pushHistory(); };
      return row;
    };
    const chk = (label, obj, key, o) => {
      o = o || {};
      const row = el('div', 'me-row');
      row.innerHTML = `<label>${label}</label><input type="checkbox" ${obj[key] ? 'checked' : ''}>`;
      row.querySelector('input').onchange = e => { obj[key] = e.target.checked; if (o.rerender) renderInspector(activeTab); edited = true; updateMesh(); pushHistory(); };
      return row;
    };
    const txt = (label, obj, key) => {
      const row = el('div', 'me-row');
      row.innerHTML = `<label>${label}</label><input type="text" value="${String(obj[key] || '').replace(/"/g, '&quot;')}">`;
      const inp = row.querySelector('input');
      inp.oninput = () => { obj[key] = inp.value; };
      inp.onchange = () => { edited = true; pushHistory(); updateActionBar(); refreshPresets(); };
      return row;
    };
    const col = (label, obj, key, onInput) => {
      const row = el('div', 'me-row');
      row.innerHTML = `<label>${label}</label><input type="color" value="${obj[key] || '#888888'}"><span class="me-val" style="flex:1;text-align:left">${obj[key] || ''}</span>`;
      const inp = row.querySelector('input'), sp = row.querySelector('.me-val');
      inp.oninput = () => { obj[key] = inp.value; sp.textContent = inp.value; if (onInput) onInput(inp.value); edited = true; updateMesh(); };
      inp.onchange = () => pushHistory();
      return row;
    };
    const button = (text, cls, fn, style) => { const b = el('button', 'me-btn ' + (cls || ''), text); if (style) b.style.cssText = style; b.onclick = fn; return b; };
    const commit = () => { edited = true; pushHistory(); renderInspector(activeTab); updateMesh(); };
    const sec = (title, key, open, buttons) => {
      const id = tab + ':' + key, d = el('details', 'me-sec');
      d.open = openState[id] != null ? openState[id] : !!open;
      d.addEventListener('toggle', () => { openState[id] = d.open; });
      const sum = el('summary'); sum.append(el('span', null, title));
      if (buttons && buttons.length) {
        const bw = el('span'); bw.style.cssText = 'display:inline-flex;gap:4px';
        buttons.forEach(b => bw.append(button(b.t, b.cls || 'sec sm', e => { e.preventDefault(); e.stopPropagation(); b.fn(); })));
        sum.append(bw);
      }
      const body = el('div', 'me-sec-in'); d.append(sum, body); pane.append(d);
      return body;
    };
    const typeRow = (host, part) => {
      const lib = TYPE_LIB[part], row = el('div', 'me-row');
      row.innerHTML = `<label>Тип</label><select><option value="">— свой (настроен вручную) —</option>${Object.keys(lib).map(k => `<option value="${k}"${R[part].type === k ? ' selected' : ''}>${lib[k].label}</option>`).join('')}</select>`;
      row.querySelector('select').onchange = e => { if (e.target.value) { applyType(R, part, e.target.value); commit(); } };
      host.append(row);
    };
    const layersEditor = (host, kind, arr) => {
      const ax = LAYER_AXES[kind] || ['Вдоль', 'Поперёк'];
      host.append(el('div', 'me-hint', `Слои красят поверхность поверх основных цветов. Вдоль: «${ax[0]}», поперёк: «${ax[1]}». Значения 0 и 1 у границы — «до края».`));
      arr.forEach((L, i) => {
        const box = el('div', 'me-sub');
        const head = el('div', 'me-item-head', `<span><span class="me-swatch" style="background:${L.col}"></span><b>${L.name || ('Слой #' + (i + 1))}</b>${L.on === false ? ' (выкл)' : ''}</span><span class="btns"></span>`);
        head.querySelector('.btns').append(
          button(L.on === false ? '○' : '●', 'sec sm', () => { L.on = L.on === false; commit(); }, 'height:18px;padding:0 5px'),
          button('⎘', 'sec sm', () => { arr.splice(i + 1, 0, clone(L)); commit(); }, 'height:18px;padding:0 5px'),
          button('✕', 'danger sm', () => { arr.splice(i, 1); commit(); }, 'height:18px;padding:0 5px'));
        box.append(head, sel('Форма', L, 'shape', [['ellipse', 'Пятно (эллипс)'], ['rect', 'Полоса / прямоугольник']]), col('Цвет', L, 'col', v => { head.querySelector('.me-swatch').style.background = v; }),
          S('Вдоль: от', L, 'u0', 0, 1, 0.01), S('Вдоль: до', L, 'u1', 0, 1, 0.01), S('Поперёк: от', L, 'v0', 0, 1, 0.01), S('Поперёк: до', L, 'v1', 0, 1, 0.01),
          S('Мягкость края', L, 'soft', 0.005, 0.4, 0.005), S('Крапчатость', L, 'speck', 0, 1, 0.02, { fmt: v => v <= 0 ? 'сплошн.' : Math.round(v * 100) + '%' }));
        host.append(box);
      });
      const bar = el('div', 'me-row'); bar.style.marginTop = '6px';
      const qSel = el('select');
      qSel.innerHTML = '<option value="">＋ Добавить быстрый акцент…</option>' + (QUICK_LAYERS[kind] || []).map((q, i) => `<option value="${i}">${q[0]}</option>`).join('');
      qSel.onchange = () => { if (qSel.value === '') return; arr.push(clone(QUICK_LAYERS[kind][+qSel.value][1])); commit(); };
      bar.append(qSel, button('+ Пустой', 'sec sm', () => { arr.push({ name: 'Акцент', shape: 'ellipse', u0: 0.3, u1: 0.6, v0: 0.4, v1: 0.9, col: '#ffffff', soft: 0.06, speck: 0, on: true, face: 'top' }); commit(); }));
      host.append(bar);
    };
    const colorBlock = (colors, kind, titles, open) => {
      const h1 = sec('🎨 Цвета и акценты', 'col_' + kind, open);
      colors.layers = colors.layers || [];
      h1.append(col(titles[0], colors, 'top'), col(titles[1], colors, 'mid'), col(titles[2], colors, 'bot'),
        S('Граница 1 (верх→бок)', colors, 'a', 0, 1, 0.01), S('Граница 2 (бок→низ)', colors, 'b', 0, 1, 0.01), S('Мягкость переходов', colors, 'soft', 0.01, 0.5, 0.01));
      h1.append(el('div', 'me-grp', 'Процедурный узор'));
      const pat = colors.pattern = colors.pattern || Core.PAT();
      h1.append(sel('Узор', pat, 'type', [['none', 'Нет'], ['bars', 'Полосы (тигр, зебра)'], ['spots', 'Пятнышки (олень)'], ['rosettes', 'Розетки (леопард)'], ['streaks', 'Штрихи'], ['patches', 'Пятна (корова, панда)'], ['giraffe', 'Жирафья сетка']], () => renderInspector(activeTab)));
      if (pat.type !== 'none') h1.append(col('Цвет узора', pat, 'col'), S('Частота', pat, 'scale', 2, 40, 1), S('Плотность', pat, 'amount', 0, 1, 0.02), S('Зона: от (верх=0)', pat, 'v0', 0, 1, 0.02), S('Зона: до (низ=1)', pat, 'v1', 0, 1, 0.02));
      h1.append(el('div', 'me-grp', 'Слои-акценты (пятна и полосы)'));
      layersEditor(h1, kind, colors.layers);
    };
    const stationsEditor = (host, list, ranges) => {
      list.forEach((s, i) => {
        const sb = el('div', 'me-sub'), o = { t: s[0], w: s[1], h: s[2], dy: s[3] };
        const head = el('div', 'me-item-head', `<span><b>Сечение #${i + 1}</b></span><span class="btns"></span>`);
        if (list.length > 3) head.querySelector('.btns').append(button('✕', 'danger sm', () => { list.splice(i, 1); commit(); }, 'height:18px;padding:0 5px'));
        const sync = () => { s[0] = o.t; s[1] = o.w; s[2] = o.h; s[3] = o.dy; };
        sb.append(head, S('Позиция t', o, 't', 0, 1, 0.01, { onInput: sync }), S('Полуширина', o, 'w', ranges[0], ranges[1], ranges[2], { onInput: sync }), S('Полувысота', o, 'h', ranges[0], ranges[1], ranges[2], { onInput: sync }), S('Смещение по Y', o, 'dy', -ranges[3], ranges[3], ranges[2], { onInput: sync }));
        host.append(sb);
      });
      host.append(button('+ Добавить сечение', 'sec sm', () => { const m = Math.floor(list.length / 2), a = list[m - 1] || list[0], b = list[m]; list.splice(m, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2]); commit(); }, 'width:100%'));
    };

    // =============== ТУЛОВИЩЕ ===============
    if (tab === 'body') {
      const b = sec('Туловище', 'main', true), B = R.body;
      b.append(txt('Название', R, 'name')); typeRow(b, 'body');
      b.append(S('Размер зверя (длина корпуса, м)', R, 'size', 0.1, 6, 0.01));
      SL(b, B, [['Длина', 'len', 0.5, 1.8, 0.01], ['Ширина', 'w', 0.5, 1.7, 0.01], ['Высота', 'h', 0.5, 1.7, 0.01], ['Грудь (пышность)', 'chest', -0.4, 0.8, 0.01], ['Круп (пышность)', 'rear', -0.6, 0.9, 0.01],
        ['Отвислое брюхо', 'sag', -1, 2, 0.02], ['Горб / изгиб спины', 'arch', -1, 1.5, 0.02], ['Квадратность сечения', 'square', 1.4, 4, 0.05]]);
      b.append(el('div', 'me-hint', 'Наклон корпуса считается сам: плечи и бёдра ставятся на высоту «Длина ноги» из вкладки «Лапы» (у жирафа и гиены спина скошена сама).'));

      const lp = sec('🔺 Стиль и Low-Poly', 'poly', true), qRow = el('div', 'me-row'); qRow.style.flexWrap = 'wrap';
      const applyPoly = (flat, face, det, bs, br, ns, hs, hr, ts, ls) => {
        R.style.flat = flat; R.style.faceColor = face; R.style.detail = det; R.body.seg = bs; R.body.rings = br; R.neck.seg = ns; R.head.seg = hs; R.head.rings = hr; R.tail.seg = ts; R.legs.seg = ls; commit();
      };
      qRow.append(button('Ультра Low-Poly', 'sec sm', () => applyPoly(true, true, 0.4, 6, 6, 5, 6, 5, 4, 4)), button('Low-Poly', 'sec sm', () => applyPoly(true, false, 0.65, 8, 8, 6, 7, 7, 5, 5)),
        button('Стильный', 'sec sm', () => applyPoly(true, false, 1.0, 9, 10, 8, 8, 9, 7, 6)), button('Гладкий', 'sec sm', () => applyPoly(false, false, 1.2, 14, 14, 12, 14, 12, 10, 8)));
      lp.append(qRow,
        chk('Слияние частей (метаболы)', R.style, 'metaball', { rerender: true }),
        ...(R.style.metaball !== false ? [S('Радиус слияния', R.style, 'fusion', 0, 2.5, 0.05)] : []),
        chk('Плоские грани (low-poly)', R.style, 'flat'), chk('Мозаичный цвет граней', R.style, 'faceColor'), S('Общая детализация', R.style, 'detail', 0.2, 1.2, 0.05),
        S('Разброс оттенка граней', R.style, 'jitter', 0, 0.3, 0.01), S('Затемнение у земли (AO)', R.style, 'ao', 0, 0.6, 0.01),
        S('Граней туловища по кругу', B, 'seg', 5, 20, 1), S('Колец вдоль туловища', B, 'rings', 4, 20, 1));
      colorBlock(B.colors, 'body', ['Цвет спины', 'Цвет боков', 'Цвет брюха'], true);
      const st = sec('Профиль туловища (станции)', 'stations', false);
      st.append(el('div', 'me-hint', 'Сечения от крупа (t=0) до груди (t=1): полуширина, полувысота, смещение центра по Y.'));
      stationsEditor(st, B.stations, [0.005, 0.4, 0.005, 0.2]);

    // =============== ШЕЯ И ГОЛОВА ===============
    } else if (tab === 'head') {
      const n = sec('Шея', 'neck', false), N = R.neck;
      typeRow(n, 'neck');
      SL(n, N, [['Длина', 'len', 0.05, 1.8, 0.01], ['Звенья (изгиб/анимация)', 'segs', 1, 7, 1], ['Угол у плеч (°)', 'a0', -20, 90, 1], ['Угол у головы (°)', 'a1', -20, 90, 1], ['S-изгиб (°)', 's', -60, 60, 1],
        ['Толщина у плеч', 'thick0', 0.02, 0.3, 0.005], ['Толщина у головы', 'thick1', 0.02, 0.3, 0.005], ['Ширина (множитель)', 'w', 0.5, 1.5, 0.02], ['Место на груди (t)', 'attach', 0.6, 1, 0.01], ['Посадка по высоте', 'drop', -0.6, 1, 0.02], ['Граней по кругу', 'seg', 5, 16, 1]]);
      colorBlock(N.colors, 'neck', ['Верх шеи', 'Бока шеи', 'Горло / низ'], false);

      const h = sec('Голова: форма', 'head', true), H = R.head;
      typeRow(h, 'head');
      SL(h, H, [['Длина головы', 'len', 0.08, 0.8, 0.005], ['Ширина черепа', 'w', 0.03, 0.2, 0.002], ['Высота черепа', 'h', 0.03, 0.2, 0.002], ['Лоб (надбровья)', 'brow', -0.5, 1, 0.02], ['Провал переносицы (stop)', 'stop', -0.5, 1, 0.02],
        ['Морда: ширина', 'muzzleW', 0.4, 1.6, 0.02], ['Морда: высота', 'muzzleH', 0.4, 1.6, 0.02], ['Скулы / щёки', 'cheeks', -0.5, 1, 0.02], ['Темя (купол)', 'crown', -0.5, 1, 0.02], ['Квадратность', 'square', 1.4, 3.6, 0.05],
        ['Сдвиг вперёд-назад', 'offsetZ', -0.2, 0.2, 0.005], ['Сдвиг вверх-вниз', 'offsetY', -0.1, 0.1, 0.002], ['Наклон морды вниз (°)', 'pitch', -30, 90, 1], ['Граней по кругу', 'seg', 5, 16, 1], ['Колец вдоль', 'rings', 4, 14, 1]]);
      const j = sec('Нижняя челюсть и нос', 'jaw', false), JW = H.jaw, NS = H.nose;
      j.append(S('Длина челюсти', JW, 'len', 0, 1.05, 0.01), S('Высота челюсти', JW, 'h', 0.3, 1.5, 0.02), S('Ширина челюсти', JW, 'w', 0.4, 1.2, 0.02), chk('Нос', NS, 'on', { rerender: true }));
      if (NS.on) j.append(S('Размер носа', NS, 'size', 0.005, 0.07, 0.001), col('Цвет носа', NS, 'col'));
      const hSt = sec('Профиль головы (станции)', 'head_stations', false);
      stationsEditor(hSt, H.stations, [0.1, 1.4, 0.01, 0.3]);
      colorBlock(H.colors, 'head', ['Темя / переносица', 'Щёки / бока', 'Горло / подбородок'], true);
      const e = sec('Глаза', 'eye', false), E = H.eye;
      e.append(S('Размер', E, 'size', 0.005, 0.05, 0.0005), S('Позиция вдоль (u)', E, 'u', 0.2, 0.9, 0.01), S('Позиция вокруг (v)', E, 'v', 0.1, 0.7, 0.01), sel('Зрачок', E, 'pupil', [['round', 'Круглый'], ['slit', 'Вертикальная щель (кошки, козы)']]),
        chk('Цветная радужка', E, 'irisOn', { rerender: true }), col('Цвет зрачка/глаза', E, 'col'));
      if (E.irisOn) e.append(col('Цвет радужки', E, 'iris'));
      e.append(chk('Блик в глазу', E, 'glint'));

    // =============== УШИ И РОГА ===============
    } else if (tab === 'extras') {
      const e = sec('Уши', 'ears', true), Er = R.ears;
      typeRow(e, 'ears'); e.append(chk('Уши включены', Er, 'on'));
      SL(e, Er, [['Длина', 'len', 0.02, 0.5, 0.005], ['Ширина основания', 'w', 0.01, 0.12, 0.002], ['Толщина', 'thick', 0.004, 0.04, 0.001], ['Острота (0 круглое → 1 острое)', 'tip', 0, 1, 0.02], ['Позиция вдоль головы', 't', 0, 0.6, 0.01],
        ['Позиция вокруг (0 — макушка)', 'v', 0, 0.8, 0.01], ['Разворот в стороны (°)', 'out', -10, 95, 1], ['Откидывание назад (°)', 'back', -30, 60, 1], ['Провисание (висячие уши)', 'droop', 0, 2, 0.02], ['Граней', 'seg', 4, 10, 1], ['Размер внутренней части', 'innerSize', 0.1, 1, 0.02]]);
      e.append(chk('Плоскость вдоль головы (висячие)', Er, 'side'), col('Снаружи', Er, 'outer'), col('Внутри', Er, 'inner'), col('Кайма / кончик', Er, 'rim'));
      const h = sec('Рога', 'horns', true), Hn = R.horns;
      typeRow(h, 'horns');
      if (Hn.type !== 'none') {
        SL(h, Hn, [['Длина', 'len', 0.03, 1, 0.005], ['Толщина у основания', 'thick', 0.005, 0.08, 0.001], ['Позиция вдоль головы', 't', 0, 0.6, 0.01], ['Позиция вокруг', 'v', 0, 0.6, 0.01], ['Разворот в стороны (°)', 'out', 0, 95, 1], ['Откидывание назад (°)', 'back', -20, 70, 1],
          ['Изгиб вперёд (°)', 'pitch', -60, 120, 1], ['Загиб внутрь/вверх (°)', 'inward', -60, 400, 1], ['Отростков', 'tines', 0, 8, 1], ['Длина отростков', 'tineLen', 0.1, 1, 0.01], ['Начало отростков', 'tineStart', 0.05, 0.8, 0.01],
          ['Угол отростков (°)', 'tineAngle', 20, 100, 1], ['Зубцы на конце', 'crown', 0, 5, 1], ['Лопата (лось)', 'palm', 0, 1.5, 0.02], ['Кольца-борозды', 'ridges', 0, 14, 1], ['Граней', 'seg', 4, 10, 1], ['Кисточка (жираф)', 'tuftSize', 0, 0.06, 0.002]]);
        h.append(col('Основание', Hn, 'base'), col('Кончик', Hn, 'tip'), col('Борозды', Hn, 'ring'), col('Кисточка', Hn, 'tuft'));
      }

    // =============== ХВОСТ ===============
    } else if (tab === 'tail') {
      const t = sec('Хвост', 'tail', true), T = R.tail;
      typeRow(t, 'tail'); t.append(chk('Хвост включён', T, 'on'));
      SL(t, T, [['Длина', 'len', 0.03, 1.5, 0.01], ['Звенья (изгиб/анимация)', 'segs', 1, 8, 1], ['Угол у основания (°)', 'a0', -80, 90, 1], ['Угол на конце (°)', 'a1', -90, 90, 1], ['S-изгиб (°)', 's', -60, 60, 1],
        ['Толщина у основания', 'root', 0.01, 0.15, 0.002], ['Толщина в «пузе»', 'mid', 0.005, 0.2, 0.002], ['Толщина кончика', 'tip', 0.003, 0.1, 0.001], ['Где «пузо» (0..1)', 'midAt', 0.1, 0.9, 0.01], ['Кисточка на конце', 'tuft', 0, 2, 0.05], ['Посадка (t)', 'attach', 0.01, 0.25, 0.005], ['Граней', 'seg', 4, 12, 1]]);
      colorBlock(T.colors, 'tail', ['Верх хвоста', 'Бока хвоста', 'Низ хвоста'], true);

    // =============== ЛАПЫ ===============
    } else if (tab === 'legs') {
      const l = sec('Лапы: общее', 'legs', true), Lg = R.legs;
      l.append(chk('Показывать лапы', Lg, 'on')); typeRow(l, 'legs');
      l.append(sel('Тип стопы', Lg.paw, 'type', [['paw', 'Лапа (стопо-/пальцеходящие)'], ['hoof', 'Копыто (цельное)'], ['cloven', 'Копыта (парнокопытные)']], () => renderInspector('legs')));
      SL(l, Lg, [['Срастание бедра с корпусом', 'blend', 0, 0.8, 0.01], ['Посадка на корпусе (вниз)', 'drop', -0.2, 0.9, 0.01], ['Сплюснутость (бок)', 'flat', 0.5, 1.2, 0.01], ['Запас длины для IK (изгиб ног)', 'slack', 1, 1.5, 0.01], ['Колец на сегмент', 'segRings', 1, 3, 1], ['Граней', 'seg', 4, 10, 1]]);
      l.append(el('div', 'me-hint', 'Бёдра и плечи уходят внутрь корпуса, а вершины туловища рядом получают вес ноги («Срастание») — так нет швов и щелей при беге. Скиннинг: до 4 костей на вершину.'));
      const limb = (key, title) => {
        const q = Lg[key], g = sec(title, key, key === 'hind');
        SL(g, q, [['Высота ноги до земли', 'reach', 0.1, 2, 0.01], ['Положение на теле (t)', 't', 0.05, 0.95, 0.01], ['Отступ от оси (доля ширины)', 'x', 0.3, 1.3, 0.01], ['Выпуклость мышцы', 'bulge', 0.8, 1.6, 0.01]]);
        g.append(el('div', 'me-grp', 'Толщина у суставов (бедро/плечо → колено → скакательный → лапа)'));
        q.r.forEach((_, i) => g.append(S(['Бедро / плечо', 'Колено / локоть', 'Скакательный / запястье', 'Над лапой'][i], q.r, i, 0.01, 0.25, 0.001)));
        g.append(el('div', 'me-grp', 'Углы сегментов в стойке (°, + вперёд)'));
        q.ang.forEach((_, i) => g.append(S(['Верхний сегмент', 'Нижний сегмент', 'Плюсна / пясть'][i], q.ang, i, -90, 90, 1)));
        g.append(el('div', 'me-grp', 'Пропорции сегментов'));
        q.frac.forEach((_, i) => g.append(S(['Верхний', 'Нижний', 'Плюсна / пясть'][i], q.frac, i, 0.05, 0.8, 0.01)));
        SL(g, q, [['Длина лапы', 'pawLen', 0.02, 0.3, 0.005], ['Ширина лапы', 'pawW', 0.01, 0.15, 0.002], ['Высота лапы (над землёй)', 'pawH', 0.01, 0.12, 0.002]]);
      };
      limb('fore', 'Передние ноги'); limb('hind', 'Задние ноги');
      const p = sec('Лапы / копыта: детали', 'paw', false), Pw = Lg.paw;
      if (Pw.type === 'paw') p.append(S('Когти', Pw, 'claws', 0, 1, 0.02), S('Длина когтей', Pw, 'clawLen', 0.005, 0.06, 0.001), col('Цвет когтей', Pw, 'clawCol'), col('Цвет подушек', Pw, 'col'), S('Подмешивание цвета лапы', Pw, 'blend', 0, 1, 0.02));
      else p.append(S('Высота копыта', Pw, 'hoofH', 0.01, 0.12, 0.002), S('Ширина копыта', Pw, 'hoofW', 0.6, 2, 0.02), S('Наклон копыта (°)', Pw, 'hoofAng', 0, 40, 1), col('Цвет копыт', Pw, 'hoofCol'));
      colorBlock(Lg.colors, 'legs', ['Перед ноги', 'Бока ног', 'Зад ноги'], true);

    // =============== ШЕРСТЬ И ГРИВА ===============
    } else if (tab === 'fur') {
      const f = sec('Шерсть, грива, бакенбарды', 'furmain', true);
      f.append(el('div', 'me-hint', 'Пучки-лезвия растут из поверхности выбранной части (шея, голова, туловище, хвост). Без них грива выглядит «пластилиновой»: ярусы пучков дают объём и характер.'));
      const qSel = el('select');
      qSel.innerHTML = '<option value="">＋ Добавить заготовку…</option>' + FUR_QUICK.map((q, i) => `<option value="${i}">${q[0]}</option>`).join('');
      qSel.onchange = () => { if (qSel.value === '') return; R.fur.push(Object.assign({ on: true }, clone(FUR_QUICK[+qSel.value][1]))); commit(); };
      const bar = el('div', 'me-row'); bar.append(qSel, button('+ Пустая', 'sec sm', () => { R.fur.push({ name: 'Шерсть', on: true, where: 'neck', u0: 0.1, u1: 0.95, v0: 0, v1: 0.5, rows: 4, cols: 3, len: 0.1, width: 0.045, out: 0.5, sweep: 0.9, droop: 0.2, curl: 0, lenEnd: 0.6, jitter: 0.25, col: '#3a2a1a', col2: '#2a1c10', mix: 0.3 }); commit(); }));
      f.append(bar);
      R.fur.forEach((G, i) => {
        const box = sec(`${G.on === false ? '○ ' : ''}${G.name || 'Шерсть'} — ${({ neck: 'шея', head: 'голова', body: 'туловище', tail: 'хвост' })[G.where] || G.where}`, 'fur' + i, true, [
          { t: G.on === false ? '○' : '●', fn: () => { G.on = G.on === false; commit(); } }, { t: '⎘', fn: () => { R.fur.splice(i + 1, 0, clone(G)); commit(); } }, { t: '✕', cls: 'danger sm', fn: () => { R.fur.splice(i, 1); commit(); } }]);
        box.append(txt('Название', G, 'name'), sel('Где растёт', G, 'where', [['neck', 'Шея'], ['head', 'Голова'], ['body', 'Туловище'], ['tail', 'Хвост']], () => renderInspector('fur')));
        SL(box, G, [['Вдоль: от', 'u0', 0, 1, 0.01], ['Вдоль: до', 'u1', 0, 1, 0.01], ['Вокруг: от (0 — спина)', 'v0', 0, 1, 0.01], ['Вокруг: до (1 — брюхо)', 'v1', 0, 1, 0.01], ['Рядов вдоль', 'rows', 1, 12, 1], ['Пучков в ряду (с каждой стороны)', 'cols', 1, 8, 1],
          ['Длина пучка', 'len', 0.01, 0.4, 0.005], ['Ширина пучка', 'width', 0.01, 0.2, 0.002], ['Торчит наружу', 'out', 0, 1.5, 0.02], ['Зачёс назад (− вперёд)', 'sweep', -1.5, 1.5, 0.02], ['Провисание', 'droop', -0.5, 1.5, 0.02],
          ['Завиток', 'curl', -1, 1, 0.02], ['Длина к последнему ряду', 'lenEnd', 0.2, 1.6, 0.02], ['Случайность длины', 'jitter', 0, 0.8, 0.02]]);
        box.append(col('Цвет у основания', G, 'col'), col('Цвет кончиков', G, 'col2'), S('Примесь цвета тела', G, 'mix', 0, 1, 0.02));
      });

    // =============== АНИМАЦИЯ ===============
    } else if (tab === 'anim') {
      const A = R.anim, g = sec('Общее', 'gen', true);
      g.append(S('Общая скорость анимации', A, 'speed', 0.1, 3, 0.05, { anim: true }));
      g.append(el('div', 'me-hint', 'Походки ведутся без скольжения лап: частота шагов считается из скорости и длины шага (число Фруда делает один набор параметров пригодным и для таксы, и для оленя). Лапы ставятся аналитическим IK на землю (в том числе на склон — ползунки в панели просмотра), корпус наклоняется по рельефу. Для движка: phase += dt · Core.gaitInfo(model, mode, скорость).freq.'));
      g.append(button('↺ Сбросить все настройки анимации', 'sec sm', () => { if (!confirm('Сбросить параметры всех клипов анимации?')) return; R.anim = clone(Core.DEFAULT.anim); commit(); notifyHost(); }, 'width:100%'));
      const mkClip = (title, mode, defs, offs) => {
        const b = sec(title, mode, mode === animMode, [{ t: '▶ Показать', fn: () => setMode(mode) }, { t: '↺ Сброс', fn: () => { R.anim[mode] = clone(Core.DEFAULT.anim[mode]); commit(); notifyHost(); } }]);
        SL(b, A[mode], defs, { anim: true });
        if (mode === 'gallop') b.append(S('Раскачка корпуса (°)', A[mode], 'pitch', 0, 15, 0.5, { anim: true }));
        if (offs) {
          b.append(el('div', 'me-grp', 'Фазы лап (доля цикла): шаг 0→.25→.5→.75 · рысь по диагонали · галоп асимметричный'));
          ['Зад-левая', 'Перед-левая', 'Зад-правая', 'Перед-правая'].forEach((nm, i) => b.append(S(nm, A[mode].offs, i, 0, 1, 0.01, { anim: true })));
          const pr = el('div', 'me-row'); pr.style.flexWrap = 'wrap';
          pr.append(button('Шаг', 'sec sm', () => { A[mode].offs = [0, 0.25, 0.5, 0.75]; commit(); }), button('Рысь', 'sec sm', () => { A[mode].offs = [0, 0.5, 0.5, 0]; commit(); }), button('Иноходь', 'sec sm', () => { A[mode].offs = [0, 0, 0.5, 0.5]; commit(); }),
            button('Галоп', 'sec sm', () => { A[mode].offs = [0, 0.55, 0.15, 0.7]; commit(); }), button('Прыжки (зайц.)', 'sec sm', () => { A[mode].offs = [0, 0.5, 0, 0.5]; commit(); }));
          b.append(pr);
        }
      };
      mkClip('🐾 Стоит, дышит', 'idle', IDLE_DEFS); mkClip('🌿 Пасётся', 'graze', GRAZE_DEFS);
      mkClip('🚶 Шаг', 'walk', GAIT_DEFS, true); mkClip('🏃 Рысь', 'trot', GAIT_DEFS, true); mkClip('🐎 Галоп', 'gallop', GAIT_DEFS, true);
      const mp = sec('✋ Ручная поза', 'pose', animMode === 'pose', [{ t: '▶ Включить позу', fn: () => setMode('pose') }, { t: '↺ Сброс', fn: () => { manualPose = Core.defaultManualPose(); if (animMode !== 'pose') setMode('pose'); else { repose(false); renderInspector('anim'); } } }]);
      mp.append(el('div', 'me-hint', 'Лапы остаются на земле (IK): можно присесть, наклонить корпус, поднять одну лапу, повернуть голову — для скриншота или экспорта OBJ.'));
      SL(mp, manualPose, MANUAL_DEFS, { pose: true, onInput: () => { if (animMode !== 'pose') setMode('pose'); } });

    // =============== ЭКСПОРТ ===============
    } else if (tab === 'code') {
      const jbSec = sec('Рецепт (JSON)', 'json', true);
      jbSec.append(el('div', 'me-hint', 'Можно отредактировать JSON вручную и нажать «Применить» или скачать файл рецепта.'));
      const jb = el('textarea', 'me-code json'); jb.id = 'me-json-box'; jbSec.append(jb);
      const jBtns = el('div', 'me-row'); jBtns.style.cssText = 'margin-top:6px;flex-wrap:wrap';
      jBtns.append(
        button('✔ Применить JSON', '', () => {
          try {
            let t = jb.value.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').trim();
            const a = t.indexOf('{'), z = t.lastIndexOf('}'); if (a < 0 || z <= a) throw new Error('Не найден JSON-объект');
            loadRecipe(JSON.parse(t.substring(a, z + 1)), { mode: 'new' }); showToast('✓ Рецепт загружен');
          } catch (e) { showToast('⚠ ' + e.message); }
        }),
        button('📋 Копировать', 'sec sm', () => { const text = JSON.stringify(cleanRecipe(R), null, 1); (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => showToast('✓ JSON скопирован'), () => { jb.select(); document.execCommand('copy'); showToast('✓ JSON скопирован'); }); }),
        button('⬇ .json', 'sec sm', () => download(safeName(R) + '.json', JSON.stringify(cleanRecipe(R), null, 1), 'application/json')));
      jbSec.append(jBtns);
      const jsSec = sec('Автономный JS-код', 'js', false);
      jsSec.append(el('div', 'me-hint', 'Меш: 9 float на вершину (pos3 nrm3 rgb3). Экспортируемый JS содержит то же ядро (геометрия, скиннинг до 4 костей, походки, IK), что и превью.'));
      const jsBtns = el('div', 'me-row'); jsBtns.style.marginBottom = '6px';
      jsBtns.append(button('📋 Копировать JS', '', () => { const t = generateJsCode(R); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => showToast('✓ JS скопирован'), () => { const x = editorWin.querySelector('#me-code-box'); x.select(); document.execCommand('copy'); showToast('✓ JS скопирован'); }); }),
        button('⬇ .js', 'sec sm', () => download(safeName(R) + '.js', generateJsCode(R), 'text/javascript')));
      const cb = el('textarea', 'me-code'); cb.id = 'me-code-box'; cb.readOnly = true; jsSec.append(jsBtns, cb);

      const objSec = sec('OBJ (с цветами вершин)', 'obj', false), oRow = el('div', 'me-row');
      const oSel = el('select'); oSel.innerHTML = '<option value="cur">Текущая поза / кадр</option>' + MODES.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('');
      const scInp = el('input'); scInp.type = 'number'; scInp.className = 'me-num'; scInp.value = objScale; scInp.step = 0.1; scInp.title = 'Масштаб (1 = единица модели, size/body.len м)';
      scInp.onchange = () => { objScale = +scInp.value || 1; };
      oRow.append(el('label', null, 'Поза / масштаб'), oSel, scInp);
      objSec.append(oRow, button('⬇ Скачать OBJ', '', () => { const md = oSel.value === 'cur' ? animMode : oSel.value; download(safeName(R) + '.obj', generateObj(R, objScale, md, md === animMode ? animT : 0, manualPose), 'text/plain'); }));

      const bkSec = sec('Запекание анимации (кадры для шейдера)', 'bake', false);
      bkSec.append(el('div', 'me-hint', 'Топология вершин одинакова во всех кадрах. Для походок длительность по умолчанию — ровно один цикл (бесшовная петля).'));
      const bk = { clip: ['walk', 'trot', 'gallop', 'idle', 'graze'].includes(animMode) ? animMode : 'trot', frames: 16, lod: 1, dur: 0 };
      bkSec.append(sel('Клип', bk, 'clip', MODES.filter(m => m[0] !== 'rest' && m[0] !== 'pose')), S('Кадров', bk, 'frames', 4, 48, 1, { pose: true }), S('LOD', bk, 'lod', 0, 2, 1, { pose: true }), S('Длительность, с (0 — период клипа)', bk, 'dur', 0, 12, 0.1, { pose: true }),
        button('⬇ Скачать bake.json', '', () => download(safeName(R) + '_' + bk.clip + '_bake.json', bakeToJson(R, bk.clip, bk.frames, bk.lod, bk.dur || 0), 'application/json')));
      const mySec = sec('Мои сохранённые шаблоны', 'mine', true), custom = loadCustom(), cKeys = Object.keys(custom);
      if (!cKeys.length) mySec.append(el('div', 'me-hint', 'Пока нет сохранённых зверей. Кнопка «💾 Шаблон» вверху сохраняет текущего зверя в браузере.'));
      cKeys.forEach(k => {
        const row = el('div', 'me-row'), lbl = el('label', null, custom[k].name || k); lbl.style.flex = '1';
        row.append(lbl, button('Загрузить', 'sec sm', () => loadRecipe(custom[k], { mode: 'custom', key: k })),
          button('✕', 'danger sm', () => { if (!confirm('Удалить шаблон «' + (custom[k].name || k) + '»?')) return; const c = loadCustom(); delete c[k]; saveCustom(c); refreshPresets(); renderInspector('code'); }));
        mySec.append(row);
      });
      syncCodeBoxes(true);
    }
    pane.scrollTop = keepScroll;
  }
  function syncCodeBoxes(force) {
    if (!editorWin || activeTab !== 'code') return;
    const cb = editorWin.querySelector('#me-code-box'), jb = editorWin.querySelector('#me-json-box');
    if (cb && (force || !cb.value)) cb.value = generateJsCode(currentRecipe);
    if (jb && (force || document.activeElement !== jb)) jb.value = JSON.stringify(cleanRecipe(currentRecipe), null, 1);
  }

  // ===========================================================================
  // 9. ГЛАВНОЕ ОКНО И ПУБЛИЧНОЕ API
  // ===========================================================================
  function setMode(m) {
    animMode = m;
    const s = editorWin && editorWin.querySelector('#me-mode'); if (s) s.value = m;
    playing = !(m === 'rest' || m === 'pose');
    const per = model ? Core.clipPeriod(model, (m === 'rest' || m === 'pose') ? 'idle' : m) : 8;
    const ts = editorWin && editorWin.querySelector('#me-time');
    if (ts) { ts.max = per; ts.value = (animT % per).toFixed(3); }
    updatePlayBtn(); repose(false);
    if (activeTab === 'anim') renderInspector('anim');
  }
  function updatePlayBtn() { const b = editorWin && editorWin.querySelector('#me-play'); if (b) b.textContent = playing ? '⏸' : '▶'; }
  function showToast(text) {
    if (!editorWin) return;
    const t = editorWin.querySelector('#me-toast'); if (!t) return;
    t.textContent = text; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 2400);
  }
  const getCatalog = () => { const S3 = window.WM && window.WM.slice3d; return (S3 && S3.getRawActiveMammalCatalog) ? S3.getRawActiveMammalCatalog() : []; };
  function refreshPresets() {
    const s = editorWin && editorWin.querySelector('#me-preset'); if (!s) return;
    s.innerHTML = '';
    const addGrp = (label, items) => {
      if (!items.length) return;
      const g = document.createElement('optgroup'); g.label = label;
      items.forEach(([val, txt]) => { const o = document.createElement('option'); o.value = val; o.textContent = txt; g.append(o); });
      s.append(g);
    };
    addGrp('🐺 Звери на карте (в сцене)', getCatalog().map((b, i) => ['slot:' + i, `#${i + 1}. ${b.name || 'Зверь'}`]));
    addGrp('📦 Заготовки зверей', PRESET_ORDER.map(k => ['def:' + k, PRESETS[k]().name]));
    const c = loadCustom();
    addGrp('💾 Мои сохранённые', Object.keys(c).map(k => ['cust:' + k, c[k].name || k]));
    updateActionBar();
  }
  function updateActionBar() {
    if (!editorWin) return;
    const badge = editorWin.querySelector('#me-source-badge'), upd = editorWin.querySelector('#me-act-update'), sel = editorWin.querySelector('#me-preset');
    const onSlot = currentTarget.mode === 'slot' && currentTarget.slot != null, name = currentRecipe.name || 'Зверь';
    if (badge) {
      badge.className = 'me-source-badge ' + (onSlot ? 'on-map' : 'not-on-map');
      badge.innerHTML = onSlot ? `🟢 Слот #${currentTarget.slot + 1}` : '📦 Шаблон';
      badge.title = onSlot ? `Привязан к карте: слот #${currentTarget.slot + 1} (${name})` : `Заготовка «${name}» (не на карте)`;
    }
    if (upd) { upd.disabled = !onSlot; upd.innerHTML = onSlot ? `💾 Обновить слот #${currentTarget.slot + 1}` : '💾 Обновить слот'; }
    if (sel) {
      const v = onSlot ? 'slot:' + currentTarget.slot : currentTarget.mode === 'template' ? 'def:' + currentTarget.key : currentTarget.mode === 'custom' ? 'cust:' + currentTarget.key : '';
      if (v && [...sel.options].some(o => o.value === v)) sel.value = v;
      else if (sel.options.length && !v) { const opt = document.createElement('option'); opt.value = ''; opt.textContent = '✨ ' + name; sel.prepend(opt); sel.value = ''; }
    }
  }
  function applyToHost(kind) {
    const rec = cleanRecipe(currentRecipe), S3 = (window.WM && window.WM.slice3d) || {};
    let done = false;
    if (kind === 'update') {
      if (currentTarget.mode === 'slot' && currentTarget.slot != null) {
        if (S3.updateMammalSlot) { S3.updateMammalSlot(currentTarget.slot, rec); done = true; }
        else if (typeof opts.onApply === 'function') { opts.onApply(rec, { mode: 'update', slot: currentTarget.slot }); done = true; }
      }
    } else if (S3.addNewMammal) {
      S3.addNewMammal(rec); done = true;
      if (S3.getRawActiveMammalCatalog) { const n = S3.getRawActiveMammalCatalog().length; if (n > 0) currentTarget = { mode: 'slot', slot: n - 1 }; }
    } else if (typeof opts.onApply === 'function') { opts.onApply(rec, { mode: 'add' }); done = true; }
    try { window.dispatchEvent(new CustomEvent('wm:mammal-apply', { detail: { recipe: rec, mode: kind, slot: currentTarget.slot } })); } catch (e) { }
    if (done) showToast(kind === 'update' ? '✓ Зверь обновлён на карте' : '✓ Зверь добавлен на карту');
    else { download(safeName(currentRecipe) + '.json', JSON.stringify(rec, null, 1), 'application/json'); showToast('Приёмник не подключён — скачан JSON'); }
    refreshPresets(); updateActionBar();
  }
  function launchRun() {
    const rec = cleanRecipe(currentRecipe);
    hasSessionRecipe = true;
    const S3 = window.WM && window.WM.slice3d;
    closeEditor(); // освобождаем WebGL2-контекст редактора перед запуском
    if (S3 && S3.isOpen && S3.isOpen() && !S3.isMinimized() && typeof S3.startMammalRun === 'function') { S3.startMammalRun(rec); return; }
    if (WM.mammalRun && typeof WM.mammalRun.start === 'function') WM.mammalRun.start({ recipe: rec });
    else alert('Модуль бега (WM.slice3d.startMammalRun или WM.mammalRun.start) не подключён');
  }
  function closeEditor() {
    clearTimeout(notifyTimer);
    cancelAnimationFrame(animId); autoRotate = false;
    if (!editorWin) return;
    if (onKey) window.removeEventListener('keydown', onKey);
    if (resizeObs) resizeObs.disconnect();
    try {
      if (gl) {
        [vao, hVao, gVao].forEach(v => v && gl.deleteVertexArray(v));
        [vbo, hVbo, gVbo].forEach(b => b && gl.deleteBuffer(b));
        [prog, hProg, gProg].forEach(p => p && gl.deleteProgram(p));
        const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext();
      }
    } catch (e) { }
    gl = null; vao = vbo = hVao = hVbo = gVao = gVbo = prog = hProg = gProg = null;
    onKey = null; resizeObs = null; model = null; outBuf = null; vboData = null; vboCap = 0;
    history = currentRecipe ? [JSON.stringify(currentRecipe)] : []; historyIdx = 0;
    editorWin.remove(); editorWin = null;
    const cb = opts.onClose; opts = {};
    try { if (cb) cb(); } catch (e) { console.error(e); }
  }

  function openEditor(startRecipe, options) {
    options = options || {};
    if (editorWin) {
      if (startRecipe && typeof startRecipe === 'object') { opts = options; loadRecipe(startRecipe, options.slot != null ? { mode: 'slot', slot: options.slot } : { mode: 'new' }); }
      return;
    }
    opts = options;
    if (!document.getElementById('me-style')) { const s = document.createElement('style'); s.id = 'me-style'; s.textContent = CSS; document.head.append(s); }
    editorWin = document.createElement('div'); editorWin.className = 'me-modal';
    editorWin.innerHTML = `
      <div class="me-head">
        <div class="me-head-left"><b>🐺 Конструктор зверей</b><span class="me-source-badge not-on-map" id="me-source-badge"></span></div>
        <div class="me-head-center">
          <select id="me-preset" class="me-btn sec sm" title="Выбор зверя"></select>
          <button class="me-btn sec sm" id="me-new" title="Новый зверь с чистого листа">＋</button>
          <div style="width:1px;height:16px;background:#30363d;margin:0 2px"></div>
          <button class="me-btn sm" id="me-run-btn" title="Запустить бег этим зверем">🐾 Бег</button>
          <button class="me-btn sm" id="me-act-update" title="Обновить слот на карте">💾 Обновить слот</button>
          <button class="me-btn sec sm" id="me-act-add" title="Добавить на карту как нового">➕ На карту</button>
          <button class="me-btn sec sm" id="me-save" title="Сохранить в шаблоны браузера">💾 Шаблон</button>
        </div>
        <div class="me-head-right">
          <button class="me-btn sec sm" id="me-undo" title="Отменить (Ctrl+Z)" disabled>↶</button>
          <button class="me-btn sec sm" id="me-redo" title="Повторить (Ctrl+Y)" disabled>↷</button>
          <div style="width:1px;height:16px;background:#30363d;margin:0 2px"></div>
          <button class="me-btn sec sm act" id="me-hl" title="Подсвечивать редактируемую часть">🔆</button>
          <button class="me-btn sec sm act" id="me-grid" title="Сетка земли и направление «вперёд»">📐</button>
          <button class="me-btn sec sm" id="me-toon" title="Тун-шейдинг в превью">🎨</button>
          <button class="me-btn sec sm" id="me-wire" title="Каркас">Каркас</button>
          <button class="me-btn sec sm" id="me-lod" title="Уровень детализации">LOD: 0</button>
          <button class="me-btn danger sm" id="me-close" title="Закрыть (Esc)">✕</button>
        </div>
      </div>
      <div class="me-body">
        <div class="me-viewport">
          <canvas id="me-canvas"></canvas>
          <div class="me-toast" id="me-toast"></div>
          <div class="me-badge" id="me-stats">...</div>
          <div class="me-cam">
            <button class="me-btn sec sm" id="cam-front">Перед</button><button class="me-btn sec sm" id="cam-side">Бок</button><button class="me-btn sec sm" id="cam-top">Верх</button><button class="me-btn sec sm" id="cam-34">3/4</button>
            <button class="me-btn sec sm" id="me-focus" title="Показать всё (F)">🎯</button><button class="me-btn sec sm" id="me-auto" title="Вращение">⟳</button><button class="me-btn sec sm" id="me-png" title="Скриншот PNG">📷</button>
          </div>
          <div class="me-bar">
            <h5>🎬 Поза, походка, рельеф</h5>
            <div class="me-row"><label>Режим</label><select id="me-mode" style="font-size:11px;padding:2px 4px">${MODES.map(m => `<option value="${m[0]}">${m[1]}</option>`).join('')}</select><button class="me-btn sec sm" id="me-play" title="Пуск / пауза (Пробел)">⏸</button></div>
            <div class="me-row"><label>Время</label><input type="range" id="me-time" min="0" max="8" step="0.005" value="0"><span class="me-val" id="me-time-v" style="flex:0 0 46px">0.00 с</span></div>
            <div class="me-row"><label>Скорость</label><input type="range" id="me-speed" min="0.1" max="2.5" step="0.05" value="1"><span class="me-val" id="me-speed-v" style="flex:0 0 46px">1.0×</span></div>
            <div class="me-row"><label>Склон: тангаж</label><input type="range" id="me-slp" min="-30" max="30" step="1" value="0"><span class="me-val" id="me-slp-v" style="flex:0 0 46px">0°</span></div>
            <div class="me-row"><label>Склон: крен</label><input type="range" id="me-slr" min="-25" max="25" step="1" value="0"><span class="me-val" id="me-slr-v" style="flex:0 0 46px">0°</span></div>
            <div class="me-row"><label style="flex:1;color:#79c0ff;font-family:monospace;font-size:11px" id="me-gait"></label></div>
            <div class="me-row"><label style="flex:1"><input type="checkbox" id="me-tread" checked style="vertical-align:middle;margin-right:4px">Дорожка (земля бежит)</label><label style="flex:1"><input type="checkbox" id="me-autopose" checked style="vertical-align:middle;margin-right:4px">Авто-поза</label></div>
          </div>
        </div>
        <div class="me-side">
          <div class="me-tabs">
            <div class="me-tab act" data-t="body">Туловище</div><div class="me-tab" data-t="head">Шея и голова</div><div class="me-tab" data-t="extras">Уши и рога</div><div class="me-tab" data-t="tail">Хвост</div>
            <div class="me-tab" data-t="legs">Лапы</div><div class="me-tab" data-t="fur">Шерсть и грива</div><div class="me-tab" data-t="anim">Анимация</div><div class="me-tab" data-t="code">Экспорт</div>
          </div>
          <div class="me-content" id="me-pane"></div>
        </div>
      </div>`;
    document.body.append(editorWin);
    activeTab = 'body';
    const $ = s => editorWin.querySelector(s);

    if (startRecipe && typeof startRecipe === 'object') {
      currentRecipe = ensureRecipe(clone(startRecipe));
      currentTarget = options.slot != null ? { mode: 'slot', slot: options.slot } : { mode: 'new' };
      hasSessionRecipe = true;
    } else if (!hasSessionRecipe) {
      const cat = getCatalog();
      if (cat.length) { currentRecipe = ensureRecipe(clone(cat[0])); currentTarget = { mode: 'slot', slot: 0 }; }
      else { currentRecipe = ensureRecipe(PRESETS.wolf()); currentTarget = { mode: 'template', key: 'wolf' }; }
    }
    manualPose = Core.defaultManualPose();
    history = [JSON.stringify(currentRecipe)]; historyIdx = 0;
    animMode = options.clip || 'idle';
    playing = animMode !== 'rest' && animMode !== 'pose';
    animT = 0; animSpeed = 1; autoPose = true; highlightPart = true; slopeP = 0; slopeR = 0;
    refreshPresets();

    $('#me-preset').onchange = e => {
      const v = e.target.value; if (!v) return;
      if (v.startsWith('slot:')) { const i = parseInt(v.slice(5), 10), cat = getCatalog(); if (cat[i]) loadRecipe(cat[i], { mode: 'slot', slot: i }); }
      else if (v.startsWith('def:')) { const k = v.slice(4); if (PRESETS[k]) loadRecipe(PRESETS[k](), { mode: 'template', key: k }); }
      else if (v.startsWith('cust:')) { const k = v.slice(5), c = loadCustom()[k]; if (c) loadRecipe(c, { mode: 'custom', key: k }); }
    };
    $('#me-new').onclick = () => loadRecipe(Object.assign(Core.clone(Core.DEFAULT), { name: 'Новый зверь' }), { mode: 'new' });
    $('#me-run-btn').onclick = launchRun;
    $('#me-act-update').onclick = () => applyToHost('update');
    $('#me-act-add').onclick = () => applyToHost('add');
    $('#me-save').onclick = () => {
      const name = prompt('Название шаблона:', currentRecipe.name || 'Мой зверь'); if (!name) return;
      currentRecipe.name = name;
      const key = 'custom_' + Date.now(), c = loadCustom(); c[key] = cleanRecipe(currentRecipe);
      saveCustom(c); currentTarget = { mode: 'custom', key };
      showToast('✓ Сохранено в шаблоны'); refreshPresets(); renderInspector(activeTab);
    };
    $('#me-undo').onclick = undo; $('#me-redo').onclick = redo;
    $('#me-hl').onclick = e => { highlightPart = !highlightPart; e.currentTarget.classList.toggle('act', highlightPart); renderFrame(); };
    $('#me-grid').onclick = e => { showGrid = !showGrid; e.currentTarget.classList.toggle('act', showGrid); renderFrame(); };
    $('#me-toon').onclick = e => { toon = !toon; e.currentTarget.classList.toggle('act', toon); renderFrame(); };
    $('#me-wire').onclick = e => { isWire = !isWire; e.currentTarget.classList.toggle('act', isWire); repose(false); };
    $('#me-lod').onclick = e => { curLOD = (curLOD + 1) % 3; e.currentTarget.textContent = 'LOD: ' + curLOD; updateMesh(); };
    $('#me-close').onclick = closeEditor;
    const view = (yaw, pitch) => { camYaw = yaw; camPitch = pitch; renderFrame(); };
    $('#cam-front').onclick = () => view(0, 0.05); $('#cam-side').onclick = () => view(Math.PI / 2, 0.05); $('#cam-top').onclick = () => view(0, 1.5); $('#cam-34').onclick = () => view(0.85, 0.22);
    $('#me-focus').onclick = frameCamera;
    $('#me-auto').onclick = e => { autoRotate = !autoRotate; e.currentTarget.classList.toggle('act', autoRotate); renderFrame(); };
    $('#me-png').onclick = () => { renderFrame(); const a = document.createElement('a'); a.href = gl.canvas.toDataURL('image/png'); a.download = safeName(currentRecipe) + '.png'; document.body.append(a); a.click(); a.remove(); };
    const togglePlay = () => { if (animMode === 'rest' || animMode === 'pose') return; playing = !playing; updatePlayBtn(); };
    $('#me-mode').onchange = e => setMode(e.target.value);
    $('#me-play').onclick = togglePlay;
    $('#me-time').oninput = e => { playing = false; updatePlayBtn(); animT = +e.target.value; $('#me-time-v').textContent = animT.toFixed(2) + ' с'; repose(false); };
    $('#me-speed').oninput = e => { animSpeed = +e.target.value; $('#me-speed-v').textContent = animSpeed.toFixed(1) + '×'; };
    $('#me-slp').oninput = e => { slopeP = +e.target.value; $('#me-slp-v').textContent = slopeP + '°'; repose(false); };
    $('#me-slr').oninput = e => { slopeR = +e.target.value; $('#me-slr-v').textContent = slopeR + '°'; repose(false); };
    $('#me-tread').onchange = e => { treadmill = e.target.checked; renderFrame(); };
    $('#me-autopose').onchange = e => { autoPose = e.target.checked; };

    const tabs = editorWin.querySelectorAll('.me-tab');
    tabs.forEach(t => t.onclick = () => {
      tabs.forEach(x => x.classList.remove('act')); t.classList.add('act');
      activeTab = t.dataset.t;
      if (autoPose && TAB_POSE[activeTab]) {
        setMode(TAB_POSE[activeTab]);
        const cv = TAB_CAM[activeTab]; if (cv) { camYaw = cv[0]; camPitch = cv[1]; renderFrame(); }
      } else if (activeTab === 'anim' && animMode === 'rest') setMode('idle');
      else renderFrame();
      renderInspector(activeTab);
    });

    const cv = $('#me-canvas');
    if (!initGL(cv)) { cv.replaceWith(el('div', null, '<p style="padding:20px;color:#f85149">WebGL2 недоступен</p>')); return; }
    let dragMode = 0, lx = 0, ly = 0;
    cv.oncontextmenu = e => e.preventDefault();
    cv.onpointerdown = e => { dragMode = (e.button === 2 || e.shiftKey) ? 2 : 1; lx = e.clientX; ly = e.clientY; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = e => {
      if (!dragMode) return;
      const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
      if (dragMode === 1) { camYaw -= dx * 0.008; camPitch = Math.max(-0.3, Math.min(1.55, camPitch + dy * 0.008)); }
      else { const sp = camDist * 0.0018; camTarget[0] -= Math.cos(camYaw) * dx * sp; camTarget[2] += Math.sin(camYaw) * dx * sp; camTarget[1] += dy * sp; }
      renderFrame();
    };
    cv.onpointerup = cv.onpointercancel = () => { dragMode = 0; };
    cv.onwheel = e => { e.preventDefault(); camDist = Math.max(0.3, Math.min(30, camDist * (e.deltaY > 0 ? 1.08 : 0.92))); renderFrame(); };
    onKey = e => {
      if (!editorWin) return;
      const tg = e.target && e.target.tagName; if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return;
      if (e.ctrlKey && (e.code === 'KeyZ' || e.key === 'z' || e.key === 'я')) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (e.ctrlKey && (e.code === 'KeyY' || e.key === 'y' || e.key === 'н')) { e.preventDefault(); redo(); }
      else if (e.code === 'KeyF' || e.key === 'f' || e.key === 'а') frameCamera();
      else if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'Escape') closeEditor();
    };
    window.addEventListener('keydown', onKey);
    if (window.ResizeObserver) { resizeObs = new ResizeObserver(() => renderFrame()); resizeObs.observe($('.me-viewport')); }
    $('#me-mode').value = animMode;
    updatePlayBtn(); renderInspector('body'); frameSoon(); rebuildNow(); updateUndoRedoBtns(); updateActionBar();
    $('#me-time').max = Core.clipPeriod(model, (animMode === 'rest' || animMode === 'pose') ? 'idle' : animMode);
    lastT = performance.now(); animId = requestAnimationFrame(animLoop);
  }

  // Публичное API
  const api = {
    open: openEditor, close: closeEditor, core: Core, presets: PRESETS, presetOrder: PRESET_ORDER,
    typeLibrary: TYPE_LIB, createMammalCore, recipeToMeshData, generateJsCode, generateObj, bakeToJson,
    cleanRecipe, download, getRecipe: () => cleanRecipe(currentRecipe || ensureRecipe(PRESETS.wolf()))
  };
  WM.mammalEditor = api;
  WM.slice3d = WM.slice3d || {};
  WM.slice3d.openMammalEditor = openEditor;
  WM.slice3d.mammalRecipeToMeshData = recipeToMeshData;

})();