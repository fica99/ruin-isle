const keys = (...names) => names.map(name => `<kbd>${name}</kbd>`).join('');

// Shared by the controls list and the lessons.
const HELP = {
  keys: { move: `${keys('W', 'A', 'S', 'D')} move`, look: `${keys('Mouse')} look`, jump: `${keys('Space')} jump`,
    dash: `${keys('Shift')} dash`, strike: `${keys('J')} or ${keys('Click')} strike`, pause: `${keys('Esc')} pause`, skip: `Hold ${keys('Enter')} skip intro` },
  pad: { move: `${keys('L')} move`, look: `${keys('R')} look`, jump: `${keys('A')} jump`,
    dash: `${keys('B')} dash`, strike: `${keys('X')} strike`, pause: `${keys('Start')} pause`, skip: `Hold ${keys('Y')} skip intro` },
  touch: { move: 'Left thumb moves', look: 'Drag to look', jump: 'Jump', dash: 'Dash out of danger', strike: 'Strike with the sword' }
};

const hidden = (el, value) => { if (el.hidden !== value) el.hidden = value; };
const inert = (el, value) => { if (el.inert !== value) el.inert = value; };
const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
const html = (el, value) => { if (el.innerHTML !== value) el.innerHTML = value; };
const attr = (el, key, value) => { if (el.getAttribute(key) !== value) el.setAttribute(key, value); };
const toggle = (el, name, on) => { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); };
const items = 'button:not([disabled]), input:not([disabled])';

export function createScreens(ui, { send, pick, guard, onHover, changeSettings, now }) {
  const panels = ['menu', 'confirm', 'credits', 'settings', 'choosing', 'paused', 'result'];
  const form = ui['settings-form'];
  let top = null, pendingFocus = null, marked = null, device = '', lesson = null, veil = false, leavingAt = null;
  let settings, holdPart = -1;
  const openers = new Map();                     // the button each panel was opened from, to give focus back to

  function controls() {
    return [...top?.querySelectorAll(items) ?? []].filter(el => !el.hidden && !el.closest('[hidden], [inert]'));
  }
  function mark(el) {
    if (marked === el) return;
    if (marked) delete marked.dataset.on;
    marked = el;
    if (marked?.matches('button')) marked.dataset.on = 'true';
  }
  function select(el, sound = false, scroll = false) {
    if (!el) return;
    if (sound && document.activeElement !== el) onHover();
    if (document.activeElement !== el) {
      el.focus({ preventScroll: true });
      // A short screen scrolls its panel: keep a control chosen by keys or pad in view (never on hover).
      if (scroll && top?.scrollHeight > top?.clientHeight) el.scrollIntoView({ block: 'nearest' });
    }
    mark(el);
  }
  function focus(state) { pendingFocus = state; }
  function show(flow, { hasCheckpoint = flow.checkpoint, ending = false } = {}) {
    const { state } = flow, playing = state === 'playing' || state === 'prologue';
    if (document.body.dataset.state !== state) document.body.dataset.state = state;
    inert(ui['loading-screen'], state !== 'loading');
    for (const name of panels) {
      hidden(ui[name], name !== state);
      inert(ui[name], name !== state);
    }
    const failed = flow.water.failed;
    hidden(ui['water-failed'], state !== 'water' || !failed);
    attr(ui.water, 'aria-hidden', String(state !== 'water' || !failed));
    inert(ui.water, state !== 'water' || !failed);
    if (state === 'loading') {
      toggle(ui.loading, 'progress', !failed);
      text(ui.loading, failed ? 'The island could not be loaded.' : 'The night is coming…');
    }
    hidden(ui['loading-retry'], state !== 'loading' || !failed);
    hidden(ui['skip-intro'], flow.level !== 'temple');
    hidden(ui['to-menu'], flow.level !== 'meadow');
    hidden(ui.hud, !playing && !flow.stack.some(s => ['playing', 'prologue', 'choosing'].includes(s)) && state !== 'choosing');
    inert(ui.hud, !playing || ending);
    inert(ui.world, !playing && state !== 'shore');
    if (!playing) hidden(ui.label, true);
    const skip = state === 'prologue' || state === 'shore' || ending && state === 'playing';
    hidden(ui.skip, !skip);
    inert(ui.skip, !skip);
    text(ui['skip-text'], state === 'prologue' ? 'Skip intro' : 'Skip');
    if (state === 'prologue') attr(ui.skip, 'aria-describedby', 'skip-how');
    else if (ui.skip.hasAttribute('aria-describedby')) ui.skip.removeAttribute('aria-describedby');
    text(ui['menu-hint'], hasCheckpoint ? 'Continue from your last checkpoint.' : '');
    const next = panels.includes(state) ? ui[state] : failed && state === 'water' ? ui.water : failed && state === 'loading' ? ui['loading-screen'] : null;
    let back = null;
    if (top !== next) {
      const was = top, active = document.activeElement;
      back = was && openers.get(was);
      if (next && was?.contains(active)) openers.set(next, active);
      if (was && (!next || back && next.contains(back))) openers.delete(was);     // closed or gone back; a nested panel keeps it
      mark(null);
      top = next;
      if (top) pendingFocus = state;
    }
    if (pendingFocus === state) {
      pendingFocus = null;
      select(back && top?.contains(back) && controls().includes(back) ? back : controls()[0]);
    }
  }

  function water(on, immediate = false) {
    if (immediate) { hidden(ui.water, true); leavingAt = null; }
    if (veil === on) return;
    veil = on;
    toggle(ui.water, 'leaving', !on);
    if (on) { leavingAt = null; hidden(ui.water, false); }
    else if (!immediate) leavingAt = now();
  }
  function advance() {
    if (leavingAt !== null && now() - leavingAt >= 1400) {
      hidden(ui.water, true);
      leavingAt = null;
    }
  }
  function shoreFade(opacity) {
    const value = opacity === 1 ? '' : String(opacity.toFixed(3));
    if (ui.world.style.opacity !== value) ui.world.style.opacity = value;
  }
  function hold(part) {
    if (part === holdPart) return;
    holdPart = part;
    ui.skip.style.setProperty('--hold', part);
  }
  function showDevice(value) {
    if (device === value) return;
    device = value;
    document.body.dataset.device = value;
    html(ui.controls, Object.values(HELP[value]).map(t => `<li>${t}</li>`).join(''));
    lesson = null;
  }
  function hint(want) {
    const message = HELP[device]?.[want] ?? '';
    if (message === lesson) return;
    lesson = message;
    hidden(ui.hint, !message);
    if (message) html(ui.hint, message);
  }
  function soundHint(on) { hidden(ui['sound-hint'], !on); }

  function fill(value) {
    settings = value;
    for (const name of ['music', 'effects', 'camera', 'shake']) {
      const input = form.elements.namedItem(name), output = input.parentElement.querySelector('output');
      const raw = String(value[name]);
      if (input.value !== raw) input.value = raw;
      text(output, name === 'camera' ? `${value[name].toFixed(1)}×` : `${Math.round(value[name] * 100)}%`);
    }
    const picture = form.elements.namedItem('picture');
    if (picture.value !== value.picture) picture.value = value.picture;
  }
  function updateSettings() {
    const value = Object.fromEntries(new FormData(form));
    value.picture ??= settings.picture;                 // disabled radios (a ?quality link) send nothing: keep the choice
    for (const name of ['music', 'effects', 'camera', 'shake']) value[name] = Number(value[name]);
    if (Object.keys(settings).some(key => settings[key] !== value[key])) fill(changeSettings(value));
  }
  form.addEventListener('input', updateSettings);          // radios send input as well
  form.addEventListener('submit', e => e.preventDefault());

  function move(dir) {
    const focused = document.activeElement;
    if ((dir === 'left' || dir === 'right') && top?.contains(focused) && focused.type === 'range') {
      if (dir === 'left') focused.stepDown(); else focused.stepUp();
      updateSettings();
      return;
    }
    if ((dir === 'left' || dir === 'right') && top?.contains(focused) && focused.type === 'radio') {
      const radios = [...form.elements.namedItem(focused.name)];
      const index = radios.indexOf(focused), offset = dir === 'left' ? -1 : 1;
      const radio = radios[(index + offset + radios.length) % radios.length];
      select(radio, true);
      radio.click();
      return;
    }
    const all = controls();
    if (!all.length) return;
    const current = all.indexOf(document.activeElement), step = dir === 'up' || dir === 'left' ? -1 : 1;
    select(all[current < 0 ? 0 : (current + step + all.length) % all.length], true, true);
  }
  function confirm() {
    const el = controls().find(el => el === document.activeElement) ?? controls()[0];
    if (el?.matches('input[type="range"]')) { move('down'); return; }
    el?.click();
  }
  function trap(e) {
    if (e.code !== 'Tab' || !top?.matches('[role="dialog"], [role="alertdialog"]')) return;
    const all = controls().filter(el => el.type !== 'radio' || el.checked);
    if (!all.length) return;
    const i = all.indexOf(document.activeElement);
    if (i < 0 || e.shiftKey && i === 0 || !e.shiftKey && i === all.length - 1) {
      e.preventDefault();
      select(all[e.shiftKey ? all.length - 1 : 0]);
    }
  }
  document.addEventListener('focusin', e => { if (top?.contains(e.target)) mark(e.target); });
  for (const panel of panels.map(name => ui[name])) panel.addEventListener('pointerover', e => {
    const el = e.target.closest('button');
    if (e.pointerType === 'mouse' && panel === top && el && el !== document.activeElement && !el.closest('[hidden]')) select(el, true);
  });
  const click = (el, event) => el.addEventListener('click', () => { if (guard()) send(event); });
  for (const el of ui.menu.querySelectorAll('[data-choice]')) click(el, { type: 'menu', choice: el.dataset.choice });
  for (const [id, type] of [['confirm-yes', 'confirm-yes'], ['confirm-no', 'confirm-no'], ['again', 'again'],
    ['water-retry', 'retry'], ['loading-retry', 'retry']]) click(ui[id], { type });
  for (const el of [ui.credits, ui.settings]) click(el.querySelector('.back'), { type: 'back' });
  for (const [id, choice] of [['resume', 'resume'], ['to-settings', 'settings'], ['skip-intro', 'skip'], ['to-menu', 'main']]) {
    click(ui[id], { type: 'pause-menu', choice });
  }
  click(ui['result-menu'], { type: 'menu', choice: 'main' });
  ui.choices.addEventListener('click', e => {
    const card = e.target.closest('[data-index]');
    if (card) pick(Number(card.dataset.index));
  });
  return { show, focus, move, confirm, trap, water, advance, shoreFade, hold, showDevice, hint, soundHint, fill,
    get focusIndex() { return Number(ui.choices.querySelector('[data-on]')?.dataset.index ?? 0); } };
}
