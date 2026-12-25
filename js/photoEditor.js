// js/photoEditor.js — Выбор источника фото (камера / устройство) и сенсорный редактор фото
(function () {
  const WM = window.WM = window.WM || {};

  const MAX_WORKING_SIDE = 2560;
  const DEFAULT_MAX_BYTES = 1900000;
  const DRAW_COLORS = ['#ef4444', '#facc15', '#10b981', '#38bdf8', '#ffffff', '#0f172a'];
  const DRAW_SIZES = [
    { id: 's', label: 'S', factor: 0.0045 },
    { id: 'm', label: 'M', factor: 0.009 },
    { id: 'l', label: 'L', factor: 0.017 }
  ];

  const $ = id => document.getElementById(id);

  let sourceChooserState = null;
  let editorSession = null;
  let webcamStream = null;

  const testCtx = document.createElement('canvas').getContext('2d');
  const SUPPORTS_CTX_FILTER = !!(testCtx && 'filter' in testCtx);

  function showToast(text, dur = 2200) {
    if (WM.ui && WM.ui.showToast) WM.ui.showToast(text, dur);
  }

  function isMobileDevice() {
    return !!(
      window.Capacitor ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
      (('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth < 1024)
    );
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 КБ';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' КБ';
    return (bytes / (1024 * 1024)).toFixed(2) + ' МБ';
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось открыть изображение'));
      };
      img.src = url;
    });
  }

  async function decodeWorkingCanvas(fileOrBlob) {
    let bitmap = null;
    let srcW = 0;
    let srcH = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(fileOrBlob);
        srcW = bitmap.width;
        srcH = bitmap.height;
      } catch (e) {
        bitmap = null;
      }
    }

    let imgEl = null;
    if (!bitmap) {
      imgEl = await loadImageFromBlob(fileOrBlob);
      srcW = imgEl.naturalWidth || imgEl.width;
      srcH = imgEl.naturalHeight || imgEl.height;
    }

    if (!srcW || !srcH) {
      if (bitmap && bitmap.close) bitmap.close();
      throw new Error('Изображение имеет нулевой размер');
    }

    let w = srcW;
    let h = srcH;
    if (Math.max(w, h) > MAX_WORKING_SIDE) {
      const k = MAX_WORKING_SIDE / Math.max(w, h);
      w = Math.max(1, Math.round(w * k));
      h = Math.max(1, Math.round(h * k));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap || imgEl, 0, 0, w, h);

    if (bitmap && bitmap.close) bitmap.close();
    return { canvas, origW: srcW, origH: srcH };
  }

  function applyColorPixelsFallback(ctx, w, h, bright, contrast, sat) {
    if (bright === 0 && contrast === 0 && sat === 0) return;
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const bFactor = 1 + bright / 100;
    const cVal = contrast * 2.55;
    const cFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
    const sFactor = 1 + sat / 100;

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] * bFactor;
      let g = d[i + 1] * bFactor;
      let b = d[i + 2] * bFactor;

      if (contrast !== 0) {
        r = cFactor * (r - 128) + 128;
        g = cFactor * (g - 128) + 128;
        b = cFactor * (b - 128) + 128;
      }

      if (sat !== 0) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = lum + (r - lum) * sFactor;
        g = lum + (g - lum) * sFactor;
        b = lum + (b - lum) * sFactor;
      }

      d[i] = r < 0 ? 0 : (r > 255 ? 255 : r);
      d[i + 1] = g < 0 ? 0 : (g > 255 ? 255 : g);
      d[i + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function renderOrientedToCanvas(targetCanvas, srcCanvas, state) {
    const rot = ((state.rotation % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const baseW = swap ? srcCanvas.height : srcCanvas.width;
    const baseH = swap ? srcCanvas.width : srcCanvas.height;

    const maxDim = state.previewMaxDim || Math.max(baseW, baseH);
    const scale = Math.max(baseW, baseH) > maxDim ? (maxDim / Math.max(baseW, baseH)) : 1;
    const w = Math.max(1, Math.round(baseW * scale));
    const h = Math.max(1, Math.round(baseH * scale));

    targetCanvas.width = w;
    targetCanvas.height = h;
    const ctx = targetCanvas.getContext('2d');
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const b = 100 + state.brightness;
    const c = 100 + state.contrast;
    const s = 100 + state.saturation;
    const hasFilter = state.brightness !== 0 || state.contrast !== 0 || state.saturation !== 0;

    if (SUPPORTS_CTX_FILTER && hasFilter) {
      ctx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
    }

    ctx.translate(w * 0.5, h * 0.5);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);

    const drawSrcW = swap ? h : w;
    const drawSrcH = swap ? w : h;
    ctx.drawImage(srcCanvas, -drawSrcW * 0.5, -drawSrcH * 0.5, drawSrcW, drawSrcH);
    ctx.restore();

    if (!SUPPORTS_CTX_FILTER && hasFilter) {
      applyColorPixelsFallback(ctx, w, h, state.brightness, state.contrast, state.saturation);
    }

    return { w, h };
  }

  function applyBlurRectOnCanvas(ctx, srcLayerCanvas, x, y, w, h) {
    if (w < 3 || h < 3) return;
    const blockSize = Math.max(8, Math.round(Math.min(w, h) * 0.14));
    const tw = Math.max(2, Math.round(w / blockSize));
    const th = Math.max(2, Math.round(h / blockSize));
    const tmp = document.createElement('canvas');
    tmp.width = tw;
    tmp.height = th;
    const tCtx = tmp.getContext('2d');
    tCtx.imageSmoothingEnabled = true;
    tCtx.drawImage(srcLayerCanvas, x, y, w, h, 0, 0, tw, th);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, tw, th, x, y, w, h);
    ctx.restore();
    tmp.width = 0;
    tmp.height = 0;
  }

  function drawVectorAnnotation(ctx, ann, ox, oy, ow, oh) {
    const refDim = Math.max(ow, oh);
    const lw = Math.max(2, (ann.sizeFactor || 0.009) * refDim);
    ctx.save();
    ctx.strokeStyle = ann.color || '#ef4444';
    ctx.fillStyle = ann.color || '#ef4444';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (ann.type === 'pen' && Array.isArray(ann.pts) && ann.pts.length) {
      ctx.beginPath();
      const p0 = ann.pts[0];
      ctx.moveTo(ox + p0.x * ow, oy + p0.y * oh);
      if (ann.pts.length === 1) {
        ctx.arc(ox + p0.x * ow, oy + p0.y * oh, lw * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        for (let i = 1; i < ann.pts.length; i++) {
          ctx.lineTo(ox + ann.pts[i].x * ow, oy + ann.pts[i].y * oh);
        }
        ctx.stroke();
      }
    } else if (ann.type === 'arrow') {
      const x1 = ox + ann.x1 * ow;
      const y1 = oy + ann.y1 * oh;
      const x2 = ox + ann.x2 * ow;
      const y2 = oy + ann.y2 * oh;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(12, lw * 3.4);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(ang - Math.PI / 6), y2 - headLen * Math.sin(ang - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(ang + Math.PI / 6), y2 - headLen * Math.sin(ang + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    } else if (ann.type === 'rect') {
      const rx = ox + Math.min(ann.x1, ann.x2) * ow;
      const ry = oy + Math.min(ann.y1, ann.y2) * oh;
      const rw = Math.abs(ann.x2 - ann.x1) * ow;
      const rh = Math.abs(ann.y2 - ann.y1) * oh;
      ctx.strokeRect(rx, ry, rw, rh);
    }

    ctx.restore();
  }

  function ensureDOM() {
    if (!$('modal-photo-source')) {
      const srcModal = document.createElement('div');
      srcModal.id = 'modal-photo-source';
      srcModal.className = 'modal-overlay pe-source-overlay';
      srcModal.innerHTML = `
        <div class="modal-box pe-source-box">
          <div class="modal-header">
            <h3 id="pe-source-title">📷 Добавить фото</h3>
            <button type="button" class="modal-close-x" id="pe-source-x">✕</button>
          </div>
          <div class="pe-source-grid">
            <button type="button" id="pe-btn-src-camera" class="pe-source-card">
              <span class="pe-source-icon">📸</span>
              <span class="pe-source-text">
                <b>Снять на камеру</b>
                <small>Сделать новый снимок сейчас</small>
              </span>
              <span class="pe-source-arrow">›</span>
            </button>
            <button type="button" id="pe-btn-src-gallery" class="pe-source-card">
              <span class="pe-source-icon">🖼️</span>
              <span class="pe-source-text">
                <b>Выбрать с устройства</b>
                <small>Из галереи или файлового менеджера</small>
              </span>
              <span class="pe-source-arrow">›</span>
            </button>
          </div>
          <label class="toggle-item pe-source-edit-toggle">
            <div>
              <span style="font-weight:700; font-size:12.5px; display:block;">✏️ Открыть редактор фото</span>
              <small class="hint-text" style="margin:0;">Обрезка, поворот, цвет, стрелки и размытие номеров/лиц</small>
            </div>
            <input type="checkbox" id="pe-chk-open-editor" checked>
            <span class="toggle-switch"></span>
          </label>
          <input type="file" id="pe-input-camera" accept="image/*" capture="environment" style="display:none;">
          <input type="file" id="pe-input-gallery" accept="image/*" multiple style="display:none;">
        </div>
      `;
      document.body.appendChild(srcModal);
    }

    if (!$('modal-photo-webcam')) {
      const camModal = document.createElement('div');
      camModal.id = 'modal-photo-webcam';
      camModal.className = 'modal-overlay pe-webcam-overlay';
      camModal.innerHTML = `
        <div class="modal-box pe-webcam-box">
          <div class="modal-header">
            <h3>📸 Камера</h3>
            <button type="button" class="modal-close-x" id="pe-webcam-x">✕</button>
          </div>
          <div class="pe-webcam-view">
            <video id="pe-webcam-video" autoplay playsinline muted></video>
          </div>
          <div class="modal-actions" style="justify-content:space-between; margin-top:10px;">
            <button type="button" id="pe-webcam-fallback" class="btn btn-secondary">📁 Из файла</button>
            <div style="display:flex; gap:8px;">
              <button type="button" id="pe-webcam-cancel" class="btn btn-secondary">Отмена</button>
              <button type="button" id="pe-webcam-snap" class="btn btn-primary">📸 Снять</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(camModal);
    }

    if (!$('modal-photo-editor')) {
      const edModal = document.createElement('div');
      edModal.id = 'modal-photo-editor';
      edModal.className = 'pe-editor-overlay';
      edModal.hidden = true;
      edModal.innerHTML = `
        <div class="pe-topbar">
          <button type="button" id="pe-btn-cancel" class="pe-top-btn">✕ Отмена</button>
          <div class="pe-top-center">
            <b id="pe-top-title">Редактор фото</b>
            <small id="pe-top-sub">1920 × 1080</small>
          </div>
          <div class="pe-top-right">
            <button type="button" id="pe-btn-skip" class="pe-top-btn pe-skip-btn" title="Использовать оригинал без правок" hidden>Пропустить</button>
            <button type="button" id="pe-btn-done" class="pe-top-btn pe-done-btn">✓ Готово</button>
          </div>
        </div>

        <div class="pe-viewport" id="pe-viewport">
          <canvas id="pe-canvas" class="pe-canvas"></canvas>
          <div id="pe-busy" class="pe-busy" hidden>⏳ Обработка фото…</div>
        </div>

        <div class="pe-bottom-dock">
          <div class="pe-tool-panel" id="pe-panel-crop">
            <div class="pe-row-scroll">
              <button type="button" id="pe-rot-left" class="pe-act-btn">↺ −90°</button>
              <button type="button" id="pe-rot-right" class="pe-act-btn">↻ +90°</button>
              <button type="button" id="pe-flip-h" class="pe-act-btn">⇄ Зерк. Г</button>
              <button type="button" id="pe-flip-v" class="pe-act-btn">⇅ Зерк. В</button>
              <button type="button" id="pe-crop-reset" class="pe-act-btn">↺ Сброс</button>
            </div>
            <div class="pe-row-scroll pe-aspect-row" id="pe-aspect-row">
              <button type="button" class="pe-chip active" data-aspect="0">Свободно</button>
              <button type="button" class="pe-chip" data-aspect="1">1:1</button>
              <button type="button" class="pe-chip" data-aspect="1.3333">4:3</button>
              <button type="button" class="pe-chip" data-aspect="0.75">3:4</button>
              <button type="button" class="pe-chip" data-aspect="1.7778">16:9</button>
            </div>
          </div>

          <div class="pe-tool-panel" id="pe-panel-color" hidden>
            <div class="pe-color-sliders">
              <div class="pe-slider-item">
                <span>☀️ Яркость <b id="pe-val-bright">0</b></span>
                <input type="range" id="pe-rng-bright" min="-50" max="50" step="1" value="0" class="styled-range">
              </div>
              <div class="pe-slider-item">
                <span>🌗 Контраст <b id="pe-val-contrast">0</b></span>
                <input type="range" id="pe-rng-contrast" min="-50" max="50" step="1" value="0" class="styled-range">
              </div>
              <div class="pe-slider-item">
                <span>🌈 Насыщ. <b id="pe-val-sat">0</b></span>
                <input type="range" id="pe-rng-sat" min="-100" max="100" step="2" value="0" class="styled-range">
              </div>
            </div>
            <div class="pe-row-scroll" style="margin-top:6px;">
              <button type="button" id="pe-color-auto" class="pe-act-btn">🪄 Авто</button>
              <button type="button" id="pe-color-bw" class="pe-act-btn">⬛ Ч/Б</button>
              <button type="button" id="pe-color-reset" class="pe-act-btn">↺ Сбросить цвет</button>
            </div>
          </div>

          <div class="pe-tool-panel" id="pe-panel-draw" hidden>
            <div class="pe-row-scroll">
              <button type="button" class="pe-chip active" data-brush="pen">✏️ Кисть</button>
              <button type="button" class="pe-chip" data-brush="arrow">➡️ Стрелка</button>
              <button type="button" class="pe-chip" data-brush="rect">⬜ Рамка</button>
              <button type="button" class="pe-chip" data-brush="blur">▦ Размытие</button>
              <button type="button" id="pe-draw-undo" class="pe-act-btn" style="margin-left:auto;">↩</button>
              <button type="button" id="pe-draw-clear" class="pe-act-btn">🗑️</button>
            </div>
            <div class="pe-draw-opts-row">
              <div class="pe-draw-colors" id="pe-draw-colors"></div>
              <div class="pe-draw-sizes" id="pe-draw-sizes"></div>
            </div>
          </div>

          <div class="pe-tool-panel" id="pe-panel-size" hidden>
            <div class="pe-row-scroll" id="pe-maxside-row">
              <button type="button" class="pe-chip active" data-maxside="2048">2048 px (Макс)</button>
              <button type="button" class="pe-chip" data-maxside="1600">1600 px (Оптим.)</button>
              <button type="button" class="pe-chip" data-maxside="1280">1280 px (Быстро)</button>
            </div>
            <div id="pe-size-info" class="pe-size-info">JPEG ≤ 1.9 МБ · EXIF-метаданные удаляются</div>
          </div>

          <div class="pe-tabs" id="pe-tabs">
            <button type="button" class="pe-tab active" data-tab="crop">✂️ Кадр</button>
            <button type="button" class="pe-tab" data-tab="color">🎨 Цвет</button>
            <button type="button" class="pe-tab" data-tab="draw">✏️ Правки</button>
            <button type="button" class="pe-tab" data-tab="size">⚙️ Размер</button>
          </div>
        </div>
      `;
      document.body.appendChild(edModal);
    }
  }

  function stopWebcam() {
    if (webcamStream) {
      try { webcamStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      webcamStream = null;
    }
    const vid = $('pe-webcam-video');
    if (vid) vid.srcObject = null;
    const camModal = $('modal-photo-webcam');
    if (camModal) camModal.classList.remove('open');
  }

  async function openDesktopWebcam(onFilePicked) {
    const camModal = $('modal-photo-webcam');
    const vid = $('pe-webcam-video');
    if (!camModal || !vid || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return false;
    }
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false
      });
      vid.srcObject = webcamStream;
      camModal.classList.add('open');

      $('pe-webcam-x').onclick = stopWebcam;
      $('pe-webcam-cancel').onclick = stopWebcam;
      $('pe-webcam-fallback').onclick = () => {
        stopWebcam();
        $('pe-input-camera')?.click();
      };
      $('pe-webcam-snap').onclick = () => {
        const w = vid.videoWidth || 1280;
        const h = vid.videoHeight || 720;
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        cv.getContext('2d').drawImage(vid, 0, 0, w, h);
        cv.toBlob((blob) => {
          stopWebcam();
          if (blob) {
            const f = new File([blob], `camera_${Date.now()}.jpg`, { type: 'image/jpeg' });
            onFilePicked([f]);
          }
        }, 'image/jpeg', 0.94);
      };
      return true;
    } catch (e) {
      stopWebcam();
      return false;
    }
  }

  function closeSourceChooser(syncHistory = true) {
    const modal = $('modal-photo-source');
    const wasOpen = !!(modal && modal.classList.contains('open'));
    if (modal) modal.classList.remove('open');
    sourceChooserState = null;
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('photoSource');
    }
  }

  function closeEditor(syncHistory = true) {
    const edModal = $('modal-photo-editor');
    const wasOpen = !!(edModal && !edModal.hidden);
    if (edModal) edModal.hidden = true;
    if (editorSession) {
      if (editorSession.srcCanvas) {
        editorSession.srcCanvas.width = 0;
        editorSession.srcCanvas.height = 0;
      }
      if (editorSession.adjCanvas) {
        editorSession.adjCanvas.width = 0;
        editorSession.adjCanvas.height = 0;
      }
      editorSession = null;
    }
    if (syncHistory && wasOpen && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('photoEditor');
    }
  }

  function bindGlobalEditorEvents() {
    const srcModal = $('modal-photo-source');
    if (srcModal && !srcModal._peBound) {
      srcModal._peBound = true;
      $('pe-source-x').onclick = () => closeSourceChooser(true);
      srcModal.addEventListener('click', (e) => {
        if (e.target === srcModal) closeSourceChooser(true);
      });

      const handleChosenFiles = async (files) => {
        if (!files || !files.length || !sourceChooserState) return;
        const opts = sourceChooserState;
        const openEditor = $('pe-chk-open-editor') ? $('pe-chk-open-editor').checked : true;
        closeSourceChooser(true);

        if (!openEditor) {
          if (typeof opts.onConfirm === 'function') await opts.onConfirm(files);
          return;
        }
        await editQueue(files, opts);
      };

      $('pe-input-camera').onchange = (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleChosenFiles(files);
      };
      $('pe-input-gallery').onchange = (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        handleChosenFiles(files);
      };

      $('pe-btn-src-camera').onclick = async () => {
        if (!isMobileDevice() && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const opened = await openDesktopWebcam(handleChosenFiles);
          if (opened) return;
        }
        const camInp = $('pe-input-camera');
        if (camInp) {
          camInp.value = '';
          camInp.click();
        }
      };

      $('pe-btn-src-gallery').onclick = () => {
        const galInp = $('pe-input-gallery');
        if (galInp) {
          galInp.value = '';
          galInp.multiple = sourceChooserState ? sourceChooserState.multiple !== false : true;
          galInp.click();
        }
      };
    }

    const edModal = $('modal-photo-editor');
    if (!edModal || edModal._peBound) return;
    edModal._peBound = true;

    const getOrientedDims = () => {
      if (!editorSession) return { w: 1, h: 1 };
      const rot = ((editorSession.rotation % 360) + 360) % 360;
      const swap = rot === 90 || rot === 270;
      return {
        w: swap ? editorSession.srcCanvas.height : editorSession.srcCanvas.width,
        h: swap ? editorSession.srcCanvas.width : editorSession.srcCanvas.height
      };
    };

    const updateAdjustedCanvas = () => {
      if (!editorSession) return;
      renderOrientedToCanvas(editorSession.adjCanvas, editorSession.srcCanvas, {
        rotation: editorSession.rotation,
        flipH: editorSession.flipH,
        flipV: editorSession.flipV,
        brightness: editorSession.brightness,
        contrast: editorSession.contrast,
        saturation: editorSession.saturation,
        previewMaxDim: 1100
      });
    };

    const fitCropToAspect = (aspect) => {
      if (!editorSession || !aspect) return;
      const { w: imgW, h: imgH } = getOrientedDims();
      const c = editorSession.crop;
      let pw = c.w * imgW;
      let ph = c.h * imgH;
      const cx = (c.x + c.w * 0.5) * imgW;
      const cy = (c.y + c.h * 0.5) * imgH;

      if (pw / ph > aspect) pw = ph * aspect;
      else ph = pw / aspect;

      if (pw > imgW) { pw = imgW; ph = pw / aspect; }
      if (ph > imgH) { ph = imgH; pw = ph * aspect; }

      const nw = pw / imgW;
      const nh = ph / imgH;
      c.x = clamp((cx - pw * 0.5) / imgW, 0, 1 - nw);
      c.y = clamp((cy - ph * 0.5) / imgH, 0, 1 - nh);
      c.w = nw;
      c.h = nh;
    };

    const updateTopInfo = () => {
      if (!editorSession) return;
      const { w: imgW, h: imgH } = getOrientedDims();
      let cw = Math.max(1, Math.round(editorSession.crop.w * imgW));
      let ch = Math.max(1, Math.round(editorSession.crop.h * imgH));
      if (Math.max(cw, ch) > editorSession.maxSide) {
        const k = editorSession.maxSide / Math.max(cw, ch);
        cw = Math.max(1, Math.round(cw * k));
        ch = Math.max(1, Math.round(ch * k));
      }
      if ($('pe-top-sub')) $('pe-top-sub').textContent = `${cw} × ${ch} px`;
      if ($('pe-size-info')) {
        $('pe-size-info').textContent = `Исходник: ${editorSession.origW}×${editorSession.origH} → Сохранение: ${cw}×${ch} px (JPEG ≤ ${formatBytes(editorSession.maxBytes)}, без EXIF)`;
      }
    };

    const getCanvasLayout = () => {
      const vp = $('pe-viewport');
      const rect = vp.getBoundingClientRect();
      const vpW = Math.max(100, rect.width);
      const vpH = Math.max(100, rect.height);
      const pad = vpW < 450 ? 18 : 24;
      const adj = editorSession.adjCanvas;
      const scale = Math.min((vpW - pad * 2) / adj.width, (vpH - pad * 2) / adj.height);
      const drawW = adj.width * scale;
      const drawH = adj.height * scale;
      const drawX = (vpW - drawW) * 0.5;
      const drawY = (vpH - drawH) * 0.5;
      return { vpW, vpH, drawX, drawY, drawW, drawH };
    };

    const renderPreview = () => {
      if (!editorSession) return;
      const canvas = $('pe-canvas');
      if (!canvas) return;

      const layout = getCanvasLayout();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(layout.vpW * dpr);
      const targetH = Math.round(layout.vpH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      canvas.style.width = layout.vpW + 'px';
      canvas.style.height = layout.vpH + 'px';

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, layout.vpW, layout.vpH);

      const { drawX, drawY, drawW, drawH } = layout;
      ctx.drawImage(editorSession.adjCanvas, drawX, drawY, drawW, drawH);

      // Размытия (мозаика)
      const anns = editorSession.annotations;
      for (let i = 0; i < anns.length; i++) {
        const a = anns[i];
        if (a.type === 'blur') {
          const rx = drawX + Math.min(a.x1, a.x2) * drawW;
          const ry = drawY + Math.min(a.y1, a.y2) * drawH;
          const rw = Math.abs(a.x2 - a.x1) * drawW;
          const rh = Math.abs(a.y2 - a.y1) * drawH;
          applyBlurRectOnCanvas(ctx, canvas, rx * dpr, ry * dpr, rw * dpr, rh * dpr);
          // Выше — с учётом dpr проще брать из adjCanvas напрямую:
        }
      }

      // Для корректности при dpr != 1 перерисовываем размытие напрямую из adjCanvas в пикселях adjCanvas
      if (anns.some(a => a.type === 'blur')) {
        ctx.drawImage(editorSession.adjCanvas, drawX, drawY, drawW, drawH);
        const adj = editorSession.adjCanvas;
        const blurTmp = document.createElement('canvas');
        for (let i = 0; i < anns.length; i++) {
          const a = anns[i];
          if (a.type !== 'blur') continue;
          const sx = Math.min(a.x1, a.x2) * adj.width;
          const sy = Math.min(a.y1, a.y2) * adj.height;
          const sw = Math.max(2, Math.abs(a.x2 - a.x1) * adj.width);
          const sh = Math.max(2, Math.abs(a.y2 - a.y1) * adj.height);

          const rx = drawX + Math.min(a.x1, a.x2) * drawW;
          const ry = drawY + Math.min(a.y1, a.y2) * drawH;
          const rw = Math.abs(a.x2 - a.x1) * drawW;
          const rh = Math.abs(a.y2 - a.y1) * drawH;
          if (rw < 3 || rh < 3) continue;

          const blocks = Math.max(8, Math.round(Math.min(rw, rh) * 0.14));
          const bw = Math.max(2, Math.round(rw / blocks));
          const bh = Math.max(2, Math.round(rh / blocks));
          blurTmp.width = bw;
          blurTmp.height = bh;
          const bCtx = blurTmp.getContext('2d');
          bCtx.drawImage(adj, sx, sy, sw, sh, 0, 0, bw, bh);

          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(blurTmp, 0, 0, bw, bh, rx, ry, rw, rh);
          ctx.restore();
        }
        blurTmp.width = 0;
        blurTmp.height = 0;
      }

      // Векторные аннотации
      for (let i = 0; i < anns.length; i++) {
        if (anns[i].type !== 'blur') {
          drawVectorAnnotation(ctx, anns[i], drawX, drawY, drawW, drawH);
        }
      }
      if (editorSession.activeAnn) {
        const curA = editorSession.activeAnn;
        if (curA.type === 'blur') {
          const rx = drawX + Math.min(curA.x1, curA.x2) * drawW;
          const ry = drawY + Math.min(curA.y1, curA.y2) * drawH;
          const rw = Math.abs(curA.x2 - curA.x1) * drawW;
          const rh = Math.abs(curA.y2 - curA.y1) * drawH;
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.restore();
        } else {
          drawVectorAnnotation(ctx, curA, drawX, drawY, drawW, drawH);
        }
      }

      // Маска и рамка обрезки
      const c = editorSession.crop;
      const cx = drawX + c.x * drawW;
      const cy = drawY + c.y * drawH;
      const cw = c.w * drawW;
      const ch = c.h * drawH;

      const isCropped = c.x > 0.002 || c.y > 0.002 || c.w < 0.996 || c.h < 0.996;
      const isCropTab = editorSession.tab === 'crop';

      if (isCropTab || isCropped) {
        ctx.save();
        ctx.fillStyle = isCropTab ? 'rgba(0, 0, 0, 0.56)' : 'rgba(0, 0, 0, 0.42)';
        ctx.beginPath();
        ctx.rect(drawX, drawY, drawW, drawH);
        ctx.rect(cx + cw, cy, -cw, ch);
        ctx.fill('evenodd');

        ctx.strokeStyle = isCropTab ? '#ffffff' : 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = isCropTab ? 1.8 : 1.2;
        ctx.strokeRect(cx, cy, cw, ch);

        if (isCropTab) {
          // Сетка третей
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx + cw / 3, cy); ctx.lineTo(cx + cw / 3, cy + ch);
          ctx.moveTo(cx + (2 * cw) / 3, cy); ctx.lineTo(cx + (2 * cw) / 3, cy + ch);
          ctx.moveTo(cx, cy + ch / 3); ctx.lineTo(cx + cw, cy + ch / 3);
          ctx.moveTo(cx, cy + (2 * ch) / 3); ctx.lineTo(cx + cw, cy + (2 * ch) / 3);
          ctx.stroke();

          // Угловые уголки и боковые маркеры
          const arm = Math.min(18, cw * 0.25, ch * 0.25);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'square';
          ctx.beginPath();
          // NW
          ctx.moveTo(cx, cy + arm); ctx.lineTo(cx, cy); ctx.lineTo(cx + arm, cy);
          // NE
          ctx.moveTo(cx + cw - arm, cy); ctx.lineTo(cx + cw, cy); ctx.lineTo(cx + cw, cy + arm);
          // SW
          ctx.moveTo(cx, cy + ch - arm); ctx.lineTo(cx, cy + ch); ctx.lineTo(cx + arm, cy + ch);
          // SE
          ctx.moveTo(cx + cw - arm, cy + ch); ctx.lineTo(cx + cw, cy + ch); ctx.lineTo(cx + cw, cy + ch - arm);
          ctx.stroke();

          // Боковые ползунки (удобно тянуть пальцем по одной оси)
          const bar = Math.min(16, Math.min(cw, ch) * 0.25);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(cx + cw * 0.5 - bar * 0.5, cy); ctx.lineTo(cx + cw * 0.5 + bar * 0.5, cy);
          ctx.moveTo(cx + cw * 0.5 - bar * 0.5, cy + ch); ctx.lineTo(cx + cw * 0.5 + bar * 0.5, cy + ch);
          ctx.moveTo(cx, cy + ch * 0.5 - bar * 0.5); ctx.lineTo(cx, cy + ch * 0.5 + bar * 0.5);
          ctx.moveTo(cx + cw, cy + ch * 0.5 - bar * 0.5); ctx.lineTo(cx + cw, cy + ch * 0.5 + bar * 0.5);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    const schedulePreview = () => {
      if (!editorSession || editorSession._raf) return;
      editorSession._raf = requestAnimationFrame(() => {
        if (!editorSession) return;
        editorSession._raf = 0;
        renderPreview();
      });
    };

    // Вкладки редактора
    document.querySelectorAll('#pe-tabs .pe-tab').forEach(btn => {
      btn.onclick = () => {
        if (!editorSession) return;
        editorSession.tab = btn.dataset.tab;
        document.querySelectorAll('#pe-tabs .pe-tab').forEach(b => b.classList.toggle('active', b === btn));
        ['crop', 'color', 'draw', 'size'].forEach(t => {
          const panel = $(`pe-panel-${t}`);
          if (panel) panel.hidden = (t !== editorSession.tab);
        });
        schedulePreview();
      };
    });

    // Вкладка 1: Поворот, отражение, соотношение сторон
    const rotateAnnotations = (dirCw) => {
      if (!editorSession) return;
      const rotOne = (x, y) => (dirCw ? { x: 1 - y, y: x } : { x: y, y: 1 - x });
      const c = editorSession.crop;
      editorSession.crop = dirCw
        ? { x: clamp(1 - (c.y + c.h), 0, 1), y: clamp(c.x, 0, 1), w: c.h, h: c.w }
        : { x: clamp(c.y, 0, 1), y: clamp(1 - (c.x + c.w), 0, 1), w: c.h, h: c.w };

      editorSession.annotations.forEach(a => {
        if (a.type === 'pen' && a.pts) {
          a.pts = a.pts.map(p => rotOne(p.x, p.y));
        } else {
          const p1 = rotOne(a.x1, a.y1);
          const p2 = rotOne(a.x2, a.y2);
          a.x1 = p1.x; a.y1 = p1.y; a.x2 = p2.x; a.y2 = p2.y;
        }
      });
    };

    $('pe-rot-left').onclick = () => {
      if (!editorSession) return;
      editorSession.rotation = (editorSession.rotation + 270) % 360;
      rotateAnnotations(false);
      if (editorSession.aspect) fitCropToAspect(editorSession.aspect);
      updateAdjustedCanvas();
      updateTopInfo();
      schedulePreview();
    };
    $('pe-rot-right').onclick = () => {
      if (!editorSession) return;
      editorSession.rotation = (editorSession.rotation + 90) % 360;
      rotateAnnotations(true);
      if (editorSession.aspect) fitCropToAspect(editorSession.aspect);
      updateAdjustedCanvas();
      updateTopInfo();
      schedulePreview();
    };
    $('pe-flip-h').onclick = () => {
      if (!editorSession) return;
      editorSession.flipH = !editorSession.flipH;
      editorSession.crop.x = clamp(1 - (editorSession.crop.x + editorSession.crop.w), 0, 1);
      editorSession.annotations.forEach(a => {
        if (a.type === 'pen' && a.pts) a.pts.forEach(p => { p.x = 1 - p.x; });
        else { a.x1 = 1 - a.x1; a.x2 = 1 - a.x2; }
      });
      updateAdjustedCanvas();
      schedulePreview();
    };
    $('pe-flip-v').onclick = () => {
      if (!editorSession) return;
      editorSession.flipV = !editorSession.flipV;
      editorSession.crop.y = clamp(1 - (editorSession.crop.y + editorSession.crop.h), 0, 1);
      editorSession.annotations.forEach(a => {
        if (a.type === 'pen' && a.pts) a.pts.forEach(p => { p.y = 1 - p.y; });
        else { a.y1 = 1 - a.y1; a.y2 = 1 - a.y2; }
      });
      updateAdjustedCanvas();
      schedulePreview();
    };
    $('pe-crop-reset').onclick = () => {
      if (!editorSession) return;
      editorSession.crop = { x: 0, y: 0, w: 1, h: 1 };
      editorSession.aspect = 0;
      document.querySelectorAll('#pe-aspect-row .pe-chip').forEach(b => b.classList.toggle('active', b.dataset.aspect === '0'));
      updateTopInfo();
      schedulePreview();
    };
    document.querySelectorAll('#pe-aspect-row .pe-chip').forEach(btn => {
      btn.onclick = () => {
        if (!editorSession) return;
        const asp = parseFloat(btn.dataset.aspect) || 0;
        editorSession.aspect = asp;
        document.querySelectorAll('#pe-aspect-row .pe-chip').forEach(b => b.classList.toggle('active', b === btn));
        if (asp > 0) fitCropToAspect(asp);
        updateTopInfo();
        schedulePreview();
      };
    });

    // Вкладка 2: Цвет и свет
    const syncColorSlidersUI = () => {
      if (!editorSession) return;
      $('pe-rng-bright').value = editorSession.brightness;
      $('pe-val-bright').textContent = (editorSession.brightness > 0 ? '+' : '') + editorSession.brightness;
      $('pe-rng-contrast').value = editorSession.contrast;
      $('pe-val-contrast').textContent = (editorSession.contrast > 0 ? '+' : '') + editorSession.contrast;
      $('pe-rng-sat').value = editorSession.saturation;
      $('pe-val-sat').textContent = (editorSession.saturation > 0 ? '+' : '') + editorSession.saturation;
    };

    const onColorChange = () => {
      if (!editorSession) return;
      editorSession.brightness = parseInt($('pe-rng-bright').value, 10) || 0;
      editorSession.contrast = parseInt($('pe-rng-contrast').value, 10) || 0;
      editorSession.saturation = parseInt($('pe-rng-sat').value, 10) || 0;
      syncColorSlidersUI();
      updateAdjustedCanvas();
      schedulePreview();
    };
    $('pe-rng-bright').oninput = onColorChange;
    $('pe-rng-contrast').oninput = onColorChange;
    $('pe-rng-sat').oninput = onColorChange;

    $('pe-color-auto').onclick = () => {
      if (!editorSession) return;
      editorSession.brightness = 5;
      editorSession.contrast = 16;
      editorSession.saturation = 14;
      syncColorSlidersUI();
      updateAdjustedCanvas();
      schedulePreview();
    };
    $('pe-color-bw').onclick = () => {
      if (!editorSession) return;
      editorSession.saturation = -100;
      editorSession.contrast = Math.max(10, editorSession.contrast);
      syncColorSlidersUI();
      updateAdjustedCanvas();
      schedulePreview();
    };
    $('pe-color-reset').onclick = () => {
      if (!editorSession) return;
      editorSession.brightness = 0;
      editorSession.contrast = 0;
      editorSession.saturation = 0;
      syncColorSlidersUI();
      updateAdjustedCanvas();
      schedulePreview();
    };

    // Вкладка 3: Рисование и размытие
    document.querySelectorAll('#pe-panel-draw .pe-chip[data-brush]').forEach(btn => {
      btn.onclick = () => {
        if (!editorSession) return;
        editorSession.brush = btn.dataset.brush;
        document.querySelectorAll('#pe-panel-draw .pe-chip[data-brush]').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    const colBox = $('pe-draw-colors');
    if (colBox) {
      colBox.innerHTML = '';
      DRAW_COLORS.forEach((c, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pe-color-dot' + (idx === 0 ? ' active' : '');
        b.style.backgroundColor = c;
        b.dataset.color = c;
        b.onclick = () => {
          if (!editorSession) return;
          editorSession.drawColor = c;
          colBox.querySelectorAll('.pe-color-dot').forEach(x => x.classList.toggle('active', x === b));
        };
        colBox.appendChild(b);
      });
    }

    const sizeBox = $('pe-draw-sizes');
    if (sizeBox) {
      sizeBox.innerHTML = '';
      DRAW_SIZES.forEach((sz, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pe-size-chip' + (idx === 1 ? ' active' : '');
        b.textContent = sz.label;
        b.dataset.factor = sz.factor;
        b.onclick = () => {
          if (!editorSession) return;
          editorSession.drawSizeFactor = sz.factor;
          sizeBox.querySelectorAll('.pe-size-chip').forEach(x => x.classList.toggle('active', x === b));
        };
        sizeBox.appendChild(b);
      });
    }

    $('pe-draw-undo').onclick = () => {
      if (!editorSession || !editorSession.annotations.length) return;
      editorSession.annotations.pop();
      schedulePreview();
    };
    $('pe-draw-clear').onclick = () => {
      if (!editorSession || !editorSession.annotations.length) return;
      editorSession.annotations = [];
      schedulePreview();
    };

    // Вкладка 4: Размер сжатия
    document.querySelectorAll('#pe-maxside-row .pe-chip').forEach(btn => {
      btn.onclick = () => {
        if (!editorSession) return;
        editorSession.maxSide = parseInt(btn.dataset.maxside, 10) || 2048;
        document.querySelectorAll('#pe-maxside-row .pe-chip').forEach(b => b.classList.toggle('active', b === btn));
        updateTopInfo();
      };
    });

    // Жесты на холсте (обрезка + рисование)
    const vp = $('pe-viewport');
    let dragOp = null;

    const hitTestCrop = (px, py, layout) => {
      const c = editorSession.crop;
      const cx = layout.drawX + c.x * layout.drawW;
      const cy = layout.drawY + c.y * layout.drawH;
      const cw = c.w * layout.drawW;
      const ch = c.h * layout.drawH;

      const R = 28;
      const corners = [
        { mode: 'nw', x: cx, y: cy },
        { mode: 'ne', x: cx + cw, y: cy },
        { mode: 'sw', x: cx, y: cy + ch },
        { mode: 'se', x: cx + cw, y: cy + ch }
      ];
      let best = null;
      let bestD = R;
      for (let i = 0; i < corners.length; i++) {
        const d = Math.hypot(px - corners[i].x, py - corners[i].y);
        if (d < bestD) { bestD = d; best = corners[i].mode; }
      }
      if (best) return best;

      const E = 20;
      if (px >= cx - E && px <= cx + cw + E) {
        if (Math.abs(py - cy) <= E) return 'n';
        if (Math.abs(py - (cy + ch)) <= E) return 's';
      }
      if (py >= cy - E && py <= cy + ch + E) {
        if (Math.abs(px - cx) <= E) return 'w';
        if (Math.abs(px - (cx + cw)) <= E) return 'e';
      }
      if (px >= cx && px <= cx + cw && py >= cy && py <= cy + ch) return 'move';
      return null;
    };

    vp.addEventListener('pointerdown', (e) => {
      if (!editorSession) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const rect = vp.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const layout = getCanvasLayout();

      if (editorSession.tab === 'crop') {
        const hit = hitTestCrop(px, py, layout);
        if (!hit) return;
        e.preventDefault();
        if (vp.setPointerCapture) try { vp.setPointerCapture(e.pointerId); } catch (err) {}
        dragOp = {
          kind: 'crop',
          mode: hit,
          startX: px,
          startY: py,
          startCrop: { ...editorSession.crop },
          layout
        };
      } else if (editorSession.tab === 'draw') {
        e.preventDefault();
        if (vp.setPointerCapture) try { vp.setPointerCapture(e.pointerId); } catch (err) {}
        const nx = clamp((px - layout.drawX) / layout.drawW, 0, 1);
        const ny = clamp((py - layout.drawY) / layout.drawH, 0, 1);
        const brush = editorSession.brush;
        if (brush === 'pen') {
          editorSession.activeAnn = {
            type: 'pen',
            color: editorSession.drawColor,
            sizeFactor: editorSession.drawSizeFactor,
            pts: [{ x: nx, y: ny }]
          };
        } else {
          editorSession.activeAnn = {
            type: brush,
            color: editorSession.drawColor,
            sizeFactor: editorSession.drawSizeFactor,
            x1: nx, y1: ny, x2: nx, y2: ny
          };
        }
        dragOp = { kind: 'draw', layout };
        schedulePreview();
      }
    });

    vp.addEventListener('pointermove', (e) => {
      if (!editorSession || !dragOp) return;
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;

      if (dragOp.kind === 'draw' && editorSession.activeAnn) {
        const l = dragOp.layout;
        const nx = clamp((px - l.drawX) / l.drawW, 0, 1);
        const ny = clamp((py - l.drawY) / l.drawH, 0, 1);
        const a = editorSession.activeAnn;
        if (a.type === 'pen') {
          const last = a.pts[a.pts.length - 1];
          if (Math.hypot((nx - last.x) * l.drawW, (ny - last.y) * l.drawH) >= 3) {
            a.pts.push({ x: nx, y: ny });
            schedulePreview();
          }
        } else {
          a.x2 = nx;
          a.y2 = ny;
          schedulePreview();
        }
        return;
      }

      if (dragOp.kind === 'crop') {
        const l = dragOp.layout;
        const dx = (px - dragOp.startX) / l.drawW;
        const dy = (py - dragOp.startY) / l.drawH;
        const sc = dragOp.startCrop;
        const minW = Math.min(0.4, 38 / Math.max(1, l.drawW));
        const minH = Math.min(0.4, 38 / Math.max(1, l.drawH));
        const asp = editorSession.aspect || 0;
        const { w: imgW, h: imgH } = getOrientedDims();
        const normRatio = asp > 0 ? asp * (imgH / imgW) : 0;

        let nx = sc.x, ny = sc.y, nw = sc.w, nh = sc.h;
        const m = dragOp.mode;

        if (m === 'move') {
          nx = clamp(sc.x + dx, 0, 1 - sc.w);
          ny = clamp(sc.y + dy, 0, 1 - sc.h);
        } else {
          let left = sc.x;
          let top = sc.y;
          let right = sc.x + sc.w;
          let bottom = sc.y + sc.h;

          if (m.includes('w')) left = clamp(sc.x + dx, 0, right - minW);
          if (m.includes('e')) right = clamp(sc.x + sc.w + dx, left + minW, 1);
          if (m.includes('n')) top = clamp(sc.y + dy, 0, bottom - minH);
          if (m.includes('s')) bottom = clamp(sc.y + sc.h + dy, top + minH, 1);

          nw = right - left;
          nh = bottom - top;

          if (normRatio > 0) {
            if (m === 'n' || m === 's') {
              nw = nh * normRatio;
              if (left + nw > 1) { nw = 1 - left; nh = nw / normRatio; }
            } else {
              nh = nw / normRatio;
              if (m.includes('n')) {
                const newTop = bottom - nh;
                if (newTop < 0) { nh = bottom; nw = nh * normRatio; }
                top = bottom - nh;
              } else if (top + nh > 1) {
                nh = 1 - top;
                nw = nh * normRatio;
              }
              if (m.includes('w')) {
                left = right - nw;
                if (left < 0) { left = 0; nw = right; nh = nw / normRatio; }
              }
            }
          }
          nx = clamp(left, 0, 1 - minW);
          ny = clamp(top, 0, 1 - minH);
          nw = clamp(nw, minW, 1 - nx);
          nh = clamp(nh, minH, 1 - ny);
        }

        editorSession.crop = { x: nx, y: ny, w: nw, h: nh };
        updateTopInfo();
        schedulePreview();
      }
    });

    const endDrag = () => {
      if (!dragOp || !editorSession) { dragOp = null; return; }
      if (dragOp.kind === 'draw' && editorSession.activeAnn) {
        const a = editorSession.activeAnn;
        editorSession.activeAnn = null;
        const valid = a.type === 'pen'
          ? a.pts.length >= 1
          : (Math.abs(a.x2 - a.x1) > 0.008 || Math.abs(a.y2 - a.y1) > 0.008);
        if (valid) editorSession.annotations.push(a);
        schedulePreview();
      }
      dragOp = null;
    };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);

    window.addEventListener('resize', () => {
      if (editorSession && !$('modal-photo-editor').hidden) schedulePreview();
    });

    $('pe-btn-cancel').onclick = () => {
      const sess = editorSession;
      closeEditor(true);
      if (sess && typeof sess.onCancel === 'function') sess.onCancel();
    };

    $('pe-btn-skip').onclick = () => {
      const sess = editorSession;
      if (!sess) return;
      const origFile = sess.originalFile;
      const onFinish = sess.onDone;
      closeEditor(true);
      if (typeof onFinish === 'function') onFinish(origFile, true);
    };

    $('pe-btn-done').onclick = async () => {
      const sess = editorSession;
      if (!sess) return;
      const busy = $('pe-busy');
      const doneBtn = $('pe-btn-done');
      if (busy) busy.hidden = false;
      if (doneBtn) doneBtn.disabled = true;

      try {
        const outBlob = await renderFinalExportBlob(sess);
        const origName = (sess.originalFile && sess.originalFile.name) || `photo_${Date.now()}.jpg`;
        const cleanName = origName.replace(/\.[^.]+$/, '') + '.jpg';
        const outFile = new File([outBlob], cleanName, { type: 'image/jpeg', lastModified: Date.now() });
        const onFinish = sess.onDone;
        closeEditor(true);
        if (typeof onFinish === 'function') onFinish(outFile, false);
      } catch (err) {
        showToast('⚠️ ' + (err.message || 'Ошибка сохранения фото'));
      } finally {
        if (busy) busy.hidden = true;
        if (doneBtn) doneBtn.disabled = false;
      }
    };

    editorSessionHooks.onOpenSession = () => {
      document.querySelectorAll('#pe-tabs .pe-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === editorSession.tab));
      ['crop', 'color', 'draw', 'size'].forEach(t => {
        const p = $(`pe-panel-${t}`);
        if (p) p.hidden = (t !== editorSession.tab);
      });
      document.querySelectorAll('#pe-aspect-row .pe-chip').forEach(b => b.classList.toggle('active', b.dataset.aspect === '0'));
      document.querySelectorAll('#pe-maxside-row .pe-chip').forEach(b => b.classList.toggle('active', parseInt(b.dataset.maxside, 10) === editorSession.maxSide));
      syncColorSlidersUI();
      updateAdjustedCanvas();
      updateTopInfo();
      requestAnimationFrame(() => renderPreview());
    };
  }

  const editorSessionHooks = { onOpenSession: null };

  async function renderFinalExportBlob(sess) {
    const rot = ((sess.rotation % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const fullW = swap ? sess.srcCanvas.height : sess.srcCanvas.width;
    const fullH = swap ? sess.srcCanvas.width : sess.srcCanvas.height;

    const c = sess.crop;
    let cropPxW = Math.max(1, Math.round(c.w * fullW));
    let cropPxH = Math.max(1, Math.round(c.h * fullH));
    const downScale = Math.max(cropPxW, cropPxH) > sess.maxSide ? (sess.maxSide / Math.max(cropPxW, cropPxH)) : 1;

    const fullCanvas = document.createElement('canvas');
    renderOrientedToCanvas(fullCanvas, sess.srcCanvas, {
      rotation: sess.rotation,
      flipH: sess.flipH,
      flipV: sess.flipV,
      brightness: sess.brightness,
      contrast: sess.contrast,
      saturation: sess.saturation,
      previewMaxDim: Math.min(MAX_WORKING_SIDE, Math.round(Math.max(fullW, fullH) * downScale))
    });

    const fw = fullCanvas.width;
    const fh = fullCanvas.height;
    const fCtx = fullCanvas.getContext('2d');

    // Размытия (мозаика)
    const anns = sess.annotations || [];
    for (let i = 0; i < anns.length; i++) {
      const a = anns[i];
      if (a.type === 'blur') {
        const rx = Math.round(Math.min(a.x1, a.x2) * fw);
        const ry = Math.round(Math.min(a.y1, a.y2) * fh);
        const rw = Math.round(Math.abs(a.x2 - a.x1) * fw);
        const rh = Math.round(Math.abs(a.y2 - a.y1) * fh);
        applyBlurRectOnCanvas(fCtx, fullCanvas, rx, ry, rw, rh);
      }
    }

    // Векторные пометки
    for (let i = 0; i < anns.length; i++) {
      if (anns[i].type !== 'blur') {
        drawVectorAnnotation(fCtx, anns[i], 0, 0, fw, fh);
      }
    }

    // Извлечение обрезанной области
    const sx = clamp(Math.round(c.x * fw), 0, fw - 1);
    const sy = clamp(Math.round(c.y * fh), 0, fh - 1);
    const sw = clamp(Math.round(c.w * fw), 1, fw - sx);
    const sh = clamp(Math.round(c.h * fh), 1, fh - sy);

    let outW = sw;
    let outH = sh;
    if (Math.max(outW, outH) > sess.maxSide) {
      const k = sess.maxSide / Math.max(outW, outH);
      outW = Math.max(1, Math.round(outW * k));
      outH = Math.max(1, Math.round(outH * k));
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const oCtx = outCanvas.getContext('2d');
    oCtx.fillStyle = '#ffffff';
    oCtx.fillRect(0, 0, outW, outH);
    oCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

    fullCanvas.width = 0;
    fullCanvas.height = 0;

    const limit = sess.maxBytes || DEFAULT_MAX_BYTES;
    const qualities = [0.92, 0.85, 0.78, 0.70, 0.60, 0.48, 0.36];
    let blob = null;
    for (let i = 0; i < qualities.length; i++) {
      blob = await new Promise(res => outCanvas.toBlob(res, 'image/jpeg', qualities[i]));
      if (blob && blob.size <= limit) break;
    }

    outCanvas.width = 0;
    outCanvas.height = 0;

    if (!blob) throw new Error('Не удалось сформировать JPEG');
    return blob;
  }

  function editSingleFile(fileOrBlob, options = {}) {
    return new Promise(async (resolve) => {
      ensureDOM();
      bindGlobalEditorEvents();

      let decoded;
      try {
        decoded = await decodeWorkingCanvas(fileOrBlob);
      } catch (err) {
        showToast('⚠️ ' + (err.message || 'Не удалось открыть фото'));
        resolve(null);
        return;
      }

      const adjCanvas = document.createElement('canvas');
      editorSession = {
        originalFile: fileOrBlob,
        srcCanvas: decoded.canvas,
        adjCanvas,
        origW: decoded.origW,
        origH: decoded.origH,
        maxBytes: options.maxBytes || DEFAULT_MAX_BYTES,
        maxSide: 2048,
        tab: 'crop',
        rotation: 0,
        flipH: false,
        flipV: false,
        crop: { x: 0, y: 0, w: 1, h: 1 },
        aspect: 0,
        brightness: 0,
        contrast: 0,
        saturation: 0,
        brush: 'pen',
        drawColor: DRAW_COLORS[0],
        drawSizeFactor: DRAW_SIZES[1].factor,
        annotations: [],
        activeAnn: null,
        _raf: 0,
        onDone: (outFile, skipped) => resolve({ file: outFile, skipped }),
        onCancel: () => resolve(null)
      };

      const titleEl = $('pe-top-title');
      if (titleEl) {
        titleEl.textContent = options.queueLabel
          ? `Редактор (${options.queueLabel})`
          : (options.title || 'Редактор фото');
      }
      const skipBtn = $('pe-btn-skip');
      if (skipBtn) skipBtn.hidden = !options.allowSkip;

      const edModal = $('modal-photo-editor');
      if (edModal) edModal.hidden = false;
      if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('photoEditor');

      if (editorSessionHooks.onOpenSession) editorSessionHooks.onOpenSession();
    });
  }

  async function editQueue(files, options = {}) {
    const outFiles = [];
    const total = files.length;
    for (let i = 0; i < total; i++) {
      const f = files[i];
      const res = await editSingleFile(f, {
        maxBytes: options.maxBytes || DEFAULT_MAX_BYTES,
        title: options.title || 'Редактор фото',
        queueLabel: total > 1 ? `${i + 1} из ${total}` : '',
        allowSkip: true
      });
      if (!res) {
        // Пользователь нажал «Отмена»
        break;
      }
      outFiles.push(res.file);
    }

    if (outFiles.length && typeof options.onConfirm === 'function') {
      await options.onConfirm(outFiles);
    }
    return outFiles;
  }

  function pickAndEdit(options = {}) {
    ensureDOM();
    bindGlobalEditorEvents();

    sourceChooserState = {
      multiple: options.multiple !== false,
      maxBytes: options.maxBytes || DEFAULT_MAX_BYTES,
      title: options.title || 'Добавить фото',
      onConfirm: options.onConfirm
    };

    const titleEl = $('pe-source-title');
    if (titleEl) titleEl.textContent = '📷 ' + (options.title || 'Добавить фото');

    const modal = $('modal-photo-source');
    if (modal) {
      modal.classList.add('open');
      if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('photoSource');
    }
  }

  async function editFile(fileOrBlob, options = {}) {
    const res = await editSingleFile(fileOrBlob, {
      maxBytes: options.maxBytes || DEFAULT_MAX_BYTES,
      title: options.title || 'Редактор фото',
      allowSkip: false
    });
    if (res && res.file && typeof options.onConfirm === 'function') {
      await options.onConfirm(res.file);
    }
    return res ? res.file : null;
  }

  function handleBack() {
    const camModal = $('modal-photo-webcam');
    if (camModal && camModal.classList.contains('open')) {
      stopWebcam();
      return true;
    }
    const edModal = $('modal-photo-editor');
    if (edModal && !edModal.hidden) {
      const sess = editorSession;
      closeEditor(false);
      if (sess && typeof sess.onCancel === 'function') sess.onCancel();
      return true;
    }
    const srcModal = $('modal-photo-source');
    if (srcModal && srcModal.classList.contains('open')) {
      closeSourceChooser(false);
      return true;
    }
    return false;
  }

  WM.photoEditor = {
    pickAndEdit,
    editFile,
    editQueue,
    handleBack,
    isOpen: () => {
      const ed = $('modal-photo-editor');
      const src = $('modal-photo-source');
      const cam = $('modal-photo-webcam');
      return !!((ed && !ed.hidden) || (src && src.classList.contains('open')) || (cam && cam.classList.contains('open')));
    }
  };
})();
