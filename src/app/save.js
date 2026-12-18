import { readCheckpoint } from '../sim.js';
import { LEVELS } from '../levels/index.js';

export const SAVE_KEY = 'ruin-isle.save', RESUME_KEY = 'ruin-isle.resume';
// The write counter lives beside the save, so the save keeps the shape every earlier build can read.
export const COUNT_KEY = 'ruin-isle.save-n';
const LAST = 2 ** 31;

const empty = () => ({ seen: false, checkpoint: null, n: 0 });

function meadowCheckpoint(value) {
  const saved = readCheckpoint(value);
  return saved?.level === 'meadow' ? saved : null;
}

function decode(raw) {
  if (typeof raw !== 'string' || raw.length > 64 * 1024) return empty();
  let value;
  try { value = JSON.parse(raw); } catch { return empty(); }
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.v !== 1 ||
    value.ftue !== undefined && value.ftue !== 'seen' ||
    Object.keys(value).some(key => !['v', 'ftue', 'checkpoint'].includes(key))) return empty();
  return { seen: value.ftue === 'seen', checkpoint: meadowCheckpoint(value.checkpoint), n: 0 };
}

function load(storage) {
  const saved = decode(storage.getItem(SAVE_KEY));
  // The old game started in the meadow, so its visitors can skip the intro.
  saved.seen ||= storage.getItem('ruin-isle.visited') === 'yes';
  const n = Number(storage.getItem(COUNT_KEY));
  saved.n = Number.isInteger(n) && n > 0 && n <= LAST ? n : 0;
  return saved;
}

export function readSave(storage) {
  try { return load(storage); } catch { return empty(); }
}

export function writeSave(storage, { seen, checkpoint, newGame = false } = {}, known = 0) {
  try {
    const saved = load(storage);
    // A newer revision of another tab is not replaced, except by a New Game the player confirmed.
    if (checkpoint !== undefined && saved.n > known && !newGame) return false;
    const next = checkpoint === undefined ? saved.checkpoint : meadowCheckpoint(checkpoint);
    // Nothing changes: write nothing, so no other tab sees a new revision and thinks itself behind.
    if ((seen === undefined || !!seen === saved.seen) && JSON.stringify(next) === JSON.stringify(saved.checkpoint)) return true;
    if (seen !== undefined) saved.seen = !!seen;
    saved.checkpoint = next;
    // The counter first: a tab that hears the save change reads the new count with it.
    storage.setItem(COUNT_KEY, String(saved.n >= LAST ? 1 : saved.n + 1));
    try {
      storage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: saved.seen ? 'seen' : undefined, checkpoint: saved.checkpoint ?? undefined }));
    } catch (error) {
      // A full storage took the counter but not the save: put the counter back, or this tab would look outdated to itself.
      storage.setItem(COUNT_KEY, String(saved.n));
      throw error;
    }
    return true;
  } catch { return false; }
}

// How far a meadow checkpoint is: its step, then the gifts taken. None is before every step.
const progress = value => value ? LEVELS.meadow.steps.indexOf(value.step) * 100 + value.cards.length : -1;
export const further = (a, b) => progress(a) > progress(b);
const same = (a, b) => a.seen === b.seen && JSON.stringify(a.checkpoint ?? null) === JSON.stringify(b.checkpoint ?? null);

/**
 * Stores the page's whole intent { seen, checkpoint } at once. Returns { kind, n, latest }:
 * 'stored' (written, or storage already holds exactly that), 'newer' (another tab saved a revision this page has not
 * seen, and the intent would replace its checkpoint), 'failed' (storage refused: blocked, full, missing).
 */
function storeIntent(storage, intent, known, { newGame = false, checkpoint = false } = {}) {
  let saved;
  try { saved = load(storage); } catch { return { kind: 'failed' }; }
  // The first launch, once seen, stays seen: no tab takes it back.
  intent = { ...intent, seen: intent.seen || saved.seen };
  let mine = intent;
  if (saved.n > known && !newGame) {
    // Another tab saved meanwhile. Its checkpoint stays if it is further on than ours (then this run is behind it);
    // a 'seen' of ours goes on top of theirs and leaves their checkpoint in storage, this page keeps its own.
    // (A clear, a win or a New Game of this page, is this page's newest word and is not refused.)
    if (checkpoint && intent.checkpoint && further(saved.checkpoint, intent.checkpoint)) return { kind: 'newer', latest: saved };
    if (!checkpoint) intent = { ...intent, checkpoint: saved.checkpoint };
  }
  // Nothing changes: write nothing, so no other tab sees a new revision and thinks itself behind.
  if (same(intent, saved)) return { kind: 'stored', n: saved.n, intent: { ...mine, seen: intent.seen } };
  const n = saved.n >= LAST ? 1 : saved.n + 1;
  try {
    // The counter first: a tab that hears the save change reads the new count with it.
    storage.setItem(COUNT_KEY, String(n));
    try {
      storage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: intent.seen ? 'seen' : undefined, checkpoint: intent.checkpoint ?? undefined }));
    } catch (error) {
      // A full storage took the counter but not the save: put the counter back, or this tab would look outdated to itself.
      try { storage.setItem(COUNT_KEY, String(saved.n)); } catch { return { kind: 'failed', counter: n }; }
      throw error;
    }
  } catch { return { kind: 'failed' }; }
  return { kind: 'stored', n, intent: { ...mine, seen: intent.seen } };
}

/**
 * The page's memory of the save after one write of the flow: what main.js keeps and what Continue restores.
 * The memory is this page's newest intent. It changes only by this page's own actions, or by adopting a newer
 * revision of another tab; a write that storage refuses never brings back what storage still holds.
 * { outdated, inRun }: another tab saved while this run played, so this run's checkpoints (and a win's clearing) are
 * dropped until it starts again; a confirmed New Game (`newGame`) always counts.
 * Returns { memory, outdated }.
 */
export function commitSave(storage, memory, effect, { outdated = false, inRun = false } = {}) {
  // An outdated run's checkpoint (or win) writes nothing: the newer save of the other tab stays as it is.
  if (outdated && effect.checkpoint !== undefined && !effect.newGame && effect.seen === undefined) return { memory, outdated: inRun };
  const intent = { seen: memory.seen, checkpoint: memory.checkpoint ?? null };
  if (effect.seen !== undefined) intent.seen = !!effect.seen;
  // A checkpoint (or a clear) storage refused earlier is still this page's word: it goes with this write.
  const pending = memory.pending && !outdated;
  const touches = effect.checkpoint !== undefined && (!outdated || effect.newGame) || !!pending;
  if (effect.checkpoint !== undefined && touches) intent.checkpoint = effect.checkpoint === null ? null : meadowCheckpoint(effect.checkpoint);
  const newGame = !!effect.newGame || !!memory.pending?.newGame;
  const result = storeIntent(storage, intent, memory.n ?? 0, { newGame, checkpoint: touches });
  if (result.kind === 'stored') return { memory: { ...result.intent, n: result.n }, outdated: outdated && inRun };
  if (result.kind === 'newer') return { memory: { ...result.latest, seen: result.latest.seen || intent.seen }, outdated: inRun };
  // Storage took nothing: the page keeps its intent, and writes it whole with the next write storage takes.
  // (A counter it could not take back is ours: knowing it keeps this page from thinking another tab wrote.)
  const wanted = touches ? { newGame: newGame || !!memory.pending?.newGame } : memory.pending;
  return { memory: { ...intent, n: result.counter ?? memory.n ?? 0, pending: wanted || undefined }, outdated: outdated && inRun };
}

export function readResume(storage) {
  try {
    const level = storage.getItem(RESUME_KEY);
    return level === 'temple' || level === 'meadow' || level === 'shore' ? level : null;
  } catch { return null; }
}

export function writeResume(storage, level) {
  try {
    if (level === 'temple' || level === 'meadow' || level === 'shore') storage.setItem(RESUME_KEY, level);
    else storage.removeItem(RESUME_KEY);
    return true;
  } catch { return false; }
}
