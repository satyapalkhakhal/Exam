# Camera proctoring: plan

Status: step 1 built (nginx camera permission, schema, pause / resume / end API, HOD alert email) on 2026-12-20; step 2 built (camera check before Start, face-missing / camera-lost countdown and pause on the exam screen, paused screen that carries on after a resume) on 2026-12-21. step 3 built ("Paused exams" admin page with Resume / End, the same buttons on the candidate page, a count in the sidebar) on 2026-12-23. step 5 built in a stricter form (looking away, phone, second person; see "Strict checks") on 2026-12-23. Step 4 built (snapshots, see "Snapshots as built") on 2026-12-28. Covers the BRD2 "Proctoring" and "Camera & Pause" items.

## Decisions

| # | Question | Decision |
|---|---|---|
| Q6 | Camera mandatory? | Yes, for every TEST round (not PROJECT or INTERVIEW rounds). |
| Q7 | Where are captures stored? | The existing object storage bucket (same as resumes), under `proctoring/`. |
| Q8 | Vendor? | Build it ourselves. Detection runs in the candidate's browser with open-source models; no paid service. |
| Q9 | Moving away from the camera? | A violation. Face missing for 10 s **pauses** the exam and alerts the HOD. |
| Q10 | Timer while paused? Who resumes? | The timer stops. The candidate's department HOD (or a Super Admin) resumes or ends the exam. |
| — | What is saved? | Snapshots only, no video: one at start, one every 90 s, one at every violation. |
| — | Checks in v1 | Face missing, more than one person, camera disconnected/blocked, phone in view. |

## Strict checks (decided 2026-12-23; replaces the milder rules below where they differ)

| Seen by the camera | Pauses after |
|---|---|
| Face not visible | 2 s |
| Looking away: head turned, or eyes clearly off the screen | 2 s |
| More than one person | 2 s |
| Phone | 3 s (about 3 sightings) |
| Camera disconnected or blocked | 10 s (usually a technical fault) |

- Every problem shows a warning at once and is logged; every pause emails the department's HOD **and all active Super Admins**, who act as HR.
- The times are `PROCTOR_PAUSE_GRACE_SECONDS` in `packages/shared/src/schemas/exam.ts`; the angles are `ATTENTION_LIMITS` in `apps/web/src/lib/proctor/attention.ts`. Small natural movements stay inside them. Each candidate's normal position is measured in the first 2 s of the exam and after every resume (up to 12 degrees off straight ahead).
- Head down (tightened 2026-12-24): 10 degrees below the candidate's normal position counts as looking away, and starting with the head down does not make that normal. A head bent over the desk measures only about 15 degrees, so the earlier 20 missed it. Part of the webcam's own tilt is taken off. A face in view whose angle cannot be measured also counts, after 3 samples.
- So looking at the keyboard for 2 s usually pauses the exam, also on written questions.
- Repeated glances (2026-12-24): looking away or face out of view for 6 s in total within the last 30 s also pauses, even when each glance is under 2 s. Logged with the same reason as a long one. Limits: `GLANCE_LIMIT` in `apps/web/src/lib/proctor/faceWatch.ts`. A pause and resume starts the count again.
- Not caught: glances that stay under that total, and moving only the eyes a little.
- Distance (2026-12-24): candidates are told to sit a bent arm's length away (elbow to fingertips, 40-50 cm), a natural typing position. The face must fill 22-60% of the picture height (about 28% at a normal laptop position). Start stays disabled outside that; during the exam it is an on-screen message only, never a pause and not logged. Limits: `FACE_HEIGHT_LIMITS` in `apps/web/src/lib/proctor/distance.ts`.
- Models: MediaPipe Face Landmarker (3.8 MB, head and eyes) and EfficientDet-Lite0 (4.6 MB, phone, every 1.5 s), served from `/proctor/models/`. A phone held up close is often labelled "laptop", so a laptop or remote held in front of the candidate also counts (`lib/proctor/phone.ts`).
- If one of these two models cannot run, the exam goes on with the other checks and the timeline shows "A camera check could not run on this computer".

## Snapshots as built (2026-12-28)

- **When:** one when the exam screen opens, one every 90 s, one when a violation starts. Violations less than 10 s apart share a picture, but one that pauses the exam always has its own. A lost camera gives no picture. Rules: `apps/web/src/lib/proctor/snapshotPlan.ts`.
- **What:** a JPEG at most 640 px wide. No video, no sound. The camera check and the exam instructions tell the candidate that pictures are saved.
- **Upload:** `POST /api/candidate/exams/:applicationId/proctor/snapshot` (multipart; JPEG only, 300 KB, 1,000 per attempt). A failed upload is retried twice (after 5 s and 20 s), then dropped; it never disturbs the exam.
- **Storage:** the resume bucket, `proctoring/<attemptId>/<uuid>.jpg`. Needs the `STORAGE_*` settings; without them nothing is saved and the exam goes on.
- **Review:** "Snapshots" tab on the candidate page, and the latest violation picture on Paused exams. Needs the Camera proctoring feature; an HOD sees their own department only. Opening the tab is audited as `PROCTOR_SNAPSHOTS_VIEWED`.
- **Deletion:** `purge-candidates` deletes them with the candidate's other personal data. Nothing deletes them on a schedule yet (see "Still open").

## What the candidate sees

1. **Camera check before Start** (exam detail page). The browser asks for camera permission; a live preview appears; Start stays disabled until one face is seen. A denied permission shows how to allow it in the browser.
2. **During the exam** a small preview sits in a corner of the exam screen.
3. **Warnings** appear at once and are logged:
   - Face missing: "We can't see your face. Look at the screen." with a 10-second countdown.
   - More than one person: warning, snapshot, logged. No pause.
   - Phone in view: warning, snapshot, logged. No pause.
   - Camera disconnected, blocked or permission revoked: handled like face missing (10-second countdown).
4. **Pause.** If the face (or the camera) is still missing after 10 s, the exam pauses: questions are hidden, the timer stops, answers already saved are kept. The screen says the exam is paused and the HOD has been told. It returns to the exam on its own as soon as the HOD resumes it.

## What the HOD sees

- An **email** at the moment of the pause: candidate name and code, job profile, round, drive, the reason ("Face not visible for 10 seconds"), the time, and a link to the candidate.
- A **"Paused exams"** page (only their department's candidates; a count shows in the sidebar): reason, when, time left, the last snapshots (step 4), and two buttons, also on the candidate page the email links to:
  - **Resume**: the exam continues with exactly the time that was left.
  - **End exam**: the exam is submitted with the answers saved so far (recorded as ended by proctoring).
- On the candidate page, a **Proctoring** section: every warning and pause with time and snapshot, for review during marking.

If a job profile has no department or the department has no HOD, the alert goes to the Super Admins instead.

## How it works

### Browser (apps/web)

- **Library:** MediaPipe Tasks Vision (Apache-2.0). One package gives both detectors:
  - Face detector (BlazeFace short range): face missing / more than one face. Runs every 500 ms.
  - Object detector (EfficientDet-Lite0, COCO classes include "cell phone"): runs every 3 s, to keep low-end laptops responsive.
- The model files and WASM runtime are **served from our own site** (`/models/…`), not a CDN, so it works on locked-down college networks.
- The face detector needs WebGL. Without it the camera check says so and Start stays disabled; if it stops working during the exam it counts as a lost camera (countdown, then pause).
- The 10-second face-missing timer runs in the browser; the pause request is sent when it expires.
- Snapshots: 640×480 JPEG at about 40 KB, so roughly 1–2 MB per candidate per hour.

### API (apps/api)

- **Schema (one migration):**
  - `AttemptStatus` gains `PAUSED`; `SubmitType` gains `PROCTOR_ENDED`.
  - `exam_attempts` gains `paused_at`, `pause_reason`, `remaining_ms`.
  - New `proctor_snapshots` table: attempt, kind (`START`, `PERIODIC`, `VIOLATION`), reason, object key, taken at.
  - `exam_rounds` gains `camera_required` (default true for TEST rounds).
- **Candidate endpoints:**
  - `POST /exam/:id/proctor/snapshot`: image upload, stored as `proctoring/<attemptId>/<time>.jpg`.
  - `POST /exam/:id/proctor/event`: warning (multiple people, phone) or pause (face missing, camera lost). Logged in `activity_logs`.
  - The exam state the candidate already polls gains `paused` and the reason.
- **Pause** (one transaction, under the attempt row lock): status `PAUSED`, save the time left, cancel the auto-submit job, queue the HOD email. While paused, answer saves are refused.
- **Resume** (HOD/Super Admin): `endsAt = now + time left`, status back to `IN_PROGRESS`, auto-submit job rescheduled. Audited.
- **End** (HOD/Super Admin): submit as `PROCTOR_ENDED`. Audited.
- The one-minute sweep and the auto-submit worker skip `PAUSED` attempts, so a paused exam is never auto-submitted.
- **Feature Control:** a new "Proctoring" switch (review snapshots, resume/end exams), on for HOD and Super Admin by default.

### Deployment

- **nginx:** `Permissions-Policy` allows `camera=(self)` (step 1). The CSP allows `script-src 'self' 'wasm-unsafe-eval'` so the face detector's WebAssembly can compile, and `location /proctor/` serves the runtime (`/proctor/wasm/`, copied from `@mediapipe/tasks-vision` by `vite.config.ts`) and the model (`apps/web/public/proctor/models/blaze_face_short_range.tflite`) with the `application/wasm` type. The WASM is about 14 MB, downloaded once per candidate when the camera check opens; adding `application/wasm` to nginx's `gzip_types` makes it roughly 4 MB.
- **Events logged:** `FACE_MISSING` / `FACE_VISIBLE`, `CAMERA_LOST` / `CAMERA_RESTORED` (from the page), `EXAM_PAUSED` / `EXAM_RESUMED` / `EXAM_ENDED_BY_PROCTOR` (from the server); all appear on the marking timeline.
- The camera only works over HTTPS (UAT and production already are) or on `localhost`.

## Limits to be aware of

- Detection runs on the candidate's computer, so a technically skilled candidate could tamper with it. The snapshots are the evidence the HOD reviews; the detection only raises alerts.
- Poor lighting or a weak webcam can cause false "face missing" warnings. The 10-second grace and the HOD resume button exist for this.
- Phone detection is the least reliable check: a phone held below the camera is not seen, and some objects may be mistaken for a phone. It only warns, never pauses.

## Still open

- **Nobody resumes:** what happens if the HOD doesn't act? Proposal: the exam stays paused, and the HOD dashboard and a daily reminder email show it until someone resumes or ends it.
- **How many pauses:** should a candidate who is paused several times (say 3) be ended automatically? Proposal: no automatic end in v1; the HOD sees the count.
- **Retention:** how long snapshots are kept. Proposal: 180 days, then deleted by a scheduled job.

## Build order

1. nginx header, schema migration, pause/resume/end in the API with tests (timer maths, sweep and auto-submit skip paused attempts, saves refused while paused).
2. Camera check before Start and the face-missing / camera-lost pause on the exam screen.
3. HOD email, "Paused exams" list, resume/end buttons.
4. Snapshots to the bucket and the Proctoring section on the candidate page.
5. Multiple people and phone detection.

## How to test

- **Unit / integration (API):** pause stores the right time left; resume sets `endsAt` correctly; a paused attempt is skipped by the sweep and the auto-submit job; saves are refused while paused; only the right department's HOD can resume.
- **Automated browser tests:** Chrome's fake camera feeds a video file in place of a webcam:
  `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=face.y4m`.
  One clip with a face, one empty room, one with two people, one with a phone.
- **Manual on UAT** with a real webcam (and the demo candidates, OTP 123456):
  1. Deny camera permission: Start stays disabled with instructions.
  2. Allow it: preview shows, Start enables once your face is seen.
  3. Look away or cover the camera for under 10 s: warning only.
  4. Over 10 s: exam pauses, timer stops, HOD gets the email.
  5. HOD resumes: the exam continues with the same time left.
  6. A second person in view, then a phone: warnings and snapshots, no pause.
  7. Unplug the webcam mid-exam: countdown, then pause.
  8. Check the snapshots on the candidate page.
