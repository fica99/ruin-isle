import assert from 'node:assert/strict';
import test from 'node:test';
import { createPace } from '../src/view/pace.js';

// Every screen rate, every kind of stamp jitter and of lost callback that came up so far, against an oracle that
// knows the true refresh of each callback. 180 Hz sits on the tie of rate / 72 = 2.5: like the pace it draws every second refresh.
// Random jitter stays under half a refresh with the rounding (±2 ms up to 120 Hz, ±1 ms above): beyond it no one can tell a
// late stamp from a lost callback. The pinned patterns go beyond it on purpose and are checked whole.
const RATES = [48, 50, 59.94, 60, 75, 90, 100, 120, 143, 144, 165, 180, 240];
const every = rate => Math.max(1, Math.round(rate / 72 - .05));
const PATTERNS = {
  240: [i => i % 22 < 17 ? -2 : 2, i => i % 10 < 4 ? -2 : 2],
  180: [i => i % 4 === 0 ? -2 : 2, i => i % 5 < 4 ? -2 : 2, i => i % 6 === 2 ? 2 : -2],
  144: [i => i % 5 < 2 ? -2 : 2],
  60: [i => [0, 6, 4, 7, 5, -2, -11, -12, -12, -12][i % 10] * .6, (i => { const s = [25, 25, 25, 25, 25, 8, 8, 9, 8, 9]; let o = 0; for (let k = 0; k <= i % 10; k++) o += s[k] - 50 / 3; return o; })]   // late for five, caught up in five
};
function random(seed) { return () => (seed = Math.imul(seed ^ seed >>> 15, seed | 1) + 0x6d2b79f5 | 0, ((seed ^ seed >>> 14) >>> 0) / 4294967296); }

/** One cell: true refreshes, stamps with jitter, omitted callbacks, a hitch; what the pace says against the truth. */
function cell({ rate, jitter, round, drop, hitch, change, seconds = 12, warm = 2 }) {
  const pace = createPace(), rnd = random(rate * 1000 + seconds);
  let start = 0, draws = 0, oracle = 0, target = -1, omitted = 0, missed0 = 0, last = -1, worstScale = 1, slow = false;
  let refresh = 0, time = 0, r = rate, measuring = false, counting = false, since = 0;
  const end = seconds * 1000;
  for (let j = 0; time < end; j++) {
    if (change && time >= change.at && r !== change.to) { r = change.to; since = time; }
    time += 1000 / r;
    refresh++;
    const settled = time >= warm * 1000 && (!change || time >= change.at + 2000);
    // Lost refreshes are sure a second after they happen: the count starts a second before the pictures do.
    if (!counting && time >= warm * 1000 - 1000 && (!change || time >= change.at + 1000)) { counting = true; omitted = 0; }
    if (settled && !measuring) { measuring = true; missed0 = pace.stats.missed; draws = oracle = 0; target = -1; }
    const gone = (drop === 'tenth' && j % 10 === 9) || (typeof drop === 'number' && rnd() < drop) || (hitch && time >= hitch && time < hitch + 150);
    if (gone) { if (counting) omitted++; continue; }
    let stamp = time + (jitter === 'pattern' ? 0 : jitter ? (rnd() - .5) * 2 * jitter : 0) + (typeof round === 'function' ? round(j) : 0);
    if (round) stamp = Math.round(stamp);
    stamp = Math.max(stamp, last);
    last = stamp;
    const f = pace.tick(stamp);
    if (!measuring) continue;
    draws += f.draw;
    const k = every(r);
    if (target < 0 || k === 1 || refresh >= target) { oracle++; target = target < 0 || refresh - target >= k ? refresh + k : target + k; }
    worstScale = Math.min(worstScale, pace.scale);
    slow ||= pace.slow;
  }
  for (let i = 0; i < r * 1.5; i++) { time += 1000 / r; pace.tick(time); }        // a quiet tail lets open counts settle
  return { draws, oracle, missed: pace.stats.missed - missed0, omitted, worstScale, slow, every: pace.every, want: every(r) };
}

test('across rates, jitter and lost callbacks: cadence, lost refreshes and resolution hold', () => {
  const cells = [], bad = [];
  for (const rate of RATES) {
    for (const jitter of rate > 120 ? [0, .5, 1] : [0, .5, 1, 2]) for (const round of [false, true]) for (const drop of [0, .01, .03, 'tenth']) cells.push({ rate, jitter, round, drop });
    for (const pattern of PATTERNS[rate] ?? []) cells.push({ rate, jitter: 'pattern', round: pattern });
    cells.push({ rate, jitter: 1, round: true, drop: 0, hitch: 6000 });
  }
  for (const [from, to] of [[60, 120], [120, 60], [144, 120], [240, 120], [60, 48]]) cells.push({ rate: from, jitter: 1, round: true, drop: 0, change: { at: 5000, to } });
  const worst = { draws: 0, missed: 0 };
  for (const c of cells) {
    const r = cell(c), name = JSON.stringify({ ...c, round: typeof c.round === 'function' ? 'pattern' : c.round });
    const drawError = Math.abs(r.draws - r.oracle) / r.oracle, missedError = r.missed - r.omitted;
    worst.draws = Math.max(worst.draws, drawError);
    worst.missed = Math.max(worst.missed, Math.abs(missedError));
    if (r.every !== r.want) bad.push(`${name}: every ${r.every}, want ${r.want}`);
    if (drawError > .01) bad.push(`${name}: ${r.draws} draws, oracle ${r.oracle}`);
    if (Math.abs(missedError) > 2) bad.push(`${name}: ${r.missed} missed, true ${r.omitted}`);
    if (!r.omitted && !c.hitch && !c.change && (r.worstScale < 1 || r.slow)) bad.push(`${name}: scale ${r.worstScale}, slow ${r.slow} with nothing lost`);
  }
  assert.deepEqual(bad, [], `${bad.length} of ${cells.length} cells fail; worst draw error ${(worst.draws * 100).toFixed(1)} %, worst missed error ${worst.missed}`);
});
