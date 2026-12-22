// Biomechanics metrics from 2D keypoints (port of the FormLab Python engine).
// Joint indices (COCO-17 + feet): 0 nose, 5/6 shoulders, 11/12 hips, 13/14 knees, 15/16 ankles, 17/18 heels, 19/20 toes.
import { NPTS } from './const.js';
import { savgol, findPeaks, median, percentile, max, round, fillNaN, isNum } from './signal.js';

export const L = { sh: 5, hip: 11, knee: 13, ank: 15, heel: 17, toe: 19 };
export const R = { sh: 6, hip: 12, knee: 14, ank: 16, heel: 18, toe: 20 };
const VIS = 0.5;

// Pull one segment of a pose track into per-joint arrays, interpolated + smoothed.
export function track(pose, s = 0, e = pose.n, smoothSec = 0.2) {
  const n = e - s, fps = pose.fps;
  const X = [], Y = [], V = [], Z = [];
  const w = Math.max(5, Math.round(fps * smoothSec) | 1);
  for (let j = 0; j < NPTS; j++) {
    const x = new Float64Array(n), y = new Float64Array(n), v = new Float64Array(n), z = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const f = s + i;
      v[i] = pose.vis[f * NPTS + j] || 0;
      const ok = v[i] > 0.05;
      x[i] = ok ? pose.kp[(f * NPTS + j) * 2] : NaN;
      y[i] = ok ? pose.kp[(f * NPTS + j) * 2 + 1] : NaN;
      z[i] = ok ? pose.z[f * NPTS + j] : NaN;
    }
    X.push(smoothSec ? savgol(fillNaN(x), w) : fillNaN(x)); Y.push(smoothSec ? savgol(fillNaN(y), w) : fillNaN(y));
    V.push(v); Z.push(fillNaN(z));
  }
  return { n, fps, X, Y, V, Z, s };
}
const goodMask = (T, joints, thr = VIS) => Array.from({ length: T.n }, (_, i) => joints.every((j) => T.V[j][i] >= thr));
const P = (T, j, i) => [T.X[j][i], T.Y[j][i]];
const mid = (T, a, b, i) => [(T.X[a][i] + T.X[b][i]) / 2, (T.Y[a][i] + T.Y[b][i]) / 2];
function ang(a, b, c) {
  const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9);
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}
const deg = (r) => r * 180 / Math.PI;
const legLen = (T, S) => median(Array.from({ length: T.n }, (_, i) => Math.hypot(T.X[S.hip][i] - T.X[S.ank][i], T.Y[S.hip][i] - T.Y[S.ank][i])));
function facingSign(T, good) {
  const d = []; for (let i = 0; i < T.n; i++) if (good[i]) d.push(T.X[0][i] - (T.X[11][i] + T.X[12][i]) / 2);
  return median(d) > 0 ? 1 : -1;
}
const abs = (k, s) => k.map((i) => i + s); // segment-relative -> absolute frame

// ------------------------------------------------------------------ running, side view
export function runSide(pose, seg) {
  const T = track(pose, seg.start, seg.end, 0.2), fps = T.fps;
  const S = seg.view === 'right' ? R : L;
  const good = goodMask(T, [S.hip, S.knee, S.ank]);
  const face = facingSign(T, good);
  const legl = legLen(T, S);
  const n = T.n;
  const relX = new Float64Array(n), relY = new Float64Array(n), kflex = new Float64Array(n), thigh = new Float64Array(n), trunk = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const hm = mid(T, 11, 12, i), sm = mid(T, 5, 6, i);
    relX[i] = face * (T.X[S.ank][i] - hm[0]) / legl;
    relY[i] = (T.Y[S.ank][i] - hm[1]) / legl;
    kflex[i] = 180 - ang(P(T, S.hip, i), P(T, S.knee, i), P(T, S.ank, i));
    thigh[i] = face * deg(Math.atan2(T.X[S.knee][i] - T.X[S.hip][i], T.Y[S.knee][i] - T.Y[S.hip][i]));
    trunk[i] = face * deg(Math.atan2(sm[0] - hm[0], -(sm[1] - hm[1])));
  }
  const masked = Array.from(relX, (x, i) => (good[i] ? x : -9));
  const pk = findPeaks(masked, { distance: Math.round(fps * 0.45), prominence: 0.2 });
  const lands = [], ahead = [], shank = [], kfIc = [], kfPeak = [], ct = [], strike = [];
  for (const p of pk) {
    if (p + 3 >= n || !good[p]) continue;
    let ref = -Infinity; for (let k = p; k < Math.min(n, p + Math.max(3, Math.round(fps * 0.2))); k++) ref = Math.max(ref, relY[k]);
    let b = p;
    while (b < n - 1 && relY[b + 1] > ref - 0.07 && good[b + 1] && (b - p) < fps * 0.5) b++;
    if (b >= n - 2 || (b - p) < fps * 0.12) continue;
    lands.push(p); ahead.push(relX[p]);
    shank.push(face * deg(Math.atan2(T.X[S.ank][p] - T.X[S.knee][p], T.Y[S.ank][p] - T.Y[S.knee][p])));
    kfIc.push(kflex[p]);
    let pkf = -Infinity; for (let k = p; k <= b; k++) pkf = Math.max(pkf, kflex[k]); kfPeak.push(pkf);
    ct.push((b - p + 1) / fps);
    // foot angle at landing: toe vs heel height (+ = toes up = heel first)
    if (T.V[S.heel][p] > 0.3 && T.V[S.toe][p] > 0.3) {
      const dx = face * (T.X[S.toe][p] - T.X[S.heel][p]), dy = T.Y[S.heel][p] - T.Y[S.toe][p];
      strike.push(deg(Math.atan2(dy, Math.abs(dx) + 1e-6)));
    }
  }
  const ext = Array.from(thigh, (t, i) => (good[i] ? -t : -99));
  const po = findPeaks(ext, { distance: Math.round(fps * 0.45), prominence: 8 }).filter((i) => ext[i] > -50);
  let periods = []; for (let i = 1; i < lands.length; i++) periods.push((lands[i] - lands[i - 1]) / fps);
  periods = periods.filter((p) => p > 0.5 && p < 1.0);
  const goodFrac = good.filter(Boolean).length / n;
  const order = lands.map((p, k) => k).sort((a, b) => ahead[b] - ahead[a]);
  return {
    kind: 'run_side', leg: S === R ? 'R' : 'L',
    strides: lands.length,
    cadence: periods.length >= 4 ? round(120 / median(periods)) : null,
    foot_ahead: round(median(ahead), 2),
    shank_angle: round(median(shank)),
    knee_at_landing: round(median(kfIc)),
    knee_peak_stance: round(median(kfPeak)),
    hip_extension: po.length ? round(median(po.map((i) => ext[i]))) : null,
    foot_strike_angle: strike.length >= 3 ? round(median(strike)) : null,
    contact_time: fps >= 59 ? round(median(ct), 2) : null,
    trunk_lean: round(median(trunk.filter((_, i) => good[i]))),
    tracked: round(goodFrac * 100, 0),
    keyframes: {
      landing: abs(order.slice(0, 3).map((k) => lands[k]), seg.start),
      'push-off': abs([...po].sort((a, b) => ext[b] - ext[a]).slice(0, 3), seg.start),
    },
    series: { knee_flexion: abs(lands, seg.start) },
  };
}

// ------------------------------------------------------------------ running, front / back view
function fppa(T, S, medSign, i) {
  const h = P(T, S.hip, i), k = P(T, S.knee, i), a = P(T, S.ank, i);
  const ax = a[0] - h[0], ay = a[1] - h[1];
  const t = ((k[0] - h[0]) * ax + (k[1] - h[1]) * ay) / (ax * ax + ay * ay + 1e-9);
  const dev = (k[0] - (h[0] + t * ax)) * medSign;
  return Math.sign(dev) * (180 - ang(h, k, a));
}

export function runFrontal(pose, seg, fixed = false) {
  const T = track(pose, seg.start, seg.end, 0.15), fps = T.fps, n = T.n;
  const back = seg.view === 'back', sgn = back ? 1 : -1;
  const good = goodMask(T, [11, 12, 13, 14, 15, 16]);
  const hw = median(Array.from({ length: n }, (_, i) => Math.abs(T.X[11][i] - T.X[12][i])));
  const legl = legLen(T, L);
  const dy = new Float64Array(n), tilt = new Float64Array(n), vR = new Float64Array(n), vL = new Float64Array(n), wR = new Float64Array(n), wL = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const shR = T.Y[16][i] - T.Y[14][i], shL = T.Y[15][i] - T.Y[13][i];
    dy[i] = (shR - shL) / legl;
    tilt[i] = deg(Math.atan2(T.Y[12][i] - T.Y[11][i], Math.abs(T.X[12][i] - T.X[11][i])));
    vR[i] = fppa(T, R, -sgn, i); vL[i] = fppa(T, L, sgn, i);
    const hmx = (T.X[11][i] + T.X[12][i]) / 2;
    wR[i] = (T.X[16][i] - hmx) * sgn / hw; wL[i] = (hmx - T.X[15][i]) * sgn / hw;
  }
  const rs = Array.from(dy, (d, i) => good[i] && d > 0.04), ls = Array.from(dy, (d, i) => good[i] && d < -0.04);
  const st = (x, m, q) => { const v = Array.from(x).filter((_, i) => m[i]); return v.length < 4 ? null : round(q ? percentile(v, q) : median(v), 2); };
  const best = (m, score) => {
    const s = Array.from(score, (v, i) => (m[i] ? v : -1e9));
    return abs(findPeaks(s, { distance: Math.round(fps * 0.4) }).sort((a, b) => s[b] - s[a]).slice(0, 3), seg.start);
  };
  return {
    kind: 'run_frontal', view: seg.view,
    step_width_R: st(wR, rs), step_width_L: st(wL, ls),
    valgus_R: st(vR, rs, 90), valgus_L: st(vL, ls, 90),
    pelvic_drop_R: fixed ? st(tilt.map((x) => -x), rs) : null,
    pelvic_drop_L: fixed ? st(tilt, ls) : null,
    pelvis_reliable: !!fixed,
    tracked: round(good.filter(Boolean).length / n * 100, 0),
    keyframes: { 'R stance': best(rs, dy), 'L stance': best(ls, dy.map((x) => -x)) },
  };
}

// ------------------------------------------------------------------ single-leg squat / step-down (front view)
export function squatTest(pose, seg, leg) {
  const T = track(pose, seg.start, seg.end, 0.25), fps = T.fps, n = T.n;
  const [S, O] = leg === 'R' ? [R, L] : [L, R];
  const med = leg === 'R' ? 1 : -1;
  const good = goodMask(T, [S.hip, S.knee, S.ank, O.hip]);
  const legl = legLen(T, S);
  const y = Array.from({ length: n }, (_, i) => (good[i] ? (T.Y[11][i] + T.Y[12][i]) / 2 : NaN));
  const top = percentile(y, 5);
  const pk = findPeaks(y.map((v) => (isNum(v) ? v : top)), { distance: Math.round(fps * 0.8), prominence: 0.06 * legl });
  const v = new Float64Array(n), drop = new Float64Array(n), lean = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    v[i] = fppa(T, S, med, i);
    drop[i] = deg(Math.atan2(T.Y[O.hip][i] - T.Y[S.hip][i], Math.abs(T.X[11][i] - T.X[12][i]) + 1e-6));
    const hm = mid(T, 11, 12, i), sm = mid(T, 5, 6, i);
    lean[i] = deg(Math.atan2(sm[0] - hm[0], -(sm[1] - hm[1])));
  }
  const tops = y.map((yy, i) => good[i] && yy < top + 0.02 * legl);
  const baseDrop = tops.filter(Boolean).length > 3 ? median(Array.from(drop).filter((_, i) => tops[i])) : 0;
  const baseLean = tops.filter(Boolean).length > 3 ? median(Array.from(lean).filter((_, i) => tops[i])) : 0;
  const reps = pk.map((p) => {
    const a = Math.max(0, p - Math.round(fps * 0.15)), b = Math.min(n, p + Math.round(fps * 0.15) + 1);
    const w = (arr) => Array.from(arr).slice(a, b);
    return { frame: p, depth: (y[p] - top) / legl * 100, valgus: max(w(v)), drop: max(w(drop)) - baseDrop, lean: max(w(lean).map((x) => Math.abs(x - baseLean))) };
  });
  const m = (k) => (reps.length ? round(median(reps.map((r) => r[k]))) : null);
  const worst = [...reps].sort((a, b) => b.valgus - a.valgus).slice(0, 3);
  return {
    kind: 'squat', leg, reps: reps.length, depth: m('depth'), valgus: m('valgus'),
    valgus_worst: reps.length ? round(Math.max(...reps.map((r) => r.valgus))) : null,
    pelvic_drop: m('drop'), trunk_lean: m('lean'),
    tracked: round(good.filter(Boolean).length / n * 100, 0),
    keyframes: { 'deepest / worst rep': abs(worst.map((r) => r.frame), seg.start) },
  };
}

// ------------------------------------------------------------------ single-leg bridge (side view)
export function bridgeTest(pose, seg, leg) {
  const T = track(pose, seg.start, seg.end, 0.25), fps = T.fps, n = T.n;
  const S = leg === 'R' ? R : L;
  const good = goodMask(T, [11, 12, S.knee, 5, 6], 0.3);
  const hipAng = Array.from({ length: n }, (_, i) => ang(mid(T, 5, 6, i), mid(T, 11, 12, i), P(T, S.knee, i)));
  const thighL = median(Array.from({ length: n }, (_, i) => Math.hypot(T.X[S.hip][i] - T.X[S.knee][i], T.Y[S.hip][i] - T.Y[S.knee][i])));
  const y = Array.from({ length: n }, (_, i) => (good[i] ? -(T.Y[11][i] + T.Y[12][i]) / 2 : NaN));
  const low = percentile(y, 5);
  const tops = findPeaks(y.map((v) => (isNum(v) ? v : low)), { distance: Math.round(fps * 0.8), prominence: 0.15 * thighL });
  const angs = tops.map((p) => max(hipAng.slice(Math.max(0, p - 3), p + 4)));
  let hold = null;
  if (tops.length <= 2 && good.filter(Boolean).length > fps) {
    const hi = max(y);
    hold = round(y.filter((v, i) => good[i] && v > hi - 0.08 * thighL).length / fps);
  }
  const fade = angs.length >= 6 ? round(angs[0] - median(angs.slice(-3))) : null;
  const kf = tops.length ? [...tops].sort((a, b) => hipAng[b] - hipAng[a]).slice(0, 3)
    : [hipAng.reduce((bi, v, i) => (good[i] && v > hipAng[bi] ? i : bi), 0)];
  return {
    kind: 'bridge', leg, reps: tops.length, hip_angle: angs.length ? round(median(angs)) : null,
    hip_angle_best: angs.length ? round(Math.max(...angs)) : null, fade, hold_s: hold,
    tracked: round(good.filter(Boolean).length / n * 100, 0),
    keyframes: { 'top of bridge': abs(kf, seg.start) },
  };
}
