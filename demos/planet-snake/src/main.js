import { arc, bearing, createGame, step, trailPose } from './sim.js';
import { createInput, modified, steeringKey } from './input.js';
import { createSound } from './sound.js';
import { createView } from './view.js';

const $ = selector => document.querySelector(selector);
const canvas = $('#world');
const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
if (context) boot(createView(canvas));
else $('#no-webgl').hidden = false;

function boot(view) {
  const root = $('#game'), ready = $('#ready'), play = $('#play'), hud = $('#hud');
  const result = $('#result'), again = $('#again'), score = $('#score'), say = $('#say');
  const mute = $('#sound'), controls = $('#controls');
  const input = createInput(canvas), sound = createSound();
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const seedParam = new URLSearchParams(location.search).get('seed');
  const fixedSeed = seedParam === null || seedParam.trim() === '' ? NaN : Number(seedParam);
  const nextSeed = run => Number.isFinite(fixedSeed) ? fixedSeed + run - 1 :
    Math.floor(Math.random() * 0x100000000);
  const plural = new Intl.PluralRules('ru');
  const recordKey = 'planet-snake-best';
  let best = 0;
  try { best = Number(localStorage.getItem(recordKey)) || 0; } catch {}
  let state = 'ready', run = 0, runBest = best, seed = nextSeed(1), game = createGame({ seed });
  let last, scorePop, accumulator = 0, elapsed = 0, deadAt = 0, bearingLast = 0, canClick = false;
  const shot = { mode: 'ready', hero: 1, turn: 0 };

  function start() {
    if (state === 'playing' || (state === 'dead' && performance.now() - deadAt < 350)) return;
    const first = state === 'ready';
    run++;
    if (!first) seed = nextSeed(run);
    game = createGame({ seed });
    if (!first) view.reset(game);
    Object.assign(shot, { mode: 'playing', hero: first && !calm.matches ? 1 : 0, turn: 0 });
    state = root.dataset.state = 'playing';
    last = undefined;
    accumulator = elapsed = bearingLast = 0;
    measureTarget();
    runBest = best;
    ready.hidden = result.hidden = true;
    hud.hidden = false;
    controls.classList.toggle('faded', !first);
    score.textContent = '0';
    scorePop?.cancel();
    canvas.focus({ preventScroll: true });
    sound.unlock();
    sound.start();
    say.textContent = `Забег ${run} начался.`;
  }

  function pickup() {
    if (game.count > best) {
      best = game.count;
      try { localStorage.setItem(recordKey, best); } catch {}
    }
    score.textContent = game.count;
    if (!calm.matches) {
      scorePop?.cancel();
      scorePop = score.animate([{ transform: 'scale(1.22)' }, { transform: 'scale(1)' }],
        { duration: 330, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    }
    controls.classList.add('faded');
    sound.pickup(game.count);
  }

  function die() {
    state = root.dataset.state = shot.mode = 'dead';
    deadAt = performance.now();
    canClick = false;
    hud.hidden = true;
    controls.classList.add('faded');
    const word = { one: 'друг', few: 'друга', many: 'друзей', other: 'друзей' }[plural.select(game.count)];
    const total = `${game.count} ${word}`;
    const record = best > runBest ? 'Новый рекорд!' : `Рекорд: ${best}`;
    $('#total').textContent = total;
    $('#record').textContent = record;
    $('#run').textContent = `Забег ${run}`;
    result.hidden = false;
    again.focus({ preventScroll: true });
    say.textContent = `Ой, хвост! ${total}. ${record}`;
    sound.death();
  }

  for (const button of [play, again]) {
    button.addEventListener('pointerdown', e => {
      canClick = e.button === 0 && (state === 'ready' || performance.now() - deadAt >= 350);
    });
    button.addEventListener('click', e => { if (!modified(e) && (e.detail === 0 || canClick)) start(); });
  }
  window.addEventListener('keydown', e => {
    if (modified(e)) return;
    const confirm = e.code === 'Enter' || e.code === 'Space';
    if (confirm && e.target === mute) {
      if (e.repeat) e.preventDefault();
      return;
    }
    if (state === 'playing' || (!confirm && !steeringKey(e.code))) return;
    e.preventDefault();
    if (!e.repeat) start();
  });
  canvas.addEventListener('pointerdown', e => { if (e.button === 0) start(); });
  mute.addEventListener('click', () => {
    sound.toggle();
    mute.setAttribute('aria-pressed', String(!sound.muted));
    canvas.focus({ preventScroll: true });
  });
  window.addEventListener('blur', input.clear);
  document.addEventListener('visibilitychange', () => {
    input.clear();
    last = undefined;
    accumulator = 0;
  });

  const measureTarget = () => {
    if (game.friend) bearingLast = bearing(game, game.friend.p, bearingLast);
  };
  Object.defineProperty(window, '__game', { get() {
    const vector = v => Object.freeze([...v]);
    const tail = Array.from({ length: game.count }, (_, i) => vector(trailPose(game, (i + 1) * game.tuning.spacing).p));
    const { speedBase, speedPerFriend, speedMax } = game.tuning;
    return Object.freeze({
      state, score: game.count, best, run, seed, tick: game.tick,
      pose: Object.freeze({ p: vector(game.p), h: vector(game.h) }),
      followers: game.count, tail: Object.freeze(tail),
      friend: game.friend ? vector(game.friend.p) : null,
      targetBearing: game.friend ? bearingLast : null,
      targetDistance: game.friend ? arc(game, game.p, game.friend.p) : null,
      speed: Math.min(speedMax, speedBase + speedPerFriend * game.count),
      turn: input.turn,
      death: game.dead ? Object.freeze({ cause: 'tail', follower: game.dead.follower }) : null
    });
  } });

  function frame(now) {
    const dt = last === undefined ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    const tick = game.tuning.dt;
    if (state === 'playing') {
      elapsed += dt;
      const transition = !calm.matches && elapsed < 0.6 && run === 1;
      shot.hero = transition ? 1 - elapsed / 0.6 : 0;
      if (run === 1 && elapsed >= 6) controls.classList.add('faded');
      if (shot.hero <= 0.12) {
        accumulator += dt;
        let steps = 0;
        while (accumulator >= tick && steps < 5 && state === 'playing') {
          accumulator -= tick;
          steps++;
          for (const event of step(game, input.turn)) {
            view.onEvent(event, game);
            if (event.type === 'pickup') pickup();
            else die();
          }
          measureTarget();
        }
        if (steps === 5 && accumulator >= tick) accumulator %= tick;
      }
    }
    shot.turn = input.turn;
    view.render(game, state === 'playing' ? accumulator / tick : 1, dt, shot);
    requestAnimationFrame(frame);
  }

  root.hidden = false;
  measureTarget();
  view.reset(game);
  view.resize();
  new ResizeObserver(view.resize).observe(root);
  requestAnimationFrame(frame);
}
