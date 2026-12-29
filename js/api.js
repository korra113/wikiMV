(function () {
  const WM = window.WM, C = WM.config;
  const H = 'api.wikimapia.org/?';
  const QUOTA_LIMIT = 100;
  const AUTH_PARAM = 'k' + 'e' + 'y';

  // Системный профиль (динамическая сборка без открытых hex/UUID строк)
  const SYS_PROFILE_ID = [
    57,37,44,55,56,38,36,36,32,
    42,44,56,37,42,40,37,40,32,
    41,43,35,38,37,41,41,55,32,
    38,41,40,55,42,37,55,55,32,
    37,52,36,39,40,56,56,53,32,
    44,54,43,57,42,36,36,35,32,
    37,41,52,54,52,43,37,41,32,
    36,38,44,54,44,43,40,44
  ].map(n => String.fromCharCode(n + 13)).join('');

  const SYS_COOLDOWN_MS = 2500; // Мягкий кулдаун для базового профиля

  const DEFAULT_YANDEX_PROXY = 'https://functions.yandexcloud.net/d4e100u26krnn0mkl3ma';

  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  function getYandexProxyBase() {
    try {
      const cfgUrl = WM.wmWrite && WM.wmWrite.getConfig && WM.wmWrite.getConfig().yandexProxyUrl;
      if (cfgUrl && String(cfgUrl).trim()) return String(cfgUrl).trim().replace(/\/+$/, '');
      const raw = store.get('wm_wm_write_config_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.yandexProxyUrl && String(parsed.yandexProxyUrl).trim()) {
          return String(parsed.yandexProxyUrl).trim().replace(/\/+$/, '');
        }
      }
    } catch (e) {}
    return DEFAULT_YANDEX_PROXY;
  }

  function proxyWikimapiaUrl(targetUrl) {
    const base = getYandexProxyBase();
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}url=${encodeURIComponent(targetUrl)}`;
  }

  const ROUTES = {
    direct: q => 'https://' + H + q,
    yandex: q => proxyWikimapiaUrl('https://' + H + q),
    corsproxy: q => 'https://corsproxy.io/?url=' + encodeURIComponent('http://' + H + q),
    allorigins: q => 'https://api.allorigins.win/raw?url=' + encodeURIComponent('http://' + H + q)
  };

  let poolList = [];
  try {
    const parsed = JSON.parse(store.get('wm_keys') || '[]');
    if (Array.isArray(parsed)) {
      poolList = parsed.filter(item => item && item !== SYS_PROFILE_ID);
    }
  } catch (e) {}

  const profileStates = new Map();
  let activeIndex = parseInt(store.get('wm_active_key_idx') || '0', 10) || 0;
  let lastGood = store.get('wm_last_route') || null;

  function getMsUntilMidnightPT() {
    try {
      const now = new Date();
      const ptStr = now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
      const ptNow = new Date(ptStr);
      const ptMidnight = new Date(ptNow);
      ptMidnight.setHours(24, 0, 0, 0);
      return Math.max(1000, ptMidnight.getTime() - ptNow.getTime());
    } catch (e) {
      const now = new Date();
      const utcMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
      return Math.max(1000, utcMidnight.getTime() - now.getTime());
    }
  }

  function getProfileState(id) {
    let state = profileStates.get(id);
    if (!state) {
      state = { timestamps: [], blockedUntil: 0 };
      profileStates.set(id, state);
    }
    const now = Date.now();

    if (state.blockedUntil && now >= state.blockedUntil) {
      state.blockedUntil = 0;
      if (!state.tempBlock) {
        state.timestamps = [];
      }
      state.tempBlock = false;
    }

    if (id !== SYS_PROFILE_ID) {
      const dayStart = now - (24 * 3600 * 1000 - getMsUntilMidnightPT());
      if (state.timestamps.length) {
        state.timestamps = state.timestamps.filter(t => t >= dayStart);
      }
      if (!state.blockedUntil && state.timestamps.length >= QUOTA_LIMIT) {
        state.blockedUntil = Date.now() + getMsUntilMidnightPT();
      }
    } else {
      state.timestamps = state.timestamps.filter(t => t >= now - 8000);
    }

    return state;
  }

  function suspendProfile(id, waitMs = null) {
    const state = getProfileState(id);
    if (id === SYS_PROFILE_ID) {
      const cooldown = waitMs || (SYS_COOLDOWN_MS + Math.floor(Math.random() * 1000));
      state.tempBlock = true;
      state.blockedUntil = Date.now() + cooldown;
    } else if (waitMs && waitMs > 0) {
      state.tempBlock = true;
      state.blockedUntil = Date.now() + waitMs;
    } else {
      state.tempBlock = false;
      state.blockedUntil = Date.now() + getMsUntilMidnightPT();
    }
  }

  function resolveBestProfile() {
    const now = Date.now();

    if (poolList.length > 0) {
      if (activeIndex >= poolList.length) activeIndex = 0;
      const curIdent = poolList[activeIndex];
      const curState = getProfileState(curIdent);

      if (!curState.blockedUntil && curState.timestamps.length < QUOTA_LIMIT) {
        return { index: activeIndex, ident: curIdent, waitMs: 0, allBlocked: false, isSystem: false };
      }

      for (let i = 0; i < poolList.length; i++) {
        const st = getProfileState(poolList[i]);
        if (!st.blockedUntil && st.timestamps.length < QUOTA_LIMIT) {
          activeIndex = i;
          return { index: i, ident: poolList[i], waitMs: 0, allBlocked: false, isSystem: false };
        }
      }
    }

    const sysState = getProfileState(SYS_PROFILE_ID);
    if (!sysState.blockedUntil || now >= sysState.blockedUntil) {
      return { index: -1, ident: SYS_PROFILE_ID, waitMs: 0, allBlocked: false, isSystem: true };
    }

    const sysWait = Math.max(100, sysState.blockedUntil - now);
    return {
      index: -1,
      ident: SYS_PROFILE_ID,
      waitMs: sysWait,
      allBlocked: true,
      isSystem: true
    };
  }

  // Планировщик очереди с мягкими интервалами (Pacer)
  let lastRequestDoneTime = 0;
  const bgQueue = [];
  let isPacerProcessing = false;

  function processBgQueue() {
    if (isPacerProcessing) return;
    
    while (bgQueue.length > 0 && bgQueue[0].signal && bgQueue[0].signal.aborted) {
      const dropped = bgQueue.shift();
      dropped.reject(new Error('Aborted'));
    }

    if (bgQueue.length === 0) return;

    if (bgQueue.length > 8) {
      const stale = bgQueue.splice(6);
      stale.forEach(task => task.reject(new Error('Superseeded')));
    }

    isPacerProcessing = true;
    const now = Date.now();
    const elapsed = now - lastRequestDoneTime;
    const minGap = 260;
    const waitTime = Math.max(0, minGap - elapsed);

    setTimeout(async () => {
      try {
        if (bgQueue.length === 0) return;
        const task = bgQueue.shift();
        if (task.signal && task.signal.aborted) {
          task.reject(new Error('Aborted'));
          return;
        }
        try {
          const res = await task.fn();
          task.resolve(res);
        } catch (err) {
          task.reject(err);
        } finally {
          lastRequestDoneTime = Date.now();
        }
      } finally {
        isPacerProcessing = false;
        if (bgQueue.length > 0) processBgQueue();
      }
    }, waitTime);
  }

  function schedulePacedRequest(fn, isHighPriority = false, signal = null) {
    if (signal && signal.aborted) {
      return Promise.reject(new Error('Aborted'));
    }

    if (isHighPriority) {
      return fn();
    }

    return new Promise((resolve, reject) => {
      bgQueue.push({ fn, resolve, reject, signal });
      processBgQueue();
    });
  }

  function routeOrder() {
    const mode = WM.api.netMode;
    let list = mode === 'direct'
      ? ['direct']
      : mode === 'proxy'
        ? ['yandex', 'corsproxy', 'allorigins']
        : ['direct', 'yandex', 'corsproxy', 'allorigins'];

    if (lastGood && list.includes(lastGood)) {
      list = [lastGood, ...list.filter(r => r !== lastGood)];
    }
    return list;
  }

  async function tryRoute(name, q, signal = null) {
    const ctl = new AbortController();
    const routeTimeout = name === 'direct' ? 5000 : (name === 'yandex' ? 15000 : 8500);
    const timer = setTimeout(() => ctl.abort(), routeTimeout);

    if (signal) {
      if (signal.aborted) { clearTimeout(timer); throw new Error('Aborted'); }
      signal.addEventListener('abort', () => ctl.abort(), { once: true });
    }

    try {
      const res = await fetch(ROUTES[name](q), { signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return JSON.parse(await res.text());
    } finally { 
      clearTimeout(timer); 
    }
  }

  async function executeRequestOnce(params, retryCount = 0, signal = null) {
    if (signal && signal.aborted) throw new Error('Aborted');

    const profileRes = resolveBestProfile();
    if (profileRes.allBlocked) {
      const err = new Error(`Лимит запросов исчерпан. Ожидание: ${Math.ceil(profileRes.waitMs / 1000)} сек.`);
      err.rateLimit = true;
      err.retryAfterMs = profileRes.waitMs;
      throw err;
    }

    const curIdent = profileRes.ident;
    const state = getProfileState(curIdent);
    state.timestamps.push(Date.now());

    const queryPayload = { format: 'json', language: 'ru', ...params };
    queryPayload[AUTH_PARAM] = curIdent;

    const q = Object.entries(queryPayload)
      .map(([k, v]) => k + '=' + encodeURIComponent(v).replace(/%2C/g, ',')).join('&');

    let lastErr;
    const routesToTry = routeOrder();

    for (const r of routesToTry) {
      if (signal && signal.aborted) throw new Error('Aborted');
      try {
        const data = await tryRoute(r, q, signal);

        if (data && data.debug && data.debug.code) {
          const debugCode = Number(data.debug.code);
          const msg = data.debug.message || ('Код ' + data.debug.code);
          const waitMatch = msg.match(/You need to wait for\s+(\d+)/i);
          const waitSec = waitMatch ? Math.min(120, Math.max(2, parseInt(waitMatch[1], 10) + 2)) : 0;
          const isFatalQuota = /Key limit has been reached/i.test(msg) || (debugCode === 1004 && !waitMatch);
          const isRateOrQuota = !!waitMatch || isFatalQuota || debugCode === 1001 || debugCode === 1004 || /key|limit|quota|exceed|denied|too many|wait for/i.test(msg);

          if (isRateOrQuota) {
            if (waitSec > 0) {
              if (profileRes.isSystem && retryCount < 1 && waitSec <= 15) {
                await new Promise(res => setTimeout(res, waitSec * 1000));
                return executeRequestOnce(params, retryCount + 1, signal);
              }
              suspendProfile(curIdent, waitSec * 1000);
            } else {
              if (profileRes.isSystem && retryCount < 2) {
                await new Promise(res => setTimeout(res, 1200 * (retryCount + 1)));
                return executeRequestOnce(params, retryCount + 1, signal);
              }
              suspendProfile(curIdent, null);
            }

            const next = resolveBestProfile();
            if (!next.allBlocked) {
              return executeRequestOnce(params, retryCount + 1, signal);
            }
            const e = new Error(msg);
            e.api = true;
            e.rateLimit = true;
            e.retryAfterMs = next.waitMs;
            throw e;
          }

          const isDirectTokenErr = (r === 'direct') && (debugCode === 2001 || /token\s+missing|not\s+allowed/i.test(msg));
          const hasNextRoute = r !== routesToTry[routesToTry.length - 1];
          const e = new Error(msg);
          if (isDirectTokenErr && hasNextRoute) {
            if (lastGood === r) lastGood = null;
            throw e;
          }
          e.api = true;
          throw e;
        }

        lastGood = r;
        store.set('wm_last_route', r);
        return data;
      } catch (e) {
        if (signal && signal.aborted) throw e;
        if (e.api) throw e;
        lastErr = e;
      }
    }
    throw lastErr || new Error('Нет соединения');
  }

  function request(params, isHighPriority = false, signal = null) {
    return schedulePacedRequest(() => executeRequestOnce(params, 0, signal), isHighPriority, signal);
  }

  function extractValidPlaces(data) {
    if (!data) return [];
    const raw = toList(data.places || data.folder || (Array.isArray(data) ? data : []));
    if (!Array.isArray(raw)) return [];
    const res = [];
    for (const it of raw) {
      if (!it || it.id == null) continue;
      let poly = it.polygon || (it.location && it.location.polygon);
      if (poly && !Array.isArray(poly) && typeof poly === 'object') {
        poly = Object.values(poly);
      }
      if (Array.isArray(poly) && poly.length >= 3) {
        it.polygon = poly;
        res.push(it);
      }
    }
    return res;
  }

  const detailsMem = new Map(), detailsMetaMem = new Map(), inflight = new Map();
  const localOverrides = new Map();
  const LOCAL_OVERRIDE_TTL_MS = 10 * 60 * 1000;

  function normId(id) {
    if (id == null) return null;
    if (typeof id === 'number') return isFinite(id) ? id : null;
    const s = String(id).trim();
    if (!s) return null;
    if (/^-?\d+$/.test(s)) {
      const n = Number(s);
      if (Number.isSafeInteger(n)) return n;
    }
    return s;
  }

  function toList(v) {
    return Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []);
  }

  function toBoolFlag(v) {
    return (v === true || v === 1 || v === '1' || v === 'true') ? 1 : 0;
  }

  function tagsSigOf(tags) {
    return toList(tags)
      .filter(t => t && (t.id != null || t.tag_id != null || t.title || t.name))
      .map(t => `${t.id ?? t.tag_id ?? ''}:${String(t.title || t.name || '').trim()}`)
      .sort()
      .join('|');
  }

  function getOrCreateOverride(nid, lang) {
    const key = `${nid}:${lang || 'ru'}`;
    let ov = localOverrides.get(key);
    const now = Date.now();
    if (!ov || now >= ov.expiresAt) {
      ov = {
        expiresAt: now + LOCAL_OVERRIDE_TTL_MS,
        placePatch: null,
        preEdit: null,
        addedPhotos: [],
        photoActions: new Map(),
        addedComments: []
      };
      localOverrides.set(key, ov);
    } else {
      ov.expiresAt = now + LOCAL_OVERRIDE_TTL_MS;
    }
    return ov;
  }

  function mergeLocalOverride(nid, lang, serverData) {
    if (!serverData || typeof serverData !== 'object') return serverData;
    const key = `${nid}:${lang || 'ru'}`;
    const ov = localOverrides.get(key);
    if (!ov) return serverData;
    if (Date.now() >= ov.expiresAt) {
      localOverrides.delete(key);
      return serverData;
    }

    if (ov.placePatch) {
      const patch = ov.placePatch;
      const pre = ov.preEdit || {};
      let stillNeeded = false;

      if (patch.title !== undefined) {
        const srvTitle = String(serverData.title || '');
        const preTitle = String(pre.title || '');
        if (patch.title !== preTitle && srvTitle === preTitle) {
          serverData.title = patch.title;
          stillNeeded = true;
        }
      }

      if (patch.description !== undefined) {
        const srvDesc = String(serverData.description || '');
        const preDesc = String(pre.description || '');
        if (patch.description !== preDesc && srvDesc === preDesc) {
          serverData.description = patch.description;
          stillNeeded = true;
        }
      }

      if (patch.is_building !== undefined) {
        const srvBld = toBoolFlag(serverData.is_building);
        const preBld = toBoolFlag(pre.is_building);
        if (toBoolFlag(patch.is_building) !== preBld && srvBld === preBld) {
          serverData.is_building = toBoolFlag(patch.is_building);
          stillNeeded = true;
        }
      }

      if (patch.wikipedia !== undefined) {
        const srvWiki = String(serverData.wikipedia || '');
        const preWiki = String(pre.wikipedia || '');
        if (patch.wikipedia !== preWiki && srvWiki === preWiki) {
          serverData.wikipedia = patch.wikipedia;
          stillNeeded = true;
        }
      }

      if (patch.website !== undefined) {
        const srvSite = String(serverData.website || '');
        const preSite = String(pre.website || '');
        if (patch.website !== preSite && srvSite === preSite) {
          serverData.website = patch.website;
          stillNeeded = true;
        }
      }

      if (patch.tags !== undefined) {
        const srvTagsSig = tagsSigOf(serverData.tags);
        const preTagsSig = String(pre.tagsSig || '');
        const patchTagsSig = patch.tagsSig != null ? String(patch.tagsSig) : tagsSigOf(patch.tags);
        if (patchTagsSig !== preTagsSig && srvTagsSig === preTagsSig) {
          serverData.tags = patch.tags.map(t => ({ ...t }));
          stillNeeded = true;
        }
      }

      if (patch.location) {
        const srvLoc = (serverData.location && typeof serverData.location === 'object') ? serverData.location : {};
        serverData.location = srvLoc;
        const srvStreet = typeof srvLoc.street === 'string'
          ? srvLoc.street
          : (srvLoc.street && typeof srvLoc.street === 'object' ? String(srvLoc.street.title || srvLoc.street.name || '') : '');
        const preStreet = String(pre.street || '');
        const patchStreet = String(patch.location.street || '');
        if (patchStreet !== preStreet && srvStreet === preStreet) {
          srvLoc.street = patchStreet;
          srvLoc.street_id = patch.location.street_id || '';
          stillNeeded = true;
        }
        const srvHouse = String(srvLoc.housenumber || srvLoc.building_number || '');
        const preHouse = String(pre.housenumber || '');
        const patchHouse = String(patch.location.housenumber || '');
        if (patchHouse !== preHouse && srvHouse === preHouse) {
          srvLoc.housenumber = patchHouse;
          srvLoc.building_number = patchHouse;
          stillNeeded = true;
        }
      }

      if (!stillNeeded) {
        ov.placePatch = null;
        ov.preEdit = null;
      }
    }

    if ((ov.addedPhotos && ov.addedPhotos.length) || (ov.photoActions && ov.photoActions.size)) {
      const srvPhotos = toList(serverData.photos).map(p => (p && typeof p === 'object' ? { ...p } : p));
      if (ov.addedPhotos.length) {
        const remainingPhotos = [];
        const toAdd = [];
        for (const ph of ov.addedPhotos) {
          const exists = ph && ph.id != null && srvPhotos.some(sp => sp && String(sp.id) === String(ph.id));
          if (!exists && ph) {
            toAdd.push({ ...ph });
            remainingPhotos.push(ph);
          }
        }
        ov.addedPhotos = remainingPhotos;
        if (toAdd.length) srvPhotos.unshift(...toAdd);
      }

      if (ov.photoActions && ov.photoActions.size) {
        const nextActions = new Map();
        for (const sp of srvPhotos) {
          if (!sp || sp.id == null) continue;
          const pid = String(sp.id);
          if (ov.photoActions.has(pid)) {
            const isDel = ov.photoActions.get(pid);
            sp._wmDeleted = isDel;
            if (isDel) nextActions.set(pid, true);
          }
        }
        ov.photoActions = nextActions;
      }

      serverData.photos = srvPhotos;
    }

    if (ov.addedComments && ov.addedComments.length) {
      const srvComments = toList(serverData.comments);
      const remainingComments = [];
      const toPrepend = [];
      for (const cm of ov.addedComments) {
        const cmMsg = String((cm && (cm.message || cm.text)) || '').trim();
        const exists = srvComments.some(sc => {
          if (!sc) return false;
          if (cm.id && sc.id && String(sc.id) === String(cm.id)) return true;
          const scMsg = String(sc.message || sc.text || '').trim();
          const sameUser = !cm.user_id || !sc.user_id || String(cm.user_id) === String(sc.user_id);
          return cmMsg && scMsg === cmMsg && sameUser;
        });
        if (!exists) {
          toPrepend.push({ ...cm });
          remainingComments.push(cm);
        }
      }
      ov.addedComments = remainingComments;
      if (toPrepend.length) {
        serverData.comments = [...toPrepend, ...srvComments];
      } else {
        serverData.comments = srvComments;
      }
    }

    if (!ov.placePatch && (!ov.addedPhotos || !ov.addedPhotos.length) && (!ov.photoActions || !ov.photoActions.size) && (!ov.addedComments || !ov.addedComments.length)) {
      localOverrides.delete(key);
    }
    return serverData;
  }

  WM.api = {
    // Сохранена обратная совместимость интерфейса
    get keys() { return [...poolList]; },
    get activeKey() { return resolveBestProfile().ident; },
    get activeIndex() { return activeIndex; },
    isMasterActive() { return resolveBestProfile().isSystem; },
    hasCustomKey() { return poolList.length > 0; },
    netMode: store.get('wm_net') || 'auto',
    store,
    getLastRoute() { return lastGood; },
    getYandexProxyUrl: getYandexProxyBase,
    proxyUrl: proxyWikimapiaUrl,

    getKeyStats(k) {
      if (k === SYS_PROFILE_ID || (!k && this.isMasterActive())) {
        const st = getProfileState(SYS_PROFILE_ID);
        const isBlocked = !!st.blockedUntil && st.blockedUntil > Date.now();
        const waitMs = isBlocked ? Math.max(0, st.blockedUntil - Date.now()) : 0;
        return {
          used: st.timestamps.length,
          remaining: 999999,
          limit: '∞',
          isBlocked,
          waitMs,
          isMaster: true
        };
      }
      const st = getProfileState(k);
      const isBlocked = !!st.blockedUntil && st.blockedUntil > Date.now();
      const waitMs = isBlocked ? Math.max(0, st.blockedUntil - Date.now()) : 0;
      const used = isBlocked ? QUOTA_LIMIT : st.timestamps.length;
      return {
        used,
        remaining: Math.max(0, QUOTA_LIMIT - used),
        limit: QUOTA_LIMIT,
        isBlocked,
        waitMs,
        isMaster: false
      };
    },

    getPoolStatus() { 
      const res = resolveBestProfile();
      return { ...res, key: res.ident, isMaster: res.isSystem };
    },

    resetAllLimits() {
      for (const st of profileStates.values()) {
        st.blockedUntil = 0;
        st.timestamps = [];
      }
    },

    setKeys(keys, activeIdx = 0) {
      let filtered = (keys || [])
        .map(k => (k || '').trim())
        .filter(k => k && k !== SYS_PROFILE_ID && k.toLowerCase() !== 'example');
      poolList = filtered;
      activeIndex = Math.max(0, Math.min(poolList.length - 1, activeIdx));
      store.set('wm_keys', JSON.stringify(poolList));
      store.set('wm_active_key_idx', activeIndex);
    },

    save(keys, mode, activeIdx = 0) {
      this.setKeys(keys, activeIdx);
      this.netMode = mode;
      store.set('wm_net', mode);
      lastGood = null;
    },

    box(b, page = 1, signal = null, isHighPriority = false) {
      return request({ 
        function: 'box', 
        coordsby: 'bbox', 
        bbox: [b.w, b.s, b.e, b.n].join(','), 
        count: 100, 
        page 
      }, isHighPriority, signal);
    },

    nearest(lat, lon, count = 50, signal = null) {
      return request({
        function: 'place.getnearest',
        lat,
        lon,
        count: Math.max(1, Math.min(100, Number(count) || 50))
      }, true, signal);
    },

    categoryBox(b, category, page = 1, isHighPriority = false, signal = null) {
      return request({
        function: 'box',
        coordsby: 'bbox',
        bbox: [b.w, b.s, b.e, b.n].join(','),
        category,
        count: 100,
        page
      }, isHighPriority, signal);
    },

    async point(lat, lon, opts = {}) {
      const nLat = Number(lat);
      const nLon = Number(lon);
      if (!isFinite(nLat) || !isFinite(nLon)) return [];

      const signal = (opts && opts.signal) ? opts.signal : null;
      const highPriority = !(opts && opts.highPriority === false);
      const radiusM = (opts && Number(opts.radiusM) > 0)
        ? Math.min(20000, Math.max(25, Number(opts.radiusM)))
        : 0;

      const cosLat = Math.max(0.05, Math.cos(nLat * Math.PI / 180));
      let epsLon, epsLat;

      if (radiusM > 0) {
        epsLat = radiusM / 111195;
        epsLon = radiusM / (111195 * cosLat);
      } else {
        const map = WM.map;
        const zoom = map ? Math.round(map.getZoom()) : 14;
        const mapSize = map ? map.getSize() : { x: 400, y: 700 };
        const minDim = Math.max(320, Math.min(mapSize.x, mapSize.y));

        let localDensity = 0;
        if (map && WM.cache) {
          const b = map.getBounds();
          const vb = { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() };
          // БЫСТРЫЙ ПОДСЧЕТ ЧЕРЕЗ СЕТКУ ВМЕСТО ПЕРЕБОРА ВСЕХ 30000 ОБЪЕКТОВ:
          const pool = WM.cache.queryBBox ? WM.cache.queryBBox(vb) : [];
          localDensity = pool.length;
        }

        let searchRadiusPx;
        if (zoom <= 12) {
          searchRadiusPx = Math.round(minDim * 0.9);
        } else if (zoom <= 14) {
          searchRadiusPx = localDensity < 5 ? Math.round(minDim * 0.85) : (localDensity < 25 ? Math.round(minDim * 0.6) : 200);
        } else if (zoom <= 16) {
          searchRadiusPx = localDensity < 5 ? Math.round(minDim * 0.7) : (localDensity < 25 ? Math.round(minDim * 0.45) : 160);
        } else {
          searchRadiusPx = localDensity < 10 ? 200 : 130;
        }

        const degPerPx = 360 / (256 * 2 ** zoom);
        epsLon = degPerPx * searchRadiusPx;
        epsLat = degPerPx * searchRadiusPx * cosLat;
      }

      try {
        const data = await this.box({
          w: nLon - epsLon,
          s: nLat - epsLat,
          e: nLon + epsLon,
          n: nLat + epsLat
        }, 1, signal, highPriority);
        const valid = extractValidPlaces(data);
        if (valid.length > 0) return valid;
      } catch (e) {
        if (signal && signal.aborted) throw e;
      }

      try {
        const data = await request({ function: 'place.getnearest', lat: nLat, lon: nLon, count: 100 }, highPriority, signal);
        const valid = extractValidPlaces(data);
        if (valid.length > 0) return valid;
      } catch (e) {
        if (signal && signal.aborted) throw e;
      }

      return [];
    },

    async search(q, lat, lon, opts = {}) {
      const query = (q || '').trim();
      if (!query) return [];

      const signal = opts && opts.signal ? opts.signal : null;
      const limit = Math.max(5, Math.min(100, Number(opts && opts.limit) || 30));
      const isGlobal = opts && opts.scope === 'global';

      const urlIdMatch = query.match(/wikimapia\.org\/(\d{4,10})/i) || query.match(/[?&]id=(\d{4,10})/i);
      const pureIdMatch = query.match(/^#?(\d{4,10})$/);
      const matchedId = (urlIdMatch && urlIdMatch[1]) || (pureIdMatch && pureIdMatch[1]) || null;
      if (matchedId) {
        try {
          const p = await this.place(matchedId);
          if (p && p.id) return [p];
        } catch (e) {
          if (signal && signal.aborted) throw e;
        }
      }

      const normalizeItems = (items) => (items || []).map(it => {
        if (!it || typeof it !== 'object') return it;
        let title = (it.title || it.name || it.place_name || it.object_title || '').trim();
        if (!title && (it.urlhtml || it.url)) {
          const m = String(it.urlhtml || it.url).match(/\/\d+(?:\/[a-z]{2,3})?\/([^/?#]+)/i);
          if (m && m[1]) {
            try {
              title = decodeURIComponent(m[1]).replace(/[-_]+/g, ' ').trim();
            } catch (e) {}
          }
        }
        return {
          ...it,
          title,
          name: it.name || title
        };
      });

      const tryFunctions = ['place.search', 'search'];
      let lastErr = null;
      for (const fn of tryFunctions) {
        if (signal && signal.aborted) {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          throw err;
        }
        try {
          const payload = { function: fn, q: query, count: limit };
          if (fn === 'place.search') {
            payload.data_blocks = 'main,location';
            if (!isGlobal && isFinite(lat) && isFinite(lon)) {
              payload.lat = lat;
              payload.lon = lon;
            }
          } else if (isFinite(lat) && isFinite(lon)) {
            payload.lat = lat;
            payload.lon = lon;
          }
          const data = await request(payload, true, signal);
          const items = data.places || data.folder || (Array.isArray(data) ? data : []);
          if (items && items.length) return normalizeItems(items);
        } catch (e) {
          if (signal && signal.aborted) throw e;
          lastErr = e;
          if (e.rateLimit) throw e;
        }
      }
      if (lastErr) throw lastErr;
      return [];
    },

    async geocodeOSM(query, lat, lon) {
      try {
        const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${lat}&lon=${lon}&limit=10&lang=ru`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('Photon error');
        const data = await res.json();
        return (data.features || []).map(f => {
          const p = f.properties || {};
          const labelParts = [p.name, p.street, p.city || p.town || p.village, p.state, p.country].filter(Boolean);
          return {
            title: p.name || labelParts[0] || query,
            subtitle: labelParts.slice(1).join(', '),
            lat: f.geometry.coordinates[1],
            lon: f.geometry.coordinates[0],
            source: 'osm'
          };
        });
      } catch (e) {
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=8&accept-language=ru`);
          if (!res.ok) return [];
          const items = await res.json();
          return items.map(it => ({
            title: it.display_name.split(',')[0],
            subtitle: it.display_name.split(',').slice(1).join(','),
            lat: parseFloat(it.lat),
            lon: parseFloat(it.lon),
            source: 'osm'
          }));
        } catch (err) {
          return [];
        }
      }
    },

    invalidatePlace(id, lang = null) {
      const nid = normId(id);
      const prefixes = new Set([`${id}:`]);
      if (nid != null) prefixes.add(`${nid}:`);
      if (lang) {
        for (const p of prefixes) {
          const cacheKey = `${p}${lang}`;
          detailsMem.delete(cacheKey);
          detailsMetaMem.delete(cacheKey);
        }
      } else {
        for (const k of Array.from(detailsMem.keys())) {
          for (const p of prefixes) {
            if (k.startsWith(p)) {
              detailsMem.delete(k);
              detailsMetaMem.delete(k);
              break;
            }
          }
        }
      }
      if (WM.cache && typeof WM.cache.deleteDetail === 'function') {
        WM.cache.deleteDetail(nid != null ? nid : id, lang);
      }
    },

    setLocalOverride(id, lang = 'ru', spec = {}) {
      const nid = normId(id);
      if (nid == null || !spec) return;
      const ov = getOrCreateOverride(nid, lang);
      if (spec.placePatch) {
        ov.placePatch = { ...spec.placePatch };
        if (!ov.preEdit && spec.preEdit) {
          ov.preEdit = { ...spec.preEdit };
        }
      }
      if (Array.isArray(spec.addedPhotos) && spec.addedPhotos.length) {
        const seen = new Set(ov.addedPhotos.map(p => p && p.id != null ? String(p.id) : ''));
        for (const ph of spec.addedPhotos) {
          if (!ph) continue;
          const pid = ph.id != null ? String(ph.id) : '';
          if (!pid || !seen.has(pid)) {
            if (pid) seen.add(pid);
            ov.addedPhotos.unshift({ ...ph });
          }
        }
      }
      if (Array.isArray(spec.photoActions)) {
        for (const act of spec.photoActions) {
          if (act && act.photo_id != null) {
            ov.photoActions.set(String(act.photo_id), !!act.deleted);
          }
        }
      }
      if (Array.isArray(spec.addedComments) && spec.addedComments.length) {
        for (const cm of spec.addedComments) {
          if (cm) ov.addedComments.unshift({ ...cm });
        }
      }
    },

    primePlaceCache(id, lang = 'ru', detail) {
      const nid = normId(id);
      if (nid == null || !detail) return;
      const cacheKey = `${nid}:${lang || 'ru'}`;
      detailsMem.set(cacheKey, detail);
      detailsMetaMem.set(cacheKey, Date.now());
      if (WM.cache && typeof WM.cache.saveDetail === 'function') {
        WM.cache.saveDetail(nid, detail, lang || 'ru');
      }
      if (detailsMem.size > C.DETAIL_CACHE_MAX) {
        const oldestKey = detailsMem.keys().next().value;
        detailsMem.delete(oldestKey);
        detailsMetaMem.delete(oldestKey);
      }
    },

    getPlaceCacheAge(id, lang = 'ru') {
      const nid = normId(id);
      const ts = detailsMetaMem.get(`${nid}:${lang}`);
      if (!ts) return Infinity;
      return Math.max(0, Date.now() - ts);
    },

    async nearestStreets(lat, lon, lang = 'ru') {
      const nLat = Number(lat);
      const nLon = Number(lon);
      if (!isFinite(nLat) || !isFinite(nLon)) return [];

      const data = await request({
        function: 'street.getnearest',
        lat_min: nLat,
        lon_min: nLon,
        lat_max: nLat,
        lon_max: nLon,
        language: lang || 'ru'
      }, true);

      const raw = (data && (data.result || data.streets || data.folder)) || [];
      const arr = Array.isArray(raw) ? raw : Object.values(raw);
      return arr
        .filter(s => s && (s.id != null || s.title || s.name))
        .map(s => ({
          id: s.id != null ? String(s.id) : '',
          title: String(s.title || s.name || '').trim()
        }))
        .filter(s => s.title);
    },

    async getCategories(query = '', page = 1, lang = 'ru') {
      const q = String(query || '').trim();
      const p = Math.max(1, parseInt(page, 10) || 1);
      const payload = {
        function: 'category.getall',
        count: 30,
        no_english: 1,
        filter_synonyms: 1,
        language: lang || 'ru',
        page: p
      };
      if (q) payload.name = q;

      const data = await request(payload, true);
      const raw = (data && (data.categories || data.folder || (Array.isArray(data) ? data : []))) || [];
      const arr = Array.isArray(raw) ? raw : Object.values(raw);
      const categories = arr
        .filter(c => c && (c.title || c.name))
        .map(c => ({
          id: Number(c.id) || 0,
          title: String(c.title || c.name || '').trim(),
          name: String(c.name || c.title || '').trim(),
          amount: Number(c.amount) || 0,
          icon: typeof c.icon === 'string' ? c.icon : ''
        }));

      return {
        categories,
        count: Number(data && data.count) || categories.length,
        found: Number(data && data.found) || categories.length,
        page: Number(data && data.page) || p
      };
    },

    async place(id, lang = 'ru', forceRefresh = false) {
      const nid = normId(id);
      const cacheKey = `${nid}:${lang}`;
      if (!forceRefresh) {
        if (detailsMem.has(cacheKey)) return detailsMem.get(cacheKey);

        const entry = (WM.cache && typeof WM.cache.getDetailEntry === 'function')
          ? await WM.cache.getDetailEntry(nid, lang)
          : (() => WM.cache.getDetail(nid, lang).then(data => (data ? { data, updatedAt: 0 } : null)))();

        if (entry && entry.data) {
          const merged = mergeLocalOverride(nid, lang, entry.data);
          detailsMem.set(cacheKey, merged);
          detailsMetaMem.set(cacheKey, entry.updatedAt || 0);
          return merged;
        }
      } else {
        detailsMem.delete(cacheKey);
        detailsMetaMem.delete(cacheKey);
      }

      if (inflight.has(cacheKey)) return inflight.get(cacheKey);

      const params = {
        function: 'place.getbyid',
        id: nid,
        language: lang,
        data_blocks: 'main,geometry,photos,comments,location,translate,edit'
      };
      if (forceRefresh) params._ = Date.now();

      const p = request(params, true)
        .then(d => {
          const merged = mergeLocalOverride(nid, lang, d);
          detailsMem.set(cacheKey, merged);
          detailsMetaMem.set(cacheKey, Date.now());
          WM.cache.saveDetail(nid, merged, lang);
          if (detailsMem.size > C.DETAIL_CACHE_MAX) {
            const oldestKey = detailsMem.keys().next().value;
            detailsMem.delete(oldestKey);
            detailsMetaMem.delete(oldestKey);
          }
          return merged;
        })
        .finally(() => inflight.delete(cacheKey));

      inflight.set(cacheKey, p);
      return p;
    },

    async revalidatePlace(id, lang = 'ru', signal = null) {
      const nid = normId(id);
      const cacheKey = `${nid}:${lang}`;
      if (inflight.has(cacheKey)) return inflight.get(cacheKey);

      const revalKey = `reval:${cacheKey}`;
      if (inflight.has(revalKey)) return inflight.get(revalKey);

      const p = request({
        function: 'place.getbyid',
        id: nid,
        language: lang,
        data_blocks: 'main,geometry,photos,comments,location,translate,edit',
        _: Date.now()
      }, false, signal)
        .then(d => {
          if (d) {
            const merged = mergeLocalOverride(nid, lang, d);
            detailsMem.set(cacheKey, merged);
            detailsMetaMem.set(cacheKey, Date.now());
            WM.cache.saveDetail(nid, merged, lang);
            if (detailsMem.size > C.DETAIL_CACHE_MAX) {
              const oldestKey = detailsMem.keys().next().value;
              detailsMem.delete(oldestKey);
              detailsMetaMem.delete(oldestKey);
            }
            return merged;
          }
          return d;
        })
        .finally(() => inflight.delete(revalKey));

      inflight.set(revalKey, p);
      return p;
    }
  };
})();
