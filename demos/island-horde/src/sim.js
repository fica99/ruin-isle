import { CARDS } from './upgrades.js'
import { TUNING } from './tuning.js'
import {
  DT, EPSILON, contain, countdown, distanceSquared, endSpecial,
  makeEnemy, makeGrid, rimDistance, segmentDistanceSquared, stepEnemies,
} from './enemies.js'

export { DT }

function draw(run, stream) {
  let value = run.random[stream] = (run.random[stream] + 0x6d2b79f5) | 0
  value = Math.imul(value ^ (value >>> 15), value | 1)
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296
}

function waveQueue(run, wave) {
  if (wave === 6) return [{ type: 'boss', size: 1, due: 0 }]
  const t = run.tuning
  const counts = t.waves[wave - 1]
  const types = ['blob', 'boar', 'spitter']
  const first = wave === 2 ? 'boar' : wave === 3 ? 'spitter' : 'blob'
  const opening = [{ type: first, size: 1 }]
  if (wave === 1) opening.push({ type: 'blob', size: 1 })
  const shuffled = []
  for (const type of types) {
    const count = counts[type] - opening.filter(entry => entry.type === type).length - Number(type === 'blob')
    const packSize = type === 'blob' ? Math.max(1, Math.min(40, Math.floor(counts.packSize))) : 1
    for (let i = 0; i < count; i += packSize) shuffled.push({ type, size: Math.min(packSize, count - i) })
  }
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(draw(run, 'order') * (i + 1))
    const value = shuffled[i]
    shuffled[i] = shuffled[j]
    shuffled[j] = value
  }
  // Keep the opening and last entry single. Interior packs take budget as a group.
  const order = [...opening, ...shuffled]
  let hpBefore = 0
  const hpSpan = order.reduce((hp, { type, size }) => hp + t.enemies[type].hp * size, 0)
  order.push({ type: 'blob', size: 1 })
  return order.map(({ type, size }, index) => {
    const time = (counts.end - t.entryDuration) * hpBefore / hpSpan
    // During a surge, stagger several separate packs into the same short rush.
    const surge = counts.surgePeriod
    const start = surge ? Math.floor(time / surge) * surge : 0
    const openingBreath = wave === 1 && start === 0 ? t.entryDuration * 1.5 : 0
    const entryTime = surge && index >= opening.length && hpBefore < hpSpan
      ? start + openingBreath + (time - start) * counts.surgeSpread : time
    const due = Math.ceil(entryTime / DT - EPSILON)
    hpBefore += t.enemies[type].hp * size
    return { type, size, due }
  })
}

function queuedEnemies(queue) {
  return queue.reduce((total, pack) => total + pack.size, 0)
}

function offer(run) {
  const available = CARDS.filter(({ id }) => run.cards[id] < run.tuning.cardValues[id].length)
  return Array.from({ length: run.tuning.choiceCount }, () => {
    const { id } = available.splice(Math.floor(draw(run, 'cards') * available.length), 1)[0]
    return { id, rank: run.cards[id] + 1 }
  })
}

function applyCard(run, { id, rank }) {
  run.cards[id] = rank
  if (id === 'heart') {
    const values = run.tuning.cardValues.heart
    run.hero.maxHearts += values[rank - 1] - (values[rank - 2] ?? 0)
    run.hero.hearts = Math.min(run.hero.maxHearts, run.hero.hearts + run.tuning.heartHeal)
  }
}

function placePack(run, pack) {
  const { hero, tuning: t } = run
  const clearance = t.entryClearance ** 2
  const grouped = pack.length > 1
  const spacing = Math.max(.06, t.packSpacing)
  const spread = Math.max(spacing * Math.sqrt(pack.length) * 1.4, .06 * (pack.length - 6))
  const attempts = Math.max(36, 8 * (pack.length - 6))
  for (;;) {
    const angle = draw(run, 'entry') * 2 * Math.PI
    let i = 0
    for (let attempt = 0; i < pack.length && attempt < attempts; attempt++) {
      const heading = angle + (grouped ? (draw(run, 'pack') - .5) * 2 * spread : 0)
      const inset = t.entryInset + (grouped ? draw(run, 'pack') * 2.1 : 0)
      const radius = t.islandRadius - inset
      const x = radius * Math.cos(heading), z = radius * Math.sin(heading)
      if (distanceSquared(x - hero.x, z - hero.z) < clearance) continue
      let clear = true
      for (let j = 0; j < i; j++) {
        if (distanceSquared(x - pack[j].x, z - pack[j].z) < 1.1 ** 2) clear = false
      }
      if (clear) Object.assign(pack[i++], { x, z })
    }
    if (i === pack.length) return
  }
}

function startWave(run) {
  run.status = 'fighting'
  run.choices = null
  run.waveTicks = 0
  run.attackClock = 0
  run.specialGap = 0
  run.dashBuffered = 0
  run.hero.dashing = 0
  run.remaining = queuedEnemies(run.queue) + run.enemies.length
}

export function createRun({ seed = 1, tuning = TUNING, wave = 1 } = {}) {
  const run = {
    seed, tuning, tick: 0, wave, waveTicks: 0, status: 'fighting', remaining: 0,
    hero: {
      x: 0, z: 0, px: 0, pz: 0, fx: 0, fz: 1, moving: false,
      hearts: tuning.hearts, maxHearts: tuning.hearts, immune: 0, dashing: 0, dashCooldown: 0,
    },
    enemies: [], marks: [], threat: null, trails: [], choices: null,
    cards: Object.fromEntries(CARDS.map(({ id }) => [id, 0])),
    bossTurn: 'slam', lastHit: null,
    stats: { kills: 0, hits: 0, damage: { spark: 0, sparks: 0, stars: 0, thunder: 0, fire: 0 }, waveSeconds: [], seconds: 0 },
    random: { order: seed ^ 0x164998, entry: seed ^ 0x82b513, pack: seed ^ 0xc378df, cards: seed ^ 0xda3e37 },
    grid: makeGrid(tuning), nextId: 1, queue: [], specialGap: 0, attackClock: 0,
    dashHeld: false, dashBuffered: 0, dashX: 0, dashZ: 0, breathTicks: 0,
  }
  for (let n = 1; n <= wave; n++) {
    run.queue = waveQueue(run, n)
    if (n < wave) {
      const choices = offer(run)
      applyCard(run, choices[Math.floor(draw(run, 'cards') * choices.length)])
    }
  }
  startWave(run)
  return run
}

export function choose(run, index) {
  const events = []
  if (run.status !== 'choosing' || !run.choices[index]) return events
  const card = run.choices[index]
  applyCard(run, card)
  events.push({ type: 'chosen', ...card })
  run.wave++
  run.queue = waveQueue(run, run.wave)
  startWave(run)
  return events
}

function moveHero(run, { x, z, dash, dashPressed }, events) {
  const { hero, tuning: t } = run
  hero.px = hero.x
  hero.pz = hero.z
  hero.immune = countdown(hero.immune)
  hero.dashCooldown = countdown(hero.dashCooldown)
  run.dashBuffered = countdown(run.dashBuffered)
  if (dashPressed ?? (dash && !run.dashHeld)) run.dashBuffered = t.dashBuffer
  run.dashHeld = dash

  const length = Math.sqrt(distanceSquared(x, z))
  if (length && !hero.dashing) {
    hero.fx = x / length
    hero.fz = z / length
  }
  if (run.dashBuffered && !hero.dashCooldown) {
    run.dashBuffered = 0
    run.dashX = hero.fx
    run.dashZ = hero.fz
    hero.dashing = t.dashDuration
    hero.dashCooldown = t.dashCooldown
    events.push({ type: 'dash' })
  }
  let dashImmune = false
  if (hero.dashing) {
    const { dashX, dashZ } = run
    const rim = rimDistance(hero.x, hero.z, dashX, dashZ, t.islandRadius)
    const travel = Math.min(DT, hero.dashing) * t.dashDistance / t.dashDuration
    const moved = Math.min(rim, travel)
    hero.x += dashX * moved
    hero.z += dashZ * moved
    dashImmune = moved > EPSILON
    hero.dashing = rim <= travel + EPSILON ? 0 : countdown(hero.dashing)
    if (dashImmune && run.cards.fire && run.status === 'fighting') {
      run.trails.push({ x0: hero.px, z0: hero.pz, x1: hero.x, z1: hero.z, time: 0, duration: t.fireDuration })
    }
  } else if (length) {
    const speed = t.heroSpeed * DT / Math.max(1, length)
    hero.x += x * speed
    hero.z += z * speed
    contain(hero, t.islandRadius)
  }
  hero.moving = distanceSquared(hero.x - hero.px, hero.z - hero.pz) > EPSILON
  return dashImmune
}

function spawnEntries(run, events) {
  const { tuning: t, hero, marks, queue, enemies } = run
  const firstNewMark = marks.length
  while (queue.length && queue[0].due < run.waveTicks) {
    const { size, type } = queue.shift()
    const slots = 15 / Math.max(1, size - 1)
    const gate = size > 1 ? { next: 0 } : null
    const pack = Array.from({ length: size }, (_, i) => ({
      id: run.nextId++, type, time: 0, duration: t.entryDuration,
      delay: i ? DT * Math.max(3, Math.ceil((i - draw(run, 'pack') * .25) * slots)) : 0, gate,
    }))
    placePack(run, pack)
    marks.push(...pack)
  }
  let pending = 0
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i]
    if (mark.delay > EPSILON) {
      mark.delay -= DT
      marks[pending++] = mark
      continue
    }
    if (i < firstNewMark) mark.time = Math.min(mark.duration, mark.time + DT)
    if (mark.time + EPSILON >= mark.duration) {
      if (distanceSquared(mark.x - hero.x, mark.z - hero.z) < t.entryClearance ** 2) {
        placePack(run, [mark])
        mark.time = 0
      } else if (enemies.length < t.enemyCap && (!mark.gate || run.tick >= mark.gate.next)) {
        const enemy = makeEnemy(run, mark)
        enemies.push(enemy)
        if (mark.gate) mark.gate.next = run.tick + 3
        events.push({ type: mark.type === 'boss' ? 'bossSpawn' : 'spawn', id: mark.id, enemy: mark.type, x: mark.x, z: mark.z })
        continue
      }
    }
    marks[pending++] = mark
  }
  marks.length = pending
}

function cardValue(run, id) {
  return run.tuning.cardValues[id][run.cards[id] - 1] ?? 0
}

function hit(run, enemy, amount, source, x, z, events) {
  const damage = Math.min(enemy.hp, amount)
  enemy.hp -= damage
  run.stats.damage[source] += damage
  const fromX = enemy.x - x
  const fromZ = enemy.z - z
  const length = Math.sqrt(distanceSquared(fromX, fromZ)) || 1
  const impact = { id: enemy.id, enemy: enemy.type, x: enemy.x, z: enemy.z, dx: fromX / length, dz: fromZ / length, source }
  events.push({ type: 'hit', ...impact })
  if (enemy.hp <= EPSILON) {
    enemy.hp = 0
    run.stats.kills++
    events.push({ type: 'death', ...impact })
    if (run.threat?.sourceId === enemy.id) endSpecial(run)
  }
}

function sparkEvent(type, from, target) {
  return { type, x: from.x, z: from.z, tx: target.x, tz: target.z, targetId: target.id }
}

function nearest(run, origin, radius, primary) {
  let target = null
  let best = radius * radius
  const { hero, tuning: t } = run
  for (const enemy of run.enemies) {
    if (enemy.hp <= 0 || enemy === primary) continue
    const distance = distanceSquared(enemy.x - origin.x, enemy.z - origin.z)
    if (distance > best || (distance === best && target && enemy.id > target.id)) continue
    if (primary && distanceSquared(enemy.x - hero.x, enemy.z - hero.z) > t.attackRange ** 2) continue
    target = enemy
    best = distance
  }
  return target
}

function attack(run, events) {
  const { hero, tuning: t, enemies } = run
  if (run.attackClock > 0) run.attackClock -= DT
  if (run.attackClock <= EPSILON) {
    const target = nearest(run, hero, t.attackRange)
    if (target) {
      run.attackClock += t.attackInterval / (1 + cardValue(run, 'hands'))
      events.push(sparkEvent('fire', hero, target))
      hit(run, target, t.attackDamage, 'spark', hero.x, hero.z, events)
      if (run.cards.sparks) {
        const second = nearest(run, target, t.sparksRadius, target)
        if (second) {
          events.push(sparkEvent('spark2', target, second))
          hit(run, second, cardValue(run, 'sparks'), 'sparks', target.x, target.z, events)
        }
      }
    } else {
      run.attackClock = 0
    }
  }

  if (run.cards.stars) {
    for (const enemy of enemies) {
      if (enemy.hp > 0 && !enemy.starCooldown && distanceSquared(enemy.x - hero.x, enemy.z - hero.z) <= t.starRadius ** 2) {
        enemy.starCooldown = t.starInterval
        hit(run, enemy, cardValue(run, 'stars'), 'stars', hero.x, hero.z, events)
      }
    }
  }
  if (run.cards.thunder && run.waveTicks % Math.round(t.thunderInterval / DT) === 0) thunder(run, events)
  if (run.trails.length && run.waveTicks % Math.round(t.fireInterval / DT) === 0) {
    for (const enemy of enemies) {
      if (enemy.hp <= 0) continue
      for (const trail of run.trails) {
        if (segmentDistanceSquared(enemy.x - trail.x0, enemy.z - trail.z0, trail.x1 - trail.x0, trail.z1 - trail.z0) <= (t.fireHalfWidth + enemy.radius) ** 2) {
          hit(run, enemy, cardValue(run, 'fire') * t.fireInterval, 'fire', trail.x0, trail.z0, events)
          break
        }
      }
    }
  }
}

function thunder(run, events) {
  const { enemies, hero, tuning: t } = run
  const radius = t.thunderRadius + (run.cards.thunder - 1) * t.thunderRadiusPerRank
  const radiusSquared = radius ** 2
  let target = null
  let most = -1
  let nearest = Infinity
  for (const enemy of enemies) {
    if (enemy.hp <= 0) continue
    let count = 0
    for (const other of enemies) {
      if (other !== enemy && other.hp > 0 && distanceSquared(other.x - enemy.x, other.z - enemy.z) <= radiusSquared) count++
    }
    const distance = distanceSquared(enemy.x - hero.x, enemy.z - hero.z)
    if (count > most || (count === most && (distance < nearest || (distance === nearest && enemy.id < target.id)))) {
      most = count
      nearest = distance
      target = enemy
    }
  }
  if (!target) return
  events.push({ type: 'thunder', x: target.x, z: target.z, radius })
  for (const enemy of enemies) {
    if (enemy.hp > 0 && distanceSquared(enemy.x - target.x, enemy.z - target.z) <= radiusSquared) {
      hit(run, enemy, cardValue(run, 'thunder'), 'thunder', target.x, target.z, events)
    }
  }
}

function clearDanger(run) {
  run.threat = null
  run.trails.length = 0
  run.marks.length = 0
}

export function step(run, input) {
  const events = []
  if (run.status !== 'fighting' && run.status !== 'breath') return events

  run.tick++
  run.stats.seconds = run.tick * DT
  const dashImmune = moveHero(run, input, events)
  if (run.status === 'breath') {
    if (++run.breathTicks * DT + EPSILON >= run.tuning.waveBreath) {
      run.status = 'choosing'
      run.choices = offer(run)
      events.push({ type: 'choice' })
    }
    return events
  }

  run.waveTicks++
  const { hero, enemies, trails } = run
  const hurt = source => {
    if (dashImmune || hero.immune) return
    hero.hearts--
    hero.immune = run.tuning.hitImmunity
    run.stats.hits++
    run.lastHit = source
    events.push({ type: 'hurt', source, hearts: hero.hearts })
  }
  stepEnemies(run, events, hurt)
  if (run.queue.length || run.marks.length) spawnEntries(run, events)
  let aliveTrails = 0
  for (const trail of trails) {
    trail.time += DT
    if (trail.time <= trail.duration + EPSILON) trails[aliveTrails++] = trail
  }
  trails.length = aliveTrails
  attack(run, events)
  let alive = 0
  for (const enemy of enemies) {
    if (enemy.hp > 0) enemies[alive++] = enemy
  }
  enemies.length = alive
  run.remaining = queuedEnemies(run.queue) + run.marks.length + alive
  if (run.wave === 6 && !run.remaining) {
    run.status = 'won'
    run.stats.waveSeconds.push(run.waveTicks * DT)
    clearDanger(run)
    events.push({ type: 'won' })
  } else if (!hero.hearts) {
    run.status = 'lost'
    clearDanger(run)
    run.remaining = queuedEnemies(run.queue) + alive
    events.push({ type: 'lost', source: run.lastHit })
  } else if (!run.remaining) {
    run.status = 'breath'
    run.breathTicks = 0
    run.stats.waveSeconds.push(run.waveTicks * DT)
    clearDanger(run)
    events.push({ type: 'waveClear' })
  }
  return events
}
