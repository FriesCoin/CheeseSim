// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The sounds of an FTC match, at the moments the manual gives them (section 9.11, Table 9-1): 3, 2, 1 and a cavalry charge,
 * three buzzers, "pick up your controllers", three bells, a chime, a train whistle, the long buzzer, and a foghorn when a match
 * is stopped.
 *
 * All of them are made here with Web Audio. FIRST's own recordings belong to FIRST and aren't in this repository; a team that has
 * them can put the files in its match sounds folder (gear menu), and those are played instead (src/main/electron/matchSounds.ts).
 * A recording of a whole match works too, whatever its name: matchRecording.ts finds the sounds in it.
 */

import { cutMatch } from "../shared/physics/robotsim/matchRecording";
import { MATCH_CUES, type MatchCue } from "../shared/physics/robotsim/SoundCues";

/** What a recording may be called, without capitals, spaces and dashes: our name for it, and the usual ones. */
const FILE_NAMES: Record<string, MatchCue> = {
  "321": "three",
  countdown: "three",
  charge: "charge",
  start: "charge",
  endauto: "autoEnd",
  autoend: "autoEnd",
  pickupcontrollers: "pickUp",
  pickup: "pickUp",
  firebell: "teleop",
  bells: "teleop",
  teleop: "teleop",
  chime: "lastMinute",
  lastminute: "lastMinute",
  factwhistle: "whistle",
  trainwhistle: "whistle",
  whistle: "whistle",
  endmatch: "matchEnd",
  matchend: "matchEnd",
  buzzer: "matchEnd",
  fogblast: "stopped",
  foghorn: "stopped"
};

/** The loudest 10 ms of a recording are made this loud (RMS): the rest of it is then as loud as the app's own sounds. */
const LOUD = 0.45;
/** Fades at the ends of a piece of a recording, so that it doesn't click (s). */
const FADE_IN = 0.004;
const FADE_OUT = 0.06;

/** "3-2-1.wav" -> "three" (undefined = not a name of a single sound). */
function cueOf(file: string): MatchCue | undefined {
  const name = file
    .replace(/\.[^.]*$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return FILE_NAMES[name];
}

/**
 * Looks at a sound file somebody dropped on the window.
 * @returns The name to keep it under, and which sounds are in it (null = it is no use here).
 */
export async function readRecording(
  file: string,
  bytes: Uint8Array
): Promise<{ name: string; cues: MatchCue[] } | null> {
  try {
    // An offline one works before the first click
    const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice().buffer);
    const cue = cueOf(file);
    if (cue !== undefined) {
      const name = Object.keys(FILE_NAMES).find((n) => FILE_NAMES[n] === cue)!;
      return { name, cues: [cue] };
    }
    const cuts = cutMatch(channels(sound), sound.sampleRate);
    return cuts === null ? null : { name: "match", cues: MATCH_CUES.filter((c) => cuts.has(c)) };
  } catch {
    return null;
  }
}

const channels = (sound: AudioBuffer) =>
  Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));

const SPOKEN: Partial<Record<MatchCue, string>> = {
  three: "3",
  two: "2",
  one: "1",
  pickUp: "Drivers, pick up your controllers"
};

/** The notes a bugle has (Hz). */
const G4 = 392;
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;

export default class MatchSounds {
  private recordings = new Map<MatchCue, AudioBuffer>();
  private playing: AudioScheduledSourceNode[] = [];

  constructor(
    private context: BaseAudioContext,
    private out: AudioNode,
    private noise: AudioBuffer
  ) {}

  /** The files in the team's match sounds folder, by name. */
  async useRecordings(files: Record<string, Uint8Array>) {
    const single = new Map<MatchCue, AudioBuffer>();
    const whole = new Map<MatchCue, AudioBuffer>();
    for (const [file, bytes] of Object.entries(files)) {
      try {
        const sound = await this.context.decodeAudioData(bytes.slice().buffer);
        const cue = cueOf(file);
        if (cue !== undefined) single.set(cue, sound);
        else for (const [found, piece] of this.pieces(sound)) whole.set(found, piece);
      } catch {
        console.warn("Not a sound this computer can play: " + file);
      }
    }
    // A single countdown says all three
    if (single.has("three")) for (const cue of ["two", "one"] as const) whole.delete(cue);
    this.recordings = new Map([...whole, ...single]);
  }

  /** The sounds in a recording of a whole match, each on its own and as loud as the app's. */
  private pieces(sound: AudioBuffer): Map<MatchCue, AudioBuffer> {
    const pieces = new Map<MatchCue, AudioBuffer>();
    const all = channels(sound);
    const cuts = cutMatch(all, sound.sampleRate);
    if (cuts === null) return pieces;
    // Some recordings are off center all the way through: a piece of that would click
    const offsets = all.map((samples) => {
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i];
      return sum / samples.length;
    });
    let loudest = 1e-4;
    const step = Math.round(sound.sampleRate / 100);
    for (const { from, to } of cuts.values()) {
      for (let at = from; at + step <= to; at += step) {
        all.forEach((samples, i) => {
          let squares = 0;
          for (let s = at; s < at + step; s++) squares += (samples[s] - offsets[i]) ** 2;
          loudest = Math.max(loudest, Math.sqrt(squares / step));
        });
      }
    }
    for (const [cue, { from, to }] of cuts) {
      const piece = this.context.createBuffer(all.length, to - from, sound.sampleRate);
      all.forEach((samples, i) => {
        const out = piece.getChannelData(i);
        for (let s = 0; s < out.length; s++) {
          const fade = Math.min(1, s / (FADE_IN * sound.sampleRate), (out.length - s) / (FADE_OUT * sound.sampleRate));
          out[s] = (samples[from + s] - offsets[i]) * fade * (LOUD / loudest);
        }
      });
      pieces.set(cue, piece);
    }
    return pieces;
  }

  /** @param volume 0 to 1: the voice doesn't go through `out`. */
  play(cue: MatchCue, volume: number) {
    if (cue === "stopped" || cue === "charge") this.silence();
    const recording = this.recordings.get(cue);
    if (recording !== undefined) {
      const source = this.context.createBufferSource();
      source.buffer = recording;
      source.connect(this.out);
      source.start();
      this.keep(source);
      return;
    }
    // A recorded countdown says all three
    if ((cue === "two" || cue === "one") && this.recordings.has("three")) return;
    const words = SPOKEN[cue];
    if (words !== undefined && !this.say(words, volume) && cue === "pickUp") {
      [E5, C5, E5].forEach((f, i) => this.bell(i * 0.22, f, 0.7, 0.3));
    }
    switch (cue) {
      case "three":
      case "two":
      case "one":
        this.bell(0, cue === "one" ? 1175 : 880, 0.55, 0.6);
        break;
      case "charge":
        this.charge();
        break;
      case "autoEnd":
        for (const at of [0, 0.5, 1]) this.buzzer(at, 0.34);
        break;
      case "teleop":
        for (const at of [0, 0.42, 0.84]) this.fireBell(at);
        break;
      case "lastMinute":
        [C5, E5, G5, 2 * C5].forEach((f, i) => this.bell(i * 0.16, f, 2.2, 0.3));
        break;
      case "whistle":
        this.train(0, 0.4);
        this.train(0.62, 1.3);
        break;
      case "matchEnd":
        this.buzzer(0, 3);
        break;
      case "stopped":
        this.foghorn();
        break;
    }
  }

  /** Whatever is still sounding stops. */
  silence() {
    for (const source of this.playing) source.stop();
    this.playing = [];
    if ("speechSynthesis" in globalThis) speechSynthesis.cancel();
  }

  private keep(source: AudioScheduledSourceNode) {
    this.playing.push(source);
    source.onended = () => (this.playing = this.playing.filter((s) => s !== source));
  }

  /** Says it with one of this computer's own voices (never one that asks the internet). False if there is none. */
  private say(words: string, volume: number): boolean {
    if (!("speechSynthesis" in globalThis)) return false;
    const voices = speechSynthesis.getVoices().filter((v) => v.localService && v.lang.startsWith("en"));
    if (voices.length === 0) return false;
    const speech = new SpeechSynthesisUtterance(words);
    speech.voice = voices.find((v) => v.default) ?? voices[0];
    speech.rate = 1.15;
    speech.volume = Math.min(1, volume);
    speechSynthesis.speak(speech);
    return true;
  }

  // -------------------------------------------------------------------------------------------- Instruments

  private level(at: number, attack: number, length: number, release: number, loud: number): GainNode {
    const start = this.context.currentTime + at;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(loud, start + attack);
    gain.gain.setValueAtTime(loud, start + Math.max(attack, length));
    gain.gain.linearRampToValueAtTime(0, start + Math.max(attack, length) + release);
    gain.connect(this.out);
    return gain;
  }

  private osc(
    type: OscillatorType,
    pitch: number,
    at: number,
    length: number,
    to: AudioNode,
    cents = 0
  ): OscillatorNode {
    const osc = this.context.createOscillator();
    osc.type = type;
    osc.frequency.value = pitch;
    osc.detune.value = cents;
    osc.connect(to);
    osc.start(this.context.currentTime + at);
    osc.stop(this.context.currentTime + at + length);
    this.keep(osc);
    return osc;
  }

  private lowpass(cutoff: number, to: AudioNode, q = 0.8): BiquadFilterNode {
    const filter = this.context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    filter.Q.value = q;
    filter.connect(to);
    return filter;
  }

  /** One note on a bugle: it starts a little flat and opens up, like lips on brass. */
  private bugle(at: number, pitch: number, length: number, loud = 0.3) {
    const start = this.context.currentTime + at;
    const gain = this.level(at, 0.018, length * 0.82, 0.05, loud);
    const filter = this.lowpass(900, gain, 1.4);
    filter.frequency.setValueAtTime(900, start);
    filter.frequency.linearRampToValueAtTime(3600, start + 0.05);
    filter.frequency.linearRampToValueAtTime(2300, start + Math.max(0.12, length));
    for (const cents of [-5, 6]) {
      const osc = this.osc("sawtooth", pitch, at, length + 0.1, filter, cents);
      osc.detune.setValueAtTime(cents - 55, start);
      osc.detune.linearRampToValueAtTime(cents, start + 0.035);
      if (length > 0.5) {
        const depth = this.context.createGain();
        depth.gain.value = 9;
        depth.connect(osc.detune);
        this.osc("sine", 5.6, at + 0.3, length, depth);
      }
    }
  }

  /** A cavalry charge: galloping triplets that climb to one long note. */
  private charge() {
    const short = 0.082;
    let at = 0;
    const gallop = (low: number, high: number, long: number) => {
      for (let i = 0; i < 3; i++) this.bugle(at + i * short, low, short);
      this.bugle(at + 3 * short, high, long);
      at += 3 * short + long + 0.03;
    };
    gallop(G4, C5, 0.24);
    gallop(C5, E5, 0.24);
    gallop(G4, C5, 0.24);
    gallop(C5, E5, 0.24);
    for (const note of [C5, C5, C5, E5, E5, E5]) {
      this.bugle(at, note, short);
      at += short;
    }
    this.bugle(at, G5, 1.15, 0.36);
  }

  private buzzer(at: number, length: number) {
    const gain = this.level(at, 0.008, length, 0.03, 0.26);
    const filter = this.lowpass(2400, gain);
    this.osc("sawtooth", 155, at, length + 0.1, filter);
    this.osc("square", 157.5, at, length + 0.1, filter);
    this.osc("sawtooth", 311, at, length + 0.1, filter, 8);
  }

  /** A struck bell with a clear pitch. */
  private bell(at: number, pitch: number, ring: number, loud: number) {
    const start = this.context.currentTime + at;
    for (const [part, share] of [
      [1, 1],
      [2.01, 0.45],
      [3.02, 0.2]
    ]) {
      const gain = this.context.createGain();
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(loud * share, start + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + ring / part);
      gain.connect(this.out);
      this.osc("sine", pitch * part, at, ring / part + 0.05, gain);
    }
  }

  /** A big metal bell: its overtones don't line up, which is what makes it clang. */
  private fireBell(at: number) {
    const start = this.context.currentTime + at;
    for (const [pitch, loud, ring] of [
      [587, 0.17, 1.5],
      [1190, 0.13, 1.1],
      [1571, 0.11, 0.9],
      [2210, 0.08, 0.6],
      [3140, 0.05, 0.35]
    ]) {
      const gain = this.context.createGain();
      gain.gain.setValueAtTime(loud, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + ring);
      gain.connect(this.out);
      this.osc("sine", pitch, at, ring, gain);
      this.osc("sine", pitch * 1.004, at, ring, gain);
    }
    this.breath(at, 0.03, 3500, 0.3);
  }

  private breath(at: number, length: number, pitch: number, loud: number) {
    const gain = this.level(at, Math.min(0.08, length / 3), length, length > 0.2 ? 0.25 : 0.03, loud);
    const band = this.context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = pitch;
    band.Q.value = 0.9;
    band.connect(gain);
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.connect(band);
    source.start(this.context.currentTime + at);
    source.stop(this.context.currentTime + at + length + 0.4);
    this.keep(source);
  }

  /** A steam locomotive's five-note chime, with the steam. */
  private train(at: number, length: number) {
    const start = this.context.currentTime + at;
    const gain = this.level(at, 0.09, length, 0.28, 0.13);
    const filter = this.lowpass(2100, gain);
    for (const pitch of [311, 370, 415.3, 494, 622]) {
      const osc = this.osc("sawtooth", pitch, at, length + 0.4, filter, 4);
      // The pressure builds up as the valve opens, and falls away as it closes
      osc.detune.setValueAtTime(-90, start);
      osc.detune.linearRampToValueAtTime(4, start + 0.14);
      osc.detune.setValueAtTime(4, start + length);
      osc.detune.linearRampToValueAtTime(-140, start + length + 0.3);
    }
    this.breath(at, length, 2600, 0.09);
  }

  private foghorn() {
    const gain = this.level(0, 0.12, 1.7, 0.35, 0.3);
    const filter = this.lowpass(620, gain, 1.2);
    for (const [pitch, cents] of [
      [87, 0],
      [87, 14],
      [130.8, -6]
    ])
      this.osc("sawtooth", pitch, 0, 2.3, filter, cents);
  }
}
