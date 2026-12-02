// ============================================================================
// nspd-cadastre.js — Производительный модуль кадастровых данных НСПД (Росреестр)
// для настольных и мобильных устройств (Leaflet + window.WM)
//
// Точки подключения (когда будете интегрировать в проект):
//   1. Подключите скрипт после Leaflet (и после main.js / ui.js).
//   2. Вызовите: WM.cadastre.init(map);
//   3. Дополнительно:
//      - WM.cadastre.open() / close() / toggle() / isOpen()
//      - WM.cadastre.handleBack() — для интеграции с handleGlobalBackAction()
//      - WM.cadastre.inspectAt(latlng) — инспекция точки на карте
//      - WM.cadastre.search(query) — поиск по кадастровому номеру или адресу
// ============================================================================
(function () {
  'use strict';

  const WM = (window.WM = window.WM || {});
  const STORAGE_KEY = 'wm_cadastre_v1';
  const NSPD_ORIGIN = 'https://nspd.gov.ru';
  const NSPD_REFERER = 'https://nspd.gov.ru/map?thematic=PKK&theme_id=1';

  const isMobile = !!(window.L && L.Browser && L.Browser.mobile) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  // ==========================================================================
  // 1. КАТАЛОГ СЛОЁВ НСПД (WMS v3, WMTS v2, ЕЭКО CGK)
  // ==========================================================================
  const CATEGORIES = [
    { id: 'plots',    title: '🏡 Земельные участки',          order: 1,  defaultOpen: true },
    { id: 'oks',      title: '🏢 Объекты кап. строительства', order: 2,  defaultOpen: true },
    { id: 'division', title: '📐 Кадастровое деление',        order: 3,  defaultOpen: true },
    { id: 'zouit',    title: '⚠️ ЗОУИТ (ограничения)',        order: 4,  defaultOpen: false },
    { id: 'zoning',   title: '📋 Зонирование и красные линии',order: 5,  defaultOpen: false },
    { id: 'nature',   title: '🌲 Природные территории',       order: 6,  defaultOpen: false },
    { id: 'admin',    title: '🏛️ Административные границы',   order: 7,  defaultOpen: false },
    { id: 'complex',  title: '🏭 Комплексы объектов',         order: 8,  defaultOpen: false },
    { id: 'socio',    title: '📈 Зоны соц.-эконом. развития', order: 9,  defaultOpen: false },
    { id: 'heritage', title: '🏺 Объекты культ. наследия',    order: 10, defaultOpen: false },
    { id: 'heatmap',  title: '💰 Тепловые карты стоимости',   order: 11, defaultOpen: false },
    { id: 'other',    title: '📌 Иные территории',            order: 12, defaultOpen: false }
  ];

  // role: 'fill' | 'line' | 'label' — определяет панель отрисовки (заливки снизу, линии выше, подписи сверху)
  const OVERLAY_CATALOG = [
    // --- Единицы кадастрового деления ---
    { id: '36945',  cat: 'division', role: 'line',  minZoom: 3,  tileSize: 256, queryable: true,  name: 'Кадастровые округа' },
    { id: '36070',  cat: 'division', role: 'line',  minZoom: 6,  tileSize: 256, queryable: true,  name: 'Кадастровые районы' },
    { id: '36071',  cat: 'division', role: 'line',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Кадастровые кварталы' },

    // --- Административные границы ---
    { id: '37313',  cat: 'admin',    role: 'line',  minZoom: 3,  tileSize: 256, queryable: false, name: 'Государственная граница РФ' },
    { id: '37314',  cat: 'admin',    role: 'line',  minZoom: 3,  tileSize: 256, queryable: false, name: 'Субъекты РФ (линии)' },
    { id: '37315',  cat: 'admin',    role: 'fill',  minZoom: 3,  tileSize: 256, queryable: true,  name: 'Субъекты РФ (полигоны)' },
    { id: '36278',  cat: 'admin',    role: 'fill',  minZoom: 6,  tileSize: 256, queryable: true,  name: 'Муниципальные образования (полигоны)' },
    { id: '36279',  cat: 'admin',    role: 'line',  minZoom: 6,  tileSize: 256, queryable: false, name: 'Муниципальные образования (линии)' },
    { id: '36281',  cat: 'admin',    role: 'fill',  minZoom: 9,  tileSize: 256, queryable: true,  name: 'Населённые пункты (полигоны)' },
    { id: '37316',  cat: 'admin',    role: 'line',  minZoom: 9,  tileSize: 256, queryable: false, name: 'Населённые пункты (линии)' },

    // --- Земельные участки ---
    { id: '36048',  cat: 'plots',    role: 'line',  minZoom: 13, tileSize: 256, queryable: true,  name: 'Земельные участки из ЕГРН' },
    { id: '855413', cat: 'plots',    role: 'label', minZoom: 15, tileSize: 256, queryable: false, name: 'Земельные участки из ЕГРН (подписи)' },
    { id: '37294',  cat: 'plots',    role: 'line',  minZoom: 12, tileSize: 256, queryable: true,  name: 'ЗУ, образуемые по схеме расположения' },
    { id: '37299',  cat: 'plots',    role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'ЗУ, выставленные на аукцион' },
    { id: '37298',  cat: 'plots',    role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'ЗУ, свободные от прав третьих лиц' },
    { id: '849453', cat: 'plots',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Земля для туризма (ПКК)' },
    { id: '849407', cat: 'plots',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Земля для стройки (ПКК)' },
    { id: '37599',  cat: 'plots',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Земля для фермера (Сервисы)' },
    { id: '37601',  cat: 'plots',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Земля для туризма (Сервисы)' },
    { id: '37600',  cat: 'plots',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Земля для стройки (Сервисы)' },
    { id: '36472',  cat: 'plots',    role: 'line',  minZoom: 12, tileSize: 256, queryable: true,  name: 'ЗУ по проекту межевания (линейный)' },
    { id: '36473',  cat: 'plots',    role: 'fill',  minZoom: 12, tileSize: 256, queryable: true,  name: 'ЗУ по проекту межевания (полигональный)' },

    // --- Объекты капитального строительства ---
    { id: '36049',  cat: 'oks',      role: 'line',  minZoom: 14, tileSize: 256, queryable: true,  name: 'Здания' },
    { id: '36326',  cat: 'oks',      role: 'label', minZoom: 15, tileSize: 256, queryable: false, name: 'Здания (подписи)' },
    { id: '36328',  cat: 'oks',      role: 'line',  minZoom: 13, tileSize: 256, queryable: true,  name: 'Сооружения' },
    { id: '36329',  cat: 'oks',      role: 'line',  minZoom: 13, tileSize: 256, queryable: true,  name: 'Объекты незавершённого строительства' },

    // --- Комплексы объектов ---
    { id: '37433',  cat: 'complex',  role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Единые недвижимые комплексы' },
    { id: '37434',  cat: 'complex',  role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Предприятие как имущественный комплекс' },

    // --- ЗОУИТ ---
    { id: '37577',  cat: 'zouit',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'ЗОУИТ объектов культурного наследия' },
    { id: '37578',  cat: 'zouit',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'ЗОУИТ энергетики, связи, транспорта' },
    { id: '37580',  cat: 'zouit',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'ЗОУИТ природных территорий' },
    { id: '37579',  cat: 'zouit',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'ЗОУИТ охраняемых объектов и безопасности' },
    { id: '37581',  cat: 'zouit',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Иные ЗОУИТ' },

    // --- Зонирование и планирование территории ---
    { id: '36315',  cat: 'zoning',   role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Территориальные зоны' },
    { id: '37293',  cat: 'zoning',   role: 'line',  minZoom: 13, tileSize: 256, queryable: true,  name: 'Красные линии' },

    // --- Природные территории ---
    { id: '36317',  cat: 'nature',   role: 'fill',  minZoom: 7,  tileSize: 256, queryable: true,  name: 'Особо охраняемые природные территории' },
    { id: '36311',  cat: 'nature',   role: 'fill',  minZoom: 7,  tileSize: 256, queryable: true,  name: 'Охотничьи угодья' },
    { id: '36314',  cat: 'nature',   role: 'fill',  minZoom: 8,  tileSize: 256, queryable: true,  name: 'Лесничества' },
    { id: '843763', cat: 'nature',   role: 'line',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Граница лесопарка' },
    { id: '36470',  cat: 'nature',   role: 'line',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Береговые линии (линейный)' },
    { id: '36469',  cat: 'nature',   role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Береговые линии (полигональный)' },

    // --- Зоны социального и экономического развития ---
    { id: '36303',  cat: 'socio',    role: 'fill',  minZoom: 7,  tileSize: 256, queryable: true,  name: 'Особые экономические зоны' },
    { id: '36312',  cat: 'socio',    role: 'fill',  minZoom: 7,  tileSize: 256, queryable: true,  name: 'Территории опережающего развития' },
    { id: '36471',  cat: 'socio',    role: 'fill',  minZoom: 7,  tileSize: 256, queryable: true,  name: 'Игорные зоны' },

    // --- Территории объектов культурного наследия ---
    { id: '36316',  cat: 'heritage', role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Территории объектов культурного наследия' },

    // --- Иные территории ---
    { id: '37430',  cat: 'other',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Территории комплексных кадастровых работ' },
    { id: '37295',  cat: 'other',    role: 'line',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Граница Усольехимпром' },
    { id: '37296',  cat: 'other',    role: 'fill',  minZoom: 10, tileSize: 256, queryable: true,  name: 'Негативные процессы' },
    { id: '849601', cat: 'other',    role: 'fill',  minZoom: 9,  tileSize: 512, queryable: true,  name: 'Объекты туристского интереса' },

    // --- Тепловые карты ---
    { id: '37236',  cat: 'heatmap',  role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Кадастровая стоимость объекта' },
    { id: '37758',  cat: 'heatmap',  role: 'fill',  minZoom: 11, tileSize: 256, queryable: true,  name: 'Удельный показатель кадастровой стоимости' }
  ];

  // Картосновы НСПД (asLayer=0)
  const BASEMAP_CATALOG = [
    {
      id: '235',
      type: 'wmts',
      name: 'Цифровая объектовая схема (ЦОС)',
      url: NSPD_ORIGIN + '/api/aeggis/v2/235/wmts/{z}/{x}/{y}.png',
      maxNativeZoom: 18
    },
    {
      id: '38',
      type: 'cgk',
      name: 'ЕЭКО (единая эл. картоснова)',
      url: NSPD_ORIGIN + '/cgk/map/38/tms/{z}/{x}/{y}.png',
      maxNativeZoom: 18
    },
    {
      id: '39',
      type: 'cgk',
      name: 'ЕЭКО (ортофото)',
      url: NSPD_ORIGIN + '/cgk/map/39/tms/{z}/{x}/{y}.png',
      maxNativeZoom: 18
    },
    {
      id: '36345',
      type: 'wmts',
      name: 'Ортофотопланы 1:10 000',
      url: NSPD_ORIGIN + '/api/aeggis/v2/36345/wmts/{z}/{x}/{y}.png',
      maxNativeZoom: 19
    },
    {
      id: '36344',
      type: 'wmts',
      name: 'Ортофотопланы 1:2 000',
      url: NSPD_ORIGIN + '/api/aeggis/v2/36344/wmts/{z}/{x}/{y}.png',
      maxNativeZoom: 20
    }
  ];

  const PRESETS = [
    {
      id: 'plots_oks',
      icon: '🏡',
      label: 'Участки и дома',
      layers: ['36071', '36048', '855413', '36049', '36326']
    },
    {
      id: 'survey_build',
      icon: '📐',
      label: 'Межевание и стройка',
      layers: ['36048', '37294', '37299', '37298', '37293']
    },
    {
      id: 'zouit_zones',
      icon: '⚠️',
      label: 'ЗОУИТ и зоны',
      layers: ['36048', '37577', '37578', '37580', '37579', '37581', '36315']
    },
    {
      id: 'forest_water',
      icon: '🌲',
      label: 'Лес и берега',
      layers: ['36317', '36314', '843763', '36470', '36469', '36311']
    },
    {
      id: 'cost_map',
      icon: '💰',
      label: 'Стоимость земли',
      layers: ['36048', '37236', '37758']
    }
  ];

  // Словарь полей НСПД для человекочитаемой карточки объекта
  const OPTION_LABELS = {
    cad_num: 'Кадастровый номер',
    cad_number: 'Кадастровый номер',
    cadastralNumber: 'Кадастровый номер',
    quarter_cad_number: 'Кадастровый квартал',
    readable_address: 'Адрес',
    address: 'Адрес',
    specified_area: 'Уточнённая площадь',
    declared_area: 'Декларированная площадь',
    land_record_area: 'Площадь',
    land_record_area_verified: 'Уточнённая площадь',
    land_record_area_declaration: 'Декларированная площадь',
    build_record_area: 'Площадь объекта',
    area: 'Площадь',
    params_extension: 'Протяжённость',
    params_area: 'Площадь застройки',
    land_record_category_type: 'Категория земель',
    land_record_subtype: 'Вид земельного участка',
    land_record_type: 'Тип объекта',
    build_record_type_value: 'Тип объекта',
    purpose: 'Назначение',
    permitted_use_established_by_document: 'ВРИ (по документу)',
    permitted_use_name: 'Разрешённое использование',
    cost_value: 'Кадастровая стоимость',
    cost_index: 'УПКС (за 1 м²)',
    cost_determination_date: 'Дата определения стоимости',
    cost_application_date: 'Дата применения стоимости',
    cost_registration_date: 'Дата внесения стоимости',
    ownership_type: 'Форма собственности',
    right_type: 'Вид права',
    status: 'Статус',
    common_data_status: 'Статус записи',
    land_record_reg_date: 'Дата постановки на учёт',
    build_record_registration_date: 'Дата постановки на учёт',
    registration_date: 'Дата постановки на учёт',
    floors: 'Этажность',
    underground_floors: 'Подземных этажей',
    materials: 'Материал наружных стен',
    year_built: 'Год завершения строительства',
    year_used: 'Год ввода в эксплуатацию',
    name_by_doc: 'Наименование по документу',
    type_zone: 'Вид зоны / территории',
    content_restrict_encumbrances: 'Содержание ограничений',
    zone_number: 'Реестровый номер зоны',
    reg_num_border: 'Реестровый номер границы',
    decision_date: 'Дата решения об установлении',
    decision_authority: 'Орган власти'
  };

  const OVERLAY_BY_ID = new Map(OVERLAY_CATALOG.map(x => [x.id, x]));
  const BASEMAP_BY_ID = new Map(BASEMAP_CATALOG.map(x => [x.id, x]));

  // ==========================================================================
  // 2. СОСТОЯНИЕ И НАСТРОЙКИ
  // ==========================================================================
  const DEFAULT_STATE = {
    activeOverlays: [],
    activeBasemap: null,
    overlayOpacity: 0.9,
    basemapOpacity: 1.0,
    contrast: 105,
    crispEdges: true,
    enforceMinZoom: true,
    saveTraffic: isMobile,
    transportMode: 'proxy',
    proxyTemplate: 'https://functions.yandexcloud.net/d4e8q0lca1vlcb5n35hs?action=nspd&url={url}',
    referrerPolicy: 'no-referrer',
    randomMode: 'off',
    inspectMode: 'off',
    showMapControl: false,   // По умолчанию кнопка 🏛️ на карте скрыта
    showQuickBar: false,     // По умолчанию мини-панель скрыта
    favorites: [],
    recentQueries: []
  };

  let state = { ...DEFAULT_STATE };
  let map = null;
  let initialized = false;
  let moduleEnabled = true;

  let uiControl = null;
  let panelEl = null;
  let quickBarEl = null;
  let isPanelOpen = false;
  let activeTab = 'layers'; // 'layers' | 'search' | 'info' | 'settings'
  let layerFilterText = '';
  let onlyActiveFilter = false;
  let sessionRand = String(Math.random()).slice(2, 10);

  // Живые слои Leaflet
  const activeOverlayLayers = new Map(); // id -> L.TileLayer
  let activeBasemapLayer = null;
  let highlightGroup = null;
  let inspectMarker = null;

  // Учёт здоровья слоёв и запросов
  const layerHealth = new Map(); // id -> { ok, err, lastErrCode }
  let inspectAbortCtl = null;
  let searchAbortCtl = null;
  let lastInspectResult = null;
  let lastSearchResults = [];
  let isInspecting = false;
  let isSearching = false;
  let selectedSearchThematic = '1';
  let zoomDebounceTimer = 0;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state = {
          ...DEFAULT_STATE,
          ...parsed,
          activeOverlays: Array.isArray(parsed.activeOverlays) ? parsed.activeOverlays : [],
          favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
          recentQueries: Array.isArray(parsed.recentQueries) ? parsed.recentQueries : []
        };
        if (!state.proxyTemplate) {
          state.transportMode = DEFAULT_STATE.transportMode;
          state.proxyTemplate = DEFAULT_STATE.proxyTemplate;
        }
      }
    } catch (e) {
      state = { ...DEFAULT_STATE };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  function notifyChange() {
    try {
      window.dispatchEvent(new CustomEvent('wm:cadastre-change'));
    } catch (e) {}
  }

  // ==========================================================================
  // 3. ХЕЛПЕРЫ, ТРАНСПОРТ, ГЕОМЕТРИЯ И ФОРМАТИРОВАНИЕ
  // ==========================================================================
  function escapeHtml(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  function toast(msg, ms = 2400) {
    if (WM.ui && typeof WM.ui.showToast === 'function') {
      WM.ui.showToast(msg, ms);
      return;
    }
    let el = document.getElementById('wm-nspd-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wm-nspd-toast';
      el.className = 'wm-nspd-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, ms);
  }

  async function copyText(text, label = 'Скопировано') {
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast(`📋 ${label}: ${text}`);
    } catch (e) {
      toast(`${label}: ${text}`);
    }
  }

  function getRandomValue() {
    if (state.randomMode === 'always') return Math.random().toFixed(12);
    if (state.randomMode === 'session') return sessionRand;
    return '';
  }

  function buildTransportUrl(rawUrl) {
    if (state.transportMode !== 'proxy' || !state.proxyTemplate) {
      return rawUrl;
    }
    const tpl = state.proxyTemplate.trim();
    if (!tpl) return rawUrl;

    const pathPart = rawUrl.startsWith(NSPD_ORIGIN)
      ? rawUrl.slice(NSPD_ORIGIN.length)
      : rawUrl;

    if (tpl.includes('{url}')) {
      return tpl.replace(/\{url\}/g, encodeURIComponent(rawUrl));
    }
    if (tpl.includes('{raw}')) {
      return tpl.replace(/\{raw\}/g, rawUrl);
    }
    if (tpl.includes('{path}')) {
      return tpl.replace(/\{path\}/g, pathPart);
    }
    // Автораспознавание префикса: "?url=" или обратный прокси "https://my-proxy.ru"
    if (/[=?&]$/.test(tpl)) {
      return tpl + encodeURIComponent(rawUrl);
    }
    const base = tpl.replace(/\/+$/, '');
    return base + (pathPart.startsWith('/') ? pathPart : '/' + pathPart);
  }

  async function fetchNspdJson(rawUrl, signal) {
    const url = buildTransportUrl(rawUrl);
    const opts = {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json, text/plain, */*' }
    };
    if (state.referrerPolicy) {
      opts.referrerPolicy = state.referrerPolicy;
    }
    const res = await fetch(url, opts);
    if (res.status === 204) return null;
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const text = await res.text();
    if (!text || !text.trim()) return null;
    try {
      let json = JSON.parse(text);
      if (json && typeof json.contents === 'string') {
        json = JSON.parse(json.contents);
      }
      return json;
    } catch (e) {
      throw new Error('Сервер вернул некорректный JSON');
    }
  }

  // Конвертация координат EPSG:3857 -> LatLng (с автоопределением WGS84)
  function nspdCoordToLatLng(coord) {
    if (!Array.isArray(coord) || coord.length < 2) return null;
    const x = Number(coord[0]);
    const y = Number(coord[1]);
    if (!isFinite(x) || !isFinite(y)) return null;
    if (Math.abs(x) <= 180 && Math.abs(y) <= 90) {
      return L.latLng(y, x);
    }
    return L.CRS.EPSG3857.unproject(L.point(x, y));
  }

  // Геодезическая площадь кольца в м² (сферический избыток)
  function ringAreaMeters(latLngs) {
    if (!Array.isArray(latLngs) || latLngs.length < 3) return 0;
    const R = 6378137;
    const rad = Math.PI / 180;
    let area = 0;
    const n = latLngs.length;
    for (let i = 0; i < n; i++) {
      const p1 = latLngs[i];
      const p2 = latLngs[(i + 1) % n];
      area += (p2.lng - p1.lng) * rad * (2 + Math.sin(p1.lat * rad) + Math.sin(p2.lat * rad));
    }
    return Math.abs((area * R * R) / 2);
  }

  function formatArea(sqMeters) {
    if (!isFinite(sqMeters) || sqMeters <= 0) return '—';
    if (sqMeters < 10000) return `${Math.round(sqMeters).toLocaleString('ru-RU')} м² (${(sqMeters / 100).toFixed(2)} сот.)`;
    const ha = sqMeters / 10000;
    if (ha < 100) return `${ha.toFixed(2)} га (${Math.round(sqMeters).toLocaleString('ru-RU')} м²)`;
    return `${(sqMeters / 1e6).toFixed(2)} км²`;
  }

  function formatMoney(val) {
    const n = Number(val);
    if (!isFinite(n) || n <= 0) return String(val || '—');
    return n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
  }

  function formatDateValue(val) {
    if (!val) return '';
    const s = String(val).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}.${m[2]}.${m[1]}`;
    return s;
  }

  // ==========================================================================
  // 4. КАСТОМНЫЕ КЛАССЫ ТАЙЛОВ LEAFLET (WMS v3 + WMTS/CGK)
  // ==========================================================================
  function createPanes(m) {
    const defs = [
      ['wm-nspd-basemap-pane', 205, 'auto'],
      ['wm-nspd-fill-pane',    352, 'none'],
      ['wm-nspd-line-pane',    356, 'none'],
      ['wm-nspd-label-pane',   362, 'none'],
      ['wm-nspd-hl-pane',      465, 'auto']
    ];
    defs.forEach(([name, z, pe]) => {
      if (!m.getPane(name)) {
        const p = m.createPane(name);
        p.style.zIndex = String(z);
        p.style.pointerEvents = pe;
      }
    });
  }

  function applyVisualCSSVars() {
    const root = document.documentElement;
    root.style.setProperty('--wm-nspd-overlay-opacity', String(state.overlayOpacity));
    root.style.setProperty('--wm-nspd-basemap-opacity', String(state.basemapOpacity));
    root.style.setProperty('--wm-nspd-contrast', `${state.contrast}%`);
    root.style.setProperty('--wm-nspd-rendering', state.crispEdges ? 'crisp-edges' : 'auto');
  }

  const NspdWmsLayer = L.TileLayer.WMS.extend({
    initialize(meta, options) {
      this._nspdMeta = meta;
      const paneMap = {
        fill: 'wm-nspd-fill-pane',
        line: 'wm-nspd-line-pane',
        label: 'wm-nspd-label-pane'
      };
      L.TileLayer.WMS.prototype.initialize.call(this, `${NSPD_ORIGIN}/api/aeggis/v3/${meta.id}/wms`, {
        pane: paneMap[meta.role] || 'wm-nspd-line-pane',
        layers: meta.id,
        format: 'image/png',
        transparent: true,
        version: '1.3.0',
        tileSize: meta.tileSize || 256,
        minZoom: state.enforceMinZoom ? meta.minZoom : 3,
        maxZoom: 20,
        keepBuffer: isMobile ? 1 : 2,
        updateWhenIdle: !!state.saveTraffic,
        updateWhenZooming: false,
        updateInterval: isMobile ? 160 : 80,
        className: `wm-nspd-tile wm-nspd-overlay-tile role-${meta.role}`,
        wmOverlap: false,
        ...options
      });
    },

    getTileUrl(coords) {
      const tileBounds = this._tileCoordsToNwSe(coords);
      const nw = this._crs.project(tileBounds[0]);
      const se = this._crs.project(tileBounds[1]);
      const minx = Math.min(nw.x, se.x);
      const miny = Math.min(nw.y, se.y);
      const maxx = Math.max(nw.x, se.x);
      const maxy = Math.max(nw.y, se.y);
      const size = this.getTileSize();
      const id = this._nspdMeta.id;
      const bustKey = this._tileCoordsToKey ? this._tileCoordsToKey(coords) : `${coords.x}:${coords.y}:${coords.z}`;
      const rnd = (this._retryBust && this._retryBust.get(bustKey)) || getRandomValue();

      const raw =
        `${NSPD_ORIGIN}/api/aeggis/v3/${id}/wms` +
        `?REQUEST=GetMap&SERVICE=WMS&VERSION=1.3.0` +
        `&FORMAT=image%2Fpng&STYLES=&TRANSPARENT=true` +
        `&LAYERS=${id}&RANDOM=${rnd}` +
        `&WIDTH=${size.x}&HEIGHT=${size.y}` +
        `&CRS=EPSG%3A3857&BBOX=${minx},${miny},${maxx},${maxy}`;

      return buildTransportUrl(raw);
    },

    createTile(coords, done) {
      const tile = L.TileLayer.WMS.prototype.createTile.call(this, coords, done);
      if (state.referrerPolicy) {
        tile.referrerPolicy = state.referrerPolicy;
      }
      const id = this._nspdMeta.id;
      const bustKey = this._tileCoordsToKey ? this._tileCoordsToKey(coords) : `${coords.x}:${coords.y}:${coords.z}`;
      const onLoad = () => {
        if ((tile.getAttribute('src') || '').startsWith('data:')) return;
        if (this._retryBust) this._retryBust.delete(bustKey);
        const h = layerHealth.get(id) || { ok: 0, err: 0 };
        h.ok++;
        layerHealth.set(id, h);
        scheduleStatusRefresh();
      };
      const onErr = () => {
        if ((tile.getAttribute('src') || '').startsWith('data:')) return;
        const h = layerHealth.get(id) || { ok: 0, err: 0 };
        h.err++;
        layerHealth.set(id, h);
        scheduleStatusRefresh();
      };
      tile.addEventListener('load', onLoad, { once: true });
      tile.addEventListener('error', onErr, { once: true });
      return tile;
    }
  });

  const NspdBasemapLayer = L.TileLayer.extend({
    initialize(meta, options) {
      this._nspdMeta = meta;
      L.TileLayer.prototype.initialize.call(this, meta.url, {
        pane: 'wm-nspd-basemap-pane',
        minZoom: 3,
        maxNativeZoom: meta.maxNativeZoom || 18,
        maxZoom: 20,
        keepBuffer: isMobile ? 1 : 2,
        updateWhenIdle: !!state.saveTraffic,
        updateWhenZooming: false,
        updateInterval: isMobile ? 150 : 80,
        className: 'wm-nspd-tile wm-nspd-basemap-tile',
        wmOverlap: false,
        attribution: '© НСПД Росреестр',
        ...options
      });
    },

    getTileUrl(coords) {
      const z = this._getZoomForUrl();
      const raw = this._nspdMeta.url
        .replace('{z}', z)
        .replace('{x}', coords.x)
        .replace('{y}', coords.y);
      return buildTransportUrl(raw);
    },

    createTile(coords, done) {
      const tile = L.TileLayer.prototype.createTile.call(this, coords, done);
      if (state.referrerPolicy) {
        tile.referrerPolicy = state.referrerPolicy;
      }
      return tile;
    }
  });

  // ==========================================================================
  // 5. УПРАВЛЕНИЕ СЛОЯМИ
  // ==========================================================================
  function syncOverlayLayers() {
    if (!map) return;
    const wanted = moduleEnabled ? new Set(state.activeOverlays) : new Set();

    for (const [id, layer] of activeOverlayLayers) {
      if (!wanted.has(id)) {
        if (map.hasLayer(layer)) map.removeLayer(layer);
        activeOverlayLayers.delete(id);
      }
    }

    for (const id of wanted) {
      const meta = OVERLAY_BY_ID.get(id);
      if (!meta) continue;
      if (!activeOverlayLayers.has(id)) {
        const layer = new NspdWmsLayer(meta);
        activeOverlayLayers.set(id, layer);
        layer.addTo(map);
      }
    }
    updateQuickBarUI();
  }

  function syncBasemapLayer() {
    if (!map) return;
    const targetId = moduleEnabled ? state.activeBasemap : null;
    if (activeBasemapLayer && activeBasemapLayer._nspdMeta.id !== targetId) {
      if (map.hasLayer(activeBasemapLayer)) map.removeLayer(activeBasemapLayer);
      activeBasemapLayer = null;
    }
    if (targetId && !activeBasemapLayer) {
      const meta = BASEMAP_BY_ID.get(targetId);
      if (meta) {
        activeBasemapLayer = new NspdBasemapLayer(meta);
        activeBasemapLayer.addTo(map);
      }
    }
  }

  function syncControlVisibility() {
    if (!map) return;
    if (moduleEnabled && state.showMapControl) {
      mountLeafletControl();
    } else if (uiControl) {
      map.removeControl(uiControl);
      uiControl = null;
    }
  }

  function setModuleEnabled(enabled) {
    moduleEnabled = !!enabled;
    if (!moduleEnabled) {
      clearHighlight();
      if (isPanelOpen) close(false);
    }
    syncControlVisibility();
    syncBasemapLayer();
    syncOverlayLayers();
    updateQuickBarUI();
    notifyChange();
  }



  function rebuildActiveLayers() {
    if (!map) return;
    for (const layer of activeOverlayLayers.values()) {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    }
    activeOverlayLayers.clear();
    if (activeBasemapLayer && map.hasLayer(activeBasemapLayer)) {
      map.removeLayer(activeBasemapLayer);
      activeBasemapLayer = null;
    }
    layerHealth.clear();
    syncBasemapLayer();
    syncOverlayLayers();
    if (isPanelOpen) renderPanelBody();
  }

  function countCurrentTiles(layer) {
    let count = 0;
    if (layer && layer._tiles) {
      for (const k in layer._tiles) {
        if (layer._tiles[k] && layer._tiles[k].current) count++;
      }
    }
    return count;
  }

  function reloadMissingTiles(options = {}) {
    if (!initialized || !map || !moduleEnabled) return 0;

    const layers = [...activeOverlayLayers.values()];
    if (activeBasemapLayer) layers.push(activeBasemapLayer);
    if (!layers.length) return 0;

    const zoom = map.getZoom();
    const bustVal = Math.random().toFixed(12);
    let retried = 0;
    let hadHealthReset = false;

    layers.forEach(layer => {
      if (!map.hasLayer(layer)) return;
      const minZ = layer.options.minZoom != null ? layer.options.minZoom : 0;
      const maxZ = layer.options.maxZoom != null ? layer.options.maxZoom : 22;
      if (zoom < minZ || zoom > maxZ) return;

      const id = layer._nspdMeta && layer._nspdMeta.id;
      const beforeCur = countCurrentTiles(layer);
      const badTiles = [];

      if (layer._tiles) {
        for (const k in layer._tiles) {
          const t = layer._tiles[k];
          if (!t || !t.current) continue;
          const tile = t.el;
          const loadedOk = !!(
            tile &&
            tile.classList.contains('leaflet-tile-loaded') &&
            tile.complete &&
            tile.naturalWidth > 0 &&
            !tile.classList.contains('leaflet-tile-error') &&
            !tile.classList.contains('leaflet-tile-retry')
          );
          if (!loadedOk) {
            badTiles.push({ key: k, coords: t.coords });
          }
        }
      }

      if (id && layerHealth.has(id)) {
        const h = layerHealth.get(id);
        if (h && h.err > 0 && (badTiles.length > 0 || options.force)) {
          h.err = 0;
          hadHealthReset = true;
        }
      }

      if (layer._tileZoom === undefined) {
        if (typeof layer.redraw === 'function') {
          layer.redraw();
          retried += Math.max(1, badTiles.length);
        }
        return;
      }

      if (badTiles.length > 0 && typeof layer._removeTile === 'function' && typeof layer._update === 'function') {
        if (!layer._retryBust) layer._retryBust = new Map();
        badTiles.forEach(({ key, coords }) => {
          const bustKey = layer._tileCoordsToKey ? layer._tileCoordsToKey(coords) : key;
          layer._retryBust.set(bustKey, bustVal);
          layer._removeTile(key);
        });
        layer._update();
        const afterCur = countCurrentTiles(layer);
        const newlyAdded = Math.max(0, afterCur - beforeCur);
        retried += badTiles.length + newlyAdded;
      } else if (typeof layer._update === 'function') {
        layer._update();
        const afterCur = countCurrentTiles(layer);
        const newlyAdded = Math.max(0, afterCur - beforeCur);
        retried += newlyAdded;
      } else if (badTiles.length > 0 && typeof layer.redraw === 'function') {
        layer.redraw();
        retried += badTiles.length;
      }
    });

    if (options.force && hadHealthReset) {
      updateHeaderStatus();
      if (isPanelOpen && activeTab === 'layers') renderPanelBody();
    } else if (hadHealthReset) {
      scheduleStatusRefresh();
    }

    return retried;
  }

  function setLayerEnabled(id, enabled) {
    if (!OVERLAY_BY_ID.has(id)) return;
    const idx = state.activeOverlays.indexOf(id);
    if (enabled && idx === -1) {
      state.activeOverlays.push(id);
    } else if (!enabled && idx !== -1) {
      state.activeOverlays.splice(idx, 1);
    }
    saveState();
    syncOverlayLayers();
    updateHeaderStatus();

    const meta = OVERLAY_BY_ID.get(id);
    if (enabled && map && state.enforceMinZoom && map.getZoom() < meta.minZoom) {
      toast(`🔍 Слой «${meta.name}» появится с зума ${meta.minZoom} (сейчас z${Math.round(map.getZoom())})`, 2600);
    }
    if (enabled && state.activeOverlays.length > 6) {
      toast(`⚡ Активно ${state.activeOverlays.length} слоёв — на слабых устройствах лучше ≤ 5`, 2400);
    }
  }

  function setBasemap(idOrNull) {
    state.activeBasemap = idOrNull && BASEMAP_BY_ID.has(idOrNull) ? idOrNull : null;
    saveState();
    syncBasemapLayer();
    updateHeaderStatus();
    if (isPanelOpen && activeTab === 'layers') renderPanelBody();
  }

  function applyPreset(presetId) {
    const preset = PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    state.activeOverlays = [...preset.layers];
    saveState();
    syncOverlayLayers();
    updateHeaderStatus();
    if (isPanelOpen) renderPanelBody();
    toast(`${preset.icon} Пресет: ${preset.label}`);

    // Если при включении ни один из слоёв пресета не виден на текущем зуме — мягко подсказываем
    if (map && state.enforceMinZoom) {
      const z = Math.round(map.getZoom());
      const minZ = Math.min(...preset.layers.map(id => OVERLAY_BY_ID.get(id)?.minZoom || 14));
      if (z < minZ) {
        toast(`🔍 Приблизьте карту до z${minZ} для просмотра пресета`, 2600);
      }
    }
  }

  function disableAllOverlays() {
    state.activeOverlays = [];
    saveState();
    syncOverlayLayers();
    updateHeaderStatus();
    if (isPanelOpen) renderPanelBody();
    toast('🧹 Все кадастровые слои выключены');
  }

  // ==========================================================================
  // 6. ПОДСВЕТКА ГЕОМЕТРИИ И ИНСПЕКЦИЯ (GetFeatureInfo + Geoportal Search)
  // ==========================================================================
  function clearHighlight() {
    if (highlightGroup && map) {
      highlightGroup.clearLayers();
    }
    if (inspectMarker && map) {
      map.removeLayer(inspectMarker);
      inspectMarker = null;
    }
  }

  function extractRingsLatLng(geometry) {
    const rings = [];
    if (!geometry || !geometry.coordinates) return rings;
    const t = geometry.type;
    if (t === 'Polygon') {
      const outer = (geometry.coordinates[0] || []).map(nspdCoordToLatLng).filter(Boolean);
      if (outer.length >= 3) rings.push(outer);
    } else if (t === 'MultiPolygon') {
      geometry.coordinates.forEach(poly => {
        const outer = (poly && poly[0] ? poly[0] : []).map(nspdCoordToLatLng).filter(Boolean);
        if (outer.length >= 3) rings.push(outer);
      });
    }
    return rings;
  }

  function highlightFeatureGeometry(geometry, fitMap = true) {
    if (!map || !geometry) return null;
    if (!highlightGroup) {
      highlightGroup = L.layerGroup().addTo(map);
    }
    highlightGroup.clearLayers();

    const stylePoly = {
      pane: 'wm-nspd-hl-pane',
      color: '#f97316',
      weight: 3.5,
      opacity: 0.95,
      fillColor: '#fb923c',
      fillOpacity: 0.25
    };
    const styleLine = {
      pane: 'wm-nspd-hl-pane',
      color: '#ef4444',
      weight: 4,
      opacity: 0.95
    };

    const t = geometry.type;
    let bounds = null;
    let calcArea = 0;

    if (t === 'Polygon') {
      const rings = (geometry.coordinates || []).map(r => r.map(nspdCoordToLatLng).filter(Boolean)).filter(r => r.length >= 3);
      if (rings.length) {
        const poly = L.polygon(rings, stylePoly).addTo(highlightGroup);
        bounds = poly.getBounds();
        calcArea = ringAreaMeters(rings[0]);
      }
    } else if (t === 'MultiPolygon') {
      const polys = (geometry.coordinates || []).map(p =>
        p.map(r => r.map(nspdCoordToLatLng).filter(Boolean)).filter(r => r.length >= 3)
      ).filter(p => p.length);
      if (polys.length) {
        const mp = L.polygon(polys, stylePoly).addTo(highlightGroup);
        bounds = mp.getBounds();
        polys.forEach(p => { calcArea += ringAreaMeters(p[0]); });
      }
    } else if (t === 'LineString') {
      const pts = (geometry.coordinates || []).map(nspdCoordToLatLng).filter(Boolean);
      if (pts.length >= 2) {
        const pl = L.polyline(pts, styleLine).addTo(highlightGroup);
        bounds = pl.getBounds();
      }
    } else if (t === 'MultiLineString') {
      const lines = (geometry.coordinates || []).map(l => l.map(nspdCoordToLatLng).filter(Boolean)).filter(l => l.length >= 2);
      if (lines.length) {
        const ml = L.polyline(lines, styleLine).addTo(highlightGroup);
        bounds = ml.getBounds();
      }
    } else if (t === 'Point') {
      const pt = nspdCoordToLatLng(geometry.coordinates);
      if (pt) {
        L.circleMarker(pt, {
          pane: 'wm-nspd-hl-pane',
          radius: 8,
          color: '#f97316',
          weight: 3,
          fillColor: '#fff',
          fillOpacity: 0.9
        }).addTo(highlightGroup);
        bounds = L.latLngBounds([pt, pt]);
      }
    }

    if (fitMap && bounds && bounds.isValid()) {
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      if (sw.equals(ne)) {
        map.flyTo(sw, Math.max(map.getZoom(), 17), { animate: true, duration: 0.45 });
      } else {
        map.flyToBounds(bounds.pad(0.25), { maxZoom: 18, animate: true, duration: 0.45 });
      }
    }
    return { bounds, calcArea };
  }

  function showInspectPin(latlng) {
    if (!map) return;
    if (inspectMarker) {
      inspectMarker.setLatLng(latlng);
    } else {
      inspectMarker = L.circleMarker(latlng, {
        pane: 'wm-nspd-hl-pane',
        radius: 6,
        color: '#ef4444',
        weight: 2.5,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false
      }).addTo(map);
    }
  }

  function normalizeFeatureRecord(feature, sourceLayerName = '') {
    const props = feature.properties || {};
    const opts = (props.options && typeof props.options === 'object') ? props.options : props;
    const cadNum = opts.cad_num || opts.cad_number || opts.cadastralNumber ||
      props.externalKey || props.label || '';
    const title = cadNum || props.descr || opts.name_by_doc || opts.type_zone ||
      props.categoryName || sourceLayerName || `Объект #${feature.id || ''}`;

    const rows = [];
    const seenKeys = new Set();

    const pushRow = (key, rawVal) => {
      if (rawVal == null || rawVal === '' || rawVal === 'null') return;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      let label = OPTION_LABELS[key] || key;
      let val = rawVal;

      if (key.includes('cost_value') || key === 'cost_index') {
        val = formatMoney(rawVal) + (key === 'cost_index' ? '/м²' : '');
      } else if (key.includes('area') && !isNaN(Number(rawVal))) {
        val = formatArea(Number(rawVal));
      } else if (key.includes('date')) {
        val = formatDateValue(rawVal);
      } else if (typeof rawVal === 'object') {
        val = JSON.stringify(rawVal);
      }
      rows.push({ key, label, value: String(val) });
    };

    // Сначала ключевые поля в предсказуемом порядке
    Object.keys(OPTION_LABELS).forEach(k => {
      if (opts[k] !== undefined) pushRow(k, opts[k]);
      else if (props[k] !== undefined) pushRow(k, props[k]);
    });

    // Затем прочие неслужебные поля
    Object.entries(opts).forEach(([k, v]) => {
      if (seenKeys.has(k)) return;
      if (/^(id|layer|system|geom|shape|obj|params_type)/i.test(k)) return;
      if (typeof v === 'string' || typeof v === 'number') {
        pushRow(k, v);
      }
    });

    return {
      id: feature.id || cadNum || String(Math.random()),
      cadNum,
      title,
      categoryName: props.categoryName || sourceLayerName || '',
      address: opts.readable_address || opts.address || '',
      geometry: feature.geometry || null,
      rows,
      raw: feature
    };
  }

  async function inspectAt(latlng) {
    if (!map || !latlng) return;
    const ll = L.latLng(latlng.lat, latlng.lng);

    if (inspectAbortCtl) inspectAbortCtl.abort();
    inspectAbortCtl = new AbortController();
    const signal = inspectAbortCtl.signal;

    isInspecting = true;
    lastInspectResult = { latlng: ll, items: [], error: null };
    showInspectPin(ll);

    // Открываем панель на вкладке Инфо
    activeTab = 'info';
    open();
    renderPanelBody();

    // Какие слои запрашиваем: активные queryable слои (до 5 штук), или дефолт [ЗУ, Здания, Кварталы]
    let targetIds = state.activeOverlays.filter(id => {
      const m = OVERLAY_BY_ID.get(id);
      return m && m.queryable;
    });
    if (!targetIds.length) {
      targetIds = ['36048', '36049', '36071'];
    } else if (targetIds.length > 5) {
      targetIds = targetIds.slice(0, 5);
    }

    const z = Math.max(12, Math.min(20, Math.round(map.getZoom())));
    const pt = L.CRS.EPSG3857.project(ll);
    const metersPerPx = 40075016.68557849 / (256 * Math.pow(2, z));
    const halfM = 128 * metersPerPx;
    const bbox = `${pt.x - halfM},${pt.y - halfM},${pt.x + halfM},${pt.y + halfM}`;

    try {
      const promises = targetIds.map(async (layerId) => {
        const meta = OVERLAY_BY_ID.get(layerId);
        const url =
        `${NSPD_ORIGIN}/api/aeggis/v4/${layerId}/wms` +
        `?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo` +
        `&FORMAT=image%2Fpng&STYLES=` +
        `&LAYERS=${layerId}&QUERY_LAYERS=${layerId}` +
        `&INFO_FORMAT=application%2Fjson&FEATURE_COUNT=8` +
        `&I=128&J=128&WIDTH=256&HEIGHT=256` +
        `&CRS=EPSG%3A3857&BBOX=${bbox}`;
        try {
          const data = await fetchNspdJson(url, signal);
          const features = (data && Array.isArray(data.features)) ? data.features : [];
          return features.map(f => normalizeFeatureRecord(f, meta ? meta.name : ''));
        } catch (err) {
          if (err.name === 'AbortError') throw err;
          return { _err: err, _layerName: meta ? meta.name : layerId };
        }
      });

      const results = await Promise.all(promises);
      if (signal.aborted) return;

      const items = [];
      let lastErr = null;
      const seenCad = new Set();

      results.forEach(res => {
        if (Array.isArray(res)) {
          res.forEach(item => {
            const dedupKey = item.cadNum || `${item.title}:${item.categoryName}`;
            if (!seenCad.has(dedupKey)) {
              seenCad.add(dedupKey);
              items.push(item);
            }
          });
        } else if (res && res._err) {
          lastErr = res._err;
        }
      });

      lastInspectResult = {
        latlng: ll,
        items,
        error: (!items.length && lastErr) ? (lastErr.message || 'Ошибка запроса к НСПД') : null
      };

      // Если нашли объект с геометрией — подсвечиваем первый; если геометрии нет, догрузим по КН
      if (items.length) {
        const first = items[0];
        if (first.geometry) {
          highlightFeatureGeometry(first.geometry, false);
        } else if (first.cadNum) {
          enrichFeatureByCadNum(first, signal);
        }
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      lastInspectResult = {
        latlng: ll,
        items: [],
        error: err.message || 'Не удалось получить сведения'
      };
    } finally {
      if (!signal.aborted) {
        isInspecting = false;
        if (isPanelOpen && activeTab === 'info') renderPanelBody();
      }
    }
  }

  async function enrichFeatureByCadNum(record, signal) {
    if (!record || !record.cadNum) return;
    try {
      const url = `${NSPD_ORIGIN}/api/geoportal/v2/search/geoportal?thematicSearchId=1&query=${encodeURIComponent(record.cadNum)}`;
      const data = await fetchNspdJson(url, signal);
      if (signal && signal.aborted) return;
      const feats = data && data.data && Array.isArray(data.data.features) ? data.data.features : [];
      if (feats.length) {
        const rich = normalizeFeatureRecord(feats[0], record.categoryName);
        if (rich.geometry) {
          record.geometry = rich.geometry;
          highlightFeatureGeometry(rich.geometry, false);
        }
        if (rich.rows.length > record.rows.length) {
          record.rows = rich.rows;
          record.address = rich.address || record.address;
        }
        if (isPanelOpen && activeTab === 'info') renderPanelBody();
      }
    } catch (e) {}
  }

  async function search(query, thematicId = selectedSearchThematic) {
    const q = (query || '').trim();
    if (!q) {
      lastSearchResults = [];
      if (isPanelOpen && activeTab === 'search') renderPanelBody();
      return [];
    }

    if (searchAbortCtl) searchAbortCtl.abort();
    searchAbortCtl = new AbortController();
    const signal = searchAbortCtl.signal;

    isSearching = true;
    selectedSearchThematic = String(thematicId || '1');

    // Сохраняем в историю
    state.recentQueries = [q, ...state.recentQueries.filter(x => x !== q)].slice(0, 12);
    saveState();

    if (isPanelOpen && activeTab === 'search') renderPanelBody();

    try {
      const url = `${NSPD_ORIGIN}/api/geoportal/v2/search/geoportal?thematicSearchId=${encodeURIComponent(selectedSearchThematic)}&query=${encodeURIComponent(q)}`;
      const data = await fetchNspdJson(url, signal);
      if (signal.aborted) return [];

      const rawFeats = data && data.data && Array.isArray(data.data.features) ? data.data.features : [];
      lastSearchResults = rawFeats.map(f => normalizeFeatureRecord(f));
      lastSearchResults._error = null;
      return lastSearchResults;
    } catch (err) {
      if (err.name === 'AbortError') return [];
      lastSearchResults = [];
      lastSearchResults._error = err.status === 403
        ? 'Доступ ограничен (403). Нужен РФ IP или прокси с Referer nspd.gov.ru.'
        : (err.message || 'Ошибка поиска');
      return [];
    } finally {
      if (!signal.aborted) {
        isSearching = false;
        if (isPanelOpen && activeTab === 'search') renderPanelBody();
      }
    }
  }

  // ==========================================================================
  // 7. ИНТЕРФЕЙС ПОЛЬЗОВАТЕЛЯ (ПК + СМАРТФОН)
  // ==========================================================================
  function injectStyles() {
    if (document.getElementById('wm-nspd-styles')) return;
    const st = document.createElement('style');
    st.id = 'wm-nspd-styles';
    st.textContent = `
      .wm-nspd-tile {
        image-rendering: var(--wm-nspd-rendering, crisp-edges);
      }
      .wm-nspd-overlay-tile {
        opacity: var(--wm-nspd-overlay-opacity, 0.9) !important;
        filter: contrast(var(--wm-nspd-contrast, 105%));
      }
      .wm-nspd-basemap-tile {
        opacity: var(--wm-nspd-basemap-opacity, 1) !important;
      }
      [data-theme="night-vision"] .wm-nspd-overlay-tile,
      [data-theme="night-vision"] .wm-nspd-basemap-tile {
        filter: sepia(1) hue-rotate(-50deg) saturate(3) brightness(0.65) contrast(var(--wm-nspd-contrast, 105%));
      }
      

      /* Кнопка управления на карте */
      .leaflet-top.leaflet-left .wm-nspd-leaflet-ctrl {
        margin-top: 66px;
      }
      body:has(#info-hud[hidden]) .leaflet-top.leaflet-left .wm-nspd-leaflet-ctrl {
        margin-top: 10px;
      }
      .wm-nspd-ctrl-btn {
        width: 34px;
        height: 34px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #1f2937);
        border: 1px solid var(--border, rgba(0,0,0,0.2));
        border-radius: 8px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.18);
        cursor: pointer;
        font-size: 16px;
        position: relative;
        transition: transform 0.12s ease, background 0.15s ease;
      }
      .wm-nspd-ctrl-btn:active { transform: scale(0.94); }
      .wm-nspd-ctrl-btn.has-active {
        border-color: var(--accent, #3b82f6);
        box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.28);
      }
      .wm-nspd-ctrl-badge {
        position: absolute;
        top: -5px;
        right: -5px;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: var(--accent, #3b82f6);
        color: #fff;
        font-size: 10px;
        font-weight: 800;
        line-height: 16px;
        text-align: center;
        pointer-events: none;
      }

      /* Плавающая мини-панель при включённых слоях (быстрый доступ с экрана) */
      .wm-nspd-quickbar {
        position: fixed;
        top: calc(54px + env(safe-area-inset-top, 0px));
        left: 50%;
        transform: translateX(-50%);
        z-index: 950;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        border-radius: 999px;
        background: var(--bg-primary, rgba(255,255,255,0.94));
        color: var(--text-main, #111827);
        border: 1px solid var(--border, rgba(128,128,128,0.28));
        box-shadow: 0 4px 16px rgba(0,0,0,0.18);
        font-size: 12px;
        font-weight: 600;
        max-width: calc(100vw - 110px);
      }
      .wm-nspd-quickbar[hidden] { display: none !important; }
      .wm-nspd-qb-btn {
        border: 0;
        background: var(--bg-secondary, rgba(128,128,128,0.12));
        color: var(--text-main, inherit);
        border-radius: 999px;
        padding: 4px 9px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
      }
      .wm-nspd-qb-btn.active {
        background: var(--accent, #3b82f6);
        color: #fff;
      }

      /* Оверлей и окно модуля */
      .wm-nspd-overlay {
        position: fixed;
        inset: 0;
        z-index: 2100;
        background: rgba(0, 0, 0, 0.42);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .wm-nspd-overlay[hidden] { display: none !important; }

      .wm-nspd-panel {
        width: 100%;
        max-width: 540px;
        max-height: 86vh;
        display: flex;
        flex-direction: column;
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #111827);
        border: 1px solid var(--border, rgba(128,128,128,0.25));
        border-radius: 16px;
        box-shadow: 0 18px 48px rgba(0,0,0,0.34);
        overflow: hidden;
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }

      @media (max-width: 640px) {
        .wm-nspd-overlay {
          padding: 0;
          align-items: flex-end;
        }
        .wm-nspd-panel {
          max-width: 100%;
          max-height: 88dvh;
          border-radius: 18px 18px 0 0;
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
      }

      .wm-nspd-head {
        flex-shrink: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--border, rgba(128,128,128,0.22));
        background: var(--bg-secondary, rgba(128,128,128,0.06));
      }
      .wm-nspd-title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;
      }
      .wm-nspd-title {
        font-size: 15px;
        font-weight: 800;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-nspd-health-pill {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--bg-secondary, rgba(128,128,128,0.14));
        color: var(--text-muted, #6b7280);
        white-space: nowrap;
      }
      .wm-nspd-health-pill.ok { background: rgba(22, 163, 74, 0.14); color: #16a34a; }
      .wm-nspd-health-pill.warn { background: rgba(234, 179, 8, 0.16); color: #ca8a04; }
      .wm-nspd-health-pill.err { background: rgba(239, 68, 68, 0.15); color: #ef4444; }

      .wm-nspd-close {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        border: 1px solid var(--border, rgba(128,128,128,0.28));
        background: var(--bg-primary, transparent);
        color: var(--text-main, inherit);
        font-size: 16px;
        font-weight: 700;
        cursor: pointer;
        flex-shrink: 0;
      }

      /* Вкладки */
      .wm-nspd-tabs {
        flex-shrink: 0;
        display: flex;
        gap: 4px;
        padding: 6px 10px;
        border-bottom: 1px solid var(--border, rgba(128,128,128,0.22));
        background: var(--bg-secondary, rgba(128,128,128,0.04));
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
      }
      .wm-nspd-tabs::-webkit-scrollbar { display: none; }
      .wm-nspd-tab {
        flex: 1 0 auto;
        min-height: 36px;
        padding: 6px 10px;
        border: 1px solid transparent;
        border-radius: 9px;
        background: transparent;
        color: var(--text-muted, #6b7280);
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        transition: all 0.14s ease;
      }
      .wm-nspd-tab.active {
        background: var(--bg-primary, #ffffff);
        color: var(--accent, #3b82f6);
        border-color: var(--border, rgba(128,128,128,0.25));
        box-shadow: 0 1px 4px rgba(0,0,0,0.08);
      }

      /* Тело */
      .wm-nspd-body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 12px;
        -webkit-overflow-scrolling: touch;
      }

      /* Пресеты и чипы */
      .wm-nspd-hscroll {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        padding-bottom: 6px;
        margin-bottom: 8px;
        scrollbar-width: none;
      }
      .wm-nspd-hscroll::-webkit-scrollbar { display: none; }
      .wm-nspd-chip {
        flex: 0 0 auto;
        padding: 6px 11px;
        border-radius: 999px;
        border: 1px solid var(--border, rgba(128,128,128,0.28));
        background: var(--bg-secondary, rgba(128,128,128,0.08));
        color: var(--text-main, inherit);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .wm-nspd-chip.active {
        background: var(--accent, #3b82f6);
        color: #fff;
        border-color: var(--accent, #3b82f6);
      }
      .wm-nspd-chip.danger {
        color: var(--danger, #ef4444);
        border-color: rgba(239, 68, 68, 0.35);
      }

      /* Строка фильтра */
      .wm-nspd-filter-bar {
        display: flex;
        gap: 6px;
        align-items: center;
        margin-bottom: 10px;
      }
      .wm-nspd-input-wrap {
        position: relative;
        flex: 1;
        display: flex;
        align-items: center;
      }
      .wm-nspd-input {
        width: 100%;
        min-height: 38px;
        padding: 7px 32px 7px 11px;
        border-radius: 10px;
        border: 1px solid var(--border, rgba(128,128,128,0.32));
        background: var(--bg-secondary, rgba(128,128,128,0.06));
        color: var(--text-main, inherit);
        font-size: 13.5px;
        outline: none;
        box-sizing: border-box;
      }
      .wm-nspd-input:focus {
        border-color: var(--accent, #3b82f6);
      }
      .wm-nspd-input-clear {
        position: absolute;
        right: 6px;
        width: 24px;
        height: 24px;
        border: 0;
        background: transparent;
        color: var(--text-muted, #6b7280);
        font-size: 14px;
        cursor: pointer;
      }

      /* Аккордеоны категорий */
      .wm-nspd-group {
        border: 1px solid var(--border, rgba(128,128,128,0.22));
        border-radius: 12px;
        margin-bottom: 8px;
        overflow: hidden;
        background: var(--bg-primary, transparent);
      }
      .wm-nspd-group summary {
        list-style: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        min-height: 40px;
        box-sizing: border-box;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        background: var(--bg-secondary, rgba(128,128,128,0.06));
        user-select: none;
      }
      .wm-nspd-group summary::-webkit-details-marker { display: none; }
      .wm-nspd-group-meta {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        color: var(--text-muted, #6b7280);
      }
      .wm-nspd-group-meta .has-on {
        color: var(--accent, #3b82f6);
        font-weight: 800;
      }
      .wm-nspd-group-list {
        padding: 4px 8px;
      }

      /* Строка слоя */
      .wm-nspd-layer-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        min-height: 42px;
        padding: 6px 4px;
        border-bottom: 1px solid var(--border, rgba(128,128,128,0.12));
        cursor: pointer;
      }
      .wm-nspd-layer-row:last-child { border-bottom: 0; }
      .wm-nspd-layer-left {
        display: flex;
        align-items: center;
        gap: 9px;
        min-width: 0;
        flex: 1;
      }
      .wm-nspd-layer-left input {
        width: 18px;
        height: 18px;
        flex-shrink: 0;
        accent-color: var(--accent, #3b82f6);
        cursor: pointer;
      }
      .wm-nspd-layer-name {
        font-size: 13px;
        line-height: 1.25;
        word-break: break-word;
      }
      .wm-nspd-layer-right {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      .wm-nspd-zbadge {
        font-size: 10.5px;
        font-weight: 700;
        padding: 2px 6px;
        border-radius: 6px;
        background: var(--bg-secondary, rgba(128,128,128,0.14));
        color: var(--text-muted, #6b7280);
      }
      .wm-nspd-zbadge.need-zoom {
        background: rgba(245, 158, 11, 0.16);
        color: #d97706;
        cursor: pointer;
      }

      /* Карточка объекта и результаты поиска */
      .wm-nspd-card {
        border: 1px solid var(--border, rgba(128,128,128,0.24));
        border-radius: 12px;
        padding: 11px 12px;
        margin-bottom: 10px;
        background: var(--bg-secondary, rgba(128,128,128,0.04));
      }
      .wm-nspd-card-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 8px;
        margin-bottom: 6px;
      }
      .wm-nspd-card-title {
        font-size: 14px;
        font-weight: 800;
        color: var(--accent, #2563eb);
        word-break: break-word;
      }
      .wm-nspd-card-sub {
        font-size: 11.5px;
        color: var(--text-muted, #6b7280);
        margin-bottom: 8px;
      }
      .wm-nspd-prop-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 5px;
      }
      .wm-nspd-prop-row {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        font-size: 12px;
        padding: 4px 0;
        border-bottom: 1px dashed var(--border, rgba(128,128,128,0.16));
      }
      .wm-nspd-prop-row:last-child { border-bottom: 0; }
      .wm-nspd-prop-k {
        color: var(--text-muted, #6b7280);
        flex-shrink: 0;
        max-width: 44%;
      }
      .wm-nspd-prop-v {
        text-align: right;
        font-weight: 600;
        word-break: break-word;
      }
      .wm-nspd-btn-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 9px;
      }
      .wm-nspd-btn {
        min-height: 36px;
        padding: 6px 11px;
        border-radius: 9px;
        border: 1px solid var(--border, rgba(128,128,128,0.28));
        background: var(--bg-primary, #fff);
        color: var(--text-main, inherit);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
      }
      .wm-nspd-btn.primary {
        background: var(--accent, #3b82f6);
        border-color: var(--accent, #3b82f6);
        color: #fff;
      }
      .wm-nspd-btn.danger {
        color: var(--danger, #ef4444);
        border-color: rgba(239, 68, 68, 0.35);
      }

      /* Настройки */
      .wm-nspd-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 0;
        border-bottom: 1px solid var(--border, rgba(128,128,128,0.15));
        font-size: 13px;
      }
      .wm-nspd-setting-col {
        padding: 8px 0;
        border-bottom: 1px solid var(--border, rgba(128,128,128,0.15));
        font-size: 13px;
      }
      .wm-nspd-slider-head {
        display: flex;
        justify-content: space-between;
        margin-bottom: 4px;
        font-weight: 600;
      }
      .wm-nspd-range {
        width: 100%;
        accent-color: var(--accent, #3b82f6);
      }
      .wm-nspd-select {
        width: 100%;
        min-height: 36px;
        margin-top: 5px;
        padding: 6px 9px;
        border-radius: 9px;
        border: 1px solid var(--border, rgba(128,128,128,0.3));
        background: var(--bg-secondary, rgba(128,128,128,0.06));
        color: var(--text-main, inherit);
        font-size: 13px;
      }
      .wm-nspd-hint {
        font-size: 11.5px;
        line-height: 1.4;
        color: var(--text-muted, #6b7280);
        margin-top: 4px;
      }

      /* Поиск */
      .wm-nspd-search-item {
        padding: 10px 11px;
        border: 1px solid var(--border, rgba(128,128,128,0.22));
        border-radius: 10px;
        margin-bottom: 7px;
        background: var(--bg-secondary, rgba(128,128,128,0.05));
        cursor: pointer;
      }
      .wm-nspd-search-item:active { opacity: 0.78; }

      .wm-nspd-muted {
        text-align: center;
        color: var(--text-muted, #6b7280);
        padding: 18px 10px;
        font-size: 13px;
        line-height: 1.45;
      }

      .wm-nspd-toast {
        position: fixed;
        bottom: calc(28px + env(safe-area-inset-bottom, 0px));
        left: 50%;
        transform: translateX(-50%);
        z-index: 3000;
        padding: 9px 16px;
        border-radius: 999px;
        background: rgba(17, 24, 39, 0.92);
        color: #fff;
        font-size: 13px;
        font-weight: 600;
        max-width: 90vw;
        text-align: center;
        box-shadow: 0 6px 20px rgba(0,0,0,0.3);
      }
    `;
    document.head.appendChild(st);
  }

  function createPanelDOM() {
    if (panelEl) return;

    const overlay = document.createElement('div');
    overlay.id = 'wm-nspd-overlay';
    overlay.className = 'wm-nspd-overlay';
    overlay.hidden = true;

    overlay.innerHTML = `
      <div class="wm-nspd-panel" role="dialog" aria-label="Кадастровые данные НСПД">
        <div class="wm-nspd-head">
          <div class="wm-nspd-title-wrap">
            <span class="wm-nspd-title">🏛️ Кадастр НСПД</span>
            <span id="wm-nspd-health-pill" class="wm-nspd-health-pill">Выкл</span>
          </div>
          <button type="button" id="wm-nspd-close" class="wm-nspd-close" title="Закрыть">✕</button>
        </div>
        <div class="wm-nspd-tabs" id="wm-nspd-tabs">
          <button type="button" class="wm-nspd-tab active" data-tab="layers">🗂️ Слои</button>
          <button type="button" class="wm-nspd-tab" data-tab="search">🔍 Поиск</button>
          <button type="button" class="wm-nspd-tab" data-tab="info">📋 Объект</button>
          <button type="button" class="wm-nspd-tab" data-tab="settings">⚙️ Настройки</button>
        </div>
        <div class="wm-nspd-body" id="wm-nspd-body"></div>
      </div>
    `;

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    const box = overlay.querySelector('.wm-nspd-panel');
    if (window.L && L.DomEvent) {
      L.DomEvent.disableClickPropagation(overlay);
      L.DomEvent.disableScrollPropagation(box);
    }

    overlay.querySelector('#wm-nspd-close').addEventListener('click', () => close());
    overlay.querySelectorAll('.wm-nspd-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        overlay.querySelectorAll('.wm-nspd-tab').forEach(b => b.classList.toggle('active', b === btn));
        renderPanelBody();
      });
    });

    document.body.appendChild(overlay);
    panelEl = overlay;
  }

  function createQuickBarDOM() {
    if (quickBarEl) return;
    const bar = document.createElement('div');
    bar.id = 'wm-nspd-quickbar';
    bar.className = 'wm-nspd-quickbar';
    bar.hidden = true;
    bar.innerHTML = `
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-qb-open">🏛️ НСПД (<span id="wm-nspd-qb-cnt">0</span>)</button>
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-qb-inspect" title="Узнать сведения об объекте в центре экрана">🎯 Центр</button>
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-qb-click" title="Вкл/выкл инспекцию по клику/тапу">👆 Инфо</button>
    `;
    if (window.L && L.DomEvent) {
      L.DomEvent.disableClickPropagation(bar);
    }
    bar.querySelector('#wm-nspd-qb-open').onclick = () => open();
    bar.querySelector('#wm-nspd-qb-inspect').onclick = () => {
      if (map) inspectAt(map.getCenter());
    };
    bar.querySelector('#wm-nspd-qb-click').onclick = () => {
      state.inspectMode = state.inspectMode === 'click' ? 'off' : 'click';
      saveState();
      updateQuickBarUI();
      toast(state.inspectMode === 'click' ? '👆 Клик по карте показывает инфо НСПД' : '👆 Режим клика НСПД выключен');
    };
    document.body.appendChild(bar);
    quickBarEl = bar;
  }

  function updateQuickBarUI() {
    const cnt = state.activeOverlays.length + (state.activeBasemap ? 1 : 0);
    if (quickBarEl) {
      quickBarEl.hidden = !moduleEnabled || !state.showQuickBar || cnt === 0;
      const cntEl = quickBarEl.querySelector('#wm-nspd-qb-cnt');
      if (cntEl) cntEl.textContent = String(cnt);
      const clickBtn = quickBarEl.querySelector('#wm-nspd-qb-click');
      if (clickBtn) clickBtn.classList.toggle('active', state.inspectMode === 'click' || state.inspectMode === 'both');
    }
    if (uiControl && uiControl._btn) {
      uiControl._btn.classList.toggle('has-active', cnt > 0);
      if (uiControl._badge) {
        uiControl._badge.hidden = cnt === 0;
        uiControl._badge.textContent = String(cnt);
      }
    }
  }

  let statusTimer = 0;
  function scheduleStatusRefresh() {
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      updateHeaderStatus();
    }, 350);
  }

  function updateHeaderStatus() {
    const pill = document.getElementById('wm-nspd-health-pill');
    if (!pill) return;
    const totalActive = state.activeOverlays.length + (state.activeBasemap ? 1 : 0);
    if (totalActive === 0) {
      pill.className = 'wm-nspd-health-pill';
      pill.textContent = 'Слои выкл';
      return;
    }

    let okSum = 0;
    let errSum = 0;
    state.activeOverlays.forEach(id => {
      const h = layerHealth.get(id);
      if (h) { okSum += h.ok; errSum += h.err; }
    });

    if (errSum >= 4 && okSum === 0) {
      pill.className = 'wm-nspd-health-pill err';
      pill.textContent = '🔴 Ошибка / 403';
    } else if (errSum > okSum && errSum > 2) {
      pill.className = 'wm-nspd-health-pill warn';
      pill.textContent = `⚠️ Сбои (${errSum})`;
    } else {
      const z = map ? Math.round(map.getZoom()) : 14;
      pill.className = 'wm-nspd-health-pill ok';
      pill.textContent = `🟢 Активно: ${totalActive} · z${z}`;
    }
  }

  // ==========================================================================
  // 8. ОТРИСОВКА ВКЛАДОК ПАНЕЛИ
  // ==========================================================================
  function renderPanelBody() {
    if (!panelEl) return;
    panelEl.querySelectorAll('.wm-nspd-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === activeTab);
    });
    updateHeaderStatus();

    const body = panelEl.querySelector('#wm-nspd-body');
    if (!body) return;

    if (activeTab === 'layers') renderLayersTab(body);
    else if (activeTab === 'search') renderSearchTab(body);
    else if (activeTab === 'info') renderInfoTab(body);
    else if (activeTab === 'settings') renderSettingsTab(body);
  }

  function renderLayersTab(body) {
    const curZoom = map ? Math.round(map.getZoom()) : 14;
    const activeSet = new Set(state.activeOverlays);
    const q = layerFilterText.trim().toLowerCase();

    let html = `
      <div class="wm-nspd-hscroll">
        ${PRESETS.map(p => `<button type="button" class="wm-nspd-chip" data-preset="${p.id}">${p.icon} ${escapeHtml(p.label)}</button>`).join('')}
        ${state.activeOverlays.length ? `<button type="button" class="wm-nspd-chip danger" id="wm-nspd-clear-all">✕ Выкл. все (${state.activeOverlays.length})</button>` : ''}
      </div>

      <div class="wm-nspd-filter-bar">
        <div class="wm-nspd-input-wrap">
          <input type="text" id="wm-nspd-layer-filter" class="wm-nspd-input" placeholder="🔎 Фильтр слоёв..." value="${escapeHtml(layerFilterText)}">
          ${layerFilterText ? `<button type="button" id="wm-nspd-layer-filter-clear" class="wm-nspd-input-clear">✕</button>` : ''}
        </div>
        <button type="button" id="wm-nspd-only-active-btn" class="wm-nspd-chip ${onlyActiveFilter ? 'active' : ''}">
          Активные (${state.activeOverlays.length})
        </button>
      </div>
    `;

    // Раздел картоснов (подложек)
    const filteredBases = BASEMAP_CATALOG.filter(b => !q || b.name.toLowerCase().includes(q));
    if (!onlyActiveFilter && filteredBases.length) {
      html += `
        <details class="wm-nspd-group" ${state.activeBasemap ? 'open' : ''}>
          <summary>
            <span>🗺️ Картоснова НСПД (подложка)</span>
            <span class="wm-nspd-group-meta">
              <span class="${state.activeBasemap ? 'has-on' : ''}">${state.activeBasemap ? 'вкл' : 'выкл'}</span>
              <span>▼</span>
            </span>
          </summary>
          <div class="wm-nspd-group-list">
            <label class="wm-nspd-layer-row">
              <span class="wm-nspd-layer-left">
                <input type="radio" name="wm-nspd-basemap" value="" ${!state.activeBasemap ? 'checked' : ''}>
                <span class="wm-nspd-layer-name">Не использовать подложку НСПД</span>
              </span>
            </label>
            ${filteredBases.map(b => `
              <label class="wm-nspd-layer-row">
                <span class="wm-nspd-layer-left">
                  <input type="radio" name="wm-nspd-basemap" value="${b.id}" ${state.activeBasemap === b.id ? 'checked' : ''}>
                  <span class="wm-nspd-layer-name">${escapeHtml(b.name)}</span>
                </span>
                <span class="wm-nspd-zbadge">до z${b.maxNativeZoom}</span>
              </label>
            `).join('')}
          </div>
        </details>
      `;
    }

    // Группы оверлейных слоёв
    let shownAny = false;
    CATEGORIES.forEach(cat => {
      const catLayers = OVERLAY_CATALOG.filter(l => {
        if (l.cat !== cat.id) return false;
        if (onlyActiveFilter && !activeSet.has(l.id)) return false;
        if (q && !l.name.toLowerCase().includes(q) && !l.id.includes(q)) return false;
        return true;
      });
      if (!catLayers.length) return;
      shownAny = true;

      const onCount = catLayers.filter(l => activeSet.has(l.id)).length;
      const shouldOpen = !!(q || onlyActiveFilter || onCount > 0 || cat.defaultOpen);

      html += `
        <details class="wm-nspd-group" data-cat="${cat.id}" ${shouldOpen ? 'open' : ''}>
          <summary>
            <span>${escapeHtml(cat.title)}</span>
            <span class="wm-nspd-group-meta">
              <span class="${onCount ? 'has-on' : ''}">${onCount ? `${onCount}/${catLayers.length}` : catLayers.length}</span>
              <span>▼</span>
            </span>
          </summary>
          <div class="wm-nspd-group-list">
            ${catLayers.map(l => {
              const isOn = activeSet.has(l.id);
              const needZoom = isOn && state.enforceMinZoom && curZoom < l.minZoom;
              const h = layerHealth.get(l.id);
              const hasErr = isOn && h && h.err >= 3 && h.ok === 0;
              return `
                <label class="wm-nspd-layer-row">
                  <span class="wm-nspd-layer-left">
                    <input type="checkbox" class="wm-nspd-layer-chk" data-layer-id="${l.id}" ${isOn ? 'checked' : ''}>
                    <span class="wm-nspd-layer-name">${escapeHtml(l.name)}${hasErr ? ' ⚠️' : ''}</span>
                  </span>
                  <span class="wm-nspd-layer-right">
                    <span class="wm-nspd-zbadge ${needZoom ? 'need-zoom' : ''}" ${needZoom ? `data-zoom-to="${l.minZoom}" title="Нажмите, чтобы приблизить до z${l.minZoom}"` : ''}>
                      ${needZoom ? `🔍 z${l.minZoom}+` : `z${l.minZoom}+`}
                    </span>
                  </span>
                </label>
              `;
            }).join('')}
          </div>
        </details>
      `;
    });

    if (!shownAny && (q || onlyActiveFilter)) {
      html += `<div class="wm-nspd-muted">${onlyActiveFilter ? 'Нет включённых слоёв.' : 'Подходящих слоёв не найдено.'}</div>`;
    }

    body.innerHTML = html;

    // Привязка обработчиков
    body.querySelectorAll('[data-preset]').forEach(btn => {
      btn.onclick = () => applyPreset(btn.dataset.preset);
    });
    const btnClr = body.querySelector('#wm-nspd-clear-all');
    if (btnClr) btnClr.onclick = disableAllOverlays;

    const filterInp = body.querySelector('#wm-nspd-layer-filter');
    if (filterInp) {
      filterInp.oninput = (e) => {
        layerFilterText = e.target.value;
        const caret = e.target.selectionStart;
        renderLayersTab(body);
        const nextInp = body.querySelector('#wm-nspd-layer-filter');
        if (nextInp) {
          nextInp.focus();
          try { nextInp.setSelectionRange(caret, caret); } catch (err) {}
        }
      };
    }
    const filterClr = body.querySelector('#wm-nspd-layer-filter-clear');
    if (filterClr) {
      filterClr.onclick = () => {
        layerFilterText = '';
        renderLayersTab(body);
      };
    }
    const onlyActBtn = body.querySelector('#wm-nspd-only-active-btn');
    if (onlyActBtn) {
      onlyActBtn.onclick = () => {
        onlyActiveFilter = !onlyActiveFilter;
        renderLayersTab(body);
      };
    }

    body.querySelectorAll('input[name="wm-nspd-basemap"]').forEach(r => {
      r.onchange = () => setBasemap(r.value || null);
    });
    body.querySelectorAll('.wm-nspd-layer-chk').forEach(chk => {
      chk.onchange = (e) => {
        setLayerEnabled(chk.dataset.layerId, e.target.checked);
        renderLayersTab(body);
      };
    });
    body.querySelectorAll('[data-zoom-to]').forEach(zb => {
      zb.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const z = parseInt(zb.dataset.zoomTo, 10);
        if (map && z) {
          map.setZoom(z);
          if (isMobile) close();
        }
      };
    });
  }

  function renderSearchTab(body) {
    const thematicOpts = [
      { id: '1', label: '🏡 Участки и здания (ЗУ/ОКС)' },
      { id: '2', label: '📐 Кадастровое деление' },
      { id: '4', label: '🏛️ Границы и НП' },
      { id: '5', label: '⚠️ ЗОУИТ и терр. зоны' }
    ];

    let html = `
      <div class="wm-nspd-filter-bar">
        <div class="wm-nspd-input-wrap">
          <input type="text" id="wm-nspd-search-inp" class="wm-nspd-input" placeholder="КН (77:01:0001001:12) или адрес..." value="${escapeHtml(state.recentQueries[0] || '')}">
        </div>
        <button type="button" id="wm-nspd-search-go" class="wm-nspd-btn primary">Найти</button>
      </div>

      <div class="wm-nspd-hscroll">
        ${thematicOpts.map(t => `
          <button type="button" class="wm-nspd-chip ${selectedSearchThematic === t.id ? 'active' : ''}" data-thematic="${t.id}">
            ${t.label}
          </button>
        `).join('')}
      </div>
    `;

    if (isSearching) {
      html += `<div class="wm-nspd-muted">⏳ Поиск в базе НСПД…</div>`;
    } else if (lastSearchResults._error) {
      html += `<div class="wm-nspd-muted" style="color:var(--danger,#ef4444);">⚠️ ${escapeHtml(lastSearchResults._error)}</div>`;
    } else if (lastSearchResults.length) {
      html += `<div style="font-size:11.5px; color:var(--text-muted); margin-bottom:6px;">Найдено объектов: <b>${lastSearchResults.length}</b></div>`;
      html += lastSearchResults.map((item, idx) => `
        <div class="wm-nspd-search-item" data-search-idx="${idx}">
          <div style="font-weight:800; font-size:13.5px; color:var(--accent,#2563eb);">${escapeHtml(item.title)}</div>
          ${item.categoryName ? `<div style="font-size:11px; color:var(--text-muted); margin-top:2px;">${escapeHtml(item.categoryName)}</div>` : ''}
          ${item.address ? `<div style="font-size:12px; margin-top:3px;">📍 ${escapeHtml(item.address)}</div>` : ''}
        </div>
      `).join('');
    } else if (state.recentQueries.length) {
      html += `<div style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin:6px 0;">Недавние запросы:</div>
        <div class="wm-nspd-hscroll">
          ${state.recentQueries.map(rq => `<button type="button" class="wm-nspd-chip" data-rq="${escapeHtml(rq)}">🕒 ${escapeHtml(rq)}</button>`).join('')}
        </div>`;
    } else {
      html += `<div class="wm-nspd-muted">Введите кадастровый номер (например <b>50:20:0040112:15</b>) или адрес, либо выберите точку на карте.</div>`;
    }

    if (state.favorites.length) {
      html += `<div style="font-size:12px; font-weight:800; margin:12px 0 6px;">⭐ Избранные объекты (${state.favorites.length})</div>`;
      html += state.favorites.map((fav, idx) => `
        <div class="wm-nspd-search-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div style="flex:1; min-width:0;" data-fav-idx="${idx}">
            <div style="font-weight:700; font-size:13px;">${escapeHtml(fav.title)}</div>
            ${fav.address ? `<div style="font-size:11.5px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(fav.address)}</div>` : ''}
          </div>
          <button type="button" class="wm-nspd-btn danger" data-fav-del="${idx}" title="Удалить из избранного">🗑️</button>
        </div>
      `).join('');
    }

    body.innerHTML = html;

    const inp = body.querySelector('#wm-nspd-search-inp');
    const goBtn = body.querySelector('#wm-nspd-search-go');
    const runSearch = () => search(inp ? inp.value : '', selectedSearchThematic);

    if (goBtn) goBtn.onclick = runSearch;
    if (inp) {
      inp.onkeydown = (e) => { if (e.key === 'Enter') runSearch(); };
    }

    body.querySelectorAll('[data-thematic]').forEach(btn => {
      btn.onclick = () => {
        selectedSearchThematic = btn.dataset.thematic;
        if (inp && inp.value.trim()) search(inp.value, selectedSearchThematic);
        else renderSearchTab(body);
      };
    });

    body.querySelectorAll('[data-rq]').forEach(btn => {
      btn.onclick = () => {
        if (inp) inp.value = btn.dataset.rq;
        search(btn.dataset.rq, selectedSearchThematic);
      };
    });

    body.querySelectorAll('[data-search-idx]').forEach(row => {
      row.onclick = () => {
        const item = lastSearchResults[parseInt(row.dataset.searchIdx, 10)];
        if (!item) return;
        selectRecord(item, true);
      };
    });

    body.querySelectorAll('[data-fav-idx]').forEach(row => {
      row.onclick = () => {
        const fav = state.favorites[parseInt(row.dataset.favIdx, 10)];
        if (!fav) return;
        selectRecord(fav, true);
      };
    });

    body.querySelectorAll('[data-fav-del]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.favDel, 10);
        state.favorites.splice(idx, 1);
        saveState();
        renderSearchTab(body);
      };
    });
  }

  function selectRecord(item, closeOnMobile = false) {
    lastInspectResult = {
      latlng: map ? map.getCenter() : null,
      items: [item],
      error: null
    };
    if (item.geometry) {
      const res = highlightFeatureGeometry(item.geometry, true);
      if (res && res.bounds && res.bounds.isValid()) {
        lastInspectResult.latlng = res.bounds.getCenter();
      }
    }
    activeTab = 'info';
    renderPanelBody();
    if (closeOnMobile && isMobile) {
      // На телефоне оставляем открытую вкладку Объект, но пользователь легко может свернуть её крестиком
    }
  }

  function toggleFavorite(item) {
    if (!item) return;
    const key = item.cadNum || item.title;
    const idx = state.favorites.findIndex(f => (f.cadNum || f.title) === key);
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      toast('☆ Удалено из избранного');
    } else {
      state.favorites.unshift({
        id: item.id,
        cadNum: item.cadNum,
        title: item.title,
        categoryName: item.categoryName,
        address: item.address,
        geometry: item.geometry,
        rows: item.rows
      });
      state.favorites = state.favorites.slice(0, 40);
      toast('⭐ Сохранено в избранное');
    }
    saveState();
    if (isPanelOpen && activeTab === 'info') renderPanelBody();
  }

  function renderInfoTab(body) {
    let html = `
      <div class="wm-nspd-btn-row" style="margin-top:0; margin-bottom:10px;">
        <button type="button" id="wm-nspd-btn-inspect-center" class="wm-nspd-btn primary" style="flex:1;">🎯 Проверить центр экрана</button>
        <button type="button" id="wm-nspd-btn-hl-clear" class="wm-nspd-btn" title="Убрать подсветку контура">🧹 Снять выделение</button>
      </div>
    `;

    if (isInspecting) {
      html += `<div class="wm-nspd-muted">⏳ Запрос сведений НСПД…</div>`;
    } else if (!lastInspectResult) {
      html += `<div class="wm-nspd-muted">Нажмите <b>«Проверить центр экрана»</b>, найдите участок во вкладке <b>Поиск</b> или включите <b>👆 Инфо по клику</b>.</div>`;
    } else if (lastInspectResult.error) {
      html += `<div class="wm-nspd-muted" style="color:var(--danger,#ef4444);">⚠️ ${escapeHtml(lastInspectResult.error)}</div>`;
    } else if (!lastInspectResult.items.length) {
      const c = lastInspectResult.latlng;
      const cStr = c ? `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}` : '';
      html += `<div class="wm-nspd-muted">В точке <b>${cStr}</b> объекты активных кадастровых слоёв не найдены.</div>`;
    } else {
      lastInspectResult.items.forEach((item, idx) => {
        const isFav = state.favorites.some(f => (f.cadNum || f.title) === (item.cadNum || item.title));
        const c = lastInspectResult.latlng;
        const nspdLink = c
          ? `${NSPD_ORIGIN}/map?thematic=PKK&coordinate_x=${L.CRS.EPSG3857.project(c).x.toFixed(2)}&coordinate_y=${L.CRS.EPSG3857.project(c).y.toFixed(2)}&zoom=${map ? Math.round(map.getZoom()) : 16}&theme_id=1`
          : NSPD_ORIGIN;

        html += `
          <div class="wm-nspd-card">
            <div class="wm-nspd-card-head">
              <div>
                <div class="wm-nspd-card-title">${escapeHtml(item.title)}</div>
                ${item.categoryName ? `<div class="wm-nspd-card-sub">${escapeHtml(item.categoryName)}</div>` : ''}
              </div>
              <button type="button" class="wm-nspd-btn" data-fav-item="${idx}" title="В избранное">${isFav ? '⭐' : '☆'}</button>
            </div>
            <div class="wm-nspd-prop-grid">
              ${item.rows.length
                ? item.rows.slice(0, 18).map(r => `
                    <div class="wm-nspd-prop-row">
                      <span class="wm-nspd-prop-k">${escapeHtml(r.label)}</span>
                      <span class="wm-nspd-prop-v">${escapeHtml(r.value)}</span>
                    </div>
                  `).join('')
                : `<div class="wm-nspd-muted" style="padding:8px;">Нет детальных атрибутов</div>`
              }
            </div>
            <div class="wm-nspd-btn-row">
              ${item.cadNum ? `<button type="button" class="wm-nspd-btn primary" data-copy-cad="${idx}">📋 КН</button>` : ''}
              ${item.geometry ? `<button type="button" class="wm-nspd-btn" data-fit-item="${idx}">🎯 К объекту</button>` : ''}
              ${c ? `<button type="button" class="wm-nspd-btn" data-copy-coord="${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}">📍 Коорд.</button>` : ''}
              ${(WM.markers && WM.markers.openModal && c) ? `<button type="button" class="wm-nspd-btn" data-to-marker="${idx}">📌 Метка</button>` : ''}
              <a class="wm-nspd-btn" href="${escapeHtml(nspdLink)}" target="_blank" rel="noopener noreferrer">🌐 НСПД ↗</a>
            </div>
          </div>
        `;
      });
    }

    body.innerHTML = html;

    body.querySelector('#wm-nspd-btn-inspect-center')?.addEventListener('click', () => {
      if (map) inspectAt(map.getCenter());
    });
    body.querySelector('#wm-nspd-btn-hl-clear')?.addEventListener('click', () => {
      clearHighlight();
      toast('Выделение снято');
    });

    body.querySelectorAll('[data-fav-item]').forEach(btn => {
      btn.onclick = () => toggleFavorite(lastInspectResult.items[parseInt(btn.dataset.favItem, 10)]);
    });
    body.querySelectorAll('[data-copy-cad]').forEach(btn => {
      btn.onclick = () => {
        const it = lastInspectResult.items[parseInt(btn.dataset.copyCad, 10)];
        if (it && it.cadNum) copyText(it.cadNum, 'Кадастровый номер');
      };
    });
    body.querySelectorAll('[data-fit-item]').forEach(btn => {
      btn.onclick = () => {
        const it = lastInspectResult.items[parseInt(btn.dataset.fitItem, 10)];
        if (it && it.geometry) {
          highlightFeatureGeometry(it.geometry, true);
          if (isMobile) close();
        }
      };
    });
    body.querySelectorAll('[data-copy-coord]').forEach(btn => {
      btn.onclick = () => copyText(btn.dataset.copyCoord, 'Координаты');
    });
    body.querySelectorAll('[data-to-marker]').forEach(btn => {
      btn.onclick = () => {
        const it = lastInspectResult.items[parseInt(btn.dataset.toMarker, 10)];
        const c = lastInspectResult.latlng;
        if (WM.markers && WM.markers.openModal && c) {
          close();
          WM.markers.openModal(null, { lat: c.lat, lng: c.lng });
          setTimeout(() => {
            const nameInp = document.getElementById('marker-name-input');
            const descInp = document.getElementById('marker-desc-input');
            if (nameInp && it) nameInp.value = it.title || '';
            if (descInp && it && it.address) descInp.value = it.address;
          }, 80);
        }
      };
    });
  }

  function renderSettingsTab(body) {
    body.innerHTML = `
      <div class="wm-nspd-setting-col">
        <div class="wm-nspd-slider-head">
          <span>Прозрачность кадастровых слоёв</span>
          <span id="wm-nspd-ov-op-val">${Math.round(state.overlayOpacity * 100)}%</span>
        </div>
        <input type="range" id="wm-nspd-ov-op" class="wm-nspd-slider wm-nspd-range" min="15" max="100" value="${Math.round(state.overlayOpacity * 100)}">
      </div>

      <div class="wm-nspd-setting-col">
        <div class="wm-nspd-slider-head">
          <span>Прозрачность картосновы НСПД</span>
          <span id="wm-nspd-bm-op-val">${Math.round(state.basemapOpacity * 100)}%</span>
        </div>
        <input type="range" id="wm-nspd-bm-op" class="wm-nspd-slider wm-nspd-range" min="15" max="100" value="${Math.round(state.basemapOpacity * 100)}">
      </div>

      <div class="wm-nspd-setting-col">
        <div class="wm-nspd-slider-head">
          <span>Контрастность границ и подписей</span>
          <span id="wm-nspd-contrast-val">${state.contrast}%</span>
        </div>
        <input type="range" id="wm-nspd-contrast" class="wm-nspd-slider wm-nspd-range" min="75" max="175" value="${state.contrast}">
      </div>

      <label class="wm-nspd-setting-row">
        <span>Чёткие края линий (crisp-edges)</span>
        <input type="checkbox" id="wm-nspd-crisp" ${state.crispEdges ? 'checked' : ''}>
      </label>

      <label class="wm-nspd-setting-row">
        <div>
          <div>Умный мин. зум (анти-перегрузка)</div>
          <div class="wm-nspd-hint">Не запрашивать участки на мелком масштабе (&lt; z13)</div>
        </div>
        <input type="checkbox" id="wm-nspd-minz" ${state.enforceMinZoom ? 'checked' : ''}>
      </label>

      <label class="wm-nspd-setting-row">
        <div>
          <div>Экономия трафика и батареи</div>
          <div class="wm-nspd-hint">Подгружать тайлы только после остановки сдвига карты</div>
        </div>
        <input type="checkbox" id="wm-nspd-savetraffic" ${state.saveTraffic ? 'checked' : ''}>
      </label>
      <label class="wm-nspd-setting-row">
        <div>
          <div>Кнопка «🏛️» на карте</div>
          <div class="wm-nspd-hint">Отдельная кнопка вызова в левом верхнем углу карты</div>
        </div>
        <input type="checkbox" id="wm-nspd-show-ctrl" ${state.showMapControl ? 'checked' : ''}>
      </label>

      <label class="wm-nspd-setting-row">
        <div>
          <div>Плавающая мини-панель (🎯 Центр / 👆 Инфо)</div>
          <div class="wm-nspd-hint">Появляется сверху при активных кадастровых слоях</div>
        </div>
        <input type="checkbox" id="wm-nspd-show-qb" ${state.showQuickBar ? 'checked' : ''}>
      </label>

      <div class="wm-nspd-setting-col">
        <div style="font-weight:700;">Клик по карте для сведений</div>
        <select id="wm-nspd-inspect-mode" class="wm-nspd-select">
          <option value="off" ${state.inspectMode === 'off' ? 'selected' : ''}>Выключен (только кнопка «🎯 Центр»)</option>
          <option value="click" ${state.inspectMode === 'click' ? 'selected' : ''}>Клик / тап по карте запрашивает объект НСПД</option>
        </select>
      </div>

      <div class="wm-nspd-setting-col">
        <div style="font-weight:700;">Способ подключения к nspd.gov.ru</div>
        <select id="wm-nspd-transport-mode" class="wm-nspd-select">
          <option value="direct" ${state.transportMode === 'direct' ? 'selected' : ''}>Прямое подключение (РФ / APK / WebView)</option>
          <option value="proxy" ${state.transportMode === 'proxy' ? 'selected' : ''}>Через свой прокси-сервер (обход CORS / Referer)</option>
        </select>

        <div id="wm-nspd-proxy-wrap" style="margin-top:8px;" ${state.transportMode === 'proxy' ? '' : 'hidden'}>
          <input type="text" id="wm-nspd-proxy-tpl" class="wm-nspd-input" placeholder="https://my-proxy.ru/?url={url} или https://nspd.my-proxy.ru{path}" value="${escapeHtml(state.proxyTemplate)}">
          <div class="wm-nspd-hint">
            Поддерживаются шаблоны <code>{url}</code>, <code>{raw}</code>, <code>{path}</code> или базовый адрес reverse-прокси с подстановкой заголовка <code>Referer: ${NSPD_REFERER}</code>.
          </div>
        </div>
      </div>

      <div class="wm-nspd-setting-col">
        <div style="font-weight:700;">Параметр кэша RANDOM</div>
        <select id="wm-nspd-random-mode" class="wm-nspd-select">
          <option value="off" ${state.randomMode === 'off' ? 'selected' : ''}>Выкл (максимальная скорость и кэш)</option>
          <option value="session" ${state.randomMode === 'session' ? 'selected' : ''}>На сессию (обновление при старте)</option>
          <option value="always" ${state.randomMode === 'always' ? 'selected' : ''}>Всегда случайный (без кэша браузера)</option>
        </select>
      </div>

      <div class="wm-nspd-btn-row">
        <button type="button" id="wm-nspd-btn-reload" class="wm-nspd-btn primary" style="flex:1;">🔄 Перезагрузить слои</button>
        <button type="button" id="wm-nspd-btn-reset" class="wm-nspd-btn danger">Сброс</button>
      </div>
    `;

    body.querySelector('#wm-nspd-ov-op').oninput = (e) => {
      state.overlayOpacity = parseInt(e.target.value, 10) / 100;
      body.querySelector('#wm-nspd-ov-op-val').textContent = `${e.target.value}%`;
      applyVisualCSSVars();
      saveState();
    };
    body.querySelector('#wm-nspd-bm-op').oninput = (e) => {
      state.basemapOpacity = parseInt(e.target.value, 10) / 100;
      body.querySelector('#wm-nspd-bm-op-val').textContent = `${e.target.value}%`;
      applyVisualCSSVars();
      saveState();
    };
    body.querySelector('#wm-nspd-contrast').oninput = (e) => {
      state.contrast = parseInt(e.target.value, 10);
      body.querySelector('#wm-nspd-contrast-val').textContent = `${state.contrast}%`;
      applyVisualCSSVars();
      saveState();
    };
    body.querySelector('#wm-nspd-crisp').onchange = (e) => {
      state.crispEdges = e.target.checked;
      applyVisualCSSVars();
      saveState();
    };
    body.querySelector('#wm-nspd-minz').onchange = (e) => {
      state.enforceMinZoom = e.target.checked;
      saveState();
      rebuildActiveLayers();
    };
    body.querySelector('#wm-nspd-show-ctrl').onchange = (e) => {
      state.showMapControl = e.target.checked;
      saveState();
      syncControlVisibility();
      notifyChange();
    };
    body.querySelector('#wm-nspd-show-qb').onchange = (e) => {
      state.showQuickBar = e.target.checked;
      saveState();
      updateQuickBarUI();
    };
    body.querySelector('#wm-nspd-savetraffic').onchange = (e) => {
      state.saveTraffic = e.target.checked;
      saveState();
      rebuildActiveLayers();
    };
    body.querySelector('#wm-nspd-inspect-mode').onchange = (e) => {
      state.inspectMode = e.target.value;
      saveState();
      updateQuickBarUI();
    };
    body.querySelector('#wm-nspd-transport-mode').onchange = (e) => {
      state.transportMode = e.target.value;
      body.querySelector('#wm-nspd-proxy-wrap').hidden = state.transportMode !== 'proxy';
      saveState();
      rebuildActiveLayers();
    };
    body.querySelector('#wm-nspd-proxy-tpl').onchange = (e) => {
      state.proxyTemplate = e.target.value.trim();
      saveState();
      rebuildActiveLayers();
    };
    body.querySelector('#wm-nspd-random-mode').onchange = (e) => {
      state.randomMode = e.target.value;
      saveState();
      rebuildActiveLayers();
    };
    body.querySelector('#wm-nspd-btn-reload').onclick = () => {
      sessionRand = String(Math.random()).slice(2, 10);
      rebuildActiveLayers();
      toast('🔄 Слои НСПД обновлены');
    };
    body.querySelector('#wm-nspd-btn-reset').onclick = () => {
      if (!confirm('Сбросить настройки модуля НСПД?')) return;
      state = { ...DEFAULT_STATE };
      saveState();
      applyVisualCSSVars();
      rebuildActiveLayers();
      renderPanelBody();
      toast('Настройки НСПД сброшены');
    };
  }

  // ==========================================================================
  // 9. КНОПКА LEAFLET И ОБРАБОТЧИКИ КАРТЫ
  // ==========================================================================
  function mountLeafletControl() {
    if (!map || uiControl) return;
    const CadastreControl = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const wrap = L.DomUtil.create('div', 'leaflet-bar wm-nspd-leaflet-ctrl');
        wrap.style.border = '0';
        wrap.style.background = 'transparent';
        wrap.style.boxShadow = 'none';

        const btn = L.DomUtil.create('button', 'wm-nspd-ctrl-btn', wrap);
        btn.type = 'button';
        btn.title = 'Кадастр НСПД (слои и поиск)';
        btn.innerHTML = '🏛️<span class="wm-nspd-ctrl-badge" hidden>0</span>';

        this._btn = btn;
        this._badge = btn.querySelector('.wm-nspd-ctrl-badge');

        L.DomEvent.disableClickPropagation(wrap);
        L.DomEvent.on(btn, 'click', (e) => {
          L.DomEvent.stop(e);
          toggle();
        });
        return wrap;
      }
    });
    uiControl = new CadastreControl().addTo(map);
  }

  function isOtherToolBlockingClick() {
    if (WM.measure && WM.measure.isToolOpen && WM.measure.isToolOpen()) return true;
    if (WM.polygons && WM.polygons.isToolOpen && WM.polygons.isToolOpen()) return true;
    if (WM.mapCircles && WM.mapCircles.isToolOpen && WM.mapCircles.isToolOpen()) return true;
    if (WM.quickMeasure && WM.quickMeasure.isActive && WM.quickMeasure.isActive()) return true;
    if (WM.shadowHeight && WM.shadowHeight.isActive && WM.shadowHeight.isActive()) return true;
    if (WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()) return true;
    if (WM.audibility && WM.audibility.isActive && WM.audibility.isActive()) return true;
    return false;
  }

  function isClickInspectActive() {
    return !!(moduleEnabled && (state.inspectMode === 'click' || state.inspectMode === 'both'));
  }

  function onMapClick(e) {
    if (!isClickInspectActive()) return;
    if (isOtherToolBlockingClick()) return;
    inspectAt(e.latlng);
  }

  function onMapZoomEnd() {
    clearTimeout(zoomDebounceTimer);
    zoomDebounceTimer = setTimeout(() => {
      updateHeaderStatus();
      if (isPanelOpen && activeTab === 'layers') {
        renderPanelBody();
      }
    }, 140);
  }

  // ==========================================================================
  // 10. ПУБЛИЧНОЕ API МОДУЛЯ
  // ==========================================================================
  function open() {
    createPanelDOM();
    isPanelOpen = true;
    panelEl.hidden = false;
    renderPanelBody();
    if (WM.ui && typeof WM.ui.pushHistoryState === 'function') {
      WM.ui.pushHistoryState('cadastre');
    }
  }

  function close(syncHistory = true) {
    if (!panelEl || !isPanelOpen) return;
    isPanelOpen = false;
    panelEl.hidden = true;
    if (syncHistory && WM.ui && typeof WM.ui.clearHistoryState === 'function') {
      WM.ui.clearHistoryState('cadastre');
    }
  }

  function toggle() {
    if (isPanelOpen) close();
    else open();
  }

  function handleBack() {
    if (isPanelOpen) {
      close(false);
      return true;
    }
    return false;
  }

  function init(leafletMap, options = {}) {
    if (!leafletMap) throw new Error('WM.cadastre.init: требуется экземпляр L.Map');
    if (initialized && map === leafletMap) return WM.cadastre;

    map = leafletMap;
    initialized = true;
    moduleEnabled = options.enabled !== false;

    loadState();
    injectStyles();
    createPanes(map);
    applyVisualCSSVars();
    createPanelDOM();
    createQuickBarDOM();

    syncControlVisibility();
    syncBasemapLayer();
    syncOverlayLayers();
    updateQuickBarUI();

    if (!WM.picker) {
      map.on('click', onMapClick);
    }
    map.on('zoomend', onMapZoomEnd);

    return WM.cadastre;
  }

  function destroy() {
    if (inspectAbortCtl) inspectAbortCtl.abort();
    if (searchAbortCtl) searchAbortCtl.abort();
    clearTimeout(zoomDebounceTimer);
    clearTimeout(statusTimer);

    if (map) {
      map.off('click', onMapClick);
      map.off('zoomend', onMapZoomEnd);
      for (const layer of activeOverlayLayers.values()) {
        if (map.hasLayer(layer)) map.removeLayer(layer);
      }
      if (activeBasemapLayer && map.hasLayer(activeBasemapLayer)) {
        map.removeLayer(activeBasemapLayer);
      }
      if (uiControl) {
        map.removeControl(uiControl);
        uiControl = null;
      }
    }
    clearHighlight();
    activeOverlayLayers.clear();
    activeBasemapLayer = null;
    if (panelEl) { panelEl.remove(); panelEl = null; }
    if (quickBarEl) { quickBarEl.remove(); quickBarEl = null; }
    initialized = false;
    map = null;
  }

  WM.cadastre = {
    init,
    destroy,
    open,
    close,
    toggle,
    isOpen: () => isPanelOpen,
    handleBack,

    isEnabled: () => moduleEnabled,
    setEnabled: setModuleEnabled,
    isLayerActive: (id) => state.activeOverlays.includes(String(id)),
    isClickInspectActive,
    getSettings: () => ({
      showMapControl: !!state.showMapControl,
      showQuickBar: !!state.showQuickBar,
      inspectMode: state.inspectMode
    }),
    setShowMapControl: (val) => {
      state.showMapControl = !!val;
      saveState();
      syncControlVisibility();
      notifyChange();
    },
    setActiveLayers: (ids) => {
      state.activeOverlays = (Array.isArray(ids) ? ids : []).map(String).filter(id => OVERLAY_BY_ID.has(id));
      saveState();
      syncOverlayLayers();
      updateHeaderStatus();
      notifyChange();
      if (isPanelOpen) renderPanelBody();
    },

    enableLayer: (id) => setLayerEnabled(String(id), true),
    disableLayer: (id) => setLayerEnabled(String(id), false),
    toggleLayer: (id) => {
      const sId = String(id);
      setLayerEnabled(sId, !state.activeOverlays.includes(sId));
    },

    getActiveLayers: () => [...state.activeOverlays],

    setBaseLayer: setBasemap,
    getBaseLayer: () => state.activeBasemap,

    applyPreset,
    disableAll: disableAllOverlays,
    reloadMissingTiles,

    inspectAt,
    search,
    clearHighlight,

    getCatalog: () => OVERLAY_CATALOG.map(x => ({ ...x })),
    getBaseCatalog: () => BASEMAP_CATALOG.map(x => ({ ...x })),
    getPresets: () => PRESETS.map(p => ({ ...p, layers: [...p.layers] }))
  };

  WM.nspd = WM.cadastre;
})();