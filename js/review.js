// Verification panel: video + skeleton overlay, frame stepping, segment editing,
// "show me" for every finding, a manual angle tool, and the clinician review.
import { db } from './db.js';
import { drawSkeleton, frameAt, pt, tag, COL } from './draw.js';
import { remeasure, refresh } from './analyze.js';
import { VIEW_LABEL } from './engine/views.js';
import { TESTS } from './engine/session.js';
import { EXERCISES, phaseLabel, formScore, grade } from './engine/findings.js';
import { L, R } from './engine/metrics.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const VCOL = { left: '#3b82f6', right: '#ef4444', back: '#8b5cf6', front: '#f59e0b' };
const SEV = { high: ['Fix first', '#c0392b'], medium: ['Work on', '#d68910'], low: ['Minor', '#2471a3'], good: ['Good', '#1e8449'] };

export async function renderReview(root, session, athlete, nav) {
  const st = { clipIdx: 0, pose: null, video: null, url: null, raf: 0, measure: null, auto: true, overlay: true, focus: null, dirty: false };
  const save = async (rerender = true) => { refresh(session); await db.putSession(session); if (rerender) renderFindings(); renderScore(); };
  session.review = session.review || { items: {} };

  root.innerHTML = `
  <div class="rv-top">
    <div><h1>Review · ${esc(athlete.name)} <span class="muted">${esc(session.date)}</span></h1>
      <div class="sub">Check each finding against the video. Your verdicts change the score and appear on the printed sheet.</div></div>
    <div class="rv-actions"><span id="rv-score" class="pill"></span>
      <button class="btn ghost" id="rv-export">Export file</button><button class="btn acc" id="rv-report">Open report →</button></div>
  </div>
  <div class="rv-grid">
    <div class="rv-left">
      <div class="tabs" id="rv-tabs"></div>
      <div class="player" id="rv-player"><video id="rv-video" playsinline muted></video><canvas id="rv-canvas"></canvas><div class="novideo hide" id="rv-novideo"></div></div>
      <div class="ctrl">
        <button class="ib" id="rv-prev" title="Previous frame (←)">⏮</button><button class="ib" id="rv-play" title="Play/pause (space)">▶</button><button class="ib" id="rv-next" title="Next frame (→)">⏭</button>
        <select id="rv-speed"><option value="0.25">0.25×</option><option value="0.5" selected>0.5×</option><option value="1">1×</option></select>
        <span id="rv-time" class="mono"></span>
        <span class="sp"></span>
        <label><input type="checkbox" id="rv-ov" checked> skeleton</label>
        <label><input type="checkbox" id="rv-auto" checked> angles</label>
        <button class="btn ghost sm" id="rv-measure" title="Click 3 points: the middle one is the joint">📐 Measure angle</button>
      </div>
      <div class="timeline" id="rv-tl"><div class="tl-segs" id="rv-segs"></div><div class="tl-head" id="rv-head"></div></div>
      <div class="segs" id="rv-seglist"></div>
    </div>
    <div class="rv-right">
      <div class="card"><div class="row2">
        <label class="f">Reviewer<input id="rv-name" placeholder="e.g. dr. Ria" value="${esc(session.review.reviewer || '')}"></label>
        <label class="f">Role<input id="rv-role" placeholder="Sports medicine / physio / coach" value="${esc(session.review.role || '')}"></label></div></div>
      <div id="rv-findings"></div>
      <details class="card" id="rv-measures"><summary>All measurements</summary><div id="rv-mtable"></div></details>
      <div class="card"><label class="f">Clinician notes (printed on the sheet)<textarea id="rv-notes" rows="4" placeholder="Overall impression, extra findings, advice…">${esc(session.review.notes || '')}</textarea></label></div>
    </div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const video = $('#rv-video'), canvas = $('#rv-canvas'), ctx = canvas.getContext('2d');

  $('#rv-report').onclick = () => nav(`#/report/${session.id}`);
  $('#rv-export').onclick = () => exportSession(session, athlete);
  for (const [id, k] of [['#rv-name', 'reviewer'], ['#rv-role', 'role'], ['#rv-notes', 'notes']])
    $(id).oninput = (e) => { session.review[k] = e.target.value; session.review.date = new Date().toISOString(); clearTimeout(st.t); st.t = setTimeout(() => save(false), 500); };

  // ---------------- clips & video
  function renderTabs() {
    $('#rv-tabs').innerHTML = session.clips.map((c, k) => `<button class="${k === st.clipIdx ? 'on' : ''}" data-k="${k}">${esc(TESTS[c.test])}${c.test === 'run' ? (c.phase !== 'single' ? ' · ' + phaseLabel(c.phase) : '') : ' · ' + (c.leg === 'R' ? 'right' : 'left') + ' leg'}${c.error ? ' ⚠' : ''}</button>`).join('');
    $('#rv-tabs').querySelectorAll('button').forEach((b) => (b.onclick = () => loadClip(+b.dataset.k)));
  }
  async function loadClip(k, seekFrame = null) {
    st.clipIdx = k; renderTabs();
    const c = session.clips[k];
    if (st.url) URL.revokeObjectURL(st.url);
    st.pose = await db.pose(c.id);
    const blob = await db.video(c.id);
    $('#rv-novideo').classList.toggle('hide', !!blob);
    video.classList.toggle('hide', !blob);
    if (blob) {
      st.url = URL.createObjectURL(blob);
      video.src = st.url;
      await new Promise((r) => { video.onloadeddata = r; setTimeout(r, 8000); });
      video.playbackRate = +$('#rv-speed').value;
      $('#rv-player').style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      $('#rv-player').style.width = `min(100%, calc(70vh * ${video.videoWidth / video.videoHeight}))`;
    } else {
      $('#rv-novideo').innerHTML = c.error ? `<p>⚠ ${esc(c.error)}</p>` : '<p>The video isn\'t stored on this device (imported file or videos deleted). Key frames:</p><div class="kfg">' +
        Object.entries(session.frames || {}).filter(([key]) => key.startsWith(c.id + ':')).map(([key, u]) => `<img src="${u}" data-f="${key.split(':')[1]}">`).join('') + '</div>';
      $('#rv-player').style.aspectRatio = 'auto'; $('#rv-player').style.width = '100%';
    }
    renderSegments();
    if (seekFrame != null) seekTo(seekFrame); else draw();
  }
  function curFrame() { return st.pose ? frameAt(st.pose, video.currentTime) : 0; }
  function seekTo(f) {
    if (!st.pose) return;
    video.pause(); video.currentTime = st.pose.t[f] ?? 0;
    video.onseeked = () => draw();
  }
  const fileFps = () => session.clips[st.clipIdx].fileFps || 30;
  $('#rv-prev').onclick = () => { video.pause(); video.currentTime = Math.max(0, video.currentTime - 1 / fileFps()); };
  $('#rv-next').onclick = () => { video.pause(); video.currentTime = Math.min(video.duration, video.currentTime + 1 / fileFps()); };
  $('#rv-play').onclick = () => (video.paused ? video.play() : video.pause());
  $('#rv-speed').onchange = (e) => (video.playbackRate = +e.target.value);
  $('#rv-ov').onchange = (e) => { st.overlay = e.target.checked; draw(); };
  $('#rv-auto').onchange = (e) => { st.auto = e.target.checked; draw(); };
  $('#rv-measure').onclick = () => { st.measure = st.measure ? null : []; $('#rv-measure').classList.toggle('on', !!st.measure); video.pause(); draw(); };
  video.onplay = () => ($('#rv-play').textContent = '⏸');
  video.onpause = () => { $('#rv-play').textContent = '▶'; draw(); };
  video.onseeked = () => draw();
  const loop = () => { if (!video.paused) draw(); st.raf = requestAnimationFrame(loop); };
  st.raf = requestAnimationFrame(loop);
  const onKey = (e) => {
    if (!document.body.contains(root) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); $('#rv-prev').click(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); $('#rv-next').click(); }
    if (e.key === ' ') { e.preventDefault(); $('#rv-play').click(); }
  };
  document.addEventListener('keydown', onKey);
  const cleanup = () => { cancelAnimationFrame(st.raf); document.removeEventListener('keydown', onKey); if (st.url) URL.revokeObjectURL(st.url); window.removeEventListener('hashchange', cleanup); };
  window.addEventListener('hashchange', cleanup);

  canvas.onclick = (e) => {
    if (!st.measure || !st.pose) return;
    const r = canvas.getBoundingClientRect(), s = st.pose.W / r.width;
    if (st.measure.length >= 3) st.measure = [];
    st.measure.push([(e.clientX - r.left) * s, (e.clientY - r.top) * s]);
    draw();
  };

  // ---------------- drawing
  function segAt(f) { return session.clips[st.clipIdx].segments?.find((s) => f >= s.start && f < s.end); }
  function draw() {
    const pose = st.pose; if (!pose || video.classList.contains('hide')) return;
    const r = $('#rv-player').getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(r.width * dpr)) { canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    const f = curFrame(), sc = r.width / pose.W;
    const seg = segAt(f);
    if (st.overlay) drawSkeleton(ctx, pose, f, { scale: sc });
    if (st.auto && seg) annotate(ctx, pose, f, seg, sc);
    if (st.measure) drawMeasure(ctx, sc);
    $('#rv-time').textContent = `${video.currentTime.toFixed(2)}s · frame ${f}${seg ? ' · ' + VIEW_LABEL[seg.view] : ''}`;
    const tl = $('#rv-tl').getBoundingClientRect();
    $('#rv-head').style.left = `${(video.currentTime / (video.duration || 1)) * tl.width}px`;
  }
  function annotate(ctx, pose, f, seg, sc) {
    const P = (j) => pt(pose, f, j).map((v, k) => (k < 2 ? v * sc : v));
    const angAt = (a, b, c) => {
      const A = P(a), B = P(b), C = P(c);
      const v1 = [A[0] - B[0], A[1] - B[1]], v2 = [C[0] - B[0], C[1] - B[1]];
      return Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9)))) * 180 / Math.PI;
    };
    if (seg.view === 'left' || seg.view === 'right') {
      const S = seg.view === 'right' ? R : L;
      const H = P(S.hip), K = P(S.knee), A = P(S.ank);
      // vertical reference through the hip
      ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(H[0], H[1] - 60); ctx.lineTo(H[0], A[1] + 20); ctx.stroke(); ctx.setLineDash([]);
      const kb = 180 - angAt(S.hip, S.knee, S.ank);
      const th = Math.atan2(K[0] - H[0], K[1] - H[1]) * 180 / Math.PI;
      const face = P(0)[0] > (P(11)[0] + P(12)[0]) / 2 ? 1 : -1;
      tag(ctx, K[0] + 14, K[1], `knee ${Math.round(kb)}°`);
      tag(ctx, H[0] + 14, H[1] - 18, `thigh ${Math.round(face * th) >= 0 ? '+' : ''}${Math.round(face * th)}°`);
      const sh = Math.atan2(A[0] - K[0], A[1] - K[1]) * 180 / Math.PI;
      tag(ctx, A[0] + 14, A[1] + 22, `shin ${Math.round(face * sh)}°`);
    } else if (seg.view === 'back' || seg.view === 'front') {
      const hm = [(P(11)[0] + P(12)[0]) / 2, (P(11)[1] + P(12)[1]) / 2];
      ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(hm[0], hm[1] - 120 * sc * 3); ctx.lineTo(hm[0], Math.max(P(15)[1], P(16)[1]) + 30); ctx.stroke(); ctx.setLineDash([]);
      const hw = Math.abs(P(11)[0] - P(12)[0]) || 1;
      for (const [S, side] of [[R, 'R'], [L, 'L']]) {
        const A = P(S.ank);
        const w = Math.abs(A[0] - hm[0]) / hw;
        tag(ctx, A[0] + (A[0] > hm[0] ? 10 : -120), A[1] + 26, `${side} width ${w.toFixed(2)}`);
        const kb = 180 - angAt(S.hip, S.knee, S.ank);
        tag(ctx, P(S.knee)[0] + (P(S.knee)[0] > hm[0] ? 10 : -110), P(S.knee)[1], `${side} knee ${Math.round(kb)}°`);
      }
      const tilt = Math.atan2(P(12)[1] - P(11)[1], Math.abs(P(12)[0] - P(11)[0])) * 180 / Math.PI;
      tag(ctx, hm[0] + 12, hm[1] - 30, `pelvis ${tilt >= 0 ? '+' : ''}${tilt.toFixed(0)}°`);
    }
  }
  function drawMeasure(ctx, sc) {
    const m = st.measure; if (!m.length) { tag(ctx, 10, 24, 'Measure: click 3 points (middle = joint)'); return; }
    ctx.strokeStyle = '#facc15'; ctx.fillStyle = '#facc15'; ctx.lineWidth = 2.5;
    ctx.beginPath(); m.forEach(([x, y], k) => (k ? ctx.lineTo(x * sc, y * sc) : ctx.moveTo(x * sc, y * sc))); ctx.stroke();
    m.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x * sc, y * sc, 5, 0, 7); ctx.fill(); });
    if (m.length === 3) {
      const v1 = [m[0][0] - m[1][0], m[0][1] - m[1][1]], v2 = [m[2][0] - m[1][0], m[2][1] - m[1][1]];
      const a = Math.acos((v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2))) * 180 / Math.PI;
      tag(ctx, m[1][0] * sc + 12, m[1][1] * sc - 14, `${a.toFixed(1)}° (bend ${(180 - a).toFixed(1)}°)`);
    }
  }
  window.addEventListener('resize', draw);

  // ---------------- segments
  function renderSegments() {
    const c = session.clips[st.clipIdx], pose = st.pose;
    if (!pose) { $('#rv-segs').innerHTML = ''; $('#rv-seglist').innerHTML = ''; return; }
    const dur = video.duration || pose.duration || 1;
    $('#rv-segs').innerHTML = (c.segments || []).map((s) => `<div class="tl-seg ${s.skip ? 'skip' : ''}" data-id="${s.id}" style="left:${pose.t[s.start] / dur * 100}%;width:${(pose.t[s.end - 1] - pose.t[s.start]) / dur * 100}%;background:${VCOL[s.view]}">${VIEW_LABEL[s.view]}</div>`).join('') +
      (c.segments || []).flatMap((s) => Object.values(s.metrics?.keyframes || {}).flat().map((f) => `<div class="tl-kf" data-f="${f}" style="left:${pose.t[f] / dur * 100}%"></div>`)).join('');
    $('#rv-tl').onclick = (e) => {
      const kf = e.target.closest('.tl-kf'); if (kf) return seekTo(+kf.dataset.f);
      const r = $('#rv-tl').getBoundingClientRect(); video.pause(); video.currentTime = (e.clientX - r.left) / r.width * dur;
    };
    $('#rv-seglist').innerHTML = (c.segments || []).length ? `<div class="hint">${c.test === 'run' ? 'Views found in this clip. Fix the view if the AI got it wrong, or exclude a part (e.g. a turn).' : 'Analysed range of this test.'}</div>` + c.segments.map((s, k) => `
      <div class="seg" data-k="${k}"><span class="dot" style="background:${VCOL[s.view]}"></span>
        <b>${pose.t[s.start].toFixed(1)}–${pose.t[s.end - 1].toFixed(1)} s</b>
        ${c.test === 'run' ? `<select data-k="${k}" class="sv">${Object.entries(VIEW_LABEL).map(([v, l]) => `<option value="${v}" ${v === s.view ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
        <label><input type="checkbox" class="sk" data-k="${k}" ${s.skip ? 'checked' : ''}> exclude</label>
        <span class="muted small">${s.metrics ? segSummary(s.metrics) : s.skip ? 'excluded' : 'no measurement'}</span></div>`).join('') : `<div class="hint">${c.error ? '⚠ ' + esc(c.error) : 'No usable body tracking in this clip.'}</div>`;
    const changed = async () => { $('#rv-seglist').insertAdjacentHTML('afterbegin', '<div class="hint">Re-measuring…</div>'); await remeasure(session, [c.id]); await save(); renderSegments(); draw(); };
    root.querySelectorAll('.sv').forEach((el) => (el.onchange = () => { c.segments[+el.dataset.k].view = el.value; c.segments[+el.dataset.k].auto = false; changed(); }));
    root.querySelectorAll('.sk').forEach((el) => (el.onchange = () => { c.segments[+el.dataset.k].skip = el.checked; changed(); }));
  }
  const segSummary = (m) => {
    if (m.kind === 'run_side') return `${m.strides} strides · knee ${m.knee_peak_stance ?? '–'}° · hip ext ${m.hip_extension ?? '–'}°`;
    if (m.kind === 'run_frontal') return `width R ${m.step_width_R ?? '–'} / L ${m.step_width_L ?? '–'}`;
    if (m.kind === 'squat') return `${m.reps} reps · depth ${m.depth ?? '–'}% · knee in ${m.valgus ?? '–'}°`;
    if (m.kind === 'bridge') return `${m.reps} reps · hip ${m.hip_angle ?? '–'}°`;
    return '';
  };

  // ---------------- findings & review
  function renderScore() {
    const s = formScore(session.result?.findings || [], session.review.items);
    $('#rv-score').innerHTML = `Score <b>${s}</b> · ${grade(s)}`;
  }
  function renderFindings() {
    const F = session.result?.findings || [];
    const items = session.review.items;
    $('#rv-findings').innerHTML = F.length ? F.map((f) => {
      const it = items[f.id] || {};
      const [lab, col] = SEV[f.severity];
      return `<div class="fc ${st.focus === f.id ? 'focus' : ''}" style="border-left-color:${col}" data-id="${f.id}">
        <div class="fh"><span class="tagc" style="background:${col}">${lab}</span><b>${esc(f.title)}</b></div>
        <div class="fs">${esc(f.seen)}</div>
        ${f.why ? `<div class="fw">${esc(f.why)}</div>` : ''}
        ${f.weak ? `<div class="fw"><b>Weak point:</b> ${esc(f.weak)}</div>` : ''}
        ${f.injuries.length ? `<div class="chips">${f.injuries.map((i) => `<span class="chip b">${esc(i)}</span>`).join('')}</div>` : ''}
        ${f.fixes.length ? `<div class="chips">${f.fixes.map((e) => `<span class="chip g">${esc(EXERCISES[e][0])}</span>`).join('')}</div>` : ''}
        ${f.refs.length ? `<div class="refs">${f.refs.map((r, k) => `<button class="ref" data-k="${k}">▶ ${esc(r.label)}</button>`).join('')}</div>` : ''}
        ${f.severity !== 'good' ? `<div class="verdict">
          ${['agree', 'disagree', 'unsure'].map((v) => `<button class="vb ${v} ${it.status === v ? 'on' : ''}" data-v="${v}">${{ agree: '✓ Agree', disagree: '✗ Disagree', unsure: '? Unsure' }[v]}</button>`).join('')}
          <input class="vn" placeholder="Note (optional)" value="${esc(it.note || '')}"></div>` : ''}
      </div>`;
    }).join('') : '<div class="card muted">No findings yet. Add clips with more views or tests.</div>';
    root.querySelectorAll('.fc').forEach((el) => {
      const f = F.find((x) => x.id === el.dataset.id);
      el.querySelectorAll('.ref').forEach((b) => (b.onclick = () => {
        const r = f.refs[+b.dataset.k]; st.focus = f.id;
        const k = session.clips.findIndex((c) => c.id === r.clip);
        if (k >= 0) loadClip(k, r.frame);
        root.querySelectorAll('.fc').forEach((x) => x.classList.toggle('focus', x === el));
        $('#rv-player').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }));
      el.querySelectorAll('.vb').forEach((b) => (b.onclick = () => {
        const it = items[f.id] = items[f.id] || {};
        it.status = it.status === b.dataset.v ? null : b.dataset.v; it.at = new Date().toISOString();
        save();
      }));
      const n = el.querySelector('.vn');
      if (n) n.oninput = () => { (items[f.id] = items[f.id] || {}).note = n.value; clearTimeout(st.t2); st.t2 = setTimeout(() => save(false), 500); };
    });
    renderMeasures();
  }
  function renderMeasures() {
    const rows = [];
    for (const c of session.clips) for (const s of c.segments || []) {
      if (!s.metrics) continue;
      const m = s.metrics;
      const name = `${TESTS[c.test]}${c.test === 'run' ? ' · ' + VIEW_LABEL[s.view] + (c.phase !== 'single' ? ' · ' + phaseLabel(c.phase) : '') : ' · ' + (c.leg === 'R' ? 'right' : 'left') + ' leg'}`;
      const kv = Object.entries(m).filter(([k, v]) => !['kind', 'keyframes', 'series', 'leg', 'view', 'pelvis_reliable'].includes(k) && v != null);
      rows.push(`<tr><th colspan="2">${esc(name)}</th></tr>` + kv.map(([k, v]) => `<tr><td>${k.replace(/_/g, ' ')}</td><td>${v}</td></tr>`).join(''));
    }
    $('#rv-mtable').innerHTML = `<table class="mt">${rows.join('')}</table>`;
  }

  renderTabs(); renderScore(); renderFindings();
  if (session.clips.length) await loadClip(0);
}

export function exportSession(session, athlete) {
  const data = { app: 'formlab', version: 1, exported: new Date().toISOString(), athlete, session };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `FormLab ${athlete.name} ${session.date}.formlab.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
