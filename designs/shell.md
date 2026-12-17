# Lane shell: first launch, shore, menu, pause, settings, save

PR: "Open the game with the prologue and a new menu". Top of the stack.

Owned: src/app/**, src/main.js, public/index.html, public/style.css, public/poster files, the shore's look in src/view/stages/meadow/shore.js, check.py, docs/**, README.md, BRIEF.md.

Approach
1. flow.js: a pure state machine: states loading, prologue, shore, menu, playing, choosing, paused, settings, result; events in, (state, effects) out; no DOM, no three. main.js runs the effects. The old `scene` object with its frame callbacks goes away; shots belong to the stages.
2. save.js: { v: 1, prologue: 'seen', meadow: { seed, step, cards } } in localStorage, checked when read (a broken or foreign value is the same as none), works without storage. Written when the prologue ends or is skipped and at each meadow step. sessionStorage checkpoint for a lost context or an evicted tab.
3. First launch: a poster of the night temple is there with the first paint (inline or preloaded, at most 60 KB) with a thin bar; the stage 'temple' loads, the canvas fades in, the hero can walk at once. One hint: how to walk. No Play button. The meadow stage loads after that in the background only while it cannot hurt a frame, or at the latest behind the dark water at the end of the fall; measured, the calmer one is taken. If sound is still locked after the first input (a gamepad press does not unlock it everywhere), the hint says 'Press any key for sound'.
4. Skip: hold Enter, pad Y, or the Skip pill for one second; a ring fills. Goes to the menu on the shore.
5. Shore: dark water -> morning light, silence, the red cloak in the foam (cloth of hero.js), two boots step in, a hand takes it, the cloth sweeps across the lens, behind it the new hero stands with the cloak on his back and the dark temple far away. The title comes, then the menu. Reduced motion: the same beats as calm fades. The whole scene can be skipped with a press.
6. Menu: over the living shore, no box and no card: the title and a short list with a moving mark, Continue / New Game / Settings / Credits; large enough for a thumb, works with keyboard, pad, touch and a screen reader. New Game with a save asks once. Continue: the camera comes down behind the hero and you walk; no fade.
7. Pause: Resume, Settings, Main Menu; in the prologue also Skip prologue. 'Start again' goes. Settings: Music, Sounds, Camera speed, Camera shake, Picture (Auto, Sharp, Smooth), Controls (shows the buttons of the device in hand). Kept in localStorage.
8. The four lights of the far temple, 'One fire of four. The temple waits.'; the result offers Main Menu and Play again.
9. iPhone care: safe areas, no zoom by double tap, no rubber band, no text selection, sound and frame clock survive a locked screen and a phone call, portrait and landscape; pointer lock and fullscreen are never required.
Skills: impeccable, web-motion, web-design-guidelines, game-ui-ux; the look stays with the cut-stone and Almendra language that is there.

New tests (6): flow: first launch to meadow; second launch; skip from every prologue step; pause and settings from each place; save: round trip and broken values; lost context returns to the checkpoint.
check.py: parts prologue, skip, second (launch), menu, plus the old ones adapted; with keyboard, pad, touch.
Verification: npm test, build, check.py whole; the whole first launch recorded and looked at on 1440x900, 390x844, 844x390; on the Mac in Chrome and WebKit; bench over the whole first launch: no frame over 50 ms between the first step and the menu; load to first step at most 3 s on this PC and the Mac with a cold cache. docs: history entry, plan and prologue ticked, known issues updated. Live Test tier: full exercise.

## Refinements after validation (they win over the text above)
- The handoff is the contract's 'water': temple dropped, meadow built behind DOM layers. While the prologue runs only bytes are fetched.
- Saves hold sim's checkpoint objects and nothing else about the run; written on each `checkpoint` event.
- The hold to skip is an action of input.js (press, progress, cancel, done) and eats its press and release; pause offers a plain 'Skip prologue' as well. Native keys work in sliders; Tab is not trapped outside the dialog; touch-action none only on the playing surface, so settings scroll on a small landscape phone.
- The cloak in the foam is one prop of its own (a cloth shape with a few authored poses), then the worn cape of hero.js is shown.
- Sound hint: driven by sound.state, 'Press a key or tap for sound'.
- Coming back from a locked screen or a call: the time pile and held inputs are reset; nothing is made up.
- check.py runs on Chrome with all parts; a smaller part (load, walk, jump, skip, menu, continue, pause) runs in Playwright WebKit as well, with input that works there. Every draw interval over the handoff is recorded, and missed slots are judged, not only frames over 50 ms.
