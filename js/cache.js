(function () {
  const WM = window.WM, C = WM.config, G = WM.geo;
  const objects = new Map(), tiles = new Map();
  let db = null;
  let evictEpoch = 0;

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
  let noEvictObjects = false;
  try {
    noEvictObjects = localStorage.getItem('wm_no_evict_objects') === 'true';
  } catch (e) {}

  const persistQueue = [];
  let isPersisting = false;

  function flushPersistQueue() {
    if (isPersisting || persistQueue.length === 0 || !db) return;
    isPersisting = true;

    const scheduleNext = window.requestIdleCallback 
      ? (cb) => requestIdleCallback(cb, { timeout: 1000 })
      : (cb) => setTimeout(cb, 16);

    scheduleNext(() => {
      try {
        const batch = persistQueue.splice(0, 100); // Пишем порциями по 100
        if (batch.length > 0) {
          const tx = db.transaction('objects', 'readwrite');
          const store = tx.objectStore('objects');
          for (let i = 0; i < batch.length; i++) {
            store.put(batch[i]);
          }
        }
      } catch (e) {
      } finally {
        isPersisting = false;
        if (persistQueue.length > 0) flushPersistQueue();
      }
    });
  }

  const GRID_STEP = 0.005;
  const LARGE_OBJ_THRESHOLD = 0.03; // Объекты крупнее ~3 км выносим в отдельный список

  const grid = new Map();         // Целочисленный ключ -> Set(id)
  const largeObjects = new Set(); // Крупные объекты (районы, леса, границы)

  // 100% уникальный целый ключ без аллокации строк в куче (SMI integer в V8)
  function packCoord(gx, gy) {
    return gx * 100000 + gy;
  }

  function addToGrid(obj) {
    const b = obj.bbox;
    // Если объект огромный (район, водохранилище) — не спамим им сотни ячеек
    if ((b.e - b.w) > LARGE_OBJ_THRESHOLD || (b.n - b.s) > LARGE_OBJ_THRESHOLD) {
      largeObjects.add(obj.id);
      return;
    }

    const minX = Math.floor((b.w + 180) / GRID_STEP);
    const maxX = Math.floor((b.e + 180) / GRID_STEP);
    const minY = Math.floor((b.s + 90) / GRID_STEP);
    const maxY = Math.floor((b.n + 90) / GRID_STEP);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const k = packCoord(x, y);
        let set = grid.get(k);
        if (!set) {
          set = new Set();
          grid.set(k, set);
        }
        set.add(obj.id);
      }
    }
  }



  function removeFromGrid(obj) {
    if (largeObjects.has(obj.id)) {
      largeObjects.delete(obj.id);
      return;
    }
    const b = obj.bbox;
    const minX = Math.floor((b.w + 180) / GRID_STEP);
    const maxX = Math.floor((b.e + 180) / GRID_STEP);
    const minY = Math.floor((b.s + 90) / GRID_STEP);
    const maxY = Math.floor((b.n + 90) / GRID_STEP);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        const k = packCoord(x, y);
        const set = grid.get(k);
        if (set) {
          set.delete(obj.id);
          if (set.size === 0) grid.delete(k);
        }
      }
    }
  }

  function openDB() {
    return new Promise((resolve) => {
      const req = indexedDB.open('WM_Offline_DB', 1);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains('objects')) d.createObjectStore('objects', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('tiles')) d.createObjectStore('tiles', { keyPath: 'key' });
        if (!d.objectStoreNames.contains('details')) d.createObjectStore('details', { keyPath: 'id' });
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => { console.warn('IndexedDB недоступен, fallback в RAM'); resolve(null); };
    });
  }

  function dbPut(storeName, item) {
    if (!db) return;
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
    } catch (e) {}
  }

  function dbGetAll(storeName) {
    return new Promise((resolve) => {
      if (!db) return resolve([]);
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  // 1. Быстрое чтение только ключей без загрузки тяжелых тел объектов (текстов/фото)
  function dbGetAllKeys(storeName) {
    return new Promise((resolve) => {
      if (!db) return resolve([]);
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  // 2. Чтение последних N объектов через курсор (останавливается сразу по достижении лимита)
  function dbGetLatest(storeName, limit) {
    return new Promise((resolve) => {
      if (!db) return resolve([]);
      try {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const results = [];
        // Направление 'prev' читает объекты с наибольшими ID (самые свежие) к меньшим
        const req = store.openCursor(null, 'prev');
        req.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor && results.length < limit) {
            results.push(cursor.value);
            cursor.continue();
          } else {
            resolve(results);
          }
        };
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  WM.cache = {
    objects, tiles,
    normId,
    setNoEvict(val) { noEvictObjects = !!val; },
    getEvictEpoch() { return evictEpoch; },

    async init() {
      if (navigator.storage && navigator.storage.persist) {
        try { await navigator.storage.persist(); } catch (e) {}
      }

      await openDB();

      const maxInitObjs = C.MAX_OBJECTS || 6000;

      // Параллельно загружаем:
      // - метаданные тайлов (они легкие)
      // - только последние N полигонов (не читая все 30 000 с диска)
      // - только строковые ключи деталей без тяжелых текстов/фото
      const [savedTiles, objsToLoad, savedDetailKeys] = await Promise.all([
        dbGetAll('tiles'), 
        dbGetLatest('objects', maxInitObjs),
        dbGetAllKeys('details')
      ]);
      
      const detailIds = new Set();
      for (let i = 0; i < savedDetailKeys.length; i++) {
        const k = savedDetailKeys[i];
        if (k) {
          const rawId = String(k).split(':')[0];
          if (rawId) detailIds.add(+rawId);
        }
      }

      const staleKeysToDelete = [];
      const migratedToPut = [];

      for (let i = 0; i < objsToLoad.length; i++) {
        const o = objsToLoad[i];
        if (!o || o.id == null) continue;
        const rawId = o.id;
        const nid = normId(rawId);
        if (nid == null) continue;

        o.id = nid;
        o.refs = 0;
        if (detailIds.has(nid)) o.hasDetail = true;
        o.isVisited = !!o.isVisited;

        if (rawId !== nid) {
          staleKeysToDelete.push(rawId);
        }

        const prev = objects.get(nid);
        if (prev) {
          const prevEditTs = Math.max(prev._localEditAt || 0, prev._localGeoEditUntil || 0);
          const curEditTs = Math.max(o._localEditAt || 0, o._localGeoEditUntil || 0);
          const pickCur = curEditTs !== prevEditTs
            ? curEditTs > prevEditTs
            : (rawId === nid || (!!o.hasDetail && !prev.hasDetail) || (!!o.title && !prev.title));
          const winner = pickCur ? o : prev;
          const loser = pickCur ? prev : o;

          winner.customColor = winner.customColor || loser.customColor;
          winner.isVisited = !!(winner.isVisited || loser.isVisited);
          winner.hasDetail = !!(winner.hasDetail || loser.hasDetail);
          if ((!winner.tags || !winner.tags.length) && loser.tags && loser.tags.length) {
            winner.tags = loser.tags;
          }
          winner.photosCount = Math.max(Number(winner.photosCount) || 0, Number(loser.photosCount) || 0);
          winner.commentsCount = Math.max(Number(winner.commentsCount) || 0, Number(loser.commentsCount) || 0);

          removeFromGrid(prev);
          objects.set(nid, winner);
          addToGrid(winner);
          migratedToPut.push(winner);
        } else {
          objects.set(nid, o);
          addToGrid(o);
          if (rawId !== nid) migratedToPut.push(o);
        }
      }

      if (db && (staleKeysToDelete.length || migratedToPut.length)) {
        try {
          const tx = db.transaction('objects', 'readwrite');
          const store = tx.objectStore('objects');
          for (let i = 0; i < staleKeysToDelete.length; i++) store.delete(staleKeysToDelete[i]);
          for (let i = 0; i < migratedToPut.length; i++) store.put(migratedToPut[i]);
        } catch (e) {}
      }

      for (let i = 0; i < savedTiles.length; i++) {
        const t = savedTiles[i];
        const rawIds = t.ids || [];
        const normSet = new Set();
        let tileChanged = false;
        for (let j = 0; j < rawIds.length; j++) {
          const nid = normId(rawIds[j]);
          if (nid != null) {
            normSet.add(nid);
            if (nid !== rawIds[j]) tileChanged = true;
          }
        }
        t.ids = normSet;
        tiles.set(t.key, t);
        for (const id of t.ids) {
          const o = objects.get(id);
          if (o) o.refs++;
        }
        if (tileChanged && db) {
          dbPut('tiles', {
            key: t.key, x: t.x, y: t.y, z: t.z,
            state: t.state === 'done' ? 'done' : 'idle',
            ids: Array.from(t.ids)
          });
        }
      }
    },

    getTileProvidersDef() {
      return [
        { id: 'wm-contours', name: 'Растровые контуры Wikimapia', match: u => u.includes('wikimapia.org'), avgKb: 6 },
        { id: 'sat-esri', name: 'Спутник (Esri)', match: u => u.includes('World_Imagery'), avgKb: 28 },
        { id: 'sat-clarity', name: 'Спутник (Esri Clarity)', match: u => u.includes('clarity.maptiles'), avgKb: 28 },
        { id: 'sat-google', name: 'Спутник Google', match: u => u.includes('google.com') && u.includes('lyrs=y'), avgKb: 30 },
        { id: 'sat-bing', name: 'Спутник Bing', match: u => u.includes('virtualearth.net'), avgKb: 25 },
        { id: 'sat-yandex', name: 'Спутник Яндекс', match: u => u.includes('core-sat.maps.yandex.net'), avgKb: 26 },
        { id: 'cyclosm', name: 'Тропы и грунтовки (CyclOSM)', match: u => u.includes('cyclosm'), avgKb: 18 },
        { id: 'opentopo', name: 'OpenTopoMap', match: u => u.includes('opentopomap.org'), avgKb: 18 },
        { id: 'osm-org', name: 'Схема OSM (openstreetmap.org)', match: u => u.includes('://tile.openstreetmap.org/'), avgKb: 14 },
        { id: 'osm-france', name: 'Схема OSM (Франция)', match: u => u.includes('osmfr'), avgKb: 14 },
        { id: 'osm-hot', name: 'Гуманитарная OSM (HOT)', match: u => u.includes('/hot/'), avgKb: 14 },
        { id: 'yandex-map', name: 'Схема Яндекс', match: u => u.includes('core-renderer-tiles') || u.includes('nmaps'), avgKb: 16 },
        { id: 'google-map', name: 'Схема Google', match: u => u.includes('google.com') && u.includes('lyrs=m'), avgKb: 16 },
        { id: 'nakarte-topomapper', name: 'Генштаб 1-2 км (nakarte.me)', match: u => u.includes('tiles.nakarte.me/topomapper'), avgKb: 22 },
        { id: 'nakarte-ggc', name: 'Топокарты ГГЦ и Арбалет', match: u => u.includes('tiles.nakarte.me'), avgKb: 22 },
        { id: 'russia3d-hist', name: 'Исторические карты (russia3d)', match: u => u.includes('russia3d.ru'), avgKb: 24 },
        { id: 'mff-relief', name: 'Художественный рельеф (Maps-For-Free)', match: u => u.includes('maps-for-free.com'), avgKb: 20 },
        { id: 'esri-relief', name: 'Рельеф Esri (Hillshade / Shaded)', match: u => u.includes('Hillshade') || u.includes('World_Shaded'), avgKb: 20 },

        // === ВСТАВИТЬ СЮДА ===
        { 
          id: 'etomesto-kml', 
          name: 'Тайлы карт ЭтоМесто / KML', 
          match: u => u.includes('etomesto.com') || u.includes('etomesto.ru'), 
          avgKb: 28 
        },
        // ======================

        ...(WM.customTileMaps && WM.customTileMaps.getCacheProviderDefs ? WM.customTileMaps.getCacheProviderDefs() : []),
        { id: 'other', name: 'Прочие подложки', match: () => true, avgKb: 20 }
      ];
    },

    // Анализ сохранённых тайлов
    async getCachedTilesStats() {
      if (!window.caches) return [];
      try {
        const cache = await caches.open('wm-tiles-v1');
        const requests = await cache.keys();
        const providers = this.getTileProvidersDef().map(p => ({ ...p, count: 0 }));

        for (let i = 0; i < requests.length; i++) {
          const url = requests[i].url;
          for (const prov of providers) {
            if (prov.match(url)) {
              prov.count++;
              break;
            }
          }
        }

        // Возвращаем только те категории, где есть хотя бы 1 сохранённый тайл
        return providers.filter(p => p.count > 0).map(p => ({
          id: p.id,
          name: p.name,
          count: p.count,
          sizeMb: ((p.count * p.avgKb) / 1024).toFixed(1)
        }));
      } catch (e) {
        console.warn('Ошибка анализа кэша тайлов:', e);
        return [];
      }
    },

    // Удаление только выбранных категорий
    async deleteCachedTilesByProviders(providerIds) {
      if (!window.caches || !providerIds.length) return 0;
      try {
        const cache = await caches.open('wm-tiles-v1');
        const requests = await cache.keys();
        const defs = this.getTileProvidersDef().filter(p => providerIds.includes(p.id));
        let deleted = 0;

        for (let i = 0; i < requests.length; i++) {
          const req = requests[i];
          const matches = defs.some(d => d.match(req.url));
          if (matches) {
            await cache.delete(req);
            deleted++;
          }
        }
        return deleted;
      } catch (e) {
        console.warn('Ошибка удаления тайлов:', e);
        return 0;
      }
    },

    async restoreTileObjects(tile) {
      if (!db || !tile || !tile.ids || tile.ids.size === 0) return false;
      try {
        const missingIds = [];
        for (const rawId of tile.ids) {
          const id = normId(rawId);
          if (id != null && !objects.has(id)) missingIds.push(id);
        }
        if (missingIds.length === 0) return true;

        const tx = db.transaction('objects', 'readonly');
        const store = tx.objectStore('objects');
        const promises = missingIds.map(id => new Promise(res => {
          const req = store.get(id);
          req.onsuccess = () => {
            if (req.result) return res(req.result);
            const strKey = String(id);
            if (strKey !== id) {
              const reqStr = store.get(strKey);
              reqStr.onsuccess = () => res(reqStr.result || null);
              reqStr.onerror = () => res(null);
            } else {
              res(null);
            }
          };
          req.onerror = () => res(null);
        }));

        const loaded = await Promise.all(promises);
        let restoredCount = 0;
        for (let i = 0; i < loaded.length; i++) {
          const o = loaded[i];
          if (o && o.pts && o.pts.length >= 3) {
            const nid = normId(o.id);
            if (nid == null) continue;
            o.id = nid;
            if (!objects.has(nid)) {
              o.refs = (o.refs || 0) + 1;
              objects.set(nid, o);
              addToGrid(o);
              restoredCount++;
            } else {
              const existing = objects.get(nid);
              existing.refs = (existing.refs || 0) + 1;
            }
          }
        }
        return restoredCount > 0;
      } catch (e) {
        return false;
      }
    },

    queryBBox(b) {
      const minX = Math.floor((b.w + 180) / GRID_STEP);
      const maxX = Math.floor((b.e + 180) / GRID_STEP);
      const minY = Math.floor((b.s + 90) / GRID_STEP);
      const maxY = Math.floor((b.n + 90) / GRID_STEP);

      const spanX = maxX - minX;
      const spanY = maxY - minY;
      const cellCount = (spanX + 1) * (spanY + 1);
      const gridFallbackLimit = Math.min(4500, Math.max(1200, objects.size >> 1));

      // Защита: если область огромная,
      // быстрее проверить BBox объектов напрямую, чем крутить пустые ячейки сетки
      if (cellCount > gridFallbackLimit) {
        const result = [];
        for (const o of objects.values()) {
          const ob = o.bbox;
          if (!(ob.w > b.e || ob.e < b.w || ob.s > b.n || ob.n < b.s)) {
            result.push(o);
          }
        }
        return result;
      }

      // Обычный быстрый путь по сетке для близких зумов
      const result = [];
      const seen = new Set();
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const set = grid.get(packCoord(x, y));
          if (!set) continue;
          for (const id of set) {
            if (!seen.has(id)) {
              seen.add(id);
              const o = objects.get(id);
              if (o) result.push(o);
            }
          }
        }
      }

      // 2. Добавляем крупные объекты (их единицы, проверка bbox мгновенна)
      for (const id of largeObjects) {
        if (!seen.has(id)) {
          const o = objects.get(id);
          if (o && !(o.bbox.w > b.e || o.bbox.e < b.w || o.bbox.s > b.n || o.bbox.n < b.s)) {
            result.push(o);
          }
        }
      }

      return result;
    },

    tile(t) {
      let e = tiles.get(t.key);
      if (!e) {
        e = { key: t.key, x: t.x, y: t.y, z: t.z, d: t.d, state: 'idle', tries: 0, retryAt: 0, ids: new Set(), used: 0 };
        tiles.set(t.key, e);
      }
      return e;
    },

    saveTileMeta(tile) {
      dbPut('tiles', {
        key: tile.key, x: tile.x, y: tile.y, z: tile.z,
        state: tile.state === 'done' ? 'done' : 'idle',
        ids: Array.from(tile.ids)
      });
    },

    setCustomColor(id, color) {
      const nid = normId(id);
      const o = objects.get(nid);
      if (o) {
        if (color) o.customColor = color;
        else delete o.customColor;
        dbPut('objects', o);
      }
    },

    // ОПТИМИЗАЦИЯ: Пакетная запись всех объектов пачки в ОДНОЙ транзакции
    addItems(tile, items) {
      if (!Array.isArray(items) || items.length === 0) return [];
      const added = [];
      const toPersist = [];

      function toBool(v) { return v === true || v === 1 || v === '1' || v === 'true'; }

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const poly = it && (it.polygon || (it.location && it.location.polygon));
        const nid = it ? normId(it.id) : null;
        if (!it || nid == null || !Array.isArray(poly) || poly.length < 3) continue;
        if (tile && tile.ids.has(nid)) continue;

        let o = objects.get(nid);
        if (!o) {
          const pts = poly.map(p => [+p.y, +p.x]).filter(p => isFinite(p[0]) && isFinite(p[1]));
          if (pts.length < 3) continue;
          o = { 
            id: nid, 
            title: it.title || it.name || '', 
            url: it.urlhtml || it.url || '', 
            pts, 
            bbox: G.bboxOf(pts), 
            area: G.areaOf(pts), 
            refs: 0,
            isVisited: toBool(it.isVisited),
            is_building: toBool(it.is_building),
            is_region: toBool(it.is_region),
            is_deleted: toBool(it.is_deleted)
          };
          objects.set(nid, o);
          addToGrid(o);
          toPersist.push(o);
        } else {
          const hasFreshLocalEdit = !!(o._localEditUntil && Date.now() < o._localEditUntil);
          let changed = false;
          if (!hasFreshLocalEdit) {
            if (it.is_building !== undefined && o.is_building !== toBool(it.is_building)) { o.is_building = toBool(it.is_building); changed = true; }
            if (it.is_region !== undefined && o.is_region !== toBool(it.is_region)) { o.is_region = toBool(it.is_region); changed = true; }
            if (it.is_deleted !== undefined && o.is_deleted !== toBool(it.is_deleted)) { o.is_deleted = toBool(it.is_deleted); changed = true; }
            const incomingTitle = it.title || it.name || '';
            if (incomingTitle && !o.title) { o.title = incomingTitle; changed = true; }
          }
          if (changed) toPersist.push(o);
        }

        if (tile) {
          o.refs++;
          tile.ids.add(nid);
        } else {
          o.refs = Math.max(o.refs, 1);
        }
        added.push(o);
      }

      // Единая пакетная запись вместо сотен транзакций
      if (toPersist.length > 0) {
        persistQueue.push(...toPersist);
        flushPersistQueue();
      }

      // Метаданные тайла сохраняем отдельно быстрым единичным put
      if (tile && db) {
        dbPut('tiles', {
          key: tile.key, x: tile.x, y: tile.y, z: tile.z,
          state: tile.state === 'done' ? 'done' : 'idle',
          ids: Array.from(tile.ids)
        });
      }

      return added;
    },

    applyDetail(id, detail) {
      const nid = normId(id);
      const o = objects.get(nid);
      if (o) {
        o.hasDetail = true;
        if (detail) {
          function toBool(v) { return v === true || v === 1 || v === '1' || v === 'true'; }
          if (detail.is_building !== undefined) o.is_building = toBool(detail.is_building);
          if (detail.is_region !== undefined) o.is_region = toBool(detail.is_region);
          if (detail.is_deleted !== undefined) o.is_deleted = toBool(detail.is_deleted);
          const hasFreshLocalEdit = !!(o._localEditUntil && Date.now() < o._localEditUntil);
          if (detail.title && (detail._localForce || (!hasFreshLocalEdit && (detail.language_iso === 'ru' || !o.title)) || !o.title)) {
            o.title = detail.title;
          }

          const ph = detail.photos;
          const phArr = Array.isArray(ph) ? ph : (ph && typeof ph === 'object' ? Object.values(ph) : []);
          o.photosCount = phArr.filter(p => p && !p._wmDeleted).length;
          
          const cm = detail.comments;
          o.commentsCount = Array.isArray(cm) ? cm.length : (cm && typeof cm === 'object' ? Object.keys(cm).length : 0);

          if (detail.tags) {
            const raw = Array.isArray(detail.tags) ? detail.tags : Object.values(detail.tags);
            o.tags = raw.map(t => ({
              id: t && t.id ? t.id : null,
              title: t && (t.title || t.name || '')
            })).filter(t => t.title);
          }
        }
        dbPut('objects', o);
      }
    },

    markVisited(id, detail) {
      const nid = normId(id);
      const o = objects.get(nid);
      if (o) {
        o.isVisited = true;
        if (detail) this.applyDetail(nid, detail);
        else dbPut('objects', o);
      }
    },

    updateObject(o) {
      if (!o || o.id == null) return;
      const nid = normId(o.id);
      if (nid == null) return;
      o.id = nid;
      objects.set(nid, o);
      dbPut('objects', o);
    },

    saveDetail(id, data, lang = 'ru') { 
      const nid = normId(id);
      const key = `${nid}:${lang}`;
      dbPut('details', { id: key, data, updatedAt: Date.now() });
      this.applyDetail(nid, data);
    },

    deleteDetail(id, lang = null) {
      if (!db || id == null) return;
      const nid = normId(id);
      try {
        const tx = db.transaction('details', 'readwrite');
        const store = tx.objectStore('details');
        if (lang) {
          store.delete(`${nid}:${lang}`);
          if (String(id) !== String(nid)) store.delete(`${id}:${lang}`);
        } else {
          store.delete(nid);
          store.delete(String(nid));
          store.delete(id);
          store.delete(String(id));
          const req = store.getAllKeys();
          req.onsuccess = () => {
            const keys = req.result || [];
            const prefixNid = `${nid}:`;
            const prefixRaw = `${id}:`;
            for (let i = 0; i < keys.length; i++) {
              const k = String(keys[i]);
              if (k.startsWith(prefixNid) || k.startsWith(prefixRaw)) {
                store.delete(keys[i]);
              }
            }
          };
        }
      } catch (e) {}
    },

    upsertPlaceFromDetail(id, detail, fallbackPts = null, opts = {}) {
      const numId = normId(id);
      if (numId == null || (typeof numId === 'number' && (!isFinite(numId) || numId <= 0))) return null;

      function toBool(v) { return v === true || v === 1 || v === '1' || v === 'true'; }

      const parsePts = (arr, isFallback) => {
        if (!Array.isArray(arr) || arr.length < 3) return null;
        const parsed = arr
          .map(p => {
            if (Array.isArray(p)) return [+p[0], +p[1]];
            if (isFallback) return [+p.lat, +(p.lng !== undefined ? p.lng : p.lon)];
            return [+p.y, +p.x];
          })
          .filter(p => isFinite(p[0]) && isFinite(p[1]));
        return parsed.length >= 3 ? parsed : null;
      };

      const rawPoly = detail && (detail.polygon || (detail.location && detail.location.polygon));
      const polyArr = Array.isArray(rawPoly)
        ? rawPoly
        : (rawPoly && typeof rawPoly === 'object' ? Object.values(rawPoly) : null);

      const fallbackParsed = parsePts(fallbackPts, true);
      const detailParsed = parsePts(polyArr, false);

      let o = objects.get(numId);
      const hasFreshLocalEdit = !!(o && o._localGeoEditUntil && Date.now() < o._localGeoEditUntil);
      const preferLocal = !!(opts && opts.preferFallbackPts) || hasFreshLocalEdit;

      let pts = null;
      if (opts && opts.preferFallbackPts && fallbackParsed) {
        pts = fallbackParsed;
      } else if (hasFreshLocalEdit && !opts.preferFallbackPts && o.pts && o.pts.length >= 3) {
        pts = fallbackParsed || o.pts;
      } else {
        pts = detailParsed || fallbackParsed;
      }

      if (opts && opts.preferFallbackPts && fallbackParsed && detail && typeof detail === 'object') {
        detail.polygon = fallbackParsed.map(p => ({ y: p[0], x: p[1] }));
        if (detail.location && typeof detail.location === 'object') {
          detail.location.polygon = detail.polygon;
        }
      }

      if (o) {
        if (pts && pts.length >= 3) {
          removeFromGrid(o);
          o.pts = pts;
          o.bbox = G.bboxOf(pts);
          o.area = G.areaOf(pts);
          o._ptsVer = (o._ptsVer || 0) + 1;
          if (opts && opts.preferFallbackPts) {
            o._localGeoEditUntil = Date.now() + 30 * 60 * 1000;
          }
          addToGrid(o);
        }
        if (opts && opts.isLocalEdit) {
          o._localEditUntil = Date.now() + 10 * 60 * 1000;
          o._localEditAt = Date.now();
        }
        if (detail) {
          if (detail.title && ((opts && opts.isLocalEdit) || detail.language_iso === 'ru' || !o.title)) {
            o.title = detail.title;
          }
          if (detail.urlhtml || detail.url) o.url = detail.urlhtml || detail.url;
          if (detail.is_building !== undefined) o.is_building = toBool(detail.is_building);
          if (detail.is_region !== undefined) o.is_region = toBool(detail.is_region);
          if (detail.is_deleted !== undefined) o.is_deleted = toBool(detail.is_deleted);
        }
        this.applyDetail(numId, (opts && opts.isLocalEdit && detail) ? { ...detail, _localForce: true } : detail);
        if ((preferLocal || (opts && opts.isLocalEdit)) && detail && opts.lang) {
          dbPut('details', { id: `${numId}:${opts.lang}`, data: detail, updatedAt: Date.now() });
        }
        dbPut('objects', o);
        return o;
      }

      if (!pts || pts.length < 3) return null;

      o = {
        id: numId,
        title: (detail && (detail.title || detail.name)) || `Объект #${numId}`,
        url: (detail && (detail.urlhtml || detail.url)) || '',
        pts,
        bbox: G.bboxOf(pts),
        area: G.areaOf(pts),
        _ptsVer: 1,
        _localGeoEditUntil: (opts && opts.preferFallbackPts) ? (Date.now() + 30 * 60 * 1000) : 0,
        _localEditUntil: (opts && opts.isLocalEdit) ? (Date.now() + 10 * 60 * 1000) : 0,
        _localEditAt: (opts && opts.isLocalEdit) ? Date.now() : 0,
        refs: 1,
        isVisited: true,
        is_building: detail ? toBool(detail.is_building) : false,
        is_region: detail ? toBool(detail.is_region) : false,
        is_deleted: detail ? toBool(detail.is_deleted) : false
      };
      objects.set(numId, o);
      addToGrid(o);
      if (detail) {
        this.applyDetail(numId, (opts && opts.isLocalEdit) ? { ...detail, _localForce: true } : detail);
        if (opts && (opts.preferFallbackPts || opts.isLocalEdit) && opts.lang) {
          dbPut('details', { id: `${numId}:${opts.lang}`, data: detail, updatedAt: Date.now() });
        }
      } else {
        dbPut('objects', o);
      }
      return o;
    },

    getDetailEntry(id, lang = 'ru') {
      const nid = normId(id);
      const key = `${nid}:${lang}`;
      return new Promise((resolve) => {
        if (!db) return resolve(null);
        try {
          const req = db.transaction('details', 'readonly').objectStore('details').get(key);
          req.onsuccess = () => {
            if (req.result) {
              resolve({ data: req.result.data, updatedAt: req.result.updatedAt || 0 });
            } else if (lang === 'ru') {
              const fallbackReq = db.transaction('details', 'readonly').objectStore('details').get(id);
              fallbackReq.onsuccess = () => resolve(fallbackReq.result
                ? { data: fallbackReq.result.data, updatedAt: fallbackReq.result.updatedAt || 0 }
                : null);
              fallbackReq.onerror = () => resolve(null);
            } else {
              resolve(null);
            }
          };
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    },

    getDetail(id, lang = 'ru') {
      return this.getDetailEntry(id, lang).then(entry => (entry ? entry.data : null));
    },

    evict(protectedKeys) {
      if (noEvictObjects) return;
      if (objects.size <= C.MAX_OBJECTS) return;

      const cand = [...tiles.values()].filter(t => !protectedKeys.has(t.key) && t.state !== 'loading' && t.state !== 'queued')
        .sort((a, b) => a.used - b.used);
      for (let i = 0; i < cand.length; i++) {
        const t = cand[i];
        if (objects.size <= C.MAX_OBJECTS * 0.85) break;
        let evictedFromTile = false;
        for (const id of t.ids) {
          const o = objects.get(id);
          if (o && !o.isVisited && !o.hasDetail && !o.customColor && --o.refs <= 0) {
            removeFromGrid(o);
            objects.delete(id);
            evictedFromTile = true;
            evictEpoch++;
          }
        }
        if (evictedFromTile) {
          t._restoredChecked = false;
          t._restoredEpoch = -1;
        }
        if (t.state !== 'done') tiles.delete(t.key);
      }
    },

    async clearObjects() {
      if (!db) {
        objects.clear();
        tiles.clear();
        grid.clear();
        largeObjects.clear();
        return;
      }
      try {
        const tx = db.transaction(['objects', 'tiles', 'details'], 'readwrite');
        tx.objectStore('objects').clear();
        tx.objectStore('tiles').clear();
        tx.objectStore('details').clear();
      } catch (e) {
        console.warn('Ошибка очистки IndexedDB:', e);
      }
      objects.clear();
      grid.clear();
      tiles.clear();
      largeObjects.clear();
    },

    async clearRasterTiles() {
      if (window.caches) {
        try {
          await caches.delete('wm-tiles-v1');
          return true;
        } catch (e) {
          console.warn('Ошибка очистки кэша тайлов:', e);
        }
      }
      return false;
    },

    async clearAllStorage() {
      await this.clearObjects();
      await this.clearRasterTiles();

      if (WM.imageOverlay && WM.imageOverlay.clearAll) WM.imageOverlay.clearAll(); // <-- ДОБАВИТЬ
      if (WM.offlineArchives && WM.offlineArchives.clearAll) WM.offlineArchives.clearAll();

      if (WM.markers && WM.markers.clearAll) WM.markers.clearAll();
      else { try { localStorage.removeItem('wm_user_markers'); } catch (e) {} }

      if (WM.measure && WM.measure.clearAll) WM.measure.clearAll();
      else {
        try {
          localStorage.removeItem('wm_ruler_tracks');
          localStorage.removeItem('wm_ruler_points');
        } catch (e) {}
      }

      if (WM.polygons && WM.polygons.clearAll) WM.polygons.clearAll();
      else {
        try { localStorage.removeItem('wm_polygons_v1'); } catch (e) {}
      }
    },

    async exportDump() {
      const [allObjs, allTiles, allDetails] = await Promise.all([
        dbGetAll('objects'),
        dbGetAll('tiles'),
        dbGetAll('details')
      ]);

      const objMap = new Map();
      for (let i = 0; i < allObjs.length; i++) objMap.set(allObjs[i].id, allObjs[i]);
      for (const [id, o] of objects) {
        if (!objMap.has(id)) objMap.set(id, o);
        else objMap.set(id, { ...objMap.get(id), ...o });
      }
      const finalObjs = Array.from(objMap.values());

      const tileMap = new Map();
      for (let i = 0; i < allTiles.length; i++) tileMap.set(allTiles[i].key, allTiles[i]);
      for (const [k, t] of tiles) {
        if (!tileMap.has(k)) {
          tileMap.set(k, {
            key: t.key, x: t.x, y: t.y, z: t.z,
            state: t.state === 'done' ? 'done' : 'idle',
            ids: Array.from(t.ids || [])
          });
        }
      }
      const finalTiles = Array.from(tileMap.values());

      const settings = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('wm_')) {
          if (k === 'wm_user_markers' || k === 'wm_ruler_points' || k === 'wm_ruler_tracks' || k === 'wm_polygons_v1') continue;
          settings[k] = localStorage.getItem(k);
        }
      }

      const dump = {
        version: 2,
        exportedAt: new Date().toISOString(),
        settings,
        markers: WM.markers ? WM.markers.exportData() : JSON.parse(localStorage.getItem('wm_user_markers') || '[]'),
        measure: WM.measure ? WM.measure.exportData() : JSON.parse(localStorage.getItem('wm_ruler_tracks') || localStorage.getItem('wm_ruler_points') || '[]'),
        polygons: WM.polygons ? WM.polygons.exportData() : JSON.parse(localStorage.getItem('wm_polygons_v1') || '[]'),
        // Наложенные карты исключены: они хранятся отдельно в IndexedDB и не утяжеляют бэкап
        objects: finalObjs,
        tiles: finalTiles,
        details: allDetails
      };

      const blob = new Blob([JSON.stringify(dump)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wikimapia_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 500);

      return finalObjs.length;
    },

     async getDbCounts() {
      if (!db) {
        return { objects: objects.size, tiles: tiles.size, details: 0 };
      }
      const countStore = (name) => new Promise((res) => {
        try {
          const req = db.transaction(name, 'readonly').objectStore(name).count();
          req.onsuccess = () => res(req.result || 0);
          req.onerror = () => res(0);
        } catch (e) { res(0); }
      });
      const [objCnt, tileCnt, detCnt] = await Promise.all([
        countStore('objects'),
        countStore('tiles'),
        countStore('details')
      ]);
      return {
        objects: Math.max(objCnt, objects.size),
        tiles: Math.max(tileCnt, tiles.size),
        details: detCnt
      };
    },

    // Очистка ТОЛЬКО подробных карточек (описания/фото/комментарии) с сохранением полигонов
    async clearDetailsOnly() {
      if (db) {
        try {
          const tx = db.transaction('details', 'readwrite');
          tx.objectStore('details').clear();
          await new Promise((res) => { tx.oncomplete = res; tx.onerror = res; });
        } catch (e) {
          console.warn('Ошибка очистки details:', e);
        }
      }
      for (const o of objects.values()) {
        delete o.hasDetail;
        delete o.photosCount;
        delete o.commentsCount;
      }
    },

    async importDump(jsonStr) {
      const data = JSON.parse(jsonStr);
      if (!data || (!Array.isArray(data.objects) && !Array.isArray(data.tiles))) {
        throw new Error('Некорректный формат файла бэкапа');
      }
      if (Array.isArray(data.overlays) && WM.imageOverlay && WM.imageOverlay.importData) {
        WM.imageOverlay.importData(data.overlays); // <-- ДОБАВИТЬ
      }

      const detailIds = new Set();
      if (Array.isArray(data.details)) {
        for (let i = 0; i < data.details.length; i++) {
          const d = data.details[i];
          if (d && d.id) detailIds.add(+String(d.id).split(':')[0]);
        }
      }

      if (db) {
        const tx = db.transaction(['objects', 'tiles', 'details'], 'readwrite');
        const sObj = tx.objectStore('objects');
        const sTile = tx.objectStore('tiles');
        const sDet = tx.objectStore('details');

        sObj.clear();
        sTile.clear();
        sDet.clear();

        if (Array.isArray(data.objects)) {
          for (let i = 0; i < data.objects.length; i++) {
            const o = data.objects[i];
            const nid = o ? normId(o.id) : null;
            if (nid == null) continue;
            o.id = nid;
            if (detailIds.has(nid)) o.hasDetail = true;
            sObj.put(o);
          }
        }
        if (Array.isArray(data.tiles)) {
          for (let i = 0; i < data.tiles.length; i++) {
            const t = data.tiles[i];
            const rawIds = Array.isArray(t.ids) ? t.ids : (t.ids && typeof t.ids === 'object' ? Object.values(t.ids) : []);
            sTile.put({
              ...t,
              ids: rawIds.map(normId).filter(x => x != null)
            });
          }
        }
        if (Array.isArray(data.details)) {
          for (let i = 0; i < data.details.length; i++) sDet.put(data.details[i]);
        }

        await new Promise((res, rej) => {
          tx.oncomplete = res;
          tx.onerror = rej;
        });
      }

      objects.clear();
      tiles.clear();
      grid.clear();

      if (Array.isArray(data.objects)) {
        for (let i = 0; i < data.objects.length; i++) {
          const o = data.objects[i];
          const nid = o ? normId(o.id) : null;
          if (nid == null) continue;
          o.id = nid;
          if (detailIds.has(nid)) o.hasDetail = true;
          o.refs = o.refs || 0;
          if (objects.has(nid)) removeFromGrid(objects.get(nid));
          objects.set(nid, o);
          addToGrid(o);
        }
      }

      if (Array.isArray(data.tiles)) {
        for (let i = 0; i < data.tiles.length; i++) {
          const t = data.tiles[i];
          t.ids = new Set(Array.isArray(t.ids) ? t.ids.map(normId).filter(x => x != null) : []);
          tiles.set(t.key, t);
          for (const id of t.ids) {
            const o = objects.get(id);
            if (o) o.refs++;
          }
        }
      }

      if (Array.isArray(data.markers)) {
        if (WM.markers && WM.markers.importData) WM.markers.importData(data.markers);
        else localStorage.setItem('wm_user_markers', JSON.stringify(data.markers));
      }

      if (Array.isArray(data.measure)) {
        if (WM.measure && WM.measure.importData) WM.measure.importData(data.measure);
        else localStorage.setItem('wm_ruler_tracks', JSON.stringify(data.measure));
      }

      if (Array.isArray(data.polygons)) {
        if (WM.polygons && WM.polygons.importData) WM.polygons.importData(data.polygons);
        else localStorage.setItem('wm_polygons_v1', JSON.stringify(data.polygons));
      }

      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith('wm_') && k !== 'wm_user_markers' && k !== 'wm_ruler_tracks' && k !== 'wm_ruler_points' && k !== 'wm_polygons_v1') {
          localStorage.removeItem(k);
        }
      }

      if (data.settings && typeof data.settings === 'object') {
        for (const [k, v] of Object.entries(data.settings)) {
          localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        }
      }

      return (data.objects && data.objects.length) || 0;
    }
  };
})();