"use client";

export interface StoryMusicController {
  start: () => void;
  setMuted: (muted: boolean) => void;
  isMuted: () => boolean;
  playSlideChime: () => void;
  stop: () => void;
}

const BPM = 112;
const STEP_SEC = 60 / BPM / 4; // 1 double-croche

// Accords jazz-lounge chauds (Cmaj9 -> Am9 -> Fmaj9 -> G13)
const CHORD_VOICINGS: readonly (readonly number[])[] = [
  [261.63, 329.63, 392.0, 493.88, 587.33],
  [220.0, 261.63, 329.63, 392.0, 493.88],
  [174.61, 220.0, 261.63, 329.63, 392.0],
  [196.0, 246.94, 293.66, 349.23, 659.25],
];

const BASS_ROOTS: readonly number[] = [65.41, 55.0, 43.65, 49.0];

// Petite reponse pentatonique doree sur mesures 2 et 4
const MELODY_NOTES: Readonly<Record<number, number>> = {
  18: 659.25,
  20: 783.99,
  23: 587.33,
  26: 523.25,
  50: 783.99,
  52: 880.0,
  54: 783.99,
  57: 659.25,
  60: 587.33,
};

function createAudioContextSafe(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as Window & {
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = window.AudioContext ?? win.webkitAudioContext;
  if (Ctor === undefined) {
    return null;
  }
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

// Musique de fond Web Audio lounge/groove 112 BPM sans fichier externe
export function createStoryMusicController(
  initiallyMuted: boolean,
): StoryMusicController {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let timerId: number | null = null;
  let muted = initiallyMuted;
  let stopped = false;
  let nextStepTime = 0;
  let currentStep = 0;

  const ensureGraph = (): AudioContext | null => {
    if (stopped) {
      return null;
    }
    if (ctx === null) {
      const created = createAudioContextSafe();
      if (created === null) {
        return null;
      }
      ctx = created;
      masterGain = ctx.createGain();
      let initialGain = 0.24;
      if (muted) {
        initialGain = 0.0001;
      }
      masterGain.gain.setValueAtTime(initialGain, ctx.currentTime);
      masterGain.connect(ctx.destination);

      // Buffer de bruit blanc pr charley / clap doux
      const len = Math.floor(ctx.sampleRate * 0.25);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      noiseBuffer = buf;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        // autoplay bloque tant que pas de geste utilisateur
      });
    }
    return ctx;
  };

  const triggerChord = (audio: AudioContext, dest: GainNode, freqs: readonly number[], t: number) => {
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1600, t);
    filter.Q.setValueAtTime(0.7, t);

    const env = audio.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.095, t + 0.04);
    env.gain.exponentialRampToValueAtTime(0.032, t + STEP_SEC * 11);
    env.gain.exponentialRampToValueAtTime(0.0001, t + STEP_SEC * 15.6);

    filter.connect(env);
    env.connect(dest);

    for (let i = 0; i < freqs.length; i += 1) {
      const freq = freqs[i];
      if (freq === undefined) {
        continue;
      }
      const osc1 = audio.createOscillator();
      osc1.type = "triangle";
      osc1.frequency.setValueAtTime(freq, t);
      osc1.detune.setValueAtTime(-4, t);

      const osc2 = audio.createOscillator();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(freq, t);
      osc2.detune.setValueAtTime(4, t);

      osc1.connect(filter);
      osc2.connect(filter);
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + STEP_SEC * 16);
      osc2.stop(t + STEP_SEC * 16);
    }
  };

  const triggerBass = (audio: AudioContext, dest: GainNode, freq: number, t: number, durSteps: number) => {
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320, t);

    const env = audio.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.28, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + STEP_SEC * durSteps);

    const sub = audio.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(freq, t);

    const warmth = audio.createOscillator();
    warmth.type = "triangle";
    warmth.frequency.setValueAtTime(freq * 2, t);

    const warmGain = audio.createGain();
    warmGain.gain.setValueAtTime(0.22, t);

    sub.connect(filter);
    warmth.connect(warmGain);
    warmGain.connect(filter);
    filter.connect(env);
    env.connect(dest);

    sub.start(t);
    warmth.start(t);
    sub.stop(t + STEP_SEC * durSteps + 0.05);
    warmth.stop(t + STEP_SEC * durSteps + 0.05);
  };

  const triggerKick = (audio: AudioContext, dest: GainNode, t: number) => {
    const osc = audio.createOscillator();
    const env = audio.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(125, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.13);

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.42, t + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

    osc.connect(env);
    env.connect(dest);
    osc.start(t);
    osc.stop(t + 0.25);
  };

  const triggerHat = (audio: AudioContext, dest: GainNode, t: number, open: boolean) => {
    if (noiseBuffer === null) {
      return;
    }
    const src = audio.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = audio.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.setValueAtTime(7500, t);

    const env = audio.createGain();
    let decay = 0.045;
    let peak = 0.055;
    if (open) {
      decay = 0.13;
      peak = 0.08;
    }
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, t + decay);

    src.connect(hp);
    hp.connect(env);
    env.connect(dest);
    src.start(t);
    src.stop(t + decay + 0.02);
  };

  const triggerClap = (audio: AudioContext, dest: GainNode, t: number) => {
    if (noiseBuffer === null) {
      return;
    }
    const src = audio.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = audio.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1450, t);
    bp.Q.setValueAtTime(1.1, t);

    const env = audio.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.11, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);

    src.connect(bp);
    bp.connect(env);
    env.connect(dest);
    src.start(t);
    src.stop(t + 0.16);
  };

  const triggerMelody = (audio: AudioContext, dest: GainNode, freq: number, t: number) => {
    const osc = audio.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, t);

    const lp = audio.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2200, t);

    const env = audio.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.075, t + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t + STEP_SEC * 3.8);

    osc.connect(lp);
    lp.connect(env);
    env.connect(dest);
    osc.start(t);
    osc.stop(t + STEP_SEC * 4);
  };

  const scheduleStep = (audio: AudioContext, dest: GainNode, step: number, t: number) => {
    const bar = Math.floor(step / 16) % 4;
    const stepInBar = step % 16;

    if (stepInBar === 0) {
      const voicing = CHORD_VOICINGS[bar];
      if (voicing !== undefined) {
        triggerChord(audio, dest, voicing, t);
      }
    }

    const bassRoot = BASS_ROOTS[bar] ?? 65.41;
    if (stepInBar === 0) {
      triggerBass(audio, dest, bassRoot, t, 5.5);
    } else if (stepInBar === 6) {
      triggerBass(audio, dest, bassRoot, t, 3.5);
    } else if (stepInBar === 10) {
      triggerBass(audio, dest, bassRoot * 1.5, t, 2.5);
    } else if (stepInBar === 14) {
      triggerBass(audio, dest, bassRoot * 1.122, t, 1.8);
    }

    if (stepInBar === 0 || stepInBar === 4 || stepInBar === 8 || stepInBar === 12) {
      triggerKick(audio, dest, t);
    }
    if (stepInBar === 4 || stepInBar === 12) {
      triggerClap(audio, dest, t);
    }
    if (stepInBar === 2 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) {
      triggerHat(audio, dest, t, stepInBar === 14);
    } else if (stepInBar % 2 === 1) {
      triggerHat(audio, dest, t, false);
    }

    const melFreq = MELODY_NOTES[step % 64];
    if (melFreq !== undefined) {
      triggerMelody(audio, dest, melFreq, t);
    }
  };

  const schedulerTick = () => {
    if (stopped || ctx === null || masterGain === null) {
      return;
    }
    if (ctx.state !== "running") {
      return;
    }
    const lookAhead = 0.16;
    while (nextStepTime < ctx.currentTime + lookAhead) {
      scheduleStep(ctx, masterGain, currentStep, nextStepTime);
      nextStepTime += STEP_SEC;
      currentStep = (currentStep + 1) % 64;
    }
  };

  const start = () => {
    const audio = ensureGraph();
    if (audio === null || masterGain === null) {
      return;
    }
    if (timerId !== null) {
      return;
    }
    nextStepTime = audio.currentTime + 0.06;
    timerId = window.setInterval(schedulerTick, 50);
  };

  const setMuted = (nextMuted: boolean) => {
    muted = nextMuted;
    if (ctx === null || masterGain === null) {
      if (!muted) {
        start();
      }
      return;
    }
    if (!muted && ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        // ignore
      });
    }
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    let target = 0.24;
    if (muted) {
      target = 0.0001;
    }
    masterGain.gain.linearRampToValueAtTime(target, now + 0.12);
    if (!muted && timerId === null) {
      nextStepTime = now + 0.06;
      timerId = window.setInterval(schedulerTick, 50);
    }
  };

  const playSlideChime = () => {
    if (muted || stopped || ctx === null || masterGain === null) {
      return;
    }
    if (ctx.state !== "running") {
      return;
    }
    const now = ctx.currentTime;
    const notes = [659.25, 987.77];
    for (let i = 0; i < notes.length; i += 1) {
      const f = notes[i];
      if (f === undefined) {
        continue;
      }
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, t);
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.09, t + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      osc.connect(env);
      env.connect(masterGain);
      osc.start(t);
      osc.stop(t + 0.28);
    }
  };

  const stop = () => {
    stopped = true;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    const activeCtx = ctx;
    const activeGain = masterGain;
    ctx = null;
    masterGain = null;
    noiseBuffer = null;
    if (activeCtx !== null && activeGain !== null) {
      try {
        const now = activeCtx.currentTime;
        activeGain.gain.cancelScheduledValues(now);
        activeGain.gain.linearRampToValueAtTime(0.0001, now + 0.16);
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        void activeCtx.close().catch(() => {
          // ignore
        });
      }, 210);
    }
  };

  return {
    start,
    setMuted,
    isMuted: () => muted,
    playSlideChime,
    stop,
  };
}
