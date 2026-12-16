"use client";

import { readSoundEnabledPreference } from "@/components/live/sound-engine";

// Synthese Web Audio legere pour les moments (sans fichier externe requis)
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

export interface MomentAudioSession {
  playWheelTick: (intensity: number) => void;
  playDrumroll: (durationSec: number) => void;
  playEliminatedFlip: () => void;
  playQualifiedReveal: () => void;
  playTiebreakerSting: () => void;
  playCardDealTick: (index: number) => void;
  playWinnerAdvance: () => void;
  stopAll: () => void;
}

export function createMomentAudioSession(soundEnabled: boolean): MomentAudioSession {
  let ctx: AudioContext | null = null;
  let stopped = false;

  const ensureCtx = (): AudioContext | null => {
    if (stopped) {
      return null;
    }
    if (!soundEnabled && !readSoundEnabledPreference()) {
      return null;
    }
    if (ctx === null) {
      ctx = createAudioContextSafe();
    }
    if (ctx !== null && ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        // Autoplay navigateur
      });
    }
    return ctx;
  };

  const playWheelTick = (intensity: number) => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "triangle";
    const clamped = Math.max(0, Math.min(1, intensity));
    osc.frequency.setValueAtTime(320 + clamped * 260, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08 + clamped * 0.06, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  };

  const playDrumroll = (durationSec: number) => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    const hitCount = Math.max(8, Math.round(durationSec * 14));
    for (let i = 0; i < hitCount; i += 1) {
      const progress = i / hitCount;
      const t = now + progress * durationSec;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(115 + (i % 2) * 18 + progress * 35, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);

      const peak = 0.04 + progress * 0.14;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);

      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.065);
    }
  };

  const playEliminatedFlip = () => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.22);

    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(620, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  };

  const playQualifiedReveal = () => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    // Accord majeur chaud (Do - Mi - Sol - Do)
    const freqs = [261.63, 329.63, 392.0, 523.25];
    freqs.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.95);

      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + 1.0);
    });
  };

  const playTiebreakerSting = () => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    const notes = [440, 587.33];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.09;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.09, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);

      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.38);
    });
  };

  const playCardDealTick = (index: number) => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "triangle";
    const pitch = 240 + (index % 8) * 28;
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.04);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  };

  const playWinnerAdvance = () => {
    const audio = ensureCtx();
    if (audio === null) {
      return;
    }
    const now = audio.currentTime;
    const notes = [329.63, 440, 659.25];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.07;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.085, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);

      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  };

  const stopAll = () => {
    stopped = true;
    if (ctx !== null) {
      void ctx.close().catch(() => {
        // Ignore
      });
      ctx = null;
    }
  };

  return {
    playWheelTick,
    playDrumroll,
    playEliminatedFlip,
    playQualifiedReveal,
    playTiebreakerSting,
    playCardDealTick,
    playWinnerAdvance,
    stopAll,
  };
}
