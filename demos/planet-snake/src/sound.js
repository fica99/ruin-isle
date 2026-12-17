const scale = [0, 2, 4, 7, 9];
const pitch = n => 262 * 2 ** ((scale[n % scale.length] + 12 * Math.floor(n / scale.length)) / 12);

export function createSound() {
  let context, output, muted = false;
  function unlock() {
    if (!context) {
      context = new AudioContext();
      output = context.createGain();
      output.gain.value = muted ? 0 : 1;
      output.connect(context.destination);
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }
  function tone(type, frequency, end, at, gain, duration) {
    const osc = context.createOscillator(), envelope = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    osc.frequency.exponentialRampToValueAtTime(end, at + duration);
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.exponentialRampToValueAtTime(gain, at + 0.009);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(envelope).connect(output);
    osc.start(at);
    osc.stop(at + duration);
    osc.onended = () => { osc.disconnect(); envelope.disconnect(); };
  }
  function mallet(n, at, gain) {
    const hz = pitch(n);
    tone('triangle', hz, hz, at, gain, 0.31);
    tone('sine', hz * 2, hz * 2, at, gain * 0.22, 0.21);
  }
  return {
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      output.gain.setTargetAtTime(muted ? 0 : 1, context.currentTime, 0.018);
    },
    unlock,
    start() { if (!muted) mallet(2, context.currentTime, 0.08); },
    pickup(n) {
      if (muted) return;
      const i = Math.min(n - 1, 14), at = context.currentTime;
      mallet(i, at, 0.14);
      mallet(i + 2, at + 0.075, 0.11);
    },
    death() {
      if (!muted) tone('sine', 129, 48, context.currentTime + 0.12, 0.18, 0.34);
    }
  };
}
