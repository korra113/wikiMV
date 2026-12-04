(function () {
  const WM = window.WM = window.WM || {};
  const $ = id => document.getElementById(id);

  let map = null;
  let isEnabled = false;
  let inputMode = 'map'; // 'map' (A->B на карте) | 'manual' (ручной ввод длины тени)
  let hasCustomDate = false;

  let p1 = null; // Основание объекта (A)
  let p2 = null; // Кончик тени (B) — только для режима 'map'

  function getDefaultMeasureDate() {
    // Для спутникового снимка по умолчанию — 15 июля, 10:00
    return new Date(new Date().getFullYear(), 6, 15, 10, 0, 0);
  }

  let measureDate = getDefaultMeasureDate();

  // Leaflet-слои
  let layerGroup = null;
  let polyline = null;
  let marker1 = null;
  let marker2 = null;
  let badgeMarker = null;

  function fmtDist(meters) {
    if (!meters || meters < 0.1) return '0 м';
    if (meters < 1000) return (meters < 10 ? meters.toFixed(1) : Math.round(meters)) + ' м';
    const km = meters / 1000;
    return (km < 10 ? km.toFixed(2) : km.toFixed(1)) + ' км';
  }

  function getMode() {
    return (WM.picker && WM.picker.getMode) ? WM.picker.getMode() : 'cross';
  }

  function degToCompass(deg) {
    const arr = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
    return arr[Math.floor((deg / 22.5) + 0.5) % 16];
  }

  function getStepLengthMeters() {
    if (WM.pdr && WM.pdr.getConfig) {
      const len = parseFloat(WM.pdr.getConfig().baseStepLength);
      if (isFinite(len) && len > 0.2 && len < 2.0) return len;
    }
    return 0.75;
  }

  function parseManualInput() {
    const inp = $('sh-len-input');
    const unitSel = $('sh-len-unit');
    const unit = unitSel ? unitSel.value : 'm';
    const rawStr = inp ? inp.value.trim().replace(',', '.').replace(/\s+/g, '') : '';
    const num = parseFloat(rawStr);

    if (!rawStr || isNaN(num) || num <= 0) {
      return { valid: false, raw: 0, meters: 0, unit, stepLen: getStepLengthMeters() };
    }

    const stepLen = getStepLengthMeters();
    const meters = unit === 'steps' ? num * stepLen : num;
    return { valid: true, raw: num, meters, unit, stepLen };
  }

  // Расчёт азимута между двумя точками (0..360°)
  function calculateBearing(from, to) {
    const lat1 = from.lat * Math.PI / 180;
    const lat2 = to.lat * Math.PI / 180;
    const dLng = (to.lng - from.lng) * Math.PI / 180;
    const y = Math.sin(dLng) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
  }

  // Точка кончика тени по началу, направлению и длине в метрах
  function getDestinationLatLng(startLL, bearingDeg, distMeters) {
    const R = 6371000;
    const delta = distMeters / R;
    const theta = bearingDeg * Math.PI / 180;
    const phi1 = startLL.lat * Math.PI / 180;
    const lambda1 = startLL.lng * Math.PI / 180;
    const sinPhi1 = Math.sin(phi1);
    const cosPhi1 = Math.cos(phi1);
    const sinDelta = Math.sin(delta);
    const cosDelta = Math.cos(delta);

    const phi2 = Math.asin(sinPhi1 * cosDelta + cosPhi1 * sinDelta * Math.cos(theta));
    const lambda2 = lambda1 + Math.atan2(
      Math.sin(theta) * sinDelta * cosPhi1,
      cosDelta - sinPhi1 * Math.sin(phi2)
    );
    return L.latLng(phi2 * 180 / Math.PI, lambda2 * 180 / Math.PI);
  }

  function createPointIcon(label, color, sublabel) {
    return L.divIcon({
      className: 'wm-sh-marker',
      html: `
        <div class="wm-sh-pin" style="--sh-color: ${color};">
          <div class="wm-sh-dot">${label}</div>
          <span class="wm-sh-pin-label">${sublabel}</span>
        </div>
      `,
      iconSize: [36, 36],
      iconAnchor: [18, 18]
    });
  }

  function createBadgeIcon(heightText, shadowText) {
    return L.divIcon({
      className: 'wm-sh-badge-wrap',
      html: `
        <div class="wm-sh-badge">
          <span class="wm-sh-badge-h">🏢 ${heightText}</span>
          <span class="wm-sh-badge-s">тень: ${shadowText}</span>
        </div>
      `,
      iconSize: [130, 36],
      iconAnchor: [65, 52]
    });
  }

  function toDateTimeLocalString(date) {
    const pad = n => String(n).padStart(2, '0');
    const y = date.getFullYear();
    const m = pad(date.getMonth() + 1);
    const d = pad(date.getDate());
    const h = pad(date.getHours());
    const min = pad(date.getMinutes());
    return `${y}-${m}-${d}T${h}:${min}`;
  }

  function calculateSunAtPoint(pointLL) {
    if (!window.SunCalc || !pointLL) return null;
    const sunPos = SunCalc.getPosition(measureDate, pointLL.lat, pointLL.lng);
    const sunAltRad = sunPos.altitude;
    const sunAltDeg = sunAltRad * (180 / Math.PI);
    const sunAzDeg = (((sunPos.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
    const shadowDirDeg = (sunAzDeg + 180) % 360;
    const isSunBelowHorizon = sunAltRad <= 0.001;
    const safeAltRad = Math.min(sunAltRad, 89.5 * Math.PI / 180);
    const ratio = isSunBelowHorizon ? 0 : Math.tan(safeAltRad);

    return {
      sunAltRad: safeAltRad,
      sunAltDeg,
      sunAzDeg,
      shadowDirDeg,
      ratio,
      isSunBelowHorizon
    };
  }

  function calculateGeometry(pointA, pointB) {
    const sun = calculateSunAtPoint(pointA);
    if (!sun) return null;

    const shadowLen = pointA.distanceTo(pointB);
    const shadowBearing = calculateBearing(pointA, pointB);
    const height = sun.isSunBelowHorizon ? 0 : shadowLen * sun.ratio;

    return {
      height,
      shadowLen,
      sunAltDeg: sun.sunAltDeg,
      sunAzDeg: sun.sunAzDeg,
      shadowDirDeg: sun.shadowDirDeg,
      shadowBearing,
      ratio: sun.ratio,
      isSunBelowHorizon: sun.isSunBelowHorizon
    };
  }

  function syncModeUI() {
    const isManual = inputMode === 'manual';

    document.querySelectorAll('#sh-mode-segmented .sh-mode-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === inputMode);
    });

    const manualBar = $('sh-manual-bar');
    if (manualBar) manualBar.hidden = !isManual;

    const subHint = $('sh-date-subhint');
    if (subHint) {
      subHint.textContent = isManual
        ? '🕒 Время замера тени (нажмите «Сейчас» для текущего):'
        : '📅 Выставите примерную или точную дату спутникового снимка:';
    }

    const lenInput = $('sh-len-input');
    const lenClearBtn = $('sh-btn-len-clear');
    if (lenClearBtn) {
      lenClearBtn.hidden = !(lenInput && lenInput.value.trim().length > 0);
    }

    const locStatus = $('sh-loc-status');
    const btnUnpin = $('sh-btn-loc-unpin');
    if (locStatus) {
      if (p1) {
        locStatus.textContent = `📍 Точка: ${p1.lat.toFixed(5)}, ${p1.lng.toFixed(5)}`;
      } else if (map) {
        const c = map.getCenter();
        locStatus.textContent = `🎯 Центр карты (${c.lat.toFixed(4)}, ${c.lng.toFixed(4)})`;
      } else {
        locStatus.textContent = '🎯 По центру экрана';
      }
    }
    if (btnUnpin) btnUnpin.hidden = !p1;
  }

  function updateHUD(data = null) {
    const valEl = $('sh-hud-val');
    const hintEl = $('sh-hud-hint');
    const floorsEl = $('sh-hud-floors');
    const inputEl = $('sh-datetime-input');

    syncModeUI();

    if (inputEl && !inputEl.matches(':focus')) {
      inputEl.value = toDateTimeLocalString(measureDate);
    }

    if (inputMode === 'manual') {
      const refPoint = p1 || (map ? map.getCenter() : null);
      const sun = calculateSunAtPoint(refPoint);
      const parsed = parseManualInput();

      if (!sun) {
        if (valEl) valEl.textContent = '0 м';
        if (floorsEl) floorsEl.textContent = '';
        if (hintEl) hintEl.textContent = 'Ожидание координат и данных Солнца…';
        return;
      }

      if (sun.isSunBelowHorizon) {
        if (valEl) valEl.textContent = 'Ночь (Солнце за горизонтом)';
        if (floorsEl) floorsEl.textContent = '';
        if (hintEl) {
          hintEl.textContent = `Высота солнца: ${sun.sunAltDeg.toFixed(1)}° — укажите дневное время замера`;
        }
        return;
      }

      const dirCompass = degToCompass(sun.shadowDirDeg);
      const lowSunWarn = sun.sunAltDeg < 5 ? ' · ⚠️ Солнце низко' : '';

      if (!parsed.valid) {
        if (valEl) valEl.textContent = '0 м';
        if (floorsEl) floorsEl.textContent = '';
        if (hintEl) {
          const stepNote = parsed.unit === 'steps' ? ` · 1 шаг = ${parsed.stepLen.toFixed(2)} м` : '';
          hintEl.textContent = `☀️ Солнце: ${sun.sunAltDeg.toFixed(1)}° · Тень на: ${Math.round(sun.shadowDirDeg)}° (${dirCompass}) · 1 м тени = ${sun.ratio.toFixed(2)} м выс.${stepNote}${lowSunWarn}`;
        }
        return;
      }

      const height = parsed.meters * sun.ratio;
      if (valEl) valEl.textContent = `~${height < 10 ? height.toFixed(1) : Math.round(height)} м`;
      if (floorsEl) {
        const floors = Math.max(1, Math.round(height / 3.2));
        floorsEl.textContent = height >= 3 ? `(~${floors} эт.)` : '';
      }
      if (hintEl) {
        const lenInfo = parsed.unit === 'steps'
          ? `${parsed.raw} ш. (${fmtDist(parsed.meters)}) · `
          : '';
        hintEl.textContent = `${lenInfo}☀️ ${sun.sunAltDeg.toFixed(1)}° · Тень на: ${Math.round(sun.shadowDirDeg)}° (${dirCompass}) · ×${sun.ratio.toFixed(2)}${lowSunWarn}`;
      }
      return;
    }

    // --- Режим 'map' (измерение на карте A -> B) ---
    if (!data) {
      if (valEl) valEl.textContent = '0 м';
      if (floorsEl) floorsEl.textContent = '';
      if (hintEl) {
        hintEl.textContent = p1
          ? (getMode() === 'cross' ? 'Наведите перекрестие на кончик тени (B)' : 'Укажите кончик тени (B)')
          : (getMode() === 'cross' ? 'Наведите на основание (A) · Выставите дату снимка выше' : 'Укажите основание (A) · Выставите дату снимка выше');
      }
      return;
    }

    const { height, shadowLen, sunAltDeg, sunAzDeg, shadowBearing, isSunBelowHorizon } = data;

    if (isSunBelowHorizon) {
      if (valEl) valEl.textContent = 'Ночь (Солнце за горизонтом)';
      if (floorsEl) floorsEl.textContent = '';
      if (hintEl) hintEl.textContent = `Высота солнца: ${sunAltDeg.toFixed(1)}° — измените время на дневное`;
      return;
    }

    if (valEl) valEl.textContent = `~${height < 10 ? height.toFixed(1) : Math.round(height)} м`;

    if (floorsEl) {
      const floors = Math.max(1, Math.round(height / 3.2));
      floorsEl.textContent = height >= 3 ? `(~${floors} эт.)` : '';
    }

    if (hintEl) {
      const diffAz = Math.abs(((shadowBearing - ((sunAzDeg + 180) % 360) + 540) % 360) - 180);
      const azQuality = diffAz < 15 ? '🟢 совпадает' : (diffAz < 35 ? '🟡 близко' : '⚠️ не совпадает');
      hintEl.textContent = `Тень: ${fmtDist(shadowLen)} · ☀️ Солнце: ${sunAltDeg.toFixed(1)}° (азимут: ${Math.round(sunAzDeg)}°, тень: ${Math.round(shadowBearing)}° [${azQuality}])`;
    }
  }

  function updateVisuals(targetP2 = null) {
    if (!map || !layerGroup) return;

    // 1. Точка A (основание) — общая для обоих режимов
    if (p1) {
      if (!marker1) {
        marker1 = L.marker(p1, {
          icon: createPointIcon('A', '#0284c7', 'Основание'),
          draggable: true,
          zIndexOffset: 1200
        }).addTo(layerGroup);

        marker1.on('drag', (e) => {
          p1 = e.target.getLatLng();
          if (inputMode === 'manual') {
            updateVisuals();
          } else {
            updateVisuals(p2 ? null : (getMode() === 'cross' ? map.getCenter() : null));
          }
        });
      } else {
        marker1.setLatLng(p1);
      }
    } else if (marker1) {
      layerGroup.removeLayer(marker1);
      marker1 = null;
    }

    // --- Ветка ручного ввода длины тени ('manual') ---
    if (inputMode === 'manual') {
      if (marker2) {
        layerGroup.removeLayer(marker2);
        marker2 = null;
      }

      const parsed = parseManualInput();
      const refPoint = p1 || map.getCenter();
      const sun = calculateSunAtPoint(refPoint);

      // Если точка A задана, длина введена и Солнце над горизонтом — строим проекцию тени на карте
      if (p1 && parsed.valid && sun && !sun.isSunBelowHorizon) {
        const projEnd = getDestinationLatLng(p1, sun.shadowDirDeg, parsed.meters);
        const height = parsed.meters * sun.ratio;
        const hText = `~${height < 10 ? height.toFixed(1) : Math.round(height)} м`;
        const sText = fmtDist(parsed.meters);

        if (!polyline) {
          polyline = L.polyline([p1, projEnd], {
            color: '#f59e0b',
            weight: 3.5,
            dashArray: '6, 6',
            opacity: 0.95,
            interactive: false
          }).addTo(layerGroup);
        } else {
          polyline.setLatLngs([p1, projEnd]);
          polyline.setStyle({ dashArray: '6, 6' });
        }

        if (!badgeMarker) {
          badgeMarker = L.marker(projEnd, {
            icon: createBadgeIcon(hText, sText),
            interactive: false,
            zIndexOffset: 1400
          }).addTo(layerGroup);
        } else {
          badgeMarker.setLatLng(projEnd);
          badgeMarker.setIcon(createBadgeIcon(hText, sText));
        }
      } else {
        if (polyline) { layerGroup.removeLayer(polyline); polyline = null; }
        if (badgeMarker) { layerGroup.removeLayer(badgeMarker); badgeMarker = null; }
      }

      updateHUD(null);
      return;
    }

    // --- Ветка измерения по карте ('map') ---
    const currentP2 = p2 || targetP2;

    if (p2) {
      if (!marker2) {
        marker2 = L.marker(p2, {
          icon: createPointIcon('B', '#f59e0b', 'Тень'),
          draggable: true,
          zIndexOffset: 1200
        }).addTo(layerGroup);

        marker2.on('drag', (e) => {
          p2 = e.target.getLatLng();
          updateVisuals();
        });
      } else {
        marker2.setLatLng(p2);
      }
    } else if (marker2) {
      layerGroup.removeLayer(marker2);
      marker2 = null;
    }

    if (p1 && currentP2) {
      const calcData = calculateGeometry(p1, currentP2);
      const badgeTargetLatLng = currentP2;

      if (!polyline) {
        polyline = L.polyline([p1, currentP2], {
          color: '#f59e0b',
          weight: 3.5,
          dashArray: p2 ? null : '6, 6',
          opacity: 0.95,
          interactive: false
        }).addTo(layerGroup);
      } else {
        polyline.setLatLngs([p1, currentP2]);
        polyline.setStyle({ dashArray: p2 ? null : '6, 6' });
      }

      const hText = calcData && !calcData.isSunBelowHorizon
        ? `~${calcData.height < 10 ? calcData.height.toFixed(1) : Math.round(calcData.height)} м`
        : 'Ночь';
      const sText = fmtDist(p1.distanceTo(currentP2));

      if (!badgeMarker) {
        badgeMarker = L.marker(badgeTargetLatLng, {
          icon: createBadgeIcon(hText, sText),
          interactive: false,
          zIndexOffset: 1400
        }).addTo(layerGroup);
      } else {
        badgeMarker.setLatLng(badgeTargetLatLng);
        badgeMarker.setIcon(createBadgeIcon(hText, sText));
      }

      updateHUD(calcData);
    } else {
      if (polyline) { layerGroup.removeLayer(polyline); polyline = null; }
      if (badgeMarker) { layerGroup.removeLayer(badgeMarker); badgeMarker = null; }
      updateHUD(null);
    }
  }

  function onMapMove() {
    if (!isEnabled) return;
    if (inputMode === 'manual') {
      if (!p1) updateVisuals();
      return;
    }
    if (!p1 || p2) return;
    if (getMode() === 'cross') {
      updateVisuals(map.getCenter());
    }
  }

  function clearPoints() {
    p1 = null;
    p2 = null;
    if (inputMode === 'manual') {
      const lenInput = $('sh-len-input');
      if (lenInput) lenInput.value = '';
    }
    if (layerGroup) layerGroup.clearLayers();
    polyline = null;
    marker1 = null;
    marker2 = null;
    badgeMarker = null;
    updateVisuals();
  }

  function setInputMode(nextMode) {
    if (nextMode !== 'map' && nextMode !== 'manual') return;
    if (inputMode === nextMode) return;

    // Если переходим из режима карты в ручной режим и точки A->B уже были заданы,
    // подставим измеренное на карте расстояние, если поле ещё пустое
    const lenInput = $('sh-len-input');
    if (nextMode === 'manual' && p1 && p2 && lenInput && !lenInput.value.trim()) {
      const d = p1.distanceTo(p2);
      if (d > 0.1) {
        const unitSel = $('sh-len-unit');
        if (unitSel) unitSel.value = 'm';
        lenInput.value = d < 10 ? d.toFixed(1) : String(Math.round(d));
      }
    }

    inputMode = nextMode;

    if (inputMode === 'manual') {
      p2 = null;
      if (!hasCustomDate) measureDate = new Date();
    } else {
      if (!hasCustomDate) measureDate = getDefaultMeasureDate();
    }

    updateVisuals();

    if (inputMode === 'manual' && lenInput && !lenInput.value.trim()) {
      setTimeout(() => lenInput.focus(), 60);
    }
  }

  function changeTimeHours(deltaHours) {
    hasCustomDate = true;
    measureDate = new Date(measureDate.getTime() + deltaHours * 3600 * 1000);
    updateVisuals();
  }

  function resetTimeToNow() {
    hasCustomDate = true;
    measureDate = new Date();
    updateVisuals();
    if (WM.ui && WM.ui.showToast) {
      WM.ui.showToast('🕒 Установлено текущее время', 1500);
    }
  }

  function openTool() {
    if (WM.quickMeasure && WM.quickMeasure.closeTool) WM.quickMeasure.closeTool();
    if (WM.measure && WM.measure.closeTool) WM.measure.closeTool();

    isEnabled = true;
    hasCustomDate = false;
    measureDate = inputMode === 'manual' ? new Date() : getDefaultMeasureDate();

    const hud = $('shadow-height-hud');
    if (hud) hud.hidden = false;

    clearPoints();
    if (map) {
      map.off('move', onMapMove);
      map.on('move', onMapMove);
    }

    if (WM.ui && WM.ui.showToast) {
      if (inputMode === 'manual') {
        WM.ui.showToast('🏢 Введите длину тени в метрах и нажмите «Сейчас»', 2400);
      } else {
        WM.ui.showToast(getMode() === 'cross'
          ? '🏢 Измерение высоты: наведите перекрестие на основание объекта (A)'
          : '🏢 Измерение высоты: укажите основание объекта (A)', 2400);
      }
    }
  }

  function closeTool() {
    isEnabled = false;
    const hud = $('shadow-height-hud');
    if (hud) hud.hidden = true;

    if (map) map.off('move', onMapMove);
    clearPoints();
  }

  function toggleTool() {
    if (isEnabled) closeTool();
    else openTool();
  }

  function onMapClick(latlng) {
    if (!isEnabled) return;

    if (inputMode === 'manual') {
      p1 = latlng;
      updateVisuals();
      return;
    }

    if (!p1) {
      p1 = latlng;
      updateVisuals(getMode() === 'cross' ? map.getCenter() : null);
    } else if (!p2) {
      p2 = latlng;
      updateVisuals();
    } else {
      p1 = latlng;
      p2 = null;
      updateVisuals(getMode() === 'cross' ? map.getCenter() : null);
    }
  }

  WM.shadowHeight = {
    init(m) {
      map = m;
      layerGroup = L.layerGroup().addTo(map);

      $('sh-btn-clear')?.addEventListener('click', clearPoints);
      $('sh-btn-close')?.addEventListener('click', closeTool);
      $('sh-btn-time-minus1h')?.addEventListener('click', () => changeTimeHours(-1));
      $('sh-btn-time-plus1h')?.addEventListener('click', () => changeTimeHours(1));
      $('sh-btn-time-now')?.addEventListener('click', resetTimeToNow);

      const inputDt = $('sh-datetime-input');
      if (inputDt) {
        inputDt.onchange = (e) => {
          const val = e.target.value;
          if (val) {
            hasCustomDate = true;
            measureDate = new Date(val);
            updateVisuals();
          }
        };
      }

      // Переключение режима Карта / Ввод длины
      document.querySelectorAll('#sh-mode-segmented .sh-mode-btn').forEach(btn => {
        btn.addEventListener('click', () => setInputMode(btn.dataset.mode));
      });

      // Поле длины тени и выбор единиц
      const lenInput = $('sh-len-input');
      if (lenInput) {
        lenInput.addEventListener('input', () => updateVisuals());
        lenInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') lenInput.blur();
        });
      }

      $('sh-len-unit')?.addEventListener('change', () => updateVisuals());

      $('sh-btn-len-clear')?.addEventListener('click', () => {
        if (lenInput) {
          lenInput.value = '';
          lenInput.focus();
        }
        updateVisuals();
      });

      // Кнопки привязки точки в полевом режиме
      $('sh-btn-loc-pin')?.addEventListener('click', () => {
        if (!map) return;
        p1 = map.getCenter();
        updateVisuals();
      });

      $('sh-btn-loc-unpin')?.addEventListener('click', () => {
        p1 = null;
        updateVisuals();
      });

      $('sh-btn-loc-gps')?.addEventListener('click', () => {
        const curGps = WM.getUserLocation ? WM.getUserLocation() : null;
        if (curGps && curGps.length >= 2) {
          p1 = L.latLng(curGps[0], curGps[1]);
          if (map) map.panTo(p1);
          updateVisuals();
          if (WM.ui && WM.ui.showToast) WM.ui.showToast('🛰️ Точка установлена по GPS', 1500);
        } else if (WM.acquireUserLocation) {
          if (WM.ui && WM.ui.showToast) WM.ui.showToast('🛰️ Определение GPS…', 1500);
          WM.acquireUserLocation(
            (ll) => {
              if (!isEnabled) return;
              p1 = L.latLng(ll[0], ll[1]);
              if (map) map.panTo(p1);
              updateVisuals();
            },
            (err) => {
              if (WM.ui && WM.ui.showToast) WM.ui.showToast('Ошибка GPS: ' + err.message);
            }
          );
        } else if (WM.ui && WM.ui.showToast) {
          WM.ui.showToast('⚠️ GPS недоступен');
        }
      });
    },
    isActive() { return isEnabled; },
    openTool,
    closeTool,
    toggleTool,
    clearPoints,
    onMapClick
  };
})();