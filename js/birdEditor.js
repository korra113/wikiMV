/**
Начало варианта 2
 */
(function () {
  'use strict';
  const WM = window.WM = window.WM || {};

  // ===========================================================================
  // 1. BIRD CORE — ЧИСТАЯ ГЕОМЕТРИЯ И АНИМАЦИЯ (без DOM/GL). toString() этой функции уходит в экспорт.
  // ===========================================================================
   function createBirdCore() {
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
    const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    const clone = o => JSON.parse(JSON.stringify(o));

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

    // ---------- глубокое слияние с дефолтами ----------
    function dmerge(base, over) {
      if (over === undefined || over === null) return clone(base);
      if (Array.isArray(base) || typeof base !== 'object' || base === null) return clone(over);
      const out = {};
      for (const k in base) out[k] = (over && k in over) ? dmerge(base[k], over[k]) : clone(base[k]);
      for (const k in over) if (!(k in base)) out[k] = clone(over[k]);
      return out;
    }

    // ---------- рецепт по умолчанию (универсальная певчая птица) ----------
    const DEFAULT = {
      name: 'Птица', size: 0.16,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1.0, featherDetail: 2 },
      body: {
        type: 'songbird', len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 18, square: 2.0, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0.0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0.0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: '#7a5a3a', mid: '#a88a68', bot: '#e8dcc4', a: 0.34, b: 0.62, soft: 0.14,
          layers: [],
          pattern: { type: 'none', col: '#3a2a1a', scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: 'short', len: 0.2, segs: 3, a0: 55, a1: 30, s: 0, thick0: 0.12, thick1: 0.09, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: '#7a5a3a', mid: '#a88a68', bot: '#e8dcc4', a: 0.36, b: 0.64, soft: 0.14, layers: [], pattern: { type: 'none', col: '#3a2a1a', scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: 'round', size: 0.13, len: 1, w: 1, h: 1,
        forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2.0, offsetZ: 0.3, offsetY: 0, beakFit: 0.9,
        pitch: -6, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0.0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: '#150f08', ring: '#e9e2d0', ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: '#7a5a3a', col2: '#7a5a3a' },
        colors: { top: '#7a5a3a', mid: '#a88a68', bot: '#e8dcc4', a: 0.36, b: 0.62, soft: 0.12, layers: [], pattern: { type: 'none', col: '#3a2a1a', scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      beak: {
        type: 'cone', len: 0.1, depth: 0.075, w: 0.055, curve: 0.05, hook: 0, taper: 0.75, angle: 0, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: '#8c7a5a', upperTip: '#3a3228', lower: '#a69378', lowerTip: '#3a3228', cere: '#d9b13a', cereSize: 0, tipSize: 0.5 }
      },
      tail: {
        type: 'square', len: 0.55, w: 0.08, count: 8, fan: 16, pitch: -4, shape: 0, tip: 0.2, droop: 0.06, root: 0.06,
        covert: 0.3, covertW: 1.0, attach: 0.06,
        colors: { base: '#6b4e30', mid: '#6b4e30', tip: '#4a3622', tipSize: 0.0, under: '#bdb09a', bars: 0, barCol: '#2c2218', layers: [] }
      },
      wings: {
        type: 'round', span: 0.55, arm: 0.3, fore: 0.32, sweep0: -8, sweep1: 4, sweep2: 24, dihedral: 4, chord: 0.36, primLen: 0.34, primCount: 9, secCount: 8, tertials: 3,
        pointed: 0.3, splay: 6, droop: 0.12, covertRows: 3, pos: 0.64, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: {
          covert: '#7a5a3a', greater: '#6a4b2e', secondary: '#5e4328', primary: '#4e3822', tip: '#3a2a1a', tipSize: 0.12,
          under: '#cfc5b0', shoulder: '#c9a03a', shoulderOn: false, shoulderSize: 0.35, bar: '#e8dcc4', barOn: false, speculum: '#3b6fd0', specOn: false, specSize: 0.5,
          layers: []
        }
      },
      legs: { on: true, type: 'short', len: 0.22, thick: 0.02, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: '#a8826a', claw: '#2a2018' },
      plumage: {
        on: false, type: 'fluffy', zone: 'all',
        u0: 0.10, u1: 0.90, v0: 0.0, v1: 1.0,
        count: 48, seed: 1,
        len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14,
        lift: 18, liftVar: 0.3, spread: 14, embed: 0.008,
        lenBack: 1.25, lenSide: 1.0, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75,
        sizeVar: 0.2, widScale: 0.65,
        flutter: 1.0, wave: 1.0, puff: 0.0, flex: 1.0,
        colors: {
          bodyMix: 0.75, base: '#7a5a3a', tip: '#e8dcc4', tipSize: 0.25,
          under: '#cfc5b0', bars: 0, barCol: '#2c2218', shade: 0.14
        }
      },
      legPlumage: {
        on: false, type: 'fluffy',
        followLeg: true,
        count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1,
        len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16,
        flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15,
        flutter: 0.9, flex: 0.85, puff: 0.0,
        colors: {
          bodyMix: 0.65, base: '#7a5a3a', tip: '#e8dcc4', tipSize: 0.22,
          under: '#cfc5b0', bars: 0, barCol: '#2c2218', shade: 0.12
        }
      },
      anim: {
        speed: 1,
        perch: {
          speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18,
          chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0,
          fold: 1, roll: -78, shSweep: 66, elFold: -164, wrFold: 164,
          wingPitch: 0, wingTuck: 8,
          elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012
        },
        fly: {
          speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10,
          burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1
        },
        glide: {
          speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1,
          tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1
        }
      }
    };

    const normLayer = L => Object.assign({ shape: 'ellipse', u0: 0.3, u1: 0.6, v0: 0.4, v1: 0.9, col: '#ffffff', soft: 0.06, speck: 0, on: true, face: 'top' }, L || {});

    function normSurfaceColors(c, defC, rawC) {
      rawC = rawC || {};
      if (rawC.bottom != null && rawC.bot == null) c.bot = rawC.bottom;
      if (rawC.mid == null && rawC.top != null && (rawC.bot != null || rawC.bottom != null)) c.mid = c.top;
      if (rawC.split != null && rawC.a == null && rawC.b == null) {
        const sf = c.soft || 0.14;
        c.a = clamp(rawC.split - sf * 0.4, 0, 1);
        c.b = clamp(rawC.split + sf * 0.4, 0, 1);
      }
      const rawLayers = rawC.layers || [];
      const legacyPatches = (!rawLayers.length && Array.isArray(rawC.patches)) ? rawC.patches.map(p => ({
        name: p.name || 'Акцент',
        shape: 'ellipse',
        u0: clamp((p.u != null ? p.u : 0.5) - (p.ru || 0.2), 0, 1),
        u1: clamp((p.u != null ? p.u : 0.5) + (p.ru || 0.2), 0, 1),
        v0: clamp((p.v != null ? p.v : 0.5) - (p.rv || 0.2), 0, 1),
        v1: clamp((p.v != null ? p.v : 0.5) + (p.rv || 0.2), 0, 1),
        col: p.col || '#ffffff',
        soft: clamp((p.soft != null ? p.soft : 0.5) * Math.min(p.ru || 0.2, p.rv || 0.2, 0.35), 0.01, 0.35),
        speck: 0,
        on: p.on !== false,
        face: 'top'
      })) : [];
      c.layers = (rawLayers.length ? rawLayers : legacyPatches).map(normLayer);
      delete c.patches;
      delete c.bottom;
      delete c.split;
      return c;
    }

    function prepare(recipe) {
      const rec = recipe || {};
      const R = dmerge(DEFAULT, rec);
      // совместимость со старым корнем eye, если вдруг остался
      if (rec.eye && (!rec.head || !rec.head.eye)) R.head.eye = dmerge(R.head.eye, rec.eye);
      delete R.eye;
      ['body', 'neck', 'head'].forEach(k => {
        R[k].colors = normSurfaceColors(dmerge(DEFAULT[k].colors, (rec[k] && rec[k].colors) || {}), DEFAULT[k].colors, (rec[k] && rec[k].colors) || {});
      });
      R.body.stations = (rec.body && rec.body.stations) ? clone(rec.body.stations) : clone(DEFAULT.body.stations);
      R.head.stations = (rec.head && rec.head.stations) ? clone(rec.head.stations) : clone(DEFAULT.head.stations);
      R.tail.colors.layers = ((rec.tail && rec.tail.colors && rec.tail.colors.layers) || []).map(normLayer);
      R.wings.colors.layers = ((rec.wings && rec.wings.colors && rec.wings.colors.layers) || []).map(normLayer);
      return R;
    }

    // ---------- слои-акценты (эллипс / полоса с прилипанием к краю + крапчатость) ----------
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

    function applyLayers(col, layers, u, v, face) {
      if (!layers || !layers.length) return col;
      for (let i = 0; i < layers.length; i++) {
        const L = layers[i];
        if (L.on === false) continue;
        if (face && L.face && L.face !== 'both' && L.face !== face) continue;
        const m = layerMask(L, u, v);
        if (m > 0.003) col = mixc(col, hexc(L.col), m);
      }
      return col;
    }

    // ---------- окраска поверхности (u вдоль части, v вокруг: 0 = верх, 1 = низ) ----------
    function paintSurface(c, u, v) {
      const s = Math.max(0.01, c.soft || 0.12);
      const a = c.a != null ? c.a : 0.34, b = c.b != null ? c.b : 0.62;
      let col = hexc(c.top);
      col = mixc(col, hexc(c.mid || c.top), sstep(a - s, a + s, v));
      col = mixc(col, hexc(c.bot || c.bottom || '#e8dcc4'), sstep(b - s, b + s, v));

      const pat = c.pattern;
      if (pat && pat.type && pat.type !== 'none' && pat.amount > 0) {
        let m = 0;
        const sc = Math.max(1, pat.scale);
        if (pat.type === 'bars') m = sstep(1 - pat.amount - 0.06, 1 - pat.amount + 0.06, Math.sin(u * sc * TAU) * 0.5 + 0.5);
        else if (pat.type === 'spots') {
          const cu = u * sc * 2, cv = v * sc * 1.1, iu = Math.floor(cu), iv = Math.floor(cv);
          const d = Math.hypot(cu - iu - 0.5, cv - iv - 0.5);
          m = (hsh(iu, iv) < pat.amount ? 1 : 0) * (1 - sstep(0.16, 0.34, d));
        } else if (pat.type === 'streaks') {
          const cu = u * sc * 2.4, cv = v * sc * 0.9, iu = Math.floor(cu), iv = Math.floor(cv);
          const fu = cu - iu - 0.5, fv = cv - iv - 0.5;
          m = (hsh(iu + 3.1, iv) < pat.amount * 1.4 ? 1 : 0) * (1 - sstep(0.12, 0.3, Math.abs(fv))) * (1 - sstep(0.3, 0.5, Math.abs(fu)));
        }
        m *= sstep((pat.v0 || 0) - 0.06, (pat.v0 || 0) + 0.06, v) * (1 - sstep((pat.v1 == null ? 1 : pat.v1) - 0.06, (pat.v1 == null ? 1 : pat.v1) + 0.06, v));
        if (m > 0) col = mixc(col, hexc(pat.col), m * 0.92);
      }

      return applyLayers(col, c.layers, u, v, 'top');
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

    // =======================================================================
    // СБОРКА МЕША: рецепт -> {P,N,C,B0,B1,W,PART, bones}
    // part: 0 туловище, 1 шея, 2 голова, 3 клюв, 4 крыло, 5 хвост, 6 лапы, 7 глаз, 8 хохолок
    // =======================================================================
    function build(recipeIn, lod) {
      lod = lod | 0;
      const R = prepare(recipeIn);
      const flat = !!R.style.flat, faceCol = !!R.style.faceColor, jit = R.style.jitter || 0;
      const det = clamp(R.style.detail != null ? R.style.detail : 1, 0.2, 1.2);
      const df = det * ([1, 0.68, 0.45][lod] || 1);
      const fd = lod === 2 ? 0 : Math.min(R.style.featherDetail != null ? (R.style.featherDetail | 0) : 2, df < 0.48 ? 0 : df < 0.72 ? 1 : 2);
      const segN = base => Math.max(5, Math.round(base * df));

      const P = [], N = [], C = [], B0 = [], B1 = [], W = [], PART = [];
      const bones = [], bi = {};
      function bone(name, parent, pivot, axis) {
        bi[name] = bones.length;
        bones.push({ name, parent: parent == null ? -1 : (typeof parent === 'number' ? parent : bi[parent]), pivot: pivot.slice(), axis: axis || null });
        return bi[name];
      }
      const V = (p, n, c, b) => ({ p, n, c, b0: b[0], b1: b[1], w: b[2] });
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
        const arr = [[a, na, ca], [b, nb, cb], [c, nc, cc]], pt = part || 0;
        for (let i = 0; i < 3; i++) {
          const v = arr[i][0], n = arr[i][1], col = arr[i][2];
          P.push(v.p[0], v.p[1], v.p[2]); N.push(n[0], n[1], n[2]); C.push(col[0], col[1], col[2]);
          B0.push(v.b0); B1.push(v.b1); W.push(v.w); PART.push(pt);
        }
      }

      // ---------- лофт: эллиптические / суперэллиптические сечения вдоль пути ----------
      function loft(st, o) {
        const n = st.length, seg = o.seg || segN(14), part = o.part || 0, sq = o.square || 2;
        const sideRef = o.side || [1, 0, 0];
        const Xs = [], Ys = [], Ts = [];
        for (let i = 0; i < n; i++) {
          const t = nrm(sub(st[Math.min(i + 1, n - 1)].p, st[Math.max(i - 1, 0)].p));
          let s = sub(sideRef, mul(t, dot(sideRef, t)));
          if (len3(s) < 1e-4) s = sub([0, 1, 0], mul(t, t[1]));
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
            row.push(V(g.pos, nn, o.color(g.u, g.v, i, j), st[i].b));
          }
          VV.push(row);
        }
        for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
          const j1 = (j + 1) % seg;
          tri(VV[i][j], VV[i + 1][j], VV[i][j1], part); tri(VV[i][j1], VV[i + 1][j], VV[i + 1][j1], part);
        }
        const cap = (i, dir) => {
          const c = V(st[i].p.slice(), mul(Ts[i], dir), o.color(G[i][0].u, 0.5, i, 0), st[i].b);
          for (let j = 0; j < seg; j++) {
            const a = VV[i][j], b = VV[i][(j + 1) % seg];
            const a2 = V(a.p, mul(Ts[i], dir), a.c, st[i].b), b2 = V(b.p, mul(Ts[i], dir), b.c, st[i].b);
            tri(c, a2, b2, part);
          }
        };
        if (o.capStart !== false) cap(0, -1);
        if (o.capEnd !== false) cap(n - 1, 1);
      }

      // ---------- перо: плоская двусторонняя лопасть ----------
      const FS = [[0, 0.35, 1], [0, 0.3, 0.7, 1], [0, 0.22, 0.5, 0.78, 0.94, 1]];
      function feather(o) {
        const kLev = Math.min(fd, o.K != null ? o.K : fd);
        const S = FS[kLev];
        const m = S.length;
        const e = lerp(6, 1.25, clamp(o.tip, 0, 1));
        const rootN = o.root != null ? o.root : 0.35;
        const cols = kLev === 0 ? [-1, 1] : [-1, 0, 1];
        const rows = [];
        const droop = o.droop || 0, camber = o.camber != null ? o.camber : 0.12;
        for (let k = 0; k < m; k++) {
          const s = S[k];
          const T = nrm(sub(o.d, mul(o.up, 2 * droop * s)));
          const c = sub(add(o.p0, mul(o.d, o.len * s)), mul(o.up, droop * o.len * s * s));
          let side = cross(o.up, T); side = len3(side) < 1e-5 ? [1, 0, 0] : nrm(side);
          const nn = nrm(cross(T, side));
          const q = s < 0.2 ? lerp(rootN, 1, s / 0.2) : 1;
          const tipw = s <= 0.2 ? 1 : Math.max(0, 1 - Math.pow((s - 0.2) / 0.8, e));
          const hw = o.wid * 0.5 * q * (s === 1 ? 0 : Math.max(tipw, 0.02));
          const row = [];
          for (let ci = 0; ci < cols.length; ci++) {
            const t = cols[ci];
            const pos = add(add(c, mul(side, t * hw)), mul(nn, camber * hw * (1 - Math.abs(t)) * 0.6));
            const nt = nrm(add(nn, mul(side, t * camber * 1.2)));
            row.push({ pos, nt, s, t });
          }
          rows.push(row);
        }
         const bendStart = o.bendStart != null ? o.bendStart : 0.22;
        const bw = r => {
          if (o.bTip == null || r.s <= bendStart) return o.b;
          const t = clamp((r.s - bendStart) / (1 - bendStart), 0, 1);
          // Нулевой наклон у основания и плавный нарастающий изгиб к кончику
          const w = t * t * (1.6 - 0.6 * t);
          return [o.b[0], o.bTip, w];
        };
        const mk = (r, flip) => {
          const c = flip ? o.under(r.s, r.t) : o.col(r.s, r.t);
          return V(add(r.pos, mul(r.nt, flip ? -0.0014 : 0.0014)), flip ? mul(r.nt, -1) : r.nt, c, bw(r));
        };
        const pt = o.part != null ? o.part : 4, nc = cols.length - 1;
        for (let k = 0; k < m - 1; k++) for (let ci = 0; ci < nc; ci++) {
          const a = rows[k][ci], b = rows[k][ci + 1], c = rows[k + 1][ci], d = rows[k + 1][ci + 1];
          tri(mk(a), mk(c), mk(b), pt);
          if (k < m - 2) tri(mk(b), mk(c), mk(d), pt);
          tri(mk(a, 1), mk(b, 1), mk(c, 1), pt);
          if (k < m - 2) tri(mk(b, 1), mk(d, 1), mk(c, 1), pt);
        }
      }

      const featherShade = (seed, s) => (1 + (hsh(seed, 1.7) - 0.5) * 2 * jit * 1.6) * (0.86 + 0.14 * sstep(0.0, 0.35, s));
      const featherCols = (cBase, cTip, tipSize, cUnder, seed, extra, layers, uLayer, vMap) => ({
        col: (s, t) => {
          let c = mixc(cBase, cTip, tipSize > 0 ? sstep(1 - tipSize - 0.06, 1 - tipSize + 0.06, s) : 0);
          if (extra) c = extra(c, s, t);
          if (layers && layers.length) c = applyLayers(c, layers, uLayer, vMap ? vMap(s) : s, 'top');
          return scal(c, featherShade(seed, s));
        },
        under: (s, t) => {
          let c = mixc(cUnder, cTip, tipSize > 0 ? sstep(1 - tipSize * 0.6 - 0.06, 1 - tipSize * 0.6 + 0.06, s) * 0.55 : 0);
          if (layers && layers.length) c = applyLayers(c, layers, uLayer, vMap ? vMap(s) : s, 'under');
          return scal(c, featherShade(seed + 9, s));
        }
      });

      // ======================== ТЕЛО ========================
      const Bd = R.body, L = Bd.len, tilt = Bd.tilt * DEG;
      const Tl = p => rotX(p, -tilt);
      const bodyList = Bd.stations.map(s => {
        const t = s[0];
        let w = s[1] * Bd.w, h = s[2] * Bd.h, dy = s[3];
        const front = sstep(0.45, 0.95, t), rear = 1 - sstep(0.05, 0.55, t);
        w *= 1 + Bd.chest * front + Bd.rear * rear; h *= 1 + Bd.chest * front + Bd.rear * rear;
        dy += -Bd.sag * sstep(0.25, 0.8, t) * 0.1 + Bd.arch * 0.1 * Math.sin(Math.PI * t);
        return [t, w * L, h * L, dy * L];
      });
      const bAt = t => stationAt(bodyList, t);

      const Lg = R.legs;
      const hs = bAt(Lg.t);
      const hipLocal = [Lg.x, hs[3] - hs[2] * 0.82, (Lg.t - 0.5) * L];
      const footH = 0.014;
      const cy = footH + Lg.len - Tl(hipLocal)[1];
      const Cc = [0, cy, 0];
      const toW = p => add(Tl(p), Cc);

      bone('root', null, Cc);
      bone('torso', 'root', Cc);

      {
        const bRings = Math.max(4, Math.round((Bd.rings || 16) * df));
        const bSeg = Math.max(5, Math.round((Bd.seg || 16) * df));
        const ss = sampleList(bodyList, bRings);
        const st = ss.map(s => ({ p: toW([0, s[3], (s[0] - 0.5) * L]), rx: Math.max(0.004, s[1]), ry: Math.max(0.004, s[2]), b: [bi.torso, bi.torso, 0], u: clamp(s[0], 0, 1) }));
        loft(st, { seg: bSeg, square: Bd.square || 2, part: 0, color: (u, v) => paintSurface(Bd.colors, u, v) });
      }

      // ======================== ОПЕРЕНИЕ ТУЛОВИЩА ========================
      const Pl = R.plumage;
      if (Pl && Pl.on && Pl.count > 0) {
        const ZONES = {
          all: [0.10, 0.90, 0.0, 1.0],
          back: [0.10, 0.88, 0.0, 0.36],
          chest: [0.50, 0.94, 0.56, 1.0],
          belly: [0.12, 0.92, 0.56, 1.0],
          flanks: [0.16, 0.86, 0.30, 0.72]
        };
        const zr = ZONES[Pl.zone] || [clamp(Pl.u0, 0.02, 0.98), clamp(Pl.u1, 0.02, 0.98), clamp(Pl.v0, 0, 1), clamp(Pl.v1, 0, 1)];
        const uMin = Math.min(zr[0], zr[1]), uMax = Math.max(zr[0], zr[1]);
        const vMin = Math.min(zr[2], zr[3]), vMax = Math.max(zr[2], zr[3]);

        const bodySq = Bd.square || 2, bodyExp = 2 / Math.max(1.2, bodySq);
        const bodySpineAt = u => {
          const s = bAt(u);
          return { p: toW([0, s[3], (u - 0.5) * L]), rx: Math.max(0.004, s[1]), ry: Math.max(0.004, s[2]) };
        };
        const bodySurfAt = (u, a) => {
          const c0 = bodySpineAt(clamp(u - 0.015, 0, 1)).p, c1 = bodySpineAt(clamp(u + 0.015, 0, 1)).p, cm = bodySpineAt(u);
          const t = nrm(sub(c1, c0));
          let s = sub([1, 0, 0], mul(t, t[0]));
          if (len3(s) < 1e-4) s = sub([0, 1, 0], mul(t, t[1]));
          const x = nrm(s), y = nrm(cross(t, x));
          const s0a = Math.sin(a), c0a = Math.cos(a);
          const sa = bodySq === 2 ? s0a : Math.sign(s0a) * Math.pow(Math.abs(s0a), bodyExp);
          const ca = bodySq === 2 ? c0a : Math.sign(c0a) * Math.pow(Math.abs(c0a), bodyExp);
          return add(cm.p, add(mul(x, cm.rx * sa), mul(y, cm.ry * ca)));
        };

        const Pc = Pl.colors || {};
        const pBase = hexc(Pc.base || '#7a5a3a'), pTip = hexc(Pc.tip || '#e8dcc4');
        const pUnd = hexc(Pc.under || '#cfc5b0'), pBar = hexc(Pc.barCol || '#2c2218');
        const bMix = clamp(Pc.bodyMix != null ? Pc.bodyMix : 0.75, 0, 1);
        const pShade = Pc.shade != null ? Pc.shade : 0.14;
        const pTipSz = Pc.tipSize != null ? Pc.tipSize : 0.25;
        const pBars = Pc.bars | 0;

        const seed = (Pl.seed || 1) * 1.37;
        const rawCnt = clamp(Pl.count | 0, 0, 200);
        const cnt = lod === 2 ? Math.max(4, Math.round(rawCnt * 0.35)) : (lod === 1 ? Math.round(rawCnt * 0.7) : rawCnt);
        const fK = lod === 2 ? 0 : (cnt > 90 ? 0 : 1);

        for (let i = 0; i < cnt; i++) {
          const sg = (i % 2 === 0) ? 1 : -1;
          const fuRaw = ((i + 0.5) * 0.61803398875 + seed * 0.137) % 1;
          const fvRaw = ((Math.floor(i / 2) + 0.5) * 0.7548776662 + seed * 0.293 + (sg < 0 ? 0.37 : 0)) % 1;
          const fu = clamp(fuRaw + (hsh(i * 4.7 + seed, 1.3) - 0.5) * 0.05, 0, 1);
          const fv = clamp(fvRaw + (hsh(i * 8.3 + seed, 5.1) - 0.5) * 0.06, 0, 1);
          const u = lerp(uMin, uMax, fu), v = lerp(vMin, vMax, fv);
          const a = sg > 0 ? v * Math.PI : TAU - v * Math.PI;

          const p = bodySurfAt(u, a);
          const pBack = bodySurfAt(Math.max(0, u - 0.02), a), pFwd = bodySurfAt(Math.min(1, u + 0.02), a);
          const pL = bodySurfAt(u, a + 0.05), pR = bodySurfAt(u, a - 0.05);
          const tBack = nrm(sub(pBack, pFwd)), tSide = nrm(sub(pL, pR));
          let up0 = cross(tSide, tBack);
          up0 = len3(up0) < 1e-4 ? nrm(sub(p, bodySpineAt(u).p)) : nrm(up0);
          const side0 = nrm(cross(up0, tBack));

          const yaw = (hsh(i * 7.3 + seed, 2.1) - 0.5) * 2 * (Pl.spread || 0) * DEG;
          const d1 = nrm(add(mul(tBack, Math.cos(yaw)), mul(side0, Math.sin(yaw))));
          const liftAng = clamp((Pl.lift || 0) + (hsh(i * 5.7 + seed, 4.3) - 0.5) * 2 * Math.abs(Pl.lift || 0) * (Pl.liftVar || 0), -15, 85) * DEG;
          const d = nrm(add(mul(d1, Math.cos(liftAng)), mul(up0, Math.sin(liftAng))));
          const up = nrm(sub(up0, mul(d, dot(up0, d))));

          // Длина по форме тела: спина / бока / грудь + хвост / перед
          const vFactor = v <= 0.5
            ? lerp(Pl.lenBack != null ? Pl.lenBack : 1, Pl.lenSide != null ? Pl.lenSide : 1, sstep(0, 0.5, v))
            : lerp(Pl.lenSide != null ? Pl.lenSide : 1, Pl.lenChest != null ? Pl.lenChest : 1, sstep(0.5, 1, v));
          const uFactor = lerp(Pl.lenRear != null ? Pl.lenRear : 1, Pl.lenFront != null ? Pl.lenFront : 1, sstep(0, 1, u));
          const rndSize = 1 + (hsh(i * 3.1 + seed, 9.2) - 0.5) * 2 * (Pl.sizeVar || 0);
          const lenMul = Math.max(0.1, vFactor * uFactor * rndSize);

          const fLen = Math.max(0.012, (Pl.len || 0.14) * lenMul * L);
          const fWid = Math.max(0.005, (Pl.wid || 0.055) * lerp(1, lenMul, clamp(Pl.widScale != null ? Pl.widScale : 0.65, 0, 1)) * L);
          const p0 = sub(p, mul(up0, Pl.embed != null ? Pl.embed : 0.008));

          const bendStart = 0.14;
          const pivot = sub(add(p0, mul(d, fLen * bendStart)), mul(up, (Pl.droop || 0) * fLen * bendStart * bendStart));
          const liftAx = nrm(cross(d, up));
          const fb = bone('bf' + i, 'torso', pivot, liftAx);
          bones[fb].axis2 = up;
          bones[fb].plum = { ph: hsh(i * 3.9 + seed, 7.1) * TAU, w: 0.75 + 0.5 * hsh(i * 6.1 + seed, 1.9), u, v };

          const bodyHere = bMix > 0.001 ? paintSurface(Bd.colors, u, v) : pBase;
          const fBase = mixc(pBase, bodyHere, bMix);
          const fUnder = mixc(pUnd, bodyHere, bMix * 0.45);
          const rndShade = 1 + (hsh(i * 11.3 + seed, 3.7) - 0.5) * 2 * pShade;
          const cf = featherCols(fBase, pTip, pTipSz, fUnder, 600 + i, (c, ss) => {
            if (pBars > 0) {
              const m = sstep(0.4, 0.5, Math.sin(ss * TAU * pBars - 1.2) * 0.5 + 0.5) * sstep(0.22, 0.38, ss) * (1 - sstep(0.88, 0.96, ss));
              return mixc(c, pBar, m * 0.85);
            }
            return c;
          });
          feather({
            p0, d, up, len: fLen, wid: fWid, tip: Pl.tip != null ? Pl.tip : 0.55,
            droop: Pl.droop || 0, root: 0.35, camber: Pl.camber != null ? Pl.camber : 0.14,
            K: fK, part: 9,
            col: (s, t) => scal(cf.col(s, t), rndShade),
            under: (s, t) => scal(cf.under(s, t), rndShade),
            b: [bi.torso, bi.torso, 0], bTip: fb, bendStart
          });
        }
      }

      // ======================== ШЕЯ ========================
      const Nk = R.neck, nSeg = Math.max(1, Nk.segs | 0);
      const nb = bAt(Nk.attach);
      const P0 = toW([0, nb[3] + nb[2] * (Nk.drop - 0.1), (Nk.attach - 0.5) * L]);
      const spine = [P0];
      for (let j = 0; j < nSeg; j++) {
        const f = (j + 0.5) / nSeg;
        const th = (lerp(Nk.a0, Nk.a1, f) + Nk.s * Math.sin(Math.PI * f)) * DEG;
        spine.push(add(spine[j], mul([0, Math.sin(th), Math.cos(th)], Nk.len / nSeg)));
      }
      const neckBoneName = j => (j >= nSeg ? 'head' : 'neck' + j);
      for (let j = 0; j < nSeg; j++) bone('neck' + j, j === 0 ? 'root' : 'neck' + (j - 1), spine[j]);
      bone('head', 'neck' + (nSeg - 1), spine[nSeg]);

      {
        const ks = Math.max(1, Math.round(4 * df));
        const pts = spine, np = pts.length;
        const st = [];
        const total = nSeg * ks;
        for (let k = 0; k <= total; k++) {
          const q = k / ks, i = Math.min(np - 2, Math.floor(q)), t = q - i;
          const a = pts[Math.max(i - 1, 0)], b = pts[i], c = pts[i + 1], d = pts[Math.min(i + 2, np - 1)];
          const p = [cr1(a[0], b[0], c[0], d[0], t), cr1(a[1], b[1], c[1], d[1], t), cr1(a[2], b[2], c[2], d[2], t)];
          const f = q / nSeg, r = lerp(Nk.thick0, Nk.thick1, f);
          const fl = Math.floor(q);
          st.push({ p, rx: r * Nk.w, ry: r, b: [bi[neckBoneName(fl)], bi[neckBoneName(Math.min(fl + 1, nSeg))], q - fl], u: f });
        }
        loft(st, { seg: segN(Nk.seg || 14), part: 1, capStart: false, capEnd: false, color: (u, v) => paintSurface(Nk.colors, u, v) });
      }

      // ======================== ГОЛОВА И ПОДГОНКА К КЛЮВУ ========================
      const Hd = R.head, hR = Hd.size, hp = Hd.pitch * DEG;
      const Bk = R.beak, bkc = Bk.colors;
      const dirH = [0, Math.sin(hp), Math.cos(hp)], upH = [0, Math.cos(hp), -Math.sin(hp)];
      const Lh = 2 * hR * Hd.len;
      const hOffZ = Hd.offsetZ != null ? Hd.offsetZ : 0.3;
      const hOffY = Hd.offsetY != null ? Hd.offsetY : 0;
      const hStart = add(sub(spine[nSeg], mul(dirH, Lh * hOffZ)), mul(upH, hOffY * hR));

      // Базовые габариты клюва у основания для подгонки передней части головы
      const dB = Bk.angle * DEG + hp;
      const dirB = [0, Math.sin(dB), Math.cos(dB)], upB = [0, Math.cos(dB), -Math.sin(dB)];
      const bkTop = 0.76 * Bk.depth;
      const bkBot = -(0.30 + 0.38 * Bk.lowerDepth) * Bk.depth;
      const bkMidY = 0.5 * (bkTop + bkBot);
      const bkRy = Math.max(0.005, 0.5 * (bkTop - bkBot));
      const bkRx = Math.max(0.005, Bk.w);

      // Точка старта клюва (небольшой нахлёст внутрь кончика головы, чтобы не было ступеньки)
      const tipRawY = Hd.stations[Hd.stations.length - 1][3] * hR;
      const bOverlap = Math.min(Lh * 0.08, Bk.len * 0.18);
      const bStart = add(sub(add(hStart, mul(dirH, Lh)), mul(dirH, bOverlap)), add(mul(upH, tipRawY), mul(upB, Bk.depth * 0.02)));
      const bkCenterWorld = add(bStart, mul(upB, bkMidY));
      const targetTipDy = dot(sub(bkCenterWorld, add(hStart, mul(dirH, Lh))), upH);
      const beakFit = clamp(Hd.beakFit != null ? Hd.beakFit : 0.9, 0, 1);

      const headAt = (t, noFit) => {
        const s = stationAt(Hd.stations, t);
        let rx = s[1] * hR * Hd.w, ry = s[2] * hR * Hd.h, dy = s[3] * hR;
        // Выпуклость лба (увеличивает купол вверх, не просаживая горло)
        const fh = (Hd.forehead || 0) * 0.22 * sstep(0.30, 0.72, t) * (1 - 0.55 * sstep(0.78, 1.0, t)) * hR;
        dy += fh; ry = Math.max(0.004, ry + fh);
        // Купол затылка / темени
        const cr = (Hd.crown || 0) * 0.22 * sstep(0.0, 0.25, t) * (1 - sstep(0.35, 0.68, t)) * hR;
        dy += cr; ry = Math.max(0.004, ry + cr);
        // Ширина щёк / скул
        const ch = 1 + (Hd.cheeks || 0) * 0.55 * sstep(0.12, 0.42, t) * (1 - sstep(0.52, 0.86, t));
        rx *= Math.max(0.3, ch);
        // Полнота морды перед клювом
        const sn = 1 + (Hd.snout || 0) * 0.5 * sstep(0.5, 0.8, t) * (1 - 0.35 * sstep(0.88, 1.0, t));
        rx *= Math.max(0.35, sn); ry *= Math.max(0.35, sn);

        if (!noFit && beakFit > 0 && t > 0.58) {
          const kf = sstep(0.58, 1.0, t) * beakFit;
          rx = lerp(rx, bkRx * 1.05, kf);
          ry = lerp(ry, bkRy * 1.04, kf);
          dy = lerp(dy, targetTipDy, sstep(0.68, 1.0, t) * beakFit);
        }
        return { p: add(add(hStart, mul(dirH, Lh * t)), mul(upH, dy)), rx: Math.max(0.004, rx), ry: Math.max(0.004, ry) };
      };
      {
        const ss = sampleList(Hd.stations, Math.max(4, Math.round((Hd.rings || 10) * df)));
        const st = ss.map(s => {
          const h = headAt(clamp(s[0], 0, 1));
          return { p: h.p, rx: h.rx, ry: h.ry, b: [bi.head, bi.head, 0], u: clamp(s[0], 0, 1) };
        });
        loft(st, { seg: segN(Hd.seg || 14), square: Hd.square || 2, part: 2, color: (u, v) => paintSurface(Hd.colors, u, v) });
      }

      // глаза (на собственных костях для моргания)
      {
        const ey = Hd.eye, he = headAt(ey.u, true);
        const a = ey.v * Math.PI, re = Math.max(0.006, hR * ey.size);
        for (const sg of [1, -1]) {
          const surf = add(he.p, add(mul([1, 0, 0], sg * he.rx * Math.sin(a)), mul(upH, he.ry * Math.cos(a))));
          const outward = nrm(add(mul([1, 0, 0], sg * Math.sin(a) / Math.max(he.rx, 1e-3)), mul(upH, Math.cos(a) / Math.max(he.ry, 1e-3))));
          const ctr = sub(surf, mul(outward, re * 0.25));
          const eb = bone(sg > 0 ? 'eyeL' : 'eyeR', 'head', ctr);
          const sphere = (c, r, col, bn) => {
            const rings = df < 0.55 ? 2 : 3, segs = df < 0.55 ? 4 : 7;
            const frame = nrm(cross(outward, [0, 1, 0])), fr2 = cross(outward, frame);
            const pt = (i, j) => {
              const th = i / rings * Math.PI, ph = j / segs * TAU;
              const dir = add(add(mul(outward, Math.cos(th)), mul(frame, Math.sin(th) * Math.cos(ph))), mul(fr2, Math.sin(th) * Math.sin(ph)));
              return V(add(c, mul(dir, r)), dir, col, [bn, bn, 0]);
            };
            for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) {
              const a1 = pt(i, j), b1 = pt(i, j + 1), c1 = pt(i + 1, j), d1 = pt(i + 1, j + 1);
              tri(a1, c1, b1, 7); tri(b1, c1, d1, 7);
            }
          };
          if (ey.ringOn) sphere(sub(ctr, mul(outward, re * 0.05)), re * 1.55, hexc(ey.ring), bi.head);
          sphere(ctr, ey.ringOn ? re * 0.92 : re, hexc(ey.col), eb);
          if (ey.glint !== false && lod < 2 && df >= 0.55) {
            sphere(add(add(ctr, mul(outward, re * 0.72)), mul(upH, re * 0.32)), re * 0.22, [1, 1, 1], eb);
          }
        }
      }

      // хохолок
      if (R.head.crest.count > 0 && lod < 2) {
        const Cr = R.head.crest, cnt = Cr.count | 0;
        const base = headAt(0.32), cb = [bi.head, bi.head, 0];
        for (let i = 0; i < cnt; i++) {
          const f = cnt === 1 ? 0 : i / (cnt - 1) - 0.5, ang = Cr.angle * DEG;
          const d = nrm([f * 0.35, Math.sin(ang + Math.abs(f) * 0.3), -Math.cos(ang) * 0.85 + 0.1 * (i % 2)]);
          const up = nrm(cross([1, 0, 0], d));
          const c1 = hexc(Cr.col), c2 = hexc(Cr.col2);
          const cf = featherCols(c1, c2, 0.5, c1, 50 + i);
          feather({ p0: add(base.p, [f * base.rx * 0.9, base.ry * 0.85, Lh * 0.05 * (i % 2)]), d, up, len: Cr.len * (1 - Math.abs(f) * 0.4), wid: Cr.width, tip: 0.9, droop: -0.2, root: 0.5, camber: 0.1, K: 1, part: 8, col: cf.col, under: cf.under, b: cb });
        }
      }

      // ======================== КЛЮВ ========================
      const jawPivot = sub(bStart, mul(upB, Bk.depth * 0.3));
      bone('jaw', 'head', jawPivot);
      const beakProf = t => { const e = lerp(6, 1.25, clamp(Bk.taper, 0, 1)); return Math.pow(Math.max(0, 1 - Math.pow(t, e)), 0.55) * 0.96 + 0.04; };
      const mandible = (lower) => {
        const Lb = Bk.len * (lower ? Bk.lowerLen : 1);
        const ry0 = Bk.depth * (lower ? 0.38 * Bk.lowerDepth : 0.58), rx0 = Bk.w * (lower ? 0.82 : 1);
        const off = lower ? -Bk.depth * 0.3 : Bk.depth * 0.18;
        const bb = lower ? [bi.jaw, bi.jaw, 0] : [bi.head, bi.head, 0];
        const n = Math.max(3, Math.round((Bk.rings || 9) * df)), st = [];
        const cv = Bk.curve * (lower ? 0.55 : 1), hk = Bk.hook * (lower ? 0.3 : 1);
        for (let k = 0; k <= n; k++) {
          const t = k / n, pr = beakProf(t);
          const p = add(add(bStart, mul(upB, off * (1 - t * 0.6))), add(mul(dirB, Lb * t), mul(upB, -Lb * (cv * t * t + hk * Math.pow(t, 4)))));
          st.push({ p, rx: Math.max(0.0025, rx0 * pr), ry: Math.max(0.0025, ry0 * pr), b: bb, u: t });
        }
        const ca = hexc(lower ? bkc.lower : bkc.upper), cb = hexc(lower ? bkc.lowerTip : bkc.upperTip), cere = hexc(bkc.cere);
        loft(st, {
          seg: Math.max(4, Math.round((Bk.seg || 12) * df)), part: 3,
          color: (u) => {
            let c = mixc(ca, cb, sstep(1 - bkc.tipSize - 0.1, 1 - bkc.tipSize + 0.1, u));
            if (!lower && bkc.cereSize > 0) c = mixc(c, cere, 1 - sstep(bkc.cereSize - 0.04, bkc.cereSize + 0.04, u));
            return c;
          }, capStart: true, capEnd: true
        });
      };
      mandible(false); mandible(true);

     // ======================== ХВОСТ ========================
      const Tc = R.tail, tN = Math.max(1, Tc.count | 0), tcol = Tc.colors, tLayers = tcol.layers || [];
      const attT = clamp(Tc.attach != null ? Tc.attach : 0.06, 0.01, 0.25);
      const tr = bAt(attT);
      const tailRoot = toW([0, tr[3] + tr[2] * 0.12, (attT - 0.5) * L]);
      const dT = rotX([0, -Math.sin(tilt), -Math.cos(tilt)], Tc.pitch * DEG);
      const tX = [1, 0, 0], tUp = nrm(cross(tX, dT));
      bone('tail', 'root', tailRoot);
      {
        const fanR = Tc.fan * DEG, cBase = hexc(tcol.base), cMid = hexc(tcol.mid), cTip = hexc(tcol.tip), cUnd = hexc(tcol.under), cBar = hexc(tcol.barCol);

        // Плавный переход (надхвостье / подхвостье) от задней части туловища к основанию перьев
        const covFrac = clamp(Tc.covert != null ? Tc.covert : 0.3, 0, 0.85);
        if (covFrac > 0.01) {
          const covW = Tc.covertW != null ? Tc.covertW : 1.0;
          const tBody = clamp(attT + 0.10, 0.08, 0.32);
          const trIn = bAt(tBody);
          const covLen = Tc.len * covFrac;
          const wRoot = Math.max(tr[1] * 1.04, (Tc.root * 0.5 + Tc.w * 0.55) * covW);
          const wEnd = Math.max(tr[1] * 0.7, (Tc.root * 0.5 + covLen * 0.42 * Math.sin(fanR * 0.5) + Tc.w * 0.45) * covW);
          const hRoot = Math.max(tr[2] * 0.88, 0.022 * L);
          const stCov = [];
          stCov.push({
            p: toW([0, trIn[3] + trIn[2] * 0.04, (tBody - 0.5) * L]),
            rx: Math.max(0.006, trIn[1] * 0.96), ry: Math.max(0.006, trIn[2] * 0.94),
            b: [bi.torso, bi.torso, 0], u: 0
          });
          const covSteps = lod === 2 ? 2 : 4;
          for (let k = 0; k <= covSteps; k++) {
            const f = k / covSteps;
            const dist = covLen * f;
            const p = sub(add(tailRoot, mul(dT, dist)), mul(tUp, Tc.droop * covLen * f * f));
            const rx = lerp(wRoot, wEnd, Math.pow(f, 0.7)) * (1 - 0.12 * f * f);
            const ry = lerp(hRoot, 0.007 * L, Math.pow(f, 0.82));
            const bw = k === 0 ? [bi.torso, bi.tail, 0.45] : k === 1 ? [bi.torso, bi.tail, 0.8] : [bi.tail, bi.tail, 0];
            stCov.push({ p, rx: Math.max(0.005, rx), ry: Math.max(0.004, ry), b: bw, u: lerp(0.2, 1, f) });
          }
          loft(stCov, {
            seg: Math.max(6, Math.round(12 * df)), square: 2.2, part: 5, capStart: false, capEnd: true,
            color: (u, v) => {
              const bodyC = paintSurface(Bd.colors, lerp(tBody, 0, Math.min(1, u * 1.4)), v);
              const tailC = mixc(cMid, cUnd, sstep(0.38, 0.62, v));
              return mixc(bodyC, tailC, sstep(0.32, 0.95, u));
            }
          });
        }

        for (let i = 0; i < tN; i++) {
          const s = tN === 1 ? 0 : (i - (tN - 1) / 2) / ((tN - 1) / 2);
          const a = Math.abs(s);
          const sh = Tc.shape;
          const fl = sh < 0 ? 1 + sh * 0.6 * (1 - Math.pow(a, 1.2)) : 1 - sh * 0.6 * Math.pow(a, 1.1);
          const len = Tc.len * fl;
          const psi = s * fanR / 2;
          const d = nrm(add(mul(dT, Math.cos(psi)), mul(tX, Math.sin(psi))));
          const rootP = add(add(tailRoot, mul(tX, s * Tc.root * 0.5)), mul(tUp, (1 - a) * 0.008 + i * 0.0002));
          const spacing = tN > 1 ? (Tc.len * 0.75 * (fanR / (tN - 1)) + Tc.root / (tN - 1)) : 0.1;
          const wid = Math.max(Tc.w, spacing * 1.5);
          const mid = 1 - sstep(0.2, 1, a);
          const cf = featherCols(mixc(cBase, cMid, mid), cTip, tcol.tipSize, cUnd, 100 + i, (c, ss) => {
            if (tcol.bars > 0) {
              const m = sstep(0.4, 0.5, Math.sin(ss * TAU * tcol.bars - 1.2) * 0.5 + 0.5) * sstep(0.25, 0.4, ss) * (1 - sstep(0.88, 0.96, ss));
              return mixc(c, cBar, m * 0.85);
            }
            return c;
          }, tLayers, a);
          bone('tail' + i, 'tail', rootP, tUp);
          feather({ p0: rootP, d, up: tUp, len, wid, tip: Tc.tip, droop: Tc.droop, root: 0.3, camber: 0.1, K: 2, part: 5, col: cf.col, under: cf.under, b: [bi['tail' + i], bi['tail' + i], 0] });
        }
      }

      // ======================== КРЫЛЬЯ ========================
      const Wg = R.wings, wc = Wg.colors, wLayers = wc.layers || [], wbs = bAt(Wg.pos);
      const segDir = sw => { const th = sw * DEG, ph = Wg.dihedral * DEG; return [Math.cos(ph) * Math.cos(th), Math.sin(ph), -Math.cos(ph) * Math.sin(th)]; };
      const dH = segDir(Wg.sweep0), dF = segDir(Wg.sweep1), dD = segDir(Wg.sweep2);
      const armFrac = clamp(Wg.arm, 0.12, 0.48);
      const foreFrac = clamp(Wg.fore, 0.12, Math.min(0.48, 0.84 - armFrac));
      const handFrac = Math.max(0.16, 1 - armFrac - foreFrac);
      const lenH = Wg.span * armFrac, lenF = Wg.span * foreFrac, lenD = Wg.span * handFrac;
      const backOf = d => nrm(cross([0, 1, 0], d));
      const upOf = (d, b) => nrm(cross(d, b));
      const armLen = lenH + lenF, totalWingLen = armLen + lenD;
      const wingProbe = [];

      for (const nm of ['L', 'R']) {
        const sg = nm === 'L' ? 1 : -1;
        const mxv = p => [p[0] * sg, p[1], p[2]];
        const flankX = wbs[1] * Math.sqrt(Math.max(0.05, 1 - Wg.up * Wg.up));
        const S0_ref = toW([flankX, wbs[3] + wbs[2] * Wg.up, (Wg.pos - 0.5) * L]);
        const shIn = clamp(Wg.shIn != null ? Wg.shIn : 0.025, -0.02, Math.max(0.02, flankX * 0.85));
        const S0 = [Math.max(0.005, S0_ref[0] - shIn), S0_ref[1], S0_ref[2]];
        const E0_base = add(S0_ref, mul(dH, lenH));
        const E0 = [Math.max(S0[0] + 0.01, E0_base[0] - shIn * 0.22), E0_base[1], E0_base[2]];
        const W0 = add(E0, mul(dF, lenF)), T0 = add(W0, mul(dD, lenD));
        const bS = bone('sh' + nm, 'root', mxv(S0)), bE = bone('el' + nm, 'sh' + nm, mxv(E0)), bW = bone('wr' + nm, 'el' + nm, mxv(W0));

        if (nm === 'L') {
          wingProbe.push(
            { grp: 0, bn: null, p: lerp3(S0, E0, 0.72) },
            { grp: 0, bn: null, p: E0 },
            { grp: 1, bn: null, p: lerp3(E0, W0, 0.5) },
            { grp: 1, bn: null, p: W0 },
            { grp: 2, bn: null, p: lerp3(W0, T0, 0.5) },
            { grp: 2, bn: null, p: T0 }
          );
        }

        const onArm = q => {
          const dist = q * armLen;
          if (dist <= lenH) return { p: lerp3(S0, E0, dist / Math.max(lenH, 1e-4)), d: nrm(sub(E0, S0)), bn: bS };
          return { p: add(E0, mul(dF, dist - lenH)), d: dF, bn: bE };
        };
        const cCov = hexc(wc.covert), cGre = hexc(wc.greater), cSec = hexc(wc.secondary), cPri = hexc(wc.primary), cTip = hexc(wc.tip), cUnd = hexc(wc.under);
        const cSho = hexc(wc.shoulder), cBar = hexc(wc.bar), cSpe = hexc(wc.specOn ? wc.speculum : '#000000');
        const covRows = lod === 2 ? 0 : clamp(Wg.covertRows | 0, 0, 3);
        const covSpec = [{ at: 0.2, ln: 0.36, lift: 0.0025, col: 'g' }, { at: 0.1, ln: 0.31, lift: 0.0045, col: 'm' }, { at: 0.0, ln: 0.27, lift: 0.0065, col: 'l' }];

        const emitFlight = (pos, d, up, len, wid, tipv, colA, tipSize, seed, bnParent, extra, qArm, fid, psi, lamWing, probeIt) => {
          const fb = bone('f' + nm + fid, bnParent, mxv(pos));
          const grp = bnParent === bS ? 0 : (bnParent === bE ? 1 : 2);
          bones[fb].fan = psi; bones[fb].grp = grp; bones[fb].sd = sg; bones[fb].side = nm;

          const bendStart = 0.22;
          const tipPivot = sub(add(pos, mul(d, len * bendStart)), mul(up, Wg.droop * len * bendStart * bendStart));
          const bendAx = nrm(cross(mxv(d), mxv(up)));
          const fbTip = bone('ft' + nm + fid, fb, mxv(tipPivot), bendAx);
          // Внешние первостепенные (lamWing -> 1) гнутся заметно сильнее внутренних (lamWing -> 0)
          bones[fbTip].flex = 0.15 + 0.85 * Math.pow(clamp(lamWing, 0, 1), 1.4);
          if (nm === 'L' && probeIt) {
            wingProbe.push(
              { grp, bn: fb, p: add(pos, mul(d, len * 0.55)) },
              { grp, bn: fb, p: sub(add(pos, mul(d, len * 0.92)), mul(up, Wg.droop * len * 0.85)) }
            );
          }
          const cf = featherCols(colA, cTip, tipSize, cUnd, seed, extra, wLayers, lamWing, s => 0.35 + 0.65 * s);
          const bb = [fb, fb, 0];
          feather({
            p0: mxv(pos), d: mxv(d), up: mxv(up), len, wid, tip: tipv,
            droop: Wg.droop, root: 0.3, camber: 0.1, K: 2, part: 4,
            col: cf.col, under: cf.under, b: bb, bTip: fbTip, bendStart
          });
          for (let r = 0; r < covRows; r++) {
            const cs = covSpec[r];
            let base = cs.col === 'g' ? cGre : (cs.col === 'm' ? mixc(cGre, cCov, 0.5) : cCov);
            const isShoulder = wc.shoulderOn && qArm != null && qArm < wc.shoulderSize && cs.col !== 'g';
            if (isShoulder) base = cSho;
            const bar = wc.barOn && cs.col === 'g';
            const cc = featherCols(base, bar ? cBar : cTip, bar ? 0.3 : 0, cUnd, seed + 31 * (r + 1), null, wLayers, lamWing, s => lerp(cs.at, cs.at + cs.ln, s));
            feather({ p0: mxv(add(add(pos, mul(d, len * cs.at)), mul(up, cs.lift))), d: mxv(d), up: mxv(up), len: len * cs.ln, wid: wid * 0.92, tip: 0.1 + tipv * 0.2, droop: Wg.droop * 0.8, root: 0.45, camber: 0.1, K: 1, part: 4, col: cc.col, under: cc.under, b: bb });
          }
        };

        // вторичные + третьестепенные
        const nS = Math.max(1, Wg.secCount | 0), nT = clamp(Wg.tertials | 0, 0, Math.max(0, nS - 1));
        for (let i = nS - 1; i >= 0; i--) {
          const q = nS === 1 ? 0.5 : 0.08 + 0.92 * (i / (nS - 1));
          const a = onArm(q), bk = backOf(a.d);
          const tert = i < nT;
          const alpha = (Wg.secAngle - (tert ? 14 + 9 * (nT - 1 - i) : 0)) * DEG;
          const dir = nrm(add(mul(bk, Math.cos(alpha)), mul(a.d, Math.sin(alpha))));
          const up = upOf(a.d, bk);
          const len = Wg.chord * (0.82 + 0.18 * q) * (tert ? 0.88 : 1);
          const wid = Math.max(0.05, armLen / nS * 1.5);
          const spec = (c, s) => (wc.specOn && !tert) ? mixc(c, cSpe, sstep(0.18, 0.28, s) * (1 - sstep(0.3 + 0.5 * wc.specSize, 0.4 + 0.5 * wc.specSize, s))) : c;
          const lamWing = (q * armLen) / Math.max(0.01, totalWingLen);
          const probeIt = i === 0 || i === Math.floor(nS / 2) || i === nS - 1;
          emitFlight(a.p, dir, up, len, wid, 0.15 + Wg.pointed * 0.2, cSec, wc.tipSize * 0.8, 200 + i + (nm === 'R' ? 40 : 0), a.bn, spec, q, 's' + i, (a.bn === bS ? Wg.sweep0 : Wg.sweep1) * DEG - alpha, lamWing, probeIt);
        }
        // первостепенные
        const nP = Math.max(1, Wg.primCount | 0), bkD = backOf(dD), upD = upOf(dD, bkD);
        for (let k = 0; k < nP; k++) {
          const x = nP === 1 ? 1 : k / (nP - 1);
          const ph = lerp(6, 56 + Wg.splay, Math.pow(x, 0.9)) * DEG;
          const dir = nrm(add(mul(bkD, Math.cos(ph)), mul(dD, Math.sin(ph))));
          const att = add(W0, mul(dD, lenD * (0.06 + 0.9 * x)));
          const fIn = 0.6 + 0.4 * sstep(0, 0.55, x), fOut = 1 - (1 - Wg.pointed) * 0.38 * sstep(0.62, 1, x);
          const len = Wg.primLen * fIn * fOut;
          const wid = Math.max(0.04, lenD * 0.9 / Math.max(1, nP - 1) * 1.55);
          const lamWing = (armLen + (0.06 + 0.9 * x) * lenD) / Math.max(0.01, totalWingLen);
          const probeIt = k === 0 || k === Math.floor(nP / 2) || k === nP - 1;
          emitFlight(att, dir, upD, len, wid, 0.35 + Wg.pointed * 0.5, cPri, wc.tipSize, 300 + k + (nm === 'R' ? 40 : 0), bW, null, null, 'p' + k, Wg.sweep2 * DEG - ph, lamWing, probeIt);
        }
        // передний край (кость + мышца): продлён и загнут внутрь туловища, без открытой полой трубки
        {
          const sc = clamp(Wg.span * 0.9, 0.28, 1.4);
          const mid = (a, b) => mul(add(a, b), 0.5);
          const lowArm = df < 0.55;
          const S_in = [Math.max(0.002, S0[0] * 0.32), S0[1] - 0.012 * sc, S0[2] + 0.028 * sc];
          const S_mid = [lerp(S_in[0], S0[0], 0.56), lerp(S_in[1], S0[1], 0.65), lerp(S_in[2], S0[2], 0.5) + 0.01 * sc];
          const pts = lowArm
            ? [S_in, S0, E0, W0, T0]
            : [S_in, S_mid, S0, mid(S0, E0), E0, mid(E0, W0), W0, mid(W0, T0), T0];
          const rr = (lowArm
            ? [0.032, 0.044, 0.035, 0.025, 0.008]
            : [0.032, 0.040, 0.046, 0.040, 0.035, 0.029, 0.025, 0.019, 0.008]).map(v => v * sc);
          const bw = lowArm
            ? [[bi.torso, bi.torso, 0], [bi.torso, bS, 0.72], [bS, bE, 0.5], [bE, bW, 0.5], [bW, bW, 0]]
            : [[bi.torso, bi.torso, 0], [bi.torso, bS, 0.45], [bi.torso, bS, 0.85], [bS, bS, 0], [bS, bE, 0.5], [bE, bE, 0], [bE, bW, 0.5], [bW, bW, 0], [bW, bW, 0]];
          const st = pts.map((p, i) => ({ p: mxv(p), rx: rr[i], ry: rr[i] * 0.74, b: bw[i], u: i / (pts.length - 1) }));
          loft(st, {
            seg: lowArm ? 5 : 8, side: [0, 1, 0], part: 4, capStart: true, capEnd: true,
            color: (u, v) => applyLayers(mixc(wc.shoulderOn && u < wc.shoulderSize ? cSho : cCov, cUnd, sstep(0.55, 0.8, v)), wLayers, u, v * 0.2, v > 0.5 ? 'under' : 'top')
          });
        }
      }

      // ======================== НОГИ ========================
      const ankleLocal = toW([0, hs[3] - hs[2] * 0.82, (Lg.t - 0.5) * L]);
      const ankleZ = ankleLocal[2];
      for (const nm of ['L', 'R']) {
        const sg = nm === 'L' ? 1 : -1;
        const hip = toW([sg * Lg.x, hs[3] - hs[2] * 0.82, (Lg.t - 0.5) * L]);
        const ankle = [hip[0], hip[1] - Lg.len, hip[2]];
        const bl = bone('leg' + nm, 'root', hip), bf = bone('foot' + nm, 'leg' + nm, ankle);
        if (Lg.on === false) continue;
        const cLeg = hexc(Lg.col), cClaw = hexc(Lg.claw), cFeat = hexc(Bd.colors.bot || '#e8dcc4');
        const st = [], nn = Math.max(1, Math.round(4 * df));
        for (let k = 0; k <= nn; k++) {
          const t = k / nn;
          const fm = 1 + Lg.feathered * 1.9 * Math.pow(1 - t, 1.3);
          st.push({ p: lerp3(hip, ankle, t), rx: Lg.thick * lerp(1.15, 0.8, t) * fm, ry: Lg.thick * lerp(1.15, 0.8, t) * fm, b: [bl, k === nn ? bf : bl, k === nn ? 0.5 : 0], u: t });
        }
        loft(st, { seg: df < 0.55 ? 4 : 7, part: 6, capStart: false, color: (u) => mixc(cLeg, cFeat, clamp(Lg.feathered * 1.3 * Math.pow(1 - u, 0.6), 0, 1)) });
        const front = Lg.toes | 0;
        const angs = front <= 1 ? [0] : front === 2 ? [-14, 14] : front === 3 ? [-26, 0, 26] : [-38, -13, 13, 38];
        const tips = [];
        const tSteps = df < 0.55 ? 2 : 3, tSeg = df < 0.55 ? 4 : 6;
        const toe = (ang, ln) => {
          const a = ang * DEG, d = [Math.sin(a) * sg, 0, Math.cos(a)];
          const ts = [];
          for (let k = 0; k <= tSteps; k++) {
            const t = k / tSteps;
            ts.push({ p: [ankle[0] + d[0] * ln * t, lerp(ankle[1], 0.007, t), ankle[2] + d[2] * ln * t], rx: Lg.thick * 0.85 * (1 - 0.55 * t), ry: Lg.thick * 0.75 * (1 - 0.55 * t), b: [bf, bf, 0], u: t });
          }
          loft(ts, { seg: tSeg, side: [0, 1, 0], part: 6, color: u => mixc(cLeg, cClaw, sstep(0.72, 0.92, u)) });
          return ts[tSteps].p;
        };
        angs.forEach(a => tips.push(toe(a, Lg.toeLen)));
        if (Lg.back) toe(180, Lg.toeLen * 0.7);
        if (Lg.web > 0 && tips.length > 1) {
          for (let i = 0; i < tips.length - 1; i++) {
            const a = V(ankle, [0, 1, 0], cLeg, [bf, bf, 0]), b = V(tips[i], [0, 1, 0], cLeg, [bf, bf, 0]), c = V(tips[i + 1], [0, 1, 0], cLeg, [bf, bf, 0]);
            const a2 = V(ankle, [0, -1, 0], cLeg, [bf, bf, 0]), b2 = V(tips[i], [0, -1, 0], cLeg, [bf, bf, 0]), c2 = V(tips[i + 1], [0, -1, 0], cLeg, [bf, bf, 0]);
            tri(a, b, c, 6); tri(a2, c2, b2, 6);
          }
        }
      }

      // ======================== ОПЕРЕНИЕ У ОСНОВАНИЯ НОГ («ШТАНЫ») ========================
      const Lp = R.legPlumage;
      if (Lp && Lp.on && (Lp.count | 0) > 0) {
        const LPc = Lp.colors || {};
        const lpBase = hexc(LPc.base || '#7a5a3a'), lpTip = hexc(LPc.tip || '#e8dcc4');
        const lpUnd = hexc(LPc.under || '#cfc5b0'), lpBar = hexc(LPc.barCol || '#2c2218');
        const lpMix = clamp(LPc.bodyMix != null ? LPc.bodyMix : 0.65, 0, 1);
        const lpShade = LPc.shade != null ? LPc.shade : 0.12;
        const lpTipSz = LPc.tipSize != null ? LPc.tipSize : 0.22;
        const lpBars = LPc.bars | 0;

        const rawCnt = clamp(Lp.count | 0, 1, 32);
        const rawRows = clamp(Lp.rows | 0, 1, 4);
        const cnt = lod === 2 ? Math.max(3, Math.round(rawCnt * 0.45)) : (lod === 1 ? Math.max(4, Math.round(rawCnt * 0.75)) : rawCnt);
        const nRows = lod === 2 ? 1 : rawRows;
        const fK = lod === 2 ? 0 : (cnt * nRows * 2 > 72 ? 0 : 1);

        const seed = (Lp.seed || 1) * 2.13;
        const legDir = [0, -1, 0];
        const dropDist = (Lp.drop != null ? Lp.drop : 0.005) * L;
        const rowStepDist = (Lp.rowStep != null ? Lp.rowStep : 0.14) * Lg.len;
        const sweepRad = (Lp.sweep != null ? Lp.sweep : 10) * DEG;
        const sweepCs = Math.cos(sweepRad), sweepSn = Math.sin(sweepRad);
        const droop = Lp.droop != null ? Lp.droop : 0.14;
        const camber = Lp.camber != null ? Lp.camber : 0.16;
        const tipV = Lp.tip != null ? Lp.tip : 0.4;

        for (const nm of ['L', 'R']) {
          const sg = nm === 'L' ? 1 : -1;
          const hip = toW([sg * Lg.x, hs[3] - hs[2] * 0.82, (Lg.t - 0.5) * L]);
          const parBoneName = Lp.followLeg !== false ? ('leg' + nm) : 'torso';
          const parBoneIdx = bi[parBoneName];

          for (let r = 0; r < nRows; r++) {
            const rowDist = r * rowStepDist;
            const tLeg = clamp((dropDist + rowDist) / Math.max(Lg.len, 0.02), 0, 1);
            const legRadHere = Lg.thick * lerp(1.15, 0.8, tLeg) * (1 + (Lg.feathered || 0) * 1.9 * Math.pow(1 - tLeg, 1.3));
            const ringR = Math.max(0.003, legRadHere * (Lp.ringScale != null ? Lp.ringScale : 1.18) + (nRows - 1 - r) * 0.0025);
            const rowLenMul = lerp(1.0, 0.86, nRows > 1 ? r / (nRows - 1) : 0);

            for (let i = 0; i < cnt; i++) {
              const aBase = (i / cnt) * TAU + (r * 0.5 / cnt) * TAU;
              const aJit = (hsh(i * 7.3 + r * 19.1 + seed, sg > 0 ? 1.1 : 4.7) - 0.5) * 2 * (Lp.spreadVar != null ? Lp.spreadVar : 0.15) * (TAU / cnt);
              const a = aBase + aJit;
              const ca = Math.cos(a), sa = Math.sin(a);
              const radOut = [sg * ca, 0, sa];

              const flareBase = Lp.flare != null ? Lp.flare : 18;
              const flareDeg = flareBase + (hsh(i * 5.7 + r * 13.3 + seed, 4.3) - 0.5) * 2 * Math.abs(flareBase) * (Lp.flareVar != null ? Lp.flareVar : 0.2);
              const flareRad = clamp(flareDeg, -25, 80) * DEG;
              let d = nrm(add(mul(legDir, Math.cos(flareRad)), mul(radOut, Math.sin(flareRad))));
              if (Math.abs(sweepRad) > 1e-4) {
                d = nrm([d[0], d[1] * sweepCs - d[2] * sweepSn, d[1] * sweepSn + d[2] * sweepCs]);
              }

              let up = sub(radOut, mul(d, dot(radOut, d)));
              up = len3(up) < 1e-4 ? nrm(cross(d, [sg, 0, 0])) : nrm(up);
              const twistRad = (Lp.twist || 0) * DEG * sg;
              if (Math.abs(twistRad) > 1e-4) {
                const side0 = nrm(cross(up, d));
                up = nrm(add(mul(up, Math.cos(twistRad)), mul(side0, Math.sin(twistRad))));
              }

              const rndSize = 1 + (hsh(i * 3.1 + r * 17.3 + seed, 9.2) - 0.5) * 2 * (Lp.lenVar != null ? Lp.lenVar : 0.15);
              const fLen = Math.max(0.012, (Lp.len != null ? Lp.len : 0.18) * rowLenMul * Math.max(0.15, rndSize) * L);
              const fWid = Math.max(0.005, (Lp.wid != null ? Lp.wid : 0.065) * lerp(1, Math.max(0.2, rndSize), 0.5) * L);
              const p0 = add(add(hip, mul(legDir, dropDist + rowDist)), mul(radOut, ringR));

              const bendStart = 0.16;
              const pivot = sub(add(p0, mul(d, fLen * bendStart)), mul(up, droop * fLen * bendStart * bendStart));
              let liftAx = cross(d, up);
              liftAx = len3(liftAx) < 1e-5 ? [1, 0, 0] : nrm(liftAx);
              const fb = bone('pf' + nm + '_' + r + '_' + i, parBoneName, pivot, liftAx);
              bones[fb].axis2 = up;
              bones[fb].plum = { ph: hsh(i * 3.9 + r * 11.7 + seed, 7.1) * TAU, w: 0.75 + 0.5 * hsh(i * 6.1 + r * 5.3 + seed, 1.9), u: Lg.t, v: 0.85, cat: 'leg' };

              const uSamp = clamp(Lg.t + 0.04 * sa, 0.02, 0.98);
              const vSamp = clamp(0.86 - 0.12 * ca, 0.55, 1.0);
              const bodyHere = lpMix > 0.001 ? paintSurface(Bd.colors, uSamp, vSamp) : lpBase;
              const fBase = mixc(lpBase, bodyHere, lpMix);
              const fUnder = mixc(lpUnd, bodyHere, lpMix * 0.45);
              const rndShade = 1 + (hsh(i * 11.3 + r * 7.9 + seed, sg > 0 ? 3.7 : 8.1) - 0.5) * 2 * lpShade;
              const cf = featherCols(fBase, lpTip, lpTipSz, fUnder, 750 + r * 40 + i + (sg < 0 ? 200 : 0), (c, ss) => {
                if (lpBars > 0) {
                  const m = sstep(0.4, 0.5, Math.sin(ss * TAU * lpBars - 1.2) * 0.5 + 0.5) * sstep(0.22, 0.38, ss) * (1 - sstep(0.88, 0.96, ss));
                  return mixc(c, lpBar, m * 0.85);
                }
                return c;
              });
              feather({
                p0, d, up, len: fLen, wid: fWid, tip: tipV,
                droop, root: 0.38, camber,
                K: fK, part: 10,
                col: (s, t) => scal(cf.col(s, t), rndShade),
                under: (s, t) => scal(cf.under(s, t), rndShade),
                b: [parBoneIdx, parBoneIdx, 0], bTip: fb, bendStart
              });
            }
          }
        }
      }

      // ---------- упаковка ----------
      const count = P.length / 3;
      return {
        R, lod, count, bones, boneIdx: bi,
        P: new Float32Array(P), N: new Float32Array(N), C: new Float32Array(C),
        B0: new Uint16Array(B0), B1: new Uint16Array(B1), W: new Float32Array(W), PART: new Float32Array(PART),
        tailCount: tN, neckSegs: nSeg, ground: cy, ankleZ,
        bodyHull: { L, tilt, sq: Bd.square || 2, stations: bodyList, Cc },
        wingProbe
      };
    }

    // =======================================================================
    // ПОЗА -> МАТРИЦЫ КОСТЕЙ -> СКИННИНГ
    // =======================================================================
    const _rm0 = new Float64Array(9), _rm1 = new Float64Array(9), _axM = new Float64Array(9), _aM = new Float64Array(9), _linM = new Float64Array(9), _defAx = [0, 1, 0];
    function eulerInto(o, rx, ry, rz) {
      const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
      o[0] = cz * cy; o[1] = cz * sy * sx - sz * cx; o[2] = cz * sy * cx + sz * sx;
      o[3] = sz * cy; o[4] = sz * sy * sx + cz * cx; o[5] = sz * sy * cx - cz * sx;
      o[6] = -sy;     o[7] = cy * sx;                o[8] = cy * cx;
    }
    function axisInto(o, x, y, z, ang) {
      const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
      o[0] = t * x * x + c;     o[1] = t * x * y - s * z; o[2] = t * x * z + s * y;
      o[3] = t * x * y + s * z; o[4] = t * y * y + c;     o[5] = t * y * z - s * x;
      o[6] = t * x * z - s * y; o[7] = t * y * z + s * x; o[8] = t * z * z + c;
    }
    function mm3Into(o, a, b, ao) {
      ao = ao || 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        o[i * 3 + j] = a[ao + i * 3] * b[j] + a[ao + i * 3 + 1] * b[3 + j] + a[ao + i * 3 + 2] * b[6 + j];
      }
    }
    function copy9(dst, src) { for (let i = 0; i < 9; i++) dst[i] = src[i]; }

    const mm3 = (a, b) => { const o = new Array(9); mm3Into(o, a, b, 0); return o; };
    function boneLocalRot(b, p) {
      eulerInto(_rm0, p ? p.rx || 0 : 0, p ? p.ry || 0 : 0, p ? p.rz || 0 : 0);
      if (p && p.rz2)    { axisInto(_axM, 0, 0, 1, p.rz2);    mm3Into(_rm1, _rm0, _axM); copy9(_rm0, _rm1); }
      if (p && p.wTuck)  { axisInto(_axM, 0, 1, 0, p.wTuck);  mm3Into(_rm1, _axM, _rm0); copy9(_rm0, _rm1); }
      if (p && p.wPitch) { axisInto(_axM, 1, 0, 0, p.wPitch); mm3Into(_rm1, _axM, _rm0); copy9(_rm0, _rm1); }
      if (p && p.ra)     { const ax = b.axis || _defAx; axisInto(_axM, ax[0], ax[1], ax[2], p.ra); mm3Into(_rm1, _rm0, _axM); copy9(_rm0, _rm1); }
      if (p && p.rb)     { const ax = b.axis2 || _defAx; axisInto(_axM, ax[0], ax[1], ax[2], p.rb); mm3Into(_rm1, _rm0, _axM); copy9(_rm0, _rm1); }
      return _rm0;
    }

    function boneMatrices(bird, pose) {
      const bn = bird.bones, nb = bn.length;
      const Wm = bird._wmBuf || (bird._wmBuf = new Float32Array(nb * 12));
      const K  = bird._kBuf  || (bird._kBuf  = new Float32Array(nb * 12));
      for (let i = 0; i < nb; i++) {
        const b = bn[i], p = (pose && pose[b.name]) || null;
        const Rm = boneLocalRot(b, p);
        const sx = p && p.sx != null ? p.sx : 1, sy = p && p.sy != null ? p.sy : 1, sz = p && p.sz != null ? p.sz : 1;
        _aM[0] = Rm[0] * sx; _aM[1] = Rm[1] * sy; _aM[2] = Rm[2] * sz;
        _aM[3] = Rm[3] * sx; _aM[4] = Rm[4] * sy; _aM[5] = Rm[5] * sz;
        _aM[6] = Rm[6] * sx; _aM[7] = Rm[7] * sy; _aM[8] = Rm[8] * sz;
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
    function skin(bird, pose, out, scale) {
      scale = scale || 1;
      const K = boneMatrices(bird, pose), n = bird.count;
      const P = bird.P, N = bird.N, C = bird.C, B0 = bird.B0, B1 = bird.B1, W = bird.W;
      for (let i = 0; i < n; i++) {
        const o = i * 9, i3 = i * 3, a = B0[i] * 12, w = W[i];
        const x = P[i3], y = P[i3 + 1], z = P[i3 + 2], nx = N[i3], ny = N[i3 + 1], nz = N[i3 + 2];
        let px = K[a] * x + K[a + 1] * y + K[a + 2] * z + K[a + 9], py = K[a + 3] * x + K[a + 4] * y + K[a + 5] * z + K[a + 10], pz = K[a + 6] * x + K[a + 7] * y + K[a + 8] * z + K[a + 11];
        let qx = K[a] * nx + K[a + 1] * ny + K[a + 2] * nz, qy = K[a + 3] * nx + K[a + 4] * ny + K[a + 5] * nz, qz = K[a + 6] * nx + K[a + 7] * ny + K[a + 8] * nz;
        if (w > 0) {
          const b = B1[i] * 12, w0 = 1 - w;
          const px2 = K[b] * x + K[b + 1] * y + K[b + 2] * z + K[b + 9], py2 = K[b + 3] * x + K[b + 4] * y + K[b + 5] * z + K[b + 10], pz2 = K[b + 6] * x + K[b + 7] * y + K[b + 8] * z + K[b + 11];
          px = px * w0 + px2 * w; py = py * w0 + py2 * w; pz = pz * w0 + pz2 * w;
          qx = qx * w0 + (K[b] * nx + K[b + 1] * ny + K[b + 2] * nz) * w; qy = qy * w0 + (K[b + 3] * nx + K[b + 4] * ny + K[b + 5] * nz) * w; qz = qz * w0 + (K[b + 6] * nx + K[b + 7] * ny + K[b + 8] * nz) * w;
        }
        const ql = Math.hypot(qx, qy, qz) || 1;
        out[o] = px * scale; out[o + 1] = py * scale; out[o + 2] = pz * scale;
        out[o + 3] = qx / ql; out[o + 4] = qy / ql; out[o + 5] = qz / ql;
        out[o + 6] = C[i3]; out[o + 7] = C[i3 + 1]; out[o + 8] = C[i3 + 2];
      }
      return n;
    }

    // =======================================================================
    // АНИМАЦИЯ: рецепт + режим + время -> поза костей
    // режимы: 'rest' (T-поза), 'perch' (сидит), 'fly' (полёт), 'glide' (парение), 'pose' (ручная поза)
    // =======================================================================
    const MANUAL_KEYS = ['bodyPitch', 'bodyRoll', 'bodyYaw', 'bodyY', 'fold', 'roll', 'shSweep', 'elFold', 'wrFold',
      'wingPitch', 'wingTuck', 'antiClip', 'clipMargin',
      'flapU', 'flapF', 'flapH', 'neckPitch', 'headPitch', 'headYaw', 'headRoll', 'beakOpen', 'blink',
      'tailSpread', 'tailPitch', 'tailYaw', 'legsTuck', 'breath'];
    function defaultManualPose(R) {
      const p = R ? R.anim.perch : DEFAULT.anim.perch;
      return {
        bodyPitch: 0, bodyRoll: 0, bodyYaw: 0, bodyY: 0,
        fold: 1, roll: p.roll != null ? p.roll : -78, shSweep: p.shSweep != null ? p.shSweep : 66,
        elFold: p.elFold != null ? p.elFold : -164, wrFold: p.wrFold != null ? p.wrFold : 164,
        wingPitch: p.wingPitch || 0, wingTuck: p.wingTuck != null ? p.wingTuck : 8,
        antiClip: false, clipMargin: p.clipMargin != null ? p.clipMargin : 0.012,
        flapU: 0, flapF: 0, flapH: 0,
        neckPitch: 0, headPitch: 0, headYaw: 0, headRoll: 0, beakOpen: 0, blink: 0,
        tailSpread: 0, tailPitch: 0, tailYaw: 0, legsTuck: 0, breath: 0
      };
    }

    function solveWingAntiClip(bird, pose, margin) {
      const hull = bird.bodyHull, probes = bird.wingProbe;
      if (!hull || !probes || !probes.length) return;
      const bn = bird.bones, bi = bird.boneIdx, Cc = hull.Cc;
      const oT = pose.torso || {};
      const tsx = oT.sx != null ? oT.sx : 1, tsy = oT.sy != null ? oT.sy : 1, tsz = oT.sz != null ? oT.sz : 1;
      const exp = Math.max(1.2, hull.sq || 2);

      const localM = (b, p) => {
        const Rm = boneLocalRot(b, p);
        const par = b.parent >= 0 ? bn[b.parent] : null;
        const off = par ? sub(b.pivot, par.pivot) : b.pivot;
        return [Rm[0], Rm[1], Rm[2], Rm[3], Rm[4], Rm[5], Rm[6], Rm[7], Rm[8],
          off[0] + (p ? p.tx || 0 : 0), off[1] + (p ? p.ty || 0 : 0), off[2] + (p ? p.tz || 0 : 0)];
      };
      const mulM = (P, A) => {
        const lin = mm3(P, A);
        return [lin[0], lin[1], lin[2], lin[3], lin[4], lin[5], lin[6], lin[7], lin[8],
          P[0] * A[9] + P[1] * A[10] + P[2] * A[11] + P[9],
          P[3] * A[9] + P[4] * A[10] + P[5] * A[11] + P[10],
          P[6] * A[9] + P[7] * A[10] + P[8] * A[11] + P[11]];
      };
      const xform = (M, pv, p) => {
        const x = p[0] - pv[0], y = p[1] - pv[1], z = p[2] - pv[2];
        return [M[0] * x + M[1] * y + M[2] * z + M[9], M[3] * x + M[4] * y + M[5] * z + M[10], M[6] * x + M[7] * y + M[8] * z + M[11]];
      };
      const bodyPen = wp => {
        const q = [(wp[0] - Cc[0]) / tsx, (wp[1] - Cc[1]) / tsy, (wp[2] - Cc[2]) / tsz];
        const b = rotX(q, hull.tilt);
        const t = b[2] / hull.L + 0.5;
        if (t < -0.02 || t > 1.04) return 0;
        const st = stationAt(hull.stations, clamp(t, 0, 1));
        const rx = Math.max(0.005, st[1] + margin), ry = Math.max(0.005, st[2] + margin);
        const dx = Math.abs(b[0]) / rx, dy = Math.abs(b[1] - st[3]) / ry;
        const d = Math.pow(Math.pow(dx, exp) + Math.pow(dy, exp), 1 / exp);
        return d < 1 ? (1 - d) * Math.min(rx, ry) : 0;
      };

      const bS = bi.shL, bE = bi.elL, bW = bi.wrL;
      if (bS == null || bE == null || bW == null) return;
      const gP = n => pose[n] || (pose[n] = {});
      const maxTx = Math.max(0.03, (bird.R.wings.shIn || 0) * 1.45);
      let usedTx = 0;

      for (let it = 0; it < 8; it++) {
        const mS = localM(bn[bS], pose.shL);
        mS[9] += Cc[0]; mS[10] += Cc[1]; mS[11] += Cc[2];
        const mE = mulM(mS, localM(bn[bE], pose.elL));
        const mW = mulM(mE, localM(bn[bW], pose.wrL));
        const mats = [mS, mE, mW];
        const pvs = [bn[bS].pivot, bn[bE].pivot, bn[bW].pivot];

        let pArm = 0, pHand = 0;
        for (let i = 0; i < probes.length; i++) {
          const pr = probes[i];
          let M = mats[pr.grp], pv = pvs[pr.grp];
          if (pr.bn != null) {
            const bF = bn[pr.bn];
            M = mulM(M, localM(bF, pose[bF.name]));
            pv = bF.pivot;
          }
          const pen = bodyPen(xform(M, pv, pr.p));
          if (pen > 0) {
            if (pr.grp <= 1 && pen > pArm) pArm = pen;
            else if (pr.grp === 2 && pen > pHand) pHand = pen;
          }
        }
        if (pArm <= 0.0008 && pHand <= 0.0008) break;
        if (pArm > 0.0008) {
          const room = Math.max(0, maxTx - usedTx);
          const dtx = Math.min(room, clamp(pArm * 0.55, 0.002, 0.012));
          if (dtx > 0) {
            usedTx += dtx;
            gP('shL').tx = (gP('shL').tx || 0) + dtx;
            gP('shR').tx = (gP('shR').tx || 0) - dtx;
          }
          const da = clamp(pArm * 1.8, 0.006, 0.08);
          gP('shL').rz = (gP('shL').rz || 0) + da;
          gP('shR').rz = (gP('shR').rz || 0) - da;
        } else if (pHand > 0.0008) {
          const da = clamp(pHand * 2.0, 0.006, 0.09);
          gP('shL').wTuck = (gP('shL').wTuck || 0) - da;
          gP('shR').wTuck = (gP('shR').wTuck || 0) + da;
        }
      }

    }

    function evalPose(bird, mode, t, manual) {
      const R = bird.R, A = R.anim, pose = {};
      if (!mode || mode === 'rest') return pose;
      const g = n => pose[n] || (pose[n] = {});
      const ad = (n, k, v) => { const o = g(n); o[k] = (o[k] || 0) + v; };
      const nS = bird.neckSegs, nT = bird.tailCount;
      const SD = [['L', 1], ['R', -1]];
      const bump = (ph, w) => ph < w ? Math.pow(Math.sin(Math.PI * ph / w), 2) : 0;

      const applyPlumage = (kind, tt, phase, env, extra) => {
        const Pl = R.plumage, Lp = R.legPlumage;
        const plOn = !!(Pl && Pl.on), lpOn = !!(Lp && Lp.on);
        if (!plOn && !lpOn) return;
        for (let i = 0; i < bird.bones.length; i++) {
          const b = bird.bones[i], pl = b.plum;
          if (!pl) continue;
          const isLeg = pl.cat === 'leg';
          if (isLeg ? !lpOn : !plOn) continue;
          const src = isLeg ? Lp : Pl;
          const flut = src.flutter != null ? src.flutter : 1;
          const wv = src.wave != null ? src.wave : 1;
          const flex = src.flex != null ? src.flex : 1;
          const puff = (src.puff != null ? src.puff : 0) * 20 * DEG;
          const gB = g(b.name);
          if (kind === 'perch') {
            const breeze = Math.sin(TAU * 1.15 * pl.w * tt + pl.ph - (1 - pl.u) * 2.4)
                         + 0.45 * Math.sin(TAU * 2.7 * pl.w * tt + pl.ph * 1.7);
            gB.ra = puff + (extra * 0.35 + flut * 0.045 * breeze) * flex;
            gB.rb = flut * 0.03 * Math.sin(TAU * 0.9 * pl.w * tt + pl.ph * 1.3) * flex;
          } else if (kind === 'fly') {
            const flowPh = TAU * (3.2 * pl.w * tt) - (1 - pl.u) * 4.5 + pl.ph * 0.5;
            const wakePh = phase - (1 - pl.u) * 2.6 + pl.ph * 0.25;
            const ripple = (0.55 * Math.sin(flowPh) + 0.3 * Math.sin(flowPh * 1.9 + pl.ph)) * flut
                         + 0.55 * env * Math.sin(wakePh) * wv;
            const sway = Math.sin(TAU * 2.6 * pl.w * tt - (1 - pl.u) * 3.8 + pl.ph * 1.4) * flut;
            gB.ra = (-0.09 + 0.16 * ripple) * flex;
            gB.rb = 0.11 * sway * flex;
          } else if (kind === 'glide') {
            const flowPh = TAU * (2.6 * pl.w * tt) - (1 - pl.u) * 4.8 + pl.ph * 0.55;
            const ripple = (0.55 * Math.sin(flowPh) + 0.35 * Math.sin(flowPh * 2.1 + pl.ph)) * flut
                         + 0.22 * Math.sin(TAU * extra * tt - (1 - pl.u) * 2.0 + pl.ph) * wv;
            const sway = Math.sin(TAU * 2.1 * pl.w * tt - (1 - pl.u) * 3.6 + pl.ph * 1.5) * flut;
            gB.ra = (-0.07 + 0.13 * ripple) * flex;
            gB.rb = 0.09 * sway * flex;
          }
        }
      };

      const applyWingFold = (fold, rollD, shSweepD, elFoldD, wrFoldD, extraWrD, pitchD, tuckD) => {
        for (const [n, s] of SD) {
          ad('sh' + n, 'rz', s * rollD * DEG * fold);
          ad('sh' + n, 'ry', s * shSweepD * DEG * fold);
          ad('el' + n, 'ry', s * elFoldD * DEG * fold);
          ad('wr' + n, 'ry', s * (wrFoldD * fold + (extraWrD || 0)) * DEG);
          if (pitchD) ad('sh' + n, 'wPitch', -pitchD * DEG * fold);
          if (tuckD) ad('sh' + n, 'wTuck', s * tuckD * DEG * fold);
        }
        for (let i = 0; i < bird.bones.length; i++) {
          const b = bird.bones[i];
          if (b.grp == null) continue;
          const chain = (shSweepD + (b.grp >= 1 ? elFoldD : 0) + (b.grp >= 2 ? wrFoldD : 0)) * DEG * fold;
          g(b.name).ry = -b.sd * (chain + b.fan * fold);
        }
      };

      const flightBody = (p, tailRx) => {
        const root = g('root');
        let sumRx = (R.body.tilt - p.pitch) * DEG;
        root.rx = sumRx;
        const nk = clamp(p.neck, -1, 1);
        for (let j = 0; j < nS; j++) {
          let b;
          if (nk >= 0) b = nk * (R.neck.a0 - 8) * DEG / nS;
          else b = -nk * 42 * DEG * (j % 2 === 0 ? -0.7 : 1.1) * (j === nS - 1 && nS > 2 ? 0.4 : 1);
          ad('neck' + j, 'rx', b); sumRx += b;
        }
        const hd = g('head'); hd.rx = -sumRx * (p.headLevel == null ? 1 : p.headLevel);
        for (const [n] of SD) {
          g('leg' + n).rx = p.legs * 75 * DEG;
          g('foot' + n).rx = p.legs * 50 * DEG;
        }
        g('tail').rx = (p.tailPitch || 0) * DEG + (tailRx || 0);
        for (let i = 0; i < nT; i++) {
          const s = nT === 1 ? 0 : (i - (nT - 1) / 2) / ((nT - 1) / 2);
          g('tail' + i).ra = -s * p.tailSpread * DEG * 0.5;
        }
        return root;
      };

      if (mode === 'pose') {
        const m = manual || {};
        const root = g('root');
        root.rx = (m.bodyPitch || 0) * DEG; root.rz = (m.bodyRoll || 0) * DEG; root.ry = (m.bodyYaw || 0) * DEG; root.ty = m.bodyY || 0;
        const br = m.breath || 0;
        if (br) { const o = g('torso'); o.sx = 1 + 0.03 * br; o.sy = 1 + 0.04 * br; o.sz = 1 + 0.015 * br; }
        for (let j = 0; j < nS; j++) ad('neck' + j, 'rx', (m.neckPitch || 0) * DEG / nS);
        ad('head', 'rx', (m.headPitch || 0) * DEG); ad('head', 'ry', (m.headYaw || 0) * DEG); ad('head', 'rz', (m.headRoll || 0) * DEG);
        g('jaw').rx = (m.beakOpen || 0) * 35 * DEG;
        const bl = clamp(m.blink || 0, 0, 1);
        if (bl > 0) { g('eyeL').sy = 1 - 0.92 * bl; g('eyeR').sy = 1 - 0.92 * bl; }
        for (const [n, s] of SD) {
          ad('sh' + n, 'rz', s * (m.flapU || 0) * DEG);
          ad('el' + n, 'rz', s * (m.flapF || 0) * DEG);
          ad('wr' + n, 'rz', s * (m.flapH || 0) * DEG);
          g('leg' + n).rx = (m.legsTuck || 0) * 75 * DEG;
          g('foot' + n).rx = (m.legsTuck || 0) * 50 * DEG;
        }
        const fld = m.fold != null ? m.fold : 1;
        const effPitch = clamp(R.body.tilt * 0.96 + (R.wings.up - 0.2) * 14 + (m.wingPitch || 0), -25, 85);
        const effTuck = m.wingTuck != null ? m.wingTuck : 8;
        applyWingFold(fld, m.roll != null ? m.roll : -78, m.shSweep != null ? m.shSweep : 66, m.elFold != null ? m.elFold : -164, m.wrFold != null ? m.wrFold : 164, 0, effPitch, effTuck);
        if (m.antiClip && fld > 0.05) solveWingAntiClip(bird, pose, m.clipMargin != null ? m.clipMargin : 0.012);
        g('tail').rx = (m.tailPitch || 0) * DEG; g('tail').ry = (m.tailYaw || 0) * DEG;
        for (let i = 0; i < nT; i++) {
          const s = nT === 1 ? 0 : (i - (nT - 1) / 2) / ((nT - 1) / 2);
          g('tail' + i).ra = -s * (m.tailSpread || 0) * DEG * 0.5;
        }
        return pose;
      }

      if (mode === 'perch') {
        const p = A.perch, tt = t * A.speed * p.speed;
        const br = Math.sin(TAU * p.breathRate * tt);
        const o = g('torso'); o.sx = 1 + p.breath * 0.8 * br; o.sy = 1 + p.breath * br; o.sz = 1 + p.breath * 0.3 * br;
        const yaw = p.look * DEG * (0.65 * Math.sin(TAU * p.lookRate * tt) + 0.35 * Math.sin(TAU * p.lookRate * 1.73 * tt + 1.1));
        const roll = p.tilt * DEG * Math.sin(TAU * p.lookRate * 0.7 * tt + 0.5);
        const ph = (tt * p.peckRate) % 1, q = ph / 0.22;
        const pk = ph < 0.22 ? Math.pow(Math.sin(Math.PI * q), 2) * (0.65 + 0.35 * Math.cos(q * TAU * 1.5)) : 0;
        const pitch = p.peck * DEG * pk;
        for (let j = 0; j < nS; j++) { ad('neck' + j, 'ry', yaw * 0.5 / nS); ad('neck' + j, 'rx', pitch * 0.65 / nS); }
        ad('head', 'ry', yaw * 0.5); ad('head', 'rx', pitch * 0.35); ad('head', 'rz', roll);
        g('root').rx = pitch * 0.12;
        if (p.hop > 0) {
          const hp2 = Math.pow(Math.max(0, Math.sin(TAU * 0.5 * tt)), 3) * p.hop;
          g('root').ty = hp2 * 0.14;
          for (const [n] of SD) { g('leg' + n).rx = hp2 * 40 * DEG; g('foot' + n).rx = hp2 * 30 * DEG; }
        }
        const ph2 = (tt * p.chirpRate) % 1;
        if (p.chirp > 0 && ph2 < 0.32) { const c = Math.max(0, Math.sin(ph2 / 0.32 * TAU * 3)); g('jaw').rx = c * p.chirp * DEG; ad('head', 'rx', -c * 6 * DEG); }
        if (p.blinkEvery > 0) {
          const bl = tt % p.blinkEvery;
          const bAmt = bl < 0.16 ? Math.sin(Math.PI * bl / 0.16) : 0;
          if (bAmt > 0) { g('eyeL').sy = 1 - 0.92 * bAmt; g('eyeR').sy = 1 - 0.92 * bAmt; }
        }
        const tf = bump((tt * p.tailRate) % 1, 0.16);
        g('tail').rx = p.tailFlick * DEG * tf; g('tail').ry = p.tailWag * DEG * Math.sin(TAU * 0.37 * tt);
        const tw = bump(((tt * 0.21 + 0.3) % 1), 0.1);
        const effPitch = clamp(R.body.tilt * 0.96 + (R.wings.up - 0.2) * 14 + (p.wingPitch || 0), -25, 85);
        const effTuck = p.wingTuck != null ? p.wingTuck : 8;
        const shSw = clamp(p.shSweep - Math.max(0, R.body.tilt - 24) * 0.25, 30, 95);
        applyWingFold(p.fold, p.roll, shSw, p.elFold, p.wrFold, p.twitch * 6 * tw, effPitch, effTuck);
        if (p.antiClip !== false && p.fold > 0.05) solveWingAntiClip(bird, pose, p.clipMargin != null ? p.clipMargin : 0.012);
        applyPlumage('perch', tt, 0, 1, p.breath * br * 2.2);
        return pose;
      }

      if (mode === 'fly') {
      const p = A.fly, tt = t * A.speed * p.speed;
      let env = 1;
      if (p.burst > 0) {
        const per = Math.max(0.5, p.burstPeriod), ph = (tt / per) % 1, ff = 1 - p.burst;
        env = sstep(0, 0.06, ph) * (1 - sstep(ff - 0.06, ff, ph));
      }
      const phase = TAU * p.freq * tt, c = Math.cos(phase);
      const stroke = (c + 0.18 * Math.cos(2 * phase - 0.8)) / 1.18;
      const fl = 0.5 + 0.5 * Math.cos(phase - TAU * p.lag);

      // Вертикальная скорость маха вниз (> 0 при движении крыла вниз, < 0 при подъёме)
      const vDownAt = ph => (Math.sin(ph) + 0.36 * Math.sin(2 * ph - 0.8)) / 1.18;
      const vEl = vDownAt(phase - TAU * (p.lag * 0.45));
      const vWr = vDownAt(phase - TAU * (p.lag * 0.9));
      const wFlex = p.wingFlex != null ? p.wingFlex : 16;

      for (const [n, s] of SD) {
        g('sh' + n).rz = s * (p.up * DEG + p.amp * DEG * env * stroke);
        g('sh' + n).ry = -s * p.sweep * DEG * env * Math.sin(phase);
        g('sh' + n).rx = p.twist * DEG * env * Math.sin(phase);
        g('el' + n).ry = -s * p.elbow * DEG * (0.35 + 0.65 * env) * fl;
        g('wr' + n).ry = s * p.wrist * DEG * (0.35 + 0.65 * env) * fl;
        g('el' + n).rz2 = s * wFlex * 0.4 * env * vEl * DEG;
        g('wr' + n).rz2 = s * wFlex * 0.7 * env * vWr * DEG;
      }

      // Аэродинамический изгиб кончиков перьев (подъём вверх на махе вниз + постоянная подъёмная сила)
      const vTip = vDownAt(phase - TAU * (p.tipLag != null ? p.tipLag : 0.06));
      const tipBase = (p.tipLift != null ? p.tipLift : 10) * DEG;
      const tipDyn = (p.tipFlex != null ? p.tipFlex : 28) * DEG * env * vTip;
      for (let i = 0; i < bird.bones.length; i++) {
        const b = bird.bones[i];
        if (b.flex != null) g(b.name).ra = (tipBase + tipDyn) * b.flex;
      }

      const root = flightBody(p, 0);
      root.ty = p.height - p.bob * env * c;
      root.rx += 0.03 * env * Math.sin(phase);
      applyPlumage('fly', tt, phase, env, 0);
      return pose;
    }

   if (mode === 'glide') {
        const p = A.glide, tt = t * A.speed * p.speed;
        for (const [n, s] of SD) {
          g('sh' + n).rz = s * (p.up * DEG + p.flex * DEG * Math.sin(TAU * p.flexRate * tt));
          g('wr' + n).rz = -s * p.hand * DEG;
          g('wr' + n).ry = s * 4 * DEG * Math.sin(TAU * p.flexRate * tt + 1);
        }

        // --- ДОБАВЛЕНО: плавный загиб кончиков перьев вверх при парении ---
        const tipBase = (p.tipLift != null ? p.tipLift : 14) * DEG;
        const tipDyn = (p.tipFlex != null ? p.tipFlex : 6) * DEG * Math.sin(TAU * p.flexRate * tt - 0.4);
        for (let i = 0; i < bird.bones.length; i++) {
          const b = bird.bones[i];
          if (b.flex != null) g(b.name).ra = (tipBase + tipDyn) * b.flex;
        }
        // -----------------------------------------------------------------

        const root = flightBody(p, 0);
        root.ty = p.height + 0.018 * Math.sin(TAU * 0.21 * tt);
        root.rz = p.bank * DEG * Math.sin(TAU * p.bankRate * tt);
        applyPlumage('glide', tt, 0, 1, p.flexRate);
        return pose;
      }

      return pose;
    } // <-- ДОБАВИТЬ ЭТУ СКОБКУ (закрывает evalPose)


    function clipPeriod(R, mode) {
      const A = (R && R.anim) || DEFAULT.anim;
      if (mode === 'fly') { const p = A.fly; return p.burst > 0 ? Math.max(0.5, p.burstPeriod) / (A.speed * p.speed) : 1 / Math.max(0.2, p.freq * A.speed * p.speed); }
      if (mode === 'glide') return 1 / Math.max(0.05, A.glide.bankRate * A.speed * p.speedOr(A.glide.speed));
      return 10;
    }
    // helper safe
    const pOr = (v) => v || 1;
    function getClipPeriod(R, mode) {
      const A = (R && R.anim) || DEFAULT.anim;
      if (mode === 'fly') { const p = A.fly; return p.burst > 0 ? Math.max(0.5, p.burstPeriod) / Math.max(0.1, A.speed * pOr(p.speed)) : 1 / Math.max(0.2, p.freq * A.speed * pOr(p.speed)); }
      if (mode === 'glide') return 1 / Math.max(0.04, A.glide.bankRate * A.speed * pOr(A.glide.speed));
      return 10;
    }

    // Запекание анимации для шейдерного морфинга (идеально одинаковая топология на всех кадрах)
    function bake(recipe, mode, frames, lod, duration) {
      const bird = build(recipe, lod || 0);
      const dur = duration || getClipPeriod(bird.R, mode);
      const pos = [], nor = [], n = bird.count, buf = new Float32Array(n * 9);
      for (let i = 0; i < frames; i++) {
        skin(bird, evalPose(bird, mode, (i / frames) * dur), buf, 1);
        const p = new Float32Array(n * 3), q = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) {
          const o = k * 9, o3 = k * 3;
          p[o3] = buf[o]; p[o3 + 1] = buf[o + 1]; p[o3 + 2] = buf[o + 2];
          q[o3] = buf[o + 3]; q[o3 + 1] = buf[o + 4]; q[o3 + 2] = buf[o + 5];
        }
        pos.push(p); nor.push(q);
      }
      return { clip: mode, frames, duration: dur, vertexCount: n, pos, nor, col: bird.C.slice(), part: bird.PART.slice() };
    }

    function toMesh(recipe, lod, mode, t, scale, manual) {
      const bird = build(recipe, lod || 0);
      const out = new Float32Array(bird.count * 9);
      skin(bird, evalPose(bird, mode || 'rest', t || 0, manual), out, scale || 1);
      return { v: out, count: bird.count };
    }

    return {
      DEFAULT, MANUAL_KEYS, defaultManualPose, prepare, build, evalPose, boneMatrices, skin, toMesh, bake,
      clipPeriod: getClipPeriod, paintSurface, applyLayers, hexc, mixc, dmerge, sampleList, stationAt, hsh, clone
    };
  }

  const Core = createBirdCore();
  const clone = o => JSON.parse(JSON.stringify(o));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ===========================================================================
  // 2. БИБЛИОТЕКА ТИПОВ ЧАСТЕЙ
  // ===========================================================================
  const S_ROUND = [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0.0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0.0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]];
  const S_SLIM = [[0, 0.015, 0.02, 0.05], [0.1, 0.05, 0.06, 0.03], [0.3, 0.1, 0.11, 0], [0.55, 0.13, 0.14, 0], [0.78, 0.12, 0.13, 0], [0.94, 0.08, 0.09, 0.01], [1, 0.03, 0.04, 0.02]];
  const S_DUCK = [[0, 0.03, 0.04, 0.07], [0.1, 0.09, 0.08, 0.05], [0.3, 0.17, 0.14, 0], [0.55, 0.2, 0.16, -0.01], [0.78, 0.17, 0.15, 0], [0.94, 0.1, 0.1, 0.03], [1, 0.04, 0.05, 0.05]];
  const S_UP = [[0, 0.04, 0.05, 0.04], [0.12, 0.12, 0.13, 0.02], [0.3, 0.19, 0.2, 0], [0.55, 0.23, 0.24, 0], [0.78, 0.2, 0.22, 0], [0.94, 0.12, 0.14, 0.01], [1, 0.05, 0.06, 0.02]];
  const S_RAP = [[0, 0.03, 0.04, 0.05], [0.1, 0.09, 0.1, 0.03], [0.3, 0.15, 0.16, 0], [0.55, 0.18, 0.19, 0], [0.78, 0.17, 0.19, 0], [0.94, 0.11, 0.13, 0.01], [1, 0.04, 0.05, 0.03]];

  const BODY_TYPES = {
    songbird: { label: 'Певчая (воробей)', v: { len: 1, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 18, square: 2.0, stations: S_ROUND } },
    plump: { label: 'Пухлая (синица, снегирь)', v: { len: 0.92, w: 1.18, h: 1.15, chest: 0.12, rear: 0, sag: 0.1, arch: 0, tilt: 22, square: 2.1, stations: S_ROUND } },
    slim: { label: 'Стройная (ласточка, стриж)', v: { len: 1.05, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 8, square: 2.0, stations: S_SLIM } },
    pigeon: { label: 'Голубь', v: { len: 1.05, w: 1.1, h: 1.05, chest: 0.18, rear: 0, sag: 0, arch: 0.1, tilt: 20, square: 2.1, stations: S_ROUND } },
    duck: { label: 'Утка / гусь', v: { len: 1.25, w: 1.05, h: 0.95, chest: 0.05, rear: 0, sag: 0.3, arch: 0, tilt: 10, square: 2.4, stations: S_DUCK } },
    raptor: { label: 'Хищник (орёл, ворон)', v: { len: 1.05, w: 1, h: 1, chest: 0.06, rear: 0, sag: 0, arch: 0, tilt: 36, square: 2.1, stations: S_RAP } },
    upright: { label: 'Вертикальная (сова, пингвин)', v: { len: 0.95, w: 1.1, h: 1.1, chest: 0, rear: -0.1, sag: 0, arch: 0, tilt: 58, square: 2.1, stations: S_UP } },
    heron: { label: 'Длинноногая (цапля)', v: { len: 1.15, w: 0.8, h: 0.85, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 32, square: 2.0, stations: S_SLIM } },
    parrot: { label: 'Попугай', v: { len: 1.0, w: 0.95, h: 1, chest: 0.05, rear: 0, sag: 0, arch: 0, tilt: 46, square: 2.1, stations: S_RAP } }
  };
  const H_ROUND = [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]];
  const H_FLAT = [[0, 0.5, 0.45, 0], [0.14, 0.85, 0.75, 0], [0.34, 1, 0.85, 0], [0.58, 0.9, 0.75, -0.02], [0.82, 0.65, 0.55, -0.05], [1, 0.4, 0.33, -0.08]];
  const H_LONG = [[0, 0.5, 0.55, 0], [0.14, 0.85, 0.9, 0.01], [0.34, 1, 0.95, 0], [0.6, 0.8, 0.7, -0.02], [0.85, 0.6, 0.5, -0.05], [1, 0.5, 0.4, -0.07]];
  const HEAD_TYPES = {
    round: { label: 'Круглая', v: { size: 0.13, len: 1, w: 1, h: 1, forehead: 0, pitch: -6, stations: H_ROUND } },
    flat: { label: 'Плоская (хищник)', v: { size: 0.14, len: 1.1, w: 0.95, h: 1, forehead: -0.3, pitch: -14, stations: H_FLAT } },
    crow: { label: 'Крупный лоб (ворон)', v: { size: 0.15, len: 1.15, w: 0.95, h: 1.05, forehead: 0.4, pitch: -8, stations: H_ROUND } },
    duck: { label: 'Вытянутая (утка)', v: { size: 0.14, len: 1.45, w: 0.95, h: 0.95, forehead: 0, pitch: -4, stations: H_LONG } },
    owl: { label: 'Совиная (плоское лицо)', v: { size: 0.22, len: 0.85, w: 1.2, h: 1.12, forehead: 0.1, pitch: 0, stations: H_ROUND } },
    thin: { label: 'Тонкая (цапля)', v: { size: 0.09, len: 1.7, w: 0.75, h: 0.8, forehead: 0, pitch: -3, stations: H_LONG } },
    parrot: { label: 'Попугайная', v: { size: 0.17, len: 0.95, w: 1, h: 1.1, forehead: 0.25, pitch: -4, stations: H_ROUND } }
  };
  const BEAK_TYPES = {
    cone: { label: 'Конусный (зерноядный)', v: { len: 0.1, depth: 0.075, w: 0.055, curve: 0.05, hook: 0, taper: 0.75, lowerLen: 0.92, lowerDepth: 0.8 } },
    thin: { label: 'Тонкий (насекомоядный)', v: { len: 0.17, depth: 0.04, w: 0.03, curve: 0.04, hook: 0, taper: 0.9, lowerLen: 0.95, lowerDepth: 0.8 } },
    raven: { label: 'Мощный (ворон)', v: { len: 0.23, depth: 0.115, w: 0.075, curve: 0.12, hook: 0.12, taper: 0.82, lowerLen: 0.92, lowerDepth: 0.8 } },
    hook: { label: 'Крючковатый (хищник)', v: { len: 0.14, depth: 0.1, w: 0.065, curve: 0.18, hook: 0.38, taper: 0.8, lowerLen: 0.8, lowerDepth: 0.7 } },
    parrot: { label: 'Попугайный', v: { len: 0.15, depth: 0.14, w: 0.085, curve: 0.3, hook: 0.45, taper: 0.55, lowerLen: 0.7, lowerDepth: 0.9 } },
    flat: { label: 'Плоский (утиный)', v: { len: 0.19, depth: 0.045, w: 0.085, curve: 0, hook: 0, taper: 0.15, lowerLen: 0.97, lowerDepth: 0.9 } },
    long: { label: 'Длинный (цапля)', v: { len: 0.45, depth: 0.06, w: 0.04, curve: 0, hook: 0, taper: 0.9, lowerLen: 0.97, lowerDepth: 0.85 } },
    decurved: { label: 'Изогнутый вниз (кроншнеп)', v: { len: 0.34, depth: 0.045, w: 0.035, curve: 0.55, hook: 0, taper: 0.9, lowerLen: 0.97, lowerDepth: 0.85 } },
    wide: { label: 'Короткий широкий (ласточка)', v: { len: 0.06, depth: 0.04, w: 0.075, curve: 0, hook: 0, taper: 0.7, lowerLen: 1, lowerDepth: 0.9 } },
    gull: { label: 'Чаячий (с крючком)', v: { len: 0.16, depth: 0.07, w: 0.05, curve: 0.04, hook: 0.2, taper: 0.8, lowerLen: 0.95, lowerDepth: 0.9 } }
  };
  const TAIL_TYPES = {
    square: { label: 'Прямой', v: { len: 0.5, w: 0.08, count: 8, fan: 14, shape: 0, tip: 0.15, droop: 0.06 } },
    round: { label: 'Закруглённый', v: { len: 0.5, w: 0.09, count: 9, fan: 26, shape: 0.35, tip: 0.1, droop: 0.06 } },
    fork: { label: 'Вильчатый (ласточка)', v: { len: 0.7, w: 0.06, count: 8, fan: 26, shape: -0.9, tip: 0.85, droop: 0.04 } },
    wedge: { label: 'Клиновидный (ворон)', v: { len: 0.8, w: 0.08, count: 9, fan: 22, shape: 0.65, tip: 0.4, droop: 0.05 } },
    fan: { label: 'Веер (раскрытый)', v: { len: 0.55, w: 0.1, count: 12, fan: 75, shape: 0.2, tip: 0.1, droop: 0.05 } },
    long: { label: 'Длинный (сорока, ара)', v: { len: 1.15, w: 0.07, count: 8, fan: 8, shape: 0.6, tip: 0.35, droop: 0.05 } },
    short: { label: 'Короткий (утка)', v: { len: 0.26, w: 0.09, count: 10, fan: 30, shape: 0.2, tip: 0.2, droop: 0.05 } }
  };
  const WING_TYPES = {
    round: { label: 'Округлые (певчие)', v: { span: 0.55, arm: 0.3, fore: 0.32, sweep0: -8, sweep1: 4, sweep2: 24, dihedral: 4, chord: 0.38, primLen: 0.36, primCount: 9, secCount: 8, tertials: 3, pointed: 0.25, splay: 6, droop: 0.12 } },
    pointed: { label: 'Острые (сокол, ласточка)', v: { span: 0.62, arm: 0.26, fore: 0.28, sweep0: -4, sweep1: 12, sweep2: 40, dihedral: 3, chord: 0.3, primLen: 0.55, primCount: 10, secCount: 8, tertials: 3, pointed: 1, splay: 0, droop: 0.1 } },
    broad: { label: 'Широкие (орёл, ворон, сова)', v: { span: 0.85, arm: 0.3, fore: 0.32, sweep0: -6, sweep1: 6, sweep2: 20, dihedral: 6, chord: 0.62, primLen: 0.52, primCount: 10, secCount: 12, tertials: 4, pointed: 0.12, splay: 22, droop: 0.14 } },
    long: { label: 'Длинные узкие (чайка)', v: { span: 1.0, arm: 0.3, fore: 0.3, sweep0: -4, sweep1: 12, sweep2: 30, dihedral: 8, chord: 0.3, primLen: 0.42, primCount: 10, secCount: 12, tertials: 3, pointed: 0.8, splay: 2, droop: 0.1 } },
    duck: { label: 'Короткие острые (утка)', v: { span: 0.6, arm: 0.28, fore: 0.3, sweep0: -4, sweep1: 8, sweep2: 32, dihedral: 3, chord: 0.36, primLen: 0.4, primCount: 10, secCount: 9, tertials: 3, pointed: 0.7, splay: 2, droop: 0.1 } }
  };
  const NECK_TYPES = {
    short: { label: 'Короткая', v: { len: 0.2, segs: 3, a0: 55, a1: 30, s: 0, thick0: 0.12, thick1: 0.09 } },
    medium: { label: 'Средняя', v: { len: 0.36, segs: 3, a0: 60, a1: 40, s: 0, thick0: 0.11, thick1: 0.08 } },
    thick: { label: 'Толстая (ворон, орёл, сова)', v: { len: 0.22, segs: 3, a0: 60, a1: 45, s: 0, thick0: 0.17, thick1: 0.13 } },
    long: { label: 'Длинная S-образная (цапля)', v: { len: 0.95, segs: 4, a0: 70, a1: 50, s: -55, thick0: 0.07, thick1: 0.045 } },
    swan: { label: 'Лебединая дугой', v: { len: 0.9, segs: 4, a0: 45, a1: 75, s: 28, thick0: 0.1, thick1: 0.065 } }
  };
  const LEG_TYPES = {
    short: { label: 'Короткие', v: { len: 0.22, thick: 0.02, toeLen: 0.1, toes: 3, back: 1, feathered: 0, web: 0 } },
    medium: { label: 'Средние', v: { len: 0.4, thick: 0.022, toeLen: 0.13, toes: 3, back: 1, feathered: 0, web: 0 } },
    long: { label: 'Длинные (цапля)', v: { len: 1.0, thick: 0.017, toeLen: 0.22, toes: 3, back: 1, feathered: 0, web: 0 } },
    feathered: { label: 'Оперённые (хищник)', v: { len: 0.3, thick: 0.03, toeLen: 0.14, toes: 3, back: 1, feathered: 0.85, web: 0 } },
    webbed: { label: 'Перепончатые (утка)', v: { len: 0.2, thick: 0.022, toeLen: 0.16, toes: 3, back: 0, feathered: 0, web: 1 } }
  };
  const PLUMAGE_TYPES = {
    fluffy: { label: 'Пуховое мягкое', v: { len: 0.14, wid: 0.058, tip: 0.45, droop: -0.04, camber: 0.15, lift: 18, liftVar: 0.3, spread: 14, lenBack: 1.25, lenSide: 1.0, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, flutter: 1.0, wave: 1.0 } },
    sleek: { label: 'Гладкое обтекаемое', v: { len: 0.12, wid: 0.052, tip: 0.65, droop: 0.08, camber: 0.12, lift: 7, liftVar: 0.2, spread: 8, lenBack: 1.1, lenSide: 1.0, lenChest: 0.8, lenRear: 1.2, lenFront: 0.8, flutter: 0.65, wave: 0.8 } },
    ruffled: { label: 'Взъерошенное (ветер)', v: { len: 0.22, wid: 0.065, tip: 0.75, droop: -0.14, camber: 0.16, lift: 32, liftVar: 0.45, spread: 24, lenBack: 1.4, lenSide: 1.05, lenChest: 0.75, lenRear: 1.3, lenFront: 0.85, flutter: 1.5, wave: 1.4 } },
    mane: { label: 'Грива / воротник', v: { len: 0.24, wid: 0.05, tip: 0.85, droop: -0.06, camber: 0.12, lift: 24, liftVar: 0.35, spread: 18, lenBack: 1.35, lenSide: 1.0, lenChest: 1.1, lenRear: 0.55, lenFront: 1.45, flutter: 1.3, wave: 1.2 } },
    scaly: { label: 'Чешуйчатое', v: { len: 0.11, wid: 0.085, tip: 0.12, droop: 0.04, camber: 0.18, lift: 12, liftVar: 0.15, spread: 6, lenBack: 1.15, lenSide: 1.0, lenChest: 0.75, lenRear: 1.0, lenFront: 0.9, flutter: 0.7, wave: 0.7 } }
  };
  const LEG_PLUMAGE_TYPES = {
    fluffy: { label: 'Пышные («штаны» орла / совы)', v: { count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, len: 0.18, wid: 0.068, tip: 0.4, droop: 0.14, camber: 0.18, flare: 18, sweep: 10, twist: 0 } },
    sleek: { label: 'Аккуратные (сокол / голубь)', v: { count: 9, rows: 2, rowStep: 0.11, drop: 0.0, ringScale: 1.05, len: 0.14, wid: 0.052, tip: 0.6, droop: 0.22, camber: 0.15, flare: 10, sweep: 14, twist: 0 } },
    skirt: { label: 'Расклешённые («юбочка»)', v: { count: 12, rows: 1, rowStep: 0.12, drop: 0.005, ringScale: 1.25, len: 0.16, wid: 0.072, tip: 0.25, droop: -0.08, camber: 0.12, flare: 34, sweep: 6, twist: 8 } },
    shaggy: { label: 'Лохматые длинные', v: { count: 12, rows: 3, rowStep: 0.14, drop: 0.005, ringScale: 1.22, len: 0.24, wid: 0.058, tip: 0.78, droop: 0.02, camber: 0.14, flare: 24, sweep: 12, twist: 0 } }
  };
  const TYPE_LIB = { body: BODY_TYPES, head: HEAD_TYPES, beak: BEAK_TYPES, tail: TAIL_TYPES, wings: WING_TYPES, neck: NECK_TYPES, legs: LEG_TYPES, plumage: PLUMAGE_TYPES, legPlumage: LEG_PLUMAGE_TYPES };


  function applyType(recipe, part, key) {
    const t = TYPE_LIB[part] && TYPE_LIB[part][key]; if (!t) return;
    const target = recipe[part] = recipe[part] || {};
    const v = clone(t.v);
    for (const k in v) target[k] = v[k];
    target.type = key;
  }

  // быстрые слои-акценты (из Варианта 2): [название, слой]
  const LY = (name, shape, u0, u1, v0, v1, col, soft, extra) => Object.assign({ name, shape, u0, u1, v0, v1, col, soft: soft != null ? soft : 0.06, speck: 0, on: true, face: 'top' }, extra || {});
  const QUICK_LAYERS = {
    body: [
      ['Грудь (пятно)', LY('Грудь', 'ellipse', 0.56, 1.0, 0.45, 1.0, '#e0602a', 0.12)],
      ['Брюшко (полоса)', LY('Брюшко', 'rect', 0.1, 0.9, 0.78, 1.0, '#ffffff', 0.08)],
      ['Спина (седло)', LY('Спина', 'ellipse', 0.1, 0.9, 0.0, 0.28, '#5b3f26', 0.08)],
      ['Полоса на боку', LY('Бок (полоса)', 'rect', 0.2, 0.8, 0.44, 0.54, '#5a4128', 0.04)],
      ['Пестрины / крапинки', LY('Пестрины', 'ellipse', 0.25, 1.0, 0.35, 1.0, '#4a3524', 0.05, { speck: 0.32 })],
      ['Надхвостье', LY('Надхвостье', 'rect', 0.0, 0.18, 0.0, 0.45, '#f1efe9', 0.06)],
      ['Подхвостье', LY('Подхвостье', 'rect', 0.0, 0.18, 0.65, 1.0, '#f1efe9', 0.06)]
    ],
    neck: [
      ['Ошейник (кольцо)', LY('Ошейник', 'rect', 0.38, 0.64, 0.0, 1.0, '#f4f1ea', 0.04)],
      ['Горло / зоб', LY('Горло / зоб', 'ellipse', 0.15, 1.0, 0.55, 1.0, '#e0602a', 0.1)],
      ['Затылок', LY('Затылок', 'ellipse', 0.35, 1.0, 0.0, 0.35, '#4b78c8', 0.08)],
      ['Перелив сбоку', LY('Перелив', 'ellipse', 0.2, 0.85, 0.25, 0.75, '#3f9a78', 0.12)]
    ],
    head: [
      ['Шапочка (темя)', LY('Шапочка', 'ellipse', 0.0, 0.88, 0.0, 0.34, '#7a4a2c', 0.06)],
      ['Полоса через глаз', LY('Полоса через глаз', 'rect', 0.15, 1.0, 0.38, 0.50, '#173a6e', 0.03)],
      ['Щека', LY('Щека', 'ellipse', 0.28, 0.78, 0.48, 0.82, '#f2eee4', 0.06)],
      ['Горло / слюнка', LY('Горло', 'ellipse', 0.38, 1.0, 0.72, 1.0, '#2e241c', 0.05)],
      ['Лоб / налобник', LY('Лоб', 'ellipse', 0.72, 1.0, 0.0, 0.36, '#b6422a', 0.05)],
      ['Затылок', LY('Затылок', 'ellipse', 0.0, 0.3, 0.0, 0.48, '#18181c', 0.06)],
      ['Маска вокруг глаза', LY('Маска', 'ellipse', 0.38, 0.78, 0.26, 0.64, '#f4efe6', 0.06)]
    ],
    wings: [
      ['Крыловые полосы', LY('Полоса', 'rect', 0.0, 1.0, 0.24, 0.38, '#f1ece0', 0.03)],
      ['Плечевое пятно', LY('Плечо', 'ellipse', 0.0, 0.28, 0.0, 0.35, '#c7201f', 0.06)],
      ['Зеркальце', LY('Зеркальце', 'rect', 0.2, 0.55, 0.48, 0.92, '#2f5fb0', 0.03)],
      ['Кончики крыла', LY('Кончики', 'rect', 0.68, 1.0, 0.6, 1.0, '#1a1c22', 0.04)],
      ['Светлый задний край', LY('Кайма', 'rect', 0.0, 1.0, 0.88, 1.0, '#f1ece0', 0.03)]
    ],
    tail: [
      ['Кончик хвоста', LY('Кончик', 'rect', 0.0, 1.0, 0.84, 1.0, '#ffffff', 0.04)],
      ['Светлые края', LY('Края', 'rect', 0.72, 1.0, 0.0, 1.0, '#ffffff', 0.04)],
      ['Поперечная полоса', LY('Полоса', 'rect', 0.0, 1.0, 0.55, 0.65, '#1a1a1a', 0.03)]
    ]
  };
  const LAYER_AXES = {
    body: ['Хвост → грудь', 'Спина → брюшко'],
    neck: ['Основание → голова', 'Спина → горло'],
    head: ['Затылок → клюв', 'Темя → горло'],
    wings: ['Плечо → кончик', 'Передний → задний край'],
    tail: ['Центр → край', 'Основание → кончик']
  };

  // ===========================================================================
  // 3. ПРЕСЕТЫ ПТИЦ
  // ===========================================================================
  // ===========================================================================
  // 3. ПРЕСЕТЫ ПТИЦ
  // ===========================================================================
  const PRESET_DATA = {
    sparrow: {
      name: "Воробей",
      size: 0.19,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "songbird", len: 0.58, w: 1.31, h: 1.26, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 18, square: 2, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: "#8a6a48", mid: "#b09a7c", bot: "#d9cfbd", a: 0.36, b: 0.64, soft: 0.18,
          layers: [
            { shape: "ellipse", u0: 0.08, u1: 0.92, v0: 0, v1: 0.25, col: "#5b3f26", soft: 0.1, speck: 0, on: true, face: "top", name: "Спина" },
            { shape: "ellipse", u0: 0.55, u1: 1, v0: 0.52, v1: 1, col: "#cfc4b0", soft: 0.14, speck: 0, on: true, face: "top", name: "Грудь" },
            { name: "Пестрины", shape: "ellipse", u0: 0.25, u1: 1, v0: 0.35, v1: 1, col: "#7f7166", soft: 0.295, speck: 0.32, on: true, face: "top" }
          ],
          pattern: { type: "streaks", col: "#3f2c1b", scale: 8, amount: 0.45, v0: 0, v1: 0.4 }
        }
      },
      neck: {
        type: "short", len: 0.08, segs: 3, a0: 55, a1: 30, s: -9, thick0: 0.05, thick1: 0.06, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#8a6a48", mid: "#b09a7c", bot: "#d9cfbd", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "round", size: 0.13, len: 1, w: 1, h: 1, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -6, seg: 14, rings: 10,
        stations: [[0, 0.3, 0.35, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#150f08", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#7d5a3a", mid: "#bfb19b", bot: "#d6ccb9", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { shape: "ellipse", u0: 0, u1: 0.92, v0: 0, v1: 0.32, col: "#7a4a2c", soft: 0.07, speck: 0, on: true, face: "top", name: "Шапочка" },
            { shape: "ellipse", u0: 0.28, u1: 0.8, v0: 0.45, v1: 0.85, col: "#e6ddc9", soft: 0.07, speck: 0, on: true, face: "top", name: "Щека" },
            { shape: "ellipse", u0: 0.45, u1: 1, v0: 0.78, v1: 1, col: "#2e241c", soft: 0.06, speck: 0, on: true, face: "top", name: "Горло" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "cone", len: 0.1, depth: 0.045, w: 0.04, curve: 0.05, hook: 0, taper: 1, angle: 0, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#4a3d30", upperTip: "#2c241c", lower: "#8d7a5c", lowerTip: "#3a3028", cere: "#d9b13a", cereSize: 0, tipSize: 0.3 }
      },
      tail: {
        type: "square", len: 0.5, w: 0.08, count: 8, fan: 14, pitch: -4, shape: 0, tip: 0.15, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#6e5236", mid: "#6e5236", tip: "#4a3622", tipSize: 0, under: "#bdb09a", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "round", span: 0.61, arm: 0.3, fore: 0.32, sweep0: -8, sweep1: 4, sweep2: 24, dihedral: 4, chord: 0.38, primLen: 0.36, primCount: 9, secCount: 8, tertials: 3, pointed: 0.25, splay: 6, droop: 0.12, covertRows: 3, pos: 0.8, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#8a5a34", greater: "#6a4a30", secondary: "#5e4328", primary: "#4e3822", tip: "#3a2a1a", tipSize: 0.1, under: "#cfc5b0", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#f0e8d8", barOn: true, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.15, thick: 0.013, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#b8907a", claw: "#2a2018" },
      plumage: {
        on: true, type: "fluffy", zone: "custom", u0: 0.14, u1: 0.91, v0: 0, v1: 1, count: 36, seed: 82, len: 0.125, wid: 0.055, tip: 0.36, droop: 0.16, camber: 0.26, lift: 16, liftVar: 0.24, spread: 22, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.6, lenFront: 0.7, sizeVar: 0.26, widScale: 1, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 3, breath: 0.025, breathRate: 0.45, look: 40, lookRate: 0.11, tilt: 20, peck: 40, peckRate: 0.18, chirp: 7, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 1.9, hop: 0.06, fold: 1, roll: -105, shSweep: 66, elFold: -164, wrFold: 164, wingPitch: -8, wingTuck: -6, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 2.7, amp: 50, up: 8, elbow: 12, wrist: 17, lag: 0.11, sweep: 5, twist: 15, bob: 0.02, height: 0.9, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: -0.25, legs: 0.74, headLevel: 0.9, wingFlex: 33, tipLift: 2, tipFlex: 24, tipLag: 0.17 },
        glide: { speed: 1.5, up: 2, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.11, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 5, tipFlex: 20 }
      }
    },

    bluetit: {
      name: "Синица лазоревка",
      size: 0.11,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "plump", len: 0.56, w: 1.35, h: 1.39, chest: 0.12, rear: 0, sag: 0.1, arch: 0, tilt: 22, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: "#536688", mid: "#7a7a71", bot: "#ffe138", a: 0.41, b: 0.65, soft: 0.14,
          layers: [
            { shape: "ellipse", u0: 0, u1: 1, v0: 0.65, v1: 1, col: "#5d656f", soft: 0.12, speck: 0, on: true, face: "top", name: "Брюшко" },
            { shape: "rect", u0: 0.05, u1: 0.6, v0: 0, v1: 0.36, col: "#3b5272", soft: 0.06, speck: 0, on: true, face: "top", name: "Акцент" },
            { shape: "ellipse", u0: 0.56, u1: 1, v0: 0.45, v1: 1, col: "#e0a629", soft: 0.12, speck: 0, on: true, face: "top", name: "Грудь" },
            { shape: "rect", u0: 0, u1: 0.18, v0: 0, v1: 0.45, col: "#f1efe9", soft: 0.06, speck: 0, on: true, face: "top", name: "Надхвостье" },
            { shape: "rect", u0: 0.2, u1: 0.8, v0: 0.44, v1: 0.54, col: "#32302f", soft: 0.04, speck: 0, on: true, face: "top", name: "Бок (полоса)" },
            { shape: "rect", u0: 0.1, u1: 0.9, v0: 0.9, v1: 1, col: "#14191f", soft: 0.075, speck: 0.82, on: true, face: "top", name: "Брюшко" },
            { shape: "ellipse", u0: 0.63, u1: 1, v0: 0, v1: 0.28, col: "#5b3f26", soft: 0.205, speck: 0, on: true, face: "top", name: "Спина" }
          ],
          pattern: { type: "streaks", col: "#607ebe", scale: 14, amount: 0.42, v0: 0, v1: 0.66 }
        }
      },
      neck: {
        type: "short", len: 0.06, segs: 3, a0: 40, a1: 30, s: 31, thick0: 0.055, thick1: 0.065, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#4b78c8", mid: "#e8eef0", bot: "#f1d94a", a: 0.25, b: 0.6, soft: 0.16, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "round", size: 0.13, len: 1, w: 1, h: 1, forehead: 0.1, crown: -0.12, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -6, seg: 14, rings: 10,
        stations: [[0.02, 0.25, 0.28, -0.07], [0.15, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#150f08", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#4a82d6", mid: "#e9f0f2", bot: "#f3f1dc", a: 0.32, b: 0.56, soft: 0.06,
          layers: [
            { shape: "rect", u0: 0.1, u1: 1, v0: 0.36, v1: 0.5, col: "#173a6e", soft: 0.03, speck: 0, on: true, face: "top", name: "Полоса через глаз" },
            { shape: "ellipse", u0: 0.42, u1: 1, v0: 0.8, v1: 1, col: "#1c3b66", soft: 0.05, speck: 0, on: true, face: "top", name: "Горло" },
            { shape: "rect", u0: 0.15, u1: 1, v0: 0.38, v1: 0.5, col: "#1f2938", soft: 0.17, speck: 0.38, on: true, face: "top", name: "Полоса через глаз" },
            { shape: "ellipse", u0: 0.15, u1: 1, v0: 0.16, v1: 0.34, col: "#ffffff", soft: 0.04, speck: 0, on: true, face: "top", name: "Полоса через глаз" },
            { shape: "ellipse", u0: 0, u1: 0.3, v0: 0, v1: 0.48, col: "#947871", soft: 0.37, speck: 0, on: true, face: "top", name: "Затылок" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "cone", len: 0.1, depth: 0.06, w: 0.045, curve: 0.05, hook: 0, taper: 1, angle: 0, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#3a3a3c", upperTip: "#222224", lower: "#4a4a4c", lowerTip: "#222224", cere: "#d9b13a", cereSize: 0, tipSize: 0.3 }
      },
      tail: {
        type: "square", len: 0.43, w: 0.075, count: 5, fan: 29, pitch: -5, shape: 0.14, tip: 0.15, droop: 0.08, root: 0.025, covert: 0.37, covertW: 1.18, attach: 0.035,
        colors: { base: "#4b7fd0", mid: "#4b7fd0", tip: "#2d5aa8", tipSize: 0.18, under: "#b9c3d6", bars: 5, barCol: "#01245a", layers: [] }
      },
      wings: {
        type: "round", span: 0.55, arm: 0.3, fore: 0.32, sweep0: -8, sweep1: 4, sweep2: 24, dihedral: 2, chord: 0.38, primLen: 0.36, primCount: 9, secCount: 8, tertials: 3, pointed: 0.25, splay: 6, droop: 0.12, covertRows: 3, pos: 0.8, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#4f86d8", greater: "#3568b8", secondary: "#4577c6", primary: "#2f5ba6", tip: "#e9eef5", tipSize: 0.1, under: "#d3d9e2", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#f0f4fa", barOn: true, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.14, thick: 0.011, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#58626e", claw: "#2a2018" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 2.15, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0.12, fold: 1, roll: -94, shSweep: 88, elFold: -164, wrFold: 164, wingPitch: -2, wingTuck: -6, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 40, tipLift: 15, tipFlex: 34, tipLag: 0.13 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 0, tipFlex: 0 }
      }
    },

    robin: {
      name: "Малиновка",
      size: 0.14,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "plump", len: 0.73, w: 1.9, h: 1.57, chest: 0.12, rear: 0, sag: 0.1, arch: 0, tilt: 28, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: "#7a6a48", mid: "#8a7a58", bot: "#ece6d8", a: 0.38, b: 0.65, soft: 0.12,
          layers: [{ shape: "ellipse", u0: 0.52, u1: 1, v0: 0.38, v1: 1, col: "#e0602a", soft: 0.12, speck: 0, on: true, face: "top", name: "Грудь" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "short", len: 0.14, segs: 3, a0: 55, a1: 30, s: 61, thick0: 0.12, thick1: 0.06, w: 0.84, attach: 0.82, drop: 0.2, seg: 11,
        colors: { top: "#7a6a48", mid: "#e0602a", bot: "#e0602a", a: 0.28, b: 0.45, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "round", size: 0.15, len: 1, w: 1, h: 1.06, forehead: 0.2, crown: 0.1, cheeks: 0, snout: 0, square: 2, offsetZ: 0.28, offsetY: -0.06, beakFit: 1, pitch: 2, seg: 14, rings: 10,
        stations: [[-0.16, 0.34, 0.34, 0], [0.13, 0.88, 0.92, 0.01], [0.29, 1, 1, 0.02], [0.48, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.21, col: "#120e0a", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: { top: "#7a6a48", mid: "#e0602a", bot: "#e0602a", a: 0.36, b: 0.52, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      beak: {
        type: "thin", len: 0.17, depth: 0.04, w: 0.03, curve: 0.04, hook: 0, taper: 0.9, angle: 0, lowerLen: 0.95, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#3a3028", upperTip: "#221c16", lower: "#4a4034", lowerTip: "#221c16", cere: "#d9b13a", cereSize: 0, tipSize: 0.25 }
      },
      tail: {
        type: "square", len: 0.48, w: 0.08, count: 8, fan: 14, pitch: -4, shape: 0, tip: 0.15, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#6a5a3e", mid: "#6a5a3e", tip: "#4e4230", tipSize: 0, under: "#a89c88", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "round", span: 0.61, arm: 0.341, fore: 0.359, sweep0: -6, sweep1: 3, sweep2: 16, dihedral: 4, chord: 0.44, primLen: 0.47, primCount: 9, secCount: 8, tertials: 3, pointed: 0.25, splay: 1, droop: 0.32, covertRows: 3, pos: 0.8, up: 0.54, secAngle: 0, shIn: 0.01,
        colors: { covert: "#7a6a48", greater: "#6a5a3e", secondary: "#66563b", primary: "#5a4c34", tip: "#463b28", tipSize: 0.12, under: "#cfc6b4", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.15, thick: 0.012, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#5a4a40", claw: "#2a2018" },
      plumage: {
        on: true, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 48, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 4, liftVar: 0.3, spread: 13, embed: 0, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.35, lenFront: 0.1, sizeVar: 0.2, widScale: 0.65, flutter: 1.65, wave: 1.65, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -84, shSweep: 56, elFold: -164, wrFold: 164, wingPitch: -3, wingTuck: -25, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 31, tipLift: 11, tipFlex: 22, tipLag: 0.2 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 0, tipFlex: 0 }
      }
    },

    bullfinch: {
      name: "Снегирь",
      size: 0.17,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "plump", len: 0.6, w: 1.9, h: 1.6, chest: 0.12, rear: 0, sag: 0.1, arch: 0, tilt: 22, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: "#7e8489", mid: "#a6625a", bot: "#d9453b", a: 0.36, b: 0.52, soft: 0.12,
          layers: [
            { shape: "ellipse", u0: 0.45, u1: 1, v0: 0.38, v1: 1, col: "#e0453a", soft: 0.12, speck: 0, on: true, face: "top", name: "Грудь" },
            { shape: "rect", u0: 0, u1: 0.18, v0: 0, v1: 0.42, col: "#f1efe9", soft: 0.06, speck: 0, on: true, face: "top", name: "Надхвостье" },
            { shape: "rect", u0: 0, u1: 0.2, v0: 0.65, v1: 1, col: "#f1efe9", soft: 0.06, speck: 0, on: true, face: "top", name: "Подхвостье" },
            { name: "Спина", shape: "ellipse", u0: 0.4, u1: 1, v0: 0, v1: 0.34, col: "#111014", soft: 0.135, speck: 0, on: true, face: "top" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "short", len: 0.11, segs: 3, a0: 55, a1: 30, s: 90, thick0: 0.065, thick1: 0.055, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#7e8489", mid: "#e0453a", bot: "#e0453a", a: 0.24, b: 0.42, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "round", size: 0.13, len: 1, w: 1, h: 1, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.14, offsetY: -0.02, beakFit: 0.9, pitch: -6, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#150f08", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#18181c", mid: "#1e1e22", bot: "#df4a3e", a: 0.42, b: 0.6, soft: 0.07,
          layers: [{ shape: "ellipse", u0: 0.22, u1: 0.78, v0: 0.44, v1: 0.9, col: "#e0453a", soft: 0.08, speck: 0, on: true, face: "top", name: "Щека" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "cone", len: 0.1, depth: 0.035, w: 0.04, curve: 0.25, hook: 0, taper: 1, angle: 0, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#1e1e1e", upperTip: "#101010", lower: "#222222", lowerTip: "#101010", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "square", len: 0.5, w: 0.08, count: 8, fan: 14, pitch: -4, shape: 0, tip: 0.15, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#18181c", mid: "#18181c", tip: "#18181c", tipSize: 0, under: "#3a3a3e", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "round", span: 0.55, arm: 0.3, fore: 0.32, sweep0: -8, sweep1: 4, sweep2: 24, dihedral: 4, chord: 0.38, primLen: 0.36, primCount: 9, secCount: 8, tertials: 3, pointed: 0.25, splay: 6, droop: 0.12, covertRows: 3, pos: 0.78, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#1c1c20", greater: "#1c1c20", secondary: "#24242a", primary: "#18181c", tip: "#2a2a30", tipSize: 0.1, under: "#4a4a50", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#f2f2f2", barOn: true, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.12, thick: 0.011, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#3a2e26", claw: "#2a2018" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1.65, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0.14, fold: 1, roll: -105, shSweep: 61, elFold: -164, wrFold: 164, wingPitch: -1, wingTuck: -13, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.002 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 40, tipLift: 30, tipFlex: 25, tipLag: 0.13 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: -1, tipFlex: 20 }
      }
    },

    pigeon: {
      name: "Голубь сизый",
      size: 0.32,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "pigeon", len: 1, w: 1.34, h: 1.05, chest: 0.18, rear: -0.52, sag: 0.38, arch: 0.06, tilt: 21, square: 2, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: "#8f98a3", mid: "#9aa3ad", bot: "#5b636b", a: 0.34, b: 0.62, soft: 0.24,
          layers: [
            { shape: "rect", u0: 0.32, u1: 0.19, v0: 0, v1: 0.4, col: "#2d3134", soft: 0.18, speck: 0, on: true, face: "top", name: "Надхвостье" },
            { name: "Грудь", shape: "ellipse", u0: 0.79, u1: 1, v0: 0.1, v1: 1, col: "#6d68ac", soft: 0.12, speck: 0, on: true, face: "top" },
            { name: "Грудь", shape: "ellipse", u0: 0.92, u1: 1, v0: 0, v1: 1, col: "#467c65", soft: 0.12, speck: 0, on: true, face: "top" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "short", len: 0.2, segs: 3, a0: 55, a1: 30, s: 0, thick0: 0.12, thick1: 0.09, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: {
          top: "#5d6a74", mid: "#5d6a74", bot: "#5d6a74", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { shape: "ellipse", u0: 0.15, u1: 0.85, v0: 0.15, v1: 0.85, col: "#3f9a78", soft: 0.14, speck: 0, on: true, face: "top", name: "Перелив" },
            { shape: "rect", u0: 0.28, u1: 0.55, v0: 0, v1: 1, col: "#9a58b3", soft: 0.08, speck: 0, on: true, face: "top", name: "Ошейник" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      head: {
        type: "round", size: 0.12, len: 1, w: 1, h: 1, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -6, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#d4551c", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#6b7681", mid: "#78828d", bot: "#7e8892", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { name: "Горло", shape: "ellipse", u0: 0.38, u1: 1, v0: 0.72, v1: 1, col: "#13151b", soft: 0.05, speck: 0, on: true, face: "top" },
            { name: "Затылок", shape: "ellipse", u0: 0, u1: 0.34, v0: 0, v1: 0.58, col: "#48895f", soft: 0.4, speck: 0, on: true, face: "top" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "cone", len: 0.09, depth: 0.05, w: 0.04, curve: 0.05, hook: 0, taper: 0.7, angle: 0, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#5a5a5e", upperTip: "#333336", lower: "#6a6a6e", lowerTip: "#333336", cere: "#eef0f2", cereSize: 0.3, tipSize: 0.2 }
      },
      tail: {
        type: "round", len: 0.5, w: 0.09, count: 9, fan: 26, pitch: -4, shape: 0.35, tip: 0.1, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#7b858e", mid: "#394047", tip: "#2c3036", tipSize: 0.22, under: "#181c20", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "round", span: 0.95, arm: 0.29, fore: 0.33, sweep0: -4, sweep1: 8, sweep2: 32, dihedral: 4, chord: 0.5, primLen: 0.42, primCount: 9, secCount: 8, tertials: 3, pointed: 0.24, splay: 10, droop: 0.24, covertRows: 3, pos: 0.8, up: 0.68, secAngle: -10, shIn: 0,
        colors: { covert: "#9aa3ad", greater: "#8a939e", secondary: "#383d43", primary: "#282d33", tip: "#23282e", tipSize: 0.16, under: "#b9c0c9", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#2c3036", barOn: true, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.22, thick: 0.02, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#c7546a", claw: "#2a2018" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -105, shSweep: 68, elFold: -164, wrFold: 164, wingPitch: -7, wingTuck: -11, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 32, tipLift: 11, tipFlex: 27, tipLag: 0.19 },
        glide: { speed: 1.55, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 12, tipFlex: 8.5 }
      }
    },

    crow: {
      name: "Ворон",
      size: 0.55,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "raptor", len: 1.04, w: 1.27, h: 1.23, chest: 0.08, rear: -0.38, sag: -0.04, arch: -0.48, tilt: 28, square: 2.1, seg: 20, rings: 11,
        stations: [[0, 0.03, 0.04, 0.05], [0.1, 0.09, 0.1, 0.03], [0.3, 0.15, 0.16, 0], [0.55, 0.18, 0.19, 0], [0.78, 0.17, 0.19, 0], [0.94, 0.11, 0.13, 0.01], [1, 0.04, 0.05, 0.03]],
        colors: { top: "#1b1e26", mid: "#20242e", bot: "#262a34", a: 0.34, b: 0.62, soft: 0.25, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      neck: {
        type: "thick", len: 0.24, segs: 3, a0: 55, a1: 25, s: 8, thick0: 0.16, thick1: 0.13, w: 0.96, attach: 0.86, drop: 0.2, seg: 14,
        colors: {
          top: "#1b1e26", mid: "#20242e", bot: "#262a34", a: 0.34, b: 0.62, soft: 0.15,
          layers: [{ shape: "ellipse", u0: 0.15, u1: 0.85, v0: 0.2, v1: 0.85, col: "#2b3142", soft: 0.16, speck: 0, on: true, face: "top", name: "Перелив шеи" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      head: {
        type: "crow", size: 0.155, len: 1.18, w: 0.96, h: 1.02, forehead: 0.38, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -10, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.16, col: "#2a1a10", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: { top: "#1d2029", mid: "#20242e", bot: "#262a34", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      beak: {
        type: "raven", len: 0.23, depth: 0.115, w: 0.075, curve: 0.12, hook: 0.12, taper: 0.82, angle: -2, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#14161a", upperTip: "#0c0d10", lower: "#1a1c22", lowerTip: "#0c0d10", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "wedge", len: 0.78, w: 0.08, count: 9, fan: 22, pitch: -4, shape: 0.58, tip: 0.35, droop: 0.05, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#171a21", mid: "#171a21", tip: "#12141a", tipSize: 0.15, under: "#22262e", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "broad", span: 1.12, arm: 0.265, fore: 0.285, sweep0: -5, sweep1: 7, sweep2: 29, dihedral: 3, chord: 0.6, primLen: 0.63, primCount: 10, secCount: 10, tertials: 3, pointed: 0.52, splay: 19, droop: 0.22, covertRows: 3, pos: 0.8, up: 0.56, secAngle: 0, shIn: 0.025,
        colors: { covert: "#22262f", greater: "#1e222a", secondary: "#1a1d24", primary: "#15171d", tip: "#101217", tipSize: 0.1, under: "#2a2e38", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "medium", len: 0.34, thick: 0.024, toeLen: 0.13, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#15171c", claw: "#0b0b0d" },
      plumage: {
        on: true, type: "fluffy", zone: "custom", u0: 0.08, u1: 0.94, v0: 0.1, v1: 1, count: 117, seed: 22, len: 0.085, wid: 0.046, tip: 0.52, droop: 0.05, camber: 0.23, lift: 22, liftVar: 0.28, spread: 20, embed: 0.008, lenBack: 1.25, lenSide: 1.35, lenChest: 0.65, lenRear: 1.15, lenFront: 0.4, sizeVar: 0.26, widScale: 0.4, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#1a1a1f", tip: "#24262e", tipSize: 0.25, under: "#20222d", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: true, type: "fluffy", followLeg: true, count: 10, rows: 4, rowStep: 0.09, drop: -0.06, ringScale: 1.05, seed: 1, len: 0.08, wid: 0.039, tip: 0.34, droop: 0.04, camber: 0.26, flare: 32, flareVar: 0.22, sweep: 41, twist: -24, spreadVar: 0.15, lenVar: 0, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#101219", tip: "#404354", tipSize: 0.22, under: "#4a4f5e", bars: 0, barCol: "#13141b", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -99, shSweep: 66, elFold: -164, wrFold: 164, wingPitch: -11, wingTuck: -7, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 3.1, amp: 42, up: 10, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 8, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 29, tipLift: 7, tipFlex: 42, tipLag: 0.12 },
        glide: { speed: 1.3, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 9, tipFlex: 20 }
      }
    },

    hoodedcrow: {
      name: "Ворона серая",
      size: 0.45,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "songbird", len: 1.05, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 18, square: 2, seg: 16, rings: 16,
        stations: [[0, 0.02, 0.03, 0.06], [0.1, 0.08, 0.1, 0.04], [0.28, 0.15, 0.17, 0], [0.52, 0.19, 0.21, -0.01], [0.76, 0.17, 0.2, 0], [0.93, 0.11, 0.14, 0.02], [1, 0.04, 0.06, 0.04]],
        colors: {
          top: "#767a80", mid: "#7d8186", bot: "#888c92", a: 0.34, b: 0.62, soft: 0.25,
          layers: [{ shape: "ellipse", u0: 0.76, u1: 1, v0: 0.3, v1: 1, col: "#1c1c20", soft: 0.14, speck: 0, on: true, face: "top", name: "Перед груди" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "thick", len: 0.22, segs: 3, a0: 60, a1: 45, s: 0, thick0: 0.145, thick1: 0.13, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: {
          top: "#1c1c20", mid: "#5a5e64", bot: "#26262b", a: 0.34, b: 0.62, soft: 0.15,
          layers: [{ shape: "rect", u0: 0, u1: 0.45, v0: 0, v1: 1, col: "#7d8186", soft: 0.12, speck: 0, on: true, face: "top", name: "Воротник" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      head: {
        type: "crow", size: 0.15, len: 1.15, w: 0.95, h: 1.05, forehead: 0.4, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -8, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#0c0a08", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: { top: "#1a1a1e", mid: "#1e1e22", bot: "#222226", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      beak: {
        type: "cone", len: 0.19, depth: 0.11, w: 0.075, curve: 0.08, hook: 0.1, taper: 0.75, angle: 0, lowerLen: 0.92, lowerDepth: 0.8, seg: 12, rings: 9,
        colors: { upper: "#1c1c1e", upperTip: "#0c0c0e", lower: "#222224", lowerTip: "#0c0c0e", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "round", len: 0.7, w: 0.09, count: 9, fan: 26, pitch: -4, shape: 0.35, tip: 0.1, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#18181c", mid: "#18181c", tip: "#101014", tipSize: 0, under: "#2c2c32", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "broad", span: 0.78, arm: 0.284, fore: 0.306, sweep0: -8, sweep1: -3, sweep2: 0, dihedral: 6, chord: 0.48, primLen: 0.75, primCount: 10, secCount: 12, tertials: 4, pointed: 0.16, splay: 22, droop: 0.14, covertRows: 3, pos: 0.76, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#1c1c22", greater: "#1a1a20", secondary: "#16161c", primary: "#101015", tip: "#0c0c10", tipSize: 0.08, under: "#4a4a52", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "medium", len: 0.31, thick: 0.022, toeLen: 0.13, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#1a1a1c", claw: "#2a2018" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -103, shSweep: 75, elFold: -164, wrFold: 164, wingPitch: -10, wingTuck: -5, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.016 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 40, tipLift: 7, tipFlex: 60, tipLag: 0.12 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 0, tipFlex: 20 }
      }
    },

    eagle: {
      name: "Белоголовый орлан",
      size: 0.8,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "raptor", len: 1.05, w: 1, h: 1, chest: 0.06, rear: 0, sag: 0, arch: 0, tilt: 36, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.03, 0.04, 0.05], [0.1, 0.09, 0.1, 0.03], [0.3, 0.15, 0.16, 0], [0.55, 0.18, 0.19, 0], [0.78, 0.17, 0.19, 0], [0.94, 0.11, 0.13, 0.01], [1, 0.04, 0.05, 0.03]],
        colors: { top: "#4a3220", mid: "#4f3624", bot: "#53392a", a: 0.34, b: 0.62, soft: 0.28, layers: [], pattern: { type: "streaks", col: "#2e1e12", scale: 7, amount: 0.3, v0: 0, v1: 1 } }
      },
      neck: {
        type: "thick", len: 0.22, segs: 3, a0: 60, a1: 45, s: 0, thick0: 0.125, thick1: 0.115, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: {
          top: "#f4f1ea", mid: "#f4f1ea", bot: "#f4f1ea", a: 0.34, b: 0.62, soft: 0.15,
          layers: [{ shape: "rect", u0: 0, u1: 0.26, v0: 0, v1: 1, col: "#4a3220", soft: 0.12, speck: 0, on: true, face: "top", name: "Переход" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      head: {
        type: "flat", size: 0.15, len: 1.1, w: 0.95, h: 1, forehead: -0.3, crown: 0, cheeks: 0.2, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -14, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.45, 0], [0.14, 0.85, 0.75, 0], [0.34, 1, 0.85, 0], [0.58, 0.9, 0.75, -0.02], [0.82, 0.65, 0.55, -0.05], [1, 0.4, 0.33, -0.08]],
        eye: { size: 0.17, col: "#1e1b10", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: { top: "#f6f3ec", mid: "#f6f3ec", bot: "#f6f3ec", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      beak: {
        type: "hook", len: 0.16, depth: 0.13, w: 0.075, curve: 0.18, hook: 0.38, taper: 0.8, angle: 0, lowerLen: 0.8, lowerDepth: 0.7, seg: 12, rings: 9,
        colors: { upper: "#f0bf2a", upperTip: "#e3a81e", lower: "#ecbb28", lowerTip: "#d9a01c", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "round", len: 0.55, w: 0.09, count: 12, fan: 26, pitch: -4, shape: 0.35, tip: 0.1, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#f4f1ea", mid: "#f4f1ea", tip: "#ece6d8", tipSize: 0, under: "#f0ece2", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "broad", span: 1.25, arm: 0.3, fore: 0.32, sweep0: -6, sweep1: 6, sweep2: 20, dihedral: 3, chord: 0.64, primLen: 0.85, primCount: 10, secCount: 12, tertials: 4, pointed: 0.12, splay: 22, droop: 0.14, covertRows: 3, pos: 0.8, up: 0.54, secAngle: 0, shIn: 0.025,
        colors: { covert: "#543621", greater: "#543a27", secondary: "#3e2a1a", primary: "#2e1f14", tip: "#201509", tipSize: 0.1, under: "#6b4a34", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "feathered", len: 0.3, thick: 0.021, toeLen: 0.14, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0.85, web: 0, col: "#f0bf2a", claw: "#222018" },
      plumage: {
        on: true, type: "sleek", zone: "chest", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 123, seed: 36, len: 0.155, wid: 0.088, tip: 1, droop: -0.09, camber: 0.23, lift: 7, liftVar: 0.2, spread: 8, embed: 0.008, lenBack: 1.1, lenSide: 1, lenChest: 0.8, lenRear: 1.2, lenFront: 0.8, sizeVar: 0.2, widScale: 0.65, flutter: 0.65, wave: 0.8, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#100d09", tip: "#41332a", tipSize: 0.25, under: "#5d4f46", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: true, type: "fluffy", followLeg: true, count: 10, rows: 4, rowStep: 0.12, drop: -0.06, ringScale: 1.18, seed: 1, len: 0.095, wid: 0.057, tip: 0.34, droop: 0.2, camber: 0.13, flare: 19, flareVar: 0.2, sweep: 15, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#000000", tip: "#6f6d67", tipSize: 0.22, under: "#26231c", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -77, shSweep: 69, elFold: -164, wrFold: 164, wingPitch: -23, wingTuck: 8, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 2.3, amp: 35, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 8, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 35, tipLift: 4, tipFlex: 57, tipLag: 0.16 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 5, tipFlex: 20 }
      }
    },

    falcon: {
      name: "Сокол",
      size: 0.8,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "raptor", len: 1.05, w: 1, h: 1, chest: 0.09, rear: -0.6, sag: 0.06, arch: -0.14, tilt: 36, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.03, 0.04, 0.05], [0.1, 0.09, 0.1, 0.03], [0.3, 0.15, 0.16, 0], [0.55, 0.18, 0.19, 0], [0.78, 0.17, 0.19, 0], [0.94, 0.11, 0.13, 0.01], [1, 0.04, 0.05, 0.03]],
        colors: {
          top: "#4a3220", mid: "#4f3624", bot: "#53392a", a: 0.34, b: 0.62, soft: 0.28,
          layers: [{ name: "Грудь", shape: "ellipse", u0: 0.56, u1: 1, v0: 0.45, v1: 1, col: "#6c4e41", soft: 0.12, speck: 0, on: true, face: "top" }],
          pattern: { type: "spots", col: "#2e1e12", scale: 35, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "thick", len: 0.25, segs: 3, a0: 60, a1: 27, s: -17, thick0: 0.14, thick1: 0.125, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#5c3f28", mid: "#4b3630", bot: "#6f5749", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "flat", size: 0.17, len: 0.82, w: 0.78, h: 0.94, forehead: 0.16, crown: -0.12, cheeks: -0.22, snout: 0.22, square: 2.55, offsetZ: 0.34, offsetY: 0, beakFit: 0, pitch: -14, seg: 14, rings: 10,
        stations: [[0, 0.34, 0.3, 0], [0.14, 0.85, 0.75, 0], [0.34, 1, 0.85, 0], [0.58, 0.9, 0.75, -0.02], [0.82, 0.65, 0.55, -0.05], [1, 0.56, 0.33, -0.08]],
        eye: { size: 0.17, col: "#1e1b10", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#4d3728", mid: "#654434", bot: "#7d5c45", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { name: "Полоса через глаз", shape: "rect", u0: 0.15, u1: 1, v0: 0.38, v1: 0.5, col: "#99766c", soft: 0.125, speck: 0.38, on: true, face: "top" },
            { name: "Полоса через глаз", shape: "rect", u0: 0.15, u1: 1, v0: 0.53, v1: 0.5, col: "#030202", soft: 0.255, speck: 0.38, on: true, face: "top" },
            { name: "Шапочка", shape: "ellipse", u0: 0.56, u1: 1, v0: 0, v1: 1, col: "#483428", soft: 0.4, speck: 0, on: true, face: "top" }
          ],
          pattern: { type: "spots", col: "#715141", scale: 23, amount: 0.52, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "hook", len: 0.095, depth: 0.09, w: 0.07, curve: 0.15, hook: 0.37, taper: 1, angle: -8, lowerLen: 0.89, lowerDepth: 0.64, seg: 12, rings: 9,
        colors: { upper: "#987867", upperTip: "#b4a39d", lower: "#5e473b", lowerTip: "#543e3b", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "round", len: 0.55, w: 0.09, count: 12, fan: 26, pitch: -4, shape: 0.35, tip: 0.1, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#5c473d", mid: "#473733", tip: "#67554c", tipSize: 0, under: "#f0ece2", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "broad", span: 1.25, arm: 0.3, fore: 0.32, sweep0: -6, sweep1: 6, sweep2: 20, dihedral: 3, chord: 0.64, primLen: 0.85, primCount: 10, secCount: 12, tertials: 4, pointed: 0.12, splay: 22, droop: 0.14, covertRows: 3, pos: 0.8, up: 0.54, secAngle: 0, shIn: 0.025,
        colors: { covert: "#543621", greater: "#806552", secondary: "#533823", primary: "#2e1f14", tip: "#201509", tipSize: 0.1, under: "#6b4a34", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "feathered", len: 0.26, thick: 0.012, toeLen: 0.14, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0.85, web: 0, col: "#4f3b30", claw: "#222018" },
      plumage: {
        on: true, type: "sleek", zone: "chest", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 123, seed: 36, len: 0.155, wid: 0.088, tip: 1, droop: -0.09, camber: 0.23, lift: 7, liftVar: 0.2, spread: 8, embed: 0.008, lenBack: 1.1, lenSide: 1, lenChest: 0.8, lenRear: 1.2, lenFront: 0.8, sizeVar: 0.2, widScale: 0.65, flutter: 0.65, wave: 0.8, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#100d09", tip: "#43352d", tipSize: 0.25, under: "#d9a687", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: true, type: "fluffy", followLeg: true, count: 10, rows: 4, rowStep: 0.12, drop: -0.06, ringScale: 1.18, seed: 1, len: 0.095, wid: 0.057, tip: 0.34, droop: 0.2, camber: 0.13, flare: 19, flareVar: 0.2, sweep: 15, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#000000", tip: "#6f6d67", tipSize: 0.22, under: "#26231c", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -77, shSweep: 69, elFold: -164, wrFold: 164, wingPitch: -23, wingTuck: 8, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 2.3, amp: 35, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 8, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 35, tipLift: 4, tipFlex: 57, tipLag: 0.16 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 5, tipFlex: 20 }
      }
    },

    mallard: {
      name: "Кряква (селезень)",
      size: 0.32,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "duck", len: 1.21, w: 1.16, h: 1.07, chest: 0.21, rear: 0.06, sag: -0.18, arch: 0, tilt: 10, square: 2.4, seg: 16, rings: 16,
        stations: [[0, 0.03, 0.04, 0.07], [0.1, 0.09, 0.08, 0.05], [0.3, 0.17, 0.14, 0], [0.55, 0.2, 0.16, -0.01], [0.78, 0.17, 0.15, 0], [0.94, 0.1, 0.1, 0.03], [1, 0.04, 0.05, 0.05]],
        colors: {
          top: "#8e8b84", mid: "#b5b2aa", bot: "#d8d5ce", a: 0.35, b: 0.55, soft: 0.15,
          layers: [
            { shape: "ellipse", u0: 0.72, u1: 1, v0: 0.22, v1: 1, col: "#6a3a28", soft: 0.1, speck: 0, on: true, face: "top", name: "Грудь" },
            { shape: "rect", u0: 0, u1: 0.18, v0: 0, v1: 1, col: "#16161a", soft: 0.06, speck: 0, on: true, face: "top", name: "Надхвостье" }
          ],
          pattern: { type: "bars", col: "#ada9a0", scale: 22, amount: 0.3, v0: 0.2, v1: 1 }
        }
      },
      neck: {
        type: "medium", len: 0.36, segs: 3, a0: 60, a1: 40, s: 0, thick0: 0.11, thick1: 0.08, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: {
          top: "#1f6b3a", mid: "#1f6b3a", bot: "#1f6b3a", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { shape: "rect", u0: 0.08, u1: 0.26, v0: 0, v1: 1, col: "#f4f4f2", soft: 0.04, speck: 0, on: true, face: "top", name: "Ошейник" },
            { shape: "rect", u0: 0, u1: 0.1, v0: 0, v1: 1, col: "#6a3a28", soft: 0.05, speck: 0, on: true, face: "top", name: "Зоб" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      head: {
        type: "duck", size: 0.14, len: 1.45, w: 0.95, h: 0.95, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -4, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.85, 0.9, 0.01], [0.34, 1, 0.95, 0], [0.6, 0.8, 0.7, -0.02], [0.85, 0.6, 0.5, -0.05], [1, 0.5, 0.4, -0.07]],
        eye: { size: 0.17, col: "#14100a", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#1f7a3e", mid: "#1f7a3e", bot: "#1f7a3e", a: 0.34, b: 0.62, soft: 0.15,
          layers: [{ shape: "ellipse", u0: 0, u1: 0.9, v0: 0, v1: 0.26, col: "#2e9a52", soft: 0.08, speck: 0, on: true, face: "top", name: "Шапочка" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "flat", len: 0.19, depth: 0.045, w: 0.085, curve: 0, hook: 0, taper: 0.15, angle: 0, lowerLen: 0.97, lowerDepth: 0.9, seg: 12, rings: 9,
        colors: { upper: "#d8c43a", upperTip: "#1c1c14", lower: "#cdb830", lowerTip: "#1c1c14", cere: "#d9b13a", cereSize: 0, tipSize: 0.1 }
      },
      tail: {
        type: "short", len: 0.26, w: 0.09, count: 10, fan: 30, pitch: -4, shape: 0.2, tip: 0.2, droop: 0.05, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#e8e8e4", mid: "#c8c6c0", tip: "#e8e8e4", tipSize: 0.1, under: "#d8d6d0", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "duck", span: 1.03, arm: 0.28, fore: 0.3, sweep0: -8, sweep1: -3, sweep2: 0, dihedral: 3, chord: 0.36, primLen: 0.45, primCount: 10, secCount: 9, tertials: 3, pointed: 0.5, splay: 2, droop: 0.1, covertRows: 3, pos: 0.75, up: 0.56, secAngle: 0, shIn: 0.015,
        colors: { covert: "#8a8780", greater: "#7a766e", secondary: "#3a64b0", primary: "#5a5750", tip: "#f0f0ee", tipSize: 0.1, under: "#e4e2de", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#f4f4f2", barOn: true, speculum: "#2f5fc8", specOn: true, specSize: 0.6, layers: [] }
      },
      legs: { on: true, type: "webbed", len: 0.2, thick: 0.022, toeLen: 0.16, toes: 3, back: 0, x: 0.08, t: 0.46, feathered: 0, web: 1, col: "#e8892a", claw: "#3a2a18" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -91, shSweep: 66, elFold: -164, wrFold: 164, wingPitch: -19, wingTuck: 8, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 38, tipLift: 8, tipFlex: 49, tipLag: 0.08 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 0, tipFlex: 0 }
      }
    },

    owl: {
      name: "Сова",
      size: 0.38,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "upright", len: 0.95, w: 1.1, h: 1.1, chest: 0.1, rear: -0.11, sag: 0, arch: 0, tilt: 58, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.04, 0.05, 0.04], [0.12, 0.12, 0.13, 0.02], [0.3, 0.19, 0.2, 0], [0.55, 0.23, 0.24, 0], [0.78, 0.2, 0.22, 0], [0.94, 0.12, 0.14, 0.01], [1, 0.05, 0.06, 0.02]],
        colors: {
          top: "#8a6a48", mid: "#b89f7c", bot: "#e4d6b8", a: 0.3, b: 0.55, soft: 0.16,
          layers: [{ shape: "ellipse", u0: 0.45, u1: 1, v0: 0.45, v1: 1, col: "#e8dcc0", soft: 0.14, speck: 0.22, on: true, face: "top", name: "Грудь" }],
          pattern: { type: "spots", col: "#4a3422", scale: 9, amount: 0.45, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "thick", len: 0.22, segs: 3, a0: 60, a1: 45, s: 15, thick0: 0.19, thick1: 0.165, w: 1.04, attach: 0.86, drop: 0.16, seg: 12,
        colors: { top: "#8a6a48", mid: "#b89f7c", bot: "#e4d6b8", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "owl", size: 0.185, len: 1.02, w: 1.18, h: 1.12, forehead: 0.06, crown: -0.1, cheeks: -0.06, snout: 0.8, square: 2.1, offsetZ: 0.4, offsetY: -0.24, beakFit: 0.9, pitch: 0, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#e0a920", ring: "#2a1a0e", ringOn: true, u: 0.77, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#8a6a48", mid: "#b89f7c", bot: "#e6dbc4", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { shape: "ellipse", u0: 0.25, u1: 0.92, v0: 0.18, v1: 0.85, col: "#4a3422", soft: 0.08, speck: 0, on: true, face: "top", name: "Обод диска" },
            { shape: "ellipse", u0: 0.36, u1: 0.92, v0: 0.22, v1: 0.78, col: "#f1e8d4", soft: 0.12, speck: 0, on: true, face: "top", name: "Лицевой диск" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "hook", len: 0.07, depth: 0.06, w: 0.05, curve: 0.35, hook: 0.3, taper: 1, angle: 0, lowerLen: 0.8, lowerDepth: 0.72, seg: 12, rings: 10,
        colors: { upper: "#d8c9a0", upperTip: "#8a7a58", lower: "#d8c9a0", lowerTip: "#8a7a58", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "square", len: 0.4, w: 0.08, count: 8, fan: 14, pitch: -4, shape: 0, tip: 0.15, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#8a6a48", mid: "#8a6a48", tip: "#e4d6b8", tipSize: 0.12, under: "#e4d6b8", bars: 3, barCol: "#4a3422", layers: [] }
      },
      wings: {
        type: "broad", span: 1.2, arm: 0.313, fore: 0.337, sweep0: -5, sweep1: 6, sweep2: 25, dihedral: 14, chord: 0.62, primLen: 0.66, primCount: 10, secCount: 12, tertials: 4, pointed: 0.38, splay: 19, droop: 0.2, covertRows: 3, pos: 0.8, up: 0.38, secAngle: 0, shIn: 0.035,
        colors: { covert: "#8a6a48", greater: "#7a5a3a", secondary: "#7a5a3a", primary: "#6a4c30", tip: "#e4d6b8", tipSize: 0.1, under: "#e8dcc2", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#f0e8d8", barOn: true, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "feathered", len: 0.3, thick: 0.021, toeLen: 0.14, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0.85, web: 0, col: "#d8c9a0", claw: "#2a2018" },
      plumage: {
        on: true, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 142, seed: 1, len: 0.14, wid: 0.052, tip: 0.55, droop: -0.04, camber: 0.14, lift: 7, liftVar: 0.3, spread: 0, embed: 0, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#52463d", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: true, type: "fluffy", followLeg: true, count: 12, rows: 4, rowStep: 0.09, drop: -0.06, ringScale: 1.15, seed: 1, len: 0.09, wid: 0.055, tip: 1, droop: -0.02, camber: 0.38, flare: 11, flareVar: 0.2, sweep: 15, twist: 8, spreadVar: 0, lenVar: 0.2, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -96, shSweep: 58, elFold: -164, wrFold: 164, wingPitch: -15, wingTuck: -9, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 3.2, amp: 49, up: 1, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 26, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.6, headLevel: 1, wingFlex: 40, tipLift: 24, tipFlex: 45, tipLag: 0 },
        glide: { speed: 1.85, up: 8, hand: 20, flex: 6.5, flexRate: 0.43, bank: 14, bankRate: 0.12, pitch: 17, height: 1.1, tailSpread: 37, tailPitch: 3, neck: -0.3, legs: 0.62, headLevel: 1, tipLift: 0, tipFlex: 20 }
      }
    },

    heron: {
      name: "Серая цапля",
      size: 0.9,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "heron", len: 1.15, w: 0.8, h: 0.85, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 32, square: 2, seg: 16, rings: 16,
        stations: [[0, 0.015, 0.02, 0.05], [0.1, 0.05, 0.06, 0.03], [0.3, 0.1, 0.11, 0], [0.55, 0.13, 0.14, 0], [0.78, 0.12, 0.13, 0], [0.94, 0.08, 0.09, 0.01], [1, 0.03, 0.04, 0.02]],
        colors: { top: "#a3adb7", mid: "#c5cdd4", bot: "#e8ebee", a: 0.4, b: 0.65, soft: 0.2, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      neck: {
        type: "long", len: 0.95, segs: 4, a0: 65, a1: 64, s: -36, thick0: 0.07, thick1: 0.045, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#dfe4e8", mid: "#e8ebee", bot: "#e8ebee", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "streaks", col: "#4a525c", scale: 8, amount: 0.3, v0: 0.6, v1: 1 } }
      },
      head: {
        type: "thin", size: 0.09, len: 1.7, w: 0.75, h: 0.8, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -3, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.85, 0.9, 0.01], [0.34, 1, 0.95, 0], [0.6, 0.8, 0.7, -0.02], [0.85, 0.6, 0.5, -0.05], [1, 0.5, 0.4, -0.07]],
        eye: { size: 0.2, col: "#e0c020", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#eef0f2", mid: "#eef0f2", bot: "#eef0f2", a: 0.34, b: 0.62, soft: 0.15,
          layers: [
            { shape: "rect", u0: 0.05, u1: 0.85, v0: 0.25, v1: 0.46, col: "#18181c", soft: 0.05, speck: 0, on: true, face: "top", name: "Полоса через глаз" },
            { shape: "ellipse", u0: 0, u1: 0.32, v0: 0, v1: 0.45, col: "#18181c", soft: 0.06, speck: 0, on: true, face: "top", name: "Затылок" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "long", len: 0.45, depth: 0.06, w: 0.04, curve: 0, hook: 0, taper: 0.9, angle: 0, lowerLen: 0.97, lowerDepth: 0.85, seg: 12, rings: 9,
        colors: { upper: "#e6b03a", upperTip: "#c88a22", lower: "#e8b83e", lowerTip: "#c88a22", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "short", len: 0.3, w: 0.09, count: 10, fan: 30, pitch: -4, shape: 0.2, tip: 0.2, droop: 0.05, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#a3adb7", mid: "#a3adb7", tip: "#8a949e", tipSize: 0, under: "#c0c8d0", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "broad", span: 1, arm: 0.299, fore: 0.321, sweep0: -6, sweep1: 4, sweep2: 19, dihedral: 6, chord: 0.62, primLen: 0.85, primCount: 10, secCount: 12, tertials: 4, pointed: 0.12, splay: 23, droop: 0.14, covertRows: 3, pos: 0.8, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#a8b2bc", greater: "#98a2ac", secondary: "#8a949e", primary: "#2a2e34", tip: "#1c1f24", tipSize: 0.3, under: "#c8d0d8", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "long", len: 1, thick: 0.017, toeLen: 0.22, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#5e5a44", claw: "#1c1a14" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -71, shSweep: 54, elFold: -164, wrFold: 164, wingPitch: -20, wingTuck: 8, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 2.2, amp: 36, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.06, height: 1.1, pitch: 11, burst: 0.12, burstPeriod: 8, tailSpread: 22, tailPitch: 6, neck: 0.45, legs: 0.9, headLevel: 1, wingFlex: 37, tipLift: 18, tipFlex: 58, tipLag: 0.16 },
        glide: { speed: 2.15, up: 5, hand: 5, flex: 6.5, flexRate: 0.47, bank: 15, bankRate: 0.12, pitch: 9, height: 1.1, tailSpread: 24, tailPitch: 7, neck: 0.4, legs: 0.72, headLevel: 1, tipLift: 12, tipFlex: 20 }
      }
    },

    macaw: {
      name: "Попугай ара",
      size: 0.45,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "parrot", len: 1, w: 0.95, h: 1, chest: 0.05, rear: 0, sag: 0, arch: 0, tilt: 46, square: 2.1, seg: 16, rings: 16,
        stations: [[0, 0.03, 0.04, 0.05], [0.1, 0.09, 0.1, 0.03], [0.3, 0.15, 0.16, 0], [0.55, 0.18, 0.19, 0], [0.78, 0.17, 0.19, 0], [0.94, 0.11, 0.13, 0.01], [1, 0.04, 0.05, 0.03]],
        colors: {
          top: "#d8261c", mid: "#dc2b1d", bot: "#e0301e", a: 0.34, b: 0.62, soft: 0.2,
          layers: [
            { shape: "rect", u0: 0, u1: 0.2, v0: 0, v1: 0.45, col: "#2a58c8", soft: 0.06, speck: 0, on: true, face: "top", name: "Надхвостье" },
            { shape: "rect", u0: 0, u1: 0.2, v0: 0.62, v1: 1, col: "#2a58c8", soft: 0.06, speck: 0, on: true, face: "top", name: "Подхвостье" }
          ],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "thick", len: 0.22, segs: 3, a0: 60, a1: 45, s: 0, thick0: 0.17, thick1: 0.13, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#d8261c", mid: "#dc2b1d", bot: "#e0301e", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "parrot", size: 0.17, len: 0.95, w: 1, h: 1.1, forehead: 0.25, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -4, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.15, col: "#000000", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#d8261c", mid: "#dc2b1d", bot: "#e0301e", a: 0.34, b: 0.62, soft: 0.15,
          layers: [{ shape: "ellipse", u0: 0.36, u1: 0.9, v0: 0.24, v1: 0.72, col: "#f4efe6", soft: 0.06, speck: 0, on: true, face: "top", name: "Маска" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "parrot", len: 0.15, depth: 0.14, w: 0.085, curve: 0.3, hook: 0.45, taper: 0.55, angle: 0, lowerLen: 0.7, lowerDepth: 0.9, seg: 12, rings: 9,
        colors: { upper: "#efe7d8", upperTip: "#2a2a2e", lower: "#2a2a2e", lowerTip: "#1a1a1e", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "long", len: 1.15, w: 0.07, count: 8, fan: 8, pitch: -4, shape: 0.6, tip: 0.35, droop: 0.05, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#d8261c", mid: "#d8261c", tip: "#2a58c8", tipSize: 0.5, under: "#e4a01e", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "pointed", span: 1.04, arm: 0.26, fore: 0.28, sweep0: -4, sweep1: 12, sweep2: 40, dihedral: 3, chord: 0.46, primLen: 0.55, primCount: 10, secCount: 8, tertials: 3, pointed: 1, splay: 0, droop: 0.1, covertRows: 3, pos: 0.8, up: 0.62, secAngle: 0, shIn: 0,
        colors: { covert: "#f0c02a", greater: "#2a8a4a", secondary: "#2a58c8", primary: "#2a58c8", tip: "#1c3c90", tipSize: 0.2, under: "#e4a01e", shoulder: "#d8261c", shoulderOn: true, shoulderSize: 0.5, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.22, thick: 0.02, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#5a5a5e", claw: "#1c1c1e" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0.46, fold: 1, roll: -92, shSweep: 66, elFold: -164, wrFold: 164, wingPitch: -8, wingTuck: 0, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 40, tipLift: 12, tipFlex: 60, tipLag: 0.25 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 7, tipFlex: 20 }
      }
    },

    gull: {
      name: "Чайка",
      size: 0.4,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "duck", len: 1.25, w: 1.05, h: 0.95, chest: 0.05, rear: 0, sag: 0.3, arch: 0, tilt: 10, square: 2.4, seg: 16, rings: 16,
        stations: [[0, 0.03, 0.04, 0.07], [0.1, 0.09, 0.08, 0.05], [0.3, 0.17, 0.14, 0], [0.55, 0.2, 0.16, -0.01], [0.78, 0.17, 0.15, 0], [0.94, 0.1, 0.1, 0.03], [1, 0.04, 0.05, 0.05]],
        colors: { top: "#e8ecef", mid: "#f2f4f6", bot: "#f8f8f8", a: 0.34, b: 0.62, soft: 0.2, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      neck: {
        type: "medium", len: 0.36, segs: 3, a0: 60, a1: 40, s: 0, thick0: 0.11, thick1: 0.08, w: 1, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#f8f8f8", mid: "#f8f8f8", bot: "#f8f8f8", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "round", size: 0.13, len: 1, w: 1, h: 1, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -6, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#14100a", ring: "#e04a2a", ringOn: true, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: { top: "#f8f8f8", mid: "#f8f8f8", bot: "#f8f8f8", a: 0.34, b: 0.62, soft: 0.15, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      beak: {
        type: "gull", len: 0.16, depth: 0.07, w: 0.05, curve: 0.04, hook: 0.2, taper: 0.8, angle: 0, lowerLen: 0.95, lowerDepth: 0.9, seg: 12, rings: 9,
        colors: { upper: "#f0c43a", upperTip: "#e04a2a", lower: "#efc23a", lowerTip: "#e04a2a", cere: "#d9b13a", cereSize: 0, tipSize: 0.14 }
      },
      tail: {
        type: "square", len: 0.5, w: 0.08, count: 8, fan: 14, pitch: -4, shape: 0, tip: 0.15, droop: 0.06, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#f8f8f8", mid: "#f8f8f8", tip: "#f8f8f8", tipSize: 0, under: "#ffffff", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "long", span: 1.11, arm: 0.3, fore: 0.3, sweep0: -4, sweep1: 9, sweep2: 35, dihedral: 4, chord: 0.68, primLen: 0.63, primCount: 10, secCount: 12, tertials: 3, pointed: 0.76, splay: 0, droop: 0.1, covertRows: 3, pos: 0.8, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#9aa4ae", greater: "#9aa4ae", secondary: "#9aa4ae", primary: "#e8ecef", tip: "#16161a", tipSize: 0.4, under: "#f4f6f8", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "medium", len: 0.4, thick: 0.022, toeLen: 0.13, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#e8a030", claw: "#2a2018" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -105, shSweep: 62, elFold: -164, wrFold: 164, wingPitch: -22, wingTuck: -15, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1 }
      }
    },

    swallow: {
      name: "Ласточка",
      size: 0.17,
      style: { flat: false, faceColor: false, jitter: 0.06, detail: 1, featherDetail: 2 },
      body: {
        type: "slim", len: 1.05, w: 1, h: 1, chest: 0, rear: 0, sag: 0, arch: 0, tilt: 8, square: 2, seg: 16, rings: 16,
        stations: [[0, 0.015, 0.02, 0.05], [0.1, 0.05, 0.06, 0.03], [0.3, 0.1, 0.11, 0], [0.55, 0.13, 0.14, 0], [0.78, 0.12, 0.13, 0], [0.94, 0.08, 0.09, 0.01], [1, 0.03, 0.04, 0.02]],
        colors: {
          top: "#1c3f7a", mid: "#8aa0b8", bot: "#f3ece0", a: 0.4, b: 0.55, soft: 0.1,
          layers: [{ shape: "ellipse", u0: 0.82, u1: 1, v0: 0.4, v1: 1, col: "#1c3f7a", soft: 0.08, speck: 0, on: true, face: "top", name: "Воротник груди" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      neck: {
        type: "short", len: 0.2, segs: 3, a0: 55, a1: 30, s: 0, thick0: 0.12, thick1: 0.09, w: 0.84, attach: 0.86, drop: 0.2, seg: 14,
        colors: { top: "#1c3f7a", mid: "#6a4052", bot: "#b6422a", a: 0.35, b: 0.5, soft: 0.1, layers: [], pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 } }
      },
      head: {
        type: "round", size: 0.13, len: 1, w: 1, h: 1, forehead: 0, crown: 0, cheeks: 0, snout: 0, square: 2, offsetZ: 0.3, offsetY: 0, beakFit: 0.9, pitch: -6, seg: 14, rings: 10,
        stations: [[0, 0.5, 0.55, 0], [0.14, 0.88, 0.92, 0.01], [0.34, 1, 1, 0.02], [0.58, 0.92, 0.9, 0], [0.82, 0.66, 0.62, -0.04], [1, 0.38, 0.36, -0.07]],
        eye: { size: 0.17, col: "#150f08", ring: "#e9e2d0", ringOn: false, u: 0.6, v: 0.43, glint: true },
        crest: { count: 0, len: 0.2, angle: 50, width: 0.04, col: "#7a5a3a", col2: "#7a5a3a" },
        colors: {
          top: "#1c3f7a", mid: "#6a4052", bot: "#b6422a", a: 0.38, b: 0.56, soft: 0.1,
          layers: [{ shape: "ellipse", u0: 0.72, u1: 1, v0: 0, v1: 0.35, col: "#b6422a", soft: 0.06, speck: 0, on: true, face: "top", name: "Лоб" }],
          pattern: { type: "none", col: "#000000", scale: 8, amount: 0.3, v0: 0, v1: 1 }
        }
      },
      beak: {
        type: "wide", len: 0.06, depth: 0.04, w: 0.075, curve: 0, hook: 0, taper: 0.7, angle: 0, lowerLen: 1, lowerDepth: 0.9, seg: 12, rings: 9,
        colors: { upper: "#1c1c20", upperTip: "#101012", lower: "#1c1c20", lowerTip: "#101012", cere: "#d9b13a", cereSize: 0, tipSize: 0.2 }
      },
      tail: {
        type: "fork", len: 0.7, w: 0.06, count: 8, fan: 26, pitch: -4, shape: -0.9, tip: 0.85, droop: 0.04, root: 0.06, covert: 0.3, covertW: 1, attach: 0.06,
        colors: { base: "#1c3f7a", mid: "#1c3f7a", tip: "#16305e", tipSize: 0, under: "#e6ddd0", bars: 0, barCol: "#2c2218", layers: [] }
      },
      wings: {
        type: "pointed", span: 0.62, arm: 0.26, fore: 0.28, sweep0: -4, sweep1: 12, sweep2: 40, dihedral: 3, chord: 0.3, primLen: 0.55, primCount: 10, secCount: 8, tertials: 3, pointed: 1, splay: 0, droop: 0.1, covertRows: 3, pos: 0.8, up: 0.5, secAngle: 0, shIn: 0.025,
        colors: { covert: "#1c3f7a", greater: "#183868", secondary: "#16305e", primary: "#122850", tip: "#0e2040", tipSize: 0.1, under: "#d8d2c8", shoulder: "#c9a03a", shoulderOn: false, shoulderSize: 0.35, bar: "#e8dcc4", barOn: false, speculum: "#3b6fd0", specOn: false, specSize: 0.5, layers: [] }
      },
      legs: { on: true, type: "short", len: 0.22, thick: 0.02, toeLen: 0.1, toes: 3, back: 1, x: 0.08, t: 0.46, feathered: 0, web: 0, col: "#4a3a30", claw: "#2a2018" },
      plumage: {
        on: false, type: "fluffy", zone: "all", u0: 0.1, u1: 0.9, v0: 0, v1: 1, count: 48, seed: 1, len: 0.14, wid: 0.055, tip: 0.55, droop: -0.04, camber: 0.14, lift: 18, liftVar: 0.3, spread: 14, embed: 0.008, lenBack: 1.25, lenSide: 1, lenChest: 0.65, lenRear: 1.15, lenFront: 0.75, sizeVar: 0.2, widScale: 0.65, flutter: 1, wave: 1, puff: 0, flex: 1,
        colors: { bodyMix: 0.75, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.25, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.14 }
      },
      legPlumage: {
        on: false, type: "fluffy", followLeg: true, count: 10, rows: 2, rowStep: 0.14, drop: 0.005, ringScale: 1.18, seed: 1, len: 0.18, wid: 0.065, tip: 0.4, droop: 0.14, camber: 0.16, flare: 18, flareVar: 0.2, sweep: 10, twist: 0, spreadVar: 0.15, lenVar: 0.15, flutter: 0.9, flex: 0.85, puff: 0,
        colors: { bodyMix: 0.65, base: "#7a5a3a", tip: "#e8dcc4", tipSize: 0.22, under: "#cfc5b0", bars: 0, barCol: "#2c2218", shade: 0.12 }
      },
      anim: {
        speed: 1,
        perch: { speed: 1, breath: 0.025, breathRate: 0.45, look: 38, lookRate: 0.11, tilt: 10, peck: 28, peckRate: 0.18, chirp: 0, chirpRate: 0.22, tailFlick: 9, tailRate: 0.27, tailWag: 4, twitch: 5, blinkEvery: 3.4, hop: 0, fold: 1, roll: -77, shSweep: 57, elFold: -164, wrFold: 164, wingPitch: -8, wingTuck: -6, elOut: 0, wrOut: -6, antiClip: true, clipMargin: 0.012 },
        fly: { speed: 1, freq: 3.2, amp: 38, up: 8, elbow: 14, wrist: 28, lag: 0.12, sweep: 8, twist: 10, bob: 0.05, height: 1.1, pitch: 10, burst: 0, burstPeriod: 3, tailSpread: 22, tailPitch: 6, neck: 0.6, legs: 0.9, headLevel: 1, wingFlex: 40, tipLift: 7, tipFlex: 59, tipLag: 0.25 },
        glide: { speed: 1, up: 7, hand: 12, flex: 3, flexRate: 0.35, bank: 5, bankRate: 0.12, pitch: 4, height: 1.1, tailSpread: 18, tailPitch: 3, neck: 0.5, legs: 0.85, headLevel: 1, tipLift: 4, tipFlex: 20 }
      }
    }
  };

  const PRESETS = {};
  for (const k in PRESET_DATA) PRESETS[k] = () => clone(PRESET_DATA[k]);
  const PRESET_ORDER = ['sparrow', 'bluetit', 'robin', 'bullfinch', 'pigeon', 'crow', 'hoodedcrow', 'eagle', 'falcon', 'mallard', 'owl', 'heron', 'macaw', 'gull', 'swallow'];

  // ===========================================================================
  // 4. ЭКСПОРТ
  // ===========================================================================
  function cleanRecipe(r) { return JSON.parse(JSON.stringify(r, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v))); }
  const safeName = r => (r.name || 'bird').replace(/[^\w\-а-яА-Я]+/g, '_');

  // Меш для движка: Float32Array, 9 float на вершину (pos3 nrm3 rgb3).
  // Поддерживает оба формата вызова: (recipe, lod, mode, t, worldScale) и (recipe, clip, t, lod).
  function recipeToMeshData(recipe, lod, mode, t, worldScale) {
    if (typeof lod === 'string') {
      const clip = lod; lod = typeof t === 'number' ? t : 0; t = typeof mode === 'number' ? mode : 0; mode = clip;
    }
    const R = Core.prepare(recipe);
    const sc = worldScale != null ? worldScale : R.size / R.body.len / 12;
    const m = Core.toMesh(recipe, lod || 0, mode || 'rest', t || 0, sc);
    return { data: m.v, count: m.count, stride: 9, scale: sc, size: R.size };
  }

  function generateJsCode(recipe) {
    const name = recipe.name || 'Птица';
    return `// --- ${name} ---
// Самодостаточный код: ядро генерации и скелетной анимации + рецепт.
const BirdCore = (${createBirdCore.toString()})();

const BIRD_RECIPE = ${JSON.stringify(cleanRecipe(recipe), null, 1)};

// Использование:
//   const bird = BirdCore.build(BIRD_RECIPE, 0);            // lod 0..2, геометрия строится один раз
//   const out  = new Float32Array(bird.count * 9);           // pos3 nrm3 rgb3 на вершину (треугольники)
//   // каждый кадр: mode = 'rest' | 'perch' | 'fly' | 'glide', t — время в секундах
//   BirdCore.skin(bird, BirdCore.evalPose(bird, 'fly', t), out, 1 /* масштаб */);
//   // размер в мире: метров на юнит = BIRD_RECIPE.size / BIRD_RECIPE.body.len
`;
  }

  function generateObj(recipe, scale, mode, t, manual) {
    const m = Core.toMesh(recipe, 0, mode || 'rest', t || 0, scale || 1, manual), d = m.v;
    let out = '# Bird exported from BirdEditor (vertex colors: v x y z r g b)\no bird\n', vs = '', ns = '', fs = '';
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
      format: 'bird-bake-v1', name: R.name, size: R.size, clip: b.clip, frames: b.frames, duration: b.duration, vertexCount: b.vertexCount,
      note: 'Топология одинакова во всех кадрах: интерполируйте pos/nor между соседними кадрами (float32 xyz на вершину, base64). col — rgb float32, part — float32.',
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
.be-modal{position:fixed;inset:20px;background:#0d1117;border:1px solid #30363d;border-radius:12px;box-shadow:0 30px 90px rgba(0,0,0,.9);z-index:99999;display:flex;flex-direction:column;font:13px/1.4 system-ui,-apple-system,sans-serif;color:#c9d1d9;overflow:hidden}
.be-head{display:flex;align-items:center;justify-content:space-between;padding:6px 12px;background:#161b22;border-bottom:1px solid #30363d;gap:8px}
.be-head-left{display:flex;align-items:center;gap:6px;flex-shrink:0}
.be-head-left b{font-size:13px;color:#f0f6fc;white-space:nowrap}
.be-head-center{display:flex;align-items:center;gap:6px;flex:1;justify-content:center;min-width:0}
.be-head-right{display:flex;align-items:center;gap:5px;flex-shrink:0}
.be-body{flex:1;min-height:0;display:flex}
.be-viewport{flex:1;position:relative;background:#090d13;min-width:0}
.be-viewport canvas{width:100%;height:100%;display:block;touch-action:none}
.be-side{width:455px;background:#161b22;border-left:1px solid #30363d;display:flex;flex-direction:column}
.be-tabs{display:flex;flex-wrap:wrap;background:#0d1117;border-bottom:1px solid #30363d}
.be-tab{flex:1 1 auto;padding:9px 5px;text-align:center;cursor:pointer;color:#8b949e;font-weight:600;font-size:11.5px;border-bottom:2px solid transparent;white-space:nowrap}
.be-tab.act{color:#58a6ff;border-bottom-color:#58a6ff;background:#161b22}
.be-content{flex:1;overflow-y:auto;padding:10px}
.be-sec{background:#21262d;border:1px solid #30363d;border-radius:8px;padding:0;margin-bottom:9px}
.be-sec>summary{cursor:pointer;list-style:none;padding:8px 10px;font-size:11.5px;text-transform:uppercase;color:#58a6ff;letter-spacing:.04em;font-weight:700;display:flex;justify-content:space-between;align-items:center}
.be-sec>summary::-webkit-details-marker{display:none}
.be-sec>summary:before{content:'▸';margin-right:6px;color:#8b949e}
.be-sec[open]>summary:before{content:'▾'}
.be-sec-in{padding:2px 10px 10px}
.be-row{display:flex;align-items:center;gap:8px;margin-bottom:5px}
.be-row label{flex:0 0 126px;font-size:12px;color:#8b949e}
.be-row input[type=range]{flex:1;accent-color:#58a6ff;height:5px;min-width:0}
.be-val{flex:0 0 54px;text-align:right;font-family:monospace;font-size:12px;color:#f0f6fc}
.be-num{flex:0 0 58px;width:58px;background:#0d1117;color:#f0f6fc;border:1px solid #30363d;border-radius:4px;padding:2px 4px;font:12px monospace;text-align:right;box-sizing:border-box}
.be-row input[type=color]{flex:0 0 40px;height:22px;padding:0;border:1px solid #30363d;background:none;border-radius:4px}
.be-row input[type=text]{flex:1;background:#0d1117;color:#f0f6fc;border:1px solid #30363d;border-radius:4px;padding:3px 6px;font-size:12px;min-width:0}
.be-row input[type=checkbox]{accent-color:#58a6ff}
.be-row select,.be-sec select{flex:1;background:#0d1117;color:#c9d1d9;border:1px solid #30363d;border-radius:5px;padding:3px 6px;font-size:12px;min-width:0}
.be-badge{position:absolute;left:12px;bottom:12px;background:rgba(13,17,23,.85);backdrop-filter:blur(8px);border:1px solid #30363d;padding:6px 14px;border-radius:8px;font-family:monospace;font-size:11.5px;pointer-events:none;color:#8b949e}
.be-badge b{color:#58a6ff}
.be-bar{position:absolute;left:12px;top:12px;background:rgba(22,27,34,.92);backdrop-filter:blur(8px);border:1px solid #30363d;padding:8px 10px;border-radius:8px;display:flex;flex-direction:column;gap:6px;width:278px}
.be-bar h5{margin:0;font-size:11px;text-transform:uppercase;color:#8b949e;letter-spacing:.05em}
.be-bar .be-row{margin:0}.be-bar .be-row label{flex:0 0 54px}
.be-btn{background:#238636;color:#fff;border:1px solid rgba(240,246,252,.1);padding:5px 10px;border-radius:6px;cursor:pointer;font-weight:600;font-size:12px;display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap}
.be-btn:hover{background:#2ea043}
.be-btn:disabled{opacity:.4;cursor:not-allowed}
.be-btn.sm{padding:2px 7px;font-size:11px;height:24px}
.be-btn.danger{background:#da3633}.be-btn.danger:hover{background:#f85149}
.be-btn.sec{background:#30363d;color:#c9d1d9}.be-btn.sec:hover{background:#3c444d}
.be-btn.act{background:#1f6feb;color:#fff;border-color:#58a6ff}
.be-code{width:100%;height:240px;background:#090d13;color:#79c0ff;border:1px solid #30363d;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;padding:8px;resize:none;box-sizing:border-box}
.be-code.json{height:160px;color:#a5d6ff}
.be-sub{border-left:2px solid #388bfd;padding:4px 0 3px 8px;margin:6px 0 8px 2px;background:rgba(56,139,253,0.04);border-radius:0 6px 6px 0}
.be-item-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-size:11px;color:#79c0ff}
.be-item-head .btns{display:flex;gap:3px}
.be-swatch{width:13px;height:13px;border-radius:3px;border:1px solid #484f58;display:inline-block;vertical-align:middle;margin-right:5px}
.be-hint{font-size:11px;color:#8b949e;margin:0 0 8px;line-height:1.45}
.be-grp{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#8b949e;margin:10px 0 6px}
.be-cam{position:absolute;right:12px;top:12px;display:flex;gap:4px;background:rgba(22,27,34,.9);border:1px solid #30363d;padding:5px;border-radius:8px}
.be-toast{position:absolute;top:14px;left:50%;transform:translateX(-50%);background:rgba(13,17,23,0.95);border:1px solid #3fb950;color:#3fb950;padding:8px 16px;border-radius:8px;font-weight:600;font-size:12.5px;z-index:100;opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;box-shadow:0 8px 24px rgba(0,0,0,.6)}
.be-toast.on{opacity:1;transform:translateX(-50%) translateY(4px)}
.be-source-badge{font-size:11px;padding:2px 7px;border-radius:5px;font-weight:600;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;cursor:help}
.be-source-badge.on-map{background:rgba(63,185,80,.15);border:1px solid rgba(63,185,80,.4);color:#3fb950}
.be-source-badge.not-on-map{background:rgba(210,153,34,.15);border:1px solid rgba(210,153,34,.4);color:#e3b341}
.be-dropdown{position:relative;display:inline-block}
.be-dropdown-menu{display:none;position:absolute;top:100%;left:0;margin-top:4px;background:#161b22;border:1px solid #30363d;border-radius:6px;box-shadow:0 10px 30px rgba(0,0,0,.7);z-index:1000;min-width:230px;padding:4px;flex-direction:column;gap:2px}
.be-dropdown.open .be-dropdown-menu{display:flex}
.be-dropdown-item{background:none;border:none;color:#c9d1d9;text-align:left;padding:6px 10px;font-size:12px;border-radius:4px;cursor:pointer;display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box}
.be-dropdown-item:hover:not(:disabled){background:#21262d;color:#58a6ff}
.be-dropdown-item:disabled{opacity:.4;cursor:not-allowed}
.be-head select.be-btn{background:#30363d;color:#c9d1d9;padding:3px 6px;font-size:12px;max-width:210px;text-overflow:ellipsis}
`;

  // ===========================================================================
  // 6. ЖЁРДОЧКА И СЕТКА ДЛЯ ПРЕВЬЮ
  // ===========================================================================
  function perchMesh(cz) {
    const out = [], sg = 14, r = 0.032, cy = 0.008 - r, z0 = cz || 0.02, c = [0.38, 0.28, 0.19];
    const seg = [[-0.65, 0.78], [-0.25, 1.0], [0.25, 1.0], [0.65, 0.78]];
    const P = (x, a, k) => [x, cy + Math.cos(a) * r * k, z0 + Math.sin(a) * r * k], N = a => [0, Math.cos(a), Math.sin(a)];
    const TAU_ = Math.PI * 2;
    for (let i = 0; i < seg.length - 1; i++) for (let k = 0; k < sg; k++) {
      const a0 = k / sg * TAU_, a1 = (k + 1) / sg * TAU_, q = [[i, a0], [i + 1, a0], [i, a1], [i + 1, a1]];
      const V = q.map(([ii, a]) => ({ p: P(seg[ii][0], a, seg[ii][1]), n: N(a) }));
      [[0, 1, 2], [2, 1, 3]].forEach(t => t.forEach(j => out.push(...V[j].p, ...V[j].n, c[0], c[1], c[2], 9)));
    }
    return new Float32Array(out);
  }

  // ===========================================================================
  // 7. СОСТОЯНИЕ РЕДАКТОРА
  // ===========================================================================
  const ensureRecipe = r => { const x = Core.prepare(r); x.name = (r && r.name) || x.name; return x; };
  let currentRecipe = null;
  let hasSessionRecipe = false;
  let history = [], historyIdx = 0;
  let activeTab = 'body', currentTarget = { mode: 'template', key: 'sparrow' };
  let editorWin = null, onKey = null, resizeObs = null, autoRotate = false, animId = 0;
  let opts = {}, bird = null, outBuf = null, lastT = 0, notifyTimer = 0;
  let animMode = 'perch', playing = true, animT = 0, animSpeed = 1, autoPose = true, showPerch = true, highlightPart = true;
  let curLOD = 0, isWire = false, showGrid = true, updQueued = false, edited = false;
  let manualPose = Core.defaultManualPose(currentRecipe);
  let gl, prog, uVP, uWire, uLight, uHl, uEye, vao, vbo, pVao, pVbo, pCount = 0, hProg, hVao, hVbo, hUVP, hCount = 0, drawCount = 0;
  let vboData = null, vboCap = 0;
  let camYaw = 0.85, camPitch = 0.22, camDist = 2.6, camTarget = [0, 0.5, 0];
  let lastBBox = { mn: [-0.5, 0, -0.5], mx: [0.5, 1, 0.5] }, restSize = { w: 1, l: 1, h: 1 };
  let objScale = 1;
  const openState = {};
  const customKey = 'wm_custom_bird_presets';
  const HL_MASK = { body: 1 << 0, plumage: (1 << 9) | (1 << 10), head: (1 << 1) | (1 << 2) | (1 << 7) | (1 << 8), beak: 1 << 3, wings: 1 << 4, tail: 1 << 5, legs: 1 << 6 };

  function pushHistory() {
    const s = JSON.stringify(currentRecipe);
    if (history[historyIdx] === s) return;
    hasSessionRecipe = true;
    history = history.slice(0, historyIdx + 1); history.push(s);
    if (history.length > 80) history.shift();
    historyIdx = history.length - 1; updateUndoRedoBtns();
  }
  function restoreHistory() {
    currentRecipe = ensureRecipe(JSON.parse(history[historyIdx]));
    edited = true; renderInspector(activeTab); updateMesh(); updateUndoRedoBtns(); updateActionBar();
  }
  const undo = () => { if (historyIdx > 0) { historyIdx--; restoreHistory(); } };
  const redo = () => { if (historyIdx < history.length - 1) { historyIdx++; restoreHistory(); } };
  function updateUndoRedoBtns() {
    if (!editorWin) return;
    const bu = editorWin.querySelector('#be-undo'), br = editorWin.querySelector('#be-redo');
    if (bu) bu.disabled = historyIdx <= 0;
    if (br) br.disabled = historyIdx >= history.length - 1;
  }
  function loadRecipe(r, target) {
    currentRecipe = ensureRecipe(clone(r));
    if (target) currentTarget = target;
    manualPose = Core.defaultManualPose(currentRecipe);
    edited = true; pushHistory(); renderInspector(activeTab); updateMesh(); frameSoon(); updateActionBar();
  }
  const loadCustom = () => { try { return JSON.parse(localStorage.getItem(customKey) || '{}'); } catch (e) { return {}; } };
  const saveCustom = c => { try { localStorage.setItem(customKey, JSON.stringify(c)); } catch (e) { } };

  function notifyHost() {
    if (!editorWin) return;
    const rec = cleanRecipe(currentRecipe), S3 = window.WM && window.WM.slice3d;
    try { if (opts.onChange) opts.onChange(rec, currentTarget); } catch (e) { console.error('[BirdEditor] onChange', e); }
    if (S3 && S3.livePreviewBird && currentTarget.mode === 'slot' && currentTarget.slot != null) {
      try { S3.livePreviewBird(currentTarget.slot, rec); } catch (e) { console.error(e); }
    }
  }

  // ===========================================================================
  // 8. WEBGL
  // ===========================================================================
  function initGL(canvas) {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) return false;
    const compile = (src, type) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error('[BirdEditor] shader:', gl.getShaderInfoLog(s));
      return s;
    };
    const link = (a, b) => {
      const p = gl.createProgram(); gl.attachShader(p, compile(a, gl.VERTEX_SHADER)); gl.attachShader(p, compile(b, gl.FRAGMENT_SHADER)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error('[BirdEditor] link:', gl.getProgramInfoLog(p));
      return p;
    };

    prog = link(`#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos;
    layout(location=1) in vec3 aNrm;
    layout(location=2) in vec3 aCol;
    layout(location=3) in float aPart;
    uniform mat4 uVP;
    out vec3 vN; out vec3 vC; out float vPart; out vec3 vPos;
    void main(){ vN = aNrm; vC = aCol; vPart = aPart; vPos = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`,
    `#version 300 es
    precision highp float;
    in vec3 vN; in vec3 vC; in float vPart; in vec3 vPos;
    uniform bool uWire; uniform vec3 uLight; uniform vec3 uEye; uniform int uHl;
    out vec4 fragColor;
    void main(){
      bool hl = (uHl & (1 << int(vPart + 0.5))) != 0;
      if (uWire) { fragColor = hl ? vec4(1.0, 0.85, 0.2, 1.0) : vec4(0.35, 0.75, 1.0, 1.0); return; }
      vec3 N = normalize(vN), L = normalize(uLight), V = normalize(uEye - vPos);
      float d = dot(N, L), diff = max(d, 0.0), wrap = clamp(d * 0.5 + 0.5, 0.0, 1.0);
      vec3 col = vC;
      if (hl) col = mix(col, vec3(1.0, 0.85, 0.2), 0.14);
      vec3 amb = col * mix(0.28, 0.44, N.y * 0.5 + 0.5);
      float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.10;
      fragColor = vec4(col * (diff * 0.72 + wrap * 0.28) + amb + rim, 1.0);
    }`);
    uVP = gl.getUniformLocation(prog, 'uVP');
    uWire = gl.getUniformLocation(prog, 'uWire');
    uLight = gl.getUniformLocation(prog, 'uLight');
    uEye = gl.getUniformLocation(prog, 'uEye');
    uHl = gl.getUniformLocation(prog, 'uHl');

    const bindLayout = () => {
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
      gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
    };
    vao = gl.createVertexArray(); vbo = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); bindLayout();
    pVao = gl.createVertexArray(); pVbo = gl.createBuffer();
    gl.bindVertexArray(pVao); gl.bindBuffer(gl.ARRAY_BUFFER, pVbo); bindLayout();
    gl.bindVertexArray(null);

    hProg = link(`#version 300 es
    precision highp float;
    layout(location=0) in vec3 aPos; layout(location=1) in vec3 aCol;
    uniform mat4 uVP; out vec3 vCol;
    void main(){ vCol = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`,
    `#version 300 es
    precision highp float; in vec3 vCol; out vec4 fragColor;
    void main(){ fragColor = vec4(vCol, 0.85); }`);
    hUVP = gl.getUniformLocation(hProg, 'uVP');
    hVao = gl.createVertexArray(); hVbo = gl.createBuffer();
    gl.bindVertexArray(hVao); gl.bindBuffer(gl.ARRAY_BUFFER, hVbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);

    const v = [], L = (x, y, z, r, g, b) => v.push(x, y, z, r, g, b);
    for (let i = -6; i <= 6; i++) {
      const c = i * 0.2, m = i === 0, r = m ? 0.35 : 0.18, g = m ? 0.45 : 0.22, b = m ? 0.55 : 0.28;
      L(c, 0, -1.2, r, g, b); L(c, 0, 1.2, r, g, b); L(-1.2, 0, c, r, g, b); L(1.2, 0, c, r, g, b);
    }
    // стрелка «вперёд» (+Z — направление клюва)
    L(0, 0, 0.2, 0.9, 0.6, 0.2); L(0, 0, 1.2, 0.9, 0.6, 0.2);
    L(0, 0, 1.2, 0.9, 0.6, 0.2); L(0.06, 0, 1.05, 0.9, 0.6, 0.2);
    L(0, 0, 1.2, 0.9, 0.6, 0.2); L(-0.06, 0, 1.05, 0.9, 0.6, 0.2);
    hCount = v.length / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, hVbo); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  function updateMesh() {
    if (!gl || updQueued) return;
    updQueued = true;
    requestAnimationFrame(() => { updQueued = false; if (gl && editorWin) rebuildNow(); });
  }
  let framePending = false;
  function frameSoon() { framePending = true; }

  function rebuildNow() {
    if (!gl || !editorWin) return;
    bird = Core.build(currentRecipe, curLOD);
    outBuf = new Float32Array(bird.count * 9);
    // жёрдочка под стопами
    const pd = perchMesh(bird.ankleZ);
    pCount = pd.length / 10;
    gl.bindBuffer(gl.ARRAY_BUFFER, pVbo);
    gl.bufferData(gl.ARRAY_BUFFER, pd, gl.STATIC_DRAW);
    // габариты в T-позе
    Core.skin(bird, {}, outBuf, 1);
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < bird.count; i++) for (let k = 0; k < 3; k++) {
      const v = outBuf[i * 9 + k];
      if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v;
    }
    restSize = { w: mx[0] - mn[0], h: mx[1] - mn[1], l: mx[2] - mn[2] };
    repose(true);
    if (edited) {
      edited = false;
      clearTimeout(notifyTimer);
      notifyTimer = setTimeout(notifyHost, 160);
    }
  }

  function repose(updateStats) {
    if (!gl || !editorWin || !bird) return;
    Core.skin(bird, Core.evalPose(bird, animMode, animT, manualPose), outBuf, 1);
    const n = bird.count, part = bird.PART;
    const needFloats = isWire ? n * 20 : n * 10;
    if (!vboData || vboData.length < needFloats) vboData = new Float32Array(needFloats);
    const data = vboData;
    if (isWire) {
      for (let t = 0; t < n; t += 3) for (let e = 0; e < 3; e++) {
        const a = t + e, b = t + (e + 1) % 3;
        const a9 = a * 9, b9 = b * 9, o = (t * 2 + e * 2) * 10;
        for (let k = 0; k < 9; k++) { data[o + k] = outBuf[a9 + k]; data[o + 10 + k] = outBuf[b9 + k]; }
        data[o + 9] = part[a]; data[o + 19] = part[b];
      }
    } else {
      for (let i = 0; i < n; i++) {
        const i9 = i * 9, i10 = i * 10;
        for (let k = 0; k < 9; k++) data[i10 + k] = outBuf[i9 + k];
        data[i10 + 9] = part[i];
      }
    }
    drawCount = needFloats / 10;
    const needBytes = needFloats * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    if (needBytes > vboCap) { vboCap = Math.ceil(needBytes * 1.25); gl.bufferData(gl.ARRAY_BUFFER, vboCap, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, needFloats));

    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const v = outBuf[i * 9 + k];
      if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v;
    }
    lastBBox = { mn, mx };
    if (framePending) { framePending = false; frameCamera(); }
    if (updateStats) {
      const badge = editorWin.querySelector('#be-stats');
      if (badge) {
        const R = currentRecipe, m = R.size / R.body.len;
        badge.innerHTML = `LOD ${curLOD} &bull; Треугольников: <b>${(n / 3).toLocaleString()}</b> &bull; Костей: <b>${bird.bones.length}</b> &bull; Размах крыльев: <b>${(restSize.w * m).toFixed(2)} м</b> &bull; Длина: <b>${(restSize.l * m).toFixed(2)} м</b>`;
      }
      syncCodeBoxes();
    }
    renderFrame();
  }

  function frameCamera() {
    const w = Math.max(0.3, restSize.w), h = Math.max(0.3, restSize.h), l = Math.max(0.3, restSize.l);
    const A = currentRecipe.anim;
    const lift = animMode === 'fly' ? A.fly.height : animMode === 'glide' ? A.glide.height : 0;
    camTarget = [0, Math.max(0.2, h * 0.45) + lift * 0.85, 0];
    camDist = Math.max(1.0, Math.max(w, h, l) * 1.55);
    renderFrame();
  }

  const M4 = {
    persp: (fovy, aspect, near, far, out) => {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      out.fill(0); out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf;
    },
    lookAt: (eye, c, up, out) => {
      let z0 = eye[0] - c[0], z1 = eye[1] - c[1], z2 = eye[2] - c[2], l = 1 / (Math.hypot(z0, z1, z2) || 1); z0 *= l; z1 *= l; z2 *= l;
      let x0 = up[1] * z2 - up[2] * z1, x1 = up[2] * z0 - up[0] * z2, x2 = up[0] * z1 - up[1] * z0; l = 1 / (Math.hypot(x0, x1, x2) || 1); x0 *= l; x1 *= l; x2 *= l;
      const y0 = z1 * x2 - z2 * x1, y1 = z2 * x0 - z0 * x2, y2 = z0 * x1 - z1 * x0;
      out[0] = x0; out[1] = y0; out[2] = z0; out[3] = 0; out[4] = x1; out[5] = y1; out[6] = z1; out[7] = 0; out[8] = x2; out[9] = y2; out[10] = z2; out[11] = 0;
      out[12] = -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]); out[13] = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]); out[14] = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]); out[15] = 1;
    },
    mul: (a, b, out) => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3];
    }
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
    M4.persp(45 * Math.PI / 180, w / h, 0.05, 60, proj); M4.lookAt(eye, camTarget, [0, 1, 0], view); M4.mul(proj, view, vp);
    if (showGrid) {
      gl.useProgram(hProg); gl.uniformMatrix4fv(hUVP, false, vp);
      gl.bindVertexArray(hVao); gl.drawArrays(gl.LINES, 0, hCount);
    }
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uVP, false, vp);
    gl.uniform1i(uWire, isWire);
    gl.uniform3f(uLight, 0.55, 0.85, 0.45);
    gl.uniform3fv(uEye, eye);
    gl.uniform1i(uHl, highlightPart ? (HL_MASK[activeTab] || 0) : 0);
    if (showPerch && pCount > 0 && (animMode === 'perch' || animMode === 'pose') && !isWire) {
      gl.bindVertexArray(pVao); gl.drawArrays(gl.TRIANGLES, 0, pCount);
    }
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
      const per = Core.clipPeriod(currentRecipe, animMode);
      const ts = editorWin.querySelector('#be-time');
      if (ts && document.activeElement !== ts) { ts.max = per; ts.value = (animT % per).toFixed(3); }
      const tv = editorWin.querySelector('#be-time-v');
      if (tv) tv.textContent = animT.toFixed(2) + ' с';
      repose(false);
      needRedraw = false;
    }
    if (needRedraw) renderFrame();
  }

  // ===========================================================================
  // 9. ИНСПЕКТОР
  // ===========================================================================
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const TAB_CAM = { wings: [0.5, 0.95], tail: [2.6, 0.7] };
  const TAB_POSE = { body: 'perch', plumage: 'perch', tail: 'rest', wings: 'rest', head: 'perch', beak: 'perch', legs: 'perch' };

  const PERCH_DEFS = [
    ['Дыхание', 'breath', 0, 0.1, 0.005], ['Частота дыхания', 'breathRate', 0.1, 1.5, 0.05],
    ['Осматривание (°)', 'look', 0, 90, 1], ['Частота осматривания', 'lookRate', 0.02, 0.6, 0.01],
    ['Наклон головы (°)', 'tilt', 0, 40, 1], ['Клевок (°)', 'peck', 0, 60, 1], ['Частота клевков', 'peckRate', 0, 0.8, 0.02],
    ['Чириканье: клюв (°)', 'chirp', 0, 35, 1], ['Частота чириканья', 'chirpRate', 0.05, 1, 0.01],
    ['Взмах хвоста (°)', 'tailFlick', 0, 35, 1], ['Частота хвоста', 'tailRate', 0.05, 1, 0.01], ['Виляние хвоста (°)', 'tailWag', 0, 30, 1],
    ['Подёргивание крыла', 'twitch', 0, 20, 1], ['Моргание раз в … с (0 — выкл)', 'blinkEvery', 0, 10, 0.1],
    ['Подпрыгивание', 'hop', 0, 1, 0.02], ['Скорость', 'speed', 0.1, 3, 0.05]
  ];
 const PERCH_WING = [
    ['Складывание крыла', 'fold', 0, 1, 0.02],
    ['Прижатие сбоку (°)', 'roll', -105, -35, 1],
    ['Наклон вдоль спины (°)', 'wingPitch', -35, 45, 1],
    ['Сведение к хвосту (°)', 'wingTuck', -25, 35, 1],
    ['Отвод плеча назад (°)', 'shSweep', 35, 90, 1],
    ['Зазор от туловища', 'clipMargin', 0, 0.06, 0.002]
  ];
  const FLY_DEFS = [
    ['Частота взмахов (Гц)', 'freq', 0.3, 14, 0.1], ['Размах взмаха (°)', 'amp', 0, 80, 1], ['Подъём крыльев (°)', 'up', -20, 40, 1],
    ['Сгиб локтя (°)', 'elbow', 0, 60, 1], ['Сгиб кисти (°)', 'wrist', 0, 80, 1], ['Запаздывание кисти', 'lag', 0, 0.5, 0.01],
    ['Отмах вперёд-назад (°)', 'sweep', 0, 30, 1], ['Скручивание крыла (°)', 'twist', 0, 30, 1],
    ['Качание корпуса', 'bob', 0, 0.2, 0.005], ['Высота над землёй', 'height', 0, 3, 0.05], ['Наклон корпуса (°)', 'pitch', -20, 50, 1],
    ['Раскрытие хвоста (°)', 'tailSpread', 0, 80, 1], ['Подъём хвоста (°)', 'tailPitch', -30, 40, 1],
    ['Шея: втянута ← → вытянута', 'neck', -1, 1, 0.05], ['Поджатие лап', 'legs', 0, 1, 0.02], ['Голова держит горизонт', 'headLevel', 0, 1, 0.05],
    ['Планирующие паузы', 'burst', 0, 0.9, 0.02], ['Период пауз (с)', 'burstPeriod', 1, 8, 0.1], ['Скорость', 'speed', 0.1, 3, 0.05],
    ['Гибкость крыла в суставах (°)', 'wingFlex', 0, 40, 1],
    ['Загиб перьев от потока (°)', 'tipLift', -10, 35, 1],
    ['Изгиб кончиков при взмахе (°)', 'tipFlex', 0, 60, 1],
    ['Запаздывание кончиков перьев', 'tipLag', 0, 0.25, 0.01],
  ];
  const GLIDE_DEFS = [
    ['Подъём крыльев (°)', 'up', -10, 30, 1], ['Опускание кисти (°)', 'hand', -20, 40, 1],
    ['Колебание крыла (°)', 'flex', 0, 15, 0.5], ['Частота колебаний', 'flexRate', 0.05, 1.2, 0.01],
    ['Крен (°)', 'bank', 0, 30, 1], ['Частота крена', 'bankRate', 0.02, 0.6, 0.01],
    ['Наклон корпуса (°)', 'pitch', -20, 50, 1], ['Высота над землёй', 'height', 0, 3, 0.05],
    ['Раскрытие хвоста (°)', 'tailSpread', 0, 80, 1], ['Подъём хвоста (°)', 'tailPitch', -30, 40, 1],
    ['Шея: втянута ← → вытянута', 'neck', -1, 1, 0.05], ['Поджатие лап', 'legs', 0, 1, 0.02], ['Скорость', 'speed', 0.1, 3, 0.05],
    ['Загиб кончиков вверх (°)', 'tipLift', -10, 40, 1],
    ['Колебание кончиков (°)', 'tipFlex', 0, 20, 0.5],
  ];
  const MANUAL_DEFS = [
    ['Складывание крыла', 'fold', 0, 1, 0.02], ['Прижатие сбоку (°)', 'roll', -105, -35, 1],
    ['Наклон вдоль спины (°)', 'wingPitch', -35, 45, 1], ['Сведение к хвосту (°)', 'wingTuck', -25, 35, 1],
    ['Отвод плеча назад (°)', 'shSweep', 35, 90, 1], ['Локоть сгиб (°)', 'elFold', -195, -90, 1], ['Кисть сгиб (°)', 'wrFold', 90, 195, 1],
    ['Зазор от туловища', 'clipMargin', 0, 0.08, 0.002],
    ['Взмах плеча (°)', 'flapU', -60, 80, 1], ['Взмах локтя (°)', 'flapF', -60, 60, 1], ['Взмах кисти (°)', 'flapH', -60, 60, 1],
    ['Наклон корпуса (°)', 'bodyPitch', -35, 60, 1], ['Крен корпуса (°)', 'bodyRoll', -45, 45, 1], ['Поворот корпуса (°)', 'bodyYaw', -90, 90, 1],
    ['Высота корпуса', 'bodyY', -0.2, 2.0, 0.02], ['Дыхание', 'breath', -1, 1, 0.05],
    ['Наклон шеи (°)', 'neckPitch', -60, 60, 1], ['Голова вверх/вниз (°)', 'headPitch', -60, 60, 1],
    ['Поворот головы (°)', 'headYaw', -110, 110, 1], ['Наклон головы набок (°)', 'headRoll', -45, 45, 1],
    ['Раскрыть клюв', 'beakOpen', 0, 1, 0.02], ['Закрыть глаза', 'blink', 0, 1, 0.02],
    ['Веер хвоста (°)', 'tailSpread', -20, 90, 1], ['Хвост вверх/вниз (°)', 'tailPitch', -45, 45, 1], ['Хвост вбок (°)', 'tailYaw', -45, 45, 1],
    ['Поджатие лап', 'legsTuck', 0, 1, 0.02]
  ];
  function renderInspector(tab) {
    if (!editorWin) return;
    tab = tab || activeTab;
    const pane = editorWin.querySelector('#be-pane');
    const keepScroll = pane.scrollTop;
    pane.innerHTML = '';
    const R = currentRecipe;

    const S = (label, obj, key, min, max, step, o) => {
      o = o || {};
      const row = el('div', 'be-row'), cur = obj[key] != null ? obj[key] : 0, isInt = step >= 1;
      row.innerHTML = `<label title="${label}">${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${cur}">` + (o.fmt ? '<span class="be-val"></span>' : `<input type="number" class="be-num" step="${step}">`);
      const rng = row.querySelector('input[type=range]'), num = row.querySelector('.be-num'), span = row.querySelector('.be-val');
      const show = v => { if (span) span.textContent = o.fmt(v); if (num) num.value = isInt ? Math.round(v) : +Number(v).toFixed(3); };
      const apply = () => {
        if (o.onInput) o.onInput(obj[key]);
        if (o.pose) repose(false);
        else if (o.anim) {
          if (bird) bird.R.anim = currentRecipe.anim;
          if (editorWin && (key === 'freq' || key === 'speed' || key === 'burst' || key === 'burstPeriod' || key === 'bankRate')) {
            const ts = editorWin.querySelector('#be-time');
            if (ts) ts.max = Core.clipPeriod(currentRecipe, animMode);
          }
          repose(false);
          if (key === 'height' && animMode !== 'rest' && animMode !== 'perch') frameCamera();
        } else { edited = true; updateMesh(); }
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
    const SL = (host, obj, defs, o) => defs.forEach(d => {
      if (obj[d[1]] === undefined) obj[d[1]] = 0;
      host.append(S(d[0], obj, d[1], d[2], d[3], d[4], Object.assign({}, o, d[5])));
    });
    const sel = (label, obj, key, options, onChange) => {
      const row = el('div', 'be-row');
      row.innerHTML = `<label>${label}</label><select>${options.map(o => `<option value="${o[0]}"${obj[key] === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>`;
      row.querySelector('select').onchange = e => { obj[key] = e.target.value; if (onChange) onChange(e.target.value); edited = true; updateMesh(); pushHistory(); };
      return row;
    };
    const chk = (label, obj, key, o) => {
      o = o || {};
      const row = el('div', 'be-row');
      row.innerHTML = `<label>${label}</label><input type="checkbox" ${obj[key] ? 'checked' : ''}>`;
      row.querySelector('input').onchange = e => {
        obj[key] = e.target.checked;
        if (o.rerender) renderInspector(activeTab);
        if (o.anim && bird) bird.R.anim = currentRecipe.anim;
        if (o.pose) {
          repose(false);
          if (o.anim) { edited = true; pushHistory(); clearTimeout(notifyTimer); notifyTimer = setTimeout(notifyHost, 120); }
          return;
        }
        edited = true; updateMesh(); pushHistory();
        if (o.anim) { clearTimeout(notifyTimer); notifyTimer = setTimeout(notifyHost, 120); }
      };
      return row;
    };
    const txt = (label, obj, key, onDone) => {
      const row = el('div', 'be-row');
      row.innerHTML = `<label>${label}</label><input type="text" value="${String(obj[key] || '').replace(/"/g, '&quot;')}">`;
      const inp = row.querySelector('input');
      inp.oninput = () => { obj[key] = inp.value; };
      inp.onchange = () => { edited = true; pushHistory(); if (onDone) onDone(); updateActionBar(); refreshPresets(); };
      return row;
    };
    const col = (label, obj, key, onInput) => {
      const row = el('div', 'be-row');
      row.innerHTML = `<label>${label}</label><input type="color" value="${obj[key] || '#888888'}"><span class="be-val" style="flex:1;text-align:left">${obj[key] || ''}</span>`;
      const inp = row.querySelector('input'), sp = row.querySelector('.be-val');
      inp.oninput = () => { obj[key] = inp.value; sp.textContent = inp.value; if (onInput) onInput(inp.value); edited = true; updateMesh(); };
      inp.onchange = () => pushHistory();
      return row;
    };
    const button = (text, cls, fn, style) => { const b = el('button', 'be-btn ' + (cls || ''), text); if (style) b.style.cssText = style; b.onclick = fn; return b; };
    const commit = () => { edited = true; pushHistory(); renderInspector(activeTab); updateMesh(); };

    const sec = (title, key, open, buttons) => {
      const id = tab + ':' + key;
      const d = el('details', 'be-sec');
      d.open = openState[id] != null ? openState[id] : !!open;
      d.addEventListener('toggle', () => { openState[id] = d.open; });
      const sum = el('summary');
      const tl = el('span', null, title);
      sum.append(tl);
      if (buttons && buttons.length) {
        const bw = el('span'); bw.style.cssText = 'display:inline-flex;gap:4px';
        buttons.forEach(b => {
          const btn = button(b.t, b.cls || 'sec sm', e => { e.preventDefault(); e.stopPropagation(); b.fn(); });
          bw.append(btn);
        });
        sum.append(bw);
      }
      const body = el('div', 'be-sec-in');
      d.append(sum, body); pane.append(d);
      return body;
    };

    const typeRow = (host, part) => {
      const lib = TYPE_LIB[part], row = el('div', 'be-row');
      row.innerHTML = `<label>Тип</label><select><option value="">— свой (настроен вручную) —</option>${Object.keys(lib).map(k => `<option value="${k}"${R[part].type === k ? ' selected' : ''}>${lib[k].label}</option>`).join('')}</select>`;
      row.querySelector('select').onchange = e => { if (e.target.value) { applyType(R, part, e.target.value); commit(); } };
      host.append(row);
    };

    // ---- слои-акценты (из Варианта 2) ----
    const layersEditor = (host, kind, arr) => {
      const ax = LAYER_AXES[kind] || ['Вдоль', 'Поперёк'];
      const faceful = kind === 'wings' || kind === 'tail';
      host.append(el('div', 'be-hint', `Слои красят поверхность поверх основных цветов. Вдоль: «${ax[0]}», поперёк: «${ax[1]}». Значения 0 и 1 у границы — «до края».`));
      arr.forEach((L, i) => {
        const box = el('div', 'be-sub');
        const head = el('div', 'be-item-head', `<span><span class="be-swatch" style="background:${L.col}"></span><b>${L.name || ('Слой #' + (i + 1))}</b>${L.on === false ? ' (выкл)' : ''}</span><span class="btns"></span>`);
        const bw = head.querySelector('.btns');
        bw.append(
          button(L.on === false ? '○' : '●', 'sec sm', () => { L.on = L.on === false; commit(); }, 'height:18px;padding:0 5px'),
          button('⎘', 'sec sm', () => { arr.splice(i + 1, 0, clone(L)); commit(); }, 'height:18px;padding:0 5px'),
          button('✕', 'danger sm', () => { arr.splice(i, 1); commit(); }, 'height:18px;padding:0 5px')
        );
        box.append(head);
        box.append(sel('Форма', L, 'shape', [['ellipse', 'Пятно (эллипс)'], ['rect', 'Полоса / прямоугольник']]));
        box.append(col('Цвет', L, 'col', v => { head.querySelector('.be-swatch').style.background = v; }));
        box.append(
          S('Вдоль: от', L, 'u0', 0, 1, 0.01), S('Вдоль: до', L, 'u1', 0, 1, 0.01),
          S('Поперёк: от', L, 'v0', 0, 1, 0.01), S('Поперёк: до', L, 'v1', 0, 1, 0.01),
          S('Мягкость края', L, 'soft', 0.005, 0.4, 0.005),
          S('Крапчатость', L, 'speck', 0, 1, 0.02, { fmt: v => v <= 0 ? 'сплошн.' : Math.round(v * 100) + '%' })
        );
        if (faceful) box.append(sel('Сторона', L, 'face', [['top', 'Верх'], ['under', 'Низ'], ['both', 'Обе']]));
        host.append(box);
      });
      const bar = el('div', 'be-row'); bar.style.marginTop = '6px';
      const qSel = el('select');
      qSel.innerHTML = '<option value="">＋ Добавить быстрый акцент…</option>' + (QUICK_LAYERS[kind] || []).map((q, i) => `<option value="${i}">${q[0]}</option>`).join('');
      qSel.onchange = () => {
        if (qSel.value === '') return;
        arr.push(clone(QUICK_LAYERS[kind][+qSel.value][1]));
        commit();
      };
      bar.append(qSel, button('+ Пустой', 'sec sm', () => {
        arr.push({ name: 'Акцент', shape: 'ellipse', u0: 0.3, u1: 0.6, v0: 0.4, v1: 0.9, col: '#ffffff', soft: 0.06, speck: 0, on: true, face: 'top' });
        commit();
      }));
      host.append(bar);
    };

    // ---- окраска поверхности: 3 зоны + узор + слои-акценты ----
    const colorBlock = (colors, kind, titles, open) => {
      const h1 = sec('🎨 Цвета и акценты', 'col_' + kind, open);
      colors.layers = colors.layers || [];
      h1.append(col(titles[0], colors, 'top'), col(titles[1], colors, 'mid'), col(titles[2], colors, 'bot'));
      h1.append(
        S('Граница 1 (верх→бок)', colors, 'a', 0, 1, 0.01),
        S('Граница 2 (бок→низ)', colors, 'b', 0, 1, 0.01),
        S('Мягкость переходов', colors, 'soft', 0.01, 0.5, 0.01)
      );
      h1.append(el('div', 'be-grp', 'Процедурный узор'));
      const pat = colors.pattern = colors.pattern || { type: 'none', col: '#000000', scale: 8, amount: 0.3, v0: 0, v1: 1 };
      h1.append(sel('Узор', pat, 'type', [['none', 'Нет'], ['bars', 'Поперечные полосы'], ['spots', 'Пятнышки'], ['streaks', 'Продольные штрихи']], () => renderInspector(activeTab)));
      if (pat.type !== 'none') {
        h1.append(
          col('Цвет узора', pat, 'col'),
          S('Частота', pat, 'scale', 2, 40, 1),
          S('Плотность', pat, 'amount', 0, 1, 0.02),
          S('Зона: от (верх=0)', pat, 'v0', 0, 1, 0.02),
          S('Зона: до (низ=1)', pat, 'v1', 0, 1, 0.02)
        );
      }
      h1.append(el('div', 'be-grp', 'Слои-акценты (пятна и полосы)'));
      layersEditor(h1, kind, colors.layers);
    };

    // =============== ТУЛОВИЩЕ ===============
    if (tab === 'body') {
      const b = sec('Туловище', 'main', true); const B = R.body;
      b.append(txt('Название', R, 'name'));
      typeRow(b, 'body');
      b.append(S('Размер птицы (длина, м)', R, 'size', 0.05, 2, 0.01));
      SL(b, B, [
        ['Длина', 'len', 0.5, 1.8, 0.01], ['Ширина', 'w', 0.5, 1.6, 0.01], ['Высота', 'h', 0.5, 1.6, 0.01],
        ['Грудь (пышность)', 'chest', -0.4, 0.8, 0.01], ['Зад (стройность)', 'rear', -0.6, 0.9, 0.01],
        ['Отвислое брюшко', 'sag', -1, 2, 0.02], ['Изгиб спины', 'arch', -1, 1.5, 0.02],
        ['Наклон корпуса (°)', 'tilt', 0, 85, 1], ['Квадратность сечения', 'square', 1.4, 4, 0.05]
      ]);

      const lp = sec('🔺 Детализация и Low-Poly', 'poly', true);
      const qRow = el('div', 'be-row'); qRow.style.flexWrap = 'wrap';
      const applyPoly = (flat, face, det, fd, bs, br, ns, hs, hr, bks, bkr, cov) => {
        R.style.flat = flat; R.style.faceColor = face; R.style.detail = det; R.style.featherDetail = fd;
        R.body.seg = bs; R.body.rings = br; R.neck.seg = ns; R.head.seg = hs; R.head.rings = hr;
        R.beak.seg = bks; R.beak.rings = bkr; R.wings.covertRows = cov;
        commit();
      };
      qRow.append(
        button('Ультра Low-Poly', 'sec sm', () => applyPoly(true, true, 0.35, 0, 6, 6, 5, 6, 5, 5, 4, 0)),
        button('Low-Poly', 'sec sm', () => applyPoly(true, false, 0.55, 0, 8, 8, 6, 8, 6, 6, 5, 1)),
        button('Стандарт', 'sec sm', () => applyPoly(false, false, 1.0, 2, 16, 16, 14, 14, 10, 12, 9, 3)),
        button('Высокая', 'sec sm', () => applyPoly(false, false, 1.2, 2, 20, 20, 16, 18, 12, 14, 10, 3))
      );
      lp.append(qRow);
      lp.append(
        chk('Плоские грани (low-poly)', R.style, 'flat'),
        chk('Мозаичный цвет граней', R.style, 'faceColor'),
        S('Общая детализация', R.style, 'detail', 0.2, 1.2, 0.05),
        S('Детализация перьев', R.style, 'featherDetail', 0, 2, 1, { fmt: v => v === 0 ? 'минимум' : v === 1 ? 'средн.' : 'полная' }),
        S('Граней тела по кругу', B, 'seg', 5, 24, 1),
        S('Колец вдоль тела', B, 'rings', 4, 24, 1),
        S('Разброс оттенка перьев', R.style, 'jitter', 0, 0.3, 0.01)
      );

      colorBlock(B.colors, 'body', ['Цвет спины', 'Цвет боков', 'Цвет брюшка'], true);

      const st = sec('Профиль туловища (станции)', 'stations', false);
      st.append(el('div', 'be-hint', 'Сечения вдоль тела от хвоста (t=0) до груди (t=1): полуширина, полувысота, смещение центра по Y.'));
      B.stations.forEach((s, i) => {
        const sub = el('div', 'be-sub'), o = { t: s[0], w: s[1], h: s[2], dy: s[3] };
        const head = el('div', 'be-item-head', `<span><b>Сечение #${i + 1}</b></span><span class="btns"></span>`);
        if (B.stations.length > 3) {
          head.querySelector('.btns').append(button('✕', 'danger sm', () => { B.stations.splice(i, 1); commit(); }, 'height:18px;padding:0 5px'));
        }
        const sync = () => { s[0] = o.t; s[1] = o.w; s[2] = o.h; s[3] = o.dy; };
        sub.append(
          head,
          S('Позиция t', o, 't', 0, 1, 0.01, { onInput: sync }),
          S('Полуширина', o, 'w', 0.005, 0.4, 0.005, { onInput: sync }),
          S('Полувысота', o, 'h', 0.005, 0.4, 0.005, { onInput: sync }),
          S('Смещение по Y', o, 'dy', -0.2, 0.2, 0.005, { onInput: sync })
        );
        st.append(sub);
      });
      st.append(button('+ Добавить сечение', 'sec sm', () => {
        const m = Math.floor(B.stations.length / 2), a = B.stations[m - 1] || B.stations[0], b = B.stations[m];
        B.stations.splice(m, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, (a[3] + b[3]) / 2]);
        commit();
      }, 'width:100%'));
    }

    // =============== ОПЕРЕНИЕ (ОТДЕЛЬНЫЕ ПЁРЫШКИ НА ТЕЛЕ) ===============
    else if (tab === 'plumage') {
      const Pl = R.plumage;
      const m = sec('🪶 Оперение туловища', 'main', true);
      m.append(chk('Показывать оперение', Pl, 'on'));
      typeRow(m, 'plumage');
      m.append(sel('Где находятся', Pl, 'zone', [
        ['all', 'Равномерно по всему телу'],
        ['back', 'Только спина'],
        ['chest', 'Только грудь'],
        ['belly', 'Грудь и брюшко'],
        ['flanks', 'Бока туловища'],
        ['custom', 'Своя область (u, v)']
      ], () => renderInspector('plumage')));
      if (Pl.zone === 'custom') {
        SL(m, Pl, [
          ['Вдоль: от (0 хвост)', 'u0', 0.02, 0.98, 0.01],
          ['Вдоль: до (1 грудь)', 'u1', 0.02, 0.98, 0.01],
          ['Поперёк: от (0 спина)', 'v0', 0, 1, 0.01],
          ['Поперёк: до (1 низ)', 'v1', 0, 1, 0.01]
        ]);
      }
      SL(m, Pl, [
        ['Количество перьев', 'count', 0, 200, 1],
        ['Раскладка (seed)', 'seed', 1, 99, 1]
      ]);

      const f = sec('📐 Форма, отступ и длина по телу', 'shape', true);
      SL(f, Pl, [
        ['Базовая длина', 'len', 0.03, 0.6, 0.005],
        ['Ширина пера', 'wid', 0.01, 0.22, 0.002],
        ['Острота кончика', 'tip', 0, 1, 0.02],
        ['Изгиб (наружу ← → к телу)', 'droop', -0.45, 0.45, 0.01],
        ['Выпуклость пера', 'camber', 0, 0.4, 0.01],
        ['Отодвигание от тела (°)', 'lift', -5, 75, 1],
        ['Разброс отступа', 'liftVar', 0, 1, 0.02],
        ['Разворот по сторонам (°)', 'spread', 0, 45, 1],
        ['Посадка основания в тело', 'embed', 0, 0.04, 0.001]
      ]);
      f.append(el('div', 'be-grp', 'Размер / длина по форме тела'));
      SL(f, Pl, [
        ['Длина на спине (верх)', 'lenBack', 0.1, 2.5, 0.05],
        ['Длина на боках', 'lenSide', 0.1, 2.5, 0.05],
        ['Длина на груди / брюшке', 'lenChest', 0.1, 2.5, 0.05],
        ['Длина у хвоста (зад)', 'lenRear', 0.1, 2.5, 0.05],
        ['Длина у шеи (перед)', 'lenFront', 0.1, 2.5, 0.05],
        ['Ширина следует за длиной', 'widScale', 0, 1, 0.05],
        ['Случайный разброс размера', 'sizeVar', 0, 0.6, 0.02]
      ]);

      const c = sec('🎨 Раскраска пёрышек', 'col', false);
      const PC = Pl.colors;
      c.append(
        S('Брать цвет туловища', PC, 'bodyMix', 0, 1, 0.02),
        col('Свой цвет основания', PC, 'base'),
        col('Цвет кончиков', PC, 'tip'),
        S('Размер каймы на кончике', PC, 'tipSize', 0, 0.9, 0.02),
        col('Изнанка (нижняя сторона)', PC, 'under'),
        S('Поперечные полосы (число)', PC, 'bars', 0, 6, 1)
      );
      if ((PC.bars | 0) > 0) c.append(col('Цвет полос', PC, 'barCol'));
      c.append(S('Контраст между перьями', PC, 'shade', 0, 0.35, 0.01));

      const an = sec('💨 Анимация на ветру и в полёте', 'anim', true);
      const pRow = el('div', 'be-row'); pRow.style.marginBottom = '8px';
      ['perch', 'fly', 'glide'].forEach(md => {
        const lbl = md === 'perch' ? '🪺 Сидит' : md === 'fly' ? '🕊️ Полёт' : '🦅 Парение';
        const b = button(lbl, animMode === md ? 'act sm' : 'sec sm', () => { setMode(md); renderInspector('plumage'); });
        b.style.flex = '1';
        pRow.append(b);
      });
      an.append(pRow);
      SL(an, Pl, [
        ['Трепетание на ветру', 'flutter', 0, 2.5, 0.05],
        ['Волны от взмахов / потока', 'wave', 0, 2.5, 0.05],
        ['Податливость потоку', 'flex', 0, 2.0, 0.05],
        ['Взъерошивание в покое', 'puff', -0.5, 1.5, 0.05]
      ], { anim: true });
      const Lp = R.legPlumage = R.legPlumage || Core.clone(Core.DEFAULT.legPlumage);
      const lm = sec('🦵 Перья у основания ног («штаны»)', 'leg_main', true);
      lm.append(el('div', 'be-hint', 'Независимая категория перьев строго по кругу в точке входа ног в туловище. Автоматически перестраивается при сдвиге или изменении толщины ног на вкладке «Лапы».'));
      lm.append(chk('Показывать «штаны»', Lp, 'on'));
      lm.append(chk('Двигаться вместе с лапами (в полёте)', Lp, 'followLeg'));
      typeRow(lm, 'legPlumage');
      SL(lm, Lp, [
        ['Перьев по кругу (на ногу)', 'count', 3, 24, 1],
        ['Ярусов вдоль ноги', 'rows', 1, 4, 1],
        ['Шаг между ярусами', 'rowStep', 0.04, 0.35, 0.01],
        ['Смещение вниз от входа', 'drop', -0.06, 0.14, 0.005],
        ['Радиус кольца (× ноги)', 'ringScale', 0.6, 2.8, 0.05],
        ['Раскладка (seed)', 'seed', 1, 99, 1]
      ]);

      const lf = sec('📐 Форма перьев «штанов»', 'leg_shape', false);
      SL(lf, Lp, [
        ['Длина перьев', 'len', 0.04, 0.65, 0.005],
        ['Ширина пера', 'wid', 0.015, 0.20, 0.002],
        ['Острота кончика', 'tip', 0, 1, 0.02],
        ['Раскрытие от ноги (°)', 'flare', -20, 75, 1],
        ['Изгиб (наружу ← → к ноге)', 'droop', -0.45, 0.45, 0.01],
        ['Выпуклость пера', 'camber', 0, 0.4, 0.01],
        ['Наклон назад к хвосту (°)', 'sweep', -30, 55, 1],
        ['Разворот веером (°)', 'twist', -45, 45, 1],
        ['Разброс длины', 'lenVar', 0, 0.5, 0.02],
        ['Разброс раскрытия', 'flareVar', 0, 0.6, 0.02],
        ['Разброс по кругу', 'spreadVar', 0, 0.5, 0.02]
      ]);

      const lc = sec('🎨 Раскраска «штанов»', 'leg_col', false);
      const LPC = Lp.colors = Lp.colors || {};
      lc.append(
        S('Брать цвет низа тела', LPC, 'bodyMix', 0, 1, 0.02),
        col('Свой цвет основания', LPC, 'base'),
        col('Цвет кончиков', LPC, 'tip'),
        S('Размер каймы на кончике', LPC, 'tipSize', 0, 0.9, 0.02),
        col('Изнанка (внутренняя)', LPC, 'under'),
        S('Поперечные полосы (число)', LPC, 'bars', 0, 6, 1),
        col('Цвет полос', LPC, 'barCol'),
        S('Контраст между перьями', LPC, 'shade', 0, 0.35, 0.01)
      );

      const lan = sec('💨 Анимация «штанов»', 'leg_anim', false);
      const lpRow = el('div', 'be-row'); lpRow.style.marginBottom = '8px';
      ['perch', 'fly', 'glide'].forEach(md => {
        const lbl = md === 'perch' ? '🪺 Сидит' : md === 'fly' ? '🕊️ Полёт' : '🦅 Парение';
        const b = button(lbl, animMode === md ? 'act sm' : 'sec sm', () => { setMode(md); renderInspector('plumage'); });
        b.style.flex = '1';
        lpRow.append(b);
      });
      lan.append(lpRow);
      SL(lan, Lp, [
        ['Трепетание на ветру', 'flutter', 0, 2.5, 0.05],
        ['Податливость потоку', 'flex', 0, 2.0, 0.05],
        ['Распушение в покое', 'puff', -0.5, 1.5, 0.05]
      ], { anim: true });
    }

    


    // =============== ШЕЯ И ГОЛОВА ===============
    else if (tab === 'head') {
      const n = sec('Шея: форма', 'neck', false); const N = R.neck;
      typeRow(n, 'neck');
      SL(n, N, [
        ['Длина', 'len', 0.05, 1.4, 0.01], ['Звенья (изгиб/анимация)', 'segs', 1, 6, 1],
        ['Угол у основания (°)', 'a0', -20, 90, 1], ['Угол у головы (°)', 'a1', -20, 90, 1], ['S-изгиб (°)', 's', -90, 90, 1],
        ['Толщина у основания', 'thick0', 0.02, 0.3, 0.005], ['Толщина у головы', 'thick1', 0.02, 0.3, 0.005],
        ['Ширина (множитель)', 'w', 0.6, 1.5, 0.02], ['Место на груди (t)', 'attach', 0.6, 1, 0.01],
        ['Посадка по высоте', 'drop', -0.4, 0.8, 0.02], ['Граней по кругу', 'seg', 5, 20, 1]
      ]);
      colorBlock(N.colors, 'neck', ['Верх шеи', 'Бока шеи', 'Горло / низ'], false);

      const h = sec('Голова: форма', 'head', true); const H = R.head;
      typeRow(h, 'head');
      SL(h, H, [
        ['Размер (радиус)', 'size', 0.04, 0.35, 0.005], ['Длина (множитель)', 'len', 0.5, 2.2, 0.02],
        ['Ширина', 'w', 0.5, 1.6, 0.02], ['Высота', 'h', 0.5, 1.6, 0.02],
        ['Выпуклость лба', 'forehead', -1, 1.2, 0.02], ['Купол затылка / темени', 'crown', -1, 1.2, 0.02],
        ['Щёки / скулы', 'cheeks', -0.6, 1.0, 0.02], ['Полнота морды у клюва', 'snout', -0.6, 0.8, 0.02],
        ['Квадратность сечения', 'square', 1.4, 3.6, 0.05],
        ['Сдвиг вперёд-назад', 'offsetZ', -0.2, 0.7, 0.02], ['Сдвиг вверх-вниз', 'offsetY', -0.5, 0.5, 0.02],
        ['Подгонка к клюву', 'beakFit', 0, 1, 0.02],
        ['Наклон головы (°)', 'pitch', -50, 40, 1],
        ['Граней по кругу', 'seg', 5, 20, 1], ['Колец вдоль', 'rings', 4, 16, 1]
      ]);

      const hSt = sec('Профиль головы (станции)', 'head_stations', false);
      H.stations.forEach((s, i) => {
        const sub = el('div', 'be-sub'), o = { t: s[0], w: s[1], h: s[2], dy: s[3] };
        const head = el('div', 'be-item-head', `<span><b>Сечение #${i + 1}</b></span>`);
        const sync = () => { s[0] = o.t; s[1] = o.w; s[2] = o.h; s[3] = o.dy; };
        sub.append(head, S('Позиция t', o, 't', 0, 1, 0.01, { onInput: sync }), S('Полуширина', o, 'w', 0.1, 1.4, 0.01, { onInput: sync }), S('Полувысота', o, 'h', 0.1, 1.4, 0.01, { onInput: sync }), S('Смещение Y', o, 'dy', -0.3, 0.3, 0.01, { onInput: sync }));
        hSt.append(sub);
      });
      colorBlock(H.colors, 'head', ['Темя / макушка', 'Щёки / бока', 'Горло / низ'], true);

      const e = sec('Глаза', 'eye', false); const E = H.eye;
      e.append(
        col('Цвет глаза', E, 'col'),
        S('Размер', E, 'size', 0.05, 0.4, 0.005),
        S('Позиция вдоль (u)', E, 'u', 0.3, 0.9, 0.01),
        S('Позиция вокруг (v)', E, 'v', 0.25, 0.6, 0.01),
        chk('Блик в глазу', E, 'glint'),
        chk('Кольцо вокруг глаза', E, 'ringOn', { rerender: true })
      );
      if (E.ringOn) e.append(col('Цвет кольца', E, 'ring'));

      const c = sec('Хохолок', 'crest', false); const C = H.crest;
      SL(c, C, [['Число перьев', 'count', 0, 12, 1], ['Длина', 'len', 0.03, 0.6, 0.01], ['Наклон назад (°)', 'angle', 0, 120, 1], ['Ширина пера', 'width', 0.01, 0.12, 0.005]]);
      c.append(col('Цвет основания', C, 'col'), col('Цвет кончиков', C, 'col2'));
    }

    // =============== КЛЮВ ===============
    else if (tab === 'beak') {
      const b = sec('Форма клюва', 'shape', true); const K = R.beak;
      typeRow(b, 'beak');
      SL(b, K, [
        ['Длина', 'len', 0.03, 0.7, 0.005], ['Высота у основания', 'depth', 0.02, 0.2, 0.005], ['Ширина', 'w', 0.015, 0.15, 0.005],
        ['Изгиб вниз', 'curve', -0.3, 0.8, 0.01], ['Крючок на конце', 'hook', 0, 0.8, 0.01],
        ['Острота (0 лопатка → 1 игла)', 'taper', 0, 1, 0.02], ['Угол клюва (°)', 'angle', -30, 30, 1],
        ['Длина нижней части', 'lowerLen', 0.4, 1.05, 0.01], ['Высота нижней части', 'lowerDepth', 0.3, 1.4, 0.02],
        ['Граней по кругу', 'seg', 4, 16, 1], ['Колец вдоль', 'rings', 3, 14, 1]
      ]);
      const c = sec('🎨 Цвета клюва', 'col', true); const KC = K.colors;
      c.append(
        col('Верх у основания', KC, 'upper'), col('Верх у кончика', KC, 'upperTip'),
        col('Низ у основания', KC, 'lower'), col('Низ у кончика', KC, 'lowerTip'),
        S('Размер кончика', KC, 'tipSize', 0, 0.9, 0.02),
        col('Восковица (цевка)', KC, 'cere'), S('Размер восковицы', KC, 'cereSize', 0, 0.6, 0.01)
      );
    }

    // =============== ХВОСТ ===============
    else if (tab === 'tail') {
      const t = sec('Форма хвоста', 'shape', true); const T = R.tail;
      typeRow(t, 'tail');
      SL(t, T, [
        ['Длина', 'len', 0.1, 1.8, 0.01], ['Число перьев', 'count', 1, 16, 1], ['Ширина пера', 'w', 0.02, 0.3, 0.005],
        ['Раскрытие веера (°)', 'fan', 0, 140, 1], ['Подъём/опускание (°)', 'pitch', -50, 50, 1],
        ['Конец: вилка ← → клин', 'shape', -1, 1, 0.02, { fmt: v => v < -0.05 ? 'Вилка ' + v.toFixed(2) : v > 0.05 ? 'Клин +' + v.toFixed(2) : 'Прямой' }],
        ['Острота кончиков', 'tip', 0, 1, 0.02], ['Провисание перьев', 'droop', 0, 0.5, 0.01], ['Разнос у основания', 'root', 0, 0.3, 0.005],
        ['Плавность перехода (надхвостье)', 'covert', 0, 0.75, 0.01],
        ['Ширина перехода в хвост', 'covertW', 0.4, 1.8, 0.02],
        ['Глубина посадки в тело (t)', 'attach', 0.01, 0.2, 0.005]
      ]);
      const c = sec('🎨 Цвета хвоста', 'col', true); const TC = T.colors;
      TC.layers = TC.layers || [];
      c.append(
        col('Крайние перья', TC, 'base'), col('Центральные перья', TC, 'mid'), col('Кончики', TC, 'tip'),
        S('Размер каймы на кончиках', TC, 'tipSize', 0, 0.8, 0.01), col('Низ хвоста', TC, 'under'),
        S('Поперечные полосы (число)', TC, 'bars', 0, 8, 1), col('Цвет полос', TC, 'barCol')
      );
      const l = sec('✨ Акценты на хвосте (слои)', 'layers', false);
      layersEditor(l, 'tail', TC.layers);
      l.append(el('div', 'be-hint', 'На этой вкладке птица показана с раскрытыми крыльями; хвост анимируется на вкладке «Анимация».'));
    }

    // =============== КРЫЛЬЯ ===============
    else if (tab === 'wings') {
      const Wg = R.wings, P = R.anim.perch;

      // Быстрый переключатель позы прямо на вкладке крыльев
      const pv = el('div', 'be-row'); pv.style.marginBottom = '8px';
      const bOpen = button('🕊️ Раскрыты (T-поза)', animMode === 'rest' ? 'act sm' : 'sec sm', () => { setMode('rest'); renderInspector('wings'); });
      const bFold = button('🪺 Сложены (сидит)', animMode === 'perch' ? 'act sm' : 'sec sm', () => { setMode('perch'); renderInspector('wings'); });
      bOpen.style.flex = '1'; bFold.style.flex = '1';
      pv.append(bOpen, bFold);
      pane.append(pv);

      const w = sec('Основные размеры и форма', 'shape', true);
      typeRow(w, 'wings');

      // Безопасные прокси-параметры: не дают сложить плечо+предплечье > 0.84 и не выворачивают крыло
      const wProxy = {
        get hand() { return +clamp(1 - Wg.arm - Wg.fore, 0.16, 0.6).toFixed(3); },
        set hand(v) {
          const armSum = Math.max(0.01, Wg.arm + Wg.fore);
          const r = Wg.arm / armSum;
          const rest = 1 - clamp(v, 0.16, 0.6);
          Wg.arm = +(rest * r).toFixed(3);
          Wg.fore = +(rest * (1 - r)).toFixed(3);
        },
        get sweep() { return Wg.sweep2; },
        set sweep(v) {
          Wg.sweep2 = v;
          Wg.sweep1 = clamp(Math.round(v * 0.35 - 3), -12, Math.max(0, v - 6));
          Wg.sweep0 = clamp(Math.round(-8 + v * 0.12), -14, 4);
        }
      };

      SL(w, Wg, [
        ['Размах крыла', 'span', 0.22, 1.6, 0.01],
        ['Ширина (хорда)', 'chord', 0.14, 0.85, 0.01],
        ['Длина маховых концов', 'primLen', 0.15, 0.85, 0.01],
        ['Кончик: круглый ← → острый', 'pointed', 0, 1, 0.02]
      ]);
      w.append(
        S('Стреловидность назад (°)', wProxy, 'sweep', 0, 55, 1),
        S('Доля кисти (длиннокрылость)', wProxy, 'hand', 0.2, 0.56, 0.01),
        S('Поперечное V (°)', Wg, 'dihedral', -10, 30, 1),
        S('Расхождение «пальцев» (°)', Wg, 'splay', 0, 35, 1),
        S('Прогиб перьев вниз', Wg, 'droop', 0, 0.32, 0.01)
      );

      const att = sec('Крепление к телу', 'attach', true);
      SL(att, Wg, [
        ['Положение вдоль тела (t)', 'pos', 0.38, 0.8, 0.01],
        ['Высота крепления', 'up', 0.1, 0.85, 0.02],
        ['Погружение плеча в тело', 'shIn', 0, 0.09, 0.005]
      ]);

      const pf = sec('🪺 Сложенное крыло (когда птица сидит)', 'perch_fold', true, [
        { t: '👁 Показать', fn: () => { setMode('perch'); renderInspector('wings'); } }
      ]);
      pf.append(el('div', 'be-hint', '«Наклон вдоль спины» автоматически подстраивается под угол туловища — здесь можно докрутить его выше/ниже.'));
      SL(pf, P, [
        ['Прижатие сбоку (°)', 'roll', -105, -35, 1],
        ['Наклон вдоль спины (°)', 'wingPitch', -35, 45, 1],
        ['Сведение к хвосту (°)', 'wingTuck', -25, 35, 1],
        ['Отвод плеча назад (°)', 'shSweep', 35, 90, 1],
        ['Зазор от тела', 'clipMargin', 0, 0.06, 0.002]
      ], { anim: true, onInput: () => { if (animMode !== 'perch') setMode('perch'); } });
      pf.append(chk('Защита от проваливания в тело', P, 'antiClip', { pose: true, anim: true }));

      const adv = sec('🔧 Перья и тонкая геометрия костей', 'adv', false);
      SL(adv, Wg, [
        ['Первостепенных перьев', 'primCount', 4, 12, 1],
        ['Второстепенных перьев', 'secCount', 4, 14, 1],
        ['Третьестепенных перьев', 'tertials', 0, 5, 1],
        ['Ряды кроющих', 'covertRows', 0, 3, 1],
        ['Угол второстепенных (°)', 'secAngle', -20, 20, 1],
        ['Плечо (доля)', 'arm', 0.15, 0.45, 0.01],
        ['Предплечье (доля)', 'fore', 0.15, 0.45, 0.01],
        ['Стреловидность плеча (°)', 'sweep0', -20, 25, 1],
        ['Стреловидность предплечья (°)', 'sweep1', -15, 35, 1],
        ['Стреловидность кисти (°)', 'sweep2', 0, 65, 1]
      ]);

      const c = sec('🎨 Цвета крыльев', 'col', false); const WC = Wg.colors;
      WC.layers = WC.layers || [];
      c.append(
        col('Кроющие (верх)', WC, 'covert'), col('Большие кроющие', WC, 'greater'),
        col('Второстепенные', WC, 'secondary'), col('Первостепенные', WC, 'primary'),
        col('Кайма / кончики', WC, 'tip'), S('Размер каймы', WC, 'tipSize', 0, 0.8, 0.01),
        col('Низ крыла', WC, 'under'),
        el('div', 'be-grp', 'Акценты на крыле'),
        chk('Плечевое пятно', WC, 'shoulderOn', { rerender: true })
      );
      if (WC.shoulderOn) c.append(col('Цвет плеча', WC, 'shoulder'), S('Размер', WC, 'shoulderSize', 0.1, 1, 0.01));
      c.append(chk('Полоса на больших кроющих', WC, 'barOn', { rerender: true }));
      if (WC.barOn) c.append(col('Цвет полосы', WC, 'bar'));
      c.append(chk('Зеркальце (как у утки)', WC, 'specOn', { rerender: true }));
      if (WC.specOn) c.append(col('Цвет зеркальца', WC, 'speculum'), S('Размер', WC, 'specSize', 0.1, 1, 0.02));

      const l = sec('✨ Слои-акценты на крыле', 'layers', false);
      layersEditor(l, 'wings', WC.layers);
    }

    // =============== ЛАПЫ ===============
    else if (tab === 'legs') {
      const l = sec('Лапы', 'legs', true); const Lg = R.legs;
      l.append(chk('Показывать лапы', Lg, 'on'));
      typeRow(l, 'legs');
      SL(l, Lg, [
        ['Длина', 'len', 0.05, 1.6, 0.01], ['Толщина', 'thick', 0.008, 0.06, 0.001], ['Длина пальцев', 'toeLen', 0.03, 0.4, 0.005],
        ['Передние пальцы', 'toes', 1, 4, 1], ['Задний палец', 'back', 0, 1, 1], ['Разведение (x)', 'x', 0.02, 0.3, 0.005],
        ['Положение на теле (t)', 't', 0.25, 0.7, 0.01], ['Оперённость («штаны»)', 'feathered', 0, 1, 0.02], ['Перепонки', 'web', 0, 1, 1]
      ]);
      l.append(col('Цвет лап', Lg, 'col'), col('Цвет когтей', Lg, 'claw'));
      const LpLeg = R.legPlumage = R.legPlumage || Core.clone(Core.DEFAULT.legPlumage);
      l.append(el('div', 'be-grp', 'Перьевые «штаны» у основания ног'));
      l.append(chk('Показывать перьевые «штаны»', LpLeg, 'on'));
    }

    // =============== АНИМАЦИЯ ===============
    else if (tab === 'anim') {
      const A = R.anim;
      const g = sec('Общее', 'gen', true);
      g.append(S('Общая скорость анимации (в рецепте)', A, 'speed', 0.1, 3, 0.05, { anim: true }));
      g.append(el('div', 'be-hint', 'Три клипа — «Сидит», «Полёт» и «Парение» — плюс «Ручная поза». Изменения видны сразу при воспроизведении выбранного клипа.'));
      g.append(button('↺ Сбросить все настройки анимации к стандартным', 'sec sm', () => {
        if (!confirm('Сбросить параметры всех клипов анимации?')) return;
        R.anim = clone(Core.DEFAULT.anim); commit(); notifyHost();
      }, 'width:100%'));

      const mkClip = (title, mode, defs, extra) => {
        const b = sec(title, mode, mode === animMode, [
          { t: '▶ Показать', fn: () => setMode(mode) },
          { t: '↺ Сброс', fn: () => { R.anim[mode] = clone(Core.DEFAULT.anim[mode]); commit(); notifyHost(); } }
        ]);
        SL(b, A[mode], defs, { anim: true });
        if (extra) {
          b.append(el('div', 'be-grp', 'Поза сложенных крыльев'));
          SL(b, A[mode], extra, { anim: true });
          b.append(chk('Защита крыльев от проваливания в тело', A[mode], 'antiClip', { pose: true, anim: true }));
        }
      };
      mkClip('🪺 Сидит на месте', 'perch', PERCH_DEFS, PERCH_WING);
      mkClip('🕊️ Полёт (взмахи)', 'fly', FLY_DEFS);
      mkClip('🦅 Парение', 'glide', GLIDE_DEFS);

      const mp = sec('✋ Ручная поза', 'pose', animMode === 'pose', [
        { t: '▶ Включить позу', fn: () => setMode('pose') },
        { t: '↺ Сброс', fn: () => { manualPose = Core.defaultManualPose(R); if (animMode !== 'pose') setMode('pose'); else { repose(false); renderInspector('anim'); } } }
      ]);
      mp.append(el('div', 'be-hint', 'Позволяет вручную выставить крылья, шею, голову, клюв и хвост для скриншота или экспорта OBJ.'));

      SL(mp, manualPose, MANUAL_DEFS, { pose: true, onInput: () => { if (animMode !== 'pose') setMode('pose'); } });
      mp.append(chk('Защита крыльев от проваливания в тело', manualPose, 'antiClip', { pose: true }));
      mp.append(button('Взять позу из текущего клипа', 'sec sm', () => {
        const srcMode = (animMode === 'pose' || animMode === 'rest') ? 'perch' : animMode;
        const p = Core.evalPose(bird, srcMode, animT);
        const m = Core.defaultManualPose(R);

        m.fold = 0;
        if (srcMode === 'perch') {
          m.fold = R.anim.perch.fold;
          m.roll = R.anim.perch.roll;
          m.shSweep = clamp(R.anim.perch.shSweep - Math.max(0, R.body.tilt - 24) * 0.25, 30, 95);
          m.elFold = R.anim.perch.elFold;
          m.wrFold = R.anim.perch.wrFold;
          m.wingPitch = R.anim.perch.wingPitch || 0;
          m.wingTuck = R.anim.perch.wingTuck != null ? R.anim.perch.wingTuck : 8;
          m.antiClip = R.anim.perch.antiClip !== false;
          m.clipMargin = R.anim.perch.clipMargin != null ? R.anim.perch.clipMargin : 0.012;
        }
        const R2D = 180 / Math.PI;
        if (p.root) { m.bodyPitch = (p.root.rx || 0) * R2D; m.bodyRoll = (p.root.rz || 0) * R2D; m.bodyYaw = (p.root.ry || 0) * R2D; m.bodyY = p.root.ty || 0; }
        if (p.head) { m.headPitch = (p.head.rx || 0) * R2D; m.headYaw = (p.head.ry || 0) * R2D; m.headRoll = (p.head.rz || 0) * R2D; }
        if (p.jaw) m.beakOpen = clamp((p.jaw.rx || 0) / (35 * Math.PI / 180), 0, 1);
        if (p.tail) { m.tailPitch = (p.tail.rx || 0) * R2D; m.tailYaw = (p.tail.ry || 0) * R2D; }
        if (p.legL) m.legsTuck = clamp((p.legL.rx || 0) / (75 * Math.PI / 180), 0, 1);
        manualPose = m; setMode('pose');
      }, 'width:100%'));
    }

    // =============== ЭКСПОРТ ===============
    else if (tab === 'code') {
      const jbSec = sec('Рецепт (JSON)', 'json', true);
      jbSec.append(el('div', 'be-hint', 'Можно отредактировать JSON вручную и нажать «Применить» или скачать файл рецепта.'));
      const jb = el('textarea', 'be-code json'); jb.id = 'be-json-box'; jbSec.append(jb);
      const jBtns = el('div', 'be-row'); jBtns.style.cssText = 'margin-top:6px;flex-wrap:wrap';
      jBtns.append(
        button('✔ Применить JSON', '', () => {
          try {
            let t = jb.value.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').trim();
            const a = t.indexOf('{'), z = t.lastIndexOf('}'); if (a < 0 || z <= a) throw new Error('Не найден JSON-объект');
            loadRecipe(JSON.parse(t.substring(a, z + 1)), { mode: 'new' }); showToast('✓ Рецепт загружен');
          } catch (e) { showToast('⚠ ' + e.message); }
        }),
        button('📋 Копировать', 'sec sm', () => {
          const text = JSON.stringify(cleanRecipe(R), null, 1);
          (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => showToast('✓ JSON скопирован'), () => { jb.select(); document.execCommand('copy'); showToast('✓ JSON скопирован'); });
        }),
        button('⬇ .json', 'sec sm', () => download(safeName(R) + '.json', JSON.stringify(cleanRecipe(R), null, 1), 'application/json'))
      );
      jbSec.append(jBtns);

      const jsSec = sec('Автономный JS-код', 'js', false);
      jsSec.append(el('div', 'be-hint', 'Меш: 9 float на вершину (pos3 nrm3 rgb3), треугольники без индексов. Экспортируемый JS содержит то же ядро генерации и анимации, что и превью.'));
      const jsBtns = el('div', 'be-row'); jsBtns.style.marginBottom = '6px';
      jsBtns.append(
        button('📋 Копировать JS', '', () => {
          const t = generateJsCode(R);
          (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => showToast('✓ JS скопирован'), () => { const x = editorWin.querySelector('#be-code-box'); x.select(); document.execCommand('copy'); showToast('✓ JS скопирован'); });
        }),
        button('⬇ .js', 'sec sm', () => download(safeName(R) + '.js', generateJsCode(R), 'text/javascript'))
      );
      const cb = el('textarea', 'be-code'); cb.id = 'be-code-box'; cb.readOnly = true;
      jsSec.append(jsBtns, cb);

      const objSec = sec('OBJ (с цветами вершин)', 'obj', false);
      const oRow = el('div', 'be-row');
      const oSel = el('select'); oSel.innerHTML = '<option value="cur">Текущая поза / кадр</option><option value="rest">T-поза</option><option value="perch">Сидит</option><option value="fly">Полёт (t=0)</option><option value="glide">Парение</option>';
      const scInp = el('input'); scInp.type = 'number'; scInp.className = 'be-num'; scInp.value = objScale; scInp.step = 0.1; scInp.title = 'Масштаб (1 = единица модели, size/body.len м)';
      scInp.onchange = () => { objScale = +scInp.value || 1; };
      oRow.append(el('label', null, 'Поза / масштаб'), oSel, scInp);
      objSec.append(oRow, button('⬇ Скачать OBJ', '', () => {
        const md = oSel.value === 'cur' ? animMode : oSel.value;
        download(safeName(R) + '.obj', generateObj(R, objScale, md, md === animMode ? animT : 0, manualPose), 'text/plain');
      }));

      const bkSec = sec('Запекание анимации (кадры для шейдера)', 'bake', false);
      bkSec.append(el('div', 'be-hint', 'Топология вершин одинакова во всех кадрах: запеките N кадров для морфинга на GPU.'));
      const bk = { clip: (animMode === 'fly' || animMode === 'glide' || animMode === 'perch') ? animMode : 'fly', frames: 16, lod: 1, dur: 0 };
      bkSec.append(
        sel('Клип', bk, 'clip', [['perch', 'Сидит'], ['fly', 'Полёт'], ['glide', 'Парение']]),
        S('Кадров', bk, 'frames', 4, 48, 1, { pose: true }),
        S('LOD', bk, 'lod', 0, 2, 1, { pose: true }),
        S('Длительность, с (0 — период клипа)', bk, 'dur', 0, 12, 0.1, { pose: true }),
        button('⬇ Скачать bake.json', '', () => download(safeName(R) + '_' + bk.clip + '_bake.json', bakeToJson(R, bk.clip, bk.frames, bk.lod, bk.dur || 0), 'application/json'))
      );

      const mySec = sec('Мои сохранённые шаблоны', 'mine', true);
      const custom = loadCustom(), cKeys = Object.keys(custom);
      if (!cKeys.length) mySec.append(el('div', 'be-hint', 'Пока нет сохранённых птиц. Кнопка «💾 Шаблон» вверху сохраняет текущую птицу в браузере.'));
      cKeys.forEach(k => {
        const row = el('div', 'be-row'), lbl = el('label', null, custom[k].name || k);
        lbl.style.flex = '1';
        row.append(
          lbl,
          button('Загрузить', 'sec sm', () => loadRecipe(custom[k], { mode: 'custom', key: k })),
          button('✕', 'danger sm', () => {
            if (!confirm('Удалить шаблон «' + (custom[k].name || k) + '»?')) return;
            const c = loadCustom(); delete c[k]; saveCustom(c); refreshPresets(); renderInspector('code');
          })
        );
        mySec.append(row);
      });

      syncCodeBoxes(true);
    }

    pane.scrollTop = keepScroll;
  }

  function syncCodeBoxes(force) {
    if (!editorWin || activeTab !== 'code') return;
    const cb = editorWin.querySelector('#be-code-box'), jb = editorWin.querySelector('#be-json-box');
    if (cb && (force || !cb.value)) cb.value = generateJsCode(currentRecipe);
    if (jb && (force || document.activeElement !== jb)) jb.value = JSON.stringify(cleanRecipe(currentRecipe), null, 1);
  }

  // ===========================================================================
  // 10. ГЛАВНОЕ ОКНО И ПУБЛИЧНОЕ API
  // ===========================================================================
  function setMode(m) {
    animMode = m;
    const s = editorWin && editorWin.querySelector('#be-mode'); if (s) s.value = m;
    if (m === 'rest' || m === 'pose') playing = false;
    else playing = true;
    const A = currentRecipe.anim;
    const lift = m === 'fly' ? A.fly.height : m === 'glide' ? A.glide.height : 0;
    camTarget[1] = Math.max(0.2, restSize.h * 0.45) + lift * 0.85;
    const per = Core.clipPeriod(currentRecipe, (m === 'rest' || m === 'pose') ? 'perch' : m);
    const ts = editorWin && editorWin.querySelector('#be-time');
    if (ts) { ts.max = per; ts.value = (animT % per).toFixed(3); }
    updatePlayBtn();
    repose(false);
    if (activeTab === 'anim') renderInspector('anim');
  }
  function updatePlayBtn() {
    const b = editorWin && editorWin.querySelector('#be-play');
    if (b) b.textContent = playing ? '⏸' : '▶';
  }
  function showToast(text) {
    if (!editorWin) return;
    const t = editorWin.querySelector('#be-toast'); if (!t) return;
    t.textContent = text; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 2400);
  }

  function refreshPresets() {
    const s = editorWin && editorWin.querySelector('#be-preset'); if (!s) return;
    s.innerHTML = '';
    const S3 = window.WM && window.WM.slice3d;
    const cat = (S3 && S3.getRawActiveBirdCatalog) ? S3.getRawActiveBirdCatalog() : [];
    const addGrp = (label, items) => {
      if (!items.length) return;
      const g = document.createElement('optgroup'); g.label = label;
      items.forEach(([val, txt]) => { const o = document.createElement('option'); o.value = val; o.textContent = txt; g.append(o); });
      s.append(g);
    };
    addGrp('🐦 Птицы на карте (в сцене)', cat.map((b, i) => ['slot:' + i, `#${i + 1}. ${b.name || 'Птица'}`]));
    addGrp('📦 Заготовки птиц', PRESET_ORDER.map(k => ['def:' + k, PRESETS[k]().name]));
    const c = loadCustom();
    addGrp('💾 Мои сохранённые', Object.keys(c).map(k => ['cust:' + k, c[k].name || k]));
    updateActionBar();
  }

  function updateActionBar() {
    if (!editorWin) return;
    const badge = editorWin.querySelector('#be-source-badge'), upd = editorWin.querySelector('#be-act-update'), sel = editorWin.querySelector('#be-preset');
    const onSlot = currentTarget.mode === 'slot' && currentTarget.slot != null, name = currentRecipe.name || 'Птица';
    if (badge) {
      badge.className = 'be-source-badge ' + (onSlot ? 'on-map' : 'not-on-map');
      badge.innerHTML = onSlot ? `🟢 Слот #${currentTarget.slot + 1}` : '📦 Шаблон';
      badge.title = onSlot ? `Привязана к карте: слот #${currentTarget.slot + 1} (${name})` : `Заготовка «${name}» (не на карте)`;
    }
    if (upd) {
      upd.disabled = !onSlot;
      upd.innerHTML = onSlot ? `💾 Обновить слот #${currentTarget.slot + 1}` : '💾 Обновить слот (нет на карте)';
    }
    if (sel) {
      const v = onSlot ? 'slot:' + currentTarget.slot : currentTarget.mode === 'template' ? 'def:' + currentTarget.key : currentTarget.mode === 'custom' ? 'cust:' + currentTarget.key : '';
      if (v && [...sel.options].some(o => o.value === v)) sel.value = v;
      else if (sel.options.length && !v) {
        const opt = document.createElement('option'); opt.value = ''; opt.textContent = '✨ ' + name;
        sel.prepend(opt); sel.value = '';
      }
    }
  }

  function applyToHost(kind) {
    const rec = cleanRecipe(currentRecipe), S3 = (window.WM && window.WM.slice3d) || {};
    let done = false;
    if (kind === 'update') {
      if (currentTarget.mode === 'slot' && currentTarget.slot != null) {
        if (S3.updateBirdSlot) { S3.updateBirdSlot(currentTarget.slot, rec); done = true; }
        else if (typeof opts.onApply === 'function') { opts.onApply(rec, { mode: 'update', slot: currentTarget.slot }); done = true; }
      }
    } else {
      if (S3.addNewBird) {
        S3.addNewBird(rec); done = true;
        if (S3.getRawActiveBirdCatalog) {
          const n = S3.getRawActiveBirdCatalog().length;
          if (n > 0) currentTarget = { mode: 'slot', slot: n - 1 };
        }
      } else if (typeof opts.onApply === 'function') { opts.onApply(rec, { mode: 'add' }); done = true; }
    }
    try { window.dispatchEvent(new CustomEvent('wm:bird-apply', { detail: { recipe: rec, mode: kind, slot: currentTarget.slot } })); } catch (e) { }
    if (done) showToast(kind === 'update' ? '✓ Птица обновлена на карте' : '✓ Птица добавлена на карту');
    else {
      download(safeName(currentRecipe) + '.json', JSON.stringify(rec, null, 1), 'application/json');
      showToast('Приёмник не подключён — скачан JSON');
    }
    refreshPresets(); updateActionBar();
  }

  function closeMenus() {
    if (!editorWin) return;
    const dd = editorWin.querySelector('#be-map-dd');
    if (dd) dd.classList.remove('open');
  }

  function launchFlight() {
    const rec = cleanRecipe(currentRecipe);
    hasSessionRecipe = true;
    const S3 = window.WM && window.WM.slice3d;
    closeEditor(); // освобождаем WebGL2-контекст редактора перед запуском полёта

    if (S3 && S3.isOpen && S3.isOpen() && !S3.isMinimized() && typeof S3.startBirdFlight === 'function') {
      S3.startBirdFlight(rec);
      return;
    }

    // Резервный запуск в демо-мире, если 3D-срез не открыт
    const run = bf => bf.start({ recipe: rec });
    if (WM.birdFlight && typeof WM.birdFlight.start === 'function') {
      run(WM.birdFlight);
    } else {
      const s = document.createElement('script');
      s.src = 'js/birdFlight.js';
      s.async = true;
      s.onload = () => {
        if (WM.birdFlight && typeof WM.birdFlight.start === 'function') run(WM.birdFlight);
        else alert('Модуль полёта (WM.birdFlight) не инициализирован');
      };
      s.onerror = () => alert('Не удалось загрузить js/birdFlight.js');
      document.head.appendChild(s);
    }
  }

  function closeEditor() {
    clearTimeout(notifyTimer);
    cancelAnimationFrame(animId); autoRotate = false;
    if (!editorWin) return;
    if (onKey) window.removeEventListener('keydown', onKey);
    if (resizeObs) resizeObs.disconnect();

    try {
      if (gl) {
        [vao, pVao, hVao].forEach(v => v && gl.deleteVertexArray(v));
        [vbo, pVbo, hVbo].forEach(b => b && gl.deleteBuffer(b));
        if (prog) gl.deleteProgram(prog);
        if (hProg) gl.deleteProgram(hProg);
        const ext = gl.getExtension('WEBGL_lose_context');
        if (ext) ext.loseContext();
      }
    } catch (e) { }
    gl = null; vao = vbo = pVao = pVbo = hVao = hVbo = prog = hProg = null;
    onKey = null; resizeObs = null; bird = null;
    outBuf = null; vboData = null; vboCap = 0;
    history = currentRecipe ? [JSON.stringify(currentRecipe)] : [];
    historyIdx = 0;
    editorWin.remove(); editorWin = null;
    const cb = opts.onClose; opts = {};
    try { if (cb) cb(); } catch (e) { console.error(e); }
  }

  function openEditor(startRecipe, options) {
    options = options || {};
    if (editorWin) {
      if (startRecipe && typeof startRecipe === 'object') {
        opts = options;
        loadRecipe(startRecipe, options.slot != null ? { mode: 'slot', slot: options.slot } : { mode: 'new' });
      }
      return;
    }
    opts = options;
    if (!document.getElementById('be-style')) {
      const s = document.createElement('style'); s.id = 'be-style'; s.textContent = CSS; document.head.append(s);
    }
    editorWin = document.createElement('div'); editorWin.className = 'be-modal';
    editorWin.innerHTML = `
      <div class="be-head">
        <div class="be-head-left"><b>🐦 Конструктор птиц</b></div>
        <div class="be-head-center">
          <select id="be-preset" class="be-btn sec sm" title="Выбор птицы"></select>
          <button class="be-btn sec sm" id="be-new" title="Новая птица с чистого листа">＋</button>
          <div style="width:1px;height:16px;background:#30363d;margin:0 2px"></div>
          <button class="be-btn sm" id="be-flight-btn" title="Запустить полёт этой птицей над картой">🦅 Полёт</button>
          <button class="be-btn sec sm" id="be-save" title="Сохранить в шаблоны браузера">💾 Шаблон</button>
        </div>
        <div class="be-head-right">
          <button class="be-btn sec sm" id="be-undo" title="Отменить (Ctrl+Z)" disabled>↶</button>
          <button class="be-btn sec sm" id="be-redo" title="Повторить (Ctrl+Y)" disabled>↷</button>
          <div style="width:1px;height:16px;background:#30363d;margin:0 2px"></div>
          <button class="be-btn sec sm act" id="be-hl" title="Подсвечивать редактируемую часть">🔆</button>
          <button class="be-btn sec sm act" id="be-grid" title="Сетка и направление «вперёд»">📐</button>
          <button class="be-btn sec sm" id="be-wire" title="Каркас">Каркас</button>
          <button class="be-btn sec sm" id="be-lod" title="Уровень детализации">LOD: 0</button>
          <button class="be-btn danger sm" id="be-close" title="Закрыть (Esc)">✕</button>
        </div>
      </div>
      <div class="be-body">
        <div class="be-viewport">
          <canvas id="be-canvas"></canvas>
          <div class="be-toast" id="be-toast"></div>
          <div class="be-badge" id="be-stats">...</div>
          <div class="be-cam">
            <button class="be-btn sec sm" id="cam-front">Перед</button>
            <button class="be-btn sec sm" id="cam-side">Бок</button>
            <button class="be-btn sec sm" id="cam-top">Верх</button>
            <button class="be-btn sec sm" id="cam-34">3/4</button>
            <button class="be-btn sec sm" id="be-focus" title="Показать всё (F)">🎯</button>
            <button class="be-btn sec sm" id="be-auto" title="Вращение">⟳</button>
            <button class="be-btn sec sm" id="be-png" title="Скриншот PNG">📷</button>
          </div>
          <div class="be-bar">
            <h5>🎬 Предпросмотр позы и анимации</h5>
            <div class="be-row"><label>Поза</label>
              <select id="be-mode" style="font-size:11px;padding:2px 4px">
                <option value="rest">T-поза (крылья раскрыты)</option>
                <option value="perch">🪺 Сидит на месте</option>
                <option value="fly">🕊️ Полёт</option>
                <option value="glide">🦅 Парение</option>
                <option value="pose">✋ Ручная поза</option>
              </select>
              <button class="be-btn sec sm" id="be-play" title="Пуск / пауза (Пробел)">⏸</button>
            </div>
            <div class="be-row"><label>Время</label><input type="range" id="be-time" min="0" max="10" step="0.005" value="0"><span class="be-val" id="be-time-v" style="flex:0 0 46px">0.00 с</span></div>
            <div class="be-row"><label>Скорость</label><input type="range" id="be-speed" min="0.1" max="2.5" step="0.05" value="1"><span class="be-val" id="be-speed-v" style="flex:0 0 46px">1.0×</span></div>
            <div class="be-row">
              <label style="flex:1"><input type="checkbox" id="be-perch" checked style="vertical-align:middle;margin-right:4px">Жёрдочка</label>
              <label style="flex:1"><input type="checkbox" id="be-autopose" checked style="vertical-align:middle;margin-right:4px">Авто-поза</label>
            </div>
          </div>
        </div>
        <div class="be-side">
          <div class="be-tabs">
            <div class="be-tab act" data-t="body">Туловище</div>
            <div class="be-tab" data-t="plumage">Оперение</div>
            <div class="be-tab" data-t="tail">Хвост</div>
            <div class="be-tab" data-t="wings">Крылья</div>
            <div class="be-tab" data-t="head">Шея и голова</div>
            <div class="be-tab" data-t="beak">Клюв</div>
            <div class="be-tab" data-t="legs">Лапы</div>
            <div class="be-tab" data-t="anim">Анимация</div>
            <div class="be-tab" data-t="code">Экспорт</div>
          </div>
          <div class="be-content" id="be-pane"></div>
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
      const S3 = window.WM && window.WM.slice3d;
      const cat = (S3 && S3.getRawActiveBirdCatalog) ? S3.getRawActiveBirdCatalog() : [];
      if (cat.length) { currentRecipe = ensureRecipe(clone(cat[0])); currentTarget = { mode: 'slot', slot: 0 }; }
      else { currentRecipe = ensureRecipe(PRESETS.sparrow()); currentTarget = { mode: 'template', key: 'sparrow' }; }
    }
    manualPose = Core.defaultManualPose(currentRecipe);
    history = [JSON.stringify(currentRecipe)]; historyIdx = 0;
    animMode = options.clip || 'perch';
    playing = animMode !== 'rest' && animMode !== 'pose';
    animT = 0; animSpeed = 1; autoPose = true; showPerch = true; highlightPart = true;
    refreshPresets();

    $('#be-preset').onchange = e => {
      const v = e.target.value; if (!v) return;
      if (v.startsWith('slot:')) {
        const i = parseInt(v.slice(5), 10), cat = (window.WM && window.WM.slice3d && window.WM.slice3d.getRawActiveBirdCatalog) ? window.WM.slice3d.getRawActiveBirdCatalog() : [];
        if (cat[i]) loadRecipe(cat[i], { mode: 'slot', slot: i });
      } else if (v.startsWith('def:')) {
        const k = v.slice(4); if (PRESETS[k]) loadRecipe(PRESETS[k](), { mode: 'template', key: k });
      } else if (v.startsWith('cust:')) {
        const k = v.slice(5), c = loadCustom()[k]; if (c) loadRecipe(c, { mode: 'custom', key: k });
      }
    };
    $('#be-new').onclick = () => loadRecipe(Object.assign(Core.clone(Core.DEFAULT), { name: 'Новая птица' }), { mode: 'new' });

    $('#be-flight-btn').onclick = () => launchFlight();

    $('#be-save').onclick = () => {
      const name = prompt('Название шаблона:', currentRecipe.name || 'Моя птица'); if (!name) return;
      currentRecipe.name = name;
      const key = 'custom_' + Date.now(), c = loadCustom(); c[key] = cleanRecipe(currentRecipe);
      saveCustom(c); currentTarget = { mode: 'custom', key };
      showToast('✓ Сохранено в шаблоны'); refreshPresets(); renderInspector(activeTab);
    };

    $('#be-undo').onclick = undo; $('#be-redo').onclick = redo;
    $('#be-hl').onclick = e => { highlightPart = !highlightPart; e.currentTarget.classList.toggle('act', highlightPart); renderFrame(); };
    $('#be-grid').onclick = e => { showGrid = !showGrid; e.currentTarget.classList.toggle('act', showGrid); renderFrame(); };
    $('#be-wire').onclick = e => { isWire = !isWire; e.currentTarget.classList.toggle('act', isWire); repose(false); };
    $('#be-lod').onclick = e => { curLOD = (curLOD + 1) % 3; e.currentTarget.textContent = 'LOD: ' + curLOD; updateMesh(); };
    $('#be-close').onclick = closeEditor;

    const view = (yaw, pitch) => { camYaw = yaw; camPitch = pitch; renderFrame(); };
    $('#cam-front').onclick = () => view(0, 0.05);
    $('#cam-side').onclick = () => view(Math.PI / 2, 0.05);
    $('#cam-top').onclick = () => view(0, 1.5);
    $('#cam-34').onclick = () => view(0.85, 0.22);
    $('#be-focus').onclick = frameCamera;
    $('#be-auto').onclick = e => { autoRotate = !autoRotate; e.currentTarget.classList.toggle('act', autoRotate); renderFrame(); };
    $('#be-png').onclick = () => {
      renderFrame();
      const a = document.createElement('a'); a.href = gl.canvas.toDataURL('image/png');
      a.download = safeName(currentRecipe) + '.png'; document.body.append(a); a.click(); a.remove();
    };

    const togglePlay = () => { if (animMode === 'rest' || animMode === 'pose') return; playing = !playing; updatePlayBtn(); };
    $('#be-mode').onchange = e => setMode(e.target.value);
    $('#be-play').onclick = togglePlay;
    $('#be-time').oninput = e => {
      playing = false; updatePlayBtn();
      animT = +e.target.value; $('#be-time-v').textContent = animT.toFixed(2) + ' с';
      repose(false);
    };
    $('#be-speed').oninput = e => { animSpeed = +e.target.value; $('#be-speed-v').textContent = animSpeed.toFixed(1) + '×'; };
    $('#be-perch').onchange = e => { showPerch = e.target.checked; renderFrame(); };
    $('#be-autopose').onchange = e => { autoPose = e.target.checked; };

    const tabs = editorWin.querySelectorAll('.be-tab');
    tabs.forEach(t => t.onclick = () => {
      tabs.forEach(x => x.classList.remove('act')); t.classList.add('act');
      activeTab = t.dataset.t;
      if (autoPose && TAB_POSE[activeTab]) {
        setMode(TAB_POSE[activeTab]);
        const cv = TAB_CAM[activeTab]; if (cv) { camYaw = cv[0]; camPitch = cv[1]; renderFrame(); }
      } else if (activeTab === 'anim' && animMode === 'rest') setMode('perch');
      else renderFrame();
      renderInspector(activeTab);
    });

    const cv = $('#be-canvas');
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
    cv.onwheel = e => { e.preventDefault(); camDist = Math.max(0.3, Math.min(14, camDist * (e.deltaY > 0 ? 1.08 : 0.92))); renderFrame(); };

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
    if (window.ResizeObserver) { resizeObs = new ResizeObserver(() => renderFrame()); resizeObs.observe($('.be-viewport')); }

    $('#be-mode').value = animMode;
    $('#be-time').max = Core.clipPeriod(currentRecipe, (animMode === 'rest' || animMode === 'pose') ? 'perch' : animMode);
    updatePlayBtn();
    renderInspector('body');
    frameSoon();
    rebuildNow();
    updateUndoRedoBtns();
    updateActionBar();
    lastT = performance.now(); animId = requestAnimationFrame(animLoop);
  }

  // Публичное API
  const WM_ = window.WM = window.WM || {};
  const api = {
    open: openEditor, close: closeEditor, core: Core, presets: PRESETS, presetOrder: PRESET_ORDER,
    typeLibrary: TYPE_LIB, createBirdCore, recipeToMeshData, generateJsCode, generateObj, bakeToJson,
    cleanRecipe, download, getRecipe: () => cleanRecipe(currentRecipe || ensureRecipe(PRESETS.sparrow()))
  };
  WM_.birdEditor = api;
  WM_.slice3d = WM_.slice3d || {};
  WM_.slice3d.openBirdEditor = openEditor;
  WM_.slice3d.birdRecipeToMeshData = recipeToMeshData;

})();

//конец варианта 2
