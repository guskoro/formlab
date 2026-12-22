# FormLab: running form & single-leg strength assessment

**Live:** https://guskoro.github.io/formlab/

FormLab analyses running form and single-leg strength from phone videos and turns them into an
InBody-style assessment sheet. The pose AI (Google MediaPipe Pose Landmarker) runs **inside the browser**.
Videos and results stay on the user's device; nothing is uploaded.

## What the MVP does (phase 1)

1. **Runner profiles** with injury history (stored in the browser).
2. **Upload**: one video that shows the runner from behind, the right, the front and the left
   (FormLab splits it by camera view automatically), or separate clips per view and per test.
   Running (fresh / tired), single-leg squat, step-down and single-leg bridge.
3. **Analysis**: 21 body points per frame → cadence, landing position, shin and knee angles, hip extension,
   trunk lean, step width, knee drifting inward, pelvic drop (still camera only), squat depth & knee control,
   bridge hip extension, left-vs-right symmetry, fresh-vs-tired change.
4. **Findings**: what we saw → weak point → related injuries → exercises (with dose).
5. **Review panel** for a doctor or coach: video with skeleton overlay, frame-by-frame stepping, automatic
   angle labels, a manual 3-point angle tool, "▶ show me" on every finding, view and segment corrections,
   and *Agree / Disagree / Unsure + note* per finding. Rejected findings don't count toward the score.
6. **Report**: an InBody-style A4 sheet (form score, mechanics bars with normal ranges, left–right balance,
   strength tests, findings with review status, exercise prescription, key frames, score history), ready to print.
7. **History & progress charts** per runner, **export/import** of a session file to share with a clinician.

## Roadmap

- **Phase 2:** accounts for runners and clinicians, cloud history, sharing a session with a doctor.
- **Phase 3:** free overview vs paid full report; paid clinician consultations; strength-program subscription.

## Run locally

Any static web server works (it must support HTTP range requests so videos can seek):

```bash
npx serve .          # or: python3 -m http.server
```

Then open http://localhost:3000. Chrome, Edge or Safari, ideally with a GPU.
iPhone HEVC videos play in Safari and Chrome on Mac. For other browsers, set iPhone → Settings → Camera →
Formats → **Most Compatible**.

## Code map

| Path | What |
|---|---|
| `js/pose.js` | MediaPipe in the browser, frame-by-frame tracking (21 points incl. heels/toes) |
| `js/engine/views.js` | camera-view detection per frame + splitting one video into view segments |
| `js/engine/metrics.js` | all biomechanics metrics |
| `js/engine/findings.js` | thresholds → findings → exercises; form score |
| `js/engine/session.js` | groups clips into one assessment |
| `js/review.js` | verification panel |
| `js/report.js` | InBody-style sheet |
| `js/db.js` | IndexedDB storage (athletes, sessions, videos, poses) |
| `vendor/mediapipe`, `models/` | MediaPipe Tasks Vision 1.5.0 + pose_landmarker_full (Apache-2.0), served locally |

Screening tool, not a medical device. Movement patterns indicate injury *risk*; 2D video gives estimates (±3–5°).
