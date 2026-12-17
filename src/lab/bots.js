import { seeded } from '../cards.js';
import { clearRay, distance, touches } from '../enemies.js';
import { groundOf } from '../levels/ground.js';
import { goalOf } from './places.js';

const open = ['recover', 'dizzy', 'tired', 'flinch'];
const reaction = 13;
const directions = Array.from({ length: 16 }, (_, i) => ({ x: Math.cos(i * Math.PI / 8), z: Math.sin(i * Math.PI / 8) }));

export function newMemory(seed = 1) {
  return { random: seed >>> 0, calls: 0, noticed: {}, misses: 0, inGap: false, look: 0 };
}

function draw(memory) {
  const value = seeded(memory.random, 0)();
  // Keep the generator's next starting state in JSON so a restored bot makes the same mistakes.
  memory.random = (memory.random + 0x9e3779b9) >>> 0;
  return value;
}

function toward(a, b, speed = 1) {
  const gap = distance(a, b);
  return gap < .025 ? {} : { x: (b.x - a.x) * speed / gap, z: (b.z - a.z) * speed / gap };
}

function nearest(run, careful) {
  let target, best = Infinity;
  for (const e of run.enemies) {
    const gap = distance(run.hero, e);
    if (e.state === 'dead' || e.state === 'sleep' && gap >= run.tuning.enemy.notice) continue;
    const score = gap - (careful && open.includes(e.state) ? 1 : 0) + (e.state === 'spawn' ? 3 : 0);
    if (score < best) {
      best = score;
      target = e;
    }
  }
  return target;
}

function marksSeen(run, memory, style) {
  const noticed = {};
  for (const mark of run.marks) {
    if (mark.done) continue;
    noticed[mark.cast] = memory.noticed[mark.cast] ?? (style === 'clumsy'
      ? draw(memory) < .25 ? -1 : 19 + Math.floor(draw(memory) * 12)
      : reaction);
  }
  memory.noticed = noticed;
  return run.marks.filter(mark => !mark.done && !mark.forced && noticed[mark.cast] >= 0 && mark.t >= noticed[mark.cast]);
}

function dodge(run, marks, memory) {
  const { hero, tuning, gates, solids } = run;
  const ground = groundOf(run), radius = tuning.hero.radius + .075;
  const danger = marks.filter(mark => touches(mark, hero, radius));
  if (!danger.length) {
    delete memory.dodge;
    return null;
  }
  if (danger.every(mark => mark.low)) {
    const left = Math.min(...danger.map(mark => mark.total - mark.t));
    return { jump: !hero.air && left <= Math.floor(tuning.jump.air * .4) };
  }
  const left = Math.min(...danger.map(mark => Math.max(1, mark.total - mark.t)));
  const key = danger.map(mark => mark.id).join(',');
  if (memory.dodge?.key === key && memory.dodge.until >= run.tick) return memory.dodge.order;
  const dashReady = hero.dashCooldown <= 1 && !hero.air && !run.buttons.dash;
  const speed = tuning.hero.speed / 60;
  let best = null, steps = Infinity;
  for (const dash of dashReady ? [false, true] : [false]) {
    for (const direction of directions) {
      const point = { x: hero.x, z: hero.z };
      for (let t = 1; t <= Math.min(left, steps); t++) {
        const walk = speed * Math.min((hero.ramp + t - .5) / tuning.hero.ramp, 1);
        const stride = dash && t <= tuning.dash.time ? tuning.dash.distance / tuning.dash.time : walk;
        ground.slide(point, direction.x * stride, direction.z * stride, tuning.hero.radius, gates, solids);
        if (ground.hole(point.x, point.z, run)) break;
        if (dash && t < tuning.dash.time) continue;
        if (marks.some(mark => !mark.low && touches(mark, point, radius))) continue;
        // Save the dash if a walk gets clear with time to spare.
        if (t < steps) {
          steps = t;
          best = { ...direction, dash };
        }
        break;
      }
    }
    if (best && steps <= left - 3) break;
  }
  if (!best) return {};
  const order = { x: best.x, z: best.z };
  memory.dodge = { key, until: run.tick + 6, order };
  return best;
}

function rush(run, enemy, memory, style) {
  const { hero, tuning } = run, gap = distance(hero, enemy);
  const move = toward(hero, enemy), reach = tuning.sword.reach + enemy.radius + (run.cards.includes('edge') ? tuning.cards.edgeReach : 0);
  const pulse = run.tick % 6 === 0 && memory.pulseAt !== run.tick;
  if (pulse) memory.pulseAt = run.tick;
  if (style === 'masher') return { ...move, strike: pulse };
  if (style === 'dasher') return { ...move, strike: pulse, dash: pulse };
  if (style === 'circler') {
    const { x = 0, z = 0 } = move;
    if (gap < reach - .1 && pulse) return { ...move, strike: true };
    if (gap < reach + .4) return { x: z + x * .45, z: -x + z * .45 };
  }
  return { ...move, strike: pulse && gap < reach };
}

function fight(run, enemy, memory, style) {
  const { hero, tuning } = run;
  const careful = style === 'careful';
  const marks = careful || style === 'clumsy' ? marksSeen(run, memory, style) : [];
  const evade = marks.length && dodge(run, marks, memory);
  if (evade) return evade;
  if (enemy.type === 'shadow' && (careful || style === 'clumsy')) {
    // Give the large marks space on all sides and let the scripted duel finish.
    return marks.length ? {} : toward(hero, { x: 51, z: -140 }, .9);
  }
  if (!careful) {
    if (style === 'clumsy' && memory.calls % 31 === 0 && draw(memory) < .35) memory.look = 6 + Math.floor(draw(memory) * 12);
    if (style === 'clumsy' && memory.look > 0) {
      memory.look--;
      return {};
    }
    return rush(run, enemy, memory, style);
  }
  const gap = distance(hero, enemy), reach = tuning.sword.reach + enemy.radius + (run.cards.includes('edge') ? tuning.cards.edgeReach : 0);
  const attack = open.includes(enemy.state) && gap < reach + .15 && clearRay(run, hero, enemy);
  const approach = marks.some(mark => !mark.low && touches(mark, enemy, .4)) ? {} : toward(hero, enemy);
  if (attack) return { ...toward(hero, enemy), strike: !run.buttons.strike && !hero.air };
  if (marks.length && marks.some(mark => mark.kind === 'line' && mark.t >= mark.total)) return {};
  return gap < reach - .48 && !attack ? {} : approach;
}

function follow(run, memory, style) {
  const { hero } = run, target = goalOf(run);
  if (!target) return {};
  if (style === 'careful' && run.level === 'temple' && run.stepName === 'climb') {
    if (memory.landings === undefined) {
      memory.landings = 0;
      memory.look = 180;
    }
    const landed = [-48, -92.5, -104].filter(z => hero.z <= z).length;
    if (landed > memory.landings && !hero.air) {
      memory.landings = landed;
      memory.look = 108;
    }
  }
  if (style === 'clumsy' && memory.calls % 131 === 1 && draw(memory) < .48) memory.look = 18 + Math.floor(draw(memory) * 32);
  if (memory.look > 0) {
    memory.look--;
    return {};
  }
  if (target.do === 'jump') {
    if (style === 'clumsy' && memory.misses < 2) {
      if (hero.state === 'fallen' && !memory.inGap) {
        memory.inGap = true;
        memory.misses++;
      } else if (hero.state !== 'fallen') memory.inGap = false;
      return { z: -1 };
    }
    return { ...toward(hero, target), jump: !hero.air };
  }
  if (target.do === 'strike' && distance(hero, target) < .38) {
    return { z: -1, strike: hero.state === 'move' && !run.buttons.strike };
  }
  return toward(hero, target, style === 'clumsy' ? .86 : 1);
}

function player(style, walks) {
  return (run, memory) => {
    if (run.status === 'choosing') {
      const preferred = ['edge', 'quick', 'ember', 'wind', 'heart', 'storm'].find(id => run.offer.includes(id));
      return { choose: style === 'clumsy' ? Math.floor(draw(memory) * run.offer.length) : run.offer.indexOf(preferred) };
    }
    memory.calls++;
    let order = {};
    if (run.status === 'play' && style !== 'idle') {
      const enemy = nearest(run, style === 'careful');
      if (enemy) order = fight(run, enemy, memory, style);
      else if (walks) order = follow(run, memory, style);
    }
    const { x = 0, z = 0, strike = false, dash = false, jump = false } = order;
    return { x, z, strike, dash, jump };
  };
}

const names = ['idle', 'masher', 'chaser', 'circler', 'dasher', 'clumsy', 'careful'];
export const BOTS = Object.fromEntries(names.map(name => [name, player(name, false)]));
BOTS.walker = player('careful', true);

export function travel(name) {
  if (!Object.hasOwn(BOTS, name)) throw new Error(`Unknown bot ${name}`);
  return name === 'walker' ? BOTS.walker : player(name, true);
}
