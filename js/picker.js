(function () {
  const WM = window.WM, C = WM.config, G = WM.geo;
  let map, mode = 'cross', raf = 0, hoverObj = null, hoverAlts = [];
  let isFetchingPoint = false;

  let holdTimer = null;
  let touchPreviewTimer = null;
  let lastAnchorPix = null;
  let lastAnchorLatLng = null;

  let lastTouchTime = 0;
  let suppressClickUntil = 0;

  const DOUBLE_TAP_MAX_DELAY_MS = 320;
  const DOUBLE_TAP_MAX_DIST_PX = 36;
  const ZOOM_SENSITIVITY = 120;

  let pendingTapTimer = null;
  let lastTapTime = 0;
  let lastTapPt = null;

  let isDoubleTapDragging = false;
  let hasMovedZoom = false;
  let doubleTapAnchorPt = null;
  let doubleTapAnchorLatLng = null;
  let doubleTapStartZoom = 0;
  let currentZoom = 0;
  let currentCenter = null;
  let animFrameId = 0;

  let hoverDetailTimer = null;
  let hoverDetailTargetId = null;

  let touchStartPos = null;
  let touchMoved = false;

  function getMapTouches(touchList) {
    if (WM.polygons && WM.polygons.filterMapTouches) {
      return WM.polygons.filterMapTouches(touchList);
    }
    return touchList;
  }

  function isInteractiveMarker(target) {
    if (target && target.closest) {
      if (target.closest('.wm-inat-pin-anchor, .wm-inat-bubble, .wm-inat-div-icon, .wm-inat-pin-compact')) {
        const inatMode = (WM.inat && WM.inat.getSelectMode) ? WM.inat.getSelectMode() : 'crosshair';
        if (inatMode === 'click' || inatMode === 'both') return true;
        // В режиме перекрестия касания передаются в обработчик перекрестия
        return false;
      }
      return !!target.closest(
        '.wm-viewshed-observer-pin, .wm-viewshed-div-icon, ' +
        '.wm-ruler-vertex-icon, .wm-ruler-vertex-wrap, .wm-ruler-midpoint-icon, ' +
        '.wm-ruler-track-badge, .wm-custom-marker-icon, ' +
        '.wm-foreign-div-icon, .wm-foreign-pin-anchor, .wm-foreign-badge, ' +
        '.leaflet-popup, .leaflet-control, ' +
        '.inat-geomodel-hud, .modal-overlay, ' +
        '.wm-plg-panel, .wm-plg-pick-hud, ' +
        '.wm-qm-marker, .quick-measure-hud, .wm-sh-marker, .shadow-height-hud, ' +
        '.mc-hud, .wm-mc-handle-icon, .wm-mc-center-pin, .wm-mc-radius-handle, .wm-mc-center-lbl, ' +
        '.wm-poly-hud, .wm-poly-card, .wm-poly-vertex-icon, .wm-poly-midpoint-icon, .wm-poly-label-pill, ' +
        '.wm-gc-pin-anchor, .wm-gc-bubble, .wm-gc-div-icon, ' +
        '.wm-overlay-handle-wrap, .wm-overlay-handle-dot, .wm-overlay-frame-poly, ' +
        '.wm-overlay-select-pin-wrap, .wm-overlay-select-pin, ' +
        '.wm-gps-badge-wrap, .wm-gps-dist-badge, ' +
        '.wm-nspd-overlay, .wm-nspd-quickbar, .wm-nspd-leaflet-ctrl, .wm-nspd-drawbar, .wm-nspd-draw-vertex, .wm-nspd-draw-mid, ' +
        '.inat-geomodel-hud, .modal-overlay'
      );
    }
    return false;
  }
  function hitTestUserPolygons(latlng, strictScreenFit = false) {
    if (!WM.polygons || !WM.polygons.isClickable || !WM.polygons.isClickable()) return [];
    if (WM.polygons.isToolOpen && WM.polygons.isToolOpen()) return [];
    return WM.polygons.hitTest ? WM.polygons.hitTest(latlng, { strictScreenFit }) : [];
  }
  function isScaleAppropriate(o, zoom, mapSize, strictScreenFit = false) {
    const p1 = map.project([o.bbox.n, o.bbox.w], zoom);
    const p2 = map.project([o.bbox.s, o.bbox.e], zoom);
    const wPx = Math.abs(p2.x - p1.x);
    const hPx = Math.abs(p2.y - p1.y);

    if (Math.max(wPx, hPx) < (C.PICKER_MIN_PX || 10)) return false;

    if (strictScreenFit) {
      const maxW = mapSize.x * (C.PICKER_MAX_SCREEN_RATIO || 1.15);
      const maxH = mapSize.y * (C.PICKER_MAX_SCREEN_RATIO || 1.15);
      if (wPx > maxW || hPx > maxH) return false;
    } else {
      if (wPx > mapSize.x * 2.2 && hPx > mapSize.y * 2.2) return false;
    }

    return true;
  }

  function hitTest(latlng, options = {}) {
    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) return [];
    const { strictScreenFit = false } = options;
    const zoom = map.getZoom();
    const tolDeg = C.HIT_TOLERANCE_PX * 360 / (256 * 2 ** zoom);
    const mapSize = map.getSize();

    const inside = [], near = [];

    // Быстрый BBox с допуском
    const minLng = latlng.lng - tolDeg;
    const maxLng = latlng.lng + tolDeg;
    const minLat = latlng.lat - tolDeg;
    const maxLat = latlng.lat + tolDeg;

    // БЫЛО: const pool = WM.cache ? WM.cache.objects.values() : [];
    // СТАЛО: берем только объекты вокруг курсора/точки через Spatial Grid!
    const pool = WM.cache && WM.cache.queryBBox 
      ? WM.cache.queryBBox({ w: minLng, e: maxLng, s: minLat, n: maxLat })
      : (WM.cache ? WM.cache.objects.values() : []);

    let p = null, proj = null;

    for (const o of pool) {
      if (WM.view && WM.view.isObjectAllowed && !WM.view.isObjectAllowed(o)) continue;

      const b = o.bbox;
      if (b.w > maxLng || b.e < minLng || b.s > maxLat || b.n < minLat) continue;
      if (!isScaleAppropriate(o, zoom, mapSize, strictScreenFit)) continue;

      if (G.pointInPoly(latlng.lat, latlng.lng, o.pts)) {
        inside.push(o);
      } else if (!strictScreenFit) {
        if (!p) {
          p = map.project(latlng, zoom);
          proj = c => map.project(c, zoom);
        }
        const d = G.distToEdge(p, o.pts, proj);
        if (d <= C.HIT_TOLERANCE_PX) near.push({ o, d });
      }
    }

    inside.sort((a, b) => (a.area || 0) - (b.area || 0));
    near.sort((a, b) => a.d - b.d);

    return inside.concat(near.map(n => n.o));
  }

  function cancelHoverDetailLoad() {
    if (hoverDetailTimer) {
      clearTimeout(hoverDetailTimer);
      hoverDetailTimer = null;
    }
    hoverDetailTargetId = null;
  }

  // Загрузка детальных данных для объекта под прицелом или курсором мыши
  function checkHoverDetailLoad(obj) {
    const isAutoDetails = WM.ui && WM.ui.isAutoDetailsEnabled();
    const isTargetedOnly = WM.ui && WM.ui.isAutoDetailsCrosshairOnly();

    if (!isAutoDetails || !isTargetedOnly || !obj || obj.hasDetail || obj.detailFailed || obj.detailLoading) {
      cancelHoverDetailLoad();
      return;
    }

    if (hoverDetailTargetId === obj.id) return;

    cancelHoverDetailLoad();

    hoverDetailTargetId = obj.id;
    hoverDetailTimer = setTimeout(async () => {
      hoverDetailTimer = null;
      if (hoverObj && hoverObj.id === obj.id && !obj.hasDetail && !obj.detailLoading) {
        if (WM.loader && WM.loader.loadObjectDetails) {
          await WM.loader.loadObjectDetails(obj);
        }
      }
    }, 200);
  }

  function resolveLiveObj(o) {
    if (!o || o.id == null || !WM.cache || !WM.cache.objects) return o;
    const nid = WM.cache.normId ? WM.cache.normId(o.id) : o.id;
    return WM.cache.objects.get(nid) || o;
  }

  function select(obj, alts) {
    const liveObj = resolveLiveObj(obj);
    const liveAlts = Array.isArray(alts) && alts.length ? alts.map(resolveLiveObj) : [liveObj];
    if (WM.view) WM.view.setSelected(liveObj);
    if (WM.ui && WM.ui.openPlace) WM.ui.openPlace(liveObj, liveAlts);
  }

 function updateCross() {
    raf = 0;
    if (mode !== 'cross') return;

    // Всегда проверяем объекты iNaturalist под перекрестием
    if (WM.inat && WM.inat.checkCrosshairProximity) {
      WM.inat.checkCrosshairProximity();
    }

    const isCrossingInat = WM.inat && WM.inat.isCrosshairSelectable && WM.inat.isCrosshairSelectable();
    const center = map.getCenter();
    const userPolyHits = !isCrossingInat ? hitTestUserPolygons(center, true) : [];

    if (userPolyHits.length > 0) {
      hoverAlts = [];
      hoverObj = null;
      if (WM.view) WM.view.setHover(null);
      if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(userPolyHits[0], userPolyHits);
      if (WM.ui && WM.ui.setPill) {
        WM.ui.setPill({ isUserPoly: true, poly: userPolyHits[0] }, userPolyHits.length);
      }
      return;
    }

    if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(null);

    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) {
      hoverAlts = [];
      hoverObj = null;
      if (WM.view) WM.view.setHover(null);
      if (!isCrossingInat && WM.ui && WM.ui.setPill) {
        WM.ui.setPill(null);
      }
      return;
    }

    hoverAlts = hitTest(center, { strictScreenFit: true });
    hoverObj = hoverAlts[0] || null;
    if (WM.view) WM.view.setHover(hoverObj);

    if (isCrossingInat) {
      // Подсказка iNaturalist установлена в checkCrosshairProximity
    } else if (hoverObj) {
      if (WM.ui && WM.ui.setPill) WM.ui.setPill(hoverObj, hoverAlts.length);
      checkHoverDetailLoad(hoverObj);
    } else {
      if (WM.ui && WM.ui.setPill) WM.ui.setPill(null);
    }
  }

  function scheduleCross() {
    if (mode === 'cross' && !raf) raf = requestAnimationFrame(updateCross);
  }

  async function ensurePointLoaded(latlng, autoOpen = false, strictScreenFit = false) {
    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) return [];
    if (isFetchingPoint) return [];
    let hits = hitTest(latlng, { strictScreenFit });
    if (hits.length) {
      if (autoOpen) select(hits[0], hits.slice(0, 8));
      return hits;
    }

    isFetchingPoint = true;
    if (WM.ui && WM.ui.setStatus) WM.ui.setStatus('🔍 Загрузка объекта…');
    try {
      const added = (WM.loader && WM.loader.fetchPoint) ? await WM.loader.fetchPoint(latlng.lat, latlng.lng) : [];
      if (WM.view) WM.view.render();
      hits = hitTest(latlng, { strictScreenFit });
      if (!hits.length && added && added.length) {
        hits = added.filter(o => isScaleAppropriate(o, map.getZoom(), map.getSize(), strictScreenFit));
        hits.sort((a, b) => (a.area || 0) - (b.area || 0));
      }

      if (hits.length) {
        if (autoOpen) {
          select(hits[0], hits.slice(0, 8));
        } else if (mode === 'cross') {
          updateCross();
        } else {
          hoverAlts = hits;
          hoverObj = hits[0];
          if (WM.view) WM.view.setHover(hoverObj);
          if (WM.ui && WM.ui.setPill) WM.ui.setPill(hoverObj, hits.length);
          checkHoverDetailLoad(hoverObj);
        }
      } else if (autoOpen) {
        if (WM.ui && WM.ui.closeSheet) WM.ui.closeSheet();
      }
      return hits;
    } finally {
      isFetchingPoint = false;
      if (WM.ui && WM.ui.updateStatusFromLoader) WM.ui.updateStatusFromLoader();
    }
  }

  function resetHoldTimer() {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  }

  function onPointerMoveCheck(curPointPix, latlng) {
    if (WM.ui && !WM.ui.isAutoHoverEnabled()) {
      resetHoldTimer();
      return;
    }

    if (!lastAnchorPix) {
      lastAnchorPix = curPointPix;
      lastAnchorLatLng = latlng;
      startHoldTimer(latlng);
      return;
    }

    const dist = Math.hypot(curPointPix.x - lastAnchorPix.x, curPointPix.y - lastAnchorPix.y);
    if (dist > (C.HOVER_JITTER_PX || 18)) {
      lastAnchorPix = curPointPix;
      lastAnchorLatLng = latlng;
      resetHoldTimer();
      startHoldTimer(latlng);
    }
  }

  function startHoldTimer(latlng) {
    resetHoldTimer();
    if ((WM.ui && !WM.ui.isAutoHoverEnabled()) || isDoubleTapDragging) return;

    holdTimer = setTimeout(async () => {
      const hits = hitTest(latlng, { strictScreenFit: (mode === 'cross') });
      if (!hits.length) {
        await ensurePointLoaded(latlng, false, (mode === 'cross'));
      }
    }, C.HOVER_HOLD_DELAY_MS || 1000);
  }

  async function handleIntentionalTap(clickedLatLng) {
    if (Date.now() < suppressClickUntil) return;

    if (WM.plugins) {
       if (WM.plugins.isPickingPoint && WM.plugins.isPickingPoint()) {
         const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
         WM.plugins.resolvePickPoint(targetLatLng);
         return;
       }
       if (WM.plugins.wasPickJustResolved && WM.plugins.wasPickJustResolved()) {
         return;
       }
     }

    // 0. Если активен инструмент Зоны видимости
    if (WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()) {
      // Если нажата кнопка «🎯 Проверить цель» — клик отдаётся зонду анализа
      if (WM.viewshed.isProbeArmed && WM.viewshed.isProbeArmed()) {
        suppressClickUntil = Date.now() + 450;
        WM.viewshed.analyzeTarget(clickedLatLng);
        return;
      }
      // Защита от гонки с отложенным тапом на смартфоне после срабатывания зонда
      if (WM.viewshed.wasProbeJustHandled && WM.viewshed.wasProbeJustHandled()) {
        return;
      }
      // Если выбран режим наблюдателя «Точка на карте»
      if (WM.viewshed.getOriginMode && WM.viewshed.getOriginMode() === 'manual') {
        WM.viewshed.setObserver(clickedLatLng);
        return;
      }
    }
    // 1. Быстрое измерение (2 точки)
    if (WM.quickMeasure && WM.quickMeasure.isActive()) {
      const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
      WM.quickMeasure.onMapClick(targetLatLng);
      return;
    }

    

    // 2. Линейка (измерение расстояний и маршрут)
    if (WM.measure && WM.measure.isActive()) {
      const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
      WM.measure.onMapClick(targetLatLng);
      return;
    }

    if (WM.mapCircles && WM.mapCircles.isActive()) {
      const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
      WM.mapCircles.onMapClick(targetLatLng);
      return;
    }

    if (WM.polygons && WM.polygons.isContinuousDrawing && WM.polygons.isContinuousDrawing()) {
      return;
    }

    if (WM.polygons && WM.polygons.isActive && WM.polygons.isActive()) {
      const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
      WM.polygons.onMapClick(targetLatLng);
      return;
    }
    // 3. Измерение высоты по тени
    if (WM.shadowHeight && WM.shadowHeight.isActive()) {
      const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
      WM.shadowHeight.onMapClick(targetLatLng);
      return;
    }

    // 4. Если только что открылось быстрое меню
    if (WM.quickMenu && (WM.quickMenu.isOpen() || WM.quickMenu.wasJustOpened())) {
      return;
    }

    // 5. Закрытие открытой снизу шторки по клику в карту
    const sheet = document.getElementById('sheet');
    if (sheet && sheet.classList.contains('open') && !sheet.classList.contains('full')) {
      if (WM.ui && WM.ui.closeSheet) WM.ui.closeSheet();
      return;
    }

    // 5.1. Закрытие открытой карточки полигона по клику в карту
    if (WM.polygons && WM.polygons.isCardOpen && WM.polygons.isCardOpen()) {
      const cardEl = document.getElementById('poly-card');
      if (cardEl && !cardEl.classList.contains('full')) {
        WM.polygons.closeCard();
        return;
      }
    }
    // 5.2. Взаимодействие с карточкой векторных наложений (KML / KMZ / PLT)
    if (WM.vectorOverlays) {
      if (WM.vectorOverlays.wasJustHandled && WM.vectorOverlays.wasJustHandled()) {
        return;
      }
      if (WM.vectorOverlays.hasHitAt && WM.vectorOverlays.hasHitAt(clickedLatLng)) {
        return;
      }
      if (WM.vectorOverlays.isCardOpen && WM.vectorOverlays.isCardOpen()) {
        WM.vectorOverlays.closeCard(true);
        return;
      }
    }

    if (WM.cadastre && WM.cadastre.isDrawing && WM.cadastre.isDrawing()) {
      return;
    }

    // 5.3. Инспекция кадастровых объектов НСПД по клику (если включена)
    if (WM.cadastre && WM.cadastre.isClickInspectActive && WM.cadastre.isClickInspectActive()) {
      const targetLatLng = (mode === 'cross') ? map.getCenter() : clickedLatLng;
      WM.cadastre.inspectAt(targetLatLng);
      return;
    }

    // 6. Обычный выбор объектов в режиме перекрестия
    if (mode === 'cross') {
      if (WM.inat && WM.inat.isCrosshairSelectable && WM.inat.isCrosshairSelectable()) {
        const inatHandled = WM.inat.openHovered();
        if (inatHandled) return;
      }
      const center = map.getCenter();
      const polyHits = hitTestUserPolygons(center, true);
      if (polyHits.length && WM.polygons.openCard) {
        WM.polygons.openCard(polyHits[0], polyHits.slice(0, 8));
        return;
      }

      // Блокируем выбор объектов Викимапии, если слой отключен
      if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) {
        return;
      }

      const hits = hitTest(center, { strictScreenFit: true });

      if (hits.length) {
        select(hits[0], hits.slice(0, 8));
      } else {
        await ensurePointLoaded(center, false, true);
      }
      return;
    }

    // 7. Обычный выбор объектов в режиме «Палец» (прямой клик по объекту)
    const polyHits = hitTestUserPolygons(clickedLatLng, false);
    if (polyHits.length && WM.polygons.openCard) {
      WM.polygons.openCard(polyHits[0], polyHits.slice(0, 8));
      return;
    }
    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) {
      return;
    }
    const hits = await ensurePointLoaded(clickedLatLng, false, false);
    if (hits && hits.length) {
      select(hits[0], hits.slice(0, 8));
    }
  }

  WM.picker = {
    init(m) {
      map = m;
      const container = map.getContainer();

      container.addEventListener('touchstart', e => {
        if (WM.polygons && WM.polygons.isFreehandActive && WM.polygons.isFreehandActive()) {
          resetHoldTimer();
          cancelHoverDetailLoad();
          if (pendingTapTimer) { clearTimeout(pendingTapTimer); pendingTapTimer = null; }
          return;
        }
        if (isInteractiveMarker(e.target)) {
          resetHoldTimer();
          cancelHoverDetailLoad();
          if (pendingTapTimer) { clearTimeout(pendingTapTimer); pendingTapTimer = null; }
          return;
        }

        lastTouchTime = Date.now();
        if (touchPreviewTimer) { clearTimeout(touchPreviewTimer); touchPreviewTimer = null; }

        const mapTouches = getMapTouches(e.touches);
        if (mapTouches.length !== 1) {
          if (mapTouches.length === 0) return;
          if (pendingTapTimer) { clearTimeout(pendingTapTimer); pendingTapTimer = null; }
          if (isDoubleTapDragging) {
            isDoubleTapDragging = false;
            map.dragging.enable();
          }
          resetHoldTimer();
          cancelHoverDetailLoad();
          touchMoved = true;
          suppressClickUntil = Date.now() + 400;
          return;
        }

        const t = mapTouches[0];
        const pt = L.point(t.clientX, t.clientY);
        const now = Date.now();
        touchStartPos = pt;
        touchMoved = false;

        const isSecondTap = lastTapPt && 
                            (now - lastTapTime < DOUBLE_TAP_MAX_DELAY_MS) && 
                            (pt.distanceTo(lastTapPt) < DOUBLE_TAP_MAX_DIST_PX);

        if (isSecondTap) {
          if (pendingTapTimer) {
            clearTimeout(pendingTapTimer);
            pendingTapTimer = null;
          }
          resetHoldTimer();
          cancelHoverDetailLoad();
          suppressClickUntil = now + 600;

          isDoubleTapDragging = true;
          hasMovedZoom = false;
          doubleTapAnchorPt = pt;
          doubleTapAnchorLatLng = map.containerPointToLatLng(pt);
          doubleTapStartZoom = map.getZoom();
          currentZoom = doubleTapStartZoom;
          currentCenter = map.getCenter();

          map._stop();
          map.dragging.disable();
          document.body.classList.add('leaflet-touching');
          e.preventDefault();
          return;
        }

         lastAnchorPix = pt;
        lastAnchorLatLng = map.containerPointToLatLng(pt);

        const isPlgPicking = !!(WM.plugins && WM.plugins.isPickingPoint && WM.plugins.isPickingPoint());
        if (mode !== 'cross' && !isPlgPicking) {
          const polyHits = hitTestUserPolygons(lastAnchorLatLng, false);
          if (polyHits.length > 0) {
            touchPreviewTimer = setTimeout(() => {
              if (!touchMoved) {
                hoverObj = null;
                hoverAlts = [];
                if (WM.view) WM.view.setHover(null);
                if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(polyHits[0], polyHits);
                if (WM.ui && WM.ui.setPill) WM.ui.setPill({ isUserPoly: true, poly: polyHits[0] }, polyHits.length);
              }
            }, 180);
          } else {
            const hits = hitTest(lastAnchorLatLng, { strictScreenFit: false });
            if (hits.length > 0) {
              touchPreviewTimer = setTimeout(() => {
                if (!touchMoved) {
                  hoverAlts = hits;
                  hoverObj = hits[0];
                  if (WM.view) WM.view.setHover(hoverObj);
                  if (WM.ui && WM.ui.setPill) WM.ui.setPill(hoverObj, hits.length);
                  checkHoverDetailLoad(hoverObj);
                }
              }, 180);
            }
          }
          startHoldTimer(lastAnchorLatLng);
        }
      }, { passive: false });

      container.addEventListener('touchmove', e => {
        lastTouchTime = Date.now();
        if (WM.polygons && WM.polygons.isFreehandActive && WM.polygons.isFreehandActive()) return;
        const mapTouches = getMapTouches(e.touches);
        if (mapTouches.length !== 1) return;

        const t = mapTouches[0];
        const pt = L.point(t.clientX, t.clientY);

        if (isDoubleTapDragging && doubleTapAnchorPt) {
          e.preventDefault();
          const deltaY = pt.y - doubleTapAnchorPt.y;

          if (Math.abs(deltaY) > 5) {
            hasMovedZoom = true;
          }

          const zoomChange = deltaY / ZOOM_SENSITIVITY;
          currentZoom = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), doubleTapStartZoom + zoomChange));

          const halfSize = map.getSize().divideBy(2);
          const anchorOffset = doubleTapAnchorPt.subtract(halfSize);
          currentCenter = map.unproject(
            map.project(doubleTapAnchorLatLng, currentZoom).subtract(anchorOffset),
            currentZoom
          );

          if (!animFrameId) {
            animFrameId = requestAnimationFrame(() => {
              animFrameId = 0;
              if (!isDoubleTapDragging) return;
              
              // Передаем false в pinch, если зум перешагнул целый порог и палец слегка притормозил
              map._move(currentCenter, currentZoom, { pinch: true, round: false });

              // Проверяем: если текущий округлённый зум отличается от того, для которого нарисованы тайлы

            });
          }
          return;
        }

        if (touchStartPos && pt.distanceTo(touchStartPos) > (C.TAP_MAX_MOVE_PX || 8)) {
          touchMoved = true;
          if (touchPreviewTimer) { clearTimeout(touchPreviewTimer); touchPreviewTimer = null; }
          resetHoldTimer();
          cancelHoverDetailLoad();
          if (pendingTapTimer) {
            clearTimeout(pendingTapTimer);
            pendingTapTimer = null;
          }
          if (mode !== 'cross' && (hoverObj || (WM.polygons && WM.polygons.hasHover && WM.polygons.hasHover()))) {
            hoverObj = null;
            hoverAlts = [];
            if (WM.view) WM.view.setHover(null);
            if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(null);
            if (WM.ui && WM.ui.setPill) WM.ui.setPill(null);
          }
        }

        if (mode !== 'cross' && !(WM.plugins && WM.plugins.isPickingPoint && WM.plugins.isPickingPoint())) {
          onPointerMoveCheck(pt, map.containerPointToLatLng(pt));
        }
      }, { passive: false });

      container.addEventListener('touchend', e => {
        if (WM.polygons && WM.polygons.isFreehandActive && WM.polygons.isFreehandActive()) {
          resetHoldTimer();
          cancelHoverDetailLoad();
          if (pendingTapTimer) { clearTimeout(pendingTapTimer); pendingTapTimer = null; }
          return;
        }
        if (isInteractiveMarker(e.target)) {
          resetHoldTimer();
          cancelHoverDetailLoad();
          if (pendingTapTimer) { clearTimeout(pendingTapTimer); pendingTapTimer = null; }
          return;
        }

        lastTouchTime = Date.now();
        if (touchPreviewTimer) { clearTimeout(touchPreviewTimer); touchPreviewTimer = null; }
        resetHoldTimer();
        lastAnchorPix = null;

        if (animFrameId) {
          cancelAnimationFrame(animFrameId);
          animFrameId = 0;
        }

        if (isDoubleTapDragging) {
          isDoubleTapDragging = false;
          document.body.classList.remove('leaflet-touching');
          map.dragging.enable();
          suppressClickUntil = Date.now() + 500;
          lastTapTime = 0;
          lastTapPt = null;

          if (hasMovedZoom) {
            const finalZoom = map._limitZoom(currentZoom);
            if (map.options.zoomAnimation) {
              map._animateZoom(currentCenter, finalZoom, true, map.options.zoomSnap);
            } else {
              map._resetView(currentCenter, finalZoom);
            }
          } else {
            if (doubleTapAnchorPt) {
              const targetZoom = Math.min(map.getMaxZoom(), Math.round(map.getZoom() + 1));
              map.setZoomAround(doubleTapAnchorPt, targetZoom, { animate: true });
            }
          }

          doubleTapAnchorPt = null;
          doubleTapAnchorLatLng = null;
          return;
        }

        const ch = e.changedTouches && e.changedTouches[0];
        if (!ch) return;
        if (WM.polygons && WM.polygons.isHudTouch && WM.polygons.isHudTouch(ch)) return;

        if (!touchMoved && getMapTouches(e.touches).length === 0) {
          const t = ch;
          const pt = L.point(t.clientX, t.clientY);
          const latlng = map.containerPointToLatLng(pt);

          lastTapTime = Date.now();
          lastTapPt = pt;

          if (pendingTapTimer) clearTimeout(pendingTapTimer);
          pendingTapTimer = setTimeout(() => {
            pendingTapTimer = null;
            lastTapTime = 0;
            lastTapPt = null;
            if (isInteractiveMarker(e.target)) {
              if (pendingTapTimer) { clearTimeout(pendingTapTimer); pendingTapTimer = null; }
              return;
            }
            handleIntentionalTap(latlng);
          }, DOUBLE_TAP_MAX_DELAY_MS + 20);
        } else {
          lastTapTime = 0;
          lastTapPt = null;
        }
      });

      container.addEventListener('touchcancel', () => {
        lastTouchTime = Date.now();
        if (touchPreviewTimer) { clearTimeout(touchPreviewTimer); touchPreviewTimer = null; }
        if (isDoubleTapDragging) {
          isDoubleTapDragging = false;
          map.dragging.enable();
        }
        if (pendingTapTimer) {
          clearTimeout(pendingTapTimer);
          pendingTapTimer = null;
        }
        if (animFrameId) {
          cancelAnimationFrame(animFrameId);
          animFrameId = 0;
        }
        resetHoldTimer();
        cancelHoverDetailLoad();
        lastTapTime = 0;
        lastTapPt = null;
        lastAnchorPix = null;
      });

      let mouseDownInfo = null;

      container.addEventListener('mousedown', e => {
        if (Date.now() - lastTouchTime < 700) return;
        if (e.button !== 0) return;
        if (WM.polygons && WM.polygons.isFreehandActive && WM.polygons.isFreehandActive()) return;
        if (isInteractiveMarker(e.target)) return;

        mouseDownInfo = {
          time: Date.now(),
          pt: L.point(e.clientX, e.clientY),
          hasMoved: false
        };
      });

      let mouseMoveRaf = 0;
      let lastMouseMoveEvent = null;

      container.addEventListener('mousemove', e => {
        if (Date.now() - lastTouchTime < 700) return;
        if (mouseDownInfo) {
          const pt = L.point(e.clientX, e.clientY);
          if (pt.distanceTo(mouseDownInfo.pt) > (C.TAP_MAX_MOVE_PX || 8)) {
            mouseDownInfo.hasMoved = true;
          }
        }

        if (mode === 'cross') return;
        if (WM.plugins && WM.plugins.isPickingPoint && WM.plugins.isPickingPoint()) {
          resetHoldTimer();
          cancelHoverDetailLoad();
          return;
        }

        lastMouseMoveEvent = e;
        if (!mouseMoveRaf) {
          mouseMoveRaf = requestAnimationFrame(() => {
            mouseMoveRaf = 0;
            if (!lastMouseMoveEvent) return;
            const ev = lastMouseMoveEvent;

            const rect = container.getBoundingClientRect();
            const localPt = L.point(ev.clientX - rect.left, ev.clientY - rect.top);
            const latlng = map.containerPointToLatLng(localPt);

            const polyHits = hitTestUserPolygons(latlng, false);
            if (polyHits.length > 0) {
              hoverObj = null;
              hoverAlts = [];
              if (WM.view) WM.view.setHover(null);
              cancelHoverDetailLoad();
              if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(polyHits[0], polyHits);
              if (WM.ui && WM.ui.setPill) WM.ui.setPill({ isUserPoly: true, poly: polyHits[0] }, polyHits.length);
              container.style.cursor = 'pointer';
              return;
            }
            if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(null);

            const hits = hitTest(latlng, { strictScreenFit: false });
            if (hits.length > 0) {
              hoverAlts = hits;
              hoverObj = hits[0];
              if (WM.view) WM.view.setHover(hoverObj);
              if (WM.ui && WM.ui.setPill) WM.ui.setPill(hoverObj, hits.length);
              container.style.cursor = 'pointer';
              checkHoverDetailLoad(hoverObj);
            } else {
              const hadPolyHover = !!(WM.polygons && WM.polygons.hasHover && WM.polygons.hasHover());
              if (hoverObj || hadPolyHover) {
                hoverObj = null;
                hoverAlts = [];
                if (WM.view) WM.view.setHover(null);
                if (WM.ui && WM.ui.setPill) WM.ui.setPill(null);
                container.style.cursor = '';
              }
              cancelHoverDetailLoad();
            }

            onPointerMoveCheck(localPt, latlng);
          });
        }
      });

      container.addEventListener('mouseup', e => {
        if (Date.now() - lastTouchTime < 700) return;
        if (WM.polygons && WM.polygons.isFreehandActive && WM.polygons.isFreehandActive()) {
          mouseDownInfo = null;
          return;
        }
        if (e.button !== 0 || !mouseDownInfo) return;
        const duration = Date.now() - mouseDownInfo.time;
        const wasClick = !mouseDownInfo.hasMoved && duration <= 400;
        mouseDownInfo = null;

        if (isInteractiveMarker(e.target)) return;

        if (wasClick && Date.now() > suppressClickUntil) {
          const rect = container.getBoundingClientRect();
          const localPt = L.point(e.clientX - rect.left, e.clientY - rect.top);
          handleIntentionalTap(map.containerPointToLatLng(localPt));
        }
      });

      map.on('movestart', () => {
        resetHoldTimer();
        cancelHoverDetailLoad();
        lastAnchorPix = null;
      });

      let isInteracting = false;

      map.on('movestart zoomstart', () => {
        isInteracting = true;
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
      });

      map.on('moveend zoomend', () => {
        isInteracting = false;
        scheduleCross();
      });

      map.on('moveend', () => {
        scheduleCross();
        if (mode === 'cross' && WM.ui && WM.ui.isAutoHoverEnabled() && !isDoubleTapDragging) {
          const center = map.getCenter();
          const hits = hitTest(center, { strictScreenFit: true });
          if (!hits.length) {
            resetHoldTimer();
            holdTimer = setTimeout(() => {
              ensurePointLoaded(map.getCenter(), false, true);
            }, C.HOVER_HOLD_DELAY_MS || 1000);
          }
        }
      });

      container.addEventListener('mouseleave', () => {
        resetHoldTimer();
        cancelHoverDetailLoad();
        lastAnchorPix = null;
        if (mode !== 'cross') {
          const hadPolyHover = !!(WM.polygons && WM.polygons.hasHover && WM.polygons.hasHover());
          if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(null);
          if (hoverObj || hadPolyHover) {
            hoverObj = null;
            hoverAlts = [];
            if (WM.view) WM.view.setHover(null);
            if (WM.ui && WM.ui.setPill) WM.ui.setPill(null);
            container.style.cursor = '';
          }
        }
      });
    },
    select,
    refresh() {
      if (mode === 'cross') {
        scheduleCross();
      } else if (hoverObj) {
        hoverObj = resolveLiveObj(hoverObj);
        if (Array.isArray(hoverAlts) && hoverAlts.length) {
          hoverAlts = hoverAlts.map(resolveLiveObj);
        }
        if (WM.view) WM.view.setHover(hoverObj);
        if (WM.ui && WM.ui.setPill) WM.ui.setPill(hoverObj, hoverAlts.length || 1);
      }
    },
    getMode() { return mode; },
    toggleMode() {
      this.setMode(mode === 'tap' ? 'cross' : 'tap');
    },
    setMode(m) {
      mode = m;
      resetHoldTimer();
      cancelHoverDetailLoad();
      lastAnchorPix = null;
      hoverObj = null;
      hoverAlts = [];
      if (WM.view) WM.view.setHover(null);
      if (WM.polygons && WM.polygons.setHover) WM.polygons.setHover(null);
      if (WM.ui && WM.ui.setPill) WM.ui.setPill(null);
      if (map) map.getContainer().style.cursor = '';
      
      const ch = document.getElementById('crosshair');
      if (ch) ch.hidden = m !== 'cross';

      const btn = document.getElementById('btn-mode-toggle');
      if (btn) {
        btn.textContent = m === 'cross' ? '✛' : '👆';
        btn.title = m === 'cross' ? 'Режим: Перекрестие (нажмите для смены)' : 'Режим: Палец (нажмите для смены)';
        btn.classList.toggle('active', m === 'cross');
      }

      if (WM.api && WM.api.store) WM.api.store.set('wm_mode', m);
      scheduleCross();
    },
    openHover() {
      if (WM.inat && WM.inat.isCrosshairSelectable && WM.inat.isCrosshairSelectable()) {
        const inatHandled = WM.inat.openHovered();
        if (inatHandled) return;
      }
      if (WM.polygons && WM.polygons.isClickable && WM.polygons.isClickable() && WM.polygons.openHovered) {
        if (WM.polygons.openHovered()) return;
      }
      if (hoverObj) {
        select(hoverObj, hoverAlts.slice(0, 8));
      } else if (mode === 'cross') {
        ensurePointLoaded(map.getCenter(), true, true);
      }
    },
    async fetchAtCrosshair() {
      const center = map.getCenter();
      return await ensurePointLoaded(center, false, true);
    }
  };
})();