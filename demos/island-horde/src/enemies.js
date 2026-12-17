export const DT = 1 / 60
export const EPSILON = 1e-9

export function distanceSquared(x, z) {
  return x * x + z * z
}

export function segmentDistanceSquared(x, z, dx, dz) {
  const span = distanceSquared(dx, dz)
  const along = span ? Math.max(0, Math.min(1, (x * dx + z * dz) / span)) : 0
  return distanceSquared(x - dx * along, z - dz * along)
}

export function rimDistance(x, z, dx, dz, radius) {
  const along = x * dx + z * dz
  return Math.max(0, Math.sqrt(Math.max(0, along * along + radius * radius - x * x - z * z)) - along)
}

export function contain(body, radius) {
  const length = distanceSquared(body.x, body.z)
  if (length > radius * radius) {
    const scale = radius / Math.sqrt(length)
    body.x *= scale
    body.z *= scale
  }
}

export function countdown(time) {
  return time > DT + EPSILON ? time - DT : 0
}

export function makeEnemy(run, { id, type, x, z }) {
  const { hp, radius, speed } = run.tuning.enemies[type]
  const distance = Math.sqrt(distanceSquared(run.hero.x - x, run.hero.z - z)) || 1
  return {
    id, type, x, z, px: x, pz: z, fx: (run.hero.x - x) / distance, fz: (run.hero.z - z) / distance,
    radius, hp, speed: type === 'blob' ? run.tuning.waves[run.wave - 1].blobSpeed : speed,
    pace: .92 + .16 * ((Math.imul(id ^ (id >>> 5), 0x9e3779b1) >>> 0) / 4294967295),
    age: 0, state: 'walk', stateTime: 0, stateDuration: 0,
    waitingSince: -1, lobCooldown: 0, starCooldown: 0,
  }
}

function state(enemy, name, duration = 0) {
  if (enemy.state === name) return
  enemy.state = name
  enemy.stateTime = 0
  enemy.stateDuration = duration
}

function startSpecial(run, enemy, events) {
  const { tuning: t, hero } = run
  const boss = enemy.type === 'boss'
  const ball = enemy.type === 'spitter'
  const close = boss && distanceSquared(hero.x - enemy.x, hero.z - enemy.z) <= 5 ** 2
  const slam = close && run.bossTurn === 'slam'
  const line = !ball && !slam
  const kind = line ? 'line' : ball ? 'ball' : 'slam'
  const duration = line ? (boss ? t.bossChargeWarning : t.boarWarning) : ball ? t.lobFlight : t.bossSlamWarning
  const target = { x: hero.x, z: hero.z }
  if (boss) {
    const dx = hero.x - hero.px
    const dz = hero.z - hero.pz
    const lead = (line ? t.bossChargeLead : t.bossSlamLead) / Math.max(DT, Math.hypot(dx, dz) / t.heroSpeed)
    target.x += dx * lead
    target.z += dz * lead
    const r = Math.hypot(hero.x, hero.z)
    if (line && r > 1) {
      // Follow the run around the island, so that circling does not outrun the charge.
      const turn = (hero.x * dz - hero.z * dx) / (r * r) * lead
      const out = Math.max(0, 1 + (dx * hero.x + dz * hero.z) / (r * r) * lead)
      target.x = (hero.x * Math.cos(turn) - hero.z * Math.sin(turn)) * out
      target.z = (hero.x * Math.sin(turn) + hero.z * Math.cos(turn)) * out
    }
    contain(target, t.islandRadius)
  }
  const aimX = target.x - enemy.x
  const aimZ = target.z - enemy.z
  const distance = Math.hypot(aimX, aimZ)
  if (distance > EPSILON) {
    enemy.fx = aimX / distance
    enemy.fz = aimZ / distance
  }
  const chargeDistance = boss ? t.bossChargeDistance : t.chargeDistance
  const length = line ? Math.min(chargeDistance, rimDistance(enemy.x, enemy.z, enemy.fx, enemy.fz, t.islandRadius)) : 0
  run.threat = {
    id: run.nextId++, kind, sourceId: enemy.id, time: 0, duration, active: false,
    x: line ? enemy.x : target.x, z: line ? enemy.z : target.z,
    dx: line ? enemy.fx : 0, dz: line ? enemy.fz : 0, length, width: line ? enemy.radius * 2 : 0,
    radius: ball ? t.blastRadius : slam ? t.bossSlamRadius : 0, fromX: enemy.x, fromZ: enemy.z,
  }
  if (close) run.bossTurn = slam ? 'charge' : 'slam'
  if (ball) enemy.lobCooldown = t.lobInterval
  enemy.waitingSince = -1
  state(enemy, line ? 'warn' : ball ? 'lob' : 'slam', duration)
  events.push({ type: 'warn', kind })
}

export function endSpecial(run) {
  run.threat = null
  run.specialGap = run.tuning.specialGap
}

function advanceSpecial(run, enemy, events, hurt) {
  const { threat, tuning: t, hero } = run
  const chargeSpeed = enemy.type === 'boss' ? t.bossChargeSpeed : t.chargeSpeed
  const advance = Math.min(DT, threat.duration - threat.time)
  threat.time = Math.min(threat.duration, threat.time + DT)
  if (enemy.state === 'charge') {
    const x = threat.x + threat.dx * Math.min(threat.length, threat.time * chargeSpeed)
    const z = threat.z + threat.dz * Math.min(threat.length, threat.time * chargeSpeed)
    const reach = t.heroRadius + enemy.radius
    const relativeX = hero.px - enemy.x
    const relativeZ = hero.pz - enemy.z
    const fraction = advance / DT
    const sweepX = x - enemy.x - (hero.x - hero.px) * fraction
    const sweepZ = z - enemy.z - (hero.z - hero.pz) * fraction
    if (advance > 0 && segmentDistanceSquared(relativeX, relativeZ, sweepX, sweepZ) <= reach * reach) {
      hurt(enemy.type === 'boss' ? 'boss-charge' : 'boar')
    }
    enemy.x = x
    enemy.z = z
    if (threat.time + EPSILON >= threat.duration) {
      state(enemy, enemy.type === 'boss' ? 'recover' : 'dizzy', enemy.type === 'boss' ? t.bossRecovery : t.boarDizzy)
      endSpecial(run)
    }
    return
  }
  if (threat.time + EPSILON < threat.duration) return
  threat.active = true
  if (threat.kind === 'line') {
    threat.time = 0
    threat.duration = threat.length / chargeSpeed
    state(enemy, 'charge', threat.duration)
    if (threat.length <= EPSILON) {
      state(enemy, enemy.type === 'boss' ? 'recover' : 'dizzy', enemy.type === 'boss' ? t.bossRecovery : t.boarDizzy)
      endSpecial(run)
    }
    return
  }
  const { x, z, radius } = threat
  const slam = threat.kind === 'slam'
  events.push({ type: slam ? 'slam' : 'blast', x, z, radius })
  if (distanceSquared(hero.x - x, hero.z - z) <= (radius + t.heroRadius) ** 2) hurt(slam ? 'boss-slam' : 'spitter')
  state(enemy, slam ? 'recover' : 'hold', slam ? t.bossRecovery : 0)
}

function movable(enemy) {
  return enemy.state === 'walk' || enemy.state === 'hold' || enemy.state === 'retreat'
}

export function makeGrid(t) {
  const cellSize = 2 * Math.max(...Object.values(t.enemies).map(enemy => enemy.radius))
  const width = Math.ceil(2 * t.islandRadius / cellSize) + 3
  return {
    cellSize, width, head: new Int32Array(width * width), next: new Int32Array(t.enemyCap),
    cells: new Int32Array(t.enemyCap), pushX: new Float64Array(t.enemyCap), pushZ: new Float64Array(t.enemyCap),
  }
}

function separate(run) {
  const { enemies, tuning: t } = run
  if (enemies.length < 2) return
  const { cellSize, width, head, next, cells, pushX, pushZ } = run.grid
  head.fill(-1)
  pushX.fill(0, 0, enemies.length)
  pushZ.fill(0, 0, enemies.length)
  for (let i = 0; i < enemies.length; i++) {
    const { x, z } = enemies[i]
    const cell = 1 + Math.floor((x + t.islandRadius) / cellSize) + width * (1 + Math.floor((z + t.islandRadius) / cellSize))
    cells[i] = cell
    next[i] = head[cell]
    head[cell] = i
  }
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i]
    if (!movable(a)) continue
    const cell = cells[i]
    for (let row = -width; row <= width; row += width) {
      for (let col = -1; col <= 1; col++) {
        for (let j = head[cell + row + col]; j !== -1; j = next[j]) {
          const b = enemies[j]
          const shares = movable(b)
          if (i === j || (shares && j > i)) continue
          const dx = a.x - b.x
          const dz = a.z - b.z
          const reach = a.radius + b.radius
          const squared = distanceSquared(dx, dz)
          if (squared >= reach * reach) continue
          const distance = Math.sqrt(squared)
          const overlap = (reach - distance) / (shares ? 2 : 1)
          const x = distance ? dx * overlap / distance : overlap
          const z = distance ? dz * overlap / distance : 0
          pushX[i] += x
          pushZ[i] += z
          if (shares) {
            pushX[j] -= x
            pushZ[j] -= z
          }
        }
      }
    }
  }
  const limit = t.separationSpeed * DT
  for (let i = 0; i < enemies.length; i++) {
    const x = pushX[i]
    const z = pushZ[i]
    if (!x && !z) continue
    const scale = Math.min(1, limit / Math.sqrt(distanceSquared(x, z)))
    enemies[i].x += x * scale
    enemies[i].z += z * scale
    contain(enemies[i], t.islandRadius)
  }
}

export function stepEnemies(run, events, hurt) {
  const { enemies, hero, tuning: t } = run
  run.specialGap = countdown(run.specialGap)
  let candidate = null
  for (const enemy of enemies) {
    enemy.px = enemy.x
    enemy.pz = enemy.z
    enemy.age += DT
    enemy.stateTime += DT
    enemy.lobCooldown = countdown(enemy.lobCooldown)
    enemy.starCooldown = countdown(enemy.starCooldown)
    if (run.threat?.sourceId === enemy.id) {
      if (enemy.state === 'warn' || enemy.state === 'charge' || enemy.state === 'lob' || enemy.state === 'slam') {
        advanceSpecial(run, enemy, events, hurt)
        continue
      }
      endSpecial(run)
    }
    if (enemy.state === 'dizzy' || enemy.state === 'recover') {
      if (enemy.stateTime + EPSILON < enemy.stateDuration) continue
      state(enemy, 'walk')
    }

    const dx = hero.x - enemy.x
    const dz = hero.z - enemy.z
    const distance = Math.sqrt(distanceSquared(dx, dz))
    if (distance) {
      enemy.fx = dx / distance
      enemy.fz = dz / distance
    }
    let vx = enemy.fx
    let vz = enemy.fz
    let speed = enemy.speed * enemy.pace
    let ready = false
    if (enemy.type === 'spitter') {
      // Stop at the band boundary so approach and retreat cannot overshoot it.
      if (distance > t.spitterFar + EPSILON) {
        state(enemy, 'walk')
        speed = Math.min(speed, (distance - t.spitterFar) / DT)
      } else if (distance < t.spitterNear - EPSILON) {
        state(enemy, 'retreat')
        speed = Math.min(speed, (t.spitterNear - distance) / DT)
        vx = -vx
        vz = -vz
      } else {
        state(enemy, 'hold')
        ready = !enemy.lobCooldown
        const side = enemy.id % 2 ? 1 : -1
        vx = -enemy.fz * side
        vz = enemy.fx * side
        speed = t.spitterStrafeSpeed * enemy.pace
        const radial = (t.spitterNear + t.spitterFar) / 2 - distance
        enemy.x -= enemy.fx * Math.max(-speed * DT, Math.min(speed * DT, radial))
        enemy.z -= enemy.fz * Math.max(-speed * DT, Math.min(speed * DT, radial))
      }
    } else if (enemy.type !== 'blob') {
      const range = enemy.type === 'boss' ? t.attackRange : t.specialRange
      ready = distance <= range
      if (ready && enemy.type === 'boar') speed = t.boarWaitSpeed * enemy.pace
    }
    if (ready) {
      if (enemy.waitingSince < 0) enemy.waitingSince = run.tick
      if (!candidate || enemy.waitingSince < candidate.waitingSince ||
          (enemy.waitingSince === candidate.waitingSince && enemy.id < candidate.id)) candidate = enemy
    } else {
      enemy.waitingSince = -1
    }
    const travel = enemy.type === 'spitter' ? speed * DT : Math.min(speed * DT, distance)
    const weave = enemy.state === 'hold' ? 0 : .09 * Math.sin(enemy.age * (3.3 + enemy.pace) + enemy.id * 2.4)
    enemy.x += (vx - enemy.fz * weave) * travel
    enemy.z += (vz + enemy.fx * weave) * travel
    contain(enemy, t.islandRadius)
  }

  if (candidate && !run.threat && !run.specialGap) {
    startSpecial(run, candidate, events)
  }
  separate(run)
  for (const enemy of enemies) {
    if (enemy.state !== 'walk' || enemy.type === 'spitter') continue
    if (distanceSquared(hero.x - enemy.x, hero.z - enemy.z) <= (enemy.radius + t.heroRadius) ** 2) {
      hurt(enemy.type === 'boss' ? 'boss-touch' : enemy.type)
    }
  }
}
