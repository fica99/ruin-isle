import { readCheckpoint } from '../sim.js';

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

/**
 * One write of the save from a run, and what it means for that run. `outdated`: another tab saved a newer revision
 * while this run played; such a run's checkpoints (and its clearing of one) are dropped and nothing is written for
 * them, so no counter rises. Returns { written, latest (the save to adopt, or null), outdated }.
 */
export function storeSave(storage, effect, known, outdated = false) {
  if (outdated) {
    const { checkpoint, ...rest } = effect;
    effect = rest;
  }
  // Nothing left to write: still hand back what storage holds, so the run's flow sees the newer checkpoint.
  if (effect.seen === undefined && effect.checkpoint === undefined) return { written: false, latest: readSave(storage), outdated };
  const written = writeSave(storage, effect, known.n), latest = readSave(storage);
  // Our own write raised the counter: adopt it without suspicion. A refusal means another tab saved meanwhile.
  if (written) return { written, latest, outdated };
  if (latest.n > known.n) return { written, latest, outdated: outdated || effect.checkpoint !== undefined };
  return { written, latest: null, outdated };
}

/**
 * The page's memory of the save after one write of the flow: what main.js keeps and what Continue restores.
 * { outdated, inRun } tell whether this run is behind another tab's save and whether a run is going on.
 * Returns { memory, outdated }. Storage that refuses everything (blocked, full) leaves the progress in memory only.
 */
export function commitSave(storage, memory, effect, { outdated = false, inRun = false } = {}) {
  // A 'seen' kept only in memory while storage refused goes along with the next write that storage takes.
  if (memory.seen && effect.seen === undefined) effect = { ...effect, seen: true };
  const result = storeSave(storage, effect, memory, outdated);
  const latest = result.latest;
  if (result.written) return { memory: latest, outdated: result.outdated && inRun };
  // Another tab's revision is newer than ours: it is the save now, whatever this run wanted.
  if (latest && latest.n > memory.n) return { memory: latest, outdated: result.outdated && inRun };
  if (outdated) return { memory, outdated: inRun };
  // Nobody else wrote and storage took nothing: keep the progress in this page.
  const kept = { ...memory };
  if (effect.seen !== undefined) kept.seen = effect.seen;
  if (effect.checkpoint !== undefined) kept.checkpoint = effect.checkpoint;
  return { memory: kept, outdated: false };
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
