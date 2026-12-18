# FINDINGS

Reviewed all five commits at `738e40c`. All five original reproductions are fixed. Three new regressions remain.

## Previous findings

| # | Verdict | Evidence |
|---|---|---|
| 1 | Fixed | Outdated tab wins. Both memory and storage retain the newer Warden checkpoint. Continue restores it. `save.js:85–98`, `main.js:174–176`. |
| 2 | Fixed | Blocked storage and simulated quota failure preserve new checkpoints in memory. Recovery can persist them. See new finding below. |
| 3 | Fixed | Original 180 Hz pattern produces exactly 900 draws, zero misses. |
| 4 | Fixed | Omitting every tenth callback at 60 Hz reports exactly 30 missed refreshes. |
| 5 | Fixed | `sandAt(-5.4, 91)` returns false at 7.81 m elevation. The beach still returns true. `meadow/land.js:10`. |

## New defects

1. **Should-fix — New Game can resurrect a cleared checkpoint.** `src/app/save.js:45,90`.

   Storage refuses writes. The player confirms New Game, clearing the checkpoint in memory, then skips the prologue. The subsequent `seen:true` save reports success without writing anything and restores the old checkpoint from storage.

   Reproduced with continuing quota failure. Commit `1eae02b` keeps the checkpoint cleared. HEAD restores the puzzle checkpoint.

2. **Should-fix — Timestamp jitter unnecessarily lowers resolution.** `src/view/pace.js:243–249`.

   Constant 180 Hz with timestamps `round(i*1000/180 + (i%6===2 ? 2 : -2))`.

   Before these commits, the game draws 900 pictures at 100% scale. HEAD draws the same 900 pictures with zero reported misses but reduces scale to **55%**. No callbacks were omitted.

3. **Should-fix — Steady callbacks produce false missed-refresh statistics.** `src/view/pace.js:125,238–241`.

   A steady 143 Hz callback stream for 60 seconds reports 46 missed refreshes at HEAD versus zero before the changes. The wider rate-snapping tolerance and accumulated timing error create false misses.

## Pace verification

| Probe | Result |
|---|---|
| 240 Hz jitter | 800/800 draws |
| 144 Hz jitter, three patterns | 720/720 draws each |
| 180 Hz original jitter | 900/900 draws |
| 60 Hz catch-up | 0 misses |
| 60 Hz longer catch-up pattern, `test/pace.test.js:161` | 1 false miss |
| Single 120-refresh hitch | Exactly 120 misses, counted once |

All 12 targeted pace, save and flow tests passed. Confirmed stale New Game, unchanged-write counter and storage recovery scenarios.

No files changed. No builds or browser runs performed.