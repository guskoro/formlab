// FormLab web app: router + pages.
import { db, uid } from './db.js';
import { videoThumb } from './draw.js';
import { runAssessment, refresh } from './analyze.js';
import { renderReview, exportSession } from './review.js';
import { renderSheet } from './report.js';
import { initPose, poseDelegate } from './pose.js';
import { TESTS } from './engine/session.js';
import { grade, formScore } from './engine/findings.js';

const view = document.getElementById('view');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nav = (h) => { location.hash = h; };
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
let busy = false;

window.addEventListener('beforeunload', (e) => { if (busy) { e.preventDefault(); e.returnValue = ''; } });

const routes = [
  [/^#?\/?$/, home],
  [/^#\/athlete\/new$/, () => athleteForm()],
  [/^#\/athlete\/([\w]+)\/edit$/, (id) => athleteForm(id)],
  [/^#\/athlete\/([\w]+)$/, athletePage],
  [/^#\/new\/([\w]+)$/, newAssessment],
  [/^#\/review\/([\w]+)$/, reviewPage],
  [/^#\/report\/([\w]+)$/, reportPage],
  [/^#\/guide$/, guide],
  [/^#\/data$/, dataPage],
];
async function route() {
  if (busy && !location.hash.startsWith('#/new')) { if (!confirm('An analysis is running. Leave anyway? It will stop.')) return; busy = false; }
  const h = location.hash || '#/';
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', !!(h === a.getAttribute('href') || (a.dataset.match && h.startsWith(a.dataset.match)))));
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) { window.scrollTo(0, 0); try { await fn(...m.slice(1)); } catch (e) { console.error(e); view.innerHTML = `<div class="card err">Something went wrong: ${esc(e.message)}</div>`; } return; }
  }
  view.innerHTML = '<div class="card">Page not found. <a href="#/">Home</a></div>';
}
window.addEventListener('hashchange', route);

// ------------------------------------------------------------------ home
async function home() {
  const athletes = await db.athletes();
  const sessions = await db.allSessions();
  if (!athletes.length) {
    view.innerHTML = `<div class="hero"><h1>Run better. Find the weak link.</h1>
      <p>FormLab analyses your running form and single-leg strength from phone videos. Everything runs <b>in your browser</b>: your videos never leave this device.</p>
      <ol class="steps"><li><b>Create a runner profile</b></li><li><b>Upload clips</b> (one video showing all four sides, or one clip per side and per test)</li><li><b>Check the result</b> with your doctor or coach in the review panel</li><li><b>Print</b> the assessment sheet and track progress</li></ol>
      <a class="btn acc lg" href="#/athlete/new">Create the first runner profile</a> <a class="btn ghost lg" href="#/guide">How to film</a></div>`;
    return;
  }
  const last = (a) => sessions.filter((s) => s.athleteId === a.id && s.result).sort((x, y) => (x.date < y.date ? 1 : -1))[0];
  view.innerHTML = `<div class="ph"><h1>Runners</h1><a class="btn acc" href="#/athlete/new">+ New runner</a></div>
   <div class="cards">${athletes.sort((a, b) => a.name.localeCompare(b.name)).map((a) => {
     const s = last(a); const sc = s ? formScore(s.result.findings, s.review?.items) : null;
     return `<a class="acard" href="#/athlete/${a.id}"><div class="av">${esc(a.name[0] || '?').toUpperCase()}</div>
      <div><b>${esc(a.name)}</b><div class="muted small">${sessions.filter((x) => x.athleteId === a.id).length} assessments${s ? ' · last ' + s.date : ''}</div></div>
      ${sc != null ? `<div class="sc"><b>${sc}</b><small>${grade(sc)}</small></div>` : ''}</a>`;
   }).join('')}</div>`;
}

// ------------------------------------------------------------------ athlete profile form
async function athleteForm(id) {
  const a = id ? await db.athlete(id) : { id: uid(), name: '', createdAt: new Date().toISOString() };
  view.innerHTML = `<h1>${id ? 'Edit' : 'New'} runner profile</h1><div class="sub">Used on the printed assessment. Only the name is required.</div>
  <form class="card form" id="af">
    <label class="f">Name<input name="name" required value="${esc(a.name)}" placeholder="e.g. Gus"></label>
    <div class="row2"><label class="f">Sex<select name="sex"><option value="">–</option>${['Male', 'Female'].map((s) => `<option ${a.sex === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="f">Birth year<input name="birthYear" type="number" min="1930" max="2025" value="${esc(a.birthYear || '')}"></label></div>
    <div class="row2"><label class="f">Height (cm)<input name="heightCm" type="number" value="${esc(a.heightCm || '')}"></label>
    <label class="f">Weight (kg)<input name="weightKg" type="number" step="0.1" value="${esc(a.weightKg || '')}"></label></div>
    <label class="f">Injury history &amp; notes<textarea name="notes" rows="3" placeholder="e.g. ACL reconstruction right knee, ITBS 2025">${esc(a.notes || '')}</textarea></label>
    <div class="row-end">${id ? `<button type="button" class="btn ghost danger" id="del">Delete runner</button>` : ''}<button class="btn acc">Save</button></div>
  </form>`;
  document.getElementById('af').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    for (const [k, v] of fd.entries()) a[k] = ['birthYear', 'heightCm', 'weightKg'].includes(k) ? (v ? +v : null) : v.trim();
    await db.putAthlete(a);
    nav(`#/athlete/${a.id}`);
  };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => { if (confirm(`Delete ${a.name} and all their assessments and videos on this device?`)) { await db.deleteAthlete(a.id); nav('#/'); } };
}

// ------------------------------------------------------------------ athlete page
async function athletePage(id) {
  const a = await db.athlete(id);
  if (!a) return nav('#/');
  const sessions = (await db.sessions(id)).sort((x, y) => (x.date < y.date ? 1 : -1));
  const scored = sessions.filter((s) => s.result).map((s) => ({ ...s, score: formScore(s.result.findings, s.review?.items) }));
  view.innerHTML = `<div class="ph"><div><h1>${esc(a.name)}</h1><div class="sub">${[a.sex, a.birthYear && `born ${a.birthYear}`, a.heightCm && a.heightCm + ' cm', a.weightKg && a.weightKg + ' kg'].filter(Boolean).join(' · ') || 'No profile details'} · <a href="#/athlete/${id}/edit">edit profile</a></div>
    ${a.notes ? `<div class="note-box">${esc(a.notes)}</div>` : ''}</div>
    <a class="btn acc" href="#/new/${id}">+ New assessment</a></div>
    ${scored.length >= 2 ? `<div class="card"><h3>Progress</h3>${progressCharts(scored.slice().reverse())}</div>` : ''}
    <div class="card"><h3>Assessments</h3>${sessions.length ? `<table class="list">${sessions.map((s) => {
      const sc = s.result ? formScore(s.result.findings, s.review?.items) : null;
      const open = (s.result?.findings || []).filter((f) => f.severity !== 'good' && s.review?.items?.[f.id]?.status !== 'disagree');
      const rv = Object.values(s.review?.items || {}).filter((x) => x.status).length;
      return `<tr><td><b>${esc(s.date)}</b><div class="muted small">${s.clips.length} clip${s.clips.length === 1 ? '' : 's'} · ${[...new Set(s.clips.map((c) => TESTS[c.test]))].join(', ')}</div></td>
        <td>${sc != null ? `<span class="pill">${sc} · ${grade(sc)}</span>` : `<span class="pill w">${s.status === 'analysing' ? 'interrupted' : 'not analysed'}</span>`}</td>
        <td class="small">${open.slice(0, 2).map((f) => esc(f.title)).join('<br>')}</td>
        <td class="small">${rv ? `✓ reviewed${s.review.reviewer ? ' by ' + esc(s.review.reviewer) : ''}` : '<span class="muted">not reviewed</span>'}</td>
        <td class="nowrap">${s.result ? `<a class="btn sm ghost" href="#/review/${s.id}">Review</a> <a class="btn sm" href="#/report/${s.id}">Report</a>` : ''} <button class="btn sm ghost danger" data-del="${s.id}">✕</button></td></tr>`;
    }).join('')}</table>` : '<div class="muted">No assessments yet.</div>'}</div>`;
  view.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (confirm('Delete this assessment and its videos?')) { await db.deleteSession(b.dataset.del); athletePage(id); } }));
}

function progressCharts(hist) {
  const series = [
    ['Form score', [['', 'score']], 85],
    ['Hip extension (°)', [['R', 'hip_extension_R'], ['L', 'hip_extension_L']], 12],
    ['Step width (hip-widths)', [['R', 'step_width_R'], ['L', 'step_width_L']], 0.3],
    ['Single-leg squat: knee inward (°)', [['R', 'sls_valgus_R'], ['L', 'sls_valgus_L']], 10],
    ['Single-leg squat depth (%)', [['R', 'sls_depth_R'], ['L', 'sls_depth_L']], null],
    ['Bridge hip angle (°)', [['R', 'bridge_hip_angle_R'], ['L', 'bridge_hip_angle_L']], 170],
  ];
  const col = { R: '#ef4444', L: '#3b82f6', '': '#111' };
  return '<div class="charts">' + series.map(([title, ser, target]) => {
    const pts = ser.map(([lab, k]) => [lab, hist.map((h) => [h.date, k === 'score' ? h.score : h.result.summary?.[k]]).filter(([, v]) => v != null)]);
    const all = pts.flatMap(([, p]) => p.map(([, v]) => v)).concat(target != null ? [target] : []);
    if (pts.every(([, p]) => p.length < 2)) return '';
    const dates = [...new Set(hist.map((h) => h.date))];
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo || 1) * 0.2; lo -= pad; hi += pad;
    const W = 300, H = 120, P = 26, X = (d) => P + (W - 2 * P) * dates.indexOf(d) / Math.max(1, dates.length - 1), Y = (v) => H - 18 - (H - 32) * (v - lo) / (hi - lo);
    return `<div class="chart"><div class="ct">${title}</div><svg viewBox="0 0 ${W} ${H}" width="100%">
      ${target != null ? `<line x1="${P}" x2="${W - P}" y1="${Y(target)}" y2="${Y(target)}" stroke="#1e8449" stroke-dasharray="4 3"/>` : ''}
      ${pts.map(([lab, p]) => p.length ? `<polyline fill="none" stroke="${col[lab]}" stroke-width="2" points="${p.map(([d, v]) => `${X(d)},${Y(v)}`).join(' ')}"/>${p.map(([d, v]) => `<circle cx="${X(d)}" cy="${Y(v)}" r="3" fill="${col[lab]}"><title>${lab} ${d}: ${v}</title></circle>`).join('')}<text x="${X(p[p.length - 1][0]) + 5}" y="${Y(p[p.length - 1][1]) + 3}" font-size="10" fill="${col[lab]}">${p[p.length - 1][1]}</text>` : '').join('')}
      <text x="${P}" y="${H - 3}" font-size="9" fill="#888">${dates[0]}</text><text x="${W - P}" y="${H - 3}" font-size="9" fill="#888" text-anchor="end">${dates[dates.length - 1]}</text></svg></div>`;
  }).join('') + '</div>';
}

// ------------------------------------------------------------------ new assessment (upload + analyse)
async function newAssessment(athleteId) {
  const a = await db.athlete(athleteId);
  if (!a) return nav('#/');
  const clips = []; const files = {};
  view.innerHTML = `<div class="ph"><div><h1>New assessment · ${esc(a.name)}</h1><div class="sub">Add videos, tell FormLab what each one is, then analyse. Nothing is uploaded: the AI runs in this browser.</div></div></div>
  <div class="row"><label class="f">Date<input type="date" id="na-date" value="${today()}"></label></div>
  <div class="drop" id="na-drop"><b>Drop videos here</b>or <a href="#" id="na-pick">choose files</a> · .mov / .mp4
    <div class="hint">One video that shows the runner from <b>behind, right, front and left</b> works: FormLab splits it by view automatically. Separate clips per side work too.</div>
    <input type="file" id="na-file" accept="video/*" multiple class="hide"></div>
  <div class="grid2"><div id="na-clips"></div>
   <div class="side"><div class="card"><h3>Coverage</h3><ul class="check" id="na-cover"></ul></div>
    <button class="btn acc lg wide" id="na-go" disabled>Analyse</button><div class="err small" id="na-err"></div>
    <div class="hint" id="na-engine"></div></div></div>`;
  const $ = (s) => view.querySelector(s);
  initPose((m) => ($('#na-engine').textContent = m), localStorage.getItem('formlab.delegate')).then(() => ($('#na-engine').textContent = `AI ready (${poseDelegate() === 'GPU' ? 'GPU accelerated' : 'CPU mode: slower'})`)).catch((e) => ($('#na-engine').textContent = '⚠ ' + e.message));
  const drop = $('#na-drop');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => add([...e.dataTransfer.files]));
  $('#na-pick').onclick = (e) => { e.preventDefault(); $('#na-file').click(); };
  $('#na-file').onchange = (e) => { add([...e.target.files]); e.target.value = ''; };

  function guess(name) {
    const n = name.toLowerCase();
    const test = /sls|squat/.test(n) ? 'sls' : /step/.test(n) ? 'stepdown' : /bridge/.test(n) ? 'bridge' : 'run';
    const phase = /after|last|akhir|tired/.test(n) ? 'after' : /before|first|awal|fresh/.test(n) ? 'before' : 'single';
    const leg = /right|kanan|\br\b/.test(n) ? 'R' : /left|kiri|\bl\b/.test(n) ? 'L' : null;
    return { test, phase, leg: test === 'run' ? null : leg };
  }
  async function add(list) {
    list = list.filter((f) => f.type.startsWith('video') || /\.(mov|mp4|m4v)$/i.test(f.name));
    if (!list.length) return;
    if (!clips.length) { const d = new Date(Math.min(...list.map((f) => f.lastModified || Date.now()))); $('#na-date').value = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); }
    for (const f of list) {
      const c = { id: uid(), name: f.name, ...guess(f.name), fixed: false, slowmo: 1, thumb: null };
      clips.push(c); files[c.id] = f;
      render();
      const t = await videoThumb(f);
      c.thumb = t.url; c.unreadable = t.error; c.duration = t.duration;
      render();
    }
  }
  const sel = (k, opts, v) => `<select data-k="${k}">${opts.map(([val, lab]) => `<option value="${val}" ${val === v ? 'selected' : ''}>${lab}</option>`).join('')}</select>`;
  function render() {
    $('#na-clips').innerHTML = clips.length ? clips.map((c) => `<div class="clip ${c.unreadable || (c.test !== 'run' && !c.leg) ? 'bad' : ''}" data-id="${c.id}">
      <div class="thumb" style="${c.thumb ? `background-image:url(${c.thumb})` : ''}">${c.stage ? `<div class="pbar"><i style="width:${(c.frac || 0) * 100}%"></i></div>` : ''}</div>
      <div class="cbody"><div class="cname">${esc(c.name)} ${c.duration ? `<span class="muted small">${c.duration.toFixed(1)}s</span>` : ''}</div>
       ${c.unreadable ? `<div class="err small">This browser can't play this video. On iPhone: Settings → Camera → Formats → <b>Most Compatible</b>, or use Safari / Chrome on a Mac.</div>` : ''}
       ${c.stage ? `<div class="small stage ${c.stage}">${{ tracking: `Tracking body points… ${Math.round((c.frac || 0) * 100)}%`, measuring: 'Measuring & capturing key frames…', done: '✓ ' + esc(c.msg), error: '⚠ ' + esc(c.msg), queued: 'Waiting…' }[c.stage]}</div>` : `
       <div class="sels">${sel('test', Object.entries(TESTS), c.test)}
        ${c.test === 'run' ? sel('phase', [['single', 'Single clip'], ['before', 'First km (fresh)'], ['after', 'Last km (tired)']], c.phase) : sel('leg', [['', 'Which leg?'], ['R', 'Right leg'], ['L', 'Left leg']], c.leg || '')}
        ${sel('slowmo', [['1', 'Normal speed'], ['4', 'Slow-mo (4× slower)'], ['8', 'Slow-mo (8× slower)']], String(c.slowmo))}
        ${c.test === 'run' ? `<label class="small"><input type="checkbox" data-k="fixed" ${c.fixed ? 'checked' : ''}> still phone / treadmill</label>` : ''}</div>
       <div class="hint">${c.test === 'run' ? 'The view (side, back, front) is detected automatically, also when one video shows several sides.' : c.test === 'bridge' ? 'Film from the side, phone at floor level.' : 'Film from the front, phone on a tripod.'}</div>`}
      </div>${c.stage ? '' : `<button class="x" data-rm="${c.id}">×</button>`}</div>`).join('') : '<div class="empty">No videos yet.</div>';
    view.querySelectorAll('.clip select, .clip input').forEach((el) => (el.onchange = () => {
      const c = clips.find((x) => x.id === el.closest('.clip').dataset.id), k = el.dataset.k;
      c[k] = el.type === 'checkbox' ? el.checked : k === 'slowmo' ? +el.value : el.value || null;
      if (k === 'test') { c.leg = c.test === 'run' ? null : guess(c.name).leg; c.phase = c.test === 'run' ? guess(c.name).phase : 'single'; }
      render();
    }));
    view.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { const k = clips.findIndex((c) => c.id === b.dataset.rm); clips.splice(k, 1); delete files[b.dataset.rm]; render(); }));
    const has = (t, f = () => true) => clips.some((c) => c.test === t && f(c));
    $('#na-cover').innerHTML = [
      ['Running video(s)', has('run')], ['Fresh + tired (first & last km)', has('run', (c) => c.phase === 'before') && has('run', (c) => c.phase === 'after')],
      ['Single-leg squat: both legs', has('sls', (c) => c.leg === 'R') && has('sls', (c) => c.leg === 'L')],
      ['Step-down: both legs', has('stepdown', (c) => c.leg === 'R') && has('stepdown', (c) => c.leg === 'L')],
      ['Bridge: both legs', has('bridge', (c) => c.leg === 'R') && has('bridge', (c) => c.leg === 'L')],
    ].map(([t, ok]) => `<li class="${ok ? 'ok' : ''}"><span>${ok ? '✓' : ''}</span>${t}</li>`).join('') + '<li class="hint">Analyse whatever you have. More boxes = more findings.</li>';
    const ready = clips.length && clips.every((c) => !c.unreadable && (c.test === 'run' || c.leg)) && !busy;
    $('#na-go').disabled = !ready;
    $('#na-go').textContent = busy ? 'Analysing…' : `Analyse ${clips.length || ''} video${clips.length === 1 ? '' : 's'}`;
  }
  render();
  $('#na-go').onclick = async () => {
    busy = true;
    const session = { id: uid(), athleteId: athleteId, date: $('#na-date').value || today(), createdAt: new Date().toISOString(), status: 'analysing',
      clips: clips.map(({ id, name, test, phase, leg, fixed, slowmo }) => ({ id, name, test, phase: test === 'run' ? phase : 'single', leg, fixed, slowmo })), review: { items: {} } };
    clips.forEach((c) => (c.stage = 'queued'));
    render();
    $('#na-err').innerHTML = '<span class="muted">Keep this tab open while analysing.</span>';
    try {
      await db.putSession(session);
      await runAssessment(session, files, (id, stage, frac, msg) => {
        const c = clips.find((x) => x.id === id); Object.assign(c, { stage, frac, msg });
        const el = view.querySelector(`.clip[data-id="${id}"]`);
        if (el && stage === 'tracking') { const b = el.querySelector('.pbar i'); const s = el.querySelector('.stage'); if (b) b.style.width = frac * 100 + '%'; if (s) { s.textContent = `Tracking body points… ${Math.round(frac * 100)}%`; return; } }
        render();
      });
      busy = false;
      nav(`#/review/${session.id}`);
    } catch (e) {
      busy = false; console.error(e);
      $('#na-err').textContent = '⚠ ' + e.message;
    }
  };
}

// ------------------------------------------------------------------ review / report
async function reviewPage(id) {
  const s = await db.session(id); if (!s) return nav('#/');
  const a = await db.athlete(s.athleteId);
  if (!s.result) refresh(s);
  await renderReview(view, s, a, nav);
}
async function reportPage(id) {
  const s = await db.session(id); if (!s) return nav('#/');
  const a = await db.athlete(s.athleteId);
  const hist = (await db.sessions(s.athleteId)).filter((x) => x.result && x.date <= s.date).sort((x, y) => (x.date > y.date ? 1 : -1)).map((x) => ({ date: x.date, score: formScore(x.result.findings, x.review?.items) }));
  view.innerHTML = `<div class="ph noprint"><div><h1>Assessment report</h1><div class="sub">Print it or save it as PDF (A4). The online version stays in ${esc(a.name)}'s history.</div></div>
    <div><a class="btn ghost" href="#/review/${id}">← Review</a> <button class="btn ghost" id="rp-exp">Export file</button> <button class="btn acc" onclick="window.print()">Print / PDF</button></div></div>
    ${renderSheet(a, s, hist)}`;
  document.getElementById('rp-exp').onclick = () => exportSession(s, a);
}

// ------------------------------------------------------------------ data (import/export/storage)
async function dataPage() {
  const u = await db.usage();
  view.innerHTML = `<h1>Data on this device</h1><div class="sub">FormLab keeps everything in this browser. Export a session file to send it to your doctor or another device.</div>
   <div class="card"><h3>Import a session file</h3><p class="small">Received a <code>.formlab.json</code> file? Import it to review it here. Videos are not included in files: the review uses key frames.</p>
    <input type="file" id="im" accept=".json,application/json"><div id="im-msg" class="small"></div></div>
   <div class="card"><h3>Storage</h3>${u ? `<p>${(u.usage / 1e6).toFixed(0)} MB used of about ${(u.quota / 1e9).toFixed(1)} GB available to FormLab in this browser.</p>` : ''}
    <p class="small">Videos take the most space. Deleting an assessment removes its videos too.</p>
    <button class="btn ghost" id="persist">Ask the browser to keep data permanently</button></div>`;
  document.getElementById('persist').onclick = async () => { const ok = await navigator.storage?.persist?.(); alert(ok ? 'Done: the browser will not auto-delete FormLab data.' : 'The browser declined (it may still keep the data; export important sessions).'); };
  document.getElementById('im').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'formlab') throw new Error('Not a FormLab file');
      let a = (await db.athletes()).find((x) => x.id === d.athlete.id) || d.athlete;
      await db.putAthlete(a);
      d.session.imported = true;
      await db.putSession(d.session);
      document.getElementById('im-msg').innerHTML = `Imported ${esc(d.athlete.name)} · ${esc(d.session.date)}. <a href="#/review/${d.session.id}">Open review</a>`;
    } catch (err) { document.getElementById('im-msg').textContent = '⚠ ' + err.message; }
  };
}

// ------------------------------------------------------------------ filming guide
function guide() {
  const G = [
    ['Running · one video or one clip per side', 'Back, right, front, left', ['10+ strides per view at the pace you want to check (easy, or 5k pace).', 'One video can show all four views one after another: FormLab splits it automatically. Or film one clip per view.', 'Best: a treadmill with the phone on a tripod (also gives pelvic drop), or a friend on a bike alongside.', 'Fresh (first km) and tired (last km) clips show how form fades.', 'Slow-mo (120/240 fps) is great. Tell FormLab if the clip plays slower than real life.'],
      'Cadence, landing position, shin & knee angles, hip extension, trunk lean, step width, knee drifting inward.'],
    ['Single-leg squat', 'From the front, phone on a tripod', ['Phone at knee-to-hip height, 2–3 m away, whole body in frame.', 'Stand on one leg, arms crossed on the chest.', 'Squat slowly to ~45–60° knee bend, 5 reps.', 'One clip per leg.'], 'Depth, knee caving in, pelvic drop, trunk lean, left-vs-right symmetry.'],
    ['Step-down', 'From the front, phone on a tripod', ['Stand on a 15–20 cm step.', 'Lower the free heel to tap the floor in 3 seconds, stand up. 5 reps.', 'Hands on hips.', 'One clip per leg.'], 'The best home test for runner’s knee and post-ACL control.'],
    ['Single-leg glute bridge', 'From the side, phone at floor level', ['Lie on your back, 2 m from the phone, side-on.', 'One foot planted, the other leg straight up.', 'Lift until shoulder-hip-knee form a straight line, hold 2 s. 8–10 reps.', 'One clip per leg.'], 'Glute strength (hip extension), fade over the reps, left-vs-right.'],
    ['Every clip', 'Checklist', ['Whole body in frame, good light, not backlit.', 'Tight shorts so the knees are visible.', 'Only the runner in the shot. Don’t zoom while filming.', 'iPhone: Settings → Camera → Formats → Most Compatible plays in every browser.', 'Same setup each time, so the progress charts compare like with like.'], 'Re-test every 4–6 weeks.'],
  ];
  view.innerHTML = `<h1>Filming guide</h1><div class="sub">Good input = trustworthy numbers.</div><div class="gcards">${G.map(([t, w, steps, looks]) => `<div class="card"><div class="kicker">${w}</div><h3>${t}</h3><ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol><div class="small muted">Measures: ${looks}</div></div>`).join('')}</div>`;
}

route();
