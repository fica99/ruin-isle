import { levelOf } from '../levels/index.js';
import { PLACES } from '../levels/meadow/land.js';
import { SPOTS } from '../levels/temple/land.js';
import { distance, rayDisc, touches } from '../enemies.js';
import { goalOf } from './places.js';

const hours = [12, 1.5, 3, 4.5, 6, 7.5, 9, 10.5];
const gap = n => `${n.toFixed(1)} m`;
const clock = h => h % 1 ? `${Math.floor(h)}:30` : `${h} o'clock`;
const point = (from, dx, dz, d) => ({ x: from.x + dx * d, z: from.z + dz * d });
const bearing = (x, z, yaw) => {
  const n = Math.round(Math.atan2(z * Math.sin(yaw) - x * Math.cos(yaw), x * Math.sin(yaw) + z * Math.cos(yaw)) / Math.PI * 6);
  return (n + 12) % 12 || 12;
};
const where = (a, b, yaw) => distance(a, b) < .05 ? 'under you' : `${clock(bearing(b.x - a.x, b.z - a.z, yaw))}, ${gap(distance(a, b))}`;
const behavior = {
  sleep: 'asleep', wake: 'waking', spawn: 'appearing', move: 'moving into range', tell: 'winding up',
  strike: 'attacking now', recover: 'recovering', flinch: 'staggered', tired: 'tired, open to attack', dizzy: 'dizzy after a crash'
};
const moves = { blob: 'hop', raider: 'slash', shade: 'slash', tusker: 'charge', sweep: 'low sweep', stones: 'falling stones', slam: 'slam', last: 'scripted final blow' };

function freeWay(run, yaw, h, far = 8) {
  const { hero, tuning, gates, solids } = run, ground = levelOf(run);
  // The same forward and right vectors are used by advance().
  const angle = yaw - h * Math.PI / 6, dx = Math.sin(angle), dz = Math.cos(angle);
  const r = tuning.hero.radius;
  let limit = ground.raycast(hero.x, hero.z, dx, dz, far, gates), reason = 'wall or gate';
  if (limit < far) limit = Math.max(0, limit - r);
  for (const solid of solids) {
    const d = rayDisc(hero.x, hero.z, dx, dz, far, solid, solid.r + r);
    if (d < limit) { limit = d; reason = solid.name ?? 'obstacle'; }
  }
  for (let d = Math.min(.1, limit); d > 0 && d <= limit; d = Math.min(d + .1, limit)) {
    const p = point(hero, dx, dz, d);
    if (ground.hole(p.x, p.z, run)) return { dx, dz, length: d, reason: 'hole' };
    if (ground.walk(p.x, p.z) + r > 1e-6) return { dx, dz, length: d, reason: 'edge' };
    if (d === limit) break;
  }
  return { dx, dz, length: limit, reason };
}

/** Seconds until a striking hero may walk again. */
function lockOf({ hero, tuning, cards }) {
  if (hero.state !== 'strike') return 0;
  const [windup, active, recovery] = (cards.includes('quick') ? tuning.sword.quick : tuning.sword.times)[hero.strikeIndex];
  // Recovery may already be walked out of.
  return Math.max(0, windup + active - hero.stateTick) / 60;
}

function escape(run, mark, yaw, ways, marks) {
  if (mark.forced) return 'scripted; no dodge';
  if (mark.low) return 'jump over it';
  const { hero, tuning } = run, radius = tuning.hero.radius;
  let best = Infinity, hour;
  for (const h of hours) {
    const { dx, dz, length } = ways.get(h);
    for (let d = .1; d < Math.min(length, best); d += .1) {
      if (marks.some(m => !m.low && touches(m, point(hero, dx, dz, d), radius))) continue;
      best = d;
      hour = h;
      break;
    }
  }
  if (!hour) return 'no clear walk within 8 m';
  // A strike holds the hero until its end: the walk starts after that, and in seconds, since `do` counts seconds.
  const locked = lockOf(run), walk = best / tuning.hero.speed + .1;
  const late = locked + walk > (mark.due - run.tick) / 60;
  return `${locked ? `locked ${locked.toFixed(2)} s, then ` : ''}walk ${gap(best)} (about ${walk.toFixed(1)} s) toward ${clock(hour)}${late ? ' (too late to walk: dash or take it)' : ''}`;
}

function storyText(run, yaw) {
  const { story, hero } = run, lines = [];
  if (story.mirrors && run.stepName === 'puzzle' && !story.solved) {
    const { points, fed } = story.beam;
    const sockets = [
      ['Mirror A', PLACES.mirrorA], ['Mirror B', PLACES.mirrorB], ['the gate eye', PLACES.eye]
    ];
    const route = points.slice(1).map((p, i) => sockets.find(([, s]) => distance(p, s) < .01)?.[0]
      ?? `a dead end (from last point toward ${clock(bearing(p.x - points[i].x, p.z - points[i].z, yaw))})`);
    lines.push(`Mirrors (strike to turn): A ${where(hero, PLACES.mirrorA, yaw)}${fed.A ? ', lit' : ''}; B ${where(hero, PLACES.mirrorB, yaw)}${fed.B ? ', lit' : ''}. Light: source -> ${route.join(' -> ') || 'stops'}.`);
  }
  if (story.chests) {
    const chests = [[story.chests.small, PLACES.chest, 'Small chest'], [story.chests.big, PLACES.bigChest, 'Large chest']];
    for (const [state, place, name] of chests) {
      if (state === 'rising' || state === 'shut' && (run.stepName !== 'grass' || distance(hero, place) <= 8)) {
        lines.push(`${name} ${state}, ${where(hero, place, yaw)}`);
      }
    }
  }
  if (Object.keys(run.gates).length) {
    const gates = Object.entries(run.gates).map(([name, state]) => `${name} ${state}`);
    lines.push(`Gates: ${gates.join(', ')}`);
  }
  if (run.stepName === 'climb' || run.stepName === 'fight') {
    lines.push(`Crumbling edge: ${where(hero, { x: hero.x, z: story.crumble }, yaw)}${story.crumbling ? '' : ', still intact'}.`);
  }
  if (run.stepName === 'terrace' && story.fires) {
    lines.push(`Fires: ${story.fires.map((lit, i) => `${i + 1} ${lit ? 'lit, ' + where(hero, SPOTS.fires[i], yaw) : 'out'}`).join('; ')}.`);
  }
  return lines;
}

export function describe(run, { yaw = 0, state = 'playing', screen = {} } = {}) {
  if (!run) return `State: ${state}`;
  const { hero, tick, pace } = run;
  const time = n => `${(n / 60).toFixed(2)} s`;
  const title = `${run.level} / ${run.stepName} | ${time(tick)} game time (tick ${tick}) | ${state}${run.status === 'down' ? ', hero down' : ''}${screen.scene ? ', ' + screen.scene + ' scene' : ''}`;
  const hearts = levelOf(run).rules.hearts ? `${hero.hearts}/${hero.maxHearts} hearts, ` : '';
  const action = hero.state === 'move' ? 'free to move' : hero.state === 'strike' ? `striking (${hero.strikePhase})` : hero.state;
  const heroLine = `Hero: ${hearts}${hero.air ? 'in the air' : 'on the ground'}, ${action}, body faces ${clock(bearing(hero.fx, hero.fz, yaw))} (forward walks to 12). Dash ${hero.dashCooldown ? 'in ' + time(hero.dashCooldown) : 'ready'}.${hero.immune ? ' Immune for ' + time(hero.immune) + '.' : ''}`;
  const goal = goalOf(run), lines = [title, heroLine, goal ? `Next: ${goal.name}, ${where(hero, goal, yaw)}. ${goal.do ?? ''}`.trimEnd() : 'Next: no active goal.'];
  if (pace !== 1) lines.push(`Slow time: ${Math.round(pace * 100)}% speed. Warning times below use game ticks.`);
  if (run.freeze) lines.push(`Hit stop: ${run.freeze} frames before game ticks resume.`);
  const ways = new Map(hours.map(h => [h, freeWay(run, yaw, h)]));
  const marks = run.marks.filter(m => !m.done).flatMap(m => {
    const tusker = m.kind === 'line' && run.enemies.find(e => e.id === m.enemyId && e.type === 'tusker' && e.state === 'strike');
    // The part behind the tusker has already passed.
    if (tusker?.castHit) return [];               // a charge hits once
    if (tusker) return [{ ...m, x: tusker.x, z: tusker.z, length: Math.max(0, m.length - tusker.chargeTravel), charging: true }];
    return m.due >= tick ? [m] : [];
  }).sort((a, b) => a.due - b.due || a.id - b.id);
  const enemies = run.enemies.filter(e => e.state !== 'dead').sort((a, b) => distance(hero, a) - distance(hero, b) || a.id - b.id);
  const foes = enemies.map(e => {
    const warnings = marks.filter(m => m.enemyId === e.id).map(m => {
      const inside = touches(m, hero, run.tuning.hero.radius);
      const shape = m.kind === 'sector' ? 'fan' : m.kind;
      const at = e.type === 'blob' ? 'where it lands' : 'at';
      const when = m.charging ? 'charging now' : `lands in ${time(m.due - tick)}`;
      return `${shape} ${at} ${where(hero, m, yaw)} ${when}: ${inside ? 'YOU ARE IN IT; ' + escape(run, m, yaw, ways, marks) : 'you are outside'}`;
    });
    const reach = distance(hero, e) <= run.tuning.sword.reach + e.radius ? ', in sword reach' : '';
    return `#${e.id} ${e.type}, ${where(hero, e, yaw)}${reach}, ${e.hp} HP, ${behavior[e.state] ?? e.state}${e.move || e.state === 'tell' ? ' (' + (moves[e.move ?? e.type] ?? e.move ?? e.type) + ')' : ''}${warnings.length ? ' - ' + warnings.join(' | ') : ''}`;
  });
  const paths = [...ways].map(([h, w]) => `${clock(h).replace(" o'clock", '')} ${gap(w.length)}${w.length < 8 ? ' to ' + w.reason : '+'}`);
  const story = storyText(run, yaw);
  const shown = ['Screen:', ...[screen.headings, screen.hints, screen.buttons, screen.boss].flat().filter(Boolean)];
  const available = Math.max(1, 25 - lines.length - 1 - story.length - shown.length);
  if (foes.length > available) {
    lines.push(...foes.slice(0, available - 1), `${foes.length - available + 1} more enemies. Use state enemies for details.`);
  } else lines.push(...foes.length ? foes : ['No enemies.']);
  return [...lines, `Ways to walk (clock): ${paths.join(', ')}`, ...story, ...shown].join('\n');
}
