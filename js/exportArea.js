(function () {
  'use strict';
  const WM = window.WM = window.WM || {};
  if (WM.exportArea && WM.exportArea._loaded) return;

  const TILE = 256;
  const DEG = Math.PI / 180;
  const EARTH_R = 6378137.0;
  const WORLD_CIRCUMFERENCE = 2 * Math.PI * EARTH_R;
  const TILE_CACHE_NAME = 'wm-tiles-v1';

  const IS_MOBILE = !!(window.L && L.Browser && L.Browser.mobile);
  const MAX_CANVAS_DIM = IS_MOBILE ? 6144 : 12288;
  const MAX_CANVAS_PIXELS = IS_MOBILE ? 24_000_000 : 96_000_000;
  const MAX_TILES_HARD = 2400;
  const MAX_ARCHIVE_TILES = 15000;

  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  }[m]));

  function toast(msg, ms = 2800) {
    if (WM.ui && typeof WM.ui.showToast === 'function') WM.ui.showToast(msg, ms);
    else console.info('[ExportArea]', msg);
  }

  function toCanvasBlend(mode) {
    if (!mode || mode === 'normal') return 'source-over';
    return mode;
  }

  let _saveReqSeq = 0;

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
    const reqId = 'wm_ea_dl_' + Date.now() + '_' + (++_saveReqSeq);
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
        toast('❌ ' + (err && err.message ? err.message : 'Ошибка сохранения файла'), 3500);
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

  // =========================================================================
  // 1. МАТЕМАТИКА ПРОЕКЦИЙ (EPSG:3857 & EPSG:3395)
  // =========================================================================
  function normalizeBounds(b) {
    if (!b) return null;
    const w = clamp(Number(b.w ?? b.getWest?.() ?? 0), -179.999, 179.999);
    const e = clamp(Number(b.e ?? b.getEast?.() ?? 0), -179.999, 179.999);
    const s = clamp(Number(b.s ?? b.getSouth?.() ?? 0), -85.051128, 85.051128);
    const n = clamp(Number(b.n ?? b.getNorth?.() ?? 0), -85.051128, 85.051128);
    return {
      w: Math.min(w, e),
      e: Math.max(w, e),
      s: Math.min(s, n),
      n: Math.max(s, n)
    };
  }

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

  function latLngToMeters3857(lat, lng) {
    const cLat = clamp(lat, -85.05112878, 85.05112878);
    const x = EARTH_R * lng * DEG;
    const y = EARTH_R * Math.log(Math.tan(Math.PI / 4 + (cLat * DEG) / 2));
    return { x, y };
  }

  function latToYandexTileY(lat, z) {
    const n = 1 << z;
    const rLat = clamp(lat, -85.051128, 85.051128) * DEG;
    const b = 6356752.3142;
    const e = Math.sqrt(1 - (b * b) / (EARTH_R * EARTH_R));
    const sinPhi = Math.sin(rLat);
    const ts = Math.tan(Math.PI / 4 - rLat / 2) / Math.pow((1 - e * sinPhi) / (1 + e * sinPhi), e / 2);
    const mercY = -EARTH_R * Math.log(Math.max(ts, 1e-10));
    return clamp(Math.floor((1 - (mercY + WORLD_CIRCUMFERENCE / 2) / WORLD_CIRCUMFERENCE) * n), 0, n - 1);
  }

  function computeRectMetrics(bounds, targetZ) {
    const b = normalizeBounds(bounds);
    const nw = project3857Px(b.n, b.w, targetZ);
    const se = project3857Px(b.s, b.e, targetZ);
    const outW = Math.max(1, Math.round(se.x - nw.x));
    const outH = Math.max(1, Math.round(se.y - nw.y));

    const minTx = Math.floor(nw.x / TILE);
    const maxTx = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
    const minTy = Math.floor(nw.y / TILE);
    const maxTy = Math.floor(Math.max(nw.y, se.y - 0.001) / TILE);
    const tilesX = maxTx - minTx + 1;
    const tilesY = maxTy - minTy + 1;

    const avgLat = (b.n + b.s) * 0.5;
    const cosLat = Math.max(0.05, Math.cos(avgLat * DEG));
    const widthKm = (b.e - b.w) * 111.320 * cosLat;
    const heightKm = (b.n - b.s) * 111.132;

    return {
      bounds: b,
      targetZ,
      ox: nw.x,
      oy: nw.y,
      outW,
      outH,
      minTx,
      maxTx,
      minTy,
      maxTy,
      tilesX,
      tilesY,
      tileCount: tilesX * tilesY,
      widthKm,
      heightKm,
      areaKm2: Math.max(0.001, widthKm * heightKm),
      overCanvasLimit: outW > MAX_CANVAS_DIM || outH > MAX_CANVAS_DIM || (outW * outH) > MAX_CANVAS_PIXELS,
      overTileLimit: (tilesX * tilesY) > MAX_TILES_HARD
    };
  }

  function toQuadKey(x, y, z) {
    let q = '';
    for (let i = z; i > 0; i--) {
      let digit = 0;
      const mask = 1 << (i - 1);
      if ((x & mask) !== 0) digit += 1;
      if ((y & mask) !== 0) digit += 2;
      q += digit;
    }
    return q;
  }

  function formatTileTemplate(tpl, coords, opts = {}) {
    const n = Math.pow(2, coords.z);
    const rawSubs = opts.subdomains;
    const subs = Array.isArray(rawSubs) && rawSubs.length
      ? rawSubs
      : (typeof rawSubs === 'string' && rawSubs.length ? rawSubs.split('') : ['a', 'b', 'c']);
    const s = subs[Math.abs(coords.x + coords.y) % subs.length];
    const yTms = n - 1 - coords.y;
    const yVal = (opts.isTms && !/\{-y\}/i.test(tpl)) ? yTms : coords.y;
    const q = toQuadKey(coords.x, coords.y, coords.z);
    const hash = ((coords.x % 4) + 4) % 4 + (((coords.y % 4) + 4) % 4) * 4;
    return tpl
      .replace(/\{z\}/gi, String(coords.z))
      .replace(/\{x\}/gi, String(coords.x))
      .replace(/\{-y\}/gi, String(yTms))
      .replace(/\{y\}/gi, String(yVal))
      .replace(/\{s\}/gi, String(s))
      .replace(/\{q\}/gi, q)
      .replace(/\{hash\}/gi, String(hash));
  }

  function isArchiveFormat(fmt) {
    return fmt === 'pmtiles' || fmt === 'mbtiles' || fmt === 'sqlitedb';
  }

  function countTilesForZoomRange(bounds, minZ, maxZ) {
    const b = normalizeBounds(bounds);
    let total = 0;
    for (let z = minZ; z <= maxZ; z++) {
      const maxC = (1 << z) - 1;
      const nw = project3857Px(b.n, b.w, z);
      const se = project3857Px(b.s, b.e, z);
      const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
      const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
      const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
      const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);
      total += (maxTx - minTx + 1) * (maxTy - minTy + 1);
    }
    return total;
  }

  function resolveArchiveZoomRange(screenZ, targetZ, minZOpt) {
    let minZ = targetZ;
    if (minZOpt === 'single') {
      minZ = targetZ;
    } else if (!minZOpt || minZOpt === 'screen' || minZOpt === 'auto') {
      minZ = Math.min(screenZ, targetZ);
    } else {
      const parsed = parseInt(minZOpt, 10);
      if (!isNaN(parsed)) minZ = clamp(parsed, 3, targetZ);
    }
    return { minZoom: minZ, maxZoom: targetZ };
  }

  // =========================================================================
  // 2. CACHE-FIRST ЗАГРУЗКА ТАЙЛОВ ИЗ ЛОКАЛЬНОЙ ПАМЯТИ И СЕТИ
  // =========================================================================
  let _cacheObjPromise = null;
  function getTileCacheStorage() {
    if (!('caches' in window)) return Promise.resolve(null);
    if (!_cacheObjPromise) {
      _cacheObjPromise = caches.open(TILE_CACHE_NAME).catch(() => null);
    }
    return _cacheObjPromise;
  }

  async function readCachedBlobFirst(url) {
    if (!url) return null;
    if (WM.offlineArea && typeof WM.offlineArea.readCachedBlob === 'function') {
      try {
        const b = await WM.offlineArea.readCachedBlob(url);
        if (b && b.size > 0) return b;
      } catch (e) {}
    }
    const tc = await getTileCacheStorage();
    if (tc) {
      try {
        const hit = await tc.match(url, { ignoreVary: true });
        if (hit && hit.ok && hit.type !== 'opaque') {
          const b = await hit.blob();
          if (b && b.size > 0) return b;
        }
      } catch (e) {}
    }
    return null;
  }

  async function decodeImageBlob(blob) {
    if ('createImageBitmap' in window) {
      try {
        return await createImageBitmap(blob, { premultiplyAlpha: 'none' });
      } catch (e) {}
    }
    return new Promise((res, rej) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const u = URL.createObjectURL(blob);
      img.onload = () => { URL.revokeObjectURL(u); res(img); };
      img.onerror = e => { URL.revokeObjectURL(u); rej(e); };
      img.src = u;
    });
  }

  async function sniffBlobMime(blob) {
    if (!blob || blob.size < 12) return (blob && blob.type) || '';
    try {
      const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
      if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47) return 'image/png';
      if (head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF) return 'image/jpeg';
      if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
          head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) {
        return 'image/webp';
      }
    } catch (e) {}
    return blob.type || '';
  }

  async function fetchTileBlobCorsCached(url, signal, timeoutMs = 9000) {
    const cachedBlob = await readCachedBlobFirst(url);
    if (cachedBlob) {
      return { blob: cachedBlob, fromCache: true };
    }
    if (navigator.onLine === false) return { blob: null, offlineMiss: true };

    const ctl = new AbortController();
    const onAb = () => ctl.abort();
    if (signal) signal.addEventListener('abort', onAb, { once: true });
    const tm = setTimeout(() => ctl.abort(), timeoutMs);

    try {
      const resp = await fetch(url, { mode: 'cors', signal: ctl.signal });
      if (!resp.ok) return { blob: null, status: resp.status };
      const clone = resp.clone();
      const blob = await resp.blob();
      if (!blob || blob.size === 0) return { blob: null, empty: true };
      getTileCacheStorage().then(tc => {
        if (tc) tc.put(url, clone).catch(() => {});
      }).catch(() => {});
      return { blob, fromCache: false };
    } catch (e) {
      if (signal && signal.aborted) throw e;
      return { blob: null, corsOrNetErr: true };
    } finally {
      clearTimeout(tm);
      if (signal) signal.removeEventListener('abort', onAb);
    }
  }

  async function fetchImageCorsCached(url, signal, timeoutMs = 9000) {
    const res = await fetchTileBlobCorsCached(url, signal, timeoutMs);
    if (!res.blob) return { img: null, status: res.status, offlineMiss: res.offlineMiss, empty: res.empty, corsOrNetErr: res.corsOrNetErr };
    try {
      const bmp = await decodeImageBlob(res.blob);
      return { img: bmp, fromCache: res.fromCache };
    } catch (e) {
      return { img: null, decodeErr: true };
    }
  }

  async function runPool(items, concurrency, fn, signal) {
    let idx = 0;
    const workers = [];
    const n = Math.min(concurrency, items.length);
    for (let w = 0; w < n; w++) {
      workers.push((async () => {
        while (idx < items.length) {
          if (signal && signal.aborted) return;
          const item = items[idx++];
          await fn(item);
        }
      })());
    }
    await Promise.all(workers);
  }

  // =========================================================================
  // 3. АДАПТЕР БАЗОВЫХ КАРТ И РЕНДЕР ПОДЛОЖКИ
  // =========================================================================
  function makeCustomTileMapDef(item) {
    const isOverlay = item.kind === 'overlay';
    const isYandex = item.projection === 'yandex';
    const isTms = item.projection === 'tms';
    const isQuadkey = item.projection === 'quadkey' || /\{q\}/i.test(item.templateUrl || '');
    const zOff = (item.tileSize === 512 && item.zoomOffset === -1) ? -1 : 0;
    const isActiveOverlay = isOverlay && localStorage.getItem('wm_ctm_ov_on_' + item.id) === 'true';
    return {
      id: 'ctm_' + item.id,
      customId: item.id,
      name: item.name,
      category: 'user',
      isCustomTileMap: true,
      isOverlay,
      opacity: isOverlay ? clamp((item.opacity != null ? item.opacity : 85) / 100, 0.1, 1) : 1,
      isActive: !isOverlay ? (localStorage.getItem('wm_base_layer') === item.name) : isActiveOverlay,
      sublayers: [{
        tpl: item.templateUrl,
        subdomains: Array.isArray(item.subdomains) && item.subdomains.length ? item.subdomains : ['a', 'b', 'c'],
        minZ: Math.max(0, item.minZoom != null ? item.minZoom : 0),
        maxZ: Math.min(20, item.maxNativeZoom != null ? item.maxNativeZoom : 18),
        minShowZ: item.minZoom != null ? item.minZoom : 0,
        zIndex: 1,
        tileSize: item.tileSize === 512 ? 512 : 256,
        zoomOffset: zOff,
        isYandex,
        isTms,
        isQuadkey
      }]
    };
  }

  function getCustomTileOverlaysAll() {
    if (!WM.customTileMaps || typeof WM.customTileMaps.getAll !== 'function') return [];
    return WM.customTileMaps.getAll()
      .filter(item => item && item.templateUrl && item.kind === 'overlay')
      .map(item => makeCustomTileMapDef(item));
  }

  function getActiveCustomUrlOverlays() {
    return getCustomTileOverlaysAll().filter(d => d.isActive);
  }

  function getAvailableBaseMaps() {
    const cat = Array.isArray(WM.baseMapsCatalog) ? WM.baseMapsCatalog : [];
    const curName = localStorage.getItem('wm_base_layer') || '';
    const result = cat.filter(m => m && m.layer && m.id !== 'noBase').map(m => {
      const rawLayers = typeof m.layer.getLayers === 'function' ? m.layer.getLayers() : [m.layer];
      const isYandex = !!m.isYandex || m.projection === 'yandex' || /yandex/i.test(m.id || '') || /яндекс/i.test(m.name || '');
      const sublayers = [];
      rawLayers.forEach(l => {
        if (!l) return;
        let tpl = l._url || '';
        if (!tpl && /maps-for-free/i.test(m.id + ' ' + m.name)) {
          tpl = 'https://maps-for-free.com/layer/relief/z{z}/row{y}/{z}_{x}-{y}.jpg';
        }
        if (!tpl && m.testUrl && !/tile\?/.test(m.testUrl)) tpl = m.testUrl;
        if (!tpl) return;
        const opt = l.options || {};
        sublayers.push({
          tpl,
          subdomains: opt.subdomains !== undefined ? opt.subdomains : (m.subdomains || ['a', 'b', 'c']),
          minZ: Math.max(0, opt.minNativeZoom != null ? opt.minNativeZoom : (opt.minZoom || 0)),
          maxZ: Math.min(20, opt.maxNativeZoom != null ? opt.maxNativeZoom : (opt.maxZoom || 18)),
          minShowZ: opt.minZoom || 0,
          zIndex: opt.zIndex || 1,
          tileSize: opt.tileSize || 256,
          zoomOffset: opt.zoomOffset || 0,
          isYandex,
          isTms: !!opt.tms || !!m.isTms || m.projection === 'tms',
          isQuadkey: m.projection === 'quadkey' || /\{q\}/i.test(tpl)
        });
      });
      sublayers.sort((a, b) => a.zIndex - b.zIndex);
      return {
        id: m.id,
        name: m.name,
        category: m.category || m.group || 'other',
        isCustomTileMap: !!m.isCustomTileMap,
        isOverlay: false,
        opacity: 1,
        isActive: m.name === curName,
        sublayers
      };
    }).filter(m => m.sublayers.length > 0);

    // Дополняем картами из модуля WM.customTileMaps (включая наложения kind === 'overlay')
    if (WM.customTileMaps && typeof WM.customTileMaps.getAll === 'function') {
      const seenIds = new Set(result.map(r => r.id));
      WM.customTileMaps.getAll().forEach(item => {
        if (!item || !item.templateUrl) return;
        const ctmId = 'ctm_' + item.id;
        if (seenIds.has(ctmId)) return;
        seenIds.add(ctmId);
        result.push(makeCustomTileMapDef(item));
      });
    }

    // Дополняем пользовательскими наложенными картами-картинками (включая деформированные)
    if (WM.imageOverlay && typeof WM.imageOverlay.getAllOverlays === 'function') {
      WM.imageOverlay.getAllOverlays().forEach(ov => {
        if (!ov || !ov.id || ov.isMultiTile) return;
        const ovBounds = WM.imageOverlay.getOverlayBounds ? WM.imageOverlay.getOverlayBounds(ov) : null;
        if (!ovBounds) return;
        result.push({
          id: 'imgov_' + ov.id,
          overlayId: ov.id,
          name: ov.name || 'Наложенная карта',
          category: 'imageOverlay',
          isImageOverlay: true,
          isOverlay: true,
          opacity: clamp((ov.opacity != null ? ov.opacity : 80) / 100, 0.05, 1),
          blendMode: ov.blendMode || 'normal',
          overlayBounds: ovBounds,
          isActive: ov.visible !== false,
          sublayers: [{ minZ: 0, maxZ: 20, minShowZ: 0, zIndex: 1 }]
        });
      });
    }

    return result;
  }

  async function renderBaseMapToCanvas(ctx, metrics, mapDef, signal, onStep) {
    const { bounds, targetZ, ox, oy, outW, outH } = metrics;
    let okCount = 0;
    let corsErrors = 0;

    if (mapDef.isImageOverlay && WM.imageOverlay && typeof WM.imageOverlay.renderOverlayToCanvas === 'function') {
      const res = await WM.imageOverlay.renderOverlayToCanvas(ctx, metrics, mapDef.overlayId, {
        applyOpacity: false,
        applyBlendMode: false,
        signal,
        onStep
      });
      return { okCount: res ? res.okCount : 0, corsErrors: 0, outW, outH };
    }

    // Если активен региональный или обзорный зум <= 5 (или <= 11 для редких), можно дорисовать OSM fallbackUnderlay под низ
    const isRegional = mapDef.category === 'rare' || mapDef.category === 'historical';
    const maxUnderlayZ = isRegional ? 11 : 5;
    if (targetZ <= maxUnderlayZ && !mapDef.isOverlay) {
      const uZ = Math.min(targetZ, 5);
      const uScale = Math.pow(2, targetZ - uZ);
      const uNw = project3857Px(bounds.n, bounds.w, uZ);
      const uSe = project3857Px(bounds.s, bounds.e, uZ);
      const uMinX = Math.floor(uNw.x / TILE), uMaxX = Math.floor(uSe.x / TILE);
      const uMinY = Math.floor(uNw.y / TILE), uMaxY = Math.floor(uSe.y / TILE);
      const uTasks = [];
      for (let ty = uMinY; ty <= uMaxY; ty++) {
        for (let tx = uMinX; tx <= uMaxX; tx++) uTasks.push({ z: uZ, x: tx, y: ty });
      }
      await runPool(uTasks, 4, async c => {
        const url = formatTileTemplate('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', c, { subdomains: ['a', 'b', 'c'] });
        const r = await fetchImageCorsCached(url, signal);
        if (r.img) {
          const dx = c.x * TILE * uScale - ox;
          const dy = c.y * TILE * uScale - oy;
          ctx.drawImage(r.img, dx, dy, TILE * uScale, TILE * uScale);
          if (r.img.close) r.img.close();
        }
      }, signal);
    }

    for (const sl of mapDef.sublayers) {
      if (signal && signal.aborted) break;
      if (targetZ < sl.minShowZ) continue;
      const zTile = clamp(targetZ + (sl.zoomOffset || 0), sl.minZ, sl.maxZ);
      const n = 1 << zTile;
      const tasks = [];

      if (sl.isYandex && window.L && L.CRS && L.CRS.EPSG3395) {
        const minX = clamp(Math.floor(((bounds.w + 180) / 360) * n), 0, n - 1);
        const maxX = clamp(Math.floor(((bounds.e + 180) / 360) * n), 0, n - 1);
        const minY = Math.min(latToYandexTileY(bounds.n, zTile), latToYandexTileY(bounds.s, zTile));
        const maxY = Math.max(latToYandexTileY(bounds.n, zTile), latToYandexTileY(bounds.s, zTile));
        for (let ty = minY; ty <= maxY; ty++) {
          for (let tx = minX; tx <= maxX; tx++) tasks.push({ z: zTile, x: tx, y: ty });
        }
      } else {
        const nw = project3857Px(bounds.n, bounds.w, zTile);
        const se = project3857Px(bounds.s, bounds.e, zTile);
        const minX = Math.floor(nw.x / TILE);
        const maxX = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
        const minY = Math.max(0, Math.floor(nw.y / TILE));
        const maxY = Math.min(n - 1, Math.floor(Math.max(nw.y, se.y - 0.001) / TILE));
        for (let ty = minY; ty <= maxY; ty++) {
          for (let tx = minX; tx <= maxX; tx++) tasks.push({ z: zTile, x: ((tx % n) + n) % n, y: ty, rawX: tx });
        }
      }

      const scale = Math.pow(2, targetZ - zTile);
      await runPool(tasks, 6, async c => {
        const url = formatTileTemplate(sl.tpl, c, { subdomains: sl.subdomains, isTms: sl.isTms });
        const r = await fetchImageCorsCached(url, signal);
        if (r.img) {
          if (sl.isYandex && window.L && L.CRS && L.CRS.EPSG3395) {
            const nwLL = L.CRS.EPSG3395.pointToLatLng(L.point(c.x * TILE, c.y * TILE), zTile);
            const seLL = L.CRS.EPSG3395.pointToLatLng(L.point((c.x + 1) * TILE, (c.y + 1) * TILE), zTile);
            const nw3857 = project3857Px(nwLL.lat, nwLL.lng, targetZ);
            const se3857 = project3857Px(seLL.lat, seLL.lng, targetZ);
            ctx.drawImage(
              r.img,
              nw3857.x - ox,
              nw3857.y - oy,
              (se3857.x - nw3857.x) + 0.6,
              (se3857.y - nw3857.y) + 0.6
            );
          } else {
            const tx = c.rawX != null ? c.rawX : c.x;
            const dx = tx * TILE * scale - ox;
            const dy = c.y * TILE * scale - oy;
            ctx.drawImage(r.img, dx, dy, TILE * scale + 0.4, TILE * scale + 0.4);
          }
          if (r.img.close) r.img.close();
          okCount++;
        } else if (r.corsOrNetErr) {
          corsErrors++;
        }
        if (onStep) onStep();
      }, signal);
    }

    return { okCount, corsErrors, outW, outH };
  }

  // =========================================================================
  // 4. СБОРКА НЕПРЕРЫВНОЙ МАТРИЦЫ ВЫСОТ DEM + ЭКСПОРТ (GeoTIFF / Terrarium / ASC)
  // =========================================================================
  async function buildStitchedDemGrid(bounds, targetZ, signal, onStep, padPx = 0) {
    const zDem = clamp(targetZ, 5, 17);
    const nw = project3857Px(bounds.n, bounds.w, zDem);
    const se = project3857Px(bounds.s, bounds.e, zDem);

    const gridW = Math.max(2, Math.round(se.x - nw.x));
    const gridH = Math.max(2, Math.round(se.y - nw.y));

    // Ограничиваем матрицу, если слишком огромная (например z=17 на большой области)
    const maxDim = 2048;
    const ds = Math.max(1, Math.ceil(Math.max(gridW, gridH) / maxDim));
    const w = Math.max(2, Math.round(gridW / ds));
    const h = Math.max(2, Math.round(gridH / ds));

    const ox = nw.x;
    const oy = nw.y;
    const n = 1 << zDem;

    const minTx = Math.floor((ox - padPx * ds) / TILE);
    const maxTx = Math.floor((ox + w * ds + padPx * ds - 0.001) / TILE);
    const minTy = Math.max(0, Math.floor((oy - padPx * ds) / TILE));
    const maxTy = Math.min(n - 1, Math.floor((oy + h * ds + padPx * ds - 0.001) / TILE));

    const tileCoords = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        tileCoords.push({ z: zDem, x: ((tx % n) + n) % n, y: ty, rawX: tx });
      }
    }

    const loadedTiles = new Map();
    await runPool(tileCoords, 4, async c => {
      if (signal && signal.aborted) return;
      if (WM.demRelief && typeof WM.demRelief.loadDemTileWithFallback === 'function') {
        try {
          const img = await WM.demRelief.loadDemTileWithFallback({ z: c.z, x: c.x, y: c.y });
          if (img && !img._isEmptyFallback) {
            const tw = img.naturalWidth || img.width || TILE;
            const th = img.naturalHeight || img.height || TILE;
            const cv = document.createElement('canvas');
            cv.width = tw; cv.height = th;
            const cCtx = cv.getContext('2d', { willReadFrequently: true });
            cCtx.drawImage(img, 0, 0);
            loadedTiles.set(`${c.rawX}:${c.y}`, {
              data: cCtx.getImageData(0, 0, tw, th).data,
              size: tw
            });
          }
        } catch (e) {}
      }
      if (onStep) onStep();
    }, signal);

    const totalW = w + padPx * 2;
    const totalH = h + padPx * 2;
    const elev = new Float32Array(totalW * totalH);
    let validCount = 0;
    let minH = Infinity;
    let maxH = -Infinity;

    for (let gy = 0; gy < totalH; gy++) {
      const worldY = oy + (gy - padPx) * ds;
      const ty = clamp(Math.floor(worldY / TILE), 0, n - 1);
      const localYFrac = (worldY - ty * TILE) / TILE;

      for (let gx = 0; gx < totalW; gx++) {
        const worldX = ox + (gx - padPx) * ds;
        const tx = Math.floor(worldX / TILE);
        const localXFrac = (worldX - tx * TILE) / TILE;

        const t = loadedTiles.get(`${tx}:${ty}`);
        const outIdx = gy * totalW + gx;
        if (!t) {
          elev[outIdx] = -9999;
          continue;
        }
        const px = clamp(Math.floor(localXFrac * t.size), 0, t.size - 1);
        const py = clamp(Math.floor(localYFrac * t.size), 0, t.size - 1);
        const i = (py * t.size + px) * 4;
        if (t.data[i + 3] < 30) {
          elev[outIdx] = -9999;
          continue;
        }
        const rawH = (t.data[i] * 256.0 + t.data[i + 1] + t.data[i + 2] / 256.0) - 32768.0;
        if (rawH < -1000) {
          elev[outIdx] = -9999;
          continue;
        }
        elev[outIdx] = rawH;
        validCount++;
        if (gx >= padPx && gx < totalW - padPx && gy >= padPx && gy < totalH - padPx) {
          if (rawH < minH) minH = rawH;
          if (rawH > maxH) maxH = rawH;
        }
      }
    }

    if (minH === Infinity) { minH = 0; maxH = 0; }
    return {
      elev,
      w,
      h,
      pad: padPx,
      totalW,
      totalH,
      zDem,
      ds,
      ox,
      oy,
      bounds,
      validCount,
      minH,
      maxH
    };
  }

  function encodeGeoTiffFloat32(demGrid) {
    const { elev, w, h, pad, totalW, bounds } = demGrid;
    const mNW = latLngToMeters3857(bounds.n, bounds.w);
    const mSE = latLngToMeters3857(bounds.s, bounds.e);
    const scaleX = (mSE.x - mNW.x) / w;
    const scaleY = (mNW.y - mSE.y) / h;

    // 14 IFD entries sorted ascending by tag ID
    const entries = [
      { tag: 256, type: 4, count: 1, val: w },                     // ImageWidth
      { tag: 257, type: 4, count: 1, val: h },                     // ImageLength
      { tag: 258, type: 3, count: 1, val: 32 },                    // BitsPerSample
      { tag: 259, type: 3, count: 1, val: 1 },                     // Compression = None
      { tag: 262, type: 3, count: 1, val: 1 },                     // PhotometricInterpretation = BlackIsZero
      { tag: 273, type: 4, count: 1, val: 0 },                     // StripOffsets (patched below)
      { tag: 277, type: 3, count: 1, val: 1 },                     // SamplesPerPixel
      { tag: 278, type: 4, count: 1, val: h },                     // RowsPerStrip
      { tag: 279, type: 4, count: 1, val: w * h * 4 },             // StripByteCounts
      { tag: 339, type: 3, count: 1, val: 3 },                     // SampleFormat = IEEE float
      { tag: 33550, type: 12, count: 3, extra: 'scale' },          // ModelPixelScaleTag (DOUBLE)
      { tag: 33922, type: 12, count: 6, extra: 'tie' },            // ModelTiepointTag (DOUBLE)
      { tag: 34735, type: 3, count: 16, extra: 'geokeys' },        // GeoKeyDirectoryTag (SHORT)
      { tag: 42113, type: 2, count: 6, extra: 'nodata' }           // GDAL_NODATA ('-9999\0')
    ];

    const ifdOffset = 8;
    const ifdSize = 2 + entries.length * 12 + 4;
    let cursor = ifdOffset + ifdSize;

    const scaleOffset = cursor; cursor += 24;
    const tieOffset = cursor; cursor += 48;
    const geokeysOffset = cursor; cursor += 32;
    const nodataOffset = cursor; cursor += 6;
    cursor = (cursor + 3) & ~3; // 4-byte align
    const dataOffset = cursor;
    const totalBytes = dataOffset + w * h * 4;

    const ab = new ArrayBuffer(totalBytes);
    const dv = new DataView(ab);
    const u8 = new Uint8Array(ab);

    // Header: 'II' + 42 + IFD offset
    u8[0] = 0x49; u8[1] = 0x49;
    dv.setUint16(2, 42, true);
    dv.setUint32(4, ifdOffset, true);

    dv.setUint16(ifdOffset, entries.length, true);
    let eOff = ifdOffset + 2;
    for (const ent of entries) {
      dv.setUint16(eOff, ent.tag, true);
      dv.setUint16(eOff + 2, ent.type, true);
      dv.setUint32(eOff + 4, ent.count, true);
      let v = ent.val || 0;
      if (ent.tag === 273) v = dataOffset;
      else if (ent.extra === 'scale') v = scaleOffset;
      else if (ent.extra === 'tie') v = tieOffset;
      else if (ent.extra === 'geokeys') v = geokeysOffset;
      else if (ent.extra === 'nodata') v = nodataOffset;
      if (ent.type === 3 && ent.count === 1) {
        dv.setUint16(eOff + 8, v, true);
      } else {
        dv.setUint32(eOff + 8, v, true);
      }
      eOff += 12;
    }
    dv.setUint32(eOff, 0, true); // Next IFD = 0

    // ModelPixelScaleTag
    dv.setFloat64(scaleOffset, scaleX, true);
    dv.setFloat64(scaleOffset + 8, scaleY, true);
    dv.setFloat64(scaleOffset + 16, 0, true);

    // ModelTiepointTag (0,0,0 -> mNW.x, mNW.y, 0)
    dv.setFloat64(tieOffset, 0, true);
    dv.setFloat64(tieOffset + 8, 0, true);
    dv.setFloat64(tieOffset + 16, 0, true);
    dv.setFloat64(tieOffset + 24, mNW.x, true);
    dv.setFloat64(tieOffset + 32, mNW.y, true);
    dv.setFloat64(tieOffset + 40, 0, true);

    // GeoKeyDirectoryTag (EPSG:3857)
    const gk = [
      1, 1, 0, 3,
      1024, 0, 1, 1,
      1025, 0, 1, 1,
      3072, 0, 1, 3857
    ];
    for (let i = 0; i < gk.length; i++) dv.setUint16(geokeysOffset + i * 2, gk[i], true);

    // GDAL_NODATA
    const nd = '-9999\0';
    for (let i = 0; i < nd.length; i++) u8[nodataOffset + i] = nd.charCodeAt(i);

    // Float32 pixel data
    let pOff = dataOffset;
    for (let y = 0; y < h; y++) {
      const row = (y + pad) * totalW + pad;
      for (let x = 0; x < w; x++) {
        dv.setFloat32(pOff, elev[row + x], true);
        pOff += 4;
      }
    }

    return new Blob([ab], { type: 'image/tiff' });
  }

  function encodeTerrariumPng(demGrid) {
    const { elev, w, h, pad, totalW } = demGrid;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    const imgData = ctx.createImageData(w, h);
    const out = imgData.data;

    for (let y = 0; y < h; y++) {
      const sRow = (y + pad) * totalW + pad;
      const dRow = y * w;
      for (let x = 0; x < w; x++) {
        const val = elev[sRow + x];
        const di = (dRow + x) * 4;
        if (val <= -9000) {
          out[di] = 0; out[di + 1] = 0; out[di + 2] = 0; out[di + 3] = 0;
          continue;
        }
        const v = clamp(val + 32768.0, 0, 65535.996);
        const q = Math.round(v * 256.0);
        out[di] = (q >> 16) & 255;
        out[di + 1] = (q >> 8) & 255;
        out[di + 2] = q & 255;
        out[di + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return new Promise(res => cv.toBlob(b => res(b), 'image/png'));
  }

  function encodeAsciiGrid(demGrid) {
    const { elev, w, h, pad, totalW, bounds } = demGrid;
    const mNW = latLngToMeters3857(bounds.n, bounds.w);
    const mSE = latLngToMeters3857(bounds.s, bounds.e);
    const cellSize = (mSE.x - mNW.x) / w;

    const lines = [
      `ncols         ${w}`,
      `nrows         ${h}`,
      `xllcorner     ${mNW.x.toFixed(3)}`,
      `yllcorner     ${mSE.y.toFixed(3)}`,
      `cellsize      ${cellSize.toFixed(4)}`,
      `NODATA_value  -9999`
    ];
    for (let y = 0; y < h; y++) {
      const row = (y + pad) * totalW + pad;
      const vals = new Array(w);
      for (let x = 0; x < w; x++) {
        const v = elev[row + x];
        vals[x] = v <= -9000 ? '-9999' : v.toFixed(2);
      }
      lines.push(vals.join(' '));
    }
    return new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  }

  // =========================================================================
  // 5. БЕСШОВНЫЕ ИЗОЛИНИИ (MARCHING SQUARES + CHAIKIN + GeoJSON / GPX / SVG)
  // =========================================================================
  function buildPolylinesFast(segments) {
    if (!segments.length) return [];
    const pKey = p => ((Math.round(p[0] * 16) & 0xFFFFF) * 1048576) + (Math.round(p[1] * 16) & 0xFFFFF);
    const adj = new Map();

    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const k1 = pKey(s.p1);
      const k2 = pKey(s.p2);
      let a1 = adj.get(k1); if (!a1) { a1 = []; adj.set(k1, a1); }
      a1.push({ toKey: k2, pt: s.p2, segIdx: i });
      let a2 = adj.get(k2); if (!a2) { a2 = []; adj.set(k2, a2); }
      a2.push({ toKey: k1, pt: s.p1, segIdx: i });
    }

    const visited = new Uint8Array(segments.length);
    const polylines = [];

    for (let i = 0; i < segments.length; i++) {
      if (visited[i]) continue;
      visited[i] = 1;
      const poly = [segments[i].p1, segments[i].p2];

      let curKey = pKey(poly[poly.length - 1]);
      while (true) {
        const nbs = adj.get(curKey);
        let found = false;
        if (nbs) {
          for (let n = 0; n < nbs.length; n++) {
            if (!visited[nbs[n].segIdx]) {
              visited[nbs[n].segIdx] = 1;
              poly.push(nbs[n].pt);
              curKey = nbs[n].toKey;
              found = true;
              break;
            }
          }
        }
        if (!found) break;
      }

      curKey = pKey(poly[0]);
      while (true) {
        const nbs = adj.get(curKey);
        let found = false;
        if (nbs) {
          for (let n = 0; n < nbs.length; n++) {
            if (!visited[nbs[n].segIdx]) {
              visited[nbs[n].segIdx] = 1;
              poly.unshift(nbs[n].pt);
              curKey = nbs[n].toKey;
              found = true;
              break;
            }
          }
        }
        if (!found) break;
      }

      polylines.push(poly);
    }
    return polylines;
  }

  function chaikinSmooth(points, iterations = 2) {
    if (!points || points.length < 3) return points;
    let cur = points;
    const isClosed = Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]) < 0.75;

    for (let it = 0; it < iterations; it++) {
      const next = [];
      const len = cur.length;
      if (isClosed) {
        for (let i = 0; i < len - 1; i++) {
          const p0 = cur[i], p1 = cur[i + 1];
          next.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
          next.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
        }
        next.push(next[0]);
      } else {
        next.push(cur[0]);
        for (let i = 0; i < len - 1; i++) {
          const p0 = cur[i], p1 = cur[i + 1];
          next.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
          next.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
        }
        next.push(cur[len - 1]);
      }
      cur = next;
    }
    return cur;
  }

  function computeSeamlessContours(demGrid, stepMeters, opts = {}) {
    const { elev, w, h, pad, totalW, totalH, zDem, ds, ox, oy, bounds, minH, maxH } = demGrid;
    const useFormLines = !!opts.formLines;
    const smooth = opts.smooth !== false;
    const isFineContours = stepMeters <= 2;
    const formSlopeMax = opts.formLinesSlopeMax ?? 0.035;

    const maxDim = opts.maxGridDim || 768;
    const cellStep = Math.max(1, Math.ceil(Math.max(w, h) / maxDim));
    const cols = Math.max(2, Math.floor((w - 1) / cellStep));
    const rows = Math.max(2, Math.floor((h - 1) / cellStep));
    const stride = cols + 1;

    // Метрический размер одной ячейки Marching Squares и масштаб в px для фильтра полугоризонталей
    const avgLat = bounds ? (bounds.n + bounds.s) * 0.5 : 55;
    const mppDem = (156543.03392 * Math.cos(avgLat * DEG)) / Math.pow(2, zDem);
    const cellMetersX = ((w - 1) / cols) * ds * mppDem;
    const cellMetersY = ((h - 1) / rows) * ds * mppDem;
    const cellMeters = Math.max(0.5, (cellMetersX + cellMetersY) * 0.5);
    const pxPerCell = opts.outW ? (opts.outW / cols) : 4.0;

    // Для шага <= 2 м используем более широкое сглаживание (~26 м) + отступы PAD
    const fineBoxR = isFineContours
      ? clamp(Math.round(26.0 / Math.max(1.0, cellMeters) / 1.15), 1, 5)
      : 0;
    const PAD = isFineContours ? Math.max(4, fineBoxR * 3) : 2;
    const gridW = cols + 1 + PAD * 2;
    const gridH = rows + 1 + PAD * 2;

    const sampleBilinear = (fx, fy) => {
      const x0 = clamp(Math.floor(fx), 0, totalW - 1);
      const y0 = clamp(Math.floor(fy), 0, totalH - 1);
      const x1 = Math.min(totalW - 1, x0 + 1);
      const y1 = Math.min(totalH - 1, y0 + 1);
      const dx = clamp(fx - x0, 0, 1);
      const dy = clamp(fy - y0, 0, 1);
      const h00 = elev[y0 * totalW + x0];
      if (h00 <= -9000) return -99999;
      const h10 = elev[y0 * totalW + x1];
      const h01 = elev[y1 * totalW + x0];
      const h11 = elev[y1 * totalW + x1];
      const v10 = h10 > -9000 ? h10 : h00;
      const v01 = h01 > -9000 ? h01 : h00;
      const v11 = h11 > -9000 ? h11 : v01;
      return (h00 * (1 - dx) + v10 * dx) * (1 - dy) + (v01 * (1 - dx) + v11 * dx) * dy;
    };

    const rawGrid = new Float32Array(gridW * gridH);
    for (let r = -PAD; r <= rows + PAD; r++) {
      const fgy = clamp(pad + r * ((h - 1) / rows), 0, totalH - 1);
      const dstRow = (r + PAD) * gridW;
      for (let c = -PAD; c <= cols + PAD; c++) {
        const fgx = clamp(pad + c * ((w - 1) / cols), 0, totalW - 1);
        let v;
        if (isFineContours) {
          v = sampleBilinear(fgx, fgy);
        } else {
          const iv = elev[Math.round(fgy) * totalW + Math.round(fgx)];
          v = iv <= -9000 ? -99999 : iv;
        }
        rawGrid[dstRow + (c + PAD)] = v < -1000 ? -99999 : Math.max(0, v);
      }
    }

    const smoothed = new Float32Array(stride * (rows + 1));
    let sMin = Infinity, sMax = -Infinity;

    if (isFineContours) {
      // 3-проходный сепарабельный box-blur для плавных 2-метровых (и 1-метровых) изолиний
      const N = gridW * gridH;
      const valA = new Float32Array(N);
      const wtA = new Float32Array(N);
      const valB = new Float32Array(N);
      const wtB = new Float32Array(N);

      for (let i = 0; i < N; i++) {
        if (rawGrid[i] > -1000) {
          valA[i] = rawGrid[i];
          wtA[i] = 1.0;
        }
      }

      const br = fineBoxR;
      const bw = 2 * br + 1;

      for (let pass = 0; pass < 3; pass++) {
        for (let y = 0; y < gridH; y++) {
          const row = y * gridW;
          let sV = 0, sW = 0;
          for (let k = -br; k <= br; k++) {
            const sx = clamp(k, 0, gridW - 1);
            sV += valA[row + sx];
            sW += wtA[row + sx];
          }
          for (let x = 0; x < gridW; x++) {
            valB[row + x] = sV / bw;
            wtB[row + x] = sW / bw;
            const addX = Math.min(gridW - 1, x + br + 1);
            const subX = Math.max(0, x - br);
            sV += valA[row + addX] - valA[row + subX];
            sW += wtA[row + addX] - wtA[row + subX];
          }
        }
        for (let x = 0; x < gridW; x++) {
          let sV = 0, sW = 0;
          for (let k = -br; k <= br; k++) {
            const idx = clamp(k, 0, gridH - 1) * gridW + x;
            sV += valB[idx];
            sW += wtB[idx];
          }
          for (let y = 0; y < gridH; y++) {
            const outIdx = y * gridW + x;
            valA[outIdx] = sV / bw;
            wtA[outIdx] = sW / bw;
            const addY = Math.min(gridH - 1, y + br + 1);
            const subY = Math.max(0, y - br);
            sV += valB[addY * gridW + x] - valB[subY * gridW + x];
            sW += wtB[addY * gridW + x] - wtB[subY * gridW + x];
          }
        }
      }

      for (let r = 0; r <= rows; r++) {
        const gRow = r + PAD;
        const outRow = r * stride;
        for (let c = 0; c <= cols; c++) {
          const gIdx = gRow * gridW + (c + PAD);
          if (rawGrid[gIdx] < -1000 || wtA[gIdx] <= 0.25) {
            smoothed[outRow + c] = -99999;
            continue;
          }
          const val = valA[gIdx] / wtA[gIdx];
          smoothed[outRow + c] = val;
          if (val < sMin) sMin = val;
          if (val > sMax) sMax = val;
        }
      }
    } else {
      // Стандартный сепарабельный Гаусс [1, 4, 6, 4, 1] с учётом PAD = 2
      const tmp = new Float32Array(stride * gridH);
      for (let r = 0; r < gridH; r++) {
        const rIn = r * gridW;
        const rOut = r * stride;
        for (let c = 0; c <= cols; c++) {
          const cr = c + PAD;
          const cVal = rawGrid[rIn + cr];
          if (cVal < -1000) { tmp[rOut + c] = -99999; continue; }
          let acc = cVal * 6, wAcc = 6;
          if (rawGrid[rIn + cr - 1] > -1000) { acc += rawGrid[rIn + cr - 1] * 4; wAcc += 4; }
          if (rawGrid[rIn + cr + 1] > -1000) { acc += rawGrid[rIn + cr + 1] * 4; wAcc += 4; }
          if (rawGrid[rIn + cr - 2] > -1000) { acc += rawGrid[rIn + cr - 2]; wAcc += 1; }
          if (rawGrid[rIn + cr + 2] > -1000) { acc += rawGrid[rIn + cr + 2]; wAcc += 1; }
          tmp[rOut + c] = acc / wAcc;
        }
      }

      for (let r = 0; r <= rows; r++) {
        const rr = r + PAD;
        const outRow = r * stride;
        for (let c = 0; c <= cols; c++) {
          const cVal = tmp[rr * stride + c];
          if (cVal < -1000) { smoothed[outRow + c] = -99999; continue; }
          let acc = cVal * 6, wAcc = 6;
          if (tmp[(rr - 1) * stride + c] > -1000) { acc += tmp[(rr - 1) * stride + c] * 4; wAcc += 4; }
          if (tmp[(rr + 1) * stride + c] > -1000) { acc += tmp[(rr + 1) * stride + c] * 4; wAcc += 4; }
          if (tmp[(rr - 2) * stride + c] > -1000) { acc += tmp[(rr - 2) * stride + c]; wAcc += 1; }
          if (tmp[(rr + 2) * stride + c] > -1000) { acc += tmp[(rr + 2) * stride + c]; wAcc += 1; }
          const val = acc / wAcc;
          smoothed[outRow + c] = val;
          if (val < sMin) sMin = val;
          if (val > sMax) sMax = val;
        }
      }
    }

    if (sMin === Infinity || sMax <= sMin) return { tracks: [], cols, rows, sMin: minH, sMax: maxH, stepMeters };

    const loopStep = useFormLines ? stepMeters * 0.5 : stepMeters;
    const safeMin = Math.max(1.5, sMin);
    const firstIso = Math.max(loopStep, Math.ceil(safeMin / loopStep) * loopStep);
    if (firstIso > sMax) return { tracks: [], cols, rows, sMin, sMax, stepMeters };

    const kFirst = Math.round(firstIso / loopStep);
    const kLast = Math.floor(sMax / loopStep + 1e-9);
    const numBuckets = kLast - kFirst + 1;
    if (numBuckets <= 0) return { tracks: [], cols, rows, sMin, sMax, stepMeters };

    const buckets = new Array(numBuckets);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tl = smoothed[r * stride + c], tr = smoothed[r * stride + c + 1];
        const bl = smoothed[(r + 1) * stride + c], br = smoothed[(r + 1) * stride + c + 1];
        if (tl < -1000 || tr < -1000 || bl < -1000 || br < -1000) continue;
        const lo = Math.min(tl, tr, bl, br), hi = Math.max(tl, tr, bl, br);
        if (hi <= lo) continue;
        const k0 = Math.max(kFirst, Math.floor(lo / loopStep - 1e-6) + 1);
        const k1 = Math.min(kLast, Math.floor(hi / loopStep + 1e-6));
        for (let k = k0; k <= k1; k++) {
          const bi = k - kFirst;
          if (!buckets[bi]) buckets[bi] = [];
          buckets[bi].push(r * cols + c);
        }
      }
    }

    const tracks = [];
    for (let k = kFirst; k <= kLast; k++) {
      const iso = k * loopStep;
      const cells = buckets[k - kFirst];
      if (!cells || !cells.length) continue;

      const isHalfStep = useFormLines && (Math.abs(iso % stepMeters) > 0.001);
      const isMajor = !isHalfStep && (Math.round(iso / stepMeters) % 5 === 0);
      const segs = [];

      for (let ci = 0; ci < cells.length; ci++) {
        const idx = cells[ci];
        const r = (idx / cols) | 0;
        const c = idx - r * cols;
        const tl = smoothed[r * stride + c], tr = smoothed[r * stride + c + 1];
        const bl = smoothed[(r + 1) * stride + c], br = smoothed[(r + 1) * stride + c + 1];

        const cMin = Math.min(tl, tr, bl, br);
        const cMax = Math.max(tl, tr, bl, br);
        if (cMin <= 0.2 && (cMax - cMin) > 2.0 && iso <= cMin + (cMax - cMin) * 0.7) {
          continue;
        }

        let mask = 0;
        if (tl >= iso) mask |= 8;
        if (tr >= iso) mask |= 4;
        if (br >= iso) mask |= 2;
        if (bl >= iso) mask |= 1;
        if (mask === 0 || mask === 15) continue;

        if (isHalfStep && isFineContours) {
          const dzdx = ((tr + br) - (tl + bl)) * 0.5;
          const dzdy = ((bl + br) - (tl + tr)) * 0.5;
          const cellSlope = Math.hypot(dzdx, dzdy) / cellMeters;
          const halfGapPx = (loopStep * pxPerCell) / Math.max(1e-4, cellSlope * cellMeters);
          if (halfGapPx < 3.0) continue;
        }

        const topX = c + (iso - tl) / (tr - tl || 1e-5);
        const botX = c + (iso - bl) / (br - bl || 1e-5);
        const leftY = r + (iso - tl) / (bl - tl || 1e-5);
        const rightY = r + (iso - tr) / (br - tr || 1e-5);

        switch (mask) {
          case 1: case 14: segs.push({ p1: [c, leftY], p2: [botX, r + 1] }); break;
          case 2: case 13: segs.push({ p1: [botX, r + 1], p2: [c + 1, rightY] }); break;
          case 3: case 12: segs.push({ p1: [c, leftY], p2: [c + 1, rightY] }); break;
          case 4: case 11: segs.push({ p1: [topX, r], p2: [c + 1, rightY] }); break;
          case 5:
            segs.push({ p1: [c, leftY], p2: [topX, r] });
            segs.push({ p1: [botX, r + 1], p2: [c + 1, rightY] });
            break;
          case 6: case 9: segs.push({ p1: [topX, r], p2: [botX, r + 1] }); break;
          case 7: case 8: segs.push({ p1: [c, leftY], p2: [topX, r] }); break;
          case 10:
            segs.push({ p1: [topX, r], p2: [c + 1, rightY] });
            segs.push({ p1: [c, leftY], p2: [botX, r + 1] });
            break;
        }
      }

      if (!segs.length) continue;
      let polys = buildPolylinesFast(segs);

      // Для 2-метровой модели убираем мелкие замкнутые «островки» шума
      if (isFineContours && polys.length) {
        const minLoopCells = isHalfStep ? 4.5 : 2.5;
        polys = polys.filter(p => {
          if (p.length < 2) return false;
          const closed = Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.75;
          if (!closed) return true;
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (let i = 0; i < p.length; i++) {
            if (p[i][0] < x0) x0 = p[i][0];
            if (p[i][0] > x1) x1 = p[i][0];
            if (p[i][1] < y0) y0 = p[i][1];
            if (p[i][1] > y1) y1 = p[i][1];
          }
          if (x0 <= 0.5 || x1 >= cols - 0.5 || y0 <= 0.5 || y1 >= rows - 0.5) return true;
          return ((x1 - x0) + (y1 - y0)) >= minLoopCells;
        });
        if (!polys.length) continue;
      }

      if (smooth) {
        polys = polys.map(p => (p.length >= 3 ? chaikinSmooth(p, 1) : p));
      }

      const geoPolys = polys.map(poly => poly.map(pt => {
        const u = clamp(pt[0] / cols, 0, 1);
        const v = clamp(pt[1] / rows, 0, 1);
        const wx = ox + u * w * ds;
        const wy = oy + v * h * ds;
        const ll = unproject3857Px(wx, wy, zDem);
        return { lng: ll.lng, lat: ll.lat, u, v };
      }));

      tracks.push({ elevation: +iso.toFixed(1), isMajor, isHalfStep, polylines: geoPolys });
    }

    return { tracks, cols, rows, smoothed, sMin, sMax, stepMeters };
  }

  function encodeContoursGeoJson(contourRes) {
    const features = [];
    for (const tr of contourRes.tracks) {
      const typeCode = tr.isHalfStep ? 'form' : (tr.isMajor ? 'major' : 'index');
      const typeLabel = tr.isHalfStep ? 'полугоризонталь' : (tr.isMajor ? 'основная' : 'обычная');
      for (const poly of tr.polylines) {
        if (poly.length < 2) continue;
        features.push({
          type: 'Feature',
          properties: {
            name: `${tr.elevation} м`,
            description: `Высота изолинии: ${tr.elevation} м (${typeLabel})`,
            elevation: tr.elevation,
            isMajor: tr.isMajor,
            type: typeCode
          },
          geometry: {
            type: 'LineString',
            coordinates: poly.map(p => [+p.lng.toFixed(6), +p.lat.toFixed(6), tr.elevation])
          }
        });
      }
    }
    return new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json;charset=utf-8' });
  }

  function encodeContoursKml(contourRes, areaName, demCfg) {
    const strokeHex = (demCfg && demCfg.contourPalette === 'sepia') ? '#78350f' : ((demCfg && demCfg.contourColor) || '#47370a');
    const baseW = (demCfg && demCfg.contourWidth) ? Math.min(4, Math.max(0.6, demCfg.contourWidth)) : 1.5;
    const toKmlColor = (hex, alpha) => {
      const [r, g, b] = hexRgb(hex);
      const a = clamp(Math.round(alpha * 255), 0, 255);
      const h2 = v => v.toString(16).padStart(2, '0');
      return `${h2(a)}${h2(b)}${h2(g)}${h2(r)}`;
    };

    const parts = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<kml xmlns="http://www.opengis.net/kml/2.2">',
      '<Document>',
      `<name>${esc(areaName || 'Изолинии')}</name>`,
      `<Style id="ct_major"><LineStyle><color>${toKmlColor(strokeHex, 1.0)}</color><width>${(baseW * 1.6).toFixed(2)}</width></LineStyle></Style>`,
      `<Style id="ct_index"><LineStyle><color>${toKmlColor(strokeHex, 0.85)}</color><width>${baseW.toFixed(2)}</width></LineStyle></Style>`,
      `<Style id="ct_form"><LineStyle><color>${toKmlColor(strokeHex, 0.55)}</color><width>${(baseW * 0.65).toFixed(2)}</width></LineStyle></Style>`
    ];

    for (const tr of contourRes.tracks) {
      const styleId = tr.isHalfStep ? 'ct_form' : (tr.isMajor ? 'ct_major' : 'ct_index');
      const typeCode = tr.isHalfStep ? 'form' : (tr.isMajor ? 'major' : 'index');
      const typeLabel = tr.isHalfStep ? 'Полугоризонталь' : (tr.isMajor ? 'Основная' : 'Обычная');

      for (const poly of tr.polylines) {
        if (poly.length < 2) continue;
        const coordsStr = poly
          .map(p => `${p.lng.toFixed(6)},${p.lat.toFixed(6)},${tr.elevation}`)
          .join(' ');

        parts.push(
          '<Placemark>',
          `<name>${esc(tr.elevation + ' м')}</name>`,
          `<description>${esc(`Высота изолинии: ${tr.elevation} м\nТип: ${typeLabel}`)}</description>`,
          `<styleUrl>#${styleId}</styleUrl>`,
          `<ExtendedData><Data name="elevation"><value>${tr.elevation}</value></Data><Data name="type"><value>${typeCode}</value></Data></ExtendedData>`,
          `<LineString><tessellate>1</tessellate><coordinates>${coordsStr}</coordinates></LineString>`,
          '</Placemark>'
        );
      }
    }

    parts.push('</Document>', '</kml>');
    return new Blob([parts.join('\n')], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
  }

  function encodeContoursGpx(contourRes, areaName) {
    const parts = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="WM ExportArea" xmlns="http://www.topografix.com/GPX/1/1">',
      `<metadata><name>${esc(areaName || 'Contours')}</name></metadata>`
    ];
    for (const tr of contourRes.tracks) {
      const trType = tr.isHalfStep ? 'form' : (tr.isMajor ? 'major' : 'contour');
      const trName = tr.isHalfStep ? `${tr.elevation} м (½)` : `${tr.elevation} м`;
      for (const poly of tr.polylines) {
        if (poly.length < 2) continue;
        parts.push(`<trk><name>${esc(trName)}</name><type>${trType}</type><trkseg>`);
        for (const p of poly) {
          parts.push(`<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"><ele>${tr.elevation}</ele></trkpt>`);
        }
        parts.push('</trkseg></trk>');
      }
    }
    parts.push('</gpx>');
    return new Blob([parts.join('\n')], { type: 'application/gpx+xml;charset=utf-8' });
  }

  function encodeContoursSvg(contourRes, outW, outH, demCfg) {
    const cfg = demCfg || {};
    const strokeCol = cfg.contourPalette === 'sepia' ? '#78350f' : (cfg.contourColor || '#47370a');
    const baseW = cfg.contourWidth ? Math.min(5, Math.max(0.5, cfg.contourWidth)) : 1.5;
    const baseOp = clamp(cfg.contourOpacity ?? 0.85, 0.05, 1);
    const showLabels = cfg.showLabels !== false;
    const addUnit = !!cfg.contourLabelUnit;
    const fontSize = clamp(Number(cfg.contourLabelSize) || 9.5, 7, 18);

    const pathsMajor = [];
    const pathsMinor = [];
    const pathsForm = [];
    const labels = [];

    for (const tr of contourRes.tracks) {
      for (const poly of tr.polylines) {
        if (poly.length < 2) continue;
        const d = poly.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${(p.u * outW).toFixed(1)},${(p.v * outH).toFixed(1)}`).join(' ');
        if (tr.isHalfStep) pathsForm.push(d);
        else if (tr.isMajor) {
          pathsMajor.push(d);
          if (showLabels && poly.length >= 6) {
            const m = poly[poly.length >> 1];
            labels.push({
              x: (m.u * outW).toFixed(1),
              y: (m.v * outH).toFixed(1),
              txt: `${Math.round(tr.elevation)}${addUnit ? ' м' : ''}`
            });
          }
        } else pathsMinor.push(d);
      }
    }

    const svg = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outW} ${outH}" width="${outW}" height="${outH}">`,
      `<g fill="none" stroke="${esc(strokeCol)}" stroke-linecap="round" stroke-linejoin="round" opacity="${baseOp.toFixed(2)}">`,
      pathsForm.length ? `<path d="${pathsForm.join(' ')}" stroke-width="${(baseW * 0.75).toFixed(2)}" stroke-dasharray="4 4" opacity="0.55"/>` : '',
      pathsMinor.length ? `<path d="${pathsMinor.join(' ')}" stroke-width="${baseW.toFixed(2)}" opacity="0.9"/>` : '',
      pathsMajor.length ? `<path d="${pathsMajor.join(' ')}" stroke-width="${(baseW * 1.6).toFixed(2)}"/>` : '',
      `</g>`,
      labels.length ? `<g font-family="monospace" font-size="${fontSize}" font-weight="bold" fill="${esc(strokeCol)}" text-anchor="middle">${labels.slice(0, 160).map(l => `<text x="${l.x}" y="${l.y}">${esc(l.txt)}</text>`).join('')}</g>` : '',
      `</svg>`
    ].filter(Boolean).join('\n');

    return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  }



  async function collectDemElevStatsForArea(bounds, zLevel, coordsList, signal, onStep) {
    let minH = Infinity;
    let maxH = -Infinity;
    const nwBoundsPx = project3857Px(bounds.n, bounds.w, zLevel);
    const seBoundsPx = project3857Px(bounds.s, bounds.e, zLevel);

    await runPool(coordsList, 4, async c => {
      if (signal && signal.aborted) return;
      try {
        const padImg = await WM.demRelief.loadPaddedDemTile({ z: c.z, x: c.x, y: c.y });
        if (padImg && !padImg._isEmptyFallback) {
          if (padImg._blockMin && padImg._blockMax) {
            const tileLeft = c.rawX * TILE;
            const tileTop = c.y * TILE;
            const vx0 = Math.max(0, nwBoundsPx.x - tileLeft);
            const vx1 = Math.min(TILE - 0.001, seBoundsPx.x - tileLeft);
            const vy0 = Math.max(0, nwBoundsPx.y - tileTop);
            const vy1 = Math.min(TILE - 0.001, seBoundsPx.y - tileTop);
            if (vx1 >= vx0 && vy1 >= vy0) {
              const bx0 = clamp(Math.floor((vx0 / TILE) * 8), 0, 7);
              const bx1 = clamp(Math.floor((vx1 / TILE) * 8), 0, 7);
              const by0 = clamp(Math.floor((vy0 / TILE) * 8), 0, 7);
              const by1 = clamp(Math.floor((vy1 / TILE) * 8), 0, 7);
              for (let by = by0; by <= by1; by++) {
                for (let bx = bx0; bx <= bx1; bx++) {
                  const bi = by * 8 + bx;
                  if (padImg._blockMin[bi] <= padImg._blockMax[bi]) {
                    if (padImg._blockMin[bi] < minH) minH = padImg._blockMin[bi];
                    if (padImg._blockMax[bi] > maxH) maxH = padImg._blockMax[bi];
                  }
                }
              }
            }
          } else if (padImg._minH !== undefined && padImg._maxH !== undefined) {
            if (padImg._minH < minH) minH = padImg._minH;
            if (padImg._maxH > maxH) maxH = padImg._maxH;
          }
        }
      } catch (e) {}
      if (onStep) onStep();
    }, signal);

    if (minH === Infinity) { minH = 0; maxH = 400; }
    return { minH, maxH, span: Math.max(10, maxH - minH) };
  }

  // =========================================================================
  // 7. ХУДОЖЕСТВЕННЫЙ РЕНДЕР: 3D-РЕЛЬЕФ, РЕЗЕРВНЫЙ РЕЛЬЕФ И ИЗОЛИНИИ
  // =========================================================================
  async function renderArtisticHillshadeLayer(outCtx, metrics, demCfg, signal, onStep) {
    if (!WM.demRelief || typeof WM.demRelief.renderHillshadeTileForExport !== 'function') return null;
    const { bounds, targetZ, ox, oy, outW, outH } = metrics;
    const zHill = clamp(targetZ, 5, 17);
    const scale = Math.pow(2, targetZ - zHill);
    const n = 1 << zHill;

    const nw = project3857Px(bounds.n, bounds.w, zHill);
    const se = project3857Px(bounds.s, bounds.e, zHill);
    const minTx = Math.floor(nw.x / TILE);
    const maxTx = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
    const minTy = Math.max(0, Math.floor(nw.y / TILE));
    const maxTy = Math.min(n - 1, Math.floor(Math.max(nw.y, se.y - 0.001) / TILE));

    const coordsList = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        coordsList.push({ z: zHill, x: ((tx % n) + n) % n, y: ty, rawX: tx });
      }
    }
    if (!coordsList.length) return;

    // Проход 1: вычисляем общий диапазон высот по всей области для согласованной палитры
    const globalElevStats = await collectDemElevStatsForArea(bounds, zHill, coordsList, signal, onStep);
    if (signal && signal.aborted) return;

    const avgLat = (bounds.n + bounds.s) * 0.5;
    const avgLng = (bounds.w + bounds.e) * 0.5;
    const lighting = typeof WM.demRelief.getLighting === 'function'
      ? WM.demRelief.getLighting(avgLat, avgLng)
      : { sunVec: [0.5, -0.5, 0.7], lightColor: [1, 0.97, 0.92], shadowColor: [0.28, 0.32, 0.41], skyColor: [0.45, 0.55, 0.7], sunIntensity: 1 };

    const hsCv = document.createElement('canvas');
    hsCv.width = outW;
    hsCv.height = outH;
    const hsCtx = hsCv.getContext('2d');
    for (let i = 0; i < coordsList.length; i++) {
      if (signal && signal.aborted) break;
      const c = coordsList[i];
      try {
        const tileCv = await WM.demRelief.renderHillshadeTileForExport({ z: c.z, x: c.x, y: c.y }, lighting, globalElevStats);
        if (tileCv) {
          hsCtx.drawImage(tileCv, c.rawX * TILE * scale - ox, c.y * TILE * scale - oy, TILE * scale + 0.4, TILE * scale + 0.4);
          tileCv.width = 0; tileCv.height = 0;
        }
      } catch (e) {}
      if (onStep) onStep();
    }
    

    if (!(signal && signal.aborted)) {
      outCtx.save();
      outCtx.globalAlpha = clamp(demCfg.hillshadeOpacity ?? 0.95, 0, 1);
      outCtx.globalCompositeOperation = toCanvasBlend(demCfg.blendMode);
      outCtx.drawImage(hsCv, 0, 0);
      outCtx.restore();
    }
    hsCv.width = 0; hsCv.height = 0;
    return { lighting, elevStats: globalElevStats };
  }

  async function renderLegacyReliefOverlays(outCtx, metrics, signal, onStep) {
    if (typeof WM.getLegacyOverlaysState !== 'function') return;
    const st = WM.getLegacyOverlaysState();
    const layers = [];
    if (st.esriHillshade) layers.push({ tpl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}', maxZ: 16, op: 0.65 });
    if (st.esriShadedRelief) layers.push({ tpl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}', maxZ: 13, op: 0.70 });
    if (st.mffRelief) layers.push({ tpl: 'https://maps-for-free.com/layer/relief/z{z}/row{y}/{z}_{x}-{y}.jpg', maxZ: 11, op: 0.75 });
    if (!layers.length) return;

    const { bounds, targetZ, ox, oy } = metrics;
    for (const l of layers) {
      if (signal && signal.aborted) break;
      const zTile = clamp(targetZ, 0, l.maxZ);
      const scale = Math.pow(2, targetZ - zTile);
      const n = 1 << zTile;
      const nw = project3857Px(bounds.n, bounds.w, zTile);
      const se = project3857Px(bounds.s, bounds.e, zTile);
      const minX = Math.floor(nw.x / TILE), maxX = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
      const minY = Math.max(0, Math.floor(nw.y / TILE)), maxY = Math.min(n - 1, Math.floor(Math.max(nw.y, se.y - 0.001) / TILE));
      const tasks = [];
      for (let ty = minY; ty <= maxY; ty++) {
        for (let tx = minX; tx <= maxX; tx++) tasks.push({ z: zTile, x: ((tx % n) + n) % n, y: ty, rawX: tx });
      }
      outCtx.save();
      outCtx.globalAlpha = l.op;
      outCtx.globalCompositeOperation = 'multiply';
      await runPool(tasks, 4, async c => {
        const url = formatTileTemplate(l.tpl, c);
        const r = await fetchImageCorsCached(url, signal);
        if (r.img) {
          outCtx.drawImage(r.img, c.rawX * TILE * scale - ox, c.y * TILE * scale - oy, TILE * scale + 0.4, TILE * scale + 0.4);
          if (r.img.close) r.img.close();
        }
        if (onStep) onStep();
      }, signal);
      outCtx.restore();
    }
  }

  function resolveContourStepByZoom(z) {
    if (z >= 16) return 5;
    if (z >= 14) return 10;
    if (z >= 12) return 25;
    if (z >= 10) return 50;
    return 100;
  }

  function resolveContourStep(demCfg, z, requestedStep = 'current') {
    if (requestedStep === 'auto') {
      return resolveContourStepByZoom(z);
    }
    if (requestedStep === 'current' || !requestedStep) {
      if (demCfg && demCfg.contourStep !== 'auto' && typeof demCfg.contourStep === 'number' && demCfg.contourStep > 0) {
        if (demCfg.contourStep <= 2 && z < 13) return z < 12 ? 10 : 5;
        return demCfg.contourStep;
      }
      return resolveContourStepByZoom(z);
    }
    const num = Number(requestedStep);
    return num > 0 ? num : resolveContourStepByZoom(z);
  }

  async function renderArtisticContoursLayer(outCtx, metrics, demCfg, signal, onStep, sharedStats) {
    const { bounds, targetZ, outW, outH, ox, oy } = metrics;
    if (targetZ < 10) return;
    if (!WM.demRelief || typeof WM.demRelief.renderContourTileForExport !== 'function') return;

    const zCt = clamp(targetZ, 10, 16);
    const scale = Math.pow(2, targetZ - zCt);
    const n = 1 << zCt;
    const nw = project3857Px(bounds.n, bounds.w, zCt);
    const se = project3857Px(bounds.s, bounds.e, zCt);
    const minTx = Math.floor(nw.x / TILE);
    const maxTx = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
    const minTy = Math.max(0, Math.floor(nw.y / TILE));
    const maxTy = Math.min(n - 1, Math.floor(Math.max(nw.y, se.y - 0.001) / TILE));

    const coordsList = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        coordsList.push({ z: zCt, x: ((tx % n) + n) % n, y: ty, rawX: tx });
      }
    }
    if (!coordsList.length) return;

    // Заранее собираем единый диапазон высот всей области (для утоньшения и нажима руки),
    // чтобы все тайлы получили согласованные горизонтали на стыках.
    let contourElevStats = sharedStats || null;
    if (!contourElevStats) {
      contourElevStats = await collectDemElevStatsForArea(bounds, zCt, coordsList, signal);
      if (signal && signal.aborted) return;
    }

    const ctCv = document.createElement('canvas');
    ctCv.width = outW;
    ctCv.height = outH;
    const ctCtx = ctCv.getContext('2d');

    for (let i = 0; i < coordsList.length; i++) {
      if (signal && signal.aborted) break;
      const c = coordsList[i];
      const centerLL = unproject3857Px((c.rawX + 0.5) * TILE, (c.y + 0.5) * TILE, zCt);
      const tileCv = await WM.demRelief.renderContourTileForExport(
        { z: zCt, x: c.x, y: c.y },
        { lat: centerLL.lat, lng: centerLL.lng },
        contourElevStats
      );
      if (tileCv) {
        ctCtx.drawImage(tileCv, c.rawX * TILE * scale - ox, c.y * TILE * scale - oy, TILE * scale, TILE * scale);
        tileCv.width = 0;
        tileCv.height = 0;
      }
      if (onStep) onStep();
    }

    if (!(signal && signal.aborted)) {
      outCtx.save();
      outCtx.globalAlpha = clamp(demCfg.contourOpacity ?? 0.8, 0, 1);
      outCtx.globalCompositeOperation = toCanvasBlend(demCfg.contourBlendMode);
      outCtx.drawImage(ctCv, 0, 0);
      outCtx.restore();
    }
    ctCv.width = 0;
    ctCv.height = 0;
  }

  async function renderArtisticDecorLayer(outCtx, metrics, demCfg, signal, onStep) {
    if (!WM.terrainDecor || typeof WM.terrainDecor.getConfig !== 'function' || typeof WM.terrainDecor.renderTileForExport !== 'function') return;
    const dCfg = WM.terrainDecor.getConfig();
    if (!dCfg || !dCfg.enabled) return;

    const { bounds, targetZ, ox, oy, outW, outH } = metrics;
    if (targetZ < 11) return;

    const zDec = clamp(targetZ, 11, 16);
    const dScale = Math.pow(2, targetZ - zDec);
    const n = 1 << zDec;
    const PAD = 24;
    const nw = project3857Px(bounds.n, bounds.w, zDec);
    const se = project3857Px(bounds.s, bounds.e, zDec);

    const minTx = Math.floor((nw.x - PAD) / TILE);
    const maxTx = Math.floor((Math.max(nw.x, se.x - 0.001) + PAD) / TILE);
    const minTy = Math.max(0, Math.floor((nw.y - PAD) / TILE));
    const maxTy = Math.min(n - 1, Math.floor((Math.max(nw.y, se.y - 0.001) + PAD) / TILE));

    const tasks = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        tasks.push({ z: zDec, x: ((tx % n) + n) % n, y: ty, rawX: tx });
      }
    }
    if (!tasks.length) return;

    let decorCv = null;
    let dCtx = null;

    await runPool(tasks, 4, async c => {
      if (signal && signal.aborted) return;
      const res = await WM.terrainDecor.renderTileForExport(
        { z: c.z, x: c.x, y: c.y },
        { ignoreHillshadeCheck: true, signal }
      ).catch(() => null);

      if (res && res.canvas) {
        if (!(signal && signal.aborted)) {
          if (!decorCv) {
            decorCv = document.createElement('canvas');
            decorCv.width = outW;
            decorCv.height = outH;
            dCtx = decorCv.getContext('2d');
          }
          const dx = (c.rawX * TILE - res.pad) * dScale - ox;
          const dy = (c.y * TILE - res.pad) * dScale - oy;
          const size = (TILE + res.pad * 2) * dScale;
          dCtx.drawImage(res.canvas, dx, dy, size, size);
        }
        res.canvas.width = 0;
        res.canvas.height = 0;
      }
      if (onStep) onStep(tasks.length);
    }, signal);

    if (decorCv && !(signal && signal.aborted)) {
      outCtx.save();
      outCtx.globalAlpha = clamp(dCfg.opacity ?? 0.6, 0, 1);
      outCtx.globalCompositeOperation = toCanvasBlend(dCfg.blendMode || 'multiply');
      outCtx.drawImage(decorCv, 0, 0);
      outCtx.restore();
    }
    if (decorCv) {
      decorCv.width = 0;
      decorCv.height = 0;
    }
  }




async function renderArtisticCanopyRasters(outCtx, metrics, signal, onStep) {
    if (!WM.canopy || typeof WM.canopy.getSettings !== 'function') return;
    const cs = WM.canopy.getSettings();
    if (!cs.heightEnabled && !cs.maskEnabled) return;

    const { bounds, targetZ, ox, oy, outW, outH } = metrics;
    const zCan = clamp(targetZ, 11, 16);
    const scale = Math.pow(2, targetZ - zCan);
    const n = 1 << zCan;
    const nw = project3857Px(bounds.n, bounds.w, zCan);
    const se = project3857Px(bounds.s, bounds.e, zCan);
    const minX = Math.floor(nw.x / TILE), maxX = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
    const minY = Math.max(0, Math.floor(nw.y / TILE)), maxY = Math.min(n - 1, Math.floor(Math.max(nw.y, se.y - 0.001) / TILE));

    const tasks = [];
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) tasks.push({ z: zCan, x: ((tx % n) + n) % n, y: ty, rawX: tx });
    }

    const layersCount = (cs.heightEnabled ? 1 : 0) + (cs.maskEnabled ? 1 : 0);
    const totalTasks = Math.max(1, tasks.length * layersCount);
    let done = 0;

    const drawRasterType = async (type, opacity) => {
      if (onStep) onStep({ type, done, total: totalTasks });
      const cv = document.createElement('canvas');
      cv.width = outW;
      cv.height = outH;
      const ctx = cv.getContext('2d');
      await runPool(tasks, 4, async c => {
        const urls = [
          `https://forests.sylar1907942.workers.dev/tiles/${type}/${c.z}/${c.x}/${c.y}`,
          `https://functions.yandexcloud.net/d4e8q0lca1vlcb5n35hs?type=${type}&z=${c.z}&x=${c.x}&y=${c.y}`
        ];
        for (const url of urls) {
          const r = await fetchImageCorsCached(url, signal, 6000);
          if (r.img) {
            ctx.drawImage(r.img, c.rawX * TILE * scale - ox, c.y * TILE * scale - oy, TILE * scale + 0.4, TILE * scale + 0.4);
            if (r.img.close) r.img.close();
            break;
          }
        }
        done++;
        if (onStep) onStep({ type, done, total: totalTasks });
      }, signal);
      if (!(signal && signal.aborted)) {
        outCtx.save();
        outCtx.globalAlpha = clamp(opacity, 0, 1);
        outCtx.globalCompositeOperation = toCanvasBlend(cs.blendMode);
        outCtx.drawImage(cv, 0, 0);
        outCtx.restore();
      }
      cv.width = 0;
      cv.height = 0;
    };

    if (cs.heightEnabled) await drawRasterType('height', cs.heightOpacity ?? 0.75);
    if (cs.maskEnabled && !(signal && signal.aborted)) await drawRasterType('mask', cs.maskOpacity ?? 0.85);
  }

  async function renderArtisticCanopyTrees(outCtx, metrics, signal, onStep, lightingOverride, elevStatsOverride) {
    if (!WM.canopy || typeof WM.canopy.getSettings !== 'function') return;
    const cs = WM.canopy.getSettings();
    const { bounds, targetZ, ox, oy, outW, outH } = metrics;
    if (!cs.treesEnabled || targetZ < 11) return;
    if (typeof WM.canopy.renderTreeTileForExport !== 'function') return;

    const lighting = lightingOverride || (WM.demRelief && typeof WM.demRelief.getLighting === 'function'
      ? WM.demRelief.getLighting((bounds.n + bounds.s) * 0.5, (bounds.w + bounds.e) * 0.5)
      : null);

    const zTree = clamp(targetZ, 11, 16);
    const tScale = Math.pow(2, targetZ - zTree);
    const n = 1 << zTree;
    const PAD = 40;

    const nw = project3857Px(bounds.n, bounds.w, zTree);
    const se = project3857Px(bounds.s, bounds.e, zTree);
    const minTx = Math.floor((nw.x - PAD) / TILE);
    const maxTx = Math.floor((Math.max(nw.x, se.x - 0.001) + PAD) / TILE);
    const minTy = Math.max(0, Math.floor((nw.y - PAD) / TILE));
    const maxTy = Math.min(n - 1, Math.floor((Math.max(nw.y, se.y - 0.001) + PAD) / TILE));

    const treeCv = document.createElement('canvas');
    treeCv.width = outW;
    treeCv.height = outH;
    const tCtx = treeCv.getContext('2d');

    const totalTiles = Math.max(1, (maxTx - minTx + 1) * (maxTy - minTy + 1));
    let doneTiles = 0;
    let drawnTiles = 0;
    let lastYieldTs = performance.now();

    const maybeYield = async () => {
      const now = performance.now();
      if (now - lastYieldTs > 18) {
        await new Promise(r => setTimeout(r, 0));
        lastYieldTs = performance.now();
      }
    };

    // Обязательно рисуем рядами сверху вниз (как zIndex = coords.y в CanopyTreesLayer)
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (signal && signal.aborted) break;
        const wrappedX = ((tx % n) + n) % n;
        const tileNum = doneTiles + 1;

        if (onStep) {
          onStep({
            done: doneTiles,
            total: totalTiles,
            tileNum,
            drawnTiles,
            stage: 'подготовка…'
          });
        }
        await maybeYield();
        if (signal && signal.aborted) break;

        const res = await WM.canopy.renderTreeTileForExport(
          { z: zTree, x: wrappedX, y: ty },
          {
            lighting,
            elevStats: elevStatsOverride,
            signal,
            onStage: stage => {
              if (onStep) {
                onStep({
                  done: doneTiles,
                  total: totalTiles,
                  tileNum,
                  drawnTiles,
                  stage
                });
              }
            }
          }
        ).catch(() => null);

        if (res && res.canvas) {
          const dx = (tx * TILE - res.pad) * tScale - ox;
          const dy = (ty * TILE - res.pad) * tScale - oy;
          const dw = (TILE + res.pad * 2) * tScale;
          const dh = (TILE + res.pad * 2) * tScale;
          tCtx.drawImage(res.canvas, dx, dy, dw, dh);
          res.canvas.width = 0;
          res.canvas.height = 0;
          drawnTiles++;
        }
        doneTiles++;
        if (onStep) {
          onStep({
            done: doneTiles,
            total: totalTiles,
            tileNum: doneTiles,
            drawnTiles,
            stage: doneTiles < totalTiles ? 'готово' : 'сборка слоя…'
          });
        }
        await maybeYield();
      }
      if (signal && signal.aborted) break;
    }

    if (!(signal && signal.aborted)) {
      outCtx.save();
      outCtx.globalAlpha = clamp(cs.treeOpacity ?? 0.95, 0, 1);
      outCtx.globalCompositeOperation = toCanvasBlend(cs.treeBlendMode || 'multiply');
      outCtx.drawImage(treeCv, 0, 0);
      outCtx.restore();
    }
    treeCv.width = 0;
    treeCv.height = 0;
  }




  async function renderArtisticVectorOsmLayer(outCtx, metrics, signal, onStep) {
    if (!WM.vectorRoads || typeof WM.vectorRoads.getConfig !== 'function') return null;
    const vrCfg = WM.vectorRoads.getConfig();
    if (!vrCfg || !vrCfg.enabled || metrics.targetZ < 9) return null;

    if (typeof WM.vectorRoads.renderExportCanvases === 'function') {
      const res = await WM.vectorRoads.renderExportCanvases(metrics.bounds, metrics.targetZ, metrics, signal, onStep);
      if (!res || (signal && signal.aborted)) {
        if (res?.geomCanvas) { res.geomCanvas.width = 0; res.geomCanvas.height = 0; }
        if (res?.labelsCanvas) { res.labelsCanvas.width = 0; res.labelsCanvas.height = 0; }
        return null;
      }
      if (res.geomCanvas) {
        outCtx.save();
        outCtx.globalAlpha = clamp(vrCfg.opacity ?? 0.6, 0, 1);
        outCtx.globalCompositeOperation = toCanvasBlend(vrCfg.blendMode || 'overlay');
        outCtx.drawImage(res.geomCanvas, 0, 0);
        outCtx.restore();
        res.geomCanvas.width = 0;
        res.geomCanvas.height = 0;
      }
      return res.labelsCanvas || null;
    }
    return null;
  }

  // =========================================================================
  // 8. ХУДОЖЕСТВЕННЫЙ РЕНДЕР: ЛЕС (CANOPY HEIGHT / MASK / 2D-ДЕРЕВЬЯ)
  // =========================================================================
  function hash2i(a, b, s) {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul((s | 0) + 1, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function hexRgb(hex) {
    let h = String(hex || '#1c1917').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return isNaN(n) ? [28, 25, 23] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  async function fetchCanopyHeightGrid(z, x, y, signal) {
    if (WM.canopy && typeof WM.canopy.ensureTileData === 'function' && typeof WM.canopy.hasTileData === 'function') {
      if (!WM.canopy.hasTileData(z, x, y)) {
        await new Promise(resolve => {
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(); } };
          const tm = setTimeout(finish, 5000);
          if (signal) signal.addEventListener('abort', () => { clearTimeout(tm); finish(); }, { once: true });
          const readyNow = WM.canopy.ensureTileData(z, x, y, () => { clearTimeout(tm); finish(); });
          if (readyNow) { clearTimeout(tm); finish(); }
        });
      }
      if (WM.canopy.hasTileData(z, x, y)) return true;
    }

    const mirrors = [
      `https://forests.sylar1907942.workers.dev/tiles/height/${z}/${x}/${y}`,
      `https://functions.yandexcloud.net/d4e8q0lca1vlcb5n35hs?type=height&z=${z}&x=${x}&y=${y}`
    ];
    for (const url of mirrors) {
      const r = await fetchImageCorsCached(url, signal, 6500);
      if (r.img) {
        if (r.img.close) r.img.close();
        if (WM.canopy && typeof WM.canopy.getHeightAtNorm === 'function') {
          const blob = await readCachedBlobFirst(url);
          if (blob && WM.canopy.loadCanopyArea) return blob;
          return blob || true;
        }
      }
    }
    return false;
  }

  function decodeCanopyHeightFromImage(img) {
    const cv = document.createElement('canvas');
    cv.width = TILE; cv.height = TILE;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, TILE, TILE);
    const d = ctx.getImageData(0, 0, TILE, TILE).data;
    const out = new Float32Array(TILE * TILE);
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3];
      if (a < 35 || (r < 75 && g < 45 && b < 95) || (r < 20 && g < 20 && b < 20)) continue;
      if (g > 80 && (g > r * 1.15 || (r === g && g === b))) out[i] = 14;
      else if (Math.abs(r - g) < 8 && Math.abs(g - b) < 8) out[i] = clamp((r / 255) * 30, 0, 50);
      else out[i] = clamp(((0.299 * r + 0.587 * g + 0.114 * b) / 255) * 32, 0, 45);
    }
    cv.width = 0; cv.height = 0;
    return out;
  }

  
 
  // =========================================================================
  // 10. ОРКЕСТРАТОРЫ ЭКСПОРТА (ПОДЛОЖКА / DEM / ИЗОЛИНИИ / ХУДОЖ. КАРТА)
  // =========================================================================
  // =========================================================================
  // 9. РЕНДЕР СЛОЁВ ПОЛЬЗОВАТЕЛЬСКИХ ПЛАГИНОВ (CanvasGrid + Вектор Leaflet)
  // =========================================================================
  function parseDashArray(dash) {
    if (!dash) return [];
    if (Array.isArray(dash)) return dash.filter(n => isFinite(n) && n >= 0);
    return String(dash).split(/[\s,]+/).map(Number).filter(n => isFinite(n) && n >= 0);
  }

  function applyPathStrokeAndFill(ctx, opt, hasFillDefault) {
    const doFill = opt.fill !== undefined ? !!opt.fill : hasFillDefault;
    const fillColor = opt.fillColor || opt.color || '#3388ff';
    const fillOpacity = clamp(opt.fillOpacity ?? 0.2, 0, 1);
    if (doFill && fillOpacity > 0) {
      ctx.save();
      ctx.globalAlpha *= fillOpacity;
      ctx.fillStyle = fillColor;
      ctx.fill('evenodd');
      ctx.restore();
    }
    const doStroke = opt.stroke !== false;
    const weight = opt.weight ?? 3;
    const strokeOpacity = clamp(opt.opacity ?? 1, 0, 1);
    if (doStroke && weight > 0 && strokeOpacity > 0) {
      ctx.save();
      ctx.globalAlpha *= strokeOpacity;
      ctx.strokeStyle = opt.color || '#3388ff';
      ctx.lineWidth = weight;
      ctx.lineCap = opt.lineCap || 'round';
      ctx.lineJoin = opt.lineJoin || 'round';
      ctx.setLineDash(parseDashArray(opt.dashArray));
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawLeafletLayerToCanvas(ctx, layer, metrics) {
    if (!layer || !window.L) return;
    if (typeof layer.eachLayer === 'function') {
      layer.eachLayer(child => drawLeafletLayerToCanvas(ctx, child, metrics));
      return;
    }

    const { targetZ, ox, oy, outW, outH } = metrics;
    const opt = layer.options || {};

    // 1. L.Circle (метры) — проверяем строго ДО L.CircleMarker
    if (L.Circle && layer instanceof L.Circle && typeof layer.getLatLng === 'function') {
      const ll = layer.getLatLng();
      const pt = project3857Px(ll.lat, ll.lng, targetZ);
      const mpp = (156543.03392 * Math.cos(ll.lat * DEG)) / Math.pow(2, targetZ);
      const rPx = Math.max(1, layer.getRadius() / mpp);
      ctx.beginPath();
      ctx.arc(pt.x - ox, pt.y - oy, rPx, 0, Math.PI * 2);
      applyPathStrokeAndFill(ctx, opt, true);
      return;
    }

    // 2. L.CircleMarker (пиксели)
    if (L.CircleMarker && layer instanceof L.CircleMarker && typeof layer.getLatLng === 'function') {
      const ll = layer.getLatLng();
      const pt = project3857Px(ll.lat, ll.lng, targetZ);
      const rPx = Math.max(1, opt.radius ?? (typeof layer.getRadius === 'function' ? layer.getRadius() : 6));
      ctx.beginPath();
      ctx.arc(pt.x - ox, pt.y - oy, rPx, 0, Math.PI * 2);
      applyPathStrokeAndFill(ctx, opt, true);
      return;
    }

    // 3. L.Polygon / L.Rectangle — проверяем ДО L.Polyline
    if (L.Polygon && layer instanceof L.Polygon && typeof layer.getLatLngs === 'function') {
      const raw = layer.getLatLngs();
      const polys = (Array.isArray(raw[0]) && Array.isArray(raw[0][0])) ? raw : [raw];
      ctx.beginPath();
      polys.forEach(rings => {
        const ringList = Array.isArray(rings[0]) ? rings : [rings];
        ringList.forEach(ring => {
          if (!ring || ring.length < 2) return;
          ring.forEach((ll, idx) => {
            const pt = project3857Px(ll.lat, ll.lng, targetZ);
            if (idx === 0) ctx.moveTo(pt.x - ox, pt.y - oy);
            else ctx.lineTo(pt.x - ox, pt.y - oy);
          });
          ctx.closePath();
        });
      });
      applyPathStrokeAndFill(ctx, opt, true);
      return;
    }

    // 4. L.Polyline
    if (L.Polyline && layer instanceof L.Polyline && typeof layer.getLatLngs === 'function') {
      const raw = layer.getLatLngs();
      const lines = Array.isArray(raw[0]) ? raw : [raw];
      ctx.beginPath();
      lines.forEach(line => {
        if (!line || line.length < 2) return;
        line.forEach((ll, idx) => {
          const pt = project3857Px(ll.lat, ll.lng, targetZ);
          if (idx === 0) ctx.moveTo(pt.x - ox, pt.y - oy);
          else ctx.lineTo(pt.x - ox, pt.y - oy);
        });
      });
      applyPathStrokeAndFill(ctx, opt, false);
      return;
    }

    // 5. L.Marker (эмодзи/текст из divIcon или аккуратная точка)
    if (L.Marker && layer instanceof L.Marker && typeof layer.getLatLng === 'function') {
      const ll = layer.getLatLng();
      const pt = project3857Px(ll.lat, ll.lng, targetZ);
      const x = pt.x - ox, y = pt.y - oy;
      if (x < -48 || x > outW + 48 || y < -48 || y > outH + 48) return;
      const html = opt.icon && opt.icon.options && opt.icon.options.html ? String(opt.icon.options.html) : '';
      const txt = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

      ctx.save();
      ctx.globalAlpha *= clamp(opt.opacity ?? 1, 0, 1);
      if (txt) {
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.strokeText(txt.slice(0, 16), x, y);
        ctx.fillStyle = '#0f172a';
        ctx.fillText(txt.slice(0, 16), x, y);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#0284c7';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  async function renderArtisticPluginLayers(outCtx, metrics, signal, onStep, minZ = -Infinity, maxZ = Infinity) {
    if (!WM.plugins || typeof WM.plugins.getExportableLayers !== 'function') return;
    const list = WM.plugins.getExportableLayers().filter(it => it.zIndex >= minZ && it.zIndex < maxZ);
    if (!list.length) return;

    const { bounds, targetZ, ox, oy, outW, outH } = metrics;

    for (const item of list) {
      if (signal && signal.aborted) break;

      if (item.kind === 'grid' && typeof item.renderFn === 'function') {
        const lOpts = item.options || {};
        const minZoom = lOpts.minZoom ?? 0;
        const maxZoom = lOpts.maxZoom ?? 21;
        if (targetZ < minZoom || targetZ > maxZoom) continue;

        const zGrid = clamp(targetZ, minZoom, lOpts.maxNativeZoom ?? 16);
        const scale = Math.pow(2, targetZ - zGrid);
        const n = 1 << zGrid;
        const nw = project3857Px(bounds.n, bounds.w, zGrid);
        const se = project3857Px(bounds.s, bounds.e, zGrid);
        const minTx = Math.floor(nw.x / TILE);
        const maxTx = Math.floor(Math.max(nw.x, se.x - 0.001) / TILE);
        const minTy = Math.max(0, Math.floor(nw.y / TILE));
        const maxTy = Math.min(n - 1, Math.floor(Math.max(nw.y, se.y - 0.001) / TILE));

        const plgCv = document.createElement('canvas');
        plgCv.width = outW;
        plgCv.height = outH;
        const pCtx = plgCv.getContext('2d');

        let tileIdx = 0;
        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            if (signal && signal.aborted) break;
            const wx = ((tx % n) + n) % n;
            const tileCv = document.createElement('canvas');
            tileCv.width = TILE;
            tileCv.height = TILE;
            const tCtx = tileCv.getContext('2d');

            const nwLL = unproject3857Px(tx * TILE, ty * TILE, zGrid);
            const seLL = unproject3857Px((tx + 1) * TILE, (ty + 1) * TILE, zGrid);
            const centerLL = unproject3857Px((tx + 0.5) * TILE, (ty + 0.5) * TILE, zGrid);
            const tileBounds = window.L ? L.latLngBounds([seLL.lat, nwLL.lng], [nwLL.lat, seLL.lng]) : null;

            try {
              await Promise.resolve(item.renderFn(tCtx, { x: wx, y: ty, z: zGrid }, {
                size: TILE,
                width: TILE,
                height: TILE,
                nw: nwLL,
                se: seLL,
                center: centerLL,
                bounds: tileBounds,
                signal
              }));
              pCtx.drawImage(tileCv, tx * TILE * scale - ox, ty * TILE * scale - oy, TILE * scale + 0.4, TILE * scale + 0.4);
            } catch (e) {}

            tileCv.width = 0;
            tileCv.height = 0;
            if ((++tileIdx & 7) === 0) await new Promise(r => setTimeout(r, 0));
            if (onStep) onStep(item.name);
          }
          if (signal && signal.aborted) break;
        }

        if (!(signal && signal.aborted)) {
          const liveOp = item.layer && item.layer.options && item.layer.options.opacity != null
            ? item.layer.options.opacity
            : (lOpts.opacity ?? 1);
          outCtx.save();
          outCtx.globalAlpha = clamp(liveOp, 0, 1);
          outCtx.drawImage(plgCv, 0, 0);
          outCtx.restore();
        }
        plgCv.width = 0;
        plgCv.height = 0;
      } else {
        drawLeafletLayerToCanvas(outCtx, item.layer, metrics);
        if (onStep) onStep(item.name);
      }
    }
  }

  // =========================================================================
  // 10. ОРКЕСТРАТОРЫ ЭКСПОРТА (ПОДЛОЖКА / DEM / ИЗОЛИНИИ / ХУДОЖ. КАРТА)
  // =========================================================================
  function canvasToBlob(cv, format = 'png', quality = 0.92) {
    const mime = format === 'jpeg' ? 'image/jpeg' : (format === 'webp' ? 'image/webp' : 'image/png');
    return new Promise((res, rej) => {
      cv.toBlob(b => (b ? res(b) : rej(new Error('Не удалось сформировать изображение'))), mime, quality);
    });
  }

  function makeStamp() {
    return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  }

  function createArchiveBuilder(archiveFmt, { tileType, tileExt, minZoom, maxZoom, boundsArr, metadataObj }) {
    const tools = WM.pmtilesTools;
    if (!tools || !tools.PMTilesStreamBuilder || !tools.SqliteTileArchiveBuilder) {
      throw new Error('Модуль сборки архивов (pmtilesConverter.js) не загружен');
    }
    if (archiveFmt === 'pmtiles') {
      return new tools.PMTilesStreamBuilder({
        tileType,
        minZoom,
        maxZoom,
        bounds: boundsArr,
        metadataObj
      });
    }
    return new tools.SqliteTileArchiveBuilder({
      targetFormat: archiveFmt,
      minZoom,
      maxZoom,
      bounds: boundsArr,
      metadataObj,
      formatExt: tileExt
    });
  }

  async function exportBaseMap(bounds, targetZ, opts, signal, onProgress) {
    const fmt = opts.imageFormat || 'png';
    if (isArchiveFormat(fmt)) {
      return exportBaseMapArchive(bounds, targetZ, opts, signal, onProgress);
    }

    const metrics = computeRectMetrics(bounds, targetZ);
    if (metrics.overCanvasLimit || metrics.overTileLimit) {
      throw new Error(`Слишком большой размер: ${metrics.outW}×${metrics.outH} px (${metrics.tileCount} тайлов)`);
    }

    const maps = getAvailableBaseMaps();
    const mapDef = maps.find(m => m.id === opts.mapId) || maps.find(m => m.isActive) || maps[0];
    if (!mapDef) throw new Error('Не выбрана базовая карта');

    const total = mapDef.isImageOverlay ? 1 : Math.max(1, metrics.tileCount * mapDef.sublayers.length);
    let done = 0;
    const step = () => {
      done++;
      onProgress && onProgress(Math.min(95, Math.round((done / total) * 95)), `Загрузка тайлов: ${Math.min(done, total)}/${total}`);
    };

    const cv = document.createElement('canvas');
    cv.width = metrics.outW;
    cv.height = metrics.outH;
    const ctx = cv.getContext('2d');
    if (!mapDef.isOverlay || fmt === 'jpeg') {
      ctx.fillStyle = mapDef.isOverlay ? '#ffffff' : '#f3efe4';
      ctx.fillRect(0, 0, metrics.outW, metrics.outH);
    }

    const r = await renderBaseMapToCanvas(ctx, metrics, mapDef, signal, step);
    if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
    if (r.okCount === 0 && r.corsErrors > 0) {
      cv.width = 0; cv.height = 0;
      throw new Error('Сервер этой карты блокирует CORS-экспорт в картинку. Выберите другую подложку (OSM, Esri, OpenTopoMap, ГГЦ, Яндекс и т.п.).');
    }

    onProgress && onProgress(98, 'Кодирование изображения…');
    const ext = fmt === 'jpeg' ? 'jpg' : fmt;
    const blob = await canvasToBlob(cv, fmt, opts.quality ?? 0.92);
    cv.width = 0; cv.height = 0;

    const filename = `map_${mapDef.id}_z${targetZ}_${makeStamp()}.${ext}`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size, okCount: r.okCount, corsErrors: r.corsErrors };
  }

  async function exportBaseMapArchive(bounds, targetZ, opts, signal, onProgress) {
    const b = normalizeBounds(bounds);
    const archiveFmt = opts.imageFormat || 'pmtiles';
    const tileFmt = opts.archiveTileFormat || 'webp';
    const tileMime = tileFmt === 'png' ? 'image/png' : (tileFmt === 'jpeg' ? 'image/jpeg' : 'image/webp');
    const tileExt = tileFmt === 'jpeg' ? 'jpg' : tileFmt;
    const tileType = tileFmt === 'png' ? 2 : (tileFmt === 'jpeg' ? 3 : 4);

    const screenZ = opts.screenZ != null ? opts.screenZ : targetZ;
    const range = (opts.minZoom != null && opts.maxZoom != null)
      ? { minZoom: clamp(opts.minZoom, 3, targetZ), maxZoom: clamp(opts.maxZoom, 3, 20) }
      : resolveArchiveZoomRange(screenZ, targetZ, opts.archiveMinZoom);
    const minZoom = Math.min(range.minZoom, range.maxZoom);
    const maxZoom = range.maxZoom;

    const totalTiles = countTilesForZoomRange(b, minZoom, maxZoom);
    if (totalTiles > MAX_ARCHIVE_TILES) {
      throw new Error(`Слишком много тайлов для архива: ${totalTiles} (лимит ${MAX_ARCHIVE_TILES})`);
    }

    const maps = getAvailableBaseMaps();
    const mapDef = maps.find(m => m.id === opts.mapId) || maps.find(m => m.isActive) || maps[0];
    if (!mapDef) throw new Error('Не выбрана карта для экспорта');

    const boundsArr = [[b.s, b.w], [b.n, b.e]];
    const metadataObj = {
      name: mapDef.name || mapDef.id,
      format: tileExt,
      minzoom: String(minZoom),
      maxzoom: String(maxZoom),
      bounds: `${b.w.toFixed(6)},${b.s.toFixed(6)},${b.e.toFixed(6)},${b.n.toFixed(6)}`,
      type: mapDef.isOverlay ? 'overlay' : 'baselayer'
    };

    const builder = createArchiveBuilder(archiveFmt, {
      tileType,
      tileExt,
      minZoom,
      maxZoom,
      boundsArr,
      metadataObj
    });

    // LRU кэш декодированных ImageBitmap для апскейла (z > maxNativeZoom) и репроекции Яндекс
    const srcBmpCache = new Map();
    const srcInflight = new Map();
    const MAX_LRU = 48;

    const fetchBitmapLru = async (url) => {
      if (srcBmpCache.has(url)) {
        const val = srcBmpCache.get(url);
        srcBmpCache.delete(url);
        srcBmpCache.set(url, val);
        return val;
      }
      if (srcInflight.has(url)) return srcInflight.get(url);

      const p = (async () => {
        const res = await fetchTileBlobCorsCached(url, signal);
        if (!res.blob) return { bmp: null, corsOrNetErr: res.corsOrNetErr };
        try {
          const bmp = await decodeImageBlob(res.blob);
          srcBmpCache.set(url, { bmp });
          if (srcBmpCache.size > MAX_LRU) {
            const oldK = srcBmpCache.keys().next().value;
            const oldV = srcBmpCache.get(oldK);
            if (oldV && oldV.bmp && oldV.bmp.close) oldV.bmp.close();
            srcBmpCache.delete(oldK);
          }
          return { bmp };
        } catch (e) {
          return { bmp: null };
        }
      })().finally(() => srcInflight.delete(url));

      srcInflight.set(url, p);
      return p;
    };

    let done = 0;
    let okCount = 0;
    let corsErrors = 0;
    const tileCanvases = [];
    const getWorkerCanvas = (idx) => {
      if (!tileCanvases[idx]) {
        const cv = document.createElement('canvas');
        cv.width = TILE;
        cv.height = TILE;
        tileCanvases[idx] = { cv, ctx: cv.getContext('2d', { willReadFrequently: true }) };
      }
      return tileCanvases[idx];
    };

    let imgOvSource = null;
    if (mapDef.isImageOverlay && WM.imageOverlay && typeof WM.imageOverlay.prepareExportSource === 'function') {
      imgOvSource = await WM.imageOverlay.prepareExportSource(mapDef.overlayId);
      if (!imgOvSource) {
        throw new Error('Не удалось загрузить изображение наложенной карты для экспорта');
      }
    }

    try {
      for (let z = minZoom; z <= maxZoom; z++) {
        if (signal && signal.aborted) return { aborted: true };

        const maxC = (1 << z) - 1;
        const nw = project3857Px(b.n, b.w, z);
        const se = project3857Px(b.s, b.e, z);
        const minTx = clamp(Math.floor(nw.x / TILE), 0, maxC);
        const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxC);
        const minTy = clamp(Math.floor(nw.y / TILE), 0, maxC);
        const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxC);

        const activeSublayers = mapDef.sublayers.filter(sl => z >= sl.minShowZ);
        const singleSl = activeSublayers.length === 1 ? activeSublayers[0] : null;
        const canPassthrough = !!(
          singleSl &&
          !singleSl.isYandex &&
          (singleSl.zoomOffset || 0) === 0 &&
          (singleSl.tileSize || 256) === 256 &&
          z >= singleSl.minZ &&
          z <= singleSl.maxZ
        );

        const tasks = [];
        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            tasks.push({ z, tx, ty });
          }
        }

        const BATCH = 12;
        for (let i = 0; i < tasks.length; i += BATCH) {
          if (signal && signal.aborted) return { aborted: true };
          const slice = tasks.slice(i, i + BATCH);
          let workerCursor = 0;

          const batchResults = await Promise.all(slice.map(async (t) => {
            const wIdx = (workerCursor++) % 6;

            if (mapDef.isImageOverlay && imgOvSource) {
              const ovB = mapDef.overlayBounds;
              const tNW = unproject3857Px(t.tx * TILE, t.ty * TILE, t.z);
              const tSE = unproject3857Px((t.tx + 1) * TILE, (t.ty + 1) * TILE, t.z);
              if (ovB && (tSE.lat > ovB[1][0] || tNW.lat < ovB[0][0] || tSE.lng < ovB[0][1] || tNW.lng > ovB[1][1])) {
                return null;
              }
              const { cv, ctx } = getWorkerCanvas(wIdx);
              ctx.clearRect(0, 0, TILE, TILE);
              if (tileMime === 'image/jpeg') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, TILE, TILE);
              }
              const drew = await WM.imageOverlay.renderPreparedToCanvas(ctx, {
                ox: t.tx * TILE,
                oy: t.ty * TILE,
                targetZ: t.z,
                outW: TILE,
                outH: TILE
              }, imgOvSource, { applyOpacity: false, applyBlendMode: false, signal });
              if (!drew) return null;
              if (tileMime !== 'image/jpeg') {
                const pxData = ctx.getImageData(0, 0, TILE, TILE).data;
                let hasAlpha = false;
                for (let pi = 3; pi < pxData.length; pi += 4) {
                  if (pxData[pi] > 0) { hasAlpha = true; break; }
                }
                if (!hasAlpha) return null;
              }
              const outBlob = await canvasToBlob(cv, tileFmt, opts.quality ?? 0.9);
              okCount++;
              return { z: t.z, tx: t.tx, ty: t.ty, blob: outBlob };
            }

            if (canPassthrough) {
              const url = formatTileTemplate(singleSl.tpl, { z: t.z, x: t.tx, y: t.ty }, {
                subdomains: singleSl.subdomains,
                isTms: singleSl.isTms
              });
              const r = await fetchTileBlobCorsCached(url, signal);
              if (r.blob) {
                const actualMime = await sniffBlobMime(r.blob);
                if (actualMime === tileMime) {
                  okCount++;
                  return { z: t.z, tx: t.tx, ty: t.ty, blob: r.blob };
                }
                try {
                  const bmp = await decodeImageBlob(r.blob);
                  const { cv, ctx } = getWorkerCanvas(wIdx);
                  ctx.clearRect(0, 0, TILE, TILE);
                  if (tileMime === 'image/jpeg') {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, TILE, TILE);
                  }
                  ctx.drawImage(bmp, 0, 0, TILE, TILE);
                  if (bmp.close) bmp.close();
                  const outBlob = await canvasToBlob(cv, tileFmt, opts.quality ?? 0.9);
                  okCount++;
                  return { z: t.z, tx: t.tx, ty: t.ty, blob: outBlob };
                } catch (e) {
                  return null;
                }
              } else if (r.corsOrNetErr) {
                corsErrors++;
              }
              return null;
            }

            // Композитинг / масштабирование / Яндекс EPSG:3395 / несколько подслоёв
            const { cv, ctx } = getWorkerCanvas(wIdx);
            ctx.clearRect(0, 0, TILE, TILE);
            if (tileMime === 'image/jpeg') {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, TILE, TILE);
            }

            let drewAny = false;
            for (const sl of activeSublayers) {
              const zTile = clamp(t.z + (sl.zoomOffset || 0), sl.minZ, sl.maxZ);
              const nTile = Math.pow(2, zTile);

              if (sl.isYandex && window.L && L.CRS && L.CRS.EPSG3395) {
                const nwLL = unproject3857Px(t.tx * TILE, t.ty * TILE, t.z);
                const seLL = unproject3857Px((t.tx + 1) * TILE, (t.ty + 1) * TILE, t.z);
                const minYx = clamp(Math.floor(((nwLL.lng + 180) / 360) * nTile), 0, nTile - 1);
                const maxYx = clamp(Math.floor(((Math.max(nwLL.lng, seLL.lng - 1e-9) + 180) / 360) * nTile), 0, nTile - 1);
                const yA = latToYandexTileY(nwLL.lat, zTile);
                const yB = latToYandexTileY(seLL.lat, zTile);
                const minYy = Math.min(yA, yB);
                const maxYy = Math.max(yA, yB);

                for (let yy = minYy; yy <= maxYy; yy++) {
                  for (let yx = minYx; yx <= maxYx; yx++) {
                    const url = formatTileTemplate(sl.tpl, { z: zTile, x: yx, y: yy }, {
                      subdomains: sl.subdomains,
                      isTms: sl.isTms
                    });
                    const res = await fetchBitmapLru(url);
                    if (res.bmp) {
                      const tNW = L.CRS.EPSG3395.pointToLatLng(L.point(yx * TILE, yy * TILE), zTile);
                      const tSE = L.CRS.EPSG3395.pointToLatLng(L.point((yx + 1) * TILE, (yy + 1) * TILE), zTile);
                      const p1 = project3857Px(tNW.lat, tNW.lng, t.z);
                      const p2 = project3857Px(tSE.lat, tSE.lng, t.z);
                      ctx.drawImage(
                        res.bmp,
                        p1.x - t.tx * TILE,
                        p1.y - t.ty * TILE,
                        (p2.x - p1.x) + 0.5,
                        (p2.y - p1.y) + 0.5
                      );
                      drewAny = true;
                    } else if (res.corsOrNetErr) {
                      corsErrors++;
                    }
                  }
                }
              } else if (zTile <= t.z) {
                const factor = Math.pow(2, t.z - zTile);
                const srcTxRaw = Math.floor(t.tx / factor);
                const srcTx = ((srcTxRaw % nTile) + nTile) % nTile;
                const srcTy = clamp(Math.floor(t.ty / factor), 0, nTile - 1);
                const url = formatTileTemplate(sl.tpl, { z: zTile, x: srcTx, y: srcTy }, {
                  subdomains: sl.subdomains,
                  isTms: sl.isTms
                });
                const res = await fetchBitmapLru(url);
                if (res.bmp) {
                  const subX = (t.tx - srcTxRaw * factor) / factor;
                  const subY = (t.ty - srcTy * factor) / factor;
                  const subSize = 1 / factor;
                  const bw = res.bmp.width || TILE;
                  const bh = res.bmp.height || TILE;
                  ctx.drawImage(res.bmp, subX * bw, subY * bh, subSize * bw, subSize * bh, 0, 0, TILE, TILE);
                  drewAny = true;
                } else if (res.corsOrNetErr) {
                  corsErrors++;
                }
              } else {
                const factor = Math.pow(2, zTile - t.z);
                const subPx = TILE / factor;
                for (let dy = 0; dy < factor; dy++) {
                  for (let dx = 0; dx < factor; dx++) {
                    const srcTx = (((t.tx * factor + dx) % nTile) + nTile) % nTile;
                    const srcTy = clamp(t.ty * factor + dy, 0, nTile - 1);
                    const url = formatTileTemplate(sl.tpl, { z: zTile, x: srcTx, y: srcTy }, {
                      subdomains: sl.subdomains,
                      isTms: sl.isTms
                    });
                    const res = await fetchBitmapLru(url);
                    if (res.bmp) {
                      ctx.drawImage(res.bmp, dx * subPx, dy * subPx, subPx + 0.3, subPx + 0.3);
                      drewAny = true;
                    } else if (res.corsOrNetErr) {
                      corsErrors++;
                    }
                  }
                }
              }
            }

            if (!drewAny) return null;
            const outBlob = await canvasToBlob(cv, tileFmt, opts.quality ?? 0.9);
            okCount++;
            return { z: t.z, tx: t.tx, ty: t.ty, blob: outBlob };
          }));

          for (const item of batchResults) {
            if (item && item.blob) {
              await builder.addTile(item.z, item.tx, item.ty, item.blob);
            }
          }

          done += slice.length;
          onProgress && onProgress(
            Math.min(93, Math.round((done / Math.max(1, totalTiles)) * 93)),
            `Сбор тайлов (z${z}): ${Math.min(done, totalTiles)}/${totalTiles}`
          );
        }
      }

      if (signal && signal.aborted) return { aborted: true };
      if (okCount === 0 && corsErrors > 0) {
        throw new Error('Сервер этой карты блокирует CORS-экспорт. Выберите другую карту (OSM, Esri, OpenTopoMap, ГГЦ, Яндекс и т.п.).');
      }
      if (okCount === 0) {
        throw new Error('В выбранной области не удалось загрузить ни одного тайла');
      }

      onProgress && onProgress(95, `Упаковка архива .${archiveFmt}…`);
      const archiveBlob = await builder.finish(p => {
        if (p && onProgress) onProgress(p.pct || 96, p.text || `Запись .${archiveFmt}…`);
      });

      const zSuffix = minZoom === maxZoom ? `z${maxZoom}` : `z${minZoom}-${maxZoom}`;
      const filename = `map_${mapDef.id}_${zSuffix}_${makeStamp()}.${archiveFmt}`;
      downloadBlob(archiveBlob, filename);
      return { filename, size: archiveBlob.size, okCount, corsErrors };
    } finally {
      if (imgOvSource && typeof imgOvSource.free === 'function') imgOvSource.free();
      srcBmpCache.forEach(v => { if (v && v.bmp && v.bmp.close) v.bmp.close(); });
      srcBmpCache.clear();
      tileCanvases.forEach(c => { if (c && c.cv) { c.cv.width = 0; c.cv.height = 0; } });
    }
  }

  async function exportDem(bounds, targetZ, opts, signal, onProgress) {
    const metrics = computeRectMetrics(bounds, targetZ);
    const total = Math.max(1, metrics.tileCount);
    let done = 0;
    const step = () => {
      done++;
      onProgress && onProgress(Math.min(85, Math.round((done / total) * 85)), `Сборка матрицы высот DEM (${Math.min(done, total)}/${total})…`);
    };

    const demGrid = await buildStitchedDemGrid(bounds, targetZ, signal, step, 0);
    if (signal && signal.aborted) return { aborted: true };
    if (demGrid.validCount === 0) {
      throw new Error('В выбранной области нет данных высот DEM');
    }

    onProgress && onProgress(92, 'Упаковка файла высот…');
    const fmt = opts.demFormat || 'geotiff';
    let blob, ext;
    if (fmt === 'terrarium') {
      blob = await encodeTerrariumPng(demGrid);
      ext = 'terrarium.png';
    } else if (fmt === 'ascii') {
      blob = encodeAsciiGrid(demGrid);
      ext = 'asc';
    } else {
      blob = encodeGeoTiffFloat32(demGrid);
      ext = 'tif';
    }

    const filename = `dem_z${demGrid.zDem}_${demGrid.w}x${demGrid.h}_${makeStamp()}.${ext}`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size, minH: demGrid.minH, maxH: demGrid.maxH, w: demGrid.w, h: demGrid.h };
  }

  async function exportContours(bounds, targetZ, opts, signal, onProgress) {
    const metrics = computeRectMetrics(bounds, targetZ);
    const total = Math.max(1, metrics.tileCount);
    let done = 0;
    const step = () => {
      done++;
      onProgress && onProgress(Math.min(70, Math.round((done / total) * 70)), `Загрузка DEM для изолиний (${Math.min(done, total)}/${total})…`);
    };

    const demCfg = (WM.demRelief && WM.demRelief.getConfig) ? WM.demRelief.getConfig() : {};
    const requestedStep = opts.contourStep || 'current';
    const stepM = resolveContourStep(demCfg, targetZ, requestedStep);

    const isCurrentMode = requestedStep === 'current';
    const useFormLines = isCurrentMode
      ? (!!demCfg.formLinesEnabled && (stepM > 2 || targetZ >= 14))
      : (opts.formLines !== undefined ? !!opts.formLines : !!demCfg.formLinesEnabled);
    const useSmooth = isCurrentMode
      ? (demCfg.contourSmoothing !== 'none')
      : (opts.contourSmooth !== undefined ? !!opts.contourSmooth : (demCfg.contourSmoothing !== 'none'));

    // Больший паддинг для качественного сглаживания 2-метровых линий по краям области
    const demGrid = await buildStitchedDemGrid(bounds, targetZ, signal, step, stepM <= 2 ? 12 : 4);
    if (signal && signal.aborted) return { aborted: true };
    if (demGrid.validCount < 8) {
      throw new Error('Недостаточно данных высот для построения изолиний');
    }

    onProgress && onProgress(82, `Построение горизонталей (${stepM} м${useFormLines ? ` + ½ ${stepM * 0.5} м` : ''})…`);

    const contourRes = computeSeamlessContours(demGrid, stepM, {
      formLines: useFormLines,
      formLinesSlopeMax: demCfg.formLinesSlopeMax ?? 0.035,
      smooth: useSmooth,
      maxGridDim: stepM <= 2 ? 896 : 768,
      outW: metrics.outW
    });
    if (!contourRes.tracks.length) {
      throw new Error(`При шаге ${stepM} м в области нет перепадов высот для изолиний`);
    }

    onProgress && onProgress(95, 'Формирование файла…');
    const fmt = opts.contourFormat || 'geojson';
    const title = `Изолинии ${stepM}м${useFormLines ? ` (полушаг ${stepM * 0.5}м)` : ''}`;
    let blob, ext;
    if (fmt === 'kml') {
      blob = encodeContoursKml(contourRes, title, demCfg);
      ext = 'kml';
    } else if (fmt === 'gpx') {
      blob = encodeContoursGpx(contourRes, title);
      ext = 'gpx';
    } else if (fmt === 'svg') {
      blob = encodeContoursSvg(contourRes, metrics.outW, metrics.outH, demCfg);
      ext = 'svg';
    } else {
      blob = encodeContoursGeoJson(contourRes);
      ext = 'geojson';
    }

    const halfTag = useFormLines ? `_h${stepM * 0.5}m` : '';
    const filename = `contours_${stepM}m${halfTag}_z${targetZ}_${makeStamp()}.${ext}`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size, levels: contourRes.tracks.length, stepM };
  }

  async function renderArtisticCompositionCanvas(bounds, targetZ, opts, signal, onProgress, pctScale = 1.0) {
    const metrics = computeRectMetrics(bounds, targetZ);
    if (metrics.overCanvasLimit || metrics.overTileLimit) {
      throw new Error(`Слишком большой холст: ${metrics.outW}×${metrics.outH} px (${metrics.tileCount} тайлов)`);
    }

    const rep = (pct, txt) => {
      if (onProgress) onProgress(Math.round(pct * pctScale), txt);
    };

    const demCfg = (WM.demRelief && WM.demRelief.getConfig) ? WM.demRelief.getConfig() : {};
    const canCfg = (WM.canopy && WM.canopy.getSettings) ? WM.canopy.getSettings() : {};
    const vrCfg = (WM.vectorRoads && WM.vectorRoads.getConfig) ? WM.vectorRoads.getConfig() : {};

    const maps = getAvailableBaseMaps();
    const curBaseName = localStorage.getItem('wm_base_layer') || '';
    const isNoBase = document.body.classList.contains('no-basemap') || curBaseName === 'Без карты-подложки';
    const wantBase = opts.includeBase !== undefined ? !!opts.includeBase : !isNoBase;
    const baseMapDef = wantBase ? (maps.find(m => m.id === opts.baseMapId) || maps.find(m => m.isActive) || maps[0]) : null;
    const wantCustomOverlays = opts.includeCustomOverlays !== undefined ? !!opts.includeCustomOverlays : false;
    const wantImageOverlays = opts.includeImageOverlays !== undefined ? !!opts.includeImageOverlays : false;

    const wantHillshade = opts.includeHillshade !== undefined ? !!opts.includeHillshade : !!demCfg.hillshadeEnabled;
    const wantContours = opts.includeContours !== undefined ? !!opts.includeContours : !!demCfg.contoursEnabled;
    const wantCanopy = opts.includeCanopy !== undefined ? !!opts.includeCanopy : !!(canCfg.treesEnabled || canCfg.heightEnabled || canCfg.maskEnabled);
    const wantOsm = opts.includeOsm !== undefined ? !!opts.includeOsm : !!vrCfg.enabled;
    const wantPlugins = opts.includePlugins !== undefined ? !!opts.includePlugins : true;

    const cv = document.createElement('canvas');
    cv.width = metrics.outW;
    cv.height = metrics.outH;
    const ctx = cv.getContext('2d');

    ctx.fillStyle = '#f3efe4';
    ctx.fillRect(0, 0, metrics.outW, metrics.outH);

    // 1. Базовая подложка (z200)
    if (baseMapDef) {
      rep(10, `Подложка: ${baseMapDef.name}…`);
      await renderBaseMapToCanvas(ctx, metrics, baseMapDef, signal);
      if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
    }

    // 2. WebGL 3D-отмывка рельефа (z260) + резервные растры
    let shared = null;
    if (wantHillshade) {
      let hsDone = 0;
      const hsTotal = Math.max(1, metrics.tileCount * 2);
      rep(22, 'Рендер 3D-рельефа (WebGL)…');
      shared = await renderArtisticHillshadeLayer(ctx, metrics, demCfg, signal, () => {
        hsDone++;
        rep(22 + Math.round((hsDone / hsTotal) * 26), `3D-рельеф: ${Math.min(hsDone, hsTotal)}/${hsTotal}…`);
      });
      if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
    }
    await renderLegacyReliefOverlays(ctx, metrics, signal);
    if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }

    // 3. Растровые слои растительности: высота / маска крон (z320)
    if (wantCanopy) {
      rep(48, 'Растровые слои леса…');
      await renderArtisticCanopyRasters(ctx, metrics, signal, st => {
        if (!st || !onProgress) return;
        const pct = 48 + Math.round((st.done / Math.max(1, st.total)) * 7);
        const typeLabel = st.type === 'height' ? 'высота крон' : 'маска леса';
        rep(pct, `Лес (${typeLabel}): ${Math.min(st.done, st.total)}/${st.total}…`);
      });
      if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
    }

    // 4. Векторная геометрия OSM: дороги, ж/д, парки, вода, болота, здания (z325)
    let labelsCanvas = null;
    if (wantOsm) {
      rep(56, 'Слой OSM (дороги, реки, пики, парки)…');
      labelsCanvas = await renderArtisticVectorOsmLayer(ctx, metrics, signal);
      if (signal && signal.aborted) {
        if (labelsCanvas) { labelsCanvas.width = 0; labelsCanvas.height = 0; }
        cv.width = 0; cv.height = 0;
        return { aborted: true };
      }
    }

    // 5. Декор пустых зон: кустики, камни, кочки (z328)
    if (wantHillshade) {
      let decDone = 0;
      rep(65, 'Декор местности…');
      await renderArtisticDecorLayer(ctx, metrics, demCfg, signal, total => {
        decDone++;
        const t = Math.max(1, total || metrics.tileCount);
        rep(65 + Math.round((decDone / t) * 7), `Декор местности: ${Math.min(decDone, t)}/${t}…`);
      });
      if (signal && signal.aborted) {
        if (labelsCanvas) { labelsCanvas.width = 0; labelsCanvas.height = 0; }
        cv.width = 0; cv.height = 0;
        return { aborted: true };
      }
    }

    // 5.5. Нижние слои плагинов (под горизонталями, деревьями и подписями, z < 333)
    if (wantPlugins) {
      rep(71, 'Слои плагинов (подложка)…');
      await renderArtisticPluginLayers(ctx, metrics, signal, null, -Infinity, 333);
      if (signal && signal.aborted) {
        if (labelsCanvas) { labelsCanvas.width = 0; labelsCanvas.height = 0; }
        cv.width = 0; cv.height = 0;
        return { aborted: true };
      }
    }

    // 6. Изолинии / горизонтали DEM (z333)
    if (wantContours) {
      rep(72, 'Построение горизонталей…');
      await renderArtisticContoursLayer(ctx, metrics, demCfg, signal, undefined, shared && shared.elevStats);
      if (signal && signal.aborted) {
        if (labelsCanvas) { labelsCanvas.width = 0; labelsCanvas.height = 0; }
        cv.width = 0; cv.height = 0;
        return { aborted: true };
      }
    }

    // 7. 2D гравюрные деревья TreeEngine (z334)
    if (wantCanopy) {
      rep(82, 'Отрисовка лесного покрова (TreeEngine)…');
      await renderArtisticCanopyTrees(
        ctx,
        metrics,
        signal,
        st => {
          if (!st || !onProgress) return;
          const pct = 82 + Math.round((st.done / Math.max(1, st.total)) * 12);
          const detail = st.stage ? ` — ${st.stage}` : '';
          rep(pct, `Лесной покров: ${st.tileNum}/${st.total}${detail}`);
        },
        shared && shared.lighting,
        shared && shared.elevStats
      );
      if (signal && signal.aborted) {
        if (labelsCanvas) { labelsCanvas.width = 0; labelsCanvas.height = 0; }
        cv.width = 0; cv.height = 0;
        return { aborted: true };
      }
    }

    // 8. Надписи OSM, свитки городов, пики гор, парки, стрелки рек поверх деревьев (z335)
    if (labelsCanvas) {
      const lCfg = vrCfg.labels || {};
      ctx.save();
      ctx.globalAlpha = clamp(lCfg.opacity ?? 1.0, 0, 1);
      ctx.globalCompositeOperation = toCanvasBlend(lCfg.blendMode || 'normal');
      ctx.drawImage(labelsCanvas, 0, 0);
      ctx.restore();
      labelsCanvas.width = 0;
      labelsCanvas.height = 0;
    }

    // 8.3. Пользовательские URL-наложения (z345)
    if (wantCustomOverlays) {
      const activeUrlOverlays = getActiveCustomUrlOverlays();
      for (const ovDef of activeUrlOverlays) {
        if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
        rep(93, `URL-наложение: ${ovDef.name}…`);
        const ovCv = document.createElement('canvas');
        ovCv.width = metrics.outW;
        ovCv.height = metrics.outH;
        const ovCtx = ovCv.getContext('2d');
        await renderBaseMapToCanvas(ovCtx, metrics, ovDef, signal);
        if (!(signal && signal.aborted)) {
          ctx.save();
          ctx.globalAlpha = clamp(ovDef.opacity ?? 0.85, 0.1, 1);
          ctx.drawImage(ovCv, 0, 0);
          ctx.restore();
        }
        ovCv.width = 0;
        ovCv.height = 0;
      }
    }

    // 8.4. Пользовательские наложенные карты-картинки (z348)
    if (wantImageOverlays && WM.imageOverlay && typeof WM.imageOverlay.getAllOverlays === 'function' && typeof WM.imageOverlay.renderOverlayToCanvas === 'function') {
      const ovList = WM.imageOverlay.getAllOverlays().filter(ov => ov && ov.visible !== false && !ov.isMultiTile);
      for (const ov of ovList) {
        if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
        rep(93, `Наложение: ${ov.name}…`);
        await WM.imageOverlay.renderOverlayToCanvas(ctx, metrics, ov.id, {
          applyOpacity: true,
          applyBlendMode: true,
          signal
        });
      }
    }

    // 8.5. Верхние слои плагинов (тепловые карты/векторы поверх карты, z >= 333)
    if (wantPlugins) {
      rep(94, 'Слои плагинов (оверлей)…');
      await renderArtisticPluginLayers(ctx, metrics, signal, null, 333, Infinity);
      if (signal && signal.aborted) { cv.width = 0; cv.height = 0; return { aborted: true }; }
    }

    return { cv, metrics };
  }

  async function exportArtisticMap(bounds, targetZ, opts, signal, onProgress) {
    const fmt = opts.imageFormat || 'png';
    if (isArchiveFormat(fmt)) {
      return exportArtisticArchive(bounds, targetZ, opts, signal, onProgress);
    }

    const res = await renderArtisticCompositionCanvas(bounds, targetZ, opts, signal, onProgress, 1.0);
    if (!res || res.aborted) return { aborted: true };
    const { cv, metrics } = res;

    onProgress && onProgress(96, 'Сохранение готовой карты…');
    const ext = fmt === 'jpeg' ? 'jpg' : fmt;
    const blob = await canvasToBlob(cv, fmt, opts.quality ?? 0.93);
    cv.width = 0; cv.height = 0;

    const filename = `artistic_map_z${targetZ}_${metrics.outW}x${metrics.outH}_${makeStamp()}.${ext}`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size, w: metrics.outW, h: metrics.outH };
  }

  async function exportArtisticArchive(bounds, targetZ, opts, signal, onProgress) {
    const archiveFmt = opts.imageFormat || 'pmtiles';
    const tileFmt = opts.archiveTileFormat || 'webp';
    const tileMime = tileFmt === 'png' ? 'image/png' : (tileFmt === 'jpeg' ? 'image/jpeg' : 'image/webp');
    const tileExt = tileFmt === 'jpeg' ? 'jpg' : tileFmt;
    const tileType = tileFmt === 'png' ? 2 : (tileFmt === 'jpeg' ? 3 : 4);

    const screenZ = opts.screenZ != null ? opts.screenZ : targetZ;
    const range = (opts.minZoom != null && opts.maxZoom != null)
      ? { minZoom: clamp(opts.minZoom, 3, targetZ), maxZoom: clamp(opts.maxZoom, 3, 20) }
      : resolveArchiveZoomRange(screenZ, targetZ, opts.archiveMinZoom);
    const minZoom = Math.min(range.minZoom, range.maxZoom);
    const maxZoom = range.maxZoom;

    const b = normalizeBounds(bounds);
    const totalTiles = countTilesForZoomRange(b, minZoom, maxZoom);
    if (totalTiles > MAX_ARCHIVE_TILES) {
      throw new Error(`Слишком много тайлов для архива: ${totalTiles} (лимит ${MAX_ARCHIVE_TILES})`);
    }

    const res = await renderArtisticCompositionCanvas(bounds, maxZoom, opts, signal, onProgress, 0.72);
    if (!res || res.aborted) return { aborted: true };
    const { cv, metrics } = res;

    const builder = createArchiveBuilder(archiveFmt, {
      tileType,
      tileExt,
      minZoom,
      maxZoom,
      boundsArr: [[b.s, b.w], [b.n, b.e]],
      metadataObj: {
        name: `Artistic Map z${minZoom}-${maxZoom}`,
        format: tileExt,
        minzoom: String(minZoom),
        maxzoom: String(maxZoom),
        bounds: `${b.w.toFixed(6)},${b.s.toFixed(6)},${b.e.toFixed(6)},${b.n.toFixed(6)}`,
        type: 'baselayer'
      }
    });

    const tileCv = document.createElement('canvas');
    tileCv.width = TILE;
    tileCv.height = TILE;
    const tileCtx = tileCv.getContext('2d');
    let prevZoomBlobs = new Map();
    let done = 0;
    let lastYield = performance.now();

    try {
      // 1. Нарезка верхнего детального уровня z = maxZoom из собранного холста
      const maxC = (1 << maxZoom) - 1;
      const nwMax = project3857Px(b.n, b.w, maxZoom);
      const seMax = project3857Px(b.s, b.e, maxZoom);
      const minTxMax = clamp(Math.floor(nwMax.x / TILE), 0, maxC);
      const maxTxMax = clamp(Math.floor(Math.max(nwMax.x, seMax.x - 0.001) / TILE), 0, maxC);
      const minTyMax = clamp(Math.floor(nwMax.y / TILE), 0, maxC);
      const maxTyMax = clamp(Math.floor(Math.max(nwMax.y, seMax.y - 0.001) / TILE), 0, maxC);

      for (let ty = minTyMax; ty <= maxTyMax; ty++) {
        for (let tx = minTxMax; tx <= maxTxMax; tx++) {
          if (signal && signal.aborted) return { aborted: true };
          const sx0 = tx * TILE - metrics.ox;
          const sy0 = ty * TILE - metrics.oy;
          const ix0 = Math.max(0, sx0);
          const iy0 = Math.max(0, sy0);
          const ix1 = Math.min(metrics.outW, sx0 + TILE);
          const iy1 = Math.min(metrics.outH, sy0 + TILE);

          if (ix1 > ix0 && iy1 > iy0) {
            tileCtx.clearRect(0, 0, TILE, TILE);
            if (tileMime === 'image/jpeg') {
              tileCtx.fillStyle = '#f3efe4';
              tileCtx.fillRect(0, 0, TILE, TILE);
            }
            tileCtx.drawImage(cv, ix0, iy0, ix1 - ix0, iy1 - iy0, ix0 - sx0, iy0 - sy0, ix1 - ix0, iy1 - iy0);
            const blob = await canvasToBlob(tileCv, tileFmt, opts.quality ?? 0.92);
            await builder.addTile(maxZoom, tx, ty, blob);
            if (minZoom < maxZoom) prevZoomBlobs.set(`${tx}_${ty}`, blob);
          }
          done++;
          if (onProgress && ((done & 7) === 0 || done === totalTiles)) {
            onProgress(72 + Math.round((done / Math.max(1, totalTiles)) * 22), `Нарезка тайлов z${maxZoom}: ${done}/${totalTiles}`);
          }
          if (performance.now() - lastYield > 20) {
            await new Promise(r => setTimeout(r, 0));
            lastYield = performance.now();
          }
        }
      }

      // Освобождаем большой холст сразу после нарезки верхнего уровня
      cv.width = 0;
      cv.height = 0;

      // 2. Построение пирамиды вниз для z = maxZoom - 1 .. minZoom
      for (let z = maxZoom - 1; z >= minZoom; z--) {
        if (signal && signal.aborted) return { aborted: true };
        const nextBlobs = new Map();
        const maxCz = (1 << z) - 1;
        const nw = project3857Px(b.n, b.w, z);
        const se = project3857Px(b.s, b.e, z);
        const minTx = clamp(Math.floor(nw.x / TILE), 0, maxCz);
        const maxTx = clamp(Math.floor(Math.max(nw.x, se.x - 0.001) / TILE), 0, maxCz);
        const minTy = clamp(Math.floor(nw.y / TILE), 0, maxCz);
        const maxTy = clamp(Math.floor(Math.max(nw.y, se.y - 0.001) / TILE), 0, maxCz);
        const half = TILE / 2;

        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            if (signal && signal.aborted) return { aborted: true };
            const c00 = prevZoomBlobs.get(`${tx * 2}_${ty * 2}`);
            const c10 = prevZoomBlobs.get(`${tx * 2 + 1}_${ty * 2}`);
            const c01 = prevZoomBlobs.get(`${tx * 2}_${ty * 2 + 1}`);
            const c11 = prevZoomBlobs.get(`${tx * 2 + 1}_${ty * 2 + 1}`);
            if (c00 || c10 || c01 || c11) {
              tileCtx.clearRect(0, 0, TILE, TILE);
              if (tileMime === 'image/jpeg') {
                tileCtx.fillStyle = '#f3efe4';
                tileCtx.fillRect(0, 0, TILE, TILE);
              }
              const drawChild = async (blob, dx, dy) => {
                if (!blob) return;
                const bmp = await decodeImageBlob(blob);
                tileCtx.drawImage(bmp, dx, dy, half, half);
                if (bmp.close) bmp.close();
              };
              await drawChild(c00, 0, 0);
              await drawChild(c10, half, 0);
              await drawChild(c01, 0, half);
              await drawChild(c11, half, half);

              const outBlob = await canvasToBlob(tileCv, tileFmt, opts.quality ?? 0.92);
              await builder.addTile(z, tx, ty, outBlob);
              if (z > minZoom) nextBlobs.set(`${tx}_${ty}`, outBlob);
            }
            done++;
            if (onProgress && ((done & 7) === 0 || done === totalTiles)) {
              onProgress(72 + Math.round((done / Math.max(1, totalTiles)) * 22), `Пирамида z${z}: ${done}/${totalTiles}`);
            }
            if (performance.now() - lastYield > 20) {
              await new Promise(r => setTimeout(r, 0));
              lastYield = performance.now();
            }
          }
        }
        prevZoomBlobs.clear();
        prevZoomBlobs = nextBlobs;
      }

      if (signal && signal.aborted) return { aborted: true };
      onProgress && onProgress(95, `Упаковка архива .${archiveFmt}…`);
      const archiveBlob = await builder.finish(p => {
        if (p && onProgress) onProgress(p.pct || 96, p.text || `Запись .${archiveFmt}…`);
      });

      const zSuffix = minZoom === maxZoom ? `z${maxZoom}` : `z${minZoom}-${maxZoom}`;
      const filename = `artistic_map_${zSuffix}_${makeStamp()}.${archiveFmt}`;
      downloadBlob(archiveBlob, filename);
      return { filename, size: archiveBlob.size, w: metrics.outW, h: metrics.outH };
    } finally {
      cv.width = 0; cv.height = 0;
      tileCv.width = 0; tileCv.height = 0;
      prevZoomBlobs.clear();
    }
  }

  // =========================================================================
  // 11. ИНТЕРАКТИВНОЕ ВЫДЕЛЕНИЕ ПРЯМОУГОЛЬНИКОМ И ИНТЕРФЕЙС МОДУЛЯ
  // =========================================================================
  let modalEl = null;
  let selectedBounds = null;
  let activeTab = 'map'; // 'map' | 'terrain' | 'convert'
  let activeMode = 'basemap'; // 'basemap' | 'artistic' | 'dem' | 'contours'
  let activeZoomDelta = 0;
  let isExporting = false;
  let exportCtl = null;
  const spoilerOpen = {
    archive: true,
    layers: false,
    contours: false
  };

  let selectState = {
    active: false,
    drawing: false,
    startLL: null,
    rectLayer: null,
    handles: [],
    hudEl: null,
    cleanupFns: []
  };

  function ensureStyles() {
    if ($('wm-ea-style')) return;
    const st = document.createElement('style');
    st.id = 'wm-ea-style';
    st.textContent = `
.ea-zone{border:1px solid var(--border);border-radius:10px;padding:9px 11px;background:var(--bg-secondary);margin-bottom:9px;font-size:12px}
.ea-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:7px}
.ea-stat{background:var(--bg-primary);border:1px solid var(--border);border-radius:8px;padding:5px 7px;min-width:0}
.ea-stat small{display:block;font-size:10px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ea-stat b{font-size:12px;color:var(--text-main);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ea-warn{margin-top:7px;padding:6px 9px;border-radius:8px;font-size:11.5px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.45);color:#d97706}
[data-theme="dark"] .ea-warn{color:#fbbf24}
.ea-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:9px}
.ea-seg-5{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;margin-bottom:9px}
@media (max-width:460px){.ea-seg-5{grid-template-columns:repeat(3,minmax(0,1fr))}}
.ea-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@media (max-width:400px){.ea-grid2{grid-template-columns:minmax(0,1fr)}}
.ea-pill-btn{padding:7px 6px;border:1px solid var(--border);border-radius:9px;background:var(--bg-primary);color:var(--text-main);font-size:11.5px;font-weight:600;cursor:pointer;text-align:center;transition:.15s;min-width:0}
.ea-pill-btn small{font-size:10px;opacity:.82;font-weight:500}
.ea-pill-btn.active{background:var(--accent);color:#fff;border-color:var(--accent)}
.ea-pill-btn:disabled{opacity:.45;cursor:not-allowed}
.ea-card{border:1px solid var(--border);border-radius:10px;padding:10px;margin-bottom:8px;background:var(--bg-primary);min-width:0}
.ea-field{display:flex;flex-direction:column;gap:4px;font-size:12px;margin-bottom:8px;min-width:0}
.ea-field:last-child{margin-bottom:0}
.ea-field label{font-weight:600;color:var(--text-muted);font-size:11.5px}
.ea-field select,.ea-field input{width:100%;min-width:0;box-sizing:border-box;background:var(--bg-secondary);color:var(--text-main);border:1px solid var(--border);border-radius:8px;padding:7px 9px;font-size:12.5px;outline:none}
.ea-prog{border:1px solid var(--border);border-radius:10px;padding:10px;margin-top:8px;background:var(--bg-secondary)}
.ea-prog-track{height:9px;border-radius:6px;background:var(--bg-primary);border:1px solid var(--border);overflow:hidden;margin:6px 0}
.ea-prog-fill{height:100%;width:0%;background:var(--accent);transition:width .18s}
.ea-layer-tags{display:flex;flex-wrap:wrap;gap:5px}
.ea-tag{font-size:11px;padding:4px 8px;border-radius:999px;border:1px solid var(--border);background:var(--bg-secondary);color:var(--text-main);display:inline-flex;align-items:center}
.ea-tag.on{border-color:var(--accent);color:var(--accent);font-weight:600}
.ea-sel-hud{position:fixed;top:calc(14px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:10000;background:var(--bg-primary);color:var(--text-main);border:1px solid var(--border);border-radius:12px;padding:8px 12px;box-shadow:0 8px 24px rgba(0,0,0,.28);display:flex;align-items:center;gap:8px;flex-wrap:wrap;max-width:94vw;font-size:12.5px}
.ea-handle{width:20px;height:20px;box-sizing:border-box;border-radius:50%;background:#fff;border:3px solid #2563eb;box-shadow:0 2px 6px rgba(0,0,0,.45);cursor:nwse-resize;touch-action:none}
.ea-selecting,.ea-selecting *{touch-action:none !important;user-select:none;-webkit-user-select:none}
.ea-selecting .ea-sel-hud,.ea-selecting .ea-sel-hud *{touch-action:auto !important}
`;
    document.head.appendChild(st);
  }

  function clearMapSelectionGraphics() {
    const map = WM.map;
    selectState.cleanupFns.forEach(fn => { try { fn(); } catch (e) {} });
    selectState.cleanupFns = [];
    if (selectState.hudEl) {
      try { selectState.hudEl.remove(); } catch (e) {}
      selectState.hudEl = null;
    }
    if (map) {
      if (selectState.rectLayer && map.hasLayer(selectState.rectLayer)) map.removeLayer(selectState.rectLayer);
      selectState.handles.forEach(h => { if (map.hasLayer(h)) map.removeLayer(h); });
      const c = map.getContainer();
      c.style.cursor = '';
      c.style.touchAction = '';
      c.classList.remove('ea-selecting');
    }
    selectState.rectLayer = null;
    selectState.handles = [];
    selectState.active = false;
    selectState.drawing = false;
  }

  function updateRectFromCorners(b) {
    selectedBounds = normalizeBounds(b);
    if (!selectState.rectLayer) return;
    selectState.rectLayer.setBounds([[selectedBounds.s, selectedBounds.w], [selectedBounds.n, selectedBounds.e]]);
    const pts = [
      [selectedBounds.n, selectedBounds.w],
      [selectedBounds.n, selectedBounds.e],
      [selectedBounds.s, selectedBounds.e],
      [selectedBounds.s, selectedBounds.w]
    ];
    selectState.handles.forEach((m, idx) => m.setLatLng(pts[idx]));
    const info = selectState.hudEl?.querySelector('#wm-ea-hud-info');
    if (info && WM.map) {
      const m = computeRectMetrics(selectedBounds, Math.round(WM.map.getZoom()));
      info.textContent = `📐 ${m.widthKm.toFixed(2)}×${m.heightKm.toFixed(2)} км · ${m.outW}×${m.outH} px`;
    }
  }

  function spawnEditableRect(bounds) {
    const map = WM.map;
    if (!map) return;
    selectedBounds = normalizeBounds(bounds);
    if (selectState.rectLayer && map.hasLayer(selectState.rectLayer)) map.removeLayer(selectState.rectLayer);
    selectState.handles.forEach(h => { if (map.hasLayer(h)) map.removeLayer(h); });

    selectState.rectLayer = L.rectangle([[selectedBounds.s, selectedBounds.w], [selectedBounds.n, selectedBounds.e]], {
      color: '#2563eb',
      weight: 2.5,
      dashArray: '6 4',
      fillColor: '#3b82f6',
      fillOpacity: 0.14,
      interactive: false
    }).addTo(map);

    const cornerKeys = [
      ['n', 'w'], ['n', 'e'], ['s', 'e'], ['s', 'w']
    ];
    const icon = L.divIcon({ className: 'ea-handle', iconSize: [20, 20], iconAnchor: [10, 10] });

    selectState.handles = cornerKeys.map(([latKey, lngKey], idx) => {
      const m = L.marker([selectedBounds[latKey], selectedBounds[lngKey]], { icon, draggable: true, zIndexOffset: 2000 }).addTo(map);
      m.on('drag', () => {
        const ll = m.getLatLng();
        const opp = cornerKeys[(idx + 2) % 4];
        const oppLat = selectedBounds[opp[0]];
        const oppLng = selectedBounds[opp[1]];
        updateRectFromCorners({
          s: Math.min(ll.lat, oppLat),
          n: Math.max(ll.lat, oppLat),
          w: Math.min(ll.lng, oppLng),
          e: Math.max(ll.lng, oppLng)
        });
      });
      return m;
    });

    updateRectFromCorners(selectedBounds);
  }

  function startRectSelection() {
    const map = WM.map;
    if (!map) {
      toast('Карта ещё не инициализирована');
      return;
    }
    if (modalEl) modalEl.classList.remove('open');
    clearMapSelectionGraphics();
    ensureStyles();

    selectState.active = true;
    const container = map.getContainer();
    const prevTouchAction = container.style.touchAction;
    const mapHandlers = ['dragging', 'touchZoom', 'doubleClickZoom', 'boxZoom', 'tap'];
    const wasEnabled = {};
    mapHandlers.forEach(k => {
      wasEnabled[k] = !!(map[k] && typeof map[k].enabled === 'function' && map[k].enabled());
    });

    let isDrawingPhase = true;
    let activePointerId = null;
    let startClientX = 0;
    let startClientY = 0;

    const enterDrawingMode = () => {
      isDrawingPhase = true;
      activePointerId = null;
      selectState.drawing = false;
      container.style.cursor = 'crosshair';
      container.style.touchAction = 'none';
      container.classList.add('ea-selecting');
      mapHandlers.forEach(k => {
        if (map[k] && typeof map[k].disable === 'function') map[k].disable();
      });
    };

    const restoreMapHandlers = () => {
      container.style.cursor = '';
      container.style.touchAction = prevTouchAction;
      container.classList.remove('ea-selecting');
      mapHandlers.forEach(k => {
        if (wasEnabled[k] && map[k] && typeof map[k].enable === 'function' && !map[k].enabled()) {
          map[k].enable();
        }
      });
    };

    enterDrawingMode();

    const hud = document.createElement('div');
    hud.className = 'ea-sel-hud';
    hud.innerHTML = `
      <span id="wm-ea-hud-info">📐 Проведите рамку на карте для экспорта</span>
      <button type="button" class="btn btn-primary" id="wm-ea-hud-ok" style="padding:5px 10px;font-size:12px;" hidden>✅ Экспортировать</button>
      <button type="button" class="btn btn-secondary" id="wm-ea-hud-redraw" style="padding:5px 9px;font-size:12px;" hidden>🔄 Перерисовать</button>
      <button type="button" class="btn btn-secondary" id="wm-ea-hud-cancel" style="padding:5px 9px;font-size:12px;">✕ Отмена</button>
    `;
    document.body.appendChild(hud);
    selectState.hudEl = hud;

    const btnOk = hud.querySelector('#wm-ea-hud-ok');
    const btnRedraw = hud.querySelector('#wm-ea-hud-redraw');
    const btnCancel = hud.querySelector('#wm-ea-hud-cancel');

    const finishDrawingMode = () => {
      isDrawingPhase = false;
      restoreMapHandlers();
      btnOk.hidden = false;
      btnRedraw.hidden = false;
    };

    const preventTouchGesture = e => {
      if (!selectState.active || !isDrawingPhase) return;
      if (e.target && e.target.closest && e.target.closest('.ea-sel-hud')) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
    };

    const onDown = e => {
      if (!selectState.active || !isDrawingPhase || selectState.drawing) return;
      if (e.isPrimary === false) return;
      if (e.target && e.target.closest && e.target.closest('.ea-sel-hud')) return;
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      selectState.drawing = true;
      activePointerId = e.pointerId !== undefined ? e.pointerId : null;
      startClientX = e.clientX;
      startClientY = e.clientY;
      if (activePointerId !== null) {
        try { container.setPointerCapture(activePointerId); } catch (err) {}
      }
      const rect = container.getBoundingClientRect();
      selectState.startLL = map.containerPointToLatLng([e.clientX - rect.left, e.clientY - rect.top]);

      if (selectState.rectLayer && map.hasLayer(selectState.rectLayer)) map.removeLayer(selectState.rectLayer);
      selectState.handles.forEach(h => { if (map.hasLayer(h)) map.removeLayer(h); });
      selectState.handles = [];
      selectState.rectLayer = L.rectangle([[selectState.startLL.lat, selectState.startLL.lng], [selectState.startLL.lat, selectState.startLL.lng]], {
        color: '#2563eb',
        weight: 2.5,
        dashArray: '6 4',
        fillColor: '#3b82f6',
        fillOpacity: 0.14,
        interactive: false
      }).addTo(map);
      updateRectFromCorners({ w: selectState.startLL.lng, e: selectState.startLL.lng, s: selectState.startLL.lat, n: selectState.startLL.lat });
    };

    const onMove = e => {
      if (!selectState.drawing || !selectState.startLL) return;
      if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      const curLL = map.containerPointToLatLng([e.clientX - rect.left, e.clientY - rect.top]);
      updateRectFromCorners({
        w: Math.min(selectState.startLL.lng, curLL.lng),
        e: Math.max(selectState.startLL.lng, curLL.lng),
        s: Math.min(selectState.startLL.lat, curLL.lat),
        n: Math.max(selectState.startLL.lat, curLL.lat)
      });
    };

    const onUp = e => {
      if (!selectState.drawing) return;
      if (activePointerId !== null && e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      if (activePointerId !== null) {
        try {
          if (container.hasPointerCapture && container.hasPointerCapture(activePointerId)) {
            container.releasePointerCapture(activePointerId);
          }
        } catch (err) {}
      }
      activePointerId = null;
      selectState.drawing = false;

      const endX = e && e.clientX !== undefined ? e.clientX : startClientX;
      const endY = e && e.clientY !== undefined ? e.clientY : startClientY;
      const movedPx = Math.hypot(endX - startClientX, endY - startClientY);
      if (movedPx < 8 || (selectedBounds && Math.abs(selectedBounds.e - selectedBounds.w) < 1e-6 && Math.abs(selectedBounds.n - selectedBounds.s) < 1e-6)) {
        selectedBounds = normalizeBounds(map.getBounds().pad(-0.18));
      }
      spawnEditableRect(selectedBounds);
      finishDrawingMode();
    };

    container.addEventListener('touchstart', preventTouchGesture, { capture: true, passive: false });
    window.addEventListener('touchmove', preventTouchGesture, { capture: true, passive: false });
    container.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    selectState.cleanupFns.push(() => {
      restoreMapHandlers();
      container.removeEventListener('touchstart', preventTouchGesture, true);
      window.removeEventListener('touchmove', preventTouchGesture, true);
      container.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    });

    btnOk.onclick = () => {
      const b = selectedBounds;
      clearMapSelectionGraphics();
      open({ bounds: b });
    };
    btnRedraw.onclick = () => {
      if (selectState.rectLayer && map.hasLayer(selectState.rectLayer)) map.removeLayer(selectState.rectLayer);
      selectState.handles.forEach(h => { if (map.hasLayer(h)) map.removeLayer(h); });
      selectState.rectLayer = null;
      selectState.handles = [];
      btnOk.hidden = true;
      btnRedraw.hidden = true;
      enterDrawingMode();
      hud.querySelector('#wm-ea-hud-info').textContent = '📐 Проведите новую рамку на карте';
    };
    btnCancel.onclick = () => clearMapSelectionGraphics();
  }


function ensureModal() {
    if (modalEl) return modalEl;
    ensureStyles();
    const div = document.createElement('div');
    div.id = 'wm-ea-modal';
    div.className = 'modal-overlay';
    div.innerHTML = `
      <div class="modal-box ea-box">
        <div class="modal-header">
          <h3 style="margin:0;font-size:16px;">📦 Экспорт и конвертирование</h3>
          <button type="button" class="modal-close-x" id="wm-ea-close-x" title="Закрыть">✕</button>
        </div>
        <div class="ea-tabs" id="wm-ea-tabs" role="tablist">
          <button type="button" class="ea-tab active" data-ea-tab="map" role="tab" aria-selected="true">🗺️ Карты и слои</button>
          <button type="button" class="ea-tab" data-ea-tab="terrain" role="tab" aria-selected="false">⛰️ Рельеф и линии</button>
          <button type="button" class="ea-tab" data-ea-tab="convert" role="tab" aria-selected="false">🔄 Конвертер</button>
        </div>
        <div class="ea-body" id="wm-ea-body">
          <div id="wm-ea-export-pane"></div>
          <div id="wm-ea-convert-pane" hidden></div>
        </div>
        <div class="ea-footer" id="wm-ea-footer"></div>
      </div>
    `;
    document.body.appendChild(div);
    modalEl = div;
    div.addEventListener('click', e => {
      const convBusy = !!(WM.pmtilesTools && WM.pmtilesTools.isBusy && WM.pmtilesTools.isBusy());
      if (e.target === div && !isExporting && !convBusy) close();
    });
    div.querySelector('#wm-ea-close-x').onclick = () => close();
    div.querySelector('#wm-ea-tabs').addEventListener('click', e => {
      const btn = e.target.closest('.ea-tab');
      if (!btn || btn.disabled) return;
      const convBusy = !!(WM.pmtilesTools && WM.pmtilesTools.isBusy && WM.pmtilesTools.isBusy());
      if (isExporting || convBusy) return;
      const nextTab = btn.dataset.eaTab;
      if (!nextTab || nextTab === activeTab) return;
      activeTab = nextTab;
      if (activeTab === 'map' && activeMode !== 'artistic' && activeMode !== 'basemap') {
        activeMode = 'basemap';
      } else if (activeTab === 'terrain' && activeMode !== 'dem' && activeMode !== 'contours') {
        activeMode = 'dem';
      }
      renderModal();
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    });
    return div;
  }

  let uiOpts = {
    mapId: '',
    imageFormat: 'png',
    archiveTileFormat: 'webp',
    archiveMinZoom: 'screen',
    demFormat: 'geotiff',
    contourFormat: 'geojson',
    contourStep: 'current', // 'current' | 'auto' | '2' | '5' | '10' | '25' | '50' | '100'
    formLines: true,
    contourSmooth: true,
    includeBase: true,
    includeCustomOverlays: false,
    includeImageOverlays: false,
    includeHillshade: true,
    includeContours: true,
    includeCanopy: true,
    includeOsm: true,
    includePlugins: true
  };

  function syncArtisticDefaultsFromMap() {
    const demCfg = (WM.demRelief && WM.demRelief.getConfig) ? WM.demRelief.getConfig() : {};
    const canCfg = (WM.canopy && WM.canopy.getSettings) ? WM.canopy.getSettings() : {};
    const vrCfg = (WM.vectorRoads && WM.vectorRoads.getConfig) ? WM.vectorRoads.getConfig() : {};
    const curBaseName = localStorage.getItem('wm_base_layer') || '';
    const maps = getAvailableBaseMaps();
    const activeMap = maps.find(m => !m.isOverlay && m.isActive) || maps[0];
    const hasPlugins = !!(WM.plugins && WM.plugins.getExportableLayers && WM.plugins.getExportableLayers().length > 0);
    const hasActiveUrlOv = getActiveCustomUrlOverlays().length > 0;
    const hasVisibleImgOv = !!(WM.imageOverlay && WM.imageOverlay.getAllOverlays &&
      WM.imageOverlay.getAllOverlays().some(ov => ov && ov.visible !== false && !ov.isMultiTile));

    uiOpts.mapId = activeMap ? activeMap.id : '';
    uiOpts.includeBase = curBaseName !== 'Без карты-подложки';
    uiOpts.includeCustomOverlays = hasActiveUrlOv;
    uiOpts.includeImageOverlays = hasVisibleImgOv;
    uiOpts.includeHillshade = !!demCfg.hillshadeEnabled;
    uiOpts.includeContours = !!demCfg.contoursEnabled;
    uiOpts.includeCanopy = !!(canCfg.treesEnabled || canCfg.heightEnabled || canCfg.maskEnabled);
    uiOpts.includeOsm = !!vrCfg.enabled;
    uiOpts.includePlugins = hasPlugins;

    uiOpts.contourStep = 'current';
    uiOpts.formLines = demCfg.formLinesEnabled !== false;
    uiOpts.contourSmooth = demCfg.contourSmoothing !== 'none';
  }

  function buildMapSelectOptionsHtml(maps, selectedId) {
    const imgOvs = maps.filter(m => m.isImageOverlay);
    const baseStd = maps.filter(m => !m.isCustomTileMap && !m.isImageOverlay);
    const urlBase = maps.filter(m => m.isCustomTileMap && !m.isOverlay);
    const urlOv = maps.filter(m => m.isCustomTileMap && m.isOverlay);

    const optHtml = m => `<option value="${esc(m.id)}" ${m.id === selectedId ? 'selected' : ''}>${m.isActive ? '⭐ ' : ''}${esc(m.name)}${m.isOverlay ? ' (наложение)' : ''}</option>`;
    const parts = [];
    if (imgOvs.length) parts.push(`<optgroup label="🖼️ Наложенные карты (сканы)">${imgOvs.map(optHtml).join('')}</optgroup>`);
    if (baseStd.length) parts.push(`<optgroup label="🗺️ Карты-подложки">${baseStd.map(optHtml).join('')}</optgroup>`);
    if (urlBase.length) parts.push(`<optgroup label="🌐 Свои карты по URL">${urlBase.map(optHtml).join('')}</optgroup>`);
    if (urlOv.length) parts.push(`<optgroup label="🧩 Свои наложения по URL">${urlOv.map(optHtml).join('')}</optgroup>`);
    return parts.join('');
  }

  function buildRasterFormatSelectHtml(selectedFmt, isDisabled) {
    return `
      <div class="ea-field">
        <label>Формат экспорта</label>
        <select id="ea-img-fmt" ${isDisabled ? 'disabled' : ''}>
          <optgroup label="🖼️ Изображение">
            <option value="png" ${selectedFmt === 'png' ? 'selected' : ''}>PNG (без потерь)</option>
            <option value="jpeg" ${selectedFmt === 'jpeg' ? 'selected' : ''}>JPEG (меньший вес)</option>
            <option value="webp" ${selectedFmt === 'webp' ? 'selected' : ''}>WebP (оптимально)</option>
          </optgroup>
          <optgroup label="📦 Офлайн-архив тайлов">
            <option value="pmtiles" ${selectedFmt === 'pmtiles' ? 'selected' : ''}>PMTiles (.pmtiles) — архив v3</option>
            <option value="mbtiles" ${selectedFmt === 'mbtiles' ? 'selected' : ''}>MBTiles (.mbtiles) — SQLite 1.3</option>
            <option value="sqlitedb" ${selectedFmt === 'sqlitedb' ? 'selected' : ''}>SQLiteDB (.sqlitedb) — RMaps / OsmAnd / Locus</option>
          </optgroup>
        </select>
      </div>`;
  }

  function buildArchiveExtraFieldsHtml(screenZ, targetZ, isDisabled) {
    if (!isArchiveFormat(uiOpts.imageFormat)) return '';
    const minFromScreen = Math.min(screenZ, targetZ);
    const minPresets = [];
    const lowZ = Math.max(3, targetZ - 6);
    for (let z = lowZ; z < targetZ; z++) {
      if (z === minFromScreen) continue;
      minPresets.push(`<option value="${z}" ${String(uiOpts.archiveMinZoom) === String(z) ? 'selected' : ''}>Пирамида: z${z}–z${targetZ}</option>`);
    }
    return `
      <div class="ea-grid2">
        <div class="ea-field" style="margin:0;">
          <label>Зумы в архиве</label>
          <select id="ea-arch-minz" ${isDisabled ? 'disabled' : ''}>
            <option value="screen" ${uiOpts.archiveMinZoom === 'screen' ? 'selected' : ''}>${minFromScreen < targetZ ? `От экрана (z${minFromScreen}–z${targetZ})` : `Текущий (z${targetZ})`}</option>
            <option value="single" ${uiOpts.archiveMinZoom === 'single' ? 'selected' : ''}>Только целевой (z${targetZ})</option>
            ${minPresets.join('')}
          </select>
        </div>
        <div class="ea-field" style="margin:0;">
          <label>Сжатие тайлов</label>
          <select id="ea-arch-tile-fmt" ${isDisabled ? 'disabled' : ''}>
            <option value="webp" ${uiOpts.archiveTileFormat === 'webp' ? 'selected' : ''}>WebP (оптимально)</option>
            <option value="png" ${uiOpts.archiveTileFormat === 'png' ? 'selected' : ''}>PNG (без потерь)</option>
            <option value="jpeg" ${uiOpts.archiveTileFormat === 'jpeg' ? 'selected' : ''}>JPEG (без прозр.)</option>
          </select>
        </div>
      </div>`;
  }

  function renderModal() {
    if (!modalEl) return;
    const exportPane = $('wm-ea-export-pane');
    const convPane = $('wm-ea-convert-pane');
    const foot = $('wm-ea-footer');
    if (!exportPane || !convPane || !foot) return;

    const convBusy = !!(WM.pmtilesTools && WM.pmtilesTools.isBusy && WM.pmtilesTools.isBusy());
    const anyBusy = isExporting || convBusy;

    modalEl.querySelectorAll('#wm-ea-tabs .ea-tab').forEach(btn => {
      const isAct = btn.dataset.eaTab === activeTab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      btn.disabled = anyBusy && !isAct;
    });

    if (activeTab === 'convert') {
      exportPane.hidden = true;
      convPane.hidden = false;

      if (WM.pmtilesTools && WM.pmtilesTools.onConverterActivated) {
        WM.pmtilesTools.onConverterActivated(convPane, () => renderModal());
      } else {
        convPane.innerHTML = '<div class="ea-warn">⚠️ Модуль конвертера (pmtilesConverter.js) не загружен.</div>';
      }

      foot.innerHTML = convBusy
        ? `<button type="button" class="btn btn-danger-outline" id="ea-btn-conv-abort" style="flex:1;">⏹ Прервать конвертацию</button>`
        : `<button type="button" class="btn btn-secondary" id="ea-btn-close">Закрыть</button>
           <button type="button" class="btn btn-primary" id="ea-btn-conv-run" ${!WM.pmtilesTools ? 'disabled' : ''}>🔄 Конвертировать</button>`;

      foot.querySelector('#ea-btn-close')?.addEventListener('click', () => close());
      foot.querySelector('#ea-btn-conv-abort')?.addEventListener('click', () => {
        if (WM.pmtilesTools && WM.pmtilesTools.abortConverter) WM.pmtilesTools.abortConverter();
      });
      foot.querySelector('#ea-btn-conv-run')?.addEventListener('click', () => {
        if (WM.pmtilesTools && WM.pmtilesTools.runConverter) {
          WM.pmtilesTools.runConverter({
            onBusyChange: () => renderModal(),
            onDone: () => {
              if (WM.pmtilesTools.resetConverter) WM.pmtilesTools.resetConverter();
              close();
            }
          });
        }
      });
      return;
    }

    exportPane.hidden = false;
    convPane.hidden = true;

    const screenZ = WM.map ? clamp(Math.round(WM.map.getZoom()), 3, 20) : 14;
    const isBasemapMode = activeMode === 'basemap';
    const maxDeltaAllowed = isBasemapMode ? 4 : 2;
    if (activeZoomDelta > maxDeltaAllowed) activeZoomDelta = maxDeltaAllowed;
    if (screenZ + activeZoomDelta > 20) activeZoomDelta = Math.max(0, 20 - screenZ);

    const targetZ = clamp(screenZ + activeZoomDelta, 3, 20);
    const bounds = selectedBounds || (WM.map ? normalizeBounds(WM.map.getBounds()) : { w: 37.55, s: 55.7, e: 37.65, n: 55.78 });
    const metrics = computeRectMetrics(bounds, targetZ);
    const m0 = computeRectMetrics(bounds, screenZ);
    const m1 = computeRectMetrics(bounds, Math.min(20, screenZ + 1));
    const m2 = computeRectMetrics(bounds, Math.min(20, screenZ + 2));
    const m3 = computeRectMetrics(bounds, Math.min(20, screenZ + 3));
    const m4 = computeRectMetrics(bounds, Math.min(20, screenZ + 4));

    const maps = getAvailableBaseMaps();
    if (!maps.some(m => m.id === uiOpts.mapId)) {
      const defMap = maps.find(m => !m.isOverlay && m.isActive) || maps[0];
      uiOpts.mapId = defMap ? defMap.id : '';
    }
    const mapOptions = buildMapSelectOptionsHtml(maps, uiOpts.mapId);

    const isRasterArchive = (activeMode === 'basemap' || activeMode === 'artistic') && isArchiveFormat(uiOpts.imageFormat);
    const archRange = isRasterArchive ? resolveArchiveZoomRange(screenZ, targetZ, uiOpts.archiveMinZoom) : null;
    const archTileCount = isRasterArchive ? countTilesForZoomRange(bounds, archRange.minZoom, archRange.maxZoom) : metrics.tileCount;

    let overLimits = false;
    let limitWarnHtml = '';
    if (activeMode === 'basemap' && isRasterArchive) {
      overLimits = archTileCount > MAX_ARCHIVE_TILES;
      if (overLimits) {
        limitWarnHtml = `<div class="ea-warn">⚠️ Превышен лимит архива (${archTileCount.toLocaleString('ru-RU')} &gt; ${MAX_ARCHIVE_TILES} тайлов). Уменьшите область, зум или диапазон зумов.</div>`;
      } else if (archTileCount > 2500) {
        limitWarnHtml = `<div class="ea-warn">ℹ️ Будет упаковано ${archTileCount.toLocaleString('ru-RU')} тайлов — сборка может занять больше времени.</div>`;
      }
    } else if (activeMode === 'artistic' && isRasterArchive) {
      overLimits = metrics.overCanvasLimit || metrics.overTileLimit || archTileCount > MAX_ARCHIVE_TILES;
      if (overLimits) {
        limitWarnHtml = `<div class="ea-warn">⚠️ Превышен лимит холста (${MAX_CANVAS_DIM}px / ${MAX_TILES_HARD} тайлов) или архива. Выберите меньшую область или масштаб ниже.</div>`;
      }
    } else if (activeMode === 'basemap' || activeMode === 'artistic') {
      overLimits = metrics.overCanvasLimit || metrics.overTileLimit;
      if (overLimits) {
        limitWarnHtml = `<div class="ea-warn">⚠️ Превышен лимит холста (${MAX_CANVAS_DIM}px / ${MAX_TILES_HARD} тайлов). Выберите меньшую область, масштаб ниже или формат .pmtiles/.mbtiles/.sqlitedb.</div>`;
      }
    }

    const archiveSpoilerHtml = isRasterArchive ? `
      <details class="ea-spoiler" data-spoiler="archive" ${spoilerOpen.archive ? 'open' : ''}>
        <summary class="ea-spoiler-summary">
          <span class="ea-spoiler-title">📦 Параметры тайлового архива</span>
          <span class="ea-spoiler-meta">z${archRange.minZoom}–z${archRange.maxZoom} · ${uiOpts.archiveTileFormat.toUpperCase()}</span>
          <span class="chevron">▼</span>
        </summary>
        <div class="ea-spoiler-body">
          ${buildArchiveExtraFieldsHtml(screenZ, targetZ, isExporting)}
        </div>
      </details>` : '';

    let modeBody = '';
    if (activeTab === 'map') {
      const subSegHtml = `
        <div class="ea-sub-seg">
          <button type="button" class="ea-pill-btn ${activeMode === 'basemap' ? 'active' : ''}" data-mode="basemap" ${isExporting ? 'disabled' : ''}>🗺️ Подложка / Слой</button>
          <button type="button" class="ea-pill-btn ${activeMode === 'artistic' ? 'active' : ''}" data-mode="artistic" ${isExporting ? 'disabled' : ''}>🎨 Художественная карта</button>
        </div>`;

      if (activeMode === 'basemap') {
        modeBody = `
          ${subSegHtml}
          <div class="ea-card">
            <div class="ea-field">
              <label>Карта или наложение (URL)</label>
              <select id="ea-map-select" ${isExporting ? 'disabled' : ''}>${mapOptions}</select>
            </div>
            ${buildRasterFormatSelectHtml(uiOpts.imageFormat, isExporting)}
            ${archiveSpoilerHtml}
          </div>`;
      } else {
        const plgCount = (WM.plugins && WM.plugins.getExportableLayers) ? WM.plugins.getExportableLayers().length : 0;
        const urlOvCount = getCustomTileOverlaysAll().length;
        const activeUrlOvCount = getActiveCustomUrlOverlays().length;
        const imgOvList = (WM.imageOverlay && WM.imageOverlay.getAllOverlays)
          ? WM.imageOverlay.getAllOverlays().filter(ov => ov && !ov.isMultiTile)
          : [];
        const imgOvCount = imgOvList.length;
        const activeImgOvCount = imgOvList.filter(ov => ov.visible !== false).length;
        const activeLayerCount =
          (uiOpts.includeBase ? 1 : 0) +
          (urlOvCount && uiOpts.includeCustomOverlays ? 1 : 0) +
          (imgOvCount && uiOpts.includeImageOverlays ? 1 : 0) +
          (uiOpts.includeHillshade ? 1 : 0) +
          (uiOpts.includeContours ? 1 : 0) +
          (uiOpts.includeCanopy ? 1 : 0) +
          (uiOpts.includeOsm ? 1 : 0) +
          (plgCount && uiOpts.includePlugins ? 1 : 0);
        const totalLayerCount = 5 + (urlOvCount ? 1 : 0) + (imgOvCount ? 1 : 0) + (plgCount ? 1 : 0);

        modeBody = `
          ${subSegHtml}
          <div class="ea-card">
            <details class="ea-spoiler" style="margin-top:0;margin-bottom:8px;" data-spoiler="layers" ${spoilerOpen.layers ? 'open' : ''}>
              <summary class="ea-spoiler-summary">
                <span class="ea-spoiler-title">🎨 Слои композиции</span>
                <span class="ea-spoiler-meta">${activeLayerCount}/${totalLayerCount} вкл.</span>
                <span class="chevron">▼</span>
              </summary>
              <div class="ea-spoiler-body">
                <div class="ea-layer-tags">
                  <label class="ea-tag ${uiOpts.includeBase ? 'on' : ''}" style="cursor:pointer;"><input type="checkbox" id="ea-art-base" ${uiOpts.includeBase ? 'checked' : ''} ${isExporting ? 'disabled' : ''} style="margin-right:4px;">Подложка</label>
                  ${urlOvCount ? `<label class="ea-tag ${uiOpts.includeCustomOverlays ? 'on' : ''}" style="cursor:pointer;" title="Активные наложения по URL (${activeUrlOvCount})"><input type="checkbox" id="ea-art-urlov" ${uiOpts.includeCustomOverlays ? 'checked' : ''} ${isExporting || !activeUrlOvCount ? 'disabled' : ''} style="margin-right:4px;">URL-наложения (${activeUrlOvCount})</label>` : ''}
                  ${imgOvCount ? `<label class="ea-tag ${uiOpts.includeImageOverlays ? 'on' : ''}" style="cursor:pointer;" title="Видимые наложенные карты (${activeImgOvCount})"><input type="checkbox" id="ea-art-imgov" ${uiOpts.includeImageOverlays ? 'checked' : ''} ${isExporting || !activeImgOvCount ? 'disabled' : ''} style="margin-right:4px;">Сканы (${activeImgOvCount})</label>` : ''}
                  <label class="ea-tag ${uiOpts.includeHillshade ? 'on' : ''}" style="cursor:pointer;"><input type="checkbox" id="ea-art-hs" ${uiOpts.includeHillshade ? 'checked' : ''} ${isExporting ? 'disabled' : ''} style="margin-right:4px;">3D-рельеф</label>
                  <label class="ea-tag ${uiOpts.includeContours ? 'on' : ''}" style="cursor:pointer;"><input type="checkbox" id="ea-art-ct" ${uiOpts.includeContours ? 'checked' : ''} ${isExporting ? 'disabled' : ''} style="margin-right:4px;">Горизонтали</label>
                  <label class="ea-tag ${uiOpts.includeCanopy ? 'on' : ''}" style="cursor:pointer;"><input type="checkbox" id="ea-art-can" ${uiOpts.includeCanopy ? 'checked' : ''} ${isExporting ? 'disabled' : ''} style="margin-right:4px;">Лес и деревья</label>
                  <label class="ea-tag ${uiOpts.includeOsm ? 'on' : ''}" style="cursor:pointer;"><input type="checkbox" id="ea-art-osm" ${uiOpts.includeOsm ? 'checked' : ''} ${isExporting ? 'disabled' : ''} style="margin-right:4px;">OSM + Вода</label>
                  <label class="ea-tag ${uiOpts.includePlugins && plgCount ? 'on' : ''}" style="cursor:pointer;" ${plgCount ? '' : 'title="Нет активных слоёв плагинов"'}><input type="checkbox" id="ea-art-plg" ${uiOpts.includePlugins && plgCount ? 'checked' : ''} ${isExporting || !plgCount ? 'disabled' : ''} style="margin-right:4px;">Плагины (${plgCount})</label>
                </div>
              </div>
            </details>
            ${uiOpts.includeBase ? `
              <div class="ea-field">
                <label>Карта-подложка</label>
                <select id="ea-map-select" ${isExporting ? 'disabled' : ''}>${mapOptions}</select>
              </div>` : ''}
            ${buildRasterFormatSelectHtml(uiOpts.imageFormat, isExporting)}
            ${archiveSpoilerHtml}
          </div>`;
      }
    } else {
      const subSegHtml = `
        <div class="ea-sub-seg">
          <button type="button" class="ea-pill-btn ${activeMode === 'dem' ? 'active' : ''}" data-mode="dem" ${isExporting ? 'disabled' : ''}>🏔️ Высоты DEM</button>
          <button type="button" class="ea-pill-btn ${activeMode === 'contours' ? 'active' : ''}" data-mode="contours" ${isExporting ? 'disabled' : ''}>〰️ Изолинии</button>
        </div>`;

      if (activeMode === 'dem') {
        modeBody = `
          ${subSegHtml}
          <div class="ea-card">
            <div class="ea-field">
              <label>Формат высот DEM</label>
              <select id="ea-dem-fmt" ${isExporting ? 'disabled' : ''}>
                <option value="geotiff" ${uiOpts.demFormat === 'geotiff' ? 'selected' : ''}>GeoTIFF Float32 (.tif) — для QGIS, Blender, GIS</option>
                <option value="terrarium" ${uiOpts.demFormat === 'terrarium' ? 'selected' : ''}>Terrarium RGB (.png) — 24-бит высоты для движков</option>
                <option value="ascii" ${uiOpts.demFormat === 'ascii' ? 'selected' : ''}>Esri ASCII Grid (.asc) — текстовая матрица высот</option>
              </select>
            </div>
            <div style="font-size:11.5px;color:var(--text-muted);">Собирает непрерывную матрицу высот из кэша или сети (до z17, максимум 2048 px по стороне).</div>
          </div>`;
      } else {
        const demCfg = (WM.demRelief && WM.demRelief.getConfig) ? WM.demRelief.getConfig() : {};
        const effStep = resolveContourStep(demCfg, targetZ, uiOpts.contourStep);
        const isCurrent = uiOpts.contourStep === 'current';
        const curFormOn = isCurrent ? (!!demCfg.formLinesEnabled && (effStep > 2 || targetZ >= 14)) : uiOpts.formLines;
        const curSmoothOn = isCurrent ? (demCfg.contourSmoothing !== 'none') : uiOpts.contourSmooth;
        const mapStepLabel = demCfg.contourStep === 'auto'
          ? `авто → ${effStep} м`
          : `${demCfg.contourStep || 50} м${(demCfg.contourStep <= 2 && targetZ < 13) ? ` → ${effStep} м на z${targetZ}` : ''}`;

        modeBody = `
          ${subSegHtml}
          <div class="ea-card">
            <div class="ea-field">
              <label>Формат изолиний</label>
              <select id="ea-ct-fmt" ${isExporting ? 'disabled' : ''}>
                <option value="geojson" ${uiOpts.contourFormat === 'geojson' ? 'selected' : ''}>GeoJSON (.geojson) — векторы с высотами для ГИС</option>
                <option value="kml" ${uiOpts.contourFormat === 'kml' ? 'selected' : ''}>KML (.kml) — для SAS.Планета и Google Earth</option>
                <option value="gpx" ${uiOpts.contourFormat === 'gpx' ? 'selected' : ''}>GPX (.gpx) — треки для навигаторов и OsmAnd</option>
                <option value="svg" ${uiOpts.contourFormat === 'svg' ? 'selected' : ''}>SVG (.svg) — векторная графика по стилю карты</option>
              </select>
            </div>
            <div class="ea-field">
              <label>Шаг горизонталей</label>
              <select id="ea-ct-step" ${isExporting ? 'disabled' : ''}>
                <option value="current" ${uiOpts.contourStep === 'current' ? 'selected' : ''}>⭐ Как на карте сейчас (${esc(mapStepLabel)})</option>
                <option value="auto" ${uiOpts.contourStep === 'auto' ? 'selected' : ''}>Авто (по масштабу экспорта: ${resolveContourStepByZoom(targetZ)} м)</option>
                <option value="2" ${String(uiOpts.contourStep) === '2' ? 'selected' : ''}>2 метра (условная модель, полушаг 1 м)</option>
                <option value="5" ${String(uiOpts.contourStep) === '5' ? 'selected' : ''}>5 метров</option>
                <option value="10" ${String(uiOpts.contourStep) === '10' ? 'selected' : ''}>10 метров</option>
                <option value="25" ${String(uiOpts.contourStep) === '25' ? 'selected' : ''}>25 метров</option>
                <option value="50" ${String(uiOpts.contourStep) === '50' ? 'selected' : ''}>50 метров</option>
                <option value="100" ${String(uiOpts.contourStep) === '100' ? 'selected' : ''}>100 метров</option>
              </select>
            </div>
            <details class="ea-spoiler" data-spoiler="contours" ${spoilerOpen.contours ? 'open' : ''}>
              <summary class="ea-spoiler-summary">
                <span class="ea-spoiler-title">⚙️ Доп. параметры изолиний</span>
                <span class="ea-spoiler-meta">${effStep} м${curFormOn ? ` + ½` : ''}</span>
                <span class="chevron">▼</span>
              </summary>
              <div class="ea-spoiler-body">
                <div class="ea-layer-tags">
                  <label class="ea-tag ${curFormOn ? 'on' : ''}" style="cursor:pointer;">
                    <input type="checkbox" id="ea-ct-formlines" ${curFormOn ? 'checked' : ''} ${isExporting || isCurrent ? 'disabled' : ''} style="margin-right:4px;">
                    Полугоризонтали ½ шага (${effStep * 0.5} м)
                  </label>
                  <label class="ea-tag ${curSmoothOn ? 'on' : ''}" style="cursor:pointer;">
                    <input type="checkbox" id="ea-ct-smooth" ${curSmoothOn ? 'checked' : ''} ${isExporting || isCurrent ? 'disabled' : ''} style="margin-right:4px;">
                    Сглаживание Чайкина
                  </label>
                </div>
                <div style="font-size:11px;color:var(--text-muted);">
                  Итог: шаг <b>${effStep} м</b>${curFormOn ? ` + полугоризонтали <b>${effStep * 0.5} м</b>` : ''}, основные кратные ×5 (<b>${effStep * 5} м</b>).
                </div>
              </div>
            </details>
            ${effStep <= 2 && targetZ < 13 ? `<div class="ea-warn">ℹ️ Для 2-метровых условных линий рекомендуется масштаб z13+ (выберите +1/+2 выше).</div>` : ''}
          </div>`;
      }
    }

    const midStatLabel = isRasterArchive ? 'Зумы архива' : 'Разрешение';
    const midStatVal = isRasterArchive ? `z${archRange.minZoom}–z${archRange.maxZoom}` : `${metrics.outW}×${metrics.outH}`;
    const tilesStatVal = isRasterArchive ? `${archTileCount.toLocaleString('ru-RU')} шт.` : `${metrics.tileCount} шт.`;

    const zoomBtnsHtml = isBasemapMode
      ? `
        <div class="ea-seg-5">
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 0 ? 'active' : ''}" data-zdelta="0" ${isExporting ? 'disabled' : ''}>Экран (z${screenZ})<br><small>${m0.outW}×${m0.outH}</small></button>
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 1 ? 'active' : ''}" data-zdelta="1" ${isExporting || screenZ + 1 > 20 ? 'disabled' : ''}>+1 (z${Math.min(20, screenZ + 1)})<br><small>${m1.outW}×${m1.outH}</small></button>
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 2 ? 'active' : ''}" data-zdelta="2" ${isExporting || screenZ + 2 > 20 ? 'disabled' : ''}>+2 (z${Math.min(20, screenZ + 2)})<br><small>${m2.outW}×${m2.outH}</small></button>
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 3 ? 'active' : ''}" data-zdelta="3" ${isExporting || screenZ + 3 > 20 ? 'disabled' : ''}>+3 (z${Math.min(20, screenZ + 3)})<br><small>${m3.outW}×${m3.outH}</small></button>
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 4 ? 'active' : ''}" data-zdelta="4" ${isExporting || screenZ + 4 > 20 ? 'disabled' : ''}>+4 (z${Math.min(20, screenZ + 4)})<br><small>${m4.outW}×${m4.outH}</small></button>
        </div>`
      : `
        <div class="ea-seg">
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 0 ? 'active' : ''}" data-zdelta="0" ${isExporting ? 'disabled' : ''}>Экран (z${screenZ})<br><small>${m0.outW}×${m0.outH}</small></button>
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 1 ? 'active' : ''}" data-zdelta="1" ${isExporting || screenZ + 1 > 20 ? 'disabled' : ''}>+1 (z${Math.min(20, screenZ + 1)})<br><small>${m1.outW}×${m1.outH}</small></button>
          <button type="button" class="ea-pill-btn ${activeZoomDelta === 2 ? 'active' : ''}" data-zdelta="2" ${isExporting || screenZ + 2 > 20 ? 'disabled' : ''}>+2 (z${Math.min(20, screenZ + 2)})<br><small>${m2.outW}×${m2.outH}</small></button>
        </div>`;

    exportPane.innerHTML = `
      <div class="ea-zone">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <b>📐 Выделенная область</b>
          <button type="button" class="btn btn-secondary" id="ea-btn-select-rect" style="padding:4px 9px;font-size:11.5px;" ${isExporting ? 'disabled' : ''}>✏️ Выделить рамкой</button>
        </div>
        <div class="ea-grid3">
          <div class="ea-stat"><small>Площадь</small><b>${metrics.areaKm2.toFixed(2)} км²</b></div>
          <div class="ea-stat"><small>${midStatLabel}</small><b>${midStatVal}</b></div>
          <div class="ea-stat"><small>Тайлов</small><b>${tilesStatVal}</b></div>
        </div>
        ${limitWarnHtml}
      </div>

      <div style="font-size:11.5px;font-weight:700;color:var(--text-muted);margin-bottom:5px;">🔍 Масштаб детализации</div>
      ${zoomBtnsHtml}

      ${modeBody}

      <div class="ea-prog" id="ea-prog-wrap" ${isExporting ? '' : 'hidden'}>
        <div style="display:flex;justify-content:space-between;font-size:12px;">
          <b id="ea-prog-status">Подготовка…</b>
          <b id="ea-prog-pct">0%</b>
        </div>
        <div class="ea-prog-track"><div class="ea-prog-fill" id="ea-prog-bar"></div></div>
      </div>
    `;

    foot.innerHTML = isExporting
      ? `<button type="button" class="btn btn-danger-outline" id="ea-btn-abort" style="flex:1;">⏹ Прервать экспорт</button>`
      : `<button type="button" class="btn btn-secondary" id="ea-btn-close">Закрыть</button>
         <button type="button" class="btn btn-primary" id="ea-btn-run" ${overLimits ? 'disabled' : ''}>💾 Скачать файл</button>`;

    exportPane.querySelectorAll('details.ea-spoiler[data-spoiler]').forEach(d => {
      d.addEventListener('toggle', () => {
        if (d.dataset.spoiler) spoilerOpen[d.dataset.spoiler] = d.open;
      });
    });

    exportPane.querySelector('#ea-btn-select-rect')?.addEventListener('click', () => startRectSelection());
    exportPane.querySelectorAll('[data-zdelta]').forEach(b => {
      b.onclick = () => { activeZoomDelta = parseInt(b.dataset.zdelta, 10) || 0; renderModal(); };
    });
    exportPane.querySelectorAll('[data-mode]').forEach(b => {
      b.onclick = () => {
        activeMode = b.dataset.mode;
        if (activeMode !== 'basemap' && activeZoomDelta > 2) activeZoomDelta = 2;
        renderModal();
      };
    });

    exportPane.querySelector('#ea-map-select')?.addEventListener('change', e => { uiOpts.mapId = e.target.value; });
    exportPane.querySelector('#ea-img-fmt')?.addEventListener('change', e => {
      uiOpts.imageFormat = e.target.value;
      renderModal();
    });
    exportPane.querySelector('#ea-arch-minz')?.addEventListener('change', e => {
      uiOpts.archiveMinZoom = e.target.value;
      renderModal();
    });
    exportPane.querySelector('#ea-arch-tile-fmt')?.addEventListener('change', e => {
      uiOpts.archiveTileFormat = e.target.value;
      renderModal();
    });
    exportPane.querySelector('#ea-dem-fmt')?.addEventListener('change', e => { uiOpts.demFormat = e.target.value; });
    exportPane.querySelector('#ea-ct-fmt')?.addEventListener('change', e => { uiOpts.contourFormat = e.target.value; });
    exportPane.querySelector('#ea-ct-step')?.addEventListener('change', e => {
      uiOpts.contourStep = e.target.value;
      renderModal();
    });
    exportPane.querySelector('#ea-ct-formlines')?.addEventListener('change', e => {
      uiOpts.formLines = e.target.checked;
      renderModal();
    });
    exportPane.querySelector('#ea-ct-smooth')?.addEventListener('change', e => {
      uiOpts.contourSmooth = e.target.checked;
      renderModal();
    });
    const bindArtChk = (id, key) => {
      exportPane.querySelector('#' + id)?.addEventListener('change', e => {
        uiOpts[key] = e.target.checked;
        renderModal();
      });
    };
    bindArtChk('ea-art-base', 'includeBase');
    bindArtChk('ea-art-urlov', 'includeCustomOverlays');
    bindArtChk('ea-art-imgov', 'includeImageOverlays');
    bindArtChk('ea-art-hs', 'includeHillshade');
    bindArtChk('ea-art-ct', 'includeContours');
    bindArtChk('ea-art-can', 'includeCanopy');
    bindArtChk('ea-art-osm', 'includeOsm');
    bindArtChk('ea-art-plg', 'includePlugins');

    foot.querySelector('#ea-btn-close')?.addEventListener('click', () => close());
    foot.querySelector('#ea-btn-abort')?.addEventListener('click', () => {
      if (exportCtl) exportCtl.abort();
    });
    foot.querySelector('#ea-btn-run')?.addEventListener('click', async () => {
      if (isExporting) return;
      isExporting = true;
      exportCtl = new AbortController();
      renderModal();

      const updateProg = (pct, text) => {
        const stEl = $('ea-prog-status');
        const pEl = $('ea-prog-pct');
        const bEl = $('ea-prog-bar');
        if (stEl) stEl.textContent = text;
        if (pEl) pEl.textContent = pct + '%';
        if (bEl) bEl.style.width = pct + '%';
      };

      try {
        let res;
        if (activeMode === 'basemap') {
          res = await exportBaseMap(bounds, targetZ, {
            mapId: uiOpts.mapId,
            imageFormat: uiOpts.imageFormat,
            archiveTileFormat: uiOpts.archiveTileFormat,
            archiveMinZoom: uiOpts.archiveMinZoom,
            screenZ
          }, exportCtl.signal, updateProg);
        } else if (activeMode === 'dem') {
          res = await exportDem(bounds, targetZ, { demFormat: uiOpts.demFormat }, exportCtl.signal, updateProg);
        } else if (activeMode === 'contours') {
          res = await exportContours(bounds, targetZ, {
            contourFormat: uiOpts.contourFormat,
            contourStep: uiOpts.contourStep,
            formLines: uiOpts.formLines,
            contourSmooth: uiOpts.contourSmooth
          }, exportCtl.signal, updateProg);
        } else {
          res = await exportArtisticMap(bounds, targetZ, {
            baseMapId: uiOpts.mapId,
            imageFormat: uiOpts.imageFormat,
            archiveTileFormat: uiOpts.archiveTileFormat,
            archiveMinZoom: uiOpts.archiveMinZoom,
            screenZ,
            includeBase: uiOpts.includeBase,
            includeCustomOverlays: uiOpts.includeCustomOverlays,
            includeImageOverlays: uiOpts.includeImageOverlays,
            includeHillshade: uiOpts.includeHillshade,
            includeContours: uiOpts.includeContours,
            includeCanopy: uiOpts.includeCanopy,
            includeOsm: uiOpts.includeOsm,
            includePlugins: uiOpts.includePlugins
          }, exportCtl.signal, updateProg);
        }

        if (res && res.aborted) {
          toast('⏹ Экспорт отменён');
        } else if (res && res.filename) {
          updateProg(100, `Готово: ${res.filename}`);
          toast(`✅ Сохранено: ${res.filename} (${Math.max(1, Math.round(res.size / 1024))} КБ)`);
        }
      } catch (err) {
        if (!(exportCtl && exportCtl.signal.aborted)) {
          toast('❌ ' + (err && err.message ? err.message : 'Ошибка экспорта'), 4000);
        }
      } finally {
        isExporting = false;
        exportCtl = null;
        renderModal();
      }
    });
  }

  function open(opts = {}) {
    ensureModal();
    if (opts.bounds) {
      selectedBounds = normalizeBounds(opts.bounds);
    } else if (!selectedBounds && WM.map) {
      selectedBounds = normalizeBounds(WM.map.getBounds());
    }
    const convBusy = !!(WM.pmtilesTools && WM.pmtilesTools.isBusy && WM.pmtilesTools.isBusy());
    if (!isExporting && !convBusy) {
      syncArtisticDefaultsFromMap();
      if (opts.mode) {
        activeMode = opts.mode;
        activeTab = (opts.mode === 'dem' || opts.mode === 'contours') ? 'terrain' : 'map';
      }
      if (opts.mapId) {
        uiOpts.mapId = opts.mapId;
      }
      if (opts.tab === 'convert' || opts.tab === 'terrain' || opts.tab === 'map') {
        activeTab = opts.tab;
        if (activeTab === 'terrain' && activeMode !== 'dem' && activeMode !== 'contours') {
          activeMode = 'dem';
        } else if (activeTab === 'map' && activeMode !== 'artistic' && activeMode !== 'basemap') {
          activeMode = 'basemap';
        }
      }
    }
    renderModal();
    modalEl.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('exportArea');
  }

  function close(syncHistory = true) {
    if (isExporting && exportCtl) exportCtl.abort();
    if (WM.pmtilesTools && WM.pmtilesTools.isBusy && WM.pmtilesTools.isBusy() && WM.pmtilesTools.abortConverter) {
      WM.pmtilesTools.abortConverter();
    }
    if (modalEl) modalEl.classList.remove('open');
    if (syncHistory && WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState('exportArea');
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

  WM.exportArea = {
    _loaded: true,
    open,
    close,
    startRectSelection,
    cancelRectSelection: clearMapSelectionGraphics,
    getSelectedBounds: () => selectedBounds ? { ...selectedBounds } : null,
    setSelectedBounds: b => { selectedBounds = normalizeBounds(b); },
    estimate: computeRectMetrics,
    exportBaseMap,
    exportBaseMapArchive,
    exportDem,
    exportContours,
    exportArtisticMap,
    exportArtisticArchive,
    getAvailableBaseMaps,
    bindTrigger
  };
})();