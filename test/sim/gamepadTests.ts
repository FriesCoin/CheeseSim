// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks which controller and which keys reach the robot code, with a pretend window (part of `npm run test:extras`). */

import Gamepads from "../../src/hub/gamepads";

export function gamepadTests(check: (name: string, ok: boolean, info?: string) => void) {
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  let plugged: unknown[] = [];
  let inFront = true;
  const pretend: Record<string, unknown> = {
    HTMLElement: class {},
    window: { addEventListener: (type: string, f: (event: unknown) => void) => (listeners[type] ??= []).push(f) },
    document: { hasFocus: () => inFront },
    navigator: { getGamepads: () => plugged }
  };
  const real = new Map(Object.keys(pretend).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(pretend))
    Object.defineProperty(globalThis, name, { value, configurable: true });

  const pads = new Gamepads();
  const send = (type: string, code = "", more = {}) => {
    const event = { code, key: code, target: null, preventDefault() {}, stopImmediatePropagation() {}, ...more };
    for (const f of listeners[type] ?? []) f(event);
  };
  /** Left stick, up and down, of gamepad1 and gamepad2. */
  const sticks = () =>
    pads
      .read()
      .states.map((state) => state[1])
      .join();
  const who = () =>
    pads
      .read()
      .pads.map(({ status, user }) => status.name + "=" + user)
      .join();
  const pad = (index: number, held: number[] = [], up = 0) => ({
    index,
    id: "P" + index,
    connected: true,
    mapping: "standard",
    axes: [0, up, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: Number(held.includes(i)) }))
  });

  send("keydown", "KeyW");
  const driving = sticks();
  send("blur");
  check(
    "a held key drives, and is let go when another window comes in front",
    driving === "-1,0" && sticks() === "0,0"
  );
  send("keydown", "KeyW");
  send("keydown", "MetaLeft", { key: "Meta", metaKey: true });
  send("keyup", "MetaLeft", { key: "Meta" });
  check("a key let go while Cmd was down isn't stuck", sticks() === "0,0", sticks());

  plugged = [pad(0)];
  const alone = who();
  plugged = [pad(0), pad(1)];
  const both = who();
  plugged = [pad(0), pad(1, [9, 0])];
  const swapped = who();
  check(
    "controllers are gamepad1 and gamepad2, and Start + A swaps them",
    alone === "P0=1" && both === "P0=1,P1=2" && swapped === "P1=1,P0=2",
    [alone, both, swapped].join(" | ")
  );
  plugged = [pad(0, [], -1), null];
  const left = sticks();
  plugged = [pad(0), null, pad(2)];
  check("one pulled out in a match lets go, and comes back as what it was", left === "0,-1" && who() === "P2=1,P0=2");
  inFront = false;
  plugged = [pad(0, [0], -1), null, pad(2, [1], 1)];
  check("nothing is pressed while another window is in front", sticks() === "0,0");

  for (const [name, before] of real) {
    if (before === undefined) delete (globalThis as Record<string, unknown>)[name];
    else Object.defineProperty(globalThis, name, before);
  }
}
