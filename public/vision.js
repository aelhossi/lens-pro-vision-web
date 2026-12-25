// Lens Pro Vision Engine v2:
// - Quaternion IMU + Optical Visual Odometry 3D World Tracking (anchors objects & measurements in space!)
// - Zero-Calibration 3D Gravity-Plane & Surface Raycast Measurements + WebXR Hardware LiDAR/Depth API
// - MediaPipe 21-Landmark Hand Tracking + 3D World Hand Grab/Move/Scale
// - On-the-fly Apple ARKit + Hardware LiDAR .usdz Exporter for iOS Safari

const MEDIAPIPE_ESM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm';
const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const HAND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const THREE_ESM_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17]
];

const FINGER_COLORS = [
  '#f59e0b', '#f59e0b', '#f59e0b', '#f59e0b',
  '#22d3ee', '#22d3ee', '#22d3ee', '#22d3ee',
  '#34d399', '#34d399', '#34d399', '#34d399',
  '#60a5fa', '#60a5fa', '#60a5fa', '#60a5fa',
  '#fb7185', '#fb7185', '#fb7185', '#fb7185',
  '#cbd5e1', '#cbd5e1', '#cbd5e1'
];

// Fast CRC32 for 64-byte-aligned .usdz archive generation
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function packUsdaToUsdzBlob(usdaString) {
  const enc = new TextEncoder();
  const nameBytes = enc.encode('scene.usda'); // 10 bytes
  const dataBytes = enc.encode(usdaString);
  const crc = crc32(dataBytes);
  const N = dataBytes.length;

  // Local header (30) + filename (10) + extra field (24) = 64 bytes -> 64-byte aligned payload!
  const localSize = 64;
  const cdSize = 46 + nameBytes.length; // 56 bytes
  const eocdSize = 22;
  const total = localSize + N + cdSize + eocdSize;

  const buf = new ArrayBuffer(total);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // Local File Header
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true); // STORE (uncompressed)
  view.setUint16(10, 0, true);
  view.setUint16(12, 0, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, N, true);
  view.setUint32(22, N, true);
  view.setUint16(26, nameBytes.length, true); // 10
  view.setUint16(28, 24, true); // 24-byte extra field -> data starts at byte 64
  out.set(nameBytes, 30);
  // USDZ alignment extra field (0x1986, length 20)
  view.setUint16(40, 0x1986, true);
  view.setUint16(42, 20, true);

  // Uncompressed USDA payload at byte 64
  out.set(dataBytes, 64);

  // Central Directory Header
  const cdOff = 64 + N;
  view.setUint32(cdOff + 0, 0x02014b50, true);
  view.setUint16(cdOff + 4, 20, true);
  view.setUint16(cdOff + 6, 20, true);
  view.setUint16(cdOff + 8, 0, true);
  view.setUint16(cdOff + 10, 0, true);
  view.setUint16(cdOff + 12, 0, true);
  view.setUint16(cdOff + 14, 0, true);
  view.setUint32(cdOff + 16, crc, true);
  view.setUint32(cdOff + 20, N, true);
  view.setUint32(cdOff + 24, N, true);
  view.setUint16(cdOff + 28, nameBytes.length, true);
  view.setUint16(cdOff + 30, 0, true);
  view.setUint16(cdOff + 32, 0, true);
  view.setUint16(cdOff + 34, 0, true);
  view.setUint16(cdOff + 36, 0, true);
  view.setUint32(cdOff + 38, 0, true);
  view.setUint32(cdOff + 42, 0, true); // local header offset = 0
  out.set(nameBytes, cdOff + 46);

  // End of Central Directory
  const eocdOff = cdOff + cdSize;
  view.setUint32(eocdOff + 0, 0x06054b50, true);
  view.setUint16(eocdOff + 4, 0, true);
  view.setUint16(eocdOff + 6, 0, true);
  view.setUint16(eocdOff + 8, 1, true);
  view.setUint16(eocdOff + 10, 1, true);
  view.setUint32(eocdOff + 12, cdSize, true);
  view.setUint32(eocdOff + 16, cdOff, true);
  view.setUint16(eocdOff + 20, 0, true);

  return new Blob([buf], { type: 'model/vnd.usdz+zip' });
}

export class VisionEngine {
  constructor(opts) {
    this.stageEl = opts.stageEl;
    this.videoEl = opts.videoEl;
    this.visionCanvas = opts.visionCanvas;
    this.spatialCanvas = opts.spatialCanvas;
    this.xrOverlayEl = opts.xrOverlayEl;
    this.getMirror = opts.getMirror;
    this.getZoom = opts.getZoom || (() => 1.0);
    this.getDigitalZoom = opts.getDigitalZoom || (() => 1.0);
    this.getHardwareFocusDist = opts.getHardwareFocusDist || (() => null);
    this.getActiveSource = opts.getActiveSource;
    this.onTelemetry = opts.onTelemetry || (() => {});
    this.onGestureShutter = opts.onGestureShutter || (() => {});
    this.onStatus = opts.onStatus || (() => {});
    this.onUsdzUpdated = opts.onUsdzUpdated || (() => {});

    this.mode = 'camera'; // camera | measure | hands | spatial
    this.baseVFovDeg = 54; // ~68 deg horizontal 4:3 smartphone main wide lens

    // Platform & LiDAR capability detection
    const ua = navigator.userAgent || '';
    this.isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.isNativeBridge = Boolean(
      window.__NATIVE_LIDAR_BRIDGE__ ||
      (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lidarBridge)
    );
    this.nativeLiDAR = {
      active: false,
      hasLiDAR: false,
      trackingState: 'normal',
      centerDepthM: null,
      centerHit: null,
      cameraWorldMatrix: null,
      projectionMatrix: null,
      pendingRaycasts: new Map()
    };
    this.xrSupported = false;
    this.xrDepthSupported = false;
    this.xrSession = null;
    this.xrRefSpace = null;
    this.xrHitTestSource = null;
    this.xrDepthAvailable = false;
    this.xrLastDepthM = null;
    this.xrMode = 'spatial';
    this.xrMeasurePoints = [];
    this.xrMeasureMeshes = [];
    this.xrReticle = null;

    // 6DoF World Tracking State (IMU Quaternion + Optical Visual Odometry)
    this.worldLock = true; // ON by default so 3D objects & measurements stay anchored!
    this.imu = {
      permissionAsked: false,
      attached: false,
      active: false,
      alpha: 0,
      beta: 90,
      gamma: 0,
      baseAlpha: null,
      screenOrientRad: 0
    };
    this.optical = {
      canvas: document.createElement('canvas'),
      prevGray: null,
      prevQuat: null,
      camPos: { x: 0, y: 0, z: 0 },
      fallbackYaw: 0,
      fallbackPitch: 0
    };
    this.optical.canvas.width = 96;
    this.optical.canvas.height = 72;

    // MediaPipe Hand Tracking State
    this.handLandmarker = null;
    this.handLoading = false;
    this.handLoadError = null;
    this.handEnabledInSpatial = true;
    this.handAssistInMeasure = false;
    this.showTrails = true;
    this.gestureShutter = true;
    this.trails = [[], []];
    this.lastVideoTime = -1;
    this.lastFrameTs = 0;
    this.fps = 0;
    this.lastHands = [];
    this.peaceHoldStart = 0;
    this.peaceCooldownUntil = 0;
    this.lastMeasurePinch = false;

    // 3D World-Space Measurement State (Zero calibration needed!)
    this.measure = {
      unit: 'cm',            // cm | in | m
      cameraHeightM: 0.75,   // height above target surface (0.45m desk, 0.75m table, 1.35m floor)
      scaleMultiplier: 1.0,  // optional fine-tune factor (1.0 = automatic)
      closeLoop: false,
      chains: [[]],          // array of 3D Vector3 chains so user can measure multiple segments
      liveHitPos: null,      // live 3D Vector3 under center aiming reticle
      liveHitDistM: 0.85,
      liveHitNormal: null,
      meshesGroup: null,
      reticleGroup: null
    };

    // Three.js Spatial 3D State
    this.THREE = null;
    this.threeLoading = false;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.gridHelper = null;
    this.objects = [];      // [{ mesh, shadow }]
    this.selectedEntry = null;
    this.hoveredEntry = null;
    this.selectionRing = null;
    this.usdzUrl = null;
    this.spatial = {
      shape: 'cube',
      color: '#14b8a6',
      wireframe: false,
      autoSpin: false, // Default OFF so placed objects feel rock-solid anchored in the room!
      showGrid: true,
      spawnDepth: 1.2,
      scale: 1.0
    };

    // Hand Grab & Touch Drag State
    this.handGrab = {
      entry: null,
      basePalmSize: 0.14,
      baseDist: 1.2,
      twoHandBaseDist: null,
      twoHandBaseScale: 1
    };
    this.touchDrag = {
      active: false,
      moved: false,
      entry: null,
      pointerId: null,
      startX: 0,
      startY: 0,
      dragDist: 1.2
    };

    this.rafId = null;
    this._bindStagePointers();
    this._bindScreenOrientation();
    this._bindNativeLiDARBridge();
    this._detectWebXR();
  }

  _bindNativeLiDARBridge() {
    if (!this.isNativeBridge) return;
    document.documentElement.classList.add('native-lidar-active');

    window.__onNativeRaycastResult = (reqId, hit) => {
      const cb = this.nativeLiDAR.pendingRaycasts.get(reqId);
      if (cb) {
        this.nativeLiDAR.pendingRaycasts.delete(reqId);
        cb(hit);
      }
    };

    window.__onNativeLiDARFrame = (payload) => {
      if (!payload) return;
      const now = performance.now();
      if (this.lastFrameTs) {
        const dt = now - this.lastFrameTs;
        if (dt > 0) this.fps = Math.round(this.fps * 0.75 + (1000 / dt) * 0.25);
      }
      this.lastFrameTs = now;

      this.nativeLiDAR.active = true;
      this.nativeLiDAR.hasLiDAR = Boolean(payload.hasLiDAR);
      this.nativeLiDAR.trackingState = payload.trackingState || 'normal';
      if (typeof payload.centerDepthM === 'number') this.nativeLiDAR.centerDepthM = payload.centerDepthM;
      if (payload.centerHit) this.nativeLiDAR.centerHit = payload.centerHit;
      if (Array.isArray(payload.cameraWorldMatrix)) this.nativeLiDAR.cameraWorldMatrix = payload.cameraWorldMatrix;
      if (Array.isArray(payload.projectionMatrix)) this.nativeLiDAR.projectionMatrix = payload.projectionMatrix;

      // Ingest Apple Neural Engine 21-joint hand detections + true LiDAR hand distance!
      if (Array.isArray(payload.hands)) {
        const rect = this.stageEl.getBoundingClientRect();
        const winW = window.innerWidth || rect.width || 1;
        const winH = window.innerHeight || rect.height || 1;
        const hands = payload.hands.map((h, idx) => {
          const rawLm = h.landmarks;
          const stagePts = rawLm.map(p => ({
            x: rect.width > 0 ? (p.x * winW - rect.left) / rect.width : p.x,
            y: rect.height > 0 ? (p.y * winH - rect.top) / rect.height : p.y
          }));
          const info = this._classifyHand(rawLm, stagePts);
          info.handedness = h.handedness || `Hand ${idx + 1}`;
          if (typeof h.lidarDistCm === 'number') {
            info.estDistanceCm = h.lidarDistCm;
          }
          if (this.mode === 'hands' && this.showTrails) {
            const trail = this.trails[idx] || (this.trails[idx] = []);
            trail.push({ x: info.indexTip.x, y: info.indexTip.y, t: now });
            if (trail.length > 36) trail.shift();
          }
          return info;
        });
        for (let i = hands.length; i < 2; i++) {
          if (this.trails[i] && this.trails[i].length) this.trails[i].shift();
        }
        this.lastHands = hands;
        this._processHandActions(hands, now);
      }

      this.onTelemetry({
        nativeBridge: true,
        nativeLiDAR: this.nativeLiDAR.hasLiDAR,
        centerLiDARM: this.nativeLiDAR.centerDepthM
      });
    };
  }

  requestNativeRaycast(nx, ny) {
    return new Promise((resolve) => {
      if (!this.isNativeBridge || !(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lidarBridge)) {
        resolve(null);
        return;
      }
      const rect = this.stageEl.getBoundingClientRect();
      const winW = window.innerWidth || rect.width || 1;
      const winH = window.innerHeight || rect.height || 1;
      const fx = (rect.left + nx * rect.width) / winW;
      const fy = (rect.top + ny * rect.height) / winH;
      const reqId = `rc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const timer = setTimeout(() => {
        this.nativeLiDAR.pendingRaycasts.delete(reqId);
        resolve(null);
      }, 240);
      this.nativeLiDAR.pendingRaycasts.set(reqId, (hit) => {
        clearTimeout(timer);
        resolve(hit);
      });
      window.webkit.messageHandlers.lidarBridge.postMessage({ action: 'raycast', x: fx, y: fy, reqId });
    });
  }

  _bindScreenOrientation() {
    const updateOrient = () => {
      let angle = 0;
      if (screen.orientation && typeof screen.orientation.angle === 'number') {
        angle = screen.orientation.angle;
      } else if (typeof window.orientation === 'number') {
        angle = window.orientation;
      }
      this.imu.screenOrientRad = (angle * Math.PI) / 180;
    };
    updateOrient();
    window.addEventListener('orientationchange', updateOrient);
    if (screen.orientation && screen.orientation.addEventListener) {
      screen.orientation.addEventListener('change', updateOrient);
    }
  }

  async _detectWebXR() {
    if (navigator.xr && typeof navigator.xr.isSessionSupported === 'function') {
      try {
        this.xrSupported = await navigator.xr.isSessionSupported('immersive-ar');
      } catch (_) {
        this.xrSupported = false;
      }
    }
    this.onTelemetry({
      xrSupported: this.xrSupported,
      isIOS: this.isIOS,
      imuActive: this.imu.active,
      worldLock: this.worldLock
    });
  }

  // Must be called from a user tap gesture (e.g. Enable Live Camera or switching to Measure/Spatial)
  async enableMotionSensors() {
    if (this.imu.attached) return this.imu.active;
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') {
          this.onTelemetry({ imuActive: false, worldLock: this.worldLock });
          return false;
        }
      }
      window.addEventListener('deviceorientation', (e) => {
        if (e.alpha === null || e.beta === null || e.gamma === null) return;
        if (this.imu.baseAlpha === null) this.imu.baseAlpha = e.alpha;
        this.imu.alpha = e.alpha;
        this.imu.beta = e.beta;
        this.imu.gamma = e.gamma;
        if (!this.imu.active) {
          this.imu.active = true;
          this.onTelemetry({ imuActive: true, worldLock: this.worldLock });
        }
      });
      this.imu.attached = true;
    } catch (_) {
      // Optical visual odometry fallback still runs automatically
    }
    return this.imu.active;
  }

  resetWorldOrigin() {
    this.imu.baseAlpha = this.imu.active ? this.imu.alpha : null;
    this.optical.camPos = { x: 0, y: 0, z: 0 };
    this.optical.fallbackYaw = 0;
    this.optical.fallbackPitch = 0;
    this.optical.prevGray = null;
    this.optical.prevQuat = null;
    if (this.camera) {
      this.camera.position.set(0, 0, 0);
      this._applyCameraPoseFromSensors();
    }
  }

  recenterObjectsInFront() {
    if (!this.THREE || !this.camera || !this.objects.length) return;
    const count = this.objects.length;
    this.objects.forEach((entry, idx) => {
      const spreadX = count === 1 ? 0 : ((idx / (count - 1)) - 0.5) * 0.55;
      const nx = 0.5 + spreadX;
      const pos = this._rayAtDepth(nx, 0.5, this.spatial.spawnDepth);
      entry.mesh.position.copy(pos);
      this._syncObjectShadow(entry);
    });
    this._refreshUsdzLink();
    this._emitSpatialTelemetry();
  }

  setMode(newMode) {
    this.mode = newMode;
    const use3DStage = newMode === 'spatial' || newMode === 'measure';
    this.spatialCanvas.classList.toggle('hidden', !use3DStage);
    this.visionCanvas.classList.toggle('hidden', newMode === 'camera');

    if (use3DStage) {
      this.enableMotionSensors();
      this.ensureThreeScene().then(() => {
        this._syncSceneModeVisibility();
      });
    }
    if (newMode === 'hands' || (newMode === 'spatial' && this.handEnabledInSpatial) || (newMode === 'measure' && this.handAssistInMeasure)) {
      this.ensureHandLandmarker();
    }
    if (newMode !== 'camera') {
      this.startLoop();
    } else {
      this.stopLoop();
      this._clearVisionCanvas();
    }
    this._resizeCanvases();
  }

  _syncSceneModeVisibility() {
    const isSpatial = this.mode === 'spatial';
    const isMeasure = this.mode === 'measure';
    this.objects.forEach(e => {
      e.mesh.visible = isSpatial;
      if (e.shadow) e.shadow.visible = isSpatial;
    });
    if (this.selectionRing) this.selectionRing.visible = false;
    if (this.gridHelper) this.gridHelper.visible = isSpatial && this.spatial.showGrid;
    if (this.measure.meshesGroup) this.measure.meshesGroup.visible = isMeasure;
    if (this.measure.reticleGroup) this.measure.reticleGroup.visible = isMeasure;
  }

  startLoop() {
    if (this.rafId) return;
    const tick = (now) => {
      this.rafId = requestAnimationFrame(tick);
      if (this.xrSession) return;
      this._step(now);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _resizeCanvases() {
    const rect = this.stageEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.visionCanvas.width !== w || this.visionCanvas.height !== h) {
      this.visionCanvas.width = w;
      this.visionCanvas.height = h;
    }
    if (this.renderer && this.camera && !this.xrSession) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(rect.width, rect.height, false);
      if (!this.nativeLiDAR.active) {
        this.camera.aspect = rect.width / rect.height;
        this.camera.fov = this.baseVFovDeg / Math.max(1, this.getZoom());
        this.camera.updateProjectionMatrix();
      }
    }
  }

  _clearVisionCanvas() {
    const ctx = this.visionCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, this.visionCanvas.width, this.visionCanvas.height);
  }

  _getVisibleVideoCrop(vw, vh) {
    const rect = this.stageEl.getBoundingClientRect();
    const sw = rect.width || 640;
    const sh = rect.height || 480;
    const stageRatio = sw / sh;
    let cropW = vw;
    let cropH = vh;
    if (vw / vh > stageRatio) {
      cropW = vh * stageRatio;
    } else {
      cropH = vw / stageRatio;
    }
    const dz = Math.max(1, this.getDigitalZoom());
    cropW /= dz;
    cropH /= dz;
    return {
      sx: (vw - cropW) * 0.5,
      sy: (vh - cropH) * 0.5,
      sw: cropW,
      sh: cropH
    };
  }

  _videoNormToStageNorm(nx, ny) {
    const vw = this.videoEl.videoWidth || 1280;
    const vh = this.videoEl.videoHeight || 720;
    const rect = this.stageEl.getBoundingClientRect();
    const sw = rect.width || 640;
    const sh = rect.height || 480;

    const videoRatio = vw / vh;
    const stageRatio = sw / sh;
    const dz = Math.max(1, this.getDigitalZoom());

    let fracX = 1 / dz;
    let fracY = 1 / dz;
    if (videoRatio > stageRatio) {
      fracX = (stageRatio / videoRatio) / dz;
    } else {
      fracY = (videoRatio / stageRatio) / dz;
    }

    let sx = (nx - 0.5) / fracX + 0.5;
    const sy = (ny - 0.5) / fracY + 0.5;

    if (this.getMirror()) sx = 1 - sx;
    return { x: sx, y: sy };
  }

  // ===================== 6DoF WORLD POSE (ARKIT LIDAR / IMU QUATERNION + OPTICAL ODOMETRY) =====================
  _applyCameraPoseFromSensors() {
    if (!this.THREE || !this.camera) return;
    const T = this.THREE;

    // Hardware ARKit + LiDAR 6DoF Pose (exact millimeter-accurate world matrix & projection matrix!)
    if (this.nativeLiDAR.active && this.nativeLiDAR.cameraWorldMatrix && this.nativeLiDAR.projectionMatrix) {
      this.camera.matrixAutoUpdate = false;
      this.camera.matrixWorld.fromArray(this.nativeLiDAR.cameraWorldMatrix);
      this.camera.matrixWorld.decompose(this.camera.position, this.camera.quaternion, this.camera.scale);
      this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();
      this.camera.projectionMatrix.fromArray(this.nativeLiDAR.projectionMatrix);
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
      return;
    }

    this.camera.matrixAutoUpdate = true;

    // Sync FOV with active zoom bar in real time
    const targetFov = this.baseVFovDeg / Math.max(1, this.getZoom());
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    if (!this.worldLock) {
      this.camera.quaternion.identity();
      this.camera.position.set(0, 0, 0);
      return;
    }

    if (this.imu.active) {
      // Exact W3C DeviceOrientation -> Three.js Y-up Camera Quaternion (Zero Gimbal Lock!)
      const alphaRad = (((this.imu.alpha - (this.imu.baseAlpha || 0)) * Math.PI) / 180) * (this.getMirror() ? -1 : 1);
      const betaRad = (this.imu.beta * Math.PI) / 180;
      const gammaRad = ((this.imu.gamma * Math.PI) / 180) * (this.getMirror() ? -1 : 1);

      const zee = new T.Vector3(0, 0, 1);
      const euler = new T.Euler(betaRad, alphaRad, -gammaRad, 'YXZ');
      const q0 = new T.Quaternion();
      const q1 = new T.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -90 deg around X

      this.camera.quaternion.setFromEuler(euler);
      this.camera.quaternion.multiply(q1);
      q0.setFromAxisAngle(zee, -this.imu.screenOrientRad);
      this.camera.quaternion.multiply(q0);
    } else {
      // Pure optical visual tracking fallback when IMU is unavailable (e.g. desktop or denied motion permission)
      const euler = new T.Euler(this.optical.fallbackPitch, this.optical.fallbackYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(euler);
    }

    this.camera.position.set(
      this.optical.camPos.x,
      this.optical.camPos.y,
      this.optical.camPos.z
    );
    this.camera.updateMatrixWorld(true);
  }

  // Lightweight 96x72 multi-patch optical tracker (masks out detected hands so hand gestures never shift the room!)
  _updateOpticalOdometry() {
    if (this.nativeLiDAR.active) return; // Native ARKit LiDAR provides true hardware 6DoF SLAM!
    if (!this.worldLock || !this.THREE || !this.camera) return;
    if (!this.videoEl || this.videoEl.readyState < 2 || this.videoEl.paused) return;
    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    if (!vw || !vh) return;

    const T = this.THREE;
    const ow = 96, oh = 72;
    const crop = this._getVisibleVideoCrop(vw, vh);
    const oCtx = this.optical.canvas.getContext('2d', { willReadFrequently: true });
    oCtx.drawImage(this.videoEl, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, ow, oh);
    const rgba = oCtx.getImageData(0, 0, ow, oh).data;
    const gray = new Uint8Array(ow * oh);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      gray[p] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    }

    const prev = this.optical.prevGray;
    const prevQ = this.optical.prevQuat;
    this.optical.prevGray = gray;

    const curQ = this.camera.quaternion.clone();
    if (!prev || !prevQ) {
      this.optical.prevQuat = curQ;
      return;
    }

    // Track a 3x3 grid of 8x8 patches, skipping low-contrast areas & hand regions
    const gridPts = [
      [24, 18], [48, 18], [72, 18],
      [24, 36], [48, 36], [72, 36],
      [24, 54], [48, 54], [72, 54]
    ];
    const searchR = 7;
    const dxList = [];
    const dyList = [];

    for (const [cx, cy] of gridPts) {
      const nx = this.getMirror() ? 1 - cx / ow : cx / ow;
      const ny = cy / oh;
      // Mask out any patch close to a detected hand so waving hands never moves the room!
      const nearHand = this.lastHands.some(h =>
        h.stagePts.some(pt => Math.abs(pt.x - nx) < 0.18 && Math.abs(pt.y - ny) < 0.18)
      );
      if (nearHand) continue;

      // Require minimum edge texture inside the 8x8 patch
      let minV = 255, maxV = 0;
      for (let py = -4; py < 4; py++) {
        for (let px = -4; px < 4; px++) {
          const v = prev[(cy + py) * ow + (cx + px)];
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
      if (maxV - minV < 18) continue;

      let bestSad = Infinity, bestDx = 0, bestDy = 0;
      for (let dy = -searchR; dy <= searchR; dy++) {
        for (let dx = -searchR; dx <= searchR; dx++) {
          let sad = 0;
          for (let py = -4; py < 4; py += 2) {
            const rPrev = (cy + py) * ow + cx;
            const rCur = (cy + py + dy) * ow + (cx + dx);
            for (let px = -4; px < 4; px += 2) {
              sad += Math.abs(prev[rPrev + px] - gray[rCur + px]);
            }
          }
          if (sad < bestSad) {
            bestSad = sad;
            bestDx = dx;
            bestDy = dy;
          }
        }
      }
      if (bestSad < 16 * 26) {
        dxList.push(bestDx);
        dyList.push(bestDy);
      }
    }

    if (dxList.length >= 3) {
      dxList.sort((a, b) => a - b);
      dyList.sort((a, b) => a - b);
      const medDx = dxList[dxList.length >> 1] * (this.getMirror() ? -1 : 1);
      const medDy = dyList[dyList.length >> 1];

      const vFovRad = (this.camera.fov * Math.PI) / 180;
      const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * this.camera.aspect);
      const imgRadX = (medDx / ow) * hFovRad;
      const imgRadY = (medDy / oh) * vFovRad;

      if (!this.imu.active) {
        // Pure visual pan/tilt when gyroscope is unavailable
        this.optical.fallbackYaw += imgRadX * 0.85;
        this.optical.fallbackPitch = Math.max(-1.3, Math.min(1.3, this.optical.fallbackPitch + imgRadY * 0.85));
      } else {
        // Subtract IMU rotational pixel prediction -> residual is physical camera translation!
        const deltaQ = prevQ.clone().invert().multiply(curQ);
        const deltaEuler = new T.Euler().setFromQuaternion(deltaQ, 'YXZ');
        // Camera rotating left (+yaw) makes scene pixels move right (+medDx)
        const expectedRadX = deltaEuler.y;
        const expectedRadY = deltaEuler.x;

        const resX = imgRadX - expectedRadX;
        const resY = imgRadY - expectedRadY;

        if (Math.abs(resX) < 0.09 && Math.abs(resY) < 0.09) {
          const refDepth = this.mode === 'measure' ? this.measure.liveHitDistM : this.spatial.spawnDepth;
          // Scene shifting right (+resX) means camera translated left (-localX)
          const rightVec = new T.Vector3(1, 0, 0).applyQuaternion(curQ);
          const upVec = new T.Vector3(0, 1, 0).applyQuaternion(curQ);
          const tx = -resX * refDepth * 0.55;
          const ty = resY * refDepth * 0.55;

          this.optical.camPos.x = Math.max(-3, Math.min(3, this.optical.camPos.x + rightVec.x * tx + upVec.x * ty));
          this.optical.camPos.y = Math.max(-1.5, Math.min(1.5, this.optical.camPos.y + rightVec.y * tx + upVec.y * ty));
          this.optical.camPos.z = Math.max(-3, Math.min(3, this.optical.camPos.z + rightVec.z * tx + upVec.z * ty));
        }
      }
    }

    this.optical.prevQuat = this.camera.quaternion.clone();
  }

  // ===================== 3D SURFACE RAYCASTING (ZERO-CALIBRATION METRIC DEPTH) =====================
  _rayAtDepth(nx, ny, depthM) {
    const T = this.THREE;
    const ndc = new T.Vector2(nx * 2 - 1, -(ny * 2 - 1));
    const ray = new T.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const out = new T.Vector3();
    ray.ray.at(depthM, out);
    return out;
  }

  // Intersects screen ray (nx, ny) with the real-world gravity horizontal plane Y = -cameraHeightM
  // (or vertical wall plane when aiming horizontally/upward), returning { pos, distM, normal }
  _raycastPhysicalSurface(nx, ny) {
    const T = this.THREE;
    // Hardware iPhone LiDAR raycast hit at screen center (streamed at 30 Hz from ARSession)
    if (this.nativeLiDAR.active && this.nativeLiDAR.centerHit && Math.hypot(nx - 0.5, ny - 0.5) < 0.06) {
      const h = this.nativeLiDAR.centerHit;
      return {
        pos: new T.Vector3(h.x, h.y, h.z),
        distM: h.distM,
        normal: new T.Vector3(0, 1, 0),
        surfaceType: 'Hardware LiDAR'
      };
    }

    const ndc = new T.Vector2(nx * 2 - 1, -(ny * 2 - 1));
    const raycaster = new T.Raycaster();
    raycaster.setFromCamera(ndc, this.camera);
    const origin = raycaster.ray.origin;
    const dir = raycaster.ray.direction;

    if (this.nativeLiDAR.active && typeof this.nativeLiDAR.centerDepthM === 'number' && this.nativeLiDAR.centerDepthM > 0.08) {
      const d = this.nativeLiDAR.centerDepthM;
      return {
        pos: origin.clone().addScaledVector(dir, d),
        distM: d,
        normal: new T.Vector3(0, 1, 0),
        surfaceType: 'Hardware LiDAR'
      };
    }

    const hwFocus = this.getHardwareFocusDist();
    const H = this.measure.cameraHeightM * this.measure.scaleMultiplier;
    const planeY = -H;

    // Downward ray hits the horizontal floor / table / desk plane!
    if (dir.y < -0.13) {
      const t = (planeY - origin.y) / dir.y;
      if (t > 0.12 && t < 12.0) {
        const pos = origin.clone().addScaledVector(dir, t);
        return { pos, distM: t, normal: new T.Vector3(0, 1, 0), surfaceType: 'Horizontal Plane' };
      }
    }

    // Aiming horizontally or upward (e.g. measuring height on a wall or object in front):
    // If there's an active chain anchor, intersect the vertical plane passing through the previous anchor!
    const chain = this._activeMeasureChain();
    if (chain.length > 0) {
      const anchor = chain[chain.length - 1];
      const wallNormal = new T.Vector3(dir.x, 0, dir.z).normalize().negate();
      if (wallNormal.lengthSq() > 0.1) {
        const denom = dir.dot(wallNormal);
        if (Math.abs(denom) > 0.08) {
          const t = anchor.clone().sub(origin).dot(wallNormal) / denom;
          if (t > 0.12 && t < 12.0) {
            return {
              pos: origin.clone().addScaledVector(dir, t),
              distM: t,
              normal: wallNormal,
              surfaceType: 'Vertical Plane'
            };
          }
        }
      }
    }

    // Fallback: hardware lens focus distance if available, else cameraHeightM
    const fallbackDist = (hwFocus && hwFocus > 0.12 && hwFocus < 8) ? hwFocus : Math.max(0.35, H * 1.15);
    return {
      pos: origin.clone().addScaledVector(dir, fallbackDist),
      distM: fallbackDist,
      normal: dir.clone().negate(),
      surfaceType: hwFocus ? 'Lens Focus Plane' : 'Front Plane'
    };
  }

  // ===================== 3D WORLD-ANCHORED MEASUREMENT ENGINE =====================
  _activeMeasureChain() {
    if (!this.measure.chains.length) this.measure.chains.push([]);
    return this.measure.chains[this.measure.chains.length - 1];
  }

  _formatDistanceM(meters) {
    const cm = meters * 100;
    if (this.measure.unit === 'in') return `${(cm / 2.54).toFixed(1)} in`;
    if (this.measure.unit === 'm') return `${meters.toFixed(2)} m`;
    return `${cm.toFixed(1)} cm`;
  }

  _formatAreaM2(m2) {
    if (this.measure.unit === 'in') return `${(m2 * 1550.0031).toFixed(0)} in²`;
    if (this.measure.unit === 'm') return `${m2.toFixed(2)} m²`;
    return `${(m2 * 10000).toFixed(0)} cm²`;
  }

  async addMeasurePointAtScreen(nx = 0.5, ny = 0.5) {
    if (!this.THREE || !this.camera) return;
    if (this.nativeLiDAR.active && Math.hypot(nx - 0.5, ny - 0.5) >= 0.05) {
      const nativeHit = await this.requestNativeRaycast(nx, ny);
      if (nativeHit && typeof nativeHit.x === 'number') {
        const chain = this._activeMeasureChain();
        chain.push(new this.THREE.Vector3(nativeHit.x, nativeHit.y, nativeHit.z));
        this._rebuildMeasure3DMeshes();
        this._emitMeasureTelemetry();
        return;
      }
    }
    const hit = this._raycastPhysicalSurface(nx, ny);
    const chain = this._activeMeasureChain();
    chain.push(hit.pos.clone());
    this._rebuildMeasure3DMeshes();
    this._emitMeasureTelemetry();
  }

  startNewMeasureChain() {
    const cur = this._activeMeasureChain();
    if (cur.length > 0) {
      this.measure.chains.push([]);
      this._rebuildMeasure3DMeshes();
      this._emitMeasureTelemetry();
    }
  }

  undoMeasurePoint() {
    const cur = this._activeMeasureChain();
    if (cur.length > 0) {
      cur.pop();
    } else if (this.measure.chains.length > 1) {
      this.measure.chains.pop();
      this._activeMeasureChain().pop();
    }
    this._rebuildMeasure3DMeshes();
    this._emitMeasureTelemetry();
  }

  clearMeasurePoints() {
    this.measure.chains = [[]];
    this._rebuildMeasure3DMeshes();
    this._emitMeasureTelemetry();
  }

  _rebuildMeasure3DMeshes() {
    if (!this.THREE || !this.measure.meshesGroup) return;
    const T = this.THREE;
    const grp = this.measure.meshesGroup;
    while (grp.children.length) {
      const ch = grp.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }

    const pinGeo = new T.SphereGeometry(0.014, 16, 16);
    const pinMat = new T.MeshBasicMaterial({ color: 0x22d3ee });
    const lineMat = new T.LineBasicMaterial({ color: 0x22d3ee, linewidth: 2 });

    this.measure.chains.forEach(chain => {
      chain.forEach(pt => {
        const pin = new T.Mesh(pinGeo, pinMat);
        pin.position.copy(pt);
        grp.add(pin);
      });
      if (chain.length >= 2) {
        const pts = this.measure.closeLoop && chain.length >= 3 ? [...chain, chain[0]] : chain;
        const lGeo = new T.BufferGeometry().setFromPoints(pts);
        grp.add(new T.Line(lGeo, lineMat));
      }
    });
  }

  _computeMeasureStats() {
    let totalM = 0;
    let lastSegM = 0;
    let areaM2 = 0;
    const segments3D = [];

    this.measure.chains.forEach(chain => {
      for (let i = 1; i < chain.length; i++) {
        const d = chain[i].distanceTo(chain[i - 1]);
        totalM += d;
        lastSegM = d;
        segments3D.push({ a: chain[i - 1], b: chain[i], m: d, live: false });
      }
      if (this.measure.closeLoop && chain.length >= 3) {
        const closeD = chain[0].distanceTo(chain[chain.length - 1]);
        totalM += closeD;
        segments3D.push({ a: chain[chain.length - 1], b: chain[0], m: closeD, live: false });

        // 3D polygon area via cross-product fan from chain[0]
        if (this.THREE) {
          const accum = new this.THREE.Vector3();
          const v1 = new this.THREE.Vector3();
          const v2 = new this.THREE.Vector3();
          const cross = new this.THREE.Vector3();
          for (let i = 1; i < chain.length - 1; i++) {
            v1.subVectors(chain[i], chain[0]);
            v2.subVectors(chain[i + 1], chain[0]);
            cross.crossVectors(v1, v2);
            accum.add(cross);
          }
          areaM2 += accum.length() * 0.5;
        }
      }
    });

    // Live rubber-band preview from last placed point to center 3D reticle!
    const curChain = this._activeMeasureChain();
    let livePreviewM = 0;
    if (curChain.length >= 1 && this.measure.liveHitPos && (!this.measure.closeLoop || curChain.length < 3)) {
      const lastAnchor = curChain[curChain.length - 1];
      livePreviewM = lastAnchor.distanceTo(this.measure.liveHitPos);
      segments3D.push({ a: lastAnchor, b: this.measure.liveHitPos, m: livePreviewM, live: true });
    }

    return { totalM, lastSegM, livePreviewM, areaM2, segments3D };
  }

  _emitMeasureTelemetry() {
    const stats = this._computeMeasureStats();
    const shownSeg = stats.livePreviewM > 0.005 ? stats.livePreviewM : stats.lastSegM;
    this.onTelemetry({
      measureLast: shownSeg > 0 ? this._formatDistanceM(shownSeg) : '—',
      measureTotal: stats.totalM > 0 ? this._formatDistanceM(stats.totalM) : (shownSeg > 0 ? this._formatDistanceM(shownSeg) : '—'),
      measureArea: stats.areaM2 > 0 ? this._formatAreaM2(stats.areaM2) : `${this.measure.liveHitDistM.toFixed(2)} m depth`
    });
  }

  _projectToCanvas(worldVec3, w, h) {
    const v = worldVec3.clone().project(this.camera);
    if (v.z > 1) return null; // Behind camera!
    return {
      x: (v.x + 1) * 0.5 * w,
      y: (1 - v.y) * 0.5 * h
    };
  }

  _drawMeasure2DOverlay(ctx, w, h) {
    if (!this.THREE || !this.camera) return;

    // Update live 3D center surface hit & orient the 3D surface reticle ring
    const hit = this._raycastPhysicalSurface(0.5, 0.5);
    this.measure.liveHitPos = hit.pos;
    this.measure.liveHitDistM = hit.distM;
    this.measure.liveHitNormal = hit.normal;

    if (this.measure.reticleGroup) {
      this.measure.reticleGroup.visible = true;
      this.measure.reticleGroup.position.copy(hit.pos);
      const q = new this.THREE.Quaternion().setFromUnitVectors(new this.THREE.Vector3(0, 0, 1), hit.normal);
      this.measure.reticleGroup.quaternion.copy(q);
      const s = Math.max(0.5, Math.min(2.5, hit.distM * 0.85));
      this.measure.reticleGroup.scale.setScalar(s);
    }

    const stats = this._computeMeasureStats();
    this._emitMeasureTelemetry();

    ctx.save();
    // Center precision aiming dot
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#0891b2';
    ctx.stroke();

    // Draw projected 3D segments & floating metric labels
    stats.segments3D.forEach(seg => {
      const p1 = this._projectToCanvas(seg.a, w, h);
      const p2 = this._projectToCanvas(seg.b, w, h);
      if (!p1 || !p2) return;

      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.strokeStyle = seg.live ? 'rgba(251, 191, 36, 0.95)' : '#22d3ee';
      ctx.lineWidth = seg.live ? 2.5 : 3.2;
      if (seg.live) ctx.setLineDash([7, 6]);
      else ctx.setLineDash([]);
      ctx.stroke();
      ctx.setLineDash([]);

      const mx = (p1.x + p2.x) * 0.5;
      const my = (p1.y + p2.y) * 0.5;
      const label = this._formatDistanceM(seg.m);
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(label).width + 14;
      ctx.fillStyle = seg.live ? 'rgba(146, 64, 14, 0.9)' : 'rgba(10, 12, 18, 0.88)';
      this._roundRect(ctx, mx - tw / 2, my - 13, tw, 24, 7);
      ctx.fill();
      ctx.strokeStyle = seg.live ? '#fbbf24' : '#22d3ee';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, mx - tw / 2 + 7, my + 3.5);
    });

    // Draw projected 3D anchor pin badges
    let pinIdx = 1;
    this.measure.chains.forEach(chain => {
      chain.forEach(pt => {
        const p = this._projectToCanvas(pt, w, h);
        if (p) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#0891b2';
          ctx.stroke();
          ctx.font = '700 10px sans-serif';
          ctx.fillStyle = '#0f172a';
          ctx.fillText(String(pinIdx), p.x - 3, p.y + 3.5);
        }
        pinIdx++;
      });
    });

    ctx.restore();
  }

  // ===================== MEDIAPIPE / NEURAL ENGINE HAND TRACKING =====================
  async ensureHandLandmarker() {
    if (this.isNativeBridge) return null; // Native Apple Neural Engine streams 21 landmarks + LiDAR depth!
    if (this.handLandmarker || this.handLoading) return this.handLandmarker;
    this.handLoading = true;
    this.handLoadError = null;
    this.onStatus('Loading Hand AI model (~8 MB)...');

    try {
      const mp = await import(MEDIAPIPE_ESM_URL);
      const FilesetResolver = mp.FilesetResolver || (mp.default && mp.default.FilesetResolver);
      const HandLandmarker = mp.HandLandmarker || (mp.default && mp.default.HandLandmarker);
      if (!FilesetResolver || !HandLandmarker) throw new Error('MediaPipe module unavailable');

      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      try {
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        });
      } catch (_) {
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        });
      }
      this.onStatus('Hand AI ready — show your hand to the camera');
    } catch (err) {
      this.handLoadError = err && err.message ? err.message : 'Failed to load Hand AI';
      this.onStatus(`Hand tracking error: ${this.handLoadError}`);
    } finally {
      this.handLoading = false;
    }
    return this.handLandmarker;
  }

  _classifyHand(lm, stagePts) {
    const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const palmWidth = Math.max(0.03, dist2(lm[5], lm[17]));
    const palmHeight = Math.max(0.03, dist2(lm[0], lm[9]));
    const palmScale = (palmWidth + palmHeight) * 0.5;

    const pinchDist = dist2(lm[4], lm[8]);
    const pinchRatio = pinchDist / palmScale;
    const pinchStrength = Math.max(0, Math.min(1, 1 - (pinchRatio - 0.18) / 0.55));
    const isPinching = pinchRatio < 0.36;

    const wrist = lm[0];
    const extended = (tipIdx, pipIdx) => dist2(lm[tipIdx], wrist) > dist2(lm[pipIdx], wrist) * 1.12;
    const indexUp = extended(8, 6);
    const middleUp = extended(12, 10);
    const ringUp = extended(16, 14);
    const pinkyUp = extended(20, 18);
    const thumbUp = dist2(lm[4], lm[17]) > dist2(lm[3], lm[17]) * 1.08;

    let gesture = 'OPEN PALM';
    if (isPinching) gesture = 'PINCH';
    else if (indexUp && middleUp && !ringUp && !pinkyUp) gesture = 'PEACE ✌️';
    else if (indexUp && !middleUp && !ringUp && !pinkyUp) gesture = 'POINT';
    else if (!indexUp && !middleUp && !ringUp && !pinkyUp && thumbUp) gesture = 'THUMBS UP';
    else if (!indexUp && !middleUp && !ringUp && !pinkyUp) gesture = 'FIST';

    const effFovRad = ((66 / Math.max(1, this.getZoom())) * Math.PI) / 180;
    const estDistanceCm = Math.max(15, Math.min(280, Math.round(8.5 / (2 * Math.tan(effFovRad / 2) * palmWidth))));

    const pinchPoint = {
      x: (stagePts[4].x + stagePts[8].x) * 0.5,
      y: (stagePts[4].y + stagePts[8].y) * 0.5
    };
    const wristRoll = Math.atan2(stagePts[17].y - stagePts[5].y, stagePts[17].x - stagePts[5].x);

    return {
      gesture,
      isPinching,
      pinchStrength,
      pinchPoint,
      indexTip: stagePts[8],
      palmScale,
      estDistanceCm,
      wristRoll,
      stagePts
    };
  }

  _processHandActions(hands, now) {
    if (this.mode === 'hands' && this.gestureShutter && hands.some(h => h.gesture === 'PEACE ✌️')) {
      if (now > this.peaceCooldownUntil) {
        if (!this.peaceHoldStart) this.peaceHoldStart = now;
        else if (now - this.peaceHoldStart > 900) {
          this.peaceHoldStart = 0;
          this.peaceCooldownUntil = now + 2600;
          this.onGestureShutter();
        }
      }
    } else {
      this.peaceHoldStart = 0;
    }

    if (this.mode === 'measure' && this.handAssistInMeasure && hands.length > 0) {
      const pinching = hands[0].isPinching;
      if (pinching && !this.lastMeasurePinch) {
        this.addMeasurePointAtScreen(hands[0].pinchPoint.x, hands[0].pinchPoint.y);
      }
      this.lastMeasurePinch = pinching;
    } else {
      this.lastMeasurePinch = false;
    }

    if (this.mode === 'spatial' && this.handEnabledInSpatial) {
      this._updateHandSpatialInteraction(hands);
    }

    if (hands.length > 0) {
      const h0 = hands[0];
      this.onTelemetry({
        handsCount: hands.length,
        gesture: h0.gesture,
        pinchPct: Math.round(h0.pinchStrength * 100),
        handDistCm: h0.estDistanceCm,
        fps: this.fps
      });
    } else {
      this.onTelemetry({
        handsCount: 0,
        gesture: 'None',
        pinchPct: 0,
        handDistCm: null,
        fps: this.fps
      });
    }
  }

  _runHandDetection(now) {
    if (this.isNativeBridge) return; // Handled directly by 30Hz native Neural Engine stream
    const needHands =
      this.mode === 'hands' ||
      (this.mode === 'spatial' && this.handEnabledInSpatial) ||
      (this.mode === 'measure' && this.handAssistInMeasure);

    if (!needHands || !this.handLandmarker) {
      this.lastHands = [];
      return;
    }
    if (!this.videoEl || this.videoEl.readyState < 2 || this.videoEl.paused) return;
    if (this.videoEl.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.videoEl.currentTime;

    if (this.lastFrameTs) {
      const dt = now - this.lastFrameTs;
      if (dt > 0) this.fps = Math.round(this.fps * 0.75 + (1000 / dt) * 0.25);
    }
    this.lastFrameTs = now;

    try {
      const res = this.handLandmarker.detectForVideo(this.videoEl, now);
      const hands = [];
      if (res && res.landmarks && res.landmarks.length) {
        res.landmarks.forEach((lm, idx) => {
          const stagePts = lm.map(p => this._videoNormToStageNorm(p.x, p.y));
          const info = this._classifyHand(lm, stagePts);
          info.handedness = res.handednesses && res.handednesses[idx] && res.handednesses[idx][0]
            ? res.handednesses[idx][0].categoryName
            : `Hand ${idx + 1}`;
          hands.push(info);

          if (this.mode === 'hands' && this.showTrails) {
            const trail = this.trails[idx] || (this.trails[idx] = []);
            trail.push({ x: info.indexTip.x, y: info.indexTip.y, t: now });
            if (trail.length > 36) trail.shift();
          }
        });
      }
      for (let i = hands.length; i < 2; i++) {
        if (this.trails[i] && this.trails[i].length) this.trails[i].shift();
      }
      this.lastHands = hands;
      this._processHandActions(hands, now);
    } catch (_) {}
  }

  _drawHandsOverlay(ctx, w, h, now) {
    if (this.mode === 'hands' && this.showTrails) {
      this.trails.forEach((trail, idx) => {
        if (trail.length < 2) return;
        const hue = idx === 0 ? 186 : 38;
        for (let i = 1; i < trail.length; i++) {
          const p0 = trail[i - 1], p1 = trail[i];
          ctx.beginPath();
          ctx.moveTo(p0.x * w, p0.y * h);
          ctx.lineTo(p1.x * w, p1.y * h);
          ctx.strokeStyle = `hsla(${hue}, 95%, 60%, ${((i / trail.length) * 0.85).toFixed(2)})`;
          ctx.lineWidth = (i / trail.length) * 8 + 1.5;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      });
    }

    this.lastHands.forEach((hand) => {
      const pts = hand.stagePts;
      ctx.save();
      ctx.lineCap = 'round';
      HAND_CONNECTIONS.forEach(([a, b], idx) => {
        const pa = pts[a], pb = pts[b];
        const color = FINGER_COLORS[idx] || '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
        ctx.strokeStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.lineWidth = this.mode === 'hands' ? 4 : 2.8;
        ctx.stroke();
      });

      pts.forEach((p, idx) => {
        const isTip = idx === 4 || idx === 8 || idx === 12 || idx === 16 || idx === 20;
        const r = isTip ? (this.mode === 'hands' ? 6.5 : 5) : (this.mode === 'hands' ? 4 : 3);
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, r, 0, Math.PI * 2);
        ctx.fillStyle = isTip ? '#ffffff' : 'rgba(15, 23, 42, 0.9)';
        ctx.shadowBlur = isTip ? 12 : 4;
        ctx.shadowColor = isTip ? '#22d3ee' : '#000';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isTip ? '#22d3ee' : '#e2e8f0';
        ctx.stroke();
      });

      const t4 = pts[4], t8 = pts[8];
      const px = hand.pinchPoint.x * w, py = hand.pinchPoint.y * h;
      ctx.beginPath();
      ctx.moveTo(t4.x * w, t4.y * h);
      ctx.lineTo(t8.x * w, t8.y * h);
      ctx.strokeStyle = hand.isPinching ? '#4ade80' : '#fbbf24';
      ctx.lineWidth = hand.isPinching ? 4 : 2;
      ctx.setLineDash(hand.isPinching ? [] : [5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      const ringR = hand.isPinching ? 18 + Math.sin(now * 0.012) * 3 : 10;
      ctx.beginPath();
      ctx.arc(px, py, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = hand.isPinching ? '#4ade80' : 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = hand.isPinching ? 3 : 1.8;
      ctx.stroke();

      const wx = pts[0].x * w;
      const wy = Math.max(26, pts[0].y * h - 18);
      const tag = `${hand.handedness} · ${hand.gesture} · ~${hand.estDistanceCm}cm`;
      ctx.shadowBlur = 0;
      ctx.font = '600 13px -apple-system, BlinkMacSystemFont, sans-serif';
      const tw = ctx.measureText(tag).width + 16;
      const bx = Math.max(8, Math.min(w - tw - 8, wx - tw / 2));
      ctx.fillStyle = hand.isPinching ? 'rgba(20, 83, 45, 0.88)' : 'rgba(10, 12, 18, 0.82)';
      this._roundRect(ctx, bx, wy - 14, tw, 24, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag, bx + 8, wy + 2);
      ctx.restore();
    });

    if (this.peaceHoldStart > 0) {
      const pct = Math.min(1, (now - this.peaceHoldStart) / 900);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.restore();
    }
  }

  clearTrails() {
    this.trails = [[], []];
  }

  // ===================== THREE.JS SPATIAL 3D STUDIO (WORLD-ANCHORED) =====================
  async ensureThreeScene() {
    if (this.renderer || this.threeLoading) return this.renderer;
    this.threeLoading = true;
    this.onStatus('Loading 3D Spatial & Measurement engine...');
    try {
      const THREE = await import(THREE_ESM_URL);
      this.THREE = THREE;

      const renderer = new THREE.WebGLRenderer({
        canvas: this.spatialCanvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true
      });
      renderer.setClearColor(0x000000, 0);
      renderer.xr.enabled = true;
      this.renderer = renderer;

      const scene = new THREE.Scene();
      this.scene = scene;

      const rect = this.stageEl.getBoundingClientRect();
      const aspect = rect.width && rect.height ? rect.width / rect.height : 4 / 3;
      const camera = new THREE.PerspectiveCamera(this.baseVFovDeg, aspect, 0.04, 40);
      camera.position.set(0, 0, 0);
      this.camera = camera;

      scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.35));
      const key = new THREE.DirectionalLight(0xffffff, 1.65);
      key.position.set(2.5, 4.5, 3);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0x38bdf8, 0.9);
      rim.position.set(-3, 2, -2);
      scene.add(rim);

      // World-anchored floor grid at Y = -cameraHeightM
      const grid = new THREE.GridHelper(6, 20, 0x14b8a6, 0x64748b);
      grid.position.set(0, -this.measure.cameraHeightM, 0);
      grid.material.transparent = true;
      grid.material.opacity = 0.25;
      scene.add(grid);
      this.gridHelper = grid;

      // 3D Measurement group & 3D surface aiming reticle
      this.measure.meshesGroup = new THREE.Group();
      scene.add(this.measure.meshesGroup);

      const retGrp = new THREE.Group();
      const outerRing = new THREE.Mesh(
        new THREE.RingGeometry(0.036, 0.046, 32),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })
      );
      const innerDot = new THREE.Mesh(
        new THREE.CircleGeometry(0.009, 16),
        new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
      );
      retGrp.add(outerRing);
      retGrp.add(innerDot);
      retGrp.visible = false;
      scene.add(retGrp);
      this.measure.reticleGroup = retGrp;

      // Spatial 3D selection halo
      const ringGeo = new THREE.RingGeometry(0.16, 0.19, 36);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92
      });
      this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
      this.selectionRing.visible = false;
      scene.add(this.selectionRing);

      this._resizeCanvases();
      this._applyCameraPoseFromSensors();

      if (this.objects.length === 0) {
        this.spawnObjectAtScreen(0.5, 0.5, 'cube');
      }
      this._syncSceneModeVisibility();
      this.onStatus(this.mode === 'measure'
        ? '3D Measure ready — aim at surface & tap + Add Point (pins stay anchored as you move)'
        : 'Spatial 3D ready — objects stay anchored in 3D space; pinch with hand to grab & move');
    } catch (err) {
      this.onStatus(`3D engine error: ${err && err.message ? err.message : 'failed to load'}`);
    } finally {
      this.threeLoading = false;
    }
    return this.renderer;
  }

  _buildGeometry(shape) {
    const T = this.THREE;
    switch (shape) {
      case 'sphere':   return new T.SphereGeometry(0.12, 32, 24);
      case 'torus':    return new T.TorusGeometry(0.11, 0.04, 20, 40);
      case 'cone':     return new T.ConeGeometry(0.11, 0.22, 28);
      case 'cylinder': return new T.CylinderGeometry(0.09, 0.09, 0.2, 28);
      case 'crystal':  return new T.IcosahedronGeometry(0.13, 0);
      case 'cube':
      default:         return new T.BoxGeometry(0.18, 0.18, 0.18);
    }
  }

  _syncObjectShadow(entry) {
    if (!entry || !entry.shadow) return;
    const floorY = -this.measure.cameraHeightM;
    entry.shadow.position.set(entry.mesh.position.x, Math.min(entry.mesh.position.y - 0.11, floorY + 0.004), entry.mesh.position.z);
    const heightAboveFloor = Math.max(0, entry.mesh.position.y - floorY);
    const s = entry.mesh.scale.x * Math.max(0.45, 1.15 - heightAboveFloor * 0.3);
    entry.shadow.scale.setScalar(s);
    entry.shadow.material.opacity = Math.max(0.08, 0.32 - heightAboveFloor * 0.12);
  }

  spawnObjectAtScreen(nx = 0.5, ny = 0.5, overrideShape = null) {
    if (!this.THREE || !this.scene || !this.camera) return null;
    const T = this.THREE;
    this._applyCameraPoseFromSensors();

    const shape = overrideShape || this.spatial.shape;
    const geo = this._buildGeometry(shape);
    const mat = new T.MeshStandardMaterial({
      color: new T.Color(this.spatial.color),
      roughness: 0.24,
      metalness: 0.35,
      wireframe: this.spatial.wireframe,
      emissive: new T.Color(0x000000)
    });
    const mesh = new T.Mesh(geo, mat);
    mesh.userData = { shape, id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` };

    // Anchor on detected LiDAR or gravity surface plane when available, else at spawnDepth along ray
    const hit = this._raycastPhysicalSurface(nx, ny);
    if ((hit.surfaceType === 'Hardware LiDAR' || hit.surfaceType === 'Horizontal Plane') && hit.distM < 4.5) {
      mesh.position.copy(hit.pos);
      mesh.position.y += 0.09 * this.spatial.scale;
      this.spatial.spawnDepth = Number(hit.distM.toFixed(2));
    } else {
      mesh.position.copy(this._rayAtDepth(nx, ny, this.spatial.spawnDepth));
    }
    mesh.scale.setScalar(this.spatial.scale);
    mesh.visible = this.mode === 'spatial';

    const shadow = new T.Mesh(
      new T.CircleGeometry(0.13, 24).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
    );
    shadow.visible = this.mode === 'spatial';

    this.scene.add(mesh);
    this.scene.add(shadow);
    const entry = { mesh, shadow };
    this._syncObjectShadow(entry);
    this.objects.push(entry);
    this.selectObject(entry);

    // Refine off-center tap onto exact hardware LiDAR mesh asynchronously
    if (this.nativeLiDAR.active && Math.hypot(nx - 0.5, ny - 0.5) >= 0.05) {
      this.requestNativeRaycast(nx, ny).then(nativeHit => {
        if (nativeHit && typeof nativeHit.x === 'number') {
          mesh.position.set(nativeHit.x, nativeHit.y + 0.09 * mesh.scale.x, nativeHit.z);
          this._syncObjectShadow(entry);
          this._refreshUsdzLink();
        }
      });
    }

    this._refreshUsdzLink();
    this._emitSpatialTelemetry();
    return entry;
  }

  selectObject(entry) {
    this.objects.forEach(e => {
      if (e.mesh.material && e.mesh.material.emissive) e.mesh.material.emissive.setHex(0x000000);
    });
    this.selectedEntry = entry || null;
    if (this.selectedEntry) {
      this.selectedEntry.mesh.material.emissive.setHex(0x0b3b38);
      this.spatial.scale = this.selectedEntry.mesh.scale.x;
    }
    this._emitSpatialTelemetry();
  }

  deleteSelectedObject() {
    if (!this.selectedEntry || !this.scene) return;
    const target = this.selectedEntry;
    this.scene.remove(target.mesh);
    this.scene.remove(target.shadow);
    if (target.mesh.geometry) target.mesh.geometry.dispose();
    if (target.mesh.material) target.mesh.material.dispose();
    if (target.shadow.geometry) target.shadow.geometry.dispose();
    if (target.shadow.material) target.shadow.material.dispose();
    this.objects = this.objects.filter(e => e !== target);
    this.selectedEntry = this.objects[this.objects.length - 1] || null;
    this.selectObject(this.selectedEntry);
    this._refreshUsdzLink();
    this._emitSpatialTelemetry();
  }

  clearAllObjects() {
    if (!this.scene) return;
    this.objects.forEach(e => {
      this.scene.remove(e.mesh);
      this.scene.remove(e.shadow);
      if (e.mesh.geometry) e.mesh.geometry.dispose();
      if (e.mesh.material) e.mesh.material.dispose();
      if (e.shadow.geometry) e.shadow.geometry.dispose();
      if (e.shadow.material) e.shadow.material.dispose();
    });
    this.objects = [];
    this.selectedEntry = null;
    this.handGrab.entry = null;
    this._refreshUsdzLink();
    this._emitSpatialTelemetry();
  }

  updateSpatialOptions(patch) {
    Object.assign(this.spatial, patch);
    if (this.gridHelper) {
      this.gridHelper.visible = this.mode === 'spatial' && this.spatial.showGrid;
      this.gridHelper.position.y = -this.measure.cameraHeightM;
    }
    if (this.selectedEntry) {
      const m = this.selectedEntry.mesh;
      if (patch.color) m.material.color.set(patch.color);
      if (typeof patch.wireframe === 'boolean') m.material.wireframe = patch.wireframe;
      if (typeof patch.scale === 'number') m.scale.setScalar(patch.scale);
      if (typeof patch.spawnDepth === 'number') {
        const dir = m.position.clone().sub(this.camera.position).normalize();
        if (dir.lengthSq() > 0.001) {
          m.position.copy(this.camera.position).addScaledVector(dir, patch.spawnDepth);
        }
      }
      this._syncObjectShadow(this.selectedEntry);
      this._refreshUsdzLink();
    }
    this._emitSpatialTelemetry();
  }

  _hitTestSpatialObject(nx, ny, proximityRadius = 0.09) {
    if (!this.THREE || !this.camera || !this.objects.length) return null;
    const T = this.THREE;
    const ndc = new T.Vector2(nx * 2 - 1, -(ny * 2 - 1));
    const ray = new T.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const meshes = this.objects.map(e => e.mesh);
    const hits = ray.intersectObjects(meshes, false);
    if (hits.length > 0) {
      return this.objects.find(e => e.mesh === hits[0].object) || null;
    }

    let best = null;
    let bestD = proximityRadius;
    const proj = new T.Vector3();
    this.objects.forEach(entry => {
      proj.copy(entry.mesh.position).project(this.camera);
      if (proj.z > 1) return;
      const sx = (proj.x + 1) * 0.5;
      const sy = (1 - proj.y) * 0.5;
      const d = Math.hypot(sx - nx, sy - ny);
      if (d < bestD) {
        bestD = d;
        best = entry;
      }
    });
    return best;
  }

  _updateHandSpatialInteraction(hands) {
    if (!this.THREE || !this.camera) return;

    // Two-hand pinch -> scale selected object
    if (hands.length >= 2 && hands[0].isPinching && hands[1].isPinching && (this.handGrab.entry || this.selectedEntry)) {
      const target = this.handGrab.entry || this.selectedEntry;
      const d = Math.hypot(
        hands[0].pinchPoint.x - hands[1].pinchPoint.x,
        hands[0].pinchPoint.y - hands[1].pinchPoint.y
      );
      if (this.handGrab.twoHandBaseDist === null) {
        this.handGrab.twoHandBaseDist = Math.max(0.05, d);
        this.handGrab.twoHandBaseScale = target.mesh.scale.x;
      } else {
        const nextScale = Math.max(0.35, Math.min(3.5, this.handGrab.twoHandBaseScale * (d / this.handGrab.twoHandBaseDist)));
        target.mesh.scale.setScalar(nextScale);
        this._syncObjectShadow(target);
        this.spatial.scale = nextScale;
        this._emitSpatialTelemetry();
      }
      return;
    } else {
      this.handGrab.twoHandBaseDist = null;
    }

    if (hands.length === 0) {
      if (this.handGrab.entry) {
        this.handGrab.entry = null;
        this._refreshUsdzLink();
      }
      this.hoveredEntry = null;
      return;
    }

    const h0 = hands[0];
    if (h0.isPinching) {
      if (!this.handGrab.entry) {
        const hit = this._hitTestSpatialObject(h0.pinchPoint.x, h0.pinchPoint.y, 0.17);
        if (hit) {
          this.handGrab.entry = hit;
          this.handGrab.basePalmSize = Math.max(0.04, h0.palmScale);
          this.handGrab.baseDist = hit.mesh.position.distanceTo(this.camera.position);
          this.selectObject(hit);
        }
      }
      if (this.handGrab.entry) {
        const scaleRatio = this.handGrab.basePalmSize / Math.max(0.035, h0.palmScale);
        const targetDepth = Math.max(0.45, Math.min(4.5, this.handGrab.baseDist * Math.pow(scaleRatio, 0.82)));
        const targetPos = this._rayAtDepth(h0.pinchPoint.x, h0.pinchPoint.y, targetDepth);
        this.handGrab.entry.mesh.position.lerp(targetPos, 0.42);
        this.handGrab.entry.mesh.rotation.z = h0.wristRoll * 0.65;
        this._syncObjectShadow(this.handGrab.entry);
        this.spatial.spawnDepth = Number(targetDepth.toFixed(2));
        this._emitSpatialTelemetry();
      }
    } else {
      if (this.handGrab.entry) {
        this.handGrab.entry = null;
        this._refreshUsdzLink();
        this._emitSpatialTelemetry();
      }
      this.hoveredEntry = this._hitTestSpatialObject(h0.pinchPoint.x, h0.pinchPoint.y, 0.14);
    }
  }

  // Generate a live Apple ARKit + Hardware LiDAR .usdz blob from all placed 3D objects!
  _refreshUsdzLink() {
    if (!this.isIOS || !this.objects.length) {
      this.onUsdzUpdated(null);
      return;
    }
    try {
      let prims = '';
      this.objects.forEach((entry, idx) => {
        const m = entry.mesh;
        const g = m.geometry;
        const posAttr = g.attributes.position;
        if (!posAttr) return;
        const indexAttr = g.index;

        const pts = [];
        for (let i = 0; i < posAttr.count; i++) {
          pts.push(`(${posAttr.getX(i).toFixed(4)}, ${posAttr.getY(i).toFixed(4)}, ${posAttr.getZ(i).toFixed(4)})`);
        }

        const indices = [];
        let triCount = 0;
        if (indexAttr) {
          for (let i = 0; i < indexAttr.count; i++) indices.push(indexAttr.getX(i));
          triCount = Math.floor(indexAttr.count / 3);
        } else {
          for (let i = 0; i < posAttr.count; i++) indices.push(i);
          triCount = Math.floor(posAttr.count / 3);
        }
        const counts = new Array(triCount).fill(3).join(', ');
        const c = m.material.color;
        const p = m.position;
        const s = m.scale;

        prims += `
    def Mesh "Obj_${idx}"
    {
        int[] faceVertexCounts = [${counts}]
        int[] faceVertexIndices = [${indices.join(', ')}]
        point3f[] points = [${pts.join(', ')}]
        rel material:binding = </Scene/Obj_${idx}/Mat>
        double3 xformOp:translate = (${p.x.toFixed(4)}, ${(p.y + this.measure.cameraHeightM).toFixed(4)}, ${p.z.toFixed(4)})
        float3 xformOp:scale = (${s.x.toFixed(4)}, ${s.y.toFixed(4)}, ${s.z.toFixed(4)})
        uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:scale"]

        def Material "Mat"
        {
            token outputs:surface.connect = </Scene/Obj_${idx}/Mat/PBR.outputs:surface>
            def Shader "PBR"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)})
                float inputs:metallic = 0.35
                float inputs:roughness = 0.24
                token outputs:surface
            }
        }
    }
`;
      });

      const usda = `#usda 1.0
(
    defaultPrim = "Scene"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Scene"
{
${prims}
}
`;
      const blob = packUsdaToUsdzBlob(usda);
      if (this.usdzUrl) URL.revokeObjectURL(this.usdzUrl);
      this.usdzUrl = URL.createObjectURL(blob);
      this.onUsdzUpdated(this.usdzUrl);
    } catch (_) {}
  }

  _countVisibleObjects() {
    if (!this.THREE || !this.camera) return this.objects.length;
    const v = new this.THREE.Vector3();
    let vis = 0;
    this.objects.forEach(e => {
      v.copy(e.mesh.position).project(this.camera);
      if (v.z <= 1 && Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05) vis++;
    });
    return vis;
  }

  _emitSpatialTelemetry() {
    this.onTelemetry({
      spatialCount: this.objects.length,
      spatialVisible: this._countVisibleObjects(),
      spatialSelected: this.selectedEntry ? this.selectedEntry.mesh.userData.shape : 'none',
      spatialGrabbed: Boolean(this.handGrab.entry),
      spatialDepth: this.spatial.spawnDepth,
      spatialScale: this.spatial.scale,
      worldLock: this.worldLock,
      imuActive: this.imu.active
    });
  }

  // ===================== WEBXR HARDWARE LIDAR / DEPTH AR SESSION =====================
  async launchWebXR(subMode = 'spatial') {
    if (!this.xrSupported) {
      this.onStatus('WebXR AR is unavailable in this browser — using in-browser 3D World Tracking (or tap Native LiDAR AR on iOS).');
      return false;
    }
    await this.ensureThreeScene();
    this.xrMode = subMode;
    this.xrMeasurePoints = [];
    this.xrDepthAvailable = false;

    try {
      const sessionInit = {
        requiredFeatures: ['hit-test'],
        optionalFeatures: ['depth-sensing', 'dom-overlay', 'anchors'],
        depthSensing: {
          usagePreference: ['cpu-optimized', 'gpu-optimized'],
          dataFormatPreference: ['luminance-alpha', 'float32']
        }
      };
      if (this.xrOverlayEl) sessionInit.domOverlay = { root: this.xrOverlayEl };

      const session = await navigator.xr.requestSession('immersive-ar', sessionInit);
      this.xrSession = session;
      this.xrOverlayEl.classList.remove('hidden');

      this.renderer.xr.setReferenceSpaceType('local');
      await this.renderer.xr.setSession(session);
      this.xrRefSpace = await session.requestReferenceSpace('local');
      const viewerSpace = await session.requestReferenceSpace('viewer');
      this.xrHitTestSource = await session.requestHitTestSource({ space: viewerSpace });

      const T = this.THREE;
      if (!this.xrReticle) {
        const ring = new T.RingGeometry(0.045, 0.06, 32).rotateX(-Math.PI / 2);
        const mat = new T.MeshBasicMaterial({ color: 0x22d3ee, side: T.DoubleSide });
        this.xrReticle = new T.Mesh(ring, mat);
        this.xrReticle.matrixAutoUpdate = false;
        this.xrReticle.visible = false;
        this.scene.add(this.xrReticle);
      }

      if (this.gridHelper) this.gridHelper.visible = false;
      if (this.measure.reticleGroup) this.measure.reticleGroup.visible = false;

      session.addEventListener('select', () => {
        if (!this.xrReticle || !this.xrReticle.visible) return;
        const pos = new T.Vector3().setFromMatrixPosition(this.xrReticle.matrix);
        if (this.xrMode === 'measure') {
          this._placeXRMeasurePoint(pos);
        } else {
          const geo = this._buildGeometry(this.spatial.shape);
          const mat = new T.MeshStandardMaterial({
            color: new T.Color(this.spatial.color),
            roughness: 0.25,
            metalness: 0.3,
            wireframe: this.spatial.wireframe
          });
          const mesh = new T.Mesh(geo, mat);
          mesh.position.copy(pos);
          mesh.position.y += 0.09 * this.spatial.scale;
          mesh.scale.setScalar(this.spatial.scale);
          const shadow = new T.Mesh(
            new T.CircleGeometry(0.12, 20).rotateX(-Math.PI / 2),
            new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26 })
          );
          shadow.position.copy(pos);
          shadow.position.y += 0.002;
          this.scene.add(mesh);
          this.scene.add(shadow);
          this.objects.push({ mesh, shadow });
        }
      });

      session.addEventListener('end', () => {
        this.xrSession = null;
        this.xrHitTestSource = null;
        if (this.xrReticle) this.xrReticle.visible = false;
        this._syncSceneModeVisibility();
        this.xrOverlayEl.classList.add('hidden');
        this.renderer.setAnimationLoop(null);
        this._resizeCanvases();
        this.onStatus('Exited WebXR Hardware Depth AR');
      });

      this.renderer.setAnimationLoop((ts, frame) => {
        if (!frame) return;
        const viewerPose = frame.getViewerPose(this.xrRefSpace);
        if (viewerPose && viewerPose.views && viewerPose.views.length && typeof frame.getDepthInformation === 'function') {
          try {
            const depthInfo = frame.getDepthInformation(viewerPose.views[0]);
            if (depthInfo) {
              this.xrDepthAvailable = true;
              const centerM = depthInfo.getDepthInMeters(0.5, 0.5);
              if (centerM > 0 && Number.isFinite(centerM)) this.xrLastDepthM = centerM;
            }
          } catch (_) {}
        }

        const hits = this.xrHitTestSource ? frame.getHitTestResults(this.xrHitTestSource) : [];
        if (hits.length > 0) {
          const pose = hits[0].getPose(this.xrRefSpace);
          if (pose) {
            this.xrReticle.visible = true;
            this.xrReticle.matrix.fromArray(pose.transform.matrix);
            const p = pose.transform.position;
            const d = this.xrLastDepthM || Math.hypot(p.x, p.y, p.z);
            let liveSegTxt = '';
            if (this.xrMode === 'measure' && this.xrMeasurePoints.length >= 1) {
              const last = this.xrMeasurePoints[this.xrMeasurePoints.length - 1];
              const cur = new T.Vector3(p.x, p.y, p.z);
              liveSegTxt = ` · Live: ${this._formatDistanceM(last.distanceTo(cur))}`;
            }
            this._updateXROverlayText(
              `${this.xrDepthAvailable ? 'LiDAR/Depth' : 'AR Surface'}: ${(d * 100).toFixed(0)} cm${liveSegTxt}`
            );
          }
        } else {
          this.xrReticle.visible = false;
          this._updateXROverlayText('Move phone gently to lock onto surface...');
        }

        this.renderer.render(this.scene, this.camera);
      });
      return true;
    } catch (err) {
      this.onStatus(`WebXR AR failed: ${err && err.message ? err.message : 'unsupported'}`);
      return false;
    }
  }

  _placeXRMeasurePoint(pos) {
    const T = this.THREE;
    const pin = new T.Mesh(new T.SphereGeometry(0.014, 16, 16), new T.MeshBasicMaterial({ color: 0x22d3ee }));
    pin.position.copy(pos);
    this.scene.add(pin);
    this.xrMeasureMeshes.push(pin);
    this.xrMeasurePoints.push(pos.clone());

    if (this.xrMeasurePoints.length >= 2) {
      const a = this.xrMeasurePoints[this.xrMeasurePoints.length - 2];
      const b = this.xrMeasurePoints[this.xrMeasurePoints.length - 1];
      const line = new T.Line(new T.BufferGeometry().setFromPoints([a, b]), new T.LineBasicMaterial({ color: 0x22d3ee }));
      this.scene.add(line);
      this.xrMeasureMeshes.push(line);
      this._updateXROverlayText(`Locked Segment: ${this._formatDistanceM(a.distanceTo(b))}`);
    }
  }

  _updateXROverlayText(text) {
    const el = this.xrOverlayEl && this.xrOverlayEl.querySelector('#xrReadout');
    if (el) el.textContent = text;
  }

  async endWebXR() {
    if (this.xrSession) await this.xrSession.end();
  }

  // ===================== MAIN FRAME LOOP =====================
  _step(now) {
    this._resizeCanvases();
    this._runHandDetection(now);

    if ((this.mode === 'measure' || this.mode === 'spatial') && this.renderer && this.scene && this.camera) {
      this._applyCameraPoseFromSensors();
      this._updateOpticalOdometry();
      this._applyCameraPoseFromSensors();
    }

    const w = this.visionCanvas.width;
    const h = this.visionCanvas.height;
    const ctx = this.visionCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, h);
      if (this.mode === 'measure') {
        this._drawMeasure2DOverlay(ctx, w, h);
        if (this.handAssistInMeasure && this.lastHands.length) {
          this._drawHandsOverlay(ctx, w, h, now);
        }
      } else if (this.mode === 'hands') {
        this._drawHandsOverlay(ctx, w, h, now);
      } else if (this.mode === 'spatial') {
        this._drawOffscreenIndicators(ctx, w, h);
        if (this.handEnabledInSpatial && this.lastHands.length) {
          this._drawHandsOverlay(ctx, w, h, now);
        }
      }
    }

    if ((this.mode === 'spatial' || this.mode === 'measure') && this.renderer && this.scene && this.camera) {
      if (this.mode === 'spatial') {
        this.objects.forEach(entry => {
          if (this.spatial.autoSpin && entry !== this.handGrab.entry) {
            entry.mesh.rotation.y += 0.012;
            entry.mesh.rotation.x += 0.005;
          }
        });

        if (this.selectionRing) {
          const activeTarget = this.handGrab.entry || this.hoveredEntry || this.selectedEntry;
          if (activeTarget) {
            this.selectionRing.visible = true;
            this.selectionRing.position.copy(activeTarget.mesh.position);
            this.selectionRing.lookAt(this.camera.position);
            this.selectionRing.scale.setScalar(activeTarget.mesh.scale.x * (this.handGrab.entry ? 1.28 : 1.08));
            this.selectionRing.material.color.setHex(this.handGrab.entry ? 0x4ade80 : 0x22d3ee);
          } else {
            this.selectionRing.visible = false;
          }
        }
        this._emitSpatialTelemetry();
      }

      this.renderer.render(this.scene, this.camera);
    }
  }

  // Shows directional hint pill on screen edge when world-anchored 3D objects are outside current camera view
  _drawOffscreenIndicators(ctx, w, h) {
    if (!this.objects.length || !this.camera) return;
    const vis = this._countVisibleObjects();
    const offCount = this.objects.length - vis;
    if (offCount <= 0) return;

    ctx.save();
    const msg = `${offCount} anchored object${offCount > 1 ? 's' : ''} off-screen — pan phone back or tap Recenter`;
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, sans-serif';
    const tw = ctx.measureText(msg).width + 18;
    const bx = Math.max(8, (w - tw) / 2);
    const by = h - 38;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    this._roundRect(ctx, bx, by, tw, 26, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(msg, bx + 9, by + 17);
    ctx.restore();
  }

  // ===================== STAGE POINTER INTERACTION =====================
  _bindStagePointers() {
    const getNorm = (e) => {
      const rect = this.stageEl.getBoundingClientRect();
      return {
        x: Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height))
      };
    };

    this.stageEl.addEventListener('pointerdown', (e) => {
      if (!this.getActiveSource()) return;
      const { x, y } = getNorm(e);

      if (this.mode === 'measure') {
        this.enableMotionSensors();
        this.addMeasurePointAtScreen(x, y);
        return;
      }

      if (this.mode === 'spatial') {
        this.enableMotionSensors();
        const hit = this._hitTestSpatialObject(x, y, 0.11);
        this.touchDrag = {
          active: true,
          moved: false,
          entry: hit,
          pointerId: e.pointerId,
          startX: x,
          startY: y,
          dragDist: hit ? hit.mesh.position.distanceTo(this.camera.position) : this.spatial.spawnDepth
        };
        if (hit) {
          this.selectObject(hit);
          this.stageEl.setPointerCapture(e.pointerId);
        }
      }
    });

    this.stageEl.addEventListener('pointermove', (e) => {
      if (this.mode !== 'spatial' || !this.touchDrag.active || !this.touchDrag.entry) return;
      const { x, y } = getNorm(e);
      if (Math.hypot(x - this.touchDrag.startX, y - this.touchDrag.startY) > 0.012) {
        this.touchDrag.moved = true;
      }
      const pos = this._rayAtDepth(x, y, this.touchDrag.dragDist);
      this.touchDrag.entry.mesh.position.copy(pos);
      this._syncObjectShadow(this.touchDrag.entry);
    });

    this.stageEl.addEventListener('pointerup', (e) => {
      if (this.mode !== 'spatial' || !this.touchDrag.active) return;
      const { x, y } = getNorm(e);
      if (!this.touchDrag.entry && !this.touchDrag.moved) {
        this.spawnObjectAtScreen(x, y);
      } else if (this.touchDrag.entry && this.touchDrag.moved) {
        this._refreshUsdzLink();
      }
      this.touchDrag.active = false;
      this.touchDrag.entry = null;
    });
  }

  compositeOntoCapture(targetCtx, outW, outH) {
    if ((this.mode === 'spatial' || this.mode === 'measure') && this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
      targetCtx.drawImage(this.spatialCanvas, 0, 0, outW, outH);
    }
    if (this.mode !== 'camera') {
      targetCtx.drawImage(this.visionCanvas, 0, 0, outW, outH);
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}
