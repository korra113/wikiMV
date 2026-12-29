(function () {
  const WM = (window.WM = window.WM || {});
  const STORAGE_KEY = 'wm_custom_tile_maps_v1';
  const OVERLAY_ACTIVE_PREFIX = 'wm_ctm_ov_on_';

  const $ = (id) => document.getElementById(id);

  let mapRef = null;
  let BingLayerClass = null;
  let YandexLayerClass = null;
  let commonTileOpts = {};
  let worldBoundsRef = null;

  let customMaps = [];
  const overlayLayerInstances = new Map(); // id -> { name, layer, item }
  const availabilityResults = new Map();   // id -> { status, text }

  let modalEditorCtrl = null;
  let embeddedEditorCtrl = null;

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  function toast(msg, ms = 2400) {
    if (WM.ui && WM.ui.showToast) WM.ui.showToast(msg, ms);
  }

  // =========================================================================
  // ИНЪЕКЦИЯ СТИЛЕЙ (с поддержкой light / dark / night-vision через CSS-переменные)
  // =========================================================================
  function ensureStyles() {
    if (document.getElementById('wm-custom-tile-maps-style')) return;
    const st = document.createElement('style');
    st.id = 'wm-custom-tile-maps-style';
    st.textContent = `
      .ctm-settings-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 10px 12px;
        margin-bottom: 10px;
        border-radius: 10px;
        background: var(--bg-secondary);
        border: 1.5px dashed var(--accent, #3b82f6);
      }
      .ctm-settings-banner-info {
        min-width: 160px;
        flex: 1 1 160px;
      }
      .ctm-settings-banner-title {
        font-weight: 700;
        font-size: 13px;
        display: block;
        color: var(--text-main);
      }
      .ctm-settings-banner-actions {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
      }
      .ctm-url-input-row {
        display: flex;
        gap: 6px;
        align-items: stretch;
      }
      .ctm-url-input-row .styled-input {
        flex: 1;
        min-width: 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
      }
      .ctm-hypotheses-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 8px;
      }
      .ctm-hyp-card {
        display: flex;
        flex-direction: column;
        gap: 3px;
        width: 100%;
        text-align: left;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1.5px solid var(--border);
        background: var(--bg-secondary);
        color: var(--text-main);
        cursor: pointer;
        transition: border-color 0.15s ease, background 0.15s ease;
      }
      .ctm-hyp-card:hover {
        border-color: var(--accent, #3b82f6);
      }
      .ctm-hyp-card.active {
        border-color: var(--accent, #3b82f6);
        background: var(--accent-bg, rgba(59, 130, 246, 0.12));
      }
      .ctm-hyp-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 12px;
        font-weight: 700;
      }
      .ctm-hyp-badges {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px;
        flex-shrink: 0;
      }
      .ctm-pill {
        font-size: 10px;
        font-weight: 700;
        padding: 2px 6px;
        border-radius: 999px;
        background: var(--bg-primary);
        border: 1px solid var(--border);
        color: var(--text-muted);
        white-space: nowrap;
      }
      .ctm-pill.ok { color: #15803d; background: #dcfce7; border-color: #86efac; }
      .ctm-pill.err { color: #dc2626; background: #fee2e2; border-color: #fca5a5; }
      .ctm-pill.conf { color: var(--accent, #3b82f6); background: var(--accent-bg); border-color: var(--accent); }
      [data-theme="dark"] .ctm-pill.ok { color: #86efac; background: #052e16; border-color: #166534; }
      [data-theme="dark"] .ctm-pill.err { color: #fca5a5; background: #450a0a; border-color: #991b1b; }
      .ctm-hyp-reason {
        font-size: 11px;
        color: var(--text-muted);
        line-height: 1.35;
      }
      .ctm-hyp-tpl {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 10.5px;
        color: var(--text-main);
        opacity: 0.88;
        word-break: break-all;
      }
      .ctm-token-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 5px;
      }
      .ctm-token-chip {
        font-family: ui-monospace, monospace;
        font-size: 11px;
        font-weight: 700;
        padding: 3px 8px;
        border-radius: 6px;
        border: 1px solid var(--border);
        background: var(--bg-secondary);
        color: var(--accent, #3b82f6);
        cursor: pointer;
        transition: background 0.12s ease, border-color 0.12s ease;
      }
      .ctm-token-chip:hover {
        background: var(--accent-bg);
        border-color: var(--accent, #3b82f6);
      }
      .ctm-preview-box {
        margin-top: 10px;
        padding: 10px;
        border-radius: 10px;
        background: var(--bg-secondary);
        border: 1px solid var(--border);
      }
      .ctm-preview-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }
      .ctm-preview-title {
        font-size: 12px;
        font-weight: 700;
        color: var(--text-main);
      }
      .ctm-preview-src-btns {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .ctm-mini-btn {
        font-size: 10.5px;
        font-weight: 600;
        padding: 3px 7px;
        border-radius: 6px;
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-main);
        cursor: pointer;
      }
      .ctm-mini-btn.active {
        border-color: var(--accent, #3b82f6);
        background: var(--accent-bg);
        color: var(--accent, #3b82f6);
      }
      .ctm-mosaic-wrap {
        display: flex;
        justify-content: center;
      }
      .ctm-mosaic-grid {
        display: grid;
        grid-template-columns: repeat(3, 72px);
        grid-template-rows: repeat(3, 72px);
        gap: 1px;
        background: var(--border);
        border: 1.5px solid var(--border-strong);
        border-radius: 8px;
        overflow: hidden;
      }
      .ctm-mosaic-cell {
        position: relative;
        width: 72px;
        height: 72px;
        background: var(--bg-primary);
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .ctm-mosaic-cell.center {
        outline: 2px solid var(--accent, #3b82f6);
        outline-offset: -2px;
        z-index: 2;
      }
      .ctm-mosaic-cell img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .ctm-mosaic-cell-err {
        font-size: 10px;
        color: var(--danger, #ef4444);
        font-weight: 700;
        text-align: center;
        padding: 2px;
      }
      .ctm-preview-status {
        margin-top: 6px;
        font-size: 11px;
        color: var(--text-muted);
        text-align: center;
        line-height: 1.35;
      }
      .ctm-sub-warn {
        margin-top: 6px;
        padding: 6px 8px;
        border-radius: 6px;
        background: var(--warning-bg);
        border: 1px solid var(--warning-text);
        color: var(--warning-text);
        font-size: 11px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ctm-grid-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }
      .ctm-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }
      .ctm-grid-2 > *,
      .ctm-grid-3 > * {
        min-width: 0;
      }
      @media (max-width: 480px) {
        .ctm-grid-2 {
          grid-template-columns: minmax(0, 1fr);
        }
        .ctm-grid-3 {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .ctm-manager-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ctm-manager-card {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 10px 12px;
        border-radius: 10px;
        background: var(--bg-secondary);
        border: 1px solid var(--border);
      }
      .ctm-manager-card.is-active {
        border-color: var(--accent, #3b82f6);
        background: var(--accent-bg);
      }
      .ctm-manager-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px 8px;
      }
      .ctm-manager-title {
        font-weight: 700;
        font-size: 13.5px;
        color: var(--text-main);
        flex: 1 1 140px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ctm-manager-url {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 10.5px;
        color: var(--text-muted);
        word-break: break-all;
        line-height: 1.35;
      }
      .ctm-manager-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 6px;
      }
      .ctm-manager-actions {
        display: flex;
        gap: 5px;
        flex-wrap: wrap;
      }
      .ctm-act-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11.5px;
        padding: 5px 8px;
        border-radius: 6px;
        border: 1px solid var(--border);
        background: var(--bg-primary);
        color: var(--text-main);
        cursor: pointer;
        transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
      }
      .ctm-act-btn:hover {
        border-color: var(--accent, #3b82f6);
        background: var(--accent-bg);
      }
      .ctm-act-btn.danger {
        color: var(--danger, #ef4444);
      }
      .ctm-act-btn.danger:hover {
        background: var(--danger-bg);
        border-color: var(--danger, #ef4444);
      }
      .ctm-act-btn.primary {
        border-color: var(--accent, #3b82f6);
        color: var(--accent, #3b82f6);
        font-weight: 700;
      }
      [data-theme="night-vision"] .ctm-settings-banner,
      [data-theme="night-vision"] .ctm-hyp-card,
      [data-theme="night-vision"] .ctm-preview-box,
      [data-theme="night-vision"] .ctm-manager-card {
        background: #120303;
        border-color: #3b0707;
      }
      [data-theme="night-vision"] .ctm-hyp-card.active,
      [data-theme="night-vision"] .ctm-manager-card.is-active {
        border-color: #ef4444;
        background: rgba(239, 68, 68, 0.16);
      }
      [data-theme="night-vision"] .ctm-pill,
      [data-theme="night-vision"] .ctm-mini-btn,
      [data-theme="night-vision"] .ctm-act-btn,
      [data-theme="night-vision"] .ctm-mosaic-cell {
        background: #050101;
        border-color: #5c0f0f;
        color: #f87171;
      }
    `;
    document.head.appendChild(st);
  }

  // =========================================================================
  // ГЕОМАТЕМАТИКА ТАЙЛОВ (XYZ / TMS / QUADKEY / YANDEX EPSG:3395)
  // =========================================================================
  function tileToQuadkey(x, y, z) {
    let q = '';
    for (let i = z; i > 0; i--) {
      let digit = 0;
      const mask = 1 << (i - 1);
      if ((x & mask) !== 0) digit += 1;
      if ((y & mask) !== 0) digit += 2;
      q += digit;
    }
    return q;
  }

  function quadkeyToTile(qk) {
    const z = qk.length;
    let x = 0;
    let y = 0;
    for (let i = z; i > 0; i--) {
      const mask = 1 << (i - 1);
      const ch = qk[z - i];
      if (ch === '1') x |= mask;
      else if (ch === '2') y |= mask;
      else if (ch === '3') { x |= mask; y |= mask; }
    }
    return { z, x, y };
  }

  function tileToLatLng(x, y, z, projection = 'xyz') {
    const n = Math.pow(2, z);
    if (!isFinite(n) || n <= 0) return { lat: 0, lng: 0 };

    if (projection === 'yandex' && window.L && L.CRS && L.CRS.EPSG3395) {
      const ll = L.CRS.EPSG3395.pointToLatLng(L.point((x + 0.5) * 256, (y + 0.5) * 256), z);
      return { lat: ll.lat, lng: ll.lng };
    }

    const yUse = projection === 'tms' ? (n - 1 - y) : y;
    const lng = ((x + 0.5) / n) * 360 - 180;
    const mercN = Math.PI - (2 * Math.PI * (yUse + 0.5)) / n;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(mercN) - Math.exp(-mercN)));
    return { lat, lng };
  }

  function latLngToTile(lat, lng, z, projection = 'xyz') {
    const n = Math.pow(2, z);
    if (projection === 'yandex' && window.L && L.CRS && L.CRS.EPSG3395) {
      const pt = L.CRS.EPSG3395.latLngToPoint(L.latLng(lat, lng), z);
      return {
        z,
        x: Math.max(0, Math.min(n - 1, Math.floor(pt.x / 256))),
        y: Math.max(0, Math.min(n - 1, Math.floor(pt.y / 256)))
      };
    }

    const x = Math.max(0, Math.min(n - 1, Math.floor(((lng + 180) / 360) * n)));
    const latRad = Math.max(-85.05112878, Math.min(85.05112878, lat)) * (Math.PI / 180);
    const yXyz = Math.max(
      0,
      Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n))
    );
    const y = projection === 'tms' ? (n - 1 - yXyz) : yXyz;
    return { z, x, y };
  }

  function formatCoordsShort(ll) {
    if (!ll || !isFinite(ll.lat) || !isFinite(ll.lng)) return '';
    const ns = ll.lat >= 0 ? 'с.ш.' : 'ю.ш.';
    const ew = ll.lng >= 0 ? 'в.д.' : 'з.д.';
    return `${Math.abs(ll.lat).toFixed(3)}° ${ns}, ${Math.abs(ll.lng).toFixed(3)}° ${ew}`;
  }

  // Собирает конкретный URL для XYZ (или raw y для yandex)
  function buildTileUrl(templateUrl, coords, subdomains, projection) {
    const { z, x, y } = coords;
    const n = Math.pow(2, z);
    const yTms = n - 1 - y;
    const q = tileToQuadkey(x, y, z);

    let s = 'a';
    if (Array.isArray(subdomains) && subdomains.length) {
      s = subdomains[Math.abs(x + y) % subdomains.length];
    }

    return String(templateUrl || '')
      .replace(/\{z\}/gi, String(z))
      .replace(/\{x\}/gi, String(x))
      .replace(/\{-y\}/gi, String(yTms))
      .replace(/\{y\}/gi, projection === 'tms' && !/\{-y\}/i.test(templateUrl) ? String(yTms) : String(y))
      .replace(/\{q\}/gi, q)
      .replace(/\{s\}/gi, s);
  }

  // =========================================================================
  // УМНЫЙ ПАРСЕР ССЫЛКИ НА 1 ТАЙЛ И ГЕНЕРАТОР ГИПОТЕЗ
  // =========================================================================
  function extractUrlFromText(raw) {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.trim();
    // Вытаскиваем URL, если вставлен фрагмент HTML/JSON/CSS
    const match = s.match(/(?:https?:)?\/\/[^\s"'<>`\\)]+/i);
    if (match) s = match[0];
    s = s.replace(/^['"<]+|['">]+$/g, '').trim();
    if (s.startsWith('//')) s = 'https:' + s;
    return s;
  }

  function detectSubdomain(hostname) {
    if (!hostname) return { hostTpl: hostname, subdomains: [], origSub: null };
    const parts = hostname.split('.');
    if (parts.length < 3) return { hostTpl: hostname, subdomains: [], origSub: null };

    const first = parts[0].toLowerCase();
    // Защита от ложных замен на AWS S3 (s3.amazonaws.com) и версионных хостов (v1., api., cdn.)
    if (first === 's3' || /^v\d+$/.test(first) || first === 'www') {
      return { hostTpl: hostname, subdomains: [], origSub: null };
    }

    // 1. Одиночная буква: a.tile..., b.tile..., c.tile..., d.tile...
    if (/^[a-d]$/.test(first)) {
      const subs = first === 'd' ? ['a', 'b', 'c', 'd'] : ['a', 'b', 'c'];
      parts[0] = '{s}';
      return { hostTpl: parts.join('.'), subdomains: subs, origSub: first };
    }

    // 2. Двухзначные числа: 01..04 (как у Народной карты Яндекса)
    if (/^0[1-4]$/.test(first)) {
      parts[0] = '{s}';
      return { hostTpl: parts.join('.'), subdomains: ['01', '02', '03', '04'], origSub: first };
    }

    // 3. Префикс + буква: tile-a, s-b, cdn-c
    const mAlpha = first.match(/^([a-z]+[-_])([a-d])$/);
    if (mAlpha) {
      const subs = mAlpha[2] === 'd' ? ['a', 'b', 'c', 'd'] : ['a', 'b', 'c'];
      parts[0] = `${mAlpha[1]}{s}`;
      return { hostTpl: parts.join('.'), subdomains: subs, origSub: mAlpha[2] };
    }

    // 4. Префикс + цифра: mt0..3, t0..3, khm0..3, s1..4, tile1..4
    const mNum = first.match(/^([a-z-]+?)(\d)$/);
    if (mNum) {
      const prefix = mNum[1];
      const digit = parseInt(mNum[2], 10);
      if (digit <= 4) {
        const zeroBased = (digit === 0 || ['mt', 't', 'khm', 'khms', 'otile', 'vec', 'p'].includes(prefix));
        const subs = zeroBased ? ['0', '1', '2', '3'] : ['1', '2', '3', '4'];
        parts[0] = `${prefix}{s}`;
        return { hostTpl: parts.join('.'), subdomains: subs, origSub: String(digit) };
      }
    }

    return { hostTpl: hostname, subdomains: [], origSub: null };
  }

  function guessMapName(urlObj, fallback = 'Своя карта') {
    if (!urlObj) return fallback;
    const skipWords = new Set([
      'tile', 'tiles', 'vt', 'mapserver', 'rest', 'services', 'arcgis', 'wmts',
      'tms', 'layer', 'layers', 'mercator', 'webmercator', 'web', 'api', 'v1', 'v2',
      'v3', 'png', 'jpg', 'jpeg', 'webp', 'row', 'col', 'img', 'maps', 'map'
    ]);
    const segs = urlObj.pathname.split('/').filter(Boolean);
    for (let i = segs.length - 1; i >= 0; i--) {
      let s = segs[i].replace(/\.[a-z0-9]+$/i, '').replace(/\{[^}]+\}/g, '');
      if (!s || /^\d+$/.test(s) || /^[\d_-]+$/.test(s)) continue;
      if (/^[zxy]\d+$/i.test(s) || /^row\d+$/i.test(s) || /^col\d+$/i.test(s)) continue;
      if (/^[arhq][0-3]{4,}$/i.test(s)) continue;
      const lower = s.toLowerCase();
      if (skipWords.has(lower)) continue;
      s = s.replace(/[_-]+/g, ' ').trim();
      if (s.length >= 2) {
        return s.charAt(0).toUpperCase() + s.slice(1);
      }
    }
    const hostParts = urlObj.hostname
      .replace(/\{s\}/g, '')
      .split('.')
      .filter(p => p && p.length > 2 && !['com', 'org', 'net', 'ru', 'me', 'io', 'tiles', 'tile', 'maps', 'map', 'core'].includes(p.toLowerCase()));
    if (hostParts.length) {
      const main = hostParts[0];
      return main.charAt(0).toUpperCase() + main.slice(1);
    }
    return fallback;
  }

  function parseSubdomainsInput(str) {
    if (!str) return [];
    const cleaned = String(str).trim();
    if (!cleaned) return [];
    if (cleaned.includes(',')) {
      return cleaned.split(',').map(s => s.trim()).filter(Boolean);
    }
    return cleaned.split('').filter(c => !/\s/.test(c));
  }

  function normalizeExistingTemplate(urlStr) {
    let tpl = urlStr;
    let subdomains = [];

    // {switch:a,b,c}
    tpl = tpl.replace(/\{switch:([^}]+)\}/gi, (_, list) => {
      subdomains = list.split(',').map(s => s.trim()).filter(Boolean);
      return '{s}';
    });
    // {0-3} или {a-c}
    tpl = tpl.replace(/\{([a-z0-9])-([a-z0-9])\}/gi, (_, a, b) => {
      if (/\d/.test(a) && /\d/.test(b)) {
        for (let i = +a; i <= +b; i++) subdomains.push(String(i));
      } else {
        for (let c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) subdomains.push(String.fromCharCode(c));
      }
      return '{s}';
    });
    // [abc] в хосте
    tpl = tpl.replace(/\[([a-z0-9]{2,6})\]/i, (_, chars) => {
      subdomains = chars.split('');
      return '{s}';
    });

    tpl = tpl
      .replace(/\{zoom\}/gi, '{z}')
      .replace(/\{Z\}/g, '{z}')
      .replace(/\{X\}/g, '{x}')
      .replace(/\{Y\}/g, '{y}')
      .replace(/\{-Y\}/g, '{-y}')
      .replace(/\{S\}/g, '{s}')
      .replace(/\{Q\}|\{quadkey\}/gi, '{q}');

    return { tpl, subdomains };
  }

  function parseTileUrlSmart(rawInput) {
    const cleaned = extractUrlFromText(rawInput);
    if (!cleaned) {
      return { ok: false, error: 'Вставьте ссылку на тайл или шаблон URL', hypotheses: [] };
    }

    let urlObj;
    try {
      // Временно заменяем фигурные скобки, чтобы new URL() не споткнулся
      const safeForUrl = cleaned.replace(/\{/g, '__LB__').replace(/\}/g, '__RB__').replace(/\[/g, '__LS__').replace(/\]/g, '__RS__');
      urlObj = new URL(safeForUrl);
    } catch (e) {
      return { ok: false, error: 'Некорректный URL (проверьте начало https://...)', hypotheses: [] };
    }

    const restore = (s) => s.replace(/__LB__/g, '{').replace(/__RB__/g, '}').replace(/__LS__/g, '[').replace(/__RS__/g, ']');
    const rawHref = restore(urlObj.href);

    // Проверка на WMS GetMap (BBOX)
    if (/bbox=/i.test(rawHref) && !/\{z\}/i.test(rawHref)) {
      return {
        ok: false,
        error: 'Похоже на WMS-запрос с BBOX (рамкой координат). Для тайловых карт нужна ссылка вида z/x/y или WMTS.',
        hypotheses: []
      };
    }

    const rawHostname = restore(urlObj.hostname);
    const subInfo = detectSubdomain(rawHostname);
    const hasTemplateTags = /\{(?:-?[xyzsq]|zoom|switch:[^}]+|[a-z0-9]-[a-z0-9]|quadkey)\}/i.test(rawHref) || /\[[a-z0-9]{2,6}\]/i.test(rawHostname);

    // -----------------------------------------------------------------------
    // ВЕТКА 1: ПОЛЬЗОВАТЕЛЬ УЖЕ ВСТАВИЛ ШАБЛОН С ПЛЕЙСХОЛДЕРАМИ
    // -----------------------------------------------------------------------
    if (hasTemplateTags) {
      const { tpl, subdomains: parsedSubs } = normalizeExistingTemplate(rawHref);
      const finalSubs = parsedSubs.length ? parsedSubs : (tpl.includes('{s}') ? ['a', 'b', 'c'] : []);
      const isYandex = /yandex/i.test(tpl);
      const isTms = /\{-y\}/i.test(tpl);
      const isQuad = /\{q\}/i.test(tpl);

      const primaryProj = isQuad ? 'quadkey' : (isYandex ? 'yandex' : (isTms ? 'tms' : 'xyz'));
      const mapCenter = mapRef ? mapRef.getCenter() : { lat: 55.75124, lng: 37.61842 };
      const mapZoom = mapRef ? Math.min(18, Math.max(4, Math.round(mapRef.getZoom()))) : 13;

      const hyp = {
        id: 'tpl_main',
        label: primaryProj === 'quadkey'
          ? 'Шаблон Quadkey (Bing)'
          : (primaryProj === 'yandex' ? 'Шаблон Яндекс (EPSG:3395)' : (primaryProj === 'tms' ? 'Шаблон TMS ({-y})' : 'Готовый шаблон XYZ')),
        confidence: 96,
        reason: 'Обнаружены готовые подстановки координат в ссылке.',
        templateUrl: tpl,
        projection: primaryProj,
        subdomains: finalSubs,
        sampleTile: latLngToTile(mapCenter.lat, mapCenter.lng, mapZoom, primaryProj),
        testPoint: { lat: mapCenter.lat, lng: mapCenter.lng, z: mapZoom },
        suggestedName: guessMapName(urlObj)
      };

      const hyps = [hyp];
      if (primaryProj === 'xyz' && !isQuad) {
        hyps.push({
          ...hyp,
          id: 'tpl_tms',
          label: 'Альтернатива: TMS (перевёрнутый Y)',
          confidence: 45,
          reason: 'Если ряды карты идут с юга на север — выберите этот вариант.',
          templateUrl: tpl.replace(/\{y\}/gi, '{-y}'),
          projection: 'tms'
        });
      }
      if (primaryProj === 'yandex') {
        hyps.push({
          ...hyp,
          id: 'tpl_xyz',
          label: 'Стандартный Web Mercator (EPSG:3857)',
          confidence: 55,
          reason: 'Если карта смещена по вертикали — попробуйте стандартную проекцию.',
          projection: 'xyz'
        });
      }

      return { ok: true, hypotheses: hyps, origHost: rawHostname, subInfo };
    }

    // -----------------------------------------------------------------------
    // ВЕТКА 2: ОДИНОЧНАЯ ССЫЛКА НА 1 КОНКРЕТНЫЙ ТАЙЛ
    // -----------------------------------------------------------------------
    const hypotheses = [];
    const baseScheme = urlObj.protocol + '//';
    const portPart = urlObj.port ? ':' + urlObj.port : '';
    const hostWithSub = subInfo.hostTpl + portPart;
    const hostLiteral = rawHostname + portPart;
    const useHost = subInfo.subdomains.length ? hostWithSub : hostLiteral;
    const subs = subInfo.subdomains;

    const lowerHref = rawHref.toLowerCase();
    const isArcgisHint = /mapserver\/tile|arcgis|wmts/i.test(lowerHref);
    const isNakarteHint = /nakarte|\/tms\//i.test(lowerHref);
    const isYandexHint = /yandex/i.test(lowerHref);
    const mapCenter = mapRef ? mapRef.getCenter() : null;

    // Утилита оценки географической правдоподобности (Z, X, Y) и добавления гипотезы
    const pushTileHypothesis = ({ id, label, baseScore, reason, templatePathAndSearch, z, x, y, projection }) => {
      const n = Math.pow(2, z);
      if (z < 0 || z > 22 || x < 0 || y < 0 || x >= n || y >= n) return;

      const ll = tileToLatLng(x, y, z, projection);
      let score = baseScore;
      let extraNote = '';

      // Полюс / Антарктида (|lat| > 78°) при зуме >= 6 — почти всегда признак перепутанного TMS / осей
      if (z >= 6 && Math.abs(ll.lat) > 78) {
        score -= 35;
        extraNote = ' (попадает в приполярную зону!)';
      } else if (z >= 4 && ll.lat < -60) {
        score -= 22;
        extraNote = ' (Южный океан — проверьте, не TMS ли это)';
      } else if (ll.lat >= 25 && ll.lat <= 72 && ll.lng >= -20 && ll.lng <= 180) {
        score += 8;
      }

      if (mapCenter && isFinite(mapCenter.lat)) {
        const dLat = Math.abs(ll.lat - mapCenter.lat);
        const dLng = Math.abs(ll.lng - mapCenter.lng);
        if (dLat < 8 && dLng < 12) score += 10;
      }

      const tpl = baseScheme + useHost + templatePathAndSearch;
      const yXyz = projection === 'tms' ? (n - 1 - y) : y;

      hypotheses.push({
        id,
        label,
        confidence: Math.max(5, Math.min(99, Math.round(score))),
        reason: `${reason} → z${z}, ${formatCoordsShort(ll)}${extraNote}`,
        templateUrl: tpl,
        projection,
        subdomains: subs,
        sampleTile: { z, x, y: yXyz, rawY: y },
        testPoint: { lat: ll.lat, lng: ll.lng, z: Math.max(4, Math.min(18, z)) },
        suggestedName: guessMapName(urlObj)
      });
    };

    // 2A. Проверка Query-параметров (?z=...&x=...&y=... или WMTS TILEMATRIX/TILEROW/TILECOL)
    const rawSearch = restore(urlObj.search);
    const rawPathname = restore(urlObj.pathname);
    if (rawSearch) {
      const zMatch = rawSearch.match(/([?&](?:z|zoom|level|tilematrix|zlevel)=)(?:[a-z0-9_:-]+:)?(\d{1,2})(?=&|$)/i);
      const xMatch = rawSearch.match(/([?&](?:x|col|tilecol|tx)=)(\d{1,7})(?=&|$)/i);
      const yMatch = rawSearch.match(/([?&](?:y|row|tilerow|ty)=)(\d{1,7})(?=&|$)/i);
      const qMatch = rawSearch.match(/([?&](?:q|quadkey|quad|qk)=)([0-3]{3,22})(?=&|$)/i);

      if (qMatch) {
        const qk = qMatch[2];
        const decoded = quadkeyToTile(qk);
        const searchTpl = rawSearch.replace(qMatch[0], `${qMatch[1]}{q}`);
        const ll = tileToLatLng(decoded.x, decoded.y, decoded.z, 'xyz');
        hypotheses.push({
          id: 'q_quadkey',
          label: 'Quadkey в параметрах запроса',
          confidence: 95,
          reason: `Параметр ${qMatch[1]} распознан как Quadkey (${qk}) → z${decoded.z}, ${formatCoordsShort(ll)}`,
          templateUrl: baseScheme + useHost + rawPathname + searchTpl,
          projection: 'quadkey',
          subdomains: subs,
          sampleTile: { z: decoded.z, x: decoded.x, y: decoded.y },
          testPoint: { lat: ll.lat, lng: ll.lng, z: decoded.z },
          suggestedName: guessMapName(urlObj)
        });
      } else if (zMatch && xMatch && yMatch) {
        const z = parseInt(zMatch[2], 10);
        const x = parseInt(xMatch[2], 10);
        const y = parseInt(yMatch[2], 10);

        const searchXyz = rawSearch
          .replace(/([?&](?:z|zoom|level|tilematrix|zlevel)=)(?:[a-z0-9_:-]+:)?\d{1,2}(?=&|$)/i, '$1{z}')
          .replace(/([?&](?:x|col|tilecol|tx)=)\d{1,7}(?=&|$)/i, '$1{x}')
          .replace(/([?&](?:y|row|tilerow|ty)=)\d{1,7}(?=&|$)/i, '$1{y}');

        const searchTms = searchXyz.replace(/\{y\}/g, '{-y}');

        if (isYandexHint) {
          pushTileHypothesis({
            id: 'q_yandex',
            label: 'Яндекс (EPSG:3395)',
            baseScore: 93,
            reason: 'Обнаружены параметры x, y, z и домен Яндекс',
            templatePathAndSearch: rawPathname + searchXyz,
            z, x, y,
            projection: 'yandex'
          });
        }

        pushTileHypothesis({
          id: 'q_xyz',
          label: 'Параметры запроса XYZ (EPSG:3857)',
          baseScore: isYandexHint ? 62 : 90,
          reason: 'Найдены параметры z, x, y в строке запроса',
          templatePathAndSearch: rawPathname + searchXyz,
          z, x, y,
          projection: 'xyz'
        });

        pushTileHypothesis({
          id: 'q_tms',
          label: 'Параметры запроса TMS ({-y})',
          baseScore: isNakarteHint ? 88 : 50,
          reason: 'Инвертированный по вертикали Y (TMS)',
          templatePathAndSearch: rawPathname + searchTms,
          z, x, y,
          projection: 'tms'
        });
      }
    }

    // 2B. Проверка Quadkey в пути / имени файла (например Bing .../tiles/a1203012312.jpeg)
    const segs = rawPathname.split('/');
    for (let i = segs.length - 1; i >= 0; i--) {
      const seg = segs[i];
      if (!seg) continue;
      const mQuad = seg.match(/^([arhq]?)([0-3]{5,22})(\.[a-z0-9]+)?$/i);
      if (mQuad) {
        const prefix = mQuad[1] || '';
        const qk = mQuad[2];
        const ext = mQuad[3] || '';
        const decoded = quadkeyToTile(qk);
        const segsCopy = [...segs];
        segsCopy[i] = `${prefix}{q}${ext}`;
        const ll = tileToLatLng(decoded.x, decoded.y, decoded.z, 'xyz');
        hypotheses.push({
          id: 'path_quadkey',
          label: 'Bing / Quadkey в пути',
          confidence: /virtualearth|bing/i.test(lowerHref) ? 96 : 86,
          reason: `Сегмент «${seg}» содержит Quadkey длиной ${qk.length} → z${decoded.z}, ${formatCoordsShort(ll)}`,
          templateUrl: baseScheme + useHost + segsCopy.join('/') + rawSearch,
          projection: 'quadkey',
          subdomains: subs,
          sampleTile: { z: decoded.z, x: decoded.x, y: decoded.y },
          testPoint: { lat: ll.lat, lng: ll.lng, z: decoded.z },
          suggestedName: guessMapName(urlObj)
        });
        break;
      }
    }

    // 2C. Проверка явных и составных сегментов пути (например MapsForFree /z10/row320/10_619-320.jpg)
    const structuredMap = {};
    segs.forEach((seg, idx) => {
      if (!seg) return;
      let m;
      if ((m = seg.match(/^z(\d{1,2})$/i))) structuredMap.z = { val: +m[1], idx };
      else if ((m = seg.match(/^(?:x|col)(\d{1,7})$/i))) structuredMap.x = { val: +m[1], idx };
      else if ((m = seg.match(/^(?:y|row)(\d{1,7})$/i))) structuredMap.y = { val: +m[1], idx };
    });
    if (structuredMap.z && (structuredMap.x || structuredMap.y)) {
      const zVal = structuredMap.z.val;
      const lastSeg = segs[segs.length - 1];
      const numsInLast = [...lastSeg.matchAll(/\d+/g)].map(m => ({ val: +m[0], index: m.index, len: m[0].length }));
      let xVal = structuredMap.x ? structuredMap.x.val : null;
      let yVal = structuredMap.y ? structuredMap.y.val : null;

      if (xVal === null && yVal !== null && numsInLast.length >= 2) {
        const candidates = numsInLast.filter(n => n.val !== zVal && n.val !== yVal);
        if (candidates.length === 1) xVal = candidates[0].val;
      }
      if (zVal >= 0 && zVal <= 22 && xVal !== null && yVal !== null) {
        const newSegs = segs.map((seg, idx) => {
          if (idx === structuredMap.z.idx) return seg.replace(String(zVal), '{z}');
          if (structuredMap.x && idx === structuredMap.x.idx) return seg.replace(String(xVal), '{x}');
          if (structuredMap.y && idx === structuredMap.y.idx) return seg.replace(String(yVal), '{y}');
          if (idx === segs.length - 1) {
            return seg
              .replace(new RegExp(`(^|\\D)${zVal}(\\D|$)`), '$1{z}$2')
              .replace(new RegExp(`(^|\\D)${xVal}(\\D|$)`), '$1{x}$2')
              .replace(new RegExp(`(^|\\D)${yVal}(\\D|$)`), '$1{y}$2');
          }
          return seg;
        });
        pushTileHypothesis({
          id: 'path_structured',
          label: 'Именованный путь (z / row / x-y)',
          baseScore: 93,
          reason: 'Распознаны именованные префиксы z/row/col в адресе тайла',
          templatePathAndSearch: newSegs.join('/') + rawSearch,
          z: zVal, x: xVal, y: yVal,
          projection: 'xyz'
        });
      }
    }

    // 2D. Поиск тройки числовых сегментов в пути (справа налево)
    const numTokens = [];
    segs.forEach((seg, idx) => {
      if (!seg) return;
      const m = seg.match(/^([a-z_-]{0,4})(\d{1,7})(@\d+x)?(\.[a-z0-9]+)?$/i);
      if (m) {
        numTokens.push({
          segIdx: idx,
          prefix: (m[1] || '').toLowerCase(),
          rawPrefix: m[1] || '',
          val: parseInt(m[2], 10),
          suffix: (m[3] || '') + (m[4] || '')
        });
      }
    });

    if (numTokens.length >= 3) {
      // Перебираем тройки подряд (с конца URL)
      for (let i = numTokens.length - 3; i >= 0; i--) {
        const t0 = numTokens[i];
        const t1 = numTokens[i + 1];
        const t2 = numTokens[i + 2];
        // Желательно, чтобы это были смежные сегменты пути
        if (t2.segIdx - t0.segIdx > 3) continue;

        const buildPathTpl = (role0, role1, role2) => {
          const copy = [...segs];
          copy[t0.segIdx] = `${t0.rawPrefix}{${role0}}${t0.suffix}`;
          copy[t1.segIdx] = `${t1.rawPrefix}{${role1}}${t1.suffix}`;
          copy[t2.segIdx] = `${t2.rawPrefix}{${role2}}${t2.suffix}`;
          return copy.join('/') + rawSearch;
        };

        // Вариант 1: Z / X / Y (стандарт OSM / Google / Carto / Mapbox)
        if (t0.val <= 22) {
          pushTileHypothesis({
            id: `p_zxy_${i}`,
            label: 'Стандарт XYZ (Z / X / Y)',
            baseScore: isArcgisHint ? 68 : (isNakarteHint ? 72 : 86),
            reason: `Порядок /${t0.val}/${t1.val}/${t2.val} как Z/X/Y`,
            templatePathAndSearch: buildPathTpl('z', 'x', 'y'),
            z: t0.val, x: t1.val, y: t2.val,
            projection: 'xyz'
          });

          // Вариант 2: Z / X / -Y (TMS — Nakarte, GGC, OSGeo)
          pushTileHypothesis({
            id: `p_tms_${i}`,
            label: 'TMS — перевёрнутый Y (Z / X / -Y)',
            baseScore: isNakarteHint ? 92 : 66,
            reason: `Порядок /${t0.val}/${t1.val}/${t2.val} как Z/X/{-y} (ось Y снизу вверх)`,
            templatePathAndSearch: buildPathTpl('z', 'x', '-y'),
            z: t0.val, x: t1.val, y: t2.val,
            projection: 'tms'
          });

          // Вариант 3: Z / Y / X (ArcGIS MapServer / REST WMTS)
          pushTileHypothesis({
            id: `p_zyx_${i}`,
            label: 'ArcGIS / WMTS (Z / Y / X)',
            baseScore: isArcgisHint ? 94 : 58,
            reason: `Порядок /${t0.val}/${t1.val}/${t2.val} как Z/Y/X (строка до столбца)`,
            templatePathAndSearch: buildPathTpl('z', 'y', 'x'),
            z: t0.val, x: t2.val, y: t1.val,
            projection: 'xyz'
          });
        }

        // Вариант 4: X / Y / Z (редкие тайл-серверы)
        if (t2.val <= 22 && t0.val > 22) {
          pushTileHypothesis({
            id: `p_xyz_order_${i}`,
            label: 'Обратный порядок (X / Y / Z)',
            baseScore: 60,
            reason: `Порядок /${t0.val}/${t1.val}/${t2.val} как X/Y/Z`,
            templatePathAndSearch: buildPathTpl('x', 'y', 'z'),
            z: t2.val, x: t0.val, y: t1.val,
            projection: 'xyz'
          });
        }

        if (hypotheses.length > 0) break; // Берём самую правую валидную тройку
      }
    }

    if (!hypotheses.length) {
      return {
        ok: false,
        error: 'Не удалось автоматически найти координаты Z/X/Y или Quadkey в ссылке. Вы можете вписать плейсхолдеры {z}, {x}, {y} вручную ниже.',
        fallbackTemplate: rawHref,
        hypotheses: []
      };
    }

    // Убираем дубликаты по (templateUrl + projection) и сортируем по уверенности
    const uniq = [];
    const seen = new Set();
    hypotheses.sort((a, b) => b.confidence - a.confidence);
    for (const h of hypotheses) {
      const k = `${h.templateUrl}|${h.projection}`;
      if (!seen.has(k)) {
        seen.add(k);
        uniq.push(h);
      }
    }

    return {
      ok: true,
      hypotheses: uniq.slice(0, 5),
      origHost: rawHostname,
      subInfo
    };
  }

  // =========================================================================
  // ХРАНЕНИЕ И СИНХРОНИЗАЦИЯ С КАРТОЙ
  // =========================================================================
  function loadStoredMaps() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      customMaps = Array.isArray(arr) ? arr : [];
    } catch (e) {
      customMaps = [];
    }
  }

  function saveStoredMaps() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customMaps));
    } catch (e) {
      toast('⚠️ Не удалось сохранить список карт в память');
    }
  }

  function createLeafletLayer(item) {
    if (!window.L) return null;
    const subs = Array.isArray(item.subdomains) && item.subdomains.length ? item.subdomains : undefined;
    const tileSize = item.tileSize === 512 ? 512 : 256;
    const zoomOffset = (item.tileSize === 512 && item.zoomOffset === -1) ? -1 : 0;

    const opts = {
      ...commonTileOpts,
      bounds: worldBoundsRef || commonTileOpts.bounds,
      minZoom: item.minZoom != null ? +item.minZoom : 0,
      maxNativeZoom: item.maxNativeZoom != null ? +item.maxNativeZoom : 19,
      maxZoom: item.maxZoom != null ? +item.maxZoom : 20,
      tileSize,
      zoomOffset,
      attribution: item.attribution || 'Пользовательская карта'
    };

    if (subs) opts.subdomains = subs;

    if (item.kind === 'overlay') {
      opts.pane = 'wm-custom-tile-overlay';
      opts.opacity = Math.max(0.1, Math.min(1, (item.opacity != null ? item.opacity : 85) / 100));
      opts.wmOverlap = false;
    }

    // Если пользователь указал TMS, но оставил в шаблоне {y} вместо {-y}, включаем нативный флаг tms
    if (item.projection === 'tms' && !/\{-y\}/i.test(item.templateUrl)) {
      opts.tms = true;
    }

    if (item.projection === 'quadkey' && BingLayerClass) {
      return new BingLayerClass(item.templateUrl, opts);
    }
    if (item.projection === 'yandex' && YandexLayerClass) {
      return new YandexLayerClass(item.templateUrl, opts);
    }
    return L.tileLayer(item.templateUrl, opts);
  }

  function ensureUniqueName(baseName, ignoreId = null) {
    const trimmed = (baseName || 'Своя карта').trim();
    const taken = new Set();
    if (Array.isArray(WM.baseMapsCatalog)) {
      WM.baseMapsCatalog.forEach((m) => {
        if (m.isCustomTileMap && m.customId === ignoreId) return;
        taken.add(m.name);
      });
    }
    customMaps.forEach((m) => {
      if (m.id === ignoreId) return;
      taken.add(m.name);
    });
    if (!taken.has(trimmed)) return trimmed;
    let idx = 2;
    while (taken.has(`${trimmed} (${idx})`)) idx++;
    return `${trimmed} (${idx})`;
  }

  function renameReferencesInStorage(oldName, newName) {
    if (!oldName || !newName || oldName === newName) return;
    try {
      if (localStorage.getItem('wm_base_layer') === oldName) {
        localStorage.setItem('wm_base_layer', newName);
      }
      if (localStorage.getItem('wm_quick_swap_target') === oldName) {
        localStorage.setItem('wm_quick_swap_target', newName);
      }
      if (localStorage.getItem('wm_quick_swap_previous') === oldName) {
        localStorage.setItem('wm_quick_swap_previous', newName);
      }
      const dis = JSON.parse(localStorage.getItem('wm_disabled_base_maps') || '[]');
      if (Array.isArray(dis) && dis.includes(oldName)) {
        localStorage.setItem('wm_disabled_base_maps', JSON.stringify(dis.map(n => (n === oldName ? newName : n))));
      }
    } catch (e) {}
  }

  function syncIntoApp(opts = {}) {
    if (!Array.isArray(WM.baseMapsCatalog)) return;

    // 1. Удаляем с карты и из каталога предыдущие экземпляры пользовательских карт
    const activeBaseName = localStorage.getItem('wm_base_layer');
    for (let i = WM.baseMapsCatalog.length - 1; i >= 0; i--) {
      const m = WM.baseMapsCatalog[i];
      if (m.isCustomTileMap) {
        if (mapRef && m.layer && mapRef.hasLayer(m.layer)) {
          mapRef.removeLayer(m.layer);
        }
        WM.baseMapsCatalog.splice(i, 1);
      }
    }
    overlayLayerInstances.forEach((entry) => {
      if (mapRef && entry.layer && mapRef.hasLayer(entry.layer)) {
        mapRef.removeLayer(entry.layer);
      }
    });
    overlayLayerInstances.clear();

    // 2. Регистрируем актуальный список
    const vis = WM.getLayersPanelVis ? WM.getLayersPanelVis() : { user: true };

    customMaps.forEach((item) => {
      const layer = createLeafletLayer(item);
      if (!layer) return;

      if (item.kind === 'overlay') {
        const displayName = `🌐 ${item.name}`;
        overlayLayerInstances.set(item.id, { name: displayName, layer, item });
        const wasOn = localStorage.getItem(OVERLAY_ACTIVE_PREFIX + item.id) === 'true';
        if (wasOn && vis.user !== false && mapRef) {
          layer.addTo(mapRef);
        }
      } else {
        const def = {
          id: 'ctm_' + item.id,
          name: item.name,
          category: 'user',
          group: 'user',
          layer,
          testUrl: item.templateUrl,
          testPoint: item.testPoint || {
            lat: 55.75,
            lng: 37.62,
            z: Math.min(item.maxNativeZoom || 16, Math.max(item.minZoom || 2, 10))
          },
          subdomains: Array.isArray(item.subdomains) && item.subdomains.length ? item.subdomains : undefined,
          isTms: item.projection === 'tms',
          isYandex: item.projection === 'yandex',
          projection: item.projection || 'xyz',
          isCustomTileMap: true,
          customId: item.id
        };
        WM.baseMapsCatalog.push(def);
      }
    });

    // 3. Обновляем контрол слоёв и интерфейсные индикаторы
    if (!opts.skipRebuild && WM.rebuildBaseLayersControl) {
      WM.rebuildBaseLayersControl();
    }

    // Если активная базовая карта — пользовательская, убедимся что она на карте
    if (!opts.skipRebuild && mapRef && activeBaseName) {
      const match = WM.baseMapsCatalog.find(m => m.isCustomTileMap && m.name === activeBaseName);
      if (match && vis.user !== false && !mapRef.hasLayer(match.layer)) {
        match.layer.addTo(mapRef);
      }
    }

    if (window.updateQuickSwapUI) window.updateQuickSwapUI();
    if (WM.ui && WM.ui.updateQuickSwapTargetBtn) WM.ui.updateQuickSwapTargetBtn();
    updateSettingsBadgeCount();
  }

  function updateSettingsBadgeCount() {
    const cntEl = $('custom-tile-maps-count');
    if (cntEl) cntEl.textContent = customMaps.length;
    const ovCntEl = $('ov-ctm-count');
    if (ovCntEl) ovCntEl.textContent = customMaps.length;
  }

  function getOverlayLayersMap() {
    const out = {};
    overlayLayerInstances.forEach((entry) => {
      out[entry.name] = entry.layer;
    });
    return out;
  }

  function isCustomOverlayName(name) {
    for (const entry of overlayLayerInstances.values()) {
      if (entry.name === name) return true;
    }
    return false;
  }

  function handleOverlayToggle(name, isActive) {
    for (const [id, entry] of overlayLayerInstances.entries()) {
      if (entry.name === name) {
        try {
          localStorage.setItem(OVERLAY_ACTIVE_PREFIX + id, isActive ? 'true' : 'false');
        } catch (e) {}
        return true;
      }
    }
    return false;
  }

  function disableAllOverlays() {
    overlayLayerInstances.forEach((entry, id) => {
      try { localStorage.setItem(OVERLAY_ACTIVE_PREFIX + id, 'false'); } catch (e) {}
      if (mapRef && entry.layer && mapRef.hasLayer(entry.layer)) {
        mapRef.removeLayer(entry.layer);
      }
    });
  }

  // Провайдеры для «Очистки памяти» (cache.js)
  function getCacheProviderDefs() {
    return customMaps.map((item) => {
      let hostNeedle = '';
      let pathPrefix = '';
      try {
        const clean = item.templateUrl.replace(/\{[^}]+\}/g, '0');
        const u = new URL(clean);
        hostNeedle = u.hostname.replace(/^0+\./, '');
        const segs = u.pathname.split('/').filter(Boolean);
        if (segs.length && !/^\d+$/.test(segs[0]) && segs[0] !== '0') {
          pathPrefix = '/' + segs[0];
        }
      } catch (e) {}
      return {
        id: 'ctm-cache-' + item.id,
        name: `🌐 ${item.name}`,
        match: (url) => hostNeedle && url.includes(hostNeedle) && (!pathPrefix || url.includes(pathPrefix)),
        avgKb: 22
      };
    });
  }

  // =========================================================================
  // ЖИВОЕ ПРЕВЬЮ 3×3 И ПРОВЕРКА ПРОБНОГО ТАЙЛА
  // =========================================================================
  function probeImage(url, timeoutMs = 5500) {
    return new Promise((resolve) => {
      const img = new Image();
      let done = false;
      const t0 = performance.now();
      const finish = (ok, msg = '') => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        img.src = '';
        resolve({ ok, ms: Math.round(performance.now() - t0), msg });
      };
      const timer = setTimeout(() => finish(false, 'Таймаут'), timeoutMs);
      img.onload = () => finish(img.naturalWidth > 0, `${Math.round(performance.now() - t0)} мс`);
      img.onerror = () => finish(false, 'Ошибка / 404');
      img.src = url;
    });
  }

  function createTileEditorController({ prefix, nameId, isEmbedded }) {
    const id = (suffix) => prefix + suffix;
    const state = {
      editingId: null,
      hypotheses: [],
      activeHypIdx: 0,
      previewSource: 'sample',
      sampleTile: null,
      testPoint: null,
      bound: false
    };

    function getNameEl() {
      return $(nameId || id('inp-name'));
    }

    function updatePreviewSourceButtons() {
      const btnSample = $(id('btn-prev-sample'));
      const btnCenter = $(id('btn-prev-center'));
      const hasSample = !!state.sampleTile;
      if (btnSample) {
        btnSample.disabled = !hasSample;
        btnSample.classList.toggle('active', state.previewSource === 'sample' && hasSample);
      }
      if (btnCenter) {
        btnCenter.classList.toggle('active', state.previewSource === 'mapCenter' || !hasSample);
      }
    }

    function renderMosaicPreview() {
      const gridEl = $(id('preview-grid'));
      const statusEl = $(id('preview-status'));
      const subWarnEl = $(id('subdomains-warn'));
      if (!gridEl || !statusEl) return;

      const tpl = ($(id('inp-template'))?.value || '').trim();
      const proj = $(id('sel-projection'))?.value || 'xyz';
      const subs = parseSubdomainsInput($(id('inp-subdomains'))?.value || '');

      if (!tpl || !/^https?:\/\//i.test(tpl)) {
        gridEl.innerHTML = '';
        statusEl.textContent = 'Укажите корректный шаблон URL (https://...) для предпросмотра тайлов.';
        if (subWarnEl) subWarnEl.hidden = true;
        return;
      }

      let centerTile;
      if (state.previewSource === 'sample' && state.sampleTile) {
        centerTile = { ...state.sampleTile };
        if (proj === 'yandex' && state.testPoint) {
          centerTile = latLngToTile(state.testPoint.lat, state.testPoint.lng, centerTile.z, 'yandex');
        }
      } else {
        const c = mapRef ? mapRef.getCenter() : { lat: 55.75124, lng: 37.61842 };
        const maxNz = parseInt($(id('inp-max-native-zoom'))?.value || '18', 10) || 18;
        const minZ = parseInt($(id('inp-min-zoom'))?.value || '0', 10) || 0;
        const mapZ = mapRef ? Math.round(mapRef.getZoom()) : 13;
        const z = Math.min(maxNz, Math.max(minZ, mapZ));
        centerTile = latLngToTile(c.lat, c.lng, z, proj === 'yandex' ? 'yandex' : 'xyz');
      }

      const n = Math.pow(2, centerTile.z);
      const baseYForGrid = (proj === 'tms' && state.previewSource === 'sample' && state.sampleTile?.rawY != null)
        ? (n - 1 - state.sampleTile.rawY)
        : centerTile.y;

      gridEl.innerHTML = '';
      let loaded = 0;
      let failed = 0;
      let total = 0;

      const updateStatusText = () => {
        const ll = tileToLatLng(centerTile.x, baseYForGrid, centerTile.z, proj === 'yandex' ? 'yandex' : 'xyz');
        statusEl.textContent = `z${centerTile.z} · ${formatCoordsShort(ll)} · Загружено ${loaded}/${total}` +
          (failed > 0 ? ` (ошибок: ${failed})` : '');
        if (subWarnEl) {
          subWarnEl.hidden = !(failed > 0 && loaded > 0 && subs.length > 1 && /\{s\}/.test(tpl));
        }
      };

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cell = document.createElement('div');
          cell.className = 'ctm-mosaic-cell' + (dx === 0 && dy === 0 ? ' center' : '');
          const tx = ((centerTile.x + dx) % n + n) % n;
          const ty = baseYForGrid + dy;

          if (ty < 0 || ty >= n) {
            gridEl.appendChild(cell);
            continue;
          }

          total++;
          const url = buildTileUrl(tpl, { z: centerTile.z, x: tx, y: ty }, subs, proj);
          const img = document.createElement('img');
          img.alt = '';
          img.decoding = 'async';
          img.onload = () => {
            loaded++;
            updateStatusText();
          };
          img.onerror = () => {
            failed++;
            cell.innerHTML = '<span class="ctm-mosaic-cell-err">404</span>';
            updateStatusText();
          };
          img.src = url;
          cell.appendChild(img);
          gridEl.appendChild(cell);
        }
      }
      updateStatusText();
    }

    function applyHypothesisToForm(idx) {
      const hyp = state.hypotheses[idx];
      if (!hyp) return;
      state.activeHypIdx = idx;
      state.sampleTile = hyp.sampleTile || null;
      state.testPoint = hyp.testPoint || null;
      state.previewSource = hyp.sampleTile ? 'sample' : 'mapCenter';

      if ($(id('inp-template'))) $(id('inp-template')).value = hyp.templateUrl;
      if ($(id('sel-projection'))) $(id('sel-projection')).value = hyp.projection;
      if ($(id('inp-subdomains'))) $(id('inp-subdomains')).value = (hyp.subdomains || []).join(',');

      const nameInput = getNameEl();
      if (nameInput && !nameInput.dataset.userEdited && hyp.suggestedName) {
        nameInput.value = hyp.suggestedName;
      }

      const hypsList = $(id('hypotheses-list'));
      if (hypsList) {
        hypsList.querySelectorAll('.ctm-hyp-card').forEach((card, i) => {
          card.classList.toggle('active', i === idx);
        });
      }
      updatePreviewSourceButtons();
      renderMosaicPreview();
    }

    async function probeHypothesesLive(hyps) {
      const hypsList = $(id('hypotheses-list'));
      for (let i = 0; i < hyps.length; i++) {
        const h = hyps[i];
        if (!h.sampleTile) continue;
        const coords = {
          z: h.sampleTile.z,
          x: Math.min(Math.pow(2, h.sampleTile.z) - 1, h.sampleTile.x + 1),
          y: h.sampleTile.y
        };
        const testUrl = buildTileUrl(h.templateUrl, coords, h.subdomains, h.projection);
        const res = await probeImage(testUrl, 4500);
        const badge = hypsList ? hypsList.querySelector(`.ctm-hyp-probe[data-hyp-idx="${i}"]`) : null;
        if (badge) {
          badge.className = 'ctm-pill ctm-hyp-probe ' + (res.ok ? 'ok' : 'err');
          badge.textContent = res.ok ? `🟢 ${res.ms} мс` : `🔴 ${res.msg}`;
        }
      }
    }

    function runSmartParseOnInput() {
      const raw = $(id('inp-raw'))?.value || '';
      const hypsWrap = $(id('hypotheses-wrap'));
      const hypsList = $(id('hypotheses-list'));
      const parseErr = $(id('parse-error'));
      if (!hypsWrap || !hypsList || !parseErr) return;

      if (!raw.trim()) {
        hypsWrap.hidden = true;
        parseErr.hidden = true;
        state.hypotheses = [];
        return;
      }

      const res = parseTileUrlSmart(raw);
      if (!res.ok) {
        hypsWrap.hidden = true;
        parseErr.hidden = false;
        parseErr.textContent = '⚠️ ' + res.error;
        if (res.fallbackTemplate && $(id('inp-template'))) {
          $(id('inp-template')).value = res.fallbackTemplate;
        }
        return;
      }

      parseErr.hidden = true;
      state.hypotheses = res.hypotheses;
      hypsList.innerHTML = '';

      res.hypotheses.forEach((h, idx) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'ctm-hyp-card' + (idx === 0 ? ' active' : '');
        card.innerHTML = `
          <div class="ctm-hyp-top">
            <span>${escapeHtml(h.label)}</span>
            <span class="ctm-hyp-badges">
              <span class="ctm-pill conf">${h.confidence}%</span>
              <span class="ctm-pill ctm-hyp-probe" data-hyp-idx="${idx}">⏳ тест…</span>
            </span>
          </div>
          <div class="ctm-hyp-reason">${escapeHtml(h.reason)}</div>
          <div class="ctm-hyp-tpl">${escapeHtml(h.templateUrl)}</div>
        `;
        card.onclick = () => applyHypothesisToForm(idx);
        hypsList.appendChild(card);
      });

      hypsWrap.hidden = false;
      applyHypothesisToForm(0);
      probeHypothesesLive(res.hypotheses);
    }

    function resetFields(item = null) {
      state.editingId = item ? item.id : null;
      state.hypotheses = [];
      state.activeHypIdx = 0;

      const nameInp = getNameEl();
      if (nameInp && !isEmbedded) {
        nameInp.value = item ? item.name : '';
        delete nameInp.dataset.userEdited;
        if (item) nameInp.dataset.userEdited = '1';
      }

      if ($(id('inp-raw'))) $(id('inp-raw')).value = '';
      if ($(id('hypotheses-wrap'))) $(id('hypotheses-wrap')).hidden = true;
      if ($(id('parse-error'))) $(id('parse-error')).hidden = true;

      if ($(id('inp-template'))) $(id('inp-template')).value = item ? item.templateUrl : '';
      if ($(id('sel-projection'))) $(id('sel-projection')).value = item ? (item.projection || 'xyz') : 'xyz';
      if ($(id('inp-subdomains'))) $(id('inp-subdomains')).value = item && Array.isArray(item.subdomains) ? item.subdomains.join(',') : '';
      if ($(id('sel-kind'))) $(id('sel-kind')).value = item ? (item.kind || 'base') : 'base';
      if ($(id('inp-opacity'))) $(id('inp-opacity')).value = item && item.opacity != null ? item.opacity : 85;
      if ($(id('inp-opacity-val')) && $(id('inp-opacity'))) {
        $(id('inp-opacity-val')).textContent = $(id('inp-opacity')).value + '%';
      }
      if ($(id('opacity-wrap')) && $(id('sel-kind'))) {
        $(id('opacity-wrap')).hidden = ($(id('sel-kind')).value !== 'overlay');
      }

      if ($(id('inp-min-zoom'))) $(id('inp-min-zoom')).value = item && item.minZoom != null ? item.minZoom : 0;
      if ($(id('inp-max-native-zoom'))) $(id('inp-max-native-zoom')).value = item && item.maxNativeZoom != null ? item.maxNativeZoom : 18;
      if ($(id('inp-max-zoom'))) $(id('inp-max-zoom')).value = item && item.maxZoom != null ? item.maxZoom : 20;
      if ($(id('sel-tilesize'))) {
        $(id('sel-tilesize')).value = item ? (item.tileSize === 512 ? (item.zoomOffset === -1 ? '512_mapbox' : '512_retina') : '256') : '256';
      }
      if ($(id('inp-attr'))) $(id('inp-attr')).value = item ? (item.attribution || '') : '';
      if ($(id('chk-activate'))) $(id('chk-activate')).checked = !item;

      if (item && item.testPoint) {
        state.testPoint = { ...item.testPoint };
        state.sampleTile = latLngToTile(
          item.testPoint.lat,
          item.testPoint.lng,
          Math.min(item.maxNativeZoom || 18, Math.max(item.minZoom || 2, item.testPoint.z || 12)),
          item.projection === 'yandex' ? 'yandex' : 'xyz'
        );
        state.previewSource = 'sample';
      } else {
        state.testPoint = null;
        state.sampleTile = null;
        state.previewSource = 'mapCenter';
      }

      updatePreviewSourceButtons();
      renderMosaicPreview();
    }

    function bindEventsOnce() {
      if (state.bound) return;
      const rawInp = $(id('inp-raw'));
      if (!rawInp) return;
      state.bound = true;

      let parseTimer = null;
      rawInp.addEventListener('input', () => {
        clearTimeout(parseTimer);
        parseTimer = setTimeout(runSmartParseOnInput, 220);
      });
      rawInp.addEventListener('paste', () => {
        setTimeout(runSmartParseOnInput, 30);
      });

      $(id('btn-paste-url'))?.addEventListener('click', async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text) {
            rawInp.value = text;
            runSmartParseOnInput();
          }
        } catch (e) {
          toast('Вставьте ссылку вручную в поле (долгий тап → Вставить)');
          rawInp.focus();
        }
      });

      $(id('btn-clear-raw'))?.addEventListener('click', () => {
        rawInp.value = '';
        if ($(id('hypotheses-wrap'))) $(id('hypotheses-wrap')).hidden = true;
        if ($(id('parse-error'))) $(id('parse-error')).hidden = true;
        rawInp.focus();
      });

      const nameEl = getNameEl();
      if (nameEl && !nameEl._ctmEditWatched) {
        nameEl._ctmEditWatched = true;
        nameEl.addEventListener('input', (e) => {
          e.target.dataset.userEdited = e.target.value.trim() ? '1' : '';
        });
      }

      const chipsBox = $(id('token-chips'));
      if (chipsBox) {
        chipsBox.querySelectorAll('.ctm-token-chip').forEach((chip) => {
          chip.addEventListener('click', () => {
            const inp = $(id('inp-template'));
            if (!inp) return;
            const tok = chip.dataset.tok;
            const start = inp.selectionStart ?? inp.value.length;
            const end = inp.selectionEnd ?? inp.value.length;
            inp.value = inp.value.slice(0, start) + tok + inp.value.slice(end);
            inp.focus();
            inp.setSelectionRange(start + tok.length, start + tok.length);
            renderMosaicPreview();
          });
        });
      }

      $(id('sel-projection'))?.addEventListener('change', (e) => {
        const proj = e.target.value;
        const tplInp = $(id('inp-template'));
        if (tplInp) {
          if (proj === 'tms' && /\{y\}/i.test(tplInp.value) && !/\{-y\}/i.test(tplInp.value)) {
            tplInp.value = tplInp.value.replace(/\{y\}/gi, '{-y}');
          } else if (proj !== 'tms' && /\{-y\}/i.test(tplInp.value)) {
            tplInp.value = tplInp.value.replace(/\{-y\}/gi, '{y}');
          }
        }
        renderMosaicPreview();
      });

      let prevTimer = null;
      const schedulePrev = () => {
        clearTimeout(prevTimer);
        prevTimer = setTimeout(renderMosaicPreview, 250);
      };
      $(id('inp-template'))?.addEventListener('input', schedulePrev);
      $(id('inp-subdomains'))?.addEventListener('input', schedulePrev);

      $(id('sel-kind'))?.addEventListener('change', (e) => {
        if ($(id('opacity-wrap'))) $(id('opacity-wrap')).hidden = (e.target.value !== 'overlay');
      });
      $(id('inp-opacity'))?.addEventListener('input', (e) => {
        if ($(id('inp-opacity-val'))) $(id('inp-opacity-val')).textContent = e.target.value + '%';
      });

      $(id('btn-prev-sample'))?.addEventListener('click', () => {
        if (!state.sampleTile) return;
        state.previewSource = 'sample';
        updatePreviewSourceButtons();
        renderMosaicPreview();
      });
      $(id('btn-prev-center'))?.addEventListener('click', () => {
        state.previewSource = 'mapCenter';
        updatePreviewSourceButtons();
        renderMosaicPreview();
      });
      $(id('btn-prev-reload'))?.addEventListener('click', renderMosaicPreview);

      $(id('btn-drop-subdomains'))?.addEventListener('click', () => {
        const rawUrl = extractUrlFromText(rawInp.value || '');
        const tplInp = $(id('inp-template'));
        if (rawUrl && tplInp) {
          try {
            const u = new URL(rawUrl);
            tplInp.value = tplInp.value.replace(/https?:\/\/[^/]+/i, `${u.protocol}//${u.host}`);
          } catch (e) {}
        }
        if ($(id('inp-subdomains'))) $(id('inp-subdomains')).value = '';
        renderMosaicPreview();
        toast('Субдомены отключены — используется исходный хост');
      });

      if (isEmbedded) {
        $(id('btn-open-manager'))?.addEventListener('click', openManager);
      }
    }

    function save() {
      const tpl = ($(id('inp-template'))?.value || '').trim();
      if (!tpl || !/^https?:\/\//i.test(tpl)) {
        toast('⚠️ Укажите корректный шаблон URL (начинается с http:// или https://)');
        return false;
      }

      const projection = $(id('sel-projection'))?.value || 'xyz';
      if (projection === 'quadkey' && !/\{q\}/i.test(tpl)) {
        toast('⚠️ Для режима Quadkey в шаблоне должен быть {q}');
        return false;
      }
      if (projection !== 'quadkey' && (!/\{z\}/i.test(tpl) || !/\{x\}/i.test(tpl) || !/\{-?y\}/i.test(tpl))) {
        toast('⚠️ В шаблоне должны присутствовать {z}, {x} и {y} (или {-y})');
        return false;
      }

      const nameEl = getNameEl();
      const rawName = (nameEl?.value || '').trim() || 'Своя карта';
      const editingId = state.editingId;
      const oldItem = editingId ? customMaps.find(m => m.id === editingId) : null;
      const finalName = ensureUniqueName(rawName, editingId);

      const tileSizeMode = $(id('sel-tilesize'))?.value || '256';
      const tileSize = tileSizeMode.startsWith('512') ? 512 : 256;
      const zoomOffset = tileSizeMode === '512_mapbox' ? -1 : 0;

      const minZ = Math.max(0, Math.min(18, parseInt($(id('inp-min-zoom'))?.value || '0', 10) || 0));
      const maxNz = Math.max(minZ, Math.min(22, parseInt($(id('inp-max-native-zoom'))?.value || '18', 10) || 18));
      const maxZ = Math.max(maxNz, Math.min(22, parseInt($(id('inp-max-zoom'))?.value || '20', 10) || 20));

      const mapCenter = mapRef ? mapRef.getCenter() : { lat: 55.75124, lng: 37.61842 };
      const testPoint = state.testPoint || (oldItem && oldItem.testPoint) || {
        lat: mapCenter.lat,
        lng: mapCenter.lng,
        z: Math.min(maxNz, Math.max(minZ, 12))
      };

      const nextItem = {
        id: editingId || ('m_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
        name: finalName,
        templateUrl: tpl,
        projection,
        subdomains: parseSubdomainsInput($(id('inp-subdomains'))?.value || ''),
        kind: $(id('sel-kind'))?.value || 'base',
        opacity: parseInt($(id('inp-opacity'))?.value || '85', 10) || 85,
        minZoom: minZ,
        maxNativeZoom: maxNz,
        maxZoom: maxZ,
        tileSize,
        zoomOffset,
        attribution: ($(id('inp-attr'))?.value || '').trim(),
        testPoint,
        createdAt: oldItem ? oldItem.createdAt : Date.now()
      };

      if (oldItem) {
        const idx = customMaps.findIndex(m => m.id === editingId);
        if (idx !== -1) customMaps[idx] = nextItem;
        renameReferencesInStorage(oldItem.name, nextItem.name);
        if (oldItem.kind === 'overlay' && nextItem.kind !== 'overlay') {
          try { localStorage.removeItem(OVERLAY_ACTIVE_PREFIX + oldItem.id); } catch (e) {}
        }
      } else {
        customMaps.push(nextItem);
      }

      saveStoredMaps();

      const wantActivate = $(id('chk-activate'))?.checked;
      if (wantActivate) {
        if (nextItem.kind === 'overlay') {
          try { localStorage.setItem(OVERLAY_ACTIVE_PREFIX + nextItem.id, 'true'); } catch (e) {}
        }
        if (WM.setLayersPanelVis) {
          const vis = WM.getLayersPanelVis ? WM.getLayersPanelVis() : {};
          if (vis.user === false) WM.setLayersPanelVis({ user: true });
        }
      }

      syncIntoApp();

      if (wantActivate && nextItem.kind === 'base' && WM.switchToBaseMap) {
        WM.switchToBaseMap(nextItem.name);
      }

      if (WM.ui && WM.ui.renderBaseMapsSettingsUI && $('modal')?.classList.contains('open')) {
        WM.ui.renderBaseMapsSettingsUI();
      }
      if ($('modal-custom-tile-maps')?.classList.contains('open')) {
        renderManagerList();
      }

      toast(oldItem ? `✅ Карта «${nextItem.name}» обновлена` : `✅ Карта «${nextItem.name}» добавлена`);
      return nextItem;
    }

    return {
      bindEventsOnce,
      resetFields,
      renderMosaicPreview,
      save
    };
  }

  function ensureModalEditor() {
    if (!modalEditorCtrl) {
      modalEditorCtrl = createTileEditorController({ prefix: 'ctm-', isEmbedded: false });
    }
    const modal = $('modal-custom-tile-editor');
    if (modal && !modal._ctmModalBound) {
      modal._ctmModalBound = true;
      const close = () => modal.classList.remove('open');
      $('ctm-editor-x')?.addEventListener('click', close);
      $('ctm-btn-cancel')?.addEventListener('click', close);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
      });
      $('ctm-btn-save')?.addEventListener('click', () => {
        if (modalEditorCtrl.save()) {
          modal.classList.remove('open');
        }
      });
    }
    modalEditorCtrl.bindEventsOnce();
    return modalEditorCtrl;
  }

  function ensureEmbeddedEditor() {
    if (!embeddedEditorCtrl) {
      embeddedEditorCtrl = createTileEditorController({
        prefix: 'ov-ctm-',
        nameId: 'ov-input-name',
        isEmbedded: true
      });
    }
    embeddedEditorCtrl.bindEventsOnce();
    return embeddedEditorCtrl;
  }

  function openEditor(editId = null) {
    const ctrl = ensureModalEditor();
    const modal = $('modal-custom-tile-editor');
    if (!modal) return;

    const item = editId ? customMaps.find(m => m.id === editId) : null;
    $('ctm-editor-title').textContent = item ? '✏️ Настройка своей карты' : '➕ Добавить карту по ссылке';
    $('ctm-btn-save').textContent = item ? 'Сохранить изменения' : 'Добавить карту';

    ctrl.resetFields(item || null);

    modal.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('modal');
    if (!item) {
      setTimeout(() => $('ctm-inp-raw')?.focus(), 100);
    }
  }

  // =========================================================================
  // МОДАЛЬНОЕ ОКНО СПИСКА ПОЛЬЗОВАТЕЛЬСКИХ КАРТ (МЕНЕДЖЕР)
  // =========================================================================
  function renderManagerList() {
    const listEl = $('ctm-manager-list');
    const countEl = $('ctm-manager-count');
    if (!listEl) return;

    if (countEl) countEl.textContent = customMaps.length;
    updateSettingsBadgeCount();
    listEl.innerHTML = '';

    if (!customMaps.length) {
      listEl.innerHTML = `
        <div class="muted" style="padding: 24px 12px; line-height: 1.5; text-align: center;">
          Пока не добавлено ни одной карты по ссылке.<br>
          Нажмите <b>«➕ Добавить карту»</b> и вставьте ссылку на любой 1 тайл — приложение само определит формат.
        </div>`;
      return;
    }

    const activeBaseName = localStorage.getItem('wm_base_layer') || '';
    const q = ($('ctm-manager-search')?.value || '').trim().toLowerCase();
    const filtered = q
      ? customMaps.filter(m => m.name.toLowerCase().includes(q) || m.templateUrl.toLowerCase().includes(q))
      : customMaps;

    if (!filtered.length) {
      listEl.innerHTML = '<div class="muted" style="padding: 18px 8px;">Совпадений не найдено</div>';
      return;
    }

    filtered.forEach((item) => {
      const isOverlay = item.kind === 'overlay';
      const isActive = isOverlay
        ? (localStorage.getItem(OVERLAY_ACTIVE_PREFIX + item.id) === 'true')
        : (activeBaseName === item.name);

      const projLabels = { xyz: 'XYZ', tms: 'TMS (-Y)', yandex: 'Яндекс 3395', quadkey: 'Quadkey' };
      const projTxt = projLabels[item.projection || 'xyz'] || 'XYZ';
      const avail = availabilityResults.get(item.id);
      const availHtml = avail
        ? `<span class="ctm-pill ${avail.status === 'ok' ? 'ok' : (avail.status === 'err' ? 'err' : '')}">${escapeHtml(avail.text)}</span>`
        : '';

      const card = document.createElement('div');
      card.className = 'ctm-manager-card' + (isActive ? ' is-active' : '');
      card.innerHTML = `
        <div class="ctm-manager-top">
          <span class="ctm-manager-title" title="${escapeHtml(item.name)}">
            ${isOverlay ? '🧩' : '🗺️'} ${escapeHtml(item.name)} ${isActive ? '✓' : ''}
          </span>
          <span class="ctm-hyp-badges">
            <span class="ctm-pill">${isOverlay ? 'Наложение' : 'Подложка'}</span>
            <span class="ctm-pill">${projTxt} · z${item.minZoom ?? 0}–${item.maxNativeZoom ?? 18}</span>
            ${availHtml}
          </span>
        </div>
        <div class="ctm-manager-url">${escapeHtml(item.templateUrl)}</div>
        <div class="ctm-manager-meta">
          <div class="ctm-manager-actions">
            <button type="button" class="ctm-act-btn primary js-activate">
              ${isOverlay ? (isActive ? '🕶️ Скрыть' : '👁️ Включить') : (isActive ? '✓ Активна' : '👁️ Выбрать')}
            </button>
            ${item.testPoint ? `<button type="button" class="ctm-act-btn js-fly" title="Перейти в район исходного тайла">🎯 К тайлу</button>` : ''}
            <button type="button" class="ctm-act-btn js-rename" title="Быстро переименовать">✏️ Имя</button>
            <button type="button" class="ctm-act-btn js-edit" title="Редактировать шаблон и параметры">⚙️ Настроить</button>
            <button type="button" class="ctm-act-btn danger js-del" title="Удалить карту">🗑️</button>
          </div>
        </div>
      `;

      card.querySelector('.js-activate').onclick = () => {
        if (WM.setLayersPanelVis) {
          const vis = WM.getLayersPanelVis ? WM.getLayersPanelVis() : {};
          if (vis.user === false) WM.setLayersPanelVis({ user: true });
        }
        if (isOverlay) {
          const next = !isActive;
          localStorage.setItem(OVERLAY_ACTIVE_PREFIX + item.id, next ? 'true' : 'false');
          syncIntoApp();
          toast(next ? `🧩 Наложение «${item.name}» включено` : `🕶️ Наложение «${item.name}» скрыто`);
        } else {
          if (WM.switchToBaseMap) WM.switchToBaseMap(item.name);
          toast(`🗺️ Активная карта: ${item.name}`);
        }
        renderManagerList();
      };

      const flyBtn = card.querySelector('.js-fly');
      if (flyBtn) {
        flyBtn.onclick = () => {
          if (WM.setLayersPanelVis) {
            const vis = WM.getLayersPanelVis ? WM.getLayersPanelVis() : {};
            if (vis.user === false) WM.setLayersPanelVis({ user: true });
          }
          if (!isOverlay && WM.switchToBaseMap) WM.switchToBaseMap(item.name);
          else if (isOverlay) {
            localStorage.setItem(OVERLAY_ACTIVE_PREFIX + item.id, 'true');
            syncIntoApp();
          }
          if (mapRef && item.testPoint) {
            mapRef.flyTo([item.testPoint.lat, item.testPoint.lng], item.testPoint.z || 13, { animate: true });
          }
          $('modal-custom-tile-maps')?.classList.remove('open');
          $('modal')?.classList.remove('open');
          toast(`🎯 Переход: ${item.name}`);
        };
      }

      card.querySelector('.js-rename').onclick = () => {
        const nextRaw = prompt('Новое название карты:', item.name);
        if (!nextRaw || !nextRaw.trim()) return;
        const nextName = ensureUniqueName(nextRaw.trim(), item.id);
        const oldName = item.name;
        item.name = nextName;
        saveStoredMaps();
        renameReferencesInStorage(oldName, nextName);
        syncIntoApp();
        if (WM.ui && WM.ui.renderBaseMapsSettingsUI && $('modal')?.classList.contains('open')) {
          WM.ui.renderBaseMapsSettingsUI();
        }
        renderManagerList();
        toast(`✏️ Переименовано в «${nextName}»`);
      };

      card.querySelector('.js-edit').onclick = () => openEditor(item.id);

      card.querySelector('.js-del').onclick = () => {
        if (!confirm(`Удалить карту «${item.name}»?`)) return;
        deleteCustomMap(item.id);
        renderManagerList();
      };

      listEl.appendChild(card);
    });
  }

  function deleteCustomMap(id) {
    const idx = customMaps.findIndex(m => m.id === id);
    if (idx === -1) return;
    const removed = customMaps[idx];
    customMaps.splice(idx, 1);
    saveStoredMaps();
    availabilityResults.delete(id);

    try { localStorage.removeItem(OVERLAY_ACTIVE_PREFIX + id); } catch (e) {}

    // Убираем из отключённых/быстрой смены и переключаем активную, если удалена текущая
    try {
      const dis = JSON.parse(localStorage.getItem('wm_disabled_base_maps') || '[]');
      if (Array.isArray(dis)) {
        localStorage.setItem('wm_disabled_base_maps', JSON.stringify(dis.filter(n => n !== removed.name)));
      }
      if (localStorage.getItem('wm_quick_swap_target') === removed.name) {
        localStorage.setItem('wm_quick_swap_target', 'Спутник (Esri)');
      }
    } catch (e) {}

    const wasActiveBase = localStorage.getItem('wm_base_layer') === removed.name;
    syncIntoApp();

    if (wasActiveBase && WM.switchToBaseMap) {
      const fallback = (WM.baseMapsCatalog && WM.baseMapsCatalog[0]) ? WM.baseMapsCatalog[0].name : 'Без карты-подложки';
      WM.switchToBaseMap(fallback);
    }
    if (WM.ui && WM.ui.renderBaseMapsSettingsUI && $('modal')?.classList.contains('open')) {
      WM.ui.renderBaseMapsSettingsUI();
    }
    toast(`🗑️ Карта «${removed.name}» удалена`);
  }

  async function checkAllCustomMaps() {
    if (!customMaps.length) return;
    customMaps.forEach((m) => availabilityResults.set(m.id, { status: 'wait', text: '⏳ Проверка…' }));
    renderManagerList();

    for (const item of customMaps) {
      const tp = item.testPoint || { lat: 55.75, lng: 37.62, z: Math.min(item.maxNativeZoom || 16, 10) };
      const coords = latLngToTile(tp.lat, tp.lng, tp.z || 10, item.projection === 'yandex' ? 'yandex' : 'xyz');
      const url = buildTileUrl(item.templateUrl, coords, item.subdomains, item.projection || 'xyz');
      const res = await probeImage(url, 5500);
      availabilityResults.set(item.id, {
        status: res.ok ? 'ok' : 'err',
        text: res.ok ? `🟢 ${res.ms} мс` : `🔴 ${res.msg}`
      });
      renderManagerList();
    }
  }

  function exportCustomMapsJson() {
    if (!customMaps.length) {
      toast('Список пуст — нечего экспортировать');
      return;
    }
    const blob = new Blob([JSON.stringify(customMaps, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wikimapia-custom-maps-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`💾 Экспортировано карт: ${customMaps.length}`);
  }

  function importCustomMapsJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.maps) ? parsed.maps : null);
        if (!list) throw new Error('Ожидается JSON-массив карт');
        let added = 0;
        list.forEach((raw) => {
          if (!raw || !raw.templateUrl) return;
          const dup = customMaps.some(m => m.templateUrl === raw.templateUrl && m.projection === (raw.projection || 'xyz'));
          if (dup) return;
          customMaps.push({
            id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
            name: ensureUniqueName(raw.name || 'Импорт карта'),
            templateUrl: String(raw.templateUrl),
            projection: raw.projection || 'xyz',
            subdomains: Array.isArray(raw.subdomains) ? raw.subdomains : [],
            kind: raw.kind === 'overlay' ? 'overlay' : 'base',
            opacity: raw.opacity != null ? +raw.opacity : 85,
            minZoom: raw.minZoom != null ? +raw.minZoom : 0,
            maxNativeZoom: raw.maxNativeZoom != null ? +raw.maxNativeZoom : 18,
            maxZoom: raw.maxZoom != null ? +raw.maxZoom : 20,
            tileSize: raw.tileSize === 512 ? 512 : 256,
            zoomOffset: raw.zoomOffset === -1 ? -1 : 0,
            attribution: raw.attribution || '',
            testPoint: raw.testPoint || null,
            createdAt: Date.now()
          });
          added++;
        });
        if (!added) {
          toast('Новых карт в файле не найдено');
          return;
        }
        saveStoredMaps();
        syncIntoApp();
        if (WM.ui && WM.ui.renderBaseMapsSettingsUI && $('modal')?.classList.contains('open')) {
          WM.ui.renderBaseMapsSettingsUI();
        }
        renderManagerList();
        toast(`✅ Импортировано карт: ${added}`);
      } catch (err) {
        alert('Ошибка импорта: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  function ensureManagerModalBound() {
    const modal = $('modal-custom-tile-maps');
    if (!modal || modal._ctmBound) return;
    modal._ctmBound = true;

    const close = () => modal.classList.remove('open');
    $('ctm-manager-x')?.addEventListener('click', close);
    $('ctm-manager-close')?.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) close();
    });

    $('ctm-btn-open-add')?.addEventListener('click', () => openEditor(null));
    $('ctm-btn-check-all')?.addEventListener('click', checkAllCustomMaps);
    $('ctm-btn-export-json')?.addEventListener('click', exportCustomMapsJson);

    const impInp = $('ctm-import-json-input');
    $('ctm-btn-import-json')?.addEventListener('click', () => impInp?.click());
    impInp?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) importCustomMapsJson(f);
      impInp.value = '';
    });

    const sInp = $('ctm-manager-search');
    const sClr = $('ctm-manager-search-clear');
    if (sInp && sClr) {
      sInp.addEventListener('input', () => {
        sClr.hidden = !sInp.value;
        renderManagerList();
      });
      sClr.addEventListener('click', () => {
        sInp.value = '';
        sClr.hidden = true;
        renderManagerList();
        sInp.focus();
      });
    }
  }

  function openManager() {
    ensureManagerModalBound();
    const modal = $('modal-custom-tile-maps');
    if (!modal) return;
    const sInp = $('ctm-manager-search');
    const sClr = $('ctm-manager-search-clear');
    if (sInp) sInp.value = '';
    if (sClr) sClr.hidden = true;
    renderManagerList();
    modal.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('modal');
  }

  // =========================================================================
  // ПУБЛИЧНЫЙ API МОДУЛЯ
  // =========================================================================
  WM.customTileMaps = {
    init({ map, BingTileLayer, YandexTileLayer, commonTileOptions, worldBounds }) {
      ensureStyles();
      mapRef = map;
      BingLayerClass = BingTileLayer;
      YandexLayerClass = YandexTileLayer;
      commonTileOpts = commonTileOptions || {};
      worldBoundsRef = worldBounds || null;

      if (mapRef && !mapRef.getPane('wm-custom-tile-overlay')) {
        mapRef.createPane('wm-custom-tile-overlay');
        mapRef.getPane('wm-custom-tile-overlay').style.zIndex = 345;
      }

      loadStoredMaps();
      syncIntoApp({ skipRebuild: true });
      ensureEmbeddedEditor();

      $('btn-settings-open-custom-tiles-from-overlays')?.addEventListener('click', () => {
        $('modal')?.classList.remove('open');
        openManager();
      });
    },
    onEmbeddedTabActivated() {
      const ctrl = ensureEmbeddedEditor();
      updateSettingsBadgeCount();
      ctrl.renderMosaicPreview();
    },
    resetEmbeddedEditor() {
      const ctrl = ensureEmbeddedEditor();
      ctrl.resetFields(null);
      updateSettingsBadgeCount();
    },
    submitEmbeddedEditor({ modal, resetModal } = {}) {
      const ctrl = ensureEmbeddedEditor();
      const saved = ctrl.save();
      if (!saved) return false;
      if (modal) modal.classList.remove('open');
      if (typeof resetModal === 'function') resetModal();
      return true;
    },
    getAll: () => customMaps.map(m => ({ ...m })),
    count: () => customMaps.length,
    parseTileUrlSmart,
    openEditor,
    openManager,
    getOverlayLayersMap,
    isCustomOverlayName,
    handleOverlayToggle,
    disableAllOverlays,
    getCacheProviderDefs,
    syncIntoApp
  };
})();
