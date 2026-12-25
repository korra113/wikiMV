// js/plugins.js
(function () {
  'use strict';

  const WM = window.WM = window.WM || {};
  if (WM.plugins && WM.plugins._loaded) return;

  const DB_NAME = 'WM_Plugins_DB';
  const DB_VER = 1;
  const DB_STORE = 'plugins';
  const LS_FALLBACK_KEY = 'wm_plugins_fallback_v1';
  const LS_QM_BTN_KEY = 'wm_plugins_show_qm_btn';
  const LS_STORAGE_PREFIX = 'wm_plg_';
  const LS_WATCHDOG_KEY = 'wm_plg_watchdog_v1';

  const isSafeMode = (() => {
    try {
      const p = new URLSearchParams(window.location.search || '');
      return p.get('safe') === '1' || p.get('safe') === 'true';
    } catch (e) {
      return false;
    }
  })();

  let mapRef = null;
  let inited = false;
  let dbPromise = null;
  let pluginRecords = []; // [{ id, name, version, icon, description, entry, permissions, code, enabled, createdAt, updatedAt, lastError }]
  const activeRuntime = new Map(); // id -> { spec, sdk, ac, disposables }
  const registeredMenuActions = new Map(); // actionKey -> { pluginId, id, title, subtitle, icon, onClick }
  const registeredPolygonActions = new Map(); // actionId -> { pluginId, pluginName, onClick }
  const registeredOverlays = new Map(); // layer -> { pluginId, name }
  const registeredExportLayers = new Map(); // layer -> { pluginId, pluginName, name, kind, renderFn, options, order }
  let exportLayerSeq = 0;
  const openUiModals = []; // [{ id, pluginId, close }]
  const openUiPanels = []; // [{ id, pluginId, close }]
  let activePickCancel = null;
  let activePickResolve = null;
  let lastPickResolvedAt = 0;

  let currentTab = 'list'; // 'list' | 'builder' | 'import'
  let builderMode = 'prelim'; // 'prelim' | 'full'
  let importInstallMode = 'test'; // 'test' | 'final'
  let editingPluginId = null;
  let lastValidated = null; // { code, spec }
  let lastValidationError = null;
  let lastRuntimeError = null;
  let lastFailedPluginId = null;
  let lastPromptPreview = '';
  let showQmBuilderBtn = localStorage.getItem(LS_QM_BTN_KEY) !== 'false';


  let defineCaptureCb = null;
  let watchdogClearTimer = null;
  let recordsLoaded = false;
  let isInstallingPlugin = false;
  let logsOnlyErrors = false;
  const MAX_PLUGIN_LOGS = 200;
  const pluginLogs = [];
  const $ = id => document.getElementById(id);

  function addPluginLog(level, pluginId, stage, message, details = '') {
    const entry = {
      ts: Date.now(),
      level: level || 'info', // 'info' | 'ok' | 'warn' | 'err'
      pluginId: pluginId || 'system',
      stage: stage || 'core',
      message: String(message || ''),
      details: details ? String(details) : ''
    };
    pluginLogs.push(entry);
    if (pluginLogs.length > MAX_PLUGIN_LOGS) {
      pluginLogs.splice(0, pluginLogs.length - MAX_PLUGIN_LOGS);
    }
    if (level === 'err') {
      console.error(`[WM.plugins:${entry.pluginId}:${entry.stage}]`, entry.message, entry.details);
    }
    if (typeof renderLogsUI === 'function') {
      renderLogsUI();
    }
    if (typeof updateLastInstallLogSpoiler === 'function') {
      updateLastInstallLogSpoiler();
    }
    return entry;
  }

  function setPluginWatchdog(id, name, phase) {
    if (watchdogClearTimer) {
      clearTimeout(watchdogClearTimer);
      watchdogClearTimer = null;
    }
    try {
      localStorage.setItem(LS_WATCHDOG_KEY, JSON.stringify({
        id,
        name: name || id,
        phase: phase || 'init',
        ts: Date.now()
      }));
    } catch (e) {}
  }

  function clearPluginWatchdogNow() {
    if (watchdogClearTimer) {
      clearTimeout(watchdogClearTimer);
      watchdogClearTimer = null;
    }
    try { localStorage.removeItem(LS_WATCHDOG_KEY); } catch (e) {}
  }

  // Снимаем watchdog только после того, как главный поток гарантированно отдал управление рендеру и таймерам
  function scheduleClearPluginWatchdog(delayMs = 1500) {
    if (watchdogClearTimer) clearTimeout(watchdogClearTimer);
    watchdogClearTimer = setTimeout(() => {
      watchdogClearTimer = null;
      try { localStorage.removeItem(LS_WATCHDOG_KEY); } catch (e) {}
    }, delayMs);
  }

  function readPluginWatchdog() {
    try {
      const raw = localStorage.getItem(LS_WATCHDOG_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.id ? parsed : null;
    } catch (e) {
      return null;
    }
  }


  function showToast(text, duration = 2400) {
    if (WM.ui && typeof WM.ui.showToast === 'function') {
      WM.ui.showToast(text, duration);
    } else {
      console.log('[WM.plugins]', text);
    }
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  function sanitizeId(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  function getMap() {
    return mapRef || WM.map || null;
  }

  // =========================================================================
  // ХРАНИЛИЩЕ INDEXEDDB (+ ГАРАНТИРОВАННЫЙ БЭКАП В LOCALSTORAGE)
  // =========================================================================
  function lsReadFallback() {
    try {
      const arr = JSON.parse(localStorage.getItem(LS_FALLBACK_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function lsWriteFallback(list) {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      addPluginLog('warn', 'system', 'db', 'Не удалось сохранить резервную копию в localStorage', e.message);
      return false;
    }
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!window.indexedDB) {
        addPluginLog('warn', 'system', 'db', 'IndexedDB недоступна, используется localStorage');
        return resolve(null);
      }
      let settled = false;
      const finish = (val, reason) => {
        if (settled) return;
        settled = true;
        clearTimeout(tm);
        if (!val && reason) addPluginLog('warn', 'system', 'db', reason);
        if (!val) dbPromise = null;
        resolve(val);
      };
      const tm = setTimeout(() => finish(null, 'Таймаут открытия IndexedDB (>1.5с), переключение на localStorage'), 1500);

      try {
        const req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = (e) => {
          const d = e.target.result;
          if (!d.objectStoreNames.contains(DB_STORE)) {
            d.createObjectStore(DB_STORE, { keyPath: 'id' });
          }
        };
        req.onblocked = () => finish(null, 'IndexedDB заблокирована другой вкладкой (onblocked)');
        req.onsuccess = () => {
          const d = req.result;
          if (!d || !d.objectStoreNames.contains(DB_STORE)) {
            try { d && d.close(); } catch (e) {}
            return finish(null, `В IndexedDB отсутствует store «${DB_STORE}»`);
          }
          d.onversionchange = () => {
            try { d.close(); } catch (e) {}
            dbPromise = null;
          };
          finish(d);
        };
        req.onerror = () => finish(null, `Ошибка открытия IndexedDB: ${req.error?.message || 'unknown'}`);
      } catch (e) {
        finish(null, `Исключение openDb: ${e.message}`);
      }
    });
    return dbPromise;
  }

  async function dbGetAll() {
    const lsItems = lsReadFallback();
    const db = await openDb();
    if (!db) return lsItems;

    const idbItems = await new Promise((resolve) => {
      let settled = false;
      const done = (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(tm);
        resolve(res);
      };
      const tm = setTimeout(() => {
        addPluginLog('warn', 'system', 'db', 'Таймаут чтения IndexedDB');
        done(null);
      }, 1500);

      try {
        const tx = db.transaction(DB_STORE, 'readonly');
        const req = tx.objectStore(DB_STORE).getAll();
        req.onsuccess = () => done(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => done(null);
        tx.onabort = () => done(null);
      } catch (e) {
        addPluginLog('warn', 'system', 'db', 'Ошибка чтения IndexedDB', e.message);
        done(null);
      }
    });

    if (idbItems === null) return lsItems;

    // Объединяем IndexedDB и localStorage по updatedAt, чтобы ничего не терялось
    const merged = new Map();
    for (const item of lsItems) {
      if (item && item.id) merged.set(item.id, item);
    }
    for (const item of idbItems) {
      if (!item || !item.id) continue;
      const prev = merged.get(item.id);
      if (!prev || (item.updatedAt || 0) >= (prev.updatedAt || 0)) {
        merged.set(item.id, item);
      }
    }
    const list = Array.from(merged.values());
    if (list.length > 0 && idbItems.length === 0) {
      addPluginLog('info', 'system', 'db', `Восстановлено из localStorage: ${list.length} плаг.`);
    }
    return list;
  }

  async function dbPut(record) {
    // 1. Синхронный бэкап в localStorage
    const lsArr = lsReadFallback().filter(x => x && x.id !== record.id);
    lsArr.push(record);
    lsWriteFallback(lsArr);

    // 2. Запись в IndexedDB с защитой от зависания
    const db = await openDb();
    if (!db) return;

    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(tm);
        resolve();
      };
      const tm = setTimeout(() => {
        addPluginLog('warn', record.id, 'db', 'Таймаут записи IndexedDB (сохранено в localStorage)');
        done();
      }, 1500);

      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(record);
        tx.oncomplete = done;
        tx.onerror = () => {
          addPluginLog('warn', record.id, 'db', 'Ошибка tx IndexedDB при записи', tx.error?.message || '');
          done();
        };
        tx.onabort = () => {
          addPluginLog('warn', record.id, 'db', 'Транзакция записи IndexedDB прервана');
          done();
        };
      } catch (e) {
        addPluginLog('warn', record.id, 'db', 'Исключение dbPut', e.message);
        done();
      }
    });
  }

  async function dbDelete(id) {
    lsWriteFallback(lsReadFallback().filter(x => x && x.id !== id));

    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(tm);
        resolve();
      };
      const tm = setTimeout(done, 1500);
      try {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = done;
        tx.onerror = done;
        tx.onabort = done;
      } catch (e) {
        done();
      }
    });
  }
  // =========================================================================
  // УМНЫЙ РОУТЕР OVERPASS API И POSTPASS (АКТУАЛЬНЫЕ ЭНДПОИНТЫ 2026)
  // =========================================================================
  const OVERPASS_ENDPOINTS = [
    {
      id: 'vk_maps',
      name: 'VK Maps',
      url: 'https://maps.vk.com/osm/tools/overpass/api/interpreter',
      basePenaltyMs: 0
    },
    {
      id: 'private_coffee',
      name: 'Private.coffee',
      url: 'https://overpass.private.coffee/api/interpreter',
      basePenaltyMs: 150
    },
    {
      id: 'fossgis_de',
      name: 'Overpass.de',
      url: 'https://overpass-api.de/api/interpreter',
      basePenaltyMs: 1200
    }
  ];

  const POSTPASS_ENDPOINTS = [
    {
      id: 'geofabrik_postpass',
      name: 'Geofabrik Postpass',
      url: 'https://postpass.geofabrik.de/api/interpreter'
    }
  ];

  const OSM_HEALTH_SS_KEY = 'wm_osm_endpoint_health_v1';
  const OSM_PROBE_TTL_MS = 10 * 60 * 1000;
  const osmHealthMap = new Map();
  let activeOsmProbePromise = null;
  let lastOsmFullProbeAt = 0;

  (function restoreOsmHealth() {
    try {
      const raw = sessionStorage.getItem(OSM_HEALTH_SS_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw);
      const now = Date.now();
      for (const [id, st] of Object.entries(obj || {})) {
        if (!st) continue;
        const lastTs = Math.max(st.lastOkAt || 0, st.lastFailAt || 0, st.probedAt || 0);
        if ((now - lastTs) <= OSM_PROBE_TTL_MS) osmHealthMap.set(id, st);
      }
    } catch (e) {}
  })();

  function persistOsmHealth() {
    try {
      const out = {};
      for (const [id, st] of osmHealthMap.entries()) out[id] = st;
      sessionStorage.setItem(OSM_HEALTH_SS_KEY, JSON.stringify(out));
    } catch (e) {}
  }

  function getOsmEndpointState(id) {
    let st = osmHealthMap.get(id);
    if (!st) {
      st = {
        ewmaMs: null,
        lastLatencyMs: null,
        lastOkAt: 0,
        lastFailAt: 0,
        failStreak: 0,
        cooldownUntil: 0,
        lastError: '',
        probedAt: 0
      };
      osmHealthMap.set(id, st);
    }
    return st;
  }

  function recordOsmSuccess(id, latencyMs) {
    const st = getOsmEndpointState(id);
    const ms = Math.max(1, Math.round(latencyMs));
    st.ewmaMs = st.ewmaMs == null ? ms : Math.round(st.ewmaMs * 0.65 + ms * 0.35);
    st.lastLatencyMs = ms;
    st.lastOkAt = Date.now();
    st.probedAt = st.lastOkAt;
    st.failStreak = 0;
    st.cooldownUntil = 0;
    st.lastError = '';
    persistOsmHealth();
  }

  function recordOsmFailure(id, errMsg, cooldownMs) {
    const st = getOsmEndpointState(id);
    const now = Date.now();
    st.failStreak = (st.failStreak || 0) + 1;
    st.lastFailAt = now;
    st.probedAt = now;
    st.lastError = String(errMsg || 'Error').slice(0, 180);
    st.cooldownUntil = now + (cooldownMs || 30000) * Math.min(4, st.failStreak);
    persistOsmHealth();
  }

  function calcOverpassCooldown(status, text) {
    const t = String(text || '');
    if (status === 403 || status === 406) return 5 * 60 * 1000;
    const waitMatch = t.match(/in\s+(\d+)\s*seconds?/i);
    if (waitMatch) {
      return Math.max(15000, Math.min(180000, (Number(waitMatch[1]) + 2) * 1000));
    }
    if (status === 429 || /rate_limit|too busy|currently at capacity/i.test(t)) return 45000;
    return 30000;
  }

  function normalizeOverpassUrl(u) {
    const s = String(u || '').trim();
    return /\/api\/?$/i.test(s) ? s.replace(/\/api\/?$/i, '/api/interpreter') : s;
  }

  function rankOverpassEndpoints(customList = null) {
    const list = Array.isArray(customList) && customList.length
      ? customList.map((u, i) => typeof u === 'string'
          ? { id: `custom_${i}`, name: u, url: normalizeOverpassUrl(u), basePenaltyMs: i * 50 }
          : { ...u, url: normalizeOverpassUrl(u.url) })
      : OVERPASS_ENDPOINTS;

    const now = Date.now();
    const ready = [];
    const cooling = [];

    for (const ep of list) {
      const st = getOsmEndpointState(ep.id || ep.url);
      if (st.cooldownUntil > now) {
        cooling.push({ ep, st });
      } else {
        const lat = st.ewmaMs != null ? st.ewmaMs : 600;
        const stale = st.lastOkAt ? Math.min(400, (now - st.lastOkAt) / 1500) : 200;
        const score = lat + (ep.basePenaltyMs || 0) + (st.failStreak || 0) * 1500 + stale;
        ready.push({ ep, st, score });
      }
    }

    ready.sort((a, b) => a.score - b.score);
    cooling.sort((a, b) => a.st.cooldownUntil - b.st.cooldownUntil);
    return [...ready.map(x => x.ep), ...cooling.map(x => x.ep)];
  }

  function getOverpassHealthSnapshot() {
    const now = Date.now();
    return rankOverpassEndpoints().map(ep => {
      const st = getOsmEndpointState(ep.id);
      return {
        id: ep.id,
        name: ep.name,
        url: ep.url,
        ok: st.lastOkAt > 0 && st.cooldownUntil <= now,
        ewmaMs: st.ewmaMs,
        lastLatencyMs: st.lastLatencyMs,
        failStreak: st.failStreak,
        cooldownSec: st.cooldownUntil > now ? Math.ceil((st.cooldownUntil - now) / 1000) : 0,
        lastError: st.lastError
      };
    });
  }

  function raceWithSignal(promise, extSignal) {
    if (!extSignal) return promise;
    if (extSignal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      extSignal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (v) => { extSignal.removeEventListener('abort', onAbort); resolve(v); },
        (e) => { extSignal.removeEventListener('abort', onAbort); reject(e); }
      );
    });
  }

  async function probeSingleOverpass(ep, timeoutMs = 3500) {
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), timeoutMs);
    const t0 = performance.now();
    try {
      const resp = await fetch(ep.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent('[out:json][timeout:3];node(1);out ids;'),
        signal: ctl.signal
      });
      const text = await resp.text();
      if (!resp.ok) {
        const err = new Error(`HTTP ${resp.status}`);
        err._httpStatus = resp.status;
        err._detail = text.slice(0, 200);
        throw err;
      }
      const trimmed = text.trim();
      if (!trimmed || trimmed.startsWith('<')) throw new Error('HTML/XML');
      const data = JSON.parse(trimmed);
      if (data && data.remark && /error|timed out|too busy|rate_limit|capacity/i.test(data.remark)) {
        throw new Error(data.remark);
      }
      const dt = Math.round(performance.now() - t0);
      recordOsmSuccess(ep.id, dt);
      return { id: ep.id, name: ep.name, ok: true, latencyMs: dt };
    } catch (e) {
      const msg = e.name === 'AbortError' ? `Timeout >${timeoutMs}ms` : (e.message || 'Error');
      recordOsmFailure(ep.id, msg, calcOverpassCooldown(e._httpStatus || 0, e._detail || msg));
      return { id: ep.id, name: ep.name, ok: false, error: msg };
    } finally {
      clearTimeout(tm);
    }
  }

  async function probeOverpassEndpoints({ force = false, waitAll = false, signal: extSignal = null } = {}) {
    const now = Date.now();
    if (!force && activeOsmProbePromise) {
      return await raceWithSignal(activeOsmProbePromise, extSignal);
    }
    if (!force && (now - lastOsmFullProbeAt) < OSM_PROBE_TTL_MS && osmHealthMap.size > 0) {
      return getOverpassHealthSnapshot();
    }

    lastOsmFullProbeAt = now;
    const perServerPromises = OVERPASS_ENDPOINTS.map(ep => probeSingleOverpass(ep, 3500));
    const allSettled = Promise.all(perServerPromises).then(() => {
      activeOsmProbePromise = null;
      const snap = getOverpassHealthSnapshot();
      const alive = snap.filter(x => x.ok);
      if (alive.length) {
        addPluginLog('info', 'osm', 'probe', `Живые Overpass: ${alive.map(x => `${x.name} (${x.ewmaMs} мс)`).join(', ')}`);
      } else {
        addPluginLog('warn', 'osm', 'probe', 'Ни один публичный Overpass-сервер не ответил на проверку');
      }
      return snap;
    });

    if (waitAll) {
      activeOsmProbePromise = allSettled;
      return await raceWithSignal(allSettled, extSignal);
    }

    const firstFast = new Promise((resolve) => {
      let settledCount = 0;
      let resolved = false;
      let graceTimer = null;
      perServerPromises.forEach(p => {
        p.then((res) => {
          settledCount++;
          if (res.ok && !resolved && !graceTimer) {
            graceTimer = setTimeout(() => {
              if (!resolved) { resolved = true; resolve(getOverpassHealthSnapshot()); }
            }, 120);
          }
          if (settledCount === perServerPromises.length && !resolved) {
            clearTimeout(graceTimer);
            resolved = true;
            resolve(getOverpassHealthSnapshot());
          }
        });
      });
    });

    activeOsmProbePromise = allSettled;
    return await raceWithSignal(firstFast, extSignal);
  }

  async function fetchPostpass(sql, opts = {}) {
    const extSignal = opts.signal || null;
    const pluginId = opts.pluginId || 'osm';
    const timeoutMs = opts.timeoutMs || 20000;
    const endpoints = Array.isArray(opts.endpoints) && opts.endpoints.length
      ? opts.endpoints
      : (opts.endpoint ? [{ id: 'custom_postpass', name: opts.endpoint, url: opts.endpoint }] : POSTPASS_ENDPOINTS);

    const params = new URLSearchParams();
    params.append('data', String(sql || '').trim());
    if (opts.geojson === false) params.append('options[geojson]', 'false');
    if (opts.collection === false) params.append('options[collection]', 'false');
    const bodyStr = params.toString();

    let lastErr = null;
    for (const ep of endpoints) {
      if (extSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const ctl = new AbortController();
      const onExt = () => ctl.abort();
      if (extSignal) extSignal.addEventListener('abort', onExt, { once: true });
      const tm = setTimeout(() => ctl.abort(), timeoutMs);
      const t0 = performance.now();

      try {
        const resp = await fetch(ep.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'Accept': 'application/json'
          },
          body: bodyStr,
          signal: ctl.signal
        });
        const text = await resp.text();
        if (!resp.ok) {
          let detail = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
          try {
            const j = JSON.parse(text);
            if (j && j.error) detail = j.error;
          } catch (e) {}
          const err = new Error(`Postpass HTTP ${resp.status}${detail ? ': ' + detail : ''}`);
          if (resp.status === 400) err._postpassFatal = true;
          throw err;
        }
        const trimmed = text.trim();
        if (!trimmed || trimmed.startsWith('<')) {
          throw new Error('Postpass вернул HTML/XML вместо JSON');
        }
        const data = JSON.parse(trimmed);
        if (data && data.error) {
          const err = new Error(`Postpass SQL: ${data.error}`);
          err._postpassFatal = true;
          throw err;
        }
        const dt = Math.round(performance.now() - t0);
        recordOsmSuccess(ep.id || ep.url, dt);
        addPluginLog('ok', pluginId, 'postpass', `${ep.name || ep.url} ответил за ${dt} мс`);
        return data;
      } catch (e) {
        if (extSignal?.aborted) throw e;
        const isTimeout = e && e.name === 'AbortError';
        const msg = isTimeout ? `Таймаут >${Math.round(timeoutMs / 1000)}с` : (e.message || String(e));
        if (e._postpassFatal) {
          addPluginLog('err', pluginId, 'postpass', msg);
          throw e;
        }
        recordOsmFailure(ep.id || ep.url, msg, 30000);
        addPluginLog('warn', pluginId, 'postpass', `${ep.name || ep.url}: ${msg}`);
        lastErr = new Error(`${ep.name || ep.url}: ${msg}`);
      } finally {
        clearTimeout(tm);
        if (extSignal) extSignal.removeEventListener('abort', onExt);
      }
    }
    throw lastErr || new Error('Postpass API unavailable');
  }

  async function smartOverpassFetch(query, opts = {}) {
    const extSignal = opts.signal || null;
    const pluginId = opts.pluginId || 'osm';

    // Если вместо Overpass QL напрямую передан SQL-запрос — сразу идём в Postpass
    const queryIsSql = typeof query === 'string' && /^\s*(?:WITH|SELECT)\b/i.test(query);
    if (queryIsSql) {
      const res = await fetchPostpass(query, { ...opts, signal: extSignal, pluginId });
      if (res && typeof res === 'object') res._backend = 'postpass';
      return res;
    }

    const wantsXml = opts.format === 'xml' || /\[\s*out\s*:\s*xml\s*\]/i.test(String(query || ''));
    const needsAttic = /\[(?:adiff|diff|date)\s*:/i.test(String(query || ''));
    const preferPostpass = !wantsXml && !needsAttic && opts.preferPostpass !== false;


    if (preferPostpass && opts.postpassSql) {
      try {
        const res = await fetchPostpass(opts.postpassSql, { ...opts, signal: extSignal, pluginId });
        if (res && typeof res === 'object') res._backend = 'postpass';
        return res;
      } catch (e) {
        if (extSignal?.aborted || e._postpassFatal || !query || !String(query).trim()) throw e;
        addPluginLog('warn', pluginId, 'overpass', `Postpass недоступен (${e.message}), переключение на Overpass…`);
      }
    }

    const now = Date.now();
    const hasFreshStats = OVERPASS_ENDPOINTS.some(ep => {
      const st = osmHealthMap.get(ep.id);
      return st && st.lastOkAt > 0 && (now - st.lastOkAt) < OSM_PROBE_TTL_MS && st.cooldownUntil <= now;
    });

    if (!opts.endpoints && !opts.skipProbe && !hasFreshStats && (now - lastOsmFullProbeAt) > 60000) {
      await probeOverpassEndpoints({ waitAll: false, signal: extSignal });
    }

    const ranked = rankOverpassEndpoints(opts.endpoints);
    const baseTimeoutMs = opts.timeoutMs || 15000;
    const errors = [];

    for (const ep of ranked) {
      if (extSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const st = getOsmEndpointState(ep.id || ep.url);
      const attemptTimeout = st.cooldownUntil > Date.now() ? Math.min(baseTimeoutMs, 5000) : baseTimeoutMs;

      const ctl = new AbortController();
      const onExt = () => ctl.abort();
      if (extSignal) extSignal.addEventListener('abort', onExt, { once: true });
      const tm = setTimeout(() => ctl.abort(), attemptTimeout);
      const t0 = performance.now();

      try {
        const resp = await fetch(ep.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: 'data=' + encodeURIComponent(query),
          signal: ctl.signal
        });
        const text = await resp.text();
        if (!resp.ok) {
          const errMatch = text.match(/<remark[^>]*>([\s\S]*?)<\/remark>/i) || text.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
          const detail = errMatch ? errMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
          const err = new Error(`HTTP ${resp.status}${detail ? ': ' + detail : ''}`);
          err._httpStatus = resp.status;
          err._detail = detail;
          if (
            resp.status === 400 &&
            /parse error|static error|syntax/i.test(detail) &&
            !/attic|history|not available|not supported/i.test(detail)
          ) {
            err._overpassFatal = true;
          }
          throw err;
        }
        const trimmed = text.trim();
        if (!trimmed) {
          throw new Error('Overpass вернул пустой ответ');
        }

        if (wantsXml) {
          if (/^<!doctype\s+html\b|^<html\b/i.test(trimmed) || !/<osm\b/i.test(trimmed)) {
            const m = trimmed.match(/<remark[^>]*>([\s\S]*?)<\/remark>/i) || trimmed.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
            throw new Error(m ? m[1].replace(/<[^>]+>/g, ' ').trim() : 'Overpass вернул HTML вместо XML');
          }
          const remarkMatch = trimmed.match(/<remark[^>]*>([\s\S]*?)<\/remark>/i);
          if (remarkMatch) {
            const r = remarkMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const hasNodes = /<(?:node|way|relation|action)\b/i.test(trimmed);
            if (r && (!hasNodes || /error|timed out|timeout|memory|too busy|rate_limit|capacity|attic/i.test(r))) {
              throw new Error(r);
            }
          }
          const dt = Math.round(performance.now() - t0);
          recordOsmSuccess(ep.id || ep.url, dt);
          addPluginLog('ok', pluginId, 'overpass', `${ep.name || ep.url} (XML) ответил за ${dt} мс`);
          return text;
        }

        if (trimmed.startsWith('<')) {
          const remarkMatch = trimmed.match(/<remark[^>]*>([\s\S]*?)<\/remark>/i);
          throw new Error(remarkMatch ? remarkMatch[1].trim() : 'Overpass вернул XML/HTML вместо JSON');
        }
        const data = JSON.parse(trimmed);
        if (data && typeof data.remark === 'string' && data.remark.trim()) {
          const r = data.remark.trim();
          const hasNoElements = !Array.isArray(data.elements) || data.elements.length === 0;
          const isErrorRemark = /error|timed out|timeout|memory|too busy|rate_limit|capacity/i.test(r);
          if (hasNoElements || isErrorRemark) throw new Error(r);
        }
        const dt = Math.round(performance.now() - t0);
        recordOsmSuccess(ep.id || ep.url, dt);
        addPluginLog('ok', pluginId, 'overpass', `${ep.name || ep.url} ответил за ${dt} мс`);
        return data;
      } catch (e) {
        if (extSignal?.aborted) throw e;
        if (e._overpassFatal) {
          addPluginLog('err', pluginId, 'overpass', `Ошибка запроса QL: ${e.message}`);
          throw e;
        }
        const isTimeout = e && e.name === 'AbortError';
        const msg = isTimeout ? `Таймаут >${Math.round(attemptTimeout / 1000)}с` : (e.message || String(e));
        const cd = calcOverpassCooldown(e._httpStatus || 0, e._detail || msg);
        recordOsmFailure(ep.id || ep.url, msg, cd);
        addPluginLog('warn', pluginId, 'overpass', `${ep.name || ep.url} недоступен (${msg}), пробую следующий…`);
        errors.push(`${ep.name || ep.url}: ${msg}`);
      } finally {
        clearTimeout(tm);
        if (extSignal) extSignal.removeEventListener('abort', onExt);
      }
    }

    if (opts.postpassSql && !preferPostpass) {
      addPluginLog('warn', pluginId, 'overpass', 'Все зеркала Overpass отказали — резервный запрос через Postpass…');
      const res = await fetchPostpass(opts.postpassSql, { ...opts, signal: extSignal, pluginId });
      if (res && typeof res === 'object') res._backend = 'postpass';
      return res;
    }

    throw new Error(`Overpass API недоступен (${errors.join(' | ')})`);
  }
  // =========================================================================
  // ИЗОЛИРОВАННЫЙ SDK ДЛЯ ПЛАГИНОВ (WM.sdk)
  // =========================================================================
  function createScopedSdk(record, disposables, ac, hooks = {}) {
    const pluginId = record.id;
    const pluginName = record.name || pluginId;
    const signal = ac.signal;

    const addDisposable = (fn) => {
      if (typeof fn === 'function') disposables.push(fn);
    };

    let errWindowStart = 0;
    let errWindowCount = 0;
    let lagWindowStart = 0;
    let lagWindowCount = 0;
    let uiCreatedCount = 0;
    let lastToastAt = 0;
    let quarantined = false;

    const quarantinePlugin = (reason) => {
      if (quarantined) return;
      quarantined = true;
      record.lastError = reason;
      addPluginLog('err', pluginId, 'quarantine', reason);
      showToast(`🛡️ Плагин «${pluginName}» остановлен: ${reason}`, 3800);
      Promise.resolve().then(() => disablePlugin(pluginId));
    };

    const reportPluginError = (ctxLabel, err) => {
      if (signal.aborted || quarantined) return;
      const msg = err && err.message ? err.message : String(err);
      addPluginLog('err', pluginId, ctxLabel, msg, err && err.stack ? err.stack : '');
      console.error(`[Plugin:${pluginId}] ${ctxLabel}:`, err);

      const now = Date.now();
      if (now - errWindowStart > 5000) {
        errWindowStart = now;
        errWindowCount = 1;
      } else {
        errWindowCount++;
      }

      if (errWindowCount >= 8) {
        quarantinePlugin(`серия ошибок в ${ctxLabel}: ${msg}`);
      } else {
        showToast(`⚠️ Плагин «${pluginName}»: ${msg}`, 2600);
      }
    };

    const recordLag = (ctxLabel, dtMs) => {
      if (signal.aborted || quarantined || dtMs < 300) return;
      addPluginLog('warn', pluginId, ctxLabel, `Медленный вызов: ${Math.round(dtMs)} мс`);
      if (dtMs >= 2500) {
        quarantinePlugin(`критическое зависание в ${ctxLabel} (${Math.round(dtMs)} мс)`);
        return;
      }
      const now = Date.now();
      if (now - lagWindowStart > 10000) {
        lagWindowStart = now;
        lagWindowCount = 1;
      } else {
        lagWindowCount++;
      }
      if (lagWindowCount >= 5) {
        quarantinePlugin(`регулярное торможение интерфейса в ${ctxLabel}`);
      }
    };

    const runSafely = (ctxLabel, fn, ...args) => {
      if (signal.aborted || quarantined || typeof fn !== 'function') return undefined;
      const t0 = performance.now();
      let res;
      try {
        res = fn(...args);
      } catch (err) {
        reportPluginError(ctxLabel, err);
        return undefined;
      } finally {
        recordLag(ctxLabel, performance.now() - t0);
      }
      if (res && typeof res.then === 'function') {
        return res.catch((err) => {
          if (!signal.aborted && !quarantined) {
            reportPluginError(ctxLabel, err);
          }
          return undefined;
        });
      }
      return res;
    };

    const runAction = (ctxLabel, fn, ...args) => {
      if (signal.aborted || quarantined) return undefined;
      setPluginWatchdog(pluginId, pluginName, ctxLabel);
      try {
        return runSafely(ctxLabel, fn, ...args);
      } finally {
        scheduleClearPluginWatchdog(800);
      }
    };
    hooks.runAction = runAction;

    

    const storagePrefix = `${LS_STORAGE_PREFIX}${pluginId}__`;

    // --- 1. Карта и выбор точек ---
    const mapApi = {
      get: () => getMap(),
      getCenter() {
        const m = getMap();
        if (!m) return { lat: 0, lng: 0 };
        const c = m.getCenter();
        return { lat: c.lat, lng: c.lng };
      },
      getZoom() {
        const m = getMap();
        return m ? m.getZoom() : 13;
      },
      getBounds() {
        const m = getMap();
        if (!m) return null;
        const b = m.getBounds();
        return {
          north: b.getNorth(),
          south: b.getSouth(),
          east: b.getEast(),
          west: b.getWest(),
          leafletBounds: b
        };
      },
      flyTo(lat, lng, zoom) {
        const m = getMap();
        if (!m) return;
        m.flyTo([lat, lng], zoom != null ? zoom : Math.max(m.getZoom(), 14), { animate: true });
      },
      panTo(lat, lng) {
        const m = getMap();
        if (m) m.panTo([lat, lng], { animate: true });
      },
      distance(p1, p2) {
        if (!window.L) return 0;
        const a = Array.isArray(p1) ? L.latLng(p1[0], p1[1]) : L.latLng(p1.lat, p1.lng);
        const b = Array.isArray(p2) ? L.latLng(p2[0], p2[1]) : L.latLng(p2.lat, p2.lng);
        return a.distanceTo(b);
      },
      createPane(name, zIndex = 440, opts = {}) {
        const m = getMap();
        if (!m) return null;
        const safeZ = Math.max(200, Math.min(500, Number(zIndex) || 440));
        const paneId = `wm-plg-${pluginId}-${sanitizeId(name) || 'pane'}`;
        let pane = m.getPane(paneId);
        if (!pane) {
          pane = m.createPane(paneId);
          pane.style.zIndex = String(safeZ);
          if (opts.pointerEvents) pane.style.pointerEvents = opts.pointerEvents;
          addDisposable(() => {
            try {
              if (pane && pane.parentNode) pane.parentNode.removeChild(pane);
              if (m._panes && m._panes[paneId]) delete m._panes[paneId];
              if (m._paneRenderers && m._paneRenderers[paneId]) delete m._paneRenderers[paneId];
            } catch (e) {}
          });
        }
        return paneId;
      },
      on(eventName, handler) {
        const m = getMap();
        if (!m || typeof handler !== 'function') return () => {};
        const wrapped = (ev) => {
          if (signal.aborted) return;
          runSafely(`on(${eventName})`, handler, ev);
        };
        m.on(eventName, wrapped);
        const off = () => { try { m.off(eventName, wrapped); } catch (e) {} };
        addDisposable(off);
        return off;
      },
      pickPoint(opts = {}) {
        const m = getMap();
        if (!m) return Promise.resolve(null);
        if (typeof activePickCancel === 'function') activePickCancel(true);

        if (WM.quickMeasure && typeof WM.quickMeasure.isActive === 'function' && WM.quickMeasure.isActive()) {
          if (typeof WM.quickMeasure.closeTool === 'function') WM.quickMeasure.closeTool();
        }
        if (WM.mapCircles) {
          const isCirclesActive =
            (typeof WM.mapCircles.isActive === 'function' && WM.mapCircles.isActive()) ||
            (typeof WM.mapCircles.isEnabled === 'function' && WM.mapCircles.isEnabled()) ||
            (typeof WM.mapCircles.isPicking === 'function' && WM.mapCircles.isPicking()) ||
            (typeof WM.mapCircles.isOpen === 'function' && WM.mapCircles.isOpen());
          if (isCirclesActive) {
            if (typeof WM.mapCircles.closeTool === 'function') WM.mapCircles.closeTool();
            else if (typeof WM.mapCircles.close === 'function') WM.mapCircles.close();
            else if (typeof WM.mapCircles.disable === 'function') WM.mapCircles.disable();
            else if (typeof WM.mapCircles.cancel === 'function') WM.mapCircles.cancel();
          }
        }
        if (WM.polygons && typeof WM.polygons.isFreehandActive === 'function' && WM.polygons.isFreehandActive()) {
          if (typeof WM.polygons.setDrawMode === 'function') WM.polygons.setDrawMode('clicks');
        }

        return new Promise((resolve) => {
          let settled = false;
          const bar = document.createElement('div');
          bar.className = 'wm-plg-pick-hud';
          bar.innerHTML = `
            <div class="wm-plg-pick-info">
              <b>${escapeHtml(opts.title || `${record.icon || '🎯'} ${pluginName}`)}</b>
              <span>${escapeHtml(opts.prompt || 'Кликните по карте или наведите перекрестие')}</span>
            </div>
            <div class="wm-plg-pick-acts">
              <button type="button" class="btn btn-primary wm-plg-pick-center" style="font-size:11.5px; padding:5px 10px;">🎯 Центр</button>
              <button type="button" class="btn btn-secondary wm-plg-pick-cancel" style="font-size:11.5px; padding:5px 10px;">✕</button>
            </div>
          `;
          document.body.appendChild(bar);
          if (window.L) {
            L.DomEvent.disableClickPropagation(bar);
            L.DomEvent.disableScrollPropagation(bar);
          }

          if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('plgPick');

          const prevCursor = m.getContainer().style.cursor;
          m.getContainer().style.cursor = 'crosshair';

          const cleanup = (result, syncHistory = true) => {
            if (settled) return;
            settled = true;
            m.off('click', onMapClick);
            signal.removeEventListener('abort', onAbort);
            m.getContainer().style.cursor = prevCursor;
            if (bar.parentNode) bar.parentNode.removeChild(bar);
            if (activePickCancel === cancelFn) activePickCancel = null;
            if (activePickResolve === resolveFn) activePickResolve = null;
            if (result) lastPickResolvedAt = Date.now();
            if (syncHistory && WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState('plgPick');
            resolve(result);
          };

          const cancelFn = (syncHistory = true) => cleanup(null, syncHistory);
          const resolveFn = (latlng) => cleanup(latlng ? { lat: latlng.lat, lng: latlng.lng } : null, true);
          const onAbort = () => cleanup(null, true);
          const onMapClick = (e) => {
            if (e && e.latlng) cleanup({ lat: e.latlng.lat, lng: e.latlng.lng }, true);
          };

          activePickCancel = cancelFn;
          activePickResolve = resolveFn;
          signal.addEventListener('abort', onAbort, { once: true });
          if (!WM.picker) m.on('click', onMapClick);

          bar.querySelector('.wm-plg-pick-center').onclick = () => {
            const c = m.getCenter();
            cleanup({ lat: c.lat, lng: c.lng }, true);
          };
          bar.querySelector('.wm-plg-pick-cancel').onclick = () => cleanup(null, true);
          addDisposable(() => cancelFn(true));
        });
      }
    };

    // --- 2. Слои карты ---
    const layersApi = {
      _registerOverlay(layer, opts = {}) {
        if (!layer) return;
        if (!registeredExportLayers.has(layer)) {
          registeredExportLayers.set(layer, {
            pluginId,
            pluginName,
            name: opts.overlayName || pluginName,
            kind: 'layer',
            renderFn: null,
            options: layer.options || {},
            order: ++exportLayerSeq
          });
        }
        const overlayName = opts.overlayName || (opts.inLayersControl ? `${record.icon || '🧩'} ${pluginName}` : null);
        if (!overlayName) return;
        registeredOverlays.set(layer, { pluginId, name: overlayName });
        const isPluginsHidden = !!(WM.getLayersPanelVis && WM.getLayersPanelVis().plugins === false);
        if (!isPluginsHidden && WM.layersControl && typeof WM.layersControl.addOverlay === 'function') {
          const exists = Array.isArray(WM.layersControl._layers) && WM.layersControl._layers.some(e => e.layer === layer);
          if (!exists) {
            try { WM.layersControl.addOverlay(layer, overlayName); } catch (e) {}
          }
        }
        addDisposable(() => layersApi.remove(layer));
      },
      add(layer, opts = {}) {
        const m = getMap();
        if (!m || !layer) return layer;
        const isPluginsHidden = !!(
          (opts.overlayName || opts.inLayersControl) &&
          WM.getLayersPanelVis &&
          WM.getLayersPanelVis().plugins === false
        );
        if (!isPluginsHidden && !m.hasLayer(layer)) layer.addTo(m);
        layersApi._registerOverlay(layer, opts);
        addDisposable(() => layersApi.remove(layer));
        return layer;
      },
      remove(layer) {
        const m = getMap();
        if (!layer) return;
        registeredExportLayers.delete(layer);
        if (registeredOverlays.has(layer)) {
          registeredOverlays.delete(layer);
          if (WM.layersControl && typeof WM.layersControl.removeLayer === 'function') {
            try { WM.layersControl.removeLayer(layer); } catch (e) {}
          }
        }
        if (m && m.hasLayer(layer)) {
          try { m.removeLayer(layer); } catch (e) {}
        }
      },
      createLayerGroup(opts = {}) {
        if (!window.L) return null;
        const grp = L.layerGroup();
        addDisposable(() => layersApi.remove(grp));
        if (opts.autoAdd === false) {
          layersApi._registerOverlay(grp, opts);
          return grp;
        }
        return layersApi.add(grp, opts);
      },
      createCanvasGrid(renderFn, options = {}) {
        const m = getMap();
        if (!window.L || !m || typeof renderFn !== 'function') return null;

        const GridCls = L.GridLayer.extend({
          createTile(coords, done) {
            const tile = document.createElement('canvas');
            const tileSize = this.getTileSize();
            const dpr = options.dpr ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
            tile.width = Math.round(tileSize.x * dpr);
            tile.height = Math.round(tileSize.y * dpr);

            const tileAc = new AbortController();
            let tileDone = false;
            let tileTm = null;
            const finishTile = () => {
              if (tileDone) return;
              tileDone = true;
              clearTimeout(tileTm);
              signal.removeEventListener('abort', abortTile);
              done(null, tile);
            };
            const abortTile = () => {
              tileAc.abort();
              finishTile();
            };
            signal.addEventListener('abort', abortTile, { once: true });
            tileTm = setTimeout(abortTile, 12000);

            tile._plgCleanup = () => {
              tile._plgRemoved = true;
              abortTile();
              tile.width = 0;
              tile.height = 0;
            };

            const ctx = tile.getContext('2d');
            if (dpr !== 1) ctx.scale(dpr, dpr);

            const nwPt = coords.scaleBy(tileSize);
            const sePt = nwPt.add(tileSize);
            const nw = m.unproject(nwPt, coords.z);
            const se = m.unproject(sePt, coords.z);
            const center = m.unproject(nwPt.add([tileSize.x * 0.5, tileSize.y * 0.5]), coords.z);
            const bounds = L.latLngBounds(se, nw);

            Promise.resolve()
              .then(() => {
                if (signal.aborted || quarantined || tile._plgRemoved) return;
                const t0 = performance.now();
                const out = renderFn(ctx, coords, {
                  size: tileSize.x,
                  width: tileSize.x,
                  height: tileSize.y,
                  nw: { lat: nw.lat, lng: nw.lng },
                  se: { lat: se.lat, lng: se.lng },
                  center: { lat: center.lat, lng: center.lng },
                  bounds,
                  signal: tileAc.signal
                });
                recordLag('CanvasGrid', performance.now() - t0);
                return out;
              })
              .catch((err) => {
                if (!signal.aborted && !tile._plgRemoved) {
                  reportPluginError('CanvasGrid', err);
                }
              })
              .finally(finishTile);

            return tile;
          },
          _removeTile(key) {
            const t = this._tiles[key]?.el;
            if (t && t._plgCleanup) t._plgCleanup();
            L.GridLayer.prototype._removeTile.call(this, key);
          }
        });

        const layerOpts = {
          minZoom: Math.max(0, Number(options.minZoom ?? 6)),
          maxZoom: Math.min(21, Number(options.maxZoom ?? 20)),
          maxNativeZoom: Math.max(0, Math.min(19, Number(options.maxNativeZoom ?? 16))),
          opacity: Math.max(0, Math.min(1, Number(options.opacity ?? 0.8))),
          updateWhenIdle: options.updateWhenIdle !== false,
          updateWhenZooming: false,
          keepBuffer: Math.max(0, Math.min(2, Number(options.keepBuffer ?? 1))),
          pane: options.pane || 'overlayPane',
          bounds: options.bounds || L.latLngBounds([-85.05112878, -180], [85.05112878, 180])
        };

        const layer = new GridCls(layerOpts);
        if (options.autoAdd !== false) {
          layersApi.add(layer, {
            overlayName: options.overlayName,
            inLayersControl: options.inLayersControl
          });
        } else if (options.overlayName || options.inLayersControl) {
          layersApi._registerOverlay(layer, {
            overlayName: options.overlayName,
            inLayersControl: options.inLayersControl
          });
        }
        registeredExportLayers.set(layer, {
          pluginId,
          pluginName,
          name: options.overlayName || pluginName,
          kind: 'grid',
          renderFn,
          options: layerOpts,
          order: ++exportLayerSeq
        });
        return layer;
      }
    };

    const toBoundsNSEW = (target) => {
      const m = getMap();
      if (target && typeof target.lat === 'number' && typeof (target.lng ?? target.lon) === 'number') {
        const lat = Number(target.lat);
        const lng = Number(target.lng !== undefined ? target.lng : target.lon);
        const rM = Math.max(200, Number(target.radiusM) || 2000);
        const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
        const dLat = rM / 111195.0;
        const dLng = rM / (111195.0 * cosLat);
        return {
          north: Math.min(85, lat + dLat),
          south: Math.max(-85, lat - dLat),
          east: lng + dLng,
          west: lng - dLng
        };
      }
      if (target && target.leafletBounds && typeof target.leafletBounds.getNorth === 'function') {
        const lb = target.leafletBounds;
        return { north: lb.getNorth(), south: lb.getSouth(), east: lb.getEast(), west: lb.getWest() };
      }
      if (target && typeof target.getNorth === 'function') {
        return { north: target.getNorth(), south: target.getSouth(), east: target.getEast(), west: target.getWest() };
      }
      if (target && target.north !== undefined && target.south !== undefined && target.east !== undefined && target.west !== undefined) {
        return { north: Number(target.north), south: Number(target.south), east: Number(target.east), west: Number(target.west) };
      }
      if (target && target.n !== undefined && target.s !== undefined && target.e !== undefined && target.w !== undefined) {
        return { north: Number(target.n), south: Number(target.s), east: Number(target.e), west: Number(target.w) };
      }
      if (!m) return null;
      const mb = m.getBounds();
      return { north: mb.getNorth(), south: mb.getSouth(), east: mb.getEast(), west: mb.getWest() };
    };

    // --- 3. Рельеф DEM ---
    const demApi = {
      isAvailable: () => !!(WM.demRelief && typeof WM.demRelief.getElevation === 'function'),
      isActive: () => !!(WM.demRelief && typeof WM.demRelief.isActive === 'function' && WM.demRelief.isActive()),
      getConfig() {
        return (WM.demRelief && typeof WM.demRelief.getConfig === 'function')
          ? WM.demRelief.getConfig()
          : null;
      },
      getHealth() {
        return (WM.demRelief && typeof WM.demRelief.getHealth === 'function')
          ? WM.demRelief.getHealth()
          : null;
      },
      getSources() {
        return (WM.demRelief && typeof WM.demRelief.getSources === 'function')
          ? WM.demRelief.getSources()
          : null;
      },
      getActiveSourceInfo(src) {
        return (WM.demRelief && typeof WM.demRelief.getActiveSourceInfo === 'function')
          ? WM.demRelief.getActiveSourceInfo(src)
          : null;
      },
      onChange(handler) {
        if (typeof handler !== 'function') return () => {};
        let active = true;
        const wrapped = (ev) => {
          if (!active || signal.aborted) return;
          runSafely('dem.onChange', handler, ev.detail || {});
        };
        window.addEventListener('wm:dem-change', wrapped);
        const off = () => {
          if (!active) return;
          active = false;
          window.removeEventListener('wm:dem-change', wrapped);
        };
        addDisposable(off);
        return off;
      },
      getElevation(lat, lng) {
        if (!WM.demRelief || typeof WM.demRelief.getElevation !== 'function') return null;
        return WM.demRelief.getElevation(lat, lng);
      },
      getStats() {
        return (WM.demRelief && WM.demRelief.getElevationStats)
          ? WM.demRelief.getElevationStats()
          : { minH: 0, maxH: 500, span: 500 };
      },
      sampleProfile(points, opts = {}) {
        if (!WM.demRelief || typeof WM.demRelief.sampleProfile !== 'function') return null;
        return WM.demRelief.sampleProfile(points, opts);
      },
      sampleTileGrid(z, x, y, step = 4, gridN = null, pad = 0) {
        if (!WM.demRelief || typeof WM.demRelief.sampleTileGrid !== 'function') return null;
        const gStep = Math.max(1, Number(step) || 4);
        const gN = gridN != null ? Math.max(1, Number(gridN)) : Math.max(1, Math.round(256 / gStep));
        const padN = Math.max(0, Number(pad) || 0);
        return WM.demRelief.sampleTileGrid(Math.round(z), Math.floor(x), Math.floor(y), gStep, gN, padN);
      },
      getTileHeightsSync(z, x, y, source = null) {
        if (!WM.tileHub || typeof WM.tileHub.getDemTile !== 'function') return null;
        if (typeof WM.tileHub.touchHeightsUsage === 'function') WM.tileHub.touchHeightsUsage();
        const src = source || (WM.demRelief && WM.demRelief.getConfig ? WM.demRelief.getConfig().demSource : 'fabdem') || 'fabdem';
        const zi = Math.round(z);
        const n = 1 << zi;
        const yi = Math.floor(y);
        if (yi < 0 || yi >= n) return null;
        const xi = ((Math.floor(x) % n) + n) % n;
        const rec = WM.tileHub.getDemTile(src, zi, xi, yi);
        if (!rec) return null;
        return {
          heights: rec.h || null,
          size: rec.S || 256,
          state: rec.state || 'ok',
          z: zi,
          x: xi,
          y: yi,
          source: src
        };
      },
      async getTileHeights(z, x, y, opts = {}) {
        if (!WM.tileHub || typeof WM.tileHub.ensureDemTile !== 'function' || signal.aborted) return null;
        const isStr = typeof opts === 'string';
        const src = (isStr ? opts : opts.source) || (WM.demRelief && WM.demRelief.getConfig ? WM.demRelief.getConfig().demSource : 'fabdem') || 'fabdem';
        const extSig = (!isStr && opts && opts.signal) ? opts.signal : null;
        if (extSig && extSig.aborted) return null;

        const zi = Math.round(z);
        const n = 1 << zi;
        const yi = Math.floor(y);
        if (yi < 0 || yi >= n) return null;
        const xi = ((Math.floor(x) % n) + n) % n;

        let ctl = null;
        let onAbort = null;
        let effSig = signal;
        if (extSig) {
          ctl = new AbortController();
          onAbort = () => ctl.abort();
          signal.addEventListener('abort', onAbort, { once: true });
          extSig.addEventListener('abort', onAbort, { once: true });
          effSig = ctl.signal;
        }
        try {
          const rec = await WM.tileHub.ensureDemTile(src, zi, xi, yi, { signal: effSig });
          if (!rec || effSig.aborted) return null;
          return {
            heights: rec.h || null,
            size: rec.S || 256,
            state: rec.state || 'ok',
            z: zi,
            x: xi,
            y: yi,
            source: src
          };
        } finally {
          if (onAbort) {
            signal.removeEventListener('abort', onAbort);
            extSig.removeEventListener('abort', onAbort);
          }
        }
      },
      getSlopeAspect(lat, lng, stepMeters = 25) {
        const hC = demApi.getElevation(lat, lng);
        if (hC === null || !isFinite(hC)) return null;
        const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
        const dLat = stepMeters / 111195.0;
        const dLng = stepMeters / (111195.0 * cosLat);
        const hE = demApi.getElevation(lat, lng + dLng);
        const hW = demApi.getElevation(lat, lng - dLng);
        const hN = demApi.getElevation(lat + dLat, lng);
        const hS = demApi.getElevation(lat - dLat, lng);
        const vE = (hE !== null && isFinite(hE)) ? hE : hC;
        const vW = (hW !== null && isFinite(hW)) ? hW : hC;
        const vN = (hN !== null && isFinite(hN)) ? hN : hC;
        const vS = (hS !== null && isFinite(hS)) ? hS : hC;
        const spanX = ((hE !== null ? 1 : 0) + (hW !== null ? 1 : 0)) * stepMeters || stepMeters;
        const spanY = ((hN !== null ? 1 : 0) + (hS !== null ? 1 : 0)) * stepMeters || stepMeters;
        const dzdx = (vE - vW) / spanX;
        const dzdy = (vN - vS) / spanY;
        const tanSlope = Math.hypot(dzdx, dzdy);
        const slopeDeg = Math.atan(tanSlope) * (180 / Math.PI);
        const slopePct = tanSlope * 100;
        const aspectDeg = ((Math.atan2(-dzdx, -dzdy) * 180 / Math.PI) + 360) % 360;
        return { elev: hC, slopeDeg, slopePct, aspectDeg };
      },
      async ensureArea(target, opts = {}) {
        const m = getMap();
        if (!m || !WM.demRelief || typeof WM.demRelief.loadDemTileWithFallback !== 'function') {
          return { loaded: 0, failed: 0, zoom: 12 };
        }
        if (WM.tileHub && typeof WM.tileHub.touchHeightsUsage === 'function') {
          WM.tileHub.touchHeightsUsage();
        }
        const b = toBoundsNSEW(target);
        if (!b) return { loaded: 0, failed: 0, zoom: 12 };

        let z = Math.min(15, Math.max(5, Math.round(opts.zoom != null ? opts.zoom : m.getZoom())));
        const maxTiles = Math.min(49, opts.maxTiles || 25);
        const mercY = (lat) => {
          const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180);
          return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
        };

        let coords = [];
        while (z >= 5) {
          const n = 1 << z;
          const x0 = Math.floor(((b.west + 180) / 360) * n);
          const x1 = Math.floor(((b.east + 180) / 360) * n);
          const y0 = Math.max(0, Math.floor(mercY(b.north) * n));
          const y1 = Math.min(n - 1, Math.floor(mercY(b.south) * n));
          const cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
          if (cnt <= maxTiles || z === 5) {
            coords = [];
            for (let ty = y0; ty <= y1; ty++) {
              for (let tx = x0; tx <= x1; tx++) {
                coords.push({ z, x: ((tx % n) + n) % n, y: ty });
              }
            }
            break;
          }
          z--;
        }

        let done = 0, loaded = 0, failed = 0;
        const total = coords.length;
        const loader = opts.padded && WM.demRelief.loadPaddedDemTile
          ? (c) => WM.demRelief.loadPaddedDemTile(c, { isCancelled: () => signal.aborted })
          : (c) => WM.demRelief.loadDemTileWithFallback(c);

        let idx = 0;
        const concurrency = 6;
        const worker = async () => {
          while (idx < coords.length) {
            if (signal.aborted) return;
            const c = coords[idx++];
            try {
              const img = await loader(c);
              if (img && !img._isEmptyFallback) loaded++;
              else failed++;
            } catch (e) {
              failed++;
            }
            done++;
            if (typeof opts.onProgress === 'function' && !signal.aborted) {
              opts.onProgress(done, total);
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(concurrency, coords.length) }, worker));
        return { loaded, failed, zoom: z, total };
      }
    };

    // --- 4. Маска воды (ESA 10m) ---
    const toWaterLatLng = (latOrPt, lng) => {
      if (typeof latOrPt === 'number' && typeof lng === 'number') {
        return (isFinite(latOrPt) && isFinite(lng)) ? { lat: latOrPt, lng } : null;
      }
      if (Array.isArray(latOrPt) && latOrPt.length >= 2) {
        const la = Number(latOrPt[0]);
        const ln = Number(latOrPt[1]);
        return (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
      }
      if (latOrPt && typeof latOrPt === 'object') {
        const la = Number(latOrPt.lat);
        const ln = Number(latOrPt.lng !== undefined ? latOrPt.lng : latOrPt.lon);
        return (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
      }
      return null;
    };

    const waterApi = {
      isHydroAvailable: () => !!WM.water,
      getWaterAtSync(lat, lng) {
        if (!WM.demRelief || typeof WM.demRelief.getWaterAtSync !== 'function') return null;
        return WM.demRelief.getWaterAtSync(lat, lng);
      },
      async fetchTile(z, x, y) {
        if (!WM.demRelief || typeof WM.demRelief.fetchWaterMaskTile !== 'function') return null;
        if (signal.aborted) return null;
        const res = await WM.demRelief.fetchWaterMaskTile({ z, x, y });
        if (!res || res._isEmpty404) return null;
        const raw = res.data ? res.data : res;
        return raw instanceof Uint8Array ? raw : null;
      },
      async getFloodForecast(latOrPt, lng) {
        if (signal.aborted || !WM.water || typeof WM.water.fetchGloFas !== 'function') return null;
        const pt = toWaterLatLng(latOrPt, lng);
        return pt ? await WM.water.fetchGloFas(pt.lat, pt.lng, signal) : null;
      },
      async getHydroWeather(latOrPt, lng) {
        if (signal.aborted || !WM.water || typeof WM.water.fetchWeather !== 'function') return null;
        const pt = toWaterLatLng(latOrPt, lng);
        return pt ? await WM.water.fetchWeather(pt.lat, pt.lng, signal) : null;
      },
      async getOsmHydro(latOrPt, lng) {
        if (signal.aborted || !WM.water || typeof WM.water.fetchOsm !== 'function') return null;
        const pt = toWaterLatLng(latOrPt, lng);
        return pt ? await WM.water.fetchOsm(pt.lat, pt.lng, signal) : null;
      },
      analyze(ctx) {
        if (!WM.water || typeof WM.water.analyze !== 'function') return null;
        return WM.water.analyze(ctx);
      },
      async analyzeAt(latOrPt, lngOrOpts, optsArg) {
        if (signal.aborted || !WM.water || typeof WM.water.analyzeAt !== 'function') return null;
        let pt, opts;
        if (typeof latOrPt === 'number' && typeof lngOrOpts === 'number') {
          pt = { lat: latOrPt, lng: lngOrOpts };
          opts = (optsArg && typeof optsArg === 'object') ? { ...optsArg } : {};
        } else {
          pt = toWaterLatLng(latOrPt);
          opts = (lngOrOpts && typeof lngOrOpts === 'object') ? { ...lngOrOpts } : {};
        }
        if (!pt || !isFinite(pt.lat) || !isFinite(pt.lng)) return null;

        let effSig = signal;
        let ctl = null;
        let onAbort = null;
        if (opts.signal) {
          if (opts.signal.aborted) return null;
          ctl = new AbortController();
          onAbort = () => ctl.abort();
          signal.addEventListener('abort', onAbort, { once: true });
          opts.signal.addEventListener('abort', onAbort, { once: true });
          effSig = ctl.signal;
        }
        try {
          return await WM.water.analyzeAt(pt.lat, pt.lng, { ...opts, signal: effSig });
        } finally {
          if (onAbort) {
            signal.removeEventListener('abort', onAbort);
            opts.signal.removeEventListener('abort', onAbort);
          }
        }
      },
      openDiagnosis(lat, lng) {
        if (WM.water && typeof WM.water.runDiagnosisForCoords === 'function') {
          WM.water.runDiagnosisForCoords(lat, lng);
        }
      },
      openPlaceInsight(lat, lng) {
        if (WM.placeInsight && typeof WM.placeInsight.runForCoords === 'function') {
          WM.placeInsight.runForCoords(lat, lng);
        }
      },
      async ensureArea(bounds, zoom) {
        const m = getMap();
        if (!m || !WM.demRelief || typeof WM.demRelief.fetchWaterMaskTile !== 'function') return 0;
        const b = toBoundsNSEW(bounds);
        if (!b) return 0;
        let z = Math.min(14, Math.max(8, Math.round(zoom != null ? zoom : m.getZoom())));
        const mercY = (lat) => {
          const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180);
          return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
        };
        let coords = [];
        while (z >= 8) {
          const n = 1 << z;
          const x0 = Math.floor(((b.west + 180) / 360) * n);
          const x1 = Math.floor(((b.east + 180) / 360) * n);
          const y0 = Math.max(0, Math.floor(mercY(b.north) * n));
          const y1 = Math.min(n - 1, Math.floor(mercY(b.south) * n));
          if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 25 || z === 8) {
            for (let ty = y0; ty <= y1; ty++) {
              for (let tx = x0; tx <= x1; tx++) {
                coords.push({ z, x: ((tx % n) + n) % n, y: ty });
              }
            }
            break;
          }
          z--;
        }
        let ok = 0;
        await Promise.all(coords.map(c =>
          signal.aborted ? null : WM.demRelief.fetchWaterMaskTile(c).then(res => { if (res) ok++; }).catch(() => {})
        ));
        return ok;
      }
    };

    // --- 5. Растительность и лес ---
    const canopyApi = {
      isAvailable: () => !!WM.canopy,
      getVersion() {
        return (WM.canopy && typeof WM.canopy.getVersion === 'function')
          ? WM.canopy.getVersion()
          : 'v1';
      },
      getSettings() {
        return (WM.canopy && typeof WM.canopy.getSettings === 'function')
          ? WM.canopy.getSettings()
          : null;
      },
      getNetworkDiagnostics() {
        return (WM.canopy && typeof WM.canopy.getNetworkDiagnostics === 'function')
          ? WM.canopy.getNetworkDiagnostics()
          : null;
      },
      onVersionChange(handler) {
        if (typeof handler !== 'function') return () => {};
        let active = true;
        const wrapped = (ev) => {
          if (!active || signal.aborted) return;
          runSafely('canopy.onVersionChange', handler, ev.detail || { version: canopyApi.getVersion() });
        };
        window.addEventListener('wm:canopy-version-change', wrapped);
        const off = () => {
          if (!active) return;
          active = false;
          window.removeEventListener('wm:canopy-version-change', wrapped);
        };
        addDisposable(off);
        return off;
      },
      getHeightAt(lat, lng) {
        return (WM.canopy && typeof WM.canopy.getHeightAt === 'function')
          ? (WM.canopy.getHeightAt(lat, lng) || 0)
          : 0;
      },
      getHeightAtNorm(xn, yn) {
        return (WM.canopy && typeof WM.canopy.getHeightAtNorm === 'function')
          ? (WM.canopy.getHeightAtNorm(xn, yn) || 0)
          : 0;
      },
      getHeightTileSync(z, x, y, opts = {}) {
        const ver = (opts && (opts.source === 'v1' || opts.source === 'v2')) ? opts.source : canopyApi.getVersion();
        if (ver !== 'v2' || !WM.canopyV2 || typeof WM.canopyV2.getMetersTileSync !== 'function') return null;
        const zi = Math.round(Number(z));
        const xi = Math.floor(Number(x));
        const yi = Math.floor(Number(y));
        if (!Number.isFinite(zi) || !Number.isFinite(xi) || !Number.isFinite(yi) || zi < 0 || zi > 22) return null;
        const raw = WM.canopyV2.getMetersTileSync(zi, xi, yi);
        if (!raw) return null;
        if (raw.length === 0) return (opts && opts.returnEmpty) ? new Uint8Array(65536) : null;
        return new Uint8Array(raw);
      },
      async fetchHeightTile(z, x, y, opts = {}) {
        if (signal.aborted) return null;
        const zi = Math.round(Number(z));
        const xi = Math.floor(Number(x));
        const yi = Math.floor(Number(y));
        if (!Number.isFinite(zi) || !Number.isFinite(xi) || !Number.isFinite(yi) || zi < 0 || zi > 22) return null;
        const n = 1 << zi;
        if (yi < 0 || yi >= n) return null;
        const wx = ((xi % n) + n) % n;

        const extSig = (opts && opts.signal) ? opts.signal : null;
        if (extSig && extSig.aborted) return null;

        let effSig = signal;
        let ctl = null;
        let onAbort = null;
        if (extSig) {
          ctl = new AbortController();
          onAbort = () => ctl.abort();
          signal.addEventListener('abort', onAbort, { once: true });
          extSig.addEventListener('abort', onAbort, { once: true });
          effSig = ctl.signal;
        }

        try {
          const ver = (opts && (opts.source === 'v1' || opts.source === 'v2')) ? opts.source : canopyApi.getVersion();
          if (ver === 'v2' && WM.canopyV2 && typeof WM.canopyV2.fetchMetersTile === 'function') {
            const raw = await WM.canopyV2.fetchMetersTile(zi, wx, yi, effSig);
            if (effSig.aborted || raw === null) return null;
            if (raw.length === 0) return (opts && opts.returnEmpty) ? new Uint8Array(65536) : null;
            return new Uint8Array(raw);
          }

          if (!WM.canopy || typeof WM.canopy.ensureTileDataAsync !== 'function' || typeof WM.canopy.getHeightAtNorm !== 'function') {
            return null;
          }
          const timeoutMs = (opts && Number(opts.timeoutMs)) || 3500;
          const ok = await WM.canopy.ensureTileDataAsync(zi, wx, yi, effSig, timeoutMs);
          if (!ok || effSig.aborted) return null;

          const out = new Uint8Array(65536);
          let hasTrees = false;
          for (let py = 0; py < 256; py++) {
            const yn = (yi + (py + 0.5) / 256) / n;
            const row = py * 256;
            for (let px = 0; px < 256; px++) {
              const xn = (wx + (px + 0.5) / 256) / n;
              const h = WM.canopy.getHeightAtNorm(xn, yn) || 0;
              if (h > 0) {
                out[row + px] = Math.min(254, Math.round(h));
                hasTrees = true;
              }
            }
          }
          if (!hasTrees && !(opts && opts.returnEmpty)) return null;
          return out;
        } catch (err) {
          if (err && err.name === 'AbortError') return null;
          throw err;
        } finally {
          if (onAbort) {
            signal.removeEventListener('abort', onAbort);
            extSig.removeEventListener('abort', onAbort);
          }
        }
      },
      async ensureTileDataAsync(z, x, y, timeoutOrOpts = 2500) {
        if (!WM.canopy || typeof WM.canopy.ensureTileDataAsync !== 'function' || signal.aborted) return false;
        const isObj = timeoutOrOpts && typeof timeoutOrOpts === 'object';
        const timeoutMs = isObj ? (timeoutOrOpts.timeoutMs || 2500) : (Number(timeoutOrOpts) || 2500);
        const extSig = (isObj && timeoutOrOpts.signal) ? timeoutOrOpts.signal : null;
        if (extSig && extSig.aborted) return false;

        let effSig = signal;
        let ctl = null;
        let onAbort = null;
        if (extSig) {
          ctl = new AbortController();
          onAbort = () => ctl.abort();
          signal.addEventListener('abort', onAbort, { once: true });
          extSig.addEventListener('abort', onAbort, { once: true });
          effSig = ctl.signal;
        }
        try {
          return await WM.canopy.ensureTileDataAsync(Math.round(z), Math.floor(x), Math.floor(y), effSig, timeoutMs);
        } finally {
          if (onAbort) {
            signal.removeEventListener('abort', onAbort);
            extSig.removeEventListener('abort', onAbort);
          }
        }
      },
      async loadArea(lat, lng, radiusM = 2000, zoom = 13, opts = {}) {
        if (!WM.canopy || typeof WM.canopy.loadCanopyArea !== 'function') {
          return { total: 0, downloaded: 0, cached: 0, failed: 0 };
        }
        return await WM.canopy.loadCanopyArea(lat, lng, radiusM, zoom, {
          signal,
          onProgress: opts.onProgress,
          multiScale: opts.multiScale !== false
        });
      },
      getLandCoverClasses() {
        return (WM.canopy && typeof WM.canopy.getLandCoverClasses === 'function')
          ? WM.canopy.getLandCoverClasses()
          : [];
      },
      getLandCoverAtSync(lat, lng) {
        return (WM.canopy && typeof WM.canopy.getLandCoverAtSync === 'function')
          ? WM.canopy.getLandCoverAtSync(lat, lng)
          : null;
      },
      getSpeciesAtSync(lat, lng) {
        return (WM.canopy && typeof WM.canopy.getSpeciesAtSync === 'function')
          ? WM.canopy.getSpeciesAtSync(lat, lng)
          : null;
      },
      async loadLandCoverArea(target, lngOrOpts, radiusM = 3000, opts = {}) {
        if (!WM.canopy || typeof WM.canopy.loadLandCoverArea !== 'function') {
          return { total: 0, downloaded: 0, cached: 0, failed: 0 };
        }
        let lat, lng, rad, cfgOpts;
        if (typeof target === 'number') {
          lat = target;
          lng = Number(lngOrOpts);
          rad = Math.max(200, Number(radiusM) || 3000);
          cfgOpts = opts || {};
        } else if (target && typeof target.lat === 'number' && typeof target.lng === 'number') {
          lat = target.lat;
          lng = target.lng;
          rad = Math.max(200, Number(target.radiusM) || 3000);
          cfgOpts = (lngOrOpts && typeof lngOrOpts === 'object') ? lngOrOpts : {};
        } else {
          const b = (target && target.leafletBounds) ? {
            north: target.leafletBounds.getNorth(),
            south: target.leafletBounds.getSouth(),
            east: target.leafletBounds.getEast(),
            west: target.leafletBounds.getWest()
          } : (target && target.north !== undefined) ? target : (target && target.n !== undefined) ? {
            north: target.n, south: target.s, east: target.e, west: target.w
          } : mapApi.getBounds();
          if (!b) return { total: 0, downloaded: 0, cached: 0, failed: 0 };
          lat = (b.north + b.south) * 0.5;
          lng = (b.east + b.west) * 0.5;
          const halfDiag = mapApi.distance({ lat, lng }, { lat: b.north, lng: b.east });
          rad = Math.max(500, Math.min(50000, halfDiag || 3000));
          cfgOpts = (lngOrOpts && typeof lngOrOpts === 'object') ? lngOrOpts : {};
        }
        return await WM.canopy.loadLandCoverArea(lat, lng, rad, {
          signal,
          onProgress: cfgOpts.onProgress
        });
      },
      async fetchLandCoverTile(z, x, y) {
        if (!WM.canopy || typeof WM.canopy.fetchLandCoverTile !== 'function' || signal.aborted) return null;
        return await WM.canopy.fetchLandCoverTile(z, x, y, signal);
      },
      async sampleVegetationAt(lat, lng) {
        if (!WM.canopy || typeof WM.canopy.sampleVegetationAt !== 'function') return null;
        return await WM.canopy.sampleVegetationAt(lat, lng, signal);
      }
    };

    // --- 6. OSM (Дороги, реки, здания, Overpass) ---
    const osmApi = {
      isEnabled: () => !!(WM.vectorRoads && typeof WM.vectorRoads.isEnabled === 'function' && WM.vectorRoads.isEnabled()),
      toggle(force) {
        if (signal.aborted || !WM.vectorRoads || typeof WM.vectorRoads.toggle !== 'function') return false;
        const cur = !!(WM.vectorRoads.isEnabled && WM.vectorRoads.isEnabled());
        if (typeof force === 'boolean' && cur === force) return cur;
        return !!WM.vectorRoads.toggle();
      },
      getConfig() {
        if (!WM.vectorRoads || typeof WM.vectorRoads.getConfig !== 'function') return null;
        try {
          return JSON.parse(JSON.stringify(WM.vectorRoads.getConfig()));
        } catch (e) {
          return null;
        }
      },
      async fetchMvtTile(z, x, y) {
        if (signal.aborted || !WM.vectorRoads || typeof WM.vectorRoads.fetchMvtTile !== 'function') return null;
        const zi = Math.round(Number(z));
        const xi = Math.floor(Number(x));
        const yi = Math.floor(Number(y));
        if (!Number.isFinite(zi) || !Number.isFinite(xi) || !Number.isFinite(yi) || zi < 0 || zi > 22) return null;
        const n = 1 << zi;
        if (yi < 0 || yi >= n) return null;
        const wx = ((xi % n) + n) % n;
        const res = await WM.vectorRoads.fetchMvtTile({ z: zi, x: wx, y: yi });
        return signal.aborted ? null : res;
      },
      async fetchOmtTile(z, x, y) {
        if (signal.aborted || !WM.vectorRoads || typeof WM.vectorRoads.fetchOmtTile !== 'function') return null;
        const zi = Math.round(Number(z));
        const xi = Math.floor(Number(x));
        const yi = Math.floor(Number(y));
        if (!Number.isFinite(zi) || !Number.isFinite(xi) || !Number.isFinite(yi) || zi < 0 || zi > 22) return null;
        const n = 1 << zi;
        if (yi < 0 || yi >= n) return null;
        const wx = ((xi % n) + n) % n;
        const res = await WM.vectorRoads.fetchOmtTile({ z: zi, x: wx, y: yi }, true);
        return signal.aborted ? null : res;
      },
      getRoadSegments(z, tx, ty, onReady) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.getTileRoadSegments !== 'function') return null;
        return WM.vectorRoads.getTileRoadSegments(z, tx, ty, onReady);
      },
      getRiverData(z, tx, ty, onReady) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.getTileRiverData !== 'function') return null;
        return WM.vectorRoads.getTileRiverData(z, tx, ty, onReady);
      },
      async samplePointLandCover(lat, lng) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.samplePointLandCover !== 'function') return null;
        return await WM.vectorRoads.samplePointLandCover(lat, lng);
      },
      async fetchOmtBuildingsTile(z, x, y) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.fetchOmtBuildingsTile !== 'function') return null;
        return await WM.vectorRoads.fetchOmtBuildingsTile({ z, x, y });
      },
      async buildTerrainFeatureMask(z, x, y, roadTypes = 'drive') {
        if (!WM.vectorRoads || typeof WM.vectorRoads.buildTerrainFeatureMask !== 'function') return null;
        return await WM.vectorRoads.buildTerrainFeatureMask({ z, x, y }, roadTypes);
      },
      async loadBuildingsArea(lat, lng, radiusM = 1500, opts = {}) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.loadBuildingsArea !== 'function') return null;
        return await WM.vectorRoads.loadBuildingsArea(lat, lng, radiusM, { ...opts, signal: opts.signal || signal });
      },
      getBuildingHeightAt(lat, lng, defaultH = 7.0) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.getRawBuildingAtNorm !== 'function') return 0;
        const sinLat = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180);
        const yn = Math.max(0.0001, Math.min(0.9999, 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)));
        const xnRaw = (lng + 180) / 360;
        const xn = xnRaw - Math.floor(xnRaw);
        const raw = WM.vectorRoads.getRawBuildingAtNorm(xn, yn) || 0;
        if (!raw) return 0;
        return (raw & 0x4000) !== 0 ? (raw & 0x3FFF) * 0.25 : defaultH;
      },
      async overpass(query, opts = {}) {
        return await smartOverpassFetch(query, {
          ...opts,
          signal: opts.signal || signal,
          pluginId
        });
      },
      async postpass(sql, opts = {}) {
        return await fetchPostpass(sql, {
          ...opts,
          signal: opts.signal || signal,
          pluginId
        });
      },
      async probeOverpass(force = false) {
        return await probeOverpassEndpoints({ force, waitAll: true, signal });
      },
      getOverpassStatus() {
        return getOverpassHealthSnapshot();
      },
      async geocode(query, lat, lng) {
        if (!WM.api || typeof WM.api.geocodeOSM !== 'function') return [];
        const c = (lat == null || lng == null) ? mapApi.getCenter() : { lat, lng };
        return await WM.api.geocodeOSM(query, c.lat, c.lng);
      }
    };

    // --- 7. Погода и Астрономия ---
    const weatherApi = {
      async get(lat, lng) {
        const findCachedWx = () => {
          const ttl = 7 * 24 * 3600e3;
          const now = Date.now();
          let best = null, bestD = 0.09;
          const checkMap = (entries) => {
            for (const [k, entry] of entries) {
              if (!entry || !entry.json || (now - entry.t >= ttl)) continue;
              const [cLat, cLng] = k.split(',').map(Number);
              if (!isFinite(cLat) || !isFinite(cLng)) continue;
              const d = (cLat - lat) ** 2 + (cLng - lng) ** 2;
              if (d < bestD) { bestD = d; best = entry.json; }
            }
          };
          if (WM._sharedWxCache instanceof Map) checkMap(WM._sharedWxCache.entries());
          if (!best) {
            ['wm_shared_wx_cache_v1', 'wm_to_wx_cache_v1', 'wm_audibility_wx_cache_v1', 'wm_viewshed_wx_cache_v1'].forEach(lsKey => {
              try { checkMap(Object.entries(JSON.parse(localStorage.getItem(lsKey) || '{}'))); } catch (e) {}
            });
          }
          return best;
        };

        try {
          if (WM.weather && typeof WM.weather.getWeatherData === 'function') {
            return await WM.weather.getWeatherData(lat, lng, signal);
          }
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,snow_depth,snowfall,relative_humidity_2m,dew_point_2m,apparent_temperature,pressure_msl,surface_pressure,visibility,uv_index,soil_temperature_0cm,soil_temperature_6cm,soil_moisture_0_to_1cm,soil_moisture_1_to_3cm&daily=weather_code,precipitation_sum&past_days=5&forecast_days=7&timezone=auto&wind_speed_unit=ms`;
          return await netApi.fetchJson(url, { timeoutMs: 5000, corsFallback: true });
        } catch (err) {
          if (signal.aborted) throw err;
          const cached = findCachedWx();
          if (cached) return cached;
          throw err;
        }
      }
    };

    function lookupTimezone(latOrPt, lng) {
      if (typeof window.tzlookup !== 'function') return null;
      let la, lnRaw;
      if (latOrPt && typeof latOrPt === 'object') {
        la = Number(Array.isArray(latOrPt) ? latOrPt[0] : latOrPt.lat);
        lnRaw = Number(Array.isArray(latOrPt) ? latOrPt[1] : (latOrPt.lng !== undefined ? latOrPt.lng : latOrPt.lon));
      } else {
        la = Number(latOrPt);
        lnRaw = Number(lng);
      }
      if (!Number.isFinite(la) || !Number.isFinite(lnRaw) || la < -90 || la > 90) return null;
      let ln = lnRaw;
      if (ln < -180 || ln > 180) {
        ln = ((((ln + 180) % 360) + 360) % 360) - 180;
      }
      try {
        return window.tzlookup(la, ln);
      } catch (e) {
        return null;
      }
    }

    const astroApi = {
      getSunPosition(date, lat, lng) {
        if (!window.SunCalc) return null;
        const p = SunCalc.getPosition(date || new Date(), lat, lng);
        return {
          azimuthDeg: ((((p.azimuth * 180) / Math.PI) + 180) % 360 + 360) % 360,
          altitudeDeg: (p.altitude * 180) / Math.PI
        };
      },
      getSunTimes(date, lat, lng, height = 0) {
        if (!window.SunCalc) return null;
        const safeH = Math.max(0, Number(height) || 0);
        return SunCalc.getTimes(date || new Date(), lat, lng, safeH);
      },
      getMoonPosition(date, lat, lng) {
        if (!window.SunCalc) return null;
        const p = SunCalc.getMoonPosition(date || new Date(), lat, lng);
        return {
          azimuthDeg: ((((p.azimuth * 180) / Math.PI) + 180) % 360 + 360) % 360,
          altitudeDeg: (p.altitude * 180) / Math.PI,
          distanceKm: p.distance,
          parallacticAngle: p.parallacticAngle,
          parallacticAngleDeg: (p.parallacticAngle * 180) / Math.PI
        };
      },
      getMoonIllumination(date) {
        return window.SunCalc ? SunCalc.getMoonIllumination(date || new Date()) : null;
      },
      getMoonTimes(date, lat, lng, inUTC = false) {
        if (!window.SunCalc || typeof SunCalc.getMoonTimes !== 'function') return null;
        return SunCalc.getMoonTimes(date || new Date(), lat, lng, !!inUTC);
      },
      getTimezone(latOrPt, lng) {
        return lookupTimezone(latOrPt, lng);
      },
      getLighting(lat, lng) {
        return (WM.demRelief && WM.demRelief.getLighting) ? WM.demRelief.getLighting(lat, lng) : null;
      },
      getSolarEvents(lat, lng, date) {
        if (!WM.timeWarp || typeof WM.timeWarp.getSunEvents !== 'function') return null;
        const c = (lat == null || lng == null) ? mapApi.getCenter() : { lat, lng };
        const hasExplicit = date instanceof Date;
        return WM.timeWarp.getSunEvents(c.lat, c.lng, hasExplicit ? date : new Date(), hasExplicit);
      },
      solarHourToDate(hour, lat, lng, date) {
        if (!WM.timeWarp || typeof WM.timeWarp.hourToDate !== 'function') return new Date();
        const c = (lat == null || lng == null) ? mapApi.getCenter() : { lat, lng };
        const hasExplicit = date instanceof Date;
        return WM.timeWarp.hourToDate(Number(hour) || 0, c.lat, c.lng, hasExplicit ? date : new Date(), hasExplicit);
      },
      getSceneTimeConfig() {
        if (!WM.demRelief || typeof WM.demRelief.getConfig !== 'function') return null;
        const c = WM.demRelief.getConfig();
        return {
          sunMode: c.sunMode || 'time',
          manualTimeHour: c.manualTimeHour !== undefined ? c.manualTimeHour : 12,
          manualDateStr: c.manualDateStr || '',
          sunAzimuth: c.sunAzimuth !== undefined ? c.sunAzimuth : 315,
          sunAltitude: c.sunAltitude !== undefined ? c.sunAltitude : 45
        };
      },
      getSceneDate(lat, lng) {
        const c = (lat == null || lng == null) ? mapApi.getCenter() : { lat, lng };
        if (WM.demRelief && typeof WM.demRelief.getSceneDate === 'function') {
          return WM.demRelief.getSceneDate(c.lat, c.lng);
        }
        const sc = astroApi.getSceneTimeConfig();
        if (sc && sc.sunMode === 'time' && WM.timeWarp && typeof WM.timeWarp.hourToDate === 'function') {
          return WM.timeWarp.hourToDate(sc.manualTimeHour, c.lat, c.lng, new Date(), false);
        }
        return new Date();
      },
      onSceneTimeChange(handler) {
        if (typeof handler !== 'function') return () => {};
        let active = true;
        const wrapped = (ev) => {
          if (!active || signal.aborted) return;
          runSafely('astro.onSceneTimeChange', handler, ev.detail || astroApi.getSceneTimeConfig());
        };
        window.addEventListener('wm:dem-light-change', wrapped);
        const off = () => {
          if (!active) return;
          active = false;
          window.removeEventListener('wm:dem-light-change', wrapped);
        };
        addDisposable(off);
        return off;
      }
    };

    // --- 8. GPS и Компас ---
    const gpsApi = {
      getPosition() {
        if (WM.gpsState && WM.gpsState.lat != null) return { ...WM.gpsState };
        const ll = WM.getUserLocation ? WM.getUserLocation() : null;
        return ll ? { lat: ll[0], lng: ll[1], accuracy: null, altitude: null, speed: 0, heading: 0 } : null;
      },
      navigateTo(target) {
        if (!WM.navTarget || !target || target.lat == null || target.lng == null) return false;
        WM.navTarget.set({
          id: target.id || `plg_${pluginId}_${Date.now()}`,
          title: target.title || pluginName,
          lat: target.lat,
          lng: target.lng
        });
        return true;
      },
      clearNavigation() {
        if (WM.navTarget) WM.navTarget.clear();
      },
      getNavigationTarget() {
        return (WM.navTarget && WM.navTarget.getTarget) ? WM.navTarget.getTarget() : null;
      },
      onUpdate(handler, opts = {}) {
        if (typeof handler !== 'function') return () => {};
        const useWatch = opts.watch !== false;
        const useBg = !!(opts.background && useWatch);
        let active = true;
        if (useWatch && typeof WM.setGpsSubscribersCount === 'function') {
          WM.setGpsSubscribersCount(1, useBg);
        }
        if (useBg && typeof powerApi === 'object') {
          powerApi.setBackgroundMode(true);
        }
        const wrapped = (ev) => {
          if (!active || signal.aborted) return;
          runSafely('gps.onUpdate', handler, ev.detail || gpsApi.getPosition());
        };
        window.addEventListener('wm:gps-update', wrapped);
        if (opts.immediate) {
          const cur = gpsApi.getPosition();
          if (cur) Promise.resolve().then(() => { if (active && !signal.aborted) runSafely('gps.onUpdate', handler, cur); });
        }
        const off = () => {
          if (!active) return;
          active = false;
          window.removeEventListener('wm:gps-update', wrapped);
          if (useWatch && typeof WM.setGpsSubscribersCount === 'function') {
            WM.setGpsSubscribersCount(-1, useBg);
          }
        };
        addDisposable(off);
        return off;
      },
      isFollowActive: () => !!(WM.followMode && WM.followMode.isActive()),
      startFollow() { if (WM.followMode && WM.followMode.start) WM.followMode.start(); },
      stopFollow() { if (WM.followMode && WM.followMode.stop) WM.followMode.stop(); },
      getCourse: () => (WM.motionVector && typeof WM.motionVector.getCourse === 'function')
        ? WM.motionVector.getCourse()
        : null,
      isSpoofed: () => !!(WM.antiSpoof && WM.antiSpoof.isSpoofed && WM.antiSpoof.isSpoofed()),
      isPdrActive: () => !!(WM.pdr && WM.pdr.isActive && WM.pdr.isActive()),
      getPdrState() {
        if (!WM.pdr) return null;
        return {
          active: !!(WM.pdr.isActive && WM.pdr.isActive()),
          steps: WM.pdr.getStepCount ? WM.pdr.getStepCount() : 0,
          altitude: WM.pdr.getAltitude ? WM.pdr.getAltitude() : null,
          magneticAnomaly: WM.pdr.isMagneticAnomaly ? WM.pdr.isMagneticAnomaly() : false,
          config: WM.pdr.getConfig ? WM.pdr.getConfig() : null
        };
      },
      onPdrStep(handler) {
        if (typeof handler !== 'function') return () => {};
        const wrapped = (ev) => {
          if (signal.aborted) return;
          runSafely('onPdrStep', handler, ev.detail);
        };
        window.addEventListener('wm:pdr-step', wrapped);
        const off = () => window.removeEventListener('wm:pdr-step', wrapped);
        addDisposable(off);
        return off;
      },
      onPdrTelemetry(handler, opts = {}) {
        if (typeof handler !== 'function' || !WM.pdr) return () => {};
        const throttleMs = Math.max(0, Number(opts.throttleMs) || 0);
        let active = true;
        let lastSentAt = 0;

        const onSample = (data) => {
          if (!active || signal.aborted) return;
          if (throttleMs > 0) {
            const now = performance.now();
            if ((now - lastSentAt) < throttleMs) return;
            lastSentAt = now;
          }
          runSafely('onPdrTelemetry', handler, data ? { ...data } : data);
        };

        let unsub = null;
        if (typeof WM.pdr.subscribeTelemetry === 'function') {
          unsub = WM.pdr.subscribeTelemetry(onSample);
        } else if (typeof WM.pdr.setTelemetryCallback === 'function') {
          WM.pdr.setTelemetryCallback(onSample);
          unsub = () => {
            if (WM.pdr && typeof WM.pdr.setTelemetryCallback === 'function') {
              WM.pdr.setTelemetryCallback(null);
            }
          };
        } else {
          return () => {};
        }

        const off = () => {
          if (!active) return;
          active = false;
          if (typeof unsub === 'function') unsub();
        };
        addDisposable(off);
        return off;
      },
      getPdrDebugSnapshot() {
        if (!WM.pdr || typeof WM.pdr.getDebugSnapshot !== 'function') return null;
        return WM.pdr.getDebugSnapshot();
      },
      resetPdrSteps() {
        if (signal.aborted || !WM.pdr || typeof WM.pdr.resetStepCount !== 'function') return false;
        WM.pdr.resetStepCount();
        return true;
      },
      setPdrAltitude(altMeters) {
        const val = Number(altMeters);
        if (signal.aborted || !Number.isFinite(val) || !WM.pdr || typeof WM.pdr.setAltitude !== 'function') return false;
        WM.pdr.setAltitude(val);
        return true;
      },
      playPdrCue(opts = {}) {
        if (signal.aborted || quarantined || !WM.pdr || typeof WM.pdr.playCue !== 'function') return false;
        WM.pdr.playCue(opts);
        return true;
      },
      async requestPdrPermissions() {
        if (signal.aborted || !WM.pdr || typeof WM.pdr.requestPermissions !== 'function') {
          return { orientation: false, motion: false };
        }
        return await WM.pdr.requestPermissions();
      },
      acquire() {
        return new Promise((resolve, reject) => {
          if (typeof WM.acquireUserLocation !== 'function') {
            reject(new Error('GPS API unavailable'));
            return;
          }
          WM.acquireUserLocation(
            (ll) => resolve({ lat: ll[0], lng: ll[1] }),
            (err) => reject(err)
          );
        });
      }
    };

    const compassApi = {
      getHeading() {
        return (WM.compass && typeof WM.compass.getHeading === 'function')
          ? WM.compass.getHeading()
          : null;
      },
      getDeclination(lat, lng, date, altKm) {
        if (!WM.geoMag || typeof WM.geoMag.getDeclination !== 'function') return 0;
        return WM.geoMag.getDeclination(lat, lng, date, altKm);
      },
      onHeading(handler, opts = {}) {
        if (typeof handler !== 'function') return () => {};
        const autoStart = opts.autoStart !== false;
        let active = true;
        if (autoStart) {
          if (typeof WM.setCompassSubscribersCount === 'function') {
            WM.setCompassSubscribersCount(1);
          } else if (WM.compass && typeof WM.compass.start === 'function') {
            WM.compass.start();
          }
        }
        const wrapped = (ev) => {
          if (!active || signal.aborted) return;
          const h = ev && ev.detail ? ev.detail.heading : compassApi.getHeading();
          if (h != null) runSafely('compass.onHeading', handler, h);
        };
        window.addEventListener('wm:compass-heading', wrapped);
        if (opts.immediate) {
          const curH = compassApi.getHeading();
          if (curH != null) Promise.resolve().then(() => { if (active && !signal.aborted) runSafely('compass.onHeading', handler, curH); });
        }
        const off = () => {
          if (!active) return;
          active = false;
          window.removeEventListener('wm:compass-heading', wrapped);
          if (autoStart && typeof WM.setCompassSubscribersCount === 'function') {
            WM.setCompassSubscribersCount(-1);
          }
        };
        addDisposable(off);
        return off;
      },
      async start() {
        if (WM.compass && typeof WM.compass.start === 'function') {
          await WM.compass.start();
          return true;
        }
        return false;
      }
    };

    // --- 9. Пользовательские данные ---
    const userDataApi = {
      getPolygons() {
        return (WM.polygons && WM.polygons.getPolygons) ? WM.polygons.getPolygons() : [];
      },
      getActivePolygon() {
        return (WM.polygons && WM.polygons.getActivePolygon) ? WM.polygons.getActivePolygon() : null;
      },
      async getWikimapiaDetail(id, lang = 'ru') {
        if (WM.cache && typeof WM.cache.getDetail === 'function') {
          const cached = await WM.cache.getDetail(id, lang);
          if (cached) return cached;
        }
        if (WM.api && typeof WM.api.place === 'function') {
          return await WM.api.place(id, lang);
        }
        return null;
      },
      onPolygonsChange(handler) {
        if (typeof handler !== 'function') return () => {};
        let active = true;
        const wrapped = (ev) => {
          if (!active || signal.aborted) return;
          runSafely('onPolygonsChange', handler, ev.detail || {});
        };
        window.addEventListener('wm:polygons-change', wrapped);
        const off = () => {
          if (!active) return;
          active = false;
          window.removeEventListener('wm:polygons-change', wrapped);
        };
        addDisposable(off);
        return off;
      },
      isWikimapiaDisabled: () => !!(WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()),
      getMeasureTracks: () => (WM.measure && typeof WM.measure.exportData === 'function') ? WM.measure.exportData() : [],
      addMeasureTrack(opts) {
        if (!WM.measure || !opts || !Array.isArray(opts.points) || opts.points.length < 2) return null;
        const existing = (WM.measure.exportData ? WM.measure.exportData() : []) || [];
        const pts = opts.points
          .map(p => Array.isArray(p)
            ? { lat: Number(p[0]), lng: Number(p[1]) }
            : { lat: Number(p.lat), lng: Number(p.lng !== undefined ? p.lng : p.lon) })
          .filter(p => isFinite(p.lat) && isFinite(p.lng));
        if (pts.length < 2) return null;
        const newTrack = {
          id: opts.id || `track_plg_${Date.now()}`,
          name: String(opts.name || `${pluginName} маршрут`).slice(0, 80),
          color: opts.color || '#0284c7',
          points: pts,
          hidden: false
        };
        WM.measure.importData([...existing, newTrack]);
        return newTrack;
      },
      createPolygon(opts) {
        if (!WM.polygons) return null;
        if (typeof WM.polygons.importFromText === 'function' && opts && Array.isArray(opts.points) && opts.points.length >= 3) {
          const toLngLat = (p) => Array.isArray(p)
            ? [Number(p[1]), Number(p[0])]
            : [Number(p.lng !== undefined ? p.lng : p.lon), Number(p.lat)];
          ring.push(toLngLat(opts.points[0]));
          WM.polygons.importFromText(JSON.stringify({
            type: 'Feature',
            properties: { name: opts.name || 'Плагин полигон', color: opts.color || '#10b981', notes: opts.notes || '' },
            geometry: { type: 'Polygon', coordinates: [ring] }
          }));
          return WM.polygons.getActivePolygon();
        }
        return WM.polygons.createNewPolygon ? WM.polygons.createNewPolygon(opts?.name) : null;
      },
      updatePolygonMeta(id, patch) {
        return (WM.polygons && WM.polygons.updateMeta) ? WM.polygons.updateMeta(id, patch) : false;
      },
      setPolygonAnalytics(id, data) {
        return (WM.polygons && WM.polygons.setAnalytics) ? WM.polygons.setAnalytics(id, data) : false;
      },
      focusPolygon(id) {
        if (WM.polygons && WM.polygons.focusPolygon) WM.polygons.focusPolygon(id);
      },
      registerPolygonAction(action) {
        if (!action || typeof action.onClick !== 'function') return;
        const actionId = `plg_${pluginId}_${sanitizeId(action.id || 'act')}`;
        registeredPolygonActions.set(actionId, {
          pluginId,
          pluginName,
          label: action.label || pluginName,
          onClick: action.onClick
        });
        addDisposable(() => {
          registeredPolygonActions.delete(actionId);
          if (WM.polygons && typeof WM.polygons.unregisterAction === 'function') {
            WM.polygons.unregisterAction(actionId);
          }
        });

        const wrappedAction = {
          id: actionId,
          icon: action.icon || record.icon || '🧩',
          label: action.label || pluginName,
          onClick: (poly, ctx) => {
            const entry = registeredPolygonActions.get(actionId);
            if (!entry || !activeRuntime.has(entry.pluginId)) {
              showToast(`⚠️ Плагин «${pluginName}» выключен`);
              return;
            }
            runAction('polygonAction', entry.onClick, poly, ctx);
          }
        };
        const tryReg = () => {
          if (WM.polygons && typeof WM.polygons.registerAction === 'function') {
            WM.polygons.registerAction(wrappedAction);
            return true;
          }
          return false;
        };
        if (!tryReg()) {
          const tm = setTimeout(tryReg, 800);
          addDisposable(() => clearTimeout(tm));
        }
      },
      getMarkers() {
        if (WM.markers && typeof WM.markers.exportData === 'function') return WM.markers.exportData();
        try { return JSON.parse(localStorage.getItem('wm_user_markers') || '[]'); } catch (e) { return []; }
      },
      createMarker(opts) {
        if (!WM.markers || !opts || opts.lat == null || opts.lng == null) return null;
        const list = WM.markers.exportData ? WM.markers.exportData() : [];
        const item = {
          id: opts.id || ('marker_' + Date.now() + '_' + Math.floor(Math.random() * 1000)),
          lat: Number(opts.lat),
          lng: Number(opts.lng),
          emoji: opts.emoji || '📍',
          color: opts.color || '#3b82f6',
          text: String(opts.text || '').slice(0, 200),
          isPublic: false,
          password: '',
          createdAt: Date.now()
        };
        list.push(item);
        if (WM.markers.importData) WM.markers.importData(list);
        return item;
      },
      focusMarker(id) {
        if (WM.markers && WM.markers.focusMarker) WM.markers.focusMarker(id);
      },
      getTracks() {
        if (WM.tracker && typeof WM.tracker.getTracks === 'function') return WM.tracker.getTracks();
        return [];
      },
      getTrackerState() {
        if (!WM.tracker) return null;
        return {
          isRecording: !!(WM.tracker.isRecording && WM.tracker.isRecording()),
          isPaused: !!(WM.tracker.isPaused && WM.tracker.isPaused())
        };
      },
      zoomToTrack(id) {
        if (WM.tracker && typeof WM.tracker.zoomToTrack === 'function') WM.tracker.zoomToTrack(id);
      },
      exportTrackGpx(id) {
        if (WM.tracker && typeof WM.tracker.exportGpx === 'function') WM.tracker.exportGpx(id);
      },
      _normWmObj(o) {
        if (!o || typeof o !== 'object') return o;
        const pts = Array.isArray(o.pts) ? o.pts : null;
        const b = o.bbox;
        const center = (b && isFinite(b.s) && isFinite(b.n) && isFinite(b.w) && isFinite(b.e))
          ? { lat: (b.s + b.n) * 0.5, lng: (b.w + b.e) * 0.5 }
          : null;
        return pts && !o.points
          ? { ...o, points: pts, center }
          : o;
      },
      _toWmBBox(bounds) {
        if (!bounds) return null;
        if (typeof bounds.getWest === 'function') {
          return { w: bounds.getWest(), s: bounds.getSouth(), e: bounds.getEast(), n: bounds.getNorth() };
        }
        if (bounds.leafletBounds && typeof bounds.leafletBounds.getWest === 'function') {
          const lb = bounds.leafletBounds;
          return { w: lb.getWest(), s: lb.getSouth(), e: lb.getEast(), n: lb.getNorth() };
        }
        if (typeof bounds.lat === 'number' && typeof (bounds.lng ?? bounds.lon) === 'number') {
          const lat = Number(bounds.lat);
          const lng = Number(bounds.lng ?? bounds.lon);
          const radM = Math.max(50, Number(bounds.radiusM) || 500);
          const cosLat = Math.max(0.05, Math.cos(lat * Math.PI / 180));
          const dLat = radM / 111195;
          const dLng = radM / (111195 * cosLat);
          return { w: lng - dLng, s: lat - dLat, e: lng + dLng, n: lat + dLat };
        }
        const w = Number(bounds.w ?? bounds.west);
        const s = Number(bounds.s ?? bounds.south);
        const e = Number(bounds.e ?? bounds.east);
        const n = Number(bounds.n ?? bounds.north);
        if (isFinite(w) && isFinite(s) && isFinite(e) && isFinite(n)) {
          return { w, s, e, n };
        }
        return null;
      },
      getWikimapiaObjects(bounds) {
        if (!WM.cache) return [];
        if (typeof WM.cache.queryBBox === 'function') {
          let vb = userDataApi._toWmBBox(bounds);
          if (!vb) {
            const m = getMap();
            if (m) {
              const b = m.getBounds().pad(0.2);
              vb = { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() };
            }
          }
          if (vb) {
            return WM.cache.queryBBox(vb).map(o => userDataApi._normWmObj(o));
          }
        }
        const shown = (WM.view && typeof WM.view.shownObjects === 'function') ? WM.view.shownObjects() : [];
        return shown.map(o => userDataApi._normWmObj(o));
      },
      getWikimapiaApiStatus() {
        if (!WM.api) return null;
        const pool = typeof WM.api.getPoolStatus === 'function' ? WM.api.getPoolStatus() : null;
        const hasCustomKey = typeof WM.api.hasCustomKey === 'function' ? !!WM.api.hasCustomKey() : false;
        const stats = (pool && typeof WM.api.getKeyStats === 'function') ? WM.api.getKeyStats(pool.ident) : null;
        return {
          available: !!pool,
          disabled: !!(WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()),
          hasCustomKey,
          allBlocked: !!(pool && pool.allBlocked),
          waitMs: pool ? (pool.waitMs || 0) : 0,
          isMaster: !!(pool && pool.isMaster),
          used: stats ? stats.used : 0,
          remaining: stats ? stats.remaining : 0,
          limit: stats ? stats.limit : 0,
          isBlocked: stats ? !!stats.isBlocked : false
        };
      },
      async searchWikimapia(query, lat, lng) {
        if (signal.aborted || !WM.api || typeof WM.api.search !== 'function') return [];
        const q = String(query || '').trim();
        if (!q) return [];
        const c = (lat == null || lng == null) ? mapApi.getCenter() : { lat: Number(lat), lng: Number(lng) };
        if (!isFinite(c.lat) || !isFinite(c.lng)) return [];
        const res = await WM.api.search(q, c.lat, c.lng, { signal });
        return signal.aborted ? [] : (Array.isArray(res) ? res : []);
      },
      async fetchWikimapiaAt(latOrPt, lngOrOpts, optsArg) {
        if (signal.aborted || !WM.loader || typeof WM.loader.fetchPoint !== 'function') return [];
        let lat, lon, opts;
        if (typeof latOrPt === 'number' && typeof lngOrOpts === 'number') {
          lat = latOrPt; lon = lngOrOpts;
          opts = (optsArg && typeof optsArg === 'object') ? { ...optsArg } : {};
        } else if (Array.isArray(latOrPt) && latOrPt.length >= 2) {
          lat = Number(latOrPt[0]); lon = Number(latOrPt[1]);
          opts = (lngOrOpts && typeof lngOrOpts === 'object') ? { ...lngOrOpts } : {};
        } else if (latOrPt && typeof latOrPt === 'object') {
          lat = Number(latOrPt.lat);
          lon = Number(latOrPt.lng !== undefined ? latOrPt.lng : latOrPt.lon);
          opts = (lngOrOpts && typeof lngOrOpts === 'object') ? { ...lngOrOpts } : {};
        }
        if (!isFinite(lat) || !isFinite(lon)) return [];
        const res = await WM.loader.fetchPoint(lat, lon, {
          radiusM: opts.radiusM,
          highPriority: opts.highPriority !== false,
          signal: opts.signal || signal
        });
        return signal.aborted ? [] : (Array.isArray(res) ? res.map(o => userDataApi._normWmObj(o)) : []);
      },
      async fetchWikimapiaInBounds(bounds, page = 1) {
        if (signal.aborted || !WM.api || typeof WM.api.box !== 'function' || !WM.cache) return [];
        const vb = userDataApi._toWmBBox(bounds) || userDataApi._toWmBBox(mapApi.getBounds());
        if (!vb) return [];
        const data = await WM.api.box(vb, Math.max(1, Number(page) || 1), signal, true);
        if (signal.aborted || !data) return [];
        const raw = data.folder || data.places || [];
        const items = Array.isArray(raw) ? raw : (typeof raw === 'object' ? Object.values(raw) : []);
        const added = WM.cache.addItems(null, items) || [];
        if (WM.view && typeof WM.view.render === 'function') WM.view.render();
        return added.map(o => userDataApi._normWmObj(o));
      },
      async fetchWikimapiaCategory(tag, opts = {}) {
        if (signal.aborted || !WM.loader || typeof WM.loader.fetchCategoryInBounds !== 'function' || !tag) return 0;
        const normTag = typeof tag === 'string'
          ? { id: tag.trim(), title: tag.trim() }
          : { id: tag.id != null ? tag.id : tag.title, title: String(tag.title || tag.id || '').trim() };
        if (!normTag.id && !normTag.title) return 0;
        const count = await WM.loader.fetchCategoryInBounds(normTag, opts.silent !== false);
        return signal.aborted ? 0 : (Number(count) || 0);
      },
      async loadWikimapiaObjectDetails(objOrId) {
        if (signal.aborted || !WM.loader || typeof WM.loader.loadObjectDetails !== 'function') return null;
        const rawId = (objOrId && typeof objOrId === 'object') ? objOrId.id : objOrId;
        if (rawId == null) return null;
        const nid = (WM.cache && WM.cache.normId) ? WM.cache.normId(rawId) : Number(rawId);
        const realObj = (WM.cache && WM.cache.objects)
          ? (WM.cache.objects.get(nid) || WM.cache.objects.get(rawId) || WM.cache.objects.get(String(rawId)))
          : null;
        if (!realObj) return await userDataApi.getWikimapiaDetail(rawId);
        await WM.loader.loadObjectDetails(realObj);
        if (signal.aborted) return null;
        return userDataApi._normWmObj((WM.cache && WM.cache.objects && WM.cache.objects.get(realObj.id)) || realObj);
      }
    };

    // --- 9.1. Векторные слои (KML / KMZ / PLT / GPX / GeoJSON) ---
    const toVoLatLng = (latOrPt, lng) => {
      if (typeof latOrPt === 'number' && typeof lng === 'number') return { lat: latOrPt, lng };
      if (Array.isArray(latOrPt) && latOrPt.length >= 2) {
        const la = Number(latOrPt[0]);
        const ln = Number(latOrPt[1]);
        return (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
      }
      if (latOrPt && typeof latOrPt === 'object') {
        const la = Number(latOrPt.lat);
        const ln = Number(latOrPt.lng !== undefined ? latOrPt.lng : latOrPt.lon);
        if (isFinite(la) && isFinite(ln)) return { lat: la, lng: ln };
      }
      return null;
    };

    const vectorOverlaysApi = {
      isAvailable: () => !!(WM.vectorOverlays && WM.vectorOverlays._loaded),
      isEnabled: () => !!(WM.vectorOverlays && WM.vectorOverlays.isEnabled && WM.vectorOverlays.isEnabled()),
      setEnabled(val) {
        if (signal.aborted || !WM.vectorOverlays || typeof WM.vectorOverlays.setEnabled !== 'function') return false;
        if (val && WM.getLayersPanelVis && WM.getLayersPanelVis().analysis === false) return false;
        return !!WM.vectorOverlays.setEnabled(!!val);
      },
      async importText(rawText, name = 'Слой плагина', opts = {}) {
        if (signal.aborted || !WM.vectorOverlays || typeof WM.vectorOverlays.importText !== 'function') return null;
        const text = (rawText && typeof rawText === 'object') ? JSON.stringify(rawText) : String(rawText || '');
        if (!text.trim()) throw new Error('Пустой текст векторного слоя');
        if (opts.autoShow !== false && WM.vectorOverlays.isEnabled && !WM.vectorOverlays.isEnabled()) {
          if (!WM.getLayersPanelVis || WM.getLayersPanelVis().analysis !== false) {
            WM.vectorOverlays.setEnabled(true);
          }
        }
        const fileObj = await WM.vectorOverlays.importText(text, String(name || pluginName || 'Слой плагина'));
        if (signal.aborted) return null;
        return fileObj;
      },
      getFiles() {
        if (!WM.vectorOverlays || typeof WM.vectorOverlays.getFiles !== 'function') return [];
        return WM.vectorOverlays.getFiles();
      },
      hitTest(latOrPt, lng) {
        if (!WM.vectorOverlays || typeof WM.vectorOverlays.hitTest !== 'function') return [];
        const pt = toVoLatLng(latOrPt, lng);
        if (!pt) return [];
        return WM.vectorOverlays.hitTest(pt);
      },
      nearestPointOnFeature(latOrPt, lngOrFeat, featArg) {
        if (!WM.vectorOverlays || typeof WM.vectorOverlays.nearestPointOnFeature !== 'function') return null;
        let pt, feat;
        if (typeof latOrPt === 'number' && typeof lngOrFeat === 'number') {
          pt = { lat: latOrPt, lng: lngOrFeat };
          feat = featArg;
        } else {
          pt = toVoLatLng(latOrPt);
          feat = lngOrFeat;
        }
        if (!pt || !feat) return null;
        return WM.vectorOverlays.nearestPointOnFeature(pt, feat);
      },
      focusFile(fileId) {
        if (WM.vectorOverlays && typeof WM.vectorOverlays.focusFile === 'function') {
          WM.vectorOverlays.focusFile(fileId);
        }
      },
      focusFeature(fileId, featureId) {
        if (WM.vectorOverlays && typeof WM.vectorOverlays.focusFeature === 'function') {
          WM.vectorOverlays.focusFeature(fileId, featureId);
        }
      },
      async deleteFile(fileId) {
        if (WM.vectorOverlays && typeof WM.vectorOverlays.deleteFile === 'function') {
          await WM.vectorOverlays.deleteFile(fileId);
        }
      },
      async deleteFeature(fileId, featureId) {
        if (WM.vectorOverlays && typeof WM.vectorOverlays.deleteFeature === 'function') {
          await WM.vectorOverlays.deleteFeature(fileId, featureId);
        }
      },
      openManager() {
        if (WM.vectorOverlays && typeof WM.vectorOverlays.open === 'function') {
          WM.vectorOverlays.open();
        }
      }
    };

    // --- 9.2. Быстрое измерение (Quick Measure) ---
    const quickMeasureApi = {
      isAvailable: () => !!WM.quickMeasure,
      isActive: () => !!(WM.quickMeasure && WM.quickMeasure.isActive && WM.quickMeasure.isActive()),
      openTool() {
        if (signal.aborted || !WM.quickMeasure || typeof WM.quickMeasure.openTool !== 'function') return false;
        WM.quickMeasure.openTool();
        return true;
      },
      closeTool() {
        if (!WM.quickMeasure || typeof WM.quickMeasure.closeTool !== 'function') return false;
        WM.quickMeasure.closeTool();
        return true;
      },
      clearPoints() {
        if (signal.aborted || !WM.quickMeasure || typeof WM.quickMeasure.clearPoints !== 'function') return false;
        WM.quickMeasure.clearPoints();
        return true;
      },
      toggle(force) {
        if (signal.aborted || !WM.quickMeasure) return false;
        const cur = quickMeasureApi.isActive();
        const next = typeof force === 'boolean' ? force : !cur;
        if (next === cur) return cur;
        if (next) return quickMeasureApi.openTool();
        quickMeasureApi.closeTool();
        return false;
      }
    };


    // --- 10. UI примитивы ---
    const uiApi = {
      toast: (msg, ms) => {
        if (signal.aborted || quarantined) return;
        const now = Date.now();
        if (now - lastToastAt < 250) return;
        lastToastAt = now;
        showToast(String(msg == null ? '' : msg).slice(0, 200), ms);
      },
      vibrate(pattern = 60) {
        if (signal.aborted || quarantined || !navigator || typeof navigator.vibrate !== 'function') return false;
        try {
          if (Array.isArray(pattern)) {
            let total = 0;
            const capped = [];
            for (let i = 0; i < pattern.length && capped.length < 16; i++) {
              const ms = Math.max(0, Math.min(600, Math.round(Number(pattern[i]) || 0)));
              if (total + ms > 2000) break;
              total += ms;
              capped.push(ms);
            }
            return capped.length ? navigator.vibrate(capped) : false;
          }
          const ms = Math.max(0, Math.min(1000, Math.round(Number(pattern) || 0)));
          return ms > 0 ? navigator.vibrate(ms) : false;
        } catch (e) {
          return false;
        }
      },
      escapeHtml,
      injectStyle(cssText, idSuffix = 'main') {
        const styleId = `plg-style-${pluginId}-${sanitizeId(idSuffix)}`;
        let st = document.getElementById(styleId);
        if (!st) {
          st = document.createElement('style');
          st.id = styleId;
          document.head.appendChild(st);
          addDisposable(() => {
            if (st && st.parentNode) st.parentNode.removeChild(st);
          });
        }
        st.textContent = String(cssText || '').replace(/@import\b[^;]*;?/gi, '');
        return st;
      },

      isColorPickerAvailable: () => !!(WM.colorPicker || document.getElementById('modal-color-picker')),
      hslToHex(h, s, l) {
        if (WM.colorPicker && typeof WM.colorPicker.hslToHex === 'function') {
          return WM.colorPicker.hslToHex(h, s, l);
        }
        const hn = ((Number(h) || 0) % 360 + 360) % 360;
        const sn = Math.max(0, Math.min(100, Number(s) || 0)) / 100;
        const ln = Math.max(0, Math.min(100, Number(l) || 0)) / 100;
        const c = (1 - Math.abs(2 * ln - 1)) * sn;
        const x = c * (1 - Math.abs((hn / 60) % 2 - 1));
        const m = ln - c / 2;
        let r = 0, g = 0, b = 0;
        if (hn < 60) { r = c; g = x; }
        else if (hn < 120) { r = x; g = c; }
        else if (hn < 180) { g = c; b = x; }
        else if (hn < 240) { g = x; b = c; }
        else if (hn < 300) { r = x; b = c; }
        else { r = c; b = x; }
        const toHex = v => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0');
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
      },
      hexToRgb(hex) {
        if (WM.colorPicker && typeof WM.colorPicker.hexToRgb === 'function') {
          return WM.colorPicker.hexToRgb(hex);
        }
        let clean = String(hex || '#000').replace('#', '').trim();
        if (clean.length === 3) clean = clean.split('').map(c => c + c).join('');
        const n = parseInt(clean, 16);
        if (isNaN(n) || clean.length !== 6) return [0, 0, 0];
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      },
      rgbToHsl(r, g, b) {
        if (WM.colorPicker && typeof WM.colorPicker.rgbToHsl === 'function') {
          return WM.colorPicker.rgbToHsl(r, g, b);
        }
        const rn = (Number(r) || 0) / 255;
        const gn = (Number(g) || 0) / 255;
        const bn = (Number(b) || 0) / 255;
        const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
        let h = 0, s = 0, l = (max + min) / 2;
        if (max !== min) {
          const d = max - min;
          s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
          switch (max) {
            case rn: h = (gn - bn) / d + (gn < bn ? 6 : 0); break;
            case gn: h = (bn - rn) / d + 2; break;
            case bn: h = (rn - gn) / d + 4; break;
          }
          h = Math.round(h * 60);
        }
        return [(h % 360 + 360) % 360, Math.round(s * 100), Math.round(l * 100)];
      },
      pickColor(opts = {}) {
        if (signal.aborted) return Promise.resolve(null);
        const initial = /^#[0-9a-f]{6}$/i.test(String(opts.color || '')) ? String(opts.color) : '#0284c7';
        return new Promise((resolve) => {
          let settled = false;
          const inp = document.createElement('input');
          inp.type = 'color';
          inp.value = initial;
          if (opts.title) inp.title = String(opts.title);
          inp.style.cssText = 'position:fixed; left:-9999px; top:0; width:1px; height:1px; opacity:0; pointer-events:none;';
          document.body.appendChild(inp);

          const modalCp = document.getElementById('modal-color-picker');
          let cpObserver = null;
          let cpOpened = false;

          const cleanup = (result) => {
            if (settled) return;
            settled = true;
            signal.removeEventListener('abort', onAbort);
            if (cpObserver) { cpObserver.disconnect(); cpObserver = null; }
            if (inp.parentNode) inp.parentNode.removeChild(inp);
            resolve(result);
          };

          const onAbort = () => {
            if (modalCp && modalCp.classList.contains('open') && WM.colorPicker && typeof WM.colorPicker.close === 'function') {
              try { WM.colorPicker.close(false); } catch (e) {}
            }
            cleanup(null);
          };
          signal.addEventListener('abort', onAbort, { once: true });

          inp.addEventListener('input', () => {
            if (typeof opts.onChange === 'function' && !signal.aborted) {
              runSafely('ui.pickColor.onChange', opts.onChange, inp.value);
            }
          });
          inp.addEventListener('change', () => cleanup(inp.value));

          if (modalCp && typeof MutationObserver === 'function') {
            cpObserver = new MutationObserver(() => {
              const isOpen = modalCp.classList.contains('open');
              if (isOpen) cpOpened = true;
              else if (cpOpened && !settled) {
                setTimeout(() => cleanup(null), 60);
              }
            });
            cpObserver.observe(modalCp, { attributes: true, attributeFilter: ['class'] });
          }

          addDisposable(onAbort);
          try {
            inp.click();
          } catch (e) {
            cleanup(null);
          }
        });
      },
      downloadFile(filename, data, mimeType = 'application/octet-stream') {
        const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
        const fname = String(filename || 'export.txt');
        const ext = (fname.split('.').pop() || '').toLowerCase();
        const knownMime = {
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          webp: 'image/webp',
          svg: 'image/svg+xml',
          tif: 'image/tiff',
          tiff: 'image/tiff'
        }[ext];
        const targetMime = knownMime || (mimeType && mimeType !== 'application/octet-stream' ? mimeType : '*/*');

        const browserDl = () => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fname;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            try { document.body.removeChild(a); } catch (e) {}
            URL.revokeObjectURL(url);
          }, 2000);
        };

        const bridge = window.AndroidBridge;
        if (bridge && typeof bridge.beginChunkedDownload === 'function' &&
            typeof bridge.writeDownloadChunk === 'function' &&
            typeof bridge.finishChunkedDownload === 'function') {
          (async () => {
            const reqId = `wm_plg_dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const CHUNK = 512 * 1024;
            const accepted = await new Promise((resolve, reject) => {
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
                try { bridge.abortChunkedDownload?.(reqId); } catch (e) {}
                reject(new Error('Save dialog timeout'));
              }, 600000);
              window.addEventListener('wm:native-save-ready', onReady);
              bridge.beginChunkedDownload(reqId, fname, targetMime);
            });
            if (!accepted) return;
            try {
              for (let off = 0; off < blob.size; off += CHUNK) {
                const slice = blob.slice(off, Math.min(blob.size, off + CHUNK));
                const b64 = await new Promise((res, rej) => {
                  const fr = new FileReader();
                  fr.onloadend = () => {
                    const s = typeof fr.result === 'string' ? fr.result : '';
                    const i = s.indexOf(',');
                    if (i >= 0) res(s.slice(i + 1));
                    else rej(new Error('Invalid DataURL slice'));
                  };
                  fr.onerror = () => rej(fr.error || new Error('FileReader error'));
                  fr.readAsDataURL(slice);
                });
                if (!bridge.writeDownloadChunk(reqId, b64)) throw new Error('Ошибка записи фрагмента');
              }
              if (!bridge.finishChunkedDownload(reqId)) throw new Error('Ошибка завершения записи');
            } catch (err) {
              try { bridge.abortChunkedDownload?.(reqId); } catch (e) {}
              throw err;
            }
          })().catch(() => browserDl());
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
                  if (b64Idx > 5) dataUrl = 'data:' + dataUrl.slice(b64Idx);
                }
                try {
                  bridge.saveDownloadedFile(dataUrl, fname, targetMime);
                  return;
                } catch (err) {}
              }
              browserDl();
            };
            reader.onerror = () => browserDl();
            reader.readAsDataURL(blob);
            return;
          } catch (e) {}
        }

        browserDl();
      },
      createPanel(opts = {}) {
        if (uiCreatedCount >= 8) {
          throw new Error('Превышен лимит панелей и окон плагина (макс. 8)');
        }
        uiCreatedCount++;
        let panelDestroyed = false;
        const panel = document.createElement('div');
        const pos = opts.position || 'bottom';
        panel.className = `wm-plg-panel pos-${pos}`;
        if (opts.width) panel.style.width = typeof opts.width === 'number' ? `${opts.width}px` : opts.width;
        panel.hidden = opts.hidden === true;

        panel.innerHTML = `
          <div class="wm-plg-panel-head">
            <div class="wm-plg-panel-title-wrap">
              <span class="wm-plg-panel-icon">${escapeHtml(opts.icon || record.icon || '🧩')}</span>
              <b class="wm-plg-panel-title">${escapeHtml(opts.title || pluginName)}</b>
            </div>
            <div class="wm-plg-panel-head-acts">
              <button type="button" class="wm-plg-hbtn js-plg-min" title="Свернуть">▼</button>
              <button type="button" class="wm-plg-hbtn js-plg-close" title="Закрыть">✕</button>
            </div>
          </div>
          <div class="wm-plg-panel-body"></div>
        `;

        document.body.appendChild(panel);
        if (window.L) {
          L.DomEvent.disableClickPropagation(panel);
          L.DomEvent.disableScrollPropagation(panel);
        }

        const bodyEl = panel.querySelector('.wm-plg-panel-body');
        const titleEl = panel.querySelector('.wm-plg-panel-title');
        const minBtn = panel.querySelector('.js-plg-min');
        const closeBtn = panel.querySelector('.js-plg-close');

        const panelEntry = {
          pluginId,
          close: () => apiObj.hide()
        };

        const syncBackList = (isVisible) => {
          const idx = openUiPanels.indexOf(panelEntry);
          if (isVisible && idx === -1) openUiPanels.push(panelEntry);
          else if (!isVisible && idx !== -1) openUiPanels.splice(idx, 1);
        };

        minBtn.onclick = () => {
          const collapsed = panel.classList.toggle('collapsed');
          minBtn.textContent = collapsed ? '▲' : '▼';
        };

        closeBtn.onclick = () => {
          apiObj.hide();
          if (typeof opts.onClose === 'function') runSafely('panel.onClose', opts.onClose);
        };

        const apiObj = {
          el: panel,
          body: bodyEl,
          show() {
            panel.hidden = false;
            syncBackList(true);
          },
          hide() {
            panel.hidden = true;
            syncBackList(false);
          },
          isOpen: () => !panel.hidden,
          setTitle(t) { if (titleEl) titleEl.textContent = String(t || ''); },
          destroy() {
            syncBackList(false);
            if (panel.parentNode) panel.parentNode.removeChild(panel);
            if (!panelDestroyed) {
              panelDestroyed = true;
              uiCreatedCount = Math.max(0, uiCreatedCount - 1);
            }
          }
        };

        if (!panel.hidden) syncBackList(true);
        addDisposable(() => apiObj.destroy());
        return apiObj;
      },
      createModal(opts = {}) {
        if (uiCreatedCount >= 8) {
          throw new Error('Превышен лимит панелей и окон плагина (макс. 8)');
        }
        uiCreatedCount++;
        let modalDestroyed = false;
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay wm-plg-modal-overlay';
        overlay.innerHTML = `
          <div class="modal-box ${opts.large ? 'modal-box-large' : ''}">
            <div class="modal-header">
              <h3 class="js-plg-m-title">${escapeHtml((opts.icon || record.icon || '🧩') + ' ' + (opts.title || pluginName))}</h3>
              <button type="button" class="modal-close-x js-plg-m-close">✕</button>
            </div>
            <div class="modal-content-scroll js-plg-m-body" style="max-height: 62vh; padding-right: 4px;"></div>
            <div class="modal-actions js-plg-m-footer" style="margin-top: 10px; justify-content: flex-end;" ${opts.footer === false ? 'hidden' : ''}></div>
          </div>
        `;
        document.body.appendChild(overlay);

        const bodyEl = overlay.querySelector('.js-plg-m-body');
        const footerEl = overlay.querySelector('.js-plg-m-footer');
        const titleEl = overlay.querySelector('.js-plg-m-title');
        const closeBtn = overlay.querySelector('.js-plg-m-close');

        if (typeof opts.footer === 'string' && footerEl) {
          footerEl.innerHTML = opts.footer;
        }

        const modalEntry = {
          pluginId,
          close: (syncHistory = true) => apiObj.close(syncHistory)
        };

        const apiObj = {
          el: overlay,
          body: bodyEl,
          footer: footerEl,
          open() {
            overlay.classList.add('open');
            if (!openUiModals.includes(modalEntry)) openUiModals.push(modalEntry);
            if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState(`plg_${pluginId}`);
          },
          close(syncHistory = true) {
            const wasOpen = overlay.classList.contains('open');
            overlay.classList.remove('open');
            const idx = openUiModals.indexOf(modalEntry);
            if (idx !== -1) openUiModals.splice(idx, 1);
            if (wasOpen && typeof opts.onClose === 'function') runSafely('modal.onClose', opts.onClose);
            if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState(`plg_${pluginId}`);
          },
          isOpen: () => overlay.classList.contains('open'),
          setTitle(t) { if (titleEl) titleEl.textContent = String(t || ''); },
          destroy() {
            const wasOpen = overlay.classList.contains('open');
            overlay.classList.remove('open');
            const idx = openUiModals.indexOf(modalEntry);
            if (idx !== -1) openUiModals.splice(idx, 1);
            if (wasOpen && WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState(`plg_${pluginId}`);
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            if (!modalDestroyed) {
              modalDestroyed = true;
              uiCreatedCount = Math.max(0, uiCreatedCount - 1);
            }
          }
        };

        closeBtn.onclick = () => apiObj.close();
        overlay.addEventListener('click', (e) => {
          if (e.target === overlay) apiObj.close();
        });

        addDisposable(() => apiObj.destroy());
        return apiObj;
      },
      registerMenuButton(opts = {}) {
        const key = `${pluginId}::${sanitizeId(opts.id || 'main')}`;
        const item = {
          key,
          pluginId,
          title: opts.title || pluginName,
          subtitle: opts.subtitle || record.description || 'Пользовательский модуль',
          icon: opts.icon || record.icon || '🧩',
          onClick: () => runAction('menuButton.onClick', opts.onClick || (() => {}))
        };
        registeredMenuActions.set(key, item);
        addPluginLog('ok', pluginId, 'menu', `Добавлена кнопка в Быстрое меню ☰: «${item.title}»`);
        addDisposable(() => {
          registeredMenuActions.delete(key);
          syncQuickMenuDom();
        });
        syncQuickMenuDom();
        return key;
      }
    };

    // --- 11. Сеть ---
    const netApi = {
      async fetchText(url, opts = {}) {
        const timeoutMs = opts.timeoutMs || 8000;
        const method = String(opts.method || 'GET').toUpperCase();
        const extSignal = opts.signal || null;

        const doFetch = async (targetUrl) => {
          if (signal.aborted || (extSignal && extSignal.aborted)) {
            throw new DOMException('Aborted', 'AbortError');
          }
          const ctl = new AbortController();
          const onExt = () => ctl.abort();
          signal.addEventListener('abort', onExt, { once: true });
          if (extSignal) extSignal.addEventListener('abort', onExt, { once: true });
          const tm = setTimeout(() => ctl.abort(), timeoutMs);
          try {
            const resp = await fetch(targetUrl, {
              method,
              headers: opts.headers,
              body: opts.body,
              signal: ctl.signal
            });
            const text = await resp.text();
            if (!resp.ok) {
              const m = text.match(/<remark[^>]*>([\s\S]*?)<\/remark>/i) || text.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
              const detail = m
                ? m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
                : text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
              const err = new Error(`HTTP ${resp.status}${detail ? ': ' + detail : ''}`);
              err.status = resp.status;
              err._httpError = true;
              throw err;
            }
            return text;
          } finally {
            clearTimeout(tm);
            signal.removeEventListener('abort', onExt);
            if (extSignal) extSignal.removeEventListener('abort', onExt);
          }
        };

        try {
          return await doFetch(url);
        } catch (err) {
          const isAbort = signal.aborted || (extSignal && extSignal.aborted) || (err && err.name === 'AbortError');
          // При HTTP-ошибках (400/429/502/504) CORS уже прошёл — прокси не помогут и только скроют ошибку.
          // Прокси (allorigins/codetabs) работают только для GET при сетевой/CORS-ошибке.
          if (isAbort || err._httpError || !opts.corsFallback || method !== 'GET') {
            throw err;
          }
          try {
            return await Promise.any([
              doFetch('https://allorigins.hexlet.app/raw?url=' + encodeURIComponent(url)),
              doFetch('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url))
            ]);
          } catch (proxyErr) {
            throw err;
          }
        }
      },
      async fetchJson(url, opts = {}) {
        const txt = await netApi.fetchText(url, opts);
        return JSON.parse(txt);
      }
    };
    // --- 12. Изолированное хранилище ---
     const tempStorageMap = record.isTemp ? new Map() : null;
    const storageApi = {
      get(key, fallback = null) {
        try {
          if (tempStorageMap) {
            return tempStorageMap.has(key) ? JSON.parse(tempStorageMap.get(key)) : fallback;
          }
          const raw = localStorage.getItem(storagePrefix + key);
          if (raw === null) return fallback;
          return JSON.parse(raw);
        } catch (e) {
          return fallback;
        }
      },
      set(key, val) {
        try {
          const serialized = JSON.stringify(val);
          if (tempStorageMap) {
            tempStorageMap.set(key, serialized);
            return;
          }
          localStorage.setItem(storagePrefix + key, serialized);
        } catch (e) {}
      },
      remove(key) {
        if (tempStorageMap) {
          tempStorageMap.delete(key);
          return;
        }
        try { localStorage.removeItem(storagePrefix + key); } catch (e) {}
      },
      clear() {
        if (tempStorageMap) {
          tempStorageMap.clear();
          return;
        }
        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith(storagePrefix)) localStorage.removeItem(k);
          }
        } catch (e) {}
      }
    };

    // --- 13. Асинхронные хелперы и таймеры ---
    const asyncApi = {
      signal,
      setTimeout(fn, ms) {
        const id = setTimeout(() => {
          if (!signal.aborted) runSafely('setTimeout', fn);
        }, ms);
        addDisposable(() => clearTimeout(id));
        return id;
      },
      setInterval(fn, ms) {
        const safeMs = Math.max(16, Number(ms) || 16);
        const id = setInterval(() => {
          if (!signal.aborted) runSafely('setInterval', fn);
        }, safeMs);
        addDisposable(() => clearInterval(id));
        return id;
      },
      raf(fn) {
        const id = requestAnimationFrame((ts) => {
          if (!signal.aborted) runSafely('raf', fn, ts);
        });
        addDisposable(() => cancelAnimationFrame(id));
        return id;
      },
      runSliced(count, bodyFn, opts = {}) {
        const total = Math.max(0, Math.min(2000000, Math.floor(Number(count) || 0)));
        if (total === 0 || typeof bodyFn !== 'function' || signal.aborted) {
          return Promise.resolve(!signal.aborted);
        }
        const budgetMs = Math.max(4, Math.min(25, Number(opts.budgetMs) || 12));
        let ch = null;
        const yieldFn = typeof MessageChannel === 'function'
          ? (() => {
              ch = new MessageChannel();
              const q = [];
              ch.port1.onmessage = () => { const f = q.shift(); if (f) f(); };
              return (f) => { q.push(f); ch.port2.postMessage(0); };
            })()
          : (f) => setTimeout(f, 0);

        const closeChannel = () => {
          if (ch) {
            try { ch.port1.onmessage = null; ch.port1.close(); ch.port2.close(); } catch (e) {}
            ch = null;
          }
        };

        return new Promise((resolve, reject) => {
          let i = 0;
          let finished = false;
          const finishOk = (val) => {
            if (finished) return;
            finished = true;
            signal.removeEventListener('abort', onAbort);
            closeChannel();
            resolve(val);
          };
          const finishErr = (err) => {
            if (finished) return;
            finished = true;
            signal.removeEventListener('abort', onAbort);
            closeChannel();
            reportPluginError('runSliced', err);
            reject(err);
          };
          const onAbort = () => finishOk(false);
          signal.addEventListener('abort', onAbort, { once: true });

          const step = () => {
            if (finished || signal.aborted) return finishOk(false);
            const t0 = performance.now();
            try {
              while (i < total) {
                if (signal.aborted) return finishOk(false);
                bodyFn(i++);
                if ((i & 7) === 0 && (performance.now() - t0) > budgetMs) break;
              }
              if (typeof opts.onProgress === 'function' && !signal.aborted) {
                opts.onProgress(i, total);
              }
            } catch (err) {
              return finishErr(err);
            }
            if (i >= total) return finishOk(true);
            yieldFn(step);
          };
          step();
        });
      }

    };

    // --- 14. Почва (SoilGrids + офлайн-кэш) ---
    const soilApi = {
      isAvailable: () => !!((WM.soil && WM.soil.getSoilGrids) || (WM.offlineArea && WM.offlineArea.getCachedSoil)),
      async getAt(lat, lng) {
        if (WM.soil && typeof WM.soil.getSoilGrids === 'function') {
          return await WM.soil.getSoilGrids(lat, lng, signal);
        }
        if (WM.offlineArea && typeof WM.offlineArea.getCachedSoil === 'function') {
          return await WM.offlineArea.getCachedSoil(lat, lng);
        }
        return null;
      },
      async getCached(lat, lng, maxDistM) {
        if (WM.offlineArea && typeof WM.offlineArea.getCachedSoil === 'function') {
          return await WM.offlineArea.getCachedSoil(lat, lng, maxDistM);
        }
        return null;
      },
      async getLandCover(lat, lng) {
        if (!WM.soil || typeof WM.soil.getLandCover !== 'function') return null;
        return await WM.soil.getLandCover(lat, lng, signal);
      },
      async getTerrain(lat, lng) {
        if (!WM.soil || typeof WM.soil.getTerrain !== 'function') return null;
        return await WM.soil.getTerrain(lat, lng, signal);
      },
      async fetchAgro(lat, lng) {
        if (!WM.soil || typeof WM.soil.fetchAgro !== 'function') return null;
        return await WM.soil.fetchAgro(lat, lng, signal);
      },
      assessMoisture(hydro, agro) {
        if (!WM.soil || typeof WM.soil.assessMoisture !== 'function') return null;
        return WM.soil.assessMoisture(hydro, agro);
      },
      matchBiotopes(soil, terrain, moist, lat, lng, lc) {
        if (!WM.soil || typeof WM.soil.matchBiotopes !== 'function') return [];
        return WM.soil.matchBiotopes(soil, terrain, moist, lat, lng, lc);
      },
      computeFungalIndex(soil, agro, terrain, moist, month, lc) {
        if (!WM.soil || typeof WM.soil.computeFungalIndex !== 'function') return null;
        return WM.soil.computeFungalIndex(soil, agro, terrain, moist, month, lc);
      },
      whereToGo(ctx) {
        if (!WM.soil || typeof WM.soil.whereToGo !== 'function') return '';
        return WM.soil.whereToGo(ctx);
      },
      getBiotopes() {
        if (!WM.soil || !Array.isArray(WM.soil.BIOTOPES)) return [];
        try {
          return JSON.parse(JSON.stringify(WM.soil.BIOTOPES));
        } catch (e) {
          return WM.soil.BIOTOPES.slice();
        }
      },
      get BIOTOPES() {
        return soilApi.getBiotopes();
      },
      computeHydroProps(sandPct, clayPct, socGkg = 30, bdodVal = null, orgIdx = null) {
        if (!WM.soil || typeof WM.soil.computeHydroProps !== 'function') return null;
        return WM.soil.computeHydroProps(sandPct, clayPct, socGkg, bdodVal, orgIdx);
      },
      usdaTexture(sand, clay, silt) {
        if (!WM.soil || typeof WM.soil.usdaTexture !== 'function') return null;
        return WM.soil.usdaTexture(sand, clay, silt);
      },
      interpretPh(ph) {
        if (!WM.soil || typeof WM.soil.interpretPh !== 'function') return null;
        return WM.soil.interpretPh(ph);
      },
      interpretHumus(socGkg) {
        if (!WM.soil || typeof WM.soil.interpretHumus !== 'function') return null;
        return WM.soil.interpretHumus(socGkg);
      },
      interpretCN(cn) {
        if (!WM.soil || typeof WM.soil.interpretCN !== 'function') return null;
        return WM.soil.interpretCN(cn);
      },
      interpretNitrogen(n) {
        if (!WM.soil || typeof WM.soil.interpretNitrogen !== 'function') return null;
        return WM.soil.interpretNitrogen(n);
      },
      interpretCec(cec) {
        if (!WM.soil || typeof WM.soil.interpretCec !== 'function') return '';
        return WM.soil.interpretCec(cec);
      },
      interpretStoniness(cfvo) {
        if (!WM.soil || typeof WM.soil.interpretStoniness !== 'function') return '';
        return WM.soil.interpretStoniness(cfvo);
      },
      aspectInfo(deg) {
        if (!WM.soil || typeof WM.soil.aspectInfo !== 'function') return null;
        return WM.soil.aspectInfo(deg);
      },
      seasonOfMonth(month) {
        if (!WM.soil || typeof WM.soil.seasonOfMonth !== 'function') return null;
        return WM.soil.seasonOfMonth(month);
      },
      openDiagnosis(lat, lng) {
        if (WM.soil && typeof WM.soil.runDiagnosisForCoords === 'function') {
          WM.soil.runDiagnosisForCoords(lat, lng);
        }
      }
    };

    // --- 17. Геодезия, парсинг координат и iNaturalist ---
    const normPts = (pts) => (Array.isArray(pts) ? pts : []).map(p =>
      Array.isArray(p)
        ? [Number(p[0]), Number(p[1])]
        : [Number(p.lat), Number(p.lng !== undefined ? p.lng : p.lon)]
    );

    const geoApi = {
      parseCoordinates(input) {
        return (WM.geo && typeof WM.geo.parseCoordinates === 'function')
          ? WM.geo.parseCoordinates(input)
          : null;
      },
      pointInPoly(lat, lng, pts) {
        if (!WM.geo || typeof WM.geo.pointInPoly !== 'function') return false;
        return WM.geo.pointInPoly(lat, lng, normPts(pts));
      },
      bboxOf(pts) {
        if (!WM.geo || typeof WM.geo.bboxOf !== 'function') return null;
        return WM.geo.bboxOf(normPts(pts));
      },
      areaOf(pts) {
        const ring = normPts(pts).filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
        if (ring.length < 3) return 0;
        const R = 6378137;
        const RAD = Math.PI / 180;
        let area = 0;
        for (let i = 0; i < ring.length; i++) {
          const p1 = ring[i];
          const p2 = ring[(i + 1) % ring.length];
          area += ((p2[1] - p1[1]) * RAD) *
            (2 + Math.sin(p1[0] * RAD) + Math.sin(p2[0] * RAD));
        }
        return Math.abs(area * R * R * 0.5);
      },
      tileBBox: (x, y, z) => (WM.geo && WM.geo.tileBBox) ? WM.geo.tileBBox(x, y, z) : null,
      tilesFor: (bounds, z, max = 32) => (WM.geo && WM.geo.tilesFor) ? WM.geo.tilesFor(bounds, z, max) : [],
      getTimezone(latOrPt, lng) {
        return lookupTimezone(latOrPt, lng);
      }
    };

    const inatApi = {
      isAvailable: () => !!WM.inat && (!WM.getLayersPanelVis || WM.getLayersPanelVis().canopy !== false),
      isEnabled: () => !!(WM.inat && WM.inat.getConfig && WM.inat.getConfig().enabled),
      getConfig: () => (WM.inat && WM.inat.getConfig) ? { ...WM.inat.getConfig() } : null,
      enable() {
        if (signal.aborted || !WM.inat || typeof WM.inat.enable !== 'function') return false;
        if (WM.getLayersPanelVis && WM.getLayersPanelVis().canopy === false) return false;
        return WM.inat.enable() !== false;
      },
      disable() {
        if (signal.aborted || !WM.inat || typeof WM.inat.disable !== 'function') return false;
        WM.inat.disable();
        return true;
      },
      setConfig(patch) {
        if (signal.aborted || !WM.inat || typeof WM.inat.setConfig !== 'function') return false;
        if (!patch || typeof patch !== 'object') return false;
        const cleanPatch = { ...patch };
        if (cleanPatch.enabled && WM.getLayersPanelVis && WM.getLayersPanelVis().canopy === false) {
          cleanPatch.enabled = false;
        }
        WM.inat.setConfig(cleanPatch);
        return true;
      },
      refresh() {
        if (signal.aborted || !WM.inat || typeof WM.inat.refresh !== 'function') return false;
        WM.inat.refresh();
        return true;
      },
      getActiveObservations() {
        if (!WM.inat || typeof WM.inat.getActiveObservations !== 'function') return [];
        return WM.inat.getActiveObservations();
      },
      async fetchObservationFullDetails(obsId) {
        if (signal.aborted || !obsId || !WM.inat || typeof WM.inat.fetchObservationFullDetails !== 'function') return null;
        const res = await WM.inat.fetchObservationFullDetails(obsId);
        return signal.aborted ? null : res;
      },
      async fetchTaxonFullDetails(taxonId) {
        if (signal.aborted || !taxonId || !WM.inat || typeof WM.inat.fetchTaxonFullDetails !== 'function') return null;
        const res = await WM.inat.fetchTaxonFullDetails(taxonId);
        return signal.aborted ? null : res;
      },
      async fetchTaxonMapLayers(taxonId) {
        const empty = { ranges: false, geomodel: false, geomodel_comparison: false, geomodel_taxon_range: false };
        if (signal.aborted || !taxonId || !WM.inat || typeof WM.inat.fetchTaxonMapLayers !== 'function') return empty;
        const res = await WM.inat.fetchTaxonMapLayers(taxonId);
        return signal.aborted ? empty : res;
      },
      async searchTaxa(query) {
        if (!WM.inat || typeof WM.inat.fetchTaxaAutocomplete !== 'function') return [];
        return await WM.inat.fetchTaxaAutocomplete(query, signal);
      },
      async searchObservations(query, scope = 'global', taxon = null) {
        if (!WM.inat || typeof WM.inat.searchObservations !== 'function') return { results: [], total: 0 };
        return await WM.inat.searchObservations(query, scope, taxon);
      },
      async suggestAround(lat, lng, month = null, iconic = 'all') {
        if (!WM.inat || typeof WM.inat.fetchSmartSuggestions !== 'function') return { results: [], total: 0 };
        return await WM.inat.fetchSmartSuggestions({ lat, lng }, month, iconic);
      },
      async getSeasonality(taxonId) {
        if (!WM.inat || typeof WM.inat.fetchSeasonalityHistogram !== 'function') return null;
        return await WM.inat.fetchSeasonalityHistogram(taxonId);
      },
      async getSimilarSpecies(taxonId) {
        if (!WM.inat || typeof WM.inat.fetchSimilarSpecies !== 'function') return [];
        return await WM.inat.fetchSimilarSpecies(taxonId);
      },
      filterOnMap(query, taxon = null) {
        if (signal.aborted || !WM.inat || typeof WM.inat.applyFilterToMap !== 'function') return;
        WM.inat.applyFilterToMap(query, taxon);
      },
      clearMapFilter() {
        if (signal.aborted || !WM.inat || typeof WM.inat.clearMapFilter !== 'function') return;
        WM.inat.clearMapFilter();
      },
      showRange(taxon, type = 'geomodel') {
        if (signal.aborted || !WM.inat || typeof WM.inat.showGeomodelForTaxon !== 'function') return;
        WM.inat.showGeomodelForTaxon(taxon, type);
      },
      clearRange() {
        if (WM.inat && typeof WM.inat.clearGeomodel === 'function') WM.inat.clearGeomodel();
      },
      openCard(obs) {
        if (signal.aborted || !obs || !WM.inat || typeof WM.inat.openObservationCard !== 'function') return;
        WM.inat.openObservationCard(obs);
      },
      async openTaxonCard(taxonOrId) {
        if (signal.aborted || !taxonOrId || !WM.inat || typeof WM.inat.openTaxonCard !== 'function') return;
        if (typeof taxonOrId === 'number' || typeof taxonOrId === 'string') {
          const id = Number(taxonOrId);
          if (!Number.isFinite(id) || id <= 0) return;
          const full = typeof WM.inat.fetchTaxonFullDetails === 'function'
            ? await WM.inat.fetchTaxonFullDetails(id)
            : null;
          if (signal.aborted) return;
          WM.inat.openTaxonCard(full || { id, name: `Taxon #${id}` });
          return;
        }
        WM.inat.openTaxonCard(taxonOrId);
      }
    };

    // --- 15. Открытость неба (SVF) и акустика ---
    // --- 15. Открытость неба (SVF) и акустика ---
    const toAnalysisLatLng = (latOrPt, lng) => {
      if (typeof latOrPt === 'number' && typeof lng === 'number') {
        return (isFinite(latOrPt) && isFinite(lng)) ? { lat: latOrPt, lng } : null;
      }
      if (Array.isArray(latOrPt) && latOrPt.length >= 2) {
        const la = Number(latOrPt[0]);
        const ln = Number(latOrPt[1]);
        return (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
      }
      if (latOrPt && typeof latOrPt === 'object') {
        const la = Number(latOrPt.lat);
        const ln = Number(latOrPt.lng !== undefined ? latOrPt.lng : latOrPt.lon);
        return (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
      }
      return null;
    };

    const svfApi = {
      isAvailable: () => !!(WM.skyViewFactor && typeof WM.skyViewFactor.probe === 'function'),
      isActive: () => !!(WM.skyViewFactor && WM.skyViewFactor.isActive && WM.skyViewFactor.isActive()),
      enable(opts = {}) {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.enable !== 'function') return false;
        if (WM.getLayersPanelVis && WM.getLayersPanelVis().analysis === false) return false;
        const cleanOpts = { openPanel: false, ...(opts && typeof opts === 'object' ? opts : {}) };
        return !!WM.skyViewFactor.enable(cleanOpts);
      },
      disable() {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.disable !== 'function') return false;
        if (WM.skyViewFactor.isActive && WM.skyViewFactor.isActive()) {
          WM.skyViewFactor.disable();
        }
        return !(WM.skyViewFactor.isActive && WM.skyViewFactor.isActive());
      },
      toggle(force) {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.toggle !== 'function') return false;
        if (WM.getLayersPanelVis && WM.getLayersPanelVis().analysis === false) return false;
        const cur = !!(WM.skyViewFactor.isActive && WM.skyViewFactor.isActive());
        if (typeof force === 'boolean') {
          if (cur === force) return cur;
          if (force) svfApi.enable({ openPanel: false });
          else svfApi.disable();
          return !!(WM.skyViewFactor.isActive && WM.skyViewFactor.isActive());
        }
        WM.skyViewFactor.toggle();
        return !!(WM.skyViewFactor.isActive && WM.skyViewFactor.isActive());
      },
      getConfig() {
        return (WM.skyViewFactor && typeof WM.skyViewFactor.getConfig === 'function')
          ? WM.skyViewFactor.getConfig()
          : null;
      },
      setConfig(patch) {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.setConfig !== 'function') return false;
        if (!patch || typeof patch !== 'object') return false;
        const cleanPatch = { ...patch };
        delete cleanPatch.enabled;
        WM.skyViewFactor.setConfig(cleanPatch);
        return true;
      },
      probe(latOrPt, lng) {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.probe !== 'function') return null;
        const pt = toAnalysisLatLng(latOrPt, lng);
        if (!pt) return null;
        return WM.skyViewFactor.probe(pt);
      },
      async showProbe(latOrPt, lng) {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.showProbe !== 'function') return null;
        const pt = toAnalysisLatLng(latOrPt, lng);
        if (!pt) return null;
        const res = await WM.skyViewFactor.showProbe(pt);
        if (signal.aborted) {
          if (typeof WM.skyViewFactor.closeProbePopup === 'function') {
            try { WM.skyViewFactor.closeProbePopup(); } catch (e) {}
          }
          return null;
        }
        return res;
      },
      async renderTileForExport(coordsOrZ, xArg, yArg) {
        if (signal.aborted || !WM.skyViewFactor || typeof WM.skyViewFactor.renderTileForExport !== 'function') return null;
        const coords = (coordsOrZ && typeof coordsOrZ === 'object')
          ? { z: Math.round(Number(coordsOrZ.z)), x: Math.floor(Number(coordsOrZ.x)), y: Math.floor(Number(coordsOrZ.y)) }
          : { z: Math.round(Number(coordsOrZ)), x: Math.floor(Number(xArg)), y: Math.floor(Number(yArg)) };
        if (!Number.isFinite(coords.z) || !Number.isFinite(coords.x) || !Number.isFinite(coords.y)) return null;
        if (coords.z < 0 || coords.z > 22) return null;
        const n = 1 << coords.z;
        if (coords.y < 0 || coords.y >= n) return null;
        coords.x = ((coords.x % n) + n) % n;
        const canvas = await WM.skyViewFactor.renderTileForExport(coords);
        return signal.aborted ? null : (canvas || null);
      }
    };

    const audibilityApi = {
      isAvailable: () => !!WM.audibility,
      isActive: () => !!(WM.audibility && WM.audibility.isActive && WM.audibility.isActive()),
      toggle(force) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.toggle !== 'function') return false;
        if (WM.getLayersPanelVis && WM.getLayersPanelVis().analysis === false) return false;
        const cur = !!(WM.audibility.isActive && WM.audibility.isActive());
        if (typeof force === 'boolean' && cur === force) return cur;
        WM.audibility.toggle();
        return !!(WM.audibility.isActive && WM.audibility.isActive());
      },
      openPanel() {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.openPanel !== 'function') return false;
        WM.audibility.openPanel();
        return true;
      },
      setObserver(latOrPt, lng) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.setObserver !== 'function') return false;
        if (WM.getLayersPanelVis && WM.getLayersPanelVis().analysis === false) return false;
        const pt = toAnalysisLatLng(latOrPt, lng);
        if (!pt) return false;
        WM.audibility.setObserver(pt);
        return true;
      },
      setMode(mode) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.setMode !== 'function') return false;
        if (mode !== 'hear' && mode !== 'emit') return false;
        WM.audibility.setMode(mode);
        return true;
      },
      setVolumeDb(db) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.setVolumeDb !== 'function') return;
        WM.audibility.setVolumeDb(db);
      },
      setRadiusKm(km) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.setRadiusKm !== 'function') return;
        WM.audibility.setRadiusKm(km);
      },
      setFactors(factors) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.setFactors !== 'function') return false;
        if (!factors || typeof factors !== 'object') return false;
        WM.audibility.setFactors(factors);
        return true;
      },
      async whenIdle() {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.whenIdle !== 'function') return false;
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            signal.removeEventListener('abort', finish);
            resolve();
          };
          signal.addEventListener('abort', finish, { once: true });
          Promise.resolve(WM.audibility.whenIdle()).then(finish, finish);
        });
        return !signal.aborted;
      },
      getSettings() {
        return (WM.audibility && typeof WM.audibility.getSettings === 'function')
          ? WM.audibility.getSettings()
          : null;
      },
      getHints(mode) {
        return (WM.audibility && typeof WM.audibility.getHints === 'function')
          ? WM.audibility.getHints(mode)
          : [];
      },
      getWeatherPresets() {
        return (WM.audibility && typeof WM.audibility.getWeatherPresets === 'function')
          ? WM.audibility.getWeatherPresets()
          : [];
      },
      probe(latOrPt, lng) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.probe !== 'function') return null;
        if (!WM.audibility.isActive || !WM.audibility.isActive()) return null;
        const pt = toAnalysisLatLng(latOrPt, lng);
        if (!pt) return null;
        return WM.audibility.probe(pt);
      },
      showProbe(latOrPt, lng) {
        if (signal.aborted || !WM.audibility || typeof WM.audibility.showProbe !== 'function') return null;
        if (!WM.audibility.isActive || !WM.audibility.isActive()) return null;
        const pt = toAnalysisLatLng(latOrPt, lng);
        if (!pt) return null;
        return WM.audibility.showProbe(pt);
      },
      getEnvironment() {
        return (WM.audibility && WM.audibility.getEnvironment) ? WM.audibility.getEnvironment() : null;
      }
    };

    const toVsLatLng = (latOrPt, lng) => {
      if (typeof latOrPt === 'number' && typeof lng === 'number') return { lat: latOrPt, lng };
      if (latOrPt && typeof latOrPt === 'object' && !Array.isArray(latOrPt) && latOrPt.lat != null && latOrPt.lng == null && latOrPt.lon != null) {
        return { lat: latOrPt.lat, lng: latOrPt.lon };
      }
      return latOrPt;
    };

    const viewshedApi = {
      isAvailable: () => !!WM.viewshed,
      isActive: () => !!(WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()),
      toggle(force) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.toggle !== 'function') return false;
        const cur = !!(WM.viewshed.isActive && WM.viewshed.isActive());
        if (typeof force === 'boolean' && cur === force) return cur;
        WM.viewshed.toggle();
        return !!(WM.viewshed.isActive && WM.viewshed.isActive());
      },
      setObserver(latOrPt, lng) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.setObserver !== 'function') return false;
        if (WM.getLayersPanelVis && WM.getLayersPanelVis().analysis === false) return false;
        const pt = toVsLatLng(latOrPt, lng);
        if (!pt) return false;
        WM.viewshed.setObserver(pt);
        return true;
      },
      getOriginMode: () => (WM.viewshed && WM.viewshed.getOriginMode) ? WM.viewshed.getOriginMode() : null,
      setOriginMode(mode) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.setOriginMode !== 'function') return false;
        if (mode !== 'manual' && mode !== 'center' && mode !== 'gps') return false;
        WM.viewshed.setOriginMode(mode);
        return true;
      },
      setRadiusKm(km) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.setRadiusKm !== 'function') return;
        WM.viewshed.setRadiusKm(km);
      },
      setTargetHeight(h) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.setTargetHeight !== 'function') return;
        WM.viewshed.setTargetHeight(h);
      },
      setEyeHeight(h) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.setEyeHeight !== 'function') return;
        WM.viewshed.setEyeHeight(h);
      },
      async whenIdle() {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.whenIdle !== 'function') return false;
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            signal.removeEventListener('abort', finish);
            resolve();
          };
          signal.addEventListener('abort', finish, { once: true });
          Promise.resolve(WM.viewshed.whenIdle()).then(finish, finish);
        });
        return !signal.aborted;
      },
      probe(latOrPt, lng) {
        if (!WM.viewshed || typeof WM.viewshed.probe !== 'function') return null;
        if (!WM.viewshed.isActive || !WM.viewshed.isActive()) return null;
        const pt = toVsLatLng(latOrPt, lng);
        if (!pt) return null;
        return WM.viewshed.probe(pt);
      },
      showProbe(latOrPt, lng) {
        if (signal.aborted || !WM.viewshed || typeof WM.viewshed.showProbe !== 'function') return null;
        if (!WM.viewshed.isActive || !WM.viewshed.isActive()) return null;
        const pt = toVsLatLng(latOrPt, lng);
        if (!pt) return null;
        return WM.viewshed.showProbe(pt);
      },
      getEnvironment() {
        return (WM.viewshed && typeof WM.viewshed.getEnvironment === 'function')
          ? WM.viewshed.getEnvironment()
          : null;
      },
      getSettings() {
        return (WM.viewshed && typeof WM.viewshed.getSettings === 'function')
          ? WM.viewshed.getSettings()
          : null;
      }
    };

    // --- 16. Кадастр НСПД ---
    // --- 16. Кадастр НСПД ---
    const toCadLatLng = (latOrPt, lng) => {
      if (typeof latOrPt === 'number' && typeof lng === 'number') return { lat: latOrPt, lng };
      if (Array.isArray(latOrPt) && latOrPt.length >= 2) {
        const la = Number(latOrPt[0]);
        const ln = Number(latOrPt[1]);
        return (isFinite(la) && isFinite(ln)) ? { lat: la, lng: ln } : null;
      }
      if (latOrPt && typeof latOrPt === 'object') {
        const la = Number(latOrPt.lat);
        const ln = Number(latOrPt.lng !== undefined ? latOrPt.lng : latOrPt.lon);
        if (isFinite(la) && isFinite(ln)) return { lat: la, lng: ln };
      }
      return null;
    };

    const cadastreApi = {
      isAvailable: () => !!(WM.cadastre && (!WM.cadastre.isEnabled || WM.cadastre.isEnabled())),
      isLayerActive: (id) => !!(WM.cadastre && WM.cadastre.isLayerActive && WM.cadastre.isLayerActive(id)),
      enableLayer(id) {
        if (signal.aborted || !cadastreApi.isAvailable() || typeof WM.cadastre.enableLayer !== 'function') return false;
        return WM.cadastre.enableLayer(id) !== false;
      },
      disableLayer(id) {
        if (signal.aborted || !cadastreApi.isAvailable() || typeof WM.cadastre.disableLayer !== 'function') return false;
        return WM.cadastre.disableLayer(id) !== false;
      },
      toggleLayer(id) {
        if (signal.aborted || !cadastreApi.isAvailable() || typeof WM.cadastre.toggleLayer !== 'function') return false;
        return !!WM.cadastre.toggleLayer(id);
      },
      setActiveLayers(ids) {
        if (signal.aborted || !cadastreApi.isAvailable() || typeof WM.cadastre.setActiveLayers !== 'function') return false;
        WM.cadastre.setActiveLayers(ids);
        return true;
      },
      applyPreset(id) {
        if (signal.aborted || !cadastreApi.isAvailable() || typeof WM.cadastre.applyPreset !== 'function') return false;
        return WM.cadastre.applyPreset(id) !== false;
      },
      getPresets: () => (WM.cadastre && WM.cadastre.getPresets) ? WM.cadastre.getPresets() : [],
      disableAll() {
        if (signal.aborted || !WM.cadastre || typeof WM.cadastre.disableAll !== 'function') return false;
        return WM.cadastre.disableAll() !== false;
      },
      async search(query, thematicId = '1') {
        if (signal.aborted || !WM.cadastre || typeof WM.cadastre.search !== 'function') return [];
        return await WM.cadastre.search(query, thematicId);
      },
      async queryAt(latOrPt, lngOrOpts, optsArg) {
        if (signal.aborted || !WM.cadastre) return [];
        let pt, opts;
        if (typeof latOrPt === 'number' && typeof lngOrOpts === 'number') {
          pt = { lat: latOrPt, lng: lngOrOpts };
          opts = (optsArg && typeof optsArg === 'object') ? { ...optsArg } : {};
        } else {
          pt = toCadLatLng(latOrPt);
          opts = (lngOrOpts && typeof lngOrOpts === 'object') ? { ...lngOrOpts } : {};
        }
        if (!pt) return [];

        let effSig = signal;
        let ctl = null;
        let onAbort = null;
        if (opts.signal) {
          if (opts.signal.aborted) return [];
          ctl = new AbortController();
          onAbort = () => ctl.abort();
          signal.addEventListener('abort', onAbort, { once: true });
          opts.signal.addEventListener('abort', onAbort, { once: true });
          effSig = ctl.signal;
        }
        try {
          if (typeof WM.cadastre.queryAt === 'function') {
            return await WM.cadastre.queryAt(pt, { ...opts, signal: effSig });
          }
          if (typeof WM.cadastre.inspectAt === 'function') {
            return await WM.cadastre.inspectAt(pt, { ...opts, openUi: false, signal: effSig });
          }
          return [];
        } finally {
          if (onAbort) {
            signal.removeEventListener('abort', onAbort);
            opts.signal.removeEventListener('abort', onAbort);
          }
        }
      },
      async inspectAt(latOrPt, lngOrOpts, optsArg) {
        if (signal.aborted || !WM.cadastre || typeof WM.cadastre.inspectAt !== 'function') return [];
        let pt, opts;
        if (typeof latOrPt === 'number' && typeof lngOrOpts === 'number') {
          pt = { lat: latOrPt, lng: lngOrOpts };
          opts = (optsArg && typeof optsArg === 'object') ? { ...optsArg } : {};
        } else {
          pt = toCadLatLng(latOrPt);
          opts = (lngOrOpts && typeof lngOrOpts === 'object') ? { ...lngOrOpts } : {};
        }
        if (!pt) return [];
        if (opts.openUi === false) {
          return await cadastreApi.queryAt(pt, opts);
        }
        return await WM.cadastre.inspectAt(pt, opts);
      },
      async intersectPolygon(polygonOrGeoJson, categoryIds = null, label = 'Плагин полигон') {
        if (signal.aborted || !WM.cadastre || typeof WM.cadastre.intersectPolygon !== 'function') return [];
        return await WM.cadastre.intersectPolygon(polygonOrGeoJson, categoryIds, label);
      },
      getCatalog: () => (WM.cadastre && WM.cadastre.getCatalog) ? WM.cadastre.getCatalog() : [],
      getIntersectCategories: () => (WM.cadastre && WM.cadastre.getIntersectCategories)
        ? WM.cadastre.getIntersectCategories() : [],
      getActiveLayers: () => (WM.cadastre && WM.cadastre.getActiveLayers) ? WM.cadastre.getActiveLayers() : [],
      clearHighlight() {
        if (WM.cadastre && typeof WM.cadastre.clearHighlight === 'function') WM.cadastre.clearHighlight();
      },
      buildKml(items, docTitle = 'Кадастр НСПД') {
        if (!WM.cadastre || typeof WM.cadastre.buildKml !== 'function') return '';
        const list = Array.isArray(items) ? items : (items ? [items] : []);
        return WM.cadastre.buildKml(list, docTitle);
      },
      exportKmz: (items, fileName, docTitle) => (WM.cadastre && WM.cadastre.exportKmz)
        ? WM.cadastre.exportKmz(items, fileName, docTitle) : false
    };

    // --- 18. Экспорт области карты, DEM и изолиний ---
    const toExportBounds = (b) => {
      const src = b || mapApi.getBounds();
      if (!src) return null;
      if (src.leafletBounds && typeof src.leafletBounds.getWest === 'function') {
        return {
          w: src.leafletBounds.getWest(),
          s: src.leafletBounds.getSouth(),
          e: src.leafletBounds.getEast(),
          n: src.leafletBounds.getNorth()
        };
      }
      if (typeof src.getWest === 'function') {
        return { w: src.getWest(), s: src.getSouth(), e: src.getEast(), n: src.getNorth() };
      }
      return {
        w: Number(src.w ?? src.west),
        s: Number(src.s ?? src.south),
        e: Number(src.e ?? src.east),
        n: Number(src.n ?? src.north)
      };
    };

    const runExportOp = async (fnName, bounds, zoom, opts = {}) => {
      if (!WM.exportArea || typeof WM.exportArea[fnName] !== 'function') {
        throw new Error('Модуль экспорта карты (WM.exportArea) недоступен');
      }
      if (signal.aborted) return { aborted: true };
      const b = toExportBounds(bounds);
      const z = zoom != null ? Math.round(Number(zoom)) : Math.round(mapApi.getZoom());
      const ctl = new AbortController();
      const onExt = () => ctl.abort();
      signal.addEventListener('abort', onExt, { once: true });
      if (opts.signal) opts.signal.addEventListener('abort', onExt, { once: true });
      try {
        const onProg = typeof opts.onProgress === 'function'
          ? (pct, text) => { if (!ctl.signal.aborted) opts.onProgress(pct, text); }
          : undefined;
        return await WM.exportArea[fnName](b, z, opts, ctl.signal, onProg);
      } finally {
        signal.removeEventListener('abort', onExt);
        if (opts.signal) opts.signal.removeEventListener('abort', onExt);
      }
    };

    const exportApi = {
      isAvailable: () => !!(WM.exportArea && WM.exportArea._loaded),
      isGeoTiffAvailable: () => !!window.GeoTIFF,
      open(opts = {}) {
        if (!WM.exportArea || typeof WM.exportArea.open !== 'function') return false;
        const cleanOpts = { ...opts };
        if (opts.bounds) cleanOpts.bounds = toExportBounds(opts.bounds);
        WM.exportArea.open(cleanOpts);
        return true;
      },
      close() {
        if (WM.exportArea && typeof WM.exportArea.close === 'function') WM.exportArea.close();
      },
      startRectSelection() {
        if (WM.exportArea && typeof WM.exportArea.startRectSelection === 'function') WM.exportArea.startRectSelection();
      },
      cancelRectSelection() {
        if (WM.exportArea && typeof WM.exportArea.cancelRectSelection === 'function') WM.exportArea.cancelRectSelection();
      },
      getSelectedBounds: () => (WM.exportArea && WM.exportArea.getSelectedBounds) ? WM.exportArea.getSelectedBounds() : null,
      setSelectedBounds(bounds) {
        if (WM.exportArea && WM.exportArea.setSelectedBounds) WM.exportArea.setSelectedBounds(toExportBounds(bounds));
      },
      estimate(bounds, zoom) {
        if (!WM.exportArea || typeof WM.exportArea.estimate !== 'function') return null;
        return WM.exportArea.estimate(toExportBounds(bounds), zoom != null ? Math.round(Number(zoom)) : Math.round(mapApi.getZoom()));
      },
      exportBaseMap: (bounds, zoom, opts) => runExportOp('exportBaseMap', bounds, zoom, opts),
      exportDem: (bounds, zoom, opts) => runExportOp('exportDem', bounds, zoom, opts),
      exportContours: (bounds, zoom, opts) => runExportOp('exportContours', bounds, zoom, opts),
      exportArtisticMap: (bounds, zoom, opts) => runExportOp('exportArtisticMap', bounds, zoom, opts)
    };

    // --- 19. Питание, фон APK и жизненный цикл (sdk.power) ---
    let isBgModeActive = false;
    let isKeepScreenOnActive = false;

    const powerApi = {
      isApk: () => !!(window.AndroidBridge || window.Capacitor),
      isBackgroundSupported: () => !!(window.AndroidBridge && typeof window.AndroidBridge.setBackgroundTrackingState === 'function'),
      isHidden: () => Boolean(document.hidden),
      isBackgroundModeActive: () => isBgModeActive,
      isKeepScreenOn: () => isKeepScreenOnActive,
      setBackgroundMode(enabled) {
        const want = !!enabled;
        if (signal.aborted && want) return false;
        if (want === isBgModeActive) return isBgModeActive;
        isBgModeActive = want;
        if (typeof WM.setBackgroundWorkSubscribersCount === 'function') {
          WM.setBackgroundWorkSubscribersCount(want ? 1 : -1);
        } else if (window.AndroidBridge && typeof window.AndroidBridge.setBackgroundTrackingState === 'function') {
          try { window.AndroidBridge.setBackgroundTrackingState(want); } catch (e) {}
        }
        return isBgModeActive;
      },
      setKeepScreenOn(enabled) {
        const want = !!enabled;
        if (signal.aborted && want) return false;
        if (want === isKeepScreenOnActive) return isKeepScreenOnActive;
        isKeepScreenOnActive = want;
        if (typeof WM.setWakeLockSubscribersCount === 'function') {
          WM.setWakeLockSubscribersCount(want ? 1 : -1);
        }
        return isKeepScreenOnActive;
      },
      onVisibilityChange(handler) {
        if (typeof handler !== 'function') return () => {};
        let active = true;
        const onVis = () => {
          if (!active || signal.aborted) return;
          runSafely('power.onVisibilityChange', handler, {
            hidden: Boolean(document.hidden),
            visibilityState: document.visibilityState
          });
        };
        document.addEventListener('visibilitychange', onVis);
        const off = () => {
          if (!active) return;
          active = false;
          document.removeEventListener('visibilitychange', onVis);
        };
        addDisposable(off);
        return off;
      },
      async getBattery() {
        if (!navigator || typeof navigator.getBattery !== 'function') return null;
        try {
          const b = await navigator.getBattery();
          if (!b) return null;
          return {
            level: b.level,
            charging: !!b.charging,
            chargingTime: b.chargingTime,
            dischargingTime: b.dischargingTime
          };
        } catch (e) {
          return null;
        }
      }
    };

    addDisposable(() => {
      if (isBgModeActive) {
        isBgModeActive = false;
        if (typeof WM.setBackgroundWorkSubscribersCount === 'function') {
          WM.setBackgroundWorkSubscribersCount(-1);
        }
      }
      if (isKeepScreenOnActive) {
        isKeepScreenOnActive = false;
        if (typeof WM.setWakeLockSubscribersCount === 'function') {
          WM.setWakeLockSubscribersCount(-1);
        }
      }
    });

    // --- 20. Озвучка (TTS), звуковые сигналы и MediaSession (sdk.speech) ---
    const webSpeechSupported = !!(
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function'
    );
    const audioPlaybackSupported = typeof Audio === 'function';
    const SILENT_WAV_DATA_URI = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

    const STREAM_ELEMENTS_VOICES = [
      { voice: 'Maxim', lang: 'ru-RU', gender: 'male', label: 'Maxim (Русский, муж.)' },
      { voice: 'Tatyana', lang: 'ru-RU', gender: 'female', label: 'Tatyana (Русский, жен.)' },
      { voice: 'Brian', lang: 'en-GB', gender: 'male', label: 'Brian (English UK, male)' },
      { voice: 'Amy', lang: 'en-GB', gender: 'female', label: 'Amy (English UK, female)' },
      { voice: 'Emma', lang: 'en-GB', gender: 'female', label: 'Emma (English UK, female)' },
      { voice: 'Matthew', lang: 'en-US', gender: 'male', label: 'Matthew (English US, male)' },
      { voice: 'Joanna', lang: 'en-US', gender: 'female', label: 'Joanna (English US, female)' },
      { voice: 'Ivy', lang: 'en-US', gender: 'female', label: 'Ivy (English US, female)' },
      { voice: 'Justin', lang: 'en-US', gender: 'male', label: 'Justin (English US, male)' },
      { voice: 'Kendra', lang: 'en-US', gender: 'female', label: 'Kendra (English US, female)' },
      { voice: 'Salli', lang: 'en-US', gender: 'female', label: 'Salli (English US, female)' },
      { voice: 'Joey', lang: 'en-US', gender: 'male', label: 'Joey (English US, male)' },
      { voice: 'Russell', lang: 'en-AU', gender: 'male', label: 'Russell (English AU, male)' },
      { voice: 'Nicole', lang: 'en-AU', gender: 'female', label: 'Nicole (English AU, female)' },
      { voice: 'Hans', lang: 'de-DE', gender: 'male', label: 'Hans (Deutsch, male)' },
      { voice: 'Vicki', lang: 'de-DE', gender: 'female', label: 'Vicki (Deutsch, female)' },
      { voice: 'Marlene', lang: 'de-DE', gender: 'female', label: 'Marlene (Deutsch, female)' },
      { voice: 'Mathieu', lang: 'fr-FR', gender: 'male', label: 'Mathieu (Français, male)' },
      { voice: 'Celine', lang: 'fr-FR', gender: 'female', label: 'Celine (Français, female)' },
      { voice: 'Enrique', lang: 'es-ES', gender: 'male', label: 'Enrique (Español, male)' },
      { voice: 'Conchita', lang: 'es-ES', gender: 'female', label: 'Conchita (Español, female)' },
      { voice: 'Miguel', lang: 'es-US', gender: 'male', label: 'Miguel (Español US, male)' },
      { voice: 'Penelope', lang: 'es-US', gender: 'female', label: 'Penelope (Español US, female)' },
      { voice: 'Mia', lang: 'es-MX', gender: 'female', label: 'Mia (Español MX, female)' },
      { voice: 'Giorgio', lang: 'it-IT', gender: 'male', label: 'Giorgio (Italiano, male)' },
      { voice: 'Carla', lang: 'it-IT', gender: 'female', label: 'Carla (Italiano, female)' },
      { voice: 'Jacek', lang: 'pl-PL', gender: 'male', label: 'Jacek (Polski, male)' },
      { voice: 'Ewa', lang: 'pl-PL', gender: 'female', label: 'Ewa (Polski, female)' },
      { voice: 'Maja', lang: 'pl-PL', gender: 'female', label: 'Maja (Polski, female)' },
      { voice: 'Ricardo', lang: 'pt-BR', gender: 'male', label: 'Ricardo (Português, male)' },
      { voice: 'Vitoria', lang: 'pt-BR', gender: 'female', label: 'Vitoria (Português, female)' },
      { voice: 'Filiz', lang: 'tr-TR', gender: 'female', label: 'Filiz (Türkçe, female)' },
      { voice: 'Mizuki', lang: 'ja-JP', gender: 'female', label: 'Mizuki (日本語, female)' },
      { voice: 'Seoyeon', lang: 'ko-KR', gender: 'female', label: 'Seoyeon (한국어, female)' },
      { voice: 'Zhiyu', lang: 'zh-CN', gender: 'female', label: 'Zhiyu (中文, female)' }
    ];

    const GOOGLE_TTS_VOICES = [
      { code: 'ru', lang: 'ru-RU', label: 'Google Translate (Русский)' },
      { code: 'en', lang: 'en-US', label: 'Google Translate (English US)' },
      { code: 'en-GB', lang: 'en-GB', label: 'Google Translate (English UK)' },
      { code: 'uk', lang: 'uk-UA', label: 'Google Translate (Українська)' },
      { code: 'be', lang: 'be-BY', label: 'Google Translate (Беларуская)' },
      { code: 'de', lang: 'de-DE', label: 'Google Translate (Deutsch)' },
      { code: 'fr', lang: 'fr-FR', label: 'Google Translate (Français)' },
      { code: 'es', lang: 'es-ES', label: 'Google Translate (Español)' },
      { code: 'it', lang: 'it-IT', label: 'Google Translate (Italiano)' },
      { code: 'pl', lang: 'pl-PL', label: 'Google Translate (Polski)' },
      { code: 'tr', lang: 'tr-TR', label: 'Google Translate (Türkçe)' },
      { code: 'pt', lang: 'pt-BR', label: 'Google Translate (Português)' },
      { code: 'ar', lang: 'ar-SA', label: 'Google Translate (العربية)' },
      { code: 'zh-CN', lang: 'zh-CN', label: 'Google Translate (中文)' },
      { code: 'ja', lang: 'ja-JP', label: 'Google Translate (日本語)' },
      { code: 'ko', lang: 'ko-KR', label: 'Google Translate (한국어)' },
      { code: 'kk', lang: 'kk-KZ', label: 'Google Translate (Қазақша)' },
      { code: 'ka', lang: 'ka-GE', label: 'Google Translate (ქართული)' },
      { code: 'hy', lang: 'hy-AM', label: 'Google Translate (Հայերեն)' }
    ];

    const YOUDAO_TTS_VOICES = [
      { voice: 'en-US', type: 2, le: 'en', lang: 'en-US', label: 'Youdao (English US)' },
      { voice: 'en-GB', type: 1, le: 'en', lang: 'en-GB', label: 'Youdao (English UK)' },
      { voice: 'ja-JP', type: 3, le: 'jap', lang: 'ja-JP', label: 'Youdao (日本語)' },
      { voice: 'ko-KR', type: 1, le: 'ko', lang: 'ko-KR', label: 'Youdao (한국어)' },
      { voice: 'fr-FR', type: 1, le: 'fr', lang: 'fr-FR', label: 'Youdao (Français)' },
      { voice: 'zh-CN', type: 1, le: 'zh', lang: 'zh-CN', label: 'Youdao (中文)' }
    ];

    let speechSeq = 0;
    let isSpeechBusy = false;
    let currentUtterance = null;
    let speechWatchdog = null;
    let speechResumeTick = null;
    let activeStopResolver = null;
    let sharedAudioEl = null;
    let audioElUnlocked = false;
    let activeAudioCleanup = null;
    let activeBlobUrl = null;
    let audioCtx = null;
    let silentKeepAliveNode = null;
    let isAudioKeepAlive = false;
    let mediaSessionOwned = false;
    let customTtsEngine = null;
    let cachedNativeVoices = [];
    let cachedNativeRawVoices = [];
    let nativeVoicesProbed = false;
    let capTtsBroken = false;
    let abTtsBroken = false;
    const nativeVoiceListeners = new Set();
    const providerCooldowns = new Map();

    const normLangTag = (lang) => String(lang || '').trim().replace(/_/g, '-');

    const matchesLangPrefix = (voiceLang, prefix) => {
      if (!prefix) return true;
      const v = normLangTag(voiceLang).toLowerCase();
      const p = normLangTag(prefix).toLowerCase();
      if (!v) return false;
      if (v === p || v.startsWith(p + '-')) return true;
      if (v.length === 2 && p.startsWith(v + '-')) return true;
      return false;
    };

    const detectWebSpeechProvider = (v) => {
      const name = String(v?.name || '');
      const uri = String(v?.voiceURI || '');
      const full = `${name} ${uri}`;
      if (/natural|online.*\(natural\)/i.test(name)) return 'microsoft-neural';
      if (/microsoft/i.test(full)) return 'microsoft';
      if (/google|com\.google\.android\.tts/i.test(full)) return 'google';
      if (/apple|siri|com\.apple/i.test(full)) return 'apple';
      if (/rhvoice/i.test(full)) return 'rhvoice';
      if (/samsung|com\.samsung/i.test(full)) return 'samsung';
      if (/espeak/i.test(full)) return 'espeak';
      if (/yandex/i.test(full)) return 'yandex';
      return 'system';
    };

    const isNeuralName = (name) => /natural|neural|online|wavenet|studio|enhanced|premium|siri/i.test(String(name || ''));

    const toGoogleLang = (lang) => {
      const norm = normLangTag(lang || 'ru-RU');
      const low = norm.toLowerCase();
      if (low === 'zh-cn' || low === 'zh-hans') return 'zh-CN';
      if (low === 'zh-tw' || low === 'zh-hant') return 'zh-TW';
      if (low === 'en-gb' || low === 'en-au' || low === 'pt-br' || low === 'pt-pt' || low === 'fr-ca' || low === 'es-mx') {
        return norm;
      }
      return low.split('-')[0] || 'ru';
    };

    const splitTtsText = (rawText, maxLen = 180) => {
      const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
      if (!clean) return [];
      if (clean.length <= maxLen) return [clean];

      const sentences = clean.match(/[^.!?\n;]+[.!?\n;]*/g) || [clean];
      const chunks = [];
      let cur = '';

      const pushCur = () => {
        if (cur.trim()) chunks.push(cur.trim());
        cur = '';
      };

      const splitLongPart = (part) => {
        const subParts = part.match(/[^,:\u2014]+[,:\u2014]*/g) || [part];
        for (const sp of subParts) {
          const s = sp.trim();
          if (!s) continue;
          if (s.length <= maxLen) {
            if ((cur ? cur.length + 1 : 0) + s.length <= maxLen) {
              cur = cur ? `${cur} ${s}` : s;
            } else {
              pushCur();
              cur = s;
            }
            continue;
          }
          const words = s.split(/\s+/);
          for (const w of words) {
            if (!w) continue;
            if (w.length > maxLen) {
              pushCur();
              for (let i = 0; i < w.length; i += maxLen) {
                chunks.push(w.slice(i, i + maxLen));
              }
            } else if ((cur ? cur.length + 1 : 0) + w.length <= maxLen) {
              cur = cur ? `${cur} ${w}` : w;
            } else {
              pushCur();
              cur = w;
            }
          }
        }
      };

      for (const sent of sentences) {
        const s = sent.trim();
        if (!s) continue;
        if (s.length > maxLen) {
          splitLongPart(s);
        } else if ((cur ? cur.length + 1 : 0) + s.length <= maxLen) {
          cur = cur ? `${cur} ${s}` : s;
        } else {
          pushCur();
          cur = s;
        }
      }
      pushCur();
      return chunks.length ? chunks : [clean];
    };

    const getCooldownLeftSec = (id) => {
      const until = providerCooldowns.get(id) || 0;
      const left = until - Date.now();
      if (left <= 0) {
        providerCooldowns.delete(id);
        return 0;
      }
      return Math.ceil(left / 1000);
    };

    const markProviderCooldown = (id, ms = 60000) => {
      providerCooldowns.set(id, Date.now() + ms);
    };

    const detectNativeBridge = () => {
      if (typeof window === 'undefined') return { type: null };
      const cap = window.Capacitor;
      if (!capTtsBroken && cap && cap.Plugins && cap.Plugins.TextToSpeech) {
        const avail = typeof cap.isPluginAvailable !== 'function' || cap.isPluginAvailable('TextToSpeech');
        if (avail && typeof cap.Plugins.TextToSpeech.speak === 'function') {
          return { type: 'capacitor', api: cap.Plugins.TextToSpeech };
        }
      }
      const ab = window.AndroidBridge;
      if (!abTtsBroken && ab) {
        const speakFn = typeof ab.ttsSpeakJson === 'function' ? 'ttsSpeakJson'
          : (typeof ab.ttsSpeak === 'function' ? 'ttsSpeak'
            : (typeof ab.speakText === 'function' ? 'speakText' : null));
        if (speakFn) {
          return {
            type: 'android-bridge',
            api: ab,
            speakFn,
            stopFn: typeof ab.ttsStop === 'function' ? 'ttsStop' : (typeof ab.stopSpeech === 'function' ? 'stopSpeech' : null),
            voicesFn: typeof ab.ttsGetVoices === 'function' ? 'ttsGetVoices' : (typeof ab.getTtsVoices === 'function' ? 'getTtsVoices' : null)
          };
        }
      }
      if (window.TTS && typeof window.TTS.speak === 'function') {
        return { type: 'cordova', api: window.TTS };
      }
      return { type: null };
    };

    const ensureAudioCtx = () => {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    };

    const ensureSharedAudioEl = () => {
      if (!audioPlaybackSupported) return null;
      if (!sharedAudioEl) {
        sharedAudioEl = new Audio();
        sharedAudioEl.preload = 'auto';
      }
      return sharedAudioEl;
    };

    const revokeActiveBlobUrl = () => {
      if (activeBlobUrl) {
        try { URL.revokeObjectURL(activeBlobUrl); } catch (e) {}
        activeBlobUrl = null;
      }
    };

    const stopSpeechTimers = () => {
      if (speechWatchdog) { clearTimeout(speechWatchdog); speechWatchdog = null; }
      if (speechResumeTick) { clearInterval(speechResumeTick); speechResumeTick = null; }
    };

    const stopAudioPlayback = () => {
      if (typeof activeAudioCleanup === 'function') {
        try { activeAudioCleanup(); } catch (e) {}
        activeAudioCleanup = null;
      }
      if (sharedAudioEl) {
        try { sharedAudioEl.pause(); } catch (e) {}
        try { sharedAudioEl.removeAttribute('src'); sharedAudioEl.load(); } catch (e) {}
      }
      revokeActiveBlobUrl();
    };

    const stopNativeTts = () => {
      const nb = detectNativeBridge();
      if (!nb.type) return;
      try {
        if (nb.type === 'capacitor' && typeof nb.api.stop === 'function') {
          Promise.resolve(nb.api.stop()).catch(() => {});
        } else if (nb.type === 'android-bridge' && nb.stopFn) {
          nb.api[nb.stopFn]();
        } else if (nb.type === 'cordova' && typeof nb.api.stop === 'function') {
          nb.api.stop();
        }
      } catch (e) {}
    };

    const stopAudioKeepAlive = () => {
      isAudioKeepAlive = false;
      if (silentKeepAliveNode) {
        try { silentKeepAliveNode.stop(); } catch (e) {}
        try { silentKeepAliveNode.disconnect(); } catch (e) {}
        silentKeepAliveNode = null;
      }
    };

    const clearMediaSessionInternal = () => {
      if (!mediaSessionOwned || !navigator || !('mediaSession' in navigator)) return;
      mediaSessionOwned = false;
      try {
        navigator.mediaSession.metadata = null;
        ['play', 'pause', 'nexttrack', 'previoustrack', 'stop'].forEach(act => {
          try { navigator.mediaSession.setActionHandler(act, null); } catch (e) {}
        });
      } catch (e) {}
    };

    const getWebSpeechVoicesRaw = () => {
      if (!webSpeechSupported) return [];
      try { return window.speechSynthesis.getVoices() || []; } catch (e) { return []; }
    };

    const mapWebSpeechVoices = (rawList) => {
      const out = [];
      const seen = new Set();
      for (const v of (rawList || [])) {
        if (!v) continue;
        const uri = v.voiceURI || v.name || '';
        const normLang = normLangTag(v.lang || '');
        const key = `${uri}__${normLang}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const provider = detectWebSpeechProvider(v);
        out.push({
          id: `webspeech:${uri}`,
          name: v.name || uri,
          lang: normLang || v.lang || '',
          rawLang: v.lang || '',
          voiceURI: uri,
          default: !!v.default,
          localService: !!v.localService,
          engine: 'webspeech',
          provider,
          isOnline: !v.localService,
          isNeural: provider === 'microsoft-neural' || isNeuralName(v.name)
        });
      }
      return out;
    };

    const getNetworkVoicesList = () => {
      const out = [];
      if (customTtsEngine) {
        const customVoices = Array.isArray(customTtsEngine.voices) && customTtsEngine.voices.length
          ? customTtsEngine.voices
          : [{ id: 'default', name: customTtsEngine.name || 'Custom HTTP TTS', lang: customTtsEngine.lang || 'ru-RU' }];
        customVoices.forEach(cv => {
          const cid = String(cv.id || cv.voice || cv.name || 'default');
          out.push({
            id: `net:custom:${cid}`,
            name: cv.name || `${customTtsEngine.name || 'Custom TTS'} (${cid})`,
            lang: normLangTag(cv.lang || customTtsEngine.lang || 'ru-RU'),
            voiceURI: `net:custom:${cid}`,
            default: false,
            localService: !!customTtsEngine.isLocal,
            engine: 'custom',
            provider: customTtsEngine.id || 'custom-http',
            isOnline: !customTtsEngine.isLocal,
            isNeural: true,
            _customVoiceId: cid
          });
        });
      }
      if (audioPlaybackSupported) {
        STREAM_ELEMENTS_VOICES.forEach(sv => {
          out.push({
            id: `net:streamelements:${sv.voice}`,
            name: `${sv.label} [StreamElements]`,
            lang: sv.lang,
            gender: sv.gender,
            voiceURI: `net:streamelements:${sv.voice}`,
            default: false,
            localService: false,
            engine: 'streamelements',
            provider: 'streamelements-polly',
            isOnline: true,
            isNeural: false,
            _seVoice: sv.voice
          });
        });
        GOOGLE_TTS_VOICES.forEach(gv => {
          out.push({
            id: `net:google:${gv.code}`,
            name: gv.label,
            lang: gv.lang,
            voiceURI: `net:google:${gv.code}`,
            default: false,
            localService: false,
            engine: 'google',
            provider: 'google-translate',
            isOnline: true,
            isNeural: false,
            _googleCode: gv.code
          });
        });
        YOUDAO_TTS_VOICES.forEach(yv => {
          out.push({
            id: `net:youdao:${yv.voice}`,
            name: yv.label,
            lang: yv.lang,
            voiceURI: `net:youdao:${yv.voice}`,
            default: false,
            localService: false,
            engine: 'youdao',
            provider: 'youdao-dictvoice',
            isOnline: true,
            isNeural: false,
            _youdao: yv
          });
        });
      }
      return out;
    };

    const probeNativeVoicesAsync = async () => {
      const nb = detectNativeBridge();
      if (!nb.type) {
        nativeVoicesProbed = true;
        return [];
      }
      try {
        let raw = [];
        if (nb.type === 'capacitor' && typeof nb.api.getSupportedVoices === 'function') {
          const res = await nb.api.getSupportedVoices();
          raw = Array.isArray(res?.voices) ? res.voices : (Array.isArray(res) ? res : []);
        } else if (nb.type === 'android-bridge' && nb.voicesFn) {
          if (typeof nb.api.ttsIsReady === 'function' && !nb.api.ttsIsReady() && !signal.aborted) {
            await new Promise((resolve) => {
              let done = false;
              const finish = () => {
                if (done) return;
                done = true;
                clearTimeout(tm);
                clearInterval(poll);
                window.removeEventListener('wm:native-tts-ready', finish);
                signal.removeEventListener('abort', finish);
                resolve();
              };
              const tm = setTimeout(finish, 1800);
              const poll = setInterval(() => {
                try { if (nb.api.ttsIsReady()) finish(); } catch (e) { finish(); }
              }, 100);
              window.addEventListener('wm:native-tts-ready', finish, { once: true });
              signal.addEventListener('abort', finish, { once: true });
            });
          }
          const res = nb.api[nb.voicesFn]();
          raw = typeof res === 'string' ? JSON.parse(res || '[]') : (Array.isArray(res) ? res : []);
        }
        cachedNativeRawVoices = raw;
        cachedNativeVoices = raw.map((v, idx) => ({
          id: `native:${v.voiceURI || v.name || idx}`,
          name: v.name || v.voiceURI || `Android Voice #${idx + 1}`,
          lang: normLangTag(v.lang || v.locale || ''),
          voiceURI: `native:${v.voiceURI || v.name || idx}`,
          default: !!v.default,
          localService: v.localService !== false,
          engine: 'native',
          provider: nb.type,
          isOnline: v.localService === false,
          isNeural: isNeuralName(v.name),
          _nativeIndex: idx,
          _rawVoiceURI: v.voiceURI || v.name || ''
        }));
      } catch (e) {
        if (nb.type === 'capacitor' && /not implemented/i.test(String(e && e.message))) {
          capTtsBroken = true;
        }
        cachedNativeVoices = [];
      } finally {
        nativeVoicesProbed = true;
      }
      return cachedNativeVoices;
    };

    const filterVoicesList = (list, langPrefixOrOpts = null) => {
      const isObj = langPrefixOrOpts && typeof langPrefixOrOpts === 'object';
      const langPref = isObj ? langPrefixOrOpts.lang : langPrefixOrOpts;
      const engineFilter = isObj ? (langPrefixOrOpts.engine || 'all') : 'all';
      const includeNetwork = isObj ? (langPrefixOrOpts.includeNetwork !== false) : true;
      const localOnly = isObj ? !!langPrefixOrOpts.localOnly : false;
      const neuralOnly = isObj ? !!langPrefixOrOpts.neuralOnly : false;

      return list.filter(v => {
        if (langPref && !matchesLangPrefix(v.lang, langPref)) return false;
        if (!includeNetwork && (v.engine === 'streamelements' || v.engine === 'google' || v.engine === 'youdao')) return false;
        if (localOnly && !v.localService) return false;
        if (neuralOnly && !v.isNeural) return false;
        if (engineFilter && engineFilter !== 'all') {
          if (engineFilter === 'network') {
            if (v.engine !== 'streamelements' && v.engine !== 'google' && v.engine !== 'youdao' && v.engine !== 'custom') {
              return false;
            }
          } else if (v.engine !== engineFilter) {
            return false;
          }
        }
        return true;
      });
    };

    const waitMsAbortable = (ms, myToken) => new Promise((resolve) => {
      if (signal.aborted || myToken !== speechSeq) return resolve(false);
      const tm = setTimeout(() => {
        signal.removeEventListener('abort', onAb);
        resolve(!signal.aborted && myToken === speechSeq);
      }, ms);
      const onAb = () => {
        clearTimeout(tm);
        resolve(false);
      };
      signal.addEventListener('abort', onAb, { once: true });
    });

    const playAudioBufferChunk = async (arrayBuf, opts = {}, myToken) => {
      const ctx = ensureAudioCtx();
      if (!ctx || signal.aborted || myToken !== speechSeq) {
        return { ok: false, interrupted: !!(signal.aborted || myToken !== speechSeq), error: 'AudioContext unavailable' };
      }
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const decoded = await ctx.decodeAudioData(arrayBuf);
        if (signal.aborted || myToken !== speechSeq) {
          return { ok: false, interrupted: true };
        }
        return await new Promise((resolve) => {
          let settled = false;
          let maxTimer = null;
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          const rate = Math.max(0.5, Math.min(2.0, Number(opts.rate) || 1.0));
          const volume = Math.max(0, Math.min(1.0, opts.volume != null ? Number(opts.volume) : 1.0));
          src.buffer = decoded;
          src.playbackRate.value = rate;
          gain.gain.value = volume;
          src.connect(gain);
          gain.connect(ctx.destination);

          const finish = (interrupted, errorMsg = '') => {
            if (settled) return;
            settled = true;
            clearTimeout(maxTimer);
            signal.removeEventListener('abort', onAbort);
            if (activeStopResolver === onStopResolve) activeStopResolver = null;
            if (activeAudioCleanup === onCleanup) activeAudioCleanup = null;
            try { src.onended = null; } catch (e) {}
            if (interrupted || errorMsg) {
              try { src.stop(); } catch (e) {}
            }
            try { src.disconnect(); gain.disconnect(); } catch (e) {}
            resolve({
              ok: !interrupted && !errorMsg,
              interrupted: !!interrupted,
              error: errorMsg || undefined
            });
          };

          const onCleanup = () => {
            try { src.stop(); } catch (e) {}
            try { src.disconnect(); gain.disconnect(); } catch (e) {}
          };
          const onStopResolve = (interrupted) => finish(interrupted !== false);
          const onAbort = () => finish(true);

          activeAudioCleanup = onCleanup;
          activeStopResolver = onStopResolve;
          signal.addEventListener('abort', onAbort, { once: true });

          src.onended = () => finish(myToken !== speechSeq);
          const durMs = Math.max(1500, Math.ceil((decoded.duration * 1000) / rate) + 1500);
          maxTimer = setTimeout(() => finish(false), durMs);
          src.start(0);
        });
      } catch (err) {
        if (signal.aborted || myToken !== speechSeq) {
          return { ok: false, interrupted: true };
        }
        return { ok: false, error: (err && err.message) || 'AudioContext decode error' };
      }
    };

    const playAudioUrlChunk = (url, opts = {}, myToken) => {
      const el = ensureSharedAudioEl();
      if (!el || signal.aborted || myToken !== speechSeq) {
        return Promise.resolve({ ok: false, interrupted: true });
      }
      return new Promise((resolve) => {
        let settled = false;
        let startTimer = null;
        let maxTimer = null;
        let startedPlaying = false;
        let activeFetchCtl = null;
        let fetchedBuffer = null;

        const cleanupListeners = () => {
          clearTimeout(startTimer);
          clearTimeout(maxTimer);
          if (activeFetchCtl) {
            try { activeFetchCtl.abort(); } catch (e) {}
            activeFetchCtl = null;
          }
          el.onended = null;
          el.onerror = null;
          el.onplaying = null;
          el.oncanplay = null;
          signal.removeEventListener('abort', onAbort);
        };

        const finish = (interrupted, errorMsg = '') => {
          if (settled) return;
          settled = true;
          cleanupListeners();
          if (activeAudioCleanup === onForceCleanup) activeAudioCleanup = null;
          if (activeStopResolver === onStopResolve) activeStopResolver = null;
          if (errorMsg || interrupted) {
            try { el.pause(); } catch (e) {}
          }
          revokeActiveBlobUrl();
          resolve({
            ok: !interrupted && !errorMsg,
            interrupted: !!interrupted,
            error: errorMsg || undefined
          });
        };

        const onForceCleanup = () => cleanupListeners();
        const onStopResolve = (interrupted) => finish(interrupted !== false);
        const onAbort = () => finish(true);

        activeAudioCleanup = onForceCleanup;
        activeStopResolver = onStopResolve;
        signal.addEventListener('abort', onAbort, { once: true });

        const rate = Math.max(0.5, Math.min(2.0, Number(opts.rate) || 1.0));
        const volume = Math.max(0, Math.min(1.0, opts.volume != null ? Number(opts.volume) : 1.0));

        try { el.referrerPolicy = 'no-referrer'; } catch (e) {}
        el.volume = volume;
        el.defaultPlaybackRate = rate;
        el.playbackRate = rate;
        try {
          el.preservesPitch = true;
          el.mozPreservesPitch = true;
          el.webkitPreservesPitch = true;
        } catch (e) {}

        el.oncanplay = () => {
          if (!settled && myToken === speechSeq) {
            clearTimeout(startTimer);
            el.playbackRate = rate;
          }
        };
        el.onplaying = () => {
          startedPlaying = true;
          clearTimeout(startTimer);
          el.playbackRate = rate;
        };
        el.onended = () => finish(myToken !== speechSeq);
        el.onerror = () => {
          if (myToken !== speechSeq || signal.aborted) return finish(true);
          if (fetchedBuffer && !settled) {
            settled = true;
            cleanupListeners();
            if (activeAudioCleanup === onForceCleanup) activeAudioCleanup = null;
            if (activeStopResolver === onStopResolve) activeStopResolver = null;
            try { el.pause(); } catch (e) {}
            revokeActiveBlobUrl();
            playAudioBufferChunk(fetchedBuffer.slice(0), opts, myToken).then(resolve);
            return;
          }
          finish(false, 'Audio playback error');
        };

        const loadTimeoutMs = Math.max(3000, Number(opts.timeoutMs) || 7000);
        startTimer = setTimeout(() => {
          if (!startedPlaying && !settled) {
            finish(false, 'Audio load timeout');
          }
        }, loadTimeoutMs);

        const playWatchdogMs = Math.max(15000, Math.min(90000, Math.round((Number(opts.charLen || 100) * 220) / rate)));
        maxTimer = setTimeout(() => {
          if (!settled) {
            try { el.pause(); } catch (e) {}
            finish(false);
          }
        }, playWatchdogMs);

        const startPlay = async () => {
          try {
            const hasApkTtsProxy = !!(typeof window !== 'undefined' && window.AndroidBridge && typeof window.AndroidBridge.hasTtsProxy === 'function');
            if (opts.fetchRequest || (hasApkTtsProxy && /^https?:\/\//i.test(url))) {
              const ctl = new AbortController();
              activeFetchCtl = ctl;
              const onAb = () => ctl.abort();
              signal.addEventListener('abort', onAb, { once: true });
              const tm = setTimeout(() => ctl.abort(), loadTimeoutMs);
              try {
                const fetchUrl = opts.fetchRequest
                  ? url
                  : `${window.location.origin}/__tts_audio__?url=${encodeURIComponent(url)}`;
                const resp = await fetch(fetchUrl, opts.fetchRequest ? {
                  method: opts.fetchRequest.method || 'GET',
                  headers: opts.fetchRequest.headers,
                  body: opts.fetchRequest.body,
                  signal: ctl.signal
                } : { signal: ctl.signal });
                if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                const buf = await resp.arrayBuffer();
                if (!buf || buf.byteLength < 32) throw new Error('Empty audio response');
                if (settled || signal.aborted || myToken !== speechSeq) return finish(true);
                fetchedBuffer = buf;
                const mime = (resp.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim() || 'audio/mpeg';
                revokeActiveBlobUrl();
                activeBlobUrl = URL.createObjectURL(new Blob([buf], { type: mime }));
                el.src = activeBlobUrl;
              } finally {
                clearTimeout(tm);
                signal.removeEventListener('abort', onAb);
              }
            } else {
              el.src = url;
            }
            if (settled || signal.aborted || myToken !== speechSeq) return finish(true);
            el.playbackRate = rate;
            const playPromise = el.play();
            if (playPromise && typeof playPromise.then === 'function') {
              await playPromise;
            }
            audioElUnlocked = true;
          } catch (err) {
            if (settled || signal.aborted || myToken !== speechSeq) return finish(true);
            if (fetchedBuffer && (!err || err.name !== 'NotAllowedError') && !settled) {
              settled = true;
              cleanupListeners();
              if (activeAudioCleanup === onForceCleanup) activeAudioCleanup = null;
              if (activeStopResolver === onStopResolve) activeStopResolver = null;
              try { el.pause(); } catch (e) {}
              revokeActiveBlobUrl();
              playAudioBufferChunk(fetchedBuffer.slice(0), opts, myToken).then(resolve);
              return;
            }
            const msg = (err && err.name === 'NotAllowedError')
              ? 'Autoplay blocked (call sdk.speech.unlock() on click)'
              : (err && err.message ? err.message : 'Audio play error');
            finish(false, msg);
          }
        };

        startPlay();
      });
    };

    const speakWithWebSpeech = async (msg, opts, matchedVoiceObj, myToken) => {
      if (!webSpeechSupported) {
        return { ok: false, canFallback: true, error: 'Web Speech API unsupported' };
      }

      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
          const okWait = await waitMsAbortable(45, myToken);
          if (!okWait) return { ok: false, interrupted: true };
        }
      } catch (e) {}

      let rawVoices = getWebSpeechVoicesRaw();
      if (!rawVoices.length) {
        await speechApi.ensureVoices({ engine: 'webspeech', timeoutMs: 400 });
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        rawVoices = getWebSpeechVoicesRaw();
      }

      let targetVoice = null;
      const wantedUri = (matchedVoiceObj && matchedVoiceObj.voiceURI) || opts.voiceURI || opts.voiceId || '';
      if (wantedUri) {
        const cleanUri = String(wantedUri).replace(/^webspeech:/, '');
        targetVoice = rawVoices.find(v => v.voiceURI === cleanUri || v.name === cleanUri) || null;
      }
      if (!targetVoice && typeof opts.voice === 'string' && !opts.voice.startsWith('net:')) {
        const q = opts.voice.toLowerCase();
        targetVoice = rawVoices.find(v => v.name && v.name.toLowerCase().includes(q)) || null;
      }
      if (!targetVoice && rawVoices.length) {
        const langPref = opts.lang || 'ru-RU';
        const candidates = rawVoices.filter(v => matchesLangPrefix(v.lang, langPref));
        if (opts.preferOnline) {
          targetVoice = candidates.find(v => !v.localService) || candidates[0] || null;
        } else if (opts.preferLocal) {
          targetVoice = candidates.find(v => v.localService) || candidates[0] || null;
        } else {
          targetVoice = candidates.find(v => v.default) || candidates[0] || null;
        }
        if (!targetVoice && !opts.lang) {
          targetVoice = rawVoices.find(v => v.default) || rawVoices[0] || null;
        }
      }

      const chunks = splitTtsText(msg, 180);
      const rate = Math.max(0.5, Math.min(2.0, Number(opts.rate) || 1.0));
      const pitch = Math.max(0.5, Math.min(2.0, Number(opts.pitch) || 1.0));
      const volume = Math.max(0, Math.min(1.0, opts.volume != null ? Number(opts.volume) : 1.0));

      for (let idx = 0; idx < chunks.length; idx++) {
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        const chunk = chunks[idx];
        if (typeof opts.onChunk === 'function') {
          try { opts.onChunk({ index: idx, total: chunks.length, text: chunk, engine: 'webspeech' }); } catch (e) {}
        }

        const res = await new Promise((resolve) => {
          let settled = false;
          let started = false;
          let startGuardTimer = null;

          const finish = (interrupted, canFallback = false, errorMsg = '') => {
            if (settled) return;
            settled = true;
            clearTimeout(startGuardTimer);
            if (myToken === speechSeq) {
              stopSpeechTimers();
              currentUtterance = null;
            }
            if (activeStopResolver === onStopResolve) activeStopResolver = null;
            signal.removeEventListener('abort', onAbort);
            resolve({
              ok: !interrupted && !errorMsg,
              interrupted: !!interrupted,
              canFallback: !!canFallback,
              error: errorMsg || undefined
            });
          };

          const onStopResolve = (interrupted) => finish(interrupted !== false);
          const onAbort = () => {
            try { window.speechSynthesis.cancel(); } catch (e) {}
            finish(true);
          };

          activeStopResolver = onStopResolve;
          signal.addEventListener('abort', onAbort, { once: true });

          const u = new window.SpeechSynthesisUtterance(chunk);
          if (targetVoice) {
            u.voice = targetVoice;
            if (targetVoice.lang) u.lang = targetVoice.lang;
          } else {
            u.lang = normLangTag(opts.lang || 'ru-RU');
          }
          u.rate = rate;
          u.pitch = pitch;
          u.volume = volume;
          currentUtterance = u;

          u.onstart = () => {
            started = true;
            providerCooldowns.delete('webspeech');
            clearTimeout(startGuardTimer);
          };
          u.onend = () => finish(myToken !== speechSeq);
          u.onerror = (ev) => {
            if (myToken !== speechSeq || signal.aborted) return finish(true);
            const code = ev && ev.error ? String(ev.error) : 'synthesis-error';
            const wasCancelled = code === 'interrupted' || code === 'canceled';
            if (!started && (rawVoices.length === 0 || /unavailable|hardware|not-allowed/i.test(code))) {
              markProviderCooldown('webspeech', 60000);
            }
            finish(wasCancelled && started, !started, `WebSpeech: ${code}`);
          };

          const startTimeout = rawVoices.length === 0 ? 1200 : 4500;
          startGuardTimer = setTimeout(() => {
            if (!started && !settled) {
              try { window.speechSynthesis.cancel(); } catch (e) {}
              if (rawVoices.length === 0) markProviderCooldown('webspeech', 60000);
              finish(false, true, rawVoices.length === 0 ? 'WebSpeech has no voices' : 'WebSpeech start timeout');
            }
          }, startTimeout);

          const watchdogMs = Math.max(12000, Math.min(60000, Math.round((chunk.length * 200) / rate)));
          speechWatchdog = setTimeout(() => {
            try { window.speechSynthesis.cancel(); } catch (e) {}
            finish(false);
          }, watchdogMs);
          speechResumeTick = setInterval(() => {
            if (myToken !== speechSeq || signal.aborted) return stopSpeechTimers();
            try {
              if (window.speechSynthesis.paused) window.speechSynthesis.resume();
            } catch (e) {}
          }, 2500);

          try {
            window.speechSynthesis.speak(u);
          } catch (e) {
            finish(false, true, e.message || 'WebSpeech speak exception');
          }
        });

        if (!res.ok) return res;
      }

      return {
        ok: true,
        interrupted: false,
        engine: 'webspeech',
        voice: targetVoice ? targetVoice.name : (opts.lang || 'default')
      };
    };

    const speakWithNativeBridge = async (msg, opts, matchedVoiceObj, myToken) => {
      const nb = detectNativeBridge();
      if (!nb.type) {
        return { ok: false, canFallback: true, error: 'Native TTS unavailable' };
      }

      if (nb.type === 'capacitor' && !nativeVoicesProbed) {
        await probeNativeVoicesAsync();
      }

      const rate = Math.max(0.5, Math.min(2.0, Number(opts.rate) || 1.0));
      const pitch = Math.max(0.5, Math.min(2.0, Number(opts.pitch) || 1.0));
      const volume = Math.max(0, Math.min(1.0, opts.volume != null ? Number(opts.volume) : 1.0));
      const lang = normLangTag(opts.lang || (matchedVoiceObj && matchedVoiceObj.lang) || 'ru-RU');
      const chunks = splitTtsText(msg, 300);

      let capVoiceIdx;
      if (nb.type === 'capacitor' && cachedNativeVoices.length) {
        const wanted = matchedVoiceObj || cachedNativeVoices.find(v => matchesLangPrefix(v.lang, lang));
        if (wanted && typeof wanted._nativeIndex === 'number') {
          capVoiceIdx = wanted._nativeIndex;
        }
      }

      for (let idx = 0; idx < chunks.length; idx++) {
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        const chunk = chunks[idx];
        if (typeof opts.onChunk === 'function') {
          try { opts.onChunk({ index: idx, total: chunks.length, text: chunk, engine: 'native' }); } catch (e) {}
        }

        if (nb.type === 'capacitor') {
          try {
            const payload = { text: chunk, lang, rate, pitch, volume, category: opts.category || 'ambient' };
            if (capVoiceIdx !== undefined) payload.voice = capVoiceIdx;
            await nb.api.speak(payload);
            if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
          } catch (e) {
            const em = String((e && e.message) || e);
            if (/not implemented/i.test(em)) capTtsBroken = true;
            return { ok: false, canFallback: true, error: em };
          }
        } else if (nb.type === 'android-bridge') {
          try {
            if (nb.speakFn === 'ttsSpeakJson') {
              if (typeof nb.api.ttsIsReady === 'function' && !nb.api.ttsIsReady()) {
                await new Promise((resolve) => {
                  let done = false;
                  const finish = () => {
                    if (done) return;
                    done = true;
                    clearTimeout(tm);
                    window.removeEventListener('wm:native-tts-ready', finish);
                    signal.removeEventListener('abort', finish);
                    resolve();
                  };
                  const tm = setTimeout(finish, 1500);
                  window.addEventListener('wm:native-tts-ready', finish, { once: true });
                  signal.addEventListener('abort', finish, { once: true });
                });
                if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
                if (!nb.api.ttsIsReady()) {
                  return { ok: false, canFallback: true, error: 'Android TTS not ready' };
                }
              }

              const voiceURI = (matchedVoiceObj && matchedVoiceObj._rawVoiceURI)
                || (opts.voiceURI ? String(opts.voiceURI).replace(/^native:/, '') : '');
              const utteranceId = `wm_tts_${myToken}_${idx}_${Date.now()}`;

              const res = await new Promise((resolve) => {
                let settled = false;
                let started = false;
                let startTimer = null;
                let maxTimer = null;

                const finish = (interrupted, canFallback = false, errorMsg = '') => {
                  if (settled) return;
                  settled = true;
                  clearTimeout(startTimer);
                  clearTimeout(maxTimer);
                  window.removeEventListener('wm:native-tts-event', onTtsEv);
                  signal.removeEventListener('abort', onAbort);
                  if (activeStopResolver === onStopResolve) activeStopResolver = null;
                  resolve({
                    ok: !interrupted && !errorMsg,
                    interrupted: !!interrupted,
                    canFallback: !!canFallback,
                    error: errorMsg || undefined
                  });
                };

                const onStopResolve = (interrupted) => finish(interrupted !== false);
                const onAbort = () => finish(true);
                const onTtsEv = (ev) => {
                  const d = ev && ev.detail;
                  if (!d || d.utteranceId !== utteranceId) return;
                  if (d.type === 'start') {
                    started = true;
                    clearTimeout(startTimer);
                  } else if (d.type === 'done') {
                    finish(myToken !== speechSeq || signal.aborted);
                  } else if (d.type === 'stop') {
                    finish(true);
                  } else if (d.type === 'error') {
                    finish(false, !started, d.error || 'Native TTS error');
                  }
                };

                activeStopResolver = onStopResolve;
                window.addEventListener('wm:native-tts-event', onTtsEv);
                signal.addEventListener('abort', onAbort, { once: true });

                startTimer = setTimeout(() => {
                  if (!started && !settled) {
                    finish(false, true, 'Native TTS start timeout');
                  }
                }, 3500);

                const watchdogMs = Math.max(12000, Math.min(60000, Math.round((chunk.length * 220) / rate)));
                maxTimer = setTimeout(() => finish(false), watchdogMs);

                const accepted = nb.api.ttsSpeakJson(JSON.stringify({
                  text: chunk,
                  lang,
                  rate,
                  pitch,
                  volume,
                  voiceURI,
                  utteranceId
                }));
                if (accepted === false) {
                  finish(false, true, 'Android TTS speak returned false');
                }
              });

              if (!res.ok) return res;
            } else {
              try {
                nb.api[nb.speakFn](chunk, lang, rate, pitch);
              } catch (e1) {
                try {
                  nb.api[nb.speakFn](chunk, lang);
                } catch (e2) {
                  nb.api[nb.speakFn](chunk);
                }
              }
              const estMs = Math.max(900, Math.min(25000, Math.round((chunk.length * 75) / rate)));
              const okWait = await waitMsAbortable(estMs, myToken);
              if (!okWait) return { ok: false, interrupted: true };
            }
          } catch (e) {
            abTtsBroken = true;
            return { ok: false, canFallback: true, error: String((e && e.message) || e) };
          }
        } else if (nb.type === 'cordova') {
          try {
            await nb.api.speak({ text: chunk, locale: lang, rate });
            if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
          } catch (e) {
            return { ok: false, canFallback: true, error: String((e && e.message) || e) };
          }
        }
      }

      return {
        ok: true,
        interrupted: false,
        engine: 'native',
        voice: (matchedVoiceObj && matchedVoiceObj.name) || nb.type
      };
    };

    const speakWithStreamElements = async (msg, opts, matchedVoiceObj, myToken) => {
      if (!audioPlaybackSupported || opts.offlineOnly || navigator.onLine === false) {
        return { ok: false, canFallback: true, error: 'StreamElements offline' };
      }

      let seVoice = matchedVoiceObj && matchedVoiceObj._seVoice;
      if (!seVoice) {
        const lang = opts.lang || 'ru-RU';
        const gender = opts.gender ? String(opts.gender).toLowerCase() : null;
        const candidates = STREAM_ELEMENTS_VOICES.filter(v => matchesLangPrefix(v.lang, lang));
        const picked = (gender && candidates.find(v => v.gender === gender)) || candidates[0];
        if (!picked) {
          return { ok: false, canFallback: true, error: `No StreamElements voice for ${lang}` };
        }
        seVoice = picked.voice;
      }

      const chunks = splitTtsText(msg, 220);
      for (let idx = 0; idx < chunks.length; idx++) {
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        const chunk = chunks[idx];
        if (typeof opts.onChunk === 'function') {
          try { opts.onChunk({ index: idx, total: chunks.length, text: chunk, engine: 'streamelements' }); } catch (e) {}
        }
        const url = `https://api.streamelements.com/kappa/v2/speech?voice=${encodeURIComponent(seVoice)}&text=${encodeURIComponent(chunk)}`;
        const res = await playAudioUrlChunk(url, { ...opts, charLen: chunk.length }, myToken);
        if (!res.ok) {
          if (!res.interrupted) markProviderCooldown('streamelements', 60000);
          return { ...res, canFallback: !res.interrupted };
        }
      }
      return { ok: true, interrupted: false, engine: 'streamelements', voice: seVoice };
    };

    const speakWithGoogleTts = async (msg, opts, matchedVoiceObj, myToken) => {
      if (!audioPlaybackSupported || opts.offlineOnly || navigator.onLine === false) {
        return { ok: false, canFallback: true, error: 'Google TTS offline' };
      }
      const tl = (matchedVoiceObj && matchedVoiceObj._googleCode) || toGoogleLang(opts.lang || 'ru-RU');
      const chunks = splitTtsText(msg, 175);
      const clients = ['tw-ob', 'gtx'];

      for (let idx = 0; idx < chunks.length; idx++) {
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        const chunk = chunks[idx];
        if (typeof opts.onChunk === 'function') {
          try { opts.onChunk({ index: idx, total: chunks.length, text: chunk, engine: 'google' }); } catch (e) {}
        }
        let lastRes = null;
        for (const client of clients) {
          if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
          const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=${client}&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
          lastRes = await playAudioUrlChunk(url, { ...opts, charLen: chunk.length }, myToken);
          if (lastRes.ok || lastRes.interrupted) break;
        }
        if (!lastRes || !lastRes.ok) {
          if (lastRes && !lastRes.interrupted) markProviderCooldown('google', 60000);
          return { ...(lastRes || { ok: false, error: 'Google TTS error' }), canFallback: !(lastRes && lastRes.interrupted) };
        }
      }
      return { ok: true, interrupted: false, engine: 'google', voice: `Google (${tl})` };
    };

    const speakWithYoudao = async (msg, opts, matchedVoiceObj, myToken) => {
      if (!audioPlaybackSupported || opts.offlineOnly || navigator.onLine === false) {
        return { ok: false, canFallback: true, error: 'Youdao offline' };
      }
      let yv = matchedVoiceObj && matchedVoiceObj._youdao;
      if (!yv) {
        const lang = opts.lang || 'en-US';
        yv = YOUDAO_TTS_VOICES.find(v => matchesLangPrefix(v.lang, lang)) || null;
      }
      if (!yv) {
        return { ok: false, canFallback: true, error: 'Unsupported language for Youdao' };
      }
      const chunks = splitTtsText(msg, 160);
      for (let idx = 0; idx < chunks.length; idx++) {
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        const chunk = chunks[idx];
        if (typeof opts.onChunk === 'function') {
          try { opts.onChunk({ index: idx, total: chunks.length, text: chunk, engine: 'youdao' }); } catch (e) {}
        }
        const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(chunk)}&type=${encodeURIComponent(yv.type)}&le=${encodeURIComponent(yv.le)}`;
        const res = await playAudioUrlChunk(url, { ...opts, charLen: chunk.length }, myToken);
        if (!res.ok) {
          if (!res.interrupted) markProviderCooldown('youdao', 60000);
          return { ...res, canFallback: !res.interrupted };
        }
      }
      return { ok: true, interrupted: false, engine: 'youdao', voice: yv.label };
    };

    const speakWithCustomEngine = async (msg, opts, matchedVoiceObj, myToken) => {
      if (!customTtsEngine || !audioPlaybackSupported || (opts.offlineOnly && !customTtsEngine.isLocal)) {
        return { ok: false, canFallback: true, error: 'Custom TTS not configured or offline' };
      }
      const cfg = customTtsEngine;
      const rate = Math.max(0.5, Math.min(2.0, Number(opts.rate) || 1.0));
      const pitch = Math.max(0.5, Math.min(2.0, Number(opts.pitch) || 1.0));
      const lang = normLangTag(opts.lang || cfg.lang || 'ru-RU');
      const voice = (matchedVoiceObj && matchedVoiceObj._customVoiceId) || cfg.voice || 'default';
      const chunks = splitTtsText(msg, Number(cfg.maxChunkLen) || 350);

      for (let idx = 0; idx < chunks.length; idx++) {
        if (signal.aborted || myToken !== speechSeq) return { ok: false, interrupted: true };
        const chunk = chunks[idx];
        if (typeof opts.onChunk === 'function') {
          try { opts.onChunk({ index: idx, total: chunks.length, text: chunk, engine: 'custom' }); } catch (e) {}
        }

        let targetUrl = '';
        let fetchRequest = null;

        if (typeof cfg.buildUrl === 'function') {
          targetUrl = String(cfg.buildUrl(chunk, { lang, voice, rate, pitch }));
        } else if (cfg.urlTemplate) {
          targetUrl = String(cfg.urlTemplate)
            .replace(/\{text\}/g, encodeURIComponent(chunk))
            .replace(/\{lang\}/g, encodeURIComponent(lang))
            .replace(/\{voice\}/g, encodeURIComponent(voice))
            .replace(/\{rate\}/g, encodeURIComponent(String(rate)))
            .replace(/\{pitch\}/g, encodeURIComponent(String(pitch)));
        } else {
          targetUrl = String(cfg.url || '');
        }

        if (!targetUrl) {
          return { ok: false, canFallback: true, error: 'Custom TTS URL missing' };
        }

        if (cfg.type === 'openai' || String(cfg.method || '').toUpperCase() === 'POST') {
          const headers = { ...(cfg.headers || {}) };
          if (cfg.type === 'openai') {
            headers['Content-Type'] = headers['Content-Type'] || 'application/json';
            if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey}`;
          }
          let body;
          if (typeof cfg.buildBody === 'function') {
            body = cfg.buildBody(chunk, { lang, voice, rate, pitch });
          } else if (cfg.type === 'openai') {
            body = JSON.stringify({
              model: cfg.model || 'tts-1',
              input: chunk,
              voice: voice || 'alloy',
              speed: rate
            });
          } else {
            headers['Content-Type'] = headers['Content-Type'] || 'application/json';
            body = JSON.stringify({ text: chunk, lang, voice, rate, pitch });
          }
          fetchRequest = { method: 'POST', headers, body };
        } else if (cfg.headers) {
          fetchRequest = { method: cfg.method || 'GET', headers: cfg.headers };
        }

        const res = await playAudioUrlChunk(targetUrl, {
          ...opts,
          charLen: chunk.length,
          timeoutMs: Number(cfg.timeoutMs) || 10000,
          fetchRequest
        }, myToken);
        if (!res.ok) return { ...res, canFallback: !res.interrupted };
      }
      return { ok: true, interrupted: false, engine: 'custom', voice: cfg.name || 'custom' };
    };

    if (webSpeechSupported) {
      try { window.speechSynthesis.getVoices(); } catch (e) {}
    }

    const onNativeTtsReadyEvent = () => {
      if (signal.aborted) return;
      probeNativeVoicesAsync().then((nv) => {
        if (nv.length && nativeVoiceListeners.size && !signal.aborted) {
          const all = speechApi.getVoices();
          nativeVoiceListeners.forEach(cb => cb(all));
        }
      });
    };
    window.addEventListener('wm:native-tts-ready', onNativeTtsReadyEvent);
    addDisposable(() => window.removeEventListener('wm:native-tts-ready', onNativeTtsReadyEvent));

    const speechApi = {
      isSupported: () => !!(webSpeechSupported || detectNativeBridge().type || audioPlaybackSupported),
      isSpeaking: () => isSpeechBusy,
      getCapabilities() {
        const nb = detectNativeBridge();
        const wsCount = getWebSpeechVoicesRaw().length;
        const netVoices = getNetworkVoicesList();
        const allVoices = speechApi.getVoices();
        return {
          supported: speechApi.isSupported(),
          webSpeech: webSpeechSupported,
          nativeBridge: nb.type,
          network: audioPlaybackSupported,
          custom: !!customTtsEngine,
          online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
          voiceCount: allVoices.length,
          localVoiceCount: allVoices.filter(v => v.localService).length,
          webSpeechVoiceCount: wsCount,
          networkVoiceCount: netVoices.length,
          engines: speechApi.getEngines()
        };
      },
      getEngines() {
        const nb = detectNativeBridge();
        const wsVoices = mapWebSpeechVoices(getWebSpeechVoicesRaw());
        const netOk = audioPlaybackSupported && (typeof navigator === 'undefined' || navigator.onLine !== false);
        const list = [
          {
            id: 'webspeech',
            name: 'Браузер / ОС (Web Speech API)',
            available: webSpeechSupported,
            local: true,
            voiceCount: wsVoices.length,
            cooldownSec: getCooldownLeftSec('webspeech')
          },
          {
            id: 'native',
            name: nb.type ? `Нативный движок (${nb.type})` : 'Нативный движок APK',
            available: !!nb.type,
            local: true,
            voiceCount: cachedNativeVoices.length,
            cooldownSec: 0
          },
          {
            id: 'streamelements',
            name: 'StreamElements (Amazon Polly)',
            available: netOk,
            local: false,
            voiceCount: STREAM_ELEMENTS_VOICES.length,
            cooldownSec: getCooldownLeftSec('streamelements')
          },
          {
            id: 'google',
            name: 'Google Translate TTS',
            available: netOk,
            local: false,
            voiceCount: GOOGLE_TTS_VOICES.length,
            cooldownSec: getCooldownLeftSec('google')
          },
          {
            id: 'youdao',
            name: 'Youdao DictVoice',
            available: netOk,
            local: false,
            voiceCount: YOUDAO_TTS_VOICES.length,
            cooldownSec: getCooldownLeftSec('youdao')
          }
        ];
        if (customTtsEngine) {
          list.unshift({
            id: 'custom',
            name: customTtsEngine.name || 'Пользовательский HTTP TTS',
            available: audioPlaybackSupported,
            local: !!customTtsEngine.isLocal,
            voiceCount: Array.isArray(customTtsEngine.voices) && customTtsEngine.voices.length ? customTtsEngine.voices.length : 1,
            cooldownSec: 0
          });
        }
        return list;
      },
      getVoices(langPrefixOrOpts = null) {
        const wsVoices = mapWebSpeechVoices(getWebSpeechVoicesRaw());
        const netVoices = getNetworkVoicesList();
        const combined = [...cachedNativeVoices, ...wsVoices, ...netVoices];
        return filterVoicesList(combined, langPrefixOrOpts);
      },
      async ensureVoices(langPrefixOrOpts = null) {
        const isObj = langPrefixOrOpts && typeof langPrefixOrOpts === 'object';
        const timeoutMs = isObj ? Math.max(200, Math.min(5000, Number(langPrefixOrOpts.timeoutMs) || 1500)) : 1500;
        const engineFilter = isObj ? (langPrefixOrOpts.engine || 'all') : 'all';

        const tasks = [];
        const nb = detectNativeBridge();
        if (nb.type && (engineFilter === 'all' || engineFilter === 'native')) {
          tasks.push(probeNativeVoicesAsync().then((nv) => {
            if (nv.length && nativeVoiceListeners.size) {
              const all = speechApi.getVoices();
              nativeVoiceListeners.forEach(cb => cb(all));
            }
          }));
        }

        if (webSpeechSupported && (engineFilter === 'all' || engineFilter === 'webspeech')) {
          if (!getWebSpeechVoicesRaw().length) {
            tasks.push(new Promise((resolve) => {
              let done = false;
              let pollId = null;
              let tm = null;
              const finish = () => {
                if (done) return;
                done = true;
                clearInterval(pollId);
                clearTimeout(tm);
                signal.removeEventListener('abort', finish);
                if (typeof window.speechSynthesis.removeEventListener === 'function') {
                  window.speechSynthesis.removeEventListener('voiceschanged', onVc);
                }
                resolve();
              };
              const onVc = () => {
                if (getWebSpeechVoicesRaw().length) {
                  providerCooldowns.delete('webspeech');
                  finish();
                }
              };
              if (typeof window.speechSynthesis.addEventListener === 'function') {
                window.speechSynthesis.addEventListener('voiceschanged', onVc);
              }
              pollId = setInterval(() => {
                if (getWebSpeechVoicesRaw().length || signal.aborted) finish();
              }, 80);
              tm = setTimeout(finish, timeoutMs);
              signal.addEventListener('abort', finish, { once: true });
            }));
          }
        }

        if (tasks.length) await Promise.all(tasks);
        return speechApi.getVoices(langPrefixOrOpts);
      },
      async loadVoices(opts = null) {
        return await speechApi.ensureVoices(opts);
      },
      onVoicesChanged(handler) {
        if (typeof handler !== 'function') return () => {};
        let active = true;
        const emit = () => {
          if (!active || signal.aborted) return;
          runSafely('speech.onVoicesChanged', handler, speechApi.getVoices());
        };
        nativeVoiceListeners.add(emit);
        if (webSpeechSupported) {
          if (typeof window.speechSynthesis.addEventListener === 'function') {
            window.speechSynthesis.addEventListener('voiceschanged', emit);
          } else {
            window.speechSynthesis.onvoiceschanged = emit;
          }
        }
        const off = () => {
          if (!active) return;
          active = false;
          nativeVoiceListeners.delete(emit);
          if (webSpeechSupported) {
            if (typeof window.speechSynthesis.removeEventListener === 'function') {
              window.speechSynthesis.removeEventListener('voiceschanged', emit);
            } else if (window.speechSynthesis.onvoiceschanged === emit) {
              window.speechSynthesis.onvoiceschanged = null;
            }
          }
        };
        addDisposable(off);
        return off;
      },
      setCustomEngine(config) {
        if (!config || typeof config !== 'object' || (!config.url && !config.urlTemplate && typeof config.buildUrl !== 'function')) {
          throw new Error('Custom TTS requires url, urlTemplate or buildUrl');
        }
        customTtsEngine = { ...config };
        return true;
      },
      getCustomEngine: () => (customTtsEngine ? { ...customTtsEngine } : null),
      clearCustomEngine() { customTtsEngine = null; },
      async unlock() {
        if (signal.aborted || quarantined) return false;
        let ok = false;
        const ctx = ensureAudioCtx();
        if (ctx) ok = true;
        const el = ensureSharedAudioEl();
        if (el && !audioElUnlocked) {
          try {
            el.volume = 0.001;
            el.src = SILENT_WAV_DATA_URI;
            const p = el.play();
            if (p && typeof p.then === 'function') await p;
            el.pause();
            el.removeAttribute('src');
            audioElUnlocked = true;
            ok = true;
          } catch (e) {}
        } else if (audioElUnlocked) {
          ok = true;
        }
        if (webSpeechSupported) {
          try { window.speechSynthesis.getVoices(); ok = true; } catch (e) {}
        }
        return ok;
      },
      stop() {
        speechSeq++;
        stopSpeechTimers();
        isSpeechBusy = false;
        currentUtterance = null;
        if (typeof activeStopResolver === 'function') {
          const fn = activeStopResolver;
          activeStopResolver = null;
          try { fn(true); } catch (e) {}
        }
        stopAudioPlayback();
        stopNativeTts();
        if (webSpeechSupported) {
          try { window.speechSynthesis.cancel(); } catch (e) {}
        }
      },
      async speak(text, opts = {}) {
        const msg = String(text == null ? '' : text).trim();
        if (!msg || signal.aborted || quarantined) {
          return { ok: false, interrupted: !!(signal.aborted || quarantined), error: !msg ? 'Empty text' : undefined };
        }
        speechApi.stop();
        const myToken = speechSeq;
        if (opts.keepAlive) ensureAudioCtx();
        isSpeechBusy = true;

        try {
          const wantedVoiceKey = opts.voiceId || opts.voiceURI || (typeof opts.voice === 'string' ? opts.voice : (opts.voice && (opts.voice.id || opts.voice.voiceURI || opts.voice.name))) || '';
          const findVoice = (list) => {
            if (!wantedVoiceKey) return null;
            const keyLow = String(wantedVoiceKey).toLowerCase();
            return list.find(v =>
              v.id === wantedVoiceKey ||
              v.voiceURI === wantedVoiceKey ||
              (v.name && v.name.toLowerCase() === keyLow)
            ) || list.find(v => v.name && v.name.toLowerCase().includes(keyLow)) || null;
          };

          let allVoices = speechApi.getVoices();
          let matchedVoiceObj = findVoice(allVoices);
          if (wantedVoiceKey && !matchedVoiceObj && (!nativeVoicesProbed || (webSpeechSupported && !getWebSpeechVoicesRaw().length))) {
            await speechApi.ensureVoices({ timeoutMs: 500 });
            if (signal.aborted || myToken !== speechSeq) {
              return { ok: false, interrupted: true };
            }
            allVoices = speechApi.getVoices();
            matchedVoiceObj = findVoice(allVoices);
          }

          const requestedEngine = (opts.engine && opts.engine !== 'auto')
            ? String(opts.engine).toLowerCase()
            : (matchedVoiceObj ? matchedVoiceObj.engine : 'auto');

          const allowFallback = opts.fallback !== false;
          const allowNetwork = !opts.preferLocal && !opts.offlineOnly &&
            audioPlaybackSupported && (typeof navigator === 'undefined' || navigator.onLine !== false);

          const chain = [];
          const pushEng = (eng) => {
            if (!chain.includes(eng)) chain.push(eng);
          };

          if (requestedEngine === 'network') {
            if (customTtsEngine) pushEng('custom');
            pushEng('streamelements');
            pushEng('google');
            pushEng('youdao');
          } else if (requestedEngine !== 'auto') {
            pushEng(requestedEngine);
          } else if (opts.preferOnline) {
            if (customTtsEngine) pushEng('custom');
            if (webSpeechSupported && getWebSpeechVoicesRaw().some(v => !v.localService)) pushEng('webspeech');
            if (allowNetwork) {
              pushEng('streamelements');
              pushEng('google');
            }
            if (detectNativeBridge().type) pushEng('native');
            if (webSpeechSupported) pushEng('webspeech');
          } else {
            if (detectNativeBridge().type) pushEng('native');
            if (webSpeechSupported) pushEng('webspeech');
            if (customTtsEngine) pushEng('custom');
            if (allowNetwork) {
              pushEng('streamelements');
              pushEng('google');
              pushEng('youdao');
            }
          }

          if (allowFallback) {
            if (detectNativeBridge().type) pushEng('native');
            if (webSpeechSupported) pushEng('webspeech');
            if (customTtsEngine) pushEng('custom');
            if (allowNetwork) {
              pushEng('streamelements');
              pushEng('google');
              pushEng('youdao');
            }
          }

          let lastErr = 'No available speech engine';
          for (const eng of chain) {
            if (signal.aborted || myToken !== speechSeq) {
              return { ok: false, interrupted: true };
            }
            if (requestedEngine === 'auto' && getCooldownLeftSec(eng) > 0) continue;

            let res;
            if (eng === 'native') {
              res = await speakWithNativeBridge(msg, opts, matchedVoiceObj && matchedVoiceObj.engine === 'native' ? matchedVoiceObj : null, myToken);
            } else if (eng === 'webspeech') {
              res = await speakWithWebSpeech(msg, opts, matchedVoiceObj && matchedVoiceObj.engine === 'webspeech' ? matchedVoiceObj : null, myToken);
            } else if (eng === 'custom') {
              res = await speakWithCustomEngine(msg, opts, matchedVoiceObj && matchedVoiceObj.engine === 'custom' ? matchedVoiceObj : null, myToken);
            } else if (eng === 'streamelements') {
              res = await speakWithStreamElements(msg, opts, matchedVoiceObj && matchedVoiceObj.engine === 'streamelements' ? matchedVoiceObj : null, myToken);
            } else if (eng === 'google') {
              res = await speakWithGoogleTts(msg, opts, matchedVoiceObj && matchedVoiceObj.engine === 'google' ? matchedVoiceObj : null, myToken);
            } else if (eng === 'youdao') {
              res = await speakWithYoudao(msg, opts, matchedVoiceObj && matchedVoiceObj.engine === 'youdao' ? matchedVoiceObj : null, myToken);
            } else {
              continue;
            }

            if (res && res.ok) return res;
            if (res && res.interrupted) return { ok: false, interrupted: true };
            if (res && res.error) lastErr = res.error;
            if (!allowFallback || (res && res.canFallback === false)) {
              return { ok: false, interrupted: false, engine: eng, error: lastErr };
            }
          }

          return { ok: false, interrupted: false, error: lastErr };
        } finally {
          if (myToken === speechSeq) {
            stopSpeechTimers();
            isSpeechBusy = false;
            currentUtterance = null;
          }
        }
      },
      setBackgroundAudioKeepAlive(enabled) {
        const want = !!enabled;
        if (!want || signal.aborted) {
          stopAudioKeepAlive();
          return false;
        }
        if (isAudioKeepAlive) return true;
        const ctx = ensureAudioCtx();
        if (!ctx) return false;
        try {
          const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const gain = ctx.createGain();
          gain.gain.value = 0.0001;
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start();
          silentKeepAliveNode = src;
          isAudioKeepAlive = true;
          return true;
        } catch (e) {
          return false;
        }
      },
      setMediaSession(opts = {}) {
        if (!navigator || !('mediaSession' in navigator) || signal.aborted) return false;
        mediaSessionOwned = true;
        try {
          if (typeof window.MediaMetadata === 'function' && (opts.title || opts.artist || opts.album)) {
            navigator.mediaSession.metadata = new window.MediaMetadata({
              title: String(opts.title || pluginName),
              artist: String(opts.artist || 'WikiMV'),
              album: String(opts.album || '')
            });
          }
          const bindAct = (act, fn) => {
            try {
              navigator.mediaSession.setActionHandler(act, typeof fn === 'function'
                ? () => { if (!signal.aborted) runSafely(`mediaSession.${act}`, fn); }
                : null);
            } catch (e) {}
          };
          bindAct('play', opts.onPlay);
          bindAct('pause', opts.onPause);
          bindAct('nexttrack', opts.onNext);
          bindAct('previoustrack', opts.onPrev);
          bindAct('stop', opts.onStop);
          return true;
        } catch (e) {
          return false;
        }
      },
      beep(opts = {}) {
        if (signal.aborted || quarantined) return false;
        const ctx = ensureAudioCtx();
        if (!ctx) return false;
        try {
          const freq = Math.max(80, Math.min(4000, Number(opts.freq) || 880));
          const durSec = Math.max(0.02, Math.min(1.5, (Number(opts.durationMs) || 80) / 1000));
          const vol = Math.max(0.01, Math.min(0.8, Number(opts.volume) || 0.25));
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = opts.type || 'sine';
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(vol, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durSec);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + durSec + 0.01);
          return true;
        } catch (e) {
          return false;
        }
      }
    };

    addDisposable(() => {
      speechApi.stop();
      stopAudioKeepAlive();
      clearMediaSessionInternal();
      nativeVoiceListeners.clear();
      if (audioCtx) {
        try { audioCtx.close(); } catch (e) {}
        audioCtx = null;
      }
    });

    return {
      id: pluginId,
      name: pluginName,
      L: window.L,
      GeoTIFF: window.GeoTIFF || null,
      map: mapApi,
      layers: layersApi,
      soil: soilApi,
      svf: svfApi,
      audibility: audibilityApi,
      viewshed: viewshedApi,
      cadastre: cadastreApi,
      dem: demApi,
      water: waterApi,
      canopy: canopyApi,
      osm: osmApi,
      geo: geoApi,
      inat: inatApi,
      weather: weatherApi,
      astro: astroApi,
      gps: gpsApi,
      compass: compassApi,
      userData: userDataApi,
      vectorOverlays: vectorOverlaysApi,
      quickMeasure: quickMeasureApi,
      export: exportApi,
      power: powerApi,
      speech: speechApi,
      ui: uiApi,
      net: netApi,
      storage: storageApi,
      async: asyncApi
    };
  }

  // =========================================================================
  // ПАРСИНГ, ВАЛИДАЦИЯ И ЗАПУСК ПЛАГИНОВ
  // =========================================================================
  function extractPluginCode(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';

    const blocks = [];
    const fenceRe = /(`{3,})(?:javascript|js|mjs|ts)?\s*\r?\n?([\s\S]*?)\1/gi;
    let m;
    while ((m = fenceRe.exec(text)) !== null) {
      if (m[2] && m[2].trim()) blocks.push(m[2].trim());
    }
    if (blocks.length > 0) {
      const preferred = blocks.find(b => /WM\.plugins\.define|WM\.registerPlugin/.test(b));
      if (preferred) return preferred;
      return blocks.sort((a, b) => b.length - a.length)[0];
    }
    const openOnlyMatch = text.match(/`{3,}(?:javascript|js|mjs|ts)\s*\r?\n([\s\S]+)$/i);
    if (openOnlyMatch && openOnlyMatch[1] && openOnlyMatch[1].trim()) {
      return openOnlyMatch[1].trim();
    }
    return text;
  }

  function validatePluginCode(rawInput) {
    const code = extractPluginCode(rawInput);
    if (!code) {
      return { ok: false, error: 'Вставьте JavaScript-код модуля.' };
    }

    let factory;
    try {
      factory = new Function('WM', 'sdk', 'L', `"use strict";\n${code}`);
    } catch (err) {
      let hint = '';
      if (/:\s*\d+\.\d+\.\d+/.test(code)) {
        hint = ' (возможно, значение вроде version: 1.0.0 написано без кавычек)';
      } else if (/^\s*\d+[.)]\s+\S/.test(code) && !/^\s*(?:WM\.|const |let |var |function |\/)/.test(code)) {
        hint = ' (похоже, скопирован нумерованный текст вместо блока JS-кода)';
      }
      addPluginLog('err', 'validate', 'syntax', `${err.name}: ${err.message}${hint}`);
      return { ok: false, error: `Синтаксическая ошибка (${err.name}): ${err.message}${hint}`, code };
    }

    let captured = null;
    const probeDefine = (spec) => {
      captured = spec;
      return spec;
    };
    const probeWM = {
      plugins: {
        define: probeDefine,
        register: probeDefine
      },
      registerPlugin: probeDefine
    };

    setPluginWatchdog('__validate__', 'Проверка кода', 'validate');
    try {
      const ret = factory(probeWM, {}, window.L);
      if (!captured && ret && typeof ret === 'object' && typeof ret.init === 'function') {
        captured = ret;
      }
    } catch (err) {
      clearPluginWatchdogNow();
      addPluginLog('err', 'validate', 'parse', `${err.name}: ${err.message}`, err.stack || '');
      return {
        ok: false,
        error: `Ошибка при разборе модуля (${err.name}): ${err.message}`,
        code
      };
    }
    scheduleClearPluginWatchdog(800);

    if (!captured || typeof captured !== 'object') {
      addPluginLog('err', 'validate', 'contract', 'Не вызван WM.plugins.define(...)');
      return {
        ok: false,
        error: 'Код не вызвал WM.plugins.define({ id, name, init(sdk) { ... } }).',
        code
      };
    }

    const cleanId = sanitizeId(captured.id);
    if (!cleanId) {
      return { ok: false, error: 'В WM.plugins.define(...) отсутствует корректное поле id (латиница/цифры/дефис).', code };
    }
    if (typeof captured.name !== 'string' || !captured.name.trim()) {
      return { ok: false, error: 'В WM.plugins.define(...) отсутствует поле name (название модуля).', code };
    }
    if (typeof captured.init !== 'function') {
      return { ok: false, error: 'В WM.plugins.define(...) отсутствует функция init(sdk).', code };
    }

    addPluginLog('ok', cleanId, 'validate', `Код проверен: «${captured.name.trim()}» (entry: ${captured.entry || 'quickMenu'})`);

    return {
      ok: true,
      code,
      spec: {
        id: cleanId,
        name: captured.name.trim().slice(0, 64),
        version: captured.version ? String(captured.version).slice(0, 16) : '1.0.0',
        icon: captured.icon ? String(captured.icon).slice(0, 8) : '🧩',
        description: captured.description ? String(captured.description).slice(0, 220) : '',
        entry: captured.entry || 'quickMenu',
        permissions: Array.isArray(captured.permissions) ? captured.permissions : []
      }
    };
  }


  async function deactivatePlugin(id) {
    const rt = activeRuntime.get(id);
    if (!rt) return;
    activeRuntime.delete(id);

    try {
      rt.ac.abort();
    } catch (e) {}

    if (rt.spec && typeof rt.spec.destroy === 'function') {
      try {
        rt.spec.destroy();
      } catch (err) {
        addPluginLog('err', id, 'destroy', err.message || String(err), err.stack || '');
      }
    }

    for (let i = rt.disposables.length - 1; i >= 0; i--) {
      try {
        rt.disposables[i]();
      } catch (e) {}
    }

    addPluginLog('info', id, 'destroy', 'Модуль остановлен и очищен');
    syncQuickMenuDom();
  }

  async function activatePlugin(record) {
    if (!record || !record.code) return false;
    await deactivatePlugin(record.id);

    // Если activatePlugin вызвали до WM.plugins.init(), подхватываем карту напрямую
    if (!mapRef && WM.map) mapRef = WM.map;

    addPluginLog('info', record.id, 'init', `Запуск модуля «${record.name}» (карта: ${getMap() ? 'готова' : 'нет'})…`);
    setPluginWatchdog(record.id, record.name, 'init');

    const disposables = [];
    const ac = new AbortController();
    const sdkHooks = {};
    const sdk = createScopedSdk(record, disposables, ac, sdkHooks);
    const pluginWM = {
      plugins: {
        define: (spec) => WM.plugins.define(spec),
        register: (spec) => WM.plugins.register(spec)
      },
      registerPlugin: (spec) => WM.registerPlugin(spec)
    };

    let capturedSpec = null;
    const prevCapture = defineCaptureCb;
    defineCaptureCb = (spec) => { capturedSpec = spec; };

    try {
      const factory = new Function('WM', 'sdk', 'L', `"use strict";\n${record.code}`);
      const ret = factory(pluginWM, sdk, window.L);
      if (!capturedSpec && ret && typeof ret === 'object' && typeof ret.init === 'function') {
        capturedSpec = ret;
      }
    } catch (err) {
      clearPluginWatchdogNow();
      record.lastError = `${err.name}: ${err.message}`;
      record.enabled = false;
      addPluginLog('err', record.id, 'eval', `${err.name}: ${err.message}`, err.stack || '');
      if (!record.isTemp) await dbPut(record);
      for (const fn of disposables) { try { fn(); } catch (e) {} }
      showToast(`❌ Ошибка загрузки «${record.name}»: ${err.message}`, 3500);
      renderPluginsListUI();
      return false;
    } finally {
      defineCaptureCb = prevCapture;
    }

    if (!capturedSpec || typeof capturedSpec.init !== 'function') {
      clearPluginWatchdogNow();
      record.lastError = 'Не найден вызов WM.plugins.define({ ..., init(sdk) })';
      record.enabled = false;
      addPluginLog('err', record.id, 'eval', record.lastError);
      if (!record.isTemp) await dbPut(record);
      for (const fn of disposables) { try { fn(); } catch (e) {} }
      showToast(`❌ Плагин «${record.name}»: нет init(sdk)`, 3500);
      renderPluginsListUI();
      return false;
    }

    const rtEntry = { spec: capturedSpec, sdk, ac, disposables, runAction: sdkHooks.runAction };
    activeRuntime.set(record.id, rtEntry);

    try {
      await Promise.race([
        Promise.resolve(capturedSpec.init(sdk)),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Таймаут инициализации init(sdk) (>8 с)')), 8000))
      ]);

      // КРИТИЧНО: снимаем watchdog после успешного init(sdk), иначе при рестарте модуль отключится!
      scheduleClearPluginWatchdog(800);

      if (record.lastError) {
        record.lastError = null;
        if (!record.isTemp) await dbPut(record);
      }

      const hasOwnBtn = Array.from(registeredMenuActions.values()).some(x => x.pluginId === record.id);
      if (!hasOwnBtn && capturedSpec.entry === 'quickMenu' && typeof capturedSpec.onOpen === 'function') {
        sdk.ui.registerMenuButton({
          id: 'open',
          title: record.name,
          subtitle: record.description || 'Модуль плагина',
          icon: record.icon || '🧩',
          onClick: () => capturedSpec.onOpen(sdk)
        });
      }

      if (typeof capturedSpec.onPolygon === 'function') {
        sdk.userData.registerPolygonAction({
          id: 'poly-act',
          icon: record.icon || '🧩',
          label: record.name,
          onClick: (poly, ctx) => capturedSpec.onPolygon(poly, ctx, sdk)
        });
      }

      const menuBtns = Array.from(registeredMenuActions.values()).filter(x => x.pluginId === record.id).length;
      addPluginLog('ok', record.id, 'init', `Успешно запущен (кнопок в меню: ${menuBtns}, панелей: ${openUiPanels.filter(x => x.pluginId === record.id).length})`);

      renderPluginsListUI();
      updateSettingsSpoilerBadge();
      syncQuickMenuDom();
      return true;
    } catch (err) {
      clearPluginWatchdogNow();
      record.lastError = `${err.name}: ${err.message}`;
      record.enabled = false;
      addPluginLog('err', record.id, 'init', `${err.name}: ${err.message}`, err.stack || '');
      await deactivatePlugin(record.id);
      if (!record.isTemp) await dbPut(record);
      showToast(`❌ Плагин «${record.name}» отключён (сбой): ${err.message}`, 3600);
      renderPluginsListUI();
      updateSettingsSpoilerBadge();
      return false;
    }
  }

  async function installFromCode(rawInput, opts = {}) {
    const check = validatePluginCode(rawInput);
    if (!check.ok) {
      lastValidationError = check.error;
      lastRuntimeError = null;
      lastFailedPluginId = 'validate';
      lastValidated = null;
      return check;
    }

    lastValidationError = null;
    lastRuntimeError = null;
    lastFailedPluginId = null;
    lastValidated = check;


    const spec = check.spec;
    const now = Date.now();
    const existing = pluginRecords.find(p => p.id === spec.id);

    let targetId = spec.id;
    let codeToSave = check.code;

    if (existing && opts.asCopy) {
      let n = 2;
      while (pluginRecords.some(p => p.id === `${spec.id}-${n}`)) n++;
      targetId = `${spec.id}-${n}`;
      codeToSave = codeToSave.replace(
        new RegExp(`(['"])${spec.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`),
        `'${targetId}'`
      );
    }

    const isTemp = !!opts.isTemp;
    const record = {
      id: targetId,
      name: opts.name || spec.name,
      version: spec.version,
      icon: spec.icon,
      description: spec.description,
      entry: spec.entry,
      permissions: spec.permissions,
      code: codeToSave,
      enabled: opts.enable !== false,
      isTemp,
      createdAt: existing && !opts.asCopy ? existing.createdAt : now,
      updatedAt: now,
      lastError: null
    };

    addPluginLog(
      'info',
      targetId,
      'install',
      `${isTemp ? 'Тестовый запуск (без сохранения в память)' : 'Сохранение'} модуля «${record.name}»…`
    );

    const idx = pluginRecords.findIndex(p => p.id === targetId);
    if (idx !== -1) pluginRecords[idx] = record;
    else pluginRecords.push(record);
    recordsLoaded = true;

    if (!isTemp) {
      await dbPut(record);
    }

    let activated = true;
    if (record.enabled && !isSafeMode) {
      activated = await activatePlugin(record);
    } else {
      renderPluginsListUI();
      updateSettingsSpoilerBadge();
    }

    return { ok: true, activated, record };
  }

  async function enablePlugin(id) {
    const rec = pluginRecords.find(p => p.id === id);
    if (!rec) return false;
    rec.enabled = true;
    rec.lastError = null;
    rec.updatedAt = Date.now();
    if (!rec.isTemp) await dbPut(rec);
    if (isSafeMode) {
      showToast('⚠️ Приложение в безопасном режиме (?safe=1). Уберите параметр для автозапуска.');
      renderPluginsListUI();
      return false;
    }
    return await activatePlugin(rec);
  }

  async function disablePlugin(id) {
    const rec = pluginRecords.find(p => p.id === id);
    if (!rec) return;
    rec.enabled = false;
    rec.updatedAt = Date.now();
    await deactivatePlugin(id);
    if (!rec.isTemp) await dbPut(rec);
    renderPluginsListUI();
    updateSettingsSpoilerBadge();
  }

  async function removePlugin(id) {
    const rec = pluginRecords.find(p => p.id === id);
    await deactivatePlugin(id);
    pluginRecords = pluginRecords.filter(p => p.id !== id);
    if (!rec || !rec.isTemp) {
      await dbDelete(id);
      try {
        const prefix = `${LS_STORAGE_PREFIX}${id}__`;
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith(prefix)) localStorage.removeItem(k);
        }
      } catch (e) {}
    }
    renderPluginsListUI();
    updateSettingsSpoilerBadge();
    syncQuickMenuDom();
  }

  // =========================================================================
  // ГЕНЕРАТОР ПРОМПТА ДЛЯ НЕЙРОСЕТИ (PROMPT BUILDER)
  // =========================================================================
  const IDEA_PRESETS = [
    {
      id: 'slope_risk',
      label: '🏔️ Лавины / крутые склоны',
      name: 'Индикатор крутых склонов',
      task: 'Рассчитай растровый тепловой слой крутизны склонов на основе высот DEM (и при наличии отсутствия леса). Выдели пологие (<15° — безопасно), умеренные (15–30° — жёлтый), лавиноопасные (30–45° — красный) и обрывы (>45° — фиолетовый). Добавь в HUD ползунок минимального угла и прозрачности.',
      sources: ['map', 'dem', 'canopy'],
      outputs: ['grid', 'panel'],
      entry: 'quickMenu'
    },
    {
      id: 'solar_aspect',
      label: '☀️ Освещённость и тёплые склоны',
      name: 'Карта прогрева склонов',
      task: 'Построй карту солнечной экспозиции и угла падения солнечных лучей на рельеф на выбранную дату/час сцены (используя sdk.astro.getSunPosition, getSceneDate и sdk.dem.getSlopeAspect). Подсвети тёплые освещённые склоны янтарным цветом и оцени суммарную инсоляцию в выбранной точке.',
      sources: ['map', 'dem', 'astro'],
      outputs: ['grid', 'panel', 'probe'],
      entry: 'quickMenu'
    },
    {
      id: 'camp_finder',
      label: '⛺ Поиск места для лагеря',
      name: 'Подбор бивака',
      task: 'По кнопке в панели или выбору точки просканируй квадрат вокруг центра карты (шагом 30-50м): ищи участки с уклоном < 5°, вне воды, без густого леса (< 3 м кроны) и с хорошим прогнозом ветра/погоды. Покажи топ-10 подходящих точек маркерами на карте и в таблице отчёта.',
      sources: ['map', 'dem', 'canopy', 'water', 'weather'],
      outputs: ['vector', 'panel'],
      entry: 'quickMenu'
    },
    {
      id: 'poly_report',
      label: '⬠ Анализ полигона (высоты + лес)',
      name: 'Анализатор участка',
      task: 'Добавь кнопку в карточку пользовательских полигонов. По нажатию загрузи DEM и данные леса внутри границ полигона и покажи модальное окно с отчётом: мин/макс/средняя высота, процент залесённости, средняя высота деревьев, преобладающий уклон и доля водной поверхности.',
      sources: ['dem', 'canopy', 'water', 'userData'],
      outputs: ['modal', 'polygonAction'],
      entry: 'polygonAction'
    },
    {
      id: 'poly_export',
      label: '📦 Экспорт полигона в карту / GeoTIFF',
      name: 'Экспорт участка',
      task: 'Добавь кнопку в карточку пользовательских полигонов. По нажатию вычисли bbox полигона (sdk.geo.bboxOf), проверь размер через sdk.export.estimate и открой окно экспорта для этого участка (или дай сразу скачать GeoTIFF DEM, изолинии KML/GeoJSON и художественную карту с прогресс-баром).',
      sources: ['map', 'userData', 'geo', 'export'],
      outputs: ['panel', 'polygonAction'],
      entry: 'polygonAction'
    }
  ];

  const SDK_DOCS = {
    map: `### \`sdk.map\` и \`sdk.layers\` (Карта Leaflet и слои)
- \`sdk.map.get()\` -> экземпляр \`L.Map\`.
- \`sdk.map.getCenter()\` -> \`{ lat, lng }\`.
- \`sdk.map.getZoom()\` -> \`number\`.
- \`sdk.map.getBounds()\` -> \`{ north, south, east, west, leafletBounds }\`.
- \`sdk.map.flyTo(lat, lng, zoom?)\`, \`sdk.map.panTo(lat, lng)\`.
- \`sdk.map.distance({ lat, lng }, { lat, lng })\` -> расстояние в метрах.
- \`sdk.map.createPane(name, zIndex = 440, { pointerEvents? })\` -> имя созданной панели (строка). Порядок слоёв в приложении:
  - \`278..304\` — тематические растры (под лесом ФГИС \`305\` и 3D-отмывкой \`310\`);
  - \`315..330\` — над 3D-отмывкой, под деревьями (\`334\`) и подписями OSM (\`335\`) — оптимально для тепловых карт и аналитики;
  - \`350\` — растровый слой Wikimapia; \`390..395\` — полигоны пользователя;
  - \`420..460\` — векторные полигоны Wikimapia; \`480+\` — линии навигации, маркеры и акценты поверх всего (для прозрачных для клика растров передавай \`{ pointerEvents: 'none' }\`).
- \`sdk.map.on(eventName, handler)\` -> подписка на события карты (авто-отписка при \`destroy\`).
- \`await sdk.map.pickPoint({ title?, prompt? })\` -> \`Promise<{ lat, lng } | null>\` (режим выбора точки на карте или в центре прицела).
- \`sdk.layers.add(leafletLayer, { overlayName?, inLayersControl? })\` -> добавляет слой на карту (автоудаление при выключении).
- \`sdk.layers.remove(leafletLayer)\`.
- \`sdk.layers.createLayerGroup({ autoAdd?, overlayName?, inLayersControl? }?)\` -> \`L.LayerGroup\` (по умолчанию сразу добавляется на карту; при \`autoAdd: false\` регистрируется без немедленного показа).
- \`sdk.layers.createCanvasGrid(renderFn, { minZoom?, maxZoom?, maxNativeZoom?, opacity?, pane?, overlayName?, inLayersControl?, autoAdd?, dpr?, bounds?, keepBuffer?, updateWhenIdle? })\` -> удобный растровый \`L.GridLayer\` (\`dpr: true\` включает HiDPI до 2x; \`bounds\` ограничивает область отрисовки; \`keepBuffer\` 0..2; \`updateWhenIdle\` по умолчанию \`true\`). Для фоновых тепловых слоёв создавай панель ниже подписей: \`const pane = sdk.map.createPane('heat', 315)\`. В \`renderFn(ctx, coords, info)\` передаётся \`ctx\` (2D-контекст размером \`info.width\`×\`info.height\`, обычно 256×256), \`coords = { x, y, z }\`, \`info = { size, width, height, nw, se, center, bounds, signal }\`.
- \`sdk.quickMeasure\`: \`isAvailable()\`, \`isActive()\`, \`openTool()\`, \`closeTool()\`, \`clearPoints()\`, \`toggle(force?)\` — управление инструментом быстрого 2D/3D-измерения расстояния и профиля рельефа.`,

    dem: `### \`sdk.dem\` (Высоты рельефа DEM, матрицы тайлов, уклон, профиль)
- \`sdk.dem.isAvailable()\` / \`sdk.dem.isActive()\` -> \`boolean\`.
- \`sdk.dem.getElevation(lat, lng)\` -> \`number | null\` (высота в метрах синхронно из кэша; может вернуть \`null\`, если тайлы ещё не загружены).
- \`await sdk.dem.ensureArea(boundsOrTarget, { zoom?, maxTiles?, padded?, onProgress? })\` -> предзагрузка DEM-тайлов для области \`{ north, south, east, west }\` или круга \`{ lat, lng, radiusM }\` (\`maxTiles\` по умолчанию 25, максимум 49 — при превышении зум автоматически понижается). Возвращает \`{ loaded, failed, zoom, total }\`.
- \`await sdk.dem.getTileHeights(z, x, y, { source?, signal? })\` / \`sdk.dem.getTileHeightsSync(z, x, y, source?)\` -> прямой доступ к декодированному в Worker кэшу \`tileHub\`: возвращает \`{ heights: Float32Array | null, size: 256 | 512, state: 'ok' | 'sea', z, x, y, source } | null\` (для \`state === 'sea'\` высоты равны 0; внутри \`heights\` возможны \`NaN\` на пустых краях). Оптимально для расчётов в \`createCanvasGrid\` без тригонометрии и canvas-декодирования.
- \`sdk.dem.sampleTileGrid(z, x, y, step = 4, gridN = 64, pad = 0)\` -> синхронная прореженная матрица высот \`Float32Array((gridN + 1 + pad*2)^2) | null\` для тайла (для \`pad > 0\` нужна предзагрузка с \`padded: true\`; для \`pad = 0\` работает и с обычным кэшем \`tileHub\`).
- \`sdk.dem.getConfig()\` -> текущий конфиг рельефа (\`demSource\`, \`hillshadeEnabled\`, \`contoursEnabled\`, \`zFactor\`, \`sunMode\`, \`manualTimeHour\`, \`manualDateStr\` и др.).
- \`sdk.dem.getHealth()\` -> \`{ degraded, fallbackTo, primaryDown }\`; \`sdk.dem.getSources()\` -> список доступных DEM-источников (\`fabdem\`, \`copernicus\`, \`mapterhorn\`, \`aws\`); \`sdk.dem.getActiveSourceInfo()\`.
- \`sdk.dem.onChange(handler)\` -> подписка на загрузку новых тайлов DEM и смену источника/видимости (\`wm:dem-change\`); возвращает \`off()\`.
- \`sdk.dem.getSlopeAspect(lat, lng, stepMeters = 25)\` -> \`{ elev, slopeDeg, slopePct, aspectDeg } | null\` (уклон и направление склона вниз от Севера 0..360°).
- \`sdk.dem.sampleProfile(points, { maxSamples? })\` -> профиль высот по массиву \`[{ lat, lng }, ...]\`: \`{ samples, totalHoriz, total3d, ascent, descent, minElev, maxElev, hasData }\`.
- \`sdk.dem.getStats()\` -> \`{ minH, maxH, span }\` по видимому экрану.`,

    canopy: `### \`sdk.canopy\` (Лес, высота крон 1м и породы/покров GLC_FCS30D 30м)
- \`sdk.canopy.isAvailable()\` -> \`boolean\`.
- \`sdk.canopy.getVersion()\` -> \`'v1' | 'v2'\` (\`v1\` — Meta/WRI GEE 1 м, глобальный охват; \`v2\` — Meta CHM v2 DINOv3, нативный предел детализации **\`z17\`** — при \`z > 17\` выполняется оверзум с \`z17\`, поэтому для \`createCanvasGrid\` в режиме \`v2\` рекомендуется \`maxNativeZoom: 17\`).
- \`sdk.canopy.getSettings()\` -> копия текущих настроек слоя леса; \`sdk.canopy.getNetworkDiagnostics()\` -> статус зеркал; \`sdk.canopy.onVersionChange(({ version }) => ...)\` -> подписка на смену версии (возвращает \`off()\`).
- \`await sdk.canopy.fetchHeightTile(z, x, y, { source?, timeoutMs?, returnEmpty?, signal? }?)\` -> \`Uint8Array(65536) | null\` (готовая матрица 256×256 высот крон в метрах \`0..254\`; в \`v2\` читает напрямую из COG/офлайн-кэша. Если в тайле нет деревьев, возвращает \`null\` для быстрого пропуска, либо нулевой буфер при \`returnEmpty: true\`). Оптимально для \`createCanvasGrid\` вместо 65 536 вызовов \`getHeightAtNorm\`.
- \`sdk.canopy.getHeightTileSync(z, x, y, { source?, returnEmpty? }?)\` -> синхронное чтение \`Uint8Array(65536) | null\` из кэша \`v2\`.
- \`sdk.canopy.getHeightAt(lat, lng)\` -> \`number\` (высота крон в метрах синхронно из кэша; 0 если леса нет или тайл не загружен).
- \`sdk.canopy.getHeightAtNorm(xn, yn)\` -> быстрое синхронное чтение высоты крон (м) по нормализованным координатам WebMercator \`[0..1]\` без тригонометрии.
- \`await sdk.canopy.ensureTileDataAsync(z, x, y, timeoutMsOrOpts?)\` -> загрузка одного 1-метрового тайла высот крон в кэш (\`Promise<boolean>\`) для последующего чтения через \`getHeightAt\` / \`getHeightAtNorm\`.
- \`await sdk.canopy.loadArea(lat, lng, radiusM, zoom = 13, { onProgress? })\` -> загружает тайлы высот деревьев вокруг точки; возвращает \`{ total, downloaded, cached, failed }\`.
- \`await sdk.canopy.loadLandCoverArea(boundsOrTarget, { onProgress? })\` -> предзагрузка тайлов пород и покрова GLC_FCS30D (z12, 30 м) для области \`sdk.map.getBounds()\` / \`{ north, south, east, west }\` или \`{ lat, lng, radiusM }\`.
- \`sdk.canopy.getLandCoverAtSync(lat, lng)\` -> синхронно из кэша \`{ code, nameRu, group, species, leaf, closure, evergreen, wetland, orchard, irrigated, rock, hex } | null\`. Основные коды \`code\`: \`71,72\` — хвойный вечнозелёный (редкий/сомкнутый), \`81,82\` — лиственничный, \`51,52\` — вечнозелёный широколиственный, \`61,62\` — лиственный широколиственный, \`91,92\` — смешанный лес, \`120,121,152\` — кустарник, \`130\` — луг/травянистый покров, \`140\` — лишайники и мхи, \`181\` — заболоченный лес/топь, \`182,183\` — болото/пойма, \`10,12,20\` — пашня/сады, \`190\` — застройка, \`200,201\` — пески/скалы, \`210\` — вода.
- \`sdk.canopy.getSpeciesAtSync(lat, lng)\` -> синхронно \`'conifer' | 'deciduous' | 'mixed' | 'nonforest' | null\`.
- \`await sdk.canopy.fetchLandCoverTile(z, x, y)\` -> \`Uint8Array(65536) | null\` (матрица 256×256 числовых кодов \`code\` GLC_FCS30D; удобно для быстрого \`createCanvasGrid\`).
- \`sdk.canopy.getLandCoverClasses()\` -> полный массив всех 31 классов GLC_FCS30D (\`code, nameRu, group, species, hex\`).
- \`await sdk.canopy.sampleVegetationAt(lat, lng)\` -> \`{ glc, canopy }\` (класс покрова с мозаикой 5×5 и локальная сомкнутость/высота в одной точке).`,


    water: `### \`sdk.water\` (Вода ESA 10m + паводки GloFAS и гидрология OSM)
- \`sdk.water.isHydroAvailable()\` -> \`boolean\` (доступен ли модуль гидродиагностики).
- \`sdk.water.getWaterAtSync(lat, lng)\` -> \`1\` (вода), \`0\` (суша) или \`null\` (тайл не загружен).
- \`await sdk.water.ensureArea(bounds?, zoom?)\` -> предзагрузка водной маски для области.
- \`await sdk.water.fetchTile(z, x, y)\` -> \`Uint8Array(65536) | null\` (256×256; значения \`> 127\` — вода).
- \`await sdk.water.analyzeAt(lat, lng, { signal? }?)\` (или \`({ lat, lng })\`) -> единая оценка гидрологического риска в точке: сам собирает с кэшированием GloFAS, OSM, погоду (с офлайн-фоллбэком), рельеф и почву и возвращает \`{ risk, susceptibility, dynamic, v: { title, walk, car, gear, icon, color }, outlook, floodPos, floodScore, floodText, isWetland, isOpenWater, isPeat, flood, osm, wx, terrain, soil } | null\`.
- \`await sdk.water.getFloodForecast(lat, lng)\` -> кэшированный прогноз стока рек Copernicus GloFAS (\`cur\`, \`median\`, \`p75\`, \`p90\`, \`level\`, \`trend\`, \`daily7\`).
- \`await sdk.water.getHydroWeather(lat, lng)\` -> кэшированная 5-слойная влажность почвы (\`m0_1\`..\`m27_81\`), снег, промерзание, осадки (\`rain24\`, \`rain72\`, \`rain7\`, \`fc72\`, \`api\`) с фоллбэком на офлайн-кэш.
- \`await sdk.water.getOsmHydro(lat, lng)\` -> кэшированные реки, ручьи, болота, родники OSM вокруг точки (\`inside\`, \`nearest\`, \`items\`).
- \`sdk.water.analyze({ flood, osm, wx, terrain, soil })\` -> синхронный расчёт риска по готовому набору данных.
- \`sdk.water.openDiagnosis(lat, lng)\` / \`sdk.water.openPlaceInsight(lat, lng)\` -> открыть окно гидродиагностики или экспресс-разведки точки.`,

    osm: `### \`sdk.osm\` (OSM через Postpass SQL [ПРИОРИТЕТ], Overpass, дороги, здания, геокодер)
- **ОСНОВНОЙ СПОСОБ ЗАПРОСОВ К OSM — \`await sdk.osm.postpass(sql, { geojson?: true|false, timeoutMs? })\`** (сервер PostGIS \`postpass.geofabrik.de\`, быстрый и стабильный).
  - **Таблицы/вьюхи** (SRID 4326): \`postpass_point\` (точки, \`osm_type='N'\`), \`postpass_line\` (линии, \`length_m\`), \`postpass_polygon\` (полигоны, \`area_m2\`), а также объединённые вьюхи \`postpass_pointpolygon\`, \`postpass_pointline\`, \`postpass_linepolygon\`, \`postpass_pointlinepolygon\`.
  - **Колонки:** \`osm_type\`, \`osm_id\`, \`tags\` (\`jsonb\`), \`geom\` (\`geometry\`, 4326).
  - **Правила SQL для Postpass:**
    1. Обязательно выбирай \`geom\` (НЕ оборачивай в \`ST_AsGeoJSON\`) — Postpass сам возвращает GeoJSON \`FeatureCollection\` (\`data.features\`, где \`f.geometry\` и \`f.properties.tags\`). Если нужны только агрегаты/подсчёт без геометрии — передай \`{ geojson: false }\`, тогда вернётся \`{ result: [...] }\`.
    2. Пространственный фильтр по экрану пиши через \`&& ST_MakeEnvelope(\${b.west}, \${b.south}, \${b.east}, \${b.north}, 4326)\` (порядок: **west, south, east, north** — иначе не сработает индекс!). Для радиуса вокруг точки: \`geom && ST_Expand(ST_SetSRID(ST_MakePoint(lng, lat), 4326), 0.05) AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography, radiusM)\` (в \`ST_MakePoint\` сначала **lng**, потом **lat**!).
    3. Теги фильтруй через \`jsonb\`: \`tags->>'natural' = 'spring'\`, \`tags ? 'name'\`, \`tags->>'amenity' IN ('cafe','restaurant')\`. Всегда ставь \`LIMIT 500\` (или разумный лимит).
  - **Пример:**
    \`const fc = await sdk.osm.postpass(\\\`SELECT osm_id, osm_type, tags, geom FROM postpass_pointpolygon WHERE tags->>'amenity' = 'drinking_water' AND geom && ST_MakeEnvelope(\${b.west}, \${b.south}, \${b.east}, \${b.north}, 4326) LIMIT 300\\\`);\` -> вернёт GeoJSON \`{ type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: { osm_id, osm_type, tags } }] }\`.
- \`await sdk.osm.overpass(overpassQL, { timeoutMs?, format?: 'json' | 'xml', endpoints?, signal?, postpassSql?, preferPostpass? })\` -> встроенный роутер по живым зеркалам Overpass (\`maps.vk.com\`, \`overpass.private.coffee\`, \`overpass-api.de\`) с автоматическим \`POST\` и переключением при сбоях.
  - Для текущих объектов без истории передавай \`postpassSql\` (тогда сначала сработает Postpass; учитывай разницу формата: \`data.features\` у Postpass vs \`data.elements\` у Overpass).
  - **Для истории правок / Attic Data (\`[adiff:...]\`, \`[diff:...]\`, \`[date:...]\`)** Postpass НЕ хранит историю! Используй \`await sdk.osm.overpass(ql, { format: 'xml', timeoutMs: 75000, signal })\` с \`[out:xml]\` — вернётся строка XML (разбирай через \`DOMParser\`).
  - **КРИТИЧНО для скорости Overpass QL:** НИКОГДА не пиши пост-фильтр \`nwr(bbox)(if: is_tag("a") || is_tag("b"))\` — это заставляет сервер читать всю геометрию в области и вызывает таймауты 502/504! Всегда используй индексное объединение: \`( nwr["a"](bbox); nwr["b"](bbox); );\`.
  - Если даёшь пользователю поле для ввода URL Overpass, указывай по умолчанию \`https://maps.vk.com/osm/tools/overpass/api/interpreter\` (а не \`overpass-api.de\`) и передавай его через \`{ endpoints: [customUrl] }\` — не делай ручной \`GET\`-запрос, не дописывай \`?data=\` к URL и не используй \`sdk.net.fetchText(..., { corsFallback: true })\`.
- \`sdk.osm.isEnabled()\` / \`sdk.osm.toggle(force?)\` / \`sdk.osm.getConfig()\` -> статус гравюрного слоя OSM на карте, его включение/выключение и копия настроек видимости и стиля элементов (\`forest\`, \`parks\`, \`peaks\`, \`roads\`, \`railways\`, \`water\`, \`pois\`, \`buildings\`, \`labels\`).
- \`await sdk.osm.fetchMvtTile(z, x, y)\` -> векторный тайл Shortbread v1 MVT (\`vector.openstreetmap.org\` / резерв \`openstreetmap.jp\`, \`z >= 9\`, оверзум с \`z14\`); загружается независимо от того, включён ли слой дорог на карте. Возвращает \`{ layers: { streets, water_polygons, water_lines, land, buildings, place_labels, water_lines_labels, water_polygons_labels, pier_lines, pier_polygons, public_transport, pois }, shift, parentX, parentY } | null\`.
- \`await sdk.osm.fetchOmtTile(z, x, y)\` -> векторный тайл OpenMapTiles (\`tiles.openfreemap.org\` / резерв \`versatiles.org\`, \`z >= 7\`, оверзум с \`z12\`); работает независимо от настроек слоя. Содержит слои горных вершин/перевалов/вулканов и заповедников/нацпарков: \`{ layers: { mountain_peak: { extent, features }, park: { extent, points, polys } }, shift, parentX, parentY } | null\` (у \`mountain_peak\` в \`props\`: \`name\`, \`name:ru\`, \`class\`, \`ele\`, \`rank\`; у \`park\` — раздельные массивы \`points\` и \`polys\` с \`name\`, \`name:ru\`, \`class\`, \`rank\`).
- \`sdk.osm.getRoadSegments(z, tx, ty, onReady?)\` / \`sdk.osm.getRiverData(z, tx, ty, onReady?)\`.
- \`await sdk.osm.samplePointLandCover(lat, lng)\` -> определить тип покрова местности по данным векторных слоёв OSM в точке.
- \`await sdk.osm.fetchOmtBuildingsTile(z, x, y)\` -> загрузить тайл контуров и высот зданий OMT/OSM.
- \`await sdk.osm.buildTerrainFeatureMask(z, x, y, roadTypes = 'drive')\` -> построить растровую маску дорог/объектов рельефа для тайла \`{ z, x, y }\`.
- \`await sdk.osm.loadBuildingsArea(lat, lng, radiusM = 1500, { onProgress?, signal? }?)\` -> предзагрузка контуров и высот зданий OSM вокруг точки.
- \`sdk.osm.getBuildingHeightAt(lat, lng, defaultH = 7.0)\` -> высота здания в точке (метры синхронно из загруженного кэша или \`0\`, если здания нет).
- \`await sdk.osm.probeOverpass(force?)\` / \`sdk.osm.getOverpassStatus()\` -> проверка пинга и статуса зеркал Overpass.
- \`await sdk.osm.geocode(query, lat?, lng?)\` -> поиск адресов и топонимов через Photon/Nominatim (\`[{ title, subtitle, lat, lon }]\`).`,


    weather: `### \`sdk.weather\` (Прогноз погоды Open-Meteo + офлайн-кэш)
- \`await sdk.weather.get(lat, lng)\` -> JSON Open-Meteo (\`timezone\`, \`utc_offset_seconds\`, \`elevation\`, в офлайне пытается вернуть ближайший кэш):
  - \`hourly\`: \`time\`, \`temperature_2m\` (°C), \`apparent_temperature\` (°C), \`dew_point_2m\` (°C), \`relative_humidity_2m\` (%), \`pressure_msl\` (гПа), \`surface_pressure\` (гПа), \`precipitation\` (мм), \`weather_code\` (WMO), \`cloud_cover\` (%), \`visibility\` (м), \`uv_index\`, \`wind_speed_10m\` (м/с), \`wind_gusts_10m\` (м/с), \`wind_direction_10m\` (°), \`snow_depth\` (м), \`snowfall\` (см), \`soil_temperature_0cm\`, \`soil_temperature_6cm\` (°C), \`soil_moisture_0_to_1cm\`, \`soil_moisture_1_to_3cm\` (м³/м³).
  - \`daily\` (\`past_days=5\`, \`forecast_days=7\`): \`time\`, \`weather_code\`, \`precipitation_sum\`.`,


    astro: `### \`sdk.astro\` (Астрономия: Солнце, Луна, солнечное время и часовой пояс)
- \`sdk.astro.getSunPosition(date, lat, lng)\` -> \`{ azimuthDeg, altitudeDeg }\` (азимут строго \`0..360°\`).
- \`sdk.astro.getSunTimes(date, lat, lng, height = 0)\` -> \`{ sunrise, sunset, solarNoon, dawn, dusk, ... }\` (\`height\` — высота наблюдателя над уровнем моря в метрах для точного расчёта в горах).
- \`sdk.astro.getMoonPosition(date, lat, lng)\` -> \`{ azimuthDeg, altitudeDeg, distanceKm, parallacticAngle, parallacticAngleDeg }\` (\`parallacticAngle\` в радианах и \`parallacticAngleDeg\` в градусах — наклон серпа Луны).
- \`sdk.astro.getMoonIllumination(date)\` -> \`{ fraction, phase, angle }\`.
- \`sdk.astro.getMoonTimes(date, lat, lng, inUTC = false)\` -> \`{ rise?, set?, alwaysUp?, alwaysDown? } | null\` (время восхода и заката Луны).
- \`sdk.astro.getTimezone(lat, lng)\` -> строка IANA часового пояса точки (например, \`'Europe/Moscow'\`, полностью офлайн) или \`null\`.
- \`sdk.astro.getLighting(lat, lng)\` -> текущее освещение сцены 3D-рельефа.
- \`sdk.astro.getSolarEvents(lat?, lng?, date?)\` -> \`{ rise, set, sigma, valid, noon }\` — местное солнечное время восхода/заката (0..24 ч, где \`12.0\` = истинный полдень) без привязки к часовому поясу браузера.
- \`sdk.astro.solarHourToDate(hour, lat?, lng?, date?)\` -> переводит местный солнечный час (\`0..24\`) в точный объект \`Date\`.
- \`sdk.astro.getSceneTimeConfig()\` -> настройки солнца 3D-рельефа (\`{ sunMode, manualTimeHour, manualDateStr, sunAzimuth, sunAltitude }\`).
- \`sdk.astro.getSceneDate(lat?, lng?)\` -> \`Date\`, синхронизированная с текущим ползунком времени/даты 3D-рельефа (или реальное время при \`sunMode === 'suncalc'\`).
- \`sdk.astro.onSceneTimeChange(handler)\` -> подписка на изменение времени, даты или положения солнца в 3D-рельефе (\`wm:dem-light-change\`); возвращает \`off()\`.`,

    gps: `### \`sdk.gps\` и \`sdk.compass\` (Геопозиция, шагомер PDR, навигация и компас)
- \`sdk.gps.getPosition()\` -> \`{ lat, lng, accuracy, altitude, speed, heading, timestamp } | null\`.
- \`await sdk.gps.acquire()\` -> \`Promise<{ lat, lng }>\`.
- \`sdk.gps.onUpdate(pos => ..., { watch?: true, immediate?: false, background?: false })\` -> подписка на живой поток координат (\`{ lat, lng, accuracy, altitude, speed, heading, timestamp, isPdr, isSpoofed }\`); при \`background: true\` GPS не отключается в фоне/при выключенном экране в APK. Возвращает функцию отписки \`off()\` (автоочистка при \`destroy\`).
- \`sdk.gps.navigateTo({ id?, title, lat, lng })\` -> включает линию ведения и счётчик расстояния/ETA к цели на карте.
- \`sdk.gps.clearNavigation()\` / \`sdk.gps.getNavigationTarget()\` / \`sdk.gps.isSpoofed()\`.
- \`sdk.gps.isFollowActive()\` / \`sdk.gps.startFollow()\` / \`sdk.gps.stopFollow()\` -> проверка и управление режимом слежения камеры за GPS.
- \`sdk.gps.getCourse()\` -> текущий сглаженный курс движения в градусах (\`0..360\`) или \`null\`.
- \`sdk.gps.isPdrActive()\` / \`sdk.gps.getPdrState()\` / \`sdk.gps.onPdrStep(d => ...)\` (шаг, азимут, счётчик, высота барометра).
- \`sdk.gps.onPdrTelemetry(data => ..., { throttleMs? }?)\` -> поток сырой телеметрии акселерометра и гироскопа (\`{ ax, ay, az, dynMag, upAccel, gyroMag, heading, altitude, isBlockedByZupt, threshold, magneticAnomaly, hasHardwareGyro }\`; работает даже при выключенном шагомере, возвращает \`off()\`).
- \`sdk.gps.getPdrDebugSnapshot()\` -> срез фильтра ориентации (\`{ fused, rawMadgwick, anomaly, q, biasZ, dynMag, upAccel } | null\`).
- \`sdk.gps.resetPdrSteps()\` / \`sdk.gps.setPdrAltitude(altMeters)\` -> сброс счётчика шагов PDR и ручная установка текущей высоты (м).
- \`sdk.gps.playPdrCue({ freq?, durationMs?, force? }?)\` -> короткий звуковой сигнал (по умолчанию \`880 Гц\`, \`60 мс\`; \`force: true\` воспроизводит даже при выключенном звуке шагов).
- \`await sdk.gps.requestPdrPermissions()\` -> запрос разрешений на датчики движения/ориентации (iOS) и разблокировка WebAudio (\`{ orientation, motion }\`).
- \`sdk.compass.getHeading()\` -> азимут устройства \`0..360\` или \`null\`; \`sdk.compass.getDeclination(lat, lng)\` -> магнитное склонение WMM2025 (°).
- \`sdk.compass.onHeading(deg => ..., { autoStart?: true, immediate?: false })\` -> подписка на изменение угла компаса (\`0..360°\`); возвращает \`off()\`.
- \`await sdk.compass.start()\` -> запрашивает разрешение на датчики ориентации (важно для iOS/Safari) и запускает компас.`,

    soil: `### \`sdk.soil\` (Почвенные профили, биотопы, гидрология и агрометео)
- \`sdk.soil.isAvailable()\` -> \`boolean\`.
- \`await sdk.soil.getAt(lat, lng)\` -> профиль почвы ISRIC SoilGrids (\`ph\`, \`sand\`, \`clay\`, \`silt\`, \`soc\`, \`nitrogen\`, \`cn\`, \`cec\`, \`cfvo\`, \`bdod\`, \`hydro\`); в офлайне ищет ближайшую точку кэша.
- \`await sdk.soil.getCached(lat, lng, maxDistM?)\` -> чтение только из офлайн-кэша.
- \`await sdk.soil.getLandCover(lat, lng)\` -> покров местности: \`wetland\`, \`forest\`, \`leaf\`, \`farm\`, \`grass\`, \`sand\`, \`urban\`, \`parkName\`, \`nearRoad\`, \`nearWaterway\`.
- \`await sdk.soil.getTerrain(lat, lng)\` -> рельеф в точке (\`elevationM\`, \`slopeDeg\`, \`aspectDeg\`, \`isDepression\`, \`isValleyBottom\`, \`isRidge\`, \`wetness\`).
- \`await sdk.soil.fetchAgro(lat, lng)\` -> агрометео (\`soilT0\`, \`soilT6\`, \`soilT18\`, \`m0\`, \`m39\`, \`rain3\`, \`rain7\`, \`rain14\`, \`waterBalance\`, \`dewLikely\`, \`tmin3\`).
- \`const moist = sdk.soil.assessMoisture(soil.hydro, agro)\` -> оценка влажности перед вызовом \`matchBiotopes(soil, terrain, moist, lat, lng, lc)\` и \`computeFungalIndex(soil, agro, terrain, moist, month, lc)\`.
- \`sdk.soil.getBiotopes()\` (или \`sdk.soil.BIOTOPES\`) -> 15 эталонов биотопов (\`id\`, \`title\`, \`soilTypeRu\`, \`profile\`, \`description\`, \`trees\`, \`plants\`, \`fungi: { spring, summer, autumn, winter }\`, \`foragingTip\`).
- \`sdk.soil.computeHydroProps(sandPct, clayPct, socGkg?, bdodVal?, orgIdx?)\` -> расчёт \`{ thetaS, fc, pwp, awc, ks, drainage: { label, tone, note } }\`.
- Расшифровки: \`usdaTexture(sand, clay, silt?)\`, \`interpretPh(ph)\`, \`interpretHumus(socGkg)\`, \`interpretCN(cn)\`, \`interpretNitrogen(n)\`, \`interpretCec(cec)\`, \`interpretStoniness(cfvo)\`, \`aspectInfo(deg)\`, \`seasonOfMonth(month)\`.
- \`sdk.soil.whereToGo({ moist, agro, terrain, fungal, biotope, soil })\` / \`sdk.soil.openDiagnosis(lat, lng)\`.`,

    geo: `### \`sdk.geo\` (Парсер координат, геометрия полигонов и часовой пояс)
- \`sdk.geo.parseCoordinates(textOrUrl)\` -> \`{ lat, lon, format, source, desc } | null\` (Google/Яндекс/OSM/Wikimapia, DMS/DDM/DD).
- \`sdk.geo.pointInPoly(lat, lng, points)\` -> \`boolean\` (поддерживает \`[{ lat, lng }]\` и \`[[lat, lng]]\`).
- \`sdk.geo.bboxOf(points)\` -> \`{ w, s, e, n }\`; \`sdk.geo.areaOf(points)\` -> площадь полигона в м²; \`sdk.geo.tilesFor(bounds, z, max?)\`; \`sdk.geo.tileBBox(x, y, z)\`.
- \`sdk.geo.getTimezone(lat, lng)\` -> строка IANA часового пояса точки (например, \`'Europe/Moscow'\`, полностью офлайн; для форматирования времени используй \`new Intl.DateTimeFormat('ru-RU', { timeZone: tz, ... })\`).`,

    inat: `### \`sdk.inat\` (Флора, фауна, грибы и ареалы iNaturalist)
- \`sdk.inat.isAvailable()\` / \`sdk.inat.isEnabled()\` / \`sdk.inat.getConfig()\`.
- \`sdk.inat.enable()\` / \`sdk.inat.disable()\` / \`sdk.inat.refresh()\` / \`sdk.inat.setConfig(patch)\` -> управление слоем на карте, обновление и настройка фильтров (\`taxa\`: \`'Plantae,Fungi'|'Plantae'|'Fungi'|'Aves'|'Insecta'|'Mammalia'|'Amphibia,Reptilia'|'all'\`, \`phenology\`: \`'any'|'flowering'|'fruiting'|'budding'|'vegetative'\`, \`lifestageInsects\`: \`'any'|'adult'|'larva'|'pupa'|'nymph'|'egg'\`, \`lifestageAnimals\`: \`'any'|'adult'|'juvenile'\`, \`season\`: \`'any'|'current'|'spring'|'summer'|'autumn'|'winter'\`, \`month\`: \`'any'|'1'..'12'\`, \`quality\`: \`'any'|'research'|'needs_id'\`, \`wildOnly\`, \`nativeOnly\`, \`threatenedOnly\`, \`photosOnly\`, \`limit\`).
- \`sdk.inat.getActiveObservations()\` -> массив уже загруженных и видимых на экране наблюдений (\`[{ id, _lat, _lng, taxon, quality_grade, observed_on, positional_accuracy, ... }]\`).
- \`await sdk.inat.fetchObservationFullDetails(obsId)\` -> полная карточка наблюдения по ID (описание, все фото, звуки, определения, комментарии, фенофаза).
- \`await sdk.inat.fetchTaxonFullDetails(taxonId)\` -> полные данные вида по ID (иерархия \`ancestors\`, статус охраны, фото вида, мировое число находок).
- \`await sdk.inat.fetchTaxonMapLayers(taxonId)\` -> проверка доступности слоёв ареала для вида: \`{ ranges, geomodel, geomodel_comparison, geomodel_taxon_range }\` (вызывай перед \`showRange\`).
- \`await sdk.inat.searchTaxa(query)\` -> автодополнение видов с русскими названиями.
- \`await sdk.inat.searchObservations(query, 'global' | 'screen', taxon?)\` -> \`{ results, total }\`.
- \`await sdk.inat.suggestAround(lat, lng, month?, iconic?)\` -> вероятные виды вокруг точки (\`Plantae\`, \`Fungi\`, \`Aves\`, \`Insecta\`, \`Mammalia\`, \`all\`).
- \`await sdk.inat.getSeasonality(taxonId)\` / \`await sdk.inat.getSimilarSpecies(taxonId)\`.
- \`sdk.inat.filterOnMap(query, taxon?)\` / \`sdk.inat.clearMapFilter()\` / \`sdk.inat.showRange(taxon, type?)\` / \`sdk.inat.clearRange()\`.
- \`sdk.inat.openCard(obs)\` / \`await sdk.inat.openTaxonCard(taxonOrId)\` -> открыть карточку конкретного наблюдения или справочную карточку вида (без привязки к точке).`,

    svf: `### \`sdk.svf\` (Анализ открытости неба — Sky View Factor)
- \`sdk.svf.isAvailable()\` / \`sdk.svf.isActive()\` -> \`boolean\`.
- \`sdk.svf.enable({ openPanel? }?)\` / \`sdk.svf.disable()\` / \`sdk.svf.toggle(force?)\` -> управление слоем SVF на карте (возвращают \`boolean\`).
- \`sdk.svf.getConfig()\` / \`sdk.svf.setConfig(patch)\` -> чтение и изменение параметров SVF (\`mode\`: \`'zaksek' | 'cosine' | 'slope'\`, \`quality\`: \`'fast' | 'standard' | 'high'\`, \`radiusM\`: \`100..5000\`, \`zFactor\`, \`palette\`, \`invertPalette\`, \`rangeMin\`, \`rangeMax\`, \`opacity\`, \`blendMode\`, \`hideWater\`, \`curvatureCorr\`, \`useCanopy\`, \`canopySeason\`: \`'auto' | 'summer' | 'spring_fall' | 'winter'\`, \`useBuildings\`, \`buildingDefaultH\`).
- \`sdk.svf.probe(lat, lng)\` (или \`{ lat, lng }\` / \`[lat, lng]\`) -> синхронный расчёт открытости неба по загруженному DEM (и лесу/зданиям при \`useCanopy\`/\`useBuildings\`): \`{ elev, svf, svfPct, svfTerrainPct, svfZaksekPct, svfCosinePct, meanHorizonDeg, maxHorizonDeg, maxHorizonAz, maxHorizonDistM, minHorizonDeg, minHorizonAz, terrainClass, classColor, anglesDeg, horizonDeg, horizonSolidDeg, horizonTotalDeg, horizonTerrainDeg }\` или \`{ missingDem: true }\`.
- \`await sdk.svf.showProbe(lat, lng)\` -> сам догружает недостающий DEM, лес и здания, открывает на карте карточку с полярной диаграммой закрытия горизонта 360° и возвращает объект результата (или \`null\`).
- \`await sdk.svf.renderTileForExport({ z, x, y })\` (или \`(z, x, y)\`) -> рассчитывает тайл SVF на WebGL2 в виде \`HTMLCanvasElement\` (256×256) для постобработки в плагине.`,

    audibility: `### \`sdk.audibility\` (Акустика и зона слышимости)
- \`sdk.audibility.isAvailable()\` / \`sdk.audibility.isActive()\` -> \`boolean\`.
- \`sdk.audibility.toggle(force?)\` / \`sdk.audibility.openPanel()\` -> включение/выключение слоя и открытие панели настроек.
- \`sdk.audibility.setObserver(lat, lng)\` (или \`{ lat, lng }\`) -> задаёт позицию наблюдателя/источника, при необходимости включает слой и запускает расчёт.
- \`sdk.audibility.setMode('hear' | 'emit')\`, \`setVolumeDb(db)\` (\`10..145\`), \`setRadiusKm(km)\` (\`0.25..50\`), \`setFactors({ relief?, reflections?, foliage?, snow?, water?, wind?, weather?, timeOfDay?, ambientNoise? })\` -> настройка параметров акустического расчёта.
- \`await sdk.audibility.whenIdle()\` -> ждёт завершения текущего расчёта зоны слышимости (обязательно вызывай перед \`probe()\` после включения или смены параметров/наблюдателя).
- \`sdk.audibility.getSettings()\` / \`sdk.audibility.getHints(mode?)\` / \`sdk.audibility.getWeatherPresets()\` -> текущие настройки, шкала эталонных громкостей (\`{ max, zone?, icon, title, freq, kind }\`) и погодные пресеты.
- \`sdk.audibility.probe(lat, lng)\` -> оценка слышимости между текущим наблюдателем и точкой (если слой активен): \`{ inRange, audible, clearAudible, intelligible, distMeters, distKm, bearing, totalDb, dirDb, reflDb, reflBoost, margin, intelMargin, ambientDb, detectThresholdDb, barLoss, ridgeBlocked, cutoffDistM, bandDb, bandMargins, profile }\`.
- \`sdk.audibility.showProbe(lat, lng)\` -> то же, что \`probe()\`, но открывает на карте всплывающее окно с графиком рельефа, затухания дБ и лучом отражения.
- \`sdk.audibility.getEnvironment()\` -> текущая погодная и акустическая сводка (\`tempC\`, \`rh\`, \`windSpeed\`, \`windFromDir\`, \`season\`, \`hasSnowCover\`, \`ambientDb\`, \`inversionStrength\`, \`detectThresholdDb\`, \`alphaDbKm\`) или \`null\`.`,

    viewshed: `### \`sdk.viewshed\` (Зона видимости по рельефу, лесу, зданиям и атмосфере)
- \`sdk.viewshed.isAvailable()\` / \`sdk.viewshed.isActive()\` -> \`boolean\`.
- \`sdk.viewshed.toggle(force?)\` -> включает/выключает расчёт зоны видимости (если передан \`boolean\`, гарантирует нужное состояние); возвращает \`boolean\`.
- \`sdk.viewshed.setObserver(lat, lng)\` (или \`setObserver({ lat, lng })\`) -> ставит точку наблюдателя (\`originMode = 'manual'\`), при необходимости включает слой и запускает расчёт.
- \`sdk.viewshed.setOriginMode('manual' | 'center' | 'gps')\` / \`sdk.viewshed.getOriginMode()\`.
- \`sdk.viewshed.setRadiusKm(km)\` (\`5..150\`), \`sdk.viewshed.setTargetHeight(m)\` (\`>= 0\`), \`sdk.viewshed.setEyeHeight(m)\` (\`>= 0.5\`).
- \`await sdk.viewshed.whenIdle()\` -> ждёт завершения текущего расчёта (таймеров и построения сетки DEM/леса/зданий); обязательно вызывай перед \`probe()\` после включения или смены наблюдателя/радиуса.
- \`sdk.viewshed.probe(lat, lng)\` (или \`probe({ lat, lng })\`) -> синхронно рассчитывает прямую видимость до точки и возвращает \`{ inRange, visible, geomVisible, groundVisible, canopyVisible, bldgVisible, isNearZone, distKm, distMeters, bearing, terrain, obsElev, hReq, requiredHeight, blocker, profile, tau, tauMax, margin, transmittance, parts, lightsVisible, lightsReceivedE, lightsEt } | null\`. Поле \`blocker\` (если перекрыто) содержит \`{ distance, groundElevation, treeHeight?, bldgHeight?, totalElevation, aboveLineM, isTree, isBuilding, hasTreesOnRidge?, isLocalForest? }\`; \`profile\` содержит массивы \`{ dist, h, y, canopyY, tree, bldg, bldgY }\`.
- \`sdk.viewshed.showProbe(lat, lng)\` (или \`showProbe({ lat, lng })\`) -> то же, что \`probe()\`, но также открывает на карте всплывающее окно с графиком профиля препятствий.
- \`sdk.viewshed.getEnvironment()\` -> текущая астрономическая и погодная сводка (\`date\`, \`sun: { altDeg, azDeg, noonAltDeg, moonAltDeg, moonFrac }\`, \`wx\`, \`fog\`, \`clouds\`, \`precip\`, \`localVisKm\`, \`nightRangeM\`, \`guaranteedNearM\`, \`isDay\`, \`k\`, \`lights\`) или \`null\`.
- \`sdk.viewshed.getSettings()\` -> копия текущих настроек Viewshed (\`eyeHeight\`, \`targetHeight\`, \`radiusKm\`, \`quality\`, \`canopy\`, \`buildings\`, \`time\`, \`wx\`, \`atm\`).`,

    cadastre: `### \`sdk.cadastre\` (Кадастр РФ — НСПД Росреестр)
- \`sdk.cadastre.isAvailable()\` -> \`boolean\` (активен ли раздел кадастра в настройках; перед включением слоёв проверяй доступность).
- **Поиск и запрос объектов без открытия окна:**
  - \`await sdk.cadastre.queryAt(lat, lng, { layerIds?, zoom?, enrich?, enrichLimit?, highlight?, fit? }?)\` (или \`inspectAt(lat, lng, { openUi: false })\`) -> запрашивает сведения НСПД по точке **в код плагина без открытия UI** и возвращает массив записей \`[{ id, cadNum, title, thematicId, categoryName, address, geometry, rows: [{ key, label, value }], raw }]\`.
  - \`await sdk.cadastre.inspectAt(lat, lng)\` -> открывает штатную карточку сведений НСПД и подсвечивает объект на карте (возвращает найденный массив).
  - \`await sdk.cadastre.search(query, thematicId = '1')\` -> поиск по КН или адресу (\`'1'\` — ЗУ/ОКС, \`'2'\` — кварталы, \`'4'\` — границы, \`'5'\` — ЗОУИТ).
  - \`await sdk.cadastre.intersectPolygon(pointsOrGeoJson, categoryIds?, label?)\` -> поиск всех пересекаемых объектов и ЗОУИТ внутри полигона. **Важно:** \`categoryIds\` нужно брать из \`getIntersectCategories()\` (например \`'36368'\` — ЗУ, \`'36940'\` — ЗОУИТ), а не из \`getCatalog()\`!
- **Справочники и управление слоями на карте:**
  - \`sdk.cadastre.getIntersectCategories()\` -> массив категорий геопортала для \`intersectPolygon\`: \`[{ id, wmsIds, thematicId, icon, short, name, group }]\`.
  - \`sdk.cadastre.getCatalog()\` -> каталог WMS-слоёв (\`[{ id, cat, role, minZoom, queryable, name }]\`, например \`'36048'\` — ЗУ, \`'36049'\` — здания, \`'36071'\` — кварталы).
  - \`sdk.cadastre.getPresets()\` -> готовые пресеты слоёв (\`[{ id, icon, label, layers }]\`).
  - \`sdk.cadastre.getActiveLayers()\` / \`sdk.cadastre.isLayerActive(id)\`.
  - \`sdk.cadastre.enableLayer(id)\` / \`disableLayer(id)\` / \`toggleLayer(id)\` / \`setActiveLayers(ids)\` / \`applyPreset(id)\` / \`disableAll()\`.
  - \`sdk.cadastre.clearHighlight()\` -> снимает оранжевую подсветку контуров и маркер инспекции с карты.
- **Экспорт:**
  - \`sdk.cadastre.buildKml(items, docTitle?)\` -> возвращает KML-строку (можно передать в \`sdk.vectorOverlays.importText\` или \`sdk.ui.downloadFile\`) без скачивания файла.
  - \`sdk.cadastre.exportKmz(items, fileName, docTitle?)\` -> формирует и скачивает KMZ-файл.`,

    userData: `### \`sdk.userData\` (Полигоны, метки, треки, линейка, Wikimapia)
- \`sdk.userData.getPolygons()\` -> массив полигонов пользователя (\`{ id, name, points: [{ lat, lng }], style, notes, description, tags, isBuilding, wmPlaceId, category, minZoom, analytics }\`).
- \`sdk.userData.getActivePolygon()\` -> текущий активный полигон или \`null\`.
- \`sdk.userData.createPolygon({ name, points, color?, notes? })\` -> создаёт новый полигон на карте (\`points\` принимает \`[{ lat, lng }]\`, \`[{ lat, lon }]\` или \`[[lat, lng]]\`).
- \`sdk.userData.updatePolygonMeta(id, { name?, category?, minZoom?, notes?, tags? })\` -> обновляет метаданные полигона (возвращает \`boolean\`).
- \`sdk.userData.setPolygonAnalytics(id, data)\` -> сохраняет вычисленную аналитику в объект полигона (возвращает \`boolean\`).
- \`sdk.userData.focusPolygon(id)\` -> центрирует и приближает карту к границам полигона.
- \`sdk.userData.onPolygonsChange(({ action, id, count }) => ...)\` -> подписка на создание, удаление, переименование, заметки и перетаскивание вершин полигонов (\`action\`: \`'created' | 'deleted' | 'renamed' | 'vertex-added' | 'vertex-moved' | 'vertex-deleted' | 'meta-updated' | 'analytics-updated' | ...\`); возвращает \`off()\`. **Важно:** если внутри обработчика вызываешь \`setPolygonAnalytics\`, игнорируй \`action === 'analytics-updated'\`, чтобы не зациклить пересчёт.
- \`sdk.userData.registerPolygonAction({ id, icon, label, onClick(poly, ctx) })\` -> добавляет кнопку в карточку полигона (под 3D-анализом) и в инструмент полигонов.
- \`sdk.userData.getMarkers()\` -> массив пользовательских меток.
- \`sdk.userData.createMarker({ lat, lng, emoji?, color?, text?, id? })\` -> создаёт пользовательскую метку на карте и возвращает её объект (или \`null\`).
- \`sdk.userData.focusMarker(id)\` -> перемещает карту к метке и открывает её карточку.
- \`sdk.userData.getTracks()\` -> записанные GPS-треки; \`sdk.userData.getTrackerState()\` -> \`{ isRecording, isPaused }\`; \`zoomToTrack(id)\`, \`exportTrackGpx(id)\`.
- \`sdk.userData.getMeasureTracks()\` -> маршруты инструмента «Линейка»; \`sdk.userData.addMeasureTrack({ name, color?, points })\` -> безопасно добавить новый маршрут в линейку.
- \`sdk.userData.getWikimapiaObjects(bounds?)\` -> загруженные в кэш объекты Wikimapia (принимает \`sdk.map.getBounds()\`, \`{ w, s, e, n }\` или \`{ lat, lng, radiusM }\`; без аргументов берёт видимую область экрана независимо от того, включён ли векторный слой). Формат элемента: \`{ id, title, pts: [[lat, lng], ...], points: [[lat, lng], ...], center: { lat, lng }, bbox: { w, s, e, n }, area, is_building, is_region, is_deleted, isVisited, hasDetail, tags }\`. **Важно:** поля \`description\` здесь нет — описания нужно получать через \`getWikimapiaDetail(id)\`.
- \`await sdk.userData.getWikimapiaDetail(id, lang = 'ru')\` -> подробная карточка объекта Wikimapia (\`title\`, \`description\`, \`tags\`, \`comments\`, \`photos\`) из кэша или API.
- \`sdk.userData.isWikimapiaDisabled()\` -> \`boolean\`.
- \`sdk.userData.getWikimapiaApiStatus()\` -> состояние пула и квот API Wikimapia (\`{ disabled, hasCustomKey, allBlocked, waitMs, isMaster, used, remaining, limit, isBlocked }\`).
- \`await sdk.userData.searchWikimapia(query, lat?, lng?)\` -> поиск объектов по базе Wikimapia (по названию или ID).
- \`await sdk.userData.fetchWikimapiaAt(lat, lng, { radiusM? }?)\` -> принудительная догрузка с сервера объектов Wikimapia вокруг точки (с добавлением в кэш); при передаче \`radiusM\` (например \`500\`) ищет именно в этом радиусе независимо от текущего зума карты.
- \`await sdk.userData.fetchWikimapiaInBounds(bounds, page = 1)\` -> прямая загрузка объектов Wikimapia в заданном прямоугольнике с добавлением в кэш.
- \`await sdk.userData.fetchWikimapiaCategory(tag, { silent? }?)\` -> догрузка объектов Wikimapia по тегу (\`{ id, title }\` или строка) в видимой области экрана; возвращает число найденных объектов.
- \`await sdk.userData.loadWikimapiaObjectDetails(objOrId)\` -> принудительная догрузка полной карточки объекта и обновление его стиля в кэше.`,

    speech: `### \`sdk.speech\` и \`sdk.power\` (Все голосовые движки TTS, облачный фолбэк, фон в APK, вибро)
- **Доступ к голосовым движкам (\`sdk.speech\`):**
  - Единый движок автоматически объединяет: **браузерный Web Speech API** (локальные голоса ОС Windows/macOS/Linux/iOS/Android + облачные нейронные голоса Edge \`Online (Natural)\` и Google в Chrome), **нативный TTS Android/Capacitor/Cordova** (если есть в APK), **облачный StreamElements (Amazon Polly: Maxim, Tatyana, Brian, Amy, Joanna и др.)**, **Google Translate TTS** (все языки) и **кастомные HTTP/OpenAI/Piper/RHVoice серверы**.
  - \`sdk.speech.isSupported()\` / \`sdk.speech.isSpeaking()\` -> \`boolean\` (в т.ч. \`true\` в Android APK через облачный TTS, даже если WebView не поддерживает \`speechSynthesis\`).
  - \`sdk.speech.getCapabilities()\` -> \`{ supported, webSpeech, nativeBridge, network, custom, online, voiceCount, localVoiceCount, engines }\`.
  - \`sdk.speech.getEngines()\` -> массив движков \`[{ id, name, available, local, voiceCount, cooldownSec }]\` (\`webspeech\`, \`native\`, \`custom\`, \`streamelements\`, \`google\`, \`youdao\`).
  - \`await sdk.speech.ensureVoices(langPrefixOrOpts?)\` *(рекомендуется вместо синхронного \`getVoices\` при старте — дожидается асинхронной загрузки голосов ОС/браузера и APK!)* -> \`Promise<Array<Voice>>\`.
  - \`sdk.speech.getVoices(langPrefixOrOpts?)\` -> принимает строку \`'ru'\`/\`'ru-RU'\` или объект \`{ lang?, engine?: 'all'|'webspeech'|'native'|'network'|'streamelements'|'google'|'youdao'|'custom', includeNetwork?, localOnly?, neuralOnly? }\`. Возвращает \`[{ id, name, lang, voiceURI, default, localService, engine, provider, isOnline, isNeural }]\`.
  - \`sdk.speech.onVoicesChanged(cb)\` -> подписка на обновление списка голосов (возвращает \`off()\`).
  - \`await sdk.speech.unlock()\` -> разблокировка аудиоканала (вызывать в первом клике пользователя на iOS/Android, чтобы дальнейшие фоновые/GPS-подсказки работали без ошибок автовоспроизведения).
  - \`await sdk.speech.speak(text, { lang?: 'ru-RU', voiceId?, voiceURI?, voice?, engine?: 'auto'|'webspeech'|'native'|'network'|'streamelements'|'google'|'youdao'|'custom', gender?: 'female'|'male', rate?: 1.0, pitch?: 1.0, volume?: 1.0, fallback?: true, preferOnline?: false, preferLocal?: false, keepAlive?: true, onChunk? })\` -> асинхронная озвучка с авторазбивкой длинного текста (обход 15-сек лимита Chrome и лимитов облачных API) и автопереключением на резервный движок при сбое или отсутствии голосов в APK. Возвращает \`{ ok, interrupted, engine?, voice?, error? }\`.
  - \`sdk.speech.stop()\` -> немедленно останавливает озвучку на любом движке.
  - \`sdk.speech.setCustomEngine({ id?, name?, type?: 'http'|'openai', url?, urlTemplate?, method?, headers?, apiKey?, model?, voice?, lang?, voices?, buildUrl?, buildBody? })\` / \`getCustomEngine()\` / \`clearCustomEngine()\` -> подключение своего TTS (Piper, Kokoro, RHVoice-rest, Edge-TTS worker, OpenAI \`/v1/audio/speech\`).
  - \`sdk.speech.beep({ freq?: 880, durationMs?: 80, volume?: 0.25, type?: 'sine' })\` -> короткий звуковой сигнал через WebAudio.
  - \`sdk.speech.setBackgroundAudioKeepAlive(true | false)\` -> удерживает тихий WebAudio-поток, чтобы в APK/браузере аудиоканал и таймеры не засыпали при выключенном экране (вызывать после первого клика пользователя).
  - \`sdk.speech.setMediaSession({ title, artist?, album?, onPlay?, onPause?, onNext?, onPrev?, onStop? })\` -> отображает текущий объект на экране блокировки Android и подключает кнопки гарнитуры.
- **Фоновый режим APK и экран (\`sdk.power\`):**
  - \`sdk.power.isApk()\` -> \`boolean\`; \`sdk.power.isBackgroundSupported()\` -> доступна ли фоновая служба Android APK (\`Foreground Service\`).
  - \`sdk.power.setBackgroundMode(true | false)\` -> включает в APK нативный Foreground Service (уведомление в шторке), позволяющий плагину, GPS и озвучке работать с выключенным экраном; автоматически освобождается при \`destroy\`.
  - \`sdk.power.setKeepScreenOn(true | false)\` -> запрещает гашение экрана, пока плагин активен (автосброс при \`destroy\`).
  - \`sdk.power.isHidden()\` / \`sdk.power.onVisibilityChange(({ hidden, visibilityState }) => ...)\` / \`await sdk.power.getBattery()\`.
- **Виброотклик:** \`sdk.ui.vibrate(msOrPattern)\` (например \`sdk.ui.vibrate([80, 60, 80])\`) для сигналов в кармане.`,


    vectorOverlays: `### \`sdk.vectorOverlays\` (Векторные слои KML / KMZ / PLT / GPX / GeoJSON)
- \`sdk.vectorOverlays.isAvailable()\` / \`sdk.vectorOverlays.isEnabled()\` -> \`boolean\`.
- \`sdk.vectorOverlays.setEnabled(bool)\` -> включает/выключает показ векторных слоёв на карте.
- \`await sdk.vectorOverlays.importText(rawText, name?, { autoShow? }?)\` -> загружает сгенерированный KML, GPX, GeoJSON (строкой или объектом) или PLT как полноценный стилизованный векторный слой с цветами, обводкой, пикетажем, описаниями и кликабельными карточками; возвращает созданный файл \`{ id, name, format, features, ... }\`.
- \`sdk.vectorOverlays.getFiles()\` -> массив загруженных пользователем файлов \`[{ id, name, format, visible, features: [{ id, name, description, folder, geomType, rings, style, visible, bbox, robustBbox, pointCount, lengthM, areaM2, hasOutliers }] }]\` для совместного анализа (координаты в \`rings\` — \`[lat, lng]\`).
- \`sdk.vectorOverlays.hitTest(latlng)\` (принимает \`{ lat, lng }\`, \`[lat, lng]\` или \`(lat, lng)\`) -> массив попаданий под точкой \`[{ fileObj, feat, score }]\`, отсортированный по близости.
- \`sdk.vectorOverlays.nearestPointOnFeature(latlng, feat)\` -> \`{ lat, lng, distM, edgeDistM, insidePolygon } | null\` (ближайшая точка на объекте и точное расстояние в метрах до границы).
- \`sdk.vectorOverlays.focusFile(fileId)\` / \`focusFeature(fileId, featureId)\` / \`await deleteFile(fileId)\` / \`await deleteFeature(fileId, featureId)\` / \`openManager()\`.`,

    export: `### \`sdk.export\` и \`sdk.GeoTIFF\` (Экспорт области карты, DEM, изолиний и GeoTIFF)
- \`sdk.export.isAvailable()\` / \`sdk.export.isGeoTiffAvailable()\` -> \`boolean\`.
- \`sdk.export.open({ bounds?, mode?: 'artistic'|'basemap'|'dem'|'contours', tab?: 'map'|'terrain'|'convert' })\` / \`sdk.export.close()\` -> открыть/закрыть окно экспорта для заданных границ (\`{ w, s, e, n }\`, \`{ north, south, east, west }\` или \`sdk.map.getBounds()\`).
- \`sdk.export.getSelectedBounds()\` / \`sdk.export.setSelectedBounds(bounds)\` / \`sdk.export.startRectSelection()\` / \`sdk.export.cancelRectSelection()\`.
- \`sdk.export.estimate(bounds?, zoom?)\` -> \`{ outW, outH, tileCount, areaKm2, overCanvasLimit, overTileLimit }\`.
- \`await sdk.export.exportArtisticMap(bounds?, zoom?, { imageFormat?: 'png'|'jpeg'|'webp'|'pmtiles'|'mbtiles'|'sqlitedb', archiveTileFormat?, archiveMinZoom?, includeBase?, includeCustomOverlays?, includeImageOverlays?, includeHillshade?, includeContours?, includeCanopy?, includeOsm?, includePlugins?, onProgress? })\` -> экспортирует и скачивает художественную карту или тайловый архив (включая активные слои плагинов).
- \`await sdk.export.exportBaseMap(bounds?, zoom?, { mapId?, imageFormat?: 'png'|'jpeg'|'webp'|'pmtiles'|'mbtiles'|'sqlitedb', archiveTileFormat?, archiveMinZoom?, onProgress? })\`.
- \`await sdk.export.exportDem(bounds?, zoom?, { demFormat?: 'geotiff'|'terrarium'|'ascii', onProgress? })\`.
- \`await sdk.export.exportContours(bounds?, zoom?, { contourFormat?: 'geojson'|'kml'|'gpx'|'svg', contourStep?, formLines?, contourSmooth?, onProgress? })\`.
- **Встроенная библиотека \`sdk.GeoTIFF\` (глобальный \`GeoTIFF\`, работает офлайн без CDN):**
  - Чтение \`.tif\`/\`.tiff\`: \`await sdk.GeoTIFF.fromFile(file)\`, \`fromBlob(blob)\`, \`fromArrayBuffer(buf)\`, \`fromUrl(url)\` -> \`const img = await tiff.getImage(); const rasters = await img.readRasters(); const bbox = img.getBoundingBox();\`.
  - Запись GeoTIFF: \`const buf = sdk.GeoTIFF.writeArrayBuffer(values, { width, height, ModelPixelScale: [(east - west) / width, (north - south) / height, 0], ModelTiepoint: [0, 0, 0, west, north, 0] })\`, далее \`sdk.ui.downloadFile('grid.tif', buf, 'image/tiff')\`. Важно: в этой версии \`writeArrayBuffer\` записывает 8-битные сэмплы (\`0..255\`, \`Uint8Array\` 1 канал или RGB \`BitsPerSample: [8, 8, 8]\`); вещественные значения предварительно нормируй в \`0..255\`.`,

    net: `### \`sdk.net\` (Сетевые запросы)
- \`await sdk.net.fetchJson(url, { timeoutMs?, method?, headers?, body?, corsFallback?, signal? })\` -> автоматически отменяется при выключении плагина или по переданному \`signal\`.
- \`await sdk.net.fetchText(url, opts?)\` -> при HTTP-ошибках выбрасывает \`Error\` с полем \`err.status\` и текстом ответа сервера.
- **Важно:** ставь \`corsFallback: true\` ТОЛЬКО для \`GET\`-запросов к сторонним сайтам без CORS-заголовков. Для \`POST\` и для API с поддержкой CORS (Overpass, Postpass, Open-Meteo, Nominatim и т.п.) \`corsFallback\` использовать НЕЛЬЗЯ.`,

   baseUiStorage: `### \`sdk.ui\`, \`sdk.storage\`, \`sdk.async\` (Интерфейс, память, потоки)
- \`sdk.id\`, \`sdk.name\` -> ID и название текущего плагина.
- \`sdk.ui.toast(text, ms?)\` -> всплывающее уведомление.
- \`sdk.ui.vibrate(msOrPattern)\` -> безопасный вибросигнал (до 2 с).
- \`sdk.ui.escapeHtml(str)\` -> экранирование HTML.
- \`await sdk.ui.pickColor({ color?, title?, onChange? })\` -> открыть выбор цвета (через встроенную палитру приложения с переданным \`title\`) и вернуть \`#rrggbb\` или \`null\` при отмене (обычные \`<input type="color">\` внутри панели/модалки также автоматически используют палитру приложения).
- \`sdk.ui.isColorPickerAvailable()\` -> \`boolean\`.
- \`sdk.ui.hslToHex(h, s, l)\` -> строка \`'#rrggbb'\`; \`sdk.ui.hexToRgb(hex)\` -> массив \`[r, g, b]\` (0..255, не объект!); \`sdk.ui.rgbToHsl(r, g, b)\` -> массив \`[h, s, l]\` (h: 0..360, s/l: 0..100).
- \`sdk.ui.downloadFile(filename, data, mimeType?)\` -> скачивание файла (\`Blob\` или строки: GeoJSON, GPX, KML, CSV, PNG) с безопасной очисткой памяти.
- \`sdk.ui.injectStyle(cssText, idSuffix?)\` -> безопасная инъекция CSS (без \`@import\`, удаляется при \`destroy\`).
- \`sdk.ui.createPanel({ title, icon?, position?: 'bottom'|'top-left'|'top-right', width?, hidden?, onClose? })\` -> плавающее окно: \`.el\`, \`.body\`, \`.show()\`, \`.hide()\`, \`.isOpen()\`, \`.setTitle(t)\`, \`.destroy()\`.
- \`sdk.ui.createModal({ title, icon?, large?, footer?, onClose? })\` -> модальное окно: \`.el\`, \`.body\`, \`.footer\`, \`.open()\`, \`.close()\`, \`.isOpen()\`, \`.setTitle(t)\`, \`.destroy()\` (максимум 8 одновременно созданных панелей/модалок на плагин).
- \`sdk.ui.registerMenuButton({ id?, title, subtitle?, icon?, onClick })\` -> добавляет кнопку запуска модуля в Быстрое меню.
- \`sdk.storage.get(key, defaultVal)\`, \`sdk.storage.set(key, val)\`, \`sdk.storage.remove(key)\`, \`sdk.storage.clear()\` (изолировано для этого плагина).
- \`sdk.async.signal\` (\`AbortSignal\`), \`sdk.async.setTimeout\`, \`sdk.async.setInterval\` (мин. 16 мс), \`sdk.async.raf\`, \`await sdk.async.runSliced(count, i => { ... }, { budgetMs?, onProgress?(done, total) })\` -> возвращает \`Promise<boolean>\` (\`false\`, если прервано).
- \`sdk.GeoTIFF\` (глобальный \`GeoTIFF\`) — встроенная офлайн-библиотека чтения/записи GeoTIFF (\`fromFile\`, \`fromBlob\`, \`fromArrayBuffer\`, \`fromUrl\`, \`writeArrayBuffer\`), CDN не требуется.`
  };

  function getPromptBuilderParams() {
    const name = ($('plg-bld-name')?.value || '').trim();
    const task = ($('plg-bld-task')?.value || '').trim();
    const entry = $('plg-bld-entry')?.value || 'quickMenu';
    const includeExample = $('plg-bld-example')?.checked !== false;
    const useStorage = $('plg-bld-storage')?.checked !== false;

    const sources = [];
    document.querySelectorAll('#modal-plugins .js-plg-src:checked').forEach(chk => {
      if (chk.dataset.src) sources.push(chk.dataset.src);
    });
    const outputs = [];
    document.querySelectorAll('#modal-plugins .js-plg-out:checked').forEach(chk => {
      if (chk.dataset.out) outputs.push(chk.dataset.out);
    });

    return { name, task, entry, includeExample, useStorage, sources, outputs };
  }

  function buildPromptFromParams(p) {
    const srcSet = new Set(p.sources);
    if (p.outputs.includes('grid') || p.outputs.includes('vector') || p.outputs.includes('probe') || p.entry === 'layer') {
      srcSet.add('map');
    }
    if (p.outputs.includes('polygonAction') || p.entry === 'polygonAction') {
      srcSet.add('userData');
    }

    const outLabels = {
      grid: 'Растровый слой на карте (sdk.layers.createCanvasGrid)',
      vector: 'Векторные объекты Leaflet на карте (маркеры/полилинии/полигоны через sdk.layers)',
      panel: 'Плавающая панель управления (sdk.ui.createPanel)',
      modal: 'Модальное окно отчёта / графика (sdk.ui.createModal)',
      probe: 'Интерактивный выбор точки на карте (sdk.map.pickPoint)',
      polygonAction: 'Действие для выбранного полигона (sdk.userData.registerPolygonAction)'
    };

    const entryDesc = {
      quickMenu: 'Кнопка запуска в Быстром меню (вызови sdk.ui.registerMenuButton(...) внутри init(sdk), панель открывается по клику на эту кнопку).',
      layer: 'Оверлей в списке слоёв карты (создай слой с { overlayName, inLayersControl: true }, чтобы пользователь мог включать/выключать его).',
      auto: 'Автоматический запуск: открой панель/слой сразу в init(sdk).',
      polygonAction: 'Кнопка в карточке полигона и инструменте полигонов (вызови sdk.userData.registerPolygonAction({ id, icon, label, onClick(poly, ctx) })).'
    }[p.entry] || '';

    const docSections = [];
    ['map', 'dem', 'canopy', 'water', 'osm', 'geo', 'inat', 'weather', 'astro', 'gps', 'soil', 'svf', 'audibility', 'viewshed', 'cadastre', 'userData', 'vectorOverlays', 'export', 'speech', 'net'].forEach(k => {
      if (srcSet.has(k) && SDK_DOCS[k]) docSections.push(SDK_DOCS[k]);
    });
    docSections.push(SDK_DOCS.baseUiStorage);

    const exampleCode = p.outputs.includes('grid')
      ? `WM.plugins.define({
  id: 'example-slope-heat',
  name: 'Пример уклонов',
  icon: '📐',
  entry: 'quickMenu',
  init(sdk) {
    let gridLayer = null;
    const panel = sdk.ui.createPanel({
      title: 'Уклоны (пример)',
      hidden: true
    });
    panel.body.innerHTML = \`
      <div style="display:flex; gap:8px; align-items:center;">
        <button type="button" class="btn btn-primary js-run" style="flex:1;">Показать слой</button>
        <button type="button" class="btn btn-secondary js-clear">Скрыть</button>
      </div>
      <div class="hint-text js-st" style="margin-top:6px;">Нажмите кнопку для расчёта.</div>
    \`;
    panel.body.querySelector('.js-run').onclick = async () => {
      const st = panel.body.querySelector('.js-st');
      st.textContent = '⏳ Загрузка DEM…';
      await sdk.dem.ensureArea(sdk.map.getBounds(), { onProgress: (d, t) => { st.textContent = \`DEM: \${d}/\${t}\`; } });
      if (gridLayer) sdk.layers.remove(gridLayer);
      gridLayer = sdk.layers.createCanvasGrid((ctx, coords, info) => {
        const step = 16;
        for (let py = 0; py < info.size; py += step) {
          const lat = info.nw.lat + (info.se.lat - info.nw.lat) * ((py + step * 0.5) / info.size);
          for (let px = 0; px < info.size; px += step) {
            const lng = info.nw.lng + (info.se.lng - info.nw.lng) * ((px + step * 0.5) / info.size);
            const sa = sdk.dem.getSlopeAspect(lat, lng);
            if (!sa || sa.slopeDeg < 15) continue;
            ctx.fillStyle = sa.slopeDeg > 30 ? 'rgba(239,68,68,0.55)' : 'rgba(245,158,11,0.45)';
            ctx.fillRect(px, py, step, step);
          }
        }
      }, { opacity: 0.75, overlayName: '📐 Уклоны' });
      st.textContent = '✅ Слой построен';
    };
    panel.body.querySelector('.js-clear').onclick = () => {
      if (gridLayer) { sdk.layers.remove(gridLayer); gridLayer = null; }
    };
    sdk.ui.registerMenuButton({
      title: 'Пример уклонов',
      icon: '📐',
      onClick: () => panel.show()
    });
  },
  destroy() {}
});`
      : `WM.plugins.define({
  id: 'example-point-report',
  name: 'Анализ точки',
  icon: '🎯',
  entry: 'quickMenu',
  init(sdk) {
    const panel = sdk.ui.createPanel({ title: 'Анализ точки', hidden: true });
    panel.body.innerHTML = \`
      <button type="button" class="btn btn-primary js-pick" style="width:100%;">🎯 Выбрать точку на карте</button>
      <div class="js-out" style="margin-top:8px; font-size:12px;"></div>
    \`;
    panel.body.querySelector('.js-pick').onclick = async () => {
      const pt = await sdk.map.pickPoint({ prompt: 'Кликните на точку или нажмите Центр' });
      if (!pt || sdk.async.signal.aborted) return;
      const out = panel.body.querySelector('.js-out');
      out.textContent = '⏳ Загрузка данных…';
      await sdk.dem.ensureArea({ lat: pt.lat, lng: pt.lng, radiusM: 500 });
      const sa = sdk.dem.getSlopeAspect(pt.lat, pt.lng);
      out.innerHTML = sa
        ? \`Высота: <b>\${Math.round(sa.elev)} м</b><br>Уклон: <b>\${sa.slopeDeg.toFixed(1)}°</b>\`
        : 'Нет данных рельефа в этой точке';
    };
    sdk.ui.registerMenuButton({
      title: 'Анализ точки',
      icon: '🎯',
      onClick: () => panel.show()
    });
  },
  destroy() {}
});`;

    const lines = [
      'Напиши готовый рабочий JS-модуль (плагин) для веб-картографического приложения на Leaflet.',
      '',
      '## ЗАДАЧА МОДУЛЯ',
      p.name ? `Название: «${p.name}»` : 'Название: подбери короткое и понятное название на русском языке.',
      p.task ? `Техническое задание:\n${p.task}` : 'Техническое задание: создай полезный картографический инструмент с использованием выбранных API ниже.',
      '',
      '## ФОРМАТ ИНТЕРФЕЙСА И ТОЧКА ВХОДА',
      `Точка входа: ${entryDesc}`,
      p.outputs.length
        ? `Требуемые элементы: ${p.outputs.map(k => outLabels[k] || k).join('; ')}.`
        : 'Формат отображения: выбери наиболее удобный через sdk.ui.',
      p.useStorage
        ? 'Сохраняй пользовательские настройки модуля в `sdk.storage` (get/set).'
        : 'Не используй внешнее хранилище (`sdk.storage` и `localStorage`).',
      '',
      '## СТРОГИЕ ПРАВИЛА КОНТРАКТА',
      '1. Верни ВЕСЬ ответ строго в виде ОДНОГО блока кода ```javascript ... ``` без HTML-тегов, без `import`/`export`, без сторонних CDN-библиотек и без посторонних пояснений вокруг кода.',
      '2. Код обязан вызывать `WM.plugins.define({ id, name, version, icon, description, entry, init(sdk) { ... }, destroy() { ... } })`.',
      '   - `id` — уникальный идентификатор в kebab-case латиницей (например, `my-plugin`).',
      '   - `entry` — одно из: `\'quickMenu\'`, `\'layer\'`, `\'auto\'`, `\'polygonAction\'`.',
      '   - **Не обращайся к `sdk` на верхнем уровне файла** (вне `init(sdk)`, `destroy()` и обработчиков) — при первичной проверке кода `sdk` передаётся как `{}`.',
      '3. НЕ обращайся напрямую к внутренностям `window.WM` — используй ТОЛЬКО переданный объект `sdk`, глобальный `L` (Leaflet) и встроенную библиотеку `sdk.GeoTIFF` (`window.GeoTIFF`, без подключения CDN).',
      '4. Асинхронность: `sdk.dem.getElevation(...)`, `sdk.dem.getSlopeAspect(...)`, `sdk.canopy.getHeightAt(...)`, `sdk.canopy.getLandCoverAtSync(...)`, `sdk.canopy.getSpeciesAtSync(...)` и `sdk.water.getWaterAtSync(...)` читают ТОЛЬКО из уже загруженного кэша и могут вернуть `null` или `0`. Перед расчётом по области обязательно предзагружай данные через `await sdk.dem.ensureArea(...)`, `await sdk.canopy.loadArea(...)`, `await sdk.canopy.loadLandCoverArea(...)`, `await sdk.water.ensureArea(...)`.',
      '5. Темы и CSS: ЗАПРЕЩЕНО жёстко задавать светлые/тёмные цвета фона и текста (`#fff`, `#000`). Используй CSS-переменные приложения (`var(--bg-primary)`, `var(--bg-secondary)`, `var(--text-main)`, `var(--text-muted)`, `var(--border)`, `var(--accent)`, `var(--danger)`) и готовые классы (`.btn`, `.btn-primary`, `.btn-secondary`, `.styled-input`, `.styled-select`, `.styled-range`, `.hint-text`). Все кастомные классы префиксируй через ID плагина (`.plg-<id>-...`) и добавляй стили через `sdk.ui.injectStyle(...)`.',
      '6. Производительность и очистка: длинные циклы разбивай через `await sdk.async.runSliced(...)`, проверяй `sdk.async.signal.aborted`, таймеры создавай через `sdk.async.setTimeout`/`setInterval`. В `destroy()` освобождай локальные ссылки.',
      ...(srcSet.has('osm') ? [
        '7. **Запросы к OSM (КРИТИЧНО):**\n' +
        '   - Для обычных выборок объектов OpenStreetMap (POI, здания, дороги, реки, родники, границы) используй `await sdk.osm.postpass(sql)` (PostGIS -> GeoJSON).\n' +
        '   - Для **истории правок / Attic Data** (`[adiff:...]`, `[diff:...]`, `[date:...]`) Postpass не подходит — используй `await sdk.osm.overpass(ql, { format: \'xml\', timeoutMs: 75000, signal })` с `[out:xml]` (встроенный роутер сам шлёт `POST` и перебирает зеркала, начиная с `maps.vk.com`). Не пиши `nwr(bbox)(if: is_tag(...))` — используй индексное объединение `( nwr["tag1"](bbox); nwr["tag2"](bbox); );`. Не используй `corsFallback: true` для Overpass и не дублируй `?data=` в URL при `POST`.'
      ] : []),
      '',
      '## ДОСТУПНЫЙ API (`sdk`)',
      docSections.join('\n\n')
    ];

    if (p.includeExample) {
      lines.push('', '## ЭТАЛОННЫЙ ПРИМЕР СТРУКТУРЫ ПЛАГИНА', '```javascript', exampleCode, '```');
    }

    return lines.join('\n');
  }

  function refreshPromptBuilderOutput() {
    const p = getPromptBuilderParams();
    lastPromptPreview = buildPromptFromParams(p);
    const previewEl = $('plg-bld-preview');
    const lenEl = $('plg-bld-len');
    if (previewEl && previewEl.value !== lastPromptPreview) {
      previewEl.value = lastPromptPreview;
    }
    if (lenEl) {
      lenEl.textContent = `~${lastPromptPreview.length} симв.`;
    }
  }

  function buildPreliminaryPrompt(rawIdea) {
    const idea = String(rawIdea || '').trim() || '<Идея ещё не вписана>';
    return [
      'Ты — технический консультант по созданию модулей (плагинов) для картографического веб-приложения на Leaflet.',
      'Пользователь хочет реализовать свою идею, но пока не знает, возможно ли это и какие галочки выбрать в конструкторе промпта.',
      '',
      '## ИДЕЯ ПОЛЬЗОВАТЕЛЯ',
      idea,
      '',
      '## ВОЗМОЖНОСТИ И ОГРАНИЧЕНИЯ СРЕДЫ (SDK)',
      'Плагин — это один автономный JS-файл (`WM.plugins.define(...)`) без HTML-тегов, `import`/`export` и сторонних CDN-библиотек. Он работает в браузере/WebView с объектом `L` (Leaflet), `sdk` и встроенной библиотекой `sdk.GeoTIFF`.',
      'Ограничения среды:',
      '- Запрещён прямой доступ к внутренностям `window.WM`, нативным Android API, файловой системе ОС (кроме выбора/скачивания файлов пользователем) и модификации встроенных WebGL-шейдеров ядра карты. Фоновая работа и работа с выключенным экраном доступны только в APK-версии через `sdk.power.setBackgroundMode(true)` и `sdk.gps.onUpdate(..., { background: true })` (в обычном браузере ОС усыпляет вкладку при блокировке экрана).',
      '- `init(sdk)` ограничен таймаутом **8 секунд** (тяжёлые загрузки запускаются по действию пользователя или фоново после `init`). Синхронные блокировки потока > **2.5 секунд** автоматически отправляют плагин в карантин (длинные циклы разбиваются через `sdk.async.runSliced`). Максимум **8** одновременно созданных панелей и модалок на плагин.',
      '- Синхронные функции чтения рельефа, леса, воды и зданий читают ТОЛЬКО уже загруженный кэш — для работы по области нужна предварительная загрузка тайлов (поэтому массовый расчёт с шагом 1 м на целые регионы невозможен из-за памяти и сети).',
      '- Внешние HTTP-запросы подчиняются CORS (для открытых API без CORS есть публичные прокси `corsFallback`, но для приватных/авторизованных API и POST с ключами они не подходят; ключи API нельзя зашивать в код — только через ввод пользователем в `sdk.storage`).',
      '',
      '### Доступные галочки в разделе «📊 Какие данные подключить в SDK»:',
      '- `🗺️ Карта и клики` — экземпляр `L.Map`, центр/зум/границы, `flyTo`/`panTo`, расстояния, кастомные панели (`createPane`, `zIndex` 200..500), события карты, выбор точки кликом/прицелом (`pickPoint`), добавление векторных и растровых слоёв (`CanvasGrid` с HiDPI `dpr`, `bounds`, автоматическим включением слоёв плагина в «Художественный экспорт карты»), а также управление штатной линейкой 2D/3D-измерений и профиля (`sdk.quickMeasure`: `openTool`, `closeTool`, `clearPoints`, `toggle`).',
      '- `🏔️ Высоты DEM и уклоны` — предзагрузка тайлов DEM (`ensureArea`), высота в точке (`getElevation`), прямой доступ к декодированным матрицам высот тайлов (`getTileHeights`, `getTileHeightsSync`, `sampleTileGrid`), уклон и экспозиция (`getSlopeAspect`), профиль высот и 3D-дистанция по маршруту (`sampleProfile`), статистика экрана (`getStats`), список и состояние источников DEM (`getSources`, `getConfig`, `getHealth`, `getActiveSourceInfo`, `onChange`).',
      '- `🌲 Лес и кроны 1м` — загрузка и прямой 256×256 буфер высот крон Meta 1м (`fetchHeightTile`, `getHeightTileSync`, `loadArea`, `ensureTileDataAsync`, `getHeightAt`, `getHeightAtNorm`; поддерживаются `v1` и `v2`, у `v2` нативный предел `z17`), сэмплирование мозаики растительности (`sampleVegetationAt`), подписка на смену версии (`onVersionChange`, `getVersion`, `getSettings`, `getNetworkDiagnostics`), а также карта пород и покрова GLC_FCS30D 30м (`loadLandCoverArea`, `getLandCoverAtSync`, `getSpeciesAtSync`, `fetchLandCoverTile`, `getLandCoverClasses` — хвойные, лиственничные, широколиственные, смешанные леса, кустарники, луга, мхи/лишайники, болота, пашни/сады, скалы).',
      '- `💧 Вода ESA и паводки GloFAS` — маска воды ESA 10м (`ensureArea`, `getWaterAtSync`, `fetchTile`), единая точечная гидродиагностика (`analyzeAt`, `analyze`), прогноз стока рек Copernicus GloFAS (`getFloodForecast`), 5-слойная влажность почвы и осадки (`getHydroWeather`), гидрообъекты OSM (`getOsmHydro`), а также открытие штатных окон гидродиагностики и экспресс-разведки точки (`openDiagnosis`, `openPlaceInsight`).',
      '- `🛣️ Дороги / OSM (Postpass)` — SQL/PostGIS-запросы к базе OSM через приоритетный Postpass (`postpass` -> GeoJSON или агрегаты без геометрии), резервный Overpass API (`overpass`, `probeOverpass`, `getOverpassStatus`), управление гравюрным слоем OSM (`isEnabled`, `toggle`, `getConfig`), векторные тайлы Shortbread v1 (`fetchMvtTile`), OpenMapTiles с горными пиками, перевалами и границами ООПТ (`fetchOmtTile`), сегменты дорог и рек (`getRoadSegments`, `getRiverData`), точечный тип покрова (`samplePointLandCover`), растровые маски дорог (`buildTerrainFeatureMask`), контуры и высоты зданий OSM (`fetchOmtBuildingsTile`, `loadBuildingsArea`, `getBuildingHeightAt`), поиск адресов и топонимов (`geocode`).',
      '- `📐 Координаты и геометрия` — парсер координат из текста и ссылок любых форматов (`parseCoordinates`), проверка точки в полигоне (`pointInPoly`), расчёт `bboxOf`, сферической площади `areaOf`, сетки тайлов (`tilesFor`, `tileBBox`), офлайн-определение IANA часового пояса (`getTimezone`).',
      '- `🍄 Флора/фауна (iNaturalist)` — управление слоем и фильтрами наблюдений (`enable`, `disable`, `setConfig`, `refresh`), чтение видимых точек на экране (`getActiveObservations`), догрузка полной карточки наблюдения и вида (`fetchObservationFullDetails`, `fetchTaxonFullDetails`), поиск таксонов и наблюдений (`searchTaxa`, `searchObservations`), вероятные виды вокруг точки (`suggestAround`), сезонность (`getSeasonality`), двойники (`getSimilarSpecies`), фильтрация на карте (`filterOnMap`, `clearMapFilter`), проверка и показ ареалов (`fetchTaxonMapLayers`, `showRange`, `clearRange`), открытие карточек наблюдения и вида (`openCard`, `openTaxonCard`).',
      '- `🌦️ Погода Open-Meteo` — почасовой прогноз (5 прошлых дней + 7 дней вперёд: температура, ощущаемая температура, точка росы, влажность, давление у поверхности и на уровне моря, осадки, WMO-код, облачность, видимость, UV-индекс, ветер и порывы, высота/выпадение снега, температура и влажность почвы) с фоллбэком на офлайн-кэш.',
      '- `☀️ Солнце и Луна` — азимут и высота Солнца/Луны (`getSunPosition`, `getMoonPosition` с `parallacticAngle`), восход/закат Солнца с учётом высоты наблюдателя (`getSunTimes`), восход/закат и фаза Луны (`getMoonTimes`, `getMoonIllumination`), солнечное время и события (`getSolarEvents`, `solarHourToDate`), синхронизация с ползунком времени/даты 3D-рельефа (`getSceneTimeConfig`, `getSceneDate`, `onSceneTimeChange`, `getLighting`), офлайн часовой пояс (`getTimezone`).',
      '- `🛰️ GPS и компас` — текущая позиция и живой поток GPS (`getPosition`, `acquire`, `onUpdate`), сглаженный курс (`getCourse`), детектор спуфинга (`isSpoofed`), управление слежением камеры (`isFollowActive`, `startFollow`, `stopFollow`), ведение навигации к точке (`navigateTo`, `clearNavigation`, `getNavigationTarget`), шагомер PDR (`isPdrActive`, `getPdrState`, `onPdrStep`, `resetPdrSteps`, `setPdrAltitude`, `playPdrCue`), сырой поток акселерометра/гироскопа и отладка ориентации (`onPdrTelemetry`, `getPdrDebugSnapshot`, `requestPdrPermissions`), компас (`getHeading`, `onHeading`, `start`) и магнитное склонение WMM2025 (`getDeclination`).',
      '- `🧪 Почва и биотоп` — профиль SoilGrids (`getAt`, `getCached`: pH, песок/глина/ил, органика, азот, C/N, CEC, каменистость, плотность), покров (`getLandCover`), рельеф (`getTerrain`), агрометео (`fetchAgro`), расчёт гидрофизики и влажности (`computeHydroProps`, `assessMoisture`), 15 эталонов биотопов (`getBiotopes`, `matchBiotopes`), грибной индекс (`computeFungalIndex`), текстовые интерпретаторы и советы (`usdaTexture`, `interpretPh`, `interpretHumus`, `interpretCN`, `interpretNitrogen`, `interpretCec`, `interpretStoniness`, `aspectInfo`, `seasonOfMonth`, `whereToGo`), окно диагностики (`openDiagnosis`).',
      '- `🔭 Открытость неба (SVF)` — управление слоем и параметрами SVF (`enable`, `disable`, `toggle`, `getConfig`, `setConfig` — модель `zaksek`/`cosine`/`slope`, радиус, учёт леса/зданий и сезона), синхронный `probe`, асинхронный `showProbe` с автодогрузкой DEM/леса/зданий и 360° диаграммой горизонта, а также расчёт WebGL2-тайла в `HTMLCanvasElement` (`renderTileForExport`) для постобработки.',
      '- `🎧 Акустика (слышимость)` — программное управление расчётом зоны слышимости (`toggle`, `openPanel`, `setObserver`, `setMode` `hear`/`emit`, `setVolumeDb`, `setRadiusKm`, `setFactors`, `whenIdle`, `getSettings`, `getHints`, `getWeatherPresets`), точечная проверка слышимости и профиль затухания дБ (`probe`, `showProbe`), сводка среды (`getEnvironment`).',
      '- `👁️ Зона видимости (Viewshed)` — программное управление расчётом прямой видимости с учётом рельефа, леса, зданий и атмосферы (`toggle`, `setObserver`, `setOriginMode`, `getOriginMode`, `setRadiusKm`, `setTargetHeight`, `setEyeHeight`, `whenIdle`, `getSettings`), точечная проверка с типом препятствия и профилем (`probe`, `showProbe`), сводка по атмосфере, солнцу, луне и ночной дальности огней (`getEnvironment`).',
      '- `🏛️ Кадастр (НСПД)` — поиск по КН/адресу (`search`), фоновый запрос сведений по точке без UI (`queryAt`) и штатная карточка точки (`inspectAt`), пересечение с полигоном по категориям (`intersectPolygon`, `getIntersectCategories`), управление WMS-слоями и пресетами на карте (`getCatalog`, `getPresets`, `getActiveLayers`, `isLayerActive`, `enableLayer`, `disableLayer`, `toggleLayer`, `setActiveLayers`, `applyPreset`, `disableAll`, `clearHighlight`), экспорт в KML/KMZ (`buildKml`, `exportKmz`). Работает только при включённом разделе кадастра в настройках.',
      '- `⬠ Полигоны / метки / треки` — чтение, создание, фокусировка и обновление полигонов и их аналитики (`getPolygons`, `getActivePolygon`, `createPolygon`, `updatePolygonMeta`, `setPolygonAnalytics`, `focusPolygon`, `onPolygonsChange`, `registerPolygonAction`), метки (`getMarkers`, `createMarker`, `focusMarker`), маршруты линейки (`getMeasureTracks`, `addMeasureTrack`), записанные GPS-треки (`getTracks`, `getTrackerState`, `zoomToTrack`, `exportTrackGpx`), данные и догрузка Wikimapia (`getWikimapiaObjects`, `getWikimapiaDetail`, `getWikimapiaApiStatus`, `isWikimapiaDisabled`, `searchWikimapia`, `fetchWikimapiaAt`, `fetchWikimapiaInBounds`, `fetchWikimapiaCategory`, `loadWikimapiaObjectDetails`).',
      '- `📂 Векторные слои (KML/GPX/PLT)` — управление показом (`isAvailable`, `isEnabled`, `setEnabled`, `openManager`), импорт сгенерированных KML/GPX/GeoJSON/PLT как полноценных стилизованных слоёв (`importText`), чтение файлов пользователя и геометрий (`getFiles`), поиск попаданий под точкой (`hitTest`), точное расстояние и ближайшая точка на границе объекта (`nearestPointOnFeature`), фокус и удаление (`focusFile`, `focusFeature`, `deleteFile`, `deleteFeature`).',
      '- `📦 Экспорт карт / DEM / GeoTIFF` — программный экспорт области в GeoTIFF/Terrarium/ASC (`exportDem`), изолинии GeoJSON/KML/GPX/SVG (`exportContours`), карту-подложку (`exportBaseMap`) и художественную карту (`exportArtisticMap`) в PNG/JPEG/WebP или в офлайн-архивы `.pmtiles`/`.mbtiles`/`.sqlitedb` с учётом слоёв плагинов, оценка пикселей/тайлов и лимитов (`estimate`), управление выделенной областью и окном экспорта (`open`, `close`, `startRectSelection`, `cancelRectSelection`, `getSelectedBounds`, `setSelectedBounds`), а также встроенный офлайн-парсер/генератор `sdk.GeoTIFF` (`fromFile`, `fromBlob`, `fromArrayBuffer`, `fromUrl`; запись `writeArrayBuffer` поддерживает 8-битные сэмплы 0..255, для 32-bit DEM-GeoTIFF используется `sdk.export.exportDem`).',
      '- `🎙️ Озвучка (TTS) и фон APK` — универсальный синтез речи по всем доступным движкам (`sdk.speech.ensureVoices`, `getVoices`, `getEngines`, `getCapabilities`, `unlock`, `speak`, `stop`, `setCustomEngine`, `beep`, `setBackgroundAudioKeepAlive`, `setMediaSession`): автоматически использует Web Speech API (включая нейронные голоса Edge/Chrome и системные голоса ОС), нативный мост APK при наличии и встроенные сетевые движки (StreamElements/Polly, Google Translate TTS, Youdao, кастомный HTTP/Piper/OpenAI), благодаря чему работает и в Android WebView APK; нативный фоновый режим APK с выключенным экраном и управление подсветкой (`sdk.power.setBackgroundMode`, `setKeepScreenOn`, `isApk`, `isBackgroundSupported`, `onVisibilityChange`, `getBattery`), виброотклик (`sdk.ui.vibrate`).',
      '- `🌐 Внешние API (fetchJson)` — HTTP-запросы (`fetchJson`, `fetchText`) с таймаутами, автоотменой при выключении плагина и опциональным `corsFallback`.',
      '- *(Всегда доступны без галочек: `sdk.ui` — тосты, панели, модалки, встроенный выбор цвета `pickColor`, конвертеры цветов `hslToHex`/`hexToRgb`/`rgbToHsl`, инъекция CSS через `injectStyle` с переменными темы, скачивание файлов `downloadFile`, кнопки быстрого меню; `sdk.storage` — изолированное локальное хранение; `sdk.async` — таймеры, `AbortSignal`, разбивка тяжёлых циклов `runSliced`.)*',
      '',
      '### Доступные галочки в разделе «🎨 Формат отображения»:',
      '- `🎨 Растровый слой (Canvas)` — тепловые карты и растровые расчёты по тайлам (`createCanvasGrid`).',
      '- `📍 Вектор (линии/маркеры)` — маркеры, линии, круги и полигоны Leaflet.',
      '- `🎛️ Плавающая панель (HUD)` — компактная панель управления поверх карты.',
      '- `🪟 Окно отчёта / таблицы` — большое модальное окно с таблицами, отчётами, графиками.',
      '- `🎯 Выбор точки на карте` — интерактивный клик/прицел по карте (`pickPoint`).',
      '- `⬠ Кнопка в полигонах` — кнопка анализа прямо в карточке пользовательского полигона.',
      '',
      '### Варианты в списке «Куда встроить запуск модуля»:',
      '1. `⚡ Кнопка в Быстром меню (рекомендуется)`',
      '2. `🗺️ Слой в списке карт/слоёв`',
      '3. `🎛️ Автозапуск при включении`',
      '4. `⬠ Кнопка анализа полигона`',
      '',
      '### Переключатели внизу вкладки «Полный»:',
      '- `Включить эталонный пример кода в промпт` (ВКЛ / ВЫКЛ)',
      '- `Сохранять настройки модуля (sdk.storage)` (ВКЛ / ВЫКЛ)',
      '',
      '## ТВОЯ ЗАДАЧА',
      '1. **Оцени реализуемость идеи** на основе описанного SDK и ограничений среды:',
      '   - Если идея **нереализуема** (или невозможна её главная часть), напиши прямо: **«❌ Идея нереализуема»**, чётко объясни, **что именно** невозможно и почему. Если можно сделать близкий упрощённый вариант — предложи его отдельно и уточни, устраивает ли он.',
      '   - Если идея **реализуема** (полностью или с оговорками — кратко перечисли оговорки/требуемые уточнения, например: нужна предзагрузка тайлов области, ввод пользователем собственного API-ключа, ограничения CORS или памяти), переходи к пункту 2.',
      '2. **Выдай конфигурацию для автозаполнения вкладки «⚙️ Полный» в виде ОДНОГО JSON-блока** (не перечисляй галочки текстовой простынёй — пользователь вставит этот JSON целиком в поле автозаполнения, и все параметры примут нужные значения автоматически).',
      '   Оформи код строго в одном блоке ```json ... ``` без комментариев и лишних запятых по следующей схеме:',
      '   ```json',
      '   {',
      '     "name": "Короткое название модуля на русском",',
      '     "task": "Готовое, технически грамотное ТЗ для нейросети (с учётом предзагрузки тайлов, запрета тяжёлых операций в init, форматов вывода и UI)",',
      '     "sources": ["map", "dem"],',
      '     "outputs": ["grid", "panel"],',
      '     "entry": "quickMenu",',
      '     "example": true,',
      '     "storage": true',
      '   }',
      '   ```',
      '   Допустимые значения полей:',
      '   - `sources` (массив, только нужные ключи): `"map"`, `"dem"`, `"canopy"`, `"water"`, `"osm"`, `"geo"`, `"inat"`, `"weather"`, `"astro"`, `"gps"`, `"soil"`, `"svf"`, `"audibility"`, `"viewshed"`, `"cadastre"`, `"userData"`, `"vectorOverlays"`, `"export"`, `"speech"`, `"net"`.',
      '   - `outputs` (массив, только нужные ключи): `"grid"`, `"vector"`, `"panel"`, `"modal"`, `"probe"`, `"polygonAction"`.',
      '   - `entry` (ровно одно значение): `"quickMenu"`, `"layer"`, `"auto"`, `"polygonAction"`.',
      '   - `example` (`true` / `false`, рекомендуется `true`).',
      '   - `storage` (`true` / `false`).'
    ].join('\n');
  }

  function refreshPreliminaryPromptOutput() {
    const idea = ($('plg-prelim-idea')?.value || '').trim();
    const text = buildPreliminaryPrompt(idea);
    const previewEl = $('plg-prelim-preview');
    const lenEl = $('plg-prelim-len');
    if (previewEl && previewEl.value !== text) {
      previewEl.value = text;
    }
    if (lenEl) {
      lenEl.textContent = `~${text.length} симв.`;
    }
  }

  function extractPresetJson(rawInput) {
    const text = String(rawInput || '').trim();
    if (!text) return null;

    const tryParse = (candidate) => {
      if (!candidate) return null;
      const clean = String(candidate).trim();
      try {
        return JSON.parse(clean);
      } catch (e) {
        // Фоллбэк на случай висячей запятой от ИИ
        try {
          return JSON.parse(clean.replace(/,\s*([}\]])/g, '$1'));
        } catch (e2) {
          return null;
        }
      }
    };

    const isPresetObj = (obj) => !!(
      obj && typeof obj === 'object' && !Array.isArray(obj) &&
      ['name', 'task', 'sources', 'outputs', 'entry', 'example', 'includeExample', 'storage', 'useStorage']
        .some(k => Object.prototype.hasOwnProperty.call(obj, k))
    );

    // 1. Ищем в блоках ```json ... ``` или ``` ... ```
    const fenceRe = /```(?:json|js|javascript|txt)?\s*\n?([\s\S]*?)```/gi;
    let m;
    while ((m = fenceRe.exec(text)) !== null) {
      const parsed = tryParse(m[1]);
      if (isPresetObj(parsed)) return parsed;
    }

    // 2. Пробуем распарсить всю строку целиком
    const direct = tryParse(text);
    if (isPresetObj(direct)) return direct;

    // 3. Ищем JSON-объект внутри обычного текста по балансу фигурных скобок
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== '{') continue;
      let depth = 0;
      let inStr = false;
      let esc = false;
      for (let j = i; j < text.length; j++) {
        const ch = text[j];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
        } else {
          if (ch === '"') inStr = true;
          else if (ch === '{') depth++;
          else if (ch === '}') {
            depth--;
            if (depth === 0) {
              const parsed = tryParse(text.slice(i, j + 1));
              if (isPresetObj(parsed)) return parsed;
              break;
            }
          }
        }
      }
    }

    return null;
  }

  function applyBuilderPresetCode(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) {
      return { ok: false, error: 'Вставьте JSON-код конфигурации от нейросети.' };
    }

    const data = extractPresetJson(raw);
    if (!data) {
      return {
        ok: false,
        error: 'Не удалось распознать JSON конфигурации (ожидаются поля name, task, sources, outputs, entry).'
      };
    }

    if (typeof data.name === 'string' && $('plg-bld-name')) {
      $('plg-bld-name').value = data.name.trim();
    }
    if (typeof data.task === 'string' && $('plg-bld-task')) {
      $('plg-bld-task').value = data.task.trim();
    }

    let matchedSources = 0;
    if (Array.isArray(data.sources)) {
      const srcSet = new Set(data.sources.map(x => String(x || '').trim()));
      document.querySelectorAll('#modal-plugins .js-plg-src').forEach(chk => {
        const on = srcSet.has(chk.dataset.src);
        chk.checked = on;
        if (on) matchedSources++;
      });
    }

    let matchedOutputs = 0;
    if (Array.isArray(data.outputs)) {
      const outSet = new Set(data.outputs.map(x => String(x || '').trim()));
      document.querySelectorAll('#modal-plugins .js-plg-out').forEach(chk => {
        const on = outSet.has(chk.dataset.out);
        chk.checked = on;
        if (on) matchedOutputs++;
      });
    }

    let appliedEntry = null;
    if (typeof data.entry === 'string' && $('plg-bld-entry')) {
      const sel = $('plg-bld-entry');
      const val = data.entry.trim();
      if (Array.from(sel.options).some(o => o.value === val)) {
        sel.value = val;
        appliedEntry = val;
      }
    }

    const exVal = typeof data.example === 'boolean'
      ? data.example
      : (typeof data.includeExample === 'boolean' ? data.includeExample : null);
    if (exVal !== null && $('plg-bld-example')) {
      $('plg-bld-example').checked = exVal;
    }

    const stVal = typeof data.storage === 'boolean'
      ? data.storage
      : (typeof data.useStorage === 'boolean' ? data.useStorage : null);
    if (stVal !== null && $('plg-bld-storage')) {
      $('plg-bld-storage').checked = stVal;
    }

    refreshPromptBuilderOutput();

    const parts = [];
    if (Array.isArray(data.sources)) parts.push(`данных: ${matchedSources}`);
    if (Array.isArray(data.outputs)) parts.push(`форматов: ${matchedOutputs}`);
    if (appliedEntry) parts.push(`запуск: ${appliedEntry}`);

    return {
      ok: true,
      summary: parts.length ? parts.join(', ') : 'текстовые поля обновлены'
    };
  }

  // =========================================================================
  // CSS И DOM ИНТЕРФЕЙСА КОНСТРУКТОРА И МЕНЕДЖЕРА
  // =========================================================================
  function ensureStyles() {
    if ($('wm-plugins-style')) return;
    const style = document.createElement('style');
    style.id = 'wm-plugins-style';
    style.textContent = `
      .wm-plg-panel {
        position: fixed;
        z-index: 1560;
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 14px;
        box-shadow: var(--shadow, 0 10px 28px rgba(0,0,0,0.22));
        width: min(390px, calc(100vw - 20px));
        max-height: 62vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: inherit;
      }
      .wm-plg-panel[hidden] { display: none !important; }
      .wm-plg-panel.pos-bottom {
        left: 50%;
        bottom: calc(16px + env(safe-area-inset-bottom, 0px));
        transform: translateX(-50%);
      }
      .wm-plg-panel.pos-top-left {
        left: 12px;
        top: calc(74px + env(safe-area-inset-top, 0px));
      }
      .wm-plg-panel.pos-top-right {
        right: 12px;
        top: calc(74px + env(safe-area-inset-top, 0px));
      }
      .wm-plg-panel.collapsed .wm-plg-panel-body { display: none !important; }
      .wm-plg-panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 11px;
        background: var(--bg-secondary, #f8fafc);
        border-bottom: 1px solid var(--border, #cbd5e1);
        flex: 0 0 auto;
      }
      .wm-plg-panel-title-wrap {
        display: flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        flex: 1;
      }
      .wm-plg-panel-title {
        font-size: 13px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-plg-panel-head-acts {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .wm-plg-hbtn {
        width: 26px;
        height: 26px;
        border-radius: 7px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 12px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
      }
      .wm-plg-panel-body {
        padding: 10px 12px;
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        font-size: 12.5px;
        line-height: 1.45;
      }
      .wm-plg-pick-hud {
        position: fixed;
        left: 50%;
        bottom: calc(18px + env(safe-area-inset-bottom, 0px));
        transform: translateX(-50%);
        z-index: 1600;
        width: min(410px, calc(100vw - 20px));
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        border: 1.5px solid var(--accent, #0284c7);
        border-radius: 12px;
        box-shadow: var(--shadow, 0 10px 28px rgba(0,0,0,0.28));
        padding: 8px 11px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .wm-plg-pick-info {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
      }
      .wm-plg-pick-info b { font-size: 12px; }
      .wm-plg-pick-info span { font-size: 11px; color: var(--text-muted, #64748b); }
      .wm-plg-pick-acts { display: flex; gap: 5px; flex: 0 0 auto; }

      .wm-plg-safe-banner {
        margin-bottom: 10px;
        padding: 9px 11px;
        border-radius: 9px;
        border: 1px solid #f59e0b;
        background: rgba(245, 158, 11, 0.12);
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .wm-plg-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .wm-plg-card {
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 10px;
        padding: 10px 11px;
        background: var(--bg-secondary, #f8fafc);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .wm-plg-card.is-err {
        border-color: var(--danger, #ef4444);
      }
      .wm-plg-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .wm-plg-card-id-row {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }
      .wm-plg-card-icon {
        font-size: 20px;
        line-height: 1;
        flex: 0 0 auto;
      }
      .wm-plg-card-meta {
        min-width: 0;
        flex: 1;
      }
      .wm-plg-card-title {
        font-weight: 800;
        font-size: 13px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-plg-card-sub {
        font-size: 11px;
        color: var(--text-muted, #64748b);
        font-family: ui-monospace, monospace;
      }
      .wm-plg-card-desc {
        font-size: 12px;
        color: var(--text-main, #0f172a);
        line-height: 1.4;
      }
      .wm-plg-card-err {
        font-size: 11px;
        color: var(--danger, #ef4444);
        background: rgba(239, 68, 68, 0.08);
        padding: 5px 8px;
        border-radius: 6px;
        word-break: break-word;
      }
      .wm-plg-card-acts {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        justify-content: flex-end;
      }
      .wm-plg-ideas-row {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-bottom: 10px;
      }
      .wm-plg-idea-chip {
        font-size: 11px;
        font-weight: 600;
        padding: 4px 9px;
        border-radius: 999px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
        color: var(--text-main, #0f172a);
        cursor: pointer;
      }
      .wm-plg-idea-chip:hover {
        border-color: var(--accent, #0284c7);
        color: var(--accent, #0284c7);
      }
      .wm-plg-checks-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
        gap: 6px;
        margin-bottom: 10px;
      }
      .wm-plg-chk-pill {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .wm-plg-chk-pill input {
        margin: 0;
        flex: 0 0 auto;
      }
      .wm-plg-code-area {
        width: 100%;
        box-sizing: border-box;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11.5px;
        line-height: 1.4;
        resize: vertical;
        min-height: 170px;
      }
      .wm-plg-status-box {
        padding: 8px 10px;
        border-radius: 8px;
        font-size: 12px;
        margin: 8px 0;
        word-break: break-word;
      }
      .wm-plg-status-box.ok {
        background: rgba(16, 185, 129, 0.12);
        border: 1px solid #10b981;
        color: #10b981;
      }
      .wm-plg-status-box.err {
        background: rgba(239, 68, 68, 0.1);
        border: 1px solid #ef4444;
        color: #ef4444;
      }
      .wm-plg-badge-count {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--bg-secondary, #f1f5f9);
        border: 1px solid var(--border, #cbd5e1);
        color: var(--text-muted, #64748b);
      }
      #modal-plugins,
      .wm-plg-modal-overlay {
        z-index: 2150;
      }
      #modal-color-picker {
        z-index: 2250;
      }
      .wm-plg-diag-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 6px;
        margin-bottom: 10px;
      }
      .wm-plg-diag-cell {
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
        font-size: 11px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .wm-plg-diag-cell span { color: var(--text-muted, #64748b); font-size: 10.5px; }
      .wm-plg-diag-cell b { font-size: 11.5px; }
      .wm-plg-logs-list {
        display: flex;
        flex-direction: column;
        gap: 5px;
        max-height: 36vh;
        overflow-y: auto;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
        padding: 4px;
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 8px;
        background: var(--bg-secondary, #f8fafc);
      }
      .wm-plg-log-row {
        padding: 5px 7px;
        border-radius: 6px;
        border-left: 3px solid var(--border, #94a3b8);
        background: var(--bg-primary, #ffffff);
        word-break: break-word;
        line-height: 1.35;
      }
      .wm-plg-log-row.lvl-ok { border-left-color: #10b981; }
      .wm-plg-log-row.lvl-warn { border-left-color: #f59e0b; }
      .wm-plg-log-row.lvl-err { border-left-color: #ef4444; background: rgba(239, 68, 68, 0.06); }
      .wm-plg-log-meta {
        font-size: 10px;
        color: var(--text-muted, #64748b);
        margin-bottom: 2px;
      }
      .wm-plg-log-det {
        margin-top: 3px;
        font-size: 10px;
        color: var(--danger, #ef4444);
        white-space: pre-wrap;
      }
      #plg-tabs {
        display: flex;
        flex-wrap: nowrap;
        overflow-x: auto;
        overflow-y: hidden;
        -webkit-overflow-scrolling: touch;
        touch-action: pan-x;
        scrollbar-width: none;
        user-select: none;
        gap: 6px;
      }
      #plg-tabs::-webkit-scrollbar {
        display: none;
      }
      #plg-tabs .search-tab-btn {
        flex: 0 0 auto;
        white-space: nowrap;
      }
      #plg-tabs.is-dragging {
        cursor: grabbing;
      }
      #plg-tabs.is-dragging .search-tab-btn {
        cursor: grabbing;
      }
      .wm-plg-mode-tabs {
        display: flex;
        gap: 4px;
        padding: 3px;
        margin-bottom: 10px;
        border-radius: 9px;
        background: var(--bg-secondary, #f1f5f9);
        border: 1px solid var(--border, #cbd5e1);
      }
      .wm-plg-mode-btn {
        flex: 1;
        border: none;
        background: transparent;
        color: var(--text-muted, #64748b);
        font-size: 12px;
        font-weight: 700;
        padding: 6px 8px;
        border-radius: 6px;
        cursor: pointer;
        transition: background 0.15s ease, color 0.15s ease;
      }
      .wm-plg-mode-btn.active {
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
      }
      .wm-plg-temp-badge {
        display: inline-block;
        margin-left: 6px;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        background: rgba(245, 158, 11, 0.16);
        border: 1px solid #f59e0b;
        color: #d97706;
        vertical-align: middle;
      }
      .wm-plg-preset-box {
        padding: 9px 10px;
        margin-bottom: 10px;
        border-radius: 10px;
        border: 1px dashed var(--accent, #0284c7);
        background: var(--bg-secondary, #f8fafc);
      }
    `;

    document.head.appendChild(style);
  }

  function ensureModalDOM() {
    if ($('modal-plugins')) return;

    const modal = document.createElement('div');
    modal.id = 'modal-plugins';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-box modal-box-large">
        <div class="modal-header">
          <h3>🧩 Конструктор модулей (ИИ)</h3>
          <button type="button" class="modal-close-x" id="plg-modal-x">✕</button>
        </div>

        <div class="search-tabs" id="plg-tabs" style="margin-bottom: 10px;">
          <button type="button" class="search-tab-btn active" data-plg-tab="list">🧩 Плагины (<span id="plg-tab-count">0</span>)</button>
          <button type="button" class="search-tab-btn" data-plg-tab="builder">🪄 Промпт для ИИ</button>
          <button type="button" class="search-tab-btn" data-plg-tab="import">📥 Код и установка</button>
          <button type="button" class="search-tab-btn" data-plg-tab="logs">📋 Логи (<span id="plg-logs-count">0</span>)</button>
        </div>

        <div class="modal-content-scroll" style="max-height: 62vh; padding-right: 4px;">
          <!-- ВКЛАДКА 1: СПИСОК -->
          <div id="plg-pane-list">
            <div id="plg-safe-banner" class="wm-plg-safe-banner" hidden>
              <span>🛡️ <b>Безопасный режим (?safe=1):</b> плагины не запущены.</span>
              <button type="button" id="btn-plg-exit-safe" class="btn btn-secondary" style="font-size:11px; padding:4px 8px;">Выйти</button>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
              <button type="button" id="btn-plg-goto-builder" class="btn btn-primary" style="flex:1; font-size:12px;">🪄 Создать промпт</button>
              <button type="button" id="btn-plg-goto-import" class="btn btn-secondary" style="flex:1; font-size:12px;">📥 Вставить код от ИИ</button>
            </div>

            <div id="plg-list-container" class="wm-plg-list"></div>

            <hr class="style-divider" style="margin: 12px 0;">
            <label class="toggle-item" style="margin-bottom: 8px;">
              <div>
                <span style="font-weight:600; display:block;">Кнопка «🧩 Плагины» в Быстром меню</span>
                <small class="hint-text">Быстрый вызов конструктора и модулей через ☰</small>
              </div>
              <input type="checkbox" id="plg-chk-qm-btn" checked>
              <span class="toggle-switch"></span>
            </label>

            <div style="display:flex; gap:6px;">
              <button type="button" id="btn-plg-export-all" class="btn btn-secondary" style="flex:1; font-size:11.5px;">💾 Экспорт всех (JSON)</button>
              <button type="button" id="btn-plg-import-bundle" class="btn btn-secondary" style="flex:1; font-size:11.5px;">📂 Импорт JSON</button>
              <input type="file" id="plg-import-bundle-input" accept=".json,application/json" style="display:none;">
            </div>
          </div>

          <!-- ВКЛАДКА 2: КОНСТРУКТОР ПРОМПТА -->
          <!-- ВКЛАДКА 2: КОНСТРУКТОР ПРОМПТА -->
          <div id="plg-pane-builder" hidden>
            <div class="wm-plg-mode-tabs" id="plg-bld-mode-tabs">
              <button type="button" class="wm-plg-mode-btn active" data-bld-mode="prelim">🔍 Предварительный</button>
              <button type="button" class="wm-plg-mode-btn" data-bld-mode="full">⚙️ Полный</button>
            </div>

            <!-- ВАРИАНТ 1: ПРЕДВАРИТЕЛЬНЫЙ -->
            <div id="plg-bld-sub-prelim">
              <div class="guide-tip-box" style="margin-top:0; margin-bottom:10px;">
                <div class="guide-tip-title">💡 Не знаете, какие галочки выбрать?</div>
                <p style="margin:0; font-size:11.5px; line-height:1.45;">
                  Опишите вашу идею обычными словами и скопируйте предварительный промпт. Нейросеть проверит реализуемость и выдаст готовый <b>JSON-код конфигурации</b> — вставьте его во вкладке <b>«⚙️ Полный»</b>, чтобы все параметры заполнились сами.
                </p>
              </div>

              <div class="form-group" style="margin-bottom:10px;">
                <label for="plg-prelim-idea">Опишите вашу идею своими словами:</label>
                <textarea id="plg-prelim-idea" class="styled-input" rows="5" placeholder="Например: хочу инструмент, который ищет на видимой карте ровные поляны рядом с рекой, где нет высокого леса, и показывает прогноз погоды для них на выходные…"></textarea>
              </div>

              <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
                <button type="button" id="btn-plg-copy-prelim" class="btn btn-primary" style="flex:1; font-weight:700;">📋 Скопировать промпт-оценку</button>
                <button type="button" id="btn-plg-goto-full" class="btn btn-secondary">К «Полному» ›</button>
              </div>

              <details class="spoiler sub-spoiler">
                <summary class="spoiler-title sub-spoiler-title">
                  <span>👁️ Просмотр предварительного промпта (<span id="plg-prelim-len">0</span>)</span>
                  <span class="chevron">▼</span>
                </summary>
                <div class="spoiler-body">
                  <textarea id="plg-prelim-preview" class="styled-input wm-plg-code-area" rows="8"></textarea>
                </div>
              </details>
            </div>

            <!-- ВАРИАНТ 2: ПОЛНЫЙ -->
            <div id="plg-bld-sub-full" hidden>
              <div class="wm-plg-preset-box">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:6px;">
                  <span style="font-size:12px; font-weight:700;">⚡ Автозаполнение кодом от ИИ</span>
                  <button type="button" id="btn-plg-paste-preset" class="btn btn-secondary" style="font-size:11px; padding:3px 8px;">📋 Вставить из буфера</button>
                </div>
                <div style="display:flex; gap:6px; align-items:flex-start;">
                  <textarea id="plg-bld-preset-input" class="styled-input" rows="2" spellcheck="false" style="flex:1; font-family:ui-monospace,monospace; font-size:11px; min-height:44px; resize:vertical;" placeholder='Вставьте JSON-код от нейросети (\`\`\`json { ... } \`\`\`)\u2026'></textarea>
                  <button type="button" id="btn-plg-apply-preset" class="btn btn-primary" style="font-size:11.5px; padding:7px 11px; white-space:nowrap;">Применить</button>
                </div>
                <div id="plg-bld-preset-status" class="wm-plg-status-box" hidden style="margin:6px 0 0;"></div>
              </div>

              <div style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin-bottom:5px;">💡 Быстрые идеи (нажмите для заполнения):</div>
              <div id="plg-bld-ideas" class="wm-plg-ideas-row"></div>

              <div class="form-group" style="margin-bottom:8px;">
                <label for="plg-bld-name">Название модуля (необязательно):</label>
                <input type="text" id="plg-bld-name" class="styled-input" placeholder="Например: Индикатор крутых склонов">
              </div>

              <div class="form-group" style="margin-bottom:10px;">
                <label for="plg-bld-task">Что модуль должен делать (ТЗ для нейросети):</label>
                <textarea id="plg-bld-task" class="styled-input" rows="3" placeholder="Опишите логику, пороги, цвета и ожидаемый результат…"></textarea>
              </div>

              <div style="font-size:12px; font-weight:700; margin-bottom:5px;">📊 Какие данные подключить в SDK:</div>
              <div class="wm-plg-checks-grid">
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="map" checked><span>🗺️ Карта и клики</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="dem" checked><span>🏔️ Высоты DEM и уклоны</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="canopy"><span>🌲 Лес и кроны 1м</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="water"><span>💧 Вода ESA и паводки GloFAS</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="osm"><span>🛣️ Дороги / OSM (Postpass)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="geo"><span>📐 Координаты и геометрия</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="inat"><span>🍄 Флора/фауна (iNaturalist)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="weather"><span>🌦️ Погода Open-Meteo</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="astro"><span>☀️ Солнце и Луна</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="gps"><span>🛰️ GPS и компас</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="soil"><span>🧪 Почва и биотоп</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="svf"><span>🔭 Открытость неба (SVF)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="audibility"><span>🎧 Акустика (слышимость)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="viewshed"><span>👁️ Зона видимости (Viewshed)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="cadastre"><span>🏛️ Кадастр (НСПД)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="userData"><span>⬠ Полигоны / метки / треки</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="vectorOverlays"><span>📂 Векторные слои (KML/GPX/PLT)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="export"><span>📦 Экспорт карт / DEM / GeoTIFF</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="speech"><span>🎙️ Озвучка (TTS) и фон APK</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="net"><span>🌐 Внешние API (fetchJson)</span></label>
              </div>

              <div style="font-size:12px; font-weight:700; margin-bottom:5px;">🎨 Формат отображения:</div>
              <div class="wm-plg-checks-grid">
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-out" data-out="grid" checked><span>🎨 Растровый слой (Canvas)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-out" data-out="vector"><span>📍 Вектор (линии/маркеры)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-out" data-out="panel" checked><span>🎛️ Плавающая панель (HUD)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-out" data-out="modal"><span>🪟 Окно отчёта / таблицы</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-out" data-out="probe"><span>🎯 Выбор точки на карте</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-out" data-out="polygonAction"><span>⬠ Кнопка в полигонах</span></label>
              </div>

              <div class="form-group" style="margin-bottom:8px;">
                <label for="plg-bld-entry">Куда встроить запуск модуля:</label>
                <select id="plg-bld-entry" class="styled-select">
                  <option value="quickMenu" selected>⚡ Кнопка в Быстром меню (рекомендуется)</option>
                  <option value="layer">🗺️ Слой в списке карт/слоёв</option>
                  <option value="auto">🎛️ Автозапуск при включении</option>
                  <option value="polygonAction">⬠ Кнопка анализа полигона</option>
                </select>
              </div>

              <div class="toggles-list" style="margin-bottom:10px; gap:6px;">
                <label class="toggle-item" style="font-size:12px;">
                  <span>Включить эталонный пример кода в промпт</span>
                  <input type="checkbox" id="plg-bld-example" checked>
                  <span class="toggle-switch"></span>
                </label>
                <label class="toggle-item" style="font-size:12px;">
                  <span>Сохранять настройки модуля (sdk.storage)</span>
                  <input type="checkbox" id="plg-bld-storage" checked>
                  <span class="toggle-switch"></span>
                </label>
              </div>

              <div style="display:flex; gap:8px; align-items:center; margin-bottom:8px;">
                <button type="button" id="btn-plg-copy-prompt" class="btn btn-primary" style="flex:1; font-weight:700;">📋 Скопировать промпт для ИИ</button>
                <button type="button" id="btn-plg-goto-import-2" class="btn btn-secondary">Вставить ответ ›</button>
              </div>

              <details class="spoiler sub-spoiler">
                <summary class="spoiler-title sub-spoiler-title">
                  <span>👁️ Просмотр готового промпта (<span id="plg-bld-len">0</span>)</span>
                  <span class="chevron">▼</span>
                </summary>
                <div class="spoiler-body">
                  <textarea id="plg-bld-preview" class="styled-input wm-plg-code-area" rows="8"></textarea>
                </div>
              </details>
            </div>
          </div>

          <!-- ВКЛАДКА 3: КОД И УСТАНОВКА -->
          <div id="plg-pane-import" hidden>
            <div class="wm-plg-mode-tabs" id="plg-import-mode-tabs">
              <button type="button" class="wm-plg-mode-btn active" data-import-mode="test">🧪 Тестовый (на сессию)</button>
              <button type="button" class="wm-plg-mode-btn" data-import-mode="final">💾 Финальный (навсегда)</button>
            </div>

            <div id="plg-import-mode-hint" class="guide-tip-box" style="margin-top:0; margin-bottom:10px;">
              <div class="guide-tip-title">🧪 Тестовый режим (по умолчанию)</div>
              <p style="margin:0; font-size:11.5px; line-height:1.45;">
                Нужен для безопасной проверки работоспособности модуля. Код запускается только на текущую сессию и <b>бесследно исчезнет при перезагрузке страницы или рестарте приложения</b>.<br>
                Если модуль проверен, работает как нужно и нужен вам на постоянной основе — добавьте его повторно, выбрав <b>«💾 Финальный»</b>.
              </p>
            </div>

            <div class="wm-plg-safe-banner" style="margin-bottom:8px;">
              <span>🛡️ <b>Безопасность:</b> не вставляйте и не запускайте чужой код (<code>.js</code> / <code>.json</code>) от незнакомых людей — скрипт выполняется в контексте страницы и имеет доступ к <code>localStorage</code> (ключам API, координатам, паролям меток и отрядов). Проверяйте незнакомый код в нейросети до запуска.</span>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
              <button type="button" id="btn-plg-paste-code" class="btn btn-secondary" style="font-size:11.5px; padding:5px 10px;">📋 Вставить из буфера</button>
              <button type="button" id="btn-plg-load-js" class="btn btn-secondary" style="font-size:11.5px; padding:5px 10px;">📂 Из файла .js</button>
              <input type="file" id="plg-load-js-input" accept=".js,.txt,text/javascript" style="display:none;">
              <button type="button" id="btn-plg-clear-code" class="btn btn-secondary" style="font-size:11.5px; padding:5px 10px;">✕ Очистить</button>
            </div>

            <textarea id="plg-code-input" class="styled-input wm-plg-code-area" rows="10" spellcheck="false" placeholder="Вставьте сюда весь ответ нейросети (код WM.plugins.define({...}) — обратные кавычки \`\`\`js уберутся автоматически)…"></textarea>

            <div id="plg-validation-box" class="wm-plg-status-box" hidden></div>

            <div style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">
              <button type="button" id="btn-plg-validate" class="btn btn-secondary">🔍 Проверить код</button>
              <button type="button" id="btn-plg-copy-fix" class="btn btn-secondary" hidden>🔧 Промпт на исправление</button>
              <button type="button" id="btn-plg-install" class="btn btn-primary" style="flex:1; font-weight:700;">🧪 Запустить тестово</button>
            </div>
            <details class="spoiler sub-spoiler" id="plg-last-log-spoiler" style="margin-top:10px;">
              <summary class="spoiler-title sub-spoiler-title">
                <span>📋 Лог проверки и запуска (<span id="plg-last-log-badge">0</span>)</span>
                <span class="chevron">▼</span>
              </summary>
              <div class="spoiler-body">
                <div id="plg-last-log-body" class="wm-plg-logs-list" style="max-height:160px;"></div>
              </div>
            </details>
          </div>
          <!-- ВКЛАДКА 4: ЛОГИ И СОСТОЯНИЕ -->
          <div id="plg-pane-logs" hidden>
            <div id="plg-diag-grid" class="wm-plg-diag-grid"></div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; justify-content:space-between; margin-bottom:8px;">
              <label style="display:flex; align-items:center; gap:5px; font-size:11.5px; font-weight:600; cursor:pointer;">
                <input type="checkbox" id="plg-logs-only-err">
                <span>Только ошибки</span>
              </label>
              <div style="display:flex; gap:6px;">
                <button type="button" id="btn-plg-logs-copy" class="btn btn-secondary" style="font-size:11px; padding:4px 9px;">📋 Копировать</button>
                <button type="button" id="btn-plg-logs-clear" class="btn btn-secondary" style="font-size:11px; padding:4px 9px;">🧹 Очистить</button>
              </div>
            </div>
            <div id="plg-logs-list" class="wm-plg-logs-list"></div>
          </div>

        </div>



        <div class="modal-actions" style="margin-top:10px; justify-content:flex-end;">
          <button type="button" id="plg-modal-close" class="btn btn-secondary">Закрыть</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    bindModalEvents();
  }

  function renderLogsInto(container, entries) {
    if (!container) return;
    container.innerHTML = '';
    if (!entries.length) {
      container.innerHTML = '<div class="muted" style="padding:10px;">Записей пока нет.</div>';
      return;
    }
    const fmt = (ts) => {
      const d = new Date(ts);
      return d.toTimeString().slice(0, 8);
    };
    entries.slice().reverse().forEach(e => {
      const row = document.createElement('div');
      row.className = `wm-plg-log-row lvl-${e.level}`;
      row.innerHTML = `
        <div class="wm-plg-log-meta">[${fmt(e.ts)}] <b>${escapeHtml(e.pluginId)}</b> · ${escapeHtml(e.stage)} · ${escapeHtml(e.level.toUpperCase())}</div>
        <div>${escapeHtml(e.message)}</div>
        ${e.details ? `<div class="wm-plg-log-det">${escapeHtml(e.details)}</div>` : ''}
      `;
      container.appendChild(row);
    });
  }

  function updateLastInstallLogSpoiler() {
    const badge = $('plg-last-log-badge');
    const body = $('plg-last-log-body');
    const recent = pluginLogs.slice(-12);
    if (badge) badge.textContent = String(recent.length);
    if (body) renderLogsInto(body, recent);
  }

  function renderLogsUI() {
    const cntEl = $('plg-logs-count');
    if (cntEl) cntEl.textContent = String(pluginLogs.length);

    const grid = $('plg-diag-grid');
    if (grid) {
      const wd = readPluginWatchdog();
      grid.innerHTML = `
        <div class="wm-plg-diag-cell"><span>Инициализация</span><b>${inited ? '✅ Готово' : '⚠️ Ожидание'}</b></div>
        <div class="wm-plg-diag-cell"><span>Карта (WM.map)</span><b>${getMap() ? '✅ Подключена' : '❌ Нет'}</b></div>
        <div class="wm-plg-diag-cell"><span>Активных / Всего</span><b>${activeRuntime.size} / ${pluginRecords.length}</b></div>
        <div class="wm-plg-diag-cell"><span>Кнопок в ☰</span><b>${registeredMenuActions.size}</b></div>
        <div class="wm-plg-diag-cell"><span>Safe Mode</span><b>${isSafeMode ? '🛡️ Да' : 'Нет'}</b></div>
        <div class="wm-plg-diag-cell"><span>Watchdog</span><b>${wd ? `⚠️ ${escapeHtml(wd.id)}` : '✅ Чисто'}</b></div>
      `;
    }

    const listEl = $('plg-logs-list');
    if (listEl) {
      const items = logsOnlyErrors ? pluginLogs.filter(x => x.level === 'err' || x.level === 'warn') : pluginLogs;
      renderLogsInto(listEl, items);
    }
  }

  function updateImportInstallBtnText() {
    const btn = $('btn-plg-install');
    if (!btn) return;
    if (editingPluginId) {
      btn.textContent = importInstallMode === 'test'
        ? '🧪 Обновить (тест до перезагрузки)'
        : '💾 Сохранить и перезапустить';
    } else {
      btn.textContent = importInstallMode === 'test'
        ? '🧪 Запустить тестово'
        : '🚀 Установить (финальный режим)';
    }
  }

  function switchImportMode(mode) {
    importInstallMode = (mode === 'final') ? 'final' : 'test';
    document.querySelectorAll('#plg-import-mode-tabs .wm-plg-mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.importMode === importInstallMode);
    });

    const hintEl = $('plg-import-mode-hint');
    if (hintEl) {
      if (importInstallMode === 'test') {
        hintEl.innerHTML = `
          <div class="guide-tip-title">🧪 Тестовый режим (по умолчанию)</div>
          <p style="margin:0; font-size:11.5px; line-height:1.45;">
            Нужен для безопасной проверки работоспособности модуля. Код запускается только на текущую сессию и <b>бесследно исчезнет при перезагрузке страницы или рестарте приложения</b>.<br>
            Если модуль проверен, работает как нужно и нужен вам на постоянной основе — добавьте его повторно, выбрав <b>«💾 Финальный»</b>.
          </p>
        `;
      } else {
        hintEl.innerHTML = `
          <div class="guide-tip-title">💾 Финальный режим (постоянное сохранение)</div>
          <p style="margin:0; font-size:11.5px; line-height:1.45;">
            Модуль будет записан в постоянную память устройства (IndexedDB / localStorage) и станет автоматически загружаться при каждом старте приложения.
          </p>
        `;
      }
    }
    updateImportInstallBtnText();
  }

  function switchBuilderMode(mode) {
    builderMode = (mode === 'full') ? 'full' : 'prelim';
    document.querySelectorAll('#plg-bld-mode-tabs .wm-plg-mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.bldMode === builderMode);
    });
    if ($('plg-bld-sub-prelim')) $('plg-bld-sub-prelim').hidden = (builderMode !== 'prelim');
    if ($('plg-bld-sub-full')) $('plg-bld-sub-full').hidden = (builderMode !== 'full');

    if (builderMode === 'prelim') refreshPreliminaryPromptOutput();
    else refreshPromptBuilderOutput();
  }

  function switchModalTab(tab) {
    currentTab = tab;
    document.querySelectorAll('#plg-tabs .search-tab-btn').forEach(b => {
      const isAct = b.dataset.plgTab === tab;
      b.classList.toggle('active', isAct);
      if (isAct && typeof b.scrollIntoView === 'function') {
        b.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    });
    if ($('plg-pane-list')) $('plg-pane-list').hidden = (tab !== 'list');
    if ($('plg-pane-builder')) $('plg-pane-builder').hidden = (tab !== 'builder');
    if ($('plg-pane-import')) $('plg-pane-import').hidden = (tab !== 'import');
    if ($('plg-pane-logs')) $('plg-pane-logs').hidden = (tab !== 'logs');

    if (tab === 'builder') switchBuilderMode(builderMode);
    if (tab === 'list') renderPluginsListUI();
    if (tab === 'import') updateLastInstallLogSpoiler();
    if (tab === 'logs') renderLogsUI();
  }

  function renderPluginsListUI() {
    const countEl = $('plg-tab-count');
    if (countEl) countEl.textContent = String(pluginRecords.length);

    const safeBanner = $('plg-safe-banner');
    if (safeBanner) safeBanner.hidden = !isSafeMode;

    const listEl = $('plg-list-container');
    if (!listEl) return;

    listEl.innerHTML = '';
    if (!pluginRecords.length) {
      listEl.innerHTML = `
        <div class="guide-tip-box" style="margin:0;">
          <div class="guide-tip-title">🧩 Пользовательских модулей пока нет</div>
          <p style="margin:0; font-size:12px; line-height:1.45;">
            Перейдите во вкладку <b>«🪄 Промпт для ИИ»</b>, выберите нужные геоданные (рельеф, лес, вода, погода, OSM), опишите задачу и скопируйте промпт. Полученный от нейросети код вставьте во вкладке <b>«📥 Код и установка»</b>.
          </p>
        </div>
      `;
      return;
    }

    const sorted = [...pluginRecords].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    sorted.forEach(rec => {
      const isRunning = activeRuntime.has(rec.id);
      const entryLabel = {
        quickMenu: '⚡ Быстрое меню',
        layer: '🗺️ Слой',
        auto: '🎛️ Автозапуск',
        polygonAction: '⬠ Полигоны'
      }[rec.entry] || rec.entry;

      const card = document.createElement('div');
      card.className = 'wm-plg-card' + (rec.lastError ? ' is-err' : '');
      card.innerHTML = `
        <div class="wm-plg-card-top">
          <div class="wm-plg-card-id-row">
            <span class="wm-plg-card-icon">${escapeHtml(rec.icon || '🧩')}</span>
            <div class="wm-plg-card-meta">
              <div class="wm-plg-card-title">${escapeHtml(rec.name)}${rec.isTemp ? '<span class="wm-plg-temp-badge">🧪 Тест</span>' : ''}</div>
              <div class="wm-plg-card-sub">${escapeHtml(rec.id)} · v${escapeHtml(rec.version || '1.0')} · ${entryLabel}${rec.isTemp ? ' · до перезагрузки' : ''}</div>
            </div>
          </div>
          <label class="toggle-item" style="margin:0; padding:0;">
            <input type="checkbox" class="js-plg-toggle" ${rec.enabled ? 'checked' : ''}>
            <span class="toggle-switch"></span>
          </label>
        </div>
        ${rec.description ? `<div class="wm-plg-card-desc">${escapeHtml(rec.description)}</div>` : ''}
        ${isRunning ? (() => {
          const btns = Array.from(registeredMenuActions.values()).filter(x => x.pluginId === rec.id);
          const polyBtns = Array.from(registeredPolygonActions.values()).filter(x => x.pluginId === rec.id);
          const parts = [];
          if (btns.length) {
            parts.push(`<div style="font-size:11px; color:#10b981; font-weight:600;">⚡ Кнопка в Быстром меню (☰): «${escapeHtml(btns.map(b => b.title).join(', '))}»</div>`);
          }
          if (polyBtns.length) {
            parts.push(`<div style="font-size:11px; color:#10b981; font-weight:600;">⬠ Кнопка в карточке полигона: «${escapeHtml(polyBtns.map(b => b.label || b.pluginName).join(', '))}»</div>`);
          }
          return parts.join('');
        })() : ''}
        ${rec.lastError ? `<div class="wm-plg-card-err">⚠️ ${escapeHtml(rec.lastError)}</div>` : ''}
        <div class="wm-plg-card-acts">
          ${isRunning ? `<button type="button" class="btn btn-secondary js-plg-open" style="font-size:11px; padding:4px 9px;">▶ Открыть</button>` : ''}
          <button type="button" class="btn btn-secondary js-plg-edit" style="font-size:11px; padding:4px 9px;">✏️ Код</button>
          <button type="button" class="btn btn-secondary js-plg-dl" style="font-size:11px; padding:4px 9px;" title="Скачать .js">💾 .js</button>
          <button type="button" class="btn btn-danger-outline js-plg-del" style="font-size:11px; padding:4px 9px;">🗑️</button>
        </div>
      `;

      const toggleChk = card.querySelector('.js-plg-toggle');
      toggleChk.onchange = async (e) => {
        if (e.target.checked) await enablePlugin(rec.id);
        else await disablePlugin(rec.id);
      };

      const openBtn = card.querySelector('.js-plg-open');
      if (openBtn) {
        openBtn.onclick = () => {
          const btnItem = Array.from(registeredMenuActions.values()).find(x => x.pluginId === rec.id);
          if (btnItem) {
            closeModal(true);
            btnItem.onClick();
            return;
          }
          const panelItem = openUiPanels.find(x => x.pluginId === rec.id);
          const rt = activeRuntime.get(rec.id);
          if (rt && rt.spec && typeof rt.spec.onOpen === 'function') {
            closeModal(true);
            if (typeof rt.runAction === 'function') {
              rt.runAction('onOpen', () => rt.spec.onOpen(rt.sdk));
            } else {
              rt.spec.onOpen(rt.sdk);
            }
          } else if (panelItem) {
            closeModal(true);
          } else if (Array.from(registeredPolygonActions.values()).some(x => x.pluginId === rec.id)) {
            closeModal(true);
            showToast(`⬠ Нажмите на любой полигон на карте — кнопка «${rec.name}» в его карточке`, 3000);
          } else {
            showToast(`✅ Модуль «${rec.name}» активен на карте`);
          }
        };
      }

      card.querySelector('.js-plg-edit').onclick = () => {
        editingPluginId = rec.id;
        const inp = $('plg-code-input');
        if (inp) inp.value = rec.code || '';
        lastValidationError = null;
        lastRuntimeError = rec.lastError || null;
        lastFailedPluginId = rec.lastError ? rec.id : null;
        if (rec.lastError) {
          showValidationBox(false, `⚠️ Предыдущая ошибка запуска: ${rec.lastError}`);
        } else {
          const box = $('plg-validation-box');
          if (box) box.hidden = true;
          const fixBtn = $('btn-plg-copy-fix');
          if (fixBtn) fixBtn.hidden = true;
        }
        switchImportMode(rec.isTemp ? 'test' : 'final');
        switchModalTab('import');
      };

      card.querySelector('.js-plg-dl').onclick = () => {
        const blob = new Blob([rec.code || ''], { type: 'application/javascript;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${rec.id}.js`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 800);
      };

      card.querySelector('.js-plg-del').onclick = async () => {
        if (!confirm(`Удалить модуль «${rec.name}»?`)) return;
        await removePlugin(rec.id);
        showToast(`🗑️ Модуль «${rec.name}» удалён`);
      };

      listEl.appendChild(card);
    });
  }

  function showValidationBox(ok, text) {
    const box = $('plg-validation-box');
    const fixBtn = $('btn-plg-copy-fix');
    if (!box) return;
    box.hidden = false;
    box.className = 'wm-plg-status-box ' + (ok ? 'ok' : 'err');
    box.textContent = text;
    if (fixBtn) fixBtn.hidden = !!ok;
  }

  function bindModalEvents() {
    const modal = $('modal-plugins');
    if (!modal || modal._plgBound) return;
    modal._plgBound = true;

    $('plg-modal-x')?.addEventListener('click', () => closeModal(true));
    $('plg-modal-close')?.addEventListener('click', () => closeModal(true));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(true);
    });

    const plgTabs = $('plg-tabs');
    if (plgTabs && !plgTabs._scrollBound) {
      plgTabs._scrollBound = true;
      let isDraggingTabs = false;
      let tabsMoved = false;
      let startX = 0;
      let startScrollLeft = 0;
      let suppressTabClickUntil = 0;

      plgTabs.addEventListener('dragstart', (e) => e.preventDefault());

      plgTabs.addEventListener('click', (e) => {
        if (Date.now() < suppressTabClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      plgTabs.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (plgTabs.scrollWidth <= plgTabs.clientWidth) return;
        isDraggingTabs = true;
        tabsMoved = false;
        startX = e.clientX;
        startScrollLeft = plgTabs.scrollLeft;
      });

      window.addEventListener('pointermove', (e) => {
        if (!isDraggingTabs || e.pointerType !== 'mouse') return;
        const dx = e.clientX - startX;
        if (!tabsMoved && Math.abs(dx) > 5) {
          tabsMoved = true;
          plgTabs.classList.add('is-dragging');
        }
        if (tabsMoved) {
          plgTabs.scrollLeft = startScrollLeft - dx;
        }
      });

      const endTabsDrag = (e) => {
        if (!isDraggingTabs) return;
        if (e.pointerType && e.pointerType !== 'mouse') return;
        isDraggingTabs = false;
        plgTabs.classList.remove('is-dragging');
        if (tabsMoved) {
          suppressTabClickUntil = Date.now() + 250;
        }
        tabsMoved = false;
      };

      window.addEventListener('pointerup', endTabsDrag);
      window.addEventListener('pointercancel', endTabsDrag);

      plgTabs.addEventListener('wheel', (e) => {
        if (plgTabs.scrollWidth <= plgTabs.clientWidth) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) {
          e.preventDefault();
          plgTabs.scrollLeft += delta;
        }
      }, { passive: false });
    }

    document.querySelectorAll('#plg-tabs .search-tab-btn').forEach(btn => {
      btn.onclick = () => switchModalTab(btn.dataset.plgTab);
    });

    document.querySelectorAll('#plg-import-mode-tabs .wm-plg-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => switchImportMode(btn.dataset.importMode));
    });

    $('btn-plg-goto-builder')?.addEventListener('click', () => switchModalTab('builder'));
    $('btn-plg-goto-import')?.addEventListener('click', () => {
      editingPluginId = null;
      switchImportMode('test');
      switchModalTab('import');
    });
    $('btn-plg-goto-import-2')?.addEventListener('click', () => {
      editingPluginId = null;
      switchImportMode('test');
      switchModalTab('import');
    });

    $('btn-plg-exit-safe')?.addEventListener('click', () => {
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete('safe');
        window.location.href = u.toString();
      } catch (e) {
        window.location.search = '';
      }
    });

    const chkQmBtn = $('plg-chk-qm-btn');
    if (chkQmBtn) {
      chkQmBtn.checked = hasNativeQmItem()
        ? !!WM.ui.getQuickMenuConfig().items.pluginsConstructor
        : showQmBuilderBtn;
      chkQmBtn.onchange = (e) => {
        const checked = e.target.checked;
        if (hasNativeQmItem() && WM.ui.setQuickMenuConfig) {
          const cfg = WM.ui.getQuickMenuConfig();
          WM.ui.setQuickMenuConfig({
            items: { ...cfg.items, pluginsConstructor: checked }
          });
          const settingsChk = $('toggle-qm-item-plugins');
          if (settingsChk) settingsChk.checked = checked;
        } else {
          showQmBuilderBtn = checked;
          try { localStorage.setItem(LS_QM_BTN_KEY, showQmBuilderBtn ? 'true' : 'false'); } catch (err) {}
          syncQuickMenuDom();
        }
      };
    }

    // Идеи в конструкторе промпта
    const ideasWrap = $('plg-bld-ideas');
    if (ideasWrap) {
      ideasWrap.innerHTML = '';
      IDEA_PRESETS.forEach(idea => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'wm-plg-idea-chip';
        chip.textContent = idea.label;
        chip.onclick = () => {
          if ($('plg-bld-name')) $('plg-bld-name').value = idea.name;
          if ($('plg-bld-task')) $('plg-bld-task').value = idea.task;
          if ($('plg-bld-entry')) $('plg-bld-entry').value = idea.entry;
          document.querySelectorAll('#modal-plugins .js-plg-src').forEach(chk => {
            chk.checked = idea.sources.includes(chk.dataset.src);
          });
          document.querySelectorAll('#modal-plugins .js-plg-out').forEach(chk => {
            chk.checked = idea.outputs.includes(chk.dataset.out);
          });
          refreshPromptBuilderOutput();
          showToast(`💡 Шаблон «${idea.name}» подставлен`);
        };
        ideasWrap.appendChild(chip);
      });
    }

    // Переключение подрежимов конструктора (Предварительный / Полный)
    document.querySelectorAll('#plg-bld-mode-tabs .wm-plg-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => switchBuilderMode(btn.dataset.bldMode));
    });

    $('plg-prelim-idea')?.addEventListener('input', refreshPreliminaryPromptOutput);

    $('btn-plg-goto-full')?.addEventListener('click', () => switchBuilderMode('full'));

    $('btn-plg-copy-prelim')?.addEventListener('click', async () => {
      const ideaEl = $('plg-prelim-idea');
      const idea = (ideaEl?.value || '').trim();
      if (!idea) {
        showToast('⚠️ Сначала опишите вашу идею в поле выше');
        ideaEl?.focus();
        return;
      }
      const previewEl = $('plg-prelim-preview');
      const promptText = (previewEl && previewEl.value.trim())
        ? previewEl.value
        : buildPreliminaryPrompt(idea);
      try {
        await navigator.clipboard.writeText(promptText);
        showToast('📋 Предварительный промпт скопирован! Отправьте его нейросети');
      } catch (e) {
        if (previewEl) {
          const det = previewEl.closest('details');
          if (det) det.open = true;
          previewEl.focus();
          previewEl.select();
        }
        showToast('⚠️ Скопируйте текст промпта из окна просмотра ниже');
      }
    });

    // Автозаполнение вкладки «Полный» по JSON-коду от ИИ
    const runApplyPreset = (rawOverride = null) => {
      const inp = $('plg-bld-preset-input');
      const st = $('plg-bld-preset-status');
      const raw = rawOverride != null ? rawOverride : (inp?.value || '');
      const res = applyBuilderPresetCode(raw);
      if (st) {
        st.hidden = false;
        st.className = 'wm-plg-status-box ' + (res.ok ? 'ok' : 'err');
        st.textContent = res.ok
          ? `✅ Параметры применены (${res.summary})`
          : `❌ ${res.error}`;
      }
      if (res.ok) {
        showToast('✅ Все параметры заполнены из кода');
      }
      return res;
    };

    $('btn-plg-apply-preset')?.addEventListener('click', () => runApplyPreset());

    $('btn-plg-paste-preset')?.addEventListener('click', async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (!txt || !txt.trim()) {
          showToast('Буфер обмена пуст');
          return;
        }
        if ($('plg-bld-preset-input')) $('plg-bld-preset-input').value = txt;
        runApplyPreset(txt);
      } catch (e) {
        showToast('Вставьте код вручную в поле ниже');
        $('plg-bld-preset-input')?.focus();
      }
    });

    $('plg-bld-preset-input')?.addEventListener('paste', () => {
      setTimeout(() => runApplyPreset(), 10);
    });

    // Автообновление превью промпта

    // Автообновление превью промпта
    ['plg-bld-name', 'plg-bld-task', 'plg-bld-entry', 'plg-bld-example', 'plg-bld-storage'].forEach(id => {
      const el = $(id);
      if (el) {
        el.addEventListener('input', refreshPromptBuilderOutput);
        el.addEventListener('change', refreshPromptBuilderOutput);
      }
    });
    document.querySelectorAll('#modal-plugins .js-plg-src, #modal-plugins .js-plg-out').forEach(chk => {
      chk.addEventListener('change', refreshPromptBuilderOutput);
    });

    $('btn-plg-copy-prompt')?.addEventListener('click', async () => {
      const previewEl = $('plg-bld-preview');
      const promptText = (previewEl && previewEl.value.trim()) ? previewEl.value : buildPromptFromParams(getPromptBuilderParams());
      try {
        await navigator.clipboard.writeText(promptText);
        showToast('📋 Промпт скопирован! Отправьте его нейросети');
      } catch (e) {
        if (previewEl) {
          const det = previewEl.closest('details');
          if (det) det.open = true;
          previewEl.focus();
          previewEl.select();
        }
        showToast('⚠️ Скопируйте текст промпта из окна просмотра ниже');
      }
    });

    // Импорт кода
    $('btn-plg-paste-code')?.addEventListener('click', async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (txt) {
          $('plg-code-input').value = txt;
          $('btn-plg-validate')?.click();
        } else {
          showToast('Буфер обмена пуст');
        }
      } catch (e) {
        showToast('Вставьте код вручную в текстовое поле');
        $('plg-code-input')?.focus();
      }
    });

    const jsInp = $('plg-load-js-input');
    $('btn-plg-load-js')?.addEventListener('click', () => jsInp?.click());
    jsInp?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const text = String(ev.target.result || '');
        const ok = confirm(
          `⚠️ Проверка безопасности (.js)\n\n` +
          `Файл «${file.name}» содержит JavaScript-код. При проверке и запуске он выполняется в контексте приложения и имеет доступ к localStorage (ключам API, сохранённым координатам, паролям меток и отрядов).\n\n` +
          `Не устанавливайте и не проверяйте непроверенный код от незнакомцев — при сомнениях сначала проверьте его в нейросети.\n\n` +
          `Загрузить код в редактор?`
        );
        if (!ok) return;
        $('plg-code-input').value = text;
        $('btn-plg-validate')?.click();
      };
      reader.readAsText(file);
      jsInp.value = '';
    });


    $('btn-plg-clear-code')?.addEventListener('click', () => {
      editingPluginId = null;
      lastValidated = null;
      lastValidationError = null;
      lastRuntimeError = null;
      lastFailedPluginId = null;
      if ($('plg-code-input')) $('plg-code-input').value = '';
      if ($('plg-validation-box')) $('plg-validation-box').hidden = true;
      if ($('btn-plg-copy-fix')) $('btn-plg-copy-fix').hidden = true;
      switchImportMode('test');
    });

    $('btn-plg-validate')?.addEventListener('click', () => {
      const raw = $('plg-code-input')?.value || '';
      const res = validatePluginCode(raw);
      if (res.ok) {
        lastValidated = res;
        lastValidationError = null;
        lastRuntimeError = null;
        lastFailedPluginId = null;
        if (res.code !== raw.trim()) {
          $('plg-code-input').value = res.code;
        }
        showValidationBox(true, `✅ Код корректен: ${res.spec.icon} ${res.spec.name} (id: ${res.spec.id}, entry: ${res.spec.entry})`);
      } else {
        lastValidated = null;
        lastValidationError = res.error;
        lastRuntimeError = null;
        lastFailedPluginId = 'validate';
        showValidationBox(false, `❌ ${res.error}`);
      }
    });

    $('btn-plg-copy-fix')?.addEventListener('click', async () => {
      const err = lastValidationError || lastRuntimeError || 'Неизвестная ошибка';
      const code = ($('plg-code-input')?.value || '').trim();

      const relevantLogs = pluginLogs
        .filter(e =>
          (e.level === 'err' || e.level === 'warn') &&
          (!lastFailedPluginId || e.pluginId === lastFailedPluginId)
        )
        .slice(-5);

      const logsSection = relevantLogs.length
        ? '\n\nПоследние записи лога:\n' + relevantLogs.map(e => {
            const time = new Date(e.ts).toTimeString().slice(0, 8);
            const det = e.details ? `\n  ${e.details.slice(0, 400)}` : '';
            return `[${time}] [${e.level.toUpperCase()}] [${e.pluginId}:${e.stage}] ${e.message}${det}`;
          }).join('\n')
        : '';

      const fixPrompt =
        `При проверке или запуске сгенерированного кода модуля возникла ошибка:\n${err}${logsSection}\n\n` +
        `Исправь код так, чтобы он строго соответствовал контракту WM.plugins.define({ id, name, entry, init(sdk) { ... }, destroy() { ... } }), и верни полный исправленный файл в одном блоке \`\`\`javascript.\n\n` +
        `Текущий код:\n\`\`\`javascript\n${code}\n\`\`\``;
      try {
        await navigator.clipboard.writeText(fixPrompt);
        showToast('📋 Промпт с описанием ошибки скопирован для ИИ');
      } catch (e) {
        showToast('⚠️ Не удалось скопировать промпт в буфер обмена');
      }
    });
    $('btn-plg-install')?.addEventListener('click', async () => {
      if (isInstallingPlugin) return;
      const btn = $('btn-plg-install');
      const raw = $('plg-code-input')?.value || '';
      const check = validatePluginCode(raw);
      if (!check.ok) {
        lastValidationError = check.error;
        lastRuntimeError = null;
        lastFailedPluginId = 'validate';
        showValidationBox(false, `❌ ${check.error}`);
        const det = $('plg-last-log-spoiler');
        if (det) det.open = true;
        return;
      }

      const isTemp = (importInstallMode === 'test');
      const existing = pluginRecords.find(p => p.id === check.spec.id);
      let asCopy = false;
      const isPromotingTempToFinal = !!(existing && existing.isTemp && !isTemp);

      if (existing && editingPluginId !== existing.id && !isPromotingTempToFinal) {
        const warnNote = (!existing.isTemp && isTemp)
          ? '\n(Текущая постоянная версия в памяти не сотрётся и вернётся после перезагрузки.)'
          : '';
        const overwrite = confirm(`Модуль с id «${check.spec.id}» (${existing.name}) уже установлен.${warnNote}\n\n• «ОК» — обновить существующий модуль.\n• «Отмена» — установить как копию с новым id.`);
        if (!overwrite) asCopy = true;
      }

      isInstallingPlugin = true;
      if (btn) {
        btn.disabled = true;
        btn.textContent = isTemp ? '⏳ Тестовый запуск…' : '⏳ Сохранение и запуск…';
      }

      try {
        const res = await installFromCode(raw, { asCopy, enable: true, isTemp });
        if (!res.ok) {
          lastValidationError = res.error;
          lastRuntimeError = null;
          lastFailedPluginId = 'validate';
          showValidationBox(false, `❌ ${res.error}`);
          const det = $('plg-last-log-spoiler');
          if (det) det.open = true;
          return;
        }

        editingPluginId = null;
        if (res.activated === false) {
          lastRuntimeError = res.record.lastError || 'Сбой при выполнении init(sdk)';
          lastFailedPluginId = res.record.id;
          showValidationBox(false, `⚠️ Модуль ${isTemp ? 'запущен' : 'сохранён'}, но упал с ошибкой: ${res.record.lastError || 'см. вкладку Логи'}`);
          const det = $('plg-last-log-spoiler');
          if (det) det.open = true;
          renderPluginsListUI();
          return;
        }

        lastValidationError = null;
        lastRuntimeError = null;
        lastFailedPluginId = null;
        showToast(
          isTemp
            ? `🧪 Модуль «${res.record.name}» запущен тестово (исчезнет после перезагрузки)`
            : `✅ Модуль «${res.record.name}» сохранён в память и включён! Запуск через ☰ или ▶ Открыть`,
          3000
        );
        switchImportMode('test');
        switchModalTab('list');
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        lastRuntimeError = msg;
        lastFailedPluginId = check.spec.id;
        addPluginLog('err', check.spec.id, 'install', msg, err && err.stack ? err.stack : '');
        showValidationBox(false, `❌ Сбой установки: ${msg}`);
        const det = $('plg-last-log-spoiler');
        if (det) det.open = true;
      } finally {
        isInstallingPlugin = false;
        if (btn) {
          btn.disabled = false;
          updateImportInstallBtnText();
        }
      }
    });

    $('plg-logs-only-err')?.addEventListener('change', (e) => {
      logsOnlyErrors = !!e.target.checked;
      renderLogsUI();
    });

    $('btn-plg-logs-clear')?.addEventListener('click', () => {
      pluginLogs.length = 0;
      renderLogsUI();
      updateLastInstallLogSpoiler();
    });

    $('btn-plg-logs-copy')?.addEventListener('click', async () => {
      const diag = `init=${inited}, map=${!!getMap()}, records=${pluginRecords.length}, active=${activeRuntime.size}, menuBtns=${registeredMenuActions.size}, safe=${isSafeMode}`;
      const lines = pluginLogs.map(e =>
        `[${new Date(e.ts).toISOString()}] [${e.level.toUpperCase()}] [${e.pluginId}:${e.stage}] ${e.message}${e.details ? '\n  ' + e.details : ''}`
      );
      const out = `${diag}\n\n${lines.join('\n')}`;
      try {
        await navigator.clipboard.writeText(out);
        showToast('📋 Лог скопирован в буфер');
      } catch (e) {
        showToast('Не удалось скопировать в буфер');
      }
    });

    // Экспорт и импорт бандла плагинов
    $('btn-plg-export-all')?.addEventListener('click', () => {
      const permanentPlugins = pluginRecords.filter(p => !p.isTemp);
      if (!permanentPlugins.length) {
        showToast('Нет постоянных (финальных) плагинов для экспорта');
        return;
      }
      const bundle = {
        type: 'wm-plugins-bundle',
        version: 1,
        exportedAt: new Date().toISOString(),
        plugins: permanentPlugins
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wm-plugins-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 800);
      showToast(`💾 Экспортировано модулей: ${permanentPlugins.length}`);
    });

    const bundleInp = $('plg-import-bundle-input');
    $('btn-plg-import-bundle')?.addEventListener('click', () => bundleInp?.click());
    bundleInp?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          const parsed = JSON.parse(ev.target.result);
          const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.plugins) ? parsed.plugins : null);
          if (!list) throw new Error('Ожидается JSON с массивом plugins');
          const validItems = list.filter(item => item && item.code);
          if (!validItems.length) {
            showToast('В файле не найдено модулей с кодом');
            return;
          }

          const previewNames = validItems
            .slice(0, 5)
            .map(item => `• ${item.name || item.id || 'Без названия'}`)
            .join('\n') + (validItems.length > 5 ? `\n…и ещё ${validItems.length - 5}` : '');

          const ok = confirm(
            `⚠️ Проверка безопасности: импорт модулей (${validItems.length} шт.)\n\n` +
            `${previewNames}\n\n` +
            `Плагины из файла «${file.name}» будут сразу запущены в контексте приложения с доступом к localStorage (ключам API, сохранённым координатам, паролям меток и отрядов).\n\n` +
            `Не импортируйте .json от незнакомых людей — при сомнениях сначала проверьте код в нейросети.\n\n` +
            `Продолжить импорт?`
          );
          if (!ok) return;

          let added = 0;
          for (const item of validItems) {
            const r = await installFromCode(item.code, { enable: item.enabled !== false });
            if (r.ok) added++;
          }
          showToast(`✅ Импортировано модулей: ${added}`);
        } catch (err) {
          alert('Ошибка импорта JSON: ' + err.message);
        } finally {
          bundleInp.value = '';
        }
      };
      reader.readAsText(file);
    });
  }

  function hasNativeQmItem() {
    if (!WM.ui || typeof WM.ui.getQuickMenuConfig !== 'function') return false;
    const items = WM.ui.getQuickMenuConfig().items;
    return !!(items && Object.prototype.hasOwnProperty.call(items, 'pluginsConstructor'));
  }

  async function openModal(tab = 'list') {
    ensureStyles();
    ensureModalDOM();

    if (!inited && WM.map) {
      await init(WM.map);
    } else if (!recordsLoaded) {
      pluginRecords = await dbGetAll();
      recordsLoaded = true;
      updateSettingsSpoilerBadge();
    }

    const chkQmBtn = $('plg-chk-qm-btn');
    if (chkQmBtn) {
      chkQmBtn.checked = hasNativeQmItem()
        ? !!WM.ui.getQuickMenuConfig().items.pluginsConstructor
        : showQmBuilderBtn;
    }
    if (!editingPluginId) switchImportMode('test');
    switchModalTab(tab);
    renderLogsUI();
    const modal = $('modal-plugins');
    if (modal) {
      modal.classList.add('open');
      if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('pluginsModal');
    }
  }

  function closeModal(syncHistory = true) {
    const modal = $('modal-plugins');
    const wasOpen = !!(modal && modal.classList.contains('open'));
    if (modal) modal.classList.remove('open');
    editingPluginId = null;
    switchImportMode('test');
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('pluginsModal');
    }
  }

  // =========================================================================
  // ИНТЕГРАЦИЯ С ИНТЕРФЕЙСОМ ПРИЛОЖЕНИЯ (БЕЗ ОБЯЗАТЕЛЬНОЙ ПРАВКИ ДРУГИХ ФАЙЛОВ)
  // =========================================================================
  let isSyncingQuickMenu = false;
  let quickMenuObserver = null;

  function isPluginInjectedNode(node) {
    return !!(node && node.nodeType === 1 && node.classList && node.classList.contains('qm-plugin-injected'));
  }

  function syncQuickMenuDom() {
    const grid = $('quick-menu-items');
    if (!grid || isSyncingQuickMenu) return;
    isSyncingQuickMenu = true;
    try {
      const nativeManaged = hasNativeQmItem();
      grid.querySelectorAll('.qm-plugin-injected').forEach(n => n.remove());
      if (registeredMenuActions.size > 0 || (!nativeManaged && showQmBuilderBtn)) {
        grid.querySelectorAll(':scope > .muted').forEach(n => n.remove());
      }

      const box = $('quick-menu-box');
      const isLocked = !box || !box.classList.contains('unlocked');

      // 1. Кнопки активных плагинов
      for (const item of registeredMenuActions.values()) {
        const tile = document.createElement('div');
        tile.className = 'qm-tile qm-plugin-injected';
        tile.dataset.id = `plg:${item.key}`;
        tile.innerHTML = `
          <span class="qm-tile-icon">${escapeHtml(item.icon)}</span>
          <span class="qm-tile-title">${escapeHtml(item.title)}</span>
          <span class="qm-tile-sub">${escapeHtml(item.subtitle)}</span>
        `;
        tile.onclick = () => {
          if (WM.quickMenu && typeof WM.quickMenu.close === 'function') {
            WM.quickMenu.close(false);
          } else {
            const ov = $('quick-menu-overlay');
            if (ov) {
              ov.classList.remove('open');
              ov.hidden = true;
            }
          }
          item.onClick();
        };
        const addBtn = grid.querySelector('.qm-tile-add');
        if (addBtn) grid.insertBefore(tile, addBtn);
        else grid.appendChild(tile);
      }

      // 2. Кнопка конструктора модулей в быстром меню
      if (!nativeManaged && showQmBuilderBtn && !grid.querySelector('[data-id="pluginsConstructor"]')) {
        const builderTile = document.createElement('div');
        builderTile.className = 'qm-tile qm-plugin-injected';
        builderTile.dataset.id = 'pluginsConstructor';
        const cnt = pluginRecords.length;
        builderTile.innerHTML = `
          <span class="qm-tile-icon">🧩</span>
          <span class="qm-tile-title">ИИ-модули</span>
          <span class="qm-tile-sub">${cnt ? `Плагинов: ${cnt}` : 'Конструктор промптов'}</span>
        `;
        builderTile.onclick = () => {
          if (WM.quickMenu && typeof WM.quickMenu.close === 'function') {
            WM.quickMenu.close(false);
          } else {
            const ov = $('quick-menu-overlay');
            if (ov) {
              ov.classList.remove('open');
              ov.hidden = true;
            }
          }
          openModal(cnt ? 'list' : 'builder');
        };
        const addBtn = grid.querySelector('.qm-tile-add');
        if (addBtn) grid.insertBefore(builderTile, addBtn);
        else grid.appendChild(builderTile);
      }

      if (!isLocked) {
        const chk = $('plg-chk-qm-btn');
        if (chk) {
          chk.checked = nativeManaged
            ? !!WM.ui.getQuickMenuConfig().items.pluginsConstructor
            : showQmBuilderBtn;
        }
      }
    } finally {
      // Сбрасываем накопленные собственные мутации ДО снятия флага, чтобы MutationObserver не вызывал сам себя
      if (quickMenuObserver) {
        try { quickMenuObserver.takeRecords(); } catch (e) {}
      }
      isSyncingQuickMenu = false;
    }
  }

  function installQuickMenuObserver() {
    const grid = $('quick-menu-items');
    if (!grid || grid._plgObserved) return;
    grid._plgObserved = true;
    quickMenuObserver = new MutationObserver((mutations) => {
      if (isSyncingQuickMenu) return;
      const hasExternalChange = mutations.some(m =>
        Array.from(m.addedNodes).some(n => !isPluginInjectedNode(n)) ||
        Array.from(m.removedNodes).some(n => !isPluginInjectedNode(n))
      );
      if (hasExternalChange) syncQuickMenuDom();
    });
    quickMenuObserver.observe(grid, { childList: true });
    syncQuickMenuDom();
  }


  function updateSettingsSpoilerBadge() {
    const badge = $('plg-settings-count-badge');
    if (badge) badge.textContent = String(pluginRecords.length);
  }

  function injectIntoSettingsModal() {
    const modal = $('modal');
    if (!modal || $('spoiler-plugins-constructor')) return;
    const scrollWrap = modal.querySelector('.modal-content-scroll');
    if (!scrollWrap) return;

    const details = document.createElement('details');
    details.className = 'spoiler';
    details.id = 'spoiler-plugins-constructor';
    details.innerHTML = `
      <summary class="spoiler-title">
        <span>🧩 Конструктор модулей (ИИ-плагины)</span>
        <span id="plg-settings-count-badge" class="wm-plg-badge-count">${pluginRecords.length}</span>
        <span class="chevron">▼</span>
      </summary>
      <div class="spoiler-body">
        <div class="guide-tip-box" style="margin-top:0; margin-bottom:10px;">
          <div class="guide-tip-title">🤖 Создание модулей с помощью нейросети</div>
          <p style="margin:0; font-size:11.5px; line-height:1.4;">
            Выберите нужные данные карты (рельеф, лес, вода, погода, OSM), получите точный промпт для ИИ и подключите сгенерированный код без перезапуска приложения.
          </p>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="button" id="btn-settings-open-plugins" class="btn btn-primary" style="flex:1; font-size:12px;">🧩 Открыть менеджер</button>
          <button type="button" id="btn-settings-open-builder" class="btn btn-secondary" style="flex:1; font-size:12px;">🪄 Создать промпт</button>
        </div>
      </div>
    `;

    const anchor = $('spoiler-cache-management') || scrollWrap.lastElementChild;
    if (anchor) scrollWrap.insertBefore(details, anchor);
    else scrollWrap.appendChild(details);

    details.querySelector('#btn-settings-open-plugins').onclick = () => {
      modal.classList.remove('open');
      openModal('list');
    };
    details.querySelector('#btn-settings-open-builder').onclick = () => {
      modal.classList.remove('open');
      openModal('builder');
    };
  }

  function handleBack() {
    // Если поверх плагина открыт ColorPicker, лайтбокс или окно диагностики — закрываем сперва их штатным обработчиком
    const topSelectors = [
      '#modal-color-picker.open',
      '#wm-ea-modal.open',
      '.ea-sel-hud',
      '#lightbox:not([hidden])',
      '#modal-photo-editor:not([hidden])',
      '#modal-photo-source.open',
      '#modal-photo-webcam.open',
      '#wm-puppet-warp-overlay.open',
      '#modal-soil-diagnosis.open',
      '#modal-water-diagnosis.open',
      '#modal-place-insight.open',
      '#modal-inat-details.open',
      '#modal-inat-list.open',
      '#modal-inat-suggest.open',
      '#modal-inat-cluster.open',
      '#modal-inat-quick.open',
      '#modal-wm-login.open',
      '#modal-wm-place-editor.open',
      '#modal-wm-write-log.open',
      '#modal-welcome-profiles.open',
      '#modal-objects-list.open',
      '#modal-poly-manager.open',
      '#modal-vector-overlays.open',
      '#modal-custom-tile-editor.open',
      '#modal-custom-tile-maps.open',
      '#modal-pmtiles-url-manager.open',
      '#modal-search.open',
      '#modal.open',
      '#modal-quick-menu-add.open',
      '#quick-menu-overlay.open',
      '#quick-menu-overlay:not([hidden])',
      '#quick-pie-overlay:not([hidden])',
      '#map-context-menu:not([hidden])',
      '#squad-window:not([hidden])',
      '#wmvs-panel:not([hidden])'
    ];
    if (
      (WM.offlineArea && WM.offlineArea.isOpen && WM.offlineArea.isOpen()) ||
      (WM.photoEditor && WM.photoEditor.isOpen && WM.photoEditor.isOpen()) ||
      (WM.demQuickPanel && WM.demQuickPanel.isOpen && WM.demQuickPanel.isOpen()) ||
      (WM.demRelief && WM.demRelief.isHudOpen && WM.demRelief.isHudOpen()) ||
      (WM.slice3d && WM.slice3d.isOpen && WM.slice3d.isOpen()) ||
      (WM.peakView && WM.peakView.isOpen && WM.peakView.isOpen() && !WM.peakView.isMinimized())
    ) {
      return false;
    }
    if (topSelectors.some(sel => document.querySelector(sel))) {
      return false;
    }
    if (typeof activePickCancel === 'function') {
      activePickCancel(false);
      return true;
    }
    const modal = $('modal-plugins');
    if (modal && modal.classList.contains('open')) {
      closeModal(false);
      return true;
    }
    if (openUiModals.length > 0) {
      const topModal = openUiModals[openUiModals.length - 1];
      topModal.close(false);
      return true;
    }
    if (openUiPanels.length > 0) {
      const topPanel = openUiPanels[openUiPanels.length - 1];
      topPanel.close();
      return true;
    }
    return false;
  }


  function hookRebuildLayersControl() {
    if (typeof WM.rebuildBaseLayersControl === 'function' && !WM.rebuildBaseLayersControl._plgWrapped) {
      const orig = WM.rebuildBaseLayersControl;
      const wrapped = function (...args) {
        const res = orig.apply(this, args);
        const isPluginsHidden = !!(WM.getLayersPanelVis && WM.getLayersPanelVis().plugins === false);
        if (!isPluginsHidden && WM.layersControl && typeof WM.layersControl.addOverlay === 'function') {
          const existing = Array.isArray(WM.layersControl._layers) ? WM.layersControl._layers : [];
          for (const [layer, meta] of registeredOverlays.entries()) {
            if (!existing.some(e => e.layer === layer)) {
              try { WM.layersControl.addOverlay(layer, meta.name); } catch (e) {}
            }
          }
        }
        return res;
      };
      wrapped._plgWrapped = true;
      WM.rebuildBaseLayersControl = wrapped;
    }
  }

  // =========================================================================
  // ИНИЦИАЛИЗАЦИЯ И ПУБЛИЧНЫЙ API
  // =========================================================================
  async function init(mapInstance) {
    if (inited) {
      if (mapInstance) mapRef = mapInstance;
      return;
    }
    mapRef = mapInstance || WM.map || null;
    if (!mapRef) return;
    inited = true;

    ensureStyles();
    ensureModalDOM();
    injectIntoSettingsModal();
    installQuickMenuObserver();
    hookRebuildLayersControl();

    addPluginLog('info', 'system', 'boot', 'Инициализация системы плагинов…');

    const loadedFromDb = await dbGetAll();
    if (!recordsLoaded || pluginRecords.length === 0) {
      pluginRecords = loadedFromDb;
    } else {
      const byId = new Map(loadedFromDb.map(r => [r.id, r]));
      pluginRecords.forEach(r => byId.set(r.id, r));
      pluginRecords = Array.from(byId.values());
    }
    recordsLoaded = true;
    addPluginLog('info', 'system', 'boot', `Загружено модулей из хранилища: ${pluginRecords.length}`);

    const stuckWatchdog = readPluginWatchdog();
    if (stuckWatchdog) {
      clearPluginWatchdogNow();
      const offender = pluginRecords.find(p => p && p.id === stuckWatchdog.id);
      if (offender) {
        offender.enabled = false;
        offender.lastError = 'Автоотключён после зависания или аварийной перезагрузки при запуске';
        offender.updatedAt = Date.now();
        await dbPut(offender);
        addPluginLog('warn', offender.id, 'watchdog', offender.lastError);
        showToast(`🛡️ Плагин «${offender.name}» вызвал зависание и был отключён`, 4500);
      }
    }

    updateSettingsSpoilerBadge();
    renderPluginsListUI();
    renderLogsUI();

    if (isSafeMode) {
      addPluginLog('warn', 'system', 'boot', 'Безопасный режим (?safe=1): автозапуск пропущен');
      showToast('🛡️ Безопасный режим (?safe=1): плагины не запущены', 3000);
      return;
    }

    for (const rec of pluginRecords) {
      if (rec && rec.enabled) {
        try {
          await activatePlugin(rec);
        } catch (err) {
          addPluginLog('err', rec.id || 'system', 'boot', err && err.message ? err.message : String(err));
        }
      }
    }
  }

  WM.plugins = {
    _loaded: true,
    init,
    define(spec) {
      if (typeof defineCaptureCb === 'function') {
        defineCaptureCb(spec);
      }
      return spec;
    },
    register(spec) {
      return this.define(spec);
    },
    isPickingPoint: () => typeof activePickResolve === 'function',
    wasPickJustResolved: () => (Date.now() - lastPickResolvedAt) < 500,
    resolvePickPoint: (latlng) => { if (typeof activePickResolve === 'function') activePickResolve(latlng); },
    open: (tab = 'list') => openModal(tab),
    openBuilder: () => openModal('builder'),
    openManager: () => openModal('list'),
    openImport: () => openModal('import'),
    close: () => closeModal(true),
    isOpen: () => !!($('modal-plugins')?.classList.contains('open')),
    handleBack,
    validateCode: validatePluginCode,
    installFromCode,
    enable: enablePlugin,
    disable: disablePlugin,
    remove: removePlugin,
    getAll: () => pluginRecords.map(p => ({ ...p, running: activeRuntime.has(p.id) })),
    getQuickMenuItems: () => Array.from(registeredMenuActions.values()),
    isPluginOverlay: (layer) => !!(layer && registeredOverlays.has(layer)),
    isPluginOverlayName: (name) => {
      if (!name) return false;
      const clean = String(name).trim();
      for (const meta of registeredOverlays.values()) {
        if (meta && String(meta.name).trim() === clean) return true;
      }
      return false;
    },
    getOverlayLayersMap: () => {
      const out = {};
      for (const [layer, meta] of registeredOverlays.entries()) {
        out[meta.name] = layer;
      }
      return out;
    },
    getExportableLayers: () => {
      const m = getMap();
      if (!m) return [];
      const vis = WM.getLayersPanelVis ? WM.getLayersPanelVis() : {};
      if (vis.plugins === false) return [];
      const out = [];
      for (const [layer, meta] of registeredExportLayers.entries()) {
        if (!layer || !m.hasLayer(layer)) continue;
        const paneName = (layer.options && layer.options.pane) || 'overlayPane';
        const paneEl = m.getPane(paneName);
        const zRaw = paneEl && paneEl.style && paneEl.style.zIndex ? parseInt(paneEl.style.zIndex, 10) : NaN;
        const zIndex = Number.isFinite(zRaw) ? zRaw : (paneName === 'tilePane' ? 200 : 400);
        out.push({ ...meta, layer, pane: paneName, zIndex });
      }
      out.sort((a, b) => (a.zIndex - b.zIndex) || (a.order - b.order));
      return out;
    }
  };
  WM.registerPlugin = (spec) => WM.plugins.define(spec);

  function autoBoot() {
    ensureStyles();
    injectIntoSettingsModal();
    installQuickMenuObserver();
    hookRebuildLayersControl();

    if (WM._appReady && WM.map && !inited) {
      init(WM.map);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoBoot);
  } else {
    autoBoot();
  }
})();
