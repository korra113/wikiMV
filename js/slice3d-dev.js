/**
 * js/slice3d-dev.js — Dev-меню тонкой настройки 3D-среза
 * (waterTune, creepDev, atmoDev, windDev).
 */
(function () {
  'use strict';
  const WM = window.WM = window.WM || {};
  const S3D = WM.slice3d;
  if (!S3D || !S3D._internals) {
    console.warn('[Slice3D-Dev] Сначала должен быть загружен js/slice3d.js');
    return;
  }

  // Получаем общие утилиты и конфиги из ядра slice3d.js
  const {
    el, deepMerge, clamp, lerp, smooth, DEG,
    lin3, hex3, mix3, mul3, makeDefaultAtmoVecs,
    WATER_LEAF_CONFIG, WIND_TUNE_CONFIG,
    getInst
  } = S3D._internals;

  // Синхронизируем локальную переменную inst с активным окном 3D-среза
  let inst = getInst();
  window.addEventListener('wm:s3d-inst', e => {
    inst = e.detail;
  });
const WT_CSS = `
.wt-win{position:fixed;z-index:3100;left:24px;top:70px;width:340px;max-height:86vh;background:#13171f;color:#e2e8f0;border:1px solid #2d3748;border-radius:12px;box-shadow:0 18px 48px rgba(0,0,0,0.65);display:flex;flex-direction:column;font:12px/1.35 system-ui,-apple-system,sans-serif;user-select:none;overflow:hidden}
.wt-head{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#1a202c;border-bottom:1px solid #2d3748;cursor:move}
.wt-head b{font-size:13px;display:flex;align-items:center;gap:6px}
.wt-body{flex:1;overflow-y:auto;padding:10px;scrollbar-width:thin}
.wt-body::-webkit-scrollbar{width:5px}
.wt-body::-webkit-scrollbar-thumb{background:#4a5568;border-radius:3px}
.wt-sec{margin-bottom:10px;background:#171d27;border:1px solid #283344;border-radius:8px;padding:8px}
.wt-sec h4{margin:0 0 6px;font-size:11.5px;color:#90cdf4;text-transform:uppercase;letter-spacing:0.04em}
.wt-row{display:flex;align-items:center;gap:8px;margin:4px 0}
.wt-row label{flex:0 0 115px;color:#cbd5e0;font-size:11.5px}
.wt-rng{flex:1;min-width:0;height:5px;background:#2d3748;border-radius:3px;appearance:none;outline:none}
.wt-rng::-webkit-slider-thumb{appearance:none;width:14px;height:14px;border-radius:50%;background:#3182ce;cursor:pointer}
.wt-val{flex:0 0 42px;text-align:right;font-family:monospace;color:#a0aec0}
.wt-col-row{display:flex;align-items:center;gap:6px;margin:3px 0}
.wt-col-row label{flex:0 0 65px;color:#a0aec0;font-size:11px}
.wt-cpick{flex:0 0 28px;height:22px;padding:0;border:1px solid #4a5568;border-radius:4px;background:#2d3748;cursor:pointer}
.wt-foot{padding:8px;background:#1a202c;border-top:1px solid #2d3748;display:flex;gap:6px}
.wt-btn{flex:1;padding:6px 8px;background:#2b6cb0;border:1px solid #3182ce;color:#fff;border-radius:6px;cursor:pointer;font-weight:600;font-size:12px;transition:0.15s;text-align:center}
.wt-btn:hover{background:#3182ce}
.wt-btn.sec{background:#2d3748;border-color:#4a5568}
.wt-btn.sec:hover{background:#4a5568}
.wt-btn-close{background:none;border:none;color:#a0aec0;cursor:pointer;font-size:16px;line-height:1;padding:0 4px}
.wt-btn-close:hover{color:#fff}
.wt-pill{position:fixed;z-index:3050;left:24px;bottom:24px;background:#1a202c;color:#63b3ed;border:1px solid #2b6cb0;padding:6px 14px;border-radius:20px;font:12px system-ui;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,0.5);display:none}
.wt-tabs{display:flex;gap:4px;margin-bottom:8px}
.wt-tab{flex:1;padding:4px;background:#242d3d;border:1px solid #3a475d;color:#a0aec0;border-radius:5px;cursor:pointer;text-align:center;font-size:11px}
.wt-tab.active{background:#2b6cb0;color:#fff;border-color:#4299e1}
`;
// ===========================================================================
  // DEV-МЕНЮ ДЛЯ ТОНКОЙ НАСТРОЙКИ СТЕЛЯЩИХСЯ ОБЛАКОВ (SNAKE DYNAMICS & MORPHING)
  // ===========================================================================
  const CD_CSS = `
.cd-win{position:fixed;z-index:3200;right:24px;top:70px;width:350px;max-height:88vh;background:#10141d;color:#e2e8f0;border:1px solid #2d3748;border-radius:12px;box-shadow:0 20px 50px rgba(0,0,0,0.75);display:flex;flex-direction:column;font:12px/1.35 system-ui,-apple-system,sans-serif;user-select:none;overflow:hidden}
.cd-head{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;background:#171f2c;border-bottom:1px solid #2d3748;cursor:move}
.cd-head b{font-size:13px;display:flex;align-items:center;gap:6px;color:#63b3ed}
.cd-body{flex:1;overflow-y:auto;padding:10px;scrollbar-width:thin}
.cd-body::-webkit-scrollbar{width:5px}
.cd-body::-webkit-scrollbar-thumb{background:#4a5568;border-radius:3px}
.cd-sec{margin-bottom:10px;background:#151b26;border:1px solid #243042;border-radius:8px;padding:8px}
.cd-sec h4{margin:0 0 6px;font-size:11px;color:#90cdf4;text-transform:uppercase;letter-spacing:0.05em}
.cd-row{display:flex;align-items:center;gap:8px;margin:5px 0}
.cd-row label{flex:0 0 130px;color:#cbd5e0;font-size:11.5px}
.cd-rng{flex:1;min-width:0;height:5px;background:#2d3748;border-radius:3px;appearance:none;outline:none}
.cd-rng::-webkit-slider-thumb{appearance:none;width:14px;height:14px;border-radius:50%;background:#4299e1;cursor:pointer}
.cd-val{flex:0 0 45px;text-align:right;font-family:monospace;color:#a0aec0}
.cd-foot{padding:8px;background:#171f2c;border-top:1px solid #2d3748;display:flex;gap:6px}
.cd-btn{flex:1;padding:6px 8px;background:#2b6cb0;border:1px solid #3182ce;color:#fff;border-radius:6px;cursor:pointer;font-weight:600;font-size:12px;transition:0.15s;text-align:center}
.cd-btn:hover{background:#3182ce}
.cd-btn.sec{background:#2d3748;border-color:#4a5568}
.cd-btn.sec:hover{background:#4a5568}
.cd-btn-close{background:none;border:none;color:#a0aec0;cursor:pointer;font-size:16px;line-height:1;padding:0 4px}
.cd-btn-close:hover{color:#fff}
`;



(function initWaterTune() {
    let winEl = null, pillEl = null;
    let curProfileKey = 'calm'; // 'calm' | 'moderate' | 'strong'
    let curSeasonKey = 'summer'; // 'summer' | 'spring' | 'autumn' | 'winter' | 'overcast'

    // Клонируем дефолтный конфиг из кода
    let liveCfg = JSON.parse(JSON.stringify(WATER_LEAF_CONFIG.water));

    // Загрузка из localStorage, если сохраняли ранее
    try {
      const saved = localStorage.getItem('wm_water_tune_cfg');
      if (saved) deepMerge(liveCfg, JSON.parse(saved));
    } catch (e) {}

    const saveCfg = () => {
      try { localStorage.setItem('wm_water_tune_cfg', JSON.stringify(liveCfg)); } catch (e) {}
      if (WM.slice3d && WM.slice3d.requestRender) WM.slice3d.requestRender();
    };



    function createUI() {
      if (winEl) return;
      if (!document.getElementById('wt-style')) {
        document.head.append(el('style', { id: 'wt-style', text: WT_CSS }));
      }

      winEl = el('div', { class: 'wt-win', style: 'display:none;' });
      pillEl = el('div', { class: 'wt-pill', text: '🌊 Вода: Тюнинг', onclick: () => openUI() });
      document.body.append(winEl, pillEl);

      // Шапка
      const head = el('div', { class: 'wt-head' },
        el('b', null, '🌊 Настройка воды (Live)'),
        el('button', { class: 'wt-btn-close', onclick: () => closeUI(), title: 'Закрыть' }, '✕')
      );

      // Тело
      const body = el('div', { class: 'wt-body' });

      // Подвал с кнопками (исправлено с btn() на el('button'))
      const foot = el('div', { class: 'wt-foot' },
        el('button', { class: 'wt-btn', onclick: () => copyToClipboard(), title: 'Скопировать объект для вставки в код' }, '📋 Копировать код'),
        el('button', { class: 'wt-btn sec', onclick: () => resetDefaults(), title: 'Сбросить к исходным настройкам' }, '↺ Сброс')
      );

      winEl.append(head, body, foot);

      // Перетаскивание окна
      let drag = null;
      head.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const r = winEl.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        head.setPointerCapture(e.pointerId);
      });
      head.addEventListener('pointermove', e => {
        if (!drag) return;
        winEl.style.left = Math.max(0, e.clientX - drag.dx) + 'px';
        winEl.style.top = Math.max(0, e.clientY - drag.dy) + 'px';
      });
      const endDrag = () => { drag = null; };
      head.addEventListener('pointerup', endDrag);
      head.addEventListener('pointercancel', endDrag);

      renderControls(body);
    }

    function renderControls(container) {
      container.textContent = '';

      // 1. СКОРОСТИ АНИМАЦИИ
      const rngWaveSpd = rng(0.1, 3.0, 0.05, liveCfg.textureSpeeds.wave, v => {
        liveCfg.textureSpeeds.wave = v; saveCfg();
      }, v => '×' + v.toFixed(2));

      const rngFlowSpd = rng(0.1, 3.0, 0.05, liveCfg.textureSpeeds.flow, v => {
        liveCfg.textureSpeeds.flow = v; saveCfg();
      }, v => '×' + v.toFixed(2));

      container.append(el('div', { class: 'wt-sec' },
        el('h4', { text: 'Скорость анимации текстур' }),
        el('div', { class: 'wt-row' }, el('label', { text: 'Скорость волн' }), rngWaveSpd),
        el('div', { class: 'wt-row' }, el('label', { text: 'Скорость течения' }), rngFlowSpd)
      ));

      // 2. ПРОФИЛИ ВЕТРА (ТАБЫ)
      const tabCalm = el('div', { class: 'wt-tab' + (curProfileKey === 'calm' ? ' active' : ''), text: 'Штиль (0-10)' });
      const tabMod  = el('div', { class: 'wt-tab' + (curProfileKey === 'moderate' ? ' active' : ''), text: 'Умеренный (10)' });
      const tabStr  = el('div', { class: 'wt-tab' + (curProfileKey === 'strong' ? ' active' : ''), text: 'Шторм (20+)' });

      const tabsWind = el('div', { class: 'wt-tabs' }, tabCalm, tabMod, tabStr);
      tabCalm.onclick = () => { curProfileKey = 'calm'; updateProfileUI(); };
      tabMod.onclick  = () => { curProfileKey = 'moderate'; updateProfileUI(); };
      tabStr.onclick  = () => { curProfileKey = 'strong'; updateProfileUI(); };

      const windControlsBox = el('div');

      const updateProfileUI = () => {
        [tabCalm, tabMod, tabStr].forEach((t, i) => {
          t.classList.toggle('active', ['calm', 'moderate', 'strong'][i] === curProfileKey);
        });
        windControlsBox.textContent = '';

        const p = liveCfg.windProfiles[curProfileKey];

        // Волны
        const wRows = [
          ['Амплитуда волн', 'ampScale', 0.1, 2.0, 0.05, 2],
          ['Частота / масштаб', 'freqScale', 0.5, 5.0, 0.1, 2],
          ['Рябь (ветер)', 'rippleStrength', 0.0, 4.0, 0.1, 1],
          ['Порог пены', 'foamThreshold', 0.05, 1.4, 0.02, 2], // Минимальный порог снижен с 0.3 до 0.05!
          ['Сила пены', 'foamStrength', 0.0, 3.0, 0.05, 2],
          ['Растяжение (ветер)', 'foamStretch', 0.2, 5.0, 0.05, 2],
          ['Искривление / варп', 'foamWarp', 0.0, 3.0, 0.05, 2],
          ['Масштаб барашков', 'foamScale', 0.2, 4.0, 0.05, 2],
          ['Отклик волнения', 'seaResponse', 0.1, 2.0, 0.05, 2]
        ].map(([title, key, min, max, step, dec]) => {
          if (p.waves[key] == null) p.waves[key] = (key === 'foamStretch' ? 1.6 : key === 'foamWarp' ? 1.2 : 1.0);
          const r = rng(min, max, step, p.waves[key], v => { p.waves[key] = v; saveCfg(); }, v => v.toFixed(dec));
          return el('div', { class: 'wt-row' }, el('label', { text: title }), r);
        });

        // Прибой и обратные накаты
        const sRows = [
          ['Ширина наката', 'barWidth', 0.1, 3.0, 0.05, 2],
          ['Скорость прибоя', 'breakSpeed', 0.1, 2.5, 0.05, 2],
          ['Затухание пены', 'backwashDecay', 1.0, 50.0, 1.0, 0],
          ['Пена у кромки', 'edgeFoam', 0.0, 2.0, 0.05, 2],
          ['Чувствит. к ветру', 'onshoreSensitivity', 0.1, 10.0, 0.1, 1],
          ['Ширина разлёта', 'spread', 0.5, 8.0, 0.1, 1],
          ['Дальность отката', 'backwashReach', 0.0, 3.0, 0.05, 2],
          ['Сила обратного наката', 'backwashStrength', 0.0, 3.0, 0.05, 2],
          ['Струи / нити отката', 'backwashTurb', 0.1, 3.0, 0.05, 2]
        ].map(([title, key, min, max, step, dec]) => {
          if (p.surf[key] == null) p.surf[key] = (key === 'backwashReach' ? 1.2 : key === 'backwashStrength' ? 1.0 : 1.4);
          const r = rng(min, max, step, p.surf[key], v => { p.surf[key] = v; saveCfg(); }, v => v.toFixed(dec));
          return el('div', { class: 'wt-row' }, el('label', { text: title }), r);
        });

        windControlsBox.append(
          el('div', { class: 'wt-sec' }, el('h4', { text: 'Волны в озёрах' }), ...wRows),
          el('div', { class: 'wt-sec' }, el('h4', { text: 'Прибойная зона (берег)' }), ...sRows)
        );
      };

      container.append(
        el('div', { class: 'wt-sec' },
          el('h4', { text: 'Профиль ветра' }),
          tabsWind,
          windControlsBox
        )
      );
      updateProfileUI();

      // 3. ПАЛИТРА ЦВЕТОВ (СЕЗОНЫ)
      const seasonTabs = [
        ['summer', 'Лето'], ['spring', 'Весна'], ['autumn', 'Осень'], ['winter', 'Зима'], ['overcast', 'Пасмурно']
      ].map(([k, t]) => {
        const tab = el('div', { class: 'wt-tab' + (curSeasonKey === k ? ' active' : ''), text: t });
        tab.onclick = () => { curSeasonKey = k; updateSeasonColorsUI(); };
        return { tab, k };
      });

      const tabsColor = el('div', { class: 'wt-tabs' }, ...seasonTabs.map(t => t.tab));
      const colorBox = el('div');

      const updateSeasonColorsUI = () => {
        seasonTabs.forEach(t => t.tab.classList.toggle('active', t.k === curSeasonKey));
        colorBox.textContent = '';
        const sc = liveCfg.colors[curSeasonKey];

        const pickers = [
          ['Кромка (Edge)', 'edge'],
          ['Средняя (Mid)', 'mid'],
          ['Глубина (Deep)', 'deep']
        ].map(([lbl, prop]) => {
          const inp = el('input', { type: 'color', class: 'wt-cpick', value: sc[prop] });
          const code = el('span', { class: 'wt-val', text: sc[prop] });
          inp.oninput = () => { sc[prop] = inp.value; code.textContent = inp.value; saveCfg(); };
          return el('div', { class: 'wt-col-row' }, el('label', { text: lbl }), inp, code);
        });

        colorBox.append(...pickers);
      };

      container.append(
        el('div', { class: 'wt-sec' },
          el('h4', { text: 'Градиенты цвета воды' }),
          tabsColor,
          colorBox
        )
      );
      updateSeasonColorsUI();
    }

    function rng(min, max, step, val, on, fmt) {
      const inp = el('input', { type: 'range', min, max, step, class: 'wt-rng', value: val });
      const out = el('span', { class: 'wt-val', text: fmt ? fmt(+val) : val });
      inp.addEventListener('input', () => {
        out.textContent = fmt ? fmt(+inp.value) : inp.value;
        on(+inp.value);
      });
      return inp;
    }

    function openUI() {
      createUI();
      winEl.style.display = 'flex';
      pillEl.style.display = 'none';
    }

    function closeUI() {
      if (winEl) winEl.style.display = 'none';
      if (pillEl) pillEl.style.display = 'block';
    }

    function resetDefaults() {
      if (!confirm('Сбросить все настройки воды к стандартным?')) return;
      liveCfg = JSON.parse(JSON.stringify(WATER_LEAF_CONFIG.water));
      localStorage.removeItem('wm_water_tune_cfg');
      createUI();
      renderControls(winEl.querySelector('.wt-body'));
      if (WM.slice3d && WM.slice3d.requestRender) WM.slice3d.requestRender();
    }

    function copyToClipboard() {
      const code = JSON.stringify(liveCfg, null, 2);
      navigator.clipboard.writeText(code).then(() => {
        alert('Параметры скопированы в буфер обмена!\n\nМожете вставить их в поле WATER_LEAF_CONFIG.water в коде.');
      }).catch(() => {
        prompt('Скопируйте настройки вручную:', code);
      });
    }

    // Экспорт наружу
    window.waterTune = WM.waterTune = {
      open: openUI,
      close: closeUI,
      toggle: () => {
        createUI();
        if (!winEl || winEl.style.display === 'none') openUI(); else closeUI();
      },
      getConfig: () => liveCfg,
      reloadFromStorage() {
        liveCfg = JSON.parse(JSON.stringify(WATER_LEAF_CONFIG.water));
        try {
          const saved = localStorage.getItem('wm_water_tune_cfg');
          if (saved) deepMerge(liveCfg, JSON.parse(saved));
        } catch (e) {}
        if (winEl) renderControls(winEl.querySelector('.wt-body'));
      }
    };

    // Автоматическое открытие отключено — панель скрыта по умолчанию.
    // Для вызова через консоль браузера используйте:
    //   waterTune.open()   или   WM.waterTune.open()
    //   waterTune.toggle() или   WM.waterTune.toggle()
  })();
window.copyAllSettings = () => WM.slice3d.copyAllSettings();
  window.pasteAllSettings = (str) => WM.slice3d.pasteAllSettings(str);
  window.resetAllSettings = () => WM.slice3d.resetAllSettings();


// ===========================================================================
// СИНТЕТИЧЕСКИЙ РЕЛЬЕФ ДЛЯ АЭРОДИНАМИЧЕСКИХ ТЕСТОВ ОБЛАКОВ
// ===========================================================================
function generateAerodynamicTestDEM(Nx, Ny, W, H) {
  const data = new Float32Array(Nx * Ny);
  const cx = 0.0, cz = 0.0; // Центр преграды
  const span = Math.max(W, H);

  for (let j = 0; j < Ny; j++) {
    const pz = (j / (Ny - 1) - 0.5) * H;
    for (let i = 0; i < Nx; i++) {
      const px = (i / (Nx - 1) - 0.5) * W;

      // 1. Левый главный пик (высокий скалистый массив)
      const d1 = Math.hypot(px - (-span * 0.16), pz - (-span * 0.05));
      const peak1 = Math.exp(-Math.pow(d1 / (span * 0.14), 2.0)) * 520.0;

      // 2. Правый пик (круглый монолитный купол)
      const d2 = Math.hypot(px - (span * 0.18), pz - (span * 0.02));
      const peak2 = Math.exp(-Math.pow(d2 / (span * 0.15), 1.8)) * 440.0;

      // 3. Седловина / перевал между пиками (высота ~180м)
      const dCol = Math.hypot(px, pz);
      const colPass = Math.exp(-Math.pow(dCol / (span * 0.22), 2.2)) * 190.0;

      // 4. Глубокий каньон / ущелье на выходе
      const canyon = (1.0 - Math.exp(-Math.pow(px / (span * 0.06), 2.0))) * 80.0;

      // 5. Мелкие складки и уступы
      const micro = Math.sin(px * 0.015) * Math.cos(pz * 0.015) * 14.0;

      const idx = j * Nx + i;
      data[idx] = Math.max(0.0, Math.max(peak1, peak2) + colPass - canyon + micro + 50.0);
    }
  }

  let hMin = 1e9, hMax = -1e9;
  for (let i = 0; i < data.length; i++) {
    if (data[i] < hMin) hMin = data[i];
    if (data[i] > hMax) hMax = data[i];
  }
  return { data, hMin, hMax };
}

  (function initCreepingFogDev() {
    let winEl = null, pillEl = null;

    const DEFAULT_CONFIG = {
      chain: {
        flexibility: 0.1,
        headWeight: 0.2,
        steerDist: 2.25,
        steerStrength: 4,
        probeSpread: 2.3,
        tailLag: 0.75,
        length: 0.65
      },
      physics: {
        orographicLift: 1.95,
        leeDescentRate: 0.02,
        maxClimbM: 200,
        climbResistance: 0.5,
        wallDissolve: 2.25,
        valleyMagnet: 0.6
      },
      collision: {
        contactDeform: 1.8,
        contactCurl: 0.95,
        contactErode: 0,
        contactDist: 40
      },
      groundSpread: {
        zoneM: 50,
        width: 1.2,
        flatten: 0.85,
        softness: 1.5
      },
      morph: {
        speed: 0.95,
        turbulence: 0.7,
        scale: 2.1,
        puffRoll: 0,
        breatheAmp: 0.12
      },
      volume: {
        selfShadow: 0.75,
        shadowLen: 1.2,
        coreDarken: 0.05,
        bottomShade: 0.5,
        normalMicro: 1,
        deepGorgeDarken: 0.6,
        lowAltDarken: 0.65,
        lowAltColor: '#4938ff'
      },
      light: {
        silver: 0.25,
        translucency: 0,
        coolShadow: 0.2,
        ambientBoost: 1.2,
        sunGlow: 1.8,
        mieG: 0.95,
        glowDesat: 0,
        sunIntensity: 0.7,
        cloudBrightness: 1.25,
        cloudSaturation: 0.6,
        powderStrength: 0.6,
        groundBounceIntensity: 1.3,
        groundBounceTint: 1
      },
      shape: {
        billowDetail: 0,
        verticalSpread: 0.26,
        aspectY: 1.15,
        bottomFlat: 1.1,
        noiseStretchY: 0,
        localUV: true,
        noiseScaleX: 1.1,
        noiseScaleY: 1.3,
        noiseRotation: -2.79,
        noiseSpeed: 0.8,
        noiseContrast: 0.75,
        noiseBias: -0.44,
        windwardErosion: 0.9,
        wispFrequency: 0.2,
        curlVorticity: 0,
        chainMeander: 0.55,
        shapeTaper: 1.55,
        chainGaps: 0,
        radiusJitter: 0.25
      },
      motion: {
        altShear: 0.7,
        sizeSpeed: 0.6,
        bob: 9
      },
      rendering: {
        densityCurve: 0.2,
        softTerrainDist: 8.5,
        scatterForward: 30,
        edgeSoft: 0.3,
        alphaMultiplier: 0.6
      },
      behavior: {
        weatherLink: 0
      },
      _testGroundActive: false
    };

const PRESETS = {
  '☁️ Объёмные кучевые': {
    volume: { selfShadow: 1.3, shadowLen: 0.55, coreDarken: 0.5, bottomShade: 0.55, normalMicro: 0.7 },
    light: { silver: 1.4, translucency: 0.5, coolShadow: 0.6, ambientBoost: 1.0 },
    shape: { billowDetail: 0.45, verticalSpread: 0.4 },
    rendering: { densityCurve: 1.2, edgeSoft: 0.9 }
  },
  '🌫 Лёгкая дымка': {
    volume: { selfShadow: 0.3, shadowLen: 0.3, coreDarken: 0.1, bottomShade: 0.15, normalMicro: 0.2 },
    light: { silver: 0.3, translucency: 0.6, coolShadow: 0.3, ambientBoost: 1.2 },
    shape: { billowDetail: 0.1, verticalSpread: 0.1 },
    rendering: { densityCurve: 0.6, edgeSoft: 1.6 }
  },
  '⛈ Грозовые': {
    volume: { selfShadow: 1.8, shadowLen: 0.6, coreDarken: 0.85, bottomShade: 0.8, normalMicro: 0.6 },
    light: { silver: 0.4, translucency: 0.15, coolShadow: 0.9, ambientBoost: 0.7 },
    shape: { billowDetail: 0.5, verticalSpread: 0.5 },
    rendering: { densityCurve: 1.4, edgeSoft: 0.8 }
  },
  '▭ Плоские (как раньше)': {
    volume: { selfShadow: 0, shadowLen: 0.45, coreDarken: 0, bottomShade: 0, normalMicro: 0.32 },
    light: { silver: 0, translucency: 0, coolShadow: 0, ambientBoost: 1.0 },
    shape: { billowDetail: 0, verticalSpread: 0 },
    motion: { altShear: 0, sizeSpeed: 0, bob: 0 },
    chain: { length: 1.0 },
    rendering: { edgeSoft: 1.0 }
  }
};


    let liveCfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));

    try {
      const saved = localStorage.getItem('wm_creep_dev_cfg');
      if (saved) deepMerge(liveCfg, JSON.parse(saved));
    } catch (e) {}



    const saveCfg = () => {
      try { localStorage.setItem('wm_creep_dev_cfg', JSON.stringify(liveCfg)); } catch (e) {}
      if (WM.slice3d && WM.slice3d.requestRender) WM.slice3d.requestRender();
    };



    function createUI() {
      if (winEl) return;
      if (!document.getElementById('cd-style')) {
        document.head.append(el('style', { id: 'cd-style', text: CD_CSS }));
      }

      winEl = el('div', { class: 'cd-win', style: 'display:none;' });
      document.body.append(winEl);


      const head = el('div', { class: 'cd-head' },
        el('b', null, '☁️ Стелящиеся облака (Dev-физика)'),
        el('button', { class: 'cd-btn-close', onclick: () => closeUI(), title: 'Закрыть' }, '✕')
      );

      const body = el('div', { class: 'cd-body' });

      const foot = el('div', { class: 'cd-foot' },
        el('button', { class: 'cd-btn', onclick: () => copyConfig(), title: 'Скопировать JSON параметров' }, '📋 Копировать'),
        el('button', { class: 'cd-btn sec', onclick: () => resetConfig(), title: 'Сбросить к дефолту' }, '↺ Сброс')
      );

      winEl.append(head, body, foot);

      // Dragging
      let drag = null;
      head.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const r = winEl.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        head.setPointerCapture(e.pointerId);
      });
      head.addEventListener('pointermove', e => {
        if (!drag) return;
        winEl.style.left = Math.max(0, e.clientX - drag.dx) + 'px';
        winEl.style.top = Math.max(0, e.clientY - drag.dy) + 'px';
        winEl.style.right = 'auto';
      });
      const endDrag = () => { drag = null; };
      head.addEventListener('pointerup', endDrag);
      head.addEventListener('pointercancel', endDrag);

      renderControls(body);
    }

    function renderControls(container) {
      container.textContent = '';
      const makeRng = (title, obj, key, min, max, step, dec) => {
        const inp = el('input', { type: 'range', min, max, step, class: 'cd-rng', value: obj[key] });
        const out = el('span', { class: 'cd-val', text: (+obj[key]).toFixed(dec) });
        inp.addEventListener('input', () => { obj[key] = +inp.value; out.textContent = (+inp.value).toFixed(dec); saveCfg(); });
        return el('div', { class: 'cd-row' }, el('label', { text: title }), inp, out);
      };
      const makeColor = (title, obj, key) => {
        const cur = obj[key] || '#4a5d78';
        const inp = el('input', {
          type: 'color',
          value: cur,
          style: 'flex:0 0 38px;height:22px;padding:0 2px;border:1px solid #4a5568;border-radius:4px;background:#2d3748;cursor:pointer'
        });
        const out = el('span', { class: 'cd-val', text: cur });
        inp.addEventListener('input', () => {
          obj[key] = inp.value;
          out.textContent = inp.value;
          saveCfg();
        });
        return el('div', { class: 'cd-row' }, el('label', { text: title }), inp, out);
      };
      const sec = (t, ...rows) => el('div', { class: 'cd-sec' }, el('h4', { text: t }), ...rows);

      // КНОПКА ТЕСТОВОГО ПОЛИГОНА
      const btnTestGround = el('button', {
        class: 'cd-btn',
        style: 'background:#975a16;border-color:#d69e2e;margin-bottom:8px;width:100%',
        title: 'Включает синтетическую гору с седловиной и направляет ветер точно в лоб скале',
        onclick: () => toggleTestGround()
      }, (liveCfg._testGroundActive ? '✕ Вернуть исходную местность' : '⛰️ Запустить полигон (Wind Tunnel)'));

      // Пресеты
      container.append(sec('Режимы и Пресеты',
        btnTestGround,
        el('div', { style: 'display:flex;flex-wrap:wrap;gap:5px' },
          ...Object.keys(PRESETS).map(name => el('button', {
            class: 'cd-btn sec', style: 'flex:1 1 45%',
            onclick: () => { deepMerge(liveCfg, JSON.parse(JSON.stringify(PRESETS[name]))); saveCfg(); renderControls(container); }
          }, name))
        )
      ));



  const c = liveCfg;
  container.append(
    sec('1. Объём и самозатенение',
      makeRng('Самозатенение', c.volume, 'selfShadow', 0, 3, 0.05, 2),
      makeRng('Длина тени (радиусы)', c.volume, 'shadowLen', 0.1, 1.2, 0.05, 2),
      makeRng('Тёмное ядро', c.volume, 'coreDarken', 0, 1, 0.05, 2),
      makeRng('Затемнение низа (AO)', c.volume, 'bottomShade', 0, 1, 0.05, 2),
      makeRng('Глубокая тень (ущелья)', c.volume, 'deepGorgeDarken', 0, 2.0, 0.05, 2),
      makeRng('Стремление к цвету низа', c.volume, 'lowAltDarken', 0, 2.0, 0.05, 2),
      makeColor('Цвет нижних облаков', c.volume, 'lowAltColor')),
    sec('2. Свет и солнце',
      makeRng('Яркость на солнце', c.light, 'sunGlow', 0, 15, 0.2, 1),
      makeRng('Ореол солнца (Ми g)', c.light, 'mieG', 0.15, 0.95, 0.02, 2),
      makeRng('Отбеливание на просвет', c.light, 'glowDesat', 0, 1, 0.05, 2),
      makeRng('Сахарная пудра (Beer-Powder)', c.light, 'powderStrength', 0.0, 2.0, 0.05, 2),
      makeRng('Подсветка от земли (Bounce)', c.light, 'groundBounceIntensity', 0.0, 2.0, 0.05, 2),
      makeRng('Цвет земли/снега (Tint)', c.light, 'groundBounceTint', 0.0, 1.0, 0.05, 2),
      makeRng('Серебряная кайма', c.light, 'silver', 0, 3, 0.05, 2),
      makeRng('Просвет тонких частей', c.light, 'translucency', 0, 2, 0.05, 2),
      makeRng('Холодные тени', c.light, 'coolShadow', 0, 1, 0.05, 2),
      makeRng('Рассеянный свет', c.light, 'ambientBoost', 0.3, 2, 0.05, 2),
      makeRng('Интенсивность солнца', c.light, 'sunIntensity', 0.0, 3.0, 0.05, 2),
      makeRng('Яркость облака', c.light, 'cloudBrightness', 0.2, 2.0, 0.05, 2),
      makeRng('Насыщенность', c.light, 'cloudSaturation', 0.0, 2.0, 0.05, 2)),
    sec('3. Геометрия и форма облака',
      makeRng('Форма цепи (0=вал, 1=комета, 2=островки)', c.shape, 'shapeTaper', 0.0, 2.0, 0.05, 2),
      makeRng('Извилистость цепи (Meander)', c.shape, 'chainMeander', 0.0, 2.0, 0.05, 2),
      makeRng('Разрывы цепи (Gaps)', c.shape, 'chainGaps', 0.0, 1.0, 0.05, 2),
      makeRng('Разброс радиусов клубов', c.shape, 'radiusJitter', 0.0, 1.0, 0.05, 2),
      makeRng('Эрозия на ветру (Shredding)', c.shape, 'windwardErosion', 0.0, 2.0, 0.05, 2),
      makeRng('Частота волокон (Wisps)', c.shape, 'wispFrequency', 0.2, 4.0, 0.05, 2),
      makeRng('Вихри (Curl Noise)', c.shape, 'curlVorticity', 0.0, 2.0, 0.05, 2),
      makeRng('Высота / сплющивание', c.shape, 'aspectY', 0.15, 1.5, 0.02, 2),
      makeRng('Плоская подошва', c.shape, 'bottomFlat', 0.0, 1.5, 0.05, 2),
      makeRng('Вертикаль шума (Y-stretch)', c.shape, 'noiseStretchY', 0.0, 1.5, 0.02, 2),
      el('div', { class: 'cd-row' },
        el('label', { text: 'Локальный UV-шум' }),
        (() => {
          const chkBox = el('input', { type: 'checkbox' });
          chkBox.checked = !!c.shape.localUV;
          chkBox.onchange = () => { c.shape.localUV = chkBox.checked; saveCfg(); };
          return chkBox;
        })()
      ),
      makeRng('Завитки кромки', c.shape, 'billowDetail', 0, 1, 0.02, 2),
      makeRng('Вертикальный разброс', c.shape, 'verticalSpread', 0, 1, 0.02, 2),
      makeRng('Мягкость краёв', c.rendering, 'edgeSoft', 0.3, 3, 0.05, 2),
      makeRng('Плотность / резкость', c.rendering, 'densityCurve', 0.2, 2.5, 0.05, 2),
      makeRng('Масштаб шума X', c.shape, 'noiseScaleX', 0.1, 5.0, 0.05, 2),
      makeRng('Масштаб шума Y', c.shape, 'noiseScaleY', 0.1, 5.0, 0.05, 2),
      makeRng('Поворот шума (рад)', c.shape, 'noiseRotation', -3.14, 3.14, 0.05, 2),
      makeRng('Скорость шума', c.shape, 'noiseSpeed', 0.0, 5.0, 0.05, 2),
      makeRng('Контраст шума', c.shape, 'noiseContrast', 0.1, 3.0, 0.05, 2),
      makeRng('Смещение шума', c.shape, 'noiseBias', -0.5, 0.5, 0.02, 2),
      makeRng('Прозрачность (альфа)', c.rendering, 'alphaMultiplier', 0.1, 2.0, 0.05, 2),
      makeRng('Длина цепочки', c.chain, 'length', 0.4, 2.5, 0.05, 2)
    ),
    sec('4. Движение',
      makeRng('Сдвиг ветра по высоте', c.motion, 'altShear', 0, 1, 0.05, 2),
      makeRng('Мелкие быстрее', c.motion, 'sizeSpeed', 0, 1, 0.05, 2),
      makeRng('Покачивание (м)', c.motion, 'bob', 0, 40, 0.5, 1),
      makeRng('Скорость морфинга', c.morph, 'speed', 0, 4, 0.05, 2),
      makeRng('Сила кипения', c.morph, 'turbulence', 0, 3, 0.05, 2),
      makeRng('Масштаб вихрей', c.morph, 'scale', 0.2, 3, 0.05, 2),
      makeRng('Вращение клубов', c.morph, 'puffRoll', 0, 3, 0.05, 2),
      makeRng('Пульсация дыхания', c.morph, 'breatheAmp', 0, 0.3, 0.01, 2)),
    sec('5. Обтекание гор, перевалы и растворение',
      makeRng('Макс. подъём по Y (м)', c.physics, 'maxClimbM', 5, 200, 5, 0),
      makeRng('Сопротивление подъёму', c.physics, 'climbResistance', 0, 2, 0.05, 2),
      makeRng('Притяжение к ущельям', c.physics, 'valleyMagnet', 0.2, 3, 0.05, 2),
      makeRng('Растворение в скалах', c.physics, 'wallDissolve', 0.2, 3, 0.05, 2),
      makeRng('Дальность радара', c.chain, 'steerDist', 0.4, 3.5, 0.05, 2),
      makeRng('Ширина веера (радар)', c.chain, 'probeSpread', 0.3, 3.5, 0.05, 2),
      makeRng('Сила уклонения', c.chain, 'steerStrength', 0.2, 4, 0.05, 2),
      makeRng('Гибкость цепочки', c.chain, 'flexibility', 0, 1, 0.05, 2),
      makeRng('Вес головы цепочки', c.chain, 'headWeight', 0.1, 2, 0.05, 2),
      makeRng('Запаздывание хвоста', c.chain, 'tailLag', 0, 2, 0.05, 2),
      makeRng('Наветренный подъём', c.physics, 'orographicLift', 0.2, 2.5, 0.05, 2),
      makeRng('Крутизна спуска (подветр.)', c.physics, 'leeDescentRate', 0.02, 0.45, 0.01, 2),
      makeRng('Мягкое касание скал (м)', c.rendering, 'softTerrainDist', 0.5, 25, 0.5, 1)
    ),
    sec('6. Деформация и завихрение о скалы (Curl Collision)',
      el('div', { class: 'cd-row' },
        el('label', { text: '💡 Подсветка зоны Curl' }),
        (() => {
          const chkBox = el('input', { type: 'checkbox' });
          const st = (typeof inst !== 'undefined' && inst) ? inst.ST : null;
          chkBox.checked = !!(st && st.view && st.view.cloudTune && st.view.cloudTune.debugMask);
          chkBox.onchange = () => {
            if (typeof inst !== 'undefined' && inst && inst.ST) {
              inst.ST.view = inst.ST.view || {};
              inst.ST.view.cloudTune = inst.ST.view.cloudTune || {};
              inst.ST.view.cloudTune.debugMask = chkBox.checked ? 1 : 0;
              if (inst.save) inst.save();
              if (inst.requestRender) inst.requestRender();
            }
            saveCfg();
          };
          return chkBox;
        })()
      ),
      makeRng('Отталкивание от скалы', c.collision, 'contactDeform', 0.0, 3.0, 0.05, 2),
      makeRng('Завихрение пара (Curl)', c.collision, 'contactCurl', 0.0, 3.0, 0.05, 2),
      makeRng('Рассеяние при ударе', c.collision, 'contactErode', 0.0, 2.0, 0.05, 2),
      makeRng('Дистанция контакта (м)', c.collision, 'contactDist', 2.0, 40.0, 1.0, 0)
    ),
    sec('7. Растекание по поверхности (Ground Spread)',
      makeRng('Зона срабатывания (м)', c.groundSpread, 'zoneM', 5.0, 150.0, 5.0, 0),
      makeRng('Ширина растекания', c.groundSpread, 'width', 0.0, 12.5, 0.05, 2),
      makeRng('Приплющивание низа', c.groundSpread, 'flatten', 0.0, 1.5, 0.05, 2),
      makeRng('Мягкость шлейфа', c.groundSpread, 'softness', 0.0, 1.5, 0.05, 2)
    )
  );
}

function toggleTestGround() {
      if (!inst) return;
      const g = inst.get();
      if (!g || !g.S) return;

      liveCfg._testGroundActive = !liveCfg._testGroundActive;

      if (liveCfg._testGroundActive) {
        // Сохраняем оригинальный рельеф
        if (!inst._savedOriginalHeight) {
          inst._savedOriginalHeight = new Float32Array(g.S.height);
          inst._savedHMin = g.S.hMin;
          inst._savedHMax = g.S.hMax;
          inst._savedRelief = g.S.relief;
        }

        const testDEM = generateAerodynamicTestDEM(g.S.Nx, g.S.Ny, g.S.W, g.S.H);
        g.S.height.set(testDEM.data);
        g.S.hMin = testDEM.hMin;
        g.S.hMax = testDEM.hMax;
        g.S.relief = testDEM.hMax - testDEM.hMin;

        // Направляем ветер строго перпендикулярно массиву (в лоб перевалу)
        inst.ST.view.windAdv.autoDir = false;
        inst.ST.view.windAdv.bendAngle = Math.PI * 0.5; // С юга на север
        inst.ST.view.wind = 6.5;

        // Оптимальный высотный эшелон облаков прямо по центру седловины
        inst.ST.view.creepingFogMinAlt = testDEM.hMin + 60.0;
        inst.ST.view.creepingFogMaxAlt = testDEM.hMin + 280.0;
        inst.ST.view.creepingFogHover  = 16.0;
        inst.ST.view.creepingFogCount  = 26;
        inst.ST.view.creepingFogSize   = 180.0;

        // Камера ставится в эффектный ракурс облёта
        inst.cam.yaw = 0.85;
        inst.cam.pitch = 0.38;
        inst.cam.dist = Math.max(g.S.W, g.S.H) * 0.95;
        inst.cam.target = [0, (g.S.relief * inst.zEff()) * 0.35, 0];

        inst.rebuild();
      } else {
        // Возвращаем исходную местность
        if (inst._savedOriginalHeight) {
          g.S.height.set(inst._savedOriginalHeight);
          g.S.hMin = inst._savedHMin;
          g.S.hMax = inst._savedHMax;
          g.S.relief = inst._savedRelief;
          inst._savedOriginalHeight = null;
        }
        inst.ST.view.windAdv.autoDir = true;
        inst.rebuild();
      }

      saveCfg();
      renderControls(winEl.querySelector('.cd-body'));
    }



    function openUI() {
      createUI();
      winEl.style.display = 'flex';
    }

    function closeUI() {
      if (winEl) winEl.style.display = 'none';
    }
    function resetConfig() {
      if (!confirm('Сбросить все dev-настройки облаков к заводским?')) return;
      liveCfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
      localStorage.removeItem('wm_creep_dev_cfg');
      createUI();
      renderControls(winEl.querySelector('.cd-body'));
      if (WM.slice3d && WM.slice3d.requestRender) WM.slice3d.requestRender();
    }

    function copyConfig() {
      const txt = JSON.stringify(liveCfg, null, 2);
      navigator.clipboard.writeText(txt).then(() => {
        alert('Конфигурация облаков скопирована в буфер обмена!');
      }).catch(() => {
        prompt('Скопируйте конфиг вручную:', txt);
      });
    }

    window.creepDev = WM.creepDev = {
      open: openUI,
      close: closeUI,
      toggle: () => (winEl && winEl.style.display === 'flex' ? closeUI() : openUI()),
      getConfig: () => liveCfg,
      reloadFromStorage() {
        liveCfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
        try {
          const saved = localStorage.getItem('wm_creep_dev_cfg');
          if (saved) deepMerge(liveCfg, JSON.parse(saved));
        } catch (e) {}
        if (winEl) renderControls(winEl.querySelector('.cd-body'));
      }
    };
    // Удалите или закомментируйте эти строки:
    // setTimeout(() => {
    //   openUI();
    // }, 400);

  })();
// ===========================================================================
  // DEV-МЕНЮ ТОНКОЙ НАСТРОЙКИ ВЕТРА (1 / 10 / 20 м/с + ГЛОБАЛЬНАЯ МАСКА)
  // После настройки нажмите «📋 Копировать для кода», замените WIND_TUNE_CONFIG
  // и удалите этот блок initWindDev().
  // ===========================================================================
  (function initWindDev() {
    const WIND_LS = 'wm_wind_dev_cfg';
    let winEl = null, pillEl = null;
    let curSpeedKey = 'p10';    // 'p1' | 'p10' | 'p20'
    let curTab = 'global';      // 'global' | 'grass' | 'trees'
    let liveCfg = JSON.parse(JSON.stringify(WIND_TUNE_CONFIG));

    try {
      const saved = localStorage.getItem(WIND_LS);
      if (saved) deepMerge(liveCfg, JSON.parse(saved));
    } catch (e) {}

    const saveCfg = () => {
      try { localStorage.setItem(WIND_LS, JSON.stringify(liveCfg)); } catch (e) {}
      if (inst) inst.requestRender();
    };

    const setTestWind = (speedMps, angleDeg) => {
      if (!inst) return;
      if (inst.ST.time.mode === 'auto') inst.ST.time.mode = 'manual';
      if (speedMps != null) inst.ST.view.wind = speedMps;
      if (angleDeg != null) {
        inst.ST.view.windAdv = inst.ST.view.windAdv || {};
        inst.ST.view.windAdv.autoDir = false;
        inst.ST.view.windAdv.bendAngle = angleDeg * DEG;
      }
      inst.save();
      inst.setters.env();
      inst.ui.refreshAll();
    };

    const WIND_PRESETS = {
      '🍃 Тихий бриз': {
        global: {
          valleyShield: 0.75, ridgeBoost: 1.35,
          p1:  { frontSpeed: 2.5, frontSize: 180, frontWidth: 180, frontFreq: 0.30, frontShape: 0.15, frontContrast: 0.28, frontWarp: 0.7, channelStrength: 0.15, channelWidth: 140, lullAmount: 0.55, lullScale: 240, vortexStrength: 0.30, vortexScale: 100 },
          p10: { frontSpeed: 8.5, frontSize: 160, frontWidth: 170, frontFreq: 0.45, frontShape: 0.30, frontContrast: 0.22, frontWarp: 0.9, channelStrength: 0.30, channelWidth: 120, lullAmount: 0.45, lullScale: 260, vortexStrength: 0.45, vortexScale: 85 }
        },
        grass: {
          p1:  { baseBend: 0.02, gustBend: 0.12, gustSwayMul: 1.25, pinning: 0.0, dirAlign: 0.20, dirChaos: 0.65, waveAmp: 0.08, waveLen: 28, waveSpeed: 0.9, waveCross: 0.35, flutterAmp: 0.01, flutterSpeed: 2.0, microTurb: 0.05, microTurbSpeed: 0.6, bendCurve: 1.2 },
          p10: { baseBend: 0.15, gustBend: 0.35, gustSwayMul: 1.45, pinning: 0.20, dirAlign: 0.60, dirChaos: 0.35, waveAmp: 0.22, waveLen: 24, waveSpeed: 1.9, waveCross: 0.30, flutterAmp: 0.05, flutterSpeed: 4.0, microTurb: 0.12, microTurbSpeed: 1.3, bendCurve: 1.1 }
        }
      },
      '🌾 Литературные волны': {
        global: {
          p1:  { frontSpeed: 5.0, frontSize: 130, frontWidth: 240, frontFreq: 0.50, frontShape: 0.85, frontContrast: 0.18, frontWarp: 0.4, channelStrength: 0.20, channelWidth: 160, lullAmount: 0.25, lullScale: 300, vortexStrength: 0.15, vortexScale: 120 },
          p10: { frontSpeed: 14.0, frontSize: 110, frontWidth: 260, frontFreq: 0.65, frontShape: 0.90, frontContrast: 0.14, frontWarp: 0.5, channelStrength: 0.30, channelWidth: 140, lullAmount: 0.20, lullScale: 320, vortexStrength: 0.20, vortexScale: 100 },
          p20: { frontSpeed: 24.0, frontSize: 95, frontWidth: 280, frontFreq: 0.82, frontShape: 0.95, frontContrast: 0.10, frontWarp: 0.6, channelStrength: 0.45, channelWidth: 120, lullAmount: 0.15, lullScale: 340, vortexStrength: 0.25, vortexScale: 90 }
        },
        grass: {
          p1:  { baseBend: 0.06, gustBend: 0.24, gustSwayMul: 1.5, pinning: 0.1, dirAlign: 0.55, dirChaos: 0.25, waveAmp: 0.18, waveLen: 24, waveSpeed: 1.6, waveCross: 0.15, flutterAmp: 0.03, flutterSpeed: 3.0, microTurb: 0.05, microTurbSpeed: 0.8, bendCurve: 1.0 },
          p10: { baseBend: 0.32, gustBend: 0.58, gustSwayMul: 1.8, pinning: 0.5, dirAlign: 0.85, dirChaos: 0.15, waveAmp: 0.36, waveLen: 20, waveSpeed: 2.7, waveCross: 0.12, flutterAmp: 0.08, flutterSpeed: 5.0, microTurb: 0.10, microTurbSpeed: 1.5, bendCurve: 0.9 },
          p20: { baseBend: 0.68, gustBend: 0.65, gustSwayMul: 2.1, pinning: 0.85, dirAlign: 0.98, dirChaos: 0.05, waveAmp: 0.42, waveLen: 16, waveSpeed: 4.0, waveCross: 0.08, flutterAmp: 0.16, flutterSpeed: 7.5, microTurb: 0.18, microTurbSpeed: 2.5, bendCurve: 0.8 }
        }
      },
      '🌪️ Вихри и потоки': {
        global: {
          p10: { frontSpeed: 11.0, frontSize: 100, frontWidth: 90, frontFreq: 0.60, frontShape: 0.15, frontContrast: 0.12, frontWarp: 1.4, channelStrength: 0.80, channelWidth: 65, lullAmount: 0.50, lullScale: 180, vortexStrength: 1.15, vortexScale: 55 },
          p20: { frontSpeed: 22.0, frontSize: 85, frontWidth: 80, frontFreq: 0.78, frontShape: 0.20, frontContrast: 0.08, frontWarp: 1.7, channelStrength: 0.90, channelWidth: 55, lullAmount: 0.40, lullScale: 160, vortexStrength: 1.40, vortexScale: 45 }
        },
        grass: {
          p10: { baseBend: 0.20, gustBend: 0.65, gustSwayMul: 1.9, pinning: 0.25, dirAlign: 0.75, dirChaos: 0.35, waveAmp: 0.26, waveLen: 18, waveSpeed: 2.6, waveCross: 0.42, flutterAmp: 0.14, flutterSpeed: 6.5, microTurb: 0.32, microTurbSpeed: 2.8, bendCurve: 1.0 },
          p20: { baseBend: 0.55, gustBend: 0.85, gustSwayMul: 2.3, pinning: 0.60, dirAlign: 0.92, dirChaos: 0.18, waveAmp: 0.34, waveLen: 14, waveSpeed: 4.2, waveCross: 0.48, flutterAmp: 0.30, flutterSpeed: 9.5, microTurb: 0.45, microTurbSpeed: 4.0, bendCurve: 0.85 }
        },
        trees: {
          p10: { baseLean: 0.12, gustLean: 0.38, gustSwayMul: 1.8, pinning: 0.25, dirChaos: 0.30, swayAmp: 0.18, swaySpeed: 1.8, swayCross: 0.70, trunkExp: 1.5, branchAmp: 0.10, branchSpeed: 4.0, leafFlutter: 0.10, leafSpeed: 6.5, microTurb: 0.28, turbSpeed: 2.2 },
          p20: { baseLean: 0.30, gustLean: 0.62, gustSwayMul: 2.2, pinning: 0.55, dirChaos: 0.20, swayAmp: 0.32, swaySpeed: 2.6, swayCross: 0.85, trunkExp: 1.2, branchAmp: 0.20, branchSpeed: 6.5, leafFlutter: 0.20, leafSpeed: 10.5, microTurb: 0.42, turbSpeed: 3.4 }
        }
      },
      '⛈️ Жёсткий шторм': {
        global: {
          valleyShield: 0.40, ridgeBoost: 2.1,
          p10: { frontSpeed: 16.0, frontSize: 110, frontWidth: 140, frontFreq: 0.65, frontShape: 0.60, frontContrast: 0.08, frontWarp: 0.9, channelStrength: 0.60, channelWidth: 90, lullAmount: 0.40, lullScale: 240, vortexStrength: 0.65, vortexScale: 65 },
          p20: { frontSpeed: 32.0, frontSize: 95, frontWidth: 160, frontFreq: 0.88, frontShape: 0.78, frontContrast: 0.04, frontWarp: 1.2, channelStrength: 0.85, channelWidth: 75, lullAmount: 0.25, lullScale: 220, vortexStrength: 0.95, vortexScale: 50 }
        },
        grass: {
          p20: { baseBend: 0.92, gustBend: 0.75, gustSwayMul: 2.4, pinning: 0.95, dirAlign: 1.0, dirChaos: 0.05, waveAmp: 0.22, waveLen: 15, waveSpeed: 4.8, waveCross: 0.15, flutterAmp: 0.34, flutterSpeed: 10.5, microTurb: 0.35, microTurbSpeed: 4.2, bendCurve: 0.70 }
        },
        trees: {
          p20: { baseLean: 0.52, gustLean: 0.65, gustSwayMul: 2.4, pinning: 0.88, dirChaos: 0.08, swayAmp: 0.28, swaySpeed: 2.9, swayCross: 0.55, trunkExp: 1.15, branchAmp: 0.22, branchSpeed: 7.0, leafFlutter: 0.22, leafSpeed: 11.5, microTurb: 0.36, turbSpeed: 3.5 }
        }
      }
    };

    function createUI() {
      if (winEl) return;
      if (!document.getElementById('wd-style')) {
        const css = `
.wd-win{position:fixed;z-index:3250;left:18px;top:62px;width:374px;max-height:88vh;background:#10151f;color:#e2e8f0;border:1px solid #2b384d;border-radius:12px;box-shadow:0 20px 54px rgba(0,0,0,0.78);display:flex;flex-direction:column;font:12px/1.35 system-ui,-apple-system,sans-serif;user-select:none;overflow:hidden}
.wd-head{display:flex;align-items:center;justify-content:space-between;padding:9px 12px;background:linear-gradient(180deg,#1a2333,#141b27);border-bottom:1px solid #2b384d;cursor:move}
.wd-head b{font-size:13px;color:#7cc4ff;display:flex;align-items:center;gap:6px}
.wd-hbtns{display:flex;gap:4px}
.wd-ibtn{background:none;border:none;color:#9fb0c8;cursor:pointer;font-size:15px;padding:2px 6px;border-radius:6px}
.wd-ibtn:hover{background:rgba(255,255,255,0.08);color:#fff}
.wd-body{flex:1;overflow-y:auto;padding:10px;scrollbar-width:thin}
.wd-body::-webkit-scrollbar{width:5px}
.wd-body::-webkit-scrollbar-thumb{background:#3c4a61;border-radius:3px}
.wd-sec{margin-bottom:9px;background:#151c28;border:1px solid #253145;border-radius:9px;padding:8px 9px}
.wd-sec h4{margin:0 0 6px;font-size:11px;color:#8cc8ff;text-transform:uppercase;letter-spacing:0.05em;display:flex;justify-content:space-between;align-items:center}
.wd-tabs{display:flex;gap:4px;margin-bottom:8px}
.wd-tab{flex:1;padding:6px 4px;background:#1d2738;border:1px solid #303f58;color:#a0aec0;border-radius:7px;cursor:pointer;text-align:center;font-size:11.5px;font-weight:600;transition:.15s}
.wd-tab:hover{background:#253247;color:#fff}
.wd-tab.on{background:#2b6cb0;color:#fff;border-color:#4da3ff;box-shadow:0 0 0 1px rgba(77,163,255,0.35)}
.wd-tab.spd.on{background:linear-gradient(135deg,#2b6cb0,#4c51bf)}
.wd-row{display:flex;align-items:center;gap:8px;margin:5px 0}
.wd-row label{flex:0 0 132px;color:#cbd5e0;font-size:11.5px;line-height:1.2}
.wd-rng{flex:1;min-width:0;height:5px;background:#293548;border-radius:3px;appearance:none;outline:none}
.wd-rng::-webkit-slider-thumb{appearance:none;width:14px;height:14px;border-radius:50%;background:#4da3ff;border:2px solid #fff;cursor:pointer}
.wd-val{flex:0 0 46px;text-align:right;font-family:monospace;color:#9fc2e6;font-size:11.5px}
.wd-pres{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
.wd-btn{flex:1;padding:6px 8px;background:#2b6cb0;border:1px solid #3b82f6;color:#fff;border-radius:6px;cursor:pointer;font-weight:600;font-size:11.5px;text-align:center;transition:.15s}
.wd-btn:hover{background:#3182ce}
.wd-btn.sec{background:#222c3d;border-color:#3a4860;color:#d6e0ed}
.wd-btn.sec:hover{background:#2f3c52}
.wd-btn.sm{padding:4px 6px;font-size:11px;flex:1 1 auto}
.wd-foot{padding:8px 10px;background:#141b27;border-top:1px solid #2b384d;display:flex;gap:6px}
.wd-note{font-size:11px;color:#8b9bb0;line-height:1.35;margin-top:4px}
.wd-pill{position:fixed;z-index:3240;left:18px;bottom:112px;background:#141b27;color:#7cc4ff;border:1px solid #2b6cb0;padding:6px 14px;border-radius:20px;font:12px system-ui;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,0.55);display:none}
        `;
        document.head.append(el('style', { id: 'wd-style', text: css }));
      }

      winEl = el('div', { class: 'wd-win', style: 'display:none;' });
      pillEl = el('div', { class: 'wd-pill', text: '🌬️ Dev: Ветер', onclick: () => openUI() });
      document.body.append(winEl, pillEl);

      const head = el('div', { class: 'wd-head' },
        el('b', null, '🌬️ Dev: Настройка ветра'),
        el('div', { class: 'wd-hbtns' },
          el('button', { class: 'wd-ibtn', onclick: () => closeUI(true), title: 'Свернуть' }, '▁'),
          el('button', { class: 'wd-ibtn', onclick: () => closeUI(false), title: 'Закрыть' }, '✕')
        )
      );

      const body = el('div', { class: 'wd-body' });
      const foot = el('div', { class: 'wd-foot' },
        el('button', { class: 'wd-btn', onclick: () => copyForCode(), title: 'Скопировать WIND_TUNE_CONFIG для вставки в slice3d.js' }, '📋 Копировать для кода'),
        el('button', { class: 'wd-btn sec', onclick: () => pasteConfig() }, '📥 Вставить'),
        el('button', { class: 'wd-btn sec', onclick: () => resetConfig() }, '↺ Сброс')
      );

      winEl.append(head, body, foot);

      let drag = null;
      head.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const r = winEl.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        head.setPointerCapture(e.pointerId);
      });
      head.addEventListener('pointermove', e => {
        if (!drag) return;
        winEl.style.left = clamp(e.clientX - drag.dx, 0, window.innerWidth - 120) + 'px';
        winEl.style.top = clamp(e.clientY - drag.dy, 0, window.innerHeight - 50) + 'px';
      });
      const endD = () => { drag = null; };
      head.addEventListener('pointerup', endD);
      head.addEventListener('pointercancel', endD);

      renderControls(body);
    }

    function renderControls(container) {
      container.textContent = '';

      const makeRng = (title, obj, key, min, max, step, dec, suffix) => {
        const val = obj[key] != null ? obj[key] : min;
        const inp = el('input', { type: 'range', min, max, step, class: 'wd-rng', value: val });
        const fmt = v => (+v).toFixed(dec) + (suffix || '');
        const out = el('span', { class: 'wd-val', text: fmt(val) });
        inp.addEventListener('input', () => {
          obj[key] = +inp.value;
          out.textContent = fmt(inp.value);
          saveCfg();
        });
        return el('div', { class: 'wd-row' }, el('label', { text: title }), inp, out);
      };

      const sec = (title, ...kids) => el('div', { class: 'wd-sec' }, el('h4', { text: title }), ...kids);

      // 1. ТЕСТ СКОРОСТИ, НАПРАВЛЕНИЯ И ГЛОБАЛЬНАЯ МАСКА
      const curWind = inst ? (inst.ST.view.wind != null ? inst.ST.view.wind : 10) : 10;
      const curAngDeg = inst && inst.ST.view.windAdv && inst.ST.view.windAdv.bendAngle != null
        ? Math.round((inst.ST.view.windAdv.bendAngle / DEG) % 360) : 180;

      const rngTestSpd = el('input', { type: 'range', min: 0, max: 20, step: 0.2, class: 'wd-rng', value: curWind });
      const valTestSpd = el('span', { class: 'wd-val', text: curWind.toFixed(1) + ' м/с' });
      rngTestSpd.addEventListener('input', () => {
        const v = +rngTestSpd.value;
        valTestSpd.textContent = v.toFixed(1) + ' м/с';
        setTestWind(v, null);
      });

      const rngTestAng = el('input', { type: 'range', min: 0, max: 360, step: 1, class: 'wd-rng', value: curAngDeg });
      const valTestAng = el('span', { class: 'wd-val', text: curAngDeg + '°' });
      rngTestAng.addEventListener('input', () => {
        const v = +rngTestAng.value;
        valTestAng.textContent = v + '°';
        setTestWind(null, v);
      });

      const quickSpeeds = el('div', { class: 'wd-pres' },
        ...[0, 1, 5, 10, 15, 20].map(s => el('button', {
          class: 'wd-btn sec sm',
          onclick: () => {
            rngTestSpd.value = s;
            valTestSpd.textContent = s.toFixed(1) + ' м/с';
            setTestWind(s, null);
            if (s === 1) { curSpeedKey = 'p1'; renderControls(container); }
            else if (s === 10) { curSpeedKey = 'p10'; renderControls(container); }
            else if (s === 20) { curSpeedKey = 'p20'; renderControls(container); }
          }
        }, s + ' м/с'))
      );

      // Маска глобальных потоков на рельефе
      const maskModes = [
        [0, 'Выкл'],
        [1, '🔥 Порывы'],
        [2, '🌀 Вихри'],
        [3, '⛰️ Рельеф']
      ];
      const maskTabs = el('div', { class: 'wd-tabs', style: 'margin-top:6px;margin-bottom:4px;' },
        ...maskModes.map(([mId, lbl]) => el('div', {
          class: 'wd-tab' + ((liveCfg.global.debugMask || 0) === mId ? ' on' : ''),
          text: lbl,
          onclick: () => {
            liveCfg.global.debugMask = mId;
            saveCfg();
            renderControls(container);
          }
        }))
      );

      container.append(sec('🎮 Тест-стенд и маска потоков',
        el('div', { class: 'wd-row' }, el('label', { text: 'Текущий ветер' }), rngTestSpd, valTestSpd),
        quickSpeeds,
        el('div', { class: 'wd-row', style: 'margin-top:6px;' }, el('label', { text: 'Угол потока' }), rngTestAng, valTestAng),
        el('div', { style: 'font-size:11px;color:#8cc8ff;margin-top:6px;font-weight:600;' }, '🗺️ Маска глобальных ветров на рельефе:'),
        maskTabs,
        (liveCfg.global.debugMask > 0)
          ? makeRng('Прозрачность маски', liveCfg.global, 'maskOpacity', 0.1, 1.0, 0.05, 2, '')
          : null,
        (liveCfg.global.debugMask === 1)
          ? el('div', { class: 'wd-note' }, 'Синий — штиль, бирюза — фон, жёлтый/красный — фронты и шквалы с учётом рельефа.')
          : (liveCfg.global.debugMask === 2)
            ? el('div', { class: 'wd-note' }, 'Бирюза/маджента — угол завихрения потока влево/вправо; яркие полосы — русла струй.')
            : (liveCfg.global.debugMask === 3)
              ? el('div', { class: 'wd-note' }, 'Синий — укрытые низины/ложбины, зелёный — равнина, оранжевый — разгон на хребтах.')
              : null
      ));

      // 2. ПРЕСЕТЫ ХАРАКТЕРА ВЕТРА
      container.append(sec('🎭 Быстрые пресеты',
        el('div', { class: 'wd-pres' },
          ...Object.keys(WIND_PRESETS).map(name => el('button', {
            class: 'wd-btn sec sm',
            onclick: () => {
              deepMerge(liveCfg, JSON.parse(JSON.stringify(WIND_PRESETS[name])));
              saveCfg();
              renderControls(container);
            }
          }, name))
        )
      ));

      // 3. ВЫБОР СОСТОЯНИЯ (1 / 10 / 20 м/с) И ОБЪЕКТА (ГЛОБАЛЬНО / ТРАВА / ДЕРЕВЬЯ)
      const speedTabs = el('div', { class: 'wd-tabs' },
        ...[['p1', '🍃 1 м/с'], ['p10', '💨 10 м/с'], ['p20', '⛈️ 20 м/с']].map(([k, lbl]) => el('div', {
          class: 'wd-tab spd' + (curSpeedKey === k ? ' on' : ''),
          text: lbl,
          onclick: () => {
            curSpeedKey = k;
            const targetSpd = k === 'p1' ? 1 : (k === 'p10' ? 10 : 20);
            setTestWind(targetSpd, null);
            renderControls(container);
          }
        }))
      );

      const catTabs = el('div', { class: 'wd-tabs' },
        ...[['global', '🌍 Потоки'], ['grass', '🌿 Трава'], ['trees', '🌲 Деревья']].map(([k, lbl]) => el('div', {
          class: 'wd-tab' + (curTab === k ? ' on' : ''),
          text: lbl,
          onclick: () => { curTab = k; renderControls(container); }
        }))
      );

      container.append(el('div', { style: 'margin:4px 0;' }, speedTabs, catTabs));

      // 4. ПАРАМЕТРЫ ВЫБРАННОЙ ВКЛАДКИ
      if (curTab === 'global') {
        const gP = liveCfg.global[curSpeedKey];
        container.append(
          sec(`🌊 Фронты и потоки (${curSpeedKey.slice(1)} м/с)`,
            makeRng('Скорость фронтов', gP, 'frontSpeed', 0.5, 45, 0.5, 1, ' м/с'),
            makeRng('Длина фронта (по потоку)', gP, 'frontSize', 15, 500, 5, 0, ' м'),
            makeRng('Ширина (поперёк)', gP, 'frontWidth', 15, 500, 5, 0, ' м'),
            makeRng('Частота порывов', gP, 'frontFreq', 0, 1, 0.02, 2, ''),
            makeRng('Форма (0=пятна, 1=валы)', gP, 'frontShape', 0, 1, 0.05, 2, ''),
            makeRng('Мягкость края фронта', gP, 'frontContrast', 0.02, 0.45, 0.01, 2, ''),
            makeRng('Изгиб / искривление', gP, 'frontWarp', 0, 2.5, 0.05, 2, '')
          ),
          sec(`🌪️ Струи, затишья и вихри (${curSpeedKey.slice(1)} м/с)`,
            makeRng('Сила струйных коридоров', gP, 'channelStrength', 0, 1, 0.05, 2, ''),
            makeRng('Ширина коридоров', gP, 'channelWidth', 20, 350, 5, 0, ' м'),
            makeRng('Паузы и затишья', gP, 'lullAmount', 0, 1, 0.05, 2, ''),
            makeRng('Масштаб затиший', gP, 'lullScale', 40, 700, 10, 0, ' м'),
            makeRng('Сила вихрей (поворот)', gP, 'vortexStrength', 0, 1.8, 0.05, 2, ' рад'),
            makeRng('Размер вихрей', gP, 'vortexScale', 15, 250, 5, 0, ' м')
          ),
          sec('⛰️ Влияние рельефа (общее для всех скоростей)',
            makeRng('Укрытие в низинах', liveCfg.global, 'valleyShield', 0, 0.95, 0.05, 2, ''),
            makeRng('Усиление на гребнях', liveCfg.global, 'ridgeBoost', 1.0, 3.0, 0.05, 2, '×')
          )
        );
      } else if (curTab === 'grass') {
        const gr = liveCfg.grass[curSpeedKey];
        container.append(
          sec(`🌿 Реакция на глобальный поток (${curSpeedKey.slice(1)} м/с)`,
            makeRng('Базовый наклон', gr, 'baseBend', 0, 1.35, 0.02, 2, ''),
            makeRng('Добавка в порыве', gr, 'gustBend', 0, 1.35, 0.02, 2, ''),
            makeRng('Усил. волн в порыве', gr, 'gustSwayMul', 1.0, 3.5, 0.05, 2, '×'),
            makeRng('Прижимание (Pinning)', gr, 'pinning', 0, 1, 0.05, 2, ''),
            makeRng('Выравнивание по ветру', gr, 'dirAlign', 0, 1, 0.05, 2, ''),
            makeRng('Хаос углов в покое', gr, 'dirChaos', 0, 1, 0.05, 2, '')
          ),
          sec(`〰️ Локальные волны и микроколебания (${curSpeedKey.slice(1)} м/с)`,
            makeRng('Амплитуда волн травы', gr, 'waveAmp', 0, 0.8, 0.02, 2, ''),
            makeRng('Длина волны травы', gr, 'waveLen', 5, 290, 1, 0, ' м'),
            makeRng('Скорость волны', gr, 'waveSpeed', 0.2, 7.0, 0.1, 1, ''),
            makeRng('Поперечная змейка', gr, 'waveCross', 0, 0.8, 0.02, 2, ''),
            makeRng('Трепет кончиков', gr, 'flutterAmp', 0, 0.5, 0.01, 2, ''),
            makeRng('Частота трепета', gr, 'flutterSpeed', 1.0, 14.0, 0.2, 1, ''),
            makeRng('Микротурбулентность', gr, 'microTurb', 0, 0.6, 0.02, 2, ''),
            makeRng('Скорость микровихрей', gr, 'microTurbSpeed', 0.2, 6.0, 0.1, 1, ''),
            makeRng('Форма дуги стебля', gr, 'bendCurve', 0.3, 2.5, 0.05, 2, '')
          )
        );
      } else {
        const tr = liveCfg.trees[curSpeedKey];
        container.append(
          sec(`🌲 Наклон ствола и поток (${curSpeedKey.slice(1)} м/с)`,
            makeRng('Постоянный наклон', tr, 'baseLean', 0, 0.8, 0.02, 2, ''),
            makeRng('Наклон в порывах', tr, 'gustLean', 0, 0.9, 0.02, 2, ''),
            makeRng('Усил. качания в порыве', tr, 'gustSwayMul', 1.0, 3.5, 0.05, 2, '×'),
            makeRng('Удержание в шквале', tr, 'pinning', 0, 1, 0.05, 2, ''),
            makeRng('Разброс направлений', tr, 'dirChaos', 0, 1, 0.05, 2, ''),
            makeRng('Гибкость ствола (Exp)', tr, 'trunkExp', 0.8, 2.8, 0.05, 2, '')
          ),
          sec(`🍃 Локальное качание, ветви и листва (${curSpeedKey.slice(1)} м/с)`,
            makeRng('Маятник ствола (ампл.)', tr, 'swayAmp', 0, 0.5, 0.01, 2, ''),
            makeRng('Частота качания ствола', tr, 'swaySpeed', 0.2, 5.0, 0.1, 1, ''),
            makeRng('Восьмёрка (боковое)', tr, 'swayCross', 0, 1.2, 0.05, 2, ''),
            makeRng('Тряска ветвей в порыве', tr, 'branchAmp', 0, 0.3, 0.01, 2, ''),
            makeRng('Скорость тряски ветвей', tr, 'branchSpeed', 0.5, 10.0, 0.2, 1, ''),
            makeRng('Трепет листвы/хвои', tr, 'leafFlutter', 0, 0.3, 0.01, 2, ''),
            makeRng('Скорость листвы', tr, 'leafSpeed', 1.0, 14.0, 0.2, 1, ''),
            makeRng('Локальная турбулентность', tr, 'microTurb', 0, 0.6, 0.02, 2, ''),
            makeRng('Скорость турбулентности', tr, 'turbSpeed', 0.2, 5.0, 0.1, 1, '')
          )
        );
      }
    }

    function openUI() {
      createUI();
      winEl.style.display = 'flex';
      if (pillEl) pillEl.style.display = 'none';
    }

    function closeUI(minimizeToPill) {
      if (winEl) winEl.style.display = 'none';
      if (pillEl) pillEl.style.display = minimizeToPill ? 'block' : 'none';
    }

    function resetConfig() {
      if (!confirm('Сбросить настройки ветра к исходным?')) return;
      liveCfg = JSON.parse(JSON.stringify(WIND_TUNE_CONFIG));
      localStorage.removeItem(WIND_LS);
      if (winEl) renderControls(winEl.querySelector('.wd-body'));
      saveCfg();
    }

    function copyForCode() {
      const clean = JSON.parse(JSON.stringify(liveCfg));
      clean.global.debugMask = 0; // при вставке в код маска по умолчанию выключена
      const codeStr = '  const WIND_TUNE_CONFIG = ' + JSON.stringify(clean, null, 2).replace(/\n/g, '\n  ') + ';';
      navigator.clipboard.writeText(codeStr).then(() => {
        alert('Готовый блок WIND_TUNE_CONFIG скопирован в буфер!\n\nЗамените им одноимённый объект в js/slice3d.js и удалите блок initWindDev().');
      }).catch(() => {
        prompt('Скопируйте код вручную:', codeStr);
      });
    }

    async function pasteConfig() {
      let str = '';
      try { str = await navigator.clipboard.readText(); } catch (e) {}
      if (!str) str = prompt('Вставьте JSON или код WIND_TUNE_CONFIG:');
      if (!str || !str.trim()) return;
      try {
        const cleaned = str.replace(/^[^{]*/, '').replace(/;+\s*$/, '');
        const parsed = JSON.parse(cleaned);
        liveCfg = JSON.parse(JSON.stringify(WIND_TUNE_CONFIG));
        deepMerge(liveCfg, parsed);
        saveCfg();
        if (winEl) renderControls(winEl.querySelector('.wd-body'));
      } catch (e) {
        alert('Не удалось разобрать настройки: ' + e.message);
      }
    }

    window.windDev = WM.windDev = {
      open: openUI,
      close: () => closeUI(false),
      toggle: () => (winEl && winEl.style.display === 'flex' ? closeUI(true) : openUI()),
      getConfig: () => liveCfg,
      reloadFromStorage() {
        liveCfg = JSON.parse(JSON.stringify(WIND_TUNE_CONFIG));
        try {
          const saved = localStorage.getItem(WIND_LS);
          if (saved) deepMerge(liveCfg, JSON.parse(saved));
        } catch (e) {}
        if (winEl) renderControls(winEl.querySelector('.wd-body'));
        if (inst) inst.requestRender();
      }
    };

  })();
// ===========================================================================
  // DEV-МЕНЮ ТОНКОЙ НАСТРОЙКИ АТМОСФЕРЫ, НЕБА, СОЛНЦА И ТУМАНА (atmoDev)
  // ===========================================================================
  (function initAtmoDev() {
    const ATMO_LS = 'wm_atmo_dev_cfg';
    let winEl = null, pillEl = null;

    const DEFAULT_CFG = {
      atmoOverride: 0.0,
      skyHorPow: 3.0,
      skyTopTint: '#2b6cb0', skyTopMix: 0.0,
      skyHorTint: '#90cdf4', skyHorMix: 0.0,
      sunDiscTop: '#ffb84d', sunDiscMid: '#ff8a33', sunDiscBot: '#ff521a',
      sunDiscSize: 1.0, sunDiscBright: 1.0, sunDiscCore: 1.0,
      sunHaloCol: '#ff944d', sunHaloInt: 1.0, sunHazePass: 1.0,
      twilightGlowCol: '#ea7a42', twilightGlowInt: 1.0, preDawnInt: 1.0,
      venusBeltCol: '#9f87b5', venusBeltInt: 1.0,
      alpenCol: '#ff6e30', alpenInt: 1.0,
      mistCol: '#8da9d9', mistColMix: 0.0,
      fogColTint: '#b8c4d4', fogColMix: 0.0,
      fogDensityMul: 1.0, groundMistMul: 1.0,
      sunIntMul: 1.0, ambIntMul: 1.0, exposureMul: 1.0
    };

    let liveCfg = JSON.parse(JSON.stringify(DEFAULT_CFG));
    try {
      const saved = localStorage.getItem(ATMO_LS);
      if (saved) deepMerge(liveCfg, JSON.parse(saved));
    } catch (e) {}

    const saveCfg = () => {
      try { localStorage.setItem(ATMO_LS, JSON.stringify(liveCfg)); } catch (e) {}
      const cur = getInst() || inst;
      if (cur) {
        if (cur.setters && cur.setters.env) cur.setters.env();
        if (cur.requestRender) cur.requestRender();
      }
    };

    function createUI() {
      if (winEl) return;
      if (!document.getElementById('wt-style')) {
        document.head.append(el('style', { id: 'wt-style', text: WT_CSS }));
      }

      winEl = el('div', { class: 'wt-win', style: 'display:none;left:auto;right:24px;top:70px;width:350px;' });
      pillEl = el('div', { class: 'wt-pill', style: 'left:auto;right:24px;bottom:24px;', text: '🎨 Атмосфера (Dev)', onclick: () => openUI() });
      document.body.append(winEl, pillEl);

      const head = el('div', { class: 'wt-head' },
        el('b', null, '🎨 Атмосфера, небо и солнце (Dev)'),
        el('button', { class: 'wt-btn-close', onclick: () => closeUI(false), title: 'Закрыть' }, '✕')
      );
      const body = el('div', { class: 'wt-body' });
      const foot = el('div', { class: 'wt-foot' },
        el('button', { class: 'wt-btn', onclick: () => copyConfig() }, '📋 Копировать'),
        el('button', { class: 'wt-btn sec', onclick: () => resetConfig() }, '↺ Сброс')
      );
      winEl.append(head, body, foot);

      let drag = null;
      head.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        const r = winEl.getBoundingClientRect();
        drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        head.setPointerCapture(e.pointerId);
      });
      head.addEventListener('pointermove', e => {
        if (!drag) return;
        winEl.style.left = clamp(e.clientX - drag.dx, 0, window.innerWidth - 120) + 'px';
        winEl.style.top = clamp(e.clientY - drag.dy, 0, window.innerHeight - 50) + 'px';
        winEl.style.right = 'auto';
      });
      const endDrag = () => { drag = null; };
      head.addEventListener('pointerup', endDrag);
      head.addEventListener('pointercancel', endDrag);

      renderControls(body);
    }

    function renderControls(container) {
      container.textContent = '';
      const mkRng = (title, key, min, max, step, dec) => {
        const val = liveCfg[key] != null ? liveCfg[key] : DEFAULT_CFG[key];
        const inp = el('input', { type: 'range', min, max, step, class: 'wt-rng', value: val });
        const out = el('span', { class: 'wt-val', text: (+val).toFixed(dec) });
        inp.addEventListener('input', () => {
          liveCfg[key] = +inp.value;
          out.textContent = (+inp.value).toFixed(dec);
          saveCfg();
        });
        return el('div', { class: 'wt-row' }, el('label', { text: title }), inp, out);
      };
      const mkCol = (title, key) => {
        const val = liveCfg[key] || DEFAULT_CFG[key];
        const inp = el('input', { type: 'color', class: 'wt-cpick', value: val });
        const out = el('span', { class: 'wt-val', text: val });
        inp.addEventListener('input', () => {
          liveCfg[key] = inp.value;
          out.textContent = inp.value;
          saveCfg();
        });
        return el('div', { class: 'wt-col-row' }, el('label', { text: title, style: 'flex:0 0 115px;' }), inp, out);
      };
      const sec = (title, ...kids) => el('div', { class: 'wt-sec' }, el('h4', { text: title }), ...kids);

      container.append(
        sec('1. Небо и освещение',
          mkRng('Переопр. цветов', 'atmoOverride', 0, 1, 0.05, 2),
          mkRng('Градиент горизонта', 'skyHorPow', 0.3, 8.0, 0.1, 1),
          mkCol('Цвет зенита', 'skyTopTint'),
          mkRng('Подмес зенита', 'skyTopMix', 0, 1, 0.05, 2),
          mkCol('Цвет горизонта', 'skyHorTint'),
          mkRng('Подмес горизонта', 'skyHorMix', 0, 1, 0.05, 2),
          mkRng('Яркость солнца', 'sunIntMul', 0.2, 2.5, 0.05, 2),
          mkRng('Рассеянный свет', 'ambIntMul', 0.2, 2.5, 0.05, 2),
          mkRng('Экспозиция', 'exposureMul', 0.3, 2.5, 0.05, 2)
        ),
        sec('2. Диск солнца и ореол',
          mkRng('Размер диска', 'sunDiscSize', 0.25, 3.0, 0.05, 2),
          mkRng('Яркость диска', 'sunDiscBright', 0.1, 3.0, 0.05, 2),
          mkRng('Горячее ядро', 'sunDiscCore', 0.0, 2.5, 0.05, 2),
          mkCol('Верх диска', 'sunDiscTop'),
          mkCol('Середина диска', 'sunDiscMid'),
          mkCol('Низ диска', 'sunDiscBot'),
          mkCol('Цвет ореола', 'sunHaloCol'),
          mkRng('Сила ореола', 'sunHaloInt', 0.0, 3.0, 0.05, 2),
          mkRng('Пробитие дымки', 'sunHazePass', 0.0, 2.0, 0.05, 2)
        ),
        sec('3. Заря, Пояс Венеры и альпенглоу',
          mkCol('Цвет зари', 'twilightGlowCol'),
          mkRng('Сила зари', 'twilightGlowInt', 0.0, 3.0, 0.05, 2),
          mkRng('Предрассвет. полоса', 'preDawnInt', 0.0, 3.0, 0.05, 2),
          mkCol('Пояс Венеры', 'venusBeltCol'),
          mkRng('Сила пояса Венеры', 'venusBeltInt', 0.0, 3.0, 0.05, 2),
          mkCol('Цвет альпенглоу', 'alpenCol'),
          mkRng('Сила альпенглоу', 'alpenInt', 0.0, 2.5, 0.05, 2)
        ),
        sec('4. Туман и низинная дымка',
          mkRng('Плотность тумана', 'fogDensityMul', 0.0, 3.0, 0.05, 2),
          mkCol('Цвет дальнего тумана', 'fogColTint'),
          mkRng('Подмес цвета тумана', 'fogColMix', 0, 1, 0.05, 2),
          mkRng('Сила низинной дымки', 'groundMistMul', 0.0, 3.0, 0.05, 2),
          mkCol('Цвет низинной дымки', 'mistCol'),
          mkRng('Подмес цвета дымки', 'mistColMix', 0, 1, 0.05, 2)
        )
      );
    }

    function openUI() {
      createUI();
      winEl.style.display = 'flex';
      if (pillEl) pillEl.style.display = 'none';
    }

    function closeUI(minimizeToPill) {
      if (winEl) winEl.style.display = 'none';
      if (pillEl) pillEl.style.display = minimizeToPill ? 'block' : 'none';
    }

    function resetConfig() {
      if (!confirm('Сбросить настройки атмосферы к стандартным?')) return;
      liveCfg = JSON.parse(JSON.stringify(DEFAULT_CFG));
      localStorage.removeItem(ATMO_LS);
      if (winEl) renderControls(winEl.querySelector('.wt-body'));
      saveCfg();
    }

    function copyConfig() {
      const txt = JSON.stringify(liveCfg, null, 2);
      navigator.clipboard.writeText(txt).then(() => {
        alert('Настройки атмосферы скопированы в буфер обмена!');
      }).catch(() => {
        prompt('Скопируйте настройки вручную:', txt);
      });
    }

    function applyToEnv(baseEnv) {
      const c = liveCfg;
      const toLin = hex => lin3(hex3(hex));

      const top = c.skyTopMix > 0 ? mix3(baseEnv.top, toLin(c.skyTopTint), c.skyTopMix) : baseEnv.top;
      const hor = c.skyHorMix > 0 ? mix3(baseEnv.hor, toLin(c.skyHorTint), c.skyHorMix) : baseEnv.hor;
      const fogCol = c.fogColMix > 0 ? mix3(baseEnv.fogCol, toLin(c.fogColTint), c.fogColMix) : baseEnv.fogCol;

      const atmo = Object.assign(makeDefaultAtmoVecs(), {
        sunDiscTop: toLin(c.sunDiscTop),
        sunDiscSize: c.sunDiscSize,
        sunDiscMid: toLin(c.sunDiscMid),
        sunDiscBright: c.sunDiscBright,
        sunDiscBot: toLin(c.sunDiscBot),
        sunDiscCore: c.sunDiscCore,
        sunHaloCol: toLin(c.sunHaloCol),
        sunHaloInt: c.sunHaloInt,
        twilightGlowCol: toLin(c.twilightGlowCol),
        twilightGlowInt: c.twilightGlowInt,
        venusBeltCol: toLin(c.venusBeltCol),
        venusBeltInt: c.venusBeltInt,
        alpenCol: toLin(c.alpenCol),
        alpenInt: c.alpenInt,
        skyHorPow: c.skyHorPow,
        atmoOverride: c.atmoOverride,
        sunHazePass: c.sunHazePass,
        preDawnInt: c.preDawnInt,
        mistCol: toLin(c.mistCol),
        mistColMix: c.mistColMix
      });

      return Object.assign({}, baseEnv, {
        top,
        hor,
        fogCol,
        fogDen: baseEnv.fogDen * c.fogDensityMul,
        lint: baseEnv.lint * c.sunIntMul,
        amb: mul3(baseEnv.amb, c.ambIntMul),
        groundMist: (baseEnv.groundMist || 0) * c.groundMistMul,
        exposure: baseEnv.exposure * c.exposureMul,
        atmo
      });
    }

    window.atmoDev = WM.atmoDev = {
      open: openUI,
      close: () => closeUI(false),
      toggle: () => (winEl && winEl.style.display === 'flex' ? closeUI(true) : openUI()),
      getConfig: () => liveCfg,
      applyToEnv,
      reloadFromStorage() {
        liveCfg = JSON.parse(JSON.stringify(DEFAULT_CFG));
        try {
          const saved = localStorage.getItem(ATMO_LS);
          if (saved) deepMerge(liveCfg, JSON.parse(saved));
        } catch (e) {}
        if (winEl) renderControls(winEl.querySelector('.wt-body'));
        const cur = getInst() || inst;
        if (cur && cur.setters) { cur.setters.env(); cur.requestRender(); }
      }
    };
  })();
})();