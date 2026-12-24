/**
 * js/tileHub.js
 * Единый Worker-декодер (DEM Terrarium, ESA Water, Meta Canopy Height/Species)
 * и общий LRU-кэш сырых высот (Float32Array) и масок воды (Uint8Array).
 */
(function () {
  'use strict';

  const WM = window.WM = window.WM || {};
  if (WM.tileHub) return;

  const TILE = 256;
  const DEFAULT_MAX_DEM_BYTES = 32 * 1024 * 1024; // 32 МБ (~128 тайлов 256x256 Float32)
  const MAX_WATER_ENTRIES = 48;                   // ~3 МБ (64 КБ / тайл)

  // =========================================================================
  // КОД INLINE WORKER-ПУЛА
  // =========================================================================
  const WORKER_SRC = `
    'use strict';
    const TILE = 256;
    let cv256 = null, ctx256 = null;
    let cv512 = null, ctx512 = null;

    function getCanvas(size) {
      if (size === 512) {
        if (!cv512) {
          cv512 = new OffscreenCanvas(512, 512);
          ctx512 = cv512.getContext('2d', { willReadFrequently: true });
          ctx512.imageSmoothingEnabled = false;
        }
        return { cv: cv512, ctx: ctx512 };
      }
      if (!cv256) {
        cv256 = new OffscreenCanvas(size, size);
        ctx256 = cv256.getContext('2d', { willReadFrequently: true });
        ctx256.imageSmoothingEnabled = false;
      } else if (cv256.width !== size || cv256.height !== size) {
        cv256.width = size;
        cv256.height = size;
      }
      return { cv: cv256, ctx: ctx256 };
    }

    async function decodeBmp(blob) {
      try {
        return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      } catch (e) {
        return await createImageBitmap(blob);
      }
    }

    async function handleDem(msg) {
      const bmp = await decodeBmp(msg.blob);
      const w = bmp.width || 0;
      const h = bmp.height || 0;
      if (!w || !h) {
        bmp.close();
        throw new Error('Empty dimensions');
      }

      const rawSize = (w === h && (w === 256 || w === 512)) ? w : (w >= 512 ? 512 : 256);
      const { cv, ctx } = getCanvas(rawSize);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, rawSize, rawSize);
      ctx.drawImage(bmp, 0, 0, rawSize, rawSize);

      const d = ctx.getImageData(0, 0, rawSize, rawSize).data;
      const needHeights = msg.needHeights !== false;

      // Для z <= 12 сжимаем 512x512 -> 256x256 через усреднение реальных высот (в 4 раза меньше RAM и VRAM)
      if (rawSize === 512 && msg.targetSize === 256) {
        bmp.close();
        const outSize = 256;
        const totalOut = outSize * outSize;
        const heights = needHeights ? new Float32Array(totalOut) : null;
        const outCanvas = getCanvas(256);
        const outImg = outCanvas.ctx.createImageData(256, 256);
        const od = outImg.data;
        let validCount = 0;
        let voidCount = 0;

        for (let y = 0; y < 256; y++) {
          const sy0 = y * 2;
          const row0 = sy0 * 512;
          const row1 = (sy0 + 1) * 512;
          const outRow = y * 256;
          for (let x = 0; x < 256; x++) {
            const sx0 = x * 2;
            const idxs = [row0 + sx0, row0 + sx0 + 1, row1 + sx0, row1 + sx0 + 1];
            let sum = 0;
            let cnt = 0;
            let hasPartialAlpha = false;
            for (let k = 0; k < 4; k++) {
              const p = idxs[k] * 4;
              const a = d[p + 3];
              if (a < 30) continue;
              const elev = (d[p] * 256.0 + d[p + 1] + d[p + 2] / 256.0) - 32768.0;
              if (elev < -500.0) continue;
              if (a < 250) hasPartialAlpha = true;
              sum += elev;
              cnt++;
            }

            const oi = outRow + x;
            const op = oi * 4;
            if (cnt === 0) {
              if (heights) heights[oi] = NaN;
              od[op] = 0; od[op + 1] = 0; od[op + 2] = 0; od[op + 3] = 0;
              voidCount++;
            } else {
              const avg = sum / cnt;
              if (heights) heights[oi] = avg;
              const v = avg + 32768.0;
              const q = Math.round((v < 0 ? 0 : (v > 65535.996 ? 65535.996 : v)) * 256.0);
              od[op] = (q >> 16) & 255;
              od[op + 1] = (q >> 8) & 255;
              od[op + 2] = q & 255;
              od[op + 3] = 255;
              if (cnt < 4 || hasPartialAlpha) voidCount++;
              else validCount++;
            }
          }
        }

        if (validCount === 0) {
          return { payload: { empty: true }, transfer: [] };
        }

        const transfers = [];
        if (heights) transfers.push(heights.buffer);
        let outBmp = null;
        if (msg.needBitmap) {
          outCanvas.ctx.putImageData(outImg, 0, 0);
          outBmp = outCanvas.cv.transferToImageBitmap
            ? outCanvas.cv.transferToImageBitmap()
            : await createImageBitmap(outCanvas.cv);
          transfers.push(outBmp);
        }
        return {
          payload: {
            empty: false,
            width: 256,
            height: 256,
            hasVoids: voidCount > 0,
            heights: heights ? heights.buffer : null,
            bitmap: outBmp
          },
          transfer: transfers
        };
      }

      const outSize = rawSize;
      const totalPx = outSize * outSize;
      const heights = needHeights ? new Float32Array(totalPx) : null;
      let validCount = 0;
      let voidCount = 0;

      for (let i = 0, p = 0; i < totalPx; i++, p += 4) {
        const a = d[p + 3];
        if (a < 30) {
          if (heights) heights[i] = NaN;
          voidCount++;
          continue;
        }
        const elev = (d[p] * 256.0 + d[p + 1] + d[p + 2] / 256.0) - 32768.0;
        if (elev < -500.0) {
          if (heights) heights[i] = NaN;
          voidCount++;
          continue;
        }
        if (heights) heights[i] = elev;
        if (a < 250) voidCount++;
        else validCount++;
      }

      if (validCount === 0) {
        bmp.close();
        return { payload: { empty: true }, transfer: [] };
      }

      const transfers = [];
      if (heights) transfers.push(heights.buffer);
      let outBmp = null;

      if (msg.needBitmap) {
        if (w === outSize && h === outSize) {
          outBmp = bmp;
        } else {
          outBmp = cv.transferToImageBitmap ? cv.transferToImageBitmap() : await createImageBitmap(cv);
          bmp.close();
        }
        transfers.push(outBmp);
      } else {
        bmp.close();
      }

      return {
        payload: {
          empty: false,
          width: outSize,
          height: outSize,
          hasVoids: voidCount > 0,
          heights: heights ? heights.buffer : null,
          bitmap: outBmp
        },
        transfer: transfers
      };
    }

    async function handleWater(msg) {
      const bmp = await decodeBmp(msg.blob);
      const { ctx } = getCanvas(TILE);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(bmp, 0, 0, TILE, TILE);
      bmp.close();

      const d = ctx.getImageData(0, 0, TILE, TILE).data;
      const mask = new Uint8Array(TILE * TILE);
      let hasWater = false;
      for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
        const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3];
        if (a > 30 && ((r < 35 && g > 70 && g < 130 && b > 170) || (b > 180 && r < 55 && g < 140))) {
          mask[i] = 255;
          hasWater = true;
        }
      }
      return {
        payload: { mask: mask.buffer, hasWater },
        transfer: [mask.buffer]
      };
    }

    async function handleCanopyHeight(msg) {
      const Q = msg.q || 5;
      const bmp = await decodeBmp(msg.blob);
      const { ctx } = getCanvas(TILE);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(bmp, 0, 0, TILE, TILE);
      bmp.close();

      const d = ctx.getImageData(0, 0, TILE, TILE).data;
      const grid = new Uint8Array(TILE * TILE);
      for (let i = 0, p = 0; i < grid.length; i++, p += 4) {
        const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3];
        if (a < 35 || (r < 75 && g < 45 && b < 95) || (r < 20 && g < 20 && b < 20)) {
          grid[i] = 0;
        } else if (g > 80 && (g > r * 1.15 || (r === g && g === b))) {
          grid[i] = 14 * Q;
        } else if (Math.abs(r - g) < 8 && Math.abs(g - b) < 8) {
          const v = Math.round((r / 255) * 30 * Q);
          grid[i] = v < 0 ? 0 : (v > 250 ? 250 : v);
        } else {
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const hVal = Math.max(0, Math.min(45, (luma / 255) * 32));
          grid[i] = Math.round(hVal * Q);
        }
      }
      return {
        payload: { grid: grid.buffer },
        transfer: [grid.buffer]
      };
    }

    async function handleCanopySpecies(msg) {
      const bmp = await decodeBmp(msg.blob);
      const { ctx } = getCanvas(TILE);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(bmp, 0, 0, TILE, TILE);
      bmp.close();

      const d = ctx.getImageData(0, 0, TILE, TILE).data;
      const grid = new Uint8Array(TILE * TILE);
      for (let i = 0, p = 0; i < grid.length; i++, p += 4) {
        const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3];
        let code = 0;
        if (a >= 30 && !(r < 15 && g < 15 && b < 15) && b <= 70 && !(r > 195 && g > 195) &&
            g >= 35 && !(r > 130 && g < 110 && b < 45) && g >= r * 0.78 &&
            !(b >= 52 && r >= 145 && g >= 180)) {
          if (r >= 140 && r <= 175 && g >= 165 && g <= 195 && b >= 35 && b <= 58) code = 3;
          else if (r >= 105 && r <= 135 && g >= 115 && g <= 145 && Math.abs(r - g) <= 25 && b < 25) code = 3;
          else if (r >= 25 && r <= 55 && g >= 65 && g <= 115 && b < 25) code = 1;
          else if (r < 25 && g >= 45 && g < 92 && b < 25) code = 1;
          else if (r < 25 && g >= 92 && g <= 125 && b < 25) code = 2;
          else if (r < 35 && g >= 135 && g <= 185 && b < 30) code = 2;
          else if (r >= 60 && r <= 95 && g >= 100 && g <= 135 && b < 25) code = 2;
          else if (r >= 150 && r <= 185 && g >= 185 && g <= 220 && b < 25) code = 2;
          else if (g > r && g > b) {
            if (r >= 100 && Math.abs(r - g) <= 30) code = 3;
            else if (r < 55 && g < 95) code = 1;
            else code = 2;
          }
        }
        grid[i] = code;
      }
      return {
        payload: { grid: grid.buffer },
        transfer: [grid.buffer]
      };
    }

    self.onmessage = async (ev) => {
      const msg = ev.data;
      try {
        let out;
        if (msg.type === 'dem') out = await handleDem(msg);
        else if (msg.type === 'water') out = await handleWater(msg);
        else if (msg.type === 'canopyHeight') out = await handleCanopyHeight(msg);
        else if (msg.type === 'canopySpecies') out = await handleCanopySpecies(msg);
        else throw new Error('Unknown task: ' + msg.type);
        self.postMessage({ id: msg.id, ok: true, ...out.payload }, out.transfer);
      } catch (err) {
        self.postMessage({ id: msg.id, ok: false, error: err && err.message ? err.message : String(err) });
      }
    };
  `;

  let workers = null;
  let workerBroken = false;
  let rrIdx = 0;
  let taskIdSeq = 1;
  const pendingWorkerTasks = new Map();

  function initWorkers() {
    if (workers || workerBroken) return;
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
      workerBroken = true;
      return;
    }
    try {
      const blob = new Blob([WORKER_SRC], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const isMobile = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');
      const count = isMobile ? 1 : ((navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1);
      workers = [];
      for (let i = 0; i < count; i++) {
        const w = new Worker(url);
        w.onmessage = (ev) => {
          const d = ev.data;
          const req = pendingWorkerTasks.get(d.id);
          if (!req) return;
          pendingWorkerTasks.delete(d.id);
          if (d.ok) req.resolve(d);
          else req.reject(new Error(d.error || 'Worker error'));
        };
        w.onerror = () => {
          workerBroken = true;
          workers.forEach(wk => { try { wk.terminate(); } catch (e) {} });
          workers = null;
          for (const [id, req] of pendingWorkerTasks.entries()) {
            pendingWorkerTasks.delete(id);
            req.reject(new Error('Worker fallback'));
          }
        };
        workers.push(w);
      }
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      workerBroken = true;
      workers = null;
    }
  }

  const isMobileHub = /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');
  const MAX_WORKER_INFLIGHT = isMobileHub ? 2 : 4;
  let workerActive = 0;
  const workerQueue = [];

  function pumpWorkerQueue() {
    while (workerActive < MAX_WORKER_INFLIGHT && workerQueue.length > 0) {
      const task = workerQueue.pop(); // LIFO: свежие тайлы экрана декодируются первыми
      if (task.signal && task.signal.aborted) {
        task.reject(new DOMException('Aborted', 'AbortError'));
        continue;
      }
      initWorkers();
      if (workerBroken || !workers || !workers.length) {
        task.reject(new Error('NoWorker'));
        continue;
      }

      workerActive++;
      const id = taskIdSeq++;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        pendingWorkerTasks.delete(id);
        workerActive = Math.max(0, workerActive - 1);
        task.reject(new Error('Worker timeout'));
        pumpWorkerQueue();
      }, 15000);

      pendingWorkerTasks.set(id, {
        resolve: (val) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          workerActive = Math.max(0, workerActive - 1);
          task.resolve(val);
          pumpWorkerQueue();
        },
        reject: (err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          workerActive = Math.max(0, workerActive - 1);
          task.reject(err);
          pumpWorkerQueue();
        }
      });

      const w = workers[rrIdx++ % workers.length];
      w.postMessage({ id, type: task.type, ...task.payload });
    }
  }

  function runInWorker(type, payload, signal = null) {
    if (signal && signal.aborted) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }
    initWorkers();
    if (workerBroken || !workers || !workers.length) {
      return Promise.reject(new Error('NoWorker'));
    }
    return new Promise((resolve, reject) => {
      const entry = { type, payload, signal, resolve, reject };
      if (signal) {
        const onAbort = () => {
          const idx = workerQueue.indexOf(entry);
          if (idx !== -1) {
            workerQueue.splice(idx, 1);
            reject(new DOMException('Aborted', 'AbortError'));
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }
      workerQueue.push(entry);
      pumpWorkerQueue();
    });
  }

  // =========================================================================
  // MAIN-THREAD FALLBACK ДЕКОДЕРЫ (на случай старых WebView без OffscreenCanvas)
  // =========================================================================
  let fbCv = null, fbCtx = null;
  function getFbCanvas(size) {
    if (!fbCv) {
      fbCv = document.createElement('canvas');
      fbCv.width = size; fbCv.height = size;
      fbCtx = fbCv.getContext('2d', { willReadFrequently: true });
    } else if (fbCv.width !== size || fbCv.height !== size) {
      fbCv.width = size; fbCv.height = size;
    }
    return { cv: fbCv, ctx: fbCtx };
  }

  async function decodeBmpMain(blob) {
    if ('createImageBitmap' in window) {
      try {
        return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      } catch (e) {}
    }
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const u = URL.createObjectURL(blob);
      img.onload = () => { URL.revokeObjectURL(u); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(u); reject(new Error('Decode error')); };
      img.src = u;
    });
  }

  async function decodeDemMain(blob, needBitmap, needHeights = true) {
    const bmp = await decodeBmpMain(blob);
    const w = bmp.naturalWidth || bmp.width;
    const h = bmp.naturalHeight || bmp.height;
    if (!w || !h) {
      if (bmp.close) bmp.close();
      throw new Error('Empty dimensions');
    }
    const outSize = (w === h && (w === 256 || w === 512)) ? w : (w >= 512 ? 512 : 256);
    const { ctx } = getFbCanvas(outSize);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, outSize, outSize);
    ctx.drawImage(bmp, 0, 0, outSize, outSize);

    const d = ctx.getImageData(0, 0, outSize, outSize).data;
    const totalPx = outSize * outSize;
    const heights = needHeights ? new Float32Array(totalPx) : null;
    let validCount = 0, voidCount = 0;
    for (let i = 0, p = 0; i < totalPx; i++, p += 4) {
      const a = d[p + 3];
      if (a < 30) { if (heights) heights[i] = NaN; voidCount++; continue; }
      const elev = (d[p] * 256.0 + d[p + 1] + d[p + 2] / 256.0) - 32768.0;
      if (elev < -500.0) { if (heights) heights[i] = NaN; voidCount++; continue; }
      if (heights) heights[i] = elev;
      if (a < 250) voidCount++; else validCount++;
    }
    if (validCount === 0) {
      if (bmp.close) bmp.close();
      return { empty: true };
    }
    let outBmp = null;
    if (needBitmap) {
      if (w === outSize && h === outSize) {
        outBmp = bmp;
      } else {
        const cv = document.createElement('canvas');
        cv.width = outSize; cv.height = outSize;
        const c2 = cv.getContext('2d');
        c2.imageSmoothingEnabled = false;
        c2.drawImage(bmp, 0, 0, outSize, outSize);
        if (bmp.close) bmp.close();
        outBmp = cv;
      }
    } else if (bmp.close) {
      bmp.close();
    }
    return { empty: false, width: outSize, height: outSize, hasVoids: voidCount > 0, heights, bitmap: outBmp };
  }

  // =========================================================================
  // ЕДИНЫЙ LRU-КЭШ DEM (Float32Array) И ВОДНЫХ МАСОК (Uint8Array)
  // =========================================================================
  const demStore = new Map();   // key: `${src}:${z}:${x}:${y}` -> { S, h: Float32Array | null, state: 'ok'|'sea', bytes }
  const demInFlight = new Map();
  let demBytes = 0;

  const waterStore = new Map(); // key: `${z}:${x}:${y}` -> Uint8Array(65536) (с флагами _hasWater / _isEmpty404)

  let lastDemHeightsAccessAt = 0;

  function touchHeightsUsage() {
    lastDemHeightsAccessAt = Date.now();
  }

  function isDemStoreNeeded() {
    return !!(
      (WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()) ||
      (WM.audibility && WM.audibility.isActive && WM.audibility.isActive()) ||
      (lastDemHeightsAccessAt > 0 && (Date.now() - lastDemHeightsAccessAt) < 180000)
    );
  }

  function demKey(src, z, x, y) {
    const n = 1 << z;
    const wx = ((x % n) + n) % n;
    return `${src || 'fabdem'}:${z}:${wx}:${y}`;
  }

  function getDemTile(src, z, x, y) {
    const n = 1 << z;
    if (y < 0 || y >= n) return null;
    const k = demKey(src, z, x, y);
    const hit = demStore.get(k);
    if (!hit) return null;
    demStore.delete(k);
    demStore.set(k, hit);
    return hit;
  }

  
  function putDemTile(src, z, x, y, entry) {
    if (!entry || (entry.state !== 'ok' && entry.state !== 'sea')) return;
    const k = demKey(src, z, x, y);
    const prev = demStore.get(k);
    if (prev) {
      demBytes -= prev.bytes || 0;
      demStore.delete(k);
    }
    const bytes = entry.h ? entry.h.byteLength : 64;
    const rec = {
      z,
      x: ((x % (1 << z)) + (1 << z)) % (1 << z),
      y,
      S: entry.S || 256,
      h: entry.h || null,
      state: entry.state,
      bytes
    };
    demStore.set(k, rec);
    demBytes += bytes;

    while (demBytes > DEFAULT_MAX_DEM_BYTES && demStore.size > 1) {
      const oldK = demStore.keys().next().value;
      const old = demStore.get(oldK);
      demBytes = Math.max(0, demBytes - (old.bytes || 0));
      demStore.delete(oldK);
    }
  }

  function getWaterMask(z, x, y) {
    const n = 1 << z;
    const wx = ((x % n) + n) % n;
    const k = `${z}:${wx}:${y}`;
    const m = waterStore.get(k);
    if (!m) return null;
    waterStore.delete(k);
    waterStore.set(k, m);
    return m;
  }

  function deleteWaterMask(z, x, y) {
    const n = 1 << z;
    const wx = ((x % n) + n) % n;
    waterStore.delete(`${z}:${wx}:${y}`);
  }

  function putWaterMask(z, x, y, mask) {
    if (!mask) return;
    const n = 1 << z;
    const wx = ((x % n) + n) % n;
    const k = `${z}:${wx}:${y}`;
    if (waterStore.has(k)) waterStore.delete(k);
    waterStore.set(k, mask);
    while (waterStore.size > MAX_WATER_ENTRIES) {
      waterStore.delete(waterStore.keys().next().value);
    }
  }

  async function decodeDemBlob(blob, opts = {}) {
    const needBitmap = opts.needBitmap !== false;
    const needHeights = opts.needHeights !== false;
    const targetSize = opts.targetSize || 0;
    const signal = opts.signal || null;
    try {
      const res = await runInWorker('dem', { blob, needBitmap, needHeights, targetSize }, signal);
      if (res.empty) return { empty: true };
      return {
        empty: false,
        width: res.width,
        height: res.height,
        hasVoids: !!res.hasVoids,
        heights: res.heights ? new Float32Array(res.heights) : null,
        bitmap: res.bitmap || null
      };
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      return await decodeDemMain(blob, needBitmap, needHeights);
    }
  }

  async function decodeWaterMaskBlob(blob, opts = {}) {
    const signal = opts.signal || null;
    try {
      const res = await runInWorker('water', { blob }, signal);
      const mask = new Uint8Array(res.mask);
      mask._hasWater = !!res.hasWater;
      return mask;
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      const bmp = await decodeBmpMain(blob);
      const { ctx } = getFbCanvas(TILE);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, TILE, TILE);
      ctx.drawImage(bmp, 0, 0, TILE, TILE);
      if (bmp.close) bmp.close();
      const d = ctx.getImageData(0, 0, TILE, TILE).data;
      const mask = new Uint8Array(TILE * TILE);
      let hasWater = false;
      for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
        const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3];
        if (a > 30 && ((r < 35 && g > 70 && g < 130 && b > 170) || (b > 180 && r < 55 && g < 140))) {
          mask[i] = 255;
          hasWater = true;
        }
      }
      mask._hasWater = hasWater;
      return mask;
    }
  }

  async function decodeCanopyHeightBlob(blob, q = 5, signal = null) {
    try {
      const res = await runInWorker('canopyHeight', { blob, q }, signal);
      return new Uint8Array(res.grid);
    } catch (e) {
      return null; // canopy.js сделает main-thread фоллбэк
    }
  }

  async function decodeCanopySpeciesBlob(blob, signal = null) {
    try {
      const res = await runInWorker('canopySpecies', { blob }, signal);
      return new Uint8Array(res.grid);
    } catch (e) {
      return null;
    }
  }

 

  // Единый асинхронный запрос DEM-тайла (используется viewshed / audibility / elevation)
  async function ensureDemTile(src, z, x, y, opts = {}) {
    touchHeightsUsage();
    const extSignal = opts && opts.signal ? opts.signal : null;
    if (extSignal && extSignal.aborted) return null;

    const n = 1 << z;
    if (y < 0 || y >= n) return null;
    const wx = ((x % n) + n) % n;
    const resolvedSrc = src || (WM.demRelief && WM.demRelief.getConfig ? WM.demRelief.getConfig().demSource : 'fabdem') || 'fabdem';

    const existing = getDemTile(resolvedSrc, z, wx, y);
    if (existing) return existing;

    const k = demKey(resolvedSrc, z, wx, y);
    let p = demInFlight.get(k);

    if (!p) {
      p = (async () => {
        if (WM.demRelief && typeof WM.demRelief.loadDemTileWithFallback === 'function') {
          try {
            const img = await WM.demRelief.loadDemTileWithFallback({ z, x: wx, y }, true, resolvedSrc);
            const after = getDemTile(resolvedSrc, z, wx, y);
            if (after) return after;

            if (img) {
              if (img._isEmptyFallback) {
                if (!img._degraded) {
                  const seaRec = { S: 256, h: null, state: 'sea' };
                  putDemTile(resolvedSrc, z, wx, y, seaRec);
                  return seaRec;
                }
                return null;
              }
              const S = img.naturalWidth || img.width || 256;
              let heights = img._heights || null;
              if (!heights) {
                try {
                  const { ctx } = getFbCanvas(S);
                  ctx.imageSmoothingEnabled = false;
                  ctx.clearRect(0, 0, S, S);
                  ctx.drawImage(img, 0, 0, S, S);
                  const d = ctx.getImageData(0, 0, S, S).data;
                  heights = new Float32Array(S * S);
                  for (let i = 0, q = 0; i < heights.length; i++, q += 4) {
                    if (d[q + 3] < 30) { heights[i] = NaN; continue; }
                    const elev = (d[q] * 256.0 + d[q + 1] + d[q + 2] / 256.0) - 32768.0;
                    heights[i] = elev < -500.0 ? NaN : elev;
                  }
                } catch (e) {
                  heights = null;
                }
              }
              if (heights) {
                const rec = { S, h: heights, state: 'ok', degraded: !!img._degraded };
                if (!img._degraded) putDemTile(resolvedSrc, z, wx, y, rec);
                return rec;
              }
            }
          } catch (e) {}
        }
        return null;
      })();

      demInFlight.set(k, p);
      p.finally(() => {
        if (demInFlight.get(k) === p) demInFlight.delete(k);
      });
    }

    if (!extSignal) return await p;
    return await new Promise((resolve) => {
      if (extSignal.aborted) return resolve(null);
      let settled = false;
      const onAbort = () => {
        if (!settled) { settled = true; resolve(null); }
      };
      extSignal.addEventListener('abort', onAbort, { once: true });
      p.then(
        (res) => {
          extSignal.removeEventListener('abort', onAbort);
          if (!settled) { settled = true; resolve(res); }
        },
        () => {
          extSignal.removeEventListener('abort', onAbort);
          if (!settled) { settled = true; resolve(null); }
        }
      );
    });
  }

  function clearDem(src = null) {
    if (!src) {
      demStore.clear();
      demBytes = 0;
      return;
    }
    const prefix = `${src}:`;
    for (const [k, v] of demStore.entries()) {
      if (k.startsWith(prefix)) {
        demBytes = Math.max(0, demBytes - (v.bytes || 0));
        demStore.delete(k);
      }
    }
  }

  function trimMemory(aggressive = false) {
    if (!isDemStoreNeeded()) {
      clearDem();
    } else {
      const targetBytes = aggressive ? 12 * 1024 * 1024 : 24 * 1024 * 1024;
      while (demBytes > targetBytes && demStore.size > 0) {
        const oldK = demStore.keys().next().value;
        const old = demStore.get(oldK);
        demBytes = Math.max(0, demBytes - (old.bytes || 0));
        demStore.delete(oldK);
      }
    }
    const targetWater = aggressive ? 16 : 32;
    while (waterStore.size > targetWater) {
      waterStore.delete(waterStore.keys().next().value);
    }
    if (aggressive && fbCv) {
      fbCv.width = 0;
      fbCv.height = 0;
      fbCv = null;
      fbCtx = null;
    }
  }

  WM.tileHub = {
    decodeDemBlob,
    decodeWaterMaskBlob,
    decodeCanopyHeightBlob,
    decodeCanopySpeciesBlob,
    touchHeightsUsage,
    isDemHeightsActive: isDemStoreNeeded,
    getDemTile,
    putDemTile,
    deleteWaterMask,
    ensureDemTile,
    getWaterMask,
    putWaterMask,
    clearDem,
    clearWater: () => waterStore.clear(),
    trimMemory,
    getStats: () => ({
      workerActive: !workerBroken,
      workerCount: workers ? workers.length : 0,
      demTiles: demStore.size,
      demMb: +(demBytes / 1048576).toFixed(2),
      waterTiles: waterStore.size
    })
  };
})();