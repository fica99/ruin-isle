import { createInput } from './input.js';
import { createCamera } from './camera.js';
import { createSound } from './sound/index.js';
import { sceneOf, firesOf } from './sound/score.js';
import { clock } from './clock.js';
import { createView } from './view/view.js';
import { createPace } from './view/pace.js';
import { DT, choose, createRun, dropPresses, step } from './sim.js';
import { CARDS } from './cards.js';
import { LEVELS } from './levels/index.js';
import { FLOOR, PLACES, height } from './levels/meadow/land.js';

const $ = id => document.getElementById(id);
const ui = Object.fromEntries(['world', 'stick', 'strike', 'dash', 'jump', 'hud', 'hearts', 'owned', 'boss', 'boss-fill', 'boss-chip', 'hint', 'label', 'ready', 'play', 'ready-hint', 'loading', 'choosing',
  'choices', 'paused', 'resume', 'restart', 'sound', 'result', 'again', 'facts', 'result-cards', 'bars', 'live', 'pause', 'skip'].map(id => [id, $(id)]));
const params = new URLSearchParams(location.search), motion = matchMedia('(prefers-reduced-motion: reduce)');
const quality = /^[0-3]$/.test(params.get('quality') ?? '') ? Number(params.get('quality')) : null;
const pace = createPace({ sharp: quality !== null });
const fixedSeed = /^\d+$/.test(params.get('seed') ?? '') ? Number(params.get('seed')) >>> 0 : null;
const level = Object.hasOwn(LEVELS, params.get('level') ?? '') ? params.get('level') : 'meadow';
const stepNames = LEVELS[level].steps;
const startStep = stepNames.includes(params.get('step')) ? params.get('step') : stepNames[0];
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const cardOf = new Map(CARDS.map(card => [card.id, card]));
const art = id => `<svg class="sign" viewBox="0 0 64 64" aria-hidden="true"><use href="#sign-${id}"/></svg>`;
const duration = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

const input = createInput({ surface: ui.world, stick: ui.stick, strikeButton: ui.strike, dashButton: ui.dash, jumpButton: ui.jump });
const visitKey = 'ruin-isle.visited', soundKey = 'ruin-isle.sound';
let visited = false, soundOff = false;
try { visited = localStorage.getItem(visitKey) === 'yes'; } catch { /* private mode */ }
try { soundOff = localStorage.getItem(soundKey) === 'off'; } catch { /* private mode */ }
const sound = createSound(soundOff ? { music: 0, effects: 0 } : {}), rig = createCamera();
const ear = { x: 0, z: 0, rx: 1, rz: 0 }, air = { moving: 0, ground: false, surface: 'grass', time: 0 };
const soundWhere = {}, hover = { type: 'hover' }, confirm = { type: 'confirm' };
let soundScene = null, soundFires = 0, soundLevel;

let state = 'loading', run, view, opened = 0, focus = 0;
let pile = 0, device = '', hearts = '', hintKey = '', taught = { move: 0, strike: 0, dash: 0, jump: 0, mirror: 0 };
let scene = null, bossSeen = 1, lockWanted = false;
let pictureDt = 0, pictureReal = 0, changed = true, resized = false, lost = false;
let bossFill, bossChip, labelPosition;
let lab = null;                                            // src/lab/ drives and watches the game for tests; null for a player

const announce = text => { ui.live.textContent = text; };

// ---------------------------------------------------------------- screens
function setState(next) {
  if (state === next) return;
  if (state === 'paused' && next === 'playing') pace.restart();
  state = next;
  sound.paused(next === 'paused');
  changed = true;
  document.body.dataset.state = next;
  opened = clock.now();
  const playing = next === 'playing';
  ui.ready.hidden = next !== 'ready' && next !== 'loading';
  ui.hud.hidden = next !== 'playing' && next !== 'paused' && next !== 'choosing';
  ui.hud.inert = !playing;
  ui.choosing.hidden = next !== 'choosing';
  ui.paused.hidden = next !== 'paused';
  ui.result.hidden = next !== 'result';
  if (!playing) ui.label.hidden = true;
  input.arm(playing);
  if (playing) { if (lockWanted) input.lock(); document.activeElement?.blur?.(); } else input.unlock();
  if (next === 'ready') ui.play.focus({ preventScroll: true });
  if (next === 'paused') ui.resume.focus({ preventScroll: true });
  if (next === 'result') ui.again.focus({ preventScroll: true });
}
const keys = (...names) => names.map(n => `<kbd>${n}</kbd>`).join('');
const HELP = {
  keys: { move: `${keys('W', 'A', 'S', 'D')} move`, look: `${keys('Mouse')} look`, strike: `${keys('J')} or ${keys('Click')} strike`,
    dash: `${keys('Shift')} dash`, jump: `${keys('Space')} jump` },
  pad: { move: `${keys('L')} move`, look: `${keys('R')} look`, strike: `${keys('X')} strike`, dash: `${keys('B')} dash`, jump: `${keys('A')} jump` },
  touch: { move: 'Left thumb moves', look: 'drag to look', strike: '', dash: '', jump: 'Jump' }
};
function help() {
  if (device !== input.device) {
    device = input.device;
    document.body.dataset.device = device;
    const all = HELP[device];
    ui['ready-hint'].innerHTML = [all.move, all.look, all.strike, all.dash, device === 'touch' ? '' : all.jump].filter(Boolean).map(t => `<span>${t}</span>`).join('');
    hintKey = '';
  }
  // One lesson at a time, only until it is done once.
  let want = '';
  if (state === 'playing' && !scene && run.stepName === 'grass' && startStep === 'grass') {
    if (taught.move < 6) want = 'move';
    else if (!taught.strike) want = 'strike';
    else if (taught.move > 24) want = !taught.dash ? 'dash' : !taught.jump ? 'jump' : '';
  }
  if (want !== hintKey) {
    hintKey = want;
    const text = HELP[device][want] || { move: 'Left thumb moves', strike: 'Strike with the sword', dash: 'Dash out of danger' }[want] || '';
    ui.hint.hidden = !want;
    if (want) ui.hint.innerHTML = text;
  }
}
const heart = full => `<svg viewBox="0 0 28 28" aria-hidden="true" class="${full ? '' : 'empty'}"><use href="#i-heart"/></svg>`;
function hud(real) {
  const h = run.hero, key = `${h.hearts}/${h.maxHearts}`;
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
  if (run.stepName === 'puzzle' && !run.story.solved && taught.mirror < 2 && !scene) {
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
  setState('choosing');
  select(0, false);
  announce('A chest. Choose one gift.');
}
function select(index, tick = true) {
  if (state !== 'choosing') return;
  focus = (index + 3) % 3;
  [...ui.choices.children].forEach((c, i) => { c.dataset.on = i === focus; });
  ui.choices.children[focus].focus({ preventScroll: true });
  if (tick) sound.event(hover);
}
const canPick = () => state === 'choosing' && clock.now() - opened >= 350;
function pick(index) {
  if (!canPick()) return;
  lab?.stepping?.(run);
  const events = choose(run, index);
  if (!events.length) return;
  sound.event(confirm);
  lab?.chose(run, index, events);
  happen(events);
  ui.owned.innerHTML = run.cards.map(id => `<span title="${cardOf.get(id).name}">${art(id)}</span>`).join('');
  announce(`${cardOf.get(run.cards.at(-1)).name}.`);
  pile = 0;
  setState('playing');
}

// ---------------------------------------------------------------- little scenes: a few seconds of camera, always skippable
function play(kind) {
  const calm = motion.matches, P = PLACES, at = rig.shot.at, to = rig.shot.to;
  if (kind === 'opening') scene = { kind, t: 0, long: 2.1, frame: t => { rig.shot.on = 1 - Math.min(1, t / 2.1); } };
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
      done: result
    };
  }
  document.body.classList.toggle('scene', !!scene?.bars);
  ui.skip.hidden = kind !== 'ending';
}
function endScene() {
  const done = scene?.done;
  input.presses();                                         // the press that ends a scene is spent
  if (!done) rig.shot.on = 0;
  scene = null;
  document.body.classList.remove('scene');
  ui.skip.hidden = true;
  done?.();
}
function skipScene() {
  endScene();
  syncSoundScene(true);
}
function titleShot() {
  if (run.level !== 'meadow') { rig.shot.on = 0; return; }   // the temple has its own first picture
  // Over the hero's shoulder: the field, the ruin, the sea, and far behind them the temple.
  const s = PLACES.start;
  rig.shot.at.set(s.x - (innerWidth < innerHeight ? 1.2 : 3.4), height(s.x, s.z) + 3.0, s.z + 8.2);
  rig.shot.to.set(5, 12.2, -60);
  rig.shot.lens = innerWidth < innerHeight ? 58 : 44;
  rig.shot.on = 1;
  rig.shot.free = true;
}

// ---------------------------------------------------------------- run
function begin(first, part) {
  const step = part?.step ?? startStep;
  run = createRun({ seed: part?.seed ?? (first ? run.seed : fixedSeed ?? newSeed()), level: part?.level ?? level, step, firstVisit: !part && !visited });
  visited = true;
  if (!lab && run.level === 'meadow') try { localStorage.setItem(visitKey, 'yes'); } catch { /* private mode */ }   // the meadow's first visit is its own
  pile = 0;
  hearts = '';
  bossSeen = 1;
  taught = { move: 0, strike: 0, dash: 0, jump: 0, mirror: 0 };
  ui.owned.innerHTML = run.cards.map(id => `<span title="${cardOf.get(id).name}">${art(id)}</span>`).join('');
  const keep = rig.shot.on;
  if (scene) { scene.done = null; endScene(); }
  view.reset(run, true);
  sound.unlock();
  lockWanted = !part;
  setState('playing');
  sound.reset();
  syncSoundScene(true);
  sound.event({ type: 'start' });
  if (step === 'grass') { titleShot(); if (first && keep && !motion.matches) play('opening'); else rig.shot.on = 0; } else rig.shot.on = 0;
}
function pause() {
  if (state !== 'playing') return;
  input.clear();
  dropPresses(run);
  setState('paused');
  announce('Paused.');
}
function result() {
  const s = run.stats;
  ui.facts.innerHTML = [['Time', duration(s.ticks / 60)], ['Hits taken', s.hitsTaken], ['Falls', s.deaths]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  ui['result-cards'].innerHTML = run.cards.map(id => `<span>${art(id)}${cardOf.get(id).name}</span>`).join('');
  setState('result');
  announce('One light of three. The temple waits.');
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
      case 'won': if (run.level === 'meadow') play('ending'); else result(); break;   // the shell takes the temple's end to the shore
    }
  }
}

function tick(order) {
  lab?.stepping?.(run);
  const { x, z } = run.hero;
  const events = step(run, order);
  const distance = Math.hypot(run.hero.x - x, run.hero.z - z);
  let walked = distance <= 1 ? distance : 0;
  for (const e of events) if (e.type === 'back' || e.type === 'retry') { walked = 0; break; }
  listenToSteps(walked);
  lab?.stepped(run, order, events);
  return events;
}

// ---------------------------------------------------------------- menus
ui.play.addEventListener('click', () => { sound.event(confirm); begin(true); });
ui.again.addEventListener('click', () => { sound.event(confirm); begin(false); });
ui.restart.addEventListener('click', () => { sound.event(confirm); begin(false); });
ui.resume.addEventListener('click', () => { sound.event(confirm); setState('playing'); announce('Resumed.'); });
ui.pause.addEventListener('click', pause);
ui.skip.addEventListener('click', () => { if (scene && scene.t > .4) skipScene(); });
ui.sound.addEventListener('click', () => {
  if (lab?.speed) return;
  soundOff = !soundOff;
  const value = soundOff ? 0 : .8;
  sound.volume({ music: value, effects: value });
  try { localStorage.setItem(soundKey, soundOff ? 'off' : 'on'); } catch { /* private mode */ }
  showSound();
});
function showSound() { ui.sound.textContent = `Sound ${soundOff ? 'off' : 'on'}`; }
ui.choices.addEventListener('pointerover', e => { const c = e.target.closest('.card'); if (c && e.pointerType === 'mouse' && Number(c.dataset.index) !== focus) select(Number(c.dataset.index)); });
ui.choices.addEventListener('click', e => { const c = e.target.closest('.card'); if (c) pick(Number(c.dataset.index)); });
ui.world.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && state === 'playing' && !input.locked) input.lock(); });
for (const name of ['keydown', 'pointerup', 'touchend', 'pointerdown']) window.addEventListener(name, e => {
  if (!e.isTrusted || navigator.userActivation && !navigator.userActivation.isActive) return;
  if (name === 'keydown' && (e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey)) return;
  if (name !== 'pointerdown' || e.pointerType === 'mouse') sound.unlock(true);
}, { capture: true, passive: true });

const menuOf = () => state === 'paused' ? [ui.resume, ui.restart, ui.sound] : state === 'result' ? [ui.again] : state === 'ready' ? [ui.play] : [];
function moveMenu(menu, index) {
  const next = menu[index];
  if (!next || next === document.activeElement) return;
  next.focus();
  sound.event(hover);
}
input.onMenu((action, e) => {
  if (action === 'pause') {
    if (scene?.kind === 'ending') { if (scene.t > .4) skipScene(); } else if (state === 'playing') pause();
    else if (state === 'paused' && clock.now() - opened > 200) ui.resume.click();
    return;
  }
  if (state === 'playing') { if (action === 'confirm' && scene && scene.t > .4 && scene.kind !== 'opening') skipScene(); return; }
  if (clock.now() - opened < 350) return;
  if (state === 'choosing') {
    if (action === 'confirm') pick(focus);
    else if (action === 'left' || action === 'up') select(focus - 1);
    else if (action === 'right' || action === 'down') select(focus + 1);
    else pick(['one', 'two', 'three'].indexOf(action));
    return;
  }
  const menu = menuOf(), at = menu.indexOf(document.activeElement);
  if (action === 'confirm') (menu[Math.max(0, at)])?.click();
  else if (action === 'up' || action === 'left') moveMenu(menu, (at - 1 + menu.length) % menu.length);
  else if (action === 'down' || action === 'right') moveMenu(menu, (at + 1) % menu.length);
});
window.addEventListener('keydown', e => {
  if (e.code !== 'Tab') return;
  const menu = state === 'choosing' ? [...ui.choices.children] : menuOf();
  if (!menu.length) return;
  e.preventDefault();
  const at = menu.indexOf(document.activeElement), next = (at + (e.shiftKey ? -1 : 1) + menu.length) % menu.length;
  if (state === 'choosing') select(next); else menu[next].focus();
});
window.addEventListener('blur', () => { pace.restart(); pause(); });
input.onLost(pause);
document.addEventListener('visibilitychange', () => { sound.hidden(document.hidden); pace.restart(); changed = true; if (document.hidden) pause(); });
document.addEventListener('pointerlockchange', () => { if (!input.locked && state === 'playing') pause(); });

// ---------------------------------------------------------------- the loop
Object.defineProperty(window, '__sound', { get: () => ({ state: sound.state, memory: sound.memory(), slowest: sound.slowest(), call: sound.slowestCall(), play: sound.slowestPlay(), heard: sound.heard(), scene: soundScene, fires: soundFires, level: sound.meter }) });
Object.defineProperty(window, '__game', {
  get() {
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

const wantsPicture = () => changed || resized || (state !== 'paused' && state !== 'choosing') || clock.now() - opened < 500;
function syncSoundScene(now = false) {
  soundWhere.state = state;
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
  const hero = run.hero;
  air.ground = hero.air === 0 && run.status !== 'down' && hero.state !== 'fallen' && hero.state !== 'held';
  air.moving = air.ground ? moving : 0;
  air.surface = run.level === 'meadow' && hero.z > 3 ? 'grass' : 'stone';
  sound.air(air);
}

export function advance(ms, draw = true) {
  if (lost || state === 'loading') return;
  clock.advance(ms);
  const now = clock.now(), real = ms / 1000, calm = motion.matches;
  input.poll(real);
  help();
  const playing = state === 'playing';
  const turn = input.turn();
  if (playing && !scene?.bars) rig.turn(turn.x, turn.y);
  listenFromCamera();
  air.time = now / 1000;
  let dt = playing || state === 'ready' || state === 'result' ? real : 0;
  if (playing && run.status !== 'won') {
    pile += real * run.pace;
    while (pile >= DT && state === 'playing') {
      pile -= DT;
      const held = scene?.bars;
      const m = held ? { x: 0, z: 0 } : input.move(), fx = Math.sin(rig.yaw), fz = Math.cos(rig.yaw), press = input.presses();
      const order = !held && lab?.order(run) || { x: fx * -m.z - fz * m.x, z: fz * -m.z + fx * m.x,
        strike: press.strike && !held, dash: press.dash && !held, jump: press.jump && !held };
      if (calm && run.freeze) { tick(order); while (run.freeze) tick({}); }
      happen(tick(order));
      const walked = Math.hypot(run.hero.x - run.hero.px, run.hero.z - run.hero.pz);
      taught.move += walked;
    }
    if (run.freeze) dt = 0;
  }
  if (scene && (playing || scene.kind !== 'opening')) {
    if (playing) scene.t += real;
    rig.shot.free = true;
    scene.frame(scene.t);
    if (scene.t >= scene.long) endScene();
  }
  const mix = run.freeze || !playing || run.status === 'won' ? 1 : pile / DT;
  if (state === 'ready') { titleShot(); rig.shot.at.x += Math.sin(now * .00011) * .7 * (calm ? 0 : 1); rig.shot.at.y += Math.sin(now * .00017) * .22 * (calm ? 0 : 1); }
  // The eye rests with the picture: what it does while nothing is drawn, the hand would not see.
  if (draw && resized) { view.resize(); resized = false; changed = true; }
  if (wantsPicture()) view.follow(run, mix, real, calm);
  listenFromCamera();
  syncSoundScene();
  listenToSteps(0);
  if (state === 'playing') hud(real);
  if (draw || wantsPicture()) { pictureDt += dt; pictureReal += real; }
  if (!draw) return;
  view.render(run, mix, pictureDt, pictureReal, calm);
  pictureDt = pictureReal = 0;
  changed = resized = false;
  if (state === 'playing') label();
}

function frame(now) {
  if (lost) return;
  requestAnimationFrame(frame);
  if (document.hidden || lab?.held) return;
  const cpu = lab?.measuring ? performance.now() : 0;
  const t = pace.tick(now, state !== 'loading' && wantsPicture());
  advance(t.real * 1000, t.draw);
  if (lab?.measuring) lab.picture(now, t.draw, performance.now() - cpu);
}

let done = -1;
function progress(value) {
  const percent = Math.floor(value * 100);
  if (percent === done) return;
  done = percent;
  ui.loading.style.setProperty('--done', percent / 100);
}
function loadingError(error) {
  if (error) console.error(error);
  ui.loading.classList.remove('progress');
  ui.loading.textContent = 'This browser could not start the 3D picture. Try Chrome or Edge, with graphics acceleration on.';
}
function contextLost() {
  if (lost) return;
  lost = true;
  if (lab?.speed) { lab.failed('The graphics context was lost.'); return; }
  setState('loading');
  document.body.classList.remove('scene');
  ui.skip.hidden = true;
  ui.play.hidden = true;
  ui.loading.hidden = false;
  ui.loading.classList.remove('progress');
  ui.loading.textContent = 'One moment.';
  // Lost again soon after our own reload: another one would not help. Without storage a reload of the page stands for ours.
  const key = 'ruin-isle.context-lost', now = Date.now();
  try {
    if (now - Number(sessionStorage.getItem(key)) < 10000) return loadingError();
    sessionStorage.setItem(key, String(now));
  } catch {
    if (performance.now() < 10000 && performance.getEntriesByType('navigation')[0]?.type === 'reload') return loadingError();
  }
  setTimeout(() => location.reload(), 100);
}

window.addEventListener('resize', () => { resized = true; });
motion.addEventListener('change', () => { changed = true; });
showSound();
help();

/** `?lab=bench` is the speed page, for everybody. Plain `?lab` gives the controls of tools/play.py, only in a build made for it. */
async function openLab() {
  const file = params.get('lab') === 'bench' ? './speed.js'
    : LAB && ['127.0.0.1', 'localhost'].includes(location.hostname) ? './control.js' : null;
  if (!file) return;
  const { createLab } = await import(file);
  visited = false;
  lab = createLab({
    rig, pace, input, advance, pick, canPick, motion, now: clock.now,
    start: part => begin(false, part), stop: () => setState('paused'), unlock: () => sound.unlock(), settled: () => sound.settled(), get sound() { return soundOff ? 'off' : sound.state; },
    get run() { return run; }, get state() { return state; }, get view() { return view; }, get scene() { return scene; }, get focus() { return focus; },
    get opened() { return opened; }
  });
}
(async () => {
  if (params.has('lab')) await openLab();
  run = createRun({ seed: fixedSeed ?? newSeed(), level, step: startStep, firstVisit: !visited });
  view = await createView(ui.world, rig, { quality, pace });
  view.cue(e => { if (e.type === 'flash') sound.event(e, ear); });
  view.onLost(contextLost);
  requestAnimationFrame(frame);                          // the pace learns the screen's rate while the place loads
  await view.load(level, progress);
  if (lost) return;
  view.show(level, run);
  titleShot();
  ui.loading.hidden = true;
  ui.play.hidden = false;
  setState('ready');
  syncSoundScene();
  lab?.ready?.();
})().catch(error => { if (!lost) { loadingError(error); lab?.failed?.('The 3D picture could not start.'); } });
