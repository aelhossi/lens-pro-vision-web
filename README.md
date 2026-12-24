# Lens Pro Vision — Web Application & Cloud Run Installer

A zero-build, mobile-first browser camera and spatial computer vision suite running over HTTPS on **Google Cloud Run**, with native iPhone Hardware LiDAR integration via **[aelhossi/lens-pro-lidar-ios](https://github.com/aelhossi/lens-pro-lidar-ios)**.

- **Live Web App:** https://phone-camera.cloud.run

---

## Features

1. **Always-On Global Zoom & Pro Manual Camera**
   - Persistent `1×` / `2×` / `3×` + smooth zoom slider across all 4 modes (synced with hardware lens zoom and 3D AR field-of-view).
   - Manual **Shutter Speed** (`1/4000s`–`1s`), **ISO** (`50`–`6400`), **Aperture Depth-of-Field (`f/1.4`–`f/16`)** with tap-to-focus bokeh, **EV Exposure Bias** (`±3 EV`), **Kelvin White Balance** (`2500K`–`8000K`), **Manual Focus**, **Auto Exposure Bracketing (`AEB ±1`)**, **Live RGB Histogram**, **Highlight Zebras**, **Focus Peaking**, and **Electronic Horizon Level**.
2. **3D World-Anchored Measurements (Zero Calibration Required)**
   - Uses **6DoF IMU Quaternion + Multi-Patch Visual Odometry** raycasting onto physical surfaces (`Desk`, `Table`, `Floor`, or walls), plus **WebXR Depth / LiDAR API** on ARCore/XR browsers and **30 Hz Hardware iPhone LiDAR** when opened inside the companion iOS app.
3. **Real-Time 21-Landmark Hand Tracking**
   - Runs Google **MediaPipe `HandLandmarker`** in standard browsers (and Apple's Neural Engine `VNDetectHumanHandPoseRequest` + hardware LiDAR palm distance in the iOS wrapper) with glowing finger skeleton, fingertip light trails, pinch meter, and hands-free **✌️ Peace sign shutter**.
4. **Spatial 3D AR/VR Studio + Hand Manipulation**
   - Place world-anchored **Cube, Sphere, Torus, Cone, Cylinder, and Crystal** 3D shapes over your live camera view.
   - **Pinch thumb + index** over any 3D shape to grab, move in X/Y/Z space, and rotate with your wrist, or **pinch with two hands** to scale in mid-air.
   - Includes an on-the-fly **64-byte-aligned `.usdz` generator** so iOS Safari users can also launch Apple's native **AR Quick Look** with one tap.

---

## Run Locally

Requires **Node.js 22+** (zero npm packages required — pure standard library Node HTTP server):

```bash
npm start
# Listening on http://localhost:8080
```

*(Note: Mobile browsers require **HTTPS** to expose `navigator.mediaDevices.getUserMedia` and `DeviceOrientationEvent` outside `localhost`.)*

---

## Cloud Installation (Google Cloud Run)

Deploy directly from source to **Google Cloud Run** (works on both free **Google Cloud Starter Tier** and standard billed GCP projects — no `Dockerfile` or Cloud Build required):

### Option A: One-Command Deploy Script

```bash
chmod +x deploy.sh

# Deploy with default .run.app HTTPS URL:
./deploy.sh <YOUR_GCP_PROJECT_ID> us-west2 lens-camera

# Or deploy AND map a free custom <subdomain>.cloud.run HTTPS URL:
./deploy.sh <YOUR_GCP_PROJECT_ID> us-west2 lens-camera phone-camera
```

### Option B: Direct `gcloud` Command

```bash
# For Standard GCP projects (append --max=1 --no-cpu-boost on Starter Tier):
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy lens-camera \
  --project="<YOUR_GCP_PROJECT_ID>" \
  --source . \
  --no-build \
  --base-image=nodejs22 \
  --run-upload \
  --region=us-west2 \
  --allow-unauthenticated \
  --domain=phone-camera.cloud.run \
  --labels=managed-by=antigravity \
  --quiet
```

---

## Companion Native iOS Hardware LiDAR Wrapper

Safari on iOS sandboxes raw `ARFrame.sceneDepth` LiDAR buffers away from regular browser tabs. To run this exact web UI over a **60 fps native ARKit + Hardware LiDAR + Neural Engine Hand-Tracking** feed on an iPhone Pro:

- See **[aelhossi/lens-pro-lidar-ios](https://github.com/aelhossi/lens-pro-lidar-ios)** — includes automated GitHub Actions macOS Xcode builds producing **`LensProLiDAR.ipa`** for installation via Sideloadly, AltStore, or Xcode.
- To point the iOS wrapper at your own Cloud Run URL instead of `https://phone-camera.cloud.run`, update `webAppURL` at the top of `Sources/LiDARBridgeViewController.swift`.
