## Lane receipt: sim (head d18f558, base 46a8a14)

**Design gate** — ran: the driver's validated design, with the driver's amendments (levels/temple/{land,script}.js, optional level hooks, `cast`, the smoke gate).

**Implementation** — ran: three handoffs to codex gpt-6.2-sol (high): level interface, jump and buttons, temple. The lane wrote the move commit, the replay recording, the cove, the docs and the review fixes itself.

**Code Review gate** — ran:
- First order on 1ca9646: three native reviewers (inside the diff, outside it, quality) and codex gpt-6.2-sol high (DONE). simplify: folded-into-review.
- Fix delta 1ca9646..80bcccb: one native reviewer and codex (DONE). Small read of 80bcccb..1502081 (smoke gate and edge cases): codex (DONE).
- Fixed, confirmed: a hero who jumped back over the crumbled stairs was stuck for good; a kept strike ate a kept jump on landing; a dash below the lip climbed the far side; the gap could be crossed by a fall; a respawn over the gap; a height step in the bend of the ledge; a shore start counted for later steps; a temple checkpoint took cards; waiting presses survived a pause; height froze while down; footsteps in the air.
- Left on purpose: side position and speed freeze while the hero is down (recorded behaviour, known issue 6); a checkpoint taken after the second card starts the first court wave again and then the Warden, as a retry already did (pinned by an old test); events of setup reach nobody on createRun, a view reads the state; no support for older tuning objects (no compatibility layer at this stage); a strict -0 in JSON; `out` and `dark` carry only an index, as the contract writes them.
- Range no first-order pass read: 1502081..d18f558 (one line in keepNorth and its test, the fix of the last finding).

**Live Test gate** — ran: full exercise of the meadow on a clean browser context, Chrome headless, one Windows PC, built dist of d18f558. check.py exit 0:
`PASS keys` (one fall, jump, win) · `PASS pad` · `PASS touch` · `PASS camera mouse` · `PASS camera pad and lost controller` · `PASS camera touch` · `PASS focus and hidden tab` · `PASS held keys and cards`. Every page is checked for console errors and warnings: none.
Frame p95 16.8 to 16.9 ms in every step; p99 up to 50 ms in fights while other jobs used the machine, so no speed claim is made from it.
Frames looked at: the cove and ledge at 1440x900, the thumb buttons at 390x844 and 844x390; at 360x640 only the button boxes were measured (no overlap, all inside).
State cleared: none kept, a new context per part.
The temple: node tests only, nothing shows it yet.

**Readiness floor on d18f558** — ran: npm ci, npm test 22/22 (Windows, Node 24), npm run build, check.py. On the Mac (Node 22) npm test was 22/22 on 1502081, including the tick-by-tick replay.

**New tests** — ten `test()` blocks: the nine approved (sim-replay 1, sim-levels 1, sim-jump 4, sim-temple 3), and the slam, sweep and last blow, which the brief counts as part of the temple tests, as a block of its own. The old twelve stay; the walk test got the way up from the cove.

**Platform / Performance gates** — not-applicable in this lane.

**Not proven** — a real iPhone; Safari; how jump, shades and Shadow feel in the hand; how long a first-time player needs (bots on this head: careful ones from 81 s, the clumsy one 100 s; the story hopes for 2:00 to 2:50).

