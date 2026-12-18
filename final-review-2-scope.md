# Final Review 2 scope (2026-12-18T08:41:42Z)
Stack rebased onto current main 06758b8; heads: #3 b2e38dc, #4 ea3ed3c, #5 b8d76de, #6 74e5b8b, #7 5cb9198, #8 78068e1 (origin/game/first-launch). Whole scope now origin/main...78068e1. CI check.yml green on #5..#8 (#3, #4 have no workflow yet: it arrives in #5). All PRs MERGEABLE/CLEAN.
Fix commits made after Final Review 1 (the review target; read each with git show):
- sim #3: b2e38dc
- stage #4: 2033c10, 335fd42, ea3ed3c
- lab #5: 45868d5, 29eb087, b8d76de
- temple #6: 0f46d16, 704284c, 7c9fcd5, 74e5b8b
- sound #7: 387ad14, 5cb9198
- shell #8: b0ad0e9, d5be058, 3195a80, 8c6288f, 78068e1
Also: conflict resolutions of the restack (the shell restack touched main.js, AGENTS.md, tools/play.py, src/lab/speed.js, tools/bench.py, src/view/stages/temple/shots.js; lab: .agents/project-workflow.md; temple: src/tuning.js, test/sim-temple.test.js, test/lab.test.js). Compare old heads with new ones by git range-diff where useful: old heads d18f558, b43ff29, 524bfaa, c0124bf, 5ef952d, df9eab3 are in the object store.
First review report with the 38 findings: /c/Users/ficac/.t3/worktrees/ruin-isle/t3-1132900b-b44a372376bade9f/.local/orchestrate/prologue/final-review-1.md; fix plan per lane: /c/Users/ficac/.t3/worktrees/ruin-isle/t3-1132900b-b44a372376bade9f/.local/orchestrate/prologue/fix-round.md; receipts and lane notes: /c/Users/ficac/.t3/worktrees/ruin-isle/t3-1132900b-b44a372376bade9f/.local/orchestrate/prologue/receipts/. Worktrees (read-only): C:/Users/ficac/.t3/worktrees/ruin-isle/game-*/.
