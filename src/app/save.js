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

export function writeSave(storage, { seen, checkpoint } = {}, known = 0) {
  try {
    const saved = load(storage);
    if (checkpoint !== undefined && saved.n > known) return false;
    if (seen !== undefined) saved.seen = !!seen;
    if (checkpoint !== undefined) saved.checkpoint = meadowCheckpoint(checkpoint);
    // The counter first: a tab that hears the save change reads the new count with it.
    storage.setItem(COUNT_KEY, String(saved.n >= LAST ? 1 : saved.n + 1));
    storage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: saved.seen ? 'seen' : undefined, checkpoint: saved.checkpoint ?? undefined }));
    return true;
  } catch { return false; }
}

export function readResume(storage) {
  try {
    const level = storage.getItem(RESUME_KEY);
    return level === 'temple' || level === 'meadow' ? level : null;
  } catch { return null; }
}

export function writeResume(storage, level) {
  try {
    if (level === 'temple' || level === 'meadow') storage.setItem(RESUME_KEY, level);
    else storage.removeItem(RESUME_KEY);
    return true;
  } catch { return false; }
}
