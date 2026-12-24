(function () {
  const WM = window.WM = window.WM || {};

  const DEVICE_LIMITS = Object.freeze({
    desktop: Object.freeze({
      profile: 'desktop',
      label: 'ПК / Ноутбук',
      icon: '💻',
      minPolygons: 16,
      maxPolygons: 3200,
      defaultPolygons: 288,
      maxPins: 64,
      maxPreviewDim: 2560,
      maxExportDim: 6144,
      maxSourcePixels: 8192 * 8192,
      maxHistory: 50
    }),
    mobile: Object.freeze({
      profile: 'mobile',
      label: 'Мобильное устройство',
      icon: '📱',
      minPolygons: 16,
      maxPolygons: 800,
      lowRamMaxPolygons: 512,
      defaultPolygons: 128,
      maxPins: 24,
      maxPreviewDim: 1600,
      maxExportDim: 4096,
      lowRamMaxExportDim: 3072,
      maxSourcePixels: 4096 * 4096,
      maxHistory: 25
    })
  });

  function detectIsMobile() {
    if (typeof L !== 'undefined' && L.Browser && L.Browser.mobile) return true;
    if (navigator.userAgentData && typeof navigator.userAgentData.mobile === 'boolean') {
      return navigator.userAgentData.mobile;
    }
    const ua = navigator.userAgent || '';
    if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua)) {
      return true;
    }
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
      return true;
    }
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return !!(coarse && Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 900);
  }

  function getDeviceLimits() {
    const isMobile = detectIsMobile();
    const ram = navigator.deviceMemory || 4;
    if (!isMobile) {
      return Object.assign({}, DEVICE_LIMITS.desktop, { isMobile: false, ram });
    }
    const isLowRam = ram <= 2;
    return Object.assign({}, DEVICE_LIMITS.mobile, {
      isMobile: true,
      isLowRam,
      ram,
      maxPolygons: isLowRam ? DEVICE_LIMITS.mobile.lowRamMaxPolygons : DEVICE_LIMITS.mobile.maxPolygons,
      maxExportDim: isLowRam ? DEVICE_LIMITS.mobile.lowRamMaxExportDim : DEVICE_LIMITS.mobile.maxExportDim
    });
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function notifyToast(msg) {
    if (WM.ui && typeof WM.ui.showToast === 'function') {
      WM.ui.showToast(msg);
    }
  }

  function injectStyles() {
    if (document.getElementById('wm-puppet-warp-styles')) return;
    const st = document.createElement('style');
    st.id = 'wm-puppet-warp-styles';
    st.textContent = `
      .pw-editor-overlay {
        position: fixed;
        inset: 0;
        z-index: 4300;
        background: #0b0f19;
        color: #f8fafc;
        display: none;
        flex-direction: column;
        overflow: hidden;
        user-select: none;
        -webkit-user-select: none;
        font-family: inherit;
      }
      .pw-editor-overlay.open {
        display: flex;
      }
      .pw-editor-overlay.pw-map-sync {
        background: transparent;
      }
      .pw-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: calc(8px + env(safe-area-inset-top, 0px)) 10px 8px;
        background: rgba(17, 24, 39, 0.96);
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
        flex-shrink: 0;
      }
      .pw-top-left,
      .pw-top-right {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .pw-top-center {
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 0;
        flex: 1;
        line-height: 1.2;
      }
      .pw-top-center b {
        font-size: 13px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }
      .pw-top-center small {
        font-size: 10.5px;
        color: #94a3b8;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }
      .pw-top-btn {
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.09);
        color: #f8fafc;
        border-radius: 9px;
        padding: 7px 11px;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
        white-space: nowrap;
      }
      .pw-top-btn:disabled {
        opacity: 0.35;
        cursor: default;
      }
      .pw-export-btn {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #ffffff;
      }
      .pw-viewport {
        position: relative;
        flex: 1 1 auto;
        min-height: 0;
        overflow: hidden;
        touch-action: none;
        background-color: #0f172a;
        background-image:
          linear-gradient(45deg, rgba(255,255,255,0.04) 25%, transparent 25%),
          linear-gradient(-45deg, rgba(255,255,255,0.04) 25%, transparent 25%),
          linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.04) 75%),
          linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.04) 75%);
        background-size: 24px 24px;
        background-position: 0 0, 0 12px, 12px -12px, -12px 0;
      }
      .pw-editor-overlay.pw-map-sync .pw-viewport {
        background-color: transparent;
        background-image: none;
      }
      .pw-canvas-gl,
      .pw-canvas-ui {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        display: block;
        touch-action: none;
      }
      .pw-canvas-ui {
        pointer-events: auto;
      }
      .pw-zoom-bar {
        position: absolute;
        top: 10px;
        right: 10px;
        z-index: 5;
        display: flex;
        align-items: center;
        gap: 4px;
        background: rgba(15, 23, 42, 0.84);
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 10px;
        padding: 4px;
      }
      .pw-zoom-btn {
        min-width: 30px;
        height: 28px;
        padding: 0 7px;
        border: 0;
        border-radius: 7px;
        background: rgba(255, 255, 255, 0.08);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
      }
      .pw-pin-bar {
        position: absolute;
        left: 50%;
        bottom: 10px;
        transform: translateX(-50%);
        z-index: 6;
        display: flex;
        align-items: center;
        gap: 6px;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(56, 189, 248, 0.45);
        border-radius: 12px;
        padding: 6px 10px;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
        max-width: calc(100% - 20px);
        flex-wrap: wrap;
        justify-content: center;
      }
      .pw-pin-bar[hidden] {
        display: none !important;
      }
      .pw-pin-bar-lbl {
        font-size: 11.5px;
        font-weight: 700;
        color: #e2e8f0;
        margin-right: 2px;
      }
      .pw-mini-btn {
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.1);
        color: #f8fafc;
        border-radius: 8px;
        padding: 5px 9px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
        white-space: nowrap;
      }
      .pw-mini-btn.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
      }
      .pw-mini-btn.danger {
        color: #fca5a5;
        border-color: rgba(248, 113, 113, 0.45);
      }
      .pw-empty-drop {
        position: absolute;
        inset: 0;
        z-index: 4;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding: 20px;
        text-align: center;
      }
      .pw-empty-drop[hidden] {
        display: none !important;
      }
      .pw-busy {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        z-index: 10;
        padding: 10px 16px;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.22);
        font-size: 13px;
        font-weight: 700;
      }
      .pw-busy[hidden] {
        display: none !important;
      }
      .pw-bottom-dock {
        flex-shrink: 0;
        background: rgba(17, 24, 39, 0.98);
        border-top: 1px solid rgba(255, 255, 255, 0.12);
        padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px));
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .pw-controls-grid {
        display: grid;
        grid-template-columns: 1.4fr 1fr;
        gap: 8px 12px;
        align-items: center;
      }
      @media (max-width: 640px) {
        .pw-controls-grid {
          grid-template-columns: 1fr;
          gap: 6px;
        }
      }
      .pw-poly-ctrl {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .pw-poly-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 11.5px;
        color: #cbd5e1;
        font-weight: 600;
      }
      .pw-limit-pill {
        font-size: 10.5px;
        font-weight: 700;
        color: #38bdf8;
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.3);
        padding: 1px 7px;
        border-radius: 999px;
        white-space: nowrap;
      }
      .pw-poly-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .pw-range {
        flex: 1;
        height: 6px;
        accent-color: var(--accent, #0284c7);
        cursor: pointer;
      }
      .pw-num-input {
        width: 72px;
        padding: 4px 6px;
        border-radius: 7px;
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.08);
        color: #ffffff;
        font-size: 12px;
        font-weight: 700;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }
      .pw-row-scroll {
        display: flex;
        align-items: center;
        gap: 6px;
        overflow-x: auto;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
      }
      .pw-row-scroll::-webkit-scrollbar {
        display: none;
      }
      .pw-chip {
        flex: 0 0 auto;
        height: 32px;
        padding: 0 10px;
        border-radius: 9px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        background: rgba(255, 255, 255, 0.08);
        color: #f1f5f9;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        touch-action: manipulation;
        white-space: nowrap;
      }
      .pw-chip.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #ffffff;
      }
      .pw-tabs {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 6px;
      }
      .pw-tab {
        height: 38px;
        border-radius: 10px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        background: rgba(255, 255, 255, 0.06);
        color: #cbd5e1;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        touch-action: manipulation;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        padding: 0 4px;
      }
      .pw-tab.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #ffffff;
      }
      [data-theme="night-vision"] .pw-editor-overlay,
      [data-theme="night-vision"] .pw-topbar,
      [data-theme="night-vision"] .pw-bottom-dock {
        background: #080101;
        color: #f87171;
        border-color: #3b0707;
      }
      [data-theme="night-vision"] .pw-export-btn,
      [data-theme="night-vision"] .pw-tab.active,
      [data-theme="night-vision"] .pw-chip.active,
      [data-theme="night-vision"] .pw-mini-btn.active {
        background: #ef4444;
        border-color: #ef4444;
        color: #050101;
      }
      [data-theme="night-vision"] .pw-limit-pill {
        color: #ef4444;
        background: rgba(239, 68, 68, 0.16);
        border-color: #5c0f0f;
      }
    `;
    document.head.appendChild(st);
  }

  // =========================================================================
  // ГЕНЕРАЦИЯ СЕТКИ ПОЛИГОНОВ И СТРУКТУРА ГРАФА
  // =========================================================================
  function computeGridForPolygons(targetPolygons, width, height, limits) {
    const safeMin = Math.max(8, limits.minPolygons);
    const safeMax = Math.max(safeMin, limits.maxPolygons);
    const clampedPolys = clamp(Math.round(targetPolygons || limits.defaultPolygons), safeMin, safeMax);
    const targetQuads = Math.max(4, Math.round(clampedPolys / 2));
    const aspect = (width > 0 && height > 0) ? clamp(width / height, 0.2, 5.0) : 1;

    let bestCols = Math.max(2, Math.round(Math.sqrt(targetQuads * aspect)));
    let bestRows = Math.max(2, Math.round(targetQuads / bestCols));

    let bestDiff = Infinity;
    const minC = Math.max(2, bestCols - 4);
    const maxC = bestCols + 4;
    for (let c = minC; c <= maxC; c++) {
      const approxR = Math.max(2, Math.round(targetQuads / c));
      for (let r = Math.max(2, approxR - 2); r <= approxR + 2; r++) {
        const polys = 2 * c * r;
        if (polys < safeMin || polys > safeMax) continue;
        const aspectErr = Math.abs((c / r) - aspect) * 6;
        const diff = Math.abs(polys - clampedPolys) + aspectErr;
        if (diff < bestDiff) {
          bestDiff = diff;
          bestCols = c;
          bestRows = r;
        }
      }
    }

    while (2 * bestCols * bestRows > safeMax && (bestCols > 2 || bestRows > 2)) {
      if (bestCols >= bestRows && bestCols > 2) bestCols--;
      else if (bestRows > 2) bestRows--;
    }

    return {
      cols: bestCols,
      rows: bestRows,
      polygons: 2 * bestCols * bestRows
    };
  }

  function buildMeshData(cols, rows, aspect) {
    const vxCount = cols + 1;
    const vyCount = rows + 1;
    const vCount = vxCount * vyCount;

    const restU = new Float32Array(vCount);
    const restV = new Float32Array(vCount);
    const defU = new Float32Array(vCount);
    const defV = new Float32Array(vCount);
    const sculptDU = new Float32Array(vCount);
    const sculptDV = new Float32Array(vCount);
    const restX = new Float32Array(vCount);
    const restY = new Float32Array(vCount);
    const isoScaleX = Math.max(0.2, aspect || 1);

    for (let r = 0; r < vyCount; r++) {
      const v = r / rows;
      for (let c = 0; c < vxCount; c++) {
        const u = c / cols;
        const idx = r * vxCount + c;
        restU[idx] = u;
        restV[idx] = v;
        defU[idx] = u;
        defV[idx] = v;
        restX[idx] = u * isoScaleX;
        restY[idx] = v;
      }
    }

    const triCount = cols * rows * 2;
    const indices = new Uint16Array(triCount * 3);
    const neighborSets = Array.from({ length: vCount }, () => new Set());

    let ptr = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i00 = r * vxCount + c;
        const i10 = i00 + 1;
        const i01 = i00 + vxCount;
        const i11 = i01 + 1;

        // Чередующаяся диагональ делает деформацию симметричной во всех направлениях
        if ((r + c) % 2 === 0) {
          indices[ptr++] = i00; indices[ptr++] = i10; indices[ptr++] = i11;
          indices[ptr++] = i00; indices[ptr++] = i11; indices[ptr++] = i01;
          neighborSets[i00].add(i11); neighborSets[i11].add(i00);
        } else {
          indices[ptr++] = i00; indices[ptr++] = i10; indices[ptr++] = i01;
          indices[ptr++] = i10; indices[ptr++] = i11; indices[ptr++] = i01;
          neighborSets[i10].add(i01); neighborSets[i01].add(i10);
        }

        neighborSets[i00].add(i10); neighborSets[i10].add(i00);
        neighborSets[i00].add(i01); neighborSets[i01].add(i00);
        neighborSets[i10].add(i11); neighborSets[i11].add(i10);
        neighborSets[i01].add(i11); neighborSets[i11].add(i01);
      }
    }

    const neighborStarts = new Int32Array(vCount + 1);
    let totalDeg = 0;
    for (let i = 0; i < vCount; i++) {
      neighborStarts[i] = totalDeg;
      totalDeg += neighborSets[i].size;
    }
    neighborStarts[vCount] = totalDeg;

    const neighborIndices = new Int32Array(totalDeg);
    let nPtr = 0;
    for (let i = 0; i < vCount; i++) {
      for (const nb of neighborSets[i]) {
        neighborIndices[nPtr++] = nb;
      }
    }

    return {
      cols,
      rows,
      vxCount,
      vyCount,
      vCount,
      triCount,
      isoScaleX,
      restU,
      restV,
      defU,
      defV,
      sculptDU,
      sculptDV,
      restX,
      restY,
      indices,
      neighborStarts,
      neighborIndices
    };
  }

  // =========================================================================
  // СОЛВЕР МАРИОНЕТОЧНОЙ ДЕФОРМАЦИИ (MLS SIMILARITY + ARAP СТАБИЛИЗАЦИЯ)
  // =========================================================================
  function findNearestVertex(mesh, u, v) {
    const c = clamp(Math.round(u * mesh.cols), 0, mesh.cols);
    const r = clamp(Math.round(v * mesh.rows), 0, mesh.rows);
    return r * mesh.vxCount + c;
  }

  function findContainingQuadVertices(mesh, u, v) {
    const cu = clamp(u * mesh.cols, 0, mesh.cols - 1e-6);
    const rv = clamp(v * mesh.rows, 0, mesh.rows - 1e-6);
    const c0 = Math.floor(cu);
    const r0 = Math.floor(rv);
    const i00 = r0 * mesh.vxCount + c0;
    return [i00, i00 + 1, i00 + mesh.vxCount, i00 + mesh.vxCount + 1];
  }

  function buildPinMask(mesh, pins) {
    const mask = new Float32Array(mesh.vCount);
    mask.fill(1);
    if (!pins || !pins.length) return mask;

    const isoScaleX = mesh.isoScaleX;
    const protectR = Math.max(0.06, 1.35 / Math.max(mesh.cols, mesh.rows));

    for (let k = 0; k < pins.length; k++) {
      const qv = findContainingQuadVertices(mesh, pins[k].restU, pins[k].restV);
      for (let m = 0; m < qv.length; m++) {
        mask[qv[m]] = 0;
      }
    }

    for (let i = 0; i < mesh.vCount; i++) {
      if (mask[i] === 0) continue;
      const vx = mesh.restX[i];
      const vy = mesh.restY[i];
      let minDist = Infinity;
      for (let k = 0; k < pins.length; k++) {
        const px = pins[k].restU * isoScaleX;
        const py = pins[k].restV;
        const d = Math.hypot(vx - px, vy - py);
        if (d < minDist) minDist = d;
      }
      if (minDist < protectR) {
        const t = clamp(minDist / protectR, 0, 1);
        mask[i] = t * t * (3 - 2 * t);
      }
    }

    return mask;
  }

  function solveMesh(mesh, pins, options) {
    const vCount = mesh.vCount;
    const isoScaleX = mesh.isoScaleX;
    const invIsoScaleX = 1 / isoScaleX;
    const opts = options || {};
    const rigidity = clamp(opts.rigidity != null ? opts.rigidity : 0.45, 0, 1);

    const sx = new Float32Array(vCount);
    const sy = new Float32Array(vCount);

    const kCount = pins ? pins.length : 0;

    if (kCount === 0) {
      for (let i = 0; i < vCount; i++) {
        sx[i] = mesh.restX[i];
        sy[i] = mesh.restY[i];
      }
    } else if (kCount === 1) {
      const dx = (pins[0].targetU - pins[0].restU) * isoScaleX;
      const dy = pins[0].targetV - pins[0].restV;
      for (let i = 0; i < vCount; i++) {
        sx[i] = mesh.restX[i] + dx;
        sy[i] = mesh.restY[i] + dy;
      }
    } else {
      const px = new Float32Array(kCount);
      const py = new Float32Array(kCount);
      const qx = new Float32Array(kCount);
      const qy = new Float32Array(kCount);
      const w = new Float32Array(kCount);

      for (let k = 0; k < kCount; k++) {
        px[k] = pins[k].restU * isoScaleX;
        py[k] = pins[k].restV;
        qx[k] = pins[k].targetU * isoScaleX;
        qy[k] = pins[k].targetV;
      }

      const alpha = 1.25;
      for (let i = 0; i < vCount; i++) {
        const vx = mesh.restX[i];
        const vy = mesh.restY[i];

        let exactIdx = -1;
        let wSum = 0;
        let pStarX = 0, pStarY = 0;
        let qStarX = 0, qStarY = 0;

        for (let k = 0; k < kCount; k++) {
          const dx = vx - px[k];
          const dy = vy - py[k];
          const d2 = dx * dx + dy * dy;
          if (d2 < 1e-10) {
            exactIdx = k;
            break;
          }
          const wk = 1 / Math.pow(d2, alpha);
          w[k] = wk;
          wSum += wk;
          pStarX += wk * px[k];
          pStarY += wk * py[k];
          qStarX += wk * qx[k];
          qStarY += wk * qy[k];
        }

        if (exactIdx !== -1) {
          sx[i] = qx[exactIdx];
          sy[i] = qy[exactIdx];
          continue;
        }

        pStarX /= wSum;
        pStarY /= wSum;
        qStarX /= wSum;
        qStarY /= wSum;

        let mu = 0;
        let a = 0;
        let b = 0;

        for (let k = 0; k < kCount; k++) {
          const phx = px[k] - pStarX;
          const phy = py[k] - pStarY;
          const qhx = qx[k] - qStarX;
          const qhy = qy[k] - qStarY;
          const wk = w[k];
          mu += wk * (phx * phx + phy * phy);
          a += wk * (phx * qhx + phy * qhy);
          b += wk * (phx * qhy - phy * qhx);
        }

        if (mu < 1e-9) {
          sx[i] = qStarX;
          sy[i] = qStarY;
        } else {
          const dvx = vx - pStarX;
          const dvy = vy - pStarY;
          const m00 = a / mu;
          const m01 = b / mu;
          sx[i] = qStarX + (m00 * dvx - m01 * dvy);
          sy[i] = qStarY + (m01 * dvx + m00 * dvy);
        }
      }

      // ARAP-стабилизация неприколотых вершин для сохранения формы треугольников
      if (rigidity > 0.05) {
        const pinnedHard = new Uint8Array(vCount);
        for (let k = 0; k < kCount; k++) {
          const qv = findContainingQuadVertices(mesh, pins[k].restU, pins[k].restV);
          for (let m = 0; m < qv.length; m++) pinnedHard[qv[m]] = 1;
        }

        const iters = Math.max(2, Math.round(rigidity * 10));
        const rotCos = new Float32Array(vCount);
        const rotSin = new Float32Array(vCount);
        const nStarts = mesh.neighborStarts;
        const nIdx = mesh.neighborIndices;

        for (let it = 0; it < iters; it++) {
          // Local step: подбираем ближайший 2D поворот для каждой вершины
          for (let i = 0; i < vCount; i++) {
            const s00 = { v: 0 }, s01 = { v: 0 };
            const rxi = mesh.restX[i], ryi = mesh.restY[i];
            const sxi = sx[i], syi = sy[i];
            const start = nStarts[i], end = nStarts[i + 1];
            for (let p = start; p < end; p++) {
              const j = nIdx[p];
              const ex = rxi - mesh.restX[j];
              const ey = ryi - mesh.restY[j];
              const epx = sxi - sx[j];
              const epy = syi - sy[j];
              s00.v += ex * epx + ey * epy;
              s01.v += ex * epy - ey * epx;
            }
            const norm = Math.hypot(s00.v, s01.v);
            if (norm > 1e-8) {
              rotCos[i] = s00.v / norm;
              rotSin[i] = s01.v / norm;
            } else {
              rotCos[i] = 1;
              rotSin[i] = 0;
            }
          }

          // Global Gauss-Seidel step (строго фиксируем вершины треугольников под булавками)
          for (let i = 0; i < vCount; i++) {
            if (pinnedHard[i]) continue;
            const start = nStarts[i], end = nStarts[i + 1];
            const deg = end - start;
            if (deg <= 0) continue;

            const rxi = mesh.restX[i], ryi = mesh.restY[i];
            const ci = rotCos[i], si = rotSin[i];
            let sumX = 0, sumY = 0;

            for (let p = start; p < end; p++) {
              const j = nIdx[p];
              const ex = rxi - mesh.restX[j];
              const ey = ryi - mesh.restY[j];
              const cAvg = 0.5 * (ci + rotCos[j]);
              const sAvg = 0.5 * (si + rotSin[j]);
              sumX += sx[j] + (cAvg * ex - sAvg * ey);
              sumY += sy[j] + (sAvg * ex + cAvg * ey);
            }
            sx[i] = sx[i] * (1 - 0.65) + (sumX / deg) * 0.65;
            sy[i] = sy[i] * (1 - 0.65) + (sumY / deg) * 0.65;
          }
        }
      }
    }

    // Прибавляем накопленные сдвиги кисти для неприколотых областей
    const pinMask = buildPinMask(mesh, pins);
    for (let i = 0; i < vCount; i++) {
      const m = pinMask[i];
      mesh.defU[i] = sx[i] * invIsoScaleX + mesh.sculptDU[i] * m;
      mesh.defV[i] = sy[i] + mesh.sculptDV[i] * m;
    }
  }

  function applySculptStroke(mesh, pins, startU, startV, deltaU, deltaV, radiusNorm) {
    const isoScaleX = mesh.isoScaleX;
    const pinMask = buildPinMask(mesh, pins);
    const sx = startU * isoScaleX;
    const sy = startV;
    const r = Math.max(0.04, radiusNorm);
    const movedSet = [];

    for (let i = 0; i < mesh.vCount; i++) {
      if (pinMask[i] <= 0.001) continue;
      const vx = mesh.defU[i] * isoScaleX;
      const vy = mesh.defV[i];
      const dist = Math.hypot(vx - sx, vy - sy);
      if (dist >= r) continue;

      const falloff = 0.5 * (1 + Math.cos(Math.PI * (dist / r)));
      const weight = falloff * pinMask[i];
      mesh.sculptDU[i] += deltaU * weight;
      mesh.sculptDV[i] += deltaV * weight;
      movedSet.push(i);
    }

    // Лёгкое сглаживание смещённых неприколотых вершин для предотвращения складок
    if (movedSet.length > 0) {
      const nStarts = mesh.neighborStarts;
      const nIdx = mesh.neighborIndices;
      const tmpU = new Float32Array(movedSet.length);
      const tmpV = new Float32Array(movedSet.length);

      for (let pass = 0; pass < 2; pass++) {
        for (let m = 0; m < movedSet.length; m++) {
          const i = movedSet[m];
          const start = nStarts[i], end = nStarts[i + 1];
          const deg = end - start;
          if (deg <= 0) {
            tmpU[m] = mesh.sculptDU[i];
            tmpV[m] = mesh.sculptDV[i];
            continue;
          }
          let avgU = 0, avgV = 0;
          for (let p = start; p < end; p++) {
            const j = nIdx[p];
            avgU += mesh.sculptDU[j];
            avgV += mesh.sculptDV[j];
          }
          avgU /= deg;
          avgV /= deg;
          const kSmooth = 0.22 * pinMask[i];
          tmpU[m] = mesh.sculptDU[i] * (1 - kSmooth) + avgU * kSmooth;
          tmpV[m] = mesh.sculptDV[i] * (1 - kSmooth) + avgV * kSmooth;
        }
        for (let m = 0; m < movedSet.length; m++) {
          const i = movedSet[m];
          mesh.sculptDU[i] = tmpU[m];
          mesh.sculptDV[i] = tmpV[m];
        }
      }
    }
  }

  function evaluateMeshAtRestUV(mesh, u, v) {
    const cu = clamp(u * mesh.cols, 0, mesh.cols - 1e-6);
    const rv = clamp(v * mesh.rows, 0, mesh.rows - 1e-6);
    const c0 = Math.floor(cu);
    const r0 = Math.floor(rv);
    const fx = cu - c0;
    const fy = rv - r0;

    const i00 = r0 * mesh.vxCount + c0;
    const i10 = i00 + 1;
    const i01 = i00 + mesh.vxCount;
    const i11 = i01 + 1;

    const outU = (1 - fx) * (1 - fy) * mesh.defU[i00] +
                 fx * (1 - fy) * mesh.defU[i10] +
                 (1 - fx) * fy * mesh.defU[i01] +
                 fx * fy * mesh.defU[i11];
    const outV = (1 - fx) * (1 - fy) * mesh.defV[i00] +
                 fx * (1 - fy) * mesh.defV[i10] +
                 (1 - fx) * fy * mesh.defV[i01] +
                 fx * fy * mesh.defV[i11];
    return { u: outU, v: outV };
  }

  // Нахождение rest-(u, v) по текущим деформированным координатам (uDef, vDef)
  function hitTestMeshDeformed(mesh, targetU, targetV) {
    const indices = mesh.indices;
    const defU = mesh.defU;
    const defV = mesh.defV;
    const restU = mesh.restU;
    const restV = mesh.restV;

    for (let t = 0; t < mesh.triCount; t++) {
      const i0 = indices[t * 3];
      const i1 = indices[t * 3 + 1];
      const i2 = indices[t * 3 + 2];

      const x0 = defU[i0], y0 = defV[i0];
      const x1 = defU[i1], y1 = defV[i1];
      const x2 = defU[i2], y2 = defV[i2];

      const den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(den) < 1e-10) continue;

      const b0 = ((y1 - y2) * (targetU - x2) + (x2 - x1) * (targetV - y2)) / den;
      const b1 = ((y2 - y0) * (targetU - x2) + (x0 - x2) * (targetV - y2)) / den;
      const b2 = 1 - b0 - b1;

      if (b0 >= -0.002 && b1 >= -0.002 && b2 >= -0.002) {
        return {
          hit: true,
          restU: clamp(b0 * restU[i0] + b1 * restU[i1] + b2 * restU[i2], 0, 1),
          restV: clamp(b0 * restV[i0] + b1 * restV[i1] + b2 * restV[i2], 0, 1)
        };
      }
    }
    return { hit: false, restU: clamp(targetU, 0, 1), restV: clamp(targetV, 0, 1) };
  }

  // =========================================================================
  // WEBGL РЕНДЕРЕР И CANVAS 2D FALLBACK
  // =========================================================================
  function createWebGLRenderer(canvas) {
    const gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true
    }) || canvas.getContext('experimental-webgl', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true
    });

    if (!gl) return null;

    const vsSrc = `
      attribute vec2 a_pos;
      attribute vec2 a_uv;
      uniform vec2 u_res;
      varying vec2 v_uv;
      void main() {
        vec2 clip = (a_pos / u_res) * 2.0 - 1.0;
        gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
        v_uv = a_uv;
      }
    `;
    const fsSrc = `
      precision mediump float;
      uniform sampler2D u_tex;
      uniform float u_alpha;
      varying vec2 v_uv;
      void main() {
        vec4 col = texture2D(u_tex, v_uv);
        gl_FragColor = vec4(col.rgb, col.a * u_alpha);
      }
    `;

    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    }

    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return null;
    }

    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    const uvLoc = gl.getAttribLocation(prog, 'a_uv');
    const resLoc = gl.getUniformLocation(prog, 'u_res');
    const texLoc = gl.getUniformLocation(prog, 'u_tex');
    const alphaLoc = gl.getUniformLocation(prog, 'u_alpha');

    const posBuf = gl.createBuffer();
    const uvBuf = gl.createBuffer();
    const idxBuf = gl.createBuffer();
    const texture = gl.createTexture();

    const maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    let posScratch = null;
    let uvScratch = null;
    let uploadedIndexCount = 0;

    return {
      isWebGL: true,
      maxTexSize,
      setImage(source) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      },
      uploadTopology(mesh) {
        uvScratch = new Float32Array(mesh.vCount * 2);
        posScratch = new Float32Array(mesh.vCount * 2);
        for (let i = 0; i < mesh.vCount; i++) {
          uvScratch[i * 2] = mesh.restU[i];
          uvScratch[i * 2 + 1] = mesh.restV[i];
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
        gl.bufferData(gl.ARRAY_BUFFER, uvScratch, gl.STATIC_DRAW);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
        uploadedIndexCount = mesh.indices.length;
      },
      draw(mesh, widthPx, heightPx, mapPoint, alpha) {
        if (!uploadedIndexCount || !posScratch) return;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

        gl.useProgram(prog);
        gl.uniform2f(resLoc, widthPx, heightPx);
        gl.uniform1f(alphaLoc, alpha != null ? alpha : 1);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(texLoc, 0);

        const tmpPt = { x: 0, y: 0 };
        for (let i = 0; i < mesh.vCount; i++) {
          mapPoint(mesh.defU[i], mesh.defV[i], tmpPt);
          posScratch[i * 2] = tmpPt.x;
          posScratch[i * 2 + 1] = tmpPt.y;
        }

        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferData(gl.ARRAY_BUFFER, posScratch, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
        gl.enableVertexAttribArray(uvLoc);
        gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
        gl.drawElements(gl.TRIANGLES, uploadedIndexCount, gl.UNSIGNED_SHORT, 0);
      },
      destroy() {
        try {
          gl.deleteTexture(texture);
          gl.deleteBuffer(posBuf);
          gl.deleteBuffer(uvBuf);
          gl.deleteBuffer(idxBuf);
          gl.deleteProgram(prog);
          gl.deleteShader(vs);
          gl.deleteShader(fs);
        } catch (e) {}
      }
    };
  }

  function renderMeshCanvas2DFallback(ctx, imgSource, mesh, mapPoint, alpha) {
    const srcW = imgSource.width || imgSource.naturalWidth;
    const srcH = imgSource.height || imgSource.naturalHeight;
    const indices = mesh.indices;
    const restU = mesh.restU;
    const restV = mesh.restV;
    const defU = mesh.defU;
    const defV = mesh.defV;
    const pt0 = { x: 0, y: 0 };
    const pt1 = { x: 0, y: 0 };
    const pt2 = { x: 0, y: 0 };

    ctx.save();
    ctx.globalAlpha = alpha != null ? alpha : 1;
    ctx.imageSmoothingEnabled = true;

    for (let t = 0; t < mesh.triCount; t++) {
      const i0 = indices[t * 3];
      const i1 = indices[t * 3 + 1];
      const i2 = indices[t * 3 + 2];

      mapPoint(defU[i0], defV[i0], pt0);
      mapPoint(defU[i1], defV[i1], pt1);
      mapPoint(defU[i2], defV[i2], pt2);
      const x0 = pt0.x, y0 = pt0.y;
      const x1 = pt1.x, y1 = pt1.y;
      const x2 = pt2.x, y2 = pt2.y;

      const u0 = restU[i0] * srcW, v0 = restV[i0] * srcH;
      const u1 = restU[i1] * srcW, v1 = restV[i1] * srcH;
      const u2 = restU[i2] * srcW, v2 = restV[i2] * srcH;

      const den = u0 * (v1 - v2) - v0 * (u1 - u2) + (u1 * v2 - u2 * v1);
      if (Math.abs(den) < 1e-6) continue;

      const a = (x0 * (v1 - v2) - v0 * (x1 - x2) + (x1 * v2 - x2 * v1)) / den;
      const b = (y0 * (v1 - v2) - v0 * (y1 - y2) + (y1 * v2 - y2 * v1)) / den;
      const c = (u0 * (x1 - x2) - x0 * (u1 - u2) + (u1 * x2 - u2 * x1)) / den;
      const d = (u0 * (y1 - y2) - y0 * (u1 - u2) + (u1 * y2 - u2 * y1)) / den;
      const e = (u0 * (v1 * x2 - v2 * x1) - v0 * (u1 * x2 - u2 * x1) + x0 * (u1 * v2 - u2 * v1)) / den;
      const f = (u0 * (v1 * y2 - v2 * y1) - v0 * (u1 * y2 - u2 * y1) + y0 * (u1 * v2 - u2 * v1)) / den;

      const cx = (x0 + x1 + x2) / 3;
      const cy = (y0 + y1 + y2) / 3;
      const expand = (x, y) => {
        const dx = x - cx, dy = y - cy;
        const len = Math.hypot(dx, dy) || 1;
        return [x + (dx / len) * 0.45, y + (dy / len) * 0.45];
      };
      const p0 = expand(x0, y0);
      const p1 = expand(x1, y1);
      const p2 = expand(x2, y2);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.closePath();
      ctx.clip();
      ctx.transform(a, b, c, d, e, f);
      ctx.drawImage(imgSource, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  // =========================================================================
  // ГЕОГРАФИЧЕСКИЙ ПЕРЕСЧЁТ ГРАНИЦ ПОСЛЕ ДЕФОРМАЦИИ
  // =========================================================================
  function computeTransformedGeo(sourceGeo, bboxNorm) {
    if (!sourceGeo) return null;
    const minU = bboxNorm.minU;
    const maxU = bboxNorm.maxU;
    const minV = bboxNorm.minV;
    const maxV = bboxNorm.maxV;
    const spanU = Math.max(1e-4, maxU - minU);
    const spanV = Math.max(1e-4, maxV - minV);

    if (sourceGeo.center && sourceGeo.widthMeters && sourceGeo.heightMeters) {
      const mPerDegLat = 111320;
      const latRad = sourceGeo.center.lat * Math.PI / 180;
      const mPerDegLng = mPerDegLat * (Math.cos(latRad) || 0.00001);

      const shiftRightM = (((minU + maxU) / 2) - 0.5) * sourceGeo.widthMeters;
      const shiftUpM = (0.5 - ((minV + maxV) / 2)) * sourceGeo.heightMeters;

      const rotRad = (sourceGeo.rotation || 0) * Math.PI / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);

      const worldDx = shiftRightM * cosR + shiftUpM * sinR;
      const worldDy = -shiftRightM * sinR + shiftUpM * cosR;

      const newLat = sourceGeo.center.lat + worldDy / mPerDegLat;
      const newLng = sourceGeo.center.lng + worldDx / mPerDegLng;
      const newCenter = (typeof L !== 'undefined' && L.latLng)
        ? L.latLng(newLat, newLng)
        : { lat: newLat, lng: newLng };

      const newWidthMeters = Math.max(20, Math.round(sourceGeo.widthMeters * spanU));
      const newHeightMeters = Math.max(20, Math.round(sourceGeo.heightMeters * spanV));

      const dLat = (newHeightMeters / 2) / mPerDegLat;
      const dLng = (newWidthMeters / 2) / (mPerDegLat * (Math.cos(newLat * Math.PI / 180) || 0.00001));

      return {
        center: newCenter,
        widthMeters: newWidthMeters,
        heightMeters: newHeightMeters,
        rotation: sourceGeo.rotation || 0,
        bounds: [
          [newLat - dLat, newLng - dLng],
          [newLat + dLat, newLng + dLng]
        ]
      };
    }

    if (Array.isArray(sourceGeo.bounds) && sourceGeo.bounds.length === 2) {
      const s = sourceGeo.bounds[0][0], w = sourceGeo.bounds[0][1];
      const n = sourceGeo.bounds[1][0], e = sourceGeo.bounds[1][1];
      const latSpan = n - s;
      const lngSpan = e - w;
      const newW = w + minU * lngSpan;
      const newE = w + maxU * lngSpan;
      const newN = n - minV * latSpan;
      const newS = n - maxV * latSpan;
      const cLat = (newN + newS) / 2;
      const cLng = (newW + newE) / 2;
      const mPerDegLat = 111320;
      const mPerDegLng = mPerDegLat * (Math.cos(cLat * Math.PI / 180) || 0.00001);
      return {
        center: (typeof L !== 'undefined' && L.latLng) ? L.latLng(cLat, cLng) : { lat: cLat, lng: cLng },
        widthMeters: Math.max(20, Math.round(Math.abs(newE - newW) * mPerDegLng)),
        heightMeters: Math.max(20, Math.round(Math.abs(newN - newS) * mPerDegLat)),
        rotation: 0,
        bounds: [[newS, newW], [newN, newE]]
      };
    }

    return null;
  }

  // =========================================================================
  // КОНТРОЛЛЕР МОДУЛЯ
  // =========================================================================
  let domInited = false;
  let els = {};

  const state = {
    isOpen: false,
    limits: getDeviceLimits(),
    name: 'Деформированная карта',
    overlayId: null,
    sourceGeo: null,
    onExport: null,
    onClose: null,

    origCanvas: null,
    previewCanvas: null,
    origWidth: 0,
    origHeight: 0,
    previewWidth: 0,
    previewHeight: 0,

    targetPolygons: 288,
    mesh: null,
    pins: [],
    selectedPinId: null,
    nextPinSeq: 1,

    tool: 'pin', // 'pin' | 'brush' | 'erase' | 'pan'
    showMesh: true,
    rigidity: 0.45,
    opacity: 0.82,
    mapSync: false,
    brushRadiusNorm: 0.24,
    brushHoverNorm: null,

    viewScale: 1,
    viewPanX: 0,
    viewPanY: 0,
    viewW: 1,
    viewH: 1,
    dpr: 1,

    glRenderer: null,
    useCanvasFallback: false,

    history: [],
    historyIndex: -1,
    renderRaf: 0,
    sourceObjectUrl: null,
    onMapViewChange: null,
    pendingInitCorners: null
  };

  function createSizedCanvasFromSource(src, maxDim, maxPixels) {
    const sw = src.naturalWidth || src.videoWidth || src.width;
    const sh = src.naturalHeight || src.videoHeight || src.height;
    if (!sw || !sh) throw new Error('Некорректный размер изображения');

    let scale = 1;
    if (maxDim && Math.max(sw, sh) > maxDim) {
      scale = Math.min(scale, maxDim / Math.max(sw, sh));
    }
    if (maxPixels && sw * sh * scale * scale > maxPixels) {
      scale = Math.min(scale, Math.sqrt(maxPixels / (sw * sh)));
    }

    const dw = Math.max(1, Math.round(sw * scale));
    const dh = Math.max(1, Math.round(sh * scale));
    const c = document.createElement('canvas');
    c.width = dw;
    c.height = dh;
    const ctx = c.getContext('2d');
    ctx.drawImage(src, 0, 0, sw, sh, 0, 0, dw, dh);
    return c;
  }

  async function decodeInputToSource(opts) {
    if (opts.canvas) return opts.canvas;
    if (opts.imageElement) return opts.imageElement;

    let blob = opts.blob || null;
    let url = opts.url || opts.dataUrl || null;

    if (!blob && opts.overlayItem) {
      const it = opts.overlayItem;
      if (it.blob instanceof Blob) blob = it.blob;
      else if (it.overviewBlob instanceof Blob) blob = it.overviewBlob;
      else if (it.dataUrl) url = it.dataUrl;
    }

    if (blob instanceof Blob) {
      if (state.sourceObjectUrl) {
        URL.revokeObjectURL(state.sourceObjectUrl);
        state.sourceObjectUrl = null;
      }
      state.sourceObjectUrl = URL.createObjectURL(blob);
      url = state.sourceObjectUrl;
    }

    if (!url) return null;

    return await new Promise((resolve, reject) => {
      const img = new Image();
      if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Не удалось загрузить изображение для деформации'));
      img.src = url;
    });
  }

  function snapshotHistory() {
    if (!state.mesh) return;
    const snap = {
      targetPolygons: state.targetPolygons,
      pins: state.pins.map(p => Object.assign({}, p)),
      sculptDU: new Float32Array(state.mesh.sculptDU),
      sculptDV: new Float32Array(state.mesh.sculptDV)
    };
    if (state.historyIndex < state.history.length - 1) {
      state.history = state.history.slice(0, state.historyIndex + 1);
    }
    state.history.push(snap);
    if (state.history.length > state.limits.maxHistory) {
      state.history.shift();
    }
    state.historyIndex = state.history.length - 1;
    updateHeaderUI();
  }

  function applyHistorySnapshot(snap) {
    if (!snap || !state.origCanvas) return;
    state.targetPolygons = snap.targetPolygons;
    state.pins = snap.pins.map(p => Object.assign({}, p));
    state.selectedPinId = null;

    const spec = computeGridForPolygons(
      state.targetPolygons,
      state.origWidth,
      state.origHeight,
      state.limits
    );
    state.mesh = buildMeshData(spec.cols, spec.rows, state.origWidth / state.origHeight);
    if (snap.sculptDU.length === state.mesh.vCount) {
      state.mesh.sculptDU.set(snap.sculptDU);
      state.mesh.sculptDV.set(snap.sculptDV);
    }

    if (state.glRenderer) {
      state.glRenderer.uploadTopology(state.mesh);
    }
    solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
    syncControlsUI();
    updateHeaderUI();
    scheduleRender();
  }

  function undo() {
    if (state.historyIndex <= 0) return;
    state.historyIndex--;
    applyHistorySnapshot(state.history[state.historyIndex]);
  }

  function redo() {
    if (state.historyIndex >= state.history.length - 1) return;
    state.historyIndex++;
    applyHistorySnapshot(state.history[state.historyIndex]);
  }

  function rebuildMeshKeepEdits(newTargetPolygons, recordHistory) {
    if (!state.origCanvas) return;
    const prevMesh = state.mesh;
    const clamped = clamp(Math.round(newTargetPolygons), state.limits.minPolygons, state.limits.maxPolygons);
    state.targetPolygons = clamped;

    const spec = computeGridForPolygons(clamped, state.origWidth, state.origHeight, state.limits);
    const nextMesh = buildMeshData(spec.cols, spec.rows, state.origWidth / state.origHeight);

    // Переносим кистевую деформацию на новую плотность сетки без потерь
    if (prevMesh && prevMesh.sculptDU) {
      for (let i = 0; i < nextMesh.vCount; i++) {
        const u = nextMesh.restU[i];
        const v = nextMesh.restV[i];
        const cu = clamp(u * prevMesh.cols, 0, prevMesh.cols - 1e-6);
        const rv = clamp(v * prevMesh.rows, 0, prevMesh.rows - 1e-6);
        const c0 = Math.floor(cu), r0 = Math.floor(rv);
        const fx = cu - c0, fy = rv - r0;
        const i00 = r0 * prevMesh.vxCount + c0;
        const i10 = i00 + 1;
        const i01 = i00 + prevMesh.vxCount;
        const i11 = i01 + 1;
        nextMesh.sculptDU[i] = (1 - fx) * (1 - fy) * prevMesh.sculptDU[i00] + fx * (1 - fy) * prevMesh.sculptDU[i10] +
                               (1 - fx) * fy * prevMesh.sculptDU[i01] + fx * fy * prevMesh.sculptDU[i11];
        nextMesh.sculptDV[i] = (1 - fx) * (1 - fy) * prevMesh.sculptDV[i00] + fx * (1 - fy) * prevMesh.sculptDV[i10] +
                               (1 - fx) * fy * prevMesh.sculptDV[i01] + fx * fy * prevMesh.sculptDV[i11];
      }
    }

    state.mesh = nextMesh;
    if (state.glRenderer) {
      state.glRenderer.uploadTopology(state.mesh);
    }
    solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
    if (recordHistory) snapshotHistory();
    syncControlsUI();
    updateHeaderUI();
    scheduleRender();
  }

  function normToLatLng(u, v, geo) {
    if (!geo || !geo.center) return null;
    const c = geo.center;
    const mLat = 111320;
    const mLng = mLat * (Math.cos(c.lat * Math.PI / 180) || 0.00001);
    const lx = (u - 0.5) * (geo.widthMeters || 1000);
    const ly = (0.5 - v) * (geo.heightMeters || 1000);
    const rad = (geo.rotation || 0) * Math.PI / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const worldDx = lx * cosR + ly * sinR;
    const worldDy = -lx * sinR + ly * cosR;
    return {
      lat: c.lat + worldDy / mLat,
      lng: c.lng + worldDx / mLng
    };
  }

  function latLngToNorm(lat, lng, geo) {
    if (!geo || !geo.center) return { u: 0.5, v: 0.5 };
    const c = geo.center;
    const mLat = 111320;
    const mLng = mLat * (Math.cos(c.lat * Math.PI / 180) || 0.00001);
    const worldDx = (lng - c.lng) * mLng;
    const worldDy = (lat - c.lat) * mLat;
    const rad = (geo.rotation || 0) * Math.PI / 180;
    const cosR = Math.cos(rad);
    const sinR = Math.sin(rad);
    const lx = worldDx * cosR - worldDy * sinR;
    const ly = worldDx * sinR + worldDy * cosR;
    return {
      u: 0.5 + lx / (geo.widthMeters || 1000),
      v: 0.5 - ly / (geo.heightMeters || 1000)
    };
  }

  function createDefaultSourceGeoForMap(imgW, imgH) {
    if (!WM.map) return null;
    const c = WM.map.getCenter();
    const b = WM.map.getBounds();
    const latSpanM = Math.abs(b.getNorth() - b.getSouth()) * 111320;
    const cosLat = Math.cos(c.lat * Math.PI / 180) || 0.00001;
    const lngSpanM = Math.abs(b.getEast() - b.getWest()) * 111320 * cosLat;
    const aspect = (imgW > 0 && imgH > 0) ? (imgW / imgH) : 1;
    let hM = Math.max(40, latSpanM * 0.65);
    let wM = hM * aspect;
    if (wM > lngSpanM * 0.75) {
      wM = Math.max(40, lngSpanM * 0.75);
      hM = wM / aspect;
    }
    return {
      center: { lat: c.lat, lng: c.lng },
      widthMeters: Math.max(40, Math.round(wM)),
      heightMeters: Math.max(40, Math.round(hM)),
      rotation: 0,
      bounds: null
    };
  }

  function getMapFrameProjection() {
    if (!state.mapSync || !WM.map || !state.sourceGeo || !state.sourceGeo.center || !els.viewport) return null;
    const geo = state.sourceGeo;
    const c = geo.center;
    const zoom = WM.map.getZoom();
    const scale = 256 * Math.pow(2, zoom);
    const mapRect = WM.map.getContainer().getBoundingClientRect();
    const vpRect = els.viewport.getBoundingClientRect();
    const topLeftLL = WM.map.containerPointToLatLng([0, 0]);
    const topLeftProj = WM.map.project(topLeftLL, zoom);

    const offX = (mapRect.left - vpRect.left) - topLeftProj.x;
    const offY = (mapRect.top - vpRect.top) - topLeftProj.y;

    const mLat = 111320;
    const mLng = mLat * (Math.cos(c.lat * Math.PI / 180) || 0.00001);
    const rad = (geo.rotation || 0) * Math.PI / 180;
    return {
      scale,
      offX,
      offY,
      cLat: c.lat,
      cLng: c.lng,
      mLat,
      mLng,
      cosR: Math.cos(rad),
      sinR: Math.sin(rad),
      wM: geo.widthMeters || 1000,
      hM: geo.heightMeters || 1000,
      vpLeft: vpRect.left,
      vpTop: vpRect.top,
      mapLeft: mapRect.left,
      mapTop: mapRect.top
    };
  }

  function makeNormToScreenMapper(fp) {
    if (fp) {
      const degToRad = Math.PI / 180;
      const fourPi = 4 * Math.PI;
      return (u, v, out) => {
        const lx = (u - 0.5) * fp.wM;
        const ly = (0.5 - v) * fp.hM;
        const worldDx = lx * fp.cosR + ly * fp.sinR;
        const worldDy = -lx * fp.sinR + ly * fp.cosR;
        const lat = clamp(fp.cLat + worldDy / fp.mLat, -85.051128, 85.051128);
        const lng = fp.cLng + worldDx / fp.mLng;
        const wx = ((lng + 180) / 360) * fp.scale;
        const sinLat = Math.sin(lat * degToRad);
        const wy = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / fourPi) * fp.scale;
        const res = out || { x: 0, y: 0 };
        res.x = wx + fp.offX;
        res.y = wy + fp.offY;
        return res;
      };
    }
    return (u, v, out) => {
      const res = out || { x: 0, y: 0 };
      res.x = state.viewPanX + u * state.origWidth * state.viewScale;
      res.y = state.viewPanY + v * state.origHeight * state.viewScale;
      return res;
    };
  }

  function fitViewToViewport() {
    if (!els.viewport || !state.origWidth || !state.origHeight) return;
    resizeCanvases();
    if (state.mapSync && WM.map && state.sourceGeo && state.sourceGeo.center && typeof L !== 'undefined') {
      const c0 = normToLatLng(0, 0, state.sourceGeo);
      const c1 = normToLatLng(1, 0, state.sourceGeo);
      const c2 = normToLatLng(1, 1, state.sourceGeo);
      const c3 = normToLatLng(0, 1, state.sourceGeo);
      const b = L.latLngBounds([[c0.lat, c0.lng], [c1.lat, c1.lng], [c2.lat, c2.lng], [c3.lat, c3.lng]]);
      WM.map.fitBounds(b, { padding: [44, 72], animate: false });
      scheduleRender();
      return;
    }
    const pad = 28;
    const sx = (state.viewW - pad * 2) / state.origWidth;
    const sy = (state.viewH - pad * 2) / state.origHeight;
    state.viewScale = Math.max(0.05, Math.min(sx, sy));
    state.viewPanX = (state.viewW - state.origWidth * state.viewScale) / 2;
    state.viewPanY = (state.viewH - state.origHeight * state.viewScale) / 2;
    scheduleRender();
  }

  function resizeCanvases() {
    if (!els.viewport || !els.glCanvas || !els.uiCanvas) return;
    const rect = els.viewport.getBoundingClientRect();
    state.viewW = Math.max(1, Math.round(rect.width));
    state.viewH = Math.max(1, Math.round(rect.height));
    state.dpr = Math.min(window.devicePixelRatio || 1, state.limits.isMobile ? 2 : 2.5);

    const pw = Math.max(1, Math.round(state.viewW * state.dpr));
    const ph = Math.max(1, Math.round(state.viewH * state.dpr));

    if (els.glCanvas.width !== pw || els.glCanvas.height !== ph) {
      els.glCanvas.width = pw;
      els.glCanvas.height = ph;
    }
    if (els.uiCanvas.width !== pw || els.uiCanvas.height !== ph) {
      els.uiCanvas.width = pw;
      els.uiCanvas.height = ph;
    }
  }

  function normToScreenPt(u, v) {
    const fp = getMapFrameProjection();
    return makeNormToScreenMapper(fp)(u, v);
  }

  function screenToNorm(sx, sy) {
    if (state.mapSync && WM.map && state.sourceGeo && state.sourceGeo.center && els.viewport) {
      const vpRect = els.viewport.getBoundingClientRect();
      const mapRect = WM.map.getContainer().getBoundingClientRect();
      const ll = WM.map.containerPointToLatLng([sx + vpRect.left - mapRect.left, sy + vpRect.top - mapRect.top]);
      return latLngToNorm(ll.lat, ll.lng, state.sourceGeo);
    }
    const denomW = (state.origWidth * state.viewScale) || 1;
    const denomH = (state.origHeight * state.viewScale) || 1;
    return {
      u: (sx - state.viewPanX) / denomW,
      v: (sy - state.viewPanY) / denomH
    };
  }

  function scheduleRender() {
    if (state.renderRaf) return;
    state.renderRaf = requestAnimationFrame(() => {
      state.renderRaf = 0;
      renderNow();
    });
  }

  function renderNow() {
    if (!state.isOpen || !state.mesh || !state.previewCanvas) return;

    const fp = getMapFrameProjection();
    const mapPoint = makeNormToScreenMapper(fp);
    const renderAlpha = state.mapSync ? state.opacity : 1.0;

    // 1. Рендер текстурированной сетки
    if (state.glRenderer && !state.useCanvasFallback) {
      state.glRenderer.draw(state.mesh, state.viewW, state.viewH, mapPoint, renderAlpha);
    } else if (els.glCanvas) {
      const ctx2d = els.glCanvas.getContext('2d');
      if (ctx2d) {
        ctx2d.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        ctx2d.clearRect(0, 0, state.viewW, state.viewH);
        renderMeshCanvas2DFallback(ctx2d, state.previewCanvas, state.mesh, mapPoint, renderAlpha);
      }
    }

    // 2. Рендер сетки полигонов, булавок и кисти поверх
    const ctx = els.uiCanvas ? els.uiCanvas.getContext('2d') : null;
    if (!ctx) return;

    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.clearRect(0, 0, state.viewW, state.viewH);

    const mesh = state.mesh;
    const pt0 = { x: 0, y: 0 }, pt1 = { x: 0, y: 0 }, pt2 = { x: 0, y: 0 }, pt3 = { x: 0, y: 0 };

    if (state.showMesh) {
      ctx.save();
      ctx.strokeStyle = state.mapSync ? 'rgba(14, 165, 233, 0.52)' : 'rgba(56, 189, 248, 0.36)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const idx = mesh.indices;
      for (let t = 0; t < mesh.triCount; t++) {
        const i0 = idx[t * 3];
        const i1 = idx[t * 3 + 1];
        const i2 = idx[t * 3 + 2];
        mapPoint(mesh.defU[i0], mesh.defV[i0], pt0);
        mapPoint(mesh.defU[i1], mesh.defV[i1], pt1);
        mapPoint(mesh.defU[i2], mesh.defV[i2], pt2);
        ctx.moveTo(pt0.x, pt0.y);
        ctx.lineTo(pt1.x, pt1.y);
        ctx.lineTo(pt2.x, pt2.y);
        ctx.closePath();
      }
      ctx.stroke();

      // Пунктирная рамка исходных границ
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = state.mapSync ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.25)';
      mapPoint(0, 0, pt0);
      mapPoint(1, 0, pt1);
      mapPoint(1, 1, pt2);
      mapPoint(0, 1, pt3);
      ctx.beginPath();
      ctx.moveTo(pt0.x, pt0.y);
      ctx.lineTo(pt1.x, pt1.y);
      ctx.lineTo(pt2.x, pt2.y);
      ctx.lineTo(pt3.x, pt3.y);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Отображение радиуса кисти «Тянуть неприколотое»
    if (state.tool === 'brush' && state.brushHoverNorm) {
      mapPoint(state.brushHoverNorm.u, state.brushHoverNorm.v, pt0);
      mapPoint(state.brushHoverNorm.u, state.brushHoverNorm.v + state.brushRadiusNorm, pt1);
      const rPx = Math.hypot(pt1.x - pt0.x, pt1.y - pt0.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt0.x, pt0.y, Math.max(8, rPx), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.fillStyle = 'rgba(250, 204, 21, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Булавки (📌)
    for (let k = 0; k < state.pins.length; k++) {
      const pin = state.pins[k];
      mapPoint(pin.restU, pin.restV, pt0);
      mapPoint(pin.targetU, pin.targetV, pt1);
      const rx = pt0.x, ry = pt0.y;
      const tx = pt1.x, ty = pt1.y;
      const isSelected = pin.id === state.selectedPinId;

      // Линия смещения булавки от исходного места
      if (Math.hypot(tx - rx, ty - ry) > 2) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(tx, ty);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(rx, ry, 3, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.fill();
        ctx.restore();
      }

      const outerR = isSelected ? 12 : 10;
      ctx.save();
      // Внешнее кольцо
      ctx.beginPath();
      ctx.arc(tx, ty, outerR, 0, Math.PI * 2);
      if (pin.locked) {
        ctx.fillStyle = '#ef4444';
      } else if (isSelected) {
        ctx.fillStyle = '#f59e0b';
      } else {
        ctx.fillStyle = '#0284c7';
      }
      ctx.fill();
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Точный центр-игла
      ctx.beginPath();
      ctx.arc(tx, ty, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Значок замка поверх приколотой булавки
      if (pin.locked) {
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('🔒', tx, ty - outerR - 2);
      }
      ctx.restore();
    }
  }

  function findPinNearScreen(sx, sy, radiusPx) {
    let best = null;
    let bestDist = radiusPx;
    const fp = getMapFrameProjection();
    const mapPoint = makeNormToScreenMapper(fp);
    const pt = { x: 0, y: 0 };
    for (let i = 0; i < state.pins.length; i++) {
      const p = state.pins[i];
      mapPoint(p.targetU, p.targetV, pt);
      const d = Math.hypot(pt.x - sx, pt.y - sy);
      if (d <= bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  function addPinAtScreen(sx, sy) {
    if (!state.mesh) return null;
    if (state.pins.length >= state.limits.maxPins) {
      notifyToast(`⚠️ Достигнут лимит булавок (${state.limits.maxPins} для ${state.limits.label})`);
      return null;
    }

    const n = screenToNorm(sx, sy);
    const hit = hitTestMeshDeformed(state.mesh, n.u, n.v);
    if (!hit.hit) {
      notifyToast('📌 Ставьте булавки внутри границ изображения');
      return null;
    }

    // При установке булавки на уже деформированную кистью точку фиксируем текущую позицию без скачка
    const curPos = evaluateMeshAtRestUV(state.mesh, hit.restU, hit.restV);
    const pin = {
      id: 'pin_' + (state.nextPinSeq++),
      restU: hit.restU,
      restV: hit.restV,
      targetU: curPos.u,
      targetV: curPos.v,
      locked: false
    };

    state.pins.push(pin);
    state.selectedPinId = pin.id;
    solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
    snapshotHistory();
    updateHeaderUI();
    updatePinBarUI();
    scheduleRender();
    return pin;
  }

  function removePinById(pinId) {
    const idx = state.pins.findIndex(p => p.id === pinId);
    if (idx === -1) return;
    state.pins.splice(idx, 1);
    if (state.selectedPinId === pinId) state.selectedPinId = null;
    solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
    snapshotHistory();
    updateHeaderUI();
    updatePinBarUI();
    scheduleRender();
  }

  function pinFourCorners() {
    if (!state.mesh) return;
    const corners = [
      { u: 0.02, v: 0.02 },
      { u: 0.98, v: 0.02 },
      { u: 0.98, v: 0.98 },
      { u: 0.02, v: 0.98 }
    ];
    let added = 0;
    for (let i = 0; i < corners.length; i++) {
      if (state.pins.length >= state.limits.maxPins) break;
      const c = corners[i];
      const dup = state.pins.some(p => Math.hypot(p.restU - c.u, p.restV - c.v) < 0.05);
      if (dup) continue;
      const curPos = evaluateMeshAtRestUV(state.mesh, c.u, c.v);
      state.pins.push({
        id: 'pin_' + (state.nextPinSeq++),
        restU: c.u,
        restV: c.v,
        targetU: curPos.u,
        targetV: curPos.v,
        locked: true
      });
      added++;
    }
    if (added > 0) {
      solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
      snapshotHistory();
      updateHeaderUI();
      updatePinBarUI();
      scheduleRender();
      notifyToast(`📌 Приколото углов: ${added}`);
    } else {
      notifyToast('Углы уже приколоты или достигнут лимит булавок');
    }
  }

  function resetDeformationOnly() {
    if (!state.mesh) return;
    state.mesh.sculptDU.fill(0);
    state.mesh.sculptDV.fill(0);
    state.pins.forEach(p => {
      p.targetU = p.restU;
      p.targetV = p.restV;
    });
    solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
    snapshotHistory();
    updatePinBarUI();
    scheduleRender();
    notifyToast('🧹 Искажение сброшено, булавки сохранены');
  }

  function clearAllPinsAndWarp() {
    if (!state.mesh) return;
    state.pins = [];
    state.selectedPinId = null;
    state.mesh.sculptDU.fill(0);
    state.mesh.sculptDV.fill(0);
    solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
    snapshotHistory();
    updateHeaderUI();
    updatePinBarUI();
    scheduleRender();
    notifyToast('↺ Все булавки и искажения очищены');
  }

  // =========================================================================
  // ЭКСПОРТ РЕЗУЛЬТАТА В ПОЛНОМ РАЗРЕШЕНИИ
  // =========================================================================
  async function renderExportPayload() {
    if (!state.origCanvas || !state.mesh) {
      throw new Error('Нет изображения для экспорта');
    }

    const mesh = state.mesh;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let i = 0; i < mesh.vCount; i++) {
      const u = mesh.defU[i];
      const v = mesh.defV[i];
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    // Запас 2px на сглаживание краёв
    const padU = 2 / Math.max(1, state.origWidth);
    const padV = 2 / Math.max(1, state.origHeight);
    minU -= padU;
    maxU += padU;
    minV -= padV;
    maxV += padV;

    const spanU = Math.max(1e-4, maxU - minU);
    const spanV = Math.max(1e-4, maxV - minV);

    let outW = Math.max(2, Math.round(spanU * state.origWidth));
    let outH = Math.max(2, Math.round(spanV * state.origHeight));

    const maxDim = state.limits.maxExportDim;
    const maxPx = maxDim * maxDim;
    if (Math.max(outW, outH) > maxDim || outW * outH > maxPx) {
      const scale = Math.min(maxDim / Math.max(outW, outH), Math.sqrt(maxPx / (outW * outH)));
      outW = Math.max(2, Math.round(outW * scale));
      outH = Math.max(2, Math.round(outH * scale));
    }

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = outW;
    exportCanvas.height = outH;

    const mapPointExport = (u, v, out) => {
      const res = out || { x: 0, y: 0 };
      res.x = ((u - minU) / spanU) * outW;
      res.y = ((v - minV) / spanV) * outH;
      return res;
    };

    let rendered = false;
    const glExp = createWebGLRenderer(exportCanvas);
    if (glExp) {
      try {
        const texSrc = Math.max(state.origWidth, state.origHeight) > glExp.maxTexSize
          ? createSizedCanvasFromSource(state.origCanvas, glExp.maxTexSize, glExp.maxTexSize * glExp.maxTexSize)
          : state.origCanvas;
        glExp.setImage(texSrc);
        glExp.uploadTopology(mesh);
        glExp.draw(mesh, outW, outH, mapPointExport, 1.0);
        rendered = true;
      } catch (e) {
        rendered = false;
      } finally {
        glExp.destroy();
      }
    }

    if (!rendered) {
      const ctx2d = exportCanvas.getContext('2d');
      ctx2d.clearRect(0, 0, outW, outH);
      renderMeshCanvas2DFallback(ctx2d, state.origCanvas, mesh, mapPointExport, 1.0);
    }

    const blob = await new Promise((resolve, reject) => {
      exportCanvas.toBlob(b => {
        if (b) resolve(b);
        else reject(new Error('Не удалось сформировать PNG'));
      }, 'image/png');
    });

    const bboxNorm = { minU, minV, maxU, maxV };
    const geo = computeTransformedGeo(state.sourceGeo, bboxNorm);

    return {
      blob,
      width: outW,
      height: outH,
      origWidth: state.origWidth,
      origHeight: state.origHeight,
      name: state.name,
      overlayId: state.overlayId,
      polygonCount: mesh.triCount,
      pinsCount: state.pins.length,
      bboxNorm,
      center: geo ? geo.center : null,
      widthMeters: geo ? geo.widthMeters : null,
      heightMeters: geo ? geo.heightMeters : null,
      rotation: geo ? geo.rotation : 0,
      bounds: geo ? geo.bounds : null,
      deviceProfile: state.limits.profile
    };
  }

  // =========================================================================
  // СОБЫТИЯ POINTER (МЫШЬ + МУЛЬТИТАЧ)
  // =========================================================================
  function bindViewportInteractions() {
    const activePointers = new Map();
    let mode = null; // 'pin-drag' | 'brush' | 'pan' | 'pinch'
    let dragPin = null;
    let lastClientX = 0;
    let lastClientY = 0;
    let pinchLastDist = 0;
    let pinchLastMidX = 0;
    let pinchLastMidY = 0;
    let pinchZoomAccum = 0;
    let brushMoved = false;
    let pinMoved = false;

    const getLocalPos = (clientX, clientY) => {
      const rect = els.uiCanvas.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    els.uiCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

    els.uiCanvas.addEventListener('pointerdown', (e) => {
      if (!state.isOpen || !state.mesh) return;
      e.preventDefault();
      try { els.uiCanvas.setPointerCapture(e.pointerId); } catch (err) {}

      const pt = getLocalPos(e.clientX, e.clientY);
      activePointers.set(e.pointerId, pt);

      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        mode = 'pinch';
        dragPin = null;
        pinchZoomAccum = 0;
        pinchLastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        pinchLastMidX = (pts[0].x + pts[1].x) / 2;
        pinchLastMidY = (pts[0].y + pts[1].y) / 2;
        return;
      }

      if (activePointers.size > 2) return;

      lastClientX = e.clientX;
      lastClientY = e.clientY;

      // Правая / средняя кнопка мыши или инструмент «Обзор» -> панорамирование
      if (e.button === 1 || e.button === 2 || state.tool === 'pan') {
        mode = 'pan';
        return;
      }

      const hitRadius = state.limits.isMobile ? 22 : 15;
      const hitPin = findPinNearScreen(pt.x, pt.y, hitRadius);

      if (state.tool === 'erase') {
        if (hitPin) {
          removePinById(hitPin.id);
        }
        return;
      }

      if (state.tool === 'pin') {
        if (hitPin) {
          state.selectedPinId = hitPin.id;
          updatePinBarUI();
          scheduleRender();
          if (!hitPin.locked) {
            mode = 'pin-drag';
            dragPin = hitPin;
            pinMoved = false;
          } else {
            notifyToast('🔒 Булавка закреплена. Разблокируйте её на панели снизу, чтобы двигать.');
          }
        } else {
          const created = addPinAtScreen(pt.x, pt.y);
          if (created) {
            mode = 'pin-drag';
            dragPin = created;
            pinMoved = false;
          }
        }
        return;
      }

      if (state.tool === 'brush') {
        if (hitPin) {
          state.selectedPinId = hitPin.id;
          updatePinBarUI();
          scheduleRender();
          notifyToast('📌 Эта точка приколота булавкой! Тяните область без булавок.');
          return;
        }
        mode = 'brush';
        brushMoved = false;
        state.brushHoverNorm = screenToNorm(pt.x, pt.y);
        scheduleRender();
      }
    });

    els.uiCanvas.addEventListener('pointermove', (e) => {
      if (!state.isOpen || !state.mesh) return;
      const pt = getLocalPos(e.clientX, e.clientY);

      if (state.tool === 'brush' && !activePointers.size) {
        state.brushHoverNorm = screenToNorm(pt.x, pt.y);
        scheduleRender();
      }

      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, pt);

      if (mode === 'pinch' && activePointers.size >= 2) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const factor = dist / pinchLastDist;

        if (state.mapSync && WM.map && els.viewport) {
          const dPanX = midX - pinchLastMidX;
          const dPanY = midY - pinchLastMidY;
          if (Math.abs(dPanX) > 0.2 || Math.abs(dPanY) > 0.2) {
            WM.map.panBy([-dPanX, -dPanY], { animate: false });
          }
          pinchZoomAccum += Math.log2(Math.max(0.1, factor));
          if (Math.abs(pinchZoomAccum) >= 0.45) {
            const stepZ = pinchZoomAccum > 0 ? 1 : -1;
            pinchZoomAccum = 0;
            const vpRect = els.viewport.getBoundingClientRect();
            const mapRect = WM.map.getContainer().getBoundingClientRect();
            const midLL = WM.map.containerPointToLatLng([midX + vpRect.left - mapRect.left, midY + vpRect.top - mapRect.top]);
            const nextZ = clamp(WM.map.getZoom() + stepZ, WM.map.getMinZoom(), WM.map.getMaxZoom());
            if (nextZ !== WM.map.getZoom()) {
              WM.map.setZoomAround(midLL, nextZ, { animate: false });
            }
          }
        } else {
          const nextScale = clamp(state.viewScale * factor, 0.05, 25);
          const appliedFactor = nextScale / state.viewScale;

          state.viewPanX = midX - (midX - state.viewPanX) * appliedFactor + (midX - pinchLastMidX);
          state.viewPanY = midY - (midY - state.viewPanY) * appliedFactor + (midY - pinchLastMidY);
          state.viewScale = nextScale;
        }

        pinchLastDist = dist;
        pinchLastMidX = midX;
        pinchLastMidY = midY;
        scheduleRender();
        return;
      }

      const dx = e.clientX - lastClientX;
      const dy = e.clientY - lastClientY;
      lastClientX = e.clientX;
      lastClientY = e.clientY;

      if (mode === 'pan') {
        if (state.mapSync && WM.map) {
          WM.map.panBy([-dx, -dy], { animate: false });
        } else {
          state.viewPanX += dx;
          state.viewPanY += dy;
        }
        scheduleRender();
        return;
      }

      if (mode === 'pin-drag' && dragPin) {
        const n = screenToNorm(pt.x, pt.y);
        if (Math.hypot(dx, dy) > 0.5) pinMoved = true;
        dragPin.targetU = n.u;
        dragPin.targetV = n.v;
        solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
        updatePinBarUI();
        scheduleRender();
        return;
      }

      if (mode === 'brush') {
        const n = screenToNorm(pt.x, pt.y);
        const nPrev = screenToNorm(pt.x - dx, pt.y - dy);
        state.brushHoverNorm = n;
        const du = n.u - nPrev.u;
        const dv = n.v - nPrev.v;
        if (Math.abs(du) > 1e-6 || Math.abs(dv) > 1e-6) {
          brushMoved = true;
          applySculptStroke(state.mesh, state.pins, n.u, n.v, du, dv, state.brushRadiusNorm);
          solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
          scheduleRender();
        }
      }
    });

    const endPointer = (e) => {
      activePointers.delete(e.pointerId);
      try { els.uiCanvas.releasePointerCapture(e.pointerId); } catch (err) {}

      if (mode === 'pin-drag' && dragPin) {
        if (pinMoved) snapshotHistory();
        dragPin = null;
        pinMoved = false;
        mode = null;
      } else if (mode === 'brush') {
        if (brushMoved) snapshotHistory();
        brushMoved = false;
        mode = null;
      } else if (activePointers.size < 2 && mode === 'pinch') {
        mode = null;
      } else if (activePointers.size === 0) {
        mode = null;
      }
    };

    els.uiCanvas.addEventListener('pointerup', endPointer);
    els.uiCanvas.addEventListener('pointercancel', endPointer);
    els.uiCanvas.addEventListener('pointerleave', () => {
      if (state.tool === 'brush' && !activePointers.size) {
        state.brushHoverNorm = null;
        scheduleRender();
      }
    });

    els.uiCanvas.addEventListener('wheel', (e) => {
      if (!state.isOpen || !state.mesh) return;
      e.preventDefault();
      const pt = getLocalPos(e.clientX, e.clientY);
      if (state.mapSync && WM.map && els.viewport) {
        const vpRect = els.viewport.getBoundingClientRect();
        const mapRect = WM.map.getContainer().getBoundingClientRect();
        const ll = WM.map.containerPointToLatLng([pt.x + vpRect.left - mapRect.left, pt.y + vpRect.top - mapRect.top]);
        const curZ = WM.map.getZoom();
        const nextZ = clamp(curZ + (e.deltaY < 0 ? 1 : -1), WM.map.getMinZoom(), WM.map.getMaxZoom());
        if (nextZ !== curZ) {
          WM.map.setZoomAround(ll, nextZ, { animate: false });
        }
      } else {
        const factor = e.deltaY < 0 ? 1.12 : (1 / 1.12);
        const nextScale = clamp(state.viewScale * factor, 0.05, 25);
        const applied = nextScale / state.viewScale;
        state.viewPanX = pt.x - (pt.x - state.viewPanX) * applied;
        state.viewPanY = pt.y - (pt.y - state.viewPanY) * applied;
        state.viewScale = nextScale;
      }
      scheduleRender();
    }, { passive: false });
  }

  // =========================================================================
  // СОЗДАНИЕ И ОБНОВЛЕНИЕ DOM-ИНТЕРФЕЙСА
  // =========================================================================
  function ensureDom() {
    if (domInited) return;
    domInited = true;
    injectStyles();

    const root = document.createElement('div');
    root.id = 'wm-puppet-warp-overlay';
    root.className = 'pw-editor-overlay';
    root.innerHTML = `
      <div class="pw-topbar">
        <div class="pw-top-left">
          <button type="button" class="pw-top-btn" id="pw-btn-close" title="Закрыть">✕</button>
          <button type="button" class="pw-top-btn" id="pw-btn-undo" title="Отменить">↶</button>
          <button type="button" class="pw-top-btn" id="pw-btn-redo" title="Повторить">↷</button>
        </div>
        <div class="pw-top-center">
          <b id="pw-top-title">🪡 Деформация карты</b>
          <small id="pw-top-meta">Готово</small>
        </div>
        <div class="pw-top-right">
          <button type="button" class="pw-top-btn pw-export-btn" id="pw-btn-export-map">🗺️ В карту</button>
        </div>
      </div>

      <div class="pw-viewport" id="pw-viewport">
        <canvas class="pw-canvas-gl" id="pw-canvas-gl"></canvas>
        <canvas class="pw-canvas-ui" id="pw-canvas-ui"></canvas>

        <div class="pw-zoom-bar">
          <button type="button" class="pw-zoom-btn" id="pw-zoom-out" title="Уменьшить">−</button>
          <button type="button" class="pw-zoom-btn" id="pw-zoom-fit" title="Вписать в экран">⛶</button>
          <button type="button" class="pw-zoom-btn" id="pw-zoom-in" title="Увеличить">+</button>
        </div>

        <div class="pw-pin-bar" id="pw-pin-bar" hidden>
          <span class="pw-pin-bar-lbl" id="pw-pin-bar-lbl">📌 Булавка</span>
          <button type="button" class="pw-mini-btn" id="pw-pin-lock">🔒 Приколоть жёстко</button>
          <button type="button" class="pw-mini-btn" id="pw-pin-coords" title="Привязать булавку к точным координатам">🌐 Коорд.</button>
          <button type="button" class="pw-mini-btn" id="pw-pin-reset">↺ На место</button>
          <button type="button" class="pw-mini-btn danger" id="pw-pin-del">🗑️ Удалить</button>
        </div>

        <div class="pw-empty-drop" id="pw-empty-drop" hidden>
          <div style="font-size: 40px;">🪡</div>
          <div style="font-size: 15px; font-weight: 700;">Выберите изображение карты для деформации</div>
          <button type="button" class="pw-top-btn pw-export-btn" id="pw-btn-pick-file">📁 Открыть файл</button>
        </div>

        <div class="pw-busy" id="pw-busy" hidden>⏳ Обработка...</div>
        <input type="file" id="pw-file-input" accept="image/*" hidden>
      </div>

      <div class="pw-bottom-dock">
        <div class="pw-controls-grid">
          <div class="pw-poly-ctrl">
            <div class="pw-poly-head">
              <span>🔺 Число полигонов: <b id="pw-poly-actual">288</b> <span id="pw-grid-dim"></span></span>
              <span class="pw-limit-pill" id="pw-limit-pill">💻 ПК: до 3200</span>
            </div>
            <div class="pw-poly-row">
              <input type="range" class="pw-range" id="pw-poly-range" min="16" max="3200" step="8" value="288">
              <input type="number" class="pw-num-input" id="pw-poly-num" min="16" max="3200" step="8" value="288">
            </div>
          </div>

          <div class="pw-poly-ctrl" id="pw-extra-ctrl">
            <div class="pw-poly-head">
              <span id="pw-extra-lbl">🧩 Жёсткость сетки: <b id="pw-extra-val">45%</b></span>
            </div>
            <div class="pw-poly-row">
              <input type="range" class="pw-range" id="pw-extra-range" min="0" max="100" step="5" value="45">
            </div>
          </div>

          <div class="pw-poly-ctrl" id="pw-opacity-ctrl" style="grid-column: 1 / -1;">
            <div class="pw-poly-head">
              <span>👁️ Прозрачность над картой: <b id="pw-opacity-val">82%</b></span>
            </div>
            <div class="pw-poly-row">
              <input type="range" class="pw-range" id="pw-opacity-range" min="15" max="100" step="1" value="82">
            </div>
          </div>
        </div>

        <div class="pw-row-scroll">
          <button type="button" class="pw-chip active" id="pw-chip-mapsync">🗺️ Карта-фон</button>
          <button type="button" class="pw-chip active" id="pw-chip-mesh">🕸️ Сетка</button>
          <button type="button" class="pw-chip" id="pw-chip-corners">📌 4 угла</button>
          <button type="button" class="pw-chip" id="pw-chip-reset-warp">🧹 Сброс сдвига</button>
          <button type="button" class="pw-chip" id="pw-chip-clear-all">❌ Очистить всё</button>
          <button type="button" class="pw-chip" id="pw-chip-export-area">📦 Экспорт карты</button>
          <button type="button" class="pw-chip" id="pw-chip-download">💾 Скачать PNG</button>
          <button type="button" class="pw-chip" id="pw-chip-load">📁 Другой файл</button>
        </div>

        <div class="pw-tabs">
          <button type="button" class="pw-tab active" data-pw-tool="pin">📌 Булавки</button>
          <button type="button" class="pw-tab" data-pw-tool="brush">✋ Тянуть</button>
          <button type="button" class="pw-tab" data-pw-tool="erase">🗑️ Удалить 📌</button>
          <button type="button" class="pw-tab" data-pw-tool="pan">🖐️ Обзор</button>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    els = {
      root,
      btnClose: root.querySelector('#pw-btn-close'),
      btnUndo: root.querySelector('#pw-btn-undo'),
      btnRedo: root.querySelector('#pw-btn-redo'),
      btnExportMap: root.querySelector('#pw-btn-export-map'),
      topTitle: root.querySelector('#pw-top-title'),
      topMeta: root.querySelector('#pw-top-meta'),
      viewport: root.querySelector('#pw-viewport'),
      glCanvas: root.querySelector('#pw-canvas-gl'),
      uiCanvas: root.querySelector('#pw-canvas-ui'),
      zoomOut: root.querySelector('#pw-zoom-out'),
      zoomFit: root.querySelector('#pw-zoom-fit'),
      zoomIn: root.querySelector('#pw-zoom-in'),
      pinBar: root.querySelector('#pw-pin-bar'),
      pinBarLbl: root.querySelector('#pw-pin-bar-lbl'),
      pinLock: root.querySelector('#pw-pin-lock'),
      pinCoords: root.querySelector('#pw-pin-coords'),
      pinReset: root.querySelector('#pw-pin-reset'),
      pinDel: root.querySelector('#pw-pin-del'),
      emptyDrop: root.querySelector('#pw-empty-drop'),
      btnPickFile: root.querySelector('#pw-btn-pick-file'),
      fileInput: root.querySelector('#pw-file-input'),
      busy: root.querySelector('#pw-busy'),
      polyActual: root.querySelector('#pw-poly-actual'),
      gridDim: root.querySelector('#pw-grid-dim'),
      limitPill: root.querySelector('#pw-limit-pill'),
      polyRange: root.querySelector('#pw-poly-range'),
      polyNum: root.querySelector('#pw-poly-num'),
      extraLbl: root.querySelector('#pw-extra-lbl'),
      extraRange: root.querySelector('#pw-extra-range'),
      opacityCtrl: root.querySelector('#pw-opacity-ctrl'),
      opacityVal: root.querySelector('#pw-opacity-val'),
      opacityRange: root.querySelector('#pw-opacity-range'),
      chipMapSync: root.querySelector('#pw-chip-mapsync'),
      chipMesh: root.querySelector('#pw-chip-mesh'),
      chipCorners: root.querySelector('#pw-chip-corners'),
      chipResetWarp: root.querySelector('#pw-chip-reset-warp'),
      chipClearAll: root.querySelector('#pw-chip-clear-all'),
      chipExportArea: root.querySelector('#pw-chip-export-area'),
      chipDownload: root.querySelector('#pw-chip-download'),
      chipLoad: root.querySelector('#pw-chip-load'),
      toolTabs: Array.from(root.querySelectorAll('.pw-tab'))
    };

    bindViewportInteractions();

    els.btnClose.addEventListener('click', () => close(true));
    els.btnUndo.addEventListener('click', undo);
    els.btnRedo.addEventListener('click', redo);

    els.zoomIn.addEventListener('click', () => {
      if (state.mapSync && WM.map) {
        WM.map.setZoom(clamp(WM.map.getZoom() + 1, WM.map.getMinZoom(), WM.map.getMaxZoom()), { animate: false });
      } else {
        const cx = state.viewW / 2, cy = state.viewH / 2;
        const next = clamp(state.viewScale * 1.25, 0.05, 25);
        const f = next / state.viewScale;
        state.viewPanX = cx - (cx - state.viewPanX) * f;
        state.viewPanY = cy - (cy - state.viewPanY) * f;
        state.viewScale = next;
      }
      scheduleRender();
    });
    els.zoomOut.addEventListener('click', () => {
      if (state.mapSync && WM.map) {
        WM.map.setZoom(clamp(WM.map.getZoom() - 1, WM.map.getMinZoom(), WM.map.getMaxZoom()), { animate: false });
      } else {
        const cx = state.viewW / 2, cy = state.viewH / 2;
        const next = clamp(state.viewScale / 1.25, 0.05, 25);
        const f = next / state.viewScale;
        state.viewPanX = cx - (cx - state.viewPanX) * f;
        state.viewPanY = cy - (cy - state.viewPanY) * f;
        state.viewScale = next;
      }
      scheduleRender();
    });
    els.zoomFit.addEventListener('click', fitViewToViewport);

    els.polyRange.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if (!isNaN(val)) rebuildMeshKeepEdits(val, false);
    });
    els.polyRange.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10);
      if (!isNaN(val)) rebuildMeshKeepEdits(val, true);
    });
    els.polyNum.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10);
      if (!isNaN(val)) rebuildMeshKeepEdits(val, true);
    });

    els.extraRange.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if (state.tool === 'brush') {
        state.brushRadiusNorm = clamp(val / 100, 0.06, 0.65);
        updateExtraSliderUI();
        scheduleRender();
      } else {
        state.rigidity = clamp(val / 100, 0, 1);
        updateExtraSliderUI();
        if (state.mesh) {
          solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
          scheduleRender();
        }
      }
    });

    els.chipMesh.addEventListener('click', () => {
      state.showMesh = !state.showMesh;
      els.chipMesh.classList.toggle('active', state.showMesh);
      scheduleRender();
    });
    els.chipMapSync.addEventListener('click', () => {
      if (!WM.map) {
        notifyToast('⚠️ Карта недоступна');
        return;
      }
      state.mapSync = !state.mapSync;
      if (state.mapSync && !state.sourceGeo && state.origWidth) {
        state.sourceGeo = createDefaultSourceGeoForMap(state.origWidth, state.origHeight);
      }
      syncMapSyncUI();
      fitViewToViewport();
    });
    els.opacityRange.addEventListener('input', (e) => {
      const pct = clamp(parseInt(e.target.value, 10) || 82, 15, 100);
      state.opacity = pct / 100;
      els.opacityVal.textContent = pct + '%';
      scheduleRender();
    });
    els.chipCorners.addEventListener('click', pinFourCorners);
    els.chipResetWarp.addEventListener('click', resetDeformationOnly);
    els.chipClearAll.addEventListener('click', () => {
      if (state.pins.length === 0 && !hasSculptOffset()) return;
      if (confirm('Очистить все булавки и сбросить деформацию?')) {
        clearAllPinsAndWarp();
      }
    });

    els.pinLock.addEventListener('click', () => {
      const pin = state.pins.find(p => p.id === state.selectedPinId);
      if (!pin) return;
      pin.locked = !pin.locked;
      snapshotHistory();
      updatePinBarUI();
      scheduleRender();
    });
    els.pinCoords.addEventListener('click', () => {
      const pin = state.pins.find(p => p.id === state.selectedPinId);
      if (!pin || !state.mesh || !state.sourceGeo) return;
      const curLL = normToLatLng(pin.targetU, pin.targetV, state.sourceGeo);
      const defVal = curLL ? `${curLL.lat.toFixed(6)}, ${curLL.lng.toFixed(6)}` : '';
      const raw = prompt('Введите точные координаты (Широта, Долгота) для этой булавки:', defVal);
      if (raw === null) return;
      const parts = raw.trim().split(/[\s,;]+/);
      if (parts.length < 2) {
        notifyToast('⚠️ Укажите широту и долготу через запятую или пробел');
        return;
      }
      const lat = parseFloat(parts[0].replace(',', '.'));
      const lng = parseFloat(parts[1].replace(',', '.'));
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        notifyToast('⚠️ Некорректные координаты');
        return;
      }
      const targetNorm = latLngToNorm(lat, lng, state.sourceGeo);
      pin.targetU = targetNorm.u;
      pin.targetV = targetNorm.v;
      pin.locked = true;
      solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
      snapshotHistory();
      updatePinBarUI();
      if (state.mapSync && WM.map && !WM.map.getBounds().contains([lat, lng])) {
        WM.map.panTo([lat, lng], { animate: false });
      }
      scheduleRender();
      notifyToast(`📌 Булавка привязана к ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    });
    els.pinReset.addEventListener('click', () => {
      const pin = state.pins.find(p => p.id === state.selectedPinId);
      if (!pin || !state.mesh) return;
      pin.targetU = pin.restU;
      pin.targetV = pin.restV;
      solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
      snapshotHistory();
      updatePinBarUI();
      scheduleRender();
    });
    els.pinDel.addEventListener('click', () => {
      if (state.selectedPinId) removePinById(state.selectedPinId);
    });

    els.toolTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        setTool(tab.dataset.pwTool);
      });
    });

    const openPicker = () => els.fileInput && els.fileInput.click();
    els.btnPickFile.addEventListener('click', openPicker);
    els.chipLoad.addEventListener('click', openPicker);

    els.fileInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      await loadImageFromOptions({
        blob: file,
        name: file.name.replace(/\.[^/.]+$/, '')
      });
    });

    els.chipDownload.addEventListener('click', async () => {
      if (!state.origCanvas) return;
      els.busy.hidden = false;
      els.busy.textContent = '⏳ Рендеринг PNG...';
      try {
        const res = await renderExportPayload();
        const url = URL.createObjectURL(res.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(state.name || 'warped-map').replace(/[\\/:*?"<>|]+/g, '_')}.png`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 400);
        notifyToast(`💾 PNG сохранён (${res.width}×${res.height} px)`);
      } catch (err) {
        alert('Ошибка экспорта PNG: ' + (err.message || err));
      } finally {
        els.busy.hidden = true;
      }
    });

    async function applyToProjectMap(result) {
      let savedOverlay = null;
      if (typeof state.onExport === 'function') {
        savedOverlay = await state.onExport(result);
      } else if (WM.imageOverlay && typeof WM.imageOverlay.applyWarpedResult === 'function') {
        savedOverlay = await WM.imageOverlay.applyWarpedResult(result);
      }
      window.dispatchEvent(new CustomEvent('wm:puppet-warp-export', { detail: result }));
      return savedOverlay;
    }

    els.chipExportArea.addEventListener('click', async () => {
      if (!state.origCanvas) {
        notifyToast('⚠️ Сначала выберите изображение');
        return;
      }
      els.busy.hidden = false;
      els.busy.textContent = '⏳ Подготовка карты к экспорту...';
      try {
        const result = await renderExportPayload();
        const savedOverlay = await applyToProjectMap(result);
        const ovId = (savedOverlay && savedOverlay.id) || result.overlayId;
        const bArr = (savedOverlay && WM.imageOverlay && WM.imageOverlay.getOverlayBounds)
          ? WM.imageOverlay.getOverlayBounds(savedOverlay)
          : result.bounds;
        close(true);
        if (WM.exportArea && typeof WM.exportArea.open === 'function') {
          WM.exportArea.open({
            bounds: bArr ? { s: bArr[0][0], w: bArr[0][1], n: bArr[1][0], e: bArr[1][1] } : undefined,
            mode: 'basemap',
            mapId: ovId ? ('imgov_' + ovId) : undefined
          });
        } else {
          notifyToast('⚠️ Модуль экспорта карты не загружен');
        }
      } catch (err) {
        alert('Ошибка экспорта: ' + (err.message || err));
      } finally {
        els.busy.hidden = true;
      }
    });

    els.btnExportMap.addEventListener('click', async () => {
      if (!state.origCanvas) {
        notifyToast('⚠️ Сначала выберите изображение');
        return;
      }
      els.busy.hidden = false;
      els.busy.textContent = '⏳ Экспорт в карту...';
      try {
        const result = await renderExportPayload();
        await applyToProjectMap(result);
        notifyToast(`🗺️ Карта деформирована (${result.width}×${result.height} px)`);
        close(true);
      } catch (err) {
        alert('Ошибка экспорта в карту: ' + (err.message || err));
      } finally {
        els.busy.hidden = true;
      }
    });

    window.addEventListener('resize', () => {
      if (!state.isOpen) return;
      resizeCanvases();
      scheduleRender();
    });
  }

  function hasSculptOffset() {
    if (!state.mesh) return false;
    const du = state.mesh.sculptDU, dv = state.mesh.sculptDV;
    for (let i = 0; i < du.length; i++) {
      if (Math.abs(du[i]) > 1e-5 || Math.abs(dv[i]) > 1e-5) return true;
    }
    return false;
  }

  function setTool(tool) {
    state.tool = tool || 'pin';
    if (tool !== 'brush') state.brushHoverNorm = null;
    els.toolTabs.forEach(t => t.classList.toggle('active', t.dataset.pwTool === state.tool));
    updateExtraSliderUI();
    scheduleRender();
  }

  function updateExtraSliderUI() {
    if (!els.extraLbl || !els.extraRange) return;
    if (state.tool === 'brush') {
      els.extraRange.min = '6';
      els.extraRange.max = '65';
      els.extraRange.step = '1';
      const pct = Math.round(state.brushRadiusNorm * 100);
      els.extraRange.value = String(pct);
      els.extraLbl.innerHTML = `🖌️ Радиус кисти (неприколотое): <b>${pct}%</b>`;
    } else {
      els.extraRange.min = '0';
      els.extraRange.max = '100';
      els.extraRange.step = '5';
      const pct = Math.round(state.rigidity * 100);
      els.extraRange.value = String(pct);
      els.extraLbl.innerHTML = `🧩 Жёсткость сетки: <b>${pct}%</b>`;
    }
  }

  function syncMapSyncUI() {
    if (!els.root) return;
    const isSync = !!(state.mapSync && WM.map);
    els.root.classList.toggle('pw-map-sync', isSync);
    if (els.chipMapSync) {
      els.chipMapSync.hidden = !WM.map;
      els.chipMapSync.classList.toggle('active', isSync);
    }
    if (els.opacityCtrl) {
      els.opacityCtrl.hidden = !isSync;
    }
    if (els.opacityRange && els.opacityVal) {
      const pct = Math.round(state.opacity * 100);
      els.opacityRange.value = String(pct);
      els.opacityVal.textContent = pct + '%';
    }
  }

  function updatePinBarUI() {
    if (!els.pinBar) return;
    const pin = state.pins.find(p => p.id === state.selectedPinId);
    if (!pin) {
      els.pinBar.hidden = true;
      return;
    }
    els.pinBar.hidden = false;
    const idx = state.pins.indexOf(pin) + 1;
    if (state.mapSync && state.sourceGeo) {
      const ll = normToLatLng(pin.targetU, pin.targetV, state.sourceGeo);
      els.pinBarLbl.textContent = ll
        ? `📌 #${idx} · ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`
        : `📌 #${idx}`;
    } else {
      els.pinBarLbl.textContent = `📌 #${idx}`;
    }
    if (els.pinCoords) {
      els.pinCoords.hidden = !(state.sourceGeo && state.sourceGeo.center);
    }
    els.pinLock.classList.toggle('active', !!pin.locked);
    els.pinLock.textContent = pin.locked ? '🔓 Открепить' : '🔒 Закрепить';
  }

  function syncControlsUI() {
    if (!els.polyRange) return;
    const lim = state.limits;
    els.polyRange.min = String(lim.minPolygons);
    els.polyRange.max = String(lim.maxPolygons);
    els.polyRange.value = String(state.targetPolygons);
    els.polyNum.min = String(lim.minPolygons);
    els.polyNum.max = String(lim.maxPolygons);
    els.polyNum.value = String(state.targetPolygons);
    els.limitPill.textContent = `${lim.icon} ${lim.profile === 'desktop' ? 'ПК' : 'Моб'}: ${lim.minPolygons}–${lim.maxPolygons}`;

    if (state.mesh) {
      els.polyActual.textContent = String(state.mesh.triCount);
      els.gridDim.textContent = `(${state.mesh.cols}×${state.mesh.rows})`;
    }
    els.chipMesh.classList.toggle('active', state.showMesh);
    syncMapSyncUI();
    updateExtraSliderUI();
  }

  function updateHeaderUI() {
    if (!els.topTitle) return;
    els.topTitle.textContent = `🪡 ${state.name || 'Деформация карты'}`;
    const polys = state.mesh ? state.mesh.triCount : 0;
    const lim = state.limits;
    els.topMeta.textContent = `${polys} полиг. · ${state.pins.length}/${lim.maxPins} 📌 · ${lim.icon} макс ${lim.maxPolygons}`;
    els.btnUndo.disabled = state.historyIndex <= 0;
    els.btnRedo.disabled = state.historyIndex >= state.history.length - 1;
  }

  async function loadImageFromOptions(opts) {
    els.busy.hidden = false;
    els.busy.textContent = '⏳ Подготовка сетки...';
    try {
      const src = await decodeInputToSource(opts || {});
      if (!src) {
        els.emptyDrop.hidden = false;
        els.btnExportMap.disabled = true;
        return;
      }

      els.emptyDrop.hidden = true;
      els.btnExportMap.disabled = false;

      state.origCanvas = createSizedCanvasFromSource(
        src,
        state.limits.maxExportDim,
        state.limits.maxSourcePixels
      );
      state.origWidth = state.origCanvas.width;
      state.origHeight = state.origCanvas.height;

      state.previewCanvas = createSizedCanvasFromSource(
        state.origCanvas,
        state.limits.maxPreviewDim,
        state.limits.maxPreviewDim * state.limits.maxPreviewDim
      );
      state.previewWidth = state.previewCanvas.width;
      state.previewHeight = state.previewCanvas.height;

      if (opts && opts.name) state.name = opts.name;
      else if (opts && opts.overlayItem && opts.overlayItem.name) state.name = opts.overlayItem.name;

      if (!state.sourceGeo && WM.map) {
        state.sourceGeo = createDefaultSourceGeoForMap(state.origWidth, state.origHeight);
      }

      state.pins = [];
      state.selectedPinId = null;
      state.history = [];
      state.historyIndex = -1;
      state.targetPolygons = clamp(
        opts && opts.polygonCount ? opts.polygonCount : state.limits.defaultPolygons,
        state.limits.minPolygons,
        state.limits.maxPolygons
      );

      if (Array.isArray(state.pendingInitCorners) && state.pendingInitCorners.length === 4 && state.sourceGeo) {
        const restCorners = [
          { u: 0, v: 0 },
          { u: 1, v: 0 },
          { u: 1, v: 1 },
          { u: 0, v: 1 }
        ];
        for (let k = 0; k < 4; k++) {
          const c = state.pendingInitCorners[k];
          const tNorm = latLngToNorm(c.lat, c.lng, state.sourceGeo);
          state.pins.push({
            id: 'pin_' + (state.nextPinSeq++),
            restU: restCorners[k].u,
            restV: restCorners[k].v,
            targetU: tNorm.u,
            targetV: tNorm.v,
            locked: false
          });
        }
        state.pendingInitCorners = null;
      }

      const spec = computeGridForPolygons(
        state.targetPolygons,
        state.origWidth,
        state.origHeight,
        state.limits
      );
      state.mesh = buildMeshData(spec.cols, spec.rows, state.origWidth / state.origHeight);

      if (state.glRenderer) {
        state.glRenderer.destroy();
        state.glRenderer = null;
      }

      state.glRenderer = createWebGLRenderer(els.glCanvas);
      if (state.glRenderer) {
        state.useCanvasFallback = false;
        const texSrc = Math.max(state.previewWidth, state.previewHeight) > state.glRenderer.maxTexSize
          ? createSizedCanvasFromSource(state.previewCanvas, state.glRenderer.maxTexSize, state.glRenderer.maxTexSize * state.glRenderer.maxTexSize)
          : state.previewCanvas;
        state.glRenderer.setImage(texSrc);
        state.glRenderer.uploadTopology(state.mesh);
      } else {
        state.useCanvasFallback = true;
      }

      solveMesh(state.mesh, state.pins, { rigidity: state.rigidity });
      snapshotHistory();
      syncControlsUI();
      updateHeaderUI();
      updatePinBarUI();
      fitViewToViewport();
    } catch (err) {
      alert('Ошибка загрузки изображения: ' + (err.message || err));
    } finally {
      els.busy.hidden = true;
    }
  }

  async function open(options) {
    ensureDom();
    const opts = options || {};

    state.limits = getDeviceLimits();
    state.isOpen = true;
    state.overlayId = opts.overlayId || (opts.overlayItem && opts.overlayItem.id) || null;
    state.onExport = typeof opts.onExport === 'function' ? opts.onExport : null;
    state.onClose = typeof opts.onClose === 'function' ? opts.onClose : null;
    state.mapSync = (opts.mapSync !== undefined) ? !!opts.mapSync : !!WM.map;
    state.pendingInitCorners = null;

    if (opts.overlayItem) {
      const it = opts.overlayItem;
      state.opacity = clamp((it.opacity != null ? it.opacity : 82) / 100, 0.15, 1.0);
      state.sourceGeo = {
        center: it.center ? { lat: it.center.lat, lng: it.center.lng } : null,
        widthMeters: it.widthMeters || null,
        heightMeters: it.heightMeters || null,
        rotation: it.rotation || 0,
        bounds: it.bounds || null
      };
      if (it.freeCorners && Array.isArray(it.corners) && it.corners.length === 4) {
        state.pendingInitCorners = it.corners.map(c => ({ lat: c.lat, lng: c.lng }));
      }
    } else if (opts.bounds || opts.center) {
      state.opacity = clamp(opts.opacity != null ? opts.opacity : 0.82, 0.15, 1.0);
      state.sourceGeo = {
        center: opts.center ? { lat: opts.center.lat, lng: opts.center.lng } : null,
        widthMeters: opts.widthMeters || null,
        heightMeters: opts.heightMeters || null,
        rotation: opts.rotation || 0,
        bounds: opts.bounds || null
      };
      if (Array.isArray(opts.corners) && opts.corners.length === 4) {
        state.pendingInitCorners = opts.corners.map(c => ({ lat: c.lat, lng: c.lng }));
      }
    } else {
      state.opacity = clamp(opts.opacity != null ? opts.opacity : 0.82, 0.15, 1.0);
      state.sourceGeo = null;
    }

    state.name = opts.name || (opts.overlayItem && opts.overlayItem.name) || 'Карта';
    setTool('pin');
    syncControlsUI();
    updateHeaderUI();
    els.root.classList.add('open');
    document.body.classList.add('wm-puppet-warp-open');

    if (WM.map) {
      if (state.onMapViewChange) {
        WM.map.off('move zoom viewreset resize', state.onMapViewChange);
      }
      state.onMapViewChange = () => {
        if (state.isOpen && state.mapSync) scheduleRender();
      };
      WM.map.on('move zoom viewreset resize', state.onMapViewChange);
    }

    if (WM.ui && typeof WM.ui.pushHistoryState === 'function') {
      WM.ui.pushHistoryState('modal');
    }

    await loadImageFromOptions(opts);
  }

  function close(syncHistory = true) {
    if (!state.isOpen) return;
    state.isOpen = false;
    document.body.classList.remove('wm-puppet-warp-open');
    if (WM.map && state.onMapViewChange) {
      WM.map.off('move zoom viewreset resize', state.onMapViewChange);
      state.onMapViewChange = null;
    }
    if (state.renderRaf) {
      cancelAnimationFrame(state.renderRaf);
      state.renderRaf = 0;
    }
    if (state.glRenderer) {
      state.glRenderer.destroy();
      state.glRenderer = null;
    }
    if (state.sourceObjectUrl) {
      URL.revokeObjectURL(state.sourceObjectUrl);
      state.sourceObjectUrl = null;
    }
    state.origCanvas = null;
    state.previewCanvas = null;
    state.mesh = null;
    state.pins = [];
    state.history = [];
    state.historyIndex = -1;
    state.selectedPinId = null;
    state.pendingInitCorners = null;

    if (els.root) {
      els.root.classList.remove('open');
      els.root.classList.remove('pw-map-sync');
    }
    if (typeof state.onClose === 'function') {
      const fn = state.onClose;
      state.onClose = null;
      try { fn(); } catch (e) {}
    }
    if (syncHistory && WM.ui && typeof WM.ui.clearHistoryState === 'function') {
      WM.ui.clearHistoryState('modal');
    }
  }

  WM.puppetWarp = {
    LIMITS: DEVICE_LIMITS,
    getDeviceLimits,
    isMobileDevice: detectIsMobile,
    computeGridForPolygons,
    computeTransformedGeo,
    open,
    close,
    isOpen: () => state.isOpen,
    exportWarpedImage: renderExportPayload
  };
})();
