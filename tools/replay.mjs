import { readFileSync } from 'node:fs';
import { replay } from '../src/lab/record.js';

try {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/replay.mjs FILE');
  const recording = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const result = replay(recording, { inspect: true });
  if (result.same) console.log('same');
  else {
    const [from, to] = result.firstDifference;
    console.log(from === to ? `First difference after call ${from}` : `First difference between call ${from} and ${to}`);
  }
  if (!result.same && recording.engine && recording.engine !== 'node' && !/\b(?:Chrome|Chromium)\//.test(recording.engine)) {
    console.log('Exact replay is only promised for Chromium/Chrome and node. This recording is from another engine.');
  }
  console.log('Faults');
  if (!result.faults.length) console.log('  none');
  for (const { rule, text, tick, enemy } of result.faults) console.log(`  ${rule}: ${text} — tick ${tick}, enemy ${enemy ?? '–'}`);
  if (!result.same || result.faults.length) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
