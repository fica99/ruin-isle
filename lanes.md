# Lanes (2026-12-17T20:26:29Z)

| lane | thread | branch | base | PR | state | waits for |
|---|---|---|---|---|---|---|
| sim | | game/levels-and-jump | 46a8a14 | | starting | nothing |
| stage | | game/steady-stages | 46a8a14 | | starting | nothing |
| temple | | game/temple-night | 46a8a14 | | starting | go: sim + stage |
| sound | | game/score-and-storm | 46a8a14 | | starting | go: a free slot after sim |
| shell | | game/first-launch | 46a8a14 | | starting | go: temple + sound |

Stack: main <- sim <- stage <- (temple, sound) <- shell. Driver thread 5a0a8522-5532-40df-8939-f043735e21b9.
Design gate: 5 of 5 validated by codex gpt-6.2-sol/high, all "sound with refinements"; refinements folded into contract.md and the designs.
