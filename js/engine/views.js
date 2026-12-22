// Camera-view detection per frame and splitting one video into view segments.
// Works for a single-view clip (one segment) and for one video that shows several sides (e.g. back → right → front → left).
import { NPTS } from './const.js';
import { median } from './signal.js';

export const VIEW_LABEL = { left: 'Left side', right: 'Right side', back: 'From behind', front: 'From the front' };

export function frameFeatures(pose, i) {
  const X = (j) => pose.kp[(i * NPTS + j) * 2], Y = (j) => pose.kp[(i * NPTS + j) * 2 + 1];
  const Z = (j) => pose.z[i * NPTS + j], V = (j) => pose.vis[i * NPTS + j];
  if (!(V(11) > 0.5 && V(12) > 0.5 && (V(5) > 0.5 || V(6) > 0.5))) return null;
  const sm = [(X(5) + X(6)) / 2, (Y(5) + Y(6)) / 2], hm = [(X(11) + X(12)) / 2, (Y(11) + Y(12)) / 2];
  const torso = Math.hypot(sm[0] - hm[0], sm[1] - hm[1]) || 1;
  return {
    ratio: Math.abs(X(5) - X(6)) / torso,
    facing: X(0) - hm[0] > 0 ? 1 : -1,
    noseZ: (Z(0) - (Z(11) + Z(12)) / 2) / torso,     // < 0: face toward the camera
    order: X(5) - X(6) > 0 ? 1 : -1,                  // person's left shoulder on image right -> front
  };
}

export const SIDE_RATIO = 0.42;

export function frameView(ft) {
  if (!ft) return null;
  if (ft.ratio < SIDE_RATIO) return ft.facing > 0 ? 'right' : 'left';
  // front vs back: nose depth is the strongest cue, shoulder order breaks ties
  const s = -ft.noseZ * 2 + ft.order * 0.5;
  return s > 0 ? 'front' : 'back';
}

/** Split a pose track into segments of one steady camera view. */
export function segmentViews(pose, { minSec = 2.0 } = {}) {
  const n = pose.n, fps = pose.fps;
  const raw = Array.from({ length: n }, (_, i) => frameView(frameFeatures(pose, i)));
  // majority vote in a sliding 1-second window
  const w = Math.max(3, Math.round(fps * 0.5));
  const lab = raw.map((_, i) => {
    const c = {};
    for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) if (raw[k]) c[raw[k]] = (c[raw[k]] || 0) + 1;
    let best = null, bv = 0; for (const [k, v] of Object.entries(c)) if (v > bv) { best = k; bv = v; }
    return bv >= w ? best : null;
  });
  const segs = [];
  let s = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || lab[i] !== lab[s]) {
      if (lab[s] && (i - s) / fps >= minSec) segs.push({ view: lab[s], start: s, end: i });
      s = i;
    }
  }
  // merge neighbours with the same view separated by a short gap
  const merged = [];
  for (const g of segs) {
    const p = merged[merged.length - 1];
    if (p && p.view === g.view && (g.start - p.end) / fps < 1.0) p.end = g.end; else merged.push({ ...g });
  }
  return merged.map((g, k) => ({ ...g, id: `s${k}`, auto: true, seconds: +((g.end - g.start) / fps).toFixed(1) }));
}

/** Whole usable range of a clip (for strength tests filmed from one spot). */
export function wholeRange(pose) {
  let s = 0, e = pose.n;
  const ok = (i) => pose.vis[i * NPTS + 11] > 0.5 && pose.vis[i * NPTS + 12] > 0.5;
  while (s < e && !ok(s)) s++;
  while (e > s && !ok(e - 1)) e--;
  const views = [];
  for (let i = s; i < e; i += 3) { const v = frameView(frameFeatures(pose, i)); if (v) views.push(v); }
  const c = {}; views.forEach((v) => (c[v] = (c[v] || 0) + 1));
  const view = Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || 'front';
  return { id: 's0', view, start: s, end: e, auto: true, seconds: +((e - s) / pose.fps).toFixed(1) };
}

export function dominantView(pose, seg) {
  const c = {};
  for (let i = seg.start; i < seg.end; i += 2) { const v = frameView(frameFeatures(pose, i)); if (v) c[v] = (c[v] || 0) + 1; }
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}
export { median };
