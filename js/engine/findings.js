// Metrics -> findings: what we saw -> weak point -> related injuries -> fixes.
// Thresholds are practical screening cut-offs from running-biomechanics / physio literature.
// They flag RISK PATTERNS, not diagnoses. Every finding carries `refs` (clip + frame) so a human can check it.

export const EXERCISES = {
  two_tracks: ['"Two tracks" drill', 'Run along a painted line with each foot landing on its own side of it, never on it', '4 × 1 min inside easy runs, 3×/week'],
  cadence: ['Cadence +5%', 'Set a watch cadence alert or metronome ~5% above your current cadence; shorter, quicker steps', 'Every easy run for 4 weeks, then re-test'],
  side_plank: ['Side plank + top-leg lift', 'Straight line from head to feet, lift the top leg slowly', '3 × 30 s per side, 3×/week'],
  lateral_walk: ['Banded lateral walk', 'Band above the knees, half squat, toes forward, slow steps', '3 × 12 steps each way, 3×/week'],
  clamshell: ['Banded clamshell', 'Heels together, open the top knee without rolling the pelvis back', '3 × 15 per side'],
  sl_bridge: ['Single-leg glute bridge', 'Drive through the heel, squeeze the glute at the top, pelvis level', '3 × 10 per side; weaker side first + 1 extra set'],
  couch_stretch: ['Couch stretch (hip flexor)', 'Back knee on the floor, foot up a wall/sofa, squeeze the glute, no back arch', '2 × 60 s tighter side, 1 × 60 s other side, daily + before runs'],
  step_down: ['Slow step-down', '15–20 cm step, 3-second lowering, knee over the 2nd toe, pelvis level', '3 × 8 per side; weaker side + 1 extra set'],
  spanish_squat: ['Spanish squat (band)', 'Band behind the knees anchored in front, sit back with vertical shins', '5 × 45 s holds, 3×/week'],
  split_squat: ['Dumbbell Bulgarian split squat', 'Rear foot on a bench, front knee tracks over the toes', '3 × 8 per side; weaker side + 1 extra set'],
  sl_rdl: ['Single-leg RDL (kettlebell)', 'Hinge at the hip, pelvis square to the floor', '3 × 8 per side'],
  a_skips: ['A-skips + strides', 'Quick feet landing under the hips; then relaxed strides', '4 × 20 m A-skips + 4 × 20 s strides, 2×/week'],
  calf: ['Calf + soleus raises', 'Single-leg off a step, slow; bent-knee version for the soleus', '3 × 15 each version per side, 3×/week'],
  lean_cue: ['"Tall, lean from the ankles" cue', 'Slight whole-body lean forward from the ankles, not the waist', 'Practise on strides and the last 2 km of easy runs'],
  warmup: ['5-min glute warm-up', 'Leg swings, glute bridges, lateral walks before every run', 'Every run'],
  foot: ['Short-foot + toe yoga', 'Dome the arch without curling the toes; lift big toe / small toes separately', '3 × 30 s holds + 3 × 10 toe yoga, daily'],
};

export const SEV_ORDER = { high: 0, medium: 1, low: 2, good: 3 };
export const PENALTY = { high: 15, medium: 8, low: 3, good: 0 };
const SIDE = { R: 'right', L: 'left' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const phaseLabel = (ph) => ({ before: 'first km', after: 'last km', single: 'run' }[ph] || ph);
const f0 = (x) => (x == null ? '–' : Math.round(x)), f2 = (x) => (x == null ? '–' : x.toFixed(2));

function F(id, severity, title, seen, why, weak, injuries, fixes, refs = [], confidence = 'medium', metric = null) {
  return { id, severity, title, seen, why, weak, injuries, fixes, refs, confidence, metric };
}
const ref = (m, label, which) => {
  if (!m || !m._clip) return [];
  const kf = m.keyframes || {};
  const keys = which ? [which] : Object.keys(kf);
  return keys.flatMap((k) => (kf[k] || []).slice(0, 2).map((frame) => ({ clip: m._clip, frame, label: `${label}${k ? ' · ' + k : ''}` })));
};

/** session = {runSide:{phase:{leg:m}}, runFront:{phase:m}, tests:{test:{leg:m}}} — every m has _clip */
export function buildFindings(session) {
  const out = [];
  const rs = session.runSide || {}, rf = session.runFront || {}, tests = session.tests || {};
  const phases = ['before', 'single', 'after'].filter((p) => rs[p] || rf[p]);
  const first = phases[0];

  // step width
  const widths = [];
  for (const [ph, m] of Object.entries(rf)) for (const leg of 'RL') {
    const w = m[`step_width_${leg}`]; if (w != null) widths.push([w, leg, ph, m]);
  }
  if (widths.length) {
    widths.sort((a, b) => a[0] - b[0]);
    const [w, leg, ph, m] = widths[0];
    const sev = w < 0.12 ? 'high' : w < 0.3 ? 'medium' : null;  // calibrated for MediaPipe hip points
    if (sev) out.push(F('narrow_step', sev, 'Feet land on one line (narrow step)',
      `${cap(SIDE[leg])} foot lands ${w.toFixed(2)} hip-widths from your midline (target ≥ 0.35; 0 = right under the spine, < 0 = crossing over).`,
      'A tightrope-style landing pulls the thigh inward every step, loading the IT band and the outer hip.',
      'Hip abductors / external rotators (glute medius)', ['IT band syndrome', 'Outer hip / glute pain', 'Shin splints & tibial stress'],
      ['two_tracks', 'cadence', 'side_plank', 'lateral_walk'], ref(m, `${m.view} view`, `${leg} stance`), 'medium',
      { key: 'step_width', value: w, target: '≥ 0.35' }));
    else out.push(F('step_ok', 'good', 'Healthy step width', `Feet land ${w.toFixed(2)}+ hip-widths from the midline.`, '', '', [], [], ref(m, `${m.view} view`)));
  }

  // side view, per leg
  for (const leg of 'RL') {
    const m = rs[first]?.[leg]; if (!m) continue;
    const sa = m.shank_angle, fa = m.foot_ahead;
    if ((sa != null && sa > 7) || (fa != null && sa != null && fa > 0.35 && sa > 3)) out.push(F(`overstride_${leg}`, 'medium', `Reaching stride (${SIDE[leg]} leg)`,
      `At landing the ${SIDE[leg]} shin tilts ${sa > 0 ? '+' : ''}${f0(sa)}° (ankle ahead of knee) and the foot lands ${f2(fa)} leg-lengths ahead of the hip (targets: ≤ 5°, ≤ 0.25).`,
      'Landing in front of the body acts like a brake and sends more shock to the knee and shin.',
      'Stride pattern (often low cadence), not a single muscle', ["Runner's knee (patellofemoral pain)", 'Shin splints', 'Hamstring strain'],
      ['cadence', 'a_skips'], ref(m, `${SIDE[leg]} side`, 'landing'), 'medium', { key: 'shank_angle', value: sa, target: '≤ 5°' }));
    const kl = m.knee_at_landing;
    if (kl != null && kl < 12) out.push(F(`stiff_landing_${leg}`, 'medium', `Straight-knee landing (${SIDE[leg]})`,
      `Knee bent only ${f0(kl)}° at landing (typical 15–30°).`, 'A straight knee at touchdown absorbs less shock; the load goes into bone and joint instead.',
      'Eccentric quad and calf capacity', ['Tibial / bone stress', 'Knee pain', 'Heel pain'], ['cadence', 'step_down', 'calf'],
      ref(m, `${SIDE[leg]} side`, 'landing'), 'medium', { key: 'knee_at_landing', value: kl, target: '15–30°' }));
    const kp = m.knee_peak_stance;
    if (kp != null && kp < 38) out.push(F(`low_knee_${leg}`, 'low', `Stiff support leg (${SIDE[leg]})`,
      `Knee bends only ${f0(kp)}° while loaded (typical 40–50° at easy pace).`, 'Little knee bend usually means the quad is not absorbing load.',
      'Quadriceps (eccentric strength)', ['Patellofemoral pain', 'Bone stress'], ['spanish_squat', 'step_down'], ref(m, `${SIDE[leg]} side`, 'landing'), 'medium'));
    const fs = m.foot_strike_angle;
    if (fs != null && fs > 15) out.push(F(`heel_strike_${leg}`, 'low', `Heel-first landing (${SIDE[leg]})`,
      `Toes point ${f0(fs)}° up at touchdown (heel strike). Combined with a reaching stride this raises impact.`,
      'Heel striking itself is common and fine in shoes; with barefoot or sandal running it needs the foot to land closer under the body.',
      'Foot & calf strength, stride length', ['Heel pain', 'Shin splints'], ['cadence', 'foot', 'calf'], ref(m, `${SIDE[leg]} side`, 'landing'), 'low'));
  }
  // left vs right, side view
  for (const ph of phases) {
    const mR = rs[ph]?.R, mL = rs[ph]?.L; if (!(mR && mL)) continue;
    let a = mR.knee_peak_stance, b = mL.knee_peak_stance;
    if (a != null && b != null && Math.abs(a - b) >= 6) {
      const lo = a < b ? 'R' : 'L';
      out.push(F(`knee_asym_${ph}`, 'medium', `${cap(SIDE[lo])} knee bends less under load`,
        `Peak stance knee bend R ${f0(a)}° vs L ${f0(b)}° (${phaseLabel(ph)}).`,
        'Bending less on one side is a classic sign of protecting a weaker quad (common after ACL surgery).',
        `${cap(SIDE[lo])} quadriceps`, ['Patellofemoral pain', 'Overload of the other leg'], ['spanish_squat', 'step_down', 'split_squat'],
        [...ref(mR, 'right side', 'landing'), ...ref(mL, 'left side', 'landing')], 'medium'));
    }
    a = mR.hip_extension; b = mL.hip_extension;
    if (a != null && b != null && Math.abs(a - b) >= 4) {
      const lo = a < b ? 'R' : 'L';
      out.push(F(`hipext_asym_${ph}`, 'medium', `Less hip extension on the ${SIDE[lo]} (${phaseLabel(ph)})`,
        `Thigh reaches ${f0(a)}° (R) vs ${f0(b)}° (L) behind vertical at push-off.`,
        "When the hip can't extend, the lower back arches to make up for it.",
        `${cap(SIDE[lo])} hip flexor tightness / slow glute activation`, ['Low back pain', 'Hamstring strain', 'Hip flexor strain'],
        ['couch_stretch', 'sl_bridge', 'warmup'], [...ref(mR, 'right side', 'push-off'), ...ref(mL, 'left side', 'push-off')], 'medium'));
    }
  }
  const asymHip = out.some((f) => f.id.startsWith('hipext_asym'));
  for (const leg of 'RL') {
    const m = rs[first]?.[leg], he = m?.hip_extension;
    if (he != null && he < 10 && !asymHip) out.push(F(`hipext_low_${leg}`, 'medium', `Limited hip extension (${SIDE[leg]})`,
      `Thigh only ${f0(he)}° behind vertical at push-off (typical ≥ 12° at easy pace).`, 'Short push-off and more work for the lower back.',
      'Hip flexor length, glute max', ['Low back pain'], ['couch_stretch', 'sl_bridge'], ref(m, `${SIDE[leg]} side`, 'push-off'), 'medium'));
  }
  const cads = Object.values(rs).flatMap((x) => Object.values(x).map((m) => m.cadence)).filter((c) => c != null).sort((a, b) => a - b);
  if (cads.length) {
    const c = cads[Math.floor(cads.length / 2)];
    if (c < 166) out.push(F('low_cadence', 'low', 'Low cadence', `About ${f0(c)} steps/min (±5% at 30 fps).`,
      'Fewer, longer steps raise landing forces; +5% is a well-tested way to cut knee load.', '', ['Patellofemoral pain', 'Shin splints'], ['cadence'], [], 'low'));
  }
  const tl = Object.values(rs).flatMap((x) => Object.values(x).map((m) => m.trunk_lean)).filter((c) => c != null);
  if (tl.length && Math.min(...tl) < -2) out.push(F('lean_back', 'low', 'Upright / slightly leaning back',
    `Trunk angle ${Math.round(Math.min(...tl))}° (a slight forward lean of 2–8° is typical).`, 'Leaning back tends to push the foot out in front and adds braking.', '', [], ['lean_cue'], [], 'low'));

  // frontal running
  for (const [ph, m] of Object.entries(rf)) for (const leg of 'RL') {
    const v = m[`valgus_${leg}`];
    if (v != null && v >= 8) out.push(F(`run_valgus_${leg}_${ph}`, v >= 12 ? 'high' : 'medium', `${cap(SIDE[leg])} knee drifts inward while running`,
      `Frontal knee angle up to ${f0(v)}° (${phaseLabel(ph)}; target < 8°).`, 'The knee collapsing inward twists the kneecap track and strains the IT band.',
      'Glute medius / max, foot control', ['Patellofemoral pain', 'ITBS', 'ACL re-injury risk'], ['step_down', 'side_plank', 'clamshell'],
      ref(m, `${m.view} view`, `${leg} stance`), 'medium'));
    const pd = m[`pelvic_drop_${leg}`];
    if (pd != null && pd >= 6) out.push(F(`run_drop_${leg}_${ph}`, pd >= 8 ? 'high' : 'medium', `Hip drops when standing on the ${SIDE[leg]} leg`,
      `Opposite hip drops ${f0(pd)}° (${phaseLabel(ph)}; target < 5°).`, 'Weak hip stabilisers let the pelvis sag, loading the outer hip and knee.',
      `${cap(SIDE[leg])} glute medius`, ['ITBS', 'Hip pain', 'Low back pain'], ['side_plank', 'lateral_walk', 'step_down'],
      ref(m, `${m.view} view`, `${leg} stance`), 'medium'));
  }

  // fatigue
  if (rs.before && rs.after) {
    const notes = [], refs = [];
    for (const leg of 'RL') {
      const b = rs.before[leg], a = rs.after[leg]; if (!(a && b)) continue;
      for (const [k, lab, thr] of [['hip_extension', 'hip extension', -4], ['knee_peak_stance', 'knee bend under load', -5]]) {
        if (a[k] != null && b[k] != null && a[k] - b[k] <= thr) { notes.push(`${SIDE[leg]} ${lab} ${f0(b[k])}° → ${f0(a[k])}°`); refs.push(...ref(a, `${SIDE[leg]} side, last km`)); }
      }
    }
    if (notes.length) out.push(F('fatigue', 'medium', 'Form fades when tired', notes.join('; ') + '.',
      'Late-run changes show which muscles run out first: that is where endurance strength is needed.', 'Muscular endurance of the listed area',
      ['Late-race overuse injuries'], ['sl_bridge', 'step_down'], refs, 'medium'));
    else out.push(F('fatigue_ok', 'good', 'Form holds up when tired', 'No meaningful drop in hip extension or knee bend between the first and the last km.', '', '', [], []));
  }

  // strength tests
  for (const t of ['sls', 'stepdown']) {
    const legs = tests[t] || {}, tname = t === 'sls' ? 'single-leg squat' : 'step-down';
    for (const [leg, m] of Object.entries(legs)) {
      const v = m.valgus;
      if (v != null && v >= 10) out.push(F(`${t}_valgus_${leg}`, v >= 15 ? 'high' : 'medium', `${cap(SIDE[leg])} knee caves in on the ${tname}`,
        `Knee angle ${f0(v)}° inward at the bottom (worst rep ${f0(m.valgus_worst ?? v)}°; target < 10°).`,
        'Dynamic knee valgus is the main movement pattern linked to knee pain and ACL injury.', `${cap(SIDE[leg])} glute medius / max and quad control`,
        ['Patellofemoral pain', 'ITBS', 'ACL re-injury'], ['step_down', 'side_plank', 'clamshell', 'split_squat'], ref(m, `${tname} ${SIDE[leg]}`), 'high'));
      if (m.pelvic_drop != null && m.pelvic_drop >= 5) out.push(F(`${t}_drop_${leg}`, 'medium', `Pelvis drops on the ${SIDE[leg]}-leg ${tname}`,
        `Free-side hip drops ${f0(m.pelvic_drop)}° (target < 5°).`, 'Hip stabilisers not holding the pelvis level.', `${cap(SIDE[leg])} glute medius`,
        ['ITBS', 'Hip pain', 'Low back pain'], ['side_plank', 'lateral_walk'], ref(m, `${tname} ${SIDE[leg]}`), 'high'));
      if (m.trunk_lean != null && m.trunk_lean >= 10) out.push(F(`${t}_lean_${leg}`, 'medium', `Trunk leans sideways on the ${SIDE[leg]}-leg ${tname}`,
        `Trunk shifts ${f0(m.trunk_lean)}° sideways (target < 10°).`, "Leaning over the leg is the body's shortcut around weak hip abductors.",
        `${cap(SIDE[leg])} hip abductors, core`, ['Low back pain', 'Hip pain'], ['side_plank', 'sl_rdl'], ref(m, `${tname} ${SIDE[leg]}`), 'high'));
    }
    if (legs.R && legs.L) {
      const a = legs.R.depth, b = legs.L.depth;
      if (a && b) {
        const lsi = Math.min(a, b) / Math.max(a, b) * 100, lo = a < b ? 'R' : 'L';
        if (lsi < 90) out.push(F(`${t}_lsi`, lsi < 80 ? 'high' : 'medium', `${cap(SIDE[lo])} leg is weaker on the ${tname}`,
          `Depth R ${f0(a)} vs L ${f0(b)} (% leg length) → symmetry ${f0(lsi)}% (target ≥ 90%).`,
          'Going less deep on one side is the clearest home sign of a strength deficit.', `${cap(SIDE[lo])} quadriceps & glutes`,
          ['Overload of the other leg', 'Patellofemoral pain'], ['split_squat', 'step_down', 'spanish_squat'], [...ref(legs.R, tname + ' right'), ...ref(legs.L, tname + ' left')], 'high'));
        else out.push(F(`${t}_lsi_ok`, 'good', `${cap(tname)} depth is symmetric`, `Symmetry ${f0(lsi)}% (R ${f0(a)} / L ${f0(b)}).`, '', '', [], []));
      }
      const va = legs.R.valgus, vb = legs.L.valgus;
      if (va != null && vb != null && Math.abs(va - vb) >= 5) {
        const lo = va > vb ? 'R' : 'L';
        out.push(F(`${t}_valgus_asym`, 'medium', `${cap(SIDE[lo])} knee control is worse than the other side`,
          `Inward knee angle R ${f0(va)}° vs L ${f0(vb)}° on the ${tname}.`, '', `${cap(SIDE[lo])} hip & quad control`,
          ['Patellofemoral pain', 'ITBS'], ['step_down', 'clamshell'], [...ref(legs.R, tname + ' right'), ...ref(legs.L, tname + ' left')], 'high'));
      }
    }
  }
  const br = tests.bridge || {};
  for (const [leg, m] of Object.entries(br)) {
    const a = m.hip_angle;
    if (a != null && a < 165) out.push(F(`bridge_low_${leg}`, a < 155 ? 'high' : 'medium', `${cap(SIDE[leg])}-leg bridge doesn't reach full hip extension`,
      `Shoulder-hip-knee angle ${f0(a)}° at the top (target ≥ 170°, a straight line).`,
      "The glute can't finish hip extension, so the hamstrings and lower back take over.", `${cap(SIDE[leg])} glute max`,
      ['Low back pain', 'Hamstring strain'], ['sl_bridge', 'couch_stretch', 'sl_rdl'], ref(m, `bridge ${SIDE[leg]}`), 'high'));
    if (m.fade != null && m.fade >= 8) out.push(F(`bridge_fade_${leg}`, 'medium', `${cap(SIDE[leg])} glute tires quickly`,
      `Bridge height drops ${f0(m.fade)}° from the first to the last reps.`, '', `${cap(SIDE[leg])} glute endurance`, ['Late-run form breakdown'], ['sl_bridge'], ref(m, `bridge ${SIDE[leg]}`), 'high'));
  }
  if (br.R && br.L) {
    const a = br.R.hip_angle, b = br.L.hip_angle;
    if (a != null && b != null && Math.abs(a - b) >= 7) {
      const lo = a < b ? 'R' : 'L';
      out.push(F('bridge_asym', 'medium', `${cap(SIDE[lo])} glute bridge is weaker`, `Top hip angle R ${f0(a)}° vs L ${f0(b)}°.`, '',
        `${cap(SIDE[lo])} glute max`, ['Low back pain'], ['sl_bridge', 'sl_rdl'], [...ref(br.R, 'bridge right'), ...ref(br.L, 'bridge left')], 'high'));
    }
  }
  out.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
  return out;
}

export function exercisePlan(findings) {
  const seen = new Set(), out = [];
  for (const f of findings) for (const e of f.fixes) {
    if (seen.has(e)) continue;
    seen.add(e);
    out.push({ id: e, name: EXERCISES[e][0], how: EXERCISES[e][1], dose: EXERCISES[e][2], forTitle: f.title });
  }
  return out;
}

// Simple, explainable score: start at 100, subtract per open finding. Doctor-rejected findings don't count.
export function formScore(findings, review = {}) {
  let s = 100;
  for (const f of findings) if (review[f.id]?.status !== 'disagree') s -= PENALTY[f.severity];
  return Math.max(0, s);
}
export const grade = (s) => (s >= 85 ? 'Excellent' : s >= 70 ? 'Good' : s >= 55 ? 'Fair' : 'Needs work');
