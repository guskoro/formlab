// Skeleton overlay + key-frame capture.
import { NPTS } from './engine/const.js';

const EDGES = [[5, 6], [5, 11], [6, 12], [11, 12], [5, 7], [6, 8], [7, 9], [8, 10], [11, 13], [13, 15], [12, 14], [14, 16], [15, 17], [15, 19], [17, 19], [16, 18], [16, 20], [18, 20]];
const RIGHT = new Set([6, 8, 10, 12, 14, 16, 18, 20]);
export const COL = { R: '#ef4444', L: '#3b82f6', mid: '#22c55e' };

export function frameAt(pose, timeSec) {
  // nearest analysed frame to a video time
  const t = pose.t; let lo = 0, hi = pose.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] < timeSec) lo = m; else hi = m; }
  return Math.abs(t[lo] - timeSec) < Math.abs(t[hi] - timeSec) ? lo : hi;
}

export function pt(pose, i, j) {
  return [pose.kp[(i * NPTS + j) * 2], pose.kp[(i * NPTS + j) * 2 + 1], pose.vis[i * NPTS + j]];
}

/** Draw the skeleton of frame i into ctx, scaled from video pixels (W×H) to the canvas. */
export function drawSkeleton(ctx, pose, i, { scale = 1, highlight = null, dim = false } = {}) {
  const lw = Math.max(2, 3.2 * scale * (pose.W / 1080));
  ctx.lineCap = 'round';
  for (const [a, b] of EDGES) {
    const A = pt(pose, i, a), B = pt(pose, i, b);
    if (!(A[2] > 0.2 && B[2] > 0.2)) continue;
    const side = RIGHT.has(a) && RIGHT.has(b) ? 'R' : !RIGHT.has(a) && !RIGHT.has(b) ? 'L' : 'mid';
    const hl = highlight && (highlight === side);
    ctx.strokeStyle = COL[side];
    ctx.globalAlpha = dim && !hl ? 0.35 : 0.95;
    ctx.lineWidth = hl ? lw * 1.8 : lw;
    ctx.beginPath(); ctx.moveTo(A[0] * scale, A[1] * scale); ctx.lineTo(B[0] * scale, B[1] * scale); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (let j = 5; j < NPTS; j++) {
    const A = pt(pose, i, j); if (!(A[2] > 0.2)) continue;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(A[0] * scale, A[1] * scale, lw * 0.9, 0, 7); ctx.fill();
  }
}

/** Joint angle annotation (degrees) at b, for hip-knee-ankle etc. */
export function drawAngle(ctx, pose, i, a, b, c, scale = 1, label = null) {
  const A = pt(pose, i, a), B = pt(pose, i, b), C = pt(pose, i, c);
  const v1 = [A[0] - B[0], A[1] - B[1]], v2 = [C[0] - B[0], C[1] - B[1]];
  const ang = Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9)))) * 180 / Math.PI;
  const r = 40 * scale * (pose.W / 1080) * 1.5;
  const a1 = Math.atan2(v1[1], v1[0]), a2 = Math.atan2(v2[1], v2[0]);
  ctx.strokeStyle = '#facc15'; ctx.lineWidth = 3;
  ctx.beginPath();
  let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  ctx.arc(B[0] * scale, B[1] * scale, r, a1, a1 + d, d < 0); ctx.stroke();
  tag(ctx, B[0] * scale + r + 6, B[1] * scale, label ?? `${Math.round(180 - ang)}° bend`);
}

export function tag(ctx, x, y, text) {
  ctx.font = '600 15px -apple-system,Segoe UI,sans-serif';
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = 'rgba(17,19,24,.85)'; ctx.fillRect(x, y - 13, w, 24);
  ctx.fillStyle = '#facc15'; ctx.fillText(text, x + 6, y + 4);
}

/** Capture JPEG thumbnails of frames (with skeleton) from a video blob. */
export async function captureFrames(videoBlob, pose, frames, width = 360) {
  const out = {};
  if (!frames.length) return out;
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(videoBlob);
  await new Promise((r, j) => { v.onloadeddata = r; v.onerror = j; });
  const cv = document.createElement('canvas');
  for (const f of frames) {
    v.currentTime = pose.t[f];
    await new Promise((r) => { v.onseeked = r; setTimeout(r, 4000); });
    // crop around the body
    const xs = [], ys = [];
    for (let j = 0; j < NPTS; j++) { const p = pt(pose, f, j); if (p[2] > 0.3) { xs.push(p[0]); ys.push(p[1]); } }
    let x0 = 0, y0 = 0, x1 = pose.W, y1 = pose.H;
    if (xs.length > 5) {
      const h = Math.max(...ys) - Math.min(...ys), cx = (Math.max(...xs) + Math.min(...xs)) / 2;
      const ww = Math.max(Math.max(...xs) - Math.min(...xs), h * 0.62) * 1.3;
      x0 = Math.max(0, cx - ww / 2); x1 = Math.min(pose.W, cx + ww / 2);
      y0 = Math.max(0, Math.min(...ys) - h * 0.12); y1 = Math.min(pose.H, Math.max(...ys) + h * 0.08);
    }
    const s = width / (x1 - x0);
    cv.width = width; cv.height = Math.round((y1 - y0) * s);
    const ctx = cv.getContext('2d');
    ctx.drawImage(v, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
    ctx.save(); ctx.translate(-x0 * s, -y0 * s);
    drawSkeleton(ctx, pose, f, { scale: s });
    ctx.restore();
    out[f] = cv.toDataURL('image/jpeg', 0.72);
  }
  URL.revokeObjectURL(v.src);
  return out;
}

export async function videoThumb(file) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(file);
  try {
    await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('decode')); setTimeout(() => j(new Error('timeout')), 15000); });
    v.currentTime = Math.min(v.duration * 0.3, 3);
    await new Promise((r) => { v.onseeked = r; setTimeout(r, 3000); });
    const cv = document.createElement('canvas'); const h = 200;
    cv.height = h; cv.width = Math.round(v.videoWidth * h / v.videoHeight);
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    return { url: cv.toDataURL('image/jpeg', 0.7), duration: v.duration, W: v.videoWidth, H: v.videoHeight };
  } catch (e) {
    return { url: null, error: true };
  } finally { URL.revokeObjectURL(v.src); }
}
