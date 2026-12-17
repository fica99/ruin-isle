import { TUNING } from './tuning.js'

export const CARDS = [
  ['sparks', 'More Sparks', n => `Second spark deals ${n} damage`, (a,b) => `Second spark damage ${a} to ${b}`],
  ['hands', 'Quick Hands', n => `Attack ${n * 100}% faster`, (a,b) => `Attack ${b * 100}% faster, was ${a * 100}%`],
  ['stars', 'Star Ring', n => `Nearby enemies take ${n} damage per pulse`, (a,b) => `Damage per pulse ${a} to ${b}`],
  ['thunder', 'Thunder', n => `Strike a crowd for ${n} damage`, (a,b) => `Wider bolt. Damage ${a} to ${b}`],
  ['fire', 'Fire Dash', n => `Dash trail deals ${n} damage per second`, (a,b) => `Trail damage per second ${a} to ${b}`],
  ['heart', 'Big Heart', n => `+${n} max heart. Heal ${TUNING.heartHeal} now`,
    (a,b) => `Max hearts ${TUNING.hearts + a} to ${TUNING.hearts + b}. Heal ${TUNING.heartHeal} now`],
].map(([id, name, first, upgrade]) => {
  const values = TUNING.cardValues[id]
  return { id, name, lines: values.map((value,i) => i ? upgrade(values[i-1],value) : first(value)) }
})
