// =========================================================================
// tile-retry.js (v3) — устойчивая загрузка тайлов + умный failover источников
// =========================================================================
(function () {
  const LOAD_TIMEOUT_MS = 8000;      // жёсткий таймаут «зависшего» тайла
  const SOFT_SLOW_MS = 4500;         // порог подвисания в полёте для быстрого failover
  const BASE_DELAY_MS = 700;         // первый повтор ≈ 0.7 с
  const MAX_DELAY_MS = 20000;
  const MAX_PARALLEL_RETRY = 6;
  const SWEEP_MS = 1500;
  const GLOBAL_FAIL_LIMIT = 24;
  const GLOBAL_PAUSE_MAX_MS = 5000;
  const OVERLAP_PANES = { tilePane: 1, 'wm-underlay': 1 };

  const pending = new Map();  // tile -> { t0, layer, sourceIdx, softReported }
  const failed = new Map();   // tile -> { layer, n, due, busy }
  const pools = new Set();
  let timer = 0;
  let globalFails = 0;
  let globalPauseUntil = 0;

  // =========================================================================
  // МЕНЕДЖЕР ПУЛА ИСТОЧНИКОВ (SmartSourcePool)
  // =========================================================================
  class SmartSourcePool {
    constructor(name, sources, opts = {}) {
      this.name = name;
      this.sources = sources.map((s, idx) => ({
        idx,
        id: s.id || ('src_' + idx),
        name: s.name || s.url,
        url: s.url,
        subdomains: s.subdomains !== undefined ? s.subdomains : null,
        tms: s.tms,
        consecErrors: 0,
        recent: [],
        ewmaLatency: null,
        networkSamples: 0,
        failCount: 0,
        cooldownUntil: 0
      }));
      this.activeIdx = 0;
      this.minDwellUntil = 0;
      this.pairLockUntil = 0;
      this.lastSwitchedAt = 0;
      this.probeInFlight = false;
      this.lastProbeTarget = null; // { layer, x, y, z }
      this.layers = new Set();

      this.errorStreakThreshold = opts.errorStreakThreshold || 4;
      this.slowThresholdMs = opts.slowThresholdMs || 3200;
      this.minDwellMs = opts.minDwellMs || 20000;
      this.baseCooldownMs = opts.baseCooldownMs || 35000;
      this.maxCooldownMs = opts.maxCooldownMs || 300000;

      pools.add(this);
    }

    attachLayer(layer) {
      this.layers.add(layer);
      layer._url = this.getActive().url;
    }

    detachLayer(layer) {
      this.layers.delete(layer);
    }

    getActive() {
      return this.sources[this.activeIdx] || this.sources[0];
    }

    rememberTarget(layer, coords, zoom) {
      if (!layer || !coords || zoom == null) return;
      this.lastProbeTarget = { layer, x: coords.x, y: coords.y, z: zoom };
    }

    _syncLayersUrl(src) {
      for (const l of this.layers) {
        l._url = src.url;
      }
    }

    _pushRecent(src, ok, ts) {
      src.recent.push({ ok, ts });
      if (src.recent.length > 12) src.recent.shift();
    }

    recordSuccess(sourceIdx, latencyMs, isFromCache) {
      const src = this.sources[sourceIdx];
      if (!src) return;

      src.consecErrors = 0;
      const now = Date.now();
      this._pushRecent(src, true, now);

      // Отсекаем хиты из кэша браузера/SW (< 20 мс), чтобы не искажать оценку сети
      if (!isFromCache && latencyMs >= 20) {
        src.networkSamples++;
        src.ewmaLatency = src.ewmaLatency == null
          ? latencyMs
          : (src.ewmaLatency * 0.75 + latencyMs * 0.25);

        if (latencyMs < this.slowThresholdMs * 0.7 && src.failCount > 0 && src.networkSamples % 4 === 0) {
          src.failCount = Math.max(0, src.failCount - 1);
        }

        if (
          sourceIdx === this.activeIdx &&
          this.sources.length > 1 &&
          now >= this.minDwellUntil &&
          now >= this.pairLockUntil &&
          src.networkSamples >= 6 &&
          src.ewmaLatency > this.slowThresholdMs
        ) {
          this._trySwitchFrom(sourceIdx, 'slow_ewma', `${Math.round(src.ewmaLatency)}ms`);
        }
      }
    }

    recordError(sourceIdx, elapsedMs, isTimeout) {
      if (navigator.onLine === false || document.hidden) return;
      const src = this.sources[sourceIdx];
      if (!src) return;

      const now = Date.now();
      src.consecErrors += isTimeout ? 2 : 1;
      this._pushRecent(src, false, now);

      if (isTimeout && elapsedMs > 0) {
        src.ewmaLatency = src.ewmaLatency == null
          ? elapsedMs
          : (src.ewmaLatency * 0.7 + elapsedMs * 0.3);
      }

      if (sourceIdx !== this.activeIdx || this.sources.length < 2) return;

      const win = src.recent.filter(r => now - r.ts <= 15000);
      const errCount = win.filter(r => !r.ok).length;
      const highRate = win.length >= 6 && (errCount / win.length) >= 0.65;

      if (src.consecErrors >= this.errorStreakThreshold || highRate) {
        this._trySwitchFrom(sourceIdx, isTimeout ? 'timeout' : 'errors', `streak=${src.consecErrors}`);
      }
    }

    recordSoftSlow(sourceIdx, hangingCount, maxElapsedMs) {
      if (navigator.onLine === false || document.hidden) return;
      if (sourceIdx !== this.activeIdx || this.sources.length < 2) return;
      if (hangingCount >= 3 || (hangingCount >= 2 && maxElapsedMs >= 6000)) {
        this._trySwitchFrom(sourceIdx, 'stalled', `${hangingCount} tiles > ${Math.round(maxElapsedMs)}ms`);
      }
    }

    _trySwitchFrom(fromIdx, reason, detail) {
      const now = Date.now();
      if (now < this.pairLockUntil) return false;

      const fromSrc = this.sources[fromIdx];

      // Защита от пинг-понга: если резерв тоже упал сразу после переключения с основного
      if (fromIdx !== 0 && this.lastSwitchedAt && (now - this.lastSwitchedAt < 15000)) {
        this.pairLockUntil = now + 45000;
        this.activeIdx = 0;
        const primary = this.sources[0];
        primary.consecErrors = 0;
        primary.recent = [];
        this._syncLayersUrl(primary);
        console.info(`[TileSwitch] ${this.name}: оба источника нестабильны, пауза 45с (возврат на ${primary.name})`);
        return false;
      }

      const alt = this.sources.find(s => s.idx !== fromIdx && now >= s.cooldownUntil);
      if (!alt) {
        this.pairLockUntil = now + 30000;
        return false;
      }

      fromSrc.failCount++;
      const cd = Math.min(this.maxCooldownMs, this.baseCooldownMs * Math.pow(2, Math.min(fromSrc.failCount - 1, 4)));
      fromSrc.cooldownUntil = now + cd;
      fromSrc.consecErrors = 0;
      fromSrc.recent = [];
      fromSrc.networkSamples = 0;

      this.activeIdx = alt.idx;
      alt.consecErrors = 0;
      alt.recent = [];
      if (alt.ewmaLatency && alt.ewmaLatency > this.slowThresholdMs) alt.ewmaLatency = null;
      this.lastSwitchedAt = now;
      this.minDwellUntil = now + this.minDwellMs;

      this._syncLayersUrl(alt);
      expeditePoolSwitch(this, alt.idx);
      console.info(`[TileSwitch] ${this.name}: ${fromSrc.name} → ${alt.name} (${reason}: ${detail}, cooldown ${Math.round(cd / 1000)}с)`);
      return true;
    }

    maybeProbePrimary() {
      if (this.activeIdx === 0 || this.probeInFlight) return;
      if (navigator.onLine === false || document.hidden) return;

      const now = Date.now();
      const primary = this.sources[0];
      if (now < primary.cooldownUntil || now < this.minDwellUntil || now < this.pairLockUntil) return;

      const t = this.lastProbeTarget;
      if (!t || !t.layer || !t.layer._map || typeof t.layer.getTileUrlForSource !== 'function') return;

      const probeUrl = t.layer.getTileUrlForSource({ x: t.x, y: t.y, z: t.z }, primary, t.z);
      if (!probeUrl) return;

      this.probeInFlight = true;
      const img = new Image();
      const t0 = Date.now();
      let settled = false;

      const failProbe = () => {
        if (settled) return;
        settled = true;
        clearTimeout(probeTimer);
        img.onload = img.onerror = null;
        this.probeInFlight = false;
        primary.failCount++;
        const cd = Math.min(this.maxCooldownMs, this.baseCooldownMs * Math.pow(2, Math.min(primary.failCount - 1, 4)));
        primary.cooldownUntil = Date.now() + cd;
      };

      const probeTimer = setTimeout(failProbe, 2500);

      img.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(probeTimer);
        img.onload = img.onerror = null;
        this.probeInFlight = false;

        const dt = Date.now() - t0;
        if (dt > 2300) {
          primary.failCount++;
          const cd = Math.min(this.maxCooldownMs, this.baseCooldownMs * Math.pow(2, Math.min(primary.failCount - 1, 4)));
          primary.cooldownUntil = Date.now() + cd;
          return;
        }

        primary.consecErrors = 0;
        primary.failCount = 0;
        primary.cooldownUntil = 0;
        primary.recent = [{ ok: true, ts: Date.now() }];
        primary.ewmaLatency = dt >= 20 ? dt : null;
        primary.networkSamples = dt >= 20 ? 1 : 0;

        this.activeIdx = 0;
        this.minDwellUntil = Date.now() + this.minDwellMs;
        this._syncLayersUrl(primary);
        console.info(`[TileSwitch] ${this.name}: возврат на основной источник ${primary.name} (проба ${dt}ms)`);
      };

      img.onerror = failProbe;
      img.decoding = 'async';
      img.src = probeUrl;
    }

    getStatus() {
      return {
        name: this.name,
        active: this.getActive().name,
        sources: this.sources.map(s => ({
          id: s.id,
          name: s.name,
          active: s.idx === this.activeIdx,
          consecErrors: s.consecErrors,
          ewmaMs: s.ewmaLatency ? Math.round(s.ewmaLatency) : null,
          cooldownSec: Math.max(0, Math.round((s.cooldownUntil - Date.now()) / 1000))
        }))
      };
    }
  }

  // Переводит зависшие в полёте (>2.5с) и ожидающие ретрая тайлы на новый источник
  function expeditePoolSwitch(pool, newIdx) {
    const now = Date.now();
    let i = 0;

    for (const [tile, f] of failed) {
      if (f.layer._pool === pool && !f.busy) {
        f.n = Math.min(f.n, 1);
        f.due = Math.min(f.due, now + 80 + (i++) * 30);
      }
    }

    for (const [tile, p] of pending) {
      if (
        p.layer._pool === pool &&
        p.sourceIdx !== newIdx &&
        !tile._wmFromCache &&
        !tile._wmCanceled &&
        tile.isConnected &&
        p.layer._map &&
        tile._wmCoords &&
        (now - p.t0) >= 2500 &&
        typeof p.layer.getTileRequestInfo === 'function'
      ) {
        const req = p.layer.getTileRequestInfo(tile._wmCoords);
        tile._wmSourceIdx = req.idx;
        tile._wmSrc = req.url;
        p.sourceIdx = req.idx;
        p.t0 = now;
        p.softReported = false;
        tile.src = req.url;
      }
    }
    schedule();
  }

  // =========================================================================
  // КАСТОМНЫЙ СЛОЙ L.SmartTileLayer
  // =========================================================================
  const SmartTileLayer = L.TileLayer.extend({
    initialize(pool, options) {
      this._pool = pool;
      const active = pool.getActive();
      const merged = L.extend({}, options);
      if (active.subdomains && merged.subdomains === undefined) {
        merged.subdomains = active.subdomains;
      }
      L.TileLayer.prototype.initialize.call(this, active.url, merged);
    },

    onAdd(map) {
      this._pool.attachLayer(this);
      L.TileLayer.prototype.onAdd.call(this, map);
    },

    onRemove(map) {
      L.TileLayer.prototype.onRemove.call(this, map);
      this._pool.detachLayer(this);
    },

    getTileUrl(coords) {
      return this.getTileUrlForSource(coords, this._pool.getActive());
    },

    getTileRequestInfo(coords) {
      const z = this._getZoomForUrl();
      this._pool.rememberTarget(this, coords, z);
      this._pool.maybeProbePrimary();
      const src = this._pool.getActive();
      return {
        idx: src.idx,
        url: this.getTileUrlForSource(coords, src, z)
      };
    },

    getTileUrlForSource(coords, src, overrideZ) {
      const targetSrc = src || this._pool.getActive();
      const subs = Array.isArray(targetSrc.subdomains)
        ? targetSrc.subdomains
        : (typeof targetSrc.subdomains === 'string' ? targetSrc.subdomains.split('') : []);
      const s = subs.length ? subs[Math.abs(coords.x + coords.y) % subs.length] : '';
      const z = overrideZ !== undefined ? overrideZ : this._getZoomForUrl();

      const data = {
        r: L.Browser.retina ? '@2x' : '',
        s,
        x: coords.x,
        y: coords.y,
        z
      };

      if (this._map && !this._map.options.crs.infinite && this._globalTileRange) {
        const invertedY = this._globalTileRange.max.y - coords.y;
        const isTms = targetSrc.tms !== undefined ? targetSrc.tms : this.options.tms;
        if (isTms) {
          data.y = invertedY;
        }
        data['-y'] = invertedY;
      }

      return L.Util.template(targetSrc.url, L.extend({}, this.options, data));
    },

    getAllTileUrls(coords) {
      return this._pool.sources.map(src => this.getTileUrlForSource(coords, src));
    },

    getSourceStatus() {
      return this._pool.getStatus();
    }
  });

  // =========================================================================
  // ОСНОВНАЯ ЛОГИКА ПОВТОРОВ И ДЕКОДИРОВАНИЯ (tile-retry)
  // =========================================================================
  const delayFor = n =>
    Math.min(MAX_DELAY_MS, BASE_DELAY_MS * Math.pow(1.7, Math.max(0, n - 1))) * (0.75 + Math.random() * 0.5);

  const busyCount = () => {
    let c = 0;
    for (const f of failed.values()) if (f.busy) c++;
    return c;
  };

  const isDataSrc = tile => {
    const s = tile.getAttribute('src') || '';
    return s.startsWith('data:');
  };

  const isDead = (tile, layer) => {
    const src = tile._wmSrc || tile.getAttribute('src') || tile.src || '';
    return !tile.isConnected || !layer._map || !src || src.startsWith('data:');
  };

  function schedule() {
    clearTimeout(timer);
    timer = 0;
    if (!failed.size || document.hidden || navigator.onLine === false) return;
    let next = Infinity;
    for (const f of failed.values()) if (!f.busy && f.due < next) next = f.due;
    if (next === Infinity) return;
    const wait = Math.max(120, Math.max(next, globalPauseUntil) - Date.now());
    timer = setTimeout(pump, wait);
  }

  function pump() {
    timer = 0;
    const now = Date.now();
    if (now < globalPauseUntil) return schedule();

    const due = [];
    for (const [tile, f] of failed) {
      if (isDead(tile, f.layer)) { failed.delete(tile); pending.delete(tile); continue; }
      if (!f.busy && f.due <= now) due.push([tile, f]);
    }
    due.sort((a, b) => a[1].due - b[1].due);

    let slots = MAX_PARALLEL_RETRY - busyCount();
    for (const [tile, f] of due) {
      if (slots <= 0) break;

      if (typeof f.layer.getTileRequestInfo === 'function' && tile._wmCoords) {
        const pool = f.layer._pool;
        let req = null;
        // На 2-й попытке единичного сбойного тайла разово пробуем запасной источник, не переключая весь пул
        if (pool && pool.sources.length > 1 && f.n === 2 && tile._wmSourceIdx === pool.activeIdx) {
          const alt = pool.sources.find(s => s.idx !== pool.activeIdx && now >= s.cooldownUntil);
          if (alt) {
            req = { idx: alt.idx, url: f.layer.getTileUrlForSource(tile._wmCoords, alt) };
          }
        }
        if (!req) req = f.layer.getTileRequestInfo(tile._wmCoords);
        tile._wmSourceIdx = req.idx;
        tile._wmSrc = req.url;
      }

      if (!tile._wmSrc) { failed.delete(tile); continue; }
      f.busy = true;
      slots--;
      tile._wmFromCache = false;
      pending.set(tile, { t0: now, layer: f.layer, sourceIdx: tile._wmSourceIdx ?? 0, softReported: false });
      tile.src = tile._wmSrc;
    }
    schedule();
  }

  function markFailed(tile, layer, countGlobal) {
    pending.delete(tile);
    let f = failed.get(tile);
    if (!f) { f = { layer, n: 0, due: 0, busy: false }; failed.set(tile, f); }
    f.busy = false;
    f.n++;
    if (countGlobal !== false) {
      globalFails++;
      if (globalFails >= GLOBAL_FAIL_LIMIT) {
        globalPauseUntil = Date.now() + Math.min(GLOBAL_PAUSE_MAX_MS, (globalFails - GLOBAL_FAIL_LIMIT + 1) * 800);
      }
    }
    // Если за время попытки пул уже ушёл на другой сервер — повторяем почти сразу
    const switched = layer._pool && tile._wmSourceIdx !== undefined && layer._pool.activeIdx !== tile._wmSourceIdx;
    f.due = Date.now() + (switched ? 150 : delayFor(f.n));
    schedule();
  }

  function onTileOk(tile) {
    pending.delete(tile);
    if (failed.delete(tile)) schedule();
    globalFails = 0;
    globalPauseUntil = 0;
  }

  function forget(tile) {
    tile._wmCanceled = true;
    if (tile._wmBlobUrl) {
      try { URL.revokeObjectURL(tile._wmBlobUrl); } catch (e) {}
      tile._wmBlobUrl = null;
    }
    pending.delete(tile);
    failed.delete(tile);
  }

  const origCreate = L.TileLayer.prototype.createTile;
  const origOnLoad = L.TileLayer.prototype._tileOnLoad;
  const origOnError = L.TileLayer.prototype._tileOnError;
  const origInitTile = L.GridLayer.prototype._initTile;
  const origPrune = L.GridLayer.prototype._pruneTiles;

  L.GridLayer.include({
    _initTile(tile) {
      origInitTile.call(this, tile);
      const pane = this.options.pane || 'tilePane';
      if (OVERLAP_PANES[pane] && this.options.wmOverlap !== false) {
        const size = this.getTileSize();
        tile.style.width = (size.x + 1) + 'px';
        tile.style.height = (size.y + 1) + 'px';
      }
    },

    _pruneTiles() {
      if (this._wmPruneRaf) return;
      this._wmPruneRaf = requestAnimationFrame(() => {
        this._wmPruneRaf = 0;
        if (!this._map) return;
        const hidden = [];
        for (const k in this._tiles) {
          const t = this._tiles[k];
          if (t.active && t.el && !t.el.classList.contains('leaflet-tile-loaded')) {
            t.active = false;
            hidden.push(t);
          }
        }
        origPrune.call(this);
        for (const t of hidden) t.active = true;
      });
    }
  });

  L.TileLayer.include({
    createTile(coords, done) {
      const hasSmart = typeof this.getTileRequestInfo === 'function';
      const reqInfo = hasSmart
        ? this.getTileRequestInfo(coords)
        : { idx: 0, url: this.getTileUrl(coords) };
      const url = reqInfo.url;
      const hasOffline = window.WM && WM.offlineArea && typeof WM.offlineArea.readCachedTileBlobUrl === 'function';

      if (this.options.noRetry || !hasOffline || !url || url.startsWith('data:') || url.startsWith('blob:') || url.includes('__offline_tiles__')) {
        const tile = origCreate.call(this, coords, done);
        tile._wmDone = done;
        tile._wmCoords = coords;
        tile._wmSourceIdx = reqInfo.idx;
        tile._wmSrc = tile.src || tile.getAttribute('src') || url;
        tile._wmFromCache = false;
        return tile;
      }

      const tile = document.createElement('img');
      L.DomEvent.on(tile, 'load', this._tileOnLoad.bind(this, done, tile));
      L.DomEvent.on(tile, 'error', this._tileOnError.bind(this, done, tile));

      if (this.options.crossOrigin || this.options.crossOrigin === '') {
        tile.crossOrigin = this.options.crossOrigin === true ? '' : this.options.crossOrigin;
      }
      if (typeof this.options.referrerPolicy === 'string') {
        tile.referrerPolicy = this.options.referrerPolicy;
      }
      tile.alt = '';
      tile.setAttribute('role', 'presentation');

      tile._wmDone = done;
      tile._wmCoords = coords;
      tile._wmSourceIdx = reqInfo.idx;
      tile._wmSrc = url;
      tile._wmCanceled = false;
      tile._wmFromCache = false;

      const lookupUrls = (navigator.onLine === false && typeof this.getAllTileUrls === 'function')
        ? this.getAllTileUrls(coords)
        : [url];

      const tryCacheChain = (i) => {
        if (i >= lookupUrls.length) return Promise.resolve(null);
        return WM.offlineArea.readCachedTileBlobUrl(lookupUrls[i]).then(hit => {
          if (hit && hit.blobUrl) return hit;
          if (navigator.onLine !== false) return null;
          return tryCacheChain(i + 1);
        });
      };

      tryCacheChain(0).then(hit => {
        if (tile._wmCanceled || !this._map || !tile.isConnected) {
          if (hit && hit.blobUrl) {
            try { URL.revokeObjectURL(hit.blobUrl); } catch (e) {}
          }
          return;
        }
        if (hit && hit.blobUrl) {
          tile._wmFromCache = true;
          tile._wmBlobUrl = hit.blobUrl;
          tile.src = hit.blobUrl;
        } else {
          tile._wmFromCache = false;
          tile.src = url;
        }
      }).catch(() => {
        if (tile._wmCanceled || !this._map || !tile.isConnected) return;
        tile._wmFromCache = false;
        tile.src = url;
      });

      return tile;
    },

    _tileOnLoad(done, tile) {
      if (isDataSrc(tile)) {
        if (tile._wmBlobUrl) {
          try { URL.revokeObjectURL(tile._wmBlobUrl); } catch (e) {}
          tile._wmBlobUrl = null;
        }
        return origOnLoad.call(this, done, tile);
      }

      const p = pending.get(tile);
      const elapsed = p ? (Date.now() - p.t0) : 0;
      const srcIdx = tile._wmSourceIdx ?? (p ? p.sourceIdx : 0);
      const fromCache = !!tile._wmFromCache;

      const finish = () => {
        if (tile._wmBlobUrl) {
          try { URL.revokeObjectURL(tile._wmBlobUrl); } catch (e) {}
          tile._wmBlobUrl = null;
        }
        if (tile._wmCanceled) return;
        tile._wmFromCache = false;
        tile.classList.remove('leaflet-tile-retry', 'leaflet-tile-error');
        if (this._pool) {
          this._pool.recordSuccess(srcIdx, elapsed, fromCache);
        }
        onTileOk(tile);
        origOnLoad.call(this, done, tile);
      };

      if (typeof tile.decode === 'function') {
        tile.decode().then(finish, () => {
          if (tile.naturalWidth > 1) finish();
          else if (tile._wmCanceled) return;
          else this._tileOnError(done, tile, new Error('decode'));
        });
      } else {
        finish();
      }
    },

    _tileOnError(done, tile, e) {
      if (tile._wmBlobUrl) {
        try { URL.revokeObjectURL(tile._wmBlobUrl); } catch (err) {}
        tile._wmBlobUrl = null;
      }
      const src = tile.src || tile.getAttribute('src') || '';
      if (this.options.noRetry || tile._wmCanceled || !this._map || !src || src.startsWith('data:') || src.includes('__offline_tiles__')) {
        return origOnError.call(this, done, tile, e);
      }

      const p = pending.get(tile);
      const elapsed = p ? (Date.now() - p.t0) : 0;
      const srcIdx = tile._wmSourceIdx ?? (p ? p.sourceIdx : 0);
      const wasCache = !!tile._wmFromCache;
      tile._wmFromCache = false;

      if (this._pool && !wasCache) {
        this._pool.recordError(srcIdx, elapsed, false);
      }

      tile.classList.add('leaflet-tile-retry');
      origOnError.call(this, done, tile, e);
      markFailed(tile, this, true);
    }
  });

  L.TileLayer.addInitHook(function () {
    if (this.options && this.options.noRetry) return;
    this.on('tileloadstart', e => pending.set(e.tile, {
      t0: Date.now(),
      layer: this,
      sourceIdx: e.tile._wmSourceIdx ?? 0,
      softReported: false
    }));
    this.on('tileunload', e => forget(e.tile));
    this.on('tileabort', e => forget(e.tile));
  });

  // Сторож зависших и слишком медленных запросов
  setInterval(() => {
    if (document.hidden || !pending.size) return;
    const now = Date.now();
    const hangingByPool = new Map();

    for (const [tile, p] of pending) {
      if (!tile.isConnected || !p.layer._map || tile._wmCanceled) {
        pending.delete(tile);
        continue;
      }
      const elapsed = now - p.t0;

      if (elapsed >= LOAD_TIMEOUT_MS) {
        if (p.layer._pool && !tile._wmFromCache) {
          p.layer._pool.recordError(p.sourceIdx, elapsed, true);
        }
        if (!failed.has(tile) && tile._wmDone) {
          try { tile._wmDone(new Error('timeout'), tile); } catch (e) {}
        }
        markFailed(tile, p.layer, false);
      } else if (
        elapsed >= SOFT_SLOW_MS &&
        p.layer._pool &&
        !tile._wmFromCache &&
        p.sourceIdx === p.layer._pool.activeIdx
      ) {
        let info = hangingByPool.get(p.layer._pool);
        if (!info) {
          info = { count: 0, maxElapsed: 0 };
          hangingByPool.set(p.layer._pool, info);
        }
        info.count++;
        if (elapsed > info.maxElapsed) info.maxElapsed = elapsed;
      }
    }

    for (const [pool, info] of hangingByPool) {
      pool.recordSoftSlow(pool.activeIdx, info.count, info.maxElapsed);
    }
  }, SWEEP_MS);

  function retryAllNow() {
    const now = Date.now();
    let i = 0;
    globalFails = 0;
    globalPauseUntil = 0;
    for (const f of failed.values()) {
      if (f.busy) continue;
      f.n = Math.min(f.n, 2);
      f.due = now + (i++) * 100;
    }
    schedule();
    return failed.size;
  }

  function initPrefetch(map) {
    if (!map || map._wmPrefetch) return;
    map._wmPrefetch = true;
    const warm = new Set();
    let t = 0;

    const run = () => {
      t = 0;
      if (document.hidden || navigator.onLine === false) return;
      const conn = navigator.connection;
      if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
      if (pending.size > 4) { t = setTimeout(run, 600); return; }

      const c = map.getCenter();
      let budget = 18;
      map.eachLayer(layer => {
        if (budget <= 0) return;
        if (!(layer instanceof L.TileLayer) || !layer._url || layer._tileZoom === undefined || layer.options.noRetry) return;
        if ((layer.options.pane || 'tilePane') !== 'tilePane') return;
        if (layer.options.tms || layer._url.indexOf('{-y}') >= 0) return;
        if (layer._getTilePos !== L.GridLayer.prototype._getTilePos) return;
        const max = layer.options.maxNativeZoom !== undefined ? layer.options.maxNativeZoom : layer.options.maxZoom;
        const min = layer.options.minNativeZoom !== undefined ? layer.options.minNativeZoom : (layer.options.minZoom || 0);
        const ts = layer.getTileSize();
        for (const dz of [1, -1]) {
          const z = layer._tileZoom + dz;
          if (z > max || z < min) continue;
          const p = map.project(c, z);
          const cx = Math.floor(p.x / ts.x), cy = Math.floor(p.y / ts.y);
          const n = Math.pow(2, z);
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              const x = cx + dx, y = cy + dy;
              if (budget <= 0 || x < 0 || y < 0 || x >= n || y >= n) continue;
              const saved = layer._tileZoom;
              let url;
              layer._tileZoom = z;
              try { url = layer.getTileUrl({ x, y, z }); } catch (e) { url = null; }
              layer._tileZoom = saved;
              if (!url || warm.has(url)) continue;
              warm.add(url);
              budget--;
              const img = new Image();
              if (layer.options.crossOrigin || layer.options.crossOrigin === '') {
                img.crossOrigin = layer.options.crossOrigin === true ? '' : layer.options.crossOrigin;
              }
              img.decoding = 'async';
              img.src = url;
            }
          }
        }
      });
      if (warm.size > 600) warm.clear();
    };

    map.on('moveend zoomend', () => {
      clearTimeout(t);
      t = setTimeout(run, 400);
    });
  }

  window.WM = window.WM || {};
  WM.createTileSourcePool = (name, sources, opts) => new SmartSourcePool(name, sources, opts);
  WM.createSmartTileLayer = (pool, options) => new SmartTileLayer(pool, options);
  WM.tileRetry = {
    retryAllNow,
    initPrefetch,
    stats: () => ({
      failed: failed.size,
      pending: pending.size,
      busy: busyCount(),
      globalFails,
      pools: Array.from(pools).map(p => p.getStatus())
    })
  };

  window.addEventListener('online', retryAllNow);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timer); timer = 0; } else retryAllNow();
  });
})();