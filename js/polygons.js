// js/polygons.js
(function () {
  const WM = window.WM = window.WM || {};

  const STORAGE_KEY = 'wm_polygons_v1';
  const SETTINGS_KEY = 'wm_polygons_settings_v1';
  const CATEGORIES_CACHE_KEY = 'wm_wm_categories_cache_v1';

  const WM_CATEGORIES_CATALOG = [
    { id: 109, title: 'Здание / строение', kw: 'building дом строение' },
    { id: 164, title: 'Жилой дом', kw: 'house квартира жилье' },
    { id: 44692, title: 'Жилой массив / микрорайон', kw: 'residential area район' },
    { id: 45057, title: 'Жилой квартал', kw: 'residential neighborhood квартал' },
    { id: 44983, title: 'Дачный посёлок / СНТ', kw: 'summer cottage area дача снт' },
    { id: 88, title: 'Город', kw: 'city town город' },
    { id: 194, title: 'Парк', kw: 'park сквер' },
    { id: 44903, title: 'Парк / зелёная зона', kw: 'park зелёная зона' },
    { id: 53791, title: 'Лес / роща', kw: 'woods forest бор' },
    { id: 195, title: 'Зона отдыха', kw: 'recreation area отдых' },
    { id: 44937, title: 'Площадка отдыха', kw: 'rest area привал' },
    { id: 626, title: 'Река', kw: 'river ручей' },
    { id: 24507, title: 'Озеро', kw: 'tarn lake пруд' },
    { id: 1064, title: 'Водохранилище', kw: 'reservoir lake пруд дамба' },
    { id: 487, title: 'Водопад', kw: 'waterfall falls' },
    { id: 514, title: 'Родник / источник', kw: 'spring ключ' },
    { id: 657, title: 'Болото', kw: 'swamp marsh топь' },
    { id: 76, title: 'Пляж', kw: 'beach' },
    { id: 171, title: 'Гора / вершина', kw: 'mountain peak холм' },
    { id: 68, title: 'Долина', kw: 'valley' },
    { id: 243, title: 'Каньон / ущелье', kw: 'canyon gorge овраг' },
    { id: 17, title: 'Магазин', kw: 'store shop торговля' },
    { id: 1338, title: 'Супермаркет', kw: 'supermarket' },
    { id: 7, title: 'Торговля и услуги', kw: 'shopping services' },
    { id: 108, title: 'Кафе', kw: 'cafe кофейня' },
    { id: 74, title: 'Ресторан', kw: 'restaurant' },
    { id: 50, title: 'Гостиница / отель', kw: 'hotel хостел' },
    { id: 1159, title: 'Курорт / санаторий', kw: 'resort база отдыха' },
    { id: 44740, title: 'Летний лагерь', kw: 'summer camp турбаза' },
    { id: 203, title: 'Школа', kw: 'school образование' },
    { id: 292, title: 'Детский сад', kw: 'preschool education садик' },
    { id: 84, title: 'Университет / ВУЗ', kw: 'university' },
    { id: 107, title: 'Институт', kw: 'institute' },
    { id: 232, title: 'Наука / НИИ', kw: 'science' },
    { id: 287, title: 'Больница', kw: 'hospital клиника' },
    { id: 213, title: 'Здравоохранение / поликлиника', kw: 'healthcare медпункт' },
    { id: 182, title: 'Офисное здание', kw: 'office building' },
    { id: 323, title: 'Бизнес-центр', kw: 'business centre' },
    { id: 286, title: 'Административное здание', kw: 'administrative building' },
    { id: 198, title: 'Госучреждение', kw: 'government администрация' },
    { id: 217, title: 'Банк', kw: 'bank' },
    { id: 122, title: 'Церковь', kw: 'church часовня' },
    { id: 46, title: 'Храм', kw: 'temple' },
    { id: 111, title: 'Собор', kw: 'cathedral' },
    { id: 1362, title: 'Мечеть', kw: 'mosque' },
    { id: 4379, title: 'Монастырь', kw: 'abbey' },
    { id: 261, title: 'Памятник', kw: 'monument' },
    { id: 100, title: 'Мемориал', kw: 'memorial' },
    { id: 321, title: 'Достопримечательность', kw: 'landmark' },
    { id: 90, title: 'Статуя', kw: 'statue' },
    { id: 101, title: 'Замок / крепость', kw: 'castle' },
    { id: 3653, title: 'Укрепление / форт', kw: 'fortification дот' },
    { id: 557, title: 'Руины / развалины', kw: 'ruins' },
    { id: 61, title: 'Дворец / усадьба', kw: 'palace' },
    { id: 127, title: 'Музей', kw: 'museum' },
    { id: 378, title: 'Художественная галерея', kw: 'art museum gallery' },
    { id: 133, title: 'Театр', kw: 'theatre theater' },
    { id: 129, title: 'Площадь', kw: 'square' },
    { id: 44768, title: 'Фонтан', kw: 'fountain' },
    { id: 27, title: 'Стадион', kw: 'stadium' },
    { id: 163, title: 'Спортивный объект', kw: 'sport venue площадка' },
    { id: 249, title: 'Арена', kw: 'arena' },
    { id: 4519, title: 'Бассейн', kw: 'swimming pool' },
    { id: 293, title: 'Теннисный корт', kw: 'tennis court' },
    { id: 357, title: 'Парк развлечений / аттракционы', kw: 'amusement park' },
    { id: 181, title: 'Дорога / улица', kw: 'road street' },
    { id: 44834, title: 'Автомобильный мост', kw: 'road bridge' },
    { id: 15613, title: 'Железнодорожный мост', kw: 'railway bridge жд' },
    { id: 25, title: 'Аэропорт', kw: 'airport' },
    { id: 519, title: 'Взлётно-посадочная полоса', kw: 'runway впп' },
    { id: 32, title: 'Военный аэродром', kw: 'military airbase' },
    { id: 284, title: 'Причал / пирс', kw: 'pier пристань' },
    { id: 55, title: 'Башня / вышка', kw: 'tower' },
    { id: 148, title: 'Труба / котельная', kw: 'chimney' },
    { id: 285, title: 'Место рыбалки', kw: 'fishing area' },
    { id: 272, title: 'Туризм', kw: 'tourism' }
  ];

  const MAX_POLYGONS = 100;
  const MAX_NOTE_LENGTH = 300;
  const MAX_VERTICES_PER_POLYGON = 3000;
  const FAR_POINT_WARN_METERS = 500000; // 500 км — защита от случайного тыка/прыжка через континент
  const MAX_VERTEX_MARKERS_VIEWPORT = 200;
  const MAX_MIDPOINTS_VIEWPORT = 120;

  const LAT_LIMIT = 85.051128;
  const DEG_TO_RAD = Math.PI / 180;
  const EARTH_CIRCUMFERENCE = 40075016.686;

  const PRESET_COLORS = [
    '#10b981', '#0284c7', '#f59e0b', '#ef4444', '#8b5cf6',
    '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#64748b'
  ];

  const DEFAULT_STYLE = {
    color: '#10b981',
    strokeColor: null, // null = совпадает с color
    weight: 2.5,
    strokeOpacity: 0.9,
    fillOpacity: 0.24,
    dashArray: ''
  };

  const DEFAULT_SETTINGS = {
    minDisplayZoom: 6, // Полное скрытие полигонов при отдалении < 6
    showLabels: true,  // Названия полигонов на карте
    lodEnabled: true,  // Упрощение геометрии на средних и дальних зумах
    clickable: true    // Кликабельность полигонов (выбор перекрестием/мышкой + карточка)
  };

  let map = null;
  let inited = false;

  let polygons = [];
  let activePolyId = null;
  let settings = { ...DEFAULT_SETTINGS };

  let isOpen = false;
  let isEditing = true;
  let isDrawerExpanded = true;
  let activeTab = 'style'; // 'style' | 'view' | 'note' | 'wm'

  let drawMode = 'clicks'; // 'clicks' | 'crosshair_trace' | 'freehand' | 'templates'
  let freehandArmed = false;
  let isDrawingStroke = false;
  let freehandRawPts = [];
  let freehandPreviewLayer = null;
  let freehandEventsBound = false;
  let lastTouchDrawTime = 0;

  let isTracingCrosshair = false;
  let crosshairTraceBound = false;
  let savedCrosshairHidden = null;

  let serverCategoriesCache = null;
  let isFetchingCategories = false;
  const catQueryCache = new Map(); // `${lang}::${query}` -> { items, found, page, count, done }
  const CAT_PAGE_SIZE = 30;

  let ignoreNextMapClick = false;
  let lastHandledClickAt = 0;
  let saveTimer = 0;
  let viewDebounceTimer = 0;
  let isZoomAnimating = false;
  let lastZoomEndAt = 0;

  // Отслеживание мультитач-касаний, начатых на панели полигонов (#poly-hud)
  const hudTouchIds = new Set();
  let hudTouchTrackerInstalled = false;

  function syncAliveHudTouches(e) {
    if (!hudTouchIds.size || !e || !e.touches) return;
    const alive = new Set();
    for (let i = 0; i < e.touches.length; i++) {
      alive.add(e.touches[i].identifier);
    }
    for (const id of Array.from(hudTouchIds)) {
      if (!alive.has(id)) hudTouchIds.delete(id);
    }
  }

  function isTouchOnHud(touch) {
    if (!touch) return false;
    if (hudTouchIds.has(touch.identifier)) return true;
    const hud = $('poly-hud');
    if (hud && !hud.hidden && touch.target && touch.target.nodeType === 1) {
      return hud.contains(touch.target);
    }
    return false;
  }

  function filterNonHudTouches(touchList) {
    if (!touchList) return [];
    const out = [];
    for (let i = 0; i < touchList.length; i++) {
      if (!isTouchOnHud(touchList[i])) out.push(touchList[i]);
    }
    return out;
  }

  function makeTouchEventProxy(origEvent, filteredTouches) {
    return new Proxy(origEvent, {
      get(target, prop) {
        if (prop === 'touches') return filteredTouches;
        const val = Reflect.get(target, prop, target);
        return typeof val === 'function' ? val.bind(target) : val;
      }
    });
  }

  function installHudTouchTracker() {
    if (hudTouchTrackerInstalled) return;
    hudTouchTrackerInstalled = true;

    document.addEventListener('touchstart', (e) => {
      syncAliveHudTouches(e);
      if (!e.changedTouches) return;
      const hud = $('poly-hud');
      if (!hud || hud.hidden) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.target && t.target.nodeType === 1 && hud.contains(t.target)) {
          hudTouchIds.add(t.identifier);
        }
      }
    }, { capture: true, passive: true });

    const onTouchFinish = (e) => {
      if (e.changedTouches) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          hudTouchIds.delete(e.changedTouches[i].identifier);
        }
      }
      syncAliveHudTouches(e);
    };

    document.addEventListener('touchend', onTouchFinish, { capture: true, passive: true });
    document.addEventListener('touchcancel', onTouchFinish, { capture: true, passive: true });
  }

  function installMapMultitouchPatches() {
    if (!map) return;

    const dragging = map.dragging;
    const d = dragging && dragging._draggable;
    if (d && !d._wmPolyMultitouchPatched) {
      d._wmPolyMultitouchPatched = true;
      const wasEnabled = !!d._enabled;
      if (wasEnabled) d.disable();

      const origOnDown = d._onDown;
      const origOnMove = d._onMove;
      const origOnUp = d._onUp;

      d._onDown = function (e) {
        if (e && e.touches) {
          const mapTouches = filterNonHudTouches(e.touches);
          if (!mapTouches.length) return;
          if (mapTouches.length === 1) {
            if (this._moving && this._wmDragTouchId === mapTouches[0].identifier) return;
            this._wmDragTouchId = mapTouches[0].identifier;
          } else {
            this._wmDragTouchId = null;
          }
          return origOnDown.call(this, makeTouchEventProxy(e, mapTouches));
        }
        this._wmDragTouchId = null;
        return origOnDown.call(this, e);
      };

      d._onMove = function (e) {
        if (e && e.touches) {
          const mapTouches = filterNonHudTouches(e.touches);
          if (!mapTouches.length) return;
          return origOnMove.call(this, makeTouchEventProxy(e, mapTouches));
        }
        return origOnMove.call(this, e);
      };

      d._onUp = function (e) {
        if (e && e.touches) {
          const mapTouches = filterNonHudTouches(e.touches);
          if (mapTouches.length > 0) {
            if (this._wmDragTouchId != null && mapTouches.some(t => t.identifier === this._wmDragTouchId)) {
              return;
            }
          }
        }
        this._wmDragTouchId = null;
        return origOnUp.call(this, e);
      };

      if (wasEnabled) d.enable();
    }

    const tz = map.touchZoom;
    if (tz && !tz._wmPolyMultitouchPatched) {
      tz._wmPolyMultitouchPatched = true;
      const wasTzEnabled = !!tz._enabled;
      if (wasTzEnabled) tz.disable();

      const origTzStart = tz._onTouchStart;
      const origTzMove = tz._onTouchMove;
      const origTzEnd = tz._onTouchEnd;

      tz._onTouchStart = function (e) {
        if (e && e.touches) {
          const mapTouches = filterNonHudTouches(e.touches);
          if (mapTouches.length !== 2) return;
          return origTzStart.call(this, makeTouchEventProxy(e, mapTouches));
        }
        return origTzStart.call(this, e);
      };

      tz._onTouchMove = function (e) {
        if (e && e.touches) {
          const mapTouches = filterNonHudTouches(e.touches);
          if (mapTouches.length !== 2) return;
          return origTzMove.call(this, makeTouchEventProxy(e, mapTouches));
        }
        return origTzMove.call(this, e);
      };

      tz._onTouchEnd = function (e) {
        if (e && e.touches) {
          const mapTouches = filterNonHudTouches(e.touches);
          if (mapTouches.length >= 2) return;
        }
        return origTzEnd.call(this, e);
      };

      if (wasTzEnabled) tz.enable();
    }
  }

  function bindMultitouchButton(btn, handler) {
    if (!btn) return;
    let lastTouchAct = 0;

    btn.addEventListener('touchstart', (e) => {
      if (btn.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      lastTouchAct = Date.now();
      btn.classList.add('is-touch-active');
      handler(e);
    }, { passive: false });

    const clearTouchActive = (e) => {
      btn.classList.remove('is-touch-active');
      if (e && e.stopPropagation) e.stopPropagation();
    };
    btn.addEventListener('touchend', clearTouchActive, { passive: true });
    btn.addEventListener('touchcancel', clearTouchActive, { passive: true });

    btn.onclick = (e) => {
      if (Date.now() - lastTouchAct < 500) return;
      handler(e);
    };
  }

  // Слои Leaflet
  let canvasRenderer = null;
  let polyLayerGroup = null;
  let activeShapeGroup = null;
  let activeShapeLayer = null; // persistent polygon/polyline при drag
  let lastActiveStyleSig = '';
  let labelsLayer = null;
  let activeLabelLayer = null;
  let activeLabelMarker = null;
  let lastActiveLabelKey = '';
  let midpointsLayer = null;
  let verticesLayer = null;
  let highlightLayerGroup = null;
  let hoveredPolyId = null;
  let hoveredAlts = [];
  let cardPolyId = null;
  let cardAlts = [];
  let isCardNoteEditing = false;
  let isCard3dOpen = false;
  let card3dRunId = 0;
  let card3dHatchEnabled = false;
  let card3dHatchStyle = 'contour-hatch'; // 'contour-hatch' | 'contours' | 'hypso-hatch' | 'ridgeline'
  let card3dHatchDensity = 5; // 1..10
  let card3dHatchSlopeColor = false;
  let card3dHatchLayer = null;
  const analysis3dCache = new Map();

  const SLOPE_BUCKET_COLORS = ['#10b981', '#f59e0b', '#f97316', '#ef4444'];

  // Кэш упрощённых геометрий и сигнатур отрисовки
  const simplifiedCache = new Map();
  const bgRenderedMap = new Map(); 

  // Реестр будущих расширений (площадь, состав леса, почва и т.д.)
  const customActions = [];
  const selectedInManager = new Set();
  let pendingExternalGeomEdit = null; // { tempPolyId, onConfirm, onCancel }

  const $ = id => document.getElementById(id);

  function showToast(text, duration = 2200) {
    if (WM.ui && WM.ui.showToast) WM.ui.showToast(text, duration);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  function fmtDistance(meters) {
    if (!meters || meters < 0.1) return '0 м';
    if (meters < 1000) return Math.round(meters) + ' м';
    const km = meters / 1000;
    return (km < 10 ? km.toFixed(2) : km.toFixed(1)) + ' км';
  }

  function clampLat(lat) {
    return Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, lat));
  }

  function normalizeLng(lng) {
    if (lng >= -180 && lng <= 180) return lng;
    const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
    return (wrapped === -180 && lng > 0) ? 180 : wrapped;
  }

  function sanitizeRing(rawPoints, maxVertices = MAX_VERTICES_PER_POLYGON) {
    if (!Array.isArray(rawPoints)) return [];
    const out = [];
    for (let i = 0; i < rawPoints.length; i++) {
      const p = rawPoints[i];
      if (!p) continue;
      let lat, lng;
      if (Array.isArray(p)) {
        // Внутренний [lat, lng] или объект
        lat = parseFloat(p[0]);
        lng = parseFloat(p[1]);
      } else {
        lat = parseFloat(p.lat);
        lng = parseFloat(p.lng !== undefined ? p.lng : p.lon);
      }
      if (!isFinite(lat) || !isFinite(lng)) continue;
      lat = clampLat(lat);
      lng = normalizeLng(lng);

      if (out.length > 0) {
        const prev = out[out.length - 1];
        if (Math.abs(prev.lat - lat) < 1e-7 && Math.abs(prev.lng - lng) < 1e-7) {
          continue;
        }
      }
      out.push({ lat, lng });
    }

    // Убираем замыкающий дубликат (если первая и последняя точка совпадают из GeoJSON)
    if (out.length > 2) {
      const first = out[0];
      const last = out[out.length - 1];
      if (Math.abs(first.lat - last.lat) < 1e-7 && Math.abs(first.lng - last.lng) < 1e-7) {
        out.pop();
      }
    }

    // Если при импорте точек больше лимита — автоматически упрощаем Douglas-Peucker
    if (out.length > maxVertices) {
      return fitRingToLimit(out, maxVertices);
    }
    return out;
  }

  function fitRingToLimit(pts, maxVertices) {
    if (pts.length <= maxVertices) return pts;
    const bbox = computeBBox(pts);
    const cosLat = Math.max(0.05, Math.cos(((bbox.s + bbox.n) * 0.5) * DEG_TO_RAD));
    const span = Math.max(bbox.n - bbox.s, (bbox.e - bbox.w) * cosLat, 1e-5);
    let tol = span * 0.0005;
    let cur = pts;
    for (let iter = 0; iter < 12 && cur.length > maxVertices; iter++) {
      cur = simplifyRingDP(pts, tol, cosLat);
      tol *= 1.8;
    }
    return cur.length > maxVertices ? cur.slice(0, maxVertices) : cur;
  }

  // Добавить рядом с getPointsHash:
  function markPolyDirty(poly) {
    if (!poly) return;
    poly._ver = (poly._ver || 0) + 1;
    poly._bbox = null;
    poly._areaM2 = undefined;
  }

  function getPolyVersion(poly) {
    if (!poly) return 0;
    if (poly._ver == null) poly._ver = 1;
    return poly._ver;
  }

  function getPointsHash(pts) {
    let h = pts.length | 0;
    for (let i = 0; i < pts.length; i++) {
      h = (Math.imul(h, 31) + Math.round(pts[i].lat * 1e5)) | 0;
      h = (Math.imul(h, 31) + Math.round(pts[i].lng * 1e5)) | 0;
    }
    return h >>> 0;
  }

  function computeBBox(pts) {
    let s = Infinity, n = -Infinity, w = Infinity, e = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const lat = pts[i].lat;
      const lng = pts[i].lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
    }
    return { s, n, w, e };
  }

  function getPolygonBBox(poly) {
    const pts = poly && poly.points;
    if (!pts || !pts.length) return null;
    const ver = getPolyVersion(poly);
    if (poly._bbox && poly._bboxVer === ver) return poly._bbox;
    poly._bbox = computeBBox(pts);
    poly._bboxVer = ver;
    return poly._bbox;
  }

  function isBBoxInBounds(bbox, paddedBounds) {
    if (!bbox || !paddedBounds) return true;
    return !(
      bbox.n < paddedBounds.getSouth() ||
      bbox.s > paddedBounds.getNorth() ||
      bbox.e < paddedBounds.getWest() ||
      bbox.w > paddedBounds.getEast()
    );
  }

  // =========================================================================
  // МНОГОМАСШТАБНОЕ УПРОЩЕНИЕ (DOUGLAS-PEUCKER) И КЛИППИНГ ОГРОМНЫХ ПОЛИГОНОВ
  // =========================================================================

  function simplifyRingDP(pts, toleranceDeg, cosLat) {
    if (!pts || pts.length <= 4 || toleranceDeg <= 0) return pts;
    const tolSq = toleranceDeg * toleranceDeg;
    const n = pts.length;
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;

    const stack = [[0, n - 1]];
    while (stack.length) {
      const [first, last] = stack.pop();
      if (last <= first + 1) continue;

      const a = pts[first];
      const b = pts[last];
      const abx = (b.lng - a.lng) * cosLat;
      const aby = b.lat - a.lat;
      const abLenSq = abx * abx + aby * aby;

      let maxDistSq = -1;
      let index = -1;

      for (let i = first + 1; i < last; i++) {
        const p = pts[i];
        const apx = (p.lng - a.lng) * cosLat;
        const apy = p.lat - a.lat;
        let distSq;
        if (abLenSq < 1e-18) {
          distSq = apx * apx + apy * apy;
        } else {
          let t = (apx * abx + apy * aby) / abLenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const dx = apx - t * abx;
          const dy = apy - t * aby;
          distSq = dx * dx + dy * dy;
        }
        if (distSq > maxDistSq) {
          maxDistSq = distSq;
          index = i;
        }
      }

      if (maxDistSq > tolSq && index !== -1) {
        keep[index] = 1;
        stack.push([first, index], [index, last]);
      }
    }

    const res = [];
    for (let i = 0; i < n; i++) {
      if (keep[i]) res.push(pts[i]);
    }
    return res.length >= 3 ? res : pts.slice(0, Math.min(3, pts.length));
  }

  function getSimplifiedRing(poly, zoom, forceFull = false) {
    const pts = poly.points;
    if (!pts || pts.length <= 4 || forceFull || !settings.lodEnabled) return pts;

    const zBucket = Math.round(zoom);
    const ver = getPolyVersion(poly);
    const cacheKey = `${poly.id}:${zBucket}:${ver}`;
    const cached = simplifiedCache.get(cacheKey);
    if (cached) return cached;

    const bbox = getPolygonBBox(poly);
    const cosLat = Math.max(0.05, Math.cos(((bbox.s + bbox.n) * 0.5) * DEG_TO_RAD));
    const pxPerDeg = (256 * Math.pow(2, zBucket)) / 360;
    // Допуск ~1.5 px на отдалении, ~0.75 px на приближении
    const tolPx = zBucket >= 14 ? 0.75 : 1.6;
    const tolDeg = tolPx / Math.max(1e-6, pxPerDeg);

    const simplified = simplifyRingDP(pts, tolDeg, cosLat);
    if (simplifiedCache.size > 600) {
      simplifiedCache.delete(simplifiedCache.keys().next().value);
    }
    simplifiedCache.set(cacheKey, simplified);
    return simplified;
  }

  // Алгоритм Сазерленда — Ходжмана для безопасной обрезки гигантских полигонов по экрану
  function clipPolygonScreenRect(screenPts, minX, minY, maxX, maxY) {
    if (!screenPts || screenPts.length < 3) return [];
    const edges = [
      {
        inside: p => p.x >= minX,
        intersect: (a, b) => {
          const dx = b.x - a.x;
          const t = Math.abs(dx) < 1e-9 ? 0 : (minX - a.x) / dx;
          return { x: minX, y: a.y + t * (b.y - a.y) };
        }
      },
      {
        inside: p => p.x <= maxX,
        intersect: (a, b) => {
          const dx = b.x - a.x;
          const t = Math.abs(dx) < 1e-9 ? 0 : (maxX - a.x) / dx;
          return { x: maxX, y: a.y + t * (b.y - a.y) };
        }
      },
      {
        inside: p => p.y >= minY,
        intersect: (a, b) => {
          const dy = b.y - a.y;
          const t = Math.abs(dy) < 1e-9 ? 0 : (minY - a.y) / dy;
          return { x: a.x + t * (b.x - a.x), y: minY };
        }
      },
      {
        inside: p => p.y <= maxY,
        intersect: (a, b) => {
          const dy = b.y - a.y;
          const t = Math.abs(dy) < 1e-9 ? 0 : (maxY - a.y) / dy;
          return { x: a.x + t * (b.x - a.x), y: maxY };
        }
      }
    ];

    let output = screenPts;
    for (let e = 0; e < 4; e++) {
      const edge = edges[e];
      const input = output;
      output = [];
      if (!input.length) break;

      let S = input[input.length - 1];
      let sIn = edge.inside(S);
      for (let i = 0; i < input.length; i++) {
        const E = input[i];
        const eIn = edge.inside(E);
        if (eIn) {
          if (!sIn) output.push(edge.intersect(S, E));
          output.push(E);
        } else if (sIn) {
          output.push(edge.intersect(S, E));
        }
        S = E;
        sIn = eIn;
      }
    }
    return output;
  }

  function clipSegmentScreenRect(p1, p2, minX, minY, maxX, maxY) {
    const res = L.LineUtil.clipSegment(
      L.point(p1.x, p1.y),
      L.point(p2.x, p2.y),
      L.bounds([minX, minY], [maxX, maxY])
    );
    return res ? [res[0], res[1]] : null;
  }


  function preparePolyForRender(poly, zoom, forceFull) {
    const pts = poly.points;
    if (!pts || pts.length < 2) return { latlngs: [], holes: [], wasClipped: false };

    const simplified = getSimplifiedRing(poly, zoom, forceFull);
    const bbox = getPolygonBBox(poly);
    const cosLat = Math.max(0.05, Math.cos(((bbox.s + bbox.n) * 0.5) * DEG_TO_RAD));
    const pxPerDegLng = (256 * Math.pow(2, zoom)) / 360;
    const pxW = (bbox.e - bbox.w) * pxPerDegLng;
    const pxH = ((bbox.n - bbox.s) * pxPerDegLng) / cosLat;

    const size = map.getSize();
    const pad = Math.round(Math.max(size.x, size.y) * 0.5);
    const maxSafeSpan = Math.max(size.x, size.y) * 2.5;

    if (pxW <= maxSafeSpan && pxH <= maxSafeSpan) {
      return {
        latlngs: simplified,
        holes: Array.isArray(poly.holes) && poly.holes.length ? poly.holes : [],
        wasClipped: false
      };
    }

    // Гигантский полигон: безопасный клиппинг
    const minX = -pad, minY = -pad, maxX = size.x + pad, maxY = size.y + pad;

    if (simplified.length === 2) {
      const sp1 = map.latLngToContainerPoint(simplified[0]);
      const sp2 = map.latLngToContainerPoint(simplified[1]);
      const clippedSeg = clipSegmentScreenRect(sp1, sp2, minX, minY, maxX, maxY);
      if (!clippedSeg) return { latlngs: [], holes: [], wasClipped: true };
      return {
        latlngs: clippedSeg.map(pt => {
          const ll = map.containerPointToLatLng(pt);
          return [ll.lat, ll.lng];
        }),
        holes: [],
        wasClipped: true
      };
    }

    const screenPts = simplified.map(p => {
      const pt = map.latLngToContainerPoint(p);
      return { x: pt.x, y: pt.y };
    });
    const clipped = clipPolygonScreenRect(screenPts, minX, minY, maxX, maxY);
    if (clipped.length < 3) return { latlngs: [], holes: [], wasClipped: true };

    const outerLL = clipped.map(pt => {
      const ll = map.containerPointToLatLng(L.point(pt.x, pt.y));
      return [ll.lat, ll.lng];
    });

    const clippedHoles = [];
    if (Array.isArray(poly.holes) && poly.holes.length) {
      for (const h of poly.holes) {
        if (!h || h.length < 3) continue;
        const hScr = h.map(p => {
          const pt = map.latLngToContainerPoint(p);
          return { x: pt.x, y: pt.y };
        });
        const cH = clipPolygonScreenRect(hScr, minX, minY, maxX, maxY);
        if (cH.length >= 3) {
          clippedHoles.push(cH.map(pt => {
            const ll = map.containerPointToLatLng(L.point(pt.x, pt.y));
            return [ll.lat, ll.lng];
          }));
        }
      }
    }

    return { latlngs: outerLL, holes: clippedHoles, wasClipped: true };
  }

  function computeRingCentroidLL(ring) {
    if (!ring || !ring.length) return null;
    const n = ring.length;
    const getLat = p => (p.lat !== undefined ? p.lat : p[0]);
    const getLng = p => (p.lng !== undefined ? p.lng : p[1]);

    if (n < 3) {
      let sLat = 0, sLng = 0;
      for (let i = 0; i < n; i++) {
        sLat += getLat(ring[i]);
        sLng += getLng(ring[i]);
      }
      return L.latLng(sLat / n, sLng / n);
    }

    const lat0 = getLat(ring[0]);
    const lng0 = getLng(ring[0]);
    let minLat = lat0, maxLat = lat0, minLng = lng0, maxLng = lng0;
    let area = 0, cx = 0, cy = 0;

    for (let i = 0; i < n; i++) {
      const p1 = ring[i];
      const p2 = ring[(i + 1) % n];
      const y1 = getLat(p1) - lat0;
      const x1 = getLng(p1) - lng0;
      const y2 = getLat(p2) - lat0;
      const x2 = getLng(p2) - lng0;

      const curLat = lat0 + y1;
      const curLng = lng0 + x1;
      if (curLat < minLat) minLat = curLat;
      if (curLat > maxLat) maxLat = curLat;
      if (curLng < minLng) minLng = curLng;
      if (curLng > maxLng) maxLng = curLng;

      const cross = x1 * y2 - x2 * y1;
      area += cross;
      cx += (x1 + x2) * cross;
      cy += (y1 + y2) * cross;
    }

    area *= 0.5;
    if (Math.abs(area) >= 1e-16) {
      const cLat = lat0 + cy / (6 * area);
      const cLng = lng0 + cx / (6 * area);
      if (
        isFinite(cLat) && isFinite(cLng) &&
        cLat >= minLat - 1e-9 && cLat <= maxLat + 1e-9 &&
        cLng >= minLng - 1e-9 && cLng <= maxLng + 1e-9
      ) {
        return L.latLng(cLat, cLng);
      }
    }

    return L.latLng((minLat + maxLat) * 0.5, (minLng + maxLng) * 0.5);
  }

  function computePolygonPerimeterM(pts) {
    if (!pts || pts.length < 2) return 0;
    let total = 0;
    const count = pts.length >= 3 ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      total += L.latLng(a.lat, a.lng).distanceTo([b.lat, b.lng]);
    }
    return total;
  }

  function computeRingAreaM2(pts) {
    if (!pts || pts.length < 3) return 0;
    const R = 6378137;
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      area += ((p2.lng - p1.lng) * DEG_TO_RAD) *
        (2 + Math.sin(p1.lat * DEG_TO_RAD) + Math.sin(p2.lat * DEG_TO_RAD));
    }
    return Math.abs(area * R * R * 0.5);
  }

  function computePolygonAreaM2(poly) {
    if (!poly || !poly.points || poly.points.length < 3) return 0;
    const ver = getPolyVersion(poly);
    if (poly._areaM2 !== undefined && poly._areaVer === ver) return poly._areaM2;
    let area = computeRingAreaM2(poly.points);
    if (Array.isArray(poly.holes)) {
      for (let i = 0; i < poly.holes.length; i++) {
        area -= computeRingAreaM2(poly.holes[i]);
      }
    }
    poly._areaM2 = Math.max(0, area);
    poly._areaVer = ver;
    return poly._areaM2;
  }

  function fmtArea(m2) {
    if (!m2 || m2 < 1) return '0 м²';
    if (m2 < 10000) return Math.round(m2) + ' м²';
    if (m2 < 1000000) return (m2 / 10000).toFixed(2) + ' га';
    return (m2 / 1000000).toFixed(2) + ' км²';
  }

  function pointInRing(lat, lng, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const yi = pts[i].lat, xi = pts[i].lng;
      const yj = pts[j].lat, xj = pts[j].lng;
      if (((yi > lat) !== (yj > lat)) &&
          (lng < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-18) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }


  function distToPolygonEdgePx(ptPx, pts, zoom, latlng, tolDeg) {
    let minD = Infinity;
    const n = pts.length;
    if (n < 2) return minD;
    const minLat = latlng.lat - tolDeg, maxLat = latlng.lat + tolDeg;
    const minLng = latlng.lng - tolDeg, maxLng = latlng.lng + tolDeg;
    let prevPt = null;
    let prevIdx = -1;

    for (let i = 0; i < n; i++) {
      const p1 = pts[i];
      const nextIdx = (i + 1) % n;
      const p2 = pts[nextIdx];
      if ((p1.lat < minLat && p2.lat < minLat) || (p1.lat > maxLat && p2.lat > maxLat) ||
          (p1.lng < minLng && p2.lng < minLng) || (p1.lng > maxLng && p2.lng > maxLng)) {
        continue;
      }
      const a = (prevIdx === i && prevPt) ? prevPt : map.project(p1, zoom);
      const b = map.project(p2, zoom);
      prevPt = b;
      prevIdx = nextIdx;
      const d = L.LineUtil.pointToSegmentDistance(ptPx, a, b);
      if (d < minD) minD = d;
    }
    return minD;
  }

  function hitTestPolygons(latlng, options = {}) {
    if (!map || !settings.clickable || isOpen) return [];
    const { strictScreenFit = false } = options;
    const zoom = map.getZoom();
    const tolPx = (WM.config && WM.config.HIT_TOLERANCE_PX) ? WM.config.HIT_TOLERANCE_PX : 14;
    const tolDeg = tolPx * 360 / (256 * Math.pow(2, zoom));
    const pxPerDegLng = (256 * Math.pow(2, zoom)) / 360;

    const inside = [];
    const near = [];
    let pProj = null;

    for (let i = 0; i < polygons.length; i++) {
      const poly = polygons[i];
      if (poly.hidden || poly.clickable === false || !poly.points || poly.points.length < 3) continue;
      const minZ = poly.minZoom != null ? poly.minZoom : settings.minDisplayZoom;
      if (zoom < minZ) continue;

      const b = getPolygonBBox(poly);
      if (!b) continue;
      if (latlng.lat < b.s - tolDeg || latlng.lat > b.n + tolDeg ||
          latlng.lng < b.w - tolDeg || latlng.lng > b.e + tolDeg) continue;

      const cosLat = Math.max(0.05, Math.cos(((b.s + b.n) * 0.5) * DEG_TO_RAD));
      const maxPx = Math.max((b.e - b.w) * pxPerDegLng, ((b.n - b.s) * pxPerDegLng) / cosLat);
      if (strictScreenFit && maxPx < 8) continue;

      // Внутри hitTestPolygons, перед pointInPolygonObj:
      const testPts = zoom >= 18 ? poly.points : getSimplifiedRing(poly, zoom);
      const insideOuter = pointInRing(latlng.lat, latlng.lng, testPts);
      let isInside = insideOuter;
      if (isInside && Array.isArray(poly.holes)) {
        for (let h = 0; h < poly.holes.length; h++) {
          if (poly.holes[h].length >= 3 && pointInRing(latlng.lat, latlng.lng, poly.holes[h])) {
            isInside = false;
            break;
          }
        }
      }

      if (isInside) {
        inside.push({ poly, area: computePolygonAreaM2(poly) });
      } else if (!strictScreenFit) {
        if (!pProj) pProj = map.project(latlng, zoom);
        if (maxPx < 4) {
          const cProj = map.project([(b.s + b.n) * 0.5, (b.w + b.e) * 0.5], zoom);
          const dc = pProj.distanceTo(cProj);
          if (dc <= tolPx) near.push({ poly, d: dc });
        } else {
          const d = distToPolygonEdgePx(pProj, testPts, zoom, latlng, tolDeg * 1.6);
          if (d <= tolPx) near.push({ poly, d });
        }
      }


    }

    inside.sort((a, b) => a.area - b.area);
    near.sort((a, b) => a.d - b.d);
    return inside.map(x => x.poly).concat(near.map(x => x.poly));
  }

  // =========================================================================
  // МОДЕЛЬ ДАННЫХ И ХРАНИЛИЩЕ
  // =========================================================================

  const polyPhotosMem = new Map();
  const WM_MAX_PHOTO_BYTES = 1.9 * 1024 * 1024;

  function normalizePolyTags(rawTags) {
    if (!rawTags) return [];
    const arr = Array.isArray(rawTags) ? rawTags : [rawTags];
    const out = [];
    const seen = new Set();

    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (item == null) continue;

      let id = null;
      let title = '';

      if (typeof item === 'string' || typeof item === 'number') {
        const str = String(item).trim();
        if (!str) continue;
        const mColon = str.match(/^(\d+)\s*[:\-–—]\s*(.+)$/);
        const mParen = str.match(/^(.+?)\s*\(\s*#?(\d+)\s*\)$/);
        const mNum = str.match(/^#?(\d+)$/);
        if (mColon) {
          id = parseInt(mColon[1], 10);
          title = mColon[2].trim();
        } else if (mParen) {
          title = mParen[1].trim();
          id = parseInt(mParen[2], 10);
        } else if (mNum) {
          id = parseInt(mNum[1], 10);
          title = `Тэг #${id}`;
        } else {
          title = str;
        }
      } else if (typeof item === 'object') {
        const rawId = item.id !== undefined ? item.id : (item.tag_id !== undefined ? item.tag_id : item.category_id);
        if (rawId != null && /^\d+$/.test(String(rawId).trim())) {
          const parsed = parseInt(String(rawId).trim(), 10);
          if (parsed > 0) id = parsed;
        }
        title = String(item.title ?? item.name ?? item.label ?? '').trim();
        if (!title && id) title = `Тэг #${id}`;
      }

      if (!title) continue;
      if (!isFinite(id) || id <= 0) id = null;
      title = title.slice(0, 80);

      const dedupKey = id ? `id:${id}` : `t:${title.toLowerCase()}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      out.push({ id, title });
      if (out.length >= 60) break;
    }

    return out;
  }

  function normalizeCategoryIconUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const s = rawUrl.replace(/^http:\/\//i, 'https://').trim();
    if (/\/00\.png(\?|$)/i.test(s)) return '';
    return s;
  }

  function fmtCategoryAmount(n) {
    const num = Number(n) || 0;
    if (num <= 0) return '';
    if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (num >= 1000) return (num / 1000).toFixed(num >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(num);
  }

  function loadPersistedServerCategories() {
    if (serverCategoriesCache !== null) return serverCategoriesCache;
    serverCategoriesCache = [];
    try {
      const raw = localStorage.getItem(CATEGORIES_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.items)) serverCategoriesCache = parsed.items;
      }
    } catch (e) {}
    return serverCategoriesCache;
  }

  function persistServerCategories(newItems) {
    if (!Array.isArray(newItems) || !newItems.length) return;
    const base = loadPersistedServerCategories();
    const byKey = new Map();
    const put = (it) => {
      if (!it || !it.title) return;
      const key = it.id ? `id:${it.id}` : `t:${it.title.toLowerCase()}`;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, {
          id: it.id || null,
          title: it.title,
          amount: Number(it.amount) || 0,
          icon: it.icon || ''
        });
      } else {
        if ((Number(it.amount) || 0) > (Number(prev.amount) || 0)) prev.amount = Number(it.amount);
        if (it.icon && !prev.icon) prev.icon = it.icon;
      }
    };
    base.forEach(put);
    newItems.forEach(put);
    const merged = Array.from(byKey.values())
      .sort((a, b) => (b.amount || 0) - (a.amount || 0))
      .slice(0, 450);
    serverCategoriesCache = merged;
    try {
      localStorage.setItem(CATEGORIES_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: merged }));
    } catch (e) {}
  }

  function getCachedWmTagSuggestions(query) {
    const q = (query || '').trim().toLowerCase();
    const pool = new Map();
    const pushTag = (t) => {
      if (!t || !t.title) return;
      const id = t.id ? Number(t.id) : null;
      const key = id ? `id:${id}` : `t:${t.title.toLowerCase()}`;
      if (!pool.has(key)) {
        pool.set(key, {
          id,
          title: t.title,
          kw: t.kw || '',
          amount: Number(t.amount) || 0,
          icon: t.icon || ''
        });
      } else {
        const cur = pool.get(key);
        if (t.kw && !cur.kw) cur.kw = t.kw;
        if ((Number(t.amount) || 0) > (cur.amount || 0)) cur.amount = Number(t.amount);
        if (t.icon && !cur.icon) cur.icon = t.icon;
      }
    };

    loadPersistedServerCategories().forEach(pushTag);
    WM_CATEGORIES_CATALOG.forEach(pushTag);

    for (let i = 0; i < polygons.length; i++) {
      const tags = polygons[i] && polygons[i].tags;
      if (Array.isArray(tags)) tags.forEach(pushTag);
    }

    try {
      if (WM.cache && WM.cache.objects) {
        let scanned = 0;
        for (const obj of WM.cache.objects.values()) {
          if (obj && Array.isArray(obj.tags) && obj.tags.length) {
            normalizePolyTags(obj.tags).forEach(pushTag);
          }
          if (++scanned > 400) break;
        }
      }
      if (WM.wmWrite && typeof WM.wmWrite.getCachedTags === 'function') {
        const ext = WM.wmWrite.getCachedTags(q);
        if (Array.isArray(ext)) normalizePolyTags(ext).forEach(pushTag);
      }
      if (WM.loader && typeof WM.loader.getAllTags === 'function') {
        const ext2 = WM.loader.getAllTags();
        if (Array.isArray(ext2)) normalizePolyTags(ext2).forEach(pushTag);
      }
    } catch (e) {}

    const all = Array.from(pool.values());
    all.sort((a, b) => (b.amount || 0) - (a.amount || 0));
    if (!q) return all;

    const cleanQ = q.replace(/^#/, '');
    const matches = [];
    for (let i = 0; i < all.length; i++) {
      const tag = all[i];
      const matchTitle = tag.title.toLowerCase().includes(q);
      const matchKw = tag.kw && tag.kw.toLowerCase().includes(q);
      const matchId = tag.id != null && cleanQ && String(tag.id).includes(cleanQ);
      if (matchTitle || matchKw || matchId) {
        matches.push(tag);
      }
    }
    return matches;
  }

  async function requestCategoryGetAll({ query = '', page = 1, language = 'ru', signal = null, force = false } = {}) {
    const q = (query || '').trim();
    const lang = (language || 'ru').trim().toLowerCase() || 'ru';
    const cacheKey = `${lang}::${q.toLowerCase()}`;

    if (!force && page === 1 && catQueryCache.has(cacheKey)) {
      return catQueryCache.get(cacheKey);
    }

    let parsed = [];
    let found = 0;

    if (WM.api && typeof WM.api.getCategories === 'function') {
      const apiRes = await WM.api.getCategories(q, page, lang);
      if (signal && signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const rawCats = Array.isArray(apiRes && apiRes.categories) ? apiRes.categories : [];
      parsed = rawCats.map(it => ({
        id: isFinite(Number(it.id)) && Number(it.id) > 0 ? Number(it.id) : null,
        title: String(it.title || it.name || '').trim().slice(0, 80),
        amount: Number(it.amount) || 0,
        icon: normalizeCategoryIconUrl(it.icon)
      })).filter(it => it.title);
      found = Number(apiRes && apiRes.found) || parsed.length;
    } else {
      throw new Error('WM.api.getCategories недоступен');
    }

    const prevEntry = (page > 1 && catQueryCache.has(cacheKey)) ? catQueryCache.get(cacheKey) : null;

    const mergedMap = new Map();
    const addItem = (item) => {
      const k = item.id ? `id:${item.id}` : `t:${item.title.toLowerCase()}`;
      if (!mergedMap.has(k)) mergedMap.set(k, item);
    };
    if (prevEntry && Array.isArray(prevEntry.items)) prevEntry.items.forEach(addItem);
    parsed.forEach(addItem);

    const items = Array.from(mergedMap.values());
    const entry = {
      items,
      found,
      page,
      done: items.length >= found || parsed.length === 0
    };
    catQueryCache.set(cacheKey, entry);
    persistServerCategories(parsed);
    return entry;
  }

  async function fetchServerCategories(onDone, opts = {}) {
    if (isFetchingCategories && !opts.force) return;
    isFetchingCategories = true;
    try {
      const active = getActivePolygon();
      const lang = (opts.language || (active && active.language) || 'ru').toLowerCase();
      const entry = await requestCategoryGetAll({
        query: opts.query || '',
        page: 1,
        language: lang,
        force: true
      });
      if (entry.items.length) {
        showToast(`🏷️ Загружено категорий с Wikimapia: ${entry.items.length} из ${entry.found}`);
      } else {
        showToast('Категории не найдены');
      }
    } catch (e) {
      showToast('⚠️ Не удалось загрузить список с сервера — доступен встроенный список');
    } finally {
      isFetchingCategories = false;
      if (typeof onDone === 'function') onDone();
    }
  }

  async function compressPolyPhoto(file) {
    if (WM.wmWrite && typeof WM.wmWrite.compressImageForWikimapia === 'function') {
      const res = await WM.wmWrite.compressImageForWikimapia(file);
      if (res instanceof Blob) return res;
      if (res && res.blob instanceof Blob) return res.blob;
    }

    const bitmap = await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Не удалось прочитать изображение «${file.name || 'фото'}»`));
      };
      img.src = url;
    });

    const maxSide = 2048;
    let w = bitmap.naturalWidth || bitmap.width || 1;
    let h = bitmap.naturalHeight || bitmap.height || 1;
    if (w > maxSide || h > maxSide) {
      const k = maxSide / Math.max(w, h);
      w = Math.max(1, Math.round(w * k));
      h = Math.max(1, Math.round(h * k));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);

    const qualities = [0.9, 0.8, 0.7, 0.58, 0.45];
    let blob = null;
    for (let i = 0; i < qualities.length; i++) {
      blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', qualities[i]));
      if (blob && blob.size <= WM_MAX_PHOTO_BYTES) break;
    }
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error('Не удалось сжать изображение в JPEG');
    return blob;
  }

  async function loadPolyPhotos(polyId) {
    if (!polyId) return [];
    return polyPhotosMem.get(polyId) || [];
  }

  async function addPolyPhotos(polyId, files, onProgress) {
    if (!polyId || !Array.isArray(files) || !files.length) return [];
    const list = polyPhotosMem.get(polyId) || [];
    for (let i = 0; i < files.length; i++) {
      if (typeof onProgress === 'function') onProgress(i + 1, files.length);
      const file = files[i];
      const blob = await compressPolyPhoto(file);
      const previewUrl = URL.createObjectURL(blob);
      list.push({
        id: `ph_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
        polyId,
        name: file.name || `photo_${i + 1}.jpg`,
        blob,
        size: blob.size,
        previewUrl,
        wmPhotoId: null
      });
    }
    polyPhotosMem.set(polyId, list);
    return list;
  }

  async function removePolyPhoto(polyId, photoId) {
    const list = polyPhotosMem.get(polyId);
    if (!list) return;
    const idx = list.findIndex(x => x.id === photoId);
    if (idx === -1) return;
    const [removed] = list.splice(idx, 1);
    if (removed && removed.previewUrl) {
      try { URL.revokeObjectURL(removed.previewUrl); } catch (e) {}
    }
    if (!list.length) polyPhotosMem.delete(polyId);
  }

  function deleteAllPhotosForPoly(polyId) {
    const list = polyPhotosMem.get(polyId);
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].previewUrl) {
        try { URL.revokeObjectURL(list[i].previewUrl); } catch (e) {}
      }
    }
    polyPhotosMem.delete(polyId);
  }

  async function publishPolygonToWikimapia(poly, onStatus, opts = {}) {
    const status = (msg) => { if (typeof onStatus === 'function') onStatus(msg); };
    if (!poly || !Array.isArray(poly.points) || poly.points.length < 3) {
      throw new Error('Для публикации полигона нужно минимум 3 вершины');
    }
    const wmWrite = WM.wmWrite;
    if (!wmWrite) {
      throw new Error('Модуль записи Wikimapia (js/wmWrite.js) не загружен');
    }
    const isAuth = typeof wmWrite.isAuthenticated === 'function'
      ? wmWrite.isAuthenticated()
      : (typeof wmWrite.isAuthorized === 'function' ? wmWrite.isAuthorized() : false);
    if (!isAuth) {
      throw new Error('Сначала войдите в аккаунт Wikimapia');
    }

    let placeId = poly.wmPlaceId ? Number(poly.wmPlaceId) : null;
    let isNewObject = false;
    const lang = poly.language || 'ru';

    const normTags = normalizePolyTags(poly.tags);
    const tagIds = normTags.map(t => t.id).filter(n => isFinite(n) && n > 0);
    const payload = {
      place_id: placeId || 0,
      title: (poly.name || 'Новый объект').trim(),
      description: poly.description || '',
      polygon: poly.points.map(pt => ({ lat: pt.lat, lng: pt.lng })),
      tags_ids: tagIds,
      is_building: poly.isBuilding ? 1 : 0,
      language: lang,
      wikipedia: poly.wikipedia || '',
      street_id: poly.streetId || '',
      street_name: poly.streetName || '',
      building_number: poly.buildingNumber || ''
    };

    if (!placeId) {
      const createFn = wmWrite.create_place || wmWrite.createPlace;
      if (typeof createFn !== 'function') {
        throw new Error('В модуле wmWrite отсутствует метод создания объекта');
      }
      status('⏳ Отправка полигона на Wikimapia…');
      const res = await createFn.call(wmWrite, payload);
      placeId = Number(res && (res.id || res.placeId || res.object_id || res));
      if (!isFinite(placeId) || placeId <= 0) {
        throw new Error('Сервер не вернул ID созданного объекта');
      }
      poly.wmPlaceId = placeId;
      poly.wmPublishedAt = Date.now();
      poly.updatedAt = Date.now();
      isNewObject = true;
      saveStoredPolygons(true);
      notifyChange('wm-published', poly.id);
    } else if (opts.updateExisting) {
      const editFn = wmWrite.edit_place || wmWrite.editPlace;
      if (typeof editFn === 'function') {
        status(`⏳ Обновление объекта #${placeId} на Wikimapia…`);
        await editFn.call(wmWrite, placeId, payload);
        poly.updatedAt = Date.now();
        saveStoredPolygons(true);
      }
    }

    const photos = await loadPolyPhotos(poly.id);
    const pending = photos.filter(p => !p.wmPhotoId && p.blob);
    let uploadedPhotos = 0;

    if (pending.length) {
      const uploadFn = wmWrite.upload_photo || wmWrite.uploadPhoto;
      if (typeof uploadFn !== 'function') {
        throw new Error('В модуле wmWrite отсутствует метод загрузки фото');
      }
      for (let i = 0; i < pending.length; i++) {
        status(`⏳ Загрузка фото ${i + 1} из ${pending.length}…`);
        const ph = pending[i];
        const upRes = await uploadFn.call(wmWrite, placeId, ph.blob, { skipCompression: true });
        const first = Array.isArray(upRes) ? upRes[0] : upRes;
        ph.wmPhotoId = (first && (first.id || first.photoId)) ? String(first.id || first.photoId) : 'uploaded';
        uploadedPhotos++;
      }
    }

    if (WM.api && typeof WM.api.invalidatePlace === 'function') {
      WM.api.invalidatePlace(placeId);
    }
    if (WM.api && typeof WM.api.place === 'function') {
      status(`⏳ Обновление объекта #${placeId} на карте…`);
      try {
        const fresh = await WM.api.place(placeId, lang, true);
        if (fresh && WM.cache && typeof WM.cache.upsertPlaceFromDetail === 'function') {
          WM.cache.upsertPlaceFromDetail(placeId, fresh, poly.points, { preferFallbackPts: true, lang });
        }
        if (WM.view && typeof WM.view.refreshObjectGeometry === 'function') {
          WM.view.refreshObjectGeometry(placeId);
        } else if (WM.view && typeof WM.view.render === 'function') {
          WM.view.render();
        }
      } catch (e) {}
    }

    return { placeId, isNewObject, uploadedPhotos };
  }

  function createPolygonObject(opts = {}) {
    const idx = polygons.length + 1;
    const color = opts.color || PRESET_COLORS[(polygons.length) % PRESET_COLORS.length];
    const now = Date.now();
    return {
      id: opts.id || ('poly_' + now + '_' + Math.floor(Math.random() * 10000)),
      name: (typeof opts.name === 'string' && opts.name.trim()) ? opts.name.trim().slice(0, 80) : `Полигон ${idx}`,
      points: Array.isArray(opts.points) ? opts.points : [],
      holes: Array.isArray(opts.holes) ? opts.holes : [],
      style: {
        ...DEFAULT_STYLE,
        color,
        ...(opts.style || {})
      },
      hidden: !!opts.hidden,
      clickable: opts.clickable !== false,
      minZoom: opts.minZoom != null ? opts.minZoom : null,
      category: opts.category || 'default',
      notes: typeof opts.notes === 'string' ? opts.notes.slice(0, MAX_NOTE_LENGTH) : '',
      description: typeof opts.description === 'string' ? opts.description.slice(0, 5000) : '',
      tags: normalizePolyTags(opts.tags),
      isBuilding: !!opts.isBuilding,
      language: typeof opts.language === 'string' && opts.language.trim() ? opts.language.trim() : 'ru',
      wikipedia: typeof opts.wikipedia === 'string' ? opts.wikipedia.slice(0, 500) : '',
      streetId: opts.streetId != null ? String(opts.streetId) : '',
      streetName: typeof opts.streetName === 'string' ? opts.streetName.slice(0, 120) : '',
      buildingNumber: typeof opts.buildingNumber === 'string' ? opts.buildingNumber.slice(0, 32) : '',
      wmPlaceId: opts.wmPlaceId ? Number(opts.wmPlaceId) : null,
      wmPublishedAt: opts.wmPublishedAt ? Number(opts.wmPublishedAt) : null,
      analytics: opts.analytics || null, // резерв под площадь / состав леса / отчёты
      createdAt: opts.createdAt || now,
      updatedAt: opts.updatedAt || now
    };
  }

  function normalizePolygonRecord(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const pts = sanitizeRing(raw.points || []);
    const holes = Array.isArray(raw.holes)
      ? raw.holes.map(h => sanitizeRing(h)).filter(h => h.length >= 3)
      : [];

    const color = (raw.style && raw.style.color) || raw.color || PRESET_COLORS[idx % PRESET_COLORS.length];
    const st = {
      color,
      strokeColor: (raw.style && raw.style.strokeColor) || null,
      weight: clampNum(raw.style?.weight ?? raw.weight, 0.5, 10, DEFAULT_STYLE.weight),
      strokeOpacity: clampNum(raw.style?.strokeOpacity ?? raw.strokeOpacity, 0.05, 1, DEFAULT_STYLE.strokeOpacity),
      fillOpacity: clampNum(raw.style?.fillOpacity ?? raw.fillOpacity, 0, 0.9, DEFAULT_STYLE.fillOpacity),
      dashArray: typeof raw.style?.dashArray === 'string' ? raw.style.dashArray : ''
    };

    return createPolygonObject({
      id: raw.id ? String(raw.id) : undefined,
      name: (typeof raw.name === 'string' && raw.name.trim()) ? raw.name.trim() : `Полигон ${idx + 1}`,
      points: pts,
      holes,
      style: st,
      hidden: !!raw.hidden,
      clickable: raw.clickable !== false,
      minZoom: raw.minZoom != null ? clampNum(raw.minZoom, 3, 18, null) : null,
      category: raw.category || 'default',
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, MAX_NOTE_LENGTH) : '',
      description: typeof raw.description === 'string' ? raw.description.slice(0, 5000) : '',
      tags: normalizePolyTags(raw.tags),
      isBuilding: !!raw.isBuilding,
      language: typeof raw.language === 'string' && raw.language.trim() ? raw.language.trim() : 'ru',
      wikipedia: typeof raw.wikipedia === 'string' ? raw.wikipedia.slice(0, 500) : '',
      streetId: raw.streetId != null ? String(raw.streetId) : '',
      streetName: typeof raw.streetName === 'string' ? raw.streetName.slice(0, 120) : '',
      buildingNumber: typeof raw.buildingNumber === 'string' ? raw.buildingNumber.slice(0, 32) : '',
      wmPlaceId: raw.wmPlaceId ? Number(raw.wmPlaceId) : null,
      wmPublishedAt: raw.wmPublishedAt ? Number(raw.wmPublishedAt) : null,
      analytics: raw.analytics || null,
      createdAt: Number(raw.createdAt) || Date.now(),
      updatedAt: Number(raw.updatedAt) || Date.now()
    });
  }

  function clampNum(v, min, max, fallback) {
    const n = parseFloat(v);
    if (!isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        settings = {
          minDisplayZoom: clampNum(p.minDisplayZoom, 3, 16, DEFAULT_SETTINGS.minDisplayZoom),
          showLabels: p.showLabels !== false,
          lodEnabled: p.lodEnabled !== false,
          clickable: true
        };
      }
    } catch (e) {}
  }

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {}
  }

  function loadStoredPolygons() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          polygons = parsed.map((p, idx) => normalizePolygonRecord(p, idx)).filter(Boolean);
        }
      }
    } catch (e) {
      polygons = [];
    }
    if (polygons.length > MAX_POLYGONS) {
      polygons = polygons.slice(0, MAX_POLYGONS);
    }
    activePolyId = polygons.length ? polygons[0].id : null;
  }

  function saveStoredPolygons(immediate = false) {
    clearTimeout(saveTimer);
    const write = () => {
      saveTimer = 0;
      try {
        const clean = polygons.map(p => ({
          id: p.id,
          name: p.name,
          points: p.points,
          holes: p.holes && p.holes.length ? p.holes : undefined,
          style: p.style,
          hidden: p.hidden || undefined,
          clickable: p.clickable === false ? false : undefined,
          minZoom: p.minZoom != null ? p.minZoom : undefined,
          category: p.category !== 'default' ? p.category : undefined,
          notes: p.notes || undefined,
          description: p.description || undefined,
          tags: p.tags && p.tags.length ? p.tags : undefined,
          isBuilding: p.isBuilding || undefined,
          language: p.language && p.language !== 'ru' ? p.language : undefined,
          wikipedia: p.wikipedia || undefined,
          streetId: p.streetId || undefined,
          streetName: p.streetName || undefined,
          buildingNumber: p.buildingNumber || undefined,
          wmPlaceId: p.wmPlaceId || undefined,
          wmPublishedAt: p.wmPublishedAt || undefined,
          analytics: p.analytics || undefined,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt
        }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
      } catch (e) {
        showToast('⚠️ Память переполнена — не удалось сохранить полигоны');
      }
    };
    if (immediate) write();
    else saveTimer = setTimeout(write, 250);
  }

  function notifyChange(action, id = null) {
    try {
      window.dispatchEvent(new CustomEvent('wm:polygons-change', {
        detail: { action, id, count: polygons.length }
      }));
    } catch (e) {}
  }

  function getActivePolygon() {
    if (!polygons.length) return null;
    let found = polygons.find(p => p.id === activePolyId);
    if (!found) {
      found = polygons[0];
      activePolyId = found.id;
    }
    return found;
  }

  function getActiveOrCreatePolygon() {
    let p = getActivePolygon();
    if (!p) {
      p = createPolygonObject();
      polygons.push(p);
      activePolyId = p.id;
    }
    return p;
  }

  // =========================================================================
  // ОТРИСОВКА НА КАРТЕ (LOD, СТИЛИ, ВЕРШИНЫ, СЕРЕДИНЫ РЕБЕР)
  // =========================================================================


  function getEffectiveStyle(poly) {
    const s = poly.style || DEFAULT_STYLE;
    return {
      color: s.strokeColor || s.color || DEFAULT_STYLE.color,
      fillColor: s.color || DEFAULT_STYLE.color,
      weight: s.weight ?? DEFAULT_STYLE.weight,
      opacity: s.strokeOpacity ?? DEFAULT_STYLE.strokeOpacity,
      fillOpacity: s.fillOpacity ?? DEFAULT_STYLE.fillOpacity,
      dashArray: s.dashArray || null
    };
  }

 function renderActiveShapeOnly() {
    if (!activeShapeGroup || !map) return;
    
    if (!isOpen) {
      if (activeShapeLayer) {
        activeShapeGroup.clearLayers();
        activeShapeLayer = null;
        lastActiveStyleSig = '';
      }
      if (activeLabelLayer) {
        activeLabelLayer.clearLayers();
        activeLabelMarker = null;
        lastActiveLabelKey = '';
      }
      return;
    }

    const active = getActivePolygon();
    if (!active || active.hidden || !active.points || active.points.length < 2) {
      if (activeShapeLayer) {
        activeShapeGroup.clearLayers();
        activeShapeLayer = null;
        lastActiveStyleSig = '';
      }
      if (activeLabelLayer) {
        activeLabelLayer.clearLayers();
        activeLabelMarker = null;
        lastActiveLabelKey = '';
      }
      return;
    }

    if (canvasRenderer && canvasRenderer._map && !map._animatingZoom && map.dragging && map.dragging.moving && map.dragging.moving()) {
      canvasRenderer._update();
    }

    const zoom = map.getZoom();
    const prep = preparePolyForRender(active, zoom, isEditing);
    if (!prep.latlngs.length) {
      activeShapeGroup.clearLayers();
      activeShapeLayer = null;
      lastActiveStyleSig = '';
      if (activeLabelLayer) {
        activeLabelLayer.clearLayers();
        activeLabelMarker = null;
        lastActiveLabelKey = '';
      }
      return;
    }



    const st = getEffectiveStyle(active);
    const isClosedPoly = prep.latlngs.length >= 3 && active.points.length >= 3;
    const rings = prep.holes.length ? [prep.latlngs, ...prep.holes] : prep.latlngs;

    const needsPolygon = isClosedPoly;
    const existingIsPolygon = activeShapeLayer instanceof L.Polygon;

    const styleSig = `${needsPolygon ? 1 : 0}|${st.color}|${st.fillColor}|${st.weight}|${st.opacity}|${st.fillOpacity}|${st.dashArray || ''}`;
    if (activeShapeLayer && activeShapeGroup.hasLayer(activeShapeLayer) && needsPolygon === existingIsPolygon) {
      activeShapeLayer.setLatLngs(rings);
      if (styleSig !== lastActiveStyleSig) {
        lastActiveStyleSig = styleSig;
        activeShapeLayer.setStyle(needsPolygon ? {
          color: st.color,
          fillColor: st.fillColor,
          weight: st.weight,
          opacity: st.opacity,
          fillOpacity: st.fillOpacity,
          dashArray: st.dashArray
        } : {
          color: st.color,
          weight: Math.max(2, st.weight),
          opacity: st.opacity,
          dashArray: '6, 5'
        });
      }
    } else {
      activeShapeGroup.clearLayers();
      lastActiveStyleSig = styleSig;
      if (needsPolygon) {
        activeShapeLayer = L.polygon(rings, {
          pane: 'wm-polygons-pane',
          renderer: canvasRenderer,
          color: st.color,
          fillColor: st.fillColor,
          weight: st.weight,
          opacity: st.opacity,
          fillOpacity: st.fillOpacity,
          dashArray: st.dashArray,
          lineJoin: 'round',
          interactive: false
        }).addTo(activeShapeGroup);
      } else {
        activeShapeLayer = L.polyline(prep.latlngs, {
          pane: 'wm-polygons-pane',
          renderer: canvasRenderer,
          color: st.color,
          weight: Math.max(2, st.weight),
          opacity: st.opacity,
          dashArray: '6, 5',
          lineCap: 'round',
          interactive: false
        }).addTo(activeShapeGroup);
      }
    }

    // Немедленный рендер / обновление подписи для активного полигона
    if (activeLabelLayer) {
      let showLabel = false;
      if (settings.showLabels && isClosedPoly) {
        const bbox = getPolygonBBox(active);
        const cosLat = Math.max(0.05, Math.cos(((bbox.s + bbox.n) * 0.5) * DEG_TO_RAD));
        const pxPerDegLng = (256 * Math.pow(2, zoom)) / 360;
        const maxPx = Math.max((bbox.e - bbox.w) * pxPerDegLng, ((bbox.n - bbox.s) * pxPerDegLng) / cosLat);

        if (maxPx >= 28) {
          const anchor = computeRingCentroidLL(prep.latlngs);
          if (anchor && isFinite(anchor.lat) && isFinite(anchor.lng)) {
            showLabel = true;
            const compact = maxPx < 105;
            const labelKey = `${active.id}|${active.name}|${st.fillColor}|${compact ? 1 : 0}|${isEditing ? 1 : 0}`;

            const createLabelIcon = () => L.divIcon({
              className: 'wm-poly-label-icon',
              html: `<div class="wm-poly-label-pill ${compact ? 'compact' : ''} ${isEditing ? 'is-editing' : ''}" style="--poly-color: ${escapeHtml(st.fillColor)};" title="${escapeHtml(active.name)}">
                <span class="wm-poly-label-dot"></span>
                <span class="wm-poly-label-text">${escapeHtml(active.name)}</span>
              </div>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0]
            });

            if (!activeLabelMarker || !activeLabelLayer.hasLayer(activeLabelMarker)) {
              activeLabelLayer.clearLayers();
              activeLabelMarker = L.marker(anchor, {
                pane: 'wm-poly-labels-pane',
                icon: createLabelIcon(),
                interactive: false,
                zIndexOffset: 310
              }).addTo(activeLabelLayer);
              lastActiveLabelKey = labelKey;
            } else {
              activeLabelMarker.setLatLng(anchor);
              if (labelKey !== lastActiveLabelKey) {
                lastActiveLabelKey = labelKey;
                activeLabelMarker.setIcon(createLabelIcon());
              }
            }
          }
        }
      }

      if (!showLabel && activeLabelMarker) {
        activeLabelLayer.clearLayers();
        activeLabelMarker = null;
        lastActiveLabelKey = '';
      }
    }
  }

  function renderBackgroundPolygons(force = false) {
    if (!polyLayerGroup || !labelsLayer || !map) return;

    if (force) {
      polyLayerGroup.clearLayers();
      labelsLayer.clearLayers();
      bgRenderedMap.clear();
    }

    const zoom = map.getZoom();
    const paddedBounds = map.getBounds().pad(0.35);
    const pxPerDegLng = (256 * Math.pow(2, zoom)) / 360;
    const size = map.getSize();
    const maxSafeSpan = Math.max(size.x, size.y) * 2.2;
    const visibleIds = new Set();

    for (let i = 0; i < polygons.length; i++) {
      const poly = polygons[i];
      if (poly.hidden) continue;
      if (isOpen && poly.id === activePolyId) continue;
      if (!poly.points || poly.points.length < 3) continue;

      const minZ = poly.minZoom != null ? poly.minZoom : settings.minDisplayZoom;
      if (zoom < minZ) continue;

      const bbox = getPolygonBBox(poly);
      if (!isBBoxInBounds(bbox, paddedBounds)) continue;

      const cosLat = Math.max(0.05, Math.cos(((bbox.s + bbox.n) * 0.5) * DEG_TO_RAD));
      const pxW = (bbox.e - bbox.w) * pxPerDegLng;
      const pxH = ((bbox.n - bbox.s) * pxPerDegLng) / cosLat;
      const maxPx = Math.max(pxW, pxH);

      if (maxPx < 1.5 && zoom < 10) continue;

      visibleIds.add(poly.id);

      const st = poly.style || DEFAULT_STYLE;
      const sizeBucket = maxPx < 4 ? 0 : (maxPx < 18 ? 1 : (maxPx < 42 ? 2 : (maxPx < 105 ? 3 : 4)));
      const lodZ = (settings.lodEnabled && poly.points.length > 4) ? Math.round(zoom) : 0;
      const isPolyInteractive = (isOpen && !isEditing) ? 1 : 0;
      const isLabelInteractive = (isOpen || (settings.clickable && poly.clickable !== false)) ? 1 : 0;
      const isClippedCandidate = maxPx > maxSafeSpan;
      const clipKey = isClippedCandidate
        ? `${Math.round(paddedBounds.getWest() * 100)},${Math.round(paddedBounds.getSouth() * 100)},${Math.round(zoom * 2)}`
        : '';

      const itemSig = `${getPolyVersion(poly)}|${poly.name}|${st.color}|${st.strokeColor || ''}|${st.weight}|${st.fillOpacity}|${st.strokeOpacity}|${st.dashArray || ''}|${sizeBucket}|${lodZ}|${settings.showLabels ? 1 : 0}|${isPolyInteractive}|${isLabelInteractive}|${clipKey}`;

      const existing = bgRenderedMap.get(poly.id);
      if (existing && existing.sig === itemSig) continue;

      // Удаляем только устаревшие слои конкретного полигона
      if (existing) {
        if (existing.shapeLayer) polyLayerGroup.removeLayer(existing.shapeLayer);
        if (existing.labelLayer) labelsLayer.removeLayer(existing.labelLayer);
      }

      const eff = getEffectiveStyle(poly);
      let shapeLayer = null;
      let labelLayer = null;

      if (sizeBucket === 0) {
        shapeLayer = L.circleMarker([(bbox.s + bbox.n) * 0.5, (bbox.w + bbox.e) * 0.5], {
          pane: 'wm-polygons-pane',
          renderer: canvasRenderer,
          radius: 3.2,
          color: eff.color,
          fillColor: eff.fillColor,
          weight: 1,
          opacity: 0.85,
          fillOpacity: 0.75,
          interactive: false
        }).addTo(polyLayerGroup);
      } else {
        const prep = preparePolyForRender(poly, zoom, false);
        if (prep.latlngs.length) {
          const rings = prep.holes.length ? [prep.latlngs, ...prep.holes] : prep.latlngs;
          const isTiny = sizeBucket === 1;

          shapeLayer = L.polygon(rings, {
            pane: 'wm-polygons-pane',
            renderer: canvasRenderer,
            color: eff.color,
            fillColor: eff.fillColor,
            weight: isTiny ? Math.min(1.2, eff.weight) : eff.weight,
            opacity: eff.opacity,
            fillOpacity: eff.fillOpacity,
            dashArray: isTiny ? null : eff.dashArray,
            lineJoin: 'round',
            interactive: !!isPolyInteractive
          });

          if (isPolyInteractive) {
            shapeLayer.on('click', (e) => {
              L.DomEvent.stopPropagation(e);
              ignoreNextMapClick = true;
              setTimeout(() => { ignoreNextMapClick = false; }, 220);
              activatePolygon(poly.id);
            });
          }
          shapeLayer.addTo(polyLayerGroup);

          if (settings.showLabels && sizeBucket >= 3) {
            const anchor = computeRingCentroidLL(prep.latlngs);
            if (anchor) {
              const compact = sizeBucket === 3;
              labelLayer = L.marker(anchor, {
                pane: 'wm-poly-labels-pane',
                icon: L.divIcon({
                  className: 'wm-poly-label-icon',
                  html: `<div class="wm-poly-label-pill ${compact ? 'compact' : ''}" style="--poly-color: ${escapeHtml(eff.fillColor)};" title="${escapeHtml(poly.name)}">
                    <span class="wm-poly-label-dot"></span>
                    <span class="wm-poly-label-text">${escapeHtml(poly.name)}</span>
                  </div>`,
                  iconSize: [0, 0],
                  iconAnchor: [0, 0]
                }),
                interactive: !!isLabelInteractive,
                zIndexOffset: 300
              });

              labelLayer.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                ignoreNextMapClick = true;
                setTimeout(() => { ignoreNextMapClick = false; }, 220);
                if (!isOpen) {
                  if (settings.clickable && poly.clickable !== false) {
                    openCard(poly, [poly]);
                  }
                  return;
                }
                activatePolygon(poly.id);

              });

              labelLayer.addTo(labelsLayer);
            }
          }
        }
      }

      bgRenderedMap.set(poly.id, { sig: itemSig, shapeLayer, labelLayer });
    }

    // Удаляем полигоны, которые скрылись, удалились, ушли за экран или стали активными
    for (const [id, entry] of bgRenderedMap) {
      if (!visibleIds.has(id)) {
        if (entry.shapeLayer) polyLayerGroup.removeLayer(entry.shapeLayer);
        if (entry.labelLayer) labelsLayer.removeLayer(entry.labelLayer);
        bgRenderedMap.delete(id);
      }
    }
  }
function renderHighlight() {
    if (!highlightLayerGroup || !map) return;
    highlightLayerGroup.clearLayers();
    if (isOpen) return;

    const targetId = cardPolyId || hoveredPolyId;
    if (!targetId) return;

    const poly = polygons.find(p => p.id === targetId);
    if (!poly || poly.hidden || !poly.points || poly.points.length < 3) return;

    const zoom = map.getZoom();
    const minZ = poly.minZoom != null ? poly.minZoom : settings.minDisplayZoom;
    if (zoom < minZ) return;

    const prep = preparePolyForRender(poly, zoom, false);
    if (!prep.latlngs.length) return;

    const isSelected = (cardPolyId === poly.id);
    const st = getEffectiveStyle(poly);
    const rings = prep.holes.length ? [prep.latlngs, ...prep.holes] : prep.latlngs;

    L.polygon(rings, {
      pane: 'wm-polygons-pane',
      renderer: canvasRenderer,
      color: isSelected ? '#ef4444' : '#facc15',
      fillColor: st.fillColor,
      weight: Math.max(3, (st.weight || 2.5) + 1.5),
      opacity: 0.98,
      fillOpacity: Math.min(0.45, (st.fillOpacity ?? 0.24) + 0.14),
      lineJoin: 'round',
      interactive: false
    }).addTo(highlightLayerGroup);
  }

  function setHoverPolygon(poly, alts = []) {
    const nextId = poly ? poly.id : null;
    hoveredAlts = poly ? (Array.isArray(alts) && alts.length ? alts : [poly]) : [];
    if (hoveredPolyId === nextId) return;
    hoveredPolyId = nextId;
    renderHighlight();
  }
  function renderVertices() {
    if (!verticesLayer || !map) return;
    verticesLayer.clearLayers();
    if (!isOpen || !isEditing || isDrawingStroke || isTracingCrosshair) return;

    const active = getActivePolygon();
    if (!active || active.hidden || !active.points || !active.points.length) return;

    const paddedBounds = map.getBounds().pad(0.25);
    const sB = paddedBounds.getSouth(), nB = paddedBounds.getNorth();
    const wB = paddedBounds.getWest(), eB = paddedBounds.getEast();
    const thinClustered = active.points.length > 140;
    const safeColor = escapeHtml(active.style?.color || DEFAULT_STYLE.color);

    const total = active.points.length;

    const makeIcon = (cls, extra = '') => L.divIcon({
      className: 'wm-poly-vertex-icon',
      html: `<div class="wm-poly-vertex-wrap ${cls}" style="--poly-color:${safeColor};"><div class="wm-poly-vertex-dot"></div>${extra}</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16]
    });
    const iconRegular = makeIcon('');
    const iconStart = makeIcon('is-start', '<span class="wm-poly-vertex-tag">1</span>');
    const iconEnd = makeIcon('is-end');
    const iconStartEnd = total === 1 ? makeIcon('is-start is-end', '<span class="wm-poly-vertex-tag">1</span>') : null;

    let lastShownPx = null;
    let shownCount = 0;


   for (let idx = 0; idx < total; idx++) {
      const p = active.points[idx];
      const isStart = idx === 0;
      const isEnd = idx === total - 1;

      if (!isStart && !isEnd) {
        if (shownCount >= MAX_VERTEX_MARKERS_VIEWPORT) continue;
        if (p.lat < sB || p.lat > nB || p.lng < wB || p.lng > eB) continue;
        const ptPx = map.latLngToLayerPoint(p);
        if (thinClustered && lastShownPx && ptPx.distanceTo(lastShownPx) < 14) continue;
        lastShownPx = ptPx;
      } else {
        lastShownPx = map.latLngToLayerPoint(p);
      }

      shownCount++;

      const icon = (isStart && isEnd) ? iconStartEnd : (isStart ? iconStart : (isEnd ? iconEnd : iconRegular));
      const marker = L.marker(p, {
        icon,
        draggable: true,
        zIndexOffset: 1200 + idx
      });



      let isDragging = false;
      let preDragSnap = null;
      let didDragMove = false;

      marker.on('dragstart', () => {
        isDragging = true;
        didDragMove = false;
        preDragSnap = clonePolySnapshot(active);
        ignoreNextMapClick = true;
        active._rawPoints = null;
        active._templateShape = null;
        active._templateCircleParams = null;
        marker.closePopup();
      });

      let dragRaf = 0;

      marker.on('drag', (e) => {
        didDragMove = true;
        const pos = e.target.getLatLng();
        active.points[idx] = {
          lat: clampLat(pos.lat),
          lng: normalizeLng(pos.lng)
        };
        active.updatedAt = Date.now();
        markPolyDirty(active);
        if (!dragRaf) {
          dragRaf = requestAnimationFrame(() => {
            dragRaf = 0;
            renderActiveShapeOnly();
          });
        }
      });

      marker.on('dragend', () => {
        if (dragRaf) {
          cancelAnimationFrame(dragRaf);
          dragRaf = 0;
        }
        if (didDragMove && preDragSnap) {
          if (!Array.isArray(active._undoStack)) active._undoStack = [];
          active._undoStack.push(preDragSnap);
          if (active._undoStack.length > MAX_UNDO_STEPS) active._undoStack.shift();
        }
        preDragSnap = null;
        saveStoredPolygons(false);
        renderAll(false);
        notifyChange('vertex-moved', active.id);
        setTimeout(() => { isDragging = false; ignoreNextMapClick = false; }, 220);
      });



      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        if (e.originalEvent) e.originalEvent.preventDefault();
        deleteVertexAt(active, idx);
      });

      marker.on('click', (e) => {
        if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent);
        ignoreNextMapClick = true;
        setTimeout(() => { ignoreNextMapClick = false; }, 250);
        if (isDragging) return;

        const popEl = document.createElement('div');
        popEl.className = 'wm-poly-popup';
        popEl.innerHTML = `
          <div class="wm-poly-popup-title">Узел #${idx + 1} из ${active.points.length}</div>
          <div class="wm-poly-popup-coords">${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</div>
          <button type="button" class="wm-poly-popup-del">🗑️ Удалить узел</button>
        `;
        L.DomEvent.disableClickPropagation(popEl);
        popEl.querySelector('.wm-poly-popup-del').onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          marker.closePopup();
          deleteVertexAt(active, idx);
        };
        marker.bindPopup(popEl, { offset: [0, -12], closeButton: false, className: 'wm-poly-leaflet-popup' }).openPopup();
      });

      verticesLayer.addLayer(marker);
    }
  }

  function renderMidpoints() {
    if (!midpointsLayer || !map) return;
    midpointsLayer.clearLayers();
    if (!isOpen || !isEditing || isDrawingStroke || isTracingCrosshair) return;

    const active = getActivePolygon();
    if (!active || active.hidden || active.points.length < 2) return;
    if (active.points.length >= MAX_VERTICES_PER_POLYGON) return;

    const pts = active.points;
    const edgeCount = pts.length >= 3 ? pts.length : pts.length - 1;
    const safeColor = escapeHtml(active.style?.color || DEFAULT_STYLE.color);
    const midIcon = L.divIcon({
      className: 'wm-poly-midpoint-icon',
      html: `<div class="wm-poly-midpoint-inner" style="--poly-color:${safeColor};" title="Добавить узел">＋</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14]
    });
    let midCount = 0;

    const paddedBounds = map.getBounds().pad(0.25);
    const sB = paddedBounds.getSouth(), nB = paddedBounds.getNorth();
    const wB = paddedBounds.getWest(), eB = paddedBounds.getEast();
    let prevPx = null, prevIdx = -1;

    for (let i = 0; i < edgeCount; i++) {
      if (midCount >= MAX_MIDPOINTS_VIEWPORT) break;

      const p1 = pts[i];
      const nextIdx = (i + 1) % pts.length;
      const p2 = pts[nextIdx];

      if ((p1.lat < sB && p2.lat < sB) || (p1.lat > nB && p2.lat > nB) ||
          (p1.lng < wB && p2.lng < wB) || (p1.lng > eB && p2.lng > eB)) {
        continue;
      }

      const ptA = (prevIdx === i && prevPx) ? prevPx : map.latLngToLayerPoint(p1);
      const ptB = map.latLngToLayerPoint(p2);
      prevPx = ptB;
      prevIdx = nextIdx;
      if (ptA.distanceTo(ptB) < 30) continue;

      const midLat = (p1.lat + p2.lat) * 0.5;
      const midLng = (p1.lng + p2.lng) * 0.5;
      if (midLat < sB || midLat > nB || midLng < wB || midLng > eB) continue;

      midCount++;
      const insertIdx = i + 1;

      const midMarker = L.marker({ lat: midLat, lng: midLng }, {
        icon: midIcon,
        draggable: true,
        zIndexOffset: 900
      });

      midMarker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        ignoreNextMapClick = true;
        setTimeout(() => { ignoreNextMapClick = false; }, 220);
        if (active.points.length >= MAX_VERTICES_PER_POLYGON) {
          showToast(`⚠️ Достигнут лимит (${MAX_VERTICES_PER_POLYGON} узлов)`);
          return;
        }
        pushUndoSnapshot(active);
        active.points.splice(insertIdx, 0, { lat: midLat, lng: midLng });
        active._rawPoints = null;
        active._templateShape = null;
        active._templateCircleParams = null;
        active.updatedAt = Date.now();
        markPolyDirty(active);
        saveStoredPolygons(false);
        renderAll(false);
        notifyChange('vertex-added', active.id);
      });

      let midDragRaf = 0;
      let midDragInserted = false;

      midMarker.on('dragstart', () => {
        ignoreNextMapClick = true;
        if (active.points.length >= MAX_VERTICES_PER_POLYGON) {
          midDragInserted = false;
          return;
        }
        pushUndoSnapshot(active);
        active._rawPoints = null;
        active._templateShape = null;
        active._templateCircleParams = null;
        active.points.splice(insertIdx, 0, { lat: midLat, lng: midLng });
        midDragInserted = true;
        markPolyDirty(active);
      });

      midMarker.on('drag', (e) => {
        if (!midDragInserted || active.points.length <= insertIdx) return;
        const pos = e.target.getLatLng();
        active.points[insertIdx] = {
          lat: clampLat(pos.lat),
          lng: normalizeLng(pos.lng)
        };
        active.updatedAt = Date.now();
        markPolyDirty(active);
        if (!midDragRaf) {
          midDragRaf = requestAnimationFrame(() => {
            midDragRaf = 0;
            renderActiveShapeOnly();
          });
        }
      });

      midMarker.on('dragend', () => {
        if (midDragRaf) {
          cancelAnimationFrame(midDragRaf);
          midDragRaf = 0;
        }
        saveStoredPolygons(false);
        renderAll(false);
        notifyChange('vertex-added', active.id);
        setTimeout(() => { ignoreNextMapClick = false; }, 220);
      });

      midpointsLayer.addLayer(midMarker);
    }
  }

  function renderAll(forceBg = false) {
    if (!map) return;
    renderActiveShapeOnly();
    renderBackgroundPolygons(forceBg);
    renderHighlight(); 
    renderVertices();
    renderMidpoints();
    updateHudValues();
  }

  // =========================================================================
  // ОПЕРАЦИИ С ПОЛИГОНАМИ И ТОЧКАМИ
  // =========================================================================

  function deleteVertexAt(poly, idx) {
    if (!poly || idx < 0 || idx >= poly.points.length) return;
    pushUndoSnapshot(poly);
    poly._rawPoints = null;
    poly._templateShape = null;
    poly._templateCircleParams = null;
    poly.points.splice(idx, 1);
    poly.updatedAt = Date.now();
    markPolyDirty(poly);

    saveStoredPolygons(false);
    renderAll(false);
    notifyChange('vertex-deleted', poly.id);
    showToast('🗑️ Узел удалён');
  }

  function addPointToActive(latlng) {
    if (!latlng || !isFinite(latlng.lat) || !isFinite(latlng.lng)) return;
    const lat = clampLat(latlng.lat);
    const lng = normalizeLng(latlng.lng);

    const active = getActiveOrCreatePolygon();

    if (active.hidden) {
      showToast('🙈 Полигон скрыт. Нажмите на серый круг вверху, чтобы показать его');
      return;
    }

    if (active.points.length >= MAX_VERTICES_PER_POLYGON) {
      showToast(`⚠️ Достигнут лимит (${MAX_VERTICES_PER_POLYGON} вершин в полигоне)`);
      return;
    }

    // Проверка на сверхдалёкую точку (случайный клик или сбой за тысячи км)
    if (active.points.length > 0) {
      const last = active.points[active.points.length - 1];
      const dist = L.latLng(last.lat, last.lng).distanceTo([lat, lng]);

      if (dist < 0.3) return; // анти-дребезг двойного клика в одну точку

      if (dist > FAR_POINT_WARN_METERS) {
        const msg = `Новая точка находится в ${fmtDistance(dist)} от предыдущей.\n\n` +
          `• «ОК» — добавить точку в текущий полигон (полигон будет обрезаться по экрану без зависаний).\n` +
          `• «Отмена» — не добавлять (можно создать новый полигон кнопкой «＋»).`;
        if (!confirm(msg)) return;
      }
    }

    pushUndoSnapshot(active);
    active._rawPoints = null;
    active._templateShape = null;
    active._templateCircleParams = null;
    active.points.push({ lat, lng });
    active.updatedAt = Date.now();
    markPolyDirty(active);

    saveStoredPolygons(false);
    renderAll(false)
    notifyChange('vertex-added', active.id);
  }

  function onMapClick(latlng) {
    if (!isOpen || !isEditing || ignoreNextMapClick) return;
    if (drawMode === 'freehand' || drawMode === 'crosshair_trace') return;
    if (Date.now() - lastTouchDrawTime < 450) return;
    lastHandledClickAt = performance.now();
    addPointToActive(latlng);
  }

  // =========================================================================
  // ЗАГОТОВКИ, РИСОВАНИЕ ПАЛЬЦЕМ / ПЕРЕКРЕСТИЕМ И НАСТРОЙКА ЧИСЛА УГЛОВ
  // =========================================================================

  function simplifyClosedRingToCount(pts, targetCount) {
    const n = pts ? pts.length : 0;
    if (n <= 3 || targetCount >= n) {
      return pts ? pts.map(p => ({ lat: p.lat, lng: p.lng })) : [];
    }
    const k = Math.max(3, Math.min(n, Math.round(targetCount)));
    if (k === n) return pts.map(p => ({ lat: p.lat, lng: p.lng }));

    let sumLat = 0;
    for (let i = 0; i < n; i++) sumLat += pts[i].lat;
    const cosLat = Math.max(0.05, Math.cos((sumLat / n) * DEG_TO_RAD));

    const prev = new Int32Array(n);
    const next = new Int32Array(n);
    const alive = new Uint8Array(n);
    const area = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      prev[i] = (i - 1 + n) % n;
      next[i] = (i + 1) % n;
      alive[i] = 1;
    }

    const calcArea = (i) => {
      const a = pts[prev[i]];
      const b = pts[i];
      const c = pts[next[i]];
      const ax = (a.lng - b.lng) * cosLat;
      const ay = a.lat - b.lat;
      const cx = (c.lng - b.lng) * cosLat;
      const cy = c.lat - b.lat;
      return Math.abs(ax * cy - ay * cx) * 0.5;
    };

    const heap = [];
    const heapPush = (val, idx) => {
      heap.push([val, idx]);
      let pos = heap.length - 1;
      while (pos > 0) {
        const parent = (pos - 1) >> 1;
        if (heap[parent][0] <= heap[pos][0]) break;
        const tmp = heap[parent];
        heap[parent] = heap[pos];
        heap[pos] = tmp;
        pos = parent;
      }
    };
    const heapPop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let pos = 0;
        const len = heap.length;
        while (true) {
          let left = (pos << 1) + 1;
          let right = left + 1;
          let smallest = pos;
          if (left < len && heap[left][0] < heap[smallest][0]) smallest = left;
          if (right < len && heap[right][0] < heap[smallest][0]) smallest = right;
          if (smallest === pos) break;
          const tmp = heap[pos];
          heap[pos] = heap[smallest];
          heap[smallest] = tmp;
          pos = smallest;
        }
      }
      return top;
    };

    for (let i = 0; i < n; i++) {
      area[i] = calcArea(i);
      heapPush(area[i], i);
    }

    let remaining = n;
    while (remaining > k && heap.length > 0) {
      const [aVal, idx] = heapPop();
      if (!alive[idx] || aVal !== area[idx]) continue;

      alive[idx] = 0;
      remaining--;

      const p = prev[idx];
      const nx = next[idx];
      next[p] = nx;
      prev[nx] = p;

      area[p] = calcArea(p);
      heapPush(area[p], p);
      area[nx] = calcArea(nx);
      heapPush(area[nx], nx);
    }

    const out = [];
    for (let i = 0; i < n; i++) {
      if (alive[i]) out.push({ lat: pts[i].lat, lng: pts[i].lng });
    }
    return out;
  }

  function buildRegularCirclePoints(lat, lng, radiusM, count) {
    const n = Math.max(3, Math.min(120, Math.round(count)));
    const cosLat = Math.max(0.05, Math.cos(lat * DEG_TO_RAD));
    const pts = [];
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const dx = Math.sin(ang) * radiusM;
      const dy = Math.cos(ang) * radiusM;
      pts.push({
        lat: clampLat(lat + dy / 111320),
        lng: normalizeLng(lng + dx / (111320 * cosLat))
      });
    }
    return pts;
  }

  const MAX_UNDO_STEPS = 30;

  function clonePolySnapshot(poly) {
    return {
      points: Array.isArray(poly.points) ? poly.points.map(p => ({ lat: p.lat, lng: p.lng })) : [],
      holes: Array.isArray(poly.holes) ? poly.holes.map(h => h.map(p => ({ lat: p.lat, lng: p.lng }))) : [],
      _rawPoints: Array.isArray(poly._rawPoints) ? poly._rawPoints.map(p => ({ lat: p.lat, lng: p.lng })) : null,
      _templateShape: poly._templateShape || null,
      _templateCircleParams: poly._templateCircleParams ? { ...poly._templateCircleParams } : null,
      hidden: !!poly.hidden
    };
  }

  function pushUndoSnapshot(poly) {
    if (!poly) return;
    if (!Array.isArray(poly._undoStack)) poly._undoStack = [];
    poly._undoStack.push(clonePolySnapshot(poly));
    if (poly._undoStack.length > MAX_UNDO_STEPS) {
      poly._undoStack.shift();
    }
  }

  function regularizePolygonPoints(rawPts) {
    const n = rawPts ? rawPts.length : 0;
    if (n < 3) return null;

    const c = computeRingCentroidLL(rawPts);
    if (!c) return null;
    const cosLat = Math.max(0.05, Math.cos(c.lat * DEG_TO_RAD));
    const toXY = p => ({
      x: (p.lng - c.lng) * 111320 * cosLat,
      y: (p.lat - c.lat) * 111320
    });
    const toLL = pt => ({
      lat: clampLat(c.lat + pt.y / 111320),
      lng: normalizeLng(c.lng + pt.x / (111320 * cosLat))
    });

    const pts = rawPts.map(toXY);

    let area2 = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      area2 += a.x * b.y - b.x * a.y;
    }
    if (Math.abs(area2) < 1e-4) return null;
    const winding = area2 >= 0 ? 1 : -1;

    const edges = [];
    let totalLen = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      edges.push({ dx, dy, len, ang });
      totalLen += len;
    }
    if (totalLen < 0.2) return null;

    // 1. Четырёхугольник -> идеальный прямоугольник
    if (n === 4) {
      const hx = edges[0].dx - edges[2].dx;
      const hy = edges[0].dy - edges[2].dy;
      const vx = edges[1].dx - edges[3].dx;
      const vy = edges[1].dy - edges[3].dy;
      const vrx = winding * vy;
      const vry = -winding * vx;
      let ux = hx + vrx;
      let uy = hy + vry;
      let uLen = Math.hypot(ux, uy);
      if (uLen < 1e-5) {
        uLen = Math.hypot(hx, hy) || 1;
        ux = hx;
        uy = hy;
      }
      ux /= uLen;
      uy /= uLen;
      const px = -winding * uy;
      const py = winding * ux;

      const u = pts.map(p => p.x * ux + p.y * uy);
      const v = pts.map(p => p.x * px + p.y * py);

      const uLeft = (u[0] + u[3]) * 0.5;
      const uRight = (u[1] + u[2]) * 0.5;
      const vBot = (v[0] + v[1]) * 0.5;
      const vTop = (v[2] + v[3]) * 0.5;

      const rectUV = [
        [uLeft, vBot],
        [uRight, vBot],
        [uRight, vTop],
        [uLeft, vTop]
      ];
      return {
        mode: 'rect',
        label: '⬜ Идеальный прямоугольник',
        points: rectUV.map(([uu, vv]) => toLL({
          x: uu * ux + vv * px,
          y: uu * uy + vv * py
        }))
      };
    }

    // Главная ортогональная ось (по среднему 4*угла, взвешенному по длине²)
    let sumSin4 = 0, sumCos4 = 0;
    for (let i = 0; i < n; i++) {
      const w = edges[i].len * edges[i].len;
      sumSin4 += w * Math.sin(4 * edges[i].ang);
      sumCos4 += w * Math.cos(4 * edges[i].ang);
    }
    const thetaOrtho = Math.atan2(sumSin4, sumCos4) / 4;
    const uxO = Math.cos(thetaOrtho), uyO = Math.sin(thetaOrtho);
    const vxO = -uyO, vyO = uxO;

    // 2. Ортогональные Г/Т/П-образные здания (чётное число вершин >= 6, чередование H/V)
    const edgeAxes = [];
    let isOrthoCandidate = (n >= 6 && n % 2 === 0);
    if (isOrthoCandidate) {
      for (let i = 0; i < n; i++) {
        const diff = edges[i].ang - thetaOrtho;
        const k = Math.round(diff / (Math.PI / 2));
        const err = Math.abs(diff - k * (Math.PI / 2));
        if (err > 30 * DEG_TO_RAD) {
          isOrthoCandidate = false;
          break;
        }
        const axis = (Math.abs(k) % 2 === 0) ? 'H' : 'V';
        if (i > 0 && axis === edgeAxes[i - 1]) {
          isOrthoCandidate = false;
          break;
        }
        edgeAxes.push(axis);
      }
      if (isOrthoCandidate && edgeAxes[0] === edgeAxes[n - 1]) {
        isOrthoCandidate = false;
      }
    }

    if (isOrthoCandidate) {
      const u = pts.map(p => p.x * uxO + p.y * uyO);
      const v = pts.map(p => p.x * vxO + p.y * vyO);
      const newU = new Float64Array(n);
      const newV = new Float64Array(n);

      for (let i = 0; i < n; i++) {
        const next = (i + 1) % n;
        if (edgeAxes[i] === 'H') {
          const avgV = (v[i] + v[next]) * 0.5;
          newV[i] = avgV;
          newV[next] = avgV;
        } else {
          const avgU = (u[i] + u[next]) * 0.5;
          newU[i] = avgU;
          newU[next] = avgU;
        }
      }

      const orthoPts = [];
      for (let i = 0; i < n; i++) {
        orthoPts.push(toLL({
          x: newU[i] * uxO + newV[i] * vxO,
          y: newU[i] * uyO + newV[i] * vyO
        }));
      }
      return {
        mode: 'ortho',
        label: `📐 Углы выровнены под 90° (${n} т.)`,
        points: orthoPts
      };
    }

    // 3. Проверка выпуклости и вытянутости -> правильный N-угольник (3, 5, 6, 8...)
    let isConvex = true;
    for (let i = 0; i < n; i++) {
      const e1 = edges[i];
      const e2 = edges[(i + 1) % n];
      const cr = e1.dx * e2.dy - e1.dy * e2.dx;
      if (cr * winding < -1e-4) {
        isConvex = false;
        break;
      }
    }

    let cxx = 0, cyy = 0, cxy = 0;
    for (let i = 0; i < n; i++) {
      cxx += pts[i].x * pts[i].x;
      cyy += pts[i].y * pts[i].y;
      cxy += pts[i].x * pts[i].y;
    }
    const tr = cxx + cyy;
    const det = cxx * cyy - cxy * cxy;
    const disc = Math.sqrt(Math.max(0, tr * tr * 0.25 - det));
    const l1 = tr * 0.5 + disc;
    const l2 = Math.max(1e-6, tr * 0.5 - disc);
    const elongation = Math.sqrt(l1 / l2);

    if (n === 3 || (isConvex && elongation < 1.75)) {
      let zx = 0, zy = 0;
      for (let i = 0; i < n; i++) {
        const ang = -winding * (2 * Math.PI * i) / n;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        zx += pts[i].x * ca - pts[i].y * sa;
        zy += pts[i].x * sa + pts[i].y * ca;
      }
      const R = Math.hypot(zx, zy) / n;
      const phi0 = Math.atan2(zy, zx);
      if (R > 0.1) {
        const regPts = [];
        for (let i = 0; i < n; i++) {
          const a = phi0 + winding * (2 * Math.PI * i) / n;
          regPts.push(toLL({ x: R * Math.cos(a), y: R * Math.sin(a) }));
        }
        return {
          mode: 'regular',
          label: `⬡ Правильный ${n}-угольник`,
          points: regPts
        };
      }
    }

    // 4. Вытянутые / сложные фигуры (напр. 6-угольник со скосами): выравнивание направлений к сетке 30°/45°
    const stepRad = (n === 6 || n === 12) ? (Math.PI / 6) : (Math.PI / 4);
    const qEdges = edges.map(e => {
      const rel = e.ang - thetaOrtho;
      const snappedAng = thetaOrtho + Math.round(rel / stepRad) * stepRad;
      return {
        dx: e.len * Math.cos(snappedAng),
        dy: e.len * Math.sin(snappedAng)
      };
    });

    let sumDx = 0, sumDy = 0;
    for (let i = 0; i < n; i++) {
      sumDx += qEdges[i].dx;
      sumDy += qEdges[i].dy;
    }

    const outPts = [{ x: pts[0].x, y: pts[0].y }];
    for (let i = 0; i < n - 1; i++) {
      const w = edges[i].len / totalLen;
      const prev = outPts[outPts.length - 1];
      outPts.push({
        x: prev.x + qEdges[i].dx - sumDx * w,
        y: prev.y + qEdges[i].dy - sumDy * w
      });
    }

    let nx = 0, ny = 0;
    for (let i = 0; i < n; i++) { nx += outPts[i].x; ny += outPts[i].y; }
    nx /= n;
    ny /= n;
    return {
      mode: 'snapped',
      label: `📐 Геометрия выровнена (${n} т.)`,
      points: outPts.map(p => toLL({ x: p.x - nx, y: p.y - ny }))
    };
  }

  function regularizeActivePolygon() {
    const active = getActivePolygon();
    if (!active || !active.points || active.points.length < 3) {
      showToast('⚠️ Нужно минимум 3 точки для выравнивания');
      return;
    }
    const res = regularizePolygonPoints(active.points);
    if (!res || !res.points || res.points.length < 3) {
      showToast('⚠️ Не удалось выровнять эту фигуру');
      return;
    }
    pushUndoSnapshot(active);
    active.hidden = false;
    active.points = res.points;
    active._rawPoints = res.points.map(p => ({ lat: p.lat, lng: p.lng }));
    active._templateShape = null;
    active._templateCircleParams = null;
    active.updatedAt = Date.now();
    isEditing = true;
    markPolyDirty(active);
    saveStoredPolygons(false);
    renderAll(false);
    notifyChange('regularized', active.id);
    showToast(res.label);
  }

  function applyDetailCorners(poly, targetCorners, commit = true) {
    if (!poly) return;
    if (commit && !poly._pendingDetailSnap) {
      pushUndoSnapshot(poly);
    }
    if (!poly._rawPoints || poly._rawPoints.length < 3) {
      if (!poly.points || poly.points.length < 3) return;
      poly._rawPoints = poly.points.map(p => ({ lat: p.lat, lng: p.lng }));
    }

    if (poly._templateShape === 'circle' && poly._templateCircleParams) {
      const { lat, lng, radiusM } = poly._templateCircleParams;
      const cPts = buildRegularCirclePoints(lat, lng, radiusM, targetCorners);
      poly.points = cPts;
      poly._rawPoints = buildRegularCirclePoints(lat, lng, radiusM, Math.max(64, targetCorners));
    } else {
      poly.points = simplifyClosedRingToCount(poly._rawPoints, targetCorners);
    }

    poly.updatedAt = Date.now();
    markPolyDirty(poly);
    if (commit) {
      if (poly._pendingDetailSnap) {
        if (!Array.isArray(poly._undoStack)) poly._undoStack = [];
        poly._undoStack.push(poly._pendingDetailSnap);
        if (poly._undoStack.length > MAX_UNDO_STEPS) poly._undoStack.shift();
        poly._pendingDetailSnap = null;
      }
      saveStoredPolygons(false);
      renderAll(false);
      notifyChange('detail-updated', poly.id);
    } else {
      renderActiveShapeOnly();
      const statusMain = $('poly-status-main');
      if (statusMain) statusMain.textContent = `⬠ ${poly.points.length} вершин`;
    }
  }

  function applyTemplateShape(shapeType) {
    if (!map) return;
    const active = getActiveOrCreatePolygon();
    if (!active) return;

    if (active.points && active.points.length >= 3 && !active._templateShape) {
      if (!confirm(`Заменить контур «${active.name}» выбранной заготовкой?`)) return;
    }

    pushUndoSnapshot(active);
    active.hidden = false;
    const center = map.getCenter();
    const size = map.getSize();
    const p1 = map.containerPointToLatLng([size.x * 0.5, size.y * 0.5]);
    const p2 = map.containerPointToLatLng([size.x * 0.5 + Math.min(size.x, size.y) * 0.16, size.y * 0.5]);
    const rM = Math.max(12, Math.min(80000, p1.distanceTo(p2)));
    const cosLat = Math.max(0.05, Math.cos(center.lat * DEG_TO_RAD));

    const toLL = (dxM, dyM) => ({
      lat: clampLat(center.lat + dyM / 111320),
      lng: normalizeLng(center.lng + dxM / (111320 * cosLat))
    });

    let pts = [];
    active._templateShape = shapeType;
    active._templateCircleParams = null;

    if (shapeType === 'square') {
      pts = [toLL(-rM, rM), toLL(rM, rM), toLL(rM, -rM), toLL(-rM, -rM)];
    } else if (shapeType === 'rect') {
      pts = [toLL(-rM * 1.4, rM * 0.8), toLL(rM * 1.4, rM * 0.8), toLL(rM * 1.4, -rM * 0.8), toLL(-rM * 1.4, -rM * 0.8)];
    } else if (shapeType === 'triangle') {
      pts = [toLL(0, rM * 1.15), toLL(rM, -rM * 0.8), toLL(-rM, -rM * 0.8)];
    } else if (shapeType === 'hexagon') {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        pts.push(toLL(Math.sin(a) * rM, Math.cos(a) * rM));
      }
    } else if (shapeType === 'l_shape') {
      pts = [
        toLL(-rM * 1.15, rM),
        toLL(rM * 0.05, rM),
        toLL(rM * 0.05, 0),
        toLL(rM * 1.15, 0),
        toLL(rM * 1.15, -rM),
        toLL(-rM * 1.15, -rM)
      ];
    } else {
      // circle
      active._templateShape = 'circle';
      active._templateCircleParams = { lat: center.lat, lng: center.lng, radiusM: rM };
      pts = buildRegularCirclePoints(center.lat, center.lng, rM, 16);
      active._rawPoints = buildRegularCirclePoints(center.lat, center.lng, rM, 64);
    }

    active.points = pts;
    if (shapeType !== 'circle') {
      active._rawPoints = pts.map(p => ({ lat: p.lat, lng: p.lng }));
    }
    active.updatedAt = Date.now();
    isEditing = true;
    markPolyDirty(active);
    saveStoredPolygons(false);
    renderAll(false);
    notifyChange('template-applied', active.id);
  }

  function transformActivePolygon({ scale = 1, rotateDeg = 0, recenter = false }) {
    const active = getActivePolygon();
    if (!active || !active.points || active.points.length < 3 || !map) return;

    const c = computeRingCentroidLL(active.points);
    if (!c) return;
    pushUndoSnapshot(active);
    if (recenter) active.hidden = false;

    const targetCenter = recenter ? map.getCenter() : c;
    const cosLat = Math.max(0.05, Math.cos(c.lat * DEG_TO_RAD));
    const cosTarget = Math.max(0.05, Math.cos(targetCenter.lat * DEG_TO_RAD));
    const rad = rotateDeg * DEG_TO_RAD;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);

    const xformList = (arr) => arr.map(p => {
      const dxM = (p.lng - c.lng) * 111320 * cosLat;
      const dyM = (p.lat - c.lat) * 111320;
      const sx = dxM * scale;
      const sy = dyM * scale;
      const rx = sx * cosA - sy * sinA;
      const ry = sx * sinA + sy * cosA;
      return {
        lat: clampLat(targetCenter.lat + ry / 111320),
        lng: normalizeLng(targetCenter.lng + rx / (111320 * cosTarget))
      };
    });

    active.points = xformList(active.points);
    if (Array.isArray(active.holes) && active.holes.length) {
      active.holes = active.holes.map(h => (Array.isArray(h) && h.length >= 3) ? xformList(h) : h);
    }
    if (Array.isArray(active._rawPoints) && active._rawPoints.length >= 3) {
      active._rawPoints = xformList(active._rawPoints);
    }
    if (active._templateCircleParams) {
      active._templateCircleParams.lat = targetCenter.lat;
      active._templateCircleParams.lng = targetCenter.lng;
      active._templateCircleParams.radiusM *= scale;
    }

    active.updatedAt = Date.now();
    markPolyDirty(active);
    saveStoredPolygons(false);
    renderAll(false);
    notifyChange('transformed', active.id);
    if (recenter) {
      showToast('🎯 Полигон перенесён в центр перекрестия');
    }
  }

  function updateCrosshairVisibilityForPolygons() {
    const ch = $('crosshair');
    if (!ch) return;
    if (isOpen && drawMode === 'crosshair_trace') {
      if (savedCrosshairHidden === null) savedCrosshairHidden = ch.hidden;
      ch.hidden = false;
    } else if (savedCrosshairHidden !== null) {
      const pickerIsCross = WM.picker && WM.picker.getMode && WM.picker.getMode() === 'cross';
      ch.hidden = !pickerIsCross;
      savedCrosshairHidden = null;
    }
  }

  function setFreehandArmed(armed) {
    freehandArmed = !!armed && isOpen && drawMode === 'freehand';
    if (!map) return;
    const container = map.getContainer();
    if (freehandArmed) {
      if (map.dragging) map.dragging.disable();
      if (container) container.style.touchAction = 'none';
    } else {
      isDrawingStroke = false;
      freehandRawPts = [];
      if (freehandPreviewLayer) {
        map.removeLayer(freehandPreviewLayer);
        freehandPreviewLayer = null;
      }
      const hud = $('poly-hud');
      if (hud) hud.classList.remove('is-drawing-stroke');
      if (map.dragging) map.dragging.enable();
      if (container) container.style.touchAction = '';
    }
    updateHudValues();
  }

  function setCrosshairTracing(tracing) {
    isTracingCrosshair = !!tracing && isOpen && drawMode === 'crosshair_trace';
    updateCrosshairVisibilityForPolygons();
    if (!isTracingCrosshair) {
      const active = getActivePolygon();
      if (active && active.points && active.points.length >= 3 && !active._rawPoints) {
        active._rawPoints = active.points.map(p => ({ lat: p.lat, lng: p.lng }));
      }
      renderAll(false);
    } else {
      const active = getActiveOrCreatePolygon();
      if (active) active.hidden = false;
      renderAll(false);
    }
  }

  function setDrawMode(nextMode) {
    if (!['clicks', 'crosshair_trace', 'freehand', 'templates'].includes(nextMode)) {
      nextMode = 'clicks';
    }
    setFreehandArmed(false);
    setCrosshairTracing(false);
    drawMode = nextMode;
    isEditing = true;
    updateCrosshairVisibilityForPolygons();

    if (drawMode === 'freehand') {
      setDrawerExpanded(false);
      setFreehandArmed(true);
      showToast('✏️ Ведите пальцем по экрану, чтобы обвести область (2 пальца — зум)', 2600);
    } else if (drawMode === 'crosshair_trace') {
      setDrawerExpanded(false);
      setCrosshairTracing(true);
      showToast('✛ Двигайте карту — перекрестие в центре рисует контур', 2500);
    } else if (drawMode === 'templates') {
      setDrawerExpanded(true);
      renderAll(false);
      showToast('🔷 Выберите заготовку во вкладке «Вид»');
    } else {
      setDrawerExpanded(false);
      renderAll(false);
    }
  }

  function bindContinuousDrawingEvents() {
    if (!map) return;
    const container = map.getContainer();

    if (!freehandEventsBound && container) {
      freehandEventsBound = true;
      let lastSamplePx = null;
      let strokeBounds = null;
      let previewRaf = 0;

      const isBlockedTarget = (target) => {
        if (!target || !target.closest) return false;
        return !!target.closest('.wm-poly-hud, .wm-poly-card, .modal-overlay, .floating-controls, .quick-menu-fab, .topbar, .leaflet-control, .bl-stack-btn, .bl-stack-toggle, .compass-btn-top, .square-btn-top, .quick-swap-top-btn');
      };

      const renderPreview = () => {
        previewRaf = 0;
        if (!isDrawingStroke || freehandRawPts.length < 2) return;
        const active = getActiveOrCreatePolygon();
        const color = (active && active.style && active.style.color) || DEFAULT_STYLE.color;
        if (!freehandPreviewLayer) {
          freehandPreviewLayer = L.polyline(freehandRawPts, {
            pane: 'wm-polygons-pane',
            color,
            weight: 3,
            opacity: 0.95,
            dashArray: '5, 4',
            interactive: false
          }).addTo(map);
        } else {
          freehandPreviewLayer.setLatLngs(freehandRawPts);
        }
      };

      const startStroke = (clientX, clientY) => {
        const rect = container.getBoundingClientRect();
        const pt = L.point(clientX - rect.left, clientY - rect.top);
        const ll = map.containerPointToLatLng(pt);

        isDrawingStroke = true;
        freehandRawPts = [{ lat: clampLat(ll.lat), lng: normalizeLng(ll.lng) }];
        lastSamplePx = pt;
        strokeBounds = { minX: pt.x, maxX: pt.x, minY: pt.y, maxY: pt.y };

        const hud = $('poly-hud');
        if (hud) hud.classList.add('is-drawing-stroke');

        if (verticesLayer) verticesLayer.clearLayers();
        if (midpointsLayer) midpointsLayer.clearLayers();
      };

      const moveStroke = (clientX, clientY) => {
        if (!isDrawingStroke) return;
        const rect = container.getBoundingClientRect();
        const pt = L.point(clientX - rect.left, clientY - rect.top);
        if (lastSamplePx && pt.distanceTo(lastSamplePx) < 5) return;

        lastSamplePx = pt;
        if (strokeBounds) {
          if (pt.x < strokeBounds.minX) strokeBounds.minX = pt.x;
          if (pt.x > strokeBounds.maxX) strokeBounds.maxX = pt.x;
          if (pt.y < strokeBounds.minY) strokeBounds.minY = pt.y;
          if (pt.y > strokeBounds.maxY) strokeBounds.maxY = pt.y;
        }

        const ll = map.containerPointToLatLng(pt);
        if (freehandRawPts.length < MAX_VERTICES_PER_POLYGON) {
          freehandRawPts.push({ lat: clampLat(ll.lat), lng: normalizeLng(ll.lng) });
        }
        if (!previewRaf) previewRaf = requestAnimationFrame(renderPreview);
      };

      const finishStroke = () => {
        if (!isDrawingStroke) return;
        if (previewRaf) { cancelAnimationFrame(previewRaf); previewRaf = 0; }
        isDrawingStroke = false;
        lastTouchDrawTime = Date.now();

        const hud = $('poly-hud');
        if (hud) hud.classList.remove('is-drawing-stroke');

        if (freehandPreviewLayer) {
          map.removeLayer(freehandPreviewLayer);
          freehandPreviewLayer = null;
        }

        const pts = freehandRawPts;
        const spanPx = strokeBounds
          ? Math.max(strokeBounds.maxX - strokeBounds.minX, strokeBounds.maxY - strokeBounds.minY)
          : 0;
        freehandRawPts = [];
        lastSamplePx = null;
        strokeBounds = null;

        if (pts.length < 3 || spanPx < 14) {
          showToast('Проведите пальцем по экрану, чтобы нарисовать контур');
          renderAll(false);
          return;
        }

        // Если конец почти совпал с началом, убираем замыкающий дубликат
        if (pts.length > 4) {
          const p0 = map.latLngToContainerPoint(pts[0]);
          const pLast = map.latLngToContainerPoint(pts[pts.length - 1]);
          if (p0.distanceTo(pLast) < 7) pts.pop();
        }

        const active = getActiveOrCreatePolygon();
        pushUndoSnapshot(active);
        active.hidden = false;
        active._templateShape = null;
        active._templateCircleParams = null;
        active._rawPoints = pts.slice(0, MAX_VERTICES_PER_POLYGON);

        const initialCorners = Math.min(
          active._rawPoints.length,
          Math.max(6, Math.min(24, Math.round(active._rawPoints.length * 0.28)))
        );
        active.points = simplifyClosedRingToCount(active._rawPoints, initialCorners);
        active.updatedAt = Date.now();
        isEditing = true;
        markPolyDirty(active);

        // После завершения штриха возвращаем драг карты и раскрываем вкладку «Вид» с настройкой углов
        setFreehandArmed(false);
        setDrawerExpanded(true);
        if ($('poly-tab-view')) $('poly-tab-view').click();

        saveStoredPolygons(false);
        renderAll(false);
        notifyChange('freehand-drawn', active.id);
        showToast(`⬠ Готово (${active.points.length} углов). Настройте детализацию ниже`, 2600);
      };

      container.addEventListener('touchstart', (e) => {
        if (!isOpen || drawMode !== 'freehand' || !freehandArmed) return;
        if (isBlockedTarget(e.target)) return;
        lastTouchDrawTime = Date.now();

        if (e.touches.length !== 1) {
          if (isDrawingStroke && freehandRawPts.length <= 4) {
            isDrawingStroke = false;
            freehandRawPts = [];
            if (freehandPreviewLayer) { map.removeLayer(freehandPreviewLayer); freehandPreviewLayer = null; }
            const hud = $('poly-hud');
            if (hud) hud.classList.remove('is-drawing-stroke');
          }
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const t = e.touches[0];
        startStroke(t.clientX, t.clientY);
      }, { passive: false });

      container.addEventListener('touchmove', (e) => {
        if (!isDrawingStroke) return;
        lastTouchDrawTime = Date.now();
        if (e.touches.length !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        const t = e.touches[0];
        moveStroke(t.clientX, t.clientY);
      }, { passive: false });

      container.addEventListener('touchend', (e) => {
        if (!isDrawingStroke) return;
        lastTouchDrawTime = Date.now();
        e.preventDefault();
        e.stopPropagation();
        finishStroke();
      }, { passive: false });

      container.addEventListener('touchcancel', () => {
        if (!isDrawingStroke) return;
        finishStroke();
      });

      container.addEventListener('mousedown', (e) => {
        if (Date.now() - lastTouchDrawTime < 700) return;
        if (!isOpen || drawMode !== 'freehand' || !freehandArmed || e.button !== 0) return;
        if (isBlockedTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        startStroke(e.clientX, e.clientY);
      });

      window.addEventListener('mousemove', (e) => {
        if (!isDrawingStroke || Date.now() - lastTouchDrawTime < 700) return;
        moveStroke(e.clientX, e.clientY);
      });

      window.addEventListener('mouseup', () => {
        if (!isDrawingStroke || Date.now() - lastTouchDrawTime < 700) return;
        finishStroke();
      });
    }

    if (!crosshairTraceBound) {
      crosshairTraceBound = true;

      const sampleCrosshairPoint = (forceFirst = false) => {
        if (!isOpen || drawMode !== 'crosshair_trace' || !isTracingCrosshair || !map) return;
        const active = getActiveOrCreatePolygon();
        if (!active || active.hidden) return;
        if (active.points.length >= MAX_VERTICES_PER_POLYGON) return;

        const c = map.getCenter();
        const lat = clampLat(c.lat);
        const lng = normalizeLng(c.lng);

        if (active.points.length > 0) {
          const last = active.points[active.points.length - 1];
          const pLast = map.latLngToContainerPoint([last.lat, last.lng]);
          const pCur = map.latLngToContainerPoint([lat, lng]);
          if (!forceFirst && pLast.distanceTo(pCur) < 9) return;
        }

        active._templateShape = null;
        active._templateCircleParams = null;
        active.points.push({ lat, lng });
        active._rawPoints = active.points.map(p => ({ lat: p.lat, lng: p.lng }));
        active.updatedAt = Date.now();
        markPolyDirty(active);
        renderActiveShapeOnly();
        const statusMain = $('poly-status-main');
        if (statusMain) statusMain.textContent = `✛ ${active.points.length} т. (след)`;
      };

      map.on('movestart', () => {
        if (!isOpen || drawMode !== 'crosshair_trace' || !isTracingCrosshair) return;
        const active = getActivePolygon();
        if (active && active.points.length === 0) {
          sampleCrosshairPoint(true);
        }
      });

      map.on('move', () => {
        sampleCrosshairPoint(false);
      });

      map.on('moveend', () => {
        if (!isOpen || drawMode !== 'crosshair_trace' || !isTracingCrosshair) return;
        const active = getActivePolygon();
        if (active && active.points.length > 0) {
          saveStoredPolygons(false);
          updateHudValues();
        }
      });
    }
  }

  function undoLastPoint() {
    const active = getActivePolygon();
    if (!active) return;

    if (Array.isArray(active._undoStack) && active._undoStack.length > 0) {
      const snap = active._undoStack.pop();
      active.points = snap.points;
      active.holes = snap.holes;
      active._rawPoints = snap._rawPoints;
      active._templateShape = snap._templateShape;
      active._templateCircleParams = snap._templateCircleParams;
      active.hidden = snap.hidden;
      active.updatedAt = Date.now();
      markPolyDirty(active);

      saveStoredPolygons(false);
      renderAll(false);
      notifyChange('vertex-undo', active.id);
      return;
    }

    if (!active.points.length) return;
    active.points.pop();
    active._rawPoints = null;
    active._templateShape = null;
    active._templateCircleParams = null;
    active.updatedAt = Date.now();
    markPolyDirty(active);

    saveStoredPolygons(false);
    renderAll(false);
    notifyChange('vertex-undo', active.id);
  }

  function activatePolygon(id) {
    if (activePolyId === id) return;
    activePolyId = id;
    isEditing = true;
    renderAll(false);
  }

  function createNewPolygon(customName = null) {
    if (polygons.length >= MAX_POLYGONS) {
      showToast(`⚠️ Достигнут лимит полигонов (${MAX_POLYGONS})`);
      return null;
    }
    const poly = createPolygonObject({ name: customName });
    polygons.push(poly);
    activePolyId = poly.id;
    isEditing = true;
    saveStoredPolygons(true);
    renderAll(false);
    notifyChange('created', poly.id);
    showToast(`⬠ Создан: ${poly.name}`);
    return poly;
  }

  function deleteCurrentPolygon() {
    const active = getActivePolygon();
    if (!active) return;
    if (active.points.length > 0 && !confirm(`Удалить полигон «${active.name}»?`)) return;

    const deletedId = active.id;
    deleteAllPhotosForPoly(deletedId);
    polygons = polygons.filter(p => p.id !== deletedId);
    selectedInManager.delete(deletedId);

    if (!polygons.length) {
      const fresh = createPolygonObject();
      polygons.push(fresh);
      activePolyId = fresh.id;
    } else {
      activePolyId = polygons[polygons.length - 1].id;
    }

    saveStoredPolygons(true);
    renderAll(false);
    notifyChange('deleted', deletedId);
    showToast('🗑️ Полигон удалён');
  }

  function renameCurrentPolygon() {
    const active = getActivePolygon();
    if (!active) return;
    const next = prompt('Название полигона:', active.name);
    if (next && next.trim()) {
      active.name = next.trim().slice(0, 80);
      active.updatedAt = Date.now();
      saveStoredPolygons(true);
      renderAll(false);
      notifyChange('renamed', active.id);
      showToast(`✏️ Переименовано в «${active.name}»`);
    }
  }

  function toggleActiveVisibility() {
    const active = getActivePolygon();
    if (!active) return;
    active.hidden = !active.hidden;
    active.updatedAt = Date.now();
    saveStoredPolygons(true);
    renderAll(false);
    notifyChange('visibility', active.id);
    showToast(active.hidden ? `🙈 «${active.name}» скрыт` : `👁️ «${active.name}» показан`);
  }

  function focusPolygon(id) {
    const poly = polygons.find(p => p.id === id) || getActivePolygon();
    if (!poly || !poly.points.length || !map) {
      showToast('У этого полигона ещё нет точек');
      return;
    }
    if (poly.hidden) {
      poly.hidden = false;
      saveStoredPolygons(false);
    }
    const bbox = getPolygonBBox(poly);
    if (Math.abs(bbox.n - bbox.s) < 1e-5 && Math.abs(bbox.e - bbox.w) < 1e-5) {
      map.setView([bbox.s, bbox.w], 16, { animate: true });
    } else {
      map.fitBounds([[bbox.s, bbox.w], [bbox.n, bbox.e]], {
        padding: [48, 48],
        maxZoom: 17,
        animate: true
      });
    }
  }

  // =========================================================================
  // ЭКСПОРТ / ИМПОРТ (GEOJSON / KML / BACKUP)
  // =========================================================================

  function toGeoJSON(onlyIds = null) {
    const idSet = Array.isArray(onlyIds) && onlyIds.length ? new Set(onlyIds) : null;
    const features = [];

    polygons.forEach(p => {
      if (idSet && !idSet.has(p.id)) return;
      if (!p.points || p.points.length < 3) return;

      const outerRing = p.points.map(pt => [pt.lng, pt.lat]);
      outerRing.push([p.points[0].lng, p.points[0].lat]);

      const coords = [outerRing];
      if (Array.isArray(p.holes)) {
        p.holes.forEach(h => {
          if (h && h.length >= 3) {
            const hRing = h.map(pt => [pt.lng, pt.lat]);
            hRing.push([h[0].lng, h[0].lat]);
            coords.push(hRing);
          }
        });
      }

      features.push({
        type: 'Feature',
        properties: {
          id: p.id,
          name: p.name,
          color: p.style.color,
          strokeColor: p.style.strokeColor,
          weight: p.style.weight,
          strokeOpacity: p.style.strokeOpacity,
          fillOpacity: p.style.fillOpacity,
          dashArray: p.style.dashArray || '',
          hidden: !!p.hidden,
          clickable: p.clickable !== false,
          minZoom: p.minZoom,
          category: p.category || 'default',
          notes: p.notes || '',
          description: p.description || '',
          tags: p.tags || [],
          isBuilding: !!p.isBuilding,
          language: p.language || 'ru',
          wikipedia: p.wikipedia || '',
          streetId: p.streetId || '',
          streetName: p.streetName || '',
          wmPlaceId: p.wmPlaceId || null,
          analytics: p.analytics || undefined,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt
        },
        geometry: {
          type: 'Polygon',
          coordinates: coords
        }
      });
    });

    return {
      type: 'FeatureCollection',
      generator: 'WikimapiaViewer-Polygons',
      exportedAt: new Date().toISOString(),
      features
    };
  }

  function parseGeoJsonRing(ringCoords) {
    if (!Array.isArray(ringCoords)) return [];
    const pts = [];
    for (let i = 0; i < ringCoords.length; i++) {
      const c = ringCoords[i];
      if (!Array.isArray(c) || c.length < 2) continue;
      // GeoJSON использует [lng, lat]
      pts.push({ lat: parseFloat(c[1]), lng: parseFloat(c[0]) });
    }
    return sanitizeRing(pts);
  }

  function importFromText(rawText) {
    const text = (rawText || '').trim();
    if (!text) throw new Error('Пустые данные');

    const imported = [];
    let simplifiedAny = false;

    // 1. KML-формат
    if (text.startsWith('<') && text.includes('<kml')) {
      const doc = new DOMParser().parseFromString(text, 'text/xml');
      const placemarks = doc.querySelectorAll('Placemark');
      placemarks.forEach((pm, idx) => {
        const name = pm.querySelector('name')?.textContent?.trim() || `KML Полигон ${idx + 1}`;
        const polyNodes = pm.querySelectorAll('Polygon');
        polyNodes.forEach((pn, pIdx) => {
          const coordText = pn.querySelector('outerBoundaryIs coordinates, coordinates')?.textContent || '';
          const pairs = coordText.trim().split(/\s+/).map(token => {
            const parts = token.split(',');
            return parts.length >= 2 ? { lat: parseFloat(parts[1]), lng: parseFloat(parts[0]) } : null;
          }).filter(Boolean);
          const clean = sanitizeRing(pairs);
          if (clean.length >= 3) {
            imported.push(createPolygonObject({
              name: polyNodes.length > 1 ? `${name} (${pIdx + 1})` : name,
              points: clean
            }));
          }
        });
      });
      if (!imported.length) throw new Error('В KML не найдено полигонов (<Polygon>)');
    } else {
      // 2. JSON / GeoJSON / внутренний массив
      const data = JSON.parse(text);

      if (Array.isArray(data)) {
        data.forEach((item, idx) => {
          const norm = normalizePolygonRecord(item, idx);
          if (norm && norm.points.length >= 3) imported.push(norm);
        });
      } else if (data && data.type === 'FeatureCollection' && Array.isArray(data.features)) {
        data.features.forEach((f, idx) => extractFeaturesInto(f, idx));
      } else if (data && data.type === 'Feature') {
        extractFeaturesInto(data, 0);
      } else if (data && (data.type === 'Polygon' || data.type === 'MultiPolygon')) {
        extractFeaturesInto({ type: 'Feature', properties: {}, geometry: data }, 0);
      } else {
        throw new Error('Неподдерживаемый формат. Ожидается GeoJSON или массив полигонов.');
      }

      function extractFeaturesInto(feat, idx) {
        if (!feat || !feat.geometry) return;
        const props = feat.properties || {};
        const geom = feat.geometry;
        const baseName = (typeof props.name === 'string' && props.name.trim()) ? props.name.trim() : `Полигон ${idx + 1}`;
        const st = {
          color: props.color || props['fill'] || PRESET_COLORS[idx % PRESET_COLORS.length],
          strokeColor: props.strokeColor || props['stroke'] || null,
          weight: clampNum(props.weight ?? props['stroke-width'], 0.5, 10, DEFAULT_STYLE.weight),
          strokeOpacity: clampNum(props.strokeOpacity ?? props['stroke-opacity'], 0.05, 1, DEFAULT_STYLE.strokeOpacity),
          fillOpacity: clampNum(props.fillOpacity ?? props['fill-opacity'], 0, 0.9, DEFAULT_STYLE.fillOpacity),
          dashArray: typeof props.dashArray === 'string' ? props.dashArray : ''
        };

        const buildOne = (ringsArr, suffixName) => {
          if (!Array.isArray(ringsArr) || !ringsArr.length) return;
          if (ringsArr[0].length > MAX_VERTICES_PER_POLYGON) simplifiedAny = true;
          const outer = parseGeoJsonRing(ringsArr[0]);
          if (outer.length < 3) return;
          const holes = ringsArr.slice(1).map(r => parseGeoJsonRing(r)).filter(h => h.length >= 3);
          imported.push(createPolygonObject({
            name: suffixName,
            points: outer,
            holes,
            style: st,
            hidden: !!props.hidden,
            clickable: props.clickable !== false,
            minZoom: props.minZoom != null ? clampNum(props.minZoom, 3, 18, null) : null,
            category: props.category || 'default',
            notes: typeof props.notes === 'string' ? props.notes : '',
            tags: Array.isArray(props.tags) ? props.tags : [],
            analytics: props.analytics || null
          }));
        };

        if (geom.type === 'Polygon') {
          buildOne(geom.coordinates, baseName);
        } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
          geom.coordinates.forEach((polyCoords, mIdx) => {
            const label = geom.coordinates.length > 1 ? `${baseName} (${mIdx + 1})` : baseName;
            buildOne(polyCoords, label);
          });
        }
      }
    }

    if (!imported.length) {
      throw new Error('Не найдено корректных полигонов (нужно минимум 3 точки на полигон)');
    }

    const freeSlots = Math.max(0, MAX_POLYGONS - polygons.length);
    if (freeSlots === 0) {
      throw new Error(`Достигнут лимит (${MAX_POLYGONS} полигонов). Удалите ненужные перед импортом.`);
    }

    const toAdd = imported.slice(0, freeSlots);
    // Убираем пустой дефолтный черновик, если он мешается
    if (polygons.length === 1 && polygons[0].points.length === 0) {
      polygons = [];
    }
    polygons.push(...toAdd);
    activePolyId = toAdd[toAdd.length - 1].id;

    saveStoredPolygons(true);
    renderAll(false);
    renderManagerList();
    notifyChange('imported', activePolyId);

    const extraMsg = simplifiedAny ? ' (сложные контуры автоматически оптимизированы)' : '';
    showToast(`✅ Импортировано полигонов: ${toAdd.length}${extraMsg}`, 2800);
    return toAdd.length;
  }

  function downloadGeoJSON(onlyIds = null) {
    const gj = toGeoJSON(onlyIds);
    if (!gj.features.length) {
      showToast('Нет замкнутых полигонов (≥ 3 точек) для экспорта');
      return;
    }
    const json = JSON.stringify(gj, null, 2);
    const blob = new Blob([json], { type: 'application/geo+json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `polygons-${new Date().toISOString().slice(0, 10)}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`💾 Экспортировано полигонов: ${gj.features.length}`);
  }

  async function copyGeoJSON(onlyIds = null) {
    const gj = toGeoJSON(onlyIds);
    if (!gj.features.length) {
      showToast('Нет замкнутых полигонов (≥ 3 точек) для копирования');
      return;
    }
    const json = JSON.stringify(gj, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      showToast(`📋 GeoJSON скопирован (${gj.features.length} шт.)`);
    } catch (e) {
      showToast('⚠️ Буфер обмена недоступен — используйте скачивание файла');
    }
  }

  // =========================================================================
  // ИНТЕРФЕЙС: СТИЛИ, HUD И МЕНЕДЖЕР ПОЛИГОНОВ
  // =========================================================================

  function ensureStyles() {
    if ($('wm-polygons-style')) return;
    const style = document.createElement('style');
    style.id = 'wm-polygons-style';
    style.textContent = `
      .wm-poly-hud {
        position: fixed;
        left: 50%;
        bottom: calc(12px + env(safe-area-inset-bottom, 0px));
        transform: translateX(-50%);
        width: min(440px, calc(100vw - 20px));
        max-height: min(43vh, 338px);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 14px;
        box-shadow: var(--shadow, 0 10px 30px rgba(0,0,0,0.22));
        z-index: 1500;
        padding: 6px 9px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-family: inherit;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
      }
      .wm-poly-hud[hidden],
      .wm-poly-hud [hidden] { display: none !important; }
      body.sheet-open .wm-poly-hud,
      body.poly-card-open .wm-poly-hud { display: none !important; }
      .wm-poly-hud[hidden] { display: none !important; }
      body.sheet-open .wm-poly-hud { display: none !important; }
      .wm-poly-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .wm-poly-bar {
        display: flex;
        align-items: center;
        gap: 5px;
        flex: 1;
        min-width: 0;
      }
      .wm-poly-dot {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        flex: 0 0 18px;
        border: 2px solid rgba(255,255,255,0.85);
        box-shadow: 0 0 0 1px var(--border, #cbd5e1);
        cursor: pointer;
        transition: transform 0.15s ease, opacity 0.15s ease;
      }
      .wm-poly-dot:active { transform: scale(0.88); }
      .wm-poly-dot.is-hidden { opacity: 0.55; filter: grayscale(1); }
      .wm-poly-select {
        flex: 1;
        min-width: 0;
        height: 28px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f1f5f9);
        color: var(--text-main, #0f172a);
        font-size: 12px;
        font-weight: 600;
        padding: 0 6px;
      }
      .wm-poly-top-btns {
        display: flex;
        align-items: center;
        gap: 4px;
        flex: 0 0 auto;
      }
      .wm-poly-ibtn {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f1f5f9);
        color: var(--text-main, #0f172a);
        font-size: 13px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        touch-action: manipulation;
      }
      .wm-poly-ibtn.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #fff;
      }
      #btn-poly-toggle-drawer svg {
        display: block;
        transition: transform 0.2s ease;
      }
      #btn-poly-toggle-drawer:not(.active) svg {
        transform: rotate(180deg);
      }
      .wm-poly-ibtn.close:hover {
        background: rgba(239, 68, 68, 0.16);
        border-color: #ef4444;
        color: #ef4444;
      }

      /* Выдвижная панель стиля и вида */
      .wm-poly-drawer {
        border-top: 1px dashed var(--border, #cbd5e1);
        padding-top: 5px;
        display: flex;
        flex-direction: column;
        gap: 5px;
        flex: 1 1 auto;
        min-height: 0;
        max-height: min(25vh, 184px);
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        touch-action: pan-y;
        scrollbar-width: thin;
        scrollbar-color: var(--border-strong, #cbd5e1) transparent;
      }
      .wm-poly-drawer::-webkit-scrollbar,
      .wm-poly-mgr-list::-webkit-scrollbar,
      .wm-poly-ctrls::-webkit-scrollbar {
        width: 5px;
        height: 5px;
      }
      .wm-poly-drawer::-webkit-scrollbar-track,
      .wm-poly-mgr-list::-webkit-scrollbar-track,
      .wm-poly-ctrls::-webkit-scrollbar-track {
        background: transparent;
      }
      .wm-poly-drawer::-webkit-scrollbar-thumb,
      .wm-poly-mgr-list::-webkit-scrollbar-thumb,
      .wm-poly-ctrls::-webkit-scrollbar-thumb {
        background: var(--border-strong, #cbd5e1);
        border-radius: 999px;
      }
      .wm-poly-drawer::-webkit-scrollbar-thumb:hover,
      .wm-poly-mgr-list::-webkit-scrollbar-thumb:hover,
      .wm-poly-ctrls::-webkit-scrollbar-thumb:hover {
        background: var(--accent, #0284c7);
      }
      .wm-poly-drawer::-webkit-scrollbar-corner,
      .wm-poly-mgr-list::-webkit-scrollbar-corner {
        background: transparent;
      }
      [data-theme="night-vision"] .wm-poly-drawer,
      [data-theme="night-vision"] .wm-poly-mgr-list {
        scrollbar-color: #5c0f0f transparent;
      }
      [data-theme="night-vision"] .wm-poly-drawer::-webkit-scrollbar-thumb,
      [data-theme="night-vision"] .wm-poly-mgr-list::-webkit-scrollbar-thumb {
        background: #5c0f0f;
      }
      .wm-poly-drawer[hidden] { display: none !important; }
      .wm-poly-tabs {
        display: flex;
        gap: 4px;
        background: var(--bg-secondary, #f1f5f9);
        padding: 3px;
        border-radius: 8px;
      }
      .wm-poly-tab {
        flex: 1;
        border: none;
        background: transparent;
        color: var(--text-muted, #64748b);
        font-size: 11.5px;
        font-weight: 700;
        padding: 5px 8px;
        border-radius: 6px;
        cursor: pointer;
      }
      .wm-poly-tab.active {
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        box-shadow: 0 1px 3px rgba(0,0,0,0.12);
      }
      .wm-poly-swatches-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .wm-poly-swatch {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
        padding: 0;
        transition: transform 0.12s ease;
      }
      .wm-poly-swatch.active {
        border-color: var(--text-main, #0f172a);
        box-shadow: 0 0 0 2px var(--bg-primary, #fff) inset;
        transform: scale(1.1);
      }
      .wm-poly-color-custom {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        border: 1px solid var(--border, #cbd5e1);
        padding: 0;
        cursor: pointer;
        overflow: hidden;
        background: none;
      }
      .wm-poly-grid-2 {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 8px;
        align-items: center;
      }
      .wm-poly-field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 11px;
        min-width: 0;
      }
      .wm-poly-hud .styled-range {
        margin: 0; /* Убирает браузерный margin: 2px, вызывавший переполнение на 4px */
        width: 100%;
        max-width: 100%;
        min-width: 0;
        display: block;
      }
      .wm-poly-hud .styled-select {
        min-width: 0;
        max-width: 100%;
      }
      .wm-poly-field-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        color: var(--text-muted, #64748b);
        font-weight: 600;
      }
      .wm-poly-field-head b {
        color: var(--text-main, #0f172a);
      }
      .wm-poly-inline-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11.5px;
      }
      .wm-poly-chk {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .wm-poly-ext-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .wm-poly-ext-actions:empty { display: none; }

      /* Нижняя панель быстрых действий (удобна одним пальцем) */
      .wm-poly-bottom {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .wm-poly-stats {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
      }
      .wm-poly-stat-main {
        font-size: 12.5px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-stat-sub {
        font-size: 10.5px;
        color: var(--text-muted, #64748b);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-ctrls {
        display: flex;
        align-items: center;
        gap: 5px;
        flex: 0 0 auto;
        max-width: 100%;
        overflow-x: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--border-strong, #cbd5e1) transparent;
      }
      .wm-poly-label-pill.is-editing {
        pointer-events: none !important;
      }
      .wm-poly-collapsed-hint {
        font-size: 10.5px;
        line-height: 1.25;
        color: var(--text-muted, #64748b);
        background: var(--bg-secondary, #f1f5f9);
        border: 1px dashed var(--border, #cbd5e1);
        border-radius: 7px;
        padding: 4px 8px;
        text-align: center;
        cursor: pointer;
      }
      .wm-poly-collapsed-hint:hover {
        color: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
      }
      .wm-poly-btn {
        height: 32px;
        padding: 0 9px;
        border-radius: 9px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f1f5f9);
        color: var(--text-main, #0f172a);
        font-size: 12px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        cursor: pointer;
        touch-action: manipulation;
      }
      .wm-poly-btn:disabled { opacity: 0.4; cursor: default; }
      .wm-poly-btn.add-pt {
        background: rgba(16, 185, 129, 0.14);
        border-color: #10b981;
        color: #10b981;
      }
      .wm-poly-btn.primary {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #fff;
      }
      .wm-poly-btn.danger {
        color: var(--danger, #ef4444);
      }
      .wm-poly-btn.is-touch-active,
      .wm-poly-btn:active:not(:disabled) {
        transform: scale(0.93);
        filter: brightness(0.92);
      }

      /* Маркеры вершин и середин */
      .wm-poly-vertex-icon { background: transparent; border: none; }
      .wm-poly-vertex-wrap {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        position: relative;
        cursor: grab;
      }
      .wm-poly-vertex-dot {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #ffffff;
        border: 3px solid var(--poly-color, #10b981);
        box-shadow: 0 1px 4px rgba(0,0,0,0.45);
        transition: transform 0.12s ease;
      }
      .wm-poly-vertex-wrap.is-start .wm-poly-vertex-dot {
        width: 14px;
        height: 14px;
        background: var(--poly-color, #10b981);
        border-color: #ffffff;
      }
      .wm-poly-vertex-wrap.is-end .wm-poly-vertex-dot {
        box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--poly-color, #10b981);
      }
      .wm-poly-vertex-tag {
        position: absolute;
        top: -2px;
        right: -1px;
        font-size: 9px;
        font-weight: 800;
        background: #0f172a;
        color: #fff;
        padding: 0 3px;
        border-radius: 6px;
        line-height: 13px;
      }
      .wm-poly-midpoint-icon { background: transparent; border: none; }
      .wm-poly-midpoint-inner {
        width: 22px;
        height: 22px;
        margin: 3px;
        border-radius: 50%;
        background: rgba(255,255,255,0.9);
        border: 1.5px dashed var(--poly-color, #10b981);
        color: var(--poly-color, #10b981);
        font-size: 13px;
        font-weight: 800;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 1px 4px rgba(0,0,0,0.28);
        cursor: pointer;
      }
      .wm-poly-popup { text-align: center; min-width: 140px; }
      .wm-poly-popup-title { font-weight: 700; font-size: 12px; margin-bottom: 2px; }
      .wm-poly-popup-coords { font-family: monospace; font-size: 10.5px; opacity: 0.75; margin-bottom: 6px; }
      .wm-poly-popup-del {
        width: 100%;
        padding: 5px 8px;
        border-radius: 6px;
        border: 1px solid #ef4444;
        background: rgba(239,68,68,0.12);
        color: #ef4444;
        font-weight: 700;
        font-size: 11px;
        cursor: pointer;
      }

      /* Подписи полигонов на карте */
      .wm-poly-label-icon { background: transparent; border: none; }
      .wm-poly-label-pill {
        transform: translate(-50%, -50%);
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 8px;
        border-radius: 999px;
        background: rgba(15, 23, 42, 0.84);
        color: #f8fafc;
        border: 1px solid rgba(255,255,255,0.22);
        border-left: 3.5px solid var(--poly-color, #10b981);
        font-size: 11px;
        font-weight: 700;
        white-space: nowrap;
        max-width: 180px;
        box-shadow: 0 2px 6px rgba(0,0,0,0.3);
        cursor: pointer;
        pointer-events: auto;
      }
      .wm-poly-label-pill.compact {
        font-size: 10px;
        padding: 2px 6px;
        max-width: 110px;
      }
      .wm-poly-label-text {
        overflow: hidden;
        text-overflow: ellipsis;
      }

      /* Менеджер полигонов */
      .wm-poly-mgr-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
      }
      .wm-poly-mgr-list {
        max-height: 44vh;
        overflow-y: auto;
        overflow-x: hidden;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-right: 2px;
        scrollbar-width: thin;
        scrollbar-color: var(--border-strong, #cbd5e1) transparent;
      }
      .wm-poly-mgr-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
      }
      .wm-poly-mgr-row.active-poly {
        border-color: var(--accent, #0284c7);
      }
      .wm-poly-mgr-swatch {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        flex: 0 0 14px;
        border: 1px solid rgba(0,0,0,0.2);
      }
      .wm-poly-mgr-meta {
        flex: 1;
        min-width: 0;
        cursor: pointer;
      }
      .wm-poly-mgr-name {
        font-size: 13px;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-mgr-sub {
        font-size: 11px;
        color: var(--text-muted, #64748b);
      }
      .wm-poly-mgr-acts {
        display: flex;
        gap: 4px;
        flex: 0 0 auto;
      }
      .wm-poly-io-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--border, #cbd5e1);
      }
      @media (max-width: 480px) {
        .wm-poly-hud { padding: 6px 8px; }
        .wm-poly-btn { padding: 0 7px; font-size: 11.5px; height: 32px; }
        .wm-poly-ibtn { width: 29px; height: 29px; }
      }
      @media (max-width: 360px) {
        .wm-poly-bottom { flex-wrap: wrap; }
        .wm-poly-ctrls { width: 100%; justify-content: flex-end; }
      }
      .wm-poly-note-textarea {
        width: 100%;
        box-sizing: border-box;
        resize: vertical;
        min-height: 60px;
        max-height: 120px;
        font-size: 12.5px;
        line-height: 1.4;
        padding: 7px 9px;
        user-select: text;
        -webkit-user-select: text;
      }

      /* Карточка полигона (нижняя шторка) */
      .wm-poly-card {
        position: fixed;
        left: 50%;
        bottom: calc(12px + env(safe-area-inset-bottom, 0px));
        transform: translateX(-50%);
        width: min(460px, calc(100vw - 16px));
        max-height: min(38vh, 280px);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 16px;
        box-shadow: var(--shadow, 0 12px 32px rgba(0,0,0,0.28));
        z-index: 1550;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: inherit;
      }
      .wm-poly-card[hidden],
      .wm-poly-card [hidden] { display: none !important; }


      /* Компактный вид только для свёрнутой карточки */
      .wm-poly-card:not(.full) .wm-poly-card-head { padding: 7px 10px; }
      .wm-poly-card:not(.full) .wm-poly-card-alts { padding: 5px 10px; }
      .wm-poly-card:not(.full) .wm-poly-card-body { padding: 7px 10px 8px; gap: 6px; }
      .wm-poly-card:not(.full) .wm-poly-card-note-box { padding: 5px 8px; }
      .wm-poly-card:not(.full) .wm-poly-card-note-head { margin-bottom: 2px; font-size: 11px; }
      .wm-poly-card:not(.full) .wm-poly-card-note-text {
        font-size: 12px;
        line-height: 1.35;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .wm-poly-card:not(.full) .wm-poly-card-stat { padding: 4px 7px; }
      .wm-poly-card:not(.full) .wm-poly-card-coords { padding: 5px 8px; font-size: 11px; }
      .wm-poly-card:not(.full) .wm-poly-3d-summary { padding: 6px 8px; font-size: 12px; }
      .wm-poly-card:not(.full) .wm-poly-card-actions {
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 5px;
      }
      .wm-poly-card:not(.full) .wm-poly-card-actions .btn {
        font-size: 11px;
        padding: 5px 4px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
     .wm-poly-card.full .wm-poly-card-actions .btn {
        font-size: 12px;
        padding: 7px 10px;
      }
      .wm-poly-card-ext-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .wm-poly-card-ext-actions:empty {
        display: none;
      }
      .wm-poly-card-ext-actions .wm-poly-card-ext-btn {
        flex: 1 1 calc(50% - 3px);
        min-width: 120px;
        font-size: 12px;
        padding: 6px 8px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-card:not(.full) .wm-poly-card-ext-actions {
        gap: 5px;
      }
      .wm-poly-card:not(.full) .wm-poly-card-ext-actions .wm-poly-card-ext-btn {
        font-size: 11px;
        padding: 5px 7px;
      }

      .wm-poly-card.mini {
        max-height: 52px;
      }
      .wm-poly-card.mini .wm-poly-card-alts,
      .wm-poly-card.mini .wm-poly-card-body {
        display: none !important;
      }
      .wm-poly-card.full { max-height: 84vh; }
      .wm-poly-card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--border, #cbd5e1);
        flex: 0 0 auto;
      }
      .wm-poly-card-title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }
      .wm-poly-card-dot {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        flex: 0 0 14px;
        border: 2px solid rgba(255,255,255,0.85);
        box-shadow: 0 0 0 1px var(--border, #cbd5e1);
      }
      .wm-poly-card-title {
        margin: 0;
        font-size: 14.5px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-card-head-btns {
        display: flex;
        align-items: center;
        gap: 4px;
        flex: 0 0 auto;
      }
      .wm-poly-card-alts {
        display: flex;
        gap: 6px;
        padding: 7px 12px;
        overflow-x: auto;
        border-bottom: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
        flex: 0 0 auto;
      }
      .wm-poly-card-alt-chip {
        flex: 0 0 auto;
        padding: 4px 9px;
        border-radius: 999px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .wm-poly-card-alt-chip.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #fff;
      }
      .wm-poly-card-body {
        padding: 10px 12px 12px;
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        display: flex;
        flex-direction: column;
        gap: 10px;
        flex: 1 1 auto;
        min-height: 0;
        scrollbar-width: thin;
        scrollbar-color: var(--border-strong, #cbd5e1) transparent;
      }
      .wm-poly-card-body > * {
        flex-shrink: 0;
      }
      .wm-poly-card-body::-webkit-scrollbar { width: 5px; }
      .wm-poly-card-body::-webkit-scrollbar-track { background: transparent; }
      .wm-poly-card-body::-webkit-scrollbar-thumb {
        background: var(--border-strong, #cbd5e1);
        border-radius: 999px;
      }
      .wm-poly-card-note-box {
        background: var(--bg-secondary, #f8fafc);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 10px;
        padding: 9px 10px;
      }
      .wm-poly-card-note-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 5px;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--text-muted, #64748b);
      }
      .wm-poly-card-note-text {
        font-size: 13px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
        -webkit-user-select: text;
      }
      .wm-poly-card-note-text.empty {
        color: var(--text-muted, #64748b);
        font-style: italic;
        font-size: 12px;
      }
      .wm-poly-card-stats-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }
      .wm-poly-card-stat {
        background: var(--bg-secondary, #f8fafc);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 9px;
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .wm-poly-card-stat span {
        font-size: 10px;
        color: var(--text-muted, #64748b);
        font-weight: 600;
      }
      .wm-poly-card-stat b {
        font-size: 12px;
        font-weight: 800;
      }
      .wm-poly-card-coords {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px;
        border-radius: 9px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
        font-size: 11.5px;
        cursor: pointer;
      }
      .wm-poly-card-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }
      .wm-poly-3d-spoiler {
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 10px;
        background: var(--bg-secondary, #f8fafc);
        overflow: hidden;
      }
      .wm-poly-3d-summary {
        list-style: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        user-select: none;
      }
      .wm-poly-3d-summary::-webkit-details-marker { display: none; }
      .wm-poly-3d-summary-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .wm-poly-3d-chevron {
        font-size: 10px;
        color: var(--text-muted, #64748b);
        transition: transform 0.18s ease;
      }
      .wm-poly-3d-spoiler[open] .wm-poly-3d-chevron {
        transform: rotate(180deg);
      }
      .wm-poly-3d-spoiler[open] .wm-poly-3d-summary {
        border-bottom: 1px dashed var(--border, #cbd5e1);
      }
      .wm-poly-3d-body {
        padding: 9px 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-size: 11.5px;
      }
      .wm-poly-3d-status {
        padding: 10px 6px;
        text-align: center;
        color: var(--text-muted, #64748b);
        font-size: 12px;
      }
      .wm-poly-3d-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 8px;
        border-radius: 7px;
        background: rgba(2, 132, 199, 0.1);
        color: var(--accent, #0284c7);
        font-weight: 700;
        font-size: 11px;
      }
      .wm-poly-3d-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
      }
      .wm-poly-3d-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
      }
      .wm-poly-3d-kv {
        background: var(--bg-primary, #ffffff);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 8px;
        padding: 6px 7px;
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .wm-poly-3d-kv span {
        font-size: 10px;
        color: var(--text-muted, #64748b);
        font-weight: 600;
      }
      .wm-poly-3d-kv b {
        font-size: 12px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-3d-kv small {
        font-size: 10px;
        color: var(--text-muted, #64748b);
      }
      .wm-poly-3d-extrema {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }
      .wm-poly-3d-pt-btn {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        padding: 5px 8px;
        border-radius: 7px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .wm-poly-3d-pt-btn:hover {
        border-color: var(--accent, #0284c7);
      }
      .wm-poly-3d-bar-wrap {
        background: var(--bg-primary, #ffffff);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 8px;
        padding: 7px 8px;
        display: flex;
        flex-direction: column;
        gap: 5px;
      }
      .wm-poly-3d-bar {
        height: 8px;
        border-radius: 999px;
        overflow: hidden;
        display: flex;
        background: var(--border, #cbd5e1);
      }
      .wm-poly-3d-bar-legend {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 10px;
        font-size: 10px;
        color: var(--text-muted, #64748b);
      }
      .wm-poly-3d-bar-legend i {
        display: inline-block;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        margin-right: 3px;
      }
      .wm-poly-3d-spark {
        background: var(--bg-primary, #ffffff);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 8px;
        padding: 6px 8px 4px;
      }
      .wm-poly-3d-spark-head {
        display: flex;
        justify-content: space-between;
        font-size: 10px;
        font-weight: 600;
        color: var(--text-muted, #64748b);
        margin-bottom: 3px;
      }
      .wm-poly-3d-hatch-box {
        background: var(--bg-primary, #ffffff);
        border: 1px dashed var(--accent, #0284c7);
        border-radius: 8px;
        padding: 7px 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .wm-poly-3d-hatch-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .wm-poly-3d-summary-right {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: 0 0 auto;
      }
      .wm-poly-3d-refresh-btn {
        width: 24px;
        height: 24px;
        border-radius: 6px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: transform 0.15s ease, border-color 0.15s ease;
      }
      .wm-poly-3d-refresh-btn:hover {
        border-color: var(--accent, #0284c7);
      }
      .wm-poly-3d-refresh-btn.spinning {
        animation: wm-poly-spin 0.85s linear infinite;
        pointer-events: none;
        opacity: 0.75;
      }
      .wm-poly-3d-badge-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .wm-poly-3d-reload-chip {
        flex: 0 0 auto;
        padding: 3px 8px;
        border-radius: 7px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .wm-poly-3d-reload-chip:hover {
        border-color: var(--accent, #0284c7);
        color: var(--accent, #0284c7);
      }
      .wm-poly-3d-loader {
        background: var(--bg-primary, #ffffff);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 9px;
        padding: 9px 10px;
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .wm-poly-3d-loader-top {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 11.5px;
        font-weight: 700;
      }
      .wm-poly-3d-spinner {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        border: 2px solid var(--border, #cbd5e1);
        border-top-color: var(--accent, #0284c7);
        animation: wm-poly-spin 0.75s linear infinite;
        flex: 0 0 14px;
      }
      .wm-poly-3d-stage {
        flex: 1;
        min-width: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-3d-pct {
        font-family: ui-monospace, monospace;
        font-size: 11px;
        color: var(--accent, #0284c7);
        flex: 0 0 auto;
      }
      .wm-poly-3d-progress-track {
        width: 100%;
        height: 6px;
        border-radius: 999px;
        background: var(--bg-secondary, #e2e8f0);
        overflow: hidden;
      }
      .wm-poly-3d-progress-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, var(--accent, #0284c7), #10b981);
        transition: width 0.18s ease;
      }
      .wm-poly-3d-loader-meta {
        font-size: 10.5px;
        color: var(--text-muted, #64748b);
        display: flex;
        justify-content: space-between;
        gap: 8px;
      }
      @keyframes wm-poly-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      .wm-poly-tags-wrap {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-top: 4px;
      }
      .wm-poly-tag-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 7px;
        border-radius: 999px;
        background: var(--bg-secondary, #f1f5f9);
        border: 1px solid var(--border, #cbd5e1);
        font-size: 11px;
        font-weight: 600;
      }
      .wm-poly-tag-del {
        border: none;
        background: transparent;
        color: var(--text-muted, #64748b);
        cursor: pointer;
        padding: 0 2px;
        font-size: 11px;
        line-height: 1;
      }
      .wm-poly-tag-suggest {
        display: flex;
        flex-direction: column;
        gap: 2px;
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 8px;
        background: var(--bg-primary, #ffffff);
        max-height: 120px;
        overflow-y: auto;
        padding: 3px;
      }
      .wm-poly-tag-suggest-item {
        text-align: left;
        border: none;
        background: transparent;
        color: var(--text-main, #0f172a);
        padding: 5px 7px;
        border-radius: 6px;
        font-size: 11.5px;
        cursor: pointer;
      }
      .wm-poly-tag-suggest-item:hover {
        background: var(--bg-secondary, #f1f5f9);
      }
      .wm-poly-photos-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
        margin-top: 4px;
      }
      .wm-poly-photo-item {
        position: relative;
        aspect-ratio: 1;
        border-radius: 8px;
        overflow: hidden;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f1f5f9);
      }
      .wm-poly-photo-item img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
        cursor: pointer;
      }
      .wm-poly-photo-badge {
        position: absolute;
        left: 4px;
        bottom: 4px;
        padding: 1px 5px;
        border-radius: 5px;
        background: rgba(15, 23, 42, 0.78);
        color: #fff;
        font-size: 9.5px;
        font-weight: 700;
      }
      .wm-poly-photo-del {
        position: absolute;
        top: 3px;
        right: 3px;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: none;
        background: rgba(15, 23, 42, 0.78);
        color: #fff;
        font-size: 11px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
      }
      .wm-upload-status {
        font-size: 11.5px;
        font-weight: 600;
        padding: 6px 8px;
        border-radius: 8px;
        background: var(--bg-secondary, #f1f5f9);
        border: 1px solid var(--border, #cbd5e1);
      }
      .wm-upload-status.error {
        color: var(--danger, #ef4444);
        border-color: rgba(239, 68, 68, 0.4);
        background: rgba(239, 68, 68, 0.08);
      }
      .wm-poly-hud.is-drawing-stroke {
        opacity: 0.16 !important;
        pointer-events: none !important;
        transition: opacity 0.12s ease;
      }
      .wm-poly-mode-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
      }
      .wm-poly-mode-btn {
        height: 36px;
        padding: 0 8px;
        border-radius: 9px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f1f5f9);
        color: var(--text-main, #0f172a);
        font-size: 12px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        cursor: pointer;
        touch-action: manipulation;
      }
      .wm-poly-mode-btn.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #ffffff;
        box-shadow: 0 2px 6px rgba(2, 132, 199, 0.28);
      }
      .wm-poly-subcard {
        background: var(--bg-secondary, #f8fafc);
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 10px;
        padding: 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .wm-poly-tpl-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 5px;
      }
      .wm-poly-tpl-btn {
        height: 32px;
        padding: 0 6px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-poly-tpl-btn:active {
        transform: scale(0.96);
      }
      .wm-poly-xform-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .wm-poly-xform-row .wm-poly-btn {
        flex: 1 1 auto;
        height: 30px;
        font-size: 11px;
        padding: 0 6px;
      }
      .wm-poly-detail-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .wm-poly-step-btn {
        width: 32px;
        height: 32px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 15px;
        font-weight: 800;
        cursor: pointer;
        flex: 0 0 32px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        touch-action: manipulation;
      }
      .wm-poly-detail-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .wm-poly-detail-chip {
        padding: 4px 8px;
        border-radius: 7px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
      }
      .wm-poly-detail-chip.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #ffffff;
      }
      .wm-poly-cat-search-row {
        display: flex;
        gap: 5px;
        align-items: center;
      }
      .wm-poly-cat-list {
        max-height: 148px;
        overflow-y: auto;
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 8px;
        background: var(--bg-primary, #ffffff);
        display: flex;
        flex-direction: column;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
      }
      .wm-poly-cat-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        width: 100%;
        min-height: 34px;
        padding: 6px 8px;
        border: 0;
        border-bottom: 1px solid var(--border, #e2e8f0);
        background: transparent;
        color: var(--text-main, #0f172a);
        font-size: 12px;
        font-weight: 600;
        text-align: left;
        cursor: pointer;
        touch-action: manipulation;
      }
      .wm-poly-cat-item:last-child { border-bottom: 0; }
      .wm-poly-cat-item.selected {
        background: var(--accent-bg, #e0f2fe);
        color: var(--accent, #0284c7);
      }
      .wm-poly-cat-item-left {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1;
      }
      .wm-poly-cat-item-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .wm-poly-cat-item-id {
        font-size: 10.5px;
        color: var(--text-muted, #64748b);
        font-family: ui-monospace, monospace;
        flex-shrink: 0;
      }
      .wm-poly-sub-spoiler {
        border: 1px solid var(--border, #cbd5e1);
        border-radius: 9px;
        background: var(--bg-secondary, #f8fafc);
        overflow: hidden;
      }
      .wm-poly-sub-spoiler > summary {
        padding: 6px 9px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        list-style: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .wm-poly-sub-spoiler > summary::-webkit-details-marker { display: none; }
      .wm-poly-sub-spoiler-body {
        padding: 7px 9px;
        border-top: 1px solid var(--border, #cbd5e1);
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
    `;
    document.head.appendChild(style);
  }

  function ensureDOM() {
    if (!$('poly-hud')) {
      const hud = document.createElement('div');
      hud.id = 'poly-hud';
      hud.className = 'wm-poly-hud';
      hud.hidden = true;
      hud.innerHTML = `
        <div class="wm-poly-top">
          <div class="wm-poly-bar">
            <span id="poly-color-dot" class="wm-poly-dot" role="button" tabindex="0" title="Скрыть / показать полигон"></span>
            <select id="poly-select" class="wm-poly-select" title="Выбрать полигон"></select>
          </div>
          <div class="wm-poly-top-btns">
            <button type="button" id="btn-poly-rename" class="wm-poly-ibtn" title="Переименовать">✏️</button>
            <button type="button" id="btn-poly-new" class="wm-poly-ibtn" title="Создать новый полигон">＋</button>
            <button type="button" id="btn-poly-manager" class="wm-poly-ibtn" title="Список, удаление, экспорт/импорт">📋</button>
            <button type="button" id="btn-poly-toggle-drawer" class="wm-poly-ibtn active" title="Свернуть в минималистичный вид"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>
            <button type="button" id="btn-poly-close" class="wm-poly-ibtn close" title="Закрыть панель">✕</button>
          </div>
        </div>
        <div id="poly-collapsed-hint" class="wm-poly-collapsed-hint" hidden>
          ▲ Стрелка вверх разворачивает доп. настройки (стиль, заготовки, углы, Wikimapia)
        </div>

        <div id="poly-drawer" class="wm-poly-drawer">
          <div class="wm-poly-tabs">
            <button type="button" id="poly-tab-style" class="wm-poly-tab active">🎨 Стиль</button>
            <button type="button" id="poly-tab-view" class="wm-poly-tab">👁️ Вид</button>
            <button type="button" id="poly-tab-note" class="wm-poly-tab">📝 Заметка</button>
            <button type="button" id="poly-tab-wm" class="wm-poly-tab">🌐 Wikimapia</button>
          </div>

          <div id="poly-pane-style" style="display:flex; flex-direction:column; gap:7px;">
            <div class="wm-poly-swatches-row" id="poly-swatches"></div>

            <div class="wm-poly-inline-row">
              <label class="wm-poly-chk">
                <input type="checkbox" id="poly-sep-stroke-chk">
                <span>Отдельный цвет контура</span>
              </label>
              <div id="poly-stroke-color-wrap" style="display:flex; align-items:center; gap:6px;" hidden>
                <input type="color" id="poly-stroke-color-input" class="wm-poly-color-custom" value="#059669">
                <span id="poly-stroke-color-val" style="font-family:monospace; font-size:11px;">#059669</span>
              </div>
            </div>

            <div class="wm-poly-grid-2">
              <div class="wm-poly-field">
                <div class="wm-poly-field-head"><span>Толщина линии:</span><b id="poly-weight-val">2.5 px</b></div>
                <input type="range" id="poly-weight-slider" min="0.5" max="8" step="0.5" value="2.5" class="styled-range">
              </div>
              <div class="wm-poly-field">
                <div class="wm-poly-field-head"><span>Заливка:</span><b id="poly-fill-op-val">24%</b></div>
                <input type="range" id="poly-fill-op-slider" min="0" max="85" step="5" value="24" class="styled-range">
              </div>
            </div>

            <div class="wm-poly-grid-2">
              <div class="wm-poly-field">
                <div class="wm-poly-field-head"><span>Прозр. линии:</span><b id="poly-stroke-op-val">90%</b></div>
                <input type="range" id="poly-stroke-op-slider" min="10" max="100" step="5" value="90" class="styled-range">
              </div>
              <div class="wm-poly-field">
                <div class="wm-poly-field-head"><span>Контур:</span></div>
                <select id="poly-dash-select" class="styled-select" style="font-size:11.5px; padding:3px 6px;">
                  <option value="">Сплошная</option>
                  <option value="6, 5">Пунктир</option>
                  <option value="10, 4, 2, 4">Штрих-пунктир</option>
                </select>
              </div>
            </div>
          </div>

          <div id="poly-pane-view" style="display:flex; flex-direction:column; gap:8px;" hidden>
            <!-- Способ рисования -->
            <div class="wm-poly-subcard">
              <div class="wm-poly-field-head">
                <span>✏️ Способ рисования полигона:</span>
              </div>
              <div class="wm-poly-mode-grid" id="poly-draw-mode-grid">
                <button type="button" class="wm-poly-mode-btn active" data-draw-mode="clicks">👆 Кликами</button>
                <button type="button" class="wm-poly-mode-btn" data-draw-mode="crosshair_trace">✛ Перекрестием</button>
                <button type="button" class="wm-poly-mode-btn" data-draw-mode="freehand">✏️ Пальцем</button>
                <button type="button" class="wm-poly-mode-btn" data-draw-mode="templates">🔷 Заготовки</button>
              </div>

              <!-- Панель режима перекрестия -->
              <div id="poly-sub-crosshair" style="display:flex; flex-direction:column; gap:5px;" hidden>
                <div style="font-size:11px; color:var(--text-muted); line-height:1.35;">
                  Двигайте карту под перекрестием в центре — контур рисуется по его следу.
                </div>
                <div style="display:flex; gap:5px;">
                  <button type="button" id="btn-poly-cross-toggle" class="wm-poly-btn primary" style="flex:1.4; height:32px;">⏸ Пауза</button>
                  <button type="button" id="btn-poly-cross-reset" class="wm-poly-btn" style="flex:1; height:32px;">🔄 Заново</button>
                  <button type="button" id="btn-poly-cross-done" class="wm-poly-btn" style="height:32px;">✓ Готово</button>
                </div>
              </div>

              <!-- Панель режима пальца -->
              <div id="poly-sub-freehand" style="display:flex; flex-direction:column; gap:5px;" hidden>
                <div id="poly-freehand-hint" style="font-size:11px; color:var(--text-muted); line-height:1.35;">
                  Ведите одним пальцем по экрану, не отрывая (зум двумя пальцами).
                </div>
                <div style="display:flex; gap:5px;">
                  <button type="button" id="btn-poly-freehand-arm" class="wm-poly-btn primary" style="flex:1.5; height:32px;">✏️ Обвести пальцем</button>
                  <button type="button" id="btn-poly-freehand-clear" class="wm-poly-btn" style="flex:1; height:32px;">🗑️ Очистить</button>
                </div>
              </div>

              <!-- Панель заготовок -->
              <div id="poly-sub-templates" style="display:flex; flex-direction:column; gap:6px;" hidden>
                <div class="wm-poly-tpl-grid" id="poly-templates-grid">
                  <button type="button" class="wm-poly-tpl-btn" data-tpl="square">⬜ Квадрат</button>
                  <button type="button" class="wm-poly-tpl-btn" data-tpl="rect">▭ Прямоуг.</button>
                  <button type="button" class="wm-poly-tpl-btn" data-tpl="triangle">△ Треуг.</button>
                  <button type="button" class="wm-poly-tpl-btn" data-tpl="hexagon">⬡ 6-угол.</button>
                  <button type="button" class="wm-poly-tpl-btn" data-tpl="circle">◯ Круг</button>
                  <button type="button" class="wm-poly-tpl-btn" data-tpl="l_shape">⌐ Г-форма</button>
                </div>
                <div class="wm-poly-xform-row">
                  <button type="button" id="btn-poly-tpl-smaller" class="wm-poly-btn" title="Уменьшить">🔍−</button>
                  <button type="button" id="btn-poly-tpl-bigger" class="wm-poly-btn" title="Увеличить">🔍+</button>
                  <button type="button" id="btn-poly-tpl-rot-l" class="wm-poly-btn" title="Повернуть влево на 15°">↺ 15°</button>
                  <button type="button" id="btn-poly-tpl-rot-r" class="wm-poly-btn" title="Повернуть вправо на 15°">↻ 15°</button>
                  <button type="button" id="btn-poly-tpl-center" class="wm-poly-btn" title="Переместить в центр экрана">🎯 Сюда</button>
                </div>
              </div>
            </div>

            <!-- Детализация (число углов) -->
            <div id="poly-detail-box" class="wm-poly-subcard" hidden>
              <div class="wm-poly-field-head">
                <span>📐 Детализация (число углов):</span>
                <b id="poly-detail-val">4 углов</b>
              </div>
              <div class="wm-poly-detail-row">
                <button type="button" id="btn-poly-detail-minus" class="wm-poly-step-btn" title="Меньше углов">−</button>
                <input type="range" id="poly-detail-slider" min="3" max="64" step="1" value="4" class="styled-range" style="flex:1;">
                <button type="button" id="btn-poly-detail-plus" class="wm-poly-step-btn" title="Больше углов">＋</button>
              </div>
              <div class="wm-poly-detail-chips" id="poly-detail-chips">
                <button type="button" class="wm-poly-detail-chip" data-n="3">3</button>
                <button type="button" class="wm-poly-detail-chip" data-n="4">4</button>
                <button type="button" class="wm-poly-detail-chip" data-n="6">6</button>
                <button type="button" class="wm-poly-detail-chip" data-n="8">8</button>
                <button type="button" class="wm-poly-detail-chip" data-n="12">12</button>
                <button type="button" class="wm-poly-detail-chip" data-n="24">24</button>
                <button type="button" class="wm-poly-detail-chip" data-n="max">Макс</button>
              </div>
              <button type="button" id="btn-poly-detail-regularize" class="wm-poly-btn" style="width:100%; height:30px; margin-top:2px;" title="Привести углы к среднему значению (прямоугольник / ровная фигура)">📐 Выровнять углы (прямоугольник / фигура)</button>
            </div>

            <!-- Настройки видимости и зумов -->
            <details class="wm-poly-sub-spoiler" open>
              <summary>
                <span>🔍 Отображение на карте и зумы</span>
                <span style="font-size:10px; color:var(--text-muted);">▼</span>
              </summary>
              <div class="wm-poly-sub-spoiler-body">
                <div class="wm-poly-inline-row">
                  <span style="font-weight:600;">Этот полигон с зума:</span>
                  <select id="poly-own-min-zoom-select" class="styled-select" style="width:auto; font-size:11.5px; padding:4px 8px;">
                    <option value="">По умолчанию (общий)</option>
                    <option value="3">3+ (Всегда)</option>
                    <option value="5">5+</option>
                    <option value="6">6+</option>
                    <option value="7">7+</option>
                    <option value="8">8+ (Регион)</option>
                    <option value="9">9+</option>
                    <option value="10">10+ (Район)</option>
                    <option value="11">11+</option>
                    <option value="12">12+ (Местность)</option>
                    <option value="13">13+</option>
                    <option value="14">14+ (Детально)</option>
                    <option value="15">15+</option>
                    <option value="16">16+</option>
                    <option value="17">17+</option>
                  </select>
                </div>

                <div class="wm-poly-inline-row">
                  <span style="font-weight:600; color:var(--text-muted);">Общий зум по умолчанию:</span>
                  <select id="poly-min-zoom-select" class="styled-select" style="width:auto; font-size:11.5px; padding:4px 8px;">
                    <option value="3">3+ (Всегда)</option>
                    <option value="6" selected>6+ (По умолчанию)</option>
                    <option value="8">8+ (Регион)</option>
                    <option value="10">10+ (Район)</option>
                    <option value="12">12+ (Местность)</option>
                  </select>
                </div>

                <div class="wm-poly-grid-2">
                  <label class="wm-poly-chk">
                    <input type="checkbox" id="poly-show-labels-chk" checked>
                    <span>Названия на карте</span>
                  </label>
                  <label class="wm-poly-chk">
                    <input type="checkbox" id="poly-lod-chk" checked>
                    <span>Упрощение (LOD)</span>
                  </label>
                  <label class="wm-poly-chk" style="grid-column: span 2;" title="Выбор полигона перекрестием или кликом с мгновенным открытием карточки">
                    <input type="checkbox" id="poly-clickable-chk" checked>
                    <span>Кликабельный полигон (карточка при клике/прицеле)</span>
                  </label>
                </div>

                <div style="display:flex; gap:6px;">
                  <button type="button" id="btn-poly-fit" class="wm-poly-btn" style="flex:1; height:30px;">🎯 Перейти</button>
                  <button type="button" id="btn-poly-open-mgr-2" class="wm-poly-btn" style="flex:1; height:30px;">📋 Список / GeoJSON</button>
                </div>
              </div>
            </details>

            <div id="poly-ext-actions" class="wm-poly-ext-actions"></div>
          </div>
          <div id="poly-pane-note" style="display:flex; flex-direction:column; gap:6px;" hidden>
            <div class="wm-poly-inline-row">
              <span style="font-weight:600; font-size:11.5px;">Заметка к полигону:</span>
              <span style="display:flex; align-items:center; gap:8px;">
                <button type="button" id="btn-poly-note-clear" class="btn-link" style="font-size:11px;" hidden>Очистить</button>
                <b id="poly-note-count" style="font-size:11px; color:var(--text-muted);">0 / 300</b>
              </span>
            </div>
            <textarea id="poly-note-input" class="styled-input wm-poly-note-textarea" rows="3" maxlength="300" placeholder="Введите заметку для этого полигона (до 300 символов)…"></textarea>
          </div>

          <div id="poly-pane-wm" class="wm-poly-wm-pane" style="display:flex; flex-direction:column; gap:7px;" hidden>
            <div id="poly-wm-auth-slot"></div>

            <div class="wm-poly-field">
              <div class="wm-poly-field-head"><span>Название объекта:</span></div>
              <input type="text" id="poly-wm-name" class="styled-input" maxlength="80" placeholder="Название для Wikimapia" style="padding:6px 8px; font-size:12px;">
            </div>

            <div class="wm-poly-field">
              <div class="wm-poly-field-head">
                <span>Описание (Wikimapia):</span>
                <b id="poly-wm-desc-count" style="font-size:10.5px;">0 / 5000</b>
              </div>
              <textarea id="poly-wm-desc" class="styled-input wm-poly-note-textarea" rows="3" maxlength="5000" placeholder="Подробное описание объекта…"></textarea>
            </div>

            <div class="wm-poly-field">
              <div class="wm-poly-field-head">
                <span>Категории (выберите одну или несколько):</span>
                <button type="button" id="btn-poly-wm-cat-sync" class="btn-link" style="font-size:10.5px;" title="Подгрузить категории с сервера Wikimapia">🔄 С сервера</button>
              </div>
              <div id="poly-wm-tags-list" class="wm-poly-tags-wrap"></div>
              <div class="wm-poly-cat-search-row">
                <div class="input-with-action" style="flex:1;">
                  <input type="text" id="poly-wm-tag-input" class="styled-input" placeholder="Поиск категории по названию или ID…" autocomplete="off" style="padding:5px 28px 5px 8px; font-size:12px;">
                  <button type="button" id="btn-poly-wm-tag-clear" class="input-action-btn" title="Очистить поиск" hidden>✕</button>
                </div>
                <button type="button" id="btn-poly-wm-tag-add" class="wm-poly-btn" style="height:30px; padding:0 10px;" title="Добавить свой тэг">＋</button>
              </div>
              <div id="poly-wm-cat-list" class="wm-poly-cat-list"></div>
            </div>

            <div class="wm-poly-inline-row">
              <label class="wm-poly-chk">
                <input type="checkbox" id="poly-wm-is-building">
                <span>🏢 Это здание (is_building)</span>
              </label>
              <select id="poly-wm-lang" class="styled-select" style="width:auto; font-size:11px; padding:3px 6px;">
                <option value="ru">Язык: RU</option>
                <option value="en">Язык: EN</option>
                <option value="uk">Язык: UK</option>
                <option value="be">Язык: BE</option>
              </select>
            </div>

            <details class="spoiler sub-spoiler" style="margin:0;">
              <summary class="spoiler-title sub-spoiler-title" style="padding:5px 8px; font-size:11px;">
                <span>➕ Доп. поля (Википедия, улица, дом)</span>
                <span class="chevron">▼</span>
              </summary>
              <div class="spoiler-body" style="padding:7px; display:flex; flex-direction:column; gap:5px;">
                <input type="text" id="poly-wm-wiki" class="styled-input" placeholder="Ссылка на Википедию (необязательно)" style="padding:5px 7px; font-size:11.5px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span style="font-size:11px; color:var(--text-muted);">Улица и номер дома:</span>
                  <button type="button" id="btn-poly-wm-streets" class="btn-link" style="font-size:11px;">🔍 Ближайшие улицы</button>
                </div>
                <div id="poly-wm-streets-list" class="wm-pe-streets-list" hidden></div>
                <div style="display:grid; grid-template-columns: 0.7fr 1.6fr 0.8fr; gap:5px;">
                  <input type="text" id="poly-wm-street-id" class="styled-input" placeholder="street_id" style="padding:5px 7px; font-size:11.5px;">
                  <input type="text" id="poly-wm-street-name" class="styled-input" placeholder="Название улицы" style="padding:5px 7px; font-size:11.5px;">
                  <input type="text" id="poly-wm-building-number" class="styled-input" placeholder="Дом №" style="padding:5px 7px; font-size:11.5px;">
                </div>
              </div>
            </details>

            <div class="wm-poly-field">
              <div class="wm-poly-field-head">
                <span>📷 Фото (авто-JPEG ≤ 1.9 МБ):</span>
                <button type="button" id="btn-poly-wm-photo-add" class="btn-link" style="font-size:11.5px;">＋ Прикрепить фото</button>
              </div>
              <input type="file" id="poly-wm-photo-input" accept="image/*" multiple style="display:none;">
              <div id="poly-wm-photos-list" class="wm-poly-photos-grid"></div>
            </div>

            <div id="poly-wm-pub-status" class="wm-upload-status" hidden></div>

            <div style="display:flex; gap:6px; align-items:center;">
              <button type="button" id="btn-poly-wm-publish" class="wm-poly-btn primary" style="flex:1;">🚀 Отправить на Wikimapia</button>
              <button type="button" id="btn-poly-wm-edit-contour" class="wm-poly-btn" title="Свернуть панель и править контур на карте">⬠ Контур</button>
              <button type="button" id="btn-poly-wm-open-full" class="wm-poly-btn" title="Открыть полную форму объекта Wikimapia">📝</button>
              <a id="link-poly-wm-view" class="wm-poly-btn" target="_blank" rel="noopener noreferrer" hidden title="Открыть созданный объект на Wikimapia">🌐 ↗</a>
            </div>
          </div>
        </div>



        <div class="wm-poly-bottom">
          <div class="wm-poly-stats">
            <span id="poly-status-main" class="wm-poly-stat-main">0 вершин</span>
            <span id="poly-status-sub" class="wm-poly-stat-sub">Нажмите на карту для точки</span>
          </div>
          <div class="wm-poly-ctrls">
            <button type="button" id="btn-poly-wm-apply-geom" class="wm-poly-btn primary" hidden title="Передать этот контур в форму объекта Wikimapia">✓ В объект WM</button>
            <button type="button" id="btn-poly-add-cross" class="wm-poly-btn add-pt" title="Добавить вершину в центр перекрестия">🎯 +Узел</button>
            <button type="button" id="btn-poly-regularize" class="wm-poly-btn" title="Выровнять углы и стороны (прямоугольник / ровная фигура)">📐</button>
            <button type="button" id="btn-poly-undo" class="wm-poly-btn" title="Отменить последнее действие">↩</button>
            <button type="button" id="btn-poly-del" class="wm-poly-btn danger" title="Удалить этот полигон">🗑️</button>
            <button type="button" id="btn-poly-finish" class="wm-poly-btn primary" title="Завершить редактирование вершин">✓</button>
          </div>
        </div>
      `;
      document.body.appendChild(hud);
      L.DomEvent.disableClickPropagation(hud);
      L.DomEvent.disableScrollPropagation(hud);
      ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evtName => {
        hud.addEventListener(evtName, (ev) => {
          ev.stopPropagation();
        }, { passive: true });
      });
    }

    if (!$('modal-poly-manager')) {
      const modal = document.createElement('div');
      modal.id = 'modal-poly-manager';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-box modal-box-large">
          <div class="modal-header">
            <h3>⬠ Полигоны (<span id="poly-mgr-count">0</span>)</h3>
            <button type="button" class="modal-close-x" id="poly-mgr-x">✕</button>
          </div>

          <div class="search-input-wrap" style="margin-bottom:8px;">
            <input type="text" id="poly-mgr-search" class="styled-input" placeholder="Поиск полигона по названию…" autocomplete="off">
            <button type="button" id="poly-mgr-search-clear" class="search-clear-btn" hidden>✕</button>
          </div>

          <div class="wm-poly-mgr-toolbar">
            <div style="display:flex; gap:8px; align-items:center;">
              <button type="button" id="poly-mgr-select-all" class="btn-link">Выбрать все</button>
              <span style="color:var(--text-muted);">·</span>
              <button type="button" id="poly-mgr-deselect-all" class="btn-link">Снять</button>
              <span style="color:var(--text-muted);">·</span>
              <button type="button" id="poly-mgr-clean-empty" class="btn-link" title="Удалить незамкнутые (&lt; 3 точек)">🧹 Пустые</button>
            </div>
            <button type="button" id="poly-mgr-del-selected" class="btn btn-danger-outline" style="font-size:11.5px; padding:4px 10px;" hidden>
              🗑️ Удалить (<span id="poly-mgr-sel-count">0</span>)
            </button>
          </div>

          <div id="poly-mgr-list" class="wm-poly-mgr-list"></div>

          <div id="poly-paste-panel" style="margin-top:10px; padding:8px; border:1px solid var(--border); border-radius:8px; background:var(--bg-secondary);" hidden>
            <textarea id="poly-paste-textarea" class="styled-input" rows="4" placeholder="Вставьте GeoJSON или KML…"></textarea>
            <div style="display:flex; gap:6px; justify-content:flex-end; margin-top:6px;">
              <button type="button" id="btn-poly-paste-cancel" class="btn btn-secondary" style="font-size:11.5px; padding:5px 10px;">Отмена</button>
              <button type="button" id="btn-poly-paste-apply" class="btn btn-primary" style="font-size:11.5px; padding:5px 10px;">Импортировать</button>
            </div>
          </div>

          <div class="wm-poly-io-grid">
            <button type="button" id="btn-poly-export-file" class="btn btn-secondary" style="font-size:12px;">💾 Экспорт GeoJSON</button>
            <button type="button" id="btn-poly-export-copy" class="btn btn-secondary" style="font-size:12px;">📋 Копировать GeoJSON</button>
            <button type="button" id="btn-poly-import-file" class="btn btn-primary" style="font-size:12px;">📂 Импорт файла</button>
            <button type="button" id="btn-poly-import-paste" class="btn btn-secondary" style="font-size:12px;">📝 Вставить текст</button>
            <input type="file" id="poly-import-file-input" accept=".geojson,.json,.kml" style="display:none;">
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }
    if (!$('poly-card')) {
      const card = document.createElement('section');
      card.id = 'poly-card';
      card.className = 'wm-poly-card';
      card.hidden = true;
      card.setAttribute('role', 'dialog');
      card.innerHTML = `
        <div class="wm-poly-card-head">
          <div class="wm-poly-card-title-wrap">
            <span id="poly-card-dot" class="wm-poly-card-dot"></span>
            <h3 id="poly-card-title" class="wm-poly-card-title">Полигон</h3>
            <button type="button" id="btn-poly-card-rename" class="wm-poly-ibtn" style="width:26px;height:26px;font-size:12px;" title="Переименовать">✏️</button>
          </div>
          <div class="wm-poly-card-head-btns">
            <button type="button" id="btn-poly-card-mini" class="wm-poly-ibtn" style="width:28px;height:28px;" title="Свернуть к минимуму">▾</button>
            <button type="button" id="btn-poly-card-expand" class="wm-poly-ibtn" style="width:28px;height:28px;" title="Развернуть">⤢</button>
            <button type="button" id="btn-poly-card-close" class="wm-poly-ibtn close" style="width:28px;height:28px;" title="Закрыть">✕</button>
          </div>
        </div>
        <div id="poly-card-alts" class="wm-poly-card-alts" hidden></div>
        <div id="poly-card-body" class="wm-poly-card-body"></div>
      `;
      document.body.appendChild(card);
      L.DomEvent.disableClickPropagation(card);
      L.DomEvent.disableScrollPropagation(card);
    }
  }

 // Заменить renderSwatches целиком:
 function renderSwatches(activeColor) {
    const wrap = $('poly-swatches');
    if (!wrap) return;
    const norm = (activeColor || DEFAULT_STYLE.color).toLowerCase();

    if (!wrap.dataset.built) {
      wrap.dataset.built = '1';
      wrap.innerHTML = '';
      PRESET_COLORS.forEach(c => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wm-poly-swatch';
        btn.dataset.color = c.toLowerCase();
        btn.style.backgroundColor = c;
        btn.title = c;
        btn.onclick = () => {
          applyColorToActive(c);
          renderVertices();
          renderMidpoints();
        };
        wrap.appendChild(btn);
      });

      const picker = document.createElement('input');
      picker.type = 'color';
      picker.id = 'poly-color-input';
      picker.className = 'wm-poly-color-custom';
      picker.title = 'Произвольный цвет';
      picker.oninput = (e) => applyColorToActive(e.target.value);
      picker.onchange = () => {
        renderVertices();
        renderMidpoints();
      };
      wrap.appendChild(picker);
    }

    wrap.querySelectorAll('.wm-poly-swatch').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.color === norm);
    });
    const picker = $('poly-color-input');
    if (picker && picker !== document.activeElement) {
      picker.value = activeColor || DEFAULT_STYLE.color;
    }
  }

  function applyColorToActive(hex) {
    const active = getActivePolygon();
    if (!active || !hex) return;
    active.style.color = hex;
    active.updatedAt = Date.now();
    saveStoredPolygons(false);
    renderActiveShapeOnly();
    updateHudValues();
    notifyChange('styled', active.id);
  }

  function updateHudValues() {
    const hud = $('poly-hud');
    if (!hud || !isOpen) return;

    const active = getActivePolygon();
    const selectEl = $('poly-select');
    if (selectEl) {
      selectEl.innerHTML = '';
      polygons.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.hidden ? '🙈 ' : ''}${p.name} (${p.points.length} т.)`;
        if (p.id === activePolyId) opt.selected = true;
        selectEl.appendChild(opt);
      });
    }

    if (!active) return;
    const st = active.style || DEFAULT_STYLE;

    const dot = $('poly-color-dot');
    if (dot) {
      dot.classList.toggle('is-hidden', !!active.hidden);
      dot.style.backgroundColor = active.hidden ? '#94a3b8' : st.color;
    }

    const ptsCount = active.points.length;
    const mainEl = $('poly-status-main');
    const subEl = $('poly-status-sub');
    if (mainEl) {
      if (drawMode === 'crosshair_trace' && isTracingCrosshair) {
        mainEl.textContent = `✛ ${ptsCount} т. (след)`;
      } else {
        mainEl.textContent = ptsCount >= 3
          ? `⬠ ${ptsCount} угл. · ${fmtArea(computePolygonAreaM2(active))}`
          : `${ptsCount} т. ${ptsCount < 3 ? `(ещё ${3 - ptsCount} до полигона)` : ''}`;
      }
    }
    if (subEl) {
      if (active.hidden) subEl.textContent = 'Скрыт с карты (нажмите на серый круг)';
      else if (drawMode === 'freehand') {
        subEl.textContent = freehandArmed
          ? 'Ведите пальцем по карте (2 пальца — зум)'
          : 'Нажмите «✏️ Обвести», чтобы нарисовать заново';
      } else if (drawMode === 'crosshair_trace') {
        subEl.textContent = isTracingCrosshair
          ? 'Двигайте карту — прицел рисует контур'
          : 'Пауза — нажмите «▶ Вести» или «✓»';
      } else if (drawMode === 'templates') {
        subEl.textContent = 'Заготовки и настройка углов во вкладке «Вид»';
      } else if (!isEditing) subEl.textContent = 'Зафиксирован (нажмите ✏️ для правки)';
      else if (pendingExternalGeomEdit && pendingExternalGeomEdit.wmPlaceId > 0) {
        subEl.textContent = 'Фиолет. пунктир — старый · Зелёный — новый';
      } else subEl.textContent = 'Тапайте по карте или «🎯 +Узел»';
    }

    const hasUndo = !!(active._undoStack && active._undoStack.length > 0) || ptsCount > 0;
    if ($('btn-poly-undo')) $('btn-poly-undo').disabled = !hasUndo || !isEditing;
    if ($('btn-poly-regularize')) $('btn-poly-regularize').disabled = ptsCount < 3 || !isEditing;

    const addCrossBtn = $('btn-poly-add-cross');
    if (addCrossBtn) {
      if (drawMode === 'freehand') {
        addCrossBtn.disabled = false;
        addCrossBtn.textContent = freehandArmed ? '✋ Карта' : '✏️ Обвести';
        addCrossBtn.title = freehandArmed ? 'Отпустить экран для перемещения карты' : 'Обвести контур пальцем по экрану';
      } else if (drawMode === 'crosshair_trace') {
        addCrossBtn.disabled = false;
        addCrossBtn.textContent = isTracingCrosshair ? '⏸ Пауза' : '▶ Вести';
        addCrossBtn.title = isTracingCrosshair ? 'Приостановить рисование прицелом' : 'Продолжить рисование прицелом';
      } else {
        addCrossBtn.disabled = !isEditing;
        addCrossBtn.textContent = '🎯 +Узел';
        addCrossBtn.title = 'Добавить вершину в центр перекрестия';
      }
    }

    const finBtn = $('btn-poly-finish');
    if (finBtn) {
      if (drawMode === 'crosshair_trace' && isTracingCrosshair) {
        finBtn.textContent = '✓ Готово';
        finBtn.classList.add('primary');
      } else {
        finBtn.textContent = isEditing ? '✓ Готово' : '✏️ Править';
        finBtn.classList.toggle('primary', isEditing);
      }
    }

    // Вкладка стиля
    renderSwatches(st.color);

    const hasSepStroke = !!st.strokeColor;
    if ($('poly-sep-stroke-chk')) $('poly-sep-stroke-chk').checked = hasSepStroke;
    if ($('poly-stroke-color-wrap')) $('poly-stroke-color-wrap').hidden = !hasSepStroke;
    if ($('poly-stroke-color-input')) $('poly-stroke-color-input').value = st.strokeColor || st.color;
    if ($('poly-stroke-color-val')) $('poly-stroke-color-val').textContent = st.strokeColor || st.color;

    if ($('poly-weight-slider')) $('poly-weight-slider').value = st.weight;
    if ($('poly-weight-val')) $('poly-weight-val').textContent = `${st.weight} px`;

    const fillPct = Math.round((st.fillOpacity ?? 0.24) * 100);
    if ($('poly-fill-op-slider')) $('poly-fill-op-slider').value = fillPct;
    if ($('poly-fill-op-val')) $('poly-fill-op-val').textContent = `${fillPct}%`;

    const strokePct = Math.round((st.strokeOpacity ?? 0.9) * 100);
    if ($('poly-stroke-op-slider')) $('poly-stroke-op-slider').value = strokePct;
    if ($('poly-stroke-op-val')) $('poly-stroke-op-val').textContent = `${strokePct}%`;

    if ($('poly-dash-select')) $('poly-dash-select').value = st.dashArray || '';

    // Вкладка отображения — режимы рисования и детализация углов
    document.querySelectorAll('#poly-draw-mode-grid .wm-poly-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.drawMode === drawMode);
    });
    if ($('poly-sub-crosshair')) $('poly-sub-crosshair').hidden = drawMode !== 'crosshair_trace';
    if ($('poly-sub-freehand')) $('poly-sub-freehand').hidden = drawMode !== 'freehand';
    if ($('poly-sub-templates')) $('poly-sub-templates').hidden = drawMode !== 'templates';

    const crossToggleBtn = $('btn-poly-cross-toggle');
    if (crossToggleBtn) {
      crossToggleBtn.textContent = isTracingCrosshair ? '⏸ Пауза' : '▶ Вести';
      crossToggleBtn.classList.toggle('primary', isTracingCrosshair);
    }

    const fhArmBtn = $('btn-poly-freehand-arm');
    const fhHintEl = $('poly-freehand-hint');
    if (fhArmBtn) {
      fhArmBtn.textContent = freehandArmed ? '✋ Пауза (двигать карту)' : '✏️ Обвести пальцем';
      fhArmBtn.classList.toggle('primary', !freehandArmed);
    }
    if (fhHintEl) {
      fhHintEl.textContent = freehandArmed
        ? 'Режим рисования включён: ведите пальцем по экрану (2 пальца — зум).'
        : 'Карта свободна для сдвига. Нажмите «✏️ Обвести пальцем», чтобы нарисовать контур.';
    }

    const detailBox = $('poly-detail-box');
    if (detailBox) {
      const hasShape = ptsCount >= 3 || (active._rawPoints && active._rawPoints.length >= 3);
      detailBox.hidden = !hasShape;
      if (hasShape) {
        const rawLen = (active._rawPoints && active._rawPoints.length >= 3) ? active._rawPoints.length : ptsCount;
        const maxCorners = active._templateShape === 'circle' ? 64 : Math.max(3, Math.min(120, rawLen));
        const curCorners = Math.max(3, ptsCount);
        const detSlider = $('poly-detail-slider');
        const detVal = $('poly-detail-val');
        if (detSlider && detSlider !== document.activeElement) {
          detSlider.min = '3';
          detSlider.max = String(Math.max(3, maxCorners));
          detSlider.value = String(Math.min(maxCorners, curCorners));
        }
        if (detVal) {
          const extraRaw = (rawLen > curCorners && active._templateShape !== 'circle') ? ` (исх. ${rawLen})` : '';
          detVal.textContent = `${curCorners} угл.${extraRaw}`;
        }
        document.querySelectorAll('#poly-detail-chips .wm-poly-detail-chip').forEach(ch => {
          const val = ch.dataset.n;
          if (val === 'max') {
            ch.hidden = maxCorners <= 24;
            ch.classList.toggle('active', curCorners >= maxCorners);
          } else {
            const num = parseInt(val, 10);
            ch.hidden = num > maxCorners && active._templateShape !== 'circle';
            ch.classList.toggle('active', curCorners === num);
          }
        });
      }
    }

    // Вкладка отображения
    if ($('poly-min-zoom-select')) $('poly-min-zoom-select').value = String(settings.minDisplayZoom);
    const ownZoomSel = $('poly-own-min-zoom-select');
    if (ownZoomSel) {
      if (ownZoomSel.options[0]) {
        ownZoomSel.options[0].textContent = `По умолчанию (z${settings.minDisplayZoom}+)`;
      }
      ownZoomSel.value = active.minZoom != null ? String(active.minZoom) : '';
    }
    if ($('poly-show-labels-chk')) $('poly-show-labels-chk').checked = !!settings.showLabels;
    if ($('poly-lod-chk')) $('poly-lod-chk').checked = !!settings.lodEnabled;

    if ($('poly-clickable-chk')) $('poly-clickable-chk').checked = active.clickable !== false;

    const noteVal = active.notes || '';
    const noteInp = $('poly-note-input');
    if (noteInp && noteInp !== document.activeElement && noteInp.value !== noteVal) {
      noteInp.value = noteVal;
    }
    if ($('poly-note-count')) $('poly-note-count').textContent = `${noteVal.length} / ${MAX_NOTE_LENGTH}`;
    if ($('btn-poly-note-clear')) $('btn-poly-note-clear').hidden = noteVal.length === 0;

    // Вкладка Wikimapia
    if (isDrawerExpanded && activeTab === 'wm') {
      syncHudWmTab(active);
    }

    // Расширения от будущих модулей
    renderExtensionActions(active);
  }

  function renderPolyTagsInto(container, poly, onAfterChange) {
    if (!container || !poly) return;
    container.innerHTML = '';
    const tags = Array.isArray(poly.tags) ? poly.tags : [];
    if (!tags.length) {
      container.innerHTML = '<span style="font-size:11px; color:var(--text-muted);">Тэги не выбраны</span>';
      return;
    }
    tags.forEach((t, idx) => {
      const chip = document.createElement('span');
      chip.className = 'wm-poly-tag-chip';
      const idBadge = t.id ? ` <small>#${t.id}</small>` : ' <small style="color:var(--warning-text);">(нет ID)</small>';
      chip.innerHTML = `<span>🏷️ ${escapeHtml(t.title)}</span>${idBadge}<button type="button" class="wm-poly-tag-del" title="Удалить тэг">✕</button>`;
      chip.querySelector('.wm-poly-tag-del').onclick = (e) => {
        e.stopPropagation();
        poly.tags.splice(idx, 1);
        poly.updatedAt = Date.now();
        saveStoredPolygons(false);
        renderPolyTagsInto(container, poly, onAfterChange);
        if (onAfterChange) onAfterChange();
      };
      container.appendChild(chip);
    });
  }

  async function renderPolyPhotosInto(container, poly, onAfterChange) {
    if (!container || !poly) return;
    const targetPolyId = poly.id;
    const list = await loadPolyPhotos(targetPolyId);
    if (!container.isConnected) return;
    container.innerHTML = '';
    if (!list.length) {
      container.innerHTML = '<span style="font-size:11px; color:var(--text-muted); grid-column: 1 / -1;">Фото не прикреплены</span>';
      return;
    }
    list.forEach(ph => {
      const kb = Math.round((ph.size || 0) / 1024);
      const card = document.createElement('div');
      card.className = 'wm-poly-photo-item';
      card.innerHTML = `
        <img src="${ph.previewUrl}" alt="Фото полигона" loading="lazy">
        <span class="wm-poly-photo-badge">${ph.wmPhotoId ? '✓ ' : ''}${kb} КБ</span>
        ${!ph.wmPhotoId ? '<button type="button" class="wm-poly-photo-edit" title="Редактировать фото">✏️</button>' : ''}
        <button type="button" class="wm-poly-photo-del" title="Удалить фото">✕</button>
      `;
      card.querySelector('img').onclick = () => {
        if (WM.ui && WM.ui.openLightbox) {
          WM.ui.openLightbox(list.map(x => ({ url: x.previewUrl })), list.indexOf(ph));
        }
      };
      const editBtn = card.querySelector('.wm-poly-photo-edit');
      if (editBtn) {
        editBtn.onclick = (e) => {
          e.stopPropagation();
          if (WM.photoEditor && typeof WM.photoEditor.editFile === 'function' && ph.blob) {
            WM.photoEditor.editFile(ph.blob, {
              maxBytes: WM_MAX_PHOTO_BYTES,
              title: 'Редактировать фото',
              onConfirm: async (editedFile) => {
                const compressed = await compressPolyPhoto(editedFile);
                if (ph.previewUrl) {
                  try { URL.revokeObjectURL(ph.previewUrl); } catch (err) {}
                }
                ph.blob = compressed;
                ph.size = compressed.size;
                ph.previewUrl = URL.createObjectURL(compressed);
                renderPolyPhotosInto(container, poly, onAfterChange);
                if (onAfterChange) onAfterChange();
                showToast('✏️ Фото обновлено');
              }
            });
          }
        };
      }
      card.querySelector('.wm-poly-photo-del').onclick = async (e) => {
        e.stopPropagation();
        await removePolyPhoto(targetPolyId, ph.id);
        renderPolyPhotosInto(container, poly, onAfterChange);
        if (onAfterChange) onAfterChange();
      };
      container.appendChild(card);
    });
  }

  function addTagToPoly(poly, rawInputOrObj) {
    if (!poly) return false;
    const normalized = normalizePolyTags([rawInputOrObj]);
    if (!normalized.length) return false;
    const next = normalizePolyTags([...(poly.tags || []), ...normalized]);
    poly.tags = next;
    poly.updatedAt = Date.now();
    saveStoredPolygons(false);
    return true;
  }

  function syncHudWmTab(active) {
    if (!active) return;

    renderWmAuthBarInto($('poly-wm-auth-slot'), () => {
      const a = getActivePolygon();
      if (a) syncHudWmTab(a);
    });

    const nameEl = $('poly-wm-name');
    if (nameEl && nameEl !== document.activeElement && nameEl.value !== (active.name || '')) {
      nameEl.value = active.name || '';
    }
    const descEl = $('poly-wm-desc');
    const descVal = active.description || '';
    if (descEl && descEl !== document.activeElement && descEl.value !== descVal) {
      descEl.value = descVal;
    }
    if ($('poly-wm-desc-count')) $('poly-wm-desc-count').textContent = `${descVal.length} / 5000`;
    if ($('poly-wm-is-building')) $('poly-wm-is-building').checked = !!active.isBuilding;
    if ($('poly-wm-lang')) $('poly-wm-lang').value = active.language || 'ru';
    const wikiEl = $('poly-wm-wiki');
    if (wikiEl && wikiEl !== document.activeElement) wikiEl.value = active.wikipedia || '';
    const stIdEl = $('poly-wm-street-id');
    if (stIdEl && stIdEl !== document.activeElement) stIdEl.value = active.streetId || '';
    const stNameEl = $('poly-wm-street-name');
    if (stNameEl && stNameEl !== document.activeElement) stNameEl.value = active.streetName || '';
    const bldNumEl = $('poly-wm-building-number');
    if (bldNumEl && bldNumEl !== document.activeElement) bldNumEl.value = active.buildingNumber || '';
    if (hudCatPicker) {
      hudCatPicker.refresh();
    } else {
      renderPolyTagsInto($('poly-wm-tags-list'), active);
      renderWmCategoryList($('poly-wm-cat-list'), $('poly-wm-tag-input')?.value || '', active);
    }
    renderPolyPhotosInto($('poly-wm-photos-list'), active);

    const pubBtn = $('btn-poly-wm-publish');
    const viewLink = $('link-poly-wm-view');
    const isAuth = !!(WM.wmWrite && typeof WM.wmWrite.isAuthenticated === 'function' && WM.wmWrite.isAuthenticated());
    if (pubBtn) {
      if (!isAuth && !active.wmPlaceId) {
        pubBtn.textContent = '🔐 Войти и отправить на Wikimapia';
      } else {
        pubBtn.textContent = active.wmPlaceId
          ? `📷 Догрузить фото в #${active.wmPlaceId}`
          : '🚀 Отправить на Wikimapia';
      }
    }
    if (viewLink) {
      if (active.wmPlaceId) {
        viewLink.hidden = false;
        viewLink.href = `https://wikimapia.org/${active.wmPlaceId}/${active.language || 'ru'}/`;
      } else {
        viewLink.hidden = true;
      }
    }
  }

  function renderWmAuthBarInto(container, onAuthChanged) {
    if (!container) return;
    container.innerHTML = '';
    const writeApi = WM.wmWrite;
    if (!writeApi) return;

    const isAuth = typeof writeApi.isAuthenticated === 'function' ? writeApi.isAuthenticated() : false;
    const sess = typeof writeApi.getSession === 'function' ? writeApi.getSession() : {};

    const bar = document.createElement('div');
    bar.className = 'wm-auth-bar';
    bar.style.marginBottom = '4px';

    if (isAuth) {
      bar.innerHTML = `
        <div class="wm-auth-bar-info">
          <span class="wm-auth-bar-user">👤 ${escapeHtml(sess.username || ('uid ' + sess.uid))}</span>
          <small class="wm-auth-bar-sub">Можно публиковать полигоны и фото</small>
        </div>
        <button type="button" class="btn btn-danger-outline wm-auth-mini-btn">Выйти</button>
      `;
      bar.querySelector('button').onclick = (e) => {
        e.stopPropagation();
        writeApi.clearSession();
        showToast('🚪 Вы вышли из аккаунта Wikimapia');
        if (onAuthChanged) onAuthChanged();
      };
    } else {
      bar.innerHTML = `
        <div class="wm-auth-bar-info">
          <span class="wm-auth-bar-user">🔐 Аккаунт Wikimapia</span>
          <small class="wm-auth-bar-sub">Войдите, чтобы отправлять объекты и фото в Wikimapia</small>
        </div>
        <button type="button" class="btn btn-primary wm-auth-mini-btn">Войти</button>
      `;
      bar.querySelector('button').onclick = (e) => {
        e.stopPropagation();
        writeApi.openLoginModal(() => {
          if (onAuthChanged) onAuthChanged();
        });
      };
    }

    container.appendChild(bar);
  }

  function isTagSelectedInPoly(poly, cat) {
    if (!poly || !Array.isArray(poly.tags) || !cat) return false;
    return poly.tags.some(t => {
      if (cat.id && t.id && Number(cat.id) === Number(t.id)) return true;
      return cat.title && t.title && t.title.toLowerCase() === cat.title.toLowerCase();
    });
  }

  function toggleTagInPoly(poly, cat) {
    if (!poly || !cat) return;
    if (!Array.isArray(poly.tags)) poly.tags = [];
    const idx = poly.tags.findIndex(t => {
      if (cat.id && t.id && Number(cat.id) === Number(t.id)) return true;
      return cat.title && t.title && t.title.toLowerCase() === cat.title.toLowerCase();
    });
    if (idx !== -1) {
      poly.tags.splice(idx, 1);
    } else {
      poly.tags = normalizePolyTags([...poly.tags, cat]);
    }
    poly.updatedAt = Date.now();
    saveStoredPolygons(false);
  }

  function renderWmCategoryList(listEl, query, poly, onAfterChange, remoteState = null) {
    if (!listEl || !poly) return;
    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = '';

    const hasRemote = !!(remoteState && Array.isArray(remoteState.items));
    const items = hasRemote ? remoteState.items : getCachedWmTagSuggestions(query);
    const maxShow = hasRemote ? items.length : 80;
    const slice = items.slice(0, maxShow);

    if (remoteState && remoteState.loading && !slice.length) {
      const ld = document.createElement('div');
      ld.className = 'wm-poly-cat-status';
      ld.textContent = '⏳ Поиск категорий на Wikimapia…';
      listEl.appendChild(ld);
      return;
    }

    if (remoteState && (remoteState.loading || remoteState.error || (hasRemote && remoteState.found != null))) {
      const status = document.createElement('div');
      status.className = 'wm-poly-cat-status' + (remoteState.error ? ' error' : '');
      if (remoteState.loading) {
        status.textContent = '⏳ Поиск категорий на Wikimapia…';
      } else if (remoteState.error) {
        status.textContent = `⚠️ ${remoteState.error} (показаны локальные)`;
      } else if (query && query.trim()) {
        status.textContent = `Найдено на Wikimapia: ${remoteState.found}`;
      } else {
        status.textContent = `Популярные категории (${remoteState.found})`;
      }
      listEl.appendChild(status);
    }

    if (!slice.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:8px 10px; font-size:11.5px; color:var(--text-muted); text-align:center;';
      empty.textContent = 'Ничего не найдено. Нажмите «＋», чтобы добавить как свой тэг.';
      listEl.appendChild(empty);
      return;
    }

    slice.forEach(cat => {
      const selected = isTagSelectedInPoly(poly, cat);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wm-poly-cat-item' + (selected ? ' selected' : '');
      const amtStr = fmtCategoryAmount(cat.amount);
      const iconHtml = cat.icon
        ? `<img class="wm-poly-cat-icon" src="${escapeHtml(cat.icon)}" alt="" loading="lazy" onerror="this.style.display='none'">`
        : '';

      btn.innerHTML = `
        <span class="wm-poly-cat-item-left">
          <span class="wm-poly-cat-chk">${selected ? '☑️' : '⬜'}</span>
          ${iconHtml}
          <span class="wm-poly-cat-item-title">${escapeHtml(cat.title)}</span>
        </span>
        <span class="wm-poly-cat-item-right">
          ${amtStr ? `<span class="wm-poly-cat-amount" title="Объектов на Wikimapia">${amtStr}</span>` : ''}
          ${cat.id ? `<span class="wm-poly-cat-item-id">#${cat.id}</span>` : ''}
        </span>
      `;
      btn.onclick = (e) => {
        e.stopPropagation();
        toggleTagInPoly(poly, cat);
        const nowSel = isTagSelectedInPoly(poly, cat);
        btn.classList.toggle('selected', nowSel);
        const chkEl = btn.querySelector('.wm-poly-cat-chk');
        if (chkEl) chkEl.textContent = nowSel ? '☑️' : '⬜';
        if (onAfterChange) onAfterChange(false);
      };
      listEl.appendChild(btn);
    });

    if (remoteState && hasRemote && !remoteState.done && remoteState.onLoadMore) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'wm-poly-cat-more-btn';
      moreBtn.disabled = !!remoteState.loadingMore;
      moreBtn.textContent = remoteState.loadingMore
        ? '⏳ Загрузка следующей страницы…'
        : `⬇️ Загрузить ещё (${slice.length} из ${remoteState.found})`;
      moreBtn.onclick = (e) => {
        e.stopPropagation();
        remoteState.onLoadMore();
      };
      listEl.appendChild(moreBtn);
    } else if (!hasRemote && items.length > maxShow) {
      const more = document.createElement('div');
      more.style.cssText = 'padding:5px 8px; font-size:10.5px; color:var(--text-muted); text-align:center;';
      more.textContent = `Показаны первые ${maxShow} из ${items.length}. Введите запрос для поиска на сервере.`;
      listEl.appendChild(more);
    }

    listEl.scrollTop = prevScroll;
  }

  let hudCatPicker = null;

  function createCategoryPickerController({ listEl, tagsEl, inputEl, clearBtn, addBtn, syncBtn, getPoly }) {
    let debounceTimer = null;
    let abortCtl = null;
    let reqSeq = 0;
    let currentQuery = '';
    let currentLang = '';
    let loading = false;
    let loadingMore = false;
    let errorMsg = '';

    const getCacheEntry = (q, lang) => catQueryCache.get(`${lang}::${q.toLowerCase()}`) || null;

    const render = (resetScroll = false) => {
      const poly = getPoly();
      if (!poly || !listEl || !listEl.isConnected) return;
      if (tagsEl) renderPolyTagsInto(tagsEl, poly, () => render(false));

      const q = (inputEl ? inputEl.value : currentQuery).trim();
      const lang = (poly.language || 'ru').toLowerCase();
      if (clearBtn) clearBtn.hidden = !q;

      const entry = getCacheEntry(q, lang);
      if (resetScroll) listEl.scrollTop = 0;

      renderWmCategoryList(
        listEl,
        q,
        poly,
        () => {
          if (tagsEl) renderPolyTagsInto(tagsEl, poly, () => render(false));
        },
        {
          items: entry ? entry.items : null,
          found: entry ? entry.found : null,
          done: entry ? entry.done : true,
          loading,
          loadingMore,
          error: errorMsg,
          onLoadMore: () => loadPage((entry ? entry.page : 1) + 1, false)
        }
      );
    };

    const loadPage = async (page = 1, force = false) => {
      const poly = getPoly();
      if (!poly) return;
      const q = (inputEl ? inputEl.value : '').trim();
      const lang = (poly.language || 'ru').toLowerCase();

      if (page === 1 && abortCtl) {
        try { abortCtl.abort(); } catch (e) {}
      }
      const ctl = new AbortController();
      if (page === 1) abortCtl = ctl;

      const mySeq = ++reqSeq;
      currentQuery = q;
      currentLang = lang;
      errorMsg = '';
      if (page === 1) loading = true;
      else loadingMore = true;
      if (syncBtn && page === 1) {
        syncBtn.disabled = true;
        syncBtn.dataset.origText = syncBtn.dataset.origText || syncBtn.textContent;
        syncBtn.textContent = '⏳';
      }
      render(false);

      try {
        await requestCategoryGetAll({
          query: q,
          page,
          language: lang,
          signal: ctl.signal,
          force
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        if (mySeq !== reqSeq) return;
        errorMsg = (err && err.message) ? err.message : 'Ошибка сети';
      } finally {
        if (mySeq === reqSeq) {
          loading = false;
          loadingMore = false;
          if (syncBtn) {
            syncBtn.disabled = false;
            if (syncBtn.dataset.origText) syncBtn.textContent = syncBtn.dataset.origText;
          }
          render(false);
        }
      }
    };

    const scheduleSearch = (force = false) => {
      clearTimeout(debounceTimer);
      errorMsg = '';
      render(true);
      const poly = getPoly();
      if (!poly) return;
      const q = (inputEl ? inputEl.value : '').trim();
      const lang = (poly.language || 'ru').toLowerCase();

      if (!force && getCacheEntry(q, lang)) {
        loading = false;
        render(false);
        return;
      }

      // Если пользователь ввёл только число (#17), сразу отфильтруем локально + всё равно можем не дёргать поиск по name
      if (!force && /^#?\d+$/.test(q)) {
        loading = false;
        render(false);
        return;
      }

      debounceTimer = setTimeout(() => {
        loadPage(1, force);
      }, q ? 300 : 80);
    };

    if (inputEl) {
      inputEl.addEventListener('input', () => scheduleSearch(false));
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          clearTimeout(debounceTimer);
          loadPage(1, false);
        }
      });
    }

    if (clearBtn && inputEl) {
      clearBtn.onclick = () => {
        inputEl.value = '';
        inputEl.focus();
        scheduleSearch(false);
      };
    }

    if (addBtn && inputEl) {
      addBtn.onclick = () => {
        const poly = getPoly();
        const val = inputEl.value.trim();
        if (!poly || !val) return;
        if (addTagToPoly(poly, val)) {
          inputEl.value = '';
          scheduleSearch(false);
        }
      };
    }

    if (syncBtn) {
      syncBtn.onclick = () => {
        clearTimeout(debounceTimer);
        loadPage(1, true);
      };
    }

    if (listEl) {
      listEl.addEventListener('scroll', () => {
        const poly = getPoly();
        if (!poly || loading || loadingMore) return;
        const q = (inputEl ? inputEl.value : '').trim();
        const lang = (poly.language || 'ru').toLowerCase();
        const entry = getCacheEntry(q, lang);
        if (!entry || entry.done) return;
        if (listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 40) {
          loadPage(entry.page + 1, false);
        }
      }, { passive: true });
    }

    return {
      refresh: () => {
        const poly = getPoly();
        if (!poly) return;
        const q = (inputEl ? inputEl.value : '').trim();
        const lang = (poly.language || 'ru').toLowerCase();
        if (!getCacheEntry(q, lang) && !loading) {
          loadPage(1, false);
        } else {
          render(false);
        }
      },
      reload: () => loadPage(1, true)
    };
  }

  function renderExtensionActions(activePoly) {
    const box = $('poly-ext-actions');
    if (!box) return;
    box.innerHTML = '';
    customActions.forEach(act => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wm-poly-btn';
      btn.style.height = '30px';
      btn.textContent = `${act.icon ? act.icon + ' ' : ''}${act.label}`;
      btn.onclick = () => {
        if (typeof act.onClick === 'function') {
          act.onClick(activePoly, {
            geoJSON: toGeoJSON([activePoly.id]),
            api: WM.polygons
          });
        }
      };
      box.appendChild(btn);
    });
  }

  function renderCardExtActions(targetPoly = null) {
    const box = $('poly-card-ext-actions');
    if (!box) return;
    const poly = targetPoly || polygons.find(p => p.id === cardPolyId);
    box.innerHTML = '';
    if (!poly || !customActions.length) return;

    customActions.forEach(act => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary wm-poly-card-ext-btn';
      const fullText = `${act.icon ? act.icon + ' ' : ''}${act.label}`;
      btn.textContent = fullText;
      btn.title = fullText;
      btn.onclick = (e) => {
        e.stopPropagation();
        if (typeof act.onClick === 'function') {
          act.onClick(poly, {
            geoJSON: toGeoJSON([poly.id]),
            api: WM.polygons
          });
        }
      };
      box.appendChild(btn);
    });
  }

  function renderManagerList() {
    const listEl = $('poly-mgr-list');
    const countEl = $('poly-mgr-count');
    const delSelBtn = $('poly-mgr-del-selected');
    const selCountEl = $('poly-mgr-sel-count');
    if (!listEl) return;

    const query = ($('poly-mgr-search')?.value || '').trim().toLowerCase();
    const filtered = query
      ? polygons.filter(p => (p.name || '').toLowerCase().includes(query))
      : polygons;

    if (countEl) countEl.textContent = String(polygons.length);

    // Очищаем несуществующие ID из выделения
    const validIds = new Set(polygons.map(p => p.id));
    for (const id of Array.from(selectedInManager)) {
      if (!validIds.has(id)) selectedInManager.delete(id);
    }

    if (delSelBtn && selCountEl) {
      delSelBtn.hidden = selectedInManager.size === 0;
      selCountEl.textContent = String(selectedInManager.size);
    }

    listEl.innerHTML = '';
    if (!filtered.length) {
      listEl.innerHTML = `<div class="muted" style="padding:18px; text-align:center;">${query ? 'Ничего не найдено' : 'Полигонов пока нет'}</div>`;
      return;
    }

    filtered.forEach(p => {
      const row = document.createElement('div');
      row.className = 'wm-poly-mgr-row' + (p.id === activePolyId ? ' active-poly' : '');

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = selectedInManager.has(p.id);
      chk.onchange = () => {
        if (chk.checked) selectedInManager.add(p.id);
        else selectedInManager.delete(p.id);
        if (delSelBtn && selCountEl) {
          delSelBtn.hidden = selectedInManager.size === 0;
          selCountEl.textContent = String(selectedInManager.size);
        }
      };

      const swatch = document.createElement('span');
      swatch.className = 'wm-poly-mgr-swatch';
      swatch.style.backgroundColor = p.hidden ? '#94a3b8' : (p.style?.color || DEFAULT_STYLE.color);

      const meta = document.createElement('div');
      meta.className = 'wm-poly-mgr-meta';
      const statusWarn = p.points.length < 3 ? ' · ⚠️ незамкнут' : '';
      const hiddenMark = p.hidden ? ' · 🙈 скрыт' : '';
      const zoomMark = p.minZoom != null ? ` · 🔍 z${p.minZoom}+` : '';
      meta.innerHTML = `
        <div class="wm-poly-mgr-name">${escapeHtml(p.name)}</div>
        <div class="wm-poly-mgr-sub">${p.points.length} вершин${zoomMark}${statusWarn}${hiddenMark}</div>
      `;
      meta.onclick = () => {
        closeManager();
        activatePolygon(p.id);
        if (!isOpen) openTool(true);
        focusPolygon(p.id);
      };

      const acts = document.createElement('div');
      acts.className = 'wm-poly-mgr-acts';

      const btnVis = document.createElement('button');
      btnVis.type = 'button';
      btnVis.className = 'icon-btn-sm';
      btnVis.textContent = p.hidden ? '🙈' : '👁️';
      btnVis.title = p.hidden ? 'Показать' : 'Скрыть';
      btnVis.onclick = () => {
        p.hidden = !p.hidden;
        saveStoredPolygons(true);
        renderAll(false);
        renderManagerList();
      };

      const btnGo = document.createElement('button');
      btnGo.type = 'button';
      btnGo.className = 'icon-btn-sm';
      btnGo.textContent = '🎯';
      btnGo.title = 'Показать на карте';
      btnGo.onclick = () => {
        closeManager();
        focusPolygon(p.id);
      };

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'icon-btn-sm';
      btnDel.style.color = 'var(--danger)';
      btnDel.textContent = '🗑️';
      btnDel.title = 'Удалить';
      btnDel.onclick = () => {
        if (p.points.length > 0 && !confirm(`Удалить «${p.name}»?`)) return;
        polygons = polygons.filter(x => x.id !== p.id);
        selectedInManager.delete(p.id);
        if (!polygons.length) {
          const fresh = createPolygonObject();
          polygons.push(fresh);
          activePolyId = fresh.id;
        } else if (activePolyId === p.id) {
          activePolyId = polygons[polygons.length - 1].id;
        }

        saveStoredPolygons(true);
        renderAll(false);
        renderManagerList();
        notifyChange('deleted', p.id);
      };

      btnDel.onclick = () => {
        if (p.points.length > 0 && !confirm(`Удалить «${p.name}»?`)) return;
        deleteAllPhotosForPoly(p.id);
        polygons = polygons.filter(x => x.id !== p.id);
        selectedInManager.delete(p.id);
        if (!polygons.length) {
          const fresh = createPolygonObject();
          polygons.push(fresh);
          activePolyId = fresh.id;
        } else if (activePolyId === p.id) {
          activePolyId = polygons[polygons.length - 1].id;
        }

        saveStoredPolygons(true);
        renderAll(false);
        renderManagerList();
        notifyChange('deleted', p.id);
      };

      acts.append(btnVis, btnGo, btnDel);
      row.append(chk, swatch, meta, acts);
      listEl.appendChild(row);
    });
  }

  function openManager() {
    ensureStyles();
    ensureDOM();
    renderManagerList();
    const modal = $('modal-poly-manager');
    if (modal) {
      modal.classList.add('open');
      if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('polyManager');
    }
  }

  function closeManager(syncHistory = true) {
    const modal = $('modal-poly-manager');
    if (modal) modal.classList.remove('open');
    if ($('poly-paste-panel')) $('poly-paste-panel').hidden = true;
    if (syncHistory && WM.ui && WM.ui.clearHistoryState) WM.ui.clearHistoryState('polyManager');
  }

  function setDrawerExpanded(expanded) {
    isDrawerExpanded = !!expanded;
    if ($('poly-drawer')) $('poly-drawer').hidden = !isDrawerExpanded;
    if ($('poly-collapsed-hint')) $('poly-collapsed-hint').hidden = isDrawerExpanded;
    const toggleBtn = $('btn-poly-toggle-drawer');
    if (toggleBtn) {
      toggleBtn.classList.toggle('active', isDrawerExpanded);
      toggleBtn.title = isDrawerExpanded ? 'Свернуть в минималистичный вид' : 'Развернуть настройки';
    }
    if (isDrawerExpanded && activeTab === 'wm') {
      const active = getActivePolygon();
      if (active) syncHudWmTab(active);
    }
  }

  function bindUIEvents() {
    const hud = $('poly-hud');
    if (!hud || hud._bound) return;
    hud._bound = true;

    $('poly-select').onchange = (e) => activatePolygon(e.target.value);
    $('poly-color-dot').onclick = toggleActiveVisibility;
    $('btn-poly-rename').onclick = renameCurrentPolygon;
    $('btn-poly-new').onclick = () => createNewPolygon();
    $('btn-poly-manager').onclick = openManager;
    $('btn-poly-open-mgr-2').onclick = openManager;
    $('btn-poly-close').onclick = () => {
      if (pendingExternalGeomEdit) {
        const cancelCb = pendingExternalGeomEdit.onCancel;
        const tempId = pendingExternalGeomEdit.tempPolyId;
        pendingExternalGeomEdit = null;
        cleanupExternalGeomEditVisuals();
        if ($('btn-poly-wm-apply-geom')) $('btn-poly-wm-apply-geom').hidden = true;
        if (tempId) {
          polygons = polygons.filter(p => p.id !== tempId);
          activePolyId = polygons.length ? polygons[polygons.length - 1].id : null;
          saveStoredPolygons(true);
        }
        closeTool();
        if (typeof cancelCb === 'function') cancelCb();
        return;
      }
      closeTool();
    };

    $('btn-poly-toggle-drawer').onclick = () => {
      setDrawerExpanded(!isDrawerExpanded);
    };
    $('poly-collapsed-hint')?.addEventListener('click', () => {
      setDrawerExpanded(true);
    });

    const switchTab = (tab) => {
      activeTab = tab;
      $('poly-tab-style').classList.toggle('active', tab === 'style');
      $('poly-tab-view').classList.toggle('active', tab === 'view');
      $('poly-tab-note').classList.toggle('active', tab === 'note');
      $('poly-tab-wm').classList.toggle('active', tab === 'wm');
      $('poly-pane-style').hidden = tab !== 'style';
      $('poly-pane-view').hidden = tab !== 'view';
      $('poly-pane-note').hidden = tab !== 'note';
      $('poly-pane-wm').hidden = tab !== 'wm';
      if (tab === 'wm') {
        const active = getActivePolygon();
        if (active) syncHudWmTab(active);
      }
    };
    $('poly-tab-style').onclick = () => switchTab('style');
    $('poly-tab-view').onclick = () => switchTab('view');
    $('poly-tab-note').onclick = () => switchTab('note');
    $('poly-tab-wm').onclick = () => switchTab('wm');

    // Переключение способов рисования, заготовок и детализации во вкладке «Вид»
    document.querySelectorAll('#poly-draw-mode-grid .wm-poly-mode-btn').forEach(btn => {
      btn.onclick = () => setDrawMode(btn.dataset.drawMode);
    });

    $('btn-poly-cross-toggle')?.addEventListener('click', () => {
      setCrosshairTracing(!isTracingCrosshair);
    });
    $('btn-poly-cross-reset')?.addEventListener('click', () => {
      const active = getActiveOrCreatePolygon();
      if (!active) return;
      if (active.points.length >= 3 && !confirm(`Очистить «${active.name}» и начать заново с перекрестия?`)) return;
      active.points = [];
      active._rawPoints = [];
      active._templateShape = null;
      active._templateCircleParams = null;
      markPolyDirty(active);
      setCrosshairTracing(true);
      saveStoredPolygons(false);
      renderAll(false);
    });
    $('btn-poly-cross-done')?.addEventListener('click', () => {
      setCrosshairTracing(false);
      setDrawerExpanded(true);
      if ($('poly-tab-view')) $('poly-tab-view').click();
      showToast('✛ Обводка завершена. Настройте детализацию или углы');
    });

    $('btn-poly-freehand-arm')?.addEventListener('click', () => {
      setFreehandArmed(!freehandArmed);
    });
    $('btn-poly-freehand-clear')?.addEventListener('click', () => {
      const active = getActivePolygon();
      if (!active) return;
      active.points = [];
      active._rawPoints = [];
      active._templateShape = null;
      active._templateCircleParams = null;
      markPolyDirty(active);
      saveStoredPolygons(false);
      setFreehandArmed(true);
      renderAll(false);
    });

    document.querySelectorAll('#poly-templates-grid .wm-poly-tpl-btn').forEach(btn => {
      btn.onclick = () => applyTemplateShape(btn.dataset.tpl);
    });
    $('btn-poly-tpl-smaller')?.addEventListener('click', () => transformActivePolygon({ scale: 0.82 }));
    $('btn-poly-tpl-bigger')?.addEventListener('click', () => transformActivePolygon({ scale: 1.22 }));
    $('btn-poly-tpl-rot-l')?.addEventListener('click', () => transformActivePolygon({ rotateDeg: -15 }));
    $('btn-poly-tpl-rot-r')?.addEventListener('click', () => transformActivePolygon({ rotateDeg: 15 }));
    $('btn-poly-tpl-center')?.addEventListener('click', () => transformActivePolygon({ recenter: true }));

    const detSlider = $('poly-detail-slider');
    if (detSlider) {
      detSlider.oninput = (e) => {
        const active = getActivePolygon();
        if (!active) return;
        if (!active._pendingDetailSnap) {
          active._pendingDetailSnap = clonePolySnapshot(active);
        }
        const n = parseInt(e.target.value, 10) || 3;
        applyDetailCorners(active, n, false);
        const detVal = $('poly-detail-val');
        if (detVal) detVal.textContent = `${active.points.length} угл.`;
      };
      detSlider.onchange = (e) => {
        const active = getActivePolygon();
        if (!active) return;
        const n = parseInt(e.target.value, 10) || 3;
        applyDetailCorners(active, n, true);
      };
    }

    $('btn-poly-detail-minus')?.addEventListener('click', () => {
      const active = getActivePolygon();
      if (!active || active.points.length <= 3) return;
      applyDetailCorners(active, active.points.length - 1, true);
    });
    $('btn-poly-detail-plus')?.addEventListener('click', () => {
      const active = getActivePolygon();
      if (!active) return;
      const rawMax = active._templateShape === 'circle'
        ? 64
        : ((active._rawPoints && active._rawPoints.length) || active.points.length);
      if (active.points.length >= rawMax) return;
      applyDetailCorners(active, active.points.length + 1, true);
    });
    document.querySelectorAll('#poly-detail-chips .wm-poly-detail-chip').forEach(btn => {
      btn.onclick = () => {
        const active = getActivePolygon();
        if (!active) return;
        const val = btn.dataset.n;
        const rawMax = active._templateShape === 'circle'
          ? 64
          : ((active._rawPoints && active._rawPoints.length) || active.points.length);
        const target = val === 'max' ? rawMax : parseInt(val, 10);
        if (isFinite(target)) applyDetailCorners(active, target, true);
      };
    });

    $('btn-poly-detail-regularize')?.addEventListener('click', regularizeActivePolygon);

    $('btn-poly-wm-edit-contour')?.addEventListener('click', () => {
      setDrawerExpanded(false);
      isEditing = true;
      renderAll(false);
      showToast('⬠ Правьте контур на карте (стрелка ▲ вернёт форму)', 2400);
    });

    window.addEventListener('wm:auth-changed', () => {
      const active = getActivePolygon();
      if (isOpen && active && activeTab === 'wm') {
        syncHudWmTab(active);
      }
      if ($('poly-card') && !$('poly-card').hidden) {
        renderCardContent();
      }
    });
    $('poly-wm-name')?.addEventListener('input', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      const val = e.target.value.slice(0, 80);
      active.name = val.trim() || active.name;
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
      renderActiveShapeOnly();
      renderBackgroundPolygons(false);
      const sel = $('poly-select');
      if (sel && sel.options[sel.selectedIndex]) {
        sel.options[sel.selectedIndex].textContent = `${active.hidden ? '🙈 ' : ''}${active.name} (${active.points.length} т.)`;
      }
    });

    $('poly-wm-desc')?.addEventListener('input', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      const val = e.target.value.slice(0, 5000);
      if (e.target.value !== val) e.target.value = val;
      active.description = val;
      active.updatedAt = Date.now();
      if ($('poly-wm-desc-count')) $('poly-wm-desc-count').textContent = `${val.length} / 5000`;
      saveStoredPolygons(false);
    });

    $('poly-wm-is-building')?.addEventListener('change', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.isBuilding = e.target.checked;
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
    });

    $('poly-wm-lang')?.addEventListener('change', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.language = e.target.value || 'ru';
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
      if (hudCatPicker) hudCatPicker.refresh();
    });

    $('poly-wm-wiki')?.addEventListener('input', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.wikipedia = e.target.value.trim();
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
    });

    $('poly-wm-street-id')?.addEventListener('input', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.streetId = e.target.value.trim();
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
    });

    $('poly-wm-street-name')?.addEventListener('input', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.streetName = e.target.value;
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
    });

    $('poly-wm-building-number')?.addEventListener('input', (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.buildingNumber = e.target.value.trim();
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
    });

    $('btn-poly-wm-streets')?.addEventListener('click', async () => {
      const active = getActivePolygon();
      const listEl = $('poly-wm-streets-list');
      const btn = $('btn-poly-wm-streets');
      if (!listEl || !WM.api || typeof WM.api.nearestStreets !== 'function') return;

      const c = (active && active.points && active.points.length)
        ? computeRingCentroidLL(active.points)
        : (map ? map.getCenter() : null);
      if (!c) return;

      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Поиск…';
      }
      listEl.hidden = false;
      listEl.innerHTML = '<span style="font-size:11px; color:var(--text-muted); display:inline-flex; align-items:center; gap:6px;"><span class="wm-inline-spinner"></span> Загрузка улиц…</span>';
      try {
        const streets = await WM.api.nearestStreets(c.lat, c.lng, (active && active.language) || 'ru');
        listEl.innerHTML = '';
        if (!streets.length) {
          listEl.innerHTML = '<span style="font-size:11px; color:var(--text-muted);">Улицы рядом не найдены</span>';
          return;
        }
        streets.forEach(st => {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'wm-pe-street-chip' + (active && String(active.streetId) === String(st.id) ? ' active' : '');
          chip.textContent = st.title;
          chip.onclick = () => {
            if (!active) return;
            active.streetId = st.id;
            active.streetName = st.title;
            active.updatedAt = Date.now();
            if ($('poly-wm-street-id')) $('poly-wm-street-id').value = st.id;
            if ($('poly-wm-street-name')) $('poly-wm-street-name').value = st.title;
            saveStoredPolygons(false);
            listEl.querySelectorAll('.wm-pe-street-chip').forEach(x => x.classList.remove('active'));
            chip.classList.add('active');
          };
          listEl.appendChild(chip);
        });
      } catch (err) {
        listEl.innerHTML = `<span style="font-size:11px; color:var(--danger);">⚠️ ${escapeHtml(err.message || 'Ошибка')}</span>`;
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔍 Ближайшие улицы';
        }
      }
    });

    $('btn-poly-wm-open-full')?.addEventListener('click', () => {
      const active = getActivePolygon();
      if (!active || !WM.ui || typeof WM.ui.openPlaceEditor !== 'function') return;
      WM.ui.openPlaceEditor({
        mode: active.wmPlaceId ? 'edit' : 'create',
        placeId: active.wmPlaceId || 0,
        polygon: active.points,
        polygonModified: true,
        sourcePolyId: active.id,
        title: active.name,
        description: active.description,
        tags: active.tags,
        isBuilding: active.isBuilding,
        language: active.language,
        wikipedia: active.wikipedia,
        streetId: active.streetId,
        streetName: active.streetName,
        buildingNumber: active.buildingNumber
      });
    });

    $('btn-poly-wm-apply-geom')?.addEventListener('click', () => {
      if (!pendingExternalGeomEdit) return;
      const active = getActivePolygon();
      if (!active || !active.points || active.points.length < 3) {
        showToast('⚠️ Укажите минимум 3 точки на карте');
        return;
      }
      const ptsCopy = active.points.map(pt => ({ lat: pt.lat, lng: pt.lng }));
      const cb = pendingExternalGeomEdit.onConfirm;
      const tempId = pendingExternalGeomEdit.tempPolyId;
      pendingExternalGeomEdit = null;
      cleanupExternalGeomEditVisuals();
      $('btn-poly-wm-apply-geom').hidden = true;
      if (tempId) {
        polygons = polygons.filter(p => p.id !== tempId);
        if (!polygons.length) {
          const fresh = createPolygonObject();
          polygons.push(fresh);
          activePolyId = fresh.id;
        } else {
          activePolyId = polygons[polygons.length - 1].id;
        }
        saveStoredPolygons(true);
      }
      closeTool();
      if (typeof cb === 'function') cb(ptsCopy);
    });

    const tagInp = $('poly-wm-tag-input');
    const tagClrBtn = $('btn-poly-wm-tag-clear');
    hudCatPicker = createCategoryPickerController({
      listEl: $('poly-wm-cat-list'),
      tagsEl: $('poly-wm-tags-list'),
      inputEl: tagInp,
      clearBtn: tagClrBtn,
      addBtn: $('btn-poly-wm-tag-add'),
      syncBtn: $('btn-poly-wm-cat-sync'),
      getPoly: getActivePolygon
    });

    const wmPhotoInp = $('poly-wm-photo-input');
    const attachHudPhotos = async (files) => {
      const active = getActivePolygon();
      if (!active || !files || !files.length) return;
      const stEl = $('poly-wm-pub-status');
      const addPhotoBtn = $('btn-poly-wm-photo-add');
      if (addPhotoBtn) addPhotoBtn.disabled = true;
      try {
        if (stEl) {
          stEl.hidden = false;
          stEl.className = 'wm-upload-status is-busy';
          stEl.innerHTML = `<span class="wm-inline-spinner"></span><span>Подготовка фото…</span>`;
        }
        await addPolyPhotos(active.id, files, (curI, total) => {
          if (stEl) {
            stEl.innerHTML = `<span class="wm-inline-spinner"></span><span>Сжатие фото ${curI}/${total} по правилам Wikimapia (JPEG ≤ 1.9 МБ)…</span>`;
          }
        });
        if (stEl) stEl.hidden = true;
        renderPolyPhotosInto($('poly-wm-photos-list'), active);
        showToast(`📷 Прикреплено фото: ${files.length}`);
      } catch (err) {
        if (stEl) {
          stEl.hidden = false;
          stEl.className = 'wm-upload-status error';
          stEl.textContent = `⚠️ ${err.message || err}`;
        }
      } finally {
        if (addPhotoBtn) addPhotoBtn.disabled = false;
      }
    };
    $('btn-poly-wm-photo-add')?.addEventListener('click', () => {
      if (WM.photoEditor && typeof WM.photoEditor.pickAndEdit === 'function') {
        WM.photoEditor.pickAndEdit({
          multiple: true,
          maxBytes: WM_MAX_PHOTO_BYTES,
          title: 'Фото для полигона',
          onConfirm: attachHudPhotos
        });
      } else {
        wmPhotoInp?.click();
      }
    });
    if (wmPhotoInp) {
      wmPhotoInp.onchange = async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        await attachHudPhotos(files);
      };
    }

    $('btn-poly-wm-publish')?.addEventListener('click', async () => {
      const active = getActivePolygon();
      if (!active) return;
      if (WM.wmWrite && typeof WM.wmWrite.isAuthenticated === 'function' && !WM.wmWrite.isAuthenticated()) {
        WM.wmWrite.openLoginModal(() => syncHudWmTab(active));
        return;
      }
      const btn = $('btn-poly-wm-publish');
      const stEl = $('poly-wm-pub-status');
      const photoAddBtn = $('btn-poly-wm-photo-add');
      const openFullBtn = $('btn-poly-wm-open-full');
      let curMsg = 'Отправка данных на Wikimapia…';
      const startedAt = Date.now();
      let timerId = 0;

      const renderBusy = () => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        const cleanMsg = curMsg.replace(/^⏳\s*/, '');
        if (stEl) {
          stEl.hidden = false;
          stEl.className = 'wm-upload-status is-busy';
          stEl.innerHTML = `<span class="wm-inline-spinner"></span><span>${escapeHtml(cleanMsg)}${sec > 0 ? ` (${sec} с)` : ''}</span>`;
        }
      };

      if (btn) {
        btn.disabled = true;
        btn.classList.add('is-busy');
        btn.innerHTML = `<span class="wm-inline-spinner"></span><span>Отправка…</span>`;
      }
      if (photoAddBtn) photoAddBtn.disabled = true;
      if (openFullBtn) openFullBtn.disabled = true;

      renderBusy();
      if (stEl) stEl.scrollIntoView({ block: 'nearest' });
      timerId = setInterval(renderBusy, 1000);

      try {
        const res = await publishPolygonToWikimapia(active, (msg) => {
          curMsg = msg || curMsg;
          renderBusy();
        });
        clearInterval(timerId);
        timerId = 0;
        if (stEl) {
          stEl.className = 'wm-upload-status';
          stEl.textContent = res.isNewObject
            ? `✅ Объект создан (#${res.placeId})${res.uploadedPhotos ? `, загружено фото: ${res.uploadedPhotos}` : ''}!`
            : `✅ Загружено фото в #${res.placeId}: ${res.uploadedPhotos}`;
        }
        syncHudWmTab(active);
        showToast(`✅ Отправлено на Wikimapia (#${res.placeId})`);
      } catch (err) {
        clearInterval(timerId);
        timerId = 0;
        if (stEl) {
          stEl.hidden = false;
          stEl.className = 'wm-upload-status error';
          stEl.textContent = `⚠️ ${err.message || err}`;
        }
        showToast(`⚠️ ${err.message || 'Ошибка отправки'}`, 3000);
      } finally {
        if (timerId) clearInterval(timerId);
        if (btn) {
          btn.disabled = false;
          btn.classList.remove('is-busy');
        }
        if (photoAddBtn) photoAddBtn.disabled = false;
        if (openFullBtn) openFullBtn.disabled = false;
        syncHudWmTab(active);
      }
    });

    $('poly-sep-stroke-chk').onchange = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.style.strokeColor = e.target.checked
        ? ($('poly-stroke-color-input').value || active.style.color)
        : null;
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
      renderActiveShapeOnly();
      updateHudValues();
    };

    $('poly-stroke-color-input').oninput = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.style.strokeColor = e.target.value;
      active.updatedAt = Date.now();
      $('poly-stroke-color-val').textContent = e.target.value;
      saveStoredPolygons(false);
      renderActiveShapeOnly();
    };

    $('poly-own-min-zoom-select').onchange = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      const val = e.target.value;
      active.minZoom = val === '' ? null : clampNum(val, 3, 18, null);
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
      renderBackgroundPolygons(false);
      renderHighlight();
      updateHudValues();
      notifyChange('meta-updated', active.id);
      showToast(active.minZoom != null
        ? `🔍 «${active.name}» виден с зума ${active.minZoom}+`
        : `🔍 «${active.name}»: общий зум (${settings.minDisplayZoom}+)`);
    };

    $('poly-min-zoom-select').onchange = (e) => {
      settings.minDisplayZoom = parseInt(e.target.value, 10) || 6;
      saveSettings();
      renderBackgroundPolygons(false);
      renderHighlight();
      updateHudValues();
    };

    $('poly-show-labels-chk').onchange = (e) => {
      settings.showLabels = e.target.checked;
      saveSettings();
      renderActiveShapeOnly();
      renderBackgroundPolygons(false);
    };

    $('poly-lod-chk').onchange = (e) => {
      settings.lodEnabled = e.target.checked;
      simplifiedCache.clear();
      saveSettings();
      renderActiveShapeOnly();
      renderBackgroundPolygons(false);
    };

    $('poly-weight-slider').oninput = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      const val = parseFloat(e.target.value);
      active.style.weight = val;
      active.updatedAt = Date.now();
      $('poly-weight-val').textContent = `${val} px`;
      saveStoredPolygons(false);
      renderActiveShapeOnly();
    };

    $('poly-fill-op-slider').oninput = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      const pct = parseInt(e.target.value, 10);
      active.style.fillOpacity = pct / 100;
      active.updatedAt = Date.now();
      $('poly-fill-op-val').textContent = `${pct}%`;
      saveStoredPolygons(false);
      renderActiveShapeOnly();
    };

    $('poly-stroke-op-slider').oninput = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      const pct = parseInt(e.target.value, 10);
      active.style.strokeOpacity = pct / 100;
      active.updatedAt = Date.now();
      $('poly-stroke-op-val').textContent = `${pct}%`;
      saveStoredPolygons(false);
      renderActiveShapeOnly();
    };

    $('poly-dash-select').onchange = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.style.dashArray = e.target.value;
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
      renderActiveShapeOnly();
    };




    $('poly-clickable-chk').onchange = (e) => {
      const active = getActivePolygon();
      if (!active) return;
      active.clickable = e.target.checked;
      active.updatedAt = Date.now();
      saveStoredPolygons(false);
      if (!active.clickable) {
        if (hoveredPolyId === active.id) setHoverPolygon(null);
        if (cardPolyId === active.id) closeCard(false);
        if (WM.ui && WM.ui.setPill) WM.ui.setPill(null);
      }
      renderAll(false);
      notifyChange('meta-updated', active.id);
      if (WM.picker && WM.picker.refresh) WM.picker.refresh();
      showToast(active.clickable
        ? `👆 «${active.name}» кликабелен`
        : `🚫 «${active.name}» некликабелен`);
    };

    const noteInp = $('poly-note-input');
    const noteClearBtn = $('btn-poly-note-clear');
    if (noteInp) {
      noteInp.oninput = (e) => {
        const active = getActivePolygon();
        if (!active) return;
        const val = e.target.value.slice(0, MAX_NOTE_LENGTH);
        if (e.target.value !== val) e.target.value = val;
        active.notes = val;
        active.updatedAt = Date.now();
        if ($('poly-note-count')) $('poly-note-count').textContent = `${val.length} / ${MAX_NOTE_LENGTH}`;
        if (noteClearBtn) noteClearBtn.hidden = val.length === 0;
        saveStoredPolygons(false);
        notifyChange('meta-updated', active.id);
      };
    }
    if (noteClearBtn) {
      noteClearBtn.onclick = () => {
        const active = getActivePolygon();
        if (!active) return;
        active.notes = '';
        active.updatedAt = Date.now();
        if (noteInp) noteInp.value = '';
        if ($('poly-note-count')) $('poly-note-count').textContent = `0 / ${MAX_NOTE_LENGTH}`;
        noteClearBtn.hidden = true;
        saveStoredPolygons(true);
        notifyChange('meta-updated', active.id);
      };
    }

    $('btn-poly-fit').onclick = () => focusPolygon(activePolyId);

    bindMultitouchButton($('btn-poly-add-cross'), () => {
      if (!map) return;
      if (drawMode === 'freehand') {
        setFreehandArmed(!freehandArmed);
        return;
      }
      if (drawMode === 'crosshair_trace') {
        setCrosshairTracing(!isTracingCrosshair);
        return;
      }
      if (!isEditing) return;
      addPointToActive(map.getCenter());
    });
    bindMultitouchButton($('btn-poly-regularize'), regularizeActivePolygon);
    bindMultitouchButton($('btn-poly-undo'), undoLastPoint);
    $('btn-poly-del').onclick = deleteCurrentPolygon;
    $('btn-poly-finish').onclick = () => {
      if (drawMode === 'crosshair_trace' && isTracingCrosshair) {
        setCrosshairTracing(false);
        showToast('✛ Обводка завершена. Можно настроить число углов во вкладке «Вид»');
        return;
      }
      if (drawMode === 'freehand' && freehandArmed) {
        setFreehandArmed(false);
      }
      isEditing = !isEditing;
      renderAll(false);
      showToast(isEditing ? '✏️ Редактирование вершин' : '📌 Полигон зафиксирован');
    };

    // События менеджера полигонов
    const modal = $('modal-poly-manager');
    if (modal && !modal._bound) {
      modal._bound = true;
      $('poly-mgr-x').onclick = () => closeManager(true);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeManager(true);
      });

      const sInp = $('poly-mgr-search');
      const sClr = $('poly-mgr-search-clear');
      sInp.oninput = () => {
        sClr.hidden = !sInp.value;
        renderManagerList();
      };
      sClr.onclick = () => {
        sInp.value = '';
        sClr.hidden = true;
        renderManagerList();
        sInp.focus();
      };

      $('poly-mgr-select-all').onclick = () => {
        const q = sInp.value.trim().toLowerCase();
        polygons.forEach(p => {
          if (!q || (p.name || '').toLowerCase().includes(q)) selectedInManager.add(p.id);
        });
        renderManagerList();
      };

      $('poly-mgr-deselect-all').onclick = () => {
        selectedInManager.clear();
        renderManagerList();
      };

      $('poly-mgr-clean-empty').onclick = () => {
        const emptyCount = polygons.filter(p => !p.points || p.points.length < 3).length;
        if (!emptyCount) {
          showToast('Незамкнутых (< 3 точек) полигонов нет');
          return;
        }
        if (!confirm(`Удалить незамкнутые полигоны (${emptyCount} шт.)?`)) return;
        polygons.filter(p => !p.points || p.points.length < 3).forEach(p => deleteAllPhotosForPoly(p.id));
        polygons = polygons.filter(p => p.points && p.points.length >= 3);
        if (!polygons.length) {
          const fresh = createPolygonObject();
          polygons.push(fresh);
          activePolyId = fresh.id;
        } else if (!polygons.some(p => p.id === activePolyId)) {
          activePolyId = polygons[polygons.length - 1].id;
        }
        saveStoredPolygons(true);
        renderAll(false);
        renderManagerList();
        notifyChange('cleaned-empty');
        showToast(`🧹 Удалено: ${emptyCount}`);
      };

      $('poly-mgr-del-selected').onclick = () => {
        if (!selectedInManager.size) return;
        if (!confirm(`Удалить выбранные полигоны (${selectedInManager.size} шт.)?`)) return;
        const n = selectedInManager.size;
        selectedInManager.forEach(id => deleteAllPhotosForPoly(id));
        polygons = polygons.filter(p => !selectedInManager.has(p.id));
        selectedInManager.clear();
        if (!polygons.length) {
          const fresh = createPolygonObject();
          polygons.push(fresh);
          activePolyId = fresh.id;
        } else if (!polygons.some(p => p.id === activePolyId)) {
          activePolyId = polygons[polygons.length - 1].id;
        }

        saveStoredPolygons(true);
        renderAll(false);
        renderManagerList();
        notifyChange('bulk-deleted');
        showToast(`🗑️ Удалено полигонов: ${n}`);
      };

      $('btn-poly-export-file').onclick = () => {
        const ids = selectedInManager.size ? Array.from(selectedInManager) : null;
        downloadGeoJSON(ids);
      };

      $('btn-poly-export-copy').onclick = () => {
        const ids = selectedInManager.size ? Array.from(selectedInManager) : null;
        copyGeoJSON(ids);
      };

      const fileInp = $('poly-import-file-input');
      $('btn-poly-import-file').onclick = () => fileInp.click();
      fileInp.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            importFromText(ev.target.result);
          } catch (err) {
            alert('Ошибка импорта: ' + err.message);
          } finally {
            fileInp.value = '';
          }
        };
        reader.readAsText(file);
      };

      $('btn-poly-import-paste').onclick = () => {
        const panel = $('poly-paste-panel');
        panel.hidden = !panel.hidden;
        if (!panel.hidden) setTimeout(() => $('poly-paste-textarea').focus(), 50);
      };
      $('btn-poly-paste-cancel').onclick = () => { $('poly-paste-panel').hidden = true; };
      $('btn-poly-paste-apply').onclick = () => {
        try {
          importFromText($('poly-paste-textarea').value);
          $('poly-paste-textarea').value = '';
          $('poly-paste-panel').hidden = true;
        } catch (err) {
          alert('Ошибка импорта: ' + err.message);
        }
      };
    }

    const cardEl = $('poly-card');
    if (cardEl && !cardEl._bound) {
      cardEl._bound = true;
      $('btn-poly-card-close').onclick = () => closeCard(true);
      $('btn-poly-card-mini').onclick = () => {
        const willMini = !cardEl.classList.contains('mini');
        cardEl.classList.toggle('mini', willMini);
        if (willMini) cardEl.classList.remove('full');
        syncPolyCardStateBtns();
      };
      $('btn-poly-card-expand').onclick = () => {
        if (cardEl.classList.contains('mini')) {
          cardEl.classList.remove('mini');
        } else {
          cardEl.classList.toggle('full');
        }
        syncPolyCardStateBtns();
      };
      $('btn-poly-card-rename').onclick = () => {
        const p = polygons.find(x => x.id === cardPolyId);
        if (!p) return;
        const next = prompt('Название полигона:', p.name);
        if (next && next.trim()) {
          p.name = next.trim().slice(0, 80);
          p.updatedAt = Date.now();
          saveStoredPolygons(true);
          renderAll(false);
          renderCardContent();
          notifyChange('renamed', p.id);
        }
      };
    }
  }


  // =========================================================================
  // УПРАВЛЕНИЕ ИНСТРУМЕНТОМ
  // =========================================================================

  // =========================================================================
  // 3D-АНАЛИЗ ПОЛИГОНА И ШТРИХОВКА КОНТУРАМИ РЕЛЬЕФА (СТРОГО ПО ЗАПРОСУ)
  // =========================================================================

  function fmtVolume(m3) {
    if (!m3 || m3 < 1) return '0 м³';
    if (m3 < 1000) return Math.round(m3) + ' м³';
    if (m3 < 1e6) return (m3 / 1000).toFixed(1) + ' тыс. м³';
    if (m3 < 1e9) return (m3 / 1e6).toFixed(2) + ' млн м³';
    return (m3 / 1e9).toFixed(2) + ' км³';
  }

  function degToCompass8(deg) {
    const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
    return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  }

  function latLngToMercTileXY(lat, lng, z) {
    const n = 1 << z;
    const clLat = clampLat(lat);
    const s = Math.sin(clLat * DEG_TO_RAD);
    const fx = ((lng + 180) / 360) * n;
    const fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    return {
      fx,
      fy,
      tx: ((Math.floor(fx) % n) + n) % n,
      ty: Math.max(0, Math.min(n - 1, Math.floor(fy)))
    };
  }

  function mercTileFracToLatLng(fx, fy, z) {
    const n = 1 << z;
    const lng = (fx / n) * 360 - 180;
    const rad = Math.PI * (1 - 2 * (fy / n));
    const lat = Math.atan(Math.sinh(rad)) / DEG_TO_RAD;
    return { lat, lng };
  }

  function isPointInPolygonObj(lat, lng, poly) {
    if (!poly || !poly.points || poly.points.length < 3) return false;
    if (!pointInRing(lat, lng, poly.points)) return false;
    if (Array.isArray(poly.holes)) {
      for (let h = 0; h < poly.holes.length; h++) {
        if (poly.holes[h].length >= 3 && pointInRing(lat, lng, poly.holes[h])) return false;
      }
    }
    return true;
  }

  function decodeDemTileToPixels(img) {
    if (!img || img._isEmptyFallback || img._evicted) return null;
    const isCanvas = (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement);
    const w = isCanvas ? img.width : (img.naturalWidth || img.width || 0);
    const h = isCanvas ? img.height : (img.naturalHeight || img.height || 0);
    if (!w || !h) return null;

    let data = null;
    try {
      if (isCanvas) {
        const ctx = img.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        data = ctx.getImageData(0, 0, w, h).data;
      } else {
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, w, h);
        data = ctx.getImageData(0, 0, w, h).data;
        cv.width = 0;
        cv.height = 0;
      }
    } catch (e) {
      return null;
    }

    if (!data || !data.length) return null;

    let hasValid = false;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] >= 30) {
        const raw = (data[i] * 256.0 + data[i + 1] + data[i + 2] / 256.0) - 32768.0;
        if (raw > -1000.0) {
          hasValid = true;
          break;
        }
      }
    }
    if (!hasValid) return null;

    return { data, w, h };
  }

  function sampleDemFromTileMap(tileMap, fx, fy, n) {
    const tx = ((Math.floor(fx) % n) + n) % n;
    const ty = Math.max(0, Math.min(n - 1, Math.floor(fy)));
    const tile = tileMap.get(`${tx}:${ty}`);
    if (!tile) return NaN;

    const { data, w, h } = tile;
    const px = Math.max(0, Math.min(w - 1, (fx - Math.floor(fx)) * w));
    const py = Math.max(0, Math.min(h - 1, (fy - Math.floor(fy)) * h));
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const dx = px - x0;
    const dy = py - y0;

    const readPx = (ix, iy) => {
      const idx = (iy * w + ix) * 4;
      if (data[idx + 3] < 30) return NaN;
      const raw = (data[idx] * 256.0 + data[idx + 1] + data[idx + 2] / 256.0) - 32768.0;
      return raw > -1000.0 ? raw : NaN;
    };

    const v00 = readPx(x0, y0);
    if (isNaN(v00)) return NaN;
    const v10 = readPx(x1, y0);
    const v01 = readPx(x0, y1);
    const v11 = readPx(x1, y1);

    const a = isNaN(v10) ? v00 : v10;
    const b = isNaN(v01) ? v00 : v01;
    const c = isNaN(v11) ? (isNaN(v01) ? a : b) : v11;
    return (v00 * (1 - dx) + a * dx) * (1 - dy) + (b * (1 - dx) + c * dx) * dy;
  }

  function getSlopeBucketIdx(slopeDeg) {
    if (slopeDeg < 5) return 0;
    if (slopeDeg < 15) return 1;
    if (slopeDeg < 30) return 2;
    return 3;
  }

  function sampleGridBilinear(grid, cols, rows, gc, gr) {
    if (!grid) return NaN;
    const stride = cols + 1;
    const x = Math.max(0, Math.min(cols, gc));
    const y = Math.max(0, Math.min(rows, gr));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(cols, x0 + 1);
    const y1 = Math.min(rows, y0 + 1);
    const dx = x - x0;
    const dy = y - y0;

    const v00 = grid[y0 * stride + x0];
    if (isNaN(v00)) return NaN;
    const v10 = grid[y0 * stride + x1];
    const v01 = grid[y1 * stride + x0];
    const v11 = grid[y1 * stride + x1];

    const a = isNaN(v10) ? v00 : v10;
    const b = isNaN(v01) ? v00 : v01;
    const c = isNaN(v11) ? (isNaN(v01) ? a : b) : v11;
    return (v00 * (1 - dx) + a * dx) * (1 - dy) + (b * (1 - dx) + c * dx) * dy;
  }

  function chooseReliefStep(span, density = 5) {
    if (span < 0.4) return 0.25;
    const d = Math.max(1, Math.min(10, density));
    const targetLines = 4 + d * 2.2;
    const steps = [0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
    for (let i = 0; i < steps.length; i++) {
      if (span / steps[i] <= targetLines) return steps[i];
    }
    return 500;
  }

  function extractContourPolylines(grid, slopeGrid, cols, rows, iso, fxMin, fyMin, dfx, dfy, z) {
    const stride = cols + 1;
    const segs = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tl = grid[r * stride + c];
        const tr = grid[r * stride + c + 1];
        const bl = grid[(r + 1) * stride + c];
        const br = grid[(r + 1) * stride + c + 1];
        if (isNaN(tl) || isNaN(tr) || isNaN(bl) || isNaN(br)) continue;

        let mask = 0;
        if (tl >= iso) mask |= 8;
        if (tr >= iso) mask |= 4;
        if (br >= iso) mask |= 2;
        if (bl >= iso) mask |= 1;
        if (mask === 0 || mask === 15) continue;

        const top = [c + (iso - tl) / ((tr - tl) || 1e-6), r];
        const bot = [c + (iso - bl) / ((br - bl) || 1e-6), r + 1];
        const left = [c, r + (iso - tl) / ((bl - tl) || 1e-6)];
        const right = [c + 1, r + (iso - tr) / ((br - tr) || 1e-6)];

        switch (mask) {
          case 1: case 14: segs.push({ p1: left, p2: bot }); break;
          case 2: case 13: segs.push({ p1: bot, p2: right }); break;
          case 3: case 12: segs.push({ p1: left, p2: right }); break;
          case 4: case 11: segs.push({ p1: top, p2: right }); break;
          case 5:
            segs.push({ p1: left, p2: top });
            segs.push({ p1: bot, p2: right });
            break;
          case 6: case 9: segs.push({ p1: top, p2: bot }); break;
          case 7: case 8: segs.push({ p1: left, p2: top }); break;
          case 10:
            segs.push({ p1: top, p2: right });
            segs.push({ p1: left, p2: bot });
            break;
        }
      }
    }

    if (!segs.length) return [];

    const pKey = p => ((Math.round(p[0] * 100) & 0xFFFF) << 16) | (Math.round(p[1] * 100) & 0xFFFF);
    const adj = new Map();
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const k1 = pKey(s.p1);
      const k2 = pKey(s.p2);
      if (!adj.has(k1)) adj.set(k1, []);
      adj.get(k1).push({ to: k2, pt: s.p2, idx: i });
      if (!adj.has(k2)) adj.set(k2, []);
      adj.get(k2).push({ to: k1, pt: s.p1, idx: i });
    }

    const used = new Uint8Array(segs.length);
    const polylines = [];

    for (let i = 0; i < segs.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const chain = [segs[i].p1, segs[i].p2];

      let cur = pKey(chain[chain.length - 1]);
      while (true) {
        const list = adj.get(cur);
        let found = false;
        if (list) {
          for (let j = 0; j < list.length; j++) {
            if (!used[list[j].idx]) {
              used[list[j].idx] = 1;
              chain.push(list[j].pt);
              cur = list[j].to;
              found = true;
              break;
            }
          }
        }
        if (!found) break;
      }

      cur = pKey(chain[0]);
      while (true) {
        const list = adj.get(cur);
        let found = false;
        if (list) {
          for (let j = 0; j < list.length; j++) {
            if (!used[list[j].idx]) {
              used[list[j].idx] = 1;
              chain.unshift(list[j].pt);
              cur = list[j].to;
              found = true;
              break;
            }
          }
        }
        if (!found) break;
      }

      polylines.push(chain.map(pt => {
        const ll = mercTileFracToLatLng(fxMin + pt[0] * dfx, fyMin + pt[1] * dfy, z);
        const s = slopeGrid ? sampleGridBilinear(slopeGrid, cols, rows, pt[0], pt[1]) : 0;
        return { lat: ll.lat, lng: ll.lng, s: isNaN(s) ? 0 : s };
      }));
    }

    return polylines;
  }

  function getContoursForDensity(analysis, density) {
    if (!analysis || !analysis.smoothGrid) {
      return {
        step: analysis?.step || 10,
        majorContours: [],
        subContours: []
      };
    }
    const dKey = Math.max(1, Math.min(10, Math.round(density || 5)));
    if (!analysis._contourCache) analysis._contourCache = new Map();
    if (analysis._contourCache.has(dKey)) return analysis._contourCache.get(dKey);

    const { smoothGrid, slopeGrid, cols, rows, fxMin, fyMin, dfx, dfy, z, minH, maxH, span } = analysis;
    const step = chooseReliefStep(span, dKey);
    const subDiv = dKey >= 7 ? 4 : (dKey <= 2 ? 2 : 3);
    const subStep = step / subDiv;
    const majorContours = [];
    const subContours = [];

    if (span >= 0.4) {
      const firstSub = Math.ceil((minH + 0.05) / subStep) * subStep;
      for (let iso = firstSub; iso <= maxH - 0.05; iso += subStep) {
        const isMajor = Math.abs(Math.round(iso / step) * step - iso) < subStep * 0.25;
        const polys = extractContourPolylines(smoothGrid, slopeGrid, cols, rows, iso, fxMin, fyMin, dfx, dfy, z);
        if (!polys.length) continue;
        if (isMajor) majorContours.push({ iso, polys });
        else subContours.push({ iso, polys });
      }
    }

    const res = { step, majorContours, subContours };
    if (analysis._contourCache.size > 10) {
      analysis._contourCache.delete(analysis._contourCache.keys().next().value);
    }
    analysis._contourCache.set(dKey, res);
    return res;
  }

  function hypsoColorRGB(t) {
    // 0 (низины) -> зелёный/оливковый -> охра -> терракотовый -> светло-каменный (вершины)
    const stops = [
      [0.00, [68, 138, 94]],
      [0.33, [145, 176, 98]],
      [0.66, [214, 166, 96]],
      [1.00, [196, 108, 86]]
    ];
    const x = Math.max(0, Math.min(1, t));
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i], b = stops[i + 1];
      if (x <= b[0]) {
        const f = (x - a[0]) / (b[0] - a[0]);
        return [
          Math.round(a[1][0] + (b[1][0] - a[1][0]) * f),
          Math.round(a[1][1] + (b[1][1] - a[1][1]) * f),
          Math.round(a[1][2] + (b[1][2] - a[1][2]) * f)
        ];
      }
    }
    return stops[stops.length - 1][1];
  }

  async function runPolygon3dAnalysis(poly, runId, options = {}) {
    if (!WM.demRelief || typeof WM.demRelief.loadDemTileWithFallback !== 'function') {
      throw new Error('Модуль рельефа (DEM) не подключён');
    }
    if (!poly || !poly.points || poly.points.length < 3) {
      throw new Error('Для 3D-анализа нужно минимум 3 вершины');
    }

    const forceRefresh = !!options.forceRefresh;
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
    const srcName = (WM.demRelief.getConfig ? (WM.demRelief.getConfig().demSource || 'fabdem') : 'fabdem').toUpperCase();

    if (forceRefresh && typeof WM.demRelief.resetNet === 'function') {
      WM.demRelief.resetNet();
    }

    const bbox = getPolygonBBox(poly);
    if (!bbox) throw new Error('Некорректная геометрия полигона');

    if (onProgress) {
      onProgress({ pct: 6, stage: 'Определение охвата сетки…', meta: `Источник: ${srcName}` });
    }

    // Выбираем максимальный зум (до z14), чтобы bbox покрывался не более чем 9 тайлами (3x3)
    let z = 14;
    let pNW, pSE, txMin, txMax, tyMin, tyMax;
    while (z >= 5) {
      pNW = latLngToMercTileXY(bbox.n, bbox.w, z);
      pSE = latLngToMercTileXY(bbox.s, bbox.e, z);
      txMin = Math.floor(pNW.fx);
      txMax = Math.floor(pSE.fx);
      tyMin = Math.floor(pNW.fy);
      tyMax = Math.floor(pSE.fy);
      const count = (txMax - txMin + 1) * (tyMax - tyMin + 1);
      if (count <= 9 || z === 5) break;
      z--;
    }

    const n = 1 << z;
    const coordsList = [];
    for (let ty = tyMin; ty <= tyMax; ty++) {
      if (ty < 0 || ty >= n) continue;
      for (let tx = txMin; tx <= txMax; tx++) {
        coordsList.push({ z, x: ((tx % n) + n) % n, y: ty });
      }
    }

    const totalTiles = coordsList.length;
    let doneTiles = 0;
    let okTiles = 0;
    let failTiles = 0;

    if (onProgress) {
      onProgress({
        pct: 12,
        stage: `Загрузка тайлов z${z}: 0 из ${totalTiles}…`,
        meta: `${srcName} · ожидание ответа`
      });
    }

    const tileTasks = coordsList.map(c =>
      WM.demRelief.loadDemTileWithFallback(c, false, null, { forceRefresh })
        .then(img => ({ key: `${c.x}:${c.y}`, c, decoded: decodeDemTileToPixels(img) }))
        .catch(() => ({ key: `${c.x}:${c.y}`, c, decoded: null }))
        .then(res => {
          doneTiles++;
          if (res.decoded) okTiles++;
          else failTiles++;
          if (onProgress && runId === card3dRunId) {
            const pct = 12 + Math.round((doneTiles / Math.max(1, totalTiles)) * 58);
            onProgress({
              pct,
              stage: `Загрузка тайлов z${z}: ${doneTiles} из ${totalTiles}…`,
              meta: `${srcName} · готово: ${okTiles}${failTiles ? ` · пропуск: ${failTiles}` : ''}`
            });
          }
          return res;
        })
    );

    const loaded = await Promise.all(tileTasks);
    if (runId !== card3dRunId) return null; // Отменено пользователем

    const tileMap = new Map();
    const missingCoords = [];
    for (let i = 0; i < loaded.length; i++) {
      if (loaded[i].decoded) tileMap.set(loaded[i].key, loaded[i].decoded);
      else missingCoords.push(loaded[i].c);
    }

    // Резервная догрузка с более низких зумов, если часть (или все) тайлы на z не загрузились
    const fallbackMaps = [];
    if (missingCoords.length > 0 && z > 5) {
      for (let fbZ = z - 1; fbZ >= Math.max(5, z - 2); fbZ--) {
        if (runId !== card3dRunId) return null;
        const shift = z - fbZ;
        const fbN = 1 << fbZ;
        const fbMapReq = new Map();
        for (let i = 0; i < missingCoords.length; i++) {
          const mc = missingCoords[i];
          const ptx = ((mc.x >> shift) % fbN + fbN) % fbN;
          const pty = Math.max(0, Math.min(fbN - 1, mc.y >> shift));
          const k = `${ptx}:${pty}`;
          if (!fbMapReq.has(k)) fbMapReq.set(k, { z: fbZ, x: ptx, y: pty });
        }

        if (onProgress) {
          onProgress({
            pct: 74,
            stage: `Резервный поиск высот (z${fbZ})…`,
            meta: `${srcName} · дозагрузка ${fbMapReq.size} тайл(ов)`
          });
        }

        const fbLoaded = await Promise.all(
          Array.from(fbMapReq.values()).map(fc =>
            WM.demRelief.loadDemTileWithFallback(fc, false, null, { forceRefresh })
              .then(img => ({ key: `${fc.x}:${fc.y}`, decoded: decodeDemTileToPixels(img) }))
              .catch(() => ({ key: `${fc.x}:${fc.y}`, decoded: null }))
          )
        );
        if (runId !== card3dRunId) return null;

        const fbTileMap = new Map();
        for (let i = 0; i < fbLoaded.length; i++) {
          if (fbLoaded[i].decoded) fbTileMap.set(fbLoaded[i].key, fbLoaded[i].decoded);
        }
        if (fbTileMap.size > 0) {
          fallbackMaps.push({ z: fbZ, n: fbN, map: fbTileMap });
          if (fbTileMap.size >= fbMapReq.size) break;
        }
      }
    }

    const sampleFallbackElevation = (lat, lng) => {
      for (let f = 0; f < fallbackMaps.length; f++) {
        const fb = fallbackMaps[f];
        const m = latLngToMercTileXY(lat, lng, fb.z);
        const h = sampleDemFromTileMap(fb.map, m.fx, m.fy, fb.n);
        if (!isNaN(h)) return h;
      }
      if (!forceRefresh && WM.demRelief && typeof WM.demRelief.getElevation === 'function') {
        const cachedH = WM.demRelief.getElevation(lat, lng);
        if (cachedH !== null && isFinite(cachedH)) return cachedH;
      }
      return NaN;
    };

    const hasCachedFallback = !forceRefresh && WM.demRelief && typeof WM.demRelief.getElevation === 'function' && (() => {
      const c = computeRingCentroidLL(poly.points);
      return c && WM.demRelief.getElevation(c.lat, c.lng) !== null;
    })();

    if (!tileMap.size && !fallbackMaps.length && !hasCachedFallback) {
      throw new Error(navigator.onLine === false
        ? 'Нет данных рельефа в офлайн-кэше для этой области'
        : 'Нет данных рельефа (ошибка сети, открытое море или нет покрытия)');
    }

    if (onProgress) {
      onProgress({ pct: 84, stage: 'Расчёт высот, уклонов и контуров…', meta: `${srcName} · построение сетки` });
    }
    await new Promise(r => requestAnimationFrame(r));
    if (runId !== card3dRunId) return null;

    const fxMin = pNW.fx;
    const fxMax = Math.max(fxMin + 1e-6, pSE.fx);
    const fyMin = pNW.fy;
    const fyMax = Math.max(fyMin + 1e-6, pSE.fy);

    const aspect = (fxMax - fxMin) / (fyMax - fyMin);
    let cols, rows;
    if (aspect >= 1) {
      cols = 76;
      rows = Math.max(24, Math.min(76, Math.round(76 / aspect)));
    } else {
      rows = 76;
      cols = Math.max(24, Math.min(76, Math.round(76 * aspect)));
    }

    const dfx = (fxMax - fxMin) / cols;
    const dfy = (fyMax - fyMin) / rows;
    const stride = cols + 1;
    const rawGrid = new Float32Array(stride * (rows + 1));

    for (let r = 0; r <= rows; r++) {
      const fy = fyMin + r * dfy;
      for (let c = 0; c <= cols; c++) {
        const fx = fxMin + c * dfx;
        let h = sampleDemFromTileMap(tileMap, fx, fy, n);
        if (isNaN(h) && (fallbackMaps.length > 0 || (!forceRefresh && WM.demRelief && WM.demRelief.getElevation))) {
          const ll = mercTileFracToLatLng(fx, fy, z);
          h = sampleFallbackElevation(ll.lat, ll.lng);
        }
        rawGrid[r * stride + c] = h;
      }
    }
    // Лёгкое сглаживание [1,2,1] для устранения 1-метровой ступенчатости на равнинах
    const smoothGrid = new Float32Array(stride * (rows + 1));
    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        const center = rawGrid[r * stride + c];
        if (isNaN(center)) {
          smoothGrid[r * stride + c] = NaN;
          continue;
        }
        let acc = 0, wAcc = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr > rows) continue;
          const wy = dr === 0 ? 2 : 1;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc < 0 || cc > cols) continue;
            const v = rawGrid[rr * stride + cc];
            if (isNaN(v)) continue;
            const w = wy * (dc === 0 ? 2 : 1);
            acc += v * w;
            wAcc += w;
          }
        }
        smoothGrid[r * stride + c] = wAcc > 0 ? acc / wAcc : center;
      }
    }

    // Сетка крутизны склонов (в градусах) для окраски линий штриховки
    const slopeGrid = new Float32Array(stride * (rows + 1));
    for (let r = 0; r <= rows; r++) {
      const rowLat = mercTileFracToLatLng(fxMin, fyMin + r * dfy, z).lat;
      const rowTileM = (EARTH_CIRCUMFERENCE * Math.cos(rowLat * DEG_TO_RAD)) / n;
      const dxm = Math.max(0.2, dfx * rowTileM);
      const dym = Math.max(0.2, dfy * rowTileM);
      const rU = Math.max(0, r - 1);
      const rD = Math.min(rows, r + 1);
      const spanY = (rD - rU) * dym || dym;

      for (let c = 0; c <= cols; c++) {
        const center = smoothGrid[r * stride + c];
        if (isNaN(center)) {
          slopeGrid[r * stride + c] = NaN;
          continue;
        }
        const cL = Math.max(0, c - 1);
        const cR = Math.min(cols, c + 1);
        const spanX = (cR - cL) * dxm || dxm;

        const hL = smoothGrid[r * stride + cL];
        const hR = smoothGrid[r * stride + cR];
        const hU = smoothGrid[rU * stride + c];
        const hD = smoothGrid[rD * stride + c];

        const gx = ((isNaN(hR) ? center : hR) - (isNaN(hL) ? center : hL)) / spanX;
        const gy = ((isNaN(hD) ? center : hD) - (isNaN(hU) ? center : hU)) / spanY;
        slopeGrid[r * stride + c] = Math.atan(Math.hypot(gx, gy)) * (180 / Math.PI);
      }
    }

    let minH = Infinity, maxH = -Infinity;
    let peakPt = null, valleyPt = null;
    let sumH = 0, validPts = 0;
    let area2D = 0, area3D = 0, volBase = 0;
    let slopeSum = 0, maxSlopeDeg = 0, triSum = 0;
    let aspectSin = 0, aspectCos = 0, aspectWeight = 0;
    let southArea = 0, northArea = 0;
    let flatArea = 0, gentleArea = 0, steepArea = 0, cliffArea = 0;

    const insideElevs = [];
    const insideMask = new Uint8Array(cols * rows);

    for (let r = 0; r < rows; r++) {
      const fyMid = fyMin + (r + 0.5) * dfy;
      const rowLat = mercTileFracToLatLng(fxMin, fyMid, z).lat;
      const rowTileM = (EARTH_CIRCUMFERENCE * Math.cos(rowLat * DEG_TO_RAD)) / n;
      const dxm = Math.max(0.2, dfx * rowTileM);
      const dym = Math.max(0.2, dfy * rowTileM);
      const cellArea = dxm * dym;

      for (let c = 0; c < cols; c++) {
        const fxMid = fxMin + (c + 0.5) * dfx;
        const ll = mercTileFracToLatLng(fxMid, fyMid, z);
        if (!isPointInPolygonObj(ll.lat, ll.lng, poly)) continue;

        const h00 = smoothGrid[r * stride + c];
        const h10 = smoothGrid[r * stride + c + 1];
        const h01 = smoothGrid[(r + 1) * stride + c];
        const h11 = smoothGrid[(r + 1) * stride + c + 1];
        if (isNaN(h00) || isNaN(h10) || isNaN(h01) || isNaN(h11)) continue;

        insideMask[r * cols + c] = 1;

        const rawCenter = rawGrid[r * stride + c];
        const hCell = (h00 + h10 + h01 + h11) * 0.25;
        const hExtrema = isNaN(rawCenter) ? hCell : rawCenter;

        if (hExtrema < minH) { minH = hExtrema; valleyPt = { lat: ll.lat, lng: ll.lng, h: hExtrema }; }
        if (hExtrema > maxH) { maxH = hExtrema; peakPt = { lat: ll.lat, lng: ll.lng, h: hExtrema }; }

        insideElevs.push(hCell);
        sumH += hCell;
        validPts++;

        // Градиенты в метрах (восток +x, север +y)
        const gx = ((h10 + h11) - (h00 + h01)) * 0.5 / dxm;
        const gyNorth = ((h00 + h10) - (h01 + h11)) * 0.5 / dym;
        const tanSlope = Math.hypot(gx, gyNorth);
        const slopeDeg = Math.atan(tanSlope) * (180 / Math.PI);

        area2D += cellArea;
        area3D += cellArea * Math.sqrt(1 + tanSlope * tanSlope);
        slopeSum += slopeDeg * cellArea;
        if (slopeDeg > maxSlopeDeg) maxSlopeDeg = slopeDeg;

        // Локальная шероховатость (разброс 4 углов)
        const cellTri = Math.max(h00, h10, h01, h11) - Math.min(h00, h10, h01, h11);
        triSum += cellTri;

        if (slopeDeg < 5) flatArea += cellArea;
        else if (slopeDeg < 15) gentleArea += cellArea;
        else if (slopeDeg < 30) steepArea += cellArea;
        else cliffArea += cellArea;

        // Экспозиция склона (учитываем для склонов >= 2°)
        if (slopeDeg >= 2.0) {
          const azRad = Math.atan2(-gx, -gyNorth); // 0 = Север, PI/2 = Восток, PI = Юг
          const w = cellArea * slopeDeg;
          aspectSin += Math.sin(azRad) * w;
          aspectCos += Math.cos(azRad) * w;
          aspectWeight += w;
          if (Math.cos(azRad) < -0.25) southArea += cellArea;
          else if (Math.cos(azRad) > 0.25) northArea += cellArea;
        }
      }
    }

    // Фоллбэк для очень маленьких полигонов (< 1 ячейки сетки): берём центр и вершины
    if (validPts === 0) {
      const probePts = [computeRingCentroidLL(poly.points), ...poly.points];
      for (let i = 0; i < probePts.length; i++) {
        const pt = probePts[i];
        const m = latLngToMercTileXY(pt.lat, pt.lng, z);
        let h = sampleDemFromTileMap(tileMap, m.fx, m.fy, n);
        if (isNaN(h)) h = sampleFallbackElevation(pt.lat, pt.lng);
        if (!isNaN(h)) {
          if (h < minH) { minH = h; valleyPt = { lat: pt.lat, lng: pt.lng, h }; }
          if (h > maxH) { maxH = h; peakPt = { lat: pt.lat, lng: pt.lng, h }; }
          insideElevs.push(h);
          sumH += h;
          validPts++;
        }
      }
      if (validPts === 0) {
        throw new Error('В границах полигона не найдено высотных данных (возможно, водная поверхность или сбой тайлов)');
      }
      area2D = computePolygonAreaM2(poly);
      area3D = area2D;
    }

    // Объём выше минимальной отметки
    if (area2D > 0 && insideElevs.length > 0) {
      const avgAboveMin = Math.max(0, (sumH / validPts) - minH);
      volBase = avgAboveMin * area2D;
    }

    // 3D-периметр и набор/сброс по границе полигона
    let perim2D = 0, perim3D = 0, borderAscent = 0, borderDescent = 0;
    const ring = poly.points;
    let prevElev = null;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const segLen = L.latLng(a.lat, a.lng).distanceTo([b.lat, b.lng]);
      perim2D += segLen;
      const steps = Math.max(1, Math.min(20, Math.ceil(segLen / 30)));
      const dHoriz = segLen / steps;
      for (let k = 0; k <= steps; k++) {
        if (i > 0 && k === 0) continue;
        const t = k / steps;
        const lat = a.lat + (b.lat - a.lat) * t;
        const lng = a.lng + (b.lng - a.lng) * t;
        const m = latLngToMercTileXY(lat, lng, z);
        let h = sampleDemFromTileMap(tileMap, m.fx, m.fy, n);
        if (isNaN(h)) h = sampleFallbackElevation(lat, lng);
        if (k > 0) {
          const dz = (!isNaN(h) && prevElev !== null && !isNaN(prevElev)) ? (h - prevElev) : 0;
          perim3D += Math.hypot(dHoriz, dz);
          if (dz > 0.8) borderAscent += dz;
          else if (dz < -0.8) borderDescent += -dz;
        }
        if (!isNaN(h)) prevElev = h;
      }
    }

    const span = Math.max(0, maxH - minH);
    const meanH = sumH / validPts;
    const avgSlopeDeg = area2D > 0 ? (slopeSum / area2D) : 0;
    const avgTri = validPts > 0 ? (triSum / validPts) : 0;
    const exactArea2D = computePolygonAreaM2(poly);
    const area3DRatio = area2D > 0 ? (area3D / area2D) : 1;
    const finalArea3D = exactArea2D * area3DRatio;

    let terrainLabel = 'Ровная равнина';
    if (avgSlopeDeg < 2 && span < 5) terrainLabel = 'Ровная площадка / равнина';
    else if (avgSlopeDeg < 5 && span < 25) terrainLabel = 'Слабоволнистый рельеф';
    else if (avgSlopeDeg < 12) terrainLabel = 'Холмистый / пологий склон';
    else if (avgSlopeDeg < 22) terrainLabel = 'Пересечённый / горно-овражный';
    else terrainLabel = 'Крутой горный / скалистый рельеф';

    let dominantAspect = 'Равнина';
    if (aspectWeight > 0) {
      const domRad = Math.atan2(aspectSin, aspectCos);
      const domDeg = ((domRad * 180 / Math.PI) + 360) % 360;
      const comp = degToCompass8(domDeg);
      const warmth = (comp.includes('Ю')) ? ' (тёплый)' : (comp.includes('С') ? ' (теневой)' : '');
      dominantAspect = `${comp} (${Math.round(domDeg)}°)${warmth}`;
    }

    // Гистограмма распределения высот (24 корзины для SVG-графика)
    const BINS = 24;
    const hist = new Uint32Array(BINS);
    let maxBin = 1;
    for (let i = 0; i < insideElevs.length; i++) {
      const t = span > 0.1 ? (insideElevs[i] - minH) / span : 0.5;
      const bi = Math.max(0, Math.min(BINS - 1, Math.floor(t * (BINS - 0.001))));
      hist[bi]++;
      if (hist[bi] > maxBin) maxBin = hist[bi];
    }

    // Контуры рельефа и штриховка внутри полигона
    const step = chooseReliefStep(span, card3dHatchDensity);

    // Предрасчёт гипсометрической картинки (для стиля hypso-hatch)
    const hypsoCanvas = document.createElement('canvas');
    hypsoCanvas.width = cols;
    hypsoCanvas.height = rows;
    const hCtx = hypsoCanvas.getContext('2d');
    const hImg = hCtx.createImageData(cols, rows);
    const hd = hImg.data;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = (r * cols + c) * 4;
        const h = smoothGrid[r * stride + c];
        if (isNaN(h)) continue;
        const t = span > 0.1 ? (h - minH) / span : 0.5;
        const rgb = hypsoColorRGB(t);
        hd[idx] = rgb[0];
        hd[idx + 1] = rgb[1];
        hd[idx + 2] = rgb[2];
        hd[idx + 3] = 115;
      }
    }
    hCtx.putImageData(hImg, 0, 0);

    return {
      z,
      minH,
      maxH,
      meanH,
      span,
      peakPt,
      valleyPt,
      area2D: exactArea2D,
      area3D: finalArea3D,
      areaGainPct: (area3DRatio - 1) * 100,
      perim2D,
      perim3D: perim3D || perim2D,
      borderAscent,
      borderDescent,
      volBase,
      avgSlopeDeg,
      maxSlopeDeg,
      avgTri,
      terrainLabel,
      dominantAspect,
      southPct: area2D > 0 ? (southArea / area2D) * 100 : 0,
      northPct: area2D > 0 ? (northArea / area2D) * 100 : 0,
      slopes: {
        flatPct: area2D > 0 ? (flatArea / area2D) * 100 : 100,
        gentlePct: area2D > 0 ? (gentleArea / area2D) * 100 : 0,
        steepPct: area2D > 0 ? (steepArea / area2D) * 100 : 0,
        cliffPct: area2D > 0 ? (cliffArea / area2D) * 100 : 0
      },
      hist: Array.from(hist),
      maxBin,
      step,
      bbox,
      smoothGrid,
      slopeGrid,
      cols,
      rows,
      fxMin,
      fyMin,
      dfx,
      dfy,
      hypsoCanvas
    };
  }

  function clearReliefHatchLayer() {
    if (card3dHatchLayer && map) {
      map.removeLayer(card3dHatchLayer);
    }
    card3dHatchLayer = null;
  }

  function showReliefHatchLayer(poly, analysis) {
    clearReliefHatchLayer();
    if (!map || !poly || !analysis || !card3dHatchEnabled || !isCard3dOpen) return;

    const HatchLayer = L.Layer.extend({
      onAdd(mapInst) {
        this._map = mapInst;
        const pane = mapInst.getPane('wm-poly-hatch-pane') || mapInst.getPane('wm-polygons-pane');
        const canvas = L.DomUtil.create('canvas', 'wm-poly-hatch-canvas');
        canvas.style.position = 'absolute';
        canvas.style.pointerEvents = 'none';
        this._canvas = canvas;
        pane.appendChild(canvas);
        this._onZoomStart = () => { if (this._canvas) this._canvas.style.visibility = 'hidden'; };
        this._onSettled = () => {
          if (isZoomAnimating || mapInst._animatingZoom) return;
          if (this._canvas) this._canvas.style.visibility = '';
          this._redraw();
        };
        mapInst.on('zoomstart', this._onZoomStart);
        mapInst.on('moveend zoomend viewreset', this._onSettled);
        this._redraw();
      },
      onRemove(mapInst) {
        mapInst.off('zoomstart', this._onZoomStart);
        mapInst.off('moveend zoomend viewreset', this._onSettled);
        if (this._canvas && this._canvas.parentNode) {
          this._canvas.parentNode.removeChild(this._canvas);
        }
        this._canvas = null;
        this._map = null;
      },
      _redraw() {
        const m = this._map;
        const cv = this._canvas;
        if (!m || !cv) return;

        const size = m.getSize();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const topLeft = m.containerPointToLayerPoint([0, 0]);
        L.DomUtil.setPosition(cv, topLeft);

        cv.width = Math.max(1, Math.round(size.x * dpr));
        cv.height = Math.max(1, Math.round(size.y * dpr));
        cv.style.width = size.x + 'px';
        cv.style.height = size.y + 'px';

        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.x, size.y);

        const b = analysis.bbox;
        const sw = m.latLngToContainerPoint([b.s, b.w]);
        const ne = m.latLngToContainerPoint([b.n, b.e]);
        if (ne.x < -20 || sw.x > size.x + 20 || sw.y < -20 || ne.y > size.y + 20) return;

        const st = getEffectiveStyle(poly);
        const inkColor = st.color || '#1c1917';

        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < poly.points.length; i++) {
          const p = m.latLngToContainerPoint([poly.points[i].lat, poly.points[i].lng]);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();

        if (Array.isArray(poly.holes)) {
          for (let h = 0; h < poly.holes.length; h++) {
            const hole = poly.holes[h];
            if (!hole || hole.length < 3) continue;
            for (let i = 0; i < hole.length; i++) {
              const p = m.latLngToContainerPoint([hole[i].lat, hole[i].lng]);
              if (i === 0) ctx.moveTo(p.x, p.y);
              else ctx.lineTo(p.x, p.y);
            }
            ctx.closePath();
          }
        }
        ctx.clip('evenodd');

        if (card3dHatchStyle === 'hypso-hatch' && analysis.hypsoCanvas) {
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(analysis.hypsoCanvas, sw.x, ne.y, Math.max(1, ne.x - sw.x), Math.max(1, sw.y - ne.y));
        }

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const drawGroup = (groups, width, alpha, dash) => {
          ctx.lineWidth = width;
          ctx.globalAlpha = alpha;
          ctx.setLineDash(dash);

          if (card3dHatchSlopeColor) {
            const buckets = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
            for (let g = 0; g < groups.length; g++) {
              const polys = groups[g].polys;
              for (let p = 0; p < polys.length; p++) {
                const line = polys[p];
                if (line.length < 2) continue;
                let prevPt = m.latLngToContainerPoint([line[0].lat, line[0].lng]);
                let prevS = line[0].s || 0;
                for (let k = 1; k < line.length; k++) {
                  const curPt = m.latLngToContainerPoint([line[k].lat, line[k].lng]);
                  const curS = line[k].s || 0;
                  const bIdx = getSlopeBucketIdx((prevS + curS) * 0.5);
                  buckets[bIdx].moveTo(prevPt.x, prevPt.y);
                  buckets[bIdx].lineTo(curPt.x, curPt.y);
                  prevPt = curPt;
                  prevS = curS;
                }
              }
            }
            for (let bIdx = 0; bIdx < 4; bIdx++) {
              ctx.strokeStyle = SLOPE_BUCKET_COLORS[bIdx];
              ctx.stroke(buckets[bIdx]);
            }
          } else {
            ctx.strokeStyle = inkColor;
            ctx.beginPath();
            for (let g = 0; g < groups.length; g++) {
              const polys = groups[g].polys;
              for (let p = 0; p < polys.length; p++) {
                const line = polys[p];
                if (line.length < 2) continue;
                for (let k = 0; k < line.length; k++) {
                  const pt = m.latLngToContainerPoint([line[k].lat, line[k].lng]);
                  if (k === 0) ctx.moveTo(pt.x, pt.y);
                  else ctx.lineTo(pt.x, pt.y);
                }
              }
            }
            ctx.stroke();
          }
        };

        if (card3dHatchStyle === 'ridgeline') {
          // Параллельные профильные линии (Joyplot), огибающие рельеф
          const left = sw.x;
          const right = ne.x;
          const top = ne.y;
          const bottom = sw.y;
          const boxW = right - left;
          const boxH = bottom - top;

          if (boxW >= 6 && boxH >= 6 && analysis.smoothGrid) {
            const { smoothGrid, slopeGrid, cols, rows, minH, span } = analysis;
            const spacingPx = Math.max(4, Math.min(boxH / 5, 28 - card3dHatchDensity * 2.2));
            const amplitude = Math.min(42, Math.max(10, spacingPx * 1.9));
            const xSteps = Math.max(70, Math.min(200, Math.round(boxW / 2.5)));
            const frontHorizonY = new Float32Array(xSteps + 1);
            frontHorizonY.fill(Infinity);

            ctx.lineWidth = card3dHatchDensity >= 8 ? 1.25 : 1.55;
            ctx.globalAlpha = 0.9;
            ctx.setLineDash([]);

            const slopeBuckets = card3dHatchSlopeColor
              ? [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
              : null;
            if (!card3dHatchSlopeColor) {
              ctx.strokeStyle = inkColor;
              ctx.beginPath();
            }

            // Идём с юга на север (спереди назад), чтобы передние хребты скрывали задние линии
            for (let yBase = bottom + amplitude * 0.65; yBase >= top; yBase -= spacingPx) {
              const v = (yBase - top) / boxH;
              const gr = Math.min(rows, Math.max(0, v * rows));
              let prevX = null, prevY = null, prevS = 0;

              for (let k = 0; k <= xSteps; k++) {
                const u = k / xSteps;
                const x = left + u * boxW;
                const gc = u * cols;
                const h = sampleGridBilinear(smoothGrid, cols, rows, gc, gr);

                if (isNaN(h)) {
                  prevX = null;
                  continue;
                }

                const t = span > 0.2 ? Math.max(0, Math.min(1, (h - minH) / span)) : 0;
                const yDraw = yBase - t * amplitude;

                if (yDraw <= frontHorizonY[k] + 0.35) {
                  if (yDraw < frontHorizonY[k]) frontHorizonY[k] = yDraw;
                  const curS = slopeGrid ? sampleGridBilinear(slopeGrid, cols, rows, gc, gr) : 0;
                  const safeS = isNaN(curS) ? 0 : curS;

                  if (prevX !== null) {
                    if (slopeBuckets) {
                      const bIdx = getSlopeBucketIdx((prevS + safeS) * 0.5);
                      slopeBuckets[bIdx].moveTo(prevX, prevY);
                      slopeBuckets[bIdx].lineTo(x, yDraw);
                    } else {
                      ctx.lineTo(x, yDraw);
                    }
                  } else if (!slopeBuckets) {
                    ctx.moveTo(x, yDraw);
                  }
                  prevX = x;
                  prevY = yDraw;
                  prevS = safeS;
                } else {
                  prevX = null;
                }
              }
            }

            if (slopeBuckets) {
              for (let bIdx = 0; bIdx < 4; bIdx++) {
                ctx.strokeStyle = SLOPE_BUCKET_COLORS[bIdx];
                ctx.stroke(slopeBuckets[bIdx]);
              }
            } else {
              ctx.stroke();
            }
          }
        } else {
          const contours = getContoursForDensity(analysis, card3dHatchDensity);

          if (card3dHatchStyle === 'contours') {
            drawGroup(contours.majorContours, 1.8, 0.9, []);
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.95;
            ctx.font = '700 10px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            for (let g = 0; g < contours.majorContours.length; g += 2) {
              const grp = contours.majorContours[g];
              const firstLine = grp.polys[0];
              if (!firstLine || firstLine.length < 4) continue;
              const mid = firstLine[Math.floor(firstLine.length * 0.5)];
              const pt = m.latLngToContainerPoint([mid.lat, mid.lng]);
              const txt = `${Math.round(grp.iso)}м`;
              ctx.lineWidth = 3;
              ctx.strokeStyle = 'rgba(255,255,255,0.88)';
              ctx.strokeText(txt, pt.x, pt.y);
              ctx.fillStyle = card3dHatchSlopeColor
                ? SLOPE_BUCKET_COLORS[getSlopeBucketIdx(mid.s || 0)]
                : inkColor;
              ctx.fillText(txt, pt.x, pt.y);
            }
          } else {
            drawGroup(contours.subContours, 1.05, 0.52, [6, 3]);
            drawGroup(contours.majorContours, 1.85, 0.90, []);
          }
        }

        ctx.restore();
      }
    });

    card3dHatchLayer = new HatchLayer().addTo(map);
  }

  function render3dAnalysisResult(container, poly, data) {
    if (!container) return;
    const areaGainStr = data.areaGainPct >= 0.05 ? `+${data.areaGainPct.toFixed(1)}% к 2D` : '≈ плоская';
    const perimGainPct = data.perim2D > 0 ? ((data.perim3D / data.perim2D - 1) * 100) : 0;
    const perimSub = perimGainPct >= 0.05 ? `+${perimGainPct.toFixed(1)}% к 2D` : `▲+${Math.round(data.borderAscent)}м ▼-${Math.round(data.borderDescent)}м`;

    // SVG-гистограмма высот
    const barW = 200 / data.hist.length;
    const barsSvg = data.hist.map((cnt, idx) => {
      const h = cnt > 0 ? Math.max(3, Math.round((cnt / data.maxBin) * 34)) : 0;
      const x = (idx * barW).toFixed(1);
      const y = (36 - h).toFixed(1);
      return `<rect x="${x}" y="${y}" width="${Math.max(1, barW - 1.2).toFixed(1)}" height="${h}" rx="1" fill="var(--accent, #0284c7)" opacity="${(0.45 + 0.55 * (idx / data.hist.length)).toFixed(2)}"/>`;
    }).join('');

    container.innerHTML = `
      <div class="wm-poly-3d-badge-row">
        <div class="wm-poly-3d-badge">⛰️ ${escapeHtml(data.terrainLabel)} · Шаг ${data.step} м (z${data.z})</div>
        <button type="button" id="btn-p3d-reload-data" class="wm-poly-3d-reload-chip" title="Сбросить кэш и заново скачать DEM для полигона">🔄 Обновить</button>
      </div>

      <div class="wm-poly-3d-grid-3">
        <div class="wm-poly-3d-kv"><span>Мин / Макс</span><b>${Math.round(data.minH)} / ${Math.round(data.maxH)} м</b></div>
        <div class="wm-poly-3d-kv"><span>Перепад (ΔH)</span><b>${Math.round(data.span)} м</b></div>
        <div class="wm-poly-3d-kv"><span>Средняя выс.</span><b>${Math.round(data.meanH)} м</b></div>
      </div>

      ${(data.peakPt && data.valleyPt) ? `
      <div class="wm-poly-3d-extrema">
        <button type="button" class="wm-poly-3d-pt-btn" id="btn-p3d-peak" title="Показать самую высокую точку на карте">
          <span>⛰️ Пик: <b>${Math.round(data.peakPt.h)} м</b></span>
          <span style="color:var(--accent);">🎯</span>
        </button>
        <button type="button" class="wm-poly-3d-pt-btn" id="btn-p3d-valley" title="Показать самую низкую точку на карте">
          <span>🕳️ Низина: <b>${Math.round(data.valleyPt.h)} м</b></span>
          <span style="color:var(--accent);">🎯</span>
        </button>
      </div>` : ''}

      <div class="wm-poly-3d-grid-2">
        <div class="wm-poly-3d-kv">
          <span>3D-площадь поверхности</span>
          <b>${fmtArea(data.area3D)}</b>
          <small>${areaGainStr}</small>
        </div>
        <div class="wm-poly-3d-kv">
          <span>3D-периметр / Объём</span>
          <b>${fmtDistance(data.perim3D)}</b>
          <small>${perimSub} · ${fmtVolume(data.volBase)}</small>
        </div>
      </div>

      <div class="wm-poly-3d-grid-2">
        <div class="wm-poly-3d-kv">
          <span>Уклон (ср. / макс.)</span>
          <b>${data.avgSlopeDeg.toFixed(1)}° / ${data.maxSlopeDeg.toFixed(1)}°</b>
          <small>Тангенс ~${Math.round(Math.tan(data.avgSlopeDeg * DEG_TO_RAD) * 100)}%</small>
        </div>
        <div class="wm-poly-3d-kv">
          <span>Экспозиция склонов</span>
          <b>${escapeHtml(data.dominantAspect)}</b>
          <small>Юж. ${Math.round(data.southPct)}% · Сев. ${Math.round(data.northPct)}%</small>
        </div>
      </div>

      <div class="wm-poly-3d-bar-wrap">
        <div style="display:flex; justify-content:space-between; font-size:10px; font-weight:700; color:var(--text-muted);">
          <span>Распределение площади по уклонам:</span>
          <span>Пересечённость: ${data.avgTri.toFixed(1)} м</span>
        </div>
        <div class="wm-poly-3d-bar">
          <div style="width:${data.slopes.flatPct.toFixed(1)}%; background:#10b981;" title="Ровные (&lt;5°)"></div>
          <div style="width:${data.slopes.gentlePct.toFixed(1)}%; background:#f59e0b;" title="Пологие (5–15°)"></div>
          <div style="width:${data.slopes.steepPct.toFixed(1)}%; background:#f97316;" title="Крутые (15–30°)"></div>
          <div style="width:${data.slopes.cliffPct.toFixed(1)}%; background:#ef4444;" title="Обрывы (&gt;30°)"></div>
        </div>
        <div class="wm-poly-3d-bar-legend">
          <span><i style="background:#10b981;"></i>&lt;5°: ${Math.round(data.slopes.flatPct)}%</span>
          <span><i style="background:#f59e0b;"></i>5–15°: ${Math.round(data.slopes.gentlePct)}%</span>
          <span><i style="background:#f97316;"></i>15–30°: ${Math.round(data.slopes.steepPct)}%</span>
          <span><i style="background:#ef4444;"></i>&gt;30°: ${Math.round(data.slopes.cliffPct)}%</span>
        </div>
      </div>

      <div class="wm-poly-3d-spark">
        <div class="wm-poly-3d-spark-head">
          <span>Профиль высот внутри полигона</span>
          <span>${Math.round(data.minH)} м → ${Math.round(data.maxH)} м</span>
        </div>
        <svg viewBox="0 0 200 38" width="100%" height="34" preserveAspectRatio="none" style="display:block;">
          ${barsSvg}
        </svg>
      </div>

      <div class="wm-poly-3d-hatch-box">
        <label class="wm-poly-3d-hatch-row" style="cursor:pointer; font-weight:700;">
          <span>〰️ Штриховка контурами рельефа</span>
          <input type="checkbox" id="chk-poly-3d-hatch" ${card3dHatchEnabled ? 'checked' : ''}>
        </label>
        <div id="wrap-poly-3d-hatch-style" style="display:flex; flex-direction:column; gap:6px;" ${card3dHatchEnabled ? '' : 'hidden'}>
          <div class="wm-poly-3d-hatch-row">
            <span style="font-size:11px; color:var(--text-muted); font-weight:600;">Стиль:</span>
            <select id="sel-poly-3d-hatch-style" class="styled-select" style="width:auto; font-size:11px; padding:3px 6px;">
              <option value="contour-hatch" ${card3dHatchStyle === 'contour-hatch' ? 'selected' : ''}>Штриховка по контурам</option>
              <option value="contours" ${card3dHatchStyle === 'contours' ? 'selected' : ''}>Изолинии + отметки</option>
              <option value="hypso-hatch" ${card3dHatchStyle === 'hypso-hatch' ? 'selected' : ''}>Гипсометрия + штриховка</option>
              <option value="ridgeline" ${card3dHatchStyle === 'ridgeline' ? 'selected' : ''}>Параллельные профили (рельеф)</option>
            </select>
          </div>
          <div class="wm-poly-3d-hatch-row">
            <span style="font-size:11px; color:var(--text-muted); font-weight:600; white-space:nowrap;">
              Плотность: <b id="val-poly-3d-hatch-density" style="color:var(--text-main);">${card3dHatchDensity}</b>
            </span>
            <input type="range" id="rng-poly-3d-hatch-density" class="styled-range" min="1" max="10" step="1" value="${card3dHatchDensity}" style="flex:1; max-width:170px;">
          </div>
          <label class="wm-poly-3d-hatch-row" style="cursor:pointer; font-size:11.5px; font-weight:600;">
            <span>🎨 Красить линии по крутизне</span>
            <input type="checkbox" id="chk-poly-3d-hatch-slope" ${card3dHatchSlopeColor ? 'checked' : ''}>
          </label>
        </div>
      </div>
    `;

    const btnPeak = container.querySelector('#btn-p3d-peak');
    if (btnPeak && data.peakPt && map) {
      btnPeak.onclick = () => {
        map.panTo([data.peakPt.lat, data.peakPt.lng], { animate: true });
        showToast(`⛰️ Пик полигона: ${Math.round(data.peakPt.h)} м (${data.peakPt.lat.toFixed(5)}, ${data.peakPt.lng.toFixed(5)})`);
      };
    }

    const btnValley = container.querySelector('#btn-p3d-valley');
    if (btnValley && data.valleyPt && map) {
      btnValley.onclick = () => {
        map.panTo([data.valleyPt.lat, data.valleyPt.lng], { animate: true });
        showToast(`🕳️ Низина полигона: ${Math.round(data.valleyPt.h)} м (${data.valleyPt.lat.toFixed(5)}, ${data.valleyPt.lng.toFixed(5)})`);
      };
    }

    const chkHatch = container.querySelector('#chk-poly-3d-hatch');
    const styleWrap = container.querySelector('#wrap-poly-3d-hatch-style');
    const selStyle = container.querySelector('#sel-poly-3d-hatch-style');
    const rngDensity = container.querySelector('#rng-poly-3d-hatch-density');
    const valDensity = container.querySelector('#val-poly-3d-hatch-density');
    const chkSlope = container.querySelector('#chk-poly-3d-hatch-slope');

    if (chkHatch) {
      chkHatch.onchange = (e) => {
        card3dHatchEnabled = e.target.checked;
        if (styleWrap) styleWrap.hidden = !card3dHatchEnabled;
        if (card3dHatchEnabled) showReliefHatchLayer(poly, data);
        else clearReliefHatchLayer();
      };
    }
    if (selStyle) {
      selStyle.onchange = (e) => {
        card3dHatchStyle = e.target.value;
        if (card3dHatchEnabled) showReliefHatchLayer(poly, data);
      };
    }
    if (rngDensity) {
      rngDensity.oninput = (e) => {
        const nextVal = parseInt(e.target.value, 10) || 5;
        if (valDensity) valDensity.textContent = String(nextVal);
        if (nextVal === card3dHatchDensity) return;
        card3dHatchDensity = nextVal;
        if (card3dHatchEnabled) showReliefHatchLayer(poly, data);
      };
    }
    if (chkSlope) {
      chkSlope.onchange = (e) => {
        card3dHatchSlopeColor = e.target.checked;
        if (card3dHatchEnabled) showReliefHatchLayer(poly, data);
      };
    }

    const btnReloadData = container.querySelector('#btn-p3d-reload-data');
    if (btnReloadData) {
      btnReloadData.onclick = () => loadAndRender3dSpoiler(poly, container, { forceRefresh: true });
    }

    if (card3dHatchEnabled) {
      showReliefHatchLayer(poly, data);
    }
  }

  function setSpoilerRefreshSpinning(spinning) {
    const btn = $('btn-poly-3d-refresh');
    if (btn) btn.classList.toggle('spinning', !!spinning);
  }

  function loadAndRender3dSpoiler(poly, bodyContainer, opts = {}) {
    if (!poly || !bodyContainer) return;
    const forceRefresh = !!opts.forceRefresh;
    const cacheKey = `${poly.id}:${getPolyVersion(poly)}`;

    if (forceRefresh) {
      analysis3dCache.delete(cacheKey);
      clearReliefHatchLayer();
    } else {
      const cached = analysis3dCache.get(cacheKey);
      if (cached) {
        setSpoilerRefreshSpinning(false);
        render3dAnalysisResult(bodyContainer, poly, cached);
        return;
      }
    }

    const myRunId = ++card3dRunId;
    const startedAt = performance.now();
    setSpoilerRefreshSpinning(true);

    bodyContainer.innerHTML = `
      <div class="wm-poly-3d-loader">
        <div class="wm-poly-3d-loader-top">
          <span class="wm-poly-3d-spinner"></span>
          <span class="wm-poly-3d-stage" id="p3d-stage">${forceRefresh ? 'Принудительная перезагрузка DEM…' : 'Подготовка загрузки DEM…'}</span>
          <span class="wm-poly-3d-pct" id="p3d-pct">5%</span>
        </div>
        <div class="wm-poly-3d-progress-track">
          <div class="wm-poly-3d-progress-fill" id="p3d-bar" style="width: 5%;"></div>
        </div>
        <div class="wm-poly-3d-loader-meta">
          <span id="p3d-meta">Определение тайлов…</span>
          <span id="p3d-timer">0.0 с</span>
        </div>
      </div>
    `;

    const stageEl = bodyContainer.querySelector('#p3d-stage');
    const pctEl = bodyContainer.querySelector('#p3d-pct');
    const barEl = bodyContainer.querySelector('#p3d-bar');
    const metaEl = bodyContainer.querySelector('#p3d-meta');
    const timerEl = bodyContainer.querySelector('#p3d-timer');

    const timerIv = setInterval(() => {
      if (myRunId !== card3dRunId || !isCard3dOpen) {
        clearInterval(timerIv);
        return;
      }
      if (timerEl) timerEl.textContent = ((performance.now() - startedAt) / 1000).toFixed(1) + ' с';
    }, 150);

    const onProgress = ({ pct, stage, meta }) => {
      if (myRunId !== card3dRunId || !isCard3dOpen) return;
      const clamped = Math.max(4, Math.min(99, pct || 0));
      if (stageEl && stage) stageEl.textContent = stage;
      if (pctEl) pctEl.textContent = clamped + '%';
      if (barEl) barEl.style.width = clamped + '%';
      if (metaEl && meta) metaEl.textContent = meta;
    };

    runPolygon3dAnalysis(poly, myRunId, { forceRefresh, onProgress })
      .then(result => {
        clearInterval(timerIv);
        if (!result || myRunId !== card3dRunId || !isCard3dOpen || cardPolyId !== poly.id) {
          setSpoilerRefreshSpinning(false);
          return;
        }
        setSpoilerRefreshSpinning(false);
        if (analysis3dCache.size >= 15) {
          analysis3dCache.delete(analysis3dCache.keys().next().value);
        }
        analysis3dCache.set(cacheKey, result);
        render3dAnalysisResult(bodyContainer, poly, result);
      })
      .catch(err => {
        clearInterval(timerIv);
        setSpoilerRefreshSpinning(false);
        if (myRunId !== card3dRunId || !isCard3dOpen || cardPolyId !== poly.id) return;
        bodyContainer.innerHTML = `
          <div class="wm-poly-3d-status" style="color:var(--danger, #ef4444);">
            ⚠️ ${escapeHtml(err && err.message ? err.message : 'Ошибка загрузки 3D-данных')}
            <div style="margin-top:8px; display:flex; gap:6px; justify-content:center;">
              <button type="button" id="btn-poly-3d-retry" class="btn btn-secondary" style="font-size:11px; padding:4px 10px;">🔄 Перезагрузить DEM</button>
            </div>
          </div>
        `;
        const retryBtn = bodyContainer.querySelector('#btn-poly-3d-retry');
        if (retryBtn) {
          retryBtn.onclick = () => loadAndRender3dSpoiler(poly, bodyContainer, { forceRefresh: true });
        }
      });
  }
  function renderCardContent() {
    const cardEl = $('poly-card');
    const bodyEl = $('poly-card-body');
    const altsEl = $('poly-card-alts');
    if (!cardEl || !bodyEl) return;

    const poly = polygons.find(p => p.id === cardPolyId);
    if (!poly) {
      closeCard(false);
      return;
    }

    const st = poly.style || DEFAULT_STYLE;
    $('poly-card-dot').style.backgroundColor = st.color || DEFAULT_STYLE.color;
    $('poly-card-title').textContent = poly.name || 'Полигон';

    if (altsEl) {
      altsEl.innerHTML = '';
      if (cardAlts.length > 1) {
        altsEl.hidden = false;
        cardAlts.forEach(alt => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'wm-poly-card-alt-chip' + (alt.id === poly.id ? ' active' : '');
          btn.textContent = alt.name || 'Полигон';
          btn.onclick = () => {
            cardPolyId = alt.id;
            isCardNoteEditing = false;
            isCard3dOpen = false;
            card3dRunId++;
            clearReliefHatchLayer();
            renderHighlight();
            renderCardContent();
          };

          altsEl.appendChild(btn);
        });
      } else {
        altsEl.hidden = true;
      }
    }

    const bbox = getPolygonBBox(poly);
    const cLat = bbox ? ((bbox.s + bbox.n) * 0.5).toFixed(6) : '0.000000';
    const cLng = bbox ? ((bbox.w + bbox.e) * 0.5).toFixed(6) : '0.000000';
    const coordStr = `${cLat}, ${cLng}`;
    const perimStr = fmtDistance(computePolygonPerimeterM(poly.points));
    const areaStr = fmtArea(computePolygonAreaM2(poly));
    const noteText = (poly.notes || '').trim();

    bodyEl.innerHTML = '';

    // 1. Блок заметки
    const noteBox = document.createElement('div');
    noteBox.className = 'wm-poly-card-note-box';

    if (isCardNoteEditing) {
      noteBox.innerHTML = `
        <div class="wm-poly-card-note-head">
          <span>📝 Редактирование заметки</span>
          <b id="poly-card-note-cnt">${(poly.notes || '').length} / ${MAX_NOTE_LENGTH}</b>
        </div>
        <textarea id="poly-card-note-area" class="styled-input wm-poly-note-textarea" rows="3" maxlength="${MAX_NOTE_LENGTH}" placeholder="Заметка до ${MAX_NOTE_LENGTH} символов…"></textarea>
        <div style="display:flex; gap:6px; justify-content:flex-end; margin-top:6px;">
          <button type="button" id="btn-pc-note-cancel" class="btn btn-secondary" style="font-size:11.5px; padding:4px 10px;">Отмена</button>
          <button type="button" id="btn-pc-note-save" class="btn btn-primary" style="font-size:11.5px; padding:4px 10px;">Сохранить</button>
        </div>
      `;
      const ta = noteBox.querySelector('#poly-card-note-area');
      const cnt = noteBox.querySelector('#poly-card-note-cnt');
      ta.value = poly.notes || '';
      ta.oninput = () => {
        if (ta.value.length > MAX_NOTE_LENGTH) ta.value = ta.value.slice(0, MAX_NOTE_LENGTH);
        cnt.textContent = `${ta.value.length} / ${MAX_NOTE_LENGTH}`;
      };
      noteBox.querySelector('#btn-pc-note-cancel').onclick = () => {
        isCardNoteEditing = false;
        renderCardContent();
      };
      noteBox.querySelector('#btn-pc-note-save').onclick = () => {
        poly.notes = ta.value.slice(0, MAX_NOTE_LENGTH);
        poly.updatedAt = Date.now();
        isCardNoteEditing = false;
        saveStoredPolygons(true);
        renderAll(false);
        renderCardContent();
        notifyChange('meta-updated', poly.id);
        showToast('📝 Заметка сохранена');
      };
      setTimeout(() => ta.focus(), 40);
    } else {
      noteBox.innerHTML = `
        <div class="wm-poly-card-note-head">
          <span>📝 Заметка</span>
          <button type="button" id="btn-pc-note-edit" class="btn-link" style="font-size:11.5px;">${noteText ? '✏️ Изменить' : '＋ Добавить'}</button>
        </div>
        <div class="wm-poly-card-note-text ${noteText ? '' : 'empty'}">${noteText ? escapeHtml(noteText) : 'Заметка не добавлена'}</div>
      `;
      noteBox.querySelector('#btn-pc-note-edit').onclick = () => {
        isCardNoteEditing = true;
        const cEl = $('poly-card');
        if (cEl && !cEl.classList.contains('full')) {
          cEl.classList.remove('mini');
          cEl.classList.add('full');
          syncPolyCardStateBtns();
        }
        renderCardContent();
      };
    }
    bodyEl.appendChild(noteBox);

    // 2. Метрики
    const stats = document.createElement('div');
    stats.className = 'wm-poly-card-stats-grid';
    stats.innerHTML = `
      <div class="wm-poly-card-stat"><span>Площадь</span><b>${areaStr}</b></div>
      <div class="wm-poly-card-stat"><span>Периметр</span><b>${perimStr}</b></div>
      <div class="wm-poly-card-stat"><span>Вершин</span><b>${poly.points.length}</b></div>
    `;
    bodyEl.appendChild(stats);

    // 3. Координаты
    const coordsBtn = document.createElement('div');
    coordsBtn.className = 'wm-poly-card-coords';
    coordsBtn.title = 'Нажмите, чтобы скопировать координаты';
    coordsBtn.innerHTML = `<span>Центр: <b style="font-family:monospace;">${coordStr}</b></span><span style="color:var(--accent); font-weight:700;">📋 Копия</span>`;
    coordsBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(coordStr);
        showToast(`📋 Координаты скопированы: ${coordStr}`);
      } catch (e) {
        showToast(`Координаты: ${coordStr}`);
      }
    };
    bodyEl.appendChild(coordsBtn);

    // 3.5. Спойлер «3D анализ полигона» (данные запрашиваются строго при открытии)
    const spoiler3d = document.createElement('details');
    spoiler3d.className = 'wm-poly-3d-spoiler';
    spoiler3d.open = isCard3dOpen;

    const summary3d = document.createElement('summary');
    summary3d.className = 'wm-poly-3d-summary';
    summary3d.innerHTML = `
      <span class="wm-poly-3d-summary-left"><span>🏔️</span><span>3D анализ полигона</span></span>
      <span class="wm-poly-3d-summary-right">
        <button type="button" id="btn-poly-3d-refresh" class="wm-poly-3d-refresh-btn" title="Перезагрузить данные DEM для этого полигона">🔄</button>
        <span class="wm-poly-3d-chevron">▼</span>
      </span>
    `;

    const body3d = document.createElement('div');
    body3d.className = 'wm-poly-3d-body';

    spoiler3d.append(summary3d, body3d);
    bodyEl.appendChild(spoiler3d);
    const refresh3dBtn = summary3d.querySelector('#btn-poly-3d-refresh');
    if (refresh3dBtn) {
      refresh3dBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        isCard3dOpen = true;
        spoiler3d.open = true;
        loadAndRender3dSpoiler(poly, body3d, { forceRefresh: true });
      };
    }

    if (isCard3dOpen) {
      loadAndRender3dSpoiler(poly, body3d);
    }

   spoiler3d.addEventListener('toggle', () => {
      isCard3dOpen = spoiler3d.open;
      if (spoiler3d.open) {
        const cEl = $('poly-card');
        if (cEl && !cEl.classList.contains('full')) {
          cEl.classList.remove('mini');
          cEl.classList.add('full');
          syncPolyCardStateBtns();
        }
        loadAndRender3dSpoiler(poly, body3d);
      } else {
        card3dRunId++;
        setSpoilerRefreshSpinning(false);
        clearReliefHatchLayer();
      }
    });

    // 3.8. Кнопки расширений и ИИ-плагинов для полигона
    const extBox = document.createElement('div');
    extBox.id = 'poly-card-ext-actions';
    extBox.className = 'wm-poly-card-ext-actions';
    bodyEl.appendChild(extBox);
    renderCardExtActions(poly);

    // 3.9. Блок данных и публикации на Wikimapia (название, описание, тэги, фото)
    const wmCardSpoiler = document.createElement('details');
    wmCardSpoiler.className = 'wm-poly-3d-spoiler';
    const hasWmContent = !!(poly.description || (poly.tags && poly.tags.length) || poly.wmPlaceId);
    wmCardSpoiler.open = hasWmContent;

    const wmSummary = document.createElement('summary');
    wmSummary.className = 'wm-poly-3d-summary';
    wmSummary.innerHTML = `
      <span class="wm-poly-3d-summary-left">
        <span>🌐</span>
        <span>${poly.wmPlaceId ? `Wikimapia #${poly.wmPlaceId}` : 'Wikimapia: описание, тэги, фото'}</span>
      </span>
      <span class="wm-poly-3d-chevron">▼</span>
    `;

    const wmBody = document.createElement('div');
    wmBody.className = 'wm-poly-3d-body';

    const cardAuthSlot = document.createElement('div');
    renderWmAuthBarInto(cardAuthSlot, () => renderCardContent());

    const cardDescTa = document.createElement('textarea');
    cardDescTa.className = 'styled-input wm-poly-note-textarea';
    cardDescTa.rows = 2;
    cardDescTa.maxLength = 5000;
    cardDescTa.placeholder = 'Описание для Wikimapia…';
    cardDescTa.value = poly.description || '';
    cardDescTa.oninput = () => {
      poly.description = cardDescTa.value.slice(0, 5000);
      poly.updatedAt = Date.now();
      saveStoredPolygons(false);
    };

    const cardTagsWrap = document.createElement('div');
    cardTagsWrap.className = 'wm-poly-tags-wrap';

    const cardTagRow = document.createElement('div');
    cardTagRow.className = 'wm-poly-cat-search-row';
    const cardTagInputWrap = document.createElement('div');
    cardTagInputWrap.className = 'input-with-action';
    cardTagInputWrap.style.flex = '1';
    const cardTagInp = document.createElement('input');
    cardTagInp.type = 'text';
    cardTagInp.className = 'styled-input';
    cardTagInp.placeholder = 'Поиск категории на Wikimapia…';
    cardTagInp.style.cssText = 'padding:5px 28px 5px 7px; font-size:11.5px; width:100%;';
    const cardTagClr = document.createElement('button');
    cardTagClr.type = 'button';
    cardTagClr.className = 'input-action-btn';
    cardTagClr.title = 'Очистить поиск';
    cardTagClr.textContent = '✕';
    cardTagClr.hidden = true;
    cardTagInputWrap.append(cardTagInp, cardTagClr);

    const cardTagSyncBtn = document.createElement('button');
    cardTagSyncBtn.type = 'button';
    cardTagSyncBtn.className = 'wm-poly-btn';
    cardTagSyncBtn.style.cssText = 'height:30px; padding:0 8px;';
    cardTagSyncBtn.title = 'Обновить категории с сервера';
    cardTagSyncBtn.textContent = '🔄';

    const cardTagBtn = document.createElement('button');
    cardTagBtn.type = 'button';
    cardTagBtn.className = 'wm-poly-btn';
    cardTagBtn.style.cssText = 'height:30px; padding:0 9px;';
    cardTagBtn.textContent = '＋';

    const cardCatList = document.createElement('div');
    cardCatList.className = 'wm-poly-cat-list';
    cardCatList.style.maxHeight = '140px';

    const cardCatPicker = createCategoryPickerController({
      listEl: cardCatList,
      tagsEl: cardTagsWrap,
      inputEl: cardTagInp,
      clearBtn: cardTagClr,
      addBtn: cardTagBtn,
      syncBtn: cardTagSyncBtn,
      getPoly: () => poly
    });
    cardCatPicker.refresh();
    cardTagRow.append(cardTagInputWrap, cardTagSyncBtn, cardTagBtn);

    const cardBuildLbl = document.createElement('label');
    cardBuildLbl.className = 'wm-poly-chk';
    const cardBuildChk = document.createElement('input');
    cardBuildChk.type = 'checkbox';
    cardBuildChk.checked = !!poly.isBuilding;
    cardBuildChk.onchange = () => {
      poly.isBuilding = cardBuildChk.checked;
      poly.updatedAt = Date.now();
      saveStoredPolygons(false);
    };
    cardBuildLbl.append(cardBuildChk, Object.assign(document.createElement('span'), { textContent: '🏢 Здание (is_building)' }));

    const cardPhotosHead = document.createElement('div');
    cardPhotosHead.className = 'wm-poly-field-head';
    cardPhotosHead.innerHTML = '<span>📷 Фото (JPEG ≤ 1.9 МБ):</span>';
    const cardPhotoAddBtn = document.createElement('button');
    cardPhotoAddBtn.type = 'button';
    cardPhotoAddBtn.className = 'btn-link';
    cardPhotoAddBtn.style.fontSize = '11.5px';
    cardPhotoAddBtn.textContent = '＋ Прикрепить';
    const cardPhotoInp = document.createElement('input');
    cardPhotoInp.type = 'file';
    cardPhotoInp.accept = 'image/*';
    cardPhotoInp.multiple = true;
    cardPhotoInp.style.display = 'none';
    cardPhotosHead.appendChild(cardPhotoAddBtn);

    const cardPhotosGrid = document.createElement('div');
    cardPhotosGrid.className = 'wm-poly-photos-grid';
    renderPolyPhotosInto(cardPhotosGrid, poly);

    const cardWmStatus = document.createElement('div');
    cardWmStatus.className = 'wm-upload-status';
    cardWmStatus.hidden = true;

    const attachCardPhotos = async (files) => {
      if (!files || !files.length) return;
      cardPhotoAddBtn.disabled = true;
      try {
        cardWmStatus.hidden = false;
        cardWmStatus.className = 'wm-upload-status is-busy';
        cardWmStatus.innerHTML = `<span class="wm-inline-spinner"></span><span>Подготовка фото…</span>`;
        await addPolyPhotos(poly.id, files, (i, total) => {
          cardWmStatus.innerHTML = `<span class="wm-inline-spinner"></span><span>Сжатие фото ${i}/${total}…</span>`;
        });
        cardWmStatus.hidden = true;
        renderPolyPhotosInto(cardPhotosGrid, poly);
        showToast(`📷 Прикреплено фото: ${files.length}`);
      } catch (err) {
        cardWmStatus.hidden = false;
        cardWmStatus.className = 'wm-upload-status error';
        cardWmStatus.textContent = `⚠️ ${err.message || err}`;
      } finally {
        cardPhotoAddBtn.disabled = false;
      }
    };

    cardPhotoAddBtn.onclick = () => {
      if (WM.photoEditor && typeof WM.photoEditor.pickAndEdit === 'function') {
        WM.photoEditor.pickAndEdit({
          multiple: true,
          maxBytes: WM_MAX_PHOTO_BYTES,
          title: 'Фото для полигона',
          onConfirm: attachCardPhotos
        });
      } else {
        cardPhotoInp.click();
      }
    };
    cardPhotoInp.onchange = async (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      await attachCardPhotos(files);
    };

    const cardPubRow = document.createElement('div');
    cardPubRow.style.cssText = 'display:flex; gap:6px; align-items:center;';
    const cardPubBtn = document.createElement('button');
    cardPubBtn.type = 'button';
    cardPubBtn.className = 'btn btn-primary';
    cardPubBtn.style.cssText = 'flex:1; font-size:12px; padding:7px 10px;';
    const isCardAuth = !!(WM.wmWrite && typeof WM.wmWrite.isAuthenticated === 'function' && WM.wmWrite.isAuthenticated());
    if (!isCardAuth && !poly.wmPlaceId) {
      cardPubBtn.textContent = '🔐 Войти и отправить на Wikimapia';
    } else {
      cardPubBtn.textContent = poly.wmPlaceId
        ? `📷 Загрузить фото в #${poly.wmPlaceId}`
        : '🚀 Отправить на Wikimapia';
    }

    cardPubBtn.onclick = async () => {
      if (WM.wmWrite && typeof WM.wmWrite.isAuthenticated === 'function' && !WM.wmWrite.isAuthenticated()) {
        WM.wmWrite.openLoginModal(() => renderCardContent());
        return;
      }
      const origCardBtnText = cardPubBtn.textContent;
      let curMsg = 'Отправка данных на Wikimapia…';
      const startedAt = Date.now();
      let timerId = 0;

      const renderCardBusy = () => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        const cleanMsg = curMsg.replace(/^⏳\s*/, '');
        cardWmStatus.hidden = false;
        cardWmStatus.className = 'wm-upload-status is-busy';
        cardWmStatus.innerHTML = `<span class="wm-inline-spinner"></span><span>${escapeHtml(cleanMsg)}${sec > 0 ? ` (${sec} с)` : ''}</span>`;
      };

      cardPubBtn.disabled = true;
      cardPubBtn.classList.add('is-busy');
      cardPubBtn.innerHTML = `<span class="wm-inline-spinner"></span><span>Отправка…</span>`;
      cardPhotoAddBtn.disabled = true;
      renderCardBusy();
      timerId = setInterval(renderCardBusy, 1000);

      try {
        const res = await publishPolygonToWikimapia(poly, (msg) => {
          curMsg = msg || curMsg;
          renderCardBusy();
        });
        clearInterval(timerId);
        timerId = 0;
        showToast(`✅ Отправлено на Wikimapia (#${res.placeId})`);
        renderCardContent();
      } catch (err) {
        clearInterval(timerId);
        timerId = 0;
        cardWmStatus.hidden = false;
        cardWmStatus.className = 'wm-upload-status error';
        cardWmStatus.textContent = `⚠️ ${err.message || err}`;
        showToast(`⚠️ ${err.message || 'Ошибка отправки'}`, 3000);
      } finally {
        if (timerId) clearInterval(timerId);
        cardPubBtn.disabled = false;
        cardPubBtn.classList.remove('is-busy');
        cardPubBtn.textContent = origCardBtnText;
        cardPhotoAddBtn.disabled = false;
      }
    };
    cardPubRow.appendChild(cardPubBtn);

    if (poly.wmPlaceId) {
      const linkBtn = document.createElement('a');
      linkBtn.className = 'btn btn-secondary';
      linkBtn.style.cssText = 'font-size:12px; padding:7px 10px; text-decoration:none;';
      linkBtn.href = `https://wikimapia.org/${poly.wmPlaceId}/${poly.language || 'ru'}/`;
      linkBtn.target = '_blank';
      linkBtn.rel = 'noopener noreferrer';
      linkBtn.textContent = '🌐 ↗';
      cardPubRow.appendChild(linkBtn);
    }

    wmBody.append(
      cardAuthSlot,
      cardDescTa,
      cardTagsWrap,
      cardTagRow,
      cardCatList,
      cardBuildLbl,
      cardPhotosHead,
      cardPhotoInp,
      cardPhotosGrid,
      cardWmStatus,
      cardPubRow
    );
    wmCardSpoiler.addEventListener('toggle', () => {
      if (wmCardSpoiler.open) {
        const cEl = $('poly-card');
        if (cEl && !cEl.classList.contains('full')) {
          cEl.classList.remove('mini');
          cEl.classList.add('full');
          syncPolyCardStateBtns();
        }
      }
    });

    wmCardSpoiler.append(wmSummary, wmBody);
    bodyEl.appendChild(wmCardSpoiler);

    // 4. Кнопки действий
    const acts = document.createElement('div');
    acts.className = 'wm-poly-card-actions';
    acts.innerHTML = `
      <button type="button" id="btn-pc-edit" class="btn btn-primary" title="Редактировать полигон">✏️ Правка</button>
      <button type="button" id="btn-pc-focus" class="btn btn-secondary" title="Приблизить к полигону">🎯 Центр</button>
      <button type="button" id="btn-pc-export" class="btn btn-secondary" title="Скачать GeoJSON">💾 GeoJSON</button>
      <button type="button" id="btn-pc-delete" class="btn btn-danger-outline" title="Удалить полигон">🗑️ Удалить</button>
    `;
    acts.querySelector('#btn-pc-edit').onclick = () => {
      const targetId = poly.id;
      closeCard(true);
      activatePolygon(targetId);
      openTool(true);
      setDrawerExpanded(false);
    };
    acts.querySelector('#btn-pc-focus').onclick = () => {
      const cEl = $('poly-card');
      if (cEl) {
        cEl.classList.remove('full');
        cEl.classList.add('mini');
        syncPolyCardStateBtns();
      }
      focusPolygon(poly.id);
    };
    acts.querySelector('#btn-pc-export').onclick = () => downloadGeoJSON([poly.id]);
    acts.querySelector('#btn-pc-delete').onclick = () => {
      if (!confirm(`Удалить полигон «${poly.name}»?`)) return;
      const delId = poly.id;
      deleteAllPhotosForPoly(delId);
      polygons = polygons.filter(p => p.id !== delId);
      selectedInManager.delete(delId);
      if (activePolyId === delId) activePolyId = polygons.length ? polygons[polygons.length - 1].id : null;

      saveStoredPolygons(true);
      closeCard(true);
      renderAll(false);
      notifyChange('deleted', delId);
      showToast('🗑️ Полигон удалён');
    };
    bodyEl.appendChild(acts);
  }

  function syncPolyCardStateBtns() {
    const cardEl = $('poly-card');
    if (!cardEl) return;
    const isFull = cardEl.classList.contains('full');
    const isMini = cardEl.classList.contains('mini');
    if ($('btn-poly-card-expand')) {
      $('btn-poly-card-expand').textContent = isFull ? '⤡' : '⤢';
      $('btn-poly-card-expand').title = isFull ? 'Свернуть' : 'Развернуть';
    }
    if ($('btn-poly-card-mini')) {
      $('btn-poly-card-mini').textContent = isMini ? '▴' : '▾';
      $('btn-poly-card-mini').title = isMini ? 'Восстановить карточку' : 'Свернуть к минимуму';
      $('btn-poly-card-mini').classList.toggle('active', isMini);
    }
  }

  function openCard(poly, alts = []) {
    if (!poly) return;
    if (!inited) init(WM.map);
    ensureStyles();
    ensureDOM();
    bindUIEvents();

    cardPolyId = poly.id;
    cardAlts = Array.isArray(alts) && alts.length ? alts : [poly];
    isCardNoteEditing = false;
    isCard3dOpen = false;
    card3dRunId++;
    clearReliefHatchLayer();

    const cardEl = $('poly-card');
    if (cardEl) {
      cardEl.classList.remove('full', 'mini');
      syncPolyCardStateBtns();
      cardEl.hidden = false;
    }
    document.body.classList.add('poly-card-open');
    renderHighlight();
    renderCardContent();
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('polyCard');
  }

  function closeCard(syncHistory = true) {
    const cardEl = $('poly-card');
    const wasOpen = !!(cardEl && !cardEl.hidden);
    if (cardEl) {
      cardEl.hidden = true;
      cardEl.classList.remove('full', 'mini');
      syncPolyCardStateBtns();
    }
    document.body.classList.remove('poly-card-open');
    cardPolyId = null;
    cardAlts = [];
    isCardNoteEditing = false;
    isCard3dOpen = false;
    card3dRunId++;
    clearReliefHatchLayer();
    renderHighlight();
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('polyCard');
    }
  }

  function openHoveredPolygon() {
    if (!settings.clickable || !hoveredPolyId) return false;
    const poly = polygons.find(p => p.id === hoveredPolyId);
    if (!poly) return false;
    openCard(poly, hoveredAlts.slice(0, 8));
    return true;
  }

  function openTool(keepActive = false) {
    closeCard(false); setHoverPolygon(null); 
    if (!inited) init(WM.map);

    if (WM.measure && WM.measure.closeTool) WM.measure.closeTool();
    if (WM.quickMeasure && WM.quickMeasure.closeTool) WM.quickMeasure.closeTool();
    if (WM.shadowHeight && WM.shadowHeight.closeTool) WM.shadowHeight.closeTool();
    if (WM.mapCircles && WM.mapCircles.closeTool) WM.mapCircles.closeTool();

    ensureStyles();
    ensureDOM();
    bindUIEvents();
    installHudTouchTracker();
    installMapMultitouchPatches();

    isOpen = true;
    isEditing = true;

    if (!keepActive) {
      const active = getActivePolygon();
      if (active && active.points.length > 0) {
        const empty = polygons.find(p => !p.points || p.points.length === 0);
        if (empty) {
          activePolyId = empty.id;
        } else if (polygons.length < MAX_POLYGONS) {
          const fresh = createPolygonObject();
          polygons.push(fresh);
          activePolyId = fresh.id;
          saveStoredPolygons(false);
        }
      }
    }

    if (!polygons.length) {
      const fresh = createPolygonObject();
      polygons.push(fresh);
      activePolyId = fresh.id;
      saveStoredPolygons(false);
    }

    const hud = $('poly-hud');
    if (hud) hud.hidden = false;
    if ($('btn-poly-wm-apply-geom') && !pendingExternalGeomEdit) {
      $('btn-poly-wm-apply-geom').hidden = true;
    }
    setDrawerExpanded(isDrawerExpanded);

    renderAll(false);
    const isCross = WM.picker && WM.picker.getMode && WM.picker.getMode() === 'cross';
    showToast(isCross
      ? '⬠ Полигоны: наведите прицел и жмите «🎯 +Узел» или на карту'
      : '⬠ Полигоны: кликайте по карте для расстановки вершин', 2300);
  }

  function openForWikimapia() {
    openTool(false);
    setDrawerExpanded(true);
    if ($('poly-tab-wm')) $('poly-tab-wm').click();
  }

  function cleanupExternalGeomEditVisuals() {
    if (map) {
      const polyPane = map.getPane('wm-polygons-pane');
      if (polyPane) polyPane.style.zIndex = 390;
    }
    if (WM.view && typeof WM.view.setEditingObject === 'function') {
      WM.view.setEditingObject(null);
    }
  }

  function startGeometryEdit(initialPoints, onConfirm, onCancel, opts = {}) {
    if (!inited) init(WM.map);
    const pts = Array.isArray(initialPoints) && initialPoints.length >= 3
      ? initialPoints.map(p => (Array.isArray(p)
          ? { lat: Number(p[0]), lng: Number(p[1]) }
          : { lat: Number(p.lat), lng: Number(p.lng !== undefined ? p.lng : p.lon) }))
      : [];

    const wmPlaceId = (opts && opts.wmPlaceId) ? Number(opts.wmPlaceId) : 0;

    const tempPoly = createPolygonObject({
      name: (opts && opts.title) ? `Новый: ${opts.title}` : 'Контур для Wikimapia',
      points: pts,
      color: wmPlaceId > 0 ? '#10b981' : undefined
    });
    polygons.push(tempPoly);
    activePolyId = tempPoly.id;
    pendingExternalGeomEdit = {
      tempPolyId: tempPoly.id,
      wmPlaceId,
      onConfirm,
      onCancel
    };
    openTool(true);
    setDrawerExpanded(false);
    if (wmPlaceId > 0 && map) {
      const polyPane = map.getPane('wm-polygons-pane');
      if (polyPane) polyPane.style.zIndex = 465;
      if (WM.view && typeof WM.view.setEditingObject === 'function') {
        WM.view.setEditingObject(wmPlaceId, pts);
      }
    }
    if ($('btn-poly-wm-apply-geom')) $('btn-poly-wm-apply-geom').hidden = false;
    if (pts.length >= 3) {
      focusPolygon(tempPoly.id);
      showToast(
        wmPlaceId > 0
          ? '⬠ Фиолетовый пунктир — старый контур, зелёный — новый. После правки нажмите «✓ В объект WM»'
          : '⬠ Передвигайте вершины и нажмите «✓ В объект WM»',
        wmPlaceId > 0 ? 3600 : 2800
      );
    } else {
      showToast('⬠ Расставьте минимум 3 точки и нажмите «✓ В объект WM»', 2800);
    }
  }

  function closeTool() {
    isOpen = false;
    isEditing = false;
    pendingExternalGeomEdit = null;
    cleanupExternalGeomEditVisuals();
    if ($('btn-poly-wm-apply-geom')) $('btn-poly-wm-apply-geom').hidden = true;
    setFreehandArmed(false);
    setCrosshairTracing(false);
    drawMode = 'clicks';
    updateCrosshairVisibilityForPolygons();

    // Удаляем пустой черновик, если уже есть сохранённые полигоны
    const nonEmpty = polygons.filter(p => p.points && p.points.length > 0);
    if (nonEmpty.length > 0 && nonEmpty.length < polygons.length) {
      polygons = nonEmpty;
      if (!polygons.some(p => p.id === activePolyId)) {
        activePolyId = polygons[polygons.length - 1].id;
      }
      saveStoredPolygons(true);
    }

    const hud = $('poly-hud');
    if (hud) hud.hidden = true;
    closeManager(false);
    renderAll(false);
  }

  function toggleTool() {
    if (isOpen) closeTool();
    else openTool();
  }

  function init(mapInstance) {
    if (inited) return;
    map = mapInstance || WM.map;
    if (!map) return;
    inited = true;

    loadSettings();
    loadStoredPolygons();

  if (!map.getPane('wm-polygons-pane')) {
      map.createPane('wm-polygons-pane');
      map.getPane('wm-polygons-pane').style.zIndex = 390;
    }
    if (!map.getPane('wm-poly-labels-pane')) {
      map.createPane('wm-poly-labels-pane');
      map.getPane('wm-poly-labels-pane').style.zIndex = 395;
    }

    if (!map.getPane('wm-poly-hatch-pane')) {
      map.createPane('wm-poly-hatch-pane');
      map.getPane('wm-poly-hatch-pane').style.zIndex = 391;
      map.getPane('wm-poly-hatch-pane').style.pointerEvents = 'none';
    }

    canvasRenderer = L.canvas({ padding: 0.25, pane: 'wm-polygons-pane' });

    polyLayerGroup = L.layerGroup().addTo(map);
    highlightLayerGroup = L.layerGroup().addTo(map);
    activeShapeGroup = L.layerGroup().addTo(map);
    labelsLayer = L.layerGroup().addTo(map);
    activeLabelLayer = L.layerGroup().addTo(map);
    midpointsLayer = L.layerGroup().addTo(map);
    verticesLayer = L.layerGroup().addTo(map);

    ensureStyles();
    ensureDOM();
    bindUIEvents();
    installHudTouchTracker();
    installMapMultitouchPatches();



    const syncViewportLayers = () => {
      if (isZoomAnimating || map._animatingZoom) return;
      renderBackgroundPolygons(false);
      renderHighlight();
      if (isOpen) {
        renderActiveShapeOnly();
        if (isEditing) {
          renderVertices();
          renderMidpoints();
        }
      }
    };

    map.on('zoomstart', () => {
      isZoomAnimating = true;
      clearTimeout(viewDebounceTimer);
      viewDebounceTimer = 0;
    });

    map.on('zoomend', () => {
      isZoomAnimating = false;
      lastZoomEndAt = performance.now();
      clearTimeout(viewDebounceTimer);
      viewDebounceTimer = 0;
      syncViewportLayers();
    });

    bindContinuousDrawingEvents();

    map.on('moveend', () => {
      if (isZoomAnimating || map._animatingZoom) return;
      if (performance.now() - lastZoomEndAt < 30) return; // zoomend только что всё обновил
      clearTimeout(viewDebounceTimer);
      viewDebounceTimer = setTimeout(syncViewportLayers, 60);
    });

    window.addEventListener('pagehide', () => {
      if (saveTimer) saveStoredPolygons(true);
    });

    renderAll(true);
  }

  // Публичный API модуля (совместим с measure.js + расширенные методы для будущих модулей)
  WM.polygons = {
    init,
    openTool,
    openForWikimapia,
    startGeometryEdit,
    closeTool,
    toggleTool,
    openManager,
    closeManager,
    isActive: () => isOpen && isEditing && drawMode === 'clicks',
    isFreehandActive: () => isOpen && drawMode === 'freehand' && freehandArmed,
    isContinuousDrawing: () => isOpen && ((drawMode === 'freehand' && freehandArmed) || (drawMode === 'crosshair_trace' && isTracingCrosshair)),
    isToolOpen: () => isOpen,
    isManagerOpen: () => !!($('modal-poly-manager')?.classList.contains('open')),
    onMapClick,
    isHudTouch: isTouchOnHud,
    filterMapTouches: filterNonHudTouches,
    isClickable: () => !!settings.clickable,
    setClickable: (val) => {
      settings.clickable = !!val;
      saveSettings();
      if (!settings.clickable) {
        setHoverPolygon(null);
        closeCard(false);
      }
      if (isOpen) updateHudValues();
      if (WM.picker && WM.picker.refresh) WM.picker.refresh();
    },
    hitTest: hitTestPolygons,
    setHover: setHoverPolygon,
    hasHover: () => !!hoveredPolyId,
    openHovered: openHoveredPolygon,
    openCard,
    closeCard,
    isCardOpen: () => !!($('poly-card') && !$('poly-card').hidden),

    // Доступ к данным и будущей аналитике (площадь, состав леса и т.д.)
    getPolygons: () => JSON.parse(JSON.stringify(polygons)),
    getPolygon: (id) => {
      const found = polygons.find(p => p.id === id);
      return found ? JSON.parse(JSON.stringify(found)) : null;
    },
    getActivePolygon: () => {
      const a = getActivePolygon();
      return a ? JSON.parse(JSON.stringify(a)) : null;
    },
    getPolygonBounds: (id) => {
      const p = polygons.find(x => x.id === id);
      if (!p || !p.points.length) return null;
      const b = getPolygonBBox(p);
      return L.latLngBounds([b.s, b.w], [b.n, b.e]);
    },
    setAnalytics: (id, analyticsData) => {
      const p = polygons.find(x => x.id === id);
      if (!p) return false;
      p.analytics = analyticsData;
      p.updatedAt = Date.now();
      saveStoredPolygons(false);
      notifyChange('analytics-updated', id);
      return true;
    },
    updateMeta: (id, patch) => {
      const p = polygons.find(x => x.id === id);
      if (!p || !patch || typeof patch !== 'object') return false;
      if (patch.name !== undefined) p.name = String(patch.name).trim().slice(0, 80) || p.name;
      if (patch.category !== undefined) p.category = String(patch.category);
      if (patch.minZoom !== undefined) p.minZoom = patch.minZoom == null ? null : clampNum(patch.minZoom, 3, 18, null);
      if (patch.notes !== undefined) p.notes = String(patch.notes).slice(0, MAX_NOTE_LENGTH);
      if (Array.isArray(patch.tags)) p.tags = [...patch.tags];
      if (patch.wmPlaceId !== undefined) p.wmPlaceId = patch.wmPlaceId ? Number(patch.wmPlaceId) : null;
      p.updatedAt = Date.now();
      saveStoredPolygons(false);
      renderAll(false);
      notifyChange('meta-updated', id);
      return true;
    },
    registerAction: (action) => {
      if (!action || !action.id || typeof action.onClick !== 'function') return;
      const idx = customActions.findIndex(a => a.id === action.id);
      if (idx === -1) {
        customActions.push(action);
      } else {
        customActions[idx] = action;
      }
      if (isOpen) updateHudValues();
      if (cardPolyId && $('poly-card') && !$('poly-card').hidden) {
        renderCardExtActions();
      }
    },
    unregisterAction: (actionId) => {
      if (!actionId) return;
      const prevLen = customActions.length;
      for (let i = customActions.length - 1; i >= 0; i--) {
        if (customActions[i].id === actionId) {
          customActions.splice(i, 1);
        }
      }
      if (customActions.length !== prevLen) {
        if (isOpen) updateHudValues();
        if (cardPolyId && $('poly-card') && !$('poly-card').hidden) {
          renderCardExtActions();
        }
      }
    },

    // GeoJSON и бэкапы
    toGeoJSON,
    importFromText,
    focusPolygon,
    createNewPolygon,
    setDrawMode,
    applyTemplateShape,
    importData(arr) {
      if (!Array.isArray(arr)) return;
      polygons = arr.slice(0, MAX_POLYGONS).map((item, idx) => normalizePolygonRecord(item, idx)).filter(Boolean);
      activePolyId = polygons.length ? polygons[0].id : null;

      saveStoredPolygons(true);
      renderAll(false);
      notifyChange('imported');
    },
    clearAll() {
      Array.from(polyPhotosMem.keys()).forEach(id => deleteAllPhotosForPoly(id));
      polygons = [];
      activePolyId = null;
      selectedInManager.clear();
      simplifiedCache.clear();
      analysis3dCache.clear();
      clearTimeout(saveTimer);
      saveTimer = 0;
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      closeCard(false); setHoverPolygon(null);
      if (isOpen) closeTool();
      else renderAll(true);
      notifyChange('cleared');
    }
  };
})();