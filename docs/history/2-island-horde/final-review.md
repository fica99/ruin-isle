REVIEW COMPLETE — 6 verified findings (1 high, 2 medium, 3 low)

The prototype is playable, and no defect found stops a session. The main problem is the late boss change. `BRIEF.md` says the boss now beats anyone who circles without reading the marks. That holds only if the player never dashes.

## Scope
- **Repository:** `ficarolls/ai-3d-game-course`, PR 2 (draft, base `main`).
- **Range:** `cdc4def72b82d4e09a842cda2a6539bf7435020d...395f8c6ed5bd4c71377fb94de883919b7ea54576`, 23 changed paths.
- **Snapshot:** digest `bd28d234d0b2e784a6e14ffda5391721f8f7becf3e665c383bc028b8377154b4`.
- **Recheck at the end:** same digest, same PR head, and worktree `1216-8d9d` clean.

## System model
A deterministic 60 Hz simulation (`src/sim.js`, `src/enemies.js`) owns all rules. `src/main.js` feeds it one merged input from keyboard, touch and gamepad, and the three.js view only reads it. The boss locks a line or a circle, shows it, then strikes exactly there.

The range no first-order review read makes the charge aim 1.4 s ahead along the hero's path around the island. The goal was that circling without reading the marks no longer wins. The balance bot and its 20% misread rate changed in the same step.

## Findings

Paths are under `prototypes/island-horde/`.

### 1. Blind circling still beats the boss once the player also dashes
**Where:** `src/enemies.js:64-74`; claims at `BRIEF.md:79` and `BRIEF.md:86`; tests at `test/sim.test.js:741-752` and `check.py:616-635`

**Severity:** high. **Provenance:** own pass (dash case); both Codex sessions (exact-rim case, which I reproduced).

**Evidence, simulation:** My probe holds eight-way keyboard directions along a circle, presses dash on a timer, and never reads a mark. It ran 200 boss fights per setting.

| Circle radius | No dash | Dash every 2-3 s | Dash every 3-5 s |
|---|---|---|---|
| 7 | 0 wins | 6 | 2 |
| 9 | 0 | 134 | 117 |
| 11 | 1 | 180 | 136 |
| 13 | 6 | 179 | 135 |
| 15.5 | 2 | 186 | 156 |

**Evidence, browser:** I repeated it in headless Chrome with real key presses, on `?wave=6` with six seeds. Circling plus Space every 2-3 s won 6 of 6. The same path without Space lost 6 of 6.

**Evidence, no dash at all:** With smooth analog movement exactly on the rim, the unit test's own controller wins 200 of 200 at radius 16. It also wins 200 of 200 at radii 0.3, 0.6 and 0.9. This case is narrow: a stick pushed clearly outward (a share of 0.2 or more) always loses.

**Failure:**
- Dash is one of only two controls, so pressing it often is normal play. From radius 9 outward, that blind player wins 58-93% of boss fights. The reported bot, which reads most lines, wins 50%.
- `BRIEF.md` says "Теперь такой бег всегда проигрывает" and "Босс проверяет, смотришь ли ты на метки". Someone judging a playtest would wrongly conclude that a winner read the marks.
- The tests miss this. They never dash, stop at radius 15.9, and use one seed each (3 and 7).

**Limit:** the same blind play started from wave 1 never reached the boss, so only the finale is affected.

**Fix:** At minimum, narrow both sentences to "бег по кругу без рывка" and say that a blind runner who dashes usually wins. If the boss must really test reading, make the aim account for the extra distance a dash adds. Then add a circle-plus-dash case and an exact-rim case to the test, and keep the walking-escape checks.

### 2. BRIEF presents the tuned 20% misread rate as a plain fact
**Where:** `BRIEF.md:84-86`, `balance.mjs:13`, `balance.mjs:94-100`; PR body, "Validation"

**Severity:** medium. **Provenance:** corroborated.

**Judgment on honesty:** The receipt comment is honest. It calls the rate "a guess about people, not a measurement" and says it was picked to hit a target. `BRIEF.md` gives the 20% and the 50% without saying either thing. The PR body mentions neither the rate nor the win rate.

**Evidence, the rate sets the result** (200 seeds each):

| Misread rate | Boss fights won | All runs won |
|---|---|---|
| 0% | 100% | 36% |
| 10% | 68.5% | 25% |
| 20% (shipped) | 50% | 18.5% |
| 30% | 38.9% | 14% |
| 40% | 33.8% | 12.5% |

**Evidence, "reads one line in five wrong" is loose:** A misread only removes a score bonus for the side the hero stands on. I counted the dodges in the 200 default runs. On boss lines, 203 of 235 rolled misreads changed the dodge side. On boar lines, only 59 of 1,110 did.

**Failure:** A reader takes "50% боёв с боссом" as a difficulty forecast, but it mostly restates the chosen rate.

**Fix:** Add two sentences to `BRIEF.md` and one to the PR body. Say that 20% is a guess, that it was picked so the bot wins about half the boss fights, and that 10% gives 69% and 30% gives 39%. Describe a misread as "the bot ignores which side of the line it stands on".

### 3. The KEEP rule in BRIEF drops one of the three agreed conditions
**Where:** `BRIEF.md:40`, against `design/design.md`, "Question it answers"

**Severity:** medium. **Provenance:** single-leg (Codex), verified.

**Evidence:** The design's KEEP needs three things: the player understands in 30 s without help, starts a second run unprompted, and can name an upgrade to try. `BRIEF.md` asks about the 30 seconds in question 1, but its "Идея хорошая, если" sentence requires only the last two.

**Failure:** A player who needed two minutes to understand the controls still produces a KEEP.

**Fix:** Add the 30-second condition to line 40.

### 4. The PR body says BRIEF lists every changed number, and it does not
**Where:** PR body, "What"; `BRIEF.md:66-82`; `src/tuning.js:22`, `27`, `30`, `48-49`, `57-58`, `63-64`

**Severity:** low. **Provenance:** corroborated.

**Evidence:** The PR promises "every number that differs from the design with its reason". These are missing:
- The last entry of wave 4 moved from 43 to 45 s, and of wave 5 from 50 to 52 s.
- Fire Dash half width went from 0.55 to 1, and its duration from 2 to 2.5 s.
- Star Ring radius went from 2.6 to 3.15, and the second spark's reach from 2.5 to 3.4.
- New values have no entry: a 0.35 s gap between special attacks, boar waiting speed 2.3, and spitter strafing at 0.9 where the design says it holds.
- Boar, spitter and card damage changes are described only as "чуть больше" or "сильнее".

**Failure:** Someone comparing the cards with the design cannot see what changed. Fire Dash, for example, also got nearly twice as wide.

**Fix:** Add the values, or change the PR sentence to "the main numbers".

### 5. The card comparison was run, but nobody reports what it shows
**Where:** `balance.mjs:183-187`, `BRIEF.md:82-86`; PR body and receipt

**Severity:** low. **Provenance:** single-leg (own pass).

**Evidence:** The design asks to compare cards by change in wins and to fix any that is clearly useless or a must. The shipped table shows Big Heart at +9.5 points, with 36 paired wins gained and 17 lost. With 1,000 seeds it is +11.0, while the other five cards fall between -3.6 and +4.0.

**Failure:** This is the only automated evidence about the choices, which are the point of the prototype. It suggests one card stands out for the bot and the rest barely differ, yet `BRIEF.md`, the PR body and the receipt do not mention it.

**Fix:** Add one sentence to `BRIEF.md` with this result and the caveat that it comes from a bot. No retuning is implied.

### 6. With two gamepads, a button held on one blocks dash on the other after a pause
**Where:** `src/input.js:163-174`, `src/main.js:311-315`

**Severity:** low. **Provenance:** single-leg (Codex), reproduced.

**Evidence:** I simulated two pads in Chrome. Hold RB on pad 1, pause with its Start, resume with A on pad 2, then press A on pad 2 again. No dash happened. With pad 1 at rest, the same steps dashed.

**Root cause:** `padDash` now merges all pads, so the block stays until every pad is released.

**Failure:** Dash does nothing until RB on pad 1 is released. One player with one pad never meets this.

**Fix:** Track the block per pad, or leave it and list it as known.

## Delivery against the design
- Everything promised is present: five waves, boss, six cards, three kinds of input, BRIEF, balance report, 12 tests and the browser check.
- I found no unrequested feature.
- **New boss aim:** I tried about 33,000 random boss attacks. Every one had a walking escape, after 0.35 s for a charge and 0.44 s for a slam, including at the rim and with the hero touching the boss. The shown line matches the hit area exactly.

## Checks
I ran these in a temporary copy of `395f8c6`, since deleted.
- `npm ci`, `npm test` (12 of 12) and `npm run build` pass.
- `npm run balance` reproduces the published numbers: 37% reach the boss, 50% of boss fights won, 18.5% of runs won, 264 s per win, 66 s per boss fight.
- I ran part of `check.py` on this head: 102 of 102 passed. It covered pause on three devices, both rim runners, keyboard-only, the three full device runs, and a victory by keys in 240 s.
- I did not rerun the hidden-tab, reduced-motion, ground, motion, small-screen, late-wave or speed cases. For those I rely on the receipt's 182 of 182 on `e865a0c`, whose game code is identical.

## Legs

| Leg | Model and effort | Result |
|---|---|---|
| Own pass | `claude-fable-5-2`, inherited; the runtime does not report its effort | complete |
| Codex, range `4970601..395f8c6` | `gpt-6.2-sol`, high (from the run receipt) | done in 339 s, 5 candidates |
| Codex, whole prototype | `gpt-6.2-sol`, high (from the run receipt) | done in 379 s, 6 candidates |

The Codex leg ran as two parallel read-only sessions because of the size of the change. No model was substituted, and no job is still running.

**Severity disagreement:** on the exact-rim case, one Codex session said high and the other medium. I rated finding 1 high because the dash case is ordinary play and the statement in `BRIEF.md` is false for it.

**Dropped after checking:**
- **Red damage tint after Restart:** it needs a pause and a restart within 250 ms of a hit.
- **Immunity check covers only the first 900 ms:** it misses about the last 90 ms and has no practical effect.
- **Camera opening second not asserted:** the script says so and prints the value.
- **PR cites the browser run on `e865a0c`:** the PR says this openly, and the checks changed since then pass on this head.

## Lenses
- **Applied:** correctness (with first-order ownership for `4970601..395f8c6`), follow-through against the design, contracts (browser input APIs), platform and performance, documentation consistency.
- **Skipped:** design-architecture, because a keep leads to a rewrite.

## Limits
- **Not covered:** real phones, physical gamepads, Safari, Firefox, how it sounds, and play by a person.
- **Local evidence:** probe scripts and both Codex answers are in a temporary folder, not kept.
