import { createInput } from './input.js';
import { createCamera } from './camera.js';
import { createSound } from './sound/index.js';
import { sceneOf, firesOf } from './sound/score.js';
import { clock } from './clock.js';
import { createView } from './view/view.js';
import { createPace } from './view/pace.js';
import { DT, choose, createRun, checkpoint, dropPresses, step } from './sim.js';
import { CARDS } from './cards.js';
import { LEVELS } from './levels/index.js';
import { FLOOR, PLACES, height } from './levels/meadow/land.js';
import { sandAt } from './view/stages/meadow/land.js';
import { createFlow, next, playable } from './app/flow.js';
import { SAVE_KEY, readSave, commitSave, further, readResume, writeResume } from './app/save.js';
import { DEFAULTS, clean, readSettings, writeSettings } from './app/settings.js';
import { createScreens } from './app/screens.js';

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(el => [el.id, el]));
const params = new URLSearchParams(location.search), motion = matchMedia('(prefers-reduced-motion: reduce)');
const quality = /^[0-3]$/.test(params.get('quality') ?? '') ? Number(params.get('quality')) : null;
const pace = createPace({ sharp: quality !== null });
const fixedSeed = /^\d+$/.test(params.get('seed') ?? '') ? Number(params.get('seed')) >>> 0 : null;
const requestedLevel = Object.hasOwn(LEVELS, params.get('level')) ? params.get('level') : 'meadow';
const at = params.has('level') || params.has('step') ? {
  level: requestedLevel, step: LEVELS[requestedLevel].steps.includes(params.get('step')) ? params.get('step') : undefined
} : null;
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const cardOf = new Map(CARDS.map(card => [card.id, card]));
const art = id => `<svg class="sign" viewBox="0 0 64 64" aria-hidden="true"><use href="#sign-${id}"/></svg>`;
const duration = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const input = createInput({ surface: ui.world, stick: ui.stick, strikeButton: ui.strike, dashButton: ui.dash, jumpButton: ui.jump, skipButton: ui.skip });
const sound = createSound(), rig = createCamera();
const ear = { x: 0, z: 0, rx: 1, rz: 0 }, air = { moving: 0, ground: false, surface: 'grass', time: 0 };
const soundWhere = {}, hover = { type: 'hover' }, confirm = { type: 'confirm' };
let soundScene = null, soundFires = 0, soundLevel;
const storage = name => { try { return window[name]; } catch { return null; } };
// Storage is asked for again at each use: blocked at startup, it may open later.
const local = () => storage('localStorage'), session = storage('sessionStorage');
// Lab pages play on a blank slate; all debug links leave the player's storage alone.
const labPage = params.has('lab');
// Links that change the run (place, step, seed) or open the lab never write the player's storage; ?quality only picks
// a picture tier and leaves the game as it is, so a low-tier smoke can still prove the save.
const testing = ['level', 'step', 'seed', 'lab'].some(key => params.has(key));
let save, settings, flow, run, view, loadedStage = null, loadedRun = null, loading = false, loadId = 0;
let viewReady;
let opened = 0, waterAt = null, pile = 0, device = '', lessons = false;
let taught = { move: 0, strike: 0, dash: 0, jump: 0, mirror: 0 };
let scene = null, bossSeen = 1, lockWanted = false, padInput = false;
// The first press starts the audio, which costs one long frame: until then the opening is a still picture.
let still = false, meadowWon = false;
// Another tab saved a newer checkpoint while this one plays: this run's checkpoints must not replace it.
let outdated = false;
// A load past its deadline may still finish; Retry of such a load reloads the page instead of queueing behind it.
let loadDeadline = null, stalled = false;
let pictureDt = 0, pictureReal = 0, changed = true, resized = false, lost = false;
let hearts = '', bossFill, bossChip, labelPosition;
let lab = null;                                            // src/lab/ drives and watches the game for tests; null for a player

const announce = text => { if (ui.live.textContent !== text) ui.live.textContent = text; };
const guard = () => clock.now() - opened >= 350;
const screens = createScreens(ui, { send, pick, guard, onHover: () => sound.event(hover),
  changeSettings(value) {
    const updated = clean(value);
    apply(updated);
    if (!testing) writeSettings(local(), updated);
    return updated;
  }, now: clock.now
});
const shake = rig.shake;
rig.shake = amount => shake(amount * settings.shake);
let picture, pictureChange;
function armInput() {
  input.arm(playable(flow) && !pictureChange);
  input.holdable(flow.state === 'prologue' && !pictureChange);
}
function apply(value) {
  settings = value;
  sound.volume({ music: value.music, effects: value.effects });
  if (view && picture !== value.picture) {
    picture = value.picture;
    const change = pictureChange = view.setPicture(picture);
    pile = pictureDt = pictureReal = 0;
    input.clear();
    armInput();
    if (run) dropPresses(run);
    change.catch(error => console.error(error)).finally(() => {
      if (pictureChange !== change) return;
      pictureChange = null;
      pace.restart();
      input.clear();
      armInput();
      changed = true;
    });
  }
}
function show() {
  screens.show(flow, { hasCheckpoint: flow.checkpoint, ending: scene?.kind === 'ending' });
  if (lab?.speed && !ui.menu.hidden) ui.menu.hidden = true;     // the speed page's panel stands where the menu would
}
function send(event) {
  if (!flow || lost) return;
  if (event.type === 'pause-menu' && event.choice === 'main') event = { ...event, down: run?.status === 'down' };
  const before = flow.state, result = next(flow, event);
  flow = result.flow;
  if (flow.state !== before && chosen.has(event.type)) sound.event(confirm);
  if (event.type === 'won' && event.level === 'meadow') meadowWon = true;
  // Leaving a run for the menu, or a New Game, ends what made this tab's run outdated: its clearing must go through.
  if (event.type === 'confirm-yes' || flow.state === 'menu') outdated = false;
  if (event.type === 'confirm-yes') meadowWon = false;                // a new game forgets the old win too
  if (before === 'menu' && flow.state === 'playing' && !lab) lockWanted = input.device === 'keys';
  if (flow.state !== before) {
    opened = clock.now();
    changed = true;
    const playing = playable(flow);
    armInput();                                          // the shore ends at any press, no hold needed
    if (!playing) input.unlock();
    if (playing) {
      document.activeElement?.blur?.();
      if (lockWanted) input.lock();
    }
    if (flow.state === 'paused') {
      pile = 0;
      input.clear();
      if (run) dropPresses(run);
      announce('Paused.');
    }
    if (before === 'paused' && (playing || flow.state === 'choosing')) {
      pace.restart();
      pile = 0;
      input.clear();
      announce('Resumed.');
    }
    if (before === 'shore') finishShore();
    if (flow.state === 'menu' && scene) { scene = null; document.body.classList.remove('scene'); }
    if (flow.state === 'menu' && before !== 'shore' && !rig.shot.on && run?.level === 'meadow') titleShot();
    if (flow.state === 'result') resultScreen();
    if (before === 'loading' && flow.state === 'prologue' && !lab && !save.seen) still = true;
    // The world fades under a pause and its settings; menu sounds stay.
    sound.paused(['paused', 'settings'].includes(flow.state) && ['playing', 'prologue', 'choosing'].includes(flow.stack[0]));
  }
  for (const effect of result.effects) {
    switch (effect.type) {
      case 'load': loadStage(effect.stage); break;
      case 'start': startRun(effect); break;
      case 'save':
        storeSaveEffect(effect);
        break;
      case 'resume': if (!testing) writeResume(session, effect.level); break;
      case 'scene': startShore(); break;
      case 'veil':
        waterAt = effect.on ? clock.now() : null;
        screens.water(effect.on);
        break;
      case 'reload': reload(); break;
      case 'focus': screens.focus(effect.state); break;
    }
  }
  show();
  // A skip, a new run or a new place sets its music at once; the rest waits for the beat.
  syncSoundScene(flow.state !== before && (event.type === 'skip' || event.type === 'shore-done' || result.effects.some(e => e.type === 'start')));
}
function adoptSave(value) {
  save = value;
  flow = next(flow, { type: 'save-updated', ...save }).flow;
}
// A meadow run is going on, also under its pause and that pause's settings (not under the main menu's settings).
const inRun = () => ['playing', 'choosing'].includes(flow.stack[0] ?? flow.state) && !!run && run.level === 'meadow';
function storeSaveEffect(effect) {
  if (testing) {
    if (effect.seen !== undefined) save.seen = effect.seen;
    if (effect.checkpoint !== undefined && !outdated) save.checkpoint = effect.checkpoint;
    return;
  }
  const result = commitSave(local(), save, effect, { outdated, inRun: inRun() });
  outdated = result.outdated;
  adoptSave(result.memory);
}
window.addEventListener('storage', event => {
  if (testing || !flow || event.key !== SAVE_KEY || event.storageArea !== local()) return;
  const latest = readSave(local());
  // Another tab saved. Its checkpoint becomes this page's only if it is a revision this page has not seen yet and it
  // is further on (then this run is behind it); a late event of an older revision never undoes this page's word.
  if (latest.n > save.n && !save.pending && further(latest.checkpoint, save.checkpoint)) {
    if (inRun()) outdated = true;
    adoptSave({ ...latest, seen: latest.seen || save.seen });
    show();
  } else if (latest.seen && !save.seen) {
    adoptSave({ ...save, seen: true });
    show();
  }
});
const OVER = new Set(['paused', 'settings', 'credits', 'confirm']);
const chosen = new Set(['menu', 'pause-menu', 'confirm-yes', 'confirm-no', 'again', 'back', 'resume', 'retry']);
function help() {
  device = input.device;
  screens.showDevice(device);
  let want = '';
  if (flow.state === 'prologue') {
    if (run?.stepName === 'climb' && run.hero.z >= -97 && run.hero.z <= -91 && !taught.jump) want = 'jump';
    else if (taught.move < 6) want = 'move';
  } else if (flow.state === 'playing' && !scene && run.stepName === 'grass' && lessons) {
    if (taught.move < 6) want = 'move';
    else if (!taught.strike) want = 'strike';
    else if (taught.move > 24) want = !taught.dash ? 'dash' : !taught.jump ? 'jump' : '';
  }
  screens.hint(want);
  if (device === 'pad') padInput = true;
  // A pad press does not unlock audio everywhere: say what does.
  screens.soundHint(padInput && sound.state === 'waiting');
}
const heart = full => `<svg viewBox="0 0 28 28" aria-hidden="true" class="${full ? '' : 'empty'}"><use href="#i-heart"/></svg>`;
function hud(real) {
  const h = run.hero, hideHearts = !LEVELS[run.level].rules.hearts;
  if (ui.hearts.hidden !== hideHearts) ui.hearts.hidden = hideHearts;
  const key = `${h.hearts}/${h.maxHearts}`;
  if (key !== hearts) {
    const was = parseInt(hearts) || 0;
    hearts = key;
    ui.hearts.innerHTML = Array.from({ length: h.maxHearts }, (_, i) => heart(i < h.hearts)).join('');
    ui.hearts.setAttribute('aria-label', `${h.hearts} of ${h.maxHearts} hearts`);
    if (h.hearts < was) ui.hearts.children[h.hearts]?.classList.add('lost');
    ui.hearts.classList.toggle('low', h.hearts === 1);
  }
  const boss = run.enemies.find(e => e.type === 'warden'), on = !!boss && boss.state !== 'wake' && !scene;
  if (ui.boss.hidden === on) ui.boss.hidden = !on;
  if (on) {
    const part = Math.max(0, boss.hp / boss.maxHp);
    bossSeen = part > bossSeen ? part : bossSeen + (part - bossSeen) * (1 - .95 ** (real * 60));
    const fill = `scaleX(${part})`, chip = `scaleX(${bossSeen.toFixed(3)})`, open = boss.state === 'tired';
    if (bossFill !== fill) ui['boss-fill'].style.transform = bossFill = fill;
    if (bossChip !== chip) ui['boss-chip'].style.transform = bossChip = chip;
    if (ui.boss.classList.contains('open') !== open) ui.boss.classList.toggle('open', open);
  }
  if (device === 'touch') {
    const wait = String(h.dashCooldown / run.tuning.dash.cooldown);
    if (ui.dash.style.getPropertyValue('--wait') !== wait) ui.dash.style.setProperty('--wait', wait);
  }
}
const labelAt = rig.camera.position.clone();
function label() {
  let near = null;
  if (run.level === 'meadow' && lessons && run.stepName === 'puzzle' && !run.story.solved && taught.mirror < 2 && !scene) {
    for (const place of [PLACES.mirrorA, PLACES.mirrorB]) {
      const d = Math.hypot(run.hero.x - place.x, run.hero.z - place.z);
      if (d < 4.6 && (!near || d < near.d)) near = { ...place, d };
    }
  }
  const p = near && view.screen(near.x, FLOOR + 2.55, near.z, labelAt);
  const hidden = !p?.ahead;
  if (ui.label.hidden !== hidden) ui.label.hidden = hidden;
  if (hidden) return;
  const at = `translate(-50%, -100%) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
  if (labelPosition !== at) ui.label.style.transform = labelPosition = at;
}

// ---------------------------------------------------------------- cards
function openCards() {
  ui.choices.innerHTML = run.offer.map((id, i) => {
    const card = cardOf.get(id);
    return `<button class="card" type="button" data-index="${i}" style="--i:${i}">${art(id)}<strong>${card.name}</strong><span>${card.line}</span></button>`;
  }).join('');
  send({ type: 'offer' });
  announce('A chest. Choose one gift.');
}
const canPick = () => flow.state === 'choosing' && guard();
function pick(index) {
  if (!canPick() || pictureChange) return;              // nothing moves on while the picture is measured
  lab?.stepping?.(run);
  const events = choose(run, index);
  if (!events.length) return;
  lab?.chose(run, index, events);
  happen(events);
  owned();
  announce(`${cardOf.get(run.cards.at(-1)).name}.`);
  pile = 0;
  send({ type: 'chosen' });
}

// ---------------------------------------------------------------- little scenes: a few seconds of camera, always skippable
function play(kind) {
  const calm = motion.matches, P = PLACES, at = rig.shot.at, to = rig.shot.to;
  if (kind === 'warden') {
    if (calm) return;
    at.set(2.6, FLOOR + 1.5, -24.4);
    scene = { kind, t: 0, long: 2.25, bars: true, frame: t => { rig.shot.on = Math.min(1, t / .45, Math.max(0, (2.25 - t) / .4)); rig.shot.lens = 46; to.set(P.statue.x, FLOOR + 1.5 + t * .65, P.statue.z); } };
  }
  if (kind === 'ending') {
    let lit = false;
    const top = view.stage.lampAt(0, rig.camera.position.clone());
    scene = {
      kind, t: 0, long: 5, bars: true,
      frame: t => {
        const k = Math.min(1, t / (calm ? .01 : 2.6)), e = k * k * (3 - 2 * k);
        at.set(0 + e * 1.4, FLOOR + 3 + e * 8.5, -25 - e * 6);
        to.set(top.x * (.25 + .62 * e), FLOOR + 5 + (top.y * .80 - FLOOR - 5) * e, -60 + (top.z + 60) * e);
        rig.shot.on = calm ? 1 : Math.min(1, t / .9);
        rig.shot.lens = 48 - 17 * e;
        if (!lit && t > 2.0) { lit = true; sound.event({ type: 'light' }); }
      },
      done: () => send({ type: 'won', level: 'meadow' })
    };
  }
  document.body.classList.toggle('scene', !!scene?.bars);
  show();
}
// A skipped scene sets its music at once.
function skipScene() {
  endScene();
  syncSoundScene(true);
}
function endScene() {
  const done = scene?.done;
  input.presses();                                         // the press that ends a scene is spent
  if (!done) rig.shot.on = 0;
  scene = null;
  document.body.classList.remove('scene');
  if (done) done(); else show();
}
function titleShot() {
  // Over the hero's shoulder: the field, the ruin, the sea, and far behind them the temple.
  const s = PLACES.start;
  rig.shot.at.set(s.x - (innerWidth < innerHeight ? 1.2 : 3.4), height(s.x, s.z) + 3.0, s.z + 8.2);
  rig.shot.to.set(5, 12.2, -60);
  rig.shot.lens = innerWidth < innerHeight ? 58 : 44;
  rig.shot.on = 1;
  rig.shot.free = true;
}

// The shore scene lives in the meadow stage (stages/meadow/shore.js): it writes the shot and walks the hero.
function startShore() {
  const shore = view.stage.shore;
  scene = { kind: 'shore', t: 0, long: shore.long, order: null, frame: t => {
    const calm = motion.matches;
    scene.order = shore.frame(t, clock.now() / 1000, run, rig, calm);
    // The water clears first; reduced motion keeps the beats and drops the movement.
    const cut = calm ? Math.max(0, (4.9 - t) / .6, (t - 5.1) / .2) : 1;
    screens.shoreFade(Math.min(1, Math.max(0, (t - .3) / 1.1), cut));
  },
    done: () => send({ type: 'shore-done' }) };
  scene.frame(0);
}
function finishShore() {
  view.stage.shore.frame(view.stage.shore.long, clock.now() / 1000, run, rig, true);
  screens.shoreFade(1);
  scene = null;
}
function handCamera() {
  const on = rig.shot.on;
  if (on && !motion.matches) scene = { kind: 'opening', t: 0, long: 1.2, frame: t => { rig.shot.on = on * Math.max(0, 1 - t / 1.2); } };
  else { rig.shot.on = 0; scene = null; }
}

// ---------------------------------------------------------------- run
function optionsFor(effect) {
  return effect.checkpoint ? { checkpoint: save.checkpoint }
    // A first walk up from the cove, with nothing saved yet, gets the gentle first puzzle.
    : { seed: effect.seed ?? fixedSeed ?? newSeed(), level: effect.level, step: effect.step, from: effect.from,
      firstVisit: effect.from === 'shore' && !flow.checkpoint && !meadowWon };
}
function loadStart(stage) {
  if (flow.at) return { ...flow.at };
  if (stage === 'temple') return { level: stage };
  if (flow.resume === 'meadow' && flow.checkpoint) return { level: stage, checkpoint: true };
  return { level: stage, from: 'shore' };
}
async function loadStage(stage) {
  if (stalled) { location.reload(); return; }      // the stuck load still holds the queue: start the page afresh
  const id = ++loadId;
  loading = true;
  done = -1;
  const active = () => !lost && id === loadId;
  const fail = () => {
    if (!active()) return;
    loadId++;
    loading = false;
    send({ type: 'load-failed' });
    lab?.failed?.('The 3D picture could not start.');
  };
  // The deadline runs on the game clock, so a tab in the background does not run out of time.
  const limit = flow.state === 'water' ? 30000 : 45000;
  loadDeadline = { at: clock.now() + limit, fail: () => {
    if (!active()) return;
    stalled = true;
    loading = false;
    send({ type: 'load-failed' });
    lab?.failed?.('The next place did not load in time.');
  } };
  try {
    if (!view) {
      viewReady ??= createView(ui.world, rig, { quality, pace }).then(value => {
        value.cue(e => { if (e.type === 'flash') sound.event(e, ear); });
        value.onLost(contextLost);
        return value;
      }).catch(error => { viewReady = null; throw error; });
      view = await viewReady;
    }
    if (!active()) return;
    if (loadedStage && loadedStage !== stage) {
      await view.drop(loadedStage);
      if (!active()) return;
      loadedStage = null;
    }
    if (picture !== settings.picture) {
      picture = settings.picture;
      await view.setPicture(picture);
    }
    if (!active()) return;
    await view.load(stage, value => { if (active()) progress(value); });
    if (!active()) return;
    if (flow.stage !== stage) { loading = false; return; }
    loadedStage = stage;
    loadedRun = createRun(optionsFor(loadStart(stage)));
    run = loadedRun;
    view.show(stage, run);
    loading = false;
    send({ type: 'loaded' });
    if (flow.state !== 'water') lab?.ready?.();
  } catch (error) {
    if (!active()) return;
    console.error(error);
    fail();
  } finally {
    if (active()) { loadDeadline = null; stalled = false; }
  }
}
function owned() {
  const value = run.cards.map(id => `<span title="${cardOf.get(id).name}">${art(id)}</span>`).join('');
  if (ui.owned.innerHTML !== value) ui.owned.innerHTML = value;
}
function startRun(effect) {
  if (!effect.keep) outdated = false;                 // a new run starts from the newest save
  if (effect.keep) {
    document.body.classList.remove('scene');
    handCamera();
    sound.event({ type: 'start' });
    syncSoundScene(true);
    return;
  }
  if (loadedRun?.level === effect.level) {
    run = loadedRun;
    loadedRun = null;
  } else run = createRun(optionsFor(effect));
  pile = pictureDt = pictureReal = 0;
  hearts = '';
  bossSeen = 1;
  bossFill = bossChip = undefined;
  taught = { move: 0, strike: 0, dash: 0, jump: 0, mirror: 0 };
  lessons = !effect.checkpoint && (!effect.step || effect.step === 'grass');
  owned();
  scene = null;
  document.body.classList.remove('scene');
  if (loadedStage === effect.level) {
    view.reset(run, true);
    hud(0);
    if (flow.state === 'menu' || flow.state === 'shore') view.stage.shore?.frame(view.stage.shore.long, 0, run, rig, true);
  }
  sound.reset();
  if (playable(flow)) sound.event({ type: 'start' });
}
function resultScreen() {
  const s = run.stats;
  ui.facts.innerHTML = [['Time', duration(s.ticks / 60)], ['Hits taken', s.hitsTaken], ['Falls', s.deaths]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  ui['result-cards'].innerHTML = run.cards.map(id => `<span>${art(id)}${cardOf.get(id).name}</span>`).join('');
  announce('One fire of four. The temple waits.');
}

function happen(events) {
  for (const e of events) {
    view.event(e, run, motion.matches);
    sound.event(e, ear);
    switch (e.type) {
      case 'swing': taught.strike++; break;
      case 'dash': taught.dash++; break;
      case 'jump': taught.jump++; break;
      case 'mirror': taught.mirror++; break;
      case 'solved': sound.event({ type: 'grind' }); announce('The gate opens.'); break;
      case 'offer': openCards(); break;
      case 'wave': announce(e.index === 1 ? 'The court closes.' : 'More come.'); break;
      case 'wake': play('warden'); announce('The Warden wakes.'); break;
      case 'tired': announce(run.level === 'meadow' ? 'The Warden is tired.' : 'The Shadow opens.'); break;
      case 'retry': view.reset(run, false); sound.reset(); syncSoundScene(true); hearts = ''; bossSeen = 1; break;
      case 'checkpoint': send({ type: 'checkpoint', value: checkpoint(run) }); break;
      case 'won': if (run.level === 'temple') send({ type: 'won', level: 'temple' }); else play('ending'); break;
    }
  }
}

const gatesWere = {};
function tick(order) {
  lab?.stepping?.(run);
  const { x, z } = run.hero;
  for (const name in run.gates) gatesWere[name] = run.gates[name];
  const events = step(run, order);
  // A gate that starts to sink sends no event of its own (only when it is open): its stone grinds as it goes.
  // (The meadow's gate grinds with its puzzle's `solved`; only the temple's needs this.)
  if (run.level === 'temple') for (const name in run.gates) if (run.gates[name] === 'opening' && gatesWere[name] !== 'opening') sound.event({ type: 'grind' });
  const distance = Math.hypot(run.hero.x - x, run.hero.z - z);
  let walked = distance <= 1 ? distance : 0;
  for (const e of events) if (e.type === 'back' || e.type === 'retry') { walked = 0; break; }
  listenToSteps(walked);
  lab?.stepped(run, order, events);
  return events;
}

// ---------------------------------------------------------------- menus
function pause() {
  if (scene?.kind === 'ending' && flow.state === 'playing') {
    if (scene.t > .4) skipScene();
  } else if (playable(flow) || ['shore', 'choosing'].includes(flow.state) || guard()) send({ type: 'pause' });
}
function hidden() {
  // The ending is a scene, not play: losing the window lets it finish rather than pause the win away.
  if (scene?.kind === 'ending') return;
  pace.restart();
  pile = 0;
  input.clear();
  send({ type: 'hidden' });
}
ui.pause.addEventListener('click', pause);
ui.skip.addEventListener('click', () => {
  if (flow?.state === 'shore') send({ type: 'shore-done' });
  else if (scene?.kind === 'ending' && scene.t > .4) skipScene();
});
// On touch a full hold skips when the finger lifts (the audio starts there), or at once if the browser cancels it.
let skipOnLift = false;
input.onHold(action => {
  if (action !== 'done') return;
  if (still && input.device === 'touch') skipOnLift = true;
  else send({ type: 'skip' });
});
for (const name of ['pointercancel', 'touchcancel']) window.addEventListener(name, () => {
  if (skipOnLift) { skipOnLift = false; send({ type: 'skip' }); }
}, { capture: true, passive: true });
ui.world.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && playable(flow)) { lockWanted = true; input.lock(); }
});
// Audio starts only inside a trusted press: the browser refuses it elsewhere, and warns.
for (const name of ['keydown', 'pointerup', 'touchend', 'pointerdown']) window.addEventListener(name, e => {
  if (!e.isTrusted) return;
  const starts = name !== 'pointerdown' || e.pointerType === 'mouse';
  const finishSkip = skipOnLift && starts;
  if (finishSkip) skipOnLift = false;
  if (starts) still = false;
  if (name === 'keydown' && (e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey)) return;
  if (starts && (!navigator.userActivation || navigator.userActivation.isActive)) sound.unlock(true);
  if (finishSkip) send({ type: 'skip' });
  if (name === 'pointerup' && flow?.state === 'shore') send({ type: 'shore-done' });
}, { capture: true, passive: true });
input.onMenu((action, e) => {
  if (!flow) return;
  still = false;
  if (input.device === 'pad') padInput = true;
  if (action === 'pause') { pause(); return; }
  if (flow.state === 'shore' && action === 'confirm') { send({ type: 'shore-done' }); return; }
  if (playable(flow)) {
    if (pictureChange) return;
    if (action === 'confirm' && scene && scene.t > .4 && scene.kind !== 'opening') skipScene();
    return;
  }
  if (!guard()) return;
  if (action === 'confirm') screens.confirm();
  else if (['up', 'down', 'left', 'right'].includes(action)) screens.move(action);
  else if (flow.state === 'choosing') pick(['one', 'two', 'three'].indexOf(action));
});
// Input owns the game keys; native controls must get their own arrows and activation.
window.addEventListener('keydown', e => {
  if (e.target.matches?.('input[type="range"], input[type="radio"]') &&
      (e.code.startsWith('Arrow') || e.code === 'Space')) {
    e.stopImmediatePropagation();
  }
}, true);
window.addEventListener('keydown', screens.trap);
window.addEventListener('blur', hidden);
input.onLost(hidden);
document.addEventListener('visibilitychange', () => {
  sound.hidden(document.hidden);
  pace.restart();
  pile = 0;
  input.clear();
  changed = true;
  if (document.hidden) hidden();
});
document.addEventListener('pointerlockchange', () => { if (!input.locked && playable(flow)) hidden(); });

// ---------------------------------------------------------------- the loop
Object.defineProperty(window, '__game', {
  get() {
    const state = flow?.state ?? 'loading', focus = screens.focusIndex;
    if (!run) return { state };
    const { stepName, status, hero, enemies, marks, gates, cards, offer, stats, tick, seed, lastHit } = run;
    const { mirrors, beam, chests, solved, wave, crumble } = run.story;
    return structuredClone({
      state, step: stepName, status, tick, seed, hero, hearts: hero.hearts, marks, mirrors, beam, gates, chests, cards, offer, stats, solved, wave, crumble, lastHit, focus, canPick: canPick(), device: input.device, scene: scene?.kind ?? null, locked: input.locked,
      enemies: enemies.map(({ id, type, x, z, hp, state: s, stateTick, stateTicks, move, radius, fx, fz }) => ({ id, type, x, z, hp, state: s, stateTick, stateTicks, move, radius, fx, fz })),
      camera: { yaw: rig.yaw, pitch: rig.pitch, x: rig.camera.position.x, y: rig.camera.position.y, z: rig.camera.position.z }, frame: view?.frame
    });
  }
});

Object.defineProperty(window, '__sound', { get: () => ({ state: sound.state, memory: sound.memory(), slowest: sound.slowest(), call: sound.slowestCall(), play: sound.slowestPlay(), heard: sound.heard(), scene: soundScene, fires: soundFires, level: sound.meter }) });
function syncSoundScene(now = false) {
  if (!flow) return;
  // A screen over the play or over the menu keeps the music of what lies under it.
  soundWhere.state = OVER.has(flow.state) ? flow.stack[0] ?? flow.state : flow.state;
  soundWhere.level = run?.level;
  soundWhere.step = run?.stepName;
  soundWhere.story = run?.story;
  const name = sceneOf(soundWhere), fires = firesOf(run?.story);
  if (now || name !== soundScene || fires !== soundFires || soundLevel !== soundWhere.level) {
    soundScene = name;
    soundFires = fires;
    soundLevel = soundWhere.level;
    sound.scene(name, { fires, now, level: soundWhere.level });
  }
}
function listenFromCamera() {
  ear.x = rig.camera.position.x;
  ear.z = rig.camera.position.z;
  const right = rig.camera.matrixWorld.elements, length = Math.hypot(right[0], right[2]) || 1;
  ear.rx = right[0] / length;
  ear.rz = right[2] / length;
}
function listenToSteps(moving) {
  if (!run) return;
  const hero = run.hero;
  air.time = clock.now() / 1000;
  air.ground = hero.air === 0 && run.status !== 'down' && hero.state !== 'fallen' && hero.state !== 'held';
  air.moving = air.ground ? moving : 0;
  // Sand where the ground's own shader paints sand (low and near the sea, grass.js), grass elsewhere on the meadow,
  // stone in the ruin and the temple.
  air.surface = run.level === 'meadow' && hero.z > 3 ? (sandAt(hero.x, hero.z) ? 'sand' : 'grass') : 'stone';
  sound.air(air);
}

const QUIET = new Set(['paused', 'choosing', 'settings', 'credits', 'confirm']), MOVING = new Set(['menu', 'shore', 'result']);
const wantsPicture = () => still && flow.state === 'prologue' ? changed || resized : changed || resized || !QUIET.has(flow.state) || clock.now() - opened < 500;

export function advance(ms, draw = true) {
  if (lost || !flow) return;
  clock.advance(ms);
  const now = clock.now(), real = ms / 1000, calm = motion.matches;
  input.poll(real);
  screens.hold(input.hold().part);
  screens.advance();
  if (loadDeadline && now >= loadDeadline.at) { const late = loadDeadline; loadDeadline = null; late.fail(); }
  if (waterAt !== null && now - waterAt >= 2500) {
    waterAt = null;
    send({ type: 'water-long' });
  }
  if (!run || loading || pictureChange || flow.state === 'loading' || loadedStage !== run.level) return;
  help();
  const turn = input.turn();
  if (still && input.device !== 'touch') {
    const m = input.move();
    if (m.x || m.z || turn.x || turn.y || input.pending) still = false;
  }
  const playing = playable(flow) && !(still && flow.state === 'prologue');
  if (playing && !scene?.bars) rig.turn(turn.x * settings.camera, turn.y * settings.camera);
  let dt = playing || MOVING.has(flow.state) ? real : 0;
  const walking = flow.state === 'shore' && scene?.kind === 'shore';            // the scene walks the hero itself
  if ((playing || walking) && run.status !== 'won') {
    pile += real * run.pace;
    while (pile >= DT && (playable(flow) || walking && flow.state === 'shore')) {
      pile -= DT;
      const held = scene?.bars;
      const m = held || walking ? { x: 0, z: 0 } : input.move(), fx = Math.sin(rig.yaw), fz = Math.cos(rig.yaw), press = input.presses();
      const order = walking ? scene.order ?? {} : !held && lab?.order(run) || { x: fx * -m.z - fz * m.x, z: fz * -m.z + fx * m.x,
        strike: press.strike && !held, dash: press.dash && !held, jump: press.jump && !held };
      if (calm && run.freeze) { tick(order); while (run.freeze) tick({}); }
      happen(tick(order));
      taught.move += Math.hypot(run.hero.x - run.hero.px, run.hero.z - run.hero.pz);
    }
    if (run.freeze) dt = 0;
  }
  if (loading || loadedStage !== run.level) return;
  if (scene && (playable(flow) || flow.state === 'shore')) {
    scene.t += real;
    rig.shot.free = true;
    scene.frame(Math.min(scene.t, scene.long));
    if (scene.t >= scene.long) endScene();
  }
  const mix = run.freeze || !playable(flow) || run.status === 'won' ? 1 : pile / DT;
  if (flow.state === 'menu') {
    // The end of the shore scene is also the menu's resting picture.
    if (run.hero.z > 90) view.stage.shore.frame(view.stage.shore.long, 0, run, rig, true); else if (!rig.shot.on) titleShot();
    if (!calm) {
      if (run.hero.z <= 90) titleShot();
      rig.shot.at.x += Math.sin(now * .00011) * .7;
      rig.shot.at.y += Math.sin(now * .00017) * .22;
    }
  }
  // The eye rests with the picture: what it does while nothing is drawn, the hand would not see.
  if (draw && resized) { view.resize(); resized = false; changed = true; }
  if (wantsPicture()) view.follow(run, mix, real, calm);
  listenFromCamera();
  syncSoundScene();
  listenToSteps(0);
  if (playable(flow)) hud(real);
  if (draw || wantsPicture()) { pictureDt += dt; pictureReal += real; }
  if (!draw) return;
  view.render(run, mix, pictureDt, pictureReal, calm);
  pictureDt = pictureReal = 0;
  changed = resized = false;
  if (playable(flow)) label();
}

function frame(now) {
  if (lost) return;
  requestAnimationFrame(frame);
  if (document.hidden || lab?.held) return;
  const cpu = lab?.measuring ? performance.now() : 0;
  const t = pace.tick(now, !loading && !pictureChange && flow?.state !== 'loading' && wantsPicture());
  advance(t.real * 1000, t.draw);
  if (lab?.measuring) lab.picture(now, t.draw, performance.now() - cpu);
}

let done = -1;
function progress(value) {
  const percent = Math.floor(value * 100);
  if (percent === done) return;
  done = percent;
  const valueAt = String(percent / 100);
  if (ui.loading.style.getPropertyValue('--done') !== valueAt) ui.loading.style.setProperty('--done', valueAt);
}
function loadingError() {
  ui.loading.classList.remove('progress');
  ui.loading.textContent = 'This browser could not start the 3D picture. Try Chrome or Edge, with graphics acceleration on.';
}
function contextLost() {
  if (lost) return;
  if (lab?.speed) { lost = true; lab.failed('The graphics context was lost.'); return; }
  send({ type: 'lost' });
}
function reload() {
  lost = true;
  screens.water(false, true);
  screens.shoreFade(1);
  document.body.classList.remove('scene');
  // Allow two automatic reloads in a minute, then leave the error on screen.
  const key = 'ruin-isle.context-lost', now = Date.now();
  try {
    if (!lab) {                                   // debug links are guarded too; only the lab's own runs are not
      const raw = JSON.parse(session.getItem(key) ?? '[]');
      const recent = (Array.isArray(raw) ? raw : [raw]).filter(time => Number.isFinite(time) && now - time < 60000);
      if (recent.length >= 2) return queueMicrotask(loadingError);
      session.setItem(key, JSON.stringify([...recent, now]));
    }
  } catch {
    if (performance.now() < 60000 && performance.getEntriesByType('navigation')[0]?.type === 'reload') return queueMicrotask(loadingError);
  }
  queueMicrotask(() => { ui.loading.classList.remove('progress'); ui.loading.textContent = 'One moment.'; });
  setTimeout(() => location.reload(), 100);
}

window.addEventListener('resize', () => { resized = true; });
motion.addEventListener('change', () => { changed = true; });

/** `?lab=bench` is the speed page, for everybody. Plain `?lab` gives the controls of tools/play.py, only in a build made for it. */
async function openLab() {
  const file = params.get('lab') === 'bench' ? './speed.js'
    : LAB && ['127.0.0.1', 'localhost'].includes(location.hostname) ? './control.js' : null;
  if (!file) return;
  const { createLab } = await import(file);
  lab = createLab({
    rig, pace, input, advance, pick, canPick, motion, now: clock.now,
    start: part => send({ type: 'lab-start', part }), stop: () => { if (playable(flow) || flow.state === 'choosing') send({ type: 'pause' }); },
    unlock: () => sound.unlock(), settled: () => sound.settled(), get sound() { return settings.music === 0 && settings.effects === 0 ? 'off' : sound.state; },
    get run() { return run; }, get state() { return flow.state; }, get view() { return view; }, get scene() { return scene; }, get focus() { return screens.focusIndex; },
    get opened() { return opened; }
  });
}
(async () => {
  if (params.has('lab')) await openLab();
  // The speed page measures a first launch; the lab tools start where an agent asks.
  save = labPage ? { seen: params.get('lab') !== 'bench' && params.get('ftue') !== '1', checkpoint: null, n: 0 } : readSave(local());
  settings = labPage ? { ...DEFAULTS } : readSettings(local());
  apply(settings);
  screens.fill(settings);
  // A ?quality link fixes the picture: the Picture choice says so instead of seeming to do nothing.
  if (quality !== null) {
    for (const radio of ui['settings-form'].elements.namedItem('picture')) radio.disabled = true;
    ui['settings-form'].querySelector('.choice legend').textContent = 'Picture (set by the link)';
  }
  flow = createFlow({ ...save, resume: labPage ? null : readResume(session), at });
  show();
  requestAnimationFrame(frame);                          // the pace learns the screen's rate while the place loads
  send({ type: 'boot' });
})().catch(error => { console.error(error); loadingError(); lab?.failed?.('The 3D picture could not start.'); });
