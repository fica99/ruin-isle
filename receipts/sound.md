## Lane receipt: sound (run `prologue`)

**Head** 250893d on `game/score-and-storm`, base `524bfaa` (lab final). Draft PR #7 → `game/test-lab`. One more restack onto the temple's final head is expected.
**Commits:** e84e397 implementation · 86446fd fix round 1 (21 findings) · d828c14 fix round 2 (12 findings) · 250893d measurement hook (play cost apart).

### Gates
- **Design:** ran: the validated `designs/sound.md` with its refinements; driver decisions: `npm run listen` committed, `sound` smoke case, speed page waits for `sound.settled()`.
- **Code Review:** ran: 3 native reviewer legs (inside, outside, quality) + Codex `gpt-6.2-sol` high review, DONE → 21 verified findings fixed (worst: NaN AudioParam throw on bar-timed part changes; a pending `resume()` blocking gesture resume; noise at device rate breaking the 8 MiB budget at 96 kHz; queue not honouring idle time). Fix-delta: 1 native leg + Codex review, DONE → 12 findings fixed in round 2 (speed status selector, double start after Again, bench measured a silent game, music instance and voice bookkeeping, Escape is not activation, teleport footsteps, idle step threshold, noise refill, smoke skip independent of game state). `simplify: folded-into-review`.
- **Ranges no first-order pass read:** `86446fd..250893d` (fix round 2 and the measurement hook: read by the lane only, per the rule that fixing a fix-delta finding starts no further round).
- **Live Test:** ran, tier boot smoke with sound on (reason: engine behaviour pinned by `listen` renders and unit tests; browser activation and audibility need a real browser).
  - PC Chromium `npm run smoke`: probe, boot, keys, sound, pause, speed, chest, lab OK (chest timed out once while other lanes' check.py ran; passed on a free machine). Sound case: 0 AudioContexts and state `waiting` before a press, also after Escape and Ctrl+A; audible (`level() > -60 dBFS`) after key, click and tap.
  - PC Playwright WebKit: all OK, but this WebKit build has no `AudioContext` at all: only silence and no errors are proven there.
  - Mac Playwright WebKit `npm run smoke`: probe, boot, keys, sound, pause, speed OK, with a real AudioContext (silent before a press, audible after key and click).
  - Mac Chromium smoke not run: Playwright's headless shell is not installed there and was not installed. Mac Chrome is covered by the speed runs below (state `running`).
  - State cleared: fresh browser contexts each run; no save touched.
- **Performance:** ran (accepted by the driver: WebKit's clock has 1 ms steps).
  - Mac, 2 runs per size, sound on vs off, meadow route (temple stage not on this base): Chrome 1440×900@2 and 430×932@3: 60.0 fps both ways, 0% missed, longest frame 16.8 ms with sound; longest single sound call after preparation 0.3–0.5 ms; render slices 1.3–3.3 ms in idle time; preparation 1.7–1.8 s.
  - Playwright WebKit desktop/phone: 60.0–60.1 fps both ways; missed 0.08–0.24% (sound) vs 0.08–0.36% (quiet); longest frame 33–60 ms (sound) vs 27–62 ms (quiet): the only frames over 50 ms appear in both. Longest call after preparation 1 ms in 10 of 12 runs, 2 and 3 ms in two phone runs; a per-type rerun showed every event type and `air()` at ≤ 1 ms.
  - PC: longest call after preparation 0.4–0.7 ms (a Warden tell or strike took 36–40 ms before).
  - Known one-time cost, not ours to remove: Chrome on Windows spends 50 ms (230 ms on a cold first run) inside `new AudioContext()`, which must happen in the first press. On the current flow that press is Play, so check.py saw it as p99 50 ms (keys) and 250 ms (touch) in the first place. Creating it earlier would log an autoplay warning. The shell's flow decides where the first press lands.
- **Readiness floor** on 250893d: `npm ci`, `npm test` 36/36, `npm run build`, `uv run --no-project --with playwright python check.py` all PASS (keys, pad, touch, camera mouse/pad/touch, focus and hidden tab, held keys and cards); no console errors; speed page looked at at 1440×900 and 430×932 ("Preparing sound", report with the new "preparing sound" value).
- **Audio evidence** (`npm run listen`, 84 captures, 0 clipped samples): storm −19.85, fight −19.78, hush −19.66, shadow −19.47, shore −19.89 LUFS (spread 0.4 LU); hush at two fires −24.50; meadow (wind only, no score by decision) −37.58; worst overlap (fight + thunder + crumble + Warden strike + hit) peak −3.29 dBFS. Kept PCM 8,081,776 bytes (≤ 8 MiB).

### Not checked
- Nobody listened: how the score and sounds feel needs a person's ear.
- Real Safari, a real iPhone (never touched), Mac Chromium smoke.
- Thunder in play: no stage sends the `flash` cue yet (the temple stage will; main already forwards it).
- Pad-only play cannot unlock sound (no user activation); the hint belongs to the shell.

## Restack onto the temple (game/temple-night c0124bf)

Head 5ef952d. Two conflicts in `src/main.js`, both kept from the two sides: the temple's level-aware lines (meadow-only visit flag, "The Shadow opens.", a temple `won` goes to the result) with sound's `reset()` on retry; `view.show(level, run)` without the old `sound.prepare()`.

New after closure (read by the lane only):
- `__sound` now also gives `heard` (how often each sound started), `scene` and `fires`: agents cannot listen, so they count.
- Thunder is skipped while the scene is `silence` (the fall and the sea): before, a flash during the fall broke its silence.

Checks on 5ef952d: `npm test` 39/39, `npm run build`, `npm run listen` green, `npm run smoke` all OK (Chromium incl. `sound`; Playwright WebKit on Windows has no Web Audio).

Temple in Chrome, `?level=temple&step=…`, a real click on Play, then `__sound` read every 0.5 s:
- climb (walking up, 40 s): scene `storm`, thunder started 5 times (first at 3.5 s after the first flash, then every 6–11 s), longest sound call 0.3 ms, no page errors.
- fight `fight`, terrace `hush` with 4 fires, shadow `shadow` with 0 fires, fall `silence` with no thunder: as `sceneOf` says.
- Not checked in the browser: the fires going out one by one on the terrace (the rule is in `sceneOf`/`firesOf` and the temple's own tests).

