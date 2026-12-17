import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRun, step, choose, DT } from '../src/sim.js'
import { makeEnemy } from '../src/enemies.js'
import { TUNING } from '../src/tuning.js'

// Rule tests use this literal snapshot so retuning the game leaves their inputs fixed.
function freeze(value) {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') freeze(child)
  }
  return Object.freeze(value)
}

const RULE_TUNING = freeze({
  islandRadius: 16,
  heroRadius: 0.45,
  heroSpeed: 6,
  hearts: 4,
  hitImmunity: 0.9,
  dashDistance: 3.6,
  dashDuration: 0.18,
  dashCooldown: 1.6,
  dashBuffer: 0.12,
  attackRange: 8,
  attackDamage: 10,
  attackInterval: 0.55,
  enemies: {
    blob: { hp: 17, radius: 0.5 },
    boar: { hp: 35, speed: 4.1, radius: 0.7 },
    spitter: { hp: 20, speed: 3, radius: 0.5 },
    boss: { hp: 2500, speed: 3.4, radius: 2.75 },
  },
  specialRange: 6,
  specialGap: 0.35,
  chargeSpeed: 12,
  chargeDistance: 8,
  boarWarning: 0.7,
  boarDizzy: 0.9,
  boarWaitSpeed: 2.3,
  spitterNear: 4.5,
  spitterFar: 6.5,
  spitterStrafeSpeed: 0.9,
  lobInterval: 3,
  lobFlight: 1.1,
  blastRadius: 1.2,
  bossSlamWarning: 1,
  bossChargeWarning: 0.9,
  bossSlamRadius: 3.4,
  bossSlamLead: 0.5,
  bossChargeLead: 0.5,
  bossRecovery: 1.3,
  bossChargeDistance: 8,
  bossChargeSpeed: 12,
  separationSpeed: 6,
  enemyCap: 120,
  waves: [
    { blob: 18, boar: 0, spitter: 0, end: 22, packSize: 1, blobSpeed: 4.2 },
    { blob: 21, boar: 3, spitter: 0, end: 30, packSize: 1, blobSpeed: 4.2 },
    { blob: 27, boar: 4, spitter: 2, end: 37, packSize: 1, blobSpeed: 4.2 },
    { blob: 35, boar: 5, spitter: 4, end: 43, packSize: 1, blobSpeed: 4.2 },
    { blob: 44, boar: 7, spitter: 5, end: 50, packSize: 1, blobSpeed: 4.2 },
  ],
  packSpacing: 0.08,
  entryDuration: 0.8,
  entryClearance: 6,
  entryInset: 0.5,
  waveBreath: 1,
  choiceCount: 3,
  sparksRadius: 3.4,
  starRadius: 3.15,
  starInterval: 0.75,
  thunderRadius: 1.6,
  thunderRadiusPerRank: 0,
  thunderInterval: 3,
  fireHalfWidth: 1.25,
  fireDuration: 2.5,
  fireInterval: 0.25,
  heartHeal: 4,
  cardValues: {
    sparks: [7, 9, 12],
    hands: [0.08, 0.16, 0.24],
    stars: [4, 5, 7],
    thunder: [7, 11, 15],
    fire: [32, 40, 48],
    heart: [1, 2, 3],
  },
})

const idle = { x: 0, z: 0, dash: false }
const right = { ...idle, x: 1 }
const tolerance = 1e-7
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`)
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)

function frames(run, count, input = idle) {
  const events = []
  for (let i = 0; i < count; i++) events.push(...step(run, input))
  return events
}

function until(run, condition, limit = 6000, input = idle) {
  for (let i = 0; i < limit && !condition(); i++) step(run, input)
  assert.ok(condition(), 'timed out')
}

function fixture(tuning = {}, wave = 1) {
  const run = createRun({ tuning: { ...RULE_TUNING, attackDamage: 0, ...tuning }, wave })
  run.queue.length = 0
  run.enemies.length = 0
  run.remaining = 0
  return run
}

function assertShippedWalkEscape(type, kind, distanceFromHero) {
  for (const x of [0, TUNING.islandRadius]) {
    const run = fixture({ ...TUNING, attackDamage: 0 })
    run.hero.x = x
    run.bossTurn = kind === 'line' ? 'charge' : 'slam'
    add(run, type, x - distanceFromHero, 0)
    step(run, idle)
    assert.equal(run.threat?.kind, kind)
    frames(run, 21) // 0.35 s to react to the warning
    assert.equal(run.threat.active, false)
    until(run, () => !run.threat || (kind !== 'line' && run.threat.active), 180, { ...idle, z: 1 })
    assert.equal(run.hero.hearts, TUNING.hearts, `${type} ${kind} at x=${x}`)
  }
}

function add(run, type, x, z, overrides = {}) {
  const body = { ...makeEnemy(run, { id: 1000 + run.enemies.length, type, x, z }), ...overrides }
  run.enemies.push(body)
  return body
}

test('a seed replays the run and a different card leaves the next wave order alone', () => {
  const tuning = { ...RULE_TUNING, hearts: 99 }
  const left = createRun({ seed: 21, tuning })
  const rightRun = createRun({ seed: 21, tuning })
  for (let i = 0; i < 1500; i++) {
    const input = { x: Math.sin(i / 100), z: Math.cos(i / 100), dash: i % 150 === 0 }
    assert.deepEqual(step(left, input), step(rightRun, input))
  }
  assert.deepEqual(left, rightRun)
  until(left, () => left.status === 'choosing')
  until(rightRun, () => rightRun.status === 'choosing')
  assert.notEqual(choose(left, 0)[0].id, choose(rightRun, 1)[0].id)
  const entries = [left, rightRun].map(run => frames(run, 1802).filter(e => e.type === 'spawn')
    .map(({ enemy, x, z }) => ({ enemy, x, z })))
  assert.deepEqual(entries[0], entries[1])
  assert.equal(entries[0].length, 24)
  assert.equal(entries[0][0].enemy, 'boar')
  assert.equal(entries[0].at(-1).enemy, 'blob')
})

test('walking is analog, caps diagonals and slides along the rim', () => {
  const run = createRun({ tuning: RULE_TUNING })
  frames(run, 60, { x: 1, z: 1, dash: false })
  near(Math.hypot(run.hero.x, run.hero.z), 6)
  const slow = createRun({ tuning: RULE_TUNING })
  frames(slow, 60, { ...idle, x: 0.5 })
  near(slow.hero.x, 3)
  const rim = createRun({ tuning: RULE_TUNING })
  rim.hero.x = 16
  frames(rim, 30, { x: 1, z: 1, dash: false })
  near(Math.hypot(rim.hero.x, rim.hero.z), 16)
  assert.ok(rim.hero.z > 1.9)
})

test('dash travels 3.6, clips at rim and buffers one press until ready', () => {
  const run = fixture()
  add(run, 'blob', 2, 0)
  frames(run, 11, { ...right, dash: true })
  near(run.hero.x, 3.6)
  assert.equal(run.hero.hearts, 4)
  frames(run, 80)
  assert.equal(frames(run, 1, { ...right, dash: true }).some(e => e.type === 'dash'), false)
  assert.equal(frames(run, 5).filter(e => e.type === 'dash').length, 1)
  near(run.hero.dashCooldown, 1.6)
  const rim = fixture()
  rim.hero.x = 15
  add(rim, 'blob', 0, 12)
  frames(rim, 11, { ...right, dash: true })
  near(rim.hero.x, 16)
  assert.equal(rim.hero.dashing, 0)
  assert.equal(frames(rim, 110, { ...right, dash: true }).filter(e => e.type === 'dash').length, 0)
  rim.hero.dashCooldown = 10 * DT
  step(rim, { ...idle, dashPressed: true })
  near(rim.dashBuffered, .12)
  frames(rim, 7)
  assert.ok(rim.dashBuffered > 0)
  step(rim, idle)
  assert.equal(rim.dashBuffered, 0)
  assert.equal(frames(rim, 2).some(e => e.type === 'dash'), false)
  assert.ok(step(rim, { ...idle, dash: true, dashPressed: true }).some(e => e.type === 'dash'))
})

test('touch removes exactly one heart per immunity window and the last heart loses', () => {
  const run = fixture()
  add(run, 'blob', 0.1, 0)
  add(run, 'blob', -0.1, 0)
  assert.equal(step(run, idle).filter(e => e.type === 'hurt').length, 1)
  near(run.hero.immune, 0.9)
  assert.equal(frames(run, 53).filter(e => e.type === 'hurt').length, 0)
  assert.equal(step(run, idle).find(e => e.type === 'hurt').hearts, 2)
  const events = frames(run, 108)
  assert.equal(events.filter(e => e.type === 'hurt').length, 2)
  assert.deepEqual(events.at(-1), { type: 'lost', source: 'blob' })
  assert.equal(run.status, 'lost')
})

test('sparks respect reach, stable ties and timing, and one-shot shipped blobs', () => {
  for (let wave = 1; wave <= TUNING.waves.length; wave++) {
    const shipped = fixture({ ...TUNING }, wave)
    for (const id of Object.keys(shipped.cards)) shipped.cards[id] = 0
    const blob = add(shipped, 'blob', 5, 0)
    const events = step(shipped, idle)
    assert.ok(events.some(e => e.type === 'death' && e.id === blob.id && e.source === 'spark'))
  }
  const run = fixture({ attackDamage: 10, enemies: { ...RULE_TUNING.enemies, blob: { hp: 200, radius: 0.5 } } })
  const left = add(run, 'blob', -7, 0)
  const right = add(run, 'blob', 7, 0)
  const far = add(run, 'blob', 8.01, 0)
  const nearEnemy = add(run, 'blob', 0, 6)
  for (const blob of run.enemies) blob.speed = 0
  assert.equal(step(run, idle).find(e => e.type === 'fire').targetId, nearEnemy.id)
  nearEnemy.x = 10
  assert.equal(frames(run, 32).some(e => e.type === 'fire'), false)
  assert.equal(step(run, idle).find(e => e.type === 'fire').targetId, left.id)
  assert.equal(left.hp, 190)
  left.x = -10
  right.x = 10
  assert.equal(frames(run, 90).some(e => e.type === 'fire'), false)
  far.x = 8
  assert.equal(step(run, idle).find(e => e.type === 'fire').targetId, far.id)
})

test('boar uses the shown line, hits through the sweep, and can be dodged on foot at the rim', () => {
  for (const atRim of [false, true]) {
    const run = fixture()
    run.hero.x = atRim ? 16 : 0
    const boar = add(run, 'boar', run.hero.x - 5, 0)
    step(run, idle)
    const line = { ...run.threat }
    assert.equal(line.kind, 'line')
    near(line.duration, 0.7)
    near(line.width, 1.4)
    if (atRim) near(Math.hypot(line.x + line.dx * line.length, line.z + line.dz * line.length), 16)
    else near(line.length, 8)
    frames(run, 21)
    const dodge = { ...idle, z: 1 }
    frames(run, 21, dodge)
    assert.equal(boar.state, 'charge')
    frames(run, 40, dodge)
    assert.equal(boar.state, 'dizzy')
    near(boar.x, line.x + line.dx * line.length)
    near(boar.z, line.z + line.dz * line.length)
    near(boar.stateDuration, 0.9)
    assert.equal(run.hero.hearts, 4)
    run.hero.x = boar.x
    run.hero.z = boar.z
    step(run, idle)
    assert.equal(run.hero.hearts, 4)
  }
  assertShippedWalkEscape('boar', 'line', 5)
  const hitRun = fixture()
  const boar = add(hitRun, 'boar', -5, 0)
  until(hitRun, () => hitRun.hero.hearts === 3)
  assert.equal(boar.state, 'charge')
  const hitX = boar.x
  until(hitRun, () => boar.state === 'dizzy')
  assert.ok(boar.x > hitX + 2)

  const sweep = fixture({ chargeSpeed: 480 })
  const fastBoar = add(sweep, 'boar', -5, 0)
  until(sweep, () => fastBoar.state === 'charge')
  step(sweep, idle)
  assert.equal(sweep.hero.hearts, 3)
  assert.ok(fastBoar.x > 2.5)

  for (const length of [.065, 8]) {
    const clipped = fixture()
    const start = length < 1 ? 16 - length : 0
    const boar = add(clipped, 'boar', start, 0, { state: 'charge' })
    const stop = start + length
    clipped.hero.x = stop + 1.23
    clipped.threat = { sourceId: boar.id, kind: 'line', active: true, x: start, z: 0, dx: 1, dz: 0,
      length, duration: length / 12, time: (length - .065) / 12 }
    boar.x = stop - .065
    // Put the hero inside the rim for the rim case, and beyond the front for the length case.
    // The rim case moves down across the capsule edge after the stop.
    if (stop === 16) {
      clipped.hero.x = stop - .065
      clipped.hero.z = 1.23
    }
    step(clipped, stop === 16 ? { ...idle, z: -1 } : { ...idle, x: -1 })
    assert.equal(clipped.hero.hearts, 4)
    assert.equal(boar.state, 'dizzy')
    assert.equal(clipped.threat, null)
  }
})

test('spitters strafe in band, lob once per turn, and share the token fairly', () => {
  const run = fixture()
  const first = add(run, 'spitter', 6, 0)
  const waiting = add(run, 'spitter', 0, 6)
  const boar = add(run, 'boar', -5, 0)
  const events = step(run, idle)
  assert.equal(events.filter(e => e.type === 'warn').length, 1)
  assert.equal(run.threat.sourceId, first.id)
  near(run.threat.duration, 1.1)
  near(run.threat.radius, 1.2)
  const before = { ...waiting }
  const boarX = boar.x
  frames(run, 30)
  assert.equal(waiting.state, 'hold')
  assert.ok(distance(waiting, before) > 0.3)
  assert.ok(distance(waiting, run.hero) >= 4.5 && distance(waiting, run.hero) <= 6.5)
  assert.ok(boar.x > boarX + 0.5)
  frames(run, 36)
  assert.equal(run.hero.hearts, 3)
  assert.equal(run.threat.active, true)
  assert.equal(frames(run, 20).filter(e => e.type === 'warn').length, 0)
  until(run, () => run.threat?.sourceId === waiting.id, 5)
  const outside = fixture()
  add(outside, 'spitter', 0, 6)
  step(outside, idle)
  frames(outside, 49)
  frames(outside, 17, right)
  assert.equal(outside.hero.hearts, 4)
  assert.equal(outside.threat.active, true)
  assertShippedWalkEscape('spitter', 'ball', 5.5)

  const solo = fixture()
  const spitter = add(solo, 'spitter', 10, 0)
  step(solo, idle)
  assert.ok(spitter.x < 10)
  assert.equal(spitter.state, 'walk')
  spitter.x = 2
  spitter.z = 0
  step(solo, idle)
  assert.ok(spitter.x > 2)
  assert.equal(spitter.state, 'retreat')
  spitter.x = 5.5
  spitter.z = 0
  assert.equal(step(solo, idle).find(e => e.type === 'warn').kind, 'ball')
  assert.equal(frames(solo, 179).some(e => e.type === 'warn'), false)
  assert.equal(step(solo, idle).find(e => e.type === 'warn').kind, 'ball')

  const shared = fixture({ attackDamage: 10 })
  const owner = add(shared, 'spitter', 5.25, 0, { hp: 10 })
  const lowId = add(shared, 'spitter', 0, 10)
  const longest = add(shared, 'spitter', -5.5, 0)
  shared.attackClock = 2 * DT
  step(shared, idle)
  assert.equal(shared.threat.sourceId, owner.id)
  lowId.x = 5
  lowId.z = 3
  assert.ok(step(shared, idle).some(e => e.type === 'death' && e.id === owner.id))
  assert.equal(shared.threat, null)
  until(shared, () => !!shared.threat, 30)
  assert.equal(shared.threat.sourceId, longest.id)
})

test('boss alternates complete warnings, both escapable by walking, and beats circling without a dash', () => {
  const run = fixture({}, 6)
  run.cards = { sparks: 0, hands: 0, stars: 0, thunder: 0, fire: 0, heart: 0 }
  const boss = add(run, 'boss', -4, 0)
  step(run, idle)
  assert.equal(run.threat.kind, 'slam')
  near(run.threat.duration, 1)
  frames(run, 21)
  frames(run, 38, { ...idle, z: 1 })
  assert.equal(run.threat.active, false)
  assert.equal(step(run, { ...idle, z: 1 }).filter(e => e.type === 'slam').length, 1)
  assert.equal(run.hero.hearts, run.hero.maxHearts)
  run.hero.x = boss.x + 4.5
  run.hero.z = boss.z
  until(run, () => run.threat?.kind === 'line', 140)
  near(run.threat.duration, 0.9)
  near(run.threat.width, 5.5)
  frames(run, 21)
  frames(run, 32, { ...idle, z: 1 })
  assert.equal(boss.state, 'warn')
  step(run, { ...idle, z: 1 })
  assert.equal(boss.state, 'charge')
  frames(run, 40, { ...idle, z: 1 })
  assert.equal(run.hero.hearts, run.hero.maxHearts)
  assert.equal(boss.state, 'recover')
  assert.equal(run.bossTurn, 'slam')
  const walking = fixture()
  add(walking, 'boss', -0.2, 0)
  walking.specialGap = 100
  assert.equal(step(walking, idle).find(e => e.type === 'hurt').source, 'boss-touch')
  frames(walking, 60, right)
  assert.ok(distance(walking.hero, walking.enemies[0]) >= 2.6)

  for (const [range, kind, hit] of [[4, 'slam', 'boss-slam'], [8, 'line', 'boss-charge']]) {
    const staying = fixture({ ...TUNING, attackDamage: 0 }, 6)
    const boss = add(staying, 'boss', -range, 0)
    step(staying, idle)
    assert.equal(staying.threat.kind, kind)
    if (kind === 'line') near(staying.threat.length, TUNING.bossChargeDistance)
    until(staying, () => boss.state === 'recover', 120)
    assert.equal(staying.hero.hearts, TUNING.hearts - 1)
    assert.equal(staying.lastHit, hit)
    const frozen = { x: boss.x, z: boss.z }
    frames(staying, Math.round(TUNING.bossRecovery / DT) - 1)
    assert.equal(boss.state, 'recover')
    near(distance(boss, frozen), 0)
    step(staying, idle)
    assert.notEqual(boss.state, 'recover')
  }

  const headings = Array.from({ length: 8 }, (_, i) => ({
    ...idle, x: Math.round(Math.cos(i * Math.PI / 4)), z: Math.round(Math.sin(i * Math.PI / 4)),
  }))
  const assertEscape = (attack, label) => {
    assert.ok(headings.some(dodge => {
      const attempt = structuredClone(attack)
      until(attempt, () => !attempt.threat || attempt.enemies[0].state === 'recover', 180, dodge)
      return attempt.hero.hearts === TUNING.hearts
    }), label)
  }
  const motions = [idle, ...headings, { ...right, x: .4 }, { ...right, dash: true }, { ...headings[2], dash: true }]
  for (const tuning of [TUNING]) {
    const rim = tuning.islandRadius
    for (const [x, bearing] of [[0, 0], [rim - .5, 0], [rim, 0], [rim, Math.PI / 12], [rim, Math.PI / 3], [rim, -Math.PI / 3]]) {
      for (const range of [.2, 2.5, 4.4, 7.5]) {
        for (const turn of ['slam', 'charge']) {
          for (const motion of motions) {
            const attack = fixture({ ...tuning, attackDamage: 0 }, 6)
            attack.hero.x = x
            attack.bossTurn = turn
            const source = add(attack, 'boss', x - range * Math.cos(bearing), range * Math.sin(bearing))
            const walk = { ...motion, dash: false }
            step(attack, motion)
            const mark = attack.threat
            const { hero } = attack
            const travel = Math.hypot(hero.x - x, hero.z)
            const lead = (mark.kind === 'line' ? tuning.bossChargeLead : tuning.bossSlamLead) * Math.min(travel / DT, tuning.heroSpeed)
            let targetX = travel ? hero.x + (hero.x - x) / travel * lead : hero.x
            let targetZ = travel ? hero.z + hero.z / travel * lead : hero.z
            const radius = Math.hypot(hero.x, hero.z)
            if (mark.kind === 'line' && radius > 1 && travel) {
              // A charge follows the same speed around the island and away from its center.
              const vx = (hero.x - x) / travel * lead, vz = hero.z / travel * lead
              const angle = Math.atan2(hero.z, hero.x) + (hero.x * vz - hero.z * vx) / radius ** 2
              const reach = Math.max(0, radius + (hero.x * vx + hero.z * vz) / radius)
              targetX = Math.cos(angle) * reach
              targetZ = Math.sin(angle) * reach
            }
            const projection = Math.max(1, Math.hypot(targetX, targetZ) / tuning.islandRadius)
            targetX /= projection
            targetZ /= projection
            const locked = [mark.x, mark.z, mark.dx, mark.dz, mark.length]
            if (turn === 'slam' && range < 5) {
              assert.equal(mark.kind, 'slam')
              near(mark.x, targetX)
              near(mark.z, targetZ)
            } else {
              assert.equal(mark.kind, 'line')
              const aim = Math.atan2(targetZ - source.z, targetX - source.x)
              near(mark.dx, Math.cos(aim))
              near(mark.dz, Math.sin(aim))
              assert.ok(Math.hypot(mark.x + mark.dx * mark.length, mark.z + mark.dz * mark.length) <= tuning.islandRadius + tolerance)
            }
            // Apply the new input on the tick containing the reaction time.
            frames(attack, Math.floor((mark.kind === 'slam' ? .44 : .35) / DT), walk)
            assert.equal(mark.active, false)
            assert.deepEqual([mark.x, mark.z, mark.dx, mark.dz, mark.length], locked)
            assertEscape(attack, `${turn}: no escape at x=${x}, range=${range}, bearing=${bearing}, motion=${JSON.stringify(motion)}`)
          }
        }
      }
    }
  }

  const tuning = { ...TUNING, attackDamage: 0 }
  for (let i = 0; i < 16; i++) {
    const angle = i * Math.PI / 8
    const x = Math.cos(angle), z = Math.sin(angle)
    const approaches = [[0, -z, x], [0, z, -x], [.5, x, z]]
    for (const [inset, moveX, moveZ] of approaches) {
      const motion = { ...idle, x: moveX, z: moveZ }
      for (const range of [2.5, 4.4, 5.5, 7]) {
        for (const turn of ['slam', 'charge']) {
          const attack = fixture(tuning, 6)
          const rim = tuning.islandRadius - inset
          Object.assign(attack.hero, { x: rim * x, z: rim * z })
          attack.bossTurn = turn
          const source = add(attack, 'boss', (rim - range) * x, (rim - range) * z)
          step(attack, motion)
          const far = range >= 5.5
          const kind = !far && turn === 'slam' ? 'slam' : 'line'
          assert.equal(attack.threat?.kind, kind)
          frames(attack, kind === 'slam' ? Math.floor(.44 / DT) : 21, motion)
          assertEscape(attack, `${turn}: no rim escape at angle=${angle}, range=${range}, motion=${JSON.stringify(motion)}`)
          if (far && turn === 'slam') {
            until(attack, () => source.state === 'recover', 180)
            assert.equal(attack.bossTurn, 'slam')
          }
        }
      }
    }
  }

  // D1 replay: the old warning gave no keyboard escape from this position.
  const replay = fixture(tuning, 6)
  Object.assign(replay.hero, { x: 4.19449898678728, z: 15.440407321370783 })
  replay.bossTurn = 'charge'
  add(replay, 'boss', 4.446800462046249, 13.077044476090377)
  frames(replay, 22, right)
  assert.equal(replay.threat?.kind, 'line')
  assertEscape(replay, 'D1 replay: no keyboard escape after 0.35 s')
})

test('packs stay close, marks recheck clearance and capacity, and a wave waits for all entries', () => {
  const opening = createRun({ seed: 14 }).queue
  assert.deepEqual(opening.slice(0, 2).map(pack => pack.size), [1, 1])
  assert.ok(opening[2].size > 1 && opening[2].due > opening[0].due + TUNING.entryDuration / DT)
  const waves = RULE_TUNING.waves.map((wave, i) => i === 2 ? { ...wave, packSize: 3, blobSpeed: 3.8 } : wave)
  const tuning = { ...RULE_TUNING, waves, packSpacing: 0.08, hearts: 100, attackDamage: 0, separationSpeed: 0 }
  const run = createRun({ seed: 14, wave: 3, tuning })
  frames(run, 47)
  assert.equal(run.marks.length, 1)
  assert.equal(run.marks[0].type, 'spitter')
  const mark = run.marks[0]
  assert.ok(distance(mark, run.hero) >= 6)
  near(mark.time, 46 * DT)
  Object.assign(run.hero, { x: mark.x, z: mark.z })
  step(run, idle)
  assert.equal(step(run, idle).some(e => e.type === 'spawn'), false)
  assert.equal(run.marks[0], mark)
  assert.equal(mark.time, 0)
  assert.ok(distance(mark, run.hero) >= 6)
  for (let i = 0; i < 120; i++) add(run, 'blob', 0, 0)
  frames(run, 50)
  assert.equal(run.enemies.length, 120)
  assert.ok(run.marks.includes(mark))
  run.enemies.pop()
  const delayed = step(run, idle).find(e => e.type === 'spawn')
  assert.equal(delayed.id, mark.id)
  assert.equal(run.enemies.length, 120)
  assert.ok(distance(delayed, run.hero) >= 6)
  const counts = { blob: 0, boar: 0, spitter: 1 }
  Object.assign(run.hero, { x: 0, z: 0 })
  let packIds
  const entryTicks = new Map()
  for (let i = 0; i < 2300 && run.status === 'fighting'; i++) {
    run.enemies.length = 0
    const previousId = run.nextId
    const events = step(run, idle)
    const pack = run.marks.filter(mark => mark.id >= previousId && mark.type === 'blob')
    if (!packIds && pack.length === 3) {
      packIds = pack.map(mark => mark.id)
      for (const [j, mark] of pack.entries()) {
        const inset = 16 - Math.hypot(mark.x, mark.z)
        assert.ok(inset >= .5 - 1e-9 && inset <= 2.6 + 1e-9)
        for (const other of pack.slice(0, j)) {
          assert.ok(distance(mark, other) >= 1.1 && distance(mark, other) < 9)
        }
      }
    }
    for (const e of events) {
      if (e.type === 'spawn') {
        counts[e.enemy]++
        assert.ok(distance(e, run.hero) >= 6)
        if (packIds?.includes(e.id)) {
          entryTicks.set(e.id, run.tick)
          const enemy = run.enemies.find(enemy => enemy.id === e.id)
          assert.equal(enemy.speed, 3.8)
          assert.ok(enemy.pace >= .92 && enemy.pace <= 1.08)
        }
      }
    }
    if (run.queue.length || run.marks.length || run.enemies.length) assert.equal(run.status, 'fighting')
  }
  assert.equal(entryTicks.size, 3)
  const span = entryTicks.get(packIds[2]) - entryTicks.get(packIds[0])
  assert.ok(span <= 15)
  for (let i = 1; i < packIds.length; i++) {
    assert.ok(entryTicks.get(packIds[i]) - entryTicks.get(packIds[i - 1]) >= 3)
  }
  assert.deepEqual(counts, { blob: 27, boar: 4, spitter: 2 })
  assert.equal(run.status, 'breath')
  assert.equal(run.remaining, 0)

  const shipped = [[31, 0, 0], [38, 3, 0], [75, 5, 3], [83, 6, 5], [102, 8, 6]]
  for (const [i, expected] of shipped.entries()) {
    const wave = createRun({ seed: 14, wave: i + 1 })
    const counts = { blob: 0, boar: 0, spitter: 0 }
    while (wave.status === 'fighting' && wave.tick < 3300) {
      for (const event of step(wave, idle)) if (event.type === 'spawn') counts[event.enemy]++
      wave.enemies.length = 0
    }
    assert.deepEqual(Object.values(counts), expected, `wave ${i + 1}`)
    assert.equal(wave.status, 'breath')
  }
  const big = createRun({ tuning: { ...TUNING, waves: [{ ...TUNING.waves[0], blob: 43, packSize: 40 }] } })
  until(big, () => big.marks.filter(mark => mark.gate).length === 40, 150)

  const movedPack = createRun({ seed: 14, wave: 3, tuning })
  until(movedPack, () => movedPack.marks.some(mark => mark.gate))
  const member = movedPack.marks.find(mark => mark.gate)
  Object.assign(movedPack.hero, { x: member.x, z: member.z })
  frames(movedPack, 48)
  assert.ok(movedPack.marks.includes(member))
  assert.ok(distance(member, movedPack.hero) >= 6)
  assert.equal(member.time, 0)
  frames(movedPack, 47)
  assert.ok(movedPack.marks.includes(member))
  assert.equal(step(movedPack, idle).find(e => e.id === member.id)?.type, 'spawn')

  const entry = createRun({ wave: 6 })
  entry.queue[0].due = 1
  assert.deepEqual(step(entry, idle), [])
  assert.equal(entry.queue.length, 1)
  assert.equal(entry.status, 'fighting')
  assert.deepEqual(step(entry, idle), [])
  const boss = entry.marks[0]
  assert.equal(boss.type, 'boss')
  assert.equal(boss.time, 0)
  assert.equal(entry.enemies.length, 0)
  assert.equal(entry.status, 'fighting')
  assert.deepEqual(frames(entry, 47), [])
  Object.assign(entry.hero, { x: boss.x, z: boss.z })
  assert.deepEqual(step(entry, idle), [])
  assert.ok(distance(boss, entry.hero) >= 6)
  assert.equal(boss.time, 0)
  assert.deepEqual(frames(entry, 47), [])
  const spawn = step(entry, idle)
  assert.equal(spawn.length, 1)
  assert.equal(spawn[0].type, 'bossSpawn')
  assert.equal(spawn[0].id, boss.id)
})

test('offers are distinct and exclude max rank, freeze time and apply one pick without carrying dash', () => {
  const run = fixture()
  run.cards.hands = 3
  step(run, idle)
  assert.equal(run.status, 'breath')
  frames(run, 59)
  assert.equal(run.status, 'breath')
  step(run, { ...right, dash: true })
  assert.equal(run.status, 'choosing')
  assert.equal(new Set(run.choices.map(c => c.id)).size, 3)
  assert.ok(run.choices.every(c => c.id !== 'hands'))
  const frozen = structuredClone(run)
  assert.deepEqual(frames(run, 120, { ...right, dash: true }), [])
  assert.deepEqual(run, frozen)
  const pick = run.choices[0]
  choose(run, 0)
  assert.equal(run.cards[pick.id], 1)
  assert.equal(run.wave, 2)
  near(run.hero.dashCooldown, 1.6)
  assert.equal(frames(run, 120, { ...right, dash: true }).some(e => e.type === 'dash'), false)
  step(run, idle)
  assert.equal(step(run, { ...right, dash: true }).some(e => e.type === 'dash'), true)
})

test('each rank changes all six card effects and secondary hits do not stack twice', () => {
  const stats = { hp: 10000, radius: 0.5 }
  const enemies = { ...RULE_TUNING.enemies, blob: stats }
  const waves = RULE_TUNING.waves.map(wave => ({ ...wave, blobSpeed: 0 }))
  for (let rank = 1; rank <= 3; rank++) {
    const run = fixture({ enemies, waves, attackDamage: 10, separationSpeed: 0 })
    run.cards.sparks = rank
    run.cards.hands = rank
    const first = add(run, 'blob', 6, 0)
    const other = add(run, 'blob', 7, 0)
    const out = add(run, 'blob', 8.1, 0)
    const fires = []
    for (let i = 0; i < 100; i++) {
      const events = step(run, idle)
      if (events.some(e => e.type === 'fire')) fires.push(i)
      for (const spark of events.filter(e => e.type === 'spark2')) assert.equal(spark.targetId, other.id)
    }
    const rate = [1.08, 1.16, 1.24][rank - 1]
    assert.deepEqual(fires, [0, 1, 2, 3, 4].map(n => Math.ceil(n * 33 / rate)).filter(t => t < 100))
    assert.equal(first.hp, 10000 - 10 * fires.length)
    assert.equal(other.hp, 10000 - [7, 9, 12][rank - 1] * fires.length)
    assert.equal(out.hp, 10000)
    other.x = 6
    other.z = 3.41
    run.attackClock = 0
    assert.ok(!step(run, idle).some(e => e.type === 'spark2'))
    assert.equal(out.hp, 10000)
    out.x = 10
    run.attackClock = 0
    assert.ok(!step(run, idle).some(e => e.type === 'spark2'))

    const ring = fixture({ enemies, waves, separationSpeed: 0 })
    ring.cards.stars = rank
    const inside = add(ring, 'blob', 2.55, 0)
    const outside = add(ring, 'blob', 3.16, 0)
    frames(ring, 91)
    assert.equal(inside.hp, 10000 - 3 * [4, 5, 7][rank - 1])
    assert.equal(outside.hp, 10000)

    const thunder = fixture({ ...TUNING, enemies, waves, attackDamage: 0, separationSpeed: 0 })
    thunder.cards.thunder = rank
    const lone = add(thunder, 'blob', 2.5, 0)
    const radius = [1.6, 1.85, 2.1][rank - 1]
    const middle = add(thunder, 'blob', 7, 0)
    const left = add(thunder, 'blob', 7 - radius + .01, 0)
    const right = add(thunder, 'blob', 7 + radius - .01, 0)
    const beyond = add(thunder, 'blob', 7, radius + .01)
    assert.equal(frames(thunder, 179).some(e => e.type === 'thunder'), false)
    const strike = step(thunder, idle).find(e => e.type === 'thunder')
    assert.equal(strike.x, 7)
    near(strike.radius, radius)
    for (const enemy of [left, middle, right]) assert.equal(enemy.hp, 10000 - [10, 15, 20][rank - 1])
    assert.equal(lone.hp, 10000)
    assert.equal(beyond.hp, 10000)

    const fire = fixture({ enemies, waves })
    fire.cards.fire = rank
    const burned = add(fire, 'blob', 2, 0)
    const safe = add(fire, 'blob', 2, 1.76)
    frames(fire, 11, { ...idle, x: 1, dash: true })
    assert.ok(fire.trails.length > 0)
    frames(fire, 19)
    near(burned.hp, 10000 - [32, 40, 48][rank - 1] * 0.5)
    assert.equal(safe.hp, 10000)
    frames(fire, 150)
    near(burned.hp, 10000 - [32, 40, 48][rank - 1] * 2.5)
    assert.equal(fire.trails.length, 0)

    const health = fixture()
    health.status = 'choosing'
    health.cards.heart = rank - 1
    health.choices = [{ id: 'heart', rank }]
    health.hero.maxHearts = 4 + rank
    health.hero.hearts = rank === 3 ? 7 : 2
    choose(health, 0)
    assert.equal(health.hero.maxHearts, 5 + rank)
    assert.equal(health.hero.hearts, rank === 3 ? 8 : Math.min(5 + rank, 6))
  }

  // Circling without a dash and without reading the marks loses at these distances. With frequent dashes it usually wins.
  for (const radius of [2, 5, 9, 13, 15.9]) {
    const circle = createRun({ seed: 3, wave: 6 })
    while (circle.status === 'fighting' && circle.tick < 60 / DT) {
      const { x, z } = circle.hero
      const r = Math.hypot(x, z) || .01, out = radius - r
      const moveX = x / r * out - z / r, moveZ = z / r * out + x / r
      const length = Math.hypot(moveX, moveZ) || 1
      step(circle, { ...idle, x: circle.tick ? moveX / length : 1, z: moveZ / length })
    }
    assert.equal(circle.status, 'lost', `circle without a dash at ${radius}`)
  }
})

test('boss death wins a same-tick trade, clears danger and a new run has no leftovers', () => {
  const run = fixture({ attackDamage: 10 }, 6)
  run.cards = { sparks: 0, hands: 0, stars: 0, thunder: 0, fire: 0, heart: 0 }
  const boss = add(run, 'boss', -2, 0, { hp: 10 })
  run.hero.hearts = 1
  run.specialGap = 100
  run.trails.push({ x0: 3, z0: 0, x1: 6, z1: 0, time: 0, duration: 2 })
  assert.deepEqual(step(run, idle).filter(e => ['hurt', 'death', 'won'].includes(e.type)).map(e => e.type), ['hurt', 'death', 'won'])
  assert.equal(boss.hp, 0)
  assert.equal(run.hero.hearts, 0)
  assert.equal(run.status, 'won')
  assert.equal(run.threat, null)
  assert.deepEqual(run.trails, [])
  for (const [wave, expected] of [[1, 'lost'], [1, 'breath'], [6, 'won']]) {
    const ending = fixture({}, wave)
    const owner = add(ending, wave === 6 ? 'boss' : 'boar', -4, 0)
    step(ending, idle)
    assert.equal(ending.threat?.sourceId, owner.id)
    if (expected === 'lost') {
      ending.hero.hearts = 1
      add(ending, 'blob', .1, 0)
    } else {
      // Force the last enemy out while its live warning is still assigned.
      ending.enemies.length = 0
    }
    step(ending, idle)
    assert.equal(ending.status, expected)
    assert.equal(ending.threat, null)
  }
  const fresh = createRun({ seed: run.seed, tuning: RULE_TUNING })
  assert.equal(fresh.status, 'fighting')
  assert.equal(fresh.hero.hearts, 4)
  assert.equal(fresh.wave, 1)
  assert.equal(fresh.tick, 0)
  assert.equal(fresh.lastHit, null)
  assert.equal(fresh.bossTurn, 'slam')
  assert.deepEqual(fresh.enemies, [])
  assert.deepEqual(Object.values(fresh.cards), [0, 0, 0, 0, 0, 0])
})
