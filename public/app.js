import { VisionEngine } from '/public/vision.js';
import { embedMetadataInDataUrl } from '/public/exif.js';

const FILTERS = [
  { id: 'natural', label: 'Natural', css: '' },
  { id: 'vivid',   label: 'Vivid',   css: 'saturate(1.36) contrast(1.08)' },
  { id: 'mono',    label: 'Mono',    css: 'grayscale(1) contrast(1.18)' },
  { id: 'noir',    label: 'Noir',    css: 'grayscale(1) contrast(1.45) brightness(0.92)' },
  { id: 'warm',    label: 'Warm',    css: 'sepia(0.26) saturate(1.20) brightness(1.04)' },
  { id: 'cool',    label: 'Cool',    css: 'hue-rotate(16deg) saturate(1.08) contrast(1.05)' },
  { id: 'fade',    label: 'Fade',    css: 'contrast(0.88) brightness(1.08) saturate(0.82)' }
];

const SHUTTER_STOPS = [1/4000, 1/2000, 1/1000, 1/500, 1/250, 1/125, 1/60, 1/30, 1/15, 1/8, 1/4, 0.5, 1];
const ISO_STOPS = [50, 100, 200, 400, 800, 1600, 3200, 6400];
const APERTURE_STOPS = [1.4, 2.0, 2.8, 4.0, 5.6, 8.0, 11, 16];
const WB_PRESETS = [
  { label: 'Auto', k: null },
  { label: 'Tungsten 3200K', k: 3200 },
  { label: 'Fluorescent 4200K', k: 4200 },
  { label: 'Daylight 5500K', k: 5500 },
  { label: 'Cloudy 6500K', k: 6500 },
  { label: 'Shade 7500K', k: 7500 }
];

// Zoom is now promoted to the always-visible Global Zoom Bar above all modes!
const PRO_CONTROLS = [
  { key: 'shutter',  label: 'S',   title: 'Shutter Speed (Exposure Time)' },
  { key: 'iso',      label: 'ISO', title: 'ISO Sensitivity' },
  { key: 'aperture', label: 'f/',  title: 'Aperture (Depth of Field)' },
  { key: 'ev',       label: 'EV',  title: 'Exposure Compensation' },
  { key: 'wb',       label: 'WB',  title: 'White Balance (Kelvin)' },
  { key: 'focus',    label: 'MF',  title: 'Focus Distance' }
];

const state = {
  mode: 'camera', // camera | measure | hands | spatial
  stream: null,
  facingMode: 'environment',
  deviceId: '',
  aspect: '4/3',
  gridMode: 'thirds',
  timerSec: 0,
  mirror: false,
  filterId: 'natural',
  format: 'jpeg',
  aebEnabled: false,
  showHistogram: true,
  showZebras: false,
  showPeaking: false,
  showLevel: false,
  torchOn: false,
  countdownHandle: null,
  fallbackBitmap: null,
  photos: [],
  activeModalId: null,
  selectedControl: null,
  focusPoint: { x: 0.5, y: 0.5 },
  pro: {
    shutterAuto: true,
    shutterSec: 1 / 125,
    isoAuto: true,
    iso: 200,
    apertureF: 8.0,
    ev: 0.0,
    wbAuto: true,
    wbKelvin: 5500,
    focusAuto: true,
    focusDist: 0.65,
    zoom: 1.0
  },
  hw: {
    exposureTime: null,
    iso: null,
    exposureCompensation: null,
    colorTemperature: null,
    focusDistance: null,
    zoom: null,
    torch: false,
    exposureModes: [],
    focusModes: [],
    wbModes: [],
    liveFocusDistM: null
  },
  analysisTimer: null,
  orientationAttached: false,
  geo: {
    enabled: true,
    watchId: null,
    status: 'idle', // idle | searching | locked | denied | unsupported
    coords: null    // { latitude, longitude, altitude, accuracy, heading, timestamp }
  }
};

const $ = id => document.getElementById(id);
const els = {
  statusDot: $('statusDot'),
  statusSubtitle: $('statusSubtitle'),
  btnResetAuto: $('btnResetAuto'),
  btnTorch: $('btnTorch'),
  btnOptions: $('btnOptions'),
  optionsPanel: $('optionsPanel'),
  btnGalleryJump: $('btnGalleryJump'),
  galleryCount: $('galleryCount'),
  btnHistogram: $('btnHistogram'),
  btnZebras: $('btnZebras'),
  btnPeaking: $('btnPeaking'),
  btnLevel: $('btnLevel'),
  btnAeb: $('btnAeb'),
  btnGps: $('btnGps'),
  btnMirror: $('btnMirror'),
  btnResetFocus: $('btnResetFocus'),
  deviceRow: $('deviceRow'),
  cameraSelect: $('cameraSelect'),
  capGrid: $('capGrid'),
  stage: $('stage'),
  videoEl: $('videoEl'),
  fallbackImg: $('fallbackImg'),
  wbTintLayer: $('wbTintLayer'),
  dofBlurLayer: $('dofBlurLayer'),
  assistCanvas: $('assistCanvas'),
  spatialCanvas: $('spatialCanvas'),
  visionCanvas: $('visionCanvas'),
  gridThirds: $('gridThirds'),
  gridPhi: $('gridPhi'),
  gridCross: $('gridCross'),
  horizonLevel: $('horizonLevel'),
  horizonBar: $('horizonBar'),
  focusReticle: $('focusReticle'),
  hudTop: $('hudTop'),
  lensBadge: $('lensBadge'),
  modeBadge: $('modeBadge'),
  trackingBadge: $('trackingBadge'),
  aebBadge: $('aebBadge'),
  gpsBadge: $('gpsBadge'),
  fmtBadge: $('fmtBadge'),
  zoomBadge: $('zoomBadge'),
  hudBottom: $('hudBottom'),
  histogramWrap: $('histogramWrap'),
  clipIndicator: $('clipIndicator'),
  histogramCanvas: $('histogramCanvas'),
  exifLive: $('exifLive'),
  countdownOverlay: $('countdownOverlay'),
  shutterFlash: $('shutterFlash'),
  stageOverlay: $('stageOverlay'),
  overlayTitle: $('overlayTitle'),
  overlayMessage: $('overlayMessage'),
  btnStart: $('btnStart'),
  nativeInput: $('nativeInput'),
  libraryInput: $('libraryInput'),
  // Global Zoom Bar
  globalZoomSlider: $('globalZoomSlider'),
  globalZoomReadout: $('globalZoomReadout'),
  // Mode Panels
  panelCamera: $('panelCamera'),
  panelMeasure: $('panelMeasure'),
  panelHands: $('panelHands'),
  panelSpatial: $('panelSpatial'),
  proStrip: $('proStrip'),
  dialTray: $('dialTray'),
  dialTitle: $('dialTitle'),
  dialSourceBadge: $('dialSourceBadge'),
  btnDialAuto: $('btnDialAuto'),
  btnDialClose: $('btnDialClose'),
  dialSlider: $('dialSlider'),
  dialReadout: $('dialReadout'),
  dialPresets: $('dialPresets'),
  dialNote: $('dialNote'),
  filterStrip: $('filterStrip'),
  // Measure UI
  measureDepthTag: $('measureDepthTag'),
  btnMeasureXR: $('btnMeasureXR'),
  btnMeasureAddCenter: $('btnMeasureAddCenter'),
  btnMeasureNewLine: $('btnMeasureNewLine'),
  btnMeasureUndo: $('btnMeasureUndo'),
  btnMeasureClear: $('btnMeasureClear'),
  statMeasureLast: $('statMeasureLast'),
  statMeasureTotal: $('statMeasureTotal'),
  statMeasureArea: $('statMeasureArea'),
  measureHeightSlider: $('measureHeightSlider'),
  measureHeightReadout: $('measureHeightReadout'),
  btnMeasureLoop: $('btnMeasureLoop'),
  btnMeasureHand: $('btnMeasureHand'),
  measureSensorText: $('measureSensorText'),
  // Hands UI
  handStatusTag: $('handStatusTag'),
  btnHandTrails: $('btnHandTrails'),
  btnHandClearTrails: $('btnHandClearTrails'),
  btnHandPeaceShutter: $('btnHandPeaceShutter'),
  statHandGesture: $('statHandGesture'),
  statHandPinch: $('statHandPinch'),
  statHandDist: $('statHandDist'),
  // Spatial 3D UI
  spatialGrabTag: $('spatialGrabTag'),
  btnSpatialXR: $('btnSpatialXR'),
  btnNativeLidarAR: $('btnNativeLidarAR'),
  btnSpatialSpawn: $('btnSpatialSpawn'),
  btnSpatialRecenter: $('btnSpatialRecenter'),
  btnSpatialDelete: $('btnSpatialDelete'),
  btnSpatialClear: $('btnSpatialClear'),
  btnSpatialWorldLock: $('btnSpatialWorldLock'),
  btnSpatialHandGrab: $('btnSpatialHandGrab'),
  btnSpatialWire: $('btnSpatialWire'),
  btnSpatialSpin: $('btnSpatialSpin'),
  spatialDepthSlider: $('spatialDepthSlider'),
  spatialDepthReadout: $('spatialDepthReadout'),
  spatialScaleSlider: $('spatialScaleSlider'),
  spatialScaleReadout: $('spatialScaleReadout'),
  spatialSensorText: $('spatialSensorText'),
  // Deck & Gallery
  btnLastThumb: $('btnLastThumb'),
  lastThumbImg: $('lastThumbImg'),
  lastThumbIcon: $('lastThumbIcon'),
  btnShutter: $('btnShutter'),
  btnFlip: $('btnFlip'),
  btnStop: $('btnStop'),
  gallerySection: $('gallerySection'),
  galleryMeta: $('galleryMeta'),
  btnClearAll: $('btnClearAll'),
  galleryGrid: $('galleryGrid'),
  emptyBox: $('emptyBox'),
  photoModal: $('photoModal'),
  modalTitle: $('modalTitle'),
  modalInfo: $('modalInfo'),
  modalImage: $('modalImage'),
  modalExifBar: $('modalExifBar'),
  btnCloseModal: $('btnCloseModal'),
  btnModalDelete: $('btnModalDelete'),
  btnModalShare: $('btnModalShare'),
  btnModalDownload: $('btnModalDownload'),
  xrOverlay: $('xrOverlay'),
  btnExitXR: $('btnExitXR'),
  captureCanvas: $('captureCanvas'),
  blurCanvas: $('blurCanvas'),
  analysisCanvas: $('analysisCanvas')
};

const currentFilter = () => FILTERS.find(f => f.id === state.filterId) || FILTERS[0];
const formatShutter = sec => (sec >= 0.4 ? `${sec.toFixed(sec >= 1 ? 0 : 1)}s` : `1/${Math.max(1, Math.round(1 / sec))}s`);
const formatEV = ev => (Math.abs(ev) < 0.05 ? '0.0' : `${ev > 0 ? '+' : ''}${ev.toFixed(1)}`);
const formatAperture = f => (f >= 10 ? `f/${Math.round(f)}` : `f/${f.toFixed(1)}`);

function formatGpsCoords(coords) {
  if (!coords || typeof coords.latitude !== 'number' || typeof coords.longitude !== 'number') return null;
  const latDir = coords.latitude >= 0 ? 'N' : 'S';
  const lngDir = coords.longitude >= 0 ? 'E' : 'W';
  const base = `${Math.abs(coords.latitude).toFixed(5)}°${latDir}, ${Math.abs(coords.longitude).toFixed(5)}°${lngDir}`;
  const parts = [base];
  if (typeof coords.altitude === 'number' && Number.isFinite(coords.altitude)) {
    parts.push(`${Math.round(coords.altitude)}m alt`);
  }
  if (typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy) && coords.accuracy > 0) {
    parts.push(`±${Math.round(coords.accuracy)}m`);
  }
  return parts.join(' · ');
}

function stopGeoWatch() {
  if (state.geo.watchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(state.geo.watchId);
    state.geo.watchId = null;
  }
  if (!state.geo.enabled) {
    state.geo.status = 'idle';
  }
  if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lidarBridge) {
    window.webkit.messageHandlers.lidarBridge.postMessage({ action: 'setGpsEnabled', enabled: state.geo.enabled });
  }
}

function startGeoWatch() {
  if (!state.geo.enabled) return;
  if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lidarBridge) {
    window.webkit.messageHandlers.lidarBridge.postMessage({ action: 'setGpsEnabled', enabled: true });
    if (!state.geo.coords) state.geo.status = 'searching';
    syncVisuals();
  }
  if (!('geolocation' in navigator)) {
    if (!(vision && vision.isNativeBridge)) {
      state.geo.status = 'unsupported';
      syncVisuals();
    }
    return;
  }
  if (state.geo.watchId !== null) return;
  if (!state.geo.coords) state.geo.status = 'searching';
  syncVisuals();

  state.geo.watchId = navigator.geolocation.watchPosition(
    pos => {
      const c = pos.coords;
      state.geo.coords = {
        latitude: c.latitude,
        longitude: c.longitude,
        altitude: typeof c.altitude === 'number' && Number.isFinite(c.altitude) ? c.altitude : null,
        accuracy: typeof c.accuracy === 'number' && Number.isFinite(c.accuracy) ? c.accuracy : null,
        heading: typeof c.heading === 'number' && Number.isFinite(c.heading) && c.heading >= 0 ? c.heading : null,
        timestamp: pos.timestamp || Date.now()
      };
      state.geo.status = 'locked';
      renderCapabilitiesInspector();
      syncVisuals();
    },
    err => {
      // Keep native bridge coords if running inside LensProLiDAR
      if (vision && vision.isNativeBridge && state.geo.coords) return;
      if (err && err.code === 1) {
        state.geo.status = 'denied';
      } else if (!state.geo.coords) {
        state.geo.status = 'searching';
      }
      syncVisuals();
    },
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 }
  );
}

// Receive direct CoreLocation GPS + True Heading updates when running inside native LensProLiDAR iOS app
window.__onNativeGPSUpdate = (gps) => {
  if (!state.geo.enabled || !gps || typeof gps.latitude !== 'number' || typeof gps.longitude !== 'number') return;
  state.geo.coords = {
    latitude: gps.latitude,
    longitude: gps.longitude,
    altitude: typeof gps.altitude === 'number' && Number.isFinite(gps.altitude) ? gps.altitude : null,
    accuracy: typeof gps.accuracy === 'number' && Number.isFinite(gps.accuracy) ? gps.accuracy : null,
    heading: typeof gps.heading === 'number' && Number.isFinite(gps.heading) && gps.heading >= 0 ? gps.heading : null,
    timestamp: gps.timestamp || Date.now()
  };
  state.geo.status = 'locked';
  renderCapabilitiesInspector();
  syncVisuals();
};

function setStatus(mode, text) {
  els.statusDot.className = `status-dot ${mode || ''}`.trim();
  els.statusSubtitle.textContent = text;
}

function updateSensorExplanationBanners() {
  if (vision && vision.isNativeBridge) {
    els.measureDepthTag.className = 'tag-hw';
    els.measureDepthTag.textContent = vision.nativeLiDAR.hasLiDAR ? 'Hardware LiDAR' : 'ARKit 6DoF';
    els.measureSensorText.innerHTML =
      '<strong>Native iPhone Hardware LiDAR Active:</strong> Streaming real-time ARKit <code>sceneDepth</code> + LiDAR mesh raycasts at 30 Hz. Aim the 3D reticle and tap <strong>+ Add Point</strong> for millimeter-accurate 3D world measurements!';
    els.spatialSensorText.innerHTML =
      '<strong>Native ARKit + LiDAR 6DoF Active:</strong> 3D objects are locked to physical room geometry via hardware LiDAR SLAM, with Neural Engine 21-joint hand tracking + LiDAR hand depth!';
    return;
  }
  if (vision.xrSupported) {
    els.measureDepthTag.className = 'tag-hw';
    els.measureDepthTag.textContent = 'WebXR LiDAR Ready';
    els.measureSensorText.innerHTML =
      '<strong>Hardware Depth / LiDAR Available:</strong> Tap <strong>Hardware LiDAR AR</strong> for native depth hit-testing, or measure directly in-page using 3D Gravity-Plane + Visual SLAM tracking (no calibration needed).';
    els.spatialSensorText.innerHTML =
      '<strong>3D World Lock + WebXR LiDAR Available:</strong> Objects stay anchored in 3D space as you move your phone and can be grabbed with your hand, or tap <strong>Hardware LiDAR AR</strong> for fullscreen depth AR.';
  } else if (vision.isIOS) {
    els.measureDepthTag.className = vision.imu.active ? 'tag-hw' : 'tag-sim';
    els.measureDepthTag.textContent = vision.imu.active ? '3D Gyro + SLAM' : 'Visual SLAM';
    els.measureSensorText.innerHTML =
      '<strong>Why no raw LiDAR in Safari?</strong> Apple blocks web browsers on iOS from reading raw LiDAR depth data directly. Instead, Lens Pro uses your iPhone’s <strong>3D Gyroscope + Gravity Plane + Visual Tracking</strong> to measure automatically in meters/cm <strong>with zero calibration</strong> — pins stay anchored in 3D space as you pan!';
    els.spatialSensorText.innerHTML =
      '<strong>World-Anchored 3D + Native LiDAR Bridge:</strong> Objects stay locked in 3D space as you tilt/pan your iPhone and can be grabbed &amp; moved with your hand. Because iOS Safari restricts raw LiDAR to ARKit, you can also tap <strong>Native LiDAR AR</strong> anytime to launch Apple’s hardware LiDAR scanner with your placed 3D scene!';
  } else {
    els.measureDepthTag.className = vision.imu.active ? 'tag-hw' : 'tag-sim';
    els.measureDepthTag.textContent = vision.imu.active ? '3D IMU + SLAM' : 'Visual SLAM';
  }
}

// Instantiate Vision Engine
const vision = new VisionEngine({
  stageEl: els.stage,
  videoEl: els.videoEl,
  visionCanvas: els.visionCanvas,
  spatialCanvas: els.spatialCanvas,
  xrOverlayEl: els.xrOverlay,
  getMirror: () => state.mirror,
  getZoom: () => state.pro.zoom,
  getDigitalZoom: () => (state.hw.zoom ? 1 : state.pro.zoom),
  getHardwareFocusDist: () => state.hw.liveFocusDistM,
  getActiveSource: () => Boolean(state.stream || state.fallbackBitmap || (vision && vision.isNativeBridge)),
  onStatus: (msg) => setStatus((state.stream || (vision && vision.isNativeBridge)) ? 'live' : 'warn', msg),
  onGestureShutter: () => {
    if (state.stream || state.fallbackBitmap || vision.isNativeBridge) executeCapture();
  },
  onUsdzUpdated: (blobUrl) => {
    if (blobUrl && vision.isIOS && !vision.isNativeBridge) {
      els.btnNativeLidarAR.href = blobUrl;
      els.btnNativeLidarAR.classList.remove('hidden');
    } else {
      els.btnNativeLidarAR.classList.add('hidden');
    }
  },
  onTelemetry: (t) => {
    if (t.nativeBridge) {
      updateSensorExplanationBanners();
      els.trackingBadge.classList.remove('hidden');
      els.trackingBadge.textContent = t.nativeLiDAR
        ? (typeof t.centerLiDARM === 'number' ? `LiDAR ${t.centerLiDARM.toFixed(2)}m` : 'Hardware LiDAR')
        : 'ARKit 6DoF';
    }
    if (typeof t.xrSupported === 'boolean' || typeof t.imuActive === 'boolean') {
      els.btnMeasureXR.classList.toggle('hidden', !vision.xrSupported);
      els.btnSpatialXR.classList.toggle('hidden', !vision.xrSupported);
      updateSensorExplanationBanners();
    }
    if ((typeof t.worldLock === 'boolean' || typeof t.imuActive === 'boolean') && !vision.isNativeBridge) {
      const showTrack = (state.mode === 'measure' || state.mode === 'spatial') && vision.worldLock;
      els.trackingBadge.classList.toggle('hidden', !showTrack);
      els.trackingBadge.textContent = vision.imu.active ? '6DoF IMU+SLAM' : '3D Visual Lock';
    }
    if (typeof t.measureLast === 'string') {
      els.statMeasureLast.textContent = t.measureLast;
      els.statMeasureTotal.textContent = t.measureTotal;
      els.statMeasureArea.textContent = t.measureArea;
    }
    if (typeof t.gesture === 'string') {
      els.statHandGesture.textContent = t.gesture;
      els.statHandPinch.textContent = `${t.pinchPct}%`;
      els.statHandDist.textContent = t.handDistCm ? `~${t.handDistCm}cm · ${t.fps}fps` : `${t.fps}fps`;
    }
    if (typeof t.spatialCount === 'number') {
      els.spatialGrabTag.className = t.spatialGrabbed ? 'tag-hw' : (vision.worldLock ? 'tag-hw' : 'tag-sim');
      els.spatialGrabTag.textContent = t.spatialGrabbed
        ? 'Grabbed (Hand)'
        : `${t.spatialCount} Anchored`;
      if (typeof t.spatialDepth === 'number') {
        els.spatialDepthSlider.value = String(t.spatialDepth);
        els.spatialDepthReadout.textContent = `${t.spatialDepth.toFixed(2)} m`;
      }
      if (typeof t.spatialScale === 'number') {
        els.spatialScaleSlider.value = String(t.spatialScale);
        els.spatialScaleReadout.textContent = `${t.spatialScale.toFixed(2)}×`;
      }
    }
  }
});

// ===================== GLOBAL ZOOM CONTROLLER (ALL MODES) =====================
function syncZoomControls() {
  const minZ = state.hw.zoom ? state.hw.zoom.min : 1;
  const maxZ = state.hw.zoom ? Math.min(state.hw.zoom.max, 10) : 5;
  const stepZ = state.hw.zoom ? (state.hw.zoom.step || 0.1) : 0.1;

  els.globalZoomSlider.min = String(minZ);
  els.globalZoomSlider.max = String(maxZ);
  els.globalZoomSlider.step = String(stepZ);
  state.pro.zoom = Math.max(minZ, Math.min(maxZ, state.pro.zoom));
  els.globalZoomSlider.value = String(state.pro.zoom);

  const label = `${state.pro.zoom.toFixed(1)}×`;
  els.globalZoomReadout.textContent = label;
  els.zoomBadge.textContent = label;

  document.querySelectorAll('.zoom-quick').forEach(btn => {
    const z = parseFloat(btn.dataset.zoom);
    btn.disabled = z < minZ - 0.05 || z > maxZ + 0.05;
    btn.classList.toggle('active', Math.abs(state.pro.zoom - z) < 0.12);
  });
}

function setGlobalZoom(nextZoom) {
  const minZ = state.hw.zoom ? state.hw.zoom.min : 1;
  const maxZ = state.hw.zoom ? Math.min(state.hw.zoom.max, 10) : 5;
  state.pro.zoom = Math.max(minZ, Math.min(maxZ, nextZoom));
  applyHardwareConstraints('zoom');
  syncZoomControls();
  syncVisuals();
}

els.globalZoomSlider.addEventListener('input', e => {
  setGlobalZoom(parseFloat(e.target.value));
});

document.querySelectorAll('.zoom-quick').forEach(btn => {
  btn.addEventListener('click', () => setGlobalZoom(parseFloat(btn.dataset.zoom)));
});

// ===================== MODE SWITCHER =====================
function switchMode(nextMode) {
  state.mode = nextMode;
  document.querySelectorAll('.mode-tab').forEach(btn => {
    const active = btn.dataset.mode === nextMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  els.panelCamera.classList.toggle('hidden', nextMode !== 'camera');
  els.panelMeasure.classList.toggle('hidden', nextMode !== 'measure');
  els.panelHands.classList.toggle('hidden', nextMode !== 'hands');
  els.panelSpatial.classList.toggle('hidden', nextMode !== 'spatial');

  vision.setMode(nextMode);
  updateSensorExplanationBanners();
  syncAll();
}

document.querySelectorAll('.mode-tab').forEach(btn => {
  btn.addEventListener('click', () => switchMode(btn.dataset.mode));
});

// ===================== PRO CAMERA HELPERS =====================
function isControlHardware(key) {
  if (key === 'shutter') return Boolean(state.hw.exposureTime);
  if (key === 'iso') return Boolean(state.hw.iso);
  if (key === 'ev') return Boolean(state.hw.exposureCompensation);
  if (key === 'wb') return Boolean(state.hw.colorTemperature);
  if (key === 'focus') return Boolean(state.hw.focusDistance);
  return false;
}

function kelvinToMultipliers(kelvin) {
  const k = Math.max(2000, Math.min(10000, kelvin)) / 100;
  const rgb = temp => {
    let r, g, b;
    if (temp <= 66) {
      r = 255;
      g = 99.4708025861 * Math.log(temp) - 161.1195681661;
      b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
    } else {
      r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
      g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
      b = 255;
    }
    return [Math.max(1, Math.min(255, r)), Math.max(1, Math.min(255, g)), Math.max(1, Math.min(255, b))];
  };
  const [r, g, b] = rgb(k);
  const [nr, ng, nb] = rgb(55);
  return [nr / r, ng / g, nb / b];
}

function getSimulatedExposureGain(extraEv = 0) {
  let deltaStops = extraEv;
  if (!state.hw.exposureCompensation) deltaStops += state.pro.ev;
  if (!state.hw.iso && !state.pro.isoAuto) deltaStops += Math.log2(state.pro.iso / 200) * 0.42;
  if (!state.hw.exposureTime && !state.pro.shutterAuto) deltaStops += Math.log2(state.pro.shutterSec / (1 / 125)) * 0.38;
  return Math.max(0.28, Math.min(2.8, Math.pow(2, deltaStops * 0.55)));
}

function getDofBlurPx() {
  const f = state.pro.apertureF;
  if (f >= 8.0) return 0;
  return Math.max(0, Math.pow((8.0 - f) / (8.0 - 1.4), 1.35) * 11.5);
}

function renderCapabilitiesInspector() {
  const items = [
    ['Shutter', state.hw.exposureTime],
    ['ISO', state.hw.iso],
    ['EV Bias', state.hw.exposureCompensation],
    ['Kelvin WB', state.hw.colorTemperature],
    ['Focus', state.hw.focusDistance],
    ['Zoom', state.hw.zoom],
    ['GPS Geo-EXIF', Boolean(state.geo.coords || ('geolocation' in navigator) || vision.isNativeBridge)],
    ['3D Gyro IMU', vision.imu.active],
    ['WebXR LiDAR', vision.xrSupported],
    ['iOS ARKit USDZ', vision.isIOS]
  ];
  els.capGrid.innerHTML = '';
  items.forEach(([name, supported]) => {
    const chip = document.createElement('span');
    chip.className = 'cap-chip';
    chip.innerHTML = `${name} <span class="${supported ? 'tag-hw' : 'tag-sim'}">${supported ? 'HW' : 'Sim'}</span>`;
    els.capGrid.appendChild(chip);
  });
}

function getTileDisplayValue(key) {
  switch (key) {
    case 'shutter': return state.pro.shutterAuto ? 'AUTO' : formatShutter(state.pro.shutterSec);
    case 'iso': return state.pro.isoAuto ? 'AUTO' : String(Math.round(state.pro.iso));
    case 'aperture': return formatAperture(state.pro.apertureF);
    case 'ev': return formatEV(state.pro.ev);
    case 'wb': return state.pro.wbAuto ? 'AUTO' : `${Math.round(state.pro.wbKelvin)}K`;
    case 'focus': return state.pro.focusAuto ? 'AF' : (state.hw.focusDistance ? `${state.pro.focusDist.toFixed(2)}m` : `${Math.round(state.pro.focusDist * 100)}%`);
    default: return '';
  }
}

function isControlManual(key) {
  switch (key) {
    case 'shutter': return !state.pro.shutterAuto;
    case 'iso': return !state.pro.isoAuto;
    case 'aperture': return state.pro.apertureF < 8.0;
    case 'ev': return Math.abs(state.pro.ev) >= 0.05;
    case 'wb': return !state.pro.wbAuto;
    case 'focus': return !state.pro.focusAuto;
    default: return false;
  }
}

function renderProStrip() {
  els.proStrip.innerHTML = '';
  PRO_CONTROLS.forEach(ctrl => {
    const hw = isControlHardware(ctrl.key);
    const selected = state.selectedControl === ctrl.key;
    const manual = isControlManual(ctrl.key);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.setAttribute('aria-selected', String(selected));
    btn.className = `pro-tile ${selected ? 'selected' : ''} ${manual ? 'manual-active' : ''}`.trim();
    btn.innerHTML = `
      <span class="pro-key">${ctrl.label} <span class="pro-dot ${hw ? 'hw' : 'sim'}"></span></span>
      <span class="pro-val">${getTileDisplayValue(ctrl.key)}</span>
    `;
    btn.addEventListener('click', () => {
      state.selectedControl = state.selectedControl === ctrl.key ? null : ctrl.key;
      renderProStrip();
      renderDialTray();
    });
    els.proStrip.appendChild(btn);
  });

  const modeLabels = {
    camera: PRO_CONTROLS.some(c => isControlManual(c.key)) ? 'PRO M' : 'AUTO',
    measure: '3D MEASURE',
    hands: 'HAND AI',
    spatial: 'SPATIAL 3D'
  };
  els.modeBadge.textContent = modeLabels[state.mode] || 'AUTO';

  const shutterStr = state.pro.shutterAuto ? 'AUTO' : formatShutter(state.pro.shutterSec);
  const isoStr = state.pro.isoAuto ? 'ISO AUTO' : `ISO ${Math.round(state.pro.iso)}`;
  const wbStr = state.pro.wbAuto ? 'WB AUTO' : `${Math.round(state.pro.wbKelvin)}K`;
  const evStr = Math.abs(state.pro.ev) >= 0.05 ? ` · ${formatEV(state.pro.ev)} EV` : '';
  els.exifLive.textContent = `${formatAperture(state.pro.apertureF)} · ${shutterStr} · ${isoStr} · ${wbStr}${evStr}`;
}

function renderDialTray() {
  const key = state.selectedControl;
  if (!key || state.mode !== 'camera') {
    els.dialTray.classList.add('hidden');
    return;
  }
  els.dialTray.classList.remove('hidden');
  const ctrl = PRO_CONTROLS.find(c => c.key === key);
  const hw = isControlHardware(key);
  els.dialTitle.textContent = ctrl.title;
  els.dialSourceBadge.className = hw ? 'tag-hw' : 'tag-sim';
  els.dialSourceBadge.textContent = hw ? 'Hardware' : 'Simulated';

  els.dialPresets.innerHTML = '';
  const addPreset = (label, active, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `preset-chip ${active ? 'active' : ''}`;
    b.textContent = label;
    b.addEventListener('click', onClick);
    els.dialPresets.appendChild(b);
  };

  if (key === 'shutter') {
    els.btnDialAuto.classList.remove('hidden');
    els.btnDialAuto.classList.toggle('active', state.pro.shutterAuto);
    let stops = SHUTTER_STOPS;
    if (state.hw.exposureTime) {
      const minS = state.hw.exposureTime.min * 1e-4, maxS = state.hw.exposureTime.max * 1e-4;
      stops = SHUTTER_STOPS.filter(s => s >= minS * 0.9 && s <= maxS * 1.1);
      if (stops.length < 3) stops = [minS, (minS + maxS) / 2, maxS];
    }
    els.dialSlider.min = '0';
    els.dialSlider.max = String(stops.length - 1);
    els.dialSlider.step = '1';
    const nearestIdx = stops.reduce((best, val, idx) =>
      Math.abs(val - state.pro.shutterSec) < Math.abs(stops[best] - state.pro.shutterSec) ? idx : best, 0);
    els.dialSlider.value = String(nearestIdx);
    els.dialReadout.textContent = state.pro.shutterAuto ? 'AUTO' : formatShutter(state.pro.shutterSec);
    els.dialNote.textContent = hw ? 'Driving physical camera sensor exposure time directly.' : 'Simulated exposure speed.';
    [1/1000, 1/250, 1/60, 1/15, 0.5].forEach(s => {
      if (stops.some(st => Math.abs(st - s) < s * 0.35)) {
        addPreset(formatShutter(s), !state.pro.shutterAuto && Math.abs(state.pro.shutterSec - s) < s * 0.2, () => {
          state.pro.shutterAuto = false; state.pro.shutterSec = s; applyHardwareConstraints('shutter'); syncAll();
        });
      }
    });
  } else if (key === 'iso') {
    els.btnDialAuto.classList.remove('hidden');
    els.btnDialAuto.classList.toggle('active', state.pro.isoAuto);
    const minIso = state.hw.iso ? state.hw.iso.min : 50;
    const maxIso = state.hw.iso ? state.hw.iso.max : 6400;
    els.dialSlider.min = String(minIso);
    els.dialSlider.max = String(maxIso);
    els.dialSlider.step = String(state.hw.iso ? Math.max(10, state.hw.iso.step || 50) : 50);
    els.dialSlider.value = String(Math.max(minIso, Math.min(maxIso, state.pro.iso)));
    els.dialReadout.textContent = state.pro.isoAuto ? 'AUTO' : String(Math.round(state.pro.iso));
    els.dialNote.textContent = hw ? `Driving camera sensor ISO (${minIso}–${maxIso}).` : 'Simulated ISO gain with realistic high-ISO luminance grain on capture.';
    ISO_STOPS.filter(v => v >= minIso && v <= maxIso).forEach(v => {
      addPreset(String(v), !state.pro.isoAuto && Math.abs(state.pro.iso - v) < 25, () => {
        state.pro.isoAuto = false; state.pro.iso = v; applyHardwareConstraints('iso'); syncAll();
      });
    });
  } else if (key === 'aperture') {
    els.btnDialAuto.classList.add('hidden');
    els.dialSlider.min = '0';
    els.dialSlider.max = String(APERTURE_STOPS.length - 1);
    els.dialSlider.step = '1';
    const idx = APERTURE_STOPS.indexOf(state.pro.apertureF);
    els.dialSlider.value = String(idx >= 0 ? idx : 5);
    els.dialReadout.textContent = formatAperture(state.pro.apertureF);
    els.dialNote.textContent = 'Lower f-numbers (f/1.4–f/4.0) apply optical depth-of-field bokeh around your tap-to-focus reticle.';
    APERTURE_STOPS.forEach(f => {
      addPreset(formatAperture(f), state.pro.apertureF === f, () => { state.pro.apertureF = f; syncAll(); });
    });
  } else if (key === 'ev') {
    els.btnDialAuto.classList.remove('hidden');
    els.btnDialAuto.classList.toggle('active', Math.abs(state.pro.ev) < 0.05);
    const minEv = state.hw.exposureCompensation ? state.hw.exposureCompensation.min : -3;
    const maxEv = state.hw.exposureCompensation ? state.hw.exposureCompensation.max : 3;
    els.dialSlider.min = String(minEv);
    els.dialSlider.max = String(maxEv);
    els.dialSlider.step = String(state.hw.exposureCompensation ? (state.hw.exposureCompensation.step || 0.1) : 0.1);
    els.dialSlider.value = String(Math.max(minEv, Math.min(maxEv, state.pro.ev)));
    els.dialReadout.textContent = `${formatEV(state.pro.ev)} EV`;
    els.dialNote.textContent = hw ? 'Driving hardware exposure compensation (EV bias).' : 'Adjusting exposure compensation computationally in real time.';
    [-2, -1, 0, 1, 2].filter(v => v >= minEv && v <= maxEv).forEach(v => {
      addPreset(`${v > 0 ? '+' : ''}${v} EV`, Math.abs(state.pro.ev - v) < 0.08, () => {
        state.pro.ev = v; applyHardwareConstraints('ev'); syncAll();
      });
    });
  } else if (key === 'wb') {
    els.btnDialAuto.classList.remove('hidden');
    els.btnDialAuto.classList.toggle('active', state.pro.wbAuto);
    const minK = state.hw.colorTemperature ? state.hw.colorTemperature.min : 2500;
    const maxK = state.hw.colorTemperature ? state.hw.colorTemperature.max : 8000;
    els.dialSlider.min = String(minK);
    els.dialSlider.max = String(maxK);
    els.dialSlider.step = String(state.hw.colorTemperature ? Math.max(50, state.hw.colorTemperature.step || 100) : 100);
    els.dialSlider.value = String(Math.max(minK, Math.min(maxK, state.pro.wbKelvin)));
    els.dialReadout.textContent = state.pro.wbAuto ? 'AUTO' : `${Math.round(state.pro.wbKelvin)}K`;
    els.dialNote.textContent = hw ? `Driving hardware white balance (${minK}K–${maxK}K).` : 'Computational Kelvin white-balance calibration.';
    WB_PRESETS.forEach(p => {
      if (p.k === null) addPreset(p.label, state.pro.wbAuto, () => { state.pro.wbAuto = true; applyHardwareConstraints('wb'); syncAll(); });
      else if (p.k >= minK && p.k <= maxK) addPreset(p.label, !state.pro.wbAuto && Math.abs(state.pro.wbKelvin - p.k) < 150, () => {
        state.pro.wbAuto = false; state.pro.wbKelvin = p.k; applyHardwareConstraints('wb'); syncAll();
      });
    });
  } else if (key === 'focus') {
    els.btnDialAuto.classList.remove('hidden');
    els.btnDialAuto.classList.toggle('active', state.pro.focusAuto);
    const minF = state.hw.focusDistance ? state.hw.focusDistance.min : 0;
    const maxF = state.hw.focusDistance ? state.hw.focusDistance.max : 1;
    els.dialSlider.min = String(minF);
    els.dialSlider.max = String(maxF);
    els.dialSlider.step = String(state.hw.focusDistance ? (state.hw.focusDistance.step || 0.02) : 0.02);
    els.dialSlider.value = String(Math.max(minF, Math.min(maxF, state.pro.focusDist)));
    els.dialReadout.textContent = state.pro.focusAuto ? 'AF' : (hw ? `${state.pro.focusDist.toFixed(2)}m` : `${Math.round(state.pro.focusDist * 100)}%`);
    els.dialNote.textContent = hw ? 'Driving physical lens focus motor (enable Peak in Tools for focus peaking).' : 'Adjusts simulated focus falloff zone around your tap-to-focus reticle.';
    addPreset('AF', state.pro.focusAuto, () => { state.pro.focusAuto = true; applyHardwareConstraints('focus'); syncAll(); });
    addPreset('Macro', !state.pro.focusAuto && Math.abs(state.pro.focusDist - minF) < (maxF - minF) * 0.12, () => { state.pro.focusAuto = false; state.pro.focusDist = minF; applyHardwareConstraints('focus'); syncAll(); });
    addPreset('Infinity ∞', !state.pro.focusAuto && Math.abs(state.pro.focusDist - maxF) < (maxF - minF) * 0.12, () => { state.pro.focusAuto = false; state.pro.focusDist = maxF; applyHardwareConstraints('focus'); syncAll(); });
  }
}

async function applyHardwareConstraints(scope = 'all') {
  if (vision && vision.isNativeBridge && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lidarBridge) {
    window.webkit.messageHandlers.lidarBridge.postMessage({
      action: 'cameraControls',
      zoom: state.pro.zoom,
      torch: state.torchOn,
      ev: state.pro.ev,
      shutterAuto: state.pro.shutterAuto,
      shutterSec: state.pro.shutterSec,
      isoAuto: state.pro.isoAuto,
      iso: state.pro.iso,
      focusAuto: state.pro.focusAuto,
      focusDist: state.pro.focusDist
    });
    return;
  }
  if (!state.stream) return;
  const track = state.stream.getVideoTracks()[0];
  if (!track || typeof track.applyConstraints !== 'function') return;

  const adv = {};
  if ((scope === 'all' || scope === 'shutter' || scope === 'iso') && (state.hw.exposureTime || state.hw.iso)) {
    const wantManualExp = (!state.pro.shutterAuto && state.hw.exposureTime) || (!state.pro.isoAuto && state.hw.iso);
    if (wantManualExp && state.hw.exposureModes.includes('manual')) {
      adv.exposureMode = 'manual';
      if (!state.pro.shutterAuto && state.hw.exposureTime) {
        adv.exposureTime = Math.max(state.hw.exposureTime.min, Math.min(state.hw.exposureTime.max, Math.round(state.pro.shutterSec * 1e4)));
      }
      if (!state.pro.isoAuto && state.hw.iso) {
        adv.iso = Math.max(state.hw.iso.min, Math.min(state.hw.iso.max, Math.round(state.pro.iso)));
      }
    } else if (state.hw.exposureModes.includes('continuous')) {
      adv.exposureMode = 'continuous';
    }
  }
  if ((scope === 'all' || scope === 'ev') && state.hw.exposureCompensation) {
    adv.exposureCompensation = Math.max(state.hw.exposureCompensation.min, Math.min(state.hw.exposureCompensation.max, state.pro.ev));
  }
  if ((scope === 'all' || scope === 'wb') && state.hw.colorTemperature) {
    if (!state.pro.wbAuto && state.hw.wbModes.includes('manual')) {
      adv.whiteBalanceMode = 'manual';
      adv.colorTemperature = Math.max(state.hw.colorTemperature.min, Math.min(state.hw.colorTemperature.max, Math.round(state.pro.wbKelvin)));
    } else if (state.hw.wbModes.includes('continuous')) {
      adv.whiteBalanceMode = 'continuous';
    }
  }
  if ((scope === 'all' || scope === 'focus') && state.hw.focusDistance) {
    if (!state.pro.focusAuto && state.hw.focusModes.includes('manual')) {
      adv.focusMode = 'manual';
      adv.focusDistance = Math.max(state.hw.focusDistance.min, Math.min(state.hw.focusDistance.max, state.pro.focusDist));
    } else if (state.hw.focusModes.includes('continuous')) {
      adv.focusMode = 'continuous';
    }
  }
  if ((scope === 'all' || scope === 'zoom') && state.hw.zoom) {
    adv.zoom = Math.max(state.hw.zoom.min, Math.min(state.hw.zoom.max, state.pro.zoom));
  }
  if (Object.keys(adv).length === 0) return;
  try {
    await track.applyConstraints({ advanced: [adv] });
  } catch (_) {
    for (const [k, v] of Object.entries(adv)) {
      try { await track.applyConstraints({ advanced: [{ [k]: v }] }); } catch (_) {}
    }
  }
}

function renderFilters() {
  els.filterStrip.innerHTML = '';
  FILTERS.forEach(f => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `filter-pill ${f.id === state.filterId ? 'active' : ''}`;
    btn.textContent = f.label;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(f.id === state.filterId));
    btn.addEventListener('click', () => { state.filterId = f.id; renderFilters(); syncVisuals(); });
    els.filterStrip.appendChild(btn);
  });
}

function getSourceCropRect(srcW, srcH) {
  const [aw, ah] = state.aspect.split('/').map(Number);
  const targetRatio = aw / ah;
  let cropW = srcW, cropH = srcH;
  if (srcW / srcH > targetRatio) cropW = srcH * targetRatio;
  else cropH = srcW / targetRatio;
  const z = state.hw.zoom ? 1 : state.pro.zoom;
  cropW /= z;
  cropH /= z;
  return {
    sx: (srcW - cropW) * 0.5,
    sy: (srcH - cropH) * 0.5,
    sw: cropW,
    sh: cropH
  };
}

// Explicitly size <video> / <img> to exact cover dimensions (coverW x coverH) centered inside .stage
// so iOS Safari's hardware AVSampleBufferDisplayLayer never letterboxes or misaligns live HUD overlays!
function layoutStageMedia() {
  const rect = els.stage.getBoundingClientRect();
  const sw = rect.width;
  const sh = rect.height;
  if (!sw || !sh) return;

  const fitEl = (el, srcW, srcH) => {
    if (!srcW || !srcH) {
      el.style.left = '0px';
      el.style.top = '0px';
      el.style.width = `${sw}px`;
      el.style.height = `${sh}px`;
      el.style.transformOrigin = '50% 50%';
      return;
    }
    const coverScale = Math.max(sw / srcW, sh / srcH);
    const coverW = srcW * coverScale;
    const coverH = srcH * coverScale;
    el.style.width = `${coverW.toFixed(2)}px`;
    el.style.height = `${coverH.toFixed(2)}px`;
    el.style.left = `${((sw - coverW) * 0.5).toFixed(2)}px`;
    el.style.top = `${((sh - coverH) * 0.5).toFixed(2)}px`;
    el.style.transformOrigin = '50% 50%';
  };

  if (state.stream) {
    fitEl(els.videoEl, els.videoEl.videoWidth, els.videoEl.videoHeight);
  }
  if (state.fallbackBitmap) {
    fitEl(els.fallbackImg, state.fallbackBitmap.naturalWidth, state.fallbackBitmap.naturalHeight);
  }
}

function syncVisuals() {
  els.stage.style.aspectRatio = state.aspect.replace('/', ' / ');
  layoutStageMedia();

  const filter = currentFilter();
  const scaleX = state.mirror ? -1 : 1;
  const digitalScale = state.hw.zoom ? 1 : state.pro.zoom;
  const tf = `scaleX(${scaleX}) scale(${digitalScale})`;

  const expGain = getSimulatedExposureGain(0);
  const cssParts = [];
  if (filter.css) cssParts.push(filter.css);
  if (Math.abs(expGain - 1) > 0.02) cssParts.push(`brightness(${expGain.toFixed(3)})`);
  const cssFilter = cssParts.length ? cssParts.join(' ') : 'none';

  els.videoEl.style.filter = cssFilter;
  els.videoEl.style.transform = tf;
  els.fallbackImg.style.filter = cssFilter;
  els.fallbackImg.style.transform = tf;

  if (!state.hw.colorTemperature && !state.pro.wbAuto && Math.abs(state.pro.wbKelvin - 5500) >= 150) {
    const diff = (state.pro.wbKelvin - 5500) / 2500;
    els.wbTintLayer.style.backgroundColor = diff > 0 ? 'rgb(255, 168, 76)' : 'rgb(88, 166, 255)';
    els.wbTintLayer.style.opacity = Math.min(0.42, Math.abs(diff) * 0.34).toFixed(2);
  } else {
    els.wbTintLayer.style.opacity = '0';
  }

  const blurPx = state.mode === 'camera' ? getDofBlurPx() : 0;
  const active = Boolean(state.stream || state.fallbackBitmap || vision.isNativeBridge);
  if (active && blurPx > 0.3) {
    const fx = Math.round(state.focusPoint.x * 100);
    const fy = Math.round(state.focusPoint.y * 100);
    const innerR = state.pro.focusAuto ? 24 : (14 + state.pro.focusDist * 22);
    const mask = `radial-gradient(circle at ${fx}% ${fy}%, transparent ${innerR}%, black ${innerR + 34}%)`;
    els.dofBlurLayer.style.backdropFilter = `blur(${blurPx.toFixed(1)}px)`;
    els.dofBlurLayer.style.webkitBackdropFilter = `blur(${blurPx.toFixed(1)}px)`;
    els.dofBlurLayer.style.maskImage = mask;
    els.dofBlurLayer.style.webkitMaskImage = mask;
    els.dofBlurLayer.style.opacity = '1';
  } else {
    els.dofBlurLayer.style.opacity = '0';
    els.dofBlurLayer.style.backdropFilter = 'none';
    els.dofBlurLayer.style.webkitBackdropFilter = 'none';
  }

  els.fmtBadge.textContent = state.format.toUpperCase();
  els.aebBadge.classList.toggle('hidden', !state.aebEnabled);

  const showGps = active && state.geo.enabled;
  els.gpsBadge.classList.toggle('hidden', !showGps);
  if (showGps) {
    els.gpsBadge.classList.toggle('accent', state.geo.status === 'locked');
    els.gpsBadge.classList.toggle('warn', state.geo.status === 'denied' || state.geo.status === 'unsupported');
    if (state.geo.status === 'locked') {
      els.gpsBadge.textContent = 'GPS ✓';
    } else if (state.geo.status === 'denied') {
      els.gpsBadge.textContent = 'GPS Blocked';
    } else if (state.geo.status === 'unsupported') {
      els.gpsBadge.textContent = 'No GPS';
    } else {
      els.gpsBadge.textContent = 'GPS…';
    }
  }

  const showTrack = active && (vision.isNativeBridge || ((state.mode === 'measure' || state.mode === 'spatial') && vision.worldLock));
  els.trackingBadge.classList.toggle('hidden', !showTrack);
  if (!vision.isNativeBridge) {
    els.trackingBadge.textContent = vision.imu.active ? '6DoF IMU+SLAM' : '3D Visual Lock';
  }

  const showGrid = active && state.mode === 'camera';
  els.gridThirds.classList.toggle('hidden', !(showGrid && state.gridMode === 'thirds'));
  els.gridPhi.classList.toggle('hidden', !(showGrid && state.gridMode === 'phi'));
  els.gridCross.classList.toggle('hidden', !(showGrid && state.gridMode === 'cross'));
  els.horizonLevel.classList.toggle('hidden', !(active && state.showLevel));

  els.hudTop.classList.toggle('hidden', !active);
  els.hudBottom.classList.toggle('hidden', !(active && state.mode === 'camera'));
  els.histogramWrap.classList.toggle('hidden', !state.showHistogram || vision.isNativeBridge);
  els.assistCanvas.classList.toggle('hidden', !(active && !vision.isNativeBridge && state.mode === 'camera' && (state.showZebras || state.showPeaking)));
  els.lensBadge.textContent = vision.isNativeBridge
    ? 'ARKit Rear'
    : (state.stream ? (state.facingMode === 'user' ? 'Front' : 'Rear') : 'Loaded Photo');
}

function syncAll() {
  syncZoomControls();
  renderProStrip();
  renderDialTray();
  syncVisuals();
}

// ===================== LIVE HISTOGRAM / ZEBRAS / PEAKING =====================
function stopAnalysisLoop() {
  if (state.analysisTimer) { clearInterval(state.analysisTimer); state.analysisTimer = null; }
}
function startAnalysisLoop() {
  stopAnalysisLoop();
  state.analysisTimer = setInterval(runFrameAnalysis, 160);
}
function runFrameAnalysis() {
  // Poll live hardware focusDistance when available
  if (state.stream) {
    const t = state.stream.getVideoTracks()[0];
    if (t && t.getSettings) {
      const s = t.getSettings();
      if (typeof s.focusDistance === 'number' && s.focusDistance > 0) {
        state.hw.liveFocusDistM = s.focusDistance;
      }
    }
  }

  if (state.mode !== 'camera') return;
  const active = Boolean(state.stream || state.fallbackBitmap);
  if (!active || (!state.showHistogram && !state.showZebras && !state.showPeaking)) return;

  const src = state.stream ? els.videoEl : state.fallbackBitmap;
  const sw = state.stream ? els.videoEl.videoWidth : state.fallbackBitmap.naturalWidth;
  const sh = state.stream ? els.videoEl.videoHeight : state.fallbackBitmap.naturalHeight;
  if (!sw || !sh) return;

  const [aw, ah] = state.aspect.split('/').map(Number);
  const w = 160;
  const h = Math.max(60, Math.round(w / (aw / ah)));
  if (els.analysisCanvas.width !== w || els.analysisCanvas.height !== h) {
    els.analysisCanvas.width = w;
    els.analysisCanvas.height = h;
  }
  const crop = getSourceCropRect(sw, sh);
  const aCtx = els.analysisCanvas.getContext('2d', { willReadFrequently: true });
  aCtx.save();
  if (state.mirror) { aCtx.translate(w, 0); aCtx.scale(-1, 1); }
  aCtx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h);
  aCtx.restore();

  const d = aCtx.getImageData(0, 0, w, h).data;
  const expGain = getSimulatedExposureGain(0);
  const rBins = new Uint32Array(64), gBins = new Uint32Array(64), bBins = new Uint32Array(64);
  const luma = new Uint8Array(w * h);
  let clipped = 0;

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = Math.min(255, d[i] * expGain);
    const g = Math.min(255, d[i + 1] * expGain);
    const b = Math.min(255, d[i + 2] * expGain);
    const y = (0.299 * r + 0.587 * g + 0.114 * b) | 0;
    luma[p] = y;
    if (y >= 246) clipped++;
    rBins[r >> 2]++; gBins[g >> 2]++; bBins[b >> 2]++;
  }

  if (state.showHistogram) {
    const hCanvas = els.histogramCanvas;
    const hCtx = hCanvas.getContext('2d');
    const cw = hCanvas.width, ch = hCanvas.height;
    hCtx.clearRect(0, 0, cw, ch);
    let maxBin = 1;
    for (let i = 1; i < 63; i++) maxBin = Math.max(maxBin, rBins[i], gBins[i], bBins[i]);
    const drawChan = (bins, color) => {
      hCtx.beginPath(); hCtx.moveTo(0, ch);
      for (let i = 0; i < 64; i++) hCtx.lineTo((i / 63) * cw, ch - Math.min(1, bins[i] / maxBin) * (ch - 3));
      hCtx.lineTo(cw, ch); hCtx.closePath(); hCtx.fillStyle = color; hCtx.fill();
    };
    hCtx.globalCompositeOperation = 'screen';
    drawChan(rBins, 'rgba(239,68,68,0.55)');
    drawChan(gBins, 'rgba(34,197,94,0.55)');
    drawChan(bBins, 'rgba(59,130,246,0.55)');
    hCtx.globalCompositeOperation = 'source-over';
    const clipPct = (clipped / (w * h)) * 100;
    els.clipIndicator.textContent = clipPct > 1.5 ? `CLIP ${clipPct.toFixed(0)}%` : '';
    els.clipIndicator.style.color = clipPct > 1.5 ? '#f87171' : '';
  }

  if (state.showZebras || state.showPeaking) {
    const ov = els.assistCanvas;
    if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
    const oCtx = ov.getContext('2d');
    const out = oCtx.createImageData(w, h);
    const od = out.data;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x, oi = idx * 4;
        if (state.showZebras && luma[idx] >= 244 && ((x + y) % 6 < 2)) {
          od[oi] = 248; od[oi + 1] = 113; od[oi + 2] = 113; od[oi + 3] = 215;
          continue;
        }
        if (state.showPeaking) {
          const gx = -luma[idx - w - 1] + luma[idx - w + 1] - 2 * luma[idx - 1] + 2 * luma[idx + 1] - luma[idx + w - 1] + luma[idx + w + 1];
          const gy = -luma[idx - w - 1] - 2 * luma[idx - w] - luma[idx - w + 1] + luma[idx + w - 1] + 2 * luma[idx + w] + luma[idx + w + 1];
          if (Math.abs(gx) + Math.abs(gy) > 165) { od[oi] = 20; od[oi + 1] = 220; od[oi + 2] = 200; od[oi + 3] = 225; }
        }
      }
    }
    oCtx.putImageData(out, 0, 0);
  }
}

// ===================== CAMERA LIFECYCLE =====================
function stopStream() {
  stopAnalysisLoop();
  if (!vision.isNativeBridge && !state.fallbackBitmap) {
    stopGeoWatch();
  }
  if (state.countdownHandle) { clearInterval(state.countdownHandle); state.countdownHandle = null; els.countdownOverlay.classList.add('hidden'); }
  if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
  state.torchOn = false;
  state.hw = { exposureTime: null, iso: null, exposureCompensation: null, colorTemperature: null, focusDistance: null, zoom: null, torch: false, exposureModes: [], focusModes: [], wbModes: [], liveFocusDistM: null };
  els.btnTorch.classList.add('hidden');
  els.btnTorch.classList.remove('active');
  els.videoEl.srcObject = null;
  els.videoEl.classList.add('hidden');
  els.btnStop.classList.add('hidden');
  els.btnFlip.disabled = true;
  if (!state.fallbackBitmap) {
    els.btnShutter.disabled = true;
    els.stageOverlay.classList.remove('hidden');
    setStatus('', 'Camera stopped — tap Enable Live Camera to resume');
  }
  renderCapabilitiesInspector();
  syncAll();
}

async function enumerateCameras() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    if (cams.length > 1) {
      els.cameraSelect.innerHTML = '';
      cams.forEach((c, i) => {
        const opt = document.createElement('option');
        opt.value = c.deviceId;
        opt.textContent = c.label || `Camera ${i + 1}`;
        if (c.deviceId === state.deviceId) opt.selected = true;
        els.cameraSelect.appendChild(opt);
      });
      els.deviceRow.classList.remove('hidden');
    } else {
      els.deviceRow.classList.add('hidden');
    }
  } catch (_) {}
}

function inspectTrackCapabilities(track) {
  const caps = track && typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
  const sets = track && typeof track.getSettings === 'function' ? track.getSettings() : {};
  const rangeOf = c => (c && typeof c.min === 'number' && typeof c.max === 'number' && c.max > c.min) ? c : null;

  state.hw = {
    exposureTime: rangeOf(caps.exposureTime),
    iso: rangeOf(caps.iso),
    exposureCompensation: rangeOf(caps.exposureCompensation),
    colorTemperature: rangeOf(caps.colorTemperature),
    focusDistance: rangeOf(caps.focusDistance),
    zoom: rangeOf(caps.zoom),
    torch: Boolean(caps.torch),
    exposureModes: Array.isArray(caps.exposureMode) ? caps.exposureMode : [],
    focusModes: Array.isArray(caps.focusMode) ? caps.focusMode : [],
    wbModes: Array.isArray(caps.whiteBalanceMode) ? caps.whiteBalanceMode : [],
    liveFocusDistM: typeof sets.focusDistance === 'number' && sets.focusDistance > 0 ? sets.focusDistance : null
  };
  if (typeof sets.iso === 'number') state.pro.iso = sets.iso;
  if (typeof sets.exposureTime === 'number') state.pro.shutterSec = sets.exposureTime * 1e-4;
  if (typeof sets.colorTemperature === 'number') state.pro.wbKelvin = sets.colorTemperature;
  if (typeof sets.focusDistance === 'number') state.pro.focusDist = sets.focusDistance;
  state.pro.zoom = typeof sets.zoom === 'number' ? sets.zoom : (state.hw.zoom ? state.hw.zoom.min : 1.0);
  els.btnTorch.classList.toggle('hidden', !state.hw.torch);
  renderCapabilitiesInspector();
}

async function startCamera(useDeviceId = false) {
  // Activate 3D gyroscope/motion sensors & GPS geo-tagging right inside the user's tap gesture!
  vision.enableMotionSensors().then(() => {
    renderCapabilitiesInspector();
    updateSensorExplanationBanners();
    syncVisuals();
  });
  startGeoWatch();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    els.overlayTitle.textContent = 'Live camera unavailable here';
    els.overlayMessage.textContent = 'Browser live camera requires an HTTPS page. Use Native Camera below, or open this app over HTTPS.';
    els.stageOverlay.classList.remove('hidden');
    setStatus('error', 'Live camera requires HTTPS');
    return;
  }
  stopStream();
  startGeoWatch();
  state.fallbackBitmap = null;
  els.fallbackImg.classList.add('hidden');
  setStatus('warn', 'Requesting camera permission...');

  const video = useDeviceId && state.deviceId
    ? { deviceId: { exact: state.deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    : { facingMode: { ideal: state.facingMode }, width: { ideal: 1920 }, height: { ideal: 1080 } };

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    state.stream = stream;
    const track = stream.getVideoTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    if (settings.deviceId) state.deviceId = settings.deviceId;
    if (settings.facingMode) state.facingMode = settings.facingMode;

    state.mirror = state.facingMode === 'user';
    els.btnMirror.textContent = state.mirror ? 'Mirror: On' : 'Mirror: Off';
    els.btnMirror.classList.toggle('active', state.mirror);

    els.videoEl.srcObject = stream;
    await els.videoEl.play();
    inspectTrackCapabilities(track);
    await applyHardwareConstraints('all');
    await enumerateCameras();

    els.videoEl.classList.remove('hidden');
    els.stageOverlay.classList.add('hidden');
    els.btnShutter.disabled = false;
    els.btnFlip.disabled = false;
    els.btnStop.classList.remove('hidden');

    layoutStageMedia();
    vision.resetWorldOrigin();
    const dims = (els.videoEl.videoWidth && els.videoEl.videoHeight)
      ? ` (${els.videoEl.videoWidth}×${els.videoEl.videoHeight})`
      : (settings.width && settings.height ? ` (${settings.width}×${settings.height})` : '');
    setStatus('live', `Live ${state.facingMode === 'user' ? 'front' : 'rear'} lens${dims}`);
    startAnalysisLoop();
    if (state.mode !== 'camera') vision.startLoop();
    syncAll();
    requestAnimationFrame(layoutStageMedia);
  } catch (err) {
    let title = 'Could not access camera';
    let msg = err && err.message ? err.message : 'Camera permission was denied.';
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      title = 'Camera permission blocked';
      msg = 'Grant camera permission in your browser settings and retry, or tap Native Camera below.';
    } else if (err && err.name === 'NotFoundError') {
      title = 'No camera detected';
      msg = 'No camera hardware was found. You can still upload a photo to try the filters and tools.';
    }
    els.overlayTitle.textContent = title;
    els.overlayMessage.textContent = msg;
    els.stageOverlay.classList.remove('hidden');
    setStatus('error', title);
  }
}

// ===================== PHOTO CAPTURE & COMPOSITING =====================
function applyProPixelPipeline(ctx, w, h, filterId, extraEv) {
  const expGain = getSimulatedExposureGain(extraEv);
  const applyWb = !state.hw.colorTemperature && !state.pro.wbAuto && Math.abs(state.pro.wbKelvin - 5500) >= 100;
  const [wr, wg, wb] = applyWb ? kelvinToMultipliers(state.pro.wbKelvin) : [1, 1, 1];
  const grainStrength = (!state.hw.iso && !state.pro.isoAuto && state.pro.iso >= 800) ? Math.min(24, Math.log2(state.pro.iso / 400) * 7.5) : 0;
  if (filterId === 'natural' && Math.abs(expGain - 1) < 0.02 && !applyWb && grainStrength === 0) return;

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * expGain * wr, g = d[i + 1] * expGain * wg, b = d[i + 2] * expGain * wb;
    if (grainStrength > 0) { const n = (Math.random() - 0.5) * grainStrength; r += n; g += n; b += n; }
    if (filterId === 'vivid') {
      const avg = 0.299 * r + 0.587 * g + 0.114 * b;
      r = (avg + (r - avg) * 1.36 - 128) * 1.08 + 128;
      g = (avg + (g - avg) * 1.36 - 128) * 1.08 + 128;
      b = (avg + (b - avg) * 1.36 - 128) * 1.08 + 128;
    } else if (filterId === 'mono') {
      r = g = b = (0.299 * r + 0.587 * g + 0.114 * b - 128) * 1.18 + 128;
    } else if (filterId === 'noir') {
      r = g = b = ((0.299 * r + 0.587 * g + 0.114 * b) * 0.92 - 128) * 1.45 + 128;
    } else if (filterId === 'warm') {
      const sr = r * 0.393 + g * 0.769 + b * 0.189, sg = r * 0.349 + g * 0.686 + b * 0.168, sb = r * 0.272 + g * 0.534 + b * 0.131;
      r = (r * 0.74 + sr * 0.26) * 1.04; g = (g * 0.74 + sg * 0.26) * 1.03; b = (b * 0.74 + sb * 0.26) * 0.96;
    } else if (filterId === 'cool') {
      r = (r * 0.94 - 128) * 1.05 + 128; g = (g * 1.02 - 128) * 1.05 + 128; b = (b * 1.12 - 128) * 1.05 + 128;
    } else if (filterId === 'fade') {
      const avg = 0.299 * r + 0.587 * g + 0.114 * b;
      r = (avg + (r - avg) * 0.82 - 128) * 0.88 + 138; g = (avg + (g - avg) * 0.82 - 128) * 0.88 + 138; b = (avg + (b - avg) * 0.82 - 128) * 0.88 + 138;
    }
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  ctx.putImageData(img, 0, 0);
}

function applyDepthOfFieldToCanvas(canvas, blurPx) {
  if (blurPx < 0.4) return;
  const w = canvas.width, h = canvas.height;
  const bCanvas = els.blurCanvas;
  bCanvas.width = w; bCanvas.height = h;
  const bCtx = bCanvas.getContext('2d');
  const factor = Math.max(4, Math.round(blurPx * 2.1));
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(16, Math.round(w / factor));
  tmp.height = Math.max(16, Math.round(h / factor));
  tmp.getContext('2d').drawImage(canvas, 0, 0, tmp.width, tmp.height);
  bCtx.imageSmoothingEnabled = true; bCtx.imageSmoothingQuality = 'high';
  bCtx.clearRect(0, 0, w, h); bCtx.drawImage(tmp, 0, 0, w, h);

  const fx = state.focusPoint.x * w, fy = state.focusPoint.y * h;
  const maxR = Math.hypot(w, h) * 0.55;
  const innerFrac = state.pro.focusAuto ? 0.24 : (0.14 + state.pro.focusDist * 0.22);
  bCtx.globalCompositeOperation = 'destination-out';
  const grad = bCtx.createRadialGradient(fx, fy, maxR * innerFrac, fx, fy, maxR * (innerFrac + 0.36));
  grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  bCtx.fillStyle = grad; bCtx.fillRect(0, 0, w, h);
  bCtx.globalCompositeOperation = 'source-over';
  canvas.getContext('2d').drawImage(bCanvas, 0, 0);
}

function captureSingleFrame(extraEv = 0, labelSuffix = '', nativeBitmap = null) {
  if (vision.isNativeBridge && !nativeBitmap && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lidarBridge) {
    window.__onNativeCameraSnapshot = (dataUrl) => {
      const img = new Image();
      img.onload = () => captureSingleFrame(extraEv, labelSuffix, img);
      img.src = dataUrl;
    };
    const r = els.stage.getBoundingClientRect();
    const winW = window.innerWidth || r.width || 1;
    const winH = window.innerHeight || r.height || 1;
    window.webkit.messageHandlers.lidarBridge.postMessage({
      action: 'captureSnapshot',
      x: r.left / winW,
      y: r.top / winH,
      w: r.width / winW,
      h: r.height / winH
    });
    return;
  }

  const src = nativeBitmap || (state.stream ? els.videoEl : state.fallbackBitmap);
  if (!src) return;
  const srcW = nativeBitmap ? nativeBitmap.naturalWidth : (state.stream ? els.videoEl.videoWidth : state.fallbackBitmap.naturalWidth);
  const srcH = nativeBitmap ? nativeBitmap.naturalHeight : (state.stream ? els.videoEl.videoHeight : state.fallbackBitmap.naturalHeight);
  if (!srcW || !srcH) return;

  const crop = getSourceCropRect(srcW, srcH);
  const { sx, sy, sw: cropW, sh: cropH } = crop;

  const maxDim = 1920;
  let outW = Math.round(cropW), outH = Math.round(cropH);
  if (Math.max(outW, outH) > maxDim) {
    const s = maxDim / Math.max(outW, outH);
    outW = Math.round(outW * s); outH = Math.round(outH * s);
  }

  const c = els.captureCanvas;
  c.width = outW; c.height = outH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.save();
  if (state.mirror) { ctx.translate(outW, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, sx, sy, cropW, cropH, 0, 0, outW, outH);
  ctx.restore();

  applyProPixelPipeline(ctx, outW, outH, state.filterId, extraEv);
  if (state.mode === 'camera') applyDepthOfFieldToCanvas(c, getDofBlurPx());

  vision.compositeOntoCapture(ctx, outW, outH);

  els.shutterFlash.classList.remove('fire');
  void els.shutterFlash.offsetWidth;
  els.shutterFlash.classList.add('fire');

  const isPng = state.format === 'png';
  const mime = isPng ? 'image/png' : 'image/jpeg';
  const ext = isPng ? 'png' : 'jpg';
  const now = new Date();
  const modeTag = state.mode === 'camera' ? currentFilter().label : state.mode.toUpperCase();

  const activeGps = (state.geo.enabled && state.geo.coords)
    ? {
        ...state.geo.coords,
        heading: (typeof state.geo.coords.heading === 'number' && Number.isFinite(state.geo.coords.heading))
          ? state.geo.coords.heading
          : (vision.imu.active && typeof vision.imu.alpha === 'number' ? ((360 - vision.imu.alpha) % 360 + 360) % 360 : null)
      }
    : null;

  const rawDataUrl = isPng ? c.toDataURL(mime) : c.toDataURL(mime, 0.95);
  const dataUrl = embedMetadataInDataUrl(rawDataUrl, {
    date: now,
    camera: {
      apertureF: state.pro.apertureF,
      shutterSec: state.pro.shutterSec,
      iso: state.pro.iso,
      ev: state.pro.ev + extraEv,
      wbAuto: state.pro.wbAuto,
      width: outW,
      height: outH
    },
    gps: activeGps
  });

  const gpsText = activeGps ? formatGpsCoords(activeGps) : null;
  const exif = {
    aperture: formatAperture(state.pro.apertureF),
    shutter: state.pro.shutterAuto ? 'AUTO' : formatShutter(state.pro.shutterSec),
    iso: state.pro.isoAuto ? 'ISO AUTO' : `ISO ${Math.round(state.pro.iso)}`,
    wb: state.pro.wbAuto ? 'WB AUTO' : `${Math.round(state.pro.wbKelvin)}K`,
    ev: `${formatEV(state.pro.ev + extraEv)} EV`,
    zoom: `${state.pro.zoom.toFixed(1)}×`,
    format: state.format.toUpperCase(),
    gps: gpsText
  };

  state.photos.unshift({
    id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    dataUrl,
    mime,
    width: outW,
    height: outH,
    filter: modeTag + (labelSuffix ? ` · ${labelSuffix}` : ''),
    aspect: state.aspect.replace('/', ':'),
    exif,
    time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    filename: `lens-vision-${now.toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${ext}`
  });
  renderGallery();
}

async function executeCapture() {
  if (!state.aebEnabled || state.mode !== 'camera') { captureSingleFrame(0, ''); return; }
  for (const off of [-1.0, 0.0, 1.0]) {
    captureSingleFrame(off, off === 0 ? 'AEB 0EV' : `AEB ${off > 0 ? '+1' : '-1'}EV`);
    await new Promise(r => setTimeout(r, 140));
  }
}

function triggerShutter() {
  if (state.countdownHandle) { clearInterval(state.countdownHandle); state.countdownHandle = null; els.countdownOverlay.classList.add('hidden'); return; }
  if (state.timerSec === 0) { executeCapture(); return; }
  let rem = state.timerSec;
  els.countdownOverlay.textContent = String(rem);
  els.countdownOverlay.classList.remove('hidden');
  state.countdownHandle = setInterval(() => {
    rem -= 1;
    if (rem <= 0) { clearInterval(state.countdownHandle); state.countdownHandle = null; els.countdownOverlay.classList.add('hidden'); executeCapture(); }
    else els.countdownOverlay.textContent = String(rem);
  }, 1000);
}

// ===================== GALLERY & MODAL =====================
function renderGallery() {
  const n = state.photos.length;
  els.galleryCount.textContent = String(n);
  els.galleryMeta.textContent = n === 0 ? 'No photos captured yet' : `${n} photo${n === 1 ? '' : 's'} in this session`;
  els.btnClearAll.classList.toggle('hidden', n === 0);

  if (n > 0) {
    els.btnLastThumb.disabled = false;
    els.lastThumbImg.src = state.photos[0].dataUrl;
    els.lastThumbImg.classList.remove('hidden');
    els.lastThumbIcon.classList.add('hidden');
  } else {
    els.btnLastThumb.disabled = true;
    els.lastThumbImg.classList.add('hidden');
    els.lastThumbIcon.classList.remove('hidden');
  }

  els.galleryGrid.innerHTML = '';
  if (n === 0) { els.galleryGrid.appendChild(els.emptyBox); return; }

  state.photos.forEach(p => {
    const item = document.createElement('div');
    item.className = 'photo-item';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'img-trigger';
    btn.innerHTML = `<img src="${p.dataUrl}" alt="${p.filter} photo" />`;
    btn.addEventListener('click', () => openModal(p.id));
    const foot = document.createElement('div');
    foot.className = 'photo-foot';
    const gpsHint = p.exif.gps ? ' · GPS' : '';
    foot.innerHTML = `<div class="photo-meta"><strong>${p.filter}</strong><span>${p.exif.aperture} · ${p.exif.shutter} · ${p.exif.zoom}${gpsHint}</span></div>`;
    const dl = document.createElement('a');
    dl.href = p.dataUrl; dl.download = p.filename; dl.className = 'btn-link'; dl.textContent = 'Save';
    foot.appendChild(dl); item.appendChild(btn); item.appendChild(foot);
    els.galleryGrid.appendChild(item);
  });
}

function openModal(id) {
  const p = state.photos.find(x => x.id === id);
  if (!p) return;
  state.activeModalId = id;
  els.modalTitle.textContent = `${p.filter} · ${p.aspect}`;
  els.modalInfo.textContent = `${p.width}×${p.height} · ${p.exif.format} · ${p.time}`;
  els.modalImage.src = p.dataUrl;
  const gpsSpan = p.exif.gps ? `<span>GPS ${p.exif.gps}</span>` : `<span>GPS Off / None</span>`;
  els.modalExifBar.innerHTML = `<span>${p.exif.aperture}</span><span>${p.exif.shutter}</span><span>${p.exif.iso}</span><span>${p.exif.ev}</span><span>${p.exif.wb}</span><span>${p.exif.zoom}</span>${gpsSpan}`;
  els.btnModalDownload.href = p.dataUrl;
  els.btnModalDownload.download = p.filename;
  els.btnModalDownload.textContent = `Download ${p.exif.format}`;
  els.btnModalShare.classList.toggle('hidden', !(navigator.share && navigator.canShare));
  els.photoModal.classList.remove('hidden');
}

function closeModal() { state.activeModalId = null; els.photoModal.classList.add('hidden'); }

function handleFile(e) {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  startGeoWatch();
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      stopStream();
      state.fallbackBitmap = img;
      els.fallbackImg.src = reader.result;
      els.fallbackImg.classList.remove('hidden');
      els.stageOverlay.classList.add('hidden');
      els.btnShutter.disabled = false;
      setStatus('live', 'Photo loaded — adjust controls & tap shutter to save');
      startGeoWatch();
      startAnalysisLoop();
      if (state.mode !== 'camera') vision.startLoop();
      syncAll();
      requestAnimationFrame(layoutStageMedia);
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(f);
  e.target.value = '';
}

// ===================== EVENT BINDINGS =====================
els.stage.addEventListener('click', e => {
  if (state.mode !== 'camera' || (!state.stream && !state.fallbackBitmap)) return;
  const rect = els.stage.getBoundingClientRect();
  const x = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
  const y = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
  state.focusPoint = { x, y };
  els.focusReticle.style.left = `${(x * 100).toFixed(1)}%`;
  els.focusReticle.style.top = `${(y * 100).toFixed(1)}%`;
  els.focusReticle.classList.add('visible');
  clearTimeout(els.focusReticle._hideTimer);
  els.focusReticle._hideTimer = setTimeout(() => els.focusReticle.classList.remove('visible'), 1600);
  syncVisuals();
});

els.dialSlider.addEventListener('input', e => {
  const key = state.selectedControl;
  const val = parseFloat(e.target.value);
  if (key === 'shutter') {
    let stops = SHUTTER_STOPS;
    if (state.hw.exposureTime) {
      const minS = state.hw.exposureTime.min * 1e-4, maxS = state.hw.exposureTime.max * 1e-4;
      stops = SHUTTER_STOPS.filter(s => s >= minS * 0.9 && s <= maxS * 1.1);
      if (stops.length < 3) stops = [minS, (minS + maxS) / 2, maxS];
    }
    state.pro.shutterAuto = false; state.pro.shutterSec = stops[Math.round(val)] || stops[0]; applyHardwareConstraints('shutter');
  } else if (key === 'iso') { state.pro.isoAuto = false; state.pro.iso = val; applyHardwareConstraints('iso'); }
  else if (key === 'aperture') { state.pro.apertureF = APERTURE_STOPS[Math.round(val)] || 8.0; }
  else if (key === 'ev') { state.pro.ev = val; applyHardwareConstraints('ev'); }
  else if (key === 'wb') { state.pro.wbAuto = false; state.pro.wbKelvin = val; applyHardwareConstraints('wb'); }
  else if (key === 'focus') { state.pro.focusAuto = false; state.pro.focusDist = val; applyHardwareConstraints('focus'); }
  syncAll();
});

els.btnDialAuto.addEventListener('click', () => {
  const key = state.selectedControl;
  if (key === 'shutter') { state.pro.shutterAuto = true; applyHardwareConstraints('shutter'); }
  else if (key === 'iso') { state.pro.isoAuto = true; applyHardwareConstraints('iso'); }
  else if (key === 'ev') { state.pro.ev = 0; applyHardwareConstraints('ev'); }
  else if (key === 'wb') { state.pro.wbAuto = true; applyHardwareConstraints('wb'); }
  else if (key === 'focus') { state.pro.focusAuto = true; applyHardwareConstraints('focus'); }
  syncAll();
});

els.btnDialClose.addEventListener('click', () => { state.selectedControl = null; renderProStrip(); renderDialTray(); });

els.btnResetAuto.addEventListener('click', () => {
  state.pro.shutterAuto = true; state.pro.isoAuto = true; state.pro.apertureF = 8.0;
  state.pro.ev = 0.0; state.pro.wbAuto = true; state.pro.focusAuto = true;
  state.pro.zoom = state.hw.zoom ? state.hw.zoom.min : 1.0;
  state.focusPoint = { x: 0.5, y: 0.5 };
  applyHardwareConstraints('all');
  syncAll();
});

// Measure Mode bindings (3D World-Anchored, No Calibration Required)
els.btnMeasureXR.addEventListener('click', () => vision.launchWebXR('measure'));
els.btnMeasureAddCenter.addEventListener('click', () => {
  vision.enableMotionSensors();
  vision.addMeasurePointAtScreen(0.5, 0.5);
});
els.btnMeasureNewLine.addEventListener('click', () => vision.startNewMeasureChain());
els.btnMeasureUndo.addEventListener('click', () => vision.undoMeasurePoint());
els.btnMeasureClear.addEventListener('click', () => vision.clearMeasurePoints());

function setMeasureHeight(h) {
  vision.measure.cameraHeightM = h;
  els.measureHeightSlider.value = String(h);
  els.measureHeightReadout.textContent = `${h.toFixed(2)} m`;
  document.querySelectorAll('.height-btn').forEach(b => {
    b.classList.toggle('active', Math.abs(parseFloat(b.dataset.h) - h) < 0.04);
  });
  vision.updateSpatialOptions({});
  vision._emitMeasureTelemetry();
}

els.measureHeightSlider.addEventListener('input', e => setMeasureHeight(parseFloat(e.target.value)));
document.querySelectorAll('.height-btn').forEach(b => {
  b.addEventListener('click', () => setMeasureHeight(parseFloat(b.dataset.h)));
});

document.querySelectorAll('.unit-btn').forEach(b => b.addEventListener('click', () => {
  vision.measure.unit = b.dataset.unit;
  document.querySelectorAll('.unit-btn').forEach(x => x.classList.toggle('active', x === b));
  vision._emitMeasureTelemetry();
}));

els.btnMeasureLoop.addEventListener('click', () => {
  vision.measure.closeLoop = !vision.measure.closeLoop;
  els.btnMeasureLoop.classList.toggle('active', vision.measure.closeLoop);
  vision._rebuildMeasure3DMeshes();
  vision._emitMeasureTelemetry();
});
els.btnMeasureHand.addEventListener('click', () => {
  vision.handAssistInMeasure = !vision.handAssistInMeasure;
  els.btnMeasureHand.classList.toggle('active', vision.handAssistInMeasure);
  if (vision.handAssistInMeasure) vision.ensureHandLandmarker();
});

// Hands Mode bindings
els.btnHandTrails.addEventListener('click', () => {
  vision.showTrails = !vision.showTrails;
  els.btnHandTrails.textContent = `Trails: ${vision.showTrails ? 'On' : 'Off'}`;
  els.btnHandTrails.classList.toggle('active', vision.showTrails);
});
els.btnHandClearTrails.addEventListener('click', () => vision.clearTrails());
els.btnHandPeaceShutter.addEventListener('click', () => {
  vision.gestureShutter = !vision.gestureShutter;
  els.btnHandPeaceShutter.textContent = `✌️ Shutter: ${vision.gestureShutter ? 'On' : 'Off'}`;
  els.btnHandPeaceShutter.classList.toggle('active', vision.gestureShutter);
});

// Spatial 3D Mode bindings
els.btnSpatialXR.addEventListener('click', () => vision.launchWebXR('spatial'));
els.btnSpatialSpawn.addEventListener('click', () => {
  vision.enableMotionSensors();
  vision.spawnObjectAtScreen(0.5, 0.5);
});
els.btnSpatialRecenter.addEventListener('click', () => vision.recenterObjectsInFront());
els.btnSpatialDelete.addEventListener('click', () => vision.deleteSelectedObject());
els.btnSpatialClear.addEventListener('click', () => vision.clearAllObjects());

document.querySelectorAll('.shape-btn').forEach(b => b.addEventListener('click', () => {
  vision.spatial.shape = b.dataset.shape;
  document.querySelectorAll('.shape-btn').forEach(x => x.classList.toggle('active', x === b));
}));
document.querySelectorAll('.swatch').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.swatch').forEach(x => x.classList.toggle('active', x === b));
  vision.updateSpatialOptions({ color: b.dataset.color });
}));
els.btnSpatialWorldLock.addEventListener('click', async () => {
  vision.worldLock = !vision.worldLock;
  if (vision.worldLock) {
    await vision.enableMotionSensors();
    vision.resetWorldOrigin();
  }
  els.btnSpatialWorldLock.textContent = `World Lock: ${vision.worldLock ? 'On' : 'Off'}`;
  els.btnSpatialWorldLock.classList.toggle('active', vision.worldLock);
  syncVisuals();
});
els.btnSpatialHandGrab.addEventListener('click', () => {
  vision.handEnabledInSpatial = !vision.handEnabledInSpatial;
  els.btnSpatialHandGrab.textContent = `Hand Grab: ${vision.handEnabledInSpatial ? 'On' : 'Off'}`;
  els.btnSpatialHandGrab.classList.toggle('active', vision.handEnabledInSpatial);
  if (vision.handEnabledInSpatial) vision.ensureHandLandmarker();
});
els.btnSpatialWire.addEventListener('click', () => {
  const next = !vision.spatial.wireframe;
  els.btnSpatialWire.classList.toggle('active', next);
  vision.updateSpatialOptions({ wireframe: next });
});
els.btnSpatialSpin.addEventListener('click', () => {
  const next = !vision.spatial.autoSpin;
  els.btnSpatialSpin.classList.toggle('active', next);
  vision.updateSpatialOptions({ autoSpin: next });
});
els.spatialDepthSlider.addEventListener('input', e => {
  const d = parseFloat(e.target.value);
  els.spatialDepthReadout.textContent = `${d.toFixed(2)} m`;
  vision.updateSpatialOptions({ spawnDepth: d });
});
els.spatialScaleSlider.addEventListener('input', e => {
  const s = parseFloat(e.target.value);
  els.spatialScaleReadout.textContent = `${s.toFixed(2)}×`;
  vision.updateSpatialOptions({ scale: s });
});
els.btnExitXR.addEventListener('click', () => vision.endWebXR());

// Core Camera & Tools bindings
els.btnStart.addEventListener('click', () => startCamera(false));
els.btnStop.addEventListener('click', stopStream);
els.btnShutter.addEventListener('click', triggerShutter);
els.btnFlip.addEventListener('click', () => {
  state.facingMode = state.facingMode === 'environment' ? 'user' : 'environment';
  state.deviceId = '';
  startCamera(false);
});
els.cameraSelect.addEventListener('change', e => { state.deviceId = e.target.value; startCamera(true); });
els.btnOptions.addEventListener('click', () => {
  const hidden = els.optionsPanel.classList.toggle('hidden');
  els.btnOptions.setAttribute('aria-expanded', String(!hidden));
  els.btnOptions.classList.toggle('active', !hidden);
});
els.btnGalleryJump.addEventListener('click', () => els.gallerySection.scrollIntoView({ behavior: 'smooth' }));
els.btnLastThumb.addEventListener('click', () => { if (state.photos[0]) openModal(state.photos[0].id); });
els.btnTorch.addEventListener('click', async () => {
  if (vision.isNativeBridge) {
    state.torchOn = !state.torchOn;
    els.btnTorch.classList.toggle('active', state.torchOn);
    applyHardwareConstraints('torch');
    return;
  }
  if (!state.stream || !state.hw.torch) return;
  const track = state.stream.getVideoTracks()[0];
  try {
    state.torchOn = !state.torchOn;
    await track.applyConstraints({ advanced: [{ torch: state.torchOn }] });
    els.btnTorch.classList.toggle('active', state.torchOn);
  } catch (_) { state.torchOn = false; }
});
document.querySelectorAll('.aspect-btn').forEach(b => b.addEventListener('click', () => {
  state.aspect = b.dataset.aspect;
  document.querySelectorAll('.aspect-btn').forEach(x => x.classList.toggle('active', x === b));
  syncVisuals();
}));
document.querySelectorAll('.grid-btn').forEach(b => b.addEventListener('click', () => {
  state.gridMode = b.dataset.grid;
  document.querySelectorAll('.grid-btn').forEach(x => x.classList.toggle('active', x === b));
  syncVisuals();
}));
document.querySelectorAll('.fmt-btn').forEach(b => b.addEventListener('click', () => {
  state.format = b.dataset.fmt;
  document.querySelectorAll('.fmt-btn').forEach(x => x.classList.toggle('active', x === b));
  syncVisuals();
}));
document.querySelectorAll('.timer-btn').forEach(b => b.addEventListener('click', () => {
  state.timerSec = Number(b.dataset.timer);
  document.querySelectorAll('.timer-btn').forEach(x => x.classList.toggle('active', x === b));
}));
els.btnHistogram.addEventListener('click', () => { state.showHistogram = !state.showHistogram; els.btnHistogram.classList.toggle('active', state.showHistogram); syncVisuals(); });
els.btnZebras.addEventListener('click', () => { state.showZebras = !state.showZebras; els.btnZebras.classList.toggle('active', state.showZebras); syncVisuals(); });
els.btnPeaking.addEventListener('click', () => { state.showPeaking = !state.showPeaking; els.btnPeaking.classList.toggle('active', state.showPeaking); syncVisuals(); });
els.btnLevel.addEventListener('click', async () => {
  state.showLevel = !state.showLevel;
  els.btnLevel.classList.toggle('active', state.showLevel);
  if (state.showLevel && !state.orientationAttached) {
    await vision.enableMotionSensors();
    window.addEventListener('deviceorientation', e => {
      if (!state.showLevel || e.gamma === null) return;
      const angle = Math.max(-45, Math.min(45, e.gamma));
      els.horizonBar.style.transform = `rotate(${(-angle).toFixed(1)}deg)`;
      els.horizonBar.classList.toggle('is-level', Math.abs(angle) < 1.8);
    });
    state.orientationAttached = true;
  }
  syncVisuals();
});
els.btnAeb.addEventListener('click', () => {
  state.aebEnabled = !state.aebEnabled;
  els.btnAeb.textContent = state.aebEnabled ? 'AEB ±1' : 'AEB Off';
  els.btnAeb.classList.toggle('active', state.aebEnabled);
  syncVisuals();
});
els.btnGps.addEventListener('click', () => {
  state.geo.enabled = !state.geo.enabled;
  els.btnGps.textContent = state.geo.enabled ? 'GPS: On' : 'GPS: Off';
  els.btnGps.classList.toggle('active', state.geo.enabled);
  if (state.geo.enabled) {
    if (state.stream || state.fallbackBitmap || vision.isNativeBridge) {
      startGeoWatch();
    }
  } else {
    stopGeoWatch();
  }
  syncVisuals();
});
els.btnMirror.addEventListener('click', () => {
  state.mirror = !state.mirror;
  els.btnMirror.textContent = state.mirror ? 'Mirror: On' : 'Mirror: Off';
  els.btnMirror.classList.toggle('active', state.mirror);
  syncVisuals();
});
els.btnResetFocus.addEventListener('click', () => {
  state.focusPoint = { x: 0.5, y: 0.5 };
  els.focusReticle.style.left = '50%'; els.focusReticle.style.top = '50%';
  els.focusReticle.classList.add('visible');
  setTimeout(() => els.focusReticle.classList.remove('visible'), 1200);
  syncVisuals();
});
els.nativeInput.addEventListener('change', handleFile);
els.libraryInput.addEventListener('change', handleFile);
els.btnClearAll.addEventListener('click', () => { state.photos = []; renderGallery(); });
els.btnCloseModal.addEventListener('click', closeModal);
els.photoModal.addEventListener('click', e => { if (e.target === els.photoModal) closeModal(); });
els.btnModalDelete.addEventListener('click', () => { state.photos = state.photos.filter(p => p.id !== state.activeModalId); closeModal(); renderGallery(); });
els.btnModalShare.addEventListener('click', async () => {
  const p = state.photos.find(x => x.id === state.activeModalId);
  if (!p || !navigator.share) return;
  try {
    const blob = await (await fetch(p.dataUrl)).blob();
    const file = new File([blob], p.filename, { type: p.mime || 'image/jpeg' });
    if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Lens Pro Vision Photo' });
  } catch (_) {}
});

// Keep live <video>/<img> cover box and HUD overlays aligned whenever stream dimensions or stage size change
els.videoEl.addEventListener('loadedmetadata', () => {
  layoutStageMedia();
  if (state.stream) {
    const dims = els.videoEl.videoWidth && els.videoEl.videoHeight ? ` (${els.videoEl.videoWidth}×${els.videoEl.videoHeight})` : '';
    setStatus('live', `Live ${state.facingMode === 'user' ? 'front' : 'rear'} lens${dims}`);
  }
});
els.videoEl.addEventListener('resize', layoutStageMedia);
window.addEventListener('resize', layoutStageMedia);
window.addEventListener('orientationchange', () => setTimeout(layoutStageMedia, 80));
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => layoutStageMedia()).observe(els.stage);
}

window.addEventListener('pagehide', () => {
  stopGeoWatch();
  stopStream();
});

// Auto-bootstrap when running inside the native LensProLiDAR iOS app
if (vision.isNativeBridge) {
  state.hw.exposureTime = { min: 2, max: 2500, step: 1 };
  state.hw.iso = { min: 32, max: 3200, step: 10 };
  state.hw.exposureCompensation = { min: -3, max: 3, step: 0.1 };
  state.hw.focusDistance = { min: 0, max: 1, step: 0.01 };
  state.hw.zoom = { min: 1, max: 6, step: 0.1 };
  state.hw.torch = true;
  state.hw.exposureModes = ['continuous', 'manual'];
  state.hw.focusModes = ['continuous', 'manual'];
  els.stageOverlay.classList.add('hidden');
  els.btnShutter.disabled = false;
  els.btnTorch.classList.remove('hidden');
  setStatus('live', 'Native iPhone ARKit + Hardware LiDAR Active');
  startGeoWatch();
}

renderCapabilitiesInspector();
renderFilters();
updateSensorExplanationBanners();
syncAll();
renderGallery();
