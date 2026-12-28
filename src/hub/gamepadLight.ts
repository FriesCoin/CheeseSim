// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The controller-shaped light over the field: which buttons and sticks arrive. */

import { withAlpha } from "../shared/themeColors";

export type GamepadStatus = {
  /** The browser's name for it ("Xbox 360 Controller (STANDARD GAMEPAD ...)"). */
  name: string;
  /** The browser could map its buttons to the standard layout (if not, buttons may do the wrong thing). */
  standard: boolean;
  /** Input arrived in the last moment (a stick moved or a button was down). */
  active: boolean;
  /** This window has the keyboard focus (browsers only deliver controller input to the focused window). */
  windowFocused: boolean;
  /** Left stick x/y and right stick x/y, -1..1 (screen sense: y down). */
  sticks: [number, number, number, number];
  /** Standard buttons held: A B X Y LB RB LT RT Back Start LS RS Up Down Left Right. */
  buttons: boolean[];
  triggers: [number, number];
  /** What the code makes it do: how hard it rumbles (0 to 1), and the color of its light (null = off). */
  rumble: number;
  light: string | null;
};

const PAD_BODY =
  "M15 5h34c6 0 9.5 3 11.5 10l4.5 15c1.500 5-1 9-5.5 9-3.5 0-5.5-2.5-8-6l-3-4.5H20l-3 4.5c-2.5 3.5-4.5 6-8 6-4.5 0-7-4-5.5-9l4.5-15C5.5 8 9 5 15 5z";
const PAD_READY = "#ffd98a";
const PAD_LIVE = "#8be07c";

/** Short text beside the light. */
export function padMessage(g: GamepadStatus): string {
  const name = g.name.replace(/\s*\(.*$/, "").slice(0, 30) || "Controller";
  if (!g.windowFocused) return name + ": click this window to use it";
  if (!g.standard) return name + ": unusual button layout, some buttons may be off";
  if (g.name === "Keyboard") return g.active ? "Keyboard" : "Keyboard: WASD drives, arrows turn";
  return g.active ? name : name + ": connected, move a stick";
}

/** The light as inline SVG: yellow = connected, green with a glow = input arriving. */
export function padIconSvg(g: GamepadStatus): string {
  const stroke = g.active ? PAD_LIVE : PAD_READY;
  const fill = g.active ? withAlpha(PAD_LIVE, 0.28) : withAlpha(PAD_READY, 0.16);
  const b = (i: number) => g.buttons[i] === true;
  const dot = (cx: number, cy: number, r: number, lit: boolean, color = PAD_LIVE) =>
    '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + (lit ? color : "rgba(255,255,255,0.18)") + '"/>';
  const ring = (cx: number, cy: number, r: number) =>
    '<circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="' +
    r +
    '" fill="none" stroke="' +
    stroke +
    '" stroke-opacity="0.55" stroke-width="1"/>';
  const stickDot = (cx: number, cy: number, x: number, y: number) =>
    '<circle cx="' +
    (cx + x * 3.5).toFixed(2) +
    '" cy="' +
    (cy + y * 3.5).toFixed(2) +
    '" r="2.4" fill="' +
    stroke +
    '"/>';
  const bar = (x: number, w: number, level: number) =>
    '<rect x="' +
    x +
    '" y="0" width="' +
    w +
    '" height="3" rx="1.5" fill="rgba(255,255,255,0.18)"/>' +
    '<rect x="' +
    x +
    '" y="0" width="' +
    (w * Math.max(0, Math.min(1, level))).toFixed(2) +
    '" height="3" rx="1.5" fill="' +
    PAD_LIVE +
    '"/>';
  const [lx, ly, rx, ry] = g.sticks;
  const glow = g.active ? ' style="filter: drop-shadow(0 0 4px ' + PAD_LIVE + ')"' : "";
  return (
    '<svg class="pad-icon" viewBox="0 -3 64 50" width="64" height="50"' +
    glow +
    ">" +
    '<path d="' +
    PAD_BODY +
    '" fill="' +
    fill +
    '" stroke="' +
    stroke +
    '" stroke-width="2" stroke-linejoin="round"/>' +
    // The light the code can set (a PlayStation controller's light bar)
    (g.light === null
      ? ""
      : '<rect x="25" y="9.5" width="14" height="4.5" rx="2" fill="' +
        g.light +
        '" style="filter: drop-shadow(0 0 3px ' +
        g.light +
        ')"/>') +
    // Bumpers + triggers
    '<g transform="translate(8 -2)">' +
    bar(0, 12, g.triggers[0]) +
    "</g>" +
    '<g transform="translate(44 -2)">' +
    bar(0, 12, g.triggers[1]) +
    "</g>" +
    '<rect x="10" y="3.5" width="10" height="2" rx="1" fill="' +
    (b(4) ? PAD_LIVE : "rgba(255,255,255,0.18)") +
    '"/>' +
    '<rect x="44" y="3.5" width="10" height="2" rx="1" fill="' +
    (b(5) ? PAD_LIVE : "rgba(255,255,255,0.18)") +
    '"/>' +
    // Sticks
    ring(21, 17, 5.5) +
    stickDot(21, 17, lx, ly) +
    ring(43, 27, 5.5) +
    stickDot(43, 27, rx, ry) +
    // D-pad (up, down, left, right)
    dot(31, 21, 1.7, b(12)) +
    dot(31, 29, 1.7, b(13)) +
    dot(27, 25, 1.7, b(14)) +
    dot(35, 25, 1.7, b(15)) +
    // A B X Y
    dot(43, 21, 2, b(0), "#8be07c") +
    dot(43, 13, 2, b(3), "#ffd75e") +
    dot(47, 17, 2, b(1), "#ff8379") +
    dot(39, 17, 2, b(2), "#7fb0ff") +
    "</svg>"
  );
}
