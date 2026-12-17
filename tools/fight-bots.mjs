// Plays the court and the Warden with simple strategies and prints how often each one wins.
// node tools/fight-bots.mjs src [seeds] [tuning overrides as JSON] [bot,bot]
import { pathToFileURL } from 'node:url'; import { resolve } from 'node:path';
const dir = pathToFileURL(resolve(process.argv[2]) + '/').href, seeds = +(process.argv[3] ?? 60);
const { createRun, step, choose } = await import(dir + 'sim.js'), { TUNING } = await import(dir + 'tuning.js');
const { distance, facingToward, touches } = await import(dir + 'enemies.js'), { PLACES } = await import(dir + 'world.js');
const over = process.argv[4] ? JSON.parse(process.argv[4]) : {}, tuning = structuredClone(TUNING);
for (const [k, v] of Object.entries(over)) { const p = k.split('.'), last = p.pop(); p.reduce((o, n) => o[n], tuning)[last] = v; }
const near = run => run.enemies.filter(e => !['dead', 'spawn', 'wake'].includes(e.state)).sort((a, b) => distance(a, run.hero) - distance(b, run.hero))[0];
const to = (h, e) => { const { fx, fz } = facingToward(h, e); return { x: fx, z: fz }; };
const orbit = (run, pull) => { const e = near(run); if (!e) return {}; const d = to(run.hero, e), k = distance(run.hero, e) > 2 ? 1 : pull; return { x: -d.z + d.x * k, z: d.x + d.z * k }; };
const open = e => ['recover', 'dizzy', 'tired', 'flinch'].includes(e.state);
const careful = (wait, dashes) => (run, i) => {
  const h = run.hero;
  const danger = run.marks.filter(m => !m.done && m.t >= wait && touches(m, h, .5));
  if (danger.length) {
    const m = danger[0]; let best, score = -1e9;
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8, p = { x: h.x + Math.sin(a) * 2.2, z: h.z + Math.cos(a) * 2.2 };
      let s = 0; for (const q of run.marks) if (!q.done && touches(q, p, .5)) s -= 10; s += m.kind === 'line' ? Math.abs((p.x - m.x) * m.fz - (p.z - m.z) * m.fx) : distance(m, p) * (m.kind === 'sector' ? 1 : 1);
      const e = near(run); if (Math.hypot(p.x, p.z + 23) > 12.3) s -= 20; for (const q of [[-7, -16.6], [7, -16.6], [-7, -29.4], [7, -29.4]]) if (Math.hypot(p.x - q[0], p.z - q[1]) < 1.5) s -= 5;
      if (s > score) { score = s; best = a; } }
    return { x: Math.sin(best), z: Math.cos(best), dash: dashes && i % 2 === 0 && m.total - m.t < 22 };
  }
  const live = run.enemies.filter(e => !['dead', 'spawn', 'wake'].includes(e.state)).sort((a, b) => distance(a, h) - distance(b, h));
  const target = live.find(e => open(e) && distance(e, h) < 5) ?? live[0];
  if (!target) return {};
  const gap = distance(h, target), soft = target.type === 'blob';
  if (open(target) || soft) {
    const d = to(h, target), inside = run.marks.some(m => !m.done && touches(m, { x: h.x + d.x * .5, z: h.z + d.z * .5 }, .4));
    return { ...(inside || gap < 1.3 ? { x: d.x * .01, z: d.z * .01 } : d), strike: i % 6 === 0 && gap < 2.5 };
  }
  return gap < 3.2 ? { x: -to(h, target).x * .6, z: -to(h, target).z * .6 } : gap > 4 ? to(h, target) : {};
};
const only = process.argv[5]?.split(',');
export const BOTS = {
  stand: (run, i) => ({ strike: i % 6 === 0 }),
  chase: (run, i) => ({ ...(near(run) ? to(run.hero, near(run)) : {}), strike: i % 6 === 0 }),
  spam: (run, i) => ({ ...(near(run) ? to(run.hero, near(run)) : {}), strike: i % 6 === 0, dash: i % 6 === 0 }),
  standDash: (run, i) => ({ strike: i % 6 === 0, dash: i % 6 === 3 }),
  circle: (run, i) => ({ x: Math.cos(i / 53), z: Math.sin(i / 53), strike: i % 6 === 0 }),
  circle25: (run, i) => ({ x: Math.cos(i / 25), z: Math.sin(i / 25), strike: i % 6 === 0 }),
  orbit: (run, i) => ({ ...orbit(run, .28), strike: i % 6 === 0 }),
  orbitDash: (run, i) => ({ ...orbit(run, .28), strike: i % 6 === 0, dash: i % 6 === 0 }),
  carefulWalk: careful(21, false), careful: careful(21, true), slow: careful(27, true)
};
for (const stage of ['court', 'warden']) for (const [name, bot] of Object.entries(BOTS)) { if (only && !only.includes(name)) continue;
  let wins = 0, t = 0, hits = 0; const left = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const run = createRun({ seed, step: stage, tuning }); let i = 0;
    const done = () => run.status === 'down' || (stage === 'court' ? ['rising', 'shut', 'open'].includes(run.chests.big) : run.stepName === 'end');
    for (; i < 10800 && !done(); i++) step(run, bot(run, i));
    if (done() && run.status !== 'down') { wins++; t += i / 60; left.push(run.hero.hearts); }
    hits += run.stats.hitsTaken;
  }
  console.log(stage.padEnd(7), name.padEnd(12), `${String(wins).padStart(3)}/${seeds}`, 'win time', wins ? (t / wins).toFixed(1) : '-', 'hits/run', (hits / seeds).toFixed(1));
}
