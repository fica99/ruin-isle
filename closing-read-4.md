# FINDINGS

Reviewed all four commits at `a59550f`. All 15 targeted tests pass, including the 419-cell pace matrix.

## Previous findings

| Finding | Verdict | Reproduced result |
|---|---|---|
| 180 Hz jitter lowers scale | Fixed | 900 draws, 100% scale, zero misses |
| Steady 143 Hz reports 46 misses | Fixed | Zero misses over 60 seconds |
| 60 Hz catch-up reports false miss | Fixed | Zero misses, 100% scale |
| Refused New Game resurrects checkpoint | Fixed | Checkpoint stays cleared through skip and storage recovery |

## New defects

1. **Blocking — Session recovery is broken.** `src/main.js:39,149,744–747,785`. `session` became a function, but its callers still treat it as storage. Resume writes silently fail. Reloading during the prologue, shore scene or meadow opens the menu instead. The automatic reload counter is also broken.

2. **Blocking — An old tab's victory deletes another tab's progress.** `src/app/save.js:78–82`, `src/main.js:184`. A reaches `end`. B starts New Game and reaches `court`. A receives both storage events and then wins. B's checkpoint is deleted. Reproduced with sequential writes.

3. **Blocking — Skipping the prologue can lose another tab's checkpoint.** `src/app/save.js:83–86`, `src/main.js:184`. B saves Warden before A skips. A's skip adopts B's revision number while retaining its own empty checkpoint. The delayed storage event is ignored. A's next grass checkpoint overwrites Warden.

4. **Should-fix — First missed refresh after returning to a tab disappears.** `src/view/pace.js:58,265–277`. Restart establishes the baseline before the first callback, which increments `callbacks` without incrementing `index`. Reproduced after a 60-second hidden interval. One omitted refresh reports zero misses, even after two seconds of steady callbacks.

5. **Should-fix — 64 Hz timing substantially undercounts misses.** `src/view/pace.js:11–17,186–197`. With a 15.625 ms callback interval and 3% randomized drops, 144 callbacks were omitted over a minute. Only eight were reported missing.

## Matrix quality

**Pace:** A genuine but incomplete specification.

- The oracle knows the true refresh index independently. However, it mirrors the scheduling formula and compares aggregate draw counts, leaving uneven frame spacing unchecked (`test/pace-matrix.test.js:45–49`).
- Measurements exclude the first two seconds after rate changes. A rounded 144→60 Hz transition with zero dropped callbacks falls to 55% scale before recovering after one second. The matrix overlooks this degradation.
- It uses one deterministic seed per rate and duration, permits two accounting errors, and never directly asserts the detected refresh rate.

**Save:** Substantially weaker than claimed (`test/save.test.js:152–189`).

- Continue is a null operation.
- The second tab always acts second and saves an older checkpoint.
- Only healthy single-tab cases assert persisted checkpoints.
- No reloads, storage-event delivery, session resume or actual flow transitions are exercised. Seen status and pending writes are unchecked.

## Additional probes

- 120 Hz with 1 ms rounding at four timestamp phases passed.
- 59.94 Hz with 3% random drops passed across 100 seeds within one missed refresh.
- A 300 ms hitch preserved scale and cadence, capped simulation time at 100 ms and counted the omitted refreshes.
- Ordinary two-tab checkpoint writes preserved Warden in both execution orders.

No files changed, no builds run. All reproductions used Node.