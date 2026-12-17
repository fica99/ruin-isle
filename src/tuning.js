export const TUNING = {
  hero: { speed: 5.5, ramp: 5, radius: .35, hearts: 5, immune: 54 },
  sword: {
    times: [[5, 6, 9], [5, 6, 9], [7, 6, 17]],
    quick: [[4, 5, 7], [4, 5, 7], [6, 5, 13]],
    damage: [10, 10, 20], arcs: [120, 120, 200], freeze: [3, 3, 6],
    reach: 2.2, advance: .3, aimRange: 2.8, aimAngle: 50
  },
  dash: { distance: 3.6, time: 12, cooldown: 54 },
  jump: { apex: 1.25, air: 40, grace: 6, keep: 8, low: .35, hard: 9 },
  fall: { depth: .35, ticks: 36, margin: .8, immune: 30 },
  blob: { hp: 20, radius: .35, speed: 2.7, range: 2.1, tell: 52, reach: .9, recover: 38 },
  raider: { hp: 40, radius: .45, speed: 3.5, range: 2.1, tell: 57, reach: 2, arc: 100, recover: 48 },
  shade: { hp: 250, radius: .45, speed: 3.5, range: 2.1, tell: 57, reach: 2, arc: 100, recover: 48, leash: 9.55 },
  tusker: { hp: 50, radius: .6, speed: 3, range: 3.7, tell: 54, reach: 8, width: .65, charge: 11, crash: 72, recover: 48 },
  warden: {
    hp: 420, radius: .85, speed: 2.2, wake: 110, recover: 36, tired: 132, vulnerable: 1.5,
    slam: { tell: 60, reach: 2.4 }, sweep: { tell: 63, reach: 3, arc: 180 },
    stones: { times: [54, 90, 126], distances: [1.8, 3.8, 5.8], reach: 1 }
  },
  shadow: {
    hp: 400, radius: 1.1, speed: 2.4, range: 7, leash: 9, wake: 360, recover: 48, tired: 210, vulnerable: 1.5,
    slam: { tell: 66, reach: 2.5, reaction: 30 }, sweep: { tell: 66, reach: 9 },
    last: { tell: 60, reach: 3, pace: .35 }, tries: 3
  },
  temple: {
    crumble: { trigger: -62, speed: 4.4, lead: 5, safe: 3 },
    fight: { enter: 8.5, spawnGap: 4, second: 80, gate: 60, sink: 100 },
    fires: 300, door: 10, fall: { ticks: 600, push: 70, dark: [150, 220, 290, 360], sea: 430, lift: 1.85, sink: 3 }
  },
  fire: { damage: 2 },
  enemy: { gap: 24, spawn: 40, corpse: 40, flinch: 9, flinchGap: 90, push: .3, notice: 8, leash: 11 },
  cards: {
    edgeReach: .35, edgeArc: 20, windRange: 6, windSpeed: 18, windDamage: 15,
    emberTime: 180, emberGap: 15, stormDamage: 15, stormGap: 150, heart: 2
  },
  stage: { gate: 100, wavePause: 90, chestRise: 40, chestReach: 1.75, wakePause: 60, win: 60, retry: 90 }
};
