const preference = 'island-horde.sound';
const scale = [0, 2, 4, 7, 9];
const pitch = n => 262 * 2 ** ((scale[n % 5] + 12 * Math.floor(n / 5)) / 12);

export function createSound() {
  let context, output, noise, muted = false;
  let combo = 0, lastKill = -1, bucket = -1, voices = 0, lastTick = -1;
  let lastHover = -1;
  let unavailable = false;
  try { muted = localStorage.getItem(preference) === 'off'; } catch {}
  function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || unavailable) return;
    try {
      if (!context) {
        context = new Audio();
        output = context.createGain();
        output.gain.value = muted ? 0 : 0.73;
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -20;
        compressor.ratio.value = 5;
        output.connect(compressor).connect(context.destination);
        noise = context.createBuffer(1, context.sampleRate / 3 | 0, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      if (context.state === 'suspended' || context.state === 'interrupted') context.resume().catch(() => {});
    } catch {
      unavailable = true;
      context = output = noise = undefined;
    }
  }
  function play(source, at, gain, duration, attack = 0.008, input = source) {
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(gain, at + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    input.connect(envelope).connect(output);
    source.start(at);
    source.stop(at + duration);
    source.onended = () => { source.disconnect(); input.disconnect(); envelope.disconnect(); };
  }
  function tone(type, start, end, at, gain, duration) {
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(start, at);
    osc.frequency.exponentialRampToValueAtTime(end, at + duration);
    play(osc, at, gain, duration);
  }
  function pluck(note, at, volume, length = 0.25) {
    const hz = pitch(note);
    tone('triangle', hz, hz * 0.994, at, volume, length);
  }
  function phrase(at, notes, gap, gain) {
    for (let i = 0; i < notes.length; i++) pluck(notes[i], at + i * gap, gain);
  }
  function thud(at, hz = 135, volume = 0.27, length = 0.25) {
    tone('sine', hz, 36, at, volume, length);
  }
  return {
    unlock,
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem(preference, muted ? 'off' : 'on'); } catch {}
      if (output) output.gain.setTargetAtTime(muted ? 0 : 0.73, context.currentTime, 0.02);
    },
    reset() { combo = voices = 0; bucket = lastKill = lastTick = -1; },
    event(event) {
      if (!context || muted || context.state !== 'running') return;
      const at = context.currentTime;
      switch (event.type) {
        case 'start': pluck(4, at, 0.10); break;
        case 'fire':
        case 'hit':
          if (at - lastTick > 0.037) {
            lastTick = at;
            tone('sine', 940, 540, at, event.type === 'fire' ? 0.035 : 0.047, 0.049);
          }
          break;
        case 'death':
          if (at - bucket >= 0.06) { bucket = at; voices = 0; }
          if (voices++ >= 4) break;
          combo = at - lastKill < 0.58 ? Math.min(combo + 1, 9) : 0;
          lastKill = at;
          pluck(2 + combo, at, 0.11);
          break;
        case 'hurt': thud(at); break;
        case 'warn': {
          const hz = event.kind === 'line' ? 178 : event.kind === 'slam' ? 107 : 281;
          tone('triangle', hz, hz * 0.83, at, 0.10, 0.16);
          tone('triangle', hz * 1.36, hz, at + 0.12, 0.12, 0.20);
          break;
        }
        case 'dash': {
          const source = context.createBufferSource(), filter = context.createBiquadFilter();
          source.buffer = noise;
          filter.type = 'bandpass';
          filter.Q.value = 0.65;
          filter.frequency.setValueAtTime(610, at);
          filter.frequency.exponentialRampToValueAtTime(2120, at + 0.15);
          source.connect(filter);
          play(source, at, 0.24, 0.22, 0.028, filter);
          break;
        }
        case 'hover':
          if (at - lastHover > 0.055) {
            lastHover = at;
            pluck(7, at, 0.06, 0.08);
          }
          break;
        case 'chosen': phrase(at, [2, 4, 7], 0.016, 0.09); break;
        case 'waveClear': phrase(at, [2, 4, 5, 7], 0.097, 0.14); break;
        case 'bossSpawn':
          thud(at, 96); thud(at + 0.15, 102); thud(at + 0.34, 130, 0.29, 0.5);
          break;
        case 'slam': thud(at, 82, 0.34, 0.48); break;
        case 'blast': thud(at, 155, 0.16, 0.19); break;
        case 'thunder': tone('triangle', 360, 48, at, 0.15, 0.22); break;
        case 'won': phrase(at, [2, 4, 7, 9, 12], 0.105, 0.15); break;
        case 'lost': phrase(at + 0.14, [5, 4, 2, 0], 0.13, 0.14); break;
      }
    }
  };
}
