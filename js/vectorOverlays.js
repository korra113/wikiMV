// js/vectorOverlays.js
(function () {
  'use strict';

  const WM = window.WM = window.WM || {};
  if (WM.vectorOverlays && WM.vectorOverlays._loaded) return;

  const DB_NAME = 'wm_vector_overlays_db';
  const DB_VERSION = 1;
  const STORE_FILES = 'files';
  const SETTINGS_KEY = 'wm_vector_overlays_settings_v1';

  const LAT_LIMIT = 85.051128;
  const DEG_TO_RAD = Math.PI / 180;
  const MAX_RENDER_POINTS_PER_FILE = 120000;
  const MAX_UI_OBJECTS_PER_PAGE = 120;
  const OUTLIER_JUMP_KM = 200;

  const PRESET_COLORS = [
    '#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4',
    '#3b82f6', '#8b5cf6', '#ec4899', '#eab308', '#ffffff'
  ];

  const DEFAULT_SETTINGS = {
    globalVisible: true,
    clickable: true,
    showLabels: true,
    showDistanceLine: true,
    lodEnabled: true,
    defaultMinZoom: 6
  };

  let map = null;
  let inited = false;
  let dbPromise = null;
  let settings = { ...DEFAULT_SETTINGS };
  let files = []; // [{ id, name, format, sizeBytes, createdAt, visible, styleOverride, minZoom, opacity, blendMode, showLabels, showKmTicks, casing, features: [...] }]

  let canvasLayer = null;
  let selectedHit = null; // { fileId, featureId, nearestLL, distFromCenterM, distFromGpsM }
  let cardAlts = [];
  let lastCardFeatureKey = '';
  let managerSearchQuery = '';
  let expandedFileIds = new Set();
  let stylePanelFileId = null;
  let visibleObjectLimitByFile = new Map();
  let lastInteractionAt = 0;

  let $ = id => document.getElementById(id);

  // =========================================================================
  // УТИЛИТЫ И ГЕОМЕТРИЯ
  // =========================================================================
  function toast(msg, ms = 2600) {
    if (WM.ui && typeof WM.ui.showToast === 'function') WM.ui.showToast(msg, ms);
    else console.info('[VectorOverlays]', msg);
  }

  function esc(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function clampLat(lat) {
    return Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, lat));
  }

  function fmtDistance(meters) {
    if (!meters || meters < 0.5) return '0 м';
    if (meters < 1000) return Math.round(meters) + ' м';
    const km = meters / 1000;
    return (km < 10 ? km.toFixed(2) : km.toFixed(1)) + ' км';
  }

  function fmtArea(m2) {
    if (!m2 || m2 < 1) return '0 м²';
    if (m2 < 10000) return Math.round(m2) + ' м²';
    if (m2 < 1000000) return (m2 / 10000).toFixed(2) + ' га';
    return (m2 / 1000000).toFixed(2) + ' км²';
  }

  function fmtBytes(bytes) {
    if (!bytes) return '0 Б';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' КБ';
    return (bytes / 1048576).toFixed(2) + ' МБ';
  }

  function haversineM(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * DEG_TO_RAD;
    const dLng = (lng2 - lng1) * DEG_TO_RAD;
    const a = Math.sin(dLat * 0.5) ** 2 +
      Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * (Math.sin(dLng * 0.5) ** 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function computeRingLengthM(ring, closed = false) {
    if (!ring || ring.length < 2) return 0;
    let total = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      total += haversineM(ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
    }
    if (closed && ring.length >= 3) {
      const a = ring[ring.length - 1], b = ring[0];
      if (Math.abs(a[0] - b[0]) > 1e-7 || Math.abs(a[1] - b[1]) > 1e-7) {
        total += haversineM(a[0], a[1], b[0], b[1]);
      }
    }
    return total;
  }

  function computeRingAreaM2(ring) {
    if (!ring || ring.length < 3) return 0;
    const R = 6378137;
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const p1 = ring[i];
      const p2 = ring[(i + 1) % ring.length];
      area += ((p2[1] - p1[1]) * DEG_TO_RAD) *
        (2 + Math.sin(p1[0] * DEG_TO_RAD) + Math.sin(p2[0] * DEG_TO_RAD));
    }
    return Math.abs(area * R * R * 0.5);
  }

  function cleanAndAnalyzeRings(rawRings, isPolygon) {
    const cleanRings = [];
    let invalidPoints = 0;

    for (let r = 0; r < rawRings.length; r++) {
      const raw = rawRings[r];
      if (!Array.isArray(raw)) continue;
      const out = [];
      for (let i = 0; i < raw.length; i++) {
        const pt = raw[i];
        if (!pt || pt.length < 2) { invalidPoints++; continue; }
        const lat = Number(pt[0]);
        const lng = Number(pt[1]);
        if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          invalidPoints++;
          continue;
        }
        const cLat = clampLat(lat);
        if (out.length > 0) {
          const prev = out[out.length - 1];
          if (Math.abs(prev[0] - cLat) < 1e-7 && Math.abs(prev[1] - lng) < 1e-7) continue;
        }
        out.push([+cLat.toFixed(6), +lng.toFixed(6)]);
      }

      if (isPolygon && out.length > 2) {
        const first = out[0], last = out[out.length - 1];
        if (Math.abs(first[0] - last[0]) < 1e-7 && Math.abs(first[1] - last[1]) < 1e-7) {
          out.pop();
        }
      }

      const minPts = isPolygon ? 3 : 2;
      if (out.length >= minPts) {
        cleanRings.push(out);
      }
    }

    return { cleanRings, invalidPoints };
  }

  function computeFeatureMetricsAndOutliers(rings, geomType) {
    let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
    let pointCount = 0;
    const samplePts = [];

    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      pointCount += ring.length;
      const step = Math.max(1, Math.floor(ring.length / 400));
      for (let i = 0; i < ring.length; i++) {
        const lat = ring[i][0], lng = ring[i][1];
        if (lat < s) s = lat;
        if (lat > n) n = lat;
        if (lng < w) w = lng;
        if (lng > e) e = lng;
        if (i % step === 0 && samplePts.length < 1000) {
          samplePts.push([lat, lng]);
        }
      }
    }

    if (!pointCount || s === Infinity) return null;

    const bbox = { s, n, w, e };

    // Робастный bbox (медиана + отсев выбросов > 200 км от ядра)
    let robustBbox = { ...bbox };
    let hasOutliers = false;
    let outlierCount = 0;

    if (samplePts.length >= 3) {
      const lats = samplePts.map(p => p[0]).sort((a, b) => a - b);
      const lngs = samplePts.map(p => p[1]).sort((a, b) => a - b);
      const mid = lats.length >> 1;
      const medLat = lats[mid];
      const medLng = lngs[mid];

      const q25Lat = lats[Math.floor(lats.length * 0.25)];
      const q75Lat = lats[Math.floor(lats.length * 0.75)];
      const q25Lng = lngs[Math.floor(lngs.length * 0.25)];
      const q75Lng = lngs[Math.floor(lngs.length * 0.75)];
      const iqrKm = Math.max(
        20,
        haversineM(q25Lat, q25Lng, q75Lat, q75Lng) / 1000
      );
      const maxCoreKm = Math.max(OUTLIER_JUMP_KM, iqrKm * 6);

      let rs = Infinity, rn = -Infinity, rw = Infinity, re = -Infinity;
      let coreCount = 0;

      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        for (let i = 0; i < ring.length; i++) {
          const lat = ring[i][0], lng = ring[i][1];
          const dKm = haversineM(medLat, medLng, lat, lng) / 1000;
          if (dKm <= maxCoreKm) {
            if (lat < rs) rs = lat;
            if (lat > rn) rn = lat;
            if (lng < rw) rw = lng;
            if (lng > re) re = lng;
            coreCount++;
          } else {
            outlierCount++;
          }
        }
      }

      if (coreCount > 0 && outlierCount > 0) {
        hasOutliers = true;
        robustBbox = { s: rs, n: rn, w: rw, e: re };
      }
    }

    // Проверка на гигантские скачки между соседними точками
    if (!hasOutliers && geomType !== 'Point') {
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        for (let i = 0; i < ring.length - 1; i++) {
          if (haversineM(ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]) > OUTLIER_JUMP_KM * 1000) {
            hasOutliers = true;
            break;
          }
        }
        if (hasOutliers) break;
      }
    }

    let lengthM = 0;
    let areaM2 = 0;
    if (geomType === 'LineString') {
      for (let r = 0; r < rings.length; r++) {
        lengthM += computeRingLengthM(rings[r], false);
      }
    } else if (geomType === 'Polygon') {
      if (rings[0]) {
        lengthM = computeRingLengthM(rings[0], true);
        areaM2 = computeRingAreaM2(rings[0]);
      }
      for (let r = 1; r < rings.length; r++) {
        areaM2 -= computeRingAreaM2(rings[r]);
      }
      areaM2 = Math.max(0, areaM2);
    }

    return { bbox, robustBbox, pointCount, lengthM, areaM2, hasOutliers, outlierCount };
  }

  function mergeBBoxes(boxes) {
    let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!b) continue;
      if (b.s < s) s = b.s;
      if (b.n > n) n = b.n;
      if (b.w < w) w = b.w;
      if (b.e > e) e = b.e;
    }
    return s === Infinity ? null : { s, n, w, e };
  }

  // =========================================================================
  // КЛИППИНГ В ЭКРАННЫХ КООРДИНАТАХ (ЗАЩИТА ОТ ЗАВИСАНИЙ НА ГИГАНТСКИХ ЛИНИЯХ)

  // =========================================================================

  const ringMercCache = new WeakMap();
  const ticksCache = new WeakMap();
  let _fallbackMercBuf = new Float64Array(0);
  let _clipX0 = 0, _clipY0 = 0, _clipX1 = 0, _clipY1 = 0;

  function getRingMercator(ring) {
    let arr = ringMercCache.get(ring);
    if (arr) return arr;
    const len = ring.length;
    arr = new Float64Array(len * 2);
    const inv4Pi = 1 / (4 * Math.PI);
    const inv360 = 1 / 360;
    for (let i = 0, j = 0; i < len; i++, j += 2) {
      const lat = clampLat(ring[i][0]);
      const sin = Math.sin(lat * DEG_TO_RAD);
      arr[j] = ring[i][1] * inv360 + 0.5;
      arr[j + 1] = 0.5 - Math.log((1 + sin) / (1 - sin)) * inv4Pi;
    }
    ringMercCache.set(ring, arr);
    return arr;
  }

  function getRingFallbackScreen(m, ring) {
    const need = ring.length * 2;
    if (_fallbackMercBuf.length < need) _fallbackMercBuf = new Float64Array(need);
    for (let i = 0, j = 0; i < ring.length; i++, j += 2) {
      const p = m.latLngToContainerPoint([ring[i][0], ring[i][1]]);
      _fallbackMercBuf[j] = p.x;
      _fallbackMercBuf[j + 1] = p.y;
    }
    return _fallbackMercBuf;
  }

  function clipSegmentFast(x0, y0, x1, y1, xmin, ymin, xmax, ymax) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0, t1 = 1;

    // -dx, dx, -dy, dy
    if (Math.abs(dx) < 1e-9) {
      if (x0 < xmin || x0 > xmax) return false;
    } else {
      const invDx = 1 / dx;
      let tEnter = (xmin - x0) * invDx;
      let tExit = (xmax - x0) * invDx;
      if (dx < 0) { const tmp = tEnter; tEnter = tExit; tExit = tmp; }
      if (tEnter > t0) t0 = tEnter;
      if (tExit < t1) t1 = tExit;
      if (t0 > t1) return false;
    }

    if (Math.abs(dy) < 1e-9) {
      if (y0 < ymin || y0 > ymax) return false;
    } else {
      const invDy = 1 / dy;
      let tEnter = (ymin - y0) * invDy;
      let tExit = (ymax - y0) * invDy;
      if (dy < 0) { const tmp = tEnter; tEnter = tExit; tExit = tmp; }
      if (tEnter > t0) t0 = tEnter;
      if (tExit < t1) t1 = tExit;
      if (t0 > t1) return false;
    }

    _clipX0 = x0 + t0 * dx;
    _clipY0 = y0 + t0 * dy;
    _clipX1 = x0 + t1 * dx;
    _clipY1 = y0 + t1 * dy;
    return true;
  }

  function getFeatureTicks(feat, stepM) {
    let byStep = ticksCache.get(feat.rings);
    if (!byStep) {
      byStep = Object.create(null);
      ticksCache.set(feat.rings, byStep);
    }
    if (byStep[stepM]) return byStep[stepM];

    const ticks = [];
    let accM = 0;
    let nextTickM = 0;
    for (let r = 0; r < feat.rings.length; r++) {
      const ring = feat.rings[r];
      for (let k = 0; k < ring.length - 1; k++) {
        const a = ring[k], b = ring[k + 1];
        const segM = haversineM(a[0], a[1], b[0], b[1]);
        if (segM < 0.1) continue;
        while (nextTickM <= accM + segM) {
          const frac = clamp((nextTickM - accM) / segM, 0, 1);
          const lbl = nextTickM === 0
            ? '0 км'
            : (nextTickM < 1000 ? `${nextTickM}м` : `${(nextTickM / 1000).toFixed(nextTickM % 1000 === 0 ? 0 : 1)} км`);
          ticks.push({
            lat: a[0] + frac * (b[0] - a[0]),
            lng: a[1] + frac * (b[1] - a[1]),
            lbl
          });
          nextTickM += stepM;
        }
        accM += segM;
      }
    }
    byStep[stepM] = ticks;
    return ticks;
  }


  function clipSegmentLiangBarsky(x0, y0, x1, y1, xmin, ymin, xmax, ymax) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0, t1 = 1;

    const p = [-dx, dx, -dy, dy];
    const q = [x0 - xmin, xmax - x0, y0 - ymin, ymax - y0];

    for (let i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-9) {
        if (q[i] < 0) return null;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return null;
          if (t > t0) t0 = t;
        } else {
          if (t < t0) return null;
          if (t < t1) t1 = t;
        }
      }
    }
    return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
  }

  function clipPolygonScreenRect(pts, minX, minY, maxX, maxY) {
    if (!pts || pts.length < 3) return [];
    const edges = [
      { inside: p => p[0] >= minX, intersect: (a, b) => [minX, a[1] + ((Math.abs(b[0] - a[0]) < 1e-9) ? 0 : (minX - a[0]) / (b[0] - a[0])) * (b[1] - a[1])] },
      { inside: p => p[0] <= maxX, intersect: (a, b) => [maxX, a[1] + ((Math.abs(b[0] - a[0]) < 1e-9) ? 0 : (maxX - a[0]) / (b[0] - a[0])) * (b[1] - a[1])] },
      { inside: p => p[1] >= minY, intersect: (a, b) => [a[0] + ((Math.abs(b[1] - a[1]) < 1e-9) ? 0 : (minY - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), minY] },
      { inside: p => p[1] <= maxY, intersect: (a, b) => [a[0] + ((Math.abs(b[1] - a[1]) < 1e-9) ? 0 : (maxY - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), maxY] }
    ];
    let output = pts;
    for (let e = 0; e < 4; e++) {
      const edge = edges[e];
      const input = output;
      output = [];
      if (!input.length) break;
      let S = input[input.length - 1];
      let sIn = edge.inside(S);
      for (let i = 0; i < input.length; i++) {
        const E = input[i];
        const eIn = edge.inside(E);
        if (eIn) {
          if (!sIn) output.push(edge.intersect(S, E));
          output.push(E);
        } else if (sIn) {
          output.push(edge.intersect(S, E));
        }
        S = E;
        sIn = eIn;
      }
    }
    return output;
  }

  // =========================================================================
  // ДЕКОДЕР ТЕКСТА (UTF-8 / WINDOWS-1251) И ZIP/KMZ INFLATE (RFC 1951)
  // =========================================================================
  function decodeBytesSmart(u8) {
    if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
    // Проверка BOM
    if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
      return new TextDecoder('utf-8').decode(u8.subarray(3));
    }
    try {
      const utf = new TextDecoder('utf-8', { fatal: true }).decode(u8);
      // Проверяем объявление encoding="windows-1251" внутри XML (редко, но бывает)
      if (/encoding=["'](?:windows-1251|cp1251)["']/i.test(utf.slice(0, 200))) {
        return new TextDecoder('windows-1251').decode(u8);
      }
      return utf;
    } catch (e) {
      try {
        return new TextDecoder('windows-1251').decode(u8);
      } catch (e2) {
        return new TextDecoder('utf-8').decode(u8);
      }
    }
  }

  // Pure-JS RFC 1951 Deflate Raw Inflate (резерв для старых браузеров/WebView без DecompressionStream('deflate-raw'))
  const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

  function buildHuffmanTable(lengths) {
    let maxLen = 0;
    for (let i = 0; i < lengths.length; i++) if (lengths[i] > maxLen) maxLen = lengths[i];
    const counts = new Int32Array(maxLen + 1);
    for (let i = 0; i < lengths.length; i++) if (lengths[i] > 0) counts[lengths[i]]++;

    const firstCode = new Int32Array(maxLen + 1);
    const firstSym = new Int32Array(maxLen + 1);
    let code = 0, symIdx = 0;
    for (let bits = 1; bits <= maxLen; bits++) {
      code = (code + counts[bits - 1]) << 1;
      firstCode[bits] = code;
      firstSym[bits] = symIdx;
      symIdx += counts[bits];
    }

    const offsets = firstSym.slice();
    const symbols = new Int32Array(symIdx);
    for (let i = 0; i < lengths.length; i++) {
      const len = lengths[i];
      if (len > 0) symbols[offsets[len]++] = i;
    }
    return { maxLen, counts, firstCode, firstSym, symbols };
  }

  let _fixedLitTable = null;
  let _fixedDistTable = null;
  function getFixedTables() {
    if (!_fixedLitTable) {
      const lit = new Uint8Array(288);
      for (let i = 0; i <= 143; i++) lit[i] = 8;
      for (let i = 144; i <= 255; i++) lit[i] = 9;
      for (let i = 256; i <= 279; i++) lit[i] = 7;
      for (let i = 280; i <= 287; i++) lit[i] = 8;
      _fixedLitTable = buildHuffmanTable(lit);
      const dist = new Uint8Array(32).fill(5);
      _fixedDistTable = buildHuffmanTable(dist);
    }
    return { lit: _fixedLitTable, dist: _fixedDistTable };
  }

  function inflateRawPureJs(src, expectedSize = 0) {
    let bytePos = 0, bitBuf = 0, bitCnt = 0;
    const readBits = (n) => {
      while (bitCnt < n) {
        if (bytePos >= src.length) throw new Error('Неожиданный конец потока deflate');
        bitBuf |= src[bytePos++] << bitCnt;
        bitCnt += 8;
      }
      const val = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return val;
    };

    const decodeSym = (tbl) => {
      let code = 0;
      for (let len = 1; len <= tbl.maxLen; len++) {
        code = (code << 1) | readBits(1);
        const c = tbl.counts[len];
        const idx = code - tbl.firstCode[len];
        if (idx >= 0 && idx < c) return tbl.symbols[tbl.firstSym[len] + idx];
      }
      throw new Error('Повреждён код Хаффмана в KMZ');
    };

    let cap = expectedSize > 0 ? expectedSize : Math.max(4096, src.length * 4);
    let out = new Uint8Array(cap);
    let outPos = 0;
    const ensureCap = (need) => {
      if (outPos + need <= out.length) return;
      let nextCap = out.length * 2;
      while (nextCap < outPos + need) nextCap *= 2;
      const next = new Uint8Array(nextCap);
      next.set(out.subarray(0, outPos));
      out = next;
    };

    let bfinal = 0;
    while (!bfinal) {
      bfinal = readBits(1);
      const btype = readBits(2);
      if (btype === 0) {
        bitBuf = 0; bitCnt = 0;
        if (bytePos + 4 > src.length) throw new Error('Некорректный несжатый блок');
        const len = src[bytePos] | (src[bytePos + 1] << 8);
        bytePos += 4;
        ensureCap(len);
        out.set(src.subarray(bytePos, bytePos + len), outPos);
        bytePos += len;
        outPos += len;
      } else if (btype === 1 || btype === 2) {
        let litTbl, distTbl;
        if (btype === 1) {
          const ft = getFixedTables();
          litTbl = ft.lit;
          distTbl = ft.dist;
        } else {
          const hlit = readBits(5) + 257;
          const hdist = readBits(5) + 1;
          const hclen = readBits(4) + 4;
          const clLens = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) clLens[CL_ORDER[i]] = readBits(3);
          const clTbl = buildHuffmanTable(clLens);
          const allLens = new Uint8Array(hlit + hdist);
          let idx = 0;
          while (idx < hlit + hdist) {
            const sym = decodeSym(clTbl);
            if (sym < 16) {
              allLens[idx++] = sym;
            } else {
              let rep = 0, val = 0;
              if (sym === 16) { val = allLens[idx - 1]; rep = 3 + readBits(2); }
              else if (sym === 17) { val = 0; rep = 3 + readBits(3); }
              else { val = 0; rep = 11 + readBits(7); }
              while (rep-- > 0 && idx < allLens.length) allLens[idx++] = val;
            }
          }
          litTbl = buildHuffmanTable(allLens.subarray(0, hlit));
          distTbl = buildHuffmanTable(allLens.subarray(hlit));
        }

        while (true) {
          const sym = decodeSym(litTbl);
          if (sym < 256) {
            ensureCap(1);
            out[outPos++] = sym;
          } else if (sym === 256) {
            break;
          } else {
            const lIdx = sym - 257;
            const len = LEN_BASE[lIdx] + (LEN_EXTRA[lIdx] ? readBits(LEN_EXTRA[lIdx]) : 0);
            const dSym = decodeSym(distTbl);
            const dist = DIST_BASE[dSym] + (DIST_EXTRA[dSym] ? readBits(DIST_EXTRA[dSym]) : 0);
            ensureCap(len);
            for (let k = 0; k < len; k++) {
              out[outPos] = out[outPos - dist];
              outPos++;
            }
          }
        }
      } else {
        throw new Error('Неизвестный тип блока deflate в KMZ');
      }
    }
    return out.subarray(0, outPos);
  }

  async function decompressDeflateRaw(compressedU8, expectedSize = 0) {
    if (typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const ab = await new Response(new Blob([compressedU8]).stream().pipeThrough(ds)).arrayBuffer();
        return new Uint8Array(ab);
      } catch (e) {}
    }
    return inflateRawPureJs(compressedU8, expectedSize);
  }

  async function extractKmlsFromKmz(arrayBuffer) {
    const u8 = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);

    // 1. Поиск End of Central Directory (0x06054b50) с конца файла
    let eocdOffset = -1;
    const minSearch = Math.max(0, u8.length - 65558);
    for (let i = u8.length - 22; i >= minSearch; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) throw new Error('Файл не является корректным KMZ (ZIP)');

    const totalEntries = dv.getUint16(eocdOffset + 10, true);
    const cdOffset = dv.getUint32(eocdOffset + 16, true);
    if (cdOffset >= u8.length) throw new Error('Повреждена структура каталога KMZ');

    const kmlEntries = [];
    let pos = cdOffset;
    for (let i = 0; i < totalEntries && pos + 46 <= u8.length; i++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) break;
      const flags = dv.getUint16(pos + 8, true);
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const uncompSize = dv.getUint32(pos + 24, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localHdrOffset = dv.getUint32(pos + 42, true);

      const nameBytes = u8.subarray(pos + 46, pos + 46 + nameLen);
      const fname = (flags & 0x0800) ? new TextDecoder('utf-8').decode(nameBytes) : decodeBytesSmart(nameBytes);

      if (/\.kml$/i.test(fname) && !fname.startsWith('__MACOSX/')) {
        kmlEntries.push({ fname, method, compSize, uncompSize, localHdrOffset });
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }

    if (!kmlEntries.length) throw new Error('Внутри KMZ-архива не найдено KML-файлов');

    // Сортируем: doc.kml всегда первый
    kmlEntries.sort((a, b) => {
      const aDoc = /(?:^|\/)doc\.kml$/i.test(a.fname) ? 0 : 1;
      const bDoc = /(?:^|\/)doc\.kml$/i.test(b.fname) ? 0 : 1;
      return aDoc - bDoc;
    });

    const out = [];
    for (const ent of kmlEntries) {
      const lh = ent.localHdrOffset;
      if (lh + 30 > u8.length || dv.getUint32(lh, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(lh + 26, true);
      const lExtraLen = dv.getUint16(lh + 28, true);
      const dataStart = lh + 30 + lNameLen + lExtraLen;
      const dataEnd = Math.min(u8.length, dataStart + ent.compSize);
      const rawChunk = u8.subarray(dataStart, dataEnd);

      let kmlBytes;
      if (ent.method === 0) kmlBytes = rawChunk;
      else if (ent.method === 8) kmlBytes = await decompressDeflateRaw(rawChunk, ent.uncompSize);
      else continue;

      out.push({ fname: ent.fname, text: decodeBytesSmart(kmlBytes) });
    }

    if (!out.length) throw new Error('Не удалось распаковать KML из KMZ');
    return out;
  }

  // =========================================================================
  // ПАРСЕРЫ ФОРМАТОВ: KML, PLT (OziExplorer), GPX, GeoJSON
  // =========================================================================
  function parseKmlColor(aabbggrr) {
    if (!aabbggrr) return null;
    const h = String(aabbggrr).trim().replace(/^#/, '');
    if (h.length === 8) {
      const a = parseInt(h.slice(0, 2), 16) / 255;
      const b = h.slice(2, 4);
      const g = h.slice(4, 6);
      const r = h.slice(6, 8);
      if (isNaN(a)) return null;
      return { hex: `#${r}${g}${b}`.toLowerCase(), opacity: +a.toFixed(3) };
    }
    if (h.length === 6) {
      return { hex: `#${h}`.toLowerCase(), opacity: 1.0 };
    }
    return null;
  }

  let _decodeTextarea = null;
  function sanitizeDescription(rawHtml) {
    if (!rawHtml) return '';
    let s = String(rawHtml)
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|tr|li|h[1-6])>/gi, '\n')
      .replace(/<td[^>]*>/gi, '  ')
      .replace(/<[^>]+>/g, '');
    if (s.indexOf('&') !== -1) {
      if (!_decodeTextarea) _decodeTextarea = document.createElement('textarea');
      _decodeTextarea.innerHTML = s;
      s = _decodeTextarea.value;
    }
    return s.replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);
  }

  function childByLocal(el, localName) {
    if (!el || !el.children) return null;
    for (let i = 0; i < el.children.length; i++) {
      const ch = el.children[i];
      if ((ch.localName || ch.nodeName) === localName) return ch;
    }
    return null;
  }

  function childrenByLocal(el, localName) {
    const res = [];
    if (!el || !el.children) return res;
    for (let i = 0; i < el.children.length; i++) {
      const ch = el.children[i];
      if ((ch.localName || ch.nodeName) === localName) res.push(ch);
    }
    return res;
  }

  function findByLocal(el, localName) {
    const res = [];
    if (!el) return res;
    const walk = (node) => {
      const kids = node.children;
      if (!kids) return;
      for (let i = 0; i < kids.length; i++) {
        const ch = kids[i];
        if ((ch.localName || ch.nodeName) === localName) res.push(ch);
        walk(ch);
      }
    };
    walk(el);
    return res;
  }

  function parseKmlStyleNode(styleNode) {
    if (!styleNode) return null;
    const out = {};
    const ls = childByLocal(styleNode, 'LineStyle');
    if (ls) {
      const c = parseKmlColor(childByLocal(ls, 'color')?.textContent);
      const w = parseFloat(childByLocal(ls, 'width')?.textContent);
      if (c) {
        out.strokeColor = c.hex;
        out.strokeOpacity = clamp(c.opacity, 0.05, 1.0);
      }
      if (isFinite(w) && w > 0) out.strokeWidth = clamp(w, 0.5, 10);
    }
    const ps = childByLocal(styleNode, 'PolyStyle');
    if (ps) {
      const c = parseKmlColor(childByLocal(ps, 'color')?.textContent);
      const fillFlag = childByLocal(ps, 'fill')?.textContent?.trim();
      const outlineFlag = childByLocal(ps, 'outline')?.textContent?.trim();
      if (c) {
        out.fillColor = c.hex;
        out.fillOpacity = clamp(c.opacity, 0, 0.9);
      }
      if (fillFlag === '0') out.fillOpacity = 0;
      if (outlineFlag === '0') out.strokeOpacity = 0;
    }
    const is = childByLocal(styleNode, 'IconStyle');
    if (is) {
      const c = parseKmlColor(childByLocal(is, 'color')?.textContent);
      if (c) out.iconColor = c.hex;
    }
    return Object.keys(out).length ? out : null;
  }

  function parseKmlCoordinatesText(coordText) {
    if (!coordText) return [];
    const pts = [];
    const len = coordText.length;
    let i = 0;

    const skipWs = () => {
      while (i < len && coordText.charCodeAt(i) <= 32) i++;
    };
    const readNum = () => {
      const start = i;
      while (i < len) {
        const ch = coordText.charCodeAt(i);
        if (ch <= 32 || ch === 44) break; // whitespace or ','
        i++;
      }
      return i > start ? parseFloat(coordText.slice(start, i)) : NaN;
    };

    while (i < len) {
      skipWs();
      if (i >= len) break;
      const lng = readNum();
      skipWs();
      if (i >= len || coordText.charCodeAt(i) !== 44) continue; // нет запятой — пропускаем токен
      i++; // ','
      skipWs();
      const lat = readNum();
      // Пропускаем altitude и возможные лишние компоненты через запятую
      while (i < len) {
        skipWs();
        if (i < len && coordText.charCodeAt(i) === 44) {
          i++;
          skipWs();
          while (i < len) {
            const ch = coordText.charCodeAt(i);
            if (ch <= 32 || ch === 44) break;
            i++;
          }
        } else {
          break;
        }
      }
      pts.push([lat, lng]);
    }
    return pts;
  }

  function parseKml(kmlText, fileName = 'file.kml') {
    const doc = new DOMParser().parseFromString(kmlText, 'text/xml');
    const parseErr = doc.querySelector('parsererror');
    if (parseErr && !doc.querySelector('Placemark')) {
      throw new Error('Ошибка чтения XML-разметки KML');
    }

    // 1. Индексируем Style и StyleMap по id
    const stylesById = new Map();
    findByLocal(doc.documentElement, 'Style').forEach(st => {
      const id = st.getAttribute('id');
      if (id) {
        const parsed = parseKmlStyleNode(st);
        if (parsed) stylesById.set('#' + id, parsed);
      }
    });

    const styleMapsById = new Map();
    findByLocal(doc.documentElement, 'StyleMap').forEach(sm => {
      const id = sm.getAttribute('id');
      if (!id) return;
      const pairs = childrenByLocal(sm, 'Pair');
      for (const p of pairs) {
        const key = childByLocal(p, 'key')?.textContent?.trim();
        const url = childByLocal(p, 'styleUrl')?.textContent?.trim();
        const inlineSt = childByLocal(p, 'Style');
        if (key === 'normal' || !styleMapsById.has('#' + id)) {
          if (url) styleMapsById.set('#' + id, url);
          else if (inlineSt) {
            const parsed = parseKmlStyleNode(inlineSt);
            if (parsed) stylesById.set('#' + id, parsed);
          }
          if (key === 'normal') break;
        }
      }
    });

    const resolveStyle = (pm) => {
      const base = {
        strokeColor: '#3b82f6',
        strokeWidth: 2.5,
        strokeOpacity: 0.9,
        fillColor: '#3b82f6',
        fillOpacity: 0.18,
        dashArray: ''
      };
      let url = childByLocal(pm, 'styleUrl')?.textContent?.trim();
      if (url && styleMapsById.has(url)) url = styleMapsById.get(url);
      if (url && stylesById.has(url)) Object.assign(base, stylesById.get(url));
      const inlineSt = parseKmlStyleNode(childByLocal(pm, 'Style'));
      if (inlineSt) Object.assign(base, inlineSt);
      return base;
    };

    const docNode = childByLocal(doc.documentElement, 'Document') || doc.documentElement;
    const docTitle = childByLocal(docNode, 'name')?.textContent?.trim();

    const features = [];
    let skippedInvalidPts = 0;

    const extractGeometry = (geomNode, pmMeta, idxHint) => {
      const tag = geomNode.localName || geomNode.nodeName;

      if (tag === 'Point') {
        const coordsNode = childByLocal(geomNode, 'coordinates');
        const raw = parseKmlCoordinatesText(coordsNode?.textContent);
        const { cleanRings, invalidPoints } = cleanAndAnalyzeRings([raw], false);
        skippedInvalidPts += invalidPoints;
        // Для Point разрешаем 1 точку
        let pt = null;
        if (raw.length >= 1) {
          const lat = Number(raw[0][0]), lng = Number(raw[0][1]);
          if (isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
            pt = [+clampLat(lat).toFixed(6), +lng.toFixed(6)];
          }
        }
        if (pt) {
          const metrics = computeFeatureMetricsAndOutliers([[pt]], 'Point');
          if (metrics) {
            features.push({
              ...pmMeta,
              id: `vo_${Date.now()}_${features.length}_${Math.floor(Math.random() * 1000)}`,
              geomType: 'Point',
              rings: [[pt]],
              ...metrics
            });
          }
        }
        return;
      }

      if (tag === 'LineString' || tag === 'LinearRing') {
        const coordsNode = childByLocal(geomNode, 'coordinates');
        const raw = parseKmlCoordinatesText(coordsNode?.textContent);
        const { cleanRings, invalidPoints } = cleanAndAnalyzeRings([raw], false);
        skippedInvalidPts += invalidPoints;
        if (cleanRings.length) {
          const metrics = computeFeatureMetricsAndOutliers(cleanRings, 'LineString');
          if (metrics) {
            features.push({
              ...pmMeta,
              id: `vo_${Date.now()}_${features.length}_${Math.floor(Math.random() * 1000)}`,
              geomType: 'LineString',
              rings: cleanRings,
              ...metrics
            });
          }
        }
        return;
      }

      if (tag === 'Polygon') {
        const rawRings = [];
        const outer = childByLocal(geomNode, 'outerBoundaryIs');
        const outerRing = outer ? childByLocal(outer, 'LinearRing') : null;
        if (outerRing) {
          rawRings.push(parseKmlCoordinatesText(childByLocal(outerRing, 'coordinates')?.textContent));
        }
        const inners = childrenByLocal(geomNode, 'innerBoundaryIs');
        for (const inn of inners) {
          const lr = childByLocal(inn, 'LinearRing');
          if (lr) {
            rawRings.push(parseKmlCoordinatesText(childByLocal(lr, 'coordinates')?.textContent));
          }
        }
        const { cleanRings, invalidPoints } = cleanAndAnalyzeRings(rawRings, true);
        skippedInvalidPts += invalidPoints;
        if (cleanRings.length) {
          const metrics = computeFeatureMetricsAndOutliers(cleanRings, 'Polygon');
          if (metrics) {
            features.push({
              ...pmMeta,
              id: `vo_${Date.now()}_${features.length}_${Math.floor(Math.random() * 1000)}`,
              geomType: 'Polygon',
              rings: cleanRings,
              ...metrics
            });
          }
        }
        return;
      }

      if (tag === 'Track') {
        const coords = childrenByLocal(geomNode, 'coord');
        const raw = [];
        for (const c of coords) {
          const p = (c.textContent || '').trim().split(/\s+/);
          if (p.length >= 2) raw.push([parseFloat(p[1]), parseFloat(p[0])]);
        }
        const { cleanRings, invalidPoints } = cleanAndAnalyzeRings([raw], false);
        skippedInvalidPts += invalidPoints;
        if (cleanRings.length) {
          const metrics = computeFeatureMetricsAndOutliers(cleanRings, 'LineString');
          if (metrics) {
            features.push({
              ...pmMeta,
              id: `vo_${Date.now()}_${features.length}_${Math.floor(Math.random() * 1000)}`,
              geomType: 'LineString',
              rings: cleanRings,
              ...metrics
            });
          }
        }
        return;
      }

      if (tag === 'MultiGeometry' || tag === 'MultiTrack') {
        for (let i = 0; i < geomNode.children.length; i++) {
          extractGeometry(geomNode.children[i], pmMeta, i);
        }
      }
    };

    const walkContainer = (node, folderPath) => {
      if (!node || !node.children) return;
      for (let i = 0; i < node.children.length; i++) {
        const ch = node.children[i];
        const tag = ch.localName || ch.nodeName;
        if (tag === 'Document' || tag === 'Folder') {
          const fName = childByLocal(ch, 'name')?.textContent?.trim();
          const nextPath = (tag === 'Folder' && fName)
            ? (folderPath ? `${folderPath} / ${fName}` : fName)
            : folderPath;
          walkContainer(ch, nextPath);
        } else if (tag === 'Placemark') {
          const pmName = childByLocal(ch, 'name')?.textContent?.trim() || `Объект #${features.length + 1}`;
          const desc = sanitizeDescription(childByLocal(ch, 'description')?.textContent || '');
          const st = resolveStyle(ch);
          const pmMeta = {
            name: pmName,
            description: desc,
            folder: folderPath || docTitle || '',
            style: st,
            visible: true
          };
          const geomTags = ['Point', 'LineString', 'LinearRing', 'Polygon', 'MultiGeometry', 'Track', 'MultiTrack'];
          for (let g = 0; g < ch.children.length; g++) {
            const gNode = ch.children[g];
            if (geomTags.includes(gNode.localName || gNode.nodeName)) {
              extractGeometry(gNode, pmMeta, g);
            }
          }
        }
      }
    };

    walkContainer(doc.documentElement, '');

    if (!features.length) {
      throw new Error('В KML не найдено геометрических объектов (Placemark)');
    }

    return {
      title: docTitle || fileName.replace(/\.(kml|kmz)$/i, ''),
      features,
      skippedInvalidPts
    };
  }

  function parseOziColor(val) {
    const n = parseInt(val, 10);
    if (!isFinite(n) || n < 0) return '#ef4444';
    const r = n & 0xFF;
    const g = (n >> 8) & 0xFF;
    const b = (n >> 16) & 0xFF;
    const hex = x => x.toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }

  function parsePlt(text, fileName = 'track.plt') {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length < 7 || !/OziExplorer/i.test(lines[0])) {
      throw new Error('Файл не является треком OziExplorer (.plt)');
    }

    const metaParts = (lines[4] || '').split(',');
    const width = clamp(parseFloat(metaParts[1]) || 2.5, 0.8, 8);
    const strokeColor = parseOziColor(metaParts[2]);
    const trackName = (metaParts[3] || '').trim() || fileName.replace(/\.plt$/i, '');

    const rawRings = [];
    let curSeg = [];

    for (let i = 6; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const p = line.split(',');
      if (p.length < 2) continue;
      const lat = parseFloat(p[0]);
      const lng = parseFloat(p[1]);
      const code = parseInt(p[2], 10) || 0;

      if (code === 1 && curSeg.length > 0) {
        rawRings.push(curSeg);
        curSeg = [];
      }
      curSeg.push([lat, lng]);
    }
    if (curSeg.length > 0) rawRings.push(curSeg);

    const { cleanRings, invalidPoints } = cleanAndAnalyzeRings(rawRings, false);
    if (!cleanRings.length) throw new Error('В PLT-файле не найдено корректных координат');

    // Проверяем, замкнут ли трек (как в контурах из SAS.Planet)
    let isClosedLoop = false;
    let closedAreaM2 = 0;
    if (cleanRings.length === 1 && cleanRings[0].length >= 4) {
      const r = cleanRings[0];
      const first = r[0], last = r[r.length - 1];
      if (haversineM(first[0], first[1], last[0], last[1]) < 5.0) {
        isClosedLoop = true;
        closedAreaM2 = computeRingAreaM2(r);
      }
    }

    const metrics = computeFeatureMetricsAndOutliers(cleanRings, 'LineString');
    if (!metrics) throw new Error('Некорректная геометрия PLT');
    if (isClosedLoop && closedAreaM2 > 0) metrics.areaM2 = closedAreaM2;

    return {
      title: trackName,
      features: [{
        id: `vo_${Date.now()}_0_${Math.floor(Math.random() * 1000)}`,
        name: trackName,
        description: isClosedLoop ? 'Замкнутый контур из OziExplorer (.plt)' : 'Трек OziExplorer (.plt)',
        folder: '',
        geomType: 'LineString',
        rings: cleanRings,
        style: {
          strokeColor,
          strokeWidth: width,
          strokeOpacity: 0.92,
          fillColor: strokeColor,
          fillOpacity: 0.15,
          dashArray: ''
        },
        visible: true,
        ...metrics
      }],
      skippedInvalidPts: invalidPoints
    };
  }

  function parseGpx(text, fileName = 'track.gpx') {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    const features = [];
    let skippedInvalidPts = 0;

    findByLocal(doc.documentElement, 'trk').forEach((trk, idx) => {
      const name = childByLocal(trk, 'name')?.textContent?.trim() || `Трек #${idx + 1}`;
      const rawRings = [];
      childrenByLocal(trk, 'trkseg').forEach(seg => {
        const pts = [];
        childrenByLocal(seg, 'trkpt').forEach(pt => {
          pts.push([parseFloat(pt.getAttribute('lat')), parseFloat(pt.getAttribute('lon'))]);
        });
        if (pts.length) rawRings.push(pts);
      });
      const { cleanRings, invalidPoints } = cleanAndAnalyzeRings(rawRings, false);
      skippedInvalidPts += invalidPoints;
      if (cleanRings.length) {
        const metrics = computeFeatureMetricsAndOutliers(cleanRings, 'LineString');
        if (metrics) {
          features.push({
            id: `vo_${Date.now()}_${features.length}`,
            name,
            description: childByLocal(trk, 'desc')?.textContent?.trim() || '',
            folder: '',
            geomType: 'LineString',
            rings: cleanRings,
            style: { strokeColor: '#0284c7', strokeWidth: 2.5, strokeOpacity: 0.9, fillColor: '#0284c7', fillOpacity: 0.15, dashArray: '' },
            visible: true,
            ...metrics
          });
        }
      }
    });

    findByLocal(doc.documentElement, 'rte').forEach((rte, idx) => {
      const name = childByLocal(rte, 'name')?.textContent?.trim() || `Маршрут #${idx + 1}`;
      const pts = childrenByLocal(rte, 'rtept').map(pt => [parseFloat(pt.getAttribute('lat')), parseFloat(pt.getAttribute('lon'))]);
      const { cleanRings, invalidPoints } = cleanAndAnalyzeRings([pts], false);
      skippedInvalidPts += invalidPoints;
      if (cleanRings.length) {
        const metrics = computeFeatureMetricsAndOutliers(cleanRings, 'LineString');
        if (metrics) {
          features.push({
            id: `vo_${Date.now()}_${features.length}`,
            name,
            description: '',
            folder: '',
            geomType: 'LineString',
            rings: cleanRings,
            style: { strokeColor: '#f59e0b', strokeWidth: 2.5, strokeOpacity: 0.9, fillColor: '#f59e0b', fillOpacity: 0.15, dashArray: '6, 5' },
            visible: true,
            ...metrics
          });
        }
      }
    });

    findByLocal(doc.documentElement, 'wpt').forEach((wpt, idx) => {
      const lat = parseFloat(wpt.getAttribute('lat'));
      const lng = parseFloat(wpt.getAttribute('lon'));
      if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        skippedInvalidPts++;
        return;
      }
      const name = childByLocal(wpt, 'name')?.textContent?.trim() || `Точка #${idx + 1}`;
      const metrics = computeFeatureMetricsAndOutliers([[[+clampLat(lat).toFixed(6), +lng.toFixed(6)]]], 'Point');
      if (metrics) {
        features.push({
          id: `vo_${Date.now()}_${features.length}`,
          name,
          description: childByLocal(wpt, 'desc')?.textContent?.trim() || '',
          folder: '',
          geomType: 'Point',
          rings: [[[+clampLat(lat).toFixed(6), +lng.toFixed(6)]]],
          style: { strokeColor: '#ef4444', strokeWidth: 2, strokeOpacity: 1, fillColor: '#ef4444', fillOpacity: 0.85, dashArray: '', iconColor: '#ef4444' },
          visible: true,
          ...metrics
        });
      }
    });

    if (!features.length) throw new Error('В GPX не найдено объектов');
    return { title: fileName.replace(/\.gpx$/i, ''), features, skippedInvalidPts };
  }

  function parseGeoJson(text, fileName = 'data.geojson') {
    const json = JSON.parse(text);
    const list = json.type === 'FeatureCollection' ? (json.features || []) : (json.type === 'Feature' ? [json] : [{ type: 'Feature', properties: {}, geometry: json }]);
    const features = [];
    let skippedInvalidPts = 0;

    const pushGeom = (geom, props, idx) => {
      if (!geom) return;
      const name = String(props?.name || props?.title || `Объект #${features.length + 1}`);
      const st = {
        strokeColor: props?.stroke || props?.strokeColor || props?.color || '#10b981',
        strokeWidth: clamp(parseFloat(props?.weight ?? props?.['stroke-width']) || 2.5, 0.5, 10),
        strokeOpacity: clamp(parseFloat(props?.strokeOpacity ?? props?.['stroke-opacity']) || 0.9, 0.05, 1),
        fillColor: props?.fill || props?.color || '#10b981',
        fillOpacity: clamp(parseFloat(props?.fillOpacity ?? props?.['fill-opacity']) || 0.22, 0, 0.9),
        dashArray: typeof props?.dashArray === 'string' ? props.dashArray : ''
      };
      const meta = {
        id: `vo_${Date.now()}_${features.length}_${idx}`,
        name,
        description: sanitizeDescription(props?.description || props?.notes || ''),
        folder: props?.folder || '',
        style: st,
        visible: true
      };

      if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
        const lat = Number(geom.coordinates[1]), lng = Number(geom.coordinates[0]);
        if (isFinite(lat) && isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
          const m = computeFeatureMetricsAndOutliers([[[+clampLat(lat).toFixed(6), +lng.toFixed(6)]]], 'Point');
          if (m) features.push({ ...meta, geomType: 'Point', rings: [[[+clampLat(lat).toFixed(6), +lng.toFixed(6)]]], ...m });
        } else skippedInvalidPts++;
      } else if (geom.type === 'LineString' || geom.type === 'MultiLineString') {
        const rawR = geom.type === 'LineString' ? [geom.coordinates] : geom.coordinates;
        const swapped = (rawR || []).map(r => (r || []).map(c => [c[1], c[0]]));
        const { cleanRings, invalidPoints } = cleanAndAnalyzeRings(swapped, false);
        skippedInvalidPts += invalidPoints;
        if (cleanRings.length) {
          const m = computeFeatureMetricsAndOutliers(cleanRings, 'LineString');
          if (m) features.push({ ...meta, geomType: 'LineString', rings: cleanRings, ...m });
        }
      } else if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
        const polyList = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
        (polyList || []).forEach(rings => {
          const swapped = (rings || []).map(r => (r || []).map(c => [c[1], c[0]]));
          const { cleanRings, invalidPoints } = cleanAndAnalyzeRings(swapped, true);
          skippedInvalidPts += invalidPoints;
          if (cleanRings.length) {
            const m = computeFeatureMetricsAndOutliers(cleanRings, 'Polygon');
            if (m) features.push({ ...meta, id: `vo_${Date.now()}_${features.length}`, geomType: 'Polygon', rings: cleanRings, ...m });
          }
        });
      }
    };

    list.forEach((f, i) => pushGeom(f.geometry, f.properties || {}, i));
    if (!features.length) throw new Error('В GeoJSON не найдено объектов');
    return { title: fileName.replace(/\.(geo)?json$/i, ''), features, skippedInvalidPts };
  }

  // =========================================================================
  // ХРАНИЛИЩЕ INDEXEDDB + НАСТРОЙКИ LOCALSTORAGE
  // =========================================================================
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('IndexedDB не поддерживается'));
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
    return dbPromise;
  }

  async function dbLoadAllFiles() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readonly');
        const req = tx.objectStore(STORE_FILES).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      return [];
    }
  }

  async function dbSaveFile(fileObj) {
    try {
      const db = await openDb();
      const copy = { ...fileObj };
      // Убираем временные вычисляемые кеши перед записью
      delete copy._lodCache;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readwrite');
        tx.objectStore(STORE_FILES).put(copy);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      toast('⚠️ Не удалось сохранить файл в память устройства');
    }
  }

  async function dbDeleteFile(id) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readwrite');
        tx.objectStore(STORE_FILES).delete(id);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {}
  }

  async function dbClearAll() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readwrite');
        tx.objectStore(STORE_FILES).clear();
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {}
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch (e) {}
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  // =========================================================================
  // КАСТОМНЫЙ CANVAS-РЕНДЕРЕР С КЛИППИНГОМ, LOD И ПИКЕТАЖЕМ
  // =========================================================================
  function getEffectiveFeatureStyle(fileObj, feat) {
    const fSt = feat.style || {};
    const ov = fileObj.styleOverride || {};
    return {
      strokeColor: ov.strokeColor || fSt.strokeColor || '#3b82f6',
      strokeWidth: ov.strokeWidth != null ? ov.strokeWidth : (fSt.strokeWidth ?? 2.5),
      strokeOpacity: ov.strokeOpacity != null ? ov.strokeOpacity : (fSt.strokeOpacity ?? 0.9),
      fillColor: ov.fillColor || ov.strokeColor || fSt.fillColor || fSt.strokeColor || '#3b82f6',
      fillOpacity: ov.fillOpacity != null ? ov.fillOpacity : (fSt.fillOpacity ?? 0.2),
      dashArray: ov.dashArray !== undefined ? ov.dashArray : (fSt.dashArray || ''),
      casing: fileObj.casing !== false
    };
  }

  function parseDashArray(dashStr) {
    if (!dashStr) return [];
    return String(dashStr).split(/[,\s]+/).map(Number).filter(n => isFinite(n) && n > 0);
  }

  function isBBoxInBounds(b, bounds) {
    if (!b || !bounds) return true;
    return !(b.n < bounds.getSouth() || b.s > bounds.getNorth() || b.e < bounds.getWest() || b.w > bounds.getEast());
  }



  // Вычисление ближайшей точки на объекте (для расстояния от прицела / GPS)
  const ringBlockCache = new WeakMap();
  const BLOCK_SEGS = 64;

  function getRingBlockBBoxes(ring, isPolygon) {
    let blocks = ringBlockCache.get(ring);
    if (blocks) return blocks;
    const segCount = isPolygon ? ring.length : ring.length - 1;
    const numBlocks = Math.ceil(segCount / BLOCK_SEGS);
    blocks = new Float64Array(numBlocks * 4);
    for (let b = 0; b < numBlocks; b++) {
      const start = b * BLOCK_SEGS;
      const end = Math.min(segCount, start + BLOCK_SEGS);
      let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
      for (let i = start; i <= end; i++) {
        const pt = ring[i % ring.length];
        if (pt[0] < s) s = pt[0];
        if (pt[0] > n) n = pt[0];
        if (pt[1] < w) w = pt[1];
        if (pt[1] > e) e = pt[1];
      }
      const off = b * 4;
      blocks[off] = s;
      blocks[off + 1] = n;
      blocks[off + 2] = w;
      blocks[off + 3] = e;
    }
    ringBlockCache.set(ring, blocks);
    return blocks;
  }

  // Вычисление ближайшей точки на объекте (для расстояния от прицела / GPS)
  function nearestPointOnFeature(latlng, feat) {
    if (!feat || !feat.rings || !feat.rings.length) return null;
    const lat0 = latlng.lat;
    const lng0 = latlng.lng;
    const cosLat = Math.max(0.05, Math.cos(lat0 * DEG_TO_RAD));
    const mLat = 111132.0;
    const mLng = 111320.0 * cosLat;

    let bestDistSq = Infinity;
    let bestLat = lat0;
    let bestLng = lng0;

    for (let r = 0; r < feat.rings.length; r++) {
      const ring = feat.rings[r];
      if (!ring.length) continue;

      if (feat.geomType === 'Point' || ring.length === 1) {
        const dy = (ring[0][0] - lat0) * mLat;
        const dx = (ring[0][1] - lng0) * mLng;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestLat = ring[0][0];
          bestLng = ring[0][1];
        }
        continue;
      }

      const isPoly = feat.geomType === 'Polygon';
      const segCount = isPoly ? ring.length : ring.length - 1;

      if (ring.length > 256) {
        const blocks = getRingBlockBBoxes(ring, isPoly);
        const numBlocks = blocks.length >>> 2;
        for (let bl = 0; bl < numBlocks; bl++) {
          const off = bl * 4;
          const bs = blocks[off], bn = blocks[off + 1], bw = blocks[off + 2], be = blocks[off + 3];
          const dLat = lat0 < bs ? (bs - lat0) : (lat0 > bn ? (lat0 - bn) : 0);
          const dLng = lng0 < bw ? (bw - lng0) : (lng0 > be ? (lng0 - be) : 0);
          const minDx = dLng * mLng;
          const minDy = dLat * mLat;
          if (minDx * minDx + minDy * minDy >= bestDistSq) continue;

          const start = bl * BLOCK_SEGS;
          const end = Math.min(segCount, start + BLOCK_SEGS);
          for (let i = start; i < end; i++) {
            const a = ring[i];
            const b = ring[(i + 1) === ring.length ? 0 : (i + 1)];
            const ax = (a[1] - lng0) * mLng;
            const ay = (a[0] - lat0) * mLat;
            const bx = (b[1] - lng0) * mLng;
            const by = (b[0] - lat0) * mLat;
            const vx = bx - ax, vy = by - ay;
            const len2 = vx * vx + vy * vy;
            let t = 0;
            if (len2 > 1e-9) {
              t = -(ax * vx + ay * vy) / len2;
              if (t < 0) t = 0; else if (t > 1) t = 1;
            }
            const px = ax + t * vx;
            const py = ay + t * vy;
            const d2 = px * px + py * py;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestLat = a[0] + t * (b[0] - a[0]);
              bestLng = a[1] + t * (b[1] - a[1]);
            }
          }
        }
      } else {
        for (let i = 0; i < segCount; i++) {
          const a = ring[i];
          const b = ring[(i + 1) === ring.length ? 0 : (i + 1)];
          const ax = (a[1] - lng0) * mLng;
          const ay = (a[0] - lat0) * mLat;
          const bx = (b[1] - lng0) * mLng;
          const by = (b[0] - lat0) * mLat;
          const vx = bx - ax, vy = by - ay;
          const len2 = vx * vx + vy * vy;
          let t = 0;
          if (len2 > 1e-9) {
            t = -(ax * vx + ay * vy) / len2;
            if (t < 0) t = 0; else if (t > 1) t = 1;
          }
          const px = ax + t * vx;
          const py = ay + t * vy;
          const d2 = px * px + py * py;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestLat = a[0] + t * (b[0] - a[0]);
            bestLng = a[1] + t * (b[1] - a[1]);
          }
        }
      }
    }

    const edgeDistM = Math.sqrt(bestDistSq);
    let insidePolygon = false;
    if (feat.geomType === 'Polygon' && feat.rings[0] && feat.rings[0].length >= 3) {
      const pointInRing = (pts) => {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const yi = pts[i][0], xi = pts[i][1];
          const yj = pts[j][0], xj = pts[j][1];
          if (((yi > lat0) !== (yj > lat0)) && (lng0 < (xj - xi) * (lat0 - yi) / ((yj - yi) || 1e-18) + xi)) {
            inside = !inside;
          }
        }
        return inside;
      };
      if (pointInRing(feat.rings[0])) {
        insidePolygon = true;
        for (let h = 1; h < feat.rings.length; h++) {
          if (pointInRing(feat.rings[h])) { insidePolygon = false; break; }
        }
      }
    }

    return {
      lat: bestLat,
      lng: bestLng,
      distM: insidePolygon ? 0 : edgeDistM,
      edgeDistM,
      insidePolygon
    };
  }

  function hitTest(latlng) {
    if (!map || !settings.globalVisible || !settings.clickable) return [];
    const zoom = map.getZoom();
    const tolPx = 15;
    const tolDeg = tolPx * 360 / (256 * Math.pow(2, zoom));
    const pScr = map.latLngToContainerPoint(latlng);

    const hits = [];

    for (let fIdx = files.length - 1; fIdx >= 0; fIdx--) {
      const fileObj = files[fIdx];
      if (!fileObj.visible) continue;
      const minZ = fileObj.minZoom != null ? fileObj.minZoom : settings.defaultMinZoom;
      if (zoom < minZ) continue;

      for (let i = fileObj.features.length - 1; i >= 0; i--) {
        const feat = fileObj.features[i];
        if (feat.visible === false || !feat.bbox) continue;
        const b = feat.bbox;
        if (latlng.lat < b.s - tolDeg || latlng.lat > b.n + tolDeg ||
            latlng.lng < b.w - tolDeg || latlng.lng > b.e + tolDeg) continue;

        let matched = false;
        let score = Infinity;

        if (feat.geomType === 'Point') {
          const pt = feat.rings[0]?.[0];
          if (pt) {
            const pF = map.latLngToContainerPoint(pt);
            const d = Math.hypot(pScr.x - pF.x, pScr.y - pF.y);
            if (d <= tolPx + 4) { matched = true; score = d; }
          }
        } else {
          const nearest = nearestPointOnFeature(latlng, feat);
          if (nearest) {
            if (nearest.insidePolygon) {
              matched = true;
              score = 20 + Math.min(1000, Math.sqrt(feat.areaM2 || 0) * 0.01);
            } else {
              const pN = map.latLngToContainerPoint([nearest.lat, nearest.lng]);
              const dPx = Math.hypot(pScr.x - pN.x, pScr.y - pN.y);
              const effTol = tolPx + ((getEffectiveFeatureStyle(fileObj, feat).strokeWidth || 2) * 0.5);
              if (dPx <= effTol) { matched = true; score = dPx; }
            }
          }
        }

        if (matched) {
          hits.push({ fileObj, feat, score });
        }
      }
    }

    hits.sort((a, b) => a.score - b.score);
    return hits;
  }

  const labelWidthCache = new Map();
  const FONT_LABEL = '700 11px system-ui, -apple-system, sans-serif';
  const FONT_TICK = '700 10px ui-monospace, SFMono-Regular, monospace';

  const VectorOverlayCanvasLayer = L.Layer.extend({
    onAdd(mapInst) {
      this._map = mapInst;
      const pane = mapInst.getPane('wm-vector-overlays-pane');
      const cv = document.createElement('canvas');
      cv.className = 'wm-vo-canvas';
      cv.style.position = 'absolute';
      cv.style.pointerEvents = 'none';
      this._canvas = cv;
      this._ctx = cv.getContext('2d');
      pane.appendChild(cv);

      this._padRatio = 0.25;
      this._lastOriginPt = null;
      this._rafId = 0;

      this._onZoomStart = () => { if (this._canvas) this._canvas.style.opacity = '0.35'; };
      this._onSettled = () => {
        if (this._canvas) this._canvas.style.opacity = '';
        this._redraw();
      };
      this._onMove = () => {
        if (!this._lastOriginPt || !this._map) return;
        const curTopLeft = this._map.containerPointToLayerPoint([0, 0]);
        const size = this._map.getSize();
        const dx = Math.abs(curTopLeft.x - this._lastOriginPt.x);
        const dy = Math.abs(curTopLeft.y - this._lastOriginPt.y);
        if (dx > size.x * this._padRatio * 0.8 || dy > size.y * this._padRatio * 0.8) {
          this._scheduleRedraw();
        }
      };

      mapInst.on('zoomstart', this._onZoomStart);
      mapInst.on('move', this._onMove);
      mapInst.on('moveend zoomend viewreset resize', this._onSettled);
      this._redraw();
    },

    onRemove(mapInst) {
      if (this._rafId) cancelAnimationFrame(this._rafId);
      mapInst.off('zoomstart', this._onZoomStart);
      mapInst.off('move', this._onMove);
      mapInst.off('moveend zoomend viewreset resize', this._onSettled);
      if (this._canvas && this._canvas.parentNode) {
        this._canvas.parentNode.removeChild(this._canvas);
      }
      this._ctx = null;
      this._canvas = null;
      this._map = null;
    },

    _scheduleRedraw() {
      if (this._rafId) return;
      this._rafId = requestAnimationFrame(() => {
        this._rafId = 0;
        this._redraw();
      });
    },

    _redraw() {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = 0;
      }
      const m = this._map;
      const cv = this._canvas;
      const ctx = this._ctx;
      if (!m || !cv || !ctx) return;

      const size = m.getSize();
      const padX = Math.round(size.x * this._padRatio);
      const padY = Math.round(size.y * this._padRatio);
      const fullW = size.x + padX * 2;
      const fullH = size.y + padY * 2;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const topLeftLayer = m.containerPointToLayerPoint([-padX, -padY]);
      this._lastOriginPt = m.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(cv, topLeftLayer);

      const targetW = Math.max(1, Math.round(fullW * dpr));
      const targetH = Math.max(1, Math.round(fullH * dpr));
      if (cv.width !== targetW || cv.height !== targetH) {
        cv.width = targetW;
        cv.height = targetH;
      }
      cv.style.width = fullW + 'px';
      cv.style.height = fullH + 'px';

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, fullW, fullH);

      if (!settings.globalVisible || !files.length) return;

      const zoom = m.getZoom();
      const crs = m.options && m.options.crs;
      const useFastMerc = !!(crs && (crs === L.CRS.EPSG3857 || crs.code === 'EPSG:3857'));
      const inv4Pi = 1 / (4 * Math.PI);
      const inv360 = 1 / 360;

      let sxScale = 1, sOffX = padX, sOffY = padY;
      if (useFastMerc) {
        sxScale = crs.scale(zoom);
        const pxOrigin = m.getPixelOrigin();
        sOffX = padX - pxOrigin.x - this._lastOriginPt.x;
        sOffY = padY - pxOrigin.y - this._lastOriginPt.y;
      }

      const paddedBounds = m.getBounds().pad(0.35);
      const clipMinX = -16, clipMinY = -16, clipMaxX = fullW + 16, clipMaxY = fullH + 16;

      const labelBoxes = [];
      const labelsToDraw = [];
      let curFont = '';

      const tryAddLabelBox = (x, y, text, color, isTick = false) => {
        if (x < 8 || x > fullW - 8 || y < 8 || y > fullH - 8) return false;
        const cacheKey = (isTick ? '1:' : '0:') + text;
        let tw = labelWidthCache.get(cacheKey);
        if (tw === undefined) {
          const targetFont = isTick ? FONT_TICK : FONT_LABEL;
          if (curFont !== targetFont) {
            ctx.font = targetFont;
            curFont = targetFont;
          }
          tw = ctx.measureText(text).width;
          if (labelWidthCache.size > 3000) labelWidthCache.clear();
          labelWidthCache.set(cacheKey, tw);
        }
        const bw = tw + 10;
        const bh = isTick ? 16 : 18;
        const x1 = x - bw * 0.5, y1 = y - bh * 0.5, x2 = x + bw * 0.5, y2 = y + bh * 0.5;
        if (x1 < 8 || x2 > fullW - 8 || y1 < 8 || y2 > fullH - 8) return false;
        for (let i = 0; i < labelBoxes.length; i++) {
          const b = labelBoxes[i];
          if (x1 < b[2] + 4 && x2 > b[0] - 4 && y1 < b[3] + 4 && y2 > b[1] - 4) return false;
        }
        labelBoxes.push([x1, y1, x2, y2]);
        labelsToDraw.push({ x, y, text, bw, bh, color, isTick });
        return true;
      };

      // Управление состоянием контекста без save/restore на каждом объекте
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      let curDashKey = '';
      ctx.setLineDash([]);

      const applyDash = (dashStr, dashArr) => {
        const key = dashStr || '';
        if (key !== curDashKey) {
          ctx.setLineDash(dashArr);
          curDashKey = key;
        }
      };

      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const fileObj = files[fIdx];
        if (!fileObj.visible) continue;
        const minZ = fileObj.minZoom != null ? fileObj.minZoom : settings.defaultMinZoom;
        if (zoom < minZ) continue;

        const fileShowLabels = (fileObj.showLabels !== false) && settings.showLabels;
        const fileShowTicks = !!fileObj.showKmTicks && zoom >= 11;
        const fileOp = fileObj.opacity != null ? fileObj.opacity : 1.0;

        for (let i = 0; i < fileObj.features.length; i++) {
          const feat = fileObj.features[i];
          if (feat.visible === false) continue;
          if (!isBBoxInBounds(feat.bbox, paddedBounds)) continue;

          const st = getEffectiveFeatureStyle(fileObj, feat);
          const isSelected = selectedHit && selectedHit.fileId === fileObj.id && selectedHit.featureId === feat.id;
          const dash = parseDashArray(st.dashArray);

          // Проверка попадания bbox объекта целиком в клип-прямоугольник
          let fullyInsideClip = false;
          if (useFastMerc && feat.bbox) {
            const b = feat.bbox;
            const bMinX = (b.w * inv360 + 0.5) * sxScale + sOffX;
            const bMaxX = (b.e * inv360 + 0.5) * sxScale + sOffX;
            const sinN = Math.sin(clampLat(b.n) * DEG_TO_RAD);
            const sinS = Math.sin(clampLat(b.s) * DEG_TO_RAD);
            const bMinY = (0.5 - Math.log((1 + sinN) / (1 - sinN)) * inv4Pi) * sxScale + sOffY;
            const bMaxY = (0.5 - Math.log((1 + sinS) / (1 - sinS)) * inv4Pi) * sxScale + sOffY;
            if (bMaxX < clipMinX || bMinX > clipMaxX || bMaxY < clipMinY || bMinY > clipMaxY) continue;
            fullyInsideClip = bMinX >= clipMinX && bMaxX <= clipMaxX && bMinY >= clipMinY && bMaxY <= clipMaxY;
          }

          // 1. Точка
          if (feat.geomType === 'Point') {
            const pt = feat.rings[0]?.[0];
            if (!pt) continue;
            let px, py;
            if (useFastMerc) {
              const sin = Math.sin(clampLat(pt[0]) * DEG_TO_RAD);
              px = (pt[1] * inv360 + 0.5) * sxScale + sOffX;
              py = (0.5 - Math.log((1 + sin) / (1 - sin)) * inv4Pi) * sxScale + sOffY;
            } else {
              const p = m.latLngToContainerPoint(pt);
              px = p.x + padX; py = p.y + padY;
            }
            if (px < clipMinX || px > clipMaxX || py < clipMinY || py > clipMaxY) continue;

            applyDash('', []);
            ctx.globalAlpha = clamp(st.strokeOpacity * fileOp, 0.05, 1);
            const r = isSelected ? 7.5 : 5.5;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fillStyle = st.fillColor;
            ctx.fill();
            ctx.lineWidth = isSelected ? 3 : 2;
            ctx.strokeStyle = isSelected ? '#facc15' : '#ffffff';
            ctx.stroke();

            if (fileShowLabels && feat.name && zoom >= 10) {
              tryAddLabelBox(px, py - r - 12, feat.name, st.strokeColor, false);
            }
            continue;
          }

          // 2. Линия
          if (feat.geomType === 'LineString') {
            const path = new Path2D();
            let hasVisibleSeg = false;
            let anchorPt = null;

            for (let r = 0; r < feat.rings.length; r++) {
              const ring = feat.rings[r];
              const rLen = ring.length;
              if (rLen < 2) continue;

              const coords = useFastMerc ? getRingMercator(ring) : getRingFallbackScreen(m, ring);
              let prevX = coords[0] * sxScale + sOffX;
              let prevY = coords[1] * sxScale + sOffY;
              let inPath = false;
              let lastDrawnX = NaN, lastDrawnY = NaN;

              if (fullyInsideClip) {
                path.moveTo(prevX, prevY);
                hasVisibleSeg = true;
                for (let k = 1, j = 2; k < rLen; k++, j += 2) {
                  const isLast = (k === rLen - 1);
                  const cx = coords[j] * sxScale + sOffX;
                  const cy = coords[j + 1] * sxScale + sOffY;
                  if (!isLast && settings.lodEnabled) {
                    const dx = cx - prevX, dy = cy - prevY;
                    if (dx * dx + dy * dy < 1.5) continue;
                  }
                  path.lineTo(cx, cy);
                  if (!anchorPt && prevX >= padX && prevX <= padX + size.x && prevY >= padY && prevY <= padY + size.y) {
                    anchorPt = [(prevX + cx) * 0.5, (prevY + cy) * 0.5];
                  }
                  prevX = cx;
                  prevY = cy;
                }
              } else {
                for (let k = 1, j = 2; k < rLen; k++, j += 2) {
                  const isLast = (k === rLen - 1);
                  const cx = coords[j] * sxScale + sOffX;
                  const cy = coords[j + 1] * sxScale + sOffY;
                  if (!isLast && settings.lodEnabled) {
                    const dx = cx - prevX, dy = cy - prevY;
                    if (dx * dx + dy * dy < 1.5) continue;
                  }

                  if (prevX >= clipMinX && prevX <= clipMaxX && prevY >= clipMinY && prevY <= clipMaxY &&
                      cx >= clipMinX && cx <= clipMaxX && cy >= clipMinY && cy <= clipMaxY) {
                    if (!inPath || Math.abs(lastDrawnX - prevX) > 1e-4 || Math.abs(lastDrawnY - prevY) > 1e-4) {
                      path.moveTo(prevX, prevY);
                    }
                    path.lineTo(cx, cy);
                    inPath = true;
                    lastDrawnX = cx;
                    lastDrawnY = cy;
                    hasVisibleSeg = true;
                    if (!anchorPt && prevX >= padX && prevX <= padX + size.x && prevY >= padY && prevY <= padY + size.y) {
                      anchorPt = [(prevX + cx) * 0.5, (prevY + cy) * 0.5];
                    }
                  } else if (clipSegmentFast(prevX, prevY, cx, cy, clipMinX, clipMinY, clipMaxX, clipMaxY)) {
                    if (!inPath || Math.abs(lastDrawnX - _clipX0) > 1e-4 || Math.abs(lastDrawnY - _clipY0) > 1e-4) {
                      path.moveTo(_clipX0, _clipY0);
                    }
                    path.lineTo(_clipX1, _clipY1);
                    inPath = true;
                    lastDrawnX = _clipX1;
                    lastDrawnY = _clipY1;
                    hasVisibleSeg = true;
                    if (!anchorPt && _clipX0 >= padX && _clipX0 <= padX + size.x && _clipY0 >= padY && _clipY0 <= padY + size.y) {
                      anchorPt = [(_clipX0 + _clipX1) * 0.5, (_clipY0 + _clipY1) * 0.5];
                    }
                  } else {
                    inPath = false;
                  }
                  prevX = cx;
                  prevY = cy;
                }
              }
            }

            if (hasVisibleSeg) {
              if (isSelected) {
                ctx.globalAlpha = 0.85;
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = st.strokeWidth + 5;
                applyDash('', []);
                ctx.stroke(path);
              } else if (st.casing && st.strokeWidth >= 1.2) {
                ctx.globalAlpha = clamp(st.strokeOpacity * fileOp * 0.65, 0.05, 0.85);
                ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
                ctx.lineWidth = st.strokeWidth + 2.2;
                applyDash('', []);
                ctx.stroke(path);
              }

              ctx.globalAlpha = clamp(st.strokeOpacity * fileOp, 0.05, 1);
              ctx.strokeStyle = st.strokeColor;
              ctx.lineWidth = st.strokeWidth;
              applyDash(st.dashArray, dash);
              ctx.stroke(path);

              // Предрасчитанный пикетаж (без haversineM на каждом кадре)
              if (fileShowTicks && feat.lengthM >= 400) {
                const tickStepM = zoom >= 14 ? 500 : (zoom >= 12 ? 1000 : 5000);
                const ticks = getFeatureTicks(feat, tickStepM);
                applyDash('', []);
                ctx.globalAlpha = 1;
                ctx.fillStyle = '#ffffff';
                ctx.lineWidth = 1.8;
                ctx.strokeStyle = st.strokeColor;

                const tickPath = new Path2D();
                let hasTicks = false;
                for (let t = 0; t < ticks.length; t++) {
                  const tk = ticks[t];
                  let tx, ty;
                  if (useFastMerc) {
                    const sin = Math.sin(clampLat(tk.lat) * DEG_TO_RAD);
                    tx = (tk.lng * inv360 + 0.5) * sxScale + sOffX;
                    ty = (0.5 - Math.log((1 + sin) / (1 - sin)) * inv4Pi) * sxScale + sOffY;
                  } else {
                    const p = m.latLngToContainerPoint([tk.lat, tk.lng]);
                    tx = p.x + padX; ty = p.y + padY;
                  }
                  if (tx >= 12 && tx <= fullW - 12 && ty >= 12 && ty <= fullH - 12) {
                    tickPath.moveTo(tx + 3.2, ty);
                    tickPath.arc(tx, ty, 3.2, 0, Math.PI * 2);
                    hasTicks = true;
                    tryAddLabelBox(tx, ty - 12, tk.lbl, st.strokeColor, true);
                  }
                }
                if (hasTicks) {
                  ctx.fill(tickPath);
                  ctx.stroke(tickPath);
                }
              }

              if (fileShowLabels && feat.name && anchorPt && zoom >= 11) {
                tryAddLabelBox(anchorPt[0], anchorPt[1] - 12, feat.name, st.strokeColor, false);
              }
            }
            continue;
          }

          // 3. Полигон
          if (feat.geomType === 'Polygon') {
            const polyPath = new Path2D();
            let hasAnyRing = false;
            let cxSum = 0, cySum = 0, cCount = 0;

            for (let r = 0; r < feat.rings.length; r++) {
              const ring = feat.rings[r];
              const rLen = ring.length;
              if (rLen < 3) continue;

              const coords = useFastMerc ? getRingMercator(ring) : getRingFallbackScreen(m, ring);
              const useLod = settings.lodEnabled && rLen > 8;

              if (fullyInsideClip) {
                // Быстрый путь: без массивов scrPts и без Sutherland-Hodgman
                let p0x = 0, p0y = 0, p1x = 0, p1y = 0;
                let prevX = 0, prevY = 0, kept = 0;
                for (let k = 0, j = 0; k < rLen; k++, j += 2) {
                  const px = coords[j] * sxScale + sOffX;
                  const py = coords[j + 1] * sxScale + sOffY;
                  if (kept > 0 && useLod) {
                    const dx = px - prevX, dy = py - prevY;
                    if (dx * dx + dy * dy < 1.5) continue;
                  }
                  if (kept === 0) { p0x = px; p0y = py; }
                  else if (kept === 1) { p1x = px; p1y = py; }
                  else if (kept === 2) {
                    polyPath.moveTo(p0x, p0y);
                    polyPath.lineTo(p1x, p1y);
                    polyPath.lineTo(px, py);
                    hasAnyRing = true;
                  } else {
                    polyPath.lineTo(px, py);
                  }
                  if (r === 0) { cxSum += px; cySum += py; cCount++; }
                  prevX = px; prevY = py;
                  kept++;
                }
                if (kept >= 3) polyPath.closePath();
              } else {
                const scrPts = [];
                let prevX = 0, prevY = 0;
                for (let k = 0, j = 0; k < rLen; k++, j += 2) {
                  const px = coords[j] * sxScale + sOffX;
                  const py = coords[j + 1] * sxScale + sOffY;
                  if (scrPts.length > 0 && useLod) {
                    const dx = px - prevX, dy = py - prevY;
                    if (dx * dx + dy * dy < 1.5) continue;
                  }
                  scrPts.push([px, py]);
                  prevX = px; prevY = py;
                }
                if (scrPts.length < 3) continue;

                const clipped = clipPolygonScreenRect(scrPts, clipMinX, clipMinY, clipMaxX, clipMaxY);
                if (clipped.length < 3) continue;

                hasAnyRing = true;
                polyPath.moveTo(clipped[0][0], clipped[0][1]);
                if (r === 0) { cxSum += clipped[0][0]; cySum += clipped[0][1]; cCount++; }
                for (let k = 1; k < clipped.length; k++) {
                  polyPath.lineTo(clipped[k][0], clipped[k][1]);
                  if (r === 0) { cxSum += clipped[k][0]; cySum += clipped[k][1]; cCount++; }
                }
                polyPath.closePath();
              }
            }

            if (hasAnyRing) {
              const fillOp = clamp((isSelected ? Math.max(st.fillOpacity, 0.25) : st.fillOpacity) * fileOp, 0, 0.9);
              if (fillOp > 0.005) {
                ctx.globalAlpha = fillOp;
                ctx.fillStyle = st.fillColor;
                ctx.fill(polyPath, 'evenodd');
              }

              if (isSelected) {
                ctx.globalAlpha = 0.95;
                ctx.strokeStyle = '#facc15';
                ctx.lineWidth = st.strokeWidth + 3.5;
                applyDash('', []);
                ctx.stroke(polyPath);
              }

              const sOp = clamp(st.strokeOpacity * fileOp, 0, 1);
              if (sOp > 0.01 && st.strokeWidth > 0.1) {
                ctx.globalAlpha = sOp;
                ctx.strokeStyle = st.strokeColor;
                ctx.lineWidth = st.strokeWidth;
                applyDash(st.dashArray, dash);
                ctx.stroke(polyPath);
              }

              if (fileShowLabels && feat.name && cCount > 0 && zoom >= 11) {
                tryAddLabelBox(cxSum / cCount, cySum / cCount, feat.name, st.strokeColor, false);
              }
            }
          }
        }
      }

      // Линия расстояния от центра экрана
      if (selectedHit && settings.showDistanceLine) {
        const hitFile = files.find(f => f.id === selectedHit.fileId);
        const hitFeat = hitFile?.features.find(ft => ft.id === selectedHit.featureId);
        if (hitFile?.visible && hitFeat && hitFeat.visible !== false) {
          const centerLL = m.getCenter();
          const nearC = nearestPointOnFeature(centerLL, hitFeat);
          if (nearC && !nearC.insidePolygon && nearC.distM > 2) {
            let ax, ay, bx, by;
            if (useFastMerc) {
              const sinA = Math.sin(clampLat(centerLL.lat) * DEG_TO_RAD);
              ax = (centerLL.lng * inv360 + 0.5) * sxScale + sOffX;
              ay = (0.5 - Math.log((1 + sinA) / (1 - sinA)) * inv4Pi) * sxScale + sOffY;
              const sinB = Math.sin(clampLat(nearC.lat) * DEG_TO_RAD);
              bx = (nearC.lng * inv360 + 0.5) * sxScale + sOffX;
              by = (0.5 - Math.log((1 + sinB) / (1 - sinB)) * inv4Pi) * sxScale + sOffY;
            } else {
              const pa = m.latLngToContainerPoint(centerLL);
              const pb = m.latLngToContainerPoint([nearC.lat, nearC.lng]);
              ax = pa.x + padX; ay = pa.y + padY;
              bx = pb.x + padX; by = pb.y + padY;
            }
            if (clipSegmentFast(ax, ay, bx, by, clipMinX, clipMinY, clipMaxX, clipMaxY)) {
              ctx.globalAlpha = 1;
              ctx.strokeStyle = '#ef4444';
              ctx.lineWidth = 2.2;
              applyDash('6, 5', [6, 5]);
              ctx.beginPath();
              ctx.moveTo(_clipX0, _clipY0);
              ctx.lineTo(_clipX1, _clipY1);
              ctx.stroke();

              applyDash('', []);
              ctx.beginPath();
              ctx.arc(bx, by, 5, 0, Math.PI * 2);
              ctx.fillStyle = '#ef4444';
              ctx.fill();
              ctx.lineWidth = 2;
              ctx.strokeStyle = '#ffffff';
              ctx.stroke();

              const mx = (_clipX0 + _clipX1) * 0.5;
              const my = (_clipY0 + _clipY1) * 0.5;
              labelsToDraw.push({ x: mx, y: my, text: `↔ ${fmtDistance(nearC.distM)}`, bw: 0, bh: 16, color: '#ef4444', isTick: true });
            }
          }
        }
      }

      // Отрисовка накопленных подписей поверх линий
      if (labelsToDraw.length) {
        ctx.globalAlpha = 1;
        applyDash('', []);
        ctx.lineWidth = 1.2;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < labelsToDraw.length; i++) {
          const l = labelsToDraw[i];
          const targetFont = l.isTick ? FONT_TICK : FONT_LABEL;
          if (curFont !== targetFont) {
            ctx.font = targetFont;
            curFont = targetFont;
          }
          const bw = l.bw || (ctx.measureText(l.text).width + 10);
          const bh = l.bh;
          const rx = l.x - bw * 0.5, ry = l.y - bh * 0.5;

          ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(rx, ry, bw, bh, 5);
          else ctx.rect(rx, ry, bw, bh);
          ctx.fill();

          ctx.strokeStyle = l.color || '#38bdf8';
          ctx.stroke();

          ctx.fillStyle = '#f8fafc';
          ctx.fillText(l.text, l.x, l.y + 0.5);
        }
      }
    }


  });

  function redrawMap() {
    if (canvasLayer && canvasLayer._map) {
      canvasLayer._scheduleRedraw();
    }
  }

  // =========================================================================
  // ОПЕРАЦИИ С ФАЙЛАМИ И ОБЪЕКТАМИ
  // =========================================================================
  async function importFile(file) {
    if (!file) return null;
    const fname = file.name || 'layer';
    const lower = fname.toLowerCase();
    const buf = await file.arrayBuffer();
    if (!buf || buf.byteLength === 0) throw new Error('Файл пустой');

    let parsedSets = [];

    if (lower.endsWith('.kmz')) {
      const kmls = await extractKmlsFromKmz(buf);
      for (const k of kmls) {
        try {
          parsedSets.push(parseKml(k.text, k.fname));
        } catch (err) {
          if (kmls.length === 1) throw err;
        }
      }
    } else {
      const text = decodeBytesSmart(new Uint8Array(buf));
      if (lower.endsWith('.plt') || /^OziExplorer Track/i.test(text.trim())) {
        parsedSets.push(parsePlt(text, fname));
      } else if (lower.endsWith('.gpx') || text.includes('<gpx')) {
        parsedSets.push(parseGpx(text, fname));
      } else if (lower.endsWith('.geojson') || lower.endsWith('.json') || text.trim().startsWith('{')) {
        parsedSets.push(parseGeoJson(text, fname));
      } else {
        parsedSets.push(parseKml(text, fname));
      }
    }

    const allFeatures = [];
    let skippedInvalid = 0;
    let totalPts = 0;
    let totalOutliers = 0;

    for (const s of parsedSets) {
      for (const ft of s.features) {
        allFeatures.push(ft);
        totalPts += ft.pointCount || 0;
        if (ft.hasOutliers) totalOutliers++;
      }
      skippedInvalid += s.skippedInvalidPts || 0;
    }

    if (!allFeatures.length) throw new Error('Не найдено корректной геометрии');

    const format = lower.endsWith('.kmz') ? 'kmz' :
      (lower.endsWith('.plt') ? 'plt' :
      (lower.endsWith('.gpx') ? 'gpx' :
      (lower.endsWith('.geojson') || lower.endsWith('.json') ? 'geojson' : 'kml')));

    const fileObj = {
      id: `vfile_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: parsedSets[0]?.title || fname.replace(/\.[^/.]+$/, ''),
      fileName: fname,
      format,
      sizeBytes: buf.byteLength,
      createdAt: Date.now(),
      visible: true,
      minZoom: null,
      opacity: 1.0,
      showLabels: true,
      showKmTicks: false,
      casing: true,
      styleOverride: null,
      features: allFeatures
    };

    files.unshift(fileObj);
    expandedFileIds.add(fileObj.id);
    await dbSaveFile(fileObj);

    redrawMap();
    renderManager();

    let msg = `✅ Загружено «${fileObj.name}»: ${allFeatures.length} об. (${totalPts} т.)`;
    if (skippedInvalid > 0) msg += ` · отброшено битых т.: ${skippedInvalid}`;
    if (totalOutliers > 0) msg += ` · ⚠️ обнаружены скачки/выбросы (${totalOutliers})`;
    toast(msg, 3600);

    if (totalPts > MAX_RENDER_POINTS_PER_FILE) {
      toast('ℹ️ Большой файл: включено автоматическое упрощение по масштабу (LOD)', 3200);
    }

    return fileObj;
  }

  async function importText(rawText, customName = 'Вставленный слой') {
    const text = (rawText || '').trim();
    if (!text) throw new Error('Пустой текст');

    let res;
    let format = 'kml';
    if (/^OziExplorer Track/i.test(text)) {
      res = parsePlt(text, customName + '.plt');
      format = 'plt';
    } else if (text.startsWith('{') || text.startsWith('[')) {
      res = parseGeoJson(text, customName + '.geojson');
      format = 'geojson';
    } else if (text.includes('<gpx')) {
      res = parseGpx(text, customName + '.gpx');
      format = 'gpx';
    } else {
      res = parseKml(text, customName + '.kml');
      format = 'kml';
    }

    const fileObj = {
      id: `vfile_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: res.title || customName,
      fileName: customName,
      format,
      sizeBytes: text.length,
      createdAt: Date.now(),
      visible: true,
      minZoom: null,
      opacity: 1.0,
      showLabels: true,
      showKmTicks: false,
      casing: true,
      styleOverride: null,
      features: res.features
    };

    files.unshift(fileObj);
    expandedFileIds.add(fileObj.id);
    await dbSaveFile(fileObj);
    redrawMap();
    renderManager();
    toast(`✅ Добавлено объектов: ${res.features.length}`);
    return fileObj;
  }

  function focusBBox(bbox) {
    if (!map || !bbox) return;
    if (Math.abs(bbox.n - bbox.s) < 1e-5 && Math.abs(bbox.e - bbox.w) < 1e-5) {
      map.setView([bbox.s, bbox.w], Math.max(map.getZoom(), 15), { animate: true });
    } else {
      map.fitBounds([[bbox.s, bbox.w], [bbox.n, bbox.e]], {
        padding: [48, 48],
        maxZoom: 17,
        animate: true
      });
    }
  }

  function focusFile(fileId) {
    const f = files.find(x => x.id === fileId);
    if (!f || !f.features.length) return;
    if (!f.visible) {
      f.visible = true;
      dbSaveFile(f);
      redrawMap();
    }
    const visibleFeats = f.features.filter(ft => ft.visible !== false);
    const list = visibleFeats.length ? visibleFeats : f.features;
    const box = mergeBBoxes(list.map(ft => ft.robustBbox || ft.bbox));
    focusBBox(box);
  }

  function focusFeature(fileId, featureId) {
    const f = files.find(x => x.id === fileId);
    const ft = f?.features.find(x => x.id === featureId);
    if (!f || !ft) return;
    if (!f.visible) f.visible = true;
    if (ft.visible === false) ft.visible = true;
    dbSaveFile(f);
    redrawMap();
    focusBBox(ft.robustBbox || ft.bbox);
  }

  async function cleanFileOutliers(fileId) {
    const f = files.find(x => x.id === fileId);
    if (!f) return;

    let removedTotal = 0;
    for (const ft of f.features) {
      if (!ft.hasOutliers || ft.geomType === 'Point') continue;
      const rb = ft.robustBbox;
      if (!rb) continue;

      const latPad = Math.max(0.5, (rb.n - rb.s) * 2);
      const lngPad = Math.max(0.5, (rb.e - rb.w) * 2);
      const newRings = [];

      for (const ring of ft.rings) {
        const filtered = ring.filter(pt =>
          pt[0] >= rb.s - latPad && pt[0] <= rb.n + latPad &&
          pt[1] >= rb.w - lngPad && pt[1] <= rb.e + lngPad
        );
        removedTotal += (ring.length - filtered.length);
        const minPts = ft.geomType === 'Polygon' ? 3 : 2;
        if (filtered.length >= minPts) newRings.push(filtered);
      }

      if (newRings.length) {
        ft.rings = newRings;
        const m = computeFeatureMetricsAndOutliers(newRings, ft.geomType);
        if (m) Object.assign(ft, m);
      }
    }

    await dbSaveFile(f);
    redrawMap();
    renderManager();
    toast(removedTotal > 0 ? `🧹 Удалено точек-выбросов: ${removedTotal}` : 'Выбросов для удаления не найдено');
  }

  async function deleteFile(fileId) {
    files = files.filter(x => x.id !== fileId);
    expandedFileIds.delete(fileId);
    if (stylePanelFileId === fileId) stylePanelFileId = null;
    if (selectedHit && selectedHit.fileId === fileId) closeCard(false);
    await dbDeleteFile(fileId);
    redrawMap();
    renderManager();
    toast('🗑️ Слой удалён');
  }

  async function deleteFeature(fileId, featureId) {
    const f = files.find(x => x.id === fileId);
    if (!f) return;
    f.features = f.features.filter(x => x.id !== featureId);
    if (selectedHit && selectedHit.featureId === featureId) closeCard(false);
    if (!f.features.length) {
      await deleteFile(fileId);
    } else {
      await dbSaveFile(f);
      redrawMap();
      renderManager();
      toast('🗑️ Объект удалён');
    }
  }

  function setGlobalVisible(val) {
    settings.globalVisible = !!val;
    saveSettings();
    const chk = $('vo-chk-global-vis');
    if (chk) chk.checked = settings.globalVisible;
    if (!settings.globalVisible) closeCard(false);
    redrawMap();
    if (typeof window.syncLayersControlExtras === 'function') {
      window.syncLayersControlExtras();
    }
    if (typeof window.updateQuickSwapUI === 'function') {
      window.updateQuickSwapUI();
    }
    return settings.globalVisible;
  }

  // =========================================================================
  // ИНТЕРФЕЙС (МОДАЛЬНОЕ ОКНО УПРАВЛЕНИЯ + КАРТОЧКА ОБЪЕКТА)
  // =========================================================================
  function ensureStyles() {
    if ($('wm-vo-style')) return;
    const st = document.createElement('style');
    st.id = 'wm-vo-style';
    st.textContent = `
      .vo-box{max-width:560px;width:96%;max-height:88vh;display:flex;flex-direction:column}
      .vo-body{padding:10px 14px 14px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:9px}
      .vo-top-actions{display:grid;grid-template-columns:1fr 1fr;gap:7px}
      .vo-global-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between;padding:7px 9px;border:1px solid var(--border);border-radius:10px;background:var(--bg-secondary);font-size:11.5px}
      .vo-chk{display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-weight:600}
      .vo-search-wrap{position:relative;display:flex;align-items:center}
      .vo-search-wrap input{width:100%;padding-right:28px}
      .vo-search-clr{position:absolute;right:6px;border:none;background:transparent;color:var(--text-muted);cursor:pointer;font-size:13px;padding:4px}
      .vo-file-card{border:1px solid var(--border);border-radius:11px;background:var(--bg-primary);overflow:hidden}
      .vo-file-head{display:flex;align-items:center;gap:7px;padding:8px 10px;background:var(--bg-secondary);cursor:pointer}
      .vo-file-badge{font-size:9.5px;font-weight:800;text-transform:uppercase;padding:2px 6px;border-radius:5px;background:var(--accent);color:#fff;flex:0 0 auto}
      .vo-file-meta{flex:1;min-width:0}
      .vo-file-name{font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .vo-file-sub{font-size:11px;color:var(--text-muted);display:flex;gap:6px;flex-wrap:wrap;align-items:center}
      .vo-warn-tag{color:#d97706;font-weight:700}
      .vo-acts{display:flex;gap:4px;flex:0 0 auto}
      .vo-ibtn{width:28px;height:28px;border-radius:7px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-main);font-size:13px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
      .vo-ibtn.active{background:var(--accent);color:#fff;border-color:var(--accent)}
      .vo-ibtn.danger{color:var(--danger,#ef4444)}
      .vo-file-style-panel{padding:9px 10px;border-top:1px dashed var(--border);background:var(--bg-secondary);display:flex;flex-direction:column;gap:7px;font-size:11.5px}
      .vo-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:center}
      .vo-field{display:flex;flex-direction:column;gap:3px;min-width:0}
      .vo-field label{display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);font-weight:600}
      .vo-field b{color:var(--text-main)}
      .vo-swatches{display:flex;gap:5px;flex-wrap:wrap;align-items:center}
      .vo-swatch{width:22px;height:22px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}
      .vo-swatch.active{border-color:var(--text-main);box-shadow:0 0 0 2px var(--bg-primary) inset}
      .vo-obj-list{display:flex;flex-direction:column;border-top:1px solid var(--border);max-height:260px;overflow-y:auto}
      .vo-obj-row{display:flex;align-items:center;gap:7px;padding:6px 10px;border-bottom:1px solid var(--border);font-size:12px}
      .vo-obj-row:last-child{border-bottom:none}
      .vo-obj-dot{width:10px;height:10px;border-radius:50%;flex:0 0 10px}
      .vo-obj-info{flex:1;min-width:0;cursor:pointer}
      .vo-obj-name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .vo-obj-sub{font-size:10.5px;color:var(--text-muted)}
      .vo-paste-box{border:1px solid var(--border);border-radius:10px;padding:8px;background:var(--bg-secondary);display:flex;flex-direction:column;gap:6px}
      /* Карточка выбранного объекта */
      .wm-vo-card{position:fixed;left:50%;bottom:calc(12px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);width:min(450px,calc(100vw - 16px));max-height:48vh;background:var(--bg-primary);color:var(--text-main);border:1px solid var(--border);border-radius:15px;box-shadow:var(--shadow,0 12px 32px rgba(0,0,0,.3));z-index:1560;display:flex;flex-direction:column;overflow:hidden}
      .wm-vo-card[hidden],.wm-vo-card [hidden]{display:none!important}
      .wm-vo-card-head{display:flex;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid var(--border)}
      .wm-vo-card-dot{width:12px;height:12px;border-radius:50%;flex:0 0 12px}
      .wm-vo-card-title{margin:0;font-size:14px;font-weight:800;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .wm-vo-card-alts{display:flex;gap:5px;padding:6px 10px;overflow-x:auto;border-bottom:1px solid var(--border);background:var(--bg-secondary)}
      .wm-vo-alt-chip{flex:0 0 auto;padding:3px 8px;border-radius:999px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-main);font-size:11px;font-weight:600;cursor:pointer}
      .wm-vo-alt-chip.active{background:var(--accent);color:#fff;border-color:var(--accent)}
      .wm-vo-card-body{padding:9px 12px 11px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;font-size:12px}
      .wm-vo-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
      .wm-vo-stat{background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:5px 7px}
      .wm-vo-stat small{display:block;font-size:10px;color:var(--text-muted)}
      .wm-vo-stat b{font-size:12px}
      .wm-vo-dist-box{background:rgba(59,130,246,.08);border:1px solid rgba(59,130,246,.35);border-radius:9px;padding:7px 9px;display:flex;flex-direction:column;gap:3px;font-size:11.5px}
      .wm-vo-desc{background:var(--bg-secondary);border:1px solid var(--border);border-radius:8px;padding:7px 9px;font-size:11.5px;white-space:pre-wrap;word-break:break-word;max-height:90px;overflow-y:auto}
      .wm-vo-card-acts{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    `;
    document.head.appendChild(st);
  }

  function ensureDOM() {
    if (!$('wm-vo-modal')) {
      const m = document.createElement('div');
      m.id = 'wm-vo-modal';
      m.className = 'modal-overlay';
      m.innerHTML = `
        <div class="modal-box vo-box">
          <div class="modal-header">
            <h3 style="margin:0;font-size:15px;">📂 Векторные слои (KML / KMZ / PLT)</h3>
            <button type="button" class="modal-close-x" id="wm-vo-close-x">✕</button>
          </div>
          <div class="vo-body">
            <div class="vo-top-actions">
              <button type="button" class="btn btn-primary" id="vo-btn-pick-file" style="font-size:12px;padding:8px;">📂 Загрузить файл</button>
              <button type="button" class="btn btn-secondary" id="vo-btn-paste" style="font-size:12px;padding:8px;">📝 Вставить текст</button>
              <input type="file" id="vo-file-input" accept=".kml,.kmz,.plt,.gpx,.geojson,.json" multiple style="display:none;">
            </div>

            <div id="vo-paste-box" class="vo-paste-box" hidden>
              <textarea id="vo-paste-text" class="styled-input" rows="4" placeholder="Вставьте содержимое KML, PLT, GPX или GeoJSON…"></textarea>
              <div style="display:flex;gap:6px;justify-content:flex-end;">
                <button type="button" class="btn btn-secondary" id="vo-paste-cancel" style="font-size:11.5px;padding:4px 10px;">Отмена</button>
                <button type="button" class="btn btn-primary" id="vo-paste-apply" style="font-size:11.5px;padding:4px 10px;">Добавить</button>
              </div>
            </div>

            <div class="vo-global-bar">
              <label class="vo-chk"><input type="checkbox" id="vo-chk-global-vis"><span>Показ слоёв</span></label>
              <label class="vo-chk"><input type="checkbox" id="vo-chk-global-labels"><span>Подписи</span></label>
              <label class="vo-chk"><input type="checkbox" id="vo-chk-global-click"><span>Выбор по клику</span></label>
              <label class="vo-chk"><input type="checkbox" id="vo-chk-global-dist"><span>Линия от центра</span></label>
            </div>

            <div class="vo-search-wrap">
              <input type="text" id="vo-search-input" class="styled-input" placeholder="Поиск по названию файла, папки или объекта…" autocomplete="off">
              <button type="button" id="vo-search-clear" class="vo-search-clr" hidden>✕</button>
            </div>

            <div id="vo-files-list" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>
        </div>
      `;
      document.body.appendChild(m);
      m.addEventListener('click', e => { if (e.target === m) close(); });
      $('wm-vo-close-x').onclick = close;

      const fileInp = $('vo-file-input');
      $('vo-btn-pick-file').onclick = () => fileInp.click();
      fileInp.onchange = async (e) => {
        const list = Array.from(e.target.files || []);
        for (const f of list) {
          try { await importFile(f); }
          catch (err) { alert(`Ошибка файла «${f.name}»: ${err.message}`); }
        }
        fileInp.value = '';
      };

      $('vo-btn-paste').onclick = () => {
        const box = $('vo-paste-box');
        box.hidden = !box.hidden;
        if (!box.hidden) $('vo-paste-text').focus();
      };
      $('vo-paste-cancel').onclick = () => { $('vo-paste-box').hidden = true; };
      $('vo-paste-apply').onclick = async () => {
        try {
          await importText($('vo-paste-text').value);
          $('vo-paste-text').value = '';
          $('vo-paste-box').hidden = true;
        } catch (err) {
          alert('Ошибка: ' + err.message);
        }
      };

      const sInp = $('vo-search-input');
      const sClr = $('vo-search-clear');
      sInp.oninput = () => {
        managerSearchQuery = sInp.value;
        sClr.hidden = !managerSearchQuery;
        renderManager();
      };
      sClr.onclick = () => {
        sInp.value = '';
        managerSearchQuery = '';
        sClr.hidden = true;
        renderManager();
      };

      $('vo-chk-global-vis').onchange = e => { setGlobalVisible(e.target.checked); };
      $('vo-chk-global-labels').onchange = e => { settings.showLabels = e.target.checked; saveSettings(); redrawMap(); };
      $('vo-chk-global-click').onchange = e => { settings.clickable = e.target.checked; saveSettings(); if (!settings.clickable) closeCard(false); };
      $('vo-chk-global-dist').onchange = e => { settings.showDistanceLine = e.target.checked; saveSettings(); redrawMap(); };
    }

    if (!$('wm-vo-card')) {
      const card = document.createElement('section');
      card.id = 'wm-vo-card';
      card.className = 'wm-vo-card';
      card.hidden = true;
      card.innerHTML = `
        <div class="wm-vo-card-head">
          <span id="vo-card-dot" class="wm-vo-card-dot"></span>
          <h3 id="vo-card-title" class="wm-vo-card-title">Объект</h3>
          <button type="button" id="vo-card-close" class="vo-ibtn" title="Закрыть">✕</button>
        </div>
        <div id="vo-card-alts" class="wm-vo-card-alts" hidden></div>
        <div id="vo-card-body" class="wm-vo-card-body"></div>
      `;
      document.body.appendChild(card);
      if (window.L && L.DomEvent) {
        L.DomEvent.disableClickPropagation(card);
        L.DomEvent.disableScrollPropagation(card);
      }
      $('vo-card-close').onclick = () => closeCard(true);
    }
  }

  function renderFileStylePanel(fileObj) {
    const ov = fileObj.styleOverride || {};
    const curColor = ov.strokeColor || fileObj.features[0]?.style?.strokeColor || '#3b82f6';
    const curWidth = ov.strokeWidth ?? fileObj.features[0]?.style?.strokeWidth ?? 2.5;
    const curStrokeOp = Math.round((ov.strokeOpacity ?? 0.9) * 100);
    const curFillOp = Math.round((ov.fillOpacity ?? 0.2) * 100);
    const curDash = ov.dashArray ?? '';
    const hasOutliers = fileObj.features.some(ft => ft.hasOutliers);

    const panel = document.createElement('div');
    panel.className = 'vo-file-style-panel';
    panel.innerHTML = `
      <div class="vo-swatches" id="vo-sw-${fileObj.id}">
        <span style="font-weight:600;color:var(--text-muted);">Цвет:</span>
        ${PRESET_COLORS.map(c => `<button type="button" class="vo-swatch ${ov.strokeColor === c ? 'active' : ''}" data-c="${c}" style="background:${c};"></button>`).join('')}
        <input type="color" class="vo-col-inp" value="${esc(curColor)}" style="width:26px;height:22px;border:none;background:none;cursor:pointer;padding:0;">
        <button type="button" class="btn-link vo-reset-style" style="font-size:10.5px;margin-left:auto;">↺ Из файла</button>
      </div>
      <div class="vo-grid2">
        <div class="vo-field">
          <label><span>Толщина линии:</span><b class="vo-w-val">${curWidth} px</b></label>
          <input type="range" class="styled-range vo-w-rng" min="0.5" max="8" step="0.5" value="${curWidth}">
        </div>
        <div class="vo-field">
          <label><span>Прозр. линии:</span><b class="vo-so-val">${curStrokeOp}%</b></label>
          <input type="range" class="styled-range vo-so-rng" min="10" max="100" step="5" value="${curStrokeOp}">
        </div>
        <div class="vo-field">
          <label><span>Заливка полигонов:</span><b class="vo-fo-val">${curFillOp}%</b></label>
          <input type="range" class="styled-range vo-fo-rng" min="0" max="85" step="5" value="${curFillOp}">
        </div>
        <div class="vo-field">
          <label><span>Тип линии:</span></label>
          <select class="styled-select vo-dash-sel" style="padding:3px 6px;font-size:11px;">
            <option value="" ${curDash === '' ? 'selected' : ''}>Сплошная</option>
            <option value="7, 5" ${curDash === '7, 5' ? 'selected' : ''}>Пунктир</option>
            <option value="12, 4, 2, 4" ${curDash === '12, 4, 2, 4' ? 'selected' : ''}>Штрих-пунктир</option>
            <option value="2, 4" ${curDash === '2, 4' ? 'selected' : ''}>Точки</option>
          </select>
        </div>
      </div>
      <div class="vo-grid2">
        <label class="vo-chk"><input type="checkbox" class="vo-lbl-chk" ${fileObj.showLabels !== false ? 'checked' : ''}><span>Подписи названий</span></label>
        <label class="vo-chk"><input type="checkbox" class="vo-ticks-chk" ${fileObj.showKmTicks ? 'checked' : ''}><span>Пикетаж (км)</span></label>
        <label class="vo-chk"><input type="checkbox" class="vo-cas-chk" ${fileObj.casing !== false ? 'checked' : ''}><span>Обводка на спутнике</span></label>
        <div class="vo-field">
          <select class="styled-select vo-zoom-sel" style="padding:3px 6px;font-size:11px;">
            <option value="" ${fileObj.minZoom == null ? 'selected' : ''}>Зум: общий (${settings.defaultMinZoom}+)</option>
            <option value="3" ${fileObj.minZoom === 3 ? 'selected' : ''}>Всегда (3+)</option>
            <option value="6" ${fileObj.minZoom === 6 ? 'selected' : ''}>6+</option>
            <option value="8" ${fileObj.minZoom === 8 ? 'selected' : ''}>8+</option>
            <option value="10" ${fileObj.minZoom === 10 ? 'selected' : ''}>10+</option>
            <option value="12" ${fileObj.minZoom === 12 ? 'selected' : ''}>12+</option>
          </select>
        </div>
      </div>
      ${hasOutliers ? `<button type="button" class="btn btn-secondary vo-clean-outliers" style="font-size:11.5px;padding:5px 8px;">🧹 Очистить аномальные выбросы (&gt;200 км)</button>` : ''}
    `;

    const patchOverride = (patch) => {
      fileObj.styleOverride = { ...(fileObj.styleOverride || {}), ...patch };
      dbSaveFile(fileObj);
      redrawMap();
    };

    panel.querySelectorAll('.vo-swatch').forEach(b => {
      b.onclick = () => {
        patchOverride({ strokeColor: b.dataset.c, fillColor: b.dataset.c });
        renderManager();
      };
    });
    panel.querySelector('.vo-col-inp').oninput = e => patchOverride({ strokeColor: e.target.value, fillColor: e.target.value });
    panel.querySelector('.vo-reset-style').onclick = () => { fileObj.styleOverride = null; dbSaveFile(fileObj); redrawMap(); renderManager(); };

    panel.querySelector('.vo-w-rng').oninput = e => {
      const v = parseFloat(e.target.value);
      panel.querySelector('.vo-w-val').textContent = v + ' px';
      patchOverride({ strokeWidth: v });
    };
    panel.querySelector('.vo-so-rng').oninput = e => {
      const v = parseInt(e.target.value, 10);
      panel.querySelector('.vo-so-val').textContent = v + '%';
      patchOverride({ strokeOpacity: v / 100 });
    };
    panel.querySelector('.vo-fo-rng').oninput = e => {
      const v = parseInt(e.target.value, 10);
      panel.querySelector('.vo-fo-val').textContent = v + '%';
      patchOverride({ fillOpacity: v / 100 });
    };
    panel.querySelector('.vo-dash-sel').onchange = e => patchOverride({ dashArray: e.target.value });
    panel.querySelector('.vo-lbl-chk').onchange = e => { fileObj.showLabels = e.target.checked; dbSaveFile(fileObj); redrawMap(); };
    panel.querySelector('.vo-ticks-chk').onchange = e => { fileObj.showKmTicks = e.target.checked; dbSaveFile(fileObj); redrawMap(); };
    panel.querySelector('.vo-cas-chk').onchange = e => { fileObj.casing = e.target.checked; dbSaveFile(fileObj); redrawMap(); };
    panel.querySelector('.vo-zoom-sel').onchange = e => {
      fileObj.minZoom = e.target.value === '' ? null : parseInt(e.target.value, 10);
      dbSaveFile(fileObj);
      redrawMap();
    };
    panel.querySelector('.vo-clean-outliers')?.addEventListener('click', () => cleanFileOutliers(fileObj.id));

    return panel;
  }

  function renderManager() {
    const listEl = $('vo-files-list');
    if (!listEl) return;

    if ($('vo-chk-global-vis')) $('vo-chk-global-vis').checked = !!settings.globalVisible;
    if ($('vo-chk-global-labels')) $('vo-chk-global-labels').checked = !!settings.showLabels;
    if ($('vo-chk-global-click')) $('vo-chk-global-click').checked = !!settings.clickable;
    if ($('vo-chk-global-dist')) $('vo-chk-global-dist').checked = !!settings.showDistanceLine;

    listEl.innerHTML = '';
    if (!files.length) {
      listEl.innerHTML = `<div class="muted" style="text-align:center;padding:24px 12px;line-height:1.5;">
        Нет загруженных слоёв.<br>Нажмите <b>«📂 Загрузить файл»</b> и выберите <b>.kml</b>, <b>.kmz</b> или <b>.plt</b> (например, из SAS.Planet).
      </div>`;
      return;
    }

    const q = managerSearchQuery.trim().toLowerCase();

    files.forEach(fileObj => {
      const matchedFeatures = q
        ? fileObj.features.filter(ft =>
            (ft.name || '').toLowerCase().includes(q) ||
            (ft.folder || '').toLowerCase().includes(q) ||
            (fileObj.name || '').toLowerCase().includes(q)
          )
        : fileObj.features;

      if (q && !matchedFeatures.length) return;

      const totalLen = fileObj.features.reduce((acc, ft) => acc + (ft.geomType === 'LineString' ? (ft.lengthM || 0) : 0), 0);
      const hasOutliers = fileObj.features.some(ft => ft.hasOutliers);
      const isExpanded = expandedFileIds.has(fileObj.id) || !!q;

      const card = document.createElement('div');
      card.className = 'vo-file-card';

      const head = document.createElement('div');
      head.className = 'vo-file-head';
      head.innerHTML = `
        <span class="vo-file-badge">${esc(fileObj.format)}</span>
        <div class="vo-file-meta">
          <div class="vo-file-name" title="${esc(fileObj.name)}">${esc(fileObj.name)}</div>
          <div class="vo-file-sub">
            <span>${fileObj.features.length} об.</span>
            ${totalLen > 10 ? `<span>· ${fmtDistance(totalLen)}</span>` : ''}
            <span>· ${fmtBytes(fileObj.sizeBytes)}</span>
            ${hasOutliers ? `<span class="vo-warn-tag" title="В файле есть точки-выбросы >200 км">· ⚠️ Выбросы</span>` : ''}
          </div>
        </div>
        <div class="vo-acts">
          <button type="button" class="vo-ibtn js-vis" title="${fileObj.visible ? 'Скрыть слой' : 'Показать слой'}">${fileObj.visible ? '👁️' : '🙈'}</button>
          <button type="button" class="vo-ibtn js-go" title="Перейти к слою на карте">🎯</button>
          <button type="button" class="vo-ibtn js-style ${stylePanelFileId === fileObj.id ? 'active' : ''}" title="Стиль и настройки слоя">🎨</button>
          <button type="button" class="vo-ibtn danger js-del" title="Удалить файл">🗑️</button>
        </div>
      `;

      head.onclick = (e) => {
        if (e.target.closest('.vo-acts')) return;
        if (expandedFileIds.has(fileObj.id)) expandedFileIds.delete(fileObj.id);
        else expandedFileIds.add(fileObj.id);
        renderManager();
      };
      head.querySelector('.js-vis').onclick = () => { fileObj.visible = !fileObj.visible; dbSaveFile(fileObj); redrawMap(); renderManager(); };
      head.querySelector('.js-go').onclick = () => { close(); focusFile(fileObj.id); };
      head.querySelector('.js-style').onclick = () => {
        stylePanelFileId = (stylePanelFileId === fileObj.id) ? null : fileObj.id;
        renderManager();
      };
      head.querySelector('.js-del').onclick = () => {
        if (confirm(`Удалить слой «${fileObj.name}»?`)) deleteFile(fileObj.id);
      };
      card.appendChild(head);

      if (stylePanelFileId === fileObj.id) {
        card.appendChild(renderFileStylePanel(fileObj));
      }

      if (isExpanded) {
        const objList = document.createElement('div');
        objList.className = 'vo-obj-list';
        const limit = visibleObjectLimitByFile.get(fileObj.id) || MAX_UI_OBJECTS_PER_PAGE;
        const slice = matchedFeatures.slice(0, limit);

        slice.forEach(ft => {
          const st = getEffectiveFeatureStyle(fileObj, ft);
          const typeIcon = ft.geomType === 'Polygon' ? '⬠' : (ft.geomType === 'Point' ? '📍' : '〰️');
          const subParts = [];
          if (ft.folder) subParts.push(ft.folder);
          if (ft.geomType === 'Polygon') subParts.push(`${fmtArea(ft.areaM2)} · ${fmtDistance(ft.lengthM)}`);
          else if (ft.geomType === 'LineString') {
            subParts.push(fmtDistance(ft.lengthM) + (ft.areaM2 ? ` · ${fmtArea(ft.areaM2)}` : ''));
          }
          subParts.push(`${ft.pointCount} т.`);
          if (ft.hasOutliers) subParts.push('⚠️ выброс');

          const row = document.createElement('div');
          row.className = 'vo-obj-row';
          row.innerHTML = `
            <span class="vo-obj-dot" style="background:${ft.visible !== false ? esc(st.strokeColor) : '#94a3b8'};"></span>
            <div class="vo-obj-info">
              <div class="vo-obj-name">${typeIcon} ${esc(ft.name)}</div>
              <div class="vo-obj-sub">${esc(subParts.join(' · '))}</div>
            </div>
            <div class="vo-acts">
              <button type="button" class="vo-ibtn js-ft-vis" title="Показать/скрыть">${ft.visible !== false ? '👁️' : '🙈'}</button>
              <button type="button" class="vo-ibtn js-ft-go" title="На карте">🎯</button>
              <button type="button" class="vo-ibtn js-ft-info" title="Карточка и дистанция">ℹ️</button>
              <button type="button" class="vo-ibtn danger js-ft-del" title="Удалить объект">✕</button>
            </div>
          `;
          row.querySelector('.vo-obj-info').onclick = () => { close(); focusFeature(fileObj.id, ft.id); openCard(fileObj.id, ft.id); };
          row.querySelector('.js-ft-vis').onclick = () => { ft.visible = ft.visible === false; dbSaveFile(fileObj); redrawMap(); renderManager(); };
          row.querySelector('.js-ft-go').onclick = () => { close(); focusFeature(fileObj.id, ft.id); };
          row.querySelector('.js-ft-info').onclick = () => { close(); openCard(fileObj.id, ft.id); };
          row.querySelector('.js-ft-del').onclick = () => deleteFeature(fileObj.id, ft.id);
          objList.appendChild(row);
        });

        if (matchedFeatures.length > slice.length) {
          const moreBtn = document.createElement('button');
          moreBtn.type = 'button';
          moreBtn.className = 'btn-link';
          moreBtn.style.cssText = 'padding:8px;font-size:12px;';
          moreBtn.textContent = `Показать ещё (${matchedFeatures.length - slice.length} ост.)`;
          moreBtn.onclick = () => {
            visibleObjectLimitByFile.set(fileObj.id, limit + MAX_UI_OBJECTS_PER_PAGE);
            renderManager();
          };
          objList.appendChild(moreBtn);
        }

        card.appendChild(objList);
      }

      listEl.appendChild(card);
    });
  }

  function renderCardContent() {
    const card = $('wm-vo-card');
    const body = $('vo-card-body');
    const altsEl = $('vo-card-alts');
    if (!card || !body || !selectedHit) return;

    const fileObj = files.find(f => f.id === selectedHit.fileId);
    const feat = fileObj?.features.find(ft => ft.id === selectedHit.featureId);
    if (!fileObj || !feat) { closeCard(false); return; }

    const centerLL = map ? map.getCenter() : null;
    const nearCenter = centerLL ? nearestPointOnFeature(centerLL, feat) : null;
    const userLL = WM.getUserLocation ? WM.getUserLocation() : null;
    const nearGps = userLL ? nearestPointOnFeature(L.latLng(userLL[0], userLL[1]), feat) : null;

    const distHtml = [];
    if (nearCenter) {
      distHtml.push(nearCenter.insidePolygon
        ? `<div>🎯 Прицел: <b>внутри контура</b> (до границы ${fmtDistance(nearCenter.edgeDistM)})</div>`
        : `<div>🎯 От прицела до ближайшей точки: <b>${fmtDistance(nearCenter.distM)}</b></div>`);
    }
    if (nearGps) {
      distHtml.push(nearGps.insidePolygon
        ? `<div>🛰️ Ваш GPS: <b>внутри контура</b> (до границы ${fmtDistance(nearGps.edgeDistM)})</div>`
        : `<div>🛰️ От вашего GPS до ближайшей точки: <b>${fmtDistance(nearGps.distM)}</b></div>`);
    }

    const featureKey = `${fileObj.id}:${feat.id}`;
    const existingDistBox = $('vo-card-dist-box');
    if (lastCardFeatureKey === featureKey && existingDistBox) {
      existingDistBox.innerHTML = distHtml.join('');
      existingDistBox.hidden = !distHtml.length;
      return;
    }
    lastCardFeatureKey = featureKey;

    const st = getEffectiveFeatureStyle(fileObj, feat);
    $('vo-card-dot').style.backgroundColor = st.strokeColor;
    $('vo-card-title').textContent = feat.name || 'Объект';

    if (altsEl) {
      altsEl.innerHTML = '';
      if (cardAlts.length > 1) {
        altsEl.hidden = false;
        cardAlts.slice(0, 10).forEach(hit => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'wm-vo-alt-chip' + (hit.feat.id === feat.id ? ' active' : '');
          btn.textContent = hit.feat.name || 'Объект';
          btn.onclick = () => openCard(hit.fileObj.id, hit.feat.id, cardAlts);
          altsEl.appendChild(btn);
        });
      } else {
        altsEl.hidden = true;
      }
    }

    const stat1 = feat.geomType === 'Polygon'
      ? { lbl: 'Площадь', val: fmtArea(feat.areaM2) }
      : (feat.geomType === 'Point' ? { lbl: 'Тип', val: 'Точка' } : { lbl: 'Протяжённость', val: fmtDistance(feat.lengthM) });
    const stat2 = feat.geomType === 'Polygon'
      ? { lbl: 'Периметр', val: fmtDistance(feat.lengthM) }
      : (feat.areaM2 > 0 ? { lbl: 'Площадь контура', val: fmtArea(feat.areaM2) } : { lbl: 'Слой', val: fileObj.format.toUpperCase() });

    body.innerHTML = `
      <div style="font-size:11px;color:var(--text-muted);display:flex;justify-content:space-between;gap:8px;">
        <span>📁 ${esc(fileObj.name)}${feat.folder ? ` / ${esc(feat.folder)}` : ''}</span>
        ${feat.hasOutliers ? `<span style="color:#d97706;font-weight:700;">⚠️ Есть выбросы</span>` : ''}
      </div>
      <div class="wm-vo-stats">
        <div class="wm-vo-stat"><small>${stat1.lbl}</small><b>${stat1.val}</b></div>
        <div class="wm-vo-stat"><small>${stat2.lbl}</small><b>${stat2.val}</b></div>
        <div class="wm-vo-stat"><small>Вершин</small><b>${feat.pointCount}</b></div>
      </div>
      <div id="vo-card-dist-box" class="wm-vo-dist-box" ${distHtml.length ? '' : 'hidden'}>${distHtml.join('')}</div>
      ${feat.description ? `<div class="wm-vo-desc">${esc(feat.description)}</div>` : ''}
      <div class="wm-vo-card-acts">
        <button type="button" class="btn btn-primary" id="vo-card-focus" style="font-size:12px;padding:7px;">🎯 Показать целиком</button>
        <button type="button" class="btn btn-secondary" id="vo-card-nav" style="font-size:12px;padding:7px;">🧭 К ближ. точке</button>
        <button type="button" class="btn btn-secondary" id="vo-card-hide" style="font-size:12px;padding:7px;">🙈 Скрыть объект</button>
        <button type="button" class="btn btn-danger-outline" id="vo-card-del" style="font-size:12px;padding:7px;">🗑️ Удалить</button>
      </div>
    `;

    $('vo-card-focus').onclick = () => focusFeature(fileObj.id, feat.id);
    $('vo-card-nav').onclick = () => {
      const curNear = map ? nearestPointOnFeature(map.getCenter(), feat) : nearCenter;
      if (!curNear) return;
      if (WM.navTarget && typeof WM.navTarget.set === 'function') {
        WM.navTarget.set({
          id: 'vo_' + feat.id,
          title: `${feat.name} (ближ. т.)`,
          lat: curNear.lat,
          lng: curNear.lng
        });
      } else if (map) {
        map.panTo([curNear.lat, curNear.lng], { animate: true });
        toast(`📍 Ближайшая точка: ${curNear.lat.toFixed(5)}, ${curNear.lng.toFixed(5)}`);
      }
    };
    $('vo-card-hide').onclick = () => {
      feat.visible = false;
      dbSaveFile(fileObj);
      closeCard(true);
      redrawMap();
      toast(`🙈 «${feat.name}» скрыт`);
    };
    $('vo-card-del').onclick = () => {
      if (confirm(`Удалить объект «${feat.name}»?`)) deleteFeature(fileObj.id, feat.id);
    };
  }


  function openCard(fileId, featureId, alts = null) {
    ensureStyles();
    ensureDOM();
    selectedHit = { fileId, featureId };
    if (alts) cardAlts = alts;
    $('wm-vo-card').hidden = false;
    renderCardContent();
    redrawMap();
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('vectorOverlayCard');
  }

  function closeCard(syncHistory = true) {
    const card = $('wm-vo-card');
    const wasOpen = card && !card.hidden;
    if (card) card.hidden = true;
    selectedHit = null;
    cardAlts = [];
    lastCardFeatureKey = '';
    redrawMap();
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('vectorOverlayCard');
    }
  }

  function open() {
    if (!inited && WM.map) init(WM.map);
    ensureStyles();
    ensureDOM();
    renderManager();
    $('wm-vo-modal').classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('vectorOverlays');
  }

  function close(syncHistory = true) {
    const m = $('wm-vo-modal');
    const wasOpen = m && m.classList.contains('open');
    if (m) m.classList.remove('open');
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('vectorOverlays');
    }
  }

  // =========================================================================
  // ИНИЦИАЛИЗАЦИЯ И СОБЫТИЯ КАРТЫ
  // =========================================================================
  function isOtherToolBlockingClick() {
    return !!(
      (WM.polygons && (WM.polygons.isActive?.() || WM.polygons.isToolOpen?.())) ||
      (WM.measure && (WM.measure.isActive?.() || WM.measure.isToolOpen?.())) ||
      (WM.quickMeasure && WM.quickMeasure.isActive?.()) ||
      (WM.mapCircles && WM.mapCircles.isToolOpen?.()) ||
      (WM.shadowHeight && WM.shadowHeight.isActive?.()) ||
      (WM.viewshed && WM.viewshed.isActive?.() && WM.viewshed.isProbeArmed?.()) ||
      (WM.audibility && WM.audibility.isActive?.() && WM.audibility.isProbeArmed?.()) ||
      (WM.imageOverlay && WM.imageOverlay.isEditing?.()) ||
      document.getElementById('sheet')?.classList.contains('open') ||
      document.querySelector('.ea-sel-hud')
    );
  }
  async function init(mapInstance) {
    if (inited) return;
    map = mapInstance || WM.map;
    if (!map) return;
    inited = true;

    loadSettings();
    ensureStyles();
    ensureDOM();

    if (!map.getPane('wm-vector-overlays-pane')) {
      map.createPane('wm-vector-overlays-pane');
      map.getPane('wm-vector-overlays-pane').style.zIndex = 382;
      map.getPane('wm-vector-overlays-pane').style.pointerEvents = 'none';
    }

    canvasLayer = new VectorOverlayCanvasLayer().addTo(map);

    map.on('click', (e) => {
      if (!settings.clickable || !settings.globalVisible || isOtherToolBlockingClick()) return;
      const hits = hitTest(e.latlng);
      if (hits.length) {
        lastInteractionAt = Date.now();
        openCard(hits[0].fileObj.id, hits[0].feat.id, hits);
      } else if (selectedHit) {
        lastInteractionAt = Date.now();
        closeCard(true);
      }
    });

    map.on('moveend', () => {
      if (selectedHit && settings.showDistanceLine) {
        renderCardContent();
      }
    });

    files = await dbLoadAllFiles();
    redrawMap();
  }

  function bindTrigger(selectorOrEl) {
    const el = typeof selectorOrEl === 'string' ? document.querySelector(selectorOrEl) : selectorOrEl;
    if (!el) return false;
    el.onclick = e => {
      if (e) e.preventDefault();
      open();
    };
    return true;
  }

  // Автоинициализация, если WM.map уже создан или появится позже
  if (WM.map) {
    init(WM.map);
  } else {
    document.addEventListener('DOMContentLoaded', () => {
      if (WM.map) init(WM.map);
    });
  }

  WM.vectorOverlays = {
    _loaded: true,
    init,
    open,
    openManager: open,
    close,
    openCard,
    closeCard,
    isEnabled: () => !!settings.globalVisible,
    setEnabled: (val) => setGlobalVisible(val),
    toggle: () => setGlobalVisible(!settings.globalVisible),
    hasHitAt: (latlng) => {
      if (!latlng || !settings.clickable || !settings.globalVisible || isOtherToolBlockingClick()) return false;
      return hitTest(latlng).length > 0;
    },
    wasJustHandled: () => (Date.now() - lastInteractionAt < 500),
    isCardOpen: () => !!($('wm-vo-card') && !$('wm-vo-card').hidden),
    isOpen: () => !!($('wm-vo-modal') && $('wm-vo-modal').classList.contains('open')),
    importFile,
    importText,
    hitTest,
    nearestPointOnFeature,
    focusFile,
    focusFeature,
    deleteFile,
    deleteFeature,
    cleanFileOutliers,
    getFiles: () => files.map(f => ({ ...f, features: [...f.features] })),
    bindTrigger,
    async clearAll() {
      files = [];
      expandedFileIds.clear();
      stylePanelFileId = null;
      closeCard(false);
      await dbClearAll();
      redrawMap();
      renderManager();
      toast('🧹 Все векторные слои очищены');
    }
  };
})();