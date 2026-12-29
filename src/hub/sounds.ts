// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Everything the app plays: the match clock, a shot and a pickup (ballSounds.ts).
 *
 * The match clock's sounds come from a recording of a whole match (www/sounds/match.mp3):
 * matchRecording.ts finds the sounds in it, MatchCues.ts says when each one plays. A team can use another recording, or files of
 * single sounds: they go in its match sounds folder (gear menu, src/main/electron/matchSounds.ts).
 */

import type { BallCue } from "../shared/physics/robotsim/BallCues";
import { MATCH_CUES, type MatchCue } from "../shared/physics/robotsim/MatchCues";
import { cutMatch } from "../shared/physics/robotsim/matchRecording";
import playBall from "./ballSounds";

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

/** The highest peak in a recording is made this high (1 = as loud as it gets). */
const PEAK = 0.9;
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
    const sound = await decode(bytes);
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

/** Offline, because that works before the first click: the sounds are ready when the first match starts. */
const decode = (bytes: Uint8Array) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice().buffer);

const channels = (sound: AudioBuffer) =>
  Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));

export default class Sounds {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private newest = 0;
  private sounds = new Map<MatchCue, AudioBuffer>();
  private playing: AudioBufferSourceNode[] = [];
  private volume = 0.6;

  /** Call from a click or key press: before one, a page may not make sound. */
  wake() {
    if (this.context === null) {
      try {
        this.context = new AudioContext({ latencyHint: "interactive" });
      } catch (error) {
        console.warn("No sound on this computer", error);
        return;
      }
      this.out = this.context.createGain();
      this.out.gain.value = this.volume ** 2;
      this.out.connect(this.context.destination);
    }
    if (this.context.state === "suspended") void this.context.resume();
  }

  /** @param volume 0 to 1 */
  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    // Loudness is heard in ratios: squaring makes the slider feel even
    if (this.context !== null) this.out!.gain.setTargetAtTime(this.volume ** 2, this.context.currentTime, 0.02);
  }

  /** The recordings, by file name. A later one goes over an earlier one, and a single sound over a whole match. */
  async setRecordings(files: Record<string, Uint8Array>) {
    const mine = ++this.newest;
    const single = new Map<MatchCue, AudioBuffer>();
    const whole = new Map<MatchCue, AudioBuffer>();
    for (const [file, bytes] of Object.entries(files)) {
      try {
        const sound = await decode(bytes);
        const cue = cueOf(file);
        if (cue !== undefined) single.set(cue, sound);
        else for (const [found, piece] of pieces(sound)) whole.set(found, piece);
      } catch {
        console.warn("Not a sound this computer can play: " + file);
      }
    }
    // A single countdown says all three
    if (single.has("three")) for (const cue of ["two", "one"] as const) whole.delete(cue);
    if (mine === this.newest) this.sounds = new Map([...whole, ...single]);
  }

  play(cue: MatchCue | BallCue) {
    if (this.context === null) return;
    if (cue === "shot" || cue === "pickup") return playBall(cue, this.context, this.out!);
    if (cue === "stopped" || cue === "charge") this.silence();
    const sound = this.sounds.get(cue);
    if (sound === undefined) return;
    const source = this.context.createBufferSource();
    source.buffer = sound;
    source.connect(this.out!);
    source.start();
    this.playing.push(source);
    source.onended = () => (this.playing = this.playing.filter((s) => s !== source));
  }

  /** Whatever the match clock is still playing stops. */
  silence() {
    for (const source of this.playing) source.stop();
    this.playing = [];
  }
}

/** The sounds in a recording of a whole match, each on its own. */
function pieces(sound: AudioBuffer): Map<MatchCue, AudioBuffer> {
  const result = new Map<MatchCue, AudioBuffer>();
  const all = channels(sound);
  const cuts = cutMatch(all, sound.sampleRate);
  if (cuts === null) return result;
  // Some recordings are off center all the way through: a piece of that would click
  const offsets = all.map((samples) => {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i];
    return sum / samples.length;
  });
  let highest = 1e-4;
  for (const { from, to } of cuts.values()) {
    all.forEach((samples, i) => {
      for (let s = from; s < to; s++) highest = Math.max(highest, Math.abs(samples[s] - offsets[i]));
    });
  }
  for (const [cue, { from, to }] of cuts) {
    const piece = new AudioBuffer({ numberOfChannels: all.length, length: to - from, sampleRate: sound.sampleRate });
    all.forEach((samples, i) => {
      const out = piece.getChannelData(i);
      for (let s = 0; s < out.length; s++) {
        const fade = Math.min(1, s / (FADE_IN * sound.sampleRate), (out.length - s) / (FADE_OUT * sound.sampleRate));
        out[s] = (samples[from + s] - offsets[i]) * fade * (PEAK / highest);
      }
    });
    result.set(cue, piece);
  }
  return result;
}
