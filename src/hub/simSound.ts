// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The Drive Sim's sounds, all made on the spot with Web Audio: no sound files. SoundCues.ts says what to play.
 *
 * The page may only make sound after a click or key press, so nothing is created before `wake`.
 */

import type { Cue, Drone, SoundFrame } from "../shared/physics/robotsim/SoundCues";

/** How fast a drone follows the robot (s): short enough to feel direct, long enough not to click. */
const GLIDE = 0.04;

type Voice = { osc: OscillatorNode; second: OscillatorNode; gain: GainNode; filter: BiquadFilterNode; loud: number };

export default class SimSound {
  private context: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices: Record<"drive" | "flywheel" | "intake", Voice> | null = null;
  private skid: GainNode | null = null;
  private volume = 0.6;
  private muted = false;

  /** @param makeContext Tests pass an offline one. */
  constructor(private makeContext: () => BaseAudioContext = () => new AudioContext({ latencyHint: "interactive" })) {}

  /** Call from a click or key press. */
  wake() {
    if (this.context === null) {
      try {
        this.build(this.makeContext());
      } catch (error) {
        console.warn("Drive Sim: no sound on this computer", error);
        return;
      }
    }
    if (this.context instanceof AudioContext && this.context.state === "suspended") void this.context.resume();
  }

  /** @param volume 0 to 1 */
  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyVolume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyVolume();
  }

  private applyVolume() {
    if (this.master === null || this.context === null) return;
    // Loudness is heard in ratios: squaring makes the slider feel even
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume ** 2, this.context.currentTime, 0.02);
  }

  private build(context: BaseAudioContext) {
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume ** 2;
    // Keeps a volley, a tip and the buzzer together from distorting
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.master.connect(limiter).connect(context.destination);

    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    const voice = (type: OscillatorType, detune: number, cutoff: number, loud: number): Voice => {
      const osc = context.createOscillator();
      const second = context.createOscillator();
      osc.type = second.type = type;
      second.detune.value = detune;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      const gain = context.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      second.connect(filter);
      filter.connect(gain).connect(this.master!);
      osc.start();
      second.start();
      return { osc, second, gain, filter, loud };
    };
    this.voices = {
      // Two slightly different gearboxes beating against each other
      drive: voice("sawtooth", 14, 700, 0.075),
      flywheel: voice("triangle", 1200, 2200, 0.11),
      intake: voice("square", 9, 500, 0.03)
    };

    const hiss = context.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1900;
    band.Q.value = 3;
    this.skid = context.createGain();
    this.skid.gain.value = 0;
    hiss.connect(band).connect(this.skid).connect(this.master);
    hiss.start();
  }

  play(frame: SoundFrame) {
    if (this.context === null || this.voices === null || this.skid === null) return;
    const now = this.context.currentTime;
    const set = (voice: Voice, drone: Drone) => {
      voice.osc.frequency.setTargetAtTime(drone.pitch, now, GLIDE);
      voice.second.frequency.setTargetAtTime(drone.pitch, now, GLIDE);
      voice.gain.gain.setTargetAtTime(drone.level * voice.loud, now, GLIDE);
    };
    set(this.voices.drive, frame.drive);
    set(this.voices.flywheel, frame.flywheel);
    set(this.voices.intake, frame.intake);
    this.skid.gain.setTargetAtTime(frame.skid * 0.12, now, 0.03);
    for (const cue of frame.cues) this.cue(cue);
  }

  /** The robot stopped being simulated (paused, or another page): only what goes on stops, the cues ring out. */
  hush() {
    if (this.context === null || this.voices === null || this.skid === null) return;
    const now = this.context.currentTime;
    for (const voice of Object.values(this.voices)) voice.gain.gain.setTargetAtTime(0, now, 0.05);
    this.skid.gain.setTargetAtTime(0, now, 0.05);
  }

  private cue(cue: Cue) {
    switch (cue) {
      case "shot":
        this.thump(0, 210, 60, 0.12, 0.5);
        this.burst(0, 900, 0.09, 0.35);
        break;
      case "scored":
        this.tone(0, 880, 0.16, 0.16);
        this.tone(0.06, 1318, 0.22, 0.14);
        break;
      case "gifted":
        this.tone(0, 392, 0.18, 0.14, "square");
        this.tone(0.12, 294, 0.3, 0.14, "square");
        break;
      case "missed":
        this.thump(0, 150, 85, 0.07, 0.16);
        break;
      case "pickup":
        this.thump(0, 320, 520, 0.05, 0.14);
        break;
      case "bump":
        this.thump(0, 95, 42, 0.16, 0.6);
        this.burst(0, 300, 0.07, 0.3);
        break;
      case "tip":
        // The bar comes down, then a little fanfare
        this.thump(0, 80, 32, 0.4, 0.7);
        [523, 659, 784, 1047].forEach((f, i) => this.tone(0.08 + i * 0.08, f, 0.35, 0.16, "triangle"));
        break;
      case "theirTip":
        this.thump(0, 80, 32, 0.4, 0.5);
        break;
      case "countdown":
        this.tone(0, 660, 0.12, 0.2, "triangle");
        break;
      case "start":
        [440, 554, 659, 880].forEach((f) => this.tone(0, f, 0.55, 0.11, "sawtooth"));
        break;
      case "transition":
        this.tone(0, 659, 0.2, 0.2, "triangle");
        this.tone(0.2, 494, 0.4, 0.2, "triangle");
        break;
      case "endgame":
        [0, 0.18, 0.36].forEach((at) => this.tone(at, 988, 0.12, 0.2, "triangle"));
        break;
      case "end":
        [147, 185, 220].forEach((f) => this.tone(0, f, 1.1, 0.16, "sawtooth"));
        break;
    }
  }

  private envelope(at: number, length: number, level: number): GainNode {
    const start = this.context!.currentTime + at;
    const gain = this.context!.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    gain.connect(this.master!);
    return gain;
  }

  private tone(at: number, pitch: number, length: number, level: number, type: OscillatorType = "sine") {
    const osc = this.context!.createOscillator();
    osc.type = type;
    osc.frequency.value = pitch;
    osc.connect(this.envelope(at, length, level));
    osc.start(this.context!.currentTime + at);
    osc.stop(this.context!.currentTime + at + length + 0.02);
  }

  /** Something solid: a tone that slides quickly from one pitch to another. */
  private thump(at: number, from: number, to: number, length: number, level: number) {
    const start = this.context!.currentTime + at;
    const osc = this.context!.createOscillator();
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    osc.connect(this.envelope(at, length, level));
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  /** Air and rattle: a puff of filtered noise. */
  private burst(at: number, pitch: number, length: number, level: number) {
    const source = this.context!.createBufferSource();
    source.buffer = this.noise;
    const filter = this.context!.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = pitch;
    filter.Q.value = 0.8;
    source.connect(filter).connect(this.envelope(at, length, level));
    source.start(this.context!.currentTime + at, Math.random() * 0.5);
    source.stop(this.context!.currentTime + at + length + 0.02);
  }

  close() {
    if (this.context instanceof AudioContext) void this.context.close();
    this.context = null;
    this.master = null;
    this.voices = null;
    this.skid = null;
  }
}
