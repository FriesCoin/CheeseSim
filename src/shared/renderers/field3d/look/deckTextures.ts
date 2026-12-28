// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Textures for the area around the field, all drawn in code (no image files): deck boards and the painted markings. */

import * as THREE from "three";
import { TEAM } from "../../../team";

/** The deck the field stands on (m), centered under it. */
export const DECK_X = 10.2;
export const DECK_Y = 7.6;
/** One repeat of the board texture covers this much deck (m). */
export const BOARD_TILE = 1.8;
const BOARDS = 12;

function canvas2d(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext("2d")!];
}

/** Repeatable random numbers, so the deck looks the same every time. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Sun-bleached boards: grain, knots, dark gaps, staggered ends and screws. Repeats in both directions. */
export function makeBoardCanvas(size = 1024): HTMLCanvasElement {
  const [canvas, ctx] = canvas2d(size, size);
  const random = makeRandom(4157);
  const h = size / BOARDS;
  for (let b = 0; b < BOARDS; b++) {
    const y = b * h;
    const light = 40 + random() * 13;
    const hue = 25 + random() * 9;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, size, h);
    ctx.clip();
    ctx.fillStyle = `hsl(${hue} ${24 + random() * 12}% ${light}%)`;
    ctx.fillRect(0, y, size, h);
    // Grain: long wavy strokes whose waves fit the texture's width, so it repeats without a seam
    for (let i = 0; i < 34; i++) {
      const gy = y + random() * h;
      const waves = 1 + Math.floor(random() * 3);
      const phase = random() * Math.PI * 2;
      const swing = 1 + random() * 3;
      ctx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const wy = gy + Math.sin((x / size) * waves * Math.PI * 2 + phase) * swing;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.lineWidth = 0.6 + random() * 1.7;
      ctx.strokeStyle =
        random() < 0.62 ? `rgba(48,28,14,${0.1 + random() * 0.24})` : `rgba(255,232,200,${0.06 + random() * 0.14})`;
      ctx.stroke();
    }
    // Knots
    if (random() < 0.55) {
      const kx = size * (0.12 + random() * 0.76);
      const ky = y + h * (0.3 + random() * 0.4);
      for (let ring = 5; ring > 0; ring--) {
        ctx.beginPath();
        ctx.ellipse(kx, ky, ring * 4.2, ring * 2.4, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(50,28,13,${0.1 + (5 - ring) * 0.07})`;
        ctx.fill();
      }
    }
    // Where two boards meet end to end, with a pair of screws on each side
    const end = size * (((b * 5) % BOARDS) / BOARDS + 0.03);
    ctx.fillStyle = "rgba(18,10,6,0.85)";
    ctx.fillRect(end, y, 3, h);
    for (const dx of [-15, 18]) {
      for (const dy of [0.24, 0.76]) {
        ctx.beginPath();
        ctx.arc(end + dx, y + h * dy, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(30,24,20,0.8)";
        ctx.fill();
      }
    }
    // Rounded board edges: light on top, dark below, and the gap itself
    ctx.fillStyle = "rgba(255,236,208,0.16)";
    ctx.fillRect(0, y + 3, size, 2);
    ctx.fillStyle = "rgba(20,11,6,0.35)";
    ctx.fillRect(0, y + h - 5, size, 3);
    ctx.fillStyle = "rgba(12,7,4,0.95)";
    ctx.fillRect(0, y + h - 2.5, size, 2.5);
    ctx.restore();
  }
  return canvas;
}

/** Worn paint on top of the boards: a border, and the team's name on both long edges. */
export function makePaintCanvas(pixelsPerMeter = 200): HTMLCanvasElement {
  const [canvas, ctx] = canvas2d(Math.round(DECK_X * pixelsPerMeter), Math.round(DECK_Y * pixelsPerMeter));
  const { width: w, height: h } = canvas;
  const m = pixelsPerMeter;
  const random = makeRandom(90210);

  // Border stripe
  ctx.lineWidth = 0.07 * m;
  ctx.strokeStyle = TEAM.color;
  ctx.strokeRect(0.2 * m, 0.2 * m, w - 0.4 * m, h - 0.4 * m);

  // Team name, each one facing a viewer on the opposite side of the field
  const line = (y: number, turn: number) => {
    ctx.save();
    ctx.translate(w / 2, y);
    ctx.rotate(turn);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fcf6df";
    ctx.font = `900 ${0.5 * m}px "Orbitron Variable", "Orbitron", "Inter Variable", sans-serif`;
    ctx.fillText(TEAM.name.toUpperCase() + "  " + TEAM.number, 0, 0, w * 0.72);
    ctx.restore();
  };
  line(0.82 * m, 0);
  line(h - 0.82 * m, Math.PI);

  // Wear: scratch the paint off in small flecks and along the boards
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.25 + random() * 0.6})`;
    ctx.fillRect(random() * w, random() * h, 2 + random() * 16, 1 + random() * 1.6);
  }
  const board = (BOARD_TILE / BOARDS) * m;
  ctx.fillStyle = "rgba(0,0,0,0.9)";
  for (let y = board; y < h; y += board) ctx.fillRect(0, y - 1.4, w, 2.2);
  return canvas;
}

/** A soft round glow for the bulbs. */
export function makeGlowCanvas(size = 64): HTMLCanvasElement {
  const [canvas, ctx] = canvas2d(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,240,205,1)");
  g.addColorStop(0.18, "rgba(255,206,120,0.65)");
  g.addColorStop(0.5, "rgba(255,150,60,0.16)");
  g.addColorStop(1, "rgba(255,120,30,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

export function toTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeat?: [number, number]
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  if (repeat !== undefined) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(...repeat);
  }
  return texture;
}
