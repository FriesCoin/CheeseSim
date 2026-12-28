// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Drives Drive Sim with the keyboard when no controller is plugged in: the keys are reported as a standard gamepad, so
 * the team's code reads them as gamepad1. Only while a Drive Sim tab is showing.
 */

/** The browser's standard button order: A B X Y LB RB LT RT back start LS RS up down left right guide touchpad. */
const BUTTON_KEYS = [
  "KeyJ",
  "KeyK",
  "KeyL",
  "KeyI",
  "KeyQ",
  "KeyE",
  "KeyZ",
  "KeyC",
  "Backspace",
  "Enter",
  "",
  "",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
  "",
  ""
];
/** Left stick x, left stick y, right stick x, right stick y: the keys for -1 and +1 (up is -1). */
const AXIS_KEYS = [
  ["KeyA", "KeyD"],
  ["KeyW", "KeyS"],
  ["ArrowLeft", "ArrowRight"],
  ["ArrowUp", "ArrowDown"]
];
const KEYS = new Set([...BUTTON_KEYS, ...AXIS_KEYS.flat()].filter((key) => key !== ""));

function driveSimShowing(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>(".robotsim-stage")).some(
    (stage) => stage.offsetParent !== null
  );
}

/** Keys meant for something else: typing, a menu, or pressing the button that has the focus. */
function isForPage(event: KeyboardEvent): boolean {
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest("input, select, textarea, [contenteditable]")) return true;
  return event.code === "Enter" && target?.closest("button") !== null && target !== null;
}

export function installKeyboardPad() {
  const real = navigator.getGamepads.bind(navigator);
  const held = new Set<string>();
  const noController = () => !real().some((pad) => pad !== null && pad.connected);

  // First in line (capture on the window), so the same keys don't also move the 3D camera
  window.addEventListener(
    "keydown",
    (event) => {
      if (!KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isForPage(event) || !driveSimShowing() || !noController()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      held.add(event.code);
    },
    true
  );
  window.addEventListener("keyup", (event) => held.delete(event.code), true);
  window.addEventListener("blur", () => held.clear());

  navigator.getGamepads = () => {
    const pads = real();
    if (!noController() || !driveSimShowing()) return pads;
    const pressed = (key: string) => key !== "" && held.has(key);
    const keyboard = {
      index: 0,
      id: "Keyboard (WASD drive, arrows turn)",
      connected: true,
      mapping: "standard",
      axes: AXIS_KEYS.map(([minus, plus]) => Number(pressed(plus)) - Number(pressed(minus))),
      buttons: BUTTON_KEYS.map((key) => ({ pressed: pressed(key), touched: pressed(key), value: Number(pressed(key)) }))
    };
    return [keyboard as unknown as Gamepad];
  };
}
