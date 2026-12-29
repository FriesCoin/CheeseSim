// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Two short sounds, made with Web Audio: a ball leaves the shooter, and a ball goes into the robot. */

import type { BallCue } from "../shared/physics/robotsim/BallCues";

export default function playBall(cue: BallCue, context: BaseAudioContext, out: AudioNode) {
  if (cue === "shot") {
    slide(context, out, 190, 62, 0.15, 0.5);
    puff(context, out, 0.1, 0.4);
  } else slide(context, out, 380, 720, 0.12, 0.45);
}

/** A tone that slides from one pitch (Hz) to another: down is a thump, up is a pop. */
function slide(context: BaseAudioContext, out: AudioNode, from: number, to: number, seconds: number, loud: number) {
  const now = context.currentTime;
  const osc = context.createOscillator();
  osc.frequency.setValueAtTime(from, now);
  osc.frequency.exponentialRampToValueAtTime(to, now + seconds);
  osc.connect(fade(context, out, seconds, loud));
  osc.start(now);
  osc.stop(now + seconds);
}

/** Air: a little filtered noise. */
function puff(context: BaseAudioContext, out: AudioNode, seconds: number, loud: number) {
  const noise = context.createBuffer(1, Math.ceil(seconds * context.sampleRate), context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 900;
  filter.Q.value = 0.8;
  source.connect(filter).connect(fade(context, out, seconds, loud));
  source.start();
}

function fade(context: BaseAudioContext, out: AudioNode, seconds: number, loud: number): GainNode {
  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(loud, now + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  gain.connect(out);
  return gain;
}
