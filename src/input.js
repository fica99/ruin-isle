// Keyboard, mouse, gamepad and touch give a direction, fresh presses, a camera turn and menu steps.
import { clock } from './clock.js';

const menuKeys = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'confirm', Enter: 'confirm', Escape: 'pause', KeyP: 'pause', Digit1: 'one', Digit2: 'two', Digit3: 'three'
};
const strikeKeys = new Set(['KeyJ']), dashKeys = new Set(['ShiftLeft', 'ShiftRight']), turnKeys = new Set(['KeyQ', 'KeyE']);
const MOUSE = .0023, DRAG = .0052;

export function createInput({ surface, stick, strikeButton, dashButton, jumpButton, skipButton }) {
  const held = new Set(), knob = stick.firstElementChild;
  let device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  let menu = () => {}, lost = () => {};
  let holdEnabled = false, holdSource = null, holdStarted = 0, holdDone = false, enterHold = false, onHold = () => {};
  let strike = false, dash = false, jump = false, turnX = 0, turnY = 0, armed = false;       // armed: presses count for the game
  let moveId = null, baseX = 0, baseY = 0, tx = 0, tz = 0;
  let lookId = null, lookX = 0, lookY = 0, dragged = 0, press = null;
  let pad = { x: 0, z: 0, cx: 0, cy: 0 }, padIndex = null, padWas = null, padAxes = [], padDirection = '', padRepeat = 0;
  const locked = () => document.pointerLockElement === surface;
  const fresh = name => {
    if (!armed) return;
    if (name === 'strike') strike = true;
    else if (name === 'dash') dash = true;
    else jump = true;
  };

  function startHold(source) {
    if (!holdEnabled || holdSource !== null) return false;
    holdSource = source;
    holdStarted = clock.now();
    holdDone = false;
    onHold('start');
    return true;
  }

  function finishHold() {
    if (holdSource === null || holdDone) return;
    // Keep the source until release so the same press cannot finish again.
    holdDone = true;
    onHold('done');
  }

  function endHold(source = holdSource) {
    if (holdSource === null || holdSource !== source) return;
    holdSource = null;
    if (!holdDone) onHold('cancel');
  }

  function checkHold() {
    if (holdSource !== null && clock.now() - holdStarted >= 1000) finishHold();
  }

  window.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.matches?.('#pause, #skip') && ['Space', 'Enter', 'NumpadEnter'].includes(e.code)) return;
    const known = menuKeys[e.code] || strikeKeys.has(e.code) || dashKeys.has(e.code) || turnKeys.has(e.code);
    if (!known) return;
    e.preventDefault();
    device = 'keys';
    if (e.repeat || held.has(e.code)) return;
    held.add(e.code);
    if (e.code === 'Enter') {
      // A key that cannot start a hold (another one runs) is not swallowed.
      enterHold = holdEnabled && startHold('enter');
      if (enterHold) return;
    }
    if (strikeKeys.has(e.code)) fresh('strike');
    if (dashKeys.has(e.code)) fresh('dash');
    if (e.code === 'Space') fresh('jump');
    if (menuKeys[e.code]) menu(menuKeys[e.code], e);
  });
  window.addEventListener('keyup', e => {
    held.delete(e.code);
    if (e.code === 'Enter' && enterHold) {
      e.preventDefault();
      enterHold = false;
      endHold('enter');
    }
  });
  window.addEventListener('pointerdown', e => { device = e.pointerType === 'mouse' ? 'keys' : 'touch'; }, true);

  // ---- mouse: locked it turns freely and a press strikes at once; unlocked a drag turns and only a still click strikes
  surface.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse') return;
    if (locked()) { if (e.button === 0) fresh('strike'); return; }
    press = { id: e.pointerId, button: e.button, x: e.clientX, y: e.clientY, far: false };
    surface.setPointerCapture(e.pointerId);
  });
  surface.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    if (locked()) { turnX += e.movementX * MOUSE; turnY += e.movementY * MOUSE; return; }
    if (!press || press.id !== e.pointerId) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!press.far && Math.hypot(dx, dy) < 6) return;
    press.far = true;
    turnX += dx * DRAG; turnY += dy * DRAG;
    press.x = e.clientX; press.y = e.clientY;
  });
  for (const name of ['pointerup', 'pointercancel']) surface.addEventListener(name, e => {
    if (!press || press.id !== e.pointerId) return;
    if (name === 'pointerup' && !press.far && press.button === 0) fresh('strike');
    press = null;
  });
  surface.addEventListener('contextmenu', e => e.preventDefault());

  // ---- touch: a stick where the left thumb lands, the rest of the picture turns the camera
  const radius = 46;
  function moveStick(x, y) {
    let dx = x - baseX, dy = y - baseY;
    const length = Math.hypot(dx, dy);
    if (length > radius) {
      dx *= radius / length; dy *= radius / length;
      baseX = x - dx; baseY = y - dy;
    }
    tx = dx / radius; tz = dy / radius;
    stick.style.transform = `translate(${baseX}px, ${baseY}px)`;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  surface.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !armed) return;
    if (moveId === null && e.clientX < innerWidth * .45) {
      moveId = e.pointerId;
      baseX = e.clientX; baseY = e.clientY;
      moveStick(baseX, baseY);
      stick.hidden = false;
    } else if (lookId === null) { lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY; } else return;
    surface.setPointerCapture(e.pointerId);
  });
  surface.addEventListener('pointermove', e => {
    if (e.pointerId === moveId) moveStick(e.clientX, e.clientY);
    else if (e.pointerId === lookId) {
      turnX += (e.clientX - lookX) * DRAG * 1.15; turnY += (e.clientY - lookY) * DRAG * .9;
      lookX = e.clientX; lookY = e.clientY;
    }
  });
  const dropMove = () => { moveId = null; tx = tz = 0; stick.hidden = true; };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) surface.addEventListener(name, e => {
    if (e.pointerId === moveId) dropMove();
    if (e.pointerId === lookId) lookId = null;
  });
  for (const [button, name] of [[strikeButton, 'strike'], [dashButton, 'dash'], [jumpButton, 'jump']]) {
    button.addEventListener('pointerdown', e => { e.preventDefault(); if (e.button === 0) { fresh(name); button.dataset.down = ''; } });
    for (const end of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(end, () => delete button.dataset.down);
    button.addEventListener('click', e => { if (e.detail === 0) fresh(name); });     // keyboard and switch control
  }

  skipButton?.addEventListener('pointerdown', e => {
    if (!holdEnabled || e.button !== 0) return;
    e.preventDefault();
    startHold(e.pointerId);
  });
  for (const end of ['pointerup', 'pointercancel', 'pointerleave']) skipButton?.addEventListener(end, e => endHold(e.pointerId));
  skipButton?.addEventListener('click', e => {
    if (e.detail === 0 && startHold('click')) { finishHold(); endHold('click'); }
  });

  function clear() {
    held.clear();
    strike = dash = jump = false;
    turnX = turnY = 0;
    press = null;
    lookId = null;
    dropMove();
    pad = { x: 0, z: 0, cx: 0, cy: 0 };
    endHold();
  }
  const padLost = e => { if (e.gamepad.index === padIndex) { padIndex = padWas = null; clear(); lost(); } };
  window.addEventListener('gamepaddisconnected', padLost);
  window.addEventListener('blur', clear);

  function poll(dt) {
    if (held.has('KeyQ')) turnX -= dt * 2.3;
    if (held.has('KeyE')) turnX += dt * 2.3;
    // A held key or finger finishes even without focus; the pad is read first below, so its release counts.
    if (document.hidden || !document.hasFocus()) { checkHold(); return; }
    const pads = [...navigator.getGamepads?.() ?? []].filter(p => p?.connected);
    const busy = p => p.buttons.some(b => b.pressed) || p.axes.slice(0, 4).some(a => Math.abs(a) > .3);
    const now = pads.find(busy) ?? pads.find(p => p.index === padIndex) ?? pads[0];
    if (!now) { endHold('pad'); checkHold(); return; }
    // A pad that appears counts the press that revealed it; a switch between pads only takes the new one's state.
    let settle = false;
    if (now.index !== padIndex) { endHold('pad'); padWas = padIndex === null ? {} : null; settle = padIndex !== null; padIndex = now.index; padAxes = []; padDirection = ''; padRepeat = 0; }
    const axis = (a, b) => {
      const x = now.axes[a] || 0, y = now.axes[b] || 0, l = Math.hypot(x, y), gain = l > .18 ? Math.min(1, (l - .18) / .78) / l : 0;
      return [x * gain, y * gain];
    };
    const is = i => !!now.buttons[i]?.pressed, b = { a: is(0), b: is(1), x: is(2), y: is(3), start: is(9), up: is(12), down: is(13), left: is(14), right: is(15) };
    const was = padWas ?? b, hit = k => b[k] && !was[k];
    [pad.x, pad.z] = axis(0, 1);
    [pad.cx, pad.cy] = axis(2, 3);
    // A stick that rests off its centre must not take the game away from the keyboard: only a change counts.
    const axes = now.axes.slice(0, 4);
    if (now.buttons.some(b => b.pressed) || busy(now) && axes.some((a, i) => Math.abs(a - (padAxes[i] ?? a)) > .02)) device = 'pad';
    padAxes = axes;
    if (b.y && !padWas?.y) startHold('pad');
    if (!b.y) endHold('pad');
    if (device !== 'pad') { padWas = b; checkHold(); return; }
    // Squared turn: small corrections stay small.
    turnX += pad.cx * Math.abs(pad.cx) * dt * 3.3;
    turnY += pad.cy * Math.abs(pad.cy) * dt * 2.1;
    if (hit('x')) fresh('strike');
    if (hit('a')) fresh('jump');
    if (hit('b')) fresh('dash');
    if (hit('start')) menu('pause');
    else if (hit('a')) menu('confirm');
    const nx = b.right - b.left || pad.x, nz = b.down - b.up || pad.z;
    const direction = Math.abs(nx) > Math.abs(nz) ? (nx > .5 ? 'right' : nx < -.5 ? 'left' : '') : nz > .5 ? 'down' : nz < -.5 ? 'up' : '';
    const time = clock.now();
    if (direction && padWas && !settle && (direction !== padDirection || time > padRepeat)) {
      padRepeat = time + (direction !== padDirection ? 340 : 150);
      menu(direction);
    }
    padDirection = direction;
    padWas = b;
    checkHold();
  }

  return {
    get device() { return device; },
    get locked() { return locked(); },
    poll, clear,
    onMenu(callback) { menu = callback; },
    onLost(callback) { lost = callback; },
    holdable(on) { holdEnabled = on; if (!on) endHold(); },
    hold() {
      if (holdSource === null) return { on: false, part: 0 };
      return { on: true, part: holdDone ? 1 : Math.min(1, (clock.now() - holdStarted) / 1000) };
    },
    onHold(callback) { onHold = callback; },
    /** Off in menus. Turning it on forgets old presses, and a key that is still down must be let go first. */
    arm(on) { armed = on; press = null; strike = dash = jump = false; turnX = turnY = 0; if (!on) dropMove(); },
    lock() {
      if (device !== 'keys' || locked() || !surface.requestPointerLock) return;
      try { surface.requestPointerLock()?.catch?.(() => {}); } catch { /* drag and Q, E still turn */ }
    },
    unlock() { if (locked()) document.exitPointerLock(); },
    /** Direction on the screen: x right, z down. */
    move() {
      if (device === 'touch') return { x: tx, z: tz };
      if (device === 'pad') return { x: pad.x, z: pad.z };
      const on = (...codes) => codes.some(c => held.has(c)) ? 1 : 0;
      return { x: on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), z: on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') };
    },
    presses() { const p = { strike, dash, jump }; strike = dash = jump = false; return p; },
    /** A press waits for the next step: a pad's X or B counts as the first input too. */
    get pending() { return strike || dash || jump; },
    turn() { const t = { x: turnX, y: turnY }; turnX = turnY = 0; return t; }
  };
}
