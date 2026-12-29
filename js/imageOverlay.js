(function () {
  const WM = window.WM = window.WM || {};

  const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;        // 25 МБ (цельная картинка)
  const MAX_IMAGE_PIXELS = 4096 * 4096;                // ~16.7 Мп (цельная картинка)
  const MAX_TILED_FILE_SIZE_BYTES = 150 * 1024 * 1024; // 150 МБ (нарезка на тайлы)
  const MAX_TILED_IMAGE_PIXELS = 16384 * 16384;        // ~268 Мп (нарезка на тайлы)
  const DEFAULT_TILE_SIZE = 512;
  const MAX_VISIBLE_LOCAL_TILES = 120;
  const METERS_PER_DEG_LAT = 111320;
  const MAX_ACTIVE_KML_TILES = 200;
  const KML_IMG_CACHE_MAX = 360;  // LRU-кэш Image-фрагментов KML (чуть больше лимита в 300 видимых)
  const MIN_TILE_DISPLAY_PX = 44; // Тайлы мельче 44px не рендерим (защита от лагов на мелком зуме)

  const ETOMESTO_YANDEX_PROXY = 'https://functions.yandexcloud.net/d4e100u26krnn0mkl3ma';
  const ETOMESTO_CF_PROXY = 'https://weather-soil-proxy.sylar1907942.workers.dev';
  const ETOMESTO_STEP_OVERLAP = 0.85;
  const ETOMESTO_QUEUE_DELAY_MS = 1000;
  const ETOMESTO_MAX_STEPS_PER_RUN = 90;

  const etomestoExpandJobs = new Map(); // overlayId -> { abortController, active, stepsDone, maxSteps, addedTiles }
  let etomestoHudOverlayId = null;

  let map = null;
  let db = null;
  const overlays = new Map();
  let activeOverlayId = null;
  let moveStepMeters = 5;

  // =========================================================================
  // ВЫСОКОСКОРОСТНОЙ СЛОЙ МНОГОТАЙЛОВЫХ КАРТ (KML / ETOMESTO)
  // =========================================================================
  // =========================================================================
  // ВЫСОКОСКОРОСТНОЙ СЛОЙ МНОГОТАЙЛОВЫХ КАРТ (KML / ETOMESTO) — ЕДИНЫЙ CANVAS
  // =========================================================================
  const KmlTileLayer = L.Layer.extend({
    options: {
      opacity: 0.85,
      pane: 'overlayPane',
      blendMode: 'normal',
      name: 'Карта KML'
    },

    initialize: function (tiles, totalBounds, options) {
      L.setOptions(this, options);
      const rawTiles = Array.isArray(tiles) ? tiles : [];
      this._tiles = [];
      this._hrefSet = new Set();
      this._totalBounds = L.latLngBounds(totalBounds);

      this._imgCache = new Map();     // href -> HTMLImageElement (LRU)
      this._pendingImgs = new Map();  // href -> HTMLImageElement (в загрузке)
      this._neededHrefs = new Set();
      this._visibleTiles = [];

      this._grid = new Map();
      this._gridStep = 0.05; // ~5 км ячейка индекса
      this._animFrame = 0;
      this._drawFrame = 0;
      this._placeholder = null;
      this._canvas = null;
      this._isOverview = false;
      this._tileZoom = undefined;
      this._origin = null;
      this._anchorLatLng = null;
      this._canvasCssW = 0;
      this._canvasCssH = 0;

      // Построение пространственного индекса для мгновенного поиска (O(1))
      for (let i = 0; i < rawTiles.length; i++) {
        const t = rawTiles[i];
        if (this._indexTile(t)) {
          this._tiles.push(t);
        }
      }
    },

    _indexTile: function (t) {
      if (!t || !t.href || !Array.isArray(t.bounds) || t.bounds.length < 2) return false;
      if (this._hrefSet.has(t.href)) return false;

      const s = Number(t.bounds[0][0]), w = Number(t.bounds[0][1]);
      const n = Number(t.bounds[1][0]), e = Number(t.bounds[1][1]);
      if (!isFinite(s) || !isFinite(w) || !isFinite(n) || !isFinite(e)) return false;

      this._hrefSet.add(t.href);
      t.bbox = { s, w, n, e };
      t._llBounds = L.latLngBounds([[s, w], [n, e]]);
      t._center = L.latLng((s + n) / 2, (w + e) / 2);

      const minX = Math.floor((w + 180) / this._gridStep);
      const maxX = Math.floor((e + 180) / this._gridStep);
      const minY = Math.floor((s + 90) / this._gridStep);
      const maxY = Math.floor((n + 90) / this._gridStep);

      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const key = (x * 100000) + y;
          let cell = this._grid.get(key);
          if (!cell) { cell = []; this._grid.set(key, cell); }
          cell.push(t);
        }
      }
      return true;
    },

    mergeTiles: function (newTiles) {
      if (!Array.isArray(newTiles) || !newTiles.length) {
        return { addedCount: 0, totalCount: this._tiles.length };
      }
      let addedCount = 0;
      for (let i = 0; i < newTiles.length; i++) {
        const raw = newTiles[i];
        if (!raw || !raw.href || this._hrefSet.has(raw.href)) continue;
        const t = {
          href: raw.href,
          bounds: raw.bounds,
          rotation: raw.rotation || 0
        };
        if (this._indexTile(t)) {
          this._tiles.push(t);
          if (this._totalBounds && typeof this._totalBounds.extend === 'function') {
            this._totalBounds.extend(t._llBounds);
          } else {
            this._totalBounds = L.latLngBounds(t._llBounds.getSouthWest(), t._llBounds.getNorthEast());
          }
          addedCount++;
        }
      }
      if (addedCount > 0 && this._map) {
        this._update();
      }
      return { addedCount, totalCount: this._tiles.length };
    },

    onAdd: function (map) {
      this._map = map;
      const targetPane = this.getPane();

      // Контейнер с leaflet-zoom-animated для аппаратного скейлинга единого canvas
      this._container = L.DomUtil.create('div', 'leaflet-layer leaflet-zoom-animated wm-kml-tiles-container');
      this._container.style.position = 'absolute';
      this._container.style.pointerEvents = 'none';
      this._container.style.opacity = this.options.opacity;
      this._container.style.transformOrigin = '0 0';

      targetPane.appendChild(this._container);
      this._ensureCanvas();
      this._applyBlendMode();

      map.on('moveend zoomend', this._scheduleUpdate, this);
      this._update();
    },

    _ensureCanvas: function () {
      if (!this._canvas && this._container) {
        this._canvas = L.DomUtil.create('canvas', 'wm-kml-tiles-canvas', this._container);
        this._canvas.style.position = 'absolute';
        this._canvas.style.left = '0';
        this._canvas.style.top = '0';
        this._canvas.style.pointerEvents = 'none';
      }
      return this._canvas;
    },

    _applyBlendMode: function () {
      const mode = (this.options.blendMode && this.options.blendMode !== 'normal') ? this.options.blendMode : '';
      const pane = this.getPane && this.getPane();
      if (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') {
        pane.style.mixBlendMode = mode;
        if (this._container) this._container.style.mixBlendMode = '';
      } else if (this._container) {
        this._container.style.mixBlendMode = mode;
      }
    },

    setBlendMode: function (mode) {
      this.options.blendMode = mode || 'normal';
      this._applyBlendMode();
      return this;
    },

    onRemove: function (map) {
      if (this._animFrame) {
        cancelAnimationFrame(this._animFrame);
        this._animFrame = 0;
      }
      if (this._drawFrame) {
        cancelAnimationFrame(this._drawFrame);
        this._drawFrame = 0;
      }
      map.off('moveend zoomend', this._scheduleUpdate, this);
      this._clearAll();
      this._imgCache.clear();
      if (this._canvas) {
        this._canvas.width = 0;
        this._canvas.height = 0;
        this._canvas = null;
      }
      this._removePlaceholder();
      if (this._container && this._container.parentNode) {
        this._container.parentNode.removeChild(this._container);
      }
    },

    getEvents: function () {
      return {
        zoom: this._onPinchZoom,     // Аппаратное масштабирование при щипке
        zoomanim: this._animateZoom, // Плавный зум кнопками и дабл-тапом
        viewreset: this._onViewReset
      };
    },

    _onPinchZoom: function () {
      if (!this._container || !this._map || !this._anchorLatLng || this._tileZoom === undefined) return;
      const scale = this._map.getZoomScale(this._map.getZoom(), this._tileZoom);
      const offset = this._map.latLngToLayerPoint(this._anchorLatLng);
      L.DomUtil.setTransform(this._container, offset, scale);
    },

    _animateZoom: function (e) {
      if (!this._container || !this._map || !this._anchorLatLng || this._tileZoom === undefined) return;
      const scale = this._map.getZoomScale(e.zoom, this._tileZoom);
      const offset = this._map._latLngToNewLayerPoint(this._anchorLatLng, e.zoom, e.center);
      L.DomUtil.setTransform(this._container, offset, scale);
    },

    _onViewReset: function () {
      this._update();
    },

    _scheduleUpdate: function () {
      if (this._animFrame) cancelAnimationFrame(this._animFrame);
      this._animFrame = requestAnimationFrame(() => {
        this._animFrame = 0;
        this._update();
      });
    },

    _scheduleDraw: function () {
      if (this._drawFrame) return;
      this._drawFrame = requestAnimationFrame(() => {
        this._drawFrame = 0;
        this._drawCanvas();
      });
    },

    _getCachedImg: function (href) {
      if (!this._imgCache.has(href)) return null;
      const img = this._imgCache.get(href);
      this._imgCache.delete(href);
      this._imgCache.set(href, img);
      return img;
    },

    _setCachedImg: function (href, img) {
      if (this._imgCache.has(href)) this._imgCache.delete(href);
      this._imgCache.set(href, img);
      while (this._imgCache.size > KML_IMG_CACHE_MAX) {
        const oldestKey = this._imgCache.keys().next().value;
        this._imgCache.delete(oldestKey);
      }
    },

    _showPlaceholder: function () {
      this._isOverview = true;
      this._clearAll();

      if (!this._placeholder) {
        this._placeholder = L.DomUtil.create('div', 'wm-kml-placeholder', this._container);

        const inner = L.DomUtil.create('div', 'wm-kml-placeholder-inner', this._placeholder);
        inner.innerHTML = `
          <div class="wm-kml-placeholder-icon">📜</div>
          <div class="wm-kml-placeholder-title">${escapeHtml(this.options.name || 'Карта KML')}</div>
          <div class="wm-kml-placeholder-hint">🔍 Приблизьте для просмотра</div>
        `;

        L.DomEvent.on(this._placeholder, 'click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (this._map) {
            this._map.fitBounds(this._totalBounds, { padding: [40, 40], maxZoom: 15 });
          }
        });
      }

      this._placeholder.style.display = 'flex';
      this._positionPlaceholder();
    },

    _positionPlaceholder: function () {
      if (!this._placeholder || !this._map || !this._origin) return;
      const p1 = this._map.latLngToLayerPoint(this._totalBounds.getNorthWest()).subtract(this._origin);
      const p2 = this._map.latLngToLayerPoint(this._totalBounds.getSouthEast()).subtract(this._origin);
      L.DomUtil.setPosition(this._placeholder, p1);
      this._placeholder.style.width = Math.max(1, Math.ceil(p2.x - p1.x)) + 'px';
      this._placeholder.style.height = Math.max(1, Math.ceil(p2.y - p1.y)) + 'px';
    },

    _removePlaceholder: function () {
      this._isOverview = false;
      if (this._placeholder) {
        if (this._placeholder.parentNode) {
          this._placeholder.parentNode.removeChild(this._placeholder);
        }
        this._placeholder = null;
      }
    },

    _update: function () {
      if (!this._map || !this._container) return;

      const mapBounds = this._map.getBounds();
      if (!mapBounds.intersects(this._totalBounds)) {
        this._clearAll();
        this._removePlaceholder();
        return;
      }

      // Проверка масштаба по первому тайлу
      const sampleTile = this._tiles[0];
      let isTooFar = false;
      if (sampleTile) {
        const pNW = this._map.latLngToLayerPoint(sampleTile._llBounds.getNorthWest());
        const pSE = this._map.latLngToLayerPoint(sampleTile._llBounds.getSouthEast());
        const sizePx = Math.max(Math.abs(pSE.x - pNW.x), Math.abs(pSE.y - pNW.y));
        if (sizePx < MIN_TILE_DISPLAY_PX) {
          isTooFar = true;
        }
      }

      if (isTooFar) {
        this._tileZoom = this._map.getZoom();
        this._anchorLatLng = this._totalBounds.getNorthWest();
        this._origin = this._map.latLngToLayerPoint(this._anchorLatLng);
        L.DomUtil.setTransform(this._container, this._origin, 1);
        this._showPlaceholder();
        return;
      }

      const b = mapBounds.pad(0.1);
      const minX = Math.floor((b.getWest() + 180) / this._gridStep);
      const maxX = Math.floor((b.getEast() + 180) / this._gridStep);
      const minY = Math.floor((b.getSouth() + 90) / this._gridStep);
      const maxY = Math.floor((b.getNorth() + 90) / this._gridStep);

      const neededTiles = [];
      const seen = new Set();

      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const cell = this._grid.get((x * 100000) + y);
          if (!cell) continue;

          for (let i = 0; i < cell.length; i++) {
            const t = cell[i];
            if (!t.href || seen.has(t.href)) continue;
            seen.add(t.href);

            if (b.intersects(t._llBounds)) {
              neededTiles.push(t);
            }
          }
        }
      }

      if (neededTiles.length > 300) {
        this._tileZoom = this._map.getZoom();
        this._anchorLatLng = this._totalBounds.getNorthWest();
        this._origin = this._map.latLngToLayerPoint(this._anchorLatLng);
        L.DomUtil.setTransform(this._container, this._origin, 1);
        this._showPlaceholder();
        return;
      }

      if (this._isOverview) {
        this._removePlaceholder();
      }

      // Якорим контейнер к левому верхнему углу вьюпорта с запасом 10%
      const mapSize = this._map.getSize();
      const padX = Math.round(mapSize.x * 0.1);
      const padY = Math.round(mapSize.y * 0.1);
      const topLeftLayerPt = this._map.containerPointToLayerPoint([-padX, -padY]);

      this._tileZoom = this._map.getZoom();
      this._anchorLatLng = this._map.layerPointToLatLng(topLeftLayerPt);
      this._origin = this._map.latLngToLayerPoint(this._anchorLatLng);
      this._canvasCssW = Math.max(1, mapSize.x + padX * 2);
      this._canvasCssH = Math.max(1, mapSize.y + padY * 2);

      L.DomUtil.setTransform(this._container, this._origin, 1);

      const neededHrefs = seen;
      this._neededHrefs = neededHrefs;
      this._visibleTiles = neededTiles;

      // Отменяем незагруженные фрагменты, которые вышли за границы экрана
      for (const [href, img] of this._pendingImgs) {
        if (!neededHrefs.has(href)) {
          img.onload = null;
          img.onerror = null;
          img.src = '';
          this._pendingImgs.delete(href);
        }
      }

      // Догружаем отсутствующие в LRU-кэше фрагменты
      for (let i = 0; i < neededTiles.length; i++) {
        const t = neededTiles[i];
        if (!this._getCachedImg(t.href) && !this._pendingImgs.has(t.href)) {
          this._loadTile(t);
        }
      }

      // Сразу рисуем уже закэшированные фрагменты (без мерцания при сдвиге)
      this._drawCanvas();
    },

    _loadTile: function (t) {
      const img = new Image();
      img.decoding = 'async';
      // crossOrigin не ставим: drawImage без чтения пикселей работает без CORS

      this._pendingImgs.set(t.href, img);

      img.onload = () => {
        this._pendingImgs.delete(t.href);
        if (img.naturalWidth > 0) {
          this._setCachedImg(t.href, img);
        }
        if (this._map && !this._isOverview && this._neededHrefs.has(t.href)) {
          this._scheduleDraw();
        }
      };

      img.onerror = () => {
        this._pendingImgs.delete(t.href);
      };

      img.src = t.href;
    },

    _drawCanvas: function () {
      if (!this._map || !this._origin || this._isOverview) return;
      // Во время анимации зума не перерисовываем — ждём zoomend -> _update()
      if (this._tileZoom === undefined || this._map.getZoom() !== this._tileZoom) return;

      const canvas = this._ensureCanvas();
      if (!canvas) return;

      const cssW = Math.max(1, this._canvasCssW || 1);
      const cssH = Math.max(1, this._canvasCssH || 1);
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxCanvasDim = 4096;
      if (cssW * dpr > maxCanvasDim || cssH * dpr > maxCanvasDim) {
        dpr = Math.max(1, Math.min(maxCanvasDim / cssW, maxCanvasDim / cssH));
      }

      const pxW = Math.max(1, Math.round(cssW * dpr));
      const pxH = Math.max(1, Math.round(cssH * dpr));

      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
        canvas.style.width = cssW + 'px';
        canvas.style.height = cssH + 'px';
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pxW, pxH);
      ctx.setTransform(pxW / cssW, 0, 0, pxH / cssH, 0, 0);
      ctx.imageSmoothingEnabled = true;

      const tiles = this._visibleTiles;
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        const img = this._getCachedImg(t.href);
        if (!img || !img.complete || img.naturalWidth === 0) continue;

        const p1 = this._map.latLngToLayerPoint(t._llBounds.getNorthWest()).subtract(this._origin);
        const p2 = this._map.latLngToLayerPoint(t._llBounds.getSouthEast()).subtract(this._origin);

        const x = Math.floor(p1.x);
        const y = Math.floor(p1.y);
        const w = Math.max(1, Math.ceil(p2.x) - x);
        const h = Math.max(1, Math.ceil(p2.y) - y);

        if (t.rotation) {
          const cx = x + w / 2;
          const cy = y + h / 2;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(-t.rotation * Math.PI / 180);
          ctx.drawImage(img, -w / 2, -h / 2, w, h);
          ctx.restore();
        } else {
          ctx.drawImage(img, x, y, w, h);
        }
      }
    },

    _clearAll: function () {
      if (this._drawFrame) {
        cancelAnimationFrame(this._drawFrame);
        this._drawFrame = 0;
      }
      this._neededHrefs.clear();
      this._visibleTiles = [];

      for (const [, img] of this._pendingImgs) {
        img.onload = null;
        img.onerror = null;
        img.src = '';
      }
      this._pendingImgs.clear();

      if (this._canvas) {
        this._canvas.width = 1;
        this._canvas.height = 1;
        this._canvas.style.width = '1px';
        this._canvas.style.height = '1px';
      }
    },

    setOpacity: function (opacity) {
      this.options.opacity = opacity;
      if (this._container) this._container.style.opacity = opacity;
      return this;
    },

    getBounds: function () {
      return this._totalBounds;
    }
  });

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  // =========================================================================
  // ЭТОМЕСТО: ПАРСИНГ ССЫЛОК, ГЕНЕРАЦИЯ MAP.KML, ЗАГРУЗКА С ПРОКСИ И BFS-СКЛЕЙКА
  // =========================================================================
  function parseEtomestoUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    let candidate = rawUrl.trim();
    if (!candidate) return null;
    if (!/^https?:\/\//i.test(candidate)) {
      if (/^(?:www\.)?etomesto\.(?:com|ru)\b/i.test(candidate)) {
        candidate = 'https://' + candidate;
      } else {
        return null;
      }
    }

    let u;
    try {
      u = new URL(candidate);
    } catch (e) {
      return null;
    }

    const hostMatch = (u.hostname || '').match(/^(?:www\.)?(etomesto\.(?:com|ru))$/i);
    if (!hostMatch) return null;
    const host = hostMatch[1].toLowerCase();

    const parseNum = (val) => {
      if (val == null || val === '') return null;
      const num = parseFloat(String(val).replace(',', '.'));
      return isFinite(num) ? num : null;
    };

    const rawLat = parseNum(u.searchParams.get('y'));
    const rawLng = parseNum(u.searchParams.get('x'));
    const lat = (rawLat !== null && Math.abs(rawLat) <= 90) ? rawLat : null;
    const lng = (rawLng !== null && Math.abs(rawLng) <= 180) ? rawLng : null;

    // 1. Прямая ссылка map.kml?map=<slug>&x=...&y=...
    if (/\/map\.kml$/i.test(u.pathname || '')) {
      const slug = (u.searchParams.get('map') || '').trim();
      if (!slug) return null;
      return {
        slug,
        host,
        lat,
        lng,
        isDirectKml: true
      };
    }

    // 2. Обычная ссылка вида /map-<slug>/
    const pathMatch = (u.pathname || '').match(/^\/map-([^/?#]+)/i);
    if (pathMatch && pathMatch[1]) {
      return {
        slug: decodeURIComponent(pathMatch[1]).trim(),
        host,
        lat,
        lng,
        isDirectKml: false
      };
    }

    return null;
  }

  function extractEtomestoSlug(parsedOrItem) {
    if (!parsedOrItem) return '';
    if (typeof parsedOrItem === 'string') {
      const m = parsedOrItem.trim().match(/^EtoMesto\s*-\s*([^\s\[\]]+)/i);
      return m && m[1] ? m[1].trim() : '';
    }
    if (typeof parsedOrItem === 'object') {
      if (typeof parsedOrItem.etomestoSlug === 'string' && parsedOrItem.etomestoSlug.trim()) {
        return parsedOrItem.etomestoSlug.trim();
      }
      if (typeof parsedOrItem.name === 'string') {
        const m = parsedOrItem.name.trim().match(/^EtoMesto\s*-\s*([^\s\[\]]+)/i);
        if (m && m[1]) return m[1].trim();
      }
    }
    return '';
  }

  function extractEtomestoHost(item) {
    if (item && typeof item.etomestoHost === 'string' && /^etomesto\.(com|ru)$/i.test(item.etomestoHost.trim())) {
      return item.etomestoHost.trim().toLowerCase();
    }
    if (item && Array.isArray(item.tiles) && item.tiles.length) {
      for (let i = 0; i < Math.min(5, item.tiles.length); i++) {
        const href = item.tiles[i] && item.tiles[i].href;
        if (typeof href === 'string') {
          const m = href.match(/^https?:\/\/(?:www\.)?(etomesto\.(?:com|ru))\//i);
          if (m && m[1]) return m[1].toLowerCase();
        }
      }
    }
    return 'etomesto.com';
  }

  function buildEtomestoKmlUrl(slug, lat, lng, host = 'etomesto.com') {
    const cleanHost = (/^etomesto\.(com|ru)$/i.test(String(host || '').trim()))
      ? String(host).trim().toLowerCase()
      : 'etomesto.com';
    const latNum = isFinite(Number(lat)) ? Number(lat) : 0;
    const lngNum = isFinite(Number(lng)) ? Number(lng) : 0;
    return `https://${cleanHost}/map.kml?map=${encodeURIComponent(slug)}&x=${lngNum.toFixed(6)}&y=${latNum.toFixed(6)}&xd=0.000000&yd=0.000000`;
  }

  function validateEtomestoKmlText(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;
    let text = rawText.trim();
    if (!text) return null;

    if (text.startsWith('{')) {
      try {
        const json = JSON.parse(text);
        if (json && typeof json.contents === 'string') {
          text = json.contents.trim();
        } else if (json && json.error) {
          return null;
        }
      } catch (e) {}
    }

    if (/^\s*(?:<!doctype\s+html|<html[\s>])/i.test(text)) return null;
    if (!/<kml[\s>]/i.test(text)) return null;
    if (/(?:captcha|капча|attention required|access denied)/i.test(text) && !/<Document[\s>]/i.test(text)) {
      return null;
    }
    return text;
  }

  function isApkOrWebViewRuntime() {
    return (typeof window.Capacitor !== 'undefined') || /wv|Android.*Version\/[0-9.]+/i.test(navigator.userAgent);
  }

  async function fetchEtomestoKmlDirect(url, signal, timeoutMs = 12000) {
    if (signal && signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const CapHttp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
    if (CapHttp && typeof CapHttp.request === 'function') {
      const res = await CapHttp.request({
        method: 'GET',
        url,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: 'text'
      });
      if (signal && signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (!res || res.status < 200 || res.status >= 300) {
        throw new Error(`HTTP ${res ? res.status : 0}`);
      }
      const raw = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
      const valid = validateEtomestoKmlText(raw);
      if (!valid) throw new Error('Ответ не является корректным KML');
      return valid;
    }

    return await fetchTextWithTimeout(url, signal, timeoutMs);
  }

  async function fetchTextWithTimeout(targetUrl, outerSignal, timeoutMs = 12000) {
    const ctl = new AbortController();
    let timedOut = false;
    const onAbort = () => ctl.abort();
    if (outerSignal) {
      if (outerSignal.aborted) throw new DOMException('Aborted', 'AbortError');
      outerSignal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);

    try {
      const res = await fetch(targetUrl, { signal: ctl.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const text = await res.text();
      const valid = validateEtomestoKmlText(text);
      if (!valid) {
        throw new Error('Ответ не содержит корректный KML');
      }
      return valid;
    } catch (err) {
      if (outerSignal && outerSignal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (timedOut) {
        throw new Error(`Таймаут (${Math.round(timeoutMs / 1000)} с)`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onAbort);
    }
  }

  async function fetchEtomestoKml(url, signal) {
    if (signal && signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const enc = encodeURIComponent(url);
    const isApk = isApkOrWebViewRuntime();

    // В APK/WebView сначала пробуем напрямую
    if (isApk) {
      try {
        return await fetchEtomestoKmlDirect(url, signal, 10000);
      } catch (err) {
        if (signal && signal.aborted) throw err;
      }
    }

    // Основные прокси проекта (совместимый формат ?url= как в soil.js / wmWrite.js)
    try {
      return await Promise.any([
        fetchTextWithTimeout(`${ETOMESTO_YANDEX_PROXY}?url=${enc}`, signal, 11000),
        fetchTextWithTimeout(`${ETOMESTO_CF_PROXY}?url=${enc}`, signal, 11000)
      ]);
    } catch (err) {
      if (signal && signal.aborted) throw err;
    }

    // Резервные публичные CORS-прокси
    try {
      return await Promise.any([
        fetchTextWithTimeout(`https://corsproxy.io/?url=${enc}`, signal, 12000),
        fetchTextWithTimeout(`https://allorigins.hexlet.app/raw?url=${enc}`, signal, 12000),
        fetchTextWithTimeout(`https://api.codetabs.com/v1/proxy?quest=${enc}`, signal, 12000)
      ]);
    } catch (err) {
      if (signal && signal.aborted) throw err;
      throw new Error('Не удалось скачать map.kml с ЭтоМесто (прокси или сервер недоступны)');
    }
  }

  async function fetchAndParseEtomestoChunk(url, signal) {
    const kmlText = await fetchEtomestoKml(url, signal);
    const parsed = parseKmlGroundOverlay(kmlText);
    if (parsed && parsed.isMultiTile && Array.isArray(parsed.tiles) && parsed.tiles.length > 0) {
      return {
        empty: false,
        name: parsed.name || '',
        tiles: parsed.tiles,
        bounds: parsed.bounds,
        center: parsed.center,
        widthMeters: parsed.widthMeters,
        heightMeters: parsed.heightMeters
      };
    }
    return { empty: true, tiles: [], name: '' };
  }

  function syncMultiTileItemFromLayer(item) {
    if (!item || !item.layer || !item.layer._totalBounds) return;
    const b = item.layer._totalBounds;
    const s = b.getSouth(), w = b.getWest(), n = b.getNorth(), e = b.getEast();
    item.bounds = [[s, w], [n, e]];
    item.center = L.latLng((s + n) / 2, (w + e) / 2);
    item.heightMeters = Math.abs(n - s) * METERS_PER_DEG_LAT;
    item.widthMeters = Math.abs(e - w) * getMetersPerDegLng(item.center.lat);
    item.tiles = item.layer._tiles.map(t => ({
      href: t.href,
      bounds: t.bounds,
      rotation: t.rotation || 0
    }));
  }

  function abortableSleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function emitEtomestoStateChange() {
    try {
      window.dispatchEvent(new CustomEvent('wm:etomesto-state'));
    } catch (e) {}
    if (typeof window.syncLayersControlExtras === 'function') {
      window.syncLayersControlExtras();
    }
    const listModal = document.getElementById('modal-overlays-list');
    if (listModal && listModal.classList.contains('open')) {
      openOverlaysListModal();
    }
  }

  function updateEtomestoExpandHud({ id, title, status, pct, mode = 'running' }) {
    const hud = document.getElementById('etomesto-expand-hud');
    if (!hud) return;
    const titleEl = document.getElementById('et-hud-title');
    const statusEl = document.getElementById('et-hud-status');
    const fillEl = document.getElementById('et-hud-progress-fill');
    const btnResume = document.getElementById('et-hud-resume');
    const btnStop = document.getElementById('et-hud-stop');
    const btnClose = document.getElementById('et-hud-close');

    if (mode === 'hidden') {
      hud.hidden = true;
      etomestoHudOverlayId = null;
      return;
    }

    etomestoHudOverlayId = id;
    hud.hidden = false;
    if (titleEl && title) titleEl.textContent = title;
    if (statusEl && status !== undefined) statusEl.textContent = status;
    if (fillEl && pct !== undefined) fillEl.style.width = `${Math.max(0, Math.min(100, pct))}%`;

    if (mode === 'running') {
      if (btnResume) btnResume.hidden = true;
      if (btnStop) btnStop.hidden = false;
      if (btnClose) btnClose.hidden = true;
    } else if (mode === 'paused') {
      if (btnResume) btnResume.hidden = false;
      if (btnStop) btnStop.hidden = true;
      if (btnClose) btnClose.hidden = false;
    } else {
      if (btnResume) btnResume.hidden = true;
      if (btnStop) btnStop.hidden = true;
      if (btnClose) btnClose.hidden = false;
    }
  }

  function initEtomestoExpandHud() {
    const hud = document.getElementById('etomesto-expand-hud');
    if (!hud || hud._etInited) return;
    hud._etInited = true;

    document.getElementById('et-hud-stop')?.addEventListener('click', () => {
      if (etomestoHudOverlayId) stopEtomestoExpand(etomestoHudOverlayId);
    });
    document.getElementById('et-hud-resume')?.addEventListener('click', () => {
      if (etomestoHudOverlayId) expandEtomestoOverlay(etomestoHudOverlayId);
    });
    document.getElementById('et-hud-close')?.addEventListener('click', () => {
      updateEtomestoExpandHud({ mode: 'hidden' });
    });
  }

  function isEtomestoExpanding(id) {
    const job = etomestoExpandJobs.get(id);
    return !!(job && job.active);
  }

  function stopEtomestoExpand(id) {
    const job = etomestoExpandJobs.get(id);
    if (!job || !job.active) return false;
    job.stoppedByUser = true;
    try { job.abortController.abort(); } catch (e) {}
    return true;
  }

  function estimateBlockSpanFromItem(item) {
    if (item && item.etomestoBlockSpan && item.etomestoBlockSpan.dLat > 0 && item.etomestoBlockSpan.dLng > 0) {
      return { ...item.etomestoBlockSpan };
    }
    if (item && Array.isArray(item.tiles) && item.tiles.length > 0 && item.tiles.length <= 750 && Array.isArray(item.bounds)) {
      const dLat = Math.abs(item.bounds[1][0] - item.bounds[0][0]);
      const dLng = Math.abs(item.bounds[1][1] - item.bounds[0][1]);
      if (dLat > 0.0005 && dLng > 0.0005) {
        return { dLat, dLng };
      }
    }
    if (item && Array.isArray(item.tiles) && item.tiles.length > 0) {
      const t0 = item.tiles[0];
      if (t0 && Array.isArray(t0.bounds)) {
        const tLat = Math.abs(t0.bounds[1][0] - t0.bounds[0][0]);
        const tLng = Math.abs(t0.bounds[1][1] - t0.bounds[0][1]);
        if (tLat > 0 && tLng > 0) {
          return { dLat: tLat * 16, dLng: tLng * 16 };
        }
      }
    }
    return { dLat: 0.06, dLng: 0.09 };
  }

  function isPointDeeplyCoveredByTiles(item, lat, lng, stepLat, stepLng) {
    if (!item || !item.layer || !item.layer._grid) return false;
    const probes = [
      [lat, lng],
      [lat + stepLat * 0.32, lng],
      [lat - stepLat * 0.32, lng],
      [lat, lng + stepLng * 0.32],
      [lat, lng - stepLng * 0.32]
    ];
    const grid = item.layer._grid;
    const gStep = item.layer._gridStep || 0.05;

    for (let p = 0; p < probes.length; p++) {
      const pLat = probes[p][0];
      const pLng = probes[p][1];
      const gx = Math.floor((pLng + 180) / gStep);
      const gy = Math.floor((pLat + 90) / gStep);
      const cell = grid.get(gx * 100000 + gy);
      if (!cell || !cell.length) return false;
      let hit = false;
      for (let i = 0; i < cell.length; i++) {
        const b = cell[i].bbox;
        if (b && pLat >= b.s && pLat <= b.n && pLng >= b.w && pLng <= b.e) {
          hit = true;
          break;
        }
      }
      if (!hit) return false;
    }
    return true;
  }

  async function expandEtomestoOverlay(id) {
    const item = overlays.get(id);
    if (!item || !item.isMultiTile || !item.layer) return null;

    const slug = extractEtomestoSlug(item);
    if (!slug) {
      WM.ui?.showToast?.('⚠️ Этот KML-слой не содержит идентификатора ЭтоМесто');
      return null;
    }

    if (isEtomestoExpanding(id)) {
      return null;
    }

    initEtomestoExpandHud();
    const host = extractEtomestoHost(item);
    const abortController = new AbortController();
    const signal = abortController.signal;

    // Если карта уже была завершена и пользователь запускает заново — начинаем с новой волны
    if (item.etomestoComplete && (!item.etomestoExpandState || !item.etomestoExpandState.queue || !item.etomestoExpandState.queue.length)) {
      item.etomestoComplete = false;
      item.etomestoExpandState = null;
    }

    let state = item.etomestoExpandState;
    if (!state || !Array.isArray(state.queue) || !state.queue.length) {
      const span = estimateBlockSpanFromItem(item);
      const stepLat = Math.max(0.002, span.dLat * ETOMESTO_STEP_OVERLAP);
      const stepLng = Math.max(0.002, span.dLng * ETOMESTO_STEP_OVERLAP);
      const seedLat = item.center ? item.center.lat : (map ? map.getCenter().lat : 55.75);
      const seedLng = item.center ? item.center.lng : (map ? map.getCenter().lng : 37.62);

      state = {
        seedLat,
        seedLng,
        stepLat,
        stepLng,
        visited: ['0,0'],
        queue: [
          { gx: 0, gy: 1 },
          { gx: 0, gy: -1 },
          { gx: 1, gy: 0 },
          { gx: -1, gy: 0 }
        ]
      };
      item.etomestoExpandState = state;
    }

    const visitedSet = new Set(Array.isArray(state.visited) ? state.visited : ['0,0']);
    const job = {
      abortController,
      active: true,
      stoppedByUser: false,
      stepsDone: 0,
      maxSteps: ETOMESTO_MAX_STEPS_PER_RUN,
      addedTiles: 0
    };
    etomestoExpandJobs.set(id, job);
    item.etomestoMode = 'full';
    emitEtomestoStateChange();

    const saveState = () => {
      state.visited = Array.from(visitedSet);
      item.etomestoExpandState = state;
      saveOverlay(item);
    };

    const DIRS = [
      { dx: 0, dy: 1 },  // N
      { dx: 0, dy: -1 }, // S
      { dx: 1, dy: 0 },  // E
      { dx: -1, dy: 0 }  // W
    ];

    const enqueueNeighbors = (gx, gy) => {
      for (let i = 0; i < DIRS.length; i++) {
        const nx = gx + DIRS[i].dx;
        const ny = gy + DIRS[i].dy;
        const key = `${nx},${ny}`;
        if (!visitedSet.has(key)) {
          visitedSet.add(key);
          state.queue.push({ gx: nx, gy: ny });
        }
      }
    };

    let consecutiveErrors = 0;

    try {
      while (state.queue.length > 0 && !signal.aborted && job.stepsDone < job.maxSteps) {
        const node = state.queue.shift();
        if (!node) continue;

        const lat = state.seedLat + node.gy * state.stepLat;
        let lng = state.seedLng + node.gx * state.stepLng;
        if (lat < -85 || lat > 85) continue;
        while (lng > 180) lng -= 360;
        while (lng < -180) lng += 360;

        // Если расширяется крупная уже сшитая карта, пропускаем внутренние гарантированно покрытые ячейки без запроса
        if (item.tiles && item.tiles.length > 750 && isPointDeeplyCoveredByTiles(item, lat, lng, state.stepLat, state.stepLng)) {
          enqueueNeighbors(node.gx, node.gy);
          continue;
        }

        if (job.stepsDone > 0) {
          await abortableSleep(ETOMESTO_QUEUE_DELAY_MS, signal);
        }
        if (signal.aborted) {
          state.queue.unshift(node);
          break;
        }

        job.stepsDone++;
        updateEtomestoExpandHud({
          id,
          title: `📜 ${item.name || slug}`,
          status: `Запрос ${job.stepsDone}/${job.maxSteps} (в очереди: ${state.queue.length + 1}) · Тайлов: ${item.tiles ? item.tiles.length : 0} (+${job.addedTiles})`,
          pct: Math.round((job.stepsDone / job.maxSteps) * 100),
          mode: 'running'
        });

        const reqUrl = buildEtomestoKmlUrl(slug, lat, lng, host);
        let chunk = null;
        try {
          chunk = await fetchAndParseEtomestoChunk(reqUrl, signal);
          consecutiveErrors = 0;
        } catch (err) {
          if (signal.aborted || (err && err.name === 'AbortError')) {
            state.queue.unshift(node);
            break;
          }
          // Однократный повтор при сбое сети
          try {
            await abortableSleep(1200, signal);
            chunk = await fetchAndParseEtomestoChunk(reqUrl, signal);
            consecutiveErrors = 0;
          } catch (retryErr) {
            if (signal.aborted || (retryErr && retryErr.name === 'AbortError')) {
              state.queue.unshift(node);
              break;
            }
            consecutiveErrors++;
            if (consecutiveErrors >= 3) {
              state.queue.unshift(node);
              saveState();
              updateEtomestoExpandHud({
                id,
                title: `⚠️ Сбой загрузки: ${item.name || slug}`,
                status: `Остановлено после 3 ошибок сети · Тайлов: ${item.tiles ? item.tiles.length : 0} (+${job.addedTiles})`,
                pct: Math.round((job.stepsDone / job.maxSteps) * 100),
                mode: 'paused'
              });
              WM.ui?.showToast?.('⚠️ Ошибка сети при загрузке ЭтоМесто — можно продолжить позже', 3000);
              return { addedTiles: job.addedTiles, stepsDone: job.stepsDone, completed: false, paused: true };
            }
            continue;
          }
        }

        if (!chunk || chunk.empty || !chunk.tiles || chunk.tiles.length === 0) {
          // Край карты в этом направлении — ветку останавливаем
          saveState();
          continue;
        }

        if (!item.etomestoBlockSpan && chunk.bounds) {
          const bLat = Math.abs(chunk.bounds[1][0] - chunk.bounds[0][0]);
          const bLng = Math.abs(chunk.bounds[1][1] - chunk.bounds[0][1]);
          if (bLat > 0.0005 && bLng > 0.0005) {
            item.etomestoBlockSpan = { dLat: bLat, dLng: bLng };
          }
        }

        const mergeRes = item.layer.mergeTiles(chunk.tiles);
        if (mergeRes.addedCount > 0) {
          job.addedTiles += mergeRes.addedCount;
          syncMultiTileItemFromLayer(item);
          enqueueNeighbors(node.gx, node.gy);
          saveState();
        } else {
          // Сервер вернул только уже известные тайлы — достигнут край карты
          saveState();
        }

        updateEtomestoExpandHud({
          id,
          title: `📜 ${item.name || slug}`,
          status: `Запрос ${job.stepsDone}/${job.maxSteps} (в очереди: ${state.queue.length}) · Тайлов: ${item.tiles ? item.tiles.length : 0} (+${job.addedTiles})`,
          pct: Math.round((job.stepsDone / job.maxSteps) * 100),
          mode: 'running'
        });
      }

      if (signal.aborted) {
        saveState();
        updateEtomestoExpandHud({
          id,
          title: `⏹ Остановлено: ${item.name || slug}`,
          status: `Получено новых тайлов: +${job.addedTiles} · Всего: ${item.tiles ? item.tiles.length : 0}`,
          pct: Math.round((job.stepsDone / job.maxSteps) * 100),
          mode: state.queue.length > 0 ? 'paused' : 'done'
        });
        WM.ui?.showToast?.(`⏹ Загрузка «${item.name}» остановлена (+${job.addedTiles} тайлов)`);
        return { addedTiles: job.addedTiles, stepsDone: job.stepsDone, completed: false, stopped: true };
      }

      if (state.queue.length > 0) {
        saveState();
        updateEtomestoExpandHud({
          id,
          title: `⏸ Пауза (лимит ${job.maxSteps}): ${item.name || slug}`,
          status: `Добавлено +${job.addedTiles} тайлов (всего ${item.tiles ? item.tiles.length : 0}). В очереди ещё ${state.queue.length} зон`,
          pct: 100,
          mode: 'paused'
        });
        WM.ui?.showToast?.(`⏸ Достигнут лимит ${job.maxSteps} запросов (+${job.addedTiles} тайлов). Нажмите «Продолжить» для докачки`, 3500);
        return { addedTiles: job.addedTiles, stepsDone: job.stepsDone, completed: false, paused: true };
      }

      // Очередь полностью исчерпана — карта собрана до краёв
      item.etomestoComplete = true;
      item.etomestoExpandState = null;
      saveOverlay(item);
      updateEtomestoExpandHud({
        id,
        title: `✅ Готово: ${item.name || slug}`,
        status: `Карта собрана до краёв · Всего тайлов: ${item.tiles ? item.tiles.length : 0} (+${job.addedTiles})`,
        pct: 100,
        mode: 'done'
      });
      WM.ui?.showToast?.(`✅ Карта «${item.name}» полностью загружена (+${job.addedTiles} тайлов)`, 3200);
      return { addedTiles: job.addedTiles, stepsDone: job.stepsDone, completed: true };
    } catch (err) {
      if (signal.aborted || (err && err.name === 'AbortError')) {
        saveState();
        updateEtomestoExpandHud({
          id,
          title: `⏹ Остановлено: ${item.name || slug}`,
          status: `Получено новых тайлов: +${job.addedTiles} · Всего: ${item.tiles ? item.tiles.length : 0}`,
          pct: Math.round((job.stepsDone / job.maxSteps) * 100),
          mode: state.queue.length > 0 ? 'paused' : 'done'
        });
        return { addedTiles: job.addedTiles, stepsDone: job.stepsDone, completed: false, stopped: true };
      }
      throw err;
    } finally {
      job.active = false;
      if (etomestoExpandJobs.get(id) === job) {
        etomestoExpandJobs.delete(id);
      }
      emitEtomestoStateChange();
    }
  }

  async function refreshEtomestoOverlayAt(id, centerLatLng) {
    const item = overlays.get(id);
    if (!item || !item.isMultiTile || !item.layer) return null;
    const slug = extractEtomestoSlug(item);
    if (!slug) return null;

    item.etomestoSlug = slug;
    const host = extractEtomestoHost(item);
    item.etomestoHost = host;

    const pt = centerLatLng || (map ? map.getCenter() : item.center);
    const lat = Number(pt.lat);
    const lng = Number(pt.lng);
    const reqUrl = buildEtomestoKmlUrl(slug, lat, lng, host);

    const chunk = await fetchAndParseEtomestoChunk(reqUrl);
    if (chunk.empty || !chunk.tiles.length) {
      return { id, name: item.name, addedCount: 0, empty: true, totalCount: item.tiles ? item.tiles.length : 0 };
    }

    if (!item.etomestoBlockSpan && chunk.bounds) {
      const bLat = Math.abs(chunk.bounds[1][0] - chunk.bounds[0][0]);
      const bLng = Math.abs(chunk.bounds[1][1] - chunk.bounds[0][1]);
      if (bLat > 0.0005 && bLng > 0.0005) {
        item.etomestoBlockSpan = { dLat: bLat, dLng: bLng };
      }
    }

    const res = item.layer.mergeTiles(chunk.tiles);
    if (res.addedCount > 0) {
      syncMultiTileItemFromLayer(item);
    }
    saveOverlay(item);
    emitEtomestoStateChange();
    return { id, name: item.name, addedCount: res.addedCount, empty: false, totalCount: res.totalCount };
  }

  async function refreshDynamicEtomestoAt(centerLatLng) {
    const pt = centerLatLng || (map ? map.getCenter() : null);
    if (!pt) return { layersCount: 0, addedTotal: 0, errors: [], results: [] };

    const targets = [];
    overlays.forEach(item => {
      if (!item || !item.isMultiTile || item.visible === false || !item.layer) return;
      const slug = extractEtomestoSlug(item);
      if (slug) {
        item.etomestoSlug = slug;
        targets.push(item);
      }
    });

    if (!targets.length) {
      return { layersCount: 0, addedTotal: 0, errors: [], results: [] };
    }

    let addedTotal = 0;
    const errors = [];
    const results = [];

    for (let i = 0; i < targets.length; i++) {
      const it = targets[i];
      try {
        const res = await refreshEtomestoOverlayAt(it.id, pt);
        if (res) {
          addedTotal += res.addedCount || 0;
          results.push(res);
        }
      } catch (err) {
        errors.push({ id: it.id, name: it.name, error: (err && err.message) || String(err) });
      }
    }

    return {
      layersCount: targets.length,
      addedTotal,
      errors,
      results
    };
  }

  function getEtomestoMetaByLayer(layer) {
    if (!layer) return null;
    for (const item of overlays.values()) {
      if (item && item.isMultiTile && item.layer === layer) {
        const slug = extractEtomestoSlug(item);
        if (!slug) return null;
        const hasResume = !!(item.etomestoExpandState && Array.isArray(item.etomestoExpandState.queue) && item.etomestoExpandState.queue.length > 0);
        return {
          id: item.id,
          name: item.name,
          slug,
          host: extractEtomestoHost(item),
          expanding: isEtomestoExpanding(item.id),
          hasResume,
          complete: !!item.etomestoComplete,
          tilesCount: item.tiles ? item.tiles.length : 0
        };
      }
    }
    return null;
  }

  function toggleExpandEtomestoOverlay(id) {
    if (isEtomestoExpanding(id)) {
      stopEtomestoExpand(id);
      return false;
    }
    expandEtomestoOverlay(id);
    return true;
  }

  function getOriginalAspect(item) {
    if (item.origAspect && !isNaN(item.origAspect)) {
      return item.origAspect;
    }
    if (item.initial && item.initial.widthMeters && item.initial.heightMeters) {
      return item.initial.widthMeters / item.initial.heightMeters;
    }
    return (item.widthMeters || 1) / (item.heightMeters || 1);
  }

  function restoreAspectRatio(item) {
    const aspect = getOriginalAspect(item);
    if (!aspect || isNaN(aspect) || aspect <= 0) return;

    item.heightMeters = Math.max(20, Math.round(item.widthMeters / aspect));

    const bounds = computeUnrotatedBounds(item.center, item.widthMeters, item.heightMeters);
    if (item.layer && typeof item.layer.setBounds === 'function') {
      item.layer.setBounds(bounds);
    }
    
    if (activeOverlayId === item.id) {
      renderEditHandles(item);
    }
    if (item.nwSelectPin) {
      const corners = computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
      item.nwSelectPin.setLatLng(corners[0]);
    }
    saveOverlay(item);
  }

  // =========================================================================
  // МАТЕМАТИКА ПРОЕКТИВНОГО ИСКАЖЕНИЯ (ГОМОГРАФИЯ 4 УГЛОВ -> MATRIX3D)
  // =========================================================================
  function computeUnitHomography(p0, p1, p2, p3) {
    const x0 = p0.x, y0 = p0.y;
    const x1 = p1.x, y1 = p1.y;
    const x2 = p2.x, y2 = p2.y;
    const x3 = p3.x, y3 = p3.y;

    const sx = x0 - x1 + x2 - x3;
    const sy = y0 - y1 + y2 - y3;

    if (Math.abs(sx) < 1e-6 && Math.abs(sy) < 1e-6) {
      return [
        x1 - x0, x3 - x0, x0,
        y1 - y0, y3 - y0, y0,
        0,       0,       1
      ];
    }

    const dx1 = x1 - x2, dy1 = y1 - y2;
    const dx2 = x3 - x2, dy2 = y3 - y2;
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-9) {
      return [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0, 1];
    }

    const g = (sx * dy2 - dx2 * sy) / det;
    const h = (dx1 * sy - sx * dy1) / det;
    const a = x1 - x0 + g * x1;
    const b = x3 - x0 + h * x3;
    const d = y1 - y0 + g * y1;
    const e = y3 - y0 + h * y3;

    return [a, b, x0, d, e, y0, g, h, 1];
  }

  function invert3x3(m) {
    const a = m[0], b = m[1], c = m[2];
    const d = m[3], e = m[4], f = m[5];
    const g = m[6], h = m[7], i = m[8];

    const A = e * i - f * h;
    const B = -(d * i - f * g);
    const C = d * h - e * g;
    const D = -(b * i - c * h);
    const E = a * i - c * g;
    const F = -(a * h - b * g);
    const G = b * f - c * e;
    const H = -(a * f - c * d);
    const I = a * e - b * d;

    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    const invDet = 1 / det;
    return [
      A * invDet, D * invDet, G * invDet,
      B * invDet, E * invDet, H * invDet,
      C * invDet, F * invDet, I * invDet
    ];
  }

  function computeCssMatrix3d(p0, p1, p2, p3, W, H) {
    const m = computeUnitHomography(p0, p1, p2, p3);
    const w = Math.max(1, W);
    const h = Math.max(1, H);
    return `matrix3d(${(m[0] / w).toFixed(8)}, ${(m[3] / w).toFixed(8)}, 0, ${(m[6] / w).toFixed(10)}, ${(m[1] / h).toFixed(8)}, ${(m[4] / h).toFixed(8)}, 0, ${(m[7] / h).toFixed(10)}, 0, 0, 1, 0, ${m[2].toFixed(3)}, ${m[5].toFixed(3)}, 0, 1)`;
  }

  function isConvexQuadLatLng(corners, mapRef) {
    if (!Array.isArray(corners) || corners.length !== 4 || !mapRef) return false;
    const pts = corners.map(c => L.CRS.EPSG3857.project(c));
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      const c = pts[(i + 2) % 4];
      if (corners[i].distanceTo(corners[(i + 1) % 4]) < 10) return false;
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-4) return false;
      const s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;
    }
    return true;
  }

  function computeQuadCentroid(corners) {
    let lat = 0, lng = 0;
    for (let i = 0; i < 4; i++) {
      lat += corners[i].lat;
      lng += corners[i].lng;
    }
    return L.latLng(lat / 4, lng / 4);
  }

  function computeQuadSizeMeters(corners) {
    const wTop = corners[0].distanceTo(corners[1]);
    const wBot = corners[3].distanceTo(corners[2]);
    const hLeft = corners[0].distanceTo(corners[3]);
    const hRight = corners[1].distanceTo(corners[2]);
    return {
      widthMeters: Math.max(20, Math.round((wTop + wBot) / 2)),
      heightMeters: Math.max(20, Math.round((hLeft + hRight) / 2))
    };
  }

  function rotateLatLngPointsAroundCenter(points, center, deltaDeg) {
    const rad = deltaDeg * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const mPerLng = getMetersPerDegLng(center.lat);
    return points.map(pt => {
      const dx = (pt.lng - center.lng) * mPerLng;
      const dy = (pt.lat - center.lat) * METERS_PER_DEG_LAT;
      const rx = dx * cos + dy * sin;
      const ry = -dx * sin + dy * cos;
      return L.latLng(center.lat + ry / METERS_PER_DEG_LAT, center.lng + rx / mPerLng);
    });
  }

  function scaleLatLngPointsAroundCenter(points, center, factor) {
    const mPerLng = getMetersPerDegLng(center.lat);
    return points.map(pt => {
      const dx = (pt.lng - center.lng) * mPerLng * factor;
      const dy = (pt.lat - center.lat) * METERS_PER_DEG_LAT * factor;
      return L.latLng(center.lat + dy / METERS_PER_DEG_LAT, center.lng + dx / mPerLng);
    });
  }

  function computeTopNormalHandlePoint(corners, offsetPx = 36) {
    const nw = corners[0], ne = corners[1];
    const midLat = (nw.lat + ne.lat) / 2;
    const midLng = (nw.lng + ne.lng) / 2;
    const mPerLng = getMetersPerDegLng(midLat);

    const ex = (ne.lng - nw.lng) * mPerLng;
    const ey = (ne.lat - nw.lat) * METERS_PER_DEG_LAT;
    const len = Math.hypot(ex, ey) || 1;
    // Вектор наружу перпендикулярно верхней грани NW -> NE
    const nx = -ey / len;
    const ny = ex / len;

    const currentZoom = map.getZoom();
    const metersPerPixel = (40075016.686 * Math.abs(Math.cos(midLat * Math.PI / 180))) / (256 * Math.pow(2, currentZoom));
    const offsetMeters = Math.max(10, offsetPx * metersPerPixel);

    return L.latLng(
      midLat + (ny * offsetMeters) / METERS_PER_DEG_LAT,
      midLng + (nx * offsetMeters) / mPerLng
    );
  }

  const OVERLAY_ORDER_STORAGE_KEY = 'wm_overlays_z_order';

  function readSavedOverlayOrder() {
    try {
      const raw = localStorage.getItem(OVERLAY_ORDER_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(k => typeof k === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function writeSavedOverlayOrder(order) {
    try {
      localStorage.setItem(OVERLAY_ORDER_STORAGE_KEY, JSON.stringify(order));
    } catch (e) {}
  }

  function getAllCurrentOverlayKeys() {
    const keys = [];
    overlays.forEach((_, id) => keys.push('ov:' + id));
    if (WM.offlineArchives && typeof WM.offlineArchives.getArchives === 'function') {
      WM.offlineArchives.getArchives().forEach(arch => {
        if (arch && arch.kind !== 'base') {
          keys.push('arch:' + arch.id);
        }
      });
    }
    return keys;
  }

  function getNormalizedOverlayOrder(pruneStorage = false) {
    const currentKeys = getAllCurrentOverlayKeys();
    const currentSet = new Set(currentKeys);
    const saved = readSavedOverlayOrder();

    const ordered = [];
    const seen = new Set();

    for (let i = 0; i < saved.length; i++) {
      const k = saved[i];
      if (currentSet.has(k) && !seen.has(k)) {
        ordered.push(k);
        seen.add(k);
      }
    }

    for (let i = 0; i < currentKeys.length; i++) {
      const k = currentKeys[i];
      if (!seen.has(k)) {
        ordered.push(k);
        seen.add(k);
      }
    }

    if (pruneStorage) {
      writeSavedOverlayOrder(ordered);
    }
    return ordered;
  }

  function calcZIndexByPosition(idx, total) {
    if (total <= 1) return 390;
    // Диапазон 351..398 (выше wm-raster-pane 350, ниже overlayPane 400)
    const fromBottom = total - 1 - idx;
    return total <= 48
      ? (351 + fromBottom)
      : (351 + Math.round((fromBottom / (total - 1)) * 47));
  }

  function getOverlayZIndex(key) {
    const order = getNormalizedOverlayOrder(false);
    const idx = order.indexOf(key);
    if (idx === -1) return 390;
    return calcZIndexByPosition(idx, order.length);
  }

  function syncOverlayZIndices() {
    if (!map) return;
    const order = getNormalizedOverlayOrder(false);
    const total = order.length;
    for (let i = 0; i < total; i++) {
      const key = order[i];
      const z = calcZIndexByPosition(i, total);
      let paneName = null;
      if (key.startsWith('ov:')) paneName = 'wm-ov-pane-' + key.slice(3);
      else if (key.startsWith('arch:')) paneName = 'wm-offline-pane-' + key.slice(5);
      if (!paneName) continue;

      const pane = map.getPane(paneName);
      if (pane) {
        pane.style.zIndex = String(z);
      }
    }
  }

  function registerOverlayOrderKeyTop(key) {
    const order = getNormalizedOverlayOrder(false).filter(k => k !== key);
    order.unshift(key);
    writeSavedOverlayOrder(order);
    syncOverlayZIndices();
  }

  function removeOverlayOrderKey(key) {
    const saved = readSavedOverlayOrder().filter(k => k !== key);
    writeSavedOverlayOrder(saved);
    syncOverlayZIndices();
  }

  function moveOverlayOrder(key, delta) {
    const order = getNormalizedOverlayOrder(true);
    const idx = order.indexOf(key);
    if (idx === -1) return false;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= order.length) return false;

    const tmp = order[idx];
    order[idx] = order[targetIdx];
    order[targetIdx] = tmp;

    writeSavedOverlayOrder(order);
    syncOverlayZIndices();
    return true;
  }

  function getOrCreateOverlayPane(item) {
    const paneName = 'wm-ov-pane-' + item.id;
    let pane = map.getPane(paneName);
    if (!pane) {
      pane = map.createPane(paneName);
    }
    pane.style.zIndex = String(getOverlayZIndex('ov:' + item.id));
    pane.dataset.wmDedicatedPane = '1';
    pane.style.mixBlendMode = (item.blendMode && item.blendMode !== 'normal') ? item.blendMode : '';
    pane.style.display = item.visible !== false ? '' : 'none';
    return paneName;
  }
  
  const RotatedImageOverlay = L.Layer.extend({
    options: {
      opacity: 0.8,
      rotation: 0,
      blendMode: 'normal',
      interactive: true,
      className: ''
    },

    initialize: function (url, bounds, options) {
      this._url = url;
      this._corners = (options && Array.isArray(options.corners) && options.corners.length === 4)
        ? options.corners.map(c => L.latLng(c.lat, c.lng))
        : null;
      this._bounds = this._corners ? L.latLngBounds(this._corners) : L.latLngBounds(bounds);
      L.setOptions(this, options);
    },

    getEvents: function () {
      return {
        zoom: this._reset,
        zoomanim: this._animateZoom,
        viewreset: this._reset,
        zoomend: this._reset
      };
    },
    onAdd: function () {
      if (!this._container) {
        this._initImage();
      }
      this.getPane().appendChild(this._container);
      this._updateBlendMode();
      this._reset();
    },

    onRemove: function () {
      if (this._container && this._container.parentNode) {
        this._container.parentNode.removeChild(this._container);
      }
    },

    _initImage: function () {
      this._zoomAnimated = this._map && this._map.options.zoomAnimation;

      const div = this._container = L.DomUtil.create(
        'div',
        'leaflet-image-layer ' + (this._zoomAnimated ? 'leaflet-zoom-animated ' : '') + 'wm-custom-overlay-wrap'
      );
      div.style.position = 'absolute';
      div.style.overflow = 'visible';
      div.style.transformOrigin = '0 0';

      const img = this._rawImg = L.DomUtil.create('img', 'wm-custom-overlay-img', div);
      img.src = this._url;
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.display = 'block';
      img.style.position = 'absolute';
      img.style.top = '0';
      img.style.left = '0';
      img.style.transformOrigin = '50% 50%';

      if (this.options.rotation && !this._corners) {
        img.style.transform = `rotate(${this.options.rotation}deg)`;
      }

      this._updateOpacity();
      this._updateBlendMode();

      if (this.options.interactive) {
        L.DomUtil.addClass(img, 'leaflet-interactive');
        this.addInteractiveTarget(img);
      }
    },

    _updateOpacity: function () {
      if (this._rawImg) {
        L.DomUtil.setOpacity(this._rawImg, this.options.opacity);
      }
    },

    _updateBlendMode: function () {
      const mode = (this.options.blendMode && this.options.blendMode !== 'normal') ? this.options.blendMode : '';
      const pane = this.getPane && this.getPane();
      if (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') {
        pane.style.mixBlendMode = mode;
        if (this._rawImg) this._rawImg.style.mixBlendMode = '';
      } else if (this._rawImg) {
        this._rawImg.style.mixBlendMode = mode;
      }
    },

    _animateZoom: function (e) {
      if (!this._container || !this._map) return;
      const scale = this._map.getZoomScale(e.zoom);
      const anchorLL = (this._corners && this._anchorLatLng) ? this._anchorLatLng : this._bounds.getNorthWest();
      const offset = this._map._latLngToNewLayerPoint(anchorLL, e.zoom, e.center);
      L.DomUtil.setTransform(this._container, offset, scale);
    },

    _reset: function () {
      if (!this._container || !this._map) return;
      this._container.style.transformOrigin = '0 0';

      if (this._corners && this._corners.length === 4) {
        const anchorLL = this._corners[0];
        this._anchorLatLng = anchorLL;
        const origin = this._map.latLngToLayerPoint(anchorLL);
        const pts = this._corners.map(c => this._map.latLngToLayerPoint(c).subtract(origin));
        const refW = Math.max(2, Math.round((pts[0].distanceTo(pts[1]) + pts[3].distanceTo(pts[2])) / 2));
        const refH = Math.max(2, Math.round((pts[0].distanceTo(pts[3]) + pts[1].distanceTo(pts[2])) / 2));

        L.DomUtil.setTransform(this._container, origin, 1);
        this._container.style.width = refW + 'px';
        this._container.style.height = refH + 'px';

        if (this._rawImg) {
          this._rawImg.style.width = refW + 'px';
          this._rawImg.style.height = refH + 'px';
          this._rawImg.style.transformOrigin = '0 0';
          this._rawImg.style.transform = computeCssMatrix3d(pts[0], pts[1], pts[2], pts[3], refW, refH);
        }
        return;
      }

      this._anchorLatLng = null;
      const bounds = new L.Bounds(
        this._map.latLngToLayerPoint(this._bounds.getNorthWest()),
        this._map.latLngToLayerPoint(this._bounds.getSouthEast())
      );
      const size = bounds.getSize();

      L.DomUtil.setTransform(this._container, bounds.min, 1);
      this._container.style.width = size.x + 'px';
      this._container.style.height = size.y + 'px';

      if (this._rawImg) {
        this._rawImg.style.width = '100%';
        this._rawImg.style.height = '100%';
        this._rawImg.style.transformOrigin = '50% 50%';
        this._rawImg.style.transform = this.options.rotation ? `rotate(${this.options.rotation}deg)` : '';
      }
    },

    setBounds: function (bounds) {
      this._corners = null;
      this._bounds = L.latLngBounds(bounds);
      if (this._map) {
        this._reset();
      }
      return this;
    },

    setCorners: function (corners) {
      this._corners = Array.isArray(corners) && corners.length === 4
        ? corners.map(c => L.latLng(c.lat, c.lng))
        : null;
      if (this._corners) {
        this._bounds = L.latLngBounds(this._corners);
      }
      if (this._map) {
        this._reset();
      }
      return this;
    },

    setOpacity: function (opacity) {
      this.options.opacity = opacity;
      this._updateOpacity();
      return this;
    },

    setRotation: function (deg) {
      this.options.rotation = ((deg % 360) + 360) % 360;
      if (!this._corners && this._rawImg) {
        this._rawImg.style.transform = this.options.rotation ? `rotate(${this.options.rotation}deg)` : '';
      }
      return this;
    },


    getEvents: function () {
      return {
        zoom: this._reset,           // <-- ДОБАВИТЬ: мгновенно следует за пальцами
        zoomanim: this._animateZoom,
        viewreset: this._reset,
        zoomend: this._reset
      };
    },
    onAdd: function () {
      if (!this._container) {
        this._initImage();
      }
      this.getPane().appendChild(this._container);
      this._updateBlendMode();
      this._reset();
    },

    onRemove: function () {
      if (this._container && this._container.parentNode) {
        this._container.parentNode.removeChild(this._container);
      }
    },

    _initImage: function () {
      this._zoomAnimated = this._map && this._map.options.zoomAnimation;

      const div = this._container = L.DomUtil.create(
        'div',
        'leaflet-image-layer ' + (this._zoomAnimated ? 'leaflet-zoom-animated ' : '') + 'wm-custom-overlay-wrap'
      );
      div.style.position = 'absolute';
      div.style.overflow = 'visible';

      const img = this._rawImg = L.DomUtil.create('img', 'wm-custom-overlay-img', div);
      img.src = this._url;
      img.style.width = '100%';
      img.style.height = '100%';
      img.style.display = 'block';
      img.style.position = 'absolute';
      img.style.top = '0';
      img.style.left = '0';
      img.style.transformOrigin = '50% 50%';

      if (this.options.rotation) {
        img.style.transform = `rotate(${this.options.rotation}deg)`;
      }

      this._updateOpacity();
      this._updateBlendMode();

      if (this.options.interactive) {
        L.DomUtil.addClass(img, 'leaflet-interactive');
        this.addInteractiveTarget(img);
      }
    },

    _updateOpacity: function () {
      if (this._rawImg) {
        L.DomUtil.setOpacity(this._rawImg, this.options.opacity);
      }
    },

    _updateBlendMode: function () {
      const mode = (this.options.blendMode && this.options.blendMode !== 'normal') ? this.options.blendMode : '';
      const pane = this.getPane && this.getPane();
      if (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') {
        pane.style.mixBlendMode = mode;
        if (this._rawImg) this._rawImg.style.mixBlendMode = '';
      } else if (this._rawImg) {
        this._rawImg.style.mixBlendMode = mode;
      }
    },

    _animateZoom: function (e) {
      if (!this._container || !this._map) return;
      const scale = this._map.getZoomScale(e.zoom);
      const offset = this._map._latLngToNewLayerPoint(this._bounds.getNorthWest(), e.zoom, e.center);
      L.DomUtil.setTransform(this._container, offset, scale);
    },

    _reset: function () {
      if (!this._container || !this._map) return;
      const bounds = new L.Bounds(
        this._map.latLngToLayerPoint(this._bounds.getNorthWest()),
        this._map.latLngToLayerPoint(this._bounds.getSouthEast())
      );
      const size = bounds.getSize();

      L.DomUtil.setPosition(this._container, bounds.min);
      this._container.style.width = size.x + 'px';
      this._container.style.height = size.y + 'px';
    },

    setBounds: function (bounds) {
      this._bounds = L.latLngBounds(bounds);
      if (this._map) {
        this._reset();
      }
      return this;
    },

    setOpacity: function (opacity) {
      this.options.opacity = opacity;
      this._updateOpacity();
      return this;
    },

    setRotation: function (deg) {
      this.options.rotation = ((deg % 360) + 360) % 360;
      if (this._rawImg) {
        this._rawImg.style.transform = this.options.rotation ? `rotate(${this.options.rotation}deg)` : '';
      }
      return this;
    },

    setBlendMode: function (mode) {
      this.options.blendMode = mode || 'normal';
      this._updateBlendMode();
      return this;
    },

    getElement: function () {
      return this._rawImg || this._container;
    }
  });

  // =========================================================================
  // СЛОЙ КРУПНЫХ ИЗОБРАЖЕНИЙ, НАРЕЗАННЫХ НА ЛОКАЛЬНЫЕ ТАЙЛЫ (OFFSCREENCANVAS)
  // =========================================================================
  const TiledImageOverlay = L.Layer.extend({
    options: {
      opacity: 0.8,
      rotation: 0,
      blendMode: 'normal',
      interactive: false
    },

    initialize: function (item, bounds, options) {
      this._item = item;
      this._corners = (options && Array.isArray(options.corners) && options.corners.length === 4)
        ? options.corners.map(c => L.latLng(c.lat, c.lng))
        : null;
      this._bounds = this._corners ? L.latLngBounds(this._corners) : L.latLngBounds(bounds);
      this._activeTiles = new Map(); // key -> { img, objectUrl, col, row, level }
      this._neededKeys = new Set();
      this._overviewUrl = null;
      this._tileZoom = undefined;
      this._updateTimer = 0;
      L.setOptions(this, options);
    },

    getEvents: function () {
      return {
        zoom: this._onPinchZoom,
        zoomanim: this._animateZoom,
        viewreset: this._reset,
        zoomend: this._reset,
        moveend: this._scheduleTileUpdate
      };
    },

    onAdd: function (map) {
      this._map = map;
      if (!this._container) {
        this._initDom();
      }
      if (!this._overviewUrl && this._item.overviewBlob instanceof Blob) {
        this._overviewUrl = URL.createObjectURL(this._item.overviewBlob);
        if (this._overviewImg) this._overviewImg.src = this._overviewUrl;
      }
      this.getPane().appendChild(this._container);
      this._updateBlendMode();
      this._updateOpacity();
      this._reset();
    },

    onRemove: function () {
      if (this._updateTimer) {
        clearTimeout(this._updateTimer);
        this._updateTimer = 0;
      }
      this._clearTiles();
      if (this._overviewUrl) {
        URL.revokeObjectURL(this._overviewUrl);
        this._overviewUrl = null;
      }
      if (this._overviewImg) {
        this._overviewImg.src = '';
      }
      if (this._container && this._container.parentNode) {
        this._container.parentNode.removeChild(this._container);
      }
    },

    _initDom: function () {
      this._zoomAnimated = this._map && this._map.options.zoomAnimation;
      const div = this._container = L.DomUtil.create(
        'div',
        'leaflet-image-layer ' + (this._zoomAnimated ? 'leaflet-zoom-animated ' : '') + 'wm-tiled-overlay-wrap'
      );
      div.style.position = 'absolute';
      div.style.pointerEvents = 'none';
      div.style.transformOrigin = '0 0';
      div.style.overflow = 'visible';

      const rotWrap = this._rotWrap = L.DomUtil.create('div', 'wm-tiled-rot-wrap', div);
      if (this.options.rotation) {
        rotWrap.style.transform = `rotate(${this.options.rotation}deg)`;
      }

      const ovImg = this._overviewImg = L.DomUtil.create('img', 'wm-tiled-overview-img', rotWrap);
      ovImg.style.left = '0';
      ovImg.style.top = '0';
      ovImg.style.width = '100%';
      ovImg.style.height = '100%';
      ovImg.decoding = 'async';

      this._tilesWrap = L.DomUtil.create('div', 'wm-tiled-tiles-wrap', rotWrap);
      this._tilesWrap.style.position = 'absolute';
      this._tilesWrap.style.inset = '0';
      this._tilesWrap.style.pointerEvents = 'none';
    },

    _updateOpacity: function () {
      if (this._rotWrap) {
        this._rotWrap.style.opacity = this.options.opacity;
      }
    },

   _updateBlendMode: function () {
      const mode = (this.options.blendMode && this.options.blendMode !== 'normal') ? this.options.blendMode : '';
      const pane = this.getPane && this.getPane();
      if (pane && pane.dataset && pane.dataset.wmDedicatedPane === '1') {
        pane.style.mixBlendMode = mode;
        if (this._rotWrap) this._rotWrap.style.mixBlendMode = '';
      } else if (this._rotWrap) {
        this._rotWrap.style.mixBlendMode = mode;
      }
    },

    _onPinchZoom: function () {
      if (!this._container || !this._map || this._tileZoom === undefined) return;
      const scale = this._map.getZoomScale(this._map.getZoom(), this._tileZoom);
      const anchor = (this._corners && this._anchorLatLng) ? this._anchorLatLng : this._bounds.getNorthWest();
      const offset = this._map.latLngToLayerPoint(anchor);
      L.DomUtil.setTransform(this._container, offset, scale);
    },

    _animateZoom: function (e) {
      if (!this._container || !this._map || this._tileZoom === undefined) return;
      const scale = this._map.getZoomScale(e.zoom, this._tileZoom);
      const anchor = (this._corners && this._anchorLatLng) ? this._anchorLatLng : this._bounds.getNorthWest();
      const offset = this._map._latLngToNewLayerPoint(anchor, e.zoom, e.center);
      L.DomUtil.setTransform(this._container, offset, scale);
    },

    _reset: function () {
      if (!this._container || !this._map) return;
      this._tileZoom = this._map.getZoom();

      if (this._corners && this._corners.length === 4) {
        const anchorLL = this._corners[0];
        this._anchorLatLng = anchorLL;
        const origin = this._map.latLngToLayerPoint(anchorLL);
        const pts = this._corners.map(c => this._map.latLngToLayerPoint(c).subtract(origin));
        const refW = Math.max(2, Math.round((pts[0].distanceTo(pts[1]) + pts[3].distanceTo(pts[2])) / 2));
        const refH = Math.max(2, Math.round((pts[0].distanceTo(pts[3]) + pts[1].distanceTo(pts[2])) / 2));

        this._unitHomography = computeUnitHomography(pts[0], pts[1], pts[2], pts[3]);
        this._invHomography = invert3x3(this._unitHomography);

        L.DomUtil.setTransform(this._container, origin, 1);
        this._container.style.width = refW + 'px';
        this._container.style.height = refH + 'px';
        this._dispSize = L.point(refW, refH);

        if (this._rotWrap) {
          this._rotWrap.style.right = 'auto';
          this._rotWrap.style.bottom = 'auto';
          this._rotWrap.style.width = refW + 'px';
          this._rotWrap.style.height = refH + 'px';
          this._rotWrap.style.transformOrigin = '0 0';
          this._rotWrap.style.transform = computeCssMatrix3d(pts[0], pts[1], pts[2], pts[3], refW, refH);
        }
        this._updateTiles();
        return;
      }

      this._anchorLatLng = null;
      this._unitHomography = null;
      this._invHomography = null;
      if (this._rotWrap) {
        this._rotWrap.style.width = '';
        this._rotWrap.style.height = '';
        this._rotWrap.style.right = '';
        this._rotWrap.style.bottom = '';
        this._rotWrap.style.transformOrigin = '50% 50%';
        this._rotWrap.style.transform = this.options.rotation ? `rotate(${this.options.rotation}deg)` : '';
      }

      const nw = this._map.latLngToLayerPoint(this._bounds.getNorthWest());
      const se = this._map.latLngToLayerPoint(this._bounds.getSouthEast());
      const bounds = new L.Bounds(nw, se);
      const size = bounds.getSize();

      L.DomUtil.setTransform(this._container, bounds.min, 1);
      this._container.style.width = Math.max(1, size.x) + 'px';
      this._container.style.height = Math.max(1, size.y) + 'px';
      this._dispSize = size;

      this._updateTiles();
    },

    _scheduleTileUpdate: function () {
      if (this._updateTimer) clearTimeout(this._updateTimer);
      this._updateTimer = setTimeout(() => {
        this._updateTimer = 0;
        this._updateTiles();
      }, 40);
    },

    _pickLevel: function (dispW, dispH) {
      const levels = this._item.levels || [];
      if (!levels.length) return null;
      // Сортируем от самого грубого уровня (больший индекс) к детальному (0)
      const sorted = [...levels].sort((a, b) => b.level - a.level);
      const targetDim = Math.max(dispW, dispH);
      for (let i = 0; i < sorted.length; i++) {
        if (Math.max(sorted[i].width, sorted[i].height) >= targetDim * 0.85) {
          return sorted[i];
        }
      }
      return sorted[sorted.length - 1]; // level 0 (максимальное качество)
    },

    _positionTileElement: function (img, meta, col, row, dispW, dispH) {
      const ts = meta.tileSize;
      const sx = col * ts;
      const sy = row * ts;
      const sw = Math.min(ts, meta.width - sx);
      const sh = Math.min(ts, meta.height - sy);

      const leftPx = Math.floor((sx / meta.width) * dispW);
      const topPx = Math.floor((sy / meta.height) * dispH);
      const rightPx = Math.ceil(((sx + sw) / meta.width) * dispW);
      const bottomPx = Math.ceil(((sy + sh) / meta.height) * dispH);

      img.style.left = leftPx + 'px';
      img.style.top = topPx + 'px';
      img.style.width = Math.max(1, rightPx - leftPx) + 'px';
      img.style.height = Math.max(1, bottomPx - topPx) + 'px';
    },

    _updateTiles: function () {
      if (!this._map || !this._tilesWrap || !this._dispSize) return;
      const dispW = Math.max(1, this._dispSize.x);
      const dispH = Math.max(1, this._dispSize.y);

      // Если картинка на экране помещается в обзорную миниатюру — используем только её (0 лишних тайлов)
      if (this._overviewUrl && Math.max(dispW, dispH) <= 1150) {
        this._clearTiles();
        return;
      }

      const meta = this._pickLevel(dispW, dispH);
      if (!meta) return;

      // Обратное преобразование 4 углов экрана в локальные координаты изображения [u, v] ∈ [0..1]
      const c = this._bounds.getCenter();
      const wM = Math.abs(this._bounds.getEast() - this._bounds.getWest()) * getMetersPerDegLng(c.lat);
      const hM = Math.abs(this._bounds.getNorth() - this._bounds.getSouth()) * METERS_PER_DEG_LAT;
      if (wM <= 0 || hM <= 0) return;

      const rad = (this.options.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const mPerLng = getMetersPerDegLng(c.lat);

      const vp = this._map.getBounds().pad(0.15);
      let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;

      if (this._corners && this._invHomography && this._anchorLatLng) {
        if (!vp.intersects(this._bounds)) {
          this._clearTiles();
          return;
        }
        const origin = this._map.latLngToLayerPoint(this._anchorLatLng);
        const m = this._invHomography;
        const pNW = this._map.latLngToLayerPoint(vp.getNorthWest()).subtract(origin);
        const pSE = this._map.latLngToLayerPoint(vp.getSouthEast()).subtract(origin);
        let validCount = 0;
        for (let gy = 0; gy <= 3; gy++) {
          for (let gx = 0; gx <= 3; gx++) {
            const px = pNW.x + (pSE.x - pNW.x) * (gx / 3);
            const py = pNW.y + (pSE.y - pNW.y) * (gy / 3);
            const ww = m[6] * px + m[7] * py + m[8];
            if (ww > 0.05) {
              const u = (m[0] * px + m[1] * py + m[2]) / ww;
              const v = (m[3] * px + m[4] * py + m[5]) / ww;
              if (u < uMin) uMin = u;
              if (u > uMax) uMax = u;
              if (v < vMin) vMin = v;
              if (v > vMax) vMax = v;
              validCount++;
            }
          }
        }
        if (validCount < 4) {
          uMin = 0; uMax = 1; vMin = 0; vMax = 1;
        }
      } else {
        const corners = [vp.getNorthWest(), vp.getNorthEast(), vp.getSouthEast(), vp.getSouthWest()];
        for (let i = 0; i < 4; i++) {
          const pt = corners[i];
          const dx = (pt.lng - c.lng) * mPerLng;
          const dy = (pt.lat - c.lat) * METERS_PER_DEG_LAT;
          const lx = dx * cos - dy * sin;
          const ly = dx * sin + dy * cos;
          const u = (lx + wM / 2) / wM;
          const v = (hM / 2 - ly) / hM;
          if (u < uMin) uMin = u;
          if (u > uMax) uMax = u;
          if (v < vMin) vMin = v;
          if (v > vMax) vMax = v;
        }
      }

      if (uMax < 0 || uMin > 1 || vMax < 0 || vMin > 1) {
        this._clearTiles();
        return;
      }

      const u0 = Math.max(0, uMin);
      const u1 = Math.min(1, uMax);
      const v0 = Math.max(0, vMin);
      const v1 = Math.min(1, vMax);

      const colMin = Math.max(0, Math.floor((u0 * meta.width) / meta.tileSize));
      const colMax = Math.min(meta.cols - 1, Math.floor((u1 * meta.width) / meta.tileSize));
      const rowMin = Math.max(0, Math.floor((v0 * meta.height) / meta.tileSize));
      const rowMax = Math.min(meta.rows - 1, Math.floor((v1 * meta.height) / meta.tileSize));

      const count = (colMax - colMin + 1) * (rowMax - rowMin + 1);
      if (count <= 0 || count > MAX_VISIBLE_LOCAL_TILES) {
        this._clearTiles();
        return;
      }

      const neededKeys = new Set();
      const toLoad = [];

      for (let row = rowMin; row <= rowMax; row++) {
        for (let col = colMin; col <= colMax; col++) {
          const key = `${this._item.id}_${meta.level}_${col}_${row}`;
          neededKeys.add(key);

          const existing = this._activeTiles.get(key);
          if (existing) {
            this._positionTileElement(existing.img, meta, col, row, dispW, dispH);
          } else {
            toLoad.push({ key, level: meta.level, col, row });
          }
        }
      }

      this._neededKeys = neededKeys;

      // Удаляем вышедшие за экран или от другого уровня тайлы
      for (const [key, data] of this._activeTiles) {
        if (!neededKeys.has(key)) {
          if (data.img.parentNode) data.img.parentNode.removeChild(data.img);
          data.img.src = '';
          if (data.objectUrl) URL.revokeObjectURL(data.objectUrl);
          this._activeTiles.delete(key);
        }
      }

      // Догружаем недостающие тайлы из IndexedDB
      for (let i = 0; i < toLoad.length; i++) {
        const req = toLoad[i];
        this._loadTileFromDb(req.key, meta, req.col, req.row);
      }
    },

    _loadTileFromDb: async function (key, meta, col, row) {
      try {
        const blob = await dbGetTile(key);
        if (!blob || !this._map || !this._tilesWrap) return;
        if (!this._neededKeys || !this._neededKeys.has(key)) return;
        if (this._activeTiles.has(key)) return;

        const objectUrl = URL.createObjectURL(blob);
        const img = L.DomUtil.create('img', 'wm-tiled-tile-img', this._tilesWrap);
        img.decoding = 'async';
        img.draggable = false;
        const dispW = Math.max(1, this._dispSize ? this._dispSize.x : 1);
        const dispH = Math.max(1, this._dispSize ? this._dispSize.y : 1);
        this._positionTileElement(img, meta, col, row, dispW, dispH);
        img.src = objectUrl;

        this._activeTiles.set(key, { img, objectUrl, col, row, level: meta.level });
      } catch (e) {}
    },

    _clearTiles: function () {
      if (this._neededKeys) this._neededKeys.clear();
      for (const [, data] of this._activeTiles) {
        if (data.img.parentNode) data.img.parentNode.removeChild(data.img);
        data.img.src = '';
        if (data.objectUrl) URL.revokeObjectURL(data.objectUrl);
      }
      this._activeTiles.clear();
    },

    setBounds: function (bounds) {
      this._corners = null;
      this._bounds = L.latLngBounds(bounds);
      if (this._map) {
        this._reset();
      }
      return this;
    },

    setCorners: function (corners) {
      this._corners = Array.isArray(corners) && corners.length === 4
        ? corners.map(c => L.latLng(c.lat, c.lng))
        : null;
      if (this._corners) {
        this._bounds = L.latLngBounds(this._corners);
      }
      if (this._map) {
        this._reset();
      }
      return this;
    },

    setOpacity: function (opacity) {
      this.options.opacity = opacity;
      this._updateOpacity();
      return this;
    },

    setRotation: function (deg) {
      this.options.rotation = ((deg % 360) + 360) % 360;
      if (this._rotWrap) {
        this._rotWrap.style.transform = this.options.rotation ? `rotate(${this.options.rotation}deg)` : '';
      }
      if (this._map) {
        this._scheduleTileUpdate();
      }
      return this;
    },

    setBlendMode: function (mode) {
      this.options.blendMode = mode || 'normal';
      this._updateBlendMode();
      return this;
    },

    getElement: function () {
      return this._rotWrap || this._container;
    }
  });

  // Быстрое чтение размеров PNG/JPEG/WebP/GIF из первых байтов файла (без декодирования картинки в памяти)
  async function readImageDimensionsFast(file) {
    try {
      const slice = file.slice(0, 262144);
      const buf = await slice.arrayBuffer();
      const v = new DataView(buf);
      const len = buf.byteLength;

      // PNG
      if (len >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a) {
        return { width: v.getUint32(16), height: v.getUint32(20) };
      }

      // GIF
      if (len >= 10 && v.getUint8(0) === 0x47 && v.getUint8(1) === 0x49 && v.getUint8(2) === 0x46) {
        return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
      }

      // WebP
      if (len >= 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
        const chunk = v.getUint32(12);
        if (chunk === 0x56503820 && len >= 30) { // 'VP8 '
          return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
        }
        if (chunk === 0x5650384c && len >= 25) { // 'VP8L'
          const bits = v.getUint32(21, true);
          return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        if (chunk === 0x56503858 && len >= 30) { // 'VP8X'
          const w = (v.getUint8(24) | (v.getUint8(25) << 8) | (v.getUint8(26) << 16)) + 1;
          const h = (v.getUint8(27) | (v.getUint8(28) << 8) | (v.getUint8(29) << 16)) + 1;
          return { width: w, height: h };
        }
      }

      // JPEG
      if (len >= 4 && v.getUint16(0) === 0xffd8) {
        let pos = 2;
        while (pos + 9 < len) {
          if (v.getUint8(pos) !== 0xff) break;
          while (pos < len && v.getUint8(pos) === 0xff) pos++;
          if (pos >= len) break;
          const marker = v.getUint8(pos);
          pos++;
          if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            continue;
          }
          if (pos + 2 > len) break;
          const segLen = v.getUint16(pos);
          const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
                        (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
          if (isSof && pos + 7 <= len) {
            return { width: v.getUint16(pos + 5), height: v.getUint16(pos + 3) };
          }
          if (segLen < 2) break;
          pos += segLen;
        }
      }
    } catch (e) {}
    return null;
  }

  // Нарезка крупного изображения через Web Worker + OffscreenCanvas + createImageBitmap
  function createTileSlicerWorker() {
    const workerSource = `
      self.onmessage = async function (e) {
        const msg = e.data;
        if (!msg || msg.cmd !== 'slice') return;

        let bitmap = null;
        try {
          const blob = msg.blob;
          const tileSize = msg.tileSize || 512;
          const mimeType = msg.mimeType || 'image/webp';
          const quality = msg.quality != null ? msg.quality : 0.9;
          const maxPixels = msg.maxPixels || (16384 * 16384);

          bitmap = await createImageBitmap(blob);
          const origWidth = bitmap.width;
          const origHeight = bitmap.height;

          if (!origWidth || !origHeight) {
            throw new Error('Нулевой размер изображения');
          }
          if (origWidth * origHeight > maxPixels) {
            throw new Error('Разрешение изображения (' + origWidth + '×' + origHeight + ') превышает лимит (16384×16384)');
          }

          // 1. Обзорная миниатюра для плавного отдаления и подложки
          const ovMax = 1024;
          const ovScale = Math.min(1, ovMax / Math.max(origWidth, origHeight));
          const ovW = Math.max(1, Math.round(origWidth * ovScale));
          const ovH = Math.max(1, Math.round(origHeight * ovScale));

          const ovCanvas = new OffscreenCanvas(ovW, ovH);
          const ovCtx = ovCanvas.getContext('2d');
          ovCtx.drawImage(bitmap, 0, 0, origWidth, origHeight, 0, 0, ovW, ovH);
          const overviewBlob = await ovCanvas.convertToBlob({ type: mimeType, quality });

          // 2. Пирамида уровней (уровень 0 = оригинал, уровень 1 = 1/2 или 1/4 для крупных карт)
          const levelSpecs = [
            { level: 0, width: origWidth, height: origHeight, scale: 1 }
          ];
          const maxDim = Math.max(origWidth, origHeight);
          if (maxDim > tileSize * 4) {
            const s1 = maxDim > 6144 ? 0.25 : 0.5;
            const w1 = Math.max(1, Math.round(origWidth * s1));
            const h1 = Math.max(1, Math.round(origHeight * s1));
            if (Math.max(w1, h1) > 1024) {
              levelSpecs.push({ level: 1, width: w1, height: h1, scale: s1 });
            }
          }

          const levelsMeta = levelSpecs.map(spec => ({
            level: spec.level,
            width: spec.width,
            height: spec.height,
            tileSize: tileSize,
            cols: Math.ceil(spec.width / tileSize),
            rows: Math.ceil(spec.height / tileSize)
          }));

          const totalTiles = levelsMeta.reduce((acc, l) => acc + l.cols * l.rows, 0);

          self.postMessage({
            type: 'meta',
            origWidth,
            origHeight,
            tileSize,
            levels: levelsMeta,
            totalTiles,
            overviewBlob
          });

          // 3. Потоковая нарезка тайлов батчами
          const tileCanvas = new OffscreenCanvas(tileSize, tileSize);
          const tileCtx = tileCanvas.getContext('2d');

          let done = 0;
          let batch = [];
          const BATCH_SIZE = 12;

          for (let li = 0; li < levelSpecs.length; li++) {
            const spec = levelSpecs[li];
            const meta = levelsMeta[li];
            const invScale = 1 / spec.scale;

            for (let row = 0; row < meta.rows; row++) {
              const dy = row * tileSize;
              const dh = Math.min(tileSize, meta.height - dy);
              const sy = Math.min(origHeight, dy * invScale);
              const sh = Math.max(0.01, Math.min(origHeight - sy, dh * invScale));

              for (let col = 0; col < meta.cols; col++) {
                const dx = col * tileSize;
                const dw = Math.min(tileSize, meta.width - dx);
                const sx = Math.min(origWidth, dx * invScale);
                const sw = Math.max(0.01, Math.min(origWidth - sx, dw * invScale));

                if (tileCanvas.width !== dw || tileCanvas.height !== dh) {
                  tileCanvas.width = dw;
                  tileCanvas.height = dh;
                } else {
                  tileCtx.clearRect(0, 0, dw, dh);
                }

                tileCtx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
                const tileBlob = await tileCanvas.convertToBlob({ type: mimeType, quality });

                batch.push({ level: meta.level, col, row, blob: tileBlob });
                done++;

                if (batch.length >= BATCH_SIZE) {
                  self.postMessage({ type: 'batch', tiles: batch, done, total: totalTiles });
                  batch = [];
                }
              }
            }
          }

          if (batch.length > 0) {
            self.postMessage({ type: 'batch', tiles: batch, done, total: totalTiles });
            batch = [];
          }

          self.postMessage({ type: 'done', total: totalTiles });
        } catch (err) {
          self.postMessage({ type: 'error', message: (err && err.message) || String(err) });
        } finally {
          if (bitmap && typeof bitmap.close === 'function') {
            try { bitmap.close(); } catch (e) {}
          }
        }
      };
    `;
    const blob = new Blob([workerSource], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    worker._blobUrl = url;
    return worker;
  }

  function canvasToBlobAsync(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => {
        if (b) resolve(b);
        else reject(new Error('Не удалось кодировать тайл'));
      }, type, quality);
    });
  }

  // Фолбэк нарезки в основном потоке (если устройство/браузер не поддерживает OffscreenCanvas в Worker)
  async function sliceImageFallbackMainThread(file, opts, hooks) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Не удалось прочитать файл как изображение.'));
        el.src = objectUrl;
      });

      const origWidth = img.naturalWidth;
      const origHeight = img.naturalHeight;
      if (origWidth * origHeight > MAX_TILED_IMAGE_PIXELS) {
        throw new Error(`Слишком высокое разрешение (${origWidth}×${origHeight} px). Лимит — 16384×16384 px.`);
      }

      const tileSize = opts.tileSize || DEFAULT_TILE_SIZE;
      const mimeType = opts.mimeType || 'image/webp';
      const quality = opts.quality != null ? opts.quality : 0.9;

      const ovMax = 1024;
      const ovScale = Math.min(1, ovMax / Math.max(origWidth, origHeight));
      const ovCanvas = document.createElement('canvas');
      ovCanvas.width = Math.max(1, Math.round(origWidth * ovScale));
      ovCanvas.height = Math.max(1, Math.round(origHeight * ovScale));
      ovCanvas.getContext('2d').drawImage(img, 0, 0, origWidth, origHeight, 0, 0, ovCanvas.width, ovCanvas.height);
      const overviewBlob = await canvasToBlobAsync(ovCanvas, mimeType, quality);

      const levelSpecs = [{ level: 0, width: origWidth, height: origHeight, scale: 1 }];
      const maxDim = Math.max(origWidth, origHeight);
      if (maxDim > tileSize * 4) {
        const s1 = maxDim > 6144 ? 0.25 : 0.5;
        const w1 = Math.max(1, Math.round(origWidth * s1));
        const h1 = Math.max(1, Math.round(origHeight * s1));
        if (Math.max(w1, h1) > 1024) {
          levelSpecs.push({ level: 1, width: w1, height: h1, scale: s1 });
        }
      }

      const levelsMeta = levelSpecs.map(spec => ({
        level: spec.level,
        width: spec.width,
        height: spec.height,
        tileSize,
        cols: Math.ceil(spec.width / tileSize),
        rows: Math.ceil(spec.height / tileSize)
      }));
      const totalTiles = levelsMeta.reduce((acc, l) => acc + l.cols * l.rows, 0);

      await hooks.onMeta({ origWidth, origHeight, tileSize, levels: levelsMeta, totalTiles, overviewBlob });

      const tileCanvas = document.createElement('canvas');
      const tileCtx = tileCanvas.getContext('2d');
      let done = 0;
      let batch = [];

      for (let li = 0; li < levelSpecs.length; li++) {
        const spec = levelSpecs[li];
        const meta = levelsMeta[li];
        const invScale = 1 / spec.scale;

        for (let row = 0; row < meta.rows; row++) {
          const dy = row * tileSize;
          const dh = Math.min(tileSize, meta.height - dy);
          const sy = Math.min(origHeight, dy * invScale);
          const sh = Math.max(0.01, Math.min(origHeight - sy, dh * invScale));

          for (let col = 0; col < meta.cols; col++) {
            if (hooks.isCancelled()) return;
            const dx = col * tileSize;
            const dw = Math.min(tileSize, meta.width - dx);
            const sx = Math.min(origWidth, dx * invScale);
            const sw = Math.max(0.01, Math.min(origWidth - sx, dw * invScale));

            if (tileCanvas.width !== dw || tileCanvas.height !== dh) {
              tileCanvas.width = dw;
              tileCanvas.height = dh;
            } else {
              tileCtx.clearRect(0, 0, dw, dh);
            }

            tileCtx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
            const tileBlob = await canvasToBlobAsync(tileCanvas, mimeType, quality);
            batch.push({ level: meta.level, col, row, blob: tileBlob });
            done++;

            if (batch.length >= 8) {
              await hooks.onBatch(batch, done, totalTiles);
              batch = [];
              await new Promise(r => setTimeout(r, 0));
            }
          }
        }
      }
      if (batch.length > 0 && !hooks.isCancelled()) {
        await hooks.onBatch(batch, done, totalTiles);
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  function openDB() {
    return new Promise((resolve) => {
      const req = indexedDB.open('WM_Overlays_DB', 3);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains('overlays')) {
          d.createObjectStore('overlays', { keyPath: 'id' });
        }
        if (!d.objectStoreNames.contains('overlay_tiles')) {
          const tileStore = d.createObjectStore('overlay_tiles', { keyPath: 'key' });
          tileStore.createIndex('overlayId', 'overlayId', { unique: false });
        }
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => { console.warn('IndexedDB Overlays недоступен'); resolve(null); };
    });
  }

  function dbPut(item) {
    if (!db) return;
    try {
      const tx = db.transaction('overlays', 'readwrite');
      tx.objectStore('overlays').put(item);
    } catch (e) {}
  }

  function dbDelete(id) {
    if (!db) return;
    try {
      const tx = db.transaction('overlays', 'readwrite');
      tx.objectStore('overlays').delete(id);
    } catch (e) {}
  }

  function dbGetAll() {
    return new Promise((resolve) => {
      if (!db) return resolve([]);
      try {
        const tx = db.transaction('overlays', 'readonly');
        const req = tx.objectStore('overlays').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  function dbGetTile(key) {
    return new Promise((resolve) => {
      if (!db) return resolve(null);
      try {
        const tx = db.transaction('overlay_tiles', 'readonly');
        const req = tx.objectStore('overlay_tiles').get(key);
        req.onsuccess = () => resolve(req.result ? req.result.blob : null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  function dbPutTilesBatch(records) {
    return new Promise((resolve, reject) => {
      if (!db || !records || !records.length) return resolve();
      try {
        const tx = db.transaction('overlay_tiles', 'readwrite');
        const store = tx.objectStore('overlay_tiles');
        for (let i = 0; i < records.length; i++) {
          store.put(records[i]);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Ошибка записи тайлов в IndexedDB'));
      } catch (e) { reject(e); }
    });
  }

  function dbDeleteOverlayTiles(overlayId) {
    return new Promise((resolve) => {
      if (!db || !overlayId) return resolve();
      try {
        const tx = db.transaction('overlay_tiles', 'readwrite');
        const store = tx.objectStore('overlay_tiles');
        const idx = store.index('overlayId');
        const req = idx.openKeyCursor(IDBKeyRange.only(overlayId));
        req.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }











  function getMetersPerDegLng(lat) {
    const rad = lat * Math.PI / 180;
    return METERS_PER_DEG_LAT * (Math.cos(rad) || 0.00001);
  }

  function computeUnrotatedBounds(center, widthMeters, heightMeters) {
    const dLat = (heightMeters / 2) / METERS_PER_DEG_LAT;
    const dLng = (widthMeters / 2) / getMetersPerDegLng(center.lat);
    return [
      [center.lat - dLat, center.lng - dLng],
      [center.lat + dLat, center.lng + dLng]
    ];
  }

  function computeRotatedCorners(center, widthMeters, heightMeters, rotationDeg) {
    const halfW = widthMeters / 2;
    const halfH = heightMeters / 2;
    const rad = (rotationDeg || 0) * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const mPerLng = getMetersPerDegLng(center.lat);

    const localPts = [
      { x: -halfW, y: halfH },  // NW
      { x: halfW, y: halfH },   // NE
      { x: halfW, y: -halfH },  // SE
      { x: -halfW, y: -halfH }  // SW
    ];

    return localPts.map(pt => {
      const rotX = pt.x * cos + pt.y * sin;
      const rotY = -pt.x * sin + pt.y * cos;
      return L.latLng(
        center.lat + rotY / METERS_PER_DEG_LAT,
        center.lng + rotX / mPerLng
      );
    });
  }

  function computeRotationHandlePoint(center, widthMeters, heightMeters, rotationDeg, offsetPx = 36) {
    const halfH = heightMeters / 2;
    const rad = (rotationDeg || 0) * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const mPerLng = getMetersPerDegLng(center.lat);

    const currentZoom = map.getZoom();
    const metersPerPixel = (40075016.686 * Math.abs(Math.cos(center.lat * Math.PI / 180))) / (256 * Math.pow(2, currentZoom));
    const offsetMeters = offsetPx * metersPerPixel;

    const topDist = halfH + Math.max(10, offsetMeters);
    const rotX = topDist * sin;
    const rotY = topDist * cos;

    return L.latLng(
      center.lat + rotY / METERS_PER_DEG_LAT,
      center.lng + rotX / mPerLng
    );
  }

  function parseKmlGroundOverlay(kmlText) {
    try {
      const parser = new DOMParser();
      const xml = parser.parseFromString(kmlText, 'text/xml');

      function findTag(root, name) {
        let el = root.getElementsByTagName(name)[0];
        if (!el) el = root.getElementsByTagName(name.toLowerCase())[0];
        if (!el) {
          const all = root.getElementsByTagName('*');
          const lower = name.toLowerCase();
          for (let i = 0; i < all.length; i++) {
            if ((all[i].localName || '').toLowerCase() === lower) return all[i];
          }
        }
        return el;
      }

      function getTagFloat(root, name, fallback = NaN) {
        const el = findTag(root, name);
        if (!el || !el.textContent) return fallback;
        const v = parseFloat(el.textContent.trim());
        return isNaN(v) ? fallback : v;
      }

      function getTagText(root, name) {
        const el = findTag(root, name);
        return el && el.textContent ? el.textContent.trim() : '';
      }

      // 1. Проверяем наличие нескольких GroundOverlay (тайловый KML / ЭтоМесто)
      const allOverlays = xml.getElementsByTagName('GroundOverlay');
      if (allOverlays.length > 0) {
        const tiles = [];
        let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;

        for (let i = 0; i < allOverlays.length; i++) {
          const node = allOverlays[i];
          const iconNode = findTag(node, 'Icon');
          const href = iconNode ? getTagText(iconNode, 'href') : '';
          const box = findTag(node, 'LatLonBox');

          if (box) {
            const n = getTagFloat(box, 'north');
            const s = getTagFloat(box, 'south');
            const e = getTagFloat(box, 'east');
            const w = getTagFloat(box, 'west');
            const rot = getTagFloat(box, 'rotation', 0);

            if (!isNaN(n) && !isNaN(s) && !isNaN(e) && !isNaN(w)) {
              if (n > maxLat) maxLat = n;
              if (s < minLat) minLat = s;
              if (e > maxLng) maxLng = e;
              if (w < minLng) minLng = w;

              tiles.push({
                href,
                bounds: [[s, w], [n, e]],
                rotation: rot
              });
            }
          }
        }

        if (tiles.length > 1 || (tiles.length === 1 && tiles[0].href && /^https?:\/\//i.test(tiles[0].href))) {
          const docName = getTagText(xml, 'name') || 'KML Слой';
          const center = L.latLng((minLat + maxLat) / 2, (minLng + maxLng) / 2);
          const heightMeters = Math.abs(maxLat - minLat) * METERS_PER_DEG_LAT;
          const widthMeters = Math.abs(maxLng - minLng) * getMetersPerDegLng(center.lat);

          return {
            isMultiTile: true,
            name: docName,
            tiles,
            center,
            widthMeters,
            heightMeters,
            bounds: [[minLat, minLng], [maxLat, maxLng]]
          };
        }
      }

      // 2. Обычный одиночный KML (LatLonQuad или LatLonBox)
      const quad = findTag(xml, 'LatLonQuad');
      if (quad) {
        const coordsStr = getTagText(quad, 'coordinates');
        const pts = coordsStr.trim().split(/\s+/).map(p => {
          const parts = p.split(',');
          return { lng: parseFloat(parts[0]), lat: parseFloat(parts[1]) };
        }).filter(p => !isNaN(p.lat) && !isNaN(p.lng));
        if (pts.length >= 4) {
          // В KML gx:LatLonQuad порядок: SW, SE, NE, NW
          const corners = [
            L.latLng(pts[3].lat, pts[3].lng), // NW
            L.latLng(pts[2].lat, pts[2].lng), // NE
            L.latLng(pts[1].lat, pts[1].lng), // SE
            L.latLng(pts[0].lat, pts[0].lng)  // SW
          ];
          const center = computeQuadCentroid(corners);
          const sz = computeQuadSizeMeters(corners);
          return {
            isMultiTile: false,
            name: getTagText(xml, 'name') || '',
            freeCorners: true,
            corners,
            center,
            widthMeters: sz.widthMeters,
            heightMeters: sz.heightMeters,
            rotation: 0
          };
        }
      }

      const box = findTag(xml, 'LatLonBox');
      if (!box) return null;

      const n = getTagFloat(box, 'north');
      const s = getTagFloat(box, 'south');
      const e = getTagFloat(box, 'east');
      const w = getTagFloat(box, 'west');
      const rot = getTagFloat(box, 'rotation', 0);

      if (!isNaN(n) && !isNaN(s) && !isNaN(e) && !isNaN(w)) {
        const center = L.latLng((n + s) / 2, (e + w) / 2);
        const heightMeters = Math.abs(n - s) * METERS_PER_DEG_LAT;
        const widthMeters = Math.abs(e - w) * getMetersPerDegLng(center.lat);
        return {
          isMultiTile: false,
          name: getTagText(xml, 'name') || '',
          center,
          widthMeters,
          heightMeters,
          rotation: rot
        };
      }
    } catch (err) {
      console.warn('Ошибка парсинга KML:', err);
    }
    return null;
  }

  function getOverlayImageSrc(item) {
    if (!item) return '';
    if (item.objectUrl) return item.objectUrl;
    if (item.blob instanceof Blob) {
      item.objectUrl = URL.createObjectURL(item.blob);
      return item.objectUrl;
    }
    return item.dataUrl || '';
  }

  function revokeOverlayObjectUrl(item) {
    if (item && item.objectUrl) {
      URL.revokeObjectURL(item.objectUrl);
      item.objectUrl = null;
    }
  }

  function renderOverlayLayer(item) {
    if (item.layer) {
      map.removeLayer(item.layer);
      item.layer = null;
    }
    if (item.markersGroup) {
      map.removeLayer(item.markersGroup);
      item.markersGroup = null;
    }
    if (item.nwSelectPin) {
      map.removeLayer(item.nwSelectPin);
      item.nwSelectPin = null;
    }

    const paneName = getOrCreateOverlayPane(item);
    if (item.visible === false || item._puppetHidden) return;

    const opacity = (item.opacity !== undefined ? item.opacity : 80) / 100;

    // ВАРИАНТ А: Мультитайловый KML (ЭтоМесто и др.)
    if (item.isMultiTile && Array.isArray(item.tiles)) {
      item.layer = new KmlTileLayer(item.tiles, item.bounds, {
        pane: paneName,
        opacity: opacity,
        blendMode: item.blendMode || 'normal',
        name: item.name
      }).addTo(map);
      return;
    }

    const hasFreeCorners = !!(item.freeCorners && Array.isArray(item.corners) && item.corners.length === 4);

    if (!hasFreeCorners && item.aspectLocked !== false) {
      const aspect = getOriginalAspect(item);
      item.heightMeters = Math.max(20, Math.round(item.widthMeters / aspect));
    }

    const unrotatedBounds = computeUnrotatedBounds(item.center, item.widthMeters, item.heightMeters);
    const layerCorners = hasFreeCorners ? item.corners : null;

    // ВАРИАНТ Б: Крупное изображение, нарезанное на локальные тайлы
    if (item.isTiledImage && Array.isArray(item.levels)) {
      item.layer = new TiledImageOverlay(item, unrotatedBounds, {
        pane: paneName,
        opacity: opacity,
        rotation: item.rotation || 0,
        blendMode: item.blendMode || 'normal',
        corners: layerCorners,
        interactive: false
      }).addTo(map);

      renderNwSelectPin(item);
      if (activeOverlayId === item.id) {
        renderEditHandles(item);
      }
      return;
    }

    // ВАРИАНТ В: Одиночная пользовательская растровая карта
    const imgSrc = getOverlayImageSrc(item);
    if (!imgSrc) return;

    item.layer = new RotatedImageOverlay(imgSrc, unrotatedBounds, {
      pane: paneName,
      opacity: opacity,
      rotation: item.rotation || 0,
      blendMode: item.blendMode || 'normal',
      corners: layerCorners,
      interactive: false
    }).addTo(map);

    renderNwSelectPin(item);

    if (activeOverlayId === item.id) {
      renderEditHandles(item);
    }
  }

  function renderNwSelectPin(item) {
    if (item.nwSelectPin) {
      map.removeLayer(item.nwSelectPin);
      item.nwSelectPin = null;
    }

    if (!item.center || !item.widthMeters) return;

    const corners = (item.freeCorners && Array.isArray(item.corners) && item.corners.length === 4)
      ? item.corners
      : computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
    const nw = corners[0];
    const isAct = activeOverlayId === item.id;

    const pinIcon = L.divIcon({
      className: 'wm-overlay-select-pin-wrap',
      html: `
        <div class="wm-overlay-select-pin ${isAct ? 'active' : ''}" title="Редактировать «${escapeHtml(item.name)}»">
          <span class="ov-pin-icon">⚙️</span>
          <span class="ov-pin-label">${escapeHtml(item.name)}</span>
        </div>
      `,
      iconSize: [0, 0]
    });

    item.nwSelectPin = L.marker(nw, {
      pane: 'wm-overlay-handles',
      icon: pinIcon,
      interactive: true,
      zIndexOffset: isAct ? 2600 : 2300
    }).addTo(map);

    item.nwSelectPin.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      L.DomEvent.preventDefault(e);
      selectOverlay(item.id);
    });
  }

  function renderEditHandles(item) {
    if (item.markersGroup) {
      map.removeLayer(item.markersGroup);
      item.markersGroup = null;
    }

    if (item.isMultiTile) return; // У KML тайлов фиксированная геометрия

    item.markersGroup = L.layerGroup().addTo(map);

    const isFree = !!(item.freeCorners && Array.isArray(item.corners) && item.corners.length === 4);
    const corners = isFree
      ? item.corners.map(c => L.latLng(c.lat, c.lng))
      : computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
    if (isFree) item.corners = corners;

    const nw = corners[0], ne = corners[1], se = corners[2], sw = corners[3];

    // Рамка полигона
    const poly = L.polygon([nw, ne, se, sw], {
      pane: 'wm-top-lines',
      color: isFree ? '#8b5cf6' : '#0284c7',
      weight: 2,
      dashArray: '5, 5',
      fill: false,
      className: 'wm-overlay-frame-poly',
      interactive: true
    }).addTo(item.markersGroup);

    poly.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      selectOverlay(item.id);
    });

    const getRotPoint = (curCorners) => isFree
      ? computeTopNormalHandlePoint(curCorners)
      : computeRotationHandlePoint(item.center, item.widthMeters, item.heightMeters, item.rotation);

    const cornerMarkers = [];

    // 1. Центральный маркер сдвига
    const centerIcon = L.divIcon({
      className: 'wm-overlay-handle-wrap',
      html: '<div class="wm-overlay-handle-dot center" title="Переместить карту (тяните)">✥</div>',
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });

    const centerMarker = L.marker(item.center, {
      pane: 'wm-overlay-handles',
      icon: centerIcon,
      draggable: true,
      zIndexOffset: 3200
    }).addTo(item.markersGroup);

    centerMarker.on('drag', (e) => {
      const prevCenter = item.center;
      const newCenter = e.target.getLatLng();
      const dLat = newCenter.lat - prevCenter.lat;
      const dLng = newCenter.lng - prevCenter.lng;
      item.center = newCenter;

      if (isFree && item.corners) {
        item.corners = item.corners.map(c => L.latLng(c.lat + dLat, c.lng + dLng));
        if (item.layer && item.layer.setCorners) item.layer.setCorners(item.corners);
        poly.setLatLngs(item.corners);
        cornerMarkers.forEach((m, idx) => m.setLatLng(item.corners[idx]));
        const rp = getRotPoint(item.corners);
        rotMarker.setLatLng(rp);
        const curTopCenter = L.latLng((item.corners[0].lat + item.corners[1].lat) / 2, (item.corners[0].lng + item.corners[1].lng) / 2);
        stemLine.setLatLngs([curTopCenter, rp]);
        if (item.nwSelectPin) item.nwSelectPin.setLatLng(item.corners[0]);
      } else {
        const bounds = computeUnrotatedBounds(item.center, item.widthMeters, item.heightMeters);
        item.layer.setBounds(bounds);
        const newCorners = computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
        poly.setLatLngs(newCorners);
        if (scaleMarker) scaleMarker.setLatLng(newCorners[1]);
        const rp = getRotPoint(newCorners);
        rotMarker.setLatLng(rp);
        const curTopCenter = L.latLng((newCorners[0].lat + newCorners[1].lat) / 2, (newCorners[0].lng + newCorners[1].lng) / 2);
        stemLine.setLatLngs([curTopCenter, rp]);
        if (item.nwSelectPin) item.nwSelectPin.setLatLng(newCorners[0]);
      }
      updateHudCoords(item);
    });

    centerMarker.on('dragend', () => {
      saveOverlay(item);
      renderOverlayLayer(item);
    });

    // 2. Угловые маркеры (4 независимых в режиме перспективы ИЛИ 1 масштабирующий в обычном)
    let scaleMarker = null;

    if (isFree) {
      const cornerLabels = ['↖', '↗', '↘', '↙'];
      const cornerTitles = [
        'Левый верхний угол (тяните для искажения)',
        'Правый верхний угол (тяните для искажения)',
        'Правый нижний угол (тяните для искажения)',
        'Левый нижний угол (тяните для искажения)'
      ];

      corners.forEach((cPt, idx) => {
        const cIcon = L.divIcon({
          className: 'wm-overlay-handle-wrap',
          html: `<div class="wm-overlay-handle-dot corner-free" title="${cornerTitles[idx]}">${cornerLabels[idx]}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        const cm = L.marker(cPt, {
          pane: 'wm-overlay-handles',
          icon: cIcon,
          draggable: true,
          zIndexOffset: 3500 + idx
        }).addTo(item.markersGroup);

        cm.on('drag', (e) => {
          const draggedLL = e.target.getLatLng();
          const candidate = item.corners.map((c, i) => (i === idx ? draggedLL : c));
          if (!isConvexQuadLatLng(candidate, map)) {
            e.target.setLatLng(item.corners[idx]);
            return;
          }

          item.corners = candidate;
          item.center = computeQuadCentroid(item.corners);
          const sz = computeQuadSizeMeters(item.corners);
          item.widthMeters = sz.widthMeters;
          item.heightMeters = sz.heightMeters;

          if (item.layer && item.layer.setCorners) {
            item.layer.setCorners(item.corners);
          }
          poly.setLatLngs(item.corners);
          centerMarker.setLatLng(item.center);

          const rp = getRotPoint(item.corners);
          rotMarker.setLatLng(rp);
          const curTopCenter = L.latLng((item.corners[0].lat + item.corners[1].lat) / 2, (item.corners[0].lng + item.corners[1].lng) / 2);
          stemLine.setLatLngs([curTopCenter, rp]);
          if (idx === 0 && item.nwSelectPin) item.nwSelectPin.setLatLng(item.corners[0]);
          updateHudCoords(item);
        });

        cm.on('dragend', () => {
          saveOverlay(item);
          renderOverlayLayer(item);
        });

        cornerMarkers.push(cm);
      });
    } else {
      const scaleIcon = L.divIcon({
        className: 'wm-overlay-handle-wrap',
        html: '<div class="wm-overlay-handle-dot corner" title="Изменить размер (потяните)">⤢</div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });

      scaleMarker = L.marker(ne, {
        pane: 'wm-overlay-handles',
        icon: scaleIcon,
        draggable: true,
        zIndexOffset: 3500
      }).addTo(item.markersGroup);

      scaleMarker.on('drag', (e) => {
        const curLatLng = e.target.getLatLng();
        const c = item.center;
        const mPerLng = getMetersPerDegLng(c.lat);

        const dxWorld = (curLatLng.lng - c.lng) * mPerLng;
        const dyWorld = (curLatLng.lat - c.lat) * METERS_PER_DEG_LAT;

        const rad = (item.rotation || 0) * Math.PI / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);

        const localX = Math.abs(dxWorld * cos - dyWorld * sin);
        const localY = Math.abs(dxWorld * sin + dyWorld * cos);

        const origAspect = getOriginalAspect(item);

        if (item.aspectLocked !== false) {
          const targetHalfW = Math.max(10, Math.round(Math.max(localX, localY * origAspect)));
          item.widthMeters = targetHalfW * 2;
          item.heightMeters = Math.max(20, Math.round(item.widthMeters / origAspect));
        } else {
          item.widthMeters = Math.max(20, Math.round(localX * 2));
          item.heightMeters = Math.max(20, Math.round(localY * 2));
        }

        const bounds = computeUnrotatedBounds(item.center, item.widthMeters, item.heightMeters);
        item.layer.setBounds(bounds);

        const newCorners = computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
        poly.setLatLngs(newCorners);
        rotMarker.setLatLng(computeRotationHandlePoint(item.center, item.widthMeters, item.heightMeters, item.rotation));
        if (item.nwSelectPin) item.nwSelectPin.setLatLng(newCorners[0]);
        stemLine.setLatLngs([
          L.latLng((newCorners[0].lat + newCorners[1].lat) / 2, (newCorners[0].lng + newCorners[1].lng) / 2),
          rotMarker.getLatLng()
        ]);
      });

      scaleMarker.on('dragend', () => {
        saveOverlay(item);
        renderOverlayLayer(item);
      });
    }

    // 3. Выносной рычаг поворота
    const rotPoint = getRotPoint(corners);
    const topCenter = L.latLng((nw.lat + ne.lat) / 2, (nw.lng + ne.lng) / 2);

    const stemLine = L.polyline([topCenter, rotPoint], {
      pane: 'wm-top-lines',
      color: isFree ? '#8b5cf6' : '#0284c7',
      weight: 2,
      dashArray: '3, 3',
      interactive: false
    }).addTo(item.markersGroup);

    const rotIcon = L.divIcon({
      className: 'wm-overlay-handle-wrap',
      html: '<div class="wm-overlay-handle-dot rotate" title="Повернуть карту (потяните)">↻</div>',
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });

    const rotMarker = L.marker(rotPoint, {
      pane: 'wm-overlay-handles',
      icon: rotIcon,
      draggable: true,
      zIndexOffset: 3400
    }).addTo(item.markersGroup);

    rotMarker.on('drag', (e) => {
      const curLatLng = e.target.getLatLng();
      const c = item.center;
      const mPerLng = getMetersPerDegLng(c.lat);

      const dx = (curLatLng.lng - c.lng) * mPerLng;
      const dy = (curLatLng.lat - c.lat) * METERS_PER_DEG_LAT;

      let angleDeg = Math.atan2(dx, dy) * (180 / Math.PI);
      if (angleDeg < 0) angleDeg += 360;
      const newRot = Math.round(angleDeg);
      const deltaDeg = newRot - (item.rotation || 0);
      item.rotation = newRot;

      if (isFree && item.corners) {
        item.corners = rotateLatLngPointsAroundCenter(item.corners, item.center, deltaDeg);
        if (item.layer && item.layer.setCorners) item.layer.setCorners(item.corners);
        poly.setLatLngs(item.corners);
        cornerMarkers.forEach((m, idx) => m.setLatLng(item.corners[idx]));
        if (item.nwSelectPin) item.nwSelectPin.setLatLng(item.corners[0]);
        const curTopCenter = L.latLng((item.corners[0].lat + item.corners[1].lat) / 2, (item.corners[0].lng + item.corners[1].lng) / 2);
        stemLine.setLatLngs([curTopCenter, curLatLng]);
      } else {
        item.layer.setRotation(item.rotation);
        const newCorners = computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
        poly.setLatLngs(newCorners);
        if (scaleMarker) scaleMarker.setLatLng(newCorners[1]);
        if (item.nwSelectPin) item.nwSelectPin.setLatLng(newCorners[0]);
        const curTopCenter = L.latLng((newCorners[0].lat + newCorners[1].lat) / 2, (newCorners[0].lng + newCorners[1].lng) / 2);
        stemLine.setLatLngs([curTopCenter, curLatLng]);
      }

      const rotVal = document.getElementById('ov-hud-rot-val');
      if (rotVal) rotVal.textContent = item.rotation + '°';
    });

    rotMarker.on('dragend', () => {
      saveOverlay(item);
      renderOverlayLayer(item);
    });
  }


  function saveOverlay(item) {
    if (item.isMultiTile) {
      const etSlug = extractEtomestoSlug(item);
      if (etSlug && !item.etomestoSlug) item.etomestoSlug = etSlug;
      const cleanTiles = Array.isArray(item.tiles)
        ? item.tiles.map(t => ({
            href: t.href,
            bounds: t.bounds,
            rotation: t.rotation || 0
          }))
        : [];
      dbPut({
        id: item.id,
        name: item.name,
        isMultiTile: true,
        tiles: cleanTiles,
        bounds: item.bounds,
        etomestoSlug: item.etomestoSlug || null,
        etomestoHost: item.etomestoHost || null,
        etomestoMode: item.etomestoMode || null,
        etomestoBlockSpan: item.etomestoBlockSpan || null,
        etomestoComplete: !!item.etomestoComplete,
        etomestoExpandState: item.etomestoExpandState || null,
        freeCorners: !!item.freeCorners,
        corners: (item.freeCorners && Array.isArray(item.corners))
          ? item.corners.map(c => ({ lat: c.lat, lng: c.lng }))
          : null,
        center: item.center ? { lat: item.center.lat, lng: item.center.lng } : null,
        widthMeters: item.widthMeters || 1000,
        heightMeters: item.heightMeters || 1000,
        visible: item.visible !== false,
        opacity: item.opacity !== undefined ? item.opacity : 85,
        blendMode: item.blendMode || 'normal',
        updatedAt: Date.now()
      });
      return;
    }

    const baseInitial = item.initial || (item.center ? {
      center: { lat: item.center.lat, lng: item.center.lng },
      widthMeters: item.widthMeters,
      heightMeters: item.heightMeters,
      rotation: item.rotation || 0,
      opacity: item.opacity || 80,
      blendMode: item.blendMode || 'normal',
      origAspect: getOriginalAspect(item)
    } : null);

    if (item.isTiledImage) {
      dbPut({
        id: item.id,
        name: item.name,
        isMultiTile: false,
        isTiledImage: true,
        origWidth: item.origWidth,
        origHeight: item.origHeight,
        tileSize: item.tileSize,
        levels: item.levels,
        freeCorners: !!item.freeCorners,
        corners: (item.freeCorners && Array.isArray(item.corners))
          ? item.corners.map(c => ({ lat: c.lat, lng: c.lng }))
          : null,
        totalTiles: item.totalTiles,
        overviewBlob: item.overviewBlob || null,
        center: item.center ? { lat: item.center.lat, lng: item.center.lng } : null,
        widthMeters: item.widthMeters,
        heightMeters: item.heightMeters,
        opacity: item.opacity,
        rotation: item.rotation,
        blendMode: item.blendMode,
        aspectLocked: item.aspectLocked !== false,
        origAspect: getOriginalAspect(item),
        visible: item.visible !== false,
        initial: baseInitial,
        updatedAt: Date.now()
      });
      return;
    }

    const record = {
      id: item.id,
      name: item.name,
      isMultiTile: false,
      isTiledImage: false,
      blob: item.blob || null,
      center: item.center ? { lat: item.center.lat, lng: item.center.lng } : null,
      widthMeters: item.widthMeters,
      heightMeters: item.heightMeters,
      opacity: item.opacity,
      rotation: item.rotation,
      blendMode: item.blendMode,
      aspectLocked: item.aspectLocked !== false,
      origAspect: getOriginalAspect(item),
      visible: item.visible !== false,
      initial: baseInitial,
      updatedAt: Date.now()
    };

    // Обратная совместимость для карт, сохранённых ранее в виде dataUrl
    if (!record.blob && item.dataUrl) {
      record.dataUrl = item.dataUrl;
    }

    dbPut(record);
  }

  function selectOverlay(id) {
    activeOverlayId = id;
    overlays.forEach(it => {
      if (it.id === id) {
        if (!it.isMultiTile) renderOverlayLayer(it);
        openHud(it);
      } else if (it.markersGroup) {
        map.removeLayer(it.markersGroup);
        it.markersGroup = null;
        if (it.nwSelectPin) {
          const el = it.nwSelectPin.getElement();
          if (el) {
            const pin = el.querySelector('.wm-overlay-select-pin');
            if (pin) pin.classList.remove('active');
          }
        }
      }
    });
  }

  function deselectOverlay() {
    if (activeOverlayId && overlays.has(activeOverlayId)) {
      const it = overlays.get(activeOverlayId);
      if (it.markersGroup) {
        map.removeLayer(it.markersGroup);
        it.markersGroup = null;
      }
      if (it.nwSelectPin) {
        const el = it.nwSelectPin.getElement();
        if (el) {
          const pin = el.querySelector('.wm-overlay-select-pin');
          if (pin) pin.classList.remove('active');
        }
      }
    }
    activeOverlayId = null;
    closeHud();
  }

  function nudgeOverlay(dir) {
    if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
    const it = overlays.get(activeOverlayId);
    if (it.isMultiTile || !it.center) return;

    const latMeters = moveStepMeters / METERS_PER_DEG_LAT;
    const lngMeters = moveStepMeters / getMetersPerDegLng(it.center.lat);

    let dLat = 0, dLng = 0;
    if (dir === 'up') dLat = latMeters;
    else if (dir === 'down') dLat = -latMeters;
    else if (dir === 'left') dLng = -lngMeters;
    else if (dir === 'right') dLng = lngMeters;

    it.center = L.latLng(it.center.lat + dLat, it.center.lng + dLng);
    if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
      it.corners = it.corners.map(c => L.latLng(c.lat + dLat, c.lng + dLng));
      if (it.layer && it.layer.setCorners) it.layer.setCorners(it.corners);
    } else {
      const bounds = computeUnrotatedBounds(it.center, it.widthMeters, it.heightMeters);
      if (it.layer) it.layer.setBounds(bounds);
    }
    renderEditHandles(it);
    if (it.nwSelectPin) {
      const corners = (it.freeCorners && it.corners)
        ? it.corners
        : computeRotatedCorners(it.center, it.widthMeters, it.heightMeters, it.rotation);
      it.nwSelectPin.setLatLng(corners[0]);
    }
    saveOverlay(it);
    updateHudCoords(it);
  }

  function scaleOverlay(factor) {
    if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
    const it = overlays.get(activeOverlayId);
    if (it.isMultiTile || !it.center) return;

    if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
      const nextCorners = scaleLatLngPointsAroundCenter(it.corners, it.center, factor);
      if (!isConvexQuadLatLng(nextCorners, map)) return;
      it.corners = nextCorners;
      const sz = computeQuadSizeMeters(it.corners);
      it.widthMeters = sz.widthMeters;
      it.heightMeters = sz.heightMeters;
      if (it.layer && it.layer.setCorners) it.layer.setCorners(it.corners);
    } else {
      it.widthMeters = Math.max(20, Math.round(it.widthMeters * factor));
      if (it.aspectLocked !== false) {
        const aspect = getOriginalAspect(it);
        it.heightMeters = Math.max(20, Math.round(it.widthMeters / aspect));
      } else {
        it.heightMeters = Math.max(20, Math.round(it.heightMeters * factor));
      }
      const bounds = computeUnrotatedBounds(it.center, it.widthMeters, it.heightMeters);
      if (it.layer) it.layer.setBounds(bounds);
    }

    renderEditHandles(it);
    if (it.nwSelectPin) {
      const corners = (it.freeCorners && it.corners)
        ? it.corners
        : computeRotatedCorners(it.center, it.widthMeters, it.heightMeters, it.rotation);
      it.nwSelectPin.setLatLng(corners[0]);
    }
    saveOverlay(it);
  }

  function rotateOverlay(degDelta) {
    if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
    const it = overlays.get(activeOverlayId);
    if (it.isMultiTile || !it.center) return;

    it.rotation = ((it.rotation || 0) + degDelta + 360) % 360;
    if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
      it.corners = rotateLatLngPointsAroundCenter(it.corners, it.center, degDelta);
      if (it.layer && it.layer.setCorners) it.layer.setCorners(it.corners);
    } else {
      if (it.layer) it.layer.setRotation(it.rotation);
    }
    renderEditHandles(it);
    if (it.nwSelectPin) {
      const corners = (it.freeCorners && it.corners)
        ? it.corners
        : computeRotatedCorners(it.center, it.widthMeters, it.heightMeters, it.rotation);
      it.nwSelectPin.setLatLng(corners[0]);
    }
    saveOverlay(it);
    const rotVal = document.getElementById('ov-hud-rot-val');
    if (rotVal) rotVal.textContent = Math.round(it.rotation) + '°';
  }

  function resetOverlay(id) {
    const targetId = id || activeOverlayId;
    if (!targetId || !overlays.has(targetId)) return;
    const it = overlays.get(targetId);

    if (it.isMultiTile) {
      it.opacity = 85;
      it.blendMode = 'normal';
      if (it.layer) {
        it.layer.setOpacity(0.85);
        it.layer.setBlendMode('normal');
      }
      saveOverlay(it);
      updateHudUI(it);
      WM.ui.showToast('↺ Параметры слоя сброшены');
      return;
    }

    if (it.initial) {
      it.center = L.latLng(it.initial.center.lat, it.initial.center.lng);
      it.widthMeters = it.initial.widthMeters;
      it.heightMeters = it.initial.heightMeters;
      it.rotation = it.initial.rotation || 0;
      it.opacity = it.initial.opacity !== undefined ? it.initial.opacity : 80;
      it.blendMode = it.initial.blendMode || 'normal';
    } else {
      it.rotation = 0;
      it.opacity = 80;
      it.blendMode = 'normal';
    }

    it.freeCorners = false;
    it.corners = null;
    it.aspectLocked = true;
    restoreAspectRatio(it);
    renderOverlayLayer(it);
    updateHudUI(it);
    WM.ui.showToast('↺ Параметры слоя сброшены к начальным');
  }

  function toggleAspectLock() {
    if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
    const it = overlays.get(activeOverlayId);
    if (it.isMultiTile || it.freeCorners) return;

    const nextLocked = (it.aspectLocked === false);
    it.aspectLocked = nextLocked;

    if (nextLocked) {
      restoreAspectRatio(it);
      WM.ui.showToast('🔒 Пропорции зафиксированы и восстановлены');
    } else {
      saveOverlay(it);
      WM.ui.showToast('🔓 Свободное изменение сторон');
    }

    updateHudUI(it);
  }

  function toggleFreeCorners() {
    if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
    const it = overlays.get(activeOverlayId);
    if (it.isMultiTile || !it.center) return;

    if (!it.freeCorners) {
      it.corners = computeRotatedCorners(it.center, it.widthMeters, it.heightMeters, it.rotation);
      it.freeCorners = true;
      it.aspectLocked = false;
      saveOverlay(it);
      renderOverlayLayer(it);
      updateHudUI(it);
      WM.ui.showToast('⬡ Тяните любой из 4 углов карты для искажения');
    } else {
      if (!confirm('Отключить режим свободных углов и выровнять карту в прямоугольник?')) return;
      const sz = Array.isArray(it.corners) && it.corners.length === 4
        ? computeQuadSizeMeters(it.corners)
        : { widthMeters: it.widthMeters, heightMeters: it.heightMeters };
      it.widthMeters = sz.widthMeters;
      it.heightMeters = sz.heightMeters;
      it.freeCorners = false;
      it.corners = null;
      saveOverlay(it);
      renderOverlayLayer(it);
      updateHudUI(it);
      WM.ui.showToast('📐 Прямоугольный режим восстановлен');
    }
  }

  function openHud(item) {
    // Закрываем нижнюю панель офлайн-архива, если она сейчас открыта
    if (WM.offlineArchives && typeof WM.offlineArchives.closeHud === 'function') {
      WM.offlineArchives.closeHud();
    }

    const hud = document.getElementById('overlay-hud');
    if (!hud) return;
    hud.hidden = false;
    updateHudUI(item);
  }

  function closeHud() {
    const hud = document.getElementById('overlay-hud');
    if (hud) hud.hidden = true;
  }

  function updateHudCoords(item) {
    const coordEl = document.getElementById('ov-hud-center-val');
    if (!coordEl || !item || !item.center) return;
    coordEl.textContent = `${item.center.lat.toFixed(5)}, ${item.center.lng.toFixed(5)}`;
  }

  function updateHudUI(item) {
    const hud = document.getElementById('overlay-hud');
    const title = document.getElementById('ov-hud-title');
    const opacitySlider = document.getElementById('ov-hud-opacity');
    const opacityVal = document.getElementById('ov-hud-opacity-val');
    const rotVal = document.getElementById('ov-hud-rot-val');
    const blendSelect = document.getElementById('ov-hud-blend');
    const lockBtn = document.getElementById('ov-btn-lock-aspect');
    const freeCornersBtn = document.getElementById('ov-btn-free-corners');
    const controlsGrid = hud ? hud.querySelector('.ov-hud-controls-grid') : null;
    const footerLeft = hud ? hud.querySelector('.ov-hud-footer-left') : null;
    
    // --- Обновление иконки и подсказки кнопки видимости ---
    const visBtn = document.getElementById('ov-btn-toggle-vis');
    if (visBtn) {
      const isVis = item.visible !== false;
      visBtn.textContent = isVis ? '👁️' : '🕶️';
      visBtn.title = isVis ? 'Скрыть этот слой' : 'Показать этот слой';
      visBtn.classList.toggle('off', !isVis);
    }
    // ------------------------------------------------------

    if (title) title.textContent = (item.isMultiTile ? '📜 ' : (item.isTiledImage ? '🧩 ' : '🗺️ ')) + (item.name || 'Слой карты');
    if (opacitySlider) opacitySlider.value = item.opacity !== undefined ? item.opacity : 80;
    if (opacityVal) opacityVal.textContent = (item.opacity !== undefined ? item.opacity : 80) + '%';
    if (rotVal) rotVal.textContent = Math.round(item.rotation || 0) + '°';
    if (blendSelect) blendSelect.value = item.blendMode || 'normal';

    // Для мультитайловых KML карт скрываем лишние элементы управления геометрией
    if (controlsGrid) controlsGrid.style.display = item.isMultiTile ? 'none' : '';
    if (footerLeft) footerLeft.style.display = item.isMultiTile ? 'none' : '';

    const isFree = !!(item.freeCorners && !item.isMultiTile);
    if (lockBtn && !item.isMultiTile) {
      const isLocked = item.aspectLocked !== false;
      lockBtn.classList.toggle('active', !isFree && isLocked);
      lockBtn.classList.toggle('disabled', isFree);
      lockBtn.textContent = isLocked ? '🔒' : '🔓';
    }
    if (freeCornersBtn && !item.isMultiTile) {
      freeCornersBtn.classList.toggle('active', isFree);
    }

    updateHudCoords(item);
  }

  function initHudEvents() {
    // --- Переключение видимости слоя из HUD ---
    document.getElementById('ov-btn-toggle-vis')?.addEventListener('click', () => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      const it = overlays.get(activeOverlayId);
      const isVisible = WM.imageOverlay.toggleOverlayVisibility(activeOverlayId);
      updateHudUI(it);
      if (window.updateQuickSwapUI) window.updateQuickSwapUI();
      WM.ui.showToast(isVisible ? `👁️ Слой «${it.name}» показан` : `🕶️ Слой «${it.name}» скрыт`);
    });
    // -----------------------------------------

    document.getElementById('ov-btn-nudge-up')?.addEventListener('click', () => nudgeOverlay('up'));
    document.getElementById('ov-btn-nudge-down')?.addEventListener('click', () => nudgeOverlay('down'));
    document.getElementById('ov-btn-nudge-left')?.addEventListener('click', () => nudgeOverlay('left'));
    document.getElementById('ov-btn-nudge-right')?.addEventListener('click', () => nudgeOverlay('right'));

    document.getElementById('ov-btn-scale-plus')?.addEventListener('click', () => scaleOverlay(1.05));
    document.getElementById('ov-btn-scale-minus')?.addEventListener('click', () => scaleOverlay(0.95));

    document.getElementById('ov-btn-free-corners')?.addEventListener('click', toggleFreeCorners);

    document.getElementById('ov-btn-rot-ccw')?.addEventListener('click', () => rotateOverlay(-1));
    document.getElementById('ov-btn-rot-cw')?.addEventListener('click', () => rotateOverlay(1));

    document.getElementById('ov-btn-lock-aspect')?.addEventListener('click', toggleAspectLock);
    document.getElementById('ov-btn-puppet-warp')?.addEventListener('click', () => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      openPuppetWarpForOverlay(overlays.get(activeOverlayId));
    });
    document.getElementById('ov-btn-reset')?.addEventListener('click', () => resetOverlay());

    document.getElementById('ov-hud-step')?.addEventListener('change', (e) => {
      moveStepMeters = parseFloat(e.target.value) || 5;
    });

    const opSlider = document.getElementById('ov-hud-opacity');
    const applyOpacityFromSlider = (value, shouldSave) => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      const it = overlays.get(activeOverlayId);
      it.opacity = parseInt(value, 10);

      const opVal = document.getElementById('ov-hud-opacity-val');
      if (opVal) opVal.textContent = it.opacity + '%';

      if (it.layer && typeof it.layer.setOpacity === 'function') {
        it.layer.setOpacity(it.opacity / 100);
      }
      if (shouldSave) {
        saveOverlay(it);
      }
    };

    opSlider?.addEventListener('input', (e) => applyOpacityFromSlider(e.target.value, false));
    opSlider?.addEventListener('change', (e) => applyOpacityFromSlider(e.target.value, true));

    const blendSelect = document.getElementById('ov-hud-blend');
    blendSelect?.addEventListener('change', (e) => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      const it = overlays.get(activeOverlayId);
      it.blendMode = e.target.value || 'normal';

      const pane = map.getPane('wm-ov-pane-' + it.id);
      if (pane) {
        pane.style.mixBlendMode = it.blendMode !== 'normal' ? it.blendMode : '';
      }
      if (it.layer && typeof it.layer.setBlendMode === 'function') {
        it.layer.setBlendMode(it.blendMode);
      }
      saveOverlay(it);
    });

    document.getElementById('ov-btn-flyto')?.addEventListener('click', () => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      const it = overlays.get(activeOverlayId);
      if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
        map.fitBounds(L.latLngBounds(it.corners), { padding: [50, 50], maxZoom: 18 });
      } else if (it.bounds) {
        map.fitBounds(it.bounds, { padding: [40, 40], maxZoom: 17 });
      } else if (it.center) {
        const b = computeUnrotatedBounds(it.center, it.widthMeters, it.heightMeters);
        map.fitBounds(b, { padding: [50, 50], maxZoom: 18 });
      }
    });

    document.getElementById('ov-btn-delete')?.addEventListener('click', () => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      if (!confirm('Удалить эту наложенную карту?')) return;
      WM.imageOverlay.deleteOverlay(activeOverlayId);
    });

    const hudKmlInput = document.getElementById('ov-hud-kml-input');
    document.getElementById('ov-btn-import-kml')?.addEventListener('click', () => {
      if (!activeOverlayId) return;
      hudKmlInput?.click();
    });

    hudKmlInput?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !activeOverlayId || !overlays.has(activeOverlayId)) {
        if (hudKmlInput) hudKmlInput.value = '';
        return;
      }

      try {
        const text = await file.text();
        const parsed = parseKmlGroundOverlay(text);
        if (parsed && !parsed.isMultiTile) {
          const it = overlays.get(activeOverlayId);
          it.center = parsed.center;
          it.widthMeters = parsed.widthMeters;
          it.heightMeters = parsed.heightMeters;
          it.rotation = parsed.rotation || 0;
          it.origAspect = it.widthMeters / it.heightMeters;

          if (parsed.freeCorners && Array.isArray(parsed.corners) && parsed.corners.length === 4) {
            it.freeCorners = true;
            it.corners = parsed.corners;
            it.aspectLocked = false;
          } else {
            it.freeCorners = false;
            it.corners = null;
            it.aspectLocked = true;
          }

          renderOverlayLayer(it);
          updateHudUI(it);
          saveOverlay(it);

          const b = (it.freeCorners && it.corners)
            ? L.latLngBounds(it.corners)
            : computeUnrotatedBounds(it.center, it.widthMeters, it.heightMeters);
          map.fitBounds(b, { padding: [40, 40], maxZoom: 18 });
          WM.ui.showToast('✅ Новая привязка KML успешно применена!');
        } else {
          alert('Файл не содержит одиночной привязки GroundOverlay.');
        }
      } catch (err) {
        alert('Ошибка чтения KML: ' + err.message);
      } finally {
        hudKmlInput.value = '';
      }
    });

    document.getElementById('ov-btn-export-kml')?.addEventListener('click', () => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      const it = overlays.get(activeOverlayId);
      if (it.isMultiTile || !it.center) return;

      const safeName = (it.name || 'overlay').replace(/[<>&'"]/g, '');

      if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
        // KML gx:LatLonQuad порядок: SW, SE, NE, NW
        const c = it.corners;
        const coordStr = [c[3], c[2], c[1], c[0]]
          .map(p => `${p.lng.toFixed(8)},${p.lat.toFixed(8)},0`)
          .join(' ');
        const kmlQuad = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Folder>
    <name>${safeName}</name>
    <GroundOverlay>
      <name>${safeName}</name>
      <Icon><href>${safeName}.png</href></Icon>
      <gx:LatLonQuad>
        <coordinates>${coordStr}</coordinates>
      </gx:LatLonQuad>
    </GroundOverlay>
  </Folder>
</kml>`;
        const blob = new Blob([kmlQuad], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${it.name || 'overlay'}.kml`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 400);
        WM.ui.showToast('📄 Файл KML (LatLonQuad) сохранён');
        return;
      }

      const dLat = (it.heightMeters / 2) / METERS_PER_DEG_LAT;
      const dLng = (it.widthMeters / 2) / getMetersPerDegLng(it.center.lat);
      const north = (it.center.lat + dLat).toFixed(8);
      const south = (it.center.lat - dLat).toFixed(8);
      const east = (it.center.lng + dLng).toFixed(8);
      const west = (it.center.lng - dLng).toFixed(8);
      const rot = Math.round(it.rotation || 0);

      const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Folder>
    <name>${safeName}</name>
    <GroundOverlay>
      <name>${safeName}</name>
      <Icon><href>${safeName}.png</href></Icon>
      <LatLonBox>
        <north>${north}</north><south>${south}</south>
        <east>${east}</east><west>${west}</west>
        <rotation>${rot}</rotation>
      </LatLonBox>
    </GroundOverlay>
  </Folder>
</kml>`;

      const blob = new Blob([kmlContent], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${it.name || 'overlay'}.kml`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 400);

      WM.ui.showToast('📄 Файл KML успешно сохранён');
    });

    document.getElementById('ov-btn-export-area')?.addEventListener('click', () => {
      if (!activeOverlayId || !overlays.has(activeOverlayId)) return;
      openExportForOverlay(overlays.get(activeOverlayId));
    });

    document.getElementById('ov-btn-close')?.addEventListener('click', deselectOverlay);
  }

  let activeSlicingCancel = null;
  let resetAddModalFn = null;
  let switchImportTabFn = null;
  let dropHandlerApi = null;

  function initAddModal() {
    const modal = document.getElementById('modal-add-overlay');
    const tabsWrap = document.getElementById('ov-import-tabs');
    const nameGroup = document.getElementById('ov-name-group');
    const paneImage = document.getElementById('ov-tab-pane-image');
    const paneKmlTiles = document.getElementById('ov-tab-pane-kml-tiles');
    const paneTileUrl = document.getElementById('ov-tab-pane-tile-url');
    const paneOfflineArchive = document.getElementById('ov-tab-pane-offline-archive');
    const panePmtilesUrl = document.getElementById('ov-tab-pane-pmtiles-url');
    const paneExportConvert = document.getElementById('ov-tab-pane-export-convert');

    const offEnvBanner = document.getElementById('ov-offline-env-banner');
    const offPickBtn = document.getElementById('ov-btn-pick-offline');
    const offFileInput = document.getElementById('ov-input-offline-file');
    const offClearBtn = document.getElementById('ov-offline-clear');
    const offWarn = document.getElementById('ov-offline-warn');
    const offMeta = document.getElementById('ov-offline-meta');
    const offZoomSchemeWrap = document.getElementById('ov-offline-zoom-scheme-wrap');
    const offZoomSchemeSel = document.getElementById('ov-offline-zoom-scheme');
    const offKindSel = document.getElementById('ov-offline-kind');
    const offOverlayOpts = document.getElementById('ov-offline-overlay-opts');
    const offOpacityRange = document.getElementById('ov-offline-opacity');
    const offOpacityVal = document.getElementById('ov-offline-opacity-val');
    const offBlendSel = document.getElementById('ov-offline-blend');
    const offProgWrap = document.getElementById('ov-offline-progress-wrap');
    const offProgBar = document.getElementById('ov-offline-progress-bar');
    const offProgStatus = document.getElementById('ov-offline-progress-status');
    let pendingOfflineData = null;

    function updateOfflineEnvBanner() {
      if (!offEnvBanner || !WM.offlineArchives) return;
      const isApk = WM.offlineArchives.isNativeApk();
      const sqlLim = WM.offlineArchives.formatBytes(WM.offlineArchives.getWebSqliteLimitBytes());
      offEnvBanner.innerHTML = isApk
        ? `<div class="guide-tip-title">📱 Нативный режим APK</div>
           <p style="margin:0; font-size:11.5px; line-height:1.4;">
             Поддерживаются <b>.pmtiles</b> (напрямую без копирования), <b>.mbtiles</b> и <b>.sqlitedb</b> любого размера.
           </p>`
        : `<div class="guide-tip-title">🌐 Веб-режим (браузер)</div>
           <p style="margin:0; font-size:11.5px; line-height:1.4;">
             • <b>.pmtiles</b> — любой размер (потоковое чтение по частям).<br>
             • <b>.mbtiles / .sqlitedb</b> — рекомендуется до <b>${sqlLim}</b>. Файлы большего размера можно открыть на свой страх и риск (возможны тормоза или падение вкладки; полная поддержка без ограничений — в APK).
           </p>`;
    }

    function resetOfflinePane() {
      if (pendingOfflineData && pendingOfflineData.reader && typeof pendingOfflineData.reader.close === 'function') {
        try { pendingOfflineData.reader.close(); } catch (e) {}
      }
      pendingOfflineData = null;
      if (offFileInput) offFileInput.value = '';
      if (offClearBtn) offClearBtn.hidden = true;
      if (offWarn) { offWarn.hidden = true; offWarn.textContent = ''; }
      if (offMeta) { offMeta.hidden = true; offMeta.textContent = ''; }
      if (offZoomSchemeWrap) offZoomSchemeWrap.hidden = true;
      if (offZoomSchemeSel) offZoomSchemeSel.value = 'auto';
      if (offKindSel) offKindSel.value = 'overlay';
      if (offOverlayOpts) offOverlayOpts.hidden = false;
      if (offOpacityRange) offOpacityRange.value = 85;
      if (offOpacityVal) offOpacityVal.textContent = '85%';
      if (offBlendSel) offBlendSel.value = 'normal';
      if (offProgWrap) offProgWrap.hidden = true;
      if (offProgBar) offProgBar.style.width = '0%';
      updateOfflineEnvBanner();
    }

    function applyInspectedOfflineArchive(res) {
      if (pendingOfflineData && pendingOfflineData !== res && pendingOfflineData.reader && typeof pendingOfflineData.reader.close === 'function') {
        try { pendingOfflineData.reader.close(); } catch (e) {}
      }
      pendingOfflineData = res;
      if (offClearBtn) offClearBtn.hidden = false;
      if (offWarn) {
        if (res.sizeWarning) {
          offWarn.textContent = '⚠️ ' + res.sizeWarning;
          offWarn.hidden = false;
        } else {
          offWarn.textContent = '';
          offWarn.hidden = true;
        }
      }
      if (nameInput && res.name) {
        nameInput.value = res.name;
      }
      if (offZoomSchemeWrap) {
        offZoomSchemeWrap.hidden = res.archiveType !== 'sqlitedb';
      }
      if (offZoomSchemeSel && res.zoomScheme) {
        offZoomSchemeSel.value = res.zoomScheme;
      }
      if (offMeta) {
        const b = res.bounds;
        const bStr = b ? `${b[0][0].toFixed(3)}..${b[1][0].toFixed(3)}, ${b[0][1].toFixed(3)}..${b[1][1].toFixed(3)}` : 'не указаны';
        const fmt = (res.archiveType || '').toUpperCase();
        const sizeStr = res.fileSize ? WM.offlineArchives.formatBytes(res.fileSize) : '';
        const sessionNote = res.sessionOnly
          ? `<br><span style="color:#eab308;">⚠️ Файл >200 МБ без FileHandle — активен до закрытия вкладки.</span>`
          : '';
        const vecNote = res.isVector
          ? `<br><span style="color:#ef4444;">⚠️ Векторный формат MVT/PBF пока не поддерживается как растровая подложка (требуются PNG/JPG/WebP тайлы).</span>`
          : '';
        offMeta.innerHTML =
          `📦 <b>${escapeHtml(fmt)}</b> · ${escapeHtml((res.format || 'png').toUpperCase())} ${sizeStr ? '· ' + sizeStr : ''}<br>` +
          `🔍 Зумы: <b>z${res.minZoom}–z${res.maxZoom}</b> · Область: ${bStr}` +
          sessionNote + vecNote;
        offMeta.hidden = false;
      }
    }

    offKindSel?.addEventListener('change', () => {
      if (offOverlayOpts) offOverlayOpts.hidden = offKindSel.value !== 'overlay';
    });
    offOpacityRange?.addEventListener('input', () => {
      if (offOpacityVal) offOpacityVal.textContent = offOpacityRange.value + '%';
    });
    offClearBtn?.addEventListener('click', resetOfflinePane);

    offPickBtn?.addEventListener('click', async () => {
      if (!WM.offlineArchives) return;
      if (offWarn) offWarn.hidden = true;

      if (WM.offlineArchives.isNativeApk()) {
        try {
          if (offPickBtn) offPickBtn.disabled = true;
          const res = await WM.offlineArchives.pickNativeFile();
          if (offProgWrap) offProgWrap.hidden = true;
          applyInspectedOfflineArchive(res);
        } catch (err) {
          if (offProgWrap) offProgWrap.hidden = true;
          if (err && err.message !== 'cancelled') {
            if (offWarn) {
              offWarn.textContent = '⚠️ ' + err.message;
              offWarn.hidden = false;
            }
          }
        } finally {
          if (offPickBtn) offPickBtn.disabled = false;
        }
        return;
      }

      // В Web: для Chrome/Edge сначала пробуем showOpenFilePicker (даёт FileSystemFileHandle без копирования в IDB)
      if (typeof window.showOpenFilePicker === 'function') {
        try {
          const [handle] = await window.showOpenFilePicker({
            multiple: false,
            types: [{
              description: 'Офлайн-карты (.pmtiles, .mbtiles, .sqlitedb)',
              accept: { 'application/octet-stream': ['.pmtiles', '.mbtiles', '.sqlitedb', '.sqlite', '.db'] }
            }]
          });
          const file = await handle.getFile();
          if (offProgWrap) offProgWrap.hidden = false;
          if (offProgBar) offProgBar.style.width = '55%';
          if (offProgStatus) offProgStatus.textContent = '⏳ Чтение заголовка и схемы архива…';
          const res = await WM.offlineArchives.inspectWebFile(file, handle);
          if (offProgWrap) offProgWrap.hidden = true;
          applyInspectedOfflineArchive(res);
          return;
        } catch (err) {
          if (offProgWrap) offProgWrap.hidden = true;
          if (err && (err.name === 'AbortError' || err.message === 'cancelled')) return;
          if (err && err.message && !/showOpenFilePicker|SecurityError|user gesture/i.test(err.message)) {
            if (offWarn) { offWarn.textContent = '⚠️ ' + err.message; offWarn.hidden = false; }
            return;
          }
          // Иначе падаем в обычный <input type="file">
        }
      }
      offFileInput?.click();
    });

    async function handleOfflineArchiveFile(file, fileHandle = null) {
      if (!file || !WM.offlineArchives) return;
      if (offWarn) offWarn.hidden = true;
      if (offProgWrap) offProgWrap.hidden = false;
      if (offProgBar) offProgBar.style.width = '55%';
      if (offProgStatus) offProgStatus.textContent = '⏳ Анализ структуры архива…';
      try {
        const res = await WM.offlineArchives.inspectWebFile(file, fileHandle);
        if (offProgWrap) offProgWrap.hidden = true;
        applyInspectedOfflineArchive(res);
        return res;
      } catch (err) {
        if (offProgWrap) offProgWrap.hidden = true;
        if (err && err.message !== 'cancelled' && offWarn) {
          offWarn.textContent = '⚠️ ' + (err.message || err);
          offWarn.hidden = false;
        }
        if (offFileInput) offFileInput.value = '';
        return null;
      }
    }

    offFileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (file) await handleOfflineArchiveFile(file, null);
    });

    const nameInput = document.getElementById('ov-input-name');
    const fileImgInput = document.getElementById('ov-input-file');
    const fileMetaInfo = document.getElementById('ov-file-meta-info');
    const fileKmlInput = document.getElementById('ov-input-kml');
    const fileKmlMultiInput = document.getElementById('ov-input-kml-multi');
    const kmlMultiStatus = document.getElementById('ov-kml-multi-status');
    const etomestoUrlInput = document.getElementById('ov-etomesto-url-input');
    const etomestoUrlPaste = document.getElementById('ov-etomesto-url-paste');
    const etomestoUrlClear = document.getElementById('ov-etomesto-url-clear');
    const etomestoUrlInfo = document.getElementById('ov-etomesto-url-info');
    let activeEtomestoFetchAbort = null;

    const btnClearImg = document.getElementById('ov-file-clear');
    const btnClearKml = document.getElementById('ov-kml-clear');
    const btnClearKmlMulti = document.getElementById('ov-kml-multi-clear');

    const centerInput = document.getElementById('ov-input-coords');
    const btnCurCenter = document.getElementById('ov-btn-cur-center');
    const btnPuppetAdd = document.getElementById('ov-btn-puppet-add');
    const btnSubmit = document.getElementById('ov-btn-submit');
    const btnCancel = document.getElementById('ov-btn-cancel');
    const btnX = document.getElementById('ov-modal-x');
    const kmlHint = document.getElementById('ov-kml-hint');

    const tiledOptsWrap = document.getElementById('ov-tiled-options-wrap');
    const tiledSizeSelect = document.getElementById('ov-tiled-size-select');
    const tiledFormatSelect = document.getElementById('ov-tiled-format-select');
    const progWrap = document.getElementById('ov-slice-progress-wrap');
    const progBar = document.getElementById('ov-slice-progress-bar');
    const progStatus = document.getElementById('ov-slice-status');

    let activeTab = 'image';
    let parsedSingleKml = null;
    let parsedMultiKml = null;
    let detectedDims = null;
    let selectedImageFile = null;

    function assignInputFile(inputEl, file) {
      if (!inputEl || !file) return;
      try {
        if (typeof DataTransfer !== 'undefined') {
          const dt = new DataTransfer();
          dt.items.add(file);
          inputEl.files = dt.files;
        }
      } catch (e) {}
    }

    if (nameInput && !nameInput._ovUserEditWatched) {
      nameInput._ovUserEditWatched = true;
      nameInput.addEventListener('input', () => {
        nameInput.dataset.userEdited = nameInput.value.trim() ? '1' : '';
      });
    }

    function getImageMode() {
      const checked = document.querySelector('input[name="ov-image-mode"]:checked');
      return checked ? checked.value : 'tiled';
    }

    function setImageMode(mode) {
      document.querySelectorAll('input[name="ov-image-mode"]').forEach(r => {
        r.checked = (r.value === mode);
      });
      if (tiledOptsWrap) {
        tiledOptsWrap.hidden = (mode !== 'tiled');
      }
    }

    function switchImportTab(tabId) {
      activeTab = tabId;
      document.querySelectorAll('#ov-import-tabs .ov-import-tab').forEach(btn => {
        const isAct = btn.dataset.ovTab === tabId;
        btn.classList.toggle('active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
      if (paneImage) paneImage.hidden = (tabId !== 'image');
      if (paneKmlTiles) paneKmlTiles.hidden = (tabId !== 'kml-tiles');
      if (paneTileUrl) paneTileUrl.hidden = (tabId !== 'tile-url');
      if (paneOfflineArchive) paneOfflineArchive.hidden = (tabId !== 'offline-archive');
      if (panePmtilesUrl) panePmtilesUrl.hidden = (tabId !== 'pmtiles-url');
      if (paneExportConvert) paneExportConvert.hidden = (tabId !== 'export-convert');

      const activeTabBtn = document.querySelector(`#ov-import-tabs .ov-import-tab[data-ov-tab="${tabId}"]`);
      if (activeTabBtn && typeof activeTabBtn.scrollIntoView === 'function') {
        try { activeTabBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }); } catch (e) {}
      }

      if (nameGroup) nameGroup.hidden = (tabId === 'export-convert');
      if (btnSubmit) btnSubmit.hidden = (tabId === 'export-convert');
      if (btnPuppetAdd) btnPuppetAdd.hidden = (tabId !== 'image');

      if (tabId === 'offline-archive') updateOfflineEnvBanner();
      if (tabId === 'tile-url') {
        if (WM.customTileMaps && WM.customTileMaps.onEmbeddedTabActivated) {
          WM.customTileMaps.onEmbeddedTabActivated();
        }
        if (btnSubmit) btnSubmit.textContent = 'Добавить карту';
      } else if (tabId === 'pmtiles-url') {
        if (WM.pmtilesTools && WM.pmtilesTools.onUrlTabActivated) {
          WM.pmtilesTools.onUrlTabActivated();
        }
        if (btnSubmit) btnSubmit.textContent = '🔗 Подключить по ссылке';
      } else if (btnSubmit) {
        btnSubmit.textContent = 'Поместить на карту';
      }
    }
    switchImportTabFn = switchImportTab;

    document.getElementById('ov-btn-goto-export-convert')?.addEventListener('click', () => {
      modal.classList.remove('open');
      resetAddModalForm();
      if (WM.exportArea && typeof WM.exportArea.open === 'function') {
        WM.exportArea.open({ tab: 'convert' });
      } else if (WM.ui && WM.ui.showToast) {
        WM.ui.showToast('⚠️ Панель экспорта и конвертирования не загружена');
      }
    });

    function cancelActiveSlicing() {
      if (typeof activeSlicingCancel === 'function') {
        activeSlicingCancel();
        activeSlicingCancel = null;
      }
      if (btnSubmit) btnSubmit.disabled = false;
      if (progWrap) progWrap.hidden = true;
      if (progBar) progBar.style.width = '0%';
      if (activeEtomestoFetchAbort) {
        try { activeEtomestoFetchAbort.abort(); } catch (e) {}
        activeEtomestoFetchAbort = null;
      }
    }

    function getEtomestoLoadMode() {
      const checked = document.querySelector('input[name="ov-etomesto-mode"]:checked');
      return checked ? checked.value : 'ondemand';
    }

    function setEtomestoLoadMode(mode) {
      document.querySelectorAll('input[name="ov-etomesto-mode"]').forEach(r => {
        r.checked = (r.value === (mode || 'ondemand'));
      });
    }

    function updateEtomestoUrlPreview() {
      const raw = etomestoUrlInput ? etomestoUrlInput.value.trim() : '';
      if (etomestoUrlClear) etomestoUrlClear.hidden = !raw;
      if (!etomestoUrlInfo) return null;

      if (!raw) {
        etomestoUrlInfo.hidden = true;
        etomestoUrlInfo.classList.remove('is-error');
        etomestoUrlInfo.textContent = '';
        return null;
      }

      const parsed = parseEtomestoUrl(raw);
      if (parsed) {
        etomestoUrlInfo.hidden = false;
        etomestoUrlInfo.classList.remove('is-error');
        const coordsTxt = (parsed.lat !== null && parsed.lng !== null)
          ? `точка ${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)}`
          : 'по центру экрана';
        etomestoUrlInfo.innerHTML = `🗺️ Карта: <b>${escapeHtml(parsed.slug)}</b> (${escapeHtml(parsed.host)}) · ${coordsTxt}`;
        if (nameInput && (!nameInput.dataset.userEdited || !nameInput.value.trim())) {
          nameInput.value = `EtoMesto - ${parsed.slug}`;
          delete nameInput.dataset.userEdited;
        }
        // Если введена ссылка, очищаем ранее выбранный файл, чтобы избежать конфликта
        if (fileKmlMultiInput && fileKmlMultiInput.value) {
          fileKmlMultiInput.value = '';
          parsedMultiKml = null;
          if (btnClearKmlMulti) btnClearKmlMulti.hidden = true;
          if (kmlMultiStatus) kmlMultiStatus.hidden = true;
        }
        return parsed;
      }

      etomestoUrlInfo.hidden = false;
      etomestoUrlInfo.classList.add('is-error');
      etomestoUrlInfo.textContent = '⚠️ Не распознана ссылка ЭтоМесто (пример: https://etomesto.com/map-kuban_krasnodar/?y=45.02&x=38.97)';
      return null;
    }

    function resetAddModalForm() {
      cancelActiveSlicing();
      if (WM.pmtilesTools && WM.pmtilesTools.resetUrlTab) WM.pmtilesTools.resetUrlTab();
      if (WM.customTileMaps && WM.customTileMaps.resetEmbeddedEditor) WM.customTileMaps.resetEmbeddedEditor();
      switchImportTab('image');
      resetOfflinePane();
      setImageMode('tiled');
      setEtomestoLoadMode('ondemand');

      if (fileImgInput) fileImgInput.value = '';
      if (fileKmlInput) fileKmlInput.value = '';
      if (fileKmlMultiInput) fileKmlMultiInput.value = '';
      if (etomestoUrlInput) etomestoUrlInput.value = '';
      if (btnClearImg) btnClearImg.hidden = true;
      if (btnClearKml) btnClearKml.hidden = true;
      if (btnClearKmlMulti) btnClearKmlMulti.hidden = true;
      if (etomestoUrlClear) etomestoUrlClear.hidden = true;
      if (etomestoUrlInfo) {
        etomestoUrlInfo.hidden = true;
        etomestoUrlInfo.classList.remove('is-error');
        etomestoUrlInfo.textContent = '';
      }
      if (fileMetaInfo) {
        fileMetaInfo.hidden = true;
        fileMetaInfo.textContent = '';
      }
      if (kmlMultiStatus) {
        kmlMultiStatus.hidden = true;
        kmlMultiStatus.textContent = '';
      }

      parsedSingleKml = null;
      parsedMultiKml = null;
      detectedDims = null;
      selectedImageFile = null;

      if (centerInput) {
        centerInput.disabled = false;
        if (map) {
          const c = map.getCenter();
          centerInput.value = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`;
        } else {
          centerInput.value = '';
        }
      }
      if (btnCurCenter) {
        btnCurCenter.disabled = false;
        btnCurCenter.style.opacity = '';
        btnCurCenter.style.pointerEvents = '';
      }
      if (kmlHint) {
        kmlHint.textContent = 'Если выбран .kml (GroundOverlay), координаты и границы заполнятся автоматически.';
        kmlHint.style.color = '';
      }
      if (nameInput) {
        nameInput.value = '';
        delete nameInput.dataset.userEdited;
      }
    }
    resetAddModalFn = resetAddModalForm;

    if (tabsWrap && !tabsWrap._scrollBound) {
      tabsWrap._scrollBound = true;
      let isDraggingTabs = false;
      let tabsMoved = false;
      let startX = 0;
      let startScrollLeft = 0;
      let suppressTabClickUntil = 0;

      tabsWrap.addEventListener('dragstart', (e) => e.preventDefault());

      tabsWrap.addEventListener('click', (e) => {
        if (Date.now() < suppressTabClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      tabsWrap.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (tabsWrap.scrollWidth <= tabsWrap.clientWidth) return;
        isDraggingTabs = true;
        tabsMoved = false;
        startX = e.clientX;
        startScrollLeft = tabsWrap.scrollLeft;
      });

      window.addEventListener('pointermove', (e) => {
        if (!isDraggingTabs || e.pointerType !== 'mouse') return;
        const dx = e.clientX - startX;
        if (!tabsMoved && Math.abs(dx) > 5) {
          tabsMoved = true;
          tabsWrap.classList.add('is-dragging');
        }
        if (tabsMoved) {
          tabsWrap.scrollLeft = startScrollLeft - dx;
        }
      });

      const endTabsDrag = (e) => {
        if (!isDraggingTabs) return;
        if (e.pointerType && e.pointerType !== 'mouse') return;
        isDraggingTabs = false;
        tabsWrap.classList.remove('is-dragging');
        if (tabsMoved) {
          suppressTabClickUntil = Date.now() + 250;
        }
        tabsMoved = false;
      };

      window.addEventListener('pointerup', endTabsDrag);
      window.addEventListener('pointercancel', endTabsDrag);

      tabsWrap.addEventListener('wheel', (e) => {
        if (tabsWrap.scrollWidth <= tabsWrap.clientWidth) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) {
          e.preventDefault();
          tabsWrap.scrollLeft += delta;
        }
      }, { passive: false });
    }

    tabsWrap?.addEventListener('click', (e) => {
      const btn = e.target.closest('.ov-import-tab');
      if (!btn || btn.disabled) return;
      if (activeSlicingCancel) return; // Не меняем вкладку во время нарезки
      if (WM.pmtilesTools && WM.pmtilesTools.isBusy && WM.pmtilesTools.isBusy()) return;
      switchImportTab(btn.dataset.ovTab);
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    });

    document.querySelectorAll('input[name="ov-image-mode"]').forEach(r => {
      r.addEventListener('change', () => {
        if (tiledOptsWrap) tiledOptsWrap.hidden = (getImageMode() !== 'tiled');
      });
    });

    async function handleImageFile(file, fromDrop = false) {
      selectedImageFile = file || null;
      const hasFile = !!file;
      if (btnClearImg) btnClearImg.hidden = !hasFile;
      detectedDims = null;

      if (!hasFile) {
        if (fileMetaInfo) fileMetaInfo.hidden = true;
        return;
      }

      if (fromDrop) {
        assignInputFile(fileImgInput, file);
      }

      if (nameInput && (!nameInput.value.trim() || !nameInput.dataset.userEdited)) {
        nameInput.value = file.name.replace(/\.[^/.]+$/, '');
        delete nameInput.dataset.userEdited;
      }

      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      detectedDims = await readImageDimensionsFast(file);

      let metaLine = `📦 Размер: ${sizeMb} МБ`;
      let needTiled = file.size > MAX_FILE_SIZE_BYTES;

      if (detectedDims) {
        const mp = ((detectedDims.width * detectedDims.height) / 1e6).toFixed(1);
        metaLine = `📐 ${detectedDims.width}×${detectedDims.height} px (~${mp} Мп) · ${sizeMb} МБ`;
        if (detectedDims.width * detectedDims.height > MAX_IMAGE_PIXELS ||
            detectedDims.width > 4096 || detectedDims.height > 4096) {
          needTiled = true;
        }
      }

      if (fileMetaInfo) {
        fileMetaInfo.textContent = metaLine;
        fileMetaInfo.hidden = false;
      }

      if (needTiled && getImageMode() !== 'tiled') {
        setImageMode('tiled');
        WM.ui.showToast('🧩 Крупный файл: выбран режим нарезки на тайлы');
      } else if (!needTiled && getImageMode() !== 'single' && !fromDrop) {
        // Сохраняем выбор пользователя при обычном пике
      } else if (!needTiled && fromDrop) {
        setImageMode('single');
      }
    }

    async function handleSingleKmlFile(file, preloadedText = null, preParsed = null, fromDrop = false) {
      if (!file) {
        if (btnClearKml) btnClearKml.hidden = true;
        return false;
      }
      const text = preloadedText != null ? preloadedText : await file.text();
      const parsed = preParsed || parseKmlGroundOverlay(text);
      if (parsed && !parsed.isMultiTile) {
        parsedSingleKml = parsed;
        if (fromDrop) assignInputFile(fileKmlInput, file);
        if (btnClearKml) btnClearKml.hidden = false;

        if (nameInput && !nameInput.value.trim()) {
          nameInput.value = parsed.name || file.name.replace(/\.[^/.]+$/, '');
        }
        if (centerInput) {
          centerInput.value = `${parsed.center.lat.toFixed(6)}, ${parsed.center.lng.toFixed(6)}`;
          centerInput.disabled = true;
        }
        if (btnCurCenter) {
          btnCurCenter.disabled = true;
          btnCurCenter.style.opacity = '0.4';
          btnCurCenter.style.pointerEvents = 'none';
        }
        if (kmlHint) {
          kmlHint.textContent = '🔒 Координаты и границы зафиксированы из KML.';
          kmlHint.style.color = 'var(--accent)';
        }
        WM.ui.showToast('✅ Параметры взяты из KML!');
        return true;
      } else if (parsed && parsed.isMultiTile) {
        if (fileKmlInput) fileKmlInput.value = '';
        if (btnClearKml) btnClearKml.hidden = true;
        switchImportTab('kml-tiles');
        await handleMultiKmlFile(file, text, parsed, fromDrop);
        WM.ui.showToast('🌐 Переключено на вкладку «KML-тайлы»');
        return true;
      } else {
        if (!fromDrop) {
          alert('Не удалось найти блок <LatLonBox> в файле KML');
        }
        if (fileKmlInput) fileKmlInput.value = '';
        if (btnClearKml) btnClearKml.hidden = true;
        return false;
      }
    }

    async function handleMultiKmlFile(file, preloadedText = null, preParsed = null, fromDrop = false) {
      if (!file) {
        if (btnClearKmlMulti) btnClearKmlMulti.hidden = true;
        if (kmlMultiStatus) kmlMultiStatus.hidden = true;
        parsedMultiKml = null;
        return false;
      }
      const text = preloadedText != null ? preloadedText : await file.text();
      const parsed = preParsed || parseKmlGroundOverlay(text);
      if (parsed && parsed.isMultiTile) {
        parsedMultiKml = parsed;
        if (etomestoUrlInput && etomestoUrlInput.value) {
          etomestoUrlInput.value = '';
          updateEtomestoUrlPreview();
        }
        if (fromDrop) assignInputFile(fileKmlMultiInput, file);
        if (btnClearKmlMulti) btnClearKmlMulti.hidden = false;
        if (nameInput && (!nameInput.dataset.userEdited || !nameInput.value.trim())) {
          nameInput.value = parsed.name || file.name.replace(/\.[^/.]+$/, '');
          delete nameInput.dataset.userEdited;
        }
        const etSlug = extractEtomestoSlug(parsed);
        if (kmlMultiStatus) {
          const etNote = etSlug ? ` · ЭтоМесто (${etSlug})` : '';
          kmlMultiStatus.textContent = `🌐 Найдено тайлов: ${parsed.tiles.length} шт. (${parsed.center.lat.toFixed(4)}, ${parsed.center.lng.toFixed(4)})${etNote}`;
          kmlMultiStatus.hidden = false;
        }
        WM.ui.showToast(`✅ Найдено ${parsed.tiles.length} тайлов!`);
        return true;
      } else if (parsed && !parsed.isMultiTile) {
        if (!fromDrop) {
          alert('Этот файл KML содержит одиночную привязку локальной картинки. Перейдите на вкладку «🖼️ Картинка (файл)» и выберите там изображение и этот KML.');
        }
        if (fileKmlMultiInput) fileKmlMultiInput.value = '';
        parsedMultiKml = null;
        if (btnClearKmlMulti) btnClearKmlMulti.hidden = true;
        if (kmlMultiStatus) kmlMultiStatus.hidden = true;
        return false;
      } else {
        if (!fromDrop) {
          alert('Не удалось найти блоки <GroundOverlay> и <LatLonBox> в файле KML');
        }
        if (fileKmlMultiInput) fileKmlMultiInput.value = '';
        parsedMultiKml = null;
        if (btnClearKmlMulti) btnClearKmlMulti.hidden = true;
        if (kmlMultiStatus) kmlMultiStatus.hidden = true;
        return false;
      }
    }

    fileImgInput?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      await handleImageFile(file, false);
    });

    btnClearImg?.addEventListener('click', () => {
      if (fileImgInput) fileImgInput.value = '';
      selectedImageFile = null;
      if (btnClearImg) btnClearImg.hidden = true;
      if (fileMetaInfo) fileMetaInfo.hidden = true;
      detectedDims = null;
    });

    btnCurCenter?.addEventListener('click', () => {
      if (centerInput && map && !centerInput.disabled) {
        const c = map.getCenter();
        centerInput.value = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`;
      }
    });

    // KML для вкладки 1 (привязка локального изображения)
    fileKmlInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      await handleSingleKmlFile(file, null, null, false);
    });

    btnClearKml?.addEventListener('click', () => {
      if (fileKmlInput) fileKmlInput.value = '';
      parsedSingleKml = null;
      if (btnClearKml) btnClearKml.hidden = true;

      if (centerInput) {
        centerInput.disabled = false;
        if (map) {
          const c = map.getCenter();
          centerInput.value = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`;
        }
      }
      if (btnCurCenter) {
        btnCurCenter.disabled = false;
        btnCurCenter.style.opacity = '';
        btnCurCenter.style.pointerEvents = '';
      }
      if (kmlHint) {
        kmlHint.textContent = 'Если выбран .kml (GroundOverlay), координаты и границы заполнятся автоматически.';
        kmlHint.style.color = '';
      }
    });

    // KML для вкладки 2 (многотайловый ЭтоМесто и др.)
    fileKmlMultiInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      await handleMultiKmlFile(file, null, null, false);
    });

    btnClearKmlMulti?.addEventListener('click', () => {
      if (fileKmlMultiInput) fileKmlMultiInput.value = '';
      parsedMultiKml = null;
      if (btnClearKmlMulti) btnClearKmlMulti.hidden = true;
      if (kmlMultiStatus) kmlMultiStatus.hidden = true;
    });

    etomestoUrlInput?.addEventListener('input', updateEtomestoUrlPreview);

    etomestoUrlClear?.addEventListener('click', () => {
      if (etomestoUrlInput) etomestoUrlInput.value = '';
      updateEtomestoUrlPreview();
      if (kmlMultiStatus) kmlMultiStatus.hidden = true;
      etomestoUrlInput?.focus();
    });

    etomestoUrlPaste?.addEventListener('click', async () => {
      try {
        if (navigator.clipboard && navigator.clipboard.readText) {
          const txt = await navigator.clipboard.readText();
          if (txt && etomestoUrlInput) {
            etomestoUrlInput.value = txt.trim();
            updateEtomestoUrlPreview();
            return;
          }
        }
      } catch (e) {}
      etomestoUrlInput?.focus();
      WM.ui.showToast('Вставьте ссылку в поле ввода');
    });

    function resolveInitialGeometry(naturalWidth, naturalHeight) {
      let center = map.getCenter();
      const coordStr = centerInput ? centerInput.value.trim() : '';
      if (coordStr) {
        const parts = coordStr.split(/[\s,]+/);
        if (parts.length >= 2) {
          const pLat = parseFloat(parts[0]);
          const pLng = parseFloat(parts[1]);
          if (!isNaN(pLat) && !isNaN(pLng)) center = L.latLng(pLat, pLng);
        }
      }

      let widthMeters, heightMeters, rotation = 0, freeCorners = false, corners = null;
      if (parsedSingleKml) {
        center = parsedSingleKml.center || center;
        widthMeters = parsedSingleKml.widthMeters;
        heightMeters = parsedSingleKml.heightMeters;
        rotation = parsedSingleKml.rotation || 0;
        freeCorners = !!parsedSingleKml.freeCorners;
        corners = Array.isArray(parsedSingleKml.corners) ? parsedSingleKml.corners : null;
      } else {
        const aspect = (naturalWidth || 1) / (naturalHeight || 1);
        heightMeters = 800;
        widthMeters = Math.round(heightMeters * aspect);
      }

      return { center, widthMeters, heightMeters, rotation, freeCorners, corners };
    }

    btnPuppetAdd?.addEventListener('click', async () => {
      if (activeTab !== 'image') return;
      if (!WM.puppetWarp || typeof WM.puppetWarp.open !== 'function') {
        alert('Модуль марионеточной деформации не загружен.');
        return;
      }
      const file = (fileImgInput?.files?.[0]) || selectedImageFile;
      if (!file) {
        alert('Пожалуйста, выберите файл изображения.');
        return;
      }
      const overlayName = (nameInput?.value.trim()) || file.name.replace(/\.[^/.]+$/, '');
      const dims = detectedDims || await readImageDimensionsFast(file) || { width: 1000, height: 1000 };
      const geom = resolveInitialGeometry(dims.width, dims.height);

      modal.classList.remove('open');
      resetAddModalForm();

      await WM.puppetWarp.open({
        blob: file,
        name: overlayName,
        center: geom.center,
        widthMeters: geom.widthMeters,
        heightMeters: geom.heightMeters,
        rotation: geom.rotation,
        corners: geom.freeCorners ? geom.corners : null,
        onExport: (result) => applyWarpedResult(result)
      });
    });

    btnSubmit?.addEventListener('click', async () => {
      // -1. ВКЛАДКА: ПОДКЛЮЧЕНИЕ PMTILES ПО ССЫЛКЕ
      if (activeTab === 'pmtiles-url') {
        if (WM.pmtilesTools && WM.pmtilesTools.handleUrlSubmit) {
          await WM.pmtilesTools.handleUrlSubmit({
            nameInput,
            modal,
            resetModal: resetAddModalForm
          });
        }
        return;
      }

      if (activeTab === 'tile-url') {
        if (WM.customTileMaps && WM.customTileMaps.submitEmbeddedEditor) {
          WM.customTileMaps.submitEmbeddedEditor({
            modal,
            resetModal: resetAddModalForm
          });
        }
        return;
      }

      // 0. ВКЛАДКА 3: ОФЛАЙН-АРХИВ (.pmtiles / .mbtiles / .sqlitedb)
      if (activeTab === 'offline-archive') {
        if (!pendingOfflineData) {
          alert('Пожалуйста, выберите файл .pmtiles, .mbtiles или .sqlitedb.');
          return;
        }
        if (pendingOfflineData.isVector) {
          alert('Архив содержит векторные тайлы (MVT/PBF). Сейчас поддерживаются растровые карты (PNG, JPG, WebP).');
          return;
        }
        try {
          btnSubmit.disabled = true;
          const added = await WM.offlineArchives.commitImport(pendingOfflineData, {
            name: (nameInput?.value.trim()) || pendingOfflineData.name,
            kind: offKindSel?.value || 'overlay',
            opacity: parseInt(offOpacityRange?.value || '85', 10),
            blendMode: offBlendSel?.value || 'normal',
            zoomScheme: offZoomSchemeSel?.value || 'auto'
          });
          pendingOfflineData = null;
          modal.classList.remove('open');
          resetAddModalForm();
          WM.ui.showToast(`📦 Архив «${added.name}» добавлен!`);
        } catch (err) {
          alert('Ошибка добавления архива: ' + (err.message || err));
        } finally {
          btnSubmit.disabled = false;
        }
        return;
      }
      // 1. ВКЛАДКА 2: ОНЛАЙН МУЛЬТИТАЙЛОВЫЙ KML
      if (activeTab === 'kml-tiles') {
        const loadMode = getEtomestoLoadMode();
        const rawUrl = etomestoUrlInput ? etomestoUrlInput.value.trim() : '';
        let kmlData = (parsedMultiKml && parsedMultiKml.isMultiTile) ? parsedMultiKml : null;
        let etSlug = kmlData ? extractEtomestoSlug(kmlData) : '';
        let etHost = kmlData ? extractEtomestoHost(kmlData) : 'etomesto.com';

        if (!kmlData && rawUrl) {
          const parsedUrl = parseEtomestoUrl(rawUrl);
          if (!parsedUrl) {
            alert('Не удалось распознать ссылку ЭтоМесто. Укажите ссылку вида https://etomesto.com/map-.../ или map.kml?map=...');
            return;
          }

          const targetPt = (parsedUrl.lat !== null && parsedUrl.lng !== null)
            ? L.latLng(parsedUrl.lat, parsedUrl.lng)
            : map.getCenter();

          const kmlUrl = buildEtomestoKmlUrl(parsedUrl.slug, targetPt.lat, targetPt.lng, parsedUrl.host);
          const ctl = new AbortController();
          activeEtomestoFetchAbort = ctl;

          if (btnSubmit) btnSubmit.disabled = true;
          if (kmlMultiStatus) {
            kmlMultiStatus.textContent = `⏳ Загрузка KML-блока ЭтоМесто (${parsedUrl.slug})…`;
            kmlMultiStatus.hidden = false;
          }

          try {
            const chunk = await fetchAndParseEtomestoChunk(kmlUrl, ctl.signal);
            if (ctl.signal.aborted) return;

            if (chunk.empty || !chunk.tiles || !chunk.tiles.length) {
              if (kmlMultiStatus) {
                kmlMultiStatus.textContent = '⚠️ Сервер ЭтоМесто не вернул тайлов в этой точке — переместите карту в область карты или укажите ссылку с координатами.';
                kmlMultiStatus.hidden = false;
              }
              WM.ui.showToast('⚠️ В выбранной точке нет тайлов этой карты ЭтоМесто', 3200);
              return;
            }

            kmlData = chunk;
            etSlug = parsedUrl.slug;
            etHost = parsedUrl.host;
          } catch (err) {
            if (ctl.signal.aborted || (err && err.name === 'AbortError')) return;
            const msg = (err && err.message) ? err.message : String(err);
            if (kmlMultiStatus) {
              kmlMultiStatus.textContent = `⚠️ Ошибка загрузки ЭтоМесто: ${msg}`;
              kmlMultiStatus.hidden = false;
            }
            WM.ui.showToast(`⚠️ ${msg}`, 3200);
            return;
          } finally {
            if (activeEtomestoFetchAbort === ctl) activeEtomestoFetchAbort = null;
            if (btnSubmit) btnSubmit.disabled = false;
          }
        }

        if (!kmlData || !kmlData.tiles || !kmlData.tiles.length) {
          alert('Пожалуйста, вставьте ссылку с ЭтоМесто или выберите .kml файл многотайловой карты.');
          return;
        }

        const customName = (nameInput && nameInput.dataset.userEdited && nameInput.value.trim())
          ? nameInput.value.trim()
          : '';
        const overlayName = customName || kmlData.name || (nameInput?.value.trim()) || (etSlug ? `EtoMesto - ${etSlug}` : 'Карта KML');
        const customLayerId = 'kml_layer_' + Date.now();

        const blockSpan = (kmlData.bounds && kmlData.tiles.length <= 750)
          ? {
              dLat: Math.abs(kmlData.bounds[1][0] - kmlData.bounds[0][0]),
              dLng: Math.abs(kmlData.bounds[1][1] - kmlData.bounds[0][1])
            }
          : null;

        const newOverlayItem = {
          id: customLayerId,
          name: overlayName,
          isMultiTile: true,
          tiles: kmlData.tiles,
          bounds: kmlData.bounds,
          etomestoSlug: etSlug || null,
          etomestoHost: etSlug ? etHost : null,
          etomestoMode: etSlug ? loadMode : null,
          etomestoBlockSpan: blockSpan,
          etomestoComplete: false,
          etomestoExpandState: null,
          center: kmlData.center,
          widthMeters: kmlData.widthMeters,
          heightMeters: kmlData.heightMeters,
          visible: true,
          opacity: 85,
          blendMode: 'normal',
          layer: null
        };

        registerOverlayOrderKeyTop('ov:' + customLayerId);
        const kmlLayer = new KmlTileLayer(kmlData.tiles, kmlData.bounds, {
          pane: getOrCreateOverlayPane(newOverlayItem),
          opacity: 0.85,
          blendMode: 'normal',
          name: overlayName
        });
        newOverlayItem.layer = kmlLayer;

        saveOverlay(newOverlayItem);
        overlays.set(customLayerId, newOverlayItem);
        kmlLayer.addTo(map);

        map.on('overlayadd', (e) => {
          if (e.layer === kmlLayer) {
            newOverlayItem.visible = true;
            localStorage.setItem('wm_layer_vis_' + newOverlayItem.id, 'true');
            saveOverlay(newOverlayItem);
          }
        });
        map.on('overlayremove', (e) => {
          if (e.layer === kmlLayer) {
            newOverlayItem.visible = false;
            localStorage.setItem('wm_layer_vis_' + newOverlayItem.id, 'false');
            saveOverlay(newOverlayItem);
          }
        });

        if (WM.rebuildBaseLayersControl) {
          WM.rebuildBaseLayersControl();
        } else if (WM.layersControl) {
          WM.layersControl.addOverlay(kmlLayer, '📜 ' + overlayName);
        }

        map.fitBounds(kmlData.bounds, { padding: [30, 30], maxZoom: 16 });
        modal.classList.remove('open');
        resetAddModalForm();

        if (etSlug && loadMode === 'full') {
          WM.ui.showToast(`⤢ Стартовый блок «${overlayName}» добавлен — запускаю загрузку всей карты…`);
          expandEtomestoOverlay(customLayerId);
        } else {
          WM.ui.showToast(`✅ Слой «${overlayName}» добавлен (${kmlData.tiles.length} тайлов)!`);
        }
        return;
      }



      // 2. ВКЛАДКА 1: ЛОКАЛЬНАЯ КАРТИНКА
      const file = (fileImgInput?.files?.[0]) || selectedImageFile;
      if (!file) {
        alert('Пожалуйста, выберите файл изображения.');
        return;
      }

      const mode = getImageMode();
      const overlayName = (nameInput?.value.trim()) || file.name.replace(/\.[^/.]+$/, '');

      // РЕЖИМ А: КРУПНАЯ КАРТА С НАРЕЗКОЙ НА ТАЙЛЫ (Web Worker + OffscreenCanvas + createImageBitmap)
      if (mode === 'tiled') {
        if (file.size > MAX_TILED_FILE_SIZE_BYTES) {
          alert(`Файл слишком большой (${(file.size / (1024 * 1024)).toFixed(1)} МБ). Лимит для нарезки — 150 МБ.`);
          return;
        }

        const tileSize = parseInt(tiledSizeSelect?.value || '512', 10) || 512;
        const mimeType = tiledFormatSelect?.value || 'image/webp';
        const quality = mimeType === 'image/png' ? 1 : 0.9;
        const overlayId = 'ov_' + Date.now();

        btnSubmit.disabled = true;
        if (progWrap) progWrap.hidden = false;
        if (progBar) progBar.style.width = '2%';
        if (progStatus) progStatus.textContent = '⏳ Декодирование изображения в Web Worker…';

        let cancelled = false;
        let worker = null;
        let writeChain = Promise.resolve();
        let slicerMeta = null;

        activeSlicingCancel = () => {
          cancelled = true;
          if (worker) {
            try { worker.terminate(); } catch (e) {}
            if (worker._blobUrl) URL.revokeObjectURL(worker._blobUrl);
            worker = null;
          }
          dbDeleteOverlayTiles(overlayId);
        };

        const finalizeTiledOverlay = async () => {
          await writeChain;
          if (cancelled || !slicerMeta) return;

          const geom = resolveInitialGeometry(slicerMeta.origWidth, slicerMeta.origHeight);
          const origAspect = geom.widthMeters / geom.heightMeters;

          const newOverlay = {
            id: overlayId,
            name: overlayName,
            isMultiTile: false,
            isTiledImage: true,
            origWidth: slicerMeta.origWidth,
            origHeight: slicerMeta.origHeight,
            tileSize: slicerMeta.tileSize,
            levels: slicerMeta.levels,
            totalTiles: slicerMeta.totalTiles,
            overviewBlob: slicerMeta.overviewBlob,
            center: geom.center,
            widthMeters: geom.widthMeters,
            heightMeters: geom.heightMeters,
            opacity: 80,
            rotation: geom.rotation,
            blendMode: 'normal',
            freeCorners: !!geom.freeCorners,
            corners: geom.corners || null,
            aspectLocked: geom.freeCorners ? false : true,
            origAspect,
            visible: true,
            initial: {
              center: { lat: geom.center.lat, lng: geom.center.lng },
              widthMeters: geom.widthMeters,
              heightMeters: geom.heightMeters,
              rotation: geom.rotation,
              opacity: 80,
              blendMode: 'normal',
              origAspect
            }
          };

          overlays.set(newOverlay.id, newOverlay);
          registerOverlayOrderKeyTop('ov:' + newOverlay.id);
          saveOverlay(newOverlay);
          renderOverlayLayer(newOverlay);
          selectOverlay(newOverlay.id);

          activeSlicingCancel = null;
          modal.classList.remove('open');
          resetAddModalForm();
          WM.ui.showToast(`🧩 Карта нарезана на ${slicerMeta.totalTiles} тайлов и добавлена!`);
        };

        const canUseWorker = (
          typeof Worker !== 'undefined' &&
          typeof OffscreenCanvas !== 'undefined' &&
          typeof createImageBitmap === 'function'
        );

        if (canUseWorker) {
          try {
            worker = createTileSlicerWorker();
            worker.onmessage = (ev) => {
              if (cancelled) return;
              const msg = ev.data;
              if (!msg) return;

              if (msg.type === 'meta') {
                slicerMeta = msg;
                if (progStatus) {
                  progStatus.textContent = `📐 ${msg.origWidth}×${msg.origHeight} px · Нарезка: 0 из ${msg.totalTiles} тайлов`;
                }
              } else if (msg.type === 'batch') {
                const records = msg.tiles.map(t => ({
                  key: `${overlayId}_${t.level}_${t.col}_${t.row}`,
                  overlayId,
                  level: t.level,
                  col: t.col,
                  row: t.row,
                  blob: t.blob
                }));
                writeChain = writeChain.then(() => dbPutTilesBatch(records));

                const pct = Math.max(3, Math.round((msg.done / Math.max(1, msg.total)) * 100));
                if (progBar) progBar.style.width = `${pct}%`;
                if (progStatus) {
                  progStatus.textContent = `🧩 Нарезка тайлов: ${msg.done} из ${msg.total} (${pct}%)`;
                }
              } else if (msg.type === 'done') {
                if (worker) {
                  if (worker._blobUrl) URL.revokeObjectURL(worker._blobUrl);
                  worker.terminate();
                  worker = null;
                }
                if (progBar) progBar.style.width = '100%';
                if (progStatus) progStatus.textContent = '💾 Сохранение в базу…';
                finalizeTiledOverlay().catch((err) => {
                  alert('Ошибка сохранения тайлов: ' + err.message);
                  cancelActiveSlicing();
                });
              } else if (msg.type === 'error') {
                alert('Ошибка обработки изображения: ' + msg.message);
                cancelActiveSlicing();
              }
            };
            worker.onerror = (err) => {
              if (cancelled) return;
              alert('Ошибка Web Worker: ' + (err.message || 'сбой потока'));
              cancelActiveSlicing();
            };

            worker.postMessage({
              cmd: 'slice',
              blob: file,
              tileSize,
              mimeType,
              quality,
              maxPixels: MAX_TILED_IMAGE_PIXELS
            });
            return;
          } catch (workerErr) {
            if (worker) {
              try { worker.terminate(); } catch (e) {}
              if (worker._blobUrl) URL.revokeObjectURL(worker._blobUrl);
              worker = null;
            }
            // Падаем ниже в резервный main-thread режим
          }
        }

        // Резервный вариант (если Worker/OffscreenCanvas недоступны)
        try {
          await sliceImageFallbackMainThread(file, { tileSize, mimeType, quality }, {
            isCancelled: () => cancelled,
            onMeta: async (meta) => {
              slicerMeta = meta;
              if (progStatus) {
                progStatus.textContent = `📐 ${meta.origWidth}×${meta.origHeight} px · Нарезка: 0 из ${meta.totalTiles}`;
              }
            },
            onBatch: async (batch, done, total) => {
              const records = batch.map(t => ({
                key: `${overlayId}_${t.level}_${t.col}_${t.row}`,
                overlayId,
                level: t.level,
                col: t.col,
                row: t.row,
                blob: t.blob
              }));
              await dbPutTilesBatch(records);
              const pct = Math.max(3, Math.round((done / Math.max(1, total)) * 100));
              if (progBar) progBar.style.width = `${pct}%`;
              if (progStatus) progStatus.textContent = `🧩 Нарезка тайлов: ${done} из ${total} (${pct}%)`;
            }
          });
          await finalizeTiledOverlay();
        } catch (err) {
          if (!cancelled) {
            alert('Ошибка нарезки изображения: ' + err.message);
            cancelActiveSlicing();
          }
        }
        return;
      }

      // РЕЖИМ Б: СТАНДАРТНАЯ ЦЕЛЬНАЯ КАРТИНКА
      if (file.size > MAX_FILE_SIZE_BYTES) {
        alert(`Файл слишком большой (${(file.size / (1024 * 1024)).toFixed(1)} МБ). Для цельной картинки лимит — 25 МБ. Выберите режим «Крупная карта (нарезка на тайлы)».`);
        return;
      }

      const blob = file.slice(0, file.size, file.type || 'image/png');
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        alert('Не удалось прочитать файл как изображение.');
      };

      img.onload = () => {
        const pixels = img.naturalWidth * img.naturalHeight;
        if (pixels > MAX_IMAGE_PIXELS) {
          URL.revokeObjectURL(objectUrl);
          alert(`Слишком высокое разрешение (${img.naturalWidth}×${img.naturalHeight} px). Для цельной картинки лимит 4096×4096 px — переключите режим на «Крупная карта (нарезка на тайлы)».`);
          return;
        }

        const geom = resolveInitialGeometry(img.naturalWidth, img.naturalHeight);
        const origAspect = geom.widthMeters / geom.heightMeters;

        const newOverlay = {
          id: 'ov_' + Date.now(),
          name: overlayName,
          isMultiTile: false,
          isTiledImage: false,
          blob,
          objectUrl,
          center: geom.center,
          widthMeters: geom.widthMeters,
          heightMeters: geom.heightMeters,
          opacity: 80,
          rotation: geom.rotation,
          blendMode: 'normal',
          freeCorners: !!geom.freeCorners,
          corners: geom.corners || null,
          aspectLocked: geom.freeCorners ? false : true,
          origAspect,
          visible: true,
          initial: {
            center: { lat: geom.center.lat, lng: geom.center.lng },
            widthMeters: geom.widthMeters,
            heightMeters: geom.heightMeters,
            rotation: geom.rotation,
            opacity: 80,
            blendMode: 'normal',
            origAspect
          }
        };

        overlays.set(newOverlay.id, newOverlay);
        registerOverlayOrderKeyTop('ov:' + newOverlay.id);
        saveOverlay(newOverlay);
        renderOverlayLayer(newOverlay);
        selectOverlay(newOverlay.id);

        modal.classList.remove('open');
        resetAddModalForm();
        WM.ui.showToast(`🗺️ Слой «${overlayName}» наложен на карту!`);
      };

      img.src = objectUrl;
    });

    const closeModal = () => {
      modal.classList.remove('open');
      resetAddModalForm();
    };
    btnCancel?.addEventListener('click', closeModal);
    btnX?.addEventListener('click', closeModal);

    dropHandlerApi = {
      isOpen: () => !!(modal && modal.classList.contains('open')),
      getActiveTab: () => activeTab,
      hasSelectedImage: () => !!((fileImgInput?.files?.[0]) || selectedImageFile),
      hasSingleKml: () => !!parsedSingleKml,
      openForTab(tabId, preserveImageTabState = false) {
        document.getElementById('modal')?.classList.remove('open');
        document.getElementById('modal-overlays-list')?.classList.remove('open');
        if (WM.vectorOverlays && WM.vectorOverlays.close) WM.vectorOverlays.close(false);

        const wasOpen = !!(modal && modal.classList.contains('open'));
        if (!wasOpen || !preserveImageTabState || activeTab !== 'image') {
          resetAddModalForm();
        }
        switchImportTab(tabId);
        if (!wasOpen && modal) {
          modal.classList.add('open');
          if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('modal');
        }
      },
      handleImageFile,
      handleSingleKmlFile,
      handleMultiKmlFile,
      handleOfflineArchiveFile
    };
  }

  function classifyDroppedFile(file) {
    const name = (file && file.name ? file.name : '').toLowerCase();
    const ext = name.includes('.') ? name.split('.').pop() : '';
    const mime = (file && file.type ? file.type : '').toLowerCase();

    if (['pmtiles', 'mbtiles', 'sqlitedb', 'sqlite', 'db'].includes(ext)) {
      return 'offline-archive';
    }
    if (ext === 'kml' || mime === 'application/vnd.google-earth.kml+xml') {
      return 'kml';
    }
    if (['kmz', 'plt', 'gpx', 'geojson'].includes(ext)) {
      return 'vector-overlay';
    }
    if (ext === 'json') {
      return 'json';
    }
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg'].includes(ext) ||
        (mime.startsWith('image/') && ext !== 'tif' && ext !== 'tiff')) {
      return 'image';
    }
    return 'unknown';
  }

  function extractFirstDroppedUrl(rawText) {
    if (!rawText || typeof rawText !== 'string') return '';
    const lines = rawText.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
    for (const line of lines) {
      const m = line.match(/https?:\/\/[^\s"'<>]+/i);
      if (m) return m[0];
    }
    return '';
  }

  async function handleDroppedUrl(url) {
    if (!dropHandlerApi) return false;
    let urlObj;
    try {
      urlObj = new URL(url);
    } catch (e) {
      return false;
    }

    const etParsed = parseEtomestoUrl(url);
    if (etParsed) {
      dropHandlerApi.openForTab('kml-tiles', false);
      const etInp = document.getElementById('ov-etomesto-url-input');
      if (etInp) {
        etInp.value = url;
        etInp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (WM.ui && WM.ui.showToast) {
        WM.ui.showToast(`📜 Ссылка ЭтоМесто (${etParsed.slug}) готова — нажмите «Поместить на карту»`);
      }
      return true;
    }

    const pathLower = (urlObj.pathname || '').toLowerCase();
    if (pathLower.endsWith('.pmtiles')) {
      dropHandlerApi.openForTab('pmtiles-url', false);
      const pmtInp = document.getElementById('pmt-url-input');
      const pmtClr = document.getElementById('pmt-btn-clear-url');
      if (pmtInp) {
        pmtInp.value = url;
        pmtInp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (pmtClr) pmtClr.hidden = false;
      setTimeout(() => {
        document.getElementById('pmt-btn-check-url')?.click();
      }, 60);
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('🌐 Ссылка PMTiles загружена');
      return true;
    }

    const smart = (WM.customTileMaps && WM.customTileMaps.parseTileUrlSmart)
      ? WM.customTileMaps.parseTileUrlSmart(url)
      : null;

    if ((smart && smart.ok) || /\{(?:-?[xyzsq]|zoom)\}/i.test(url)) {
      dropHandlerApi.openForTab('tile-url', false);
      const rawInp = document.getElementById('ov-ctm-inp-raw');
      if (rawInp) {
        rawInp.value = url;
        rawInp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('🔗 Ссылка на тайлы разобрана');
      return true;
    }

    if (WM.ui && WM.ui.showToast) {
      WM.ui.showToast('⚠️ Ссылка не похожа на тайловую карту или .pmtiles');
    }
    return false;
  }

  async function handleDroppedPayload({ rawFiles, handlePromises, uriList, plainText }) {
    if (!dropHandlerApi) return;

    const handles = await Promise.all(handlePromises || []);
    const fileEntries = [];
    const maxLen = Math.max(rawFiles.length, handles.length);

    for (let i = 0; i < maxLen; i++) {
      const handle = handles[i] || null;
      let file = rawFiles[i] || null;
      if (!file && handle && handle.kind === 'file' && typeof handle.getFile === 'function') {
        try { file = await handle.getFile(); } catch (err) {}
      }
      if (file) {
        fileEntries.push({
          file,
          handle: (handle && handle.kind === 'file') ? handle : null
        });
      }
    }

    if (!fileEntries.length) {
      const candidateUrl = extractFirstDroppedUrl(uriList) || extractFirstDroppedUrl(plainText);
      if (candidateUrl) {
        await handleDroppedUrl(candidateUrl);
      }
      return;
    }

    const offlineEntries = [];
    const imageEntries = [];
    const kmlEntries = [];
    const vectorEntries = [];
    const unknownEntries = [];

    for (const entry of fileEntries) {
      const kind = classifyDroppedFile(entry.file);
      if (kind === 'offline-archive') offlineEntries.push(entry);
      else if (kind === 'image') imageEntries.push(entry);
      else if (kind === 'kml') kmlEntries.push(entry);
      else if (kind === 'vector-overlay') vectorEntries.push(entry);
      else if (kind === 'json') {
        try {
          const text = await entry.file.text();
          const parsed = JSON.parse(text);
          if (parsed && (parsed.type === 'FeatureCollection' || parsed.type === 'Feature' || parsed.type === 'GeometryCollection' || parsed.geometry || parsed.coordinates)) {
            vectorEntries.push(entry);
          } else {
            unknownEntries.push(entry);
          }
        } catch (e) {
          unknownEntries.push(entry);
        }
      } else {
        unknownEntries.push(entry);
      }
    }

    // 1. Офлайн-архивы (.pmtiles, .mbtiles, .sqlitedb)
    if (offlineEntries.length) {
      dropHandlerApi.openForTab('offline-archive', false);
      const res = await dropHandlerApi.handleOfflineArchiveFile(offlineEntries[0].file, offlineEntries[0].handle);
      if (res && WM.ui && WM.ui.showToast) {
        const extra = offlineEntries.length > 1 ? ` (открыт первый из ${offlineEntries.length})` : '';
        WM.ui.showToast(`📦 Архив «${res.name || offlineEntries[0].file.name}» готов к добавлению${extra}`);
      }
      return;
    }

    // Разбираем KML-файлы (мультитайловый, одиночный GroundOverlay или векторный Placemark)
    const multiKmls = [];
    const singleKmls = [];
    const vectorKmls = [];
    const invalidKmls = [];

    for (const entry of kmlEntries) {
      try {
        const text = await entry.file.text();
        const parsed = parseKmlGroundOverlay(text);
        if (parsed && parsed.isMultiTile) {
          multiKmls.push({ file: entry.file, text, parsed });
        } else if (parsed && !parsed.isMultiTile) {
          singleKmls.push({ file: entry.file, text, parsed });
        } else if (/<(?:Placemark|LineString|Polygon|Point|Track|MultiTrack)\b/i.test(text)) {
          vectorKmls.push(entry);
        } else {
          invalidKmls.push(entry);
        }
      } catch (err) {
        invalidKmls.push(entry);
      }
    }

    // 2. Картинка (одна или вместе с одиночным KML-файлом привязки)
    if (imageEntries.length) {
      const keepExistingKml = dropHandlerApi.isOpen() &&
        dropHandlerApi.getActiveTab() === 'image' &&
        dropHandlerApi.hasSingleKml() &&
        singleKmls.length === 0;

      dropHandlerApi.openForTab('image', keepExistingKml);
      await dropHandlerApi.handleImageFile(imageEntries[0].file, true);

      if (singleKmls.length) {
        await dropHandlerApi.handleSingleKmlFile(
          singleKmls[0].file,
          singleKmls[0].text,
          singleKmls[0].parsed,
          true
        );
        if (WM.ui && WM.ui.showToast) {
          WM.ui.showToast('🖼️ Картинка и привязка KML заполнены!');
        }
      } else if (WM.ui && WM.ui.showToast) {
        WM.ui.showToast(`🖼️ Изображение «${imageEntries[0].file.name}» добавлено в форму`);
      }
      return;
    }

    // 3. Многотайловый KML (ЭтоМесто и др.)
    if (multiKmls.length) {
      dropHandlerApi.openForTab('kml-tiles', false);
      await dropHandlerApi.handleMultiKmlFile(
        multiKmls[0].file,
        multiKmls[0].text,
        multiKmls[0].parsed,
        true
      );
      return;
    }

    // 4. Одиночный KML GroundOverlay (привязка для картинки)
    if (singleKmls.length) {
      const keepExistingImg = dropHandlerApi.isOpen() &&
        dropHandlerApi.getActiveTab() === 'image' &&
        dropHandlerApi.hasSelectedImage();

      dropHandlerApi.openForTab('image', keepExistingImg);
      await dropHandlerApi.handleSingleKmlFile(
        singleKmls[0].file,
        singleKmls[0].text,
        singleKmls[0].parsed,
        true
      );
      if (!keepExistingImg && WM.ui && WM.ui.showToast) {
        WM.ui.showToast('✅ Привязка KML заполнена! Добавьте файл изображения');
      }
      return;
    }

    // 5. Векторные KML / KMZ / PLT / GPX / GeoJSON
    const allVectorEntries = [...vectorKmls, ...vectorEntries];
    if (allVectorEntries.length && WM.vectorOverlays && typeof WM.vectorOverlays.importFile === 'function') {
      document.getElementById('modal-add-overlay')?.classList.remove('open');
      WM.vectorOverlays.open();
      let firstImported = null;
      for (const entry of allVectorEntries) {
        try {
          const imported = await WM.vectorOverlays.importFile(entry.file);
          if (!firstImported && imported) firstImported = imported;
        } catch (err) {
          if (WM.ui && WM.ui.showToast) {
            WM.ui.showToast(`⚠️ ${entry.file.name}: ${err.message || err}`);
          }
        }
      }
      if (firstImported && WM.vectorOverlays.focusFile) {
        WM.vectorOverlays.focusFile(firstImported.id);
      }
      return;
    }

    if (invalidKmls.length && WM.ui && WM.ui.showToast) {
      WM.ui.showToast('⚠️ В KML не найдены ни GroundOverlay, ни векторные объекты');
      return;
    }

    if (unknownEntries.length && WM.ui && WM.ui.showToast) {
      WM.ui.showToast('⚠️ Формат файла не поддерживается. Подходят .pmtiles, .mbtiles, .sqlitedb, .kml/.kmz/.plt/.gpx и картинки.');
    }
  }

  function initGlobalDragAndDrop() {
    if (window._wmGlobalDndInited) return;
    window._wmGlobalDndInited = true;

    const dropOverlay = document.getElementById('wm-global-drop-overlay');
    let dragDepth = 0;
    let internalDragActive = false;

    const showOverlay = () => {
      if (dropOverlay) dropOverlay.hidden = false;
    };

    const hideOverlay = () => {
      dragDepth = 0;
      if (dropOverlay) dropOverlay.hidden = true;
    };

    const isSupportedDragEvent = (e) => {
      if (internalDragActive) return false;
      const dt = e.dataTransfer;
      if (!dt) return false;
      if (e.target && e.target.closest && e.target.closest('#inat-vision-box')) return false;
      const types = Array.from(dt.types || []);
      if (types.includes('Files') || (dt.files && dt.files.length > 0)) return true;
      if (types.includes('text/uri-list')) return true;
      return false;
    };

    document.addEventListener('dragstart', () => {
      internalDragActive = true;
    }, true);

    document.addEventListener('dragend', () => {
      internalDragActive = false;
      hideOverlay();
    }, true);

    window.addEventListener('dragenter', (e) => {
      if (!isSupportedDragEvent(e)) return;
      e.preventDefault();
      dragDepth++;
      showOverlay();
    }, true);

    window.addEventListener('dragover', (e) => {
      if (dragDepth === 0 && !isSupportedDragEvent(e)) return;
      if (e.target && e.target.closest && e.target.closest('#inat-vision-box')) {
        hideOverlay();
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) {
        try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
      }
      showOverlay();
    }, true);

    window.addEventListener('dragleave', (e) => {
      if (dragDepth <= 0) return;
      dragDepth--;
      if (dragDepth <= 0 || e.relatedTarget === null || (e.clientX <= 0 && e.clientY <= 0)) {
        hideOverlay();
      }
    }, true);

    window.addEventListener('blur', hideOverlay);

    window.addEventListener('drop', async (e) => {
      const wasVisionTarget = !!(e.target && e.target.closest && e.target.closest('#inat-vision-box'));
      hideOverlay();
      if (internalDragActive || wasVisionTarget) return;

      const dt = e.dataTransfer;
      if (!dt) return;

      const rawItems = Array.from(dt.items || []);
      const fileItems = rawItems.filter(it => it.kind === 'file');
      const handlePromises = fileItems.map(item => {
        if (typeof item.getAsFileSystemHandle === 'function') {
          try { return item.getAsFileSystemHandle().catch(() => null); } catch (err) { return Promise.resolve(null); }
        }
        return Promise.resolve(null);
      });
      const rawFiles = Array.from(dt.files || []);
      const uriList = dt.getData ? (dt.getData('text/uri-list') || '') : '';
      const plainText = dt.getData ? (dt.getData('text/plain') || '') : '';

      if (!rawFiles.length && !uriList && !plainText) return;

      e.preventDefault();
      e.stopPropagation();

      try {
        await handleDroppedPayload({ rawFiles, handlePromises, uriList, plainText });
      } catch (err) {
        console.warn('[Drag&Drop] Ошибка обработки перетаскивания:', err);
        if (WM.ui && WM.ui.showToast) {
          WM.ui.showToast('⚠️ Ошибка при чтении перетащенного файла');
        }
      }
    }, true);
  }
















  function ensureOverlaysOrderStyles() {
    if (document.getElementById('wm-overlays-order-style')) return;
    const st = document.createElement('style');
    st.id = 'wm-overlays-order-style';
    st.textContent = `
      .ov-order-hint {
        font-size: 11px;
        color: var(--text-muted);
        padding: 4px 6px 8px;
        border-bottom: 1px dashed var(--border, rgba(128,128,128,0.25));
        margin-bottom: 6px;
      }
      .ov-section-divider {
        font-size: 11px;
        font-weight: 700;
        color: var(--text-muted);
        padding: 10px 4px 4px;
        margin-top: 6px;
        border-top: 1px dashed var(--border, rgba(128,128,128,0.25));
      }
      .overlay-list-info { min-width: 0; flex: 1; }
      .overlay-list-actions { display: flex; align-items: center; gap: 3px; flex-shrink: 0; }
      .icon-btn-sm.btn-move { font-size: 10px; padding: 3px 6px; line-height: 1.2; }
      .icon-btn-sm.btn-move:disabled { opacity: 0.28; cursor: default; pointer-events: none; }
    `;
    document.head.appendChild(st);
  }

  function openOverlaysListModal() {
    const modal = document.getElementById('modal-overlays-list');
    const container = document.getElementById('overlays-list-items');
    if (!modal || !container) return;

    ensureOverlaysOrderStyles();
    const prevScroll = container.scrollTop;
    container.innerHTML = '';

    const archiveList = (WM.offlineArchives && WM.offlineArchives.getArchives)
      ? WM.offlineArchives.getArchives()
      : [];
    const archiveMap = new Map(archiveList.map(a => [a.id, a]));
    const baseArchives = archiveList.filter(a => a.kind === 'base');

    const orderedKeys = getNormalizedOverlayOrder(false);

    if (!orderedKeys.length && !baseArchives.length) {
      container.innerHTML = '<div class="muted" style="padding: 12px 6px;">Наложенных карт пока нет.<br>Откройте <b>🗂️ Менеджер карт</b> или <b>🌐 URL PMTiles</b>.</div>';
    } else {
      if (orderedKeys.length > 1) {
        const hint = document.createElement('div');
        hint.className = 'ov-order-hint';
        hint.textContent = '↕️ Порядок слоёв: верхняя карта в списке рисуется поверх нижних.';
        container.appendChild(hint);
      }

      const appendMoveButtons = (actionsEl, key, idx, total) => {
        if (total < 2) return;
        const btnUp = document.createElement('button');
        btnUp.type = 'button';
        btnUp.className = 'icon-btn-sm btn-move btn-move-up';
        btnUp.textContent = '▲';
        btnUp.title = 'Выше (рисовать поверх)';
        btnUp.disabled = idx === 0;
        btnUp.onclick = (e) => {
          e.stopPropagation();
          if (moveOverlayOrder(key, -1)) openOverlaysListModal();
        };

        const btnDown = document.createElement('button');
        btnDown.type = 'button';
        btnDown.className = 'icon-btn-sm btn-move btn-move-down';
        btnDown.textContent = '▼';
        btnDown.title = 'Ниже (рисовать под другими)';
        btnDown.disabled = idx === total - 1;
        btnDown.onclick = (e) => {
          e.stopPropagation();
          if (moveOverlayOrder(key, 1)) openOverlaysListModal();
        };

        actionsEl.prepend(btnUp, btnDown);
      };

      orderedKeys.forEach((key, idx) => {
        if (key.startsWith('ov:')) {
          const item = overlays.get(key.slice(3));
          if (!item) return;

          const row = document.createElement('div');
          row.className = 'overlay-list-item' + (activeOverlayId === item.id ? ' active' : '');

          const isKml = !!item.isMultiTile;
          const isTiled = !!item.isTiledImage;
          const metaText = isKml
            ? (() => {
                const etSlug = extractEtomestoSlug(item);
                const cnt = item.tiles ? item.tiles.length : 0;
                const op = item.opacity !== undefined ? item.opacity : 85;
                if (etSlug) {
                  const job = etomestoExpandJobs.get(item.id);
                  const hasResume = !!(item.etomestoExpandState && Array.isArray(item.etomestoExpandState.queue) && item.etomestoExpandState.queue.length > 0);
                  let statusTxt = '';
                  if (job && job.active) statusTxt = ` · ⏳ Загрузка ${job.stepsDone}/${job.maxSteps}`;
                  else if (hasResume) statusTxt = ` · ⏸ Пауза (${item.etomestoExpandState.queue.length})`;
                  else if (item.etomestoComplete) statusTxt = ' · ✅ До краёв';
                  return `🌐 ЭтоМесто (${escapeHtml(etSlug)}) · ${cnt} тайлов · ${op}%${statusTxt}`;
                }
                return `🌐 KML-тайлы (${cnt} шт.) · Прозрачность: ${op}%`;
              })()
            : (isTiled
                ? `🧩 ${item.origWidth}×${item.origHeight} px (${item.totalTiles || 0} тайлов) · Прозрачность: ${item.opacity}% · Поворот: ${Math.round(item.rotation || 0)}°`
                : `Прозрачность: ${item.opacity}% · Поворот: ${Math.round(item.rotation || 0)}° · ${Math.round(item.widthMeters)}×${Math.round(item.heightMeters)} м`);

          const etSlug = isKml ? extractEtomestoSlug(item) : '';
          const etExpanding = isKml && isEtomestoExpanding(item.id);
          const etHasResume = !!(isKml && item.etomestoExpandState && Array.isArray(item.etomestoExpandState.queue) && item.etomestoExpandState.queue.length > 0);
          const etExpandBtnLabel = etExpanding ? '⏹ Стоп' : (etHasResume ? '▶ Далее' : '⤢ До краёв');
          const etExpandBtnTitle = etExpanding
            ? 'Остановить автоматическое расширение'
            : (etHasResume ? 'Продолжить расширение карты до краёв' : 'Попытаться загрузить всю карту до краёв');

          const iconPrefix = isKml ? '📜 ' : (isTiled ? '🧩 ' : '🗺️ ');
          row.innerHTML = `
            <div class="overlay-list-info" style="cursor: pointer;">
              <span class="overlay-list-name">${iconPrefix}${escapeHtml(item.name)}</span>
              <small class="overlay-list-meta">${metaText}</small>
            </div>
            <div class="overlay-list-actions">
              ${etSlug ? '<button type="button" class="icon-btn-sm btn-et-here" title="Догрузить кусок ЭтоМесто для центра экрана">🔄 Здесь</button>' : ''}
              ${etSlug ? `<button type="button" class="icon-btn-sm btn-et-expand ${etExpanding ? 'is-expanding' : ''}" title="${etExpandBtnTitle}">${etExpandBtnLabel}</button>` : ''}
              <button type="button" class="icon-btn-sm btn-vis" title="${item.visible !== false ? 'Скрыть' : 'Показать'}">${item.visible !== false ? '👁️' : '🕶️'}</button>
              ${!isKml ? '<button type="button" class="icon-btn-sm btn-puppet" title="Марионеточная деформация (по точкам)">🪡</button>' : ''}
              ${!isKml ? '<button type="button" class="icon-btn-sm btn-export" title="Экспортировать карту">📦</button>' : ''}
              <button type="button" class="icon-btn-sm btn-reset" title="Сбросить прозрачность">↺</button>
              <button type="button" class="icon-btn-sm btn-edit" title="Панель настроек">⚙️</button>
              <button type="button" class="icon-btn-sm btn-del" title="Удалить" style="color:var(--danger);">🗑️</button>
            </div>
          `;

          if (etSlug) {
            row.querySelector('.btn-et-here')?.addEventListener('click', async (e) => {
              e.stopPropagation();
              const btn = e.currentTarget;
              btn.disabled = true;
              const prevTxt = btn.textContent;
              btn.textContent = '⏳';
              try {
                const res = await refreshEtomestoOverlayAt(item.id, map ? map.getCenter() : item.center);
                if (res && res.addedCount > 0) {
                  WM.ui?.showToast?.(`🔄 «${item.name}»: добавлено тайлов: ${res.addedCount}`);
                } else if (res && res.empty) {
                  WM.ui?.showToast?.(`ℹ️ Для центра экрана новых тайлов «${item.name}» не найдено`);
                } else {
                  WM.ui?.showToast?.(`✅ Участок «${item.name}» уже покрыт`);
                }
              } catch (err) {
                WM.ui?.showToast?.(`⚠️ ${(err && err.message) || 'Ошибка догрузки ЭтоМесто'}`);
              } finally {
                btn.disabled = false;
                btn.textContent = prevTxt;
                if (modal.classList.contains('open')) openOverlaysListModal();
              }
            });

            row.querySelector('.btn-et-expand')?.addEventListener('click', (e) => {
              e.stopPropagation();
              toggleExpandEtomestoOverlay(item.id);
              if (modal.classList.contains('open')) openOverlaysListModal();
            });
          }

          appendMoveButtons(row.querySelector('.overlay-list-actions'), key, idx, orderedKeys.length);


          row.querySelector('.btn-vis').onclick = (e) => {
            e.stopPropagation();
            const nextVis = (item.visible === false);
            item.visible = nextVis;
            localStorage.setItem('wm_layer_vis_' + item.id, nextVis ? 'true' : 'false');
            saveOverlay(item);

            if (isKml) {
              if (nextVis) {
                if (item.layer && !map.hasLayer(item.layer)) item.layer.addTo(map);
              } else {
                if (item.layer && map.hasLayer(item.layer)) map.removeLayer(item.layer);
              }
            } else {
              renderOverlayLayer(item);
            }
            openOverlaysListModal();
          };

          row.querySelector('.btn-puppet')?.addEventListener('click', (e) => {
            e.stopPropagation();
            modal.classList.remove('open');
            openPuppetWarpForOverlay(item);
          });

          row.querySelector('.btn-export')?.addEventListener('click', (e) => {
            e.stopPropagation();
            modal.classList.remove('open');
            openExportForOverlay(item);
          });

          row.querySelector('.btn-reset').onclick = (e) => {
            e.stopPropagation();
            resetOverlay(item.id);
            openOverlaysListModal();
          };

          row.querySelector('.btn-edit').onclick = (e) => {
            e.stopPropagation();
            modal.classList.remove('open');
            selectOverlay(item.id);
          };

          row.querySelector('.btn-del').onclick = (e) => {
            e.stopPropagation();
            if (confirm(`Удалить карту «${item.name}»?`)) {
              WM.imageOverlay.deleteOverlay(item.id);
              openOverlaysListModal();
            }
          };

          container.appendChild(row);
        } else if (key.startsWith('arch:')) {
          const arch = archiveMap.get(key.slice(5));
          if (!arch) return;

          const row = document.createElement('div');
          row.className = 'overlay-list-item';
          const fmt = (arch.archiveType || '').toUpperCase();
          const sizeTxt = arch.fileSize ? ` · ${WM.offlineArchives.formatBytes(arch.fileSize)}` : '';
          row.innerHTML = `
            <div class="overlay-list-info" style="cursor: pointer;">
              <span class="overlay-list-name">📦 ${escapeHtml(arch.name)}</span>
              <small class="overlay-list-meta">${fmt} · z${arch.minZoom}–${arch.maxZoom}${sizeTxt} · Слой (${arch.opacity ?? 85}%)</small>
            </div>
            <div class="overlay-list-actions">
              <button type="button" class="icon-btn-sm btn-vis" title="${arch.visible !== false ? 'Скрыть' : 'Показать'}">${arch.visible !== false ? '👁️' : '🕶️'}</button>
              <button type="button" class="icon-btn-sm btn-edit" title="Параметры">⚙️</button>
              <button type="button" class="icon-btn-sm btn-del" title="Удалить" style="color:var(--danger);">🗑️</button>
            </div>
          `;

          appendMoveButtons(row.querySelector('.overlay-list-actions'), key, idx, orderedKeys.length);


          row.querySelector('.btn-vis').onclick = async (e) => {
            e.stopPropagation();
            await WM.offlineArchives.toggleVisibility(arch.id);
            openOverlaysListModal();
          };
          row.querySelector('.btn-edit').onclick = (e) => {
            e.stopPropagation();
            modal.classList.remove('open');
            WM.offlineArchives.openEditModal(arch.id);
          };
          row.querySelector('.btn-del').onclick = (e) => {
            e.stopPropagation();
            if (confirm(`Удалить офлайн-архив «${arch.name}»?`)) {
              WM.offlineArchives.deleteArchive(arch.id);
              openOverlaysListModal();
            }
          };

          container.appendChild(row);
        }
      });

      if (baseArchives.length) {
        const div = document.createElement('div');
        div.className = 'ov-section-divider';
        div.textContent = '🗺️ Офлайн-подложки (базовые карты)';
        container.appendChild(div);

        baseArchives.forEach(arch => {
          const row = document.createElement('div');
          row.className = 'overlay-list-item';
          const fmt = (arch.archiveType || '').toUpperCase();
          const sizeTxt = arch.fileSize ? ` · ${WM.offlineArchives.formatBytes(arch.fileSize)}` : '';
          row.innerHTML = `
            <div class="overlay-list-info" style="cursor: pointer;">
              <span class="overlay-list-name">📦 ${escapeHtml(arch.name)}</span>
              <small class="overlay-list-meta">${fmt} · z${arch.minZoom}–${arch.maxZoom}${sizeTxt} · Базовая карта</small>
            </div>
            <div class="overlay-list-actions">
              <button type="button" class="icon-btn-sm btn-vis" title="Сделать активной">🗺️</button>
              <button type="button" class="icon-btn-sm btn-edit" title="Параметры">⚙️</button>
              <button type="button" class="icon-btn-sm btn-del" title="Удалить" style="color:var(--danger);">🗑️</button>
            </div>
          `;

          row.querySelector('.btn-vis').onclick = async (e) => {
            e.stopPropagation();
            await WM.offlineArchives.toggleVisibility(arch.id);
            openOverlaysListModal();
          };
          row.querySelector('.btn-edit').onclick = (e) => {
            e.stopPropagation();
            modal.classList.remove('open');
            WM.offlineArchives.openEditModal(arch.id);
          };
          row.querySelector('.btn-del').onclick = (e) => {
            e.stopPropagation();
            if (confirm(`Удалить офлайн-архив «${arch.name}»?`)) {
              WM.offlineArchives.deleteArchive(arch.id);
              openOverlaysListModal();
            }
          };
          container.appendChild(row);
        });
      }
    }

    modal.classList.add('open');
    container.scrollTop = prevScroll;
  }

  function proj3857Px(lat, lng, z) {
    const cLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const sinLat = Math.sin(cLat * Math.PI / 180);
    const scale = 256 * Math.pow(2, z);
    return {
      x: ((lng + 180) / 360) * scale,
      y: (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale
    };
  }

  function getOverlayBounds(idOrItem) {
    const item = typeof idOrItem === 'string' ? overlays.get(idOrItem) : idOrItem;
    if (!item) return null;

    if (item.isMultiTile && Array.isArray(item.bounds)) {
      return item.bounds;
    }

    if (item.freeCorners && Array.isArray(item.corners) && item.corners.length === 4) {
      let s = 90, n = -90, w = 180, e = -180;
      for (let i = 0; i < 4; i++) {
        const c = item.corners[i];
        if (c.lat < s) s = c.lat;
        if (c.lat > n) n = c.lat;
        if (c.lng < w) w = c.lng;
        if (c.lng > e) e = c.lng;
      }
      return [[s, w], [n, e]];
    }

    if (item.center && item.widthMeters && item.heightMeters) {
      if (item.rotation) {
        const corners = computeRotatedCorners(item.center, item.widthMeters, item.heightMeters, item.rotation);
        let s = 90, n = -90, w = 180, e = -180;
        for (let i = 0; i < corners.length; i++) {
          const c = corners[i];
          if (c.lat < s) s = c.lat;
          if (c.lat > n) n = c.lat;
          if (c.lng < w) w = c.lng;
          if (c.lng > e) e = c.lng;
        }
        return [[s, w], [n, e]];
      }
      return computeUnrotatedBounds(item.center, item.widthMeters, item.heightMeters);
    }

    return item.bounds || null;
  }

  async function decodeBlobToDrawable(blob) {
    if (!blob) return null;
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(blob);
      } catch (e) {}
    }
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = (err) => { URL.revokeObjectURL(url); reject(err); };
      img.src = url;
    });
  }

  async function getOverlayEditableSource(item) {
    if (!item) return null;
    if (item.blob instanceof Blob) return { blob: item.blob };
    if (item.dataUrl) return { dataUrl: item.dataUrl };

    if (item.isTiledImage && Array.isArray(item.levels) && item.levels.length) {
      const sorted = [...item.levels].sort((a, b) => a.level - b.level);
      const maxPx = 4096 * 4096;
      const meta = sorted.find(l => l.width * l.height <= maxPx) || sorted[sorted.length - 1];
      if (meta) {
        const cv = document.createElement('canvas');
        cv.width = meta.width;
        cv.height = meta.height;
        const ctx = cv.getContext('2d');
        let loaded = 0;
        for (let r = 0; r < meta.rows; r++) {
          for (let c = 0; c < meta.cols; c++) {
            const key = `${item.id}_${meta.level}_${c}_${r}`;
            const blob = await dbGetTile(key);
            if (blob) {
              try {
                const img = await decodeBlobToDrawable(blob);
                if (img) {
                  ctx.drawImage(img, c * meta.tileSize, r * meta.tileSize);
                  if (img.close) img.close();
                  loaded++;
                }
              } catch (e) {}
            }
          }
        }
        if (loaded > 0) return { canvas: cv };
      }
    }

    if (item.overviewBlob instanceof Blob) return { blob: item.overviewBlob };
    return null;
  }

  async function openPuppetWarpForOverlay(idOrItem) {
    const item = typeof idOrItem === 'string' ? overlays.get(idOrItem) : idOrItem;
    if (!item || item.isMultiTile) {
      WM.ui?.showToast?.('⚠️ Марионеточная деформация доступна только для картинок');
      return;
    }
    if (!WM.puppetWarp || typeof WM.puppetWarp.open !== 'function') {
      alert('Модуль марионеточной деформации не загружен.');
      return;
    }
    const src = await getOverlayEditableSource(item);
    if (!src) {
      alert('Не удалось загрузить исходное изображение слоя.');
      return;
    }

    if (activeOverlayId === item.id) {
      if (item.markersGroup && map) {
        map.removeLayer(item.markersGroup);
        item.markersGroup = null;
      }
      closeHud();
    }

    item._puppetHidden = true;
    renderOverlayLayer(item);

    await WM.puppetWarp.open({
      ...src,
      overlayId: item.id,
      overlayItem: item,
      name: item.name,
      center: item.center,
      widthMeters: item.widthMeters,
      heightMeters: item.heightMeters,
      rotation: item.rotation || 0,
      opacity: item.opacity != null ? item.opacity : 82,
      corners: (item.freeCorners && Array.isArray(item.corners)) ? item.corners : null,
      onExport: async (result) => {
        item._puppetHidden = false;
        return await applyWarpedResult(result);
      },
      onClose: () => {
        if (item._puppetHidden) {
          item._puppetHidden = false;
          renderOverlayLayer(item);
        }
      }
    });
  }

  function openExportForOverlay(idOrItem) {
    const item = typeof idOrItem === 'string' ? overlays.get(idOrItem) : idOrItem;
    if (!item) return;
    if (!WM.exportArea || typeof WM.exportArea.open !== 'function') {
      WM.ui?.showToast?.('⚠️ Модуль экспорта карты не загружен');
      return;
    }
    const bArr = getOverlayBounds(item);
    WM.exportArea.open({
      bounds: bArr ? { s: bArr[0][0], w: bArr[0][1], n: bArr[1][0], e: bArr[1][1] } : undefined,
      mode: 'basemap',
      mapId: 'imgov_' + item.id
    });
  }

  async function applyWarpedResult(result) {
    if (!result || !(result.blob instanceof Blob)) return null;

    const fallbackCenter = map ? map.getCenter() : L.latLng(55.75, 37.62);
    const existing = (result.overlayId && overlays.has(result.overlayId))
      ? overlays.get(result.overlayId)
      : null;

    const center = result.center
      ? L.latLng(result.center.lat, result.center.lng)
      : (existing && existing.center ? existing.center : fallbackCenter);

    const aspect = (result.width > 0 && result.height > 0) ? (result.width / result.height) : 1;
    const widthMeters = result.widthMeters || (existing && existing.widthMeters) || Math.round(800 * aspect);
    const heightMeters = result.heightMeters || (existing && existing.heightMeters) || 800;
    const rotation = result.rotation || 0;
    const origAspect = widthMeters / Math.max(1, heightMeters);

    if (existing) {
      if (existing.isTiledImage) {
        await dbDeleteOverlayTiles(existing.id);
      }
      revokeOverlayObjectUrl(existing);
      existing.isMultiTile = false;
      existing.isTiledImage = false;
      existing.levels = null;
      existing.totalTiles = 0;
      existing.overviewBlob = null;
      existing.blob = result.blob;
      existing.objectUrl = URL.createObjectURL(result.blob);
      existing.dataUrl = null;
      existing.name = result.name || existing.name;
      existing.center = center;
      existing.widthMeters = widthMeters;
      existing.heightMeters = heightMeters;
      existing.rotation = rotation;
      existing.freeCorners = false;
      existing.corners = null;
      existing.aspectLocked = true;
      existing.origAspect = origAspect;
      existing.visible = true;
      existing._puppetHidden = false;
      existing.initial = {
        center: { lat: center.lat, lng: center.lng },
        widthMeters,
        heightMeters,
        rotation,
        opacity: existing.opacity != null ? existing.opacity : 80,
        blendMode: existing.blendMode || 'normal',
        origAspect
      };

      saveOverlay(existing);
      renderOverlayLayer(existing);
      selectOverlay(existing.id);
      return existing;
    }

    const newOverlay = {
      id: 'ov_' + Date.now(),
      name: result.name || 'Деформированная карта',
      isMultiTile: false,
      isTiledImage: false,
      blob: result.blob,
      objectUrl: URL.createObjectURL(result.blob),
      center,
      widthMeters,
      heightMeters,
      opacity: 80,
      rotation,
      blendMode: 'normal',
      freeCorners: false,
      corners: null,
      aspectLocked: true,
      origAspect,
      visible: true,
      _puppetHidden: false,
      initial: {
        center: { lat: center.lat, lng: center.lng },
        widthMeters,
        heightMeters,
        rotation,
        opacity: 80,
        blendMode: 'normal',
        origAspect
      }
    };

    overlays.set(newOverlay.id, newOverlay);
    registerOverlayOrderKeyTop('ov:' + newOverlay.id);
    saveOverlay(newOverlay);
    renderOverlayLayer(newOverlay);
    selectOverlay(newOverlay.id);
    return newOverlay;
  }

  function drawAffineTexturedTri(ctx, img, srcW, srcH, u0, v0, u1, v1, u2, v2, p0, p1, p2) {
    const x0 = p0.x, y0 = p0.y;
    const x1 = p1.x, y1 = p1.y;
    const x2 = p2.x, y2 = p2.y;
    const su0 = u0 * srcW, sv0 = v0 * srcH;
    const su1 = u1 * srcW, sv1 = v1 * srcH;
    const su2 = u2 * srcW, sv2 = v2 * srcH;

    const den = su0 * (sv1 - sv2) - sv0 * (su1 - su2) + (su1 * sv2 - su2 * sv1);
    if (Math.abs(den) < 1e-6) return;

    const a = (x0 * (sv1 - sv2) - sv0 * (x1 - x2) + (x1 * sv2 - x2 * sv1)) / den;
    const b = (y0 * (sv1 - sv2) - sv0 * (y1 - y2) + (y1 * sv2 - y2 * sv1)) / den;
    const c = (su0 * (x1 - x2) - x0 * (su1 - su2) + (su1 * x2 - su2 * x1)) / den;
    const d = (su0 * (y1 - y2) - y0 * (su1 - su2) + (su1 * y2 - su2 * y1)) / den;
    const e = (su0 * (sv1 * x2 - sv2 * x1) - sv0 * (su1 * x2 - su2 * x1) + x0 * (su1 * sv2 - su2 * sv1)) / den;
    const f = (su0 * (sv1 * y2 - sv2 * y1) - sv0 * (su1 * y2 - su2 * y1) + y0 * (su1 * sv2 - su2 * sv1)) / den;

    const cx = (x0 + x1 + x2) / 3;
    const cy = (y0 + y1 + y2) / 3;
    const expand = (x, y) => {
      const dx = x - cx, dy = y - cy;
      const len = Math.hypot(dx, dy) || 1;
      return [x + (dx / len) * 0.45, y + (dy / len) * 0.45];
    };
    const ep0 = expand(x0, y0);
    const ep1 = expand(x1, y1);
    const ep2 = expand(x2, y2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ep0[0], ep0[1]);
    ctx.lineTo(ep1[0], ep1[1]);
    ctx.lineTo(ep2[0], ep2[1]);
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  function drawPerspectiveQuad(ctx, img, pts, gridDiv = 16) {
    const srcW = img.width || img.naturalWidth;
    const srcH = img.height || img.naturalHeight;
    if (!srcW || !srcH) return;

    const H = computeUnitHomography(pts[0], pts[1], pts[2], pts[3]);
    const evalH = (u, v) => {
      const w = H[6] * u + H[7] * v + H[8];
      const invW = 1 / (Math.abs(w) < 1e-6 ? 1e-6 : w);
      return {
        x: (H[0] * u + H[1] * v + H[2]) * invW,
        y: (H[3] * u + H[4] * v + H[5]) * invW
      };
    };

    for (let gy = 0; gy < gridDiv; gy++) {
      const v0 = gy / gridDiv;
      const v1 = (gy + 1) / gridDiv;
      for (let gx = 0; gx < gridDiv; gx++) {
        const u0 = gx / gridDiv;
        const u1 = (gx + 1) / gridDiv;
        const p00 = evalH(u0, v0);
        const p10 = evalH(u1, v0);
        const p11 = evalH(u1, v1);
        const p01 = evalH(u0, v1);
        drawAffineTexturedTri(ctx, img, srcW, srcH, u0, v0, u1, v0, u1, v1, p00, p10, p11);
        drawAffineTexturedTri(ctx, img, srcW, srcH, u0, v0, u1, v1, u0, v1, p00, p11, p01);
      }
    }
  }

  async function prepareExportSource(idOrItem) {
    const item = typeof idOrItem === 'string' ? overlays.get(idOrItem) : idOrItem;
    if (!item || item.isMultiTile) return null;

    if (item.isTiledImage && Array.isArray(item.levels) && item.levels.length && !item.freeCorners) {
      const tileCache = new Map();
      const tileInflight = new Map();
      let ovImg = null;
      if (item.overviewBlob instanceof Blob) {
        try { ovImg = await decodeBlobToDrawable(item.overviewBlob); } catch (e) {}
      }
      return {
        item,
        isTiled: true,
        levels: item.levels,
        tileCache,
        tileInflight,
        ovImg,
        free() {
          tileCache.forEach(img => { if (img && img.close) img.close(); });
          tileCache.clear();
          tileInflight.clear();
          if (ovImg && ovImg.close) ovImg.close();
          ovImg = null;
        }
      };
    }

    const src = await getOverlayEditableSource(item);
    if (!src) return null;

    let img = null;
    if (src.canvas) {
      img = src.canvas;
    } else if (src.blob instanceof Blob) {
      img = await decodeBlobToDrawable(src.blob);
    } else if (src.dataUrl) {
      img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = src.dataUrl;
      });
    }

    if (!img) return null;
    return {
      item,
      isTiled: false,
      img,
      free() {
        if (img && typeof img.close === 'function') {
          try { img.close(); } catch (e) {}
        }
        if (img && img.tagName === 'CANVAS') {
          img.width = 0;
          img.height = 0;
        }
        img = null;
      }
    };
  }

  async function renderPreparedToCanvas(ctx, metrics, prep, opts = {}) {
    if (!prep || !prep.item || !ctx || !metrics) return 0;
    const item = prep.item;
    const { ox, oy, outW, outH, targetZ } = metrics;
    const signal = opts.signal;

    const applyOpacity = !!opts.applyOpacity;
    const applyBlend = !!opts.applyBlendMode;
    const op = applyOpacity ? Math.max(0.05, Math.min(1, (item.opacity != null ? item.opacity : 80) / 100)) : 1;
    const blend = (applyBlend && item.blendMode && item.blendMode !== 'normal') ? item.blendMode : 'source-over';

    if (item.freeCorners && Array.isArray(item.corners) && item.corners.length === 4 && prep.img) {
      const pts = item.corners.map(c => {
        const p = proj3857Px(c.lat, c.lng, targetZ);
        return { x: p.x - ox, y: p.y - oy };
      });
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < 4; i++) {
        if (pts[i].x < minX) minX = pts[i].x;
        if (pts[i].x > maxX) maxX = pts[i].x;
        if (pts[i].y < minY) minY = pts[i].y;
        if (pts[i].y > maxY) maxY = pts[i].y;
      }
      if (maxX < 0 || minX > outW || maxY < 0 || minY > outH) return 0;

      ctx.save();
      ctx.globalAlpha *= op;
      ctx.globalCompositeOperation = blend;
      ctx.imageSmoothingEnabled = true;
      drawPerspectiveQuad(ctx, prep.img, pts, 16);
      ctx.restore();
      return 1;
    }

    if (!item.center || !item.widthMeters || !item.heightMeters) return 0;

    const b = computeUnrotatedBounds(item.center, item.widthMeters, item.heightMeters);
    const pNW = proj3857Px(b[1][0], b[0][1], targetZ);
    const pSE = proj3857Px(b[0][0], b[1][1], targetZ);
    const cx = (pNW.x + pSE.x) * 0.5 - ox;
    const cy = (pNW.y + pSE.y) * 0.5 - oy;
    const wPx = Math.max(1, pSE.x - pNW.x);
    const hPx = Math.max(1, pSE.y - pNW.y);
    const halfDiag = 0.5 * Math.hypot(wPx, hPx);

    if (cx + halfDiag < 0 || cx - halfDiag > outW || cy + halfDiag < 0 || cy - halfDiag > outH) {
      return 0;
    }

    ctx.save();
    ctx.globalAlpha *= op;
    ctx.globalCompositeOperation = blend;
    ctx.imageSmoothingEnabled = true;
    ctx.translate(cx, cy);
    if (item.rotation) {
      ctx.rotate((item.rotation * Math.PI) / 180);
    }

    let drawn = 0;
    if (!prep.isTiled && prep.img) {
      ctx.drawImage(prep.img, -wPx * 0.5, -hPx * 0.5, wPx, hPx);
      drawn = 1;
    } else if (prep.isTiled && Array.isArray(prep.levels) && prep.levels.length) {
      const sorted = [...prep.levels].sort((a, bL) => bL.level - a.level);
      const targetDim = Math.max(wPx, hPx);
      let meta = sorted[sorted.length - 1];
      for (let i = 0; i < sorted.length; i++) {
        if (Math.max(sorted[i].width, sorted[i].height) >= targetDim * 0.85) {
          meta = sorted[i];
          break;
        }
      }

      if (prep.ovImg && targetDim <= 1024) {
        ctx.drawImage(prep.ovImg, -wPx * 0.5, -hPx * 0.5, wPx, hPx);
        drawn = 1;
      } else {
        const rad = (item.rotation || 0) * Math.PI / 180;
        const cosR = Math.cos(-rad);
        const sinR = Math.sin(-rad);
        const corners = [
          { x: -cx, y: -cy },
          { x: outW - cx, y: -cy },
          { x: outW - cx, y: outH - cy },
          { x: -cx, y: outH - cy }
        ];
        let lxMin = Infinity, lxMax = -Infinity, lyMin = Infinity, lyMax = -Infinity;
        for (let i = 0; i < 4; i++) {
          const lx = corners[i].x * cosR - corners[i].y * sinR;
          const ly = corners[i].x * sinR + corners[i].y * cosR;
          if (lx < lxMin) lxMin = lx;
          if (lx > lxMax) lxMax = lx;
          if (ly < lyMin) lyMin = ly;
          if (ly > lyMax) lyMax = ly;
        }

        const u0 = Math.max(0, (lxMin + wPx * 0.5) / wPx);
        const u1 = Math.min(1, (lxMax + wPx * 0.5) / wPx);
        const v0 = Math.max(0, (lyMin + hPx * 0.5) / hPx);
        const v1 = Math.min(1, (lyMax + hPx * 0.5) / hPx);

        if (u1 > u0 && v1 > v0) {
          const colMin = Math.max(0, Math.floor((u0 * meta.width) / meta.tileSize));
          const colMax = Math.min(meta.cols - 1, Math.floor((u1 * meta.width) / meta.tileSize));
          const rowMin = Math.max(0, Math.floor((v0 * meta.height) / meta.tileSize));
          const rowMax = Math.min(meta.rows - 1, Math.floor((v1 * meta.height) / meta.tileSize));

          const loadCachedTile = (key) => {
            if (prep.tileCache.has(key)) return Promise.resolve(prep.tileCache.get(key));
            if (prep.tileInflight.has(key)) return prep.tileInflight.get(key);
            const p = dbGetTile(key).then(async (blob) => {
              if (!blob) return null;
              const dr = await decodeBlobToDrawable(blob);
              if (dr) prep.tileCache.set(key, dr);
              return dr;
            }).catch(() => null).finally(() => prep.tileInflight.delete(key));
            prep.tileInflight.set(key, p);
            return p;
          };

          for (let r = rowMin; r <= rowMax; r++) {
            for (let c = colMin; c <= colMax; c++) {
              if (signal && signal.aborted) break;
              const key = `${item.id}_${meta.level}_${c}_${r}`;
              const tileImg = await loadCachedTile(key);
              if (tileImg) {
                const sx = c * meta.tileSize;
                const sy = r * meta.tileSize;
                const sw = Math.min(meta.tileSize, meta.width - sx);
                const sh = Math.min(meta.tileSize, meta.height - sy);
                const dx = -wPx * 0.5 + (sx / meta.width) * wPx;
                const dy = -hPx * 0.5 + (sy / meta.height) * hPx;
                const dw = (sw / meta.width) * wPx + 0.35;
                const dh = (sh / meta.height) * hPx + 0.35;
                ctx.drawImage(tileImg, dx, dy, dw, dh);
                drawn++;
              }
            }
            if (signal && signal.aborted) break;
          }
        }
      }
    }

    ctx.restore();
    return drawn;
  }

  async function renderOverlayToCanvas(ctx, metrics, idOrItem, opts = {}) {
    const prep = await prepareExportSource(idOrItem);
    if (!prep) return { okCount: 0 };
    try {
      const okCount = await renderPreparedToCanvas(ctx, metrics, prep, opts);
      if (opts.onStep) opts.onStep();
      return { okCount };
    } finally {
      prep.free();
    }
  }

  WM.imageOverlay = {
    async init(m) {
      map = m;

      if (!map.getPane('wm-overlay-handles')) {
        const handlesPane = map.createPane('wm-overlay-handles');
        handlesPane.style.zIndex = 550;
      }

      await openDB();
      const saved = await dbGetAll();

      saved.forEach(it => {
        // 1. МНОГОТАЙЛОВЫЙ СЛОЙ КАРТЫ (KML)
        if (it.isMultiTile && Array.isArray(it.tiles) && it.bounds) {
          const etSlug = extractEtomestoSlug(it);
          if (etSlug && !it.etomestoSlug) {
            it.etomestoSlug = etSlug;
          }
          if (etSlug && !it.etomestoHost) {
            it.etomestoHost = extractEtomestoHost(it);
          }
          if (it.center && it.center.lat !== undefined) {
            it.center = L.latLng(it.center.lat, it.center.lng);
          } else if (Array.isArray(it.bounds) && it.bounds.length >= 2) {
            it.center = L.latLng(
              (it.bounds[0][0] + it.bounds[1][0]) / 2,
              (it.bounds[0][1] + it.bounds[1][1]) / 2
            );
          }

          const kmlLayer = new KmlTileLayer(it.tiles, it.bounds, {
            pane: getOrCreateOverlayPane(it),
            opacity: (it.opacity !== undefined ? it.opacity : 85) / 100,
            blendMode: it.blendMode || 'normal',
            name: it.name
          });
          it.layer = kmlLayer;
          overlays.set(it.id, it);

          const isSavedVisible = localStorage.getItem('wm_layer_vis_' + it.id) !== null
            ? localStorage.getItem('wm_layer_vis_' + it.id) === 'true'
            : (it.visible !== false);

          it.visible = isSavedVisible;

          if (isSavedVisible) {
            kmlLayer.addTo(map);
          }

          if (WM.layersControl) {
            WM.layersControl.addOverlay(kmlLayer, '📜 ' + it.name);
          }

          map.on('overlayadd', (e) => {
            if (e.layer === kmlLayer) {
              it.visible = true;
              localStorage.setItem('wm_layer_vis_' + it.id, 'true');
              saveOverlay(it);
            }
          });

          map.on('overlayremove', (e) => {
            if (e.layer === kmlLayer) {
              it.visible = false;
              localStorage.setItem('wm_layer_vis_' + it.id, 'false');
              saveOverlay(it);
            }
          });

          return;
        }

        // 2. ОДИНОЧНАЯ КАРТИНКА С РУЧНОЙ ПРИВЯЗКОЙ
        if (it.bounds && (!it.center || !it.widthMeters)) {
          const s = it.bounds[0][0], w = it.bounds[0][1], n = it.bounds[1][0], e = it.bounds[1][1];
          it.center = L.latLng((s + n) / 2, (w + e) / 2);
          it.heightMeters = Math.abs(n - s) * METERS_PER_DEG_LAT;
          it.widthMeters = Math.abs(e - w) * getMetersPerDegLng(it.center.lat);
        } else if (it.center) {
          it.center = L.latLng(it.center.lat, it.center.lng);
        }

        if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
          it.corners = it.corners.map(c => L.latLng(c.lat, c.lng));
          it.center = computeQuadCentroid(it.corners);
        } else {
          it.freeCorners = false;
          it.corners = null;
        }

        it.aspectLocked = it.aspectLocked !== false;
        it.origAspect = getOriginalAspect(it);

        if (!it.freeCorners && it.aspectLocked) {
          it.heightMeters = Math.max(20, Math.round(it.widthMeters / it.origAspect));
        }

        overlays.set(it.id, it);
        renderOverlayLayer(it);
      });

      syncOverlayZIndices();
      initHudEvents();
      initAddModal();
      initEtomestoExpandHud();
      initGlobalDragAndDrop();

      map.on('zoomend', () => {
        if (activeOverlayId && overlays.has(activeOverlayId)) {
          const it = overlays.get(activeOverlayId);
          if (it.visible && !it.isMultiTile) {
            renderEditHandles(it);
          }
        }
      });

      document.getElementById('overlays-list-x')?.addEventListener('click', () => {
        document.getElementById('modal-overlays-list')?.classList.remove('open');
      });

      document.getElementById('overlays-list-close-btn')?.addEventListener('click', () => {
        document.getElementById('modal-overlays-list')?.classList.remove('open');
      });

      document.getElementById('btn-open-add-overlay-modal')?.addEventListener('click', () => {
        document.getElementById('modal-overlays-list')?.classList.remove('open');
        this.openAddDialog();
      });

      document.getElementById('btn-open-pmtiles-url-manager')?.addEventListener('click', () => {
        if (WM.pmtilesTools && WM.pmtilesTools.openUrlManager) {
          WM.pmtilesTools.openUrlManager();
        }
      });
    },

    openAddDialog(initialTab = 'image') {
      const modal = document.getElementById('modal-add-overlay');
      if (modal) {
        if (typeof resetAddModalFn === 'function') {
          resetAddModalFn();
        }
        if (initialTab && initialTab !== 'image' && typeof switchImportTabFn === 'function') {
          switchImportTabFn(initialTab);
        }
        modal.classList.add('open');
      }
    },

    closeAddDialog() {
      const modal = document.getElementById('modal-add-overlay');
      if (modal) modal.classList.remove('open');
      if (typeof resetAddModalFn === 'function') {
        resetAddModalFn();
      }
    },

    openManager() {
      openOverlaysListModal();
    },

    getAllOverlays() {
      return Array.from(overlays.values());
    },

    getKmlOverlays() {
      return Array.from(overlays.values()).filter(it => it.isMultiTile);
    },

    getOverlay(id) {
      return overlays.get(id);
    },

    getOverlayBounds,
    applyWarpedResult,
    openPuppetWarpForOverlay,
    openExportForOverlay,
    prepareExportSource,
    renderPreparedToCanvas,
    renderOverlayToCanvas,

    getLocalTileBlob(key) {
      return dbGetTile(key);
    },

    getMetersPerDegLng,
    parseKmlGroundOverlay,

    toggleOverlayVisibility(id) {
      const it = overlays.get(id);
      if (!it) return false;
      const nextVis = (it.visible === false);
      it.visible = nextVis;
      localStorage.setItem('wm_layer_vis_' + it.id, nextVis ? 'true' : 'false');
      saveOverlay(it);

      if (it.isMultiTile) {
        if (nextVis) {
          if (it.layer && !map.hasLayer(it.layer)) it.layer.addTo(map);
        } else {
          if (it.layer && map.hasLayer(it.layer)) map.removeLayer(it.layer);
        }
      } else {
        renderOverlayLayer(it);
      }
      return nextVis;
    },

    

    deleteOverlay(id) {
      if (!overlays.has(id)) return;
      stopEtomestoExpand(id);
      if (etomestoHudOverlayId === id) {
        updateEtomestoExpandHud({ mode: 'hidden' });
      }
      const it = overlays.get(id);

      if (localStorage.getItem('wm_quick_swap_target') === 'kml:' + id) {
        localStorage.removeItem('wm_quick_swap_target');
        if (window.updateQuickSwapUI) window.updateQuickSwapUI();
      }

      // Полное удаление из карты и контрола слоёв Leaflet
      if (it.layer) {
        if (WM.layersControl) {
          WM.layersControl.removeLayer(it.layer);
        }
        if (map && map.hasLayer(it.layer)) {
          map.removeLayer(it.layer);
        }
      }

      if (it.markersGroup && map) map.removeLayer(it.markersGroup);
      if (it.nwSelectPin && map) map.removeLayer(it.nwSelectPin);

      const paneName = 'wm-ov-pane-' + id;
      if (map) {
        const pane = map.getPane(paneName);
        if (pane && pane.parentNode) {
          pane.parentNode.removeChild(pane);
          if (map._panes) delete map._panes[paneName];
        }
      }

      revokeOverlayObjectUrl(it);
      localStorage.removeItem('wm_layer_vis_' + id);
      overlays.delete(id);
      if (it.isTiledImage) {
        dbDeleteOverlayTiles(id);
      }
      dbDelete(id);
      removeOverlayOrderKey('ov:' + id);
      if (activeOverlayId === id) deselectOverlay();
      WM.ui.showToast('🗑️ Карта удалена');
    },

    exportData() {
      return [];
    },

    importData(items) {
      if (!Array.isArray(items)) return;
      this.clearAll();
      items.forEach(it => {
        if (!it || !it.id) return;
        if (it.isMultiTile) {
          overlays.set(it.id, it);
          saveOverlay(it);
          if (map) renderOverlayLayer(it);
          return;
        }
        if ((!it.blob && !it.dataUrl) || !it.center) return;
        it.center = L.latLng(it.center.lat, it.center.lng);
        it.aspectLocked = it.aspectLocked !== false;
        it.origAspect = it.origAspect || getOriginalAspect(it);
        it.visible = it.visible !== false;
        if (it.aspectLocked) {
          it.heightMeters = Math.max(20, Math.round(it.widthMeters / it.origAspect));
        }
        overlays.set(it.id, it);
        saveOverlay(it);
        if (map) renderOverlayLayer(it);
      });
    },

    clearAll() {
      overlays.forEach(it => {
        stopEtomestoExpand(it.id);
        if (it.layer) {
          if (WM.layersControl) WM.layersControl.removeLayer(it.layer);
          if (map && map.hasLayer(it.layer)) map.removeLayer(it.layer);
        }
        if (it.markersGroup && map) map.removeLayer(it.markersGroup);
        if (it.nwSelectPin && map) map.removeLayer(it.nwSelectPin);

        const paneName = 'wm-ov-pane-' + it.id;
        if (map) {
          const pane = map.getPane(paneName);
          if (pane && pane.parentNode) {
            pane.parentNode.removeChild(pane);
            if (map._panes) delete map._panes[paneName];
          }
        }
        revokeOverlayObjectUrl(it);
        localStorage.removeItem('wm_layer_vis_' + it.id);
      });

      overlays.clear();
      updateEtomestoExpandHud({ mode: 'hidden' });
      writeSavedOverlayOrder(readSavedOverlayOrder().filter(k => !k.startsWith('ov:')));
      syncOverlayZIndices();
      activeOverlayId = null;
      closeHud();

      if (db) {
        try {
          const tx = db.transaction(['overlays', 'overlay_tiles'], 'readwrite');
          tx.objectStore('overlays').clear();
          tx.objectStore('overlay_tiles').clear();
        } catch (e) {}
      }
    },

    getOverlayZIndex,
    syncZIndices: syncOverlayZIndices,
    registerOrderKeyTop: registerOverlayOrderKeyTop,
    removeOrderKey: removeOverlayOrderKey,
    getNormalizedOverlayOrder,

    parseEtomestoUrl,
    extractEtomestoSlug,
    buildEtomestoKmlUrl,
    fetchEtomestoKml,
    refreshDynamicEtomestoAt,
    refreshEtomestoOverlayAt,
    expandEtomestoOverlay,
    stopEtomestoExpand,
    toggleExpandEtomestoOverlay,
    getEtomestoMetaByLayer,
    isEtomestoExpanding,

    count: () => overlays.size + (WM.offlineArchives && WM.offlineArchives.getArchives ? WM.offlineArchives.getArchives().length : 0),
    isEditing: () => !!activeOverlayId,
    closeEditing: deselectOverlay,
    resetCurrent: () => resetOverlay()
  };
})();
