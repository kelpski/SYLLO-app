/**
 * Optional ambient sound for focus mode, generated locally with the Web Audio API (no audio
 * files, no copyrighted assets). White, pink (Paul Kellet filter) and brown noise.
 */
export type NoiseKind = "white" | "pink" | "brown";

/** Fills a buffer with noise of the given colour. Pure apart from Math.random. */
export function fillNoise(out: Float32Array, kind: NoiseKind, random: () => number = Math.random): void {
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0,
    last = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    if (kind === "white") out[i] = white * 0.5;
    else if (kind === "pink") {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    } else {
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 3.5;
    }
  }
}

export interface AmbientPlayer {
  play(kind: NoiseKind): void;
  setVolume(v: number): void;
  stop(): void;
}

export function createAmbientPlayer(): AmbientPlayer | null {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  let ctx: AudioContext | null = null;
  let source: AudioBufferSourceNode | null = null;
  let gain: GainNode | null = null;
  let volume = 0.3;
  return {
    play(kind) {
      ctx ??= new Ctx();
      void ctx.resume();
      source?.stop();
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
      fillNoise(buffer.getChannelData(0), kind);
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      gain ??= ctx.createGain();
      gain.gain.value = volume;
      source.connect(gain).connect(ctx.destination);
      source.start();
    },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, v));
      if (gain) gain.gain.value = volume;
    },
    stop() {
      source?.stop();
      source = null;
    },
  };
}

/** Short soft chime when a phase ends (two sine tones). */
export function chime(): void {
  if (typeof window === "undefined" || !window.AudioContext) return;
  const ctx = new AudioContext();
  const t = ctx.currentTime;
  for (const [i, f] of [660, 880].entries()) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.15, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start(t + i * 0.18);
    o.stop(t + i * 0.18 + 0.55);
  }
  setTimeout(() => void ctx.close(), 1200);
}
