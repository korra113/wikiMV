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
      id: 'private_coffee',
      name: 'Private.coffee',
      url: 'https://overpass.private.coffee/api/interpreter',
      basePenaltyMs: 0
    },
    {
      id: 'vk_maps',
      name: 'VK Maps',
      url: 'https://maps.vk.com/osm/tools/overpass/api/interpreter',
      basePenaltyMs: 40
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

  function rankOverpassEndpoints(customList = null) {
    const list = Array.isArray(customList) && customList.length
      ? customList.map((u, i) => typeof u === 'string'
          ? { id: `custom_${i}`, name: u, url: u, basePenaltyMs: i * 50 }
          : u)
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

    // По умолчанию Postpass приоритетен всегда, когда передан postpassSql (отключается только preferPostpass: false)
    const preferPostpass = opts.preferPostpass !== false;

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
          if (resp.status === 400 && /parse error|static error|syntax/i.test(detail)) {
            err._overpassFatal = true;
          }
          throw err;
        }
        const trimmed = text.trim();
        if (!trimmed || trimmed.startsWith('<')) {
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
          m.on('click', onMapClick);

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
        const overlayName = opts.overlayName || (opts.inLayersControl ? `${record.icon || '🧩'} ${pluginName}` : null);
        if (!overlayName || !layer) return;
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
        return layer;
      }
    };

    // --- 3. Рельеф DEM ---
    const demApi = {
      isAvailable: () => !!(WM.demRelief && typeof WM.demRelief.getElevation === 'function'),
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
        let b;
        if (target && typeof target.lat === 'number' && typeof target.lng === 'number') {
          const rM = Math.max(200, target.radiusM || 2000);
          const cosLat = Math.max(0.05, Math.cos((target.lat * Math.PI) / 180));
          const dLat = rM / 111195.0;
          const dLng = rM / (111195.0 * cosLat);
          b = {
            north: Math.min(85, target.lat + dLat),
            south: Math.max(-85, target.lat - dLat),
            east: target.lng + dLng,
            west: target.lng - dLng
          };
        } else if (target && target.north !== undefined) {
          b = target;
        } else {
          const mb = m.getBounds();
          b = { north: mb.getNorth(), south: mb.getSouth(), east: mb.getEast(), west: mb.getWest() };
        }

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
      async getFloodForecast(lat, lng) {
        if (!WM.water || typeof WM.water.fetchGloFas !== 'function') return null;
        return await WM.water.fetchGloFas(lat, lng, signal);
      },
      async getHydroWeather(lat, lng) {
        if (!WM.water || typeof WM.water.fetchWeather !== 'function') return null;
        return await WM.water.fetchWeather(lat, lng, signal);
      },
      async getOsmHydro(lat, lng) {
        if (!WM.water || typeof WM.water.fetchOsm !== 'function') return null;
        return await WM.water.fetchOsm(lat, lng, signal);
      },
      analyze(ctx) {
        if (!WM.water || typeof WM.water.analyze !== 'function') return null;
        return WM.water.analyze(ctx);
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
        const b = bounds || mapApi.getBounds();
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
      getHeightAt(lat, lng) {
        return (WM.canopy && typeof WM.canopy.getHeightAt === 'function')
          ? (WM.canopy.getHeightAt(lat, lng) || 0)
          : 0;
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
      async sampleVegetationAt(lat, lng) {
        if (!WM.canopy || typeof WM.canopy.sampleVegetationAt !== 'function') return null;
        return await WM.canopy.sampleVegetationAt(lat, lng, signal);
      }
    };

    // --- 6. OSM (Дороги, реки, здания, Overpass) ---
    const osmApi = {
      async fetchMvtTile(z, x, y) {
        if (!WM.vectorRoads || typeof WM.vectorRoads.fetchMvtTile !== 'function') return null;
        return await WM.vectorRoads.fetchMvtTile({ z, x, y });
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
            ['wm_to_wx_cache_v1', 'wm_audibility_wx_cache_v1', 'wm_viewshed_wx_cache_v1'].forEach(lsKey => {
              try { checkMap(Object.entries(JSON.parse(localStorage.getItem(lsKey) || '{}'))); } catch (e) {}
            });
          }
          return best;
        };

        try {
          if (WM.weather && typeof WM.weather.getWeatherData === 'function') {
            return await WM.weather.getWeatherData(lat, lng, signal);
          }
          const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&hourly=temperature_2m,relative_humidity_2m,pressure_msl,precipitation,weather_code,wind_speed_10m,wind_direction_10m,cloud_cover,snow_depth&wind_speed_unit=ms&timezone=auto`;
          return await netApi.fetchJson(url, { timeoutMs: 5000, corsFallback: true });
        } catch (err) {
          if (signal.aborted) throw err;
          const cached = findCachedWx();
          if (cached) return cached;
          throw err;
        }
      }
    };

    const astroApi = {
      getSunPosition(date, lat, lng) {
        if (!window.SunCalc) return null;
        const p = SunCalc.getPosition(date || new Date(), lat, lng);
        return {
          azimuthDeg: ((((p.azimuth * 180) / Math.PI) + 180) % 360 + 360) % 360,
          altitudeDeg: (p.altitude * 180) / Math.PI
        };
      },
      getSunTimes(date, lat, lng) {
        return window.SunCalc ? SunCalc.getTimes(date || new Date(), lat, lng) : null;
      },
      getMoonPosition(date, lat, lng) {
        if (!window.SunCalc) return null;
        const p = SunCalc.getMoonPosition(date || new Date(), lat, lng);
        return {
          azimuthDeg: ((((p.azimuth * 180) / Math.PI) + 180) % 360 + 360) % 360,
          altitudeDeg: (p.altitude * 180) / Math.PI,
          distanceKm: p.distance
        };
      },
      getMoonIllumination(date) {
        return window.SunCalc ? SunCalc.getMoonIllumination(date || new Date()) : null;
      },
      getLighting(lat, lng) {
        return (WM.demRelief && WM.demRelief.getLighting) ? WM.demRelief.getLighting(lat, lng) : null;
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
      isWikimapiaDisabled: () => !!(WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()),
      getMeasureTracks: () => (WM.measure && typeof WM.measure.exportData === 'function') ? WM.measure.exportData() : [],
      addMeasureTrack(opts) {
        if (!WM.measure || !opts || !Array.isArray(opts.points) || opts.points.length < 2) return null;
        const existing = (WM.measure.exportData ? WM.measure.exportData() : []) || [];
        const pts = opts.points
          .map(p => Array.isArray(p) ? { lat: Number(p[0]), lng: Number(p[1]) } : { lat: Number(p.lat), lng: Number(p.lng) })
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
          const toLngLat = (p) => Array.isArray(p) ? [p[1], p[0]] : [p.lng, p.lat];
          const ring = opts.points.map(toLngLat);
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
      getWikimapiaObjects(bounds) {
        if (!WM.cache) return [];
        if (bounds && typeof WM.cache.queryBBox === 'function') {
          const isLb = typeof bounds.getWest === 'function';
          return WM.cache.queryBBox({
            w: isLb ? bounds.getWest() : bounds.west,
            s: isLb ? bounds.getSouth() : bounds.south,
            e: isLb ? bounds.getEast() : bounds.east,
            n: isLb ? bounds.getNorth() : bounds.north
          });
        }
        return (WM.view && typeof WM.view.shownObjects === 'function') ? WM.view.shownObjects() : [];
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
      downloadFile(filename, data, mimeType = 'application/octet-stream') {
        const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename || 'export.txt';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          try { document.body.removeChild(a); } catch (e) {}
          URL.revokeObjectURL(url);
        }, 2000);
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
        const doFetch = async (targetUrl) => {
          const ctl = new AbortController();
          const onExt = () => ctl.abort();
          signal.addEventListener('abort', onExt, { once: true });
          const tm = setTimeout(() => ctl.abort(), timeoutMs);
          try {
            const resp = await fetch(targetUrl, {
              method: opts.method || 'GET',
              headers: opts.headers,
              body: opts.body,
              signal: ctl.signal
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            return await resp.text();
          } finally {
            clearTimeout(tm);
            signal.removeEventListener('abort', onExt);
          }
        };

        try {
          return await doFetch(url);
        } catch (err) {
          if (signal.aborted || !opts.corsFallback) throw err;
          return await Promise.any([
            doFetch('https://allorigins.hexlet.app/raw?url=' + encodeURIComponent(url)),
            doFetch('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url))
          ]);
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
      tilesFor: (bounds, z, max = 32) => (WM.geo && WM.geo.tilesFor) ? WM.geo.tilesFor(bounds, z, max) : []
    };

    const inatApi = {
      isAvailable: () => !!WM.inat,
      isEnabled: () => !!(WM.inat && WM.inat.getConfig && WM.inat.getConfig().enabled),
      getConfig: () => (WM.inat && WM.inat.getConfig) ? { ...WM.inat.getConfig() } : null,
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
        if (WM.inat && typeof WM.inat.applyFilterToMap === 'function') WM.inat.applyFilterToMap(query, taxon);
      },
      clearMapFilter() {
        if (WM.inat && typeof WM.inat.clearMapFilter === 'function') WM.inat.clearMapFilter();
      },
      showRange(taxon, type = 'geomodel') {
        if (WM.inat && typeof WM.inat.showGeomodelForTaxon === 'function') WM.inat.showGeomodelForTaxon(taxon, type);
      },
      clearRange() {
        if (WM.inat && typeof WM.inat.clearGeomodel === 'function') WM.inat.clearGeomodel();
      },
      openCard(obs) {
        if (WM.inat && typeof WM.inat.openObservationCard === 'function') WM.inat.openObservationCard(obs);
      }
    };

    // --- 15. Открытость неба (SVF) и акустика ---
    const svfApi = {
      isAvailable: () => !!(WM.skyViewFactor && typeof WM.skyViewFactor.probe === 'function'),
      probe(lat, lng) {
        if (!WM.skyViewFactor || typeof WM.skyViewFactor.probe !== 'function') return null;
        return WM.skyViewFactor.probe({ lat, lng });
      }
    };

    const audibilityApi = {
      isAvailable: () => !!WM.audibility,
      isActive: () => !!(WM.audibility && WM.audibility.isActive && WM.audibility.isActive()),
      probe(lat, lng) {
        if (!WM.audibility || !WM.audibility.isActive || !WM.audibility.isActive()) return null;
        return WM.audibility.probe({ lat, lng });
      },
      getEnvironment() {
        return (WM.audibility && WM.audibility.getEnvironment) ? WM.audibility.getEnvironment() : null;
      }
    };

    // --- 16. Кадастр НСПД ---
    const cadastreApi = {
      isAvailable: () => !!(WM.cadastre && (!WM.cadastre.isEnabled || WM.cadastre.isEnabled())),
      async search(query, thematicId = '1') {
        if (!WM.cadastre || typeof WM.cadastre.search !== 'function') return [];
        return await WM.cadastre.search(query, thematicId);
      },
      inspectAt(lat, lng) {
        if (WM.cadastre && typeof WM.cadastre.inspectAt === 'function') WM.cadastre.inspectAt({ lat, lng });
      },
      async intersectPolygon(polygonOrGeoJson, categoryIds = null, label = 'Плагин полигон') {
        if (!WM.cadastre || typeof WM.cadastre.intersectPolygon !== 'function') return [];
        return await WM.cadastre.intersectPolygon(polygonOrGeoJson, categoryIds, label);
      },
      getCatalog: () => (WM.cadastre && WM.cadastre.getCatalog) ? WM.cadastre.getCatalog() : [],
      getActiveLayers: () => (WM.cadastre && WM.cadastre.getActiveLayers) ? WM.cadastre.getActiveLayers() : [],
      exportKmz: (items, fileName, docTitle) => (WM.cadastre && WM.cadastre.exportKmz)
        ? WM.cadastre.exportKmz(items, fileName, docTitle) : false
    };

    return {
      id: pluginId,
      name: pluginName,
      L: window.L,
      map: mapApi,
      layers: layersApi,
      soil: soilApi,
      svf: svfApi,
      audibility: audibilityApi,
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
    const fenceRe = /```(?:javascript|js|mjs|ts)?\s*\n?([\s\S]*?)```/gi;
    let m;
    while ((m = fenceRe.exec(text)) !== null) {
      if (m[1] && m[1].trim()) blocks.push(m[1].trim());
    }
    if (blocks.length > 0) {
      const preferred = blocks.find(b => /WM\.plugins\.define|WM\.registerPlugin/.test(b));
      if (preferred) return preferred;
      return blocks.sort((a, b) => b.length - a.length)[0];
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
      addPluginLog('err', 'validate', 'syntax', `${err.name}: ${err.message}`);
      return { ok: false, error: `Синтаксическая ошибка (${err.name}): ${err.message}`, code };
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
      task: 'Построй карту солнечной экспозиции и угла падения солнечных лучей на рельеф на выбранную дату/час из HUD (используя SunCalc и getSlopeAspect). Подсвети тёплые освещённые склоны янтарным цветом и оцени суммарную инсоляцию в выбранной точке.',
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
- \`sdk.layers.createLayerGroup(opts?)\` -> \`L.LayerGroup\`, уже добавленная на карту.
- \`sdk.layers.createCanvasGrid(renderFn, { minZoom?, maxZoom?, maxNativeZoom?, opacity?, pane?, overlayName?, inLayersControl?, autoAdd? })\` -> удобный растровый \`L.GridLayer\`. Для фоновых тепловых слоёв создавай панель ниже подписей: \`const pane = sdk.map.createPane('heat', 315)\`. В \`renderFn(ctx, coords, info)\` передаётся \`ctx\` (2D-контекст размером \`info.size\`×\`info.size\`, обычно 256×256), \`info = { size, nw, se, center, bounds, signal }\`. Поддерживает \`async\`.`,

    dem: `### \`sdk.dem\` (Высоты рельефа DEM, уклон, профиль)
- \`sdk.dem.isAvailable()\` -> \`boolean\`.
- \`sdk.dem.getElevation(lat, lng)\` -> \`number | null\` (высота в метрах синхронно из кэша; может вернуть \`null\`, если тайлы ещё не загружены!).
- \`await sdk.dem.ensureArea(boundsOrTarget, { zoom?, maxTiles?, padded?, onProgress? })\` -> предзагрузка DEM-тайлов для области \`{ north, south, east, west }\` или круга \`{ lat, lng, radiusM }\`. Возвращает \`{ loaded, failed, zoom, total }\`.
- \`sdk.dem.getSlopeAspect(lat, lng, stepMeters = 25)\` -> \`{ elev, slopeDeg, slopePct, aspectDeg } | null\` (уклон и направление склона вниз от Севера 0..360°).
- \`sdk.dem.sampleProfile(points, { maxSamples? })\` -> профиль высот по массиву \`[{ lat, lng }, ...]\`: \`{ samples, totalHoriz, total3d, ascent, descent, minElev, maxElev, hasData }\`.
- \`sdk.dem.getStats()\` -> \`{ minH, maxH, span }\` по видимому экрану.`,

    canopy: `### \`sdk.canopy\` (Лес и высота крон 1м + породы)
- \`sdk.canopy.getHeightAt(lat, lng)\` -> \`number\` (высота крон в метрах синхронно из кэша; 0 если леса нет или тайл не загружен).
- \`await sdk.canopy.loadArea(lat, lng, radiusM, zoom = 13, { onProgress? })\` -> загружает тайлы высот деревьев вокруг точки; возвращает \`{ total, downloaded, cached, failed }\`.
- \`sdk.canopy.sampleVegetationAt(lat, lng)\` -> \`{ glc, canopy }\` (класс покрова GLC_FCS30D и локальная сомкнутость/высота).`,

    water: `### \`sdk.water\` (Вода ESA 10m + паводки GloFAS и гидрология OSM)
- \`sdk.water.getWaterAtSync(lat, lng)\` -> \`1\` (вода), \`0\` (суша) или \`null\` (тайл не загружен).
- \`await sdk.water.ensureArea(bounds?, zoom?)\` -> предзагрузка водной маски для области.
- \`await sdk.water.fetchTile(z, x, y)\` -> \`Uint8Array(65536) | null\` (256×256; значения \`> 127\` — вода).
- \`await sdk.water.getFloodForecast(lat, lng)\` -> прогноз стока рек Copernicus GloFAS (\`cur\`, \`median\`, \`p75\`, \`p90\`, \`level\`, \`trend\`, \`daily7\`).
- \`await sdk.water.getHydroWeather(lat, lng)\` -> 5-слойная влажность почвы (\`m0_1\`..\`m27_81\`), снег, промерзание, осадки (\`rain24\`, \`rain72\`, \`rain7\`, \`fc72\`, \`api\`).
- \`await sdk.water.getOsmHydro(lat, lng)\` -> реки, ручьи, болота, родники OSM вокруг точки (\`inside\`, \`nearest\`, \`items\`).
- \`sdk.water.analyze({ flood, osm, wx, terrain, soil })\` -> оценка риска затопления/заболоченности (\`risk\`, \`v: { title, walk, car, gear }\`).
- \`sdk.water.openDiagnosis(lat, lng)\` / \`sdk.water.openPlaceInsight(lat, lng)\` -> открыть окно гидродиагностики или экспресс-разведки точки.`,

    osm: `### \`sdk.osm\` (OSM через Postpass SQL [ПРИОРИТЕТ], дороги, здания, геокодер)
- **ОСНОВНОЙ СПОСОБ ЗАПРОСОВ К OSM — \`await sdk.osm.postpass(sql, { geojson?: true|false, timeoutMs? })\`** (сервер PostGIS \`postpass.geofabrik.de\`, быстрый и стабильный).
  - **Таблицы/вьюхи** (SRID 4326): \`postpass_point\` (точки, \`osm_type='N'\`), \`postpass_line\` (линии, \`length_m\`), \`postpass_polygon\` (полигоны, \`area_m2\`), а также объединённые вьюхи \`postpass_pointpolygon\`, \`postpass_pointline\`, \`postpass_linepolygon\`, \`postpass_pointlinepolygon\`.
  - **Колонки:** \`osm_type\`, \`osm_id\`, \`tags\` (\`jsonb\`), \`geom\` (\`geometry\`, 4326).
  - **Правила SQL для Postpass:**
    1. Обязательно выбирай \`geom\` (НЕ оборачивай в \`ST_AsGeoJSON\`) — Postpass сам возвращает GeoJSON \`FeatureCollection\` (\`data.features\`, где \`f.geometry\` и \`f.properties.tags\`). Если нужны только агрегаты/подсчёт без геометрии — передай \`{ geojson: false }\`, тогда вернётся \`{ result: [...] }\`.
    2. Пространственный фильтр по экрану пиши через \`&& ST_MakeEnvelope(\${b.west}, \${b.south}, \${b.east}, \${b.north}, 4326)\` (порядок: **west, south, east, north** — иначе не сработает индекс!). Для радиуса вокруг точки: \`geom && ST_Expand(ST_SetSRID(ST_MakePoint(lng, lat), 4326), 0.05) AND ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography, radiusM)\` (в \`ST_MakePoint\` сначала **lng**, потом **lat**!).
    3. Теги фильтруй через \`jsonb\`: \`tags->>'natural' = 'spring'\`, \`tags ? 'name'\`, \`tags->>'amenity' IN ('cafe','restaurant')\`. Всегда ставь \`LIMIT 500\` (или разумный лимит).
  - **Пример:**
    \`const fc = await sdk.osm.postpass(\\\`SELECT osm_id, osm_type, tags, geom FROM postpass_pointpolygon WHERE tags->>'amenity' = 'drinking_water' AND geom && ST_MakeEnvelope(\${b.west}, \${b.south}, \${b.east}, \${b.north}, 4326) LIMIT 300\\\`);\` -> вернёт GeoJSON \`{ type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties: { osm_id, osm_type, tags } }] }\`.
- \`await sdk.osm.overpass(overpassQL, { timeoutMs?, postpassSql?, preferPostpass? })\` -> **резервный** запрос к Overpass API (публичные зеркала часто перегружены!). По умолчанию при передаче \`postpassSql\` сначала выполняется Postpass, и только при его сбое — Overpass (учитывай разницу формата: \`data.features\` у Postpass vs \`data.elements\` у Overpass).
- \`await sdk.osm.fetchMvtTile(z, x, y)\` -> векторный тайл OpenFreeMap (если модуль дорог активен).
- \`sdk.osm.getRoadSegments(z, tx, ty, onReady?)\` / \`sdk.osm.getRiverData(z, tx, ty, onReady?)\`.
- \`await sdk.osm.loadBuildingsArea(lat, lng, radiusM)\` -> предзагрузка контуров и высот зданий OSM вокруг точки.
- \`sdk.osm.getBuildingHeightAt(lat, lng, defaultH = 7.0)\` -> высота здания в точке (метры синхронно из загруженного кэша или \`0\`, если здания нет).
- \`await sdk.osm.probeOverpass(force?)\` / \`sdk.osm.getOverpassStatus()\` -> проверка пинга и статуса зеркал Overpass.
- \`await sdk.osm.geocode(query, lat?, lng?)\` -> поиск адресов и топонимов через Photon/Nominatim (\`[{ title, subtitle, lat, lon }]\`).`,


    weather: `### \`sdk.weather\` (Прогноз погоды Open-Meteo + офлайн-кэш)
- \`await sdk.weather.get(lat, lng)\` -> JSON Open-Meteo с \`hourly\`: \`time\`, \`temperature_2m\`, \`precipitation\`, \`weather_code\`, \`wind_speed_10m\`, \`wind_direction_10m\`, \`cloud_cover\`, \`snow_depth\`, \`relative_humidity_2m\`, \`pressure_msl\` и др. (в офлайне пытается вернуть ближайший кэш).`,

    astro: `### \`sdk.astro\` (Астрономия: Солнце, Луна, освещение)
- \`sdk.astro.getSunPosition(date, lat, lng)\` -> \`{ azimuthDeg, altitudeDeg }\` (азимут строго \`0..360°\`).
- \`sdk.astro.getSunTimes(date, lat, lng)\` -> \`{ sunrise, sunset, solarNoon, dawn, dusk, ... }\`.
- \`sdk.astro.getMoonPosition(date, lat, lng)\` -> \`{ azimuthDeg, altitudeDeg, distanceKm }\`.
- \`sdk.astro.getMoonIllumination(date)\` -> \`{ fraction, phase, angle }\`.
- \`sdk.astro.getLighting(lat, lng)\` -> текущее освещение сцены 3D-рельефа.`,

    gps: `### \`sdk.gps\` и \`sdk.compass\` (Геопозиция, шагомер PDR, навигация и компас)
- \`sdk.gps.getPosition()\` -> \`{ lat, lng, accuracy, altitude, speed, heading, timestamp } | null\`.
- \`await sdk.gps.acquire()\` -> \`Promise<{ lat, lng }>\`.
- \`sdk.gps.navigateTo({ id?, title, lat, lng })\` -> включает линию ведения и счётчик расстояния/ETA к цели на карте.
- \`sdk.gps.clearNavigation()\` / \`sdk.gps.getNavigationTarget()\` / \`sdk.gps.isFollowActive()\` / \`sdk.gps.isSpoofed()\`.
- \`sdk.gps.isPdrActive()\` / \`sdk.gps.getPdrState()\` / \`sdk.gps.onPdrStep(d => ...)\` (шаг, азимут, счётчик, высота барометра).
- \`sdk.compass.getHeading()\` -> азимут устройства \`0..360\` или \`null\`; \`sdk.compass.getDeclination(lat, lng)\` -> магнитное склонение WMM2025 (°).
- \`await sdk.compass.start()\` -> запрашивает разрешение на датчики ориентации (важно для iOS/Safari) и запускает компас.`,

    soil: `### \`sdk.soil\` (Почвенные профили, биотоп и агрометео)
- \`sdk.soil.isAvailable()\` -> \`boolean\`.
- \`await sdk.soil.getAt(lat, lng)\` -> профиль почвы ISRIC SoilGrids (\`ph\`, \`sand\`, \`clay\`, \`silt\`, \`soc\`, \`nitrogen\`, \`cn\`, \`cec\`, \`cfvo\`, \`bdod\`, \`hydro\`); в офлайне ищет ближайшую точку кэша.
- \`await sdk.soil.getCached(lat, lng, maxDistM?)\` -> чтение только из офлайн-кэша.
- \`await sdk.soil.getLandCover(lat, lng)\` -> покров местности: \`wetland\`, \`forest\`, \`leaf\`, \`farm\`, \`grass\`, \`sand\`, \`urban\`, \`parkName\`, \`nearRoad\`, \`nearWaterway\`.
- \`await sdk.soil.getTerrain(lat, lng)\` -> рельеф в точке (\`elevationM\`, \`slopeDeg\`, \`aspectDeg\`, \`isDepression\`, \`isValleyBottom\`, \`isRidge\`, \`wetness\`).
- \`await sdk.soil.fetchAgro(lat, lng)\` -> агрометео (\`soilT0\`, \`soilT6\`, \`soilT18\`, \`m0\`, \`m39\`, \`rain3\`, \`rain7\`, \`rain14\`, \`waterBalance\`, \`dewLikely\`, \`tmin3\`).
- \`const moist = sdk.soil.assessMoisture(soil.hydro, agro)\` -> оценка влажности перед вызовом \`matchBiotopes(soil, terrain, moist, lat, lng, lc)\` и \`computeFungalIndex(soil, agro, terrain, moist, month, lc)\`.
- \`sdk.soil.whereToGo({ moist, agro, terrain, fungal, biotope, soil })\` / \`sdk.soil.openDiagnosis(lat, lng)\`.`,

    geo: `### \`sdk.geo\` (Парсер координат и геометрия полигонов)
- \`sdk.geo.parseCoordinates(textOrUrl)\` -> \`{ lat, lon, format, source, desc } | null\` (Google/Яндекс/OSM/Wikimapia, DMS/DDM/DD).
- \`sdk.geo.pointInPoly(lat, lng, points)\` -> \`boolean\` (поддерживает \`[{ lat, lng }]\` и \`[[lat, lng]]\`).
- \`sdk.geo.bboxOf(points)\` -> \`{ w, s, e, n }\`; \`sdk.geo.areaOf(points)\` -> площадь полигона в м²; \`sdk.geo.tilesFor(bounds, z, max?)\`; \`sdk.geo.tileBBox(x, y, z)\`.`,

    inat: `### \`sdk.inat\` (Флора, фауна, грибы и ареалы iNaturalist)
- \`sdk.inat.isAvailable()\` / \`sdk.inat.isEnabled()\` / \`sdk.inat.getConfig()\`.
- \`await sdk.inat.searchTaxa(query)\` -> автодополнение видов с русскими названиями.
- \`await sdk.inat.searchObservations(query, 'global' | 'screen', taxon?)\` -> \`{ results, total }\`.
- \`await sdk.inat.suggestAround(lat, lng, month?, iconic?)\` -> вероятные виды вокруг точки (\`Plantae\`, \`Fungi\`, \`Aves\`, \`Insecta\`, \`Mammalia\`, \`all\`).
- \`await sdk.inat.getSeasonality(taxonId)\` / \`await sdk.inat.getSimilarSpecies(taxonId)\`.
- \`sdk.inat.filterOnMap(query, taxon?)\` / \`sdk.inat.clearMapFilter()\` / \`sdk.inat.showRange(taxon, type?)\` / \`sdk.inat.clearRange()\` / \`sdk.inat.openCard(obs)\`.`,

    svf: `### \`sdk.svf\` (Анализ открытости неба — Sky View Factor)
- \`sdk.svf.isAvailable()\` -> \`boolean\`.
- \`sdk.svf.probe(lat, lng)\` -> синхронный расчёт открытости неба по загруженному DEM (и лесу/зданиям, если включены в настройках SVF): \`{ elev, svf, svfPct, svfTerrainPct, svfCosinePct, meanHorizonDeg, maxHorizonDeg, maxHorizonAz, minHorizonDeg, minHorizonAz, terrainClass, anglesDeg, horizonDeg }\` или \`{ missingDem: true }\`.`,

    audibility: `### \`sdk.audibility\` (Акустика и зона слышимости)
- \`sdk.audibility.isAvailable()\` / \`sdk.audibility.isActive()\` -> \`boolean\`.
- \`sdk.audibility.probe(lat, lng)\` -> оценка слышимости между текущим наблюдателем и точкой (если слой активен).
- \`sdk.audibility.getEnvironment()\` -> текущая погодная и акустическая сводка (\`tempC\`, \`rh\`, \`windSpeed\`, \`windFromDir\`, \`season\`, \`hasSnowCover\`, \`ambientDb\`, \`inversionStrength\`) или \`null\`.`,

    cadastre: `### \`sdk.cadastre\` (Кадастр РФ — НСПД Росреестр)
- \`sdk.cadastre.isAvailable()\` -> \`boolean\`.
- \`await sdk.cadastre.search(query, thematicId = '1')\` -> поиск по кадастровому номеру или адресу (\`'1'\` — ЗУ/ОКС, \`'2'\` — кварталы, \`'4'\` — границы, \`'5'\` — ЗОУИТ).
- \`sdk.cadastre.inspectAt(lat, lng)\` -> открывает карточку сведений НСПД по точке.
- \`await sdk.cadastre.intersectPolygon(pointsOrGeoJson, categoryIds?, label?)\` -> поиск всех пересекаемых кадастровых объектов и ЗОУИТ внутри полигона.
- \`sdk.cadastre.getCatalog()\` / \`sdk.cadastre.getActiveLayers()\` / \`sdk.cadastre.exportKmz(items, fileName, docTitle?)\`.`,

    userData: `### \`sdk.userData\` (Полигоны, метки, треки, линейка, Wikimapia)
- \`sdk.userData.getPolygons()\` -> массив полигонов пользователя (\`{ id, name, points: [{ lat, lng }], style, notes }\`).
- \`sdk.userData.getActivePolygon()\` -> текущий активный полигон или \`null\`.
- \`sdk.userData.createPolygon({ name, points, color?, notes? })\` -> создаёт новый полигон на карте.
- \`sdk.userData.registerPolygonAction({ id, icon, label, onClick(poly, ctx) })\` -> добавляет кнопку в карточку полигона (под 3D-анализом) и в инструмент полигонов.
- \`sdk.userData.getMarkers()\` -> метки пользователя.
- \`sdk.userData.getTracks()\` -> записанные GPS-треки; \`sdk.userData.getTrackerState()\` -> \`{ isRecording, isPaused }\`; \`zoomToTrack(id)\`, \`exportTrackGpx(id)\`.
- \`sdk.userData.getMeasureTracks()\` -> маршруты инструмента «Линейка»; \`sdk.userData.addMeasureTrack({ name, color?, points })\` -> безопасно добавить новый маршрут в линейку.
- \`sdk.userData.getWikimapiaObjects(bounds?)\` -> загруженные объекты Wikimapia в области.
- \`await sdk.userData.getWikimapiaDetail(id, lang = 'ru')\` -> подробная карточка объекта Wikimapia (описание, теги, комментарии, фото) из кэша или API.
- \`sdk.userData.isWikimapiaDisabled()\` -> \`boolean\`.`,

    net: `### \`sdk.net\` (Сетевые запросы)
- \`await sdk.net.fetchJson(url, { timeoutMs?, method?, headers?, body?, corsFallback? })\` -> автоматически отменяется при выключении плагина.
- \`await sdk.net.fetchText(url, opts?)\`.`,

    baseUiStorage: `### \`sdk.ui\`, \`sdk.storage\`, \`sdk.async\` (Интерфейс, память, потоки)
- \`sdk.ui.toast(text, ms?)\` -> всплывающее уведомление.
- \`sdk.ui.escapeHtml(str)\` -> экранирование HTML.
- \`sdk.ui.downloadFile(filename, data, mimeType?)\` -> скачивание файла (\`Blob\` или строки: GeoJSON, GPX, KML, CSV, PNG) с безопасной очисткой памяти.
- \`sdk.ui.injectStyle(cssText, idSuffix?)\` -> безопасная инъекция CSS (удаляется при \`destroy\`).
- \`sdk.ui.createPanel({ title, icon?, position?: 'bottom'|'top-left'|'top-right', width?, hidden?, onClose? })\` -> плавающее окно: \`.body\`, \`.show()\`, \`.hide()\`, \`.isOpen()\`, \`.setTitle(t)\`, \`.destroy()\`.
- \`sdk.ui.createModal({ title, icon?, large?, footer?, onClose? })\` -> модальное окно: \`.body\`, \`.footer\`, \`.open()\`, \`.close()\`, \`.setTitle(t)\`, \`.destroy()\`.
- \`sdk.ui.registerMenuButton({ id?, title, subtitle?, icon?, onClick })\` -> добавляет кнопку запуска модуля в Быстрое меню.
- \`sdk.storage.get(key, defaultVal)\`, \`sdk.storage.set(key, val)\`, \`sdk.storage.remove(key)\` (изолировано для этого плагина).
- \`sdk.async.signal\` (\`AbortSignal\`), \`sdk.async.setTimeout\`, \`sdk.async.setInterval\`, \`sdk.async.raf\`, \`await sdk.async.runSliced(count, i => { ... }, { budgetMs?, onProgress? })\` (для длинных вычислений без зависания UI).`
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
    if (p.outputs.includes('grid') || p.outputs.includes('vector') || p.outputs.includes('probe')) {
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
    ['map', 'dem', 'canopy', 'water', 'osm', 'geo', 'inat', 'weather', 'astro', 'gps', 'soil', 'svf', 'audibility', 'cadastre', 'userData', 'net'].forEach(k => {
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
        : 'Не используй внешнее хранилище.',
      '',
      '## СТРОГИЕ ПРАВИЛА КОНТРАКТА',
      '1. Верни ВЕСЬ ответ строго в виде ОДНОГО блока кода ```javascript ... ``` без HTML-тегов, без `import`/`export`, без сторонних CDN-библиотек и без посторонних пояснений вокруг кода.',
      '2. Код обязан вызывать `WM.plugins.define({ id, name, version, icon, description, entry, init(sdk) { ... }, destroy() { ... } })`.',
      '   - `id` — уникальный идентификатор в kebab-case латиницей (например, `my-plugin`).',
      '   - `entry` — одно из: `\'quickMenu\'`, `\'layer\'`, `\'auto\'`, `\'polygonAction\'`.',
      '3. НЕ обращайся напрямую к внутренностям `window.WM` — используй ТОЛЬКО переданный объект `sdk` и глобальный `L` (Leaflet).',
      '4. Асинхронность: `sdk.dem.getElevation(...)`, `sdk.dem.getSlopeAspect(...)`, `sdk.canopy.getHeightAt(...)` и `sdk.water.getWaterAtSync(...)` читают ТОЛЬКО из уже загруженного кэша и могут вернуть `null` или `0`. Перед расчётом по области обязательно предзагружай данные через `await sdk.dem.ensureArea(...)`, `await sdk.canopy.loadArea(...)`, `await sdk.water.ensureArea(...)`.',
      '5. Темы и CSS: ЗАПРЕЩЕНО жёстко задавать светлые/тёмные цвета фона и текста (`#fff`, `#000`). Используй CSS-переменные приложения (`var(--bg-primary)`, `var(--bg-secondary)`, `var(--text-main)`, `var(--text-muted)`, `var(--border)`, `var(--accent)`, `var(--danger)`) и готовые классы (`.btn`, `.btn-primary`, `.btn-secondary`, `.styled-input`, `.styled-select`, `.styled-range`, `.hint-text`). Все кастомные классы префиксируй через ID плагина (`.plg-<id>-...`) и добавляй стили через `sdk.ui.injectStyle(...)`.',
      '6. Производительность и очистка: длинные циклы разбивай через `await sdk.async.runSliced(...)`, проверяй `sdk.async.signal.aborted`, таймеры создавай через `sdk.async.setTimeout`/`setInterval`. В `destroy()` освобождай локальные ссылки.',
      ...(srcSet.has('osm') ? [
        '7. **Запросы к OSM (КРИТИЧНО):** для любых выборок объектов OpenStreetMap (POI, здания, дороги, реки, родники, границы) **ОБЯЗАТЕЛЬНО используй `await sdk.osm.postpass(sql)` (PostGIS -> GeoJSON)** вместо Overpass API! Публичные зеркала Overpass часто перегружены и недоступны. Используй `sdk.osm.overpass(...)` только как крайний резерв, либо передавай `sdk.osm.overpass(ql, { postpassSql: sql })` (тогда сначала отработает Postpass, а код должен уметь читать и `res.features` [GeoJSON], и `res.elements` [Overpass]).'
      ] : []),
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
      'Плагин — это один автономный JS-файл без HTML-тегов, `import`/`export` и сторонних CDN-библиотек. Он работает в браузере/WebView с объектом `L` (Leaflet) и изолированным `sdk` (прямой доступ к внутренностям `window.WM`, нативным Android API, файловой системе ОС, фоновым службам при выключенном экране и модификации встроенных WebGL-шейдеров ядра карты запрещён).',
      '',
      '### Доступные галочки в разделе «📊 Какие данные подключить в SDK»:',
      '- `🗺️ Карта и клики` — экземпляр `L.Map`, центр/зум/границы, `flyTo`/`panTo`, расстояния, кастомные панели (panes), события карты, интерактивный выбор точки (`pickPoint`), добавление слоёв и растрового `CanvasGrid`.',
      '- `🏔️ Высоты DEM и уклоны` — предзагрузка тайлов DEM (`ensureArea`), высота в точке, уклон и экспозиция (`getSlopeAspect`), профиль высот по маршруту (`sampleProfile`). Важно: синхронные чтения работают только после предзагрузки тайлов.',
      '- `🌲 Лес и кроны 1м` — загрузка тайлов высоты деревьев Meta 1м (`loadArea`), высота крон в точке (`getHeightAt`), класс покрова и сомкнутость (`sampleVegetationAt`).',
      '- `💧 Вода ESA и паводки GloFAS` — маска воды ESA 10м (`ensureArea`, `getWaterAtSync`, `fetchTile`), прогноз паводков GloFAS, 5-слойная влажность почвы, гидрообъекты OSM (реки/болота/родники), риск затопления.',
      '- `🛣️ Дороги / OSM (Postpass) / Геокодер` — SQL/PostGIS-запросы к базе OSM через приоритетный и стабильный Postpass (`postpass` — основной способ выборки любых объектов/POI/границ в GeoJSON), векторные тайлы дорог/рек, высоты и контуры зданий OSM (`loadBuildingsArea`, `getBuildingHeightAt`), резервный Overpass API (`overpass`), геокодинг адресов/топонимов (`geocode`).',
      '- `📐 Координаты и геометрия` — парсер координат из любых форматов/ссылок, проверка точки в полигоне, bbox, площадь, сетка тайлов.',
      '- `🍄 Флора/фауна (iNaturalist)` — поиск таксонов и наблюдений, вероятные виды вокруг точки по месяцу, сезонность, похожие виды, ареалы.',
      '- `🌦️ Погода Open-Meteo` — почасовой прогноз (температура, осадки, ветер/порывы, облака, снег, влажность, давление) с фоллбэком на кэш в офлайне.',
      '- `☀️ Солнце и Луна` — азимут/высота Солнца и Луны, восход/закат/сумерки, фаза Луны, освещение сцены 3D-рельефа.',
      '- `🛰️ GPS и компас` — текущая GPS-позиция, скорость/курс, ведение навигации к точке (`navigateTo`), шагомер PDR и события шагов, компас (`getHeading`) и магнитное склонение.',
      '- `🧪 Почва и биотоп` — SoilGrids (pH, песок/глина/ил, органика, азот), покров местности, агрометео, подбор биотопов и грибного индекса.',
      '- `🔭 Открытость неба (SVF)` — синхронный расчёт открытости горизонта Sky View Factor 360° по загруженному DEM/лесу/зданиям.',
      '- `🎧 Акустика (слышимость)` — оценка слышимости к точке и акустическая сводка среды (только когда слой слышимости включён пользователем).',
      '- `🏛️ Кадастр (НСПД)` — поиск по КН/адресу (ЗУ, ОКС, кварталы, ЗОУИТ), инспекция точки, пересечение с полигоном, экспорт в KMZ (только если раздел кадастра включён в настройках).',
      '- `⬠ Полигоны / метки / треки` — чтение/создание полигонов, меток и маршрутов линейки, чтение GPS-треков, загруженных объектов и карточек Wikimapia, добавление кнопки в карточку полигона.',
      '- `🌐 Внешние API (fetchJson)` — HTTP-запросы к открытым API (с учётом CORS/сети).',
      '- *(Всегда доступны без галочек: `sdk.ui` — тосты, панели, модалки, скачивание файлов; `sdk.storage` — локальное сохранение настроек; `sdk.async` — таймеры и разбивка тяжёлых циклов.)*',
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
      '1. **Оцени реализуемость идеи** на основе описанного SDK и ограничений браузера:',
      '   - Если идея **нереализуема** (или невозможна её главная часть), напиши прямо: **«❌ Идея нереализуема»**, чётко объясни, **что именно** невозможно и почему. Если можно сделать близкий упрощённый вариант — предложи его отдельно и уточни, устраивает ли он.',
      '   - Если идея **реализуема** (полностью или с небольшими оговорками — обязательно перечисли оговорки/требуемые уточнения, например, если нужен внешний API-ключ или предзагрузка данных), переходи к пункту 2.',
      '2. **Распиши точную пошаговую инструкцию, как заполнить вкладку «⚙️ Полный»**:',
      '   - **Поле «Название модуля»**: какое название вписать.',
      '   - **Поле «Что модуль должен делать (ТЗ для нейросети)»**: дай готовый, технически грамотный текст ТЗ в отдельном блоке для копирования, чтобы пользователь просто вставил его туда (с учётом предзагрузки тайлов, форматов вывода и UI).',
      '   - **«📊 Какие данные подключить в SDK»**: явно укажи, какие галочки **отметить (✅)**, а какие **снять/не включать (⬜)**.',
      '   - **«🎨 Формат отображения»**: явно укажи, какие галочки **отметить (✅)**, а какие **снять/не включать (⬜)**.',
      '   - **«Куда встроить запуск модуля»**: укажи точный пункт из списка (1 из 4).',
      '   - **Переключатели внизу**: укажи состояние для «Включить эталонный пример кода в промпт» (рекомендуется ВКЛ) и «Сохранять настройки модуля (sdk.storage)» (ВКЛ или ВЫКЛ).'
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
                  Опишите вашу идею обычными словами и скопируйте предварительный промпт. Нейросеть проверит, можно ли это реализовать в приложении, и выдаст готовую инструкцию, что вписать и какие галочки нажать во вкладке <b>«⚙️ Полный»</b>.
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
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="cadastre"><span>🏛️ Кадастр (НСПД)</span></label>
                <label class="wm-plg-chk-pill"><input type="checkbox" class="js-plg-src" data-src="userData"><span>⬠ Полигоны / метки / треки</span></label>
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
          const ov = $('quick-menu-overlay');
          if (ov) {
            ov.classList.remove('open');
            ov.hidden = true;
          }
          if (WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState('quickMenu');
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
          const ov = $('quick-menu-overlay');
          if (ov) {
            ov.classList.remove('open');
            ov.hidden = true;
          }
          if (WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState('quickMenu');
          openModal(cnt ? 'list' : 'builder');
        };
        const addBtn = grid.querySelector('.qm-tile-add');
        if (addBtn) grid.insertBefore(builderTile, addBtn);
        else grid.appendChild(builderTile);
      }

      if (!isLocked) {
        const chk = $('plg-chk-qm-btn');
        if (chk) chk.checked = showQmBuilderBtn;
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
      '#lightbox.open',
      '#modal-soil-diagnosis.open',
      '#modal-water-diagnosis.open',
      '#modal-place-insight.open',
      '#modal-inat-details.open',
      '#modal-inat-list.open'
    ];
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

  function hookGlobalBackHandler() {
    if (typeof window.handleGlobalBackAction === 'function' && !window.handleGlobalBackAction._plgWrapped) {
      const orig = window.handleGlobalBackAction;
      const wrapped = function () {
        if (handleBack()) return true;
        return orig.apply(this, arguments);
      };
      wrapped._plgWrapped = true;
      window.handleGlobalBackAction = wrapped;
    }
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
    hookGlobalBackHandler();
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
