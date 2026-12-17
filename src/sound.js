// Every sound is made here, nothing is recorded: wind, grass, blade, stone, chime.
const preference = 'ruin-isle.sound';

export function createSound() {
  let context, output, noise, wind, muted = false, dead = false, lastStep = 0, lastHit = 0;
  try { muted = localStorage.getItem(preference) === 'off'; } catch { /* private mode */ }
  const level = () => muted ? 0 : .8;

  /** Opening the sound device can stop the page for 200 ms, so it happens while the island loads. It stays silent until unlock(). */
  function prepare() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || dead || context) return;
    try {
      context = new Audio();
      output = context.createGain();
      output.gain.value = level();
      const press = context.createDynamicsCompressor();
      press.threshold.value = -18;
      press.ratio.value = 4;
      output.connect(press).connect(context.destination);
      noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    } catch { dead = true; context = undefined; }
  }
  function unlock() {
    prepare();
    if (!context) return;
    if (!wind) startWind();
    if (context.state !== 'running') context.resume().catch(() => {});
  }
  function startWind() {
    const source = context.createBufferSource(), low = context.createBiquadFilter(), high = context.createBiquadFilter();
    wind = context.createGain();
    source.buffer = noise;
    source.loop = true;
    low.type = 'lowpass'; low.frequency.value = 420;
    high.type = 'bandpass'; high.frequency.value = 2300; high.Q.value = .5;
    const hiss = context.createGain();
    hiss.gain.value = .10;
    source.connect(low).connect(wind);
    source.connect(high).connect(hiss).connect(wind);
    wind.gain.value = .05;
    wind.connect(output);
    source.start();
  }
  function shape(gain, at, attack, length) {
    const g = context.createGain();
    g.gain.setValueAtTime(.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(.0001, at + length);
    g.connect(output);
    return g;
  }
  function tone(type, from, to, at, gain, length, attack = .006) {
    const o = context.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + length);
    o.connect(shape(gain, at, attack, length));
    o.start(at);
    o.stop(at + length + .02);
  }
  function hush(from, to, q, at, gain, length, attack = .01, type = 'bandpass') {
    const s = context.createBufferSource(), f = context.createBiquadFilter();
    s.buffer = noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + length);
    s.connect(f).connect(shape(gain, at, attack, length));
    s.start(at, Math.random() * 2);
    s.stop(at + length + .02);
  }
  // Struck metal and glass: a few partials that do not fit a scale.
  const ring = (base, at, gain, length, parts = [1, 2.76, 5.4, 8.93]) => parts.forEach((p, i) => tone('sine', base * p, base * p * .998, at, gain / (i + 1) ** 1.2, length / (1 + i * .55), .002));
  const thud = (at, hz, gain, length) => { tone('sine', hz, hz * .32, at, gain, length); hush(hz * 5, hz * 1.5, .7, at, gain * .7, length * .55, .003, 'lowpass'); };
  const grind = (at, length, gain) => { hush(150, 95, 1.4, at, gain, length, .15); hush(520, 300, 2.5, at, gain * .5, length, .2); for (let t = 0; t < length - .2; t += .14) hush(260 + Math.random() * 200, 120, 2, at + t, gain * .6, .16, .02); };
  const song = [392, 440, 523.3, 587.3, 698.5, 784, 880];
  const chime = (notes, at, gap, gain, length = 1.1) => notes.forEach((n, i) => ring(song[n], at + i * gap, gain, length, [1, 2.01, 3.9]));

  return {
    prepare, unlock,
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem(preference, muted ? 'off' : 'on'); } catch { /* private mode */ }
      output?.gain.setTargetAtTime(level(), context.currentTime, .03);
    },
    /** Wind swells by itself and with your run through grass. */
    air(time, pace, grass, quiet) {
      if (!context || context.state !== 'running') return;
      const swell = .5 + .5 * Math.sin(time * .37) * Math.sin(time * .83 + 2);
      wind.gain.setTargetAtTime((quiet ? .02 : .045 + swell * .075) , context.currentTime, .4);
      if (pace > 1.5 && time - lastStep > 1.45 / pace) {
        lastStep = time;
        const at = context.currentTime;
        if (grass) hush(2600 + Math.random() * 1400, 1500, .8, at, .055, .13, .02);
        else { hush(900, 420, 1, at, .05, .06, .003); tone('sine', 120, 70, at, .05, .06); }
      }
    },
    event(e) {
      if (!context || muted || context.state !== 'running') return;
      const at = context.currentTime;
      switch (e.type) {
        case 'swing': {
          const k = [1, 1.18, .74][e.index];
          hush(700 * k, 3400 * k, 1.1, at, .17, e.index === 2 ? .24 : .16, .035);
          if (e.cut) hush(5200, 2400, .7, at + .02, .12, .16, .01);
          break;
        }
        case 'hit': {
          if (at - lastHit < .03) break;
          lastHit = at;
          const big = e.index === 2;
          if (e.enemyType === 'blob') { tone('sine', 320, 90, at, .26, .16); hush(900, 260, 1.2, at, .22, .12); }
          else if (e.enemyType === 'raider') { hush(2600, 900, 1.6, at, .24, .07, .002); tone('triangle', 520, 190, at, .16, .09); }
          else { ring(e.enemyType === 'warden' ? 540 : 690, at, .12, .30); hush(1800, 500, .8, at, .22, .09, .002); }
          thud(at, big ? 120 : 165, big ? .42 : .24, big ? .26 : .14);
          break;
        }
        case 'kill': hush(700, 180, .7, at, .20, .42, .01); tone('triangle', 420, 110, at, .10, .3); break;
        case 'dash': hush(500, 1900, .7, at, .19, .24, .05); break;
        case 'hurt': thud(at, 110, .50, .32); tone('sawtooth', 190, 90, at, .07, .2); break;
        case 'down': [5, 3, 1, 0].forEach((n, i) => tone('triangle', song[n] / 2, song[n] / 2.02, at + .1 + i * .19, .13, .5)); break;
        case 'heal': chime([2, 4, 6], at, .07, .06); break;
        case 'tell': {
          if (e.enemyType === 'warden') { tone('sine', 62, 88, at, .30, .7, .2); grind(at, .5, .10); }
          else if (e.enemyType === 'tusker') { hush(220, 420, 3, at, .22, .5, .12); tone('sawtooth', 70, 96, at, .09, .5, .1); }
          else if (e.enemyType === 'raider') tone('triangle', 620, 940, at, .07, .24, .08);
          else tone('sine', 190, 330, at, .11, .3, .1);
          break;
        }
        case 'strike':
          if (e.enemyType === 'warden' && e.move !== 'stones') { thud(at, 78, .62, .6); hush(900, 160, .6, at, .30, .5, .005); }
          else if (e.enemyType === 'raider') hush(900, 2600, 1, at, .15, .14, .02);
          else if (e.enemyType === 'tusker') hush(160, 260, 1, at, .25, .6, .05);
          else tone('sine', 240, 90, at, .14, .14);
          break;
        case 'stone': thud(at, 92, .46, .36); hush(1500, 300, .7, at, .18, .25, .003); break;
        case 'crash': thud(at, 84, .55, .5); ring(310, at, .06, .3); break;
        case 'mirror': hush(480, 240, 2, at, .20, .22, .02); ring(1170, at + .02, .07, .8); break;
        case 'fed': chime(e.name === 'eye' ? [2, 4] : [3], at, .08, .07); break;
        case 'solved': chime([0, 2, 3, 5, 6], at + .12, .13, .08, 1.6); break;
        case 'gate': thud(at, 70, .6, .6); break;
        case 'grind': grind(at, 1.6, .24); break;
        case 'chest': chime([1, 3, 4, 6], at, .09, .07, 1.4); hush(400, 900, 2, at, .12, .3, .05); break;
        case 'hover': tone('sine', 700, 720, at, .03, .05); break;
        case 'card': chime([2, 5], at, .06, .08); break;
        case 'wind': case 'dashHit': hush(1200, 4200, 1.4, at, .16, .28, .02); break;
        case 'waveClear': chime([0, 3], at, .12, .06); break;
        case 'wake': grind(at, 1.5, .34); thud(at + .1, 58, .5, .9); break;
        case 'tired': tone('sine', 150, 52, at, .22, .9, .05); ring(440, at, .05, .9); break;
        case 'light': chime([0, 2, 4, 5, 6], at, .18, .09, 2.6); break;
        case 'start': chime([2, 4], at, .1, .06); break;
      }
    }
  };
}
