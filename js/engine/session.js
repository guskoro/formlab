// Turns analysed clips into one session: metrics per segment -> grouped -> findings.
import { runSide, runFrontal, squatTest, bridgeTest } from './metrics.js';
import { buildFindings, exercisePlan, formScore } from './findings.js';
import { segmentViews, wholeRange } from './views.js';

export const TESTS = { run: 'Running', sls: 'Single-leg squat', stepdown: 'Step-down', bridge: 'Single-leg bridge' };

/** Default segments for a freshly tracked clip. */
export function autoSegments(clip, pose) {
  if (clip.test === 'run') {
    const segs = segmentViews(pose);
    return segs.length ? segs : [wholeRange(pose)];
  }
  return [wholeRange(pose)];
}

export function measureSegment(clip, pose, seg) {
  if (seg.skip) return null;
  if (clip.test === 'run') {
    return seg.view === 'left' || seg.view === 'right' ? runSide(pose, seg) : runFrontal(pose, seg, clip.fixed);
  }
  if (!clip.leg) return null;
  if (clip.test === 'bridge') return bridgeTest(pose, seg, clip.leg);
  return squatTest(pose, seg, clip.leg);
}

/** clips: [{id, test, phase, leg, fixed, segments:[{..., metrics}]}] */
export function assemble(clips, review = {}) {
  const runSide = {}, runFront = {}, frontViews = [], tests = {};
  const better = (a, b, k) => !a || (b[k] ?? 0) > (a[k] ?? 0);
  for (const c of clips) for (const s of c.segments || []) {
    const m = s.metrics; if (!m) continue;
    const mm = { ...m, _clip: c.id, _seg: s.id };
    if (c.test === 'run') {
      const ph = c.phase || 'single';
      if (m.kind === 'run_side') {
        runSide[ph] = runSide[ph] || {};
        if (better(runSide[ph][m.leg], m, 'strides')) runSide[ph][m.leg] = mm;
      } else {
        frontViews.push({ view: s.view, phase: ph, m: mm });
        const cur = runFront[ph];
        if (!cur || (s.view === 'back' && cur.view !== 'back') || (s.view === cur.view && (m.tracked ?? 0) > (cur.tracked ?? 0))) runFront[ph] = mm;
      }
    } else if (c.leg) {
      tests[c.test] = tests[c.test] || {};
      tests[c.test][c.leg] = mm;
    }
  }
  const order = ['before', 'single', 'after'];
  frontViews.sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase) || (a.view !== 'back') - (b.view !== 'back'));
  const session = { runSide, runFront, frontViews, tests };
  const findings = buildFindings(session);
  return { ...session, findings, plan: exercisePlan(findings), score: formScore(findings, review) };
}

/** Flat numbers for history charts. */
export function summary(a) {
  const s = { score: a.score };
  const first = ['before', 'single', 'after'].find((p) => a.runSide[p]);
  if (first) {
    for (const [leg, m] of Object.entries(a.runSide[first])) for (const k of ['hip_extension', 'knee_peak_stance', 'shank_angle', 'knee_at_landing']) s[`${k}_${leg}`] = m[k];
    const c = Object.values(a.runSide[first]).map((m) => m.cadence).filter((x) => x != null);
    s.cadence = c.length ? Math.round(c.reduce((x, y) => x + y, 0) / c.length) : null;
  }
  const ff = ['before', 'single', 'after'].find((p) => a.runFront[p]);
  if (ff) for (const leg of 'RL') for (const k of ['step_width', 'valgus', 'pelvic_drop']) s[`${k}_${leg}`] = a.runFront[ff][`${k}_${leg}`];
  for (const [t, legs] of Object.entries(a.tests)) for (const [leg, m] of Object.entries(legs))
    for (const k of ['valgus', 'depth', 'pelvic_drop', 'trunk_lean', 'hip_angle']) if (k in m) s[`${t}_${k}_${leg}`] = m[k];
  return s;
}
