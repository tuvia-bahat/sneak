/* SNEAK – small synthesized sound effects (WebAudio, no files). */
(function (root) {
  'use strict';

  let ctx = null;
  let muted = false;
  try { muted = localStorage.getItem('sneak.muted') === '1'; } catch (e) { /* storage unavailable */ }

  function tone(freq, start, length, type = 'square', volume = 0.06, slide = 0) {
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + length);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + length);
  }

  const SOUNDS = {
    step: () => tone(190, 0, 0.07, 'triangle', 0.07, 90),
    wait: () => tone(300, 0, 0.05, 'sine', 0.05),
    blocked: () => tone(90, 0, 0.12, 'sawtooth', 0.05),
    door: () => tone(140, 0, 0.2, 'sawtooth', 0.04, 160),
    pickup: () => [660, 880, 1170].forEach((f, i) => tone(f, i * 0.06, 0.12)),
    loot: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.07, 0.18)),
    power: () => tone(600, 0, 0.5, 'sawtooth', 0.06, -540),
    shot: () => { tone(420, 0, 0.18, 'sawtooth', 0.14, -380); tone(110, 0, 0.25, 'square', 0.1, -60); },
    spot: () => { tone(880, 0, 0.12, 'square', 0.09); tone(1320, 0.11, 0.22, 'square', 0.09); },
    lost: () => { tone(520, 0, 0.14, 'triangle', 0.07); tone(390, 0.14, 0.2, 'triangle', 0.07); },
    caught: () => [440, 370, 294, 196].forEach((f, i) => tone(f, i * 0.13, 0.2, 'sawtooth', 0.08)),
    win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.1, 0.2, 'square', 0.07)),
    click: () => tone(720, 0, 0.05, 'triangle', 0.06),
  };

  function play(name) {
    if (muted || !SOUNDS[name]) return;
    try {
      ctx = ctx || new (root.AudioContext || root.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      SOUNDS[name]();
    } catch (e) { /* audio is optional */ }
  }

  root.SNEAK.audio = {
    play,
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      try { localStorage.setItem('sneak.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
      return muted;
    },
  };
})(window);
