# Ruin Isle: state of the repair round, stopped on 17 December 2026

The round was stopped on request. The code of this commit is work in progress: 8 of 12 tests pass, 4 fail, the build works.
It was not played or looked at in a browser. The last version that was checked as a whole is `6a7af5a`.

Numbers below are those of the list further down.

- Simulation code written, shown only by the bots or not at all: 3, 4, 5, 6, 10, 18.
- Half done: 1. Stone and armour now stop the sword (a tenth of the damage, and the hero is thrown back for 30 ticks); a foe is open only after its attack. Nothing on the screen or in the sound shows this yet. Dash spam still wins too often.
- Not started: 2 (text in BRIEF.md), 7, 9, 11, 12, 13, 14, 15, 16, 17, 21.
- Left open on purpose: 8, 19, 20, 22, 23, 24.

Failing tests: same seed and JSON restore; ordinary enemies show full tells; two attack tokens; start to win.
The tests carry their own copy of the tuning, and it lacks the new fields, so some rules get no number there. That probably explains part of the failures; it was not checked.

Wins out of 60 seeds (`node tools/fight-bots.mjs src`):

| Strategy | Court before | Court now | Warden before | Warden now |
|---|---|---|---|---|
| stand and strike | 0 | 0 | 57 | 0 |
| chase and strike | 60 | 23 | 57 | 6 |
| chase, strike and dash without pause | 60 | 60 | 60 | 25 |
| small circle and strike | 60 | 14 | 26 | 0 |
| circle the foe, strike and dash | 60 | 53 | 60 | 60 |
| careful, on foot | 60 (21 s) | 60 (30 s) | 60 (31 s) | 60 (32 s) |
| careful, with dash | 60 (26 s) | 60 (31 s) | 60 (32 s) | 60 (34 s) |

A step before this one, without `enemy.grace` (12 ticks in which a strike begun in time still counts) and with a dash that protects to its longer end, held the spam better: chase and dash 7 and 21, circle and dash 42 and 22. But the careful player on foot then took 3 hits a fight from the Warden.

---

# Open review findings (reviewed head f9fbfd3). Native legs only; codex leg stopped before it answered.
Status: "proved" = reproduced by the reviewer in node; "read" = from the code only; I have not re-verified them.

Rules
1. proved x2: the Warden dies to a player who stands still and mashes strike (57/60 seeds, about 15 s, with the two cards a player has); strike+dash spam at the nearest enemy wins court and Warden 60/60; circling while mashing 60/60 and 51/60. tuning.js:14, sim.js:309-343. Breaks a design promise.
2. proved: a bot clears the whole slice in 55 s and the Warden in 14-17 s (design about 45 s); BRIEF says 4-6 minutes. A person is slower, not measured.
3. read: a blob's lunge does not move the blob, the hit circle lies up to 2.1 away. enemies.js:124, foes.js:91
4. read: raiders never circle or reposition. enemies.js:201
5. proved: a dash that ends inside an enemy snaps the hero back up to 2.66 m. sim.js:253
6. proved: px/vx stay frozen while the hero is down, so body shakes above 60 Hz and the camera aims aside. sim.js:429
7. read: input is dead for the first 25 of 60 ticks of the first Warden tell. main.js:146
8. test-confirmed: a buffered dash never expires (may be intended). sim.js:198
Camera and stone
9. proved x2: the 2.4 m minimum distance lets the camera into the front wall, court ring, gate, antechamber side walls. camera.js:84-90
10. read: towers, piers, buttresses reach .4 past their collider; fallen drum and rubble have none. world.js:34, ruins.py:58, 154
Input and menus
11. read: skipping the Warden scene with Space or pad A also dashes. main.js:262
12. read: a held stick cycles the card focus every 150 ms. input.js
13. read: Skip cannot be clicked while the mouse is locked (Space, Enter work). main.js:168
14. read: wind plays on while paused or hidden. sound.js
15. read: Warden stones also play the blob landing tone. sound.js:131
Look
16. read: a dying raider's blade and mask do not dissolve. foes.js:112
17. unverified: pow() of a slightly negative base may give NaN pixels. light.js:90, sky.js:130
18. read: the court gate stops blocking 1.8 s before it has sunk. sim.js:125
Tests and documents
19. proved: tests use a frozen copy of the tuning (on purpose) and nothing compares it with tuning.js; several rules survive a mutation (heart between waves, Wind Cut damage, retry place, impact gap after a charge, flinch protection). sim.test.js
20. read: no test for a dominant strategy; reducedMotion check is empty.
21. read: camera numbers differ from the design and BRIEF.md does not say so; `PORT=4300 npm run serve` does not work in PowerShell.
22. read: dist/ ships the fonts and three.js without licence texts (matters before publishing). build.mjs:7
23. read: build.mjs breaks on a path with a space.
Cost (counted, not measured)
24. grass vertices on bare ground (62-89% in court/Warden views), MSAA depth resolve, discard in every material, floor casting shadows, cloud texture 44 MB on phones, full render while paused, dead code and unused clips (about 50 KB).
Fixed in this round: start hitch, quality drop for good, blank frame on a quality step, phone limit 34 ms, off-centre stick blocking the keyboard.
