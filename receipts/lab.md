## Lane receipt: lab (run prologue)

- **Lane / PR:** lab, #5 (draft, base `game/steady-stages`), branch `game/test-lab`.
- **Base:** `b43ff29` (stage's final head; restacked from 46a8a14 → fbb0d3a → 8f15ae3 → b43ff29). **Final head:** `524bfaa`.
- **Scope delivered:** bots (idle, masher, chaser, circler, dasher, clumsy, careful, walker) and an inspector of the rules (warned blows, marks, hits, escapes, attack turns, places, busy, state table, hearts and damage reconciled); a fight catalogue with every enemy move set up on purpose; `npm run fights` with beat lengths per bot; recordings v2 that replay call for call; `tools/play.py` for agents (pc, phone, phone-wide, webkit, pad; the game stands still between commands; `look` in words and pictures); `?lab=bench` speed page and `npm run bench` over `tools/devices.json` (Mac via `RUIN_MAC_HOST`); `tools/smoke.py` and `.github/workflows/check.yml` on every PR; `docs/testing.md` with the coverage table, `AGENTS.md`, the Verification table, a line in `docs/architecture.md`. In `src/main.js` only the hook (`lab`, `tick()`, `openLab`, `begin(first, part)`, one sound guard).

### Code Review gate
- First-order: 3 native reviewers (inside / outside / quality) + codex `gpt-6.2-sol` high, read-only, receipt `DONE`, over `8f15ae3...fca37d4`. All findings verified; fixed in `4c05b89` (20 items), accepted limits: bots see enemies behind the camera (node has no camera), the escape search ignores enemy bodies (errs toward missing faults).
- Fix delta `4c05b89..b59ca96`: 1 native reader + codex (`DONE`); findings fixed in `416d30b` without another round.
- Live-test fix round `ead60ca`: 1 native reader + codex (`DONE`); findings fixed in `ac49546`.
- **Ranges no first-order pass read:** `416d30b`, `ac49546`, `4dfd09f` (bench names what it waits for), `79190d3`, `9d99957`, `524bfaa` (CI on a software card: fixed tier for the speed case, longer picture and stop waits, the lab case keeps its first error and play.py's log).
- simplify: folded-into-review.

### Live Test gate
- Tier: full exercise of the tools, boot smoke of the game (the tools are the product; the game's own behaviour is pinned by tests and check.py).
- Run at `416d30b` by a subagent, clean pictures: PASS for install, tests, fights, both builds (dist has no control.js), play.py on 5 devices with pictures inspected, menus, cards, bots, bad orders, unknown bot/path, refused `--at`, killed background process, bench, smoke. FAIL on 5 play.py session-end messages → driver approved the fix round → re-run at `ac49546`: "No session. Run start." after stop (4 stop/look/stop/start cycles clean), `state enemeis` errors while `state enemies.0.hp` reads a value, `hold` reports "Held KeyW for 0.50 s.", refused start reports its reason once; full start/look/do/stop on pc and phone, picture of phone play looked at.
- A fresh agent knowing only AGENTS.md cleared the first court wave by hand (0 hits, 12.2 game s, ~24 calls); the tool was improved once from its report (`4b4903b`).

### Readiness floor on the final head (`4dfd09f`, `ac49546` for check.py)
- `npm ci`; `npm test` 34/34; `npm run fights` exit 0 ("Faults: none", "all checked limits held", KNOWN meadow Warden 18/20); `npm run build`; `node build.mjs --lab`.
- `check.py`: "PASS keys", "PASS pad", "PASS touch", "PASS camera mouse", "PASS camera pad and lost controller", "PASS camera touch", "PASS focus and hidden tab", "PASS held keys and cards"; no console errors; frames looked at on desktop (court fight) and phone size.
- `npm run smoke`: 12/12 OK (Chromium probe, boot, keys, pause, speed, chest, lab; WebKit probe, boot, keys, pause, speed).
- CI on PR #5, final head `524bfaa`: build pass, browser pass. Before it, `4dfd09f` failed (speed page measured the card for minutes on SwiftShader; picture timeout), `79190d3` failed (first picture slower than 20 s), `9d99957` failed in the lab case behind a 30 s stop timeout that hid the first error; the cause of that one was not seen, since the next run passed: a flaky CI lab case remains possible and now leaves its log.

### Speed (headless; emulated sizes are not phones; Playwright WebKit is not Safari; no iPhone measured)
- Mac M1, speed page route: Chrome 1440x900@2 60.07/s, 0.00 % missed, p95 16.7 ms, longest 16.8 ms, ready 1.4 s; WebKit 1440x900@2 60.12/s, 0.20 %, p95 19 ms, 34 ms, 1.0 s; WebKit 430x932@3 60.06/s, 0.08 %, 18 ms, 32 ms, 0.75 s. All "Steady".
- This PC (RTX 2080, Chrome 158): 56–59/s with single pauses of 200–770 ms while other worktrees' and another project's browser checks shared the card; out of this lane's gates by the driver's decision (stage's).

### Beat lengths (node, 20 seeds, median)
- temple careful: climb 32.3, fight 15.9, terrace 7.9, shadow 14.1, fall 10.0, total 80.2 s; clumsy total 81.8 [77.6–87.5] s. The story wants 2:00–2:50 for a first-time player.

### Not checked
- A real phone, Safari, an iPhone (by the person's rule). The Mac was measured but play.py and smoke were not run there. The temple in the browser (main.js still fixes level 'meadow'; `--at temple:*` is refused with that reason).

