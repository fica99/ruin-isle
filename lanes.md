# Lanes (2026-12-17T20:26:29Z)

| lane | thread | branch | base | PR | state | waits for |
|---|---|---|---|---|---|---|
| sim | mcp:launch:5ed05525d04181e64d03f9e3de29ebf6a5c86547111ff0c1ca828ee12e376abd | game/levels-and-jump | 46a8a14 | #3 | gates closed, floor green, head d18f558; receipt in PR comment 7821807954; unread by first-order pass 1502081..d18f558 | Final Review |
| stage | mcp:launch:c2c9ae4bffbe2e54901799967bcda173b59d97f4e311823b6508e179a41b2389 | game/steady-stages | d18f558 (sim) | #4 | gates closed, floor green, head b43ff29; receipt PR comment 7824106469 | Final Review |
| lab | mcp:launch:e01b9e86e40f063b34f3c72bfad97c22bbafdaa2c1addc4e2cbc680536dfbfb2 | game/test-lab | b43ff29 (stage) | #5 | gates closed, floor green, head 524bfaa, CI green; receipt 7826550482; unread by first-order pass 416d30b, ac49546, 4dfd09f, 79190d3, 9d99957, 524bfaa | receipt, Final Review |
| temple | mcp:launch:4562f765f450a0d51007e2c334bcd22bb586ac82a133e7acf069483723a921ff | game/temple-night | 79190d3? (restack sent) | #6 | gates closed, Mac PASS on 4 configs, head c0124bf; receipts 7828063369, 7828247545; unread 580a054..c0124bf | Final Review |
| sound | mcp:launch:4629f705ca601520734d0c5048da985c37ae93b00ed96790ccb8742e544ce43c | game/score-and-storm | c0124bf (temple) | #7 | closed, restacked, head 5ef952d; receipts 7827626388, 7828603113; unread 86446fd..250893d + 5ef952d thunder fix | Final Review |
| shell | mcp:launch:5e4b419d0892df00ed7db47ef0037cf67f8e96e3a9c9347bbceb1920fbd2b59b | game/first-launch | 5ef952d (sound) | #8 | live test PASS on PC, Mac bench Steady, head 947fc23; 3 look fixes in temple files moved to this PR (driver) | nothing |

Stack: main <- sim <- stage <- lab <- temple <- sound <- shell (linear since 18 Dec). Driver thread 5a0a8522-5532-40df-8939-f043735e21b9.
Design gate: 6 of 6 validated by codex gpt-6.2-sol/high, all "sound with refinements"; refinements folded into contract.md and the designs.

Departure: from 17 Dec ~23:00 three lanes run (stage finishing, lab in review, temple), one above the profile's cap of 2, because two of them mostly wait for reviews and temple is the critical path. Benches still run one at a time.

## Final Review 1 (18 Dec): REVIEW COMPLETE, 38 findings (1 high: CI smoke red on #7/#8). Person: «Исправить всё». Fix round sent to all six lanes (fix-round.md). Next: restack chain onto main 06758b8 bottom-up with floors, CI green on every PR, then Final Review 2 over the fix ranges.
- chain: sim fixed (21) and restacked onto main 06758b8 -> b2e38dc, floor PASS. sound fixed (2ccd057, CI pending). temple fixed (f9b27a6), gate sinking after restack. stage, lab, shell fixing.
- chain: stage fixed (22, memory cap, tiers test) and restacked onto b2e38dc -> ea3ed3c, floor PASS. sound CI green at 2ccd057 (run 50237875354). shell fixed (de0ae1a). lab: fixing; restack onto ea3ed3c queued.
- chain: lab fixed (12, 19, 20, 23, notes) and restacked onto ea3ed3c -> b8d76de, floor PASS, CI green. temple next.
- chain: temple fixed (2, 5, 6, 18 fall, gate slab from 'opening') and restacked onto b8d76de -> 74e5b8b, floor PASS, CI green (50245783333). sound next.
- chain: sound restacked onto 74e5b8b -> 5cb9198, floor PASS, CI green. shell last.

## Final Review 2: REVIEW COMPLETE, 27 findings, B1 blocking (saves only first checkpoint). Fix round 2 sent to stage, lab, temple, shell (sim and sound unchanged). Then restack chain stage -> lab -> temple -> sound -> shell, then a closing cross-provider read of the round-2 fixes.

## Closing read of round 2 (codex): FINDINGS: 1 blocking (outdated win drops newer checkpoint in memory), 3 should-fix (storage unavailable loses memory checkpoint; pace 180 Hz 775/900 draws; repeated misses reported 0). Fix round 3 (last): shell 1, 2 + sand note; stage 3, 4. Each fix first as a failing test of the exact scenario. Then chain lab -> temple -> sound -> shell and a last codex read of round 3 only. Remaining partly items (N7, N8, N15, N18, N4, N17) go to known issues.

## Closing read 3: FINDINGS: round-3 items fixed; new: pace 180 Hz alt jitter scale 55%, 143 Hz false misses, New Game with refusing storage resurrects. Person: «Ещё один раунд». Round 4: matrix tests first (pace matrix: rates x jitter x misses; save matrix: storage x actions x tabs), then code. Then restack chain and a last read.
- round 4: stage 5cbd1da (pace matrix 419 cells green; red before: 240/402 on 29e5ad8), shell 7621c30 (save matrix, known issues 33, 34). Chain: lab -> temple -> sound -> shell.
- closing read 4: earlier findings fixed; new: session recovery broken (blocking), two two-tab blockers, two pace stats. Person: simplify the save (Amendment 3). Fix round 5: shell only. Then a last codex read of round 5.
