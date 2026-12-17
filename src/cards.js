export const CARDS = [
  { id: 'edge', name: 'Long Edge', line: 'Your sword reaches farther and swings wider.' },
  { id: 'wind', name: 'Wind Cut', line: 'A third strike that hits sends a blade of wind forward.' },
  { id: 'ember', name: 'Ember', line: 'Sword hits set enemies alight.' },
  { id: 'storm', name: 'Storm Step', line: 'Dashing through enemies shocks them once every few seconds.' },
  { id: 'heart', name: 'Stone Heart', line: 'Gain two heart containers and fill two hearts.' },
  { id: 'quick', name: 'Quick Hands', line: 'Your three sword strikes finish faster.' }
];

export function seeded(seed, salt) {
  let state = (seed ^ salt) >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let n = state;
    n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
  };
}

export function deal(seed, owned) {
  const random = seeded(seed, owned.length ? 0xf4568ef2 : 0x5582c99c);
  const pool = CARDS.map(card => card.id).filter(id => !owned.includes(id));
  return Array.from({ length: 3 }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]);
}
