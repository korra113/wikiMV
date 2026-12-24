(function () {
  const WM = window.WM, C = WM.config, G = WM.geo;
  let map, renderer, hlRenderer, selRenderer; const shown = new Map(), hl = {};
  let editingObjectId = null;

  const EDITING_OLD_STYLE = {
    color: '#d946ef',
    weight: 4.5,
    opacity: 0.95,
    fillColor: '#d946ef',
    fillOpacity: 0.12,
    dashArray: '8, 6',
    interactive: false,
    smoothFactor: 0
  };

  // Расширенный Canvas-рендерер: не сбрасывает и не перерисовывает холст при мелких смещениях в пределах padding
  const StableCanvas = L.Canvas.extend({
    _update() {
      const m = this._map;
      if (!m || m._animatingZoom) return;

      const curZoom = m.getZoom();
      const curSize = m.getSize();
      const curOrigin = m.getPixelOrigin();

      if (
        this._bounds &&
        this._container &&
        this._zoom === curZoom &&
        this._lastMapSize && this._lastMapSize.equals(curSize) &&
        this._lastPixelOrigin && this._lastPixelOrigin.equals(curOrigin)
      ) {
        const vpMin = m.containerPointToLayerPoint([0, 0]);
        const vpMax = m.containerPointToLayerPoint(curSize);
        const b = this._bounds;
        if (
          vpMin.x >= b.min.x + 4 &&
          vpMin.y >= b.min.y + 4 &&
          vpMax.x <= b.max.x - 4 &&
          vpMax.y <= b.max.y - 4
        ) {
          return;
        }
      }

      if (this._redrawRequest) {
        L.Util.cancelAnimFrame(this._redrawRequest);
        this._redrawRequest = null;
      }
      this._redrawBounds = null;

      L.Canvas.prototype._update.call(this);
      this._lastMapSize = curSize.clone();
      this._lastPixelOrigin = curOrigin.clone();
    },

    onRemove(m) {
      this._bounds = null;
      this._lastMapSize = null;
      this._lastPixelOrigin = null;
      L.Canvas.prototype.onRemove.call(this, m);
    }
  });
  let activeTag = null; // { id, title }
  let isVectorVisible = true;
  let isZooming = false;
  let lastRenderedZoom = null;   // Хранит уровень зума последней отрисовки
  let zoomRenderTimer = null;    // Таймер троттлинга для защиты FPS

  const DEFAULT_STYLE = {
    color: '#f2ba5a',
    weight: 3.5,
    fillColor: '#fe8616',
    fillOpacity: 0.12,
    interactive: false,
    smoothFactor: 1.5
  };

  const TAG_HL_STYLE = {
    color: '#a855f7',
    weight: 3.5,
    fillColor: '#c084fc',
    fillOpacity: 0.45
  };

  const DEFAULT_HL = {
    hover: { color: '#fed50b', weight: 4, fillColor: '#fed50b', fillOpacity: 0.3, pane: 'wm-hl' },
    selected: { color: '#da541b', weight: 4, fillColor: '#da541b', fillOpacity: 0.28, pane: 'wm-sel' }
  };

  let STYLE = { ...DEFAULT_STYLE };
  let HL = {
    hover: { ...DEFAULT_HL.hover },
    selected: { ...DEFAULT_HL.selected }
  };

  // Пороговые значения площади в градусах² (~1 deg² ≈ 7-10 млрд м²)
  // SMALL_AREA_MAX ≈ до 25 000 м² (жилые дома, магазины, строения)
  // LARGE_AREA_MIN ≈ от 600 000 м² (крупные промзоны, парки, районы, города)
  const SMALL_AREA_MAX = 0.000005;
  const LARGE_AREA_MIN = 0.00012;

  let filters = {
    autoSize: true,         // По умолчанию ВКЛЮЧЕНО
    hideBuildings: false,
    hideRegions: false,
    hideDeleted: false,
    hideSmallDensity: true,
    hideSmall: false,
    hideMedium: false,
    hideLarge: false        // По умолчанию ВЫКЛЮЧЕНО
  };

  function loadStoredFilters() {
    try {
      if (WM.api && WM.api.store) {
        filters.autoSize = WM.api.store.get('wm_filter_auto_size') !== 'false';
        filters.hideBuildings = WM.api.store.get('wm_filter_hide_buildings') === 'true';
        filters.hideRegions = WM.api.store.get('wm_filter_hide_regions') === 'true';
        filters.hideDeleted = WM.api.store.get('wm_filter_hide_deleted') === 'true';
        filters.hideSmallDensity = WM.api.store.get('wm_filter_hide_small_density') !== 'false';
        filters.hideSmall = WM.api.store.get('wm_filter_hide_small') === 'true';
        filters.hideMedium = WM.api.store.get('wm_filter_hide_medium') === 'true';
        filters.hideLarge = WM.api.store.get('wm_filter_hide_large') === 'true';
      }
    } catch (e) {}
  }

  function getObjectSizeCategory(o) {
    if (!o) return 'small';
    if (o.is_region) return 'large';
    const area = o.area || 0;
    if (area < SMALL_AREA_MAX) return 'small';
    if (area >= LARGE_AREA_MIN) return 'large';
    return 'medium';
  }

  // Адаптивная фильтрация по размеру и текущему масштабу экрана
  function isAllowedByAutoSize(o, zoom, mapSize, density, optDegPerPx, optCosLat) {
    const area = o.area || 0;
    const isRegion = !!o.is_region;
    const z = Math.round(zoom);

    // Оценка плотности объектов на экране
    const isHighDensity = density > 180;
    const isExtremeDensity = density > 380;

    // -------------------------------------------------------------------------
    // 1. ПРОВЕРКА СВЕРХУ: Скрытие фоновых супергигантов при сильном приближении (z >= 16)
    // Чтобы огромный район или промзона не перекрывали обзор мелких домов внутри.
    // На зумах 14-15 НЕ скрываем, чтобы можно было кликнуть любой парк/квартал.
    // -------------------------------------------------------------------------
    if (z >= 16 && (area >= 0.00015 || isRegion)) {
      const curMapSize = mapSize || (map ? map.getSize() : { x: 400, y: 700 });
      const degPerPx = optDegPerPx || (360 / (256 * 2 ** zoom));
      const cosLat = optCosLat || Math.cos((map ? map.getCenter().lat : ((o.bbox.s + o.bbox.n) / 2)) * Math.PI / 180) || 1;

      const wpx = (o.bbox.e - o.bbox.w) / degPerPx;
      const hpx = (o.bbox.n - o.bbox.s) / cosLat / degPerPx;

      // Отсекаем только если объект больше всего экрана более чем в 1.1-1.4 раза
      const maxRatio = z >= 18 ? 1.1 : 1.4;
      if (wpx > curMapSize.x * maxRatio && hpx > curMapSize.y * maxRatio) {
        return false;
      }
    }

    // -------------------------------------------------------------------------
    // 2. ЗУМ 14 И КРУПНЕЕ (14, 15, 16, 17, 18, 19, 20):
    // НЕ УДАЛЯЕТСЯ ВООБЩЕ НИЧЕГО — видны все ларьки, памятники, гаражи и входы
    // -------------------------------------------------------------------------
    if (z >= 14) {
      return true;
    }

    // Административные регионы и границы сохраняем всегда
    if (isRegion) {
      return true;
    }

    // -------------------------------------------------------------------------
    // 3. ПЕРЕХОДНАЯ ЗОНА (МАСШТАБЫ 13 — 9)
    // -------------------------------------------------------------------------

    // Зум 13: убираем только самую микро-мелочь (< 400 м²: памятники, будки, ларьки).
    // Все жилые дома, гаражные кооперативы и склады остаются.
    if (z === 13) {
      let minArea = 0.00000006; // ~400 м²
      if (isExtremeDensity) minArea = 0.00000035; // плотный мегаполис: ~2 500 м² (крупные дома/ТЦ)
      else if (isHighDensity) minArea = 0.00000015; // плотная застройка: ~1 000 м²
      return area >= minArea;
    }

    // Зум 12: чуть крупнее мелочи (хрущевки, школы, детсады, ТЦ, кварталы остаются).
    if (z === 12) {
      let minArea = 0.00000035; // ~2 500 м²
      if (isExtremeDensity) minArea = 0.000002; // мегаполис: ~14 000 м²
      else if (isHighDensity) minArea = 0.0000009; // ~6 000 м²
      return area >= minArea;
    }

    // Зум 11: ещё крупнее (кварталы, больничные городки, промплощадки, парки).
    if (z === 11) {
      let minArea = 0.0000025; // ~18 000 м²
      if (isExtremeDensity) minArea = 0.000015; // мегаполис: ~100 000 м²
      else if (isHighDensity) minArea = 0.000006; // ~40 000 м²
      return area >= minArea;
    }

    // Зум 10: районный масштаб (микрорайоны, крупные заводы, большие парки, посёлки).
    if (z === 10) {
      let minArea = 0.00002; // ~140 000 м² (~14 га)
      if (isExtremeDensity) minArea = 0.00009; // ~600 000 м²
      else if (isHighDensity) minArea = 0.000045; // ~300 000 м²
      return area >= minArea;
    }

    // Зум 9: городской масштаб (крупные промзоны, лесопарки, городские районы).
    if (z === 9) {
      let minArea = 0.00009; // ~600 000 м² (~60 га)
      if (isExtremeDensity) minArea = 0.00035; // ~2.5 км²
      else if (isHighDensity) minArea = 0.00018; // ~1.2 км²
      return area >= minArea;
    }

    // -------------------------------------------------------------------------
    // 4. МАСШТАБЫ 8 И МЕЛЬЧЕ: АГРЕССИВНОЕ ОТСЕЧЕНИЕ
    // Остаются только гигантские объекты (города, озера, водохранилища, заповедники)
    // -------------------------------------------------------------------------

    // Зум 8:
    if (z === 8) {
      let minArea = 0.00045; // ~3 км²
      if (isExtremeDensity) minArea = 0.0018; // ~12 км²
      else if (isHighDensity) minArea = 0.0009; // ~6 км²
      return area >= minArea;
    }

    // Зум 7:
    if (z === 7) {
      let minArea = 0.002; // ~14 км²
      if (isHighDensity) minArea = 0.0045; // ~30 км²
      return area >= minArea;
    }

    // Зум 6 и мельче (обзор всей страны/континента):
    let minArea = 0.007; // ~50+ км²
    if (isHighDensity) minArea = 0.015;
    return area >= minArea;
  }

  function isObjectAllowed(o, optZoom, optMapSize, optDensity, optDegPerPx, optCosLat) {
    if (!o) return false;
    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) return false;

    // ЕСЛИ основной слой полигонов выключен, но выбран тег:
    // пропускаем ИСКЛЮЧИТЕЛЬНО объекты с этим тегом, игнорируя фильтры размеров
    if (!isVectorVisible && activeTag) {
      return objectMatchesTag(o, activeTag);
    }

    if (filters.hideBuildings && o.is_building) return false;
    if (filters.hideRegions && o.is_region) return false;
    if (filters.hideDeleted && o.is_deleted) return false;

    const zoom = (optZoom !== undefined) ? optZoom : (map ? map.getZoom() : 15);
    const mapSize = optMapSize || (map ? map.getSize() : { x: 400, y: 700 });
    const density = (optDensity !== undefined) ? optDensity : (shown ? shown.size : 0);

    // В авто-режиме размеры балансируются автоматически
    if (filters.autoSize) {
      return isAllowedByAutoSize(o, zoom, mapSize, density, optDegPerPx, optCosLat);
    }

    // Ручной режим фильтрации
    const size = getObjectSizeCategory(o);
    if (filters.hideSmall && size === 'small') return false;
    if (filters.hideMedium && size === 'medium') return false;
    if (filters.hideLarge && size === 'large') return false;

    if (filters.hideSmallDensity && density > 260 && zoom <= 14 && size === 'small') {
      return false;
    }

    return true;
  }

  function loadStoredStyle() {
    try {
      const s = JSON.parse(WM.api.store.get('wm_style_vector') || '{}');
      if (s.color) STYLE.color = s.color;
      if (s.weight != null) STYLE.weight = +s.weight;
      if (s.fillColor) STYLE.fillColor = s.fillColor;
      if (s.fillOpacity != null) STYLE.fillOpacity = +s.fillOpacity;
      if (s.hoverColor) { HL.hover.color = s.hoverColor; HL.hover.fillColor = s.hoverColor; }
      if (s.selectedColor) { HL.selected.color = s.selectedColor; HL.selected.fillColor = s.selectedColor; }
    } catch (e) {}
  }

  const desatCache = new Map();

  function desaturateColor(hex, factor = 0.4) {
    if (!hex || typeof hex !== 'string') return hex;
    const cacheKey = `${hex}_${factor}`;
    if (desatCache.has(cacheKey)) return desatCache.get(cacheKey);

    let c = hex.trim().replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    if (c.length !== 6) return hex;
    const num = parseInt(c, 16);
    let r = ((num >> 16) & 255) / 255;
    let g = ((num >> 8) & 255) / 255;
    let b = (num & 255) / 255;

    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;

    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
        case g: h = ((b - r) / d + 2) / 6; break;
        case b: h = ((r - g) / d + 4) / 6; break;
      }
    }

    s = Math.max(0, Math.min(1, s * factor));

    function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    }

    let rOut, gOut, bOut;
    if (s === 0) {
      rOut = gOut = bOut = l;
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      rOut = hue2rgb(p, q, h + 1/3);
      gOut = hue2rgb(p, q, h);
      bOut = hue2rgb(p, q, h - 1/3);
    }

    const toHex = x => Math.round(x * 255).toString(16).padStart(2, '0');
    const res = `#${toHex(rOut)}${toHex(gOut)}${toHex(bOut)}`;
    if (desatCache.size > 200) desatCache.clear();
    desatCache.set(cacheKey, res);
    return res;
  }

  function objectMatchesTag(o, tag) {
    if (!o || !tag || !Array.isArray(o.tags)) return false;
    return o.tags.some(t => {
      if (tag.id && t.id && String(tag.id) === String(t.id)) return true;
      const tTitle = t.title || t.name;
      if (tag.title && tTitle && tTitle.toLowerCase() === tag.title.toLowerCase()) return true;
      return false;
    });
  }

  function computeStyleForObject(o, mapSize, degPerPx, cosLat, optZoom) {
    const isTagMatched = activeTag && objectMatchesTag(o, activeTag);
    const z = (optZoom !== undefined) ? optZoom : (map ? map.getZoom() : 15);
    const smoothFactor = (z >= 18) ? 0 : 1.5;

    if (editingObjectId && o.id === editingObjectId) {
      return {
        color: '#d946ef',
        weight: 0,
        opacity: 0,
        fillColor: '#d946ef',
        fillOpacity: 0,
        interactive: false,
        smoothFactor: 0,
        _k: 'editing_hidden'
      };
    }

    if (isTagMatched) {
      return { ...TAG_HL_STYLE, interactive: false, smoothFactor, _k: 'tag' };
    }

    const wpx = (o.bbox.e - o.bbox.w) / degPerPx;
    const hpx = (o.bbox.n - o.bbox.s) / cosLat / degPerPx;
    const maxRatio = Math.max(wpx / mapSize.x, hpx / mapSize.y);
    const sizeCat = getObjectSizeCategory(o);

    let opacityFactor = 1.0;
    if (maxRatio > 1.2 || o.is_region || sizeCat === 'large') {
      opacityFactor = 0.15;
    } else if (maxRatio > 0.6) {
      opacityFactor = 0.35;
    } else if (maxRatio > 0.3) {
      opacityFactor = 0.65;
    }

    const isVisited = !!o.isVisited;
    const visitedFactor = isVisited ? 0.85 : 1.0;

    if (o.customColor) {
      const baseOpacity = 0.35;
      const fillOpacity = Math.round(baseOpacity * opacityFactor * visitedFactor * 1000) / 1000;

      return {
        color: o.customColor,
        weight: Math.max(2, STYLE.weight),
        fillColor: o.customColor,
        fillOpacity,
        interactive: false,
        smoothFactor,
        _k: `c_${o.customColor}_${fillOpacity}_${smoothFactor}`
      };
    }

    const baseColor = isVisited ? desaturateColor(STYLE.color, 0.55) : STYLE.color;
    const baseFillColor = isVisited ? desaturateColor(STYLE.fillColor, 0.4) : STYLE.fillColor;
    const baseWeight = isVisited ? Math.max(1, STYLE.weight * 0.9) : STYLE.weight;

    const fillOpacity = Math.round(STYLE.fillOpacity * opacityFactor * visitedFactor * 1000) / 1000;
    const styleKey = `s_${isVisited}_${baseColor}_${baseFillColor}_${baseWeight}_${fillOpacity}_${smoothFactor}`;

    return {
      color: baseColor,
      weight: baseWeight,
      fillColor: baseFillColor,
      fillOpacity,
      interactive: false,
      smoothFactor,
      _k: styleKey
    };
  }

  function setHl(kind, obj) {
    if (kind === 'hover' && obj && editingObjectId && obj.id === editingObjectId) {
      obj = null;
    }
    const h = hl[kind] || (hl[kind] = { poly: null, id: null });
    const targetRenderer = kind === 'selected' ? selRenderer : hlRenderer;

    if (!obj) { 
      if (h.poly) { map.removeLayer(h.poly); h.poly = null; h.id = null; h.ptsVer = 0; } 
      return; 
    }
    const isHiddenSelectedForEdit = (kind === 'selected' && editingObjectId && obj.id === editingObjectId);
    const styleToUse = isHiddenSelectedForEdit
      ? { ...HL[kind], opacity: 0, fillOpacity: 0 }
      : HL[kind];

    const curPtsVer = obj._ptsVer || 0;
    if (h.id === obj.id && h.poly) {
      h.poly.setStyle(styleToUse);
      if (h.ptsVer !== curPtsVer) {
        h.ptsVer = curPtsVer;
        h.poly.setLatLngs(obj.pts);
      }
      return;
    }

    if (h.poly) {
      h.poly.setLatLngs(obj.pts);
      h.poly.setStyle(styleToUse);
    } else {
      h.poly = L.polygon(obj.pts, { 
        ...styleToUse, 
        renderer: targetRenderer, 
        interactive: false 
      }).addTo(map);
    }
    
    h.id = obj.id;
    h.ptsVer = curPtsVer;
  }

  WM.view = {
    init(m) {
      map = m;
      loadStoredStyle();
      loadStoredFilters();

      const basePane = map.createPane('wm-base');
      basePane.style.zIndex = 420;
      basePane.style.pointerEvents = 'none';
      basePane.style.willChange = 'transform';

      const hlPane = map.createPane('wm-hl');
      hlPane.style.zIndex = 450;
      hlPane.style.pointerEvents = 'none';
      hlPane.style.willChange = 'transform';

      const selPane = map.createPane('wm-sel');
      selPane.style.zIndex = 460;
      selPane.style.pointerEvents = 'none';
      selPane.style.willChange = 'transform';

      map.on('zoomstart', () => { 
        isZooming = true;
      });

      map.on('zoomend', () => { 
        isZooming = false;
        if (zoomRenderTimer) {
          clearTimeout(zoomRenderTimer);
          zoomRenderTimer = null;
        }
        // Финальная чистая отрисовка после отрыва пальца
        WM.view.render();
      });

      map.on('moveend', () => {
        if (!isZooming) {
          WM.view.render();
        }
      });

      renderer = new StableCanvas({ pane: 'wm-base', padding: 0.35 }).addTo(map);
      hlRenderer = new StableCanvas({ pane: 'wm-hl', padding: 0.1 }).addTo(map);
      selRenderer = new StableCanvas({ pane: 'wm-sel', padding: 0.1 }).addTo(map);
    },

   render(forceDuringZoom = false) {
      if (!map) return;
      
      // Блокируем микро-кадры зума, но ПРОПУСКАЕМ рендер, 
      // если сработал наш упреждающий триггер смены уровня (forceDuringZoom = true)
      if (isZooming && !forceDuringZoom) return;

      // Запоминаем текущий округлённый зум
      lastRenderedZoom = Math.round(map.getZoom());

      if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) {

        if (shown.size > 0) {
          for (const [id, s] of shown) {
            map.removeLayer(s.poly);
          }
          shown.clear();
        }
        if (hl.hover && hl.hover.poly) { map.removeLayer(hl.hover.poly); hl.hover.poly = null; hl.hover.id = null; }
        if (hl.selected && hl.selected.poly) { map.removeLayer(hl.selected.poly); hl.selected.poly = null; hl.selected.id = null; }
        return;
      }

      // Если выключен и слой полигонов, и нет активного тега — очищаем холст и выходим
      if (!isVectorVisible && !activeTag) {
        if (shown.size > 0) {
          for (const [id, s] of shown) {
            map.removeLayer(s.poly);
          }
          shown.clear();
        }
        if (hl.hover && hl.hover.poly) { map.removeLayer(hl.hover.poly); hl.hover.poly = null; hl.hover.id = null; }
        if (hl.selected && hl.selected.poly) { map.removeLayer(hl.selected.poly); hl.selected.poly = null; hl.selected.id = null; }
        return;
      }

      const zoom = map.getZoom();
      const degPerPx = 360 / (256 * 2 ** zoom);
      const padRatio = zoom >= 17 ? 0.18 : (C.VIEW_PAD || 0.25);
      const b = map.getBounds().pad(padRatio);
      const kb = map.getBounds().pad(padRatio + 0.25);
      const vw = b.getWest(), vs = b.getSouth(), ve = b.getEast(), vn = b.getNorth();
      const kw = kb.getWest(), ks = kb.getSouth(), ke = kb.getEast(), kn = kb.getNorth();
      const cosLat = Math.cos(map.getCenter().lat * Math.PI / 180) || 1;
      const mapSize = map.getSize();

      let vis = [];
      let tagMatchCount = 0;
      const candidates = WM.cache.queryBBox 
        ? WM.cache.queryBBox({ w: vw, s: vs, e: ve, n: vn }) 
        : WM.cache.objects.values();

      const density = candidates.length || 0;

      for (let i = 0; i < candidates.length; i++) {
        const o = candidates[i];
        const isTagMatched = activeTag && objectMatchesTag(o, activeTag);

        // Если векторный слой отключен — отбираем ТОЛЬКО объекты с выбранным тегом
        if (!isVectorVisible && !isTagMatched) continue;

        // Обычные объекты проверяем через фильтры (а совпавшие по тегу всегда отображаем)
        if (!isTagMatched && !isObjectAllowed(o, zoom, mapSize, density, degPerPx, cosLat)) continue;

        const ob = o.bbox;
        if (ob.w > ve || ob.e < vw || ob.s > vn || ob.n < vs) continue;

        const wpx = (ob.e - ob.w) / degPerPx;
        const hpx = (ob.n - ob.s) / cosLat / degPerPx;

        if (zoom >= 17 && !isTagMatched && (wpx > mapSize.x * 1.5 || hpx > mapSize.y * 1.5)) {
          continue;
        }

        const maxPx = wpx > hpx ? wpx : hpx;
        const minPxLimit = isTagMatched ? 1 : (zoom >= 16 ? 1 : (zoom >= 14 ? 2 : (C.MIN_PX || 5)));
        if (maxPx >= minPxLimit) {
          vis.push(o);
          if (isTagMatched) tagMatchCount++;
        }
      }

      const maxRendered = zoom >= 19 ? 120 : (zoom >= 17 ? 250 : (C.MAX_RENDERED || 1200));
      if (vis.length > maxRendered) {
        if (activeTag) {
          vis.sort((a, b) => {
            const am = objectMatchesTag(a, activeTag) ? 1 : 0;
            const bm = objectMatchesTag(b, activeTag) ? 1 : 0;
            if (am !== bm) return bm - am;
            return (b.area || 0) - (a.area || 0);
          });
        } else {
          vis.sort((a, b) => (b.area || 0) - (a.area || 0));
        }
        vis = vis.slice(0, maxRendered);
        if (activeTag) {
          tagMatchCount = 0;
          for (let i = 0; i < vis.length; i++) {
            if (objectMatchesTag(vis[i], activeTag)) tagMatchCount++;
          }
        }
      }

      const keep = new Set();
      for (let i = 0; i < vis.length; i++) {
        keep.add(vis[i].id);
      }

      if (keep.size < maxRendered) {
        for (const [id, s] of shown) {
          if (keep.has(id)) continue;
          const o = s.obj;
          const isTagMatched = activeTag && objectMatchesTag(o, activeTag);
          if (!isVectorVisible && !isTagMatched) continue;
          if (!isTagMatched && !isObjectAllowed(o, zoom, mapSize, density, degPerPx, cosLat)) continue;
          const ob = o.bbox;
          if (ob.w > ke || ob.e < kw || ob.s > kn || ob.n < ks) continue;
          keep.add(id);
          if (keep.size >= maxRendered) break;
        }
      }

      for (const [id, s] of shown) {
        if (!keep.has(id)) { 
          map.removeLayer(s.poly); 
          shown.delete(id); 
        }
      }

      for (let i = 0; i < vis.length; i++) {
        const o = vis[i];
        const style = computeStyleForObject(o, mapSize, degPerPx, cosLat, zoom);
        const existing = shown.get(o.id);

        const curPtsVer = o._ptsVer || 0;
        if (!existing) {
          shown.set(o.id, { 
            obj: o, 
            styleKey: style._k,
            ptsVer: curPtsVer,
            poly: L.polygon(o.pts, { ...style, renderer }).addTo(map) 
          });
        } else {
          if (existing.ptsVer !== curPtsVer) {
            existing.obj = o;
            existing.ptsVer = curPtsVer;
            existing.poly.setLatLngs(o.pts);
          }
          if (existing.styleKey !== style._k) {
            const prevStyleKey = existing.styleKey;
            existing.styleKey = style._k;
            existing.poly.setStyle(style);
            if (style._k === 'tag' && prevStyleKey !== 'tag') {
              existing.poly.bringToFront();
            }
          }
        }
      }

      // Всегда обновляем верхнюю плашку с числом найденных объектов
      if (activeTag && WM.ui && WM.ui.updateTagFilterHUD) {
        WM.ui.updateTagFilterHUD(activeTag, tagMatchCount);
      }
    },


    setVisible(visible) {
      isVectorVisible = !!visible;
      if (!isVectorVisible && !activeTag) {
        for (const [id, s] of shown) {
          map.removeLayer(s.poly);
        }
        shown.clear();
        if (hl.hover && hl.hover.poly) { map.removeLayer(hl.hover.poly); hl.hover.poly = null; hl.hover.id = null; }
        if (hl.selected && hl.selected.poly) { map.removeLayer(hl.selected.poly); hl.selected.poly = null; hl.selected.id = null; }
      } else {
        this.render();
      }
      if (window.refreshAppStatus) window.refreshAppStatus();
    },
    isVisible() { return isVectorVisible; },

    toggleTagFilter(tag) {
      if (WM.loader && WM.loader.resetTagBbox) WM.loader.resetTagBbox();
      if (activeTag && (activeTag.title === tag.title || (activeTag.id && activeTag.id === tag.id))) {
        activeTag = null;
        if (WM.ui && WM.ui.updateTagFilterHUD) WM.ui.updateTagFilterHUD(null);
      } else {
        activeTag = tag;
        // Сразу отображаем верхнюю динамическую плашку тега
        if (WM.ui && WM.ui.updateTagFilterHUD) WM.ui.updateTagFilterHUD(activeTag, 0);
        if (WM.loader && WM.loader.fetchCategoryInBounds) {
          WM.loader.fetchCategoryInBounds(tag);
        }
      }
      this.render();
    },

    clearTagFilter() {
      activeTag = null;
      if (WM.loader && WM.loader.resetTagBbox) WM.loader.resetTagBbox();
      if (WM.ui && WM.ui.updateTagFilterHUD) WM.ui.updateTagFilterHUD(null);
      this.render();
    },
    getActiveTag() { return activeTag; },

    matchesTag: objectMatchesTag,
    shownObjects() { return [...shown.values()].map(s => s.obj); },
    count() { return shown.size; },

    setHover: o => setHl('hover', o),
    setSelected: o => setHl('selected', o),
    setEditingObject(id, fallbackPts = null) {
      const nextId = (id != null && Number(id) > 0) ? Number(id) : null;
      editingObjectId = nextId;
      if (!map) return;

      if (!editingObjectId) {
        if (hl.editing && hl.editing.poly) {
          map.removeLayer(hl.editing.poly);
          hl.editing.poly = null;
          hl.editing.id = null;
        }
        if (hl.selected && hl.selected.poly) {
          hl.selected.poly.setStyle(HL.selected);
        }
        this.render();
        return;
      }

      const cachedObj = WM.cache && WM.cache.objects ? WM.cache.objects.get(editingObjectId) : null;
      let pts = (cachedObj && Array.isArray(cachedObj.pts) && cachedObj.pts.length >= 3)
        ? cachedObj.pts
        : null;
      if (!pts && Array.isArray(fallbackPts) && fallbackPts.length >= 3) {
        pts = fallbackPts.map(p => Array.isArray(p)
          ? [Number(p[0]), Number(p[1])]
          : [Number(p.lat), Number(p.lng !== undefined ? p.lng : p.lon)]);
      }

      if (hl.selected && hl.selected.poly && hl.selected.id === editingObjectId) {
        hl.selected.poly.setStyle({ ...HL.selected, opacity: 0, fillOpacity: 0 });
      }
      if (hl.hover && hl.hover.id === editingObjectId) {
        setHl('hover', null);
      }

      if (pts) {
        const h = hl.editing || (hl.editing = { poly: null, id: null });
        if (h.poly) {
          h.poly.setLatLngs(pts);
          h.poly.setStyle(EDITING_OLD_STYLE);
        } else {
          h.poly = L.polygon(pts, {
            ...EDITING_OLD_STYLE,
            pane: 'wm-sel',
            renderer: selRenderer,
            interactive: false
          }).addTo(map);
        }
        h.id = editingObjectId;
      }

      this.render();
    },
    getEditingObjectId: () => editingObjectId,
    refreshObjectGeometry(id) {
      const numId = (WM.cache && WM.cache.normId) ? WM.cache.normId(id) : Number(id);
      const o = WM.cache && WM.cache.objects ? WM.cache.objects.get(numId) : null;
      if (!o || !map) return;
      const curPtsVer = o._ptsVer || 0;
      const s = shown.get(numId);
      if (s) {
        s.obj = o;
        s.ptsVer = curPtsVer;
        s.poly.setLatLngs(o.pts);
      }
      ['hover', 'selected'].forEach(kind => {
        const h = hl[kind];
        if (h && h.id === numId && h.poly) {
          h.ptsVer = curPtsVer;
          h.poly.setLatLngs(o.pts);
        }
      });
      this.updateObjectStyle(numId);
      this.render();
    },
    updateObjectStyle(id) {
      const numId = (WM.cache && WM.cache.normId) ? WM.cache.normId(id) : id;
      const liveObj = WM.cache && WM.cache.objects ? WM.cache.objects.get(numId) : null;
      const s = shown.get(numId);
      if (s && map) {
        if (liveObj) s.obj = liveObj;
        const degPerPx = 360 / (256 * 2 ** map.getZoom());
        const cosLat = Math.cos(map.getCenter().lat * Math.PI / 180) || 1;
        const style = computeStyleForObject(s.obj, map.getSize(), degPerPx, cosLat);
        if (s.styleKey !== style._k) {
          s.styleKey = style._k;
          s.poly.setStyle(style);
        }
      }
      if (activeTag && map) {
        this.render();
      }
    },
    applyVectorStyle(cfg) {
      desatCache.clear();
      if (cfg.color) STYLE.color = cfg.color;
      if (cfg.weight != null) STYLE.weight = +cfg.weight;
      if (cfg.fillColor) STYLE.fillColor = cfg.fillColor;
      if (cfg.fillOpacity != null) STYLE.fillOpacity = +cfg.fillOpacity;
      if (cfg.hoverColor) {
        HL.hover.color = cfg.hoverColor;
        HL.hover.fillColor = cfg.hoverColor;
        if (hl.hover && hl.hover.poly) hl.hover.poly.setStyle(HL.hover);
      }
      if (cfg.selectedColor) {
        HL.selected.color = cfg.selectedColor;
        HL.selected.fillColor = cfg.selectedColor;
        if (hl.selected && hl.selected.poly) hl.selected.poly.setStyle(HL.selected);
      }
      this.render();
    },
    getVectorStyle() { return { ...STYLE, hoverColor: HL.hover.color, selectedColor: HL.selected.color }; },
    getDefaultVectorStyle() { return { ...DEFAULT_STYLE, hoverColor: DEFAULT_HL.hover.color, selectedColor: DEFAULT_HL.selected.color }; },
    
    isObjectAllowed,
    getObjectSizeCategory,
    setFilters(f) {
      if (f.autoSize !== undefined) {
        filters.autoSize = !!f.autoSize;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_auto_size', filters.autoSize ? 'true' : 'false');
      }
      if (f.hideBuildings !== undefined) {
        filters.hideBuildings = !!f.hideBuildings;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_buildings', filters.hideBuildings ? 'true' : 'false');
      }
      if (f.hideRegions !== undefined) {
        filters.hideRegions = !!f.hideRegions;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_regions', filters.hideRegions ? 'true' : 'false');
      }
      if (f.hideDeleted !== undefined) {
        filters.hideDeleted = !!f.hideDeleted;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_deleted', filters.hideDeleted ? 'true' : 'false');
      }
      if (f.hideSmallDensity !== undefined) {
        filters.hideSmallDensity = !!f.hideSmallDensity;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_small_density', filters.hideSmallDensity ? 'true' : 'false');
      }
      if (f.hideSmall !== undefined) {
        filters.hideSmall = !!f.hideSmall;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_small', filters.hideSmall ? 'true' : 'false');
      }
      if (f.hideMedium !== undefined) {
        filters.hideMedium = !!f.hideMedium;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_medium', filters.hideMedium ? 'true' : 'false');
      }
      if (f.hideLarge !== undefined) {
        filters.hideLarge = !!f.hideLarge;
        if (WM.api && WM.api.store) WM.api.store.set('wm_filter_hide_large', filters.hideLarge ? 'true' : 'false');
      }

      if (hl.hover && hl.hover.id) {
        const ho = WM.cache && WM.cache.objects.get(hl.hover.id);
        if (ho && !isObjectAllowed(ho)) setHl('hover', null);
      }
      if (hl.selected && hl.selected.id) {
        const so = WM.cache && WM.cache.objects.get(hl.selected.id);
        if (so && !isObjectAllowed(so)) setHl('selected', null);
      }

      this.render();
    },
    getFilters() {
      return { ...filters };
    }
  };
})();