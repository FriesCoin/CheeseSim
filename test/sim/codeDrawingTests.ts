// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What the code draws on a dashboard has to lie on the same spot of the simulated field. */

import { drawDashboard, drawPanels } from "../../src/hub/CodeDrawing";

type Check = (name: string, ok: boolean, detail?: string) => void;
type Matrix = [number, number, number, number, number, number];

/** A canvas that only remembers where circles end up. */
function recorder() {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  const saved: Matrix[] = [];
  const circles: [number, number][] = [];
  const ctx = {
    setTransform: (...next: Matrix) => (m = next),
    transform(a: number, b: number, c: number, d: number, e: number, f: number) {
      const [A, B, C, D, E, F] = m;
      m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
    },
    translate: (x: number, y: number) => ctx.transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => ctx.transform(x, 0, 0, y, 0, 0),
    rotate: (t: number) => ctx.transform(Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0),
    save: () => saved.push(m),
    restore: () => (m = saved.pop() ?? m),
    arc: (x: number, y: number) => circles.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]),
    beginPath() {},
    fill() {},
    stroke() {}
  };
  /** Back to inches from the middle of the field: x to the right and y up. */
  const at = () =>
    circles.map(([x, y]) => [x / (1024 / 144) - 72, 72 - y / (1024 / 144)].map((v) => Math.round(v * 10) / 10 + 0));
  return { ctx: ctx as unknown as CanvasRenderingContext2D, at };
}

export function testCodeDrawing(check: Check) {
  console.log("\nWhat the code draws");
  {
    const { ctx, at } = recorder();
    drawDashboard(ctx, [
      { type: "circle", x: 60, y: 10, radius: 3, stroke: false },
      { type: "translate", x: 10, y: 20 },
      { type: "rotation", rotation: Math.PI / 2 },
      { type: "circle", x: 5, y: 0, radius: 3, stroke: true }
    ]);
    check(
      "FTC Dashboard's x and y are FTC's field frame",
      JSON.stringify(at()) === "[[60,10],[10,25]]",
      JSON.stringify(at())
    );
  }
  const panels = (preset: Parameters<typeof drawPanels>[1]["preset"], x: number, y: number) => {
    const { ctx, at } = recorder();
    drawPanels(ctx, { preset, items: [{ type: "CIRCLE", x, y, r: 3, style: { fill: "red" } }] });
    return at()[0].join();
  };
  const ftc = panels({ reverseXY: true }, 60, 10);
  const pedro = panels({ offsetX: -72, offsetY: -72, flipY: true, rotation: "DEG_90" }, 132, 82);
  check(
    "Panels' FTC and Pedro Pathing presets lie where its own page shows them",
    ftc === "60,10" && pedro === "60,10",
    ftc + " " + pedro
  );
}
