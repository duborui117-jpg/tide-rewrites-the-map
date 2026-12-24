// Procedural soft WebAudio maritime soundscape for "When the Tide Rewrites the Map".
// Synthesizes rushing sluice water, resonant harbor bells, wooden boat splashes,
// warm lantern pickup chimes, and subtle footsteps/oar strokes without any external files.

export function createSoundEngine(disabled = false) {
  let ctx = null;
  let noiseBuffer = null;
  let masterGain = null;
  let muted = Boolean(disabled);

  const ensureContext = () => {
    if (muted) return null;
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.28;
      masterGain.connect(ctx.destination);

      // Build a smooth 2-second filtered pink-ish water noise buffer once
      const length = Math.floor(ctx.sampleRate * 2);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.015) * 1.4;
      }
      return ctx;
    } catch {
      muted = true;
      return null;
    }
  };

  /** Soft bell partial helper (sine + warm harmonic overtone with gentle exponential decay). */
  const playBellTone = (freq, startOffset, duration, gainPeak) => {
    const audio = ensureContext();
    if (!audio || !masterGain) return;
    const now = audio.currentTime + startOffset;

    const osc = audio.createOscillator();
    const overtone = audio.createOscillator();
    const env = audio.createGain();
    const overGain = audio.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2.01, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainPeak, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    overGain.gain.setValueAtTime(gainPeak * 0.18, now);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.55);

    osc.connect(env);
    overtone.connect(overGain);
    overGain.connect(env);
    env.connect(masterGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + duration + 0.05);
    overtone.stop(now + duration + 0.05);
  };

  /** Soft filtered water wash burst. */
  const playWaterWash = (centerFreq, endFreq, duration, peakGain) => {
    const audio = ensureContext();
    if (!audio || !noiseBuffer || !masterGain) return;
    const now = audio.currentTime;

    const src = audio.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;

    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(centerFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), now + duration);

    const env = audio.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakGain, now + duration * 0.25);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(masterGain);

    src.start(now);
    src.stop(now + duration + 0.05);
  };

  return {
    unlock() {
      ensureContext();
    },
    playTideShift(rising) {
      if (muted) return;
      playWaterWash(rising ? 260 : 540, rising ? 620 : 210, 1.15, 0.42);
      playBellTone(rising ? 220 : 196, 0.05, 1.3, 0.22);
      playBellTone(rising ? 330 : 261.6, 0.16, 1.1, 0.16);
    },
    playBoatToggle(boarding) {
      if (muted) return;
      playWaterWash(boarding ? 340 : 480, boarding ? 520 : 280, 0.34, 0.28);
      playBellTone(boarding ? 293.7 : 246.9, 0.02, 0.38, 0.12);
    },
    playLanternPickup() {
      if (muted) return;
      playBellTone(440, 0.0, 0.55, 0.18);
      playBellTone(554.4, 0.09, 0.65, 0.16);
      playBellTone(659.3, 0.18, 0.78, 0.14);
    },
    playDeliveryComplete() {
      if (muted) return;
      const chord = [329.6, 392.0, 493.9, 587.3, 659.3];
      for (let i = 0; i < chord.length; i++) {
        playBellTone(chord[i], i * 0.08, 1.25, 0.15);
      }
    },
    playWaypointSet() {
      if (muted) return;
      playBellTone(523.3, 0.0, 0.22, 0.09);
    },
    playFootstep() {
      if (muted) return;
      playWaterWash(220, 140, 0.08, 0.09);
    },
    playOarStroke() {
      if (muted) return;
      playWaterWash(360, 220, 0.24, 0.12);
    },
  };
}
