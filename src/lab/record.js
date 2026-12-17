import { choose, step } from '../sim.js';
import { LEVELS } from '../levels/index.js';

const PIECE = 30 * 60, HISTORY = 60 * 60, CHECK = 600;
const INITIAL = 0x811c9dc5;
const copy = value => JSON.parse(JSON.stringify(value));

function hash(text, from = INITIAL) {
  let value = from;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193);
  return value >>> 0;
}

const fingerprint = (run, trail) => hash(JSON.stringify(run), trail).toString(16).padStart(8, '0');
const number = n => Object.is(n, -0) ? '-0' : String(n);

function pack({ x = 0, z = 0, strike, dash, jump }) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('Recording needs finite movement numbers');
  return `${number(x)},${number(z)},${strike ? 's' : ''}${dash ? 'd' : ''}${jump ? 'j' : ''}`;
}

const piece = (run, calls, time, trail) => ({ start: copy(run), runs: [], calls, time, trail });
const noteOrder = (trail, token, events) => hash(JSON.stringify(events), hash(token + '\n', trail));

export function createRecorder(start, { rolling = false } = {}) {
  let run = start, calls = 0, time = 0, pace = start.pace, trail = INITIAL;
  let pieces = [piece(run, 0, 0, trail)], checks = [];

  function add(next, token, events) {
    if (next !== run) {
      // The applied order belongs to the old run. Use the new run as the new starting point.
      run = next;
      calls = time = 0;
      pace = next.pace;
      trail = INITIAL;
      pieces = [piece(next, 0, 0, trail)];
      checks = [];
      return;
    }
    const current = pieces.at(-1), last = current.runs.at(-1);
    if (last?.token === token && token[0] !== '#') last.count++;
    else current.runs.push({ token, count: 1 });
    trail = noteOrder(trail, token, events);
    if (token[0] === '#') return;
    calls++;
    time += 1 / pace;
    pace = run.pace;
    if (calls % CHECK === 0) checks.push([calls, fingerprint(run, trail)]);
    if (!rolling || time - current.time < PIECE - 1e-8) return;
    pieces.push(piece(run, calls, time, trail));
    while (pieces.length > 1 && time - pieces[1].time >= HISTORY - 1e-8) pieces.shift();
    checks = checks.filter(([at]) => at > pieces[0].calls);
  }

  function take() {
    const first = pieces[0], { start } = first;
    const runs = pieces.flatMap(p => p.runs);
    const orders = runs.map(({ token, count }) => count === 1 ? token : `${count}*${token}`).join(' ');
    return { v: 1, level: start.level, seed: start.seed, start: copy(start), calls: calls - first.calls, orders,
      end: fingerprint(run, trail), checks: checks.map(([at, end]) => [at - first.calls, end]),
      ...(first.calls ? { trace: first.trail } : {}) };
  }

  return {
    order: (next, order, events) => add(next, pack(order), events),
    choose(next, index, events) {
      if (!Number.isInteger(index) || index < 0 || index > 2) throw new Error('Invalid recorded card choice');
      add(next, `#${index}`, events);
    },
    take
  };
}

const decimal = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const orderPattern = new RegExp(`^(?:([1-9]\\d*)\\*)?(${decimal}),(${decimal}),(s?d?j?)$`);
const choicePattern = /^#([0-2])$/;
const validHash = value => typeof value === 'string' && /^[0-9a-f]{8}$/.test(value);

function unpack(orders, calls) {
  let left = calls;
  const actions = (orders === '' ? [] : orders.split(' ')).map(token => {
    const card = token.match(choicePattern);
    if (card) return { choice: +card[1], token };
    const match = token.match(orderPattern);
    if (!match) throw new Error(`Malformed recording order ${token}`);
    const [, countText = '1', x, z, press] = match, count = +countText;
    if (!Number.isSafeInteger(count) || count > left || !Number.isFinite(+x) || !Number.isFinite(+z)) {
      throw new Error(`Malformed recording order ${token}`);
    }
    left -= count;
    return { count, token: token.replace(/^[1-9]\d*\*/, ''), order: { x: +x, z: +z,
      strike: press.includes('s'), dash: press.includes('d'), jump: press.includes('j') } };
  });
  if (left) throw new Error('Recording call count does not match its orders');
  return actions;
}

function collect(run, orders, calls, expected, trail) {
  const actions = unpack(orders, calls);
  const events = [];
  let n = 0, firstDifference = null, checkAt = 0;
  for (const action of actions) {
    if (action.choice !== undefined) {
      // An earlier divergent order can prevent the offer, so use the sim's no-op in that case.
      const result = choose(run, action.choice);
      events.push(...result);
      trail = noteOrder(trail, action.token, result);
      continue;
    }
    for (let i = 0; i < action.count; i++) {
      const result = step(run, action.order);
      events.push(...result);
      trail = noteOrder(trail, action.token, result);
      n++;
      if (expected.checks[checkAt]?.[0] === n) {
        if (fingerprint(run, trail) !== expected.checks[checkAt][1]) firstDifference ??= n;
        checkAt++;
      }
    }
  }
  if (fingerprint(run, trail) !== expected.end) firstDifference ??= calls;
  return { run, events, same: firstDifference === null, firstDifference };
}

export function replay(recording) {
  if (recording?.v !== 1) throw new Error('Unsupported recording version');
  const { start, level, seed, orders, calls, end, checks = [], trace = INITIAL } = recording;
  if (typeof orders !== 'string' || !Number.isSafeInteger(calls) || calls < 0 || !validHash(end) ||
    typeof level !== 'string' || !Object.hasOwn(LEVELS, level) || start?.level !== level || start.seed !== seed ||
    !start.hero || !start.tuning || !Array.isArray(start.enemies) || !Array.isArray(start.marks) || trace !== (trace >>> 0) ||
    !Array.isArray(checks) || checks.some((item, i) => !Array.isArray(item) || !Number.isSafeInteger(item[0]) || item[0] <= (checks[i - 1]?.[0] ?? 0) ||
      item[0] > calls || !validHash(item[1]))) throw new Error('Malformed recording');
  return collect(copy(start), orders, calls, { end, checks }, trace);
}
