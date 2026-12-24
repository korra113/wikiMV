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

  let _pmtSaveReqSeq = 0;

  function fallbackDownloadBlob(blob, filename) {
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

  function readBlobSliceAsBase64(slice) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onloadend = () => {
        const res = typeof fr.result === 'string' ? fr.result : '';
        const idx = res.indexOf(',');
        if (idx >= 0) resolve(res.slice(idx + 1));
        else reject(new Error('Invalid DataURL slice'));
      };
      fr.onerror = () => reject(fr.error || new Error('FileReader error'));
      fr.readAsDataURL(slice);
    });
  }

  async function chunkedAndroidDownload(blob, filename, targetMime) {
    const reqId = 'wm_pmt_dl_' + Date.now() + '_' + (++_pmtSaveReqSeq);
    const CHUNK_SIZE = 512 * 1024;

    const readyPromise = new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('wm:native-save-ready', onReady);
        clearTimeout(tm);
      };
      const onReady = (ev) => {
        const d = ev && ev.detail;
        if (!d || d.reqId !== reqId) return;
        settled = true;
        cleanup();
        if (d.ok) resolve(true);
        else if (d.error === 'cancelled') resolve(false);
        else reject(new Error(d.error || 'Native save failed'));
      };
      const tm = setTimeout(() => {
        if (settled) return;
        cleanup();
        try { window.AndroidBridge.abortChunkedDownload?.(reqId); } catch (e) {}
        reject(new Error('Save dialog timeout'));
      }, 600000);
      window.addEventListener('wm:native-save-ready', onReady);
    });

    window.AndroidBridge.beginChunkedDownload(reqId, filename, targetMime);
    const accepted = await readyPromise;
    if (!accepted) return;

    try {
      for (let off = 0; off < blob.size; off += CHUNK_SIZE) {
        const slice = blob.slice(off, Math.min(blob.size, off + CHUNK_SIZE));
        const b64 = await readBlobSliceAsBase64(slice);
        const ok = window.AndroidBridge.writeDownloadChunk(reqId, b64);
        if (!ok) throw new Error('Ошибка записи фрагмента файла');
      }
      if (!window.AndroidBridge.finishChunkedDownload(reqId)) {
        throw new Error('Ошибка завершения записи файла');
      }
    } catch (err) {
      try { window.AndroidBridge.abortChunkedDownload(reqId); } catch (e) {}
      throw err;
    }
  }

  function downloadBlob(blob, filename) {
    const bridge = window.AndroidBridge;
    const ext = (String(filename || '').split('.').pop() || '').toLowerCase();
    const knownMime = {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      webp: 'image/webp',
      svg: 'image/svg+xml',
      tif: 'image/tiff',
      tiff: 'image/tiff'
    }[ext];
    const targetMime = knownMime || '*/*';

    if (bridge && typeof bridge.beginChunkedDownload === 'function' &&
        typeof bridge.writeDownloadChunk === 'function' &&
        typeof bridge.finishChunkedDownload === 'function') {
      chunkedAndroidDownload(blob, filename, targetMime).catch(err => {
        WM.ui?.showToast?.('❌ ' + (err && err.message ? err.message : 'Ошибка сохранения файла'), 3500);
      });
      return;
    }

    if (bridge && typeof bridge.saveDownloadedFile === 'function') {
      try {
        const reader = new FileReader();
        reader.onloadend = () => {
          let dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (dataUrl) {
            if (!knownMime) {
              const b64Idx = dataUrl.indexOf(';base64,');
              if (b64Idx > 5) {
                dataUrl = 'data:' + dataUrl.slice(b64Idx);
              }
            }
            try {
              bridge.saveDownloadedFile(dataUrl, filename, targetMime);
              return;
            } catch (err) {}
          }
          fallbackDownloadBlob(blob, filename);
        };
        reader.onerror = () => fallbackDownloadBlob(blob, filename);
        reader.readAsDataURL(blob);
        return;
      } catch (e) {}
    }
    fallbackDownloadBlob(blob, filename);
  }

  function ensureStyles() {
    if ($('wm-pmtiles-conv-style')) return;
    const st = document.createElement('style');
    st.id = 'wm-pmtiles-conv-style';
    st.textContent = `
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
  // ПОТОКОВЫЙ СБОРЩИК SQLITE 3 (.mbtiles / .sqlitedb) НА ЧИСТОМ JS
  // =========================================================================
  const SQL_PAGE_SIZE = 4096;
  const SQL_USABLE = 4096;
  const SQL_MAX_INLINE_TABLE = 4061; // U - 35
  const SQL_MAX_INLINE_INDEX = 1002; // floor((U - 12) * 64 / 255) - 23
  const SQL_MIN_INLINE = 489;        // floor((U - 12) * 32 / 255) - 23
  const SQL_TEXT_ENC = new TextEncoder();

  function sqliteVarintLen(val) {
    let v = Math.floor(val);
    if (v <= 0x7f) return 1;
    let len = 0;
    while (v > 0) {
      len++;
      v = Math.floor(v / 128);
    }
    return len;
  }

  function writeSqliteVarint(out, val) {
    let v = Math.floor(val);
    if (v < 0) v = 0;
    if (v <= 0x7f) {
      out.push(v);
      return;
    }
    const parts = [];
    parts.push(v % 128);
    v = Math.floor(v / 128);
    while (v > 0) {
      parts.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      out.push(parts[i]);
    }
  }

  function writeSqliteVarintToBuf(buf, pos, val) {
    let v = Math.floor(val);
    if (v < 0) v = 0;
    if (v <= 0x7f) {
      buf[pos] = v;
      return pos + 1;
    }
    const parts = [];
    parts.push(v % 128);
    v = Math.floor(v / 128);
    while (v > 0) {
      parts.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      buf[pos++] = parts[i];
    }
    return pos;
  }

  function encodeSqliteRecord(values) {
    const typesBytes = [];
    const bodyParts = [];
    let bodyLen = 0;

    for (let i = 0; i < values.length; i++) {
      const val = values[i];
      if (val === null || val === undefined) {
        writeSqliteVarint(typesBytes, 0);
      } else if (typeof val === 'number') {
        if (Number.isInteger(val)) {
          if (val === 0) {
            writeSqliteVarint(typesBytes, 8);
          } else if (val === 1) {
            writeSqliteVarint(typesBytes, 9);
          } else if (val >= -128 && val <= 127) {
            writeSqliteVarint(typesBytes, 1);
            const b = new Uint8Array(1);
            new DataView(b.buffer).setInt8(0, val);
            bodyParts.push(b);
            bodyLen += 1;
          } else if (val >= -32768 && val <= 32767) {
            writeSqliteVarint(typesBytes, 2);
            const b = new Uint8Array(2);
            new DataView(b.buffer).setInt16(0, val, false);
            bodyParts.push(b);
            bodyLen += 2;
          } else if (val >= -8388608 && val <= 8388607) {
            writeSqliteVarint(typesBytes, 3);
            const b = new Uint8Array([
              (val >> 16) & 0xff,
              (val >> 8) & 0xff,
              val & 0xff
            ]);
            bodyParts.push(b);
            bodyLen += 3;
          } else if (val >= -2147483648 && val <= 2147483647) {
            writeSqliteVarint(typesBytes, 4);
            const b = new Uint8Array(4);
            new DataView(b.buffer).setInt32(0, val, false);
            bodyParts.push(b);
            bodyLen += 4;
          } else if (val >= -140737488355328 && val <= 140737488355327) {
            writeSqliteVarint(typesBytes, 5);
            const b = new Uint8Array(6);
            const dv = new DataView(b.buffer);
            dv.setInt16(0, Math.floor(val / 4294967296), false);
            dv.setUint32(2, val >>> 0, false);
            bodyParts.push(b);
            bodyLen += 6;
          } else {
            writeSqliteVarint(typesBytes, 6);
            const b = new Uint8Array(8);
            const dv = new DataView(b.buffer);
            dv.setInt32(0, Math.floor(val / 4294967296), false);
            dv.setUint32(4, val >>> 0, false);
            bodyParts.push(b);
            bodyLen += 8;
          }
        } else {
          writeSqliteVarint(typesBytes, 7);
          const b = new Uint8Array(8);
          new DataView(b.buffer).setFloat64(0, val, false);
          bodyParts.push(b);
          bodyLen += 8;
        }
      } else if (val instanceof Uint8Array) {
        writeSqliteVarint(typesBytes, 12 + val.length * 2);
        bodyParts.push(val);
        bodyLen += val.length;
      } else {
        const strBytes = SQL_TEXT_ENC.encode(String(val));
        writeSqliteVarint(typesBytes, 13 + strBytes.length * 2);
        bodyParts.push(strBytes);
        bodyLen += strBytes.length;
      }
    }

    let hdrLen = 1 + typesBytes.length;
    if (hdrLen >= 128) {
      hdrLen = sqliteVarintLen(hdrLen) + typesBytes.length;
      if (sqliteVarintLen(hdrLen) + typesBytes.length !== hdrLen) {
        hdrLen = sqliteVarintLen(hdrLen + 1) + typesBytes.length;
      }
    }

    const out = new Uint8Array(hdrLen + bodyLen);
    let pos = writeSqliteVarintToBuf(out, 0, hdrLen);
    for (let i = 0; i < typesBytes.length; i++) out[pos++] = typesBytes[i];
    for (let i = 0; i < bodyParts.length; i++) {
      out.set(bodyParts[i], pos);
      pos += bodyParts[i].length;
    }
    return out;
  }

  class SqliteDatabaseBuilder {
    constructor() {
      this.nextPageNum = 2; // Страница 1 зарезервирована под заголовок БД и sqlite_schema
      this.pageBlobs = [];
      this.chunkPages = 1024; // 4 МБ на один Blob-чанк
      this.chunkBuf = new Uint8Array(this.chunkPages * SQL_PAGE_SIZE);
      this.chunkUsed = 0;
    }

    emitPage(pageBytes) {
      const pNum = this.nextPageNum++;
      this.chunkBuf.set(pageBytes, this.chunkUsed * SQL_PAGE_SIZE);
      this.chunkUsed++;
      if (this.chunkUsed >= this.chunkPages) {
        this.pageBlobs.push(new Blob([this.chunkBuf]));
        this.chunkBuf = new Uint8Array(this.chunkPages * SQL_PAGE_SIZE);
        this.chunkUsed = 0;
      }
      return pNum;
    }

    _preparePayload(rawPayload, isIndex) {
      const maxInline = isIndex ? SQL_MAX_INLINE_INDEX : SQL_MAX_INLINE_TABLE;
      const P = rawPayload.length;
      if (P <= maxInline) {
        return { inline: rawPayload, overflowPage: 0 };
      }

      const K = SQL_MIN_INLINE + ((P - SQL_MIN_INLINE) % (SQL_USABLE - 4));
      const inlineLen = K <= maxInline ? K : SQL_MIN_INLINE;
      const inline = rawPayload.subarray(0, inlineLen);

      const rem = rawPayload.subarray(inlineLen);
      const ovChunkSize = SQL_USABLE - 4;
      const numOv = Math.ceil(rem.length / ovChunkSize);
      let nextOvPage = 0;

      // Пишем страницы переполнения с конца к началу, чтобы каждая содержала валидный номер следующей
      for (let idx = numOv - 1; idx >= 0; idx--) {
        const start = idx * ovChunkSize;
        const end = Math.min(rem.length, start + ovChunkSize);
        const ovPage = new Uint8Array(SQL_PAGE_SIZE);
        new DataView(ovPage.buffer).setUint32(0, nextOvPage, false);
        ovPage.set(rem.subarray(start, end), 4);
        nextOvPage = this.emitPage(ovPage);
      }

      return { inline, overflowPage: nextOvPage };
    }

    _emitBTreePage(flag, cells, rightChild = 0, hdrOff = 0) {
      const page = new Uint8Array(SQL_PAGE_SIZE);
      const dv = new DataView(page.buffer);
      const isInterior = (flag === 0x05 || flag === 0x02);
      const hdrSize = isInterior ? 12 : 8;
      let contentPtr = SQL_PAGE_SIZE;

      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        contentPtr -= cell.length;
        page.set(cell, contentPtr);
        dv.setUint16(hdrOff + hdrSize + i * 2, contentPtr, false);
      }

      page[hdrOff] = flag;
      dv.setUint16(hdrOff + 3, cells.length, false);
      dv.setUint16(hdrOff + 5, contentPtr === SQL_PAGE_SIZE ? 0 : contentPtr, false);
      if (isInterior) {
        dv.setUint32(hdrOff + 8, rightChild, false);
      }
      return page;
    }

    buildTableBTree(rows, rowidStart = 1) {
      // Строим листовые страницы (0x0d)
      const leaves = [];
      let curCells = [];
      let curBytes = 8;
      let lastRowidInLeaf = 0;

      const flushLeaf = () => {
        if (!curCells.length) return;
        const p = this.emitPage(this._emitBTreePage(0x0d, curCells, 0, 0));
        leaves.push({ pageNum: p, maxRowid: lastRowidInLeaf });
        curCells = [];
        curBytes = 8;
      };

      for (let i = 0; i < rows.length; i++) {
        const rowid = rowidStart + i;
        const rawPayload = rows[i] instanceof Uint8Array ? rows[i] : encodeSqliteRecord(rows[i]);
        const { inline, overflowPage } = this._preparePayload(rawPayload, false);

        const cellLen = sqliteVarintLen(rawPayload.length) + sqliteVarintLen(rowid) + inline.length + (overflowPage ? 4 : 0);
        const cell = new Uint8Array(cellLen);
        let p = writeSqliteVarintToBuf(cell, 0, rawPayload.length);
        p = writeSqliteVarintToBuf(cell, p, rowid);
        cell.set(inline, p);
        p += inline.length;
        if (overflowPage) {
          new DataView(cell.buffer).setUint32(p, overflowPage, false);
        }

        if (curCells.length > 0 && curBytes + 2 + cell.length > SQL_USABLE) {
          flushLeaf();
        }
        curCells.push(cell);
        curBytes += 2 + cell.length;
        lastRowidInLeaf = rowid;
      }

      if (curCells.length || leaves.length === 0) {
        if (leaves.length === 0 && curCells.length === 0) {
          const p = this.emitPage(this._emitBTreePage(0x0d, [], 0, 0));
          return p;
        }
        flushLeaf();
      }

      if (leaves.length === 1) return leaves[0].pageNum;

      // Строим внутренние уровни B-Tree снизу вверх (0x05)
      let children = leaves;
      while (children.length > 1) {
        const nextLevel = [];
        const items = children.slice(0, -1);
        const lastChild = children[children.length - 1];

        let intCells = [];
        let intBytes = 12;

        const emitInt = (rightChildPage, maxRowid) => {
          const p = this.emitPage(this._emitBTreePage(0x05, intCells, rightChildPage, 0));
          nextLevel.push({ pageNum: p, maxRowid });
          intCells = [];
          intBytes = 12;
        };

        for (let j = 0; j < items.length; j++) {
          const ch = items[j];
          const cellLen = 4 + sqliteVarintLen(ch.maxRowid);
          const cell = new Uint8Array(cellLen);
          new DataView(cell.buffer).setUint32(0, ch.pageNum, false);
          writeSqliteVarintToBuf(cell, 4, ch.maxRowid);

          if (intCells.length > 0 && intBytes + 2 + cell.length > SQL_USABLE) {
            if (j < items.length - 1) {
              emitInt(ch.pageNum, ch.maxRowid);
              continue;
            } else {
              const prev = items[j - 1];
              intCells.pop();
              emitInt(prev.pageNum, prev.maxRowid);
            }
          }
          intCells.push(cell);
          intBytes += 2 + cell.length;
        }

        emitInt(lastChild.pageNum, lastChild.maxRowid);
        children = nextLevel;
      }

      return children[0].pageNum;
    }

    // Потоковый генератор таблицы: вызывает async getRow(index) по одному ряду,
    // чтобы не держать все тайлы в памяти одновременно
    async buildTableBTreeStream(count, getRow, rowidStart = 1, onRow = null) {
      const leaves = [];
      let curCells = [];
      let curBytes = 8;
      let lastRowidInLeaf = 0;

      const flushLeaf = () => {
        if (!curCells.length) return;
        const p = this.emitPage(this._emitBTreePage(0x0d, curCells, 0, 0));
        leaves.push({ pageNum: p, maxRowid: lastRowidInLeaf });
        curCells = [];
        curBytes = 8;
      };

      for (let i = 0; i < count; i++) {
        const rowid = rowidStart + i;
        const rowVal = await getRow(i, rowid);
        const rawPayload = rowVal instanceof Uint8Array ? rowVal : encodeSqliteRecord(rowVal);
        const { inline, overflowPage } = this._preparePayload(rawPayload, false);

        const cellLen = sqliteVarintLen(rawPayload.length) + sqliteVarintLen(rowid) + inline.length + (overflowPage ? 4 : 0);
        const cell = new Uint8Array(cellLen);
        let p = writeSqliteVarintToBuf(cell, 0, rawPayload.length);
        p = writeSqliteVarintToBuf(cell, p, rowid);
        cell.set(inline, p);
        p += inline.length;
        if (overflowPage) {
          new DataView(cell.buffer).setUint32(p, overflowPage, false);
        }

        if (curCells.length > 0 && curBytes + 2 + cell.length > SQL_USABLE) {
          flushLeaf();
        }
        curCells.push(cell);
        curBytes += 2 + cell.length;
        lastRowidInLeaf = rowid;
        if (onRow) await onRow(i, count);
      }

      if (curCells.length || leaves.length === 0) {
        if (leaves.length === 0 && curCells.length === 0) {
          return this.emitPage(this._emitBTreePage(0x0d, [], 0, 0));
        }
        flushLeaf();
      }

      if (leaves.length === 1) return leaves[0].pageNum;

      let children = leaves;
      while (children.length > 1) {
        const nextLevel = [];
        const items = children.slice(0, -1);
        const lastChild = children[children.length - 1];

        let intCells = [];
        let intBytes = 12;

        const emitInt = (rightChildPage, maxRowid) => {
          const p = this.emitPage(this._emitBTreePage(0x05, intCells, rightChildPage, 0));
          nextLevel.push({ pageNum: p, maxRowid });
          intCells = [];
          intBytes = 12;
        };

        for (let j = 0; j < items.length; j++) {
          const ch = items[j];
          const cellLen = 4 + sqliteVarintLen(ch.maxRowid);
          const cell = new Uint8Array(cellLen);
          new DataView(cell.buffer).setUint32(0, ch.pageNum, false);
          writeSqliteVarintToBuf(cell, 4, ch.maxRowid);

          if (intCells.length > 0 && intBytes + 2 + cell.length > SQL_USABLE) {
            if (j < items.length - 1) {
              emitInt(ch.pageNum, ch.maxRowid);
              continue;
            } else {
              const prev = items[j - 1];
              intCells.pop();
              emitInt(prev.pageNum, prev.maxRowid);
            }
          }
          intCells.push(cell);
          intBytes += 2 + cell.length;
        }

        emitInt(lastChild.pageNum, lastChild.maxRowid);
        children = nextLevel;
      }

      return children[0].pageNum;
    }

    buildIndexBTree(sortedEntries) {
      if (!sortedEntries.length) {
        return this.emitPage(this._emitBTreePage(0x0a, [], 0, 0));
      }

      const makeLeafCell = (rawPayload) => {
        const { inline, overflowPage } = this._preparePayload(rawPayload, true);
        const cellLen = sqliteVarintLen(rawPayload.length) + inline.length + (overflowPage ? 4 : 0);
        const cell = new Uint8Array(cellLen);
        let p = writeSqliteVarintToBuf(cell, 0, rawPayload.length);
        cell.set(inline, p);
        p += inline.length;
        if (overflowPage) new DataView(cell.buffer).setUint32(p, overflowPage, false);
        return cell;
      };

      const encodedPayloads = sortedEntries.map(e => e instanceof Uint8Array ? e : encodeSqliteRecord(e));
      const leafCells = encodedPayloads.map(makeLeafCell);

      // Проверяем, влезают ли все записи на один лист
      let singleLeafBytes = 8;
      for (let i = 0; i < leafCells.length; i++) singleLeafBytes += 2 + leafCells[i].length;
      if (singleLeafBytes <= SQL_USABLE) {
        return this.emitPage(this._emitBTreePage(0x0a, leafCells, 0, 0));
      }

      // Пакуем в листья с выносом разделителей в родительский уровень
      const sepItems = [];
      let curCells = [];
      let curBytes = 8;
      let curPayloads = [];

      for (let i = 0; i < leafCells.length; i++) {
        const c = leafCells[i];
        const rawP = encodedPayloads[i];
        if (curCells.length > 0 && curBytes + 2 + c.length > SQL_USABLE) {
          if (i < leafCells.length - 1) {
            const pNum = this.emitPage(this._emitBTreePage(0x0a, curCells, 0, 0));
            sepItems.push({ child: pNum, sepPayload: rawP });
            curCells = [];
            curPayloads = [];
            curBytes = 8;
            continue; // rawP ушла в родительский разделитель
          } else {
            curCells.pop();
            const prevPayload = curPayloads.pop();
            const pNum = this.emitPage(this._emitBTreePage(0x0a, curCells, 0, 0));
            sepItems.push({ child: pNum, sepPayload: prevPayload });
            curCells = [c];
            curPayloads = [rawP];
            curBytes = 8 + 2 + c.length;
            continue;
          }
        }
        curCells.push(c);
        curPayloads.push(rawP);
        curBytes += 2 + c.length;
      }

      let lastChild = this.emitPage(this._emitBTreePage(0x0a, curCells, 0, 0));
      let items = sepItems;

      const makeIntCell = (childPage, rawPayload) => {
        const { inline, overflowPage } = this._preparePayload(rawPayload, true);
        const cellLen = 4 + sqliteVarintLen(rawPayload.length) + inline.length + (overflowPage ? 4 : 0);
        const cell = new Uint8Array(cellLen);
        new DataView(cell.buffer).setUint32(0, childPage, false);
        let p = writeSqliteVarintToBuf(cell, 4, rawPayload.length);
        cell.set(inline, p);
        p += inline.length;
        if (overflowPage) new DataView(cell.buffer).setUint32(p, overflowPage, false);
        return cell;
      };

      while (items.length > 0) {
        let fitBytes = 12;
        const intCellsAll = items.map(it => {
          const ic = makeIntCell(it.child, it.sepPayload);
          fitBytes += 2 + ic.length;
          return ic;
        });

        if (fitBytes <= SQL_USABLE) {
          return this.emitPage(this._emitBTreePage(0x02, intCellsAll, lastChild, 0));
        }

        const nextItems = [];
        let curInt = [];
        let curIntBytes = 12;

        for (let j = 0; j < items.length; j++) {
          const it = items[j];
          const ic = intCellsAll[j];
          if (curInt.length > 0 && curIntBytes + 2 + ic.length > SQL_USABLE) {
            if (j < items.length - 1) {
              const pNum = this.emitPage(this._emitBTreePage(0x02, curInt, it.child, 0));
              nextItems.push({ child: pNum, sepPayload: it.sepPayload });
              curInt = [];
              curIntBytes = 12;
              continue;
            } else {
              curInt.pop();
              const prevIt = items[j - 1];
              const pNum = this.emitPage(this._emitBTreePage(0x02, curInt, prevIt.child, 0));
              nextItems.push({ child: pNum, sepPayload: prevIt.sepPayload });
              curInt = [ic];
              curIntBytes = 12 + 2 + ic.length;
              continue;
            }
          }
          curInt.push(ic);
          curIntBytes += 2 + ic.length;
        }

        lastChild = this.emitPage(this._emitBTreePage(0x02, curInt, lastChild, 0));
        items = nextItems;
      }

      return lastChild;
    }

    finish(schemaRows) {
      if (this.chunkUsed > 0) {
        this.pageBlobs.push(new Blob([this.chunkBuf.subarray(0, this.chunkUsed * SQL_PAGE_SIZE)]));
        this.chunkUsed = 0;
      }
      const totalPages = this.nextPageNum - 1;

      const schemaCells = schemaRows.map((row, idx) => {
        const rowid = idx + 1;
        const rawPayload = encodeSqliteRecord(row);
        const cellLen = sqliteVarintLen(rawPayload.length) + sqliteVarintLen(rowid) + rawPayload.length;
        const cell = new Uint8Array(cellLen);
        let p = writeSqliteVarintToBuf(cell, 0, rawPayload.length);
        p = writeSqliteVarintToBuf(cell, p, rowid);
        cell.set(rawPayload, p);
        return cell;
      });

      const page1 = this._emitBTreePage(0x0d, schemaCells, 0, 100);
      const dv = new DataView(page1.buffer);
      'SQLite format 3\0'.split('').forEach((ch, i) => { page1[i] = ch.charCodeAt(0); });
      dv.setUint16(16, SQL_PAGE_SIZE, false);
      page1[18] = 1;
      page1[19] = 1;
      page1[20] = 0;
      page1[21] = 64;
      page1[22] = 32;
      page1[23] = 32;
      dv.setUint32(24, 1, false);
      dv.setUint32(28, totalPages, false);
      dv.setUint32(40, 1, false);
      dv.setUint32(44, 4, false);
      dv.setUint32(56, 1, false); // UTF-8
      dv.setUint32(92, 1, false);
      dv.setUint32(96, 3045000, false);

      return new Blob([page1, ...this.pageBlobs], { type: 'application/octet-stream' });
    }
  }

  class SqliteTileArchiveBuilder {
    constructor({ targetFormat, minZoom, maxZoom, bounds, metadataObj, formatExt }) {
      this.targetFormat = targetFormat; // 'mbtiles' | 'sqlitedb'
      this.minZoom = minZoom;
      this.maxZoom = maxZoom;
      this.bounds = bounds;
      this.metadataObj = metadataObj || {};
      this.formatExt = formatExt || 'webp';
      this.tilesMap = new Map(); // "z_x_y" -> { z, x, y, blob }
    }

    async addTile(z, x, y, blob) {
      if (!blob || blob.size === 0) return;
      this.tilesMap.set(`${z}_${x}_${y}`, { z, x, y, blob });
    }

    get items() {
      return { length: this.tilesMap.size };
    }

    get uniqueCount() {
      return this.tilesMap.size;
    }

    async finish(onProgress = null) {
      const list = Array.from(this.tilesMap.values());
      this.tilesMap.clear();
      if (!list.length) {
        throw new Error('Не удалось сформировать ни одного непустого тайла');
      }

      const db = new SqliteDatabaseBuilder();
      const sLat = clamp(this.bounds[0][0], -85.0511, 85.0511);
      const wLon = clamp(this.bounds[0][1], -180, 180);
      const nLat = clamp(this.bounds[1][0], -85.0511, 85.0511);
      const eLon = clamp(this.bounds[1][1], -180, 180);
      const centerLon = (wLon + eLon) / 2;
      const centerLat = (sLat + nLat) / 2;
      const centerZoom = Math.round((this.minZoom + this.maxZoom) / 2);

      if (this.targetFormat === 'mbtiles') {
        list.forEach(it => { it.tmsY = (1 << it.z) - 1 - it.y; });
        list.sort((a, b) => (a.z - b.z) || (a.x - b.x) || (a.tmsY - b.tmsY));

        const indexEntries = new Array(list.length);
        let lastYield = performance.now();

        const tilesRoot = await db.buildTableBTreeStream(
          list.length,
          async (i, rowid) => {
            const it = list[i];
            const bytes = new Uint8Array(await it.blob.arrayBuffer());
            it.blob = null;
            indexEntries[i] = [it.z, it.x, it.tmsY, rowid];
            return [it.z, it.x, it.tmsY, bytes];
          },
          1,
          async (i, total) => {
            if (onProgress && (i & 31) === 0) {
              onProgress({ pct: 95 + Math.round((i / total) * 3), text: `Запись MBTiles: ${i}/${total}…` });
            }
            if (performance.now() - lastYield > 20) {
              await new Promise(r => setTimeout(r, 0));
              lastYield = performance.now();
            }
          }
        );

        const idxRoot = db.buildIndexBTree(indexEntries);

        const metaRows = [
          ['name', this.metadataObj.name || 'Map'],
          ['type', this.metadataObj.type || 'overlay'],
          ['version', '1.3'],
          ['description', this.metadataObj.description || ''],
          ['format', this.formatExt],
          ['bounds', `${wLon.toFixed(6)},${sLat.toFixed(6)},${eLon.toFixed(6)},${nLat.toFixed(6)}`],
          ['center', `${centerLon.toFixed(6)},${centerLat.toFixed(6)},${centerZoom}`],
          ['minzoom', String(this.minZoom)],
          ['maxzoom', String(this.maxZoom)]
        ];
        const metaRoot = db.buildTableBTree(metaRows);

        return db.finish([
          ['table', 'metadata', 'metadata', metaRoot, 'CREATE TABLE metadata (name text, value text)'],
          ['table', 'tiles', 'tiles', tilesRoot, 'CREATE TABLE tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob)'],
          ['index', 'tile_index', 'tiles', idxRoot, 'CREATE UNIQUE INDEX tile_index ON tiles (zoom_level, tile_column, tile_row)']
        ]);
      }

      // .sqlitedb (RMaps / BigPlanet / OsmAnd / Locus)
      list.forEach(it => { it.qz = 17 - it.z; });
      list.sort((a, b) => (a.x - b.x) || (a.y - b.y) || (a.qz - b.qz));

      const indexEntries = new Array(list.length);
      let lastYield = performance.now();

      const tilesRoot = await db.buildTableBTreeStream(
        list.length,
        async (i, rowid) => {
          const it = list[i];
          const bytes = new Uint8Array(await it.blob.arrayBuffer());
          it.blob = null;
          indexEntries[i] = [it.x, it.y, it.qz, 0, rowid];
          return [it.x, it.y, it.qz, 0, bytes];
        },
        1,
        async (i, total) => {
          if (onProgress && (i & 31) === 0) {
            onProgress({ pct: 95 + Math.round((i / total) * 3), text: `Запись SQLiteDB: ${i}/${total}…` });
          }
          if (performance.now() - lastYield > 20) {
            await new Promise(r => setTimeout(r, 0));
            lastYield = performance.now();
          }
        }
      );

      const idxRoot = db.buildIndexBTree(indexEntries);

      const storedZooms = [];
      for (let z = this.maxZoom; z >= this.minZoom; z--) storedZooms.push(17 - z);

      const infoRoot = db.buildTableBTree([[
        17 - this.maxZoom,
        17 - this.minZoom,
        centerLon,
        centerLat,
        storedZooms.join(','),
        'BigPlanet',
        this.metadataObj.name || 'Map'
      ]]);

      return db.finish([
        ['table', 'info', 'info', infoRoot, 'CREATE TABLE info (minzoom INTEGER, maxzoom INTEGER, center_x DOUBLE, center_y DOUBLE, zooms TEXT, tilenumbering TEXT, desc TEXT)'],
        ['table', 'tiles', 'tiles', tilesRoot, 'CREATE TABLE tiles (x int, y int, z int, s int, image blob)'],
        ['index', 'IND', 'tiles', idxRoot, 'CREATE UNIQUE INDEX IND ON tiles (x, y, z, s)']
      ]);
    }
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

  function unionBoundsList(boundsList) {
    let minS = 90, minW = 180, maxN = -90, maxE = -180;
    boundsList.forEach(b => {
      if (!b) return;
      if (b[0][0] < minS) minS = b[0][0];
      if (b[0][1] < minW) minW = b[0][1];
      if (b[1][0] > maxN) maxN = b[1][0];
      if (b[1][1] > maxE) maxE = b[1][1];
    });
    if (maxN <= minS || maxE <= minW) return null;
    return [[minS, minW], [maxN, maxE]];
  }

  function boundsIntersect(a, b) {
    return !(a[0][1] > b[1][1] || a[1][1] < b[0][1] || a[0][0] > b[1][0] || a[1][0] < b[0][0]);
  }

  function countTilesForBoundsList(boundsList, minZ, maxZ) {
    if (!boundsList || !boundsList.length) return 0;
    if (boundsList.length === 1) return countTilesInRange(boundsList[0], minZ, maxZ);

    let total = 0;
    for (let z = minZ; z <= maxZ; z++) {
      const maxC = (1 << z) - 1;
      const tileSet = new Set();
      let overflowed = false;
      for (let bi = 0; bi < boundsList.length; bi++) {
        const b = boundsList[bi];
        const s = b[0][0], w = b[0][1], n = b[1][0], e = b[1][1];
        const nw = project3857Px(n, w, z);
        const se = project3857Px(s, e, z);
        const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
        const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
        const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
        const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);
        const boxCnt = (maxTx - minTx + 1) * (maxTy - minTy + 1);
        if (tileSet.size + boxCnt > 60000) {
          total += boxCnt;
          overflowed = true;
          continue;
        }
        for (let ty = minTy; ty <= maxTy; ty++) {
          const rowBase = ty * 1048576;
          for (let tx = minTx; tx <= maxTx; tx++) {
            tileSet.add(rowBase + tx);
          }
        }
      }
      if (!overflowed) total += tileSet.size;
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
  // УНИВЕРСАЛЬНАЯ СШИВКА И КОНВЕРТАЦИЯ (1 ИЛИ НЕСКОЛЬКО КАРТИНОК / KML)
  // В ФОРМАТЫ .pmtiles / .mbtiles / .sqlitedb
  // =========================================================================
  function buildKmlSpatialIndex(kmlTiles) {
    const grid = new Map();
    const step = 0.05;
    for (let i = 0; i < kmlTiles.length; i++) {
      const t = kmlTiles[i];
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
    }
    return (s, w, n, e) => {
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
  }

  function sortSourcesBottomToTop(sources) {
    const order = (WM.imageOverlay && WM.imageOverlay.getNormalizedOverlayOrder)
      ? WM.imageOverlay.getNormalizedOverlayOrder(false)
      : [];
    const rankMap = new Map();
    // В order[0] — самый верхний слой, поэтому для рисования снизу вверх инвертируем индекс
    order.forEach((k, idx) => {
      if (k.startsWith('ov:')) rankMap.set(k.slice(3), order.length - idx);
    });
    return [...sources].sort((a, b) => {
      const ra = (a.item && a.item.id && rankMap.has(a.item.id)) ? rankMap.get(a.item.id) : 0;
      const rb = (b.item && b.item.id && rankMap.has(b.item.id)) ? rankMap.get(b.item.id) : 0;
      return ra - rb;
    });
  }

  async function convertSourcesToArchive(rawSources, opts, onProgress, signal) {
    const {
      minZoom,
      maxZoom,
      mime = 'image/webp',
      outFormat = 'pmtiles', // 'pmtiles' | 'mbtiles' | 'sqlitedb'
      useProxy = true,
      name
    } = opts;

    if (!rawSources || !rawSources.length) {
      throw new Error('Не выбрано ни одной карты или KML для конвертации');
    }

    const orderedSources = sortSourcesBottomToTop(rawSources);
    const { tileType, format } = mimeToTileType(mime);

    // Подготавливаем дескрипторы слоёв
    const prepared = [];
    const allBounds = [];

    const singleImgs = new Map();
    const tempObjUrls = [];
    const localTileCache = new Map();
    const kmlBmpCache = new Map();
    const kmlFailedHrefs = new Set();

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
      if (localTileCache.size > 48) {
        const oldKey = localTileCache.keys().next().value;
        const oldBmp = localTileCache.get(oldKey);
        if (oldBmp && oldBmp.close) oldBmp.close();
        localTileCache.delete(oldKey);
      }
      return bmp;
    };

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

    try {
      for (const src of orderedSources) {
        if (src.kind === 'image') {
          const item = src.item;
          const geom = getPlacedOverlayGeometry(item);
          if (!item.isTiledImage && !singleImgs.has(item.id)) {
            let img;
            if (item.blob instanceof Blob) {
              const u = URL.createObjectURL(item.blob);
              tempObjUrls.push(u);
              img = await decodeImageFromSrc(u);
            } else {
              img = await decodeImageFromSrc(item.objectUrl || item.dataUrl);
            }
            singleImgs.set(item.id, img);
          }
          prepared.push({ kind: 'image', item, geom, bounds: geom.bounds });
          allBounds.push(geom.bounds);
        } else if (src.kind === 'kml') {
          const kmlItem = src.item;
          if (!kmlItem || !kmlItem.tiles || !kmlItem.tiles.length || !kmlItem.bounds) continue;
          prepared.push({
            kind: 'kml',
            item: kmlItem,
            bounds: kmlItem.bounds,
            queryTiles: buildKmlSpatialIndex(kmlItem.tiles),
            prevZoomBlobs: new Map()
          });
          allBounds.push(kmlItem.bounds);
        }
      }

      if (!prepared.length || !allBounds.length) {
        throw new Error('Выбранные карты не содержат географических данных');
      }

      const unionBounds = unionBoundsList(allBounds);
      if (!unionBounds) throw new Error('Некорректные границы карт');

      const mapTitle = name || prepared[0].item.name || 'Stitched Map';
      const metaObj = {
        name: mapTitle,
        format,
        minzoom: String(minZoom),
        maxzoom: String(maxZoom),
        bounds: `${unionBounds[0][1].toFixed(6)},${unionBounds[0][0].toFixed(6)},${unionBounds[1][1].toFixed(6)},${unionBounds[1][0].toFixed(6)}`,
        type: 'overlay'
      };

      const builder = outFormat === 'pmtiles'
        ? new PMTilesStreamBuilder({ tileType, minZoom, maxZoom, bounds: unionBounds, metadataObj: metaObj })
        : new SqliteTileArchiveBuilder({
            targetFormat: outFormat,
            minZoom,
            maxZoom,
            bounds: unionBounds,
            metadataObj: metaObj,
            formatExt: format
          });

      const tileCv = document.createElement('canvas');
      tileCv.width = TILE;
      tileCv.height = TILE;
      const ctx = tileCv.getContext('2d', { willReadFrequently: true });

      const kmlLayerCv = document.createElement('canvas');
      kmlLayerCv.width = TILE;
      kmlLayerCv.height = TILE;
      const kmlCtx = kmlLayerCv.getContext('2d', { willReadFrequently: true });

      const totalEst = Math.max(1, countTilesForBoundsList(allBounds, minZoom, maxZoom));
      let doneCount = 0;
      let lastYield = performance.now();

      const drawPlacedImageLayer = async (layerRec, tx, ty, z, targetCtx) => {
        const { item, geom } = layerRec;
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

        const singleImg = !item.isTiledImage ? singleImgs.get(item.id) : null;
        const rad = geom.rotation * DEG;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        if (geom.freeCorners && worldPts) {
          const qPts = worldPts.map(p => ({ x: p.x - tx * TILE, y: p.y - ty * TILE }));
          const H = computeQuadHomographyPm(qPts[0], qPts[1], qPts[2], qPts[3]);
          const Hinv = invert3x3Pm(H);
          if (!Hinv) return;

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
              drawWarpedSubMeshPm(targetCtx, singleImg, H, uMin, uMax, vMin, vMax, uMin * iw, uMax * iw, vMin * ih, vMax * ih, 8);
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
                  drawWarpedSubMeshPm(targetCtx, bmp, H, iuA, iuB, ivA, ivB, psxA, psxB, psyA, psyB, 4);
                }
              }
            }
          }
          return;
        }

        targetCtx.save();
        targetCtx.translate(cx - tx * TILE, cy - ty * TILE);
        if (geom.rotation) targetCtx.rotate(rad);

        if (!item.isTiledImage && singleImg) {
          targetCtx.drawImage(singleImg, -boxW / 2, -boxH / 2, boxW, boxH);
        } else if (levelMeta) {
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
                const bmp = await getLocalTileBmp(`${item.id}_${levelMeta.level}_${c}_${r}`);
                if (!bmp) continue;
                const sx = c * ts;
                const sy = r * ts;
                const sw = Math.min(ts, levelMeta.width - sx);
                const sh = Math.min(ts, levelMeta.height - sy);
                const dx = -boxW / 2 + (sx / levelMeta.width) * boxW;
                const dy = -boxH / 2 + (sy / levelMeta.height) * boxH;
                const dw = (sw / levelMeta.width) * boxW;
                const dh = (sh / levelMeta.height) * boxH;
                targetCtx.drawImage(bmp, dx, dy, dw + 0.5, dh + 0.5);
              }
            }
          }
        }

        targetCtx.restore();
      };

      // KML на самом детальном уровне рисуем из исходных фрагментов
      const drawKmlBaseLevel = async (layerRec, tx, ty, z) => {
        const nwLL = unproject3857Px(tx * TILE, ty * TILE, z);
        const seLL = unproject3857Px((tx + 1) * TILE, (ty + 1) * TILE, z);
        const hits = layerRec.queryTiles(seLL.lat, nwLL.lng, nwLL.lat, seLL.lng);
        if (!hits.length) return;

        const urls = [...new Set(hits.map(h => h.href).filter(Boolean))];
        for (let i = 0; i < urls.length; i += 8) {
          await Promise.all(urls.slice(i, i + 8).map(u => getKmlBmp(u)));
        }

        for (const kt of hits) {
          if (!kt.href) continue;
          const bmp = await getKmlBmp(kt.href);
          if (!bmp) continue;
          const p1 = project3857Px(kt.n, kt.w, z);
          const p2 = project3857Px(kt.s, kt.e, z);
          const x = p1.x - tx * TILE;
          const y = p1.y - ty * TILE;
          const w = Math.max(0.5, p2.x - p1.x);
          const h = Math.max(0.5, p2.y - p1.y);
          if (kt.rotation) {
            kmlCtx.save();
            kmlCtx.translate(x + w / 2, y + h / 2);
            kmlCtx.rotate(-kt.rotation * DEG);
            kmlCtx.drawImage(bmp, -w / 2, -h / 2, w, h);
            kmlCtx.restore();
          } else {
            kmlCtx.drawImage(bmp, x, y, w + 0.3, h + 0.3);
          }
        }
      };

      // Нижние зумы KML собираем из 4 дочерних тайлов, без повторной загрузки
      const drawKmlFromChildren = async (layerRec, tx, ty) => {
        const half = TILE / 2;
        for (let j = 0; j < 2; j++) {
          for (let i = 0; i < 2; i++) {
            const blob = layerRec.prevZoomBlobs.get(`${tx * 2 + i}_${ty * 2 + j}`);
            if (!blob) continue;
            const bmp = await createImageBitmap(blob);
            kmlCtx.drawImage(bmp, i * half, j * half, half, half);
            if (bmp.close) bmp.close();
          }
        }
      };

      for (let z = maxZoom; z >= minZoom; z--) {
        if (signal && signal.aborted) throw new Error('cancelled');
        const maxC = (1 << z) - 1;
        const keys = new Set();

        for (const b of allBounds) {
          const nw = project3857Px(b[1][0], b[0][1], z);
          const se = project3857Px(b[0][0], b[1][1], z);
          const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
          const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
          const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
          const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);
          for (let ty = minTy; ty <= maxTy; ty++) {
            for (let tx = minTx; tx <= maxTx; tx++) {
              keys.add(ty * 1048576 + tx);
            }
          }
        }

        const nextBlobs = prepared.map(() => new Map());

        for (const key of keys) {
          if (signal && signal.aborted) throw new Error('cancelled');
          const ty = Math.floor(key / 1048576);
          const tx = key - ty * 1048576;
          const nwLL = unproject3857Px(tx * TILE, ty * TILE, z);
          const seLL = unproject3857Px((tx + 1) * TILE, (ty + 1) * TILE, z);
          const tileBounds = [[seLL.lat, nwLL.lng], [nwLL.lat, seLL.lng]];

          ctx.clearRect(0, 0, TILE, TILE);

          // Слои идут снизу вверх: каждый следующий перекрывает предыдущий
          for (let li = 0; li < prepared.length; li++) {
            const rec = prepared[li];
            const hit = boundsIntersect(rec.bounds, tileBounds);

            if (rec.kind === 'image') {
              if (hit) await drawPlacedImageLayer(rec, tx, ty, z, ctx);
              continue;
            }

            kmlCtx.clearRect(0, 0, TILE, TILE);
            if (z === maxZoom) {
              if (hit) await drawKmlBaseLevel(rec, tx, ty, z);
            } else {
              await drawKmlFromChildren(rec, tx, ty);
            }
            const layerBlob = await canvasToBlobWithCheck(kmlLayerCv, 'image/png');
            if (!layerBlob) continue;
            if (z > minZoom) nextBlobs[li].set(`${tx}_${ty}`, layerBlob);
            ctx.drawImage(kmlLayerCv, 0, 0);
          }

          const outBlob = await canvasToBlobWithCheck(tileCv, mime, 0.9);
          if (outBlob) await builder.addTile(z, tx, ty, outBlob);

          doneCount++;
          if (onProgress && ((doneCount & 7) === 0 || doneCount === totalEst)) {
            onProgress({
              pct: Math.min(94, Math.round((doneCount / totalEst) * 94)),
              text: `Генерация тайлов (z${z}): ${doneCount} / ${totalEst}`
            });
          }
          if (performance.now() - lastYield > 20) {
            await new Promise(r => setTimeout(r, 0));
            lastYield = performance.now();
          }
        }

        prepared.forEach((rec, li) => {
          if (rec.kind === 'kml') rec.prevZoomBlobs = nextBlobs[li];
        });

        if (z === maxZoom) {
          kmlBmpCache.forEach(b => { if (b && b.close) b.close(); });
          kmlBmpCache.clear();
        }
      }

      // Считаем до finish(): SQLite-сборщик очищает список тайлов при записи
      const tileCount = builder.items.length;
      const uniqueCount = builder.uniqueCount;

      if (onProgress) onProgress({ pct: 95, text: `Упаковка архива .${outFormat}…` });
      const archiveBlob = await builder.finish(onProgress);

      return {
        pmtilesBlob: archiveBlob, // имя поля общее с веткой SQLite → PMTiles
        failedTiles: kmlFailedHrefs.size,
        meta: {
          name: mapTitle,
          minZoom,
          maxZoom,
          bounds: unionBounds,
          tileCount,
          uniqueCount,
          format,
          fileSize: archiveBlob.size
        }
      };
    } finally {
      tempObjUrls.forEach(u => URL.revokeObjectURL(u));
      prepared.forEach(rec => { if (rec.prevZoomBlobs) rec.prevZoomBlobs.clear(); });
      localTileCache.forEach(b => { if (b && b.close) b.close(); });
      localTileCache.clear();
      kmlBmpCache.forEach(b => { if (b && b.close) b.close(); });
      kmlBmpCache.clear();
    }
  }

  // =========================================================================
  // UI КОНТРОЛЛЕРЫ: КОНВЕРТЕР (В МЕНЮ ЭКСПОРТА) И URL-ПОДКЛЮЧЕНИЕ (В МЕНЕДЖЕРЕ КАРТ)
  // =========================================================================
  let urlTabInited = false;
  let converterInited = false;
  let busy = false;
  let activeAbortCtl = null;
  let busyChangeCb = null;

  let pickedSqliteFile = null;
  let pickedKmlFiles = [];          // разобранные локальные .kml
  let kmlFileSeq = 0;
  const selectedImageIds = new Set();
  const selectedKmlKeys = new Set(); // 'ov:<id>' или 'file:<n>'
  let inspectedRemoteData = null;

  function setBusyState(isBusy) {
    busy = isBusy;
    const ovSubmit = $('ov-btn-submit');
    if (ovSubmit) ovSubmit.disabled = isBusy;
    const ovCancel = $('ov-btn-cancel');
    if (ovCancel) ovCancel.disabled = isBusy;
    if (typeof busyChangeCb === 'function') {
      try { busyChangeCb(isBusy); } catch (e) {}
    }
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

  function currentConvSource() {
    return $('pmt-conv-source')?.value || 'sqlite';
  }

  function getImageItems() {
    if (!WM.imageOverlay || !WM.imageOverlay.getAllOverlays) return [];
    return WM.imageOverlay.getAllOverlays().filter(it => !it.isMultiTile && it.center);
  }

  function getKmlEntries() {
    const layers = (WM.imageOverlay && WM.imageOverlay.getKmlOverlays)
      ? WM.imageOverlay.getKmlOverlays()
      : [];
    return layers
      .map(it => ({ key: 'ov:' + it.id, item: it, fromFile: false }))
      .concat(pickedKmlFiles.map(f => ({ key: f.key, item: f, fromFile: true })));
  }

  function getSelectedSources() {
    const src = currentConvSource();
    const out = [];
    if (src === 'overlay_image' || src === 'mixed') {
      getImageItems()
        .filter(it => selectedImageIds.has(it.id))
        .forEach(item => out.push({ kind: 'image', item }));
    }
    if (src === 'kml' || src === 'mixed') {
      getKmlEntries()
        .filter(e => selectedKmlKeys.has(e.key))
        .forEach(e => out.push({ kind: 'kml', item: e.item }));
    }
    return out;
  }

  function getSourceBounds(source) {
    return source.kind === 'image'
      ? getPlacedOverlayGeometry(source.item).bounds
      : source.item.bounds;
  }

  function updateSpoilerSummaries(tileCnt = null) {
    const optsSum = $('pmt-opts-summary');
    if (optsSum) {
      const src = currentConvSource();
      if (src === 'sqlite') {
        optsSum.textContent = '.pmtiles';
      } else {
        const ext = $('pmt-out-format')?.value || 'pmtiles';
        const minZ = clamp(parseInt($('pmt-min-zoom')?.value || '11', 10) || 11, 1, 19);
        const maxZ = Math.max(minZ, clamp(parseInt($('pmt-max-zoom')?.value || '15', 10) || 15, 1, 19));
        const cntTxt = (tileCnt != null && tileCnt > 0) ? ` · ~${tileCnt.toLocaleString('ru-RU')}` : '';
        optsSum.textContent = `.${ext} · z${minZ}–${maxZ}${cntTxt}`;
      }
    }

    const destSum = $('pmt-dest-summary');
    if (destSum) {
      const dl = !!$('pmt-out-download')?.checked;
      const add = !!$('pmt-out-add-map')?.checked;
      if (dl && add) destSum.textContent = 'Скачать + На карту';
      else if (dl) destSum.textContent = 'Только скачать';
      else if (add) destSum.textContent = 'Только на карту';
      else destSum.textContent = 'Не выбрано';
    }
  }

  function updateTileEstimateUI() {
    const estEl = $('pmt-tile-estimate');
    const warnEl = $('pmt-conv-warn');
    if (!estEl) return;

    const boundsList = getSelectedSources().map(getSourceBounds).filter(Boolean);

    if (!boundsList.length) {
      estEl.textContent = '';
      if (warnEl) warnEl.hidden = true;
      updateSpoilerSummaries(null);
      return;
    }

    const minZ = clamp(parseInt($('pmt-min-zoom')?.value || '11', 10) || 11, 1, 19);
    let maxZ = clamp(parseInt($('pmt-max-zoom')?.value || '15', 10) || 15, 1, 19);
    if (maxZ < minZ) maxZ = minZ;

    const cnt = countTilesForBoundsList(boundsList, minZ, maxZ);
    estEl.textContent = `📊 Ориентировочно тайлов: ~${cnt.toLocaleString('ru-RU')} шт. (z${minZ}–z${maxZ})`;
    updateSpoilerSummaries(cnt);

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

  function imageRow(it) {
    const prefix = it.isTiledImage ? '🧩 ' : '🖼️ ';
    return {
      set: selectedImageIds,
      key: it.id,
      title: prefix + (it.name || 'Карта'),
      meta: `${Math.round(it.widthMeters)}×${Math.round(it.heightMeters)} м · поворот ${Math.round(it.rotation || 0)}°`
    };
  }

  function kmlRow(entry) {
    const count = entry.item.tiles ? entry.item.tiles.length : 0;
    return {
      set: selectedKmlKeys,
      key: entry.key,
      title: (entry.fromFile ? '📄 ' : '📜 ') + (entry.item.name || 'KML'),
      meta: `${count} тайлов · ${entry.fromFile ? 'локальный файл' : 'слой на карте'}`
    };
  }

  function renderMultiList(boxId, rows, emptyText) {
    const box = $(boxId);
    if (!box) return;
    box.textContent = '';

    if (!rows.length) {
      box.innerHTML = `<div class="hint-text" style="margin:0;">${esc(emptyText)}</div>`;
      return;
    }

    rows.forEach(row => {
      const label = document.createElement('label');
      label.className = 'pmt-multi-item' + (row.set.has(row.key) ? ' is-checked' : '');
      label.innerHTML = `
        <input type="checkbox">
        <span class="pmt-multi-item-info">
          <span class="pmt-multi-item-title">${esc(row.title)}</span>
          <span class="pmt-multi-item-meta">${esc(row.meta)}</span>
        </span>`;
      const chk = label.querySelector('input');
      chk.checked = row.set.has(row.key);
      chk.addEventListener('change', () => {
        if (chk.checked) row.set.add(row.key);
        else row.set.delete(row.key);
        label.classList.toggle('is-checked', chk.checked);
        onSelectionChanged();
      });
      box.appendChild(label);
    });
  }

  function renderSourceLists() {
    const src = currentConvSource();
    const images = getImageItems();
    const kmls = getKmlEntries();

    selectedImageIds.forEach(id => {
      if (!images.some(it => it.id === id)) selectedImageIds.delete(id);
    });
    selectedKmlKeys.forEach(key => {
      if (!kmls.some(e => e.key === key)) selectedKmlKeys.delete(key);
    });

    if (src === 'overlay_image' && images.length === 1) selectedImageIds.add(images[0].id);
    if (src === 'kml' && kmls.length === 1) selectedKmlKeys.add(kmls[0].key);

    if (src === 'overlay_image') {
      renderMultiList('pmt-overlay-list', images.map(imageRow), 'На карте нет размещённых картинок');
    } else if (src === 'kml') {
      renderMultiList('pmt-kml-list', kmls.map(kmlRow), 'Нет KML-слоёв. Добавьте .kml файлы кнопкой ниже');
    } else if (src === 'mixed') {
      renderMultiList('pmt-mixed-list', images.map(imageRow).concat(kmls.map(kmlRow)), 'Нет картинок и KML для сшивки');
    }

    if ($('pmt-kml-file-clear')) $('pmt-kml-file-clear').hidden = !pickedKmlFiles.length;
    onSelectionChanged();
  }

  function onSelectionChanged() {
    const src = currentConvSource();
    const infoIds = { overlay_image: 'pmt-overlay-info', kml: 'pmt-kml-info', mixed: 'pmt-mixed-info' };
    const infoEl = $(infoIds[src]);
    const sources = getSelectedSources();

    if (!sources.length) {
      if (infoEl) infoEl.hidden = true;
      updateTileEstimateUI();
      return;
    }

    const union = unionBoundsList(sources.map(getSourceBounds));
    if (union) {
      const minZ = estimateZoomRangeForBounds(union, 2048).minZoom;
      const maxZ = Math.max(minZ, ...sources.map(s => {
        if (s.kind === 'image') {
          return estimateZoomRangeForBounds(getSourceBounds(s), s.item.origWidth || 2048).maxZoom;
        }
        const rng = estimateZoomRangeForBounds(s.item.bounds, Math.sqrt(s.item.tiles.length) * 256);
        return Math.min(17, Math.max(rng.maxZoom, rng.minZoom + 2));
      }));
      if ($('pmt-min-zoom')) $('pmt-min-zoom').value = minZ;
      if ($('pmt-max-zoom')) $('pmt-max-zoom').value = maxZ;
    }

    const nameInp = $('pmt-conv-name');
    if (nameInp && !nameInp.dataset.userEdited) {
      nameInp.value = sources[0].item.name || 'Карта';
    }

    if (infoEl && union) {
      infoEl.innerHTML =
        `Выбрано: <b>${sources.length}</b><br>` +
        `📍 Область: ${union[0][0].toFixed(4)}..${union[1][0].toFixed(4)}, ${union[0][1].toFixed(4)}..${union[1][1].toFixed(4)}` +
        (sources.length > 1 ? '<br>Порядок наложения — как в списке «Наложенные карты». Локальные .kml рисуются снизу.' : '');
      infoEl.hidden = false;
    }
    updateTileEstimateUI();
  }

  function setAllSelected(checked) {
    const src = currentConvSource();
    if (src === 'overlay_image' || src === 'mixed') {
      selectedImageIds.clear();
      if (checked) getImageItems().forEach(it => selectedImageIds.add(it.id));
    }
    if (src === 'kml' || src === 'mixed') {
      selectedKmlKeys.clear();
      if (checked) getKmlEntries().forEach(e => selectedKmlKeys.add(e.key));
    }
    const boxIds = { overlay_image: 'pmt-overlay-list', kml: 'pmt-kml-list', mixed: 'pmt-mixed-list' };
    $(boxIds[src])?.querySelectorAll('.pmt-multi-item').forEach(label => {
      const chk = label.querySelector('input');
      if (chk) chk.checked = checked;
      label.classList.toggle('is-checked', checked);
    });
    onSelectionChanged();
  }

  function syncOutputExtLabel() {
    const ext = currentConvSource() === 'sqlite' ? 'pmtiles' : ($('pmt-out-format')?.value || 'pmtiles');
    if ($('pmt-out-download-ext')) $('pmt-out-download-ext').textContent = '.' + ext;
    updateSpoilerSummaries();
  }

  function syncConverterSourcePane() {
    const src = currentConvSource();
    if ($('pmt-src-pane-sqlite')) $('pmt-src-pane-sqlite').hidden = (src !== 'sqlite');
    if ($('pmt-src-pane-overlay-image')) $('pmt-src-pane-overlay-image').hidden = (src !== 'overlay_image');
    if ($('pmt-src-pane-kml')) $('pmt-src-pane-kml').hidden = (src !== 'kml');
    if ($('pmt-src-pane-mixed')) $('pmt-src-pane-mixed').hidden = (src !== 'mixed');
    if ($('pmt-kml-proxy-wrap')) $('pmt-kml-proxy-wrap').hidden = (src !== 'kml' && src !== 'mixed');
    if ($('pmt-render-opts-wrap')) $('pmt-render-opts-wrap').hidden = (src === 'sqlite');
    if ($('pmt-spoiler-opts')) $('pmt-spoiler-opts').hidden = (src === 'sqlite');
    if ($('pmt-conv-warn')) $('pmt-conv-warn').hidden = true;

    syncOutputExtLabel();
    if (src !== 'sqlite') renderSourceLists();
    else updateTileEstimateUI();
  }

  function clearUrlInspect() {
    if (inspectedRemoteData && inspectedRemoteData.reader && inspectedRemoteData.reader.close) {
      inspectedRemoteData.reader.close();
    }
    inspectedRemoteData = null;
    if ($('pmt-url-meta')) $('pmt-url-meta').hidden = true;
    if ($('pmt-url-warn')) $('pmt-url-warn').hidden = true;
  }

  function resetUrlTab() {
    clearUrlInspect();
    if ($('pmt-url-input')) $('pmt-url-input').value = '';
    if ($('pmt-btn-clear-url')) $('pmt-btn-clear-url').hidden = true;
    if ($('pmt-url-kind')) $('pmt-url-kind').value = 'overlay';
    if ($('pmt-url-opacity')) $('pmt-url-opacity').value = 85;
    updateOpacityDisplay('pmt-url-opacity', 'pmt-url-opacity-val');
    syncRoleOpts('pmt-url-kind', 'pmt-url-opacity-wrap', 'pmt-url-blend-wrap');
    if ($('pmt-url-blend')) $('pmt-url-blend').value = 'normal';
  }

  function resetConverter() {
    if (activeAbortCtl) {
      activeAbortCtl.abort();
      activeAbortCtl = null;
    }
    setBusyState(false);

    pickedSqliteFile = null;
    pickedKmlFiles = [];
    selectedImageIds.clear();
    selectedKmlKeys.clear();

    if ($('pmt-conv-name')) {
      $('pmt-conv-name').value = '';
      delete $('pmt-conv-name').dataset.userEdited;
    }
    if ($('pmt-sqlite-file')) $('pmt-sqlite-file').value = '';
    if ($('pmt-sqlite-clear')) $('pmt-sqlite-clear').hidden = true;
    if ($('pmt-sqlite-info')) $('pmt-sqlite-info').hidden = true;
    if ($('pmt-sqlite-scheme-wrap')) $('pmt-sqlite-scheme-wrap').hidden = true;

    if ($('pmt-kml-file-input')) $('pmt-kml-file-input').value = '';
    if ($('pmt-kml-file-clear')) $('pmt-kml-file-clear').hidden = true;
    if ($('pmt-kml-info')) $('pmt-kml-info').hidden = true;
    if ($('pmt-overlay-info')) $('pmt-overlay-info').hidden = true;
    if ($('pmt-mixed-info')) $('pmt-mixed-info').hidden = true;
    if ($('pmt-out-format')) $('pmt-out-format').value = 'pmtiles';

    if ($('pmt-conv-warn')) $('pmt-conv-warn').hidden = true;
    if ($('pmt-conv-progress-wrap')) $('pmt-conv-progress-wrap').hidden = true;
    if ($('pmt-conv-progress-bar')) $('pmt-conv-progress-bar').style.width = '0%';

    if ($('pmt-out-download')) $('pmt-out-download').checked = true;
    if ($('pmt-out-add-map')) $('pmt-out-add-map').checked = true;
    if ($('pmt-conv-map-opts')) $('pmt-conv-map-opts').hidden = false;
    if ($('pmt-conv-kind')) $('pmt-conv-kind').value = 'overlay';
    if ($('pmt-conv-opacity')) $('pmt-conv-opacity').value = 85;
    updateOpacityDisplay('pmt-conv-opacity', 'pmt-conv-opacity-val');
    syncRoleOpts('pmt-conv-kind', 'pmt-conv-opacity-wrap', 'pmt-conv-blend-wrap');
    if ($('pmt-conv-blend')) $('pmt-conv-blend').value = 'normal';

    if ($('pmt-conv-source')) $('pmt-conv-source').value = 'sqlite';
    syncConverterSourcePane();
    updateSpoilerSummaries();
  }

  function buildConverterDom(containerEl) {
    if (!containerEl) return;
    if ($('pmt-pane-convert')) {
      if ($('pmt-pane-convert').parentElement !== containerEl) {
        containerEl.appendChild($('pmt-pane-convert'));
      }
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = 'pmt-pane-convert';
    wrap.innerHTML = `
      <div class="ea-card">
        <div class="ea-field" style="margin-bottom:8px;">
          <label for="pmt-conv-source">Источник для конвертации и сшивки</label>
          <select id="pmt-conv-source">
            <option value="sqlite">📦 Файл .mbtiles / .sqlitedb → .pmtiles</option>
            <option value="overlay_image">🗺️ Картинки с карты (одна или сшивка)</option>
            <option value="kml">🌐 Многотайловые .kml (один или сшивка)</option>
            <option value="mixed">🧩 Сшивка: Картинки + KML вместе</option>
          </select>
        </div>

        <!-- Источник 1: .mbtiles / .sqlitedb -->
        <div id="pmt-src-pane-sqlite">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:12px; font-weight:600;">Файл .mbtiles или .sqlitedb:</span>
            <button type="button" id="pmt-sqlite-clear" class="btn-link" style="font-size:11px;" hidden>✕ Очистить</button>
          </div>
          <input type="file" id="pmt-sqlite-file" accept=".mbtiles,.sqlitedb,.sqlite,.db" style="display:none;">
          <button type="button" id="pmt-btn-pick-sqlite" class="btn btn-secondary" style="width:100%; padding:8px 10px; font-weight:600; font-size:12.5px;">
            📂 Выбрать .mbtiles / .sqlitedb
          </button>
          <div id="pmt-sqlite-info" class="ov-file-meta-badge" style="margin-top:8px;" hidden></div>
          <div id="pmt-sqlite-scheme-wrap" class="form-group" style="margin-top:8px; margin-bottom:0;" hidden>
            <label for="pmt-sqlite-zoom-scheme">Схема зумов (.sqlitedb):</label>
            <select id="pmt-sqlite-zoom-scheme" class="styled-select">
              <option value="auto" selected>⚡ Автоопределение (RMaps / XYZ)</option>
              <option value="rmaps">RMaps / OsmAnd / SAS.Planet (17 − z)</option>
              <option value="xyz">Стандартная (XYZ)</option>
            </select>
          </div>
        </div>

        <!-- Источник 2: Размещённые картинки -->
        <div id="pmt-src-pane-overlay-image" hidden>
          <div class="pmt-multi-head">
            <span style="font-size:12px; font-weight:700;">Картинки на карте:</span>
            <div class="pmt-multi-actions">
              <button type="button" id="pmt-overlay-all" class="btn-link" style="font-size:11px;">Все</button>
              <span style="color:var(--text-muted);">·</span>
              <button type="button" id="pmt-overlay-none" class="btn-link" style="font-size:11px;">Снять</button>
              <button type="button" id="pmt-overlay-refresh" class="btn-link" style="font-size:11px;" title="Обновить список">🔄</button>
            </div>
          </div>
          <div id="pmt-overlay-list" class="pmt-multi-list"></div>
          <div id="pmt-overlay-info" class="ov-file-meta-badge" style="margin-top:8px;" hidden></div>
        </div>

        <!-- Источник 3: Многотайловые KML -->
        <div id="pmt-src-pane-kml" hidden>
          <div class="pmt-multi-head">
            <span style="font-size:12px; font-weight:700;">Многотайловые KML:</span>
            <div class="pmt-multi-actions">
              <button type="button" id="pmt-kml-all" class="btn-link" style="font-size:11px;">Все</button>
              <span style="color:var(--text-muted);">·</span>
              <button type="button" id="pmt-kml-none" class="btn-link" style="font-size:11px;">Снять</button>
              <button type="button" id="pmt-kml-file-clear" class="btn-link" style="font-size:11px;" hidden title="Удалить загруженные .kml файлы">✕ Файлы</button>
            </div>
          </div>
          <div id="pmt-kml-list" class="pmt-multi-list"></div>
          <input type="file" id="pmt-kml-file-input" accept=".kml" multiple style="display:none;">
          <button type="button" id="pmt-btn-pick-kml" class="btn btn-secondary" style="width:100%; padding:7px 10px; font-size:12px; margin-top:6px;">
            📄 Добавить локальные файлы .kml
          </button>
          <div id="pmt-kml-info" class="ov-file-meta-badge" style="margin-top:8px;" hidden></div>
        </div>

        <!-- Источник 4: Смешанная сшивка -->
        <div id="pmt-src-pane-mixed" hidden>
          <div class="pmt-multi-head">
            <span style="font-size:12px; font-weight:700;">Слои для сшивки в одну карту:</span>
            <div class="pmt-multi-actions">
              <button type="button" id="pmt-mixed-all" class="btn-link" style="font-size:11px;">Все</button>
              <span style="color:var(--text-muted);">·</span>
              <button type="button" id="pmt-mixed-none" class="btn-link" style="font-size:11px;">Снять</button>
              <button type="button" id="pmt-mixed-refresh" class="btn-link" style="font-size:11px;" title="Обновить список">🔄</button>
            </div>
          </div>
          <div id="pmt-mixed-list" class="pmt-multi-list"></div>
          <button type="button" id="pmt-mixed-pick-kml" class="btn btn-secondary" style="width:100%; padding:7px 10px; font-size:12px; margin-top:6px;">
            📄 Добавить .kml файлы к сшивке
          </button>
          <div id="pmt-mixed-info" class="ov-file-meta-badge" style="margin-top:8px;" hidden></div>
        </div>
      </div>

      <!-- СПОЙЛЕР 1: Параметры архива и тайлов (скрыт для SQLite -> PMTiles) -->
      <details class="ea-spoiler" id="pmt-spoiler-opts" hidden>
        <summary class="ea-spoiler-summary">
          <span class="ea-spoiler-title">⚙️ Формат, зумы и тайлы</span>
          <span class="ea-spoiler-meta" id="pmt-opts-summary">.pmtiles</span>
          <span class="chevron">▼</span>
        </summary>
        <div class="ea-spoiler-body">
          <div id="pmt-render-opts-wrap">
            <div id="pmt-out-format-wrap" class="form-group" style="margin-bottom:8px;">
              <label for="pmt-out-format" style="font-weight:700;">Формат итогового файла:</label>
              <select id="pmt-out-format" class="styled-select">
                <option value="pmtiles" selected>📦 .pmtiles (PMTiles v3)</option>
                <option value="mbtiles">🗄️ .mbtiles (MBTiles 1.3 SQLite)</option>
                <option value="sqlitedb">📱 .sqlitedb (RMaps / OsmAnd / Locus)</option>
              </select>
            </div>
            <div class="ctm-grid-3" style="margin-bottom:6px;">
              <div class="form-group" style="margin:0;">
                <label for="pmt-min-zoom">Мин. зум:</label>
                <input type="number" id="pmt-min-zoom" class="styled-input" min="1" max="19" value="11">
              </div>
              <div class="form-group" style="margin:0;">
                <label for="pmt-max-zoom">Макс. зум:</label>
                <input type="number" id="pmt-max-zoom" class="styled-input" min="1" max="19" value="15">
              </div>
              <div class="form-group" style="margin:0;">
                <label for="pmt-tile-format">Сжатие:</label>
                <select id="pmt-tile-format" class="styled-select">
                  <option value="image/webp" selected>WebP</option>
                  <option value="image/png">PNG</option>
                  <option value="image/jpeg">JPEG</option>
                </select>
              </div>
            </div>
            <div id="pmt-tile-estimate" class="hint-text" style="margin:0; font-weight:600;"></div>
          </div>

          <div id="pmt-kml-proxy-wrap" hidden>
            <label class="toggle-item" style="margin:0;">
              <div>
                <span style="font-size:12px; font-weight:600; display:block;">CORS-прокси при блокировке тайлов KML</span>
                <small class="hint-text">Резервная загрузка фрагментов, если сервер KML запрещает прямой экспорт</small>
              </div>
              <input type="checkbox" id="pmt-kml-use-proxy" checked>
              <span class="toggle-switch"></span>
            </label>
          </div>
        </div>
      </details>

      <!-- СПОЙЛЕР 2: Имя, сохранение и подключение на карту -->
      <details class="ea-spoiler" id="pmt-spoiler-dest">
        <summary class="ea-spoiler-summary">
          <span class="ea-spoiler-title">💾 Сохранение и добавление на карту</span>
          <span class="ea-spoiler-meta" id="pmt-dest-summary">Скачать + На карту</span>
          <span class="chevron">▼</span>
        </summary>
        <div class="ea-spoiler-body">
          <div class="form-group" style="margin-bottom:4px;">
            <label for="pmt-conv-name">Название файла / карты (необязательно):</label>
            <input type="text" id="pmt-conv-name" class="styled-input" maxlength="80" placeholder="Возьмётся из источника">
          </div>

          <label class="toggle-item" style="margin-bottom:2px;">
            <span style="font-size:12.5px; font-weight:600;">💾 Скачать готовый файл <b id="pmt-out-download-ext">.pmtiles</b></span>
            <input type="checkbox" id="pmt-out-download" checked>
            <span class="toggle-switch"></span>
          </label>
          <label class="toggle-item" style="margin-bottom:2px;">
            <span style="font-size:12.5px; font-weight:600;">🗺️ Сразу подключить на карту</span>
            <input type="checkbox" id="pmt-out-add-map" checked>
            <span class="toggle-switch"></span>
          </label>

          <div id="pmt-conv-map-opts" style="padding-top:6px; border-top:1px dashed var(--border);">
            <div class="ctm-grid-2" style="margin-bottom:6px;">
              <div class="form-group" style="margin:0;">
                <label for="pmt-conv-kind">Режим на карте:</label>
                <select id="pmt-conv-kind" class="styled-select">
                  <option value="overlay" selected>🧩 Слой поверх</option>
                  <option value="base">🗺️ Подложка</option>
                </select>
              </div>
              <div class="form-group" style="margin:0;" id="pmt-conv-blend-wrap">
                <label for="pmt-conv-blend">Смешивание:</label>
                <select id="pmt-conv-blend" class="styled-select">
                  <option value="normal" selected>Normal</option>
                  <option value="multiply">Multiply</option>
                  <option value="screen">Screen</option>
                  <option value="overlay">Overlay</option>
                </select>
              </div>
            </div>
            <div class="style-row" id="pmt-conv-opacity-wrap" style="margin:0;">
              <label for="pmt-conv-opacity">Прозрачность: <b id="pmt-conv-opacity-val">85%</b></label>
              <input type="range" id="pmt-conv-opacity" min="10" max="100" step="5" value="85" class="styled-range">
            </div>
          </div>
        </div>
      </details>

      <div id="pmt-conv-warn" class="hint-text-warn" style="margin-top:8px; line-height:1.4;" hidden></div>

      <div class="progress-wrap" id="pmt-conv-progress-wrap" style="margin-top:8px;" hidden>
        <div class="progress-track">
          <div id="pmt-conv-progress-bar" class="progress-fill"></div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div id="pmt-conv-progress-status" class="progress-status" style="margin:0;">Подготовка…</div>
          <button type="button" id="pmt-conv-cancel-btn" class="btn btn-secondary" style="font-size:11px; padding:3px 8px;">⏹ Отмена</button>
        </div>
      </div>
    `;
    containerEl.appendChild(wrap);
  }

  function initUrlTabOnce() {
    if (urlTabInited) return;
    urlTabInited = true;
    ensureStyles();

    $('pmt-btn-open-url-manager')?.addEventListener('click', () => {
      openUrlManager();
    });
    updateUrlHistoryBadge();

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

  function initConverterEventsOnce() {
    if (converterInited) return;
    converterInited = true;
    ensureStyles();

    $('pmt-conv-source')?.addEventListener('change', syncConverterSourcePane);

    $('pmt-conv-name')?.addEventListener('input', (e) => {
      e.target.dataset.userEdited = e.target.value.trim() ? '1' : '';
    });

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
      const nameInp = $('pmt-conv-name');
      if (nameInp && !nameInp.dataset.userEdited) {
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

    // 2. Мультивыбор картинок и KML
    ['overlay', 'kml', 'mixed'].forEach(kind => {
      $(`pmt-${kind}-all`)?.addEventListener('click', () => setAllSelected(true));
      $(`pmt-${kind}-none`)?.addEventListener('click', () => setAllSelected(false));
    });
    $('pmt-overlay-refresh')?.addEventListener('click', renderSourceLists);
    $('pmt-mixed-refresh')?.addEventListener('click', renderSourceLists);

    // 3. Локальные .kml файлы
    $('pmt-btn-pick-kml')?.addEventListener('click', () => $('pmt-kml-file-input')?.click());
    $('pmt-mixed-pick-kml')?.addEventListener('click', () => $('pmt-kml-file-input')?.click());
    $('pmt-kml-file-input')?.addEventListener('change', async e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      const rejected = [];
      for (const f of files) {
        try {
          const parsed = WM.imageOverlay.parseKmlGroundOverlay(await f.text());
          if (!parsed || !parsed.isMultiTile) {
            rejected.push(f.name);
            continue;
          }
          const key = 'file:' + (++kmlFileSeq);
          pickedKmlFiles.push({
            key,
            name: parsed.name || f.name.replace(/\.[^/.]+$/, ''),
            tiles: parsed.tiles,
            bounds: parsed.bounds
          });
          selectedKmlKeys.add(key);
        } catch (err) {
          rejected.push(f.name);
        }
      }
      renderSourceLists();
      if (rejected.length) {
        alert('Не являются многотайловыми KML: ' + rejected.join(', '));
      }
    });
    $('pmt-kml-file-clear')?.addEventListener('click', () => {
      pickedKmlFiles.forEach(f => selectedKmlKeys.delete(f.key));
      pickedKmlFiles = [];
      renderSourceLists();
    });

    // 4. Параметры зума и вывода
    $('pmt-min-zoom')?.addEventListener('change', updateTileEstimateUI);
    $('pmt-max-zoom')?.addEventListener('change', updateTileEstimateUI);
    $('pmt-out-format')?.addEventListener('change', syncOutputExtLabel);

    $('pmt-out-download')?.addEventListener('change', () => updateSpoilerSummaries());
    $('pmt-out-add-map')?.addEventListener('change', e => {
      if ($('pmt-conv-map-opts')) $('pmt-conv-map-opts').hidden = !e.target.checked;
      updateSpoilerSummaries();
    });
    $('pmt-conv-kind')?.addEventListener('change', () => syncRoleOpts('pmt-conv-kind', 'pmt-conv-opacity-wrap', 'pmt-conv-blend-wrap'));
    $('pmt-conv-opacity')?.addEventListener('input', () => updateOpacityDisplay('pmt-conv-opacity', 'pmt-conv-opacity-val'));

    $('pmt-conv-cancel-btn')?.addEventListener('click', () => {
      if (activeAbortCtl) activeAbortCtl.abort();
    });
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

  async function handleUrlSubmit({ nameInput, modal, resetModal } = {}) {
    if (busy) return;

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
      inspectedRemoteData = null;
      if (modal) modal.classList.remove('open');
      if (typeof resetModal === 'function') resetModal();
      WM.ui?.showToast?.(`🌐 PMTiles «${added.name}» подключён по ссылке!`);
    } catch (err) {
      alert('Ошибка подключения PMTiles: ' + (err.message || err));
    } finally {
      setBusyState(false);
    }
  }

  async function runConverter({ onBusyChange, onDone } = {}) {
    if (busy) return;
    if (typeof onBusyChange === 'function') busyChangeCb = onBusyChange;

    const wantDownload = !!$('pmt-out-download')?.checked;
    const wantAddMap = !!$('pmt-out-add-map')?.checked;
    if (!wantDownload && !wantAddMap) {
      alert('Выберите хотя бы одно действие: скачать файл или подключить на карту.');
      return;
    }

    const src = currentConvSource();
    const nameInp = $('pmt-conv-name');
    const customName = (nameInp?.value.trim()) || '';
    const progWrap = $('pmt-conv-progress-wrap');
    const progBar = $('pmt-conv-progress-bar');
    const progStatus = $('pmt-conv-progress-status');

    const updateProg = (pct, text) => {
      if (progWrap) progWrap.hidden = false;
      if (progBar) progBar.style.width = `${clamp(pct || 0, 0, 100)}%`;
      if (progStatus) progStatus.textContent = text || '';
    };

    const outExt = src === 'sqlite' ? 'pmtiles' : ($('pmt-out-format')?.value || 'pmtiles');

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
      } else {
        const sources = getSelectedSources();
        if (!sources.length) {
          alert('Отметьте хотя бы одну картинку или KML');
          return;
        }
        const minZoom = clamp(parseInt($('pmt-min-zoom')?.value || '11', 10) || 11, 1, 19);
        const maxZoom = clamp(parseInt($('pmt-max-zoom')?.value || '15', 10) || 15, minZoom, 19);
        const cnt = countTilesForBoundsList(sources.map(getSourceBounds), minZoom, maxZoom);

        if (cnt > 12000 && !confirm(`Будет сгенерировано ~${cnt.toLocaleString('ru-RU')} тайлов. Это может занять много времени и памяти. Продолжить?`)) {
          return;
        }

        const mime = $('pmt-tile-format')?.value || 'image/webp';
        const useProxy = $('pmt-kml-use-proxy') ? $('pmt-kml-use-proxy').checked : true;
        baseFilename = customName || sources[0].item.name || 'map';
        updateProg(2, 'Подготовка слоёв…');

        result = await convertSourcesToArchive(
          sources,
          { minZoom, maxZoom, mime, outFormat: outExt, useProxy, name: baseFilename },
          p => updateProg(p.pct, p.text),
          activeAbortCtl.signal
        );
      }

      if (!result || !result.pmtilesBlob) {
        throw new Error('Не удалось сформировать файл карты');
      }

      const safeFileBase = (baseFilename || 'map').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'map';

      if (wantDownload) {
        updateProg(98, `Сохранение файла .${outExt}…`);
        downloadBlob(result.pmtilesBlob, `${safeFileBase}.${outExt}`);
      }

      if (wantAddMap) {
        updateProg(99, 'Подключение карты в приложение…');
        const pmFile = new File([result.pmtilesBlob], `${safeFileBase}.${outExt}`, {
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
        `✅ .${outExt} готов: ${meta.tileCount || 0} тайлов · ${formatBytes(result.pmtilesBlob.size)}${warnFail}`,
        3200
      );

      if (typeof onDone === 'function') onDone(result);
    } catch (err) {
      if ((err && err.message === 'cancelled') || activeAbortCtl?.signal.aborted) {
        WM.ui?.showToast?.('⏹️ Конвертация отменена');
      } else {
        alert('Ошибка конвертации: ' + (err && err.message ? err.message : err));
      }
    } finally {
      activeAbortCtl = null;
      setBusyState(false);
      if (progWrap) progWrap.hidden = true;
      if (progBar) progBar.style.width = '0%';
    }
  }

  function abortConverter() {
    if (activeAbortCtl) activeAbortCtl.abort();
  }

  function mountConverterUI(containerEl, onBusyChange) {
    if (typeof onBusyChange === 'function') busyChangeCb = onBusyChange;
    buildConverterDom(containerEl);
    initConverterEventsOnce();
    syncConverterSourcePane();
  }

  function onConverterActivated(containerEl, onBusyChange) {
    mountConverterUI(containerEl, onBusyChange);
    if (currentConvSource() !== 'sqlite') {
      renderSourceLists();
    } else {
      updateSpoilerSummaries();
    }
  }

  function onUrlTabActivated() {
    initUrlTabOnce();
    updateUrlHistoryBadge();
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
      initUrlTabOnce();
      initUrlManagerOnce();
      updateUrlHistoryBadge();
    });
  } else {
    initUrlTabOnce();
    initUrlManagerOnce();
    updateUrlHistoryBadge();
  }

  WM.pmtilesTools = {
    init: () => {
      initUrlTabOnce();
      initUrlManagerOnce();
    },
    onUrlTabActivated,
    resetUrlTab,
    handleUrlSubmit,
    mountConverterUI,
    onConverterActivated,
    resetConverter,
    runConverter,
    abortConverter,
    onTabActivated: onUrlTabActivated,
    reset: resetConverter,
    isBusy: () => busy,
    openUrlManager,
    closeUrlManager,
    isUrlManagerOpen: () => !!$('modal-pmtiles-url-manager')?.classList.contains('open'),
    PMTilesStreamBuilder,
    SqliteTileArchiveBuilder,
    convertPlacedImageToPMTiles,
    convertKmlToPMTiles
  };
})();