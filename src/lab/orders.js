const moves = ['forward', 'back', 'left', 'right'];
const taps = ['strike', 'dash', 'jump'];
const known = [...moves, ...taps, 'wait', 'turn left DEGREES', 'turn right DEGREES'].join(', ');
const number = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
const bad = (word, why = 'Unknown order') => new Error(`${why} "${word}". Known orders: ${known}.`);

export function plan(text) {
  if (typeof text !== 'string' || text.length > 8000) throw new Error('Write up to 100 orders in at most 8000 characters.');
  const parts = text.trim().toLowerCase().split(',');
  if (parts.length > 100) throw new Error('At most 100 segments per order.');
  let seconds = 0, total = 0;
  return parts.map(part => {
    const words = part.trim().replace(/\s*\+\s*/g, '+').split(/\s+/);
    const name = words.shift();
    const hold = [], tap = [];
    let time, turn = 0;
    if (name === 'turn') {
      const [dir, degrees] = words;
      if (dir !== 'left' && dir !== 'right') throw bad(dir ?? 'turn', 'Expected a turn direction after');
      if (words.length !== 2 || !number.test(degrees) || +degrees <= 0) throw bad(words[2] ?? degrees ?? 'turn', 'Expected positive degrees at');
      turn = +degrees * Math.PI / 180 * (dir === 'left' ? -1 : 1);
      time = Math.abs(turn) / 2.3;
    } else {
      const actions = name.split('+');
      for (const action of actions) {
        if (moves.includes(action) && !hold.includes(action)) hold.push(action);
        else if (taps.includes(action) && !tap.includes(action)) tap.push(action);
        else if (action !== 'wait' || actions.length !== 1) throw bad(action);
      }
      if (hold.length > 2) throw bad(name, 'Use at most two directions in');
      if (words.length && (!number.test(words[0]) || +words[0] <= 0 || words.length > 1)) {
        throw bad(words[1] ?? words[0], 'Expected positive seconds at');
      }
      time = words.length ? +words[0] : hold.length || name === 'wait' ? .3 : .1;
    }
    const ticks = Math.max(1, Math.round(time * 60));
    seconds += time;
    total += ticks;
    if (seconds > 60 + 1e-9 || total > 3600) throw new Error('At most 60 seconds per order.');
    return { ticks, hold, tap, turn };
  });
}
