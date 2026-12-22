// Runs a full assessment: track → split views → measure → findings → key frames. All in the browser.
import { extractPose } from './pose.js';
import { autoSegments, measureSegment, assemble, summary } from './engine/session.js';
import { captureFrames } from './draw.js';
import { db } from './db.js';

export function keyframesOf(seg) {
  const kf = seg.metrics?.keyframes || {};
  return Object.values(kf).flatMap((a) => a.slice(0, 2));
}

/** Re-run metrics for every segment and rebuild findings (after a segment edit). */
export async function remeasure(session, clipIds = null) {
  for (const c of session.clips) {
    if (clipIds && !clipIds.includes(c.id)) continue;
    const pose = await db.pose(c.id);
    if (!pose) continue;
    for (const s of c.segments) s.metrics = measureSegment(c, pose, s);
    const vid = await db.video(c.id);
    if (vid) {
      const need = c.segments.flatMap(keyframesOf).filter((f) => !session.frames?.[`${c.id}:${f}`]);
      const imgs = await captureFrames(vid, pose, [...new Set(need)]);
      session.frames = session.frames || {};
      for (const [f, url] of Object.entries(imgs)) session.frames[`${c.id}:${f}`] = url;
    }
  }
  return refresh(session);
}

/** Rebuild findings/score from stored metrics + review. */
export function refresh(session) {
  const a = assemble(session.clips, session.review?.items || {});
  session.result = { findings: a.findings, plan: a.plan, score: a.score, summary: summary(a), runSide: a.runSide, runFront: a.runFront, frontViews: a.frontViews, tests: a.tests };
  return session;
}

/**
 * clips: [{id, file, test, phase, leg, fixed, slowmo}]
 * onEvent(clipId, stage, frac, msg)
 */
export async function runAssessment(session, files, onEvent) {
  session.frames = session.frames || {};
  for (const c of session.clips) {
    if (c.segments?.length) continue; // already analysed
    const file = files[c.id];
    try {
      onEvent(c.id, 'tracking', 0, '');
      const pose = await extractPose(file, { onProgress: (p) => onEvent(c.id, 'tracking', p, ''), slowmo: c.slowmo || 1 });
      c.fps = pose.fps; c.fileFps = pose.fileFps; c.duration = pose.duration; c.W = pose.W; c.H = pose.H;
      onEvent(c.id, 'measuring', 1, '');
      await db.putPose(c.id, pose);
      await db.putVideo(c.id, file);
      c.segments = autoSegments(c, pose);
      for (const s of c.segments) s.metrics = measureSegment(c, pose, s);
      const frames = [...new Set(c.segments.flatMap(keyframesOf))];
      const imgs = await captureFrames(file, pose, frames);
      for (const [f, url] of Object.entries(imgs)) session.frames[`${c.id}:${f}`] = url;
      const views = c.segments.map((s) => s.view).join(', ');
      onEvent(c.id, 'done', 1, c.test === 'run' ? `${c.segments.length} view${c.segments.length > 1 ? 's' : ''} found: ${views}` : 'measured');
    } catch (e) {
      console.error(e);
      c.error = String(e.message || e);
      c.segments = [];
      onEvent(c.id, 'error', 1, c.error);
    }
    await db.putSession(refresh(session));
  }
  session.status = 'analysed';
  refresh(session);
  await db.putSession(session);
  return session;
}
