## Lane receipt: shell (first launch, shore, menu, pause, settings, save)

base: 5ef952d
branch: game/first-launch
phase: ready, waits for go

## Code Review gate, range 250893d...7b4bcf4 (reviewed head 7b4bcf4)
Legs: native inside / outside / quality (3 general-purpose subagents, 20 / 49 / 18 tool calls, all hunks of the focus files read; unread by native: check.py, tools/*.py bodies, tests beyond grep, docs bodies) + codex gpt-6.2-sol high read-only: DONE (receipt run 1f… in TEMP, result (lane notes) review-codex.md).
simplify: folded-into-review.
Verdicts (deduped):
- CONFIRMED fixed: ?lab without lab tools wrote the player's save/settings (codex1, outside2) -> writes guarded by `testing`.
- CONFIRMED fixed: Pause -> Main Menu kept ruin-isle.resume, reload skipped the menu (codex2, inside5, outside5) -> resume cleared.
- CONFIRMED fixed: Continue without checkpoint resumed an abandoned run (stuck 'choosing', won run) (codex3, inside1) -> flow.fresh: keep only an unplayed hero.
- CONFIRMED fixed: ending scene paused by blur, Main Menu lost the win (inside2) -> hidden() ignores the ending scene.
- CONFIRMED fixed: firstVisit after a win / Play again (codex4, inside3) -> !meadowWon.
- CONFIRMED fixed: credits/confirm switched the music to meadow (codex5, outside1) -> OVER set uses the state under them.
- CONFIRMED fixed: bench page load failure never reached lab.failed (codex6).
- PLAUSIBLE fixed: pad focus left out of view in a scrolling settings panel (codex7) -> scrollIntoView nearest.
- PLAUSIBLE fixed: loadStage stale-stage return left loading=true (inside4).
- CONFIRMED fixed: Enter swallowed when a hold of another source runs; hold could not finish without focus (inside6 part, inside7).
- CONFIRMED fixed: still flag recomputed on every state change (inside8) -> set once, cleared only by a press.
- CONFIRMED fixed: Back gave focus to the first item, not the opener (inside9, quality3).
- CONFIRMED fixed: skip pill over Strike on touch (quality1); canvas transition fighting the shore fade (quality2); confirm dialog focused the destructive button (quality4); five ways to end the shore / useless hold there (quality5); per-frame arrays in wantsPicture/dt (quality8); radio targets < 44 px, slider blocked vertical scroll, sticky hover on touch, dead CSS, inline style, redundant aria-label and input+change listeners, pointerover querySelectorAll (quality 12-16 parts); speed page could show the menu again (outside4); early input before flow (nit); docs/architecture.md app layer (outside6).
- PLAUSIBLE fixed: ftue smoke 30 s may be short on a CI software card (outside3) -> 90 s.
- REFUTED / kept: Enter cannot skip a scene in the prologue (no main-side skippable scene exists there; temple shots are stage shots); compatibility migrations (visited, sound off) kept on purpose: they protect real players' choices; score.js 'ready' is the sound lane's file; STATES/screenOf exports used by tests; titleShot double call and hold() object per frame: tiny, left.

## Fix-delta read 7b4bcf4..36585fb (native 1 reviewer, 25 calls; codex gpt-6.2-sol high: DONE)
Fixed in the next commit (no further round, per the gate): pad Y release before the hold check (codex1, CONFIRMED by its simulated input); meadowWon not reset on New Game (codex2, native2); context-lost marker still guarded by lab (codex3, native5); nested panel lost its opener (codex4); skip instructions were wrong for keyboards and leaked into the shore button's name (codex5/6, native3); radio row on 320 px (codex7, PLAUSIBLE); hover could scroll the settings panel (native1, PLAUSIBLE); re-hover of a marked button did not refocus (native4); still set again after New Game (native6); architecture.md wording (native8).
Open: native7, no browser check of Continue after a played run without a checkpoint (covered in node by test/flow.test.js, second-launch test).
These last fixes reach the Final Review as a range no first-order pass read.

## Restack onto 5ef952d (sound on final temple c0124bf)
range-diff 250893d..0ab3e5e vs 5ef952d..0bf91a8: 6 of 8 commits identical (=); e054bad and 2dee927 differ only by the conflict resolution: main.js and check.py took this lane's side, and the base's own changes there (level from ?level, tired text, __sound heard/scene/fires, __game crumble; the temple lane's check.py parts) were re-applied in f8d9df4. Reviewed hunks are unchanged.

## Fix-delta read da71c46..c035c2f (0bf91a8 fixes-of-fixes + temple wiring) — native 1 reviewer (40 calls) + codex gpt-6.2-sol high: DONE
Fixed in 835e86f: speed ready() re-entered during a run when the meadow built after the water's 2.5 s (codex1, native2, CONFIRMED by code path); Again could not restart across places (codex2 reproduced, native1) -> lab-start loads another place; an `until` part that timed out was measured as the next place (codex3 reproduced); pad X/B did not end the still opening (codex4); water time missed its edge intervals (codex5, native3); no cap behind the water (codex6, native4) -> 60 s; skip check held Enter by wall clock (codex7, native6); first skip context not checked for console errors (codex10); play.py water wait stopped at the shore and ignored --live (codex9, native7); opener kept after a panel closed to none (native8); lab-start not pinned in node (native9) -> asserts added to the first-launch test.
PLAUSIBLE, kept: the Shadow part could reach the water within 12 s (native5; not seen on PC/Mac runs, seed 7); screenshot equality cannot prove no draw happened (codex8; tick equality and wantsPicture()=false in the code path are the evidence; noted as a coverage limit).
835e86f is a range no first-order pass read.
Checks on 835e86f: npm test 45/45; check.py skip, ftue, second PASS; smoke Chromium + WebKit all OK; bench pc-desktop Steady (water 2.57 s, longest 116.8 ms behind the veil).
Bench earlier on d2c7b33 (route v2): PC Chrome Steady, all parts p95 16.8 ms, longest 17.1 ms. Mac: Chrome desktop Steady (longest 16.8 ms), WebKit 1440x900@2 Steady (p95 18-19 ms, longest 41 ms), WebKit 430x932@3 Steady (p95 17-18 ms, longest 38 ms). Emulated sizes, Playwright WebKit is not Safari, no iPhone measured.

## Look fixes asked by the driver (temple files moved to this lane for them): 106539c, df9eab3
- Opening: aim 5° above level; hero whole in the lower third, stairs and temple above. Checked by eye at 1280x720, 1440x900, 390x844, 844x390 (Chrome) and Playwright WebKit after 2 s of walking. Poster retaken (23 KB) and placed so a tall screen keeps the hero.
- Fall: the eye rides beside the hero along the throw (Shadow behind the eye); the broken blade's warm light fades to 0 by tick 330; tall screens stand further off with a wider lens; reduced motion only turns. Checked by eye on 1280x720 and 390x844 from a played run.
- Shore: no real gap (height grid within 1 cm of the sim's height); the low eye rose so the sand and shadow under the boots show; cloak kept in frame.
- Codex read of 947fc23..106539c (gpt-6.2-sol high, DONE): 3 findings (portrait fall crop, reduced-motion ride, cloak crop) + poster portrait crop: all fixed in df9eab3, which no further read covered.

## Live Test (full exercise, first and second launch)
PC (Chrome, play.py executor, head 835e86f): PASS on every item: first launch by keyboard through stairs, hole (fail and jump), court, terrace, Shadow, fall, water, shore, menu; hints W A S D and Space jump; no hearts in the temple; music scenes storm, fight, hush, shadow, silence, shore; hold Enter 0.5 s does not skip, 1.1 s skips; pause lists; second launch menu, settings, credits, New Game confirm focus; phone touch; Playwright WebKit; no browser errors. Visual findings fixed in 947fc23, 106539c, df9eab3.
Mac (Chrome via check.py, 835e86f): all 18 parts PASS; Playwright WebKit smoke OK; bundled Chromium is not installed on the Mac (not installed by the lane), so its Chromium smoke did not run.
State cleared: every run a fresh browser profile; --fresh = empty storage.
Not checked: gamepad on hardware, a real phone, real Safari, sound by ear.

## Readiness floor on the final head df9eab3 (this PC, nothing else running)
npm ci ok; npm test 45/45; npm run build ok; check.py all 18 parts PASS; tools/smoke.py Chromium 9/9 OK, WebKit 7/7 OK (WebKit here has no Web Audio: silence only).
Speed: route v2 (whole first launch) Steady on this PC (Chrome) and on the Mac (Chrome 1440x900@2, WebKit 1440x900@2, WebKit 430x932@3); longest frame in play 41 ms on Mac WebKit. Emulated sizes; Playwright WebKit is not Safari; no iPhone was measured.

