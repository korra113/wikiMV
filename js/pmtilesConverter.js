(function () {
  'use strict';

  const WM = window.WM = window.WM || {};
  const TILE = 256;
  const DEG = Math.PI / 180;
  const METERS_PER_DEG_LAT = 111320;
  const TILE_CACHE_NAME = 'wm-tiles-v1';

  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 Б';
    if (bytes < 1024) return bytes + ' Б';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' КБ';
    if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' МБ';
    return (bytes / 1073741824).toFixed(2) + ' ГБ';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (e) {}
      URL.revokeObjectURL(url);
    }, 2500);
  }

  function ensureStyles() {
    if ($('wm-pmtiles-conv-style')) return;
    const st = document.createElement('style');
    st.id = 'wm-pmtiles-conv-style';
    st.textContent = `
      .pmt-mode-tabs {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        margin-bottom: 10px;
      }
      .pmt-mode-btn {
        padding: 7px 8px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--bg-secondary);
        color: var(--text-main);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: 0.15s ease;
      }
      .pmt-mode-btn.active {
        background: var(--accent);
        color: #fff;
        border-color: var(--accent);
      }
      .pmt-src-card {
        padding: 9px 10px;
        border: 1px solid var(--border);
        border-radius: 9px;
        background: var(--bg-secondary);
      }
    `;
    document.head.appendChild(st);
  }

  // =========================================================================
  // МАТЕМАТИКА PROJECTION И PMTILES V3 СБОРЩИК
  // =========================================================================
  function project3857Px(lat, lng, z) {
    const cLat = clamp(lat, -85.05112878, 85.05112878);
    const sinLat = Math.sin(cLat * DEG);
    const scale = TILE * Math.pow(2, z);
    const x = ((lng + 180) / 360) * scale;
    const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function unproject3857Px(px, py, z) {
    const scale = TILE * Math.pow(2, z);
    const lng = (px / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * py) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lng };
  }

  function rotateHilbert(n, xy, rx, ry) {
    if (ry === 0) {
      if (rx === 1) {
        xy[0] = n - 1 - xy[0];
        xy[1] = n - 1 - xy[1];
      }
      const t = xy[0];
      xy[0] = xy[1];
      xy[1] = t;
    }
  }

  function zxyToTileId(z, x, y) {
    if (z === 0) return 0;
    const n = Math.pow(2, z);
    if (x < 0 || y < 0 || x >= n || y >= n) return -1;
    let acc = (n * n - 1) / 3;
    const xy = [x, y];
    for (let s = n / 2; s >= 1; s /= 2) {
      const rx = (xy[0] & s) > 0 ? 1 : 0;
      const ry = (xy[1] & s) > 0 ? 1 : 0;
      acc += s * s * ((3 * rx) ^ ry);
      rotateHilbert(s, xy, rx, ry);
    }
    return acc;
  }

  function writeVarintLE(out, val) {
    let v = val;
    while (v >= 128) {
      out.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    out.push(v);
  }

  function writeUint64LE(dv, offset, val) {
    const hi = Math.floor(val / 4294967296);
    const lo = val >>> 0;
    dv.setUint32(offset, lo, true);
    dv.setUint32(offset + 4, hi, true);
  }

  function serializePmDirectory(entries) {
    const out = [];
    writeVarintLE(out, entries.length);
    let lastId = 0;
    for (let i = 0; i < entries.length; i++) {
      writeVarintLE(out, entries[i].tileId - lastId);
      lastId = entries[i].tileId;
    }
    for (let i = 0; i < entries.length; i++) {
      writeVarintLE(out, entries[i].runLength);
    }
    for (let i = 0; i < entries.length; i++) {
      writeVarintLE(out, entries[i].length);
    }
    for (let i = 0; i < entries.length; i++) {
      if (i > 0 && entries[i].offset === entries[i - 1].offset + entries[i - 1].length) {
        writeVarintLE(out, 0);
      } else {
        writeVarintLE(out, entries[i].offset + 1);
      }
    }
    return new Uint8Array(out);
  }

  async function gzipUint8Maybe(u8, useGzip) {
    if (!useGzip || typeof CompressionStream === 'undefined') return u8;
    const cs = new CompressionStream('gzip');
    const stream = new Blob([u8]).stream().pipeThrough(cs);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  function hashBytes(u8) {
    let h1 = 2166136261 >>> 0;
    let h2 = 5381 >>> 0;
    for (let i = 0; i < u8.length; i++) {
      const b = u8[i];
      h1 ^= b;
      h1 = Math.imul(h1, 16777619);
      h2 = ((h2 << 5) + h2 + b) >>> 0;
    }
    return `${u8.length}_${h1 >>> 0}_${h2 >>> 0}`;
  }

  class PMTilesStreamBuilder {
    constructor({ tileType, minZoom, maxZoom, bounds, metadataObj }) {
      this.tileType = tileType; // 2=png, 3=jpg, 4=webp
      this.minZoom = minZoom;
      this.maxZoom = maxZoom;
      this.bounds = bounds;
      this.metadataObj = metadataObj || {};
      this.items = []; // { tileId, hash, offset, length }
      this.dedupMap = new Map();
      this.tileDataBlobs = [];
      this._chunk = [];
      this._chunkBytes = 0;
      this.totalDataBytes = 0;
      this.uniqueCount = 0;
    }

    async addTile(z, x, y, blob) {
      if (!blob || blob.size === 0) return;
      const tileId = zxyToTileId(z, x, y);
      if (tileId < 0) return;
      const u8 = new Uint8Array(await blob.arrayBuffer());
      const hash = hashBytes(u8);
      let loc = this.dedupMap.get(hash);
      if (!loc) {
        loc = { offset: this.totalDataBytes, length: u8.length };
        this.dedupMap.set(hash, loc);
        this._chunk.push(u8);
        this._chunkBytes += u8.length;
        this.totalDataBytes += u8.length;
        this.uniqueCount++;
        if (this._chunkBytes >= 2 * 1024 * 1024) {
          this.tileDataBlobs.push(new Blob(this._chunk));
          this._chunk = [];
          this._chunkBytes = 0;
        }
      }
      this.items.push({ tileId, offset: loc.offset, length: loc.length });
    }

    async finish() {
      if (this._chunk.length) {
        this.tileDataBlobs.push(new Blob(this._chunk));
        this._chunk = [];
        this._chunkBytes = 0;
      }
      if (!this.items.length) {
        throw new Error('Не удалось сформировать ни одного непустого тайла');
      }

      this.items.sort((a, b) => a.tileId - b.tileId);

      const dirEntries = [];
      let prevTid = -1;
      for (let i = 0; i < this.items.length; i++) {
        const it = this.items[i];
        if (it.tileId === prevTid) continue;
        prevTid = it.tileId;
        const prev = dirEntries[dirEntries.length - 1];
        if (prev && prev.tileId + prev.runLength === it.tileId && prev.offset === it.offset && prev.length === it.length) {
          prev.runLength++;
        } else {
          dirEntries.push({ tileId: it.tileId, offset: it.offset, length: it.length, runLength: 1 });
        }
      }

      const useGzip = typeof CompressionStream !== 'undefined';
      const internalCompression = useGzip ? 2 : 1;

      const metaJsonBytes = new TextEncoder().encode(JSON.stringify(this.metadataObj));
      const metaCompressed = await gzipUint8Maybe(metaJsonBytes, useGzip);

      let rootBytes = await gzipUint8Maybe(serializePmDirectory(dirEntries), useGzip);
      let leafChunks = [];
      let leafTotalBytes = 0;

      if (rootBytes.length > 16257) {
        let leafSize = Math.max(4096, Math.ceil(dirEntries.length / 300));
        while (true) {
          const rootEntries = [];
          leafChunks = [];
          leafTotalBytes = 0;
          for (let i = 0; i < dirEntries.length; i += leafSize) {
            const slice = dirEntries.slice(i, i + leafSize);
            const leafBuf = await gzipUint8Maybe(serializePmDirectory(slice), useGzip);
            rootEntries.push({
              tileId: slice[0].tileId,
              offset: leafTotalBytes,
              length: leafBuf.length,
              runLength: 0
            });
            leafChunks.push(leafBuf);
            leafTotalBytes += leafBuf.length;
          }
          rootBytes = await gzipUint8Maybe(serializePmDirectory(rootEntries), useGzip);
          if (rootBytes.length <= 16257 || leafSize >= dirEntries.length) break;
          leafSize *= 2;
        }
      }

      const rootOffset = 127;
      const metaOffset = rootOffset + rootBytes.length;
      const leafOffset = metaOffset + metaCompressed.length;
      const tileDataOffset = leafOffset + leafTotalBytes;

      const hdr = new Uint8Array(127);
      const dv = new DataView(hdr.buffer);
      'PMTiles'.split('').forEach((ch, idx) => { hdr[idx] = ch.charCodeAt(0); });
      hdr[7] = 3;
      writeUint64LE(dv, 8, rootOffset);
      writeUint64LE(dv, 16, rootBytes.length);
      writeUint64LE(dv, 24, metaOffset);
      writeUint64LE(dv, 32, metaCompressed.length);
      writeUint64LE(dv, 40, leafOffset);
      writeUint64LE(dv, 48, leafTotalBytes);
      writeUint64LE(dv, 56, tileDataOffset);
      writeUint64LE(dv, 64, this.totalDataBytes);
      writeUint64LE(dv, 72, this.items.length);
      writeUint64LE(dv, 80, dirEntries.length);
      writeUint64LE(dv, 88, this.uniqueCount);
      hdr[96] = 1; // clustered
      hdr[97] = internalCompression;
      hdr[98] = 1; // tile_compression = none
      hdr[99] = this.tileType;
      hdr[100] = this.minZoom;
      hdr[101] = this.maxZoom;

      const b = this.bounds;
      const sLat = clamp(b[0][0], -85.0511, 85.0511);
      const wLon = clamp(b[0][1], -180, 180);
      const nLat = clamp(b[1][0], -85.0511, 85.0511);
      const eLon = clamp(b[1][1], -180, 180);

      dv.setInt32(102, Math.round(wLon * 1e7), true);
      dv.setInt32(106, Math.round(sLat * 1e7), true);
      dv.setInt32(110, Math.round(eLon * 1e7), true);
      dv.setInt32(114, Math.round(nLat * 1e7), true);
      hdr[118] = Math.round((this.minZoom + this.maxZoom) / 2);
      dv.setInt32(119, Math.round(((wLon + eLon) / 2) * 1e7), true);
      dv.setInt32(123, Math.round(((sLat + nLat) / 2) * 1e7), true);

      return new Blob([hdr, rootBytes, metaCompressed, ...leafChunks, ...this.tileDataBlobs], {
        type: 'application/octet-stream'
      });
    }
  }

  function mimeToTileType(mime) {
    if (mime === 'image/jpeg') return { tileType: 3, ext: 'jpg', format: 'jpg' };
    if (mime === 'image/png') return { tileType: 2, ext: 'png', format: 'png' };
    return { tileType: 4, ext: 'webp', format: 'webp' };
  }

  function canvasToBlobWithCheck(canvas, mime, quality = 0.9) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, TILE, TILE).data;
    let hasPixels = false;
    for (let i = 3; i < imgData.length; i += 4) {
      if (imgData[i] > 0) { hasPixels = true; break; }
    }
    if (!hasPixels) return Promise.resolve(null);

    if (mime === 'image/jpeg') {
      // Композитинг на белый фон, чтобы края повёрнутых карт не были чёрными
      const bgCv = document.createElement('canvas');
      bgCv.width = TILE;
      bgCv.height = TILE;
      const bgCtx = bgCv.getContext('2d');
      bgCtx.fillStyle = '#ffffff';
      bgCtx.fillRect(0, 0, TILE, TILE);
      bgCtx.drawImage(canvas, 0, 0);
      return new Promise(res => {
        bgCv.toBlob(b => { bgCv.width = 0; bgCv.height = 0; res(b); }, 'image/jpeg', quality);
      });
    }

    return new Promise(res => canvas.toBlob(b => res(b), mime, quality));
  }

  // =========================================================================
  // ГЕОМЕТРИЯ И КОНВЕРТАЦИЯ РАЗМЕЩЁННОЙ КАРТИНКИ
  // =========================================================================
  function getPlacedOverlayGeometry(item) {
    if (item.freeCorners && Array.isArray(item.corners) && item.corners.length === 4) {
      let s = 90, n = -90, w = 180, e = -180;
      item.corners.forEach(pt => {
        if (pt.lat < s) s = pt.lat;
        if (pt.lat > n) n = pt.lat;
        if (pt.lng < w) w = pt.lng;
        if (pt.lng > e) e = pt.lng;
      });
      return {
        freeCorners: true,
        corners: item.corners,
        center: item.center,
        rotation: item.rotation || 0,
        bounds: [[s, w], [n, e]]
      };
    }
    const center = item.center;
    const mPerLng = WM.imageOverlay.getMetersPerDegLng(center.lat);
    const dLat = (item.heightMeters / 2) / METERS_PER_DEG_LAT;
    const dLng = (item.widthMeters / 2) / mPerLng;

    const unrotNW = { lat: center.lat + dLat, lng: center.lng - dLng };
    const unrotSE = { lat: center.lat - dLat, lng: center.lng + dLng };

    const halfW = item.widthMeters / 2;
    const halfH = item.heightMeters / 2;
    const rad = (item.rotation || 0) * DEG;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const localPts = [
      { x: -halfW, y: halfH },
      { x: halfW, y: halfH },
      { x: halfW, y: -halfH },
      { x: -halfW, y: -halfH }
    ];

    let s = 90, n = -90, w = 180, e = -180;
    localPts.forEach(pt => {
      const rx = pt.x * cos + pt.y * sin;
      const ry = -pt.x * sin + pt.y * cos;
      const lat = center.lat + ry / METERS_PER_DEG_LAT;
      const lng = center.lng + rx / mPerLng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
    });

    return {
      center,
      rotation: item.rotation || 0,
      unrotNW,
      unrotSE,
      bounds: [[s, w], [n, e]]
    };
  }

  function estimateZoomRangeForBounds(bounds, pixelWidth) {
    const s = bounds[0][0], w = bounds[0][1], n = bounds[1][0], e = bounds[1][1];
    const dLng = Math.max(1e-6, e - w);
    const zMin = clamp(Math.floor(Math.log2(360 / dLng)), 2, 16);
    const targetW = Math.max(256, pixelWidth || 2048);
    const zMax = clamp(Math.round(Math.log2((targetW / 256) * (360 / dLng))), zMin, 19);
    return { minZoom: zMin, maxZoom: zMax };
  }

  function countTilesInRange(bounds, minZ, maxZ) {
    const s = bounds[0][0], w = bounds[0][1], n = bounds[1][0], e = bounds[1][1];
    let total = 0;
    for (let z = minZ; z <= maxZ; z++) {
      const maxC = (1 << z) - 1;
      const nw = project3857Px(n, w, z);
      const se = project3857Px(s, e, z);
      const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
      const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
      const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
      const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);
      total += (maxTx - minTx + 1) * (maxTy - minTy + 1);
    }
    return total;
  }

  async function decodeImageFromSrc(src) {
    if (!src) throw new Error('Пустой источник изображения');
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось декодировать изображение слоя'));
      img.src = src;
    });
  }

  function computeQuadHomographyPm(p0, p1, p2, p3) {
    const x0 = p0.x, y0 = p0.y, x1 = p1.x, y1 = p1.y;
    const x2 = p2.x, y2 = p2.y, x3 = p3.x, y3 = p3.y;
    const sx = x0 - x1 + x2 - x3;
    const sy = y0 - y1 + y2 - y3;
    if (Math.abs(sx) < 1e-6 && Math.abs(sy) < 1e-6) {
      return [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0, 1];
    }
    const dx1 = x1 - x2, dy1 = y1 - y2, dx2 = x3 - x2, dy2 = y3 - y2;
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-9) return [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0, 1];
    const g = (sx * dy2 - dx2 * sy) / det;
    const h = (dx1 * sy - sx * dy1) / det;
    return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
  }

  function invert3x3Pm(m) {
    const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
    const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    const k = 1 / det;
    return [A * k, D * k, G * k, B * k, E * k, H * k, C * k, F * k, I * k];
  }

  function applyHomographyPm(m, x, y) {
    const w = m[6] * x + m[7] * y + m[8];
    if (w <= 1e-4) return null;
    return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
  }

  function clipPolyToRectPm(poly, minX, minY, maxX, maxY) {
    const clipEdge = (pts, insideFn, intersectFn) => {
      if (!pts.length) return [];
      const out = [];
      let prev = pts[pts.length - 1];
      let prevIn = insideFn(prev);
      for (let i = 0; i < pts.length; i++) {
        const cur = pts[i];
        const curIn = insideFn(cur);
        if (curIn) {
          if (!prevIn) out.push(intersectFn(prev, cur));
          out.push(cur);
        } else if (prevIn) {
          out.push(intersectFn(prev, cur));
        }
        prev = cur;
        prevIn = curIn;
      }
      return out;
    };
    let res = poly;
    res = clipEdge(res, p => p.x >= minX, (a, b) => ({ x: minX, y: a.y + (b.y - a.y) * (minX - a.x) / (b.x - a.x) }));
    res = clipEdge(res, p => p.x <= maxX, (a, b) => ({ x: maxX, y: a.y + (b.y - a.y) * (maxX - a.x) / (b.x - a.x) }));
    res = clipEdge(res, p => p.y >= minY, (a, b) => ({ x: a.x + (b.x - a.x) * (minY - a.y) / (b.y - a.y), y: minY }));
    res = clipEdge(res, p => p.y <= maxY, (a, b) => ({ x: a.x + (b.x - a.x) * (maxY - a.y) / (b.y - a.y), y: maxY }));
    return res;
  }

  function drawTexturedTrianglePm(ctx, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
    const denom = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
    if (Math.abs(denom) < 1e-5) return;
    const a = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / denom;
    const b = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / denom;
    const c = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / denom;
    const d = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / denom;
    const e = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / denom;
    const f = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / denom;

    // Расширяем клип на 0.45 px от центра треугольника, чтобы не было микрошвов
    const cx = (dx0 + dx1 + dx2) / 3;
    const cy = (dy0 + dy1 + dy2) / 3;
    const pad = (px, py) => {
      const lx = px - cx, ly = py - cy, l = Math.hypot(lx, ly) || 1;
      return [px + (lx / l) * 0.45, py + (ly / l) * 0.45];
    };
    const [p0x, p0y] = pad(dx0, dy0);
    const [p1x, p1y] = pad(dx1, dy1);
    const [p2x, p2y] = pad(dx2, dy2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.lineTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(a, d, b, e, c, f);
    const minSx = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2) - 1));
    const minSy = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2) - 1));
    const maxSx = Math.min(img.width, Math.ceil(Math.max(sx0, sx1, sx2) + 1));
    const maxSy = Math.min(img.height, Math.ceil(Math.max(sy0, sy1, sy2) + 1));
    if (maxSx > minSx && maxSy > minSy) {
      ctx.drawImage(img, minSx, minSy, maxSx - minSx, maxSy - minSy, minSx, minSy, maxSx - minSx, maxSy - minSy);
    }
    ctx.restore();
  }

  function drawWarpedSubMeshPm(ctx, img, H, uA, uB, vA, vB, sxA, sxB, syA, syB, steps) {
    for (let j = 0; j < steps; j++) {
      const v0 = vA + (vB - vA) * (j / steps);
      const v1 = vA + (vB - vA) * ((j + 1) / steps);
      const sy0 = syA + (syB - syA) * (j / steps);
      const sy1 = syA + (syB - syA) * ((j + 1) / steps);
      for (let i = 0; i < steps; i++) {
        const u0 = uA + (uB - uA) * (i / steps);
        const u1 = uA + (uB - uA) * ((i + 1) / steps);
        const sx0 = sxA + (sxB - sxA) * (i / steps);
        const sx1 = sxA + (sxB - sxA) * ((i + 1) / steps);

        const d00 = applyHomographyPm(H, u0, v0);
        const d10 = applyHomographyPm(H, u1, v0);
        const d11 = applyHomographyPm(H, u1, v1);
        const d01 = applyHomographyPm(H, u0, v1);
        if (!d00 || !d10 || !d11 || !d01) continue;

        drawTexturedTrianglePm(ctx, img, sx0, sy0, sx1, sy0, sx1, sy1, d00.x, d00.y, d10.x, d10.y, d11.x, d11.y);
        drawTexturedTrianglePm(ctx, img, sx0, sy0, sx1, sy1, sx0, sy1, d00.x, d00.y, d11.x, d11.y, d01.x, d01.y);
      }
    }
  }

  async function convertPlacedImageToPMTiles(item, opts, onProgress, signal) {
    const { minZoom, maxZoom, mime = 'image/webp', name } = opts;
    const geom = getPlacedOverlayGeometry(item);
    const { tileType, format } = mimeToTileType(mime);
    const totalEst = Math.max(1, countTilesInRange(geom.bounds, minZoom, maxZoom));

    const builder = new PMTilesStreamBuilder({
      tileType,
      minZoom,
      maxZoom,
      bounds: geom.bounds,
      metadataObj: {
        name: name || item.name || 'Overlay',
        format,
        minzoom: String(minZoom),
        maxzoom: String(maxZoom),
        bounds: `${geom.bounds[0][1].toFixed(6)},${geom.bounds[0][0].toFixed(6)},${geom.bounds[1][1].toFixed(6)},${geom.bounds[1][0].toFixed(6)}`,
        type: 'overlay'
      }
    });

    const tileCv = document.createElement('canvas');
    tileCv.width = TILE;
    tileCv.height = TILE;
    const ctx = tileCv.getContext('2d', { willReadFrequently: true });

    let singleImg = null;
    let tempObjUrl = null;
    const localTileCache = new Map();

    const getLocalTileBmp = async (key) => {
      if (localTileCache.has(key)) {
        const b = localTileCache.get(key);
        localTileCache.delete(key);
        localTileCache.set(key, b);
        return b;
      }
      const blob = await WM.imageOverlay.getLocalTileBlob(key);
      if (!blob) return null;
      const bmp = await createImageBitmap(blob);
      localTileCache.set(key, bmp);
      if (localTileCache.size > 36) {
        const oldKey = localTileCache.keys().next().value;
        const oldBmp = localTileCache.get(oldKey);
        if (oldBmp && oldBmp.close) oldBmp.close();
        localTileCache.delete(oldKey);
      }
      return bmp;
    };

    try {
      if (!item.isTiledImage) {
        if (item.blob instanceof Blob) {
          tempObjUrl = URL.createObjectURL(item.blob);
          singleImg = await decodeImageFromSrc(tempObjUrl);
        } else {
          singleImg = await decodeImageFromSrc(item.objectUrl || item.dataUrl);
        }
      }

      let processed = 0;
      let lastYield = performance.now();

      for (let z = minZoom; z <= maxZoom; z++) {
        if (signal && signal.aborted) throw new Error('cancelled');
        const maxC = (1 << z) - 1;
        const nwRot = project3857Px(geom.bounds[1][0], geom.bounds[0][1], z);
        const seRot = project3857Px(geom.bounds[0][0], geom.bounds[1][1], z);

        const minTx = clamp(Math.floor(nwRot.x / TILE), 0, maxC);
        const maxTx = clamp(Math.floor(Math.max(nwRot.x, seRot.x - 0.001) / TILE), 0, maxC);
        const minTy = clamp(Math.floor(nwRot.y / TILE), 0, maxC);
        const maxTy = clamp(Math.floor(Math.max(nwRot.y, seRot.y - 0.001) / TILE), 0, maxC);

        let cx = 0, cy = 0, boxW = 1, boxH = 1, worldPts = null;
        if (geom.freeCorners && geom.corners) {
          worldPts = geom.corners.map(c => project3857Px(c.lat, c.lng, z));
          boxW = Math.max(1, (Math.hypot(worldPts[1].x - worldPts[0].x, worldPts[1].y - worldPts[0].y) +
                              Math.hypot(worldPts[2].x - worldPts[3].x, worldPts[2].y - worldPts[3].y)) / 2);
          boxH = Math.max(1, (Math.hypot(worldPts[3].x - worldPts[0].x, worldPts[3].y - worldPts[0].y) +
                              Math.hypot(worldPts[2].x - worldPts[1].x, worldPts[2].y - worldPts[1].y)) / 2);
        } else {
          const unNwPx = project3857Px(geom.unrotNW.lat, geom.unrotNW.lng, z);
          const unSePx = project3857Px(geom.unrotSE.lat, geom.unrotSE.lng, z);
          cx = (unNwPx.x + unSePx.x) / 2;
          cy = (unNwPx.y + unSePx.y) / 2;
          boxW = Math.max(1, unSePx.x - unNwPx.x);
          boxH = Math.max(1, unSePx.y - unNwPx.y);
        }

        let levelMeta = null;
        if (item.isTiledImage && Array.isArray(item.levels)) {
          const sorted = [...item.levels].sort((a, b) => b.level - a.level);
          const targetDim = Math.max(boxW, boxH);
          levelMeta = sorted.find(l => Math.max(l.width, l.height) >= targetDim * 0.85) || sorted[sorted.length - 1];
        }

        const rad = geom.rotation * DEG;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            if (signal && signal.aborted) throw new Error('cancelled');

            ctx.clearRect(0, 0, TILE, TILE);

            if (geom.freeCorners && worldPts) {
              const qPts = worldPts.map(p => ({ x: p.x - tx * TILE, y: p.y - ty * TILE }));
              const H = computeQuadHomographyPm(qPts[0], qPts[1], qPts[2], qPts[3]);
              const Hinv = invert3x3Pm(H);
              if (Hinv) {
                let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
                const clipped = clipPolyToRectPm(qPts, -2, -2, TILE + 2, TILE + 2);
                if (clipped.length >= 3) {
                  for (let i = 0; i < clipped.length; i++) {
                    const uv = applyHomographyPm(Hinv, clipped[i].x, clipped[i].y);
                    if (uv) {
                      if (uv.x < uMin) uMin = uv.x;
                      if (uv.x > uMax) uMax = uv.x;
                      if (uv.y < vMin) vMin = uv.y;
                      if (uv.y > vMax) vMax = uv.y;
                    }
                  }
                }
                if (uMin === Infinity) {
                  for (let gy = 0; gy <= 4; gy++) {
                    for (let gx = 0; gx <= 4; gx++) {
                      const uv = applyHomographyPm(Hinv, (gx / 4) * TILE, (gy / 4) * TILE);
                      if (uv) {
                        if (uv.x < uMin) uMin = uv.x;
                        if (uv.x > uMax) uMax = uv.x;
                        if (uv.y < vMin) vMin = uv.y;
                        if (uv.y > vMax) vMax = uv.y;
                      }
                    }
                  }
                }
                uMin = clamp(uMin, 0, 1);
                uMax = clamp(uMax, 0, 1);
                vMin = clamp(vMin, 0, 1);
                vMax = clamp(vMax, 0, 1);

                if (uMax > uMin && vMax > vMin) {
                  if (!item.isTiledImage && singleImg) {
                    const iw = singleImg.naturalWidth || singleImg.width;
                    const ih = singleImg.naturalHeight || singleImg.height;
                    drawWarpedSubMeshPm(ctx, singleImg, H, uMin, uMax, vMin, vMax, uMin * iw, uMax * iw, vMin * ih, vMax * ih, 8);
                  } else if (levelMeta) {
                    const ts = levelMeta.tileSize;
                    const colMin = clamp(Math.floor((uMin * levelMeta.width) / ts), 0, levelMeta.cols - 1);
                    const colMax = clamp(Math.floor((uMax * levelMeta.width) / ts), 0, levelMeta.cols - 1);
                    const rowMin = clamp(Math.floor((vMin * levelMeta.height) / ts), 0, levelMeta.rows - 1);
                    const rowMax = clamp(Math.floor((vMax * levelMeta.height) / ts), 0, levelMeta.rows - 1);

                    for (let r = rowMin; r <= rowMax; r++) {
                      for (let c = colMin; c <= colMax; c++) {
                        const bmp = await getLocalTileBmp(`${item.id}_${levelMeta.level}_${c}_${r}`);
                        if (!bmp) continue;
                        const sx = c * ts, sy = r * ts;
                        const sw = Math.min(ts, levelMeta.width - sx), sh = Math.min(ts, levelMeta.height - sy);
                        const tu0 = sx / levelMeta.width, tu1 = (sx + sw) / levelMeta.width;
                        const tv0 = sy / levelMeta.height, tv1 = (sy + sh) / levelMeta.height;
                        const iuA = Math.max(uMin, tu0), iuB = Math.min(uMax, tu1);
                        const ivA = Math.max(vMin, tv0), ivB = Math.min(vMax, tv1);
                        if (iuB <= iuA || ivB <= ivA) continue;
                        const psxA = ((iuA - tu0) / (tu1 - tu0)) * bmp.width;
                        const psxB = ((iuB - tu0) / (tu1 - tu0)) * bmp.width;
                        const psyA = ((ivA - tv0) / (tv1 - tv0)) * bmp.height;
                        const psyB = ((ivB - tv0) / (tv1 - tv0)) * bmp.height;
                        drawWarpedSubMeshPm(ctx, bmp, H, iuA, iuB, ivA, ivB, psxA, psxB, psyA, psyB, 4);
                      }
                    }
                  }
                }
              }
            } else {
              ctx.save();
              ctx.translate(cx - tx * TILE, cy - ty * TILE);
              if (geom.rotation) ctx.rotate(rad);

              if (!item.isTiledImage && singleImg) {
                ctx.drawImage(singleImg, -boxW / 2, -boxH / 2, boxW, boxH);
              } else if (levelMeta) {
                // Определяем нужные фрагменты пирамиды через обратный поворот 4 углов тайла
                let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
                for (let cdy = 0; cdy <= 1; cdy++) {
                  for (let cdx = 0; cdx <= 1; cdx++) {
                    const rx = (tx + cdx) * TILE - cx;
                    const ry = (ty + cdy) * TILE - cy;
                    const lx = rx * cos + ry * sin;
                    const ly = -rx * sin + ry * cos;
                    const u = (lx + boxW / 2) / boxW;
                    const v = (ly + boxH / 2) / boxH;
                    if (u < uMin) uMin = u;
                    if (u > uMax) uMax = u;
                    if (v < vMin) vMin = v;
                    if (v > vMax) vMax = v;
                  }
                }

                if (uMax >= 0 && uMin <= 1 && vMax >= 0 && vMin <= 1) {
                  const ts = levelMeta.tileSize;
                  const colMin = clamp(Math.floor((clamp(uMin, 0, 1) * levelMeta.width) / ts), 0, levelMeta.cols - 1);
                  const colMax = clamp(Math.floor((clamp(uMax, 0, 1) * levelMeta.width) / ts), 0, levelMeta.cols - 1);
                  const rowMin = clamp(Math.floor((clamp(vMin, 0, 1) * levelMeta.height) / ts), 0, levelMeta.rows - 1);
                  const rowMax = clamp(Math.floor((clamp(vMax, 0, 1) * levelMeta.height) / ts), 0, levelMeta.rows - 1);

                  for (let r = rowMin; r <= rowMax; r++) {
                    for (let c = colMin; c <= colMax; c++) {
                      const key = `${item.id}_${levelMeta.level}_${c}_${r}`;
                      const bmp = await getLocalTileBmp(key);
                      if (!bmp) continue;
                      const ts = levelMeta.tileSize;
                      const sx = c * ts;
                      const sy = r * ts;
                      const sw = Math.min(ts, levelMeta.width - sx);
                      const sh = Math.min(ts, levelMeta.height - sy);
                      const dx = -boxW / 2 + (sx / levelMeta.width) * boxW;
                      const dy = -boxH / 2 + (sy / levelMeta.height) * boxH;
                      const dw = (sw / levelMeta.width) * boxW;
                      const dh = (sh / levelMeta.height) * boxH;
                      ctx.drawImage(bmp, dx, dy, dw + 0.5, dh + 0.5);
                    }
                  }
                }
              }

              ctx.restore();
            }

            const outBlob = await canvasToBlobWithCheck(tileCv, mime, 0.9);
            if (outBlob) {
              await builder.addTile(z, tx, ty, outBlob);
            }

            processed++;
            if (onProgress && ((processed & 7) === 0 || processed === totalEst)) {
              onProgress({
                pct: Math.min(94, Math.round((processed / totalEst) * 94)),
                text: `Генерация тайлов (z${z}): ${processed} / ${totalEst}`
              });
            }

            if (performance.now() - lastYield > 20) {
              await new Promise(r => setTimeout(r, 0));
              lastYield = performance.now();
            }
          }
        }
      }

      onProgress && onProgress({ pct: 96, text: 'Упаковка архива PMTiles v3…' });
      const pmtilesBlob = await builder.finish();
      return {
        pmtilesBlob,
        meta: {
          name: name || item.name || 'Overlay',
          minZoom,
          maxZoom,
          bounds: geom.bounds,
          tileCount: builder.items.length,
          uniqueCount: builder.uniqueCount,
          format,
          fileSize: pmtilesBlob.size
        }
      };
    } finally {
      tileCv.width = 0;
      tileCv.height = 0;
      if (tempObjUrl) URL.revokeObjectURL(tempObjUrl);
      localTileCache.forEach(bmp => { if (bmp && bmp.close) bmp.close(); });
      localTileCache.clear();
    }
  }

  // =========================================================================
  // КОНВЕРТАЦИЯ МНОГОТАЙЛОВОГО KML В PMTILES V3 (ПИРАМИДА СВЕРХУ ВНИЗ)
  // =========================================================================
  async function fetchKmlTileBitmap(url, useProxy, signal) {
    if (!url) return null;
    const httpsUrl = url.replace(/^http:\/\//i, 'https://');

    // 1. Проверяем локальный CacheStorage браузера (wm-tiles-v1)
    if ('caches' in window) {
      try {
        const cache = await caches.open(TILE_CACHE_NAME);
        const hit = (await cache.match(url, { ignoreVary: true })) ||
                    (httpsUrl !== url ? await cache.match(httpsUrl, { ignoreVary: true }) : null);
        if (hit && hit.ok && hit.type !== 'opaque') {
          const b = await hit.blob();
          if (b && b.size > 0) return await createImageBitmap(b);
        }
      } catch (e) {}
    }

    const tryFetchUrl = async (targetUrl) => {
      const ctl = new AbortController();
      const onAb = () => ctl.abort();
      if (signal) signal.addEventListener('abort', onAb, { once: true });
      const tm = setTimeout(() => ctl.abort(), 9000);
      try {
        const resp = await fetch(targetUrl, { mode: 'cors', signal: ctl.signal });
        if (!resp.ok) return null;
        const blob = await resp.blob();
        if (!blob || blob.size === 0) return null;
        return await createImageBitmap(blob);
      } catch (e) {
        if (signal && signal.aborted) throw e;
        return null;
      } finally {
        clearTimeout(tm);
        if (signal) signal.removeEventListener('abort', onAb);
      }
    };

    let bmp = await tryFetchUrl(httpsUrl);
    if (bmp) return bmp;

    if (useProxy) {
      const proxies = [
        'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url),
        'https://allorigins.hexlet.app/raw?url=' + encodeURIComponent(url)
      ];
      for (const pUrl of proxies) {
        if (signal && signal.aborted) throw new Error('cancelled');
        bmp = await tryFetchUrl(pUrl);
        if (bmp) return bmp;
      }
    }
    return null;
  }

  async function convertKmlToPMTiles(kmlItem, opts, onProgress, signal) {
    const { minZoom, maxZoom, mime = 'image/webp', useProxy = true, name } = opts;
    const { tileType, format } = mimeToTileType(mime);
    const tiles = kmlItem.tiles || [];
    const bounds = kmlItem.bounds;
    if (!tiles.length || !bounds) throw new Error('В KML отсутствуют тайлы или границы');

    // Пространственный индекс тайлов KML
    const grid = new Map();
    const step = 0.05;
    const preTiles = tiles.map(t => {
      const s = t.bounds[0][0], w = t.bounds[0][1], n = t.bounds[1][0], e = t.bounds[1][1];
      const obj = { href: t.href, s, w, n, e, rotation: t.rotation || 0 };
      const minX = Math.floor((w + 180) / step);
      const maxX = Math.floor((e + 180) / step);
      const minY = Math.floor((s + 90) / step);
      const maxY = Math.floor((n + 90) / step);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const k = x * 100000 + y;
          let arr = grid.get(k);
          if (!arr) { arr = []; grid.set(k, arr); }
          arr.push(obj);
        }
      }
      return obj;
    });

    const queryKmlTiles = (s, w, n, e) => {
      const minX = Math.floor((w + 180) / step);
      const maxX = Math.floor((e + 180) / step);
      const minY = Math.floor((s + 90) / step);
      const maxY = Math.floor((n + 90) / step);
      const out = [];
      const seen = new Set();
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const arr = grid.get(x * 100000 + y);
          if (!arr) continue;
          for (const t of arr) {
            if (seen.has(t)) continue;
            seen.add(t);
            if (!(t.w > e || t.e < w || t.s > n || t.n < s)) out.push(t);
          }
        }
      }
      return out;
    };

    const builder = new PMTilesStreamBuilder({
      tileType,
      minZoom,
      maxZoom,
      bounds,
      metadataObj: {
        name: name || kmlItem.name || 'KML Map',
        format,
        minzoom: String(minZoom),
        maxzoom: String(maxZoom),
        bounds: `${bounds[0][1].toFixed(6)},${bounds[0][0].toFixed(6)},${bounds[1][1].toFixed(6)},${bounds[1][0].toFixed(6)}`,
        type: 'overlay'
      }
    });

    // LRU-кэш загруженных KML-картинок (чтобы каждый URL скачивался 1 раз)
    const kmlBmpCache = new Map();
    const kmlFailedHrefs = new Set();

    const getKmlBmp = async (href) => {
      if (kmlFailedHrefs.has(href)) return null;
      if (kmlBmpCache.has(href)) {
        const b = kmlBmpCache.get(href);
        kmlBmpCache.delete(href);
        kmlBmpCache.set(href, b);
        return b;
      }
      const bmp = await fetchKmlTileBitmap(href, useProxy, signal);
      if (!bmp) {
        kmlFailedHrefs.add(href);
        return null;
      }
      kmlBmpCache.set(href, bmp);
      if (kmlBmpCache.size > 96) {
        const oldK = kmlBmpCache.keys().next().value;
        const oldB = kmlBmpCache.get(oldK);
        if (oldB && oldB.close) oldB.close();
        kmlBmpCache.delete(oldK);
      }
      return bmp;
    };

    const tileCv = document.createElement('canvas');
    tileCv.width = TILE;
    tileCv.height = TILE;
    const ctx = tileCv.getContext('2d', { willReadFrequently: true });

    const totalEst = Math.max(1, countTilesInRange(bounds, minZoom, maxZoom));
    let doneCount = 0;

    // Храним блобы предыдущего более детального уровня для мгновенного мипмаппинга вниз
    let prevZoomBlobs = new Map(); // "tx_ty" -> Blob

    try {
      // 1. Генерируем верхний (самый детальный) уровень maxZoom напрямую из KML
      {
        const z = maxZoom;
        const maxC = (1 << z) - 1;
        const nw = project3857Px(bounds[1][0], bounds[0][1], z);
        const se = project3857Px(bounds[0][0], bounds[1][1], z);
        const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
        const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
        const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
        const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);

        const tasks = [];
        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            const tileNW = unproject3857Px(tx * TILE, ty * TILE, z);
            const tileSE = unproject3857Px((tx + 1) * TILE, (ty + 1) * TILE, z);
            const hits = queryKmlTiles(tileSE.lat, tileNW.lng, tileNW.lat, tileSE.lng);
            if (hits.length) tasks.push({ tx, ty, hits });
            else doneCount++;
          }
        }

        // Предзагрузка и отрисовка батчами по 4 тайла
        for (let i = 0; i < tasks.length; i += 4) {
          if (signal && signal.aborted) throw new Error('cancelled');
          const batch = tasks.slice(i, i + 4);

          const neededUrls = new Set();
          batch.forEach(t => t.hits.forEach(h => neededUrls.add(h.href)));
          await Promise.all(Array.from(neededUrls).map(u => getKmlBmp(u)));

          for (const task of batch) {
            if (signal && signal.aborted) throw new Error('cancelled');
            ctx.clearRect(0, 0, TILE, TILE);
            for (const kt of task.hits) {
              const bmp = await getKmlBmp(kt.href);
              if (!bmp) continue;
              const p1 = project3857Px(kt.n, kt.w, z);
              const p2 = project3857Px(kt.s, kt.e, z);
              const x = p1.x - task.tx * TILE;
              const y = p1.y - task.ty * TILE;
              const w = Math.max(0.5, p2.x - p1.x);
              const h = Math.max(0.5, p2.y - p1.y);
              if (kt.rotation) {
                ctx.save();
                ctx.translate(x + w / 2, y + h / 2);
                ctx.rotate(-kt.rotation * DEG);
                ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
                ctx.restore();
              } else {
                ctx.drawImage(bmp, x, y, w + 0.3, h + 0.3);
              }
            }

            const outBlob = await canvasToBlobWithCheck(tileCv, mime, 0.9);
            if (outBlob) {
              await builder.addTile(z, task.tx, task.ty, outBlob);
              if (maxZoom > minZoom) {
                prevZoomBlobs.set(`${task.tx}_${task.ty}`, outBlob);
              }
            }
            doneCount++;
          }

          onProgress && onProgress({
            pct: Math.min(82, Math.round((doneCount / totalEst) * 82)),
            text: `Рендер базового уровня z${z}: ${doneCount} / ${totalEst}`
          });
          await new Promise(r => setTimeout(r, 0));
        }
      }

      // Освобождаем кэш исходных KML картинок перед сборкой пирамиды
      kmlBmpCache.forEach(b => { if (b && b.close) b.close(); });
      kmlBmpCache.clear();

      // 2. Быстрый даунсэмплинг пирамиды z = maxZoom - 1 .. minZoom
      for (let z = maxZoom - 1; z >= minZoom; z--) {
        if (signal && signal.aborted) throw new Error('cancelled');
        const nextZoomBlobs = new Map();
        const maxC = (1 << z) - 1;
        const nw = project3857Px(bounds[1][0], bounds[0][1], z);
        const se = project3857Px(bounds[0][0], bounds[1][1], z);
        const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
        const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
        const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
        const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);

        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            if (signal && signal.aborted) throw new Error('cancelled');
            const c00 = prevZoomBlobs.get(`${tx * 2}_${ty * 2}`);
            const c10 = prevZoomBlobs.get(`${tx * 2 + 1}_${ty * 2}`);
            const c01 = prevZoomBlobs.get(`${tx * 2}_${ty * 2 + 1}`);
            const c11 = prevZoomBlobs.get(`${tx * 2 + 1}_${ty * 2 + 1}`);
            if (c00 || c10 || c01 || c11) {
              ctx.clearRect(0, 0, TILE, TILE);
              const half = TILE / 2;
              const drawChild = async (blob, dx, dy) => {
                if (!blob) return;
                const bmp = await createImageBitmap(blob);
                ctx.drawImage(bmp, dx, dy, half, half);
                if (bmp.close) bmp.close();
              };
              await drawChild(c00, 0, 0);
              await drawChild(c10, half, 0);
              await drawChild(c01, 0, half);
              await drawChild(c11, half, half);

              const outBlob = await canvasToBlobWithCheck(tileCv, mime, 0.9);
              if (outBlob) {
                await builder.addTile(z, tx, ty, outBlob);
                if (z > minZoom) nextZoomBlobs.set(`${tx}_${ty}`, outBlob);
              }
            }
            doneCount++;
          }
        }
        prevZoomBlobs.clear();
        prevZoomBlobs = nextZoomBlobs;
        onProgress && onProgress({
          pct: Math.min(94, Math.round((doneCount / totalEst) * 94)),
          text: `Сборка пирамиды z${z}…`
        });
        await new Promise(r => setTimeout(r, 0));
      }

      prevZoomBlobs.clear();
      onProgress && onProgress({ pct: 96, text: 'Упаковка архива PMTiles v3…' });
      const pmtilesBlob = await builder.finish();

      return {
        pmtilesBlob,
        failedTiles: kmlFailedHrefs.size,
        meta: {
          name: name || kmlItem.name || 'KML Map',
          minZoom,
          maxZoom,
          bounds,
          tileCount: builder.items.length,
          uniqueCount: builder.uniqueCount,
          format,
          fileSize: pmtilesBlob.size
        }
      };
    } finally {
      tileCv.width = 0;
      tileCv.height = 0;
      prevZoomBlobs.clear();
      kmlBmpCache.forEach(b => { if (b && b.close) b.close(); });
      kmlBmpCache.clear();
    }
  }

  // =========================================================================
  // UI КОНТРОЛЛЕР 4-Й ВКЛАДКИ (#ov-tab-pane-pmtiles-tools)
  // =========================================================================
  let inited = false;
  let activeSubMode = 'convert'; // 'convert' | 'url'
  let busy = false;
  let activeAbortCtl = null;

  let pickedSqliteFile = null;
  let pickedKmlFileObj = null; // parsed KML
  let inspectedRemoteData = null;

  function setBusyState(isBusy) {
    busy = isBusy;
    const submitBtn = $('ov-btn-submit');
    if (submitBtn) submitBtn.disabled = isBusy;
    const cancelBtn = $('ov-btn-cancel');
    if (cancelBtn) cancelBtn.disabled = isBusy;
  }

  function updateOpacityDisplay(rangeId, valId) {
    const r = $(rangeId);
    const v = $(valId);
    if (r && v) v.textContent = r.value + '%';
  }

  function syncRoleOpts(kindSelId, opacityWrapId, blendWrapId) {
    const sel = $(kindSelId);
    const isOv = !sel || sel.value === 'overlay';
    if ($(opacityWrapId)) $(opacityWrapId).hidden = !isOv;
    if ($(blendWrapId)) $(blendWrapId).hidden = !isOv;
  }

  function syncSubmitButton() {
    const btn = $('ov-btn-submit');
    if (!btn) return;
    if (activeSubMode === 'url') {
      btn.textContent = '🔗 Подключить по ссылке';
    } else {
      btn.textContent = '🔄 Конвертировать';
    }
    btn.disabled = busy;
  }

  function getSelectedPlacedOverlay() {
    const sel = $('pmt-overlay-select');
    if (!sel || !sel.value || !WM.imageOverlay || !WM.imageOverlay.getOverlay) return null;
    return WM.imageOverlay.getOverlay(sel.value) || null;
  }

  function getSelectedKmlSource() {
    if (pickedKmlFileObj) return pickedKmlFileObj;
    const sel = $('pmt-kml-existing-select');
    if (sel && sel.value && WM.imageOverlay && WM.imageOverlay.getOverlay) {
      return WM.imageOverlay.getOverlay(sel.value) || null;
    }
    return null;
  }

  function updateTileEstimateUI() {
    const src = $('pmt-conv-source')?.value || 'sqlite';
    const estEl = $('pmt-tile-estimate');
    const warnEl = $('pmt-conv-warn');
    if (!estEl) return;

    let bounds = null;
    if (src === 'overlay_image') {
      const ov = getSelectedPlacedOverlay();
      if (ov) bounds = getPlacedOverlayGeometry(ov).bounds;
    } else if (src === 'kml') {
      const kml = getSelectedKmlSource();
      if (kml) bounds = kml.bounds;
    }

    if (!bounds) {
      estEl.textContent = '';
      if (warnEl) warnEl.hidden = true;
      return;
    }

    const minZ = clamp(parseInt($('pmt-min-zoom')?.value || '11', 10) || 11, 1, 19);
    let maxZ = clamp(parseInt($('pmt-max-zoom')?.value || '15', 10) || 15, 1, 19);
    if (maxZ < minZ) maxZ = minZ;

    const cnt = countTilesInRange(bounds, minZ, maxZ);
    estEl.textContent = `📊 Ориентировочно тайлов: ~${cnt.toLocaleString('ru-RU')} шт. (z${minZ}–z${maxZ})`;

    if (warnEl) {
      if (cnt > 8000) {
        warnEl.textContent = `⚠️ Очень много тайлов (${cnt.toLocaleString('ru-RU')}). Снизьте макс. зум, чтобы браузер не завис и не исчерпал память.`;
        warnEl.hidden = false;
      } else if (cnt > 2500) {
        warnEl.textContent = `ℹ️ Тайлов: ${cnt.toLocaleString('ru-RU')} — конвертация может занять 15–60 секунд.`;
        warnEl.hidden = false;
      } else {
        warnEl.hidden = true;
      }
    }
  }

  function populatePlacedOverlaysSelect() {
    const sel = $('pmt-overlay-select');
    const infoEl = $('pmt-overlay-info');
    if (!sel || !WM.imageOverlay || !WM.imageOverlay.getAllOverlays) return;

    const list = WM.imageOverlay.getAllOverlays().filter(it => !it.isMultiTile);
    const prevVal = sel.value;
    sel.innerHTML = '';

    if (!list.length) {
      sel.innerHTML = '<option value="">— Нет размещённых картинок на карте —</option>';
      if (infoEl) infoEl.hidden = true;
      return;
    }

    list.forEach(it => {
      const opt = document.createElement('option');
      opt.value = it.id;
      const prefix = it.isTiledImage ? '🧩 ' : '🖼️ ';
      opt.textContent = `${prefix}${it.name || 'Карта'} (${Math.round(it.widthMeters)}×${Math.round(it.heightMeters)} м)`;
      sel.appendChild(opt);
    });

    if (prevVal && list.some(x => x.id === prevVal)) sel.value = prevVal;
    onPlacedOverlayChanged();
  }

  function onPlacedOverlayChanged() {
    const item = getSelectedPlacedOverlay();
    const infoEl = $('pmt-overlay-info');
    if (!item) {
      if (infoEl) infoEl.hidden = true;
      updateTileEstimateUI();
      return;
    }

    const geom = getPlacedOverlayGeometry(item);
    const estPx = item.origWidth || 2048;
    const rng = estimateZoomRangeForBounds(geom.bounds, estPx);

    if ($('pmt-min-zoom')) $('pmt-min-zoom').value = rng.minZoom;
    if ($('pmt-max-zoom')) $('pmt-max-zoom').value = rng.maxZoom;

    const nameInp = $('ov-input-name');
    if (nameInp && !nameInp.value.trim()) {
      nameInp.value = item.name || 'Карта';
    }

    if (infoEl) {
      const b = geom.bounds;
      infoEl.innerHTML =
        `📐 ${Math.round(item.widthMeters)}×${Math.round(item.heightMeters)} м · Поворот: ${Math.round(item.rotation || 0)}°<br>` +
        `📍 Область: ${b[0][0].toFixed(4)}..${b[1][0].toFixed(4)}, ${b[0][1].toFixed(4)}..${b[1][1].toFixed(4)}`;
      infoEl.hidden = false;
    }
    updateTileEstimateUI();
  }

  function populateExistingKmlSelect() {
    const sel = $('pmt-kml-existing-select');
    if (!sel || !WM.imageOverlay || !WM.imageOverlay.getKmlOverlays) return;

    const list = WM.imageOverlay.getKmlOverlays();
    const prev = sel.value;
    sel.innerHTML = '';

    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = list.length ? '— Выберите KML-слой с карты —' : '— На карте нет KML-слоёв —';
    sel.appendChild(defOpt);

    list.forEach(it => {
      const opt = document.createElement('option');
      opt.value = it.id;
      opt.textContent = `📜 ${it.name} (${it.tiles ? it.tiles.length : 0} тайлов)`;
      sel.appendChild(opt);
    });

    if (prev && list.some(x => x.id === prev)) sel.value = prev;
    else if (!pickedKmlFileObj && list.length === 1) sel.value = list[0].id;
    onKmlSourceChanged();
  }

  function onKmlSourceChanged() {
    const kml = getSelectedKmlSource();
    const infoEl = $('pmt-kml-info');
    if (!kml) {
      if (infoEl) infoEl.hidden = true;
      updateTileEstimateUI();
      return;
    }

    const rng = estimateZoomRangeForBounds(kml.bounds, Math.sqrt(kml.tiles.length) * 256);
    if ($('pmt-min-zoom')) $('pmt-min-zoom').value = rng.minZoom;
    if ($('pmt-max-zoom')) $('pmt-max-zoom').value = Math.min(17, Math.max(rng.maxZoom, rng.minZoom + 2));

    const nameInp = $('ov-input-name');
    if (nameInp && !nameInp.value.trim()) {
      nameInp.value = kml.name || 'KML Map';
    }

    if (infoEl) {
      const b = kml.bounds;
      infoEl.innerHTML =
        `🌐 Тайлов KML: <b>${kml.tiles.length}</b> шт.<br>` +
        `📍 Область: ${b[0][0].toFixed(4)}..${b[1][0].toFixed(4)}, ${b[0][1].toFixed(4)}..${b[1][1].toFixed(4)}`;
      infoEl.hidden = false;
    }
    updateTileEstimateUI();
  }

  function syncConverterSourcePane() {
    const src = $('pmt-conv-source')?.value || 'sqlite';
    if ($('pmt-src-pane-sqlite')) $('pmt-src-pane-sqlite').hidden = (src !== 'sqlite');
    if ($('pmt-src-pane-overlay-image')) $('pmt-src-pane-overlay-image').hidden = (src !== 'overlay_image');
    if ($('pmt-src-pane-kml')) $('pmt-src-pane-kml').hidden = (src !== 'kml');
    if ($('pmt-render-opts-wrap')) $('pmt-render-opts-wrap').hidden = (src === 'sqlite');
    if ($('pmt-conv-warn')) $('pmt-conv-warn').hidden = true;

    if (src === 'overlay_image') populatePlacedOverlaysSelect();
    else if (src === 'kml') populateExistingKmlSelect();
    updateTileEstimateUI();
  }

  function switchSubMode(mode) {
    activeSubMode = mode;
    document.querySelectorAll('#pmt-mode-tabs .pmt-mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.pmtMode === mode);
    });
    if ($('pmt-pane-convert')) $('pmt-pane-convert').hidden = (mode !== 'convert');
    if ($('pmt-pane-url')) $('pmt-pane-url').hidden = (mode !== 'url');
    syncSubmitButton();
  }

  function clearUrlInspect() {
    if (inspectedRemoteData && inspectedRemoteData.reader && inspectedRemoteData.reader.close) {
      inspectedRemoteData.reader.close();
    }
    inspectedRemoteData = null;
    if ($('pmt-url-meta')) $('pmt-url-meta').hidden = true;
    if ($('pmt-url-warn')) $('pmt-url-warn').hidden = true;
  }

  function reset() {
    if (activeAbortCtl) {
      activeAbortCtl.abort();
      activeAbortCtl = null;
    }
    setBusyState(false);

    pickedSqliteFile = null;
    pickedKmlFileObj = null;
    clearUrlInspect();

    if ($('pmt-sqlite-file')) $('pmt-sqlite-file').value = '';
    if ($('pmt-sqlite-clear')) $('pmt-sqlite-clear').hidden = true;
    if ($('pmt-sqlite-info')) $('pmt-sqlite-info').hidden = true;
    if ($('pmt-sqlite-scheme-wrap')) $('pmt-sqlite-scheme-wrap').hidden = true;

    if ($('pmt-kml-file-input')) $('pmt-kml-file-input').value = '';
    if ($('pmt-kml-file-clear')) $('pmt-kml-file-clear').hidden = true;
    if ($('pmt-kml-info')) $('pmt-kml-info').hidden = true;

    if ($('pmt-conv-warn')) $('pmt-conv-warn').hidden = true;
    if ($('pmt-conv-progress-wrap')) $('pmt-conv-progress-wrap').hidden = true;
    if ($('pmt-conv-progress-bar')) $('pmt-conv-progress-bar').style.width = '0%';

    if ($('pmt-url-input')) $('pmt-url-input').value = '';
    if ($('pmt-btn-clear-url')) $('pmt-btn-clear-url').hidden = true;

    if ($('pmt-out-download')) $('pmt-out-download').checked = true;
    if ($('pmt-out-add-map')) $('pmt-out-add-map').checked = true;
    if ($('pmt-conv-map-opts')) $('pmt-conv-map-opts').hidden = false;
    if ($('pmt-conv-kind')) $('pmt-conv-kind').value = 'overlay';
    if ($('pmt-conv-opacity')) $('pmt-conv-opacity').value = 85;
    updateOpacityDisplay('pmt-conv-opacity', 'pmt-conv-opacity-val');
    syncRoleOpts('pmt-conv-kind', 'pmt-conv-opacity-wrap', 'pmt-conv-blend-wrap');
    if ($('pmt-conv-blend')) $('pmt-conv-blend').value = 'normal';

    if ($('pmt-url-kind')) $('pmt-url-kind').value = 'overlay';
    if ($('pmt-url-opacity')) $('pmt-url-opacity').value = 85;
    updateOpacityDisplay('pmt-url-opacity', 'pmt-url-opacity-val');
    syncRoleOpts('pmt-url-kind', 'pmt-url-opacity-wrap', 'pmt-url-blend-wrap');
    if ($('pmt-url-blend')) $('pmt-url-blend').value = 'normal';

    switchSubMode('convert');
    if ($('pmt-conv-source')) $('pmt-conv-source').value = 'sqlite';
    syncConverterSourcePane();
  }

  function initUIOnce() {
    if (inited) return;
    inited = true;
    ensureStyles();
    $('pmt-btn-open-url-manager')?.addEventListener('click', () => {
      openUrlManager();
    });
    updateUrlHistoryBadge();

    document.querySelectorAll('#pmt-mode-tabs .pmt-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (busy) return;
        switchSubMode(btn.dataset.pmtMode || 'convert');
      });
    });

    $('pmt-conv-source')?.addEventListener('change', syncConverterSourcePane);

    // 1. SQLite picker
    $('pmt-btn-pick-sqlite')?.addEventListener('click', () => $('pmt-sqlite-file')?.click());
    $('pmt-sqlite-file')?.addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (!f) return;
      pickedSqliteFile = f;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if ($('pmt-sqlite-clear')) $('pmt-sqlite-clear').hidden = false;
      if ($('pmt-sqlite-scheme-wrap')) $('pmt-sqlite-scheme-wrap').hidden = (ext === 'mbtiles');
      if ($('pmt-sqlite-info')) {
        $('pmt-sqlite-info').innerHTML = `📦 <b>${esc(f.name)}</b> · ${formatBytes(f.size)}`;
        $('pmt-sqlite-info').hidden = false;
      }
      const nameInp = $('ov-input-name');
      if (nameInp && !nameInp.value.trim()) {
        nameInp.value = f.name.replace(/\.[^/.]+$/, '');
      }
    });
    $('pmt-sqlite-clear')?.addEventListener('click', () => {
      pickedSqliteFile = null;
      if ($('pmt-sqlite-file')) $('pmt-sqlite-file').value = '';
      if ($('pmt-sqlite-clear')) $('pmt-sqlite-clear').hidden = true;
      if ($('pmt-sqlite-info')) $('pmt-sqlite-info').hidden = true;
      if ($('pmt-sqlite-scheme-wrap')) $('pmt-sqlite-scheme-wrap').hidden = true;
    });

    // 2. Размещённая картинка
    $('pmt-overlay-refresh')?.addEventListener('click', populatePlacedOverlaysSelect);
    $('pmt-overlay-select')?.addEventListener('change', onPlacedOverlayChanged);

    // 3. KML (существующий или файл)
    $('pmt-kml-existing-select')?.addEventListener('change', () => {
      if ($('pmt-kml-existing-select').value) {
        pickedKmlFileObj = null;
        if ($('pmt-kml-file-input')) $('pmt-kml-file-input').value = '';
        if ($('pmt-kml-file-clear')) $('pmt-kml-file-clear').hidden = true;
      }
      onKmlSourceChanged();
    });
    $('pmt-btn-pick-kml')?.addEventListener('click', () => $('pmt-kml-file-input')?.click());
    $('pmt-kml-file-input')?.addEventListener('change', async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const text = await f.text();
        const parsed = WM.imageOverlay.parseKmlGroundOverlay(text);
        if (!parsed || !parsed.isMultiTile) {
          alert('Выбранный файл не является многотайловым KML (GroundOverlay). Если это одиночная картинка — используйте пункт «Картинка с карты».');
          e.target.value = '';
          return;
        }
        pickedKmlFileObj = {
          name: parsed.name || f.name.replace(/\.[^/.]+$/, ''),
          tiles: parsed.tiles,
          bounds: parsed.bounds
        };
        if ($('pmt-kml-existing-select')) $('pmt-kml-existing-select').value = '';
        if ($('pmt-kml-file-clear')) $('pmt-kml-file-clear').hidden = false;
        onKmlSourceChanged();
      } catch (err) {
        alert('Ошибка чтения KML: ' + (err.message || err));
      }
    });
    $('pmt-kml-file-clear')?.addEventListener('click', () => {
      pickedKmlFileObj = null;
      if ($('pmt-kml-file-input')) $('pmt-kml-file-input').value = '';
      if ($('pmt-kml-file-clear')) $('pmt-kml-file-clear').hidden = true;
      onKmlSourceChanged();
    });

    // 4. Параметры зума и вывода
    $('pmt-min-zoom')?.addEventListener('change', updateTileEstimateUI);
    $('pmt-max-zoom')?.addEventListener('change', updateTileEstimateUI);

    $('pmt-out-add-map')?.addEventListener('change', e => {
      if ($('pmt-conv-map-opts')) $('pmt-conv-map-opts').hidden = !e.target.checked;
    });
    $('pmt-conv-kind')?.addEventListener('change', () => syncRoleOpts('pmt-conv-kind', 'pmt-conv-opacity-wrap', 'pmt-conv-blend-wrap'));
    $('pmt-conv-opacity')?.addEventListener('input', () => updateOpacityDisplay('pmt-conv-opacity', 'pmt-conv-opacity-val'));

    $('pmt-conv-cancel-btn')?.addEventListener('click', () => {
      if (activeAbortCtl) activeAbortCtl.abort();
    });

    // 5. Вкладка URL
    const urlInp = $('pmt-url-input');
    urlInp?.addEventListener('input', () => {
      clearUrlInspect();
      if ($('pmt-btn-clear-url')) $('pmt-btn-clear-url').hidden = !urlInp.value.trim();
    });
    urlInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        checkRemoteUrlUI();
      }
    });
    $('pmt-btn-clear-url')?.addEventListener('click', () => {
      if (urlInp) urlInp.value = '';
      if ($('pmt-btn-clear-url')) $('pmt-btn-clear-url').hidden = true;
      clearUrlInspect();
    });
    $('pmt-btn-paste-url')?.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text && urlInp) {
          urlInp.value = text.trim();
          if ($('pmt-btn-clear-url')) $('pmt-btn-clear-url').hidden = !urlInp.value;
          clearUrlInspect();
        }
      } catch (e) {
        WM.ui?.showToast?.('Вставьте ссылку вручную в поле ввода');
        urlInp?.focus();
      }
    });
    $('pmt-btn-check-url')?.addEventListener('click', () => checkRemoteUrlUI());
    $('pmt-url-kind')?.addEventListener('change', () => syncRoleOpts('pmt-url-kind', 'pmt-url-opacity-wrap', 'pmt-url-blend-wrap'));
    $('pmt-url-opacity')?.addEventListener('input', () => updateOpacityDisplay('pmt-url-opacity', 'pmt-url-opacity-val'));
  }

  async function checkRemoteUrlUI() {
    const url = ($('pmt-url-input')?.value || '').trim();
    const warnEl = $('pmt-url-warn');
    const metaEl = $('pmt-url-meta');
    const btn = $('pmt-btn-check-url');

    if (warnEl) warnEl.hidden = true;
    if (metaEl) metaEl.hidden = true;

    if (!url) {
      if (warnEl) { warnEl.textContent = '⚠️ Укажите ссылку на файл .pmtiles'; warnEl.hidden = false; }
      return null;
    }

    clearUrlInspect();
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Чтение заголовка по HTTP Range…'; }

    try {
      const data = await WM.offlineArchives.inspectRemoteUrl(url);
      inspectedRemoteData = data;

      const nameInp = $('ov-input-name');
      if (nameInp && !nameInp.value.trim() && data.name) {
        nameInp.value = data.name;
      }

      if (metaEl) {
        const b = data.bounds;
        const bStr = b ? `${b[0][0].toFixed(3)}..${b[1][0].toFixed(3)}, ${b[0][1].toFixed(3)}..${b[1][1].toFixed(3)}` : 'не указаны';
        const sizeStr = data.fileSize ? ` · ${formatBytes(data.fileSize)}` : '';
        metaEl.innerHTML =
          `✅ <b>PMTiles v3 доступен по сети</b> · ${esc((data.format || 'png').toUpperCase())}${sizeStr}<br>` +
          `🔍 Зумы: <b>z${data.minZoom}–z${data.maxZoom}</b> · Область: ${bStr}` +
          (data.isVector ? '<br><span style="color:#ef4444;">⚠️ Векторный формат MVT/PBF пока не поддерживается как растр.</span>' : '');
        metaEl.hidden = false;
      }
      return data;
    } catch (err) {
      if (warnEl) {
        warnEl.textContent = '⚠️ Не удалось открыть PMTiles по ссылке: ' + (err.message || err) +
          '. Проверьте адрес, CORS-заголовки сервера и поддержку HTTP Range (206).';
        warnEl.hidden = false;
      }
      return null;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '🔍 Проверить ссылку и прочитать заголовок'; }
    }
  }

  async function handleSubmit({ nameInput, modal, resetModal }) {
    if (busy) return;

    // -----------------------------------------------------------------------
    // РЕЖИМ Б: ПОДКЛЮЧЕНИЕ PMTILES ПО URL
    // -----------------------------------------------------------------------
    if (activeSubMode === 'url') {
      const url = ($('pmt-url-input')?.value || '').trim();
      if (!url) {
        alert('Введите прямую ссылку на .pmtiles файл');
        return;
      }

      let data = inspectedRemoteData;
      if (!data || data.remoteUrl !== url) {
        setBusyState(true);
        data = await checkRemoteUrlUI();
        setBusyState(false);
        if (!data) return;
      }
      if (data.isVector) {
        alert('Архив содержит векторные тайлы (MVT/PBF). Сейчас поддерживаются растровые карты (PNG, JPG, WebP).');
        return;
      }

      setBusyState(true);
      try {
        const added = await WM.offlineArchives.commitImport(data, {
          name: (nameInput?.value.trim()) || data.name || 'PMTiles (URL)',
          kind: $('pmt-url-kind')?.value || 'overlay',
          opacity: parseInt($('pmt-url-opacity')?.value || '85', 10),
          blendMode: $('pmt-url-blend')?.value || 'normal'
        });
        inspectedRemoteData = null; // reader передан в слой
        modal.classList.remove('open');
        resetModal();
        WM.ui?.showToast?.(`🌐 PMTiles «${added.name}» подключён по ссылке!`);
      } catch (err) {
        alert('Ошибка подключения PMTiles: ' + (err.message || err));
      } finally {
        setBusyState(false);
      }
      return;
    }

    // -----------------------------------------------------------------------
    // РЕЖИМ А: КОНВЕРТАЦИЯ В PMTILES
    // -----------------------------------------------------------------------
    const wantDownload = !!$('pmt-out-download')?.checked;
    const wantAddMap = !!$('pmt-out-add-map')?.checked;
    if (!wantDownload && !wantAddMap) {
      alert('Выберите хотя бы одно действие: скачать .pmtiles или добавить карту.');
      return;
    }

    const src = $('pmt-conv-source')?.value || 'sqlite';
    const customName = (nameInput?.value.trim()) || '';
    const progWrap = $('pmt-conv-progress-wrap');
    const progBar = $('pmt-conv-progress-bar');
    const progStatus = $('pmt-conv-progress-status');

    const updateProg = (pct, text) => {
      if (progWrap) progWrap.hidden = false;
      if (progBar) progBar.style.width = `${clamp(pct || 0, 0, 100)}%`;
      if (progStatus) progStatus.textContent = text || '';
    };

    activeAbortCtl = new AbortController();
    setBusyState(true);

    try {
      let result = null;
      let baseFilename = customName || 'map';

      if (src === 'sqlite') {
        if (!pickedSqliteFile) {
          alert('Выберите входящий файл .mbtiles или .sqlitedb');
          return;
        }
        baseFilename = customName || pickedSqliteFile.name.replace(/\.[^/.]+$/, '');
        updateProg(2, 'Инициализация SQLite…');
        result = await WM.offlineArchives.convertSqliteToPMTiles(pickedSqliteFile, {
          zoomScheme: $('pmt-sqlite-zoom-scheme')?.value || 'auto',
          signal: activeAbortCtl.signal,
          onProgress: p => {
            const pct = p.phase === 'pack' ? 95 : (p.total ? Math.round((p.done / p.total) * 92) : 5);
            updateProg(pct, p.message);
          }
        });
      } else if (src === 'overlay_image') {
        const item = getSelectedPlacedOverlay();
        if (!item) {
          alert('Выберите картинку, размещённую на карте');
          return;
        }
        const minZoom = clamp(parseInt($('pmt-min-zoom')?.value || '11', 10) || 11, 1, 19);
        const maxZoom = clamp(parseInt($('pmt-max-zoom')?.value || '15', 10) || 15, minZoom, 19);
        const geom = getPlacedOverlayGeometry(item);
        const cnt = countTilesInRange(geom.bounds, minZoom, maxZoom);

        if (cnt > 12000 && !confirm(`Будет сгенерировано ~${cnt.toLocaleString('ru-RU')} тайлов. Это может занять много времени и памяти. Продолжить?`)) {
          return;
        }

        const mime = $('pmt-tile-format')?.value || 'image/webp';
        baseFilename = customName || item.name || 'overlay';
        updateProg(2, 'Подготовка изображения…');

        result = await convertPlacedImageToPMTiles(
          item,
          { minZoom, maxZoom, mime, name: baseFilename },
          p => updateProg(p.pct, p.text),
          activeAbortCtl.signal
        );
      } else if (src === 'kml') {
        const kml = getSelectedKmlSource();
        if (!kml) {
          alert('Выберите KML-слой с карты или загрузите .kml файл');
          return;
        }
        const minZoom = clamp(parseInt($('pmt-min-zoom')?.value || '11', 10) || 11, 1, 19);
        const maxZoom = clamp(parseInt($('pmt-max-zoom')?.value || '15', 10) || 15, minZoom, 19);
        const cnt = countTilesInRange(kml.bounds, minZoom, maxZoom);
        if (cnt > 12000 && !confirm(`Будет сгенерировано ~${cnt.toLocaleString('ru-RU')} тайлов. Продолжить?`)) {
          return;
        }

        const mime = $('pmt-tile-format')?.value || 'image/webp';
        const useProxy = $('pmt-kml-use-proxy') ? $('pmt-kml-use-proxy').checked : true;
        baseFilename = customName || kml.name || 'kml-map';
        updateProg(2, 'Загрузка тайлов KML…');

        result = await convertKmlToPMTiles(
          kml,
          { minZoom, maxZoom, mime, useProxy, name: baseFilename },
          p => updateProg(p.pct, p.text),
          activeAbortCtl.signal
        );
      }

      if (!result || !result.pmtilesBlob) {
        throw new Error('Не удалось сформировать файл PMTiles');
      }

      const safeFileBase = (baseFilename || 'map').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'map';

      if (wantDownload) {
        updateProg(98, 'Сохранение файла .pmtiles…');
        downloadBlob(result.pmtilesBlob, `${safeFileBase}.pmtiles`);
      }

      if (wantAddMap) {
        updateProg(99, 'Подключение карты в приложение…');
        const pmFile = new File([result.pmtilesBlob], `${safeFileBase}.pmtiles`, {
          type: 'application/octet-stream'
        });
        const inspectData = await WM.offlineArchives.inspectWebFile(pmFile, null);
        inspectData.name = customName || baseFilename;
        await WM.offlineArchives.commitImport(inspectData, {
          name: customName || baseFilename,
          kind: $('pmt-conv-kind')?.value || 'overlay',
          opacity: parseInt($('pmt-conv-opacity')?.value || '85', 10),
          blendMode: $('pmt-conv-blend')?.value || 'normal'
        });
      }

      const meta = result.meta || {};
      const warnFail = result.failedTiles
        ? ` (не загрузилось тайлов KML: ${result.failedTiles})`
        : '';
      WM.ui?.showToast?.(
        `✅ PMTiles готов: ${meta.tileCount || 0} тайлов · ${formatBytes(result.pmtilesBlob.size)}${warnFail}`,
        3200
      );

      modal.classList.remove('open');
      resetModal();
    } catch (err) {
      if (err && err.message === 'cancelled') {
        WM.ui?.showToast?.('⏹️ Конвертация отменена');
      } else {
        alert('Ошибка конвертации в PMTiles: ' + (err && err.message ? err.message : err));
      }
    } finally {
      activeAbortCtl = null;
      setBusyState(false);
      if (progWrap) progWrap.hidden = true;
      if (progBar) progBar.style.width = '0%';
    }
  }

  // Автосоздание разметки 4-й вкладки в #modal-add-overlay, если её ещё нет в HTML
  function ensureTabDom() {
    const tabsWrap = $('ov-import-tabs');
    const archivePane = $('ov-tab-pane-offline-archive');
    if (!tabsWrap || !archivePane) return;

    if (!tabsWrap.querySelector('[data-ov-tab="pmtiles-tools"]')) {
      const tabBtn = document.createElement('button');
      tabBtn.type = 'button';
      tabBtn.className = 'ov-import-tab';
      tabBtn.dataset.ovTab = 'pmtiles-tools';
      tabBtn.setAttribute('role', 'tab');
      tabBtn.setAttribute('aria-selected', 'false');
      tabBtn.textContent = '🔄 Конвертер / URL';
      tabsWrap.appendChild(tabBtn);
    }

    if (!$('ov-tab-pane-pmtiles-tools')) {
      const pane = document.createElement('div');
      pane.id = 'ov-tab-pane-pmtiles-tools';
      pane.hidden = true;
      pane.innerHTML = `
        <div id="pmt-mode-tabs" class="pmt-mode-tabs">
          <button type="button" class="pmt-mode-btn active" data-pmt-mode="convert">🔄 Конвертер в PMTiles</button>
          <button type="button" class="pmt-mode-btn" data-pmt-mode="url">🔗 Читать по URL</button>
        </div>
        <button type="button" id="pmt-btn-open-url-manager" class="btn btn-secondary pmt-open-url-mgr-btn">
          <span>📋 Менеджер сохранённых URL PMTiles</span>
          <span id="pmt-url-history-count" class="pmt-url-count-badge">0</span>
        </button>

        <div id="pmt-pane-convert">
          <div class="form-group" style="margin-bottom:10px;">
            <label for="pmt-conv-source">Источник данных:</label>
            <select id="pmt-conv-source" class="form-control">
              <option value="sqlite">🗄️ Файл .mbtiles / .sqlitedb</option>
              <option value="overlay_image">🖼️ Картинка с карты (с привязкой)</option>
              <option value="kml">📜 Многотайловый KML</option>
            </select>
          </div>

          <div id="pmt-src-pane-sqlite" class="pmt-src-card">
            <div style="display:flex; gap:6px; align-items:center;">
              <button type="button" id="pmt-btn-pick-sqlite" class="btn btn-secondary" style="flex:1;">📂 Выбрать .mbtiles / .sqlitedb</button>
              <button type="button" id="pmt-sqlite-clear" class="btn btn-secondary" hidden title="Очистить">✕</button>
              <input type="file" id="pmt-sqlite-file" accept=".mbtiles,.sqlitedb,.sqlite,.db" hidden>
            </div>
            <div id="pmt-sqlite-info" class="ov-offline-meta" hidden style="margin-top:8px;"></div>
            <div id="pmt-sqlite-scheme-wrap" hidden style="margin-top:8px;">
              <label for="pmt-sqlite-zoom-scheme" style="font-size:12px;">Схема нумерации зумов (.sqlitedb):</label>
              <select id="pmt-sqlite-zoom-scheme" class="form-control">
                <option value="auto">Автоопределение</option>
                <option value="xyz">Стандартная (XYZ / OSM)</option>
                <option value="rmaps">RMaps / BigPlanet (17 - z)</option>
              </select>
            </div>
          </div>

          <div id="pmt-src-pane-overlay-image" class="pmt-src-card" hidden>
            <div style="display:flex; gap:6px; align-items:center;">
              <select id="pmt-overlay-select" class="form-control" style="flex:1;"></select>
              <button type="button" id="pmt-overlay-refresh" class="btn btn-secondary" title="Обновить список">🔄</button>
            </div>
            <div id="pmt-overlay-info" class="ov-offline-meta" hidden style="margin-top:8px;"></div>
          </div>

          <div id="pmt-src-pane-kml" class="pmt-src-card" hidden>
            <select id="pmt-kml-existing-select" class="form-control" style="margin-bottom:8px;"></select>
            <div style="display:flex; gap:6px; align-items:center;">
              <button type="button" id="pmt-btn-pick-kml" class="btn btn-secondary" style="flex:1;">📂 Или загрузить .kml файл</button>
              <button type="button" id="pmt-kml-file-clear" class="btn btn-secondary" hidden title="Сбросить файл">✕</button>
              <input type="file" id="pmt-kml-file-input" accept=".kml" hidden>
            </div>
            <label style="display:flex; align-items:center; gap:6px; margin-top:8px; font-size:12px; cursor:pointer;">
              <input type="checkbox" id="pmt-kml-use-proxy" checked>
              <span>Использовать CORS-прокси при скачивании тайлов KML</span>
            </label>
            <div id="pmt-kml-info" class="ov-offline-meta" hidden style="margin-top:8px;"></div>
          </div>

          <div id="pmt-render-opts-wrap" style="margin-top:10px;" hidden>
            <div style="display:grid; grid-template-columns:1fr 1fr 1.2fr; gap:6px;">
              <div>
                <label for="pmt-min-zoom" style="font-size:11.5px;">Мин. зум:</label>
                <input type="number" id="pmt-min-zoom" class="form-control" min="1" max="19" value="11">
              </div>
              <div>
                <label for="pmt-max-zoom" style="font-size:11.5px;">Макс. зум:</label>
                <input type="number" id="pmt-max-zoom" class="form-control" min="1" max="19" value="15">
              </div>
              <div>
                <label for="pmt-tile-format" style="font-size:11.5px;">Формат тайлов:</label>
                <select id="pmt-tile-format" class="form-control">
                  <option value="image/webp">WebP (меньше вес)</option>
                  <option value="image/png">PNG (без потерь)</option>
                  <option value="image/jpeg">JPEG (без прозр.)</option>
                </select>
              </div>
            </div>
            <div id="pmt-tile-estimate" style="font-size:11.5px; color:var(--text-muted); margin-top:6px;"></div>
          </div>

          <div id="pmt-conv-warn" class="ov-offline-warn" hidden style="margin-top:8px;"></div>

          <div class="pmt-src-card" style="margin-top:10px;">
            <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer; margin-bottom:6px;">
              <input type="checkbox" id="pmt-out-download" checked>
              <span>💾 Скачать готовый файл .pmtiles</span>
            </label>
            <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer;">
              <input type="checkbox" id="pmt-out-add-map" checked>
              <span>🗺️ Сразу подключить карту в приложение</span>
            </label>
            <div id="pmt-conv-map-opts" style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border);">
              <div class="form-group" style="margin-bottom:6px;">
                <label for="pmt-conv-kind" style="font-size:12px;">Режим карты:</label>
                <select id="pmt-conv-kind" class="form-control">
                  <option value="overlay">Слой поверх карты</option>
                  <option value="base">Базовая подложка</option>
                </select>
              </div>
              <div id="pmt-conv-opacity-wrap" style="margin-bottom:6px;">
                <label for="pmt-conv-opacity" style="font-size:12px;">Прозрачность: <b id="pmt-conv-opacity-val">85%</b></label>
                <input type="range" id="pmt-conv-opacity" min="10" max="100" value="85" style="width:100%;">
              </div>
              <div id="pmt-conv-blend-wrap">
                <label for="pmt-conv-blend" style="font-size:12px;">Наложение:</label>
                <select id="pmt-conv-blend" class="form-control">
                  <option value="normal">Обычное</option>
                  <option value="multiply">Умножение (multiply)</option>
                  <option value="screen">Осветление (screen)</option>
                  <option value="overlay">Перекрытие (overlay)</option>
                </select>
              </div>
            </div>
          </div>

          <div id="pmt-conv-progress-wrap" class="precache-progress-wrap" hidden style="margin-top:10px;">
            <div class="precache-progress-track">
              <div id="pmt-conv-progress-bar" class="precache-progress-bar" style="width:0%;"></div>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:4px;">
              <div id="pmt-conv-progress-status" class="precache-progress-status" style="margin:0;">Подготовка…</div>
              <button type="button" id="pmt-conv-cancel-btn" class="btn btn-secondary" style="padding:3px 8px; font-size:11px;">Отмена</button>
            </div>
          </div>
        </div>

        <div id="pmt-pane-url" hidden>
          <div class="guide-tip" style="margin-bottom:8px;">
            <div class="guide-tip-title">🌐 Потоковое чтение PMTiles v3 по HTTP Range</div>
            <p style="margin:0; font-size:11.5px; line-height:1.4;">
              Укажите прямую ссылку на выложенный <b>.pmtiles</b> файл. Сервер должен отдавать CORS-заголовки и поддерживать частичные запросы (HTTP 206 Range).
            </p>
          </div>

          <div style="display:flex; gap:6px; align-items:center; margin-bottom:8px;">
            <input type="url" id="pmt-url-input" class="form-control" placeholder="https://example.com/map.pmtiles" style="flex:1;">
            <button type="button" id="pmt-btn-paste-url" class="btn btn-secondary" title="Вставить из буфера">📋</button>
            <button type="button" id="pmt-btn-clear-url" class="btn btn-secondary" hidden title="Очистить">✕</button>
          </div>

          <button type="button" id="pmt-btn-check-url" class="btn btn-secondary" style="width:100%; margin-bottom:8px;">🔍 Проверить ссылку и прочитать заголовок</button>

          <div id="pmt-url-meta" class="ov-offline-meta" hidden style="margin-bottom:8px;"></div>
          <div id="pmt-url-warn" class="ov-offline-warn" hidden style="margin-bottom:8px;"></div>

          <div class="pmt-src-card">
            <div class="form-group" style="margin-bottom:6px;">
              <label for="pmt-url-kind" style="font-size:12px;">Режим карты:</label>
              <select id="pmt-url-kind" class="form-control">
                <option value="overlay">Слой поверх карты</option>
                <option value="base">Базовая подложка</option>
              </select>
            </div>
            <div id="pmt-url-opacity-wrap" style="margin-bottom:6px;">
              <label for="pmt-url-opacity" style="font-size:12px;">Прозрачность: <b id="pmt-url-opacity-val">85%</b></label>
              <input type="range" id="pmt-url-opacity" min="10" max="100" value="85" style="width:100%;">
            </div>
            <div id="pmt-url-blend-wrap">
              <label for="pmt-url-blend" style="font-size:12px;">Наложение:</label>
              <select id="pmt-url-blend" class="form-control">
                <option value="normal">Обычное</option>
                <option value="multiply">Умножение (multiply)</option>
                <option value="screen">Осветление (screen)</option>
                <option value="overlay">Перекрытие (overlay)</option>
              </select>
            </div>
          </div>
        </div>
      `;
      archivePane.after(pane);
    }
  }

  function onTabActivated() {
    ensureTabDom();
    initUIOnce();
    syncConverterSourcePane();
    syncSubmitButton();
  }

  // =========================================================================
  // МЕНЕДЖЕР СОХРАНЁННЫХ URL PMTILES КАРТ
  // =========================================================================
  let urlMgrInited = false;
  let urlMgrBusyId = null;

  function updateUrlHistoryBadge() {
    const cnt = (WM.offlineArchives && WM.offlineArchives.getRemoteUrlHistory)
      ? WM.offlineArchives.getRemoteUrlHistory().length
      : 0;
    const badge = $('pmt-url-history-count');
    if (badge) badge.textContent = String(cnt);
    const totalEl = $('pmt-mgr-total');
    if (totalEl) totalEl.textContent = String(cnt);
  }

  function refreshBottomOverlaysListIfOpen() {
    const ovList = $('modal-overlays-list');
    if (ovList && ovList.classList.contains('open') && WM.imageOverlay && WM.imageOverlay.openManager) {
      WM.imageOverlay.openManager();
    }
  }

  function setUrlMgrStatus(text, isError = true) {
    const st = $('pmt-mgr-status');
    if (!st) return;
    if (!text) {
      st.hidden = true;
      st.textContent = '';
      return;
    }
    st.textContent = text;
    st.style.color = isError ? '' : '#10b981';
    st.style.background = isError ? '' : 'rgba(16, 185, 129, 0.12)';
    st.hidden = false;
  }

  function renderUrlManagerList() {
    const listEl = $('pmt-mgr-list');
    if (!listEl || !WM.offlineArchives || !WM.offlineArchives.getRemoteUrlHistory) return;

    const prevScroll = listEl.scrollTop;
    const allItems = WM.offlineArchives.getRemoteUrlHistory();
    updateUrlHistoryBadge();

    const query = ($('pmt-mgr-search')?.value || '').trim().toLowerCase();
    const filtered = query
      ? allItems.filter(it =>
          (it.name || '').toLowerCase().includes(query) ||
          (it.url || '').toLowerCase().includes(query)
        )
      : allItems;

    listEl.textContent = '';

    if (!allItems.length) {
      listEl.innerHTML = '<div class="muted" style="padding: 18px 8px;">Сохранённых URL PMTiles карт пока нет.<br>Добавьте ссылку в форме выше или через «Конвертер / URL».</div>';
      return;
    }

    if (!filtered.length) {
      listEl.innerHTML = '<div class="muted" style="padding: 16px 8px;">По вашему запросу ничего не найдено.</div>';
      return;
    }

    filtered.forEach(entry => {
      const activeArch = WM.offlineArchives.findArchiveByRemoteUrl
        ? WM.offlineArchives.findArchiveByRemoteUrl(entry.url)
        : null;
      const isConnected = !!activeArch;
      const isBusy = urlMgrBusyId === entry.id;

      const fmt = (entry.format || 'png').toUpperCase();
      const zStr = (entry.minZoom != null && entry.maxZoom != null) ? `z${entry.minZoom}–${entry.maxZoom}` : '';
      const szStr = entry.fileSize ? formatBytes(entry.fileSize) : '';
      const kindStr = (activeArch ? activeArch.kind : entry.kind) === 'base' ? 'Подложка' : 'Слой';
      const metaParts = [fmt, zStr, szStr, kindStr].filter(Boolean).join(' · ');

      const row = document.createElement('div');
      row.className = 'pmt-mgr-item' + (isConnected ? ' is-connected' : '');

      row.innerHTML = `
        <div class="pmt-mgr-item-top">
          <div class="pmt-mgr-item-info">
            <div class="pmt-mgr-item-title-row">
              <span class="pmt-mgr-item-name">${esc(entry.name || 'PMTiles (URL)')}</span>
              ${isConnected
                ? `<span class="pmt-mgr-badge connected">🟢 На карте</span>`
                : `<span class="pmt-mgr-badge saved">В списке</span>`}
            </div>
            <div class="pmt-mgr-item-url" title="${esc(entry.url)}">${esc(entry.url)}</div>
            <div class="pmt-mgr-item-meta">${esc(metaParts)}</div>
          </div>
        </div>
        <div class="pmt-mgr-item-actions">
          ${isConnected
            ? `
              <button type="button" class="btn btn-secondary pmt-mgr-btn js-fly" title="Перейти к границам">🎯</button>
              <button type="button" class="btn btn-secondary pmt-mgr-btn js-hud" title="Настроить параметры">⚙️</button>
              <button type="button" class="btn btn-secondary pmt-mgr-btn js-disconnect" title="Убрать с карты (останется в этом списке)">🔌 Отключить</button>
            `
            : `
              <button type="button" class="btn btn-primary pmt-mgr-btn js-connect" ${isBusy ? 'disabled' : ''}>
                ${isBusy ? '⏳ Подключение…' : '🔗 Подключить'}
              </button>
            `}
          <button type="button" class="btn btn-secondary pmt-mgr-btn js-copy" title="Скопировать URL">📋</button>
          <button type="button" class="btn btn-secondary pmt-mgr-btn js-rename" title="Переименовать">✏️</button>
          <button type="button" class="btn btn-danger-outline pmt-mgr-btn js-del" title="Удалить из списка" style="padding: 5px 8px;">🗑️</button>
        </div>
      `;

      const btnConnect = row.querySelector('.js-connect');
      if (btnConnect) {
        btnConnect.onclick = async () => {
          if (urlMgrBusyId) return;
          setUrlMgrStatus('');
          urlMgrBusyId = entry.id;
          renderUrlManagerList();
          try {
            const added = await WM.offlineArchives.connectRemoteUrlFromHistory(entry.id);
            WM.ui?.showToast?.(`🌐 Подключена карта «${added.name}»`);
            refreshBottomOverlaysListIfOpen();
          } catch (err) {
            setUrlMgrStatus('⚠️ Ошибка подключения: ' + (err && err.message ? err.message : err), true);
          } finally {
            urlMgrBusyId = null;
            renderUrlManagerList();
          }
        };
      }

      const btnDisconnect = row.querySelector('.js-disconnect');
      if (btnDisconnect && activeArch) {
        btnDisconnect.onclick = () => {
          WM.offlineArchives.deleteArchive(activeArch.id);
          renderUrlManagerList();
          refreshBottomOverlaysListIfOpen();
        };
      }

      const btnFly = row.querySelector('.js-fly');
      if (btnFly && activeArch) {
        btnFly.onclick = () => {
          closeUrlManager();
          $('modal-add-overlay')?.classList.remove('open');
          WM.offlineArchives.flyTo(activeArch.id);
        };
      }

      const btnHud = row.querySelector('.js-hud');
      if (btnHud && activeArch) {
        btnHud.onclick = () => {
          closeUrlManager();
          $('modal-add-overlay')?.classList.remove('open');
          WM.offlineArchives.openEditModal(activeArch.id);
        };
      }

      const btnCopy = row.querySelector('.js-copy');
      if (btnCopy) {
        btnCopy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(entry.url);
            WM.ui?.showToast?.('📋 Ссылка скопирована');
          } catch (e) {
            WM.ui?.showToast?.(entry.url);
          }
        };
      }

      const btnRename = row.querySelector('.js-rename');
      if (btnRename) {
        btnRename.onclick = () => {
          const nextName = prompt('Новое название карты:', entry.name || '');
          if (nextName === null) return;
          const trimmed = nextName.trim();
          if (!trimmed) return;
          WM.offlineArchives.updateRemoteUrlHistoryEntry(entry.id, { name: trimmed });
          renderUrlManagerList();
        };
      }

      const btnDel = row.querySelector('.js-del');
      if (btnDel) {
        btnDel.onclick = () => {
          if (!confirm(`Удалить «${entry.name || entry.url}» из списка сохранённых URL?`)) return;
          WM.offlineArchives.removeRemoteUrlFromHistory(entry.id);
          renderUrlManagerList();
          WM.ui?.showToast?.('🗑️ Удалено из списка URL');
        };
      }

      listEl.appendChild(row);
    });

    listEl.scrollTop = prevScroll;
  }

  function initUrlManagerOnce() {
    if (urlMgrInited) return;
    const modal = $('modal-pmtiles-url-manager');
    if (!modal) return;
    urlMgrInited = true;

    const urlInp = $('pmt-mgr-url-input');
    const nameInp = $('pmt-mgr-name-input');
    const kindSel = $('pmt-mgr-kind-select');
    const clrUrlBtn = $('pmt-mgr-clear-url-btn');
    const searchInp = $('pmt-mgr-search');
    const searchClr = $('pmt-mgr-search-clear');

    $('pmt-mgr-x')?.addEventListener('click', closeUrlManager);
    $('pmt-mgr-close-btn')?.addEventListener('click', closeUrlManager);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeUrlManager();
    });

    urlInp?.addEventListener('input', () => {
      setUrlMgrStatus('');
      if (clrUrlBtn) clrUrlBtn.hidden = !urlInp.value.trim();
    });

    clrUrlBtn?.addEventListener('click', () => {
      if (urlInp) urlInp.value = '';
      if (clrUrlBtn) clrUrlBtn.hidden = true;
      setUrlMgrStatus('');
      urlInp?.focus();
    });

    $('pmt-mgr-paste-btn')?.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text && urlInp) {
          urlInp.value = text.trim();
          if (clrUrlBtn) clrUrlBtn.hidden = !urlInp.value;
          setUrlMgrStatus('');
        }
      } catch (e) {
        WM.ui?.showToast?.('Вставьте ссылку вручную');
        urlInp?.focus();
      }
    });

    searchInp?.addEventListener('input', () => {
      if (searchClr) searchClr.hidden = !searchInp.value;
      renderUrlManagerList();
    });
    searchClr?.addEventListener('click', () => {
      if (searchInp) searchInp.value = '';
      if (searchClr) searchClr.hidden = true;
      renderUrlManagerList();
      searchInp?.focus();
    });

    // Сохранить только в список (без немедленного сетевого подключения)
    $('pmt-mgr-add-save-btn')?.addEventListener('click', () => {
      setUrlMgrStatus('');
      const url = (urlInp?.value || '').trim();
      try {
        const saved = WM.offlineArchives.addRemoteUrlToHistory({
          url,
          name: (nameInp?.value || '').trim(),
          kind: kindSel?.value || 'overlay'
        });
        if (urlInp) urlInp.value = '';
        if (nameInp) nameInp.value = '';
        if (clrUrlBtn) clrUrlBtn.hidden = true;
        renderUrlManagerList();
        WM.ui?.showToast?.(`💾 Сохранено в список: ${saved.name}`);
      } catch (err) {
        setUrlMgrStatus('⚠️ ' + (err && err.message ? err.message : err), true);
      }
    });

    // Добавить и сразу подключить к карте
    $('pmt-mgr-add-connect-btn')?.addEventListener('click', async () => {
      setUrlMgrStatus('');
      const url = (urlInp?.value || '').trim();
      if (!/^https?:\/\/\S+/i.test(url)) {
        setUrlMgrStatus('⚠️ Укажите корректный URL (http:// или https://)', true);
        return;
      }

      const btn = $('pmt-mgr-add-connect-btn');
      if (btn) { btn.disabled = true; btn.textContent = '⏳ Проверка и подключение…'; }

      try {
        const existing = WM.offlineArchives.findArchiveByRemoteUrl(url);
        if (existing) {
          WM.offlineArchives.addRemoteUrlToHistory({
            url,
            name: (nameInp?.value || '').trim() || existing.name,
            kind: kindSel?.value || existing.kind
          });
          WM.ui?.showToast?.(`ℹ️ Карта «${existing.name}» уже подключена`);
        } else {
          const inspectData = await WM.offlineArchives.inspectRemoteUrl(url);
          if (inspectData.isVector) {
            inspectData.reader?.close?.();
            throw new Error('Архив содержит векторные тайлы (MVT/PBF), которые пока не поддерживаются');
          }
          const added = await WM.offlineArchives.commitImport(inspectData, {
            name: (nameInp?.value || '').trim() || inspectData.name,
            kind: kindSel?.value || 'overlay',
            opacity: 85,
            blendMode: 'normal'
          });
          WM.ui?.showToast?.(`🌐 Подключена карта «${added.name}»`);
        }
        if (urlInp) urlInp.value = '';
        if (nameInp) nameInp.value = '';
        if (clrUrlBtn) clrUrlBtn.hidden = true;
        renderUrlManagerList();
        refreshBottomOverlaysListIfOpen();
      } catch (err) {
        setUrlMgrStatus('⚠️ Не удалось подключить: ' + (err && err.message ? err.message : err), true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = '🔗 Добавить и подключить'; }
      }
    });

    window.addEventListener('wm:pmtiles-url-history-change', () => {
      updateUrlHistoryBadge();
      if (modal.classList.contains('open')) {
        renderUrlManagerList();
      }
    });
  }

  function openUrlManager() {
    initUrlManagerOnce();
    const modal = $('modal-pmtiles-url-manager');
    if (!modal) return;
    setUrlMgrStatus('');
    renderUrlManagerList();
    modal.classList.add('open');
  }

  function closeUrlManager() {
    const modal = $('modal-pmtiles-url-manager');
    if (modal) modal.classList.remove('open');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      ensureTabDom();
      initUrlManagerOnce();
      updateUrlHistoryBadge();
    });
  } else {
    ensureTabDom();
    initUrlManagerOnce();
    updateUrlHistoryBadge();
  }

  WM.pmtilesTools = {
    init: () => {
      ensureTabDom();
      initUIOnce();
      initUrlManagerOnce();
    },
    onTabActivated,
    reset,
    handleSubmit,
    syncSubmitButton,
    isBusy: () => busy,
    openUrlManager,
    closeUrlManager,
    isUrlManagerOpen: () => !!$('modal-pmtiles-url-manager')?.classList.contains('open'),
    PMTilesStreamBuilder,
    convertPlacedImageToPMTiles,
    convertKmlToPMTiles
  };
})();