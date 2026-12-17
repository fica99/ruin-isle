// The moving bot circles its current target, closes to spark range, and steers around
// nearby bodies. It prefers a closer orbit with Star Ring. It commits to a walking
// dodge 0.25–0.35 s after seeing a tell. In 20% of dodges (second argument, a guess) it
// ignores which side of the line it stands on. For circles it keeps its orbit if already
// heading away from the marker. It dashes to escape when squeezed, or to leave a
// fire trail in the path of a pursuer.
// It uses eight keyboard directions and reads current positions and visible tells.
// Pickers share the same seeds. Each picks randomly unless its preferred card is offered.
import { performance } from 'node:perf_hooks'
import { createRun, choose, step, DT } from './src/sim.js'
import { CARDS } from './src/upgrades.js'

const sampleSize = Number(process.argv[2] ?? 200)
const misreads = Number(process.argv[3] ?? 0.2)
const waves = [0, 1, 2, 3, 4]
const idle = { x: 0, z: 0, dash: false }
const sources = ['spark', 'sparks', 'stars', 'thunder', 'fire']

function randomStream(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function room(hero, x, z, radius, distance) {
  return radius - Math.hypot(hero.x + x * distance, hero.z + z * distance)
}

function move(run, bot) {
  const { hero, enemies, threat, tick, tuning: t } = run
  if (threat && threat.id !== bot.tell) {
    bot.tell = threat.id
    bot.reactAt = tick + Math.round((0.25 + bot.random() * 0.1) / DT)
    bot.dodge = null
  }
  if (!threat) bot.dodge = null
  if (bot.dodge || tick >= bot.nextMove || (threat && tick >= bot.reactAt)) {
    bot.nextMove = tick + 9
    let target = null
    let distance = Infinity
    let repelX = 0
    let repelZ = 0
    let pressure = 0
    for (const enemy of enemies) {
      const x = enemy.x - hero.x
      const z = enemy.z - hero.z
      const length = Math.hypot(x, z)
      if (length < distance) {
        target = enemy
        distance = length
      }
      const gap = length - enemy.radius - t.heroRadius
      if (length && gap < 2.1 && enemy.state !== 'dizzy' && enemy.state !== 'recover') {
        const weight = (2.1 - gap) / 2.1
        repelX -= x / length * weight
        repelZ -= z / length * weight
        pressure += weight
      }
    }

    let x = -hero.x
    let z = -hero.z
    if (target && distance) {
      const dx = (target.x - hero.x) / distance
      const dz = (target.z - hero.z) / distance
      const orbit = target.type === 'boss' ? 5 : run.cards.stars ? 2.5 : 4.2
      const pull = Math.max(-1, Math.min(2.4, (distance - orbit) * 0.5))
      if (room(hero, -dz * bot.side, dx * bot.side, t.islandRadius, 2) < -0.4 &&
          room(hero, dz * bot.side, -dx * bot.side, t.islandRadius, 2) > 0.5) bot.side *= -1
      x = dx * pull - dz * bot.side + repelX * 1.15
      z = dz * pull + dx * bot.side + repelZ * 1.15
      const rim = Math.max(0, Math.hypot(hero.x, hero.z) - (t.islandRadius - 2))
      x -= hero.x / t.islandRadius * rim * 0.75
      z -= hero.z / t.islandRadius * rim * 0.75
    } else if (Math.hypot(x, z) < 1) {
      x = bot.side
      z = 0
    }

    if (threat && tick >= bot.reactAt && !bot.dodge) {
      let dx = -threat.dz
      let dz = threat.dx
      if (threat.kind !== 'line') {
        dx = hero.x - threat.x
        dz = hero.z - threat.z
        const length = Math.hypot(dx, dz)
        dx = length > 0.15 ? dx / length : x / (Math.hypot(x, z) || 1)
        dz = length > 0.15 ? dz / length : z / (Math.hypot(x, z) || 1)
      }
      const sides = threat.kind === 'line' ? [[dx, dz], [-dx, -dz]] : [[dx, dz], [-dz, dx], [dz, -dx]]
      if (threat.kind !== 'line' && bot.x * dx + bot.z * dz >= 0.3 &&
          room(hero, bot.x, bot.z, t.islandRadius, 1.5) >= 0) sides.unshift([bot.x, bot.z])
      // Leave a line by the side the hero stands on. A misread ignores that side.
      const misread = bot.random() < misreads
      const offset = threat.kind === 'line' && !misread ? (hero.x - threat.x) * dx + (hero.z - threat.z) * dz : 0
      let best = -Infinity
      for (const [sideX, sideZ] of sides) {
        const space = room(hero, sideX, sideZ, t.islandRadius, 2.5)
        const score = Math.min(0, space) * 3 + (sideX * bot.x + sideZ * bot.z) + (sideX * dx + sideZ * dz) * offset
        if (score > best) {
          best = score
          bot.dodge = [sideX, sideZ]
        }
      }
    }
    if (bot.dodge) [x, z] = bot.dodge
    const heading = Math.round(Math.atan2(z, x) / (Math.PI / 4)) * (Math.PI / 4)
    bot.x = Math.cos(heading)
    bot.z = Math.sin(heading)
    const space = room(hero, bot.x, bot.z, t.islandRadius, 1.5)
    const canTrail = run.cards.fire && pressure > 0.45 && space > 0.5 && bot.x * repelX + bot.z * repelZ > 0.35
    bot.cornered = pressure > 1.6 || (pressure > 0.65 && space < 0) || canTrail
  }
  return { x: bot.x, z: bot.z, dash: !hero.dashCooldown && bot.cornered }
}

function play(seed, moving, preferred) {
  const choices = randomStream(seed ^ 0x485af)
  const run = createRun({ seed })
  const peaks = [0, 0, 0, 0, 0, 0]
  const hits = [0, 0, 0, 0, 0, 0]
  const bot = { random: randomStream(seed ^ 0x7d13), side: seed % 2 ? 1 : -1, nextMove: 0 }
  while (run.status !== 'lost' && run.status !== 'won' && run.tick < 600 / DT) {
    if (run.status === 'choosing') {
      const random = Math.floor(choices() * run.choices.length)
      const index = run.choices.findIndex(card => card.id === preferred)
      choose(run, index < 0 ? random : index)
      continue
    }
    const before = run.stats.hits
    step(run, moving ? move(run, bot) : idle)
    const wave = run.wave - 1
    peaks[wave] = Math.max(peaks[wave], run.enemies.length)
    hits[wave] += run.stats.hits - before
  }
  return { wave: run.wave, status: run.status, stats: run.stats, peaks, hits }
}

function average(values) {
  return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : '—'
}

function report(name, moving, preferred, baseline) {
  const runs = Array.from({ length: sampleSize }, (_, i) => play(i + 1, moving, preferred))
  const wins = runs.filter(run => run.status === 'won')
  const bosses = runs.filter(run => run.wave === 6)
  const bossTimes = wins.map(run => run.stats.waveSeconds[5]).sort((a, b) => a - b)
  const deaths = [...waves, 5].map(wave => runs.filter(run => run.wave === wave + 1 && run.status === 'lost').length)
  const paired = baseline && [
    runs.filter((run, i) => run.status === 'won' && baseline[i].status !== 'won').length,
    runs.filter((run, i) => run.status !== 'won' && baseline[i].status === 'won').length,
  ]
  const winRate = 100 * wins.length / runs.length
  return {
    winRate, runs,
    waves: {
      Bot: name,
      'Deaths W1–5 / boss': deaths.join(' / '),
      'Peak alive W1–5': waves.map(i => average(runs.filter(run => run.wave > i).map(run => run.peaks[i]))).join(' / '),
      'Hits W1 / W2': [0, 1].map(i => average(runs.filter(run => run.wave > i).map(run => run.hits[i]))).join(' / '),
      'Paired wins gained / lost': paired ? paired.join(' / ') : '—',
    },
    row: {
      Bot: name,
      'Wave avg': average(runs.map(run => run.wave)),
      'Boss %': (100 * bosses.length / runs.length).toFixed(1),
      'Wins %': winRate.toFixed(1),
      'Boss win %': bosses.length ? (100 * wins.length / bosses.length).toFixed(1) : '—',
      'W1–5 clears (s)': waves.map(i => average(runs.flatMap(run => run.stats.waveSeconds.slice(i, i + 1)))).join(' / '),
      'Hearts lost': average(runs.map(run => run.stats.hits)),
      'Boss clear (s)': average(bossTimes),
      'Fastest 10% boss (s)': average(bossTimes.slice(0, Math.ceil(bossTimes.length / 10))),
      'Win time (s)': average(wins.map(run => run.stats.seconds)),
      'Damage avg (base/extra/star/thunder/fire)': sources.map(source => average(runs.map(run => run.stats.damage[source]))).join(' / '),
    },
  }
}

const start = performance.now()
const still = report('Standing still', false)
const baseline = report('Range-aware', true)
const preferred = CARDS.map(({ id, name }) => report(name, true, id, baseline.runs))
console.log(`${sampleSize} seeds per bot. Clear times use completed waves. Wins and boss reach are per start.`)
console.table([still, baseline, ...preferred].map(({ row, winRate }, i) => ({
  ...row, 'Wins Δ pp': i < 2 ? '—' : (winRate - baseline.winRate).toFixed(1),
})))
console.log('Peaks and hits average over runs that entered the wave. Death counts include all starts.')
console.table([still, baseline, ...preferred].map(report => report.waves))
console.log(`Elapsed: ${((performance.now() - start) / 1000).toFixed(1)} s`)


