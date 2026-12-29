// js/wmWrite.js — Неофициальный клиентский модуль записи в Wikimapia
(function () {
  const WM = window.WM = window.WM || {};

  const SESSION_STORAGE_KEY = 'wm_wm_session_v1';
  const CONFIG_STORAGE_KEY = 'wm_wm_write_config_v1';
  const PROXY_STATE_STORAGE_KEY = 'wm_wm_write_proxy_state_v1';
  const PROXY_FAIL_COOLDOWN_MS = 5 * 60 * 1000;
  const DIRECT_FAIL_COOLDOWN_MS = 10 * 60 * 1000;
  const MAX_DEBUG_LOGS = 60;

  const DEFAULT_YANDEX_PROXY = 'https://functions.yandexcloud.net/d4e100u26krnn0mkl3ma';
  const DEFAULT_CF_PROXY = 'https://weather-soil-proxy.sylar1907942.workers.dev';

  const DEFAULT_CONFIG = {
    apiUrl: 'https://api.wikimapia.org/',
    httpApiUrl: 'http://api.wikimapia.org/',
    photosUrl: 'https://photos.wikimapia.org/ajax/photoUploader/',
    photosOrigin: 'https://photos.wikimapia.org',
    webLoginUrl: 'https://wikimapia.org/user/login/',
    proxyMode: 'auto', // 'auto' | 'proxy' | 'yandex' | 'cf' | 'direct'
    yandexProxyUrl: DEFAULT_YANDEX_PROXY,
    cfProxyUrl: DEFAULT_CF_PROXY,
    apiKey: '', // Пусто = использовать активный ключ из WM.api.activeKey
    timeoutMs: 35000,
    maxPhotoBytes: 1900000,
    minPhotoBytesSkipRecompress: 650000,
    minPhotoBytesUpscaleThreshold: 700000,
    jpegQualityStart: 0.95,
    jpegQualityMin: 0.30,
    defaultLanguage: 'ru',
    userAgent: 'Mozilla/5.0 (Linux; Android) WikimapiaClient',
    preferHttpForWrite: false,
    debugLogging: true
  };

  const UPDATE_PLACE_CODES = {
    1: 'Объект не найден',
    2: 'Объект защищён от редактирования',
    3: 'Объект удалён',
    4: 'Слишком много действий, попробуйте позже',
    5: 'Ошибка проверки данных объекта',
    6: 'Ошибка полигона',
    7: 'Полигон слишком далеко',
    8: 'Полигон слишком длинный',
    9: 'Полигон слишком маленький',
    10: 'Полигон слишком большой',
    11: 'Полигон имеет самопересечения',
    15: 'Дочерний объект должен иметь название',
    16: 'Родительский объект не найден',
    17: 'Родительский объект не может быть дочерним',
    20: 'Успешно сохранено',
    21: 'Не удалось сохранить изменения',
    22: 'Сервер на техобслуживании',
    23: 'Объект находится в процессе удаления',
    24: 'Доступ запрещён',
    2002: 'Ошибка удаления фотографии (фото не найдено или недоступно)',
    2003: 'Ошибка восстановления фотографии',
    2004: 'Ошибка управления фотографиями объекта'
  };

  let config = { ...DEFAULT_CONFIG };
  let session = { uid: '', pwh: '', username: '', updatedAt: 0 };
  let proxyHealth = {
    preferred: 'yandex', // В РФ Cloudflare заблокирован, поэтому стартуем с Yandex
    failedAt: { yandex: 0, cf: 0 },
    lastError: { yandex: '', cf: '' },
    lastUsed: '',
    directFailedAt: 0,
    directLastError: ''
  };
  const directRejectedActions = {};
  const debugLogs = [];

  const $ = id => document.getElementById(id);

  function loadProxyHealth() {
    try {
      const raw = localStorage.getItem(PROXY_STATE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          proxyHealth = {
            preferred: parsed.preferred === 'cf' ? 'cf' : 'yandex',
            failedAt: {
              yandex: Number(parsed.failedAt?.yandex) || 0,
              cf: Number(parsed.failedAt?.cf) || 0
            },
            lastError: {
              yandex: String(parsed.lastError?.yandex || ''),
              cf: String(parsed.lastError?.cf || '')
            },
            lastUsed: String(parsed.lastUsed || ''),
            directFailedAt: Number(parsed.directFailedAt) || 0,
            directLastError: String(parsed.directLastError || '')
          };
        }
      }
    } catch (e) {}
  }

  function saveProxyHealth() {
    try {
      localStorage.setItem(PROXY_STATE_STORAGE_KEY, JSON.stringify(proxyHealth));
    } catch (e) {}
    updateProxyStatusUI();
  }

  function resetProxyHealth() {
    proxyHealth = {
      preferred: 'yandex',
      failedAt: { yandex: 0, cf: 0 },
      lastError: { yandex: '', cf: '' },
      lastUsed: '',
      directFailedAt: 0,
      directLastError: ''
    };
    for (const k of Object.keys(directRejectedActions)) {
      delete directRejectedActions[k];
    }
    saveProxyHealth();
  }

  function isDirectInCooldown() {
    return !!(proxyHealth.directFailedAt && (Date.now() - proxyHealth.directFailedAt < DIRECT_FAIL_COOLDOWN_MS));
  }

  function markDirectSuccess() {
    if (proxyHealth.directFailedAt || proxyHealth.directLastError) {
      proxyHealth.directFailedAt = 0;
      proxyHealth.directLastError = '';
      saveProxyHealth();
    }
  }

  function markDirectFailed(errMsg) {
    proxyHealth.directFailedAt = Date.now();
    proxyHealth.directLastError = String(errMsg || 'Ошибка прямого подключения').slice(0, 140);
    saveProxyHealth();
  }

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          config = { ...DEFAULT_CONFIG, ...parsed };
        }
      }
    } catch (e) {}
  }

  function saveConfig() {
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch (e) {}
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          session = {
            uid: parsed.uid ? String(parsed.uid) : '',
            pwh: parsed.pwh ? String(parsed.pwh) : '',
            username: parsed.username ? String(parsed.username) : '',
            updatedAt: Number(parsed.updatedAt) || 0
          };
        }
      }
    } catch (e) {}
  }

  const WIKIMAPIA_API_COOKIE_URLS = [
    'https://api.wikimapia.org',
    'http://api.wikimapia.org',
    'https://wikimapia.org',
    'http://wikimapia.org',
    'https://www.wikimapia.org',
    'http://www.wikimapia.org'
  ];

  const WIKIMAPIA_PHOTO_COOKIE_URLS = [
    'https://photos.wikimapia.org',
    'http://photos.wikimapia.org',
    'https://api.photos.wikimapia.org',
    'http://api.photos.wikimapia.org'
  ];

  function getCapCookiesPlugin() {
    try {
      return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorCookies;
    } catch (e) {
      return null;
    }
  }

  function isWikimapiaHostUrl(targetUrl) {
    try {
      const host = new URL(targetUrl).hostname.toLowerCase();
      return host === 'wikimapia.org' || host.endsWith('.wikimapia.org');
    } catch (e) {
      return false;
    }
  }

  function isWikimapiaPhotoUrl(targetUrl) {
    try {
      const host = new URL(targetUrl).hostname.toLowerCase();
      return host === 'photos.wikimapia.org' || host === 'api.photos.wikimapia.org';
    } catch (e) {
      return false;
    }
  }

  async function applyNativePhotoCookies(CapCookies, uid, pwh) {
    if (!CapCookies) return;
    const tasks = [];
    for (const u of WIKIMAPIA_PHOTO_COOKIE_URLS) {
      if (uid && pwh && typeof CapCookies.setCookie === 'function') {
        tasks.push(CapCookies.setCookie({ url: u, key: 'uid', value: String(uid) }).catch(() => {}));
        tasks.push(CapCookies.setCookie({ url: u, key: 'pwh', value: String(pwh) }).catch(() => {}));
      } else if ((!uid || !pwh) && typeof CapCookies.deleteCookie === 'function') {
        tasks.push(CapCookies.deleteCookie({ url: u, key: 'uid' }).catch(() => {}));
        tasks.push(CapCookies.deleteCookie({ url: u, key: 'pwh' }).catch(() => {}));
      }
    }
    await Promise.all(tasks);
  }

  async function applyNativeAuthCookies(CapCookies, uid, pwh) {
    if (!CapCookies) return;
    const allUrls = [...WIKIMAPIA_API_COOKIE_URLS, ...WIKIMAPIA_PHOTO_COOKIE_URLS];
    const tasks = [];
    for (const u of allUrls) {
      if (uid && pwh && typeof CapCookies.setCookie === 'function') {
        tasks.push(CapCookies.setCookie({ url: u, key: 'uid', value: String(uid) }).catch(() => {}));
        tasks.push(CapCookies.setCookie({ url: u, key: 'pwh', value: String(pwh) }).catch(() => {}));
      } else if ((!uid || !pwh) && typeof CapCookies.deleteCookie === 'function') {
        tasks.push(CapCookies.deleteCookie({ url: u, key: 'uid' }).catch(() => {}));
        tasks.push(CapCookies.deleteCookie({ url: u, key: 'pwh' }).catch(() => {}));
      }
    }
    await Promise.all(tasks);
  }

  async function clearNativeApiCookies(targetUrl = '', forceClear = false) {
    const CapCookies = getCapCookiesPlugin();
    if (!CapCookies) {
      return { hasAnyCookies: false, hasMatchingAuth: false, cookies: {} };
    }
    if (targetUrl && !isWikimapiaHostUrl(targetUrl)) {
      return { hasAnyCookies: false, hasMatchingAuth: false, cookies: {} };
    }

    const isPhotoTarget = !!(targetUrl && isWikimapiaPhotoUrl(targetUrl));
    const urls = isPhotoTarget ? [...WIKIMAPIA_PHOTO_COOKIE_URLS] : [...WIKIMAPIA_API_COOKIE_URLS];
    if (targetUrl) {
      try {
        const origin = new URL(targetUrl).origin;
        if (origin && !urls.includes(origin)) urls.unshift(origin);
      } catch (e) {}
    }

    const shouldDeleteAuth = !!(forceClear || !session.uid || !session.pwh);
    const keysToDelete = shouldDeleteAuth ? ['PHPSESSID', 'pw', 'uid', 'pwh'] : ['PHPSESSID', 'pw'];
    const tasks = [];
    for (const u of urls) {
      if (typeof CapCookies.deleteCookie === 'function') {
        for (const key of keysToDelete) {
          tasks.push(CapCookies.deleteCookie({ url: u, key }).catch(() => {}));
        }
      }
      if (shouldDeleteAuth && typeof CapCookies.clearCookies === 'function') {
        tasks.push(CapCookies.clearCookies({ url: u }).catch(() => {}));
      }
    }
    await Promise.all(tasks);

    const checkUrl = targetUrl || (isPhotoTarget ? WIKIMAPIA_PHOTO_COOKIE_URLS[0] : WIKIMAPIA_API_COOKIE_URLS[0]);
    if (checkUrl && typeof CapCookies.getCookies === 'function') {
      let cookies = await CapCookies.getCookies({ url: checkUrl }).catch(() => null);
      const safeBefore = (cookies && typeof cookies === 'object') ? cookies : {};
      const hasAnyBefore = Object.keys(safeBefore).length > 0;
      const hasSessionLeak = !!(safeBefore.PHPSESSID || safeBefore.pw);
      const hasStaleAuth =
        (safeBefore.uid && String(safeBefore.uid) !== session.uid) ||
        (safeBefore.pwh && String(safeBefore.pwh) !== session.pwh) ||
        (shouldDeleteAuth && hasAnyBefore);

      if ((forceClear || hasSessionLeak || hasStaleAuth) && typeof CapCookies.clearAllCookies === 'function') {
        for (let attempt = 0; attempt < 4; attempt++) {
          await CapCookies.clearAllCookies().catch(() => {});
          await new Promise(r => setTimeout(r, 60));
          cookies = await CapCookies.getCookies({ url: checkUrl }).catch(() => ({}));
          if (!cookies || typeof cookies !== 'object' || Object.keys(cookies).length === 0) {
            break;
          }
        }
      }

      if (!forceClear && session.uid && session.pwh) {
        const curCookies = (cookies && typeof cookies === 'object') ? cookies : {};
        const alreadySet =
          String(curCookies.uid || '') === session.uid &&
          String(curCookies.pwh || '') === session.pwh;
        if (!alreadySet) {
          await applyNativeAuthCookies(CapCookies, session.uid, session.pwh);
          cookies = await CapCookies.getCookies({ url: checkUrl }).catch(() => ({}));
        }
      }

      const safeCookies = (cookies && typeof cookies === 'object') ? cookies : {};
      const hasMatchingAuth = !!(
        session.uid &&
        session.pwh &&
        String(safeCookies.uid || '') === session.uid &&
        String(safeCookies.pwh || '') === session.pwh
      );
      return {
        hasAnyCookies: Object.keys(safeCookies).length > 0,
        hasMatchingAuth,
        cookies: safeCookies
      };
    }

    if (forceClear && typeof CapCookies.clearAllCookies === 'function') {
      await CapCookies.clearAllCookies().catch(() => {});
      await new Promise(r => setTimeout(r, 60));
    }
    if (!forceClear && session.uid && session.pwh) {
      await applyNativeAuthCookies(CapCookies, session.uid, session.pwh);
    }

    return { hasAnyCookies: false, hasMatchingAuth: false, cookies: {} };
  }

  async function syncNativeCookies(uid, pwh) {
    try {
      const CapCookies = getCapCookiesPlugin();
      if (CapCookies) {
        await clearNativeApiCookies('', !uid || !pwh).catch(() => {});
        if (uid && pwh && session.uid === String(uid) && session.pwh === String(pwh)) {
          await applyNativeAuthCookies(CapCookies, uid, pwh);
        }
      }
    } catch (e) {}

    try {
      if (typeof window.cookieStore !== 'undefined' && window.cookieStore) {
        if (uid && pwh && typeof window.cookieStore.set === 'function') {
          window.cookieStore.set({ name: 'uid', value: String(uid), path: '/' }).catch(() => {});
          window.cookieStore.set({ name: 'pwh', value: String(pwh), path: '/' }).catch(() => {});
        } else if (!uid && !pwh && typeof window.cookieStore.delete === 'function') {
          window.cookieStore.delete('uid').catch(() => {});
          window.cookieStore.delete('pwh').catch(() => {});
        }
      }
    } catch (e) {}
  }

  function setSession(next) {
    session = {
      uid: next && next.uid ? String(next.uid).trim() : '',
      pwh: next && next.pwh ? String(next.pwh).trim() : '',
      username: next && next.username ? String(next.username).trim() : '',
      updatedAt: (next && next.uid && next.pwh) ? Date.now() : 0
    };
    try {
      if (session.uid && session.pwh) {
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch (e) {}
    syncNativeCookies(session.uid, session.pwh);
    notifySessionChange();
    return getSession();
  }

  function clearSession() {
    return setSession({ uid: '', pwh: '', username: '' });
  }

  function getSession() {
    return { ...session };
  }

  function isAuthenticated() {
    return !!(session.uid && session.pwh);
  }

  function notifySessionChange() {
    try {
      window.dispatchEvent(new CustomEvent('wm:auth-changed', { detail: getSession() }));
    } catch (e) {}
    updateSettingsAccountUI();
  }

  function resolveApiKey(overrideKey) {
    const k = (overrideKey || config.apiKey || '').trim();
    if (k) return k;
    if (WM.api && WM.api.activeKey) return WM.api.activeKey;
    return '';
  }

  function diagnoseWriteProblem({ action = '', status = null, rawText = '', error = '', isTimeout = false, viaProxy = false, proxyId = '', cookieSent = true }) {
    const raw = String(rawText || '').trim();
    const json = safeParseJson(raw);

    if (isTimeout) {
      if (/Создание|Редактирование/i.test(action)) {
        return 'Превышен таймаут ожидания ответа. Сервер Wikimapia мог уже принять запрос и создать/изменить объект — проверьте карту или профиль перед повторной отправкой.';
      }
      return viaProxy
        ? `Прокси (${proxyId || 'proxy'}) или сервер Wikimapia не успел ответить за отведённое время.`
        : 'Сервер Wikimapia не успел ответить за отведённое время.';
    }

    if (status === 504 || /JobExecutionTimeoutExceeded|execution timeout exceeded/i.test(raw)) {
      if (/Создание|Редактирование/i.test(action)) {
        return viaProxy
          ? `Прокси (${proxyId || 'proxy'}) прервал ожидание ответа на ~15 с (HTTP 504), но сервер Wikimapia мог успеть обработать запрос. Проверьте карту или профиль перед повтором.`
          : 'Сервер не успел ответить вовремя (HTTP 504).';
      }
      return viaProxy
        ? `Прокси (${proxyId || 'proxy'}) прервал ожидание ответа (HTTP 504)`
        : 'Сервер вернул HTTP 504';
    }

    if (error) {
      if (/CORS|Failed to fetch|NetworkError/i.test(error)) {
        return viaProxy
          ? `Прокси (${proxyId || 'proxy'}) недоступен или заблокирован: ${error}`
          : `Сетевой сбой / блокировка CORS: ${error}`;
      }
      return error;
    }

    if (status === 403 || (json && !Array.isArray(json) && (Number(json.code) === 403 || Number(json.code) === 24 || Number(json.debug?.code) === 403))) {
      return `Отказ авторизации (HTTP ${status}, code=${json?.code ?? json?.debug?.code ?? '-'}). Куки отправлены: ${cookieSent ? 'да' : 'нет'}. Перевойдите или проверьте режим подключения.`;
    }

    if (json && !Array.isArray(json) && json.code != null && Number(json.code) !== 20 && Number(json.code) !== 200 && Number(json.code) !== 1) {
      if (/login/i.test(action) && Number(json.code) === 401) {
        return `Сервер сообщил об уже активной сессии на этом соединении (code 401: ${json.message || 'already logged in'}).`;
      }
      if (/Комментарий/i.test(action) && Number(json.code) === 4) {
        return 'Лимит комментариев на стороне Wikimapia (code 4). Подождите немного.';
      }
      if (/Создание|Редактирование/i.test(action)) {
        return `Ошибка сохранения Wikimapia (code ${json.code}): ${UPDATE_PLACE_CODES[Number(json.code)] || json.message || 'неизвестная ошибка'}`;
      }
      return `Ошибка API Wikimapia (code ${json.code}): ${json.message || ''}`;
    }

    if (json && !Array.isArray(json) && json.debug && json.debug.code) {
      return `Ошибка API Wikimapia (${json.debug.code}): ${json.debug.message || 'без описания'}`;
    }

    if (Array.isArray(json) && json[0] && json[0].error) {
      const code = String(json[0].error);
      if (code === 'maxNumberOfFiles') {
        return viaProxy
          ? 'Фотосервер Wikimapia вернул maxNumberOfFiles: сработал лимит загрузок подряд (для аккаунта, объекта или общего IP прокси). Подождите 10–30 минут.'
          : 'Фотосервер Wikimapia вернул maxNumberOfFiles: лимит загрузок подряд от самого сервера Wikimapia (для аккаунта или этого объекта). Подождите 10–30 минут.';
      }
      if (code === 'photoExists') return 'Фотосервер Wikimapia: это фото уже загружено в объект (photoExists).';
      if (code === 'minFileSize') return 'Фотосервер Wikimapia: слишком маленький файл (minFileSize).';
      if (Number(json[0].id) === 0 && Number(json[0].error) === 4) {
        return 'Фотосервер не распознал файл в multipart-запросе (error 4).';
      }
      return `Ошибка фотосервера Wikimapia: ${code}`;
    }

    if (status != null && (status === 0 || status >= 400)) {
      return viaProxy
        ? `Прокси (${proxyId || 'proxy'}) или сервер вернул HTTP ${status}`
        : `Сервер вернул HTTP ${status}`;
    }

    if (!raw && status === 200 && !/выход/i.test(action)) {
      return 'Сервер вернул пустой ответ (HTTP 200 без JSON).';
    }

    return '';
  }

  function getProblemsCount() {
    let cnt = 0;
    for (let i = 0; i < debugLogs.length; i++) {
      if (debugLogs[i] && debugLogs[i].problem) cnt++;
    }
    return cnt;
  }

  function updateLogButtonsUI() {
    const pCount = getProblemsCount();
    const btns = document.querySelectorAll('.js-wm-log-btn');
    btns.forEach(btn => {
      btn.classList.toggle('has-problems', pCount > 0);
      const isCompact = btn.dataset.compact === '1';
      if (pCount > 0) {
        btn.textContent = isCompact ? `📋 ${pCount}` : `📋 Логи (${pCount})`;
        btn.title = `Журнал запросов (отметок: ${pCount}). Нажмите для просмотра`;
      } else {
        btn.textContent = isCompact ? '📋' : '📋 Логи';
        btn.title = 'Журнал запросов Wikimapia и диагностика';
      }
    });
    if ($('modal-wm-write-log')?.classList.contains('open')) {
      renderDebugLogsList();
    }
  }

  function notifyLogUpdated() {
    updateLogButtonsUI();
    try {
      window.dispatchEvent(new CustomEvent('wm:write-log-updated', {
        detail: { count: debugLogs.length, problemsCount: getProblemsCount() }
      }));
    } catch (e) {}
  }

  function pushDebugLog(entry) {
    const problem = entry.problem !== undefined
      ? String(entry.problem || '')
      : diagnoseWriteProblem({
          action: entry.action || '',
          status: entry.status,
          rawText: entry.raw || '',
          error: entry.error || '',
          isTimeout: !!entry.isTimeout,
          viaProxy: !!entry.viaProxy,
          proxyId: entry.proxyId || '',
          cookieSent: entry.cookieSent !== false
        });
    const rec = {
      ts: new Date().toISOString(),
      action: entry.action || '',
      method: entry.method || 'GET',
      url: entry.url || '',
      transport: entry.transport || 'fetch',
      status: entry.status != null ? entry.status : null,
      durationMs: entry.durationMs != null ? entry.durationMs : null,
      cookieSent: entry.cookieSent !== false,
      problem,
      raw: typeof entry.raw === 'string' ? entry.raw.slice(0, 4000) : '',
      error: entry.error || ''
    };
    debugLogs.unshift(rec);
    if (debugLogs.length > MAX_DEBUG_LOGS) debugLogs.length = MAX_DEBUG_LOGS;
    if (config.debugLogging) {
      if (rec.error || rec.problem) {
        console.warn(`[WM.wmWrite] ${rec.action ? rec.action + ' | ' : ''}${rec.method} ${rec.url} -> HTTP ${rec.status} | ${rec.problem || rec.error}`, rec.raw);
      } else {
        console.log(`[WM.wmWrite] ${rec.action ? rec.action + ' | ' : ''}${rec.method} ${rec.url} -> HTTP ${rec.status}`, rec.raw);
      }
    }
    notifyLogUpdated();
    return rec;
  }

  function getCookieHeader() {
    if (!isAuthenticated()) return '';
    return `uid=${session.uid}; pwh=${session.pwh}`;
  }

  function sanitizeUrlForLog(url) {
    return String(url || '')
      .replace(/([?&]password=)[^&]*/gi, '$1***')
      .replace(/(password%3D)[^%&]*/gi, '$1***');
  }

  function normalizeProxyBase(rawUrl) {
    const s = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    return /^https?:\/\//i.test(s) ? s : ('https://' + s);
  }

  function buildProxiedUrl(proxyBase, targetUrl) {
    const base = normalizeProxyBase(proxyBase);
    if (!base) return targetUrl;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}url=${encodeURIComponent(targetUrl)}`;
  }

  function getProxyCandidates(modeOverride = null) {
    const mode = modeOverride || config.proxyMode || 'auto';
    if (mode === 'direct') return [];

    const yandexUrl = normalizeProxyBase(config.yandexProxyUrl || DEFAULT_YANDEX_PROXY);
    const cfUrl = normalizeProxyBase(config.cfProxyUrl || DEFAULT_CF_PROXY);
    const yandex = yandexUrl ? { id: 'yandex', name: 'Yandex Cloud', url: yandexUrl } : null;
    const cf = cfUrl ? { id: 'cf', name: 'Cloudflare Worker', url: cfUrl } : null;

    if (mode === 'yandex') return yandex ? [yandex] : [];
    if (mode === 'cf') return cf ? [cf] : [];

    const now = Date.now();
    const all = [yandex, cf].filter(Boolean);
    if (all.length <= 1) return all;

    const isHealthy = (p) => !(proxyHealth.failedAt[p.id] && (now - proxyHealth.failedAt[p.id] < PROXY_FAIL_COOLDOWN_MS));
    const pref = proxyHealth.preferred || 'yandex';

    return [...all].sort((a, b) => {
      const ha = isHealthy(a) ? 0 : 1;
      const hb = isHealthy(b) ? 0 : 1;
      if (ha !== hb) return ha - hb;
      if (a.id === pref && b.id !== pref) return -1;
      if (b.id === pref && a.id !== pref) return 1;
      return a.id === 'yandex' ? -1 : 1;
    });
  }

  function isProxyFailoverResponse(res) {
    if (!res) return true;
    if (res.status === 0 || res.status >= 500) return true;
    const raw = typeof res.rawText === 'string' ? res.rawText.trim() : '';
    const json = safeParseJson(raw);
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      const errMsg = typeof json.error === 'string' ? json.error : '';
      if (/Upstream request failed|Wikimapia Proxy Failed|Missing target URL/i.test(errMsg)) {
        return true;
      }
    }
    if ((res.status === 403 || res.status === 404 || res.status === 429) && !json) {
      const headers = res.headers || {};
      const hasWmSetCookie = Object.keys(headers).some(k => k.toLowerCase() === 'x-wm-set-cookie');
      if (!hasWmSetCookie) return true;
    }
    return false;
  }

  function markProxySuccess(proxyId) {
    if (!proxyId) return;
    proxyHealth.preferred = proxyId;
    proxyHealth.failedAt[proxyId] = 0;
    proxyHealth.lastError[proxyId] = '';
    proxyHealth.lastUsed = proxyId;
    saveProxyHealth();
  }

  function markProxyFailed(proxyId, errMsg, candidates) {
    if (!proxyId) return;
    proxyHealth.failedAt[proxyId] = Date.now();
    proxyHealth.lastError[proxyId] = String(errMsg || 'Ошибка прокси').slice(0, 140);
    if (proxyHealth.preferred === proxyId && Array.isArray(candidates)) {
      const alt = candidates.find(c => c && c.id !== proxyId);
      if (alt) proxyHealth.preferred = alt.id;
    }
    saveProxyHealth();
  }

  function uint8ToBase64(bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < arr.length; i += chunkSize) {
      const slice = arr.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }

  function base64ToUint8(b64) {
    const clean = String(b64 || '').replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
    const bin = atob(clean);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function isCapacitorRuntime() {
    return !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp);
  }

  // Универсальный HTTP-клиент: CapacitorHttp (если доступен в APK) или fetch
  async function httpRequest({
    method = 'POST',
    url,
    headers = {},
    body = null,
    isBinary = false,
    capacitorDataType = null,
    capacitorFormData = null,
    browserFormData = null,
    responseType = 'text',
    timeoutMs = null,
    credentials = 'same-origin',
    forceClearNativeCookies = false,
    skipPreCookieClear = false
  }) {
    const effectiveTimeout = Math.max(2000, Number(timeoutMs || config.timeoutMs) || DEFAULT_CONFIG.timeoutMs);
    const CapHttp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
    const viaProxy = !!arguments[0]?.viaProxy;
    const proxyId = arguments[0]?.proxyId || '';
    const actionLabel = arguments[0]?.action || '';
    const transportSuffix = viaProxy ? `proxy:${proxyId || 'custom'}` : 'direct';
    const startedAt = Date.now();

    if (CapHttp && typeof CapHttp.request === 'function') {
      let hadCookie = false;
      try {
        const reqHeaders = { ...(headers || {}) };
        if (!viaProxy && !Object.keys(reqHeaders).some(k => k.toLowerCase() === 'user-agent') && config.userAgent) {
          reqHeaders['User-Agent'] = config.userAgent;
        }
        const isLoginEndpoint = /[?&]function=user\.login(?:&|$)/i.test(String(url || ''));
        const shouldForceClear = !!(forceClearNativeCookies || isLoginEndpoint);
        const cookieHeaderKey = Object.keys(reqHeaders).find(k => k.toLowerCase() === 'cookie');
        hadCookie = !!(cookieHeaderKey && reqHeaders[cookieHeaderKey]);

        if (viaProxy) {
          const uaKey = Object.keys(reqHeaders).find(k => k.toLowerCase() === 'user-agent');
          if (uaKey) delete reqHeaders[uaKey];
          if (cookieHeaderKey) {
            if (!Object.keys(reqHeaders).some(k => k.toLowerCase() === 'x-wm-cookie')) {
              reqHeaders['X-WM-Cookie'] = reqHeaders[cookieHeaderKey];
            }
            delete reqHeaders[cookieHeaderKey];
          }
        } else if (!skipPreCookieClear) {
          const cookieState = await clearNativeApiCookies(url, shouldForceClear);
          if (shouldForceClear && cookieHeaderKey) {
            delete reqHeaders[cookieHeaderKey];
            hadCookie = false;
          } else if (cookieState && cookieState.hasMatchingAuth) {
            hadCookie = true;
          }
        }

        const reqOpts = {
          method,
          url,
          headers: reqHeaders,
          connectTimeout: effectiveTimeout,
          readTimeout: effectiveTimeout,
          responseType: responseType || 'text'
        };

        if (method !== 'GET' && method !== 'HEAD') {
          const ctKey = Object.keys(reqHeaders).find(k => k.toLowerCase() === 'content-type');
          const ctVal = ctKey ? String(reqHeaders[ctKey] || '').toLowerCase() : '';

          if (capacitorFormData && capacitorDataType === 'formData') {
            reqOpts.dataType = 'formData';
            reqOpts.data = capacitorFormData;
          } else if (isBinary && body != null) {
            const bytes = body instanceof Uint8Array
              ? body
              : (body instanceof ArrayBuffer ? new Uint8Array(body) : null);
            if (bytes) {
              reqOpts.dataType = capacitorDataType || 'file';
              reqOpts.data = uint8ToBase64(bytes);
            } else if (capacitorFormData) {
              reqOpts.dataType = 'formData';
              reqOpts.data = capacitorFormData;
            } else {
              reqOpts.data = body;
            }
          } else if (body != null) {
            if (capacitorDataType) {
              reqOpts.dataType = capacitorDataType;
            }
            if (
              ctVal.includes('application/x-www-form-urlencoded') &&
              typeof body === 'string' &&
              capacitorDataType !== 'text' &&
              !viaProxy
            ) {
              const obj = {};
              const sp = new URLSearchParams(body);
              for (const [k, v] of sp.entries()) {
                obj[k] = v;
              }
              reqOpts.data = obj;
              reqOpts.dataType = 'object';
            } else if (typeof body === 'string' && !reqOpts.dataType) {
              reqOpts.dataType = 'text';
              reqOpts.data = body;
            } else {
              reqOpts.data = body;
            }
          }
        }

        const res = await CapHttp.request(reqOpts);
        let capturedNativeCookies = null;
        if (!viaProxy && isLoginEndpoint) {
          const CapCookies = getCapCookiesPlugin();
          if (CapCookies && typeof CapCookies.getCookies === 'function') {
            capturedNativeCookies = await CapCookies.getCookies({ url }).catch(() => null);
          }
          await clearNativeApiCookies(url, true).catch(() => {});
        }
        const rawText = responseType === 'arraybuffer' || responseType === 'blob'
          ? `[binary ${typeof res.data === 'string' ? res.data.length : 0} b64 chars]`
          : (typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? ''));
        const emptyHint = (!rawText && res.headers)
          ? `[empty; ct=${res.headers['Content-Type'] || res.headers['content-type'] || '-'}, len=${res.headers['Content-Length'] || res.headers['content-length'] || '-'}, loc=${res.headers['Location'] || res.headers['location'] || '-'}]`
          : '';
        pushDebugLog({
          action: actionLabel,
          method,
          url: sanitizeUrlForLog(url),
          transport: `CapacitorHttp(${transportSuffix}${reqOpts.dataType ? ',' + reqOpts.dataType : ''})`,
          status: res.status,
          durationMs: Date.now() - startedAt,
          cookieSent: hadCookie,
          viaProxy,
          proxyId,
          raw: rawText || emptyHint
        });
        return {
          status: res.status,
          ok: res.status >= 200 && res.status < 300,
          headers: res.headers || {},
          nativeCookies: capturedNativeCookies,
          rawText,
          rawData: res.data,
          _viaProxy: viaProxy,
          _proxyId: proxyId
        };
      } catch (err) {
        const errMsg = err && err.message ? err.message : String(err);
        const isCapTimeout = /timeout|timed out|SocketTimeoutException/i.test(errMsg);
        pushDebugLog({
          action: actionLabel,
          method,
          url: sanitizeUrlForLog(url),
          transport: `CapacitorHttp(${transportSuffix})`,
          status: 0,
          durationMs: Date.now() - startedAt,
          cookieSent: hadCookie,
          viaProxy,
          proxyId,
          isTimeout: isCapTimeout,
          error: errMsg
        });
        if (err && typeof err === 'object') {
          err.isTimeout = isCapTimeout;
          err.isNetworkOrTimeout = true;
        }
        throw err;
      }
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), effectiveTimeout);
    let sentCookieViaProxy = false;
    try {
      const fetchHeaders = {};
      if (headers && typeof headers === 'object') {
        for (const [k, v] of Object.entries(headers)) {
          const lk = k.toLowerCase();
          if (lk === 'cookie') {
            if (viaProxy && v != null && !headers['X-WM-Cookie'] && !headers['x-wm-cookie']) {
              fetchHeaders['X-WM-Cookie'] = v;
              sentCookieViaProxy = true;
            }
            continue;
          }
          if (lk === 'x-wm-cookie' && v != null) {
            sentCookieViaProxy = true;
          }
          if (lk === 'user-agent') continue;
          if (browserFormData && lk === 'content-type') continue;
          if (v != null) fetchHeaders[k] = v;
        }
      }
      const fetchOpts = {
        method,
        headers: fetchHeaders,
        credentials: viaProxy ? 'omit' : (credentials || 'same-origin'),
        signal: ctl.signal
      };
      if (method !== 'GET' && method !== 'HEAD') {
        if (browserFormData) fetchOpts.body = browserFormData;
        else if (body != null) fetchOpts.body = body;
      }
      const res = await fetch(url, fetchOpts);
      const hdrObj = {};
      try {
        res.headers.forEach((v, k) => { hdrObj[k.toLowerCase()] = v; });
      } catch (e) {}

      if (responseType === 'blob' || responseType === 'arraybuffer') {
        const blob = await res.blob();
        pushDebugLog({
          action: actionLabel,
          method,
          url: sanitizeUrlForLog(url),
          transport: `fetch(${transportSuffix},binary)`,
          status: res.status,
          durationMs: Date.now() - startedAt,
          cookieSent: viaProxy ? sentCookieViaProxy : true,
          viaProxy,
          proxyId,
          raw: `[blob ${blob.size} bytes]`
        });
        return {
          status: res.status,
          ok: res.ok,
          headers: hdrObj,
          rawText: '',
          blob,
          _viaProxy: viaProxy,
          _proxyId: proxyId
        };
      }

      const rawText = await res.text();
      pushDebugLog({
        action: actionLabel,
        method,
        url: sanitizeUrlForLog(url),
        transport: `fetch(${transportSuffix})`,
        status: res.status,
        durationMs: Date.now() - startedAt,
        cookieSent: viaProxy ? sentCookieViaProxy : true,
        viaProxy,
        proxyId,
        raw: rawText
      });
      return {
        status: res.status,
        ok: res.ok,
        headers: hdrObj,
        rawText,
        _viaProxy: viaProxy,
        _proxyId: proxyId
      };
    } catch (err) {
      const isAbortTimeout = !!(err && err.name === 'AbortError');
      const rawMsg = isAbortTimeout
        ? `Таймаут запроса (${effectiveTimeout} мс)`
        : (err && err.message ? err.message : String(err));
      const isBrowserCorsBlock = !isCapacitorRuntime() && /failed to fetch|networkerror|load failed|cors/i.test(rawMsg);
      const msg = isBrowserCorsBlock
        ? (viaProxy
            ? `Прокси (${proxyId || 'proxy'}) недоступен или заблокирован: ${rawMsg}`
            : 'Браузер заблокировал кросс-доменный запрос (CORS / ограничение Set-Cookie и заголовка Cookie). Включите прокси или используйте Capacitor APK.')
        : rawMsg;
      pushDebugLog({
        action: actionLabel,
        method,
        url: sanitizeUrlForLog(url),
        transport: `fetch(${transportSuffix})`,
        status: 0,
        durationMs: Date.now() - startedAt,
        cookieSent: viaProxy ? sentCookieViaProxy : true,
        viaProxy,
        proxyId,
        isTimeout: isAbortTimeout,
        error: msg
      });
      const outErr = new Error(msg);
      outErr.corsBlocked = isBrowserCorsBlock;
      outErr.isTimeout = isAbortTimeout;
      outErr.isNetworkOrTimeout = true;
      throw outErr;
    } finally {
      clearTimeout(timer);
    }
  }

  function isDirectFallbackResponse(res, reqOpts = {}) {
    if (!res) return true;
    if (res.status === 0 || res.status >= 500 || res.status === 403 || res.status === 429) return true;
    const raw = typeof res.rawText === 'string' ? res.rawText.trim() : '';
    if (!raw && res.status === 200 && !reqOpts.allowEmpty) return true;
    const json = safeParseJson(raw);
    if (json && !Array.isArray(json)) {
      const dbgCode = Number(json.debug?.code);
      const dbgMsg = String(json.debug?.message || '');
      if (dbgCode === 2001 || dbgCode === 403 || /token\s+missing|not\s+allowed/i.test(dbgMsg)) {
        return true;
      }
      if (Number(json.code) === 403) return true;
    }
    return false;
  }

  async function requestWithWmTransport(reqOpts) {
    const mode = config.proxyMode || 'auto';
    const hasNative = isCapacitorRuntime();
    const minReqTimeout = Number(reqOpts.minTimeoutMs) || 0;
    const baseTimeout = Math.max(2000, minReqTimeout, Number(reqOpts.timeoutMs || config.timeoutMs) || DEFAULT_CONFIG.timeoutMs);
    const allowProxyFallback = (mode === 'auto') && !reqOpts.noProxyFallback;
    const actionKey = String(reqOpts.action || '').trim();
    const isActionRejectedOnDirect = !!(
      actionKey &&
      directRejectedActions[actionKey] &&
      (Date.now() - directRejectedActions[actionKey] < DIRECT_FAIL_COOLDOWN_MS)
    );

    const lastApiRoute = (WM.api && typeof WM.api.getLastRoute === 'function') ? WM.api.getLastRoute() : '';
    const tryDirect = (mode === 'direct') || (mode === 'auto' && hasNative && !reqOpts.forceProxy && !isDirectInCooldown() && !isActionRejectedOnDirect && lastApiRoute !== 'yandex');
    let directFallbackRes = null;
    let directFallbackErr = null;

    if (tryDirect) {
      try {
        const res = await httpRequest({ ...reqOpts, timeoutMs: baseTimeout, viaProxy: false });
        if (!allowProxyFallback || !isDirectFallbackResponse(res, reqOpts)) {
          markDirectSuccess();
          if (actionKey && directRejectedActions[actionKey]) {
            delete directRejectedActions[actionKey];
          }
          return res;
        }
        directFallbackRes = res;
        const json = safeParseJson(res.rawText);
        const dbgCode = Number(json && json.debug && json.debug.code);
        const dbgMsg = String((json && json.debug && json.debug.message) || '');
        const isTokenApiReject = dbgCode === 2001 || dbgCode === 2901 || /token\s+missing|not\s+allowed/i.test(dbgMsg);
        if (isTokenApiReject && actionKey) {
          directRejectedActions[actionKey] = Date.now();
        } else {
          markDirectFailed(dbgMsg || `HTTP ${res.status}`);
        }
      } catch (err) {
        if (!allowProxyFallback || (reqOpts.noRetryOnTimeout && err && err.isTimeout)) {
          throw err;
        }
        directFallbackErr = err;
        markDirectFailed(err && err.message ? err.message : 'Сбой прямого запроса');
      }
    }

    const candidates = getProxyCandidates(mode === 'auto' ? 'proxy' : mode);
    if (!candidates.length) {
      throw new Error('Не настроены URL прокси-серверов (Yandex / Cloudflare)');
    }

    let lastErr = null;
    for (let i = 0; i < candidates.length; i++) {
      const p = candidates[i];
      const hasNext = i < candidates.length - 1;
      const attemptTimeout = reqOpts.isWrite
        ? baseTimeout
        : (hasNext ? Math.min(baseTimeout, 8500) : baseTimeout);
      const proxiedUrl = buildProxiedUrl(p.url, reqOpts.url);
      const attemptBody = typeof reqOpts.browserFormDataFactory === 'function'
        ? reqOpts.browserFormDataFactory()
        : reqOpts.browserFormData;

      try {
        const res = await httpRequest({
          ...reqOpts,
          url: proxiedUrl,
          browserFormData: attemptBody,
          timeoutMs: attemptTimeout,
          viaProxy: true,
          proxyId: p.id
        });
        if (isProxyFailoverResponse(res)) {
          const isGatewayTimeout =
            res.status === 504 ||
            res.status === 408 ||
            (res.status === 502 && /abort|timeout|timed out/i.test(res.rawText || ''));
          if (reqOpts.noRetryOnTimeout && isGatewayTimeout) {
            const timeoutErr = new Error(`Прокси ${p.name} не дождался ответа от Wikimapia (HTTP ${res.status})`);
            timeoutErr.isTimeout = true;
            timeoutErr.isNetworkOrTimeout = true;
            throw timeoutErr;
          }
          const proxyErr = new Error(`Прокси ${p.name} вернул HTTP ${res.status}`);
          markProxyFailed(p.id, proxyErr.message, candidates);
          lastErr = proxyErr;
          continue;
        }
        markProxySuccess(p.id);
        return res;
      } catch (err) {
        markProxyFailed(p.id, err && err.message ? err.message : 'Ошибка сети', candidates);
        lastErr = err;
        // Для неидемпотентных POST-запросов (создание/редактирование) при таймауте ответа не дублируем отправку на 2-й прокси
        if (reqOpts.noRetryOnTimeout && err && err.isTimeout) {
          throw err;
        }
      }
    }

    throw lastErr || new Error('Все прокси-серверы (Yandex и Cloudflare) недоступны');
  }

  function safeParseJson(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;
    try {
      return JSON.parse(rawText.trim());
    } catch (e) {
      return null;
    }
  }

  function extractCookiesFromResponse(headersObj, jsonBody) {
    let uid = '';
    let pwh = '';

    // 1. Разбор Set-Cookie и прокси-заголовка X-WM-Set-Cookie
    if (headersObj && typeof headersObj === 'object') {
      const setCookieEntries = [];
      for (const [k, v] of Object.entries(headersObj)) {
        const lk = k.toLowerCase();
        if (lk === 'set-cookie' && v != null) {
          if (Array.isArray(v)) setCookieEntries.push(...v);
          else setCookieEntries.push(String(v));
        } else if (lk === 'x-wm-set-cookie' && v != null) {
          try {
            const parsed = typeof v === 'string' ? JSON.parse(v) : v;
            if (Array.isArray(parsed)) setCookieEntries.push(...parsed.map(String));
            else if (parsed != null) setCookieEntries.push(String(parsed));
          } catch (e) {
            setCookieEntries.push(String(v));
          }
        }
      }
      const joined = setCookieEntries.join('; ');
      if (joined) {
        const mUid = joined.match(/(?:^|[;\s,])uid=([^;\s,]+)/i);
        const mPwh = joined.match(/(?:^|[;\s,])pwh=([^;\s,]+)/i);
        if (mUid) uid = decodeURIComponent(mUid[1]);
        if (mPwh) pwh = decodeURIComponent(mPwh[1]);
      }
    }

    // 2. Разбор из JSON-тела
    if (jsonBody && typeof jsonBody === 'object') {
      const candidates = [
        jsonBody,
        jsonBody.user,
        jsonBody.cookie,
        jsonBody.cookies,
        jsonBody.session,
        jsonBody.data
      ];
      for (const c of candidates) {
        if (!c || typeof c !== 'object') continue;
        if (!uid && (c.uid || c.user_id || c.userId)) uid = String(c.uid || c.user_id || c.userId);
        if (!pwh && c.pwh) pwh = String(c.pwh);
      }
    }

    // 3. Проверка document.cookie (если среда позволила сохранить)
    if ((!uid || !pwh) && typeof document !== 'undefined' && document.cookie) {
      const mUid = document.cookie.match(/(?:^|;\s*)uid=([^;]+)/i);
      const mPwh = document.cookie.match(/(?:^|;\s*)pwh=([^;]+)/i);
      if (!uid && mUid) uid = decodeURIComponent(mUid[1]);
      if (!pwh && mPwh) pwh = decodeURIComponent(mPwh[1]);
    }

    return { uid: uid.trim(), pwh: pwh.trim() };
  }

  function buildApiUrlCandidates(preferredBase) {
    const list = [];
    const add = (u) => {
      if (!u) return;
      const norm = u.endsWith('/') ? u : (u + '/');
      if (!list.includes(norm)) list.push(norm);
    };
    const isHttpsPage = typeof location !== 'undefined' && location.protocol === 'https:' && !window.Capacitor;
    if (isHttpsPage) {
      add(config.apiUrl);
      add(preferredBase);
    } else if (config.preferHttpForWrite) {
      add(preferredBase);
      add(config.apiUrl);
      add(config.httpApiUrl);
    } else {
      add(config.apiUrl);
      add(preferredBase);
      add(config.httpApiUrl);
    }
    return list;
  }

  // =========================================================================
  // 1. АВТОРИЗАЦИЯ (получение uid и pwh) и ВЫХОД
  // =========================================================================
  async function logoutRemoteSession(cookieHeaderOverride = '', opts = {}) {
    const apiKey = resolveApiKey(opts.apiKey);
    const preferredBase = config.preferHttpForWrite ? config.httpApiUrl : config.apiUrl;
    const bases = buildApiUrlCandidates(preferredBase);
    const hasNativeHttp = isCapacitorRuntime();
    const logoutTimeout = Math.min(Number(opts.timeoutMs || config.timeoutMs) || 8000, 8000);

    const targets = [];
    for (const base of bases) {
      const qp = new URLSearchParams();
      qp.set('function', 'user.logout');
      qp.set('format', 'json');
      if (apiKey) qp.set('key', apiKey);
      targets.push({ url: `${base}?${qp.toString()}`, isApi: true });
    }
    targets.push({ url: 'https://wikimapia.org/user/logout/', isApi: false });

    for (const tgt of targets) {
      try {
        const hdrs = hasNativeHttp ? { 'User-Agent': config.userAgent } : {};
        if (cookieHeaderOverride) hdrs['Cookie'] = cookieHeaderOverride;
        const res = await requestWithWmTransport({
          method: 'GET',
          url: tgt.url,
          action: 'Выход из аккаунта',
          headers: hdrs,
          credentials: 'same-origin',
          timeoutMs: logoutTimeout,
          allowEmpty: true,
          skipPreCookieClear: true,
          forceClearNativeCookies: true
        });
        if (tgt.isApi) {
          const data = safeParseJson(res.rawText);
          if (data && !data.debug?.code && (data.code == null || Number(data.code) === 200 || Number(data.code) === 1)) {
            break;
          }
        } else if (res.ok) {
          break;
        }
      } catch (e) {}
    }

    if (hasNativeHttp) {
      await clearNativeApiCookies(config.apiUrl, true).catch(() => {});
    }
  }

  async function logout(opts = {}) {
    const prevCookie = getCookieHeader();
    clearSession();
    await logoutRemoteSession(prevCookie, opts).catch(() => {});
    return getSession();
  }

  async function login(username, password, opts = {}) {
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) {
      throw new Error('Укажите логин и пароль от Wikimapia');
    }

    const apiKey = resolveApiKey(opts.apiKey);
    const queryParams = new URLSearchParams();
    queryParams.set('function', 'user.login');
    queryParams.set('format', 'json');
    if (apiKey) queryParams.set('key', apiKey);
    queryParams.set('login', cleanUser);
    queryParams.set('password', cleanPass);

    const preferredBase = config.preferHttpForWrite ? config.httpApiUrl : config.apiUrl;
    const apiBases = buildApiUrlCandidates(preferredBase);
    const hasNativeHttp = !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp);
    let lastError = null;
    let browserVerifiedUid = '';

    for (const baseUrl of apiBases) {
      const loginUrl = `${baseUrl}?${queryParams.toString()}`;
      const attemptLogin = (extraOpts = {}) => requestWithWmTransport({
        method: 'GET',
        url: loginUrl,
        action: 'Вход в аккаунт',
        headers: hasNativeHttp ? { 'User-Agent': config.userAgent } : {},
        credentials: 'same-origin',
        timeoutMs: opts.timeoutMs,
        forceClearNativeCookies: true,
        ...extraOpts
      });

      try {
        let res = await attemptLogin();
        let data = safeParseJson(res.rawText);

        if (data && Number(data.code) === 401 && /already\s+logged\s+in/i.test(String(data.message || ''))) {
          await logoutRemoteSession(getCookieHeader(), { apiKey, timeoutMs: opts.timeoutMs }).catch(() => {});
          if (hasNativeHttp) {
            await clearNativeApiCookies(baseUrl, true).catch(() => {});
          }
          res = await attemptLogin();
          data = safeParseJson(res.rawText);

          if (
            data &&
            Number(data.code) === 401 &&
            /already\s+logged\s+in/i.test(String(data.message || '')) &&
            config.proxyMode !== 'direct'
          ) {
            res = await attemptLogin({ forceProxy: true });
            data = safeParseJson(res.rawText);
          }
        }
        if (data && data.debug && data.debug.code) {
          throw new Error(data.debug.message || `Ошибка API (${data.debug.code})`);
        }
        if (data && data.error) {
          throw new Error(typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error)));
        }
        if (data && data.code != null && Number(data.code) !== 200 && Number(data.code) !== 1) {
          throw new Error(data.message || `Ошибка авторизации (code ${data.code})`);
        }

        let extracted = extractCookiesFromResponse(res.headers, data);
        if ((!extracted.uid || !extracted.pwh) && res.nativeCookies && typeof res.nativeCookies === 'object') {
          if (!extracted.uid && res.nativeCookies.uid) extracted.uid = String(res.nativeCookies.uid).trim();
          if (!extracted.pwh && res.nativeCookies.pwh) extracted.pwh = String(res.nativeCookies.pwh).trim();
        }
        if ((!extracted.uid || !extracted.pwh) && hasNativeHttp && !res._viaProxy && config.proxyMode === 'auto') {
          markDirectFailed('Не удалось получить uid/pwh при прямом входе');
          const proxyRes = await attemptLogin({ forceProxy: true });
          const proxyData = safeParseJson(proxyRes.rawText);
          if (proxyData && !proxyData.debug?.code && !proxyData.error && (proxyData.code == null || Number(proxyData.code) === 200 || Number(proxyData.code) === 1)) {
            res = proxyRes;
            data = proxyData;
            extracted = extractCookiesFromResponse(proxyRes.headers, proxyData);
          }
        }
        if (extracted.uid && extracted.pwh) {
          const displayName = (data && (data.userName || data.username || data.login || data.name || (data.user && data.user.name))) || cleanUser;
          return setSession({
            uid: extracted.uid,
            pwh: extracted.pwh,
            username: displayName
          });
        }
        if (res.ok && data && (Number(data.code) === 200 || extracted.uid) && !extracted.pwh) {
          browserVerifiedUid = extracted.uid || browserVerifiedUid;
          if (!hasNativeHttp && !res._viaProxy) {
            const uidInput = $('wm-login-uid-manual');
            if (uidInput && browserVerifiedUid && !uidInput.value) uidInput.value = browserVerifiedUid;
            throw new Error(
              `Сервер принял логин/пароль${browserVerifiedUid ? ` (uid: ${browserVerifiedUid})` : ''}, ` +
              `но браузер (localhost/PWA) скрывает заголовок Set-Cookie (pwh) от JavaScript. ` +
              `Для автоматического входа используйте APK (Capacitor) или введите uid и pwh вручную ниже.`
            );
          }
        }
        lastError = new Error('Сервер API не вернул куки uid и pwh');
      } catch (err) {
        lastError = err;
        if (browserVerifiedUid && !hasNativeHttp && config.proxyMode === 'direct') {
          throw err;
        }
      }
    }

    // Fallback: веб-логин через форму сайта https://wikimapia.org/user/login/
    try {
      const webParams = new URLSearchParams();
      webParams.set('login', cleanUser);
      webParams.set('password', cleanPass);

      const webRes = await requestWithWmTransport({
        method: 'POST',
        url: config.webLoginUrl,
        action: 'Веб-вход в аккаунт',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': config.userAgent
        },
        body: webParams.toString()
      });

      const webData = safeParseJson(webRes.rawText);
      const webCookies = extractCookiesFromResponse(webRes.headers, webData);
      if (webCookies.uid && webCookies.pwh) {
        return setSession({
          uid: webCookies.uid,
          pwh: webCookies.pwh,
          username: cleanUser
        });
      }
      throw new Error('Веб-логин не вернул uid и pwh (возможно, требуются скрытые поля формы или браузер заблокировал Set-Cookie по CORS)');
    } catch (fallbackErr) {
      const reason = (fallbackErr && fallbackErr.message) || (lastError && lastError.message) || 'Не удалось выполнить вход';
      throw new Error(reason);
    }
  }

  // =========================================================================
  // 2. СЖАТИЕ И ЗАГРУЗКА ФОТО К ОБЪЕКТУ
  // =========================================================================
  function loadImageElementFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Не удалось декодировать изображение'));
      };
      img.src = objUrl;
    });
  }

  function canvasToJpegBlob(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => {
        if (b) resolve(b);
        else reject(new Error('Ошибка сжатия JPEG'));
      }, 'image/jpeg', quality);
    });
  }

  async function compressImageForWikimapia(fileOrBlob, maxBytes = null, opts = {}) {
    const limitBytes = Math.min(1900000, Number(maxBytes || config.maxPhotoBytes) || 1900000);
    const minSkipBytes = Number(config.minPhotoBytesSkipRecompress) || 650000;
    const minUpscaleThreshold = Number(config.minPhotoBytesUpscaleThreshold) || 700000;
    if (!fileOrBlob) throw new Error('Файл изображения не выбран');

    const isJpegInput = /image\/jpe?g/i.test(fileOrBlob.type || '') ||
      (fileOrBlob.name && /\.jpe?g$/i.test(fileOrBlob.name));
    if (!opts.forceCompress && isJpegInput && fileOrBlob.size >= minSkipBytes && fileOrBlob.size <= limitBytes) {
      return {
        blob: fileOrBlob,
        size: fileOrBlob.size,
        width: 0,
        height: 0,
        quality: 1,
        skipped: true
      };
    }

    let sourceBitmap = null;
    let srcW = 0;
    let srcH = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        sourceBitmap = await createImageBitmap(fileOrBlob);
        srcW = sourceBitmap.width;
        srcH = sourceBitmap.height;
      } catch (e) {
        sourceBitmap = null;
      }
    }

    let imgEl = null;
    if (!sourceBitmap) {
      imgEl = await loadImageElementFromBlob(fileOrBlob);
      srcW = imgEl.naturalWidth || imgEl.width;
      srcH = imgEl.naturalHeight || imgEl.height;
    }

    if (!srcW || !srcH) {
      if (sourceBitmap && sourceBitmap.close) sourceBitmap.close();
      throw new Error('Нулевые размеры изображения');
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    let curW = srcW;
    let curH = srcH;
    const MAX_DIM_START = 2560;
    if (Math.max(curW, curH) > MAX_DIM_START) {
      const k = MAX_DIM_START / Math.max(curW, curH);
      curW = Math.max(1, Math.round(curW * k));
      curH = Math.max(1, Math.round(curH * k));
    }

    const qualities = [0.95, 0.88, 0.80, 0.72, 0.62, 0.52, 0.42, 0.30];
    let finalBlob = null;
    let finalQuality = config.jpegQualityStart;

    try {
      for (let scalePass = 0; scalePass < 6; scalePass++) {
        canvas.width = curW;
        canvas.height = curH;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, curW, curH);
        ctx.drawImage(sourceBitmap || imgEl, 0, 0, curW, curH);

        for (let qi = 0; qi < qualities.length; qi++) {
          const q = Math.max(config.jpegQualityMin, Math.min(config.jpegQualityStart, qualities[qi]));
          const candidate = await canvasToJpegBlob(canvas, q);
          finalBlob = candidate;
          finalQuality = q;
          if (candidate.size <= limitBytes) {
            // Защита от ошибки фотосервера minFileSize: если файл получился < 700 КБ, пробуем апскейл до 2x (в пределах 4096×4096) с q=0.95
            if (scalePass === 0 && candidate.size < minUpscaleThreshold && Math.max(curW, curH) < 4096) {
              const upScale = Math.min(2, 4096 / Math.max(curW, curH));
              if (upScale > 1.05) {
                const upW = Math.min(4096, Math.round(curW * upScale));
                const upH = Math.min(4096, Math.round(curH * upScale));
                canvas.width = upW;
                canvas.height = upH;
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, upW, upH);
                ctx.drawImage(sourceBitmap || imgEl, 0, 0, upW, upH);

                let upBest = null;
                for (const upQ of [0.95, 0.90, 0.84]) {
                  const upCand = await canvasToJpegBlob(canvas, upQ);
                  if (upCand.size <= limitBytes) {
                    upBest = { blob: upCand, size: upCand.size, width: upW, height: upH, quality: upQ, upscaled: true };
                    break;
                  }
                }
                if (upBest && upBest.size > candidate.size) {
                  return upBest;
                }
              }
            }
            return {
              blob: candidate,
              size: candidate.size,
              width: curW,
              height: curH,
              quality: q
            };
          }
        }

        // Не уложились даже на quality 0.30 — уменьшаем разрешение
        const shrinkFactor = Math.min(0.80, Math.max(0.45, Math.sqrt((limitBytes * 0.90) / Math.max(1, finalBlob.size))));
        curW = Math.max(160, Math.round(curW * shrinkFactor));
        curH = Math.max(160, Math.round(curH * shrinkFactor));
      }
    } finally {
      if (sourceBitmap && sourceBitmap.close) sourceBitmap.close();
      canvas.width = 0;
      canvas.height = 0;
    }

    if (!finalBlob || finalBlob.size > limitBytes) {
      throw new Error(`Не удалось сжать изображение до <= ${limitBytes} байт`);
    }
    return {
      blob: finalBlob,
      size: finalBlob.size,
      width: curW,
      height: curH,
      quality: finalQuality
    };
  }

  function normalizePhotoUrl(u) {
    if (!u || typeof u !== 'string') return '';
    const trimmed = u.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('//')) {
      return 'https:' + trimmed;
    }
    if (trimmed.startsWith('/')) {
      const origin = /^\/p\/u\//i.test(trimmed)
        ? 'https://wikimapia.org'
        : (config.photosOrigin || 'https://photos.wikimapia.org');
      return `${origin}${trimmed}`;
    }
    return trimmed.replace(/^http:\/\//i, 'https://');
  }

  function normalizePhotoResponseList(arr) {
    const urlFields = ['big_url', 'thumbnail_url', 'thumbnailRetina_url', '960_url', '1280_url', 'large_url', 'url'];
    return arr.map(item => {
      if (!item || typeof item !== 'object') return item;
      const copy = { ...item };
      for (const f of urlFields) {
        if (copy[f]) copy[f] = normalizePhotoUrl(copy[f]);
      }
      return copy;
    });
  }

  function parsePhotoUploadResponse(res) {
    const raw = typeof res.rawText === 'string' ? res.rawText.trim() : '';
    if (!raw) {
      if (res.status === 403) {
        const err = new Error('Сессия не авторизована (HTTP 403). Пожалуйста, войдите в Wikimapia заново.');
        err.authError = true;
        throw err;
      }
      const emptyErr = new Error(`Фотосервер вернул пустой ответ (HTTP ${res.status})`);
      emptyErr.emptyBody = true;
      throw emptyErr;
    }

    const data = safeParseJson(raw);
    if (!data) {
      if (res.status === 403) {
        const err = new Error('Сессия не авторизована (HTTP 403). Пожалуйста, войдите в Wikimapia заново.');
        err.authError = true;
        throw err;
      }
      throw new Error(`Некорректный ответ сервера фото (HTTP ${res.status}): ${raw.slice(0, 200)}`);
    }

    if (!Array.isArray(data) && Number(data.code) === 403) {
      const err = new Error('Сессия не авторизована (code 403). Пожалуйста, войдите в Wikimapia заново.');
      err.authError = true;
      throw err;
    }

    if (!Array.isArray(data) && data.debug && data.debug.code) {
      const msg = data.debug.message || `Ошибка фотосервера (${data.debug.code})`;
      const err = new Error(msg);
      const dbgCode = Number(data.debug.code);
      err.debugCode = dbgCode;
      err.apiError = true;
      if (dbgCode === 403 || dbgCode === 2001 || /auth|login|denied|token/i.test(msg)) err.authError = true;
      throw err;
    }

    const items = Array.isArray(data)
      ? data
      : (Array.isArray(data.photos) ? data.photos : (data.id ? [data] : null));

    if (Array.isArray(items) && items.length > 0) {
      const first = items[0];
      if (first && Number(first.id) === 0 && Number(first.error) === 4) {
        const boundaryErr = new Error('Ошибка multipart/boundary: сервер не увидел файл (error 4)');
        boundaryErr.boundaryError = true;
        throw boundaryErr;
      }
      if (first && first.error) {
        const codeStr = String(first.error);
        let msg = `Ошибка загрузки фото (${codeStr})`;
        if (codeStr === 'photoExists') msg = 'Это фото уже загружено в объект';
        else if (codeStr === 'minFileSize') msg = 'Файл слишком мал для загрузки (minFileSize)';
        else if (codeStr === 'maxNumberOfFiles') msg = 'Слишком много загрузок подряд, подождите немного';
        const err = new Error(msg);
        err.photoErrorCode = codeStr;
        throw err;
      }
      if (first && Number(first.id) > 0) {
        return normalizePhotoResponseList(items);
      }
    }

    throw new Error(`Неожиданный ответ фотосервера: ${raw.slice(0, 300)}`);
  }

  function buildMultipartBinaryPayload(fieldName, fileName, mimeType, fileBytes, boundary) {
    const enc = new TextEncoder();
    const headBytes = enc.encode(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`
    );
    const tailBytes = enc.encode(`\r\n--${boundary}--\r\n`);
    const bodyBytes = new Uint8Array(headBytes.length + fileBytes.length + tailBytes.length);
    bodyBytes.set(headBytes, 0);
    bodyBytes.set(fileBytes, headBytes.length);
    bodyBytes.set(tailBytes, headBytes.length + fileBytes.length);
    return bodyBytes;
  }

  async function upload_photo(objectId, fileOrBlob, opts = {}) {
    if (opts && typeof opts.url === 'string' && opts.url.trim() && !fileOrBlob) {
      return upload_photo_from_url(objectId, opts.url.trim(), opts);
    }
    const id = parseInt(objectId, 10);
    if (!id || id <= 0) throw new Error('Некорректный object_id для загрузки фото');
    if (!isAuthenticated()) {
      const authErr = new Error('Требуется авторизация на Wikimapia (отсутствуют uid/pwh)');
      authErr.authError = true;
      throw authErr;
    }

    const compressed = await compressImageForWikimapia(fileOrBlob, opts.maxBytes, {
      forceCompress: !opts.skipCompression && !(/image\/jpe?g/i.test(fileOrBlob?.type || '') && fileOrBlob?.size >= config.minPhotoBytesSkipRecompress)
    });

    if (compressed.blob.size > config.maxPhotoBytes) {
      throw new Error(`Размер JPEG (${compressed.blob.size} байт) превышает лимит ${config.maxPhotoBytes} байт`);
    }

    const apiKey = resolveApiKey(opts.apiKey);
    const uploaderUrlHttps = `${config.photosUrl}?object_id=${encodeURIComponent(id)}`;
    const uploaderUrlHttp = uploaderUrlHttps.replace(/^https:\/\//i, 'http://');
    const apiPhotoHttp = apiKey
      ? `http://api.photos.wikimapia.org/?function=place.addphoto&format=json&key=${encodeURIComponent(apiKey)}&place_id=${encodeURIComponent(id)}`
      : '';
    const apiPhotoHttps = apiKey
      ? `https://api.photos.wikimapia.org/?function=place.addphoto&format=json&key=${encodeURIComponent(apiKey)}&place_id=${encodeURIComponent(id)}`
      : '';

    const fileBytes = new Uint8Array(await compressed.blob.arrayBuffer());
    const hasNativeHttp = isCapacitorRuntime();
    const uploadMode = config.proxyMode || 'auto';
    const allowProxyFallback = (uploadMode === 'auto') && !opts.noProxyFallback;
    const shouldTryDirectNative = hasNativeHttp && ((uploadMode === 'direct') || (uploadMode === 'auto' && !isDirectInCooldown()));

    let lastDirectErr = null;
    if (shouldTryDirectNative) {
      await syncNativeCookies(session.uid, session.pwh);
      const fileBase64 = uint8ToBase64(fileBytes);

      const uploadTargets = [
        { url: uploaderUrlHttps, field: 'files[]' },
        ...(apiPhotoHttp ? [{ url: apiPhotoHttp, field: 'files' }, { url: apiPhotoHttp, field: 'files[]' }] : []),
        ...(apiPhotoHttps ? [{ url: apiPhotoHttps, field: 'files' }] : []),
        ...(uploaderUrlHttp !== uploaderUrlHttps ? [{ url: uploaderUrlHttp, field: 'files[]' }] : [])
      ];

      for (const tgt of uploadTargets) {
        const tsBoundary = `--${Date.now()}${Math.floor(Math.random() * 1000)}`;
        try {
          const resForm = await httpRequest({
            method: 'POST',
            url: tgt.url,
            action: 'Загрузка фото',
            headers: {
              'Content-Type': `multipart/form-data; boundary=${tsBoundary}`,
              'User-Agent': config.userAgent,
              'Cookie': getCookieHeader()
            },
            isBinary: true,
            capacitorDataType: 'formData',
            capacitorFormData: [
              {
                key: tgt.field,
                value: fileBase64,
                type: 'base64File',
                contentType: 'image/jpeg',
                fileName: 'photo.jpg'
              }
            ],
            timeoutMs: opts.timeoutMs
          });
          const parsed = parsePhotoUploadResponse(resForm);
          markDirectSuccess();
          return parsed;
        } catch (err) {
          if (err && err.photoErrorCode) throw err;
          lastDirectErr = err;
          if (err && err.authError) {
            if (allowProxyFallback) {
              markDirectFailed(err.message);
              break;
            }
            throw err;
          }
        }

        const rawBoundary = '------------------------WmModB' + Date.now();
        const bodyBytes = buildMultipartBinaryPayload(tgt.field, 'photo.jpg', 'image/jpeg', fileBytes, rawBoundary);
        try {
          const resRaw = await httpRequest({
            method: 'POST',
            url: tgt.url,
            action: 'Загрузка фото',
            headers: {
              'Content-Type': `multipart/form-data; boundary=${rawBoundary}`,
              'User-Agent': config.userAgent,
              'Cookie': getCookieHeader()
            },
            body: bodyBytes,
            isBinary: true,
            capacitorDataType: 'file',
            timeoutMs: opts.timeoutMs
          });
          const parsed = parsePhotoUploadResponse(resRaw);
          markDirectSuccess();
          return parsed;
        } catch (err) {
          if (err && err.photoErrorCode) throw err;
          lastDirectErr = err;
          if (err && err.authError) {
            if (allowProxyFallback) {
              markDirectFailed(err.message);
              break;
            }
            throw err;
          }
        }
      }

      if (!allowProxyFallback) {
        try {
          const fd = new FormData();
          fd.append('files[]', compressed.blob, 'photo.jpg');
          const ctl = new AbortController();
          const t = setTimeout(() => ctl.abort(), Number(opts.timeoutMs || config.timeoutMs) || DEFAULT_CONFIG.timeoutMs);
          try {
            const fetchRes = await fetch(uploaderUrlHttps, {
              method: 'POST',
              body: fd,
              credentials: 'include',
              signal: ctl.signal
            });
            const rawText = await fetchRes.text();
            pushDebugLog({
              action: 'Загрузка фото',
              method: 'POST',
              url: sanitizeUrlForLog(uploaderUrlHttps),
              transport: 'fetch(fallback)',
              status: fetchRes.status,
              raw: rawText
            });
            return parsePhotoUploadResponse({ status: fetchRes.status, ok: fetchRes.ok, rawText });
          } finally {
            clearTimeout(t);
          }
        } catch (fetchErr) {
          if (fetchErr && (fetchErr.authError || fetchErr.photoErrorCode)) throw fetchErr;
        }
        throw lastDirectErr || new Error('Не удалось загрузить фото на сервер');
      }

      markDirectFailed(lastDirectErr && lastDirectErr.message ? lastDirectErr.message : 'Сбой прямой загрузки фото');
    }

    if (uploadMode === 'direct') {
      const fd = new FormData();
      fd.append('files[]', compressed.blob, 'photo.jpg');
      const res = await httpRequest({
        method: 'POST',
        url: uploaderUrlHttps,
        action: 'Загрузка фото',
        browserFormData: fd,
        isBinary: true,
        credentials: 'include',
        timeoutMs: opts.timeoutMs,
        viaProxy: false
      });
      return parsePhotoUploadResponse(res);
    }

    const proxyCandidates = getProxyCandidates(uploadMode === 'auto' ? 'proxy' : uploadMode);
    if (!proxyCandidates.length) {
      throw lastDirectErr || new Error('Не настроены URL прокси-серверов (Yandex / Cloudflare)');
    }

    const browserTargets = [
      { url: uploaderUrlHttps, field: 'files[]' },
      ...(apiPhotoHttps ? [{ url: apiPhotoHttps, field: 'files' }] : (!apiPhotoHttps && apiPhotoHttp ? [{ url: apiPhotoHttp, field: 'files' }] : []))
    ];
    const baseTimeout = Math.max(2000, Number(opts.timeoutMs || config.timeoutMs) || DEFAULT_CONFIG.timeoutMs);

    let lastBrowserErr = null;
    for (let pi = 0; pi < proxyCandidates.length; pi++) {
      const p = proxyCandidates[pi];
      const hasNextProxy = pi < proxyCandidates.length - 1;
      const attemptTimeout = hasNextProxy ? Math.min(baseTimeout, 18000) : baseTimeout;

      for (const tgt of browserTargets) {
        const proxiedUrl = buildProxiedUrl(p.url, tgt.url);
        try {
          let res;
          if (hasNativeHttp) {
            const rawBoundary = '------------------------WmModB' + Date.now();
            const bodyBytes = buildMultipartBinaryPayload(tgt.field, 'photo.jpg', 'image/jpeg', fileBytes, rawBoundary);
            res = await httpRequest({
              method: 'POST',
              url: proxiedUrl,
              action: 'Загрузка фото',
              headers: {
                'Content-Type': `multipart/form-data; boundary=${rawBoundary}`,
                'Cookie': getCookieHeader()
              },
              body: bodyBytes,
              isBinary: true,
              capacitorDataType: 'file',
              timeoutMs: attemptTimeout,
              viaProxy: true,
              proxyId: p.id
            });
          } else {
            const fd = new FormData();
            fd.append(tgt.field, compressed.blob, 'photo.jpg');
            res = await httpRequest({
              method: 'POST',
              url: proxiedUrl,
              action: 'Загрузка фото',
              headers: { 'Cookie': getCookieHeader() },
              browserFormData: fd,
              isBinary: true,
              credentials: 'omit',
              timeoutMs: attemptTimeout,
              viaProxy: true,
              proxyId: p.id
            });
          }
          if (isProxyFailoverResponse(res)) {
            const proxyErr = new Error(`Прокси ${p.name} вернул HTTP ${res.status}`);
            markProxyFailed(p.id, proxyErr.message, proxyCandidates);
            lastBrowserErr = proxyErr;
            break; // Прокси недоступен — сразу переходим ко второму прокси
          }
          const parsed = parsePhotoUploadResponse(res);
          markProxySuccess(p.id);
          return parsed;
        } catch (err) {
          lastBrowserErr = err;
          if (err && (err.authError || err.photoErrorCode)) throw err;
          if (err && err.isNetworkOrTimeout) {
            markProxyFailed(p.id, err.message, proxyCandidates);
            break; // Сетевой сбой / таймаут — переходим ко второму прокси
          }
          if (hasNativeHttp && err && (err.boundaryError || err.emptyBody)) {
            try {
              const fd = new FormData();
              fd.append(tgt.field, compressed.blob, 'photo.jpg');
              const ctl = new AbortController();
              const t = setTimeout(() => ctl.abort(), attemptTimeout);
              try {
                const fetchRes = await fetch(proxiedUrl, {
                  method: 'POST',
                  headers: { 'X-WM-Cookie': getCookieHeader() },
                  body: fd,
                  credentials: 'omit',
                  signal: ctl.signal
                });
                const rawText = await fetchRes.text();
                pushDebugLog({
                  action: 'Загрузка фото',
                  method: 'POST',
                  url: sanitizeUrlForLog(proxiedUrl),
                  transport: `fetch(proxy:${p.id})`,
                  status: fetchRes.status,
                  viaProxy: true,
                  proxyId: p.id,
                  raw: rawText
                });
                const parsedFetch = parsePhotoUploadResponse({ status: fetchRes.status, ok: fetchRes.ok, rawText });
                markProxySuccess(p.id);
                return parsedFetch;
              } finally {
                clearTimeout(t);
              }
            } catch (fetchErr) {
              if (fetchErr && (fetchErr.authError || fetchErr.photoErrorCode)) throw fetchErr;
              lastBrowserErr = fetchErr;
            }
          }
        }
      }
    }

    throw lastBrowserErr || lastDirectErr || new Error('Не удалось загрузить фото на сервер через прокси');
  }

  async function upload_photos(objectId, files, onProgress = null, opts = {}) {
    const list = Array.from(files || []).filter(Boolean);
    const results = [];
    const errors = [];

    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      if (typeof onProgress === 'function') {
        onProgress({ index: i, total: list.length, phase: 'uploading', file });
      }
      try {
        const res = await upload_photo(objectId, file, opts);
        results.push({ file, res });
        if (typeof onProgress === 'function') {
          onProgress({ index: i + 1, total: list.length, phase: 'done', file, result: res });
        }
      } catch (err) {
        errors.push({ file, error: err });
        if (typeof onProgress === 'function') {
          onProgress({ index: i + 1, total: list.length, phase: 'error', file, error: err });
        }
        if (err && (err.authError || opts.stopOnError)) {
          throw err;
        }
      }
      if (i < list.length - 1) {
        await new Promise(r => setTimeout(r, 300));
      }
    }

    return { uploaded: results, errors, total: list.length };
  }

  async function upload_photo_from_url(objectId, imageUrl, opts = {}) {
    const cleanUrl = String(imageUrl || '').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      throw new Error('Укажите корректную HTTP/HTTPS ссылку на изображение');
    }

    let blob = null;
    if (isCapacitorRuntime()) {
      const apkCandidates = config.proxyMode === 'direct'
        ? [{ url: cleanUrl, viaProxy: false, proxyId: '' }]
        : [
            ...(config.proxyMode === 'auto' ? [{ url: cleanUrl, viaProxy: false, proxyId: '' }] : []),
            ...getProxyCandidates(config.proxyMode === 'auto' ? 'proxy' : config.proxyMode).map(p => ({
              url: buildProxiedUrl(p.url, cleanUrl),
              viaProxy: true,
              proxyId: p.id
            }))
          ];
      let apkLastErr = null;
      for (const cand of apkCandidates) {
        try {
          const res = await httpRequest({
            method: 'GET',
            url: cand.url,
            action: 'Скачивание фото по ссылке',
            headers: cand.viaProxy ? {} : { 'User-Agent': config.userAgent },
            responseType: 'arraybuffer',
            timeoutMs: opts.timeoutMs || 25000,
            viaProxy: cand.viaProxy,
            proxyId: cand.proxyId
          });
          if (res.ok && res.rawData) {
            const bytes = base64ToUint8(res.rawData);
            const cType = (res.headers && (res.headers['content-type'] || res.headers['Content-Type'])) || 'image/jpeg';
            if (bytes.length > 128 && !/text\/html/i.test(cType)) {
              blob = new Blob([bytes], { type: cType.split(';')[0] || 'image/jpeg' });
              break;
            }
          }
        } catch (err) {
          apkLastErr = err;
        }
      }
      if (!blob) {
        throw apkLastErr || new Error('Не удалось скачать изображение по ссылке');
      }
    } else {
      const candidates = [{ url: cleanUrl, viaProxy: false, proxyId: '' }];
      getProxyCandidates('auto').forEach(p => {
        candidates.push({ url: buildProxiedUrl(p.url, cleanUrl), viaProxy: true, proxyId: p.id });
      });
      candidates.push(
        { url: `https://corsproxy.io/?url=${encodeURIComponent(cleanUrl)}`, viaProxy: true, proxyId: 'corsproxy' },
        { url: `https://api.allorigins.win/raw?url=${encodeURIComponent(cleanUrl)}`, viaProxy: true, proxyId: 'allorigins' }
      );
      let lastErr = null;
      for (const cand of candidates) {
        try {
          const r = await httpRequest({
            method: 'GET',
            url: cand.url,
            action: 'Скачивание фото по ссылке',
            responseType: 'blob',
            credentials: 'omit',
            timeoutMs: opts.timeoutMs || 20000,
            viaProxy: cand.viaProxy,
            proxyId: cand.proxyId
          });
          if (r.ok && r.blob && r.blob.size > 128 && (!r.blob.type || !r.blob.type.includes('text/html'))) {
            blob = r.blob;
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      if (!blob) {
        throw lastErr || new Error('Не удалось скачать изображение по ссылке (возможна блокировка CORS)');
      }
    }

    return upload_photo(objectId, blob, opts);
  }

  // =========================================================================
  // 3. СОЗДАНИЕ И РЕДАКТИРОВАНИЕ ОБЪЕКТА (place.update)
  // =========================================================================
  function formatPolygonLonLat(polygon, closeRing = false) {
    if (typeof polygon === 'string') return polygon.trim();
    if (!Array.isArray(polygon) || polygon.length < 3) return '';
    const coords = [];
    for (let i = 0; i < polygon.length; i++) {
      const pt = polygon[i];
      if (!pt) continue;
      const lat = Number(Array.isArray(pt) ? pt[0] : pt.lat);
      const lon = Number(Array.isArray(pt) ? pt[1] : (pt.lon !== undefined ? pt.lon : pt.lng));
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const pair = `${lon.toFixed(6)},${lat.toFixed(6)}`;
      if (coords.length === 0 || coords[coords.length - 1] !== pair) {
        coords.push(pair);
      }
    }
    if (coords.length > 2 && coords[0] === coords[coords.length - 1]) {
      coords.pop();
    }
    if (coords.length < 3) return '';
    if (closeRing) {
      coords.push(coords[0]);
    }
    return coords.join(',');
  }

  function buildMultipartFieldsBody(params, boundary) {
    let bodyStr = '';
    for (const [k, v] of params.entries()) {
      bodyStr +=
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="${k}"\r\n` +
        `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
        `${v}\r\n`;
    }
    bodyStr += `--${boundary}--\r\n`;
    return bodyStr;
  }

  function formatPointLatLon(point) {
    if (!point) return '';
    if (typeof point === 'string') return point.trim();
    if (Array.isArray(point) && point.length >= 2) {
      return `${Number(point[0]).toFixed(6)},${Number(point[1]).toFixed(6)}`;
    }
    if (typeof point === 'object' && point.lat != null) {
      const lon = point.lon !== undefined ? point.lon : point.lng;
      if (lon != null) return `${Number(point.lat).toFixed(6)},${Number(lon).toFixed(6)}`;
    }
    return '';
  }

  function computePlaceUpdateTimeParam(bodyParams) {
    let sum = 0;
    for (const [, val] of bodyParams.entries()) {
      const str = String(val || '');
      if (str.length >= 8) {
        sum += str.charCodeAt(4) + str.charCodeAt(2);
      }
    }
    return `${Date.now()}.${sum}`;
  }

  async function verifyPlaceUpdateAfterTimeout({ isEdit, placeId, title, description, polygon, point, parentId, language, onVerifyProgress = null, immediateFirst = false }) {
    if (!WM.api) return null;
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const normTitle = String(title || '').trim().toLowerCase();

    if (isEdit && placeId > 0 && typeof WM.api.place === 'function') {
      const delays = immediateFirst ? [0, 2500, 3500] : [1800, 2800, 3800];
      for (let attempt = 0; attempt < delays.length; attempt++) {
        if (typeof onVerifyProgress === 'function') {
          try { onVerifyProgress({ attempt: attempt + 1, total: delays.length }); } catch (e) {}
        }
        if (delays[attempt] > 0) await wait(delays[attempt]);
        try {
          const fresh = await WM.api.place(placeId, language || 'ru', true);
          if (fresh && fresh.id != null) {
            const srvTitle = String(fresh.title || '').trim().toLowerCase();
            const srvDesc = String(fresh.description || '');
            const titleOk = !normTitle || srvTitle === normTitle;
            const descOk = description === undefined || description === null || srvDesc === String(description);
            if (titleOk && descOk) {
              return {
                id: Number(fresh.id) || placeId,
                code: 20,
                message: UPDATE_PLACE_CODES[20],
                recoveredFromTimeout: true,
                raw: fresh
              };
            }
          }
        } catch (e) {}
      }
      return null;
    }

    let refLat = NaN;
    let refLon = NaN;
    if (Array.isArray(point) && point.length >= 2) {
      refLat = Number(point[0]);
      refLon = Number(point[1]);
    } else if (typeof point === 'string' && point.includes(',')) {
      const parts = point.split(',');
      refLat = parseFloat(parts[0]);
      refLon = parseFloat(parts[1]);
    } else if (Array.isArray(polygon) && polygon.length >= 3) {
      let sLat = 0;
      let sLon = 0;
      let cnt = 0;
      for (const pt of polygon) {
        if (!pt) continue;
        const la = Number(Array.isArray(pt) ? pt[0] : pt.lat);
        const lo = Number(Array.isArray(pt) ? pt[1] : (pt.lon !== undefined ? pt.lon : pt.lng));
        if (isFinite(la) && isFinite(lo)) {
          sLat += la;
          sLon += lo;
          cnt++;
        }
      }
      if (cnt > 0) {
        refLat = sLat / cnt;
        refLon = sLon / cnt;
      }
    }

    const existingIds = new Set();
    if (WM.cache && WM.cache.objects) {
      for (const k of WM.cache.objects.keys()) {
        existingIds.add(Number(k));
      }
    }

    const delays = immediateFirst ? [0, 2800, 3800, 4800] : [1800, 2800, 3800, 4800];
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (typeof onVerifyProgress === 'function') {
        try { onVerifyProgress({ attempt: attempt + 1, total: delays.length }); } catch (e) {}
      }
      if (delays[attempt] > 0) await wait(delays[attempt]);
      const candidates = [];

      if (parentId > 0 && typeof WM.api.place === 'function') {
        try {
          const parentDetail = await WM.api.place(parentId, language || 'ru', true);
          const children = parentDetail && parentDetail.children
            ? (Array.isArray(parentDetail.children) ? parentDetail.children : Object.values(parentDetail.children))
            : [];
          for (const ch of children) {
            if (ch && ch.id != null) candidates.push(ch);
          }
        } catch (e) {}
      }

      if (isFinite(refLat) && isFinite(refLon) && typeof WM.api.nearest === 'function') {
        try {
          const nearRes = await WM.api.nearest(refLat, refLon, 50);
          const nearItems = (nearRes && (nearRes.places || nearRes.folder)) || (Array.isArray(nearRes) ? nearRes : []);
          if (Array.isArray(nearItems)) candidates.push(...nearItems);
        } catch (e) {}
      }

      if (isFinite(refLat) && isFinite(refLon) && typeof WM.api.box === 'function') {
        try {
          const eps = 0.0015;
          const boxRes = await WM.api.box({
            w: refLon - eps,
            s: refLat - eps,
            e: refLon + eps,
            n: refLat + eps
          }, 1);
          const boxItems = (boxRes && (boxRes.folder || boxRes.places)) || (Array.isArray(boxRes) ? boxRes : []);
          if (Array.isArray(boxItems)) candidates.push(...boxItems);
        } catch (e) {}
      }

      if (normTitle && typeof WM.api.search === 'function') {
        try {
          const searchItems = await WM.api.search(title, refLat, refLon, { limit: 15 });
          if (Array.isArray(searchItems)) candidates.push(...searchItems);
        } catch (e) {}
      }

      const matches = [];
      for (const item of candidates) {
        if (!item || item.id == null) continue;
        const nid = Number(item.id);
        if (existingIds.size > 0 && existingIds.has(nid)) continue;
        const itemTitle = String(item.title || item.name || '').trim().toLowerCase();
        if (normTitle && itemTitle !== normTitle) continue;

        const loc = item.location || {};
        const itemLat = parseFloat(item.lat ?? loc.lat ?? ((loc.north != null && loc.south != null) ? (+loc.north + +loc.south) / 2 : NaN));
        const itemLon = parseFloat(item.lon ?? loc.lon ?? ((loc.east != null && loc.west != null) ? (+loc.east + +loc.west) / 2 : NaN));
        if (isFinite(refLat) && isFinite(refLon) && isFinite(itemLat) && isFinite(itemLon)) {
          if (Math.abs(itemLat - refLat) > 0.015 || Math.abs(itemLon - refLon) > 0.015) continue;
        }
        matches.push(item);
      }

      if (matches.length > 0) {
        matches.sort((a, b) => Number(b.id) - Number(a.id));
        const found = matches[0];
        const foundId = Number(found.id);
        if (foundId > 0) {
          return {
            id: foundId,
            code: 20,
            message: UPDATE_PLACE_CODES[20],
            recoveredFromTimeout: true,
            raw: found
          };
        }
      }
    }

    return null;
  }

  async function update_place(placeData, opts = {}) {
    if (!isAuthenticated()) {
      const authErr = new Error('Требуется авторизация на Wikimapia (отсутствуют uid/pwh)');
      authErr.authError = true;
      throw authErr;
    }
    if (!placeData || typeof placeData !== 'object') throw new Error('Не переданы данные объекта');

    const placeId = placeData.place_id != null ? Number(placeData.place_id) : 0;
    const isEdit = placeId > 0;
    const parentId = placeData.parent_id != null ? Number(placeData.parent_id) : 0;
    const title = String(placeData.title || '').trim();
    const polygonStr = formatPolygonLonLat(placeData.polygon);
    const pointStr = formatPointLatLon(placeData.point);

    if (!isEdit && parentId > 0 && !title) {
      throw new Error(UPDATE_PLACE_CODES[15]);
    }
    if (!isEdit && !title) {
      throw new Error('Укажите название объекта (title)');
    }
    if (!isEdit && !polygonStr && !pointStr && !(parentId > 0)) {
      throw new Error('Укажите контур (минимум 3 точки), точку (point) или родительское здание (parent_id)');
    }

    const language = String(placeData.language || config.defaultLanguage || 'ru').trim();
    const apiKey = resolveApiKey(opts.apiKey);
    if (!apiKey) throw new Error('Не указан API-ключ Wikimapia');

    const bodyParams = new URLSearchParams();
    bodyParams.set('format', 'json');
    bodyParams.set('key', apiKey);
    bodyParams.set('language', language);
    bodyParams.set('place_id', String(isEdit ? placeId : 0));

    if (polygonStr) {
      bodyParams.set('polygon', polygonStr);
    } else if (pointStr) {
      bodyParams.set('point', pointStr);
    }
    if (parentId > 0) {
      bodyParams.set('parent_id', String(parentId));
    }

    if (title) bodyParams.set('title', title);
    if (placeData.description !== undefined && placeData.description !== null) {
      bodyParams.set('description', String(placeData.description));
    }

    if (placeData.is_building !== undefined) {
      const isBld = (placeData.is_building === 1 || placeData.is_building === '1' || placeData.is_building === true);
      bodyParams.set('is_building', isBld ? '1' : '0');
    }

    if (placeData.wikipedia !== undefined && placeData.wikipedia !== null) {
      const wikiVal = String(placeData.wikipedia).trim();
      if (wikiVal || isEdit) {
        bodyParams.set('wikipedia', wikiVal);
      }
    }
    if (placeData.website !== undefined && placeData.website !== null) {
      const siteVal = String(placeData.website).trim();
      if (siteVal || isEdit) {
        bodyParams.set('website', siteVal);
      }
    }
    const hasAddressInput =
      placeData.street_name !== undefined ||
      placeData.street_id !== undefined ||
      placeData.building_number !== undefined ||
      !!placeData.clear_address;
    if (hasAddressInput) {
      const hasStreetName = placeData.street_name !== undefined && placeData.street_name !== null && String(placeData.street_name).trim() !== '';
      const hasStreetId = placeData.street_id !== undefined && placeData.street_id !== '' && placeData.street_id !== null && String(placeData.street_id) !== '0';
      if (hasStreetId) {
        bodyParams.set('street_id', String(placeData.street_id));
      } else if (hasStreetName || placeData.clear_address) {
        bodyParams.set('street_id', '0');
      }
      if (hasStreetName) {
        bodyParams.set('street_name', String(placeData.street_name).trim());
      }
      if (placeData.building_number !== undefined && placeData.building_number !== null) {
        const bNum = String(placeData.building_number).trim();
        if (bNum !== '' || placeData.clear_address || hasStreetId || hasStreetName) {
          bodyParams.set('building_number', bNum);
        }
      }
    }

    const rawTags = placeData.tags_ids !== undefined
      ? placeData.tags_ids
      : (placeData.categories !== undefined ? placeData.categories : placeData.tags);
    if (rawTags !== undefined && rawTags !== null) {
      const tagIds = (Array.isArray(rawTags) ? rawTags : String(rawTags).split(','))
        .map(v => (typeof v === 'object' && v ? (v.id ?? v.tag_id ?? v.category_id) : v))
        .map(v => parseInt(String(v || '').trim(), 10))
        .filter(n => isFinite(n) && n > 0);
      const uniqueIds = Array.from(new Set(tagIds));
      if (uniqueIds.length) {
        bodyParams.set('tags_ids', uniqueIds.join(','));
      } else if (isEdit && (placeData.clear_tags || (Array.isArray(rawTags) && rawTags.length === 0))) {
        bodyParams.set('tags_ids', '');
      }
    }

    if (Array.isArray(placeData.photo_actions) && placeData.photo_actions.length > 0) {
      placeData.photo_actions.forEach((act, idx) => {
        if (!act || act.photo_id == null) return;
        const actionVal = (Number(act.action) === 0 || act.action === '0' || act.action === 'restore') ? '0' : '1';
        bodyParams.set(`photo_actions[${idx}][action]`, actionVal);
        bodyParams.set(`photo_actions[${idx}][photo_id]`, String(act.photo_id));
      });
    }

    const buildParamsForPolygon = (polyOverride, extraTitle = '') => {
      const p = new URLSearchParams(bodyParams.toString());
      if (polyOverride === null) {
        p.delete('polygon');
      } else if (typeof polyOverride === 'string' && polyOverride) {
        p.set('polygon', polyOverride);
      }
      if (extraTitle && !p.has('title')) {
        p.set('title', extraTitle);
      }
      p.set('time', computePlaceUpdateTimeParam(p));
      return p;
    };

    const parseUpdatePlaceResponse = (res) => {
      const data = safeParseJson(res.rawText);
      if (!data) {
        throw new Error(`Некорректный ответ (HTTP ${res.status}): ${res.rawText.slice(0, 200)}`);
      }
      if (data.debug && data.debug.code) {
        const msg = data.debug.message || `Ошибка API (${data.debug.code})`;
        const err = new Error(msg);
        const dbgCode = Number(data.debug.code);
        err.debugCode = dbgCode;
        err.apiError = true;
        if (dbgCode === 403 || /auth|login|permission/i.test(msg)) err.authError = true;
        throw err;
      }
      if (data.error) {
        throw new Error(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
      }

      const respCode = data.code != null ? Number(data.code) : null;
      if (respCode !== null && respCode !== 20) {
        const codeMsg = UPDATE_PLACE_CODES[respCode] || data.message || `Ошибка сохранения (код ${respCode})`;
        const err = new Error(codeMsg);
        err.updateCode = respCode;
        if (respCode === 24 || respCode === 403) err.authError = true;
        throw err;
      }

      const objectId = Number(
        (data.action && data.action.objectId) ||
        data.id ||
        (data.place && data.place.id) ||
        (data.object && data.object.id) ||
        (isEdit ? placeId : 0)
      );

      if (respCode === 20 || objectId > 0) {
        if (objectId > 0 && WM.api && typeof WM.api.invalidatePlace === 'function') {
          WM.api.invalidatePlace(objectId);
        }
        return {
          id: objectId,
          code: respCode || 20,
          message: UPDATE_PLACE_CODES[20],
          raw: data
        };
      }

      throw new Error(`Неожиданный ответ place.update: ${res.rawText.slice(0, 300)}`);
    };

    const preferredBase = config.preferHttpForWrite ? config.httpApiUrl : config.apiUrl;
    const bases = buildApiUrlCandidates(preferredBase);
    const hasNativeHttp = isCapacitorRuntime();

    const closedPolyStr = polygonStr ? formatPolygonLonLat(placeData.polygon, true) : '';
    const variants = [{ poly: undefined, mode: 'urlencoded' }];
    if (hasNativeHttp) {
      variants.push({ poly: undefined, mode: 'multipart' });
      variants.push({ poly: undefined, mode: 'urlencoded-text' });
    }
    if (closedPolyStr && closedPolyStr !== polygonStr) {
      variants.push({ poly: closedPolyStr, mode: 'urlencoded' });
      if (hasNativeHttp) variants.push({ poly: closedPolyStr, mode: 'multipart' });
    }
    if (isEdit && polygonStr && !placeData.polygonModified) {
      variants.push({ poly: null, mode: 'urlencoded' });
      if (hasNativeHttp) variants.push({ poly: null, mode: 'multipart' });
    }

    let lastErr = null;
    let triedFallbackTitle = false;
    for (const base of bases) {
      const url = `${base}?function=place.update&format=json&key=${encodeURIComponent(apiKey)}`;
      for (let vi = 0; vi < variants.length; vi++) {
        const variant = variants[vi];
        const curParams = buildParamsForPolygon(variant.poly, variant.extraTitle || '');
        try {
          let headers = {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': config.userAgent,
            'Cookie': getCookieHeader()
          };
          let body = curParams.toString();
          let capacitorDataType = variant.mode === 'urlencoded-text' ? 'text' : null;

          if (variant.mode === 'multipart') {
            const boundary = '----WMPlaceBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
            headers['Content-Type'] = `multipart/form-data; boundary=${boundary}`;
            body = buildMultipartFieldsBody(curParams, boundary);
            capacitorDataType = 'text';
          }

          const res = await requestWithWmTransport({
            method: 'POST',
            url,
            action: isEdit ? 'Редактирование объекта' : 'Создание объекта',
            headers,
            body,
            capacitorDataType,
            timeoutMs: opts.timeoutMs,
            minTimeoutMs: 56000,
            isWrite: true,
            noRetryOnTimeout: true
          });
          return parseUpdatePlaceResponse(res);
        } catch (err) {
          lastErr = err;
          if (err.authError || err.apiError) throw err;
          if (err.isTimeout) {
            const recovered = await verifyPlaceUpdateAfterTimeout({
              isEdit,
              placeId,
              title,
              description: placeData.description,
              polygon: placeData.polygon,
              point: placeData.point,
              parentId,
              language,
              onVerifyProgress: opts.onVerifyProgress
            }).catch(() => null);
            if (recovered) {
              if (recovered.id > 0 && WM.api && typeof WM.api.invalidatePlace === 'function') {
                WM.api.invalidatePlace(recovered.id);
              }
              return recovered;
            }
            const timeoutErr = new Error(
              isEdit
                ? 'Сервер Wikimapia отвечает слишком долго. Изменения уже могли примениться на сервере — проверьте карту перед повторной отправкой.'
                : 'Сервер Wikimapia не успел прислать ответ в отведённое время, но объект уже мог создаться и появиться в вашем профиле и на карте чуть позже. Не отправляйте форму повторно, чтобы не создать дубликат.'
            );
            timeoutErr.isTimeout = true;
            timeoutErr.isNetworkOrTimeout = true;
            throw timeoutErr;
          }
          // Если это не ошибка полигона/проверки и не сбой парсинга POST-тела — не повторяем другие варианты формата
          if (err.updateCode != null && err.updateCode !== 6 && err.updateCode !== 5) {
            throw err;
          }
          if (err.isNetworkOrTimeout) {
            throw err;
          }
          if (err.updateCode === 5 && isEdit && !bodyParams.has('title') && placeData._fallbackTitle && !triedFallbackTitle) {
            triedFallbackTitle = true;
            variants.splice(vi + 1, 0, { poly: variant.poly, mode: variant.mode, extraTitle: String(placeData._fallbackTitle) });
          }
        }
      }
      if (lastErr && (lastErr.updateCode != null || lastErr.isNetworkOrTimeout)) {
        throw lastErr;
      }
    }

    throw lastErr || new Error('Не удалось сохранить объект на Wikimapia');
  }

  function create_place(placeData, opts = {}) {
    return update_place({ ...(placeData || {}), place_id: 0 }, opts);
  }

  function edit_place(placeId, placeData, opts = {}) {
    const id = parseInt(placeId, 10);
    if (!id || id <= 0) {
      return Promise.reject(new Error('Некорректный ID объекта для редактирования'));
    }
    return update_place({ ...(placeData || {}), place_id: id }, opts);
  }

  // =========================================================================
  // 4. ДОБАВЛЕНИЕ КОММЕНТАРИЯ К ОБЪЕКТУ (place.addcomment)
  // =========================================================================
  async function add_comment(objectId, message, language = null, opts = {}) {
    const id = parseInt(objectId, 10);
    if (!id || id <= 0) throw new Error('Некорректный ID объекта');
    const msgText = String(message || '').trim();
    if (!msgText) throw new Error('Текст комментария не может быть пустым');
    if (!isAuthenticated()) {
      const authErr = new Error('Требуется авторизация на Wikimapia (отсутствуют uid/pwh)');
      authErr.authError = true;
      throw authErr;
    }

    const apiKey = resolveApiKey(opts.apiKey);
    if (!apiKey) throw new Error('Не указан API-ключ Wikimapia');
    const lang = String(language || config.defaultLanguage || 'ru').trim();

    const guestName = String((opts && (opts.guest_name || opts.guestName)) || '').trim();
    const boundary = '----WMCommentBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    let bodyStr =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="message"\r\n` +
      `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
      `${msgText}\r\n`;
    if (guestName) {
      bodyStr +=
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="guest_name"\r\n` +
        `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
        `${guestName}\r\n`;
    }
    bodyStr += `--${boundary}--\r\n`;

    const preferredBase = config.preferHttpForWrite ? config.httpApiUrl : config.apiUrl;
    const bases = buildApiUrlCandidates(preferredBase);
    let lastErr = null;

    for (const base of bases) {
      const url = `${base}?function=place.addcomment&format=json&key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&place_id=${encodeURIComponent(id)}`;
      try {
        const res = await requestWithWmTransport({
          method: 'POST',
          url,
          action: 'Комментарий',
          headers: {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'User-Agent': config.userAgent,
            'Cookie': getCookieHeader()
          },
          body: bodyStr,
          capacitorDataType: 'text',
          timeoutMs: opts.timeoutMs,
          minTimeoutMs: 30000,
          isWrite: true,
          noRetryOnTimeout: true
        });

        const data = safeParseJson(res.rawText);
        if (!data) {
          throw new Error(`Некорректный ответ сервера (HTTP ${res.status}): ${res.rawText.slice(0, 200)}`);
        }
        const codeNum = data.code != null ? Number(data.code) : null;
        if (codeNum === 1 || data.message === 'OK') {
          if (data.comment && typeof data.comment === 'object') {
            const c = { ...data.comment };
            if (c.user_photo && typeof c.user_photo === 'string' && c.user_photo.startsWith('/')) {
              c.user_photo = normalizePhotoUrl(c.user_photo);
            }
            data.comment = c;
          }
          if (WM.api && typeof WM.api.invalidatePlace === 'function') {
            WM.api.invalidatePlace(id);
          }
          return data;
        }
        if (codeNum === 4) {
          throw new Error('Достигнут лимит комментариев. Попробуйте позже.');
        }
        const errText = (data.debug && data.debug.message) || data.message || res.rawText;
        const err = new Error(`Не удалось добавить комментарий: ${errText}`);
        if (
          codeNum === 403 ||
          (data.debug && (Number(data.debug.code) === 403 || Number(data.debug.code) === 2901))
        ) {
          err.authError = true;
        }
        throw err;
      } catch (err) {
        lastErr = err;
        if (err.authError || err.isTimeout) throw err;
      }
    }

    throw lastErr || new Error('Не удалось отправить комментарий');
  }

  // TODO: Редактирование комментариев отсутствует в официальном мобильном API Wikimapia.
  // При появлении подтверждённого веб-эндпоинта wikimapia.org реализовать запрос здесь.
  async function edit_comment(objectId, commentId, message, opts = {}) {
    throw new Error('Редактирование комментариев не поддерживается API мобильного клиента Wikimapia');
  }

  // =========================================================================
  // ПРИМЕР ПОШАГОВОГО ИСПОЛЬЗОВАНИЯ ВСЕХ МЕТОДОВ
  // =========================================================================
  async function runWorkflowExample({ username, password, placeData, commentText, photoFile }) {
    // Шаг 1: Авторизация и получение uid / pwh
    await login(username, password);

    // Шаг 2: Создание объекта (или передача готового ID через placeData.existingId)
    let objectId = placeData && placeData.existingId ? Number(placeData.existingId) : 0;
    if (!objectId) {
      const created = await create_place(placeData);
      objectId = created.id;
    }

    // Шаг 3: Добавление комментария к объекту
    let commentResult = null;
    if (commentText) {
      commentResult = await add_comment(objectId, commentText, placeData?.language || config.defaultLanguage);
    }

    // Шаг 4: Сжатие и загрузка фотографии к объекту
    let photoResult = null;
    if (photoFile) {
      photoResult = await upload_photo(objectId, photoFile);
    }

    return { objectId, commentResult, photoResult };
  }

  // =========================================================================
  // UI МОДАЛЬНЫХ ОКОН: АВТОРИЗАЦИЯ, НАСТРОЙКИ И ЖУРНАЛ
  // =========================================================================
  let pendingLoginSuccess = null;

  function openLoginModal(onSuccess = null) {
    pendingLoginSuccess = typeof onSuccess === 'function' ? onSuccess : null;
    const modal = $('modal-wm-login');
    if (!modal) return;

    const errEl = $('wm-login-error');
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    if ($('wm-login-username')) $('wm-login-username').value = session.username || '';
    if ($('wm-login-password')) $('wm-login-password').value = '';
    if ($('wm-login-uid-manual')) $('wm-login-uid-manual').value = session.uid || '';
    if ($('wm-login-pwh-manual')) $('wm-login-pwh-manual').value = session.pwh || '';

    modal.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('wmLogin');
    setTimeout(() => {
      const inp = $('wm-login-username');
      if (inp) inp.focus();
    }, 80);
  }

  function closeLoginModal(syncHistory = true) {
    const modal = $('modal-wm-login');
    const wasOpen = !!(modal && modal.classList.contains('open'));
    if (modal) modal.classList.remove('open');
    pendingLoginSuccess = null;
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('wmLogin');
    }
  }

  function escapeLogHtml(str) {
    return String(str || '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function buildDiagnosticsSummaryText() {
    const env = isCapacitorRuntime() ? 'APK (CapacitorHttp)' : 'Браузер / PWA';
    const mode = config.proxyMode || 'auto';
    const auth = isAuthenticated() ? `uid:${session.uid} (${session.username || '-'})` : 'не авторизован';
    const problems = debugLogs.filter(e => e && e.problem);
    const lines = [
      `Среда: ${env} | Прокси: ${mode} | Сессия: ${auth} | Таймаут: ${config.timeoutMs} мс`,
      `Проблем: ${problems.length} из ${debugLogs.length} запросов`
    ];
    problems.slice(0, 10).forEach((p, idx) => {
      lines.push(`${idx + 1}. [${p.action || p.method}] HTTP ${p.status ?? '-'} (${p.transport}): ${p.problem}`);
    });
    return lines.join('\n');
  }

  function renderDebugLogsList() {
    const problemsBox = $('wm-write-log-problems');
    if (problemsBox) {
      const isApk = isCapacitorRuntime();
      const mode = config.proxyMode || 'auto';
      const modeLabel = (isApk && mode === 'auto')
        ? (isDirectInCooldown() ? 'auto (direct → прокси)' : 'auto (direct + прокси)')
        : mode;
      const authLabel = isAuthenticated() ? `🔐 uid: ${session.uid}` : '⚪ Не авторизован';
      const problems = debugLogs.filter(e => e && e.problem);

      let cardHtml = '';
      if (problems.length > 0) {
        const itemsHtml = problems.slice(0, 12).map(p => {
          const metaParts = [
            p.action || p.method,
            `HTTP ${p.status ?? '--'}`,
            p.transport,
            p.durationMs != null ? `${p.durationMs} мс` : '',
            `Cookie: ${p.cookieSent ? 'да' : 'нет'}`
          ].filter(Boolean).join(' · ');
          return (
            `<div class="wm-write-problem-item">` +
              `<div class="wm-write-problem-meta">${escapeLogHtml(metaParts)}</div>` +
              `<div>${escapeLogHtml(p.problem)}</div>` +
            `</div>`
          );
        }).join('');
        cardHtml = (
          `<div class="wm-write-problem-card">` +
            `<div class="wm-write-problem-title"><span>ℹ️ События сети (${problems.length})</span></div>` +
            `<div class="wm-write-problem-list">${itemsHtml}</div>` +
          `</div>`
        );
      } else if (debugLogs.length > 0) {
        cardHtml = (
          `<div class="wm-write-problem-card is-ok">` +
            `<div class="wm-write-problem-title"><span>✅ Проблем в последних запросах не обнаружено (${debugLogs.length})</span></div>` +
          `</div>`
        );
      } else {
        cardHtml = (
          `<div class="wm-write-problem-card is-ok">` +
            `<div class="wm-write-problem-title"><span>ℹ️ Журнал пока пуст — диагностика появится после первого запроса</span></div>` +
          `</div>`
        );
      }

      problemsBox.innerHTML = (
        `<div class="wm-write-env-pills">` +
          `<span class="wm-write-env-pill">${isApk ? '📱 APK (Capacitor)' : '🌐 Браузер / PWA'}</span>` +
          `<span class="wm-write-env-pill">🔌 Прокси: ${escapeLogHtml(modeLabel)}</span>` +
          `<span class="wm-write-env-pill">${escapeLogHtml(authLabel)}</span>` +
          `<span class="wm-write-env-pill">⏱️ ${Number(config.timeoutMs) || DEFAULT_CONFIG.timeoutMs} мс</span>` +
        `</div>` +
        cardHtml
      );
    }

    const pre = $('wm-write-log-content');
    if (!pre) return;
    if (!debugLogs.length) {
      pre.textContent = 'Запросы на запись ещё не выполнялись.';
      return;
    }
    pre.textContent = debugLogs.map(entry => (
      `[${entry.ts}] ${entry.action ? entry.action + ' | ' : ''}${entry.method} ${entry.url}\n` +
      `Transport: ${entry.transport} | HTTP: ${entry.status ?? '--'}` +
      (entry.durationMs != null ? ` | ${entry.durationMs} ms` : '') +
      ` | Cookie: ${entry.cookieSent ? 'yes' : 'no'}` +
      (entry.problem ? `\nProblem: ${entry.problem}` : '') +
      (entry.error ? `\nError: ${entry.error}` : '') +
      `\nResponse: ${entry.raw || '(empty)'}\n` +
      '----------------------------------------'
    )).join('\n');
  }

  function openLogModal() {
    const modal = $('modal-wm-write-log');
    if (!modal) return;
    renderDebugLogsList();
    modal.classList.add('open');
    if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('wmWriteLog');
  }

  function closeLogModal(syncHistory = true) {
    const modal = $('modal-wm-write-log');
    const wasOpen = !!(modal && modal.classList.contains('open'));
    if (modal) modal.classList.remove('open');
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('wmWriteLog');
    }
  }

  function updateSettingsAccountUI() {
    const statusEl = $('wm-account-status');
    const btnLogin = $('btn-wm-account-login');
    const btnLogout = $('btn-wm-account-logout');
    if (statusEl) {
      if (isAuthenticated()) {
        statusEl.textContent = `✅ Вы вошли: ${session.username || 'Пользователь'} (uid: ${session.uid})`;
        statusEl.style.color = '#16a34a';
      } else {
        statusEl.textContent = '⚪ Вы не авторизованы в аккаунте Wikimapia';
        statusEl.style.color = 'var(--text-muted)';
      }
    }
    if (btnLogin) btnLogin.textContent = isAuthenticated() ? '🔄 Сменить аккаунт' : '🔐 Войти в Wikimapia';
    if (btnLogout) btnLogout.hidden = !isAuthenticated();
  }

  function updateProxyStatusUI() {
    const elStatus = $('wm-write-proxy-status');
    if (!elStatus) return;
    const mode = config.proxyMode || 'auto';
    const hasNative = isCapacitorRuntime();
    if (mode === 'direct') {
      elStatus.textContent = '📡 Прокси: отключён (только напрямую)';
      return;
    }
    if (mode === 'auto' && hasNative) {
      const candidates = getProxyCandidates('proxy');
      const active = candidates[0];
      if (isDirectInCooldown()) {
        elStatus.textContent = `📱 APK: переключено на прокси ${active ? active.name : ''} (direct недоступен)`;
      } else {
        elStatus.textContent = `📱 APK-режим: напрямую с автофолбэком на прокси (${active ? active.name : 'Yandex ⇄ CF'})`;
      }
      return;
    }
    const candidates = getProxyCandidates(mode === 'auto' ? 'proxy' : mode);
    const active = candidates[0];
    const now = Date.now();
    const cfBlocked = proxyHealth.failedAt.cf && (now - proxyHealth.failedAt.cf < PROXY_FAIL_COOLDOWN_MS);
    const yandexBlocked = proxyHealth.failedAt.yandex && (now - proxyHealth.failedAt.yandex < PROXY_FAIL_COOLDOWN_MS);

    let note = active ? `🌐 Прокси: ${active.name}` : '⚠️ Прокси не настроен';
    if (mode === 'auto' || mode === 'proxy') {
      if (cfBlocked && !yandexBlocked) note += ' (CF недоступен — переключено на Yandex)';
      else if (yandexBlocked && !cfBlocked) note += ' (Yandex недоступен — переключено на CF)';
      else if (cfBlocked && yandexBlocked) note += ' (сбой обоих прокси, повтор по кругу)';
      else note += ' (автопереключение Yandex ⇄ CF)';
    }
    elStatus.textContent = note;
  }

  function syncSettingsConfigInputs() {
    if ($('wm-write-cfg-apikey')) $('wm-write-cfg-apikey').value = config.apiKey || '';
    if ($('wm-write-cfg-apiurl')) $('wm-write-cfg-apiurl').value = config.apiUrl || DEFAULT_CONFIG.apiUrl;
    if ($('wm-write-cfg-photosurl')) $('wm-write-cfg-photosurl').value = config.photosUrl || DEFAULT_CONFIG.photosUrl;
    if ($('wm-write-cfg-proxymode')) $('wm-write-cfg-proxymode').value = config.proxyMode || 'auto';
    if ($('wm-write-cfg-yandexproxy')) $('wm-write-cfg-yandexproxy').value = config.yandexProxyUrl || DEFAULT_YANDEX_PROXY;
    if ($('wm-write-cfg-cfproxy')) $('wm-write-cfg-cfproxy').value = config.cfProxyUrl || DEFAULT_CF_PROXY;
    if ($('wm-write-cfg-timeout')) $('wm-write-cfg-timeout').value = String(config.timeoutMs || DEFAULT_CONFIG.timeoutMs);
    if ($('wm-write-cfg-lang')) $('wm-write-cfg-lang').value = config.defaultLanguage || 'ru';
    updateSettingsAccountUI();
    updateProxyStatusUI();
  }

  function initUI() {
    const modal = $('modal-wm-login');
    if (modal && !modal._wired) {
      modal._wired = true;

      $('wm-login-x')?.addEventListener('click', () => closeLoginModal(true));
      $('wm-login-cancel')?.addEventListener('click', () => closeLoginModal(true));
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeLoginModal(true);
      });

      $('btn-wm-login-eye')?.addEventListener('click', () => {
        const inp = $('wm-login-password');
        if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
      });

      const submitLogin = async () => {
        const u = $('wm-login-username')?.value.trim() || '';
        const p = $('wm-login-password')?.value || '';
        const btn = $('wm-login-submit');
        const cancelBtn = $('wm-login-cancel');
        const manualBtn = $('wm-login-manual-save');
        const errEl = $('wm-login-error');
        if (errEl) errEl.hidden = true;

        let busyEl = $('wm-login-busy-status');
        if (!busyEl && errEl && errEl.parentNode) {
          busyEl = document.createElement('div');
          busyEl.id = 'wm-login-busy-status';
          busyEl.className = 'wm-upload-status is-busy';
          busyEl.hidden = true;
          errEl.parentNode.insertBefore(busyEl, errEl);
        }

        if (!u || !p) {
          if (errEl) {
            errEl.textContent = 'Введите логин и пароль';
            errEl.hidden = false;
          }
          return;
        }

        const startedAt = Date.now();
        let timerId = 0;
        const paintLoginBusy = () => {
          const sec = Math.floor((Date.now() - startedAt) / 1000);
          if (busyEl) {
            busyEl.hidden = false;
            busyEl.innerHTML = `<span class="wm-inline-spinner"></span><span>Авторизация на сервере Wikimapia…${sec > 0 ? ` (${sec} с)` : ''}</span>`;
          }
        };

        if (btn) {
          btn.disabled = true;
          btn.classList.add('is-busy');
          btn.innerHTML = '<span class="wm-inline-spinner"></span><span>Вход…</span>';
        }
        if (cancelBtn) cancelBtn.disabled = true;
        if (manualBtn) manualBtn.disabled = true;
        paintLoginBusy();
        timerId = setInterval(paintLoginBusy, 1000);

        try {
          await login(u, p);
          clearInterval(timerId);
          timerId = 0;
          if (busyEl) busyEl.hidden = true;
          const cb = pendingLoginSuccess;
          closeLoginModal(true);
          if (WM.ui && WM.ui.showToast) WM.ui.showToast(`✅ Вы вошли в Wikimapia как ${session.username}`);
          if (cb) cb(getSession());
        } catch (err) {
          clearInterval(timerId);
          timerId = 0;
          if (busyEl) busyEl.hidden = true;
          if (errEl) {
            errEl.textContent = err && err.message ? err.message : 'Ошибка авторизации';
            errEl.hidden = false;
          }
        } finally {
          if (timerId) clearInterval(timerId);
          if (busyEl) busyEl.hidden = true;
          if (btn) {
            btn.disabled = false;
            btn.classList.remove('is-busy');
            btn.textContent = '🔐 Войти';
          }
          if (cancelBtn) cancelBtn.disabled = false;
          if (manualBtn) manualBtn.disabled = false;
        }
      };

      $('wm-login-submit')?.addEventListener('click', submitLogin);
      $('wm-login-password')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitLogin();
        }
      });

      $('wm-login-manual-save')?.addEventListener('click', () => {
        const uid = $('wm-login-uid-manual')?.value.trim() || '';
        const pwh = $('wm-login-pwh-manual')?.value.trim() || '';
        const user = $('wm-login-username')?.value.trim() || '';
        const errEl = $('wm-login-error');
        if (!uid || !pwh) {
          if (errEl) {
            errEl.textContent = 'Укажите оба значения: uid и pwh';
            errEl.hidden = false;
          }
          return;
        }
        setSession({ uid, pwh, username: user || `uid:${uid}` });
        const cb = pendingLoginSuccess;
        closeLoginModal(true);
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('✅ Сессионные куки uid/pwh сохранены');
        if (cb) cb(getSession());
      });

      $('wm-login-open-logs')?.addEventListener('click', openLogModal);
    }

    const logModal = $('modal-wm-write-log');
    if (logModal && !logModal._wired) {
      logModal._wired = true;
      $('wm-write-log-x')?.addEventListener('click', () => closeLogModal(true));
      $('wm-write-log-close')?.addEventListener('click', () => closeLogModal(true));
      logModal.addEventListener('click', (e) => {
        if (e.target === logModal) closeLogModal(true);
      });
      $('wm-write-log-clear')?.addEventListener('click', () => {
        debugLogs.length = 0;
        renderDebugLogsList();
        notifyLogUpdated();
      });
      $('wm-write-log-copy')?.addEventListener('click', async () => {
        const pre = $('wm-write-log-content');
        const fullText = buildDiagnosticsSummaryText() + '\n\n' + (pre ? pre.textContent : '');
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(fullText);
          } else {
            const ta = document.createElement('textarea');
            ta.value = fullText;
            ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          if (WM.ui && WM.ui.showToast) WM.ui.showToast('📋 Логи скопированы в буфер обмена');
        } catch (err) {
          if (WM.ui && WM.ui.showToast) WM.ui.showToast('⚠️ Не удалось скопировать логи');
        }
      });
    }

    // Привязка элементов настроек в #spoiler-wm-account
    const spoilerAcc = $('spoiler-wm-account');
    if (spoilerAcc && !spoilerAcc._wired) {
      spoilerAcc._wired = true;
      $('btn-wm-account-login')?.addEventListener('click', () => openLoginModal());
      $('btn-wm-account-logout')?.addEventListener('click', () => {
        logout().catch(() => {});
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('🚪 Вы вышли из аккаунта Wikimapia');
      });
      $('btn-wm-account-logs')?.addEventListener('click', openLogModal);
      $('btn-wm-write-cfg-save')?.addEventListener('click', () => {
        setConfig({
          apiKey: $('wm-write-cfg-apikey')?.value.trim() || '',
          apiUrl: $('wm-write-cfg-apiurl')?.value.trim() || DEFAULT_CONFIG.apiUrl,
          photosUrl: $('wm-write-cfg-photosurl')?.value.trim() || DEFAULT_CONFIG.photosUrl,
          proxyMode: $('wm-write-cfg-proxymode')?.value || 'auto',
          yandexProxyUrl: $('wm-write-cfg-yandexproxy')?.value.trim() || DEFAULT_YANDEX_PROXY,
          cfProxyUrl: $('wm-write-cfg-cfproxy')?.value.trim() || DEFAULT_CF_PROXY,
          timeoutMs: Math.max(3000, parseInt($('wm-write-cfg-timeout')?.value, 10) || DEFAULT_CONFIG.timeoutMs),
          defaultLanguage: $('wm-write-cfg-lang')?.value.trim() || 'ru'
        });
        resetProxyHealth();
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('💾 Настройки клиента записи сохранены');
      });
      $('btn-wm-write-cfg-reset')?.addEventListener('click', () => {
        resetConfig();
        resetProxyHealth();
        syncSettingsConfigInputs();
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('↺ Настройки сброшены');
      });
    }

    syncSettingsConfigInputs();
    updateLogButtonsUI();
  }

  function setConfig(patch) {
    if (!patch || typeof patch !== 'object') return getConfig();
    config = { ...config, ...patch };
    saveConfig();
    return getConfig();
  }

  function resetConfig() {
    config = { ...DEFAULT_CONFIG };
    saveConfig();
    return getConfig();
  }

  function getConfig() {
    return { ...config };
  }

  loadConfig();
  loadProxyHealth();
  loadSession();
  if (session.uid && session.pwh) {
    syncNativeCookies(session.uid, session.pwh);
  }

  WM.wmWrite = {
    UPDATE_PLACE_CODES,
    getConfig,
    setConfig,
    resetConfig,
    getSession,
    setSession,
    clearSession,
    isAuthenticated,
    getDebugLogs: () => [...debugLogs],
    clearDebugLogs: () => {
      debugLogs.length = 0;
      notifyLogUpdated();
    },
    getProblemsCount,
    updateLogButtonsUI,

    login,
    logout,
    upload_photo,
    uploadPhoto: upload_photo,
    upload_photos,
    uploadPhotos: upload_photos,
    upload_photo_from_url,
    uploadPhotoFromUrl: upload_photo_from_url,
    update_place,
    updatePlace: update_place,
    create_place,
    createPlace: create_place,
    edit_place,
    editPlace: edit_place,
    add_comment,
    addComment: add_comment,
    edit_comment,
    editComment: edit_comment,
    compressImageForWikimapia,
    verifyPlaceUpdateAfterTimeout,
    runWorkflowExample,

    openLoginModal,
    closeLoginModal,
    openLogModal,
    closeLogModal,
    syncSettingsConfigInputs,
    getProxyStatus: () => ({
      mode: config.proxyMode || 'auto',
      preferred: proxyHealth.preferred,
      failedAt: { ...proxyHealth.failedAt },
      lastUsed: proxyHealth.lastUsed
    }),
    resetProxyHealth,
    initUI
  };
})();
