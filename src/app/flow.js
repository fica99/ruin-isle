export const STATES = ['loading', 'prologue', 'water', 'shore', 'menu', 'confirm', 'credits', 'playing', 'choosing', 'paused', 'settings', 'result'];

const buttons = ['menu', 'confirm', 'credits', 'choosing', 'paused', 'settings', 'result'];
const emptyWater = () => ({ ready: false, long: false, failed: false });

export function createFlow({ seen, checkpoint, resume = null, at = null }) {
  const level = at?.level ?? (resume === 'shore' || resume === 'meadow' && checkpoint ? 'meadow' : resume === 'temple' || !seen ? 'temple' : 'meadow');
  return {
    state: 'loading', back: null, stack: [], fresh: false, level, seen: !!seen, checkpoint: !!checkpoint,
    after: 'shore', water: emptyWater(), stage: level, resume, at
  };
}

export const playable = flow => flow.state === 'playing' || flow.state === 'prologue';
export const inTemple = flow => flow.level === 'temple';
export const screenOf = flow => playable(flow) || flow.state === 'shore' ? null : flow.state;

const unchanged = flow => ({ flow, effects: [] });

function enter(flow, state, effects = [], fields = {}) {
  // `fresh`: the hero in the cove has not been played yet, so Continue may simply hand the hero over.
  const fresh = state === 'playing' ? false : flow.fresh;
  return {
    flow: { ...flow, back: null, stack: [], fresh, ...fields, state },
    effects: buttons.includes(state) ? [...effects, { type: 'focus', state }] : effects
  };
}

function open(flow, state) {
  return enter(flow, state, [], { back: flow.state, stack: [...flow.stack, flow.state] });
}

function returnTo(flow) {
  const stack = flow.stack.slice(0, -1);
  return enter(flow, flow.back, [], { stack, back: stack.at(-1) ?? null });
}

function loaded(flow) {
  const { at, resume, stage, checkpoint } = flow;
  const fields = { at: null, resume: null, water: emptyWater() };
  if (at) return enter(flow, at.level === 'temple' ? 'prologue' : 'playing', [{ type: 'start', ...at }], fields);
  if (stage === 'temple') return enter(flow, 'prologue', [
    { type: 'start', level: 'temple' }, { type: 'resume', level: 'temple' }
  ], fields);
  // A reload behind the water or during the shore scene goes on to the shore, as the water would have.
  if (resume === 'shore') return enter(flow, 'shore', [
    { type: 'start', level: 'meadow', from: 'shore' }, { type: 'scene', name: 'shore' }
  ], { ...fields, resume: 'shore', fresh: true });
  if (resume === 'meadow' && checkpoint) return enter(flow, 'playing', [
    { type: 'start', level: 'meadow', checkpoint: true }, { type: 'resume', level: 'meadow' }
  ], fields);
  return enter(flow, 'menu', [{ type: 'start', level: 'meadow', from: 'shore' }], { ...fields, fresh: true });
}

function crossWater(flow, after) {
  return enter(flow, 'water', [
    { type: 'save', seen: true }, { type: 'resume', level: after === 'shore' ? 'shore' : null }, { type: 'veil', on: true }, { type: 'load', stage: 'meadow' }
  ], { seen: true, after, stage: 'meadow', level: 'meadow', water: emptyWater() });
}

function waterReady(flow, field) {
  if (flow.water[field]) return unchanged(flow);
  const water = { ...flow.water, [field]: true };
  flow = { ...flow, water };
  // The stage and the scene must both finish before the veil comes off.
  if (!water.ready || !water.long) return { flow, effects: [] };
  const effects = [{ type: 'veil', on: false }, { type: 'start', level: 'meadow', from: 'shore' }];
  if (flow.after === 'shore') effects.push({ type: 'scene', name: 'shore' });
  return enter(flow, flow.after, effects, { fresh: true });
}

function newRun(flow) {
  return enter(flow, 'loading', [{ type: 'save', checkpoint: null, newGame: true }, { type: 'resume', level: 'temple' }, { type: 'load', stage: 'temple' }],
    { level: 'temple', stage: 'temple', checkpoint: false, at: null, resume: 'temple', water: emptyWater() });
}

function skip(flow) {
  if (flow.state === 'prologue' || ['paused', 'settings'].includes(flow.state) && flow.stack[0] === 'prologue') {
    return crossWater(flow, 'menu');
  }
  return unchanged(flow);
}

function menuChoice(flow, choice) {
  switch (choice) {
    case 'continue': {
      // A run left through the pause menu is not continued as it stood: only its checkpoint counts.
      const start = flow.checkpoint ? { type: 'start', level: 'meadow', checkpoint: true }
        : flow.fresh ? { type: 'start', level: 'meadow', from: 'shore', keep: true } : { type: 'start', level: 'meadow', from: 'shore' };
      return enter(flow, 'playing', [start, { type: 'resume', level: 'meadow' }], { level: 'meadow' });
    }
    case 'new': return flow.checkpoint || flow.seen ? open(flow, 'confirm') : newRun(flow);
    case 'settings': return open(flow, 'settings');
    case 'credits': return open(flow, 'credits');
    default: return unchanged(flow);
  }
}

export function next(flow, event) {
  const { state } = flow;
  const pausable = playable(flow) || state === 'choosing';
  switch (event?.type) {
    case 'boot':
      if (state === 'loading') return { flow, effects: [{ type: 'load', stage: flow.stage }] };
      break;
    case 'loaded':
      if (state === 'loading') return loaded(flow);
      if (state === 'water') return waterReady(flow, 'ready');
      break;
    case 'water-long':
      if (state === 'water') return waterReady(flow, 'long');
      break;
    case 'load-failed':
      if ((state === 'loading' || state === 'water') && !flow.water.failed) return {
        flow: { ...flow, water: { ...flow.water, failed: true } }, effects: []
      };
      break;
    case 'retry':
      if ((state === 'loading' || state === 'water') && flow.water.failed) return {
        flow: { ...flow, water: { ...flow.water, failed: false } }, effects: [{ type: 'load', stage: flow.stage }]
      };
      break;
    case 'skip': return skip(flow);
    case 'won':
      if (state === 'prologue' && event.level === 'temple') return crossWater(flow, 'shore');
      if (state === 'playing' && flow.level === 'meadow' && event.level === 'meadow') return enter(flow, 'result', [
        { type: 'save', checkpoint: null }, { type: 'resume', level: null }
      ], { checkpoint: false });
      break;
    case 'shore-done':
      if (state === 'shore') return enter(flow, 'menu', [{ type: 'resume', level: null }]);
      break;
    case 'menu':
      if (state === 'menu') return menuChoice(flow, event.choice);
      if (state === 'result' && event.choice === 'main') return enter(flow, 'menu', [
        { type: 'start', level: 'meadow', from: 'shore' }
      ], { fresh: true });
      break;
    case 'confirm-yes':
      if (state === 'confirm') return newRun(flow);
      break;
    case 'confirm-no':
      if (state === 'confirm') return returnTo(flow);
      break;
    case 'checkpoint':
      if (flow.level === 'meadow' && ['playing', 'choosing'].includes(state)) return {
        flow: { ...flow, checkpoint: true }, effects: [{ type: 'save', checkpoint: event.value }]
      };
      break;
    case 'save-updated':
      return { flow: { ...flow, checkpoint: !!event.checkpoint, seen: !!event.seen }, effects: [] };
    case 'offer':
      if (state === 'playing') return enter(flow, 'choosing');
      break;
    case 'chosen':
      if (state === 'choosing') return enter(flow, 'playing');
      break;
    case 'pause':
      if (pausable) return open(flow, 'paused');
      if (state === 'shore') return enter(flow, 'menu', [{ type: 'resume', level: null }]);
      if (['paused', 'settings', 'credits', 'confirm'].includes(state)) return returnTo(flow);
      break;
    case 'hidden':
      if (pausable) return open(flow, 'paused');
      break;
    case 'resume':
      if (state === 'paused') return returnTo(flow);
      break;
    case 'pause-menu':
      if (state === 'paused') {
        if (event.choice === 'resume') return returnTo(flow);
        if (event.choice === 'settings') return open(flow, 'settings');
        if (event.choice === 'skip' && inTemple(flow)) return skip(flow);
        // The menu is not play: a reload from it must open the menu again.
        if (event.choice === 'main' && !inTemple(flow)) {
          const effects = [{ type: 'resume', level: null }];
          if (event.down) effects.push({ type: 'start', level: 'meadow', from: 'shore' });
          return enter(flow, 'menu', effects, { fresh: !!event.down });
        }
      }
      break;
    case 'back':
      if (['settings', 'credits', 'confirm'].includes(state)) return returnTo(flow);
      break;
    case 'again':
      if (state === 'result') return enter(flow, 'playing', [
        { type: 'start', level: 'meadow', from: 'shore' }, { type: 'resume', level: 'meadow' }
      ]);
      break;
    // The speed lab restarts its measured route without going through the player's menu.
    case 'lab-start':
      if (event.part?.level === flow.stage) return enter(flow, flow.stage === 'temple' ? 'prologue' : 'playing', [
        { type: 'start', ...event.part }
      ], { level: flow.stage });
      // Another place: load it first, then start there.
      if (Object.hasOwn(event.part ?? {}, 'level')) {
        const { level, step, from, seed } = event.part;
        return enter(flow, 'loading', [{ type: 'load', stage: level }],
          { stage: level, level, at: { level, step, from, seed }, water: emptyWater() });
      }
      break;
    case 'lost': {
      // Settings opened from a pause still stand on a run: what lies at the bottom of the stack decides.
      const under = flow.stack[0] ?? state;
      const level = under === 'loading' ? (flow.stage === 'temple' ? 'temple' : flow.resume)
        : under === 'water' ? (flow.after === 'shore' ? 'shore' : null) : under === 'shore' ? 'shore'
        : ['playing', 'prologue', 'choosing'].includes(under) ? flow.level : null;
      return enter(flow, 'loading', [{ type: 'resume', level }, { type: 'reload' }]);
    }
  }
  return unchanged(flow);
}
