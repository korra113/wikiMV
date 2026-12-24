/**
 * js/perfLogger.js
 * 8-секундный профилировщик производительности и сборщик узких мест.
 * Запускается удержанием (5 сек) надписи «Масштаб карты» в контекстном меню.
 */
(function () {
  'use strict';
  const WM = window.WM = window.WM || {};

  const HOLD_DURATION_MS = 5000;
  const HOLD_VISUAL_DELAY_MS = 350;
  const HOLD_MOVE_TOLERANCE_PX = 16;
  const RECORD_DURATION_MS = 8000;

  let isRecording = false;
  let activeHold = null;
  let activeSession = null;
  let lastReportText = '';
  let lastReportSummary = null;
  let modalEl = null;
  let pillEl = null;

  function $(id) {
    return document.getElementById(id);
  }

  function fmtBytes(b) {
    if (!b || !Number.isFinite(b) || b <= 0) return '0 Б';
    if (b < 1024) return Math.round(b) + ' Б';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' КБ';
    if (b < 1073741824) return (b / 1048576).toFixed(2) + ' МБ';
    return (b / 1073741824).toFixed(2) + ' ГБ';
  }

  function fmtMb(b) {
    if (!b || !Number.isFinite(b) || b <= 0) return '0.0';
    return (b / 1048576).toFixed(1);
  }

  function sanitizeUrl(raw) {
    if (!raw) return '';
    try {
      const u = new URL(String(raw), window.location.href);
      ['key', 'apikey', 'api_key', 'token', 'access_token', 'auth', 'pwh'].forEach(p => {
        if (u.searchParams.has(p)) u.searchParams.set(p, '***');
      });
      let path = u.pathname + u.search;
      if (path.length > 72) path = path.slice(0, 40) + '…' + path.slice(-26);
      return { host: u.host, full: u.host + path };
    } catch (e) {
      const s = String(raw);
      return { host: 'unknown', full: s.length > 80 ? s.slice(0, 80) + '…' : s };
    }
  }

  function describeNode(node) {
    if (!node || node.nodeType !== 1) return String(node?.nodeName || 'text');
    let s = node.tagName.toLowerCase();
    if (node.id) s += '#' + node.id;
    if (node.className && typeof node.className === 'string') {
      const cls = node.className.trim().split(/\s+/).slice(0, 2).join('.');
      if (cls) s += '.' + cls;
    }
    return s;
  }

  function isOwnUiNode(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest) return false;
    return !!(el.closest('#perf-rec-pill') || el.closest('#modal-perf-log') || el.closest('#toast'));
  }

  // =========================================================================
  // UI: ПЛАВАЮЩИЙ ИНДИКАТОР ЗАПИСИ (8 СЕК) И МОДАЛЬНОЕ ОКНО РЕЗУЛЬТАТА
  // =========================================================================
  function ensureUI() {
    if (!pillEl) {
      pillEl = document.createElement('div');
      pillEl.id = 'perf-rec-pill';
      pillEl.className = 'perf-rec-pill';
      pillEl.hidden = true;
      pillEl.innerHTML = `
        <div class="perf-rec-row">
          <span class="perf-rec-dot"></span>
          <span id="perf-rec-text" class="perf-rec-text">Лог производительности: 8.0 с</span>
          <button type="button" id="perf-rec-stop-btn" class="perf-rec-stop-btn" title="Остановить досрочно и показать отчёт">⏹ Стоп</button>
        </div>
        <div class="perf-rec-track">
          <div id="perf-rec-fill" class="perf-rec-fill"></div>
        </div>
      `;
      document.body.appendChild(pillEl);
      pillEl.querySelector('#perf-rec-stop-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        stopRecording(true);
      });
    }

    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'modal-perf-log';
      modalEl.className = 'modal-overlay';
      modalEl.innerHTML = `
        <div class="modal-box modal-box-large perf-log-modal-box">
          <div class="modal-header">
            <h3>📈 Отчёт производительности (8 сек)</h3>
            <button type="button" class="modal-close-x" id="perf-log-close-x" title="Закрыть">✕</button>
          </div>
          <div id="perf-log-summary-pills" class="perf-log-summary-pills"></div>
          <label for="perf-log-textarea" class="perf-log-lbl">
            Подробная телеметрия (можно скопировать или сохранить в файл):
          </label>
          <textarea id="perf-log-textarea" class="styled-input imu-log-textarea perf-log-textarea" rows="13" readonly spellcheck="false"></textarea>
          <div class="modal-actions perf-log-actions">
            <button type="button" id="perf-log-btn-save" class="btn btn-secondary">💾 Сохранить в файл</button>
            <div style="display:flex; gap:8px; margin-left:auto;">
              <button type="button" id="perf-log-btn-copy" class="btn btn-primary">📋 Скопировать</button>
              <button type="button" id="perf-log-btn-close" class="btn btn-secondary">Закрыть</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modalEl);

      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) closeModal(true);
      });
      modalEl.querySelector('#perf-log-close-x')?.addEventListener('click', () => closeModal(true));
      modalEl.querySelector('#perf-log-btn-close')?.addEventListener('click', () => closeModal(true));
      modalEl.querySelector('#perf-log-btn-copy')?.addEventListener('click', copyReport);
      modalEl.querySelector('#perf-log-btn-save')?.addEventListener('click', saveReportToFile);

      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isModalOpen()) {
          closeModal(true);
        }
      });
    }
  }

  function isModalOpen() {
    return !!(modalEl && modalEl.classList.contains('open'));
  }

  function openModal(reportText, summary) {
    ensureUI();
    lastReportText = reportText || '';
    lastReportSummary = summary || null;

    const ta = $('perf-log-textarea');
    if (ta) {
      ta.value = lastReportText;
      ta.scrollTop = 0;
    }

    const pills = $('perf-log-summary-pills');
    if (pills && summary) {
      const fpsCls = summary.avgFps >= 50 ? 'good' : (summary.avgFps >= 30 ? 'warn' : 'bad');
      const ltCls = summary.longTasksCount === 0 ? 'good' : (summary.longTasksCount <= 3 ? 'warn' : 'bad');
      const errCls = summary.errorsCount === 0 ? 'good' : 'bad';
      pills.innerHTML = `
        <span class="perf-sum-pill ${fpsCls}">FPS: <b>${summary.avgFps}</b> (мин ${summary.minFps})</span>
        <span class="perf-sum-pill ${summary.maxFrameMs > 50 ? 'bad' : (summary.maxFrameMs > 33 ? 'warn' : 'good')}">Пик кадра: <b>${summary.maxFrameMs.toFixed(0)} мс</b></span>
        <span class="perf-sum-pill ${ltCls}">LongTasks: <b>${summary.longTasksCount}</b></span>
        <span class="perf-sum-pill">DOM: <b>${summary.domEndNodes}</b> (тайлов ${summary.domEndTiles})</span>
        <span class="perf-sum-pill">Сеть: <b>${summary.netCount}</b></span>
        <span class="perf-sum-pill ${errCls}">Ошибки: <b>${summary.errorsCount}</b></span>
      `;
    }

    modalEl.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('perfLog');
  }

  function closeModal(syncHistory = true) {
    if (!modalEl) return;
    const wasOpen = modalEl.classList.contains('open');
    modalEl.classList.remove('open');
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('perfLog');
    }
  }

  async function copyReport() {
    if (!lastReportText) return;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(lastReportText);
        ok = true;
      }
    } catch (e) {}

    if (!ok) {
      try {
        const ta = $('perf-log-textarea');
        if (ta) {
          ta.focus();
          ta.select();
          ok = document.execCommand('copy');
        }
      } catch (e) {}
    }
    if (WM.ui && WM.ui.showToast) {
      WM.ui.showToast(ok ? '📋 Лог производительности скопирован!' : '⚠️ Не удалось скопировать (выделите текст вручную)');
    }
  }

  function saveReportToFile() {
    if (!lastReportText) return;
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const filename = `wikimv-perf-${stamp}.txt`;

    try {
      const blob = new Blob([lastReportText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      if (WM.ui && WM.ui.showToast) WM.ui.showToast(`💾 Файл сохранён: ${filename}`);
    } catch (e) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('⚠️ Ошибка сохранения файла: ' + e.message);
    }
  }

  // =========================================================================
  // СНИМКИ СОСТОЯНИЯ СИСТЕМЫ, DOM, СЛОЁВ И ПАМЯТИ
  // =========================================================================
  function captureDomSnapshot() {
    const allTiles = document.querySelectorAll('.leaflet-tile');
    let loadedTiles = 0;
    let pendingTiles = 0;
    for (let i = 0; i < allTiles.length; i++) {
      if (allTiles[i].classList.contains('leaflet-tile-loaded')) loadedTiles++;
      else pendingTiles++;
    }

    const canvases = document.querySelectorAll('canvas');
    let canvasBytes = 0;
    let maxCanvas = '0×0';
    let maxCanvasPx = 0;
    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i];
      const w = c.width || 0;
      const h = c.height || 0;
      const px = w * h;
      canvasBytes += px * 4;
      if (px > maxCanvasPx) {
        maxCanvasPx = px;
        maxCanvas = `${w}×${h}`;
      }
    }

    return {
      nodes: document.getElementsByTagName('*').length,
      tiles: allTiles.length,
      loadedTiles,
      pendingTiles,
      canvases: canvases.length,
      canvasBytes,
      maxCanvas,
      imgs: document.getElementsByTagName('img').length,
      svgs: document.getElementsByTagName('svg').length,
      markers: document.querySelectorAll('.leaflet-marker-icon').length
    };
  }

  function captureMemorySnapshot() {
    const pm = performance.memory;
    return pm ? {
      used: pm.usedJSHeapSize || 0,
      total: pm.totalJSHeapSize || 0,
      limit: pm.jsHeapSizeLimit || 0
    } : null;
  }

  function captureModulesSnapshot() {
    const map = WM.map;
    const c = map ? map.getCenter() : null;
    const dem = WM.demRelief?.getDebugSnapshot ? WM.demRelief.getDebugSnapshot() : null;
    const osm = WM.vectorRoads?.getDebugSnapshot ? WM.vectorRoads.getDebugSnapshot() : null;
    const can = WM.canopy?.getDebugSnapshot ? WM.canopy.getDebugSnapshot() : null;
    const hub = WM.tileHub?.getStats ? WM.tileHub.getStats() : null;
    const loader = WM.loader?.stats ? WM.loader.stats() : null;

    return {
      ts: Date.now(),
      zoom: map ? +map.getZoom().toFixed(2) : null,
      center: c ? { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5) } : null,
      wmCount: WM.view?.count ? WM.view.count() : 0,
      wmShown: WM.view?.shownObjects ? WM.view.shownObjects().length : 0,
      loader,
      hub,
      dem: dem ? {
        rawSize: dem.caches?.rawSize,
        paddedWeight: dem.caches?.paddedWeight,
        paddedMaxWeight: dem.caches?.paddedMaxWeight,
        demInFlight: dem.caches?.demInFlight,
        paddedInFlight: dem.caches?.paddedInFlight,
        waterSize: dem.caches?.waterSize,
        queues: dem.queues,
        tilesCount: dem.tiles?.length || 0
      } : null,
      osm: osm ? {
        mvtSize: osm.caches?.mvtSize,
        omtSize: osm.caches?.omtSize,
        renderQueue: osm.renderQueue,
        roadTiles: osm.roadTiles?.length || 0,
        labelTiles: osm.labelTiles?.length || 0
      } : null,
      canopy: can ? {
        dataSize: can.caches?.dataCacheSize,
        spriteCount: can.caches?.spriteCount,
        spriteBytes: can.caches?.spriteBytes,
        renderQueue: can.caches?.renderQueue,
        tilesCount: can.tiles?.length || 0
      } : null
    };
  }

  function collectActiveEnvSummary() {
    const activeFeatures = [];
    const theme = document.documentElement.getAttribute('data-theme') || 'light';
    const baseMap = localStorage.getItem('wm_base_layer') || 'default';

    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) activeFeatures.push('Wikimapia:OFF');
    else activeFeatures.push(`Wikimapia:${WM.ui?.getWorkMode?.() || 'hybrid'}`);

    if (WM.demRelief?.getConfig) {
      const dc = WM.demRelief.getConfig();
      if (dc.hillshadeEnabled) {
        const fx = [];
        if (dc.aoEnabled) fx.push('AO');
        if (dc.opennessEnabled) fx.push('Openness');
        if (dc.svfEnabled) fx.push('SVF');
        if (dc.castShadowsEnabled) fx.push('Shadows');
        if (dc.ditherEnabled) fx.push(`Dither:${dc.ditherType}`);
        if (dc.hachureEnabled) fx.push(`Hachure:${dc.hachureType}`);
        if (dc.outlineEnabled) fx.push('Outline');
        activeFeatures.push(`DEM(${dc.demSource}${fx.length ? '+' + fx.join(',') : ''})`);
      }
      if (dc.contoursEnabled) activeFeatures.push(`Contours(${dc.contourStyle || 'std'})`);
    }
    if (WM.clouds?.isEnabled?.()) activeFeatures.push('3D-Clouds');
    if (WM.canopy?.getSettings) {
      const cs = WM.canopy.getSettings();
      if (cs.treesEnabled) activeFeatures.push(`CanopyTrees(${cs.canopyVersion || 'v1'})`);
      if (cs.heightEnabled) activeFeatures.push('CanopyHeight');
      if (cs.maskEnabled) activeFeatures.push('CanopyMask');
    }
    if (WM.vectorRoads?.isEnabled?.()) activeFeatures.push('OSM-Vector');
    if (WM.inat?.getConfig?.().enabled) activeFeatures.push('iNaturalist');
    if (WM.viewshed?.isActive?.()) activeFeatures.push('Viewshed');
    if (WM.audibility?.isActive?.()) activeFeatures.push('Audibility');
    if (WM.skyViewFactor?.isActive?.()) activeFeatures.push('SVF-Overlay');
    if (WM.terrainOverlays?.getConfig) {
      const tc = WM.terrainOverlays.getConfig();
      const on = Object.keys(tc).filter(k => tc[k]?.enabled);
      if (on.length) activeFeatures.push(`TerrainOverlays(${on.join(',')})`);
    }
    if (WM.tracker?.isRecording?.()) activeFeatures.push('TrackRec');
    if (WM.pdr?.isActive?.()) activeFeatures.push('PDR');
    if (WM.followMode?.isActive?.()) activeFeatures.push('FollowGPS');

    const appVerEl = document.querySelector('#modal .modal-actions span');
    const appVer = appVerEl ? appVerEl.textContent.trim() : '';

    return {
      appVer,
      theme,
      baseMap,
      isCapacitor: document.documentElement.classList.contains('capacitor-app'),
      isLowEnd: document.documentElement.classList.contains('low-end'),
      dpr: window.devicePixelRatio || 1,
      viewport: `${window.innerWidth}×${window.innerHeight}`,
      cores: navigator.hardwareConcurrency || '?',
      memGB: navigator.deviceMemory || '?',
      online: navigator.onLine !== false,
      noEvictObjects: localStorage.getItem('wm_no_evict_objects') === 'true',
      noEvictTiles: localStorage.getItem('wm_no_evict_tiles') === 'true',
      activeFeatures
    };
  }

  // =========================================================================
  // ЗАПУСК И ОСТАНОВКА 8-СЕКУНДНОГО ПРОФИЛИРОВАНИЯ
  // =========================================================================
  function startRecording(durationMs = RECORD_DURATION_MS) {
    if (isRecording) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('⏳ Запись производительности уже идёт');
      return;
    }

    ensureUI();
    isRecording = true;

    const startWall = Date.now();
    const startPerf = performance.now();
    const secCount = Math.ceil(durationMs / 1000);
    const buckets = Array.from({ length: secCount }, (_, idx) => ({
      sec: idx + 1,
      frames: 0,
      sumFrameMs: 0,
      maxFrameMs: 0,
      longTasks: 0,
      longTaskMs: 0,
      slowInputs: 0,
      netReqs: 0,
      netErrs: 0,
      mapMoves: 0,
      mapZooms: 0,
      mutTotal: 0,
      mutChild: 0,
      mutAttr: 0,
      sensorEvents: 0,
      heapUsed: null
    }));

    const getBucket = (relMs) => {
      const i = Math.min(secCount - 1, Math.max(0, Math.floor((relMs || 0) / 1000)));
      return buckets[i];
    };

    const timeline = [];
    const pushEvent = (relMs, kind, msg) => {
      if (timeline.length >= 350) return;
      timeline.push({ t: Math.max(0, Math.round(relMs)), kind, msg });
    };

    const env = collectActiveEnvSummary();
    const domStart = captureDomSnapshot();
    const memStart = captureMemorySnapshot();
    const modStart = captureModulesSnapshot();

    const cleanupFns = [];
    const hookStats = {};
    const fetchHosts = new Map();
    const resourceHosts = new Map();
    const mutTargets = new Map();
    const layerDiagCounts = new Map();
    const errorsList = [];
    const warningsList = [];

    const frameHist = { lt18: 0, b18_33: 0, b33_50: 0, b50_100: 0, gt100: 0 };
    let totalFrames = 0;
    let sumFrameMs = 0;
    let maxFrameMs = 0;
    let minFrameMs = Infinity;
    let lastFramePerf = startPerf;

    let loopLagMax = 0;
    let loopLagOver20 = 0;
    let loopLagSum = 0;
    let loopLagCount = 0;

    let layoutShiftCount = 0;
    let layoutShiftSum = 0;

    let totalMutations = 0;
    let totalChildMuts = 0;
    let totalAttrMuts = 0;
    let totalSensorEvents = 0;
    let totalLongTasks = 0;
    let totalLongTaskMs = 0;
    let maxLongTaskMs = 0;
    let totalSlowInputs = 0;
    let totalFetchReqs = 0;
    let totalFetchErrs = 0;
    let totalResReqs = 0;

    let lastHeapSample = memStart ? memStart.used : null;
    let minHeap = lastHeapSample;
    let maxHeap = lastHeapSample;
    let gcDrops = 0;

    let isMapMoving = false;
    let isMapZooming = false;
    let mapMoveEvents = 0;
    let mapZoomEvents = 0;
    let mapLayerChanges = 0;

    // 1. rAF Profiler + UI countdown
    let rafId = 0;
    let lastPillUpdate = 0;
    const textEl = pillEl.querySelector('#perf-rec-text');
    const fillEl = pillEl.querySelector('#perf-rec-fill');
    pillEl.hidden = false;
    if (textEl) textEl.textContent = `Лог производительности: ${(durationMs / 1000).toFixed(1)} с`;
    if (fillEl) fillEl.style.width = '0%';

    function onRaf(now) {
      if (!isRecording) return;
      const rel = now - startPerf;
      const delta = now - lastFramePerf;
      lastFramePerf = now;

      if (totalFrames > 0 || delta < 250) {
        totalFrames++;
        sumFrameMs += delta;
        if (delta > maxFrameMs) maxFrameMs = delta;
        if (delta < minFrameMs) minFrameMs = delta;

        if (delta < 18) frameHist.lt18++;
        else if (delta < 33.4) frameHist.b18_33++;
        else if (delta < 50) frameHist.b33_50++;
        else if (delta < 100) frameHist.b50_100++;
        else frameHist.gt100++;

        const b = getBucket(rel);
        b.frames++;
        b.sumFrameMs += delta;
        if (delta > b.maxFrameMs) b.maxFrameMs = delta;

        if (delta >= 34) {
          const flags = [];
          if (isMapMoving) flags.push('pan');
          if (isMapZooming) flags.push('zoom');
          pushEvent(rel, 'FRAME_SPIKE', `${delta.toFixed(1)}ms (~${Math.round(1000 / delta)}fps)${flags.length ? ' [' + flags.join('+') + ']' : ''}`);
        }
      }

      if (now - lastPillUpdate >= 120) {
        lastPillUpdate = now;
        const leftSec = Math.max(0, (durationMs - rel) / 1000);
        const pct = Math.min(100, Math.max(0, (rel / durationMs) * 100));
        if (textEl) textEl.textContent = `Лог производительности: ${leftSec.toFixed(1)} с`;
        if (fillEl) fillEl.style.width = pct.toFixed(1) + '%';
      }

      if (rel >= durationMs) {
        stopRecording(false);
        return;
      }
      rafId = requestAnimationFrame(onRaf);
    }
    rafId = requestAnimationFrame(onRaf);
    cleanupFns.push(() => { if (rafId) cancelAnimationFrame(rafId); });

    // Страховочный таймер завершения (если rAF притормозится или вкладка уйдёт в фон)
    const hardStopTimer = setTimeout(() => {
      if (isRecording) stopRecording(false);
    }, durationMs + 150);
    cleanupFns.push(() => clearTimeout(hardStopTimer));

    // 2. Event Loop Lag Probe (каждые 50 мс)
    let lastLoopProbe = performance.now();
    const lagTimer = setInterval(() => {
      if (!isRecording) return;
      const now = performance.now();
      const lag = Math.max(0, (now - lastLoopProbe) - 50);
      lastLoopProbe = now;
      loopLagCount++;
      loopLagSum += lag;
      if (lag > loopLagMax) loopLagMax = lag;
      if (lag > 20) loopLagOver20++;
      if (lag > 55) {
        pushEvent(now - startPerf, 'LOOP_LAG', `задержка цикла событий +${lag.toFixed(0)}ms`);
      }
    }, 50);
    cleanupFns.push(() => clearInterval(lagTimer));

    // 3. 1-секундный сэмплер JS Heap памяти
    if (buckets[0] && memStart) buckets[0].heapUsed = memStart.used;
    const memTimer = setInterval(() => {
      if (!isRecording) return;
      const now = performance.now();
      const m = captureMemorySnapshot();
      if (m) {
        const b = getBucket(now - startPerf);
        b.heapUsed = m.used;
        if (minHeap === null || m.used < minHeap) minHeap = m.used;
        if (maxHeap === null || m.used > maxHeap) maxHeap = m.used;
        if (lastHeapSample !== null && (lastHeapSample - m.used) > 2.5 * 1048576) {
          gcDrops++;
          pushEvent(now - startPerf, 'GC_DROP', `JS Heap -${fmtMb(lastHeapSample - m.used)} МБ (${fmtMb(m.used)} МБ)`);
        }
        lastHeapSample = m.used;
      }
    }, 1000);
    cleanupFns.push(() => clearInterval(memTimer));

    // 4. PerformanceObserver (longtask, event, resource, layout-shift)
    if ('PerformanceObserver' in window) {
      const supported = PerformanceObserver.supportedEntryTypes || [];

      if (supported.includes('longtask')) {
        try {
          const obsLt = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const rel = entry.startTime - startPerf;
              if (rel < -50 || rel > durationMs + 500) continue;
              const dur = entry.duration || 0;
              totalLongTasks++;
              totalLongTaskMs += dur;
              if (dur > maxLongTaskMs) maxLongTaskMs = dur;

              const b = getBucket(rel);
              b.longTasks++;
              b.longTaskMs += dur;

              let attr = '';
              if (Array.isArray(entry.attribution) && entry.attribution[0]) {
                const a = entry.attribution[0];
                attr = [a.containerType, a.containerName || a.containerId, a.containerSrc].filter(Boolean).join(':');
              }
              pushEvent(rel, 'LONGTASK', `${dur.toFixed(1)}ms (${entry.name || 'self'}${attr ? ' · ' + attr : ''})`);
            }
          });
          obsLt.observe({ entryTypes: ['longtask'] });
          cleanupFns.push(() => obsLt.disconnect());
        } catch (e) {}
      }

      if (supported.includes('event')) {
        try {
          const obsEv = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const rel = entry.startTime - startPerf;
              if (rel < 0 || rel > durationMs + 500) continue;
              const dur = entry.duration || 0;
              if (dur < 32) continue;
              totalSlowInputs++;
              getBucket(rel).slowInputs++;
              const procMs = (entry.processingEnd && entry.processingStart)
                ? (entry.processingEnd - entry.processingStart)
                : 0;
              const tgt = entry.target ? describeNode(entry.target) : '';
              pushEvent(rel, 'SLOW_INPUT', `${entry.name} ${dur.toFixed(0)}ms (JS:${procMs.toFixed(0)}ms) ${tgt}`);
            }
          });
          obsEv.observe({ type: 'event', buffered: false, durationThreshold: 32 });
          cleanupFns.push(() => obsEv.disconnect());
        } catch (e) {}
      }

      if (supported.includes('resource')) {
        try {
          const obsRes = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const rel = entry.startTime - startPerf;
              if (rel < 0 || rel > durationMs + 500) continue;
              totalResReqs++;
              const info = sanitizeUrl(entry.name);
              const stat = resourceHosts.get(info.host) || { count: 0, sumMs: 0, maxMs: 0, bytes: 0, types: new Set() };
              const dur = entry.duration || 0;
              stat.count++;
              stat.sumMs += dur;
              if (dur > stat.maxMs) stat.maxMs = dur;
              stat.bytes += (entry.transferSize || entry.encodedBodySize || 0);
              if (entry.initiatorType) stat.types.add(entry.initiatorType);
              resourceHosts.set(info.host, stat);

              if (dur > 1500) {
                pushEvent(rel, 'SLOW_RES', `${entry.initiatorType || 'res'} ${dur.toFixed(0)}ms ${info.full}`);
              }
            }
          });
          obsRes.observe({ type: 'resource', buffered: false });
          cleanupFns.push(() => obsRes.disconnect());
        } catch (e) {}
      }

      if (supported.includes('layout-shift')) {
        try {
          const obsCls = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput && entry.value > 0) {
                layoutShiftCount++;
                layoutShiftSum += entry.value;
              }
            }
          });
          obsCls.observe({ type: 'layout-shift', buffered: false });
          cleanupFns.push(() => obsCls.disconnect());
        } catch (e) {}
      }
    }

    // 5. MutationObserver (DOM-трешинг)
    try {
      const mutObs = new MutationObserver((mutations) => {
        if (!isRecording) return;
        const rel = performance.now() - startPerf;
        const b = getBucket(rel);
        let batchCnt = 0;

        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (isOwnUiNode(m.target)) continue;
          batchCnt++;
          totalMutations++;
          b.mutTotal++;
          if (m.type === 'childList') {
            totalChildMuts += (m.addedNodes.length + m.removedNodes.length);
            b.mutChild += (m.addedNodes.length + m.removedNodes.length);
          } else {
            totalAttrMuts++;
            b.mutAttr++;
          }
          const key = describeNode(m.target);
          mutTargets.set(key, (mutTargets.get(key) || 0) + 1);
        }

        if (batchCnt > 120) {
          pushEvent(rel, 'DOM_BURST', `${batchCnt} мутаций за кадр`);
        }
      });
      mutObs.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class']
      });
      cleanupFns.push(() => mutObs.disconnect());
    } catch (e) {}

    // 6. Перехват window.fetch на 8 секунд
    if (typeof window.fetch === 'function') {
      const origFetch = window.fetch;
      window.fetch = function (input, init) {
        if (!isRecording) return origFetch.apply(window, arguments);
        const reqStart = performance.now();
        const rel = reqStart - startPerf;
        const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
        const info = sanitizeUrl(rawUrl);
        totalFetchReqs++;
        getBucket(rel).netReqs++;

        const hStat = fetchHosts.get(info.host) || { count: 0, ok: 0, err: 0, sumMs: 0, maxMs: 0 };
        hStat.count++;
        fetchHosts.set(info.host, hStat);

        const p = origFetch.apply(window, arguments);
        p.then(
          (res) => {
            const dur = performance.now() - reqStart;
            hStat.sumMs += dur;
            if (dur > hStat.maxMs) hStat.maxMs = dur;
            if (res && res.ok) {
              hStat.ok++;
            } else {
              hStat.err++;
              totalFetchErrs++;
              getBucket(rel).netErrs++;
              pushEvent(rel, 'FETCH_ERR', `HTTP ${res ? res.status : '?'} (${dur.toFixed(0)}ms) ${info.full}`);
            }
            if (dur > 1500) {
              pushEvent(rel, 'SLOW_FETCH', `${dur.toFixed(0)}ms ${info.full}`);
            }
          },
          (err) => {
            const dur = performance.now() - reqStart;
            hStat.sumMs += dur;
            if (dur > hStat.maxMs) hStat.maxMs = dur;
            hStat.err++;
            totalFetchErrs++;
            getBucket(rel).netErrs++;
            if (err && err.name !== 'AbortError') {
              pushEvent(rel, 'FETCH_FAIL', `${err.message || err} (${dur.toFixed(0)}ms) ${info.full}`);
            }
          }
        );
        return p;
      };
      cleanupFns.push(() => { window.fetch = origFetch; });
    }

    // 7. Перехват WM.layerDiag.log на 8 секунд
    if (WM.layerDiag && typeof WM.layerDiag.log === 'function') {
      const origDiagLog = WM.layerDiag.log;
      WM.layerDiag.log = function (channel, stage, info = {}) {
        if (isRecording) {
          const key = `${channel}:${stage}:${info.outcome || ''}`;
          layerDiagCounts.set(key, (layerDiagCounts.get(key) || 0) + 1);
          if (info.outcome === 'error' || info.outcome === 'failed' || info.outcome === 'circuit-open' || (info.ms && info.ms > 1000)) {
            pushEvent(performance.now() - startPerf, `DIAG_${String(channel).toUpperCase()}`, `${stage}->${info.outcome || ''} ${info.ms ? info.ms + 'ms ' : ''}${info.error || info.note || ''}`.trim());
          }
        }
        return origDiagLog.apply(this, arguments);
      };
      cleanupFns.push(() => { WM.layerDiag.log = origDiagLog; });
    }

    // 8. Временные замеры ключевых функций модулей
    function wrapTiming(obj, prop, label) {
      if (!obj || typeof obj[prop] !== 'function') return;
      const orig = obj[prop];
      const stat = hookStats[label] || (hookStats[label] = { calls: 0, totalMs: 0, maxMs: 0, slow: 0 });
      obj[prop] = function () {
        if (!isRecording) return orig.apply(this, arguments);
        const t0 = performance.now();
        try {
          return orig.apply(this, arguments);
        } finally {
          const dt = performance.now() - t0;
          stat.calls++;
          stat.totalMs += dt;
          if (dt > stat.maxMs) stat.maxMs = dt;
          if (dt >= 8) stat.slow++;
          if (dt >= 16) {
            pushEvent(t0 - startPerf, 'SLOW_FN', `${label}: ${dt.toFixed(1)}ms`);
          }
        }
      };
      cleanupFns.push(() => { obj[prop] = orig; });
    }

    wrapTiming(WM.view, 'render', 'WM.view.render');
    wrapTiming(WM.loader, 'update', 'WM.loader.update');
    wrapTiming(WM.picker, 'refresh', 'WM.picker.refresh');
    wrapTiming(WM.ui, 'updateInfoHudUI', 'WM.ui.updateInfoHudUI');
    wrapTiming(WM.gpsDist, 'refresh', 'WM.gpsDist.refresh');
    wrapTiming(WM.measure, 'onMapMove', 'WM.measure.onMapMove');

    // 9. События карты Leaflet
    if (WM.map) {
      const m = WM.map;
      const onMoveStart = () => { isMapMoving = true; pushEvent(performance.now() - startPerf, 'MAP', 'movestart'); };
      const onMove = () => { mapMoveEvents++; getBucket(performance.now() - startPerf).mapMoves++; };
      const onMoveEnd = () => { isMapMoving = false; pushEvent(performance.now() - startPerf, 'MAP', `moveend (z${m.getZoom().toFixed(1)})`); };
      const onZoomStart = () => { isMapZooming = true; pushEvent(performance.now() - startPerf, 'MAP', `zoomstart (z${m.getZoom().toFixed(1)})`); };
      const onZoom = () => { mapZoomEvents++; getBucket(performance.now() - startPerf).mapZooms++; };
      const onZoomEnd = () => { isMapZooming = false; pushEvent(performance.now() - startPerf, 'MAP', `zoomend (z${m.getZoom().toFixed(1)})`); };
      const onLayerChg = (e) => { mapLayerChanges++; pushEvent(performance.now() - startPerf, e.type.toUpperCase(), e.layer?.options?.pane || 'layer'); };

      m.on('movestart', onMoveStart);
      m.on('move', onMove);
      m.on('moveend', onMoveEnd);
      m.on('zoomstart', onZoomStart);
      m.on('zoom', onZoom);
      m.on('zoomend', onZoomEnd);
      m.on('layeradd layerremove', onLayerChg);

      cleanupFns.push(() => {
        m.off('movestart', onMoveStart);
        m.off('move', onMove);
        m.off('moveend', onMoveEnd);
        m.off('zoomstart', onZoomStart);
        m.off('zoom', onZoom);
        m.off('zoomend', onZoomEnd);
        m.off('layeradd layerremove', onLayerChg);
      });
    }

    // 10. Частота датчиков движения и ориентации
    const onSensorEv = () => {
      if (!isRecording) return;
      totalSensorEvents++;
      getBucket(performance.now() - startPerf).sensorEvents++;
    };
    window.addEventListener('devicemotion', onSensorEv, { passive: true, capture: true });
    window.addEventListener('deviceorientation', onSensorEv, { passive: true, capture: true });
    window.addEventListener('deviceorientationabsolute', onSensorEv, { passive: true, capture: true });
    cleanupFns.push(() => {
      window.removeEventListener('devicemotion', onSensorEv, true);
      window.removeEventListener('deviceorientation', onSensorEv, true);
      window.removeEventListener('deviceorientationabsolute', onSensorEv, true);
    });

    // 11. Ошибки и предупреждения
    const origErr = console.error;
    const origWarn = console.warn;
    console.error = function () {
      if (isRecording && errorsList.length < 30) {
        const msg = Array.from(arguments).map(a => (a && a.message) ? a.message : String(a)).join(' ').slice(0, 180);
        errorsList.push({ t: Math.round(performance.now() - startPerf), msg });
        pushEvent(performance.now() - startPerf, 'CONSOLE_ERR', msg);
      }
      return origErr.apply(console, arguments);
    };
    console.warn = function () {
      if (isRecording && warningsList.length < 30) {
        const msg = Array.from(arguments).map(a => String(a)).join(' ').slice(0, 160);
        warningsList.push({ t: Math.round(performance.now() - startPerf), msg });
      }
      return origWarn.apply(console, arguments);
    };
    const onWinErr = (e) => {
      if (!isRecording) return;
      const msg = `${e.message || 'Error'} (${e.filename ? e.filename.split('/').pop() + ':' + e.lineno : ''})`;
      errorsList.push({ t: Math.round(performance.now() - startPerf), msg });
      pushEvent(performance.now() - startPerf, 'UNCAUGHT_ERR', msg);
    };
    const onRej = (e) => {
      if (!isRecording) return;
      const msg = `UnhandledRejection: ${e.reason?.message || e.reason || ''}`.slice(0, 180);
      errorsList.push({ t: Math.round(performance.now() - startPerf), msg });
      pushEvent(performance.now() - startPerf, 'PROMISE_ERR', msg);
    };
    window.addEventListener('error', onWinErr);
    window.addEventListener('unhandledrejection', onRej);
    cleanupFns.push(() => {
      console.error = origErr;
      console.warn = origWarn;
      window.removeEventListener('error', onWinErr);
      window.removeEventListener('unhandledrejection', onRej);
    });

    activeSession = {
      stop(abortedEarly) {
        if (!isRecording) return;
        isRecording = false;
        const elapsedMs = Math.max(100, performance.now() - startPerf);

        // Снимаем все временные перехватчики
        while (cleanupFns.length) {
          const fn = cleanupFns.pop();
          try { fn(); } catch (e) {}
        }
        if (pillEl) pillEl.hidden = true;

        const domEnd = captureDomSnapshot();
        const memEnd = captureMemorySnapshot();
        const modEnd = captureModulesSnapshot();

        // Сборка итогового отчёта
        const actualSec = elapsedMs / 1000;
        const avgFrameMs = totalFrames > 0 ? (sumFrameMs / totalFrames) : 0;
        const avgFps = totalFrames > 0 ? Math.round((totalFrames * 1000) / elapsedMs) : 0;
        const minFps = maxFrameMs > 0 ? Math.max(1, Math.round(1000 / maxFrameMs)) : 0;
        const avgLoopLag = loopLagCount > 0 ? (loopLagSum / loopLagCount) : 0;

        const bottlenecks = [];
        if (avgFps < 30 && totalFrames > 10) {
          bottlenecks.push(`🔴 Низкий средний FPS (${avgFps} fps, ср. кадр ${avgFrameMs.toFixed(1)} мс) — постоянная перегрузка рендера/GPU.`);
        } else if (avgFps < 48 && totalFrames > 10) {
          bottlenecks.push(`🟡 Просадка плавности (средний FPS: ${avgFps} fps).`);
        }
        if (totalLongTasks > 0) {
          bottlenecks.push(`🔴 Зафиксированы блокировки главного потока (Long Tasks): ${totalLongTasks} шт., суммарно ${Math.round(totalLongTaskMs)} мс (пик ${Math.round(maxLongTaskMs)} мс).`);
        }
        if (maxFrameMs > 50) {
          bottlenecks.push(`🔴 Фризы кадров > 50 мс: ${frameHist.b50_100 + frameHist.gt100} кадров (макс ${maxFrameMs.toFixed(0)} мс).`);
        }
        if (totalSlowInputs > 0) {
          bottlenecks.push(`🟡 Медленный отклик на ввод/касания: ${totalSlowInputs} событий (>32 мс).`);
        }
        if (loopLagMax > 40) {
          bottlenecks.push(`🟡 Задержка цикла событий до ${loopLagMax.toFixed(0)} мс (превышений >20мс: ${loopLagOver20}).`);
        }
        if (domEnd.nodes > 1500) {
          bottlenecks.push(`🟡 Много DOM-элементов: ${domEnd.nodes} (высокая стоимость style/layout пересчёта).`);
        }
        if (domEnd.tiles > 65) {
          bottlenecks.push(`🟡 Много тайлов в DOM: ${domEnd.tiles} (из них не догружено: ${domEnd.pendingTiles}).`);
        }
        if (domEnd.canvasBytes > 120 * 1048576) {
          bottlenecks.push(`🟡 Высокий объём 2D/WebGL буферов <canvas>: ~${fmtBytes(domEnd.canvasBytes)} (${domEnd.canvases} холстов, макс ${domEnd.maxCanvas}).`);
        }
        if (totalMutations / actualSec > 80) {
          const topMut = Array.from(mutTargets.entries()).sort((a, b) => b[1] - a[1])[0];
          bottlenecks.push(`🟡 Частые мутации DOM: ${Math.round(totalMutations / actualSec)}/с (лидер: ${topMut ? `${topMut[0]} ×${topMut[1]}` : '--'}).`);
        }
        if (totalSensorEvents / actualSec > 35) {
          bottlenecks.push(`🟡 Высокая частота сенсоров: ${Math.round(totalSensorEvents / actualSec)} Гц (рекомендуется троттлинг).`);
        }
        if (totalFetchErrs > 0) {
          bottlenecks.push(`🟠 Сетевые ошибки fetch: ${totalFetchErrs} из ${totalFetchReqs} запросов.`);
        }
        if (errorsList.length > 0) {
          bottlenecks.push(`🔴 Ошибки JS в консоли: ${errorsList.length} шт.`);
        }
        if (gcDrops > 0) {
          bottlenecks.push(`🟡 Срабатывания сборщика мусора (GC) с падением Heap >2.5 МБ: ${gcDrops} раз.`);
        }
        for (const [fnName, st] of Object.entries(hookStats)) {
          if (st.maxMs >= 16 || st.totalMs > 80) {
            bottlenecks.push(`🟡 Тяжёлый вызов ${fnName}: ${st.calls} раз, сумма ${st.totalMs.toFixed(1)} мс, макс ${st.maxMs.toFixed(1)} мс.`);
          }
        }
        if (!bottlenecks.length) {
          bottlenecks.push('✅ Серьёзных узких мест за интервал не обнаружено (стабильный FPS и быстрый главный поток).');
        }

        const lines = [];
        lines.push(`=== WIKIMV PERFORMANCE LOG (${actualSec.toFixed(1)}s${abortedEarly ? ' - прервано вручную' : ''}) ===`);
        lines.push(`Дата: ${new Date(startWall).toLocaleString('ru-RU')} | Версия: ${env.appVer || '?'}`);
        lines.push(`Среда: ${env.isCapacitor ? 'APK/WebView' : 'Browser'} | LowEnd=${env.isLowEnd} | DPR=${env.dpr} | Экран=${env.viewport} | CPU=${env.cores} | RAM~${env.memGB}GB | Сеть=${env.online ? 'ONLINE' : 'OFFLINE'}`);
        lines.push(`Тема: ${env.theme} | Подложка: ${env.baseMap} | Кэш noEvict(obj=${env.noEvictObjects}, tiles=${env.noEvictTiles})`);
        lines.push(`Активные слои/режимы: ${env.activeFeatures.join(', ')}`);
        lines.push(`Карта старт: z${modStart.zoom} (${modStart.center?.lat}, ${modStart.center?.lng}) -> финиш: z${modEnd.zoom} (${modEnd.center?.lat}, ${modEnd.center?.lng})`);
        lines.push('');

        lines.push('[1. ВЫЯВЛЕННЫЕ УЗКИЕ МЕСТА]');
        bottlenecks.forEach(b => lines.push(b));
        lines.push('');

        lines.push('[2. КАДРЫ И ГЛАВНЫЙ ПОТОК]');
        lines.push(`FPS: средний=${avgFps}, мин=${minFps} | Всего кадров=${totalFrames}`);
        lines.push(`Время кадра: ср=${avgFrameMs.toFixed(2)}ms, мин=${minFrameMs === Infinity ? 0 : minFrameMs.toFixed(1)}ms, макс=${maxFrameMs.toFixed(1)}ms`);
        lines.push(`Распределение кадров: <18ms=${frameHist.lt18}, 18-33ms=${frameHist.b18_33}, 33-50ms=${frameHist.b33_50}, 50-100ms=${frameHist.b50_100}, >100ms=${frameHist.gt100}`);
        lines.push(`Long Tasks (>50ms): ${totalLongTasks} шт. (сумма=${totalLongTaskMs.toFixed(1)}ms, макс=${maxLongTaskMs.toFixed(1)}ms) | Медленный ввод (>32ms): ${totalSlowInputs}`);
        lines.push(`Event Loop Lag (50ms probe): ср=${avgLoopLag.toFixed(1)}ms, макс=${loopLagMax.toFixed(1)}ms, >20ms=${loopLagOver20} | LayoutShifts=${layoutShiftCount} (${layoutShiftSum.toFixed(3)})`);
        lines.push('');

        lines.push('[3. ПОСЕКУНДНАЯ СВОДКА (1..8с)]');
        lines.push('Сек | FPS | ПикКадра | LongTask | МедлВвод | Сеть(Ош) | Move/Zoom | Мутации | Датчики | JS Heap');
        buckets.forEach(b => {
          const bFps = b.frames > 0 ? Math.round(1000 / (b.sumFrameMs / b.frames)) : 0;
          const heapStr = b.heapUsed != null ? `${fmtMb(b.heapUsed)}МБ` : '--';
          lines.push(
            ` ${b.sec}с | ${String(bFps).padStart(3)} | ${b.maxFrameMs.toFixed(0).padStart(6)}ms | ${String(b.longTasks).padStart(2)} (${b.longTaskMs.toFixed(0).padStart(3)}ms) | ${String(b.slowInputs).padStart(8)} | ${String(b.netReqs).padStart(2)}(${String(b.netErrs).padStart(2)})   | ${String(b.mapMoves).padStart(4)}/${String(b.mapZooms).padStart(4)} | ${String(b.mutTotal).padStart(7)} | ${String(b.sensorEvents).padStart(5)}Hz | ${heapStr}`
          );
        });
        lines.push('');

        lines.push('[4. ПАМЯТЬ, DOM И МОДУЛИ]');
        if (memStart && memEnd) {
          const dHeap = memEnd.used - memStart.used;
          lines.push(`JS Heap: старт=${fmtMb(memStart.used)} МБ -> финиш=${fmtMb(memEnd.used)} МБ (Δ ${dHeap >= 0 ? '+' : ''}${fmtMb(dHeap)} МБ, мин=${fmtMb(minHeap)}, макс=${fmtMb(maxHeap)}, лимит=${fmtMb(memEnd.limit)} МБ, GC-сбросов=${gcDrops})`);
        } else {
          lines.push('JS Heap: performance.memory недоступен в этом браузере');
        }
        lines.push(`DOM старт->финиш: узлов ${domStart.nodes}->${domEnd.nodes}, тайлов ${domStart.tiles}->${domEnd.tiles} (загр=${domEnd.loadedTiles}, ожид=${domEnd.pendingTiles}), маркеров ${domStart.markers}->${domEnd.markers}`);
        lines.push(`Холсты <canvas>: ${domStart.canvases}->${domEnd.canvases} шт., буфер ~${fmtBytes(domStart.canvasBytes)}->${fmtBytes(domEnd.canvasBytes)} (макс ${domEnd.maxCanvas})`);
        lines.push(`DOM-мутации: всего=${totalMutations} (childList=${totalChildMuts}, attr=${totalAttrMuts})`);
        const topMutTargets = Array.from(mutTargets.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
        if (topMutTargets.length) {
          lines.push(`Топ мутируемых узлов: ${topMutTargets.map(([k, v]) => `${k}×${v}`).join(' | ')}`);
        }
        lines.push(`Wikimapia объектов: в памяти=${modEnd.wmCount}, на экране=${modEnd.wmShown} | Карта: move=${mapMoveEvents}, zoom=${mapZoomEvents}, layerChg=${mapLayerChanges}`);
        if (modEnd.hub) {
          lines.push(`TileHub: workers=${modEnd.hub.workerCount}, DEM=${modEnd.hub.demTiles} (${modEnd.hub.demMb} МБ), Water=${modEnd.hub.waterTiles}`);
        }
        if (modEnd.dem) {
          lines.push(`DEM: raw=${modEnd.dem.rawSize}, padded=${modEnd.dem.paddedWeight}/${modEnd.dem.paddedMaxWeight}, inFlight=${modEnd.dem.demInFlight}/${modEnd.dem.paddedInFlight}, q(asm=${modEnd.dem.queues?.asm},in=${modEnd.dem.queues?.incoming})`);
        }
        if (modEnd.osm) {
          lines.push(`OSM: mvt=${modEnd.osm.mvtSize}, omt=${modEnd.osm.omtSize}, queue=${modEnd.osm.renderQueue}, roadTiles=${modEnd.osm.roadTiles}, labelTiles=${modEnd.osm.labelTiles}`);
        }
        if (modEnd.canopy) {
          lines.push(`Canopy: data=${modEnd.canopy.dataSize}, sprites=${modEnd.canopy.spriteCount} (${fmtBytes(modEnd.canopy.spriteBytes)}), queue=${modEnd.canopy.renderQueue}`);
        }
        lines.push('');

        lines.push('[5. ВРЕМЯ ВЫЗОВА ОСНОВНЫХ ФУНКЦИЙ]');
        const hookEntries = Object.entries(hookStats);
        if (!hookEntries.length) {
          lines.push('Перехваченные функции не вызывались.');
        } else {
          hookEntries
            .sort((a, b) => b[1].totalMs - a[1].totalMs)
            .forEach(([name, st]) => {
              const avg = st.calls ? (st.totalMs / st.calls).toFixed(2) : '0.00';
              lines.push(`  • ${name}: вызовов=${st.calls}, сумма=${st.totalMs.toFixed(1)}ms, ср=${avg}ms, макс=${st.maxMs.toFixed(1)}ms, >=8ms=${st.slow}`);
            });
        }
        lines.push('');

        lines.push(`[6. СЕТЬ И LAYERDIAG (fetch=${totalFetchReqs}, errs=${totalFetchErrs}, resources=${totalResReqs})]`);
        if (fetchHosts.size) {
          lines.push('Fetch по хостам:');
          Array.from(fetchHosts.entries())
            .sort((a, b) => b[1].count - a[1].count)
            .forEach(([host, st]) => {
              const avg = st.count ? Math.round(st.sumMs / st.count) : 0;
              lines.push(`  • ${host}: req=${st.count} (ok=${st.ok}, err=${st.err}), ср=${avg}ms, макс=${Math.round(st.maxMs)}ms`);
            });
        }
        if (resourceHosts.size) {
          lines.push('ResourceTiming по хостам:');
          Array.from(resourceHosts.entries())
            .sort((a, b) => b[1].count - a[1].count)
            .slice(0, 12)
            .forEach(([host, st]) => {
              const avg = st.count ? Math.round(st.sumMs / st.count) : 0;
              lines.push(`  • ${host} [${Array.from(st.types).join(',')}]: ${st.count} шт, ср=${avg}ms, макс=${Math.round(st.maxMs)}ms, трафик=${fmtBytes(st.bytes)}`);
            });
        }
        if (layerDiagCounts.size) {
          lines.push('События WM.layerDiag:');
          Array.from(layerDiagCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .forEach(([k, v]) => lines.push(`  • ${k}: ${v}`));
        }
        lines.push('');

        if (errorsList.length || warningsList.length) {
          lines.push(`[7. ОШИБКИ (${errorsList.length}) И ПРЕДУПРЕЖДЕНИЯ (${warningsList.length})]`);
          errorsList.forEach(e => lines.push(`  [ERR +${e.t}ms] ${e.msg}`));
          warningsList.slice(0, 15).forEach(w => lines.push(`  [WARN +${w.t}ms] ${w.msg}`));
          lines.push('');
        }

        lines.push(`[8. ХРОНОЛОГИЯ ЗНАЧИМЫХ СОБЫТИЙ (${timeline.length})]`);
        if (!timeline.length) {
          lines.push('Значимых аномалий/событий за 8 сек не зафиксировано.');
        } else {
          timeline.forEach(ev => {
            lines.push(`  +${String(ev.t).padStart(4, '0')}ms [${ev.kind}] ${ev.msg}`);
          });
        }

        const reportText = lines.join('\n');
        const summary = {
          avgFps,
          minFps,
          maxFrameMs,
          longTasksCount: totalLongTasks,
          domEndNodes: domEnd.nodes,
          domEndTiles: domEnd.tiles,
          netCount: Math.max(totalFetchReqs, totalResReqs),
          errorsCount: errorsList.length + totalFetchErrs
        };

        activeSession = null;
        openModal(reportText, summary);
      }
    };

    if (WM.ui && WM.ui.showToast) {
      WM.ui.showToast('🔴 Запись производительности запущена на 8 секунд — подвигайте карту!', 2400);
    }
  }

  function stopRecording(abortedEarly = false) {
    if (activeSession) {
      activeSession.stop(abortedEarly);
    }
  }

  // =========================================================================
  // 5-СЕКУНДНОЕ УДЕРЖАНИЕ НА НАДПИСИ «МАСШТАБ КАРТЫ» В ПРАВОМ МЕНЮ
  // =========================================================================
  function cancelHold() {
    if (!activeHold) return;
    const h = activeHold;
    activeHold = null;
    if (h.rafId) cancelAnimationFrame(h.rafId);
    if (h.timerId) clearTimeout(h.timerId);
    window.removeEventListener('pointermove', h.onMove, true);
    window.removeEventListener('pointerup', h.onEnd, true);
    window.removeEventListener('pointercancel', h.onEnd, true);
    if (h.el) {
      h.el.classList.remove('is-holding');
      if (h.barEl) h.barEl.style.width = '0%';
      if (h.textEl && h.baseText) h.textEl.textContent = h.baseText;
    }
  }

  function bindZoomLabelHold(zoomEl) {
    if (!zoomEl || zoomEl._perfHoldBound) return;
    zoomEl._perfHoldBound = true;

    const baseText = zoomEl.textContent;
    zoomEl.textContent = '';

    const textSpan = document.createElement('span');
    textSpan.className = 'map-ctx-zoom-text';
    textSpan.textContent = baseText;

    const barSpan = document.createElement('span');
    barSpan.className = 'map-ctx-zoom-bar';

    zoomEl.append(textSpan, barSpan);

    zoomEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    zoomEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();

      if (isRecording) {
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('⏳ Логирование уже выполняется');
        return;
      }

      cancelHold();

      const startX = e.clientX;
      const startY = e.clientY;
      const downAt = performance.now();

      const state = {
        el: zoomEl,
        textEl: textSpan,
        barEl: barSpan,
        baseText,
        rafId: 0,
        timerId: 0,
        onMove: null,
        onEnd: null
      };

      const tick = (now) => {
        if (activeHold !== state) return;
        const elapsed = now - downAt;
        if (elapsed >= HOLD_VISUAL_DELAY_MS) {
          zoomEl.classList.add('is-holding');
          const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
          barSpan.style.width = pct.toFixed(1) + '%';
          if (elapsed >= 1000) {
            const left = Math.max(1, Math.ceil((HOLD_DURATION_MS - elapsed) / 1000));
            textSpan.textContent = `${baseText} · ⏱️ лог через ${left}с`;
          }
        }
        if (elapsed < HOLD_DURATION_MS) {
          state.rafId = requestAnimationFrame(tick);
        }
      };

      state.onMove = (ev) => {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > HOLD_MOVE_TOLERANCE_PX) {
          cancelHold();
        }
      };
      state.onEnd = () => {
        cancelHold();
      };

      state.timerId = setTimeout(() => {
        if (activeHold !== state) return;
        cancelHold();
        if (navigator.vibrate) {
          try { navigator.vibrate([40, 40, 60]); } catch (err) {}
        }
        if (WM.contextMenu && WM.contextMenu.close) {
          WM.contextMenu.close(false);
        }
        startRecording(RECORD_DURATION_MS);
      }, HOLD_DURATION_MS);

      activeHold = state;
      window.addEventListener('pointermove', state.onMove, true);
      window.addEventListener('pointerup', state.onEnd, true);
      window.addEventListener('pointercancel', state.onEnd, true);
      zoomEl.addEventListener('pointerleave', (ev) => {
        if (ev.pointerType === 'mouse') cancelHold();
      }, { once: true });

      state.rafId = requestAnimationFrame(tick);
    });
  }

  WM.perfLogger = {
    bindZoomLabelHold,
    cancelHold,
    startRecording,
    stopRecording,
    isRecording: () => isRecording,
    isModalOpen,
    closeModal,
    getLastReport: () => lastReportText
  };
})();
