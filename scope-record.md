# Scope record (run: prologue, 2026-12-17T20:18:49Z)

- initial_ask: «Я хочу, чтобы ты имплементировал этот пролог наиболее правильно и чисто архитектурно, кросс-платформенно, чтобы было все стабильно, стабильный Fps на всех устройствах. И на айфоне, и на любом компе, короче.» ("this prologue" = docs/prologue.md, story A, merged as PR #1)
- outcome: On first launch the game opens straight into the playable prologue "The night the temple went dark" (docs/prologue.md, second by second), flows without a cut into the shore scene, the title and a new main menu, and Continue flows into today's meadow. Later launches open the menu. The frame rate is steady on weak and strong devices, phone and computer, Chrome and Safari.
- excluded: rebuilding the meadow (its fights, monsters, art), forest and later places, network play, voice, dialogue, paid assets, the visit counter.
- done_proof: npm test; npm run build; check.py green with the new parts (prologue by keyboard, gamepad and touch; skip; second launch; continue; pause and settings); frames looked at on 1440x900 and phone size; frame-time captures before/after on this PC (Chrome) and the Mac M1 (Chrome and WebKit) with no regression and no long frames in play.
- person's answers at intake (verbatim labels): scope = "Пролог и меню" (the meadow stays as it is, only the jump appears there too); measuring = "Только ПК и Mac" (the phone is NOT to be touched; speed on a real iPhone stays unproven and is said so); PR #1 = "Да, влей" (merged, 46a8a14). Profiling consent: given for PC and Mac.
- project_facts: profile .agents/project-workflow.md read; base main 46a8a14; counterpart codex, model gpt-6.2-sol (the newest Sol this account lists, newest-sol), effort high, from the profile; review engines: the counterpart alone; concurrent lanes cap 2, from the profile: sim+stage, then temple+sound, then shell; no emulator host in the profile, so the Platform gate is not-applicable; Cross-Platform gate applies: the Mac (ssh mac-agent) is reachable.
- baseline (46a8a14): 12/12 tests, check.py all PASS on this PC. Frame p95: PC Chrome 16.8 ms; Mac Chrome 16.8; Mac WebKit 22 ms at 1440x900@2x, 19 at 430x932@3x. Load to ready on the Mac: Chrome 1.1 s, WebKit 5.1 s cold.
- sub_tasks: 1 sim, 2 stage, 3 temple, 4 sound, 5 shell (see contract.md and designs/)

## Amendment 1, 17 Dec 2026, asked for by the person during the run
- words: «Очень важно, чтобы был какой-то инструментарий, который правильно тестирует все механики, тестирует правильно AI, чтобы агенты могли тестировать, чтобы могли мерить FPS на различных устройствах. Очень важно, чтобы окружение было, которое для автоматического тестирования и для тестирования и ручного с помощью AI-агентов. В общем, это очень важно, чтобы это все было.»
- added outcome: a test lab in the repository: (1) automatic tests of every mechanic and of the enemies' behaviour, (2) a way for an AI agent to play the game by hand: see, act, see again, (3) frame rate measured on different devices with one command or by opening one link, (4) all of it documented and run on pull requests.
- unchanged: Claude still touches only this PC and the Mac; the link lets the person measure the iPhone (or any device) themselves whenever they like.
- new sub-task: lane `lab`.

## Amendment 2, 17 Dec 2026, from the person during the run (a name, no new scope)
- words: «я бы наверное это даже не прологом назвал, а ftue»
- so: the first launch as a whole (loading, temple night, shore, menu, first steps in the meadow) is called FTUE (first-time user experience) in docs and code. "Prologue" stays only as the word for its story part, the night of the temple. Players never see the word FTUE.

## Amendment 3, 18 Dec 2026, the person's decision after closing read 4
- question: the two-tab save protection was fixed three times and caused new defects; what to do. Answer: «Упростить (Recommended)»: last write wins, two tabs at once becomes a known issue; session recovery after a reload is fixed and covered by browser checks; two pace statistics findings become known issues.
