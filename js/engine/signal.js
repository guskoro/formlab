// Small numeric toolkit: NaN-aware stats, Savitzky–Golay smoothing, scipy-style find_peaks.

export const isNum = (x) => typeof x === 'number' && !Number.isNaN(x) && Number.isFinite(x);
export const clean = (a) => Array.from(a).filter(isNum);

export function median(a) {
  const b = clean(a).sort((x, y) => x - y);
  if (!b.length) return NaN;
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
export function percentile(a, q) {
  const b = clean(a).sort((x, y) => x - y);
  if (!b.length) return NaN;
  const pos = (b.length - 1) * q / 100, lo = Math.floor(pos), hi = Math.ceil(pos);
  return b[lo] + (b[hi] - b[lo]) * (pos - lo);
}
export const mean = (a) => { const b = clean(a); return b.length ? b.reduce((s, x) => s + x, 0) / b.length : NaN; };
export const max = (a) => { const b = clean(a); return b.length ? Math.max(...b) : NaN; };
export const min = (a) => { const b = clean(a); return b.length ? Math.min(...b) : NaN; };
export const round = (x, nd = 1) => isNum(x) ? Math.round(x * 10 ** nd) / 10 ** nd : null;

// linear interpolation over NaN gaps (edges held)
export function fillNaN(a) {
  const out = Float64Array.from(a);
  const idx = []; for (let i = 0; i < out.length; i++) if (isNum(out[i])) idx.push(i);
  if (!idx.length || idx.length === out.length) return out;
  for (let i = 0; i < out.length; i++) {
    if (isNum(out[i])) continue;
    let k = 0; while (k < idx.length && idx[k] < i) k++;
    if (k === 0) out[i] = out[idx[0]];
    else if (k === idx.length) out[i] = out[idx[idx.length - 1]];
    else { const a0 = idx[k - 1], a1 = idx[k]; out[i] = out[a0] + (out[a1] - out[a0]) * (i - a0) / (a1 - a0); }
  }
  return out;
}

// Savitzky–Golay quadratic smoothing; edges use a polynomial fit on the first/last window.
const sgCache = {};
function polyfitCoef(w, order, at) {
  // returns weights c such that value at offset `at` = sum c_k * y_k, k = 0..w-1 with x = k - (w-1)/2
  const half = (w - 1) / 2, m = order + 1;
  const A = []; for (let k = 0; k < w; k++) { const x = k - half; A.push(Array.from({ length: m }, (_, p) => x ** p)); }
  // (A^T A)^-1 A^T
  const AtA = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => A.reduce((s, r) => s + r[i] * r[j], 0)));
  const inv = invert(AtA);
  const xv = Array.from({ length: m }, (_, p) => at ** p);
  const rowv = Array.from({ length: m }, (_, j) => xv.reduce((s, x, i) => s + x * inv[i][j], 0));
  return A.map((r) => r.reduce((s, x, j) => s + x * rowv[j], 0));
}
function invert(M) {
  const n = M.length, A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    const d = A[i][i]; for (let j = 0; j < 2 * n; j++) A[i][j] /= d;
    for (let r = 0; r < n; r++) if (r !== i) { const f = A[r][i]; for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[i][j]; }
  }
  return A.map((r) => r.slice(n));
}
export function savgol(a, w) {
  w = Math.max(5, w | 1);
  const n = a.length;
  if (n < w + 2) return Float64Array.from(a);
  const key = w;
  if (!sgCache[key]) {
    const half = (w - 1) / 2;
    sgCache[key] = { mid: polyfitCoef(w, 2, 0), edge: Array.from({ length: w }, (_, k) => polyfitCoef(w, 2, k - half)) };
  }
  const { mid, edge } = sgCache[key], half = (w - 1) / 2;
  const nanMask = Array.from(a, (x) => !isNum(x));
  const y = Array.from(a, (x) => (isNum(x) ? x : 0));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let c, s0;
    if (i < half) { c = edge[i]; s0 = 0; } else if (i >= n - half) { c = edge[i - (n - w)]; s0 = n - w; } else { c = mid; s0 = i - half; }
    let s = 0; for (let k = 0; k < w; k++) s += c[k] * y[s0 + k];
    out[i] = nanMask[i] ? NaN : s;
  }
  return out;
}

// scipy.signal.find_peaks subset: distance (priority by height) then prominence.
export function findPeaks(x, { distance = 1, prominence = 0 } = {}) {
  const n = x.length;
  let peaks = [];
  for (let i = 1; i < n - 1; i++) {
    if (x[i - 1] < x[i]) {
      let j = i; while (j + 1 < n && x[j + 1] === x[i]) j++;
      if (j + 1 < n && x[j + 1] < x[i]) peaks.push(Math.floor((i + j) / 2));
      i = j;
    }
  }
  if (distance > 1 && peaks.length) {
    const keep = new Array(peaks.length).fill(true);
    const order = peaks.map((p, k) => k).sort((a, b) => x[peaks[b]] - x[peaks[a]]);
    for (const k of order) {
      if (!keep[k]) continue;
      for (let j = k - 1; j >= 0 && peaks[k] - peaks[j] < distance; j--) keep[j] = false;
      for (let j = k + 1; j < peaks.length && peaks[j] - peaks[k] < distance; j++) keep[j] = false;
    }
    peaks = peaks.filter((_, k) => keep[k]);
  }
  if (prominence > 0) {
    peaks = peaks.filter((p) => {
      let lmin = x[p]; for (let i = p - 1; i >= 0 && x[i] <= x[p]; i--) lmin = Math.min(lmin, x[i]);
      let rmin = x[p]; for (let i = p + 1; i < n && x[i] <= x[p]; i++) rmin = Math.min(rmin, x[i]);
      return x[p] - Math.max(lmin, rmin) >= prominence;
    });
  }
  return peaks;
}
