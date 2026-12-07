/* =============================================================================
 * WM.skyViewFactor — Индекс видимого неба (Sky View Factor, SVF) на WebGL 2.0
 * Расчёт степени открытости горизонта по модели рельефа (DEM) + полярный зонд
 *
 * Быстрое подключение:
 *   1. Подключите скрипт после demRelief.js: <script src="js/skyViewFactor.js"></script>
 *   2. Инициализируйте в main.js: if (WM.skyViewFactor) WM.skyViewFactor.init(map);
 *   3. Вызов: WM.skyViewFactor.toggle() / WM.skyViewFactor.openPanel()
 * ========================================================================== */
(function () {
  'use strict';

  const WM = window.WM = window.WM || {};

  // ---------------------------------------------------------------------------
  // КОНСТАНТЫ И НАСТРОЙКИ
  // ---------------------------------------------------------------------------
  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;
  const R_EARTH = 6371008.8;
  const STORAGE_KEY = 'wm_svf_settings_v1';

  const QUALITY = {
    fast:     { dirs: 8,  steps: 10, label: 'Быстро' },
    standard: { dirs: 16, steps: 14, label: 'Стандарт' },
    high:     { dirs: 24, steps: 20, label: 'Высокое' }
  };

  const PALETTES = {
    sky: {
      id: 'sky',
      name: 'Небесный (Классический SVF)',
      stops: ['#0f172a', '#1e3a8a', '#0284c7', '#38bdf8', '#bae6fd', '#f8fafc']
    },
    terrain: {
      id: 'terrain',
      name: 'Ущелья → Гребни (Контрастный)',
      stops: ['#7f1d1d', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#e0f2fe']
    },
    thermal: {
      id: 'thermal',
      name: 'Тепловой (Inferno)',
      stops: ['#140b34', '#6b186e', '#bc3754', '#f37819', '#f6d746', '#fcffa4']
    },
    viridis: {
      id: 'viridis',
      name: 'Научный (Viridis)',
      stops: ['#440154', '#3b528b', '#21918c', '#5ec962', '#b5de2b', '#fde725']
    },
    bronze: {
      id: 'bronze',
      name: 'Лазурь и Золото (Атлас)',
      stops: ['#1e1b4b', '#3730a3', '#64748b', '#eab308', '#fde68a', '#fffbeb']
    },
    grayscale: {
      id: 'grayscale',
      name: 'Монохром (Лидар / ГИС)',
      stops: ['#050505', '#333333', '#666666', '#999999', '#cccccc', '#ffffff']
    }
  };

  const DEFAULT_CFG = {
    enabled: false,
    mode: 'zaksek',          // 'zaksek' | 'cosine' | 'slope'
    quality: 'standard',     // 'fast' | 'standard' | 'high'
    radiusM: 800,            // 100 .. 5000 м
    zFactor: 1.0,            // 0.5 .. 4.0
    palette: 'sky',
    invertPalette: false,
    rangeMin: 45,            // 0 .. 95 (%)
    rangeMax: 100,           // 10 .. 100 (%)
    opacity: 0.78,           // 0.1 .. 1.0
    blendMode: 'normal',     // 'normal' | 'multiply' | 'overlay' | 'soft-light' | 'screen'
    hideWater: true,
    curvatureCorr: true,
    useCanopy: false,        // Учёт лесов (WM.canopy, z12+)
    canopySeason: 'auto',    // 'auto' | 'summer' | 'spring_fall' | 'winter'
    useBuildings: false,     // Учёт зданий OSM (WM.vectorRoads, z13+)
    buildingDefaultH: 7.0    // Высота зданий без тега height/levels (3..30 м)
  };
  let cfg = { ...DEFAULT_CFG };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      Object.assign(cfg, saved);
    }
  } catch (e) {}
  if (!QUALITY[cfg.quality]) cfg.quality = 'standard';
  if (!PALETTES[cfg.palette]) cfg.palette = 'sky';
  if (!['auto', 'summer', 'spring_fall', 'winter'].includes(cfg.canopySeason)) {
    cfg.canopySeason = 'auto';
  }
  cfg.buildingDefaultH = Math.min(30, Math.max(3, Number(cfg.buildingDefaultH) || 7.0));

  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);

  let saveTimer = 0;
  function saveCfg() {
    if (window._wmResetting) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (window._wmResetting) return;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch (e) {}
    }, 180);
  }

  // ---------------------------------------------------------------------------
  // СОСТОЯНИЕ МОДУЛЯ
  // ---------------------------------------------------------------------------
  let map = null;
  let isActive = false;
  let svfLayer = null;
  let layerGroup = null;
  let isHudOpen = false;
  let isHudMinimized = false;
  let isSyncingLayer = false;

  let probeArmed = false;
  let probePopup = null;

  let globalCalcRev = 1;
  let colorRev = 1;
  let isScrubbing = false;
  let scrubTimer = 0;
  let liveRaf = 0;

  let lastMetrics = { tiles: 0, calcMs: 0, demSource: '--' };
  let nextJobId = 0;
  const pendingTileJobs = new Map();
  let batchDoneTiles = 0;

  function finishTileJob(tile) {
    if (!tile || !tile._svfJobId) return;
    if (pendingTileJobs.delete(tile._svfJobId)) {
      batchDoneTiles++;
      if (pendingTileJobs.size === 0) {
        batchDoneTiles = 0;
      }
      updateStatusUI();
    }
    tile._svfJobId = 0;
  }

  // ---------------------------------------------------------------------------
  // WEBGL 2.0 ШЕЙДЕРЫ
  // ---------------------------------------------------------------------------
  const VS_SOURCE = `#version 300 es
    in vec2 a_pos;
    in vec2 a_uv;
    out vec2 v_uv;
    void main() {
      v_uv = a_uv;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  // Pass 1: Расчёт SVF с двухуровневым сэмплированием (u_demNear + u_demFar)
  // Выход RGBA8:
  //   R, G — 16-бит SVF [0..1]
  //   B    — 8-бит средний угол горизонта [0..1] (0..90°)
  //   A    — маска валидности: 0.0 = нет данных, 0.5 = вода (<=0.25 м), 1.0 = суша
  const FS_CALC_SOURCE = `#version 300 es
    precision highp float;
    precision highp int;

    uniform sampler2D u_demNear;
    uniform ivec2 u_iResNear;
    uniform float u_padNear;
    uniform float u_tileSizeNear;

    uniform sampler2D u_demFar;
    uniform ivec2 u_iResFar;
    uniform float u_padFar;
    uniform float u_tileSizeFar;
    uniform vec2  u_farSubOffset;
    uniform float u_farFactor;
    uniform int   u_hasFar;

    uniform sampler2D u_obstNear;
    uniform int   u_hasObstNear;
    uniform sampler2D u_obstFar;
    uniform int   u_hasObstFar;
    uniform float u_canopyOpacity;
    uniform int   u_useCanopy;
    uniform int   u_useBuildings;

    uniform float u_tileMeters;
    uniform float u_padNearM;
    uniform float u_radiusM;
    uniform float u_zFactor;
    uniform int   u_numDirs;
    uniform int   u_numSteps;
    uniform int   u_svfMode;      // 0 = zaksek, 1 = cosine, 2 = slope
    uniform int   u_curvCorr;

    in vec2 v_uv;
    out vec4 fragColor;

    const float PI = 3.14159265359;
    const float HALF_PI = 1.57079632679;
    const float TWO_PI = 6.28318530718;
    const float INV_2R_EARTH = 1.0 / (2.0 * 6371008.8);

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float decodeH(vec4 c) {
      if (c.a < 0.1) return -99999.0;
      float h = (c.r * 255.0 * 256.0 + c.g * 255.0 + c.b * 255.0 / 256.0) - 32768.0;
      return (h < -1000.0) ? -99999.0 : max(h, 0.0);
    }

    float sampleBilinearDEM(sampler2D tex, ivec2 iRes, float pad, float tileSize, vec2 activeUV, float fallbackH) {
      vec2 p = vec2(pad) + activeUV * tileSize - 0.5;
      vec2 f = fract(p);
      ivec2 i0 = ivec2(floor(p));
      ivec2 maxP = iRes - ivec2(1);

      float h00 = decodeH(texelFetch(tex, clamp(i0,               ivec2(0), maxP), 0));
      float h10 = decodeH(texelFetch(tex, clamp(i0 + ivec2(1, 0), ivec2(0), maxP), 0));
      float h01 = decodeH(texelFetch(tex, clamp(i0 + ivec2(0, 1), ivec2(0), maxP), 0));
      float h11 = decodeH(texelFetch(tex, clamp(i0 + ivec2(1, 1), ivec2(0), maxP), 0));

      if (h00 < -1000.0) h00 = fallbackH;
      if (h10 < -1000.0) h10 = h00;
      if (h01 < -1000.0) h01 = h00;
      if (h11 < -1000.0) h11 = h01;

      return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
    }

    float sampleTerrainM(vec2 activeUV, float distM, float fallbackH) {
      if (distM <= u_padNearM || u_hasFar == 0) {
        return sampleBilinearDEM(u_demNear, u_iResNear, u_padNear, u_tileSizeNear, activeUV, fallbackH);
      }
      vec2 farActiveUV = (u_farSubOffset + activeUV) / u_farFactor;
      return sampleBilinearDEM(u_demFar, u_iResFar, u_padFar, u_tileSizeFar, farActiveUV, fallbackH);
    }

    vec2 sampleObstTex(sampler2D tex, vec2 activeUV) {
      vec2 p = vec2(56.0) + activeUV * 256.0;
      ivec2 maxP = textureSize(tex, 0) - ivec2(1);
      ivec2 ip = clamp(ivec2(floor(p)), ivec2(0), maxP);
      vec4 o = texelFetch(tex, ip, 0);
      float tH = (u_useCanopy == 1) ? (o.r * 127.5) : 0.0;
      float bH = (u_useBuildings == 1) ? (o.g * 127.5) : 0.0;
      if (bH > 0.0 && tH > 0.0) {
        tH = max(0.0, tH - bH);
      }
      return vec2(tH, bH);
    }

    vec2 sampleObstAt(vec2 activeUV, float distM) {
      if (distM <= u_padNearM || u_hasFar == 0) {
        return (u_hasObstNear == 1) ? sampleObstTex(u_obstNear, activeUV) : vec2(0.0);
      }
      if (u_hasObstFar == 1) {
        vec2 farActiveUV = (u_farSubOffset + activeUV) / u_farFactor;
        return sampleObstTex(u_obstFar, farActiveUV);
      }
      return vec2(0.0);
    }

    float evalSvfContrib(float gamma, vec2 dir, vec3 norm) {
      if (u_svfMode == 1) {
        float c = cos(gamma);
        return c * c;
      } else if (u_svfMode == 2) {
        float dotNH = dot(norm.xy, dir);
        float gammaPlane = atan(-dotNH, norm.z);
        float gammaSky = max(0.0, max(gamma, gammaPlane));
        float thetaH = clamp(HALF_PI - gammaSky, 0.0, HALF_PI);
        float sinT = sin(thetaH);
        float cosT = cos(thetaH);
        float contrib = norm.z * (sinT * sinT) + dotNH * (thetaH - sinT * cosT);
        return clamp(contrib, 0.0, 1.6);
      }
      return 1.0 - sin(gamma);
    }

    void main() {
      vec2 pRaw = vec2(u_padNear) + v_uv * u_tileSizeNear;
      ivec2 centerPx = clamp(ivec2(floor(pRaw)), ivec2(0), u_iResNear - ivec2(1));
      float rawCenter = decodeH(texelFetch(u_demNear, centerPx, 0));
      if (rawCenter < -1000.0) {
        fragColor = vec4(0.0);
        return;
      }

      float centerH = sampleBilinearDEM(u_demNear, u_iResNear, u_padNear, u_tileSizeNear, v_uv, rawCenter);
      float isWater = (centerH <= 0.25) ? 0.5 : 1.0;

      int hasAnyObst = ((u_useCanopy == 1 || u_useBuildings == 1) && u_hasObstNear == 1) ? 1 : 0;
      vec2 centerObst = (hasAnyObst == 1) ? sampleObstTex(u_obstNear, v_uv) : vec2(0.0);
      float centerObsOffset = centerObst.y + ((hasAnyObst == 1) ? 1.5 : 0.0);

      vec3 norm = vec3(0.0, 0.0, 1.0);
      if (u_svfMode == 2) {
        float dGrad = max(u_tileMeters / u_tileSizeNear, 8.0);
        float du = dGrad / u_tileMeters;
        float hL = sampleBilinearDEM(u_demNear, u_iResNear, u_padNear, u_tileSizeNear, v_uv - vec2(du, 0.0), centerH);
        float hR = sampleBilinearDEM(u_demNear, u_iResNear, u_padNear, u_tileSizeNear, v_uv + vec2(du, 0.0), centerH);
        float hU = sampleBilinearDEM(u_demNear, u_iResNear, u_padNear, u_tileSizeNear, v_uv - vec2(0.0, du), centerH);
        float hD = sampleBilinearDEM(u_demNear, u_iResNear, u_padNear, u_tileSizeNear, v_uv + vec2(0.0, du), centerH);
        float dzdx = ((hR - hL) / (2.0 * dGrad)) * u_zFactor;
        float dzdy = ((hD - hU) / (2.0 * dGrad)) * u_zFactor;
        norm = normalize(vec3(-dzdx, -dzdy, 1.0));
      }

      float mpp = u_tileMeters / max(1.0, u_tileSizeNear);
      float rMin = max(mpp * 1.25, 12.0);
      float rSpan = max(10.0, u_radiusM - rMin);
      float invSteps = 1.0 / float(max(1, u_numSteps));
      float invDirs = 1.0 / float(max(1, u_numDirs));

      float jitterR = hash12(v_uv * 256.0 + vec2(17.3, 41.9));
      float jitterA = (hash12(v_uv * 256.0 + vec2(93.1, 11.7)) - 0.5) * (TWO_PI * invDirs * 0.45);

      float svfSum = 0.0;
      float gammaSum = 0.0;
      float canOp = (hasAnyObst == 1 && u_useCanopy == 1) ? u_canopyOpacity : 0.0;

      for (int d = 0; d < 24; d++) {
        if (d >= u_numDirs) break;
        float ang = TWO_PI * (float(d) * invDirs) + jitterA;
        vec2 dir = vec2(cos(ang), sin(ang));

        float maxTanSolid = 0.0;
        float maxTanTotal = 0.0;

        // 1. Плотный ближний проход (3.5..160 м) — масштабно-инвариантный на всех зумах
        if (hasAnyObst == 1) {
          float rObstMin = (centerObst.y > 0.0) ? max(mpp * 0.6, 3.5) : 3.5;
          float rObstMax = min(u_radiusM, 160.0);
          if (rObstMax > rObstMin + 1.0) {
            float rObstSpan = rObstMax - rObstMin;
            for (int os = 1; os <= 8; os++) {
              float ot = clamp((float(os) - 0.4 + jitterR * 0.8) / 8.0, 0.01, 1.0);
              float distM = rObstMin + rObstSpan * (ot * ot);
              vec2 sampleUV = v_uv + dir * (distM / u_tileMeters);

              float sampleH = sampleTerrainM(sampleUV, distM, centerH);
              vec2 obst = sampleObstAt(sampleUV, distM);
              float curvDrop = (u_curvCorr == 1) ? ((distM * distM) * INV_2R_EARTH) : 0.0;
              float dGround = (sampleH - centerH - curvDrop) * u_zFactor;

              float tanSolid = (dGround + obst.y - centerObsOffset) / distM;
              if (tanSolid > maxTanSolid) maxTanSolid = tanSolid;

              float tanTotal = (dGround + obst.y + obst.x - centerObsOffset) / distM;
              if (tanTotal > maxTanTotal) maxTanTotal = tanTotal;
            }
          }
        }

        // 2. Основной проход до u_radiusM
        for (int s = 1; s <= 20; s++) {
          if (s > u_numSteps) break;
          float t = clamp((float(s) - 0.35 + jitterR * 0.7) * invSteps, 0.02, 1.0);
          float distM = rMin + rSpan * pow(t, 1.6);
          vec2 sampleUV = v_uv + dir * (distM / u_tileMeters);

          float sampleH = sampleTerrainM(sampleUV, distM, centerH);
          vec2 obst = (hasAnyObst == 1) ? sampleObstAt(sampleUV, distM) : vec2(0.0);
          float curvDrop = (u_curvCorr == 1) ? ((distM * distM) * INV_2R_EARTH) : 0.0;
          float dGround = (sampleH - centerH - curvDrop) * u_zFactor;

          float tanSolid = (dGround + obst.y - centerObsOffset) / distM;
          if (tanSolid > maxTanSolid) maxTanSolid = tanSolid;

          float tanTotal = (dGround + obst.y + obst.x - centerObsOffset) / distM;
          if (tanTotal > maxTanTotal) maxTanTotal = tanTotal;
        }

        float gammaSolid = atan(max(0.0, maxTanSolid));
        float gammaTotal = atan(max(0.0, maxTanTotal));
        float cSolid = evalSvfContrib(gammaSolid, dir, norm);
        float cTotal = evalSvfContrib(gammaTotal, dir, norm);

        svfSum += mix(cSolid, cTotal, canOp);
        gammaSum += mix(gammaSolid, gammaTotal, canOp);
      }

      float svf = clamp(svfSum * invDirs, 0.0, 1.0);
      float meanGammaNorm = clamp((gammaSum * invDirs) / HALF_PI, 0.0, 1.0);

      float q = floor(svf * 65535.0 + 0.5);
      float hi = floor(q / 256.0);
      float lo = q - hi * 256.0;

      fragColor = vec4(hi / 255.0, lo / 255.0, meanGammaNorm, isWater);
    }
  `;

  // Pass 2: Мгновенная колоризация и маскирование воды (< 0.1 мс на тайл)
  const FS_COLOR_SOURCE = `#version 300 es
    precision highp float;
    precision highp int;

    uniform sampler2D u_svfTex;
    uniform sampler2D u_waterMask;
    uniform int   u_hasWaterMask;
    uniform int   u_hideWater;
    uniform float u_rangeMin;
    uniform float u_rangeMax;
    uniform int   u_invert;
    uniform vec3  u_palStops[6];

    in vec2 v_uv;
    out vec4 fragColor;

    vec3 evalPalette(float t) {
      float x = clamp(t, 0.0, 1.0) * 5.0;
      int idx = clamp(int(floor(x)), 0, 4);
      float f = x - float(idx);
      return mix(u_palStops[idx], u_palStops[idx + 1], f);
    }

    void main() {
      // FBO из Pass 1 хранит Север в y=1, а экранные UV имеют y=0 наверху
      vec2 svfUV = vec2(v_uv.x, 1.0 - v_uv.y);
      vec4 raw = texture(u_svfTex, svfUV);
      if (raw.a < 0.1) {
        fragColor = vec4(0.0);
        return;
      }

      if (u_hideWater == 1) {
        if (u_hasWaterMask == 1) {
          float w = texture(u_waterMask, v_uv).r;
          if (w > 0.45) {
            fragColor = vec4(0.0);
            return;
          }
        } else if (raw.a < 0.75) {
          fragColor = vec4(0.0);
          return;
        }
      }

      // Декодируем 16-битный SVF
      float svf = (floor(raw.r * 255.0 + 0.5) * 256.0 + floor(raw.g * 255.0 + 0.5)) / 65535.0;
      float span = max(0.01, u_rangeMax - u_rangeMin);
      float norm = clamp((svf - u_rangeMin) / span, 0.0, 1.0);
      if (u_invert == 1) norm = 1.0 - norm;

      vec3 col = evalPalette(norm);
      fragColor = vec4(col, 1.0);
    }
  `;

  // ---------------------------------------------------------------------------
  // МЕНЕДЖЕР WEBGL 2.0 И ПУЛ ТЕКСТУР
  // ---------------------------------------------------------------------------
  let glCtx = null;
  let glId = 0;
  let calcProg = null;
  let colorProg = null;
  let calcLocs = null;
  let colorLocs = null;
  let sharedVao = null;
  let sharedFbo = null;
  const texPool = [];

  function acquireTex(gl, size, format) {
    for (let i = 0; i < texPool.length; i++) {
      const it = texPool[i];
      if (it.size === size && it.format === format) {
        texPool.splice(i, 1);
        return it.tex;
      }
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const filter = (format === 'svf') ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size);
    return t;
  }

  function releaseTex(gl, tex, size, format) {
    if (!tex || !gl) return;
    if (texPool.length < 36) {
      texPool.push({ tex, size, format });
    } else {
      try { gl.deleteTexture(tex); } catch (e) {}
    }
  }

  function clearTexPool() {
    if (!glCtx) { texPool.length = 0; return; }
    while (texPool.length) {
      const it = texPool.pop();
      try { glCtx.deleteTexture(it.tex); } catch (e) {}
    }
  }

  function hexToVec3(hex) {
    const clean = (hex || '#000000').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const n = parseInt(full, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function compileShader(gl, type, src, label) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error(`[SVF ${label}] Shader compile error:`, gl.getShaderInfoLog(s));
    }
    return s;
  }

  function initWebGL() {
    if (glCtx && !glCtx.isContextLost()) return glCtx;

    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;

    const gl = cv.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance'
    });
    if (!gl) {
      console.error('[SVF] WebGL 2.0 не поддерживается');
      return null;
    }
    gl._isOffscreen = false;
    glId++;

    cv.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      glCtx = null;
      calcProg = null;
      colorProg = null;
      sharedVao = null;
      sharedFbo = null;
      texPool.length = 0;
    }, false);

    cv.addEventListener('webglcontextrestored', () => {
      globalCalcRev++;
      colorRev++;
      if (isActive && svfLayer) svfLayer.redraw();
    }, false);

    // 1. Программа расчёта SVF
    const pCalc = gl.createProgram();
    gl.attachShader(pCalc, compileShader(gl, gl.VERTEX_SHADER, VS_SOURCE, 'CalcVS'));
    gl.attachShader(pCalc, compileShader(gl, gl.FRAGMENT_SHADER, FS_CALC_SOURCE, 'CalcFS'));
    gl.bindAttribLocation(pCalc, 0, 'a_pos');
    gl.bindAttribLocation(pCalc, 1, 'a_uv');
    gl.linkProgram(pCalc);
    if (!gl.getProgramParameter(pCalc, gl.LINK_STATUS)) {
      console.error('[SVF CalcProgram] Link error:', gl.getProgramInfoLog(pCalc));
      return null;
    }

    // 2. Программа колоризации SVF
    const pCol = gl.createProgram();
    gl.attachShader(pCol, compileShader(gl, gl.VERTEX_SHADER, VS_SOURCE, 'ColorVS'));
    gl.attachShader(pCol, compileShader(gl, gl.FRAGMENT_SHADER, FS_COLOR_SOURCE, 'ColorFS'));
    gl.bindAttribLocation(pCol, 0, 'a_pos');
    gl.bindAttribLocation(pCol, 1, 'a_uv');
    gl.linkProgram(pCol);
    if (!gl.getProgramParameter(pCol, gl.LINK_STATUS)) {
      console.error('[SVF ColorProgram] Link error:', gl.getProgramInfoLog(pCol));
      return null;
    }

    const fbo = gl.createFramebuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 0, 1,
       1, -1, 1, 1,
      -1,  1, 0, 0,
      -1,  1, 0, 0,
       1, -1, 1, 1,
       1,  1, 1, 0
    ]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);

    const uc = (n) => gl.getUniformLocation(pCalc, n);
    calcLocs = {
      demNear: uc('u_demNear'),
      iResNear: uc('u_iResNear'),
      padNear: uc('u_padNear'),
      tileSizeNear: uc('u_tileSizeNear'),
      demFar: uc('u_demFar'),
      iResFar: uc('u_iResFar'),
      obstNear: uc('u_obstNear'),
      hasObstNear: uc('u_hasObstNear'),
      obstFar: uc('u_obstFar'),
      hasObstFar: uc('u_hasObstFar'),
      canopyOpacity: uc('u_canopyOpacity'),
      useCanopy: uc('u_useCanopy'),
      useBuildings: uc('u_useBuildings'),

      padFar: uc('u_padFar'),
      tileSizeFar: uc('u_tileSizeFar'),
      farSubOffset: uc('u_farSubOffset'),
      farFactor: uc('u_farFactor'),
      hasFar: uc('u_hasFar'),
      tileMeters: uc('u_tileMeters'),
      padNearM: uc('u_padNearM'),
      radiusM: uc('u_radiusM'),
      zFactor: uc('u_zFactor'),
      numDirs: uc('u_numDirs'),
      numSteps: uc('u_numSteps'),
      svfMode: uc('u_svfMode'),
      curvCorr: uc('u_curvCorr')
    };

    const ul = (n) => gl.getUniformLocation(pCol, n);
    colorLocs = {
      svfTex: ul('u_svfTex'),
      waterMask: ul('u_waterMask'),
      hasWaterMask: ul('u_hasWaterMask'),
      hideWater: ul('u_hideWater'),
      rangeMin: ul('u_rangeMin'),
      rangeMax: ul('u_rangeMax'),
      invert: ul('u_invert'),
      palStops: ul('u_palStops')
    };

    glCtx = gl;
    calcProg = pCalc;
    colorProg = pCol;
    sharedFbo = fbo;
    sharedVao = vao;
    return gl;
  }

  // ---------------------------------------------------------------------------
  // ПОМОЩНИКИ ДЛЯ ПРЕПЯТСТВИЙ: ЛЕСА (WM.canopy) И ЗДАНИЯ (WM.vectorRoads)
  // ---------------------------------------------------------------------------
  const obstCache = new Map();
  const OBST_CACHE_MAX = 16;

  function obstCacheGet(sig) {
    const val = obstCache.get(sig);
    if (!val) return null;
    obstCache.delete(sig);
    obstCache.set(sig, val);
    return val;
  }

  function obstCacheSet(sig, val) {
    if (obstCache.has(sig)) obstCache.delete(sig);
    obstCache.set(sig, val);
    while (obstCache.size > OBST_CACHE_MAX) {
      const oldest = obstCache.keys().next().value;
      obstCache.delete(oldest);
    }
  }

  function getCanopyOpacity() {
    let season = cfg.canopySeason || 'auto';
    if (season === 'auto') {
      const m = new Date().getMonth() + 1;
      if (m >= 5 && m <= 9) season = 'summer';
      else if (m >= 11 || m <= 3) season = 'winter';
      else season = 'spring_fall';
    }
    if (season === 'winter') return 0.50;
    if (season === 'spring_fall') return 0.68;
    return 0.85;
  }

  function getObstSpecSig(c) {
    if (!c || c.z < 12) return 'none';
    const useC = !!cfg.useCanopy && c.z >= 12 && !!(WM.canopy && typeof WM.canopy.loadCanopyArea === 'function');
    const useB = !!cfg.useBuildings && c.z >= 13 && !!(WM.vectorRoads && typeof WM.vectorRoads.loadBuildingsArea === 'function');
    if (!useC && !useB) return 'none';
    const cVer = (WM.canopy && WM.canopy.getVersion) ? WM.canopy.getVersion() : 'v1';
    return `${c.z}|${c.x}|${c.y}|${useC ? cVer : 0}|${useB ? Number(cfg.buildingDefaultH).toFixed(1) : 0}`;
  }

  function withTimeout(promise, ms) {
    let to = 0;
    return Promise.race([
      promise,
      new Promise(res => { to = setTimeout(() => res(null), ms); })
    ]).finally(() => clearTimeout(to));
  }

  function sampleTreeHeightAtNorm(xn, yn) {
    if (!WM.canopy) return 0;
    if (typeof WM.canopy.getHeightAtNorm === 'function') {
      return Math.max(0, WM.canopy.getHeightAtNorm(xn, yn) || 0);
    }
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * yn))) * RAD;
    const lng = xn * 360 - 180;
    if (typeof WM.canopy.getTreeHeight === 'function') return Math.max(0, WM.canopy.getTreeHeight(lat, lng) || 0);
    if (typeof WM.canopy.getHeightAt === 'function') return Math.max(0, WM.canopy.getHeightAt(lat, lng) || 0);
    return 0;
  }

  function sampleBldgHeightAtNorm(xn, yn, defH) {
    if (!WM.vectorRoads || typeof WM.vectorRoads.getRawBuildingAtNorm !== 'function') return 0;
    const raw = WM.vectorRoads.getRawBuildingAtNorm(xn, yn) || 0;
    if (!raw) return 0;
    return (raw & 0x4000) !== 0 ? (raw & 0x3FFF) * 0.25 : defH;
  }

  function buildObstructionBuffer(coords, useC, useB) {
    const P = 368, PAD = 56, S = 256;
    const n = Math.pow(2, coords.z);
    const invNS = 1.0 / (n * S);
    const xStart = (coords.x * S - PAD + 0.5) * invNS;
    const yStart = (coords.y * S - PAD + 0.5) * invNS;
    const defH = clamp(Number(cfg.buildingDefaultH) || 7.0, 3, 30);

    const data = new Uint8Array(P * P * 4);
    let hasAny = false;
    const hasNormCanopy = useC && WM.canopy && typeof WM.canopy.getHeightAtNorm === 'function';
    const useMultiCanopy = useC && coords.z <= 14;
    const subOff = 0.28 * invNS;
    const s5 = useMultiCanopy ? new Float32Array(5) : null;

    const readCanopyPt = (sx, sy) => {
      const wx = sx - Math.floor(sx);
      const wy = clamp(sy, 0.0001, 0.9999);
      const v = hasNormCanopy
        ? Math.max(0, WM.canopy.getHeightAtNorm(wx, wy) || 0)
        : sampleTreeHeightAtNorm(wx, wy);
      return v >= 2.0 ? v : 0;
    };

    for (let py = 0; py < P; py++) {
      const yn = clamp(yStart + py * invNS, 0.0001, 0.9999);
      let o = py * P * 4;

      for (let px = 0; px < P; px++, o += 4) {
        let xn = xStart + px * invNS;
        xn -= Math.floor(xn);

        let tH = 0;
        if (useC) {
          if (useMultiCanopy) {
            s5[0] = readCanopyPt(xn, yn);
            s5[1] = readCanopyPt(xn - subOff, yn - subOff);
            s5[2] = readCanopyPt(xn + subOff, yn - subOff);
            s5[3] = readCanopyPt(xn - subOff, yn + subOff);
            s5[4] = readCanopyPt(xn + subOff, yn + subOff);
            const mean = (s5[0] + s5[1] + s5[2] + s5[3] + s5[4]) * 0.2;
            s5.sort();
            const med = s5[2];
            tH = med > 0 ? (0.65 * med + 0.35 * mean) : (mean >= 3.0 ? mean * 0.65 : 0);
          } else {
            tH = readCanopyPt(xn, yn);
          }
          if (tH < 2.0) tH = 0;
        }

        let bH = 0;
        if (useB) {
          bH = sampleBldgHeightAtNorm(xn, yn, defH);
        }

        if (tH > 0 || bH > 0) hasAny = true;
        data[o]     = tH > 0 ? clamp(Math.round(tH * 2), 1, 255) : 0;
        data[o + 1] = bH > 0 ? clamp(Math.round(bH * 2), 1, 255) : 0;
        data[o + 3] = 255;
      }
    }

    return { P, data, hasAny };
  }

  async function loadObstructionsForTile(coords, farSpec) {
    if (!cfg.useCanopy && !cfg.useBuildings) return { near: null, far: null };

    // На старте страницы даём main.js завершить инициализацию WM.vectorRoads
    await Promise.resolve();

    const wantC = !!cfg.useCanopy && !!(WM.canopy && typeof WM.canopy.loadCanopyArea === 'function');
    const wantB = !!cfg.useBuildings && !!(WM.vectorRoads && typeof WM.vectorRoads.loadBuildingsArea === 'function');
    if (!wantC && !wantB) return { near: null, far: null };

    const loadForCoord = async (c) => {
      if (!c || c.z < 12) return null;
      const useC = wantC && c.z >= 12;
      const useB = wantB && c.z >= 13;
      if (!useC && !useB) return null;

      const sig = getObstSpecSig(c);
      const cached = obstCacheGet(sig);
      if (cached) return cached;

      const lat = tileLatDeg(c);
      const cosLat = Math.max(0.08, Math.cos(lat * DEG));
      const lng = ((c.x + 0.5) / Math.pow(2, c.z)) * 360 - 180;
      const mpp = (156543.03392 * cosLat) / Math.pow(2, c.z);
      const areaR = Math.min(Math.round(265 * mpp), 6500);

      let timedOut = false;
      const jobs = [];
      if (useC) {
        jobs.push(
          withTimeout(WM.canopy.loadCanopyArea(lat, lng, areaR, 13), 15000)
            .then(r => { if (r === null) timedOut = true; })
            .catch(() => { timedOut = true; })
        );
      }
      if (useB) {
        jobs.push(
          withTimeout(WM.vectorRoads.loadBuildingsArea(lat, lng, Math.min(areaR, 4000)), 8000)
            .then(r => { if (r === null) timedOut = true; })
            .catch(() => { timedOut = true; })
        );
      }
      if (jobs.length) await Promise.all(jobs);

      const buf = buildObstructionBuffer(c, useC, useB);
      buf.sig = sig;
      if (!timedOut) obstCacheSet(sig, buf);
      return buf;
    };

    const nearP = loadForCoord(coords);
    const farP = (farSpec && farSpec.needFar && farSpec.zFar >= 12)
      ? loadForCoord({ z: farSpec.zFar, x: farSpec.fx, y: farSpec.fy })
      : Promise.resolve(null);

    const [near, far] = await Promise.all([nearP, farP]);
    return { near, far };
  }

  // ---------------------------------------------------------------------------
  // ЗАГРУЗКА БЛИЖНЕГО И ДАЛЬНЕГО DEM-ТАЙЛОВ
  // ---------------------------------------------------------------------------
  function tileLatDeg(coords) {
    const n = Math.PI - (2 * Math.PI * (coords.y + 0.5)) / Math.pow(2, coords.z);
    return Math.atan(Math.sinh(n)) * RAD;
  }

  function computeFarTileSpec(coords, radiusM, latDeg) {
    const cosLat = Math.max(0.08, Math.cos(latDeg * DEG));
    const mppNear = (156543.03392 * cosLat) / Math.pow(2, coords.z);
    const padNearM = 56.0 * mppNear;

    if (radiusM <= padNearM || coords.z <= 5) {
      return { needFar: false, mppNear, padNearM, zFar: coords.z, fx: coords.x, fy: coords.y, subX: 0, subY: 0, factor: 1 };
    }

    let zFar = coords.z - 1;
    while (zFar > 5) {
      const mppF = (156543.03392 * cosLat) / Math.pow(2, zFar);
      if (56.0 * mppF >= radiusM) break;
      zFar--;
    }

    const shift = coords.z - zFar;
    const factor = 1 << shift;
    const fx = Math.floor(coords.x / factor);
    const fy = Math.floor(coords.y / factor);
    const maxC = 1 << zFar;
    const wrappedFx = ((fx % maxC) + maxC) % maxC;
    const subX = coords.x - fx * factor;
    const subY = coords.y - fy * factor;

    return {
      needFar: true,
      mppNear,
      padNearM,
      zFar,
      fx: wrappedFx,
      fy: clamp(fy, 0, maxC - 1),
      subX,
      subY,
      factor
    };
  }

  function isUsableDemImg(img) {
    return !!(img && !img._isEmptyFallback && img.width > 0 && img.height > 0);
  }

  function ensureTileGlOwner(owner) {
    if (owner._svfGlId === glId) return;
    owner._nearTex = null;
    owner._farTex = null;
    owner._svfTex = null;
    owner._waterMaskTex = null;
    owner._cachedNearImg = null;
    owner._cachedFarImg = null;
    owner._obstNearTex = null;
    owner._obstFarTex = null;
    owner._obstNearSize = 0;
    owner._obstFarSize = 0;
    owner._obstNearSig = null;
    owner._obstFarSig = null;
    owner._obstHasAnyNear = false;
    owner._obstHasAnyFar = false;
    owner._nearMeta = null;
    owner._farMeta = null;
    owner._farLoadedZ = null;
    owner._calcSig = null;
    owner._colorSig = null;
    owner._svfGlId = glId;
  }

  function uploadDemImageToTex(gl, owner, keyTex, keyImg, keySize, keyMeta, img) {
    const P = img.width || 256;
    const B = img._pad || 0;
    const S = img._tileSize || Math.max(1, P - 2 * B);

    let tex = owner[keyTex];
    if (!tex || owner[keySize] !== P) {
      if (tex) releaseTex(gl, tex, owner[keySize], 'dem');
      tex = acquireTex(gl, P, 'dem');
      owner[keyTex] = tex;
      owner[keySize] = P;
      owner[keyImg] = null;
    }
    if (owner[keyImg] !== img) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, P, P, gl.RGBA, gl.UNSIGNED_BYTE, img);
      owner[keyImg] = img;
    }
    owner[keyMeta] = { P, B, S };
    return tex;
  }

  function uploadObstBufferToTex(gl, owner, keyTex, keySize, keySig, keyHasAny, buf) {
    if (!buf || !buf.data) return null;
    let tex = owner[keyTex];
    if (!tex || owner[keySize] !== buf.P) {
      if (tex) releaseTex(gl, tex, owner[keySize], 'obst');
      tex = acquireTex(gl, buf.P, 'obst');
      owner[keyTex] = tex;
      owner[keySize] = buf.P;
    }
    if (owner[keySig] !== buf.sig) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, buf.P, buf.P, gl.RGBA, gl.UNSIGNED_BYTE, buf.data);
      owner[keySig] = buf.sig;
      owner[keyHasAny] = !!buf.hasAny;
    }
    return tex;
  }

  function renderSvfTile(owner, coords, nearImg, farImg, farSpec, waterMask, targetCanvas) {
    const gl = initWebGL();
    if (!gl) return null;

    ensureTileGlOwner(owner);

    const OUT_SIZE = 256;
    if (gl.canvas.width !== OUT_SIZE || gl.canvas.height !== OUT_SIZE) {
      gl.canvas.width = OUT_SIZE;
      gl.canvas.height = OUT_SIZE;
    }

    if (!owner._svfTex) {
      owner._svfTex = acquireTex(gl, OUT_SIZE, 'svf');
      owner._calcSig = null;
    }

    const qInfo = QUALITY[cfg.quality] || QUALITY.standard;
    const effDirs = isScrubbing ? Math.min(qInfo.dirs, 8) : qInfo.dirs;
    const effSteps = isScrubbing ? Math.min(qInfo.steps, 10) : qInfo.steps;
    const modeInt = cfg.mode === 'cosine' ? 1 : (cfg.mode === 'slope' ? 2 : 0);

    const hasNear = !!(owner._nearTex && owner._nearMeta) || isUsableDemImg(nearImg);
    const hasValidFar = !!(
      farSpec.needFar &&
      ((owner._farTex && owner._farMeta && owner._farLoadedZ === farSpec.zFar) || isUsableDemImg(farImg))
    );

   const wantObst = !!(cfg.useCanopy || cfg.useBuildings);
    const hasObstNear = !!(wantObst && owner._obstNearTex && owner._obstNearSig && owner._obstHasAnyNear);
    const hasObstFar = !!(wantObst && hasValidFar && owner._obstFarTex && owner._obstFarSig && owner._obstHasAnyFar);

    const calcSig = [
      globalCalcRev,
      Math.round(cfg.radiusM),
      Number(cfg.zFactor).toFixed(2),
      effDirs,
      effSteps,
      modeInt,
      cfg.curvatureCorr ? 1 : 0,
      hasValidFar ? farSpec.zFar : 'noFar',
      cfg.useCanopy ? ('C:' + cfg.canopySeason) : 'C0',
      cfg.useBuildings ? ('B:' + Number(cfg.buildingDefaultH).toFixed(1)) : 'B0',
      hasObstNear ? owner._obstNearSig : 'noObstN',
      hasObstFar ? owner._obstFarSig : 'noObstF'
    ].join('|');

    // ---------------- PASS 1: Расчёт SVF в FBO ----------------
    if (owner._calcSig !== calcSig) {
      if (!hasNear) {
        return null;
      }

      const nearTex = isUsableDemImg(nearImg)
        ? uploadDemImageToTex(gl, owner, '_nearTex', '_cachedNearImg', '_nearTexSize', '_nearMeta', nearImg)
        : owner._nearTex;
      const { P: Pn, B: Bn, S: Sn } = owner._nearMeta;

      let farTex = null;
      let Pf = 256, Sf = 256, Bf = 0;
      if (hasValidFar) {
        if (isUsableDemImg(farImg)) {
          farTex = uploadDemImageToTex(gl, owner, '_farTex', '_cachedFarImg', '_farTexSize', '_farMeta', farImg);
          owner._farLoadedZ = farSpec.zFar;
        } else {
          farTex = owner._farTex;
        }
        Pf = owner._farMeta.P;
        Bf = owner._farMeta.B;
        Sf = owner._farMeta.S;
      }

      // Не держим ссылки на canvas из LRU-кэша demRelief после загрузки в VRAM
      owner._cachedNearImg = null;
      owner._cachedFarImg = null;

      const tileMeters = 256.0 * farSpec.mppNear;

      gl.bindFramebuffer(gl.FRAMEBUFFER, sharedFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, owner._svfTex, 0);
      gl.viewport(0, 0, OUT_SIZE, OUT_SIZE);

      gl.useProgram(calcProg);
      gl.bindVertexArray(sharedVao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, nearTex);
      if (calcLocs.demNear) gl.uniform1i(calcLocs.demNear, 0);
      if (calcLocs.iResNear) gl.uniform2i(calcLocs.iResNear, Pn, Pn);
      if (calcLocs.padNear) gl.uniform1f(calcLocs.padNear, Bn);
      if (calcLocs.tileSizeNear) gl.uniform1f(calcLocs.tileSizeNear, Sn);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, farTex || nearTex);
      if (calcLocs.demFar) gl.uniform1i(calcLocs.demFar, 1);
      if (calcLocs.iResFar) gl.uniform2i(calcLocs.iResFar, Pf, Pf);
      if (calcLocs.padFar) gl.uniform1f(calcLocs.padFar, Bf);
      if (calcLocs.tileSizeFar) gl.uniform1f(calcLocs.tileSizeFar, Sf);
      if (calcLocs.farSubOffset) gl.uniform2f(calcLocs.farSubOffset, farSpec.subX, farSpec.subY);
      if (calcLocs.farFactor) gl.uniform1f(calcLocs.farFactor, farSpec.factor);
      if (calcLocs.hasFar) gl.uniform1i(calcLocs.hasFar, hasValidFar ? 1 : 0);

      if (calcLocs.tileMeters) gl.uniform1f(calcLocs.tileMeters, tileMeters);
      if (calcLocs.padNearM) gl.uniform1f(calcLocs.padNearM, farSpec.padNearM);
      if (calcLocs.radiusM) gl.uniform1f(calcLocs.radiusM, cfg.radiusM);
      if (calcLocs.zFactor) gl.uniform1f(calcLocs.zFactor, cfg.zFactor);
      if (calcLocs.numDirs) gl.uniform1i(calcLocs.numDirs, effDirs);
      if (calcLocs.numSteps) gl.uniform1i(calcLocs.numSteps, effSteps);
      if (calcLocs.svfMode) gl.uniform1i(calcLocs.svfMode, modeInt);
      if (calcLocs.curvCorr) gl.uniform1i(calcLocs.curvCorr, cfg.curvatureCorr ? 1 : 0);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, hasObstNear ? owner._obstNearTex : nearTex);
      if (calcLocs.obstNear) gl.uniform1i(calcLocs.obstNear, 2);
      if (calcLocs.hasObstNear) gl.uniform1i(calcLocs.hasObstNear, hasObstNear ? 1 : 0);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, hasObstFar ? owner._obstFarTex : nearTex);
      if (calcLocs.obstFar) gl.uniform1i(calcLocs.obstFar, 3);
      if (calcLocs.hasObstFar) gl.uniform1i(calcLocs.hasObstFar, hasObstFar ? 1 : 0);

      if (calcLocs.canopyOpacity) gl.uniform1f(calcLocs.canopyOpacity, getCanopyOpacity());
      if (calcLocs.useCanopy) gl.uniform1i(calcLocs.useCanopy, cfg.useCanopy ? 1 : 0);
      if (calcLocs.useBuildings) gl.uniform1i(calcLocs.useBuildings, cfg.useBuildings ? 1 : 0);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      owner._calcSig = calcSig;
      owner._colorSig = null;
    }

    // ---------------- PASS 2: Колоризация ----------------
    const palObj = PALETTES[cfg.palette] || PALETTES.sky;
    const rMin = clamp(Math.min(cfg.rangeMin, cfg.rangeMax - 5), 0, 95) / 100.0;
    const rMax = clamp(Math.max(cfg.rangeMax, cfg.rangeMin + 5), 5, 100) / 100.0;
    let hasWaterTex = !!(waterMask && !waterMask._isFallback && !waterMask._isEmpty404);

    const colorSig = [
      owner._calcSig,
      colorRev,
      cfg.palette,
      cfg.invertPalette ? 1 : 0,
      rMin.toFixed(3),
      rMax.toFixed(3),
      cfg.hideWater ? 1 : 0,
      hasWaterTex ? 1 : 0
    ].join('|');

    if (owner._colorSig === colorSig && !targetCanvas._forceBlit) {
      return targetCanvas;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, OUT_SIZE, OUT_SIZE);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(colorProg);
    gl.bindVertexArray(sharedVao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, owner._svfTex);
    if (colorLocs.svfTex) gl.uniform1i(colorLocs.svfTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    if (hasWaterTex) {
      if (!owner._waterMaskTex) {
        const wTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, wTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        let uploaded = false;
        try { uploaded = uploadWaterMaskSafe(gl, wTex, waterMask); } catch (e) { uploaded = false; }
        if (uploaded) {
          owner._waterMaskTex = wTex;
        } else {
          try { gl.deleteTexture(wTex); } catch (e) {}
          gl.bindTexture(gl.TEXTURE_2D, null);
          hasWaterTex = false;
        }
      } else {
        gl.bindTexture(gl.TEXTURE_2D, owner._waterMaskTex);
      }
    } else {
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (colorLocs.waterMask) gl.uniform1i(colorLocs.waterMask, 1);
    if (colorLocs.hasWaterMask) gl.uniform1i(colorLocs.hasWaterMask, hasWaterTex ? 1 : 0);
    if (colorLocs.hideWater) gl.uniform1i(colorLocs.hideWater, cfg.hideWater ? 1 : 0);
    if (colorLocs.rangeMin) gl.uniform1f(colorLocs.rangeMin, rMin);
    if (colorLocs.rangeMax) gl.uniform1f(colorLocs.rangeMax, rMax);
    if (colorLocs.invert) gl.uniform1i(colorLocs.invert, cfg.invertPalette ? 1 : 0);

    const flatStops = new Float32Array(18);
    for (let i = 0; i < 6; i++) {
      const v = hexToVec3(palObj.stops[i]);
      flatStops[i * 3] = v[0];
      flatStops[i * 3 + 1] = v[1];
      flatStops[i * 3 + 2] = v[2];
    }
    if (colorLocs.palStops) gl.uniform3fv(colorLocs.palStops, flatStops);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);

    if (targetCanvas) {
      const ctx2d = targetCanvas.getContext('2d');
      if (ctx2d) {
        ctx2d.clearRect(0, 0, OUT_SIZE, OUT_SIZE);
        ctx2d.drawImage(gl.canvas, 0, 0, OUT_SIZE, OUT_SIZE);
      }
    }

    owner._colorSig = colorSig;
    owner._renderedScrub = isScrubbing;
    return targetCanvas;
  }

  function cleanupTileResources(tile) {
    if (!tile) return;
    if (glCtx && tile._svfGlId === glId) {
      if (tile._nearTex) { releaseTex(glCtx, tile._nearTex, tile._nearTexSize, 'dem'); tile._nearTex = null; }
      if (tile._farTex) { releaseTex(glCtx, tile._farTex, tile._farTexSize, 'dem'); tile._farTex = null; }
      if (tile._svfTex) { releaseTex(glCtx, tile._svfTex, 256, 'svf'); tile._svfTex = null; }
      if (tile._waterMaskTex) { try { glCtx.deleteTexture(tile._waterMaskTex); } catch (e) {} tile._waterMaskTex = null; }
      if (tile._obstNearTex) { releaseTex(glCtx, tile._obstNearTex, tile._obstNearSize, 'obst'); tile._obstNearTex = null; }
      if (tile._obstFarTex) { releaseTex(glCtx, tile._obstFarTex, tile._obstFarSize, 'obst'); tile._obstFarTex = null; }
    }
    tile._nearImg = null;
    tile._farImg = null;
    tile._cachedNearImg = null;
    tile._cachedFarImg = null;
    tile._nearMeta = null;
    tile._farMeta = null;
    tile._farLoadedZ = null;
    tile._nearReloading = false;
    tile._needsRecalc = false;
    tile._waterMaskData = null;
    tile._bmpCtx = null;
    tile._obstNearSig = null; 
    tile._obstFarSig = null; 
    tile._obstLoadingSig = null;
  }


  // ---------------------------------------------------------------------------
  // ОЧЕРЕДЬ ТАЙЛОВ И LEAFLET GRIDLAYER
  // ---------------------------------------------------------------------------
  let incomingQueue = [];
  let incomingRaf = 0;
  let pendingRecalc = false;

  function preuploadTileDem(tile, nearImg, farImg, farSpec, obstData) {
    const gl = initWebGL();
    if (!gl) return;
    ensureTileGlOwner(tile);

    if (isUsableDemImg(nearImg)) {
      uploadDemImageToTex(gl, tile, '_nearTex', '_cachedNearImg', '_nearTexSize', '_nearMeta', nearImg);
      tile._cachedNearImg = null;
    }
    if (farSpec && farSpec.needFar && isUsableDemImg(farImg)) {
      uploadDemImageToTex(gl, tile, '_farTex', '_cachedFarImg', '_farTexSize', '_farMeta', farImg);
      tile._farLoadedZ = farSpec.zFar;
      tile._cachedFarImg = null;
    }
    if (obstData && obstData.near) {
      uploadObstBufferToTex(gl, tile, '_obstNearTex', '_obstNearSize', '_obstNearSig', '_obstHasAnyNear', obstData.near);
    }
    if (obstData && obstData.far) {
      uploadObstBufferToTex(gl, tile, '_obstFarTex', '_obstFarSize', '_obstFarSig', '_obstHasAnyFar', obstData.far);
    }
  }

  function flushIncomingTiles() {
    incomingRaf = 0;
    if (!incomingQueue.length || !map || !svfLayer) return;

    const layerZoom = (typeof svfLayer._tileZoom === 'number')
      ? svfLayer._tileZoom
      : Math.min(Math.round(map.getZoom()), 17);
    const center = map.getCenter();

    const alive = [];
    for (let i = 0; i < incomingQueue.length; i++) {
      const it = incomingQueue[i];
      if (it.tile._removed || it.coords.z !== layerZoom) {
        finishTileJob(it.tile);
        it.done(null, it.tile);
        continue;
      }

      const hasNearGpu = !!(it.tile._nearTex && it.tile._nearMeta && it.tile._svfGlId === glId);
      const hasNearCpu = isUsableDemImg(it.nearImg);

      if (!hasNearGpu && !hasNearCpu) {
        // Если DEM-canvas обнулился в LRU до загрузки в GPU — аккуратно догружаем заново
        if (it.nearImg && !it.nearImg._isEmptyFallback && (it.retry || 0) < 2) {
          it.retry = (it.retry || 0) + 1;
          loadPaddedDemSafe(it.coords).then(freshImg => {
            if (it.tile._removed) { it.done(null, it.tile); return; }
            it.nearImg = freshImg;
            preuploadTileDem(it.tile, freshImg, it.farImg, it.farSpec);
            incomingQueue.push(it);
            if (!incomingRaf) incomingRaf = requestAnimationFrame(flushIncomingTiles);
          }).catch(() => {
            it.tile._isEmpty = true;
            finishTileJob(it.tile);
            it.done(null, it.tile);
          });
          continue;
        }
        it.tile._isEmpty = true;
        finishTileJob(it.tile);
        it.done(null, it.tile);
        continue;
      }

      alive.push(it);
    }

    if (!alive.length) {
      incomingQueue = [];
      return;
    }

    alive.sort((a, b) => {
      const da = (a.lat - center.lat) ** 2 + (a.lng - center.lng) ** 2;
      const db = (b.lat - center.lat) ** 2 + (b.lng - center.lng) ** 2;
      return da - db;
    });

    const batch = alive.splice(0, 2);
    incomingQueue = alive;
    if (incomingQueue.length) {
      incomingRaf = requestAnimationFrame(flushIncomingTiles);
    }

    const t0 = performance.now();
    for (let i = 0; i < batch.length; i++) {
      const it = batch[i];
      it.tile._isEmpty = false;

      const actualFarSpec = computeFarTileSpec(it.coords, cfg.radiusM, it.lat);
      it.tile._farSpec = actualFarSpec;

      const rendered = renderSvfTile(it.tile, it.coords, it.nearImg, it.farImg, actualFarSpec, it.tile._waterMaskData, it.tile);
      if (!rendered) {
        it.tile._isEmpty = true;
      } else if (actualFarSpec.needFar && !(it.tile._farTex && it.tile._farLoadedZ === actualFarSpec.zFar)) {
        // Если радиус успели увеличить, пока тайл стоял в очереди — догружаем новый дальний тайл
        ensureFarTileForVisible(it.tile, it.coords);
      }

      it.nearImg = null;
      it.farImg = null;
      finishTileJob(it.tile);
      it.done(null, it.tile);
    }
    lastMetrics.calcMs = Math.round((performance.now() - t0) * 10) / 10;
    updateStatusUI();
  }

  function ensureFarTileForVisible(tile, coords) {
    if (!tile || tile._removed || !WM.demRelief) return;
    const farSpec = computeFarTileSpec(coords, cfg.radiusM, tile._svfLat);
    tile._farSpec = farSpec;
    if (!farSpec.needFar) {
      return;
    }
    const hasGpuFar = !!(tile._farTex && tile._farMeta && tile._svfGlId === glId && tile._farLoadedZ === farSpec.zFar);
    if (hasGpuFar) return;
    if (tile._farLoadingZ === farSpec.zFar) return;

    tile._farLoadingZ = farSpec.zFar;
    loadPaddedDemSafe({ z: farSpec.zFar, x: farSpec.fx, y: farSpec.fy })
      .then(farImg => {
        if (tile._removed || tile._farLoadingZ !== farSpec.zFar) return;
        tile._farLoadingZ = null;
        if (!isUsableDemImg(farImg)) return;
        const gl = initWebGL();
        if (gl) {
          ensureTileGlOwner(tile);
          uploadDemImageToTex(gl, tile, '_farTex', '_cachedFarImg', '_farTexSize', '_farMeta', farImg);
          tile._cachedFarImg = null;
          tile._farLoadedZ = farSpec.zFar;
        } else {
          tile._farImg = farImg;
          tile._farLoadedZ = farSpec.zFar;
        }
        tile._calcSig = null;
        scheduleLiveUpdate(false);
      })
      .catch(() => {
        if (!tile._removed) tile._farLoadingZ = null;
      });
  }

  function ensureObstForVisible(tile, coords) {
    if (!tile || tile._removed) return;
    if (!cfg.useCanopy && !cfg.useBuildings) return;

    const farSpec = tile._farSpec || computeFarTileSpec(coords, cfg.radiusM, tile._svfLat);
    const wantNearSig = getObstSpecSig(coords);
    const wantFarSig = (farSpec.needFar && farSpec.zFar >= 12)
      ? getObstSpecSig({ z: farSpec.zFar, x: farSpec.fx, y: farSpec.fy })
      : 'none';

    const nearReady = (wantNearSig === 'none') || (tile._svfGlId === glId && tile._obstNearSig === wantNearSig);
    const farReady = (wantFarSig === 'none') || (tile._svfGlId === glId && tile._obstFarSig === wantFarSig);
    if (nearReady && farReady) return;

    const reqSig = `${wantNearSig}::${wantFarSig}`;
    if (tile._obstLoadingSig === reqSig) return;
    tile._obstLoadingSig = reqSig;

    loadObstructionsForTile(coords, farSpec)
      .then((obstData) => {
        if (tile._removed || tile._obstLoadingSig !== reqSig) return;
        tile._obstLoadingSig = null;
        if (!obstData || (!obstData.near && !obstData.far)) return;
        preuploadTileDem(tile, null, null, farSpec, obstData);
        tile._calcSig = null;
        scheduleLiveUpdate(false);
      })
      .catch(() => {
        if (!tile._removed && tile._obstLoadingSig === reqSig) {
          tile._obstLoadingSig = null;
        }
      });
  }

  function reloadNearTileForVisible(tile, coords) {
    if (!tile || tile._removed || tile._nearReloading || !WM.demRelief) return;
    tile._nearReloading = true;
    loadPaddedDemSafe(coords)
      .then(nearImg => {
        if (tile._removed) return;
        tile._nearReloading = false;
        if (!isUsableDemImg(nearImg)) return;
        preuploadTileDem(tile, nearImg, null, tile._farSpec);
        tile._calcSig = null;
        scheduleLiveUpdate(false);
      })
      .catch(() => {
        if (!tile._removed) tile._nearReloading = false;
      });
  }

  function updateVisibleTiles(doRecalc = false) {
    if (!isActive || !svfLayer || !map || !svfLayer._tiles) return;
    const tiles = svfLayer._tiles;
    const center = map.getCenter();
    const bounds = map.getBounds();
    const layerZoom = (typeof svfLayer._tileZoom === 'number')
      ? svfLayer._tileZoom
      : Math.min(Math.round(map.getZoom()), 17);

    const t0 = performance.now();
    let count = 0;
    const dirty = [];

    for (const key in tiles) {
      const entry = tiles[key];
      const el = entry && entry.el;
      if (!el || el._removed || el._isEmpty) continue;
      if (entry.coords && entry.coords.z !== layerZoom) continue;

      const hasSvfReady = !!(el._svfTex && el._calcSig && el._svfGlId === glId);
      const hasNearReady = !!(el._nearTex && el._nearMeta && el._svfGlId === glId) || isUsableDemImg(el._nearImg);
      if (!hasSvfReady && !hasNearReady) continue;

      const inView = !el._svfBounds || bounds.intersects(el._svfBounds);
      if (inView) count++;

      if (doRecalc) {
        if (!inView) {
          el._needsRecalc = true;
          continue;
        }
        el._needsRecalc = false;
        ensureObstForVisible(el, entry.coords);
        ensureFarTileForVisible(el, entry.coords);
      } else if (el._needsRecalc) {
        // Буферные тайлы с отложенным пересчётом ждём, пока они попадут в кадр
        if (!inView) continue;
        el._needsRecalc = false;
        ensureObstForVisible(el, entry.coords);
        ensureFarTileForVisible(el, entry.coords);
      } else if (!hasSvfReady) {
        if (!inView) continue;
        ensureObstForVisible(el, entry.coords);
        ensureFarTileForVisible(el, entry.coords);
      }

      const d = (el._svfLat - center.lat) ** 2 + (el._svfLng - center.lng) ** 2;
      dirty.push({ el, coords: entry.coords, d, inView });
    }

    dirty.sort((a, b) => a.d - b.d);

    for (let i = 0; i < dirty.length; i++) {
      const { el, coords } = dirty[i];
      const farSpec = el._farSpec || computeFarTileSpec(coords, cfg.radiusM, el._svfLat);
      const res = renderSvfTile(el, coords, el._nearImg, el._farImg, farSpec, el._waterMaskData, el);
      if (!res) {
        reloadNearTileForVisible(el, coords);
      }
    }

    lastMetrics.tiles = count;
    lastMetrics.calcMs = Math.round((performance.now() - t0) * 10) / 10;
    updateStatusUI();
  }

  function onMapMoveEnd() {
    if (!isActive || !svfLayer || !svfLayer._tiles || !map) return;
    const bounds = map.getBounds();
    const layerZoom = (typeof svfLayer._tileZoom === 'number')
      ? svfLayer._tileZoom
      : Math.min(Math.round(map.getZoom()), 17);

    let visibleCount = 0;
    let needUpdate = false;
    const tiles = svfLayer._tiles;

    for (const key in tiles) {
      const entry = tiles[key];
      const el = entry && entry.el;
      if (!el || el._removed || el._isEmpty) continue;
      if (entry.coords && entry.coords.z !== layerZoom) continue;

      const inView = !el._svfBounds || bounds.intersects(el._svfBounds);
      if (inView) {
        visibleCount++;
        if (el._needsRecalc || (!isScrubbing && el._renderedScrub)) {
          needUpdate = true;
        }
      }
    }

    lastMetrics.tiles = visibleCount;
    updateStatusUI();
    if (needUpdate) {
      scheduleLiveUpdate(false);
    }
  }

  function scheduleLiveUpdate(recalc = false) {
    if (recalc) {
      globalCalcRev++;
      pendingRecalc = true;
    }
    if (!isActive) return;
    if (liveRaf) return;
    liveRaf = requestAnimationFrame(() => {
      liveRaf = 0;
      const doRecalc = pendingRecalc;
      pendingRecalc = false;
      updateVisibleTiles(doRecalc);
    });
  }

  function markScrubbing() {
    isScrubbing = true;
    clearTimeout(scrubTimer);
    scrubTimer = setTimeout(() => {
      isScrubbing = false;
      scheduleLiveUpdate(true);
    }, 130);
  }

  function createSvfGridLayer() {
    const LayerClass = L.GridLayer.extend({
      createTile(coords, done) {
        const tile = document.createElement('canvas');
        tile.width = 256;
        tile.height = 256;

        const tileSize = this.getTileSize();
        const nwPt = coords.scaleBy(tileSize);
        const sePt = nwPt.add(tileSize);
        const centerLL = this._map.unproject(nwPt.add([128, 128]), coords.z);
        tile._svfCoords = coords;
        tile._svfLat = centerLL.lat;
        tile._svfLng = centerLL.lng;
        tile._svfBounds = L.latLngBounds(
          this._map.unproject(nwPt, coords.z),
          this._map.unproject(sePt, coords.z)
        );

        if (!WM.demRelief || (typeof WM.demRelief.loadPaddedDemTile !== 'function' && typeof WM.demRelief.loadDemTileWithFallback !== 'function')) {
          setTimeout(() => done(null, tile), 0);
          return tile;
        }

        const farSpec = computeFarTileSpec(coords, cfg.radiusM, centerLL.lat);
        tile._farSpec = farSpec;

        const jobId = ++nextJobId;
        tile._svfJobId = jobId;
        pendingTileJobs.set(jobId, { stage: 'dem' });
        updateStatusUI();

        const nearP = loadPaddedDemSafe(coords).then(nearImg => {
          if (!tile._removed && isUsableDemImg(nearImg)) {
            preuploadTileDem(tile, nearImg, null, farSpec);
          }
          return nearImg;
        }).catch(() => null);

        const farP = farSpec.needFar
          ? loadPaddedDemSafe({ z: farSpec.zFar, x: farSpec.fx, y: farSpec.fy }).then(farImg => {
              if (!tile._removed && isUsableDemImg(farImg)) {
                preuploadTileDem(tile, null, farImg, farSpec);
              }
              return farImg;
            }).catch(() => null)
          : Promise.resolve(null);

        let obstDone = !(cfg.useCanopy || cfg.useBuildings);
        const obstP = !obstDone
          ? loadObstructionsForTile(coords, farSpec).catch(() => null).finally(() => { obstDone = true; })
          : Promise.resolve(null);

        Promise.all([nearP, farP]).then(() => {
          const job = pendingTileJobs.get(jobId);
          if (job && !obstDone && !tile._removed) {
            job.stage = 'obst';
            updateStatusUI();
          }
        });

        if (WM.demRelief.fetchWaterMaskTile) {
          WM.demRelief.fetchWaterMaskTile(coords).then(mask => {
            if (tile._removed || !mask) return;
            tile._waterMaskData = mask;
            if (tile._waterMaskTex && glCtx) {
              try { glCtx.deleteTexture(tile._waterMaskTex); } catch (e) {}
              tile._waterMaskTex = null;
            }
            if (cfg.hideWater && mask._hasWater && (tile._nearTex || tile._svfTex)) {
              tile._colorSig = null;
              scheduleLiveUpdate(false);
            }
          }).catch(() => {});
        }

        Promise.all([nearP, farP, obstP]).then(([nearImg, farImg, obstData]) => {
          if (tile._removed) {
            finishTileJob(tile);
            done(null, tile);
            return;
          }

          const job = pendingTileJobs.get(jobId);
          if (job) {
            job.stage = 'gpu';
            updateStatusUI();
          }

          preuploadTileDem(tile, nearImg, farImg, farSpec, obstData);

          incomingQueue.push({
            tile,
            coords,
            nearImg: tile._nearTex ? null : nearImg,
            farImg: tile._farTex ? null : farImg,
            farSpec,
            lat: centerLL.lat,
            lng: centerLL.lng,
            retry: 0,
            done
          });
          if (!incomingRaf) {
            incomingRaf = requestAnimationFrame(flushIncomingTiles);
          }
        }).catch(() => {
          finishTileJob(tile);
          done(null, tile);
        });

        return tile;
      },

      _removeTile(key) {
        const tile = this._tiles[key] && this._tiles[key].el;
        if (tile) {
          tile._removed = true;
          finishTileJob(tile);
          cleanupTileResources(tile);
          tile.width = 0;
          tile.height = 0;
        }
        L.GridLayer.prototype._removeTile.call(this, key);
      }
    });

    return new LayerClass({
      pane: 'wm-svf-pane',
      minZoom: 4,
      maxNativeZoom: 17,
      maxZoom: 20,
      opacity: cfg.opacity,
      updateWhenIdle: true,
      updateWhenZooming: false,
      keepBuffer: 1
    });
  }

  function ensurePaneAndLayer() {
    if (map) {
      let pane = map.getPane('wm-svf-pane');
      if (!pane) {
        pane = map.createPane('wm-svf-pane');
        pane.style.zIndex = 265;
        pane.style.pointerEvents = 'none';
      }
      pane.style.mixBlendMode = cfg.blendMode || 'normal';
    }

    if (!layerGroup) {
      layerGroup = L.layerGroup();
      layerGroup.on('add', () => {
        if (isSyncingLayer) return;
        enable({ openPanel: false });
      });
      layerGroup.on('remove', () => {
        if (isSyncingLayer) return;
        disable();
      });
    }

    if (!svfLayer) {
      svfLayer = createSvfGridLayer();
    }
  }

  

  


  // ---------------------------------------------------------------------------
  // ТОЧЕЧНЫЙ ЗОНД (ПРОФИЛЬ ОТКРЫТОСТИ ГОРИЗОНТА 360°)
  // ---------------------------------------------------------------------------
  function destination(latDeg, lngDeg, bearingDeg, distM) {
    const phi1 = latDeg * DEG, lam1 = lngDeg * DEG, th = bearingDeg * DEG, dl = distM / R_EARTH;
    const sinPhi2 = Math.sin(phi1) * Math.cos(dl) + Math.cos(phi1) * Math.sin(dl) * Math.cos(th);
    const phi2 = Math.asin(clamp(sinPhi2, -1, 1));
    const lam2 = lam1 + Math.atan2(Math.sin(th) * Math.sin(dl) * Math.cos(phi1), Math.cos(dl) - Math.sin(phi1) * sinPhi2);
    return [phi2 * RAD, ((lam2 * RAD + 540) % 360) - 180];
  }

  function compassDirName(deg) {
    const names = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
    return names[Math.floor(((deg % 360) + 360) % 360 / 22.5 + 0.5) % 16];
  }









  async function ensureObstAroundPoint(latlng) {
    const wantC = !!cfg.useCanopy && !!(WM.canopy && typeof WM.canopy.loadCanopyArea === 'function');
    const wantB = !!cfg.useBuildings && !!(WM.vectorRoads && typeof WM.vectorRoads.loadBuildingsArea === 'function');
    if (!wantC && !wantB) return;

    const jobs = [];
    if (wantC) {
      jobs.push(withTimeout(WM.canopy.loadCanopyArea(latlng.lat, latlng.lng, Math.min(cfg.radiusM, 3000), 13), 8000).catch(() => null));
    }
    if (wantB) {
      jobs.push(withTimeout(WM.vectorRoads.loadBuildingsArea(latlng.lat, latlng.lng, Math.min(cfg.radiusM, 2500)), 8000).catch(() => null));
    }
    if (jobs.length) await Promise.all(jobs);
  }

  function mercY(latDeg) {
    const s = Math.sin(latDeg * DEG);
    return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  }

  function samplePointObstM(latDeg, lngDeg) {
    const xnRaw = (lngDeg + 180) / 360;
    const xn = xnRaw - Math.floor(xnRaw);
    const yn = clamp(mercY(latDeg), 0.0001, 0.9999);
    const defH = clamp(Number(cfg.buildingDefaultH) || 7.0, 3, 30);

    let bH = cfg.useBuildings ? sampleBldgHeightAtNorm(xn, yn, defH) : 0;
    let tH = cfg.useCanopy ? sampleTreeHeightAtNorm(xn, yn) : 0;
    if (tH < 2.0) tH = 0;
    if (bH > 0 && tH > 0) tH = Math.max(0, tH - bH);
    return { tH, bH };
  }

  function probe(latlng) {
    if (!map || !WM.demRelief || typeof WM.demRelief.getElevation !== 'function') return null;
    const ll = L.latLng(latlng);
    const centerElev = WM.demRelief.getElevation(ll.lat, ll.lng);
    if (centerElev === null) {
      return { latlng: ll, missingDem: true };
    }

    const useObst = !!(cfg.useCanopy || cfg.useBuildings);
    const centerObst = useObst ? samplePointObstM(ll.lat, ll.lng) : { tH: 0, bH: 0 };
    const eyeOff = useObst ? 1.5 : 0.0;
    const canOp = cfg.useCanopy ? getCanopyOpacity() : 0.0;

    const nDirs = 36;
    const nSteps = 22;
    const R = cfg.radiusM;
    const rMin = 20.0;

    // При учёте леса/зданий добавляем плотные ближние дистанции от 4 до 140 м
    const sampleDists = [];
    if (useObst) {
      for (let i = 1; i <= 8; i++) {
        const d = 4.0 + Math.min(R - 4.0, 140.0) * Math.pow(i / 8, 1.8);
        if (d < rMin && d <= R) sampleDists.push(d);
      }
    }
    for (let s = 1; s <= nSteps; s++) {
      sampleDists.push(rMin + Math.max(0, R - rMin) * Math.pow(s / nSteps, 1.55));
    }

    const anglesDeg = new Float32Array(nDirs);
    const horizonDeg = new Float32Array(nDirs);
    const horizonSolidDeg = new Float32Array(nDirs);
    const horizonTotalDeg = new Float32Array(nDirs);
    const horizonTerrainDeg = new Float32Array(nDirs);
    const blockDistM = new Float32Array(nDirs);

    let sumZaksek = 0;
    let sumZaksekTerrain = 0;
    let sumCos2 = 0;
    let sumGamma = 0;
    let maxGamma = -1;
    let maxAz = 0;
    let minGamma = 999;
    let minAz = 0;

    for (let d = 0; d < nDirs; d++) {
      const az = (d * 360) / nDirs;
      anglesDeg[d] = az;
      let maxTanTerrain = 0;
      let maxTanSolid = 0;
      let maxTanTotal = 0;
      let worstDist = 0;

      for (let s = 0; s < sampleDists.length; s++) {
        const distM = sampleDists[s];
        const [pLat, pLng] = destination(ll.lat, ll.lng, az, distM);
        const h = WM.demRelief.getElevation(pLat, pLng);
        if (h === null) continue;

        const curvDrop = cfg.curvatureCorr ? (distM * distM) / (2 * R_EARTH) : 0;
        const dGround = (h - centerElev - curvDrop) * cfg.zFactor;

        const tgTerr = dGround / distM;
        if (tgTerr > maxTanTerrain) maxTanTerrain = tgTerr;

        if (useObst) {
          const ob = (distM <= 2500) ? samplePointObstM(pLat, pLng) : { tH: 0, bH: 0 };
          const dHSolid = dGround + ob.bH - (centerObst.bH + eyeOff);
          const tgSol = dHSolid / distM;
          if (tgSol > maxTanSolid) maxTanSolid = tgSol;

          const dHTot = dHSolid + ob.tH;
          const tgTot = dHTot / distM;
          if (tgTot > maxTanTotal) {
            maxTanTotal = tgTot;
            worstDist = distM;
          }
        } else {
          if (tgTerr > maxTanSolid) {
            maxTanSolid = tgTerr;
            maxTanTotal = tgTerr;
            worstDist = distM;
          }
        }
      }

      const gTerr = Math.atan(Math.max(0, maxTanTerrain));
      const gSolid = Math.atan(Math.max(0, maxTanSolid));
      const gTotal = Math.atan(Math.max(0, maxTanTotal));
      const gEff = gSolid + (gTotal - gSolid) * canOp;

      horizonTerrainDeg[d] = gTerr * RAD;
      horizonSolidDeg[d] = gSolid * RAD;
      horizonTotalDeg[d] = gTotal * RAD;
      horizonDeg[d] = gEff * RAD;
      blockDistM[d] = worstDist;

      const zSolid = 1 - Math.sin(gSolid);
      const zTotal = 1 - Math.sin(gTotal);
      sumZaksek += lerp(zSolid, zTotal, canOp);
      sumZaksekTerrain += (1 - Math.sin(gTerr));

      const cSol = Math.cos(gSolid), cTot = Math.cos(gTotal);
      sumCos2 += lerp(cSol * cSol, cTot * cTot, canOp);
      sumGamma += horizonDeg[d];

      if (horizonDeg[d] > maxGamma) { maxGamma = horizonDeg[d]; maxAz = az; }
      if (horizonDeg[d] < minGamma) { minGamma = horizonDeg[d]; minAz = az; }
    }

    const svfZaksek = clamp(sumZaksek / nDirs, 0, 1);
    const svfTerrain = clamp(sumZaksekTerrain / nDirs, 0, 1);
    const svfCosine = clamp(sumCos2 / nDirs, 0, 1);
    const svfActive = (cfg.mode === 'cosine') ? svfCosine : svfZaksek;
    const meanHorizonDeg = sumGamma / nDirs;

    let terrainClass = 'Открытое плато / гребень';
    let classColor = '#10b981';
    if (svfActive < 0.45) {
      terrainClass = 'Глубокий каньон / густой лес / двор';
      classColor = '#ef4444';
    } else if (svfActive < 0.70) {
      terrainClass = 'Выраженная долина / опушка / застройка';
      classColor = '#f59e0b';
    } else if (svfActive < 0.88) {
      terrainClass = 'Умеренно открытая местность';
      classColor = '#38bdf8';
    }

    return {
      latlng: ll,
      missingDem: false,
      elev: centerElev,
      centerBldgH: centerObst.bH,
      centerTreeH: centerObst.tH,
      useObst,
      radiusM: R,
      svf: svfActive,
      svfPct: svfActive * 100,
      svfTerrainPct: svfTerrain * 100,
      svfZaksekPct: svfZaksek * 100,
      svfCosinePct: svfCosine * 100,
      meanHorizonDeg,
      maxHorizonDeg: maxGamma,
      maxHorizonAz: maxAz,
      maxHorizonDistM: blockDistM[Math.round((maxAz / 360) * nDirs) % nDirs],
      minHorizonDeg: minGamma,
      minHorizonAz: minAz,
      terrainClass,
      classColor,
      anglesDeg,
      horizonDeg,
      horizonSolidDeg,
      horizonTotalDeg,
      horizonTerrainDeg
    };
  }

  function renderPolarChart(r, cv, sizeCss) {
    if (!r || !cv || r.missingDem) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(sizeCss * dpr);
    cv.height = Math.round(sizeCss * dpr);
    cv.style.width = sizeCss + 'px';
    cv.style.height = sizeCss + 'px';

    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, sizeCss, sizeCss);

    const cx = sizeCss * 0.5;
    const cy = sizeCss * 0.5;
    const maxR = sizeCss * 0.40;

    // Фон неба
    const skyGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR);
    skyGrad.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
    skyGrad.addColorStop(1, 'rgba(14, 165, 233, 0.10)');
    ctx.fillStyle = skyGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.fill();

    // Кольца углов высоты
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    [30, 60, 90].forEach(alt => {
      const rr = maxR * (alt / 90);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy); ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR); ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    const n = r.horizonDeg.length;
    const traceRing = (degArr, reverse) => {
      for (let k = 0; k <= n; k++) {
        const i = reverse ? (n - k) : k;
        const idx = i % n;
        const azRad = (r.anglesDeg[idx] - 90) * DEG;
        const rr = maxR * clamp(1 - degArr[idx] / 90, 0, 1);
        const px = cx + Math.cos(azRad) * rr;
        const py = cy + Math.sin(azRad) * rr;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    };

    // 1. Зона закрытия неба кронами деревьев (зелёная полупрозрачная)
    if (r.useObst && r.horizonTotalDeg) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.42)';
      ctx.beginPath();
      ctx.arc(cx, cy, maxR, 0, Math.PI * 2, false);
      traceRing(r.horizonTotalDeg, true);
      ctx.closePath();
      ctx.fill('evenodd');

      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      traceRing(r.horizonTotalDeg, false);
      ctx.stroke();
    }

    // 2. Твёрдое закрытие неба (рельеф + здания)
    const solidArr = r.horizonSolidDeg || r.horizonDeg;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2, false);
    traceRing(solidArr, true);
    ctx.closePath();
    ctx.fill('evenodd');

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    traceRing(solidArr, false);
    ctx.stroke();

    // Точка максимального закрытия
    if (r.maxHorizonDeg > 0.5) {
      const mAz = (r.maxHorizonAz - 90) * DEG;
      const mRr = maxR * clamp(1 - r.maxHorizonDeg / 90, 0, 1);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(mAz) * mRr, cy + Math.sin(mAz) * mRr, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('С', cx, cy - maxR - 9);
    ctx.fillText('Ю', cx, cy + maxR + 9);
    ctx.fillText('В', cx + maxR + 10, cy);
    ctx.fillText('З', cx - maxR - 10, cy);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = '8.5px ui-monospace, monospace';
    ctx.fillText('60°', cx + 10, cy - maxR * 0.33);
    ctx.fillText('30°', cx + 10, cy - maxR * 0.67);
  }











  async function loadPaddedDemSafe(coords) {
    if (!WM.demRelief) return null;
    if (typeof WM.demRelief.loadPaddedDemTile === 'function') {
      try {
        const padded = await WM.demRelief.loadPaddedDemTile(coords);
        if (padded) return padded;
      } catch (e) {}
    }
    if (typeof WM.demRelief.loadDemTileWithFallback !== 'function') return null;

    const maxC = 1 << coords.z;
    const centerImg = await WM.demRelief.loadDemTileWithFallback(coords).catch(() => null);
    if (!centerImg || centerImg._isEmptyFallback) return centerImg;

    const S = centerImg.width || 256;
    const PAD = 56;
    const P = S + PAD * 2;
    const cv = document.createElement('canvas');
    cv.width = P;
    cv.height = P;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const tasks = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const ny = coords.y + dy;
        if (ny < 0 || ny >= maxC) continue;
        const nx = ((coords.x + dx) % maxC + maxC) % maxC;
        tasks.push(
          WM.demRelief.loadDemTileWithFallback({ z: coords.z, x: nx, y: ny })
            .then(img => ({ dx, dy, img }))
            .catch(() => null)
        );
      }
    }
    const neighbors = await Promise.all(tasks);

    // Заполняем края копией центрального тайла (на случай отсутствующих соседей), затем накладываем соседей
    ctx.drawImage(centerImg, 0, 0, S, S, PAD, PAD, S, S);
    ctx.drawImage(centerImg, 0, 0, S, 1, PAD, 0, S, PAD);
    ctx.drawImage(centerImg, 0, S - 1, S, 1, PAD, PAD + S, S, PAD);
    ctx.drawImage(centerImg, 0, 0, 1, S, 0, PAD, PAD, S);
    ctx.drawImage(centerImg, S - 1, 0, 1, S, PAD + S, PAD, PAD, S);

    for (let i = 0; i < neighbors.length; i++) {
      const nb = neighbors[i];
      if (!nb || !nb.img || nb.img._isEmptyFallback) continue;
      const sx = nb.dx < 0 ? (S - PAD) : 0;
      const sy = nb.dy < 0 ? (S - PAD) : 0;
      const sw = nb.dx === 0 ? S : PAD;
      const sh = nb.dy === 0 ? S : PAD;
      const tx = nb.dx < 0 ? 0 : (nb.dx === 0 ? PAD : PAD + S);
      const ty = nb.dy < 0 ? 0 : (nb.dy === 0 ? PAD : PAD + S);
      ctx.drawImage(nb.img, sx, sy, sw, sh, tx, ty, sw, sh);
    }

    cv._tileSize = S;
    cv._pad = PAD;
    return cv;
  }

  function uploadWaterMaskSafe(gl, tex, waterMask) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const raw = (waterMask && waterMask.data) ? waterMask.data : waterMask;
    if (raw instanceof Uint8Array) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, raw);
    } else if (raw instanceof Uint8ClampedArray) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const u8 = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, u8);
    } else if (
      raw instanceof HTMLCanvasElement ||
      raw instanceof HTMLImageElement ||
      raw instanceof ImageBitmap ||
      (typeof OffscreenCanvas !== 'undefined' && raw instanceof OffscreenCanvas)
    ) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    } else {
      return false;
    }
    return true;
  }

  async function ensureDemAroundPoint(latlng) {
    if (!map || !WM.demRelief || typeof WM.demRelief.loadDemTileWithFallback !== 'function') return;
    const z = clamp(Math.round(map.getZoom()), 9, 15);
    const n = 1 << z;
    const radM = cfg.radiusM;
    const cosLat = Math.max(0.1, Math.cos(latlng.lat * DEG));
    const dLat = radM / 111195;
    const dLng = radM / (111195 * cosLat);

    const mercY = (la) => {
      const s = Math.sin(la * DEG);
      return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
    };

    const x0 = Math.floor(((latlng.lng - dLng + 180) / 360) * n);
    const x1 = Math.floor(((latlng.lng + dLng + 180) / 360) * n);
    const y0 = Math.max(0, Math.floor(mercY(Math.min(85, latlng.lat + dLat)) * n));
    const y1 = Math.min(n - 1, Math.floor(mercY(Math.max(-85, latlng.lat - dLat)) * n));

    const tasks = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (tasks.length >= 16) break;
        const wx = ((tx % n) + n) % n;
        tasks.push(WM.demRelief.loadDemTileWithFallback({ z, x: wx, y: ty }).catch(() => null));
      }
    }
    await Promise.allSettled(tasks);
  }

  async function showProbe(latlng) {
    if (!map) return null;
    const ll = L.latLng(latlng);
    if (cfg.useCanopy || cfg.useBuildings) {
      await ensureObstAroundPoint(ll);
    }
    let r = probe(ll);
    if (!r || r.missingDem) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('⏳ Загрузка высот DEM для анализа точки…', 1500);
      await ensureDemAroundPoint(ll);
      r = probe(ll);
    }
    if (!r || r.missingDem) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('⚠️ Нет данных DEM в этой точке');
      return null;
    }

    if (probePopup) {
      try { map.closePopup(probePopup); } catch (e) {}
      probePopup = null;
    }

    const wrap = document.createElement('div');
    wrap.style.cssText = 'min-width:255px; max-width:300px; font:11.5px/1.38 system-ui,-apple-system,sans-serif;';
    wrap.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
        <b style="font-size:13px;">☀️ Индекс неба (SVF)</b>
        <span style="font-size:14px; font-weight:800; color:${r.classColor};">${r.svfPct.toFixed(1)}%</span>
      </div>
      <div style="font-size:11px; color:${r.classColor}; font-weight:700; margin-bottom:6px;">${r.terrainClass}</div>
      <div style="display:flex; justify-content:center; background:#0f172a; border-radius:8px; padding:6px; margin-bottom:6px;">
        <canvas class="wm-svf-polar-cv"></canvas>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px 8px; font-size:11px;">
        <div>Высота: <b>${Math.round(r.elev)} м</b></div>
        <div>Радиус: <b>${r.radiusM >= 1000 ? (r.radiusM / 1000).toFixed(1) + ' км' : r.radiusM + ' м'}</b></div>
        <div>Ср. горизонт: <b>${r.meanHorizonDeg.toFixed(1)}°</b></div>
        <div>Макс. закрыт.: <b style="color:#ef4444;">${r.maxHorizonDeg.toFixed(1)}°</b> (${compassDirName(r.maxHorizonAz)})</div>
        <div>Откр. сторона: <b style="color:#10b981;">${compassDirName(r.minHorizonAz)}</b> (${r.minHorizonDeg.toFixed(1)}°)</div>
        <div>Косин. SVF: <b>${r.svfCosinePct.toFixed(1)}%</b></div>
        ${r.useObst ? `<div>Только рельеф: <b>${r.svfTerrainPct.toFixed(1)}%</b></div>` : ''}
        ${r.centerBldgH > 0 ? `<div>На крыше здания: <b>+${Math.round(r.centerBldgH)} м</b></div>` : (r.centerTreeH >= 2 ? `<div>Под кронами: <b>~${Math.round(r.centerTreeH)} м</b></div>` : '')}
      </div>
    `;

    const cv = wrap.querySelector('.wm-svf-polar-cv');
    renderPolarChart(r, cv, 152);

    probePopup = L.popup({
      maxWidth: 320,
      className: 'wm-svf-leaflet-popup',
      closeOnClick: false
    })
      .setLatLng(r.latlng)
      .setContent(wrap)
      .openOn(map);

    return r;
  }

  function setProbeBtn(on) {
    const btn = document.getElementById('wm-svf-probe-btn');
    if (btn) {
      btn.classList.toggle('active', !!on);
      const bEl = btn.querySelector('b');
      if (bEl) bEl.textContent = on ? '🎯 Кликните на точку на карте…' : 'Измерить открытость в точке';
    }
    if (map && map.getContainer) {
      map.getContainer().style.cursor = on ? 'crosshair' : '';
    }
  }

  // ---------------------------------------------------------------------------
  // АВТОНОМНЫЙ UI И СТИЛИ (НЕ ТРЕБУЕТ ПРАВОК HTML / CSS)
  // ---------------------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById('wm-svf-styles')) return;
    const st = document.createElement('style');
    st.id = 'wm-svf-styles';
    st.textContent = `

      .wm-svf-hud {
        position: fixed;
        right: 12px;
        bottom: 16px;
        z-index: 1090;
        width: min(350px, calc(100vw - 24px));
        max-height: min(76vh, 620px);
        display: flex;
        flex-direction: column;
        background: var(--bg-primary, #ffffff);
        color: var(--text-main, #1e293b);
        border: 1px solid var(--border, rgba(148,163,184,0.35));
        border-radius: 14px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
        font-family: system-ui, -apple-system, sans-serif;
        overflow: hidden;
        backdrop-filter: blur(8px);
      }
      .wm-svf-hud[hidden] { display: none !important; }
      .wm-svf-hud.minimized .wm-svf-body { display: none; }
      .wm-svf-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 12px;
        background: var(--bg-secondary, rgba(148,163,184,0.12));
        border-bottom: 1px solid var(--border, rgba(148,163,184,0.25));
      }
      .wm-svf-title-wrap {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 13px;
        font-weight: 800;
        min-width: 0;
      }
      .wm-svf-head-actions {
        display: flex;
        align-items: center;
        gap: 5px;
      }
      .wm-svf-switch-btn {
        border: 1px solid var(--border, rgba(148,163,184,0.4));
        background: var(--bg-primary, #fff);
        color: var(--text-main, #1e293b);
        border-radius: 7px;
        padding: 3px 9px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .wm-svf-switch-btn.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #fff;
      }
      .wm-svf-icon-btn {
        width: 24px;
        height: 24px;
        border-radius: 6px;
        border: 1px solid var(--border, rgba(148,163,184,0.35));
        background: transparent;
        color: var(--text-main, #1e293b);
        font-size: 12px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .wm-svf-body {
        padding: 10px 12px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 9px;
        font-size: 11.5px;
      }
      .wm-svf-card {
        padding: 8px 10px;
        border-radius: 9px;
        background: var(--bg-secondary, rgba(148,163,184,0.1));
        border: 1px solid var(--border, rgba(148,163,184,0.22));
        display: flex;
        flex-direction: column;
        gap: 7px;
      }
      .wm-svf-row {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .wm-svf-row-lbl {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-weight: 600;
        font-size: 11px;
      }
      .wm-svf-row-lbl b {
        color: var(--accent, #0284c7);
        font-weight: 800;
      }
      .wm-svf-grid2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .wm-svf-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .wm-svf-chip {
        flex: 1 1 auto;
        border: 1px solid var(--border, rgba(148,163,184,0.35));
        background: var(--bg-primary, #fff);
        color: var(--text-main, #1e293b);
        border-radius: 6px;
        padding: 3px 6px;
        font-size: 10.5px;
        font-weight: 600;
        cursor: pointer;
        text-align: center;
      }
      .wm-svf-chip.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #fff;
      }
      .wm-svf-legend-bar {
        height: 12px;
        border-radius: 6px;
        border: 1px solid var(--border, rgba(148,163,184,0.35));
      }
      .wm-svf-legend-ticks {
        display: flex;
        justify-content: space-between;
        font-size: 10px;
        color: var(--text-muted, #64748b);
        font-family: ui-monospace, monospace;
      }
      .wm-svf-probe-btn {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        padding: 8px 10px;
        border-radius: 9px;
        border: 1px solid var(--accent, #0284c7);
        background: rgba(2, 132, 199, 0.10);
        color: var(--text-main, #1e293b);
        cursor: pointer;
        text-align: left;
      }
      .wm-svf-probe-btn.active {
        background: var(--accent, #0284c7);
        color: #fff;
      }
      .wm-svf-probe-btn small {
        display: block;
        font-size: 10px;
        opacity: 0.8;
      }
      .wm-svf-chk {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-weight: 600;
        font-size: 11px;
        cursor: pointer;
      }
      .wm-svf-status-box {
        padding: 7px 9px;
        border-radius: 8px;
        background: var(--bg-secondary, rgba(148,163,184,0.12));
        border: 1px solid var(--border, rgba(148,163,184,0.28));
        display: flex;
        flex-direction: column;
        gap: 5px;
        font-size: 11px;
      }
      .wm-svf-status-box.is-busy {
        border-color: var(--accent, #0284c7);
        background: rgba(2, 132, 199, 0.08);
      }
      .wm-svf-status-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
      }
      .wm-svf-status-main {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        font-weight: 600;
      }
      .wm-svf-spinner {
        width: 11px;
        height: 11px;
        flex: 0 0 auto;
        border: 2px solid rgba(2, 132, 199, 0.25);
        border-top-color: var(--accent, #0284c7);
        border-radius: 50%;
        animation: wm-svf-spin 0.75s linear infinite;
      }
      @keyframes wm-svf-spin {
        to { transform: rotate(360deg); }
      }
      .wm-svf-progress-track {
        height: 4px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.25);
        overflow: hidden;
      }
      .wm-svf-progress-track[hidden] { display: none !important; }
      .wm-svf-progress-fill {
        height: 100%;
        width: 0%;
        background: var(--accent, #0284c7);
        transition: width 0.15s ease;
      }
      .wm-svf-status-note {
        font-size: 10px;
        color: #f59e0b;
        font-weight: 600;
      }
      #spoiler-hud-svf-tool .wm-svf-head { display: none; }
      #spoiler-hud-svf-tool .wm-svf-body { padding: 2px 0 0; overflow-y: visible; }
    `;
    document.head.appendChild(st);
  }

  function buildPanelMarkup() {
    const palOpts = Object.values(PALETTES)
      .map(p => `<option value="${p.id}">${p.name}</option>`)
      .join('');

    return `
      <div class="wm-svf-head">
        <div class="wm-svf-title-wrap">
          <span>☀️</span>
          <span>Открытость неба (SVF)</span>
        </div>
        <div class="wm-svf-head-actions">
          <button type="button" id="wm-svf-toggle-btn" class="wm-svf-switch-btn">Вкл</button>
          <button type="button" id="wm-svf-min-btn" class="wm-svf-icon-btn" title="Свернуть">▼</button>
          <button type="button" id="wm-svf-close-btn" class="wm-svf-icon-btn" title="Закрыть">✕</button>
        </div>
      </div>

      <div class="wm-svf-body">
        <div class="wm-svf-status-box" id="wm-svf-status-bar">
          <div class="wm-svf-status-top">
            <span class="wm-svf-status-main" id="wm-svf-status-text">Готов к расчёту</span>
            <span id="wm-svf-status-dem" style="font-size:10px; color:var(--text-muted, #64748b);">DEM: --</span>
          </div>
          <div class="wm-svf-progress-track" id="wm-svf-progress-track" hidden>
            <div class="wm-svf-progress-fill" id="wm-svf-progress-fill"></div>
          </div>
          <div class="wm-svf-status-note" id="wm-svf-status-note" hidden></div>
        </div>

        <!-- Шкала и легенда -->
        <div class="wm-svf-card">
          <div class="wm-svf-row-lbl">
            <span>Шкала открытости горизонта</span>
            <b id="wm-svf-range-lbl">45% — 100%</b>
          </div>
          <div id="wm-svf-legend-bar" class="wm-svf-legend-bar"></div>
          <div class="wm-svf-legend-ticks">
            <span id="wm-svf-tick-min">45% (закрыто)</span>
            <span id="wm-svf-tick-mid">73%</span>
            <span id="wm-svf-tick-max">100% (открыто)</span>
          </div>
        </div>

        <!-- Радиус расчёта -->
        <div class="wm-svf-card">
          <div class="wm-svf-row">
            <div class="wm-svf-row-lbl">
              <span>Радиус учёта гор и склонов:</span>
              <b id="wm-svf-radius-val">800 м</b>
            </div>
            <input type="range" id="wm-svf-radius" min="100" max="5000" step="50" value="800" class="styled-range">
            <div class="wm-svf-chips" id="wm-svf-rad-chips">
              <button type="button" class="wm-svf-chip" data-r="250">250 м</button>
              <button type="button" class="wm-svf-chip" data-r="500">500 м</button>
              <button type="button" class="wm-svf-chip active" data-r="800">800 м</button>
              <button type="button" class="wm-svf-chip" data-r="1500">1.5 км</button>
              <button type="button" class="wm-svf-chip" data-r="3000">3 км</button>
            </div>
          </div>
        </div>

        <!-- Палитра и контраст -->
        <div class="wm-svf-card">
          <div class="wm-svf-grid2">
            <div class="wm-svf-row">
              <span style="font-weight:600; font-size:11px;">Палитра:</span>
              <select id="wm-svf-palette" class="styled-select">${palOpts}</select>
            </div>
            <div class="wm-svf-row">
              <span style="font-weight:600; font-size:11px;">Модель SVF:</span>
              <select id="wm-svf-mode" class="styled-select">
                <option value="zaksek">Классический (Zakšek)</option>
                <option value="cosine">Косинусный (cos²)</option>
                <option value="slope">С учётом наклона</option>
              </select>
            </div>
          </div>

          <div class="wm-svf-grid2">
            <div class="wm-svf-row">
              <div class="wm-svf-row-lbl"><span>Мин. порог:</span><b id="wm-svf-rmin-val">45%</b></div>
              <input type="range" id="wm-svf-rmin" min="0" max="90" step="5" value="45" class="styled-range">
            </div>
            <div class="wm-svf-row">
              <div class="wm-svf-row-lbl"><span>Макс. порог:</span><b id="wm-svf-rmax-val">100%</b></div>
              <input type="range" id="wm-svf-rmax" min="15" max="100" step="5" value="100" class="styled-range">
            </div>
          </div>

          <div class="wm-svf-chips" id="wm-svf-range-presets">
            <button type="button" class="wm-svf-chip" data-min="80" data-max="100">Равнина 80–100%</button>
            <button type="button" class="wm-svf-chip" data-min="60" data-max="100">Холмы 60–100%</button>
            <button type="button" class="wm-svf-chip" data-min="25" data-max="100">Горы 25–100%</button>
            <button type="button" class="wm-svf-chip" data-min="0" data-max="100">Полный 0–100%</button>
          </div>

          <label class="wm-svf-chk" style="margin-top:2px;">
            <span>🔄 Инвертировать цвета (яркие овраги)</span>
            <input type="checkbox" id="wm-svf-invert">
          </label>
        </div>

        <!-- Отображение и точность -->
        <div class="wm-svf-card">
          <div class="wm-svf-grid2">
            <div class="wm-svf-row">
              <div class="wm-svf-row-lbl"><span>Прозрачность:</span><b id="wm-svf-opacity-val">78%</b></div>
              <input type="range" id="wm-svf-opacity" min="10" max="100" step="5" value="78" class="styled-range">
            </div>
            <div class="wm-svf-row">
              <div class="wm-svf-row-lbl"><span>Усиление (Z):</span><b id="wm-svf-zfactor-val">×1.0</b></div>
              <input type="range" id="wm-svf-zfactor" min="0.5" max="4.0" step="0.1" value="1.0" class="styled-range">
            </div>
          </div>

          <div class="wm-svf-grid2">
            <div class="wm-svf-row">
              <span style="font-weight:600; font-size:11px;">Качество (лучи):</span>
              <select id="wm-svf-quality" class="styled-select">
                <option value="fast">⚡ Быстро (8 лучей)</option>
                <option value="standard">⚖️ Стандарт (16 лучей)</option>
                <option value="high">🔬 Высокое (24 луча)</option>
              </select>
            </div>
            <div class="wm-svf-row">
              <span style="font-weight:600; font-size:11px;">Смешивание:</span>
              <select id="wm-svf-blend" class="styled-select">
                <option value="normal">Normal</option>
                <option value="multiply">Multiply</option>
                <option value="overlay">Overlay</option>
                <option value="soft-light">Soft-Light</option>
                <option value="screen">Screen</option>
              </select>
            </div>
          </div>

          <label class="wm-svf-chk">
            <span>🌊 Скрывать поверх водоёмов</span>
            <input type="checkbox" id="wm-svf-hidewater" checked>
          </label>
          <label class="wm-svf-chk">
            <span>🌍 Учитывать кривизну Земли</span>
            <input type="checkbox" id="wm-svf-curvature" checked>
          </label>
        </div>

        <!-- Препятствия: леса и здания -->
        <div class="wm-svf-card">
          <div class="wm-svf-row-lbl">
            <span>Препятствия (поверх рельефа)</span>
            <span style="font-size:10px; color:var(--text-muted, #64748b);">лес z12+ · дома z13+</span>
          </div>

          <label class="wm-svf-chk">
            <span>🌲 Учитывать леса (высота крон)</span>
            <input type="checkbox" id="wm-svf-canopy">
          </label>
          <div class="wm-svf-row" id="wm-svf-canopy-sub">
            <div class="wm-svf-row-lbl"><span>Просвет крон (сезон):</span></div>
            <select id="wm-svf-canopy-season" class="styled-select">
              <option value="auto">🔄 Авто (по месяцу)</option>
              <option value="summer">🍃 Лето (густые, 85%)</option>
              <option value="spring_fall">🍂 Весна/Осень (68%)</option>
              <option value="winter">❄️ Зима (без листвы, 50%)</option>
            </select>
          </div>

          <label class="wm-svf-chk" style="margin-top:2px;">
            <span>🏢 Учитывать здания (OSM)</span>
            <input type="checkbox" id="wm-svf-buildings">
          </label>
          <div class="wm-svf-row" id="wm-svf-bldg-sub">
            <div class="wm-svf-row-lbl">
              <span>Высота зданий без тегов:</span>
              <b id="wm-svf-bldg-h-val">7 м</b>
            </div>
            <input type="range" id="wm-svf-bldg-h" min="3" max="30" step="1" value="7" class="styled-range">
          </div>
        </div>

        <!-- Зонд точки -->
        <button type="button" id="wm-svf-probe-btn" class="wm-svf-probe-btn">
          <div>
            <b>Измерить открытость в точке</b>
            <small>Клик по карте покажет 360° диаграмму закрытия горизонта</small>
          </div>
          <span style="font-size:16px;">🎯</span>
        </button>

        
      </div>
    `;
  }

  function mountUI() {
    injectStyles();
    const targetSpoiler = document.getElementById('spoiler-hud-svf-tool');
    if (targetSpoiler) {
      const body = targetSpoiler.querySelector('.dem-hud-spoiler-body, .spoiler-body') || targetSpoiler;
      if (!body.querySelector('#wm-svf-radius')) {
        body.innerHTML = buildPanelMarkup();
        bindUI(body);
      }
      refreshUI();
      return true;
    }

    let hud = document.getElementById('wm-svf-hud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'wm-svf-hud';
      hud.className = 'wm-svf-hud';
      hud.hidden = !isHudOpen;
      hud.innerHTML = buildPanelMarkup();
      document.body.appendChild(hud);
      if (typeof L !== 'undefined' && L.DomEvent) {
        L.DomEvent.disableClickPropagation(hud);
        L.DomEvent.disableScrollPropagation(hud);
      }
      bindUI(hud);
    }
    refreshUI();
    return true;
  }

  function bindUI(root) {
    if (!root || root._svfBound) return;
    root._svfBound = true;
    const q = (sel) => root.querySelector(sel);

    q('#wm-svf-toggle-btn')?.addEventListener('click', () => toggle());
    q('#wm-svf-close-btn')?.addEventListener('click', () => closePanel());
    q('#wm-svf-min-btn')?.addEventListener('click', () => {
      isHudMinimized = !isHudMinimized;
      const hud = document.getElementById('wm-svf-hud');
      if (hud) hud.classList.toggle('minimized', isHudMinimized);
      const b = q('#wm-svf-min-btn');
      if (b) b.textContent = isHudMinimized ? '▲' : '▼';
    });

    q('#wm-svf-canopy')?.addEventListener('change', (e) => {
      cfg.useCanopy = !!e.target.checked;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(true);
    });

    q('#wm-svf-canopy-season')?.addEventListener('change', (e) => {
      cfg.canopySeason = e.target.value || 'auto';
      saveCfg();
      refreshUI();
      if (isActive && cfg.useCanopy) scheduleLiveUpdate(true);
    });

    q('#wm-svf-buildings')?.addEventListener('change', (e) => {
      cfg.useBuildings = !!e.target.checked;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(true);
    });

    q('#wm-svf-bldg-h')?.addEventListener('input', (e) => {
      markScrubbing();
      cfg.buildingDefaultH = clamp(+e.target.value, 3, 30);
      saveCfg();
      refreshUI();
      if (isActive && cfg.useBuildings) scheduleLiveUpdate(true);
    });

    q('#wm-svf-radius')?.addEventListener('input', (e) => {
      markScrubbing();
      cfg.radiusM = clamp(+e.target.value, 100, 5000);
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(true);
    });

    root.querySelectorAll('#wm-svf-rad-chips .wm-svf-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        cfg.radiusM = +btn.dataset.r;
        saveCfg();
        refreshUI();
        if (isActive) scheduleLiveUpdate(true);
      });
    });

    q('#wm-svf-palette')?.addEventListener('change', (e) => {
      cfg.palette = PALETTES[e.target.value] ? e.target.value : 'sky';
      colorRev++;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(false);
    });

    q('#wm-svf-mode')?.addEventListener('change', (e) => {
      cfg.mode = e.target.value;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(true);
    });

    q('#wm-svf-rmin')?.addEventListener('input', (e) => {
      let v = clamp(+e.target.value, 0, 95);
      if (v >= cfg.rangeMax - 5) cfg.rangeMax = clamp(v + 5, 10, 100);
      cfg.rangeMin = v;
      colorRev++;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(false);
    });

    q('#wm-svf-rmax')?.addEventListener('input', (e) => {
      let v = clamp(+e.target.value, 10, 100);
      if (v <= cfg.rangeMin + 5) cfg.rangeMin = clamp(v - 5, 0, 95);
      cfg.rangeMax = v;
      colorRev++;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(false);
    });

    root.querySelectorAll('#wm-svf-range-presets .wm-svf-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        cfg.rangeMin = +btn.dataset.min;
        cfg.rangeMax = +btn.dataset.max;
        colorRev++;
        saveCfg();
        refreshUI();
        if (isActive) scheduleLiveUpdate(false);
      });
    });

    q('#wm-svf-invert')?.addEventListener('change', (e) => {
      cfg.invertPalette = !!e.target.checked;
      colorRev++;
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(false);
    });

    q('#wm-svf-opacity')?.addEventListener('input', (e) => {
      cfg.opacity = clamp(+e.target.value / 100, 0.05, 1.0);
      if (svfLayer) svfLayer.setOpacity(cfg.opacity);
      saveCfg();
      refreshUI();
    });

    q('#wm-svf-zfactor')?.addEventListener('input', (e) => {
      markScrubbing();
      cfg.zFactor = clamp(+e.target.value, 0.5, 4.0);
      saveCfg();
      refreshUI();
      if (isActive) scheduleLiveUpdate(true);
    });

    q('#wm-svf-quality')?.addEventListener('change', (e) => {
      if (QUALITY[e.target.value]) {
        cfg.quality = e.target.value;
        saveCfg();
        refreshUI();
        if (isActive) scheduleLiveUpdate(true);
      }
    });

    q('#wm-svf-blend')?.addEventListener('change', (e) => {
      cfg.blendMode = e.target.value;
      const pane = map && map.getPane('wm-svf-pane');
      if (pane) pane.style.mixBlendMode = cfg.blendMode;
      saveCfg();
    });

    q('#wm-svf-hidewater')?.addEventListener('change', (e) => {
      cfg.hideWater = !!e.target.checked;
      colorRev++;
      saveCfg();
      if (isActive) scheduleLiveUpdate(false);
    });

    q('#wm-svf-curvature')?.addEventListener('change', (e) => {
      cfg.curvatureCorr = !!e.target.checked;
      saveCfg();
      if (isActive) scheduleLiveUpdate(true);
    });

    q('#wm-svf-probe-btn')?.addEventListener('click', () => {
      probeArmed = !probeArmed;
      setProbeBtn(probeArmed);
      if (probeArmed && WM.ui && WM.ui.showToast) {
        WM.ui.showToast('🎯 Кликните на любую точку карты для анализа открытости горизонта');
      }
    });
  }

  function refreshUI() {
    const $ = (id) => document.getElementById(id);
    const toggleBtn = $('wm-svf-toggle-btn');
    if (toggleBtn) {
      toggleBtn.textContent = isActive ? 'Выкл' : 'Вкл';
      toggleBtn.classList.toggle('active', isActive);
    }

    const rEl = $('wm-svf-radius');
    const rVal = $('wm-svf-radius-val');
    if (rEl && rVal) {
      rEl.value = cfg.radiusM;
      rVal.textContent = cfg.radiusM >= 1000
        ? (cfg.radiusM / 1000).toFixed(2).replace(/\.00$/, '') + ' км'
        : Math.round(cfg.radiusM) + ' м';
    }

    document.querySelectorAll('#wm-svf-rad-chips .wm-svf-chip').forEach(b => {
      b.classList.toggle('active', Math.abs(+b.dataset.r - cfg.radiusM) < 1);
    });

    if ($('wm-svf-palette')) $('wm-svf-palette').value = cfg.palette;
    if ($('wm-svf-mode')) $('wm-svf-mode').value = cfg.mode;
    if ($('wm-svf-quality')) $('wm-svf-quality').value = cfg.quality;
    if ($('wm-svf-blend')) $('wm-svf-blend').value = cfg.blendMode;
    if ($('wm-svf-invert')) $('wm-svf-invert').checked = !!cfg.invertPalette;
    if ($('wm-svf-hidewater')) $('wm-svf-hidewater').checked = !!cfg.hideWater;
    if ($('wm-svf-curvature')) $('wm-svf-curvature').checked = !!cfg.curvatureCorr;

    if ($('wm-svf-canopy')) $('wm-svf-canopy').checked = !!cfg.useCanopy;
    if ($('wm-svf-canopy-season')) $('wm-svf-canopy-season').value = cfg.canopySeason || 'auto';
    if ($('wm-svf-canopy-sub')) $('wm-svf-canopy-sub').style.display = cfg.useCanopy ? '' : 'none';

    if ($('wm-svf-buildings')) $('wm-svf-buildings').checked = !!cfg.useBuildings;
    if ($('wm-svf-bldg-h')) $('wm-svf-bldg-h').value = cfg.buildingDefaultH;
    if ($('wm-svf-bldg-h-val')) $('wm-svf-bldg-h-val').textContent = Math.round(cfg.buildingDefaultH) + ' м';
    if ($('wm-svf-bldg-sub')) $('wm-svf-bldg-sub').style.display = cfg.useBuildings ? '' : 'none';

    if ($('wm-svf-rmin')) $('wm-svf-rmin').value = cfg.rangeMin;
    if ($('wm-svf-rmin-val')) $('wm-svf-rmin-val').textContent = cfg.rangeMin + '%';
    if ($('wm-svf-rmax')) $('wm-svf-rmax').value = cfg.rangeMax;
    if ($('wm-svf-rmax-val')) $('wm-svf-rmax-val').textContent = cfg.rangeMax + '%';

    document.querySelectorAll('#wm-svf-range-presets .wm-svf-chip').forEach(b => {
      b.classList.toggle('active', +b.dataset.min === cfg.rangeMin && +b.dataset.max === cfg.rangeMax);
    });

    if ($('wm-svf-opacity')) $('wm-svf-opacity').value = Math.round(cfg.opacity * 100);
    if ($('wm-svf-opacity-val')) $('wm-svf-opacity-val').textContent = Math.round(cfg.opacity * 100) + '%';
    if ($('wm-svf-zfactor')) $('wm-svf-zfactor').value = cfg.zFactor;
    if ($('wm-svf-zfactor-val')) $('wm-svf-zfactor-val').textContent = '×' + Number(cfg.zFactor).toFixed(1);

    // Обновление градиента легенды
    const pal = PALETTES[cfg.palette] || PALETTES.sky;
    const stops = cfg.invertPalette ? pal.stops.slice().reverse() : pal.stops;
    const bar = $('wm-svf-legend-bar');
    if (bar) bar.style.background = `linear-gradient(to right, ${stops.join(', ')})`;

    const mid = Math.round((cfg.rangeMin + cfg.rangeMax) * 0.5);
    if ($('wm-svf-range-lbl')) $('wm-svf-range-lbl').textContent = `${cfg.rangeMin}% — ${cfg.rangeMax}%`;
    if ($('wm-svf-tick-min')) $('wm-svf-tick-min').textContent = `${cfg.rangeMin}% (закрыто)`;
    if ($('wm-svf-tick-mid')) $('wm-svf-tick-mid').textContent = `${mid}%`;
    if ($('wm-svf-tick-max')) $('wm-svf-tick-max').textContent = `${cfg.rangeMax}% (открыто)`;

    updateStatusUI();
  }

  function updateStatusUI() {
    const bar = document.getElementById('wm-svf-status-bar');
    const textEl = document.getElementById('wm-svf-status-text');
    const demEl = document.getElementById('wm-svf-status-dem');
    const trackEl = document.getElementById('wm-svf-progress-track');
    const fillEl = document.getElementById('wm-svf-progress-fill');
    const noteEl = document.getElementById('wm-svf-status-note');
    if (!bar || !textEl) return;

    const src = (WM.demRelief && WM.demRelief.getConfig)
      ? (WM.demRelief.getConfig().demSource || 'fabdem').toUpperCase()
      : 'DEM';
    if (demEl) demEl.innerHTML = `DEM: <b>${src}</b>`;

    if (!isActive) {
      bar.classList.remove('is-busy');
      textEl.textContent = 'Слой выключен';
      if (trackEl) trackEl.hidden = true;
      if (noteEl) noteEl.hidden = true;
      return;
    }

    const activeCount = pendingTileJobs.size;
    const qLen = incomingQueue.length;
    const isBusy = activeCount > 0 || qLen > 0;
    bar.classList.toggle('is-busy', isBusy);

    if (isBusy) {
      const total = Math.max(1, batchDoneTiles + activeCount);
      const pct = Math.min(98, Math.round((batchDoneTiles / total) * 100));

      let hasObst = false;
      let hasDem = false;
      for (const job of pendingTileJobs.values()) {
        if (job.stage === 'obst') hasObst = true;
        else if (job.stage === 'dem') hasDem = true;
      }

      let stageMsg = `Расчёт на GPU (${batchDoneTiles}/${total})`;
      if (qLen > 0) stageMsg = `Расчёт горизонта WebGL2 (в очереди ${qLen})`;
      else if (hasObst) stageMsg = `Загрузка леса и зданий (${batchDoneTiles}/${total})…`;
      else if (hasDem) stageMsg = `Загрузка высот DEM (${batchDoneTiles}/${total})…`;

      textEl.innerHTML = `<span class="wm-svf-spinner"></span><span>${stageMsg}</span>`;
      if (trackEl) trackEl.hidden = false;
      if (fillEl) fillEl.style.width = `${Math.max(8, pct)}%`;
    } else {
      textEl.innerHTML = `<span>✅ Готово · <b>${lastMetrics.tiles}</b> тайл. · ${lastMetrics.calcMs} мс</span>`;
      if (trackEl) trackEl.hidden = true;
    }

    if (noteEl && map) {
      const z = Math.round(map.getZoom());
      const warns = [];
      if (cfg.useCanopy && z < 12) warns.push(`🌲 Лес с зума 12+ (сейчас z${z})`);
      if (cfg.useBuildings && z < 13) warns.push(`🏢 Здания с зума 13+ (сейчас z${z})`);
      if (warns.length) {
        noteEl.textContent = `⚠️ ${warns.join(' · ')}`;
        noteEl.hidden = false;
      } else {
        noteEl.hidden = true;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // УПРАВЛЕНИЕ ВКЛЮЧЕНИЕМ / ОТКЛЮЧЕНИЕМ И ИНИЦИАЛИЗАЦИЯ
  // ---------------------------------------------------------------------------
  function enable(opts = {}) {
    if (!map && WM.map) init(WM.map);
    if (!map) return false;
    if (isActive) return true;

    isActive = true;
    cfg.enabled = true;
    saveCfg();

    ensurePaneAndLayer();
    isSyncingLayer = true;
    try {
      if (!layerGroup.hasLayer(svfLayer)) svfLayer.addTo(layerGroup);
      if (!map.hasLayer(layerGroup)) layerGroup.addTo(map);
    } finally {
      isSyncingLayer = false;
    }

    if (opts.openPanel !== false) {
      openPanel();
    } else {
      mountUI();
    }
    if (WM.ui && WM.ui.showToast) WM.ui.showToast('☀️ Слой открытости неба (SVF) включён');
    return true;
  }

  function disable() {
    if (!isActive) return false;
    isActive = false;
    cfg.enabled = false;
    saveCfg();

    probeArmed = false;
    setProbeBtn(false);
    closeProbePopup();

    incomingQueue = [];
    pendingTileJobs.clear();
    batchDoneTiles = 0;
    pendingRecalc = false;
    isScrubbing = false;
    clearTimeout(scrubTimer);
    if (incomingRaf) { cancelAnimationFrame(incomingRaf); incomingRaf = 0; }
    if (liveRaf) { cancelAnimationFrame(liveRaf); liveRaf = 0; }

    isSyncingLayer = true;
    try {
      if (layerGroup && map && map.hasLayer(layerGroup)) {
        map.removeLayer(layerGroup);
      }
      if (layerGroup && svfLayer && layerGroup.hasLayer(svfLayer)) {
        layerGroup.removeLayer(svfLayer);
      }
    } finally {
      isSyncingLayer = false;
    }

    refreshUI();
    if (WM.ui && WM.ui.showToast) WM.ui.showToast('☀️ Слой открытости неба (SVF) выключен');
    return true;
  }

  function toggle() {
    return isActive ? disable() : enable();
  }

  function openPanel() {
    if (!map && WM.map) init(WM.map);
    const spoiler = document.getElementById('spoiler-hud-svf-tool');
    if (spoiler && WM.demRelief && WM.demRelief.openHud) {
      WM.demRelief.openHud('tools', 'spoiler-hud-svf-tool');
    } else {
      isHudOpen = true;
      mountUI();
      const hud = document.getElementById('wm-svf-hud');
      if (hud) hud.hidden = false;
    }
    refreshUI();
  }

  function closePanel() {
    isHudOpen = false;
    const hud = document.getElementById('wm-svf-hud');
    if (hud) hud.hidden = true;
  }

  function init(mapInstance, options = {}) {
    if (!mapInstance) return;
    if (map === mapInstance) return;
    map = mapInstance;

    ensurePaneAndLayer();

    map.on('moveend', onMapMoveEnd);
    map.on('zoomend', updateStatusUI);

    map.on('click', (e) => {
      if (!probeArmed) return;
      probeArmed = false;
      setProbeBtn(false);
      showProbe(e.latlng);
    });

    window.addEventListener('wm:dem-change', (e) => {
      if (e && e.detail && e.detail.sourceChanged) {
        globalCalcRev++;
        if (isActive && svfLayer) svfLayer.redraw();
        updateStatusUI();
      }
    });

    window.addEventListener('online', () => {
      obstCache.clear();
    });

    window.addEventListener('wm:canopy-version-change', () => {
      obstCache.clear();
      if (cfg.useCanopy) {
        globalCalcRev++;
        if (isActive) scheduleLiveUpdate(true);
      }
    });

    mountUI();

    if (cfg.enabled || options.enabled) {
      enable({ openPanel: false });
    }
  }

  // ---------------------------------------------------------------------------
  // ЭКСПОРТ ТАЙЛА И УПРАВЛЕНИЕ ПАМЯТЬЮ
  // ---------------------------------------------------------------------------
  async function renderTileForExport(coords) {
    if (!WM.demRelief) return null;
    const lat = tileLatDeg(coords);
    const farSpec = computeFarTileSpec(coords, cfg.radiusM, lat);

    const [nearImg, farImg, waterMask, obstData] = await Promise.all([
      loadPaddedDemSafe(coords).catch(() => null),
      farSpec.needFar
        ? loadPaddedDemSafe({ z: farSpec.zFar, x: farSpec.fx, y: farSpec.fy }).catch(() => null)
        : Promise.resolve(null),
      WM.demRelief.fetchWaterMaskTile
        ? WM.demRelief.fetchWaterMaskTile(coords).catch(() => null)
        : Promise.resolve(null),
      (cfg.useCanopy || cfg.useBuildings)
        ? loadObstructionsForTile(coords, farSpec).catch(() => null)
        : Promise.resolve(null)
    ]);

    if (!nearImg || nearImg._isEmptyFallback) return null;

    const owner = {};
    const out = document.createElement('canvas');
    out.width = 256;
    out.height = 256;
    out._force2d = true;

    const prevScrub = isScrubbing;
    isScrubbing = false;
    try {
      if (obstData) {
        preuploadTileDem(owner, null, null, farSpec, obstData);
      }
      renderSvfTile(owner, coords, nearImg, farImg, farSpec, waterMask, out);
      return out;
    } finally {
      isScrubbing = prevScrub;
      cleanupTileResources(owner);
    }
  }

  function closeProbePopup() {
    if (probePopup && map) {
      try { map.closePopup(probePopup); } catch (e) {}
      probePopup = null;
      return true;
    }
    return false;
  }

  function trimMemory(aggressive = false) {
    if (aggressive) {
      clearTexPool();
      obstCache.clear();
    }
  }

  // ---------------------------------------------------------------------------
  // ПУБЛИЧНЫЙ API
  // ---------------------------------------------------------------------------
  WM.skyViewFactor = {
    init,
    toggle,
    enable,
    disable,
    isActive: () => isActive,
    getLayerGroup: () => {
      if (!layerGroup && typeof L !== 'undefined') ensurePaneAndLayer();
      return layerGroup;
    },
    getLayer: () => {
      if (!svfLayer && typeof L !== 'undefined') ensurePaneAndLayer();
      return svfLayer;
    },
    openPanel,
    closePanel,
    mountUI,
    redraw() {
      globalCalcRev++;
      if (isActive && svfLayer) svfLayer.redraw();
    },
    invalidate() {
      globalCalcRev++;
      if (isActive && svfLayer) svfLayer.redraw();
    },
    getConfig: () => ({ ...cfg }),
    getSettings: () => ({ ...cfg }),
    setConfig(patch) {
      if (!patch || typeof patch !== 'object') return;
      const prev = { ...cfg };
      Object.assign(cfg, patch);
      if (!QUALITY[cfg.quality]) cfg.quality = 'standard';
      if (!PALETTES[cfg.palette]) cfg.palette = 'sky';
      saveCfg();

      if (patch.opacity !== undefined && svfLayer) svfLayer.setOpacity(cfg.opacity);
      if (patch.blendMode !== undefined && map) {
        const pane = map.getPane('wm-svf-pane');
        if (pane) pane.style.mixBlendMode = cfg.blendMode;
      }

      const needRecalc = (
        cfg.radiusM !== prev.radiusM ||
        cfg.zFactor !== prev.zFactor ||
        cfg.quality !== prev.quality ||
        cfg.mode !== prev.mode ||
        cfg.curvatureCorr !== prev.curvatureCorr ||
        cfg.useCanopy !== prev.useCanopy ||
        cfg.canopySeason !== prev.canopySeason ||
        cfg.useBuildings !== prev.useBuildings ||
        cfg.buildingDefaultH !== prev.buildingDefaultH
      );
      if (needRecalc) globalCalcRev++;
      else colorRev++;

      refreshUI();
      if (isActive) scheduleLiveUpdate(needRecalc);
    },
    applyProfile(profileData) {
      if (!profileData) return;
      const s = profileData.settings || profileData;
      this.setConfig(s);
      if (profileData.active !== undefined) {
        if (profileData.active) enable({ openPanel: false });
        else disable();
      }
    },
    getPalettes: () => Object.values(PALETTES),

    // Зонд точки (совместим с viewshed.js)
    probe,
    showProbe,
    analyzeTarget(latlng) {
      probeArmed = false;
      setProbeBtn(false);
      return showProbe(latlng);
    },
    armTargetProbe() {
      probeArmed = true;
      setProbeBtn(true);
    },
    isProbeArmed: () => probeArmed,
    closeProbePopup,

    renderTileForExport,
    trimMemory
  };
})();