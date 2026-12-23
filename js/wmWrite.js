// js/wmWrite.js — Неофициальный клиентский модуль записи в Wikimapia
(function () {
  const WM = window.WM = window.WM || {};

  const SESSION_STORAGE_KEY = 'wm_wm_session_v1';
  const CONFIG_STORAGE_KEY = 'wm_wm_write_config_v1';
  const MAX_DEBUG_LOGS = 60;

  const DEFAULT_CONFIG = {
    apiUrl: 'https://api.wikimapia.org/',
    httpApiUrl: 'http://api.wikimapia.org/',
    photosUrl: 'https://photos.wikimapia.org/ajax/photoUploader/',
    webLoginUrl: 'https://wikimapia.org/user/login/',
    apiKey: '', // Пусто = использовать активный ключ из WM.api.activeKey
    timeoutMs: 18000,
    maxPhotoBytes: 1900000,
    jpegQualityStart: 0.95,
    jpegQualityMin: 0.30,
    defaultLanguage: 'ru',
    userAgent: 'Mozilla/5.0 (Linux; Android) WikimapiaClient',
    preferHttpForWrite: true,
    debugLogging: true
  };

  let config = { ...DEFAULT_CONFIG };
  let session = { uid: '', pwh: '', username: '', updatedAt: 0 };
  const debugLogs = [];

  const $ = id => document.getElementById(id);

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

  function getCapCookiesPlugin() {
    try {
      return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorCookies;
    } catch (e) {
      return null;
    }
  }

  function isWikimapiaApiOrWebUrl(targetUrl) {
    try {
      const u = new URL(targetUrl);
      const host = u.hostname.toLowerCase();
      return (host === 'wikimapia.org' || host.endsWith('.wikimapia.org')) && host !== 'photos.wikimapia.org';
    } catch (e) {
      return false;
    }
  }

  async function clearNativeApiCookies(targetUrl = '') {
    const CapCookies = getCapCookiesPlugin();
    if (!CapCookies) {
      return { hasAnyCookies: false, hasMatchingAuth: false, cookies: {} };
    }
    if (targetUrl && !isWikimapiaApiOrWebUrl(targetUrl)) {
      return { hasAnyCookies: false, hasMatchingAuth: false, cookies: {} };
    }

    const urls = [...WIKIMAPIA_API_COOKIE_URLS];
    if (targetUrl) {
      try {
        const origin = new URL(targetUrl).origin;
        if (origin && !urls.includes(origin)) urls.unshift(origin);
      } catch (e) {}
    }

    const keysToDelete = ['PHPSESSID', 'pw', 'uid', 'pwh'];
    const tasks = [];
    for (const u of urls) {
      if (typeof CapCookies.deleteCookie === 'function') {
        for (const key of keysToDelete) {
          tasks.push(CapCookies.deleteCookie({ url: u, key }).catch(() => {}));
        }
      }
      if (typeof CapCookies.clearCookies === 'function') {
        tasks.push(CapCookies.clearCookies({ url: u }).catch(() => {}));
      }
    }
    await Promise.all(tasks);

    if (targetUrl && typeof CapCookies.getCookies === 'function') {
      let cookies = await CapCookies.getCookies({ url: targetUrl }).catch(() => null);
      if (cookies && typeof cookies === 'object') {
        const hasSessionLeak = !!(cookies.PHPSESSID || cookies.pw);
        const hasStaleAuth = (cookies.uid && String(cookies.uid) !== session.uid) || (cookies.pwh && String(cookies.pwh) !== session.pwh);
        if ((hasSessionLeak || hasStaleAuth) && typeof CapCookies.clearAllCookies === 'function') {
          await CapCookies.clearAllCookies().catch(() => {});
          if (session.uid && session.pwh && typeof CapCookies.setCookie === 'function') {
            CapCookies.setCookie({ url: 'https://photos.wikimapia.org', key: 'uid', value: String(session.uid) }).catch(() => {});
            CapCookies.setCookie({ url: 'https://photos.wikimapia.org', key: 'pwh', value: String(session.pwh) }).catch(() => {});
          }
          cookies = await CapCookies.getCookies({ url: targetUrl }).catch(() => ({}));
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
    }

    return { hasAnyCookies: false, hasMatchingAuth: false, cookies: {} };
  }

  function syncNativeCookies(uid, pwh) {
    try {
      const CapCookies = getCapCookiesPlugin();
      if (CapCookies) {
        if (typeof CapCookies.setCookie === 'function' && uid && pwh) {
          CapCookies.setCookie({ url: 'https://photos.wikimapia.org', key: 'uid', value: String(uid) }).catch(() => {});
          CapCookies.setCookie({ url: 'https://photos.wikimapia.org', key: 'pwh', value: String(pwh) }).catch(() => {});
        } else if (typeof CapCookies.deleteCookie === 'function' && (!uid || !pwh)) {
          CapCookies.deleteCookie({ url: 'https://photos.wikimapia.org', key: 'uid' }).catch(() => {});
          CapCookies.deleteCookie({ url: 'https://photos.wikimapia.org', key: 'pwh' }).catch(() => {});
        }
        clearNativeApiCookies().catch(() => {});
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

  function pushDebugLog(entry) {
    const rec = {
      ts: new Date().toISOString(),
      method: entry.method || 'GET',
      url: entry.url || '',
      transport: entry.transport || 'fetch',
      status: entry.status != null ? entry.status : null,
      raw: typeof entry.raw === 'string' ? entry.raw.slice(0, 4000) : '',
      error: entry.error || ''
    };
    debugLogs.unshift(rec);
    if (debugLogs.length > MAX_DEBUG_LOGS) debugLogs.length = MAX_DEBUG_LOGS;
    if (config.debugLogging) {
      if (rec.error) {
        console.warn(`[WM.wmWrite] ${rec.method} ${rec.url} -> HTTP ${rec.status} ERR: ${rec.error}`, rec.raw);
      } else {
        console.log(`[WM.wmWrite] ${rec.method} ${rec.url} -> HTTP ${rec.status}`, rec.raw);
      }
    }
    return rec;
  }

  function getCookieHeader() {
    if (!isAuthenticated()) return '';
    return `uid=${session.uid}; pwh=${session.pwh}`;
  }

  function sanitizeUrlForLog(url) {
    return String(url || '').replace(/([?&]password=)[^&]*/gi, '$1***');
  }

  // Универсальный HTTP-клиент: CapacitorHttp (если доступен в APK) или fetch
  async function httpRequest({ method = 'POST', url, headers = {}, body = null, isBinary = false, timeoutMs = null, credentials = 'same-origin' }) {
    const effectiveTimeout = Math.max(2000, Number(timeoutMs || config.timeoutMs) || DEFAULT_CONFIG.timeoutMs);
    const CapHttp = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;

    if (CapHttp && typeof CapHttp.request === 'function' && !isBinary) {
      try {
        const reqHeaders = { ...(headers || {}) };
        const cookieHeaderKey = Object.keys(reqHeaders).find(k => k.toLowerCase() === 'cookie');
        const cookieState = await clearNativeApiCookies(url);
        if (cookieHeaderKey && cookieState.hasAnyCookies && cookieState.hasMatchingAuth && !cookieState.cookies.PHPSESSID && !cookieState.cookies.pw) {
          delete reqHeaders[cookieHeaderKey];
        }

        const reqOpts = {
          method,
          url,
          headers: reqHeaders,
          connectTimeout: effectiveTimeout,
          readTimeout: effectiveTimeout,
          responseType: 'text'
        };
        if (body != null && method !== 'GET' && method !== 'HEAD') {
          reqOpts.data = body;
        }
        const res = await CapHttp.request(reqOpts);
        await clearNativeApiCookies(url).catch(() => {});
        const rawText = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
        pushDebugLog({
          method,
          url: sanitizeUrlForLog(url),
          transport: 'CapacitorHttp',
          status: res.status,
          raw: rawText
        });
        return {
          status: res.status,
          ok: res.status >= 200 && res.status < 300,
          headers: res.headers || {},
          rawText
        };
      } catch (err) {
        pushDebugLog({
          method,
          url: sanitizeUrlForLog(url),
          transport: 'CapacitorHttp',
          status: 0,
          error: err && err.message ? err.message : String(err)
        });
        throw err;
      }
    }

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), effectiveTimeout);
    try {
      const fetchHeaders = {};
      if (headers && typeof headers === 'object') {
        for (const [k, v] of Object.entries(headers)) {
          const lk = k.toLowerCase();
          if (lk === 'cookie' || lk === 'user-agent') continue;
          if (v != null) fetchHeaders[k] = v;
        }
      }
      const fetchOpts = {
        method,
        headers: fetchHeaders,
        credentials: credentials || 'same-origin',
        signal: ctl.signal
      };
      if (body != null && method !== 'GET' && method !== 'HEAD') {
        fetchOpts.body = body;
      }
      const res = await fetch(url, fetchOpts);
      const rawText = await res.text();
      const hdrObj = {};
      try {
        res.headers.forEach((v, k) => { hdrObj[k.toLowerCase()] = v; });
      } catch (e) {}
      pushDebugLog({
        method,
        url: sanitizeUrlForLog(url),
        transport: 'fetch',
        status: res.status,
        raw: rawText
      });
      return {
        status: res.status,
        ok: res.ok,
        headers: hdrObj,
        rawText
      };
    } catch (err) {
      const msg = (err && err.name === 'AbortError')
        ? `Таймаут запроса (${effectiveTimeout} мс)`
        : (err && err.message ? err.message : String(err));
      pushDebugLog({
        method,
        url: sanitizeUrlForLog(url),
        transport: 'fetch',
        status: 0,
        error: msg
      });
      throw new Error(msg);
    } finally {
      clearTimeout(timer);
    }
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

    // 1. Разбор Set-Cookie из заголовков
    if (headersObj && typeof headersObj === 'object') {
      const setCookieEntries = [];
      for (const [k, v] of Object.entries(headersObj)) {
        if (k.toLowerCase() === 'set-cookie' && v != null) {
          if (Array.isArray(v)) setCookieEntries.push(...v);
          else setCookieEntries.push(String(v));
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
    } else {
      add(preferredBase);
      add(config.apiUrl);
      add(config.httpApiUrl);
    }
    return list;
  }

  // =========================================================================
  // 1. АВТОРИЗАЦИЯ (получение uid и pwh)
  // =========================================================================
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
      try {
        const res = await httpRequest({
          method: 'GET',
          url: `${baseUrl}?${queryParams.toString()}`,
          headers: hasNativeHttp ? { 'User-Agent': config.userAgent } : {},
          credentials: 'same-origin',
          timeoutMs: opts.timeoutMs
        });

        const data = safeParseJson(res.rawText);
        if (data && data.debug && data.debug.code) {
          throw new Error(data.debug.message || `Ошибка API (${data.debug.code})`);
        }
        if (data && data.error) {
          throw new Error(typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error)));
        }
        if (data && data.code != null && Number(data.code) !== 200 && Number(data.code) !== 1) {
          throw new Error(data.message || `Ошибка авторизации (code ${data.code})`);
        }

        const extracted = extractCookiesFromResponse(res.headers, data);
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
          if (!hasNativeHttp) {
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
        if (browserVerifiedUid && !hasNativeHttp) {
          throw err;
        }
      }
    }

    // Fallback: веб-логин через форму сайта https://wikimapia.org/user/login/
    try {
      const webParams = new URLSearchParams();
      webParams.set('login', cleanUser);
      webParams.set('password', cleanPass);

      const webRes = await httpRequest({
        method: 'POST',
        url: config.webLoginUrl,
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

  async function compressImageForWikimapia(fileOrBlob, maxBytes = null) {
    const limitBytes = Math.min(1900000, Number(maxBytes || config.maxPhotoBytes) || 1900000);
    if (!fileOrBlob) throw new Error('Файл изображения не выбран');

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

  async function upload_photo(objectId, fileOrBlob, opts = {}) {
    const id = parseInt(objectId, 10);
    if (!id || id <= 0) throw new Error('Некорректный object_id для загрузки фото');
    if (!isAuthenticated()) throw new Error('Требуется авторизация на Wikimapia (отсутствуют uid/pwh)');

    const compressed = (fileOrBlob && fileOrBlob.type === 'image/jpeg' && fileOrBlob.size <= config.maxPhotoBytes && opts.skipCompression)
      ? { blob: fileOrBlob, size: fileOrBlob.size }
      : await compressImageForWikimapia(fileOrBlob);

    if (compressed.blob.size > config.maxPhotoBytes) {
      throw new Error(`Размер JPEG (${compressed.blob.size} байт) превышает лимит ${config.maxPhotoBytes} байт`);
    }

    const boundary = '----WMPhotoBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    const enc = new TextEncoder();
    const headBytes = enc.encode(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="files[]"; filename="photo.jpg"\r\n` +
      `Content-Type: image/jpeg\r\n\r\n`
    );
    const fileBytes = new Uint8Array(await compressed.blob.arrayBuffer());
    const tailBytes = enc.encode(`\r\n--${boundary}--\r\n`);

    const bodyBytes = new Uint8Array(headBytes.length + fileBytes.length + tailBytes.length);
    bodyBytes.set(headBytes, 0);
    bodyBytes.set(fileBytes, headBytes.length);
    bodyBytes.set(tailBytes, headBytes.length + fileBytes.length);

    const url = `${config.photosUrl}?object_id=${encodeURIComponent(id)}`;
    const res = await httpRequest({
      method: 'POST',
      url,
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'User-Agent': config.userAgent,
        'Cookie': getCookieHeader()
      },
      body: bodyBytes,
      isBinary: true,
      timeoutMs: opts.timeoutMs
    });

    const data = safeParseJson(res.rawText);
    if (!data) {
      throw new Error(`Некорректный ответ сервера фото (HTTP ${res.status}): ${res.rawText.slice(0, 200)}`);
    }
    if (!Array.isArray(data) && Number(data.code) === 403) {
      const err = new Error('Сессия не авторизована (code 403). Повторите вход в Wikimapia.');
      err.authError = true;
      throw err;
    }
    if (Array.isArray(data) && data.length > 0) {
      const first = data[0];
      if (first && Number(first.id) === 0 && Number(first.error) === 4) {
        throw new Error('Ошибка multipart/boundary: сервер не увидел поле files[] (error 4)');
      }
      if (first && first.error) {
        throw new Error(`Ошибка загрузки фото (error ${first.error}): ${JSON.stringify(first)}`);
      }
      if (first && Number(first.id) > 0) {
        return data;
      }
    }
    throw new Error(`Неожиданный ответ фотосервера: ${res.rawText.slice(0, 300)}`);
  }

  // =========================================================================
  // 3. ДОБАВЛЕНИЕ НОВОГО ОБЪЕКТА (place.update, place_id=0)
  // =========================================================================
  function formatPolygonLonLat(polygon) {
    if (typeof polygon === 'string') return polygon.trim();
    if (!Array.isArray(polygon) || polygon.length < 3) return '';
    return polygon.map(pt => {
      if (Array.isArray(pt)) {
        // Если передан объект {lat, lng} или [lat, lng]
        return `${Number(pt[1]).toFixed(6)},${Number(pt[0]).toFixed(6)}`;
      }
      const lon = pt.lon !== undefined ? pt.lon : pt.lng;
      return `${Number(lon).toFixed(6)},${Number(pt.lat).toFixed(6)}`;
    }).join(',');
  }

  async function create_place(placeData, opts = {}) {
    if (!isAuthenticated()) throw new Error('Требуется авторизация на Wikimapia (отсутствуют uid/pwh)');
    if (!placeData || typeof placeData !== 'object') throw new Error('Не переданы данные объекта');

    const title = String(placeData.title || '').trim();
    if (!title) throw new Error('Укажите название объекта (title)');

    const polygonStr = formatPolygonLonLat(placeData.polygon);
    if (!polygonStr) throw new Error('Укажите корректный полигон (минимум 3 точки)');

    const language = String(placeData.language || config.defaultLanguage || 'ru').trim();
    const apiKey = resolveApiKey(opts.apiKey);
    if (!apiKey) throw new Error('Не указан API-ключ Wikimapia');

    const bodyParams = new URLSearchParams();
    bodyParams.set('place_id', String(placeData.place_id != null ? placeData.place_id : 0));
    bodyParams.set('language', language);
    bodyParams.set('title', title);
    bodyParams.set('polygon', polygonStr);

    if (placeData.description) bodyParams.set('description', String(placeData.description));
    if (placeData.categories) {
      const cats = Array.isArray(placeData.categories)
        ? placeData.categories.filter(Boolean).join(',')
        : String(placeData.categories).trim();
      if (cats) bodyParams.set('categories', cats);
    }
    if (placeData.is_building === 1 || placeData.is_building === '1' || placeData.is_building === true) {
      bodyParams.set('is_building', '1');
    }
    if (placeData.wikipedia) bodyParams.set('wikipedia', String(placeData.wikipedia).trim());
    if (placeData.street_id !== undefined && placeData.street_id !== '' && placeData.street_id !== null) {
      bodyParams.set('street_id', String(placeData.street_id));
    }
    if (placeData.street_name) bodyParams.set('street_name', String(placeData.street_name).trim());

    const preferredBase = config.preferHttpForWrite ? config.httpApiUrl : config.apiUrl;
    const bases = buildApiUrlCandidates(preferredBase);
    let lastErr = null;

    for (const base of bases) {
      const url = `${base}?function=place.update&format=json&key=${encodeURIComponent(apiKey)}`;
      try {
        const res = await httpRequest({
          method: 'POST',
          url,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'Cookie': getCookieHeader()
          },
          body: bodyParams.toString(),
          timeoutMs: opts.timeoutMs
        });

        const data = safeParseJson(res.rawText);
        if (!data) {
          throw new Error(`Некорректный ответ (HTTP ${res.status}): ${res.rawText.slice(0, 200)}`);
        }
        if (data.debug && data.debug.code) {
          const msg = data.debug.message || `Ошибка API (${data.debug.code})`;
          const err = new Error(msg);
          if (Number(data.debug.code) === 403 || /auth|login|permission/i.test(msg)) err.authError = true;
          throw err;
        }
        if (data.error) {
          throw new Error(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
        }

        const createdId = Number(
          data.id ||
          (data.place && data.place.id) ||
          (data.object && data.object.id) ||
          (data.action && data.action.objectId) ||
          0
        );
        if (createdId > 0) {
          return { id: createdId, raw: data };
        }
        throw new Error(`ID созданного объекта не найден в ответе: ${res.rawText.slice(0, 300)}`);
      } catch (err) {
        lastErr = err;
        if (err.authError) throw err;
      }
    }

    throw lastErr || new Error('Не удалось создать объект на Wikimapia');
  }

  // =========================================================================
  // 4. ДОБАВЛЕНИЕ КОММЕНТАРИЯ К ОБЪЕКТУ (place.addcomment)
  // =========================================================================
  async function add_comment(objectId, message, language = null, opts = {}) {
    const id = parseInt(objectId, 10);
    if (!id || id <= 0) throw new Error('Некорректный ID объекта');
    const msgText = String(message || '').trim();
    if (!msgText) throw new Error('Текст комментария не может быть пустым');
    if (!isAuthenticated()) throw new Error('Требуется авторизация на Wikimapia (отсутствуют uid/pwh)');

    const apiKey = resolveApiKey(opts.apiKey);
    if (!apiKey) throw new Error('Не указан API-ключ Wikimapia');
    const lang = String(language || config.defaultLanguage || 'ru').trim();

    const boundary = '----WMCommentBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    const bodyStr =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="message"\r\n` +
      `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
      `${msgText}\r\n` +
      `--${boundary}--\r\n`;

    const preferredBase = config.preferHttpForWrite ? config.httpApiUrl : config.apiUrl;
    const bases = buildApiUrlCandidates(preferredBase);
    let lastErr = null;

    for (const base of bases) {
      const url = `${base}?function=place.addcomment&format=json&key=${encodeURIComponent(apiKey)}&language=${encodeURIComponent(lang)}&place_id=${encodeURIComponent(id)}`;
      try {
        const res = await httpRequest({
          method: 'POST',
          url,
          headers: {
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Cookie': getCookieHeader()
          },
          body: bodyStr,
          timeoutMs: opts.timeoutMs
        });

        const data = safeParseJson(res.rawText);
        if (!data) {
          throw new Error(`Некорректный ответ сервера (HTTP ${res.status}): ${res.rawText.slice(0, 200)}`);
        }
        if (Number(data.code) === 1 || data.message === 'OK') {
          return data;
        }
        const errText = (data.debug && data.debug.message) || data.message || res.rawText;
        const err = new Error(`Не удалось добавить комментарий: ${errText}`);
        if (
          Number(data.code) === 403 ||
          (data.debug && (Number(data.debug.code) === 403 || Number(data.debug.code) === 2901))
        ) {
          err.authError = true;
        }
        throw err;
      } catch (err) {
        lastErr = err;
        if (err.authError) throw err;
      }
    }

    throw lastErr || new Error('Не удалось отправить комментарий');
  }

  // =========================================================================
  // ПРИМЕР ПОШАГОВОГО ИСПОЛЬЗОВАНИЯ ВСЕХ 4 МЕТОДОВ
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

  function renderDebugLogsList() {
    const pre = $('wm-write-log-content');
    if (!pre) return;
    if (!debugLogs.length) {
      pre.textContent = 'Запросы на запись ещё не выполнялись.';
      return;
    }
    pre.textContent = debugLogs.map(entry => (
      `[${entry.ts}] ${entry.method} ${entry.url}\n` +
      `Transport: ${entry.transport} | HTTP: ${entry.status ?? '--'}` +
      (entry.error ? ` | Error: ${entry.error}` : '') +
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

  function syncSettingsConfigInputs() {
    if ($('wm-write-cfg-apikey')) $('wm-write-cfg-apikey').value = config.apiKey || '';
    if ($('wm-write-cfg-apiurl')) $('wm-write-cfg-apiurl').value = config.apiUrl || DEFAULT_CONFIG.apiUrl;
    if ($('wm-write-cfg-photosurl')) $('wm-write-cfg-photosurl').value = config.photosUrl || DEFAULT_CONFIG.photosUrl;
    if ($('wm-write-cfg-timeout')) $('wm-write-cfg-timeout').value = String(config.timeoutMs || DEFAULT_CONFIG.timeoutMs);
    if ($('wm-write-cfg-lang')) $('wm-write-cfg-lang').value = config.defaultLanguage || 'ru';
    updateSettingsAccountUI();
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
        const errEl = $('wm-login-error');
        if (errEl) errEl.hidden = true;

        if (!u || !p) {
          if (errEl) {
            errEl.textContent = 'Введите логин и пароль';
            errEl.hidden = false;
          }
          return;
        }

        if (btn) {
          btn.disabled = true;
          btn.textContent = '⏳ Вход…';
        }

        try {
          await login(u, p);
          const cb = pendingLoginSuccess;
          closeLoginModal(true);
          if (WM.ui && WM.ui.showToast) WM.ui.showToast(`✅ Вы вошли в Wikimapia как ${session.username}`);
          if (cb) cb(getSession());
        } catch (err) {
          if (errEl) {
            errEl.textContent = err && err.message ? err.message : 'Ошибка авторизации';
            errEl.hidden = false;
          }
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.textContent = '🔐 Войти';
          }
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
      });
    }

    // Привязка элементов настроек в #spoiler-wm-account
    const spoilerAcc = $('spoiler-wm-account');
    if (spoilerAcc && !spoilerAcc._wired) {
      spoilerAcc._wired = true;
      $('btn-wm-account-login')?.addEventListener('click', () => openLoginModal());
      $('btn-wm-account-logout')?.addEventListener('click', () => {
        clearSession();
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('🚪 Вы вышли из аккаунта Wikimapia');
      });
      $('btn-wm-account-logs')?.addEventListener('click', openLogModal);
      $('btn-wm-write-cfg-save')?.addEventListener('click', () => {
        setConfig({
          apiKey: $('wm-write-cfg-apikey')?.value.trim() || '',
          apiUrl: $('wm-write-cfg-apiurl')?.value.trim() || DEFAULT_CONFIG.apiUrl,
          photosUrl: $('wm-write-cfg-photosurl')?.value.trim() || DEFAULT_CONFIG.photosUrl,
          timeoutMs: Math.max(3000, parseInt($('wm-write-cfg-timeout')?.value, 10) || DEFAULT_CONFIG.timeoutMs),
          defaultLanguage: $('wm-write-cfg-lang')?.value.trim() || 'ru'
        });
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('💾 Настройки клиента записи сохранены');
      });
      $('btn-wm-write-cfg-reset')?.addEventListener('click', () => {
        resetConfig();
        syncSettingsConfigInputs();
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('↺ Настройки сброшены');
      });
    }

    syncSettingsConfigInputs();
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
  loadSession();
  if (session.uid && session.pwh) {
    syncNativeCookies(session.uid, session.pwh);
  }

  WM.wmWrite = {
    getConfig,
    setConfig,
    resetConfig,
    getSession,
    setSession,
    clearSession,
    isAuthenticated,
    getDebugLogs: () => [...debugLogs],
    clearDebugLogs: () => { debugLogs.length = 0; },

    login,
    upload_photo,
    uploadPhoto: upload_photo,
    create_place,
    createPlace: create_place,
    add_comment,
    addComment: add_comment,
    compressImageForWikimapia,
    runWorkflowExample,

    openLoginModal,
    closeLoginModal,
    openLogModal,
    closeLogModal,
    syncSettingsConfigInputs,
    initUI
  };
})();
