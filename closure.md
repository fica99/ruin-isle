# Closure (2026-12-18T16:33:02Z)
Stack (each PR targets the one below; merge bottom-up, retarget each next PR onto main before merging the one below):
#3 sim b2e38dc -> main; #4 stage 5cbd1da; #5 lab 7ddae5e; #6 temple 65177aa; #7 sound c4aeab7; #8 shell 3940139. All MERGEABLE/CLEAN, CI green on #5-#8 (#3, #4 have no workflow yet), marked ready.
Scope: outcome shipped (prologue as FTUE, water, shore, menu, Continue to meadow, steady frames); Amendment 1 (test lab) shipped; Amendment 2 (FTUE name) shipped; Amendment 3 (simple save, two tabs = known issue) shipped.
Gates: Design ran (codex gpt-6.2-sol high, 6/6); Code Review ran per lane (3 native + codex); Live Test full exercise per lane; Platform not-applicable (no emulator host; iPhone excluded by the person); Performance ran (PC + Mac, Chrome + Playwright WebKit, before/after); Final Review 1 and 2 REVIEW COMPLETE (38 and 27 findings, fixed or recorded), closing reads 3-5 by codex; Cross-Platform ran on the Mac (macOS, Chrome and WebKit).
Not checked: a real iPhone, real Safari, hardware gamepad, 120 Hz+ screens in a browser, sound by ear.
Known issues: docs/known-issues.md (two tabs, pace statistics on return-to-tab and 64 Hz, falling screen rate under jitter, lab small gaps, meadow Warden mashing).
Merged 18 Dec 16:39 UTC as merge commits; main a3e9e18 equals the tested head 3940139 (empty diff). Pages deploy success. Branches deleted, lane threads archived.
