// A stage is what one place looks like. Its module gives:
//   files   GLBs of its own, without hero and kit: every place has those
//   foes    { type: count } bodies made while loading, as many as ever stand or lie there at once
//   build(kit, files, breathe) -> the stage; `await breathe()` between heavy parts keeps the page alive
// The stage: name, group, mood (colours of sun, sky, air), camera (limits for the rig, see meadow/camera.js),
//   views      2-4 { run, at, to, lens }, the dearest pictures: they warm the shaders up and choose the quality
//   ground     (x, z) -> height of the visible floor, null over a hole
//   reset      (run, fresh) when a run is shown or starts again. Read the whole state of the run here and in update:
//              a run can begin at any step, and the events that led there never come
//   update     (run, frame) for every picture, event (e, run, calm) for what just happened, dispose ()
//   and if it needs them: fade (eye, hero, dt), lift (x, z) and markDepth (x, z) for warnings, reach of the shadow,
//   lampAt, which only the ending of the meadow in main.js asks for, and shot (run, rig, hero, real, calm): short shots
//   from the run's beats, written into rig.shot; sea (height) and floor (x, z) for effects over a hole
import * as meadow from './meadow/index.js';
import * as temple from './temple/index.js';

export const STAGES = { meadow, temple };
