(function () {
  const WM = window.WM = window.WM || {};
  WM.ui = WM.ui || {};
  const C = WM.config, $ = id => document.getElementById(id);
  const INITIAL_VECTOR_ZOOM = C.VECTOR_ZOOM;
  let cur = null, tab = 'info', lb = { list: [], i: 0 };
  let editingKeys = [], editingActiveIndex = 0;

  function uiLocale() {
    if (typeof window.uiLocale === 'function') return window.uiLocale();
    let lang = 'ru';
    try {
      lang = (WM.i18n && WM.i18n.lang) || localStorage.getItem('wm_lang') || 'ru';
    } catch (e) {}
    return lang === 'en' ? 'en-US' : (lang === 'ru' ? 'ru-RU' : lang);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
    }[m]));
  }

  // --- ДОБАВЛЕНО: Форматирование дистанции треков ---
  function fmtDistance(meters) {
    if (!meters || meters < 0.1) return '0 м';
    if (meters < 1000) return Math.round(meters) + ' м';
    const km = meters / 1000;
    return (km < 10 ? km.toFixed(2) : km.toFixed(1)) + ' км';
  }

  let snapshotVector = null, snapshotRaster = null;

  // Централизованный диспетчер обработки кнопки "Назад" со строгой очередью приоритетов
  function handleGlobalBackAction() {

    if (WM.viewshed && WM.viewshed.closeProbePopup && WM.viewshed.closeProbePopup()) {
      return true;
    }
    if (WM.skyViewFactor && WM.skyViewFactor.closeProbePopup && WM.skyViewFactor.closeProbePopup()) {
      return true;
    }
    if (WM.cadastre && WM.cadastre.handleBack && WM.cadastre.handleBack()) {
      return true;
    }
    if (WM.plugins && WM.plugins.handleBack && WM.plugins.handleBack()) {
      return true;
    }

    const modalWelcome = $('modal-welcome-profiles');
    if (modalWelcome && modalWelcome.classList.contains('open')) {
      if (WM.appProfiles && WM.appProfiles.closeWelcomeModal) WM.appProfiles.closeWelcomeModal(false);
      else modalWelcome.classList.remove('open');
      return true;
    }

    if (WM.audibility && WM.audibility.closeProbePopup && WM.audibility.closeProbePopup()) {
      return true;
    }

    // 0. Если активен выбор ориентира калибровки на карте — отменяем выбор и возвращаем модалку
    const triPickerHud = $('triangle-picker-hud');
    if (triPickerHud && !triPickerHud.hidden) {
      if (window.cancelTrianglePointPicker) {
        window.cancelTrianglePointPicker();
        return true;
      }
    }

    const pePickerHud = $('wm-pe-point-picker-hud');
    if (pePickerHud && !pePickerHud.hidden) {
      if (window.cancelWmPePointPicker) {
        window.cancelWmPePointPicker();
        return true;
      }
    }

    if (WM.offlineArea && WM.offlineArea.isOpen && WM.offlineArea.isOpen()) {
      WM.offlineArea.close();
      return true;
    }

    if (document.querySelector('.ea-sel-hud') && WM.exportArea && WM.exportArea.cancelRectSelection) {
      WM.exportArea.cancelRectSelection();
      return true;
    }

    const modalExportArea = $('wm-ea-modal');
    if (modalExportArea && modalExportArea.classList.contains('open')) {
      if (WM.exportArea && WM.exportArea.close) WM.exportArea.close(false);
      else modalExportArea.classList.remove('open');
      return true;
    }
    // 0. Если скрыт UI — первое нажатие "Назад" возвращает интерфейс
    if (document.body.classList.contains('wm-ui-hidden')) {
      toggleHideUI(false);
      return true;
    }

    const squadWin = $('squad-window');
    if (squadWin && !squadWin.hidden) {
      if (WM.squad && WM.squad.closeWindow) WM.squad.closeWindow();
      else squadWin.hidden = true;
      return true;
    }
    const vsPanel = $('wmvs-panel');
    if (vsPanel && !vsPanel.hidden) {
      if (WM.viewshed && WM.viewshed.closePanel) WM.viewshed.closePanel();
      else vsPanel.hidden = true;
      return true;
    }


    if (WM.demQuickPanel && WM.demQuickPanel.isOpen && WM.demQuickPanel.isOpen()) {
      WM.demQuickPanel.close(false);
      return true;
    }

    if (WM.demRelief && WM.demRelief.isHudOpen && WM.demRelief.isHudOpen()) {
      WM.demRelief.closeHud();
      return true;
    }

    const trackCfgHud = $('track-config-hud');
    if (trackCfgHud && !trackCfgHud.hidden) {
      if (WM.tracker && WM.tracker.hideConfigHUD) WM.tracker.hideConfigHUD();
      else trackCfgHud.hidden = true;
      return true;
    }



    const teModal = document.querySelector('.te-modal');
    if (teModal) {
      if (WM.slice3d && WM.slice3d.closeTreeEditor) WM.slice3d.closeTreeEditor();
      else teModal.remove();
      return true;
    }

    if (WM.slice3d && WM.slice3d.isOpen && WM.slice3d.isOpen()) {
      if (WM.slice3d.handleBack()) return true;
    }

     if (WM.peakView && WM.peakView.isOpen && WM.peakView.isOpen() && !WM.peakView.isMinimized()) {
      WM.peakView.close();
      return true;
    }
    const modalCp = $('modal-color-picker');
    if (modalCp && modalCp.classList.contains('open')) {
      if (WM.colorPicker) WM.colorPicker.close(false);
      else modalCp.classList.remove('open');
      return true;
    }


    const modalTrackShare = $('modal-track-share');
      if (modalTrackShare && modalTrackShare.classList.contains('open')) {
        if (WM.tracker && WM.tracker.closeShareModal) WM.tracker.closeShareModal();
        else modalTrackShare.classList.remove('open');
        return true;
      }

    const modalTrackDetails = $('modal-track-details');
    if (modalTrackDetails && modalTrackDetails.classList.contains('open')) {
      if (WM.tracker && WM.tracker.closeDetailsModal) {
        WM.tracker.closeDetailsModal();
      } else {
        modalTrackDetails.classList.remove('open');
      }
      return true;
    }

    const modalTrackDlPass = $('modal-track-download-pass');
    if (modalTrackDlPass && modalTrackDlPass.classList.contains('open')) {
      modalTrackDlPass.classList.remove('open');
      clearHistoryState('trackDlPass');
      return true;
    }


    const pieOverlay = $('quick-pie-overlay');
    if (pieOverlay && !pieOverlay.hidden) {
      closeQuickPie();
      return true;
    }


    const ctxMenuEl = $('map-context-menu');
    if (ctxMenuEl && !ctxMenuEl.hidden) {
      closeContextMenu(false);
      return true;
    }
    if (WM.puppetWarp && WM.puppetWarp.isOpen && WM.puppetWarp.isOpen()) {
      WM.puppetWarp.close(false);
      return true;
    }

    // 0.9. Редактор фото и выбор камеры/галереи
    if (WM.photoEditor && WM.photoEditor.handleBack && WM.photoEditor.handleBack()) {
      return true;
    }

    // 1. Просмотр фото на весь экран (лайтбокс): закрываем фото и остаёмся в карточке
    const lbEl = $('lightbox');
    if (lbEl && !lbEl.hidden) {
      closeLightbox(false);
      return true;
    }

    const modalQmAdd = $('modal-quick-menu-add');
    if (modalQmAdd && modalQmAdd.classList.contains('open')) {
      modalQmAdd.classList.remove('open');
      return true;
    }

    const modalInatSuggest = $('modal-inat-suggest');
    if (modalInatSuggest && modalInatSuggest.classList.contains('open')) {
      if (WM.inat && WM.inat.closeSmartSuggestionsModal) WM.inat.closeSmartSuggestionsModal(false);
      else modalInatSuggest.classList.remove('open');
      return true;
    }

    const modalInatList = $('modal-inat-list');
    if (modalInatList && modalInatList.classList.contains('open')) {
      if (WM.inat && WM.inat.closeListModal) WM.inat.closeListModal(false);
      else modalInatList.classList.remove('open');
      return true;
    }

    const modalInatCluster = $('modal-inat-cluster');
    if (modalInatCluster && modalInatCluster.classList.contains('open')) {
      if (WM.inat && WM.inat.closeClusterModal) WM.inat.closeClusterModal(false);
      else modalInatCluster.classList.remove('open');
      return true;
    }

    const modalInat = $('modal-inat-details');
    if (modalInat && modalInat.classList.contains('open')) {
      if (WM.inat && WM.inat.closeModal) WM.inat.closeModal(false);
      else modalInat.classList.remove('open');
      return true;
    }


    const modalInatQuick = $('modal-inat-quick');
    if (modalInatQuick && modalInatQuick.classList.contains('open')) {
      if (WM.inat && WM.inat.closeQuickHubModal) WM.inat.closeQuickHubModal();
      else modalInatQuick.classList.remove('open');
      return true;
    }
    const modalPlaceInsight = $('modal-place-insight');
    if (modalPlaceInsight && modalPlaceInsight.classList.contains('open')) {
      if (WM.placeInsight && WM.placeInsight.close) WM.placeInsight.close(false);
      else modalPlaceInsight.classList.remove('open');
      return true;
    }

    const modalSoil = $('modal-soil-diagnosis');
    if (modalSoil && modalSoil.classList.contains('open')) {
      if (WM.soil && WM.soil.closeDiagnosisModal) WM.soil.closeDiagnosisModal(false);
      else modalSoil.classList.remove('open');
      return true;
    }

    const modalWater = $('modal-water-diagnosis');
    if (modalWater && modalWater.classList.contains('open')) {
      if (WM.water && WM.water.closeDiagnosisModal) WM.water.closeDiagnosisModal(false);
      else modalWater.classList.remove('open');
      return true;
    }




    const vcHud = $('visual-compass-hud');
    if (vcHud && !vcHud.hidden) {
      if (window.cancelVisualCompassAdjust) {
        window.cancelVisualCompassAdjust();
        return true;
      }
    }



    const modalCompassAdj = $('modal-compass-adjust');
    if (modalCompassAdj && modalCompassAdj.classList.contains('open')) {
      modalCompassAdj.classList.remove('open');
      return true;
    }

    const modalTri = $('modal-triangle-calib');
    if (modalTri && modalTri.classList.contains('open')) {
      if (WM.pdr && WM.pdr.isTriangleCalibrating()) {
        WM.pdr.cancelTriangleCalibration();
      }
      modalTri.classList.remove('open');
      return true;
    }

    const modalPerfLog = $('modal-perf-log');
    if (modalPerfLog && modalPerfLog.classList.contains('open')) {
      if (WM.perfLogger && WM.perfLogger.closeModal) WM.perfLogger.closeModal(false);
      else modalPerfLog.classList.remove('open');
      return true;
    }

    const modalImu = $('modal-imu-logger');
    if (modalImu && modalImu.classList.contains('open')) {
      if (WM.imuLogger && WM.imuLogger.isRecording()) {
        WM.imuLogger.stop();
      }
      modalImu.classList.remove('open');
      return true;
    }

    const modalQuickSwap = $('modal-quick-swap-select');
    if (modalQuickSwap && modalQuickSwap.classList.contains('open')) {
      modalQuickSwap.classList.remove('open');
      return true;
    }

    const modalPdrQuick = $('modal-pdr-quick');
    if (modalPdrQuick && modalPdrQuick.classList.contains('open')) {
      if (window.closePdrQuickModal) window.closePdrQuickModal();
      else modalPdrQuick.classList.remove('open');
      return true;
    }

    const skyCircleHud = $('sky-circle-hud');
    if (skyCircleHud && !skyCircleHud.hidden) {
      closeSkyCircle(false);
      return true;
    }

    const modalCoords = $('modal-open-coords');
    if (modalCoords && modalCoords.classList.contains('open')) {
      modalCoords.classList.remove('open');
      return true;
    }

    const modalSaveCoord = $('modal-save-coord');
    if (modalSaveCoord && modalSaveCoord.classList.contains('open')) {
      modalSaveCoord.classList.remove('open');
      return true;
    }

    const modalSavedCoords = $('modal-saved-coords');
    if (modalSavedCoords && modalSavedCoords.classList.contains('open')) {
      modalSavedCoords.classList.remove('open');
      return true;
    }



    // 2. Список объектов в зоне
    const modalObjs = $('modal-objects-list');
    if (modalObjs && modalObjs.classList.contains('open')) {
      closeObjectsListModal();
      return true;
    }

    const modalCtmEditor = $('modal-custom-tile-editor');
    if (modalCtmEditor && modalCtmEditor.classList.contains('open')) {
      modalCtmEditor.classList.remove('open');
      return true;
    }
    const modalCtmList = $('modal-custom-tile-maps');
    if (modalCtmList && modalCtmList.classList.contains('open')) {
      modalCtmList.classList.remove('open');
      return true;
    }

    if (WM.pmtilesTools && WM.pmtilesTools.isUrlManagerOpen && WM.pmtilesTools.isUrlManagerOpen()) {
      WM.pmtilesTools.closeUrlManager();
      return true;
    }

    // Модальные окна наложений проверяются ПЕРЕД закрытием режима редактирования
    const modalAddOv = $('modal-add-overlay');
    if (modalAddOv && modalAddOv.classList.contains('open')) {
      if (WM.imageOverlay && WM.imageOverlay.closeAddDialog) {
        WM.imageOverlay.closeAddDialog();
      } else {
        modalAddOv.classList.remove('open');
      }
      return true;
    }
    const modalOffEdit = $('modal-offline-archive-edit');
    if (modalOffEdit && modalOffEdit.classList.contains('open')) {
      modalOffEdit.classList.remove('open');
      return true;
    }
    const modalListOv = $('modal-overlays-list');
    if (modalListOv && modalListOv.classList.contains('open')) {
      modalListOv.classList.remove('open');
      return true;
    }

    if (WM.vectorOverlays && WM.vectorOverlays.isOpen && WM.vectorOverlays.isOpen()) {
      WM.vectorOverlays.close(false);
      return true;
    }

    // Если открыт режим правки наложения (рамка, ручки сдвига) — закрываем его
    if (WM.imageOverlay && WM.imageOverlay.isEditing()) {
      WM.imageOverlay.closeEditing();
      return true;
    }

    if (WM.offlineArchives && WM.offlineArchives.isHudOpen && WM.offlineArchives.isHudOpen()) {
      WM.offlineArchives.closeHud();
      return true;
    }

    // 3. Быстрое меню
    const qmOverlay = $('quick-menu-overlay');
    if (qmOverlay && !qmOverlay.hidden) {
      closeQuickMenu(false);
      return true;
    }

    // 4. Окно поиска
    const modalSearch = $('modal-search');
    if (modalSearch && modalSearch.classList.contains('open')) {
      const searchSettingsPanel = $('search-settings-panel');
      if (searchSettingsPanel && !searchSettingsPanel.hidden) {
        searchSettingsPanel.hidden = true;
        $('btn-search-settings')?.classList.remove('active');
        return true;
      }
      cancelPendingSearch();
      modalSearch.classList.remove('open');
      return true;
    }

    // 5. Окно настроек приложения
    const modalSettings = $('modal');
    if (modalSettings && modalSettings.classList.contains('open')) {
      if (snapshotVector && WM.view) WM.view.applyVectorStyle(snapshotVector);
      if (snapshotRaster) applyRasterCSS(snapshotRaster);
      snapshotVector = null;
      snapshotRaster = null;
      modalSettings.classList.remove('open');
      return true;
    }

    // 6. Окно предзагрузки / скачивания области
    const modalPrecache = $('modal-precache');
    if (modalPrecache && modalPrecache.classList.contains('open')) {
      if (WM.loader && WM.loader.isPrecaching) WM.loader.stopPrecache();
      modalPrecache.classList.remove('open');
      return true;
    }

    // 7. Окно списка меток и окно добавления / редактирования метки
    if (WM.markers && WM.markers.isManagerOpen && WM.markers.isManagerOpen()) {
      WM.markers.closeManager(false);
      return true;
    }

    const modalWmLog = $('modal-wm-write-log');
    if (modalWmLog && modalWmLog.classList.contains('open')) {
      if (WM.wmWrite && WM.wmWrite.closeLogModal) WM.wmWrite.closeLogModal(false);
      else modalWmLog.classList.remove('open');
      return true;
    }

    const modalWmPlaceEditor = $('modal-wm-place-editor');
    if (modalWmPlaceEditor && modalWmPlaceEditor.classList.contains('open')) {
      closePlaceEditor(false);
      return true;
    }

    const modalWmLogin = $('modal-wm-login');
    if (modalWmLogin && modalWmLogin.classList.contains('open')) {
      if (WM.wmWrite && WM.wmWrite.closeLoginModal) WM.wmWrite.closeLoginModal(false);
      else modalWmLogin.classList.remove('open');
      return true;
    }

    const modalMarker = $('modal-marker');
    if (modalMarker && modalMarker.classList.contains('open')) {
      if (WM.markers && WM.markers.closeModal) WM.markers.closeModal();
      else modalMarker.classList.remove('open');
      return true;
    }

    // 8. Дополнительные вспомогательные окна
    const pasteModal = $('modal-paste-keys');
    if (pasteModal && pasteModal.classList.contains('open')) {
      pasteModal.classList.remove('open');
      return true;
    }
    const guideModal = $('modal-keys-guide');
    if (guideModal && guideModal.classList.contains('open')) {
      guideModal.classList.remove('open');
      return true;
    }

    const modalClearTiles = $('modal-clear-tiles');
    if (modalClearTiles && modalClearTiles.classList.contains('open')) {
      modalClearTiles.classList.remove('open');
      return true;
    }

    // 9. Меню и активные режимы измерений (Линейка, 2 точки, высота по тени)
    if (WM.measure && WM.measure.isNavigating && WM.measure.isNavigating()) {
      WM.measure.stopNavigation();
      return true;
    }
    if (WM.polygons && WM.polygons.isManagerOpen && WM.polygons.isManagerOpen()) {
      WM.polygons.closeManager(true);
      return true;
    }
    if (WM.polygons && WM.polygons.isToolOpen && WM.polygons.isToolOpen()) {
      WM.polygons.closeTool();
      return true;
    }
    if (WM.polygons && WM.polygons.isCardOpen && WM.polygons.isCardOpen()) {
      WM.polygons.closeCard();
      return true;
    }
    if (WM.vectorOverlays && WM.vectorOverlays.isCardOpen && WM.vectorOverlays.isCardOpen()) {
      WM.vectorOverlays.closeCard(false);
      return true;
    }
    if (WM.mapCircles && WM.mapCircles.isToolOpen && WM.mapCircles.isToolOpen()) {
      WM.mapCircles.closeTool();
      return true;
    }
    if (WM.quickMeasure && WM.quickMeasure.isActive()) {
      WM.quickMeasure.closeTool();
      return true;
    }
    if (WM.shadowHeight && WM.shadowHeight.isActive()) {
      WM.shadowHeight.closeTool();
      return true;
    }
    if (WM.measure && WM.measure.isToolOpen()) {
      WM.measure.closeTool();
      return true;
    }

    // 10. Поиск / подсветка по выбранному тегу
    if (WM.view && WM.view.getActiveTag && WM.view.getActiveTag()) {
      WM.view.clearTagFilter();
      showToast('🏷️ Подсветка тега сброшена');
      return true;
    }

    // 11. Карточка объекта (шторка снизу / сайдбар)
    const sheet = $('sheet');
    if (sheet && sheet.classList.contains('open')) {
      closeSheet(false);
      return true;
    }

    // 11.5. Отключение режима слежения по кнопке "Назад"
    if (WM.followMode && WM.followMode.isActive && WM.followMode.isActive()) {
      WM.followMode.stop();
      return true;
    }

    // 12. Ничего не открыто — возвращаем false
    return false;
  }

  // Делаем функцию доступной глобально для вызова из MainActivity.java (Capacitor)
  window.handleGlobalBackAction = handleGlobalBackAction;


  // Пуш состояния в историю браузера при открытии окон
  function pushHistoryState(stateName) {
    if (window.Capacitor) return;
    // Если текущее состояние уже соответствует этому окну — не пушим дубликат
    if (history.state && history.state.wmView === stateName) return;
    history.pushState({ wmView: stateName }, '');
  }

  let isProgrammaticHistoryBack = false;

  function clearHistoryState(stateName) {
    if (window.Capacitor || isProgrammaticHistoryBack) return;
    if (history.state && history.state.wmView === stateName) {
      isProgrammaticHistoryBack = true;
      history.back();
    }
  }

  // Слушатель кнопки "Назад" для браузера
  window.addEventListener('popstate', () => {
    if (isProgrammaticHistoryBack) {
      isProgrammaticHistoryBack = false;
      return;
    }
    handleGlobalBackAction();
  });

  // Глобальная защита всех модальных окон и меню от закрытия,
  // если зажатие (например, при выделении текста или свайпе) началось внутри окна,
  // а отпускание произошло за его пределами — на фоне оверлея.
  (function installOverlayDragCloseGuard() {
    let downTarget = null;
    let downPt = null;
    let pressSeq = 0;

    const getOverlay = (t) => (t && t.closest)
      ? t.closest('.modal-overlay, .quick-menu-overlay')
      : null;

    const onDown = (e) => {
      if (e.button !== undefined && e.button !== 0) {
        downTarget = null;
        downPt = null;
        return;
      }
      pressSeq++;
      downTarget = e.target;
      const pt = (e.touches && e.touches[0]) || e;
      downPt = (pt && typeof pt.clientX === 'number')
        ? { x: pt.clientX, y: pt.clientY }
        : null;
    };

    const onUp = () => {
      const seq = pressSeq;
      setTimeout(() => {
        if (pressSeq === seq) {
          downTarget = null;
          downPt = null;
        }
      }, 400);
    };

    if (window.PointerEvent) {
      document.addEventListener('pointerdown', onDown, true);
      document.addEventListener('pointerup', onUp, true);
      document.addEventListener('pointercancel', onUp, true);
    } else {
      document.addEventListener('mousedown', onDown, true);
      document.addEventListener('mouseup', onUp, true);
      document.addEventListener('touchstart', onDown, true);
      document.addEventListener('touchend', onUp, true);
      document.addEventListener('touchcancel', onUp, true);
    }

    document.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      const overlay = getOverlay(e.target);
      if (!overlay || e.target !== overlay) {
        downTarget = null;
        downPt = null;
        return;
      }

      if (e.detail === 0 && e.clientX === 0 && e.clientY === 0) return;

      const startedOutsideBackdrop = downTarget !== overlay;
      const movedTooFar = downPt && typeof e.clientX === 'number' &&
        Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 12;

      downTarget = null;
      downPt = null;

      if (startedOutsideBackdrop || movedTooFar) {
        e.stopImmediatePropagation();
        e.stopPropagation();
      }
    }, true);
  })();

  // Экспортируем в объект WM.ui
  WM.ui.pushHistoryState = pushHistoryState;
  WM.ui.clearHistoryState = clearHistoryState;

  // Подключение слушателя плагина Capacitor @capacitor/app
  function initCapacitorBackButton() {
    const Cap = window.Capacitor;
    if (Cap && Cap.Plugins && Cap.Plugins.App) {
      Cap.Plugins.App.addListener('backButton', () => {
        const handled = handleGlobalBackAction();
        if (!handled) {
          Cap.Plugins.App.exitApp();
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', initCapacitorBackButton);

  const LANG_FLAGS = {
    ru: '🇷🇺', en: '🇬🇧', uk: '🇺🇦', be: '🇧🇾', de: '🇩🇪', fr: '🇫🇷',
    es: '🇪🇸', it: '🇮🇹', pl: '🇵🇱', tr: '🇹🇷', zh: '🇨🇳', cn: '🇨🇳',
    ja: '🇯🇵', ar: '🇸🇦', he: '🇮🇱', pt: '🇵🇹', el: '🇬🇷', cs: '🇨🇿',
    ro: '🇷🇴', hu: '🇭🇺', bg: '🇧🇬', ka: '🇬🇪', hy: '🇦🇲', az: '🇦🇿',
    kk: '🇰🇿', uz: '🇺🇿', fi: '🇫🇮', sv: '🇸🇪', no: '🇳🇴', da: '🇩🇰',
    nl: '🇳🇱', hr: '🇭🇷', sr: '🇷🇸', sk: '🇸🇰', sl: '🇸🇮', lt: '🇱🇹',
    lv: '🇱🇻', et: '🇪🇪', th: '🇹🇭', vi: '🇻🇳', ko: '🇰🇷', ca: '🇪🇸',
    mk: '🇲🇰', fa: '🇮🇷'
  };

  // =========================================================================
  // БЫСТРОЕ МЕНЮ
  // =========================================================================
  // =========================================================================
  // БЫСТРОЕ МЕНЮ (СЕТКА ПЛИТОК, DRAG & DROP, УДАЛЕНИЕ, ЗАМОК И РАЗМЕР)
  // =========================================================================
 const DEFAULT_QUICK_MENU_ORDER = [
    // 1. 3D-ландшафт и физика
    'slice3d', 'peakView', 'demRelief', 'viewshed', 'audibility', 'svf', 'terrainOverlays',
    // 2. Разведка и природа
    'placeInsight', 'soil', 'water', 'inatHub', 'inatSuggest', 
    // 3. Астрономия
    'skyCircle', 'sunMoonRays',
    // 4. Команда, треки и GPS
    'squad', 'trackRecord', 'gpsDist',
    // 5. Карты, метки и разметка
    'customOverlay', 'vectorOverlays', 'marker', 'mapCircles', 'polygons', 'createWmPlace', 'measure', 'quickMeasure', 'shadowHeight', 'rangering',
    // 6. Офлайн, данные и спецрежимы
    'offlineArea', 'exportArea', 'objects', 'cadastre', 'coords', 'cacheCleaner',
    'manualPdr', 'pdrQuick', 'compassAdjust', 'nightVision', 'pluginsConstructor'
  ];

 const QM_ITEM_CHECKBOX_MAP = {
    slice3d: 'toggle-qm-item-slice3d',
    peakView: 'toggle-qm-item-peakview',
    demRelief: 'toggle-qm-item-demrelief',
    viewshed: 'toggle-qm-item-viewshed',
    audibility: 'toggle-qm-item-audibility',
    terrainOverlays: 'toggle-qm-item-terrainoverlays',
    placeInsight: 'toggle-qm-item-placeinsight',
    soil: 'toggle-qm-item-soil',
    svf: 'toggle-qm-item-svf',
    water: 'toggle-qm-item-water',
    cadastre: 'toggle-qm-item-cadastre',
    inatHub: 'toggle-qm-item-inathub',
    inatSuggest: 'toggle-qm-item-inatsuggest',
    skyCircle: 'toggle-qm-item-skycircle',
    sunMoonRays: 'toggle-qm-item-rays',
    squad: 'toggle-qm-item-squad',
    trackRecord: 'toggle-qm-item-trackrecord',
    gpsDist: 'toggle-qm-item-gps-dist',
    customOverlay: 'toggle-qm-item-customoverlay',
    vectorOverlays: 'toggle-qm-item-vectoroverlays',
    marker: 'toggle-qm-item-marker',
    mapCircles: 'toggle-qm-item-mapcircles',
    polygons: 'toggle-qm-item-polygons',
    createWmPlace: 'toggle-qm-item-create-wm-place',
    measure: 'toggle-qm-item-measure',
    quickMeasure: 'toggle-qm-item-quickmeasure',
    shadowHeight: 'toggle-qm-item-shadowheight',
    rangering: 'toggle-qm-item-rangering',
    offlineArea: 'toggle-qm-item-offlinearea',
    exportArea: 'toggle-qm-item-exportarea',
    objects: 'toggle-qm-item-objects',
    coords: 'toggle-qm-item-coords',
    cacheCleaner: 'toggle-qm-item-cachecleaner',
    manualPdr: 'toggle-qm-item-manualpdr',
    pdrQuick: 'toggle-qm-item-pdr-quick',
    compassAdjust: 'toggle-qm-item-compass-adjust',
    nightVision: 'toggle-qm-item-night-vision',
    pluginsConstructor: 'toggle-qm-item-plugins'
  };
  // Хелпер распознавания SVG-разметки или эмодзи
  function getIconSvgOrText(iconVal) {
    if (typeof iconVal === 'string' && iconVal.includes('<svg')) {
      return { type: 'svg', content: iconVal };
    }
    if (window.WM && WM.emojiSvg && typeof WM.emojiSvg.get === 'function') {
      const converted = WM.emojiSvg.get(iconVal);
      if (typeof converted === 'string' && converted.includes('<svg')) {
        return { type: 'svg', content: converted };
      }
    }
    return { type: 'text', content: iconVal || '' };
  }

  const DEFAULT_QUICK_MENU = {
    enabled: true,
    locked: true,
    tileSize: 'medium',
    triggers: {
      longpress: false,
      crosshair: false,
      btn: true
    },
    items: {
      slice3d: true,
      peakView: true,
      demRelief: true,
      viewshed: true,
      audibility: true,
      terrainOverlays: false,
      cadastre: false,

      svf: false,

      placeInsight: true,
      soil: true,
      water: true,
      inatHub: true,
      inatSuggest: false,

      skyCircle: true,
      sunMoonRays: false,

      squad: true,
      trackRecord: true,
      gpsDist: true,

      customOverlay: true,
      vectorOverlays: true,
      marker: true,
      mapCircles: true,
      polygons: true,
      createWmPlace: true,
      measure: false,
      quickMeasure: false,
      shadowHeight: false,
      rangering: false,

      offlineArea: true,
      exportArea: true,
      objects: false,
      coords: false,
      cacheCleaner: false,
      manualPdr: false,
      pdrQuick: false,
      compassAdjust: false,
      nightVision: false,
      pluginsConstructor: true
    },
    order: [...DEFAULT_QUICK_MENU_ORDER],
    pieSync: true,
    pieItems: {}
  };

  let quickMenuConfig = { ...DEFAULT_QUICK_MENU };
  try {
    const savedQM = JSON.parse(WM.api.store.get('wm_quick_menu') || '{}');
    quickMenuConfig = {
      enabled: savedQM.enabled !== undefined ? !!savedQM.enabled : DEFAULT_QUICK_MENU.enabled,
      locked: savedQM.locked !== undefined ? !!savedQM.locked : DEFAULT_QUICK_MENU.locked,
      tileSize: savedQM.tileSize || DEFAULT_QUICK_MENU.tileSize,
      triggers: { ...DEFAULT_QUICK_MENU.triggers, ...(savedQM.triggers || {}) },
      items: { ...DEFAULT_QUICK_MENU.items, ...(savedQM.items || {}) },
      order: Array.isArray(savedQM.order) && savedQM.order.length ? savedQM.order : [...DEFAULT_QUICK_MENU_ORDER],
      pieSync: savedQM.pieSync !== undefined ? !!savedQM.pieSync : true,
      pieItems: { ...DEFAULT_QUICK_MENU.items, ...(savedQM.pieItems || {}) }
    };
  } catch (e) {}

  const QM_USER_PRESETS_KEY = 'wm_quick_menu_presets_v1';
  const QM_BUILTIN_PRESETS = [
    {
      id: 'standard',
      name: '⚡ Стандартный (по умолчанию)',
      builtin: true,
      buttons: [
        'slice3d', 'peakView', 'demRelief', 'viewshed', 'audibility',
        'placeInsight', 'soil', 'water', 'inatHub',
        'skyCircle', 'squad', 'trackRecord', 'gpsDist',
        'customOverlay', 'vectorOverlays', 'marker', 'mapCircles', 'polygons', 'createWmPlace',
        'offlineArea', 'exportArea', 'pluginsConstructor'
      ]
    },
    {
      id: 'hike',
      name: '🥾 Поход и навигация',
      builtin: true,
      buttons: [
        'trackRecord', 'gpsDist', 'squad', 'offlineArea', 'marker',
        'measure', 'quickMeasure', 'placeInsight', 'water', 'terrainOverlays',
        'demRelief', 'viewshed', 'skyCircle', 'manualPdr', 'pdrQuick',
        'compassAdjust', 'coords', 'nightVision'
      ]
    },
    {
      id: 'mountain',
      name: '⛰️ Горы и 3D-рельеф',
      builtin: true,
      buttons: [
        'peakView', 'slice3d', 'demRelief', 'viewshed', 'audibility', 'svf',
        'terrainOverlays', 'skyCircle', 'sunMoonRays', 'trackRecord', 'gpsDist',
        'quickMeasure', 'offlineArea', 'compassAdjust', 'water', 'coords'
      ]
    },
    {
      id: 'nature',
      name: '🌿 Природа и разведка',
      builtin: true,
      buttons: [
        'inatHub', 'inatSuggest', 'placeInsight', 'soil', 'water',
        'terrainOverlays', 'demRelief', 'skyCircle', 'trackRecord', 'gpsDist',
        'marker', 'measure', 'offlineArea', 'coords', 'nightVision'
      ]
    },
    {
      id: 'lore',
      name: '📜 Краевед / Wikimapia',
      builtin: true,
      buttons: [
        'objects', 'createWmPlace', 'customOverlay', 'vectorOverlays', 'polygons',
        'marker', 'shadowHeight', 'mapCircles', 'measure', 'quickMeasure',
        'placeInsight', 'demRelief', 'slice3d', 'exportArea', 'offlineArea', 'coords'
      ]
    },
    {
      id: 'minimal',
      name: '🪶 Минимальный',
      builtin: true,
      buttons: [
        'demRelief', 'slice3d', 'trackRecord', 'gpsDist',
        'marker', 'quickMeasure', 'coords', 'nightVision'
      ]
    }
  ];

  let lastSelectedQmPresetId = '';
  let quickMenuJustOpenedTime = 0;
  let isQmSettingsOpen = false;

  function loadQmUserPresets() {
    try {
      const raw = localStorage.getItem(QM_USER_PRESETS_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.buttons));
    } catch (e) {
      return [];
    }
  }

  function saveQmUserPresets(list) {
    try {
      localStorage.setItem(QM_USER_PRESETS_KEY, JSON.stringify(list));
    } catch (e) {
      showToast('⚠️ Не удалось сохранить пресеты в память устройства');
    }
  }

  function getActiveQmOrder() {
    const order = Array.isArray(quickMenuConfig.order) ? [...quickMenuConfig.order] : [...DEFAULT_QUICK_MENU_ORDER];
    DEFAULT_QUICK_MENU_ORDER.forEach(id => {
      if (!order.includes(id)) order.push(id);
    });
    return order.filter(id => quickMenuConfig.items[id] === true);
  }

  function qmSequenceMatches(seqA, seqB) {
    if (!Array.isArray(seqA) || !Array.isArray(seqB) || seqA.length !== seqB.length) return false;
    for (let i = 0; i < seqA.length; i++) {
      if (seqA[i] !== seqB[i]) return false;
    }
    return true;
  }

  function findMatchingQmPreset() {
    const curSeq = getActiveQmOrder();
    const allPresets = [...QM_BUILTIN_PRESETS, ...loadQmUserPresets()];
    if (lastSelectedQmPresetId) {
      const preferred = allPresets.find(p => p.id === lastSelectedQmPresetId);
      if (preferred && qmSequenceMatches(curSeq, preferred.buttons)) return preferred;
    }
    return allPresets.find(p => qmSequenceMatches(curSeq, p.buttons)) || null;
  }

  function syncQuickMenuPresetUI() {
    const sel = $('quick-menu-preset-select');
    const delBtn = $('quick-menu-btn-del-preset');
    if (!sel) return;

    const userPresets = loadQmUserPresets();
    const matched = findMatchingQmPreset();
    const activeId = matched ? matched.id : '';
    lastSelectedQmPresetId = activeId;

    sel.textContent = '';
    const customOpt = el('option', { value: '', text: '(Пользовательский набор)' });
    sel.append(customOpt);

    const grpBuiltin = el('optgroup', { label: 'Готовые пресеты' });
    QM_BUILTIN_PRESETS.forEach(p => {
      grpBuiltin.append(el('option', { value: p.id, text: `${p.name} (${p.buttons.length})` }));
    });
    sel.append(grpBuiltin);

    if (userPresets.length) {
      const grpUser = el('optgroup', { label: 'Мои пресеты' });
      userPresets.forEach(p => {
        grpUser.append(el('option', { value: p.id, text: `⭐ ${p.name} (${p.buttons.length})` }));
      });
      sel.append(grpUser);
    }

    sel.value = activeId;
    if (delBtn) {
      const isUserPreset = !!(matched && !matched.builtin);
      delBtn.hidden = !isUserPreset;
    }
  }

  function syncQuickMenuSettingsBarUI() {
    const curSize = quickMenuConfig.tileSize || 'medium';
    document.querySelectorAll('#quick-menu-size-segmented .qm-size-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.size === curSize);
    });
    syncQuickMenuPresetUI();
  }

  function applyQmPreset(presetId) {
    const allPresets = [...QM_BUILTIN_PRESETS, ...loadQmUserPresets()];
    const preset = allPresets.find(p => p.id === presetId);
    if (!preset) return;

    const btnOrder = [];
    const seen = new Set();
    preset.buttons.forEach(id => {
      if (!seen.has(id) && (DEFAULT_QUICK_MENU_ORDER.includes(id) || id in quickMenuConfig.items)) {
        seen.add(id);
        btnOrder.push(id);
      }
    });

    const newItems = {};
    const allKnownIds = new Set([...DEFAULT_QUICK_MENU_ORDER, ...Object.keys(quickMenuConfig.items)]);
    allKnownIds.forEach(id => {
      newItems[id] = seen.has(id);
    });

    const restOrder = [...(quickMenuConfig.order || []), ...DEFAULT_QUICK_MENU_ORDER]
      .filter((id, idx, arr) => !seen.has(id) && arr.indexOf(id) === idx);

    quickMenuConfig.items = newItems;
    quickMenuConfig.order = [...btnOrder, ...restOrder];
    lastSelectedQmPresetId = preset.id;

    saveQuickMenuConfig();
    renderQuickMenuItems();
    syncQuickMenuPresetUI();
    showToast(`Пресет «${preset.name}» применён (${btnOrder.length} шт.)`);
  }

  function saveQuickMenuConfig() {
    WM.api.store.set('wm_quick_menu', JSON.stringify(quickMenuConfig));
    if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
      WM.appProfiles.notifyUserModified();
    }
  }
  function updateQuickMenuTriggersUI() {
    const btn = $('btn-quick-menu');
    if (btn) {
      btn.hidden = !(quickMenuConfig.enabled && quickMenuConfig.triggers.btn);
    }
    const crosshair = $('crosshair');
    if (crosshair) {
      const isClickable = quickMenuConfig.enabled && quickMenuConfig.triggers.crosshair;
      crosshair.classList.toggle('clickable', isClickable);
      if (isClickable) crosshair.setAttribute('title', '⚡ Быстрое меню');
      else crosshair.removeAttribute('title');
    }
    if (window.updateQuickSwapUI) window.updateQuickSwapUI();
  }

  // =========================================================================
  // НЕЛИНЕЙНАЯ ШКАЛА ВРЕМЕНИ ДЛЯ СЛАЙДЕРА (TIME WARPING)
  // =========================================================================
  // Единая реализация живёт в demRelief.js (WM.timeWarp, местное солнечное время).
  // Здесь — тонкий прокси, чтобы не плодить вторую, конфликтующую шкалу.
  const TimeWarp = {
    hourToSlider: (h, lat, lng) => WM.timeWarp ? WM.timeWarp.hourToSlider(h, lat, lng, new Date()) : Math.round(h / 24 * 1440),
    sliderToHour: (v, lat, lng) => WM.timeWarp ? WM.timeWarp.sliderToHour(v, lat, lng, new Date()) : v / 1440 * 24
  };

  // Реестр всех доступных действий
  function getQuickMenuCatalog() {
    const center = WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
    const coordStr = `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`;
    const isWmDisabled = !!(WM.isWikimapiaDisabled && WM.isWikimapiaDisabled());
    const vis = (WM.getLayersPanelVis && WM.getLayersPanelVis()) || {};
    const isReliefHidden = vis.relief === false;
    const isAnalysisHidden = vis.analysis === false;
    const isCustomHidden = vis.custom === false;

    const items = [
      {
        id: 'objects',
        icon: '📋',
        title: 'Объекты',
        sub: isWmDisabled ? 'Слой Wikimapia отключён' : 'Список видимых объектов',
        detail: 'Просмотр всех загруженных объектов на видимом участке карты с поиском, фильтрами и сохранением в память.',
        requiresWikimapia: true,
        disabled: isWmDisabled,
        action: () => {
          if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) {
            showToast('⚠️ Слой Wikimapia отключён в настройках');
            return;
          }
          closeQuickMenu(false);
          openObjectsListModal(false);
        }
      },
      {
        id: 'terrainOverlays',
        icon: '🏞️',
        title: 'Слои анализа',
        sub: isAnalysisHidden
          ? 'Раздел скрыт в настройках'
          : (() => {
              if (!WM.terrainOverlays || !WM.terrainOverlays.getConfig) return 'Склоны, лагерь, ветер, паводки';
              const c = WM.terrainOverlays.getConfig();
              const cnt = Object.values(c).filter(v => v && v.enabled).length;
              return cnt > 0 ? `Активно слоёв: ${cnt}` : 'Склоны, лагерь, ветер, паводки';
            })(),
        detail: 'Тематические слои анализа местности: крутые склоны, пологие места под палатку, защита от ветра, накопление солнечного света и зоны разлива рек.',
        disabled: isAnalysisHidden,
        action: () => {
          if (isAnalysisHidden) {
            showToast('⚠️ Спойлер «Слои наложения и анализа» скрыт в настройках слоёв');
            return;
          }
          closeQuickMenu(false);
          if (WM.demRelief && WM.demRelief.openHud) {
            WM.demRelief.openHud('tools', 'spoiler-hud-overlays');
          }
        }
      },
      {
        id: 'customOverlay',
        icon: '🗺️',
        title: 'Своя карта',
        sub: isCustomHidden
          ? 'Раздел скрыт в настройках'
          : ((WM.imageOverlay && WM.imageOverlay.isEditing()) ? 'Настроить слой' : 'Наложения и KML'),
        detail: 'Загрузка и привязка собственных старинных карт, планов и схем (JPG, PNG, WebP) с поддержкой KML.',
        disabled: isCustomHidden,
        action: () => {
          if (isCustomHidden) {
            showToast('⚠️ Спойлер «Пользовательские (KML/Слои)» скрыт в настройках слоёв');
            return;
          }
          closeQuickMenu(false);
          if (WM.imageOverlay) {
            if (WM.imageOverlay.count() === 0) WM.imageOverlay.openAddDialog();
            else WM.imageOverlay.openManager();
          }
        }
      },
      {
        id: 'vectorOverlays',
        icon: '📂',
        title: 'Векторные слои',
        sub: (() => {
          if (!WM.vectorOverlays) return 'KML / KMZ / PLT / GPX';
          const list = WM.vectorOverlays.getFiles ? WM.vectorOverlays.getFiles() : [];
          if (!list.length) return 'KML / KMZ / PLT / GPX';
          const visCnt = list.filter(f => f.visible).length;
          const isOn = WM.vectorOverlays.isEnabled ? WM.vectorOverlays.isEnabled() : true;
          return isOn ? `Файлов: ${visCnt}/${list.length}` : `Скрыто (${list.length})`;
        })(),
        detail: 'Загрузка и отображение векторных треков, контуров и точек из KML, KMZ, OziExplorer PLT, GPX и GeoJSON поверх карты.',
        action: () => {
          closeQuickMenu(false);
          if (WM.vectorOverlays && WM.vectorOverlays.open) {
            WM.vectorOverlays.open();
          } else {
            showToast('⚠️ Модуль векторных слоёв не загружен');
          }
        }
      },

      {
        id: 'cadastre',
        icon: '🏛️',
        title: 'Кадастр НСПД',
        sub: vis.cadastre !== true
          ? 'Скрыт в настройках'
          : ((WM.cadastre && WM.cadastre.getActiveLayers().length)
              ? `Слоёв: ${WM.cadastre.getActiveLayers().length}`
              : 'Участки, ОКС и поиск по КН'),
        detail: 'Кадастровые слои Росреестра (НСПД), поиск по кадастровому номеру и адресу, сведения об участках и зданиях.',
        disabled: vis.cadastre !== true,
        action: () => {
          if (vis.cadastre !== true) {
            showToast('⚠️ Включите «Кадастр (НСПД)» в Настройки → Карта и загрузка данных');
            return;
          }
          closeQuickMenu(false);
          if (WM.cadastre && WM.cadastre.open) WM.cadastre.open();
        }
      },

      {
        id: 'demRelief',
        icon: '🏔️',
        title: '3D Рельеф',
        sub: 'Отмывка теней и горизонтали',
        detail: 'Быстрая настройка 3D-теней, освещения солнца/луны, сглаживания высот и линий горизонталей прямо на карте.',
        action: () => {
          closeQuickMenu(false);
          if (WM.demRelief?.openHud) WM.demRelief.openHud();
        }
      },

      {
        id: 'mapCircles',
        icon: '⭕',
        title: 'Круги дальности',
        sub: 'Круги на карте (зум 12+)',
        detail: 'Установка кругов дальности в выбранных точках карты с настройкой радиуса, делений, меток и стиля.',
        action: () => {
          closeQuickMenu(false);
          if (WM.mapCircles && WM.mapCircles.openTool) WM.mapCircles.openTool();
        }
      },
      {
        id: 'polygons',
        icon: '⬠',
        title: 'Полигоны',
        sub: 'Рисование областей и GeoJSON',
        detail: 'Создание и редактирование полигонов на карте с настройкой цвета, прозрачности, зумов и экспортом/импортом GeoJSON/KML.',
        action: () => {
          closeQuickMenu(false);
          if (WM.polygons && WM.polygons.openTool) WM.polygons.openTool();
        }
      },
      {
        id: 'createWmPlace',
        icon: '➕',
        title: 'Новый объект WM',
        sub: 'Создать объект на Wikimapia',
        detail: 'Создание нового объекта Wikimapia (контуром или точкой в центре карты) с категориями, адресом и загрузкой фото.',
        action: () => {
          closeQuickMenu(false);
          const c = WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
          openPlaceEditor({ mode: 'create', lat: c.lat, lon: c.lng });
        }
      },

      {
        id: 'slice3d',
        icon: '🧊',
        title: '3D-срез',
        sub: (WM.slice3d && WM.slice3d.isOpen && WM.slice3d.isOpen()) ? 'Окно активно' : 'Срез местности в 3D',
        detail: 'Полноценный интерактивный 3D-блок текущей области карты: высоты рельефа, деревья, разрез почв, солнце и погода.',
        action: () => {
          closeQuickMenu(false);
          if (WM.slice3d) WM.slice3d.open({ refresh: true });
        }
      },

       {
        id: 'peakView',
        icon: '⛰️',
        title: 'Пики гор',
        sub: (WM.peakView && WM.peakView.isOpen && WM.peakView.isOpen()) ? 'Панорама открыта' : '3D-обзор вершин',
        detail: 'Интерактивная 3D-панорама горных вершин, рельефа, крон деревьев и объектов OSM из точки на уровне глаз с компасом и Солнцем/Луной.',
        action: () => {
          closeQuickMenu(false);
          if (WM.peakView) WM.peakView.open();
        }
      },
      {
        id: 'squad',
        icon: '👥',
        title: 'Отряд',
        sub: (WM.squad && WM.squad.isConnected && WM.squad.isConnected()) 
          ? `Отряд: ${WM.squad.getRoom().name}` 
          : 'Чат и онлайн-слежение',
        detail: 'Групповое отслеживание участников отряда на карте и встроенный текстовый чат с защитой данных через Supabase.',
        action: () => {
          closeQuickMenu(false);
          if (WM.squad && WM.squad.openWindow) {
            WM.squad.openWindow();
          }
        }
      },



      {
        id: 'viewshed',
        icon: '👁️',
        title: 'Зона видимости',
        sub: isReliefHidden
          ? 'Спойлер «Рельеф» скрыт'
          : ((WM.viewshed && WM.viewshed.isActive()) ? 'Включена (нажмите для выкл)' : 'Расчёт обзора по рельефу'),
        detail: 'Оценка прямой видимости с учётом гор, высоты препятствий, атмосферы, погоды и кривизны Земли.',
        disabled: isReliefHidden,
        action: () => {
          if (isReliefHidden) {
            showToast('⚠️ Спойлер «Рельеф» скрыт в настройках меню слоёв');
            return;
          }
          closeQuickMenu(false);
          if (WM.viewshed) {
            const willBeActive = !WM.viewshed.isActive();
            const res = WM.viewshed.toggle();
            if (willBeActive && res !== false && WM.demRelief) {
              WM.demRelief.setConfig({ hillshadeEnabled: true });
              WM.demRelief.openHud('tools', 'spoiler-hud-viewshed');
            }
          }
        }
      },
      {
        id: 'audibility',
        icon: '🎧',
        title: 'Слышимость',
        sub: isReliefHidden
          ? 'Спойлер «Рельеф» скрыт'
          : ((WM.audibility && WM.audibility.isActive()) ? 'Включена (нажмите для выкл)' : 'Акустический расчёт'),
        detail: 'Расчёт зоны слышимых или издаваемых звуков с учётом рельефа, дифракции, эха от склонов, леса, снега, водоёмов, ветра и погоды.',
        disabled: isReliefHidden,
        action: () => {
          if (isReliefHidden) {
            showToast('⚠️ Спойлер «Рельеф» скрыт в настройках меню слоёв');
            return;
          }
          closeQuickMenu(false);
          if (WM.audibility) {
            const willBeActive = !WM.audibility.isActive();
            const res = WM.audibility.toggle();
            if (willBeActive && res !== false && WM.demRelief && WM.demRelief.openHud) {
              WM.demRelief.openHud('tools', 'spoiler-hud-audibility');
            }
          }
        }
      },

      {
     id: 'svf',
     icon: '☀️',
     title: 'Открытость неба',
     sub: isAnalysisHidden
       ? 'Раздел скрыт в настройках'
       : ((WM.skyViewFactor && WM.skyViewFactor.isActive()) ? 'Включена (нажмите для выкл)' : 'Индекс неба (SVF) по DEM'),
     detail: 'Карта открытости горизонта (Sky View Factor) на WebGL2 и полярный 360° зонд закрытия неба горами.',
     disabled: isAnalysisHidden,
     action: () => {
       if (isAnalysisHidden) {
         showToast('⚠️ Спойлер «Слои наложения и анализа» скрыт в настройках меню слоёв');
         return;
       }
       closeQuickMenu(false);
       if (WM.skyViewFactor) {
         const willBeActive = !WM.skyViewFactor.isActive();
         const res = WM.skyViewFactor.toggle();
         if (willBeActive && res !== false && WM.skyViewFactor.openPanel) {
           WM.skyViewFactor.openPanel();
         }
       }
     }
   },

      {
        id: 'quickMeasure',
        icon: '📐',
        title: 'Быстрое изм.',
        sub: 'Дистанция по 2 точкам',
        detail: 'Быстрое измерение прямого расстояния между двумя точками с возможностью их перетаскивания по карте.',
        action: () => { 
          closeQuickMenu(false); 
          if (WM.quickMeasure?.openTool) WM.quickMeasure.openTool(); 
          else $('btn-quick-measure')?.click();
        }
      },
      {
        id: 'measure',
        icon: '📏',
        title: 'Линейка',
        sub: 'Маршрут и узлы пути',
        detail: 'Построение детальных ломаных маршрутов, измерение длины пути, добавление промежуточных узлов и навигация.',
        action: () => { 
          closeQuickMenu(false); 
          if (WM.measure?.openTool) WM.measure.openTool(); 
          else $('btn-measure')?.click();
        }
      },
      {
        id: 'shadowHeight',
        icon: '🏢',
        title: 'Высота тени',
        sub: 'Расчёт высоты по Солнцу',
        detail: 'Вычисление высоты здания или вышки по длине его тени на спутниковом снимке и расчётному углу Солнца.',
        action: () => { closeQuickMenu(false); if (WM.shadowHeight?.openTool) WM.shadowHeight.openTool(); }
      },
      {
        id: 'marker',
        icon: '📍',
        title: 'Метка',
        sub: 'Создать заметку в центре',
        detail: 'Установка персональной или публичной метки с эмодзи-иконкой и текстом заметки в центре экрана.',
        action: () => {
          closeQuickMenu(false);
          if (WM.markers?.openModal) WM.markers.openModal(null);
          else if ($('btn-add-marker')) $('btn-add-marker').click();
        }
      },
      {
        id: 'compassAdjust',
        icon: '🧭',
        title: 'Юстировка',
        sub: 'Калибровка компаса',
        detail: 'Калибровка компаса телефона по направлению на Север, положению диска Солнца, Луне или ориентирам карты.',
        action: () => {
          closeQuickMenu(false);
          if (window.openCompassAdjustModal) window.openCompassAdjustModal();
        }
      },
      {
        id: 'trackRecord',
        icon: '⏺️',
        title: 'Запись трека',
        sub: (WM.tracker && WM.tracker.isRecording()) ? 'Идёт запись (нажмите для управления)' : 'Запустить запись GPS трека',
        detail: 'Непрерывная запись пути с защитой от спуфинга, барометром, аварийным сохранением при разряде и экспортом в GPX.',
        action: () => {
          closeQuickMenu();
          $('btn-track-record')?.click();
        }
      },
      {
        id: 'pdrQuick',
        icon: '👣',
        title: 'Шагомер PDR',
        sub: 'Параметры и калибровка',
        detail: 'Параметры автономной навигации без GPS: длина шага, чувствительность, положение смартфона (рука/карман).',
        action: () => {
          closeQuickMenu(false);
          if (window.openPdrQuickModal) window.openPdrQuickModal();
        }
      },
      {
        id: 'inatHub',
        icon: '🌿',
        title: 'Флора и фауна',
        sub: 'iNat: фото, поиск и фильтры',
        detail: 'База наблюдений iNaturalist: точки находок растений, птиц и грибов с фотографиями и экспертными определениями.',
        action: () => {
          closeQuickMenu(false);
          if (WM.inat && WM.inat.openQuickHubModal) WM.inat.openQuickHubModal();
        }
      },
      {
        id: 'placeInsight',
        icon: '🏕️',
        title: 'О месте',
        sub: 'Природа, биотоп, проходимость и находки',
        detail: 'Комплексная экспресс-разведка: проходимость, заболоченность, биотоп, активность грибов и вероятная флора/фауна.',
        action: () => {
          closeQuickMenu(false);
          if (WM.placeInsight && WM.placeInsight.open) WM.placeInsight.open();
        }
      },
      {
        id: 'inatSuggest',
        icon: '🔮',
        title: 'Радар видов',
        sub: 'Вероятные виды вокруг (iNat)',
        detail: 'Умный радар биоразнообразия: прогноз вероятных видов растений, птиц и грибов в окрестностях прямо сейчас.',
        action: () => { closeQuickMenu(false); if (WM.inat?.openSmartSuggestionsModal) WM.inat.openSmartSuggestionsModal(); }
      },     
      {
        id: 'soil',
        icon: '🧪',
        title: 'Почва и биотоп',
        sub: 'Кислотность pH, состав и грибы/растения',
        detail: 'Анализ почвы SoilGrids: уровень кислотности pH, соотношение песка, ила и глины, влажность и биотоп.',
        action: () => {
          closeQuickMenu(false);
          if (WM.soil && WM.soil.openDiagnosis) WM.soil.openDiagnosis();
        }
      }, 
      {
        id: 'water',
        icon: '🌊',
        title: 'Паводки и вода',
        sub: 'Разлив рек, верховодка и болота',
        detail: 'Гидрологическая диагностика GloFAS: мониторинг паводков, уровня воды в реках, верховодки и заболоченности.',
        action: () => {
          closeQuickMenu(false);
          if (WM.water && WM.water.openDiagnosis) WM.water.openDiagnosis();
        }
      },
      {
        id: 'nightVision',
        icon: '🔴',
        title: 'Ночной режим',
        sub: document.documentElement.getAttribute('data-theme') === 'night-vision' ? 'Включён (нажмите для выкл)' : 'Красный монохром',
        detail: 'Глубокий красный монохромный режим для сохранения ночной адаптации глаз при работе в темноте.',
        action: () => {
          closeQuickMenu();
          toggleNightVision();
        }
      },
      {
        id: 'sunMoonRays',
        icon: '✨',
        title: 'Азимуты',
        sub: infoHudConfig.rays ? 'Лучи включены (скрыть)' : 'Линии Солнца и Луны',
        detail: 'Отображение на карте направляющих лучей на текущее положение Солнца (жёлтый) и Луны (голубой).',
        action: () => {
          closeQuickMenu(false);
          if (isSkyCircleOpen()) closeSkyCircle(true);
          if (isSkyMiniOpen) setSkyMiniOpen(false);
          infoHudConfig.rays = !infoHudConfig.rays;
          WM.api.store.set('wm_info_hud_items', JSON.stringify(infoHudConfig));
          updateRays(null, true);
          updateInfoHudUI();
          updateRaysBtnState();
          if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
            WM.appProfiles.notifyUserModified();
          }
          showToast(infoHudConfig.rays ? '✨ Азимуты включены' : '✨ Азимуты скрыты');
        }
      },
      {
        id: 'skyCircle',
        icon: '☀️',
        title: 'Световой круг',
        sub: isSkyCircleOpen() ? 'Открыт (нажмите для закрытия)' : 'Дуги и высота Солнца/Луны',
        detail: 'Интерактивный световой круг: положение, высота, восход, закат и отрезок неба, где видны Солнце и Луна в этот день.',
        action: () => {
          closeQuickMenu(false);
          if (isSkyCircleOpen()) {
            closeSkyCircle(true);
          } else {
            openSkyCircle();
          }
        }
      },
      {
        id: 'manualPdr',
        icon: '🧲',
        title: 'GPS сюда',
        sub: (WM.manualPdr && WM.manualPdr.isActive()) ? 'Шагомер активен (выкл)' : 'Привязать точку к центру',
        detail: 'Принудительная привязка геопозиции к центру перекрестия и запуск автономного шагомера по датчикам.',
        action: () => { closeQuickMenu(); if (WM.manualPdr?.toggle) WM.manualPdr.toggle(); }
      },
      {
        id: 'gpsDist',
        icon: '🧭',
        title: 'До GPS',
        sub: (WM.gpsDist && WM.gpsDist.isActive()) ? 'Линия включена' : 'Линия от центра к GPS',
        detail: 'Линия от центра экрана до вашего GPS с дистанцией, скоростью, временем хода и курсовым углом.',
        action: () => { closeQuickMenu(); if (WM.gpsDist?.toggle) WM.gpsDist.toggle(); }
      },
      {
        id: 'rangering',
        icon: '🎯',
        title: 'Круг дальности',
        sub: (WM.rangeRing && WM.rangeRing.isEnabled()) ? 'Визир включён' : 'Визир со шкалами',
        detail: 'Круговой тактический визир в центре экрана со шкалами дальности и координатными осями.',
        action: () => {
          closeQuickMenu();
          const next = !(WM.rangeRing && WM.rangeRing.isEnabled());
          uiVis.rangering = next;
          const chk = $('toggle-ui-rangering');
          if (chk) chk.checked = next;
          const subRR = $('sub-rangering-settings');
          if (subRR) subRR.hidden = !next;
          applyUIVisibility();
          if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
            WM.appProfiles.notifyUserModified();
          }
          showToast(next ? '🎯 Круг дальности включён' : '🎯 Круг дальности скрыт');
        }
      },
      {
        id: 'coords',
        icon: '🌐',
        title: 'Координаты',
        sub: `${coordStr} · Внешние карты`,
        detail: 'Копирование координат центра экрана и открытие точки во внешних картах (Яндекс, Google, OSM, ЭтоМесто).',
        action: () => { closeQuickMenu(false); openCoordsModal(center.lat, center.lng); }
      },
      {
        id: 'offlineArea',
        icon: '📥',
        title: 'Офлайн-область',
        sub: 'Скачать карты, рельеф и лес',
        detail: 'Загрузка выбранного участка карты, высот рельефа, деревьев, дорог и объектов Wikimapia в локальную память для работы без сети.',
        action: () => {
          closeQuickMenu(false);
          if (WM.offlineArea && WM.offlineArea.open) WM.offlineArea.open();
          else $('btn-download-area')?.click();
        }
      },
      {
        id: 'exportArea',
        icon: '📦',
        title: 'Экспорт / Конверт.',
        sub: 'Карты, DEM, конвертер',
        detail: 'Единая панель экспорта и конвертирования: художественная карта, подложка, высоты DEM, изолинии и конвертер/сшивка карт (PMTiles, MBTiles, SQLiteDB).',
        action: () => {
          closeQuickMenu(false);
          if (WM.exportArea && WM.exportArea.open) WM.exportArea.open();
          else showToast('⚠️ Модуль экспорта не загружен');
        }
      },
      
      {
        id: 'cacheCleaner',
        icon: '🗑️',
        title: 'Очистка памяти',
        sub: 'Кэш карт, рельефа и зон',
        detail: 'Гибкое удаление скачанных областей, подложек карт, рельефа DEM, деревьев и баз данных.',
        action: () => {
          closeQuickMenu(false);
          if (WM.offlineArea && WM.offlineArea.openCleaner) WM.offlineArea.openCleaner();
          else $('btn-clear-tiles')?.click();
        }
      },
      {
        id: 'pluginsConstructor',
        icon: '🧩',
        title: 'ИИ-модули',
        sub: (() => {
          const cnt = (WM.plugins && WM.plugins.getAll) ? WM.plugins.getAll().length : 0;
          return cnt ? `Плагинов: ${cnt}` : 'Конструктор промптов ИИ';
        })(),
        detail: 'Конструктор пользовательских модулей через нейросеть: генерация промпта с API карты, вставка и запуск JS-кода.',
        action: () => {
          closeQuickMenu(false);
          if (WM.plugins && WM.plugins.open) {
            const cnt = WM.plugins.getAll ? WM.plugins.getAll().length : 0;
            // Если хотите, чтобы всегда сразу открывалась вкладка промпта — замените на WM.plugins.open('builder')
            WM.plugins.open(cnt ? 'list' : 'builder');
          } else {
            showToast('⚠️ Модуль плагинов не загружен');
          }
        }
      },
    ];
    const orderIdx = new Map(DEFAULT_QUICK_MENU_ORDER.map((id, i) => [id, i]));
    items.sort((a, b) => (orderIdx.get(a.id) ?? 999) - (orderIdx.get(b.id) ?? 999));
    return items;
  }


  // Отрисовка плиток быстрого меню
  function renderQuickMenuItems() {
    const listEl = $('quick-menu-items');
    const box = $('quick-menu-box');
    const lockBtn = $('quick-menu-btn-lock');
    if (!listEl || !box) return;

    listEl.innerHTML = '';

    const isLocked = quickMenuConfig.locked !== false;
    box.classList.toggle('unlocked', !isLocked);
    box.dataset.size = quickMenuConfig.tileSize || 'medium';

    if (lockBtn) {
      lockBtn.textContent = isLocked ? '🔒' : '🔓';
      lockBtn.title = isLocked ? 'Кнопки зафиксированы (нажмите для редактирования)' : 'Режим редактирования (нажмите для фиксации)';
      lockBtn.classList.toggle('unlocked', !isLocked);
    }

    const catalog = getQuickMenuCatalog();
    const catalogMap = new Map(catalog.map(c => [c.id, c]));

    // Синхронизация порядка (добавляем новые, если появились в каталоге)
    const currentOrder = [...quickMenuConfig.order];
    catalog.forEach(c => {
      if (!currentOrder.includes(c.id)) currentOrder.push(c.id);
    });

    // Фильтруем только активные карточки
    const activeIds = currentOrder.filter(id => quickMenuConfig.items[id] === true && catalogMap.has(id));

    // Перетаскивание (Drag & Drop)
    let draggedId = null;

    activeIds.forEach(id => {
      const item = catalogMap.get(id);
      if (!item) return;

      const iconData = getIconSvgOrText(item.icon);

      const isDisabled = !!item.disabled;

      const tile = el('div', {
        class: 'qm-tile' + (isDisabled ? ' is-disabled' : ''),
        'data-id': id,
        draggable: (!isLocked).toString(),
        title: isDisabled ? 'Недоступно: слой Wikimapia отключён в настройках' : '',
        onclick: (e) => {
          if (e.target.closest('.qm-tile-del-btn')) return;
          if (isDisabled) {
            showToast('⚠️ Недоступно: слой Wikimapia отключён в настройках');
            return;
          }
          item.action();
        }
      },
        el('span', { class: 'qm-tile-icon', [iconData.type === 'svg' ? 'html' : 'text']: iconData.content }),
        el('span', { class: 'qm-tile-title', text: item.title, title: item.title }),
        el('span', { class: 'qm-tile-sub', text: item.sub })
      );

      // Крестик удаления (показывается только при открытом замке)
      if (!isLocked) {
        const delBtn = el('button', {
          type: 'button',
          class: 'qm-tile-del-btn',
          title: 'Удалить эту кнопку',
          onclick: (e) => {
            e.stopPropagation();
            quickMenuConfig.items[id] = false;
            saveQuickMenuConfig();
            renderQuickMenuItems();
            syncQuickMenuPresetUI();
            showToast(`Кнопка «${item.title}» скрыта`);
          }
        }, el('span', { text: '✕' }));
        tile.appendChild(delBtn);

        // События перетаскивания (Desktop HTML5 DnD)
        tile.addEventListener('dragstart', (e) => {
          draggedId = id;
          tile.classList.add('dragging');
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        });

        tile.addEventListener('dragend', () => {
          draggedId = null;
          tile.classList.remove('dragging');
          document.querySelectorAll('.qm-tile').forEach(t => t.classList.remove('drag-over'));
        });

        tile.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (draggedId && draggedId !== id) {
            tile.classList.add('drag-over');
          }
        });

        tile.addEventListener('dragleave', () => {
          tile.classList.remove('drag-over');
        });

        tile.addEventListener('drop', (e) => {
          e.preventDefault();
          tile.classList.remove('drag-over');
          const sourceId = e.dataTransfer.getData('text/plain') || draggedId;
          if (!sourceId || sourceId === id) return;

          const oldIdx = quickMenuConfig.order.indexOf(sourceId);
          const newIdx = quickMenuConfig.order.indexOf(id);
          if (oldIdx !== -1 && newIdx !== -1) {
            quickMenuConfig.order.splice(oldIdx, 1);
            quickMenuConfig.order.splice(newIdx, 0, sourceId);
            saveQuickMenuConfig();
            renderQuickMenuItems();
            syncQuickMenuPresetUI();
          }
        });

        // Touch Reordering для мобильных устройств (удержание и смещение)
        let touchStartPt = null;
        let touchHoldTimer = null;
        let isTouchDragging = false;

        tile.addEventListener('touchstart', (e) => {
          if (e.touches.length !== 1 || e.target.closest('.qm-tile-del-btn')) return;
          const t = e.touches[0];
          touchStartPt = { x: t.clientX, y: t.clientY };
          clearTimeout(touchHoldTimer);

          touchHoldTimer = setTimeout(() => {
            isTouchDragging = true;
            draggedId = id;
            tile.classList.add('dragging');
            if (navigator.vibrate) navigator.vibrate(40);
          }, 350);
        }, { passive: true });

        tile.addEventListener('touchmove', (e) => {
          if (!touchStartPt) return;
          const t = e.touches[0];
          if (!isTouchDragging) {
            if (Math.hypot(t.clientX - touchStartPt.x, t.clientY - touchStartPt.y) > 10) {
              clearTimeout(touchHoldTimer);
            }
            return;
          }

          e.preventDefault(); // Защищаем от скролла при драге
          const elemBelow = document.elementFromPoint(t.clientX, t.clientY);
          const targetTile = elemBelow ? elemBelow.closest('.qm-tile') : null;
          document.querySelectorAll('.qm-tile').forEach(el => el.classList.remove('drag-over'));
          if (targetTile && targetTile !== tile && !targetTile.classList.contains('qm-tile-add')) {
            targetTile.classList.add('drag-over');
          }
        }, { passive: false });

        const endTouchDrag = (e) => {
          clearTimeout(touchHoldTimer);
          if (isTouchDragging) {
            isTouchDragging = false;
            tile.classList.remove('dragging');
            document.querySelectorAll('.qm-tile').forEach(el => el.classList.remove('drag-over'));

            const touch = (e.changedTouches && e.changedTouches[0]) || touchStartPt;
            if (touch) {
              const elemBelow = document.elementFromPoint(touch.clientX, touch.clientY);
              const targetTile = elemBelow ? elemBelow.closest('.qm-tile') : null;
              if (targetTile && targetTile !== tile && targetTile.dataset.id) {
                const targetId = targetTile.dataset.id;
                const oldIdx = quickMenuConfig.order.indexOf(id);
                const newIdx = quickMenuConfig.order.indexOf(targetId);
                if (oldIdx !== -1 && newIdx !== -1) {
                  quickMenuConfig.order.splice(oldIdx, 1);
                  quickMenuConfig.order.splice(newIdx, 0, id);
                  saveQuickMenuConfig();
                  renderQuickMenuItems();
                  syncQuickMenuPresetUI();
                }
              }
            }
          }
          touchStartPt = null;
          draggedId = null;
        };

        tile.addEventListener('touchend', endTouchDrag, { passive: true });
        tile.addEventListener('touchcancel', endTouchDrag, { passive: true });
      }

      listEl.appendChild(tile);
    });

    // Кнопка с плюсом для добавления скрытых элементов (доступна только при открытом замке)
    const hiddenItems = catalog.filter(c => quickMenuConfig.items[c.id] !== true);
    if (!isLocked) {
      const addTile = el('button', {
        type: 'button',
        class: 'qm-tile qm-tile-add',
        title: 'Добавить кнопку из недостающих',
        onclick: openQuickMenuAddModal
      },
        el('span', { class: 'qm-tile-add-icon', text: '＋' }),
        el('span', { class: 'qm-tile-title', text: 'Добавить' }),
        el('span', { class: 'qm-tile-sub', text: hiddenItems.length ? `Доступно: ${hiddenItems.length}` : 'Все добавлены' })
      );
      listEl.appendChild(addTile);
    }

    if (!activeIds.length && isLocked) {
      listEl.innerHTML = `
        <div class="muted" style="grid-column: 1 / -1; padding: 24px 12px; line-height: 1.45;">
          Все кнопки скрыты.<br>
          Нажмите на замок <b>🔓</b> вверху, чтобы добавить нужные кнопки через <b>[＋]</b>.
        </div>`;
    }
  }

  // Окно добавления недостающих кнопок
  function openQuickMenuAddModal() {
    const modal = $('modal-quick-menu-add');
    const listEl = $('qm-available-items-list');
    if (!modal || !listEl) return;

    listEl.innerHTML = '';
    const catalog = getQuickMenuCatalog();
    const hiddenItems = catalog.filter(c => quickMenuConfig.items[c.id] !== true);

    if (!hiddenItems.length) {
      listEl.innerHTML = '<div class="muted">Все доступные кнопки уже добавлены в меню!</div>';
    } else {
      hiddenItems.forEach(item => {
        const iconData = getIconSvgOrText(item.icon);
        const btn = el('div', {
          class: 'qm-available-item',
          onclick: () => {
            quickMenuConfig.items[item.id] = true;
            saveQuickMenuConfig();
            modal.classList.remove('open');
            renderQuickMenuItems();
            syncQuickMenuPresetUI();
            showToast(`Кнопка «${item.title}» добавлена!`);
          }
        },
          el('span', { class: 'qm-available-item-icon', [iconData.type === 'svg' ? 'html' : 'text']: iconData.content }),
          el('div', { class: 'qm-available-item-text' },
            el('span', { class: 'qm-available-item-title', text: item.title }),
            el('span', { class: 'qm-available-item-sub', text: item.sub })
          ),
          el('span', { style: 'font-weight: 800; color: var(--accent); font-size: 16px;', text: '＋' })
        );
        listEl.appendChild(btn);
      });
    }

    modal.classList.add('open');
  }

  function renderPieSettingsUI() {
    const wrap = $('pie-custom-items-wrap');
    const chkSync = $('toggle-pie-sync');
    const listEl = $('pie-custom-items-list');
    if (!chkSync || !listEl) return;

    const isSync = quickMenuConfig.pieSync !== false;
    chkSync.checked = isSync;
    if (wrap) wrap.hidden = isSync;

    chkSync.onchange = (e) => {
      quickMenuConfig.pieSync = e.target.checked;
      if (wrap) wrap.hidden = e.target.checked;
      saveQuickMenuConfig();
    };

    listEl.innerHTML = '';
    const catalog = getQuickMenuCatalog();
    const pieItems = quickMenuConfig.pieItems || { ...quickMenuConfig.items };

    catalog.forEach(item => {
      const isChecked = pieItems[item.id] === true;
      const iconData = getIconSvgOrText(item.icon);

      const label = el('label', { class: 'toggle-item' },
        el('div', { style: 'display: flex; align-items: center; gap: 8px;' },
          el('span', {
            style: 'font-size: 18px; width: 22px; height: 22px; display: inline-flex; align-items: center; justify-content: center;',
            [iconData.type === 'svg' ? 'html' : 'text']: iconData.content
          }),
          el('span', { text: item.title })
        ),
        el('input', {
          type: 'checkbox',
          class: 'pie-item-checkbox',
          'data-id': item.id,
          checked: isChecked,
          onchange: (e) => {
            if (!quickMenuConfig.pieItems) {
              quickMenuConfig.pieItems = { ...quickMenuConfig.items };
            }
            quickMenuConfig.pieItems[item.id] = e.target.checked;
            saveQuickMenuConfig();
          }
        }),
        el('span', { class: 'toggle-switch' })
      );
      listEl.appendChild(label);
    });

    $('btn-pie-select-all') && ($('btn-pie-select-all').onclick = () => {
      if (!quickMenuConfig.pieItems) quickMenuConfig.pieItems = {};
      catalog.forEach(item => { quickMenuConfig.pieItems[item.id] = true; });
      document.querySelectorAll('.pie-item-checkbox').forEach(c => { c.checked = true; });
      saveQuickMenuConfig();
    });

    $('btn-pie-deselect-all') && ($('btn-pie-deselect-all').onclick = () => {
      if (!quickMenuConfig.pieItems) quickMenuConfig.pieItems = {};
      catalog.forEach(item => { quickMenuConfig.pieItems[item.id] = false; });
      document.querySelectorAll('.pie-item-checkbox').forEach(c => { c.checked = false; });
      saveQuickMenuConfig();
    });
  }

  // =========================================================================
  // БОКОВАЯ ПАНЕЛЬ ИНСТРУМЕНТОВ (ПРОКРУТКА, РАЗДЕЛИТЕЛИ, ДИНАМИЧЕСКАЯ ВЫСОТА)
  // =========================================================================
  function getTopRightObstacleBottom() {
    let maxBottom = 10;
    const selectors = [
      '.leaflet-top.leaflet-right .leaflet-control-layers',
      '#btn-quick-swap-map',
      '#btn-search'
    ];
    for (const sel of selectors) {
      const node = document.querySelector(sel);
      if (!node || node.hidden) continue;
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (sel === '#btn-quick-swap-map' && node.classList.contains('pos-bottom-left')) continue;

      // Если меню слоёв развёрнуто, учитываем только кнопку его вызова (не весь выпадающий список)
      if (node.classList.contains('leaflet-control-layers-expanded')) {
        const toggleEl = node.querySelector('.leaflet-control-layers-toggle');
        if (toggleEl) {
          const tr = toggleEl.getBoundingClientRect();
          maxBottom = Math.max(maxBottom, tr.bottom || (tr.top + 44));
          continue;
        }
      }

      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        maxBottom = Math.max(maxBottom, rect.bottom);
      }
    }
    return maxBottom;
  }

  const MAX_DOCK_BUTTONS = 7;

  let isDockCollapsed = localStorage.getItem('wm_dock_collapsed') === 'true';
  let savedDockScrollTop = 0;

  function setDockCollapsed(collapsed) {
    isDockCollapsed = !!collapsed;
    try { localStorage.setItem('wm_dock_collapsed', isDockCollapsed ? 'true' : 'false'); } catch (e) {}

    const viewport = $('fc-scroll-viewport');
    if (viewport && isDockCollapsed) {
      savedDockScrollTop = viewport.scrollTop;
    }

    updateFloatingDock();

    if (!isDockCollapsed && viewport) {
      requestAnimationFrame(() => {
        viewport.scrollTop = savedDockScrollTop;
        syncDockScrollArrows();
      });
    }
  }

  function setDockArrowTip(btn, text) {
    if (!btn || btn._wmRawTip === text) return;
    btn._wmRawTip = text;
    btn.title = text;
    btn.setAttribute('aria-label', text);
  }

  function setDockArrowState(btn, hidden, disabled) {
    if (!btn) return;
    if (btn.hidden !== hidden) btn.hidden = hidden;
    if (btn.disabled !== disabled) btn.disabled = disabled;
    if (btn.classList.contains('is-disabled') !== disabled) {
      btn.classList.toggle('is-disabled', disabled);
    }
  }

  function syncDockScrollArrows() {
    const dock = $('ui-floating-controls');
    const viewport = $('fc-scroll-viewport');
    const upBtn = $('fc-scroll-up');
    const downBtn = $('fc-scroll-down');
    if (!dock || !viewport || !upBtn || !downBtn) return;

    // 0 кнопок — показываем только иконку настроек
    if (dock.classList.contains('fc-only-settings')) {
      if (!upBtn.hidden) upBtn.hidden = true;
      if (!downBtn.hidden) downBtn.hidden = true;
      return;
    }

    // Свёрнутое состояние — остаётся только нижняя стрелка (повёрнута вверх) + ⚙️
    if (isDockCollapsed) {
      if (!upBtn.hidden) upBtn.hidden = true;
      setDockArrowState(downBtn, false, false);
      setDockArrowTip(downBtn, 'Развернуть панель кнопок');
      return;
    }

    const settledMax = parseFloat(viewport.dataset.settledMax || viewport.style.maxHeight) || viewport.clientHeight || 204;
    const scrollH = viewport.scrollHeight;
    const hasOverflow = (scrollH - settledMax) > 2;

    if (upBtn.hidden !== !hasOverflow) upBtn.hidden = !hasOverflow;
    setDockArrowState(downBtn, false, false);

    if (hasOverflow) {
      const effectiveClientH = Math.min(scrollH, settledMax);
      const maxScroll = Math.max(0, scrollH - effectiveClientH);
      const atTop = viewport.scrollTop <= 1;
      const atBottom = viewport.scrollTop >= maxScroll - 1;

      setDockArrowState(upBtn, false, atTop);
      setDockArrowTip(downBtn, atBottom ? 'Свернуть кнопки вниз' : 'Прокрутить вниз');
    } else {
      if (viewport.scrollTop !== 0) viewport.scrollTop = 0;
      setDockArrowTip(downBtn, 'Свернуть кнопки вниз');
    }
  }

  let isUpdatingDock = false;
  function updateFloatingDock() {
    if (isUpdatingDock) return;
    isUpdatingDock = true;
    try {
      const dock = $('ui-floating-controls');
      const viewport = $('fc-scroll-viewport');
      const list = $('fc-scroll-list');
      const upBtn = $('fc-scroll-up');
      const downBtn = $('fc-scroll-down');
      if (!dock || !viewport || !list) return;

      // Все чтения геометрии/стилей выполняем ДО записи в DOM (исключаем layout thrashing)
      const dockStyle = getComputedStyle(dock);
      const bottomOffset = parseFloat(dockStyle.bottom) || 26;
      const topLimit = getTopRightObstacleBottom() + 10;
      const maxDockHeight = Math.max(88, Math.floor(window.innerHeight - bottomOffset - topLimit));

      const allBtns = Array.from(list.querySelectorAll('.floating-btn'));
      const visibleBtns = allBtns.filter(btn => {
        if (btn.hidden || btn.style.display === 'none') return false;
        return getComputedStyle(btn).display !== 'none';
      });

      const visSig = visibleBtns.map(b => b.id || b.className).join(',');
      const dockKey = `${visSig}|${maxDockHeight}|${window.innerWidth}|${isDockCollapsed ? 1 : 0}`;
      if (dock._lastDockKey === dockKey) {
        return;
      }
      dock._lastDockKey = dockKey;

      const maxDockPx = maxDockHeight + 'px';
      if (dock.style.maxHeight !== maxDockPx) {
        dock.style.maxHeight = maxDockPx;
      }

      const onlySettings = visibleBtns.length === 0;
      if (dock.classList.contains('fc-only-settings') !== onlySettings) {
        dock.classList.toggle('fc-only-settings', onlySettings);
      }

      if (dock._lastVisSig !== visSig) {
        dock._lastVisSig = visSig;
        list.querySelectorAll('.fc-sep').forEach(sep => sep.remove());
        if (!onlySettings) {
          visibleBtns.forEach((btn, idx) => {
            if (idx < visibleBtns.length - 1) {
              const sep = document.createElement('span');
              sep.className = 'fc-sep';
              sep.setAttribute('aria-hidden', 'true');
              btn.after(sep);
            }
          });
        }
      }

      if (onlySettings) {
        isDockCollapsed = false;
        if (dock.classList.contains('fc-collapsed')) dock.classList.remove('fc-collapsed');
        if (viewport.style.maxHeight !== '') viewport.style.maxHeight = '';
        delete viewport.dataset.settledMax;
        requestAnimationFrame(syncDockScrollArrows);
        return;
      }

      if (dock.classList.contains('fc-collapsed') !== isDockCollapsed) {
        dock.classList.toggle('fc-collapsed', isDockCollapsed);
      }

      const pinnedEl = dock.querySelector('.fc-settings-pinned');
      const pinnedH = (pinnedEl && pinnedEl.offsetHeight) || 41;
      const downH = (downBtn && !downBtn.hidden && downBtn.offsetHeight) || 22;
      const upH = (upBtn && !upBtn.hidden && upBtn.offsetHeight) || 22;
      const borderH = 2;

      const btnH = (visibleBtns[0] && visibleBtns[0].offsetHeight) || 40;
      const sepH = 1;
      const maxByCount = MAX_DOCK_BUTTONS * btnH + Math.max(0, MAX_DOCK_BUTTONS - 1) * sepH;

      const maxNoUp = Math.min(maxByCount, Math.max(0, maxDockHeight - pinnedH - downH - borderH));
      const maxWithUp = Math.min(maxByCount, Math.max(0, maxDockHeight - pinnedH - downH - upH - borderH));

      const listScrollH = list.scrollHeight;
      const hasOverflow = (listScrollH - maxNoUp) > 2;
      const settledMax = hasOverflow ? maxWithUp : Math.min(maxNoUp, listScrollH);
      const settledStr = String(settledMax);
      const settledPx = settledMax + 'px';

      if (viewport.dataset.settledMax !== settledStr) viewport.dataset.settledMax = settledStr;
      if (viewport.style.maxHeight !== settledPx) viewport.style.maxHeight = settledPx;

      requestAnimationFrame(syncDockScrollArrows);
    } finally {
      isUpdatingDock = false;
    }
  }

  window.updateFloatingDock = updateFloatingDock;

  function initFloatingDock() {
    const dock = $('ui-floating-controls');
    const viewport = $('fc-scroll-viewport');
    const list = $('fc-scroll-list');
    const upBtn = $('fc-scroll-up');
    const downBtn = $('fc-scroll-down');
    if (!dock || !viewport || !list || dock._inited) return;
    dock._inited = true;

    viewport.addEventListener('scroll', syncDockScrollArrows, { passive: true });
    viewport.addEventListener('transitionend', (e) => {
      if (e.propertyName === 'max-height') syncDockScrollArrows();
    });

    // Прокрутка стрелками вверх/вниз + сворачивание/разворачивание по нижней стрелке
    const bindArrow = (arrowBtn, dir) => {
      if (!arrowBtn) return;
      let holdTimer = null;
      let holdRaf = 0;
      let isContinuous = false;
      let isPressed = false;
      let lastTs = 0;

      const canScrollInDir = () => {
        if (isDockCollapsed) return false;
        if (upBtn && upBtn.hidden) return false;
        const settledMax = parseFloat(viewport.dataset.settledMax || viewport.style.maxHeight) || viewport.clientHeight;
        const maxScroll = Math.max(0, viewport.scrollHeight - Math.min(viewport.scrollHeight, settledMax));
        return dir === 1 ? (viewport.scrollTop < maxScroll - 1) : (viewport.scrollTop > 1);
      };

      const stopHold = () => {
        isPressed = false;
        clearTimeout(holdTimer);
        holdTimer = null;
        if (holdRaf) {
          cancelAnimationFrame(holdRaf);
          holdRaf = 0;
        }
        lastTs = 0;
      };

      arrowBtn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (arrowBtn.disabled) return;
        e.preventDefault();
        stopHold();
        isPressed = true;
        isContinuous = false;

        if (!canScrollInDir()) return;

        holdTimer = setTimeout(() => {
          isContinuous = true;
          lastTs = performance.now();
          const step = (now) => {
            if (!isPressed || arrowBtn.disabled || !canScrollInDir()) {
              stopHold();
              return;
            }
            const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
            lastTs = now;
            viewport.scrollTop += dir * 240 * dt;
            syncDockScrollArrows();
            holdRaf = requestAnimationFrame(step);
          };
          holdRaf = requestAnimationFrame(step);
        }, 200);
      });

      arrowBtn.addEventListener('pointerup', () => {
        if (!isPressed) return;
        const wasCont = isContinuous;
        stopHold();
        if (wasCont || arrowBtn.disabled) return;

        if (dir === 1) {
          if (isDockCollapsed) {
            setDockCollapsed(false);
            return;
          }
          if (!canScrollInDir()) {
            setDockCollapsed(true);
            return;
          }
        }

        viewport.scrollBy({ top: dir * 82, behavior: 'smooth' });
      });

      arrowBtn.addEventListener('pointercancel', stopHold);
      arrowBtn.addEventListener('pointerleave', stopHold);
    };

    bindArrow(upBtn, -1);
    bindArrow(downBtn, 1);

    // Перетаскивание списка зажатием мыши (на таче работает нативный плавный скролл)
    let mouseDragging = false;
    let mouseMoved = false;
    let startY = 0;
    let startScrollTop = 0;
    let startTargetBtn = null;
    let suppressClickUntil = 0;

    viewport.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    viewport.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (viewport.scrollHeight <= viewport.clientHeight + 2) return;
      mouseDragging = true;
      mouseMoved = false;
      startY = e.clientY;
      startScrollTop = viewport.scrollTop;
      startTargetBtn = e.target.closest('.floating-btn');
    });

    window.addEventListener('pointermove', (e) => {
      if (!mouseDragging || e.pointerType !== 'mouse') return;
      const dy = e.clientY - startY;
      if (!mouseMoved && Math.abs(dy) > 5) {
        mouseMoved = true;
        dock.classList.add('is-dragging');
        if (startTargetBtn) {
          startTargetBtn.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
        }
      }
      if (mouseMoved) {
        viewport.scrollTop = startScrollTop - dy;
        syncDockScrollArrows();
      }
    });

    const endMouseDrag = (e) => {
      if (!mouseDragging) return;
      if (e.pointerType && e.pointerType !== 'mouse') return;
      mouseDragging = false;
      dock.classList.remove('is-dragging');
      if (mouseMoved) {
        suppressClickUntil = Date.now() + 250;
      }
      mouseMoved = false;
      startTargetBtn = null;
    };

    window.addEventListener('pointerup', endMouseDrag);
    window.addEventListener('pointercancel', endMouseDrag);

    // Автообновление разделителей и высоты при изменении видимости кнопок или размеров окна
    let listMutRaf = 0;
    const listObserver = new MutationObserver((mutations) => {
      if (mutations.some(m => m.target && m.target.classList && m.target.classList.contains('floating-btn'))) {
        if (listMutRaf) return;
        listMutRaf = requestAnimationFrame(() => {
          listMutRaf = 0;
          updateFloatingDock();
        });
      }
    });
    listObserver.observe(list, { attributes: true, attributeFilter: ['style', 'hidden'], subtree: true });

    window.addEventListener('resize', updateFloatingDock);
    window.addEventListener('orientationchange', () => setTimeout(updateFloatingDock, 150));

    updateFloatingDock();
  }

  function openQuickMenu(clickPos = null) {
    if (!quickMenuConfig.enabled) return;
    const overlay = $('quick-menu-overlay');
    const box = $('quick-menu-box');
    const closeBtn = $('quick-menu-close');
    if (!overlay || !box) return;

    overlay.onclick = (e) => {
      if (e.target === overlay) {
        e.preventDefault();
        e.stopPropagation();
        closeQuickMenu();
      }
    };
    if (closeBtn) {
      closeBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeQuickMenu();
      };
    }

    renderQuickMenuItems();
    quickMenuJustOpenedTime = Date.now();

    // Сброс видимости настроек при каждом открытии
    isQmSettingsOpen = false;
    const settingsBar = $('quick-menu-settings-bar');
    if (settingsBar) settingsBar.hidden = true;
    const saveBox = $('qm-preset-save-box');
    if (saveBox) saveBox.hidden = true;
    $('quick-menu-btn-save-preset')?.classList.remove('active');
    syncQuickMenuSettingsBarUI();

    if (clickPos && window.innerWidth >= 768) {
      overlay.classList.add('desktop-context');
      box.style.position = 'absolute';
      const menuW = 380;
      const menuH = 320;
      let left = clickPos.x;
      let top = clickPos.y;
      if (left + menuW > window.innerWidth - 10) left = window.innerWidth - menuW - 10;
      if (top + menuH > window.innerHeight - 10) top = window.innerHeight - menuH - 10;
      if (left < 10) left = 10;
      if (top < 10) top = 10;
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
    } else {
      overlay.classList.remove('desktop-context');
      box.style.position = '';
      box.style.left = '';
      box.style.top = '';
    }

    overlay.classList.add('open');
    overlay.hidden = false;
    pushHistoryState('quickMenu');
  }

  

  function closeQuickMenu(syncHistory = true) {
    const overlay = $('quick-menu-overlay');
    const wasOpen = !!(overlay && (!overlay.hidden || overlay.classList.contains('open')));
    if (overlay) {
      overlay.classList.remove('open');
      overlay.hidden = true;
    }
    const modalAdd = $('modal-quick-menu-add');
    if (modalAdd) modalAdd.classList.remove('open');
    if (syncHistory && wasOpen) clearHistoryState('quickMenu');
  }

  // =========================================================================
  // КОНТЕКСТНОЕ МЕНЮ КАРТЫ (ПКМ И ЖЕСТЫ)
  // =========================================================================
  const isTouchDeviceDefault =
    (('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth < 1024) ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  const DEFAULT_CONTEXT_MENU = {
    enabled: !isTouchDeviceDefault, // На ПК включено по умолчанию, на телефоне выключено
    triggers: {
      rightClick: true,
      twoFingerTap: true,
      longPress: false,
      doubleTap: false
    }
  };

  let contextMenuConfig = {
    enabled: DEFAULT_CONTEXT_MENU.enabled,
    triggers: { ...DEFAULT_CONTEXT_MENU.triggers }
  };

  try {
    const savedCM = JSON.parse(WM.api.store.get('wm_context_menu') || '{}');
    contextMenuConfig = {
      enabled: savedCM.enabled !== undefined ? !!savedCM.enabled : DEFAULT_CONTEXT_MENU.enabled,
      triggers: { ...DEFAULT_CONTEXT_MENU.triggers, ...(savedCM.triggers || {}) }
    };
  } catch (e) {}

  let openContextSubId = null;
  let contextMenuPoint = null;
  let contextMenuOpenedAt = 0;

  function saveContextMenuConfig() {
    WM.api.store.set('wm_context_menu', JSON.stringify(contextMenuConfig));
  }

  function getContextMenuCatalog() {
    const vis = (WM.getLayersPanelVis && WM.getLayersPanelVis()) || {};
    const isReliefHidden = vis.relief === false;
    const isAnalysisHidden = vis.analysis === false;
    const isCustomHidden = vis.custom === false;

    const closeAndRun = (fn) => () => {
      closeContextMenu(false);
      fn();
    };

    return [
      {
        id: 'cm-measure',
        icon: '📏',
        title: 'Измерения',
        children: [
          {
            icon: '📏',
            title: 'Линейка (маршрут)',
            active: !!(WM.measure && WM.measure.isToolOpen && WM.measure.isToolOpen()),
            action: closeAndRun(() => {
              if (WM.measure?.openTool) WM.measure.openTool();
              else $('btn-measure')?.click();
            })
          },
          {
            icon: '📐',
            title: 'Быстрое измерение (2 точки)',
            active: !!(WM.quickMeasure && WM.quickMeasure.isActive && WM.quickMeasure.isActive()),
            action: closeAndRun(() => {
              if (WM.quickMeasure?.openTool) WM.quickMeasure.openTool();
              else $('btn-quick-measure')?.click();
            })
          },
          {
            icon: '⬠',
            title: 'Полигоны',
            active: !!(WM.polygons && WM.polygons.isToolOpen && WM.polygons.isToolOpen()),
            action: closeAndRun(() => {
              if (WM.polygons?.openTool) WM.polygons.openTool();
              else $('btn-polygons')?.click();
            })
          },
          {
            icon: '⭕',
            title: 'Круги дальности',
            active: !!(WM.mapCircles && WM.mapCircles.isToolOpen && WM.mapCircles.isToolOpen()),
            action: closeAndRun(() => {
              if (WM.mapCircles?.openTool) WM.mapCircles.openTool();
            })
          }
        ]
      },
      {
        id: 'cm-marker',
        icon: '📍',
        title: 'Добавить метку',
        action: closeAndRun(() => {
          if (WM.markers?.openModal) WM.markers.openModal(null);
          else $('btn-add-marker')?.click();
        })
      },
      {
        id: 'cm-add-polygon-wm',
        icon: '⬠',
        title: '+Полигон(объект викимапии)',
        active: !!(WM.polygons && WM.polygons.isToolOpen && WM.polygons.isToolOpen()),
        action: closeAndRun(() => {
          if (WM.polygons?.openForWikimapia) {
            WM.polygons.openForWikimapia();
          } else if (WM.polygons?.openTool) {
            WM.polygons.openTool(false);
          } else {
            $('btn-polygons')?.click();
          }
        })
      },
      {
        id: 'cm-add-point-wm',
        icon: '➕',
        title: '+Объект Wikimapia (точка / форма)',
        action: closeAndRun(() => {
          const ll = (contextMenuPoint && WM.map)
            ? WM.map.containerPointToLatLng(L.point(contextMenuPoint.x, contextMenuPoint.y))
            : (WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 });
          openPlaceEditor({ mode: 'create', geomType: 'point', lat: ll.lat, lon: ll.lng });
        })
      },
      {
        id: 'cm-overlay',
        icon: '🗺️',
        title: 'Наложение карт',
        disabled: isCustomHidden,
        action: closeAndRun(() => {
          if (isCustomHidden) {
            showToast('⚠️ Спойлер «Пользовательские (KML/Слои)» скрыт в настройках слоёв');
            return;
          }
          if (WM.imageOverlay) {
            if (WM.imageOverlay.count() === 0) WM.imageOverlay.openAddDialog();
            else WM.imageOverlay.openManager();
          }
        })
      },
      {
        id: 'cm-vector-overlays',
        icon: '📂',
        title: 'Векторные слои',
        action: closeAndRun(() => {
          if (WM.vectorOverlays?.open) WM.vectorOverlays.open();
          else showToast('⚠️ Модуль векторных слоёв не загружен');
        })
      },
      { sep: true },
      {
        id: 'cm-3d',
        icon: '🏔️',
        title: '3D просмотр',
        children: [
          {
            icon: '🏔️',
            title: 'Отмывка рельефа (3D)',
            active: !!(WM.demRelief && WM.demRelief.isHudOpen && WM.demRelief.isHudOpen()),
            action: closeAndRun(() => {
              if (WM.demRelief?.openHud) WM.demRelief.openHud();
            })
          },
          {
            icon: '🧊',
            title: '3D-срез местности',
            active: !!(WM.slice3d && WM.slice3d.isOpen && WM.slice3d.isOpen()),
            action: closeAndRun(() => {
              if (WM.slice3d?.open) WM.slice3d.open({ refresh: true });
            })
          },
          {
            icon: '⛰️',
            title: 'Пики гор (3D-панорама)',
            active: !!(WM.peakView && WM.peakView.isOpen && WM.peakView.isOpen()),
            action: closeAndRun(() => {
              if (WM.peakView?.open) WM.peakView.open();
            })
          }
        ]
      },
      {
        id: 'cm-analysis',
        icon: '🏞️',
        title: 'Слои анализа',
        children: [
          {
            icon: '🏞️',
            title: 'Меню слоёв анализа',
            disabled: isAnalysisHidden,
            action: closeAndRun(() => {
              if (isAnalysisHidden) {
                showToast('⚠️ Спойлер «Слои наложения и анализа» скрыт в настройках слоёв');
                return;
              }
              if (WM.demRelief?.openHud) WM.demRelief.openHud('tools', 'spoiler-hud-overlays');
            })
          },
          {
            icon: '👁️',
            title: 'Зона видимости',
            active: !!(WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()),
            disabled: isReliefHidden,
            action: closeAndRun(() => {
              if (isReliefHidden) {
                showToast('⚠️ Спойлер «Рельеф» скрыт в настройках меню слоёв');
                return;
              }
              if (WM.viewshed) {
                const willBeActive = !WM.viewshed.isActive();
                const res = WM.viewshed.toggle();
                if (willBeActive && res !== false && WM.demRelief) {
                  WM.demRelief.setConfig({ hillshadeEnabled: true });
                  WM.demRelief.openHud('tools', 'spoiler-hud-viewshed');
                }
              }
            })
          },
          {
            icon: '🎧',
            title: 'Зона слышимости',
            active: !!(WM.audibility && WM.audibility.isActive && WM.audibility.isActive()),
            disabled: isReliefHidden,
            action: closeAndRun(() => {
              if (isReliefHidden) {
                showToast('⚠️ Спойлер «Рельеф» скрыт в настройках меню слоёв');
                return;
              }
              if (WM.audibility) {
                const willBeActive = !WM.audibility.isActive();
                const res = WM.audibility.toggle();
                if (willBeActive && res !== false && WM.demRelief?.openHud) {
                  WM.demRelief.openHud('tools', 'spoiler-hud-audibility');
                }
              }
            })
          },
          {
            icon: '☀️',
            title: 'Открытость горизонта (SVF)',
            active: !!(WM.skyViewFactor && WM.skyViewFactor.isActive && WM.skyViewFactor.isActive()),
            disabled: isAnalysisHidden,
            action: closeAndRun(() => {
              if (isAnalysisHidden) {
                showToast('⚠️ Спойлер «Слои наложения и анализа» скрыт в настройках меню слоёв');
                return;
              }
              if (WM.skyViewFactor) {
                const willBeActive = !WM.skyViewFactor.isActive();
                const res = WM.skyViewFactor.toggle();
                if (willBeActive && res !== false && WM.skyViewFactor.openPanel) {
                  WM.skyViewFactor.openPanel();
                }
              }
            })
          }
        ]
      },
      {
        id: 'cm-download',
        icon: '📥',
        title: 'Скачать',
        children: [
          {
            icon: '🖼️',
            title: 'Экспорт карты',
            action: closeAndRun(() => {
              if (WM.exportArea?.open) WM.exportArea.open();
              else showToast('⚠️ Модуль экспорта не загружен');
            })
          },
          {
            icon: '📥',
            title: 'Скачать зону (офлайн)',
            action: closeAndRun(() => {
              if (WM.offlineArea?.open) WM.offlineArea.open();
              else $('btn-download-area')?.click();
            })
          }
        ]
      },
      { sep: true },
      {
        id: 'cm-coords',
        icon: '🌐',
        title: 'Координаты',
        action: closeAndRun(() => {
          const c = WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
          openCoordsModal(c.lat, c.lng);
        })
      }
    ];
  }

  function positionContextMenu(pt) {
    const menu = $('map-context-menu');
    if (!menu || menu.hidden) return;
    const pad = 8;
    const w = menu.offsetWidth || 244;
    const h = menu.offsetHeight || 280;
    const x = pt ? pt.x : window.innerWidth / 2;
    const y = pt ? pt.y : window.innerHeight / 2;

    let left = x;
    let top = y;
    if (left + w > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - w - pad);
    if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - h - pad);
    if (left < pad) left = pad;
    if (top < pad) top = pad;

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

 function renderContextMenuItems() {
    const listEl = $('map-ctx-list');
    if (!listEl) return;
    listEl.textContent = '';

    if (WM.map) {
      const z = WM.map.getZoom();
      const zStr = Number.isInteger(z) ? z : z.toFixed(1);
      const zoomEl = el('div', {
        class: 'map-ctx-zoom',
        text: `Масштаб карты: ${zStr}`
      });
      if (WM.perfLogger && WM.perfLogger.bindZoomLabelHold) {
        WM.perfLogger.bindZoomLabelHold(zoomEl);
      }
      listEl.append(zoomEl);
    }

    const catalog = getContextMenuCatalog();

    catalog.forEach(item => {
      if (item.sep) {
        listEl.append(el('div', { class: 'map-ctx-sep' }));
        return;
      }

      const hasKids = Array.isArray(item.children) && item.children.length > 0;
      const isOpen = hasKids && openContextSubId === item.id;
      const hasActiveChild = hasKids && item.children.some(ch => ch.active);

      const row = el('button', {
        type: 'button',
        class: 'map-ctx-item' + (isOpen ? ' is-open' : '') + (item.disabled ? ' is-disabled' : ''),
        onclick: (e) => {
          e.stopPropagation();
          if (item.disabled) {
            item.action && item.action();
            return;
          }
          if (hasKids) {
            openContextSubId = isOpen ? null : item.id;
            renderContextMenuItems();
            positionContextMenu(contextMenuPoint);
          } else if (item.action) {
            item.action();
          }
        }
      },
        el('span', { class: 'map-ctx-icon', text: item.icon }),
        el('span', { class: 'map-ctx-label', text: item.title }),
        (item.active || hasActiveChild) ? el('span', { class: 'map-ctx-dot', title: 'Активно' }) : null,
        hasKids ? el('span', { class: 'map-ctx-chevron', text: '▸' }) : null
      );

      listEl.append(row);

      if (isOpen) {
        const subBox = el('div', { class: 'map-ctx-sublist' });
        item.children.forEach(ch => {
          const subRow = el('button', {
            type: 'button',
            class: 'map-ctx-item map-ctx-subitem' + (ch.disabled ? ' is-disabled' : ''),
            onclick: (e) => {
              e.stopPropagation();
              if (ch.action) ch.action();
            }
          },
            el('span', { class: 'map-ctx-icon', text: ch.icon }),
            el('span', { class: 'map-ctx-label', text: ch.title }),
            ch.active ? el('span', { class: 'map-ctx-dot', title: 'Активно' }) : null
          );
          subBox.append(subRow);
        });
        listEl.append(subBox);
      }
    });
  }

  function openContextMenu(pt) {
    if (!contextMenuConfig.enabled) return;
    const menu = $('map-context-menu');
    if (!menu) return;

    openContextSubId = null;
    contextMenuPoint = pt || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    contextMenuOpenedAt = Date.now();

    renderContextMenuItems();
    menu.hidden = false;
    positionContextMenu(contextMenuPoint);
    pushHistoryState('contextMenu');
  }

  function closeContextMenu(syncHistory = true) {
    if (WM.perfLogger && WM.perfLogger.cancelHold) WM.perfLogger.cancelHold();
    const menu = $('map-context-menu');
    const wasOpen = !!(menu && !menu.hidden);
    if (menu) menu.hidden = true;
    openContextSubId = null;
    if (syncHistory && wasOpen) clearHistoryState('contextMenu');
  }

  function initContextMenu() {
    const menu = $('map-context-menu');
    if (!menu || menu._inited) return;
    menu._inited = true;

    menu.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    const closeIfOutside = (e) => {
      if (menu.hidden) return;
      if (Date.now() - contextMenuOpenedAt < 280) return;
      if (!menu.contains(e.target)) {
        closeContextMenu(true);
      }
    };

    document.addEventListener('pointerdown', closeIfOutside, true);

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) {
        closeContextMenu(true);
      }
    });

    if (WM.map) {
      WM.map.on('movestart zoomstart', () => {
        if (!menu.hidden) closeContextMenu(true);
      });
    }
  }

  WM.contextMenu = {
    open: openContextMenu,
    close: closeContextMenu,
    isOpen: () => {
      const m = $('map-context-menu');
      return !!(m && !m.hidden);
    },
    getConfig: () => ({
      enabled: contextMenuConfig.enabled,
      triggers: { ...contextMenuConfig.triggers }
    }),
    setConfig: (patch) => {
      if (!patch || typeof patch !== 'object') return;
      if (patch.enabled !== undefined) contextMenuConfig.enabled = !!patch.enabled;
      if (patch.triggers) contextMenuConfig.triggers = { ...contextMenuConfig.triggers, ...patch.triggers };
      saveContextMenuConfig();
    }
  };

  // =========================================================================
  // РАДИАЛЬНОЕ ВЕЕРНОЕ МЕНЮ (ЧЕТВЕРТЬ КРУГА: SWIPE / DRAG-TO-SELECT)
  // =========================================================================
  let isPieOpen = false;
  let activePieIndex = -1;
  let pieItems = [];
  let pieDetailTimer = null;

  function startPieDetailTimer(type, item) {
    clearTimeout(pieDetailTimer);
    pieDetailTimer = setTimeout(() => {
      const tipSub = $('quick-pie-tip-sub');
      if (!tipSub) return;
      if (type === 'center') {
        tipSub.textContent = 'Быстрое веерное меню: проведите пальцем к нужному сектору и отпустите. Для отмены отпустите палец не веера.';
      } else if (item && item.detail) {
        tipSub.textContent = item.detail;
      }
    }, 500); // Через 500 мс удержания текст становится подробным
  }

  function closeQuickPie() {
    clearTimeout(pieDetailTimer);
    pieDetailTimer = null;
    const overlay = $('quick-pie-overlay');
    if (overlay) overlay.hidden = true;
    isPieOpen = false;
    activePieIndex = -1;
    pieItems = [];
    document.body.classList.remove('wm-pie-active');
  }

  function openQuickPie(centerPt) {
    const overlay = $('quick-pie-overlay');
    const hud = $('quick-pie-hud');
    const svg = $('quick-pie-svg');
    if (!overlay || !hud || !svg) return;

    const catalog = getQuickMenuCatalog();
    const catalogMap = new Map(catalog.map(c => [c.id, c]));
    const currentOrder = [...quickMenuConfig.order];
    catalog.forEach(c => {
      if (!currentOrder.includes(c.id)) currentOrder.push(c.id);
    });

    // ВЫБОР ИСТОЧНИКА КНОПОК: ЛИБО ДУБЛИРОВАНИЕ, ЛИБО СВОИ ДЛЯ PIE МЕНЮ
    const isPieSync = quickMenuConfig.pieSync !== false;
    const targetItems = isPieSync ? quickMenuConfig.items : (quickMenuConfig.pieItems || quickMenuConfig.items);

    const activeList = currentOrder
      .filter(id => targetItems[id] === true && catalogMap.has(id))
      .map(id => catalogMap.get(id));

    if (!activeList.length) {
      showToast('⚠️ В веерном меню нет активных кнопок');
      return;
    }

    pieItems = [];
    activePieIndex = -1;

    const winW = window.innerWidth;
    const winH = window.innerHeight;
    const maxR = Math.max(175, Math.min(260, Math.min(winW, winH) * 0.62));

    const cx = centerPt.x;
    const cy = centerPt.y;

    hud.style.left = `${cx}px`;
    hud.style.top = `${cy}px`;
    svg.style.left = `-${cx}px`;
    svg.style.top = `-${cy}px`;
    svg.style.width = `${winW}px`;
    svg.style.height = `${winH}px`;
    svg.setAttribute('viewBox', `0 0 ${winW} ${winH}`); // <-- ДОБАВИТЬ ЭТУ СТРОКУ
    svg.innerHTML = '';

    const count = activeList.length;
    const twoRings = count > 5;

    let innerList = [];
    let outerList = [];

    if (!twoRings) {
      innerList = activeList;
    } else {
      let innerCount = Math.max(2, Math.round(count * 0.36));
      if (count - innerCount < innerCount) {
        innerCount = Math.floor(count / 2);
      }
      innerList = activeList.slice(0, innerCount);
      outerList = activeList.slice(innerCount);
    }

    const r1_in = Math.round(maxR * 0.28);
    const r1_out = twoRings ? Math.round(maxR * 0.58) : Math.round(maxR * 0.95);
    const r2_in = Math.round(maxR * 0.63);
    const r2_out = Math.round(maxR * 0.98);

    const aStart = 0;
    const leftMarginAngle = Math.PI / 2 + Math.asin(Math.min(0.92, (cx - 4) / maxR));
    const aEnd = Math.min(Math.PI * 0.62, leftMarginAngle);

    const centerPivot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    centerPivot.setAttribute('cx', cx);
    centerPivot.setAttribute('cy', cy);
    centerPivot.setAttribute('r', '14');
    centerPivot.setAttribute('class', 'pie-center-pivot');
    svg.appendChild(centerPivot);

    function buildRing(list, rIn, rOut, ringClass) {
      const n = list.length;
      const step = (aEnd - aStart) / n;
      const gapAngle = n > 1 ? 0.012 : 0;

      list.forEach((item, i) => {
        const rawA1 = aStart + i * step;
        const rawA2 = rawA1 + step;
        const a1 = (i === 0) ? rawA1 : rawA1 + gapAngle;
        const a2 = (i === n - 1) ? rawA2 : rawA2 - gapAngle;
        const midA = (rawA1 + rawA2) / 2;
        const midR = (rIn + rOut) / 2;

        const globalIdx = pieItems.length;
        pieItems.push({
          ...item,
          ring: ringClass === 'ring-outer' ? 'outer' : 'inner',
          rIn,
          rOut,
          a1: rawA1,
          a2: rawA2,
          midA,
          midR,
          idx: globalIdx
        });

        const x1 = cx + rIn * Math.cos(a1);
        const y1 = cy - rIn * Math.sin(a1);
        const x2 = cx + rOut * Math.cos(a1);
        const y2 = cy - rOut * Math.sin(a1);
        const x3 = cx + rOut * Math.cos(a2);
        const y3 = cy - rOut * Math.sin(a2);
        const x4 = cx + rIn * Math.cos(a2);
        const y4 = cy - rIn * Math.sin(a2);

        const pathD = `M ${x1} ${y1} L ${x2} ${y2} A ${rOut} ${rOut} 0 0 0 ${x3} ${y3} L ${x4} ${y4} A ${rIn} ${rIn} 0 0 1 ${x1} ${y1} Z`;

        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        group.setAttribute('class', 'pie-item-group' + (item.disabled ? ' is-disabled' : ''));
        group.setAttribute('data-idx', globalIdx);

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', pathD);
        path.setAttribute('class', `pie-sector ${ringClass}`);
        group.appendChild(path);

        const ix = cx + midR * Math.cos(midA);
        const iy = cy - midR * Math.sin(midA);

        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', ix);
        circle.setAttribute('cy', iy);
        circle.setAttribute('r', twoRings ? '18' : '21');
        circle.setAttribute('class', twoRings ? 'pie-icon-circle ring-two' : 'pie-icon-circle');
        group.appendChild(circle);

        // --- ВЫВОД ИКОНКИ (SVG ЛИБО ЭМОДЗИ) ---
        const iconWrap = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        iconWrap.setAttribute('class', 'pie-icon-wrapper');
        iconWrap.style.transformOrigin = `${ix}px ${iy}px`;

        const iconData = getIconSvgOrText(item.icon);
        if (iconData.type === 'svg') {
          const iconSize = twoRings ? 22 : 26;
          
          // 1. Обязательно гарантируем пространство имён SVG для XML-парсера
          let svgStr = iconData.content;
          if (!svgStr.includes('xmlns=')) {
            svgStr = svgStr.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
          }

          let svgEl = null;
          try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(svgStr, 'image/svg+xml');
            if (!doc.querySelector('parsererror') && doc.documentElement) {
              svgEl = document.importNode(doc.documentElement, true);
            }
          } catch (err) {}

          if (svgEl) {
            if (!svgEl.getAttribute('viewBox') && svgEl.getAttribute('width') && svgEl.getAttribute('height')) {
              const origW = parseFloat(svgEl.getAttribute('width')) || 24;
              const origH = parseFloat(svgEl.getAttribute('height')) || 24;
              svgEl.setAttribute('viewBox', `0 0 ${origW} ${origH}`);
            }
            svgEl.setAttribute('x', ix - iconSize / 2);
            svgEl.setAttribute('y', iy - iconSize / 2);
            svgEl.setAttribute('width', iconSize);
            svgEl.setAttribute('height', iconSize);
            svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
            svgEl.setAttribute('class', 'pie-icon-svg');
            iconWrap.appendChild(svgEl);
          } else {
            // Фолбэк на текст, если парсинг не удался
            const iconText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            iconText.setAttribute('x', ix);
            iconText.setAttribute('y', iy + (twoRings ? 0.5 : 1));
            iconText.setAttribute('class', 'pie-icon-text');
            iconText.textContent = item.icon;
            iconWrap.appendChild(iconText);
          }
        } else {
          const iconText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
          iconText.setAttribute('x', ix);
          iconText.setAttribute('y', iy + (twoRings ? 0.5 : 1));
          iconText.setAttribute('class', 'pie-icon-text');
          iconText.textContent = iconData.content;
          iconWrap.appendChild(iconText);
        }

        group.appendChild(iconWrap);
        svg.appendChild(group);
      });
    }

    buildRing(innerList, r1_in, r1_out, 'ring-inner');
    if (twoRings) {
      buildRing(outerList, r2_in, r2_out, 'ring-outer');
    }

    // Сброс подсказки вверху экрана
    const tip = $('quick-pie-tip');
    if (tip) {
      tip.classList.remove('has-selection');
      const tipIcon = $('quick-pie-tip-icon');
      if (tipIcon) {
        const defIcon = getIconSvgOrText('⚡');
        if (defIcon.type === 'svg') tipIcon.innerHTML = defIcon.content;
        else tipIcon.textContent = '⚡';
      }
      $('quick-pie-tip-title').textContent = 'Быстрое меню';
      $('quick-pie-tip-sub').textContent = 'Проведите к кнопке и отпустите';
    }

    overlay.hidden = false;
    isPieOpen = true;
    document.body.classList.add('wm-pie-active');

    startPieDetailTimer('center', null);
  }

  function updatePiePointer(x, y, centerPt) {
    if (!isPieOpen || !pieItems.length) return;

    const dx = x - centerPt.x;
    const dy = centerPt.y - y;
    const r = Math.hypot(dx, dy);

    let foundIdx = -1;

    // Зона порога от центральной кнопки (28px)
    if (r >= 28) {
      let angle = Math.atan2(dy, dx);

      // Расширение допуска слева: палец вдоль левого края экрана (dx <= 0, dy > 0)
      if (angle < 0 && angle > -Math.PI / 3) {
        angle = 0.001;
      }
      // Расширение допуска слева: палец ушел за пределы экрана влево
      else if (angle > Math.PI * 0.65 && angle < Math.PI) {
        angle = Math.PI * 0.65;
      }

      // Проверяем попадание во весь сектор от низа (0) до левого края
      if (angle >= 0 && angle <= Math.PI) {
        const count = pieItems.length;
        const twoRings = count > 5;

        const PIE_OUTER_BUFFER = 95; // Та самая «зелёная зона»: запас ~65px за пределами кнопок

        for (let i = 0; i < pieItems.length; i++) {
          const item = pieItems[i];
          const isOuter = !twoRings || item.ring === 'outer';

          // Внешняя дуга активна на самой кнопке и в пределах запаса (зелёной зоны).
          // Если палец уведён дальше (r > item.rOut + PIE_OUTER_BUFFER) — выбор сбрасывается.
          const rMatch = isOuter
            ? (r >= item.rIn - 10 && r <= item.rOut + PIE_OUTER_BUFFER)
            : (r >= item.rIn - 10 && r < item.rOut + 10);

          if (rMatch && angle >= item.a1 - 0.001 && angle <= item.a2 + 0.001) {
            foundIdx = i;
            break;
          }
        }
      }
    }

    if (foundIdx === activePieIndex) return;

    activePieIndex = foundIdx;

    document.querySelectorAll('.pie-item-group').forEach(g => {
      const idx = parseInt(g.getAttribute('data-idx'), 10);
      const isAct = idx === activePieIndex;
      g.classList.toggle('is-active', isAct);
      const sector = g.querySelector('.pie-sector');
      if (sector) sector.classList.toggle('is-active', isAct);
    });

    const tipIcon = $('quick-pie-tip-icon');
    const tipTitle = $('quick-pie-tip-title');
    const tipSub = $('quick-pie-tip-sub');
    const tip = $('quick-pie-tip');

    if (activePieIndex >= 0) {
      const activeItem = pieItems[activePieIndex];
      if (tipIcon) {
        const iconData = getIconSvgOrText(activeItem.icon);
        if (iconData.type === 'svg') {
          tipIcon.innerHTML = iconData.content;
        } else {
          tipIcon.textContent = iconData.content;
        }
      }
      if (tipTitle) tipTitle.textContent = activeItem.title;
      if (tipSub) tipSub.textContent = activeItem.disabled ? 'Недоступно: слой Wikimapia отключён' : activeItem.sub;
      if (tip) tip.classList.add('has-selection');

      startPieDetailTimer('item', activeItem);

      if (navigator.vibrate) {
        try { navigator.vibrate(16); } catch (e) {}
      }
    } else {
      if (tipIcon) {
        const defIcon = getIconSvgOrText('⚡');
        if (defIcon.type === 'svg') tipIcon.innerHTML = defIcon.content;
        else tipIcon.textContent = '⚡';
      }
      if (tipTitle) tipTitle.textContent = 'Отмена';
      if (tipSub) tipSub.textContent = 'Отпустите здесь для отмены';
      if (tip) tip.classList.remove('has-selection');

      startPieDetailTimer('center', null);
    }
  }

  function finishPieSelection() {
    if (!isPieOpen) return;
    const chosenIndex = activePieIndex;
    const chosenItem = chosenIndex >= 0 ? pieItems[chosenIndex] : null;

    closeQuickPie();

    if (chosenItem && typeof chosenItem.action === 'function') {
      if (chosenItem.disabled) {
        showToast('⚠️ Слой Wikimapia отключён в настройках');
        return;
      }
      if (navigator.vibrate) {
        try { navigator.vibrate(28); } catch (err) {}
      }
      chosenItem.action();
    }
  }

  function initQuickMenu() {
    const overlay = $('quick-menu-overlay');
    const box = $('quick-menu-box');
    const closeBtn = $('quick-menu-close');
    const fabBtn = $('btn-quick-menu');
    const crosshair = $('crosshair');
    const lockBtn = $('quick-menu-btn-lock');
    const settingsBtn = $('quick-menu-btn-settings');
    const settingsBar = $('quick-menu-settings-bar');

    if (overlay) {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          e.preventDefault();
          e.stopPropagation();
          closeQuickMenu();
        }
      });
    }

    if (box) {
      box.addEventListener('click', (e) => {
        if (!e.target.closest('#quick-menu-close')) {
          e.stopPropagation();
        }
      });
    }

    // Переключение замка фиксации / редактирования
    if (lockBtn) {
      lockBtn.onclick = (e) => {
        e.stopPropagation();
        quickMenuConfig.locked = !quickMenuConfig.locked;
        saveQuickMenuConfig();
        renderQuickMenuItems();
        showToast(quickMenuConfig.locked ? '🔒 Кнопки зафиксированы' : '🔓 Режим правки: можно удалять (✕) и перетаскивать');
      };
    }

    // Выпадающая панель настроек размера
    if (settingsBtn) {
      settingsBtn.onclick = (e) => {
        e.stopPropagation();
        isQmSettingsOpen = !isQmSettingsOpen;
        if (settingsBar) settingsBar.hidden = !isQmSettingsOpen;
        if (isQmSettingsOpen) {
          syncQuickMenuSettingsBarUI();
        } else {
          const sb = $('qm-preset-save-box');
          if (sb) sb.hidden = true;
          $('quick-menu-btn-save-preset')?.classList.remove('active');
        }
      };
    }

    // Пресеты кнопок быстрого меню и сохранение пользовательских наборов
    const presetSel = $('quick-menu-preset-select');
    const savePresetBtn = $('quick-menu-btn-save-preset');
    const delPresetBtn = $('quick-menu-btn-del-preset');
    const saveBox = $('qm-preset-save-box');
    const nameInput = $('qm-preset-name-input');
    const saveConfirmBtn = $('qm-preset-save-confirm');
    const saveCancelBtn = $('qm-preset-save-cancel');

    if (presetSel) {
      presetSel.onchange = (e) => {
        const val = e.target.value;
        if (val) applyQmPreset(val);
      };
    }

    const closePresetSaveBox = () => {
      if (saveBox) saveBox.hidden = true;
      if (savePresetBtn) savePresetBtn.classList.remove('active');
      if (nameInput) nameInput.value = '';
    };

    const submitNewPreset = () => {
      if (!nameInput) return;
      const name = nameInput.value.trim();
      if (!name) {
        showToast('⚠️ Введите название пресета');
        nameInput.focus();
        return;
      }
      const curActive = getActiveQmOrder();
      if (!curActive.length) {
        showToast('⚠️ Добавьте хотя бы одну кнопку перед сохранением');
        return;
      }
      const list = loadQmUserPresets();
      const newPreset = {
        id: 'qm_user_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
        name,
        buttons: curActive
      };
      list.push(newPreset);
      saveQmUserPresets(list);
      lastSelectedQmPresetId = newPreset.id;
      closePresetSaveBox();
      syncQuickMenuPresetUI();
      showToast(`💾 Пресет «${name}» сохранён (${curActive.length} кнопок)`);
    };

    if (savePresetBtn) {
      savePresetBtn.onclick = (e) => {
        e.stopPropagation();
        if (!saveBox) return;
        const willOpen = saveBox.hidden;
        saveBox.hidden = !willOpen;
        savePresetBtn.classList.toggle('active', willOpen);
        if (willOpen && nameInput) {
          nameInput.value = '';
          setTimeout(() => nameInput.focus(), 40);
        }
      };
    }

    if (saveConfirmBtn) saveConfirmBtn.onclick = (e) => { e.stopPropagation(); submitNewPreset(); };
    if (saveCancelBtn) saveCancelBtn.onclick = (e) => { e.stopPropagation(); closePresetSaveBox(); };
    if (nameInput) {
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          submitNewPreset();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closePresetSaveBox();
        }
      });
    }

    if (delPresetBtn) {
      delPresetBtn.onclick = (e) => {
        e.stopPropagation();
        const curId = presetSel ? presetSel.value : '';
        if (!curId) return;
        const list = loadQmUserPresets();
        const target = list.find(p => p.id === curId);
        if (!target) return;
        if (!confirm(`Удалить пресет «${target.name}»?`)) return;
        const next = list.filter(p => p.id !== curId);
        saveQmUserPresets(next);
        lastSelectedQmPresetId = '';
        syncQuickMenuPresetUI();
        showToast(`🗑️ Пресет «${target.name}» удалён`);
      };
    }

    // Выбор размера кнопок: Мелкий / Обычный / Крупный
    document.querySelectorAll('#quick-menu-size-segmented .qm-size-btn').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('#quick-menu-size-segmented .qm-size-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        quickMenuConfig.tileSize = btn.dataset.size;
        saveQuickMenuConfig();
        renderQuickMenuItems();
      };
    });

    // Сброс порядка кнопок
    const resetOrderBtn = $('quick-menu-btn-reset-order');
    if (resetOrderBtn) {
      resetOrderBtn.onclick = () => {
        quickMenuConfig.order = [...DEFAULT_QUICK_MENU_ORDER];
        quickMenuConfig.items = { ...DEFAULT_QUICK_MENU.items };
        lastSelectedQmPresetId = 'standard';
        saveQuickMenuConfig();
        renderQuickMenuItems();
        syncQuickMenuPresetUI();
        showToast('Порядок и кнопки сброшены по умолчанию');
      };
    }

    // Окно добавления скрытых кнопок
    $('qm-add-modal-close')?.addEventListener('click', () => $('modal-quick-menu-add')?.classList.remove('open'));
    $('qm-add-modal-cancel')?.addEventListener('click', () => $('modal-quick-menu-add')?.classList.remove('open'));
    $('modal-quick-menu-add')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-quick-menu-add') $('modal-quick-menu-add').classList.remove('open');
    });

    if (closeBtn) {
      const handleClose = (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeQuickMenu();
      };
      closeBtn.onclick = handleClose;
      closeBtn.addEventListener('touchend', handleClose, { passive: false });
    }

    if (fabBtn) {
      let pieHoldTimer = null;
      let pieStarted = false;
      let centerPt = { x: 0, y: 0 };
      let suppressClickUntil = 0;

      const getBtnCenter = () => {
        const r = fabBtn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      };

      fabBtn.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        pieStarted = false;
        centerPt = getBtnCenter();
        clearTimeout(pieHoldTimer);

        pieHoldTimer = setTimeout(() => {
          pieStarted = true;
          suppressClickUntil = Date.now() + 600;
          if (navigator.vibrate) {
            try { navigator.vibrate(35); } catch (err) {}
          }
          openQuickPie(centerPt);
        }, 220); // 220 мс удержания для запуска
      }, { passive: true });

      let rafPending = false;
      window.addEventListener('touchmove', (e) => {
        if (!pieStarted || !isPieOpen) return;
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          const t = e.touches[0];
          if (t) updatePiePointer(t.clientX, t.clientY, centerPt);
          rafPending = false;
        });
      }, { passive: true });
      const onTouchEnd = () => {
        clearTimeout(pieHoldTimer);
        if (pieStarted) {
          pieStarted = false;
          suppressClickUntil = Date.now() + 600;
          finishPieSelection();
        }
      };

      window.addEventListener('touchend', onTouchEnd, { passive: true });
      window.addEventListener('touchcancel', onTouchEnd, { passive: true });

      // Поддержка мыши для ПК (зажал ЛКМ на кнопке -> перевёл курсор -> отпустил)
      fabBtn.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        pieStarted = false;
        centerPt = getBtnCenter();
        clearTimeout(pieHoldTimer);

        pieHoldTimer = setTimeout(() => {
          pieStarted = true;
          suppressClickUntil = Date.now() + 600;
          openQuickPie(centerPt);
        }, 220);
      });

      window.addEventListener('mousemove', (e) => {
        if (!pieStarted || !isPieOpen) return;
        updatePiePointer(e.clientX, e.clientY, centerPt);
      });

      window.addEventListener('mouseup', (e) => {
        clearTimeout(pieHoldTimer);
        if (pieStarted) {
          pieStarted = false;
          suppressClickUntil = Date.now() + 600;
          finishPieSelection();
        }
      });

      fabBtn.onclick = (e) => {
        if (Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        openQuickMenu(null);
      };
    }

    if (crosshair) {
      crosshair.addEventListener('click', (e) => {
        if (!quickMenuConfig.enabled || !quickMenuConfig.triggers.crosshair) return;
        e.stopPropagation();
        openQuickMenu(null);
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if ($('modal-quick-menu-add')?.classList.contains('open')) {
          $('modal-quick-menu-add').classList.remove('open');
          return;
        }
        if (overlay && (!overlay.hidden || overlay.classList.contains('open'))) {
          closeQuickMenu();
        }
      }
    });



    // Обработка правого клика (ПК) и долгого тапа (смартфон) на карте
    const mapContainer = WM.map ? WM.map.getContainer() : document.getElementById('map');
    if (mapContainer) {
      const QM_IGNORE_SELECTOR =
        'button, a, input, select, textarea, .leaflet-control, .modal-overlay, .sheet, .lightbox, ' +
        '.wm-custom-marker-icon, .wm-foreign-div-icon, .wm-foreign-pin-anchor, .wm-foreign-badge, ' +
        '.wm-ruler-vertex-icon, .wm-ruler-midpoint-icon, .wm-qm-marker, .quick-measure-hud, .measure-hud, ' +
        '.mc-hud, .wm-mc-handle-icon, .wm-mc-center-pin, .wm-mc-radius-handle, .wm-mc-center-lbl, ' +
        '.wm-poly-hud, .wm-poly-vertex-icon, .wm-poly-midpoint-icon, .wm-poly-label-pill, ' +
        '.wm-gc-pin-anchor, .wm-gc-bubble, .wm-gc-div-icon';

      mapContainer.addEventListener('contextmenu', (e) => {
        if (e.target.closest(QM_IGNORE_SELECTOR)) {
          return;
        }
        if (WM.skyViewFactor && WM.skyViewFactor.isProbeArmed && WM.skyViewFactor.isProbeArmed()) {
          e.preventDefault();
          const ll = WM.map.mouseEventToLatLng(e);
          if (WM.skyViewFactor.analyzeTarget) WM.skyViewFactor.analyzeTarget(ll);
          return;
        }
        if (WM.audibility && WM.audibility.isProbeArmed && WM.audibility.isProbeArmed()) {
          e.preventDefault();
          const ll = WM.map.mouseEventToLatLng(e);
          if (WM.audibility.analyzeTarget) WM.audibility.analyzeTarget(ll);
          return;
        }
        if (WM.viewshed && WM.viewshed.isProbeArmed && WM.viewshed.isProbeArmed()) {
          e.preventDefault();
          const ll = WM.map.mouseEventToLatLng(e);
          if (WM.viewshed.analyzeTarget) WM.viewshed.analyzeTarget(ll);
          return;
        }

        // Если контекстное меню включено и выбран правый клик — открываем его (вместо быстрого меню)
        if (contextMenuConfig.enabled && contextMenuConfig.triggers.rightClick) {
          e.preventDefault();
          e.stopPropagation();
          openContextMenu({ x: e.clientX, y: e.clientY });
          return;
        }

        if (WM.audibility && WM.audibility.isActive && WM.audibility.isActive() &&
            !(WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive())) {
          e.preventDefault();
          const ll = WM.map.mouseEventToLatLng(e);
          if (WM.audibility.analyzeTarget) WM.audibility.analyzeTarget(ll);
          return;
        }
        if (WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()) {
          e.preventDefault();
          const ll = WM.map.mouseEventToLatLng(e);
          if (WM.viewshed.analyzeTarget) WM.viewshed.analyzeTarget(ll);
          return;
        }
        if (!quickMenuConfig.enabled || !quickMenuConfig.triggers.longpress) return;
        e.preventDefault();
        openQuickMenu({ x: e.clientX, y: e.clientY });
      });

      let touchStartPos = null;
      let longPressTimer = null;
      let longPressMoved = false;

      // Состояние для жеста «касание двумя пальцами»
      let twoFingerState = null;

      // Состояние для жеста «двойной тап одним пальцем»
      let lastSingleTapTime = 0;
      let lastSingleTapPt = null;
      let touchWasMulti = false;

      mapContainer.addEventListener('touchstart', (e) => {
        if (e.target.closest(QM_IGNORE_SELECTOR)) {
          twoFingerState = null;
          if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
          return;
        }

        // Одновременное нажатие двумя пальцами
        if (e.touches.length === 2) {
          touchWasMulti = true;
          if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
          if (contextMenuConfig.enabled && contextMenuConfig.triggers.twoFingerTap) {
            const t0 = e.touches[0], t1 = e.touches[1];
            twoFingerState = {
              startTime: Date.now(),
              p0: { x: t0.clientX, y: t0.clientY },
              p1: { x: t1.clientX, y: t1.clientY },
              eligible: true
            };
          } else {
            twoFingerState = null;
          }
          return;
        }

        if (e.touches.length > 2) {
          twoFingerState = null;
          touchWasMulti = true;
          if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
          return;
        }

        // Одиночное касание
        touchWasMulti = false;
        twoFingerState = null;
        const t = e.touches[0];
        touchStartPos = { x: t.clientX, y: t.clientY };
        longPressMoved = false;
        if (longPressTimer) clearTimeout(longPressTimer);

        const canCmLong = contextMenuConfig.enabled && contextMenuConfig.triggers.longPress;
        const canQmLong = quickMenuConfig.enabled && quickMenuConfig.triggers.longpress;
        if (!canCmLong && !canQmLong) return;

        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          if (canCmLong) {
            if (navigator.vibrate) navigator.vibrate(35);
            openContextMenu({ x: touchStartPos.x, y: touchStartPos.y });
            return;
          }
          if (WM.skyViewFactor && WM.skyViewFactor.isProbeArmed && WM.skyViewFactor.isProbeArmed()) {
            if (navigator.vibrate) navigator.vibrate(35);
            const ll = WM.map.containerPointToLatLng(L.point(touchStartPos.x, touchStartPos.y));
            if (WM.skyViewFactor.analyzeTarget) WM.skyViewFactor.analyzeTarget(ll);
            return;
          }
          if (WM.audibility && WM.audibility.isActive && WM.audibility.isActive() &&
              (WM.audibility.isProbeArmed?.() || !(WM.viewshed && WM.viewshed.isActive && WM.viewshed.isActive()))) {
            if (navigator.vibrate) navigator.vibrate(35);
            const ll = WM.map.containerPointToLatLng(L.point(touchStartPos.x, touchStartPos.y));
            if (WM.audibility.analyzeTarget) WM.audibility.analyzeTarget(ll);
            return;
          }
          if (navigator.vibrate) navigator.vibrate(35);
          openQuickMenu(window.innerWidth >= 768 ? { x: t.clientX, y: t.clientY } : null);
        }, 480);
      }, { passive: true });

      mapContainer.addEventListener('touchmove', (e) => {
        if (twoFingerState && e.touches.length === 2) {
          const t0 = e.touches[0], t1 = e.touches[1];
          const d0 = Math.hypot(t0.clientX - twoFingerState.p0.x, t0.clientY - twoFingerState.p0.y);
          const d1 = Math.hypot(t1.clientX - twoFingerState.p1.x, t1.clientY - twoFingerState.p1.y);
          if (d0 > 18 || d1 > 18) {
            twoFingerState.eligible = false;
          }
        }
        if (!touchStartPos) return;
        const t = e.touches[0];
        if (t && Math.hypot(t.clientX - touchStartPos.x, t.clientY - touchStartPos.y) > 10) {
          longPressMoved = true;
          if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        }
      }, { passive: true });

      mapContainer.addEventListener('touchend', (e) => {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }

        // Завершение жеста двумя пальцами
        if (twoFingerState) {
          if (e.touches.length === 0) {
            const st = twoFingerState;
            twoFingerState = null;
            if (st.eligible && (Date.now() - st.startTime) < 380) {
              const midX = (st.p0.x + st.p1.x) / 2;
              const midY = (st.p0.y + st.p1.y) / 2;
              if (navigator.vibrate) navigator.vibrate(25);
              openContextMenu({ x: midX, y: midY });
            }
          }
          return;
        }

        // Жест двойного тапа одним пальцем
        if (!touchWasMulti && e.touches.length === 0 && !longPressMoved && touchStartPos &&
            contextMenuConfig.enabled && contextMenuConfig.triggers.doubleTap &&
            !e.target.closest(QM_IGNORE_SELECTOR)) {
          const now = Date.now();
          const pt = touchStartPos;
          if (lastSingleTapPt && (now - lastSingleTapTime) < 320 &&
              Math.hypot(pt.x - lastSingleTapPt.x, pt.y - lastSingleTapPt.y) < 32) {
            lastSingleTapTime = 0;
            lastSingleTapPt = null;
            if (navigator.vibrate) navigator.vibrate(25);
            openContextMenu({ x: pt.x, y: pt.y });
            return;
          }
          lastSingleTapTime = now;
          lastSingleTapPt = pt;
        }
      }, { passive: true });

      mapContainer.addEventListener('touchcancel', () => {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        twoFingerState = null;
        touchStartPos = null;
      }, { passive: true });
    } // <-- закрывает if (mapContainer)

    updateQuickMenuTriggersUI();
  }

  // =========================================================================
  // ПРОВЕРКА ДОСТУПНОСТИ И ВЫБОР БАЗОВЫХ КАРТ
  // =========================================================================
  const mapCheckResults = new Map(); // id -> { status: 'ok'|'err'|'warn', text: string }

  // Расчет URL тайла для проверки в обход Leaflet
  function computeSampleTileUrl(m) {
  const { testPoint, testUrl, isTms, subdomains, id, isYandex, projection } = m;
  const { lat, lng, z } = testPoint;
  const n = Math.pow(2, z);
  const x = Math.floor((lng + 180) / 360 * n);
  
  let y;
  // Яндекс использует эллиптический Меркатор (EPSG:3395)
  if (isYandex || projection === 'yandex' || (id && id.toLowerCase().includes('yandex'))) {
    const rLat = lat * Math.PI / 180;
    const a = 6378137.0;
    const b = 6356752.3142;
    const e = Math.sqrt(1 - (b * b) / (a * a));
    const sinPhi = Math.sin(rLat);
    const ts = Math.tan(Math.PI / 4 - rLat / 2) / Math.pow((1 - e * sinPhi) / (1 + e * sinPhi), e / 2);
    const mercY = -a * Math.log(Math.max(ts, 1e-10));
    const worldSize = 40075016.68557849;
    y = Math.floor((1 - (mercY + worldSize / 2) / worldSize) * n);
  } else {
    // Стандартный сферический Меркатор EPSG:3857
    const latRad = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180;
    y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  }

  const yTms = n - 1 - y;

  let q = '';
  for (let i = z; i > 0; i--) {
    let digit = 0;
    const mask = 1 << (i - 1);
    if ((x & mask) !== 0) digit += 1;
    if ((y & mask) !== 0) digit += 2;
    q += digit;
  }

  let s = 'a';
  if (Array.isArray(subdomains) && subdomains.length) {
    s = subdomains[Math.abs(x + y) % subdomains.length];
  }

  return testUrl
    .replace('{z}', z)
    .replace('{x}', x)
    .replace('{y}', y)
    .replace('{-y}', yTms)
    .replace('{s}', s)
    .replace('{q}', q);
}
  // Одиночная проверка загрузки через объект Image (обход CORS)
  function testTileImage(url, timeoutMs = 5500) {
    return new Promise((resolve) => {
      const img = new Image();
      let timer = null;
      let done = false;

      const finish = (status, latency = 0, message = '') => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        img.src = '';
        resolve({ status, latency, message });
      };

      const startTime = performance.now();
      timer = setTimeout(() => {
        finish('warn', Math.round(performance.now() - startTime), 'Таймаут (>5.5 с)');
      }, timeoutMs);

      img.onload = () => {
        const latency = Math.round(performance.now() - startTime);
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          finish('ok', latency, `${latency} мс`);
        } else {
          finish('err', latency, 'Пустой ответ');
        }
      };

      img.onerror = () => {
        const latency = Math.round(performance.now() - startTime);
        finish('err', latency, 'Ошибка сети / 404');
      };

      const isYandex = url.includes('yandex');
      const finalUrl = isYandex ? url : (url + (url.includes('?') ? '&' : '?') + '_wmchk=' + Date.now());
      img.src = finalUrl;
    });
  }

  // Адекватная проверка с 1 повторной попыткой при сбое
  async function testMapAvailabilityReliable(mapDef) {
    if (mapDef && mapDef._isOfflineArchive) {
      return { status: 'ok', latency: 0, message: 'Офлайн-архив' };
    }
    if (!mapDef || !mapDef.testUrl || !mapDef.testPoint) {
      return { status: 'warn', latency: 0, message: 'Без URL-теста' };
    }
    const tileUrl = computeSampleTileUrl(mapDef);
    let res = await testTileImage(tileUrl, 5500);

    // Если первая попытка упала, повторяем через 400 мс
    if (res.status !== 'ok') {
      await new Promise(r => setTimeout(r, 400));
      const retryRes = await testTileImage(tileUrl, 5500);
      if (retryRes.status === 'ok') {
        res = retryRes;
      }
    }
    return res;
  }

  function updateMapBadgeUI(id, status, text) {
    const badge = $(`map-status-${id}`);
    if (!badge) return;
    badge.className = `map-status-badge map-status-${status}`;
    if (status === 'checking') {
      badge.textContent = '⏳ Проверка…';
    } else if (status === 'ok') {
      badge.textContent = `🟢 Доступна (${text})`;
    } else if (status === 'warn') {
      badge.textContent = `🟡 ${text}`;
    } else if (status === 'err') {
      badge.textContent = `🔴 Недоступна (${text})`;
    } else {
      badge.className = 'map-status-badge map-status-idle';
      badge.textContent = '';
    }
  }

  // Запуск проверки всех карт
  async function runAllMapsAvailabilityCheck() {
    const btn = $('btn-check-maps-status');
    const summary = $('map-check-summary');
    if (!btn || !WM.baseMapsCatalog) return;

    btn.classList.add('loading');
    btn.textContent = '⏳ Проверка карт…';
    if (summary) {
      summary.hidden = false;
      summary.textContent = 'Подключение к серверам карт…';
    }

    WM.baseMapsCatalog.forEach(m => {
      updateMapBadgeUI(m.id, 'checking');
    });

    const catalog = WM.baseMapsCatalog;
    let done = 0, okCount = 0, failCount = 0;
    const concurrency = 4;
    let index = 0;

    async function worker() {
      while (index < catalog.length) {
        const m = catalog[index++];
        const res = await testMapAvailabilityReliable(m);
        done++;
        if (res.status === 'ok') okCount++;
        else failCount++;

        mapCheckResults.set(m.id, res);
        updateMapBadgeUI(m.id, res.status, res.message);

        if (summary) {
          summary.innerHTML = `<span>Проверено: <b>${done}/${catalog.length}</b></span><span>🟢 ${okCount} · 🔴 ${failCount}</span>`;
        }
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(concurrency, catalog.length); i++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    btn.classList.remove('loading');
    btn.textContent = '🔄 Проверить повторно';
    if (summary) {
      summary.innerHTML = `<span>Готово! Доступно: <b>${okCount} из ${catalog.length}</b></span><span>${failCount > 0 ? '⚠️ Есть недоступные' : '✅ Все работают'}</span>`;
    }
    showToast(`Проверка завершена: доступно ${okCount} из ${catalog.length} карт`);
  }

  function updateQuickSwapTargetBtn() {
    const titleEl = $('quick-swap-target-title');
    if (!titleEl) return;

    const targetMap = localStorage.getItem('wm_quick_swap_target') || 'Спутник (Esri)';

    if (targetMap.startsWith('kml:')) {
      const kmlId = targetMap.slice(4);
      const kml = WM.imageOverlay && WM.imageOverlay.getOverlay ? WM.imageOverlay.getOverlay(kmlId) : null;
      titleEl.textContent = kml ? `📜 ${kml.name}` : '📜 KML карта';
    } else if (targetMap.startsWith('layer:')) {
      const info = WM.getQuickSwapLayerInfo ? WM.getQuickSwapLayerInfo(targetMap) : null;
      titleEl.textContent = info ? `${info.icon} ${info.name}` : `🧩 ${targetMap.slice(6)}`;
    } else if (targetMap === 'Без карты-подложки') {
      titleEl.textContent = '⬜ Без карты-подложки';
    } else {
      const isSat = targetMap.includes('Спутник');
      const icon = isSat ? '🛰️' : '🗺️';
      titleEl.textContent = `${icon} ${targetMap}`;
    }
  }
  WM.ui = WM.ui || {};
  WM.ui.updateQuickSwapTargetBtn = updateQuickSwapTargetBtn;

  function syncLayersVisSettingsUI() {
    if (!WM.getLayersPanelVis) return;
    const vis = WM.getLayersPanelVis();

    // 1. Синхронизируем галочки самих спойлеров в списке
    document.querySelectorAll('#layers-panel-vis-list input[data-layer-vis-key]').forEach(chk => {
      chk.checked = vis[chk.dataset.layerVisKey] !== false;
    });

    // 2. Визуально приглушаем отдельные карты в списке подложек, если скрыт их родительский спойлер
    // (сами галочки карт не снимаем, чтобы не потерять выбор пользователя при возврате спойлера)
    document.querySelectorAll('.map-toggle-item[data-map-cat]').forEach(row => {
      const isHidden = vis[row.dataset.mapCat] === false;
      row.style.opacity = isHidden ? '0.45' : '';
      row.style.pointerEvents = isHidden ? 'none' : '';
      row.title = isHidden ? 'Родительский спойлер скрыт в разделе «Спойлеры и разделы в меню слоёв»' : '';
    });

    // 3. Синхронизируем остальные чекбоксы в окне настроек, которые зависят от скрытых спойлеров
    if (vis.wikimapia === false && $('toggle-disable-wikimapia')) {
      $('toggle-disable-wikimapia').checked = true;
    }
    if (vis.canopy === false && $('toggle-inat-layer-enable')) {
      $('toggle-inat-layer-enable').checked = false;
    }
    if (vis.relief === false) {
      if ($('toggle-dem-hillshade')) $('toggle-dem-hillshade').checked = false;
      if ($('toggle-dem-contours')) $('toggle-dem-contours').checked = false;
    }

    // 4. Синхронизируем спойлер «Кадастровая карта (НСПД)» (#spoiler-cadastre-settings)
    const isCadastreOn = vis.cadastre === true;
    if ($('toggle-cadastre-enabled')) {
      $('toggle-cadastre-enabled').checked = isCadastreOn;
    }
    if ($('wrap-cadastre-map-btn')) {
      $('wrap-cadastre-map-btn').hidden = !isCadastreOn;
    }
    if ($('toggle-cadastre-map-btn') && WM.cadastre && WM.cadastre.getSettings) {
      $('toggle-cadastre-map-btn').checked = !!WM.cadastre.getSettings().showMapControl;
    }
  }
  WM.ui.syncLayersVisSettingsUI = syncLayersVisSettingsUI;


  // Отрисовка списков карт в настройках
  function renderBaseMapsSettingsUI() {
    const modernListEl = $('modern-maps-list');
    const histListEl = $('historical-maps-list');
    const histCountEl = $('historical-maps-count');
    if (!modernListEl || !histListEl || !WM.baseMapsCatalog) return;

    const chkGroupLayers = $('toggle-group-layers');
    if (chkGroupLayers) {
      chkGroupLayers.checked = localStorage.getItem('wm_group_layers') !== 'false';
      chkGroupLayers.onchange = (e) => {
        localStorage.setItem('wm_group_layers', e.target.checked ? 'true' : 'false');
        if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();
      };
    }
    const layersVisContainer = $('layers-panel-vis-list');
    if (layersVisContainer && WM.getLayersPanelVis && WM.setLayersPanelVis) {
      layersVisContainer.innerHTML = '';
      const curVis = WM.getLayersPanelVis();

      const BASE_SPOILERS_META = [
        { key: 'satellite', title: '🛰️ Спойлер «Снимки спутника»', sub: 'Esri, Clarity, Google, Bing, Яндекс спутники' },
        { key: 'scheme', title: '🗺️ Спойлер «Схемы»', sub: 'Яндекс, Народная карта, Google, OSM, Esri' },
        { key: 'topo', title: '⛰️ Спойлер «Топографические»', sub: 'CyclOSM, OpenTopoMap, Thunderforest Outdoors' },
        { key: 'rare', title: '🧭 Спойлер «Редкие (ГГЦ, РККА, Арбалет)»', sub: 'ГГЦ, Арбалет МО, Генштаб, РККА, ВТК 3 версты' },
        { key: 'historical', title: '📜 Спойлер «Старинные»', sub: 'Карта Московской губ. 1860 и карты Менде' },
        { key: 'user', title: '🌐 Спойлер «Свои карты (URL)»', sub: 'Карты, добавленные по ссылке на 1 тайл' }
      ];

      const OVERLAY_SPOILERS_META = [
        { key: 'osm', title: '🛤️ Кнопка слоя OSM (над спутниками)', sub: 'Векторные дороги, горы и заповедники + кнопка «Легенда»' },
        { key: 'wikimapia', title: '🌐 Спойлер «Wikimapia»', sub: 'Контуры, полигоны Wikimapia и тайники Geocaching.su' },
        { key: 'relief', title: '🏔️ Спойлер «Рельеф»', sub: '3D-отмывка, зоны видимости/слышимости, горизонтали, Esri/SRTM' },
        { key: 'canopy', title: '🌲 Спойлер «Природа и лес»', sub: '2D-лес, высота крон, лесной покров Meta и iNaturalist' },
        { key: 'analysis', title: '🏞️ Спойлер «Слои наложения и анализа»', sub: 'Крутые склоны, места под палатку, ветер, свет, паводки' },
        { key: 'custom', title: '🗺️ Спойлер «Пользовательские (KML/Слои)»', sub: 'Загруженные вручную карты и KML-наложения' },
        { key: 'plugins', title: '🧩 Спойлер «Слои плагинов»', sub: 'Слои, добавленные пользовательскими ИИ-модулями' },
        { key: 'cadastre', title: '🏛️ Спойлер «Кадастр (НСПД)»', sub: 'Земельные участки, здания, ЗОУИТ и поиск по КН (по умолчанию выкл)' },
      ];

      const renderSpoilerGroup = (headerText, list) => {
        layersVisContainer.append(
          el('div', {
            style: 'font-size: 11.5px; font-weight: 700; color: var(--text-muted); margin: 4px 0 2px;',
            text: headerText
          })
        );
        list.forEach(sec => {
          const row = el('label', { class: 'toggle-item' },
            el('div', {},
              el('span', { style: 'font-weight: 600; display: block;', text: sec.title }),
              el('small', { class: 'hint-text', text: sec.sub })
            ),
            el('input', {
              type: 'checkbox',
              'data-layer-vis-key': sec.key,
              checked: curVis[sec.key] !== false,
              onchange: (e) => {
                WM.setLayersPanelVis({ [sec.key]: e.target.checked });
              }
            }),
            el('span', { class: 'toggle-switch' })
          );
          layersVisContainer.append(row);
        });
      };

      renderSpoilerGroup('🗺️ Спойлеры базовых карт:', BASE_SPOILERS_META);
      layersVisContainer.append(el('hr', { class: 'style-divider', style: 'margin: 6px 0;' }));
      renderSpoilerGroup('🧩 Спойлеры наложений и слой OSM:', OVERLAY_SPOILERS_META);
    }

    const chkQuickSwap = $('toggle-quick-swap-enabled');
    const wrapQuickSwap = $('quick-swap-select-wrap');
    const selectQuickSwap = $('quick-swap-map-select');
    const selectQuickSwapPos = $('quick-swap-pos-select'); // <-- Добавлено

    const isQuickSwapOn = localStorage.getItem('wm_quick_swap_enabled') !== 'false';
    const currentTargetMap = localStorage.getItem('wm_quick_swap_target') || 'Спутник (Esri)';
    const currentSwapPos = localStorage.getItem('wm_quick_swap_pos') || 'top-right'; // <-- Добавлено

    const btnChooseMap = $('btn-quick-swap-choose-map');
    if (btnChooseMap) {
      btnChooseMap.onclick = () => {
        if (window.openQuickSwapTargetModal) {
          window.openQuickSwapTargetModal();
        }
      };
      updateQuickSwapTargetBtn();
    }

    if (selectQuickSwapPos) {
      selectQuickSwapPos.value = currentSwapPos; // <-- Добавлено
    }

    if (chkQuickSwap) {
      chkQuickSwap.checked = isQuickSwapOn;
      if (wrapQuickSwap) wrapQuickSwap.hidden = !isQuickSwapOn;

      chkQuickSwap.onchange = (e) => {
        if (wrapQuickSwap) wrapQuickSwap.hidden = !e.target.checked;
      };
    }

    if (selectQuickSwap) {
      selectQuickSwap.innerHTML = '';
      WM.baseMapsCatalog.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.name;
        opt.textContent = `${m.category === 'historical' ? '📜 ' : '🗺️ '}${m.name}`;
        if (m.name === currentTargetMap) opt.selected = true;
        selectQuickSwap.appendChild(opt);
      });
    }

    modernListEl.innerHTML = '';
    histListEl.innerHTML = '';

    let disabledList = [];
    try {
      const stored = localStorage.getItem('wm_disabled_base_maps');
      if (stored !== null) {
        disabledList = JSON.parse(stored) || [];
      } else if (WM.getDefaultDisabledBaseMaps) {
        disabledList = WM.getDefaultDisabledBaseMaps();
      }
      if (!Array.isArray(disabledList)) disabledList = [];
    } catch (e) { 
      disabledList = WM.getDefaultDisabledBaseMaps ? WM.getDefaultDisabledBaseMaps() : []; 
    }
    const histMaps = WM.baseMapsCatalog.filter(m => m.category === 'historical');
    if (histCountEl) histCountEl.textContent = histMaps.length;

    WM.baseMapsCatalog.forEach(m => {
      const isHist = m.group === 'historical' || m.group === 'rare' || m.category === 'historical' || m.category === 'rare';
      const isChecked = !disabledList.includes(m.name);
      const targetContainer = isHist ? histListEl : modernListEl;

      const itemLabel = el('label', {
        class: 'toggle-item map-toggle-item',
        'data-map-cat': m.group || m.category   // <--- ДОБАВИТЬ ЭТУ СТРОКУ
      },
        el('div', { class: 'map-item-meta' },
          el('span', { class: 'map-item-title', text: (m.category === 'user' ? '🌐 ' : '') + m.name }),
          el('span', { id: `map-status-${m.id}`, class: 'map-status-badge map-status-idle' })
        ),
        el('input', {
          type: 'checkbox',
          class: 'map-checkbox-input',
          'data-map-name': m.name,
          checked: isChecked,
          onchange: (e) => {
            // Защита от полного отключения всех карт
            const allChecked = document.querySelectorAll('.map-checkbox-input:checked');
            if (allChecked.length === 0) {
              e.target.checked = true;
              showToast('Должна быть включена хотя бы одна карта!');
            }
          }
        }),
        el('span', { class: 'toggle-switch' })
      );

      targetContainer.append(itemLabel);

      // Восстанавливаем ранее сохраненный бейдж проверки
      if (mapCheckResults.has(m.id)) {
        const cached = mapCheckResults.get(m.id);
        updateMapBadgeUI(m.id, cached.status, cached.message);
      }
    });

    const btnCheck = $('btn-check-maps-status');
    if (btnCheck) btnCheck.onclick = runAllMapsAvailabilityCheck;

    const btnSelectAll = $('btn-maps-select-all');
    if (btnSelectAll) {
      btnSelectAll.onclick = () => {
        document.querySelectorAll('.map-checkbox-input').forEach(chk => { chk.checked = true; });
      };
    }

    const btnDeselectAll = $('btn-maps-deselect-all');
    if (btnDeselectAll) {
      btnDeselectAll.onclick = () => {
        const curActiveName = localStorage.getItem('wm_base_layer') || 'Схема (Яндекс)';
        let keptOne = false;
        document.querySelectorAll('.map-checkbox-input').forEach(chk => {
          if (chk.dataset.mapName === curActiveName || (!keptOne && chk.dataset.mapName.includes('Яндекс'))) {
            chk.checked = true;
            keptOne = true;
          } else {
            chk.checked = false;
          }
        });
        showToast('Оставлена только активная карта');
      };
    }

    const cntEl = $('custom-tile-maps-count');
    if (cntEl && WM.customTileMaps && WM.customTileMaps.count) {
      cntEl.textContent = WM.customTileMaps.count();
    }
    const btnCtmAdd = $('btn-settings-add-custom-tile');
    if (btnCtmAdd && !btnCtmAdd._ctmWired) {
      btnCtmAdd._ctmWired = true;
      btnCtmAdd.onclick = () => WM.customTileMaps && WM.customTileMaps.openEditor(null);
    }
    const btnCtmList = $('btn-settings-list-custom-tiles');
    if (btnCtmList && !btnCtmList._ctmWired) {
      btnCtmList._ctmWired = true;
      btnCtmList.onclick = () => WM.customTileMaps && WM.customTileMaps.openManager();
    }

    syncLayersVisSettingsUI();
  }
  WM.ui.renderBaseMapsSettingsUI = renderBaseMapsSettingsUI;
  const UI_VIS_DEFAULT = {
    status: true,
    limit: true,
    pill: true,
    zoom: true,
    layers: true,
    search: true,
    mode: true,
    measure: true,
    quickmeasure: false,
    polygons: false,
    marker: false,
    precache: false,
    location: true,
    trackrecord: false,
    gpsdist: false,
    motion: false,
    manualpdr: false,
    rays: true,
    wakelock: true,
    theme: true,
    compasscone: true,
    compassneedle: true,
    infomenu: true,
    rangering: false,
    motiontail: true,
    motionvector: false,
    hideuibtn: false,
    layersdup: false,   // дубль кнопки слоёв слева внизу
    searchbl: false,    // поиск слева внизу
    infobtn: false      // кнопка инфо-панели слева внизу
  };
  let uiVis = { ...UI_VIS_DEFAULT };

  const VIS_KEYS = Object.keys(UI_VIS_DEFAULT);

  const DEFAULT_INFO_ITEMS = {
    time: true,
    userCoords: true,
    centerCoords: true,
    gps: true,
    sun: true,
    moon: true,
    weather: true,
    extra: true,
    rays: false
  };

  let infoHudConfig = { ...DEFAULT_INFO_ITEMS };
  try {
    const savedIH = JSON.parse(WM.api.store.get('wm_info_hud_items') || '{}');
    infoHudConfig = { ...DEFAULT_INFO_ITEMS, ...savedIH };
  } catch (e) {}


  let infoRaysLayer = null;
  let sunRayPoly = null;
  let moonRayPoly = null;
  let infoAstroDayOffset = 0; // от -3 до +7 дней
  let isSkyMiniOpen = false;
  let skyMiniCache = null;
  let lastSkyMiniMoveRender = 0;

  const hudSpoilersState = {
    sun: true,
    moon: true,
    weather: false,
    weatherHourly: false,
    extra: false
  };
  // Коды погоды WMO (World Meteorological Organization)
  const WMO_WEATHER_MAP = {
    0: { text: 'Ясно', icon: '☀️' },
    1: { text: 'Преимущ. ясно', icon: '🌤️' },
    2: { text: 'Переменная обл.', icon: '⛅' },
    3: { text: 'Пасмурно', icon: '☁️' },
    45: { text: 'Туман', icon: '🌫️' },
    48: { text: 'Туман/иней', icon: '🌫️' },
    51: { text: 'Слабая морось', icon: '🌦️' },
    53: { text: 'Морось', icon: '🌦️' },
    55: { text: 'Сильная морось', icon: '🌧️' },
    61: { text: 'Небольшой дождь', icon: '🌦️' },
    63: { text: 'Умеренный дождь', icon: '🌧️' },
    65: { text: 'Сильный дождь', icon: '🌧️' },
    71: { text: 'Небольшой снег', icon: '🌨️' },
    73: { text: 'Снегопад', icon: '🌨️' },
    75: { text: 'Сильный снегопад', icon: '❄️' },
    77: { text: 'Снежные зерна', icon: '❄️' },
    80: { text: 'Кратковрем. дождь', icon: '🌦️' },
    81: { text: 'Ливень', icon: '🌧️' },
    82: { text: 'Сильный ливень', icon: '⛈️' },
    85: { text: 'Снегопад', icon: '🌨️' },
    86: { text: 'Сильный снегопад', icon: '❄️' },
    95: { text: 'Гроза', icon: '⛈️' },
    96: { text: 'Гроза с градом', icon: '⛈️' },
    99: { text: 'Сильная гроза с градом', icon: '⛈️' }
  };

  // =========================================================================
  // МАРШРУТЫ И ФОЛЛБЕКИ ЗАГРУЗКИ ПОГОДЫ (ОБХОД БЛОКИРОВОК)
  // =========================================================================
  // =========================================================================
  // МАРШРУТЫ И ФОЛЛБЕКИ ЗАГРУЗКИ ПОГОДЫ (OPEN-METEO + WTTR.IN)
  // =========================================================================
  
  // Конвертер кода погоды WWO (wttr.in) в стандартный код WMO (Open-Meteo)
  // =========================================================================
  // МАРШРУТЫ И ФОЛЛБЕКИ ЗАГРУЗКИ ПОГОДЫ (OPEN-METEO + WTTR.IN + МНОГОУРОВНЕВЫЙ ПРОКСИ)
  // =========================================================================

  function wwoToWmoCode(wwoCode) {
    const code = parseInt(wwoCode, 10);
    switch (code) {
      case 113: return 0;  // Ясно
      case 116: return 2;  // Переменная облачность
      case 119:
      case 122: return 3;  // Пасмурно
      case 143:
      case 248:
      case 260: return 45; // Туман
      case 176:
      case 263:
      case 266:
      case 293:
      case 296: return 61; // Небольшой дождь
      case 302:
      case 308: return 65; // Сильный дождь
      case 179:
      case 227:
      case 230:
      case 323:
      case 326: return 71; // Небольшой снег
      case 332:
      case 338: return 75; // Снегопад
      case 200:
      case 386:
      case 389: return 95; // Гроза
      default: return 1;
    }
  }

  // Адаптер: преобразует формат wttr.in (?format=j1) в структуру Open-Meteo
  function parseWttrAsOpenMeteo(data) {
    if (!data || !Array.isArray(data.weather)) throw new Error('Некорректный wttr.in');
    const hourlyTimes = [];
    const hourlyTemps = [];
    const hourlyCodes = [];
    const hourlyPrecip = [];
    const dailyTimes = [];
    const dailyPrecip = [];
    const dailyCodes = [];

    const pad = n => String(n).padStart(2, '0');

    data.weather.forEach(day => {
      dailyTimes.push(day.date);
      const dayPrecip = (day.hourly || []).reduce((acc, h) => acc + (parseFloat(h.precipMM) || 0), 0);
      dailyPrecip.push(dayPrecip);
      dailyCodes.push(day.hourly && day.hourly[4] ? wwoToWmoCode(day.hourly[4].weatherCode) : 0);

      (day.hourly || []).forEach(h => {
        const hour = Math.floor(parseInt(h.time, 10) / 100);
        hourlyTimes.push(`${day.date}T${pad(hour)}:00`);
        hourlyTemps.push(parseFloat(h.tempC != null ? h.tempC : h.temp_C));
        hourlyCodes.push(wwoToWmoCode(h.weatherCode));
        hourlyPrecip.push(parseFloat(h.precipMM) || 0);
      });
    });

    return {
      hourly: {
        time: hourlyTimes,
        temperature_2m: hourlyTemps,
        precipitation: hourlyPrecip,
        weather_code: hourlyCodes
      },
      daily: {
        time: dailyTimes,
        precipitation_sum: dailyPrecip,
        weather_code: dailyCodes
      }
    };
  }

  // Безопасный запрос с таймаутом и распаковкой прокси-обёрток
  async function fetchWeatherEndpoint(url, timeoutMs = 3800, extSignal = null) {
    const ctl = new AbortController();
    const onExtAbort = () => ctl.abort();
    if (extSignal) {
      if (extSignal.aborted) throw new DOMException('Aborted', 'AbortError');
      extSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch (e) {
        throw new Error('Ответ не в формате JSON');
      }
      if (json && typeof json.contents === 'string') {
        json = JSON.parse(json.contents);
      }
      return json;
    } finally {
      clearTimeout(timer);
      if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
    }
  }

  let weatherCacheData = null;
  WM.weather = {
    getCache() {
      return weatherCacheData;
    },
    getCacheKey() {
      return weatherCacheKey;
    },
    // Получение данных погоды (из кэша или запрос с зеркалами)
    async getWeatherData(lat, lng, signal = null) {
      const key = `${lat.toFixed(1)}_${lng.toFixed(1)}`;
      const now = Date.now();
      
      if (weatherCacheKey === key && weatherCacheData && (now - weatherCacheTimestamp < WEATHER_CACHE_TTL)) {
        return weatherCacheData;
      }

      // Расширенный запрос: осадки, температура воздуха, температура и влажность почвы (0-7 см)
      const openMeteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,snow_depth,snowfall,relative_humidity_2m,dew_point_2m,apparent_temperature,pressure_msl,surface_pressure,visibility,uv_index,soil_temperature_0cm,soil_temperature_6cm,soil_moisture_0_to_1cm,soil_moisture_1_to_3cm&daily=weather_code,precipitation_sum&past_days=5&forecast_days=7&timezone=auto&wind_speed_unit=ms`;

      let data = null;
      try {
        data = await fetchWeatherEndpoint(openMeteoUrl, 4000, signal);
      } catch (errDirect) {
        if (signal && signal.aborted) throw errDirect;
        data = await Promise.any([
          fetchWeatherEndpoint('https://allorigins.hexlet.app/raw?url=' + encodeURIComponent(openMeteoUrl), 4000, signal),
          fetchWeatherEndpoint('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(openMeteoUrl), 4000, signal)
        ]);
      }


      if (data && data.hourly && Array.isArray(data.hourly.time)) {
        weatherCacheData = data;
        weatherCacheKey = key;
        weatherCacheTimestamp = Date.now();
        try { localStorage.setItem('wm_weather_last_cache', JSON.stringify({ key, data, time: weatherCacheTimestamp })); } catch (e) {}
        if (data.timezone) {
          updateTimezoneForCoords(lat, lng, data.timezone, data.utc_offset_seconds || 0);
        }
        return data;
      }
      throw new Error('Не удалось получить метеоданные');
    }
  };
  let weatherCacheKey = '';
  let isWeatherLoading = false;
  let lastWeatherFailTime = 0;

  // Восстановление последнего прогноза из локальной памяти при старте
  try {
    const savedWeather = localStorage.getItem('wm_weather_last_cache');
    if (savedWeather) {
      const parsed = JSON.parse(savedWeather);
      if (parsed && parsed.data && parsed.key) {
        weatherCacheData = parsed.data;
        weatherCacheKey = parsed.key;
      }
    }
  } catch (e) {}

  let weatherCacheTimestamp = 0;
  let weatherFailCount = 0;
  const WEATHER_CACHE_TTL = 30 * 60 * 1000; // 30 минут

 async function loadWeatherIfNeeded(lat, lng) {
    if (!infoHudConfig.weather && infoHudConfig.extra === false) return;

    // Шаг toFixed(1) (~11 км) вместо toFixed(2) (~1.1 км)
    const key = `${lat.toFixed(1)}_${lng.toFixed(1)}`;
    const now = Date.now();

    const hasFullWeather = !!(
      weatherCacheData &&
      weatherCacheData.hourly &&
      Array.isArray(weatherCacheData.hourly.cloud_cover) &&
      Array.isArray(weatherCacheData.hourly.snow_depth) &&
      Array.isArray(weatherCacheData.hourly.wind_speed_10m) &&
      weatherCacheData.daily
    );

    // Если координаты те же, есть все доп. поля и кэш моложе 30 минут — повторный запрос НЕ делаем
    if (weatherCacheKey === key && hasFullWeather && (now - weatherCacheTimestamp < WEATHER_CACHE_TTL)) {
      return;
    }

    if (isWeatherLoading) return;

    // Экспоненциальный бэкофф при ошибках сети (6с -> 12с -> 24с -> до 2 минут)
    const backoffDelay = Math.min(120000, 6000 * Math.pow(2, weatherFailCount));
    if (now - lastWeatherFailTime < backoffDelay) return;

    isWeatherLoading = true;
    const openMeteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,snow_depth,snowfall,relative_humidity_2m,dew_point_2m,apparent_temperature,pressure_msl,surface_pressure,visibility,uv_index,soil_temperature_0cm,soil_temperature_6cm,soil_moisture_0_to_1cm,soil_moisture_1_to_3cm&daily=weather_code,precipitation_sum&past_days=5&forecast_days=7&timezone=auto&wind_speed_unit=ms`;
    try {
      let data = null;
      try {
        data = await fetchWeatherEndpoint(openMeteoUrl, 1800);
      } catch (errDirect) {
        // Запускаем гонку только 2 самых стабильных зеркал вместо 5 одновременно
        data = await Promise.any([
          fetchWeatherEndpoint('https://allorigins.hexlet.app/raw?url=' + encodeURIComponent(openMeteoUrl), 3800),
          fetchWeatherEndpoint('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(openMeteoUrl), 3800)
        ]);
      }

      if (data && data.hourly && Array.isArray(data.hourly.time)) {
        weatherCacheData = data;
        weatherCacheKey = key;
        weatherCacheTimestamp = Date.now();
        weatherFailCount = 0;
        lastWeatherFailTime = 0;
        try { localStorage.setItem('wm_weather_last_cache', JSON.stringify({ key, data, time: weatherCacheTimestamp })); } catch (e) {}
        if (data.timezone) {
          updateTimezoneForCoords(lat, lng, data.timezone, data.utc_offset_seconds || 0);
        }
      } else {
        throw new Error('Пустой ответ погоды');
      }
    } catch (err) {
      weatherFailCount++;
      lastWeatherFailTime = Date.now();
    } finally {
      isWeatherLoading = false;
      updateInfoHudUI();
    }
  }

  function getWeatherForDate(targetDate) {
    if (!weatherCacheData || !weatherCacheData.hourly) return null;

    const pad = n => String(n).padStart(2, '0');
    const dateStr = `${targetDate.getFullYear()}-${pad(targetDate.getMonth() + 1)}-${pad(targetDate.getDate())}`;

    const times = weatherCacheData.hourly.time;
    const temps = weatherCacheData.hourly.temperature_2m;
    const codes = weatherCacheData.hourly.weather_code;
    const precips = weatherCacheData.hourly.precipitation || [];

    function getHourData(hour) {
      const targetTime = `${dateStr}T${pad(hour)}:00`;
      const idx = times.indexOf(targetTime);
      if (idx === -1) return null;
      const t = temps[idx];
      const code = codes[idx];
      const wInfo = WMO_WEATHER_MAP[code] || { text: 'Ясно', icon: '🌤️' };
      return {
        temp: t != null ? (t > 0 ? `+${Math.round(t)}` : `${Math.round(t)}`) + '°' : '--',
        icon: wInfo.icon,
        text: wInfo.text
      };
    }

    const morning = getHourData(9);
    const day = getHourData(15);
    const evening = getHourData(21);
    const night = getHourData(3);

    // Сбор почасового прогноза на все 24 часа выбранного дня
    const hourlyList = [];
    for (let h = 0; h < 24; h++) {
      const targetTime = `${dateStr}T${pad(h)}:00`;
      const idx = times.indexOf(targetTime);
      if (idx !== -1) {
        const t = temps[idx];
        const code = codes[idx];
        const p = precips[idx] != null ? precips[idx] : 0;
        const wInfo = WMO_WEATHER_MAP[code] || { text: 'Ясно', icon: '🌤️' };
        hourlyList.push({
          hour: h,
          timeStr: `${pad(h)}:00`,
          temp: t != null ? (t > 0 ? `+${Math.round(t)}` : `${Math.round(t)}`) + '°' : '--',
          precip: p > 0 ? (p < 0.1 ? '0.1' : p.toFixed(1)) : null,
          icon: wInfo.icon,
          text: wInfo.text
        });
      }
    }

    // Осадки и общее описание за день из блока daily
    let precipSum = 0;
    let dayCode = 0;
    if (weatherCacheData.daily && weatherCacheData.daily.time) {
      const dIdx = weatherCacheData.daily.time.indexOf(dateStr);
      if (dIdx !== -1) {
        precipSum = weatherCacheData.daily.precipitation_sum[dIdx] || 0;
        dayCode = weatherCacheData.daily.weather_code[dIdx] || 0;
      }
    }

    const mainWeather = WMO_WEATHER_MAP[dayCode] || (day ? WMO_WEATHER_MAP[codes[times.indexOf(`${dateStr}T15:00`)]] : null) || { text: 'Без осадков', icon: '🌤️' };

    return {
      morning,
      day,
      evening,
      night,
      hourlyList,
      precipSum,
      weatherDesc: mainWeather.text,
      weatherIcon: mainWeather.icon
    };
  }
function getExtraWeatherForDate(targetDate, isToday, refLat, refLng) {
    if (!weatherCacheData || !weatherCacheData.hourly || !Array.isArray(weatherCacheData.hourly.time)) {
      return null;
    }
    const h = weatherCacheData.hourly;
    const times = h.time;
    const pad = n => String(n).padStart(2, '0');

    // Совмещаем час с часовым поясом точки на карте (Open-Meteo при timezone=auto)
    const omOffsetSec = typeof weatherCacheData.utc_offset_seconds === 'number'
      ? weatherCacheData.utc_offset_seconds
      : getMapTzOffsetMinutes(targetDate, refLat, refLng) * 60;
    const shifted = new Date(targetDate.getTime() + omOffsetSec * 1000);
    const dateStr = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
    const targetHour = isToday ? shifted.getUTCHours() : 15;

    let idx = times.indexOf(`${dateStr}T${pad(targetHour)}:00`);
    if (idx === -1) {
      const localDateStr = `${targetDate.getFullYear()}-${pad(targetDate.getMonth() + 1)}-${pad(targetDate.getDate())}`;
      idx = times.indexOf(`${localDateStr}T${pad(isToday ? targetDate.getHours() : 15)}:00`);
    }
    if (idx === -1) return null;

    // Если данные пришли из старого кэша до обновления полей
    if (!Array.isArray(h.cloud_cover) && !Array.isArray(h.wind_speed_10m)) {
      return null;
    }

    const getVal = arr => (Array.isArray(arr) && arr[idx] != null ? arr[idx] : null);

    const pressureArr = Array.isArray(h.pressure_msl) ? h.pressure_msl : h.surface_pressure;
    const pressureHpa = getVal(pressureArr);
    const prevPressureHpa = (idx >= 3 && Array.isArray(pressureArr) && pressureArr[idx - 3] != null)
      ? pressureArr[idx - 3]
      : null;

    return {
      hourLabel: `${pad(targetHour)}:00`,
      isToday,
      windSpd: getVal(h.wind_speed_10m),
      windGust: getVal(h.wind_gusts_10m),
      windDir: getVal(h.wind_direction_10m),
      cloudCover: getVal(h.cloud_cover),
      snowDepthM: getVal(h.snow_depth),
      snowfallCm: getVal(h.snowfall),
      humidity: getVal(h.relative_humidity_2m),
      dewPoint: getVal(h.dew_point_2m),
      apparentTemp: getVal(h.apparent_temperature),
      pressureHpa,
      prevPressureHpa,
      visibilityM: getVal(h.visibility),
      uvIndex: getVal(h.uv_index),
      soilTemp0: getVal(h.soil_temperature_0cm),
      soilMoist: getVal(h.soil_moisture_0_to_1cm),
      elevation: weatherCacheData.elevation != null ? weatherCacheData.elevation : null
    };
  }

  function getDestPoint(startLL, brngDeg, distM) {
    const R = 6371e3;
    const δ = distM / R;
    const θ = brngDeg * Math.PI / 180;
    const φ1 = startLL.lat * Math.PI / 180;
    const λ1 = startLL.lng * Math.PI / 180;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
    return L.latLng(φ2 * 180 / Math.PI, λ2 * 180 / Math.PI);
  }

  // Сверхбыстрое обновление линий азимута (60 FPS без пересоздания DOM)
  let lastRayOrigin = null;
  let lastRayCalcTime = 0;

  function updateRays(centerLL, force = false) {
    const showRays = !!(infoHudConfig.rays || isSkyMiniOpen);
    if (!WM.map || !showRays) {
      if (infoRaysLayer) infoRaysLayer.clearLayers();
      sunRayPoly = null;
      moonRayPoly = null;
      lastRayOrigin = null;
      lastRayCalcTime = 0;
      return;
    }

    const map = WM.map;
    const origin = centerLL || map.getCenter();
    const now = Date.now();

    const missingPolys = !sunRayPoly || !moonRayPoly;
    const centerMoved = !lastRayOrigin || lastRayOrigin.distanceTo(origin) > 0.5;
    const timeElapsed = (now - lastRayCalcTime) > 15000;

    if (!force && !missingPolys && !centerMoved && !timeElapsed) {
      return;
    }

    lastRayOrigin = L.latLng(origin.lat, origin.lng);
    lastRayCalcTime = now;

    if (!window.SunCalc) return;

    if (!infoRaysLayer) {
      infoRaysLayer = L.layerGroup().addTo(map);
    } else if (!map.hasLayer(infoRaysLayer)) {
      infoRaysLayer.addTo(map);
    }

    const astroDate = new Date(now);
    astroDate.setDate(astroDate.getDate() + infoAstroDayOffset);

    const sunPos = SunCalc.getPosition(astroDate, origin.lat, origin.lng);
    const moonPos = SunCalc.getMoonPosition(astroDate, origin.lat, origin.lng);

    const sunAzDeg = (((sunPos.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
    const moonAzDeg = (((moonPos.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;

    const bounds = map.getBounds();
    const rayLenMeters = Math.max(8000, origin.distanceTo(bounds.getNorthEast()) * 1.5);

    const sunEnd = getDestPoint(origin, sunAzDeg, rayLenMeters);
    const moonEnd = getDestPoint(origin, moonAzDeg, rayLenMeters);

    if (!sunRayPoly) {
      sunRayPoly = L.polyline([origin, sunEnd], {
        pane: 'wm-top-lines',
        color: '#f59e0b',
        weight: 2.5,
        dashArray: '5, 8',
        opacity: 0.9,
        interactive: false
      }).addTo(infoRaysLayer);
    } else {
      sunRayPoly.setLatLngs([origin, sunEnd]);
    }
    if (sunRayPoly.redraw) sunRayPoly.redraw();

    if (!moonRayPoly) {
      moonRayPoly = L.polyline([origin, moonEnd], {
        pane: 'wm-top-lines',
        color: '#38bdf8',
        weight: 2,
        dashArray: '3, 6',
        opacity: 0.85,
        interactive: false
      }).addTo(infoRaysLayer);
    } else {
      moonRayPoly.setLatLngs([origin, moonEnd]);
    }

    if (moonRayPoly.redraw) moonRayPoly.redraw();
  }

  // =========================================================================
  // СВЕТОВОЙ КРУГ (ПОЛЯРНЫЙ ГОРИЗОНТ СОЛНЦА И ЛУНЫ)
  // =========================================================================
  let skyCircleDayOffset = 0;
  let skyCircleMinute = null;
  let skyCircleBodyFilter = 'both'; // 'both' | 'sun' | 'moon'
  let skyCircleData = null;

  function isSkyCircleOpen() {
    const hud = $('sky-circle-hud');
    return !!(hud && !hud.hidden);
  }

  function getMapTzOffsetMinutes(refDate, lat, lng) {
    const tzName = (typeof lat === 'number' && typeof lng === 'number')
      ? getIanaTimezone(lat, lng)
      : null;

    if (tzName) {
      try {
        const fmt = new Intl.DateTimeFormat('en-US', {
          timeZone: tzName,
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
          hourCycle: 'h23'
        });
        const parts = Object.fromEntries(fmt.formatToParts(refDate).map(p => [p.type, p.value]));
        const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
        return Math.round((asUtc - refDate.getTime()) / 60000);
      } catch (e) {}
    }
    if (typeof lng === 'number' && isFinite(lng)) {
      return Math.round(lng / 15) * 60;
    }
    return -refDate.getTimezoneOffset();
  }

  function fmtMinToHHMM(min) {
    const mNorm = ((Math.round(min) % 1440) + 1440) % 1440;
    const h = Math.floor(mNorm / 60);
    const m = mNorm % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function computeDaySkyPath(baseUtcMidnightMs, offsetMin, lat, lng, isMoon) {
    const STEP = 5; // каждые 5 минут (289 точек)
    const pts = [];

    for (let min = 0; min <= 1440; min += STEP) {
      const d = new Date(baseUtcMidnightMs + (min - offsetMin) * 60000);
      const pos = isMoon
        ? SunCalc.getMoonPosition(d, lat, lng)
        : SunCalc.getPosition(d, lat, lng);
      const az = (((pos.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
      const alt = pos.altitude * 180 / Math.PI;
      pts.push({ min, az, alt, date: d });
    }

    // Разбиваем на видимые (alt >= 0) отрезки с точной интерполяцией пересечения горизонта
    const visibleSegs = [];
    let curSeg = null;

    function interpAz(a1, a2, t) {
      let diff = ((a2 - a1 + 540) % 360) - 180;
      return (a1 + diff * t + 360) % 360;
    }

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = i > 0 ? pts[i - 1] : null;

      if (prev && prev.alt < 0 && p.alt >= 0) {
        const t = (0 - prev.alt) / (p.alt - prev.alt);
        const crossMin = prev.min + (p.min - prev.min) * t;
        const crossAz = interpAz(prev.az, p.az, t);
        curSeg = [{ min: crossMin, az: crossAz, alt: 0, isRise: true }];
        curSeg.push(p);
      } else if (prev && prev.alt >= 0 && p.alt < 0) {
        const t = (0 - prev.alt) / (p.alt - prev.alt);
        const crossMin = prev.min + (p.min - prev.min) * t;
        const crossAz = interpAz(prev.az, p.az, t);
        if (curSeg) {
          curSeg.push({ min: crossMin, az: crossAz, alt: 0, isSet: true });
          visibleSegs.push(curSeg);
          curSeg = null;
        }
      } else if (p.alt >= 0) {
        if (!curSeg) curSeg = [];
        curSeg.push(p);
      }
    }
    if (curSeg && curSeg.length) {
      visibleSegs.push(curSeg);
    }

    let peak = null;
    let totalVisibleMin = 0;
    visibleSegs.forEach(seg => {
      totalVisibleMin += Math.max(0, seg[seg.length - 1].min - seg[0].min);
      seg.forEach(pt => {
        if (!peak || pt.alt > peak.alt) peak = pt;
      });
    });

    const firstRise = visibleSegs.flat().find(p => p.isRise) || null;
    const lastSet = [...visibleSegs.flat()].reverse().find(p => p.isSet) || null;

    return { pts, visibleSegs, peak, totalVisibleMin, firstRise, lastSet };
  }

  function buildSkyCircleData() {
    if (!window.SunCalc || !WM.map) return null;
    const center = WM.map.getCenter();
    const lat = center.lat;
    const lng = center.lng;

    const now = new Date();
    const offsetMin = getMapTzOffsetMinutes(now, lat, lng);
    const localNow = new Date(now.getTime() + offsetMin * 60000);
    const currentLocalMin = localNow.getUTCHours() * 60 + localNow.getUTCMinutes();

    const baseUtcMidnightMs = Date.UTC(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate() + skyCircleDayOffset,
      0, 0, 0
    );

    if (skyCircleMinute === null) {
      skyCircleMinute = currentLocalMin;
    }

    const sun = computeDaySkyPath(baseUtcMidnightMs, offsetMin, lat, lng, false);
    const moon = computeDaySkyPath(baseUtcMidnightMs, offsetMin, lat, lng, true);

    return {
      lat, lng, offsetMin, baseUtcMidnightMs,
      localDayDate: new Date(baseUtcMidnightMs),
      sun, moon
    };
  }

  function skyPolarToXY(cx, cy, R, azDeg, altDeg) {
    const clampedAlt = Math.max(0, Math.min(90, altDeg));
    const r = R * (1 - clampedAlt / 90);
    const rad = azDeg * Math.PI / 180;
    return {
      x: cx + r * Math.sin(rad),
      y: cy - r * Math.cos(rad)
    };
  }

  function renderSkyCircle() {
    if (!isSkyCircleOpen() || !window.SunCalc) return;
    if (!skyCircleData) skyCircleData = buildSkyCircleData();
    const d = skyCircleData;
    if (!d) return;

    const svg = $('sc-svg');
    if (!svg) return;

    const min = Math.max(0, Math.min(1439, Math.round(skyCircleMinute)));
    const curDate = new Date(d.baseUtcMidnightMs + (min - d.offsetMin) * 60000);

    // Заголовок даты и координат
    const coordsSub = $('sc-coords-sub');
    if (coordsSub) coordsSub.textContent = `${d.lat.toFixed(4)}°, ${d.lng.toFixed(4)}°`;

    const dayLbl = $('sc-day-label');
    if (dayLbl) {
      let tag = d.localDayDate.toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
      if (skyCircleDayOffset === 0) tag = `Сегодня, ${tag}`;
      else if (skyCircleDayOffset === 1) tag = `Завтра, ${tag}`;
      else if (skyCircleDayOffset === -1) tag = `Вчера, ${tag}`;
      dayLbl.textContent = tag;
    }
    if ($('sc-day-prev')) $('sc-day-prev').disabled = skyCircleDayOffset <= -3;
    if ($('sc-day-next')) $('sc-day-next').disabled = skyCircleDayOffset >= 7;

    const timeValEl = $('sc-time-val');
    if (timeValEl) timeValEl.textContent = fmtMinToHHMM(min);
    const sliderEl = $('sc-time-slider');
    if (sliderEl && parseInt(sliderEl.value, 10) !== min) sliderEl.value = min;

    // Кнопки быстрого перехода к восходу/полдню/закату
    if ($('sc-snap-rise')) $('sc-snap-rise').disabled = !d.sun.firstRise;
    if ($('sc-snap-noon')) $('sc-snap-noon').disabled = !d.sun.peak;
    if ($('sc-snap-set')) $('sc-snap-set').disabled = !d.sun.lastSet;

    const showSun = skyCircleBodyFilter === 'both' || skyCircleBodyFilter === 'sun';
    const showMoon = skyCircleBodyFilter === 'both' || skyCircleBodyFilter === 'moon';

    // Текущее положение Солнца и Луны на выбранную минуту
    const sunRaw = SunCalc.getPosition(curDate, d.lat, d.lng);
    const sunAz = (((sunRaw.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
    const sunAlt = sunRaw.altitude * 180 / Math.PI;

    const moonRaw = SunCalc.getMoonPosition(curDate, d.lat, d.lng);
    const moonAz = (((moonRaw.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
    const moonAlt = moonRaw.altitude * 180 / Math.PI;
    const moonIllum = SunCalc.getMoonIllumination(curDate);
    const moonPhase = getMoonPhaseInfo(moonIllum.phase);

    // Построение SVG
    const cx = 160, cy = 160, R = 116;
    let parts = [];

    parts.push(`
      <defs>
        <radialGradient id="sc-sky-bg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="currentColor" stop-opacity="0.02"/>
          <stop offset="100%" stop-color="currentColor" stop-opacity="0.09"/>
        </radialGradient>
      </defs>
    `);

    // Основа неба и кольца высот (0°, 30°, 60°)
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#sc-sky-bg)" stroke="var(--border)" stroke-width="1.5"/>`);
    [30, 60].forEach(alt => {
      const r = R * (1 - alt / 90);
      parts.push(`<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="none" stroke="var(--border)" stroke-width="1" stroke-dasharray="3,4"/>`);
      parts.push(`<text x="${cx + 3}" y="${(cy - r + 10).toFixed(1)}" font-size="9" fill="var(--text-muted)" opacity="0.8">${alt}°</text>`);
    });

    // Перекрестие зенита
    parts.push(`<line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="var(--border)" stroke-width="0.8" opacity="0.5"/>`);
    parts.push(`<line x1="${cx}" y1="${cy - R}" x2="${cx}" y2="${cy + R}" stroke="var(--border)" stroke-width="0.8" opacity="0.5"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="2.2" fill="var(--text-muted)" opacity="0.7"/>`);

    // Риски и стороны света
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = deg * Math.PI / 180;
      const isMajor = deg % 45 === 0;
      const r1 = R;
      const r2 = R + (isMajor ? 6 : 3);
      parts.push(`<line x1="${(cx + r1 * Math.sin(rad)).toFixed(1)}" y1="${(cy - r1 * Math.cos(rad)).toFixed(1)}" x2="${(cx + r2 * Math.sin(rad)).toFixed(1)}" y2="${(cy - r2 * Math.cos(rad)).toFixed(1)}" stroke="var(--text-muted)" stroke-width="${isMajor ? 1.4 : 0.8}" opacity="${isMajor ? 0.8 : 0.45}"/>`);
    }

    const CARDINALS = [
      { deg: 0, lbl: 'С', accent: true },
      { deg: 45, lbl: 'СВ' },
      { deg: 90, lbl: 'В' },
      { deg: 135, lbl: 'ЮВ' },
      { deg: 180, lbl: 'Ю' },
      { deg: 225, lbl: 'ЮЗ' },
      { deg: 270, lbl: 'З' },
      { deg: 315, lbl: 'СЗ' }
    ];
    CARDINALS.forEach(c => {
      const rad = c.deg * Math.PI / 180;
      const tx = cx + (R + 18) * Math.sin(rad);
      const ty = cy - (R + 18) * Math.cos(rad) + 3.5;
      parts.push(`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="${c.lbl.length === 1 ? 11.5 : 9.5}" font-weight="${c.lbl.length === 1 ? 800 : 700}" fill="${c.accent ? '#ef4444' : 'var(--text-main)'}">${c.lbl}</text>`);
    });

    // Функция отрисовки дуги светила (отрезок неба + внешний сектор на горизонте + часовые отметки)
    function drawBodyArc(pathData, color, rimRadius, isSun) {
      if (!pathData || !pathData.visibleSegs.length) return;

      pathData.visibleSegs.forEach(seg => {
        // 1. Внешний сектор по горизонту (показывает с какой стороны видно)
        if (seg.length >= 2) {
          const rimPts = seg.map(pt => {
            const rad = pt.az * Math.PI / 180;
            return `${(cx + rimRadius * Math.sin(rad)).toFixed(1)},${(cy - rimRadius * Math.cos(rad)).toFixed(1)}`;
          });
          parts.push(`<polyline points="${rimPts.join(' ')}" fill="none" stroke="${color}" stroke-width="${isSun ? 4.5 : 3.5}" stroke-linecap="round" opacity="0.55"/>`);
        }

        // 2. Сплошная дуга траектории по небу
        const skyPts = seg.map(pt => {
          const p = skyPolarToXY(cx, cy, R, pt.az, pt.alt);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        });
        parts.push(`<polyline points="${skyPts.join(' ')}" fill="none" stroke="${color}" stroke-width="${isSun ? 2.8 : 2.2}" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"/>`);

        // 3. Часовые отметки на видимой дуге (каждые 2 часа или 3 часа для компактности)
        const stepH = seg.length > 100 ? 3 : 2;
        seg.forEach(pt => {
          if (pt.isRise || pt.isSet) return;
          const mRound = Math.round(pt.min);
          if (mRound % (stepH * 60) === 0 && mRound > 0 && mRound < 1440) {
            const p = skyPolarToXY(cx, cy, R, pt.az, pt.alt);
            const hLabel = Math.floor(mRound / 60);
            parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.4" fill="${color}"/>`);
            // Подпись часа чуть смещена к центру
            const pIn = skyPolarToXY(cx, cy, Math.max(8, R - 11), pt.az, Math.min(88, pt.alt + 4));
            parts.push(`<text x="${pIn.x.toFixed(1)}" y="${(pIn.y + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${color}">${hLabel}</text>`);
          }
        });

        // 4. Точки восхода и заката на горизонте
        const first = seg[0];
        const last = seg[seg.length - 1];
        if (first.isRise) {
          const p = skyPolarToXY(cx, cy, R, first.az, 0);
          parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="${color}" stroke="var(--bg-primary)" stroke-width="1.2"/>`);
        }
        if (last.isSet) {
          const p = skyPolarToXY(cx, cy, R, last.az, 0);
          parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="var(--bg-primary)" stroke="${color}" stroke-width="1.6"/>`);
        }
      });

      // Пик (кульминация)
      if (pathData.peak && pathData.peak.alt > 0.5) {
        const pk = skyPolarToXY(cx, cy, R, pathData.peak.az, pathData.peak.alt);
        parts.push(`<circle cx="${pk.x.toFixed(1)}" cy="${pk.y.toFixed(1)}" r="2.8" fill="none" stroke="${color}" stroke-width="1.3"/>`);
      }
    }

    if (showMoon) drawBodyArc(d.moon, '#38bdf8', R + 6, false);
    if (showSun) drawBodyArc(d.sun, '#f59e0b', R + 1.5, true);

    // Направление телефона (если компас активен)
    const compassH = (WM.compass && WM.compass.getHeading) ? WM.compass.getHeading() : null;
    if (compassH !== null && !isNaN(compassH)) {
      const hRad = compassH * Math.PI / 180;
      const hx = cx + (R - 4) * Math.sin(hRad);
      const hy = cy - (R - 4) * Math.cos(hRad);
      parts.push(`<line x1="${cx}" y1="${cy}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="2,3" opacity="0.65"/>`);
      parts.push(`<circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="3" fill="var(--accent)" opacity="0.8"/>`);
    }

    // Текущие маркеры на выбранную минуту
    function drawActiveBody(az, alt, color, isSun) {
      const isUp = alt >= 0;
      const rimPt = skyPolarToXY(cx, cy, R, az, 0);
      const pt = isUp ? skyPolarToXY(cx, cy, R, az, alt) : rimPt;

      parts.push(`<line x1="${cx}" y1="${cy}" x2="${rimPt.x.toFixed(1)}" y2="${rimPt.y.toFixed(1)}" stroke="${color}" stroke-width="1.4" stroke-dasharray="4,4" opacity="${isUp ? 0.75 : 0.35}"/>`);

      if (isUp) {
        parts.push(`<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isSun ? 8 : 7}" fill="${color}" stroke="#fff" stroke-width="1.8"/>`);
        parts.push(`<text x="${pt.x.toFixed(1)}" y="${(pt.y - 10).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${color}">${Math.round(alt)}°</text>`);
      } else {
        parts.push(`<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="5.5" fill="var(--bg-primary)" stroke="${color}" stroke-width="1.8" stroke-dasharray="2,2" opacity="0.7"/>`);
      }
    }

    if (showMoon) drawActiveBody(moonAz, moonAlt, '#38bdf8', false);
    if (showSun) drawActiveBody(sunAz, sunAlt, '#f59e0b', true);

    svg.innerHTML = parts.join('');

    // Обновление текстовых карточек снизу
    const sunCard = $('sc-info-sun');
    if (sunCard) {
      sunCard.hidden = !showSun;
      if (showSun) {
        const altStr = sunAlt >= 0 ? `+${sunAlt.toFixed(1)}°` : `${sunAlt.toFixed(1)}° (за гор.)`;
        const winStr = d.sun.firstRise && d.sun.lastSet
          ? `${fmtMinToHHMM(d.sun.firstRise.min)}–${fmtMinToHHMM(d.sun.lastSet.min)}`
          : (d.sun.totalVisibleMin >= 1400 ? 'Весь день' : 'Не восходит');
        const durH = Math.floor(d.sun.totalVisibleMin / 60);
        const durM = Math.round(d.sun.totalVisibleMin % 60);
        const sectorStr = d.sun.firstRise && d.sun.lastSet
          ? `${degToCompass(d.sun.firstRise.az)} (${Math.round(d.sun.firstRise.az)}°) → ${degToCompass(d.sun.lastSet.az)} (${Math.round(d.sun.lastSet.az)}°)`
          : '—';
        const peakStr = d.sun.peak ? `+${d.sun.peak.alt.toFixed(0)}° в ${fmtMinToHHMM(d.sun.peak.min)}` : '—';

        sunCard.innerHTML = `
          <div class="sc-card-head"><span>☀️ Солнце</span><span>${Math.round(sunAz)}° ${degToCompass(sunAz)}</span></div>
          <div class="sc-card-line">Высота: <b>${altStr}</b></div>
          <div class="sc-card-line">Видно: <b>${winStr}</b>${d.sun.totalVisibleMin > 0 ? ` (${durH}ч ${durM}м)` : ''}</div>
          <div class="sc-card-line">Сектор: <b>${sectorStr}</b></div>
          <div class="sc-card-line">Пик: <b>${peakStr}</b></div>
        `;
      }
    }

    const moonCard = $('sc-info-moon');
    if (moonCard) {
      moonCard.hidden = !showMoon;
      if (showMoon) {
        const altStr = moonAlt >= 0 ? `+${moonAlt.toFixed(1)}°` : `${moonAlt.toFixed(1)}° (за гор.)`;
        const winStr = d.moon.visibleSegs.length
          ? d.moon.visibleSegs.map(s => `${fmtMinToHHMM(s[0].min)}–${fmtMinToHHMM(s[s.length - 1].min)}`).join(', ')
          : 'Не видна';
        const firstSeg = d.moon.visibleSegs[0];
        const lastSeg = d.moon.visibleSegs[d.moon.visibleSegs.length - 1];
        const sectorStr = (firstSeg && lastSeg)
          ? `${degToCompass(firstSeg[0].az)} (${Math.round(firstSeg[0].az)}°) → ${degToCompass(lastSeg[lastSeg.length - 1].az)} (${Math.round(lastSeg[lastSeg.length - 1].az)}°)`
          : '—';
        const peakStr = d.moon.peak ? `+${d.moon.peak.alt.toFixed(0)}° в ${fmtMinToHHMM(d.moon.peak.min)}` : '—';

        moonCard.innerHTML = `
          <div class="sc-card-head"><span>${moonPhase.icon} Луна (${Math.round(moonIllum.fraction * 100)}%)</span><span>${Math.round(moonAz)}° ${degToCompass(moonAz)}</span></div>
          <div class="sc-card-line">Высота: <b>${altStr}</b></div>
          <div class="sc-card-line">Видна: <b>${winStr}</b></div>
          <div class="sc-card-line">Сектор: <b>${sectorStr}</b></div>
          <div class="sc-card-line">Пик: <b>${peakStr}</b></div>
        `;
      }
    }
  }

  function initSkyCircleControls() {
    const hud = $('sky-circle-hud');
    if (!hud || hud._inited) return;
    hud._inited = true;

    $('sc-btn-close')?.addEventListener('click', () => closeSkyCircle(true));

    $('sc-btn-now')?.addEventListener('click', () => {
      skyCircleDayOffset = 0;
      skyCircleMinute = null;
      skyCircleData = buildSkyCircleData();
      renderSkyCircle();
    });

    $('sc-day-prev')?.addEventListener('click', () => {
      if (skyCircleDayOffset > -3) {
        skyCircleDayOffset--;
        skyCircleData = buildSkyCircleData();
        renderSkyCircle();
      }
    });

    $('sc-day-next')?.addEventListener('click', () => {
      if (skyCircleDayOffset < 7) {
        skyCircleDayOffset++;
        skyCircleData = buildSkyCircleData();
        renderSkyCircle();
      }
    });

    document.querySelectorAll('#sc-body-filter .sc-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#sc-body-filter .sc-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        skyCircleBodyFilter = btn.dataset.body || 'both';
        renderSkyCircle();
      });
    });

    const slider = $('sc-time-slider');
    if (slider) {
      slider.addEventListener('input', (e) => {
        skyCircleMinute = parseInt(e.target.value, 10);
        renderSkyCircle();
      });
    }

    $('sc-snap-rise')?.addEventListener('click', () => {
      if (skyCircleData?.sun?.firstRise) {
        skyCircleMinute = Math.round(skyCircleData.sun.firstRise.min);
        renderSkyCircle();
      }
    });
    $('sc-snap-noon')?.addEventListener('click', () => {
      if (skyCircleData?.sun?.peak) {
        skyCircleMinute = Math.round(skyCircleData.sun.peak.min);
        renderSkyCircle();
      }
    });
    $('sc-snap-set')?.addEventListener('click', () => {
      if (skyCircleData?.sun?.lastSet) {
        skyCircleMinute = Math.round(skyCircleData.sun.lastSet.min);
        renderSkyCircle();
      }
    });

    // Интерактивный клик/свайп прямо по траектории на световом круге
    const svg = $('sc-svg');
    if (svg) {
      let draggingDial = false;

      const pickNearestTimeFromPointer = (clientX, clientY) => {
        if (!skyCircleData) return;
        const rect = svg.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = ((clientX - rect.left) / rect.width) * 320;
        const py = ((clientY - rect.top) / rect.height) * 320;

        let bestMin = null;
        let bestDist = 32; // радиус захвата на SVG
        const candidates = [];
        if (skyCircleBodyFilter !== 'moon') candidates.push(...skyCircleData.sun.visibleSegs.flat());
        if (skyCircleBodyFilter !== 'sun') candidates.push(...skyCircleData.moon.visibleSegs.flat());

        for (const pt of candidates) {
          const xy = skyPolarToXY(160, 160, 116, pt.az, pt.alt);
          const dist = Math.hypot(xy.x - px, xy.y - py);
          if (dist < bestDist) {
            bestDist = dist;
            bestMin = Math.round(pt.min);
          }
        }
        if (bestMin !== null) {
          skyCircleMinute = Math.max(0, Math.min(1439, bestMin));
          renderSkyCircle();
        }
      };

      svg.addEventListener('pointerdown', (e) => {
        draggingDial = true;
        if (svg.setPointerCapture) try { svg.setPointerCapture(e.pointerId); } catch (err) {}
        pickNearestTimeFromPointer(e.clientX, e.clientY);
      });
      svg.addEventListener('pointermove', (e) => {
        if (draggingDial) pickNearestTimeFromPointer(e.clientX, e.clientY);
      });
      svg.addEventListener('pointerup', () => { draggingDial = false; });
      svg.addEventListener('pointercancel', () => { draggingDial = false; });
    }
  }

 function openSkyCircle() {
    if (isSkyMiniOpen) setSkyMiniOpen(false);
    initSkyCircleControls();
    const hud = $('sky-circle-hud');
    if (!hud) return;
    skyCircleDayOffset = 0;
    skyCircleMinute = null;
    skyCircleData = buildSkyCircleData();
    hud.hidden = false;
    renderSkyCircle();
    updateRaysBtnState();
    pushHistoryState('skyCircle');
  }

  function closeSkyCircle(syncHistory = true) {
    const hud = $('sky-circle-hud');
    if (hud) hud.hidden = true;
    updateRaysBtnState();
    if (syncHistory) clearHistoryState('skyCircle');
  }

 
  // ОБЛЕГЧЁННЫЙ СВЕТОВОЙ КРУГ НА ЭКРАНЕ (НАД ПРИЦЕЛОМ КАРТЫ)
  // =========================================================================
  function ensureSkyMiniOverlay() {
    if (!document.getElementById('wm-sky-mini-style')) {
      const st = document.createElement('style');
      st.id = 'wm-sky-mini-style';
      st.textContent = `
        .sky-mini-overlay {
          position: fixed;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%);
          width: min(76vw, 76vh, 330px);
          height: min(76vw, 76vh, 330px);
          pointer-events: none;
          z-index: 450;
          user-select: none;
          -webkit-user-select: none;
        }
        .sky-mini-overlay[hidden] {
          display: none !important;
        }
        .sky-mini-svg {
          width: 100%;
          height: 100%;
          overflow: visible;
          display: block;
        }
        .sky-mini-halo {
          paint-order: stroke fill;
          stroke: rgba(15, 23, 42, 0.88);
          stroke-width: 3px;
          stroke-linecap: round;
          stroke-linejoin: round;
        }
        [data-theme="night-vision"] .sky-mini-overlay {
          filter: sepia(1) hue-rotate(-50deg) saturate(3) brightness(0.75);
        }
      `;
      document.head.appendChild(st);
    }

    let wrap = $('sky-mini-overlay');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'sky-mini-overlay';
      wrap.className = 'sky-mini-overlay';
      wrap.hidden = true;
      wrap.innerHTML = '<svg id="sky-mini-svg" class="sky-mini-svg" viewBox="0 0 320 320"></svg>';
      document.body.appendChild(wrap);
    }
    return wrap;
  }

  function setSkyMiniOpen(open) {
    isSkyMiniOpen = !!open;
    const wrap = ensureSkyMiniOverlay();
    wrap.hidden = !isSkyMiniOpen;
    if (isSkyMiniOpen) {
      skyMiniCache = null;
      renderSkyMiniOverlay(null, true);
    }
    updateRays(null, true);
    updateRaysBtnState();
  }

  function renderSkyMiniOverlay(centerLL = null, force = false) {
    if (!isSkyMiniOpen || !window.SunCalc || !WM.map) return;

    ensureSkyMiniOverlay();
    const svg = $('sky-mini-svg');
    if (!svg) return;

    const c = centerLL || WM.map.getCenter();
    const lat = c.lat;
    const lng = c.lng;
    const now = new Date();
    const nowMs = now.getTime();
    const offsetMin = getMapTzOffsetMinutes(now, lat, lng);
    const localNow = new Date(nowMs + offsetMin * 60000);
    const dayKey = `${localNow.getUTCFullYear()}-${localNow.getUTCMonth()}-${localNow.getUTCDate()}`;

    const needRecompute = force ||
      !skyMiniCache ||
      skyMiniCache.dayKey !== dayKey ||
      Math.abs(skyMiniCache.lat - lat) > 0.05 ||
      Math.abs(skyMiniCache.lng - lng) > 0.05 ||
      (nowMs - skyMiniCache.timeMs > 60000);

    if (needRecompute) {
      const baseUtcMidnightMs = Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        localNow.getUTCDate(),
        0, 0, 0
      );
      skyMiniCache = {
        lat,
        lng,
        dayKey,
        timeMs: nowMs,
        sun: computeDaySkyPath(baseUtcMidnightMs, offsetMin, lat, lng, false),
        moon: computeDaySkyPath(baseUtcMidnightMs, offsetMin, lat, lng, true)
      };
    }

    const sunRaw = SunCalc.getPosition(now, lat, lng);
    const sunAz = (((sunRaw.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
    const sunAlt = sunRaw.altitude * 180 / Math.PI;

    const moonRaw = SunCalc.getMoonPosition(now, lat, lng);
    const moonAz = (((moonRaw.azimuth * 180 / Math.PI) + 180) % 360 + 360) % 360;
    const moonAlt = moonRaw.altitude * 180 / Math.PI;
    const moonIllum = SunCalc.getMoonIllumination(now);
    const moonPct = Math.round(moonIllum.fraction * 100);

    const cx = 160, cy = 160, R = 112;
    const parts = [];

    // 1. Тонкое кольцо горизонта + внутреннее кольцо высоты 45°
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="rgba(15,23,42,0.48)" stroke-width="2.6"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="rgba(255,255,255,0.68)" stroke-width="1.1"/>`);

    const r45 = R * 0.5;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r45}" fill="none" stroke="rgba(15,23,42,0.3)" stroke-width="2" stroke-dasharray="3,5"/>`);
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${r45}" fill="none" stroke="rgba(255,255,255,0.4)" stroke-width="0.9" stroke-dasharray="3,5"/>`);

    // 2. Риски и стороны света
    for (let deg = 0; deg < 360; deg += 45) {
      const rad = deg * Math.PI / 180;
      const isCard = deg % 90 === 0;
      const r1 = R - (isCard ? 4 : 2);
      const r2 = R + (isCard ? 4 : 2);
      parts.push(`<line x1="${(cx + r1 * Math.sin(rad)).toFixed(1)}" y1="${(cy - r1 * Math.cos(rad)).toFixed(1)}" x2="${(cx + r2 * Math.sin(rad)).toFixed(1)}" y2="${(cy - r2 * Math.cos(rad)).toFixed(1)}" stroke="rgba(255,255,255,0.8)" stroke-width="${isCard ? 1.6 : 1}" class="sky-mini-halo"/>`);
    }

    [
      { deg: 0, lbl: 'С', col: '#f87171' },
      { deg: 90, lbl: 'В', col: '#f8fafc' },
      { deg: 180, lbl: 'Ю', col: '#f8fafc' },
      { deg: 270, lbl: 'З', col: '#f8fafc' }
    ].forEach(cItem => {
      const rad = cItem.deg * Math.PI / 180;
      const tx = cx + (R + 13) * Math.sin(rad);
      const ty = cy - (R + 13) * Math.cos(rad) + 3.5;
      parts.push(`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${cItem.col}" class="sky-mini-halo">${cItem.lbl}</text>`);
    });

    // 3. Дуги траекторий по небу + время восхода/заката
    function drawMiniArc(pathData, color, isSun) {
      if (!pathData || !pathData.visibleSegs.length) return;
      pathData.visibleSegs.forEach(seg => {
        const skyPts = seg.map(pt => {
          const p = skyPolarToXY(cx, cy, R, pt.az, pt.alt);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        });
        parts.push(`<polyline points="${skyPts.join(' ')}" fill="none" stroke="rgba(15,23,42,0.58)" stroke-width="${isSun ? 4.2 : 3.4}" stroke-linecap="round" stroke-linejoin="round"/>`);
        parts.push(`<polyline points="${skyPts.join(' ')}" fill="none" stroke="${color}" stroke-width="${isSun ? 2.1 : 1.6}" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>`);

        const first = seg[0];
        const last = seg[seg.length - 1];
        if (first && first.isRise) {
          const p = skyPolarToXY(cx, cy, R, first.az, 0);
          const pLbl = skyPolarToXY(cx, cy, R - 13, first.az, 0);
          parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.8" fill="${color}" stroke="#0f172a" stroke-width="1"/>`);
          parts.push(`<text x="${pLbl.x.toFixed(1)}" y="${(pLbl.y + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${color}" class="sky-mini-halo">${fmtMinToHHMM(first.min)}</text>`);
        }
        if (last && last.isSet) {
          const p = skyPolarToXY(cx, cy, R, last.az, 0);
          const pLbl = skyPolarToXY(cx, cy, R - 13, last.az, 0);
          parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.8" fill="#0f172a" stroke="${color}" stroke-width="1.4"/>`);
          parts.push(`<text x="${pLbl.x.toFixed(1)}" y="${(pLbl.y + 3).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="${color}" class="sky-mini-halo">${fmtMinToHHMM(last.min)}</text>`);
        }
      });
    }

    drawMiniArc(skyMiniCache.moon, '#38bdf8', false);
    drawMiniArc(skyMiniCache.sun, '#fbbf24', true);

    // 4. Текущие положения Луны и Солнца
    function drawMiniMarker(az, alt, color, isSun) {
      const isUp = alt >= 0;
      const pt = isUp ? skyPolarToXY(cx, cy, R, az, alt) : skyPolarToXY(cx, cy, R, az, 0);
      if (isUp) {
        parts.push(`<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isSun ? 6 : 5}" fill="${color}" stroke="#0f172a" stroke-width="1.5"/>`);
        parts.push(`<text x="${pt.x.toFixed(1)}" y="${(pt.y - 9).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${color}" class="sky-mini-halo">+${Math.round(alt)}°</text>`);
      } else {
        parts.push(`<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4.2" fill="rgba(15,23,42,0.75)" stroke="${color}" stroke-width="1.5" stroke-dasharray="2,1.5"/>`);
      }
    }

    drawMiniMarker(moonAz, moonAlt, '#38bdf8', false);
    drawMiniMarker(sunAz, sunAlt, '#fbbf24', true);

    // 5. Компактная строка углов снизу под кольцом
    const sunAltStr = sunAlt >= 0 ? `+${Math.round(sunAlt)}°` : `${Math.round(sunAlt)}°`;
    const moonAltStr = moonAlt >= 0 ? `+${Math.round(moonAlt)}°` : `${Math.round(moonAlt)}°`;
    parts.push(`
      <text x="${cx}" y="${cy + R + 27}" text-anchor="middle" font-size="9.5" font-weight="700" class="sky-mini-halo">
        <tspan fill="#fbbf24">☀ ${Math.round(sunAz)}° (${sunAltStr})</tspan>
        <tspan fill="#94a3b8"> · </tspan>
        <tspan fill="#38bdf8">☾ ${Math.round(moonAz)}° (${moonAltStr}) ${moonPct}%</tspan>
      </text>
    `);

    svg.innerHTML = parts.join('');
  }




  function changeAstroDay(delta) {
    const next = Math.max(-3, Math.min(7, infoAstroDayOffset + delta));
    if (next !== infoAstroDayOffset) {
      infoAstroDayOffset = next;
      updateInfoHudUI();
    }
  }

  function resetAstroDay() {
    if (infoAstroDayOffset !== 0) {
      infoAstroDayOffset = 0;
      updateInfoHudUI();
    }
  }

  const MOON_PHASE_NAMES = [
    { max: 0.03, name: 'Новолуние', icon: '🌑' },
    { max: 0.22, name: 'Растущий серп', icon: '🌒' },
    { max: 0.28, name: 'Первая четверть', icon: '🌓' },
    { max: 0.47, name: 'Растущая луна', icon: '🌔' },
    { max: 0.53, name: 'Полнолуние', icon: '🌕' },
    { max: 0.72, name: 'Убывающая луна', icon: '🌖' },
    { max: 0.78, name: 'Последняя четверть', icon: '🌗' },
    { max: 0.97, name: 'Убывающий серп', icon: '🌘' },
    { max: 1.00, name: 'Новолуние', icon: '🌑' }
  ];

  function getMoonPhaseInfo(phaseFraction) {
    const p = (phaseFraction % 1 + 1) % 1;
    for (const item of MOON_PHASE_NAMES) {
      if (p <= item.max) return item;
    }
    return MOON_PHASE_NAMES[0];
  }

  const PRIMARY_MOON_PHASES = [
    { target: 0,    name: 'Новолуние',          icon: '🌑' },
    { target: 0.25, name: 'Первая четверть',    icon: '🌓' },
    { target: 0.5,  name: 'Полнолуние',         icon: '🌕' },
    { target: 0.75, name: 'Последняя четверть', icon: '🌗' }
  ];

  function findMoonPhaseEventOnDay(refDate, lat, lng) {
    if (!window.SunCalc || !refDate) return null;
    const offsetMin = getMapTzOffsetMinutes(refDate, lat, lng);
    const shifted = new Date(refDate.getTime() + offsetMin * 60000);
    const dayStartMs = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0) - offsetMin * 60000;
    const dayEndMs = dayStartMs + 86400000;

    const p0 = SunCalc.getMoonIllumination(new Date(dayStartMs)).phase;
    const p1 = SunCalc.getMoonIllumination(new Date(dayEndMs)).phase;
    const dp = ((p1 - p0) % 1 + 1) % 1;

    for (const ev of PRIMARY_MOON_PHASES) {
      const distFromStart = ((ev.target - p0) % 1 + 1) % 1;
      if (distFromStart <= dp) {
        let lo = dayStartMs;
        let hi = dayEndMs;
        for (let k = 0; k < 14; k++) {
          const mid = (lo + hi) * 0.5;
          const pm = SunCalc.getMoonIllumination(new Date(mid)).phase;
          const diff = ((pm - ev.target + 0.5) % 1 + 1) % 1 - 0.5;
          if (diff < 0) lo = mid;
          else hi = mid;
        }
        return { name: ev.name, icon: ev.icon, date: new Date((lo + hi) * 0.5) };
      }
    }
    return null;
  }

  // Кэш таймзон для координат карты
 const coordTimezoneCache = new Map();

  function updateTimezoneForCoords(lat, lng, tzName, utcOffsetSec) {
    if (typeof lat !== 'number' || typeof lng !== 'number') return;
    const key = `${lat.toFixed(1)}_${lng.toFixed(1)}`;
    coordTimezoneCache.set(key, { 
      tzName: tzName || null, 
      offsetHours: (typeof utcOffsetSec === 'number') ? (utcOffsetSec / 3600) : null 
    });
  }

  function getIanaTimezone(lat, lng) {
    // 1. Если подключена библиотека tz-lookup
    if (typeof tzlookup === 'function') {
      try { return tzlookup(lat, lng); } catch (e) {}
    }
    // 2. Если погода уже скачана ИМЕННО для этого региона (проверяем ключ координат!)
    const currentKey = `${lat.toFixed(1)}_${lng.toFixed(1)}`;
    if (weatherCacheKey === currentKey && weatherCacheData?.timezone) {
      return weatherCacheData.timezone;
    }
    return null;
  }

  function fmtLocalMapTime(d, lng, lat) {
    if (!d || isNaN(d.getTime())) return '--:--';

    const tzName = (typeof lat === 'number' && typeof lng === 'number') 
      ? getIanaTimezone(lat, lng) 
      : null;

    // Если есть точная таймзона (из tz-lookup или Open-Meteo)
    if (tzName) {
      try {
        return new Intl.DateTimeFormat('ru', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: tzName
        }).format(d);
      } catch (e) {}
    }

    // Надёжный математический фолбэк по географической долготе (без привязки к чужому кэшу)
    if (typeof lng === 'number' && isFinite(lng)) {
      const solarOffsetHours = Math.round(lng / 15);
      const utcMs = d.getTime() + (d.getTimezoneOffset() * 60000);
      const localDate = new Date(utcMs + solarOffsetHours * 3600000);
      const h = String(localDate.getHours()).padStart(2, '0');
      const m = String(localDate.getMinutes()).padStart(2, '0');
      return `${h}:${m}`;
    }

    return d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  }
  function degToCompass(deg) {
    const val = Math.floor((deg / 22.5) + 0.5);
    const arr = ['С', 'ССВ', 'СВ', 'ВСВ', 'В', 'ВЮВ', 'ЮВ', 'ЮЮВ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ'];
    return arr[(val % 16)];
  }

  function updateInfoHudUI() {
    // 1. Всегда синхронизируем лучи на карте независимо от состояния инфо-шторки
    updateRays();
     if (isSkyMiniOpen) renderSkyMiniOverlay();

    const hud = $('info-hud');
    if (!WM.map) return;

    if (!uiVis.infomenu) {
      if (hud) hud.hidden = true;
      return;
    } else if (hud) {
      hud.hidden = false;
      hud.classList.toggle('no-zoom-buttons', !uiVis.zoom);
    }


    const isCollapsed = hud ? hud.classList.contains('collapsed') : true;
    const content = $('info-hud-content');
    
    // Если панель свёрнута — текстовый контент не генерируем
    if (isCollapsed) return;

    const map = WM.map;
    const center = map.getCenter();
    const zoom = map.getZoom();
    const now = new Date();
    const gpsData = WM.gpsState || null;
    const refLat = center.lat;
    const refLng = center.lng;

    let html = '';

    if (infoHudConfig.weather && hudSpoilersState.weather) {
      loadWeatherIfNeeded(refLat, refLng);
    }
    // 1. Время и дата
    if (infoHudConfig.time) {
      const dateStr = now.toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
      const timeStr = now.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      html += `
        <div class="ih-section">
          <div class="ih-row main-time">
            <span class="ih-val-large js-ih-time">${timeStr}</span>
            <span class="ih-sub js-ih-date">${dateStr}</span>
          </div>
        </div>
      `;
    }

    // 2. Центр экрана
    if (infoHudConfig.centerCoords) {
      html += `
        <div class="ih-section">
          <div class="ih-row">
            <span class="ih-lbl">🎯 Центр:</span>
            <span class="ih-val">${center.lat.toFixed(5)}°, ${center.lng.toFixed(5)}°</span>
          </div>
          <div class="ih-row">
            <span class="ih-lbl">🔍 Зум:</span>
            <span class="ih-val">${zoom.toFixed(1)}</span>
          </div>
        </div>
      `;
    }

    // 3. Текущие координаты GPS
    if (infoHudConfig.userCoords) {
      if (gpsData && gpsData.lat != null) {
        html += `
          <div class="ih-section">
            <div class="ih-row">
              <span class="ih-lbl">🛰️ GPS:</span>
              <span class="ih-val">${gpsData.lat.toFixed(5)}°, ${gpsData.lng.toFixed(5)}°</span>
            </div>
            ${gpsData.accuracy ? `<div class="ih-row"><span class="ih-lbl">🎯 Точность:</span><span class="ih-val">±${Math.round(gpsData.accuracy)} м</span></div>` : ''}
          </div>
        `;
      } else {
        html += `
          <div class="ih-section">
            <div class="ih-row"><span class="ih-lbl">🛰️ GPS:</span><span class="ih-val muted-val">Ожидание спутников…</span></div>
          </div>
        `;
      }
    }

    // 4. Дополнительные данные GPS (скорость, курс, высота)
    if (infoHudConfig.gps && gpsData) {
      const spdKmh = (gpsData.speed != null && gpsData.speed >= 0) ? (gpsData.speed * 3.6).toFixed(1) + ' км/ч' : '0 км/ч';
      const altM = gpsData.altitude != null ? Math.round(gpsData.altitude) + ' м' : null;
      const headDeg = gpsData.heading != null && !isNaN(gpsData.heading) ? Math.round(gpsData.heading) + '° (' + degToCompass(gpsData.heading) + ')' : null;

      html += `
        <div class="ih-section">
          <div class="ih-row"><span class="ih-lbl">⚡ Скорость:</span><span class="ih-val">${spdKmh}</span></div>
          ${altM ? `<div class="ih-row"><span class="ih-lbl">⛰️ Высота:</span><span class="ih-val">${altM}</span></div>` : ''}
          ${headDeg ? `<div class="ih-row"><span class="ih-lbl">🧭 Курс:</span><span class="ih-val">${headDeg}</span></div>` : ''}
        </div>
      `;
    }

    // Запуск фоновой подгрузки погоды, если включена
    if ((infoHudConfig.weather && hudSpoilersState.weather) || (infoHudConfig.extra !== false && hudSpoilersState.extra)) {
      loadWeatherIfNeeded(refLat, refLng);
    }

    // 5. Солнце, Луна, Погода и Дополнительно
    const hasAstroItems =
      (window.SunCalc && (infoHudConfig.sun || infoHudConfig.moon || infoHudConfig.rays)) ||
      infoHudConfig.weather ||
      infoHudConfig.extra !== false;

    if (hasAstroItems) {
      const astroDate = new Date(now);
      astroDate.setDate(astroDate.getDate() + infoAstroDayOffset);

      let dayTitle = 'Сегодня';
      if (infoAstroDayOffset === 1) dayTitle = 'Завтра';
      else if (infoAstroDayOffset === -1) dayTitle = 'Вчера';
      else if (infoAstroDayOffset > 1) dayTitle = `+${infoAstroDayOffset} дн.`;
      else if (infoAstroDayOffset < -1) dayTitle = `${infoAstroDayOffset} дн.`;

      const dateFormatted = astroDate.toLocaleDateString(uiLocale(), {
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      });

      html += `
        <div class="ih-section ih-astro-ctrl">
          <div class="ih-astro-bar">
            <button type="button" class="ih-astro-arrow" data-astro-action="prev" ${infoAstroDayOffset <= -3 ? 'disabled' : ''} title="Предыдущий день (до -3 дн)">◀</button>
            <div class="ih-astro-date-wrap">
              <span class="ih-astro-day-tag ${infoAstroDayOffset !== 0 ? 'offset' : ''}">${dayTitle}</span>
              <span class="ih-astro-date">${dateFormatted}</span>
              ${infoAstroDayOffset !== 0 ? `<button type="button" class="ih-astro-reset" data-astro-action="reset" title="Вернуться к сегодня">↺ Сегодня</button>` : ''}
            </div>
            <button type="button" class="ih-astro-arrow" data-astro-action="next" ${infoAstroDayOffset >= 7 ? 'disabled' : ''} title="Следующий день (до +7 дн)">▶</button>
          </div>
        </div>
      `;

      html += `<div class="ih-astro-swipe-area">`;

      // --- СПОЙЛЕР: СОЛНЦЕ ---
      if (infoHudConfig.sun && window.SunCalc) {
        const sTimes = SunCalc.getTimes(astroDate, refLat, refLng);
        const sunPos = SunCalc.getPosition(astroDate, refLat, refLng);
        const sunAzDeg = ((sunPos.azimuth * 180 / Math.PI + 180) % 360);
        const sunAltDeg = (sunPos.altitude * 180 / Math.PI).toFixed(1);

        html += `
          <details class="ih-spoiler ih-astro-section" data-spoiler="sun" ${hudSpoilersState.sun ? 'open' : ''}>
            <summary class="ih-spoiler-summary">
              <span>☀️ Солнце (${sunAltDeg > 0 ? '+' + sunAltDeg : sunAltDeg}°)</span>
              <span class="ih-chevron">▼</span>
            </summary>
            <div class="ih-spoiler-body ih-grid-2">
              <div>🌅 Восход: <b>${fmtLocalMapTime(sTimes.sunrise, refLng, refLat)}</b></div>
              <div>🌇 Закат: <b>${fmtLocalMapTime(sTimes.sunset, refLng, refLat)}</b></div>
              <div>☀️ Полдень: <b>${fmtLocalMapTime(sTimes.solarNoon, refLng, refLat)}</b></div>
              <div>✨ Зол час: <b>${fmtLocalMapTime(sTimes.goldenHour, refLng, refLat)}</b></div>
              <div>🌆 Сумерки: <b>${fmtLocalMapTime(sTimes.dusk, refLng, refLat)}</b></div>
              <div>🧭 Азимут: <b>${Math.round(sunAzDeg)}° (${degToCompass(sunAzDeg)})</b></div>
            </div>
          </details>
        `;
      }

      // --- СПОЙЛЕР: ЛУНА ---
      if (infoHudConfig.moon && window.SunCalc) {
        const moonIllum = SunCalc.getMoonIllumination(astroDate);
        const moonTimes = SunCalc.getMoonTimes(astroDate, refLat, refLng);
        const moonPos = SunCalc.getMoonPosition(astroDate, refLat, refLng);
        const moonAzDeg = ((moonPos.azimuth * 180 / Math.PI + 180) % 360);
        const moonAltDeg = (moonPos.altitude * 180 / Math.PI).toFixed(1);
        const phase = getMoonPhaseInfo(moonIllum.phase);
        const pct = Math.round(moonIllum.fraction * 100);
        const dayPhaseEvent = findMoonPhaseEventOnDay(astroDate, refLat, refLng);

        html += `
          <details class="ih-spoiler ih-astro-section" data-spoiler="moon" ${hudSpoilersState.moon ? 'open' : ''}>
            <summary class="ih-spoiler-summary">
              <span>🌙 Луна (${phase.icon} ${pct}%)</span>
              <span class="ih-chevron">▼</span>
            </summary>
            <div class="ih-spoiler-body">
              <div class="ih-row" style="margin-bottom: 3px;"><span class="ih-lbl">Фаза:</span><span class="ih-val">${phase.name}</span></div>
              ${dayPhaseEvent ? `<div class="ih-row" style="margin-bottom: 3px;"><span class="ih-lbl">${dayPhaseEvent.name}:</span><span class="ih-val">${dayPhaseEvent.icon} ${fmtLocalMapTime(dayPhaseEvent.date, refLng, refLat)}</span></div>` : ''}
              <div class="ih-grid-2">
                <div>Восход: <b>${moonTimes.rise ? fmtLocalMapTime(moonTimes.rise, refLng, refLat) : '--:--'}</b></div>
                <div>Заход: <b>${moonTimes.set ? fmtLocalMapTime(moonTimes.set, refLng, refLat) : '--:--'}</b></div>
                <div>Высота: <b>${moonAltDeg}°</b></div>
                <div>Азимут: <b>${Math.round(moonAzDeg)}° (${degToCompass(moonAzDeg)})</b></div>
              </div>
            </div>
          </details>
        `;
      }

      // --- СПОЙЛЕР: ПОГОДА ---
      if (infoHudConfig.weather) {
        const wData = getWeatherForDate(astroDate);
        const headerSummary = wData
          ? `${wData.weatherIcon} Погода (${wData.day ? wData.day.temp : '--'})`
          : '🌦️ Погода (загрузка…)';

        const isTodayOrTomorrow = (infoAstroDayOffset === 0 || infoAstroDayOffset === 1);
        const currentHour = now.getHours();

        let hourlyHtml = '';
        if (isTodayOrTomorrow && wData && wData.hourlyList && wData.hourlyList.length) {
          const cardsHtml = wData.hourlyList.map(hItem => {
            const isCurrent = (infoAstroDayOffset === 0 && hItem.hour === currentHour);
            const isPast = (infoAstroDayOffset === 0 && hItem.hour < currentHour);
            const timeLabel = isCurrent ? 'Сейчас' : hItem.timeStr;
            const precipLabel = hItem.precip ? `<span class="ih-hourly-precip">💧${hItem.precip}</span>` : '';
            return `
              <div class="ih-hourly-card ${isCurrent ? 'current' : ''} ${isPast ? 'past' : ''}">
                <span class="ih-hourly-time">${timeLabel}</span>
                <span class="ih-hourly-icon">${hItem.icon}</span>
                <span class="ih-hourly-temp">${hItem.temp}</span>
                ${precipLabel}
              </div>
            `;
          }).join('');

          hourlyHtml = `
            <details class="ih-spoiler ih-hourly-spoiler" data-spoiler="weatherHourly" ${hudSpoilersState.weatherHourly ? 'open' : ''}>
              <summary class="ih-spoiler-summary" style="margin-top: 5px; padding: 3px 0; border-top: 1px dashed var(--border);">
                <span>⏱️ Почасовой (${wData.hourlyList.length} ч)</span>
                <span class="ih-chevron">▼</span>
              </summary>
              <div class="ih-spoiler-body" style="padding-top: 3px;">
                <div class="ih-hourly-scroll">
                  ${cardsHtml}
                </div>
              </div>
            </details>
          `;
        }

        html += `
          <details class="ih-spoiler ih-astro-section" data-spoiler="weather" ${hudSpoilersState.weather ? 'open' : ''}>
            <summary class="ih-spoiler-summary">
              <span>${headerSummary}</span>
              <span class="ih-chevron">▼</span>
            </summary>
            <div class="ih-spoiler-body">
              ${wData ? `
                <div class="ih-weather-grid">
                  <div class="ih-weather-cell">
                    <span class="ih-weather-time">Утро</span>
                    <span class="ih-weather-icon">${wData.morning ? wData.morning.icon : '⛅'}</span>
                    <span class="ih-weather-temp">${wData.morning ? wData.morning.temp : '--'}</span>
                  </div>
                  <div class="ih-weather-cell">
                    <span class="ih-weather-time">День</span>
                    <span class="ih-weather-icon">${wData.day ? wData.day.icon : '☀️'}</span>
                    <span class="ih-weather-temp">${wData.day ? wData.day.temp : '--'}</span>
                  </div>
                  <div class="ih-weather-cell">
                    <span class="ih-weather-time">Вечер</span>
                    <span class="ih-weather-icon">${wData.evening ? wData.evening.icon : '🌤️'}</span>
                    <span class="ih-weather-temp">${wData.evening ? wData.evening.temp : '--'}</span>
                  </div>
                  <div class="ih-weather-cell">
                    <span class="ih-weather-time">Ночь</span>
                    <span class="ih-weather-icon">${wData.night ? wData.night.icon : '🌙'}</span>
                    <span class="ih-weather-temp">${wData.night ? wData.night.temp : '--'}</span>
                  </div>
                </div>
                <div class="ih-weather-desc">
                  <div>${wData.precipSum > 0 ? `💧 Осадки: <b>${wData.precipSum.toFixed(1)} мм</b>` : '💧 Без осадков'}</div>
                  <div style="color: var(--text-muted); margin-top: 1px;">${wData.weatherDesc}</div>
                </div>
                ${hourlyHtml}
              ` : `
                <div class="muted-val" style="padding: 4px 0; font-size: 10px; color: var(--text-muted);">
                  ${isWeatherLoading ? '⏳ Загрузка прогноза Open-Meteo…' : 'Ожидание сети…'}
                </div>
              `}
            </div>
          </details>
        `;
      }

      // --- СПОЙЛЕР: ПОДРОБНЫЙ ПРОГНОЗ ПОГОДЫ (самостоятельный верхний спойлер) ---
      if (infoHudConfig.extra !== false) {
        const eData = getExtraWeatherForDate(astroDate, infoAstroDayOffset === 0, refLat, refLng);

        let extraSummary = '📋 Подробный прогноз';
        let windValStr = '--', gustValStr = '', cloudStr = '--', snowStr = '--';
        let apparentStr = '--', humStr = '--', dewStr = '--', pressStr = '--';
        let visStr = '--', uvStr = '--', soilStr = '--', elevStr = '--';

        if (eData) {
          const wShort = eData.windSpd != null ? `${eData.windSpd.toFixed(1)} м/с` : '--';
          const cShort = eData.cloudCover != null ? `${Math.round(eData.cloudCover)}%` : '--';
          extraSummary = `📋 Подробно (💨 ${wShort} · ☁️ ${cShort})`;

          if (eData.windSpd != null) {
            const dirNorm = eData.windDir != null ? ((eData.windDir % 360) + 360) % 360 : null;
            const dirLabel = dirNorm != null ? `, ${degToCompass(dirNorm)} (${Math.round(dirNorm)}°)` : '';
            windValStr = `${eData.windSpd.toFixed(1)} м/с${dirLabel}`;
          }
          if (eData.windGust != null && eData.windSpd != null && eData.windGust > eData.windSpd + 0.8) {
            gustValStr = `до ${eData.windGust.toFixed(1)} м/с`;
          }

          cloudStr = eData.cloudCover != null ? `${Math.round(eData.cloudCover)}%` : '--';

          if (eData.snowDepthM != null) {
            const snowCm = eData.snowDepthM * 100;
            if (snowCm <= 0.05) snowStr = 'Нет';
            else if (snowCm < 1) snowStr = '< 1 см';
            else if (snowCm < 10) snowStr = `${snowCm.toFixed(1)} см`;
            else snowStr = `${Math.round(snowCm)} см`;
          }
          if (eData.snowfallCm != null && eData.snowfallCm > 0.05) {
            snowStr += snowStr === 'Нет' ? `снег ${eData.snowfallCm.toFixed(1)} см/ч` : ` (+${eData.snowfallCm.toFixed(1)})`;
          }

          if (eData.apparentTemp != null) {
            const at = Math.round(eData.apparentTemp);
            apparentStr = (at > 0 ? `+${at}` : `${at}`) + '°';
          }
          humStr = eData.humidity != null ? `${Math.round(eData.humidity)}%` : '--';
          if (eData.dewPoint != null) {
            const dp = Math.round(eData.dewPoint);
            dewStr = (dp > 0 ? `+${dp}` : `${dp}`) + '°';
          }

          if (eData.pressureHpa != null) {
            const pMm = Math.round(eData.pressureHpa * 0.750062);
            let trend = '';
            if (eData.prevPressureHpa != null) {
              const diffMm = Math.round((eData.pressureHpa - eData.prevPressureHpa) * 0.750062);
              if (diffMm >= 1) trend = ` ↑+${diffMm}`;
              else if (diffMm <= -1) trend = ` ↓${diffMm}`;
            }
            pressStr = `${pMm} мм${trend}`;
          }

          if (eData.visibilityM != null) {
            if (eData.visibilityM < 1000) visStr = `${Math.round(eData.visibilityM)} м`;
            else if (eData.visibilityM < 10000) visStr = `${(eData.visibilityM / 1000).toFixed(1)} км`;
            else visStr = `${Math.round(eData.visibilityM / 1000)} км`;
          }

          uvStr = eData.uvIndex != null ? eData.uvIndex.toFixed(1) : '--';

          if (eData.soilTemp0 != null) {
            const st = Math.round(eData.soilTemp0);
            const stStr = (st > 0 ? `+${st}` : `${st}`) + '°';
            const smStr = eData.soilMoist != null ? `, ${Math.round(eData.soilMoist * 100)}%` : '';
            soilStr = `${stStr}${smStr}`;
          }

          elevStr = eData.elevation != null ? `${Math.round(eData.elevation)} м` : '--';
        }

        const timeCaption = eData
          ? (eData.isToday
              ? `На ${eData.hourLabel} (местн.)`
              : `${infoAstroDayOffset < 0 ? 'Данные' : 'Прогноз'} на ${eData.hourLabel}`)
          : '';

        html += `
          <details class="ih-spoiler ih-astro-section ih-extra-spoiler" data-spoiler="extra" ${hudSpoilersState.extra ? 'open' : ''}>
            <summary class="ih-spoiler-summary">
              <span>${extraSummary}</span>
              <span class="ih-chevron">▼</span>
            </summary>
            <div class="ih-spoiler-body" style="padding-top: 4px;">
              ${eData ? `
                <div class="ih-row" style="margin-bottom: 3px;">
                  <span class="ih-lbl">💨 Ветер:</span>
                  <span class="ih-val">${windValStr}</span>
                </div>
                ${gustValStr ? `
                  <div class="ih-row" style="margin-bottom: 3px;">
                    <span class="ih-lbl">🌬️ Порывы:</span>
                    <span class="ih-val">${gustValStr}</span>
                  </div>
                ` : ''}
                <div class="ih-grid-2">
                  <div>☁️ Облака: <b>${cloudStr}</b></div>
                  <div>❄️ Снег: <b>${snowStr}</b></div>
                  <div>🌡️ Ощущ.: <b>${apparentStr}</b></div>
                  <div>💧 Влага: <b>${humStr}</b></div>
                  <div>🧭 Давл.: <b>${pressStr}</b></div>
                  <div>👁️ Видим.: <b>${visStr}</b></div>
                  <div>🌫️ Роса: <b>${dewStr}</b></div>
                  <div>🕶️ УФ-инд.: <b>${uvStr}</b></div>
                  <div>🌱 Грунт: <b>${soilStr}</b></div>
                  <div>⛰️ Выс. DEM: <b>${elevStr}</b></div>
                </div>
                <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 3px; text-align: right;">
                  ${timeCaption}
                </div>
              ` : `
                <div class="muted-val" style="padding: 4px 0; font-size: 10px; color: var(--text-muted);">
                  ${isWeatherLoading ? '⏳ Загрузка данных Open-Meteo…' : 'Ожидание сети…'}
                </div>
              `}
            </div>
          </details>
        `;
      }

      html += `</div>`; // ih-astro-swipe-area
    }

    if (!isCollapsed && content) {
      if (content._isUserTouching) {
        content._pendingHudUpdate = true;
        return;
      }
      if (content._lastRenderedHtml === html) return;

      const prevScrollTop = content.scrollTop;
      const prevScrollEl = content.querySelector('.ih-hourly-scroll');
      const prevScrollPos = prevScrollEl ? prevScrollEl.scrollLeft : null;

      content._lastRenderedHtml = html;
      content.innerHTML = html;
      content.scrollTop = prevScrollTop;

      // Восстанавливаем позицию прокрутки или центрируем на текущем часе
      const newScrollEl = content.querySelector('.ih-hourly-scroll');
      if (newScrollEl) {
        if (prevScrollPos !== null) {
          newScrollEl.scrollLeft = prevScrollPos;
        } else if (infoAstroDayOffset === 0) {
          const curCard = newScrollEl.querySelector('.ih-hourly-card.current');
          if (curCard) {
            newScrollEl.scrollLeft = Math.max(0, curCard.offsetLeft - 12);
          }
        }
      }
    }
  }




  let workMode = WM.api.store.get('wm_work_mode') || 'hybrid';
  let autoHoverEnabled = WM.api.store.get('wm_auto_hover') === 'true';
  let autoDetailsEnabled = WM.api.store.get('wm_auto_details') !== 'false';
  // По умолчанию включено (true)
  let autoDetailsCrosshairOnly = WM.api.store.get('wm_auto_details_crosshair') !== 'false';

  const DEFAULT_RASTER_STYLE = {
    opacity: 100,
    contrast: 140,
    saturate: 120,
    brightness: 105,
    shadow: true,
    invert: false,
    tintEnabled: true,
    tintColor: '#acd2b1',
    morphRadius: 0
  };

  let rasterStyle = { ...DEFAULT_RASTER_STYLE };
  try {
    const savedR = JSON.parse(WM.api.store.get('wm_style_raster') || '{}');
    rasterStyle = { ...DEFAULT_RASTER_STYLE, ...savedR };
  } catch (e) {}

  function updateAutoDetailsSubVisibility() {
    const chkDetails = $('toggle-auto-details');
    const chkCrosshair = $('toggle-auto-details-crosshair');
    const subWrap = $('sub-auto-details-wrap');
    const warnBulk = $('warn-auto-details-bulk');

    const isDetailsOn = chkDetails ? chkDetails.checked : false;
    const isCrosshairOn = chkCrosshair ? chkCrosshair.checked : true;

    if (subWrap) subWrap.hidden = !isDetailsOn;
    // Предупреждение видно только когда фоновая загрузка включена, а режим перекрестия выключен
    if (warnBulk) warnBulk.hidden = !isDetailsOn || isCrosshairOn;
  }

  function hexToRgbNorm(hex) {
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    return {
      r: ((num >> 16) & 255) / 255,
      g: ((num >> 8) & 255) / 255,
      b: (num & 255) / 255
    };
  }

  function formatMorphLabel(val) {
    if (val === 0) return 'Исходная (0)';
    if (val > 0) return `+${val} px (жирнее)`;
    return `${val} px (тоньше)`;
  }

  function applyRasterCSS(cfg) {
    const root = document.documentElement;
    root.style.setProperty('--wm-rast-opacity', (cfg.opacity / 100).toString());

    // 1. Настройка морфологии (толщины) в SVG
    const radius = Math.abs(cfg.morphRadius || 0);
    const operator = (cfg.morphRadius || 0) < 0 ? 'erode' : 'dilate';

    const morphTint = $('wm-morph-tint');
    const morphStandalone = $('wm-morph-standalone');

    if (morphTint) {
      morphTint.setAttribute('operator', operator);
      morphTint.setAttribute('radius', radius.toString());
    }
    if (morphStandalone) {
      morphStandalone.setAttribute('operator', operator);
      morphStandalone.setAttribute('radius', radius.toString());
    }

    // 2. Обновление цвета монохромной покраски в обоих SVG-фильтрах
    const { r, g, b } = hexToRgbNorm(cfg.tintColor || DEFAULT_RASTER_STYLE.tintColor);
    // Те же весовые коэффициенты яркости (Rec.709 * 1.25), что и в исходной матрице
    const wR = 0.26575, wG = 0.894, wB = 0.09025;
    const matrixValues = [
      `${(r * wR).toFixed(3)} ${(r * wG).toFixed(3)} ${(r * wB).toFixed(3)} 0 0`,
      `${(g * wR).toFixed(3)} ${(g * wG).toFixed(3)} ${(g * wB).toFixed(3)} 0 0`,
      `${(b * wR).toFixed(3)} ${(b * wG).toFixed(3)} ${(b * wB).toFixed(3)} 0 0`,
      `0 0 0 1 0`
    ].join(' ');

    const matrixTint = $('wm-color-matrix');
    const matrixFast = $('wm-color-matrix-fast');
    if (matrixTint) matrixTint.setAttribute('values', matrixValues);
    if (matrixFast) matrixFast.setAttribute('values', matrixValues);

    // 3. Сборка цепочки CSS-фильтров
    if (cfg.tintEnabled) {
      const isMorphActive = Math.abs(cfg.morphRadius || 0) > 0.1;
      const filterId = isMorphActive ? 'wm-tint-filter' : 'wm-tint-matrix-only';
      let chain = `url(#${filterId})`;

      if (cfg.invert) chain += ' invert(100%)';
      root.style.setProperty('--wm-rast-filter-chain', chain);
    } else {
      let chain = '';
      if (radius > 0) {
        chain += 'url(#wm-morph-filter) ';
      }
      chain += `contrast(${cfg.contrast}%) saturate(${cfg.saturate}%) brightness(${cfg.brightness}%)`;
      if (cfg.invert) chain += ' invert(100%)';
      if (cfg.shadow) chain += ' drop-shadow(0 0 1px rgba(0, 0, 0, 0.95))';
      root.style.setProperty('--wm-rast-filter-chain', chain.trim());
    }
  }


  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const k in props) {
      if (k === 'class') n.className = props[k];
      else if (k === 'text') n.textContent = props[k];
      else if (k === 'html') n.innerHTML = props[k];
      else if (k.startsWith('on')) n[k] = props[k];
      else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'selected') {
        n[k] = props[k]; // Прямое присвоение свойства (DOM property)
      } else {
        n.setAttribute(k, props[k]);
      }
    }
    kids.flat().forEach(c => c != null && n.append(c));
    return n;
  };

  const safeUrl = u => (typeof u === 'string' && /^https?:\/\//i.test(u)) ? u.replace(/^http:\/\//i, 'https://') : '';
  const list = v => Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []);

  function createLinkifiedFragment(text) {
    const frag = document.createDocumentFragment();
    if (!text) return frag;

    const str = String(text);
    const urlRegex = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
    let lastIndex = 0;
    let match;

    while ((match = urlRegex.exec(str)) !== null) {
      let rawUrl = match[0];
      const startIdx = match.index;

      // Игнорируем "www." внутри слова или домена (например, site.www.ru)
      if (rawUrl.toLowerCase().startsWith('www.') && startIdx > 0 && /[a-zA-Zа-яА-ЯёЁ0-9._@-]/.test(str[startIdx - 1])) {
        continue;
      }

      // Отделяем конечные знаки препинания, но сохраняем парные скобки (важно для ссылок Википедии)
      let trail = '';
      while (rawUrl.length > 0) {
        const lastChar = rawUrl[rawUrl.length - 1];
        if (/[.,;:!?»"'\]}>]/.test(lastChar)) {
          trail = lastChar + trail;
          rawUrl = rawUrl.slice(0, -1);
          continue;
        }
        if (lastChar === ')') {
          const openCount = (rawUrl.match(/\(/g) || []).length;
          const closeCount = (rawUrl.match(/\)/g) || []).length;
          if (closeCount > openCount) {
            trail = ')' + trail;
            rawUrl = rawUrl.slice(0, -1);
            continue;
          }
        }
        break;
      }

      if (!rawUrl || /^https?:\/\/$/i.test(rawUrl) || /^www\.?$/i.test(rawUrl)) {
        continue;
      }

      if (startIdx > lastIndex) {
        frag.append(document.createTextNode(str.slice(lastIndex, startIdx)));
      }

      const href = /^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl;
      frag.append(el('a', {
        class: 'desc-link link-colored',
        href,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: rawUrl,
        onclick: (e) => e.stopPropagation()
      }));

      if (trail) {
        frag.append(document.createTextNode(trail));
      }

      lastIndex = urlRegex.lastIndex;
    }

    if (lastIndex < str.length) {
      frag.append(document.createTextNode(str.slice(lastIndex)));
    }

    return frag;
  }
  
  function fmtDate(d) {
    if (!d) return '';
    const ts = (typeof d === 'number' || /^\d{9,}$/.test(d)) ? +d * 1000 : Date.parse(d);
    if (!isNaN(ts)) {
      return new Date(ts).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
    }
    return String(d);
  }
  
  function getCentroidCoords(o) {
    const b = o.bbox;
    return {
      lat: ((b.s + b.n) / 2).toFixed(6),
      lon: ((b.w + b.e) / 2).toFixed(6)
    };
  }

  function showToast(text, duration = 2200) {
    const t = $('toast');
    if (!t) return;
    t.textContent = text;
    t.hidden = false;
    clearTimeout(t._timer);
    t._timer = setTimeout(() => { t.hidden = true; }, duration);
  }

  function fmtTimer(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = n => (n < 10 ? '0' : '') + n;
    if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
    return `${pad(m)}:${pad(s)}`;
  }

  function extractWikimapiaKeys(rawText) {
    if (!rawText || typeof rawText !== 'string') return [];
    let text = rawText.replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-');
    text = text.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000\uFEFF]/g, ' ');

    const foundKeys = new Set();
    let cleaned = text.replace(/([0-9a-fA-F]{8})\s*-\s*([0-9a-fA-F])/g, '$1-$2');
    cleaned = cleaned.replace(/([0-9a-fA-F]{8})\s*-\s*([0-9a-fA-F])/g, '$1-$2');

    const standardRegex = /[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{8}){7}/gi;
    const matches = cleaned.match(standardRegex);
    if (matches) {
      for (const m of matches) foundKeys.add(m.toUpperCase().trim());
    }

    const hex64Regex = /\b([0-9a-fA-F]{64})\b/gi;
    let h64;
    while ((h64 = hex64Regex.exec(cleaned)) !== null) {
      const formatted = h64[1].match(/.{8}/g).join('-').toUpperCase();
      foundKeys.add(formatted);
    }

    return Array.from(foundKeys);
  }

  function addDiscoveredKeys(keys) {
    if (!keys || !keys.length) return 0;
    const existingSet = new Set(editingKeys.map(k => k.toUpperCase()));
    const toAdd = keys.filter(k => !existingSet.has(k.toUpperCase()));

    if (!toAdd.length) {
      showToast('Все распознанные ключи уже есть в списке');
      return 0;
    }

    editingKeys = editingKeys.filter(k => k !== 'example');
    editingKeys.push(...toAdd);
    renderKeysUI();
    showToast(`✅ Успешно добавлено ключей: ${toAdd.length}`);
    return toAdd.length;
  }



  let lastNonNightTheme = 'dark';

  function applyTheme(theme) {
    if (theme !== 'night-vision') {
      lastNonNightTheme = theme;
    }

    let statusBarColor = '#ffffff';



    if (theme === 'night-vision') {
      document.documentElement.setAttribute('data-theme', 'night-vision');
      statusBarColor = '#050101';
      $('btn-theme-toggle').textContent = '🔴';
      $('btn-theme-toggle').title = 'Режим ночного зрения (удерживайте для выхода)';
    } else if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      statusBarColor = '#111827';
      $('btn-theme-toggle').textContent = '☀️';
      $('btn-theme-toggle').title = 'Сменить тему (удерживайте для ночного зрения)';
    } else {
      document.documentElement.removeAttribute('data-theme');
      statusBarColor = '#ffffff';
      $('btn-theme-toggle').textContent = '🌙';
      $('btn-theme-toggle').title = 'Сменить тему (удерживайте для ночного зрения)';
    }

    const meta = document.getElementById('theme-color-meta') || document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', statusBarColor);

    WM.api.store.set('wm_theme', theme);

    // Синхронизация радиокнопок в настройках
    const radios = document.querySelectorAll('input[name="app-theme-mode"]');
    radios.forEach(r => { r.checked = (r.value === theme); });

    // <-- ДОБАВИТЬ ЭТУ СТРОКУ: перерисовка круга дальности в цвет темы
    if (WM.rangeRing && WM.rangeRing.refresh) WM.rangeRing.refresh();
    if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
      WM.appProfiles.notifyUserModified();
    }
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme');
    if (cur === 'night-vision') {
      applyTheme(lastNonNightTheme || 'dark');
      showToast('☀️ Режим ночного зрения отключён');
    } else if (cur === 'dark') {
      applyTheme('light');
    } else {
      applyTheme('dark');
    }
  }

  function toggleNightVision() {
    const cur = document.documentElement.getAttribute('data-theme');
    if (cur === 'night-vision') {
      applyTheme(lastNonNightTheme || 'dark');
      showToast('☀️ Режим ночного зрения отключён');
    } else {
      applyTheme('night-vision');
      showToast('🔴 Режим ночного зрения включён');
    }
  }

// 1. Функция переключения скрытия/показа UI
  function toggleHideUI(forceState) {
    const isCurrentlyHidden = document.body.classList.contains('wm-ui-hidden');
    const nextState = forceState !== undefined ? !!forceState : !isCurrentlyHidden;
    document.body.classList.toggle('wm-ui-hidden', nextState);
    const btn = $('btn-hide-ui');
    if (btn) {
      btn.classList.toggle('active', nextState);
      btn.textContent = nextState ? '🕶️' : '👁️';
      btn.title = nextState ? 'Показать интерфейс' : 'Скрыть интерфейс';
    }
    updateBottomLeftButtonsStack();
    showToast(nextState ? '🕶️ Интерфейс скрыт (нажмите кнопку для возврата)' : '👁️ Интерфейс отображён');
  }

  // 2. Функция расчёта порядка кнопок в левом нижнем углу
  // --- Стек кнопок слева внизу: ☰ → стрелка → [смена карты] → [скрыть UI] ---
  let blStackCollapsed = false;
  try { blStackCollapsed = localStorage.getItem('wm_bl_stack_collapsed') === 'true'; } catch (e) {}

  function setBlStackCollapsed(val) {
    blStackCollapsed = !!val;
    try { localStorage.setItem('wm_bl_stack_collapsed', blStackCollapsed ? 'true' : 'false'); } catch (e) {}
    updateBottomLeftButtonsStack();
  }

  function updateBottomLeftButtonsStack() {
    const btnQuickMenu = $('btn-quick-menu');
    const btnQuickSwap = $('btn-quick-swap-map');
    const btnHideUI = $('btn-hide-ui');
    const btnToggle = $('btn-bl-stack-toggle');
    const btnBlLayers = $('btn-bl-layers');
    const btnBlSearch = $('btn-bl-search');
    const btnBlInfo = $('btn-bl-info');

    const BL_BASE = 26;          // нижний отступ кнопки ☰
    const BL_BTN = 44;           // высота кнопки
    const BL_GAP = 6;            // <<< расстояние между кнопками (было 14)
    const BL_STEP = BL_BTN + BL_GAP;
    const BL_AFTER_ARROW = 102;  // низ первой кнопки над стрелкой

    const uiHidden = document.body.classList.contains('wm-ui-hidden');

    const isMenuVisible = !uiHidden && !!(
      btnQuickMenu &&
      quickMenuConfig && quickMenuConfig.enabled &&
      quickMenuConfig.triggers && quickMenuConfig.triggers.btn
    );

    const isSwapInBL = !uiHidden && !!btnQuickSwap &&
      localStorage.getItem('wm_quick_swap_enabled') !== 'false' &&
      localStorage.getItem('wm_quick_swap_pos') === 'bottom-left';

    const isHideUiOn = !!btnHideUI && (uiHidden || !!(uiVis && uiVis.hideuibtn));

    const isLayersDup = !uiHidden && !!btnBlLayers && !!uiVis.layersdup;
    const isSearchBl  = !uiHidden && !!btnBlSearch && !!uiVis.search && !!uiVis.searchbl;
    const isInfoBtn   = !uiHidden && !!btnBlInfo && !!uiVis.infomenu && !!uiVis.infobtn;

    // Порядок снизу вверх
    const items = [];
    if (isSwapInBL) items.push(btnQuickSwap);
    if (isLayersDup) items.push(btnBlLayers);
    if (isSearchBl) items.push(btnBlSearch);
    if (isInfoBtn) items.push(btnBlInfo);
    if (isHideUiOn) items.push(btnHideUI);

    const hasToggle = isMenuVisible && items.length > 0;
    const collapsed = hasToggle && blStackCollapsed;

    let bottom = hasToggle ? BL_AFTER_ARROW : BL_BASE;
    items.forEach(btn => {
      if (btn.classList.contains('bl-stack-collapsed') !== collapsed) {
        btn.classList.toggle('bl-stack-collapsed', collapsed);
      }
      const nextBottom = `calc(${bottom}px + env(safe-area-inset-bottom, 0px))`;
      if (btn._wmStackBottom !== nextBottom) {
        btn._wmStackBottom = nextBottom;
        btn.style.setProperty('bottom', nextBottom, 'important');
      }
      bottom += BL_STEP;
    });

    // Кнопки не из стека — вернуть штатное положение
    [btnQuickSwap, btnHideUI, btnBlLayers, btnBlSearch, btnBlInfo].forEach(btn => {
      if (btn && !items.includes(btn)) {
        if (btn.classList.contains('bl-stack-collapsed')) {
          btn.classList.remove('bl-stack-collapsed');
        }
        if (btn._wmStackBottom) {
          btn._wmStackBottom = '';
          btn.style.removeProperty('bottom');
        }
      }
    });
    [btnBlLayers, btnBlSearch, btnBlInfo].forEach(btn => {
      if (!btn) return;
      const shouldHide = !items.includes(btn);
      if (btn.hidden !== shouldHide) btn.hidden = shouldHide;
    });
    if (btnHideUI) {
      if (btnHideUI.classList.contains('stack-level-1')) btnHideUI.classList.remove('stack-level-1');
      if (btnHideUI.classList.contains('stack-level-2')) btnHideUI.classList.remove('stack-level-2');
    }

    // Подсветка кнопки инфо-панели, когда панель развёрнута
    if (btnBlInfo) {
      const hud = $('info-hud');
      const isHudOpen = !!hud && !hud.classList.contains('collapsed');
      if (btnBlInfo.classList.contains('active') !== isHudOpen) {
        btnBlInfo.classList.toggle('active', isHudOpen);
      }
    }

    if (btnToggle) {
      const shouldHideToggle = !hasToggle;
      if (btnToggle.hidden !== shouldHideToggle) btnToggle.hidden = shouldHideToggle;
      if (btnToggle.classList.contains('is-collapsed') !== collapsed) {
        btnToggle.classList.toggle('is-collapsed', collapsed);
      }
      const label = collapsed ? 'Показать кнопки' : 'Скрыть кнопки';
      if (btnToggle._wmRawTitle !== label) {
        btnToggle._wmRawTitle = label;
        btnToggle.title = label;
        btnToggle.setAttribute('aria-label', label);
      }
      const expandedVal = collapsed ? 'false' : 'true';
      if (btnToggle.getAttribute('aria-expanded') !== expandedVal) {
        btnToggle.setAttribute('aria-expanded', expandedVal);
      }
    }
  }
  window.updateBottomLeftButtonsStack = updateBottomLeftButtonsStack;



  function applyUIVisibility() {
    // ЗАМЕНИЛИ ПЕРВУЮ СТРОЧКУ НА ЭТОТ БЛОК:
    const isWmDisabled = WM.isWikimapiaDisabled ? WM.isWikimapiaDisabled() : false;
    const isVectors = (WM.view && WM.view.isVisible ? WM.view.isVisible() : true) && !isWmDisabled;
    const statusEl = $('status');
    if (statusEl) {
      statusEl.style.display = (uiVis.status && isVectors && statusEl.textContent) ? '' : 'none';
    }

    // ДАЛЬШЕ ВСЁ ОСТАЁТСЯ КАК БЫЛО:
    const limitRow = $('limit-row');
    if (limitRow) limitRow.style.display = uiVis.limit ? '' : 'none';
    if (!uiVis.pill) $('hover-pill').hidden = true;



    const hud = $('info-hud');
    if (hud) hud.hidden = !uiVis.infomenu;
    updateInfoHudUI();
    if (WM.motionTail) {
      WM.motionTail.setEnabled(uiVis.motiontail !== false);
    }

    // --- ОБНОВЛЕНО: гарантированное мгновенное переключение без перезагрузки ---
     const btnHideUI = $('btn-hide-ui');
    if (btnHideUI) {
      btnHideUI.hidden = !uiVis.hideuibtn;
      btnHideUI.style.display = uiVis.hideuibtn ? 'flex' : 'none';
    }
    if (!uiVis.hideuibtn && document.body.classList.contains('wm-ui-hidden')) {
      toggleHideUI(false);
    } else {
      updateBottomLeftButtonsStack();
    }

    if (WM.rangeRing) {
      WM.rangeRing.setEnabled(!!uiVis.rangering);
    }

    if (WM.motionVector) WM.motionVector.setEnabled(!!uiVis.motionvector);

    const btnCompass = $('btn-compass');
    if (btnCompass) {
      btnCompass.hidden = !uiVis.compassneedle;
      btnCompass.style.display = uiVis.compassneedle ? '' : 'none';
    }
    if (WM.compass && WM.compass.updateSettings) {
      WM.compass.updateSettings(uiVis.compasscone, uiVis.compassneedle);
    }

    const zoomControl = document.querySelector('.leaflet-control-zoom');
    if (zoomControl) zoomControl.style.display = uiVis.zoom ? '' : 'none';

    document.body.classList.toggle('wm-hide-layers-btn', uiVis.layers === false);
    const layersControlEl = document.querySelector('.leaflet-control-layers');
    
    if ($('btn-quick-measure')) $('btn-quick-measure').style.display = uiVis.quickmeasure ? '' : 'none';
    if ($('btn-polygons')) $('btn-polygons').style.display = uiVis.polygons ? '' : 'none';


    if ($('btn-search')) $('btn-search').style.display = (uiVis.search && !uiVis.searchbl) ? '' : 'none';
    if ($('btn-mode-toggle')) $('btn-mode-toggle').style.display = uiVis.mode ? '' : 'none';
    if ($('btn-measure')) $('btn-measure').style.display = uiVis.measure ? '' : 'none';
    if ($('btn-add-marker')) $('btn-add-marker').style.display = uiVis.marker ? '' : 'none';
    if ($('btn-download-area')) $('btn-download-area').style.display = uiVis.precache ? '' : 'none';
    if ($('btn-location')) $('btn-location').style.display = uiVis.location ? '' : 'none';
    if ($('btn-motion-toggle')) $('btn-motion-toggle').style.display = uiVis.motion ? '' : 'none'; // <-- Добавлено
    if ($('btn-manual-pdr')) $('btn-manual-pdr').style.display = uiVis.manualpdr ? '' : 'none'; // <-- Добавлено
    if ($('btn-gps-dist')) $('btn-gps-dist').style.display = uiVis.gpsdist ? '' : 'none';
    if ($('btn-rays-toggle')) $('btn-rays-toggle').style.display = uiVis.rays ? '' : 'none';
    if ($('btn-wakelock-toggle')) $('btn-wakelock-toggle').style.display = uiVis.wakelock ? '' : 'none';
    if ($('btn-theme-toggle')) $('btn-theme-toggle').style.display = uiVis.theme ? '' : 'none';
    if ($('btn-track-record')) $('btn-track-record').style.display = uiVis.trackrecord ? '' : 'none';

    WM.api.store.set('wm_ui_vis', JSON.stringify(uiVis));
    if (typeof updateFloatingDock === 'function') updateFloatingDock();
  }


  // =========================================================================
  // БЫСТРЫЕ НАСТРОЙКИ PDR И РЕЖИМА БЕЗ GPS ПО ДОЛГОМУ НАЖАТИЮ
  // =========================================================================
  let pdrQuickTestSteps = 0;
  let pdrQuickTestDist = 0;
  let pdrQuickFlashTimer = null;
  let wasPdrRunningBeforeQuickModal = false;

  function updatePdrQuickModalMetrics() {
    const elSteps = $('pdr-quick-step-count');
    const elDist = $('pdr-quick-dist-val');
    if (elSteps) elSteps.textContent = pdrQuickTestSteps;
    if (elDist) elDist.textContent = (pdrQuickTestDist < 1000) 
      ? pdrQuickTestDist.toFixed(1) + ' м' 
      : (pdrQuickTestDist / 1000).toFixed(2) + ' км';
  }

  function handlePdrQuickStepEvent(e) {
    const d = e.detail;
    pdrQuickTestSteps++;
    const stride = d ? d.strideMeters : (WM.pdr ? WM.pdr.getConfig().baseStepLength : 0.75);
    pdrQuickTestDist += stride;
    updatePdrQuickModalMetrics();

    const flash = $('pdr-quick-step-flash');
    if (flash) {
      flash.classList.add('active');
      clearTimeout(pdrQuickFlashTimer);
      pdrQuickFlashTimer = setTimeout(() => flash.classList.remove('active'), 250);
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(25); } catch (err) {}
    }
  }

  function openPdrQuickModal() {
    const modal = $('modal-pdr-quick');
    if (!modal) return;

    pdrQuickTestSteps = 0;
    pdrQuickTestDist = 0;
    updatePdrQuickModalMetrics();

    const cfg = WM.pdr ? WM.pdr.getConfig() : {};

    const curMov = cfg.movementType || 'normal';
    document.querySelectorAll('#pdr-quick-movement-segmented .pdr-quick-seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mov === curMov);
    });
    updatePdrQuickMovHint(curMov);

    // 1. Длина шага
    const curStepCm = Math.round((cfg.baseStepLength || 0.75) * 100);
    const sliderStep = $('pdr-quick-step-slider');
    const valStep = $('pdr-quick-step-length-val');
    if (sliderStep) sliderStep.value = curStepCm;
    if (valStep) valStep.textContent = curStepCm + ' см';

    const quickChk = $('pdr-quick-toggle-step-pill');
    if (quickChk) {
      quickChk.checked = localStorage.getItem('wm_pdr_step_pill') === 'true';
    }

    document.querySelectorAll('.pdr-quick-chip').forEach(ch => {
      ch.classList.toggle('active', parseInt(ch.dataset.step, 10) === curStepCm);
    });

    // 2. В руке / В кармане
    const curMode = cfg.carryingMode || 'hand';
    document.querySelectorAll('#pdr-quick-carrying-segmented .pdr-quick-seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.mode === curMode);
    });

    // 3. Чувствительность
    const curSens = cfg.sensitivity || 'normal';
    document.querySelectorAll('#pdr-quick-sensitivity-segmented .pdr-quick-seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.sens === curSens);
    });
    updatePdrQuickSensHint(curSens);

    // Запускаем временное слушание шагов для интерактивного теста
    window.addEventListener('wm:pdr-step', handlePdrQuickStepEvent);

    wasPdrRunningBeforeQuickModal = WM.pdr ? WM.pdr.isActive() : false;
    if (WM.pdr && !wasPdrRunningBeforeQuickModal) {
      WM.pdr.start();
    }

    modal.classList.add('open');
    pushHistoryState('pdrQuick');
  }

  function closePdrQuickModal() {
    const modal = $('modal-pdr-quick');
    if (modal) modal.classList.remove('open');

    window.removeEventListener('wm:pdr-step', handlePdrQuickStepEvent);

    if (WM.pdr && !wasPdrRunningBeforeQuickModal && !WM.manualPdr.isActive() && !WM.antiSpoof.isSpoofed()) {
      WM.pdr.stop();
    }

    clearHistoryState('pdrQuick');
  }
  window.closePdrQuickModal = closePdrQuickModal;
  window.openPdrQuickModal = openPdrQuickModal;

  function updatePdrQuickSensHint(sens) {
    const hint = $('pdr-quick-sens-hint');
    if (!hint) return;
    if (sens === 'high') {
      hint.textContent = 'Высокая: для мягкой обуви, шагов по снегу, песку и тихого шага.';
    } else if (sens === 'low') {
      hint.textContent = 'Низкая: для плотных берцев, бега, марша и подавления сильной тряски.';
    } else {
      hint.textContent = 'Обычная: для кроссовок и стандартной городской/лесной ходьбы.';
    }
  }

  function updatePdrQuickMovHint(mode) {
    const hint = $('pdr-quick-mov-hint');
    if (!hint) return;
    if (mode === 'straight') {
      hint.textContent = '🌲 По прямой: держит азимут! Игнорирует виляние при обходе деревьев. Поворот только при 8 четких шагах в новую сторону.';
    } else if (mode === 'chaotic') {
      hint.textContent = '🔄 Маневры: мгновенный отклик на повороты (1-2 шага). Для поиска предметов, копа, петляющих троп.';
    } else {
      hint.textContent = '🚶 Обычный: баланс между фильтрацией покачиваний и фиксацией реальных поворотов.';
    }
  }

  function initPdrQuickModal() {
    const modal = $('modal-pdr-quick');
    if (!modal || modal._inited) return;
    modal._inited = true;

    $('pdr-quick-close-x')?.addEventListener('click', closePdrQuickModal);
    $('btn-pdr-quick-close')?.addEventListener('click', closePdrQuickModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closePdrQuickModal();
    });

    // Сброс счетчика теста
    $('btn-pdr-quick-reset-test')?.addEventListener('click', () => {
      pdrQuickTestSteps = 0;
      pdrQuickTestDist = 0;
      updatePdrQuickModalMetrics();
    });

    // Мастер 3 точек
    $('btn-pdr-quick-open-tri')?.addEventListener('click', () => {
      closePdrQuickModal();
      $('btn-open-triangle-calib')?.click();
    });

    $('pdr-quick-toggle-step-pill')?.addEventListener('change', (e) => {
      const val = e.target.checked;
      localStorage.setItem('wm_pdr_step_pill', val ? 'true' : 'false');
      const mainChk = $('toggle-pdr-step-pill');
      if (mainChk) mainChk.checked = val;
      if (window.WM && WM.setPdrStepPillEnabled) WM.setPdrStepPillEnabled(val);
      showToast(val ? '👣 Плашка шагов PDR включена' : '👣 Плашка шагов PDR выключена');
    });

    // Юстировка компаса
    $('btn-pdr-quick-open-compass')?.addEventListener('click', () => {
      closePdrQuickModal();
      if (window.openCompassAdjustModal) window.openCompassAdjustModal();
    });

    // Сегмент: Характер движения (Обычный / По прямой / Маневры)
    document.querySelectorAll('#pdr-quick-movement-segmented .pdr-quick-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#pdr-quick-movement-segmented .pdr-quick-seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const mov = btn.dataset.mov;
        if (WM.pdr) WM.pdr.setConfig({ movementType: mov });
        const mainMov = $('pdr-movement-type-select');
        if (mainMov) mainMov.value = mov;
        updatePdrQuickMovHint(mov);

        const titles = {
          straight: '🌲 Включён азимут «По прямой» (выход из леса)',
          chaotic: '🔄 Включён «Маневренный» режим (быстрые повороты)',
          normal: '🚶 Включён «Обычный» режим движения'
        };
        showToast(titles[mov] || 'Режим обновлён');
      });
    });

    // Ползунок шага
    const sliderStep = $('pdr-quick-step-slider');
    const valStep = $('pdr-quick-step-length-val');
    const applyStep = (cm) => {
      if (sliderStep) sliderStep.value = cm;
      if (valStep) valStep.textContent = cm + ' см';
      document.querySelectorAll('.pdr-quick-chip').forEach(ch => {
        ch.classList.toggle('active', parseInt(ch.dataset.step, 10) === cm);
      });
      if (WM.pdr) WM.pdr.setConfig({ baseStepLength: cm / 100 });
      // Синхронизируем главный слайдер в общих настройках
      const mainStepSlider = $('pdr-step-length-slider');
      const mainStepVal = $('pdr-step-length-val');
      if (mainStepSlider) mainStepSlider.value = cm;
      if (mainStepVal) mainStepVal.textContent = cm + ' см';
    };

    if (sliderStep) {
      sliderStep.addEventListener('input', (e) => {
        applyStep(parseInt(e.target.value, 10));
      });
    }

    $('btn-pdr-quick-step-minus')?.addEventListener('click', () => {
      const cur = parseInt(sliderStep.value, 10) || 75;
      applyStep(Math.max(40, cur - 5));
    });

    $('btn-pdr-quick-step-plus')?.addEventListener('click', () => {
      const cur = parseInt(sliderStep.value, 10) || 75;
      applyStep(Math.min(130, cur + 5));
    });

    document.querySelectorAll('.pdr-quick-chip').forEach(ch => {
      ch.addEventListener('click', () => {
        applyStep(parseInt(ch.dataset.step, 10));
      });
    });

    // Сегмент: В руке / В кармане
    document.querySelectorAll('#pdr-quick-carrying-segmented .pdr-quick-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#pdr-quick-carrying-segmented .pdr-quick-seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.mode;
        if (WM.pdr) WM.pdr.setConfig({ carryingMode: mode });
        const mainCarry = $('pdr-carrying-mode');
        if (mainCarry) mainCarry.value = mode;
        showToast(mode === 'pocket' ? '👖 Режим: В кармане (фильтрация маятника)' : '✋ Режим: В руке');
      });
    });

    // Сегмент: Чувствительность
    document.querySelectorAll('#pdr-quick-sensitivity-segmented .pdr-quick-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#pdr-quick-sensitivity-segmented .pdr-quick-seg-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const sens = btn.dataset.sens;
        if (WM.pdr) WM.pdr.setConfig({ sensitivity: sens });
        const mainSens = $('pdr-sensitivity-select');
        if (mainSens) mainSens.value = sens;
        updatePdrQuickSensHint(sens);
        showToast(`🎯 Чувствительность: ${btn.textContent.trim()}`);
      });
    });
  }

  function updateRaysBtnState() {
    const btn = $('btn-rays-toggle');
    if (!btn) return;
    const raysOn = !!infoHudConfig.rays;
    const miniOpen = !!isSkyMiniOpen;
    const circleOpen = isSkyCircleOpen();
    btn.classList.toggle('active', raysOn || miniOpen || circleOpen);
    btn.textContent = (miniOpen || circleOpen) ? '☀️' : '✨';
    if (circleOpen) {
      btn.title = 'Световой круг открыт (нажмите для закрытия)';
    } else if (miniOpen) {
      btn.title = 'Световой круг на экране (нажмите для скрытия)';
    } else if (raysOn) {
      btn.title = 'Азимуты включены (нажмите для светового круга на экране)';
    } else {
      btn.title = 'Азимуты Солнца и Луны';
    }
  }

  function toggleTopGetKeyBtn(forceShowBlocked = false) {
    const btn = $('btn-get-key-top');
    if (!btn) return;

    if (!uiVis.limit) {
      btn.hidden = true;
      return;
    }

    btn.classList.remove('warning-banner');

    const pool = WM.api.getPoolStatus();
    // Показываем плашку только если реально наступила блокировка/пауза по лимитам
    if (forceShowBlocked || pool.allBlocked) {
      btn.hidden = false;
      btn.innerHTML = '🔑 Лимит исчерпан · <u>Добавить ключ</u>';
    } else {
      btn.hidden = true;
    }
  }

  function updateSizeFilterTogglesState() {
    const isAuto = $('toggle-filter-auto-size') ? $('toggle-filter-auto-size').checked : true;
    const smallChk = $('toggle-filter-hide-small');
    const medChk = $('toggle-filter-hide-medium');
    const largeChk = $('toggle-filter-hide-large');
    const wrap = $('manual-size-filters-wrap');

    [smallChk, medChk, largeChk].forEach(chk => {
      if (chk) {
        chk.disabled = isAuto;
        const item = chk.closest('.toggle-item');
        if (item) {
          item.style.opacity = isAuto ? '0.45' : '1';
          item.style.pointerEvents = isAuto ? 'none' : 'auto';
        }
      }
    });

    if (wrap) {
      wrap.style.opacity = isAuto ? '0.45' : '1';
    }
  }

  function updateLimitHUD() {
    const badge = $('limit-badge');
    if (!badge) return;
    if (!uiVis.limit) {
      badge.hidden = true;
      return;
    }

    const pool = WM.api.getPoolStatus();
    let newText = '';
    let isDanger = false;
    let hasProblem = false;

    if (pool.allBlocked) {
      newText = `⏳ Пауза API: ${Math.ceil(pool.waitMs / 1000)} сек.`;
      isDanger = true;
      hasProblem = true;
      toggleTopGetKeyBtn(true);
    } else if (pool.isMaster) {
      // Безлимитный режим — проблем нет, плашку скрываем
      hasProblem = false;
      newText = '';
      toggleTopGetKeyBtn(false);
    } else {
      const stats = WM.api.getKeyStats(pool.key);
      if (stats.isBlocked) {
        newText = `⏳ Ключ заблокирован: ${Math.ceil(stats.waitMs / 1000)} с`;
        isDanger = true;
        hasProblem = true;
      } else if (stats.remaining <= 10) {
        newText = `🔑 Лимит: ${stats.remaining}/${stats.limit}`;
        isDanger = true;
        hasProblem = true;
      } else {
        hasProblem = false;
        newText = '';
      }
      toggleTopGetKeyBtn(false);
    }

    if (hasProblem && newText) {
      badge.hidden = false;
      const curText = (WM.i18n && WM.i18n.source) ? WM.i18n.source(badge) : badge.textContent;
      if (curText !== newText) {
        badge.textContent = newText;
      }
      badge.classList.toggle('danger', isDanger);
    } else {
      if (!badge.hidden) badge.hidden = true;
      if (badge.textContent !== '') badge.textContent = '';
      if (badge.classList.contains('danger')) badge.classList.remove('danger');
    }
  }

  function renderKeysUI() {
    const container = $('keys-list');
    container.textContent = '';
    $('keys-count').textContent = editingKeys.length;

    // Если список пуст — показываем, что активен встроенный мастер-ключ
    if (editingKeys.length === 0) {
      container.append(
        el('div', { 
          class: 'muted', 
          style: 'padding: 12px; font-size: 12px;', 
          text: 'Свои ключи не добавлены (используется встроенный безлимитный ключ)' 
        })
      );
      return;
    }

    editingKeys.forEach((k, idx) => {
      const stats = WM.api.getKeyStats(k);
      const isActive = idx === editingActiveIndex;

      let statText = `${stats.used}/100 за сутки`;
      if (stats.isBlocked) statText = `Блок (до сброса ${fmtTimer(stats.waitMs)})`;

      const row = el('div', { class: 'key-item' + (isActive ? ' active' : '') },
        el('div', {
          class: 'key-info',
          onclick: () => {
            editingActiveIndex = idx;
            renderKeysUI();
          }
        },
          el('span', { class: 'key-val', text: (isActive ? '● ' : '') + k }),
          el('span', { class: 'key-stats' + (stats.isBlocked ? ' warn' : ''), text: statText })
        ),
        el('div', { class: 'key-item-actions' },
          el('button', {
            class: 'key-action-btn',
            title: 'Редактировать ключ',
            text: '✏️',
            onclick: (e) => {
              e.stopPropagation();
              const updated = prompt('Редактирование API ключа:', k);
              if (updated !== null && updated.trim()) {
                editingKeys[idx] = updated.trim().toUpperCase();
                renderKeysUI();
              }
            }
          }),
          el('button', {
            class: 'key-action-btn',
            title: 'Удалить ключ',
            text: '✕',
            style: 'color:var(--danger);',
            onclick: (e) => {
              e.stopPropagation();
              // ТЕПЕРЬ МОЖНО УДАЛИТЬ ЛЮБОЙ КЛЮЧ, ВКЛЮЧАЯ ПОСЛЕДНИЙ
              editingKeys.splice(idx, 1);
              if (editingActiveIndex >= editingKeys.length) {
                editingActiveIndex = Math.max(0, editingKeys.length - 1);
              }
              renderKeysUI();
            }
          })
        )
      );
      container.append(row);
    });
  }

  function openKeysSettings() {
    $('btn-settings').click();
    const spoiler = $('spoiler-keys');
    if (spoiler) {
      spoiler.open = true;
      setTimeout(() => {
        spoiler.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        const input = $('new-key-input');
        if (input) input.focus();
      }, 150);
    }
  }

  function openInatSettings() {
    $('btn-settings').click();
    const spoiler = $('spoiler-inaturalist');
    if (spoiler) {
      spoiler.open = true;
      setTimeout(() => {
        spoiler.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 150);
    }
  }

  function openSharedMarkersSettings() {
    const btnSettings = $('btn-settings');
    if (btnSettings) btnSettings.click();
    const modal = $('modal');
    const spoiler = $('spoiler-shared-markers');
    if (modal && spoiler) {
      let parent = spoiler;
      while (parent && parent !== modal) {
        if (parent.tagName === 'DETAILS') parent.open = true;
        parent = parent.parentElement;
      }
      setTimeout(() => {
        spoiler.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 150);
    }
  }

  const RIGHT_DOCK_KEYS = [
    'rays', 'mode', 'measure', 'quickmeasure', 'polygons', 'marker',
    'location', 'trackrecord', 'gpsdist', 'motion', 'manualpdr',
    'precache', 'wakelock', 'theme'
  ];

  const RIGHT_DOCK_PRESETS = [
    {
      id: 'minimal',
      icon: '🪶',
      title: 'Минимум',
      desc: 'Только GPS и тема',
      buttons: ['location', 'theme']
    },
    {
      id: 'viewer',
      icon: '🗺️',
      title: 'Обзор карты',
      desc: 'Азимуты, режим, линейка, GPS, загрузка',
      buttons: ['rays', 'mode', 'measure', 'location', 'precache', 'theme']
    },
    {
      id: 'hike',
      icon: '🥾',
      title: 'Поход / Трек',
      desc: 'GPS, трек, шагомер, до GPS, экран',
      buttons: ['mode', 'location', 'trackrecord', 'gpsdist', 'motion', 'manualpdr', 'precache', 'wakelock', 'theme']
    },
    {
      id: 'field',
      icon: '🌲',
      title: 'Без GPS / Ночь',
      desc: 'Азимуты, PDR, трек, до GPS, экран',
      buttons: ['rays', 'location', 'trackrecord', 'gpsdist', 'manualpdr', 'wakelock', 'theme']
    },
    {
      id: 'measure',
      icon: '📐',
      title: 'Замеры и метки',
      desc: 'Линейки, полигоны, метки, режим',
      buttons: ['mode', 'measure', 'quickmeasure', 'polygons', 'marker', 'location', 'theme']
    },
    {
      id: 'all',
      icon: '🎛️',
      title: 'Все кнопки',
      desc: 'Все 14 кнопок справа внизу',
      buttons: RIGHT_DOCK_KEYS
    }
  ];

  function updateRightDockPresetsUI() {
    const wrap = $('ui-right-dock-presets');
    if (!wrap) return;
    const currentState = {};
    RIGHT_DOCK_KEYS.forEach(k => {
      const chk = k === 'manualpdr'
        ? ($('toggle-ui-manualpdr-vis') || $('toggle-ui-manualpdr'))
        : $('toggle-ui-' + k);
      currentState[k] = chk ? chk.checked : (uiVis[k] !== false);
    });

    wrap.querySelectorAll('.ui-dock-preset-btn').forEach(btn => {
      const p = RIGHT_DOCK_PRESETS.find(x => x.id === btn.dataset.presetId);
      if (!p) return;
      const pSet = new Set(p.buttons);
      const matches = RIGHT_DOCK_KEYS.every(k => currentState[k] === pSet.has(k));
      btn.classList.toggle('active', matches);
    });
  }

  function applyRightDockPreset(preset) {
    if (!preset) return;
    const enabledSet = new Set(preset.buttons);
    RIGHT_DOCK_KEYS.forEach(k => {
      const val = enabledSet.has(k);
      uiVis[k] = val;
      const chk = $('toggle-ui-' + k);
      if (chk) chk.checked = val;
      if (k === 'manualpdr' && $('toggle-ui-manualpdr-vis')) {
        $('toggle-ui-manualpdr-vis').checked = val;
      }
    });
    applyUIVisibility();
    updateRightDockPresetsUI();
    if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
      WM.appProfiles.notifyUserModified();
    }
    showToast(`${preset.icon} Пресет кнопок: «${preset.title}» (${preset.buttons.length} шт.)`);
  }

  function initRightDockPresetsUI() {
    const wrap = $('ui-right-dock-presets');
    if (!wrap) return;
    if (!wrap._inited) {
      wrap._inited = true;
      wrap.textContent = '';
      RIGHT_DOCK_PRESETS.forEach(p => {
        const btn = el('button', {
          type: 'button',
          class: 'ui-dock-preset-btn',
          'data-preset-id': p.id,
          title: `${p.title}: ${p.desc}`,
          onclick: () => applyRightDockPreset(p)
        },
          el('span', { class: 'ui-dock-preset-icon', text: p.icon }),
          el('div', { class: 'ui-dock-preset-text' },
            el('span', { class: 'ui-dock-preset-title', text: p.title }),
            el('span', { class: 'ui-dock-preset-sub', text: p.desc })
          )
        );
        wrap.append(btn);
      });

      RIGHT_DOCK_KEYS.forEach(k => {
        const ids = k === 'manualpdr'
          ? ['toggle-ui-manualpdr-vis', 'toggle-ui-manualpdr']
          : ['toggle-ui-' + k];
        ids.forEach(id => {
          const chk = $(id);
          if (chk) {
            chk.addEventListener('change', updateRightDockPresetsUI);
          }
        });
      });
    }
    updateRightDockPresetsUI();
  }
  function openWikimapiaStyleSettings(section) {
    const btnSettings = $('btn-settings');
    if (btnSettings) btnSettings.click();

    const modal = $('modal');
    if (!modal) return;

    let spoiler = $('spoiler-wikimapia-style');
    if (!spoiler) {
      const summaries = modal.querySelectorAll('details > summary');
      for (const s of summaries) {
        const rawSummary = (WM.i18n && WM.i18n.source) ? WM.i18n.source(s) : s.textContent;
        if (rawSummary && rawSummary.includes('Стилизация контуров')) {
          spoiler = s.parentElement;
          break;
        }
      }
    }

    if (spoiler) {
      let parent = spoiler;
      while (parent && parent !== modal) {
        if (parent.tagName === 'DETAILS') parent.open = true;
        parent = parent.parentElement;
      }

      setTimeout(() => {
        let scrollTarget = spoiler;
        if (section === 'raster') {
          const rastInput = $('rast-tint-enabled');
          const rastGroup = rastInput ? rastInput.closest('.style-group') : null;
          if (rastGroup) scrollTarget = rastGroup;
        }
        scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }
  }

  // Извлечение всех доступных языков из availableLanguages объекта Wikimapia
  function extractAvailableLanguages(detail, selectedLang = 'ru') {
    const res = new Map();

    const addLang = (iso, nativeName, langName, slug, url) => {
      if (!iso) return;
      const lower = String(iso).toLowerCase();
      const flag = LANG_FLAGS[lower] || '🌐';
      const label = nativeName || langName || lower.toUpperCase();
      res.set(lower, {
        iso: lower,
        name: `${flag} ${label}`,
        rawName: label,
        slug: slug || '',
        url: url || ''
      });
    };

    // Всегда базово гарантируем русский язык
    addLang('ru', 'Русский', 'Russian');

    if (detail) {
      if (detail.language_iso) {
        addLang(detail.language_iso, detail.native_name, detail.language_name);
      }

      const rawLangs = detail.availableLanguages || detail.available_languages || detail.translate;
      if (rawLangs && typeof rawLangs === 'object') {
        const entries = Array.isArray(rawLangs)
          ? rawLangs.map(v => [v && (v.language_iso || v.iso || v.shortcut), v])
          : Object.entries(rawLangs);

        for (const [key, item] of entries) {
          if (!item && !key) continue;
          let iso = key;
          let nativeName = '';
          let langName = '';
          let slug = '';
          let url = '';

          if (item && typeof item === 'object') {
            iso = item.language_iso || item.shortcut || item.iso || key;
            nativeName = item.native_name || '';
            langName = item.lang_name || item.language_name || item.name || '';
            slug = item.object_local_slug || '';
            url = item.object_url || '';
          } else if (typeof item === 'string') {
            langName = item;
          }

          if (iso) {
            addLang(iso, nativeName, langName, slug, url);
          }
        }
      }
    }

    if (selectedLang && !res.has(selectedLang.toLowerCase())) {
      addLang(selectedLang, null, selectedLang.toUpperCase());
    }

    // Умная сортировка: активный язык и RU первыми, затем EN, остальные по алфавиту
    const curIso = (selectedLang || 'ru').toLowerCase();
    const sorted = Array.from(res.values()).sort((a, b) => {
      if (a.iso === curIso) return -1;
      if (b.iso === curIso) return 1;
      if (a.iso === 'ru') return -1;
      if (b.iso === 'ru') return 1;
      if (a.iso === 'en') return -1;
      if (b.iso === 'en') return 1;
      return a.rawName.localeCompare(b.rawName);
    });

    return sorted;
  }

  function renderLangsUI() {
    const container = $('sheet-langs');
    if (!container) return;
    container.textContent = '';
    if (!cur) return;

    const curIso = (cur.lang || (cur.detail && cur.detail.language_iso) || 'ru').toLowerCase();
    const langs = (cur.availableLanguages && cur.availableLanguages.length)
      ? cur.availableLanguages
      : extractAvailableLanguages(cur.detail, curIso);

    // Если доступен только 1 язык (или вообще нет переводов), скрываем блок
    if (langs.length <= 1 && !cur.loadingLang) {
      container.style.display = 'none';
      return;
    }
    container.style.display = 'flex';

    langs.forEach(l => {
      const isAct = l.iso === curIso;
      const isLoading = cur.loadingLang === l.iso;
      const chip = el('button', {
        class: 'lang-chip' + (isAct ? ' active' : ''),
        text: l.name + (isLoading ? ' ⏳' : ''),
        title: `Переключить описание на ${l.rawName}`,
        onclick: () => switchLanguage(l.iso)
      });
      container.append(chip);
    });
  }

  function switchLanguage(targetLang) {
    if (!cur || !cur.obj) return;
    const curIso = (cur.lang || (cur.detail && cur.detail.language_iso) || 'ru').toLowerCase();
    if (curIso === targetLang && cur.detail && !cur.loadingLang) return;

    abortPlaceRevalidation();
    cur.lang = targetLang;
    cur.loadingLang = targetLang;
    renderLangsUI();
    load(cur.obj, targetLang);
  }

  function getWmSpaUrl(obj, action = 'view', lang = 'ru') {
    if (!obj || !obj.bbox) return 'https://wikimapia.org/';
    const coords = getCentroidCoords(obj);
    const zoom = Math.max(WM.map ? Math.round(WM.map.getZoom()) : 15, 14);
    const lngParam = (lang === 'ru') ? '1' : lang;

    let showPath = '';
    switch (action) {
      case 'edit':
        // Окно редактирования контура и параметров
        showPath = `/object/edit/?lng=${lngParam}&object_type=1&id=${obj.id}`;
        break;
      case 'history':
        // Полная история правок с авторами и датами
        showPath = `/object/history/list/?object_type=1&id=${obj.id}&lng=${lang}`;
        break;
      case 'comment':
      case 'view':
      default:
        // Интерактивная карточка с формой добавления комментария
        showPath = `/${obj.id}/${lang}/`;
        break;
    }

    return `https://wikimapia.org/#lang=${lang}&lat=${coords.lat}&lon=${coords.lon}&z=${zoom}&m=w&show=${showPath}`;
  }

  function renderWmCardAuthBar(obj, curLang) {
    const writeApi = WM.wmWrite;
    if (!writeApi) return null;
    const isAuth = writeApi.isAuthenticated();
    const sess = writeApi.getSession();

    const bar = el('div', { class: 'wm-auth-bar' });
    if (isAuth) {
      bar.append(
        el('div', { class: 'wm-auth-bar-info' },
          el('span', { class: 'wm-auth-bar-user', text: `👤 ${sess.username || ('uid ' + sess.uid)}` }),
          el('small', { class: 'wm-auth-bar-sub', text: 'Можно добавлять фото и отзывы прямо здесь' })
        ),
        el('div', { class: 'wm-auth-bar-btns' },
          el('button', {
            type: 'button',
            class: 'btn btn-secondary wm-auth-mini-btn',
            text: '📷 Фото',
            onclick: () => { tab = 'photos'; renderBody(); }
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-secondary wm-auth-mini-btn',
            text: '💬 Отзыв',
            onclick: () => { tab = 'comments'; renderBody(); }
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-secondary wm-auth-mini-btn js-wm-log-btn',
            'data-compact': '1',
            title: 'Логи запросов и диагностика',
            text: '📋',
            onclick: () => writeApi.openLogModal && writeApi.openLogModal()
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-danger-outline wm-auth-mini-btn',
            title: 'Выйти из аккаунта Wikimapia',
            text: 'Выйти',
            onclick: () => {
              writeApi.clearSession();
              showToast('🚪 Вы вышли из аккаунта Wikimapia');
              renderBody();
            }
          })
        )
      );
    } else {
      bar.append(
        el('div', { class: 'wm-auth-bar-info' },
          el('span', { class: 'wm-auth-bar-user', text: '🔐 Аккаунт Wikimapia' }),
          el('small', { class: 'wm-auth-bar-sub', text: 'Войдите, чтобы загружать фото и писать отзывы в приложении' })
        ),
        el('div', { class: 'wm-auth-bar-btns' },
          el('button', {
            type: 'button',
            class: 'btn btn-secondary wm-auth-mini-btn js-wm-log-btn',
            'data-compact': '1',
            title: 'Логи запросов и диагностика',
            text: '📋',
            onclick: () => writeApi.openLogModal && writeApi.openLogModal()
          }),
          el('button', {
            type: 'button',
            class: 'btn btn-primary wm-auth-mini-btn',
            text: 'Войти',
            onclick: () => writeApi.openLoginModal(() => renderBody())
          })
        )
      );
    }
    return bar;
  }

  function renderInfo(body, o, d) {
    const authBar = renderWmCardAuthBar(o, (cur && cur.lang) || 'ru');
    if (authBar) body.append(authBar);

    const isBusyLoading = !!(cur && cur.loadingLang);
    if (isBusyLoading) {
      body.append(el('div', { class: 'wm-upload-status is-busy', style: 'margin-bottom: 10px;' },
        el('span', { class: 'wm-inline-spinner' }),
        el('span', { text: d ? `Загрузка перевода (${cur.loadingLang.toUpperCase()})…` : 'Загрузка данных объекта Wikimapia…' })
      ));
    }

    const descText = (d && d.description) || (d ? 'Описание отсутствует.' : '');
    if (descText) {
      body.append(el('p', { class: 'desc' }, createLinkifiedFragment(descText)));
    }
    
    const rawTags = list(d && d.tags).filter(t => t && (t.title || t.name));
    if (rawTags.length) {
      const activeTag = (WM.view && WM.view.getActiveTag) ? WM.view.getActiveTag() : null;
      const tagChips = rawTags.map(t => {
        const title = t.title || t.name;
        const id = t.id || null;
        const isActive = activeTag && (activeTag.title === title || (id && activeTag.id === id));
        return el('button', {
          class: 'tag-btn' + (isActive ? ' active' : ''),
          title: `Подсветить все «${title}»`,
          onclick: (e) => {
            e.stopPropagation();
            if (WM.view && WM.view.toggleTagFilter) {
              WM.view.toggleTagFilter({ id, title });
            }
            renderBody();
          }
        }, el('span', { text: '🏷️ ' + title }));
      });
      body.append(el('div', { class: 'tags' }, tagChips));
    }

    const loc = d && d.location, parts = [];
    if (loc) ['country', 'state', 'city', 'place', 'street', 'housenumber'].forEach(k => { 
      if (typeof loc[k] === 'string' && loc[k]) parts.push(loc[k]); 
    });
    if (parts.length) body.append(el('p', { class: 'row' }, el('b', { text: 'Адрес: ' }), parts.join(', ')));

    const coords = getCentroidCoords(o);
    const coordStr = `${coords.lat}, ${coords.lon}`;
    const titleEncoded = encodeURIComponent(o.title || 'Wikimapia Point');
    const geoUri = `geo:${coords.lat},${coords.lon}?q=${coords.lat},${coords.lon}(${titleEncoded})`;
    const yandexUrl = `https://yandex.ru/maps/?pt=${coords.lon},${coords.lat}&z=17&l=map`;
    const googleUrl = `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lon}`;
    
    const curLang = (cur && cur.lang) || 'ru';
    
    // Прямой URL на Wikimapia с учетом активного языка
    let wmUrl = '';
    if (d && d.availableLanguages && d.availableLanguages[curLang] && d.availableLanguages[curLang].object_url) {
      wmUrl = safeUrl(d.availableLanguages[curLang].object_url);
    } else {
      const baseRawUrl = safeUrl((d && (d.urlhtml || d.url)) || o.url);
      if (baseRawUrl) {
        wmUrl = baseRawUrl.replace(/(wikimapia\.org\/\d+\/)[a-z]{2,3}(\/|$)/i, `$1${curLang}$2`);
      } else {
        wmUrl = getWmSpaUrl(o, 'view', curLang);
      }
    }

    
    const wmViewUrl = getWmSpaUrl(o, 'view', curLang);
    const wmEditUrl = getWmSpaUrl(o, 'edit', curLang);
    const wmHistoryUrl = getWmSpaUrl(o, 'history', curLang);

    const navButtons = [
      el('a', { class: 'action-card-btn primary', href: geoUri, text: '🧭 В Навигатор' }),
      el('a', { class: 'action-card-btn', href: yandexUrl, target: '_blank', rel: 'noopener noreferrer', text: '🟡 Яндекс Карты' }),
      el('a', { class: 'action-card-btn', href: googleUrl, target: '_blank', rel: 'noopener noreferrer', text: '🔵 Google Maps' }),
      el('a', { class: 'action-card-btn', href: wmViewUrl, target: '_blank', rel: 'noopener noreferrer', text: '🌐 Wikimapia ↗' }),
      el('button', {
        type: 'button',
        class: 'action-card-btn edit-btn',
        title: 'Редактировать название, описание, категории, адрес и контур в приложении',
        text: (!d && cur && cur.loadingLang) ? '✏️ Редактировать ⏳' : '✏️ Редактировать',
        onclick: () => openPlaceEditor({
          mode: 'edit',
          obj: o,
          detail: (cur && cur.obj.id === o.id && cur.detail) ? cur.detail : d,
          lang: curLang
        })
      }),
      el('button', {
        type: 'button',
        class: 'action-card-btn',
        title: 'Создать новый дочерний объект внутри этого объекта/здания',
        text: (d && d.is_building) || o.is_building ? '🏢 Объект внутри' : '➕ Дочерний объект',
        onclick: () => openPlaceEditor({
          mode: 'create',
          geomType: 'parent',
          parentId: o.id,
          parentTitle: (d && d.title) || o.title || `#${o.id}`,
          lat: Number(coords.lat),
          lon: Number(coords.lon),
          lang: curLang
        })
      }),
      el('a', {
        class: 'action-card-btn history-btn',
        href: wmHistoryUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        title: 'Посмотреть историю правок объекта',
        text: '📜 История правок ↗'
      }),
      el('a', {
        class: 'action-card-btn',
        href: wmEditUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        title: 'Открыть веб-редактор на Wikimapia',
        text: '✏️ На сайте ↗'
      })
    ];

    // Кнопка-ссылка на Википедию, если она есть у объекта
    const wikiUrl = safeUrl(d && d.wikipedia);
    if (wikiUrl) {
      navButtons.push(
        el('a', {
          class: 'action-card-btn wiki-btn',
          href: wikiUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: 'Открыть статью в Википедии',
          text: '📖 Википедия ↗'
        })
      );
    }

    const actionBlock = el('div', { class: 'card-action-block' },
      el('div', {
        class: 'coords-card',
        title: 'Нажмите, чтобы скопировать координаты',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(coordStr);
            showToast(`📋 Координаты скопированы: ${coordStr}`);
          } catch (e) {
            showToast(`Координаты: ${coordStr}`);
          }
        }
      },
        el('div', { class: 'coords-meta' },
          el('span', { class: 'coords-label', text: 'Координаты центра' }),
          el('span', { class: 'coords-val', text: coordStr })
        ),
        el('span', { class: 'coords-copy-badge', text: '📋 Скопировать' })
      ),
      el('div', { class: 'nav-actions-grid' }, navButtons)
    );

    body.append(actionBlock);

    const PRESETS = ['#ef4444', '#f97316', '#eab308', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
    const colorCard = el('div', { class: 'card-color-mark' });

    function renderColorPalette() {
      colorCard.textContent = '';
      const hasCustom = !!o.customColor;

      const header = el('div', { class: 'color-mark-header' },
        el('span', { text: hasCustom ? '🎨 Цветная метка объекта:' : '🎨 Пометить объект цветом:' }),
        hasCustom ? el('button', {
          class: 'color-mark-clear-btn',
          title: 'Сбросить цвет метки',
          onclick: (e) => {
            e.stopPropagation();
            delete o.customColor;
            if (WM.cache && WM.cache.setCustomColor) WM.cache.setCustomColor(o.id, null);
            if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(o.id);
            renderColorPalette();
            showToast('Цветовая метка удалена');
          }
        }, el('span', { text: '✕ Сбросить' })) : null
      );

      const palette = el('div', { class: 'color-palette-row' });
      PRESETS.forEach(c => {
        const isAct = o.customColor && o.customColor.toLowerCase() === c.toLowerCase();
        const btn = el('button', {
          class: 'color-palette-chip' + (isAct ? ' active' : ''),
          style: `background-color: ${c};`,
          title: `Выбрать цвет ${c}`,
          onclick: (e) => {
            e.stopPropagation();
            o.customColor = c;
            if (WM.cache && WM.cache.setCustomColor) WM.cache.setCustomColor(o.id, c);
            if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(o.id);
            renderColorPalette();
            showToast('🎨 Объект помечен цветом!');
          }
        });
        palette.append(btn);
      });

      const pickerWrap = el('label', {
        class: 'color-palette-custom',
        title: 'Выбрать произвольный цвет'
      },
        el('span', { text: '🌈' }),
        el('input', {
          type: 'color',
          value: o.customColor || '#3b82f6',
          onchange: (e) => {
            const chosen = e.target.value;
            o.customColor = chosen;
            if (WM.cache && WM.cache.setCustomColor) WM.cache.setCustomColor(o.id, chosen);
            if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(o.id);
            renderColorPalette();
            showToast('🎨 Объект помечен цветом!');
          }
        })
      );
      palette.append(pickerWrap);

      colorCard.append(header, palette);
    }

    renderColorPalette();
    body.append(colorCard);
  }

  const PHOTO_DL_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>';

  let wmPhotoProxyPreferred = false;

  function isWikimapiaAssetUrl(rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return host === 'wikimapia.org' || host.endsWith('.wikimapia.org');
    } catch (e) {
      return false;
    }
  }

  function shouldPreferWmPhotoProxy() {
    const mode = WM.api ? WM.api.netMode : 'auto';
    if (mode === 'direct') return false;
    if (mode === 'proxy') return true;
    if (wmPhotoProxyPreferred) return true;
    if (WM.api && typeof WM.api.getLastRoute === 'function' && WM.api.getLastRoute() === 'yandex') {
      return true;
    }
    return false;
  }

  function getWmPhotoUrl(rawUrl, forceProxy = false) {
    const clean = safeUrl(rawUrl);
    if (!clean) return '';
    if (!forceProxy && !shouldPreferWmPhotoProxy()) return clean;
    if (isWikimapiaAssetUrl(clean) && WM.api && typeof WM.api.proxyUrl === 'function') {
      return WM.api.proxyUrl(clean);
    }
    return clean;
  }

  function attachWmImgFallback(imgEl, rawUrl, onGiveUp = null, allowStallFallback = false) {
    if (!imgEl || !rawUrl) return imgEl;
    const canProxy = isWikimapiaAssetUrl(rawUrl) && (!WM.api || WM.api.netMode !== 'direct') && WM.api && typeof WM.api.proxyUrl === 'function';
    let stallTimer = null;

    const tryProxy = () => {
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      if (!canProxy || imgEl.dataset.wmProxyTried === '1') {
        if (typeof onGiveUp === 'function') onGiveUp(imgEl);
        return;
      }
      const proxied = getWmPhotoUrl(rawUrl, true);
      if (!proxied || proxied === imgEl.src) {
        if (typeof onGiveUp === 'function') onGiveUp(imgEl);
        return;
      }
      imgEl.dataset.wmProxyTried = '1';
      wmPhotoProxyPreferred = true;
      imgEl.src = proxied;
    };

    const prevOnLoad = imgEl.onload;
    const prevOnError = imgEl.onerror;

    imgEl.onload = (e) => {
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      if (typeof prevOnLoad === 'function') prevOnLoad(e);
    };

    imgEl.onerror = (e) => {
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      if (canProxy && imgEl.dataset.wmProxyTried !== '1') {
        tryProxy();
        return;
      }
      if (typeof prevOnError === 'function') prevOnError(e);
      else if (typeof onGiveUp === 'function') onGiveUp(imgEl);
    };

    if (allowStallFallback && canProxy && !shouldPreferWmPhotoProxy()) {
      stallTimer = setTimeout(() => {
        if (!imgEl.complete || imgEl.naturalWidth === 0) {
          tryProxy();
        }
      }, 4500);
    }
    return imgEl;
  }

  function getPhotoDownloadUrl(p) {
    if (!p) return '';
    return safeUrl(
      p['1280_url'] || p.big_url || p.large_url || p['960_url'] ||
      p.url || p.thumbnailRetina_url || p.thumbnail_url
    );
  }

  async function fetchImageBlobWithFallback(url) {
    const yandexUrl = (isWikimapiaAssetUrl(url) && (!WM.api || WM.api.netMode !== 'direct') && WM.api && typeof WM.api.proxyUrl === 'function')
      ? WM.api.proxyUrl(url)
      : '';
    const candidates = (shouldPreferWmPhotoProxy() && yandexUrl)
      ? [
          yandexUrl,
          url,
          `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
          `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
          `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`
        ]
      : [
          url,
          ...(yandexUrl ? [yandexUrl] : []),
          `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
          `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
          `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`
        ];
    for (const candidate of candidates) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 12000);
      try {
        const res = await fetch(candidate, { signal: ctl.signal });
        if (!res.ok) continue;
        const blob = await res.blob();
        if (!blob || blob.size < 256) continue;
        if (blob.type && blob.type.includes('text/html')) continue;
        return blob;
      } catch (e) {
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  async function downloadPhoto(p, btnEl = null, objId = null, idx = 0) {
    const url = getPhotoDownloadUrl(p);
    if (!url) {
      showToast('⚠️ Нет ссылки на фото');
      return;
    }
    if (btnEl && btnEl.dataset.downloading === '1') return;

    if (btnEl) {
      btnEl.dataset.downloading = '1';
      btnEl.classList.add('is-loading');
    }

    try {
      const blob = await fetchImageBlobWithFallback(url);
      if (blob) {
        let ext = 'jpg';
        const urlExt = url.match(/\.(jpe?g|png|webp|gif)(?:$|\?)/i);
        if (blob.type === 'image/png') ext = 'png';
        else if (blob.type === 'image/webp') ext = 'webp';
        else if (blob.type === 'image/gif') ext = 'gif';
        else if (urlExt) ext = urlExt[1].toLowerCase() === 'jpeg' ? 'jpg' : urlExt[1].toLowerCase();

        const photoId = p.id || p.photo_id || (idx + 1);
        const filename = objId ? `wm-${objId}-photo-${photoId}.${ext}` : `photo-${photoId}.${ext}`;
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
        showToast('✅ Фото сохранено');
        return;
      }

      if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === 'function') {
        window.AndroidBridge.openExternalUrl(url);
        showToast('🌐 Открыто для сохранения в браузере');
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
        showToast('⚠️ CORS блокирует прямое сохранение — фото открыто в новой вкладке', 3000);
      }
    } catch (e) {
      showToast('⚠️ Ошибка скачивания фото');
    } finally {
      if (btnEl) {
        delete btnEl.dataset.downloading;
        btnEl.classList.remove('is-loading');
      }
    }
  }

  let lbLoadToken = 0;
  const lbPreloadRing = [];

  function preloadLbNeighbor(idx) {
    if (!lb.list || lb.list.length <= 1) return;
    const normIdx = (idx + lb.list.length) % lb.list.length;
    const p = lb.list[normIdx];
    const url = getWmPhotoUrl(getPhotoDownloadUrl(p));
    if (!url) return;
    const pre = new Image();
    pre.decoding = 'async';
    pre.src = url;
    lbPreloadRing.push(pre);
    if (lbPreloadRing.length > 4) lbPreloadRing.shift();
  }

  function showLbPhoto(index) {
    if (!lb.list || !lb.list.length) return;
    lb.i = (index + lb.list.length) % lb.list.length;
    const token = ++lbLoadToken;
    resetLbTransform();
    const p = lb.list[lb.i];

    const img = $('lb-img');
    const loader = $('lb-loader');
    const rawTargetUrl = getPhotoDownloadUrl(p);
    const rawThumbUrl = safeUrl(p.thumbnailRetina_url || p.thumbnail_url || p['960_url'] || p.big_url);
    const targetUrl = getWmPhotoUrl(rawTargetUrl);
    const thumbUrl = getWmPhotoUrl(rawThumbUrl);

    if (img) {
      img.decoding = 'async';
      img.classList.remove('lb-interacting');
      img.onload = null;
      img.onerror = null;

      const probe = new Image();
      probe.decoding = 'async';
      probe.src = targetUrl;

      if (probe.complete && probe.naturalWidth > 0) {
        if (loader) loader.hidden = true;
        img.classList.remove('loading');
        img.src = targetUrl;
        preloadLbNeighbor(lb.i + 1);
        preloadLbNeighbor(lb.i - 1);
      } else {
        if (loader) loader.hidden = false;
        let hasThumbPreview = false;
        if (thumbUrl && thumbUrl !== targetUrl) {
          const tProbe = new Image();
          tProbe.src = thumbUrl;
          if (tProbe.complete && tProbe.naturalWidth > 0) {
            img.src = thumbUrl;
            img.classList.remove('loading');
            hasThumbPreview = true;
          }
        }
        if (!hasThumbPreview) {
          img.classList.add('loading');
        }

        let probeStallTimer = null;
        const tryProbeProxyFallback = () => {
          if (probeStallTimer) { clearTimeout(probeStallTimer); probeStallTimer = null; }
          if (token !== lbLoadToken || probe._wmProxyTried) return false;
          if (!isWikimapiaAssetUrl(rawTargetUrl) || (WM.api && WM.api.netMode === 'direct') || !WM.api || typeof WM.api.proxyUrl !== 'function') {
            return false;
          }
          const proxiedTarget = getWmPhotoUrl(rawTargetUrl, true);
          if (!proxiedTarget || proxiedTarget === probe.src) return false;
          probe._wmProxyTried = true;
          wmPhotoProxyPreferred = true;
          probe.src = proxiedTarget;
          return true;
        };

        probe.onload = () => {
          if (probeStallTimer) { clearTimeout(probeStallTimer); probeStallTimer = null; }
          if (token !== lbLoadToken) return;
          img.src = probe.src || targetUrl;
          img.classList.remove('loading');
          if (loader) loader.hidden = true;
          preloadLbNeighbor(lb.i + 1);
          preloadLbNeighbor(lb.i - 1);
        };
        probe.onerror = () => {
          if (tryProbeProxyFallback()) return;
          if (token !== lbLoadToken) return;
          if (loader) loader.hidden = true;
          img.classList.remove('loading');
          if (!hasThumbPreview) img.src = probe.src || targetUrl;
        };

        if (!shouldPreferWmPhotoProxy() && isWikimapiaAssetUrl(rawTargetUrl) && (!WM.api || WM.api.netMode !== 'direct')) {
          probeStallTimer = setTimeout(() => {
            if (token === lbLoadToken && (!probe.complete || probe.naturalWidth === 0)) {
              tryProbeProxyFallback();
            }
          }, 4500);
        }
      }
    }

    // Подробная подпись в лайтбоксе с автором, датой и порядковым номером
    const author = p.user_name || p.last_user_name || '';
    const dateStr = p.time ? fmtDate(p.time) : (p.time_str || '');
    const metaParts = [`${lb.i + 1} / ${lb.list.length}`];
    if (author) metaParts.push(`👤 ${author}`);
    if (dateStr) metaParts.push(`📅 ${dateStr}`);

    $('lb-cap').textContent = metaParts.join('  ·  ');

    const hasMultiple = lb.list.length > 1;
    const prevBtn = $('lb-prev');
    const nextBtn = $('lb-next');
    if (prevBtn) prevBtn.hidden = !hasMultiple;
    if (nextBtn) nextBtn.hidden = !hasMultiple;
  }

  function openLightbox(index) {
    showLbPhoto(index);
    $('lightbox').hidden = false;
    pushHistoryState('lightbox');
  }

  WM.ui.openLightbox = function(photosList, startIndex = 0) {
    if (!Array.isArray(photosList) || !photosList.length) return;
    lb.list = photosList;
    openLightbox(startIndex);
  };

  function closeLightbox(syncHistory = true) {
    lbLoadToken++;
    const lbEl = $('lightbox');
    if (lbEl) lbEl.hidden = true;
    const loader = $('lb-loader');
    if (loader) loader.hidden = true;
    const img = $('lb-img');
    if (img) img.classList.remove('lb-interacting');
    resetLbTransform();
    if (syncHistory) clearHistoryState('lightbox', cur ? 'sheet' : null);
  }



  function extractLocAddress(loc) {
    const l = (loc && typeof loc === 'object') ? loc : {};
    const streetObj = (l.street && typeof l.street === 'object') ? l.street : null;
    const streetName = typeof l.street === 'string'
      ? l.street
      : (streetObj ? String(streetObj.title || streetObj.name || '') : '');
    const rawStId = l.street_id != null ? l.street_id : (streetObj && streetObj.id != null ? streetObj.id : '');
    const streetId = (rawStId !== '' && rawStId != null && String(rawStId) !== '0') ? String(rawStId) : '';
    const buildingNumber = String(l.housenumber || l.building_number || l.house_number || l.house_num || l.address_number || '');
    return {
      streetId,
      streetName: streetName.trim(),
      buildingNumber: buildingNumber.trim()
    };
  }

  function extractDetailWebsite(detail) {
    if (!detail || typeof detail !== 'object') return '';
    const direct = String(detail.website || (detail.edit && detail.edit.website) || '').trim();
    if (direct) return direct;
    const rawUrl = String(detail.url || '').trim();
    if (rawUrl && !/wikimapia\.org\//i.test(rawUrl)) return rawUrl;
    return '';
  }

  function getDetailEditProtectionNote(detail) {
    if (!detail || typeof detail !== 'object') return '';
    const ed = (detail.edit && typeof detail.edit === 'object') ? detail.edit : {};
    if (detail.is_deleted === 1 || detail.is_deleted === '1' || detail.is_deleted === true || ed.is_deleted === 1 || ed.deleted === true) {
      return '⚠️ Объект помечен как удалённый на Wikimapia — редактирование может быть отклонено.';
    }
    if (
      detail.is_protected === 1 || detail.is_protected === '1' || detail.is_protected === true ||
      ed.is_protected === 1 || ed.is_protected === true || ed.protected === true ||
      ed.can_edit === false || ed.can_edit === 0 || ed.can_edit === '0'
    ) {
      return '⚠️ Объект защищён от редактирования — изменения могут быть отклонены для вашего уровня доступа.';
    }
    return '';
  }

  function extractDetailTags(rawTags) {
    return list(rawTags)
      .filter(t => t && (t.id != null || t.tag_id != null || t.category_id != null || t.title || t.name))
      .map(t => ({
        id: Number(t.id ?? t.tag_id ?? t.category_id) || null,
        title: String(t.title || t.name || `#${t.id || t.tag_id || t.category_id}`).trim()
      }));
  }

  function buildEditPayloadFromDetail(obj, detail, lang = 'ru') {
    const loc = (detail && detail.location) || {};
    const addr = extractLocAddress(loc);
    const rawPoly = (detail && (detail.polygon || loc.polygon)) || null;
    let polygon = null;
    if (Array.isArray(rawPoly) && rawPoly.length >= 3) {
      polygon = rawPoly.map(p => ({ lat: Number(p.y), lng: Number(p.x) }));
    } else if (obj && Array.isArray(obj.pts) && obj.pts.length >= 3) {
      polygon = obj.pts.map(p => ({ lat: Number(p[0]), lng: Number(p[1]) }));
    }

    const rawTags = list(detail && (detail.tags || detail.categories));
    const tagsIds = rawTags
      .map(t => Number(t && (t.id ?? t.tag_id ?? t.category_id)))
      .filter(n => isFinite(n) && n > 0);

    const payload = {
      place_id: obj ? obj.id : 0,
      language: lang || (detail && detail.language_iso) || 'ru',
      title: (detail && detail.title) || (obj && obj.title) || '',
      description: (detail && detail.description) || '',
      polygon,
      tags_ids: tagsIds,
      is_building: (detail && detail.is_building !== undefined) ? !!Number(detail.is_building) : !!(obj && obj.is_building),
      street_id: addr.streetId,
      street_name: addr.streetName,
      building_number: addr.buildingNumber,
      wikipedia: (detail && detail.wikipedia) || ''
    };
    if (detail && detail.parent_id && Number(detail.parent_id) > 0) {
      payload.parent_id = Number(detail.parent_id);
    }
    return payload;
  }

  function renderPhotos(body, d) {
    const curLang = (cur && cur.lang) || 'ru';
    const obj = cur && cur.obj ? cur.obj : null;
    const writeApi = WM.wmWrite;
    const isAuth = !!(writeApi && writeApi.isAuthenticated());
    const sess = writeApi ? writeApi.getSession() : {};

    const statusLine = el('div', { class: 'wm-upload-status', hidden: true });
    const setPhotoErrorStatus = (errMsg) => {
      statusLine.hidden = false;
      statusLine.className = 'wm-upload-status error';
      statusLine.textContent = `ℹ️ ${errMsg} `;
      if (writeApi && writeApi.openLogModal) {
        statusLine.append(el('button', {
          type: 'button',
          class: 'wm-status-log-link',
          text: '📋 Логи',
          onclick: () => writeApi.openLogModal()
        }));
      }
    };
    const actionButtons = [];
    let busyTimer = 0;

    const startBusyStatus = (initialMsg, activeBtn = null, activeBtnLabel = 'Загрузка…') => {
      clearInterval(busyTimer);
      let curMsg = initialMsg;
      const startedAt = Date.now();
      actionButtons.forEach(b => {
        if (!b) return;
        if (!b.dataset.origText) b.dataset.origText = b.textContent;
        b.disabled = true;
      });
      if (activeBtn) {
        activeBtn.classList.add('is-busy');
        activeBtn.innerHTML = `<span class="wm-inline-spinner"></span><span>${escapeHtml(activeBtnLabel)}</span>`;
      }
      const paint = () => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        const cleanMsg = String(curMsg || '').replace(/^⏳\s*/, '');
        statusLine.hidden = false;
        statusLine.className = 'wm-upload-status is-busy';
        statusLine.innerHTML = `<span class="wm-inline-spinner"></span><span>${escapeHtml(cleanMsg)}${sec > 0 ? ` (${sec} с)` : ''}</span>`;
      };
      paint();
      busyTimer = setInterval(paint, 1000);
      return (nextMsg) => {
        curMsg = nextMsg;
        paint();
      };
    };

    const stopBusyStatus = () => {
      clearInterval(busyTimer);
      busyTimer = 0;
      actionButtons.forEach(b => {
        if (!b) return;
        b.disabled = false;
        b.classList.remove('is-busy');
        if (b.dataset.origText) b.textContent = b.dataset.origText;
      });
    };

    const refreshAfterPhotoMutation = async (msg, setMsg = null, addedPhotos = []) => {
      if (!obj) return;
      const curSess = writeApi ? writeApi.getSession() : {};
      const normalizedAdded = (addedPhotos || []).filter(Boolean).map(ph => ({
        ...ph,
        user_name: ph.user_name || curSess.username || '',
        time: ph.time || Math.floor(Date.now() / 1000)
      }));

      if (normalizedAdded.length) {
        if (WM.api && WM.api.setLocalOverride) {
          WM.api.setLocalOverride(obj.id, curLang, { addedPhotos: normalizedAdded });
        }
        const baseDetail = (cur && cur.obj.id === obj.id && cur.detail)
          ? cur.detail
          : { id: obj.id, title: obj.title, photos: [] };
        const existingPhotos = list(baseDetail.photos);
        const existingIds = new Set(existingPhotos.map(p => String(p && (p.id || p.photo_id || ''))).filter(Boolean));
        const toPrepend = normalizedAdded.filter(p => !p.id || !existingIds.has(String(p.id)));
        baseDetail.photos = [...toPrepend, ...existingPhotos];

        if (cur && cur.obj.id === obj.id) {
          cur.detail = baseDetail;
        }
        if (WM.api && WM.api.primePlaceCache) {
          WM.api.primePlaceCache(obj.id, curLang, baseDetail);
        }
        if (WM.cache && WM.cache.applyDetail) {
          WM.cache.applyDetail(obj.id, baseDetail);
        }
        if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(obj.id);
        if (WM.picker && WM.picker.refresh) WM.picker.refresh();
        if (cur && cur.obj.id === obj.id && tab === 'photos') {
          renderBody();
        }
      }

      if (WM.api && WM.api.place) {
        WM.api.place(obj.id, curLang, true).then(fresh => {
          if (cur && cur.obj.id === obj.id && fresh) {
            cur.detail = fresh;
            if (WM.cache && WM.cache.upsertPlaceFromDetail) {
              WM.cache.upsertPlaceFromDetail(obj.id, fresh, null, { lang: curLang });
            } else if (WM.cache && WM.cache.applyDetail) {
              WM.cache.applyDetail(obj.id, fresh);
            }
            if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(obj.id);
            if (WM.picker && WM.picker.refresh) WM.picker.refresh();
            if (tab === 'photos') renderBody();
          }
        }).catch(() => {});
      }
    };

    const uploadSelectedFiles = async (files) => {
      if (!files || !files.length || !obj || !writeApi) return;
      if (!writeApi.isAuthenticated()) {
        writeApi.openLoginModal(() => uploadSelectedFiles(files));
        return;
      }

      const activeBtn = btnAddTop.isConnected ? btnAddTop : btnAddEmpty;
      const setMsg = startBusyStatus(`Подготовка фото (0/${files.length})…`, activeBtn, 'Загрузка…');

      try {
        const res = await writeApi.upload_photos(obj.id, files, (prog) => {
          if (prog.phase === 'uploading') {
            setMsg(`[${prog.index + 1}/${prog.total}] Сжатие и отправка фото…`);
          } else if (prog.phase === 'error' && prog.error) {
            statusLine.className = 'wm-upload-status error';
            statusLine.textContent = `⚠️ ${prog.error.message || prog.error}`;
          }
        });

        if (res.uploaded.length > 0) {
          const addedPhotos = [];
          res.uploaded.forEach(u => {
            if (Array.isArray(u.res)) addedPhotos.push(...u.res);
            else if (u.res) addedPhotos.push(u.res);
          });
          showToast(`✅ Загружено фото: ${res.uploaded.length}`);
          await refreshAfterPhotoMutation(`✅ Загружено фото: ${res.uploaded.length}.`, setMsg, addedPhotos);
        } else if (res.errors.length > 0) {
          const firstErr = res.errors[0].error;
          setPhotoErrorStatus(firstErr.message || firstErr);
          showToast(`⚠️ ${firstErr.message || 'Ошибка загрузки фото'}`, 3000);
        }
      } catch (err) {
        statusLine.className = 'wm-upload-status error';
        statusLine.textContent = `⚠️ Ошибка: ${err.message || err}`;
        showToast(`⚠️ ${err.message || 'Ошибка загрузки фото'}`, 3000);
        if (err && err.authError) {
          writeApi.openLoginModal(() => renderBody());
        }
      } finally {
        stopBusyStatus();
      }
    };

    const uploadFromDirectUrl = async () => {
      if (!obj || !writeApi) return;
      if (!writeApi.isAuthenticated()) {
        writeApi.openLoginModal(() => uploadFromDirectUrl());
        return;
      }
      const imgUrl = prompt('Вставьте прямую HTTP/HTTPS ссылку на фото:');
      if (!imgUrl || !imgUrl.trim()) return;
      const activeBtn = btnUrlTop.isConnected ? btnUrlTop : btnUrlEmpty;
      const setMsg = startBusyStatus('Скачивание и загрузка фото по ссылке…', activeBtn, 'Загрузка…');
      try {
        const addedRes = await writeApi.upload_photo_from_url(obj.id, imgUrl.trim());
        const addedPhotos = Array.isArray(addedRes) ? addedRes : (addedRes ? [addedRes] : []);
        showToast('✅ Фото загружено по ссылке');
        await refreshAfterPhotoMutation('✅ Фото загружено.', setMsg, addedPhotos);
      } catch (err) {
        setPhotoErrorStatus(err.message || err);
        showToast(`⚠️ ${err.message || 'Ошибка загрузки по ссылке'}`, 3000);
        if (err && err.authError) writeApi.openLoginModal(() => renderBody());
      } finally {
        stopBusyStatus();
      }
    };

    const fileInput = el('input', {
      type: 'file',
      accept: 'image/*',
      multiple: 'multiple',
      style: 'display:none;',
      onchange: async (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        await uploadSelectedFiles(files);
      }
    });

    const triggerPickPhoto = () => {
      if (!writeApi) return;
      if (!writeApi.isAuthenticated()) {
        writeApi.openLoginModal(() => triggerPickPhoto());
        return;
      }
      if (WM.photoEditor && typeof WM.photoEditor.pickAndEdit === 'function') {
        WM.photoEditor.pickAndEdit({
          multiple: true,
          maxBytes: 1900000,
          title: 'Фото объекта Wikimapia',
          onConfirm: uploadSelectedFiles
        });
      } else {
        fileInput.click();
      }
    };

    const togglePhotoDeleteState = async (p, actionBtnEl = null, cardEl = null) => {
      if (!obj || !writeApi || !p || !p.id) return;
      if (!writeApi.isAuthenticated()) {
        writeApi.openLoginModal(() => togglePhotoDeleteState(p, actionBtnEl, cardEl));
        return;
      }
      const willRestore = !!p._wmDeleted;
      if (!willRestore && !confirm('Удалить это фото из объекта на Wikimapia?')) return;

      const setMsg = startBusyStatus(willRestore ? 'Восстановление фото на Wikimapia…' : 'Удаление фото с объекта Wikimapia…');
      showToast(willRestore ? '⏳ Восстановление фото…' : '⏳ Удаление фото…', 4000);

      let origCardBtnHtml = '';
      if (actionBtnEl) {
        origCardBtnHtml = actionBtnEl.innerHTML;
        actionBtnEl.disabled = true;
        actionBtnEl.classList.add('is-loading');
        actionBtnEl.innerHTML = '<span class="wm-inline-spinner"></span>';
      }
      if (cardEl) cardEl.classList.add('is-wm-busy');

      try {
        const payload = {
          place_id: obj.id,
          language: curLang,
          photo_actions: [{ action: willRestore ? 0 : 1, photo_id: p.id }]
        };
        await writeApi.edit_place(obj.id, payload);
        p._wmDeleted = !willRestore;
        if (WM.api && WM.api.setLocalOverride) {
          WM.api.setLocalOverride(obj.id, curLang, {
            photoActions: [{ photo_id: p.id, deleted: !willRestore }]
          });
        }
        if (cur && cur.obj.id === obj.id && cur.detail) {
          if (WM.api && WM.api.primePlaceCache) {
            WM.api.primePlaceCache(obj.id, curLang, cur.detail);
          }
          if (WM.cache && WM.cache.applyDetail) {
            WM.cache.applyDetail(obj.id, cur.detail);
          }
          if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(obj.id);
          if (WM.picker && WM.picker.refresh) WM.picker.refresh();
        }
        showToast(willRestore ? '♻️ Фото восстановлено' : '🗑️ Фото удалено (можно восстановить)');
        stopBusyStatus();
        renderBody();
      } catch (err) {
        stopBusyStatus();
        if (actionBtnEl) {
          actionBtnEl.disabled = false;
          actionBtnEl.classList.remove('is-loading');
          actionBtnEl.innerHTML = origCardBtnHtml;
        }
        if (cardEl) cardEl.classList.remove('is-wm-busy');
        setPhotoErrorStatus(err.message || err);
        showToast(`⚠️ ${err.message || 'Ошибка управления фото'}`, 3000);
        if (err && err.authError) writeApi.openLoginModal(() => renderBody());
      }
    };

    const btnUrlTop = el('button', {
      type: 'button',
      class: 'btn btn-secondary',
      style: 'font-size: 11.5px; padding: 6px 9px;',
      title: 'Загрузить фото по прямой HTTP/HTTPS ссылке',
      text: '🔗 По ссылке',
      onclick: uploadFromDirectUrl
    });
    const btnAddTop = el('button', {
      type: 'button',
      class: 'btn btn-primary',
      style: 'font-size: 12px; padding: 6px 12px;',
      text: '📷 Добавить фото',
      onclick: triggerPickPhoto
    });
    const btnAddEmpty = el('button', {
      type: 'button',
      class: 'btn btn-primary sheet-empty-action',
      text: '📷 Добавить фото',
      onclick: triggerPickPhoto
    });
    const btnUrlEmpty = el('button', {
      type: 'button',
      class: 'btn btn-secondary sheet-empty-action',
      text: '🔗 По ссылке',
      onclick: uploadFromDirectUrl
    });
    const btnLogsTop = el('button', {
      type: 'button',
      class: 'btn btn-secondary wm-auth-mini-btn js-wm-log-btn',
      'data-compact': '1',
      title: 'Логи запросов и диагностика',
      text: '📋',
      onclick: () => writeApi && writeApi.openLogModal && writeApi.openLogModal()
    });
    const btnLogsEmpty = el('button', {
      type: 'button',
      class: 'btn btn-secondary sheet-empty-action js-wm-log-btn',
      title: 'Логи запросов и диагностика',
      text: '📋 Логи',
      onclick: () => writeApi && writeApi.openLogModal && writeApi.openLogModal()
    });
    actionButtons.push(btnUrlTop, btnAddTop, btnAddEmpty, btnUrlEmpty);

    const uploadBar = el('div', { class: 'wm-photo-upload-bar' },
      fileInput,
      el('div', { class: 'sheet-tab-action-bar', style: 'margin-bottom: 6px; gap: 6px; flex-wrap: wrap;' },
        el('span', {
          class: 'sheet-tab-action-title',
          text: isAuth ? `👤 ${sess.username || ('uid ' + sess.uid)}` : '📷 Фотографии объекта'
        }),
        el('div', { style: 'display:flex; gap:6px; align-items:center; flex-wrap:wrap;' }, btnLogsTop, btnUrlTop, btnAddTop)
      ),
      statusLine
    );

    const photos = list(d.photos).filter(p => p && (p.thumbnail_url || p['1280_url'] || p.big_url || p['960_url']));
    if (!photos.length && cur && !cur.detail && cur.loadingLang) {
      body.append(el('div', { class: 'wm-upload-status is-busy' },
        el('span', { class: 'wm-inline-spinner' }),
        el('span', { text: 'Загрузка фотографий объекта…' })
      ));
      return;
    }

    if (!photos.length) {
      const emptyState = el('div', { class: 'sheet-empty-state' },
        el('div', { class: 'sheet-empty-icon', text: '📷' }),
        el('div', { class: 'sheet-empty-title', text: 'Фотографий пока нет' }),
        el('div', { class: 'sheet-empty-desc', text: 'Снимите фото на камеру, выберите с устройства или загрузите по прямой ссылке.' }),
        fileInput,
        el('div', { style: 'display:flex; gap:8px; flex-wrap:wrap; justify-content:center;' }, btnAddEmpty, btnUrlEmpty, btnLogsEmpty),
        statusLine
      );
      return body.append(emptyState);
    }

    body.append(uploadBar);
    lb.list = photos;

    const grid = el('div', { class: 'photo-grid' });
    const gridFrag = document.createDocumentFragment();
    const objId = obj ? obj.id : null;
    photos.forEach((p, i) => {
      const author = p.user_name || p.last_user_name || '';
      const dateStr = p.time ? fmtDate(p.time) : (p.time_str || '');
      const hasPhotoId = p.id != null && String(p.id).trim() !== '';

      const rawThumbSrc = safeUrl(p.thumbnailRetina_url || p.thumbnail_url || p['960_url'] || p.big_url);
      const thumbImg = el('img', {
        src: getWmPhotoUrl(rawThumbSrc),
        loading: 'lazy',
        decoding: 'async',
        alt: author ? `Фото: ${author}` : 'Фото объекта'
      });
      attachWmImgFallback(thumbImg, rawThumbSrc, null, i < 4);

      const card = el('div', {
        class: 'photo-card' + (p._wmDeleted ? ' is-wm-deleted' : ''),
        onclick: () => openLightbox(i)
      },
        thumbImg,
        p._wmDeleted ? el('span', { class: 'photo-card-deleted-badge', text: 'Удалено' }) : null,
        hasPhotoId ? el('button', {
          type: 'button',
          class: 'photo-card-action-btn' + (p._wmDeleted ? ' is-restore' : ''),
          title: p._wmDeleted ? 'Восстановить фото' : 'Удалить фото с объекта',
          text: p._wmDeleted ? '♻️' : '🗑️',
          onclick: (e) => {
            e.stopPropagation();
            togglePhotoDeleteState(p, e.currentTarget, card);
          }
        }) : null,


el('button', {
          type: 'button',
          class: 'photo-card-dl-btn',
          title: 'Скачать фото',
          'aria-label': 'Скачать фото',
          html: PHOTO_DL_SVG,
          onclick: (e) => {
            e.stopPropagation();
            downloadPhoto(p, e.currentTarget, objId, i);
          }
        }),
        (author || dateStr) ? el('div', { class: 'photo-card-overlay' },
          author ? el('span', { class: 'photo-card-author', text: `👤 ${author}` }) : null,
          dateStr ? el('span', { class: 'photo-card-date', text: dateStr }) : null
        ) : null
      );
      gridFrag.append(card);
    });
    grid.append(gridFrag);

    body.append(grid);
  }

  function renderComments(body, d) {
    const curLang = (cur && cur.lang) || 'ru';
    const obj = cur && cur.obj ? cur.obj : null;
    const writeApi = WM.wmWrite;
    const isAuth = !!(writeApi && writeApi.isAuthenticated());
    const sess = writeApi ? writeApi.getSession() : {};

    const cs = list(d.comments).filter(c => c && (c.message || c.text));

    const composerWrap = el('div', { class: 'wm-comment-composer' });
    const textarea = el('textarea', {
      class: 'styled-input wm-comment-textarea',
      rows: '3',
      placeholder: 'Напишите комментарий или уточнение об объекте…',
      onfocus: () => {
        if (window.innerWidth < 800 && $('sheet')?.classList.contains('open')) {
          setSheetState('full');
        }
      }
    });
    const statusEl = el('div', { class: 'wm-upload-status', hidden: true });

    const submitComment = async () => {
      if (!writeApi) return;
      const msg = textarea.value.trim();
      if (!msg) {
        showToast('Введите текст комментария');
        textarea.focus();
        return;
      }
      if (!obj) return;
      if (!writeApi.isAuthenticated()) {
        writeApi.openLoginModal(() => submitComment());
        return;
      }

      const origSendText = sendBtn.textContent;
      const startedAt = Date.now();
      let commentTimer = 0;
      const paintCommentBusy = () => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        statusEl.hidden = false;
        statusEl.className = 'wm-upload-status is-busy';
        statusEl.innerHTML = `<span class="wm-inline-spinner"></span><span>Публикация комментария на Wikimapia…${sec > 0 ? ` (${sec} с)` : ''}</span>`;
      };

      textarea.disabled = true;
      sendBtn.disabled = true;
      sendBtn.classList.add('is-busy');
      sendBtn.innerHTML = '<span class="wm-inline-spinner"></span><span>Отправка…</span>';
      paintCommentBusy();
      commentTimer = setInterval(paintCommentBusy, 1000);

      try {
        const res = await writeApi.add_comment(obj.id, msg, curLang);
        const curSess = writeApi.getSession();
        const newComment = (res && res.comment) ? {
          ...res.comment,
          name: res.comment.name || curSess.username || 'Вы',
          user_id: curSess.uid || 0,
          message: res.comment.message || msg,
          date: res.comment.date || Math.floor(Date.now() / 1000)
        } : {
          name: curSess.username || 'Вы',
          user_id: curSess.uid || 0,
          message: msg,
          date: Math.floor(Date.now() / 1000)
        };

        if (WM.api && WM.api.setLocalOverride) {
          WM.api.setLocalOverride(obj.id, curLang, { addedComments: [newComment] });
        }
        if (cur && cur.obj.id === obj.id) {
          if (!cur.detail) cur.detail = { id: obj.id, title: obj.title, comments: [] };
          if (!Array.isArray(cur.detail.comments)) {
            cur.detail.comments = list(cur.detail.comments);
          }
          cur.detail.comments.unshift(newComment);
          if (WM.api && WM.api.primePlaceCache) {
            WM.api.primePlaceCache(obj.id, curLang, cur.detail);
          }
          if (WM.cache && WM.cache.applyDetail) {
            WM.cache.applyDetail(obj.id, cur.detail);
          }
        }
        obj.commentsCount = (Number(obj.commentsCount) || cs.length) + 1;
        if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(obj.id);
        if (WM.picker && WM.picker.refresh) WM.picker.refresh();
        WM.api.place(obj.id, curLang, true).then(fresh => {
          if (cur && cur.obj.id === obj.id && fresh) {
            cur.detail = fresh;
            if (WM.cache && WM.cache.upsertPlaceFromDetail) {
              WM.cache.upsertPlaceFromDetail(obj.id, fresh, null, { lang: curLang });
            } else if (WM.cache && WM.cache.applyDetail) {
              WM.cache.applyDetail(obj.id, fresh);
            }
            if (WM.view && WM.view.updateObjectStyle) WM.view.updateObjectStyle(obj.id);
            if (WM.picker && WM.picker.refresh) WM.picker.refresh();
            if (tab === 'comments') renderBody();
          }
        }).catch(() => {});
        showToast('✅ Комментарий опубликован!');
        renderBody();
      } catch (err) {
        clearInterval(commentTimer);
        commentTimer = 0;
        statusEl.hidden = false;
        statusEl.className = 'wm-upload-status error';
        statusEl.textContent = `ℹ️ ${err.message || 'Ошибка публикации'} `;
        if (writeApi && writeApi.openLogModal) {
          statusEl.append(el('button', {
            type: 'button',
            class: 'wm-status-log-link',
            text: '📋 Логи',
            onclick: () => writeApi.openLogModal()
          }));
        }
        if (err && err.authError) {
          writeApi.openLoginModal(() => submitComment());
        }
      } finally {
        if (commentTimer) clearInterval(commentTimer);
        textarea.disabled = false;
        sendBtn.disabled = false;
        sendBtn.classList.remove('is-busy');
        sendBtn.textContent = origSendText || '💬 Отправить отзыв';
      }
    };

    const sendBtn = el('button', {
      type: 'button',
      class: 'btn btn-primary',
      style: 'font-size: 12.5px; padding: 7px 14px;',
      text: isAuth ? '💬 Отправить отзыв' : '🔐 Войти и отправить',
      onclick: submitComment
    });

    composerWrap.append(
      el('div', { class: 'wm-comment-composer-head' },
        el('span', { text: isAuth ? `От имени: ${sess.username || ('uid ' + sess.uid)}` : 'Войдите, чтобы отправить от своего имени' }),
        el('span', { text: `Язык: ${curLang.toUpperCase()}` })
      ),
      textarea,
      statusEl,
      el('div', { style: 'display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:6px;' },
        el('button', {
          type: 'button',
          class: 'btn btn-secondary wm-auth-mini-btn js-wm-log-btn',
          title: 'Логи запросов и диагностика',
          text: '📋 Логи',
          onclick: () => writeApi && writeApi.openLogModal && writeApi.openLogModal()
        }),
        el('div', { style: 'display:flex; gap:8px; margin-left:auto; flex-wrap:wrap;' },
          !isAuth ? el('button', {
            type: 'button',
            class: 'btn btn-secondary',
            style: 'font-size: 12px; padding: 6px 12px;',
            text: '🔐 Войти',
            onclick: () => writeApi && writeApi.openLoginModal(() => renderBody())
          }) : null,
          sendBtn
        )
      )
    );

    body.append(composerWrap);

    if (!cs.length && cur && !cur.detail && cur.loadingLang) {
      body.append(el('div', { class: 'wm-upload-status is-busy' },
        el('span', { class: 'wm-inline-spinner' }),
        el('span', { text: 'Загрузка отзывов об объекте…' })
      ));
      return;
    }

    if (!cs.length) {
      const emptyState = el('div', { class: 'sheet-empty-state' },
        el('div', { class: 'sheet-empty-icon', text: '💬' }),
        el('div', { class: 'sheet-empty-title', text: 'Отзывов пока нет' }),
        el('div', { class: 'sheet-empty-desc', text: isAuth ? 'Напишите первый отзыв в форме выше.' : 'Напишите отзыв выше — при отправке откроется окно входа в Wikimapia.' })
      );
      return body.append(emptyState);
    }

    const frag = document.createDocumentFragment();
    frag.append(el('div', { class: 'sheet-tab-action-bar' },
      el('span', { class: 'sheet-tab-action-title', text: `Всего отзывов: ${cs.length}` })
    ));

    const normalizeCommentAvatarUrl = (rawPhoto) => {
      let u = String(rawPhoto || '').trim();
      if (!u || /nofoto/i.test(u)) return '';
      if (u.startsWith('//')) {
        u = 'https:' + u;
      } else if (/^https?:\/\//i.test(u)) {
        u = u.replace(/^http:\/\//i, 'https://');
      } else {
        const path = u.startsWith('/') ? u : '/' + u;
        const host = /^\/photos\//i.test(path) ? 'https://photos.wikimapia.org' : 'https://wikimapia.org';
        u = host + path;
      }
      return u.replace(/^https:\/\/photos\.wikimapia\.org(\/p\/u\/)/i, 'https://wikimapia.org$1');
    };

    cs.forEach(c => {
      const authorName = c.name || c.user_name || 'Анонимный участник';
      const userId = +c.user_id || 0;
      const userPhoto = normalizeCommentAvatarUrl(c.user_photo);

      const dateStr = fmtDate(c.date || c.time);
      const isGood = typeof c.good === 'number' && c.good > 0;
      const isBad = typeof c.bad === 'number' && c.bad > 0;
      const moderName = c.moder_name || '';

      const header = el('div', { class: 'comment-header' });
      const initial = (authorName.trim()[0] || '?').toUpperCase();
      const createPlaceholder = () => el('div', { class: 'comment-avatar-placeholder', text: initial });

      if (userPhoto) {
        const avatarImg = el('img', {
          class: 'comment-avatar',
          src: getWmPhotoUrl(userPhoto),
          alt: authorName,
          loading: 'lazy',
          decoding: 'async',
          referrerpolicy: 'no-referrer'
        });
        attachWmImgFallback(avatarImg, userPhoto, (imgEl) => {
          if (imgEl && imgEl.parentNode) {
            imgEl.replaceWith(createPlaceholder());
          } else if (imgEl) {
            imgEl.style.display = 'none';
          }
        }, false);
        header.append(avatarImg);
      } else {
        header.append(createPlaceholder());
      }

      const metaBlock = el('div', { class: 'comment-user-info' });

      if (userId > 0) {
        metaBlock.append(el('a', {
          class: 'comment-author-link',
          href: `https://wikimapia.org/user/${userId}/`,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: `Профиль ${authorName} на Wikimapia`,
          text: authorName
        }));
      } else {
        metaBlock.append(el('span', { class: 'comment-author-name', text: authorName }));
      }

      const subMeta = el('div', { class: 'comment-sub-meta' });
      if (dateStr) subMeta.append(el('span', { class: 'comment-date', text: dateStr }));
      if (moderName && moderName !== authorName) {
        subMeta.append(el('span', { class: 'comment-moder-badge', text: `🛡️ ${moderName}` }));
      }
      metaBlock.append(subMeta);
      header.append(metaBlock);

      if (isGood || isBad) {
        const ratingBlock = el('div', { class: 'comment-votes' });
        if (isGood) ratingBlock.append(el('span', { class: 'vote-good', text: `👍 ${c.good}` }));
        if (isBad) ratingBlock.append(el('span', { class: 'vote-bad', text: `👎 ${c.bad}` }));
        header.append(ratingBlock);
      }

      const commentCard = el('div', { class: 'comment-card' },
        header,
        el('div', { class: 'comment-message' }, createLinkifiedFragment(c.message || c.text))
      );

      frag.append(commentCard);
    });

    body.append(frag);
  }

  function renderBody() {
    const body = $('sheet-body'); body.textContent = '';
    if (!cur) return;
    const { obj, detail, error } = cur;
    $('tabs').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    if (tab === 'info') renderInfo(body, obj, detail);
    else if (tab === 'photos') renderPhotos(body, detail || {});
    else renderComments(body, detail || {});
    if (error) body.append(el('div', { class: 'muted', text: 'Ошибка: ' + error }));
    if (WM.wmWrite && WM.wmWrite.updateLogButtonsUI) WM.wmWrite.updateLogButtonsUI();
  }

  function setSheetRefreshSpinning(spinning) {
    const btn = $('sheet-refresh');
    if (!btn) return;
    btn.classList.toggle('spinning', !!spinning);
    btn.disabled = !!spinning;
  }

  function abortPlaceRevalidation() {
    if (cur && cur.revalCtl) {
      try { cur.revalCtl.abort(); } catch (e) {}
      cur.revalCtl = null;
    }
    if (cur) cur.revalidating = false;
    setSheetRefreshSpinning(false);
  }

  function diffPlaceDetails(oldD, newD) {
    const photoKey = (p) => String(
      (p.id || p.photo_id || p.thumbnail_url || p.thumbnailRetina_url || p.big_url || p['1280_url'] || p['960_url'] || '') +
      (p._wmDeleted ? ':del' : '')
    );
    const getPhotos = (d) => list(d && d.photos).filter(p => p && (p.thumbnail_url || p['1280_url'] || p.big_url || p['960_url']));
    const getComments = (d) => list(d && d.comments).filter(c => c && (c.message || c.text));
    const getTagsSig = (d) => list(d && d.tags).map(t => String((t && (t.id || t.title || t.name)) || '')).join('|');
    const getLocSig = (d) => {
      const loc = (d && d.location) || {};
      return ['country', 'state', 'city', 'place', 'street', 'housenumber']
        .map(k => (typeof loc[k] === 'string' ? loc[k] : ''))
        .join('|');
    };

    const oldPhotos = getPhotos(oldD);
    const newPhotos = getPhotos(newD);
    const oldComments = getComments(oldD);
    const newComments = getComments(newD);

    const photosChanged = oldPhotos.map(photoKey).join('|') !== newPhotos.map(photoKey).join('|');
    const commentsChanged = oldComments.map(c => String(c.id || `${c.user_id || ''}:${c.date || c.time || ''}:${(c.message || c.text || '').slice(0, 24)}`)).join('|')
      !== newComments.map(c => String(c.id || `${c.user_id || ''}:${c.date || c.time || ''}:${(c.message || c.text || '').slice(0, 24)}`)).join('|');

    const titleChanged = ((oldD && oldD.title) || '') !== ((newD && newD.title) || '');
    const descChanged = ((oldD && oldD.description) || '') !== ((newD && newD.description) || '');
    const tagsChanged = getTagsSig(oldD) !== getTagsSig(newD);
    const locChanged = getLocSig(oldD) !== getLocSig(newD);
    const wikiChanged = ((oldD && oldD.wikipedia) || '') !== ((newD && newD.wikipedia) || '');

    return {
      anyChanged: titleChanged || descChanged || photosChanged || commentsChanged || tagsChanged || locChanged || wikiChanged,
      photosDiff: newPhotos.length - oldPhotos.length,
      commentsDiff: newComments.length - oldComments.length
    };
  }

  function syncOpenSheetAltsAndTitle() {
    if (!cur || !cur.obj) return;
    const obj = cur.obj;
    const titleStr = (cur.detail && cur.detail.title) || obj.title || 'Безымянный объект';
    if ($('sheet-title')) $('sheet-title').textContent = titleStr;

    const a = $('sheet-alts');
    if (a && Array.isArray(cur.alts) && cur.alts.length > 1) {
      const chips = a.querySelectorAll('.chip');
      cur.alts.forEach((x, idx) => {
        const nid = (WM.cache && WM.cache.normId) ? WM.cache.normId(x.id) : x.id;
        const live = (WM.cache && WM.cache.objects) ? WM.cache.objects.get(nid) : null;
        const src = live || x;
        cur.alts[idx] = src;
        if (chips[idx]) {
          chips[idx].textContent = src.title || ('#' + src.id);
          chips[idx].classList.toggle('active', src.id === obj.id);
        }
      });
    }
  }

  function applyFreshDetailToSheet(obj, fresh, lang, { manual = false } = {}) {
    if (!cur || !obj || cur.obj.id !== obj.id || cur.lang !== lang || !fresh) return;

    const diff = diffPlaceDetails(cur.detail, fresh);
    cur.availableLanguages = extractAvailableLanguages(fresh, lang);

    if (!diff.anyChanged) {
      if (manual) showToast('✅ Данные объекта актуальны');
      return;
    }

    cur.detail = fresh;
    if (fresh.title) {
      obj.title = fresh.title;
    }
    syncOpenSheetAltsAndTitle();

    if (WM.cache && WM.cache.markVisited) {
      WM.cache.markVisited(obj.id, fresh);
    }
    if (WM.view && WM.view.updateObjectStyle) {
      WM.view.updateObjectStyle(obj.id);
    }
    if (WM.picker && WM.picker.refresh) {
      WM.picker.refresh();
    }

    renderLangsUI();

    const activeCommentBox = document.activeElement && document.activeElement.closest('.wm-comment-textarea');
    const isTypingComment = !!(tab === 'comments' && activeCommentBox && activeCommentBox.value.trim());

    if (!isTypingComment) {
      const sheetBody = $('sheet-body');
      const prevScroll = sheetBody ? sheetBody.scrollTop : 0;
      renderBody();
      if (sheetBody) sheetBody.scrollTop = prevScroll;
    }

    if (diff.photosDiff > 0) {
      showToast(`📸 Найдены новые фото: +${diff.photosDiff}`);
    } else if (diff.commentsDiff > 0) {
      showToast(`💬 Новые отзывы: +${diff.commentsDiff}`);
    } else {
      showToast(manual ? '✅ Данные объекта обновлены' : '✨ Данные объекта обновлены');
    }
  }

  function maybeRevalidatePlace(obj, lang = 'ru') {
    if (!obj || !cur || cur.obj.id !== obj.id || cur.lang !== lang) return;
    if (cur.revalidating) return;
    if (navigator.onLine === false) return;
    if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) return;
    if (!WM.api || typeof WM.api.revalidatePlace !== 'function') return;

    const pool = WM.api.getPoolStatus ? WM.api.getPoolStatus() : { isMaster: true, allBlocked: false };
    if (pool.allBlocked) return;

    let ttlMs = 60 * 1000;
    if (!pool.isMaster && WM.api.getKeyStats) {
      const st = WM.api.getKeyStats(pool.key);
      if (st.remaining <= 10) return;
      ttlMs = st.remaining <= 30 ? 10 * 60 * 1000 : 3 * 60 * 1000;
    }

    const ageMs = WM.api.getPlaceCacheAge ? WM.api.getPlaceCacheAge(obj.id, lang) : Infinity;
    if (ageMs < ttlMs) return;

    abortPlaceRevalidation();
    const ctl = new AbortController();
    const seq = (cur.revalSeq = (cur.revalSeq || 0) + 1);
    cur.revalCtl = ctl;
    cur.revalidating = true;

    WM.api.revalidatePlace(obj.id, lang, ctl.signal)
      .then(fresh => {
        if (!cur || cur.revalSeq !== seq) return;
        applyFreshDetailToSheet(obj, fresh, lang, { manual: false });
      })
      .catch(() => {})
      .finally(() => {
        if (cur && cur.revalSeq === seq) {
          cur.revalidating = false;
          cur.revalCtl = null;
        }
      });
  }

  async function refreshCurrentPlace() {
    if (!cur || !cur.obj) return;
    if (navigator.onLine === false) {
      showToast('📡 Нет подключения к интернету');
      return;
    }

    const obj = cur.obj;
    const lang = cur.lang || 'ru';

    abortPlaceRevalidation();
    const seq = (cur.revalSeq = (cur.revalSeq || 0) + 1);
    cur.revalidating = true;
    setSheetRefreshSpinning(true);

    try {
      const fresh = await WM.api.place(obj.id, lang, true);
      if (!cur || cur.revalSeq !== seq) return;
      applyFreshDetailToSheet(obj, fresh, lang, { manual: true });
    } catch (err) {
      if (cur && cur.revalSeq === seq) {
        showToast(`⚠️ ${(err && err.message) || 'Не удалось обновить данные'}`);
      }
    } finally {
      if (!cur || cur.revalSeq === seq) {
        if (cur) cur.revalidating = false;
        setSheetRefreshSpinning(false);
      }
    }
  }

  function load(obj, lang = 'ru') {
    cur.error = null;
    cur.loadingLang = lang;
    renderLangsUI();
    renderBody();

    WM.api.place(obj.id, lang).then(d => {
      if (cur && cur.obj.id === obj.id && cur.lang === lang) { 
        cur.detail = d;
        cur.loadingLang = null;
        cur.lang = lang;
        if (d.title && (lang === 'ru' || !obj.title)) {
          obj.title = d.title;
        }
        syncOpenSheetAltsAndTitle();

        // Обновляем список языков на основе детального ответа Wikimapia
        cur.availableLanguages = extractAvailableLanguages(d, lang);

        if (WM.cache && WM.cache.markVisited) {
          WM.cache.markVisited(obj.id, d);
        }
        if (WM.view && WM.view.updateObjectStyle) {
          WM.view.updateObjectStyle(obj.id);
        }
        if (WM.picker && WM.picker.refresh) {
          WM.picker.refresh();
        }

        renderLangsUI();
        renderBody(); 

        const respIso = (d.language_iso || '').toLowerCase();
        if (lang !== 'ru' && respIso && respIso !== lang && !d.description) {
          showToast(`Для этого объекта нет описания на выбранном языке`);
        }

        maybeRevalidatePlace(obj, lang);
      }
    }).catch(e => { 
      if (cur && cur.obj.id === obj.id && cur.lang === lang) { 
        cur.error = e.message; 
        cur.loadingLang = null;
        renderLangsUI();
        renderBody(); 
      } 
    });
  }

  function syncSheetStateButtons() {
    const sheet = $('sheet');
    if (!sheet) return;
    const isFull = sheet.classList.contains('full');
    const isMini = sheet.classList.contains('mini');
    const expandBtn = $('sheet-expand');
    const miniBtn = $('sheet-mini');
    if (expandBtn) {
      expandBtn.textContent = isFull ? '⤡' : '⤢';
      expandBtn.title = isFull ? 'Обычный вид' : 'Развернуть';
    }
    if (miniBtn) {
      miniBtn.textContent = isMini ? '▴' : '▾';
      miniBtn.title = isMini ? 'Вернуть панель' : 'Минималистичный вид (просмотр карты)';
      miniBtn.classList.toggle('active', isMini);
    }
  }

  function setSheetState(nextState) {
    const sheet = $('sheet');
    if (!sheet) return;
    sheet.style.transform = '';
    sheet.classList.remove('full', 'mini');
    if (nextState === 'full') sheet.classList.add('full');
    else if (nextState === 'mini') sheet.classList.add('mini');
    syncSheetStateButtons();
  }

  function closeSheet(syncHistory = true) {
    abortPlaceRevalidation();
    const sheet = $('sheet');
    sheet.style.transform = '';
    sheet.classList.remove('open', 'full', 'mini');
    syncSheetStateButtons();
    document.body.classList.remove('sheet-open');
    cur = null;
    if (WM.view) WM.view.setSelected(null);
    if (WM.picker) WM.picker.refresh();
    if (syncHistory) clearHistoryState('sheet');

    // Если карточка открывалась из окна списка — возвращаем его обратно с сохранением тега
    if (returnToObjectsList) {
      openObjectsListModal(true, objectsListFilterTag);
    }
  }

  let lbScale = 1, lbPanX = 0, lbPanY = 0;
  let lbSwipeX = 0;
  let lbStartDist = 0, lbStartScale = 1;
  let lbStartPanX = 0, lbStartPanY = 0;
  let lbStartFocusX = 0, lbStartFocusY = 0;
  let lbTransformRaf = 0;
  let lbLastShownPct = 100;

  function getLbViewportMetrics() {
    const vp = $('lb-viewport');
    const img = $('lb-img');
    if (!vp) {
      return { cx: window.innerWidth / 2, cy: window.innerHeight / 2, cw: window.innerWidth, ch: window.innerHeight, bw: 0, bh: 0 };
    }
    const r = vp.getBoundingClientRect();
    const cs = getComputedStyle(vp);
    const cw = Math.max(1, r.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0));
    const ch = Math.max(1, r.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0));
    return {
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      cw,
      ch,
      bw: img ? img.offsetWidth : 0,
      bh: img ? img.offsetHeight : 0
    };
  }

  function clampLbPan(scale, panX, panY) {
    if (scale <= 1.001) return { x: 0, y: 0 };
    const m = getLbViewportMetrics();
    if (!m.bw || !m.bh) return { x: panX, y: panY };
    const maxX = Math.max(0, (m.bw * scale - m.cw) / 2);
    const maxY = Math.max(0, (m.bh * scale - m.ch) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, panX)),
      y: Math.max(-maxY, Math.min(maxY, panY))
    };
  }

  function applyLbImgTransform() {
    const img = $('lb-img');
    if (img) {
      const tx = lbScale <= 1.001 ? lbSwipeX : lbPanX;
      const ty = lbScale <= 1.001 ? 0 : lbPanY;
      img.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${lbScale.toFixed(4)})`;
    }

    const pct = Math.round(lbScale * 100);
    if (pct !== lbLastShownPct) {
      lbLastShownPct = pct;
      const range = $('lb-zoom-range');
      const valText = $('lb-zoom-val');
      if (range) range.value = lbScale;
      if (valText) valText.textContent = pct + '%';
    }
  }

  function updateLbImgTransform(immediate = false) {
    if (immediate) {
      if (lbTransformRaf) {
        cancelAnimationFrame(lbTransformRaf);
        lbTransformRaf = 0;
      }
      applyLbImgTransform();
      return;
    }
    if (lbTransformRaf) return;
    lbTransformRaf = requestAnimationFrame(() => {
      lbTransformRaf = 0;
      applyLbImgTransform();
    });
  }

  function setLbScaleAtPoint(nextScale, focalX = 0, focalY = 0, immediate = false) {
    const clampedScale = Math.min(5, Math.max(1, Math.round(nextScale * 1000) / 1000));
    if (clampedScale <= 1.001) {
      lbScale = 1;
      lbPanX = 0;
      lbPanY = 0;
    } else {
      const ratio = clampedScale / lbScale;
      const rawX = focalX - (focalX - lbPanX) * ratio;
      const rawY = focalY - (focalY - lbPanY) * ratio;
      const clamped = clampLbPan(clampedScale, rawX, rawY);
      lbScale = clampedScale;
      lbPanX = clamped.x;
      lbPanY = clamped.y;
    }
    lbSwipeX = 0;
    updateLbImgTransform(immediate);
  }

  function resetLbTransform() {
    lbScale = 1; lbPanX = 0; lbPanY = 0; lbSwipeX = 0;
    lbLastShownPct = -1;
    updateLbImgTransform(true);
  }

  function initLightboxGestures() {
    const vp = $('lb-viewport');
    const lbEl = $('lightbox');
    if (!vp || !lbEl) return;

    const btnIn = $('lb-zoom-in');
    const btnOut = $('lb-zoom-out');
    const btnReset = $('lb-zoom-reset');
    const range = $('lb-zoom-range');
    const btnDl = $('lb-download');

    const btnPrev = $('lb-prev');
    const btnNext = $('lb-next');
    if (btnDl) {
      btnDl.onclick = (e) => {
        e.stopPropagation();
        const p = lb.list && lb.list[lb.i];
        if (p) downloadPhoto(p, btnDl, cur && cur.obj ? cur.obj.id : null, lb.i);
      };
    }
    if (btnPrev) {
      btnPrev.onclick = (e) => {
        e.stopPropagation();
        showLbPhoto(lb.i - 1);
      };
    }
    if (btnNext) {
      btnNext.onclick = (e) => {
        e.stopPropagation();
        showLbPhoto(lb.i + 1);
      };
    }

    if (btnIn) {
      btnIn.onclick = (e) => {
        e.stopPropagation();
        $('lb-img')?.classList.remove('lb-interacting');
        setLbScaleAtPoint(lbScale + 0.5, 0, 0, true);
      };
    }
    if (btnOut) {
      btnOut.onclick = (e) => {
        e.stopPropagation();
        $('lb-img')?.classList.remove('lb-interacting');
        setLbScaleAtPoint(lbScale - 0.5, 0, 0, true);
      };
    }
    if (range) {
      range.oninput = (e) => {
        $('lb-img')?.classList.add('lb-interacting');
        setLbScaleAtPoint(parseFloat(e.target.value), 0, 0, false);
      };
      range.onchange = () => {
        $('lb-img')?.classList.remove('lb-interacting');
      };
    }
    if (btnReset) {
      btnReset.onclick = (e) => {
        e.stopPropagation();
        $('lb-img')?.classList.remove('lb-interacting');
        resetLbTransform();
      };
    }

    window.addEventListener('keydown', e => {
      if (lbEl.hidden) return;
      if (e.key === 'ArrowRight') {
        showLbPhoto(lb.i + 1);
      } else if (e.key === 'ArrowLeft') {
        showLbPhoto(lb.i - 1);
      } else if (e.key === 'Escape') {
        closeLightbox(true);
      }
    });

    vp.addEventListener('wheel', e => {
      e.preventDefault();
      $('lb-img')?.classList.remove('lb-interacting');
      const m = getLbViewportMetrics();
      const fx = e.clientX - m.cx;
      const fy = e.clientY - m.cy;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setLbScaleAtPoint(lbScale * factor, fx, fy, true);
    }, { passive: false });

    // Обработка мыши для ПК (панорамирование и закрытие кликом в пустоту)
    let isMouseDown = false, mouseStart = null, mouseTotalMove = 0;
    vp.addEventListener('mousedown', e => {
      if (e.target.closest('.lb-bottom-bar') || e.target.closest('.lb-btn')) return;
      isMouseDown = true;
      mouseStart = { x: e.clientX, y: e.clientY };
      mouseTotalMove = 0;
      if (lbScale > 1) $('lb-img')?.classList.add('lb-interacting');
    });

    window.addEventListener('mousemove', e => {
      if (isMouseDown && mouseStart) {
        const dx = e.clientX - mouseStart.x;
        const dy = e.clientY - mouseStart.y;
        mouseTotalMove += Math.hypot(dx, dy);
        if (lbScale > 1) {
          const clamped = clampLbPan(lbScale, lbPanX + dx, lbPanY + dy);
          lbPanX = clamped.x;
          lbPanY = clamped.y;
          updateLbImgTransform(false);
        }
        mouseStart = { x: e.clientX, y: e.clientY };
      }
    });

    window.addEventListener('mouseup', e => {
      if (!isMouseDown) return;
      isMouseDown = false;
      $('lb-img')?.classList.remove('lb-interacting');
      if (mouseTotalMove < 6 && (e.target === vp || e.target === lbEl)) {
        closeLightbox(true);
      }
      mouseStart = null;
    });

    const DOUBLE_TAP_MAX_DELAY_MS = 320;
    const DOUBLE_TAP_MAX_DIST_PX = 46;

    let lastTapTime = 0;
    let lastTapPt = null;
    let pendingSingleTapTimer = null;

    let isDoubleTapDragging = false;
    let hasMovedZoom = false;
    let doubleTapAnchorY = 0;
    let doubleTapStartScale = 1;
    let doubleTapStartPanX = 0;
    let doubleTapStartPanY = 0;
    let doubleTapFocalX = 0;
    let doubleTapFocalY = 0;

    let touchStartPt = null;
    let touchOriginPt = null;
    let touchHasMoved = false;
    let isSwipingNav = false;

    vp.addEventListener('touchstart', e => {
      if (e.target.closest('.lb-bottom-bar') || e.target.closest('.lb-btn')) return;

      const img = $('lb-img');

      // Щипок двумя пальцами + фокусное панорамирование
      if (e.touches.length === 2) {
        if (pendingSingleTapTimer) { clearTimeout(pendingSingleTapTimer); pendingSingleTapTimer = null; }
        isDoubleTapDragging = false;
        isSwipingNav = false;
        lbSwipeX = 0;
        if (img) img.classList.add('lb-interacting');

        const t0 = e.touches[0], t1 = e.touches[1];
        const m = getLbViewportMetrics();
        lbStartDist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
        lbStartScale = lbScale;
        lbStartPanX = lbPanX;
        lbStartPanY = lbPanY;
        lbStartFocusX = (t0.clientX + t1.clientX) / 2 - m.cx;
        lbStartFocusY = (t0.clientY + t1.clientY) / 2 - m.cy;
        return;
      }

      if (e.touches.length !== 1) return;

      const t = e.touches[0];
      const pt = { x: t.clientX, y: t.clientY };
      const now = Date.now();
      touchStartPt = pt;
      touchOriginPt = pt;
      touchHasMoved = false;
      isSwipingNav = false;
      lbSwipeX = 0;

      // Проверка на второй быстрый тап в той же точке
      const isSecondTap = lastTapPt &&
        (now - lastTapTime < DOUBLE_TAP_MAX_DELAY_MS) &&
        (Math.hypot(pt.x - lastTapPt.x, pt.y - lastTapPt.y) < DOUBLE_TAP_MAX_DIST_PX);

      if (isSecondTap) {
        if (pendingSingleTapTimer) { clearTimeout(pendingSingleTapTimer); pendingSingleTapTimer = null; }
        isDoubleTapDragging = true;
        hasMovedZoom = false;
        const m = getLbViewportMetrics();
        doubleTapAnchorY = pt.y;
        doubleTapStartScale = lbScale;
        doubleTapStartPanX = lbPanX;
        doubleTapStartPanY = lbPanY;
        doubleTapFocalX = pt.x - m.cx;
        doubleTapFocalY = pt.y - m.cy;
        lastTapTime = 0;
        lastTapPt = null;
        if (img) img.classList.add('lb-interacting');
        e.preventDefault();
      } else if (lbScale > 1 && img) {
        img.classList.add('lb-interacting');
      }
    }, { passive: false });

    vp.addEventListener('touchmove', e => {
      const img = $('lb-img');

      // 1. Щипок двумя пальцами с сохранением фокусной точки между пальцами
      if (e.touches.length === 2) {
        e.preventDefault();
        if (lbStartDist > 0) {
          const t0 = e.touches[0], t1 = e.touches[1];
          const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
          const m = getLbViewportMetrics();
          const curFocusX = (t0.clientX + t1.clientX) / 2 - m.cx;
          const curFocusY = (t0.clientY + t1.clientY) / 2 - m.cy;

          const nextScale = Math.min(5, Math.max(1, lbStartScale * (dist / lbStartDist)));
          if (nextScale <= 1.001) {
            lbScale = 1;
            lbPanX = 0;
            lbPanY = 0;
          } else {
            const ratio = nextScale / lbStartScale;
            const rawX = curFocusX - (lbStartFocusX - lbStartPanX) * ratio;
            const rawY = curFocusY - (lbStartFocusY - lbStartPanY) * ratio;
            const clamped = clampLbPan(nextScale, rawX, rawY);
            lbScale = nextScale;
            lbPanX = clamped.x;
            lbPanY = clamped.y;
          }
          if (img) img.classList.add('lb-interacting');
          updateLbImgTransform(false);
        }
        return;
      }

      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      const curPt = { x: t.clientX, y: t.clientY };

      // 2. Двойной тап с удержанием и свайпом (One-finger exponential zoom к точке касания)
      if (isDoubleTapDragging) {
        e.preventDefault();
        const deltaY = curPt.y - doubleTapAnchorY;
        if (Math.abs(deltaY) > 5) hasMovedZoom = true;

        const nextScale = Math.min(5, Math.max(1, doubleTapStartScale * Math.exp(deltaY / 160)));
        if (nextScale <= 1.001) {
          lbScale = 1;
          lbPanX = 0;
          lbPanY = 0;
        } else {
          const ratio = nextScale / doubleTapStartScale;
          const rawX = doubleTapFocalX - (doubleTapFocalX - doubleTapStartPanX) * ratio;
          const rawY = doubleTapFocalY - (doubleTapFocalY - doubleTapStartPanY) * ratio;
          const clamped = clampLbPan(nextScale, rawX, rawY);
          lbScale = nextScale;
          lbPanX = clamped.x;
          lbPanY = clamped.y;
        }
        updateLbImgTransform(false);
        return;
      }

      // 3. Панорамирование увеличенного фото
      if (lbScale > 1.001 && touchStartPt) {
        e.preventDefault();
        const dx = curPt.x - touchStartPt.x;
        const dy = curPt.y - touchStartPt.y;
        if (touchOriginPt && Math.hypot(curPt.x - touchOriginPt.x, curPt.y - touchOriginPt.y) > 6) {
          touchHasMoved = true;
        }
        const clamped = clampLbPan(lbScale, lbPanX + dx, lbPanY + dy);
        lbPanX = clamped.x;
        lbPanY = clamped.y;
        touchStartPt = curPt;
        updateLbImgTransform(false);
        return;
      }

      // 4. Визуальный свайп для смены фото на 1x
      if (touchOriginPt) {
        const totalDx = curPt.x - touchOriginPt.x;
        const totalDy = curPt.y - touchOriginPt.y;
        if (Math.hypot(totalDx, totalDy) > 8) {
          touchHasMoved = true;
        }
        if (lb.list.length > 1 && !isSwipingNav && Math.abs(totalDx) > 12 && Math.abs(totalDx) > Math.abs(totalDy) * 1.2) {
          isSwipingNav = true;
          if (img) img.classList.add('lb-interacting');
        }
        if (isSwipingNav) {
          e.preventDefault();
          lbSwipeX = totalDx;
          updateLbImgTransform(false);
        }
      }
    }, { passive: false });

    vp.addEventListener('touchend', e => {
      const img = $('lb-img');

      // Если после щипка на экране остался 1 палец — подхватываем его без рывка
      if (e.touches.length === 1) {
        const rem = e.touches[0];
        touchStartPt = { x: rem.clientX, y: rem.clientY };
        touchOriginPt = touchStartPt;
        touchHasMoved = true;
        isSwipingNav = false;
        lbSwipeX = 0;
        return;
      }
      if (e.touches.length > 0) return;

      const now = Date.now();
      if (img) img.classList.remove('lb-interacting');

      // Завершение двойного тапа / свайпа зума
      if (isDoubleTapDragging) {
        isDoubleTapDragging = false;
        if (!hasMovedZoom) {
          if (lbScale > 1.05) {
            resetLbTransform();
          } else {
            setLbScaleAtPoint(2.5, doubleTapFocalX, doubleTapFocalY, true);
          }
        } else {
          updateLbImgTransform(true);
        }
        lastTapTime = 0;
        lastTapPt = null;
        touchStartPt = null;
        touchOriginPt = null;
        return;
      }

      // Завершение свайпа перелистывания на 1x
      if (isSwipingNav) {
        isSwipingNav = false;
        const endT = e.changedTouches[0];
        const dx = touchOriginPt ? (endT.clientX - touchOriginPt.x) : lbSwipeX;
        lbSwipeX = 0;
        if (Math.abs(dx) > 45 && lb.list.length > 1) {
          showLbPhoto(lb.i + (dx < 0 ? 1 : -1));
        } else {
          updateLbImgTransform(true);
        }
        touchStartPt = null;
        touchOriginPt = null;
        return;
      }

      // Одиночный тап (без сдвига)
      if (touchOriginPt && !touchHasMoved) {
        const tappedTarget = e.target;
        const pt = touchOriginPt;
        lastTapTime = now;
        lastTapPt = pt;

        if (pendingSingleTapTimer) clearTimeout(pendingSingleTapTimer);
        pendingSingleTapTimer = setTimeout(() => {
          pendingSingleTapTimer = null;
          lastTapTime = 0;
          lastTapPt = null;
          if (tappedTarget === vp || tappedTarget === lbEl) {
            closeLightbox(true);
          }
        }, DOUBLE_TAP_MAX_DELAY_MS + 20);
      } else if (touchOriginPt && touchHasMoved && lbScale <= 1.001) {
        const endT = e.changedTouches[0];
        const dx = endT.clientX - touchOriginPt.x;
        const dy = endT.clientY - touchOriginPt.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4 && lb.list.length > 1) {
          showLbPhoto(lb.i + (dx < 0 ? 1 : -1));
        }
      }

      touchStartPt = null;
      touchOriginPt = null;
    });

    vp.addEventListener('touchcancel', () => {
      $('lb-img')?.classList.remove('lb-interacting');
      isDoubleTapDragging = false;
      hasMovedZoom = false;
      isSwipingNav = false;
      lbSwipeX = 0;
      lastTapTime = 0;
      lastTapPt = null;
      touchStartPt = null;
      touchOriginPt = null;
      if (pendingSingleTapTimer) {
        clearTimeout(pendingSingleTapTimer);
        pendingSingleTapTimer = null;
      }
      updateLbImgTransform(true);
    });
  }

  function initSheetGestures() {
    const sheet = $('sheet');
    const sheetBody = $('sheet-body');
    const sheetHead = $('sheet-head');
    const closeBtn = $('sheet-close');
    if (sheetHead && closeBtn && !$('sheet-mini')) {
      sheetHead.style.position = 'relative';
      const handleEl = $('sheet-handle');
      if (handleEl) {
        handleEl.style.position = 'absolute';
        handleEl.style.left = '50%';
        handleEl.style.transform = 'translateX(-50%)';
      }
      const miniBtn = el('button', {
        id: 'sheet-mini',
        type: 'button',
        class: 'icon-btn',
        title: 'Минималистичный вид (просмотр карты)',
        text: '▾'
      });
      const refreshBtn = el('button', {
        id: 'sheet-refresh',
        type: 'button',
        class: 'icon-btn',
        title: 'Проверить обновления объекта на Wikimapia',
        text: '🔄'
      });
      const rightGroup = el('div', { style: 'display:flex; align-items:center; gap:2px;' }, refreshBtn, miniBtn, closeBtn);
      sheetHead.append(rightGroup);
      refreshBtn.onclick = (e) => {
        e.stopPropagation();
        refreshCurrentPlace();
      };
      miniBtn.onclick = (e) => {
        e.stopPropagation();
        setSheetState(sheet.classList.contains('mini') ? 'normal' : 'mini');
      };
    }

    let startY = 0, startX = 0;
    let curDeltaY = 0, curDeltaX = 0;
    let isDraggingSheet = false;
    let isHorizontalSwipe = false;
    let gestureDecided = false;
    let isTouchActiveOnSheet = false;
    let startedInHorizontalScroller = false;
    let startedInBody = false;
    let suppressClickUntil = 0;
    let baseTranslateY = 0;
    let sheetDragRaf = 0;
    let pendingTargetY = 0;

    const TAB_ORDER = ['info', 'photos', 'comments'];

    function getSheetBaseTranslateY() {
      const winH = window.innerHeight;
      const sheetH = winH * 0.92;
      if (sheet.classList.contains('full')) return 0;
      if (sheet.classList.contains('mini')) return sheetH - 122;
      return sheetH - winH * 0.55;
    }

    function isEligibleDragTarget(target) {
      if (target.closest('input, select, textarea, [contenteditable="true"]')) {
        return false;
      }
      if (target.closest('#sheet-head, .sheet-handle, .sheet-title, .sheet-alts, .sheet-langs, #tabs')) {
        return true;
      }
      if (sheet.classList.contains('full') && target.closest('#sheet-body') && sheetBody && sheetBody.scrollTop > 5) {
        return false;
      }
      return true;
    }

    function flushSheetDragTransform() {
      sheetDragRaf = 0;
      if (!isDraggingSheet) return;
      sheet.style.transform = `translate3d(0, ${pendingTargetY}px, 0)`;
    }

    function cancelSheetDragRaf() {
      if (sheetDragRaf) {
        cancelAnimationFrame(sheetDragRaf);
        sheetDragRaf = 0;
      }
    }

    function onSheetTouchMove(e) {
      if (!isTouchActiveOnSheet || e.touches.length !== 1) return;

      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      curDeltaX = dx;
      curDeltaY = dy;

      if (!gestureDecided && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        gestureDecided = true;
        const isHorizIntent = startedInHorizontalScroller
          ? Math.abs(dx) >= Math.abs(dy)
          : Math.abs(dx) > Math.abs(dy) * 1.2;
        if (isHorizIntent) {
          if (startedInHorizontalScroller) {
            isTouchActiveOnSheet = false;
            isHorizontalSwipe = false;
            isDraggingSheet = false;
            sheet.removeEventListener('touchmove', onSheetTouchMove, { passive: false });
            return;
          }
          isHorizontalSwipe = true;
          isDraggingSheet = false;
        } else {
          if (
            sheet.classList.contains('full') &&
            startedInBody &&
            sheetBody &&
            sheetBody.scrollTop <= 5 &&
            dy < 0 &&
            sheetBody.scrollHeight > sheetBody.clientHeight + 2
          ) {
            isTouchActiveOnSheet = false;
            isDraggingSheet = false;
            sheet.removeEventListener('touchmove', onSheetTouchMove, { passive: false });
            return;
          }
          isHorizontalSwipe = false;
          isDraggingSheet = true;
          sheet.classList.add('is-dragging');
          sheet.style.transition = 'none';
        }
      }

      if (isDraggingSheet) {
        if (e.cancelable) e.preventDefault();
        let targetY = baseTranslateY + dy;
        if (targetY < 0) {
          targetY = targetY * 0.22;
        }
        pendingTargetY = targetY;
        if (!sheetDragRaf) {
          sheetDragRaf = requestAnimationFrame(flushSheetDragTransform);
        }
      }
    }

    sheet.addEventListener('click', e => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    sheet.addEventListener('touchstart', e => {
      if (!sheet.classList.contains('open')) return;
      if (e.touches.length !== 1) return;
      if (!isEligibleDragTarget(e.target)) return;

      isTouchActiveOnSheet = true;
      startedInHorizontalScroller = !!e.target.closest('.sheet-alts, .sheet-langs');
      startedInBody = !!e.target.closest('#sheet-body');
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      curDeltaX = 0;
      curDeltaY = 0;
      isDraggingSheet = false;
      isHorizontalSwipe = false;
      gestureDecided = false;

      baseTranslateY = getSheetBaseTranslateY();
      sheet.removeEventListener('touchmove', onSheetTouchMove, { passive: false });
      sheet.addEventListener('touchmove', onSheetTouchMove, { passive: false });
    }, { passive: true });

    sheet.addEventListener('touchend', () => {
      sheet.removeEventListener('touchmove', onSheetTouchMove, { passive: false });
      cancelSheetDragRaf();
      if (!isTouchActiveOnSheet) return;
      isTouchActiveOnSheet = false;

      sheet.classList.remove('is-dragging');
      sheet.style.transition = '';

      if (isHorizontalSwipe || isDraggingSheet) {
        suppressClickUntil = Date.now() + 350;
      }

      if (isHorizontalSwipe) {
        sheet.style.transform = '';
        const curIndex = TAB_ORDER.indexOf(tab);
        if (curDeltaX < -45) {
          tab = TAB_ORDER[(curIndex + 1) % TAB_ORDER.length];
          renderBody();
          if (cur && cur.obj && cur.detail) maybeRevalidatePlace(cur.obj, cur.lang || 'ru');
        } else if (curDeltaX > 45) {
          tab = TAB_ORDER[(curIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length];
          renderBody();
          if (cur && cur.obj && cur.detail) maybeRevalidatePlace(cur.obj, cur.lang || 'ru');
        }
      } else if (isDraggingSheet) {
        const isFull = sheet.classList.contains('full');
        const isMini = sheet.classList.contains('mini');
        const winH = window.innerHeight;

        sheet.style.transform = '';

        if (isFull) {
          if (curDeltaY > Math.max(240, winH * 0.44)) {
            closeSheet(true);
          } else if (curDeltaY > Math.max(150, winH * 0.24)) {
            setSheetState('mini');
          } else if (curDeltaY > 55) {
            setSheetState('normal');
            if (sheetBody) sheetBody.scrollTop = 0;
          }
        } else if (isMini) {
          if (curDeltaY < -140) {
            setSheetState('full');
          } else if (curDeltaY < -40) {
            setSheetState('normal');
          } else if (curDeltaY > 50) {
            closeSheet(true);
          }
        } else {
          if (curDeltaY < -50) {
            setSheetState('full');
          } else if (curDeltaY > Math.max(175, winH * 0.28)) {
            closeSheet(true);
          } else if (curDeltaY > 55) {
            setSheetState('mini');
          }
        }
      }

      isDraggingSheet = false;
      isHorizontalSwipe = false;
      gestureDecided = false;
      startedInHorizontalScroller = false;
      startedInBody = false;
      curDeltaX = 0;
      curDeltaY = 0;
    }, { passive: true });

    sheet.addEventListener('touchcancel', () => {
      sheet.removeEventListener('touchmove', onSheetTouchMove, { passive: false });
      cancelSheetDragRaf();
      if (!isTouchActiveOnSheet) return;
      isTouchActiveOnSheet = false;
      isDraggingSheet = false;
      isHorizontalSwipe = false;
      gestureDecided = false;
      startedInHorizontalScroller = false;
      startedInBody = false;
      sheet.classList.remove('is-dragging');
      sheet.style.transition = '';
      sheet.style.transform = '';
    });

    const bindHorizontalDragScroll = (scroller) => {
      if (!scroller || scroller._hDragBound) return;
      scroller._hDragBound = true;
      let isDragging = false;
      let moved = false;
      let dragStartX = 0;
      let dragStartScrollLeft = 0;
      let suppressClickUntil = 0;

      scroller.addEventListener('dragstart', (e) => e.preventDefault());

      scroller.addEventListener('click', (e) => {
        if (Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      scroller.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (scroller.scrollWidth <= scroller.clientWidth) return;
        isDragging = true;
        moved = false;
        dragStartX = e.clientX;
        dragStartScrollLeft = scroller.scrollLeft;
      });

      window.addEventListener('pointermove', (e) => {
        if (!isDragging || e.pointerType !== 'mouse') return;
        const dx = e.clientX - dragStartX;
        if (!moved && Math.abs(dx) > 4) {
          moved = true;
          scroller.classList.add('is-dragging');
        }
        if (moved) {
          scroller.scrollLeft = dragStartScrollLeft - dx;
        }
      });

      const endDrag = (e) => {
        if (!isDragging) return;
        if (e.pointerType && e.pointerType !== 'mouse') return;
        isDragging = false;
        scroller.classList.remove('is-dragging');
        if (moved) {
          suppressClickUntil = Date.now() + 250;
        }
        moved = false;
      };

      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);

      scroller.addEventListener('wheel', (e) => {
        if (scroller.scrollWidth <= scroller.clientWidth) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) {
          e.preventDefault();
          scroller.scrollLeft += delta;
        }
      }, { passive: false });
    };

    bindHorizontalDragScroll($('sheet-alts'));
    bindHorizontalDragScroll($('sheet-langs'));

    $('sheet-handle')?.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) return;
      e.stopPropagation();
      if (!sheet.classList.contains('open')) return;
      if (sheet.classList.contains('full') || sheet.classList.contains('mini')) {
        setSheetState('normal');
      } else {
        setSheetState('mini');
      }
    });
  }

  let searchSource = 'all';
  let searchDebounceTimer = null;
  let activeSearchSeq = 0;
  let searchElapsedTimer = null;
  let activeSearchAbort = null;
  let searchInatType = 'global';
  let searchInatSelectedTaxon = null;
  let searchAcTimer = null;
  let searchAcAbort = null;
  let searchWmCatsSeq = 0;
  let searchWmCatsState = {
    query: '',
    lang: 'ru',
    page: 1,
    found: 0,
    items: [],
    done: false,
    loading: false,
    loadingMore: false,
    error: ''
  };

  function stopSearchStatusTimer() {
    if (searchElapsedTimer) {
      clearInterval(searchElapsedTimer);
      searchElapsedTimer = null;
    }
  }

  function hideSearchStatus() {
    stopSearchStatusTimer();
    const bar = $('search-status-bar');
    if (bar) {
      bar.hidden = true;
      bar.className = 'search-status-bar';
      bar.innerHTML = '';
    }
  }

  function cancelPendingSearch() {
    activeSearchSeq++;
    searchWmCatsSeq++;
    clearTimeout(searchDebounceTimer);
    clearTimeout(searchAcTimer);
    if (activeSearchAbort) {
      try { activeSearchAbort.abort(); } catch (e) {}
      activeSearchAbort = null;
    }
    if (searchAcAbort) {
      try { searchAcAbort.abort(); } catch (e) {}
      searchAcAbort = null;
    }
    hideSearchStatus();
  }

  function renderSearchStatusBar({ mode = 'loading', text = '', sources = [], startTime = 0 }) {
    const bar = $('search-status-bar');
    if (!bar) return;

    const elapsedSec = startTime ? Math.floor((Date.now() - startTime) / 1000) : 0;
    let displayText = text;
    if (mode === 'loading' && elapsedSec >= 4) {
      displayText = `${text} (медленный ответ сервера…)`;
    }

    bar.hidden = false;
    bar.className = `search-status-bar is-${mode}`;

    const sourcesHtml = (sources && sources.length)
      ? `<div class="search-status-sources">${sources.map(s => {
          const icon = s.state === 'ok' ? '✓' : (s.state === 'err' ? '⚠️' : '⏳');
          const cnt = (s.state === 'ok' && s.count != null) ? ` (${s.count})` : '';
          return `<span class="search-src-chip ${s.state}">${icon} ${escapeHtml(s.label)}${cnt}</span>`;
        }).join('')}</div>`
      : '';

    bar.innerHTML = `
      <div class="search-status-main">
        ${mode === 'loading' ? '<span class="search-status-spinner" aria-hidden="true"></span>' : ''}
        <span class="search-status-text">${escapeHtml(displayText)}</span>
        ${(mode === 'loading' && startTime) ? `<span class="search-status-elapsed">${elapsedSec} с</span>` : ''}
      </div>
      ${sourcesHtml}
    `;
  }

  // Отрисовка вкладки тегов из кэша с фильтрацией по введенной строке
  function renderTagsSearch(query = '') {
    const listEl = $('search-results');
    listEl.textContent = '';

    const tagMap = new Map();
    if (WM.cache && WM.cache.objects) {
      for (const o of WM.cache.objects.values()) {
        if (!Array.isArray(o.tags)) continue;
        for (const t of o.tags) {
          const title = (t.title || t.name || '').trim();
          if (!title) continue;
          const key = t.id ? `id:${t.id}` : `t:${title.toLowerCase()}`;
          let entry = tagMap.get(key);
          if (!entry) {
            entry = { id: t.id || null, title, count: 0 };
            tagMap.set(key, entry);
          }
          entry.count++;
        }
      }
    }

    if (tagMap.size === 0) {
      listEl.append(el('div', { 
        class: 'muted', 
        style: 'line-height: 1.5; padding: 24px 12px;',
        text: 'Теги в сохранённых объектах пока не найдены. Откройте карточки объектов или включите фоновую загрузку, чтобы они появились здесь.' 
      }));
      return;
    }

    // Информационная плашка с пояснением логики работы
    const hintEl = el('div', { class: 'search-tags-hint' },
      el('div', { class: 'search-tags-hint-title', text: '💡 Как работает поиск по тегам' }),
      el('div', { 
        class: 'search-tags-hint-desc', 
        html: 'Список и числа в скобках показывают теги из карточек в памяти устройства. <b>При клике на тег начнётся поиск по всей базе Wikimapia</b> — на карте найдутся и подсветятся <i>все</i> объекты этой категории в видимой области.' 
      })
    );
    listEl.append(hintEl);

    const qLower = query.toLowerCase();
    let tags = Array.from(tagMap.values());
    if (qLower) {
      tags = tags.filter(t => t.title.toLowerCase().includes(qLower));
    }

    // Сортировка по алфавиту
    tags.sort((a, b) => a.title.localeCompare(b.title, 'ru'));

    if (tags.length === 0) {
      listEl.append(el('div', { class: 'muted', text: 'Подходящих тегов не найдено' }));
      return;
    }

    const activeTag = (WM.view && WM.view.getActiveTag) ? WM.view.getActiveTag() : null;
    const wrap = el('div', { class: 'search-tags-wrap' });

    tags.forEach(t => {
      const isActive = activeTag && (activeTag.title === t.title || (t.id && activeTag.id === t.id));
      const chip = el('button', {
        class: 'search-tag-chip' + (isActive ? ' active' : ''),
        title: `Подсветить объекты с тегом «${t.title}»`,
        onclick: () => {
          $('modal-search').classList.remove('open');
          if (WM.view && WM.view.toggleTagFilter) {
            WM.view.toggleTagFilter({ id: t.id, title: t.title });
          }
          showToast(isActive ? `🏷️ Подсветка тега «${t.title}» снята` : `🏷️ Поиск и подсветка: «${t.title}»`);
        }
      },
        el('span', { text: '🏷️ ' + t.title }),
        el('span', { class: 'tag-count', text: `(${t.count})` })
      );
      wrap.append(chip);
    });

    listEl.append(wrap);
  }

  function isSearchWmCatActive(cat, activeTag) {
    if (!cat || !activeTag) return false;
    if (cat.id && activeTag.id && Number(cat.id) === Number(activeTag.id)) return true;
    const catTitle = (cat.title || cat.name || '').trim().toLowerCase();
    const tagTitle = (activeTag.title || '').trim().toLowerCase();
    return !!(catTitle && tagTitle && catTitle === tagTitle);
  }

  function renderWmCategoriesList() {
    const listEl = $('search-results');
    if (!listEl) return;
    const prevScroll = listEl.scrollTop;
    listEl.textContent = '';

    const activeTag = (WM.view && WM.view.getActiveTag) ? WM.view.getActiveTag() : null;
    if (activeTag) {
      listEl.append(
        el('div', { class: 'wm-search-cat-active-banner' },
          el('span', {
            class: 'wm-search-cat-active-title',
            text: `🏷️ На карте подсвечена: «${activeTag.title}»`,
            title: activeTag.title
          }),
          el('div', { class: 'wm-search-cat-active-btns' },
            el('button', {
              type: 'button',
              class: 'btn btn-secondary',
              style: 'font-size: 11px; padding: 4px 8px;',
              text: '📋 Список',
              onclick: () => {
                cancelPendingSearch();
                $('modal-search')?.classList.remove('open');
                clearHistoryState('search');
                openObjectsListModal(false, activeTag);
              }
            }),
            el('button', {
              type: 'button',
              class: 'btn btn-danger-outline',
              style: 'font-size: 11px; padding: 4px 8px;',
              text: '✕ Снять',
              onclick: () => {
                if (WM.view && WM.view.clearTagFilter) WM.view.clearTagFilter();
                renderWmCategoriesList();
                showToast('🏷️ Подсветка категории снята');
              }
            })
          )
        )
      );
    }

    listEl.append(
      el('div', { class: 'search-tags-hint' },
        el('div', { class: 'search-tags-hint-title', text: '🏷️ Поиск категорий Wikimapia' }),
        el('div', {
          class: 'search-tags-hint-desc',
          html: 'Выберите категорию из базы Wikimapia — <b>объекты этой категории подсветятся на карте</b> и будут подгружаться при перемещении.'
        })
      )
    );

    if (searchWmCatsState.loading && !searchWmCatsState.items.length) {
      listEl.append(el('div', { class: 'muted', text: '⏳ Загрузка категорий Wikimapia…' }));
      return;
    }

    if (searchWmCatsState.error && !searchWmCatsState.items.length) {
      listEl.append(
        el('div', { class: 'muted', style: 'padding: 16px 8px;' },
          el('div', { style: 'margin-bottom: 10px;', text: `⚠️ ${searchWmCatsState.error}` }),
          el('button', {
            type: 'button',
            class: 'btn btn-secondary',
            style: 'font-size: 12px; padding: 6px 12px;',
            text: '🔄 Повторить',
            onclick: () => {
              searchWmCatsState.error = '';
              loadWmCategoriesSearch(searchWmCatsState.query, 1, false);
            }
          })
        )
      );
      return;
    }

    if (!searchWmCatsState.items.length) {
      listEl.append(el('div', { class: 'muted', text: 'Подходящих категорий не найдено' }));
      return;
    }

    const wrap = el('div', { class: 'wm-search-cats-list' });
    searchWmCatsState.items.forEach(cat => {
      const isSelected = isSearchWmCatActive(cat, activeTag);
      const itemBtn = el('button', {
        type: 'button',
        class: 'wm-search-cat-item' + (isSelected ? ' active' : ''),
        title: `Подсветить категорию «${cat.title}» на карте`,
        onclick: () => {
          if (WM.isWikimapiaDisabled && WM.isWikimapiaDisabled()) {
            showToast('⚠️ Слой Wikimapia отключён в настройках');
            return;
          }
          cancelPendingSearch();
          $('modal-search')?.classList.remove('open');
          clearHistoryState('search');
          if (WM.view && WM.view.toggleTagFilter) {
            WM.view.toggleTagFilter({ id: cat.id || null, title: cat.title });
          }
          showToast(isSelected
            ? `🏷️ Подсветка категории «${cat.title}» снята`
            : `🏷️ Поиск и подсветка: «${cat.title}»`
          );
        }
      },
        el('span', { class: 'wm-search-cat-left' },
          el('span', { class: 'wm-search-cat-chk', text: isSelected ? '✨' : '🏷️' }),
          cat.icon ? attachWmImgFallback(el('img', { class: 'wm-poly-cat-icon', src: getWmPhotoUrl(cat.icon), alt: '', loading: 'lazy' }), cat.icon) : null,
          el('span', { class: 'wm-search-cat-title', text: cat.title })
        ),
        el('span', { class: 'wm-poly-cat-item-right' },
          cat.amount ? el('span', { class: 'wm-poly-cat-amount', text: cat.amount.toLocaleString(uiLocale()) }) : null,
          cat.id ? el('span', { class: 'wm-search-cat-id', text: `#${cat.id}` }) : null
        )
      );
      wrap.append(itemBtn);
    });

    if (!searchWmCatsState.done) {
      wrap.append(
        el('button', {
          type: 'button',
          class: 'wm-poly-cat-more-btn',
          disabled: !!searchWmCatsState.loadingMore,
          text: searchWmCatsState.loadingMore
            ? '⏳ Загрузка…'
            : `⬇️ Загрузить ещё (${searchWmCatsState.items.length} из ${searchWmCatsState.found})`,
          onclick: () => loadWmCategoriesSearch(searchWmCatsState.query, searchWmCatsState.page + 1, true)
        })
      );
    }

    listEl.append(wrap);
    if (prevScroll > 0) listEl.scrollTop = prevScroll;
  }

  async function loadWmCategoriesSearch(rawQuery = '', page = 1, append = false) {
    if (!WM.api || typeof WM.api.getCategories !== 'function') return;
    const q = String(rawQuery || '').trim();
    const lang = (WM.i18n && WM.i18n.lang === 'en') ? 'en' : 'ru';

    if (
      !append &&
      searchWmCatsState.query === q &&
      searchWmCatsState.lang === lang &&
      searchWmCatsState.items.length > 0 &&
      !searchWmCatsState.error
    ) {
      hideSearchStatus();
      renderWmCategoriesList();
      return;
    }

    const seq = ++searchWmCatsSeq;
    if (!append) {
      searchWmCatsState = {
        query: q,
        lang,
        page: 1,
        found: 0,
        items: [],
        done: false,
        loading: true,
        loadingMore: false,
        error: ''
      };
      renderSearchStatusBar({
        mode: navigator.onLine === false ? 'warn' : 'loading',
        text: q ? 'Поиск категорий Wikimapia…' : 'Загрузка категорий Wikimapia…'
      });
    } else {
      searchWmCatsState.loadingMore = true;
      searchWmCatsState.error = '';
    }
    renderWmCategoriesList();

    try {
      const res = await WM.api.getCategories(q, page, lang);
      if (seq !== searchWmCatsSeq || searchSource !== 'wm-cats') return;

      const incoming = Array.isArray(res && res.categories) ? res.categories : [];
      const merged = append ? [...searchWmCatsState.items] : [];
      const seen = new Set(merged.map(c => c.id || c.title));
      incoming.forEach(c => {
        const key = c.id || c.title;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(c);
        }
      });

      const found = Number(res && res.found) || merged.length;
      searchWmCatsState = {
        query: q,
        lang,
        page,
        found,
        items: merged,
        done: merged.length >= found || incoming.length === 0,
        loading: false,
        loadingMore: false,
        error: ''
      };
      hideSearchStatus();
      renderWmCategoriesList();
    } catch (err) {
      if (seq !== searchWmCatsSeq || searchSource !== 'wm-cats') return;
      searchWmCatsState.loading = false;
      searchWmCatsState.loadingMore = false;
      searchWmCatsState.error = (err && err.message) ? err.message : 'Ошибка загрузки категорий';
      renderSearchStatusBar({
        mode: 'error',
        text: `⚠️ ${searchWmCatsState.error}`
      });
      renderWmCategoriesList();
    }
  }

  // Маркер перехода к координатам поиска
  let searchCoordPin = null;

  function showSearchCoordPin(lat, lon, label, extUrl = '') {
    if (searchCoordPin && WM.map) {
      WM.map.removeLayer(searchCoordPin);
      searchCoordPin = null;
    }

    const pinHtml = `
      <div class="wm-search-pin-wrapper">
        <div class="wm-search-pin-pulse"></div>
        <div class="wm-search-pin-dot">🎯</div>
      </div>
    `;

    searchCoordPin = L.marker([lat, lon], {
      icon: L.divIcon({
        className: 'wm-search-pin-icon',
        html: pinHtml,
        iconSize: [36, 36],
        iconAnchor: [18, 18]
      }),
      zIndexOffset: 1600
    }).addTo(WM.map);

    const coordStr = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    const safeExt = safeUrl(extUrl);
    const popupContent = document.createElement('div');
    popupContent.className = 'wm-search-pin-popup';
    popupContent.innerHTML = `
      <div style="font-weight: 700; font-size: 13px; margin-bottom: 2px;">📍 ${escapeHtml(label || 'Точка по координатам')}</div>
      <div style="font-family: monospace; font-size: 12px; margin-bottom: 8px; color: var(--accent); font-weight: 600;">${coordStr}</div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
        <button type="button" class="btn btn-primary" id="btn-pin-add-marker" style="font-size: 11px; padding: 4px 8px; flex: 1;">📍 Создать метку</button>
        ${safeExt ? `<a href="${safeExt}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary" style="font-size: 11px; padding: 4px 8px; text-decoration: none;">📖 Статья ↗</a>` : ''}
        <button type="button" class="btn btn-secondary" id="btn-pin-copy-coords" style="font-size: 11px; padding: 4px 8px;" title="Скопировать">📋</button>
        <button type="button" class="btn btn-secondary" id="btn-pin-remove" style="font-size: 11px; padding: 4px 8px;" title="Скрыть пин">✕</button>
      </div>
    `;

    L.DomEvent.disableClickPropagation(popupContent);
    L.DomEvent.disableScrollPropagation(popupContent);
    L.DomEvent.on(popupContent, 'pointerdown mousedown touchstart', L.DomEvent.stopPropagation);

    const btnAdd = popupContent.querySelector('#btn-pin-add-marker');
    if (btnAdd) {
      L.DomEvent.on(btnAdd, 'click', (e) => {
        L.DomEvent.stop(e);
        if (searchCoordPin) {
          WM.map.removeLayer(searchCoordPin);
          searchCoordPin = null;
        }
        if (WM.markers && WM.markers.openModal) {
          WM.markers.openModal(null, { lat, lng: lon });
        }
      });
    }

    const btnCopy = popupContent.querySelector('#btn-pin-copy-coords');
    if (btnCopy) {
      L.DomEvent.on(btnCopy, 'click', (e) => {
        L.DomEvent.stop(e);
        copyCoordsString(coordStr);
      });
    }

    const btnRem = popupContent.querySelector('#btn-pin-remove');
    if (btnRem) {
      L.DomEvent.on(btnRem, 'click', (e) => {
        L.DomEvent.stop(e);
        if (searchCoordPin) {
          WM.map.removeLayer(searchCoordPin);
          searchCoordPin = null;
        }
      });
    }

    searchCoordPin.bindPopup(popupContent, {
      offset: [0, -14],
      closeButton: false,
      autoPan: false,
      className: 'wm-search-leaflet-popup'
    }).openPopup();
  }

  const SEARCH_HISTORY_KEY = 'wm_search_history';

  function loadSearchHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveSearchHistory(query) {
    const q = (query || '').trim();
    if (q.length < 2 || !searchPrefs.historyOn) return;
    try {
      const list = loadSearchHistory().filter(x => x.toLowerCase() !== q.toLowerCase());
      list.unshift(q);
      localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, 12)));
    } catch (e) {}
  }

  function parseSearchCoords(raw) {
    const s = (raw || '').trim();
    if (!s) return null;

    // 1. Десятичные градусы: "53.30005, 50.10281" или "53.30005 50.10281"
    const dec = s.match(/^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*°?\s*([NSСЮ]?)\s*[,;\s]+\s*(-?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([EWВЗ]?)\s*$/i);
    if (dec) {
      let lat = parseFloat(dec[1].replace(',', '.'));
      let lon = parseFloat(dec[3].replace(',', '.'));
      const ns = (dec[2] || '').toUpperCase();
      const ew = (dec[4] || '').toUpperCase();
      if (ns === 'S' || ns === 'Ю') lat = -Math.abs(lat);
      if (ew === 'W' || ew === 'З') lon = -Math.abs(lon);
      if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return { lat, lon };
      }
    }

    // 2. Градусы/минуты/секунды: 53°18'00"N 50°06'10"E
    const dmsRe = /(\d{1,3})\s*[°º]\s*(\d{1,2})\s*[′']\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*[″"]?)?\s*([NSСЮEWВЗ])?/gi;
    const parts = [...s.matchAll(dmsRe)];
    if (parts.length === 2) {
      const toDec = (m, isLat) => {
        const deg = parseFloat(m[1]);
        const min = parseFloat(m[2]);
        const sec = m[3] ? parseFloat(m[3].replace(',', '.')) : 0;
        let val = deg + min / 60 + sec / 3600;
        const dir = (m[4] || '').toUpperCase();
        if (isLat && (dir === 'S' || dir === 'Ю')) val = -val;
        if (!isLat && (dir === 'W' || dir === 'З')) val = -val;
        return val;
      };
      const lat = toDec(parts[0], true);
      const lon = toDec(parts[1], false);
      if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return { lat, lon };
      }
    }

    return null;
  }

  function parseWikimapiaId(raw) {
    const s = (raw || '').trim();
    const urlMatch = s.match(/wikimapia\.org\/(\d{4,10})/i) || s.match(/[?&]id=(\d{4,10})/i);
    if (urlMatch) return parseInt(urlMatch[1], 10);
    const idMatch = s.match(/^#(\d{4,10})$/) || s.match(/^(\d{5,10})$/);
    if (idMatch) return parseInt(idMatch[1], 10);
    return null;
  }

  async function fetchJsonWithTimeout(url, parentSignal, timeoutMs = 6000) {
    const ctl = new AbortController();
    let abortedByParent = false;
    const onParentAbort = () => {
      abortedByParent = true;
      ctl.abort();
    };
    if (parentSignal) {
      if (parentSignal.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (abortedByParent) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (err && err.name === 'AbortError') {
        throw new Error('Таймаут ответа');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  function formatSearchDist(distMeters) {
    if (!isFinite(distMeters)) return '';
    if (distMeters < 1000) return `${Math.round(distMeters)} м`;
    const km = distMeters / 1000;
    return `${km < 10 ? km.toFixed(1) : Math.round(km)} км`;
  }

  function closeSearchModalAndGo(lat, lon, zoom = 16, onAfter = null) {
    cancelPendingSearch();
    const modal = $('modal-search');
    if (modal) modal.classList.remove('open');
    const autoWrap = $('search-autocomplete-wrap');
    if (autoWrap) autoWrap.hidden = true;
    clearHistoryState('search');

    if (WM.map && isFinite(lat) && isFinite(lon)) {
      WM.map.flyTo([lat, lon], Math.max(WM.map.getZoom(), zoom), { animate: true });
    }
    if (typeof onAfter === 'function') {
      setTimeout(onAfter, 220);
    }
  }

  function renderSearchEmptyOrHistory() {
    const listEl = $('search-results');
    if (!listEl) return;
    listEl.textContent = '';

    const history = searchPrefs.historyOn ? loadSearchHistory() : [];
    if (history.length) {
      const chipsWrap = el('div', { class: 'search-history-chips' });
      history.forEach(q => {
        chipsWrap.append(el('button', {
          type: 'button',
          class: 'search-history-chip',
          text: `🕒 ${q}`,
          onclick: () => {
            const inp = $('search-input');
            const clr = $('search-clear-btn');
            if (inp) inp.value = q;
            if (clr) clr.hidden = false;
            executeSearch(q);
          }
        }));
      });
      listEl.append(
        el('div', { class: 'search-history-wrap' },
          el('div', { class: 'search-history-title', text: 'Недавние запросы:' }),
          chipsWrap
        )
      );
    }

    listEl.append(el('div', {
      class: 'muted',
      text: 'Введите от 2 символов для поиска…'
    }));
  }

  function renderSearchResultsList(items, center, isStillLoading) {
    const listEl = $('search-results');
    if (!listEl) return;
    listEl.textContent = '';

    if (!items.length) {
      if (!isStillLoading) {
        listEl.append(el('div', {
          class: 'muted',
          text: 'Ничего не найдено. Попробуйте изменить запрос или проверьте источники в ⚙️.'
        }));
      }
      return;
    }

    const sorted = [...items];
    // Координаты всегда наверху, остальные — по настройке сортировки
    sorted.sort((a, b) => {
      if (a.isCoord && !b.isCoord) return -1;
      if (!a.isCoord && b.isCoord) return 1;
      if (searchPrefs.sort === 'distance') {
        const da = a._dist != null ? a._dist : Infinity;
        const db = b._dist != null ? b._dist : Infinity;
        return da - db;
      }
      return (a._order || 0) - (b._order || 0);
    });

    const BADGE_MAP = {
      coord:    { cls: 'search-badge-coord',    label: 'Координаты' },
      cache:    { cls: 'search-badge-saved',    label: 'Память' },
      wm:       { cls: 'search-badge-wm',       label: 'Wikimapia' },
      osm:      { cls: 'search-badge-osm',      label: 'OSM' },
      photon:   { cls: 'search-badge-photon',   label: 'Photon' },
      geonames: { cls: 'search-badge-geonames', label: 'Open-Meteo' },
      wiki:     { cls: 'search-badge-wiki',     label: 'Википедия' },
      inat:     { cls: 'search-badge-inat',     label: 'iNaturalist' },
      geoapify: { cls: 'search-badge-geoapify', label: 'Geoapify' }
    };

    sorted.forEach(item => {
      if (item.source === 'inat' && item.inatObs) {
        const obs = item.inatObs;
        const taxon = obs.taxon || {};
        const ruName = taxon.preferred_common_name || taxon.name || item.title || 'Наблюдение';
        const laName = taxon.name || '';
        const photoUrl = taxon.default_photo?.square_url || obs.photos?.[0]?.url?.replace('square', 'small') || '';
        const distStr = (searchPrefs.showDist && item._dist != null) ? ` · ${formatSearchDist(item._dist)}` : '';

        const row = el('div', {
          class: 'search-result-item inat-search-item',
          onclick: () => {
            closeSearchModalAndGo(item.lat, item.lon, 15, () => {
              if (WM.inat && typeof WM.inat.openObservationModal === 'function') {
                WM.inat.openObservationModal(obs);
              } else {
                showSearchCoordPin(item.lat, item.lon, ruName, `https://www.inaturalist.org/observations/${obs.id}`);
              }
            });
          }
        },
          photoUrl
            ? el('img', { class: 'inat-search-thumb', src: safeUrl(photoUrl), alt: ruName, loading: 'lazy' })
            : el('span', { class: 'inat-search-icon', text: '🌿' }),
          el('div', { class: 'inat-search-meta' },
            el('span', { class: 'inat-search-ru', text: ruName }),
            laName ? el('span', { class: 'inat-search-la', text: laName }) : null,
            el('span', { class: 'inat-search-extra', text: `${item.subtitle || 'iNaturalist'}${distStr}` })
          ),
          el('span', { class: 'inat-search-goto-btn', text: '›' })
        );
        listEl.append(row);
        return;
      }

      const bInfo = BADGE_MAP[item.source] || { cls: 'search-badge-osm', label: item.source };
      const distText = (searchPrefs.showDist && item._dist != null && !item.isCoord)
        ? `📏 ${formatSearchDist(item._dist)}`
        : '';
      const subParts = [distText, item.subtitle].filter(Boolean).join(' · ');

      const row = el('div', {
        class: 'search-result-item' + (item.isCoord ? ' search-result-coord' : ''),
        onclick: () => {
          closeSearchModalAndGo(item.lat, item.lon, item.zoom || 16, () => {
            if (item.wmObj && WM.picker && WM.picker.select) {
              WM.picker.select(item.wmObj, [item.wmObj]);
            } else if (item.wmId && WM.api && WM.api.place) {
              const normWmId = (WM.cache && WM.cache.normId) ? WM.cache.normId(item.wmId) : (Number(item.wmId) || item.wmId);
              showSearchCoordPin(item.lat, item.lon, item.title);
              showToast(`⏳ Загрузка объекта #${normWmId}…`, 2500);
              WM.api.place(normWmId, 'ru').then(d => {
                if (d && WM.picker && WM.picker.select) {
                  let targetObj = (WM.cache && WM.cache.upsertPlaceFromDetail)
                    ? WM.cache.upsertPlaceFromDetail(normWmId, d, null, { lang: 'ru' })
                    : null;
                  if (!targetObj && WM.cache && WM.cache.objects) {
                    targetObj = WM.cache.objects.get(normWmId) || null;
                  }
                  if (!targetObj) {
                    targetObj = {
                      id: normWmId,
                      title: d.title || item.title,
                      bbox: d.location ? {
                        s: parseFloat(d.location.south ?? item.lat - 0.001),
                        n: parseFloat(d.location.north ?? item.lat + 0.001),
                        w: parseFloat(d.location.west ?? item.lon - 0.001),
                        e: parseFloat(d.location.east ?? item.lon + 0.001)
                      } : { s: item.lat - 0.001, n: item.lat + 0.001, w: item.lon - 0.001, e: item.lon + 0.001 }
                    };
                  }
                  WM.picker.select(targetObj, [targetObj]);
                }
              }).catch(() => {});
            } else {
              showSearchCoordPin(item.lat, item.lon, item.title, item.extUrl || '');
            }
          });
        }
      },
        el('div', { class: 'search-res-top' },
          el('span', { class: 'search-res-title', text: item.title }),
          el('span', { class: `search-badge ${bInfo.cls}`, text: bInfo.label })
        ),
        subParts ? el('div', { class: 'search-res-subtitle', text: subParts }) : null
      );

      listEl.append(row);
    });
  }

  function triggerSearchInatAutocomplete(rawVal) {
    const wrap = $('search-autocomplete-wrap');
    const list = $('search-autocomplete-list');
    if (!wrap || !list) return;

    const q = (rawVal || '').trim();
    const enabled = (searchSource === 'inat') || (searchSource === 'all' && searchPrefs.inatAc);
    if (!enabled || q.length < 2) {
      wrap.hidden = true;
      return;
    }

    clearTimeout(searchAcTimer);
    if (searchAcAbort) {
      try { searchAcAbort.abort(); } catch (e) {}
    }

    searchAcTimer = setTimeout(async () => {
      const ctl = new AbortController();
      searchAcAbort = ctl;
      try {
        const url = `https://api.inaturalist.org/v1/taxa/autocomplete?q=${encodeURIComponent(q)}&locale=ru&per_page=7`;
        const data = await fetchJsonWithTimeout(url, ctl.signal, 4500);
        if (ctl.signal.aborted) return;

        const results = Array.isArray(data?.results) ? data.results : [];
        if (!results.length) {
          wrap.hidden = true;
          return;
        }

        list.textContent = '';
        results.forEach(t => {
          const ru = t.preferred_common_name || t.name;
          const la = t.name || '';
          const thumb = t.default_photo?.square_url || '';
          const item = el('div', {
            class: 'inat-autocomplete-item',
            onclick: () => {
              searchInatSelectedTaxon = t;
              const inp = $('search-input');
              const clr = $('search-clear-btn');
              if (inp) inp.value = ru;
              if (clr) clr.hidden = false;
              wrap.hidden = true;
              const applyBtn = $('btn-search-inat-apply-map');
              if (applyBtn && searchSource === 'inat') applyBtn.hidden = false;
              executeSearch(ru);
            }
          },
            thumb
              ? el('img', { class: 'inat-ac-thumb', src: safeUrl(thumb), alt: ru })
              : el('span', { class: 'inat-ac-icon', text: '🌿' }),
            el('div', { class: 'inat-ac-meta' },
              el('span', { class: 'inat-ac-ru', text: ru }),
              la ? el('span', { class: 'inat-ac-la', text: la }) : null
            ),
            t.rank ? el('span', { class: 'inat-ac-badge', text: t.rank }) : null
          );
          list.append(item);
        });
        wrap.hidden = false;
      } catch (e) {
        if (e.name !== 'AbortError') wrap.hidden = true;
      }
    }, 260);
  }

  function executeSettingsSearch() {
    const wrap = $('inat-autocomplete-wrap');
    if (wrap) wrap.hidden = true;
    if (WM.inat && typeof WM.inat.applyFilterToMap === 'function') {
      WM.inat.applyFilterToMap();
    }
  }

  async function executeSearch(rawQuery) {
    const q = (rawQuery || '').trim();

    if (searchSource === 'wm-cats') {
      loadWmCategoriesSearch(q, 1, false);
      return;
    }

    if (searchSource === 'tags') {
      hideSearchStatus();
      renderTagsSearch(q);
      return;
    }

    if (q.length < 2) {
      cancelPendingSearch();
      renderSearchEmptyOrHistory();
      return;
    }

    // Отменяем предыдущий поиск, но сразу создаём новую сессию
    clearTimeout(searchDebounceTimer);
    if (activeSearchAbort) {
      try { activeSearchAbort.abort(); } catch (e) {}
    }
    const seq = ++activeSearchSeq;
    const masterAbort = new AbortController();
    activeSearchAbort = masterAbort;
    const startTime = Date.now();

    const center = WM.map ? WM.map.getCenter() : L.latLng(55.75124, 37.61842);
    const limit = searchPrefs.limit || 8;
    const isNear = searchPrefs.scope !== 'global';

    const collected = [];
    let orderCounter = 0;
    const pushItems = (arr) => {
      arr.forEach(item => {
        if (!isFinite(item.lat) || !isFinite(item.lon)) return;
        item._order = orderCounter++;
        item._dist = center.distanceTo(L.latLng(item.lat, item.lon));
        collected.push(item);
      });
    };

    // 1. Локальное распознавание координат (мгновенно)
    const parsedCoord = parseSearchCoords(q);
    if (parsedCoord) {
      pushItems([{
        isCoord: true,
        source: 'coord',
        title: `${parsedCoord.lat.toFixed(6)}, ${parsedCoord.lon.toFixed(6)}`,
        subtitle: 'Перейти к указанным координатам',
        lat: parsedCoord.lat,
        lon: parsedCoord.lon,
        zoom: 16
      }]);
    }

    const qLower = q.toLowerCase();
    const wmIdFromQuery = parseWikimapiaId(q);

    // Определяем список активных источников для текущей вкладки
    const allSourcesOrder = [
      { id: 'cache',    label: 'Память' },
      { id: 'photon',   label: 'Photon' },
      { id: 'geonames', label: 'Open-Meteo' },
      { id: 'osm',      label: 'OSM' },
      { id: 'wiki',     label: 'Википедия' },
      { id: 'wm',       label: 'Wikimapia' },
      { id: 'inat',     label: 'iNaturalist' },
      { id: 'geoapify', label: 'Geoapify' }
    ];

    let activeSources = [];
    if (searchSource === 'all') {
      activeSources = allSourcesOrder.filter(s => {
        if (s.id === 'geoapify') return !!(searchPrefs.sources.geoapify && searchPrefs.geoapifyKey && searchPrefs.geoapifyKey.trim());
        return searchPrefs.sources[s.id] !== false;
      });
    } else {
      const found = allSourcesOrder.find(s => s.id === searchSource);
      if (found) activeSources = [found];
    }

    if (!activeSources.length) {
      stopSearchStatusTimer();
      renderSearchResultsList(collected, center, false);
      renderSearchStatusBar({
        mode: 'warn',
        text: 'Нет включённых источников поиска (проверьте ⚙️)'
      });
      return;
    }

    const sourceStates = activeSources.map(s => ({ id: s.id, label: s.label, state: 'loading', count: null }));

    const refreshStatus = (done = false) => {
      if (seq !== activeSearchSeq) return;
      const errCount = sourceStates.filter(s => s.state === 'err').length;
      const loadingCount = sourceStates.filter(s => s.state === 'loading').length;

      if (!done && loadingCount > 0) {
        renderSearchStatusBar({
          mode: navigator.onLine === false ? 'warn' : 'loading',
          text: navigator.onLine === false ? '📡 Нет сети (поиск в кэше)…' : `Поиск (${activeSources.length - loadingCount}/${activeSources.length})…`,
          sources: sourceStates,
          startTime
        });
      } else {
        stopSearchStatusTimer();
        if (errCount === sourceStates.length && collected.length === 0) {
          renderSearchStatusBar({
            mode: 'error',
            text: navigator.onLine === false ? '📡 Нет подключения к интернету' : '⚠️ Серверы поиска не ответили',
            sources: sourceStates
          });
        } else if (errCount > 0) {
          renderSearchStatusBar({
            mode: 'warn',
            text: `Готово · часть источников недоступна (${collected.length})`,
            sources: sourceStates
          });
        } else {
          hideSearchStatus();
        }
      }
    };

    stopSearchStatusTimer();
    searchElapsedTimer = setInterval(() => refreshStatus(false), 1000);
    refreshStatus(false);
    renderSearchResultsList(collected, center, true);

    // Описания запросов каждого источника
    const runSource = async (srcObj) => {
      const st = sourceStates.find(s => s.id === srcObj.id);
      const res = [];

      try {
        if (srcObj.id === 'cache') {
          // а) Полигоны Wikimapia в кэше
          if (WM.cache && WM.cache.objects) {
            for (const o of WM.cache.objects.values()) {
              if (!o) continue;
              const title = o.title || '';
              if (title.toLowerCase().includes(qLower) || String(o.id) === q) {
                const c = o.bbox ? { lat: (o.bbox.s + o.bbox.n) / 2, lon: (o.bbox.w + o.bbox.e) / 2 } : null;
                if (c) {
                  res.push({
                    source: 'cache',
                    title: title || `Объект #${o.id}`,
                    subtitle: `Wikimapia (в памяти) · #${o.id}`,
                    lat: c.lat,
                    lon: c.lon,
                    wmObj: o,
                    zoom: 16
                  });
                }
              }
              if (res.length >= limit) break;
            }
          }
          // б) Сохранённые координаты
          const saved = loadSearchHistory ? loadSavedCoords() : [];
          for (const item of saved) {
            if (res.length >= limit * 2) break;
            if ((item.name || '').toLowerCase().includes(qLower)) {
              res.push({
                source: 'cache',
                title: `📌 ${item.name}`,
                subtitle: 'Сохранённая точка',
                lat: Number(item.lat),
                lon: Number(item.lon),
                zoom: item.zoom || 16
              });
            }
          }
        } else if (srcObj.id === 'wm') {
          let foundById = false;
          if (wmIdFromQuery && WM.api && WM.api.place) {
            try {
              const d = await WM.api.place(wmIdFromQuery, 'ru');
              if (d && d.location) {
                const lat = parseFloat(d.location.lat ?? ((+d.location.south + +d.location.north) / 2));
                const lon = parseFloat(d.location.lon ?? ((+d.location.west + +d.location.east) / 2));
                if (isFinite(lat) && isFinite(lon)) {
                  foundById = true;
                  res.push({
                    source: 'wm',
                    title: d.title || d.name || `Объект #${wmIdFromQuery}`,
                    subtitle: `ID #${wmIdFromQuery}`,
                    lat,
                    lon,
                    wmId: wmIdFromQuery,
                    zoom: 16
                  });
                }
              }
            } catch (e) {}
          }
          if (foundById) {
            // Уже нашли конкретный объект по точному ID / ссылке
          } else if (WM.api && typeof WM.api.search === 'function') {
            const arr = await WM.api.search(q, center.lat, center.lng, {
              limit,
              signal: masterAbort.signal,
              scope: searchPrefs.scope
            });
            (arr || []).slice(0, limit).forEach(p => {
              const loc = p.location || {};
              const lat = parseFloat(
                p.lat ?? loc.lat ??
                ((loc.north != null && loc.south != null) ? (+loc.north + +loc.south) / 2 : NaN)
              );
              const lon = parseFloat(
                p.lon ?? loc.lon ??
                ((loc.east != null && loc.west != null) ? (+loc.east + +loc.west) / 2 : NaN)
              );
              if (isFinite(lat) && isFinite(lon)) {
                let title = (p.title || p.name || p.place_name || p.object_title || '').trim();
                if (!title && (p.urlhtml || p.url)) {
                  const slugM = String(p.urlhtml || p.url).match(/\/\d+(?:\/[a-z]{2,3})?\/([^/?#]+)/i);
                  if (slugM && slugM[1]) {
                    try { title = decodeURIComponent(slugM[1]).replace(/[-_]+/g, ' ').trim(); } catch (e) {}
                  }
                }
                const locParts = [loc.place, loc.city, loc.state, loc.country]
                  .filter(Boolean)
                  .filter((v, idx, a) => a.indexOf(v) === idx);
                res.push({
                  source: 'wm',
                  title: title || `Объект #${p.id}`,
                  subtitle: p.subtitle || locParts.join(', ') || 'Wikimapia',
                  lat,
                  lon,
                  wmId: p.id,
                  zoom: 16
                });
              }
            });
          } else {
            const pool = WM.api?.getPoolStatus ? WM.api.getPoolStatus() : { key: 'example' };
            const key = pool.key || 'example';
            const wmUrl = `https://api.wikimapia.org/?key=${encodeURIComponent(key)}&function=place.search&q=${encodeURIComponent(q)}&lat=${center.lat.toFixed(4)}&lon=${center.lng.toFixed(4)}&format=json&count=${limit}&language=ru`;
            let data = null;
            try {
              data = await fetchJsonWithTimeout(wmUrl, masterAbort.signal, 5000);
            } catch (directErr) {
              if (directErr.name === 'AbortError' || masterAbort.signal.aborted) throw directErr;
              if (WM.api?.netMode !== 'direct') {
                data = await fetchJsonWithTimeout('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(wmUrl), masterAbort.signal, 5500);
              } else {
                throw directErr;
              }
            }
            const places = Array.isArray(data?.folder) ? data.folder : (Array.isArray(data?.places) ? data.places : []);
            places.slice(0, limit).forEach(p => {
              const loc = p.location || {};
              const lat = parseFloat(loc.lat ?? p.lat ?? ((+loc.north + +loc.south) / 2));
              const lon = parseFloat(loc.lon ?? p.lon ?? ((+loc.east + +loc.west) / 2));
              if (isFinite(lat) && isFinite(lon)) {
                res.push({
                  source: 'wm',
                  title: p.name || p.title || `Объект #${p.id}`,
                  subtitle: [loc.place, loc.city, loc.country].filter(Boolean).join(', ') || 'Wikimapia',
                  lat,
                  lon,
                  wmId: p.id,
                  zoom: 16
                });
              }
            });
          }
        } else if (srcObj.id === 'osm') {
          const nearParams = (isNear && WM.map)
            ? (() => {
                const b = WM.map.getBounds().pad(0.8);
                return `&viewbox=${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)},${b.getSouth().toFixed(4)}`;
              })()
            : '';
          const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&limit=${limit}&accept-language=ru${nearParams}`;
          const data = await fetchJsonWithTimeout(url, masterAbort.signal, 6500);
          (Array.isArray(data) ? data : []).forEach(p => {
            res.push({
              source: 'osm',
              title: p.name || (p.display_name ? p.display_name.split(',')[0] : q),
              subtitle: p.display_name || p.type || 'OpenStreetMap',
              lat: parseFloat(p.lat),
              lon: parseFloat(p.lon),
              zoom: 14
            });
          });
        } else if (srcObj.id === 'photon') {
          const nearQ = isNear ? `&lat=${center.lat.toFixed(4)}&lon=${center.lng.toFixed(4)}` : '';
          const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=${limit}${nearQ}`;
          const data = await fetchJsonWithTimeout(url, masterAbort.signal, 5500);
          (Array.isArray(data?.features) ? data.features : []).forEach(f => {
            const coords = f.geometry?.coordinates;
            const pr = f.properties || {};
            if (Array.isArray(coords) && coords.length >= 2) {
              res.push({
                source: 'photon',
                title: pr.name || pr.street || pr.city || q,
                subtitle: [pr.city, pr.state, pr.country].filter(Boolean).join(', ') || pr.osm_value || 'Photon',
                lat: parseFloat(coords[1]),
                lon: parseFloat(coords[0]),
                zoom: 14
              });
            }
          });
        } else if (srcObj.id === 'geonames') {
          const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=${limit}&language=ru&format=json`;
          const data = await fetchJsonWithTimeout(url, masterAbort.signal, 5500);
          (Array.isArray(data?.results) ? data.results : []).forEach(r => {
            res.push({
              source: 'geonames',
              title: r.name || q,
              subtitle: [r.admin1, r.country, r.elevation != null ? `${Math.round(r.elevation)} м` : ''].filter(Boolean).join(', '),
              lat: parseFloat(r.latitude),
              lon: parseFloat(r.longitude),
              zoom: 13
            });
          });
        } else if (srcObj.id === 'wiki') {
          const url = `https://ru.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=${Math.min(limit, 15)}&prop=coordinates|info&inprop=url&colimit=max&format=json&origin=*`;
          const data = await fetchJsonWithTimeout(url, masterAbort.signal, 5500);
          const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
          pages.sort((a, b) => (a.index || 0) - (b.index || 0));
          pages.forEach(p => {
            const c = Array.isArray(p.coordinates) ? p.coordinates[0] : null;
            if (c) {
              res.push({
                source: 'wiki',
                title: p.title,
                subtitle: 'Статья с координатами · Википедия',
                lat: parseFloat(c.lat),
                lon: parseFloat(c.lon),
                extUrl: p.fullurl || '',
                zoom: 14
              });
            }
          });
        } else if (srcObj.id === 'inat') {
          const taxonParam = (searchSource === 'inat' && searchInatSelectedTaxon?.id)
            ? `&taxon_id=${searchInatSelectedTaxon.id}`
            : `&q=${encodeURIComponent(q)}`;
          let boundsParam = '';
          if (searchSource === 'inat' && searchInatType === 'screen' && WM.map) {
            const b = WM.map.getBounds();
            boundsParam = `&swlat=${b.getSouth().toFixed(4)}&swlng=${b.getWest().toFixed(4)}&nelat=${b.getNorth().toFixed(4)}&nelng=${b.getEast().toFixed(4)}`;
          } else if (isNear) {
            boundsParam = `&lat=${center.lat.toFixed(4)}&lng=${center.lng.toFixed(4)}&radius=120`;
          }
          const url = `https://api.inaturalist.org/v1/observations?per_page=${limit}&locale=ru&order_by=votes${taxonParam}${boundsParam}`;
          const data = await fetchJsonWithTimeout(url, masterAbort.signal, 6500);
          (Array.isArray(data?.results) ? data.results : []).forEach(obs => {
            const coords = obs.geojson?.coordinates;
            let lat = NaN, lon = NaN;
            if (Array.isArray(coords) && coords.length >= 2) {
              lon = parseFloat(coords[0]);
              lat = parseFloat(coords[1]);
            } else if (typeof obs.location === 'string' && obs.location.includes(',')) {
              const parts = obs.location.split(',');
              lat = parseFloat(parts[0]);
              lon = parseFloat(parts[1]);
            }
            if (isFinite(lat) && isFinite(lon)) {
              res.push({
                source: 'inat',
                title: obs.taxon?.preferred_common_name || obs.taxon?.name || obs.species_guess || 'Наблюдение',
                subtitle: obs.place_guess || obs.observed_on || 'iNaturalist',
                lat,
                lon,
                inatObs: obs,
                zoom: 15
              });
            }
          });
        } else if (srcObj.id === 'geoapify') {
          const key = (searchPrefs.geoapifyKey || '').trim();
          if (!key) throw new Error('Нет ключа');
          const nearBias = isNear ? `&bias=proximity:${center.lng.toFixed(4)},${center.lat.toFixed(4)}` : '';
          const url = `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(q)}&limit=${limit}&lang=ru${nearBias}&apiKey=${encodeURIComponent(key)}`;
          const data = await fetchJsonWithTimeout(url, masterAbort.signal, 5500);
          (Array.isArray(data?.features) ? data.features : []).forEach(f => {
            const pr = f.properties || {};
            res.push({
              source: 'geoapify',
              title: pr.name || pr.address_line1 || q,
              subtitle: pr.formatted || pr.country || 'Geoapify',
              lat: parseFloat(pr.lat),
              lon: parseFloat(pr.lon),
              zoom: 15
            });
          });
        }

        if (seq !== activeSearchSeq || masterAbort.signal.aborted) return;
        st.state = 'ok';
        st.count = res.length;
        pushItems(res);
      } catch (err) {
        if (seq !== activeSearchSeq || err.name === 'AbortError' || masterAbort.signal.aborted) return;
        st.state = 'err';
      }

      if (seq === activeSearchSeq) {
        renderSearchResultsList(collected, center, sourceStates.some(s => s.state === 'loading'));
        refreshStatus(false);
      }
    };

    try {
      await Promise.allSettled(activeSources.map(runSource));
    } finally {
      if (seq === activeSearchSeq) {
        activeSearchAbort = null;
        if (collected.length > 0) saveSearchHistory(q);
        renderSearchResultsList(collected, center, false);
        refreshStatus(true);
      }
    }
  }

 const DEFAULT_SEARCH_PREFS = {
    sources: {
      cache: true,
      wm: true,
      osm: true,
      photon: true,
      geonames: true,
      wiki: true,
      inat: true,
      geoapify: true
    },
    scope: 'near',
    sort: 'sources',
    limit: 8,
    showDist: true,
    inatAc: false,
    historyOn: true,
    geoapifyKey: ''
  };

  function loadSearchPrefs() {
    try {
      const raw = localStorage.getItem('wm_search_prefs');
      if (!raw) return { ...DEFAULT_SEARCH_PREFS, sources: { ...DEFAULT_SEARCH_PREFS.sources } };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SEARCH_PREFS,
        ...parsed,
        sources: { ...DEFAULT_SEARCH_PREFS.sources, ...(parsed.sources || {}) }
      };
    } catch (e) {
      return { ...DEFAULT_SEARCH_PREFS, sources: { ...DEFAULT_SEARCH_PREFS.sources } };
    }
  }

  let searchPrefs = loadSearchPrefs();
  WM.ui.getSearchPrefs = () => ({
    ...searchPrefs,
    sources: { ...searchPrefs.sources }
  });

  function saveSearchPrefs() {
    try {
      localStorage.setItem('wm_search_prefs', JSON.stringify(searchPrefs));
    } catch (e) {}
  }

  function initSearchUI() {
    const btnSearch = $('btn-search');
    const modalSearch = $('modal-search');
    const inputSearch = $('search-input');
    const btnClear = $('search-clear-btn');
    const inatToolbar = $('search-inat-toolbar');
    const autoWrap = $('search-autocomplete-wrap');

    const btnSettings = $('btn-search-settings');
    const settingsPanel = $('search-settings-panel');
    const btnSettingsClose = $('btn-search-settings-close');
    const searchTabs = modalSearch ? modalSearch.querySelector('.search-tabs') : null;

    const closeSearchSettingsPanel = () => {
      if (settingsPanel) settingsPanel.hidden = true;
      if (btnSettings) btnSettings.classList.remove('active');
    };

    const syncSearchSettingsUI = () => {
      document.querySelectorAll('#search-settings-panel .js-search-src-chk').forEach(chk => {
        const src = chk.dataset.src;
        if (src) chk.checked = searchPrefs.sources[src] !== false;
      });
      if ($('search-pref-scope')) $('search-pref-scope').value = searchPrefs.scope || 'near';
      if ($('search-pref-sort')) $('search-pref-sort').value = searchPrefs.sort || 'sources';
      if ($('search-pref-limit')) $('search-pref-limit').value = String(searchPrefs.limit || 8);
      if ($('search-pref-show-dist')) $('search-pref-show-dist').checked = searchPrefs.showDist !== false;
      if ($('search-pref-inat-ac')) $('search-pref-inat-ac').checked = !!searchPrefs.inatAc;
      if ($('search-pref-history-on')) $('search-pref-history-on').checked = searchPrefs.historyOn !== false;

      const keyInp = $('search-pref-geoapify-key');
      const keyClr = $('btn-search-geoapify-clear');
      const geoapifyTab = $('search-tab-geoapify');
      const hasKey = !!(searchPrefs.geoapifyKey && searchPrefs.geoapifyKey.trim());
      if (keyInp && keyInp.value !== (searchPrefs.geoapifyKey || '')) {
        keyInp.value = searchPrefs.geoapifyKey || '';
      }
      if (keyClr) keyClr.hidden = !hasKey;
      if (geoapifyTab) geoapifyTab.hidden = !hasKey;
    };

    syncSearchSettingsUI();

    if (btnSettings && settingsPanel) {
      btnSettings.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const willOpen = settingsPanel.hidden;
        if (willOpen) {
          syncSearchSettingsUI();
          if (autoWrap) autoWrap.hidden = true;
        }
        settingsPanel.hidden = !willOpen;
        btnSettings.classList.toggle('active', willOpen);
      };
    }

    if (btnSettingsClose) {
      btnSettingsClose.onclick = () => closeSearchSettingsPanel();
    }

    document.querySelectorAll('#search-settings-panel .js-search-src-chk').forEach(chk => {
      chk.onchange = () => {
        const src = chk.dataset.src;
        if (src) {
          searchPrefs.sources[src] = chk.checked;
          saveSearchPrefs();
          if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
        }
      };
    });

    $('search-pref-scope')?.addEventListener('change', (e) => {
      searchPrefs.scope = e.target.value;
      saveSearchPrefs();
      if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
    });

    $('search-pref-sort')?.addEventListener('change', (e) => {
      searchPrefs.sort = e.target.value;
      saveSearchPrefs();
      if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
    });

    $('search-pref-limit')?.addEventListener('change', (e) => {
      searchPrefs.limit = parseInt(e.target.value, 10) || 8;
      saveSearchPrefs();
      if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
    });

    $('search-pref-show-dist')?.addEventListener('change', (e) => {
      searchPrefs.showDist = e.target.checked;
      saveSearchPrefs();
      if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
    });

    $('search-pref-inat-ac')?.addEventListener('change', (e) => {
      searchPrefs.inatAc = e.target.checked;
      saveSearchPrefs();
    });

    $('search-pref-history-on')?.addEventListener('change', (e) => {
      searchPrefs.historyOn = e.target.checked;
      saveSearchPrefs();
      if (typeof executeSearch === 'function' && !inputSearch.value.trim()) {
        executeSearch('');
      }
    });

    const geoKeyInp = $('search-pref-geoapify-key');
    const geoKeyClr = $('btn-search-geoapify-clear');
    const applyGeoapifyKey = (val) => {
      searchPrefs.geoapifyKey = (val || '').trim();
      saveSearchPrefs();
      syncSearchSettingsUI();
      if (!searchPrefs.geoapifyKey && searchSource === 'geoapify') {
        modalSearch?.querySelector('.search-tab-btn[data-source="all"]')?.click();
      } else if (typeof executeSearch === 'function') {
        executeSearch(inputSearch.value);
      }
    };
    geoKeyInp?.addEventListener('input', (e) => applyGeoapifyKey(e.target.value));
    geoKeyClr?.addEventListener('click', () => {
      applyGeoapifyKey('');
      geoKeyInp?.focus();
    });

    $('btn-search-history-clear')?.addEventListener('click', () => {
      try { localStorage.removeItem('wm_search_history'); } catch (e) {}
      if (typeof executeSearch === 'function' && !inputSearch.value.trim()) {
        executeSearch('');
      }
      showToast('🗑️ История поиска очищена');
    });

    $('btn-search-prefs-reset')?.addEventListener('click', () => {
      searchPrefs = {
        ...DEFAULT_SEARCH_PREFS,
        sources: { ...DEFAULT_SEARCH_PREFS.sources }
      };
      saveSearchPrefs();
      syncSearchSettingsUI();
      if (searchSource === 'geoapify') {
        modalSearch?.querySelector('.search-tab-btn[data-source="all"]')?.click();
      } else if (typeof executeSearch === 'function') {
        executeSearch(inputSearch.value);
      }
      showToast('↺ Настройки поиска сброшены');
    });

    // Горизонтальная прокрутка полосы вкладок мышкой (перетаскиванием и колесом)
    if (searchTabs && !searchTabs._scrollBound) {
      searchTabs._scrollBound = true;
      let isDraggingTabs = false;
      let tabsMoved = false;
      let startX = 0;
      let startScrollLeft = 0;
      let suppressTabClickUntil = 0;

      searchTabs.addEventListener('dragstart', (e) => e.preventDefault());

      searchTabs.addEventListener('click', (e) => {
        if (Date.now() < suppressTabClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      searchTabs.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (searchTabs.scrollWidth <= searchTabs.clientWidth) return;
        isDraggingTabs = true;
        tabsMoved = false;
        startX = e.clientX;
        startScrollLeft = searchTabs.scrollLeft;
      });

      window.addEventListener('pointermove', (e) => {
        if (!isDraggingTabs || e.pointerType !== 'mouse') return;
        const dx = e.clientX - startX;
        if (!tabsMoved && Math.abs(dx) > 5) {
          tabsMoved = true;
          searchTabs.classList.add('is-dragging');
        }
        if (tabsMoved) {
          searchTabs.scrollLeft = startScrollLeft - dx;
        }
      });

      const endTabsDrag = (e) => {
        if (!isDraggingTabs) return;
        if (e.pointerType && e.pointerType !== 'mouse') return;
        isDraggingTabs = false;
        searchTabs.classList.remove('is-dragging');
        if (tabsMoved) {
          suppressTabClickUntil = Date.now() + 250;
        }
        tabsMoved = false;
      };

      window.addEventListener('pointerup', endTabsDrag);
      window.addEventListener('pointercancel', endTabsDrag);

      searchTabs.addEventListener('wheel', (e) => {
        if (searchTabs.scrollWidth <= searchTabs.clientWidth) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) {
          e.preventDefault();
          searchTabs.scrollLeft += delta;
        }
      }, { passive: false });
    }

    if (modalSearch) {
      modalSearch.addEventListener('click', (e) => {
        if (e.target === modalSearch) {
          cancelPendingSearch();
          closeSearchSettingsPanel();
          modalSearch.classList.remove('open');
          clearHistoryState('search');
          if (autoWrap) autoWrap.hidden = true;
        }
      });
    }

    if (btnSearch) {
      btnSearch.onclick = () => {
        pushHistoryState('search');
        closeSearchSettingsPanel();
        modalSearch.classList.add('open');
        setTimeout(() => inputSearch.focus(), 100);
        if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
      };
    }

    $('search-x').onclick = () => {
      cancelPendingSearch();
      closeSearchSettingsPanel();
      modalSearch.classList.remove('open');
      clearHistoryState('search');
      if (autoWrap) autoWrap.hidden = true;
    };

    inputSearch.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(searchDebounceTimer);
        if (autoWrap) autoWrap.hidden = true;
        executeSearch(inputSearch.value);
      }
    };

    inputSearch.oninput = () => {
      const val = inputSearch.value;
      btnClear.hidden = !val;
      searchInatSelectedTaxon = null;
      triggerSearchInatAutocomplete(val);
      clearTimeout(searchDebounceTimer);

      if (searchSource === 'wm-cats') {
        stopSearchStatusTimer();
        renderSearchStatusBar({
          mode: navigator.onLine === false ? 'warn' : 'loading',
          text: navigator.onLine === false
            ? '📡 Нет подключения к интернету…'
            : (val.trim() ? 'Поиск категорий Wikimapia…' : 'Загрузка категорий Wikimapia…')
        });
      } else if (searchSource !== 'tags' && val.trim().length >= 2) {
        stopSearchStatusTimer();
        renderSearchStatusBar({
          mode: navigator.onLine === false ? 'warn' : 'loading',
          text: navigator.onLine === false
            ? '📡 Нет подключения к интернету…'
            : 'Подготовка поискового запроса…'
        });
      } else if (searchSource !== 'tags') {
        hideSearchStatus();
      }

      searchDebounceTimer = setTimeout(() => {
        executeSearch(val);
      }, searchSource === 'wm-cats' ? 280 : 350);
    };

    btnClear.onclick = () => {
      cancelPendingSearch();
      inputSearch.value = '';
      if (typeof searchInatSelectedTaxon !== 'undefined') searchInatSelectedTaxon = null;
      btnClear.hidden = true;
      if (autoWrap) autoWrap.hidden = true;
      const applyBtn = $('btn-search-inat-apply-map');
      if (applyBtn) applyBtn.hidden = true;
      if (typeof executeSearch === 'function') executeSearch('');
      inputSearch.focus();
    };

    // Скрытие подсказок при клике вне поля ввода
    document.addEventListener('click', (e) => {
      if (autoWrap && !autoWrap.hidden && !e.target.closest('#modal-search .search-input-wrap') && !e.target.closest('#search-autocomplete-wrap')) {
        autoWrap.hidden = true;
      }
    });

    // Переключение типа поиска iNaturalist: На экране / Общий
    document.querySelectorAll('#search-inat-type-segmented .inat-search-type-btn').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('#search-inat-type-segmented .inat-search-type-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        if (typeof searchInatType !== 'undefined') searchInatType = btn.dataset.type;
        if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
      };
    });

    // Кнопка «👁️ Показать на карте» в окне поиска
    const btnApplyInat = $('btn-search-inat-apply-map');
    if (btnApplyInat) {
      btnApplyInat.onclick = () => {
        if (WM.inat && WM.inat.applyFilterToMap) {
          const taxon = typeof searchInatSelectedTaxon !== 'undefined' ? searchInatSelectedTaxon : null;
          WM.inat.applyFilterToMap(inputSearch.value, taxon);
        }
      };
    }

    // Переключение вкладок поиска со свайпом и прокруткой в фокус
    (modalSearch ? modalSearch.querySelectorAll('.search-tab-btn') : document.querySelectorAll('.search-tab-btn')).forEach(tabBtn => {
      tabBtn.onclick = () => {
        cancelPendingSearch();
        const scope = modalSearch || document;
        scope.querySelectorAll('.search-tab-btn').forEach(b => b.classList.remove('active'));
        tabBtn.classList.add('active');
        searchSource = tabBtn.dataset.source;

        // Плавная автопрокрутка нажатой вкладки в видимую зону
        tabBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });

        if (searchSource === 'inat') {
          if (inatToolbar) inatToolbar.hidden = false;
          inputSearch.placeholder = 'Растения, грибы, птицы (рус / лат)…';
        } else if (searchSource === 'wm-cats') {
          if (inatToolbar) inatToolbar.hidden = true;
          if (autoWrap) autoWrap.hidden = true;
          inputSearch.placeholder = 'Поиск категорий Wikimapia (школа, парк, завод)…';
        } else if (searchSource === 'tags') {
          if (inatToolbar) inatToolbar.hidden = true;
          if (autoWrap) autoWrap.hidden = true;
          inputSearch.placeholder = 'Фильтр по сохранённым тегам…';
        } else {
          if (inatToolbar) inatToolbar.hidden = true;
          if (autoWrap) autoWrap.hidden = true;
          inputSearch.placeholder = 'Название, адрес или ID Wikimapia…';
        }

        if (typeof executeSearch === 'function') executeSearch(inputSearch.value);
      };
    });
  }

  function populateStyleInputs() {
    const v = WM.view.getVectorStyle();
    const rWidth = $('rast-width');
    const rWidthVal = $('rast-width-val');
    if (rWidth) rWidth.value = rasterStyle.morphRadius || 0;
    if (rWidthVal) rWidthVal.textContent = formatMorphLabel(rasterStyle.morphRadius || 0);
    $('vec-stroke-color').value = v.color;
    $('vec-stroke-color-val').textContent = v.color;
    $('vec-stroke-width').value = v.weight;
    $('vec-stroke-width-val').textContent = v.weight + ' px';
    $('vec-fill-color').value = v.fillColor;
    $('vec-fill-color-val').textContent = v.fillColor;
    $('vec-fill-opacity').value = Math.round(v.fillOpacity * 100);
    $('vec-fill-opacity-val').textContent = Math.round(v.fillOpacity * 100) + '%';
    $('vec-hover-color').value = v.hoverColor;
    $('vec-hover-color-val').textContent = v.hoverColor;
    $('vec-sel-color').value = v.selectedColor;
    $('vec-sel-color-val').textContent = v.selectedColor;

    $('rast-tint-enabled').checked = !!rasterStyle.tintEnabled;
    $('rast-tint-color').value = rasterStyle.tintColor || '#8B4513';
    $('rast-tint-color-val').textContent = rasterStyle.tintColor || '#8B4513';
    const row = $('rast-tint-color-row');
    if (row) row.style.display = rasterStyle.tintEnabled ? 'flex' : 'none';

    $('rast-opacity').value = rasterStyle.opacity;
    $('rast-opacity-val').textContent = rasterStyle.opacity + '%';
    $('rast-contrast').value = rasterStyle.contrast;
    $('rast-contrast-val').textContent = rasterStyle.contrast + '%';
    $('rast-saturate').value = rasterStyle.saturate;
    $('rast-saturate-val').textContent = rasterStyle.saturate + '%';
    $('rast-brightness').value = rasterStyle.brightness;
    $('rast-brightness-val').textContent = rasterStyle.brightness + '%';
    $('rast-shadow').checked = rasterStyle.shadow;
    $('rast-invert').checked = rasterStyle.invert;
  }

  function readVectorInputs() {
    return {
      color: $('vec-stroke-color').value,
      weight: parseFloat($('vec-stroke-width').value),
      fillColor: $('vec-fill-color').value,
      fillOpacity: parseFloat($('vec-fill-opacity').value) / 100,
      hoverColor: $('vec-hover-color').value,
      selectedColor: $('vec-sel-color').value
    };
  }

  function readRasterInputs() {
    return {
      opacity: parseInt($('rast-opacity').value, 10),
      contrast: parseInt($('rast-contrast').value, 10),
      saturate: parseInt($('rast-saturate').value, 10),
      brightness: parseInt($('rast-brightness').value, 10),
      shadow: $('rast-shadow').checked,
      invert: $('rast-invert').checked,
      tintEnabled: $('rast-tint-enabled').checked,
      tintColor: $('rast-tint-color').value,
      morphRadius: parseFloat($('rast-width').value) || 0 // <-- НОВОЕ
    };
  }

  function initMobileTooltips() {
    const tooltipEl = $('ui-tooltip');
    let holdTimer = null;
    let targetEl = null;
    let touchStartPt = null;
    let longPressTriggered = false;
    let hideTimer = null;

    const TOOLTIPS = {
      // Кнопки с собственным удержанием исключаем из всплывающих тултипов:
      'btn-theme-toggle': null,
      'btn-compass': null,
      'btn-quick-swap-map': null,
      'btn-mode-toggle': () => {
        const isCross = WM.picker && WM.picker.getMode() === 'cross';
        return isCross 
          ? '🎯 Режим «Перекрестие»\nНаведите прицел в центре экрана для выбора объекта (тапните для смены на палец)' 
          : '👆 Режим «Палец»\nВыбирайте объекты прямым нажатием на карту (тапните для смены на прицел)';
      },
      'btn-track-record': () => (WM.tracker && WM.tracker.isRecording())
        ? (WM.tracker.isPaused() ? '⏸️ Запись трека на паузе' : '⏺️ Идёт запись трека (нажмите для управления)')
        : '⏺️ Запись трека: фиксация пройденного пути с защитой от сбоев и экспортом в GPX',
      'btn-measure': () => '📏 Линейка: измерение расстояний на карте, добавление узлов и нескольких треков',
      'btn-polygons': () => '⬠ Полигоны: рисование областей на карте, стилизация и экспорт в GeoJSON',
      'btn-add-marker': () => '📍 Добавить метку: создать заметку с эмодзи в центре экрана с возможностью перемещения',
      'btn-download-area': () => '📥 Скачать область: сохранить контуры и описания видимой области для автономной работы',
      'btn-location': () => (WM.followMode && WM.followMode.isActive())
        ? '🎯 Режим слежения: активен\nУдерживайте или сдвиньте карту для отключения'
        : '🛰️ Моя геопозиция\nНажатие — показать координаты, удержание — режим слежения (прилипание камеры)',
      'btn-manual-pdr': () => (WM.manualPdr && WM.manualPdr.isActive())
        ? '📍 Ведение по датчикам активно\nНажмите для возврата к штатному GPS'
        : '📍 Поместить точку GPS сюда\nПривязать координаты к центру экрана и включить шагомер',
      'btn-motion-toggle': () => {
        const tail = WM.motionTail ? WM.motionTail.isEnabled() : false;
        const vector = WM.motionVector ? WM.motionVector.isEnabled() : false;
        if (tail && !vector) return '🐾 Хвост движения (активен)\nНажмите для включения траектории';
        if (tail && vector) return '🐾↗️ Хвост и траектория (активны)\nНажмите для выключения';
        if (!tail && vector) return '↗️ Траектория движения (активна)\nНажмите для выключения';
        return '🐾 Хвост и траектория (выключены)\nНажмите для включения хвоста';
      },
      'btn-gps-dist': () => (WM.gpsDist && WM.gpsDist.isActive()) ? '🧭 Расстояние до GPS: активно\nНажмите, чтобы отключить линию' : '🧭 Расстояние до GPS\nПоказывает прямую линию и расстояние от центра экрана до вашей геопозиции',
      'btn-wakelock-toggle': () => (WM.wakeLock && WM.wakeLock.isManualActive && WM.wakeLock.isManualActive())
        ? '🔆 Удержание экрана включено\nЭкран не гаснет, пока кнопка активна'
        : '🔆 Не гасить экран\nНажмите, чтобы экран оставался включённым',
      'btn-theme-toggle': () => '🌙/☀️ Смена темы: переключение между тёмной и светлой темой оформления',
      'btn-compass': () => '🧭 Компас ориентации: стрелка указывает на географический Север. Нажмите для калибровки и азимута',
      'btn-settings': () => '⚙️ Настройки: режимы расхода API, управление ключами, оформление контуров и экспорт',
      'btn-search': () => '🔍 Поиск: поиск по названию, адресу, координатам или ID Wikimapia',
      'limit-badge': () => '🔑 Лимит API: число обращений к сайту Wikimapia за сутки (сброс в полночь по времени PT)',
      'limit-row': () => '🔑 Лимит API: состояние квоты текущего ключа и кнопка принудительного обновления',
      'btn-force-refresh': () => '🔄 Обновить: сбросить ограничения и принудительно догрузить недостающие полигоны на экране',
      'btn-get-key-top': () => '🔑 Добавить ключ: открыть настройки для добавления API-ключа Wikimapia',
      'status': () => 'ℹ️ Статус системы: текущий режим загрузки, число объектов в памяти и состояние сети',
      'tag-filter-badge': () => '🏷️ Фильтр тега: подсвечены только объекты выбранной категории',
      'tag-filter-refresh': () => '🔄 Искать тег: найти объекты данной категории на текущем видимом экране',
      'tag-filter-clear': () => '✕ Сбросить тег: вернуть стандартное отображение всех объектов',
      'hover-pill': () => '📑 Карточка объекта: нажмите, чтобы открыть полное описание, фотографии и отзывы',
      'crosshair': () => '✛ Прицел: центр экрана для точечного выбора и загрузки объектов',
      'btn-measure-undo': () => '↩ Отменить узел: удалить последнюю поставленную точку измерения',
      'btn-measure-finish': () => '✓ Фиксация: зафиксировать измерение или продолжить добавление узлов',
      'btn-measure-clear': () => '🗑️ Удалить измерение: стереть текущую линию с карты',
      'btn-measure-close': () => '✕ Закрыть линейку: скрыть панель измерений с экрана',
      'btn-quick-swap-map': () => '🔀 Быстрая смена: нажатие — переключить, долгое удержание — выбрать вторую карту',
      'btn-measure-new': () => '＋ Новое измерение: начать рисовать ещё одну независимую линию',
      'btn-measure-rename': () => '✏️ Переименовать: изменить название текущего измерения'
    };

    function getTooltipText(elem) {
      if (!elem) return '';
      if (elem.id && TOOLTIPS[elem.id]) {
        return typeof TOOLTIPS[elem.id] === 'function' ? TOOLTIPS[elem.id]() : TOOLTIPS[elem.id];
      }

      if (elem.classList.contains('leaflet-control-zoom-in')) return '➕ Приблизить: увеличить масштаб карты';
      if (elem.classList.contains('leaflet-control-zoom-out')) return '➖ Отдалить: уменьшить масштаб карты';
      if (elem.classList.contains('leaflet-control-layers-toggle')) return '🗺️ Слои карты: выбор спутников, топокарт, схем и Ж/Д сетей';

      const parentKey = Object.keys(TOOLTIPS).find(k => elem.closest && elem.closest('#' + k));
      if (parentKey) {
        return typeof TOOLTIPS[parentKey] === 'function' ? TOOLTIPS[parentKey]() : TOOLTIPS[parentKey];
      }

      return elem.getAttribute('title') || elem.getAttribute('aria-label') || '';
    }

    function showTooltipNear(elem, text) {
      if (!tooltipEl || !text) return;
      clearTimeout(hideTimer);
      tooltipEl.textContent = text;
      tooltipEl.hidden = false;
      tooltipEl.classList.add('visible');

      const rect = elem.getBoundingClientRect();
      const ttW = tooltipEl.offsetWidth || 240;
      const ttH = tooltipEl.offsetHeight || 60;
      const winW = window.innerWidth;

      let top = rect.top - ttH - 12;
      let left = rect.left + rect.width / 2 - ttW / 2;

      if (top < 12) top = rect.bottom + 12;
      if (left < 12) left = 12;
      if (left + ttW > winW - 12) left = winW - ttW - 12;

      tooltipEl.style.top = `${top}px`;
      tooltipEl.style.left = `${left}px`;

      hideTimer = setTimeout(hideTooltip, 3000);
    }

    function hideTooltip() {
      clearTimeout(hideTimer);
      if (tooltipEl) {
        tooltipEl.classList.remove('visible');
        tooltipEl.hidden = true;
      }
    }

    function onTouchStart(e) {
      if (e.touches.length !== 1) { cancelHold(); return; }
      const target = e.target.closest('button, a, .limit-badge, .limit-row, .status-bar, .tag-filter-badge, .hover-pill, .leaflet-control-zoom-in, .leaflet-control-zoom-out, .leaflet-control-layers-toggle');
      if (!target) return;

      const text = getTooltipText(target);
      if (!text) return;

      targetEl = target;
      touchStartPt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      longPressTriggered = false;

      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        longPressTriggered = true;
        if (navigator.vibrate) navigator.vibrate(35);
        showTooltipNear(targetEl, text);
      }, 420);
    }

    function onTouchMove(e) {
      if (!touchStartPt) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - touchStartPt.x, t.clientY - touchStartPt.y) > 10) {
        cancelHold();
      }
    }

    function onTouchEnd() {
      if (longPressTriggered && targetEl) {
        const suppressTarget = targetEl;
        const suppressClick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          suppressTarget.removeEventListener('click', suppressClick, true);
        };
        suppressTarget.addEventListener('click', suppressClick, true);
        setTimeout(() => suppressTarget.removeEventListener('click', suppressClick, true), 350);
      }
      cancelHold();
    }

    function cancelHold() {
      clearTimeout(holdTimer);
      holdTimer = null;
      touchStartPt = null;
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', cancelHold, { passive: true });

    window.addEventListener('contextmenu', (e) => {
      const target = e.target.closest && e.target.closest('button, a, .floating-btn, .square-btn-top, .limit-badge, .status-bar');
      if (target) e.preventDefault();
    });
  }

  let returnToObjectsList = false;
  let lastObjectsSearchQuery = '';
  let cachedObjectsSnapshot = null; // Фиксированный снимок объектов исходной области
  let objectsListFilterTag = null;  // <-- Активный тег фильтрации (если открыто по тегу)
  let isDownloadingObjects = false;

  function getSourceObjectsForList() {
    const rawList = (WM.view && WM.view.shownObjects) ? WM.view.shownObjects() : [];
    if (!objectsListFilterTag) return rawList;
    const tag = objectsListFilterTag;
    return rawList.filter(o => {
      if (WM.view && WM.view.matchesTag) return WM.view.matchesTag(o, tag);
      if (!Array.isArray(o.tags)) return false;
      return o.tags.some(t => {
        if (tag.id && t.id && String(tag.id) === String(t.id)) return true;
        if (tag.title && t.title && t.title.toLowerCase() === tag.title.toLowerCase()) return true;
        return false;
      });
    });
  }

  function updateObjectsModalHeader() {
    const titleEl = $('objects-list-modal-title');
    if (!titleEl) return;
    if (objectsListFilterTag) {
      titleEl.innerHTML = `🏷️ ${escapeHtml(objectsListFilterTag.title)} (<span id="objects-list-count">0</span>)`;
    } else {
      titleEl.innerHTML = `📋 Объекты на карте (<span id="objects-list-count">0</span>)`;
    }
  }

  function updateObjectsDownloadBtn() {
    const btn = $('objects-download-btn');
    if (!btn) return;
    const allObjs = cachedObjectsSnapshot || getSourceObjectsForList();
    const count = allObjs.length;
    const isTooMany = count >= 50;

    if (isDownloadingObjects) {
      btn.classList.add('loading');
      btn.classList.remove('disabled');
      btn.textContent = '⏳';
      btn.title = 'Идёт скачивание объектов…';
      return;
    }

    btn.classList.remove('loading');
    btn.textContent = '📥';

    if (isTooMany || count === 0) {
      btn.classList.add('disabled');
      btn.title = isTooMany 
        ? `Слишком много объектов (${count}). Скачивание доступно, если менее 50` 
        : 'Нет объектов для скачивания';
    } else {
      btn.classList.remove('disabled');
      btn.title = `Скачать все данные объектов (${count} шт.)`;
    }
  }

  function closeObjectsListModal() {
    const modal = $('modal-objects-list');
    if (modal) modal.classList.remove('open');
    returnToObjectsList = false;
    cachedObjectsSnapshot = null;
    objectsListFilterTag = null;
    clearHistoryState('modal');

    if (!isDownloadingObjects) {
      const pWrap = $('objects-download-progress-wrap');
      if (pWrap) pWrap.hidden = true;
    }
  }

  function renderObjectsList(filterText = '') {
    const listEl = $('objects-list-items');
    const countEl = $('objects-list-count');
    if (!listEl) return;
    listEl.textContent = '';

    const allObjs = cachedObjectsSnapshot || getSourceObjectsForList();
    const q = (filterText || '').trim().toLowerCase();

    let list = allObjs;
    if (q) {
      list = allObjs.filter(o => {
        const title = (o.title || '').toLowerCase();
        const id = String(o.id);
        return title.includes(q) || id.includes(q);
      });
    }

    if (countEl) {
      countEl.textContent = q ? `${list.length}/${allObjs.length}` : `${allObjs.length}`;
    }

    if (!allObjs.length) {
      const emptyText = objectsListFilterTag 
        ? `В видимой области карты не найдено объектов с тегом «${objectsListFilterTag.title}».`
        : 'На экране пока нет загруженных объектов. Приблизьте карту или дождитесь загрузки.';
      listEl.append(el('div', {
        class: 'muted',
        style: 'width: 100%; padding: 24px 8px;',
        text: emptyText
      }));
      return;
    }

    if (!list.length) {
      listEl.append(el('div', {
        class: 'muted',
        style: 'width: 100%; padding: 20px 8px;',
        text: 'Объектов по вашему запросу не найдено'
      }));
      return;
    }

    list.sort((a, b) => {
      if (a.title && !b.title) return -1;
      if (!a.title && b.title) return 1;
      return (a.title || '').localeCompare(b.title || '', 'ru');
    });

    list.forEach(o => {
      const liveObj = (WM.cache && WM.cache.objects) ? WM.cache.objects.get(o.id) : null;
      const title = (liveObj && liveObj.title ? liveObj.title : o.title) || `Объект #${o.id}`;
      const isVisited = !!(liveObj ? liveObj.isVisited : o.isVisited);

      const ph = Number(liveObj ? liveObj.photosCount : o.photosCount) || 0;
      const cm = Number(liveObj ? liveObj.commentsCount : o.commentsCount) || 0;

      const chipKids = [
        el('span', { text: o.customColor ? '🎨' : (isVisited ? '✓' : '🏷️') }),
        el('span', { class: 'object-tag-chip-title', text: title })
      ];

      const statsKids = [];
      if (ph > 0) statsKids.push(el('span', { class: 'object-chip-stat', text: `📷 ${ph}` }));
      if (cm > 0) statsKids.push(el('span', { class: 'object-chip-stat', text: `💬 ${cm}` }));
      if (statsKids.length > 0) chipKids.push(el('span', { class: 'object-chip-stats' }, statsKids));

      const chip = el('button', {
        class: 'object-tag-chip' + (isVisited ? ' visited' : ''),
        style: o.customColor ? `border-color: ${o.customColor};` : '',
        title: `Открыть «${title}»`,
        onclick: () => {
          returnToObjectsList = true;
          if (!cachedObjectsSnapshot) {
            cachedObjectsSnapshot = [...allObjs];
          }

          const modal = $('modal-objects-list');
          if (modal) modal.classList.remove('open');

          if (o.bbox && WM.map) {
            const centerLat = (o.bbox.s + o.bbox.n) / 2;
            const centerLng = (o.bbox.w + o.bbox.e) / 2;
            WM.map.flyTo([centerLat, centerLng], Math.max(WM.map.getZoom(), 16), { animate: true });
          }

          setTimeout(() => {
            WM.picker.select(o, [o]);
          }, 250);
        }
      }, chipKids);

      listEl.append(chip);
    });

    updateObjectsDownloadBtn();
  }

  function openObjectsListModal(preserveState = false, filterTag = null) {
    const modal = $('modal-objects-list');
    const input = $('objects-search-input');
    const clearBtn = $('objects-search-clear-btn');
    if (!modal) return;

    if (!preserveState) {
      objectsListFilterTag = filterTag;
      lastObjectsSearchQuery = '';
      cachedObjectsSnapshot = [...getSourceObjectsForList()];
      if (input) input.value = '';
      if (clearBtn) clearBtn.hidden = true;

      if (!isDownloadingObjects) {
        const pWrap = $('objects-download-progress-wrap');
        if (pWrap) pWrap.hidden = true;
      }
    } else {
      if (input) {
        input.value = lastObjectsSearchQuery;
        if (clearBtn) clearBtn.hidden = !lastObjectsSearchQuery;
      }
      if (!cachedObjectsSnapshot) {
        cachedObjectsSnapshot = [...getSourceObjectsForList()];
      }
    }

    updateObjectsModalHeader();
    renderObjectsList(lastObjectsSearchQuery);
    pushHistoryState('modal');
    modal.classList.add('open');
    if (input) setTimeout(() => input.focus(), 120);
  }

  function initObjectsListModal() {
    const modal = $('modal-objects-list');
    const closeBtn = $('objects-list-x');
    const input = $('objects-search-input');
    const clearBtn = $('objects-search-clear-btn');
    const downloadBtn = $('objects-download-btn');

    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeObjectsListModal();
      });
    }

    if (closeBtn) closeBtn.onclick = closeObjectsListModal;

    if (input) {
      input.addEventListener('input', () => {
        lastObjectsSearchQuery = input.value;
        if (clearBtn) clearBtn.hidden = !input.value;
        renderObjectsList(lastObjectsSearchQuery);
      });
    }

    if (clearBtn) {
      clearBtn.onclick = () => {
        input.value = '';
        lastObjectsSearchQuery = '';
        clearBtn.hidden = true;
        renderObjectsList('');
        input.focus();
      };
    }

    if (downloadBtn) {
      downloadBtn.onclick = async () => {
        const allObjs = cachedObjectsSnapshot || ((WM.view && WM.view.shownObjects) ? WM.view.shownObjects() : []);

        if (isDownloadingObjects) {
          showToast('⏳ Загрузка объектов уже выполняется…');
          return;
        }

        if (!allObjs || allObjs.length === 0) {
          showToast('На карте нет объектов для скачивания');
          return;
        }

        if (allObjs.length >= 50) {
          showToast(`⚠️ Слишком много объектов (${allObjs.length}). Скачивание доступно, если менее 50`);
          return;
        }

        const pWrap = $('objects-download-progress-wrap');
        const pBar = $('objects-download-progress-bar');
        const pStatus = $('objects-download-progress-status');

        isDownloadingObjects = true;
        updateObjectsDownloadBtn();

        if (pWrap) {
          pWrap.hidden = false;
          if (pBar) {
            pBar.style.transition = 'none';
            pBar.style.width = '0%';
            void pBar.offsetWidth; // сброс предыдущей анимации
            pBar.style.transition = '';
          }
          if (pStatus) pStatus.textContent = `Обработка: 0 из ${allObjs.length} (0%)`;
        }

        showToast(`📥 Проверка и загрузка данных (${allObjs.length} шт.)…`, 1800);

        let loadedCount = 0;
        let fromCacheCount = 0;
        let fromNetCount = 0;
        let failedCount = 0;

        for (let i = 0; i < allObjs.length; i++) {
          const o = allObjs[i];
          downloadBtn.title = `Обработка: ${i + 1}/${allObjs.length}`;

          let isFromNet = false;

          try {
            // 1. Проверяем наличие карточки в локальной базе данных IndexedDB
            let detail = null;
            if (WM.cache && WM.cache.getDetail) {
              detail = await WM.cache.getDetail(o.id, 'ru');
            }

            // 2. Если в базе нет — отправляем сетевой запрос к API Wikimapia
            if (!detail) {
              isFromNet = true;
              detail = await WM.api.place(o.id, 'ru');
            }

            if (detail) {
              WM.cache.applyDetail(o.id, detail);
              if (WM.view && WM.view.updateObjectStyle) {
                WM.view.updateObjectStyle(o.id);
              }
              loadedCount++;
              if (isFromNet) fromNetCount++;
              else fromCacheCount++;
            }
          } catch (err) {
            failedCount++;
            if (err && err.rateLimit) {
              showToast('⏳ Превышен лимит API. Скачивание приостановлено.');
              if (pStatus) {
                pStatus.textContent = `Лимит API! Обработано: ${loadedCount} из ${allObjs.length}`;
              }
              break;
            }
          }

          // Обновляем прогресс
          const currentDone = i + 1;
          const pct = Math.round((currentDone / allObjs.length) * 100);
          if (pBar) pBar.style.width = `${pct}%`;
          if (pStatus) {
            pStatus.textContent = `Обработка: ${currentDone} из ${allObjs.length} (${pct}%)${failedCount ? ` · ошибок: ${failedCount}` : ''}`;
          }

          // Обновляем бейджи 📷 и 💬 в карточках
          renderObjectsList(lastObjectsSearchQuery);

          // Задержка 120 мс нужна ТОЛЬКО для запросов по сети, чтобы не превысить лимиты API.
          // Если объект взят из локальной базы — обрабатываем следующий мгновенно.
          if (isFromNet && i < allObjs.length - 1) {
            await new Promise(r => setTimeout(r, 120));
          }
        }

        isDownloadingObjects = false;
        updateObjectsDownloadBtn();
        renderObjectsList(lastObjectsSearchQuery);

        // Формируем понятный отчёт
        let finishReport = `✅ Готово! Всего: ${loadedCount}`;
        if (fromCacheCount > 0 && fromNetCount > 0) {
          finishReport = `✅ Готово: ${fromNetCount} скачано, ${fromCacheCount} из базы`;
        } else if (fromNetCount === 0 && fromCacheCount > 0) {
          finishReport = `✅ Все объекты (${fromCacheCount} шт.) уже были в базе!`;
        }
        if (failedCount > 0) finishReport += ` (ошибок: ${failedCount})`;

        if (pStatus) pStatus.textContent = finishReport;
        showToast(finishReport, 2400);

        setTimeout(() => {
          if (!isDownloadingObjects && pWrap) {
            pWrap.hidden = true;
          }
        }, 2600);

        if (WM.view && WM.view.render) WM.view.render();
        if (window.refreshAppStatus) window.refreshAppStatus();
      };
    }
  }
  window.updateInfoHudUI = updateInfoHudUI;

  const SAVED_COORDS_STORAGE_KEY = 'wm_saved_coords';
  let activeCoordsStr = '';
  let activeCoordsData = null; // { lat, lng, zoom }
  let saveCoordEditingId = null;

  function loadSavedCoords() {
    try {
      const raw = localStorage.getItem(SAVED_COORDS_STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveCoordsList(list) {
    try {
      localStorage.setItem(SAVED_COORDS_STORAGE_KEY, JSON.stringify(list));
    } catch (e) {
      showToast('⚠️ Не удалось сохранить в память устройства');
    }
    updateSavedCoordsBadges();
  }

  function updateSavedCoordsBadges() {
    const count = loadSavedCoords().length;
    const countEl = $('open-coords-saved-count');
    if (countEl) countEl.textContent = count;
    const totalEl = $('saved-coords-total');
    if (totalEl) totalEl.textContent = count;
  }

  async function copyCoordsString(coordStr) {
    if (!coordStr) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(coordStr);
      } else {
        const ta = document.createElement('textarea');
        ta.value = coordStr;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`📋 Координаты скопированы: ${coordStr}`);
    } catch (e) {
      showToast(`Координаты: ${coordStr}`);
    }
  }

  function fmtSavedCoordTime(ts) {
    const d = new Date(ts || Date.now());
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(uiLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function openSaveCoordModal(editItem = null) {
    const modal = $('modal-save-coord');
    const titleEl = $('save-coord-title');
    const previewEl = $('save-coord-preview');
    const inputEl = $('save-coord-name-input');
    const submitBtn = $('save-coord-submit');
    if (!modal || !inputEl) return;

    if (editItem) {
      saveCoordEditingId = editItem.id;
      if (titleEl) titleEl.textContent = '✏️ Переименовать точку';
      if (submitBtn) submitBtn.textContent = 'Сохранить';
      if (previewEl) {
        previewEl.textContent = `${Number(editItem.lat).toFixed(6)}, ${Number(editItem.lng).toFixed(6)} · z${editItem.zoom}`;
      }
      inputEl.value = editItem.name || '';
    } else {
      if (!activeCoordsData) return;
      saveCoordEditingId = null;
      if (titleEl) titleEl.textContent = '💾 Сохранить координаты';
      if (submitBtn) submitBtn.textContent = 'Сохранить';
      if (previewEl) {
        previewEl.textContent = `${activeCoordsData.lat.toFixed(6)}, ${activeCoordsData.lng.toFixed(6)} · z${activeCoordsData.zoom}`;
      }
      inputEl.value = '';
    }

    modal.classList.add('open');
    setTimeout(() => {
      inputEl.focus();
      if (editItem) inputEl.select();
    }, 80);
  }

  function submitSaveCoordModal() {
    const modal = $('modal-save-coord');
    const inputEl = $('save-coord-name-input');
    if (!modal || !inputEl) return;

    const rawName = inputEl.value.trim();
    const list = loadSavedCoords();

    if (saveCoordEditingId !== null) {
      const target = list.find(x => String(x.id) === String(saveCoordEditingId));
      if (!target) {
        modal.classList.remove('open');
        return;
      }
      if (!rawName) {
        showToast('⚠️ Укажите название');
        inputEl.focus();
        return;
      }
      target.name = rawName;
      saveCoordsList(list);
      modal.classList.remove('open');
      renderSavedCoordsList();
      showToast(`✏️ Переименовано: ${rawName}`);
      return;
    }

    if (!activeCoordsData) return;
    const defaultName = `Точка #${list.length + 1}`;
    const newItem = {
      id: Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      name: rawName || defaultName,
      lat: Number(activeCoordsData.lat.toFixed(6)),
      lng: Number(activeCoordsData.lng.toFixed(6)),
      zoom: activeCoordsData.zoom,
      createdAt: Date.now()
    };

    list.push(newItem); // Новые добавляются в конец (внизу списка)
    saveCoordsList(list);
    modal.classList.remove('open');
    if ($('modal-saved-coords')?.classList.contains('open')) {
      renderSavedCoordsList(true);
    }
    showToast(`💾 Сохранено: ${newItem.name} (z${newItem.zoom})`);
  }

  function renderSavedCoordsList(scrollToBottom = false) {
    const listEl = $('saved-coords-list');
    if (!listEl) return;

    const items = loadSavedCoords();
    updateSavedCoordsBadges();
    listEl.textContent = '';

    const query = ($('saved-coords-search')?.value || '').trim().toLowerCase();
    const filtered = query
      ? items.filter(item => {
          const name = (item.name || '').toLowerCase();
          const coordText = `${Number(item.lat).toFixed(6)}, ${Number(item.lng).toFixed(6)}`.toLowerCase();
          return name.includes(query) || coordText.includes(query);
        })
      : items;

    const totalEl = $('saved-coords-total');
    if (totalEl) {
      totalEl.textContent = query ? `${filtered.length}/${items.length}` : String(items.length);
    }

    if (!items.length) {
      listEl.append(el('div', {
        class: 'muted saved-coords-empty',
        text: 'Пока нет сохранённых координат. Нажмите «Сохранить координаты», чтобы добавить точку.'
      }));
      return;
    }

    if (!filtered.length) {
      listEl.append(el('div', {
        class: 'muted saved-coords-empty',
        text: 'Ничего не найдено'
      }));
      return;
    }

    filtered.forEach(item => {
      const coordText = `${Number(item.lat).toFixed(6)}, ${Number(item.lng).toFixed(6)}`;
      const zoomNum = (item.zoom != null && !isNaN(item.zoom)) ? item.zoom : 16;
      const timeText = fmtSavedCoordTime(item.createdAt);

      const row = el('div', { class: 'saved-coord-item' },
        el('div', { class: 'saved-coord-info' },
          el('div', { class: 'saved-coord-top' },
            el('span', { class: 'saved-coord-name', text: item.name || 'Без названия', title: item.name || '' }),
            el('span', { class: 'saved-coord-zoom-badge', text: `z${zoomNum}` })
          ),
          el('div', { class: 'saved-coord-bottom' },
            el('button', {
              type: 'button',
              class: 'saved-coord-coords',
              title: 'Нажмите, чтобы скопировать координаты',
              text: `📋 ${coordText}`,
              onclick: (e) => {
                e.stopPropagation();
                copyCoordsString(coordText);
              }
            }),
            timeText ? el('span', { class: 'saved-coord-time', text: timeText }) : null
          )
        ),
        el('div', { class: 'saved-coord-actions' },
          el('button', {
            type: 'button',
            class: 'icon-btn-sm saved-coord-btn-go',
            title: `Перейти к точке (зум ${zoomNum})`,
            text: '🎯',
            onclick: () => {
              $('modal-saved-coords')?.classList.remove('open');
              $('modal-open-coords')?.classList.remove('open');
              clearHistoryState('openCoords');
              if (WM.map) {
                WM.map.flyTo([Number(item.lat), Number(item.lng)], zoomNum, { animate: true });
              }
              showToast(`🎯 ${item.name || coordText} (z${zoomNum})`);
            }
          }),
          el('button', {
            type: 'button',
            class: 'icon-btn-sm',
            title: 'Переименовать',
            text: '✏️',
            onclick: () => openSaveCoordModal(item)
          }),
          el('button', {
            type: 'button',
            class: 'icon-btn-sm saved-coord-btn-del',
            title: 'Удалить',
            text: '🗑️',
            onclick: () => {
              if (!confirm(`Удалить сохранённую точку «${item.name || coordText}»?`)) return;
              const next = loadSavedCoords().filter(x => String(x.id) !== String(item.id));
              saveCoordsList(next);
              renderSavedCoordsList();
              showToast('🗑️ Точка удалена');
            }
          })
        )
      );

      listEl.append(row);
    });

    if (scrollToBottom) {
      requestAnimationFrame(() => {
        listEl.scrollTop = listEl.scrollHeight;
      });
    }
  }

  function openSavedCoordsModal() {
    const modal = $('modal-saved-coords');
    if (!modal) return;
    const sInp = $('saved-coords-search');
    const sClr = $('saved-coords-search-clear');
    if (sInp) sInp.value = '';
    if (sClr) sClr.hidden = true;
    renderSavedCoordsList(true);
    modal.classList.add('open');
  }

  function exportSavedCoordsJson() {
    const items = loadSavedCoords();
    if (!items.length) {
      showToast('Список пуст — нечего экспортировать');
      return;
    }
    const json = JSON.stringify(items, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `wikimapia-saved-coords-${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`💾 Экспортировано точек: ${items.length}`);
  }

  function importSavedCoordsJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const rawList = Array.isArray(parsed)
          ? parsed
          : (parsed && Array.isArray(parsed.savedCoords) ? parsed.savedCoords : null);

        if (!rawList) {
          throw new Error('Ожидается JSON-массив координат');
        }

        const existing = loadSavedCoords();
        const existingIds = new Set(existing.map(x => String(x.id)));
        let added = 0;

        rawList.forEach((raw, idx) => {
          if (!raw || typeof raw !== 'object') return;
          const lat = parseFloat(raw.lat);
          const lng = parseFloat(raw.lng ?? raw.lon);
          if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

          const zoomRaw = parseFloat(raw.zoom ?? raw.z);
          const zoom = (isFinite(zoomRaw) && zoomRaw >= 1 && zoomRaw <= 22) ? Math.round(zoomRaw) : 16;

          let id = raw.id ? String(raw.id) : `${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
          if (existingIds.has(id)) {
            const dupSamePoint = existing.some(x =>
              String(x.id) === id &&
              Math.abs(Number(x.lat) - lat) < 1e-6 &&
              Math.abs(Number(x.lng) - lng) < 1e-6
            );
            if (dupSamePoint) return;
            id = `${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
          }

          existingIds.add(id);
          existing.push({
            id,
            name: String(raw.name || `Точка #${existing.length + 1}`).slice(0, 80),
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            zoom,
            createdAt: Number(raw.createdAt) || Date.now()
          });
          added++;
        });

        if (added === 0) {
          showToast('Новых точек в файле не найдено');
          return;
        }

        saveCoordsList(existing);
        renderSavedCoordsList(true);
        showToast(`✅ Импортировано точек: ${added}`);
      } catch (err) {
        alert('Ошибка импорта JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  function openCoordsModal(lat, lng) {
    const modal = $('modal-open-coords');
    if (!modal) return;

    const currentZoom = WM.map ? Math.round(WM.map.getZoom()) : 16;
    const rZoom = Math.min(18, Math.max(5, currentZoom));

    const latStr = lat.toFixed(6);
    const lngStr = lng.toFixed(6);
    activeCoordsStr = `${latStr}, ${lngStr}`;
    activeCoordsData = { lat, lng, zoom: currentZoom };

    const valEl = $('open-coords-val');
    if (valEl) valEl.textContent = activeCoordsStr;

    updateSavedCoordsBadges();

    // 1. Яндекс Карты
    const yandexBtn = $('open-coords-yandex');
    if (yandexBtn) yandexBtn.href = `https://yandex.ru/maps/?pt=${lngStr},${latStr}&z=${currentZoom}&l=map`;

    // 2. Google Maps
    const googleBtn = $('open-coords-google');
    if (googleBtn) googleBtn.href = `https://www.google.com/maps/search/?api=1&query=${latStr},${lngStr}`;

    // 3. OpenStreetMap
    const osmBtn = $('open-coords-osm');
    if (osmBtn) osmBtn.href = `https://www.openstreetmap.org/#map=${currentZoom}/${latStr}/${lngStr}`;

    // 4. ЭтоМесто (etomesto.com через карту мира с переходом к архивам)
    const etomestoBtn = $('open-coords-etomesto');
    if (etomestoBtn) etomestoBtn.href = `https://etomesto.com/map-mir/?y=${latStr}&x=${lngStr}`;

    // 5. RetroMap (базовая карта 1619851 с сохранением зума и точки)
    const retromapBtn = $('open-coords-retromap');
    if (retromapBtn) retromapBtn.href = `https://retromap.ru/1619851_z${rZoom}_${latStr},${lngStr}`;

    // 6. Wikimapia
    const wmBtn = $('open-coords-wm');
    if (wmBtn) wmBtn.href = `https://wikimapia.org/#lang=ru&lat=${latStr}&lon=${lngStr}&z=${currentZoom}&m=w`;

    // 7. В Навигатор
    const geoBtn = $('open-coords-geo');
    if (geoBtn) geoBtn.href = `geo:${latStr},${lngStr}?q=${latStr},${lngStr}`;

    modal.classList.add('open');
    pushHistoryState('openCoords');
  }

  function initCoordsModal() {
    const modal = $('modal-open-coords');
    if (!modal) return;

    const doCopy = () => copyCoordsString(activeCoordsStr);

    const card = $('open-coords-copy-card');
    if (card) card.onclick = doCopy;

    const copyBtn = $('open-coords-btn-copy');
    if (copyBtn) copyBtn.onclick = doCopy;

    const saveBtn = $('open-coords-btn-save');
    if (saveBtn) saveBtn.onclick = () => openSaveCoordModal(null);

    const savedBtn = $('open-coords-btn-saved');
    if (savedBtn) savedBtn.onclick = openSavedCoordsModal;

    const closeBtn = $('open-coords-close');
    if (closeBtn) closeBtn.onclick = () => { modal.classList.remove('open'); clearHistoryState('openCoords'); };

    const closeX = $('open-coords-x');
    if (closeX) closeX.onclick = () => { modal.classList.remove('open'); clearHistoryState('openCoords'); };

    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('open');
        clearHistoryState('openCoords');
      }
    });

    // Модальное окно сохранённых координат
    const savedModal = $('modal-saved-coords');
    if (savedModal && !savedModal._inited) {
      savedModal._inited = true;
      $('saved-coords-x')?.addEventListener('click', () => savedModal.classList.remove('open'));
      $('saved-coords-close')?.addEventListener('click', () => savedModal.classList.remove('open'));
      savedModal.addEventListener('click', (e) => {
        if (e.target === savedModal) savedModal.classList.remove('open');
      });
      $('saved-coords-export')?.addEventListener('click', exportSavedCoordsJson);

      const sInp = $('saved-coords-search');
      const sClr = $('saved-coords-search-clear');
      if (sInp && sClr) {
        sInp.addEventListener('input', () => {
          sClr.hidden = !sInp.value;
          renderSavedCoordsList(false);
        });
        sClr.addEventListener('click', () => {
          sInp.value = '';
          sClr.hidden = true;
          renderSavedCoordsList(false);
          sInp.focus();
        });
      }

      const impInput = $('saved-coords-import-input');
      $('saved-coords-import-btn')?.addEventListener('click', () => impInput?.click());
      impInput?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) importSavedCoordsJson(file);
        impInput.value = '';
      });
    }

    // Модальное окно ввода / редактирования имени
    const saveModal = $('modal-save-coord');
    if (saveModal && !saveModal._inited) {
      saveModal._inited = true;
      $('save-coord-x')?.addEventListener('click', () => saveModal.classList.remove('open'));
      $('save-coord-cancel')?.addEventListener('click', () => saveModal.classList.remove('open'));
      $('save-coord-submit')?.addEventListener('click', submitSaveCoordModal);
      $('save-coord-name-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitSaveCoordModal();
        }
      });
      saveModal.addEventListener('click', (e) => {
        if (e.target === saveModal) saveModal.classList.remove('open');
      });
    }
  }


  async function openClearTilesModal() {
    const modal = $('modal-clear-tiles');
    const listEl = $('clear-tiles-list');
    const summaryEl = $('clear-tiles-total-summary');
    if (!modal || !listEl) return;

    listEl.innerHTML = '<div class="muted">⏳ Анализ кэша карт…</div>';
    modal.classList.add('open');
    pushHistoryState('modal');

    const stats = await WM.cache.getCachedTilesStats();
    listEl.innerHTML = '';

    if (!stats.length) {
      listEl.innerHTML = '<div class="muted">В кэше нет сохранённых тайлов.</div>';
      if (summaryEl) summaryEl.textContent = 'Сохранено: 0 тайлов';
      return;
    }

    const totalCount = stats.reduce((acc, s) => acc + s.count, 0);
    const totalMb = stats.reduce((acc, s) => acc + parseFloat(s.sizeMb), 0).toFixed(1);
    if (summaryEl) summaryEl.textContent = `Всего: ${totalCount} тайлов (~${totalMb} МБ)`;

    stats.forEach(item => {
      const row = el('label', { class: 'toggle-item' },
        el('div', {},
          el('span', { style: 'font-weight: 600; display: block;', text: item.name }),
          el('small', { class: 'hint-text', text: `${item.count} тайлов · ~${item.sizeMb} МБ` })
        ),
        el('input', {
          type: 'checkbox',
          class: 'clear-tile-checkbox',
          'data-provider-id': item.id,
          checked: true // По умолчанию отмечены все
        }),
        el('span', { class: 'toggle-switch' })
      );
      listEl.append(row);
    });
  }

  // =========================================================================
  // ИНТЕРАКТИВНАЯ ЮСТИРОВКА КОМПАСА ПО КАРТЕ
  // =========================================================================
 let initialVisualOffset = 0;
  let isVisualCompassActive = false;

  window.WM = window.WM || {};
  WM.isVisualCompassActive = () => isVisualCompassActive;

  function updateVisualCompassUI(curOffset) {
    const slider = $('vc-hud-slider');
    const badge = $('vc-hud-offset-badge');
    const headingEl = $('vc-hud-heading-val');
    const settingsVal = $('pdr-alignment-offset-val');

    const formattedOffset = (curOffset > 0 ? '+' : '') + curOffset + '°';

    if (slider && parseInt(slider.value, 10) !== curOffset) {
      slider.value = curOffset;
    }
    if (badge) badge.textContent = `Поправка: ${formattedOffset}`;
    if (settingsVal) settingsVal.textContent = formattedOffset;

    const curH = (WM.pdr && WM.pdr.getHeading) ? WM.pdr.getHeading() : null;
    if (headingEl) {
      headingEl.textContent = curH !== null ? `Курс: ${Math.round(curH)}°` : 'Курс: --';
    }

    // Передаем новый курс напрямую для мгновенного поворота без ожидания движения
    if (WM.compass && WM.compass.updateVisuals) {
      WM.compass.updateVisuals(curH);
    }
  }

  function openVisualCompassAdjust() {
    const hud = $('visual-compass-hud');
    if (!hud) return;

    $('modal-compass-adjust')?.classList.remove('open');
    $('modal-pdr-quick')?.classList.remove('open');
    $('modal')?.classList.remove('open');

    initialVisualOffset = WM.pdr ? WM.pdr.getAlignmentOffset() : 0;
    isVisualCompassActive = true;
    document.body.classList.add('visual-compass-active');

    if (WM.compass && WM.compass.start) WM.compass.start();
    if (WM.compass && WM.compass.ensureUserMarkerVisible) {
      WM.compass.ensureUserMarkerVisible();
    }

    updateVisualCompassUI(initialVisualOffset);
    hud.hidden = false;
    pushHistoryState('visualCompass');

    showToast('🧭 Вращайте ползунок, совмещая луч с ориентиром на карте', 3000);
  }

  function closeVisualCompassHUD() {
    isVisualCompassActive = false;
    document.body.classList.remove('visual-compass-active');
    const hud = $('visual-compass-hud');
    if (hud) hud.hidden = true;
    clearHistoryState('visualCompass');
  }

  function cancelVisualCompassAdjust() {
    if (!isVisualCompassActive) return;
    if (WM.pdr && WM.pdr.setAlignmentOffset) {
      WM.pdr.setAlignmentOffset(initialVisualOffset);
    }
    closeVisualCompassHUD();
    showToast('Калибровка соосности отменена');
  }
  window.cancelVisualCompassAdjust = cancelVisualCompassAdjust;

  function applyVisualCompassAdjust() {
    if (!isVisualCompassActive) return;
    const finalOffset = WM.pdr ? WM.pdr.getAlignmentOffset() : 0;
    closeVisualCompassHUD();
    const formatted = (finalOffset > 0 ? '+' : '') + finalOffset + '°';
    showToast(`✅ Соосность сохранена: ${formatted}`, 2500);
  }

  function initVisualCompassAdjustModule() {
    const hud = $('visual-compass-hud');
    const slider = $('vc-hud-slider');
    if (!hud || hud._inited) return;
    hud._inited = true;

    const setOffset = (val) => {
      let clamped = parseInt(val, 10);
      if (clamped < -180) clamped = -180;
      if (clamped > 180) clamped = 180;
      if (WM.pdr && WM.pdr.setAlignmentOffset) {
        WM.pdr.setAlignmentOffset(clamped);
      }
      updateVisualCompassUI(clamped);
    };

    if (slider) {
      slider.addEventListener('input', (e) => setOffset(e.target.value));
    }

    $('btn-vc-step-minus5')?.addEventListener('click', () => {
      const cur = WM.pdr ? WM.pdr.getAlignmentOffset() : 0;
      setOffset(cur - 5);
    });
    $('btn-vc-step-minus1')?.addEventListener('click', () => {
      const cur = WM.pdr ? WM.pdr.getAlignmentOffset() : 0;
      setOffset(cur - 1);
    });
    $('btn-vc-step-plus1')?.addEventListener('click', () => {
      const cur = WM.pdr ? WM.pdr.getAlignmentOffset() : 0;
      setOffset(cur + 1);
    });
    $('btn-vc-step-plus5')?.addEventListener('click', () => {
      const cur = WM.pdr ? WM.pdr.getAlignmentOffset() : 0;
      setOffset(cur + 5);
    });

    $('btn-vc-reset')?.addEventListener('click', () => setOffset(0));
    $('btn-vc-recenter')?.addEventListener('click', () => {
      if (WM.compass && WM.compass.ensureUserMarkerVisible) {
        WM.compass.ensureUserMarkerVisible();
      }
    });

    $('btn-vc-cancel')?.addEventListener('click', cancelVisualCompassAdjust);
    $('btn-vc-apply')?.addEventListener('click', applyVisualCompassAdjust);

    // Подключение кнопок вызова
    $('btn-adj-map-visual')?.addEventListener('click', openVisualCompassAdjust);
    $('btn-pdr-quick-open-visual-compass')?.addEventListener('click', openVisualCompassAdjust);
    $('btn-open-visual-compass-settings')?.addEventListener('click', openVisualCompassAdjust);
  }

  // =========================================================================
  // ДИАГНОСТИКА ДАТЧИКОВ И ТЕСТЕР ШАГОВ
  // =========================================================================
  // =========================================================================
  // ДИАГНОСТИКА ДАТЧИКОВ, ПРЕСЕТЫ И ТЕСТЕР ШАГОВ
  // =========================================================================
  let faqLoadPromise = null;

  function ensureFaqKnowledgeLoaded() {
    if (WM.faqKnowledge && typeof WM.faqKnowledge === 'object' && Object.keys(WM.faqKnowledge).length > 0) {
      return Promise.resolve(WM.faqKnowledge);
    }
    if (faqLoadPromise) return faqLoadPromise;

    faqLoadPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[data-wm-faq-kb="1"]');
      if (existing) {
        if (WM.faqKnowledge && typeof WM.faqKnowledge === 'object') {
          resolve(WM.faqKnowledge);
          return;
        }
        existing.addEventListener('load', () => resolve(WM.faqKnowledge || {}), { once: true });
        existing.addEventListener('error', () => {
          faqLoadPromise = null;
          resolve({});
        }, { once: true });
        return;
      }

      const s = document.createElement('script');
      s.src = 'js/faqKnowledge.js';
      s.async = true;
      s.dataset.wmFaqKb = '1';
      s.onload = () => resolve(WM.faqKnowledge || {});
      s.onerror = () => {
        faqLoadPromise = null;
        resolve(WM.faqKnowledge || {});
      };
      document.head.appendChild(s);
    });

    return faqLoadPromise;
  }

  function getFaqKnowledgeEntries() {
    const kb = WM.faqKnowledge;
    if (!kb || typeof kb !== 'object') return [];
    return Object.entries(kb).filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v.trim().length > 0);
  }

  function selectRelevantFaqEntries(entries, question) {
    const rawTokens = (question || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_]+/gu, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 2);

    const stems = Array.from(new Set(rawTokens.map(w => (w.length >= 5 ? w.slice(0, w.length - 2) : w))));
    const CORE_KEYS = new Set(['index.html', 'js/ui.js', 'js/main.js']);

    const scored = entries.map(([key, text]) => {
      const keyLow = key.toLowerCase();
      const textLow = text.toLowerCase();
      let score = CORE_KEYS.has(key) ? 1 : 0;

      for (const tok of rawTokens) {
        if (keyLow.includes(tok)) score += 6;
        if (textLow.includes(tok)) score += 3;
      }
      for (const st of stems) {
        if (st.length >= 3 && textLow.includes(st)) score += 2;
      }
      return { key, text, score };
    });

    scored.sort((a, b) => b.score - a.score);

    const MAX_CHARS = 22000;
    const picked = [];
    let totalChars = 0;

    for (const item of scored) {
      if (picked.length >= 16) break;
      const entryLen = item.key.length + item.text.length + 8;
      if (picked.length >= 4 && totalChars + entryLen > MAX_CHARS) continue;
      picked.push([item.key, item.text]);
      totalChars += entryLen;
    }

    return picked;
  }

  function buildFaqPrompt(question, mode) {
    const allEntries = getFaqKnowledgeEntries();
    if (!allEntries.length) return null;

    const chosen = mode === 'relevant'
      ? selectRelevantFaqEntries(allEntries, question)
      : allEntries;

    const knowledgeBlock = chosen
      .map(([file, desc]) => `=== ${file} ===\n${desc.trim()}`)
      .join('\n\n');

    const promptText = [
      'Ты — встроенный помощник-консультант по приложению WikiMV (карта, Wikimapia, 3D-рельеф, маршруты, офлайн-карты, флора/фауна, шагомер PDR).',
      'Дай понятный, точный и практичный ответ или пошаговую инструкцию на основе БАЗЫ ЗНАНИЙ ниже.',
      'Правила ответа:',
      '1. Опирайся строго на приведённую базу знаний: указывай точные названия кнопок, иконок, спойлеров и разделов настроек.',
      '2. Если есть пороги масштаба (зума), состояния по умолчанию или ограничения/офлайн-особенности — обязательно предупреди о них.',
      '3. Не выдумывай несуществующие функции или пункты меню. Если ответа нет в базе знаний, честно напиши об этом.',
      '4. Отвечай на том же языке, на котором задан вопрос.',
      '',
      'ВОПРОС ПОЛЬЗОВАТЕЛЯ:',
      question.trim(),
      '',
      `БАЗА ЗНАНИЙ WIKIMV (разделов: ${chosen.length} из ${allEntries.length}):`,
      knowledgeBlock
    ].join('\n');

    return {
      text: promptText,
      usedCount: chosen.length,
      totalCount: allEntries.length
    };
  }

  async function copyFaqTextRobust(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }

    const modalEl = $('modal') || document.body;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;user-select:text;-webkit-user-select:text;';
    modalEl.appendChild(ta);
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, text.length); } catch (e) {}
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function initFaqUI() {
    const spoiler = $('spoiler-faq');
    const statusEl = $('faq-kb-status');
    const qInput = $('faq-question-input');
    const clearBtn = $('btn-faq-clear');
    const modeSel = $('faq-context-mode');
    const copyBtn = $('btn-faq-copy');
    const resultEl = $('faq-copy-result');
    if (!spoiler || spoiler._faqInited) return;
    spoiler._faqInited = true;

    const refreshKbStatus = () => {
      if (!statusEl) return;
      const entries = getFaqKnowledgeEntries();
      if (!entries.length) {
        statusEl.className = 'faq-kb-status is-warn';
        statusEl.textContent = '⚠️ Словарь знаний пока пуст: вставьте ваш JSON в файл js/faqKnowledge.js';
        return;
      }
      const totalChars = entries.reduce((sum, [k, v]) => sum + k.length + v.length, 0);
      const sizeKb = Math.max(1, Math.round(totalChars / 1024));
      statusEl.className = 'faq-kb-status is-ready';
      statusEl.textContent = `✅ База знаний готова: ${entries.length} разделов (~${sizeKb} КБ)`;
    };

    const loadAndRefresh = async () => {
      await ensureFaqKnowledgeLoaded();
      refreshKbStatus();
    };

    if (modeSel) {
      const savedMode = localStorage.getItem('wm_faq_context_mode');
      if (savedMode === 'full' || savedMode === 'relevant') {
        modeSel.value = savedMode;
      }
      modeSel.addEventListener('change', (e) => {
        try { localStorage.setItem('wm_faq_context_mode', e.target.value); } catch (err) {}
      });
    }

    spoiler.addEventListener('toggle', () => {
      if (spoiler.open) loadAndRefresh();
    });

    if (qInput) {
      qInput.addEventListener('focus', () => {
        loadAndRefresh();
      });
      qInput.addEventListener('input', () => {
        if (clearBtn) clearBtn.hidden = !qInput.value.trim();
        if (resultEl) resultEl.hidden = true;
      });
    }

    if (clearBtn && qInput) {
      clearBtn.addEventListener('click', () => {
        qInput.value = '';
        clearBtn.hidden = true;
        if (resultEl) resultEl.hidden = true;
        qInput.focus();
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const question = (qInput ? qInput.value : '').trim();
        if (!question) {
          showToast('⚠️ Сначала введите ваш вопрос');
          if (qInput) qInput.focus();
          return;
        }

        if (!getFaqKnowledgeEntries().length) {
          await loadAndRefresh();
        }

        const mode = modeSel ? modeSel.value : 'full';
        const built = buildFaqPrompt(question, mode);
        if (!built) {
          showToast('⚠️ Словарь знаний в js/faqKnowledge.js пуст', 3000);
          return;
        }

        const copied = await copyFaqTextRobust(built.text);
        const kbSize = Math.max(1, Math.round(built.text.length / 1024));
        if (copied) {
          showToast(`📋 Скопировано (${built.usedCount} разд., ~${kbSize} КБ). Вставьте в нейросеть!`);
          if (resultEl) {
            resultEl.hidden = false;
            resultEl.textContent = `✅ Скопировано в буфер обмена (${built.usedCount} из ${built.totalCount} разделов, ~${kbSize} КБ). Откройте любую нейросеть и вставьте текст.`;
          }
        } else {
          showToast('⚠️ Браузер заблокировал буфер обмена', 2800);
        }
      });
    }
  }

  function initPdrDiagnosticsUI() {
    // 1. Таблица параметров пресетов
    const PDR_PRESETS = {
      walk: {
        title: 'Пешком',
        navigationType: 'step',
        carryingMode: 'hand',
        baseStepLength: 0.75,
        useDynamicStride: true,
        sensitivity: 'normal',
        headingDamping: 'medium',
        stairDetection: true,
        elevatorDetection: true
      },
      run: {
        title: 'Бег / Марш',
        navigationType: 'step',
        carryingMode: 'pocket',
        baseStepLength: 0.95,
        useDynamicStride: true,
        sensitivity: 'low',
        headingDamping: 'high',
        stairDetection: true,
        elevatorDetection: false
      },
      bike: {
        title: 'Велосипед',
        navigationType: 'vehicular',
        vehicularSpeedKmh: 18,
        carryingMode: 'hand',
        baseStepLength: 0.75,
        useDynamicStride: false,
        sensitivity: 'low',
        headingDamping: 'high',
        stairDetection: false,
        elevatorDetection: false
      },
      car: {
        title: 'Автомобиль',
        navigationType: 'vehicular',
        vehicularSpeedKmh: 50,
        carryingMode: 'hand',
        baseStepLength: 0.75,
        useDynamicStride: false,
        sensitivity: 'low',
        headingDamping: 'high',
        stairDetection: false,
        elevatorDetection: false
      }
    };

    function applyPdrPreset(presetKey) {
      const p = PDR_PRESETS[presetKey];
      if (!p) return;

      // Подсветка активной кнопки пресета в сетке
      document.querySelectorAll('.pdr-preset-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.preset === presetKey);
      });

      const labelEl = $('pdr-preset-current-label');
      if (labelEl) labelEl.textContent = p.title;

      // 1. Положение устройства
      const selCarry = $('pdr-carrying-mode');
      if (selCarry) selCarry.value = p.carryingMode;

      // 2. Длина шага
      const sliderStep = $('pdr-step-length-slider');
      const valStep = $('pdr-step-length-val');
      if (sliderStep) {
        const cm = Math.round(p.baseStepLength * 100);
        sliderStep.value = cm;
        if (valStep) valStep.textContent = cm + ' см';
      }

      // 3. Динамический шаг Weinberg
      const chkDyn = $('toggle-pdr-dynamic-stride');
      if (chkDyn) chkDyn.checked = p.useDynamicStride;

      // 4. Чувствительность
      const selSens = $('pdr-sensitivity-select');
      if (selSens) selSens.value = p.sensitivity;

      // 5. Демпфирование курса
      const selDamp = $('pdr-damping-select');
      if (selDamp) selDamp.value = p.headingDamping;

      // 6. Лестницы и лифты
      const chkStairs = $('toggle-pdr-stairs');
      if (chkStairs) chkStairs.checked = p.stairDetection;

      const chkElev = $('toggle-pdr-elevator');
      if (chkElev) chkElev.checked = p.elevatorDetection;

      // Применяем значения в движке PDR
      if (WM.pdr) {
        WM.pdr.setConfig({
          navigationType: p.navigationType || 'step',
          vehicularSpeedKmh: p.vehicularSpeedKmh || 18,
          carryingMode: p.carryingMode,
          baseStepLength: p.baseStepLength,
          useDynamicStride: p.useDynamicStride,
          sensitivity: p.sensitivity,
          headingDamping: p.headingDamping,
          stairDetection: p.stairDetection,
          elevatorDetection: p.elevatorDetection
        });
      }

      try { localStorage.setItem('wm_pdr_active_preset', presetKey); } catch (e) {}
      showToast(`🚀 Применён пресет: «${p.title}»`);
    }

    // Восстановление активного пресета
    const savedPresetKey = localStorage.getItem('wm_pdr_active_preset') || 'walk';
    const presetLabel = $('pdr-preset-current-label');
    if (presetLabel && PDR_PRESETS[savedPresetKey]) {
      presetLabel.textContent = PDR_PRESETS[savedPresetKey].title;
    }

    const chkStepPill = $('toggle-pdr-step-pill');
    if (chkStepPill) {
      chkStepPill.checked = localStorage.getItem('wm_pdr_step_pill') === 'true';
      chkStepPill.onchange = (e) => {
        const val = e.target.checked;
        localStorage.setItem('wm_pdr_step_pill', val ? 'true' : 'false');
        if (window.WM && WM.setPdrStepPillEnabled) WM.setPdrStepPillEnabled(val);
        const quickChk = $('pdr-quick-toggle-step-pill');
        if (quickChk) quickChk.checked = val;
        showToast(val ? '👣 Плашка шагов PDR включена' : '👣 Плашка шагов PDR выключена');
      };
    }

    // Получаем текущую конфигурацию PDR (если движок инициализирован)
    const cfg = WM.pdr ? WM.pdr.getConfig() : {};

    const selHeadingSource = $('pdr-heading-source-select');
    const hintHeadingSource = $('pdr-heading-source-hint');
    if (selHeadingSource) {
      selHeadingSource.value = cfg.headingSource || 'fusion';
      selHeadingSource.onchange = (e) => {
        const val = e.target.value;
        if (WM.pdr) WM.pdr.setConfig({ headingSource: val });
        if (hintHeadingSource) {
          hintHeadingSource.textContent = val === 'compass'
            ? '«Только компас» отключает гироскоп и стабилизирует курс адаптивным фильтром. Подходит при дрейфе или плохом гироскопе.'
            : '«Гироскоп + Компас» даёт максимальную плавность и быстроту реакции благодаря слиянию датчиков. Может плохо работать на бюджетных устройствах или при особенностях гироскопа.';
        }
        showToast(val === 'compass' ? '🧭 Режим курса: Только компас' : '🧭 Режим курса: Гироскоп + Компас');
      };
    }

    const selMov = $('pdr-movement-type-select');
    const hintMov = $('pdr-movement-type-hint');
    if (selMov) {
      selMov.value = cfg.movementType || 'normal';
      selMov.onchange = (e) => {
        const val = e.target.value;
        if (WM.pdr) WM.pdr.setConfig({ movementType: val });
        if (hintMov) {
          if (val === 'straight') hintMov.textContent = '«По прямой» держит генеральный курс и игнорирует виляние при обходе препятствий.';
          else if (val === 'chaotic') hintMov.textContent = '«Маневренный» мгновенно чертит любой резкий поворот.';
          else hintMov.textContent = 'Стандартный сбалансированный режим.';
        }
        // Синхронизация с быстрым меню
        document.querySelectorAll('#pdr-quick-movement-segmented .pdr-quick-seg-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.mov === val);
        });
        updatePdrQuickMovHint(val);
        showToast(`🧭 Режим движения: ${selMov.options[selMov.selectedIndex].text.split(' ')[1]}`);
      };
    }

    const btnOpenCompassAdjSettings = $('btn-open-compass-adjust-settings');
    if (btnOpenCompassAdjSettings) {
      btnOpenCompassAdjSettings.onclick = () => {
        if (window.openCompassAdjustModal) {
          window.openCompassAdjustModal();
        }
      };
    }

    const btnOpenLogger = $('btn-open-imu-logger');
    if (btnOpenLogger && WM.imuLogger) {
      btnOpenLogger.onclick = () => WM.imuLogger.openModal();
    }

    document.querySelectorAll('.pdr-preset-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.preset === savedPresetKey);
      btn.onclick = () => {
        applyPdrPreset(btn.dataset.preset);
      };
    });

    // Виброотклик: шаг и навигация
    const chkStepVibe = $('toggle-pdr-step-vibe');
    if (chkStepVibe) {
      chkStepVibe.checked = WM.pdr ? (WM.pdr.getConfig().stepVibration !== false) : true;
      chkStepVibe.onchange = (e) => {
        if (WM.pdr) WM.pdr.setConfig({ stepVibration: e.target.checked });
        showToast(e.target.checked ? '📳 Вибрация при шаге включена' : '🔕 Вибрация при шаге выключена');
      };
    }

    const selNavVibroMode = $('nav-vibro-mode-select');
    const wrapVibroCone = $('nav-vibro-cone-wrap');
    const wrapVibroInt = $('nav-vibro-interval-wrap');
    const hintNavVibro = $('nav-vibro-mode-hint');

    function updateNavVibroVisibility() {
      const mode = selNavVibroMode ? selNavVibroMode.value : 'off';
      if (wrapVibroCone) wrapVibroCone.hidden = (mode === 'off');
      if (wrapVibroInt) wrapVibroInt.hidden = (mode !== 'correct');
      if (hintNavVibro) {
        if (mode === 'correct') {
          hintNavVibro.textContent = 'Мягкий периодический вибросигнал, пока вы идёте прямо к цели.';
        } else if (mode === 'deviation') {
          hintNavVibro.textContent = 'Влево — один импульс, вправо — двойной импульс при сходе с линии.';
        } else {
          hintNavVibro.textContent = 'Тактильные сигналы маршрута и цели полностью отключены.';
        }
      }
    }

    if (selNavVibroMode && WM.navVibro) {
      selNavVibroMode.value = WM.navVibro.getMode();
      updateNavVibroVisibility();
      selNavVibroMode.onchange = (e) => {
        WM.navVibro.setMode(e.target.value);
        updateNavVibroVisibility();
      };
    }

    const sliderCone = $('nav-vibro-cone-slider');
    const valCone = $('nav-vibro-cone-val');
    if (sliderCone && valCone && WM.navVibro) {
      sliderCone.value = WM.navVibro.getCone();
      valCone.textContent = `±${sliderCone.value}°`;
      sliderCone.oninput = (e) => {
        valCone.textContent = `±${e.target.value}°`;
        WM.navVibro.setCone(parseInt(e.target.value, 10));
      };
    }

    const sliderInterval = $('nav-vibro-interval-slider');
    const valInterval = $('nav-vibro-interval-val');
    if (sliderInterval && valInterval && WM.navVibro) {
      sliderInterval.value = WM.navVibro.getInterval();
      valInterval.textContent = `каждые ${sliderInterval.value} сек`;
      sliderInterval.oninput = (e) => {
        valInterval.textContent = `каждые ${e.target.value} сек`;
        WM.navVibro.setInterval(parseInt(e.target.value, 10));
      };
    }

    // 2. Системные опции экрана, звука и фона
    const chkSoundTop = $('toggle-pdr-step-sound');
    if (chkSoundTop) {
      chkSoundTop.checked = WM.pdr ? WM.pdr.isSoundEnabled() : true;
      chkSoundTop.onchange = (e) => {
        if (WM.pdr && WM.pdr.setSoundEnabled) {
          WM.pdr.setSoundEnabled(e.target.checked);
        }
        showToast(e.target.checked ? '🔊 Звук шага включён' : '🔇 Звук шага выключен');
      };
    }

    const chkWakeLock = $('toggle-pdr-wakelock');
    if (chkWakeLock) {
      // По умолчанию ВЫКЛЮЧЕН (не держит экран впустую)
      const isWake = localStorage.getItem('wm_pdr_wakelock') === 'true';
      chkWakeLock.checked = isWake;
      chkWakeLock.onchange = (e) => {
        localStorage.setItem('wm_pdr_wakelock', e.target.checked ? 'true' : 'false');
        if (window.WM && WM.syncWakeLockState) {
          WM.syncWakeLockState();
        }
        showToast(e.target.checked ? '🔆 Экран всегда включён' : 'Экран гаснет по таймеру ОС (кроме навигации)');
      };
    }

    const chkBg = $('toggle-pdr-background');
    if (chkBg) {
      const isBg = localStorage.getItem('wm_pdr_background') === 'true';
      chkBg.checked = isBg;
      chkBg.onchange = (e) => {
        const isCapacitor = window.Capacitor !== undefined || /wv|Android.*Version\/[0-9.]+/i.test(navigator.userAgent);
        if (!isCapacitor && e.target.checked) {
          showToast('⚠️ Фоновый режим в браузере ограничен ОС (доступен в APK)');
        }
        localStorage.setItem('wm_pdr_background', e.target.checked ? 'true' : 'false');
      };
    }

    // 3. Элементы телеметрии и проверки датчиков
    const permStatusEl = $('pdr-perm-status');
    const btnPerm = $('btn-pdr-request-perms');
    const valAccel = $('pdr-val-accel');
    const valMag = $('pdr-val-mag');
    const valHeading = $('pdr-val-heading');
    const valTilt = $('pdr-val-tilt');

    const btnTest = $('btn-pdr-test-toggle');
    const countEl = $('pdr-test-step-count');
    const flashEl = $('pdr-step-flash');
    const strideEl = $('pdr-test-stride');
    const cadenceEl = $('pdr-test-cadence');
    const bearingEl = $('pdr-test-bearing');
    const gaugeFill = $('pdr-gauge-fill');
    const gaugeVal = $('pdr-gauge-val');
    const gaugeThreshold = $('pdr-gauge-threshold');
    const btnReset = $('btn-pdr-test-reset');

    const btnAlign = $('btn-alignment-test-toggle');
    const stepsAlign = $('alignment-test-steps');
    const resAlign = $('alignment-test-result');
    const sliderOffset = $('pdr-alignment-offset-slider');
    const valOffset = $('pdr-alignment-offset-val');
    const chkDecl = $('toggle-pdr-declination');
    const declText = $('pdr-magnetic-declination-text');
    const chkStairs = $('toggle-pdr-stairs');
    const chkElev = $('toggle-pdr-elevator');

    let isTesting = false;
    let testSteps = 0;
    let testStartTime = 0;
    let flashTimer = null;

    function checkSensors() {
      const isHttps = window.isSecureContext !== false;
      const hasMotion = 'DeviceMotionEvent' in window || 'ondevicemotion' in window;
      const hasOrientation = 'DeviceOrientationEvent' in window || 'ondeviceorientation' in window;

      if (!permStatusEl) return;
      if (!isHttps) {
        permStatusEl.innerHTML = '⚠️ Требуется HTTPS или запуск в приложении (датчики заблокированы браузером)';
        permStatusEl.style.color = 'var(--danger)';
      } else if (hasMotion && hasOrientation) {
        permStatusEl.innerHTML = '🟢 Датчики движения и компас поддерживаются устройством';
        permStatusEl.style.color = '#16a34a';
      } else {
        permStatusEl.innerHTML = '🟡 Частичная поддержка (отсутствует гироскоп или акселерометр)';
      }
    }
    checkSensors();

    if (btnPerm) {
      btnPerm.onclick = async () => {
        if (WM.pdr && WM.pdr.requestPermissions) {
          const res = await WM.pdr.requestPermissions();
          if (res.motion && res.orientation) {
            permStatusEl.innerHTML = '🟢 Доступ к датчикам успешно предоставлен!';
            permStatusEl.style.color = '#16a34a';
            showToast('✅ Доступ к датчикам движения предоставлен');
          } else {
            showToast('⚠️ Разрешение не получено или отклонено');
          }
        }
      };
    }



    // 4. Инициализация параметров PDR-движка
    if (WM.pdr) {
      const cfg = WM.pdr.getConfig();
      if (sliderOffset && valOffset) {
        sliderOffset.value = cfg.alignmentOffset || 0;
        valOffset.textContent = (cfg.alignmentOffset > 0 ? '+' : '') + cfg.alignmentOffset + '°';
        sliderOffset.oninput = (e) => {
          const val = parseInt(e.target.value, 10);
          valOffset.textContent = (val > 0 ? '+' : '') + val + '°';
          WM.pdr.setConfig({ alignmentOffset: val });
        };
      }

      if (declText) {
        const d = WM.pdr.getMagneticDeclination();
        declText.textContent = `Автоматическая поправка к истинному Северу (${d >= 0 ? '+' : ''}${d}°)`;
      }

      if (chkDecl) {
        chkDecl.checked = cfg.useMagneticDeclination !== false;
        chkDecl.onchange = (e) => WM.pdr.setConfig({ useMagneticDeclination: e.target.checked });
      }

      if (chkStairs) {
        chkStairs.checked = cfg.stairDetection !== false;
        chkStairs.onchange = (e) => WM.pdr.setConfig({ stairDetection: e.target.checked });
      }

      if (chkElev) {
        chkElev.checked = cfg.elevatorDetection !== false;
        chkElev.onchange = (e) => WM.pdr.setConfig({ elevatorDetection: e.target.checked });
      }

      const selSens = $('pdr-sensitivity-select');
      if (selSens) {
        selSens.value = cfg.sensitivity || 'normal';
        selSens.onchange = (e) => {
          WM.pdr.setConfig({ sensitivity: e.target.value });
          showToast(`🎯 Чувствительность: ${selSens.options[selSens.selectedIndex].text.split(' ')[0]}`);
        };
      }

      const selCarry = $('pdr-carrying-mode');
      if (selCarry) {
        selCarry.value = cfg.carryingMode || 'hand';
        selCarry.onchange = (e) => {
          WM.pdr.setConfig({ carryingMode: e.target.value });
        };
      }



      const sliderStep = $('pdr-step-length-slider');
      const valStep = $('pdr-step-length-val');
      if (sliderStep) {
        const curCm = Math.round((cfg.baseStepLength || 0.75) * 100);
        sliderStep.value = curCm;
        if (valStep) valStep.textContent = curCm + ' см';
        sliderStep.oninput = (e) => {
          const val = parseFloat(e.target.value);
          if (valStep) valStep.textContent = val + ' см';
          WM.pdr.setConfig({ baseStepLength: val / 100 });
        };
      }

      const selDamp = $('pdr-damping-select');
      if (selDamp) {
        selDamp.value = cfg.headingDamping || 'medium';
        selDamp.onchange = (e) => {
          WM.pdr.setConfig({ headingDamping: e.target.value });
        };
      }

      const chkDynStride = $('toggle-pdr-dynamic-stride');
      if (chkDynStride) {
        chkDynStride.checked = cfg.useDynamicStride !== false;
        chkDynStride.onchange = (e) => {
          WM.pdr.setConfig({ useDynamicStride: e.target.checked });
        };
      }
    }

    // 5. Тест соосности (Alignment Walk)
    // =========================================================================
    // МАСТЕР КАЛИБРОВКИ ТРЕУГОЛЬНИКОМ (3 ТОЧКИ)
    // =========================================================================
    const modalSettings = $('modal');
    const modalTri = $('modal-triangle-calib');
    const btnOpenTri = $('btn-open-triangle-calib');
    const btnCloseTriX = $('triangle-calib-close-x');
    const btnCancelTri = $('btn-triangle-cancel');
    const btnActionTri = $('btn-triangle-action');

    const stepSetupEl = $('triangle-step-setup');
    const stepWalkingEl = $('triangle-step-walking');
    const stepResultEl = $('triangle-step-result');

    const btnSetA = $('btn-triangle-set-a');
    const btnSetB = $('btn-triangle-set-b');
    const btnSetC = $('btn-triangle-set-c');
    const lblA = $('lbl-triangle-pt-a');
    const lblB = $('lbl-triangle-pt-b');
    const lblC = $('lbl-triangle-pt-c');

    const curStageText = $('triangle-current-stage-text');
    const legDistText = $('triangle-leg-dist-text');
    const liveWalkedEl = $('triangle-live-walked');
    const resultDetailsEl = $('triangle-result-details');

    // Элементы плавающего HUD на карте
    const triPickerHud = $('triangle-picker-hud');
    const triPickerBadge = $('tri-picker-badge');
    const triPickerTitle = $('tri-picker-title');
    const triPickerCoords = $('tri-picker-coords');
    const btnTriPickerOk = $('btn-tri-picker-ok');
    const btnTriPickerCancel = $('btn-tri-picker-cancel');

    let points = { A: null, B: null, C: null };
    let walkStage = 0;
    let triLayer = null;
    let wasPdrActiveBefore = false;
    let triUiTimer = null;
    let currentPickingChar = null; // 'A' | 'B' | 'C'
    let previousCrosshairHidden = false;

    function getCenterLL() {
      return WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
    }

    function calculateBearingDeg(from, to) {
      const lat1 = from.lat * Math.PI / 180;
      const lat2 = to.lat * Math.PI / 180;
      const dLng = (to.lng - from.lng) * Math.PI / 180;
      const y = Math.sin(dLng) * Math.cos(lat2);
      const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
      return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    }

    function redrawTrianglePreview() {
      if (!triLayer && WM.map) {
        triLayer = L.layerGroup().addTo(WM.map);
      }
      if (triLayer) triLayer.clearLayers();

      const charKeys = ['A', 'B', 'C'];
      const pts = [];

      charKeys.forEach(char => {
        const pt = points[char];
        if (pt) {
          pts.push({ char, pt });
          L.marker(pt, {
            icon: L.divIcon({
              className: 'wm-triangle-pin-icon',
              html: `<div class="wm-triangle-pin-badge">${char}</div>`,
              iconSize: [26, 26],
              iconAnchor: [13, 13]
            }),
            interactive: false
          }).addTo(triLayer);
        }
      });

      // Соединительные пунктирные линии и мерные плашки
      if (points.A && points.B) {
        drawLeg(points.A, points.B, 'AB');
      }
      if (points.B && points.C) {
        drawLeg(points.B, points.C, 'BC');
      }
      if (points.C && points.A) {
        drawLeg(points.C, points.A, 'CA');
      }

      function drawLeg(p1, p2, label) {
        L.polyline([p1, p2], {
          color: '#10b981',
          dashArray: '6, 6',
          weight: 2.5,
          interactive: false
        }).addTo(triLayer);

        const mid = L.latLng((p1.lat + p2.lat) / 2, (p1.lng + p2.lng) / 2);
        const distM = Math.round(p1.distanceTo(p2));
        L.marker(mid, {
          icon: L.divIcon({
            className: 'wm-triangle-pin-icon',
            html: `<div class="wm-triangle-leg-badge">${distM} м</div>`,
            iconSize: [50, 20],
            iconAnchor: [25, 10]
          }),
          interactive: false
        }).addTo(triLayer);
      }

      if (btnActionTri) {
        btnActionTri.disabled = !(points.A && points.B && points.C);
      }
    }

    function updatePointsLabels() {
      if (lblA) {
        if (points.A) {
          lblA.textContent = `${points.A.lat.toFixed(5)}, ${points.A.lng.toFixed(5)} ✓`;
          lblA.style.color = '#10b981';
        } else {
          lblA.textContent = 'Не задана';
          lblA.style.color = 'var(--text-muted)';
        }
      }
      if (lblB) {
        if (points.B) {
          const d = points.A ? ` (${Math.round(points.A.distanceTo(points.B))} м)` : '';
          lblB.textContent = `Установлена${d} ✓`;
          lblB.style.color = '#10b981';
        } else {
          lblB.textContent = 'Не задана';
          lblB.style.color = 'var(--text-muted)';
        }
      }
      if (lblC) {
        if (points.C) {
          const d = points.B ? ` (${Math.round(points.B.distanceTo(points.C))} м)` : '';
          lblC.textContent = `Установлена${d} ✓`;
          lblC.style.color = '#10b981';
        } else {
          lblC.textContent = 'Не задана';
          lblC.style.color = 'var(--text-muted)';
        }
      }
    }

    function onMapMoveTriPicker() {
      if (!triPickerCoords || !WM.map) return;
      const c = WM.map.getCenter();
      triPickerCoords.textContent = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`;
    }

    function startTrianglePointPicker(char) {
      currentPickingChar = char;
      const pointTitles = {
        A: 'Точка A (Старт)',
        B: 'Точка B (Второй ориентир)',
        C: 'Точка C (Третий ориентир)'
      };

      // Временно скрываем модальные окна, чтобы открыть обзор карты
      if (modalTri) modalTri.classList.remove('open');
      if (modalSettings) modalSettings.classList.remove('open');

      // Показываем прицел в центре
      const crosshair = $('crosshair');
      if (crosshair) {
        previousCrosshairHidden = crosshair.hidden;
        crosshair.hidden = false;
      }

      // Если точка уже была выбрана ранее — центрируем карту на ней
      if (points[char] && WM.map) {
        WM.map.panTo(points[char]);
      }

      // Обновляем плашку HUD
      if (triPickerBadge) triPickerBadge.textContent = `Точка ${char}`;
      if (triPickerTitle) triPickerTitle.textContent = pointTitles[char] || `Ориентир ${char}`;
      onMapMoveTriPicker();

      if (WM.map) WM.map.on('move', onMapMoveTriPicker);
      if (triPickerHud) triPickerHud.hidden = false;

      redrawTrianglePreview();
      showToast(`🎯 Наведите прицел на ${pointTitles[char]} и нажмите «OK»`);
    }

    function cancelTrianglePointPicker() {
      if (WM.map) WM.map.off('move', onMapMoveTriPicker);
      if (triPickerHud) triPickerHud.hidden = true;

      const crosshair = $('crosshair');
      if (crosshair) crosshair.hidden = previousCrosshairHidden;

      // Возвращаем модальные окна обратно
      if (modalSettings) modalSettings.classList.add('open');
      if (modalTri) modalTri.classList.add('open');
      currentPickingChar = null;
    }
    window.cancelTrianglePointPicker = cancelTrianglePointPicker;

    function confirmTrianglePointPicker() {
      if (!currentPickingChar) return;
      const c = getCenterLL();
      points[currentPickingChar] = L.latLng(c.lat, c.lng);

      if (WM.map) WM.map.off('move', onMapMoveTriPicker);
      if (triPickerHud) triPickerHud.hidden = true;

      const crosshair = $('crosshair');
      if (crosshair) crosshair.hidden = previousCrosshairHidden;

      redrawTrianglePreview();
      updatePointsLabels();

      // Возвращаем модальные окна
      if (modalSettings) modalSettings.classList.add('open');
      if (modalTri) modalTri.classList.add('open');

      showToast(`✅ Точка ${currentPickingChar} успешно зафиксирована`);
      currentPickingChar = null;
    }

    // Слушатели кнопок выбора ориентиров A, B, C
    if (btnSetA) btnSetA.onclick = () => startTrianglePointPicker('A');
    if (btnSetB) btnSetB.onclick = () => startTrianglePointPicker('B');
    if (btnSetC) btnSetC.onclick = () => startTrianglePointPicker('C');

    // Кнопки управления в плавающем HUD на карте
    if (btnTriPickerOk) btnTriPickerOk.onclick = confirmTrianglePointPicker;
    if (btnTriPickerCancel) btnTriPickerCancel.onclick = cancelTrianglePointPicker;

    function closeTriangleModal() {
      if (triUiTimer) {
        clearInterval(triUiTimer);
        triUiTimer = null;
      }
      if (modalTri) modalTri.classList.remove('open');
      if (triLayer) triLayer.clearLayers();
      if (WM.pdr && WM.pdr.isTriangleCalibrating()) {
        WM.pdr.cancelTriangleCalibration();
      }
      if (!wasPdrActiveBefore && WM.pdr && WM.pdr.isActive()) {
        WM.pdr.stop();
      }
      walkStage = 0;
    }

    if (btnOpenTri) {
      btnOpenTri.onclick = () => {
        points = { A: null, B: null, C: null };
        walkStage = 0;
        updatePointsLabels();
        if (stepSetupEl) stepSetupEl.hidden = false;
        if (stepWalkingEl) stepWalkingEl.hidden = true;
        if (stepResultEl) stepResultEl.hidden = true;
        if (btnActionTri) {
          btnActionTri.textContent = 'Начать калибровку';
          btnActionTri.disabled = true;
        }
        if (modalTri) modalTri.classList.add('open');
        redrawTrianglePreview();
      };
    }

    if (btnCloseTriX) btnCloseTriX.onclick = closeTriangleModal;
    if (btnCancelTri) btnCancelTri.onclick = closeTriangleModal;

    if (btnActionTri) {

      function updateLiveWalkedUI() {
        if (!liveWalkedEl || !WM.pdr || !WM.pdr.getTriangleCurrentLegStats) return;
        const stats = WM.pdr.getTriangleCurrentLegStats();
        liveWalkedEl.textContent = `Пройдено: ${stats.steps} шагов (~${Math.round(stats.dist)} м)`;
      }

      btnActionTri.onclick = async () => {
        // 1. Старт из точки A в сторону B
        if (walkStage === 0) {
          if (WM.pdr && WM.pdr.requestPermissions) await WM.pdr.requestPermissions();
          wasPdrActiveBefore = WM.pdr && WM.pdr.isActive();
          if (WM.pdr && !WM.pdr.isActive()) {
            WM.pdr.start(() => updateLiveWalkedUI());
          }

          walkStage = 1;
          if (stepSetupEl) stepSetupEl.hidden = true;
          if (stepWalkingEl) stepWalkingEl.hidden = false;

          if (curStageText) curStageText.textContent = '1/3: Идите в точку B';
          const dAB = Math.round(points.A.distanceTo(points.B));
          if (legDistText) legDistText.textContent = `${dAB} м по карте`;

          btnActionTri.textContent = 'Я прибыл в точку B ✓';
          WM.pdr.startTriangleLeg();
          updateLiveWalkedUI();
          triUiTimer = setInterval(updateLiveWalkedUI, 500);
          showToast('🚶 Начните естественное движение к ориентиру B');
        }
        // 2. Дошли до B, начинаем отрезок B -> C
        else if (walkStage === 1) {
          const dAB = points.A.distanceTo(points.B);
          const bAB = calculateBearingDeg(points.A, points.B);
          WM.pdr.finishTriangleLeg(dAB, bAB);

          walkStage = 2;
          if (curStageText) curStageText.textContent = '2/3: Идите в точку C';
          const dBC = Math.round(points.B.distanceTo(points.C));
          if (legDistText) legDistText.textContent = `${dBC} м по карте`;

          btnActionTri.textContent = 'Я прибыл в точку C ✓';
          WM.pdr.startTriangleLeg();
          updateLiveWalkedUI();
          showToast('🚶 Начните движение к ориентиру C');
        }
        // 3. Дошли до C, возвращаемся C -> A
        else if (walkStage === 2) {
          const dBC = points.B.distanceTo(points.C);
          const bBC = calculateBearingDeg(points.B, points.C);
          WM.pdr.finishTriangleLeg(dBC, bBC);

          walkStage = 3;
          if (curStageText) curStageText.textContent = '3/3: Возвращайтесь в точку A';
          const dCA = Math.round(points.C.distanceTo(points.A));
          if (legDistText) legDistText.textContent = `${dCA} м по карте`;

          btnActionTri.textContent = 'Я вернулся в точку A ✓';
          WM.pdr.startTriangleLeg();
          updateLiveWalkedUI();
          showToast('🚶 Замкните контур, вернувшись в точку A');
        }
        // 4. Завершение и расчет
        else if (walkStage === 3) {
          if (triUiTimer) clearInterval(triUiTimer);
          const dCA = points.C.distanceTo(points.A);
          const bCA = calculateBearingDeg(points.C, points.A);
          WM.pdr.finishTriangleLeg(dCA, bCA);

          const res = WM.pdr.computeTriangleCalibration();
          walkStage = 4;

          if (stepWalkingEl) stepWalkingEl.hidden = true;
          if (stepResultEl) stepResultEl.hidden = false;
          btnActionTri.textContent = 'Применить и закрыть';

          if (res) {
            if (resultDetailsEl) {
              resultDetailsEl.innerHTML = `
                <div>• Дистанция ориентиров: <b>${res.totalGroundDist} м</b></div>
                <div>• Зафиксировано шагов: <b>${res.totalSteps}</b></div>
                <div>• Новая длина шага: <b>${Math.round(res.newStep * 100)} см</b> (было ${Math.round(res.oldStep * 100)} см)</div>
                <div>• Поправка соосности: <b>${res.offsetApplied > 0 ? '+' : ''}${res.offsetApplied}°</b> (итог: ${res.finalOffset}°)</div>
              `;
            }

            const sliderStep = $('pdr-step-length-slider');
            const valStep = $('pdr-step-length-val');
            if (sliderStep && valStep) {
              const cm = Math.round(res.newStep * 100);
              sliderStep.value = cm;
              valStep.textContent = cm + ' см';
            }
            const sliderOff = $('pdr-alignment-offset-slider');
            const valOff = $('pdr-alignment-offset-val');
            if (sliderOff && valOff) {
              sliderOff.value = res.finalOffset;
              valOff.textContent = (res.finalOffset > 0 ? '+' : '') + res.finalOffset + '°';
            }
          } else {
            if (resultDetailsEl) {
              resultDetailsEl.innerHTML = `
                <div style="color:var(--danger);">⚠️ Недостаточно данных о шагах. Убедитесь, что датчики включены, и повторите калибровку.</div>
              `;
            }
          }
        }
        // 5. Закрытие после подтверждения
        else if (walkStage === 4) {
          closeTriangleModal();
          showToast('✅ Новые параметры навигации применены');
        }
      };
    }
    // 6. Телеметрия через requestAnimationFrame
    let telemRaf = 0;
    let latestTelem = null;

    function handleTelemetryUpdate(data) {
      latestTelem = data;
      if (!telemRaf) {
        telemRaf = requestAnimationFrame(() => {
          telemRaf = 0;
          if (!latestTelem) return;
          const d = latestTelem;

          if (valAccel) {
            valAccel.textContent = `X: ${d.ax.toFixed(1)} | Y: ${d.ay.toFixed(1)} | Z: ${d.az.toFixed(1)}`;
          }
          if (valMag) {
            valMag.textContent = d.isBlockedByZupt 
              ? `${d.dynMag.toFixed(2)} м/с² (Стоянка/ZUPT)` 
              : `${d.dynMag.toFixed(2)} м/с²`;
          }
          if (valHeading && d.heading !== null && !isNaN(d.heading)) {
            valHeading.textContent = `${Math.round(d.heading)}°`;
          }
          if (gaugeFill && gaugeVal) {
            const maxScale = 3.5;
            const pct = Math.min(100, Math.round((d.dynMag / maxScale) * 100));
            gaugeFill.style.width = pct + '%';
            gaugeVal.textContent = `${d.dynMag.toFixed(2)} м/с²`;

            if (gaugeThreshold && d.threshold) {
              const threshPct = Math.min(100, Math.round((d.threshold / maxScale) * 100));
              gaugeThreshold.style.left = threshPct + '%';
            }
          }
        });
      }
    }

    // Слушатель открытия/закрытия настроек для управления телеметрией
    function handleTiltReading(e) {
      if (valTilt && e.beta !== null && e.gamma !== null) {
        valTilt.textContent = `${Math.round(e.beta)}° / ${Math.round(e.gamma)}°`;
      }
    }

    // Слушатель открытия/закрытия настроек: включаем датчики наклона и телеметрию ТОЛЬКО когда окно открыто
    const modalSettingsEl = $('modal');
    if (modalSettingsEl) {
      const observer = new MutationObserver(() => {
        const isOpen = modalSettingsEl.classList.contains('open');
        if (WM.pdr) {
          WM.pdr.setTelemetryCallback(isOpen ? handleTelemetryUpdate : null);
        }
        if (isOpen) {
          window.addEventListener('deviceorientation', handleTiltReading, { passive: true });
        } else {
          window.removeEventListener('deviceorientation', handleTiltReading);
        }
      });
      observer.observe(modalSettingsEl, { attributes: true, attributeFilter: ['class'] });
    }

    function onTestStep(strideMeters, headingDeg) {
      testSteps++;
      if (countEl) countEl.textContent = testSteps;
      if (strideEl) strideEl.textContent = Math.round(strideMeters * 100) + ' см';
      if (bearingEl) bearingEl.textContent = Math.round(headingDeg) + '°';

      const elapsedMinutes = (Date.now() - testStartTime) / 60000;
      if (elapsedMinutes > 0 && cadenceEl) {
        const cadence = Math.round(testSteps / elapsedMinutes);
        cadenceEl.textContent = cadence + ' ш/мин';
      }

      if (flashEl) {
        flashEl.classList.add('active');
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => flashEl.classList.remove('active'), 280);
      }
      if (navigator.vibrate) navigator.vibrate(30);
    }

    // 7. Интерактивный запуск теста шагов
    if (btnTest) {
      btnTest.onclick = async () => {
        if (!WM.pdr) return;
        if (isTesting) {
          isTesting = false;
          btnTest.textContent = '▶ Старт теста';
          btnTest.classList.remove('btn-danger');
          btnTest.classList.add('btn-primary');
          WM.pdr.stop();
          showToast('⏹️ Тестирование остановлено');
        } else {
          if (WM.pdr.requestPermissions) {
            await WM.pdr.requestPermissions();
          }

          isTesting = true;
          testSteps = 0;
          testStartTime = Date.now();
          if (countEl) countEl.textContent = '0';
          if (cadenceEl) cadenceEl.textContent = '0 ш/мин';
          btnTest.textContent = '⏹ Стоп теста';
          btnTest.classList.remove('btn-primary');
          btnTest.classList.add('btn-danger');

          WM.pdr.start(onTestStep, (h) => {
            if (valHeading) valHeading.textContent = Math.round(h) + '°';
          });
          showToast('🚶 Сделайте несколько шагов с устройством в руке или кармане');
        }
      };
    }

    if (btnReset) {
      btnReset.onclick = () => {
        testSteps = 0;
        testStartTime = Date.now();
        if (countEl) countEl.textContent = '0';
        if (cadenceEl) cadenceEl.textContent = '0 ш/мин';
      };
    }
  }

  function updateMotionBtnState() {
    const btn = $('btn-motion-toggle');
    if (!btn) return;

    const tailOn = WM.motionTail ? WM.motionTail.isEnabled() : false;
    const vectorOn = WM.motionVector ? WM.motionVector.isEnabled() : false;

    if (tailOn && !vectorOn) {
      // Состояние 1: Только хвост
      btn.textContent = '🐾';
      btn.classList.add('active');
      btn.title = 'Режим: Хвост движения (нажмите для смены на траекторию)';
    } else if (vectorOn) {
      // Состояние 2: Только стрелочка (траектория)
      btn.textContent = '↗️';
      btn.classList.add('active');
      btn.title = 'Режим: Траектория курса (нажмите для выключения)';
    } else {
      // Состояние 0: Выключено
      btn.textContent = '🐾';
      btn.classList.remove('active');
      btn.title = 'Хвост и траектория выключены (нажмите для включения хвоста)';
    }
  }



  function updateManualPdrBtnState() {
    const btn = $('btn-manual-pdr');
    if (!btn) return;
    const isPdr = WM.manualPdr ? WM.manualPdr.isActive() : false;
    const isSpoof = WM.antiSpoof ? WM.antiSpoof.isSpoofed() : false;
    const active = isPdr || isSpoof;
    btn.classList.toggle('active', active);

    if (isSpoof) {
      btn.title = '⚠️ Глушение GPS активно (нажмите, чтобы снять режим и вернуться к GPS)';
    } else if (isPdr) {
      btn.title = '📍 Ведение по датчикам активно (нажмите для возврата к GPS)';
    } else {
      btn.title = '📍 Поместить точку GPS сюда\nПривязать координаты к центру и включить шагомер';
    }
  }

  
  

  function setMotionMode(tailOn, vectorOn) {
    if (WM.motionTail) WM.motionTail.setEnabled(tailOn);
    if (WM.motionVector) WM.motionVector.setEnabled(vectorOn);

    uiVis.motiontail = tailOn;
    uiVis.motionvector = vectorOn;
    WM.api.store.set('wm_ui_vis', JSON.stringify(uiVis));
    try { localStorage.setItem('wm_tail_enabled', tailOn ? 'true' : 'false'); } catch (e) {}

    const chkTail = $('toggle-ui-motiontail');
    const subTail = $('sub-motiontail-settings');
    if (chkTail) {
      chkTail.checked = tailOn;
      if (subTail) subTail.hidden = !tailOn;
    }
    const chkVector = $('toggle-ui-motionvector');
    if (chkVector) chkVector.checked = vectorOn;

    if (WM.gpsDist && WM.gpsDist.refresh) WM.gpsDist.refresh();
    updateMotionBtnState();
    if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
      WM.appProfiles.notifyUserModified();
    }
  }


  function cycleMotionMode() {
    const tailOn = WM.motionTail ? WM.motionTail.isEnabled() : false;
    const vectorOn = WM.motionVector ? WM.motionVector.isEnabled() : false;

    if (tailOn && !vectorOn) {
      // Был только хвост -> переключаем на траекторию
      setMotionMode(true, true);
      showToast('↗️ Включена траектория движения');
    } else if (vectorOn) {
      // Была траектория -> выключаем всё
      setMotionMode(false, false);
      showToast('🛑 Хвост и траектория выключены');
    } else {
      // Было выключено -> включаем хвост
      setMotionMode(true, false);
      showToast('🐾 Включён хвост движения');
    }
  }

  // =========================================================================
  // НАСТРОЙКИ ЦВЕТОВ КРОН РАСТИТЕЛЬНОСТИ (CANOPY COLORS UI)
  // =========================================================================
  function initCanopyColorsUI() {
    const canopySettings = (WM.canopy && WM.canopy.getSettings) ? WM.canopy.getSettings() : null;
    if (!canopySettings) return;

    // 1. Объёмность крон
    const sldVol = document.getElementById('dem-hud-canopy-tree-volumetric-slider');
    const valVol = document.getElementById('dem-hud-canopy-tree-volumetric-val');
    if (sldVol && valVol) {
      const volPct = Math.round((canopySettings.treeVolumetric !== undefined ? canopySettings.treeVolumetric : 1.0) * 100);
      sldVol.value = volPct;
      valVol.textContent = volPct === 0 ? 'Плоские (0%)' : volPct + '%';
      sldVol.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        valVol.textContent = v === 0 ? 'Плоские (0%)' : v + '%';
        WM.canopy.setTreeVolumetric(v / 100);
      };
    }

    // 2. Цвет обводки и контура
    const colStroke = document.getElementById('dem-hud-canopy-tree-stroke-color');
    if (colStroke) {
      colStroke.value = canopySettings.treeStrokeColor || canopySettings.treeColor || '#1c1917';
      colStroke.oninput = (e) => {
        WM.canopy.setTreeStrokeColor(e.target.value);
      };
    }

    // 0. Переключатель версии источника (v1 / v2)
    const selVersion = document.getElementById('dem-hud-canopy-version');
    if (selVersion && WM.canopy.getVersion && WM.canopy.setVersion) {
      selVersion.value = WM.canopy.getVersion();
      selVersion.onchange = (e) => {
        const ver = e.target.value;
        WM.canopy.setVersion(ver);
        showToast(ver === 'v2'
          ? '🌲 Источник переключён на Meta CHM v2 (DINOv3)'
          : '🌲 Источник переключён на Meta CHM v1 (GEE)'
        );
      };
    }

    // 3. Проникание в холст (растворение)
    const sldBleed = document.getElementById('dem-hud-canopy-paper-bleed-slider');
    const valBleed = document.getElementById('dem-hud-canopy-paper-bleed-val');
    if (sldBleed && valBleed) {
      const bleedPct = Math.round((canopySettings.treePaperBleed !== undefined ? canopySettings.treePaperBleed : 0.35) * 100);
      sldBleed.value = bleedPct;
      valBleed.textContent = bleedPct === 0 ? 'Выкл (0%)' : bleedPct + '%';
      sldBleed.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        valBleed.textContent = v === 0 ? 'Выкл (0%)' : v + '%';
        WM.canopy.setTreePaperBleed(v / 100);
      };
    }

    // 4. Раздельный масштаб: опушки и одиночные деревья
    const sldEdge = document.getElementById('dem-hud-canopy-edge-scale-slider');
    const valEdge = document.getElementById('dem-hud-canopy-edge-scale-val');
    if (sldEdge && valEdge) {
      sldEdge.value = canopySettings.treeEdgeScale !== undefined ? canopySettings.treeEdgeScale : 1.0;
      valEdge.textContent = '×' + parseFloat(sldEdge.value).toFixed(2);
      sldEdge.oninput = (e) => {
        const v = parseFloat(e.target.value);
        valEdge.textContent = '×' + v.toFixed(2);
        WM.canopy.setTreeEdgeScale(v);
      };
    }

    // 5. Раздельный масштаб: центр массива деревьев
    const sldMassif = document.getElementById('dem-hud-canopy-massif-scale-slider');
    const valMassif = document.getElementById('dem-hud-canopy-massif-scale-val');
    if (sldMassif && valMassif) {
      sldMassif.value = canopySettings.treeMassifScale !== undefined ? canopySettings.treeMassifScale : 1.55;
      valMassif.textContent = '×' + parseFloat(sldMassif.value).toFixed(2);
      sldMassif.oninput = (e) => {
        const v = parseFloat(e.target.value);
        valMassif.textContent = '×' + v.toFixed(2);
        WM.canopy.setTreeMassifScale(v);
      };
    }

    // 6. Слайдеры теплоты, яркости и насыщенности
    const sldWarmth = document.getElementById('dem-hud-canopy-fill-warmth-slider');
    const valWarmth = document.getElementById('dem-hud-canopy-fill-warmth-val');
    if (sldWarmth && valWarmth) {
      const wPct = Math.round((canopySettings.treeFillWarmth !== undefined ? canopySettings.treeFillWarmth : 0.5) * 100);
      sldWarmth.value = wPct;
      valWarmth.textContent = wPct + '%';
      sldWarmth.oninput = (e) => {
        valWarmth.textContent = e.target.value + '%';
        WM.canopy.setTreeFillWarmth(parseInt(e.target.value, 10) / 100);
      };
    }

    const sldBright = document.getElementById('dem-hud-canopy-fill-bright-slider');
    const valBright = document.getElementById('dem-hud-canopy-fill-bright-val');
    if (sldBright && valBright) {
      const bPct = Math.round((canopySettings.treeFillBrightness !== undefined ? canopySettings.treeFillBrightness : 0.85) * 100);
      sldBright.value = bPct;
      valBright.textContent = bPct + '%';
      sldBright.oninput = (e) => {
        valBright.textContent = e.target.value + '%';
        WM.canopy.setTreeFillBrightness(parseInt(e.target.value, 10) / 100);
      };
    }

    const sldSat = document.getElementById('dem-hud-canopy-fill-sat-slider');
    const valSat = document.getElementById('dem-hud-canopy-fill-sat-val');
    if (sldSat && valSat) {
      const sPct = Math.round((canopySettings.treeFillSaturation !== undefined ? canopySettings.treeFillSaturation : 0.6) * 100);
      sldSat.value = sPct;
      valSat.textContent = sPct + '%';
      sldSat.oninput = (e) => {
        valSat.textContent = e.target.value + '%';
        WM.canopy.setTreeFillSaturation(parseInt(e.target.value, 10) / 100);
      };
    }

    const sldNBright = document.getElementById('dem-hud-canopy-night-bright-slider');
    const valNBright = document.getElementById('dem-hud-canopy-night-bright-val');
    if (sldNBright && valNBright) {
      sldNBright.value = canopySettings.treeNightBrightness !== undefined ? canopySettings.treeNightBrightness : 1.0;
      valNBright.textContent = '×' + parseFloat(sldNBright.value).toFixed(2);
      sldNBright.oninput = (e) => {
        const v = parseFloat(e.target.value);
        valNBright.textContent = '×' + v.toFixed(2);
        WM.canopy.setTreeNightBrightness(v);
      };
    }

    const sldNContrast = document.getElementById('dem-hud-canopy-night-contrast-slider');
    const valNContrast = document.getElementById('dem-hud-canopy-night-contrast-val');
    if (sldNContrast && valNContrast) {
      sldNContrast.value = canopySettings.treeNightContrast !== undefined ? canopySettings.treeNightContrast : 1.0;
      valNContrast.textContent = '×' + parseFloat(sldNContrast.value).toFixed(2);
      sldNContrast.oninput = (e) => {
        const v = parseFloat(e.target.value);
        valNContrast.textContent = '×' + v.toFixed(2);
        WM.canopy.setTreeNightContrast(v);
      };
    }

    const chkCustom = document.getElementById('toggle-hud-canopy-custom-colors');
    const subColors = document.getElementById('dem-hud-canopy-colors-sub');
    if (chkCustom && subColors) {
      chkCustom.checked = !!canopySettings.customColors;
      subColors.classList.toggle('is-disabled', !chkCustom.checked);
      chkCustom.onchange = (e) => {
        subColors.classList.toggle('is-disabled', !e.target.checked);
        WM.canopy.setCustomColors(e.target.checked);
      };
    }

    const colDecid1 = document.getElementById('dem-hud-canopy-decid-color1');
    if (colDecid1) {
      colDecid1.value = canopySettings.decidColor1 || '#7fa361';
      colDecid1.oninput = (e) => WM.canopy.setDecidColor1(e.target.value);
    }

    const colDecid2 = document.getElementById('dem-hud-canopy-decid-color2');
    if (colDecid2) {
      colDecid2.value = canopySettings.decidColor2 || '#b89e58';
      colDecid2.oninput = (e) => WM.canopy.setDecidColor2(e.target.value);
    }

    const colConifer = document.getElementById('dem-hud-canopy-conifer-color');
    if (colConifer) {
      colConifer.value = canopySettings.coniferColor || '#264e36';
      colConifer.oninput = (e) => WM.canopy.setConiferColor(e.target.value);
    }

    const sliderRatio = document.getElementById('dem-hud-canopy-decid-ratio-slider');
    const valRatio = document.getElementById('dem-hud-canopy-decid-ratio-val');
    if (sliderRatio && valRatio) {
      const ratioPct = Math.round((canopySettings.decidRatio !== undefined ? canopySettings.decidRatio : 0.5) * 100);
      sliderRatio.value = ratioPct;
      valRatio.textContent = ratioPct + '%';
      sliderRatio.oninput = (e) => {
        valRatio.textContent = e.target.value + '%';
        WM.canopy.setDecidRatio(parseFloat(e.target.value) / 100);
      };
    }

    const sliderScatter = document.getElementById('dem-hud-canopy-scatter-slider');
    const valScatter = document.getElementById('dem-hud-canopy-scatter-val');
    if (sliderScatter && valScatter) {
      const scatterPct = Math.round((canopySettings.colorScatter !== undefined ? canopySettings.colorScatter : 0.25) * 100);
      sliderScatter.value = scatterPct;
      valScatter.textContent = scatterPct + '%';
      sliderScatter.oninput = (e) => {
        valScatter.textContent = e.target.value + '%';
        WM.canopy.setColorScatter(parseFloat(e.target.value) / 100);
      };
    }
  }

  // =========================================================================
  // НАСТРОЙКИ DEM РЕЛЬЕФА (WEBGL HILLSHADE И ГОРИЗОНТАЛИ)
  // =========================================================================
  function initDemReliefUI() {
    if (!WM.demRelief) return;
    const cfg = WM.demRelief.getConfig();

    // Синхронизация селектора источника DEM
    const selSource = $('dem-source-select');
    if (selSource) {
      selSource.value = cfg.demSource || 'fabdem';
      selSource.onchange = (e) => {
        WM.demRelief.setConfig({ demSource: e.target.value });
      };
    }

    const chkHillshade = $('toggle-dem-hillshade');
    if (chkHillshade) {
      chkHillshade.checked = localStorage.getItem('wm_dem_hillshade_enabled') === 'true';
      chkHillshade.onchange = (e) => {
        const on = e.target.checked;
        localStorage.setItem('wm_dem_hillshade_enabled', on ? 'true' : 'false');
        WM.demRelief.setConfig({ hillshadeEnabled: on });
        if (WM.map && WM.demRelief.getLayers) {
          const l = WM.demRelief.getLayers().hillshadeLayer;
          if (l) {
            if (on) {
              if (!WM.map.hasLayer(l)) WM.map.addLayer(l);
            } else {
              if (WM.map.hasLayer(l)) WM.map.removeLayer(l);
            }
          }
        }
      };
    }

    const selCtBlend = $('dem-contour-blend-select');
    if (selCtBlend) {
      selCtBlend.value = cfg.contourBlendMode || 'normal';
      selCtBlend.onchange = (e) => {
        WM.demRelief.setConfig({ contourBlendMode: e.target.value });
      };
    }

    const chkOpenness = $('dem-hud-toggle-openness');
    if (chkOpenness) chkOpenness.checked = !!cfg.opennessEnabled;
    const chkBounce = $('dem-hud-toggle-bounce');
    if (chkBounce) chkBounce.checked = !!cfg.bounceEnabled;
    const chkContact = $('dem-hud-toggle-contact-shadows');
    if (chkContact) chkContact.checked = !!cfg.contactShadowsEnabled;

    // --- 1. Доворот Имхофа и многолучевой свет (MDOW) ---
    $('dem-hud-toggle-mdow')?.addEventListener('change', (e) => {
      WM.demRelief.setConfig({ mdowEnabled: e.target.checked });
    });
    $('dem-hud-hachure-blend-select')?.addEventListener('change', (e) => {
      WM.demRelief.setConfig({ hachureBlendMode: e.target.value });
    });

    $('dem-hud-hachure-thinning-slider')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      $('dem-hud-hachure-thinning-val').textContent = val + '%';
      WM.demRelief.setConfig({ hachureThinning: val / 100 });
    });

    $('dem-hud-imhof-defl-slider')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      $('dem-hud-imhof-defl-val').textContent = val + '%';
      WM.demRelief.setConfig({ imhofDeflection: val / 100 });
    });

    // --- 2. Тип штриховки и плотность ---
    $('dem-hud-toggle-hachure')?.addEventListener('change', (e) => {
      const sub = $('dem-hud-hachure-sub');
      if (sub) sub.hidden = !e.target.checked;
      WM.demRelief.setConfig({ hachureEnabled: e.target.checked });
    });

    $('dem-hud-hachure-type-select')?.addEventListener('change', (e) => {
      WM.demRelief.setConfig({ hachureType: e.target.value });
    });

    $('dem-hud-hachure-density-slider')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      $('dem-hud-hachure-density-val').textContent = val + '%';
      WM.demRelief.setConfig({ hachureDensity: val / 100 });
    });

    // --- 3. Метод Танаки и сглаживание Чайкина ---
    $('dem-hud-contour-style-select')?.addEventListener('change', (e) => {
      WM.demRelief.setConfig({ contourStyle: e.target.value });
      if (WM.ui && WM.ui.showToast) {
        WM.ui.showToast(e.target.value === 'tanaka' ? '🏯 Включён метод объёмных изолиний Танаки' : '〰️ Включены обычные горизонтали');
      }
    });

    $('dem-hud-contour-smooth-select')?.addEventListener('change', (e) => {
      WM.demRelief.setConfig({ contourSmoothing: e.target.value });
    });





    // Смешивание слоев
    const selBlend = $('dem-blendmode-select');
    if (selBlend) {
      selBlend.value = cfg.blendMode || 'multiply';
      selBlend.onchange = (e) => {
        WM.demRelief.setConfig({ blendMode: e.target.value });
      };
    }

    // Волосяные линии на обрывах
    const chkCliff = $('dem-hud-toggle-cliff-hairlines');
    if (chkCliff) {
      chkCliff.checked = cfg.cliffHairlines !== false;
      chkCliff.onchange = (e) => {
        WM.demRelief.setConfig({ cliffHairlines: e.target.checked });
      };
    }

    // Палитра туши горизонталей
    const selPalette = $('dem-hud-contour-palette');
    if (selPalette) {
      selPalette.value = cfg.contourPalette || 'sepia';
      selPalette.onchange = (e) => {
        WM.demRelief.setConfig({ contourPalette: e.target.value });
      };
    }



    const chkContours = $('toggle-dem-contours');
    if (chkContours) {
      chkContours.checked = localStorage.getItem('wm_dem_contours_enabled') === 'true';
      chkContours.onchange = (e) => {
        const on = e.target.checked;
        localStorage.setItem('wm_dem_contours_enabled', on ? 'true' : 'false');
        WM.demRelief.setConfig({ contoursEnabled: on });
        if (WM.map && WM.demRelief.getLayers) {
          const l = WM.demRelief.getLayers().contoursLayer;
          if (l) {
            if (on) {
              if (!WM.map.hasLayer(l)) WM.map.addLayer(l);
            } else {
              if (WM.map.hasLayer(l)) WM.map.removeLayer(l);
            }
          }
        }
      };
    }

    // Ползунок Z-Factor
    const sliderZ = $('dem-zfactor-slider');
    const valZ = $('dem-zfactor-val');
    if (sliderZ && valZ) {
      sliderZ.value = cfg.zFactor;
      valZ.textContent = `×${parseFloat(cfg.zFactor).toFixed(1)}`;
      sliderZ.oninput = (e) => {
        const val = parseFloat(e.target.value);
        valZ.textContent = `×${val.toFixed(1)}`;
        WM.demRelief.setConfig({ zFactor: val });
      };
    }

    // Режим освещения
    const selMode = $('dem-sunmode-select');
    const wrapManualTime = $('dem-manual-time-wrap');
    if (selMode) {
      selMode.value = cfg.sunMode || 'suncalc';
      if (wrapManualTime) wrapManualTime.hidden = (cfg.sunMode !== 'time');
      selMode.onchange = (e) => {
        const mode = e.target.value;
        if (wrapManualTime) wrapManualTime.hidden = (mode !== 'time');
        WM.demRelief.setConfig({ sunMode: mode });
      };
    }

    // Время дня: форматирование с точностью до минут
    const fmtHourMin = (h) => {
      const totMin = Math.round(h * 60);
      const hours = Math.floor(totMin / 60) % 24;
      const minutes = totMin % 60;
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
    };

    // 1. Инициализация в модальном окне настроек:
    const sliderTime = $('dem-time-slider');
    const valTime = $('dem-time-val');
    if (sliderTime && valTime) {
      const center = WM.map ? WM.map.getCenter() : { lat: 55.75, lng: 37.62 };
      const curH = cfg.manualTimeHour !== undefined ? cfg.manualTimeHour : 15;

      sliderTime.value = TimeWarp.hourToSlider(curH, center.lat, center.lng);
      valTime.textContent = fmtHourMin(curH);

      sliderTime.oninput = (e) => {
        const mapCenter = WM.map ? WM.map.getCenter() : { lat: 55.75, lng: 37.62 };
        const h = TimeWarp.sliderToHour(parseFloat(e.target.value), mapCenter.lat, mapCenter.lng);
        valTime.textContent = fmtHourMin(h);
        // ИСПРАВЛЕНО: 'time' вместо 'manual'
        WM.demRelief.setConfig({ manualTimeHour: h, sunMode: 'time' });
      };
    }

    // HUD-слайдер времени (#dem-hud-time-slider) обслуживается в demRelief.js

    // Сила гашения горизонталей к вершинам
    const sliderTaperStr = $('dem-taper-strength-slider');
    const valTaperStr = $('dem-taper-strength-val');
    if (sliderTaperStr && valTaperStr) {
      const curStr = Math.round((cfg.taperStrength !== undefined ? cfg.taperStrength : 0.55) * 100);
      sliderTaperStr.value = curStr;
      valTaperStr.textContent = curStr + '%';
      sliderTaperStr.oninput = (e) => {
        const v = parseInt(e.target.value, 10);
        valTaperStr.textContent = v + '%';
        WM.demRelief.setConfig({ taperStrength: v / 100 });
      };
    }
    // Прозрачность Hillshade
    const sliderHop = $('dem-hillshade-opacity');
    const valHop = $('dem-hillshade-opacity-val');
    if (sliderHop && valHop) {
      sliderHop.value = Math.round(cfg.hillshadeOpacity * 100);
      valHop.textContent = `${sliderHop.value}%`;
      sliderHop.oninput = (e) => {
        valHop.textContent = `${e.target.value}%`;
        WM.demRelief.setConfig({ hillshadeOpacity: parseInt(e.target.value, 10) / 100 });
      };
    }

    // Шаг изолиний
    const selStep = $('dem-contour-step');
    if (selStep) {
      selStep.value = cfg.contourStep || 20;
      selStep.onchange = (e) => {
        WM.demRelief.setConfig({ contourStep: parseInt(e.target.value, 10) });
      };
    }

    // Цвет изолиний
    const colorInput = $('dem-contour-color');
    const colorVal = $('dem-contour-color-val');
    if (colorInput && colorVal) {
      colorInput.value = cfg.contourColor || '#b45309';
      colorVal.textContent = cfg.contourColor || '#b45309';
      colorInput.oninput = (e) => {
        colorVal.textContent = e.target.value;
        WM.demRelief.setConfig({ contourColor: e.target.value });
      };
    }

    // Прозрачность изолиний
    const sliderCop = $('dem-contour-opacity');
    const valCop = $('dem-contour-opacity-val');
    if (sliderCop && valCop) {
      sliderCop.value = Math.round(cfg.contourOpacity * 100);
      valCop.textContent = `${sliderCop.value}%`;
      sliderCop.oninput = (e) => {
        valCop.textContent = `${e.target.value}%`;
        WM.demRelief.setConfig({ contourOpacity: parseInt(e.target.value, 10) / 100 });
      };
    }

    // Подписи отметок высоты
    const chkLabels = $('toggle-dem-labels');
    if (chkLabels) {
      chkLabels.checked = cfg.showLabels !== false;
      chkLabels.onchange = (e) => {
        WM.demRelief.setConfig({ showLabels: e.target.checked });
      };
    }
  }

  // =========================================================================
  // ТЕСТОВЫЙ МОДУЛЬ ДЛЯ СЛОЯ РАСТЕНИЙ И ГРИБОВ (iNaturalist API)
  // =========================================================================
  function initINaturalistUI() {
    // Распознавание видов по фото (iNaturalist Vision)
    WM.inat?.initVisionUI?.();

    // 1. Главный тумблер включения/выключения слоя
    $('toggle-inat-layer-enable')?.addEventListener('change', (e) => {
      if (e.target.checked) WM.inat?.enable();
      else WM.inat?.disable();
    });

    $('inat-zoom-out-mode')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ zoomOutMode: e.target.value });
    });
    $('inat-filter-phenology')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ phenology: e.target.value });
    });



    const selSelectMode = $('inat-select-mode');
    const hintSelectMode = $('inat-select-mode-hint');
    if (selSelectMode) {
      const updateHint = (val) => {
        if (!hintSelectMode) return;
        if (val === 'crosshair') {
          hintSelectMode.textContent = 'Перекрестием: наведите прицел в центре экрана на облачко и нажмите на экран для открытия карточки';
        } else if (val === 'click') {
          hintSelectMode.textContent = 'Кликом: нажимайте пальцем или мышью прямо на облачко/метку на карте';
        } else {
          hintSelectMode.textContent = 'Оба варианта: карточку можно открыть и перекрестием в центре, и прямым нажатием на облачко';
        }
      };

      selSelectMode.addEventListener('change', (e) => {
        const val = e.target.value;
        WM.inat?.setConfig({ selectMode: val });
        updateHint(val);
        const titles = {
          crosshair: '🎯 Выделение: Перекрестием (по умолчанию)',
          click: '👆 Выделение: Кликом пальцем / мышью',
          both: '🎯 + 👆 Выделение: Оба варианта разом'
        };
        if (WM.ui && WM.ui.showToast) WM.ui.showToast(titles[val] || 'Режим обновлён');
      });
    }

    const selBadgeMode = $('inat-badge-display-mode');
    const hintBadgeMode = $('inat-badge-display-mode-hint');
    if (selBadgeMode) {
      const updateBadgeHint = (val) => {
        if (!hintBadgeMode) return;
        const hints = {
          'full': 'Полный вид: названия и бейджи всегда видны целиком.',
          'auto-hide': 'Автоматически скрывать: метки сжаты в овалы и разворачиваются при наведении прицела или курсора.',
          'center-bubble': 'Автообласть по центру: карточки около центра экрана раскрываются и увеличиваются линзой.',
          'manual': 'Ручное: все плашки сжаты в овалы, открываются и закрываются кликом на стрелочку ›.'
        };
        hintBadgeMode.textContent = hints[val] || '';
      };

      selBadgeMode.addEventListener('change', (e) => {
        const val = e.target.value;
        WM.inat?.setConfig({ badgeDisplayMode: val });
        updateBadgeHint(val);
        const titles = {
          'full': '🏷️ Вид карточек: Полный',
          'auto-hide': '🏷️ Вид карточек: Авто-скрытие',
          'center-bubble': '🏷️ Вид карточек: Линза по центру',
          'manual': '🏷️ Вид карточек: Ручное'
        };
        if (WM.ui && WM.ui.showToast) WM.ui.showToast(titles[val] || 'Настройки обновлены');
      });
      updateBadgeHint(selBadgeMode.value);
    }



    $('inat-zoom-out-mode')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ zoomOutMode: e.target.value });
    });

    // 2. Тумблер плашки вверху экрана
    $('toggle-inat-show-badge')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ showBadge: e.target.checked });
    });

    // 3. Сегментированный переключатель поиска (На экране / Общий)
    document.querySelectorAll('#inat-search-type-segmented .inat-search-type-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#inat-search-type-segmented .inat-search-type-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        WM.inat?.setSearchType(btn.dataset.type);
      });
    });

    // 4. Поле поиска и автодополнение
    const queryInput = $('inat-filter-query');
    const clearBtn = $('inat-filter-query-clear');
    const autoWrap = $('inat-autocomplete-wrap');

    if (queryInput) {
      queryInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (autoWrap) autoWrap.hidden = true;
          executeSettingsSearch();
        }
      });
    }

    if (queryInput) {
      queryInput.addEventListener('input', (e) => {
        const val = e.target.value;
        if (clearBtn) clearBtn.hidden = !val.trim();
        WM.inat?.triggerSearchInput(val);
      });

      queryInput.addEventListener('focus', () => {
        if (queryInput.value.trim().length >= 2) {
          WM.inat?.triggerSearchInput(queryInput.value);
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (queryInput) {
          queryInput.value = '';
          clearBtn.hidden = true;
          if (autoWrap) autoWrap.hidden = true;
          WM.inat?.triggerSearchInput('');
          queryInput.focus();
        }
      });
    }

    // Скрытие подсказок при клике за пределами блока поиска
    document.addEventListener('click', (e) => {
      if (autoWrap && !autoWrap.hidden && !e.target.closest('.inat-search-box')) {
        autoWrap.hidden = true;
      }
    });

    // 5. Кнопка «Показать на карте»: центрирует, ставит зум 9 и скачивает данные
    $('btn-inat-filter-apply-map')?.addEventListener('click', () => {
      if (autoWrap) autoWrap.hidden = true;
      WM.inat?.applyFilterToMap();
    });

    // 6. Селекторы фильтров
    $('inat-filter-taxa')?.addEventListener('change', (e) => {
      const val = e.target.value;
      WM.inat?.setConfig({ taxa: val });
    });

    // Слушатель фенофаз растений
    

    // Слушатели стадий развития
    $('inat-filter-lifestage-insects')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ lifestageInsects: e.target.value });
    });

    $('inat-filter-lifestage-animals')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ lifestageAnimals: e.target.value });
    });

    // Кнопка открытия радара видов прямо из раздела
    $('btn-inat-open-suggest')?.addEventListener('click', () => {
      $('modal')?.classList.remove('open');
      WM.inat?.openSmartSuggestionsModal();
    });
    $('inat-filter-sort')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ sort: e.target.value });
    });
    $('inat-filter-season')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ season: e.target.value });
    });
    $('inat-filter-month')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ month: e.target.value });
    });
    $('inat-filter-quality')?.addEventListener('change', (e) => {
      WM.inat?.setConfig({ quality: e.target.value });
    });

    // 7. Чекбоксы параметров
    $('toggle-inat-wild')?.addEventListener('change', (e) => WM.inat?.setConfig({ wildOnly: e.target.checked }));
    $('toggle-inat-native')?.addEventListener('change', (e) => WM.inat?.setConfig({ nativeOnly: e.target.checked }));
    $('toggle-inat-threatened')?.addEventListener('change', (e) => WM.inat?.setConfig({ threatenedOnly: e.target.checked }));
    $('toggle-inat-photos')?.addEventListener('change', (e) => WM.inat?.setConfig({ photosOnly: e.target.checked }));

    // 8. Слайдер лимита
    const sliderLimit = $('inat-filter-limit');
    const valLimit = $('inat-filter-limit-val');
    if (sliderLimit) {
      sliderLimit.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        if (valLimit) valLimit.textContent = val;
        WM.inat?.setConfig({ limit: val });
      });
    }

    // 9. Кнопки обновления и экспорта
    $('btn-inat-refresh-now')?.addEventListener('click', () => {
      WM.inat?.refresh();
      showToast('🌿 Обновление наблюдений на экране…');
    });

    $('btn-inat-export-json')?.addEventListener('click', () => {
      WM.inat?.exportCurrentViewJson();
    });

    // 10. Токен
    $('btn-inat-token-toggle-eye')?.addEventListener('click', () => {
      const inp = $('inat-token-input');
      if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    $('btn-inat-token-save')?.addEventListener('click', () => {
      const inp = $('inat-token-input');
      if (inp) {
        WM.inat?.setToken(inp.value);
        showToast('🔑 Токен сохранён');
      }
    });

    $('btn-inat-token-clear')?.addEventListener('click', () => {
      WM.inat?.removeToken();
      showToast('🗑️ Токен удалён');
    });
  }

  function updateAndroidPermissionsUI() {
    const bridge = window.AndroidBridge;

    const applyState = (badge, btn, hasChecker, grantedText, askText) => {
      if (!badge) return;
      if (!bridge || !hasChecker) {
        badge.textContent = 'Недоступно (Web)';
        badge.style.background = 'var(--bg-secondary)';
        badge.style.color = 'var(--text-muted)';
        return;
      }
      try {
        const granted = !!hasChecker();
        if (granted) {
          badge.textContent = 'Разрешено ✓';
          badge.style.background = '#16a34a';
          badge.style.color = '#ffffff';
          if (btn) {
            btn.textContent = grantedText;
            btn.classList.remove('btn-primary');
            btn.classList.add('btn-secondary');
          }
        } else {
          badge.textContent = 'Не разрешено ⚠️';
          badge.style.background = '#f59e0b';
          badge.style.color = '#000000';
          if (btn) {
            btn.textContent = askText;
            btn.classList.add('btn-primary');
            btn.classList.remove('btn-secondary');
          }
        }
      } catch (e) {
        badge.textContent = 'Недоступно';
      }
    };

    applyState(
      $('badge-notif-perm-status'),
      $('btn-request-notif-perm'),
      bridge && bridge.hasNotificationPermission ? () => bridge.hasNotificationPermission() : null,
      '✅ Уведомления разрешены',
      '🔔 Разрешить уведомления'
    );

    applyState(
      $('badge-pdr-perm-status'),
      $('btn-request-pdr-perm'),
      bridge && bridge.hasActivityRecognitionPermission ? () => bridge.hasActivityRecognitionPermission() : null,
      '✅ Шагомер разрешён',
      '🔑 Разрешить доступ к шагомеру'
    );
  }

  function updateBatteryOptimizationUI() {
      const badge = $('badge-battery-opt-status');
      const btn = $('btn-request-battery-opt');
      if (!badge) return;

      if (!window.AndroidBridge || !window.AndroidBridge.isIgnoringBatteryOptimizations) {
        badge.textContent = 'Недоступно (Web)';
        badge.style.background = 'var(--bg-secondary)';
        badge.style.color = 'var(--text-muted)';
        return;
      }

      try {
        const isIgnoring = window.AndroidBridge.isIgnoringBatteryOptimizations();
        if (isIgnoring) {
          badge.textContent = 'Разрешено ✓';
          badge.style.background = '#16a34a';
          badge.style.color = '#ffffff';
          if (btn) {
            btn.textContent = '✅ Ограничения сняты';
            btn.classList.remove('btn-primary');
            btn.classList.add('btn-secondary');
          }
        } else {
          badge.textContent = 'Ограничено ⚠️';
          badge.style.background = '#f59e0b';
          badge.style.color = '#000000';
          if (btn) {
            btn.textContent = '⚡ Отключить оптимизацию батареи';
            btn.classList.add('btn-primary');
            btn.classList.remove('btn-secondary');
          }
        }
      } catch (e) {
        badge.textContent = 'Недоступно';
      }
    }

  function syncLangSwitchUI(activeLang) {
    const curLang = activeLang || (WM.i18n ? WM.i18n.lang : (localStorage.getItem('wm_lang') || 'ru'));
    document.querySelectorAll('#settings-lang-switch .lang-seg-btn').forEach(btn => {
      const isAct = btn.dataset.lang === curLang;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
  }

  // =========================================================================
  // МОДАЛЬНОЕ ОКНО СОЗДАНИЯ И РЕДАКТИРОВАНИЯ ОБЪЕКТА WIKIMAPIA (place.update)
  // =========================================================================
  let peState = null;
  let peCatTimer = null;
  let peCatReqSeq = 0;
  let peCatCache = { query: '', lang: 'ru', page: 1, found: 0, items: [], done: false };

  function peCleanupPhotos() {
    if (!peState || !Array.isArray(peState.photos)) return;
    peState.photos.forEach(ph => {
      if (ph && ph.previewUrl) {
        try { URL.revokeObjectURL(ph.previewUrl); } catch (e) {}
      }
    });
    peState.photos = [];
  }

  function setPeLoadingState({ lockForm = false, lockSubmit = false, statusHtml = '', statusClass = '', retryFn = null } = {}) {
    const statusEl = $('wm-pe-status');
    const submitBtn = $('wm-pe-submit');
    const fieldIds = [
      'wm-pe-title', 'wm-pe-description', 'wm-pe-is-building', 'wm-pe-lang',
      'wm-pe-wikipedia', 'wm-pe-website', 'wm-pe-street-name', 'wm-pe-building-number',
      'wm-pe-btn-streets', 'wm-pe-cat-search', 'wm-pe-btn-edit-poly', 'wm-pe-btn-pick-center'
    ];
    fieldIds.forEach(fid => {
      const node = $(fid);
      if (node) node.disabled = !!lockForm;
    });
    if (submitBtn) submitBtn.disabled = !!(lockForm || lockSubmit);
    if (statusEl) {
      statusEl.hidden = !statusHtml;
      statusEl.className = 'wm-upload-status' + (statusClass ? ' ' + statusClass : '');
      statusEl.innerHTML = statusHtml || '';
      if (typeof retryFn === 'function') {
        statusEl.append(' ', el('button', {
          type: 'button',
          class: 'wm-status-log-link',
          text: '🔄 Повторить',
          onclick: retryFn
        }));
      }
    }
  }

  function closePlaceEditor(syncHistory = true) {
    const modal = $('modal-wm-place-editor');
    const wasOpen = !!(modal && modal.classList.contains('open'));
    if (modal) modal.classList.remove('open');
    setPeLoadingState({ lockForm: false, lockSubmit: false, statusHtml: '' });
    peCleanupPhotos();
    peState = null;
    if (syncHistory && wasOpen) clearHistoryState('placeEditor');
  }

  function renderPeAuthSlot() {
    const slot = $('wm-pe-auth-slot');
    if (!slot) return;
    slot.innerHTML = '';
    const writeApi = WM.wmWrite;
    if (!writeApi) return;

    const isAuth = writeApi.isAuthenticated();
    const sess = writeApi.getSession();
    const bar = el('div', { class: 'wm-auth-bar' });
    if (isAuth) {
      bar.append(
        el('div', { class: 'wm-auth-bar-info' },
          el('span', { class: 'wm-auth-bar-user', text: `👤 ${sess.username || ('uid ' + sess.uid)}` }),
          el('small', { class: 'wm-auth-bar-sub', text: 'Авторизация активна' })
        ),
        el('button', {
          type: 'button',
          class: 'btn btn-danger-outline wm-auth-mini-btn',
          text: 'Выйти',
          onclick: () => {
            writeApi.clearSession();
            renderPeAuthSlot();
          }
        })
      );
    } else {
      bar.append(
        el('div', { class: 'wm-auth-bar-info' },
          el('span', { class: 'wm-auth-bar-user', text: '🔐 Требуется вход в Wikimapia' }),
          el('small', { class: 'wm-auth-bar-sub', text: 'Войдите сейчас или при нажатии «Сохранить»' })
        ),
        el('button', {
          type: 'button',
          class: 'btn btn-primary wm-auth-mini-btn',
          text: 'Войти',
          onclick: () => writeApi.openLoginModal(() => renderPeAuthSlot())
        })
      );
    }
    slot.append(bar);
  }

  function renderPeGeometryUI() {
    if (!peState) return;
    const badge = $('wm-pe-geom-badge');
    const info = $('wm-pe-geom-info');
    const tabParent = $('wm-pe-geom-tab-parent');
    const btnEditPoly = $('wm-pe-btn-edit-poly');
    const btnPickCenter = $('wm-pe-btn-pick-center');

    if (tabParent) tabParent.hidden = !(peState.parentId > 0);
    document.querySelectorAll('#wm-pe-geom-tabs .wm-pe-geom-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.geom === peState.geomType);
    });

    if (peState.geomType === 'polygon') {
      const n = Array.isArray(peState.polygon) ? peState.polygon.length : 0;
      if (badge) badge.textContent = n >= 3 ? `⬠ ${n} точек` : 'Не задан';
      if (info) {
        if (n >= 3) {
          let sLat = 0, sLng = 0;
          peState.polygon.forEach(p => { sLat += Number(p.lat); sLng += Number(p.lng); });
          info.textContent = `Контур: ${n} вершин · Центр: ${(sLat / n).toFixed(5)}, ${(sLng / n).toFixed(5)}`;
        } else {
          info.textContent = 'Контур не задан (нажмите «Нарисовать / править контур»).';
        }
      }
      if (btnEditPoly) btnEditPoly.hidden = false;
      if (btnPickCenter) btnPickCenter.hidden = true;
    } else if (peState.geomType === 'point') {
      const hasPt = isFinite(peState.lat) && isFinite(peState.lon);
      if (badge) badge.textContent = hasPt ? '📍 Точка' : 'Не задана';
      if (info) {
        info.textContent = hasPt
          ? `Точка (point): ${peState.lat.toFixed(6)}, ${peState.lon.toFixed(6)}`
          : 'Укажите точку на карте или из центра экрана';
      }
      if (btnEditPoly) btnEditPoly.hidden = false;
      if (btnPickCenter) {
        btnPickCenter.hidden = false;
        btnPickCenter.textContent = '📍 Указать на карте';
      }
    } else if (peState.geomType === 'parent') {
      if (badge) badge.textContent = `🏢 #${peState.parentId}`;
      if (info) {
        info.textContent = `Дочерний объект внутри: ${peState.parentTitle || ('#' + peState.parentId)}`;
      }
      if (btnEditPoly) btnEditPoly.hidden = false;
      if (btnPickCenter) {
        btnPickCenter.hidden = false;
        btnPickCenter.textContent = '📍 Указать на карте';
      }
    }
  }

  function renderPeTagsChips() {
    const wrap = $('wm-pe-tags-chips');
    if (!wrap || !peState) return;
    wrap.innerHTML = '';
    if (!peState.tags.length) {
      wrap.innerHTML = '<span style="font-size:11px; color:var(--text-muted);">Категории не выбраны</span>';
      return;
    }
    peState.tags.forEach((t, idx) => {
      const chip = el('span', { class: 'wm-poly-tag-chip' },
        el('span', { text: `🏷️ ${t.title || ('#' + t.id)}` }),
        t.id ? el('small', { text: ` #${t.id}` }) : null,
        el('button', {
          type: 'button',
          class: 'wm-poly-tag-del',
          title: 'Удалить',
          text: '✕',
          onclick: () => {
            peState.tags.splice(idx, 1);
            if (peState.dirty) peState.dirty.tags = true;
            renderPeTagsChips();
            renderPeCategoryList();
          }
        })
      );
      wrap.append(chip);
    });
  }

  function renderPeCategoryList() {
    const listEl = $('wm-pe-cat-list');
    if (!listEl || !peState) return;
    const prevScroll = listEl.scrollTop;
    listEl.innerHTML = '';

    if (peCatCache.loading && !peCatCache.items.length) {
      listEl.append(el('div', { class: 'wm-poly-cat-status', text: '⏳ Поиск категорий на Wikimapia…' }));
      return;
    }
    if (peCatCache.error && !peCatCache.items.length) {
      listEl.append(el('div', { class: 'wm-poly-cat-status error', text: `⚠️ ${peCatCache.error}` }));
      return;
    }
    if (!peCatCache.items.length) {
      listEl.append(el('div', { class: 'wm-poly-cat-status', text: 'Категории не найдены' }));
      return;
    }

    peCatCache.items.forEach(cat => {
      const isSelected = peState.tags.some(t =>
        (cat.id && t.id && Number(cat.id) === Number(t.id)) ||
        (cat.title && t.title && cat.title.toLowerCase() === t.title.toLowerCase())
      );
      const row = el('button', {
        type: 'button',
        class: 'wm-poly-cat-item' + (isSelected ? ' selected' : ''),
        onclick: () => {
          const idx = peState.tags.findIndex(t =>
            (cat.id && t.id && Number(cat.id) === Number(t.id)) ||
            (cat.title && t.title && cat.title.toLowerCase() === t.title.toLowerCase())
          );
          if (idx !== -1) {
            peState.tags.splice(idx, 1);
          } else {
            peState.tags.push({ id: Number(cat.id) || null, title: cat.title });
          }
          if (peState.dirty) peState.dirty.tags = true;
          renderPeTagsChips();
          renderPeCategoryList();
        }
      },
        el('span', { class: 'wm-poly-cat-item-left' },
          el('span', { class: 'wm-poly-cat-chk', text: isSelected ? '☑️' : '⬜' }),
          cat.icon ? attachWmImgFallback(el('img', { class: 'wm-poly-cat-icon', src: getWmPhotoUrl(cat.icon), alt: '', loading: 'lazy' }), cat.icon) : null,
          el('span', { class: 'wm-poly-cat-item-title', text: cat.title })
        ),
        el('span', { class: 'wm-poly-cat-item-right' },
          cat.amount ? el('span', { class: 'wm-poly-cat-amount', text: String(cat.amount) }) : null,
          cat.id ? el('span', { class: 'wm-poly-cat-item-id', text: `#${cat.id}` }) : null
        )
      );
      listEl.append(row);
    });

    if (!peCatCache.done) {
      const moreBtn = el('button', {
        type: 'button',
        class: 'wm-poly-cat-more-btn',
        disabled: !!peCatCache.loadingMore,
        text: peCatCache.loadingMore
          ? '⏳ Загрузка…'
          : `⬇️ Загрузить ещё (${peCatCache.items.length} из ${peCatCache.found})`,
        onclick: () => loadPeCategories(peCatCache.query, peCatCache.page + 1, true)
      });
      listEl.append(moreBtn);
    }
    listEl.scrollTop = prevScroll;
  }

  async function loadPeCategories(query, page = 1, append = false) {
    if (!peState || !WM.api || typeof WM.api.getCategories !== 'function') return;
    const q = String(query || '').trim();
    const lang = peState.language || 'ru';
    const seq = ++peCatReqSeq;

    if (!append) {
      peCatCache = { query: q, lang, page: 1, found: 0, items: [], done: false, loading: true, loadingMore: false, error: '' };
    } else {
      peCatCache.loadingMore = true;
      peCatCache.error = '';
    }
    renderPeCategoryList();

    try {
      const res = await WM.api.getCategories(q, page, lang);
      if (seq !== peCatReqSeq || !peState) return;
      const incoming = Array.isArray(res && res.categories) ? res.categories : [];
      const merged = append ? [...peCatCache.items] : [];
      const seen = new Set(merged.map(c => c.id || c.title));
      incoming.forEach(c => {
        const key = c.id || c.title;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(c);
        }
      });
      const found = Number(res && res.found) || merged.length;
      peCatCache = {
        query: q,
        lang,
        page,
        found,
        items: merged,
        done: merged.length >= found || incoming.length === 0,
        loading: false,
        loadingMore: false,
        error: ''
      };
    } catch (err) {
      if (seq !== peCatReqSeq || !peState) return;
      peCatCache.loading = false;
      peCatCache.loadingMore = false;
      peCatCache.error = (err && err.message) ? err.message : 'Ошибка загрузки категорий';
    }
    renderPeCategoryList();
  }

  function renderPePhotosGrid() {
    const grid = $('wm-pe-photos-grid');
    if (!grid || !peState) return;
    grid.innerHTML = '';
    if (!peState.photos.length) {
      grid.innerHTML = '<span style="font-size:11px; color:var(--text-muted); grid-column: 1 / -1;">Фотографии не выбраны</span>';
      return;
    }
    peState.photos.forEach((ph, idx) => {
      const card = el('div', { class: 'wm-poly-photo-item' },
        el('img', { src: ph.previewUrl, alt: ph.name || 'Фото' }),
        el('span', { class: 'wm-poly-photo-badge', text: `${Math.round((ph.file.size || 0) / 1024)} КБ` }),
        el('button', {
          type: 'button',
          class: 'wm-poly-photo-del',
          title: 'Удалить',
          text: '✕',
          onclick: () => {
            if (ph.previewUrl) {
              try { URL.revokeObjectURL(ph.previewUrl); } catch (e) {}
            }
            peState.photos.splice(idx, 1);
            renderPePhotosGrid();
          }
        })
      );
      grid.append(card);
    });
  }

  function getPeReferenceLatLon() {
    if (!peState) {
      const c = WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
      return { lat: c.lat, lon: c.lng };
    }
    if (peState.geomType === 'polygon' && Array.isArray(peState.polygon) && peState.polygon.length >= 3) {
      let sLat = 0, sLng = 0;
      peState.polygon.forEach(p => { sLat += Number(p.lat); sLng += Number(p.lng); });
      return { lat: sLat / peState.polygon.length, lon: sLng / peState.polygon.length };
    }
    if (isFinite(peState.lat) && isFinite(peState.lon)) {
      return { lat: peState.lat, lon: peState.lon };
    }
    const c = WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
    return { lat: c.lat, lon: c.lng };
  }

  async function submitPlaceEditor() {
    if (!peState || !WM.wmWrite) return;
    if (!WM.wmWrite.isAuthenticated()) {
      WM.wmWrite.openLoginModal(() => submitPlaceEditor());
      return;
    }

    if (peState.mode === 'edit' && (!peState.detailReady || peState.detailRefreshing)) {
      showToast(peState.detailRefreshing
        ? '⏳ Дождитесь завершения загрузки данных объекта'
        : '⚠️ Данные объекта не загружены — сохранение заблокировано');
      return;
    }

    const title = ($('wm-pe-title')?.value || '').trim();
    const description = $('wm-pe-description')?.value || '';
    const streetName = ($('wm-pe-street-name')?.value || '').trim();
    const streetId = ($('wm-pe-street-id')?.value || '').trim();
    const buildingNumber = ($('wm-pe-building-number')?.value || '').trim();
    const isBuilding = !!$('wm-pe-is-building')?.checked;
    const language = $('wm-pe-lang')?.value || peState.language || 'ru';
    const wikipedia = ($('wm-pe-wikipedia')?.value || '').trim();
    const website = ($('wm-pe-website')?.value || '').trim();

    const statusEl = $('wm-pe-status');
    const submitBtn = $('wm-pe-submit');
    const cancelBtn = $('wm-pe-cancel');
    const editPolyBtn = $('wm-pe-btn-edit-poly');
    const pickCenterBtn = $('wm-pe-btn-pick-center');
    const addPhotoBtn = $('wm-pe-btn-add-photo');
    let busyTimerId = 0;
    let curBusyMsg = '';
    const busyStartAt = Date.now();

    const setStatus = (msg, mode = false) => {
      if (!statusEl) return;
      const cls = mode === 'info' ? ' is-info' : (mode ? ' error' : '');
      statusEl.hidden = !msg;
      statusEl.className = 'wm-upload-status' + cls;
      statusEl.textContent = msg ? ((mode === true || mode === 'info') ? `${msg} ` : msg) : '';
      if ((mode === true || mode === 'info') && msg && WM.wmWrite && WM.wmWrite.openLogModal) {
        statusEl.append(el('button', {
          type: 'button',
          class: 'wm-status-log-link',
          text: '📋 Логи',
          onclick: () => WM.wmWrite.openLogModal()
        }));
      }
    };

    const paintBusyStatus = (btnText = null) => {
      const sec = Math.floor((Date.now() - busyStartAt) / 1000);
      const cleanMsg = String(curBusyMsg || '').replace(/^⏳\s*/, '');
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.className = 'wm-upload-status is-busy';
        statusEl.innerHTML = `<span class="wm-inline-spinner"></span><span>${escapeHtml(cleanMsg)}${sec > 0 ? ` (${sec} с)` : ''}</span>`;
      }
      if (submitBtn && btnText) {
        submitBtn.innerHTML = `<span class="wm-inline-spinner"></span><span>${escapeHtml(btnText)}</span>`;
      }
    };

    const setBusyStage = (msg, btnText = null) => {
      curBusyMsg = msg;
      paintBusyStatus(btnText);
    };

    if (!title) {
      setStatus('⚠️ Введите название объекта', true);
      $('wm-pe-title')?.focus();
      return;
    }
    if (peState.geomType === 'polygon' && (!Array.isArray(peState.polygon) || peState.polygon.length < 3)) {
      setStatus('⚠️ Укажите контур (минимум 3 точки) или выберите режим «Точка (пин)»', true);
      return;
    }
    if (peState.geomType === 'point' && (!isFinite(peState.lat) || !isFinite(peState.lon))) {
      setStatus('⚠️ Укажите координаты точки', true);
      return;
    }
    if (peState.geomType === 'parent' && !(peState.parentId > 0)) {
      setStatus('⚠️ Не указан родительский объект', true);
      return;
    }

    const curTagsIds = peState.tags.map(t => Number(t.id)).filter(n => isFinite(n) && n > 0);
    const curTagsSig = peState.tags.map(t => `${t.id ?? ''}:${String(t.title || '').trim()}`).sort().join('|');
    const pre = peState.preEdit || {};

    const titleChanged = peState.mode !== 'edit' || title !== String(pre.title || '').trim();
    const descChanged = peState.mode !== 'edit' || description !== String(pre.description || '');
    const isBuildingChanged = peState.mode !== 'edit' || (isBuilding ? 1 : 0) !== (pre.is_building ? 1 : 0);
    const wikiChanged = peState.mode !== 'edit' || wikipedia !== String(pre.wikipedia || '').trim();
    const websiteChanged = peState.mode !== 'edit' || website !== String(pre.website || '').trim();
    const tagsChanged = peState.mode !== 'edit' || curTagsSig !== String(pre.tagsSig || '');
    const addressChanged = peState.mode !== 'edit' ||
      streetName !== String(pre.street || '').trim() ||
      streetId !== String(pre.street_id || '').trim() ||
      buildingNumber !== String(pre.housenumber || '').trim();
    const polyChanged = !!peState.polygonModified;
    const geomChanged = !!peState.geometryModified;
    const hasAttrChanges = titleChanged || descChanged || isBuildingChanged || wikiChanged || websiteChanged || tagsChanged || addressChanged;

    if (peState.mode === 'edit' && !hasAttrChanges && !polyChanged && !geomChanged && peState.photos.length === 0) {
      setStatus('ℹ️ Изменений не обнаружено', 'info');
      showToast('Изменений не обнаружено');
      return;
    }

    if (
      peState.mode === 'edit' &&
      hasAttrChanges &&
      navigator.onLine !== false &&
      WM.api &&
      typeof WM.api.place === 'function' &&
      typeof WM.api.getPlaceCacheAge === 'function' &&
      WM.api.getPlaceCacheAge(peState.placeId, language) > 60000
    ) {
      try {
        const latest = await WM.api.place(peState.placeId, language, true);
        if (latest && latest.id != null) {
          const lAddr = extractLocAddress(latest.location || {});
          const lTagsSig = extractDetailTags(latest.tags || latest.categories || [])
            .map(t => `${t.id ?? ''}:${String(t.title || '').trim()}`)
            .sort()
            .join('|');
          const conflicts = [];
          if (titleChanged && String(latest.title || '').trim() !== String(pre.title || '').trim()) conflicts.push('Название');
          if (descChanged && String(latest.description || '') !== String(pre.description || '')) conflicts.push('Описание');
          if (tagsChanged && lTagsSig !== String(pre.tagsSig || '')) conflicts.push('Категории');
          if (wikiChanged && String(latest.wikipedia || '').trim() !== String(pre.wikipedia || '').trim()) conflicts.push('Википедия');
          if (websiteChanged && extractDetailWebsite(latest) !== String(pre.website || '').trim()) conflicts.push('Веб-сайт');
          if (addressChanged && (
            lAddr.streetName !== String(pre.street || '').trim() ||
            lAddr.buildingNumber !== String(pre.housenumber || '').trim()
          )) conflicts.push('Адрес');
          if (conflicts.length > 0) {
            const proceed = confirm(
              `Пока вы редактировали объект, на сервере Wikimapia обновились поля: ${conflicts.join(', ')}.\n\nПерезаписать их вашими значениями?`
            );
            if (!proceed) return;
          }
        }
      } catch (e) {}
    }

    const payload = {
      place_id: peState.mode === 'edit' ? peState.placeId : 0,
      language,
      polygonModified: polyChanged,
      geometryModified: geomChanged
    };

    if (peState.mode !== 'edit') {
      payload.title = title;
      payload.description = description;
      payload.is_building = isBuilding ? 1 : 0;
      payload.tags_ids = curTagsIds;
      payload.street_id = streetId;
      payload.street_name = streetName;
      payload.building_number = buildingNumber;
      payload.wikipedia = wikipedia;
      if (website) payload.website = website;
    } else {
      if (titleChanged) payload.title = title;
      else payload._fallbackTitle = title;

      if (descChanged) payload.description = description;
      if (isBuildingChanged) payload.is_building = isBuilding ? 1 : 0;
      if (wikiChanged) payload.wikipedia = wikipedia;
      if (websiteChanged) payload.website = website;
      if (tagsChanged) {
        payload.tags_ids = curTagsIds;
        if (curTagsIds.length === 0) payload.clear_tags = true;
      }
      if (addressChanged) {
        payload.street_id = streetId;
        payload.street_name = streetName;
        payload.building_number = buildingNumber;
        if ((pre.street_id || pre.street || pre.housenumber) && !streetId && !streetName && !buildingNumber) {
          payload.clear_address = true;
        }
      }
      if (!hasAttrChanges && (polyChanged || geomChanged)) {
        payload.geometryOnly = true;
      }
    }

    if (peState.parentId > 0 && (peState.mode !== 'edit' || Number(peState.parentId) !== Number(pre.parent_id || 0))) {
      payload.parent_id = Number(peState.parentId);
    }

    if (peState.geomType === 'polygon') {
      if (peState.mode !== 'edit' || polyChanged) {
        payload.polygon = peState.polygon.map(p => ({ lat: Number(p.lat), lng: Number(p.lng) }));
      }
    } else if (peState.geomType === 'point') {
      if (peState.mode !== 'edit' || geomChanged) {
        payload.point = [Number(peState.lat), Number(peState.lon)];
      }
    } else if (peState.geomType === 'parent') {
      if (peState.mode !== 'edit' || Number(peState.parentId) !== Number(pre.parent_id || 0)) {
        payload.parent_id = Number(peState.parentId);
      }
      if (peState.mode !== 'edit' || polyChanged || geomChanged) {
        if (Array.isArray(peState.polygon) && peState.polygon.length >= 3) {
          payload.polygon = peState.polygon.map(p => ({ lat: Number(p.lat), lng: Number(p.lng) }));
        } else if (geomChanged && isFinite(peState.lat) && isFinite(peState.lon)) {
          payload.point = [Number(peState.lat), Number(peState.lon)];
        }
      }
    }

    const origSubmitText = submitBtn ? submitBtn.textContent : 'Сохранить';
    let nextSubmitText = origSubmitText;

    const lockPeControls = (locked) => {
      if (submitBtn) {
        submitBtn.disabled = locked;
        submitBtn.classList.toggle('is-busy', locked);
      }
      if (cancelBtn) cancelBtn.disabled = locked;
      if (editPolyBtn) editPolyBtn.disabled = locked;
      if (pickCenterBtn) pickCenterBtn.disabled = locked;
      if (addPhotoBtn) addPhotoBtn.disabled = locked;
    };

    const finalizeSavedPlace = async (saveRes) => {
      const savedId = Number(saveRes && saveRes.id) || peState.placeId;
      let uploadedCount = 0;

      let uploadedPhotos = [];
      if (savedId > 0 && peState.photos.length > 0) {
        const files = peState.photos.map(p => p.file);
        const upRes = await WM.wmWrite.upload_photos(savedId, files, (prog) => {
          if (prog.phase === 'uploading') {
            setBusyStage(
              `Объект #${savedId} сохранён. Сжатие и загрузка фото ${prog.index + 1}/${prog.total}…`,
              `Фото ${prog.index + 1}/${prog.total}…`
            );
          }
        });
        uploadedCount = upRes.uploaded.length;
        upRes.uploaded.forEach(u => {
          if (Array.isArray(u.res)) uploadedPhotos.push(...u.res);
          else if (u.res) uploadedPhotos.push(u.res);
        });
        if (upRes.errors.length > 0 && uploadedCount === 0) {
          throw upRes.errors[0].error;
        }
      }

      if (savedId > 0) {
        const normSavedId = (WM.cache && WM.cache.normId) ? WM.cache.normId(savedId) : Number(savedId);
        const editedPoly = (peState.geomType === 'polygon' || (peState.geomType === 'parent' && Array.isArray(peState.polygon) && peState.polygon.length >= 3))
          ? peState.polygon
          : null;
        const shouldPreferLocalPoly = !!(editedPoly && (peState.mode !== 'edit' || peState.polygonModified));

        const sess = WM.wmWrite.getSession ? WM.wmWrite.getSession() : {};
        const normalizedUploadedPhotos = uploadedPhotos.map(ph => ({
          ...ph,
          user_name: ph.user_name || sess.username || '',
          time: ph.time || Math.floor(Date.now() / 1000)
        }));
        const tagsList = peState.tags.map(t => ({ id: t.id, title: t.title }));
        const localPatch = {
          title,
          description,
          is_building: isBuilding ? 1 : 0,
          wikipedia,
          website,
          tags: tagsList,
          tagsSig: tagsList.map(t => `${t.id ?? ''}:${String(t.title || '').trim()}`).sort().join('|'),
          location: {
            street: streetName,
            street_id: streetId,
            housenumber: buildingNumber,
            building_number: buildingNumber
          }
        };

        const baseDetail = (peState.baseDetail && typeof peState.baseDetail === 'object')
          ? { ...peState.baseDetail }
          : { id: normSavedId };
        const baseLoc = (baseDetail.location && typeof baseDetail.location === 'object')
          ? { ...baseDetail.location }
          : {};
        const basePhotos = list(baseDetail.photos);
        const existingPhotoIds = new Set(basePhotos.map(p => p && p.id != null ? String(p.id) : '').filter(Boolean));
        const newPhotosToPrepend = normalizedUploadedPhotos.filter(p => !p.id || !existingPhotoIds.has(String(p.id)));

        const optimisticDetail = {
          ...baseDetail,
          id: normSavedId,
          title,
          description,
          language_iso: language,
          is_building: isBuilding ? 1 : 0,
          wikipedia,
          website,
          tags: tagsList,
          location: {
            ...baseLoc,
            street: streetName,
            street_id: streetId,
            housenumber: buildingNumber,
            building_number: buildingNumber
          },
          photos: [...newPhotosToPrepend, ...basePhotos]
        };
        if (editedPoly && editedPoly.length >= 3) {
          const wmPoly = editedPoly.map(p => ({ y: Number(p.lat), x: Number(p.lng) }));
          optimisticDetail.polygon = wmPoly;
          optimisticDetail.location.polygon = wmPoly;
        }

        if (WM.api) {
          if (WM.api.invalidatePlace) WM.api.invalidatePlace(normSavedId);
          if (WM.api.setLocalOverride) {
            WM.api.setLocalOverride(normSavedId, language, {
              placePatch: localPatch,
              preEdit: peState.preEdit,
              addedPhotos: normalizedUploadedPhotos
            });
          }
          if (WM.api.primePlaceCache) {
            WM.api.primePlaceCache(normSavedId, language, optimisticDetail);
          }
        }

        let finalDetail = optimisticDetail;
        let finalFallbackPts = editedPoly;
        let finalPreferFallback = shouldPreferLocalPoly;

        if (peState.mode === 'create' && !editedPoly) {
          setBusyStage(`Получение геометрии объекта #${normSavedId}…`, 'Обновление…');
          if (WM.api && WM.api.place) {
            try {
              const fresh = await WM.api.place(normSavedId, language, true);
              if (fresh) finalDetail = fresh;
            } catch (err) {}
          }
          const hasServerPoly = !!(finalDetail && (
            (Array.isArray(finalDetail.polygon) && finalDetail.polygon.length >= 3) ||
            (finalDetail.location && Array.isArray(finalDetail.location.polygon) && finalDetail.location.polygon.length >= 3)
          ));
          if (!hasServerPoly && isFinite(peState.lat) && isFinite(peState.lon)) {
            const dLat = 0.00008;
            const dLon = dLat / Math.max(0.2, Math.cos(peState.lat * Math.PI / 180));
            finalFallbackPts = [
              { lat: peState.lat - dLat, lng: peState.lon - dLon },
              { lat: peState.lat - dLat, lng: peState.lon + dLon },
              { lat: peState.lat + dLat, lng: peState.lon + dLon },
              { lat: peState.lat + dLat, lng: peState.lon - dLon }
            ];
            finalPreferFallback = false;
          }
        }

        const applySyncedToApp = (detailObj, fallbackPoly, preferFallback) => {
          let upserted = null;
          if (WM.cache && WM.cache.upsertPlaceFromDetail) {
            upserted = WM.cache.upsertPlaceFromDetail(normSavedId, detailObj, fallbackPoly, {
              preferFallbackPts: preferFallback,
              lang: language,
              isLocalEdit: true
            });
          }
          const curObjId = cur && cur.obj ? ((WM.cache && WM.cache.normId) ? WM.cache.normId(cur.obj.id) : cur.obj.id) : null;
          if (cur && cur.obj && curObjId === normSavedId) {
            if (upserted) cur.obj = upserted;
            else cur.obj.title = detailObj.title || title;
            cur.detail = detailObj;
            cur.lang = language;
            cur.loadingLang = null;
            cur.availableLanguages = extractAvailableLanguages(detailObj, language);
            syncOpenSheetAltsAndTitle();
            renderLangsUI();
            renderBody();
            if (WM.view && WM.view.setSelected) {
              WM.view.setSelected(cur.obj);
            }
          }
          if (WM.view) {
            if (typeof WM.view.refreshObjectGeometry === 'function') {
              WM.view.refreshObjectGeometry(normSavedId);
            } else if (typeof WM.view.render === 'function') {
              WM.view.render();
            }
          }
          if (WM.picker && typeof WM.picker.refresh === 'function') {
            WM.picker.refresh();
          }
          if ($('modal-objects-list')?.classList.contains('open')) {
            renderObjectsList(lastObjectsSearchQuery);
          }
        };

        applySyncedToApp(finalDetail, finalFallbackPts, finalPreferFallback);

        if (peState.sourcePolyId && WM.polygons && typeof WM.polygons.updateMeta === 'function') {
          WM.polygons.updateMeta(peState.sourcePolyId, { wmPlaceId: normSavedId });
        }

        if ((peState.mode === 'edit' || editedPoly) && WM.api && WM.api.place) {
          WM.api.place(normSavedId, language, true).then(fresh => {
            if (fresh) {
              applySyncedToApp(fresh, editedPoly, shouldPreferLocalPoly);
            }
          }).catch(() => {});
        }
      }

      showToast(
        peState.mode === 'edit'
          ? `✅ Объект #${savedId} обновлён${uploadedCount ? ` (+${uploadedCount} фото)` : ''}`
          : `✅ Создан объект #${savedId}${uploadedCount ? ` (+${uploadedCount} фото)` : ''}`,
        2800
      );
      closePlaceEditor(true);
    };

    const showTimeoutInfoBanner = (msgText) => {
      if (!statusEl) return;
      statusEl.hidden = false;
      statusEl.className = 'wm-upload-status is-info';
      statusEl.textContent = `⏳ ${msgText} `;
      if (WM.wmWrite && typeof WM.wmWrite.verifyPlaceUpdateAfterTimeout === 'function') {
        statusEl.append(el('button', {
          type: 'button',
          class: 'wm-status-log-link',
          text: '🔍 Проверить появление',
          onclick: async () => {
            if (!peState) return;
            lockPeControls(true);
            clearInterval(busyTimerId);
            setBusyStage('Поиск созданного объекта на сервере Wikimapia…', 'Проверка…');
            busyTimerId = setInterval(() => paintBusyStatus(null), 1000);
            try {
              const recovered = await WM.wmWrite.verifyPlaceUpdateAfterTimeout({
                isEdit: peState.mode === 'edit',
                placeId: peState.placeId,
                title,
                description,
                polygon: peState.polygon,
                point: (peState.geomType !== 'polygon' && isFinite(peState.lat) && isFinite(peState.lon)) ? [peState.lat, peState.lon] : null,
                parentId: peState.parentId,
                language,
                immediateFirst: true,
                onVerifyProgress: ({ attempt, total }) => {
                  setBusyStage(`Поиск объекта на сервере Wikimapia (${attempt}/${total})…`, `Проверка ${attempt}/${total}…`);
                }
              });
              if (recovered) {
                await finalizeSavedPlace(recovered);
              } else {
                showTimeoutInfoBanner('Объект пока не появился в поиске/карте (индекс Wikimapia обновляется с задержкой). Подождите 10–20 сек и проверьте снова или посмотрите профиль.');
                showToast('ℹ️ Объект пока не виден в индексе карты', 2600);
              }
            } catch (verErr) {
              showTimeoutInfoBanner((verErr && verErr.message) || 'Не удалось проверить статус на сервере');
            } finally {
              clearInterval(busyTimerId);
              busyTimerId = 0;
              lockPeControls(false);
              if (submitBtn) submitBtn.textContent = nextSubmitText;
            }
          }
        }));
      }
      if (WM.wmWrite && WM.wmWrite.openLogModal) {
        statusEl.append(' ', el('button', {
          type: 'button',
          class: 'wm-status-log-link',
          text: '📋 Логи',
          onclick: () => WM.wmWrite.openLogModal()
        }));
      }
    };

    lockPeControls(true);

    setBusyStage(
      peState.mode === 'edit' ? 'Отправка изменений на сервер Wikimapia…' : 'Создание объекта на сервере Wikimapia…',
      peState.mode === 'edit' ? 'Сохранение…' : 'Создание…'
    );
    busyTimerId = setInterval(() => paintBusyStatus(null), 1000);

    try {
      const saveOpts = {
        onVerifyProgress: ({ attempt, total }) => {
          setBusyStage(
            `Сервер долго отвечает — проверяем, сохранился ли объект (${attempt}/${total})…`,
            `Проверка ${attempt}/${total}…`
          );
        }
      };
      const skipEditCall = peState.mode === 'edit' && !hasAttrChanges && !polyChanged && !geomChanged && peState.photos.length > 0;
      const saveRes = skipEditCall
        ? { id: peState.placeId, code: 20 }
        : ((peState.mode === 'edit' && peState.placeId > 0)
            ? await WM.wmWrite.edit_place(peState.placeId, payload, saveOpts)
            : await WM.wmWrite.create_place(payload, saveOpts));

      await finalizeSavedPlace(saveRes);
    } catch (err) {
      clearInterval(busyTimerId);
      busyTimerId = 0;
      if (err && err.isTimeout) {
        nextSubmitText = 'Отправить повторно';
        showTimeoutInfoBanner(err.message || 'Сервер отвечает слишком долго — проверьте карту перед повторной отправкой.');
        showToast('⏳ Сервер долго отвечает — объект мог уже создаться', 3500);
        setTimeout(() => {
          if (WM.loader && typeof WM.loader.loadVisibleNow === 'function') {
            WM.loader.loadVisibleNow();
          }
        }, 12000);
      } else {
        setStatus(`ℹ️ ${err.message || err}`, true);
        showToast(`ℹ️ ${err.message || 'Не удалось сохранить'}`, 3000);
        if (err && err.authError) {
          WM.wmWrite.openLoginModal(() => renderPeAuthSlot());
        }
      }
    } finally {
      if (busyTimerId) clearInterval(busyTimerId);
      lockPeControls(false);
      if (submitBtn) {
        submitBtn.textContent = nextSubmitText;
      }
    }
  }

  function initPlaceEditor() {
    const modal = $('modal-wm-place-editor');
    if (!modal || modal._peWired) return;
    modal._peWired = true;

    const statusEl = $('wm-pe-status');
    const actionsEl = modal.querySelector('.modal-actions');
    if (statusEl && actionsEl && statusEl.closest('.modal-content-scroll')) {
      actionsEl.parentNode.insertBefore(statusEl, actionsEl);
    }

    $('wm-pe-x')?.addEventListener('click', () => closePlaceEditor(true));
    $('wm-pe-cancel')?.addEventListener('click', () => closePlaceEditor(true));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closePlaceEditor(true);
    });

    $('wm-pe-open-logs')?.addEventListener('click', () => {
      if (WM.wmWrite && WM.wmWrite.openLogModal) WM.wmWrite.openLogModal();
    });

    $('wm-pe-submit')?.addEventListener('click', submitPlaceEditor);

    $('wm-pe-description')?.addEventListener('input', (e) => {
      const cnt = $('wm-pe-desc-count');
      if (cnt) cnt.textContent = String((e.target.value || '').length);
      if (peState && peState.dirty) peState.dirty.description = true;
    });

    $('wm-pe-title')?.addEventListener('input', () => {
      if (peState && peState.dirty) peState.dirty.title = true;
    });
    $('wm-pe-is-building')?.addEventListener('change', () => {
      if (peState && peState.dirty) peState.dirty.isBuilding = true;
    });
    const wikiInput = $('wm-pe-wikipedia');
    if (wikiInput && !$('wm-pe-website')) {
      const wikiGroup = wikiInput.closest('.field-group, .form-group, label') || wikiInput.parentElement;
      if (wikiGroup && wikiGroup.parentNode) {
        const siteGroup = el('div', { class: wikiGroup.className || 'field-group', style: 'margin-top: 8px;' },
          el('label', { for: 'wm-pe-website', style: 'display:block; font-size:12px; font-weight:600; margin-bottom:4px;', text: '🌐 Веб-сайт (необязательно)' }),
          el('input', { id: 'wm-pe-website', type: 'url', class: wikiInput.className || 'styled-input', placeholder: 'https://example.com' })
        );
        wikiGroup.parentNode.insertBefore(siteGroup, wikiGroup.nextSibling);
      }
    }

    $('wm-pe-wikipedia')?.addEventListener('input', () => {
      if (peState && peState.dirty) peState.dirty.wikipedia = true;
    });
    $('wm-pe-website')?.addEventListener('input', () => {
      if (peState && peState.dirty) peState.dirty.website = true;
    });
    $('wm-pe-building-number')?.addEventListener('input', () => {
      if (peState && peState.dirty) peState.dirty.address = true;
    });

    $('wm-pe-lang')?.addEventListener('change', (e) => {
      if (!peState) return;
      peState.language = e.target.value || 'ru';
      loadPeCategories($('wm-pe-cat-search')?.value || '', 1, false);
      if (peState.mode === 'edit' && peState.placeId > 0) {
        refreshPeDetailFromServer(peState.language);
      }
    });

    document.querySelectorAll('#wm-pe-geom-tabs .wm-pe-geom-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!peState) return;
        if (peState.geomType !== btn.dataset.geom) {
          peState.geometryModified = true;
        }
        peState.geomType = btn.dataset.geom;
        renderPeGeometryUI();
      });
    });

    const pePickerHud = $('wm-pe-point-picker-hud');
    const pePickerCoords = $('wm-pe-picker-coords');
    let pePrevCrosshairHidden = true;
    let peHadSheetOpen = false;

    const updatePePickerCoords = () => {
      if (!pePickerCoords || !WM.map) return;
      const c = WM.map.getCenter();
      pePickerCoords.textContent = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`;
    };

    const finishPePointPicker = (apply) => {
      if (WM.map) WM.map.off('move', updatePePickerCoords);
      if (pePickerHud) pePickerHud.hidden = true;
      const ch = $('crosshair');
      if (ch) ch.hidden = pePrevCrosshairHidden;

      if (apply && peState && WM.map) {
        const c = WM.map.getCenter();
        peState.lat = c.lat;
        peState.lon = c.lng;
        peState.geometryModified = true;
        renderPeGeometryUI();
        showToast(`📍 Точка выбрана: ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`);
      }

      if (peHadSheetOpen) {
        document.body.classList.add('sheet-open');
        const sheetEl = $('sheet');
        if (sheetEl) sheetEl.style.display = '';
        peHadSheetOpen = false;
      }
      if (peState) modal.classList.add('open');
    };

    window.cancelWmPePointPicker = () => finishPePointPicker(false);

    $('btn-wm-pe-picker-ok')?.addEventListener('click', () => finishPePointPicker(true));
    $('btn-wm-pe-picker-cancel')?.addEventListener('click', () => finishPePointPicker(false));

    $('wm-pe-btn-pick-center')?.addEventListener('click', () => {
      if (!peState || !WM.map) return;
      if (!pePickerHud) {
        const c = WM.map.getCenter();
        peState.lat = c.lat;
        peState.lon = c.lng;
        peState.geometryModified = true;
        renderPeGeometryUI();
        showToast(`🎯 Взяты координаты центра: ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`);
        return;
      }

      pePrevCrosshairHidden = $('crosshair') ? $('crosshair').hidden : true;
      peHadSheetOpen = document.body.classList.contains('sheet-open');
      modal.classList.remove('open');

      if (peHadSheetOpen) {
        document.body.classList.remove('sheet-open');
        const sheetEl = $('sheet');
        if (sheetEl) sheetEl.style.display = 'none';
      }

      const ch = $('crosshair');
      if (ch) ch.hidden = false;

      if (isFinite(peState.lat) && isFinite(peState.lon) && (peState.lat !== 0 || peState.lon !== 0)) {
        WM.map.panTo([peState.lat, peState.lon]);
      }

      updatePePickerCoords();
      WM.map.on('move', updatePePickerCoords);
      pePickerHud.hidden = false;
      showToast('🎯 Наведите перекрестие на нужную точку и нажмите «✓ Готово»');
    });

    $('wm-pe-btn-edit-poly')?.addEventListener('click', () => {
      if (!peState || !WM.polygons || typeof WM.polygons.startGeometryEdit !== 'function') {
        showToast('⚠️ Инструмент полигонов недоступен');
        return;
      }
      const savedPoly = peState.polygon;
      const hadSheet = document.body.classList.contains('sheet-open');
      modal.classList.remove('open');

      if (hadSheet) {
        document.body.classList.remove('sheet-open');
        const sheetEl = $('sheet');
        if (sheetEl) sheetEl.style.display = 'none';
      }

      const restoreSheetAndModal = () => {
        if (hadSheet) {
          document.body.classList.add('sheet-open');
          const sheetEl = $('sheet');
          if (sheetEl) sheetEl.style.display = '';
        }
        modal.classList.add('open');
      };

      WM.polygons.startGeometryEdit(
        savedPoly,
        (pts) => {
          if (peState) {
            peState.polygon = pts;
            peState.polygonModified = true;
            peState.geometryModified = true;
            if (peState.geomType === 'point') peState.geomType = 'polygon';
            renderPeGeometryUI();
          }
          restoreSheetAndModal();
        },
        restoreSheetAndModal,
        {
          wmPlaceId: (peState.mode === 'edit' && peState.placeId > 0) ? peState.placeId : 0,
          title: ($('wm-pe-title')?.value || '').trim()
        }
      );
    });

    const catSearch = $('wm-pe-cat-search');
    const catClear = $('wm-pe-cat-clear');
    if (catSearch) {
      catSearch.addEventListener('input', () => {
        if (catClear) catClear.hidden = !catSearch.value;
        clearTimeout(peCatTimer);
        peCatTimer = setTimeout(() => {
          loadPeCategories(catSearch.value, 1, false);
        }, 280);
      });
    }
    if (catClear && catSearch) {
      catClear.addEventListener('click', () => {
        catSearch.value = '';
        catClear.hidden = true;
        loadPeCategories('', 1, false);
        catSearch.focus();
      });
    }

    $('wm-pe-street-name')?.addEventListener('input', () => {
      if (peState && peState.dirty) peState.dirty.address = true;
      const stId = $('wm-pe-street-id');
      if (stId) stId.value = '';
      document.querySelectorAll('#wm-pe-streets-list .wm-pe-street-chip').forEach(c => c.classList.remove('active'));
    });

    $('wm-pe-btn-streets')?.addEventListener('click', async () => {
      const listEl = $('wm-pe-streets-list');
      const btn = $('wm-pe-btn-streets');
      if (!listEl || !WM.api || typeof WM.api.nearestStreets !== 'function') return;
      const ref = getPeReferenceLatLon();
      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Поиск…';
      }
      listEl.hidden = false;
      listEl.innerHTML = '<span style="font-size:11px; color:var(--text-muted); display:inline-flex; align-items:center; gap:6px;"><span class="wm-inline-spinner"></span> Загрузка ближайших улиц…</span>';

      try {
        const streets = await WM.api.nearestStreets(ref.lat, ref.lon, (peState && peState.language) || 'ru');
        listEl.innerHTML = '';
        if (!streets.length) {
          listEl.innerHTML = '<span style="font-size:11px; color:var(--text-muted);">Улицы рядом не найдены</span>';
          return;
        }
        const curStId = $('wm-pe-street-id')?.value || '';
        streets.forEach(st => {
          const chip = el('button', {
            type: 'button',
            class: 'wm-pe-street-chip' + (String(curStId) === String(st.id) ? ' active' : ''),
            text: st.title,
            onclick: () => {
              if ($('wm-pe-street-id')) $('wm-pe-street-id').value = st.id;
              if ($('wm-pe-street-name')) $('wm-pe-street-name').value = st.title;
              if (peState && peState.dirty) peState.dirty.address = true;
              listEl.querySelectorAll('.wm-pe-street-chip').forEach(x => x.classList.remove('active'));
              chip.classList.add('active');
            }
          });
          listEl.append(chip);
        });
      } catch (err) {
        listEl.innerHTML = `<span style="font-size:11px; color:var(--danger);">⚠️ ${escapeHtml(err.message || 'Ошибка')}</span>`;
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔍 Ближайшие улицы';
        }
      }
    });

    const addPeFiles = (files) => {
      if (!peState || !files || !files.length) return;
      files.forEach(file => {
        peState.photos.push({
          file,
          name: file.name || 'photo.jpg',
          previewUrl: URL.createObjectURL(file)
        });
      });
      renderPePhotosGrid();
    };

    const photoInp = $('wm-pe-photo-input');
    $('wm-pe-btn-add-photo')?.addEventListener('click', () => {
      if (WM.photoEditor && typeof WM.photoEditor.pickAndEdit === 'function') {
        WM.photoEditor.pickAndEdit({
          multiple: true,
          maxBytes: 1900000,
          title: 'Фото объекта Wikimapia',
          onConfirm: addPeFiles
        });
      } else {
        photoInp?.click();
      }
    });
    if (photoInp) {
      photoInp.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        addPeFiles(files);
      });
    }
  }

  function applyDetailToPlaceEditor(detailObj, obj = null) {
    if (!peState || !detailObj) return;
    const loc = (detailObj && detailObj.location) || {};
    const addr = extractLocAddress(loc);
    const dTitle = String(detailObj.title || (obj && obj.title) || '');
    const dDesc = String(detailObj.description || '');
    const dIsBld = detailObj.is_building !== undefined
      ? !!Number(detailObj.is_building)
      : !!(obj && obj.is_building);
    const dWiki = String(detailObj.wikipedia || '');
    const dSite = extractDetailWebsite(detailObj);
    const dTags = extractDetailTags(detailObj.tags || detailObj.categories || []);
    const dParentId = detailObj.parent_id ? Number(detailObj.parent_id) : 0;
    const prevPre = peState.preEdit || {};
    const dTagsSig = dTags.map(t => `${t.id ?? ''}:${String(t.title || '').trim()}`).sort().join('|');

    const dirty = peState.dirty || {};
    const serverConflictFields = [];
    if (dirty.title && dTitle !== String(prevPre.title || '')) serverConflictFields.push('Название');
    if (dirty.description && dDesc !== String(prevPre.description || '')) serverConflictFields.push('Описание');
    if (dirty.wikipedia && dWiki !== String(prevPre.wikipedia || '')) serverConflictFields.push('Википедия');
    if (dirty.website && dSite !== String(prevPre.website || '')) serverConflictFields.push('Веб-сайт');
    if (dirty.tags && dTagsSig !== String(prevPre.tagsSig || '')) serverConflictFields.push('Категории');
    if (dirty.address && (addr.streetName !== String(prevPre.street || '') || addr.buildingNumber !== String(prevPre.housenumber || ''))) {
      serverConflictFields.push('Адрес');
    }

    peState.baseDetail = { ...detailObj };
    peState.detailReady = true;
    peState.protectionNote = getDetailEditProtectionNote(detailObj);
    peState.preEdit = {
      title: dTitle,
      description: dDesc,
      is_building: dIsBld ? 1 : 0,
      wikipedia: dWiki,
      website: dSite,
      parent_id: dParentId,
      tagsSig: dTagsSig,
      street: addr.streetName,
      street_id: addr.streetId,
      housenumber: addr.buildingNumber
    };

    if (!dirty.title && $('wm-pe-title')) {
      $('wm-pe-title').value = dTitle;
    }
    if (!dirty.description && $('wm-pe-description')) {
      $('wm-pe-description').value = dDesc;
      if ($('wm-pe-desc-count')) $('wm-pe-desc-count').textContent = String(dDesc.length);
    }
    if (!dirty.isBuilding && $('wm-pe-is-building')) {
      $('wm-pe-is-building').checked = dIsBld;
    }
    if (!dirty.wikipedia && $('wm-pe-wikipedia')) {
      $('wm-pe-wikipedia').value = dWiki;
    }
    if (!dirty.website && $('wm-pe-website')) {
      $('wm-pe-website').value = dSite;
    }
    if (!dirty.address) {
      if ($('wm-pe-street-id')) $('wm-pe-street-id').value = addr.streetId;
      if ($('wm-pe-street-name')) $('wm-pe-street-name').value = addr.streetName;
      if ($('wm-pe-building-number')) $('wm-pe-building-number').value = addr.buildingNumber;
    }
    if (!dirty.tags) {
      peState.tags = dTags;
      renderPeTagsChips();
      renderPeCategoryList();
    }
    if (!peState.geometryModified && !peState.polygonModified) {
      if (dParentId > 0) peState.parentId = dParentId;
      const rp = detailObj.polygon || loc.polygon;
      if (Array.isArray(rp) && rp.length >= 3) {
        peState.polygon = rp.map(p => ({ lat: Number(p.y), lng: Number(p.x) }));
        if (!peState.parentId) peState.geomType = 'polygon';
      } else if (dParentId > 0 && (!Array.isArray(peState.polygon) || peState.polygon.length < 3)) {
        peState.geomType = 'parent';
      }
      if (loc.lat != null && loc.lon != null) {
        peState.lat = Number(loc.lat);
        peState.lon = Number(loc.lon);
      }
      renderPeGeometryUI();
    }
  }

  async function refreshPeDetailFromServer(langOverride = null) {
    if (!peState || peState.mode !== 'edit' || !(peState.placeId > 0) || !WM.api || typeof WM.api.place !== 'function') {
      return;
    }
    const targetLang = langOverride || peState.language || 'ru';
    const reqSeq = (peState.detailReqSeq = (peState.detailReqSeq || 0) + 1);
    const hadLocalBase = !!peState.detailReady;
    peState.detailRefreshing = true;

    setPeLoadingState({
      lockForm: !hadLocalBase,
      lockSubmit: true,
      statusHtml: `<span class="wm-inline-spinner"></span><span>${hadLocalBase ? 'Сверка актуальных данных с Wikimapia…' : 'Загрузка актуальных данных объекта с Wikimapia…'}</span>`,
      statusClass: 'is-busy'
    });

    try {
      const fresh = await WM.api.place(peState.placeId, targetLang, true);
      if (!peState || peState.detailReqSeq !== reqSeq) return;
      if (!fresh || fresh.id == null) {
        throw new Error('Сервер вернул пустые данные объекта');
      }
      peState.detailRefreshing = false;
      applyDetailToPlaceEditor(fresh, peState.sourceObj || null);

      if (cur && cur.obj && Number(cur.obj.id) === peState.placeId && cur.lang === targetLang) {
        cur.detail = fresh;
        cur.loadingLang = null;
        if (WM.cache && WM.cache.applyDetail) WM.cache.applyDetail(cur.obj.id, fresh);
        renderBody();
      }
      const warnHtml = peState.protectionNote ? escapeHtml(peState.protectionNote) : '';
      setPeLoadingState({ lockForm: false, lockSubmit: false, statusHtml: warnHtml });
    } catch (err) {
      if (!peState || peState.detailReqSeq !== reqSeq) return;

      if (!peState.detailReady) {
        try {
          const cached = await WM.api.place(peState.placeId, targetLang, false);
          if (!peState || peState.detailReqSeq !== reqSeq) return;
          if (cached && cached.id != null) {
            peState.detailRefreshing = false;
            applyDetailToPlaceEditor(cached, peState.sourceObj || null);
            setPeLoadingState({
              lockForm: false,
              lockSubmit: false,
              statusHtml: '⚠️ Нет ответа от сервера — загружены сохранённые данные из кэша устройства.'
            });
            return;
          }
        } catch (cacheErr) {}
      }

      peState.detailRefreshing = false;
      if (peState.detailReady) {
        setPeLoadingState({
          lockForm: false,
          lockSubmit: false,
          statusHtml: '⚠️ Не удалось сверить с сервером — используются ранее загруженные данные.'
        });
      } else {
        setPeLoadingState({
          lockForm: true,
          lockSubmit: true,
          statusHtml: `⚠️ Не удалось загрузить описание, категории и адрес (${escapeHtml((err && err.message) || 'ошибка сети')}). Сохранение заблокировано, чтобы не удалить данные на Wikimapia.`,
          statusClass: 'error',
          retryFn: () => refreshPeDetailFromServer(targetLang)
        });
      }
    }
  }

  function openPlaceEditor(opts = {}) {
    initPlaceEditor();
    const modal = $('modal-wm-place-editor');
    if (!modal) return;

    peCleanupPhotos();

    const mode = opts.mode === 'edit' ? 'edit' : 'create';
    const obj = opts.obj || null;
    const placeId = opts.placeId != null ? Number(opts.placeId) : (obj ? Number(obj.id) : 0);
    let detail = opts.detail || null;
    if (mode === 'edit' && !detail && cur && cur.obj && Number(cur.obj.id) === placeId && cur.detail) {
      detail = cur.detail;
    }
    const loc = (detail && detail.location) || {};
    const addr = extractLocAddress(loc);

    let polygon = null;
    if (Array.isArray(opts.polygon) && opts.polygon.length >= 3) {
      polygon = opts.polygon.map(p => Array.isArray(p)
        ? { lat: Number(p[0]), lng: Number(p[1]) }
        : { lat: Number(p.lat), lng: Number(p.lng !== undefined ? p.lng : p.lon) });
    } else if (detail && Array.isArray(detail.polygon || loc.polygon)) {
      const rp = detail.polygon || loc.polygon;
      if (rp.length >= 3) polygon = rp.map(p => ({ lat: Number(p.y), lng: Number(p.x) }));
    } else if (obj && Array.isArray(obj.pts) && obj.pts.length >= 3) {
      polygon = obj.pts.map(p => ({ lat: Number(p[0]), lng: Number(p[1]) }));
    }

    const center = WM.map ? WM.map.getCenter() : { lat: 0, lng: 0 };
    const lat = opts.lat != null ? Number(opts.lat) : (loc.lat != null ? Number(loc.lat) : center.lat);
    const lon = opts.lon != null ? Number(opts.lon) : (loc.lon != null ? Number(loc.lon) : center.lng);

    const parentId = opts.parentId ? Number(opts.parentId) : (detail && detail.parent_id ? Number(detail.parent_id) : 0);
    let geomType = opts.geomType || '';
    if (!geomType) {
      if (parentId > 0 && !(polygon && polygon.length >= 3)) geomType = 'parent';
      else if (polygon && polygon.length >= 3) geomType = 'polygon';
      else geomType = 'point';
    }

    const rawTags = opts.tags || (detail ? (detail.tags || detail.categories || []) : ((obj && obj.tags) || []));
    const tagsArr = extractDetailTags(rawTags);
    const language = String(opts.language || opts.lang || (detail && detail.language_iso) || 'ru').toLowerCase();

    const initTitle = opts.title != null ? opts.title : ((detail && detail.title) || (obj && obj.title) || '');
    const initDesc = opts.description != null ? opts.description : ((detail && detail.description) || '');
    const initStreetId = opts.streetId != null ? String(opts.streetId) : addr.streetId;
    const initStreetName = opts.streetName != null ? opts.streetName : addr.streetName;
    const initBuildingNum = opts.buildingNumber != null ? opts.buildingNumber : addr.buildingNumber;
    const initIsBld = opts.isBuilding !== undefined
      ? !!opts.isBuilding
      : ((detail && detail.is_building !== undefined) ? !!Number(detail.is_building) : !!(obj && obj.is_building));
    const initWiki = opts.wikipedia != null ? opts.wikipedia : ((detail && detail.wikipedia) || '');
    const initSite = opts.website != null ? opts.website : extractDetailWebsite(detail);

    const hasValidDetail = mode !== 'edit' || !!(detail && detail.id != null);

    peState = {
      mode,
      placeId,
      sourceObj: obj,
      geomType,
      polygon,
      polygonModified: !!opts.polygonModified,
      geometryModified: !!opts.polygonModified,
      sourcePolyId: opts.sourcePolyId || null,
      lat,
      lon,
      parentId,
      parentTitle: opts.parentTitle || '',
      tags: tagsArr,
      language,
      photos: [],
      detailReady: hasValidDetail,
      detailRefreshing: false,
      detailReqSeq: 0,
      protectionNote: mode === 'edit' ? getDetailEditProtectionNote(detail) : '',
      dirty: {
        title: false,
        description: false,
        tags: false,
        isBuilding: false,
        wikipedia: false,
        website: false,
        address: false
      },
      baseDetail: detail ? { ...detail } : null,
      preEdit: mode === 'edit' ? {
        title: initTitle,
        description: initDesc,
        is_building: initIsBld ? 1 : 0,
        wikipedia: initWiki,
        website: initSite,
        parent_id: detail && detail.parent_id ? Number(detail.parent_id) : 0,
        tagsSig: tagsArr.map(t => `${t.id ?? ''}:${String(t.title || '').trim()}`).sort().join('|'),
        street: initStreetName,
        street_id: initStreetId,
        housenumber: initBuildingNum
      } : {
        title: '',
        description: '',
        is_building: 0,
        wikipedia: '',
        website: '',
        parent_id: 0,
        tagsSig: '',
        street: '',
        street_id: '',
        housenumber: ''
      }
    };

    if ($('wm-pe-modal-title')) {
      $('wm-pe-modal-title').textContent = mode === 'edit'
        ? `✏️ Редактировать #${placeId}`
        : (parentId > 0 ? '🏢 Новый объект внутри' : '➕ Новый объект Wikimapia');
    }
    if ($('wm-pe-title')) $('wm-pe-title').value = initTitle;
    if ($('wm-pe-description')) $('wm-pe-description').value = initDesc;
    if ($('wm-pe-desc-count')) $('wm-pe-desc-count').textContent = String(initDesc.length);

    if ($('wm-pe-street-id')) $('wm-pe-street-id').value = initStreetId;
    if ($('wm-pe-street-name')) $('wm-pe-street-name').value = initStreetName;
    if ($('wm-pe-building-number')) $('wm-pe-building-number').value = initBuildingNum;
    if ($('wm-pe-streets-list')) {
      $('wm-pe-streets-list').hidden = true;
      $('wm-pe-streets-list').innerHTML = '';
    }
    if ($('wm-pe-is-building')) $('wm-pe-is-building').checked = initIsBld;

    const langSel = $('wm-pe-lang');
    if (langSel) {
      if (!Array.from(langSel.options).some(o => o.value === language)) {
        langSel.append(el('option', { value: language, text: language.toUpperCase() }));
      }
      langSel.value = language;
    }

    if ($('wm-pe-wikipedia')) $('wm-pe-wikipedia').value = initWiki;
    if ($('wm-pe-website')) $('wm-pe-website').value = initSite;
    if ($('wm-pe-cat-search')) $('wm-pe-cat-search').value = '';
    if ($('wm-pe-cat-clear')) $('wm-pe-cat-clear').hidden = true;

    setPeLoadingState({
      lockForm: false,
      lockSubmit: false,
      statusHtml: peState.protectionNote ? escapeHtml(peState.protectionNote) : ''
    });
    renderPeAuthSlot();
    renderPeGeometryUI();
    renderPeTagsChips();
    renderPePhotosGrid();
    loadPeCategories('', 1, false);

    if (WM.wmWrite && WM.wmWrite.updateLogButtonsUI) WM.wmWrite.updateLogButtonsUI();
    modal.classList.add('open');
    pushHistoryState('placeEditor');

    if (mode === 'edit' && placeId > 0) {
      const cacheAge = (WM.api && WM.api.getPlaceCacheAge)
        ? WM.api.getPlaceCacheAge(placeId, language)
        : Infinity;
      if (!hasValidDetail || cacheAge > 30000) {
        refreshPeDetailFromServer(language);
      }
    }
  }

  Object.assign(WM.ui, {
    updateInfoHudUI, // <-- ДОБАВИТЬ ЭТУ СТРОКУ
    get uiVis() { return uiVis; },
    openPlaceEditor,
    closePlaceEditor,
    openLightbox(photosList, startIndex = 0) {
      if (!Array.isArray(photosList) || !photosList.length) return;
      lb.list = photosList;
      openLightbox(startIndex);
    },
    updateMotionBtnState,
    updateManualPdrBtnState, // <-- Экспортируем
    updateRays,
    openPlace(obj, alts) {
      abortPlaceRevalidation();
      const nid = (WM.cache && WM.cache.normId) ? WM.cache.normId(obj.id) : obj.id;
      const liveObj = (WM.cache && WM.cache.objects && nid != null) ? (WM.cache.objects.get(nid) || obj) : obj;
      liveObj.id = nid;
      liveObj.isVisited = true;
      if (WM.cache && WM.cache.markVisited) {
        WM.cache.markVisited(liveObj.id);
      }
      if (WM.view && WM.view.updateObjectStyle) {
        WM.view.updateObjectStyle(liveObj.id);
      }
      const normAlts = (Array.isArray(alts) && alts.length ? alts : [liveObj]).map(x => {
        const xid = (WM.cache && WM.cache.normId) ? WM.cache.normId(x.id) : x.id;
        return (WM.cache && WM.cache.objects && xid != null) ? (WM.cache.objects.get(xid) || x) : x;
      });
      obj = liveObj;
      alts = normAlts;
      cur = { 
        obj, 
        alts,
        detail: null, 
        error: null, 
        lang: 'ru', 
        loadingLang: 'ru',
        availableLanguages: extractAvailableLanguages(null, 'ru')
      }; 
      tab = 'info';
      $('sheet-title').textContent = obj.title || 'Безымянный объект';
      
      const a = $('sheet-alts');
      const prevScrollLeft = a.scrollLeft;
      const prevIds = a.dataset.altIds || '';
      const nextIds = alts.length > 1 ? alts.map(x => x.id).join(',') : '';
      a.textContent = '';
      a.dataset.altIds = nextIds;
      if (alts.length > 1) {
        alts.forEach(x => a.append(el('button', {
          class: 'chip' + (x.id === obj.id ? ' active' : ''),
          text: x.title || ('#' + x.id),
          onclick: () => WM.picker.select(x, alts)
        })));
        a.scrollLeft = (prevIds && prevIds === nextIds) ? prevScrollLeft : 0;
        const activeChip = a.querySelector('.chip.active');
        if (activeChip) {
          requestAnimationFrame(() => {
            const pad = 18;
            const chipLeft = activeChip.offsetLeft;
            const chipRight = chipLeft + activeChip.offsetWidth;
            const viewLeft = a.scrollLeft;
            const viewRight = viewLeft + a.clientWidth;
            if (chipLeft < viewLeft + pad) {
              a.scrollLeft = Math.max(0, chipLeft - pad);
            } else if (chipRight > viewRight - pad) {
              a.scrollLeft = chipRight - a.clientWidth + pad;
            }
          });
        }
      }

      renderLangsUI();

      $('sheet-body').scrollTop = 0;
      $('sheet').style.transform = '';
      setSheetState('normal');
      $('sheet').classList.add('open'); 
      document.body.classList.add('sheet-open');
      pushHistoryState('sheet');
      load(obj, 'ru');
    },
    closeSheet,
    showToast,
    setPill(obj, count, customSubtitle) {
      const p = $('hover-pill');
      if (!obj || !uiVis.pill) { 
        p.hidden = true; 
        delete p.dataset.source; 
        return; 
      }
      p.hidden = false;

      if (obj.isInat) {
        p.dataset.source = 'inat';
        const rawTitle = obj.title || 'Наблюдение iNaturalist';
        const safeTitle = escapeHtml(rawTitle) + (count > 1 ? ` (${count})` : '') + '  ›';
        p.innerHTML = `<span class="pill-title">${safeTitle}</span><span class="pill-meta">${escapeHtml(customSubtitle || 'Нажмите для карточки')}</span>`;
        return;
      }
      if (obj.isUserPoly && obj.poly) {
        p.dataset.source = 'user-poly';
        const poly = obj.poly;
        const rawTitle = poly.name || 'Полигон';
        const safeTitle = escapeHtml(rawTitle) + (count > 1 ? ` (+${count - 1})` : '') + '  ›';
        const noteText = (poly.notes || '').trim();
        const notePreview = noteText
          ? `📝 ${noteText.slice(0, 32)}${noteText.length > 32 ? '…' : ''}`
          : `${(poly.points || []).length} вершин`;
        p.innerHTML = `<span class="pill-title">⬠ ${safeTitle}</span><span class="pill-meta">${escapeHtml(notePreview)}</span>`;
        return;
      }
      delete p.dataset.source;

      const nid = (WM.cache && WM.cache.normId) ? WM.cache.normId(obj.id) : obj.id;
      const liveObj = (WM.cache && WM.cache.objects && nid != null) ? (WM.cache.objects.get(nid) || obj) : obj;
      const rawTitle = liveObj.title || 'Безымянный объект';
      const safeTitle = escapeHtml(rawTitle) + (count > 1 ? ` (+${count - 1})` : '') + '  ›';
      if (liveObj.hasDetail || liveObj.photosCount !== undefined || liveObj.commentsCount !== undefined) {
        const ph = Number(liveObj.photosCount) || 0;
        const cm = Number(liveObj.commentsCount) || 0;
        const visitedText = liveObj.isVisited ? ' · просмотрено' : '';
        p.innerHTML = `<span class="pill-title">${safeTitle}</span><span class="pill-meta">📷 ${ph} · 💬 ${cm}${visitedText}</span>`;
      } else {
        p.innerHTML = `<span class="pill-title">${safeTitle}</span>`;
      }
    },

    getQuickMenuConfig() {
      return {
        enabled: quickMenuConfig.enabled,
        locked: quickMenuConfig.locked !== false,
        tileSize: quickMenuConfig.tileSize || 'medium',
        triggers: { ...quickMenuConfig.triggers },
        items: { ...quickMenuConfig.items },
        order: [...quickMenuConfig.order],
        pieSync: quickMenuConfig.pieSync !== false,
        pieItems: { ...(quickMenuConfig.pieItems || quickMenuConfig.items) }
      };
    },
    setQuickMenuConfig(patch) {
      if (!patch || typeof patch !== 'object') return;
      if (patch.enabled !== undefined) quickMenuConfig.enabled = !!patch.enabled;
      if (patch.locked !== undefined) quickMenuConfig.locked = !!patch.locked;
      if (patch.tileSize) quickMenuConfig.tileSize = patch.tileSize;
      if (patch.pieSync !== undefined) quickMenuConfig.pieSync = !!patch.pieSync;
      if (patch.triggers) quickMenuConfig.triggers = { ...DEFAULT_QUICK_MENU.triggers, ...patch.triggers };
      if (patch.items) quickMenuConfig.items = { ...DEFAULT_QUICK_MENU.items, ...patch.items };
      if (patch.pieItems) quickMenuConfig.pieItems = { ...DEFAULT_QUICK_MENU.items, ...patch.pieItems };
      if (patch.order === 'default') {
        quickMenuConfig.order = [...DEFAULT_QUICK_MENU_ORDER];
      } else if (Array.isArray(patch.order) && patch.order.length) {
        quickMenuConfig.order = [...patch.order];
      }
      saveQuickMenuConfig();
      updateQuickMenuTriggersUI();
      renderQuickMenuItems();
      syncQuickMenuPresetUI();
    },
    getInfoHudConfig() {
      return { ...infoHudConfig };
    },
    setInfoHudConfig(patch) {
      if (!patch || typeof patch !== 'object') return;
      infoHudConfig = { ...DEFAULT_INFO_ITEMS, ...patch };
      WM.api.store.set('wm_info_hud_items', JSON.stringify(infoHudConfig));
      updateInfoHudUI();
      updateRaysBtnState();
    },
    applyTheme,
    setWorkMode(nextMode) {
      if (!nextMode) return;
      workMode = nextMode;
      WM.api.store.set('wm_work_mode', workMode);
      document.querySelectorAll('input[name="app-work-mode"]').forEach(r => {
        r.checked = (r.value === workMode);
      });
      if (window.syncRasterOverlay) window.syncRasterOverlay();
      if (WM.loader && WM.loader.reset) WM.loader.reset();
      if (WM.loader && WM.loader.update) WM.loader.update();
      if (window.refreshAppStatus) window.refreshAppStatus();
    },
    getWikimapiaAdvancedState() {
      return {
        hybridZoom: C.VECTOR_ZOOM,
        autoDetails: autoDetailsEnabled,
        autoDetailsCrosshair: autoDetailsCrosshairOnly,
        vectorStyle: (WM.view && WM.view.getVectorStyle) ? WM.view.getVectorStyle() : null,
        rasterStyle: { ...rasterStyle },
        filters: (WM.view && WM.view.getFilters) ? WM.view.getFilters() : null
      };
    },
    applyWikimapiaAdvancedState(state) {
      if (!state || typeof state !== 'object') return;
      if (state.hybridZoom !== undefined && isFinite(state.hybridZoom)) {
        C.VECTOR_ZOOM = parseFloat(state.hybridZoom);
        WM.api.store.set('wm_vector_zoom', String(C.VECTOR_ZOOM));
      }
      if (state.autoDetails !== undefined) {
        autoDetailsEnabled = !!state.autoDetails;
        WM.api.store.set('wm_auto_details', autoDetailsEnabled ? 'true' : 'false');
      }
      if (state.autoDetailsCrosshair !== undefined) {
        autoDetailsCrosshairOnly = !!state.autoDetailsCrosshair;
        WM.api.store.set('wm_auto_details_crosshair', autoDetailsCrosshairOnly ? 'true' : 'false');
      }
      if (WM.view) {
        const vecStyle = state.vectorStyle || (WM.view.getDefaultVectorStyle ? WM.view.getDefaultVectorStyle() : null);
        if (vecStyle && WM.view.applyVectorStyle) {
          WM.api.store.set('wm_style_vector', JSON.stringify(vecStyle));
          WM.view.applyVectorStyle(vecStyle);
        }
        const filters = state.filters || {
          autoSize: true,
          hideBuildings: false,
          hideRegions: false,
          hideDeleted: false,
          hideSmallDensity: true,
          hideSmall: false,
          hideMedium: false,
          hideLarge: false
        };
        if (WM.view.setFilters) {
          WM.view.setFilters(filters);
        }
      }
      const nextRast = state.rasterStyle
        ? { ...DEFAULT_RASTER_STYLE, ...state.rasterStyle }
        : { ...DEFAULT_RASTER_STYLE };
      rasterStyle = nextRast;
      WM.api.store.set('wm_style_raster', JSON.stringify(rasterStyle));
      applyRasterCSS(rasterStyle);
    },


    setUIVisibility(patch) {
      if (!patch || typeof patch !== 'object') return;
      uiVis = { ...UI_VIS_DEFAULT, ...patch };
      applyUIVisibility();
      updateMotionBtnState();
      updateManualPdrBtnState();
    },

    syncSettingsModalFromState() {
      const modalEl = $('modal');
      if (!modalEl || !modalEl.classList.contains('open')) return;

      VIS_KEYS.forEach(k => {
        const chk = $('toggle-ui-' + k);
        if (chk) chk.checked = uiVis[k] !== false;
      });
      if ($('toggle-ui-manualpdr-vis')) $('toggle-ui-manualpdr-vis').checked = uiVis.manualpdr !== false;
      updateRightDockPresetsUI();
      if ($('sub-infomenu-settings')) $('sub-infomenu-settings').hidden = !uiVis.infomenu;
      if ($('sub-rangering-settings')) $('sub-rangering-settings').hidden = !uiVis.rangering;
      if ($('sub-motiontail-settings')) $('sub-motiontail-settings').hidden = (uiVis.motiontail === false);
      if ($('toggle-ui-motionvector')) $('toggle-ui-motionvector').checked = !!uiVis.motionvector;
      if ($('tail-len-slider') && WM.motionTail) {
        $('tail-len-slider').value = WM.motionTail.getLength();
        if ($('tail-len-val')) $('tail-len-val').textContent = WM.motionTail.getLength();
      }
      if ($('tail-color-select') && WM.motionTail) {
        $('tail-color-select').value = WM.motionTail.getColor();
        if ($('tail-color-val')) $('tail-color-val').textContent = WM.motionTail.getColor();
      }

      if ($('toggle-info-time')) $('toggle-info-time').checked = infoHudConfig.time;
      if ($('toggle-info-usercoords')) $('toggle-info-usercoords').checked = infoHudConfig.userCoords;
      if ($('toggle-info-centercoords')) $('toggle-info-centercoords').checked = infoHudConfig.centerCoords;
      if ($('toggle-info-gps')) $('toggle-info-gps').checked = infoHudConfig.gps;
      if ($('toggle-info-sun')) $('toggle-info-sun').checked = infoHudConfig.sun;
      if ($('toggle-info-moon')) $('toggle-info-moon').checked = infoHudConfig.moon;
      if ($('toggle-info-weather')) $('toggle-info-weather').checked = infoHudConfig.weather;
      if ($('toggle-info-rays')) $('toggle-info-rays').checked = infoHudConfig.rays;
      if ($('toggle-info-extra')) $('toggle-info-extra').checked = infoHudConfig.extra !== false;

      if ($('toggle-qm-enabled')) $('toggle-qm-enabled').checked = quickMenuConfig.enabled;
      if ($('quick-menu-settings-sub')) $('quick-menu-settings-sub').hidden = !quickMenuConfig.enabled;
      if ($('toggle-qm-trigger-longpress')) $('toggle-qm-trigger-longpress').checked = quickMenuConfig.triggers.longpress;
      if ($('toggle-qm-trigger-crosshair')) $('toggle-qm-trigger-crosshair').checked = quickMenuConfig.triggers.crosshair;
      if ($('toggle-qm-trigger-btn')) $('toggle-qm-trigger-btn').checked = quickMenuConfig.triggers.btn;
      for (const [key, domId] of Object.entries(QM_ITEM_CHECKBOX_MAP)) {
        const chk = $(domId);
        if (chk) chk.checked = quickMenuConfig.items[key] === true;
      }
      renderPieSettingsUI();

      if ($('toggle-cm-enabled')) $('toggle-cm-enabled').checked = contextMenuConfig.enabled;
      if ($('context-menu-settings-sub')) $('context-menu-settings-sub').hidden = !contextMenuConfig.enabled;
      if ($('toggle-cm-trigger-rightclick')) $('toggle-cm-trigger-rightclick').checked = contextMenuConfig.triggers.rightClick !== false;
      if ($('toggle-cm-trigger-twofinger')) $('toggle-cm-trigger-twofinger').checked = contextMenuConfig.triggers.twoFingerTap !== false;
      if ($('toggle-cm-trigger-longpress')) $('toggle-cm-trigger-longpress').checked = !!contextMenuConfig.triggers.longPress;
      if ($('toggle-cm-trigger-doubletap')) $('toggle-cm-trigger-doubletap').checked = !!contextMenuConfig.triggers.doubleTap;

      if ($('toggle-disable-wikimapia') && WM.isWikimapiaDisabled) {
        $('toggle-disable-wikimapia').checked = WM.isWikimapiaDisabled();
      }
      document.querySelectorAll('input[name="app-work-mode"]').forEach(r => {
        r.checked = (r.value === workMode);
      });
      if ($('hybrid-zoom-wrap')) {
        $('hybrid-zoom-wrap').style.display = (workMode === 'hybrid') ? 'block' : 'none';
      }
      if ($('hybrid-zoom-slider')) {
        $('hybrid-zoom-slider').value = C.VECTOR_ZOOM;
        if ($('hybrid-zoom-val')) $('hybrid-zoom-val').textContent = `зум ${parseFloat(C.VECTOR_ZOOM).toFixed(1)}`;
      }
      if ($('toggle-auto-details')) $('toggle-auto-details').checked = autoDetailsEnabled;
      if ($('toggle-auto-details-crosshair')) $('toggle-auto-details-crosshair').checked = autoDetailsCrosshairOnly;
      updateAutoDetailsSubVisibility();

      if (WM.view && WM.view.getFilters) {
        const f = WM.view.getFilters();
        if ($('toggle-filter-auto-size')) $('toggle-filter-auto-size').checked = f.autoSize !== false;
        if ($('toggle-filter-hide-buildings')) $('toggle-filter-hide-buildings').checked = !!f.hideBuildings;
        if ($('toggle-filter-hide-regions')) $('toggle-filter-hide-regions').checked = !!f.hideRegions;
        if ($('toggle-filter-hide-deleted')) $('toggle-filter-hide-deleted').checked = !!f.hideDeleted;
        if ($('toggle-filter-hide-small-density')) $('toggle-filter-hide-small-density').checked = !!f.hideSmallDensity;
        if ($('toggle-filter-hide-small')) $('toggle-filter-hide-small').checked = !!f.hideSmall;
        if ($('toggle-filter-hide-medium')) $('toggle-filter-hide-medium').checked = !!f.hideMedium;
        if ($('toggle-filter-hide-large')) $('toggle-filter-hide-large').checked = !!f.hideLarge;
        updateSizeFilterTogglesState();
      }

      populateStyleInputs();
      snapshotVector = WM.view.getVectorStyle();
      snapshotRaster = { ...rasterStyle };

      renderBaseMapsSettingsUI();
      if (WM.inat && WM.inat.syncSettingsInputs) WM.inat.syncSettingsInputs();
      if (WM.demRelief) {
        const d = WM.demRelief.getConfig();
        if ($('toggle-dem-hillshade')) $('toggle-dem-hillshade').checked = !!d.hillshadeEnabled;
        if ($('toggle-dem-contours')) $('toggle-dem-contours').checked = !!d.contoursEnabled;
      }
    },
    updateTagFilterHUD(tag, count = 0) {
      const badge = $('tag-filter-badge');
      if (!badge) return;
      if (!tag) {
        badge.hidden = true;
        return;
      }
      badge.hidden = false;
      const textEl = $('tag-filter-text');
      // Добавляем стрелочку '›' для очевидности кликабельности
      if (textEl) textEl.textContent = `🏷️ «${tag.title}» (${count})  ›`;
      textEl.title = `Нажмите, чтобы открыть список объектов «${tag.title}»`;
    },
    setStatus(text, warn) {
      const s = $('status');
      if (s) {
        // Если передан пустой текст — прячем плашку
        if (!text) {
          s.style.display = 'none';
          s.textContent = '';
          return;
        }

        // Если текст есть и плашка не выключена в настройках видимости — показываем
        if (uiVis.status !== false) {
          s.style.display = '';
        }
        s.textContent = text;
        s.classList.toggle('warn', !!warn);
      }
    },
    updateStatusFromLoader() {
      if (window.refreshAppStatus) window.refreshAppStatus();
    },
    getWorkMode() { return workMode; },
    isAutoHoverEnabled() { return false; },
    isAutoDetailsEnabled() { return autoDetailsEnabled; },
    isAutoDetailsCrosshairOnly() { return autoDetailsCrosshairOnly; },
    fmtTimer,
    openKeysSettings,
    openInatSettings,
    openSharedMarkersSettings,
    openWikimapiaStyleSettings,
    toggleTopGetKeyBtn,


    
    init() {
      // Удаляем временный стиль предзагрузки, чтобы он не блокировал динамическое включение/выключение
      const earlyStyle = document.getElementById('early-ui-vis-style');
      if (earlyStyle) earlyStyle.remove();

      const savedTheme = WM.api.store.get('wm_theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      applyTheme(savedTheme);

      try {
        const savedVis = JSON.parse(WM.api.store.get('wm_ui_vis') || '{}');
        uiVis = { ...UI_VIS_DEFAULT, ...savedVis };
      } catch (e) {}

      const btnHideUI = $('btn-hide-ui');
      if (btnHideUI) {
        btnHideUI.onclick = () => toggleHideUI();
      }

      const btnBlToggle = $('btn-bl-stack-toggle');
      if (btnBlToggle) {
        btnBlToggle.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          setBlStackCollapsed(!blStackCollapsed);
        };
      }
      // --- Дубль кнопки слоёв ---
      const btnBlLayers = $('btn-bl-layers');
      if (btnBlLayers) {
        let layersWasOpen = false;
        // Клик вне меню слоёв закрывает его ещё на pointerup, до click.
        // Поэтому запоминаем состояние на pointerdown.
        btnBlLayers.addEventListener('pointerdown', () => {
          const c = WM.layersControl && WM.layersControl._container;
          layersWasOpen = !!(c && c.classList.contains('leaflet-control-layers-expanded'));
        });
        btnBlLayers.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (layersWasOpen) { layersWasOpen = false; return; } // уже закрылось
          if (WM.layersControl && WM.layersControl.expand) WM.layersControl.expand();
        });
      }

      // --- Поиск: вызывает штатную кнопку, даже когда она скрыта ---
      const btnBlSearch = $('btn-bl-search');
      if (btnBlSearch) {
        btnBlSearch.onclick = () => { const b = $('btn-search'); if (b) b.click(); };
      }

      // --- Инфо-панель: только открыть/закрыть ---
      const btnBlInfo = $('btn-bl-info');
      if (btnBlInfo) {
        btnBlInfo.onclick = () => { if (window.toggleInfoHud) window.toggleInfoHud(); };
      }

      const langSwitch = $('settings-lang-switch');
      if (langSwitch) {
        langSwitch.querySelectorAll('.lang-seg-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const nextLang = btn.dataset.lang;
            if (!nextLang) return;
            if (WM.i18n && typeof WM.i18n.setLang === 'function') {
              WM.i18n.setLang(nextLang);
            } else {
              try { localStorage.setItem('wm_lang', nextLang); } catch (e) {}
            }
            syncLangSwitchUI(nextLang);
            showToast(nextLang === 'en' ? '🌐 Language: English' : '🌐 Язык: Русский');
          });
        });

        window.addEventListener('wm:lang-changed', (e) => {
          syncLangSwitchUI(e.detail && e.detail.lang);
          const content = $('info-hud-content');
          if (content) content._lastRenderedHtml = '';
          updateInfoHudUI();
          if (isSkyCircleOpen()) renderSkyCircle();
          if (isSkyMiniOpen) renderSkyMiniOverlay(null, true);
          updateLimitHUD();
          updateRaysBtnState();
          updateMotionBtnState();
          updateManualPdrBtnState();
        });

        syncLangSwitchUI();
      }

      // --- Подпереключатель «разместить внизу слева» виден только при включённом поиске ---
      function syncBlSearchSubToggle() {
        const w = $('wrap-ui-searchbl'), s = $('toggle-ui-search');
        if (w && s) w.hidden = !s.checked;
      }
      window.syncBlSearchSubToggle = syncBlSearchSubToggle;
      document.addEventListener('change', (e) => {
        if (e.target && e.target.id === 'toggle-ui-search') syncBlSearchSubToggle();
      });
      syncBlSearchSubToggle();
      updateBottomLeftButtonsStack();

      VIS_KEYS.forEach(k => {
        const chk = $('toggle-ui-' + k);
        if (chk) chk.checked = uiVis[k] !== false;
      });

      if (window.syncBlSearchSubToggle) window.syncBlSearchSubToggle();

      const chkManualPdrPdr = $('toggle-ui-manualpdr');
      const chkManualPdrVis = $('toggle-ui-manualpdr-vis');
      if (chkManualPdrPdr && chkManualPdrVis) {
        chkManualPdrVis.checked = chkManualPdrPdr.checked;
        chkManualPdrPdr.addEventListener('change', () => { chkManualPdrVis.checked = chkManualPdrPdr.checked; });
        chkManualPdrVis.addEventListener('change', () => { chkManualPdrPdr.checked = chkManualPdrVis.checked; });
      }

      const btnManualPdr = $('btn-manual-pdr');
      if (btnManualPdr) {
        initPdrQuickModal();

        let pdrHoldTimer = null;
        let isPdrLongPress = false;
        let lastPdrLongPressTime = 0;
        let pdrTouchStartPt = null;
        let isPdrTouchAction = false;

        // 1. ПК: Правый клик мыши
        btnManualPdr.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isPdrTouchAction) return;
          openPdrQuickModal();
        });

        // 2. Смартфон: touchstart (удержание от 400 мс)
        btnManualPdr.addEventListener('touchstart', (e) => {
          if (e.touches.length !== 1) return;
          isPdrTouchAction = true;
          isPdrLongPress = false;
          const t = e.touches[0];
          pdrTouchStartPt = { x: t.clientX, y: t.clientY };
          clearTimeout(pdrHoldTimer);

          pdrHoldTimer = setTimeout(() => {
            isPdrLongPress = true;
            lastPdrLongPressTime = Date.now();
            if (navigator.vibrate) navigator.vibrate(40);
            openPdrQuickModal();
          }, 420);
        }, { passive: true });



        btnManualPdr.addEventListener('touchmove', (e) => {
          if (!pdrTouchStartPt) return;
          const t = e.touches[0];
          if (Math.hypot(t.clientX - pdrTouchStartPt.x, t.clientY - pdrTouchStartPt.y) > 10) {
            clearTimeout(pdrHoldTimer);
          }
        }, { passive: true });

        btnManualPdr.addEventListener('touchend', (e) => {
          clearTimeout(pdrHoldTimer);
          pdrTouchStartPt = null;
          if (isPdrLongPress) {
            lastPdrLongPressTime = Date.now();
            e.preventDefault();
            e.stopPropagation();
          }
          setTimeout(() => { isPdrTouchAction = false; }, 350);
        }, { passive: false });

        btnManualPdr.addEventListener('touchcancel', () => {
          clearTimeout(pdrHoldTimer);
          pdrTouchStartPt = null;
          isPdrLongPress = false;
          isPdrTouchAction = false;
        });

        // 3. ПК: долгое удержание левой кнопки мыши
        let mousePdrTimer = null;
        let mousePdrLong = false;

        btnManualPdr.addEventListener('mousedown', (e) => {
          if (isPdrTouchAction || e.button !== 0) return;
          mousePdrLong = false;
          clearTimeout(mousePdrTimer);
          mousePdrTimer = setTimeout(() => {
            mousePdrLong = true;
            lastPdrLongPressTime = Date.now();
            openPdrQuickModal();
          }, 420);
        });
        btnManualPdr.addEventListener('mouseup', () => clearTimeout(mousePdrTimer));
        btnManualPdr.addEventListener('mouseleave', () => clearTimeout(mousePdrTimer));

        // 4. Обычный короткий клик (активация/деактивация шагомера)
        btnManualPdr.onclick = (e) => {
          if (isPdrLongPress || mousePdrLong || (Date.now() - lastPdrLongPressTime < 600)) {
            isPdrLongPress = false;
            mousePdrLong = false;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (WM.manualPdr && WM.manualPdr.toggle) WM.manualPdr.toggle();
        };
      }
      updateManualPdrBtnState();

      const modalCompassAdj = $('modal-compass-adjust');
      if (modalCompassAdj) {
        const closeAdj = () => modalCompassAdj.classList.remove('open');
        $('compass-adjust-x')?.addEventListener('click', closeAdj);
        $('btn-adj-close')?.addEventListener('click', closeAdj);
        modalCompassAdj.addEventListener('click', (e) => {
          if (e.target === modalCompassAdj) closeAdj();
        });

        // 1. Привязать к Северу (0°)
        $('btn-adj-north')?.addEventListener('click', () => {
          if (WM.pdr && WM.pdr.setManualHeading) {
            const res = WM.pdr.setManualHeading(0);
            closeAdj();
            showToast(`✅ Курс откалиброван: Север (поправка ${res.newOffset > 0 ? '+' : ''}${res.newOffset}°)`, 2500);
          }
        });

        // 2. Привязать к Солнцу
        $('btn-adj-sun')?.addEventListener('click', () => {
          const targetAz = modalCompassAdj._currentSunAz;
          if (targetAz != null && WM.pdr && WM.pdr.setManualHeading) {
            const res = WM.pdr.setManualHeading(targetAz);
            closeAdj();
            showToast(`☀️ Курс выставлен по Солнцу (${targetAz}°)`, 2500);
          }
        });

        // 3. Привязать к Луне
        $('btn-adj-moon')?.addEventListener('click', () => {
          const targetAz = modalCompassAdj._currentMoonAz;
          if (targetAz != null && WM.pdr && WM.pdr.setManualHeading) {
            const res = WM.pdr.setManualHeading(targetAz);
            closeAdj();
            showToast(`🌙 Курс выставлен по Луне (${targetAz}°)`, 2500);
          }
        });

        // 4. Сброс в заводские значения
        $('btn-adj-reset')?.addEventListener('click', () => {
          if (WM.pdr && WM.pdr.resetAlignmentOffset) {
            WM.pdr.resetAlignmentOffset();
            closeAdj();
            showToast('↺ Поправка компаса сброшена на 0°');
          }
        });
      }

      // Системные настройки батареи и разрешений (Android APK)
      $('btn-request-battery-opt')?.addEventListener('click', () => {
        if (window.AndroidBridge && window.AndroidBridge.requestIgnoreBatteryOptimizations) {
          window.AndroidBridge.requestIgnoreBatteryOptimizations();
          setTimeout(updateBatteryOptimizationUI, 1200);
        } else {
          showToast('Доступно только в собранном APK на Android');
        }
      });

      $('btn-request-notif-perm')?.addEventListener('click', () => {
        if (window.AndroidBridge && window.AndroidBridge.requestNotificationPermission) {
          window.AndroidBridge.requestNotificationPermission();
        } else {
          showToast('Доступно только в собранном APK на Android');
        }
      });

      $('btn-request-pdr-perm')?.addEventListener('click', async () => {
        if (window.AndroidBridge && window.AndroidBridge.requestActivityRecognitionPermission) {
          window.AndroidBridge.requestActivityRecognitionPermission();
        } else if (WM.pdr && WM.pdr.requestPermissions) {
          await WM.pdr.requestPermissions();
        } else {
          showToast('Доступно только в собранном APK на Android');
        }
      });

      window.addEventListener('wm:android-permissions-updated', updateAndroidPermissionsUI);
      window.addEventListener('focus', updateAndroidPermissionsUI);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) updateAndroidPermissionsUI();
      });

      $('btn-open-app-settings')?.addEventListener('click', () => {
        if (window.AndroidBridge && window.AndroidBridge.openAppSettings) {
          window.AndroidBridge.openAppSettings();
        } else {
          showToast('Доступно только в собранном APK на Android');
        }
      });

      // Автоматически обновлять статус при возврате в приложение из настроек ОС
      window.addEventListener('focus', updateBatteryOptimizationUI);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) updateBatteryOptimizationUI();
      });

      const chkAutoSize = $('toggle-filter-auto-size');
      if (chkAutoSize) {
        chkAutoSize.addEventListener('change', updateSizeFilterTogglesState);
      }
      updateSizeFilterTogglesState();

      // Радиокнопки в модальном окне настроек
      document.querySelectorAll('input[name="app-theme-mode"]').forEach(r => {
        r.addEventListener('change', (e) => {
          if (e.target.checked) applyTheme(e.target.value);
        });
      });

      const chkMotionVector = $('toggle-ui-motionvector');
      if (chkMotionVector) {
        chkMotionVector.checked = !!uiVis.motionvector;
        chkMotionVector.onchange = (e) => {
          uiVis.motionvector = e.target.checked;
          if (WM.motionVector) WM.motionVector.setEnabled(e.target.checked);
          if (WM.gpsDist && WM.gpsDist.refresh) WM.gpsDist.refresh();
          updateMotionBtnState(); // <-- Добавлено
        };
      }

      const btnMotion = $('btn-motion-toggle');
      if (btnMotion) {
        btnMotion.onclick = cycleMotionMode;
      }
      updateMotionBtnState();

      const btnWakeLock = $('btn-wakelock-toggle');
      if (btnWakeLock) {
        btnWakeLock.classList.toggle('active', !!(WM.wakeLock && WM.wakeLock.isManualActive && WM.wakeLock.isManualActive()));
        btnWakeLock.onclick = () => {
          if (WM.wakeLock && WM.wakeLock.toggleManual) {
            WM.wakeLock.toggleManual();
          }
        };
      }

      const tagText = $('tag-filter-text');
      if (tagText) {
        tagText.onclick = (e) => {
          e.stopPropagation();
          const curTag = (WM.view && WM.view.getActiveTag) ? WM.view.getActiveTag() : null;
          if (curTag) {
            openObjectsListModal(false, curTag);
          }
        };
      }



      // Обработка клика и долгого тапа для btn-theme-toggle
      const btnTheme = $('btn-theme-toggle');
      if (btnTheme) {
        let themeHoldTimer = null;
        let isThemeLongPress = false;
        let lastLongPressTime = 0;
        let themeTouchStartPt = null;
        let isTouchAction = false;

        // Контекстное меню — срабатывает ТОЛЬКО от реального правого клика мыши на ПК
        btnTheme.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          // Если это долгий тап на телефоне — игнорируем (его уже обработал touchstart)
          if (isTouchAction || (e.pointerType && e.pointerType !== 'mouse')) return;
          if (e.button === 2) {
            toggleNightVision();
          }
        });

        // 1. Смартфон: touchstart
        btnTheme.addEventListener('touchstart', (e) => {
          if (e.touches.length !== 1) return;
          isTouchAction = true;
          isThemeLongPress = false;
          const t = e.touches[0];
          themeTouchStartPt = { x: t.clientX, y: t.clientY };
          clearTimeout(themeHoldTimer);

          themeHoldTimer = setTimeout(() => {
            isThemeLongPress = true;
            lastLongPressTime = Date.now();
            if (navigator.vibrate) navigator.vibrate(45);
            toggleNightVision();
          }, 450);
        }, { passive: true });

        btnTheme.addEventListener('touchmove', (e) => {
          if (!themeTouchStartPt) return;
          const t = e.touches[0];
          if (Math.hypot(t.clientX - themeTouchStartPt.x, t.clientY - themeTouchStartPt.y) > 10) {
            clearTimeout(themeHoldTimer);
          }
        }, { passive: true });

        btnTheme.addEventListener('touchend', (e) => {
          clearTimeout(themeHoldTimer);
          themeTouchStartPt = null;

          if (isThemeLongPress) {
            // Запоминаем время отрыва пальца, чтобы надёжно заблокировать последующий синтетический click
            lastLongPressTime = Date.now();
            e.preventDefault();
            e.stopPropagation();
          }

          // Сбрасываем флаг тача с небольшой задержкой для фильтрации мышиных эмуляций
          setTimeout(() => { isTouchAction = false; }, 400);
        }, { passive: false });

        btnTheme.addEventListener('touchcancel', () => {
          clearTimeout(themeHoldTimer);
          themeTouchStartPt = null;
          isThemeLongPress = false;
          isTouchAction = false;
        });

        // 2. ПК: Долгое удержание левой кнопки мыши
        let mouseHoldTimer = null;
        let mouseIsLong = false;

        btnTheme.addEventListener('mousedown', (e) => {
          if (isTouchAction || e.button !== 0) return;
          mouseIsLong = false;
          clearTimeout(mouseHoldTimer);
          mouseHoldTimer = setTimeout(() => {
            mouseIsLong = true;
            lastLongPressTime = Date.now();
            toggleNightVision();
          }, 450);
        });

        btnTheme.addEventListener('mouseup', () => clearTimeout(mouseHoldTimer));
        btnTheme.addEventListener('mouseleave', () => clearTimeout(mouseHoldTimer));

        // 3. Обычный короткий клик
        btnTheme.onclick = (e) => {
          // Если только что сработал долгий тап или удержание — блокируем клик
          if (isThemeLongPress || mouseIsLong || (Date.now() - lastLongPressTime < 650)) {
            isThemeLongPress = false;
            mouseIsLong = false;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          toggleTheme();
        };
      }

      const chkTail = $('toggle-ui-motiontail');
      const subTail = $('sub-motiontail-settings');
      if (chkTail && subTail) {
        chkTail.checked = uiVis.motiontail !== false;
        subTail.hidden = !chkTail.checked;
        chkTail.onchange = (e) => {
          subTail.hidden = !e.target.checked;
          uiVis.motiontail = e.target.checked; // <-- добавить эту строчку
          if (WM.motionTail) WM.motionTail.setEnabled(e.target.checked);
          updateMotionBtnState();
        };
      }

      const sliderTailLen = $('tail-len-slider');
      const valTailLen = $('tail-len-val');
      if (sliderTailLen && valTailLen) {
        sliderTailLen.oninput = (e) => {
          valTailLen.textContent = e.target.value;
          if (WM.motionTail) WM.motionTail.setLength(e.target.value);
        };
      }

      const colorTail = $('tail-color-select');
      const valColorTail = $('tail-color-val');
      if (colorTail && valColorTail) {
        colorTail.oninput = (e) => {
          valColorTail.textContent = e.target.value;
          if (WM.motionTail) WM.motionTail.setColor(e.target.value);
        };
      }


      WM.quickMenu = {
        open: openQuickMenu,
        close: closeQuickMenu,
        isOpen: () => {
          const el = $('quick-menu-overlay');
          return el && !el.hidden;
        },
        wasJustOpened: () => (Date.now() - quickMenuJustOpenedTime < 450)
      };

      const btnGpsDist = $('btn-gps-dist');
      if (btnGpsDist) {
        btnGpsDist.onclick = () => {
          if (WM.gpsDist && WM.gpsDist.toggle) WM.gpsDist.toggle();
        };
      }

      const btnRays = $('btn-rays-toggle');
      if (btnRays) {
        btnRays.onclick = () => {
          if (isSkyCircleOpen()) {
            // Если полноценный круг открыт из быстрого меню — закрываем его
            closeSkyCircle(true);
            showToast('☀️ Световой круг закрыт');
            return;
          }

          if (isSkyMiniOpen) {
            // 3-е нажатие: выключаем и облегчённый круг, и азимуты
            setSkyMiniOpen(false);
            infoHudConfig.rays = false;
            WM.api.store.set('wm_info_hud_items', JSON.stringify(infoHudConfig));
            if ($('toggle-info-rays')) $('toggle-info-rays').checked = false;
            updateRays(null, true);
            updateInfoHudUI();
            updateRaysBtnState();
            showToast('✨ Азимуты и световой круг скрыты');
          } else if (infoHudConfig.rays) {
            // 2-е нажатие: включаем облегчённый световой круг прямо на экране
            infoHudConfig.rays = false;
            WM.api.store.set('wm_info_hud_items', JSON.stringify(infoHudConfig));
            if ($('toggle-info-rays')) $('toggle-info-rays').checked = false;
            setSkyMiniOpen(true);
            updateRays(null, true);
            updateInfoHudUI();
            updateRaysBtnState();
            showToast('☀️ Световой круг на экране (нажмите ещё раз для скрытия)');
          } else {
            // 1-е нажатие: включаем обычные лучи азимутов
            infoHudConfig.rays = true;
            WM.api.store.set('wm_info_hud_items', JSON.stringify(infoHudConfig));
            if ($('toggle-info-rays')) $('toggle-info-rays').checked = true;
            updateRays(null, true);
            updateInfoHudUI();
            updateRaysBtnState();
            showToast('✨ Азимуты включены (ещё раз — световой круг на экране)');
          }

          if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
            WM.appProfiles.notifyUserModified();
          }
        };
      }
      if (WM.map) {
        WM.map.on('moveend', () => {
          if (isSkyMiniOpen) renderSkyMiniOverlay(null, true);
        });
      }
      updateRaysBtnState();

      // Инициализация поднастроек круга дальности
      const chkRR = $('toggle-ui-rangering');
      const subRR = $('sub-rangering-settings');
      if (chkRR && subRR) {
        // Устранение бага: сразу синхронизируем видимость поднастроек с состоянием чекбокса при старте
        subRR.hidden = !chkRR.checked;
        chkRR.onchange = (e) => {
          subRR.hidden = !e.target.checked;
          if (WM.rangeRing) WM.rangeRing.setEnabled(e.target.checked);
        };
      }

      const sliderRadius = $('rr-radius-slider');
      const valRadius = $('rr-radius-val');
      if (sliderRadius && valRadius && WM.rangeRing) {
        sliderRadius.value = Math.round(WM.rangeRing.getRadiusRatio() * 100);
        valRadius.textContent = sliderRadius.value + '%';
        sliderRadius.oninput = (e) => {
          valRadius.textContent = e.target.value + '%';
          WM.rangeRing.setRadiusRatio(e.target.value / 100);
        };
      }

      const chkAxes = $('toggle-rr-axes');
      const wrapAxesSub = $('rr-axes-sub-options');
      if (chkAxes && WM.rangeRing) {
        chkAxes.checked = WM.rangeRing.getShowAxes();
        if (wrapAxesSub) wrapAxesSub.hidden = !chkAxes.checked;
        chkAxes.onchange = (e) => {
          if (wrapAxesSub) wrapAxesSub.hidden = !e.target.checked;
          WM.rangeRing.setShowAxes(e.target.checked);
        };
      }

      const sliderAxisLen = $('rr-axis-len-slider');
      const valAxisLen = $('rr-axis-len-val');
      if (sliderAxisLen && valAxisLen && WM.rangeRing) {
        sliderAxisLen.value = Math.round(WM.rangeRing.getAxisLengthRatio() * 100);
        valAxisLen.textContent = (sliderAxisLen.value / 100).toFixed(2) + 'x';
        sliderAxisLen.oninput = (e) => {
          valAxisLen.textContent = (e.target.value / 100).toFixed(2) + 'x';
          WM.rangeRing.setAxisLengthRatio(e.target.value / 100);
        };
      }

      const colorRR = $('rr-color-select');
      const valColorRR = $('rr-color-val');
      if (colorRR && valColorRR && WM.rangeRing) {
        colorRR.value = WM.rangeRing.getColor();
        valColorRR.textContent = colorRR.value;
        colorRR.oninput = (e) => {
          valColorRR.textContent = e.target.value;
          WM.rangeRing.setColor(e.target.value);
        };
      }

      // Новые контролы: размер шрифта и цвет цифр
      const sliderFontSize = $('rr-font-size-slider');
      const valFontSize = $('rr-font-size-val');
      if (sliderFontSize && valFontSize && WM.rangeRing) {
        sliderFontSize.value = WM.rangeRing.getFontSize();
        valFontSize.textContent = sliderFontSize.value + ' px';
        sliderFontSize.oninput = (e) => {
          valFontSize.textContent = e.target.value + ' px';
          WM.rangeRing.setFontSize(e.target.value);
        };
      }

      const colorTextRR = $('rr-text-color-select');
      const valColorTextRR = $('rr-text-color-val');
      if (colorTextRR && valColorTextRR && WM.rangeRing) {
        colorTextRR.value = WM.rangeRing.getTextColor();
        valColorTextRR.textContent = colorTextRR.value;
        colorTextRR.oninput = (e) => {
          valColorTextRR.textContent = e.target.value;
          WM.rangeRing.setTextColor(e.target.value);
        };
      }

      const chkQm = $('toggle-qm-enabled');
      if (chkQm) {
        chkQm.onchange = (e) => {
          const sub = $('quick-menu-settings-sub');
          if (sub) sub.hidden = !e.target.checked;
        };
      }

      const chkCm = $('toggle-cm-enabled');
      if (chkCm) {
        chkCm.onchange = (e) => {
          const sub = $('context-menu-settings-sub');
          if (sub) sub.hidden = !e.target.checked;
        };
      }

      const chkInfoToggle = $('toggle-ui-infomenu');
      if (chkInfoToggle) {
        chkInfoToggle.onchange = (e) => {
          const sub = $('sub-infomenu-settings');
          if (sub) sub.hidden = !e.target.checked;
        };
      }

      // Кнопка сворачивания виджета на самой карте
      const minBtn = $('info-hud-toggle-btn');
      const hudHeader = $('info-hud-header');
      const hudEl = $('info-hud');

      function setInfoHudCollapsed(isCollapsed) {
        if (!hudEl) return;
        hudEl.classList.toggle('collapsed', isCollapsed);
        if (minBtn) {
          minBtn.innerHTML = isCollapsed ? '📊<span style="font-size:10px;margin-left:1px;">▸</span>' : '◀';
          minBtn.title = isCollapsed ? 'Развернуть инфо-панель' : 'Свернуть в левый бок';
        }
        try {
          localStorage.setItem('wm_info_hud_collapsed', isCollapsed ? 'true' : 'false');
        } catch (e) {}
        if (!isCollapsed) {
          updateInfoHudUI();
        }
        updateBottomLeftButtonsStack(); // <-- ДОБАВИТЬ: обновить подсветку кнопки
      }

      // <-- ДОБАВИТЬ: вызов/закрытие панели из стека слева внизу
      window.toggleInfoHud = () => {
        if (hudEl) setInfoHudCollapsed(!hudEl.classList.contains('collapsed'));
      };

      // Восстановление состояния из памяти
      const isSavedCollapsed = localStorage.getItem('wm_info_hud_collapsed') !== 'false';
      if (hudEl) {
        setInfoHudCollapsed(isSavedCollapsed);
      } else if (minBtn) {
        minBtn.textContent = '◀';
        minBtn.title = 'Свернуть в левый бок';
      }

      // Клик по ВСЕЙ области шапки сворачивает/разворачивает меню
      if (hudHeader) {
        hudHeader.onclick = () => {
          const isCol = !hudEl.classList.contains('collapsed');
          setInfoHudCollapsed(isCol);
        };
      }

      // Свайпы и клики по кнопкам листания дней астрономии
      const hudContent = $('info-hud-content');
      if (hudContent) {
        let touchEndTimer = null;
        hudContent.addEventListener('touchstart', () => {
          clearTimeout(touchEndTimer);
          hudContent._isUserTouching = true;
        }, { passive: true });

        const finishHudTouch = () => {
          clearTimeout(touchEndTimer);
          touchEndTimer = setTimeout(() => {
            hudContent._isUserTouching = false;
            if (hudContent._pendingHudUpdate) {
              hudContent._pendingHudUpdate = false;
              updateInfoHudUI();
            }
          }, 220);
        };
        hudContent.addEventListener('touchend', finishHudTouch, { passive: true });
        hudContent.addEventListener('touchcancel', finishHudTouch, { passive: true });

        // Запоминание открытости спойлеров (дальше идёт твой существующий код)
        hudContent.addEventListener('toggle', (e) => {
          const details = e.target.closest('details[data-spoiler]');
          if (!details) return;
          const key = details.dataset.spoiler;
          if (key && hudSpoilersState[key] !== undefined) {
            hudSpoilersState[key] = details.open;
            if ((key === 'weather' || key === 'extra') && details.open) {
              const c = WM.map ? WM.map.getCenter() : { lat: 55.75, lng: 37.62 };
              const curKey = `${c.lat.toFixed(1)}_${c.lng.toFixed(1)}`;
              const hasExtraFields = !!(weatherCacheData && weatherCacheData.hourly && Array.isArray(weatherCacheData.hourly.cloud_cover));
              if (!weatherCacheData || weatherCacheKey !== curKey || (key === 'extra' && !hasExtraFields)) {
                loadWeatherIfNeeded(c.lat, c.lng);
              }
            }
          }
        }, true);
        let astroTouchX = 0;
        let astroTouchY = 0;

        hudContent.addEventListener('touchstart', (e) => {
          if (e.touches.length === 1) {
            astroTouchX = e.touches[0].clientX;
            astroTouchY = e.touches[0].clientY;
          }
        }, { passive: true });

        hudContent.addEventListener('touchend', (e) => {
          if (e.changedTouches.length === 1) {
            // Если свайп был внутри горизонтальной ленты почасового прогноза — не переключаем день!
            if (e.target.closest('.ih-hourly-scroll')) return;

            const dx = e.changedTouches[0].clientX - astroTouchX;
            const dy = e.changedTouches[0].clientY - astroTouchY;
            if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.3) {
              const target = e.target.closest('.ih-astro-ctrl, .ih-astro-swipe-area, .ih-astro-section');
              if (target) {
                if (dx < 0) changeAstroDay(1);   // Свайп влево: день вперед
                else changeAstroDay(-1);         // Свайп вправо: день назад
              }
            }
          }
        }, { passive: true });

        hudContent.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-astro-action]');
          if (!btn) return;
          e.stopPropagation();
          const action = btn.dataset.astroAction;
          if (action === 'prev') changeAstroDay(-1);
          else if (action === 'next') changeAstroDay(1);
          else if (action === 'reset') resetAstroDay();
        });
      }

      // КНОПКА СБРОСА ВСЕХ НАСТРОЕК
      const btnResetAll = $('btn-reset-all-settings');
      if (btnResetAll) {
        btnResetAll.onclick = () => {
          if (!confirm('Сбросить все настройки приложения по умолчанию? (Цвета, стили контуров, режимы и фильтры будут возвращены к исходным значениям)')) return;

          // 1. Ставим флаг: запрещаем demRelief.js перезаписывать старый конфиг при перезагрузке
          window._wmResetting = true;

          // 2. Очищаем все сохранённые ключи настроек
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith('wm_') && k !== 'wm_user_markers' && k !== 'wm_ruler_tracks' && k !== 'wm_ruler_points' && k !== 'wm_saved_coords') {
              try { localStorage.removeItem(k); } catch (e) {}
            }
          }

          showToast('Настройки сброшены! Перезагрузка…', 1500);
          setTimeout(() => window.location.reload(), 500);
        };
      }
      const btnResetSlice3d = $('btn-reset-slice3d');
      if (btnResetSlice3d) {
        btnResetSlice3d.onclick = () => {
          if (!confirm('Сбросить настройки 3D-среза и вернуть меню выбора пресета при следующем запуске?')) return;

          if (WM.slice3d && WM.slice3d.resetAllSettings) {
            WM.slice3d.resetAllSettings({ closeIfOpen: true });
          } else {
            ['wm_s3d_st', 'wm_s3d_onboarded', 'wm_water_tune_cfg', 'wm_creep_dev_cfg', 'wm_night_dev_cfg']
              .forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
          }

          showToast('🧊 3D-модуль сброшен. При следующем открытии появится окно выбора пресета.');
        };
      }
            // Таймер обновления виджета каждую секунду
       setInterval(() => {
        if (document.hidden) return;
        const hud = $('info-hud');
        if (!hud || hud.classList.contains('collapsed')) return;

        if (!infoHudConfig.time) return;
        const content = $('info-hud-content');
        if (!content) return;

        const timeEl = content.querySelector('.js-ih-time');
        const dateEl = content.querySelector('.js-ih-date');
        if (!timeEl) {
          updateInfoHudUI();
          return;
        }
        const now = new Date();
        const tStr = now.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const dStr = now.toLocaleDateString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
        if (timeEl.textContent !== tStr) timeEl.textContent = tStr;
        if (dateEl && dateEl.textContent !== dStr) dateEl.textContent = dStr;
      }, 1000);

      // Полная перерисовка астрономии и координат — раз в 30 секунд или по событиям карты
      setInterval(() => {
        if (!document.hidden) updateInfoHudUI();
      }, 30000);

      const savedVecZoom = parseFloat(WM.api.store.get('wm_vector_zoom'));
      if (isFinite(savedVecZoom) && savedVecZoom >= 10 && savedVecZoom <= 18) {
        C.VECTOR_ZOOM = savedVecZoom;
      }


      applyUIVisibility();

      initFloatingDock();

      // ДОБАВЬТЕ ЭТУ СТРОКУ СЮДА:
      applyRasterCSS(rasterStyle);

      const chkAutoHover = $('toggle-auto-hover');
      if (chkAutoHover) chkAutoHover.checked = autoHoverEnabled;
      const chkAutoDetails = $('toggle-auto-details');
      if (chkAutoDetails) {
        chkAutoDetails.checked = autoDetailsEnabled;
        chkAutoDetails.onchange = updateAutoDetailsSubVisibility;
      }
      
      const chkDetailsCrosshair = $('toggle-auto-details-crosshair');
      if (chkDetailsCrosshair) {
        chkDetailsCrosshair.checked = autoDetailsCrosshairOnly;
        chkDetailsCrosshair.onchange = updateAutoDetailsSubVisibility;
      }
      updateAutoDetailsSubVisibility();

      // --- НАЧАЛО ВСТАВКИ: Инициализация постоянного кэша и связь с SW ---
      function syncSWNoTrim(enabled) {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'SET_NO_TRIM_TILES',
            value: enabled
          });
        }
      }

      const noEvictObjs = WM.api.store.get('wm_no_evict_objects') === 'true';
      const noEvictTiles = WM.api.store.get('wm_no_evict_tiles') === 'true';

      const chkNoEvictObjs = $('toggle-no-evict-objects');
      if (chkNoEvictObjs) chkNoEvictObjs.checked = noEvictObjs;
      const chkNoEvictTiles = $('toggle-no-evict-tiles');
      if (chkNoEvictTiles) chkNoEvictTiles.checked = noEvictTiles;

      if (navigator.serviceWorker) {
        navigator.serviceWorker.ready.then(() => syncSWNoTrim(noEvictTiles));
      }

      const radios = document.querySelectorAll('input[name="app-work-mode"]');
      radios.forEach(r => {
        if (r.value === workMode) r.checked = true;
      });

      // Таймер обновляет лимиты каждую секунду, только если приложение на экране
      setInterval(() => {
        if (!document.hidden) updateLimitHUD();
      }, 1000);
      updateLimitHUD(); 

      const btnGetKeyTop = $('btn-get-key-top');
      if (btnGetKeyTop) {
        btnGetKeyTop.onclick = openKeysSettings;
      }

      const tagBadge = $('tag-filter-badge');
      if (tagBadge) {
        tagBadge.onclick = (e) => {
          if (e.target.closest('#tag-filter-refresh, #tag-filter-clear')) return;
          const curTag = (WM.view && WM.view.getActiveTag) ? WM.view.getActiveTag() : null;
          if (curTag) {
            openObjectsListModal(false, curTag);
          }
        };
      }

      const clearTagBtn = $('tag-filter-clear');
      if (clearTagBtn) {
        clearTagBtn.onclick = (e) => {
          e.stopPropagation(); // Не открывать окно при клике на крестик
          if (WM.view && WM.view.clearTagFilter) {
            WM.view.clearTagFilter();
          }
        };
      }

      const refreshTagBtn = $('tag-filter-refresh');
      if (refreshTagBtn) {
        refreshTagBtn.onclick = async (e) => {
          e.stopPropagation(); // Не открывать окно при клике на обновление
          if (refreshTagBtn.disabled) return;
          refreshTagBtn.disabled = true;
          refreshTagBtn.classList.remove('spinning');
          void refreshTagBtn.offsetWidth;
          refreshTagBtn.classList.add('spinning');

          const curTag = WM.view.getActiveTag();
          const textEl = $('tag-filter-text');
          const prevText = textEl ? textEl.textContent : '';
          if (textEl && curTag) textEl.textContent = `🏷️ «${curTag.title}» ⏳`;
          try {
            if (curTag && WM.loader && WM.loader.fetchCategoryInBounds) {
              showToast(`🏷️ Поиск «${curTag.title}» в текущей области…`, 1300);
              await WM.loader.fetchCategoryInBounds(curTag);
            }
          } finally {
            refreshTagBtn.disabled = false;
            refreshTagBtn.classList.remove('spinning');
            if (textEl && curTag && textEl.textContent.endsWith('⏳')) {
              textEl.textContent = prevText;
            }
          }
        };
      }

      const hybridSlider = $('hybrid-zoom-slider');
      const hybridVal = $('hybrid-zoom-val');
      const hybridWrap = $('hybrid-zoom-wrap');
      if (hybridSlider && hybridVal) {
        hybridSlider.value = C.VECTOR_ZOOM;
        hybridVal.textContent = `зум ${parseFloat(C.VECTOR_ZOOM).toFixed(1)}`;
        hybridSlider.oninput = (e) => {
          hybridVal.textContent = `зум ${parseFloat(e.target.value).toFixed(1)}`;
        };
      }

      function updateHybridSliderVisibility() {
        if (!hybridWrap) return;
        const checked = document.querySelector('input[name="app-work-mode"]:checked');
        hybridWrap.style.display = (checked && checked.value === 'hybrid') ? 'block' : 'none';
      }

      document.querySelectorAll('input[name="app-work-mode"]').forEach(r => {
        r.addEventListener('change', updateHybridSliderVisibility);
      });
      updateHybridSliderVisibility();

      



      const btnForceRefresh = $('btn-force-refresh');
      if (btnForceRefresh) {
        btnForceRefresh.onclick = async () => {
          btnForceRefresh.classList.remove('spinning');
          void btnForceRefresh.offsetWidth;
          btnForceRefresh.classList.add('spinning');

          // 1. Сброс лимитов API Wikimapia
          WM.api.resetAllLimits();
          if (WM.antiSpoof) WM.antiSpoof.reset();
          updateLimitHUD();

          // 2. Обновление публичных меток
          if (WM.sharedMarkers && WM.sharedMarkers.fetchRemoteMarkers) {
            WM.sharedMarkers.fetchRemoteMarkers();
          }

          // 3. Растровые подложки и спутниковые карты (TileLayer)
          // 3. Кадастровые слои НСПД (до tileRetry, чтобы сразу перезагрузить сбойные тайлы с новым RANDOM)
          const cadastreRetried = WM.cadastre?.reloadMissingTiles
            ? WM.cadastre.reloadMissingTiles({ force: true })
            : 0;

          // 4. Растровые подложки и спутниковые карты (TileLayer)
          let rasterRetried = 0;
          if (window.WM && WM.tileRetry) {
            rasterRetried = WM.tileRetry.retryAllNow();
          }

          // 5. Умная догрузка недостающих векторных и процедурных слоёв
          const demRetried = WM.demRelief?.reloadMissingTiles
            ? await WM.demRelief.reloadMissingTiles({ force: true })
            : 0;
          const treesRetried = WM.canopy?.reloadMissingTiles ? WM.canopy.reloadMissingTiles() : 0;
          const roadsRetried = WM.vectorRoads?.reloadMissingTiles ? WM.vectorRoads.reloadMissingTiles() : 0;
          if (WM.terrainOverlays && WM.terrainOverlays.clearCache) {
            WM.terrainOverlays.clearCache();
          }
          const etomestoRes = (WM.imageOverlay && typeof WM.imageOverlay.refreshDynamicEtomestoAt === 'function' && WM.map)
            ? await WM.imageOverlay.refreshDynamicEtomestoAt(WM.map.getCenter())
            : null;

          // 6. Векторные объекты Wikimapia
          if (WM.loader) {
            if (WM.loader.retryNow) WM.loader.retryNow(true);
            if (WM.loader.loadVisibleNow) WM.loader.loadVisibleNow();
          }

          // 7. Точка в центре перекрестия
          const pickerMode = WM.picker ? WM.picker.getMode() : 'cross';
          if (pickerMode === 'cross' && WM.picker.fetchAtCrosshair) {
            await WM.picker.fetchAtCrosshair();
          }

          setTimeout(() => btnForceRefresh.classList.remove('spinning'), 700);

          // Информативный отчёт
          const sumRetried = rasterRetried + cadastreRetried + demRetried + treesRetried + roadsRetried;
          const etomestoAdded = etomestoRes ? (etomestoRes.addedTotal || 0) : 0;
          const etomestoLayers = etomestoRes ? (etomestoRes.layersCount || 0) : 0;
          const etomestoErrors = etomestoRes && Array.isArray(etomestoRes.errors) ? etomestoRes.errors.length : 0;

          if (WM.ui && WM.ui.showToast) {
            if (etomestoLayers > 0) {
              if (etomestoAdded > 0) {
                const extra = sumRetried > 0 ? ` · прочих тайлов: ${sumRetried}` : '';
                WM.ui.showToast(`🔄 ЭтоМесто: подгружено новых тайлов: ${etomestoAdded}${extra}`);
              } else if (etomestoErrors >= etomestoLayers) {
                WM.ui.showToast('⚠️ Не удалось догрузить ЭтоМесто (проверьте сеть или прокси)');
              } else if (sumRetried > 0) {
                WM.ui.showToast(`🔄 Догружено тайлов: ${sumRetried} · ЭтоМесто: участок уже покрыт`);
              } else {
                WM.ui.showToast('✅ ЭтоМесто: участок уже покрыт, данные актуальны');
              }
            } else if (sumRetried > 0) {
              WM.ui.showToast(`🔄 Догружено недостающих тайлов: ${sumRetried}`);
            } else {
              WM.ui.showToast('✅ Карта и все слои актуальны, данные обновлены');
            }
          }
        };
      }

      $('btn-settings-add-overlay')?.addEventListener('click', () => {
        $('modal')?.classList.remove('open');
        WM.imageOverlay.openAddDialog();
      });
      $('btn-settings-list-overlay')?.addEventListener('click', () => {
        $('modal')?.classList.remove('open');
        WM.imageOverlay.openManager();
      });

      $('btn-settings-vector-overlays')?.addEventListener('click', () => {
        $('modal')?.classList.remove('open');
        clearHistoryState('modal');
        if (WM.vectorOverlays && WM.vectorOverlays.open) {
          WM.vectorOverlays.open();
        }
      });

      $('toggle-cadastre-enabled')?.addEventListener('change', (e) => {
        if (WM.setLayersPanelVis) WM.setLayersPanelVis({ cadastre: e.target.checked });
      });

      $('toggle-cadastre-map-btn')?.addEventListener('change', (e) => {
        if (WM.cadastre && WM.cadastre.setShowMapControl) {
          WM.cadastre.setShowMapControl(e.target.checked);
        }
      });

      $('btn-settings-open-cadastre')?.addEventListener('click', () => {
        if (WM.setLayersPanelVis) WM.setLayersPanelVis({ cadastre: true });
        $('modal')?.classList.remove('open');
        clearHistoryState('modal');
        if (WM.cadastre && WM.cadastre.open) WM.cadastre.open();
      });


      $('tabs').onclick = e => {
        const t = e.target.dataset.tab;
        if (t) {
          tab = t;
          if ($('sheet')?.classList.contains('mini')) setSheetState('normal');
          renderBody();
          if (cur && cur.obj && cur.detail) maybeRevalidatePlace(cur.obj, cur.lang || 'ru');
        }
      };
      $('sheet-close').onclick = closeSheet;
      $('sheet-expand').onclick = () => {
        const sheetEl = $('sheet');
        if (!sheetEl) return;
        if (sheetEl.classList.contains('mini') || sheetEl.classList.contains('full')) {
          setSheetState('normal');
        } else {
          setSheetState('full');
        }
      };
      $('hover-pill').onclick = () => WM.picker.openHover();
      $('lb-close').onclick = () => closeLightbox(true);

      window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !$('lightbox').hidden) {
          $('lightbox').hidden = true;
          resetLbTransform();
        }
      });

      $('btn-mode-toggle').onclick = () => {
        WM.picker.toggleMode();
        if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
          WM.appProfiles.notifyUserModified();
        }
      };

      if ($('btn-polygons')) {
        $('btn-polygons').onclick = () => {
          if (WM.polygons && WM.polygons.toggleTool) WM.polygons.toggleTool();
        };
      }

      initSearchUI();
      initObjectsListModal(); 
      initLightboxGestures();
      initSheetGestures();
      initMobileTooltips();
      initQuickMenu();
      initContextMenu();
      initCoordsModal();
      if (WM.wmWrite && WM.wmWrite.initUI) WM.wmWrite.initUI();
      initPlaceEditor();
      initPdrDiagnosticsUI();
      initVisualCompassAdjustModule(); // <--- ВОТ СЮДА!
      initINaturalistUI(); 
      initDemReliefUI();
      initCanopyColorsUI(); 
      initRightDockPresetsUI();
      initFaqUI();


      // Синхронизация обоих чекбоксов автоперехода в реальном времени:
      const chkPdrAuto1 = $('toggle-pdr-auto-engage');
      const chkPdrAuto2 = $('toggle-dead-reckon');
      if (chkPdrAuto1 && chkPdrAuto2) {
        chkPdrAuto1.addEventListener('change', () => { chkPdrAuto2.checked = chkPdrAuto1.checked; });
        chkPdrAuto2.addEventListener('change', () => { chkPdrAuto1.checked = chkPdrAuto2.checked; });
      }

      // Клик по верхней плашке статуса открывает меню объектов
      const statusBar = $('status');
      if (statusBar) {
        statusBar.onclick = () => openObjectsListModal(false);
      }

      const onVecInput = () => {
        const cfg = readVectorInputs();
        $('vec-stroke-color-val').textContent = cfg.color;
        $('vec-stroke-width-val').textContent = cfg.weight + ' px';
        $('vec-fill-color-val').textContent = cfg.fillColor;
        $('vec-fill-opacity-val').textContent = Math.round(cfg.fillOpacity * 100) + '%';
        $('vec-hover-color-val').textContent = cfg.hoverColor;
        $('vec-sel-color-val').textContent = cfg.selectedColor;
        WM.view.applyVectorStyle(cfg);
      };

      ['vec-stroke-color', 'vec-stroke-width', 'vec-fill-color', 'vec-fill-opacity', 'vec-hover-color', 'vec-sel-color']
        .forEach(id => { $(id).oninput = onVecInput; });

      const onRastInput = () => {
        const cfg = readRasterInputs();
        $('rast-opacity-val').textContent = cfg.opacity + '%';
        $('rast-contrast-val').textContent = cfg.contrast + '%';
        $('rast-saturate-val').textContent = cfg.saturate + '%';
        $('rast-brightness-val').textContent = cfg.brightness + '%';
        $('rast-tint-color-val').textContent = cfg.tintColor;
        applyRasterCSS(cfg);
      };

      ['rast-opacity', 'rast-contrast', 'rast-saturate', 'rast-brightness', 'rast-shadow', 'rast-invert', 'rast-tint-enabled', 'rast-tint-color', 'rast-width']
      .forEach(id => {
        const elem = $(id);
        if (elem) {
          elem.oninput = onRastInput;
          elem.onchange = onRastInput;
        }
      });

      // Обновление текстового бейджа при движении ползунка
      $('rast-width').addEventListener('input', (e) => {
        $('rast-width-val').textContent = formatMorphLabel(parseFloat(e.target.value) || 0);
      });

      // Автоматически скрывать/показывать палитру цвета при переключении галочки
      $('rast-tint-enabled').addEventListener('change', (e) => {
        const row = $('rast-tint-color-row');
        if (row) row.style.display = e.target.checked ? 'flex' : 'none';
      });

      $('rast-tint-color').addEventListener('input', (e) => {
        $('rast-tint-color-val').textContent = e.target.value;
      });

      $('btn-reset-vector-style').onclick = () => {
        const def = WM.view.getDefaultVectorStyle();
        $('vec-stroke-color').value = def.color;
        $('vec-stroke-width').value = def.weight;
        $('vec-fill-color').value = def.fillColor;
        $('vec-fill-opacity').value = Math.round(def.fillOpacity * 100);
        $('vec-hover-color').value = def.hoverColor;
        $('vec-sel-color').value = def.selectedColor;
        onVecInput();
      };

      $('btn-reset-raster-style').onclick = () => {
      $('rast-opacity').value = DEFAULT_RASTER_STYLE.opacity;
      $('rast-contrast').value = DEFAULT_RASTER_STYLE.contrast;
      $('rast-saturate').value = DEFAULT_RASTER_STYLE.saturate;
      $('rast-brightness').value = DEFAULT_RASTER_STYLE.brightness;
      $('rast-shadow').checked = DEFAULT_RASTER_STYLE.shadow;
      $('rast-invert').checked = DEFAULT_RASTER_STYLE.invert;
      $('rast-width').value = 0;
      $('rast-width-val').textContent = formatMorphLabel(0);
      $('rast-tint-enabled').checked = DEFAULT_RASTER_STYLE.tintEnabled;
      $('rast-tint-color').value = DEFAULT_RASTER_STYLE.tintColor;
      $('rast-tint-color-val').textContent = DEFAULT_RASTER_STYLE.tintColor;
      const row = $('rast-tint-color-row');
      if (row) row.style.display = DEFAULT_RASTER_STYLE.tintEnabled ? 'flex' : 'none';
      onRastInput();
    };



      // === ВСТАВИТЬ СЮДА: ЛОГИКА ТРЕКЕРА В НАСТРОЙКАХ ===
      function renderTrackSettingsList() {
        const container = $('track-settings-list');
        if (!container || !WM.tracker) return;
        container.innerHTML = '';
        const list = WM.tracker.getTracks();

        if (!list.length) {
          container.innerHTML = '<div class="muted" style="padding: 10px;">Сохранённых треков пока нет.</div>';
          return;
        }

        list.forEach(t => {
          const isHidden = t.visible === false;
          const isSharedIcon = t.isShared ? (t.sharePassword ? '🔒' : '🌐') : '☁️';
          const isSharedTitle = t.isShared 
            ? (t.sharePassword ? 'В защищённой комнате (нажмите для смены)' : 'Опубликован публично (нажмите для настроек)') 
            : 'Поделиться в облако';

          const item = document.createElement('div');
          item.className = 'track-setting-item';
          item.innerHTML = `
            <div class="track-setting-color" style="background-color: ${t.color || '#ef4444'};"></div>
            <div class="track-setting-info">
              <b class="track-setting-name">${escapeHtml(t.name)}</b>
              <span class="track-setting-dist">${fmtDistance(t.distance)} · ${t.points ? t.points.length : 0} точек</span>
            </div>
            <div class="track-setting-actions">
              <button type="button" class="icon-btn-sm js-vis" title="${isHidden ? 'Показать на карте' : 'Скрыть'}">${isHidden ? '🕶️' : '👁️'}</button>
              <button type="button" class="icon-btn-sm js-zoom" title="Показать на карте">🎯</button>
              <button type="button" class="icon-btn-sm js-share" title="${isSharedTitle}">${isSharedIcon}</button>
              <button type="button" class="icon-btn-sm js-rename" title="Переименовать">✏️</button>
              <button type="button" class="icon-btn-sm js-gpx" title="Скачать GPX">💾</button>
              <button type="button" class="icon-btn-sm js-del" style="color:var(--danger);" title="Удалить">🗑️</button>
            </div>
          `;

          item.querySelector('.js-vis').onclick = () => {
            WM.tracker.toggleTrackVisibility(t.id);
            renderTrackSettingsList();
          };
          item.querySelector('.js-zoom').onclick = () => {
            $('modal').classList.remove('open');
            WM.tracker.zoomToTrack(t.id);
          };
          item.querySelector('.js-share').onclick = () => {
            if (WM.tracker && WM.tracker.openShareModal) {
              WM.tracker.openShareModal(t);
            }
          };
          item.querySelector('.js-rename').onclick = () => {
            const newName = prompt('Новое название трека:', t.name);
            if (newName) {
              WM.tracker.renameTrack(t.id, newName);
              renderTrackSettingsList();
            }
          };
          item.querySelector('.js-gpx').onclick = () => {
            WM.tracker.exportGpx(t.id);
          };
          item.querySelector('.js-del').onclick = () => {
            if (confirm(`Удалить трек «${t.name}»?`)) {
              WM.tracker.deleteTrack(t.id);
              renderTrackSettingsList();
            }
          };

          container.appendChild(item);
        });
      }
      window.renderTrackSettingsList = renderTrackSettingsList;

      // Привязка кнопки импорта GPX/GeoJSON файлов
      const importInput = $('track-import-input');
      $('btn-track-import-file')?.addEventListener('click', () => importInput?.click());
      importInput?.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            WM.tracker.importFile(ev.target.result, file.name);
            renderTrackSettingsList();
            showToast(`✅ Трек «${file.name}» успешно загружен`);
          } catch (err) {
            alert('Ошибка чтения трека: ' + err.message);
          }
          importInput.value = '';
        };
        reader.readAsText(file);
      });

      $('track-line-width-slider')?.addEventListener('input', (e) => {
        if ($('track-line-width-val')) $('track-line-width-val').textContent = e.target.value + ' px';
      });
      $('track-line-opacity-slider')?.addEventListener('input', (e) => {
        if ($('track-line-opacity-val')) $('track-line-opacity-val').textContent = e.target.value + '%';
      });

      $('btn-track-download-by-pass')?.addEventListener('click', () => {
        const dlModal = $('modal-track-download-pass');
        if (dlModal) {
          dlModal.classList.add('open');
          pushHistoryState('trackDlPass');
        }
      });

      // ===================================================


      // Функция динамического описания режимов камеры
      function updateCameraModeHint(mode) {
        const hintEl = $('track-camera-mode-hint');
        if (!hintEl) return;
        const hints = {
          'auto': '🎯 Авторежим: камера следует за GPS. При ручном сдвиге карты открепляется и автоматически возвращается через 30 секунд бездействия.',
          'soft_auto': '🍃 Мягкий авторежим: если GPS виден на экране, камера возвращается через 5 секунд после сдвига. Если сместились далеко — остаётся свободной.',
          'locked': '🔒 Всегда привязана: камера намертво зафиксирована на позиции GPS и блокирует ручное смещение карты.',
          'free': '🔓 Свободная: камера никогда не смещается сама, вы управляете картой полностью вручную.'
        };
        hintEl.textContent = hints[mode] || hints['auto'];
      }

      // Привязка слушателя изменения селектора
      $('track-camera-mode-select')?.addEventListener('change', (e) => {
        updateCameraModeHint(e.target.value);
      });

      $('btn-settings').onclick = () => {
        // СВОРАЧИВАЕМ ВСЕ СПОЙЛЕРЫ ПО УМОЛЧАНИЮ
        document.querySelectorAll('#modal details.spoiler').forEach(d => {
          d.open = false;
        });

        // <-- ВСТАВИТЬ СЮДА:
        updateBatteryOptimizationUI();
        updateAndroidPermissionsUI();
        renderPieSettingsUI();

        if (WM.appProfiles && WM.appProfiles.renderSettingsSpoiler) {
          WM.appProfiles.renderSettingsSpoiler();
        }
        if (WM.wmWrite && WM.wmWrite.syncSettingsConfigInputs) {
          WM.wmWrite.syncSettingsConfigInputs();
        }




        // <-- Добавьте сюда вызов отрисовки списка и синхронизацию полей трекера:
        if (window.renderTrackSettingsList) {
          window.renderTrackSettingsList();
        }

        const chkDisableWm = $('toggle-disable-wikimapia');
        if (chkDisableWm) {
          chkDisableWm.checked = WM.isWikimapiaDisabled ? WM.isWikimapiaDisabled() : false;
        }

        if (WM.canopy && WM.canopy.getVersion) {
          const curCanopyVer = WM.canopy.getVersion();
          document.querySelectorAll('input[name="canopy-height-version"]').forEach(r => {
            r.checked = (r.value === curCanopyVer);
          });
        }








        if (WM.demRelief) {
          const demCfg = WM.demRelief.getConfig();
          if ($('dem-hud-toggle-mdow')) $('dem-hud-toggle-mdow').checked = demCfg.mdowEnabled !== false;
          if ($('dem-hud-imhof-defl-slider')) {
            $('dem-hud-imhof-defl-slider').value = Math.round((demCfg.imhofDeflection || 0.35) * 100);
            if ($('dem-hud-imhof-defl-val')) $('dem-hud-imhof-defl-val').textContent = Math.round((demCfg.imhofDeflection || 0.35) * 100) + '%';
          }
          if ($('dem-hud-toggle-hachure')) {
            $('dem-hud-toggle-hachure').checked = !!demCfg.hachureEnabled;
            
          }
          if ($('dem-hud-hachure-type-select')) $('dem-hud-hachure-type-select').value = demCfg.hachureType || 'classic';
          if ($('dem-hud-hachure-density-slider')) {
            $('dem-hud-hachure-density-slider').value = Math.round((demCfg.hachureDensity || 1.0) * 100);
            if ($('dem-hud-hachure-density-val')) $('dem-hud-hachure-density-val').textContent = Math.round((demCfg.hachureDensity || 1.0) * 100) + '%';
          }
          if ($('dem-hud-contour-style-select')) $('dem-hud-contour-style-select').value = demCfg.contourStyle || 'standard';
          if ($('dem-hud-contour-smooth-select')) $('dem-hud-contour-smooth-select').value = demCfg.contourSmoothing || 'chaikin';
          if ($('dem-source-select')) $('dem-source-select').value = demCfg.demSource || 'fabdem';
          if ($('toggle-dem-hillshade')) $('toggle-dem-hillshade').checked = localStorage.getItem('wm_dem_hillshade_enabled') === 'true';

          if ($('dem-hud-hachure-type-select')) $('dem-hud-hachure-type-select').value = demCfg.hachureType || 'contour';
          if ($('dem-hud-hachure-blend-select')) $('dem-hud-hachure-blend-select').value = demCfg.hachureBlendMode || 'multiply';
          if ($('dem-hud-hachure-thinning-slider')) {
            const thPct = Math.round((demCfg.hachureThinning || 0.0) * 100);
            $('dem-hud-hachure-thinning-slider').value = thPct;
            if ($('dem-hud-hachure-thinning-val')) $('dem-hud-hachure-thinning-val').textContent = thPct + '%';
          }

          if ($('toggle-dem-contours')) $('toggle-dem-contours').checked = localStorage.getItem('wm_dem_contours_enabled') === 'true';
          if ($('dem-zfactor-slider')) {
            $('dem-zfactor-slider').value = demCfg.zFactor;
            if ($('dem-zfactor-val')) $('dem-zfactor-val').textContent = `×${parseFloat(demCfg.zFactor).toFixed(1)}`;
          }
          if ($('dem-time-slider')) {
            const center = WM.map ? WM.map.getCenter() : { lat: 55.75, lng: 37.62 };
            const curH = demCfg.manualTimeHour !== undefined ? demCfg.manualTimeHour : 15;
            $('dem-time-slider').value = WM.timeWarp.hourToSlider(curH, center.lat, center.lng);
            if ($('dem-time-val')) {
              const tot = Math.round(curH * 60);
              $('dem-time-val').textContent = `${String(Math.floor(tot / 60) % 24).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`;
            }
          }
          if ($('dem-contour-blend-select')) {
            $('dem-contour-blend-select').value = demCfg.contourBlendMode || 'normal';
          }
          if (WM.demRelief) {
            const demCfg = WM.demRelief.getConfig();
            if ($('dem-blendmode-select')) $('dem-blendmode-select').value = demCfg.blendMode || 'multiply';
          }
          if ($('dem-sunmode-select')) $('dem-sunmode-select').value = demCfg.sunMode || 'suncalc';
          if ($('dem-manual-time-wrap')) $('dem-manual-time-wrap').hidden = (demCfg.sunMode !== 'time');
          if ($('dem-hillshade-opacity')) {
            $('dem-hillshade-opacity').value = Math.round(demCfg.hillshadeOpacity * 100);
            if ($('dem-hillshade-opacity-val')) $('dem-hillshade-opacity-val').textContent = `${Math.round(demCfg.hillshadeOpacity * 100)}%`;
          }
          if ($('dem-contour-step')) $('dem-contour-step').value = demCfg.contourStep || 20;
          if ($('dem-contour-color')) {
            $('dem-contour-color').value = demCfg.contourColor || '#b45309';
            if ($('dem-contour-color-val')) $('dem-contour-color-val').textContent = demCfg.contourColor || '#b45309';
          }
          if ($('dem-contour-opacity')) {
            $('dem-contour-opacity').value = Math.round(demCfg.contourOpacity * 100);
            if ($('dem-contour-opacity-val')) $('dem-contour-opacity-val').textContent = `${Math.round(demCfg.contourOpacity * 100)}%`;
          }
          if ($('toggle-dem-labels')) $('toggle-dem-labels').checked = demCfg.showLabels !== false;
        }


        if (WM.tracker) {
          const tSettings = WM.tracker.getSettings();
          if ($('toggle-track-anomaly-filter')) $('toggle-track-anomaly-filter').checked = tSettings.anomalyFilter !== false;
          if ($('toggle-track-anomaly-vibro')) $('toggle-track-anomaly-vibro').checked = tSettings.anomalyVibro !== false;
          if ($('track-power-profile-select')) $('track-power-profile-select').value = tSettings.powerProfile || 'balanced';
          if ($('toggle-track-wakelock')) $('toggle-track-wakelock').checked = tSettings.keepScreenOn === true;
          if ($('toggle-track-autopause')) $('toggle-track-autopause').checked = tSettings.autoPause === true;
          if ($('toggle-track-step-wake')) $('toggle-track-step-wake').checked = tSettings.useStepSensorToWake !== false;
          if ($('toggle-track-battery-guard')) $('toggle-track-battery-guard').checked = tSettings.batteryGuard !== false;
          if ($('track-altitude-source-select')) $('track-altitude-source-select').value = tSettings.altitudeSource || 'gps';
          if ($('toggle-track-elevation-smoothing')) $('toggle-track-elevation-smoothing').checked = tSettings.altitudeSmoothing !== false;

          // Новые поля:
          if ($('track-default-interval-select')) $('track-default-interval-select').value = tSettings.minIntervalSec || 3;
          if ($('track-default-dist-select')) $('track-default-dist-select').value = tSettings.minDistanceMeters || 5;
          if ($('track-camera-mode-select')) {
              $('track-camera-mode-select').value = tSettings.cameraMode || 'auto';
              updateCameraModeHint(tSettings.cameraMode || 'auto'); // <-- ВЫЗЫВАЕМ ПРИ ОТКРЫТИИ
            }
          
          if ($('track-line-width-slider')) {
            $('track-line-width-slider').value = tSettings.lineWidth || 4;
            if ($('track-line-width-val')) $('track-line-width-val').textContent = (tSettings.lineWidth || 4) + ' px';
          }
          if ($('track-line-opacity-slider')) {
            $('track-line-opacity-slider').value = Math.round((tSettings.lineOpacity || 0.85) * 100);
            if ($('track-line-opacity-val')) $('track-line-opacity-val').textContent = Math.round((tSettings.lineOpacity || 0.85) * 100) + '%';
          }
          if ($('toggle-track-arrows')) $('toggle-track-arrows').checked = tSettings.showArrows !== false;

          // ВОТ СЮДА ВСТАВЛЯЕМ СТРОЧКУ СИНХРОНИЗАЦИИ:
          if ($('toggle-track-show-shared')) $('toggle-track-show-shared').checked = tSettings.showSharedTracks === true;
        }
        if (WM.inat && WM.inat.syncSettingsInputs) {
          WM.inat.syncSettingsInputs();
        }


        if ($('toggle-dem-hillshade')) {
          $('toggle-dem-hillshade').checked = localStorage.getItem('wm_dem_hillshade_enabled') === 'true';
        }

        if ($('toggle-dem-contours')) {
          $('toggle-dem-contours').checked = localStorage.getItem('wm_dem_contours_enabled') === 'true';
        }

        

        if ($('toggle-pdr-step-vibe') && WM.pdr) {
          $('toggle-pdr-step-vibe').checked = WM.pdr.getConfig().stepVibration !== false;
        }
        if ($('nav-vibro-mode-select') && WM.navVibro) {
          $('nav-vibro-mode-select').value = WM.navVibro.getMode();
          const wrapCone = $('nav-vibro-cone-wrap');
          const wrapInt = $('nav-vibro-interval-wrap');
          if (wrapCone) wrapCone.hidden = (WM.navVibro.getMode() === 'off');
          if (wrapInt) wrapInt.hidden = (WM.navVibro.getMode() !== 'correct');
        }
        if ($('nav-vibro-cone-slider') && WM.navVibro) {
          $('nav-vibro-cone-slider').value = WM.navVibro.getCone();
          if ($('nav-vibro-cone-val')) $('nav-vibro-cone-val').textContent = `±${WM.navVibro.getCone()}°`;
        }
        if ($('nav-vibro-interval-slider') && WM.navVibro) {
          $('nav-vibro-interval-slider').value = WM.navVibro.getInterval();
          if ($('nav-vibro-interval-val')) $('nav-vibro-interval-val').textContent = `каждые ${WM.navVibro.getInterval()} сек`;
        }

        const pdrCfg = WM.pdr ? WM.pdr.getConfig() : {};
        const isAutoEngageOn = pdrCfg.autoEngageOnSpoof !== false;
        if ($('toggle-pdr-auto-engage')) $('toggle-pdr-auto-engage').checked = isAutoEngageOn;
        if ($('toggle-dead-reckon')) $('toggle-dead-reckon').checked = isAutoEngageOn;

        const stepSlider = $('pdr-step-length-slider');
        const stepVal = $('pdr-step-length-val');
        if (stepSlider && stepVal) {
          const stepCm = Math.round((pdrCfg.baseStepLength || 0.75) * 100);
          stepSlider.value = stepCm;
          stepVal.textContent = stepCm + ' см';
          stepSlider.oninput = (e) => {
            stepVal.textContent = e.target.value + ' см';
            if (WM.pdr) WM.pdr.setConfig({ baseStepLength: parseFloat(e.target.value) / 100 });
          };
        }


        if ($('pdr-heading-source-select')) {
          const hSrc = pdrCfg.headingSource || 'fusion';
          $('pdr-heading-source-select').value = hSrc;
          const hint = $('pdr-heading-source-hint');
          if (hint) {
            hint.textContent = hSrc === 'compass'
              ? '«Только компас» отключает гироскоп и стабилизирует курс адаптивным фильтром. Подходит при дрейфе или плохом гироскопе.'
              : '«Гироскоп + Компас» даёт максимальную плавность и быстроту реакции благодаря слиянию датчиков.';
          }
        }

        if ($('toggle-pdr-dynamic-stride')) $('toggle-pdr-dynamic-stride').checked = pdrCfg.useDynamicStride !== false;
        if ($('pdr-sensitivity-select')) $('pdr-sensitivity-select').value = pdrCfg.sensitivity || 'normal';
        if ($('pdr-damping-select')) $('pdr-damping-select').value = pdrCfg.headingDamping || 'medium';




        const passSettingsInput = $('shared-markers-password-input');
        if (passSettingsInput && WM.sharedMarkers) {
          passSettingsInput.value = WM.sharedMarkers.getPassword() || '';
          if (WM.sharedMarkers.updateSettingsPassInfo) {
            WM.sharedMarkers.updateSettingsPassInfo();
          }
        }

        if (chkTail && subTail) {
          chkTail.checked = uiVis.motiontail !== false;
          subTail.hidden = !chkTail.checked;
        }
        if (sliderTailLen && valTailLen) {
          const curLen = WM.motionTail ? WM.motionTail.getLength() : 15;
          sliderTailLen.value = curLen;
          valTailLen.textContent = curLen;
        }
        if (colorTail && valColorTail) {
          const curCol = WM.motionTail ? WM.motionTail.getColor() : '#0284c7';
          colorTail.value = curCol;
          valColorTail.textContent = curCol;
        }

        // Загрузка состояний чекбоксов инфо-панели
        const chkInfoMenu = $('toggle-ui-infomenu');
        if (chkInfoMenu) chkInfoMenu.checked = !!uiVis.infomenu;
        const subInfo = $('sub-infomenu-settings');
        if (subInfo) subInfo.hidden = !uiVis.infomenu;

        if ($('toggle-info-time')) $('toggle-info-time').checked = infoHudConfig.time;
        if ($('toggle-info-usercoords')) $('toggle-info-usercoords').checked = infoHudConfig.userCoords;
        if ($('toggle-info-centercoords')) $('toggle-info-centercoords').checked = infoHudConfig.centerCoords;
        if ($('toggle-info-gps')) $('toggle-info-gps').checked = infoHudConfig.gps;
        if ($('toggle-info-sun')) $('toggle-info-sun').checked = infoHudConfig.sun;
        if ($('toggle-info-moon')) $('toggle-info-moon').checked = infoHudConfig.moon;
        if ($('toggle-info-weather')) $('toggle-info-weather').checked = infoHudConfig.weather;
        if ($('toggle-info-rays')) $('toggle-info-rays').checked = infoHudConfig.rays;
        if ($('toggle-info-extra')) $('toggle-info-extra').checked = infoHudConfig.extra !== false;


        editingKeys = [...WM.api.keys];
        editingActiveIndex = WM.api.activeIndex;
        renderBaseMapsSettingsUI();
        renderKeysUI();
        $('net-mode').value = WM.api.netMode;
        const antiSpoofOn = WM.api.store.get('wm_gps_anti_spoof') !== 'false';
        if ($('toggle-anti-spoof')) $('toggle-anti-spoof').checked = antiSpoofOn;

        // Загрузка состояния быстрого меню в чекбоксы
        const chkQmEnabled = $('toggle-qm-enabled');
        if (chkQmEnabled) chkQmEnabled.checked = quickMenuConfig.enabled;
        const subQm = $('quick-menu-settings-sub');
        if (subQm) subQm.hidden = !quickMenuConfig.enabled;

        if ($('toggle-qm-trigger-longpress')) $('toggle-qm-trigger-longpress').checked = quickMenuConfig.triggers.longpress;
        if ($('toggle-qm-trigger-crosshair')) $('toggle-qm-trigger-crosshair').checked = quickMenuConfig.triggers.crosshair;
        if ($('toggle-qm-trigger-btn')) $('toggle-qm-trigger-btn').checked = quickMenuConfig.triggers.btn;

        const chkCmEnabled = $('toggle-cm-enabled');
        if (chkCmEnabled) chkCmEnabled.checked = contextMenuConfig.enabled;
        const subCm = $('context-menu-settings-sub');
        if (subCm) subCm.hidden = !contextMenuConfig.enabled;
        if ($('toggle-cm-trigger-rightclick')) $('toggle-cm-trigger-rightclick').checked = contextMenuConfig.triggers.rightClick !== false;
        if ($('toggle-cm-trigger-twofinger')) $('toggle-cm-trigger-twofinger').checked = contextMenuConfig.triggers.twoFingerTap !== false;
        if ($('toggle-cm-trigger-longpress')) $('toggle-cm-trigger-longpress').checked = !!contextMenuConfig.triggers.longPress;
        if ($('toggle-cm-trigger-doubletap')) $('toggle-cm-trigger-doubletap').checked = !!contextMenuConfig.triggers.doubleTap;


for (const [key, domId] of Object.entries(QM_ITEM_CHECKBOX_MAP)) {
          const chk = $(domId);
          if (chk) chk.checked = quickMenuConfig.items[key] === true;
        }
        if ($('toggle-ui-manualpdr-vis')) {
          $('toggle-ui-manualpdr-vis').checked = uiVis.manualpdr !== false;
        }

        // --- СИНХРОНИЗАЦИЯ НАСТРОЕК КРУГА ДАЛЬНОСТИ И БЫСТРОГО МЕНЮ ---
        const chkRR = $('toggle-ui-rangering');
        const subRR = $('sub-rangering-settings');
        if (chkRR && subRR) {
          chkRR.checked = !!uiVis.rangering;
          subRR.hidden = !chkRR.checked; // Раскрываем блок, если круг включен
        }

        const sliderFontSize = $('rr-font-size-slider');
        const valFontSize = $('rr-font-size-val');
        if (sliderFontSize && valFontSize && WM.rangeRing) {
          sliderFontSize.value = WM.rangeRing.getFontSize();
          valFontSize.textContent = sliderFontSize.value + ' px';
        }

        const colorTextRR = $('rr-text-color-select');
        const valColorTextRR = $('rr-text-color-val');
        if (colorTextRR && valColorTextRR && WM.rangeRing) {
          colorTextRR.value = WM.rangeRing.getTextColor();
          valColorTextRR.textContent = colorTextRR.value;
        }

        if (hybridSlider && hybridVal) {
          hybridSlider.value = C.VECTOR_ZOOM;
          hybridVal.textContent = `зум ${parseFloat(C.VECTOR_ZOOM).toFixed(1)}`;
        }
        updateHybridSliderVisibility();

        // --- ДОБАВИТЬ ЭТОТ БЛОК: считывание текущих фильтров в чекбоксы ---
        if (WM.view && WM.view.getFilters) {
          const f = WM.view.getFilters();
          const chkAuto = $('toggle-filter-auto-size');
          const chkBuild = $('toggle-filter-hide-buildings');
          const chkReg = $('toggle-filter-hide-regions');
          const chkDel = $('toggle-filter-hide-deleted');
          const chkDensity = $('toggle-filter-hide-small-density');
          const chkSmall = $('toggle-filter-hide-small');
          const chkMed = $('toggle-filter-hide-medium');
          const chkLarge = $('toggle-filter-hide-large');

          if (chkAuto) chkAuto.checked = f.autoSize !== false;
          if (chkBuild) chkBuild.checked = !!f.hideBuildings;
          if (chkReg) chkReg.checked = !!f.hideRegions;
          if (chkDel) chkDel.checked = !!f.hideDeleted;
          if (chkDensity) chkDensity.checked = !!f.hideSmallDensity;
          if (chkSmall) chkSmall.checked = !!f.hideSmall;
          if (chkMed) chkMed.checked = !!f.hideMedium;
          if (chkLarge) chkLarge.checked = !!f.hideLarge;

          updateSizeFilterTogglesState();
        }
        // ------------------------------------------------------------------

        VIS_KEYS.forEach(k => {
          const chk = $('toggle-ui-' + k);
          if (chk) chk.checked = uiVis[k] !== false;
        });
        if ($('toggle-ui-manualpdr-vis')) {
          $('toggle-ui-manualpdr-vis').checked = uiVis.manualpdr !== false;
        }
        updateRightDockPresetsUI();
        document.querySelectorAll('input[name="app-work-mode"]').forEach(r => {
          r.checked = (r.value === workMode);
        });
        const chkAutoHover = $('toggle-auto-hover');
        if (chkAutoHover) chkAutoHover.checked = autoHoverEnabled;
        if ($('toggle-auto-details')) $('toggle-auto-details').checked = autoDetailsEnabled;
        if ($('toggle-auto-details-crosshair')) $('toggle-auto-details-crosshair').checked = autoDetailsCrosshairOnly;
        updateAutoDetailsSubVisibility();

        if ($('toggle-no-evict-objects')) {
          $('toggle-no-evict-objects').checked = WM.api.store.get('wm_no_evict_objects') === 'true';
        }
        if ($('toggle-no-evict-tiles')) {
          $('toggle-no-evict-tiles').checked = WM.api.store.get('wm_no_evict_tiles') === 'true';
        }

        populateStyleInputs();
        snapshotVector = WM.view.getVectorStyle();
        snapshotRaster = { ...rasterStyle };

        pushHistoryState('modal');
        $('modal').classList.add('open');
      };

      const inputNewKey = $('new-key-input');
      const handleAddKeyInput = () => {
        const val = inputNewKey.value.trim();
        if (val) {
          const extracted = extractWikimapiaKeys(val);
          if (extracted.length > 0) {
            addDiscoveredKeys(extracted);
            inputNewKey.value = '';
          } else {
            const trimmed = val.replace(/[^0-9a-fA-F\-]/g, '').toUpperCase();
            if (trimmed.length >= 60) {
              addDiscoveredKeys([trimmed]);
              inputNewKey.value = '';
            } else {
              alert('Некорректный формат ключа Wikimapia (ожидается 8 групп по 8 символов через дефис).');
            }
          }
        }
      };

      $('btn-add-key').onclick = handleAddKeyInput;
      inputNewKey.onkeydown = (e) => {
        if (e.key === 'Enter') handleAddKeyInput();
      };

      $('btn-paste-keys').onclick = async () => {
        let clipText = '';
        let readSuccess = false;

        try {
          if (navigator.clipboard && navigator.clipboard.readText) {
            clipText = await navigator.clipboard.readText();
            readSuccess = true;
          }
        } catch (e) {
          readSuccess = false;
        }

        if (readSuccess && clipText && clipText.trim()) {
          const keys = extractWikimapiaKeys(clipText);
          if (keys.length > 0) {
            addDiscoveredKeys(keys);
            return;
          }
        }

        const pasteModal = $('modal-paste-keys');
        const pasteTextarea = $('paste-keys-textarea');
        if (pasteModal && pasteTextarea) {
          pasteTextarea.value = (readSuccess && clipText) ? clipText : '';
          pasteModal.classList.add('open');
          setTimeout(() => pasteTextarea.focus(), 100);
        }
      };

      const pasteSubmit = $('paste-keys-submit');
      if (pasteSubmit) {
        pasteSubmit.onclick = () => {
          const area = $('paste-keys-textarea');
          const val = area ? area.value : '';
          const keys = extractWikimapiaKeys(val);
          if (!keys.length) {
            alert('Ключи Wikimapia в тексте не обнаружены.\nУбедитесь, что скопировали страницу со своими ключами на сайте wikimapia.org и повторите попытку.');
            return;
          }
          addDiscoveredKeys(keys);
          const modal = $('modal-paste-keys');
          if (modal) modal.classList.remove('open');
          if (area) area.value = '';
        };
      }

      const pasteCancel = $('paste-keys-cancel');
      if (pasteCancel) pasteCancel.onclick = () => { const m = $('modal-paste-keys'); if (m) m.classList.remove('open'); };

      const pasteX = $('paste-keys-x');
      if (pasteX) pasteX.onclick = () => { const m = $('modal-paste-keys'); if (m) m.classList.remove('open'); };

      const btnKeysGuide = $('btn-keys-guide');
      if (btnKeysGuide) btnKeysGuide.onclick = () => { const m = $('modal-keys-guide'); if (m) m.classList.add('open'); };

      const keysGuideClose = $('keys-guide-close');
      if (keysGuideClose) keysGuideClose.onclick = () => { const m = $('modal-keys-guide'); if (m) m.classList.remove('open'); };

      const keysGuideX = $('keys-guide-x');
      if (keysGuideX) keysGuideX.onclick = () => { const m = $('modal-keys-guide'); if (m) m.classList.remove('open'); };

      $('btn-export-db').onclick = async () => {
        try {
          const count = await WM.cache.exportDump();
          showToast(`Экспортировано объектов: ${count}`);
        } catch (e) {
          alert('Ошибка экспорта: ' + e.message);
        }
      };

      const fileInput = $('input-import-file');
      $('btn-import-db-trigger').onclick = () => fileInput.click();

      fileInput.onchange = async () => {
        const file = fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (e) => {
          try {
            const count = await WM.cache.importDump(e.target.result);
            showToast(`Успешно импортировано объектов: ${count}`, 1500);
            setTimeout(() => {
              window.location.reload();
            }, 1000);
          } catch (err) {
            alert('Ошибка импорта базы: ' + err.message);
          } finally {
            fileInput.value = '';
          }
        };
        reader.readAsText(file);
      };

      $('btn-open-offline-area')?.addEventListener('click', () => {
        $('modal')?.classList.remove('open');
        if (WM.offlineArea && WM.offlineArea.open) WM.offlineArea.open();
        else $('modal-precache')?.classList.add('open');
      });

      $('btn-open-export-area')?.addEventListener('click', () => {
        $('modal')?.classList.remove('open');
        clearHistoryState('modal');
        if (WM.exportArea && WM.exportArea.open) WM.exportArea.open();
        else showToast('⚠️ Модуль экспорта не загружен');
      });
      $('btn-clear-tiles').onclick = () => {
        if (WM.offlineArea && WM.offlineArea.openCleaner) {
          $('modal')?.classList.remove('open');
          WM.offlineArea.openCleaner();
        } else {
          openClearTilesModal();
        }
      };

      // 2. Обработчики кнопок внутри самого модального окна:
      const clearTilesModal = $('modal-clear-tiles');
      if (clearTilesModal) {
        // Закрытие окна по клику на крестик, отмену или фон
        clearTilesModal.addEventListener('click', (e) => {
          if (e.target === clearTilesModal) clearTilesModal.classList.remove('open');
        });
        if ($('clear-tiles-x')) $('clear-tiles-x').onclick = () => clearTilesModal.classList.remove('open');
        if ($('clear-tiles-cancel')) $('clear-tiles-cancel').onclick = () => clearTilesModal.classList.remove('open');

        // Кнопки "Выбрать все" и "Снять все"
        if ($('btn-tiles-select-all')) {
          $('btn-tiles-select-all').onclick = () => {
            document.querySelectorAll('.clear-tile-checkbox').forEach(c => { c.checked = true; });
          };
        }
        if ($('btn-tiles-deselect-all')) {
          $('btn-tiles-deselect-all').onclick = () => {
            document.querySelectorAll('.clear-tile-checkbox').forEach(c => { c.checked = false; });
          };
        }

        // Кнопка подтверждения удаления
        if ($('clear-tiles-submit')) {
          $('clear-tiles-submit').onclick = async () => {
            const selected = Array.from(document.querySelectorAll('.clear-tile-checkbox:checked'))
              .map(c => c.dataset.providerId);

            if (!selected.length) {
              showToast('Не выбрано ни одной карты для очистки');
              return;
            }

            showToast('⏳ Удаление тайлов из памяти…', 1500);
            const count = await WM.cache.deleteCachedTilesByProviders(selected);
            clearTilesModal.classList.remove('open');
            showToast(`✅ Удалено тайлов: ${count}`);
          };
        }
      }

      $('btn-clear-all').onclick = async () => {
        if (confirm('Очистить ВСЁ (кэш базы полигонов, сохраненные тайлы карт, все пользовательские метки и измерения линейки)?')) {
          await WM.cache.clearAllStorage();
          WM.view.render();
          WM.ui.updateStatusFromLoader();
          alert('Полная очистка выполнена: база объектов, карты, метки и измерения удалены.');
        }
      };

      const closeModal = () => {
        if (snapshotVector) WM.view.applyVectorStyle(snapshotVector);
        if (snapshotRaster) applyRasterCSS(snapshotRaster);
        $('modal').classList.remove('open');
      };

      $('modal-cancel').onclick = closeModal;
      $('modal-x').onclick = closeModal;

      $('modal-save').onclick = () => {
        VIS_KEYS.forEach(k => {
          const chk = $('toggle-ui-' + k);
          if (chk) uiVis[k] = chk.checked;
        });
        if ($('toggle-ui-manualpdr-vis')) {
          uiVis.manualpdr = $('toggle-ui-manualpdr-vis').checked;
        }
        applyUIVisibility();

        const chkDisableWm = $('toggle-disable-wikimapia');
          if (chkDisableWm && WM.setWikimapiaDisabled) {
            WM.setWikimapiaDisabled(chkDisableWm.checked);
          }

        const autoEngageSpoofVal = $('toggle-pdr-auto-engage') 
          ? $('toggle-pdr-auto-engage').checked 
          : ($('toggle-dead-reckon') ? $('toggle-dead-reckon').checked : true);

          const sndTop = $('toggle-pdr-step-sound');
          if (sndTop && WM.pdr) {
            WM.pdr.setSoundEnabled(sndTop.checked);
          }

         if (WM.demRelief) {
          const newSource = $('dem-source-select') ? $('dem-source-select').value : 'fabdem';
          const newCtBlend = $('dem-contour-blend-select') ? $('dem-contour-blend-select').value : 'normal';
          const demPatch = { demSource: newSource, contourBlendMode: newCtBlend };

          // Читаем только селект из самого окна #modal (если он есть в разметке), не трогая HUD-селект
          const modalHsBlend = $('dem-blendmode-select');
          if (modalHsBlend && modalHsBlend.value) {
            demPatch.blendMode = modalHsBlend.value;
          }
          WM.demRelief.setConfig(demPatch);
        }


        if (WM.pdr) {
          const stepSlider = $('pdr-step-length-slider');
          WM.pdr.setConfig({
            headingSource: $('pdr-heading-source-select') ? $('pdr-heading-source-select').value : 'fusion',
            carryingMode: $('pdr-carrying-mode') ? $('pdr-carrying-mode').value : 'hand',
            movementType: $('pdr-movement-type-select') ? $('pdr-movement-type-select').value : 'normal',
            baseStepLength: stepSlider ? parseFloat(stepSlider.value) / 100 : 0.75,
            useDynamicStride: $('toggle-pdr-dynamic-stride') ? $('toggle-pdr-dynamic-stride').checked : true,
            sensitivity: $('pdr-sensitivity-select') ? $('pdr-sensitivity-select').value : 'normal',
            headingDamping: $('pdr-damping-select') ? $('pdr-damping-select').value : 'medium',
            autoEngageOnSpoof: autoEngageSpoofVal
          });
        }




        if (hybridSlider) {
          const val = parseFloat(hybridSlider.value);
          if (hybridSlider) {
            const val = parseFloat(hybridSlider.value);
            C.VECTOR_ZOOM = val;
            WM.api.store.set('wm_vector_zoom', String(val));
          }

        }

        if (WM.motionTail) {
          if (sliderTailLen) WM.motionTail.setLength(sliderTailLen.value);
          if (colorTail) WM.motionTail.setColor(colorTail.value);
        }

        const chkStepPill = $('toggle-pdr-step-pill');
        if (chkStepPill) {
          const val = chkStepPill.checked;
          localStorage.setItem('wm_pdr_step_pill', val ? 'true' : 'false');
          if (window.WM && WM.setPdrStepPillEnabled) WM.setPdrStepPillEnabled(val);
        }

        const passSettingsInput = $('shared-markers-password-input');
        if (passSettingsInput && WM.sharedMarkers) {
          WM.sharedMarkers.setPassword(passSettingsInput.value);
        }

        const chkMV = $('toggle-ui-motionvector');
        if (chkMV) {
          uiVis.motionvector = chkMV.checked;
          if (WM.motionVector) WM.motionVector.setEnabled(chkMV.checked);
        }

        const disabledMaps = [];
        document.querySelectorAll('.map-checkbox-input').forEach(chk => {
          if (!chk.checked && chk.dataset.mapName) {
            disabledMaps.push(chk.dataset.mapName);
          }
        });

        const chkPieSync = $('toggle-pie-sync');
        if (chkPieSync) {
          quickMenuConfig.pieSync = chkPieSync.checked;
        }
        if (!quickMenuConfig.pieItems) {
          quickMenuConfig.pieItems = { ...quickMenuConfig.items };
        }
        document.querySelectorAll('.pie-item-checkbox').forEach(chk => {
          quickMenuConfig.pieItems[chk.dataset.id] = chk.checked;
        });
        saveQuickMenuConfig();
        localStorage.setItem('wm_disabled_base_maps', JSON.stringify(disabledMaps));
        if (WM.rebuildBaseLayersControl) WM.rebuildBaseLayersControl();

        // ==================== ВСТАВИТЬ СЮДА ====================
        if (WM.enforceHiddenLayerSpoilers) {
          WM.enforceHiddenLayerSpoilers();
        }
        syncLayersVisSettingsUI();

      

        const chkAutoHover = $('toggle-auto-hover');
        if (chkAutoHover) {
          autoHoverEnabled = chkAutoHover.checked;
          WM.api.store.set('wm_auto_hover', autoHoverEnabled ? 'true' : 'false');
        }

        const chkDetails = $('toggle-auto-details');
        autoDetailsEnabled = chkDetails ? chkDetails.checked : false;
        WM.api.store.set('wm_auto_details', autoDetailsEnabled ? 'true' : 'false');

        const chkDetailsCross = $('toggle-auto-details-crosshair');
        autoDetailsCrosshairOnly = chkDetailsCross ? chkDetailsCross.checked : true;
        WM.api.store.set('wm_auto_details_crosshair', autoDetailsCrosshairOnly ? 'true' : 'false');

        const checkedMode = document.querySelector('input[name="app-work-mode"]:checked');
        if (checkedMode) {
          workMode = checkedMode.value;
          WM.api.store.set('wm_work_mode', workMode);
        }

        const checkedCanopyVer = document.querySelector('input[name="canopy-height-version"]:checked');
        if (checkedCanopyVer && WM.canopy && WM.canopy.setVersion) {
          WM.canopy.setVersion(checkedCanopyVer.value);
        }

        const newVec = readVectorInputs();
        WM.api.store.set('wm_style_vector', JSON.stringify(newVec));
        WM.view.applyVectorStyle(newVec);

        rasterStyle = readRasterInputs();
        WM.api.store.set('wm_style_raster', JSON.stringify(rasterStyle));
        applyRasterCSS(rasterStyle);

        infoHudConfig.time = $('toggle-info-time') ? $('toggle-info-time').checked : true;
        infoHudConfig.userCoords = $('toggle-info-usercoords') ? $('toggle-info-usercoords').checked : true;
        infoHudConfig.centerCoords = $('toggle-info-centercoords') ? $('toggle-info-centercoords').checked : true;
        infoHudConfig.gps = $('toggle-info-gps') ? $('toggle-info-gps').checked : true;
        infoHudConfig.sun = $('toggle-info-sun') ? $('toggle-info-sun').checked : true;
        infoHudConfig.moon = $('toggle-info-moon') ? $('toggle-info-moon').checked : true;
        infoHudConfig.weather = $('toggle-info-weather') ? $('toggle-info-weather').checked : true;
        infoHudConfig.rays = $('toggle-info-rays') ? $('toggle-info-rays').checked : false;
        infoHudConfig.extra = $('toggle-info-extra') ? $('toggle-info-extra').checked : true;



        WM.api.store.set('wm_info_hud_items', JSON.stringify(infoHudConfig));
        updateInfoHudUI();
        updateRaysBtnState();

        quickMenuConfig.enabled = $('toggle-qm-enabled') ? $('toggle-qm-enabled').checked : true;
        quickMenuConfig.triggers.longpress = $('toggle-qm-trigger-longpress') ? $('toggle-qm-trigger-longpress').checked : false;
        quickMenuConfig.triggers.crosshair = $('toggle-qm-trigger-crosshair') ? $('toggle-qm-trigger-crosshair').checked : false;
        quickMenuConfig.triggers.btn = $('toggle-qm-trigger-btn') ? $('toggle-qm-trigger-btn').checked : true;

        for (const [key, domId] of Object.entries(QM_ITEM_CHECKBOX_MAP)) {
          const chk = $(domId);
          if (chk) quickMenuConfig.items[key] = chk.checked;
        }

        WM.api.store.set('wm_quick_menu', JSON.stringify(quickMenuConfig));
        if ($('toggle-cm-enabled')) contextMenuConfig.enabled = $('toggle-cm-enabled').checked;
        if ($('toggle-cm-trigger-rightclick')) contextMenuConfig.triggers.rightClick = $('toggle-cm-trigger-rightclick').checked;
        if ($('toggle-cm-trigger-twofinger')) contextMenuConfig.triggers.twoFingerTap = $('toggle-cm-trigger-twofinger').checked;
        if ($('toggle-cm-trigger-longpress')) contextMenuConfig.triggers.longPress = $('toggle-cm-trigger-longpress').checked;
        if ($('toggle-cm-trigger-doubletap')) contextMenuConfig.triggers.doubleTap = $('toggle-cm-trigger-doubletap').checked;
        saveContextMenuConfig();
        if (!contextMenuConfig.enabled) closeContextMenu(false);
        updateQuickMenuTriggersUI();
        updateManualPdrBtnState();



        snapshotVector = null;
        snapshotRaster = null;



        if (WM.view && WM.view.setFilters) {
          WM.view.setFilters({
            autoSize: $('toggle-filter-auto-size') ? $('toggle-filter-auto-size').checked : true,
            hideBuildings: $('toggle-filter-hide-buildings') ? $('toggle-filter-hide-buildings').checked : false,
            hideRegions: $('toggle-filter-hide-regions') ? $('toggle-filter-hide-regions').checked : false,
            hideDeleted: $('toggle-filter-hide-deleted') ? $('toggle-filter-hide-deleted').checked : false,
            hideSmallDensity: $('toggle-filter-hide-small-density') ? $('toggle-filter-hide-small-density').checked : true,
            hideSmall: $('toggle-filter-hide-small') ? $('toggle-filter-hide-small').checked : false,
            hideMedium: $('toggle-filter-hide-medium') ? $('toggle-filter-hide-medium').checked : false,
            hideLarge: $('toggle-filter-hide-large') ? $('toggle-filter-hide-large').checked : false
          });
        }
        // -----------------------------------------------------------

        WM.api.save(editingKeys, $('net-mode').value, editingActiveIndex);

        const antiSpoofChecked = $('toggle-anti-spoof') ? $('toggle-anti-spoof').checked : true;
        WM.api.store.set('wm_gps_anti_spoof', antiSpoofChecked ? 'true' : 'false');
        WM.api.store.set('wm_gps_dead_reckon', autoEngageSpoofVal ? 'true' : 'false');
        if (WM.antiSpoof) {
          WM.antiSpoof.setEnabled(antiSpoofChecked);
          WM.antiSpoof.setDeadReckoningEnabled(autoEngageSpoofVal);
        }

        const noEvictObjs = $('toggle-no-evict-objects') ? $('toggle-no-evict-objects').checked : false;
        const noEvictTiles = $('toggle-no-evict-tiles') ? $('toggle-no-evict-tiles').checked : false;

        WM.api.store.set('wm_no_evict_objects', noEvictObjs ? 'true' : 'false');
        WM.api.store.set('wm_no_evict_tiles', noEvictTiles ? 'true' : 'false');

        // Передаем новый режим в модуль кэша и отправляем сигнал Service Worker'у
        if (WM.cache && WM.cache.setNoEvict) WM.cache.setNoEvict(noEvictObjs);
        syncSWNoTrim(noEvictTiles);

         const chkGroupLayers = $('toggle-group-layers');
        if (chkGroupLayers) {
          localStorage.setItem('wm_group_layers', chkGroupLayers.checked ? 'true' : 'false');
        }

        const chkQuickSwap = $('toggle-quick-swap-enabled');
        const selectQuickSwapPos = $('quick-swap-pos-select');
        const isQuickSwapEnabled = chkQuickSwap ? chkQuickSwap.checked : false;
        const targetSwapPos = selectQuickSwapPos ? selectQuickSwapPos.value : 'top-right';

        localStorage.setItem('wm_quick_swap_enabled', isQuickSwapEnabled ? 'true' : 'false');
        localStorage.setItem('wm_quick_swap_pos', targetSwapPos);

        if (window.updateQuickSwapUI) {
          window.updateQuickSwapUI();
        }


        // Сохраняем параметры трекера
        if (WM.tracker) {
          const widthSlider = $('track-line-width-slider');
          const opacitySlider = $('track-line-opacity-slider');
          WM.tracker.setSettings({
            anomalyFilter: $('toggle-track-anomaly-filter')?.checked !== false,
            anomalyVibro: $('toggle-track-anomaly-vibro')?.checked !== false,
            powerProfile: $('track-power-profile-select')?.value || 'balanced',
            keepScreenOn: $('toggle-track-wakelock')?.checked === true,
            autoPause: $('toggle-track-autopause')?.checked === true,
            useStepSensorToWake: $('toggle-track-step-wake')?.checked !== false,
            batteryGuard: $('toggle-track-battery-guard')?.checked !== false,
            altitudeSource: $('track-altitude-source-select')?.value || 'gps',
            altitudeSmoothing: $('toggle-track-elevation-smoothing')?.checked !== false,
            
            // Новые настройки:
            minIntervalSec: parseInt($('track-default-interval-select')?.value, 10) || 3,
            minDistanceMeters: parseInt($('track-default-dist-select')?.value, 10) || 5,
            cameraMode: $('track-camera-mode-select')?.value || 'auto',
            lineWidth: widthSlider ? parseFloat(widthSlider.value) : 4,
            lineOpacity: opacitySlider ? parseFloat(opacitySlider.value) / 100 : 0.85,
            showArrows: $('toggle-track-arrows')?.checked !== false,
            showSharedTracks: $('toggle-track-show-shared')?.checked === true
          });
        }

        $('modal').classList.remove('open');

        if (window.syncRasterOverlay) window.syncRasterOverlay();
        WM.loader.reset();
        WM.view.render();

        // <--- ВОТ СЮДА ВСТАВЛЯЕТСЯ ЭТОТ ВЫЗОВ:
        if (WM.loader && WM.loader.onSettingsChanged) {
          WM.loader.onSettingsChanged();
        }
        updateMotionBtnState();
        if (WM.appProfiles && WM.appProfiles.notifyUserModified) {
          WM.appProfiles.notifyUserModified();
        }
      };

      $('btn-download-area').onclick = () => {
        if (WM.offlineArea && WM.offlineArea.open) {
          WM.offlineArea.open();
        } else {
          $('modal-precache').classList.add('open');
        }
      };
      const closePrecache = () => {
        const wasRunning = WM.loader.isPrecaching;
        WM.loader.stopPrecache();
        $('modal-precache').classList.remove('open');
        $('precache-progress-wrap').hidden = true;
        $('precache-start').disabled = false;
        if (wasRunning) {
          showToast('⏹️ Скачивание остановлено. Успешно загруженное сохранено на карте');
        }
      };
      $('precache-cancel').onclick = closePrecache;
      $('precache-x').onclick = closePrecache;

      $('precache-start').onclick = () => {
        const b = WM.map.getBounds();
        const bounds = { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() };
        const z = +$('precache-zoom').value;
        const withDetails = $('precache-details') ? $('precache-details').checked : false;

        const pWrap = $('precache-progress-wrap');
        const pBar = $('precache-progress-bar');
        const pStatus = $('precache-status');

        pWrap.hidden = false;
        $('precache-start').disabled = true;

        WM.loader.precacheArea(bounds, z, withDetails, (prog) => {
          if (prog.stage === 'tiles') {
            pStatus.textContent = `[1/2] Контуры: ${prog.done} из ${prog.total} тайлов`;
            pBar.style.width = Math.round((prog.done / prog.total) * (withDetails ? 40 : 100)) + '%';
          } else if (prog.stage === 'details') {
            pStatus.textContent = `[2/2] Карточки: ${prog.done} из ${prog.total} объектов`;
            const pct = prog.total > 0 ? 40 + Math.round((prog.done / prog.total) * 60) : 100;
            pBar.style.width = pct + '%';
          } else if (prog.stage === 'retry') {
            pStatus.textContent = `⚠️ ${prog.message}`;
          } else if (prog.stage === 'aborted') {
            showToast(`💾 Сохранено до отмены: ${prog.savedTiles} тайлов${prog.savedDetails ? ', ' + prog.savedDetails + ' карточек' : ''}`);
          }

          if ((!withDetails && prog.stage === 'tiles' && prog.done >= prog.total) ||
              (withDetails && prog.stage === 'details' && prog.done >= prog.total)) {
            setTimeout(() => {
              $('modal-precache').classList.remove('open');
              pWrap.hidden = true;
              $('precache-start').disabled = false;
              showToast('✅ Область полностью сохранена в память');
            }, 600);
          }
        });
      };

      document.querySelectorAll('.btn-external-dl').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const url = btn.href;
          if (!url || !url.startsWith('http')) return;

          // 1. Нативный мост в APK (откроет внешний браузер для любых ссылок, включая .apk и .rar)
          if (window.AndroidBridge && typeof window.AndroidBridge.openExternalUrl === 'function') {
            e.preventDefault();
            window.AndroidBridge.openExternalUrl(url);
            return;
          }

          // 2. Если в Capacitor подключён официальный плагин @capacitor/browser
          const CapBrowser = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
          if (CapBrowser && typeof CapBrowser.open === 'function') {
            e.preventDefault();
            try {
              await CapBrowser.open({ url });
            } catch (err) {
              window.open(url, '_blank');
            }
            return;
          }

          // 3. Фолбэк для старого APK (без метода openExternalUrl):
          // передаём обычный https:// вместо intent://, чтобы BridgeWebViewClient сам открыл внешний Intent
          const isAndroidApp = window.Capacitor !== undefined || /wv|Android.*Version\/[0-9.]+/i.test(navigator.userAgent);
          if (isAndroidApp) {
            e.preventDefault();
            window.location.href = url;
          }
          // В обычном веб-браузере сработает стандартный <a href="..." target="_blank">
        });
      });

    }
  });
})();
