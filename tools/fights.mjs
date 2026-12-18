import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { BOTS, BOT_NAMES } from '../src/lab/bots.js';
import { FIGHTS, limitsOf, playFight, playLevel } from '../src/lab/fights.js';
import { LEVELS } from '../src/levels/index.js';

const travelling = BOT_NAMES.filter(name => name !== 'idle');
const usage = 'node tools/fights.mjs [--seeds 20] [--fight fight-or-level,...] [--bot name,...] [--levels] [--json FILE] [--quick]';

function options(args) {
  const opts = { seedCount: 20, fights: Object.keys(FIGHTS), bots: BOT_NAMES };
  let selected, allLevels = false, levelBots;
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === '--quick') opts.quick = true;
    else if (key === '--levels') allLevels = true;
    else if (['--seeds', '--fight', '--bot', '--json'].includes(key)) {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${key}`);
      if (key === '--seeds') {
        opts.seedCount = Number(value);
        if (!Number.isSafeInteger(opts.seedCount) || opts.seedCount < 1) throw new Error('Seed count must be a positive integer');
        opts.explicitSeeds = true;
      } else if (key === '--json') opts.file = value;
      else {
        const table = key === '--fight' ? { ...FIGHTS, ...LEVELS } : BOTS;
        const names = [...new Set(value.split(','))];
        for (const name of names) if (!Object.hasOwn(table, name)) throw new Error(`Unknown ${key.slice(2)} ${name}`);
        if (key === '--fight') selected = names;
        else opts.bots = levelBots = names;
      }
    } else throw new Error(`Unknown option ${key}`);
  }
  if (selected) opts.fights = selected.filter(name => Object.hasOwn(FIGHTS, name));
  opts.levels = selected?.filter(name => Object.hasOwn(LEVELS, name)) ?? [];
  if ((!selected && !levelBots) || allLevels) opts.levels = Object.keys(LEVELS);
  opts.levelBots = levelBots ?? travelling;
  if (opts.quick && !opts.explicitSeeds) opts.seedCount = 3;
  return opts;
}

const measure = values => {
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return { median: sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    min: sorted[0], max: sorted.at(-1) };
};
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const fmt = n => n.toFixed(1);
const span = ({ median, min, max }) => `${fmt(median)} [${fmt(min)}–${fmt(max)}]`;
const seeds = n => Array.from({ length: n }, (_, i) => i + 1);

function runFights(opts, numbers) {
  const fights = [], levels = [], faults = [], limits = [], seen = {}, missing = [];
  function store(result, scenario, bot, seed) {
    for (const fault of result.faults) faults.push({ scenario, bot, seed, ...fault });
    for (const [key, hits] of Object.entries(result.seen ?? {})) seen[key] = (seen[key] ?? 0) + hits;
  }

  for (const name of opts.fights) {
    for (const bot of opts.bots) {
      const runs = numbers.map(seed => {
        const r = playFight(name, bot, seed);
        store(r, name, bot, seed);
        limits.push(...limitsOf(name, bot, seed, r));
        return { seed, ...r };
      });
      fights.push({ name, bot, runs });
    }
  }

  for (const level of opts.levels) {
    for (const bot of opts.levelBots) {
      const runs = numbers.map(seed => {
        const r = playLevel(level, bot, seed);
        store(r, level, bot, seed);
        limits.push(...limitsOf(level, bot, seed, r));
        return { seed, ...r };
      });
      levels.push({ level, bot, runs });
    }
  }
  return { seedCount: opts.seedCount, fights, levels, seen, missing, faults, limits };
}

function summarize(report) {
  const coverage = new Map();
  for (const row of report.fights) {
    const { name, runs } = row;
    row.wins = runs.filter(r => r.won).length;
    row.seconds = measure(runs.map(r => r.seconds));
    for (const key of ['taken', 'given', 'threat']) row[key] = mean(runs.map(r => r[key]));
    if (!coverage.has(name)) coverage.set(name, new Set());
    for (const r of runs) for (const key of Object.keys(r.seen)) coverage.get(name).add(key);
  }
  for (const [scenario, seen] of coverage) for (const move of FIGHTS[scenario].seen ?? []) {
    if (!seen.has(move)) report.missing.push({ scenario, move });
  }
  for (const row of report.levels) {
    row.wins = row.runs.filter(r => r.won).length;
    row.total = measure(row.runs.map(r => r.seconds));
    row.beats = Object.fromEntries(LEVELS[row.level].steps.map(step => [step, measure(row.runs.map(r => r.beats[step]))]));
  }
  return report;
}

function runWorker(opts, numbers) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { opts, numbers } });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => {
      if (code) reject(new Error(`Fight worker exited with code ${code}`));
    });
  });
}

async function runMatrix(opts) {
  const numbers = seeds(opts.seedCount), work = opts.seedCount * (opts.fights.length * opts.bots.length + opts.levels.length * opts.levelBots.length);
  const lanes = work < 1000 ? 1 : Math.min(4, numbers.length, availableParallelism());
  if (lanes < 2) return summarize(runFights(opts, numbers));
  // Run distinct seeds on each thread and restore seed order before counting coverage.
  const groups = Array.from({ length: lanes }, (_, i) => numbers.slice(
    Math.floor(i * numbers.length / lanes), Math.floor((i + 1) * numbers.length / lanes)));
  const [report, ...rest] = await Promise.all(groups.map(group => runWorker(opts, group)));
  for (const other of rest) {
    for (const key of ['fights', 'levels']) report[key].forEach((row, i) => row.runs.push(...other[key][i].runs));
    report.faults.push(...other.faults);
    report.limits.push(...other.limits);
    for (const [key, count] of Object.entries(other.seen)) report.seen[key] = (report.seen[key] ?? 0) + count;
  }
  return summarize(report);
}

function print(report) {
  const { seedCount, fights, levels, seen, missing, faults, limits } = report;
  console.log('Fight              Bot       Wins   Seconds   Taken   Given   Threat');
  for (const row of fights) console.log(`${row.name.padEnd(19)}${row.bot.padEnd(10)}${`${row.wins}/${seedCount}`.padStart(6)}${fmt(row.seconds.median).padStart(10)}${fmt(row.taken).padStart(8)}${fmt(row.given).padStart(8)}${`${fmt(row.threat * 100)}%`.padStart(9)}`);
  if (levels.length) console.log('\nBeats in seconds, median [min–max]');
  for (const row of levels) {
    const cells = Object.entries(row.beats).map(([name, time]) => `${name} ${span(time)}`);
    console.log(`${row.level.padEnd(7)} ${row.bot.padEnd(8)} ${row.wins}/${seedCount}  ${cells.join('  ')}  total ${span(row.total)}`);
  }
  console.log('\nMoves seen');
  for (const [key, count] of Object.entries(seen).sort()) if (!key.includes('>')) console.log(`  ${key} ${count}`);
  for (const { scenario, move } of missing) console.log(`  UNSEEN ${scenario} ${move}`);
  console.log('\nFaults');
  const groups = new Map();
  for (const entry of faults) {
    const key = `${entry.rule}: ${entry.text} — ${entry.scenario}, ${entry.bot}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  if (!groups.size) console.log('  none');
  for (const [key, group] of [...groups].sort()) {
    const { seed, tick, enemy } = group[0];
    console.log(`  ${key} (${group.length}) — seed ${seed}, tick ${tick}, enemy ${enemy ?? '–'}`);
  }
  console.log('\nLimits');
  if (!limits.length) console.log('  all checked limits held');
  for (const { scenario, bot, seed, tick, text } of limits) console.log(`  FAIL ${text} — ${scenario}, ${bot}, seed ${seed}, tick ${tick}`);
  const known = fights.find(row => row.name === 'story-warden' && row.bot === 'masher');
  console.log(`  KNOWN meadow Warden can fall to mashing${known ? ` (${known.wins}/${seedCount} here)` : ''} — docs/known-issues.md, rule 1`);
}

async function main() {
  if (process.argv.includes('--help')) console.log(usage);
  else {
    const opts = options(process.argv.slice(2)), report = await runMatrix(opts);
    print(report);
    if (opts.file) writeFileSync(opts.file, JSON.stringify(report, null, 2) + '\n');
    if (report.faults.length || report.missing.length || report.limits.length) process.exitCode = 1;
  }
}

if (!isMainThread) parentPort.postMessage(runFights(workerData.opts, workerData.numbers));
else await main().catch(error => {
  console.error(error.message);
  console.error(usage);
  process.exitCode = 1;
});
