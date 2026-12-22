// InBody-style one-page assessment sheet (screen + A4 print).
import { EXERCISES, SEV_ORDER, phaseLabel, grade, formScore } from './engine/findings.js';
import { TESTS } from './engine/session.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, nd = 0) => (v == null ? '–' : Number(v).toFixed(nd));

// Normal ranges for the bar charts: [axis min, axis max, normal lo, normal hi]
export const RANGES = {
  cadence: { label: 'Cadence', unit: 'spm', r: [140, 200, 166, 185], nd: 0 },
  foot_ahead: { label: 'Landing distance ahead of hip', unit: '×leg', r: [0, 0.5, 0.08, 0.25], nd: 2 },
  shank_angle: { label: 'Shin angle at landing', unit: '°', r: [-10, 20, -5, 5], nd: 0 },
  knee_at_landing: { label: 'Knee bend at landing', unit: '°', r: [0, 40, 15, 30], nd: 0 },
  knee_peak_stance: { label: 'Knee bend under load', unit: '°', r: [20, 60, 38, 50], nd: 0 },
  hip_extension: { label: 'Hip extension at push-off', unit: '°', r: [0, 30, 12, 25], nd: 0 },
  trunk_lean: { label: 'Trunk lean (forward +)', unit: '°', r: [-10, 20, 2, 8], nd: 0 },
  step_width: { label: 'Step width (hip-widths)', unit: '', r: [-0.3, 1.1, 0.35, 0.9], nd: 2 },
  valgus: { label: 'Knee inward angle (running)', unit: '°', r: [-5, 20, -5, 8], nd: 0 },
};

function bar(key, vals) {
  const R = RANGES[key]; const [a, b, lo, hi] = R.r;
  const pos = (v) => Math.max(0, Math.min(100, ((v - a) / (b - a)) * 100));
  const markers = vals.filter((x) => x.v != null).map((x) =>
    `<span class="mk ${x.side}" style="left:${pos(x.v)}%" title="${x.side === 'R' ? 'Right' : x.side === 'L' ? 'Left' : ''} ${fmt(x.v, R.nd)}">${x.side === 'M' ? '' : x.side}</span>`).join('');
  const status = vals.filter((x) => x.v != null).map((x) => (x.v < lo ? 'under' : x.v > hi ? 'over' : 'normal'));
  const txt = vals.filter((x) => x.v != null).map((x) => `${x.side !== 'M' ? x.side + ' ' : ''}${fmt(x.v, R.nd)}`).join(' · ');
  return `<tr><td class="ml">${R.label}</td>
    <td class="bar"><div class="track"><div class="nz" style="left:${pos(lo)}%;width:${pos(hi) - pos(lo)}%"></div>${markers}</div></td>
    <td class="mv ${status.includes('under') || status.includes('over') ? 'off' : ''}">${txt || '–'}${R.unit && txt ? ' ' + R.unit : ''}</td></tr>`;
}

function balanceRow(label, r, l, unit = '°', higherBetter = true) {
  if (r == null || l == null) return '';
  const mx = Math.max(Math.abs(r), Math.abs(l), 1e-6);
  const sym = Math.round(Math.min(Math.abs(r), Math.abs(l)) / mx * 100);
  const weak = higherBetter ? (r < l ? 'R' : 'L') : (r > l ? 'R' : 'L');
  return `<tr><td class="ml">${label}</td>
    <td class="bl"><div class="half l"><i style="width:${Math.abs(l) / mx * 100}%" class="${weak === 'L' && sym < 90 ? 'weak' : ''}"></i></div><b>${fmt(l, unit ? 0 : 2)}</b></td>
    <td class="bl"><b>${fmt(r, unit ? 0 : 2)}</b><div class="half r"><i style="width:${Math.abs(r) / mx * 100}%" class="${weak === 'R' && sym < 90 ? 'weak' : ''}"></i></div></td>
    <td class="sym ${sym < 90 ? 'off' : ''}">${sym}%</td></tr>`;
}

function trend(history) {
  const pts = history.filter((h) => h.score != null);
  if (pts.length < 2) return '<div class="muted small">Trend appears from the second assessment.</div>';
  const W = 260, H = 70, P = 8;
  const x = (k) => P + (W - 2 * P) * k / (pts.length - 1), y = (v) => H - P - (H - 2 * P) * v / 100;
  return `<svg viewBox="0 0 ${W} ${H + 14}" width="100%"><polyline fill="none" stroke="#111" stroke-width="2" points="${pts.map((p, k) => `${x(k)},${y(p.score)}`).join(' ')}"/>
    ${pts.map((p, k) => `<circle cx="${x(k)}" cy="${y(p.score)}" r="3"/><text x="${x(k)}" y="${y(p.score) - 6}" font-size="9" text-anchor="middle">${p.score}</text><text x="${x(k)}" y="${H + 12}" font-size="8" text-anchor="middle" fill="#666">${p.date.slice(5)}</text>`).join('')}</svg>`;
}

const age = (a, date) => (a.birthYear ? new Date(date).getFullYear() - a.birthYear : null);

export function renderSheet(athlete, session, history = []) {
  const res = session.result || {}; const rev = session.review || {}; const items = rev.items || {};
  const findings = (res.findings || []).slice().sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity]);
  const score = formScore(findings, items);
  const rs = res.runSide || {}, rf = res.runFront || {}, tests = res.tests || {};
  const first = ['before', 'single', 'after'].find((p) => rs[p]);
  const ff = ['before', 'single', 'after'].find((p) => rf[p]);
  const sR = first && rs[first].R, sL = first && rs[first].L, fr = ff && rf[ff];
  const g = (m, k) => (m ? m[k] : null);
  const cad = [g(sR, 'cadence'), g(sL, 'cadence')].filter((x) => x != null);
  const mech = [
    bar('cadence', [{ side: 'M', v: cad.length ? cad.reduce((a, b) => a + b) / cad.length : null }]),
    bar('foot_ahead', [{ side: 'R', v: g(sR, 'foot_ahead') }, { side: 'L', v: g(sL, 'foot_ahead') }]),
    bar('shank_angle', [{ side: 'R', v: g(sR, 'shank_angle') }, { side: 'L', v: g(sL, 'shank_angle') }]),
    bar('knee_at_landing', [{ side: 'R', v: g(sR, 'knee_at_landing') }, { side: 'L', v: g(sL, 'knee_at_landing') }]),
    bar('knee_peak_stance', [{ side: 'R', v: g(sR, 'knee_peak_stance') }, { side: 'L', v: g(sL, 'knee_peak_stance') }]),
    bar('hip_extension', [{ side: 'R', v: g(sR, 'hip_extension') }, { side: 'L', v: g(sL, 'hip_extension') }]),
    bar('trunk_lean', [{ side: 'M', v: [g(sR, 'trunk_lean'), g(sL, 'trunk_lean')].filter((x) => x != null)[0] ?? null }]),
    bar('step_width', [{ side: 'R', v: g(fr, 'step_width_R') }, { side: 'L', v: g(fr, 'step_width_L') }]),
    bar('valgus', [{ side: 'R', v: g(fr, 'valgus_R') }, { side: 'L', v: g(fr, 'valgus_L') }]),
  ].join('');
  const sls = tests.sls || {}, sd = tests.stepdown || {}, br = tests.bridge || {};
  const balance = [
    balanceRow('Hip extension (run)', g(sR, 'hip_extension'), g(sL, 'hip_extension')),
    balanceRow('Knee bend under load (run)', g(sR, 'knee_peak_stance'), g(sL, 'knee_peak_stance')),
    balanceRow('Step width (run)', g(fr, 'step_width_R'), g(fr, 'step_width_L'), ''),
    balanceRow('Single-leg squat depth', g(sls.R, 'depth'), g(sls.L, 'depth'), '%'),
    balanceRow('Step-down depth', g(sd.R, 'depth'), g(sd.L, 'depth'), '%'),
    balanceRow('Bridge hip angle', g(br.R, 'hip_angle'), g(br.L, 'hip_angle')),
  ].join('');
  const testRows = Object.entries(tests).map(([t, legs]) => ['R', 'L'].filter((l) => legs[l]).map((l) => {
    const m = legs[l];
    return t === 'bridge'
      ? `<tr><td>${TESTS[t]}</td><td>${l === 'R' ? 'Right' : 'Left'}</td><td>Hip angle ${fmt(m.hip_angle)}°</td><td>Fade ${fmt(m.fade)}°</td><td>${m.reps} reps</td></tr>`
      : `<tr><td>${TESTS[t]}</td><td>${l === 'R' ? 'Right' : 'Left'}</td><td>Depth ${fmt(m.depth)}%</td><td>Knee in ${fmt(m.valgus)}° · pelvis ${fmt(m.pelvic_drop)}°</td><td>${m.reps} reps</td></tr>`;
  }).join('')).join('');
  const shown = findings.filter((f) => f.severity !== 'good').slice(0, 6);
  const goods = findings.filter((f) => f.severity === 'good');
  const st = (f) => {
    const it = items[f.id];
    if (!it?.status) return '<span class="rv pend">not reviewed</span>';
    return { agree: '<span class="rv ok">✓ confirmed</span>', disagree: '<span class="rv no">✗ rejected</span>', unsure: '<span class="rv un">? unsure</span>' }[it.status];
  };
  const plan = (res.plan || []).filter((p) => findings.some((f) => f.fixes.includes(p.id) && items[f.id]?.status !== 'disagree')).slice(0, 7);
  const frm = session.frames || {};
  const wanted = [...new Set(shown.flatMap((f) => f.refs.map((x) => `${x.clip}:${x.frame}`)))].filter((k) => frm[k]);
  const imgs = [...wanted, ...Object.keys(frm).filter((k) => !wanted.includes(k))].slice(0, 4).map((k) => [k, frm[k]]);
  const reviewed = Object.values(items).filter((x) => x.status).length;
  const A = athlete || {};
  const sevTag = { high: 'Fix first', medium: 'Work on', low: 'Minor' };
  return `<div class="sheet">
  <header class="sh-h"><div class="brand"><i></i>FormLab</div><div class="sh-t">Running Form &amp; Strength Assessment</div><div class="sh-id">${esc(session.id.toUpperCase())}</div></header>
  <table class="idrow"><tr>
    <td><small>Name</small>${esc(A.name)}</td><td><small>Age</small>${age(A, session.date) ?? '–'}</td><td><small>Sex</small>${esc(A.sex || '–')}</td>
    <td><small>Height</small>${A.heightCm ? A.heightCm + ' cm' : '–'}</td><td><small>Weight</small>${A.weightKg ? A.weightKg + ' kg' : '–'}</td>
    <td><small>Test date</small>${esc(session.date)}</td><td><small>Clips</small>${session.clips.length}</td></tr></table>
  <div class="cols">
   <div class="main">
    <section><h4>Running mechanics analysis</h4>
     <table class="mech"><tr class="hd"><td></td><td class="zl"><span>Under</span><span>Normal</span><span>Over</span></td><td></td></tr>${mech}</table>
     <div class="legend"><span class="mk R">R</span> right leg <span class="mk L">L</span> left leg · grey band = typical range at easy pace${first ? ' · ' + phaseLabel(first) : ''}</div>
    </section>
    <section><h4>Left – right balance</h4>
     ${balance ? `<table class="bal"><tr class="hd"><td></td><td>Left</td><td>Right</td><td>Symmetry</td></tr>${balance}</table><div class="legend">Target symmetry ≥ 90%. Red bar = the weaker side.</div>` : '<div class="muted small">Film both sides (and both legs for tests) to see the balance.</div>'}
    </section>
    ${testRows ? `<section><h4>Strength tests</h4><table class="tt">${testRows}</table></section>` : ''}
    <section><h4>Findings &amp; clinician review</h4>
     ${shown.length ? shown.map((f) => `<div class="fd ${f.severity}"><div><b>${esc(f.title)}</b> <span class="sv ${f.severity}">${sevTag[f.severity]}</span> ${st(f)}</div><div class="small">${esc(f.seen)}</div>${f.injuries.length ? `<div class="small muted">Related: ${esc(f.injuries.join(', '))}</div>` : ''}${items[f.id]?.note ? `<div class="small cn">Clinician: ${esc(items[f.id].note)}</div>` : ''}</div>`).join('') : '<div class="small">No issues flagged.</div>'}
     ${goods.length ? `<div class="small ok">✓ ${goods.map((f) => esc(f.title)).join(' · ')}</div>` : ''}
    </section>
   </div>
   <aside>
    <section class="score"><h4>Form score</h4><div class="big">${score}<small>/100</small></div><div class="grade">${grade(score)}</div>
      <div class="small muted">100 minus points for each open finding (fix first −15, work on −8, minor −3). Findings a clinician rejects don't count.</div></section>
    <section><h4>Score history</h4>${trend([...history.map((h) => ({ date: h.date, score: h.score }))])}</section>
    <section><h4>Exercise prescription</h4>${plan.length ? `<ol class="rx">${plan.map((p) => `<li><b>${esc(p.name)}</b><br><span class="small">${esc(p.dose)}</span></li>`).join('')}</ol>` : '<div class="small muted">None needed.</div>'}</section>
    ${imgs.length ? `<section><h4>Key frames</h4><div class="kf">${imgs.map(([, u]) => `<img src="${u}">`).join('')}</div></section>` : ''}
   </aside>
  </div>
  <footer class="sh-f">
   <div><small>Reviewed by</small>${esc(rev.reviewer || '—')}${rev.role ? ', ' + esc(rev.role) : ''} ${reviewed ? `(${reviewed}/${findings.filter((f) => f.severity !== 'good').length} findings checked)` : ''}${rev.notes ? `<div class="small cn">${esc(rev.notes)}</div>` : ''}</div>
   <div class="sig"><small>Signature</small><span></span></div>
   <div class="disc">Screening tool, not a diagnosis. Movement patterns indicate injury <i>risk</i>. 2D video estimates (±3–5°). Generated by FormLab ${new Date().toISOString().slice(0, 10)}.</div>
  </footer>
 </div>`;
}
