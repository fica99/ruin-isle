# FINDINGS

B1 is fixed for ordinary checkpoint writes. A **blocking save regression** remains when an outdated tab wins.

## Fix-round-2 verification

**Stage**

- **S6 — Fixed.** Second resize reapplies the memory cap (`src/view/view.js:470`).
- **S7 — Fixed.** The requested jitter pattern produces exactly 800 draws. Verified directly (`src/view/pace.js:179–188`, `test/pace.test.js:53–57`).
- **N1 — Fixed.** Two late refreshes count as two misses. Verified at 60, 120, 144 and 240 Hz (`src/view/pace.js:234–237`).
- **N16 — Partly.** Documented as permitted (`docs/known-issues.md:39`).

**Lab**

- **S2 — Fixed.** Sync precedes both simulation and card selection. Seed-7 chest regression test exists (`src/main.js:269,491`, `test/lab.test.js:167–195`).
- **N7 — Partly.** Replay identifies a 60-call interval. The exact differing call remains unknown (`src/lab/record.js:136–143`).
- **N8 — Partly.** PID and token are checked, but a timeout alone still skips the smoke (`tools/smoke.py:247–258`).
- **N9 — Fixed.** Concurrent Mac benchmarks use a nonblocking exclusive lock (`tools/bench.py:138–149,205`).
- **N10 — Fixed.** SSH timeout includes waiting and per-device time (`tools/bench.py:240–241`).
- **N15 — Partly.** Both courts detect the final wave, but reaching the 30-second limit silently accepts an unfinished fight (`src/lab/speed.js:27–32,302–304`).
- **N18 — Partly.** Nested traces are preserved. Audio notices detected by the final assertion produce blank screenshots because the tabs have already navigated away (`tools/smoke.py:138–147,328–335`).

**Temple**

- **S3 — Fixed.** Updated face depths cover the buttresses and plinth with margins and finer sampling (`src/view/stages/temple/camera.js:14–17,31–41`).
- **S4 — Fixed.** Sweep crest now uses the hero's current distance directly (`src/view/effects.js:431–435`).
- **S8 — Fixed.** Existing cloth is no longer integrated during still frames (`src/view/hero.js:139–146,445–450`).
- **N3 — Fixed by geometry.** The new camera position and 76° lens encompass the throw and both tower lights at the requested aspect ratio (`src/view/stages/temple/shots.js:103–105`). Rendering unverified.
- **N4 — Partly.** The obsolete SEA clamp is removed. Dead calm-specific calculations remain at lines 85–91, overridden at 100–105 of `shots.js`.

**Shell**

- **B1 — Fixed.** Own writes adopt their revision. Node and consecutive-checkpoint browser checks exist (`src/app/save.js:69–72`, `test/save.test.js:49–55`, `check.py:641–648`).
- **S1 — Fixed.** Stale checkpoint effects perform no write or counter increment (`src/app/save.js:63–68`).
- **S5 — Fixed.** Destination survives reload through the shore resume marker (`src/app/flow.js:46–48,55–58,205–208`).
- **N2 — Fixed.** Card selection is blocked during picture changes (`src/main.js:268`).
- **N5 — Fixed.** Temple gate sinking triggers grind (`src/main.js:497`).
- **N6 — Partly.** The land test still classifies elevated terrain as sand (`src/main.js:631`).
- **N11 — Fixed.** Forced quality disables Picture selection and explains why (`src/main.js:780–782`).
- **N12 — Partly.** Storage is protected immediately, but the in-memory checkpoint is lost. See below.
- **N13 — Partly.** Documented as permitted (`docs/known-issues.md:38`).
- **N14 — Fixed.** All three requested documentation updates exist (`docs/architecture.md:63,78,87`).
- **N17 — Partly.** First-pad tap works. Switching to another connected pad still drops its first one-frame tap (`src/input.js:183,210`).

## New defects

1. **Blocking — Outdated win discards the newer checkpoint in memory.** `src/main.js:173–180`. Entering `result` makes `inRun()` false. The fallback then compares the newly adopted revision against itself and applies `checkpoint: null`. Reproduced with an older puzzle save and a newer Warden save. Continue starts over, and subsequent checkpoints can overwrite the newer progress.

2. **Should-fix — Unavailable storage loses in-memory progress.** `src/app/save.js:73`, `src/main.js:177`. When storage is blocked or full, `latest` is null, making the fallback unreachable. Leaving for the menu loses the checkpoint even within the same page.

3. **Should-fix — Pace loses draws at 180 Hz.** `src/view/pace.js:179–188,244`. With `round(i*1000/180 + (i%4===0 ? -2 : 2))`, the new code draws 775 pictures instead of 900 over ten seconds. The preceding implementation draws 900. The new missed count is zero.

4. **Should-fix — Repeated real misses disappear from statistics.** `src/view/pace.js:235–238`. On a 60 Hz screen, omit every tenth callback. For 30 actual missed refreshes, the preceding implementation reports 29 and the new one reports zero.

5. **Note — Sand sounds extend into elevated terrain.** `src/main.js:631`. At `(-5.4, 91)`, the ground is 7.81 m high and traversable, but the new condition selects sand despite the terrain shader applying no sand there (`src/view/stages/meadow/grass.js:66`).

Read-only review of all 11 commits completed. Targeted Node probes confirmed the save and pace defects. No files changed, builds or browser runs performed.