const steering = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 };
export const steeringKey = code => steering[code] || 0;
export const modified = e => e.ctrlKey || e.altKey || e.metaKey;

export function createInput(element) {
  const held = new Map();
  let turn = 0;
  const update = () => { turn = 0; for (const value of held.values()) turn = value; };
  const release = id => { if (held.delete(id)) update(); };
  const side = e => {
    const { left, width } = element.getBoundingClientRect();
    return e.clientX < left + width / 2 ? -1 : 1;
  };
  window.addEventListener('keydown', e => {
    if (modified(e)) return;
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' ||
        (e.code === 'Space' && !e.target.closest?.('button'))) e.preventDefault();
    const value = steeringKey(e.code);
    if (value && !e.repeat && !held.has(e.code)) {
      held.set(e.code, value);
      update();
    }
  });
  window.addEventListener('keyup', e => release(e.code));
  element.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    held.set(e.pointerId, side(e));
    element.setPointerCapture(e.pointerId);
    update();
  });
  element.addEventListener('pointermove', e => {
    if (held.has(e.pointerId)) { held.set(e.pointerId, side(e)); update(); }
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    element.addEventListener(name, e => release(e.pointerId));
  }
  element.addEventListener('contextmenu', e => e.preventDefault());
  return {
    get turn() { return turn; },
    clear() { held.clear(); turn = 0; }
  };
}
