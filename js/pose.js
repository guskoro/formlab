// In-browser pose tracking with MediaPipe Pose Landmarker.
// Output uses 21 points: COCO-17 order (0 nose … 16 R ankle) + 17 L heel, 18 R heel, 19 L toe, 20 R toe.
import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

import { NPTS } from './engine/const.js';
export { NPTS };
const MP = [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
const base = new URL('..', import.meta.url).href;
let landmarker = null, delegate = null;
let lastTs = 0; // MediaPipe needs timestamps that keep increasing across ALL clips

export async function initPose(onStatus = () => {}, prefer = null) {
  if (landmarker) return landmarker;
  onStatus('Loading the pose AI…');
  const fs = await FilesetResolver.forVisionTasks(base + 'vendor/mediapipe/wasm');
  for (const d of prefer ? [prefer] : ['GPU', 'CPU']) {
    try {
      landmarker = await PoseLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: base + 'models/pose_landmarker_full.task', delegate: d },
        runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
      });
      delegate = d;
      break;
    } catch (e) { console.warn('pose init failed with', d, e); }
  }
  if (!landmarker) throw new Error('Could not start the pose AI in this browser. Try Chrome or Safari.');
  return landmarker;
}
export const poseDelegate = () => delegate;

function waitEvent(el, ev, ms = 8000) {
  return new Promise((res, rej) => {
    const t = setTimeout(() => { el.removeEventListener(ev, h); rej(new Error('timeout waiting for ' + ev)); }, ms);
    const h = () => { clearTimeout(t); el.removeEventListener(ev, h); res(); };
    el.addEventListener(ev, h);
  });
}

export async function loadVideo(src) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
  v.src = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    await waitEvent(v, 'loadeddata', 20000);
  } catch (e) {
    throw new Error("This browser can't decode the video. On iPhone set Settings → Camera → Formats → Most Compatible, or open FormLab in Safari/Chrome on a Mac.");
  }
  if (!v.videoWidth) throw new Error("Can't read the video frames (unsupported codec).");
  return v;
}

// Measure the real frame rate by playing briefly and watching presented frames.
export async function detectFps(v) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return 30;
  const times = [];
  await new Promise(async (resolve) => {
    const cb = (_, meta) => {
      times.push(meta.mediaTime);
      if (times.length >= 24) return resolve();
      v.requestVideoFrameCallback(cb);
    };
    v.requestVideoFrameCallback(cb);
    v.currentTime = Math.min(0.5, v.duration / 3);
    try { await v.play(); } catch { resolve(); }
    setTimeout(resolve, 2500);
  });
  v.pause();
  const d = [];
  for (let i = 1; i < times.length; i++) { const x = times[i] - times[i - 1]; if (x > 0.0005 && x < 0.2) d.push(x); }
  if (d.length < 5) return 30;
  d.sort((a, b) => a - b);
  const fps = 1 / d[Math.floor(d.length / 2)];
  const common = [24, 25, 30, 48, 50, 60, 120, 240];
  return common.reduce((a, b) => Math.abs(b - fps) < Math.abs(a - fps) ? b : a);
}

/**
 * Track every frame (sub-sampled to maxFps). slowmo = how many times slower than real life the clip plays.
 * Returns {fps (real-time analysis rate), n, W, H, duration, t (video seconds), kp, vis, z}
 */
export async function extractPose(src, { onProgress = () => {}, maxFps = 60, slowmo = 1, fps: fpsIn = null } = {}) {
  const lm = await initPose();
  const v = await loadVideo(src);
  const fileFps = fpsIn || await detectFps(v);
  const step = Math.max(1, Math.round(fileFps / maxFps));
  const dt = step / fileFps;
  const n = Math.max(1, Math.floor(v.duration / dt));
  const W = v.videoWidth, H = v.videoHeight;
  const kp = new Float32Array(n * NPTS * 2).fill(NaN), vis = new Float32Array(n * NPTS), z = new Float32Array(n * NPTS).fill(NaN);
  const t = new Float32Array(n);
  // draw each frame into a canvas: some browsers hand the AI a stale texture when given the <video> directly
  const scale = Math.min(1, 1280 / Math.max(W, H));
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
  const ctx = cv.getContext('2d', { willReadFrequently: false });
  let ts = lastTs + 1000;
  for (let i = 0; i < n; i++) {
    const time = Math.min(v.duration - 0.001, i * dt + dt * 0.5);
    t[i] = time;
    v.currentTime = time;
    await waitEvent(v, 'seeked');
    ctx.drawImage(v, 0, 0, cv.width, cv.height);
    const r = lm.detectForVideo(cv, ts);
    ts += Math.max(1, Math.round(dt * 1000));
    lastTs = ts;
    const p = r.landmarks && r.landmarks[0];
    if (p) {
      for (let j = 0; j < NPTS; j++) {
        const q = p[MP[j]];
        kp[(i * NPTS + j) * 2] = q.x * W;
        kp[(i * NPTS + j) * 2 + 1] = q.y * H;
        vis[i * NPTS + j] = q.visibility ?? 1;
        z[i * NPTS + j] = q.z * W;
      }
    }
    if (i % 5 === 0) onProgress(i / n);
  }
  onProgress(1);
  if (typeof src !== 'string') URL.revokeObjectURL(v.src);
  // real-time rate used for cadence etc.
  return { fps: (fileFps / step) * slowmo, fileFps, step, slowmo, n, W, H, duration: v.duration, t, kp, vis, z };
}
