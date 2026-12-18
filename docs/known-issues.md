> **Починка начата и остановлена 17 декабря 2026.** В `main` лежит последняя проверенная версия, ошибки из этого списка в ней есть.
> Недоделанная починка сохранена в ветке `game/repairs-wip`. Там падают 4 теста из 12, в браузере её не проверяли. Что сделано, а что нет, написано в `FINDINGS.md` той ветки.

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
10. read: towers, piers, buttresses reach .4 past their collider; fallen drum and rubble have none. src/levels/meadow/land.js, ruins.py:58, 154
Input and menus
11. FIXED: skipping the Warden scene with Space or pad A also dashed. A press now serves one thing.
12. read: a held stick cycles the card focus every 150 ms. input.js
13. read: Skip cannot be clicked while the mouse is locked (Space, Enter work). main.js:168
14. FIXED: the wind fades on pause and when the tab is hidden.
15. FIXED: a Warden stone sounds once, at its impact (`stone`); its strike adds nothing.
Look
16. read: a dying raider's blade and mask do not dissolve. foes.js:112
17. unverified: pow() of a slightly negative base may give NaN pixels. light.js:90, sky.js:130
18. read: the court gate stops blocking 1.8 s before it has sunk. sim.js:125
Tests and documents
19. proved: tests use a frozen copy of the tuning (on purpose) and nothing compares it with tuning.js; several rules survive a mutation (heart between waves, Wind Cut damage, retry place, impact gap after a charge, flinch protection). sim.test.js
20. read: no test for a dominant strategy; reducedMotion check is empty.
21. read: camera numbers differ from the design and BRIEF.md does not say so; `PORT=4300 npm run serve` does not work in PowerShell.
22. FIXED before publishing: dist/ now ships the licence texts of the fonts and three.js.
23. read: build.mjs breaks on a path with a space.
Cost (counted, not measured)
24. FIXED: grass vertices on bare ground, MSAA depth resolve, discard in every material, floor casting shadows, cloud texture 44 MB on phones, full render while paused. Still there: unused animation clips (about 50 KB).
25. measured: no real iPhone was measured. Speed is known on a PC and on a Mac M1 (Chrome and Playwright WebKit, which is not Safari).
26. read: two tabs write the save in two steps (counter, then save); localStorage has no transaction, so two tabs writing in the same instant may both pass the check. The later write wins; the window is a few microseconds. (Final Review 2, N13)
27. read: Частота экрана, которая падает (240 → 120 или 60, 60 → 48), при дрожи отметок времени от 2 мс иногда не распознаётся. Тогда картинка падает до 55 % и до 30 кадров в секунду, пока не начнётся новое место. Причина: при такой дрожи проба частоты обманывается. Нужна новая проба, это больше 30 строк. (Final Review 2, N16)
28. read: повтор записи называет окно в 60 шагов, а не точный шаг, где игра пошла иначе. (Final Review 2, N7)
29. read: если сессия play.py не ответила вовремя, smoke считает её живой и пропускает свою проверку лаборатории. (N8)
30. read: страница скорости принимает часть боя на арене, обрезанную на 30 секундах, как измеренную, даже если бой не кончился. (N15)
31. read: если вкладка внутри проверки звука в smoke падает только на последней проверке, её снимок экрана пустой: вкладка уже ушла на другую страницу. (N18)
32. read: при переходе на другой подключённый геймпад его первое короткое нажатие крестовины (один кадр) теряется. (N17)
33. read: если браузер не даёт сохранять, свежий прогресс живёт только в памяти страницы. После перезагрузки страницы игра берёт то, что успело сохраниться раньше. (Closing read 3, 4)
34. read: после победы во вкладке, которая отстала от другой вкладки, «Play again» и сбой картинки до первой контрольной точки возвращают в сохранение другой вкладки. (Closing read 3, 5)
Fixed in this round: start hitch, quality drop for good, blank frame on a quality step, phone limit 34 ms, off-centre stick blocking the keyboard.
