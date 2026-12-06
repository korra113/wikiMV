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
    name: 'Наименование',
    description: 'Описание',
    type_zone: 'Вид зоны / территории',
    content_restrict_encumbrances: 'Содержание ограничений',
    zone_number: 'Реестровый номер зоны',
    reg_numb_border: 'Реестровый номер границы',
    reg_num_border: 'Реестровый номер границы',
    reg_num: 'Реестровый номер',
    brd_nmb: 'Номер границы',
    value: 'Вид документа / основания',
    document_name: 'Документ-основание',
    document_number: 'Номер документа',
    document_date: 'Дата документа',
    document_issuer: 'Орган, принявший документ',
    legal_acts: 'Правовые акты',
    date_cr: 'Дата внесения в реестр',
    decision_date: 'Дата решения об установлении',
    decision_authority: 'Орган власти'
  };

  // Служебные и технические поля, которые не нужно показывать в чистой карточке (доступны в сыром JSON)
  const HIDDEN_PROP_KEYS = /^(id|guid|uuid|layer|system|geom|shape|obj|params_type|subcat|subcategory|reg_code|code|orig_cad_num|record_number|externalKey|label|interaction_id)$/i;

  // Соответствие категории слоя и thematicSearchId в геопортальном поиске НСПД
  const CAT_TO_THEMATIC = {
    plots: '1',
    oks: '1',
    complex: '1',
    heatmap: '1',
    division: '2',
    admin: '4',
    zouit: '5',
    nature: '5',
    socio: '5',
    heritage: '5',
    zoning: '7'
  };

  const OVERLAY_BY_ID = new Map(OVERLAY_CATALOG.map(x => [x.id, x]));
  const BASEMAP_BY_ID = new Map(BASEMAP_CATALOG.map(x => [x.id, x]));

  // Категории НСПД для поиска пересечений (POST /api/geoportal/v1/intersects)
  const INTERSECT_CATEGORIES = [
    { id: '36368', wmsIds: ['36048'], thematicId: '1', icon: '🏡', short: 'ЗУ',           name: 'Земельные участки из ЕГРН',       group: 'main' },
    { id: '36369', wmsIds: ['36049'], thematicId: '1', icon: '🏢', short: 'Здания',       name: 'Здания (ОКС)',                    group: 'main' },
    { id: '36383', wmsIds: ['36328'], thematicId: '1', icon: '🏗️', short: 'Сооружения',   name: 'Сооружения',                      group: 'main' },
    { id: '36384', wmsIds: ['36329'], thematicId: '1', icon: '🚧', short: 'ОНС',          name: 'Объекты незавершённого стр-ва',   group: 'main' },
    { id: '36940', wmsIds: ['37577', '37578', '37579', '37580', '37581'], thematicId: '5', icon: '⚠️', short: 'ЗОУИТ', name: 'ЗОУИТ (ограничения)', group: 'main' },
    { id: '36946', wmsIds: ['36315'], thematicId: '7', icon: '📋', short: 'Терр. зоны',   name: 'Территориальные зоны',            group: 'main' },
    { id: '36381', wmsIds: ['36071'], thematicId: '2', icon: '📐', short: 'Кварталы',     name: 'Кадастровые кварталы',            group: 'main' },
    { id: '36947', wmsIds: ['36316'], thematicId: '5', icon: '🏺', short: 'ОКН',          name: 'Территории культ. наследия',      group: 'extra' },
    { id: '36945', wmsIds: ['36314'], thematicId: '5', icon: '🌲', short: 'Лесничества',  name: 'Лесничества',                     group: 'extra' },
    { id: '36942', wmsIds: ['36311'], thematicId: '5', icon: '🦌', short: 'Охотугодья',   name: 'Охотничьи угодья',                group: 'extra' },
    { id: '36992', wmsIds: ['36469'], thematicId: '5', icon: '🌊', short: 'Берега',       name: 'Береговые линии',                 group: 'extra' },
    { id: '36832', wmsIds: ['36281'], thematicId: '4', icon: '🏘️', short: 'Нас. пункты',  name: 'Населённые пункты',               group: 'extra' },
    { id: '36829', wmsIds: ['36278'], thematicId: '4', icon: '🏛️', short: 'МО',           name: 'Муниципальные образования',       group: 'extra' }
  ];
  const INTERSECT_CAT_BY_ID = new Map(INTERSECT_CATEGORIES.map(x => [x.id, x]));

  // ==========================================================================
  // 2. СОСТОЯНИЕ И НАСТРОЙКИ
  // ==========================================================================
  const DEFAULT_STATE = {
    activeOverlays: [],
    activeBasemap: null,
    overlayOpacity: 0.9,
    basemapOpacity: 1.0,
    contrast: 100,
    crispEdges: false,
    enforceMinZoom: true,
    saveTraffic: true,
    transportMode: 'proxy',
    proxyTemplate: 'https://functions.yandexcloud.net/d4e8q0lca1vlcb5n35hs?action=nspd&url={url}',
    referrerPolicy: 'no-referrer',
    randomMode: 'off',
    inspectMode: 'off',
    showMapControl: false,   // По умолчанию кнопка 🏛️ на карте скрыта
    showQuickBar: false,     // По умолчанию мини-панель скрыта
    favorites: [],
    recentQueries: [],
    intersectCategories: ['36368', '36369', '36383', '36384', '36940', '36946', '36381']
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

  // Живые слои Leaflet (единый композитный <canvas> для оверлеев + LRU-кэш Image)
  const IMG_CACHE_MAX = 220;
  const ROLE_ORDER = { fill: 0, line: 1, label: 2 };
  const compositeImgCache = new Map(); // `${layerId}:${z}:${x}:${y}` -> HTMLImageElement
  let compositeOverlayLayer = null;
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

  // Состояние инструмента пересечений по полигону
  let intersectAbortCtl = null;
  let intersectAreaLayer = null;
  let isDrawingPolygon = false;
  let drawMode = 'off'; // 'off' | 'draw' | 'edit'
  let editRings = [];   // LatLng[][]
  let polyBackupRings = null;
  let selectedVertex = null; // { ringIdx, ptIdx }
  let drawLayerGroup = null;
  let previewPolyLayer = null;
  let previewLineLayer = null;
  let drawBarEl = null;
  let intersectState = {
    rings: null,          // LatLng[][]
    sourceLabel: '',
    areaSqM: 0,
    results: [],
    error: null,
    isLoading: false,
    usedFallback: false,
    activeFilterCat: 'all',
    textFilter: '',
    showCatPicker: false
  };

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
          recentQueries: Array.isArray(parsed.recentQueries) ? parsed.recentQueries : [],
          intersectCategories: Array.isArray(parsed.intersectCategories) && parsed.intersectCategories.length
            ? parsed.intersectCategories.map(String).filter(id => INTERSECT_CAT_BY_ID.has(id))
            : [...DEFAULT_STATE.intersectCategories]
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

  async function fetchNspdJson(rawUrl, signal, fetchOptions = {}) {
    const url = buildTransportUrl(rawUrl);
    const method = (fetchOptions.method || 'GET').toUpperCase();
    const opts = {
      method,
      signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
        ...(fetchOptions.headers || {})
      }
    };
    if (fetchOptions.body !== undefined) {
      opts.body = fetchOptions.body;
    }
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

  function normalizePolygonRingsInput(input) {
    if (!input) return [];
    // GeoJSON Feature / Geometry
    if (input.type === 'Feature' && input.geometry) {
      return normalizePolygonRingsInput(input.geometry);
    }
    if (input.type === 'Polygon' || input.type === 'MultiPolygon') {
      return extractRingsLatLng(input);
    }
    if (Array.isArray(input) && input.length) {
      // LatLng[] (одно кольцо)
      if (input[0] && !Array.isArray(input[0]) && typeof input[0].lat === 'number') {
        return [input.map(p => L.latLng(p.lat, p.lng))];
      }
      // [lat, lng][]
      if (Array.isArray(input[0]) && typeof input[0][0] === 'number') {
        return [input.map(p => L.latLng(p[0], p[1]))];
      }
      // LatLng[][] (массив колец)
      if (Array.isArray(input[0])) {
        return input
          .map(r => r.map(p => Array.isArray(p) ? L.latLng(p[0], p[1]) : L.latLng(p.lat, p.lng)))
          .filter(r => r.length >= 3);
      }
    }
    return [];
  }

  function simplifyRingPoints(ring, maxPts = 90) {
    if (!Array.isArray(ring) || ring.length <= maxPts) return ring;
    const step = Math.ceil(ring.length / maxPts);
    const out = [];
    for (let i = 0; i < ring.length; i += step) out.push(ring[i]);
    return out;
  }

  function pointInRingLatLng(pt, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i].lng, yi = ring[i].lat;
      const xj = ring[j].lng, yj = ring[j].lat;
      const intersect = ((yi > pt.lat) !== (yj > pt.lat)) &&
        (pt.lng < ((xj - xi) * (pt.lat - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function buildGridPointsInRings(rings, gridSide = 4, maxPoints = 16) {
    const pts = [];
    const bounds = L.latLngBounds(rings[0]);
    rings.forEach(r => bounds.extend(r));

    const sw = bounds.getSouthWest();
    const ne = bounds.getNorthEast();
    const center = bounds.getCenter();
    if (rings.some(r => pointInRingLatLng(center, r))) pts.push(center);

    for (let iy = 0; iy < gridSide; iy++) {
      const lat = sw.lat + ((iy + 0.5) / gridSide) * (ne.lat - sw.lat);
      for (let ix = 0; ix < gridSide; ix++) {
        const lng = sw.lng + ((ix + 0.5) / gridSide) * (ne.lng - sw.lng);
        const p = L.latLng(lat, lng);
        if (rings.some(r => pointInRingLatLng(p, r))) pts.push(p);
      }
    }
    if (!pts.length) pts.push(center, rings[0][0]);
    return pts.slice(0, maxPoints);
  }

  // --- Экспорт участков и объектов в KMZ (KML + ZIP без сторонних библиотек) ---
  function escapeXml(str) {
    if (str == null) return '';
    return String(str).replace(/[<>&"']/g, ch => ({
      '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
    }[ch]));
  }

  function escapeCdata(str) {
    return String(str == null ? '' : str).replace(/\]\]>/g, ']]]]><![CDATA[>');
  }

  function sanitizeFilename(name) {
    return String(name || 'nspd_export')
      .replace(/:/g, '-')
      .replace(/[\\/?%*|"<>]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'nspd_export';
  }

  const CRC32_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32Bytes(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipSingleFile(fileName, contentBytes) {
    const enc = new TextEncoder();
    const nameBytes = enc.encode(fileName);
    const crc = crc32Bytes(contentBytes);
    const size = contentBytes.length;

    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    const lfhLen = 30 + nameBytes.length;
    const cdfhLen = 46 + nameBytes.length;
    const eocdLen = 22;
    const totalLen = lfhLen + size + cdfhLen + eocdLen;

    const buf = new Uint8Array(totalLen);
    const dv = new DataView(buf.buffer);

    // 1. Local File Header
    let p = 0;
    dv.setUint32(p, 0x04034b50, true); p += 4;
    dv.setUint16(p, 20, true); p += 2;
    dv.setUint16(p, 0x0800, true); p += 2; // UTF-8 имя файла
    dv.setUint16(p, 0, true); p += 2;      // Метод 0 (STORE)
    dv.setUint16(p, dosTime, true); p += 2;
    dv.setUint16(p, dosDate, true); p += 2;
    dv.setUint32(p, crc, true); p += 4;
    dv.setUint32(p, size, true); p += 4;
    dv.setUint32(p, size, true); p += 4;
    dv.setUint16(p, nameBytes.length, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    buf.set(nameBytes, p); p += nameBytes.length;

    // Данные файла
    buf.set(contentBytes, p); p += size;

    // 2. Central Directory Header
    const cdOffset = p;
    dv.setUint32(p, 0x02014b50, true); p += 4;
    dv.setUint16(p, 20, true); p += 2;
    dv.setUint16(p, 20, true); p += 2;
    dv.setUint16(p, 0x0800, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, dosTime, true); p += 2;
    dv.setUint16(p, dosDate, true); p += 2;
    dv.setUint32(p, crc, true); p += 4;
    dv.setUint32(p, size, true); p += 4;
    dv.setUint32(p, size, true); p += 4;
    dv.setUint16(p, nameBytes.length, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint32(p, 0, true); p += 4;
    dv.setUint32(p, 0, true); p += 4;
    buf.set(nameBytes, p); p += nameBytes.length;

    // 3. End of Central Directory
    dv.setUint32(p, 0x06054b50, true); p += 4;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 0, true); p += 2;
    dv.setUint16(p, 1, true); p += 2;
    dv.setUint16(p, 1, true); p += 2;
    dv.setUint32(p, cdfhLen, true); p += 4;
    dv.setUint32(p, cdOffset, true); p += 4;
    dv.setUint16(p, 0, true);

    return new Blob([buf], { type: 'application/vnd.google-earth.kmz' });
  }

  function ringToKmlCoords(coords, closeRing = false) {
    if (!Array.isArray(coords) || !coords.length) return '';
    const pts = coords.map(nspdCoordToLatLng).filter(Boolean);
    if (!pts.length) return '';
    if (closeRing && pts.length >= 3) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.abs(first.lat - last.lat) > 1e-9 || Math.abs(first.lng - last.lng) > 1e-9) {
        pts.push(first);
      }
    }
    return pts.map(ll => `${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0`).join(' ');
  }

  function polygonRingsToKml(rings) {
    if (!Array.isArray(rings) || !rings.length) return '';
    const outerStr = ringToKmlCoords(rings[0], true);
    if (!outerStr) return '';
    let xml = `<Polygon><tessellate>1</tessellate>` +
      `<outerBoundaryIs><LinearRing><coordinates>${outerStr}</coordinates></LinearRing></outerBoundaryIs>`;
    for (let i = 1; i < rings.length; i++) {
      const innerStr = ringToKmlCoords(rings[i], true);
      if (innerStr) {
        xml += `<innerBoundaryIs><LinearRing><coordinates>${innerStr}</coordinates></LinearRing></innerBoundaryIs>`;
      }
    }
    xml += `</Polygon>`;
    return xml;
  }

  function geometryToKml(geometry) {
    if (!geometry || !geometry.type) return '';
    const t = geometry.type;
    const c = geometry.coordinates;

    if (t === 'Point') {
      const ll = nspdCoordToLatLng(c);
      return ll ? `<Point><coordinates>${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0</coordinates></Point>` : '';
    }
    if (t === 'MultiPoint' && Array.isArray(c)) {
      const parts = c.map(pt => {
        const ll = nspdCoordToLatLng(pt);
        return ll ? `<Point><coordinates>${ll.lng.toFixed(7)},${ll.lat.toFixed(7)},0</coordinates></Point>` : '';
      }).filter(Boolean);
      return parts.length > 1 ? `<MultiGeometry>${parts.join('')}</MultiGeometry>` : (parts[0] || '');
    }
    if (t === 'LineString') {
      const str = ringToKmlCoords(c, false);
      return str ? `<LineString><tessellate>1</tessellate><coordinates>${str}</coordinates></LineString>` : '';
    }
    if (t === 'MultiLineString' && Array.isArray(c)) {
      const parts = c.map(line => {
        const str = ringToKmlCoords(line, false);
        return str ? `<LineString><tessellate>1</tessellate><coordinates>${str}</coordinates></LineString>` : '';
      }).filter(Boolean);
      return parts.length > 1 ? `<MultiGeometry>${parts.join('')}</MultiGeometry>` : (parts[0] || '');
    }
    if (t === 'Polygon') {
      return polygonRingsToKml(c);
    }
    if (t === 'MultiPolygon' && Array.isArray(c)) {
      const parts = c.map(poly => polygonRingsToKml(poly)).filter(Boolean);
      return parts.length > 1 ? `<MultiGeometry>${parts.join('')}</MultiGeometry>` : (parts[0] || '');
    }
    if (t === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
      const parts = geometry.geometries.map(geometryToKml).filter(Boolean);
      return parts.length > 1 ? `<MultiGeometry>${parts.join('')}</MultiGeometry>` : (parts[0] || '');
    }
    return '';
  }

  function buildKmlDocument(items, docTitle = 'Кадастр НСПД') {
    const placemarks = [];

    (items || []).forEach(item => {
      if (!item || !item.geometry) return;
      const geomXml = geometryToKml(item.geometry);
      if (!geomXml) return;

      const name = item.cadNum || item.title || 'Объект НСПД';
      const isLineOrPoint = /^(Point|MultiPoint|LineString|MultiLineString)$/.test(item.geometry.type);
      const styleRef = isLineOrPoint ? '#nspd-line' : '#nspd-plot';

      const rows = Array.isArray(item.rows) ? item.rows : [];
      const tableRows = [];
      if (item.categoryName) {
        tableRows.push(`<tr><td><b>Категория</b></td><td>${escapeHtml(item.categoryName)}</td></tr>`);
      }
      rows.forEach(r => {
        tableRows.push(`<tr><td><b>${escapeHtml(r.label)}</b></td><td>${escapeHtml(r.value)}</td></tr>`);
      });

      const descHtml = tableRows.length
        ? `<table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse;font-size:12px;">${tableRows.join('')}</table>`
        : escapeHtml(item.address || name);

      const seenData = new Set();
      const extData = [];
      const pushData = (k, v) => {
        if (!k || v == null || v === '' || seenData.has(k)) return;
        seenData.add(k);
        extData.push(`<Data name="${escapeXml(k)}"><value>${escapeXml(v)}</value></Data>`);
      };
      if (item.cadNum) pushData('Кадастровый номер', item.cadNum);
      if (item.categoryName) pushData('Категория', item.categoryName);
      rows.forEach(r => pushData(r.label, r.value));

      placemarks.push(
        `<Placemark>` +
          `<name>${escapeXml(name)}</name>` +
          `<styleUrl>${styleRef}</styleUrl>` +
          `<description><![CDATA[${escapeCdata(descHtml)}]]></description>` +
          (extData.length ? `<ExtendedData>${extData.join('')}</ExtendedData>` : '') +
          geomXml +
        `</Placemark>`
      );
    });

    if (!placemarks.length) return '';

    return `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<kml xmlns="http://www.opengis.net/kml/2.2">\n` +
      `<Document>\n` +
        `<name>${escapeXml(docTitle)}</name>\n` +
        `<Style id="nspd-plot">` +
          `<LineStyle><color>ff1673f9</color><width>2.5</width></LineStyle>` +
          `<PolyStyle><color>401673f9</color><fill>1</fill><outline>1</outline></PolyStyle>` +
        `</Style>\n` +
        `<Style id="nspd-line">` +
          `<IconStyle><color>ff1673f9</color><scale>1.0</scale></IconStyle>` +
          `<LineStyle><color>ff4444ef</color><width>3</width></LineStyle>` +
        `</Style>\n` +
        placemarks.join('\n') + `\n` +
      `</Document>\n` +
      `</kml>`;
  }

  async function exportItemsToKmz(items, fileBaseName = '', docTitle = 'Кадастр НСПД') {
    const list = Array.isArray(items) ? items : [items];
    if (!list.length) {
      toast('Нет объектов для сохранения в KMZ');
      return false;
    }

    // Если у одного объекта нет геометрии, но есть кадастровый номер — пробуем догрузить контур
    for (const it of list) {
      if (it && !it.geometry && it.cadNum) {
        try {
          await enrichFeatureByCadNum(it);
        } catch (e) {}
      }
    }

    const withGeom = list.filter(it => it && it.geometry);
    if (!withGeom.length) {
      toast('⚠️ У выбранных объектов нет координат контура для KMZ');
      return false;
    }

    const kml = buildKmlDocument(withGeom, docTitle);
    if (!kml) {
      toast('⚠️ Не удалось сформировать KML-геометрию');
      return false;
    }

    const kmlBytes = new TextEncoder().encode(kml);
    const kmzBlob = buildZipSingleFile('doc.kml', kmlBytes);
    const defaultName = withGeom.length === 1
      ? (withGeom[0].cadNum || withGeom[0].title || 'nspd_plot')
      : `nspd_plots_${withGeom.length}`;
    const filename = sanitizeFilename(fileBaseName || defaultName) + '.kmz';

    const url = URL.createObjectURL(kmzBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1500);

    toast(`📥 Сохранено в KMZ (${withGeom.length}): ${filename}`);
    return true;
  }

  // ==========================================================================
  // 4. КАСТОМНЫЕ КЛАССЫ ТАЙЛОВ LEAFLET (WMS v3 + WMTS/CGK)
  // ==========================================================================
  const EARTH_HALF_M = 20037508.342789244;

  function createPanes(m) {
    const defs = [
      ['wm-nspd-basemap-pane', 205, 'auto'],
      ['wm-nspd-overlay-pane', 355, 'none'],
      ['wm-nspd-hl-pane',      465, 'auto']
    ];
    defs.forEach(([name, z, pe]) => {
      let p = m.getPane(name);
      if (!p) {
        p = m.createPane(name);
        p.style.zIndex = String(z);
        p.style.pointerEvents = pe;
      }
      p.classList.add(name);
    });
  }

  function applyVisualCSSVars() {
    const root = document.documentElement;
    root.style.setProperty('--wm-nspd-overlay-opacity', String(state.overlayOpacity));
    root.style.setProperty('--wm-nspd-basemap-opacity', String(state.basemapOpacity));
    root.style.setProperty('--wm-nspd-contrast', `${state.contrast}%`);
    root.style.setProperty(
      '--wm-nspd-overlay-filter',
      state.contrast === 100 ? 'none' : `contrast(${state.contrast}%)`
    );
    root.style.setProperty('--wm-nspd-rendering', state.crispEdges ? 'crisp-edges' : 'auto');
  }

  function getCachedCompositeImg(key) {
    if (!compositeImgCache.has(key)) return null;
    const img = compositeImgCache.get(key);
    compositeImgCache.delete(key);
    compositeImgCache.set(key, img);
    return img;
  }

  function setCachedCompositeImg(key, img) {
    if (compositeImgCache.has(key)) compositeImgCache.delete(key);
    compositeImgCache.set(key, img);
    while (compositeImgCache.size > IMG_CACHE_MAX) {
      const oldestKey = compositeImgCache.keys().next().value;
      compositeImgCache.delete(oldestKey);
    }
  }

  function clearCompositeImgCache() {
    compositeImgCache.clear();
  }

  function getOrderedActiveLayersForZoom(z) {
    const out = [];
    for (const id of state.activeOverlays) {
      const meta = OVERLAY_BY_ID.get(id);
      if (!meta) continue;
      if (state.enforceMinZoom && z < meta.minZoom) continue;
      out.push(meta);
    }
    out.sort((a, b) => (ROLE_ORDER[a.role] ?? 1) - (ROLE_ORDER[b.role] ?? 1));
    return out;
  }

  function buildNspdWmsUrl(meta, coords, bustVal = '') {
    const span = (2 * EARTH_HALF_M) / Math.pow(2, coords.z);
    const minx = -EARTH_HALF_M + coords.x * span;
    const maxx = minx + span;
    const maxy = EARTH_HALF_M - coords.y * span;
    const miny = maxy - span;
    const tileDim = meta.tileSize || 256;
    const rnd = bustVal || getRandomValue();

    const raw =
      `${NSPD_ORIGIN}/api/aeggis/v3/${meta.id}/wms` +
      `?REQUEST=GetMap&SERVICE=WMS&VERSION=1.3.0` +
      `&FORMAT=image%2Fpng&STYLES=&TRANSPARENT=true` +
      `&LAYERS=${meta.id}&RANDOM=${rnd}` +
      `&WIDTH=${tileDim}&HEIGHT=${tileDim}` +
      `&CRS=EPSG%3A3857&BBOX=${minx},${miny},${maxx},${maxy}`;

    return buildTransportUrl(raw);
  }

  const NspdCompositeOverlayLayer = L.GridLayer.extend({
    initialize(options) {
      L.GridLayer.prototype.initialize.call(this, {
        pane: 'wm-nspd-overlay-pane',
        tileSize: 256,
        minZoom: 3,
        maxZoom: 20,
        keepBuffer: isMobile ? 1 : (state.saveTraffic ? 2 : 1),
        updateWhenIdle: !!state.saveTraffic,
        updateWhenZooming: false,
        updateInterval: isMobile ? 240 : 200,
        className: 'wm-nspd-tile wm-nspd-overlay-tile',
        wmOverlap: false,
        ...options
      });
      this.on('tileunload', this._onTileUnload, this);
    },

    createTile(coords, done) {
      const size = this.getTileSize();
      const canvas = document.createElement('canvas');
      canvas.width = size.x;
      canvas.height = size.y;
      canvas.className = 'wm-nspd-tile wm-nspd-overlay-tile';

      canvas._coords = coords;
      canvas._subStatus = {};
      canvas._pendingImgs = new Map();
      canvas._loadedImgs = new Map();
      canvas._unloaded = false;

      this._syncTileLayers(canvas, coords);

      // Отдаём тайл Leaflet сразу после завершения синхронной части _addTile
      Promise.resolve().then(() => {
        if (!canvas._unloaded) done(null, canvas);
      });

      return canvas;
    },

    syncActiveLayers() {
      if (!this._tiles) return;
      for (const k in this._tiles) {
        const t = this._tiles[k];
        if (!t || !t.current || !t.el) continue;
        this._syncTileLayers(t.el, t.coords);
      }
    },

    _syncTileLayers(canvas, coords, forceRetryIds = null, bustVal = '') {
      if (!canvas || canvas._unloaded) return;

      const wantedLayers = getOrderedActiveLayersForZoom(coords.z);
      const wantedIds = new Set(wantedLayers.map(m => m.id));

      // Отменяем и убираем слои, которые были выключены
      if (canvas._pendingImgs) {
        for (const [id, img] of canvas._pendingImgs) {
          if (!wantedIds.has(id) || (forceRetryIds && forceRetryIds.has(id))) {
            img.onload = null;
            img.onerror = null;
            img.src = '';
            canvas._pendingImgs.delete(id);
          }
        }
      }
      if (canvas._loadedImgs) {
        for (const id of canvas._loadedImgs.keys()) {
          if (!wantedIds.has(id) || (forceRetryIds && forceRetryIds.has(id))) {
            canvas._loadedImgs.delete(id);
          }
        }
      }
      if (canvas._subStatus) {
        for (const id of Object.keys(canvas._subStatus)) {
          if (!wantedIds.has(id) || (forceRetryIds && forceRetryIds.has(id))) {
            delete canvas._subStatus[id];
          }
        }
      }

      // Берём готовые подслои из кэша или запускаем загрузку недостающих
      for (const meta of wantedLayers) {
        const cacheKey = `${meta.id}:${coords.z}:${coords.x}:${coords.y}`;
        const isForce = !!(forceRetryIds && forceRetryIds.has(meta.id));

        if (isForce) {
          compositeImgCache.delete(cacheKey);
        }

        if (canvas._loadedImgs && canvas._loadedImgs.has(meta.id)) continue;

        const cached = isForce ? null : getCachedCompositeImg(cacheKey);
        if (cached && cached.complete && cached.naturalWidth > 0) {
          if (canvas._loadedImgs) canvas._loadedImgs.set(meta.id, cached);
          if (canvas._subStatus) canvas._subStatus[meta.id] = 'ok';
          continue;
        }

        if (!canvas._pendingImgs || !canvas._pendingImgs.has(meta.id)) {
          this._loadSubLayerImage(canvas, coords, meta, cacheKey, isForce ? bustVal : '');
        }
      }

      this._redrawCanvas(canvas, wantedLayers);
    },

    _loadSubLayerImage(canvas, coords, meta, cacheKey, bustVal = '') {
      const img = new Image();
      img.decoding = 'async';
      // crossOrigin не ставим: drawImage без чтения пикселей работает без CORS
      if (state.referrerPolicy) {
        img.referrerPolicy = state.referrerPolicy;
      }

      if (canvas._pendingImgs) {
        canvas._pendingImgs.set(meta.id, img);
      }

      img.onload = () => {
        if (canvas._pendingImgs) canvas._pendingImgs.delete(meta.id);
        if (img.naturalWidth > 0) {
          setCachedCompositeImg(cacheKey, img);
        }

        const h = layerHealth.get(meta.id) || { ok: 0, err: 0 };
        h.ok++;
        layerHealth.set(meta.id, h);
        scheduleStatusRefresh();

        if (canvas._unloaded) return;
        if (!state.activeOverlays.includes(meta.id)) return;

        if (canvas._loadedImgs) canvas._loadedImgs.set(meta.id, img);
        if (canvas._subStatus) canvas._subStatus[meta.id] = 'ok';
        this._redrawCanvas(canvas, getOrderedActiveLayersForZoom(coords.z));
      };

      img.onerror = () => {
        if (canvas._pendingImgs) canvas._pendingImgs.delete(meta.id);
        if (canvas._unloaded) return;

        const h = layerHealth.get(meta.id) || { ok: 0, err: 0 };
        h.err++;
        layerHealth.set(meta.id, h);
        scheduleStatusRefresh();

        if (canvas._subStatus) canvas._subStatus[meta.id] = 'err';
      };

      img.src = buildNspdWmsUrl(meta, coords, bustVal);
    },

    _redrawCanvas(canvas, orderedLayers) {
      if (!canvas || canvas._unloaded) return;
      const size = this.getTileSize();

      if (!orderedLayers.length) {
        if (canvas.width !== 1 || canvas.height !== 1) {
          canvas.width = 1;
          canvas.height = 1;
        }
        return;
      }

      if (canvas.width !== size.x || canvas.height !== size.y) {
        canvas.width = size.x;
        canvas.height = size.y;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, size.x, size.y);

      for (const meta of orderedLayers) {
        const img = canvas._loadedImgs && canvas._loadedImgs.get(meta.id);
        if (!img || !img.complete || img.naturalWidth === 0) continue;
        ctx.globalAlpha = meta.opacity != null ? meta.opacity : 1;
        ctx.drawImage(img, 0, 0, size.x, size.y);
      }
      ctx.globalAlpha = 1;
    },

    _onTileUnload(e) {
      const canvas = e && e.tile;
      if (!canvas) return;
      canvas._unloaded = true;

      // Отменяем только незагруженные запросы; уже закэшированные Image не трогаем
      if (canvas._pendingImgs) {
        for (const img of canvas._pendingImgs.values()) {
          img.onload = null;
          img.onerror = null;
          img.src = '';
        }
        canvas._pendingImgs.clear();
      }
      if (canvas._loadedImgs) {
        canvas._loadedImgs.clear();
      }
      canvas._subStatus = null;
      canvas.width = 0;
      canvas.height = 0;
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
        keepBuffer: isMobile ? 1 : (state.saveTraffic ? 2 : 1),
        updateWhenIdle: !!state.saveTraffic,
        updateWhenZooming: false,
        updateInterval: isMobile ? 240 : 200,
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
      const tile = document.createElement('img');
      tile.alt = '';
      tile.decoding = 'async';
      tile.setAttribute('role', 'presentation');
      if (this.options.crossOrigin || this.options.crossOrigin === '') {
        tile.crossOrigin = this.options.crossOrigin === true ? '' : this.options.crossOrigin;
      }
      if (state.referrerPolicy) {
        tile.referrerPolicy = state.referrerPolicy;
      }
      tile.addEventListener('load', () => this._tileOnLoad(done, tile), { once: true });
      tile.addEventListener('error', (e) => this._tileOnError(done, tile, e), { once: true });
      tile.src = this.getTileUrl(coords);
      return tile;
    }
  });

  
  // ==========================================================================
  // 5. УПРАВЛЕНИЕ СЛОЯМИ
  // ==========================================================================
  function syncOverlayLayers() {
    if (!map) return;
    const hasOverlays = moduleEnabled && state.activeOverlays.length > 0;

    if (!hasOverlays) {
      if (compositeOverlayLayer) {
        if (map.hasLayer(compositeOverlayLayer)) map.removeLayer(compositeOverlayLayer);
        compositeOverlayLayer = null;
      }
    } else if (!compositeOverlayLayer) {
      compositeOverlayLayer = new NspdCompositeOverlayLayer();
      compositeOverlayLayer.addTo(map);
    } else {
      if (!map.hasLayer(compositeOverlayLayer)) {
        compositeOverlayLayer.addTo(map);
      }
      compositeOverlayLayer.syncActiveLayers();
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
    if (compositeOverlayLayer && map.hasLayer(compositeOverlayLayer)) {
      map.removeLayer(compositeOverlayLayer);
    }
    compositeOverlayLayer = null;
    clearCompositeImgCache();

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

    const zoom = map.getZoom();
    const bustVal = Math.random().toFixed(12);
    let retried = 0;
    let hadHealthReset = false;

    // 1. Композитный <canvas>-слой оверлеев
    if (compositeOverlayLayer && map.hasLayer(compositeOverlayLayer)) {
      const minZ = compositeOverlayLayer.options.minZoom != null ? compositeOverlayLayer.options.minZoom : 3;
      const maxZ = compositeOverlayLayer.options.maxZoom != null ? compositeOverlayLayer.options.maxZoom : 20;

      if (zoom >= minZ && zoom <= maxZ) {
        if (options.force) {
          for (const id of state.activeOverlays) {
            const h = layerHealth.get(id);
            if (h && h.err > 0) {
              h.err = 0;
              hadHealthReset = true;
            }
          }
        }

        if (compositeOverlayLayer._tileZoom === undefined) {
          if (typeof compositeOverlayLayer.redraw === 'function') {
            compositeOverlayLayer.redraw();
            retried += Math.max(1, state.activeOverlays.length);
          }
        } else {
          const beforeCur = countCurrentTiles(compositeOverlayLayer);
          const tiles = compositeOverlayLayer._tiles || {};

          for (const k in tiles) {
            const t = tiles[k];
            if (!t || !t.current || !t.el) continue;

            const canvas = t.el;
            const wanted = getOrderedActiveLayersForZoom(t.coords.z);
            const retryIds = new Set();

            for (const meta of wanted) {
              const st = canvas._subStatus ? canvas._subStatus[meta.id] : undefined;
              const isPending = !!(canvas._pendingImgs && canvas._pendingImgs.has(meta.id));
              if (st === 'err' || (st !== 'ok' && !isPending)) {
                retryIds.add(meta.id);
                if (layerHealth.has(meta.id)) {
                  const h = layerHealth.get(meta.id);
                  if (h && h.err > 0) {
                    h.err = 0;
                    hadHealthReset = true;
                  }
                }
              }
            }

            if (retryIds.size > 0) {
              compositeOverlayLayer._syncTileLayers(canvas, t.coords, retryIds, bustVal);
              retried += retryIds.size;
            }
          }

          if (typeof compositeOverlayLayer._update === 'function') {
            compositeOverlayLayer._update();
            const afterCur = countCurrentTiles(compositeOverlayLayer);
            retried += Math.max(0, afterCur - beforeCur);
          }
        }
      }
    }

    // 2. Картоснова НСПД (одиночный L.TileLayer с <img>)
    if (activeBasemapLayer && map.hasLayer(activeBasemapLayer)) {
      const minZ = activeBasemapLayer.options.minZoom != null ? activeBasemapLayer.options.minZoom : 0;
      const maxZ = activeBasemapLayer.options.maxZoom != null ? activeBasemapLayer.options.maxZoom : 22;

      if (zoom >= minZ && zoom <= maxZ) {
        const beforeCur = countCurrentTiles(activeBasemapLayer);
        const badTiles = [];

        if (activeBasemapLayer._tiles) {
          for (const k in activeBasemapLayer._tiles) {
            const t = activeBasemapLayer._tiles[k];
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

        if (activeBasemapLayer._tileZoom === undefined) {
          if (typeof activeBasemapLayer.redraw === 'function') {
            activeBasemapLayer.redraw();
            retried += Math.max(1, badTiles.length);
          }
        } else if (badTiles.length > 0 && typeof activeBasemapLayer._removeTile === 'function' && typeof activeBasemapLayer._update === 'function') {
          badTiles.forEach(({ key }) => activeBasemapLayer._removeTile(key));
          activeBasemapLayer._update();
          const afterCur = countCurrentTiles(activeBasemapLayer);
          retried += badTiles.length + Math.max(0, afterCur - beforeCur);
        } else if (typeof activeBasemapLayer._update === 'function') {
          activeBasemapLayer._update();
          const afterCur = countCurrentTiles(activeBasemapLayer);
          retried += Math.max(0, afterCur - beforeCur);
        }
      }
    }

    if (options.force && hadHealthReset) {
      updateHeaderStatus();
      if (isPanelOpen && activeTab === 'layers') renderPanelBody();
    } else if (hadHealthReset) {
      scheduleStatusRefresh();
    }

    return retried;
  }

  function setLayerEnabled(id, enabled) {
    if (!OVERLAY_BY_ID.has(id)) return false;
    const idx = state.activeOverlays.indexOf(id);
    if (enabled && idx === -1) {
      state.activeOverlays.push(id);
    } else if (!enabled && idx !== -1) {
      state.activeOverlays.splice(idx, 1);
    }
    saveState();
    syncOverlayLayers();
    updateHeaderStatus();
    notifyChange();

    const meta = OVERLAY_BY_ID.get(id);
    if (enabled && map && state.enforceMinZoom && map.getZoom() < meta.minZoom) {
      toast(`🔍 Слой «${meta.name}» появится с зума ${meta.minZoom} (сейчас z${Math.round(map.getZoom())})`, 2600);
    }
    if (enabled && state.activeOverlays.length > 6) {
      toast(`⚡ Активно ${state.activeOverlays.length} слоёв — на слабых устройствах лучше ≤ 5`, 2400);
    }
    return true;
  }

  function setBasemap(idOrNull) {
    state.activeBasemap = idOrNull && BASEMAP_BY_ID.has(idOrNull) ? idOrNull : null;
    saveState();
    syncBasemapLayer();
    updateHeaderStatus();
    notifyChange();
    if (isPanelOpen && activeTab === 'layers') renderPanelBody();
  }

  function applyPreset(presetId) {
    const preset = PRESETS.find(p => p.id === presetId);
    if (!preset) return false;
    state.activeOverlays = [...preset.layers];
    saveState();
    syncOverlayLayers();
    updateHeaderStatus();
    notifyChange();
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
    return true;
  }

  function disableAllOverlays() {
    state.activeOverlays = [];
    saveState();
    syncOverlayLayers();
    updateHeaderStatus();
    notifyChange();
    if (isPanelOpen) renderPanelBody();
    toast('🧹 Все кадастровые слои выключены');
    return true;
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

  function formatLegalActs(rawVal) {
    let arr = rawVal;
    if (typeof rawVal === 'string') {
      const trimmed = rawVal.trim();
      if (!trimmed) return null;
      if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) return trimmed;
      try {
        arr = JSON.parse(trimmed);
      } catch (e) {
        return null;
      }
    }
    if (!Array.isArray(arr)) {
      arr = (arr && typeof arr === 'object') ? [arr] : [];
    }
    const items = arr.map((act, idx) => {
      if (!act || typeof act !== 'object') return String(act || '').trim();
      const name = act.document_name || act.name || act.value || '';
      const num = act.document_number ? `№ ${act.document_number}` : '';
      const dt = act.document_date ? `от ${formatDateValue(act.document_date)}` : '';
      const issuer = act.document_issuer ? `(${act.document_issuer})` : '';
      const line = [name, num, dt, issuer].filter(Boolean).join(' ').trim();
      return arr.length > 1 && line ? `${idx + 1}) ${line}` : line;
    }).filter(Boolean);

    return items.length ? items.join('\n') : null;
  }

  function looksLikeRawCodeOrJson(str) {
    const s = String(str || '').trim();
    if (!s) return false;
    if ((s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))) return true;
    if (/<\/?[a-z][\s\S]*>/i.test(s)) return true;
    return false;
  }

  function normalizeFeatureRecord(feature, sourceLayerName = '', thematicId = '1') {
    const props = feature.properties || {};
    const opts = (props.options && typeof props.options === 'object') ? props.options : props;
    const cadNum = opts.cad_num || opts.cad_number || opts.cadastralNumber ||
      opts.reg_numb_border || opts.reg_num_border || opts.reg_num ||
      props.externalKey || props.label || '';
    const title = cadNum || props.descr || opts.name || opts.name_by_doc || opts.type_zone ||
      props.categoryName || sourceLayerName || `Объект #${feature.id || ''}`;

    const rows = [];
    const seenKeys = new Set();
    const borderDuplicateKeys = new Set(['reg_num', 'brd_nmb', 'reg_num_border', 'reg_numb_border']);
    let shownBorderNumber = false;

    const pushRow = (key, rawVal) => {
      if (rawVal == null || rawVal === '' || rawVal === 'null') return;
      if (HIDDEN_PROP_KEYS.test(key)) return;
      if (seenKeys.has(key)) return;

      // Не дублируем один и тот же реестровый номер границы в полях reg_numb_border / reg_num / brd_nmb
      if (borderDuplicateKeys.has(key)) {
        if (shownBorderNumber) return;
        shownBorderNumber = true;
      }

      seenKeys.add(key);

      let label = OPTION_LABELS[key] || key;
      let val = rawVal;

      if (key === 'legal_acts') {
        val = formatLegalActs(rawVal);
        if (!val) return;
      } else if (key.includes('cost_value') || key === 'cost_index') {
        val = formatMoney(rawVal) + (key === 'cost_index' ? '/м²' : '');
      } else if (key.includes('area') && !isNaN(Number(rawVal))) {
        val = formatArea(Number(rawVal));
      } else if (key.includes('date') || key === 'date_cr') {
        val = formatDateValue(rawVal);
      } else if (Array.isArray(rawVal)) {
        const flat = rawVal.filter(x => typeof x === 'string' || typeof x === 'number');
        if (!flat.length) return;
        val = flat.join(', ');
      } else if (typeof rawVal === 'object') {
        // Сложные вложенные объекты не выводим в виде JSON — они доступны в спойлере сырых данных
        return;
      } else if (typeof rawVal === 'string' && looksLikeRawCodeOrJson(rawVal)) {
        // Не пропускаем нераспарсенный JSON / HTML-теги в чистую карточку
        return;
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
      if (HIDDEN_PROP_KEYS.test(k)) return;
      if (typeof v === 'string' || typeof v === 'number') {
        pushRow(k, v);
      }
    });

    return {
      id: feature.id || cadNum || String(Math.random()),
      cadNum,
      title,
      thematicId: String(thematicId || '1'),
      categoryName: props.categoryName || sourceLayerName || '',
      address: opts.readable_address || opts.address || '',
      geometry: feature.geometry || null,
      rows,
      raw: feature,
      rawSearch: null
    };
  }


  function toLeafletLatLng(latlng) {
    if (!latlng) return null;
    if (Array.isArray(latlng) && latlng.length >= 2) {
      const la = Number(latlng[0]), ln = Number(latlng[1]);
      return (isFinite(la) && isFinite(ln)) ? L.latLng(la, ln) : null;
    }
    if (typeof latlng === 'object') {
      const la = Number(latlng.lat);
      const ln = Number(latlng.lng !== undefined ? latlng.lng : latlng.lon);
      return (isFinite(la) && isFinite(ln)) ? L.latLng(la, ln) : null;
    }
    return null;
  }

  async function fetchAtPoint(ll, options = {}, signal) {
    // Какие слои запрашиваем: явно переданные, активные queryable (до 5), либо дефолт [ЗУ, Здания, Кварталы]
    let targetIds;
    if (Array.isArray(options.layerIds) && options.layerIds.length) {
      targetIds = options.layerIds.map(String).slice(0, 10);
    } else {
      targetIds = state.activeOverlays.filter(id => {
        const m = OVERLAY_BY_ID.get(id);
        return m && m.queryable;
      });
      if (!targetIds.length) {
        targetIds = ['36048', '36049', '36071'];
      } else if (targetIds.length > 5) {
        targetIds = targetIds.slice(0, 5);
      }
    }

    const rawZoom = options.zoom != null ? Number(options.zoom) : (map ? map.getZoom() : 16);
    const z = Math.max(12, Math.min(20, Math.round(rawZoom)));
    const pt = L.CRS.EPSG3857.project(ll);
    const metersPerPx = 40075016.68557849 / (256 * Math.pow(2, z));
    const halfM = 128 * metersPerPx;
    const bbox = `${pt.x - halfM},${pt.y - halfM},${pt.x + halfM},${pt.y + halfM}`;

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
        const tId = (meta && CAT_TO_THEMATIC[meta.cat]) || '1';
        return features.map(f => normalizeFeatureRecord(f, meta ? meta.name : '', tId));
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        return { _err: err, _layerName: meta ? meta.name : layerId };
      }
    });

    const results = await Promise.all(promises);
    if (signal && signal.aborted) return { items: [], lastErr: null, aborted: true };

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

    return { items, lastErr, aborted: false };
  }

  async function queryAt(latlng, options = {}) {
    if (!map) return [];
    const ll = toLeafletLatLng(latlng);
    if (!ll) return [];

    const signal = options.signal || undefined;
    try {
      const { items, lastErr, aborted } = await fetchAtPoint(ll, options, signal);
      if (aborted || (signal && signal.aborted)) return [];

      if (options.enrich !== false && items.length) {
        const enrichLimit = Math.max(0, Math.min(10, Number(options.enrichLimit ?? 3)));
        const toEnrich = items
          .slice(0, enrichLimit)
          .filter(item => item.cadNum && (!item.geometry || item.rows.length <= 2));
        if (toEnrich.length) {
          await Promise.all(toEnrich.map(item => enrichFeatureByCadNum(item, signal, false, true)));
        }
      }

      if (signal && signal.aborted) return [];

      if (options.highlight === true && items.length && items[0].geometry) {
        highlightFeatureGeometry(items[0].geometry, !!options.fit);
      }

      if (!items.length && lastErr) {
        items._error = lastErr.message || 'Ошибка запроса к НСПД';
      }
      return items;
    } catch (err) {
      if (err && err.name === 'AbortError') return [];
      const out = [];
      out._error = (err && err.message) ? err.message : 'Не удалось получить сведения';
      return out;
    }
  }

  async function inspectAt(latlng, options = {}) {
    if (!map || !latlng) return [];
    if (options && options.openUi === false) {
      return await queryAt(latlng, options);
    }
    const ll = toLeafletLatLng(latlng);
    if (!ll) return [];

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

    try {
      const { items, lastErr, aborted } = await fetchAtPoint(ll, options, signal);
      if (aborted || signal.aborted) return [];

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
        }
        items.slice(0, 3).forEach((item, idx) => {
          if (item.cadNum && (!item.geometry || item.rows.length <= 2)) {
            enrichFeatureByCadNum(item, signal, idx === 0, false);
          }
        });
      }
      return items;
    } catch (err) {
      if (err.name === 'AbortError') return [];
      lastInspectResult = {
        latlng: ll,
        items: [],
        error: err.message || 'Не удалось получить сведения'
      };
      return [];
    } finally {
      if (!signal.aborted) {
        isInspecting = false;
        if (isPanelOpen && activeTab === 'info') renderPanelBody();
      }
    }
  }

  async function enrichFeatureByCadNum(record, signal, allowHighlight = false, silent = false) {
    if (!record || !record.cadNum) return;
    try {
      const tId = record.thematicId || '1';
      const url = `${NSPD_ORIGIN}/api/geoportal/v2/search/geoportal?thematicSearchId=${encodeURIComponent(tId)}&query=${encodeURIComponent(record.cadNum)}`;
      const data = await fetchNspdJson(url, signal);
      if (signal && signal.aborted) return;
      const feats = data && data.data && Array.isArray(data.data.features) ? data.data.features : [];
      if (feats.length) {
        record.rawSearch = feats[0];
        const rich = normalizeFeatureRecord(feats[0], record.categoryName, tId);
        if (rich.geometry && !record.geometry) {
          record.geometry = rich.geometry;
          if (allowHighlight) highlightFeatureGeometry(rich.geometry, false);
        }
        if (rich.rows.length > record.rows.length) {
          record.rows = rich.rows;
          record.address = rich.address || record.address;
        }
        if (!silent && isPanelOpen && activeTab === 'info') renderPanelBody();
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
  // 6.5. ПОИСК ПЕРЕСЕЧЕНИЙ ПО ПОЛИГОНУ (INTERSECTS + РИСОВАНИЕ КОНТУРА)
  // ==========================================================================
  function clearIntersectArea() {
    if (intersectAreaLayer && map && map.hasLayer(intersectAreaLayer)) {
      map.removeLayer(intersectAreaLayer);
    }
    intersectAreaLayer = null;
  }

  function renderIntersectPolygonOnMap(rings, fitMap = false) {
    if (!map) return;
    clearIntersectArea();
    if (!rings || !rings.length) return;
    intersectAreaLayer = L.polygon(rings, {
      pane: 'wm-nspd-hl-pane',
      color: '#8b5cf6',
      weight: 3,
      dashArray: '6, 5',
      opacity: 0.95,
      fillColor: '#8b5cf6',
      fillOpacity: 0.12,
      interactive: false
    }).addTo(map);

    if (fitMap) {
      const b = intersectAreaLayer.getBounds();
      if (b && b.isValid()) {
        map.flyToBounds(b.pad(0.2), { maxZoom: 18, animate: true, duration: 0.4 });
      }
    }
  }

  // Категории с крупными полигонами, которые НЕ должны уводить камеру во вкладке «Все»
  const LARGE_AREA_CATS = new Set([
    '36381', // Кварталы
    '36829', // Муниципальные образования (МО)
    '36832', // Населённые пункты
    '36945', // Лесничества
    '36942', // Охотничьи угодья
    '36992'  // Береговые линии
  ]);

  function highlightIntersectItems(items) {
    if (!map) return;
    if (!highlightGroup) {
      highlightGroup = L.layerGroup().addTo(map);
    }
    highlightGroup.clearLayers();

    const stylePoly = {
      pane: 'wm-nspd-hl-pane',
      color: '#f97316',
      weight: 2.5,
      opacity: 0.9,
      fillColor: '#fb923c',
      fillOpacity: 0.22
    };
    const styleLine = {
      pane: 'wm-nspd-hl-pane',
      color: '#ef4444',
      weight: 3.5,
      opacity: 0.9
    };

    const activeFilter = String(intersectState.activeFilterCat || 'all');
    const allBounds = L.latLngBounds([]);

    (items || []).forEach(item => {
      if (!item || !item.geometry) return;
      const g = item.geometry;
      const t = g.type;
      let layer = null;

      if (t === 'Polygon') {
        const rs = (g.coordinates || []).map(r => r.map(nspdCoordToLatLng).filter(Boolean)).filter(r => r.length >= 3);
        if (rs.length) layer = L.polygon(rs, stylePoly);
      } else if (t === 'MultiPolygon') {
        const ps = (g.coordinates || []).map(p =>
          p.map(r => r.map(nspdCoordToLatLng).filter(Boolean)).filter(r => r.length >= 3)
        ).filter(p => p.length);
        if (ps.length) layer = L.polygon(ps, stylePoly);
      } else if (t === 'LineString') {
        const pts = (g.coordinates || []).map(nspdCoordToLatLng).filter(Boolean);
        if (pts.length >= 2) layer = L.polyline(pts, styleLine);
      } else if (t === 'MultiLineString') {
        const ls = (g.coordinates || []).map(l => l.map(nspdCoordToLatLng).filter(Boolean)).filter(l => l.length >= 2);
        if (ls.length) layer = L.polyline(ls, styleLine);
      } else if (t === 'Point') {
        const pt = nspdCoordToLatLng(g.coordinates);
        if (pt) layer = L.circleMarker(pt, { pane: 'wm-nspd-hl-pane', radius: 6, color: '#f97316', weight: 2.5, fillColor: '#fff', fillOpacity: 0.9 });
      }

      if (layer) {
        layer.bindTooltip(escapeHtml(item.title || item.cadNum || ''), { sticky: true });
        layer.on('click', () => selectRecord(item, false));
        layer.addTo(highlightGroup);

        // Камера учитывает крупные категории (кварталы, МО, леса и т.д.),
        // только если пользователь специально нажал на их фильтр
        const catId = String(item.intersectCatId || '');
        const isLargeCat = LARGE_AREA_CATS.has(catId);
        const fitThisCat = !isLargeCat || activeFilter === catId;

        if (fitThisCat) {
          if (layer.getBounds) allBounds.extend(layer.getBounds());
          else if (layer.getLatLng) allBounds.extend(layer.getLatLng());
        }
      }
    });

    if (allBounds.isValid()) {
      map.flyToBounds(allBounds.pad(0.18), { maxZoom: 18, animate: true, duration: 0.4 });
    }
  }

  function buildNspdIntersectsPayload(rings, categoryId) {
    const features = rings.map(ring => {
      const simp = simplifyRingPoints(ring, 90);
      const coords = simp.map(ll => {
        const p = L.CRS.EPSG3857.project(ll);
        return [Number(p.x.toFixed(3)), Number(p.y.toFixed(3))];
      });
      if (coords.length >= 3) {
        const first = coords[0];
        const last = coords[coords.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) coords.push([...first]);
      }
      return {
        type: 'Feature',
        geometry: {
          crs: { properties: { name: 'EPSG:3857' }, type: 'name' },
          type: 'Polygon',
          coordinates: [coords]
        },
        properties: {}
      };
    });

    return {
      geom: { type: 'FeatureCollection', features },
      categories: [{ id: Number(categoryId) }]
    };
  }

  async function intersectPolygon(polygonOrGeoJson, categoryIds = null, sourceLabel = 'Выделенный полигон') {
    if (!map) return [];
    const rings = normalizePolygonRingsInput(polygonOrGeoJson);
    if (!rings.length) {
      toast('⚠️ Нужен корректный полигон (минимум 3 точки)');
      return [];
    }

    const cats = (Array.isArray(categoryIds) && categoryIds.length
      ? categoryIds.map(String)
      : state.intersectCategories
    ).filter(id => INTERSECT_CAT_BY_ID.has(id));

    if (!cats.length) {
      toast('⚠️ Выберите хотя бы одну категорию объектов');
      return [];
    }

    if (intersectAbortCtl) intersectAbortCtl.abort();
    intersectAbortCtl = new AbortController();
    const signal = intersectAbortCtl.signal;

    const totalArea = rings.reduce((acc, r) => acc + ringAreaMeters(r), 0);
    intersectState = {
      ...intersectState,
      rings,
      sourceLabel,
      areaSqM: totalArea,
      results: [],
      error: null,
      isLoading: true,
      usedFallback: false,
      activeFilterCat: 'all'
    };

    renderIntersectPolygonOnMap(rings, false);
    if (highlightGroup) highlightGroup.clearLayers();
    activeTab = 'intersect';
    open();
    renderPanelBody();

    const apiUrl = `${NSPD_ORIGIN}/api/geoportal/v1/intersects?typeIntersect=fullObject`;
    const items = [];
    const seen = new Set();
    let okCats = 0;
    let lastErr = null;

    try {
      const tasks = cats.map(async (catId) => {
        const meta = INTERSECT_CAT_BY_ID.get(catId);
        const payload = buildNspdIntersectsPayload(rings, catId);
        try {
          const data = await fetchNspdJson(apiUrl, signal, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          const feats = (data && Array.isArray(data.features))
            ? data.features
            : (data && data.data && Array.isArray(data.data.features) ? data.data.features : []);
          return { catId, meta, feats };
        } catch (err) {
          if (err.name === 'AbortError') throw err;
          return { catId, meta, err };
        }
      });

      const settled = await Promise.all(tasks);
      if (signal.aborted) return [];

      settled.forEach(res => {
        if (res.err) {
          lastErr = res.err;
          return;
        }
        okCats++;
        res.feats.forEach(f => {
          const rec = normalizeFeatureRecord(f, res.meta.name, res.meta.thematicId);
          rec.intersectCatId = res.catId;
          rec.intersectCatIcon = res.meta.icon;
          rec.intersectCatShort = res.meta.short;
          const dedupKey = `${res.catId}:${rec.cadNum || rec.id}`;
          if (!seen.has(dedupKey)) {
            seen.add(dedupKey);
            items.push(rec);
          }
        });
      });

      if (okCats === 0 && lastErr) {
        const st = lastErr.status ? ` (HTTP ${lastErr.status})` : '';
        intersectState.error = state.transportMode === 'proxy'
          ? `Прокси не принял POST-запрос intersects${st}. Попробуйте «GET-скан по точкам» ниже или прямое подключение.`
          : `Ошибка запроса пересечений${st}: ${lastErr.message}`;
      } else {
        intersectState.results = items;
        if (items.length) {
          highlightIntersectItems(items.slice(0, 120));
        }
      }
      return items;
    } catch (err) {
      if (err.name === 'AbortError') return [];
      intersectState.error = err.message || 'Ошибка поиска пересечений';
      return [];
    } finally {
      if (!signal.aborted) {
        intersectState.isLoading = false;
        if (isPanelOpen && activeTab === 'intersect') renderPanelBody();
      }
    }
  }

  async function intersectByWmsGridFallback() {
    if (!map || !intersectState.rings || !intersectState.rings.length) return [];
    const rings = intersectState.rings;
    const cats = state.intersectCategories.filter(id => INTERSECT_CAT_BY_ID.has(id));
    if (!cats.length) return [];

    if (intersectAbortCtl) intersectAbortCtl.abort();
    intersectAbortCtl = new AbortController();
    const signal = intersectAbortCtl.signal;

    intersectState.isLoading = true;
    intersectState.error = null;
    intersectState.results = [];
    intersectState.usedFallback = true;
    if (isPanelOpen && activeTab === 'intersect') renderPanelBody();

    const pts = buildGridPointsInRings(rings, 4, 14);
    const z = Math.max(13, Math.min(18, Math.round(map.getZoom())));
    const metersPerPx = 40075016.68557849 / (256 * Math.pow(2, z));
    const halfM = 128 * metersPerPx;

    const jobs = [];
    cats.forEach(catId => {
      const meta = INTERSECT_CAT_BY_ID.get(catId);
      const wmsList = (meta && meta.wmsIds) ? meta.wmsIds : [];
      wmsList.forEach(wmsId => {
        pts.forEach(ll => jobs.push({ catId, meta, wmsId, ll }));
      });
    });

    const items = [];
    const seen = new Set();
    let cursor = 0;
    const concurrency = 6;

    async function worker() {
      while (cursor < jobs.length && !signal.aborted) {
        const job = jobs[cursor++];
        const p = L.CRS.EPSG3857.project(job.ll);
        const bbox = `${p.x - halfM},${p.y - halfM},${p.x + halfM},${p.y + halfM}`;
        const url =
          `${NSPD_ORIGIN}/api/aeggis/v4/${job.wmsId}/wms` +
          `?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo` +
          `&FORMAT=image%2Fpng&STYLES=&LAYERS=${job.wmsId}&QUERY_LAYERS=${job.wmsId}` +
          `&INFO_FORMAT=application%2Fjson&FEATURE_COUNT=10` +
          `&I=128&J=128&WIDTH=256&HEIGHT=256&CRS=EPSG%3A3857&BBOX=${bbox}`;
        try {
          const data = await fetchNspdJson(url, signal);
          const feats = (data && Array.isArray(data.features)) ? data.features : [];
          feats.forEach(f => {
            const rec = normalizeFeatureRecord(f, job.meta.name, job.meta.thematicId);
            rec.intersectCatId = job.catId;
            rec.intersectCatIcon = job.meta.icon;
            rec.intersectCatShort = job.meta.short;
            const key = `${job.catId}:${rec.cadNum || rec.id}`;
            if (!seen.has(key)) {
              seen.add(key);
              items.push(rec);
            }
          });
        } catch (e) {
          if (e.name === 'AbortError') throw e;
        }
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
      if (signal.aborted) return [];
      intersectState.results = items;
      if (items.length) highlightIntersectItems(items.slice(0, 120));
      return items;
    } catch (err) {
      if (err.name === 'AbortError') return [];
      intersectState.error = err.message || 'Ошибка GET-сканирования';
      return [];
    } finally {
      if (!signal.aborted) {
        intersectState.isLoading = false;
        if (isPanelOpen && activeTab === 'intersect') renderPanelBody();
      }
    }
  }

  function intersectCurrentViewport() {
    if (!map) return;
    const b = map.getBounds();
    const z = Math.round(map.getZoom());
    if (z < 13) {
      toast('🔍 Приблизьте карту хотя бы до z13, чтобы не перегрузить запрос', 2600);
      return;
    }
    const ring = [b.getNorthWest(), b.getNorthEast(), b.getSouthEast(), b.getSouthWest()];
    intersectPolygon(ring, null, `Видимая область (z${z})`);
  }

  function intersectFromFeatureItem(item) {
    if (!item || !item.geometry) {
      toast('⚠️ У этого объекта нет геометрии');
      return;
    }
    const rings = extractRingsLatLng(item.geometry);
    if (!rings.length) {
      toast('⚠️ Пересечения поддерживаются только для полигональных объектов');
      return;
    }
    intersectPolygon(rings, null, `Контур: ${item.cadNum || item.title}`);
  }

  // --- Интерактивное рисование и редактирование узлов полигона (ПК + мобильный) ---
  function cloneRings(rings) {
    return (rings || []).map(r => r.map(ll => L.latLng(ll.lat, ll.lng)));
  }

  function calcEditRingsArea() {
    return editRings.reduce((sum, r) => sum + (r.length >= 3 ? ringAreaMeters(r) : 0), 0);
  }

  function updateDrawBarStatus() {
    if (!drawBarEl) return;
    const stEl = drawBarEl.querySelector('#wm-nspd-draw-status');
    const centerBtn = drawBarEl.querySelector('#wm-nspd-draw-center');
    const undoBtn = drawBarEl.querySelector('#wm-nspd-draw-undo');
    const delNodeBtn = drawBarEl.querySelector('#wm-nspd-draw-delnode');
    const doneBtn = drawBarEl.querySelector('#wm-nspd-draw-done');

    const totalPts = editRings.reduce((s, r) => s + r.length, 0);
    const area = calcEditRingsArea();
    const areaTxt = area > 0 ? ` · ${formatArea(area)}` : '';

    if (stEl) {
      stEl.textContent = drawMode === 'edit'
        ? `✏️ Узлы: ${totalPts}${areaTxt}`
        : `⬠ Точек: ${totalPts}${areaTxt}`;
    }

    if (centerBtn) centerBtn.hidden = (drawMode !== 'draw');
    if (undoBtn) {
      undoBtn.hidden = (drawMode !== 'draw');
      undoBtn.disabled = !(editRings[0] && editRings[0].length > 0);
    }

    const canDeleteSel = !!(
      selectedVertex &&
      editRings[selectedVertex.ringIdx] &&
      editRings[selectedVertex.ringIdx].length > (drawMode === 'edit' ? 3 : 1)
    );
    if (delNodeBtn) {
      delNodeBtn.hidden = !canDeleteSel;
    }

    const canFinish = editRings.some(r => r.length >= 3);
    if (doneBtn) {
      doneBtn.disabled = !canFinish;
      doneBtn.textContent = drawMode === 'edit' ? '✓ Применить' : '✓ Готово';
    }
  }

  function updatePreviewGeometryOnly() {
    if (drawMode === 'draw' && editRings[0] && editRings[0].length === 2) {
      if (previewLineLayer) previewLineLayer.setLatLngs(editRings[0]);
    } else if (previewPolyLayer) {
      const validRings = editRings.filter(r => r.length >= 3);
      previewPolyLayer.setLatLngs(validRings);
    }
    updateDrawBarStatus();
  }

  function createDrawBarDOM() {
    if (drawBarEl) return;
    const bar = document.createElement('div');
    bar.id = 'wm-nspd-drawbar';
    bar.className = 'wm-nspd-drawbar';
    bar.hidden = true;
    bar.innerHTML = `
      <span class="wm-nspd-draw-status" id="wm-nspd-draw-status">⬠ Точек: 0</span>
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-draw-center" title="Поставить точку в центр перекрестия">✚ Центр</button>
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-draw-undo" title="Удалить последнюю точку">↩</button>
      <button type="button" class="wm-nspd-qb-btn danger" id="wm-nspd-draw-delnode" title="Удалить выбранный узел" hidden>🗑️ Узел</button>
      <button type="button" class="wm-nspd-qb-btn active" id="wm-nspd-draw-done" disabled>✓ Готово</button>
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-draw-cancel" title="Отмена">✕</button>
    `;
    if (window.L && L.DomEvent) L.DomEvent.disableClickPropagation(bar);
    bar.querySelector('#wm-nspd-draw-center').onclick = () => {
      if (drawMode !== 'draw' || !map) return;
      if (!editRings.length) editRings = [[]];
      editRings[0].push(map.getCenter());
      selectedVertex = null;
      redrawDrawPreview();
    };
    bar.querySelector('#wm-nspd-draw-undo').onclick = undoDrawPoint;
    bar.querySelector('#wm-nspd-draw-delnode').onclick = deleteSelectedVertex;
    bar.querySelector('#wm-nspd-draw-done').onclick = finishPolygonDraw;
    bar.querySelector('#wm-nspd-draw-cancel').onclick = cancelPolygonDraw;
    document.body.appendChild(bar);
    drawBarEl = bar;
  }

  function deleteVertexAt(ringIdx, ptIdx) {
    const ring = editRings[ringIdx];
    if (!ring) return;
    const minLen = drawMode === 'edit' ? 3 : 0;
    if (ring.length <= minLen) {
      toast('⚠️ В полигоне должно остаться минимум 3 узла');
      return;
    }
    ring.splice(ptIdx, 1);
    selectedVertex = null;
    redrawDrawPreview();
  }

  function deleteSelectedVertex() {
    if (!selectedVertex) return;
    deleteVertexAt(selectedVertex.ringIdx, selectedVertex.ptIdx);
  }

  function redrawDrawPreview() {
    if (!map) return;
    if (!drawLayerGroup) drawLayerGroup = L.layerGroup().addTo(map);
    drawLayerGroup.clearLayers();
    previewPolyLayer = null;
    previewLineLayer = null;

    // 1. Контур полигона / линии
    const validRings = editRings.filter(r => r.length >= 3);
    if (validRings.length) {
      previewPolyLayer = L.polygon(validRings, {
        pane: 'wm-nspd-hl-pane',
        color: '#8b5cf6',
        weight: 2.5,
        fillColor: '#8b5cf6',
        fillOpacity: 0.16,
        interactive: false
      }).addTo(drawLayerGroup);
    } else if (editRings[0] && editRings[0].length === 2) {
      previewLineLayer = L.polyline(editRings[0], {
        pane: 'wm-nspd-hl-pane',
        color: '#8b5cf6',
        weight: 2.5,
        dashArray: '5, 5',
        interactive: false
      }).addTo(drawLayerGroup);
    }

    // 2. Узлы (перетаскиваемые) + промежуточные точки "+" на рёбрах
    editRings.forEach((ring, ringIdx) => {
      const len = ring.length;
      if (!len) return;

      const edgeCount = len >= 3 ? len : (len === 2 ? 1 : 0);
      const midMarkers = new Array(edgeCount);

      const updateAdjacentMidpoints = (ptIdx) => {
        if (edgeCount === 0) return;
        const n = ring.length;
        if (n >= 3) {
          const prevEdge = (ptIdx - 1 + n) % n;
          const nextEdge = ptIdx;
          const pPrev = ring[prevEdge];
          const pCur = ring[ptIdx];
          const pNext = ring[(ptIdx + 1) % n];
          if (midMarkers[prevEdge]) {
            midMarkers[prevEdge].setLatLng([(pPrev.lat + pCur.lat) / 2, (pPrev.lng + pCur.lng) / 2]);
          }
          if (midMarkers[nextEdge]) {
            midMarkers[nextEdge].setLatLng([(pCur.lat + pNext.lat) / 2, (pCur.lng + pNext.lng) / 2]);
          }
        } else if (n === 2 && midMarkers[0]) {
          midMarkers[0].setLatLng([(ring[0].lat + ring[1].lat) / 2, (ring[0].lng + ring[1].lng) / 2]);
        }
      };

      // Промежуточные точки "+"
      for (let edgeIdx = 0; edgeIdx < edgeCount; edgeIdx++) {
        const p1 = ring[edgeIdx];
        const p2 = ring[(edgeIdx + 1) % len];
        const midLL = L.latLng((p1.lat + p2.lat) / 2, (p1.lng + p2.lng) / 2);

        const midIcon = L.divIcon({
          className: 'wm-nspd-draw-mid',
          html: '<span>+</span>',
          iconSize: [22, 22],
          iconAnchor: [11, 11]
        });

        const midMarker = L.marker(midLL, {
          icon: midIcon,
          draggable: true,
          zIndexOffset: 850
        }).addTo(drawLayerGroup);

        let inserted = false;
        midMarker.on('dragstart', () => {
          if (!inserted) {
            inserted = true;
            ring.splice(edgeIdx + 1, 0, midMarker.getLatLng());
            if (ring.length === 3 && previewLineLayer) {
              drawLayerGroup.removeLayer(previewLineLayer);
              previewLineLayer = null;
              previewPolyLayer = L.polygon(editRings.filter(r => r.length >= 3), {
                pane: 'wm-nspd-hl-pane',
                color: '#8b5cf6',
                weight: 2.5,
                fillColor: '#8b5cf6',
                fillOpacity: 0.16,
                interactive: false
              }).addTo(drawLayerGroup);
            }
          }
        });
        midMarker.on('drag', () => {
          if (inserted) {
            ring[edgeIdx + 1] = midMarker.getLatLng();
            updatePreviewGeometryOnly();
          }
        });
        midMarker.on('dragend', () => {
          selectedVertex = { ringIdx, ptIdx: edgeIdx + 1 };
          redrawDrawPreview();
        });
        midMarker.on('click', (ev) => {
          L.DomEvent.stop(ev);
          if (!inserted) {
            ring.splice(edgeIdx + 1, 0, midLL);
            selectedVertex = { ringIdx, ptIdx: edgeIdx + 1 };
            redrawDrawPreview();
          }
        });

        midMarkers[edgeIdx] = midMarker;
      }

      // Основные узлы вершин
      ring.forEach((ll, ptIdx) => {
        const isFirstClosable = (drawMode === 'draw' && ringIdx === 0 && ptIdx === 0 && len >= 3);
        const isSel = !!(selectedVertex && selectedVertex.ringIdx === ringIdx && selectedVertex.ptIdx === ptIdx);

        const cls = [
          'wm-nspd-draw-vertex',
          isFirstClosable ? 'is-first' : '',
          isSel ? 'is-selected' : ''
        ].filter(Boolean).join(' ');

        const vIcon = L.divIcon({
          className: cls,
          html: '<span></span>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });

        const vMarker = L.marker(ll, {
          icon: vIcon,
          draggable: true,
          zIndexOffset: isSel ? 950 : 900
        }).addTo(drawLayerGroup);

        let wasDragged = false;
        vMarker.on('dragstart', () => {
          wasDragged = false;
        });
        vMarker.on('drag', () => {
          wasDragged = true;
          ring[ptIdx] = vMarker.getLatLng();
          updatePreviewGeometryOnly();
          updateAdjacentMidpoints(ptIdx);
        });
        vMarker.on('dragend', () => {
          if (wasDragged) {
            selectedVertex = { ringIdx, ptIdx };
            redrawDrawPreview();
          }
        });
        vMarker.on('click', (ev) => {
          L.DomEvent.stop(ev);
          if (wasDragged) return;
          if (isFirstClosable) {
            finishPolygonDraw();
            return;
          }
          selectedVertex = isSel ? null : { ringIdx, ptIdx };
          redrawDrawPreview();
        });
        vMarker.on('contextmenu', (ev) => {
          L.DomEvent.stop(ev);
          deleteVertexAt(ringIdx, ptIdx);
        });
      });
    });

    updateDrawBarStatus();
  }

  function onDrawMapClick(e) {
    if (!isDrawingPolygon) return;
    if (drawMode === 'edit') {
      if (selectedVertex) {
        selectedVertex = null;
        redrawDrawPreview();
      }
      return;
    }

    if (!editRings.length) editRings = [[]];
    const ring = editRings[0];

    if (ring.length >= 3 && map) {
      const pFirst = map.latLngToContainerPoint(ring[0]);
      const pClick = map.latLngToContainerPoint(e.latlng);
      if (pFirst.distanceTo(pClick) <= 18) {
        finishPolygonDraw();
        return;
      }
    }
    ring.push(e.latlng);
    selectedVertex = null;
    redrawDrawPreview();
  }

  function onDrawMapDblClick(e) {
    if (!isDrawingPolygon) return;
    L.DomEvent.stop(e);
    if (editRings.some(r => r.length >= 3)) finishPolygonDraw();
  }

  function activateDrawSession(modeName) {
    createDrawBarDOM();
    drawMode = modeName;
    isDrawingPolygon = true;
    selectedVertex = null;
    close(false);

    if (map.doubleClickZoom) map.doubleClickZoom.disable();
    map.getContainer().style.cursor = modeName === 'draw' ? 'crosshair' : '';
    map.on('click', onDrawMapClick);
    map.on('dblclick', onDrawMapDblClick);

    drawBarEl.hidden = false;
    redrawDrawPreview();
  }

  function startPolygonDraw() {
    if (!map) return;
    polyBackupRings = null;
    editRings = [[]];
    activateDrawSession('draw');
    toast('⬠ Расставьте точки на карте (узлы можно двигать)', 2800);
  }

  function startPolygonEdit() {
    if (!map || !intersectState.rings || !intersectState.rings.length) {
      toast('⚠️ Сначала нарисуйте или выберите полигон');
      return;
    }
    polyBackupRings = cloneRings(intersectState.rings);
    editRings = cloneRings(intersectState.rings);
    clearIntersectArea();
    if (highlightGroup) highlightGroup.clearLayers();
    activateDrawSession('edit');
    renderIntersectPolygonOnMap([], false);
    toast('✏️ Двигайте узлы или тяните за «+» на гранях', 2800);
  }

  function undoDrawPoint() {
    if (!isDrawingPolygon || drawMode !== 'draw' || !editRings[0] || !editRings[0].length) return;
    editRings[0].pop();
    selectedVertex = null;
    redrawDrawPreview();
  }

  function stopPolygonDrawInternal() {
    isDrawingPolygon = false;
    drawMode = 'off';
    selectedVertex = null;
    previewPolyLayer = null;
    previewLineLayer = null;
    if (map) {
      map.off('click', onDrawMapClick);
      map.off('dblclick', onDrawMapDblClick);
      map.getContainer().style.cursor = '';
      if (map.doubleClickZoom) map.doubleClickZoom.enable();
    }
    if (drawLayerGroup) drawLayerGroup.clearLayers();
    if (drawBarEl) drawBarEl.hidden = true;
  }

  function cancelPolygonDraw() {
    const wasEdit = drawMode === 'edit';
    const backup = polyBackupRings;
    polyBackupRings = null;
    editRings = [];
    stopPolygonDrawInternal();
    if (wasEdit && backup) {
      intersectState.rings = backup;
      renderIntersectPolygonOnMap(backup, false);
      activeTab = 'intersect';
      open();
      toast('Редактирование узлов отменено');
    } else {
      toast('Рисование полигона отменено');
    }
  }

  function finishPolygonDraw() {
    const validRings = editRings.filter(r => r.length >= 3);
    if (!validRings.length) {
      toast('⚠️ Поставьте минимум 3 точки');
      return;
    }
    const wasEdit = drawMode === 'edit';
    const label = wasEdit
      ? (intersectState.sourceLabel || 'Изменённый полигон')
      : 'Нарисованный полигон';
    const resultRings = cloneRings(validRings);
    polyBackupRings = null;
    editRings = [];
    stopPolygonDrawInternal();
    intersectPolygon(resultRings, null, label);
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
        image-rendering: var(--wm-nspd-rendering, auto);
      }
      .wm-nspd-overlay-tile {
        transition: none !important;
      }
      .wm-nspd-overlay-pane {
        opacity: var(--wm-nspd-overlay-opacity, 0.9);
        filter: var(--wm-nspd-overlay-filter, none);
      }
      .wm-nspd-basemap-pane {
        opacity: var(--wm-nspd-basemap-opacity, 1);
      }
      [data-theme="night-vision"] .wm-nspd-overlay-pane,
      [data-theme="night-vision"] .wm-nspd-basemap-pane {
        filter: sepia(1) hue-rotate(-50deg) saturate(3) brightness(0.65) contrast(var(--wm-nspd-contrast, 100%));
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
        white-space: pre-line;
      }
      .wm-nspd-raw-details {
        margin-top: 9px;
        border: 1px dashed var(--border, rgba(128,128,128,0.28));
        border-radius: 9px;
        background: var(--bg-primary, rgba(0,0,0,0.02));
      }
      .wm-nspd-raw-details summary {
        padding: 7px 10px;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--text-muted, #6b7280);
        cursor: pointer;
        user-select: none;
        list-style: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .wm-nspd-raw-details summary::-webkit-details-marker { display: none; }
      .wm-nspd-raw-body {
        padding: 0 10px 10px;
      }
      .wm-nspd-raw-pre {
        margin: 6px 0 0;
        padding: 8px;
        max-height: 240px;
        overflow: auto;
        border-radius: 7px;
        background: rgba(17, 24, 39, 0.06);
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11px;
        line-height: 1.4;
        white-space: pre-wrap;
        word-break: break-all;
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

     .wm-nspd-drawbar {
        position: fixed;
        bottom: calc(20px + env(safe-area-inset-bottom, 0px));
        left: 50%;
        transform: translateX(-50%);
        z-index: 2050;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 7px 10px;
        border-radius: 999px;
        background: var(--bg-primary, rgba(255,255,255,0.96));
        color: var(--text-main, #111827);
        border: 1px solid var(--border, rgba(128,128,128,0.32));
        box-shadow: 0 8px 26px rgba(0,0,0,0.28);
        max-width: calc(100vw - 20px);
      }
      .wm-nspd-drawbar[hidden] { display: none !important; }
      .wm-nspd-draw-status {
        font-size: 12px;
        font-weight: 700;
        padding: 0 4px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-nspd-drawbar button:disabled {
        opacity: 0.45;
        cursor: default;
      }
      .wm-nspd-draw-vertex {
        display: flex !important;
        align-items: center;
        justify-content: center;
        background: transparent;
        cursor: grab;
      }
      .wm-nspd-draw-vertex:active { cursor: grabbing; }
      .wm-nspd-draw-vertex span {
        width: 13px;
        height: 13px;
        border-radius: 50%;
        background: #ffffff;
        border: 3px solid #8b5cf6;
        box-shadow: 0 1px 5px rgba(0,0,0,0.45);
        box-sizing: border-box;
        transition: transform 0.1s ease, border-color 0.1s ease;
      }
      .wm-nspd-draw-vertex.is-first span {
        width: 16px;
        height: 16px;
        border-color: #16a34a;
      }
      .wm-nspd-draw-vertex.is-selected span {
        width: 16px;
        height: 16px;
        border-color: #ef4444;
        background: #fee2e2;
        transform: scale(1.12);
      }
      .wm-nspd-draw-mid {
        display: flex !important;
        align-items: center;
        justify-content: center;
        background: transparent;
        cursor: grab;
      }
      .wm-nspd-draw-mid span {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: rgba(139, 92, 246, 0.85);
        color: #ffffff;
        font-size: 11px;
        font-weight: 800;
        line-height: 14px;
        text-align: center;
        box-shadow: 0 1px 4px rgba(0,0,0,0.3);
      }

      /* Вкладка пересечений по области */
      .wm-nspd-cat-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
        gap: 5px;
        margin-top: 6px;
      }
      .wm-nspd-cat-check {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        padding: 5px 7px;
        border-radius: 8px;
        background: var(--bg-secondary, rgba(128,128,128,0.06));
        cursor: pointer;
      }
      .wm-nspd-cat-check input {
        accent-color: var(--accent, #3b82f6);
      }
      .wm-nspd-res-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 10px;
        border: 1px solid var(--border, rgba(128,128,128,0.22));
        border-radius: 10px;
        margin-bottom: 6px;
        background: var(--bg-secondary, rgba(128,128,128,0.04));
        cursor: pointer;
      }
      .wm-nspd-res-item:active { opacity: 0.78; }
      .wm-nspd-res-badge {
        display: inline-block;
        font-size: 10.5px;
        font-weight: 700;
        padding: 1px 6px;
        border-radius: 6px;
        background: rgba(59, 130, 246, 0.12);
        color: var(--accent, #2563eb);
        margin-right: 5px;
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
          <button type="button" class="wm-nspd-tab" data-tab="intersect">⬠ Область</button>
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
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-qb-poly" title="Выделить полигон и найти пересечения">⬠ Область</button>
      <button type="button" class="wm-nspd-qb-btn" id="wm-nspd-qb-click" title="Вкл/выкл инспекцию по клику/тапу">👆 Инфо</button>
    `;
    if (window.L && L.DomEvent) {
      L.DomEvent.disableClickPropagation(bar);
    }
    bar.querySelector('#wm-nspd-qb-open').onclick = () => open();
    bar.querySelector('#wm-nspd-qb-inspect').onclick = () => {
      if (map) inspectAt(map.getCenter());
    };
    bar.querySelector('#wm-nspd-qb-poly').onclick = startPolygonDraw;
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
    if (!isPanelOpen) return;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      if (isPanelOpen) updateHeaderStatus();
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
    else if (activeTab === 'intersect') renderIntersectTab(body);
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
      html += `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
        <span style="font-size:11.5px; color:var(--text-muted);">Найдено объектов: <b>${lastSearchResults.length}</b></span>
        <button type="button" id="wm-nspd-search-kmz-all" class="wm-nspd-chip">📥 Все в KMZ</button>
      </div>`;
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
      html += `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin:12px 0 6px;">
        <span style="font-size:12px; font-weight:800;">⭐ Избранные объекты (${state.favorites.length})</span>
        <button type="button" id="wm-nspd-fav-kmz-all" class="wm-nspd-chip">📥 Все в KMZ</button>
      </div>`;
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

    body.querySelector('#wm-nspd-search-kmz-all')?.addEventListener('click', () => {
      exportItemsToKmz(lastSearchResults, 'nspd_search', 'Результаты поиска НСПД');
    });
    body.querySelector('#wm-nspd-fav-kmz-all')?.addEventListener('click', () => {
      exportItemsToKmz(state.favorites, 'nspd_favorites', 'Избранные участки НСПД');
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

  function getFilteredIntersectResults() {
    const q = (intersectState.textFilter || '').trim().toLowerCase();
    return (intersectState.results || []).filter(item => {
      if (intersectState.activeFilterCat !== 'all' && item.intersectCatId !== intersectState.activeFilterCat) {
        return false;
      }
      if (q) {
        const hay = `${item.cadNum || ''} ${item.title || ''} ${item.address || ''} ${item.categoryName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderIntersectTab(body) {
    const activeCats = new Set(state.intersectCategories);
    const hasPoly = !!(intersectState.rings && intersectState.rings.length);

    let html = `
      <div class="wm-nspd-btn-row" style="margin-top:0; margin-bottom:9px;">
        <button type="button" id="wm-nspd-poly-draw" class="wm-nspd-btn primary" style="flex:1;">⬠ Нарисовать</button>
        ${hasPoly ? `<button type="button" id="wm-nspd-poly-edit" class="wm-nspd-btn" title="Подвигать узлы и грани контура">✏️ Узлы</button>` : ''}
        <button type="button" id="wm-nspd-poly-view" class="wm-nspd-btn" title="Проверить всё в видимом окне карты">⬜ Экран</button>
        ${hasPoly ? `<button type="button" id="wm-nspd-poly-clear" class="wm-nspd-btn danger" title="Очистить контур и список">✕</button>` : ''}
      </div>

      <details class="wm-nspd-group" ${intersectState.showCatPicker ? 'open' : ''}>
        <summary id="wm-nspd-cat-summary">
          <span>⚙️ Что искать (${activeCats.size} из ${INTERSECT_CATEGORIES.length})</span>
          <span class="wm-nspd-group-meta"><span>▼</span></span>
        </summary>
        <div class="wm-nspd-group-list" style="padding:8px;">
          <div class="wm-nspd-hscroll" style="margin-bottom:4px;">
            <button type="button" class="wm-nspd-chip" data-ipreset="main">Основное</button>
            <button type="button" class="wm-nspd-chip" data-ipreset="all">Все (${INTERSECT_CATEGORIES.length})</button>
            <button type="button" class="wm-nspd-chip" data-ipreset="zu">Только ЗУ</button>
            <button type="button" class="wm-nspd-chip" data-ipreset="zones">ЗОУИТ и зоны</button>
          </div>
          <div class="wm-nspd-cat-grid">
            ${INTERSECT_CATEGORIES.map(c => `
              <label class="wm-nspd-cat-check">
                <input type="checkbox" class="wm-nspd-icat-chk" value="${c.id}" ${activeCats.has(c.id) ? 'checked' : ''}>
                <span>${c.icon} ${escapeHtml(c.short)}</span>
              </label>
            `).join('')}
          </div>
          ${hasPoly ? `<button type="button" id="wm-nspd-poly-rerun" class="wm-nspd-btn primary" style="width:100%; margin-top:8px;">🔄 Перепроверить контур</button>` : ''}
        </div>
      </details>
    `;

    if (hasPoly) {
      html += `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:12px; color:var(--text-muted); margin-bottom:8px;">
          <span>📍 <b>${escapeHtml(intersectState.sourceLabel)}</b> · ${formatArea(intersectState.areaSqM)}</span>
          ${!intersectState.isLoading ? `<button type="button" id="wm-nspd-poly-zoom" class="wm-nspd-chip" style="padding:3px 8px; font-size:11px;">🎯 К контуру</button>` : ''}
        </div>
      `;
    }

    if (intersectState.isLoading) {
      html += `<div class="wm-nspd-muted">⏳ Поиск всех пересекаемых объектов в НСПД…</div>`;
    } else if (intersectState.error) {
      html += `
        <div class="wm-nspd-card" style="border-color:rgba(239,68,68,0.4);">
          <div style="font-size:12.5px; color:var(--danger,#ef4444); margin-bottom:8px;">⚠️ ${escapeHtml(intersectState.error)}</div>
          ${hasPoly ? `<button type="button" id="wm-nspd-poly-fallback" class="wm-nspd-btn primary" style="width:100%;">📡 Попробовать GET-скан по точкам контура</button>` : ''}
        </div>
      `;
    } else if (!hasPoly) {
      html += `<div class="wm-nspd-muted">Нажмите <b>«⬠ Нарисовать полигон»</b>, чтобы очертить область на карте, либо нажмите <b>«⬠ Пересечения»</b> в карточке любого найденного участка или квартала.</div>`;
    } else if (!intersectState.results.length) {
      html += `<div class="wm-nspd-muted">Пересекаемых объектов в выбранных категориях не найдено.</div>`;
    } else {
      // Подсчёт по категориям для чипов-фильтров
      const counts = new Map();
      intersectState.results.forEach(r => {
        counts.set(r.intersectCatId, (counts.get(r.intersectCatId) || 0) + 1);
      });
      const filtered = getFilteredIntersectResults();
      const cadList = filtered.map(x => x.cadNum).filter(Boolean);

      if (intersectState.usedFallback) {
        html += `<div class="wm-nspd-hint" style="margin-bottom:6px;">ℹ️ Выполнен GET-скан по сетке точек внутри контура.</div>`;
      }

      html += `
        <div class="wm-nspd-hscroll">
          <button type="button" class="wm-nspd-chip ${intersectState.activeFilterCat === 'all' ? 'active' : ''}" data-ifilter="all">
            Все (${intersectState.results.length})
          </button>
          ${INTERSECT_CATEGORIES.filter(c => counts.has(c.id)).map(c => `
            <button type="button" class="wm-nspd-chip ${intersectState.activeFilterCat === c.id ? 'active' : ''}" data-ifilter="${c.id}">
              ${c.icon} ${escapeHtml(c.short)} (${counts.get(c.id)})
            </button>
          `).join('')}
        </div>

        <div class="wm-nspd-filter-bar">
          <div class="wm-nspd-input-wrap">
            <input type="text" id="wm-nspd-ires-filter" class="wm-nspd-input" placeholder="🔎 Фильтр по КН, адресу, названию..." value="${escapeHtml(intersectState.textFilter)}">
            ${intersectState.textFilter ? `<button type="button" id="wm-nspd-ires-clear" class="wm-nspd-input-clear">✕</button>` : ''}
          </div>
        </div>

        <div class="wm-nspd-btn-row" style="margin-top:0; margin-bottom:8px;">
          <button type="button" id="wm-nspd-ires-showmap" class="wm-nspd-btn" style="flex:1;">🗺️ Показать (${filtered.length})</button>
          ${cadList.length ? `<button type="button" id="wm-nspd-ires-copycads" class="wm-nspd-btn">📋 КН (${cadList.length})</button>` : ''}
          <button type="button" id="wm-nspd-ires-kmz" class="wm-nspd-btn">📥 KMZ</button>
        </div>
      `;

      if (!filtered.length) {
        html += `<div class="wm-nspd-muted">По фильтру объектов не найдено.</div>`;
      } else {
        html += filtered.map((item, idx) => {
          const areaRow = item.rows && item.rows.find(r => r.key.includes('area'));
          const sub = [item.address, areaRow ? areaRow.value : ''].filter(Boolean).join(' · ');
          return `
            <div class="wm-nspd-res-item" data-ires-idx="${idx}">
              <div style="min-width:0; flex:1;">
                <div style="font-weight:800; font-size:13px; color:var(--accent,#2563eb); word-break:break-word;">
                  <span class="wm-nspd-res-badge">${item.intersectCatIcon || ''} ${escapeHtml(item.intersectCatShort || '')}</span>
                  ${escapeHtml(item.title)}
                </div>
                ${sub ? `<div style="font-size:11.5px; color:var(--text-muted); margin-top:3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(sub)}</div>` : ''}
              </div>
              ${item.geometry ? `<button type="button" class="wm-nspd-btn" data-ires-fit="${idx}" title="Показать на карте" style="min-height:32px; padding:4px 8px;">🎯</button>` : ''}
            </div>
          `;
        }).join('');
      }
    }

    body.innerHTML = html;

    // Обработчики
    body.querySelector('#wm-nspd-poly-draw').onclick = startPolygonDraw;
    body.querySelector('#wm-nspd-poly-edit')?.addEventListener('click', startPolygonEdit);
    body.querySelector('#wm-nspd-poly-view').onclick = intersectCurrentViewport;
    body.querySelector('#wm-nspd-poly-clear')?.addEventListener('click', () => {
      clearIntersectArea();
      clearHighlight();
      intersectState.rings = null;
      intersectState.results = [];
      intersectState.error = null;
      renderIntersectTab(body);
    });
    body.querySelector('#wm-nspd-poly-zoom')?.addEventListener('click', () => {
      if (intersectState.rings) renderIntersectPolygonOnMap(intersectState.rings, true);
      if (isMobile) close();
    });
    body.querySelector('#wm-nspd-poly-rerun')?.addEventListener('click', () => {
      if (intersectState.rings) intersectPolygon(intersectState.rings, null, intersectState.sourceLabel);
    });
    body.querySelector('#wm-nspd-poly-fallback')?.addEventListener('click', intersectByWmsGridFallback);

    body.querySelector('#wm-nspd-cat-summary')?.addEventListener('click', () => {
      intersectState.showCatPicker = !intersectState.showCatPicker;
    });

    body.querySelectorAll('[data-ipreset]').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.ipreset;
        if (mode === 'all') state.intersectCategories = INTERSECT_CATEGORIES.map(c => c.id);
        else if (mode === 'main') state.intersectCategories = INTERSECT_CATEGORIES.filter(c => c.group === 'main').map(c => c.id);
        else if (mode === 'zu') state.intersectCategories = ['36368'];
        else if (mode === 'zones') state.intersectCategories = ['36940', '36946', '36947', '36945', '36992'];
        saveState();
        intersectState.showCatPicker = true;
        renderIntersectTab(body);
      };
    });

    body.querySelectorAll('.wm-nspd-icat-chk').forEach(chk => {
      chk.onchange = () => {
        const id = chk.value;
        const set = new Set(state.intersectCategories);
        if (chk.checked) set.add(id);
        else set.delete(id);
        state.intersectCategories = [...set];
        saveState();
        const sumSpan = body.querySelector('#wm-nspd-cat-summary span');
        if (sumSpan) sumSpan.textContent = `⚙️ Что искать (${set.size} из ${INTERSECT_CATEGORIES.length})`;
      };
    });

    body.querySelectorAll('[data-ifilter]').forEach(btn => {
      btn.onclick = () => {
        intersectState.activeFilterCat = btn.dataset.ifilter;
        const nextFiltered = getFilteredIntersectResults();
        highlightIntersectItems(nextFiltered.slice(0, 120));
        renderIntersectTab(body);
      };
    });

    const fInp = body.querySelector('#wm-nspd-ires-filter');
    if (fInp) {
      fInp.oninput = (e) => {
        intersectState.textFilter = e.target.value;
        const caret = e.target.selectionStart;
        renderIntersectTab(body);
        const next = body.querySelector('#wm-nspd-ires-filter');
        if (next) {
          next.focus();
          try { next.setSelectionRange(caret, caret); } catch (err) {}
        }
      };
    }
    body.querySelector('#wm-nspd-ires-clear')?.addEventListener('click', () => {
      intersectState.textFilter = '';
      renderIntersectTab(body);
    });

    const filteredNow = getFilteredIntersectResults();
    body.querySelector('#wm-nspd-ires-showmap')?.addEventListener('click', () => {
      highlightIntersectItems(filteredNow.slice(0, 120));
      if (isMobile) close();
    });
    body.querySelector('#wm-nspd-ires-copycads')?.addEventListener('click', () => {
      const text = filteredNow.map(x => x.cadNum).filter(Boolean).join('\n');
      if (text) copyText(text, 'Список КН');
    });
    body.querySelector('#wm-nspd-ires-kmz')?.addEventListener('click', () => {
      exportItemsToKmz(filteredNow, 'nspd_intersects', 'Пересекаемые объекты НСПД');
    });

    body.querySelectorAll('[data-ires-fit]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const it = filteredNow[parseInt(btn.dataset.iresFit, 10)];
        if (it && it.geometry) {
          highlightFeatureGeometry(it.geometry, true);
          if (isMobile) close();
        }
      };
    });
    body.querySelectorAll('[data-ires-idx]').forEach(row => {
      row.onclick = () => {
        const it = filteredNow[parseInt(row.dataset.iresIdx, 10)];
        if (it) selectRecord(it, true);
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
  function buildRawPreview(item) {
    if (!item || (!item.raw && !item.rawSearch)) return '';
    const shrinkGeom = (feat) => {
      if (!feat || typeof feat !== 'object') return feat;
      const copy = { ...feat };
      if (copy.geometry && copy.geometry.coordinates) {
        const coordLen = JSON.stringify(copy.geometry.coordinates).length;
        if (coordLen > 1200) {
          copy.geometry = {
            type: copy.geometry.type,
            coordinates: `[скрыто ${coordLen} симв. для скорости отрисовки — используйте «Копировать JSON»]`
          };
        }
      }
      return copy;
    };
    const payload = item.rawSearch
      ? { wms_getFeatureInfo: shrinkGeom(item.raw), geoportal_search: shrinkGeom(item.rawSearch) }
      : shrinkGeom(item.raw);
    return JSON.stringify(payload, null, 2);
  }

  function renderInfoTab(body) {
    const hasMultiKmz = !!(lastInspectResult && lastInspectResult.items && lastInspectResult.items.length > 1);
    let html = `
      <div class="wm-nspd-btn-row" style="margin-top:0; margin-bottom:10px;">
        <button type="button" id="wm-nspd-btn-inspect-center" class="wm-nspd-btn primary" style="flex:1;">🎯 Проверить центр экрана</button>
        ${hasMultiKmz ? `<button type="button" id="wm-nspd-btn-kmz-all" class="wm-nspd-btn" title="Сохранить все найденные объекты в один KMZ">📥 Все в KMZ</button>` : ''}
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
                ? item.rows.slice(0, 30).map(r => `
                    <div class="wm-nspd-prop-row">
                      <span class="wm-nspd-prop-k">${escapeHtml(r.label)}</span>
                      <span class="wm-nspd-prop-v">${escapeHtml(r.value)}</span>
                    </div>
                  `).join('')
                : `<div class="wm-nspd-muted" style="padding:8px;">Нет детальных атрибутов</div>`
              }
            </div>
            ${(item.raw || item.rawSearch) ? `
              <details class="wm-nspd-raw-details">
                <summary>
                  <span>🧬 Сырой ответ НСПД (без парсинга)</span>
                  <span>▼</span>
                </summary>
                <div class="wm-nspd-raw-body">
                  <button type="button" class="wm-nspd-btn" data-copy-raw="${idx}" style="min-height:28px; padding:3px 9px; font-size:11px;">📋 Копировать полный JSON</button>
                  <pre class="wm-nspd-raw-pre">${escapeHtml(buildRawPreview(item))}</pre>
                </div>
              </details>
            ` : ''}
            <div class="wm-nspd-btn-row">
              ${item.cadNum ? `<button type="button" class="wm-nspd-btn primary" data-copy-cad="${idx}">📋 КН</button>` : ''}
              ${item.geometry ? `<button type="button" class="wm-nspd-btn" data-fit-item="${idx}">🎯 К объекту</button>` : ''}
              ${(item.geometry && (item.geometry.type === 'Polygon' || item.geometry.type === 'MultiPolygon')) ? `<button type="button" class="wm-nspd-btn" data-intersect-item="${idx}" title="Найти все объекты, которые пересекает этот полигон">⬠ Пересечения</button>` : ''}
              ${(item.geometry || item.cadNum) ? `<button type="button" class="wm-nspd-btn" data-kmz-item="${idx}" title="Сохранить участок в файл KMZ">📥 KMZ</button>` : ''}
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
    body.querySelector('#wm-nspd-btn-kmz-all')?.addEventListener('click', () => {
      if (lastInspectResult && lastInspectResult.items) {
        exportItemsToKmz(lastInspectResult.items, 'nspd_inspect', 'Объекты НСПД');
      }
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
    body.querySelectorAll('[data-intersect-item]').forEach(btn => {
      btn.onclick = () => {
        const it = lastInspectResult.items[parseInt(btn.dataset.intersectItem, 10)];
        if (it) intersectFromFeatureItem(it);
      };
    });
    body.querySelectorAll('[data-kmz-item]').forEach(btn => {
      btn.onclick = () => {
        const it = lastInspectResult.items[parseInt(btn.dataset.kmzItem, 10)];
        if (it) exportItemsToKmz([it], it.cadNum || it.title, it.title || 'Участок НСПД');
      };
    });
    body.querySelectorAll('[data-copy-raw]').forEach(btn => {
      btn.onclick = () => {
        const it = lastInspectResult.items[parseInt(btn.dataset.copyRaw, 10)];
        if (!it || (!it.raw && !it.rawSearch)) return;
        const full = it.rawSearch
          ? { wms_getFeatureInfo: it.raw, geoportal_search: it.rawSearch }
          : it.raw;
        copyText(JSON.stringify(full, null, 2), 'Сырой JSON');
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
    if (isDrawingPolygon) return false;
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
    if (isDrawingPolygon) {
      cancelPolygonDraw();
      return true;
    }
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
    if (isDrawingPolygon) stopPolygonDrawInternal();
    if (inspectAbortCtl) inspectAbortCtl.abort();
    if (searchAbortCtl) searchAbortCtl.abort();
    if (intersectAbortCtl) intersectAbortCtl.abort();
    clearIntersectArea();
    if (drawBarEl) { drawBarEl.remove(); drawBarEl = null; }
    clearTimeout(zoomDebounceTimer);
    clearTimeout(statusTimer);

    if (map) {
      map.off('click', onMapClick);
      map.off('zoomend', onMapZoomEnd);
      if (compositeOverlayLayer && map.hasLayer(compositeOverlayLayer)) {
        map.removeLayer(compositeOverlayLayer);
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
    compositeOverlayLayer = null;
    clearCompositeImgCache();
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
      return state.activeOverlays.includes(sId);
    },

    getActiveLayers: () => [...state.activeOverlays],

    setBaseLayer: setBasemap,
    getBaseLayer: () => state.activeBasemap,

    applyPreset,
    disableAll: disableAllOverlays,
    reloadMissingTiles,

    queryAt,
    inspectAt,
    search,
    intersectPolygon,
    startPolygonDraw,
    startPolygonEdit,
    cancelPolygonDraw,

    isDrawing: () => isDrawingPolygon,
    getIntersectCategories: () => INTERSECT_CATEGORIES.map(x => ({
      ...x,
      wmsIds: Array.isArray(x.wmsIds) ? [...x.wmsIds] : []
    })),
    clearHighlight,
    exportKmz: exportItemsToKmz,
    buildKml: buildKmlDocument,

    getCatalog: () => OVERLAY_CATALOG.map(x => ({ ...x })),
    getBaseCatalog: () => BASEMAP_CATALOG.map(x => ({ ...x })),
    getPresets: () => PRESETS.map(p => ({ ...p, layers: [...p.layers] }))
  };

  WM.nspd = WM.cadastre;
})();