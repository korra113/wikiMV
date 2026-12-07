(function () {
  const WM = window.WM = window.WM || {};

  const DB_NAME = 'WM_OfflineArchives_DB';
  const DB_VER = 1;
  const STORE_ARCHIVES = 'archives';

  const WEB_PMTILES_IDB_LIMIT = 200 * 1024 * 1024; // 200 МБ — копируем в IDB, если нет FileHandle
  const DEFAULT_TILE_SIZE = 256;

  // Защитный лимит для .mbtiles / .sqlitedb в веб-версии (чтобы не ронять вкладку)
  function getWebSqliteLimitBytes() {
    const devMem = navigator.deviceMemory || 4;
    const isMob = !!(window.L && L.Browser && L.Browser.mobile) || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMob || devMem <= 3) {
      return 64 * 1024 * 1024; // 64 МБ
    }
    return 150 * 1024 * 1024; // 150 МБ
  }

  function isNativeApk() {
    return !!(window.AndroidBridge && typeof window.AndroidBridge.pickOfflineMapFile === 'function');
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({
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

// =========================================================================
  // 1 & 2. WEB WORKER: PMTILES v3 + SQLITE3 B-TREE READER + IMAGEBITMAP
  // =========================================================================
  function offlineArchiveWorkerMain() {
    function tileXToLon(x, z) {
      return (x / Math.pow(2, z)) * 360 - 180;
    }

    function tileYToLat(y, z) {
      const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
      return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    }

    function sniffImageMime(u8) {
      if (!u8 || u8.length < 4) return 'application/octet-stream';
      if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return 'image/png';
      if (u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) return 'image/jpeg';
      if (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46) return 'image/gif';
      if (u8.length >= 12 &&
          u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
          u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) {
        return 'image/webp';
      }
      return 'image/png';
    }

    async function gunzipUint8(u8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Браузер не поддерживает DecompressionStream (gzip)');
      }
      const ds = new DecompressionStream('gzip');
      const stream = new Blob([u8]).stream().pipeThrough(ds);
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    }

    // --- PMTiles v3 ---
    function rotateHilbert(n, x, y, rx, ry) {
      if (ry === 0) {
        if (rx !== 0) return [n - 1 - y, n - 1 - x];
        return [y, x];
      }
      return [x, y];
    }

    function zxyToTileId(z, x, y) {
      if (z > 26) throw new Error('Zoom > 26 не поддерживается');
      const pow2z = Math.pow(2, z);
      if (x < 0 || y < 0 || x >= pow2z || y >= pow2z) return -1;
      let acc = (pow2z * pow2z - 1) / 3;
      let a = z - 1;
      let tx = x;
      let ty = y;
      for (let s = Math.pow(2, a); s >= 1; s /= 2) {
        const rx = tx & s;
        const ry = ty & s;
        acc += ((3 * rx) ^ ry) * Math.pow(2, a);
        [tx, ty] = rotateHilbert(s, tx, ty, rx, ry);
        a--;
      }
      return acc;
    }

    function readUint64LE(dv, offset) {
      const lo = dv.getUint32(offset, true);
      const hi = dv.getUint32(offset + 4, true);
      return hi * 4294967296 + lo;
    }

    function readVarintLE(u8, state) {
      let val = 0;
      let mul = 1;
      while (state.pos < u8.length) {
        const b = u8[state.pos++];
        val += (b & 0x7f) * mul;
        if ((b & 0x80) === 0) return val;
        mul *= 128;
      }
      return val;
    }

    function deserializePmDirectory(u8) {
      const state = { pos: 0 };
      const numEntries = readVarintLE(u8, state);
      const entries = new Array(numEntries);
      let lastId = 0;

      for (let i = 0; i < numEntries; i++) {
        lastId += readVarintLE(u8, state);
        entries[i] = { tileId: lastId, offset: 0, length: 0, runLength: 0 };
      }
      for (let i = 0; i < numEntries; i++) {
        entries[i].runLength = readVarintLE(u8, state);
      }
      for (let i = 0; i < numEntries; i++) {
        entries[i].length = readVarintLE(u8, state);
      }
      for (let i = 0; i < numEntries; i++) {
        const tmp = readVarintLE(u8, state);
        if (tmp === 0 && i > 0) {
          entries[i].offset = entries[i - 1].offset + entries[i - 1].length;
        } else {
          entries[i].offset = tmp - 1;
        }
      }
      return entries;
    }

    function findPmEntry(entries, tileId) {
      let m = 0;
      let n = entries.length - 1;
      while (m <= n) {
        const k = (n + m) >> 1;
        const cmp = tileId - entries[k].tileId;
        if (cmp > 0) m = k + 1;
        else if (cmp < 0) n = k - 1;
        else return entries[k];
      }
      if (n >= 0) {
        if (entries[n].runLength === 0) return entries[n];
        if (tileId - entries[n].tileId < entries[n].runLength) return entries[n];
      }
      return null;
    }

    class PMTilesReader {
      constructor(source) {
        if (source && typeof source === 'object' && typeof source.remoteUrl === 'string') {
          this.blob = null;
          this.remoteUrl = source.remoteUrl;
        } else {
          this.blob = source;
          this.remoteUrl = null;
        }
        this.totalSize = this.blob ? this.blob.size : 0;
        this._initSlice = null;
        this._fullBuffer = null;
        this.header = null;
        this.metadata = {};
        this.rootDir = null;
        this.leafCache = new Map();
        this.minZoom = 0;
        this.maxZoom = 18;
        this.bounds = null;
      }

      async _readSlice(offset, length, signal = null) {
        if (length <= 0) return new Uint8Array(0);
        if (this.blob) {
          const ab = await this.blob.slice(offset, offset + length).arrayBuffer();
          return new Uint8Array(ab);
        }
        if (this._fullBuffer) {
          return this._fullBuffer.subarray(offset, offset + length);
        }
        if (this._initSlice && offset + length <= this._initSlice.length) {
          return this._initSlice.subarray(offset, offset + length);
        }

        const end = offset + length - 1;
        const ctl = signal ? null : new AbortController();
        const tm = ctl ? setTimeout(() => ctl.abort(), 15000) : null;
        try {
          const resp = await fetch(this.remoteUrl, {
            mode: 'cors',
            headers: { Range: `bytes=${offset}-${end}` },
            signal: signal || ctl.signal
          });
          if (resp.status === 200) {
            const cl = parseInt(resp.headers.get('Content-Length') || '0', 10);
            if (cl > 16 * 1024 * 1024) {
              throw new Error('Сервер вернул 200 OK вместо 206 Partial Content');
            }
            const full = new Uint8Array(await resp.arrayBuffer());
            return full.subarray(offset, offset + length);
          }
          if (resp.status !== 206) {
            throw new Error(`HTTP ${resp.status}`);
          }
          const ab = await resp.arrayBuffer();
          return new Uint8Array(ab);
        } finally {
          if (tm) clearTimeout(tm);
        }
      }

      async _decompress(u8, compression) {
        if (!compression || compression === 1) return u8;
        if (compression === 2) return await gunzipUint8(u8);
        throw new Error(`Сжатие PMTiles (${compression}) не поддерживается браузером`);
      }

      async _decompressInternal(u8) {
        return this._decompress(u8, this.header ? this.header.internalCompression : 2);
      }

      async _decompressTile(u8) {
        return this._decompress(u8, this.header ? this.header.tileCompression : 1);
      }

      async open() {
        if (this.remoteUrl) {
          const ctl = new AbortController();
          const tm = setTimeout(() => ctl.abort(), 12000);
          try {
            const resp = await fetch(this.remoteUrl, {
              mode: 'cors',
              headers: { Range: 'bytes=0-16383' },
              signal: ctl.signal
            });
            if (resp.status === 206) {
              const cr = resp.headers.get('Content-Range') || '';
              const m = cr.match(/\/(\d+)\s*$/);
              if (m) this.totalSize = parseInt(m[1], 10);
              this._initSlice = new Uint8Array(await resp.arrayBuffer());
              if (!this.totalSize) this.totalSize = this._initSlice.length;
            } else if (resp.status === 200) {
              const cl = parseInt(resp.headers.get('Content-Length') || '0', 10);
              if (cl > 0 && cl <= 16 * 1024 * 1024) {
                this._fullBuffer = new Uint8Array(await resp.arrayBuffer());
                this.totalSize = this._fullBuffer.length;
              } else {
                ctl.abort();
                throw new Error('Сервер вернул 200 OK вместо 206 Partial Content (нет поддержки HTTP Range)');
              }
            } else {
              throw new Error(`Сервер вернул HTTP ${resp.status}`);
            }
          } finally {
            clearTimeout(tm);
          }
        }

        if (this.totalSize < 127) throw new Error('Файл слишком мал для PMTiles');
        const hdrBytes = await this._readSlice(0, 127);
        const magic = String.fromCharCode(...hdrBytes.slice(0, 7));
        if (magic !== 'PMTiles') throw new Error('Неверная сигнатура PMTiles');
        const version = hdrBytes[7];
        if (version !== 3) throw new Error(`Поддерживается только PMTiles v3 (обнаружена v${version})`);

        const dv = new DataView(hdrBytes.buffer, hdrBytes.byteOffset, hdrBytes.byteLength);
        this.header = {
          version,
          rootDirectoryOffset: readUint64LE(dv, 8),
          rootDirectoryLength: readUint64LE(dv, 16),
          jsonMetadataOffset: readUint64LE(dv, 24),
          jsonMetadataLength: readUint64LE(dv, 32),
          leafDirectoriesOffset: readUint64LE(dv, 40),
          leafDirectoriesLength: readUint64LE(dv, 48),
          tileDataOffset: readUint64LE(dv, 56),
          tileDataLength: readUint64LE(dv, 64),
          internalCompression: hdrBytes[97],
          tileCompression: hdrBytes[98],
          tileType: hdrBytes[99],
          minZoom: hdrBytes[100],
          maxZoom: hdrBytes[101],
          bounds: [
            [dv.getInt32(106, true) / 1e7, dv.getInt32(102, true) / 1e7],
            [dv.getInt32(114, true) / 1e7, dv.getInt32(110, true) / 1e7]
          ]
        };

        this.minZoom = this.header.minZoom;
        this.maxZoom = this.header.maxZoom;

        if (this.header.jsonMetadataLength > 0) {
          try {
            const metaRaw = await this._readSlice(this.header.jsonMetadataOffset, this.header.jsonMetadataLength);
            const metaDec = await this._decompressInternal(metaRaw);
            this.metadata = JSON.parse(new TextDecoder('utf-8').decode(metaDec));
          } catch (e) {
            this.metadata = {};
          }
        }

        let bounds = this.header.bounds;
        if (!bounds || bounds[1][0] <= bounds[0][0] || bounds[1][1] <= bounds[0][1]) {
          bounds = null;
        }
        if (!bounds && typeof this.metadata.bounds === 'string') {
          const b = this.metadata.bounds.split(',').map(Number);
          if (b.length === 4 && b.every(isFinite) && b[3] > b[1] && b[2] > b[0]) {
            bounds = [[b[1], b[0]], [b[3], b[2]]];
          }
        }
        this.bounds = bounds;

        if (this.header.rootDirectoryLength > 0) {
          const rootRaw = await this._readSlice(this.header.rootDirectoryOffset, this.header.rootDirectoryLength);
          const rootDec = await this._decompressInternal(rootRaw);
          this.rootDir = deserializePmDirectory(rootDec);
        } else {
          this.rootDir = [];
        }

        const mimeMap = { 1: 'application/x-protobuf', 2: 'image/png', 3: 'image/jpeg', 4: 'image/webp', 5: 'image/avif' };
        const formatMap = { 1: 'mvt', 2: 'png', 3: 'jpg', 4: 'webp', 5: 'avif' };

        return {
          archiveType: 'pmtiles',
          name: this.metadata.name || '',
          minZoom: this.header.minZoom,
          maxZoom: this.header.maxZoom,
          bounds: this.bounds,
          totalSize: this.totalSize,
          tileType: this.header.tileType,
          isVector: this.header.tileType === 1,
          format: formatMap[this.header.tileType] || 'png',
          mime: mimeMap[this.header.tileType] || 'image/png',
          attribution: this.metadata.attribution || ''
        };
      }

      async _getLeafDir(offset, length) {
        const key = `${offset}_${length}`;
        if (this.leafCache.has(key)) {
          const val = this.leafCache.get(key);
          this.leafCache.delete(key);
          this.leafCache.set(key, val);
          return val;
        }
        const raw = await this._readSlice(this.header.leafDirectoriesOffset + offset, length);
        const dec = await this._decompressInternal(raw);
        const dir = deserializePmDirectory(dec);
        if (this.leafCache.size >= 64) {
          const firstKey = this.leafCache.keys().next().value;
          this.leafCache.delete(firstKey);
        }
        this.leafCache.set(key, dir);
        return dir;
      }

      async getTile(z, x, y) {
        if (!this.header || z < this.header.minZoom || z > this.header.maxZoom) return null;
        const tileId = zxyToTileId(z, x, y);
        if (tileId < 0) return null;

        let dir = this.rootDir;
        for (let depth = 0; depth <= 3; depth++) {
          const entry = findPmEntry(dir, tileId);
          if (!entry) return null;
          if (entry.runLength > 0) {
            const raw = await this._readSlice(this.header.tileDataOffset + entry.offset, entry.length);
            const data = await this._decompressTile(raw);
            const mime = this.header.tileType >= 2
              ? (['', '', 'image/png', 'image/jpeg', 'image/webp', 'image/avif'][this.header.tileType] || sniffImageMime(data))
              : sniffImageMime(data);
            return { blob: new Blob([data], { type: mime }), mime };
          }
          dir = await this._getLeafDir(entry.offset, entry.length);
        }
        return null;
      }
    }

    // --- SQLite3 B-Tree ---
    function readSqliteVarint(u8, state) {
      let val = 0;
      for (let i = 0; i < 8; i++) {
        if (state.pos >= u8.length) return val;
        const b = u8[state.pos++];
        val = val * 128 + (b & 0x7f);
        if ((b & 0x80) === 0) return val;
      }
      if (state.pos < u8.length) {
        val = val * 256 + u8[state.pos++];
      }
      return val;
    }

    function decodeRecordHeader(u8, offset) {
      const st = { pos: offset };
      const hdrSize = readSqliteVarint(u8, st);
      const hdrEnd = offset + hdrSize;
      const types = [];
      while (st.pos < hdrEnd && st.pos < u8.length) {
        types.push(readSqliteVarint(u8, st));
      }
      return { types, dataOffset: hdrEnd };
    }

    function serialTypeSize(st) {
      if (st <= 4) return st;
      if (st === 5) return 6;
      if (st === 6 || st === 7) return 8;
      if (st === 8 || st === 9) return 0;
      if (st >= 12) return (st % 2 === 0) ? (st - 12) / 2 : (st - 13) / 2;
      return 0;
    }

    const textDecoder = new TextDecoder('utf-8');

    function readSerialValue(u8, dv, pos, st, skipBlob) {
      if (st === 0) return null;
      if (st === 8) return 0;
      if (st === 9) return 1;
      if (st === 1) return dv.getInt8(pos);
      if (st === 2) return dv.getInt16(pos, false);
      if (st === 3) {
        let v = (u8[pos] << 16) | (u8[pos + 1] << 8) | u8[pos + 2];
        if (v & 0x800000) v -= 0x1000000;
        return v;
      }
      if (st === 4) return dv.getInt32(pos, false);
      if (st === 5) {
        const hi = dv.getInt16(pos, false);
        const lo = dv.getUint32(pos + 2, false);
        return hi * 4294967296 + lo;
      }
      if (st === 6) {
        const hi = dv.getInt32(pos, false);
        const lo = dv.getUint32(pos + 4, false);
        return hi * 4294967296 + lo;
      }
      if (st === 7) return dv.getFloat64(pos, false);
      if (st >= 12 && st % 2 === 0) {
        const len = (st - 12) / 2;
        return skipBlob ? null : u8.slice(pos, pos + len);
      }
      if (st >= 13 && st % 2 === 1) {
        const len = (st - 13) / 2;
        return textDecoder.decode(u8.subarray(pos, pos + len));
      }
      return null;
    }

    function decodeRecord(u8, maxCols = Infinity, skipBlobs = false) {
      const { types, dataOffset } = decodeRecordHeader(u8, 0);
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      let pos = dataOffset;
      const count = Math.min(types.length, maxCols);
      const cols = new Array(count);
      for (let i = 0; i < count; i++) {
        const st = types[i];
        const sz = serialTypeSize(st);
        if (pos + sz > u8.length) {
          cols[i] = null;
          break;
        }
        cols[i] = readSerialValue(u8, dv, pos, st, skipBlobs);
        pos += sz;
      }
      return cols;
    }

    function sqliteTypeRank(v) {
      if (v === null || v === undefined) return 0;
      if (typeof v === 'number') return 1;
      if (typeof v === 'string') return 2;
      return 3;
    }

    function compareSqliteValues(a, b) {
      const ra = sqliteTypeRank(a);
      const rb = sqliteTypeRank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0) return 0;
      if (ra === 1 || ra === 2) return a < b ? -1 : (a > b ? 1 : 0);
      return 0;
    }

    function compareKeyPrefix(recordCols, targetKeys, descFlags) {
      for (let i = 0; i < targetKeys.length; i++) {
        let c = compareSqliteValues(targetKeys[i], recordCols[i]);
        if (descFlags && descFlags[i]) c = -c;
        if (c !== 0) return c;
      }
      return 0;
    }

    function parseTableColumnNames(sql) {
      if (!sql) return [];
      const m = sql.match(/\(([\s\S]+)\)/);
      if (!m) return [];
      const body = m[1];
      const parts = [];
      let depth = 0, cur = '', inQ = null;
      for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (inQ) {
          cur += ch;
          if (ch === inQ) inQ = null;
        } else if (ch === '"' || ch === "'" || ch === '`') {
          inQ = ch;
          cur += ch;
        } else if (ch === '(') {
          depth++;
          cur += ch;
        } else if (ch === ')') {
          depth--;
          cur += ch;
        } else if (ch === ',' && depth === 0) {
          parts.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      if (cur.trim()) parts.push(cur.trim());

      const cols = [];
      for (const p of parts) {
        if (/^(PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(p)) continue;
        const cm = p.match(/^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([a-zA-Z_][a-zA-Z0-9_$]*))/);
        if (cm) {
          cols.push((cm[1] || cm[2] || cm[3] || cm[4]).toLowerCase());
        }
      }
      return cols;
    }

    function parseIndexColumns(sql, tableSql) {
      if (sql) {
        const m = sql.match(/\(([^)]+)\)/);
        if (m) {
          return m[1].split(',').map(s => {
            const desc = /\bDESC\b/i.test(s);
            const cm = s.trim().match(/^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([a-zA-Z_][a-zA-Z0-9_$]*))/);
            return { name: cm ? (cm[1] || cm[2] || cm[3] || cm[4]).toLowerCase() : '', desc };
          }).filter(c => c.name);
        }
      }
      if (tableSql) {
        const pkMatch = tableSql.match(/PRIMARY\s+KEY\s*\(([^)]+)\)/i) || tableSql.match(/UNIQUE\s*\(([^)]+)\)/i);
        if (pkMatch) {
          return pkMatch[1].split(',').map(s => {
            const desc = /\bDESC\b/i.test(s);
            const cm = s.trim().match(/^(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([a-zA-Z_][a-zA-Z0-9_$]*))/);
            return { name: cm ? (cm[1] || cm[2] || cm[3] || cm[4]).toLowerCase() : '', desc };
          }).filter(c => c.name);
        }
      }
      return [];
    }

    class SqliteTileReader {
      constructor(blob, kindHint = '') {
        this.blob = blob;
        this.kindHint = kindHint;
        this.pageSize = 4096;
        this.usableSize = 4096;
        this.pageCache = new Map();
        this.schema = [];
        this.mode = null;
        this.metadata = {};
        this.info = {};
        this.zoomScheme = 'auto';
        this.effectiveScheme = 'xyz';
        this.tilesCols = [];
        this.blobColIdx = -1;
        this.lookupIndex = null;
        this.mapIndex = null;
        this.imagesIndex = null;
        this.fallbackMap = null;
        this.minZoom = 0;
        this.maxZoom = 18;
        this.bounds = null;
      }

      async _readPage(pageNum) {
        if (this.pageCache.has(pageNum)) {
          const v = this.pageCache.get(pageNum);
          this.pageCache.delete(pageNum);
          this.pageCache.set(pageNum, v);
          return v;
        }
        const offset = (pageNum - 1) * this.pageSize;
        const ab = await this.blob.slice(offset, offset + this.pageSize).arrayBuffer();
        const u8 = new Uint8Array(ab);
        const dv = new DataView(ab);
        const rec = { u8, dv };
        if (this.pageCache.size >= 256) {
          const first = this.pageCache.keys().next().value;
          this.pageCache.delete(first);
        }
        this.pageCache.set(pageNum, rec);
        return rec;
      }

      async _assemblePayload(pageRec, payloadOffset, payloadSize, isIndex) {
        const U = this.usableSize;
        const X = isIndex ? (Math.floor((U - 12) * 64 / 255) - 23) : (U - 35);
        const M = Math.floor((U - 12) * 32 / 255) - 23;
        const K = M + ((payloadSize - M) % (U - 4));
        const inlineBytes = payloadSize <= X ? payloadSize : (K <= X ? K : M);

        if (payloadSize <= inlineBytes) {
          return pageRec.u8.subarray(payloadOffset, payloadOffset + payloadSize);
        }

        const out = new Uint8Array(payloadSize);
        out.set(pageRec.u8.subarray(payloadOffset, payloadOffset + inlineBytes), 0);
        let written = inlineBytes;
        let ovPage = pageRec.dv.getUint32(payloadOffset + inlineBytes, false);
        let guard = 0;

        while (ovPage > 0 && written < payloadSize && guard++ < 4096) {
          const ov = await this._readPage(ovPage);
          ovPage = ov.dv.getUint32(0, false);
          const chunk = Math.min(U - 4, payloadSize - written);
          out.set(ov.u8.subarray(4, 4 + chunk), written);
          written += chunk;
        }
        return out;
      }

      async _scanAllRows(rootPage, maxRows = Infinity, skipBlobs = false) {
        const rows = [];
        const stack = [rootPage];
        while (stack.length && rows.length < maxRows) {
          const pNum = stack.pop();
          const page = await this._readPage(pNum);
          const hdrOff = (pNum === 1) ? 100 : 0;
          const flag = page.u8[hdrOff];
          const numCells = page.dv.getUint16(hdrOff + 3, false);

          if (flag === 0x05) {
            const rightChild = page.dv.getUint32(hdrOff + 8, false);
            if (rightChild) stack.push(rightChild);
            const ptrBase = hdrOff + 12;
            for (let i = numCells - 1; i >= 0; i--) {
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const leftChild = page.dv.getUint32(cellOff, false);
              if (leftChild) stack.push(leftChild);
            }
          } else if (flag === 0x0d) {
            const ptrBase = hdrOff + 8;
            for (let i = 0; i < numCells && rows.length < maxRows; i++) {
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const st = { pos: cellOff };
              const payloadSize = readSqliteVarint(page.u8, st);
              const rowid = readSqliteVarint(page.u8, st);
              let cols;
              if (skipBlobs) {
                const inlineLen = Math.min(payloadSize, this.usableSize - 35, page.u8.length - st.pos);
                cols = decodeRecord(page.u8.subarray(st.pos, st.pos + inlineLen), Infinity, true);
              } else {
                const payload = await this._assemblePayload(page, st.pos, payloadSize, false);
                cols = decodeRecord(payload, Infinity, false);
              }
              rows.push({ rowid, cols });
            }
          } else if (flag === 0x02) {
            const rightChild = page.dv.getUint32(hdrOff + 8, false);
            if (rightChild) stack.push(rightChild);
            const ptrBase = hdrOff + 12;
            for (let i = numCells - 1; i >= 0; i--) {
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const leftChild = page.dv.getUint32(cellOff, false);
              if (leftChild) stack.push(leftChild);
            }
          } else if (flag === 0x0a) {
            const ptrBase = hdrOff + 8;
            for (let i = 0; i < numCells && rows.length < maxRows; i++) {
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const st = { pos: cellOff };
              const payloadSize = readSqliteVarint(page.u8, st);
              let cols;
              if (skipBlobs) {
                const inlineLen = Math.min(payloadSize, page.u8.length - st.pos);
                cols = decodeRecord(page.u8.subarray(st.pos, st.pos + inlineLen), Infinity, true);
              } else {
                const payload = await this._assemblePayload(page, st.pos, payloadSize, true);
                cols = decodeRecord(payload, Infinity, false);
              }
              rows.push({ rowid: null, cols });
            }
          }
        }
        return rows;
      }

      async _lookupTableByRowid(rootPage, targetRowid) {
        let pNum = rootPage;
        for (let depth = 0; depth < 16; depth++) {
          const page = await this._readPage(pNum);
          const hdrOff = (pNum === 1) ? 100 : 0;
          const flag = page.u8[hdrOff];
          const numCells = page.dv.getUint16(hdrOff + 3, false);

          if (flag === 0x05) {
            const ptrBase = hdrOff + 12;
            let lo = 0, hi = numCells - 1;
            let nextChild = page.dv.getUint32(hdrOff + 8, false);
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              const cellOff = page.dv.getUint16(ptrBase + mid * 2, false);
              const st = { pos: cellOff + 4 };
              const keyRowid = readSqliteVarint(page.u8, st);
              if (targetRowid <= keyRowid) {
                nextChild = page.dv.getUint32(cellOff, false);
                hi = mid - 1;
              } else {
                lo = mid + 1;
              }
            }
            pNum = nextChild;
          } else if (flag === 0x0d) {
            const ptrBase = hdrOff + 8;
            let lo = 0, hi = numCells - 1;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              const cellOff = page.dv.getUint16(ptrBase + mid * 2, false);
              const st = { pos: cellOff };
              const payloadSize = readSqliteVarint(page.u8, st);
              const rowid = readSqliteVarint(page.u8, st);
              if (targetRowid === rowid) {
                const payload = await this._assemblePayload(page, st.pos, payloadSize, false);
                return decodeRecord(payload, Infinity, false);
              }
              if (targetRowid < rowid) hi = mid - 1;
              else lo = mid + 1;
            }
            return null;
          } else {
            return null;
          }
        }
        return null;
      }

      async _lookupIndexBTree(rootPage, targetKeys, descFlags, wantBlobPayload) {
        let pNum = rootPage;
        for (let depth = 0; depth < 16; depth++) {
          const page = await this._readPage(pNum);
          const hdrOff = (pNum === 1) ? 100 : 0;
          const flag = page.u8[hdrOff];
          const numCells = page.dv.getUint16(hdrOff + 3, false);

          if (flag === 0x02) {
            const ptrBase = hdrOff + 12;
            let lo = 0, hi = numCells - 1;
            let nextChild = page.dv.getUint32(hdrOff + 8, false);
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              const cellOff = page.dv.getUint16(ptrBase + mid * 2, false);
              const st = { pos: cellOff + 4 };
              const payloadSize = readSqliteVarint(page.u8, st);
              const inlineLen = Math.min(payloadSize, page.u8.length - st.pos);
              const keyCols = decodeRecord(page.u8.subarray(st.pos, st.pos + inlineLen), targetKeys.length, true);
              const cmp = compareKeyPrefix(keyCols, targetKeys, descFlags);
              if (cmp === 0) {
                const fullPayload = await this._assemblePayload(page, st.pos, payloadSize, true);
                return decodeRecord(fullPayload, Infinity, !wantBlobPayload);
              }
              if (cmp < 0) {
                nextChild = page.dv.getUint32(cellOff, false);
                hi = mid - 1;
              } else {
                lo = mid + 1;
              }
            }
            pNum = nextChild;
          } else if (flag === 0x0a) {
            const ptrBase = hdrOff + 8;
            let lo = 0, hi = numCells - 1;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              const cellOff = page.dv.getUint16(ptrBase + mid * 2, false);
              const st = { pos: cellOff };
              const payloadSize = readSqliteVarint(page.u8, st);
              const inlineLen = Math.min(payloadSize, page.u8.length - st.pos);
              const keyCols = decodeRecord(page.u8.subarray(st.pos, st.pos + inlineLen), targetKeys.length, true);
              const cmp = compareKeyPrefix(keyCols, targetKeys, descFlags);
              if (cmp === 0) {
                const fullPayload = await this._assemblePayload(page, st.pos, payloadSize, true);
                return decodeRecord(fullPayload, Infinity, !wantBlobPayload);
              }
              if (cmp < 0) hi = mid - 1;
              else lo = mid + 1;
            }
            return null;
          } else {
            return null;
          }
        }
        return null;
      }

      _findBestIndexForCols(tblName, neededColNames, tableEntry) {
        const tableSql = tableEntry.sql || '';
        const isWithoutRowid = /\bWITHOUT\s+ROWID\b/i.test(tableSql);
        const indices = this.schema.filter(s => s.type === 'index' && s.tbl_name === tblName && s.rootpage > 0);

        if (isWithoutRowid) {
          const pkCols = parseIndexColumns(null, tableSql);
          if (pkCols.length >= neededColNames.length && neededColNames.every((n, i) => pkCols[i].name === n)) {
            return {
              rootPage: tableEntry.rootpage,
              cols: pkCols.map(c => c.name),
              descFlags: pkCols.map(c => c.desc),
              withoutRowid: true,
              tableRootPage: tableEntry.rootpage
            };
          }
        }

        for (const idx of indices) {
          const cols = parseIndexColumns(idx.sql, tableSql);
          if (cols.length >= neededColNames.length && neededColNames.every((n, i) => cols[i].name === n)) {
            return {
              rootPage: idx.rootpage,
              cols: cols.map(c => c.name),
              descFlags: cols.map(c => c.desc),
              withoutRowid: false,
              tableRootPage: tableEntry.rootpage
            };
          }
        }
        return null;
      }

      async open(zoomSchemeOverride = 'auto') {
        if (this.blob.size < 100) throw new Error('Файл слишком мал для SQLite');
        const hdrAb = await this.blob.slice(0, 100).arrayBuffer();
        const hdrU8 = new Uint8Array(hdrAb);
        const magic = String.fromCharCode(...hdrU8.slice(0, 15));
        if (magic !== 'SQLite format 3') throw new Error('Файл не является базой данных SQLite 3');

        const hdrDv = new DataView(hdrAb);
        let ps = hdrDv.getUint16(16, false);
        if (ps === 1) ps = 65536;
        this.pageSize = ps;
        this.usableSize = ps - hdrU8[20];

        const rawSchema = await this._scanAllRows(1, 500, false);
        this.schema = rawSchema.map(r => ({
          type: String(r.cols[0] || '').toLowerCase(),
          name: String(r.cols[1] || '').toLowerCase(),
          tbl_name: String(r.cols[2] || '').toLowerCase(),
          rootpage: Number(r.cols[3] || 0),
          sql: String(r.cols[4] || '')
        }));

        const metaTbl = this.schema.find(s => s.type === 'table' && s.name === 'metadata');
        if (metaTbl && metaTbl.rootpage > 0) {
          const metaRows = await this._scanAllRows(metaTbl.rootpage, 200, false);
          for (const r of metaRows) {
            if (r.cols[0] != null) this.metadata[String(r.cols[0]).toLowerCase()] = String(r.cols[1] ?? '');
          }
        }

        const infoTbl = this.schema.find(s => s.type === 'table' && s.name === 'info');
        if (infoTbl && infoTbl.rootpage > 0) {
          const infoCols = parseTableColumnNames(infoTbl.sql);
          const infoRows = await this._scanAllRows(infoTbl.rootpage, 5, false);
          if (infoRows.length) {
            infoCols.forEach((colName, idx) => {
              this.info[colName] = infoRows[0].cols[idx];
            });
          }
        }

        const tilesEntry = this.schema.find(s => (s.type === 'table' || s.type === 'view') && s.name === 'tiles');
        if (!tilesEntry) {
          throw new Error('В базе не найдена таблица tiles (.mbtiles / .sqlitedb)');
        }

        if (tilesEntry.type === 'view') {
          const mapTbl = this.schema.find(s => s.type === 'table' && s.name === 'map');
          const imgTbl = this.schema.find(s => s.type === 'table' && s.name === 'images');
          if (!mapTbl || !imgTbl) throw new Error('Некорректный вид tiles в MBTiles');
          this.mode = 'mbtiles_view';
          this.mapCols = parseTableColumnNames(mapTbl.sql);
          this.imgCols = parseTableColumnNames(imgTbl.sql);
          this.mapIndex = this._findBestIndexForCols('map', ['zoom_level', 'tile_column', 'tile_row'], mapTbl);
          this.imagesIndex = this._findBestIndexForCols('images', ['tile_id'], imgTbl);
          this.mapRootPage = mapTbl.rootpage;
          this.imgRootPage = imgTbl.rootpage;
        } else {
          this.tilesCols = parseTableColumnNames(tilesEntry.sql);
          this.tilesRootPage = tilesEntry.rootpage;
          const isMb = this.tilesCols.includes('zoom_level') && this.tilesCols.includes('tile_column') && this.tilesCols.includes('tile_row');
          const isSq = this.tilesCols.includes('x') && this.tilesCols.includes('y') && this.tilesCols.includes('z');

          if (isMb) {
            this.mode = 'mbtiles';
            this.blobColIdx = this.tilesCols.indexOf('tile_data');
            this.lookupIndex = this._findBestIndexForCols('tiles', ['zoom_level', 'tile_column', 'tile_row'], tilesEntry);
            if (!this.lookupIndex) {
              await this._buildFallbackIndex(tilesEntry.rootpage,
                this.tilesCols.indexOf('zoom_level'),
                this.tilesCols.indexOf('tile_column'),
                this.tilesCols.indexOf('tile_row'));
            }
          } else if (isSq) {
            this.mode = 'sqlitedb';
            this.blobColIdx = this.tilesCols.indexOf('image');
            if (this.blobColIdx === -1) this.blobColIdx = this.tilesCols.indexOf('tile_data');
            this.lookupIndex =
              this._findBestIndexForCols('tiles', ['x', 'y', 'z'], tilesEntry) ||
              this._findBestIndexForCols('tiles', ['z', 'x', 'y'], tilesEntry);
            if (!this.lookupIndex) {
              await this._buildFallbackIndex(tilesEntry.rootpage,
                this.tilesCols.indexOf('z'),
                this.tilesCols.indexOf('x'),
                this.tilesCols.indexOf('y'));
            }
          } else {
            throw new Error('Неизвестная структура таблицы tiles');
          }
        }

        const sampleRoot = this.mode === 'mbtiles_view' ? this.mapRootPage : this.tilesRootPage;
        const sampleCols = this.mode === 'mbtiles_view' ? this.mapCols : this.tilesCols;
        const samples = await this._scanAllRows(sampleRoot, 60, true);

        let sampleMime = 'image/png';
        if (this.mode !== 'mbtiles_view' && samples.length) {
          const firstFull = await this._scanAllRows(sampleRoot, 1, false);
          if (firstFull.length && firstFull[0].cols[this.blobColIdx] instanceof Uint8Array) {
            sampleMime = sniffImageMime(firstFull[0].cols[this.blobColIdx]);
          }
        }

        if (this.mode === 'sqlitedb') {
          const ix = sampleCols.indexOf('x');
          const iy = sampleCols.indexOf('y');
          const iz = sampleCols.indexOf('z');

          let detectedRmaps = false;
          const tn = String(this.info.tilenumbering || '').toLowerCase();
          if (tn === 'bigplanet') detectedRmaps = true;
          else if (tn === 'osm') detectedRmaps = false;
          else {
            for (const r of samples) {
              const x = Number(r.cols[ix]);
              const y = Number(r.cols[iy]);
              const z = Number(r.cols[iz]);
              if (z < 0 || z > 22 || (z >= 0 && z <= 20 && (x >= Math.pow(2, z) || y >= Math.pow(2, z)))) {
                detectedRmaps = true;
                break;
              }
            }
          }
          this._detectedScheme = detectedRmaps ? 'rmaps' : 'xyz';
          this._sqlitedbSamples = { samples, ix, iy, iz };
          this.zoomScheme = zoomSchemeOverride || 'auto';
          this._recomputeSqlitedbBounds();
        } else {
          this.minZoom = this.metadata.minzoom != null ? parseInt(this.metadata.minzoom, 10) : 0;
          this.maxZoom = this.metadata.maxzoom != null ? parseInt(this.metadata.maxzoom, 10) : 18;
          if (this.metadata.bounds) {
            const b = this.metadata.bounds.split(',').map(Number);
            if (b.length === 4 && b.every(isFinite)) {
              this.bounds = [[b[1], b[0]], [b[3], b[2]]];
            }
          }
          if (!this.bounds && samples.length) {
            const iz = sampleCols.indexOf('zoom_level');
            const ix = sampleCols.indexOf('tile_column');
            const iy = sampleCols.indexOf('tile_row');
            let sLat = 90, nLat = -90, wLon = 180, eLon = -180;
            for (const r of samples) {
              const gz = Number(r.cols[iz]);
              const x = Number(r.cols[ix]);
              const tmsY = Number(r.cols[iy]);
              const y = Math.pow(2, gz) - 1 - tmsY;
              wLon = Math.min(wLon, tileXToLon(x, gz));
              eLon = Math.max(eLon, tileXToLon(x + 1, gz));
              nLat = Math.max(nLat, tileYToLat(y, gz));
              sLat = Math.min(sLat, tileYToLat(y + 1, gz));
            }
            if (nLat > sLat && eLon > wLon) {
              this.bounds = [[Math.max(-85.05, sLat), Math.max(-180, wLon)], [Math.min(85.05, nLat), Math.min(180, eLon)]];
            }
          }
        }

        const fmt = String(this.metadata.format || '').toLowerCase();
        const isVector = fmt === 'pbf' || fmt === 'mvt';
        return {
          archiveType: this.mode === 'sqlitedb' ? 'sqlitedb' : 'mbtiles',
          name: this.metadata.name || this.info.desc || '',
          minZoom: this.minZoom,
          maxZoom: this.maxZoom,
          bounds: this.bounds,
          isVector,
          format: fmt || (sampleMime === 'image/jpeg' ? 'jpg' : sampleMime === 'image/webp' ? 'webp' : 'png'),
          mime: sampleMime,
          zoomScheme: this.zoomScheme,
          effectiveScheme: this.effectiveScheme,
          attribution: this.metadata.attribution || ''
        };
      }

      async _buildFallbackIndex(rootPage, iz, ix, iy) {
        this.fallbackMap = new Map();
        const rows = await this._scanAllRows(rootPage, Infinity, true);
        for (const r of rows) {
          const key = `${r.cols[iz]}_${r.cols[ix]}_${r.cols[iy]}`;
          this.fallbackMap.set(key, r.rowid);
        }
      }

      _recomputeSqlitedbBounds() {
        if (this.mode !== 'sqlitedb' || !this._sqlitedbSamples) return;
        const { samples, ix, iy, iz } = this._sqlitedbSamples;

        this.effectiveScheme = (this.zoomScheme === 'rmaps' || this.zoomScheme === 'xyz')
          ? this.zoomScheme
          : (this._detectedScheme || 'xyz');

        const zList = samples.map(r => {
          const rawZ = Number(r.cols[iz]);
          return this.effectiveScheme === 'rmaps' ? (17 - rawZ) : rawZ;
        }).filter(z => z >= 0 && z <= 22);

        let minZ = zList.length ? Math.min(...zList) : 0;
        let maxZ = zList.length ? Math.max(...zList) : 18;

        const infoMin = this.info.minzoom != null ? Number(this.info.minzoom) : NaN;
        const infoMax = this.info.maxzoom != null ? Number(this.info.maxzoom) : NaN;
        if (!isNaN(infoMin) && !isNaN(infoMax)) {
          if (this.effectiveScheme === 'rmaps') {
            const rawMin = samples.length ? Number(samples[0].cols[iz]) : NaN;
            if (!isNaN(rawMin) && rawMin >= Math.min(infoMin, infoMax) && rawMin <= Math.max(infoMin, infoMax)) {
              minZ = Math.min(17 - infoMin, 17 - infoMax);
              maxZ = Math.max(17 - infoMin, 17 - infoMax);
            } else {
              minZ = Math.min(infoMin, infoMax);
              maxZ = Math.max(infoMin, infoMax);
            }
          } else {
            minZ = Math.min(infoMin, infoMax);
            maxZ = Math.max(infoMin, infoMax);
          }
        }
        this.minZoom = Math.max(0, Math.min(20, minZ));
        this.maxZoom = Math.max(this.minZoom, Math.min(22, maxZ));

        let sLat = 90, nLat = -90, wLon = 180, eLon = -180;
        for (const r of samples) {
          const x = Number(r.cols[ix]);
          const y = Number(r.cols[iy]);
          const rawZ = Number(r.cols[iz]);
          const gz = this.effectiveScheme === 'rmaps' ? (17 - rawZ) : rawZ;
          if (gz >= 0 && gz <= 22) {
            wLon = Math.min(wLon, tileXToLon(x, gz));
            eLon = Math.max(eLon, tileXToLon(x + 1, gz));
            nLat = Math.max(nLat, tileYToLat(y, gz));
            sLat = Math.min(sLat, tileYToLat(y + 1, gz));
          }
        }
        if (nLat > sLat && eLon > wLon) {
          this.bounds = [[Math.max(-85.05, sLat), Math.max(-180, wLon)], [Math.min(85.05, nLat), Math.min(180, eLon)]];
        }
      }

      setZoomScheme(scheme) {
        this.zoomScheme = scheme || 'auto';
        if (this.mode === 'sqlitedb') {
          this._recomputeSqlitedbBounds();
        }
      }

      async getTile(z, x, y) {
        let queryKeys;
        let targetColsOrder;
        if (this.mode === 'mbtiles' || this.mode === 'mbtiles_view') {
          const tmsY = Math.pow(2, z) - 1 - y;
          queryKeys = [z, x, tmsY];
          targetColsOrder = ['zoom_level', 'tile_column', 'tile_row'];
        } else {
          const qz = this.effectiveScheme === 'rmaps' ? (17 - z) : z;
          queryKeys = [x, y, qz];
          targetColsOrder = ['x', 'y', 'z'];
        }

        let dataBytes = null;

        if (this.mode === 'mbtiles_view') {
          let tileId = null;
          if (this.mapIndex) {
            const idxRec = await this._lookupIndexBTree(this.mapIndex.rootPage, queryKeys, this.mapIndex.descFlags, false);
            if (idxRec) {
              if (this.mapIndex.withoutRowid) {
                const idIdx = this.mapCols.indexOf('tile_id');
                tileId = idxRec[idIdx];
              } else {
                const rowid = idxRec[idxRec.length - 1];
                const rowCols = await this._lookupTableByRowid(this.mapRootPage, rowid);
                if (rowCols) tileId = rowCols[this.mapCols.indexOf('tile_id')];
              }
            }
          }
          if (tileId != null && this.imagesIndex) {
            const imgIdxRec = await this._lookupIndexBTree(this.imagesIndex.rootPage, [tileId], this.imagesIndex.descFlags, this.imagesIndex.withoutRowid);
            if (imgIdxRec) {
              if (this.imagesIndex.withoutRowid) {
                dataBytes = imgIdxRec[this.imgCols.indexOf('tile_data')];
              } else {
                const rowid = imgIdxRec[imgIdxRec.length - 1];
                const imgRow = await this._lookupTableByRowid(this.imgRootPage, rowid);
                if (imgRow) dataBytes = imgRow[this.imgCols.indexOf('tile_data')];
              }
            }
          }
        } else if (this.lookupIndex) {
          const keyMap = {};
          targetColsOrder.forEach((name, i) => { keyMap[name] = queryKeys[i]; });
          const orderedKeys = this.lookupIndex.cols.slice(0, 3).map(c => keyMap[c]);
          const idxRec = await this._lookupIndexBTree(
            this.lookupIndex.rootPage,
            orderedKeys,
            this.lookupIndex.descFlags,
            this.lookupIndex.withoutRowid
          );
          if (idxRec) {
            if (this.lookupIndex.withoutRowid) {
              dataBytes = idxRec[this.blobColIdx];
            } else {
              const rowid = idxRec[idxRec.length - 1];
              const rowCols = await this._lookupTableByRowid(this.tilesRootPage, rowid);
              if (rowCols) dataBytes = rowCols[this.blobColIdx];
            }
          }
        } else if (this.fallbackMap) {
          const qz = this.mode === 'sqlitedb' ? queryKeys[2] : queryKeys[0];
          const qx = this.mode === 'sqlitedb' ? queryKeys[0] : queryKeys[1];
          const qy = this.mode === 'sqlitedb' ? queryKeys[1] : queryKeys[2];
          const rowid = this.fallbackMap.get(`${qz}_${qx}_${qy}`);
          if (rowid != null) {
            const rowCols = await this._lookupTableByRowid(this.tilesRootPage, rowid);
            if (rowCols) dataBytes = rowCols[this.blobColIdx];
          }
        }

        if (!(dataBytes instanceof Uint8Array) || dataBytes.length === 0) return null;
        const mime = sniffImageMime(dataBytes);
        return { blob: new Blob([dataBytes], { type: mime }), mime };
      }

      async _iterateAllRows(rootPage, onRow, checkCancelled) {
        const stack = [rootPage];
        while (stack.length) {
          if (checkCancelled && checkCancelled()) throw new Error('cancelled');
          const pNum = stack.pop();
          const page = await this._readPage(pNum);
          const hdrOff = (pNum === 1) ? 100 : 0;
          const flag = page.u8[hdrOff];
          const numCells = page.dv.getUint16(hdrOff + 3, false);

          if (flag === 0x05 || flag === 0x02) {
            const rightChild = page.dv.getUint32(hdrOff + 8, false);
            if (rightChild) stack.push(rightChild);
            const ptrBase = hdrOff + 12;
            for (let i = numCells - 1; i >= 0; i--) {
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const leftChild = page.dv.getUint32(cellOff, false);
              if (leftChild) stack.push(leftChild);
              if (flag === 0x02) {
                const st = { pos: cellOff + 4 };
                const payloadSize = readSqliteVarint(page.u8, st);
                const payload = await this._assemblePayload(page, st.pos, payloadSize, true);
                const cols = decodeRecord(payload, Infinity, false);
                await onRow({ rowid: null, cols });
              }
            }
          } else if (flag === 0x0d) {
            const ptrBase = hdrOff + 8;
            for (let i = 0; i < numCells; i++) {
              if (checkCancelled && checkCancelled()) throw new Error('cancelled');
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const st = { pos: cellOff };
              const payloadSize = readSqliteVarint(page.u8, st);
              const rowid = readSqliteVarint(page.u8, st);
              const payload = await this._assemblePayload(page, st.pos, payloadSize, false);
              const cols = decodeRecord(payload, Infinity, false);
              await onRow({ rowid, cols });
            }
          } else if (flag === 0x0a) {
            const ptrBase = hdrOff + 8;
            for (let i = 0; i < numCells; i++) {
              if (checkCancelled && checkCancelled()) throw new Error('cancelled');
              const cellOff = page.dv.getUint16(ptrBase + i * 2, false);
              const st = { pos: cellOff };
              const payloadSize = readSqliteVarint(page.u8, st);
              const payload = await this._assemblePayload(page, st.pos, payloadSize, true);
              const cols = decodeRecord(payload, Infinity, false);
              await onRow({ rowid: null, cols });
            }
          }
        }
      }
    }


   // --- Сборка PMTiles v3 из SqliteTileReader ---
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
      for (let i = 0; i < entries.length; i++) writeVarintLE(out, entries[i].runLength);
      for (let i = 0; i < entries.length; i++) writeVarintLE(out, entries[i].length);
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
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    function hashTileBytes(u8) {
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

    function detectPmTileType(u8, metaFormat) {
      if (u8 && u8.length >= 12) {
        if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return { tileType: 2, format: 'png', tileComp: 1 };
        if (u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) return { tileType: 3, format: 'jpg', tileComp: 1 };
        if (u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
            u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) {
          return { tileType: 4, format: 'webp', tileComp: 1 };
        }
      }
      if (metaFormat === 'pbf' || metaFormat === 'mvt') {
        const isGz = u8 && u8.length >= 2 && u8[0] === 0x1F && u8[1] === 0x8B;
        return { tileType: 1, format: 'pbf', tileComp: isGz ? 2 : 1 };
      }
      return { tileType: 2, format: 'png', tileComp: 1 };
    }

    async function convertSqliteReaderToPMTiles(reader, onProgress, checkCancelled) {
      const dedupMap = new Map();
      const tileDataBlobs = [];
      let chunk = [];
      let chunkBytes = 0;
      let totalDataBytes = 0;
      let uniqueCount = 0;

      const storeBytes = (u8) => {
        const h = hashTileBytes(u8);
        let loc = dedupMap.get(h);
        if (!loc) {
          loc = { offset: totalDataBytes, length: u8.length };
          dedupMap.set(h, loc);
          chunk.push(u8);
          chunkBytes += u8.length;
          totalDataBytes += u8.length;
          uniqueCount++;
          if (chunkBytes >= 2 * 1024 * 1024) {
            tileDataBlobs.push(new Blob(chunk));
            chunk = [];
            chunkBytes = 0;
          }
        }
        return loc;
      };

      const items = [];
      let minZ = 99, maxZ = -1;
      let sLat = 90, nLat = -90, wLon = 180, eLon = -180;
      let detectedType = null;
      let processed = 0;

      const registerTile = (z, x, y, loc, sampleU8) => {
        if (z < 0 || z > 22 || !isFinite(x) || !isFinite(y)) return;
        const pow2z = Math.pow(2, z);
        if (x < 0 || y < 0 || x >= pow2z || y >= pow2z) return;
        const tileId = zxyToTileId(z, x, y);
        if (tileId < 0) return;

        if (!detectedType && sampleU8) {
          detectedType = detectPmTileType(sampleU8, String(reader.metadata.format || '').toLowerCase());
        }
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;

        wLon = Math.min(wLon, tileXToLon(x, z));
        eLon = Math.max(eLon, tileXToLon(x + 1, z));
        nLat = Math.max(nLat, tileYToLat(y, z));
        sLat = Math.min(sLat, tileYToLat(y + 1, z));

        items.push({ tileId, offset: loc.offset, length: loc.length });
        processed++;
        if (onProgress && (processed % 100 === 0)) {
          onProgress({
            phase: 'read',
            done: processed,
            total: 0,
            message: `Чтение и упаковка тайлов: ${processed}…`
          });
        }
      };

      if (reader.mode === 'mbtiles_view') {
        const imgLocMap = new Map();
        const idCol = reader.imgCols.indexOf('tile_id');
        const dataCol = reader.imgCols.indexOf('tile_data');

        await reader._iterateAllRows(reader.imgRootPage, ({ cols }) => {
          const tid = cols[idCol];
          const bytes = cols[dataCol];
          if (tid != null && bytes instanceof Uint8Array && bytes.length > 0) {
            if (!detectedType) {
              detectedType = detectPmTileType(bytes, String(reader.metadata.format || '').toLowerCase());
            }
            imgLocMap.set(tid, storeBytes(bytes));
          }
        }, checkCancelled);

        const iz = reader.mapCols.indexOf('zoom_level');
        const ix = reader.mapCols.indexOf('tile_column');
        const iy = reader.mapCols.indexOf('tile_row');
        const itid = reader.mapCols.indexOf('tile_id');

        await reader._iterateAllRows(reader.mapRootPage, ({ cols }) => {
          const z = Number(cols[iz]);
          const x = Number(cols[ix]);
          const tmsY = Number(cols[iy]);
          const loc = imgLocMap.get(cols[itid]);
          if (loc) {
            const y = Math.pow(2, z) - 1 - tmsY;
            registerTile(z, x, y, loc, null);
          }
        }, checkCancelled);
        imgLocMap.clear();
      } else {
        const colsNames = reader.tilesCols;
        const isMb = reader.mode === 'mbtiles';
        const iz = colsNames.indexOf(isMb ? 'zoom_level' : 'z');
        const ix = colsNames.indexOf(isMb ? 'tile_column' : 'x');
        const iy = colsNames.indexOf(isMb ? 'tile_row' : 'y');
        const iblob = reader.blobColIdx;

        await reader._iterateAllRows(reader.tilesRootPage, ({ cols }) => {
          const bytes = cols[iblob];
          if (!(bytes instanceof Uint8Array) || bytes.length === 0) return;
          const rawZ = Number(cols[iz]);
          const x = Number(cols[ix]);
          const rawY = Number(cols[iy]);
          const z = isMb ? rawZ : (reader.effectiveScheme === 'rmaps' ? (17 - rawZ) : rawZ);
          const y = isMb ? (Math.pow(2, z) - 1 - rawY) : rawY;
          if (z < 0 || z > 22) return;
          const pow2z = Math.pow(2, z);
          if (x < 0 || y < 0 || x >= pow2z || y >= pow2z) return;

          const loc = storeBytes(bytes);
          registerTile(z, x, y, loc, bytes);
        }, checkCancelled);
      }

      if (chunk.length) {
        tileDataBlobs.push(new Blob(chunk));
        chunk = [];
        chunkBytes = 0;
      }
      dedupMap.clear();

      if (!items.length) {
        throw new Error('В выбранном файле не найдено валидных тайлов');
      }

      if (onProgress) {
        onProgress({ phase: 'pack', done: 95, total: 100, message: `Сборка архива PMTiles v3 (${items.length} тайлов)…` });
      }

      items.sort((a, b) => a.tileId - b.tileId);

      const dirEntries = [];
      let prevTid = -1;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.tileId === prevTid) continue;
        prevTid = it.tileId;
        const prev = dirEntries[dirEntries.length - 1];
        if (prev && prev.tileId + prev.runLength === it.tileId && prev.offset === it.offset && prev.length === it.length) {
          prev.runLength++;
        } else {
          dirEntries.push({ tileId: it.tileId, offset: it.offset, length: it.length, runLength: 1 });
        }
      }

      const typeInfo = detectedType || { tileType: 2, format: 'png', tileComp: 1 };
      const useGzip = typeof CompressionStream !== 'undefined';
      const internalCompression = useGzip ? 2 : 1;

      const sClamped = Math.max(-85.0511, Math.min(85.0511, sLat));
      const nClamped = Math.max(-85.0511, Math.min(85.0511, nLat));
      const wClamped = Math.max(-180, Math.min(180, wLon));
      const eClamped = Math.max(-180, Math.min(180, eLon));
      const bounds = [[sClamped, wClamped], [nClamped, eClamped]];

      const metaObj = {
        name: reader.metadata.name || reader.info.desc || '',
        format: typeInfo.format,
        minzoom: String(minZ),
        maxzoom: String(maxZ),
        bounds: `${wClamped.toFixed(6)},${sClamped.toFixed(6)},${eClamped.toFixed(6)},${nClamped.toFixed(6)}`,
        attribution: reader.metadata.attribution || ''
      };
      const metaCompressed = await gzipUint8Maybe(new TextEncoder().encode(JSON.stringify(metaObj)), useGzip);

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
      writeUint64LE(dv, 64, totalDataBytes);
      writeUint64LE(dv, 72, items.length);
      writeUint64LE(dv, 80, dirEntries.length);
      writeUint64LE(dv, 88, uniqueCount);
      hdr[96] = 1;
      hdr[97] = internalCompression;
      hdr[98] = typeInfo.tileComp;
      hdr[99] = typeInfo.tileType;
      hdr[100] = minZ;
      hdr[101] = maxZ;

      dv.setInt32(102, Math.round(wClamped * 1e7), true);
      dv.setInt32(106, Math.round(sClamped * 1e7), true);
      dv.setInt32(110, Math.round(eClamped * 1e7), true);
      dv.setInt32(114, Math.round(nClamped * 1e7), true);
      hdr[118] = Math.round((minZ + maxZ) / 2);
      dv.setInt32(119, Math.round(((wClamped + eClamped) / 2) * 1e7), true);
      dv.setInt32(123, Math.round(((sClamped + nClamped) / 2) * 1e7), true);

      const pmtilesBlob = new Blob([hdr, rootBytes, metaCompressed, ...leafChunks, ...tileDataBlobs], {
        type: 'application/octet-stream'
      });

      return {
        pmtilesBlob,
        meta: {
          name: metaObj.name,
          minZoom: minZ,
          maxZoom: maxZ,
          bounds,
          tileCount: items.length,
          uniqueCount,
          format: typeInfo.format,
          fileSize: pmtilesBlob.size
        }
      };
    }

    // --- Диспетчер сообщений внутри Worker ---
    const readers = new Map();
    const activeTileReqs = new Set();
    const cancelledReqs = new Set();

    self.onmessage = async (ev) => {
      const msg = ev.data || {};
      const { type, reqId, readerId } = msg;

      if (type === 'cancel') {
        if (activeTileReqs.has(reqId)) cancelledReqs.add(reqId);
        return;
      }

      if (type === 'close') {
        readers.delete(readerId);
        return;
      }

      try {
        if (type === 'open') {
          const src = msg.remoteUrl ? { remoteUrl: msg.remoteUrl } : msg.blob;
          const reader = msg.archiveType === 'pmtiles'
            ? new PMTilesReader(src)
            : new SqliteTileReader(src, msg.kindHint || msg.archiveType);
          const meta = await reader.open(msg.zoomScheme || 'auto');
          readers.set(readerId, reader);
          self.postMessage({ reqId, ok: true, meta });
          return;
        }

        if (type === 'convertSqlite') {
          activeTileReqs.add(reqId);
          try {
            const reader = new SqliteTileReader(msg.blob, msg.kindHint || 'sqlite');
            await reader.open(msg.zoomScheme || 'auto');
            const result = await convertSqliteReaderToPMTiles(
              reader,
              (progress) => self.postMessage({ reqId, type: 'progress', progress }),
              () => cancelledReqs.has(reqId)
            );
            if (!cancelledReqs.has(reqId)) {
              self.postMessage({ reqId, ok: true, result });
            }
          } finally {
            activeTileReqs.delete(reqId);
            cancelledReqs.delete(reqId);
          }
          return;
        }

        const reader = readers.get(readerId);
        if (!reader) {
          self.postMessage({ reqId, ok: false, error: 'Архив не открыт в воркере' });
          return;
        }

        if (type === 'setZoomScheme') {
          if (typeof reader.setZoomScheme === 'function') {
            reader.setZoomScheme(msg.zoomScheme);
          }
          self.postMessage({
            reqId,
            ok: true,
            meta: {
              minZoom: reader.minZoom,
              maxZoom: reader.maxZoom,
              bounds: reader.bounds,
              effectiveScheme: reader.effectiveScheme
            }
          });
          return;
        }

        if (type === 'getTile') {
          activeTileReqs.add(reqId);
          try {
            if (cancelledReqs.has(reqId)) return;
            const res = await reader.getTile(msg.z, msg.x, msg.y);
            if (cancelledReqs.has(reqId) || !readers.has(readerId)) return;

            if (!res || !res.blob) {
              self.postMessage({ reqId, ok: true, bitmap: null });
              return;
            }

            let bitmap = null;
            try {
              bitmap = await createImageBitmap(res.blob);
            } catch (e) {
              bitmap = null;
            }

            if (cancelledReqs.has(reqId) || !readers.has(readerId)) {
              if (bitmap && typeof bitmap.close === 'function') bitmap.close();
              return;
            }

            if (bitmap) {
              self.postMessage({ reqId, ok: true, bitmap }, [bitmap]);
            } else {
              self.postMessage({ reqId, ok: true, bitmap: null });
            }
          } finally {
            activeTileReqs.delete(reqId);
            cancelledReqs.delete(reqId);
          }
        }
      } catch (err) {
        self.postMessage({ reqId, ok: false, error: (err && err.message) || String(err) });
      }
    };
  }

  // --- Клиент-прокси на главном потоке ---
  let archiveWorker = null;
  let workerReqSeq = 0;
  let workerReaderSeq = 0;
  const workerPending = new Map();

  function getArchiveWorker() {
    if (archiveWorker) return archiveWorker;
    const workerSrc = `(${offlineArchiveWorkerMain.toString()})();`;
    const workerBlob = new Blob([workerSrc], { type: 'application/javascript' });
    const workerUrl = URL.createObjectURL(workerBlob);
    archiveWorker = new Worker(workerUrl);
    URL.revokeObjectURL(workerUrl);

    archiveWorker.onmessage = (ev) => {
      const msg = ev.data || {};
      const entry = workerPending.get(msg.reqId);
      if (!entry) {
        if (msg.bitmap && typeof msg.bitmap.close === 'function') {
          msg.bitmap.close();
        }
        return;
      }
      if (msg.type === 'progress') {
        if (entry.onProgress) entry.onProgress(msg.progress);
        return;
      }
      workerPending.delete(msg.reqId);
      if (msg.ok) {
        if ('bitmap' in msg) entry.resolve(msg.bitmap);
        else if ('result' in msg) entry.resolve(msg.result);
        else entry.resolve(msg.meta);
      } else {
        entry.reject(new Error(msg.error || 'Ошибка Web Worker'));
      }
    };

    archiveWorker.onerror = (err) => {
      const e = new Error((err && err.message) || 'Сбой Web Worker');
      workerPending.forEach(p => p.reject(e));
      workerPending.clear();
      if (archiveWorker) {
        archiveWorker.terminate();
        archiveWorker = null;
      }
    };

    return archiveWorker;
  }

  class WorkerArchiveReader {
    constructor(source, archiveType, kindHint = '') {
      this.readerId = 'rdr_' + (++workerReaderSeq);
      if (source && typeof source === 'object' && typeof source.remoteUrl === 'string') {
        this.blob = null;
        this.remoteUrl = source.remoteUrl;
      } else {
        this.blob = source;
        this.remoteUrl = null;
      }
      this.archiveType = archiveType;
      this.kindHint = kindHint || archiveType;
      this.minZoom = 0;
      this.maxZoom = 18;
      this.bounds = null;
      this.closed = false;
    }

    _call(payload) {
      if (this.closed) return Promise.reject(new Error('Ридер закрыт'));
      const reqId = ++workerReqSeq;
      const w = getArchiveWorker();
      return new Promise((resolve, reject) => {
        workerPending.set(reqId, { resolve, reject });
        w.postMessage({ ...payload, reqId, readerId: this.readerId });
      });
    }

    async open(zoomSchemeOverride = 'auto') {
      const meta = await this._call({
        type: 'open',
        archiveType: this.archiveType,
        blob: this.blob,
        remoteUrl: this.remoteUrl,
        kindHint: this.kindHint,
        zoomScheme: zoomSchemeOverride
      });
      this.minZoom = meta.minZoom;
      this.maxZoom = meta.maxZoom;
      this.bounds = meta.bounds;
      return meta;
    }

    async setZoomScheme(scheme) {
      const meta = await this._call({
        type: 'setZoomScheme',
        zoomScheme: scheme || 'auto'
      });
      this.minZoom = meta.minZoom;
      this.maxZoom = meta.maxZoom;
      this.bounds = meta.bounds;
      return meta;
    }

    getTileBitmap(z, x, y) {
      if (this.closed) {
        return { promise: Promise.resolve(null), cancel: () => {} };
      }
      const reqId = ++workerReqSeq;
      const w = getArchiveWorker();
      const promise = new Promise((resolve, reject) => {
        workerPending.set(reqId, { resolve, reject });
        w.postMessage({ type: 'getTile', reqId, readerId: this.readerId, z, x, y });
      });
      const cancel = () => {
        if (workerPending.has(reqId)) {
          workerPending.delete(reqId);
          if (archiveWorker) {
            archiveWorker.postMessage({ type: 'cancel', reqId });
          }
        }
      };
      return { promise, cancel };
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      if (archiveWorker) {
        archiveWorker.postMessage({ type: 'close', readerId: this.readerId });
      }
    }
  }

  // =========================================================================
  // 3. LEAFLET-СЛОЙ ДЛЯ ОФЛАЙН-АРХИВА (CANVAS + IMAGEBITMAP / NATIVE APK)
  // =========================================================================
  const OfflineWebArchiveLayer = L.GridLayer.extend({
    options: {
      minZoom: 1,
      maxZoom: 20,
      minNativeZoom: 0,
      maxNativeZoom: 18,
      opacity: 0.9,
      blendMode: 'normal',
      updateWhenIdle: false,
      keepBuffer: 2
    },

    initialize(reader, options) {
      this._reader = reader;
      L.setOptions(this, options);
    },

    onAdd(map) {
      L.GridLayer.prototype.onAdd.call(this, map);
      this._applyBlendMode();
    },

    setBlendMode(mode) {
      this.options.blendMode = mode || 'normal';
      this._applyBlendMode();
      return this;
    },

    _applyBlendMode() {
      const bm = (this.options.blendMode && this.options.blendMode !== 'normal') ? this.options.blendMode : '';
      const pane = this.getPane && this.getPane();
      const container = this.getContainer && this.getContainer();
      if (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') {
        pane.style.mixBlendMode = bm;
        if (container) container.style.mixBlendMode = '';
      } else if (container) {
        container.style.mixBlendMode = bm;
      }
    },

    createTile(coords, done) {
      const size = this.getTileSize();
      const tile = document.createElement('canvas');
      tile.width = size.x;
      tile.height = size.y;

      let cancelled = false;
      let cancelReq = null;
      tile._wmCancel = () => {
        cancelled = true;
        if (cancelReq) cancelReq();
      };

      if (!this._reader) {
        setTimeout(() => done(null, tile), 0);
        return tile;
      }

      const req = this._reader.getTileBitmap(coords.z, coords.x, coords.y);
      cancelReq = req.cancel;

      req.promise.then(bitmap => {
        if (cancelled) {
          if (bitmap && typeof bitmap.close === 'function') bitmap.close();
          return;
        }
        if (bitmap && bitmap.width > 0 && bitmap.height > 0) {
          tile.width = bitmap.width;
          tile.height = bitmap.height;
          const ctx = tile.getContext('2d');
          if (ctx) ctx.drawImage(bitmap, 0, 0);
        }
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
        done(null, tile);
      }).catch(() => {
        if (!cancelled) {
          done(null, tile);
        }
      });

      return tile;
    },

    _removeTile(key) {
      const tile = this._tiles && this._tiles[key];
      if (tile && tile.el && tile.el._wmCancel) {
        tile.el._wmCancel();
      }
      L.GridLayer.prototype._removeTile.call(this, key);
    }
  });














  // =========================================================================
  // 4. ХРАНИЛИЩЕ INDEXEDDB + УПРАВЛЕНИЕ АРХИВАМИ
  // =========================================================================
  let db = null;
  let map = null;
  const archives = new Map(); // id -> archiveObj
  let pendingNativeResolve = null;
  let pendingNativeReject = null;
  let activeHudArchiveId = null;

  const URL_HISTORY_STORAGE_KEY = 'wm_pmtiles_url_history';

  function loadRemoteUrlHistory() {
    try {
      const raw = localStorage.getItem(URL_HISTORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(x => x && typeof x.url === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function saveRemoteUrlHistory(list) {
    try {
      localStorage.setItem(URL_HISTORY_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {}
    try {
      window.dispatchEvent(new CustomEvent('wm:pmtiles-url-history-change', {
        detail: { count: list.length }
      }));
    } catch (e) {}
  }

  function normalizeRemoteUrl(url) {
    return (url || '').trim();
  }

  function recordRemoteUrlHistory(item, isConnectionEvent = true) {
    if (!item || !item.remoteUrl) return null;
    const cleanUrl = normalizeRemoteUrl(item.remoteUrl);
    if (!cleanUrl) return null;

    const list = loadRemoteUrlHistory();
    const now = Date.now();
    const idx = list.findIndex(x => normalizeRemoteUrl(x.url) === cleanUrl);

    const fallbackName = cleanUrl.split('/').pop()?.split('?')[0]?.replace(/\.pmtiles$/i, '') || 'PMTiles (URL)';
    const nextEntry = {
      id: idx !== -1 ? list[idx].id : ('pmu_' + now + '_' + Math.random().toString(36).slice(2, 6)),
      url: cleanUrl,
      name: (item.name || (idx !== -1 ? list[idx].name : '') || fallbackName).trim(),
      kind: item.kind || (idx !== -1 ? list[idx].kind : 'overlay') || 'overlay',
      opacity: item.opacity != null ? item.opacity : (idx !== -1 && list[idx].opacity != null ? list[idx].opacity : 85),
      blendMode: item.blendMode || (idx !== -1 ? list[idx].blendMode : 'normal') || 'normal',
      minZoom: item.minZoom != null ? item.minZoom : (idx !== -1 ? list[idx].minZoom : 0),
      maxZoom: item.maxZoom != null ? item.maxZoom : (idx !== -1 ? list[idx].maxZoom : 18),
      bounds: item.bounds || (idx !== -1 ? list[idx].bounds : null) || null,
      format: item.format || (idx !== -1 ? list[idx].format : 'png') || 'png',
      fileSize: item.fileSize || (idx !== -1 ? list[idx].fileSize : 0) || 0,
      addedAt: idx !== -1 ? (list[idx].addedAt || now) : now,
      lastUsedAt: isConnectionEvent ? now : (idx !== -1 ? (list[idx].lastUsedAt || 0) : 0)
    };

    if (idx !== -1) {
      list[idx] = nextEntry;
    } else {
      list.unshift(nextEntry);
    }
    saveRemoteUrlHistory(list);
    return nextEntry;
  }

  function findArchiveByRemoteUrl(url) {
    const cleanUrl = normalizeRemoteUrl(url);
    if (!cleanUrl) return null;
    for (const item of archives.values()) {
      if (item.remoteUrl && normalizeRemoteUrl(item.remoteUrl) === cleanUrl) {
        return item;
      }
    }
    return null;
  }

  function openDB() {
    return new Promise((resolve) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains(STORE_ARCHIVES)) {
          d.createObjectStore(STORE_ARCHIVES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => resolve(null);
    });
  }

  function dbPutArchive(rec) {
    if (!db) return Promise.resolve();
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_ARCHIVES, 'readwrite');
        tx.objectStore(STORE_ARCHIVES).put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Ошибка сохранения в IndexedDB'));
      } catch (e) { reject(e); }
    });
  }

  function dbDeleteArchive(id) {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_ARCHIVES, 'readwrite');
      tx.objectStore(STORE_ARCHIVES).delete(id);
    } catch (e) {}
  }

  function dbGetAllArchives() {
    return new Promise((resolve) => {
      if (!db) return resolve([]);
      try {
        const tx = db.transaction(STORE_ARCHIVES, 'readonly');
        const req = tx.objectStore(STORE_ARCHIVES).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  function getOrCreateOfflinePane(item) {
    if (!map) return 'overlayPane';
    const paneName = 'wm-offline-pane-' + item.id;
    let pane = map.getPane(paneName);
    if (!pane) pane = map.createPane(paneName);
    pane.style.zIndex = (WM.imageOverlay && WM.imageOverlay.getOverlayZIndex)
      ? String(WM.imageOverlay.getOverlayZIndex('arch:' + item.id))
      : '385';
    pane.dataset.wmDedicatedPane = '1';
    pane.style.mixBlendMode = (item.blendMode && item.blendMode !== 'normal') ? item.blendMode : '';
    pane.style.display = (item.visible !== false) ? '' : 'none';
    return paneName;
  }
  function createLeafletLayerForArchive(item) {
    const paneName = item.kind === 'base' ? 'tilePane' : getOrCreateOfflinePane(item);
    const bounds = item.bounds ? L.latLngBounds(item.bounds) : undefined;
    const opacity = item.kind === 'base' ? 1 : ((item.opacity != null ? item.opacity : 85) / 100);

    if (item.isNative) {
      const v = item.updatedAt || Date.now();
      const url = `https://localhost/__offline_tiles__/${encodeURIComponent(item.id)}/{z}/{x}/{y}?v=${v}`;
      const layer = L.tileLayer(url, {
        pane: paneName,
        minZoom: 1,
        maxZoom: 20,
        minNativeZoom: item.minZoom != null ? item.minZoom : 0,
        maxNativeZoom: item.maxZoom != null ? item.maxZoom : 18,
        bounds,
        opacity,
        noRetry: true,
        updateWhenIdle: false,
        keepBuffer: 2,
        attribution: item.attribution || item.name
      });
      layer.on('add', () => {
        const bm = (item.kind !== 'base' && item.blendMode && item.blendMode !== 'normal') ? item.blendMode : '';
        const pane = layer.getPane && layer.getPane();
        const c = layer.getContainer && layer.getContainer();
        if (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') {
          pane.style.mixBlendMode = bm;
          if (c) c.style.mixBlendMode = '';
        } else if (c) {
          c.style.mixBlendMode = bm;
        }
      });
      return layer;
    }

    return new OfflineWebArchiveLayer(item.reader, {
      pane: paneName,
      minZoom: 1,
      maxZoom: 20,
      minNativeZoom: item.minZoom != null ? item.minZoom : 0,
      maxNativeZoom: item.maxZoom != null ? item.maxZoom : 18,
      bounds,
      opacity,
      blendMode: item.kind === 'base' ? 'normal' : (item.blendMode || 'normal'),
      attribution: item.attribution || item.name
    });
  }

  function attachOrDetachOverlay(item) {
    if (!map || !item) return;
    if (item.kind === 'base') {
      // Если был подключён как оверлей — убираем с карты как оверлей
      if (item.layer && map.hasLayer(item.layer) && localStorage.getItem('wm_base_layer') !== item.name) {
        map.removeLayer(item.layer);
      }
      return;
    }

    if (!item.layer) {
      item.layer = createLeafletLayerForArchive(item);
    }

    const pane = map.getPane('wm-offline-pane-' + item.id);
    if (pane) {
      pane.style.mixBlendMode = (item.blendMode && item.blendMode !== 'normal') ? item.blendMode : '';
      pane.style.display = item.visible !== false ? '' : 'none';
    }

    if (item.visible !== false && item.readerReady !== false) {
      if (!map.hasLayer(item.layer)) item.layer.addTo(map);
    } else {
      if (map.hasLayer(item.layer)) map.removeLayer(item.layer);
    }
  }

  function syncBaseMapsCatalog() {
    if (!WM.baseMapsCatalog) return;
    // Удаляем прежние записи офлайн-архивов из каталога
    for (let i = WM.baseMapsCatalog.length - 1; i >= 0; i--) {
      if (WM.baseMapsCatalog[i]._isOfflineArchive) {
        WM.baseMapsCatalog.splice(i, 1);
      }
    }

    archives.forEach(item => {
      if (item.kind === 'base') {
        if (!item.layer) item.layer = createLeafletLayerForArchive(item);
        WM.baseMapsCatalog.push({
          id: 'offline_' + item.id,
          name: item.name,
          category: 'user',
          group: 'user',
          layer: item.layer,
          _isOfflineArchive: true
        });
      }
    });
  }

  async function ensureWebReaderReady(item) {
    if (item.isNative || item.reader) return true;
    if (item.remoteUrl) {
      const reader = new WorkerArchiveReader({ remoteUrl: item.remoteUrl }, 'pmtiles', 'pmtiles');
      await reader.open(item.zoomScheme || 'auto');
      item.reader = reader;
      item.readerReady = true;
      if (item.layer) {
        item.layer._reader = reader;
        item.layer.options.minNativeZoom = item.minZoom != null ? item.minZoom : 0;
        item.layer.options.maxNativeZoom = item.maxZoom != null ? item.maxZoom : 18;
        if (item.bounds) item.layer.options.bounds = L.latLngBounds(item.bounds);
        if (typeof item.layer.redraw === 'function') item.layer.redraw();
      } else {
        item.layer = createLeafletLayerForArchive(item);
      }
      return true;
    }
    let blob = item.blob;
    if (!blob && item.fileHandle) {
      try {
        let perm = await item.fileHandle.queryPermission({ mode: 'read' });
        if (perm !== 'granted') {
          perm = await item.fileHandle.requestPermission({ mode: 'read' });
        }
        if (perm === 'granted') {
          blob = await item.fileHandle.getFile();
          item.blob = blob;
        }
      } catch (e) {
        return false;
      }
    }
    if (!blob) return false;

    const reader = new WorkerArchiveReader(blob, item.archiveType, item.archiveType);
    await reader.open(item.zoomScheme || 'auto');
    item.reader = reader;
    item.readerReady = true;
    item.layer = createLeafletLayerForArchive(item);
    return true;
  }

  // Нативные события из MainActivity.java
  window.addEventListener('wm:native-offline-progress', (ev) => {
    const d = ev.detail || {};
    const wrap = document.getElementById('ov-offline-progress-wrap');
    const bar = document.getElementById('ov-offline-progress-bar');
    const st = document.getElementById('ov-offline-progress-status');
    if (wrap) wrap.hidden = false;
    if (bar) bar.style.width = `${Math.min(100, Math.max(0, d.percent || 0))}%`;
    if (st) st.textContent = d.message || `Копирование архива: ${d.percent || 0}%`;
  });

  window.addEventListener('wm:native-offline-picked', (ev) => {
    const d = ev.detail || {};
    if (d.error) {
      if (pendingNativeReject) {
        pendingNativeReject(new Error(d.error));
        pendingNativeResolve = null;
        pendingNativeReject = null;
      }
      return;
    }
    if (pendingNativeResolve) {
      pendingNativeResolve(d);
      pendingNativeResolve = null;
      pendingNativeReject = null;
    }
  });

  async function inspectWebFile(file, fileHandle = null) {
    if (!file) throw new Error('Файл не выбран');
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const isPm = ext === 'pmtiles';
    const isSqlite = ext === 'mbtiles' || ext === 'sqlitedb' || ext === 'sqlite' || ext === 'db';

    if (!isPm && !isSqlite) {
      throw new Error('Неподдерживаемый формат. Выберите .pmtiles, .mbtiles или .sqlitedb');
    }

    let sizeWarning = '';
    if (isSqlite) {
      const maxWebBytes = getWebSqliteLimitBytes();
      if (file.size > maxWebBytes) {
        sizeWarning =
          `Файл «${file.name}» (${formatBytes(file.size)}) превышает рекомендуемый для браузера лимит ${formatBytes(maxWebBytes)}.\n` +
          `Возможны зависания или вылет вкладки (особенно если в базе нет индекса тайлов).\n\n` +
          `• Для больших .mbtiles и .sqlitedb рекомендуется Android APK или конвертация в .pmtiles.`;

        const proceed = window.confirm(
          `⚠️ Предупреждение\n\n${sizeWarning}\n\nВсё равно попробовать открыть этот файл?`
        );
        if (!proceed) {
          throw new Error('cancelled');
        }
      }
    }

    const reader = new WorkerArchiveReader(file, isPm ? 'pmtiles' : 'sqlite', ext);
    let meta;
    try {
      meta = await reader.open('auto');
    } catch (err) {
      reader.close();
      throw err;
    }

    const baseTitle = meta.name || file.name.replace(/\.[^/.]+$/, '');
    return {
      isNative: false,
      file,
      fileHandle,
      reader,
      fileName: file.name,
      fileSize: file.size,
      sizeWarning,
      // Важно: убрали `isPm &&`, чтобы крупные SQLite-файлы (>200 МБ) без FileHandle
      // не пытались копироваться целиком в IndexedDB и работали до закрытия вкладки.
      sessionOnly: !fileHandle && file.size > WEB_PMTILES_IDB_LIMIT,
      ...meta,
      name: baseTitle
    };
  }

  async function inspectRemoteUrl(url) {
    const cleanUrl = (url || '').trim();
    if (!/^https?:\/\/\S+/i.test(cleanUrl)) {
      throw new Error('Укажите корректный URL (http:// или https://)');
    }

    const reader = new WorkerArchiveReader({ remoteUrl: cleanUrl }, 'pmtiles', 'pmtiles');
    let meta;
    try {
      meta = await reader.open('auto');
    } catch (err) {
      reader.close();
      throw err;
    }

    const urlTail = cleanUrl.split('/').pop()?.split('?')[0] || 'PMTiles';
    let decodedTail = urlTail;
    try { decodedTail = decodeURIComponent(urlTail); } catch (e) {}
    const fallbackName = decodedTail.replace(/\.pmtiles$/i, '') || 'PMTiles (URL)';

    return {
      isNative: false,
      remoteUrl: cleanUrl,
      file: null,
      fileHandle: null,
      reader,
      fileName: decodedTail,
      fileSize: meta.totalSize || 0,
      sizeWarning: '',
      sessionOnly: false,
      ...meta,
      name: meta.name || fallbackName
    };
  }

  function convertSqliteToPMTiles(file, opts = {}) {
    if (!file) return Promise.reject(new Error('Файл не выбран'));
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const { zoomScheme = 'auto', signal = null, onProgress = null } = opts;

    if (signal && signal.aborted) {
      return Promise.reject(new Error('cancelled'));
    }

    const reqId = ++workerReqSeq;
    const w = getArchiveWorker();

    return new Promise((resolve, reject) => {
      const cleanupAbort = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
      };

      const onAbort = () => {
        if (workerPending.has(reqId)) {
          workerPending.delete(reqId);
          if (archiveWorker) archiveWorker.postMessage({ type: 'cancel', reqId });
          reject(new Error('cancelled'));
        }
      };

      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      workerPending.set(reqId, {
        onProgress,
        resolve: (val) => { cleanupAbort(); resolve(val); },
        reject: (err) => { cleanupAbort(); reject(err); }
      });

      w.postMessage({
        type: 'convertSqlite',
        reqId,
        blob: file,
        kindHint: ext,
        zoomScheme
      });
    });
  }

  function pickNativeFile() {
    return new Promise((resolve, reject) => {
      if (!isNativeApk()) return reject(new Error('Доступно только в Android APK'));
      pendingNativeResolve = resolve;
      pendingNativeReject = reject;
      window.AndroidBridge.pickOfflineMapFile();
    });
  }

  async function saveArchiveRecord(item) {
    if (item.isNative) {
      if (window.AndroidBridge && window.AndroidBridge.updateOfflineMap) {
        window.AndroidBridge.updateOfflineMap(item.id, JSON.stringify({
          name: item.name,
          kind: item.kind,
          visible: item.visible !== false,
          opacity: item.opacity,
          blendMode: item.blendMode,
          zoomScheme: item.zoomScheme
        }));
      }
      return;
    }

    if (item.sessionOnly) return; // Крупный .pmtiles без handle работает только до перезагрузки

    if (item.remoteUrl) {
      recordRemoteUrlHistory(item, false);
    }

    await dbPutArchive({
      id: item.id,
      name: item.name,
      archiveType: item.archiveType,
      kind: item.kind,
      visible: item.visible !== false,
      opacity: item.opacity,
      blendMode: item.blendMode,
      zoomScheme: item.zoomScheme,
      minZoom: item.minZoom,
      maxZoom: item.maxZoom,
      bounds: item.bounds,
      format: item.format,
      attribution: item.attribution,
      fileSize: item.fileSize,
      remoteUrl: item.remoteUrl || null,
      fileHandle: item.fileHandle || null,
      blob: (item.fileHandle || item.remoteUrl) ? null : (item.blob || null),
      updatedAt: Date.now()
    });
  }

  function applyArchiveVisuals(item) {
    if (!item) return;
    const op = item.kind === 'base' ? 1 : ((item.opacity != null ? item.opacity : 85) / 100);
    const bm = (item.kind !== 'base' && item.blendMode && item.blendMode !== 'normal') ? item.blendMode : '';

    if (map && item.kind !== 'base') {
      const pane = map.getPane('wm-offline-pane-' + item.id);
      if (pane) {
        pane.style.mixBlendMode = bm;
        pane.style.display = item.visible !== false ? '' : 'none';
      }
    }

    if (item.layer) {
      if (typeof item.layer.setOpacity === 'function') {
        item.layer.setOpacity(op);
      }
      if (typeof item.layer.setBlendMode === 'function') {
        item.layer.setBlendMode(bm || 'normal');
      } else {
        const pane = item.layer.getPane && item.layer.getPane();
        const c = item.layer.getContainer && item.layer.getContainer();
        if (c) {
          c.style.mixBlendMode = (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') ? '' : bm;
        }
      }
    }
  }

  function updateArchiveHudUI(item) {
    const hud = document.getElementById('offline-archive-hud');
    if (!hud || !item) return;

    const titleEl = document.getElementById('off-hud-title');
    const visBtn = document.getElementById('off-btn-toggle-vis');
    const nameInp = document.getElementById('off-hud-name');
    const kindSel = document.getElementById('off-hud-kind');
    const ovOpts = document.getElementById('off-hud-overlay-opts');
    const opRange = document.getElementById('off-hud-opacity');
    const opVal = document.getElementById('off-hud-opacity-val');
    const blendSel = document.getElementById('off-hud-blend');
    const zsWrap = document.getElementById('off-hud-zoom-scheme-wrap');
    const zsSel = document.getElementById('off-hud-zoom-scheme');
    const metaLeft = document.getElementById('off-hud-meta-left');
    const metaRight = document.getElementById('off-hud-meta-right');

    if (titleEl) titleEl.textContent = item.name || 'Офлайн-карта';
    if (nameInp && document.activeElement !== nameInp) {
      nameInp.value = item.name || '';
    }
    if (kindSel) kindSel.value = item.kind || 'overlay';

    const isOverlay = item.kind !== 'base';
    if (ovOpts) ovOpts.hidden = !isOverlay;
    if (visBtn) {
      visBtn.hidden = !isOverlay;
      const isVis = item.visible !== false;
      visBtn.textContent = isVis ? '👁️' : '🕶️';
      visBtn.title = isVis ? 'Скрыть этот слой' : 'Показать этот слой';
      visBtn.classList.toggle('off', !isVis);
    }

    const op = item.opacity != null ? item.opacity : 85;
    if (opRange) opRange.value = op;
    if (opVal) opVal.textContent = op + '%';
    if (blendSel) blendSel.value = item.blendMode || 'normal';

    if (zsWrap) zsWrap.hidden = item.archiveType !== 'sqlitedb';
    if (zsSel) zsSel.value = item.zoomScheme || 'auto';

    if (metaLeft) {
      const fmt = (item.archiveType || '').toUpperCase();
      const sizeStr = item.fileSize ? ` · ${formatBytes(item.fileSize)}` : '';
      metaLeft.textContent = `${fmt} · z${item.minZoom ?? 0}–${item.maxZoom ?? 18}${sizeStr}`;
    }
    if (metaRight) {
      metaRight.textContent = item.remoteUrl
        ? '🌐 По ссылке (URL)'
        : (item.bounds ? 'Границы заданы' : 'Без границ');
    }
  }

  function getFallbackBaseMapName(excludeName) {
    const vis = (WM.getLayersPanelVis && WM.getLayersPanelVis()) || {};
    let disabled = [];
    try {
      const raw = localStorage.getItem('wm_disabled_base_maps');
      if (raw) disabled = JSON.parse(raw) || [];
    } catch (e) {}

    const allowed = (WM.baseMapsCatalog || []).filter(m =>
      !m._isOfflineArchive &&
      m.name !== excludeName &&
      !disabled.includes(m.name) &&
      vis[m.group || m.category] !== false
    );
    const osm = allowed.find(m => m.id === 'osmClassic');
    return osm ? osm.name : (allowed[0] ? allowed[0].name : 'Без карты-подложки');
  }

  async function switchArchiveKindLive(item, newKind) {
    if (!item || item.kind === newKind) return;
    const wasBase = item.kind === 'base';
    item.kind = newKind;
    item.updatedAt = Date.now();

    if (map && item.layer && map.hasLayer(item.layer)) {
      map.removeLayer(item.layer);
    }

    if (wasBase && newKind === 'overlay') {
      if (localStorage.getItem('wm_base_layer') === item.name && WM.switchToBaseMap) {
        WM.switchToBaseMap(getFallbackBaseMapName(item.name));
      }
      item.visible = true;
    } else if (!wasBase && newKind === 'base' && map) {
      const oldPane = map.getPane('wm-offline-pane-' + item.id);
      if (oldPane && oldPane.parentNode) {
        oldPane.parentNode.removeChild(oldPane);
        if (map._panes) delete map._panes['wm-offline-pane-' + item.id];
      }
    }

    if (!item.isNative && !item.reader) {
      await ensureWebReaderReady(item);
    }

    if (WM.imageOverlay) {
      if (newKind === 'overlay' && WM.imageOverlay.registerOrderKeyTop) {
        WM.imageOverlay.registerOrderKeyTop('arch:' + item.id);
      } else if (newKind === 'base' && WM.imageOverlay.removeOrderKey) {
        WM.imageOverlay.removeOrderKey('arch:' + item.id);
      }
    }

    item.layer = createLeafletLayerForArchive(item);
    await saveArchiveRecord(item);
    syncBaseMapsCatalog();

    if (newKind === 'base') {
      if (WM.switchToBaseMap) {
        WM.switchToBaseMap(item.name);
      } else if (map) {
        item.layer.addTo(map);
        if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
      }
    } else {
      attachOrDetachOverlay(item);
      if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
    }
  }


  function closeArchiveHud() {
    const hud = document.getElementById('offline-archive-hud');
    if (hud) {
      hud.hidden = true;
      hud.classList.remove('collapsed');
    }
    const minBtn = document.getElementById('off-btn-min');
    if (minBtn) minBtn.textContent = '▼';
    activeHudArchiveId = null;
  }

  function initArchiveHud() {
    const hud = document.getElementById('offline-archive-hud');
    if (!hud || hud._inited) return;
    hud._inited = true;

    const getActiveItem = () => (activeHudArchiveId ? archives.get(activeHudArchiveId) : null);

    // 1. Закрыть и свернуть
    document.getElementById('off-btn-close')?.addEventListener('click', closeArchiveHud);
    document.getElementById('off-btn-min')?.addEventListener('click', () => {
      const isCol = hud.classList.toggle('collapsed');
      const minBtn = document.getElementById('off-btn-min');
      if (minBtn) minBtn.textContent = isCol ? '▲' : '▼';
    });

    // 2. Видимость (для режима слоя)
    document.getElementById('off-btn-toggle-vis')?.addEventListener('click', async () => {
      const item = getActiveItem();
      if (!item) return;
      await WM.offlineArchives.toggleVisibility(item.id);
      updateArchiveHudUI(item);
    });

    // 3. Перейти к границам
    document.getElementById('off-btn-flyto')?.addEventListener('click', () => {
      if (activeHudArchiveId) WM.offlineArchives.flyTo(activeHudArchiveId);
    });

    // 4. Сбросить визуальные параметры
    document.getElementById('off-btn-reset')?.addEventListener('click', async () => {
      const item = getActiveItem();
      if (!item) return;
      item.opacity = 85;
      item.blendMode = 'normal';
      item.zoomScheme = 'auto';
      item.updatedAt = Date.now();

      if (item.reader && item.reader.setZoomScheme) {
        await item.reader.setZoomScheme('auto');
        item.minZoom = item.reader.minZoom;
        item.maxZoom = item.reader.maxZoom;
        item.bounds = item.reader.bounds;
        if (item.layer) {
          item.layer.options.minNativeZoom = item.minZoom;
          item.layer.options.maxNativeZoom = item.maxZoom;
          if (item.bounds) item.layer.options.bounds = L.latLngBounds(item.bounds);
        }
      }
      applyArchiveVisuals(item);
      if (item.archiveType === 'sqlitedb' && item.layer) {
        if (item.isNative) {
          await saveArchiveRecord(item);
          item.layer.setUrl(`https://localhost/__offline_tiles__/${encodeURIComponent(item.id)}/{z}/{x}/{y}?v=${item.updatedAt}`);
        } else if (typeof item.layer.redraw === 'function') {
          item.layer.redraw();
        }
      }
      await saveArchiveRecord(item);
      updateArchiveHudUI(item);
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('↺ Параметры карты сброшены');
    });

    // 5. Удалить архив
    document.getElementById('off-btn-delete')?.addEventListener('click', () => {
      const item = getActiveItem();
      if (!item) return;
      if (!confirm(`Удалить офлайн-архив «${item.name}»?`)) return;
      WM.offlineArchives.deleteArchive(item.id);
    });

    // 6. Переименование
    const nameInp = document.getElementById('off-hud-name');
    nameInp?.addEventListener('change', async () => {
      const item = getActiveItem();
      if (!item) return;
      const newName = nameInp.value.trim();
      if (!newName || newName === item.name) {
        nameInp.value = item.name;
        return;
      }
      const oldName = item.name;
      item.name = newName;
      item.updatedAt = Date.now();
      if (item.kind === 'base' && localStorage.getItem('wm_base_layer') === oldName) {
        localStorage.setItem('wm_base_layer', newName);
      }
      if (localStorage.getItem('wm_quick_swap_target') === oldName) {
        localStorage.setItem('wm_quick_swap_target', newName);
        if (window.updateQuickSwapUI) window.updateQuickSwapUI();
      }
      await saveArchiveRecord(item);
      syncBaseMapsCatalog();
      if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
      updateArchiveHudUI(item);
    });
    nameInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') nameInp.blur();
    });

    // 7. Переключение «Слой поверх / Подложка» вживую
    document.getElementById('off-hud-kind')?.addEventListener('change', async (e) => {
      const item = getActiveItem();
      if (!item) return;
      await switchArchiveKindLive(item, e.target.value);
      updateArchiveHudUI(item);
    });

    // 8. Живая прозрачность (input = 60 FPS без записи на диск, change = сохранение)
    const opRange = document.getElementById('off-hud-opacity');
    const opVal = document.getElementById('off-hud-opacity-val');
    opRange?.addEventListener('input', (e) => {
      const item = getActiveItem();
      if (!item) return;
      item.opacity = parseInt(e.target.value, 10);
      if (opVal) opVal.textContent = item.opacity + '%';
      applyArchiveVisuals(item);
    });
    opRange?.addEventListener('change', async (e) => {
      const item = getActiveItem();
      if (!item) return;
      item.opacity = parseInt(e.target.value, 10);
      await saveArchiveRecord(item);
    });

    // 9. Живой режим смешивания
    document.getElementById('off-hud-blend')?.addEventListener('change', async (e) => {
      const item = getActiveItem();
      if (!item) return;
      item.blendMode = e.target.value;
      applyArchiveVisuals(item);
      await saveArchiveRecord(item);
    });

    // 10. Живое переключение схемы зумов для .sqlitedb
    document.getElementById('off-hud-zoom-scheme')?.addEventListener('change', async (e) => {
      const item = getActiveItem();
      if (!item) return;
      item.zoomScheme = e.target.value;
      item.updatedAt = Date.now();
      if (!item.isNative && item.reader && item.reader.setZoomScheme) {
        await item.reader.setZoomScheme(item.zoomScheme);
        item.minZoom = item.reader.minZoom;
        item.maxZoom = item.reader.maxZoom;
        item.bounds = item.reader.bounds;
        if (item.layer) {
          item.layer.options.minNativeZoom = item.minZoom;
          item.layer.options.maxNativeZoom = item.maxZoom;
          if (item.bounds) item.layer.options.bounds = L.latLngBounds(item.bounds);
        }
      }
      await saveArchiveRecord(item);
      updateArchiveHudUI(item);

      if (item.layer) {
        if (item.isNative && typeof item.layer.setUrl === 'function') {
          item.layer.setUrl(`https://localhost/__offline_tiles__/${encodeURIComponent(item.id)}/{z}/{x}/{y}?v=${item.updatedAt}`);
        } else if (typeof item.layer.redraw === 'function') {
          item.layer.redraw();
        }
      }
      if (WM.ui && WM.ui.showToast) {
        WM.ui.showToast(`🔍 Схема зумов: ${e.target.options[e.target.selectedIndex].text}`);
      }
    });
  }




  WM.offlineArchives = {
    isNativeApk,
    getWebSqliteLimitBytes,
    formatBytes,

    async init(m) {
      map = m;
      await openDB();
      initArchiveHud();

      // 1. В APK загружаем список из нативного менеджера
      if (isNativeApk()) {
        try {
          const rawJson = window.AndroidBridge.listOfflineMaps();
          const list = JSON.parse(rawJson || '[]');
          list.forEach(raw => {
            const item = {
              id: raw.id,
              name: raw.name || 'Офлайн-карта',
              archiveType: raw.archiveType || 'pmtiles',
              kind: raw.kind || 'overlay',
              visible: raw.visible !== false,
              opacity: raw.opacity != null ? raw.opacity : 85,
              blendMode: raw.blendMode || 'normal',
              zoomScheme: raw.zoomScheme || 'auto',
              minZoom: raw.minZoom != null ? raw.minZoom : 0,
              maxZoom: raw.maxZoom != null ? raw.maxZoom : 18,
              bounds: raw.bounds || null,
              format: raw.format || 'png',
              attribution: raw.attribution || '',
              fileSize: raw.fileSize || 0,
              isNative: true,
              readerReady: true,
              updatedAt: raw.updatedAt || Date.now()
            };
            archives.set(item.id, item);
            item.layer = createLeafletLayerForArchive(item);
            attachOrDetachOverlay(item);
          });
        } catch (e) {
          console.warn('[OfflineArchives] Ошибка чтения нативных карт:', e);
        }
      }

      // 2. В Web загружаем из IndexedDB
      const saved = await dbGetAllArchives();
      let hasRemoteUrls = false;

      for (const raw of saved) {
        const item = { ...raw, isNative: false, readerReady: false };
        archives.set(item.id, item);
        if (item.remoteUrl) {
          recordRemoteUrlHistory(item, false);
        }
        if (item.blob) {
          try {
            await ensureWebReaderReady(item);
            attachOrDetachOverlay(item);
          } catch (e) {
            console.warn('[OfflineArchives] Ошибка инициализации архива:', item.name, e);
          }
        } else if (item.remoteUrl) {
          hasRemoteUrls = true;
          item.layer = createLeafletLayerForArchive(item);
          attachOrDetachOverlay(item);
          ensureWebReaderReady(item)
            .then(() => {
              attachOrDetachOverlay(item);
              syncBaseMapsCatalog();
              if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
            })
            .catch((e) => {
              console.warn('[OfflineArchives] Удалённый PMTiles пока недоступен:', item.name, e);
            });
        }
      }

      if (hasRemoteUrls && typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          archives.forEach(item => {
            if (!item.isNative && item.remoteUrl && !item.reader) {
              ensureWebReaderReady(item)
                .then(() => {
                  attachOrDetachOverlay(item);
                  syncBaseMapsCatalog();
                  if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
                })
                .catch(() => {});
            }
          });
        });
      }

      syncBaseMapsCatalog();
    },

    async openHud(id) {
      const item = archives.get(id);
      const hud = document.getElementById('offline-archive-hud');
      if (!item || !hud) return;

      // Закрываем блокирующие окна и параллельный HUD картинок, чтобы карта была свободна
      document.getElementById('modal-overlays-list')?.classList.remove('open');
      if (WM.imageOverlay && WM.imageOverlay.isEditing && WM.imageOverlay.isEditing()) {
        WM.imageOverlay.closeEditing();
      }

      if (!item.isNative && !item.reader) {
        await ensureWebReaderReady(item);
        if (item.kind !== 'base' && item.visible !== false) {
          attachOrDetachOverlay(item);
        }
      }

      activeHudArchiveId = id;
      hud.classList.remove('collapsed');
      const minBtn = document.getElementById('off-btn-min');
      if (minBtn) minBtn.textContent = '▼';

      updateArchiveHudUI(item);
      hud.hidden = false;
    },

    openHudByName(name) {
      for (const item of archives.values()) {
        if (item.name === name) {
          return this.openHud(item.id);
        }
      }
    },

    closeHud() {
      closeArchiveHud();
    },

    isHudOpen() {
      const hud = document.getElementById('offline-archive-hud');
      return !!(hud && !hud.hidden);
    },

    openEditModal(id) {
      return this.openHud(id);
    },

    async inspectWebFile(file, fileHandle = null) {
      return inspectWebFile(file, fileHandle);
    },

    async inspectRemoteUrl(url) {
      return inspectRemoteUrl(url);
    },

    convertSqliteToPMTiles(file, opts) {
      return convertSqliteToPMTiles(file, opts);
    },

    async pickNativeFile() {
      return pickNativeFile();
    },

    async commitImport(inspectData, opts = {}) {
      if (!inspectData) throw new Error('Нет данных архива');
      const id = inspectData.id || ('off_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
      const item = {
        id,
        name: (opts.name || inspectData.name || 'Офлайн-карта').trim(),
        archiveType: inspectData.archiveType,
        kind: opts.kind || 'overlay',
        visible: true,
        opacity: opts.opacity != null ? parseInt(opts.opacity, 10) : 85,
        blendMode: opts.blendMode || 'normal',
        zoomScheme: opts.zoomScheme || inspectData.zoomScheme || 'auto',
        minZoom: inspectData.minZoom != null ? inspectData.minZoom : 0,
        maxZoom: inspectData.maxZoom != null ? inspectData.maxZoom : 18,
        bounds: inspectData.bounds || null,
        format: inspectData.format || 'png',
        attribution: inspectData.attribution || '',
        fileSize: inspectData.fileSize || 0,
        isNative: !!inspectData.isNative,
        remoteUrl: inspectData.remoteUrl || null,
        sessionOnly: !!inspectData.sessionOnly,
        blob: (inspectData.fileHandle || inspectData.remoteUrl) ? null : inspectData.file,
        fileHandle: inspectData.fileHandle || null,
        reader: inspectData.reader || null,
        readerReady: true,
        updatedAt: Date.now()
      };

      if (item.reader && item.reader.setZoomScheme) {
        await item.reader.setZoomScheme(item.zoomScheme);
        item.minZoom = item.reader.minZoom;
        item.maxZoom = item.reader.maxZoom;
        item.bounds = item.reader.bounds;
      }

      if (item.remoteUrl) {
        recordRemoteUrlHistory(item, true);
      }
      await saveArchiveRecord(item);
      archives.set(item.id, item);
      if (item.kind !== 'base' && WM.imageOverlay && WM.imageOverlay.registerOrderKeyTop) {
        WM.imageOverlay.registerOrderKeyTop('arch:' + item.id);
      }
      item.layer = createLeafletLayerForArchive(item);
      syncBaseMapsCatalog();

      if (item.kind === 'base') {
        if (WM.switchToBaseMap) {
          WM.switchToBaseMap(item.name);
        } else if (WM.rebuildBaseLayersControl) {
          WM.rebuildBaseLayersControl();
        }
      } else {
        attachOrDetachOverlay(item);
        if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
      }

      if (item.bounds && map) {
        map.fitBounds(item.bounds, { padding: [30, 30], maxZoom: Math.min(16, item.maxZoom || 16) });
      }
      return item;
    },

    getArchives() {
      return Array.from(archives.values());
    },

    getArchive(id) {
      return archives.get(id) || null;
    },

    getOverlayLayersMap() {
      const res = {};
      archives.forEach(item => {
        if (item.kind !== 'base' && item.layer) {
          res[`📦 ${item.name}`] = item.layer;
        }
      });
      return res;
    },

    async handleOverlayToggle(layerDisplayName, isVisible) {
      if (!layerDisplayName || !layerDisplayName.startsWith('📦 ')) return;
      const rawName = layerDisplayName.slice(3);
      for (const item of archives.values()) {
        if (item.kind !== 'base' && item.name === rawName) {
          if (isVisible && !item.isNative && !item.reader) {
            const ok = await ensureWebReaderReady(item);
            if (!ok) {
              if (WM.ui && WM.ui.showToast) WM.ui.showToast('⚠️ Требуется повторно разрешить доступ к файлу в списке карт');
              return;
            }
          }
          item.visible = !!isVisible;
          attachOrDetachOverlay(item);
          await saveArchiveRecord(item);
          if (activeHudArchiveId === item.id) updateArchiveHudUI(item);
          break;
        }
      }
    },

    async toggleVisibility(id) {
      const item = archives.get(id);
      if (!item) return false;

      if (!item.isNative && !item.reader && item.visible === false) {
        const ok = await ensureWebReaderReady(item);
        if (!ok) {
          if (WM.ui && WM.ui.showToast) WM.ui.showToast('⚠️ Нет доступа к файлу (удалите и добавьте заново)');
          return false;
        }
      }

      if (item.kind === 'base') {
        if (WM.switchToBaseMap) WM.switchToBaseMap(item.name);
        return true;
      }

      item.visible = !(item.visible !== false);
      attachOrDetachOverlay(item);
      await saveArchiveRecord(item);
      if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
      return item.visible;
    },

    flyTo(id) {
      const item = archives.get(id);
      if (!item || !map) return;
      if (item.bounds) {
        map.fitBounds(item.bounds, { padding: [30, 30], maxZoom: Math.min(16, item.maxZoom || 16) });
      } else {
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('ℹ️ Границы карты не указаны в метаданных');
      }
    },


    deleteArchive(id) {
      if (activeHudArchiveId === id) closeArchiveHud();
      const item = archives.get(id);
      if (!item) return;

      if (item.kind === 'base' && localStorage.getItem('wm_base_layer') === item.name && WM.switchToBaseMap) {
        WM.switchToBaseMap('Схема OSM (Классика)');
      }
      if (localStorage.getItem('wm_quick_swap_target') === item.name) {
        localStorage.removeItem('wm_quick_swap_target');
        if (window.updateQuickSwapUI) window.updateQuickSwapUI();
      }

      if (item.layer && map && map.hasLayer(item.layer)) {
        map.removeLayer(item.layer);
      }

      
      if (item.reader && typeof item.reader.close === 'function') {
        item.reader.close();
      }

      const paneName = 'wm-offline-pane-' + item.id;
      if (map) {
        const pane = map.getPane(paneName);
        if (pane && pane.parentNode) {
          pane.parentNode.removeChild(pane);
          if (map._panes) delete map._panes[paneName];
        }
      }

      if (item.isNative && window.AndroidBridge && window.AndroidBridge.deleteOfflineMap) {
        window.AndroidBridge.deleteOfflineMap(item.id);
      } else {
        dbDeleteArchive(item.id);
      }

      archives.delete(id);
      if (WM.imageOverlay && WM.imageOverlay.removeOrderKey) {
        WM.imageOverlay.removeOrderKey('arch:' + id);
      }
      syncBaseMapsCatalog();
      if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
      if (WM.ui && WM.ui.showToast) WM.ui.showToast(`🗑️ Архив «${item.name}» удалён`);
    },

    getRemoteUrlHistory() {
      return loadRemoteUrlHistory();
    },

    findArchiveByRemoteUrl(url) {
      return findArchiveByRemoteUrl(url);
    },

    addRemoteUrlToHistory({ url, name, kind, opacity, blendMode, minZoom, maxZoom, bounds, format, fileSize }) {
      const cleanUrl = normalizeRemoteUrl(url);
      if (!/^https?:\/\/\S+/i.test(cleanUrl)) {
        throw new Error('Укажите корректный URL (http:// или https://)');
      }
      return recordRemoteUrlHistory({
        remoteUrl: cleanUrl,
        name,
        kind: kind || 'overlay',
        opacity: opacity != null ? opacity : 85,
        blendMode: blendMode || 'normal',
        minZoom,
        maxZoom,
        bounds,
        format,
        fileSize
      }, false);
    },

    updateRemoteUrlHistoryEntry(id, patch = {}) {
      const list = loadRemoteUrlHistory();
      const idx = list.findIndex(x => x.id === id);
      if (idx === -1) return null;
      const updated = { ...list[idx], ...patch };
      if (patch.url) {
        const cleanUrl = normalizeRemoteUrl(patch.url);
        if (!/^https?:\/\/\S+/i.test(cleanUrl)) {
          throw new Error('Укажите корректный URL (http:// или https://)');
        }
        updated.url = cleanUrl;
      }
      list[idx] = updated;
      saveRemoteUrlHistory(list);
      return updated;
    },

    removeRemoteUrlFromHistory(id) {
      const list = loadRemoteUrlHistory().filter(x => x.id !== id);
      saveRemoteUrlHistory(list);
      return list;
    },

    async connectRemoteUrlFromHistory(id) {
      const list = loadRemoteUrlHistory();
      const entry = list.find(x => x.id === id);
      if (!entry || !entry.url) throw new Error('Запись URL не найдена');

      const existing = findArchiveByRemoteUrl(entry.url);
      if (existing) return existing;

      const inspectData = await inspectRemoteUrl(entry.url);
      if (inspectData.isVector) {
        if (inspectData.reader && inspectData.reader.close) inspectData.reader.close();
        throw new Error('Архив содержит векторные тайлы (MVT/PBF), которые пока не поддерживаются');
      }

      return await this.commitImport(inspectData, {
        name: entry.name || inspectData.name,
        kind: entry.kind || 'overlay',
        opacity: entry.opacity != null ? entry.opacity : 85,
        blendMode: entry.blendMode || 'normal'
      });
    },

    clearAll() {
      Array.from(archives.keys()).forEach(id => this.deleteArchive(id));
    }

  };
})();