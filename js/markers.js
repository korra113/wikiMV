(function () {
  const WM = window.WM = window.WM || {};
  const $ = id => document.getElementById(id);

  // Набор эмодзи для карт
  const EMOJI_LIST = [
    // 📍 Базовая навигация, ориентиры и геокешинг
    '📍', '📌', '🚩', '🏁', '🎯', '🧭', '🗺️', '⭐', '💎', '📦', '📜', '🔑',

    // 🥾 Передвижение, треки и обзорные точки
    '🥾', '🚶', '🧗', '🚵', '🛶', '🌉', '🛤️', '📸', '🔭',

    // 🏕️ Лагерь, стоянки и быт
    '🏕️', '⛺', '🔥', '🪵', '🛖', '🏠', '🪑', '🚻', '🗑️',

    // ⛰️ Рельеф, ландшафт и природа
    '⛰️', '🏔️', '🪨', '🌲', '🌳', '🌿', '🌾', '🍄', '🏜️', '🌊',

    // 💧 Водные точки и источники
    '💧', '🚰', '🏞️', '🏊', '🎣',

    // 🔦 Исследования, пещеры, заброшки (Urbex)
    '🕳️', '🔦', '⛏️', '🏚️', '🏰', '🏛️', '🏭', '🔒',

    // ⚠️ Препятствия, опасности и фауна
    '⚠️', '🚧', '🚫', '💀', '⚡', '❄️', '🐍', '🐻', '🐗', '🦟',

    // 🎒 Снаряжение, связь, спасение и логистика
    '🅿️', '🚗', '⛽', '🎒', '🥪', '☕', '📶', '📡', '🔋', '🩹', '🏥', '🆘'
  ];

  const COLOR_PRESETS = [
    '#3b82f6', '#ef4444', '#f97316', '#eab308',
    '#10b981', '#06b6d4', '#8b5cf6', '#ec4899', '#374151'
  ];

  const STORAGE_KEY = 'wm_user_markers';
  const BADGE_MIN_ZOOM = 11;

  let markersData = [];
  let leafletMarkers = new Map(); // id -> { marker, type: 'dot'|'pin', visualKey, lat, lng }
  let markersLayerGroup = null;
  let canvasRenderer = null;

  let currentEditingId = null;
  let draggingMarkerId = null;
  let lastRenderSignature = '';
  let moveDebounceTimer = 0;

  let returnToManagerAfterModal = false;
  const selectedInManager = new Set();
  let managerSortMode = 'newest'; // 'newest' | 'oldest' | 'name' | 'nearest'

  let selectedEmoji = EMOJI_LIST[0];
  let selectedColor = COLOR_PRESETS[0];

  function loadStoredMarkers() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      markersData = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(markersData)) markersData = [];
    } catch (e) {
      markersData = [];
    }
  }

  function saveStoredMarkers() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(markersData));
    } catch (e) {}
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  // Точные размеры контейнера маркера и точка его привязки (нижний центр)
  const ICON_WIDTH = 42;
  const ICON_HEIGHT = 56;

  // Создание HTML для манга-облачка с геометрически точным хвостиком
  function buildMarkerHtml(item) {
    const textHtml = item.text && item.text.trim()
      ? `<span class="wm-marker-label">${escapeHtml(item.text.trim())}</span>`
      : '';

    return `
      <div class="wm-marker-pin-wrap" style="--marker-bg: ${item.color};">
        <div class="wm-marker-bubble">
          <span class="wm-marker-emoji">${item.emoji}</span>
          ${textHtml}
        </div>
        <svg class="wm-marker-tail" viewBox="0 0 16 16" width="16" height="16">
          <path d="M1,0 C4,0 7,4 8,16 C9,4 12,0 15,0 Z" fill="${item.color}" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"></path>
        </svg>
      </div>
    `;
  }

  function buildPinIcon(item) {
    return L.divIcon({
      className: 'wm-custom-marker-icon',
      html: buildMarkerHtml(item),
      iconSize: [ICON_WIDTH, ICON_HEIGHT],
      iconAnchor: [ICON_WIDTH / 2, ICON_HEIGHT]
    });
  }

  function getMarkerVisualKey(item) {
    return `${item.emoji}|${item.color}|${item.text || ''}`;
  }

  // Обработка клика и долгого нажатия для перемещения (безопасно при пересоздании _icon через setIcon)
  function attachGestureHandlers(marker) {
    let holdTimer = null;
    let isDragging = false;
    let hasMoved = false;
    let startPos = null;
    let lastTouchTime = 0;

    function cleanupWindowListeners() {
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      window.removeEventListener('touchmove', onPointerMove);
      window.removeEventListener('touchend', onPointerUp);
      window.removeEventListener('touchcancel', onPointerUp);
    }

    function cancelHold() {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
    }

    function onPointerMove(e) {
      if (!startPos) return;
      const pt = (e.touches && e.touches[0]) || e;
      if (Math.hypot(pt.clientX - startPos.x, pt.clientY - startPos.y) > 10) {
        hasMoved = true;
        if (!isDragging) {
          cancelHold();
        }
      }
    }

    function onPointerUp() {
      cancelHold();
      cleanupWindowListeners();
      startPos = null;
    }

    function startHold(e) {
      if (e.type === 'touchstart') {
        lastTouchTime = Date.now();
      } else if (e.type === 'mousedown') {
        if (Date.now() - lastTouchTime < 700 || e.button !== 0) return;
      }

      cancelHold();
      cleanupWindowListeners();

      hasMoved = false;
      const pt = (e.touches && e.touches[0]) || e;
      startPos = { x: pt.clientX, y: pt.clientY };

      window.addEventListener('mousemove', onPointerMove);
      window.addEventListener('mouseup', onPointerUp);
      window.addEventListener('touchmove', onPointerMove, { passive: true });
      window.addEventListener('touchend', onPointerUp, { passive: true });
      window.addEventListener('touchcancel', onPointerUp, { passive: true });

      holdTimer = setTimeout(() => {
        const curItem = marker._wmItem;
        if (!curItem) return;

        isDragging = true;
        draggingMarkerId = curItem.id;
        marker.dragging.enable();

        const curEl = marker.getElement();
        const pin = curEl && curEl.querySelector('.wm-marker-pin-wrap');
        if (pin) pin.classList.add('dragging');
        if (navigator.vibrate) navigator.vibrate(40);
        if (WM.ui && WM.ui.showToast) {
          WM.ui.showToast('📍 Перемещайте метку, отпустите для фиксации', 1600);
        }
      }, 420);
    }

    function bindElement() {
      const el = marker.getElement();
      if (!el || el._wmGestureBound) return;
      el._wmGestureBound = true;
      el.addEventListener('mousedown', startHold);
      el.addEventListener('touchstart', startHold, { passive: true });
    }

    marker._wmBindElement = bindElement;

    marker.on('remove', () => {
      cancelHold();
      cleanupWindowListeners();
    });

    marker.on('dragend', () => {
      const curItem = marker._wmItem;
      if (!curItem) return;

      const pos = marker.getLatLng();
      curItem.lat = pos.lat;
      curItem.lng = pos.lng;
      saveStoredMarkers();

      const entry = leafletMarkers.get(curItem.id);
      if (entry) {
        entry.lat = pos.lat;
        entry.lng = pos.lng;
      }

      if (WM.navTarget && WM.navTarget.isTarget(curItem.id)) {
        WM.navTarget.updateCoordinates(curItem.lat, curItem.lng);
      }

      marker.dragging.disable();
      isDragging = false;
      draggingMarkerId = null;

      const curEl = marker.getElement();
      const pin = curEl && curEl.querySelector('.wm-marker-pin-wrap');
      if (pin) pin.classList.remove('dragging');

      if (WM.ui && WM.ui.showToast) {
        WM.ui.showToast('📍 Позиция метки сохранена');
      }

      hasMoved = true;
      setTimeout(() => { hasMoved = false; }, 250);

      lastRenderSignature = '';
      renderVisible(true);
      if (WM.sharedMarkers && WM.sharedMarkers.renderVisible) {
        WM.sharedMarkers.renderVisible();
      }
    });

    marker.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      if (hasMoved || isDragging) return;
      if (marker._wmItem) openMarkerModal(marker._wmItem);
    });
  }

  function createDotLayer(item) {
    const dot = L.circleMarker([item.lat, item.lng], {
      renderer: canvasRenderer,
      radius: 6,
      fillColor: item.color || '#3b82f6',
      color: '#ffffff',
      weight: 2,
      fillOpacity: 0.95,
      interactive: true
    });
    dot._wmItem = item;
    dot.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      if (dot._wmItem) openMarkerModal(dot._wmItem);
    });
    return dot;
  }

  function createPinLayer(item) {
    const marker = L.marker([item.lat, item.lng], {
      icon: buildPinIcon(item),
      draggable: false,
      zIndexOffset: 800
    });
    marker._wmItem = item;
    attachGestureHandlers(marker);
    return marker;
  }

  function renderVisible(force = false) {
    if (!WM.map || !markersLayerGroup) return;

    if (!markersData.length) {
      if (leafletMarkers.size > 0) {
        markersLayerGroup.clearLayers();
        leafletMarkers.clear();
      }
      lastRenderSignature = '';
      return;
    }

    const zoom = WM.map.getZoom();
    const targetType = zoom >= BADGE_MIN_ZOOM ? 'pin' : 'dot';
    const bounds = WM.map.getBounds().pad(0.25);

    const visibleItems = [];
    const sigParts = [targetType];

    for (let i = 0; i < markersData.length; i++) {
      const m = markersData[i];
      if (m.id === draggingMarkerId || bounds.contains([m.lat, m.lng])) {
        visibleItems.push(m);
        sigParts.push(m.id);
      }
    }

    const sig = sigParts.join('|');
    if (!force && sig === lastRenderSignature) {
      return;
    }
    lastRenderSignature = sig;

    const activeIds = new Set();

    for (let i = 0; i < visibleItems.length; i++) {
      const item = visibleItems[i];
      activeIds.add(item.id);
      const visualKey = getMarkerVisualKey(item);
      const existing = leafletMarkers.get(item.id);

      if (existing && existing.type === targetType) {
        existing.marker._wmItem = item;

        if (item.id !== draggingMarkerId && (existing.lat !== item.lat || existing.lng !== item.lng)) {
          existing.marker.setLatLng([item.lat, item.lng]);
          existing.lat = item.lat;
          existing.lng = item.lng;
        }

        if (existing.visualKey !== visualKey) {
          existing.visualKey = visualKey;
          if (targetType === 'pin') {
            existing.marker.setIcon(buildPinIcon(item));
            if (existing.marker._wmBindElement) existing.marker._wmBindElement();
          } else {
            existing.marker.setStyle({ fillColor: item.color || '#3b82f6' });
          }
        }
        continue;
      }

      if (existing) {
        markersLayerGroup.removeLayer(existing.marker);
        leafletMarkers.delete(item.id);
      }

      const layer = targetType === 'pin' ? createPinLayer(item) : createDotLayer(item);
      markersLayerGroup.addLayer(layer);
      if (targetType === 'pin' && layer._wmBindElement) {
        layer._wmBindElement();
      }

      leafletMarkers.set(item.id, {
        marker: layer,
        type: targetType,
        visualKey,
        lat: item.lat,
        lng: item.lng
      });
    }

    for (const [id, entry] of leafletMarkers) {
      if (!activeIds.has(id) && id !== draggingMarkerId) {
        markersLayerGroup.removeLayer(entry.marker);
        leafletMarkers.delete(id);
      }
    }
  }

  function onMapMove() {
    clearTimeout(moveDebounceTimer);
    moveDebounceTimer = setTimeout(() => renderVisible(false), 90);
  }

  // Интерфейс модального окна (без пересоздания DOM-кнопок при каждом выборе)
  function renderEmojiGrid() {
    const grid = $('marker-emoji-grid');
    if (!grid) return;

    if (!grid._built) {
      grid._built = true;
      grid.innerHTML = '';
      EMOJI_LIST.forEach(em => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'marker-emoji-item';
        btn.dataset.emoji = em;
        btn.textContent = em;
        btn.onclick = () => {
          selectedEmoji = em;
          renderEmojiGrid();
        };
        grid.appendChild(btn);
      });
    }

    const items = grid.children;
    for (let i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].dataset.emoji === selectedEmoji);
    }
  }

  function renderColorPalette() {
    const palette = $('marker-color-palette');
    if (!palette) return;

    if (!palette._built) {
      palette._built = true;
      palette.innerHTML = '';

      COLOR_PRESETS.forEach(c => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-palette-chip';
        btn.dataset.color = c.toLowerCase();
        btn.style.backgroundColor = c;
        btn.onclick = () => {
          selectedColor = c;
          renderColorPalette();
        };
        palette.appendChild(btn);
      });

      const customLabel = document.createElement('label');
      customLabel.className = 'color-palette-custom';
      customLabel.title = 'Выбрать свой цвет';
      customLabel.innerHTML = '<span>🌈</span><input type="color">';
      const input = customLabel.querySelector('input');
      input.onchange = (e) => {
        selectedColor = e.target.value;
        renderColorPalette();
      };
      palette._customInput = input;
      palette.appendChild(customLabel);
    }

    const selLower = selectedColor.toLowerCase();
    const chips = palette.querySelectorAll('.color-palette-chip');
    for (let i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('active', chips[i].dataset.color === selLower);
    }
    if (palette._customInput) {
      palette._customInput.value = selectedColor;
    }
  }

  function fmtDistance(meters) {
    if (meters == null || !isFinite(meters)) return '';
    if (meters < 1000) return `${Math.round(meters)} м`;
    const km = meters / 1000;
    return `${km < 10 ? km.toFixed(2) : km.toFixed(1)} км`;
  }

  function fmtDateShort(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ru', { day: '2-digit', month: '2-digit', year: '2-digit' });
  }

  function deleteMarkerById(id) {
    if (!id) return false;
    const item = markersData.find(m => m.id === id);
    if (!item) return false;

    if (item.isPublic && WM.sharedMarkers) {
      WM.sharedMarkers.deletePublicMarker(item.id);
    }
    if (WM.navTarget && WM.navTarget.isTarget(id)) {
      WM.navTarget.clear();
    }

    const entry = leafletMarkers.get(id);
    if (entry && markersLayerGroup) {
      markersLayerGroup.removeLayer(entry.marker);
    }
    leafletMarkers.delete(id);
    selectedInManager.delete(id);
    markersData = markersData.filter(m => m.id !== id);

    saveStoredMarkers();
    lastRenderSignature = '';
    renderVisible(true);

    if (WM.sharedMarkers && WM.sharedMarkers.renderVisible) {
      WM.sharedMarkers.renderVisible();
    }
    return true;
  }

  function focusMarker(id) {
    const m = markersData.find(x => x.id === id);
    if (!m || !WM.map) return;

    returnToManagerAfterModal = false;
    closeMarkerManager(true);

    WM.map.flyTo([m.lat, m.lng], Math.max(WM.map.getZoom(), 16), { animate: true });
    lastRenderSignature = '';
    renderVisible(true);

    if (WM.ui && WM.ui.showToast) {
      const label = (m.text && m.text.trim()) ? m.text.trim() : 'Метка';
      WM.ui.showToast(`🎯 ${m.emoji || '📍'} ${label}`);
    }
  }

  function ensureManagerStyles() {
    if ($('wm-markers-manager-style')) return;
    const style = document.createElement('style');
    style.id = 'wm-markers-manager-style';
    style.textContent = `
      .wm-marker-hdr-list-btn {
        margin-left: auto;
        margin-right: 6px;
        height: 30px;
        padding: 0 9px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f1f5f9);
        color: var(--text-main, #0f172a);
        font-size: 13px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
        flex: 0 0 auto;
        touch-action: manipulation;
      }
      .wm-marker-hdr-list-btn:hover {
        border-color: var(--accent, #0284c7);
      }
      .wm-marker-hdr-cnt {
        font-size: 11.5px;
        color: var(--text-muted, #64748b);
        font-weight: 700;
      }
      .wm-marker-mgr-search-row {
        display: flex;
        gap: 6px;
        align-items: center;
        margin-bottom: 8px;
      }
      .wm-marker-mgr-search-row .search-input-wrap {
        flex: 1;
        margin-bottom: 0;
        min-width: 0;
      }
      .wm-marker-mgr-sort {
        flex: 0 0 auto;
        width: auto;
        font-size: 12px;
        padding: 7px 8px;
      }
      .wm-marker-mgr-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
      }
      .wm-marker-mgr-list {
        max-height: 46vh;
        overflow-y: auto;
        overflow-x: hidden;
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-right: 2px;
        scrollbar-width: thin;
        scrollbar-color: var(--border-strong, #cbd5e1) transparent;
      }
      .wm-marker-mgr-list::-webkit-scrollbar { width: 5px; }
      .wm-marker-mgr-list::-webkit-scrollbar-track { background: transparent; }
      .wm-marker-mgr-list::-webkit-scrollbar-thumb {
        background: var(--border-strong, #cbd5e1);
        border-radius: 999px;
      }
      [data-theme="night-vision"] .wm-marker-mgr-list {
        scrollbar-color: #5c0f0f transparent;
      }
      [data-theme="night-vision"] .wm-marker-mgr-list::-webkit-scrollbar-thumb {
        background: #5c0f0f;
      }
      .wm-marker-mgr-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-secondary, #f8fafc);
        transition: border-color 0.15s ease;
      }
      .wm-marker-mgr-row:hover {
        border-color: var(--accent, #0284c7);
      }
      .wm-marker-mgr-row.is-target {
        border-color: #ef4444;
      }
      .wm-marker-mgr-badge {
        width: 30px;
        height: 30px;
        border-radius: 50%;
        flex: 0 0 30px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 16px;
        border: 2px solid #ffffff;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
        cursor: pointer;
      }
      .wm-marker-mgr-meta {
        flex: 1;
        min-width: 0;
        cursor: pointer;
      }
      .wm-marker-mgr-title {
        font-size: 13px;
        font-weight: 700;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .wm-marker-mgr-title.is-empty {
        color: var(--text-muted, #64748b);
        font-style: italic;
        font-weight: 600;
      }
      .wm-marker-mgr-sub {
        font-size: 11px;
        color: var(--text-muted, #64748b);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-top: 1px;
      }
      .wm-marker-mgr-acts {
        display: flex;
        gap: 4px;
        flex: 0 0 auto;
      }
      .wm-marker-mgr-acts .icon-btn-sm.active {
        background: var(--accent, #0284c7);
        border-color: var(--accent, #0284c7);
        color: #ffffff;
      }
      .wm-marker-mgr-io-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--border, #cbd5e1);
      }
    `;
    document.head.appendChild(style);
  }

  function ensureManagerButtonInModal() {
    ensureManagerStyles();
    const modal = $('modal-marker');
    if (!modal) return;

    let btn = $('btn-marker-manager');
    if (!btn) {
      const closeX = $('marker-modal-x');
      const header = (closeX && closeX.parentElement) || modal.querySelector('.modal-header');
      if (!header) return;

      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-marker-manager';
      btn.className = 'wm-marker-hdr-list-btn';
      btn.title = 'Полный список меток, поиск и переход';
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        returnToManagerAfterModal = false;
        closeMarkerModal();
        openMarkerManager(false);
      };

      if (closeX && closeX.parentElement === header) {
        header.insertBefore(btn, closeX);
      } else {
        header.appendChild(btn);
      }
    }

    btn.innerHTML = `📋 <span class="wm-marker-hdr-cnt">${markersData.length}</span>`;
  }

  function buildMarkersExportPayload(onlyIds = null) {
    if (!Array.isArray(onlyIds) || !onlyIds.length) {
      return [...markersData];
    }
    const idSet = new Set(onlyIds);
    return markersData.filter(m => idSet.has(m.id));
  }

  function exportMarkersJson(onlyIds = null) {
    const list = buildMarkersExportPayload(onlyIds);
    if (!list.length) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('Нет меток для экспорта');
      return;
    }
    const json = JSON.stringify(list, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `markers-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (WM.ui && WM.ui.showToast) WM.ui.showToast(`💾 Экспортировано меток: ${list.length}`);
  }

  async function copyMarkersJson(onlyIds = null) {
    const list = buildMarkersExportPayload(onlyIds);
    if (!list.length) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('Нет меток для копирования');
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(list, null, 2));
      if (WM.ui && WM.ui.showToast) WM.ui.showToast(`📋 Скопировано меток: ${list.length}`);
    } catch (e) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('⚠️ Буфер обмена недоступен');
    }
  }

  function importMarkersFromText(rawText) {
    const text = (rawText || '').trim();
    if (!text) throw new Error('Пустой файл');
    const parsed = JSON.parse(text);

    let rawList = [];
    if (Array.isArray(parsed)) {
      rawList = parsed;
    } else if (parsed && Array.isArray(parsed.markers)) {
      rawList = parsed.markers;
    } else if (parsed && parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      rawList = parsed.features
        .filter(f => f && f.geometry && f.geometry.type === 'Point' && Array.isArray(f.geometry.coordinates))
        .map(f => {
          const p = f.properties || {};
          return {
            id: p.id,
            lat: f.geometry.coordinates[1],
            lng: f.geometry.coordinates[0],
            emoji: p.emoji || EMOJI_LIST[0],
            color: p.color || COLOR_PRESETS[0],
            text: p.text || p.name || '',
            isPublic: !!p.isPublic,
            password: p.password || '',
            createdAt: p.createdAt || Date.now()
          };
        });
    } else {
      throw new Error('Ожидается JSON-массив меток или GeoJSON (Point)');
    }

    const existingIds = new Set(markersData.map(m => String(m.id)));
    let added = 0;

    rawList.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const lat = parseFloat(raw.lat);
      const lng = parseFloat(raw.lng !== undefined ? raw.lng : raw.lon);
      if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

      let id = raw.id ? String(raw.id) : `marker_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`;
      if (existingIds.has(id)) {
        const isExactDup = markersData.some(m =>
          String(m.id) === id &&
          Math.abs(m.lat - lat) < 1e-6 &&
          Math.abs(m.lng - lng) < 1e-6
        );
        if (isExactDup) return;
        id = `marker_${Date.now()}_${idx}_${Math.floor(Math.random() * 1000)}`;
      }

      existingIds.add(id);
      markersData.push({
        id,
        lat,
        lng,
        emoji: typeof raw.emoji === 'string' && raw.emoji ? raw.emoji : EMOJI_LIST[0],
        color: typeof raw.color === 'string' && raw.color ? raw.color : COLOR_PRESETS[0],
        text: typeof raw.text === 'string' ? raw.text.slice(0, 200) : '',
        isPublic: !!raw.isPublic,
        password: typeof raw.password === 'string' ? raw.password : '',
        createdAt: Number(raw.createdAt) || Date.now()
      });
      added++;
    });

    if (added === 0) {
      if (WM.ui && WM.ui.showToast) WM.ui.showToast('Новых меток в файле не найдено');
      return 0;
    }

    saveStoredMarkers();
    lastRenderSignature = '';
    renderVisible(true);
    renderManagerList();
    ensureManagerButtonInModal();
    if (WM.ui && WM.ui.showToast) WM.ui.showToast(`✅ Импортировано меток: ${added}`);
    return added;
  }

  function ensureManagerDOM() {
    if ($('modal-marker-manager')) return;

    const modal = document.createElement('div');
    modal.id = 'modal-marker-manager';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-box modal-box-large">
        <div class="modal-header">
          <h3>📍 Мои метки (<span id="marker-mgr-count">0</span>)</h3>
          <button type="button" class="modal-close-x" id="marker-mgr-x">✕</button>
        </div>

        <div class="wm-marker-mgr-search-row">
          <div class="search-input-wrap">
            <input type="text" id="marker-mgr-search" class="styled-input" placeholder="Поиск по тексту, эмодзи, координатам…" autocomplete="off">
            <button type="button" id="marker-mgr-search-clear" class="search-clear-btn" hidden>✕</button>
          </div>
          <select id="marker-mgr-sort" class="styled-select wm-marker-mgr-sort" title="Сортировка">
            <option value="newest">Новые</option>
            <option value="oldest">Старые</option>
            <option value="name">По тексту</option>
            <option value="nearest">Ближайшие</option>
          </select>
        </div>

        <div class="wm-marker-mgr-toolbar">
          <div style="display:flex; gap:8px; align-items:center;">
            <button type="button" id="marker-mgr-select-all" class="btn-link">Выбрать все</button>
            <span style="color:var(--text-muted);">·</span>
            <button type="button" id="marker-mgr-deselect-all" class="btn-link">Снять</button>
          </div>
          <button type="button" id="marker-mgr-del-selected" class="btn btn-danger-outline" style="font-size:11.5px; padding:4px 10px;" hidden>
            🗑️ Удалить (<span id="marker-mgr-sel-count">0</span>)
          </button>
        </div>

        <div id="marker-mgr-list" class="wm-marker-mgr-list"></div>

        <div class="wm-marker-mgr-io-grid">
          <button type="button" id="btn-marker-mgr-new" class="btn btn-primary" style="font-size:12px;">📍 Новая в центре</button>
          <button type="button" id="btn-marker-export-file" class="btn btn-secondary" style="font-size:12px;">💾 Экспорт JSON</button>
          <button type="button" id="btn-marker-export-copy" class="btn btn-secondary" style="font-size:12px;">📋 Копировать JSON</button>
          <button type="button" id="btn-marker-import-file" class="btn btn-secondary" style="font-size:12px;">📂 Импорт JSON</button>
          <input type="file" id="marker-import-file-input" accept=".json,.geojson" style="display:none;">
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    $('marker-mgr-x').onclick = () => closeMarkerManager(true);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeMarkerManager(true);
    });

    const sInp = $('marker-mgr-search');
    const sClr = $('marker-mgr-search-clear');
    sInp.oninput = () => {
      sClr.hidden = !sInp.value;
      renderManagerList();
    };
    sClr.onclick = () => {
      sInp.value = '';
      sClr.hidden = true;
      renderManagerList();
      sInp.focus();
    };

    $('marker-mgr-sort').onchange = (e) => {
      managerSortMode = e.target.value || 'newest';
      renderManagerList();
    };

    $('marker-mgr-select-all').onclick = () => {
      const q = (sInp.value || '').trim().toLowerCase();
      markersData.forEach(m => {
        const hay = `${m.text || ''} ${m.emoji || ''} ${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}`.toLowerCase();
        if (!q || hay.includes(q)) selectedInManager.add(m.id);
      });
      renderManagerList();
    };

    $('marker-mgr-deselect-all').onclick = () => {
      selectedInManager.clear();
      renderManagerList();
    };

    $('marker-mgr-del-selected').onclick = () => {
      if (!selectedInManager.size) return;
      if (!confirm(`Удалить выбранные метки (${selectedInManager.size} шт.)?`)) return;
      const ids = Array.from(selectedInManager);
      ids.forEach(id => deleteMarkerById(id));
      renderManagerList();
      ensureManagerButtonInModal();
      if (WM.ui && WM.ui.showToast) WM.ui.showToast(`🗑️ Удалено меток: ${ids.length}`);
    };

    $('btn-marker-mgr-new').onclick = () => {
      returnToManagerAfterModal = true;
      closeMarkerManager(false);
      openMarkerModal(null);
    };

    $('btn-marker-export-file').onclick = () => {
      const ids = selectedInManager.size ? Array.from(selectedInManager) : null;
      exportMarkersJson(ids);
    };

    $('btn-marker-export-copy').onclick = () => {
      const ids = selectedInManager.size ? Array.from(selectedInManager) : null;
      copyMarkersJson(ids);
    };

    const fileInp = $('marker-import-file-input');
    $('btn-marker-import-file').onclick = () => fileInp.click();
    fileInp.onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          importMarkersFromText(ev.target.result);
        } catch (err) {
          alert('Ошибка импорта меток: ' + err.message);
        } finally {
          fileInp.value = '';
        }
      };
      reader.readAsText(file);
    };
  }

  function renderManagerList() {
    const listEl = $('marker-mgr-list');
    const countEl = $('marker-mgr-count');
    const delSelBtn = $('marker-mgr-del-selected');
    const selCountEl = $('marker-mgr-sel-count');
    if (!listEl) return;

    const query = ($('marker-mgr-search')?.value || '').trim().toLowerCase();
    const mapCenter = WM.map ? WM.map.getCenter() : null;

    if (countEl) countEl.textContent = String(markersData.length);

    const validIds = new Set(markersData.map(m => m.id));
    for (const id of Array.from(selectedInManager)) {
      if (!validIds.has(id)) selectedInManager.delete(id);
    }

    if (delSelBtn && selCountEl) {
      delSelBtn.hidden = selectedInManager.size === 0;
      selCountEl.textContent = String(selectedInManager.size);
    }

    let items = markersData.map(m => {
      const dist = (mapCenter && WM.map) ? WM.map.distance(mapCenter, [m.lat, m.lng]) : null;
      return { m, dist };
    });

    if (query) {
      items = items.filter(({ m }) => {
        const coord = `${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}`;
        const pubWord = m.isPublic ? (m.password ? 'публичная пароль' : 'публичная') : 'личная';
        const hay = `${m.text || ''} ${m.emoji || ''} ${coord} ${pubWord}`.toLowerCase();
        return hay.includes(query);
      });
    }

    items.sort((a, b) => {
      if (managerSortMode === 'oldest') {
        return (a.m.createdAt || 0) - (b.m.createdAt || 0);
      }
      if (managerSortMode === 'name') {
        const ta = (a.m.text || '').trim();
        const tb = (b.m.text || '').trim();
        if (ta && !tb) return -1;
        if (!ta && tb) return 1;
        return ta.localeCompare(tb, 'ru') || ((b.m.createdAt || 0) - (a.m.createdAt || 0));
      }
      if (managerSortMode === 'nearest' && a.dist !== null && b.dist !== null) {
        return a.dist - b.dist;
      }
      return (b.m.createdAt || 0) - (a.m.createdAt || 0);
    });

    listEl.innerHTML = '';
    if (!items.length) {
      listEl.innerHTML = `<div class="muted" style="padding:18px; text-align:center;">${
        query ? 'Меток по запросу не найдено' : 'Сохранённых меток пока нет'
      }</div>`;
      return;
    }

    items.forEach(({ m, dist }) => {
      const isTarget = !!(WM.navTarget && WM.navTarget.isTarget(m.id));
      const row = document.createElement('div');
      row.className = 'wm-marker-mgr-row' + (isTarget ? ' is-target' : '');

      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = selectedInManager.has(m.id);
      chk.onchange = () => {
        if (chk.checked) selectedInManager.add(m.id);
        else selectedInManager.delete(m.id);
        if (delSelBtn && selCountEl) {
          delSelBtn.hidden = selectedInManager.size === 0;
          selCountEl.textContent = String(selectedInManager.size);
        }
      };

      const badge = document.createElement('span');
      badge.className = 'wm-marker-mgr-badge';
      badge.style.backgroundColor = m.color || COLOR_PRESETS[0];
      badge.textContent = m.emoji || '📍';
      badge.title = 'Открыть содержимое метки';
      badge.onclick = () => {
        returnToManagerAfterModal = true;
        closeMarkerManager(false);
        openMarkerModal(m);
      };

      const hasText = !!(m.text && m.text.trim());
      const titleText = hasText ? m.text.trim() : 'Метка без названия';

      const subParts = [];
      if (isTarget) subParts.push('🎯 Цель');
      if (m.isPublic) subParts.push(m.password ? '🔒 Пароль' : '🌐 Публичная');
      if (dist !== null) subParts.push(`~${fmtDistance(dist)}`);
      subParts.push(`${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}`);
      const dateStr = fmtDateShort(m.createdAt);
      if (dateStr) subParts.push(dateStr);

      const meta = document.createElement('div');
      meta.className = 'wm-marker-mgr-meta';
      meta.title = 'Нажмите, чтобы открыть содержимое метки';
      meta.innerHTML = `
        <div class="wm-marker-mgr-title ${hasText ? '' : 'is-empty'}">${escapeHtml(titleText)}</div>
        <div class="wm-marker-mgr-sub">${escapeHtml(subParts.join(' · '))}</div>
      `;
      meta.onclick = () => {
        returnToManagerAfterModal = true;
        closeMarkerManager(false);
        openMarkerModal(m);
      };

      const acts = document.createElement('div');
      acts.className = 'wm-marker-mgr-acts';

      const btnGo = document.createElement('button');
      btnGo.type = 'button';
      btnGo.className = 'icon-btn-sm';
      btnGo.textContent = '🎯';
      btnGo.title = 'Перейти к метке на карте';
      btnGo.onclick = (e) => {
        e.stopPropagation();
        focusMarker(m.id);
      };

      const btnTarget = document.createElement('button');
      btnTarget.type = 'button';
      btnTarget.className = 'icon-btn-sm' + (isTarget ? ' active' : '');
      btnTarget.textContent = '🧭';
      btnTarget.title = isTarget ? 'Снять цель навигации' : 'Поставить как цель навигации';
      btnTarget.onclick = (e) => {
        e.stopPropagation();
        if (!WM.navTarget) return;
        WM.navTarget.toggle({
          id: m.id,
          lat: m.lat,
          lng: m.lng,
          title: (m.text && m.text.trim()) || m.emoji || 'Метка'
        });
        renderManagerList();
      };

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'icon-btn-sm';
      btnDel.style.color = 'var(--danger)';
      btnDel.textContent = '🗑️';
      btnDel.title = 'Удалить метку';
      btnDel.onclick = (e) => {
        e.stopPropagation();
        const label = hasText ? `«${titleText.slice(0, 40)}»` : (m.emoji || '📍');
        if (!confirm(`Удалить метку ${label}?`)) return;
        deleteMarkerById(m.id);
        renderManagerList();
        ensureManagerButtonInModal();
        if (WM.ui && WM.ui.showToast) WM.ui.showToast('🗑️ Метка удалена');
      };

      acts.append(btnGo, btnTarget, btnDel);
      row.append(chk, badge, meta, acts);
      listEl.appendChild(row);
    });
  }

  function openMarkerManager(preserveSearch = false) {
    ensureManagerStyles();
    ensureManagerDOM();

    if (!preserveSearch) {
      const sInp = $('marker-mgr-search');
      const sClr = $('marker-mgr-search-clear');
      if (sInp) sInp.value = '';
      if (sClr) sClr.hidden = true;
    }

    renderManagerList();
    const modal = $('modal-marker-manager');
    if (modal) {
      modal.classList.add('open');
      if (WM.ui && WM.ui.pushHistoryState) WM.ui.pushHistoryState('markerManager');
    }
  }

  function closeMarkerManager(syncHistory = true) {
    const modal = $('modal-marker-manager');
    if (modal) modal.classList.remove('open');
    if (syncHistory && WM.ui && WM.ui.clearHistoryState) {
      WM.ui.clearHistoryState('markerManager');
    }
  }

  function openMarkerModal(item = null) {
    ensureManagerButtonInModal();
    currentEditingId = item ? item.id : null;
    selectedEmoji = item ? item.emoji : EMOJI_LIST[0];
    selectedColor = item ? item.color : COLOR_PRESETS[0];

    const titleEl = $('marker-modal-title');
    const inputEl = $('marker-text-input');
    const deleteBtn = $('marker-delete-btn');
    const saveBtn = $('marker-save-btn');
    const charCount = $('marker-char-count');

    const isPublicChk = $('marker-is-public-input');
    const passGroup = $('marker-password-group');
    const passInput = $('marker-password-input');
    const passClearBtn = $('marker-password-clear-btn');
    const useSavedBtn = $('marker-use-saved-pass-btn');

    const savedGlobalPass = (WM.sharedMarkers && WM.sharedMarkers.getPassword) ? WM.sharedMarkers.getPassword() : '';

    const targetBtn = $('marker-target-btn');
    if (targetBtn) {
      if (item) {
        targetBtn.hidden = false;
        const isCurrentTarget = WM.navTarget && WM.navTarget.isTarget(item.id);
        targetBtn.textContent = isCurrentTarget ? '🛑 Снять цель' : '🎯 Как цель';
        targetBtn.classList.toggle('active', isCurrentTarget);
      } else {
        targetBtn.hidden = true;
      }
    }

    if (isPublicChk) {
      isPublicChk.checked = item ? !!item.isPublic : false;
      if (passGroup) {
        passGroup.hidden = !isPublicChk.checked;
      }
      isPublicChk.onchange = () => {
        if (passGroup) {
          passGroup.hidden = !isPublicChk.checked;
          if (isPublicChk.checked && !passInput.value && savedGlobalPass && useSavedBtn) {
            useSavedBtn.hidden = false;
          }
        }
      };
    }

    if (passInput) {
      passInput.value = (item && item.password) ? item.password : '';
      if (passClearBtn) passClearBtn.hidden = !passInput.value;

      passInput.oninput = () => {
        if (passClearBtn) passClearBtn.hidden = !passInput.value;
        if (useSavedBtn) {
          useSavedBtn.hidden = !savedGlobalPass || (passInput.value === savedGlobalPass);
        }
      };
    }

    if (passClearBtn && passInput) {
      passClearBtn.onclick = () => {
        passInput.value = '';
        passClearBtn.hidden = true;
        if (useSavedBtn) useSavedBtn.hidden = !savedGlobalPass;
        passInput.focus();
      };
    }

    if (useSavedBtn && passInput) {
      useSavedBtn.hidden = !savedGlobalPass || (passInput.value === savedGlobalPass);
      useSavedBtn.onclick = () => {
        passInput.value = savedGlobalPass;
        useSavedBtn.hidden = true;
        if (passClearBtn) passClearBtn.hidden = false;
      };
    }

    if (item) {
      if (titleEl) titleEl.textContent = '✏️ Редактирование метки';
      if (inputEl) inputEl.value = item.text || '';
      if (deleteBtn) deleteBtn.hidden = false;
      if (saveBtn) saveBtn.textContent = 'Сохранить';
    } else {
      if (titleEl) titleEl.textContent = '📍 Новая метка в центре карты';
      if (inputEl) inputEl.value = '';
      if (deleteBtn) deleteBtn.hidden = true;
      if (saveBtn) saveBtn.textContent = 'Поставить';
    }

    if (charCount && inputEl) {
      charCount.textContent = `${inputEl.value.length} / 200`;
    }

    renderEmojiGrid();
    renderColorPalette();

    const modal = $('modal-marker');
    if (modal) modal.classList.add('open');
  }

  function closeMarkerModal() {
    const modal = $('modal-marker');
    if (modal) modal.classList.remove('open');
    currentEditingId = null;
    if (returnToManagerAfterModal) {
      returnToManagerAfterModal = false;
      openMarkerManager(true);
    }
  }

  function saveCurrentMarker() {
    const textVal = ($('marker-text-input').value || '').trim();
    const isPublicVal = $('marker-is-public-input') ? $('marker-is-public-input').checked : false;
    const passwordVal = isPublicVal && $('marker-password-input') ? $('marker-password-input').value.trim() : '';

    if (currentEditingId) {
      const item = markersData.find(m => m.id === currentEditingId);
      if (item) {
        const wasPublic = !!item.isPublic;
        item.emoji = selectedEmoji;
        item.color = selectedColor;
        item.text = textVal;
        item.isPublic = isPublicVal;
        item.password = passwordVal;

        if (WM.sharedMarkers) {
          if (isPublicVal) {
            WM.sharedMarkers.savePublicMarker(item);
          } else if (wasPublic) {
            WM.sharedMarkers.deletePublicMarker(item.id);
          }
        }
      }
    } else {
      if (!WM.map) return;
      const center = WM.map.getCenter();
      const newItem = {
        id: 'marker_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        lat: center.lat,
        lng: center.lng,
        emoji: selectedEmoji,
        color: selectedColor,
        text: textVal,
        isPublic: isPublicVal,
        password: passwordVal,
        createdAt: Date.now()
      };
      markersData.push(newItem);

      if (isPublicVal && WM.sharedMarkers) {
        WM.sharedMarkers.savePublicMarker(newItem);
      }

      if (WM.ui && WM.ui.showToast) {
        if (isPublicVal) {
          WM.ui.showToast(passwordVal ? '🔒 Заметка с паролем сохранена и опубликована' : '🌐 Публичная метка добавлена');
        } else {
          WM.ui.showToast('📍 Метка добавлена в центре карты');
        }
      }
    }

    saveStoredMarkers();
    renderVisible(true);
    closeMarkerModal();
    if (WM.sharedMarkers && WM.sharedMarkers.renderVisible) WM.sharedMarkers.renderVisible();
  }

 function deleteCurrentMarker() {
    if (!currentEditingId) return;
    if (!confirm('Удалить эту метку с карты?')) return;

    deleteMarkerById(currentEditingId);

    if (WM.ui && WM.ui.showToast) {
      WM.ui.showToast('🗑️ Метка удалена');
    }
    closeMarkerModal();
  }

  WM.markers = {
    init() {
      loadStoredMarkers();

      if (WM.map && !markersLayerGroup) {
        canvasRenderer = L.canvas({ padding: 0.25 });
        markersLayerGroup = L.layerGroup().addTo(WM.map);
        WM.map.on('moveend zoomend', onMapMove);
      }

      renderVisible(true);

      const btnAdd = $('btn-add-marker');
      if (btnAdd) {
        btnAdd.onclick = () => openMarkerModal(null);
      }

      const inputEl = $('marker-text-input');
      const charCount = $('marker-char-count');
      if (inputEl && charCount) {
        inputEl.oninput = () => {
          charCount.textContent = `${inputEl.value.length} / 200`;
        };
      }

      const targetBtn = $('marker-target-btn');
      if (targetBtn) {
        targetBtn.onclick = () => {
          if (!currentEditingId) return;
          const item = markersData.find(m => m.id === currentEditingId);
          if (item && WM.navTarget) {
            WM.navTarget.toggle({
              id: item.id,
              lat: item.lat,
              lng: item.lng,
              title: item.text || item.emoji || 'Метка'
            });
          }
          returnToManagerAfterModal = false;
          closeMarkerModal();
        };
      }


      $('marker-modal-x').onclick = closeMarkerModal;
      $('marker-cancel-btn').onclick = closeMarkerModal;
      $('marker-save-btn').onclick = saveCurrentMarker;
      $('marker-delete-btn').onclick = deleteCurrentMarker;
    },

    getAll() { return [...markersData]; },

    openModal(item = null) {
      openMarkerModal(item);
    },

    closeModal: closeMarkerModal,
    openManager: openMarkerManager,
    closeManager: closeMarkerManager,
    isManagerOpen: () => !!($('modal-marker-manager')?.classList.contains('open')),
    focusMarker,

    clearAll() {
      if (markersLayerGroup) markersLayerGroup.clearLayers();
      leafletMarkers.clear();
      markersData = [];
      lastRenderSignature = '';
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (e) {}
    },

    exportData() {
      return [...markersData];
    },

    importData(newList) {
      if (!Array.isArray(newList)) return;
      if (markersLayerGroup) markersLayerGroup.clearLayers();
      leafletMarkers.clear();

      markersData = newList;
      saveStoredMarkers();
      lastRenderSignature = '';
      renderVisible(true);
    }
  };
})();