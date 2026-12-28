// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Which driving tab (Drive Sim or Drive Competition) runs the app's live clock. Only one can: a new one stops the old. */

export interface SimLiveTab {
  stop3d(): void;
}

let owner: SimLiveTab | null = null;

/** Stops whichever other driving tab holds the live clock (e.g. one hidden a moment ago). */
export function stopOtherSims(tab: SimLiveTab) {
  if (owner !== null && owner !== tab) owner.stop3d();
}

export function claimLive(tab: SimLiveTab) {
  owner = tab;
}

export function releaseLive(tab: SimLiveTab) {
  if (owner === tab) owner = null;
}

// With no controller plugged in, the keyboard stands in for one while the Drive Sim tab is showing.
// Buttons are in the browser's standard order: A B X Y LB RB LT RT back start LS RS up down left right guide touchpad.
const BUTTON_KEYS = "KeyJ KeyK KeyL KeyI KeyQ KeyE KeyZ KeyC Backspace Enter - - Digit1 Digit2 Digit3 Digit4 - -".split(
  " "
);
const AXIS_KEYS = "KeyA KeyD KeyW KeyS ArrowLeft ArrowRight ArrowUp ArrowDown".split(" ");

if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.getGamepads !== undefined) {
  const real = navigator.getGamepads.bind(navigator);
  const held = new Set<string>();
  const driveSimShowing = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".robotsim-stage")).some((stage) => stage.offsetParent !== null);

  // Capture phase: the stage stops keydown from bubbling
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!BUTTON_KEYS.includes(event.code) && !AXIS_KEYS.includes(event.code)) return;
      if ((event.target as HTMLElement | null)?.closest?.("input, select, textarea")) return;
      if (!driveSimShowing()) return;
      event.preventDefault();
      held.add(event.code);
    },
    true
  );
  window.addEventListener("keyup", (event) => held.delete(event.code), true);
  window.addEventListener("blur", () => held.clear());

  navigator.getGamepads = () => {
    const pads = real();
    if (pads.some((pad) => pad !== null && pad.connected) || !driveSimShowing()) return pads;
    const axis = (i: number) => Number(held.has(AXIS_KEYS[i * 2 + 1])) - Number(held.has(AXIS_KEYS[i * 2]));
    const keyboard = {
      index: 0,
      id: "Keyboard (WASD drive, arrows turn)",
      connected: true,
      mapping: "standard",
      axes: [0, 1, 2, 3].map(axis),
      buttons: BUTTON_KEYS.map((code) => ({
        pressed: held.has(code),
        touched: held.has(code),
        value: Number(held.has(code))
      }))
    };
    return [keyboard as unknown as Gamepad];
  };
}
