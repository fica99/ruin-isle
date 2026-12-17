const keys = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'confirm', Enter: 'confirm', Escape: 'pause', KeyP: 'pause',
  Digit1: 'one', Digit2: 'two', Digit3: 'three'
};
const movement = new Set(['up','down','left','right']);

export function createInput({ surface, stick, dashButton }) {
  const held = new Set();
  const sample = { x: 0, z: 0, dash: false, dashPressed: false };
  const knob = stick.firstElementChild;
  let device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
  let menu = () => {};
  let moveId = null, dashId = null, baseX = 0, baseY = 0, tx = 0, tz = 0;
  let padIndex = null, px = 0, pz = 0, padDash = false;
  let padStates = new Map(), syncButtons = false;
  let direction = '', repeatAt = 0, pending = false, blocked = false, navBlocked = true;
  const radius = 42;
  const down = () => held.has('Space') || dashId !== null || padDash;
  const noteRelease = () => { if (!down()) blocked = false; };

  window.addEventListener('keydown', e => {
    if (e.key === 'Meta') {
      held.clear();
      pending = false;
      noteRelease();
    }
    const action = keys[e.code];
    if (!action || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    device = 'keys';
    if (held.has(e.code)) return;
    if (e.repeat) {
      if (movement.has(action)) held.add(e.code);
      return;
    }
    held.add(e.code);
    if (e.code === 'Space') pending = !blocked;
    menu(action, e);
  });
  window.addEventListener('keyup', e => {
    held.delete(e.code);
    noteRelease();
  });
  window.addEventListener('pointerdown', e => {
    device = e.pointerType === 'mouse' ? 'keys' : 'touch';
  }, true);

  function moveStick(x, y) {
    let dx = x - baseX, dy = y - baseY;
    const length = Math.hypot(dx, dy);
    if (length > radius) {
      dx *= radius / length;
      dy *= radius / length;
      baseX = x - dx;
      baseY = y - dy;
    }
    tx = dx / radius;
    tz = dy / radius;
    stick.style.transform = `translate(${baseX}px, ${baseY}px)`;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }
  surface.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || moveId !== null || e.clientX >= innerWidth * 0.6) return;
    moveId = e.pointerId;
    baseX = e.clientX;
    baseY = e.clientY;
    surface.setPointerCapture(moveId);
    moveStick(baseX, baseY);
    stick.hidden = false;
  });
  surface.addEventListener('pointermove', e => {
    if (e.pointerId === moveId) moveStick(e.clientX, e.clientY);
  });
  dashButton.addEventListener('pointerdown', e => {
    if (e.button !== 0 || dashId !== null) return;
    e.preventDefault();
    dashId = e.pointerId;
    dashButton.setPointerCapture(dashId);
    pending = !blocked;
  });
  dashButton.addEventListener('click', e => {
    if (e.detail === 0 && !blocked) pending = true;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    surface.addEventListener(event, e => {
      if (e.pointerId !== moveId) return;
      moveId = null;
      tx = tz = 0;
      stick.hidden = true;
    });
    dashButton.addEventListener(event, e => {
      if (e.pointerId !== dashId) return;
      dashId = null;
      if (event === 'pointercancel') pending = false;
      noteRelease();
    });
  }

  function clear(clearKeys = true) {
    if (clearKeys) held.clear();
    const oldMove = moveId, oldDash = dashId;
    moveId = dashId = null;
    if (oldMove !== null && surface.hasPointerCapture(oldMove)) surface.releasePointerCapture(oldMove);
    if (oldDash !== null && dashButton.hasPointerCapture(oldDash)) dashButton.releasePointerCapture(oldDash);
    tx = tz = 0;
    if (clearKeys) {
      px = pz = 0;
      padDash = false;
      syncButtons = true;
    }
    pending = false;
    blocked = down();
    stick.hidden = true;
  }
  function disconnect() {
    padIndex = null;
    clear();
    surface.dispatchEvent(new Event('inputdisconnect'));
  }
  window.addEventListener('gamepaddisconnected', e => {
    if (e.gamepad.index === padIndex) disconnect();
  });
  window.addEventListener('blur', () => clear());
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });

  function poll() {
    if (document.hidden || !document.hasFocus()) return;
    const pads = navigator.getGamepads?.();
    if (padIndex !== null && !pads?.[padIndex]?.connected) {
      disconnect();
      return;
    }
    const states = new Map();
    for (const pad of pads ?? []) {
      if (!pad?.connected) continue;
      const x = pad.axes[0] || 0, z = pad.axes[1] || 0;
      const length = Math.hypot(x, z);
      const pressed = index => !!pad.buttons[index]?.pressed;
      const a = pressed(0), rb = pressed(5), start = pressed(9);
      const up = pressed(12), down = pressed(13), left = pressed(14), right = pressed(15);
      const dx = Number(right) - Number(left), dz = Number(down) - Number(up);
      const neutral = length < .35 && !up && !down && !left && !right;
      const active = !neutral || a || rb || start;
      const previous = padStates.get(pad.index);
      const pressA = !syncButtons && a && !previous?.a;
      const pressRB = !syncButtons && rb && !previous?.rb;
      const pressStart = !syncButtons && start && !previous?.start;
      const fresh = pressA || pressRB || pressStart || (!syncButtons && active && !previous?.active);
      states.set(pad.index, { index: pad.index, x, z, length, a, rb, start, dx, dz, neutral, pressA, pressRB, pressStart, active, fresh });
    }
    padStates = states;
    syncButtons = false;
    const connected = [...states.values()];
    const current = states.get(padIndex);
    const pad = connected.find(candidate => candidate.fresh) ?? (current?.active ? current : connected.find(candidate => candidate.active)) ?? current;
    if (connected.length && connected.every(candidate => candidate.neutral)) navBlocked = false;
    if (!pad) return;
    const switched = padIndex !== pad.index;
    padIndex = pad.index;
    const { x, z, length, dx, dz, neutral } = pad;
    const pressA = connected.some(candidate => candidate.pressA);
    const pressDash = pressA || connected.some(candidate => candidate.pressRB);
    const pressStart = connected.some(candidate => candidate.pressStart);
    const gain = length > 0.18 ? Math.min(1, (length - 0.18) / 0.82) / length : 0;
    px = x * gain;
    pz = z * gain;
    const navX = dx || px, navZ = dz || pz;
    padDash = connected.some(candidate => candidate.a || candidate.rb);
    if (!neutral || pressDash || pressStart) device = 'pad';
    if (switched || neutral) direction = '';
    noteRelease();
    if (pressDash && !blocked) pending = true;
    if (pressStart) menu('pause');
    if (pressA) menu('confirm', undefined, pressStart);
    if (navBlocked) return;
    const next = Math.abs(navX) > Math.abs(navZ) ? (navX > 0.48 ? 'right' : navX < -0.48 ? 'left' : '') :
      (navZ > 0.48 ? 'down' : navZ < -0.48 ? 'up' : '');
    const now = performance.now();
    if (next && (next !== direction || now >= repeatAt)) {
      repeatAt = now + (next !== direction ? 330 : 145);
      menu(next);
    }
    direction = next;
  }

  return {
    get device() { return device; },
    poll, clear,
    onMenu(callback) { menu = callback; },
    blockNavigation() { navBlocked = true; direction = ''; },
    suppressDash() { pending = false; blocked = down(); },
    read() {
      let x = tx, z = tz;
      if (device === 'pad') { x = px; z = pz; }
      if (device === 'keys') {
        x = Number(held.has('KeyD') || held.has('ArrowRight')) - Number(held.has('KeyA') || held.has('ArrowLeft'));
        z = Number(held.has('KeyS') || held.has('ArrowDown')) - Number(held.has('KeyW') || held.has('ArrowUp'));
      }
      const length = Math.max(1, Math.hypot(x, z));
      sample.x = x / length;
      sample.z = z / length;
      // Keep a tap that began and ended between ticks, including during hit-stop.
      sample.dash = !blocked && down();
      sample.dashPressed = pending;
      pending = false;
      return sample;
    }
  };
}
