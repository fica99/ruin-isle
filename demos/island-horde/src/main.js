import { createInput } from './input.js';
import { createSound } from './sound.js';
import { createView } from './view.js';
import { DT, createRun, step, choose } from './sim.js';
import { makeEnemy } from './enemies.js';
import { TUNING } from './tuning.js';
import { CARDS } from './upgrades.js';

const $ = id => document.getElementById(id);
const ui = {
  world: $('world'), hearts: $('hearts'), wave: $('wave'), count: $('wave-count'),
  taken: $('cards-taken'), pause: $('pause'), sound: $('sound'), dash: $('dash'), lesson: $('lesson'),
  ready: $('ready'), hud: $('hud'), choosing: $('choosing'), paused: $('paused'), result: $('result'),
  curtain: $('curtain'), choices: $('choices'), resultCards: $('result-cards'),
  play: $('play'), again: $('again'), resume: $('resume'), restart: $('restart'),
  hurt: $('hurt'), edge: $('edge'), hint: $('ready-hint'), live: $('live')
};
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const art = id => `<svg class="card-art" viewBox="0 0 160 110" aria-hidden="true"><use href="#art-${id}"/></svg>`;
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const input = createInput({ surface: ui.world, stick: $('stick'), dashButton: ui.dash });
const sound = createSound();
const params = new URLSearchParams(location.search);
const waveParam = Number(params.get('wave'));
const startWave = Number.isInteger(waveParam) && waveParam >= 1 && waveParam <= 6 ? waveParam : 1;
const seedParam = params.get('seed');
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
const fixedSeed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : null;
const fixture = params.get('fixture') === '120';
const bestKey = 'island-horde.best';
const cardInfo = new Map(CARDS.map(card => [card.id,card]));
const reason = {
  blob: 'A blob bumped into you.',
  boar: 'A boar ran you over.',
  spitter: 'A spitter’s ball burst on you.',
  'boss-touch': 'King Blob ran into you.',
  'boss-slam': 'King Blob landed on you.',
  'boss-charge': 'King Blob charged into you.'
};

const best = { wave: 0, seconds: null };
function mergeBest(saved) {
  if (!saved || !Number.isInteger(saved.wave) || saved.wave < 0 || saved.wave > 6) return;
  best.wave = Math.max(best.wave,saved.wave);
  if (Number.isFinite(saved.seconds) && saved.seconds > 0) {
    best.seconds = Math.min(best.seconds ?? Infinity,saved.seconds);
  }
}
function readBest(value) {
  try { mergeBest(JSON.parse(value ?? localStorage.getItem(bestKey))); } catch {}
}
readBest();

const view = createView(ui.world);
let run = createRun({ seed: fixedSeed ?? newSeed(), wave: startWave });
let state = 'ready', focus = -1, cardButtons = [];
let openedAt = 0, started = false, trackIntro = false, taughtDash = false, walked = 0;
let previous = 0, accumulator = 0, freeze = 0, endTime = 0, hurt = 0;
let waveTotal = 0, lastWave = 0, lastHp = -1, lastMax = -1, lastRemaining = -1, lastRatio = -1, device = '';
let cardFlight = null, flightDone = 0, hintKey = '';
const HEART_PATH = '#i-heart';

function announce(message) { ui.live.textContent = message; }
function timeLabel(seconds) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole/60)}:${String(whole % 60).padStart(2,'0')}`;
}
function bestLabel() {
  return best.seconds !== null ? `Best time ${timeLabel(best.seconds)}` :
    best.wave === 6 ? 'Best run reached King Blob' : best.wave ? `Best run reached wave ${best.wave}` : '';
}
function showBest() {
  $('ready-best').textContent = bestLabel();
  $('ready-best').hidden = !best.wave;
  $('result-best').textContent = bestLabel();
  $('result-best').hidden = !best.wave;
}
function saveBest(won) {
  if (fixture || waveParam > 1) return;
  readBest();
  mergeBest({ wave: run.wave, seconds: won ? run.stats.seconds : null });
  try { localStorage.setItem(bestKey,JSON.stringify(best)); } catch {}
  showBest();
}
window.addEventListener('storage',e => {
  if (e.key === bestKey) { readBest(e.newValue); showBest(); }
});
function setState(next) {
  state = next;
  document.body.dataset.state = next;
  const choosing = next === 'choosing', paused = next === 'paused', result = next === 'won' || next === 'dead';
  const modal = choosing || paused || result;
  if (modal) input.blockNavigation();
  ui.ready.hidden = next !== 'ready';
  ui.choosing.hidden = !choosing;
  ui.paused.hidden = !paused;
  ui.result.hidden = !result;
  ui.curtain.hidden = !modal;
  ui.hud.hidden = next === 'ready' || result;
  ui.hud.inert = next !== 'playing';
  if (paused) ui.paused.append(ui.sound);
  else if (ui.sound.parentElement === ui.paused) ui.hud.after(ui.sound);
  ui.sound.hidden = choosing || result;
  ui.dash.hidden = next !== 'playing' || device !== 'touch';
  ui.lesson.hidden = true;
  hintKey = '';
  openedAt = performance.now();
  if (!choosing) focus = -1;
  if (paused) ui.resume.focus({ preventScroll: true });
  if (result) ui.again.focus({ preventScroll: true });
  if (next === 'playing') $('game').focus({ preventScroll: true });
}

const pips = (rank, highlight = false) => `<span class="pips" aria-hidden="true">${[1,2,3].map(n =>
  `<i class="${n === rank && highlight ? 'new' : n <= rank ? 'past' : ''}"></i>`).join('')}</span>`;
function fillTokens(target) {
  target.innerHTML = CARDS.filter(({ id }) => run.cards[id]).map(({ id, name }) =>
    `<span class="token" data-art="${id}" role="img" aria-label="${name}, level ${run.cards[id]}" title="${name}, level ${run.cards[id]}">${art(id)}${pips(run.cards[id])}</span>`).join('');
}
function setHearts() {
  const { hearts, maxHearts } = run.hero;
  if (lastHp === hearts && lastMax === maxHearts) return;
  const html = [];
  for (let i = 0; i < maxHearts; i++) {
    const empty = i >= hearts;
    const fragments = empty && i < lastHp ?
      '<g class="shards"><path d="M15 8C10 2 3 6 3 12c0 7 6 11 11 15l-1-8 4-5Z"/><path d="M18 8c5-5 11-2 11 4 0 7-6 12-13 16l-.5-8 4-5Z"/></g>' : '';
    html.push(`<svg viewBox="0 0 32 32" aria-hidden="true" class="${empty ? 'empty' : ''}"><use href="${HEART_PATH}"/>${fragments}</svg>`);
  }
  ui.hearts.innerHTML = html.join('');
  ui.hearts.setAttribute('aria-label',`${hearts} of ${maxHearts} hearts`);
  lastHp = hearts;
  lastMax = maxHearts;
}
function updateHud() {
  setHearts();
  const boss = run.wave === 6;
  if (lastWave !== run.wave) {
    lastWave = run.wave;
    waveTotal = Math.max(1,run.remaining);
    lastRemaining = lastRatio = -1;
    ui.wave.textContent = boss ? 'King Blob' : `Wave ${run.wave}`;
    ui.wave.parentElement.classList.toggle('boss',boss);
    ui.count.setAttribute('aria-label',boss ? 'King Blob health' : 'Enemies remaining');
    ui.count.setAttribute('aria-valuemax',boss ? run.tuning.enemies.boss.hp : waveTotal);
    if (!boss) announce(`Wave ${run.wave}`);
  }
  const enemy = boss ? run.enemies.find(e => e.type === 'boss') : null;
  const bossHp = enemy?.hp ?? (run.status === 'won' ? 0 : run.tuning.enemies.boss.hp);
  const value = boss ? Math.ceil(bossHp) : run.remaining;
  const ratio = boss ? value/run.tuning.enemies.boss.hp : value/waveTotal;
  if (lastRatio !== ratio) {
    ui.count.firstElementChild.style.transform = `scaleX(${ratio})`;
    lastRatio = ratio;
  }
  if (lastRemaining !== value) {
    ui.count.setAttribute('aria-valuenow',value);
    lastRemaining = value;
  }
}
function hintFor(phase) {
  const all = phase === 'ready', dashOnly = phase === 'dash';
  if (device === 'touch') {
    if (dashOnly) return `${icon('hands')} Tap Dash`;
    return `${icon('stick')} Drag to move${all ? '<span class="gap">/</span>Tap Dash' : ''}`;
  }
  if (device === 'pad') {
    if (dashOnly) return '<kbd>A</kbd><span>or</span><kbd>RB</kbd> Dash';
    return `${icon('stick')} Move${all ? '<span class="gap">/</span><kbd>A</kbd> Dash' : ''}`;
  }
  if (dashOnly) return '<kbd>Space</kbd> Dash';
  return `<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move${all ? '<span class="gap">/</span><kbd>Space</kbd> Dash' : ''}`;
}
function prompts() {
  if (device !== input.device) {
    device = input.device;
    document.body.dataset.device = device;
    ui.dash.hidden = state !== 'playing' || device !== 'touch';
    ui.hint.innerHTML = hintFor('ready');
    hintKey = '';
  }
  const phase = !trackIntro || taughtDash || run.wave !== 1 || state !== 'playing' ? '' : walked < 3 ? 'move' : 'dash';
  if (hintKey !== phase) {
    ui.lesson.hidden = !phase;
    if (phase) ui.lesson.innerHTML = hintFor(phase);
    hintKey = phase;
  }
}
function setSound() {
  ui.sound.setAttribute('aria-pressed',String(!sound.muted));
  ui.sound.querySelector('use').setAttribute('href',sound.muted ? '#i-mute' : '#i-sound');
}

function openCards() {
  ui.choices.innerHTML = run.choices.map(({ id, rank }, i) => {
    const card = cardInfo.get(id);
    return `<button class="card" type="button" data-index="${i}" style="--i:${i}" tabindex="-1">
      <span class="card-icon" data-art="${id}">${art(id)}</span>
      <strong class="card-name">${card.name}</strong>
      <span class="card-copy">${card.lines[rank-1]}</span>
      <span class="card-level">${pips(rank,true)}<span ${rank === 1 ? 'class="sr-only"' : ''}>Level ${rank}</span></span>
    </button>`;
  }).join('');
  cardButtons = [...ui.choices.children];
  setState('choosing');
  selectCard(0,false,true);
  announce('Wave clear. Pick one upgrade.');
}
function selectCard(index, tick = true, setFocus = true) {
  if (state !== 'choosing' || !cardButtons[index]) return;
  if (focus !== index) {
    if (focus >= 0) {
      cardButtons[focus].tabIndex = -1;
      cardButtons[focus].dataset.focus = 'false';
    }
    focus = index;
    cardButtons[index].tabIndex = 0;
    cardButtons[index].dataset.focus = 'true';
    if (tick) sound.event({type:'hover'});
  }
  if (setFocus && document.activeElement !== cardButtons[index]) cardButtons[index].focus({preventScroll:true});
}
function removeFlight() {
  cardFlight?.remove();
  cardFlight = null;
  flightDone = 0;
}
function pick(index) {
  if (state !== 'choosing' || performance.now()-openedAt < 250 || !run.choices[index]) return;
  if (!motion.matches) {
    const card = cardButtons[index], rect = card.getBoundingClientRect();
    removeFlight();
    cardFlight = card.cloneNode(true);
    cardFlight.tabIndex = -1;
    cardFlight.inert = true;
    cardFlight.setAttribute('aria-hidden','true');
    cardFlight.classList.add('card-flight');
    cardFlight.dataset.focus = 'false';
    Object.assign(cardFlight.style,{left:`${rect.left}px`,top:`${rect.top}px`,width:`${rect.width}px`,height:`${rect.height}px`,animation:'none'});
    $('game').append(cardFlight);
    const x = view.heroScreen.x - rect.left - rect.width/2;
    const y = view.heroScreen.y - rect.top - rect.height/2;
    cardFlight.animate([{transform:'scale(1)',opacity:1},
      {transform:`translate(${x}px,${y}px) rotate(-12deg) scale(.08)`,opacity:.20}],
    {duration:260,easing:'cubic-bezier(.42,0,.72,.69)',fill:'forwards'});
    flightDone = performance.now()+260;
  }
  input.suppressDash();
  const events = choose(run,index);
  fillTokens(ui.taken);
  accumulator = 0;
  setState('playing');
  eventsFor(events);
  updateHud();
}

function makeFixture(seed) {
  const kinds = ['blob','boar','spitter'];
  const tuning = {
    ...TUNING, attackRange: 0, attackDamage: 0, specialRange: -1,
    spitterNear: 0, spitterFar: 0, hitImmunity: Infinity,
    waves: TUNING.waves.map(wave => ({...wave,blobSpeed:.12})),
    enemies: Object.fromEntries(Object.entries(TUNING.enemies).map(([id, enemy]) =>
      [id,id === 'blob' ? enemy : {...enemy,speed:.12}]))
  };
  const next = createRun({seed,tuning,wave:1});
  next.queue.length = 0;
  next.hero.immune = Infinity;
  for (let i = 0; i < 120; i++) {
    const a = i * 2.3999632, r = 2.2 + Math.sqrt(i/120)*12.2;
    const enemy = makeEnemy(next,{id: next.nextId++, type: i === 101 ? 'boss' : kinds[i%3], x: Math.cos(a)*r, z: Math.sin(a)*r});
    enemy.age = 1 + i*.17;
    enemy.lobCooldown = Infinity;
    next.enemies.push(enemy);
  }
  next.remaining = next.enemies.length;
  return next;
}
function start() {
  const first = !started;
  const seed = first ? run.seed : newSeed();
  run = fixture ? makeFixture(seed) : createRun({ seed, wave: startWave });
  trackIntro = first && startWave === 1 && !fixture;
  taughtDash = false;
  walked = 0;
  started = true;
  freeze = endTime = hurt = accumulator = 0;
  lastWave = 0;
  lastMax = lastHp = -1;
  input.suppressDash();
  removeFlight();
  if (!fixture) sound.unlock();
  sound.reset();
  sound.event({type:'start'});
  view.reset(run,first && !motion.matches && !fixture);
  setState('playing');
  fillTokens(ui.taken);
  updateHud();
}
function pause() {
  if (state !== 'playing') return;
  if (run.status === 'won' || run.status === 'lost') {
    finish(run.status === 'won');
    return;
  }
  input.clear(false);
  run.dashBuffered = 0;
  setState('paused');
  announce('Paused.');
}
function resume() {
  input.suppressDash();
  setState('playing');
  announce('Resumed.');
}
function finish(won) {
  saveBest(won);
  $('result-heading').textContent = won ? 'Island saved' : run.wave === 6 ? 'So close.' : `Down on wave ${run.wave}`;
  $('result-line').textContent = won ? `Time ${timeLabel(run.stats.seconds)}` : reason[run.lastHit] || '';
  fillTokens(ui.resultCards);
  input.suppressDash();
  setState(won ? 'won' : 'dead');
  announce(`${$('result-heading').textContent} ${$('result-line').textContent}`);
}

function eventsFor(events) {
  for (const e of events) {
    if (e.type !== 'chosen' || !flightDone) view.event(e,run,motion.matches);
    sound.event(e);
    switch (e.type) {
      case 'hurt':
        hurt = .25;
        if (!motion.matches) freeze = .09;
        break;
      case 'dash': taughtDash = true; break;
      case 'choice': openCards(); break;
      case 'bossSpawn':
        announce('King Blob has arrived.');
        ui.wave.parentElement.classList.remove('arrive');
        requestAnimationFrame(() => ui.wave.parentElement.classList.add('arrive'));
        break;
      case 'won':
      case 'lost':
        endTime = motion.matches ? .0001 : e.type === 'won' ? .5 : .6;
        break;
    }
  }
}

ui.choices.addEventListener('pointerover',e => {
  if (e.pointerType === 'touch') return;
  const card = e.target.closest('.card');
  if (card) selectCard(Number(card.dataset.index));
});
ui.choices.addEventListener('focusin',e => {
  const card = e.target.closest('.card');
  if (card) selectCard(Number(card.dataset.index),true,false);
});
ui.choices.addEventListener('click',e => {
  const card = e.target.closest('.card');
  if (card) pick(Number(card.dataset.index));
});
ui.play.addEventListener('click',start);
ui.again.addEventListener('click',() => { if (performance.now()-openedAt >= 400) start(); });
ui.pause.addEventListener('click',pause);
ui.resume.addEventListener('click',resume);
ui.restart.addEventListener('click',start);
ui.sound.addEventListener('pointerdown',e => e.preventDefault());
ui.sound.addEventListener('click',() => {
  if (state === 'paused') ui.sound.focus({preventScroll:true});
  sound.unlock();
  sound.toggle();
  setSound();
});
for (const overlay of [ui.paused,ui.result,ui.choosing]) {
  overlay.addEventListener('click',e => {
    if (e.target.closest('button')) return;
    if (overlay === ui.choosing) selectCard(focus);
    else (overlay === ui.paused ? ui.resume : ui.again).focus({preventScroll:true});
  });
}
window.addEventListener('pointerdown',e => { if (e.pointerType === 'mouse') sound.unlock(); },true);
for (const gesture of ['pointerup','touchend','keydown']) {
  window.addEventListener(gesture,sound.unlock,{capture:true,passive:true});
}
window.addEventListener('blur',pause);
ui.world.addEventListener('inputdisconnect',pause);
document.addEventListener('visibilitychange',() => {
  previous = 0;
  if (document.hidden) pause();
});

function menuButtons() {
  if (state === 'paused') return [ui.resume,ui.restart,ui.sound];
  if (state === 'dead' || state === 'won') return [ui.again];
  return null;
}
window.addEventListener('keydown',e => {
  if (e.code !== 'Tab') return;
  if (state === 'choosing') {
    e.preventDefault();
    selectCard((focus + (e.shiftKey ? -1 : 1) + cardButtons.length) % cardButtons.length);
    return;
  }
  const buttons = menuButtons();
  if (!buttons) return;
  e.preventDefault();
  const at = buttons.indexOf(document.activeElement);
  if (at < 0) {
    buttons[e.shiftKey ? buttons.length - 1 : 0].focus({preventScroll:true});
    return;
  }
  const next = (at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
  buttons[next]?.focus({preventScroll:true});
});
input.onMenu((action,e,startPressed) => {
  if (action === 'pause') {
    if (state === 'paused') resume();
    else if (state === 'playing') pause();
    return;
  }
  // A pressed with Start must not activate a button in the newly opened menu.
  if (startPressed && (state === 'playing' || state === 'paused')) return;
  if (action === 'confirm' && e?.target === ui.sound && ['ready','playing','paused'].includes(state)) {
    input.suppressDash();
    ui.sound.click();
    return;
  }
  if (state === 'ready') {
    if (action === 'confirm') start();
  } else if (state === 'playing') {
    if (action !== 'confirm' || !e) return;
    if (e.target === ui.pause) ui.pause.click();
    else if (e.code === 'Enter' && e.target === ui.dash) ui.dash.click();
  } else if (state === 'choosing') {
    if (performance.now()-openedAt < 250) return;
    if (action === 'confirm') pick(focus);
    else if (action === 'one' || action === 'two' || action === 'three') pick(action === 'one' ? 0 : action === 'two' ? 1 : 2);
    else if (action === 'left' || action === 'up') selectCard((focus+cardButtons.length-1)%cardButtons.length);
    else if (action === 'right' || action === 'down') selectCard((focus+1)%cardButtons.length);
  } else if (state === 'paused') {
    const active = document.activeElement;
    if (action === 'confirm') {
      if (active === ui.restart) start();
      else resume();
    } else if (['left','right','up','down'].includes(action)) {
      (active === ui.resume ? ui.restart : ui.resume).focus({preventScroll:true});
    }
  } else if (action === 'confirm' && performance.now()-openedAt >= 400) start();
});

Object.defineProperty(window,'__game',{
  get() {
    const {status,seed,tick,wave,remaining,hero,enemies,marks,threat,trails,choices,cards,stats,bossTurn,lastHit} = run;
    return structuredClone({
      state,status,seed,tick,wave,remaining,hearts:hero.hearts,maxHearts:hero.maxHearts,hero,
      enemies:enemies.map(({id,type,x,z,state,hp,radius,stateTime,stateDuration,fx,fz}) =>
        ({id,type,x,z,state,hp,radius,stateTime,stateDuration,fx,fz})),
      marks,threat,trails,choices,cards,best,stats,bossTurn,lastHit,device:input.device,focus,
      frame:view.frame,view:{ground:view.ground}
    });
  }
});

function updateEdge() {
  const edge = view.edge;
  const on = edge.visible && state === 'playing';
  ui.edge.hidden = !on;
  if (!on) return;
  const halfX = innerWidth/2, halfY = innerHeight/2;
  const x = edge.x*halfX, y = edge.y*halfY;
  const scale = Math.min((halfX-27)/Math.max(1,Math.abs(x)), (halfY-74)/Math.max(1,Math.abs(y)));
  ui.edge.style.transform = `translate(${halfX+x*scale-19}px,${halfY+y*scale-19}px) rotate(${Math.atan2(y,x)}rad)`;
}
function frame(now) {
  const elapsed = previous ? now-previous : 0;
  const real = Math.min(.10,elapsed/1000);
  previous = now;
  input.poll();
  prompts();
  const playing = state === 'playing';
  let visual = real;
  if (playing) {
    if (freeze > 0 && !motion.matches) {
      freeze = Math.max(0,freeze-real);
      visual = 0;
    } else if (endTime > 0) {
      endTime -= real;
      visual *= .33;
      if (endTime <= 0) finish(run.status === 'won');
    } else {
      freeze = 0;
      accumulator = Math.min(accumulator+real,DT*5);
      while (accumulator >= DT && state === 'playing' && !freeze && !endTime) {
        accumulator -= DT;
        const events = step(run,input.read());
        if (trackIntro && walked < 3) walked += Math.hypot(run.hero.x-run.hero.px,run.hero.z-run.hero.pz);
        eventsFor(events);
      }
    }
    updateHud();
    if (device === 'touch') ui.dash.style.setProperty('--cool',1-run.hero.dashCooldown/run.tuning.dashCooldown);
  }
  if (state === 'choosing' || state === 'paused') visual = 0;
  if (hurt > 0) {
    hurt = Math.max(0,hurt-real);
    ui.hurt.style.opacity = (hurt/.25)**1.4 * (motion.matches ? .34 : .79);
  }
  if (flightDone && now >= flightDone) {
    removeFlight();
    view.event({type:'chosen'},run,motion.matches);
  }
  view.render(run,Math.min(1,accumulator/DT),visual,real,state,device,motion.matches);
  if (playing) view.measure(elapsed);
  updateEdge();
  requestAnimationFrame(frame);
}

window.addEventListener('resize',() => {
  view.resize();
  view.render(run,Math.min(1,accumulator/DT),0,0,state,device,motion.matches);
});
motion.addEventListener('change',() => { if (motion.matches) removeFlight(); });
showBest();
setSound();
view.reset(run,false);
ui.play.focus({preventScroll:true});
if (fixture) start();
requestAnimationFrame(frame);
