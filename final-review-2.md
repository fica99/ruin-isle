# Final Review 2 (18 Dec 2026): REVIEW COMPLETE, 27 findings (1 high, 5 medium, 21 low)
Legs: own (Opus 5.5) + codex gpt-6.2-sol high x4, DONE. npm test 46/46, fights 0 faults, CI green #5-#8.
First pass: 30 of 38 fixed, partly fixed F4 F5 F6 F12 F14 F22, N35 worse (B1, S1).
B1 high: each run saves only its first checkpoint (main.js:159-165, d5be058), confirmed in a browser.
S1 dropped stale save still raises the counter; S2 recording fails to replay when presses are dropped inside a step; S3 temple camera inside a buttress (FACE.z -151.4 vs front -150.6); S4 sweep crest trails a moving hero by ~0.6 m; S5 water's destination lost through a reload; S6 second resize during measurement skips the memory cap; S7 240 Hz jitter pattern 836 vs 800 draws; S8 cape swings on still pictures.
Notes N1-N18: see fix-round-2.md.
