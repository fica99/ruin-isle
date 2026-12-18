import { describe } from './look.js';
import { plan } from './orders.js';
import { createRecorder } from './record.js';

const FRAME = 1000 / 60;
const LIMIT = 3600;
const EVENT_LIMIT = 500;
const MENU_GUARD = 350;
const buttons = 'button, [role="button"], input[type="button"], input[type="submit"]';
const clean = text => text?.replace(/\s+/g, ' ').trim() ?? '';
const textOf = el => clean(el?.innerText || el?.textContent);
const visible = el => !!el?.getClientRects().length && !el.closest('[inert], [aria-hidden="true"]') && getComputedStyle(el).visibility === 'visible';
const seen = selector => [...document.querySelectorAll(selector)].filter(visible);

function nameOf(el) {
  const labels = el.getAttribute('aria-labelledby')?.split(/\s+/).map(id => textOf(document.getElementById(id))).join(' ');
  return clean(labels || el.getAttribute('aria-label') || textOf(el) || el.value || el.title);
}

function screenOf(game) {
  const boss = document.getElementById('boss'), fill = boss?.querySelector('#boss-fill');
  const part = fill && Number(fill.style.transform.match(/^scaleX\(([^)]+)\)$/)?.[1]);
  return {
    scene: game.scene?.kind,
    headings: seen('h1, h2, h3, h4, h5, h6, [role="heading"]').map(nameOf),
    hints: seen('.hint, #label, [role="status"], [role="alert"]').map(textOf).map(s => s.replace(/\bWASD\b/g, 'W A S D')),
    buttons: seen(buttons).map(el => `${el === document.activeElement ? '[focused] ' : ''}${nameOf(el)}`),
    boss: visible(boss) ? `${textOf(boss)} bar${Number.isFinite(part) ? ' ' + Math.round(part * 100) + '%' : ''}${boss.classList.contains('open') ? ' (open to attack)' : ''}` : ''
  };
}

function at(value, path) {
  if (!path) return value;
  if (!/^[\w]+(?:\.[\w]+)*$/.test(path)) throw new Error(`Bad state path "${path}". Try hero.x or enemies.0.hp.`);
  for (const key of path.split('.')) value = value != null && Object.hasOwn(value, key) ? value[key] : undefined;
  return value;
}

function condition(text) {
  if (!text) return () => false;
  const parts = /^([\w.]+)\s*(<=|>=|!=|==|=|<|>)\s*(\S.*)$/.exec(text.trim());
  if (!parts) throw new Error(`Bad stop condition "${text}". Try step=fight or hero.hearts<3.`);
  const [, path, op, value] = parts;
  let expected = value;
  try { expected = JSON.parse(value); } catch { /* Unquoted names are strings. */ }
  return snapshot => {
    const actual = at(snapshot, path);
    if (actual === undefined) return false;
    if (op === '=' || op === '==') return actual === expected;
    if (op === '!=') return actual !== expected;
    if (typeof actual !== 'number' || typeof expected !== 'number') return false;
    if (op === '<') return actual < expected;
    if (op === '>') return actual > expected;
    return op === '<=' ? actual <= expected : actual >= expected;
  };
}

export function createLab(game) {
  let held = true, driving = null, eventId = 0;
  let recorder, recordingRun;
  const log = [];
  function recordingFor(run) {
    if (!recorder || recordingRun !== run) recorder = createRecorder(run, { rolling: true, engine: window.navigator?.userAgent ?? 'node' });
    else recorder.sync();
    recordingRun = run;
    return recorder;
  }
  if (game.run) recordingFor(game.run);
  function record(run, events, add) {
    // The first hook may arrive after a step in a new run, before order() was called.
    if (recorder) {
      if (recordingRun === run) recorder.sync();
      add(recorder);
    } else recordingFor(run);
    recordingRun = run;
    for (const event of events) log.push({ ...event, tick: run.tick, seq: ++eventId });
    if (log.length > EVENT_LIMIT) log.splice(0, log.length - EVENT_LIMIT);
  }
  const snapshot = () => ({
    ...game.run, state: game.state, step: game.run?.stepName, scene: game.scene?.kind ?? null,
    camera: {
      yaw: game.rig.yaw, pitch: game.rig.pitch,
      x: game.rig.camera.position.x, y: game.rig.camera.position.y, z: game.rig.camera.position.z
    }, focus: game.focus, device: game.input.device, clock: game.now()
  });
  function reason() {
    if (game.state !== 'playing') return game.state;
    if (game.run.status !== 'play') return game.run.status;
    return null;
  }
  function count(ticks) {
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > LIMIT) throw new Error('Use 0 to 3600 frames.');
  }
  function advance(ticks, { stop = false, draw = true, waiting = null } = {}) {
    count(ticks);
    if (!held) throw new Error('Pause live play before stepping.');
    if (game.state === 'loading') throw new Error('The game is still loading.');
    recordingFor(game.run);
    let frames = 0;
    const interrupted = () => stop && reason() && reason() !== waiting;
    for (; frames < ticks && !interrupted(); frames++) game.advance(FRAME, draw || frames + 1 === ticks);
    if (frames === 0 || !draw && frames < ticks) game.advance(0);
    return { frames, reason: reason() };
  }
  async function bot(name, until, ticks = 1200) {
    count(ticks);
    if (!held || driving) throw new Error('Pause live play before running a bot.');
    const done = condition(until);
    // A misspelt name would never stop the bot: say so at once.
    if (until && at(snapshot(), until.trim().split(/\s*(?:<=|>=|!=|==|=|<|>)/)[0]) === undefined) {
      throw new Error(`Unknown state path in "${until}". Try step, state, status, hero.hearts, enemies.0.hp or story.wave.`);
    }
    const { BOTS, newMemory } = await import('./bots.js');
    if (!Object.hasOwn(BOTS, name)) throw new Error(`Unknown bot "${name}". Known bots: ${Object.keys(BOTS).join(', ')}.`);
    const run = game.run, memory = newMemory(run.seed);
    let frames = 0, stop = 'frame limit';
    try {
      for (; frames < ticks; frames++) {
        if (until && done(snapshot())) { stop = until; break; }
        if (game.run !== run || !['playing', 'choosing'].includes(game.state) || !['play', 'choosing'].includes(run.status)) {
          stop = reason() ?? 'run changed';
          break;
        }
        if (game.state === 'choosing') {
          driving = null;
          if (game.canPick()) game.pick(BOTS[name](run, memory).choose);
        }
        if (game.state === 'playing') driving = () => BOTS[name](run, memory);
        game.advance(FRAME, false);
        if (frames % 60 === 59) await new Promise(resolve => setTimeout(resolve, 0));
      }
      if (until && done(snapshot())) stop = until;
    } finally {
      driving = null;
      game.advance(0);
    }
    return { frames, reason: stop };
  }
  window.__lab = {
    advance, plan, bot,
    recording: () => recordingFor(game.run).take(),
    look: () => describe(game.run, { yaw: game.rig.yaw, state: game.state, screen: screenOf(game) }),
    state(path) {
      const value = at(snapshot(), path);
      // A misspelt path must not look like a real null.
      // Only an unknown first name is a typo; an empty slot such as enemies.0 after the last enemy is null.
      if (path && !Object.hasOwn(snapshot(), path.split('.')[0])) throw new Error(`Unknown state path "${path}". Try hero, hero.x, enemies.0.hp, story, step or state.`);
      return JSON.parse(JSON.stringify(value ?? null));
    },
    events: (n = 50, since = 0) => log.slice(Math.max(0, log.length - Math.max(0, Number(n) || 0), since - eventId + log.length)),
    eventId: () => eventId,
    menuWait() {
      // main.js ignores menu input for 350 ms after a screen opens (onMenu, pick); one press must not be lost to it.
      if (game.state === 'playing') return;
      for (let i = 0; i < 60 && game.now() - game.opened <= MENU_GUARD; i++) advance(1);
    },
    live(on) {
      held = !on;
      game.pace.restart();
      return !held;
    }
  };
  return {
    get held() { return held; },
    order(run) {
      recordingFor(run);
      return driving?.(run);
    },
    stepped: (run, order, events) => record(run, events, r => r.order(run, order, events)),
    chose: (run, index, events) => record(run, events, r => r.choose(run, index, events))
  };
}
