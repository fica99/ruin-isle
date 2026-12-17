# Lane lab: the test lab

PR: "Add a test lab: bots, an agent's controls, frame rate on any device". Base: the stack's head when it starts (needs sim's levels and stage's pace). Useful alone: it tests today's game.

Owned: src/lab/**, tools/play.py, tools/bench.py (taken over from stage), tools/devices.json, tools/fights.mjs, test/fights.test.js, test/lab.test.js, docs/testing.md, AGENTS.md (new, short), .github/workflows/check.yml (new), package.json scripts, the "Verification" table of .agents/project-workflow.md; in src/main.js only one hook, in serve.mjs only the report endpoint.

## One idea: the same players everywhere
src/lab/bots.js: pure functions `(run, memory) -> order { x, z, strike, dash, jump }` over the sim's state. The same bots play in node (thousands of fights in seconds), in the browser as autopilot, and on a real phone during a speed test. Bots: idle, masher, chaser, circler, dash-spammer, clumsy (slow reactions, seeded mistakes), careful (a fair human: sees a mark after 220 ms), and `walker`, which finishes a level (meadow with its mirrors and cards, temple).

## 1. Fights: is the enemies' behaviour right
tools/fights.mjs (`npm run fights`): every bot x every fight x N seeds in node; prints a table and JSON: wins, time, hits taken, hits given, share of time under threat.
Rules checked for every enemy and every seed, on every tick (an inspector that only reads states and events):
- a blow always follows its full warning; the place that is hit is the place that was marked; a blow never lands without a mark
- from every warning there was a way out for a hero who reacts after 220 ms
- never more than two attackers at once; impacts keep their distance in time
- nobody stands in a wall, in a hole, in another body, or leaves his ground; no NaN
- an awake enemy with a free way does something useful within 6 s (comes nearer, warns, or strikes); none is stuck
- every move of every enemy is seen at least once over the seeds
- states only change along a written table (tell -> strike -> recover ...)
Balance is a report with limits, not a law: for the temple the careful bot is never hit more than twice and standing still never dodges; the meadow's known weakness (the Warden falls to mashing, docs/known-issues.md 1) is printed as KNOWN and does not fail, because the meadow is out of scope.
test/fights.test.js runs a small set (under 10 s) in npm test.

## 2. Recordings
The lab can record a run as { level, seed, step, orders per tick packed as runs } and play it again in node or in the browser; the last 60 s are always kept in lab mode. A found bug becomes a file and a test.

## 3. An agent plays by hand
tools/play.py: a small command line tool around a Playwright browser that stays open between calls (a background process that listens on loopback only, one per worktree, with a token in a file, ends after 20 idle minutes).
```
python tools/play.py start [--device pc|phone|phone-wide|webkit] [--at temple:shadow] [--seed 7] [--fresh]
python tools/play.py look                  # picture + short text of what is there; prints the picture's path
python tools/play.py do "forward 1.2, jump, left+strike 0.3, wait 0.5"
python tools/play.py press Escape | tap 0.5,0.8 | hold Enter 1.1 | menu down
python tools/play.py run walker --until step=fight | --for 20
python tools/play.py film 3                # 12 frames over 3 s on one sheet, to judge motion
python tools/play.py state [path] | events | errors | save-recording name | stop
```
The game stands still between commands (the lab's clock): an agent may think for a minute and loses nothing. `do` sends real keys, fingers or a pad, then lets exactly that much time pass; `--live` plays in real time. `look` says in words: where you are, what is near and in which direction on the screen (clock face), what warns and how long it still takes, hearts, hint on the screen, menu and focus. So an agent without eyes can play, too, and one with eyes can compare.
The hook in the game: `?lab` loads lab.js, a file of its own that a normal player never downloads. It can hold and step the clock, set seed and place, read state and events, run a bot, record. It cannot change rules or state otherwise.

## 4. Speed on any device
- `?lab=bench` is a page that plays a fixed route by itself (temple and meadow: the worst places) and shows a plain result: steady or not, frames per second, missed frames, longest pause, picture size, load time; with a button to copy it. Opened from the served copy of this PC it also sends the result home (POST /report, only when serve.mjs runs with --reports; saved to bench/results/, ignored by git, no address or name stored). So any phone, tablet or computer is measured by opening one link, without cables or installs. The link also works on the public site.
- tools/bench.py (from stage) uses the same page for the matrix in tools/devices.json: this PC in Chrome, Chrome slowed 4x, phone sizes, 4K, the Mac over ssh in Chrome and WebKit (host given by an environment variable, never in the repo). `npm run bench` prints one table and compares with bench/baseline.json: worse than the limits is red.
- Every report says what was really measured: the browser, the card, emulated or real.

## 5. Every pull request
.github/workflows/check.yml: on pull_request: npm ci, npm test, npm run fights, build, then check.py with a software card in Chromium and a short WebKit smoke (load, walk, jump, strike, pause). No speed is judged there; pictures of a failure are kept as an artifact. Read-only token, actions pinned by commit as in pages.yml. If software drawing is too slow or unsteady in CI, only the smoke runs there and that is written down.

## 6. One page for people and agents
docs/testing.md (simple Russian): what to run when, with one line per command. AGENTS.md (English, under 60 lines): where the rules are, how to test a change, how to play by hand, what may not be claimed (an emulated phone is not a phone).

New tests (5): the inspector catches six planted faults (a blow without a warning, a moved mark, a third attacker, a stuck enemy, a body in a wall, a wrong state change); the small fight set holds; a recording replays tick for tick; lab.js is not in the player's bundle and `?lab` absent means no hook; the order language of play.py parses and times right.
Verification: all of it run here and on the Mac; a fresh agent that knows only AGENTS.md plays the first fight of the meadow with play.py and reports what was hard, then the tool is improved once. Live Test tier: full exercise of the tools, boot smoke of the game.
Keep out: a test framework of our own, dashboards, cloud services, telemetry from players.

## Refinements after validation (they win over the text above)
- Place in the stack: right after stage, before temple, sound and shell, so that those lanes are tested with it. They keep its hook alive and add their own fights, places and lines to the coverage table; shell brings the table up to date at the end.
- Inspector: a cast (one warning) has an id and one or more marks with their own due ticks; flinch and death may cancel it; the tusker's charge is judged as a swept body; reservations (who may attack) and real hits are checked apart; overlap during a dash and in the tick of separation is legal up to a bound; the escape rule counts from places where the hero can act; the shadow's scripted last blow is exempt, by name.
- Old bots from branch game/repairs-wip (tools/fight-bots.mjs) and the route of check.py are the starting point. Besides seeds, every enemy move is also set up on purpose, so none depends on luck. Frozen fixtures stay, live tuning is tested next to them.
- Clock: the game has one function that advances it by a given time (contract, Amendments). The lab calls it in frames of 1/60 s with an input poll before and a drawing after; all timers of game, camera, input and screens read the game's clock. Speed tests and the browser smoke always use real time.
- Inputs of play.py: focused page without pointer lock, keyboard and mouse by default; touch with drags in Chromium only; WebKit gets keys and taps; the pad is simulated through neutral, press, release. Every output names simulated input. Getting and losing the pointer lock is tested apart.
- No upload, no change to serve.mjs: the speed page shows the result in large type with Copy and, where the browser has it, Share; a file download for computers. bench.py reads it through the browser.
- Speed page: versioned fixed route, the shipping clock and adaptive quality, real drawing slots and missed ones, longest pause, cold time until playable; the card's name or 'hidden'; emulated or Playwright WebKit is said so. It never touches the player's save. The person measures the iPhone with the link; we do not.
- Build: `lab.js` and the speed page are entries of their own (esbuild splitting or a second bundle); a normal visit requests neither. The speed page ships to the public site; the control hook works only in a build made with `npm run build -- --lab` and on loopback.
- play.py's background process: private to the user (token file with user-only rights, loopback, fixed set of commands, bounded sizes, output only under .local/play/), a throwaway browser profile; stop and the idle end close the browser and the server and remove the session file. Order of work: start/look/do/press/state/stop first, then run/film/recordings.
- Recording: a versioned first snapshot of run, then the orders by number of the step call (hit-stop calls count), card choices included; the rolling one takes a new snapshot every 30 s.
- CI: pinned Playwright with its own Chromium and WebKit, waits for readiness and states instead of times, a first check that WebGL2 is there (missing = said, not green by silence), short isolated cases, traces and pictures of failures kept.
- docs/testing.md has the coverage table: every mechanic -> the check that proves it -> or 'no check yet'. Mechanics: run, jump, fall, dash, three strikes, marks and hits, each enemy and each of its moves, attack turns, hearts and retry, mirrors, gates, chests and each card, crumbling stairs, four fires, shadow and last blow, checkpoints; later first launch, skip, shore, menu, pause, settings, save, sound unlock, lost context.
