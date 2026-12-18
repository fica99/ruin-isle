import { readCheckpoint } from '../sim.js';

// One save for the whole browser: the last write wins (two tabs at once is a known issue).
export const SAVE_KEY = 'ruin-isle.save', RESUME_KEY = 'ruin-isle.resume';
const OLD_COUNT_KEY = 'ruin-isle.save-n';         // a write counter of an earlier build: removed on the next write

const empty = () => ({ seen: false, checkpoint: null });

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
  return { seen: value.ftue === 'seen', checkpoint: meadowCheckpoint(value.checkpoint) };
}

/** What storage holds; a broken or foreign value, or storage that cannot be read, is no save. */
export function readSave(storage) {
  try {
    const saved = decode(storage.getItem(SAVE_KEY));
    // The old game started in the meadow, so its visitors can skip the intro.
    saved.seen ||= storage.getItem('ruin-isle.visited') === 'yes';
    return saved;
  } catch { return empty(); }
}

/** Writes the whole save { seen, checkpoint }. False when storage refuses (blocked, full, missing). */
export function writeSave(storage, { seen = false, checkpoint = null } = {}) {
  try {
    storage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ftue: seen ? 'seen' : undefined, checkpoint: meadowCheckpoint(checkpoint) ?? undefined }));
    storage.removeItem(OLD_COUNT_KEY);
    return true;
  } catch { return false; }
}

/**
 * The page's save after one save effect of the flow: what Continue restores. The page keeps its whole intent and
 * writes it whole; when storage refuses, the intent stays in memory (`pending`) and goes with the next write storage
 * takes, so a New Game's clear stays cleared and nothing older comes back from storage.
 */
export function commitSave(storage, memory, { seen, checkpoint } = {}) {
  // The first launch, once seen, stays seen.
  const intent = { seen: memory.seen || !!seen, checkpoint: checkpoint === undefined ? memory.checkpoint : checkpoint };
  intent.checkpoint = intent.checkpoint === null ? null : meadowCheckpoint(intent.checkpoint);
  return writeSave(storage, intent) ? intent : { ...intent, pending: true };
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
