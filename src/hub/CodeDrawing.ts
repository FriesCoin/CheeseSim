// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What the robot code draws on its dashboard's field picture (its path, where it thinks the robot is), drawn on the
 * floor of the 3D field too. It listens to the dashboards the way their own pages do.
 *
 * The canvas is the field from above with the red wall at the bottom: right and up are x and y of FTC's traditional
 * frame. Both dashboards' field pictures work out to that.
 */

import type { DashboardPage } from "./Dashboards";

const SIZE = 1024;
/** Pixels per inch of a 144 in field. */
const S = SIZE / 144;
/** Hairlines on a flat picture can't be seen on a floor (in). */
const THINNEST = 0.8;
const SHOWN_KEY = "cheesescope.codeDrawing";

/** Which web socket each one sends its drawings through. */
const SOCKETS: Record<string, string> = { "FTC Dashboard": "ws://127.0.0.1:8000", Panels: "ws://127.0.0.1:8002" };

export type DashboardOp = { type: string; [key: string]: any };
export type PanelsPacket = {
  preset?: {
    offsetX?: number;
    offsetY?: number;
    rotation?: string;
    flipX?: boolean;
    flipY?: boolean;
    reverseXY?: boolean;
  };
  items: { type: string; style?: { fill?: string; outlineFill?: string; outlineWidth?: number }; [key: string]: any }[];
};

export default class CodeDrawing {
  readonly canvas = document.createElement("canvas");
  /** Counts up with each new drawing. */
  version = 0;
  private ctx: CanvasRenderingContext2D;
  private sockets = new Map<string, WebSocket>();
  private pages: DashboardPage[] = [];
  private empty = true;
  private shown = localStorage.getItem(SHOWN_KEY) !== "off";

  constructor(private button: HTMLButtonElement) {
    this.canvas.width = this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext("2d")!;
    button.addEventListener("click", () => {
      this.shown = !this.shown;
      localStorage.setItem(SHOWN_KEY, this.shown ? "on" : "off");
      this.refresh();
    });
    this.refresh();
  }

  /** The canvas to put on the floor (null = nothing to show). */
  get(): HTMLCanvasElement | null {
    return this.shown && !this.empty ? this.canvas : null;
  }

  /** The dashboards that are running now. */
  listen(pages: DashboardPage[]) {
    this.pages = pages;
    if (pages.length === 0) this.clear();
    for (const [name, socket] of this.sockets) if (!pages.some((page) => page.name === name)) socket.close();
    for (const { name } of pages) if (name in SOCKETS && !this.sockets.has(name)) this.connect(name);
  }

  /** A new run: the last one's drawing goes. */
  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, SIZE, SIZE);
    this.empty = true;
    this.version++;
    this.refresh();
  }

  private refresh() {
    this.button.hidden = this.empty;
    this.button.classList.toggle("active", this.shown);
  }

  private connect(name: string) {
    const socket = new WebSocket(SOCKETS[name]);
    this.sockets.set(name, socket);
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") this.read(event.data);
    });
    socket.addEventListener("close", () => {
      this.sockets.delete(name);
      setTimeout(() => {
        if (this.pages.some((page) => page.name === name) && !this.sockets.has(name)) this.connect(name);
      }, 2000);
    });
  }

  private read(text: string) {
    // Everything else they send (pictures, settings, graphs) is for their own pages
    const ends = text.slice(0, 120) + text.slice(-120);
    const panels = ends.includes('"canvasPacket"');
    if (!panels && !ends.includes('"RECEIVE_TELEMETRY"')) return;
    try {
      const message = JSON.parse(text);
      if (panels) {
        const packet: PanelsPacket = message.data;
        if (packet.items.length > 0) this.draw(() => drawPanels(this.ctx, packet));
        else if (!this.empty) this.clear();
      } else {
        const overlays: DashboardOp[][] = message.telemetry.map((packet: any) => packet.fieldOverlay?.ops ?? []);
        const last = overlays.filter((ops) => ops.length > 0).pop();
        if (last !== undefined) this.draw(() => drawDashboard(this.ctx, last));
      }
    } catch {
      // A version that sends something else: its own page still shows it
    }
  }

  private draw(paint: () => void) {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, SIZE, SIZE);
    this.ctx.save();
    paint();
    this.ctx.restore();
    this.version++;
    if (!this.empty) return;
    this.empty = false;
    this.refresh();
  }
}

/** FTC Dashboard's `packet.fieldOverlay()`: x and y are FTC's traditional frame, in inches. */
export function drawDashboard(ctx: CanvasRenderingContext2D, ops: DashboardOp[]) {
  const user = { x: 0, y: 0, turn: 0, scaleX: 1, scaleY: 1 };
  const place = () => {
    ctx.setTransform(S, 0, 0, -S, SIZE / 2, SIZE / 2);
    ctx.translate(user.x, user.y);
    ctx.rotate(user.turn);
    ctx.scale(user.scaleX, user.scaleY);
  };
  place();
  ctx.lineWidth = 1;
  const line = (xs: number[], ys: number[]) => {
    ctx.beginPath();
    xs.forEach((x, i) => (i === 0 ? ctx.moveTo(x, ys[i]) : ctx.lineTo(x, ys[i])));
  };
  for (const op of ops) {
    if (op.type === "scale") Object.assign(user, { scaleX: op.scaleX, scaleY: op.scaleY });
    if (op.type === "rotation") user.turn = op.rotation;
    if (op.type === "translate") Object.assign(user, { x: op.x, y: op.y });
    if (["scale", "rotation", "translate"].includes(op.type)) place();
    else if (op.type === "fill") ctx.fillStyle = op.color;
    else if (op.type === "stroke") ctx.strokeStyle = op.color;
    else if (op.type === "strokeWidth") ctx.lineWidth = Math.max(THINNEST, op.width);
    else if (op.type === "alpha") ctx.globalAlpha = op.alpha;
    else if (op.type === "circle") {
      ctx.beginPath();
      ctx.arc(op.x, op.y, op.radius, 0, 2 * Math.PI);
      if (op.stroke) ctx.stroke();
      else ctx.fill();
    } else if (op.type === "polygon") {
      line(op.xPoints, op.yPoints);
      ctx.closePath();
      if (op.stroke) ctx.stroke();
      else ctx.fill();
    } else if (op.type === "polyline") {
      line(op.xPoints, op.yPoints);
      ctx.stroke();
    } else if (op.type === "spline") {
      const at = (t: number, k: string[]) => k.reduce((sum, name) => sum * t + op[name], 0);
      const steps = Array.from({ length: 101 }, (_, i) => i / 100);
      line(
        steps.map((t) => at(t, ["ax", "bx", "cx", "dx", "ex", "fx"])),
        steps.map((t) => at(t, ["ay", "by", "cy", "dy", "ey", "fy"]))
      );
      ctx.stroke();
    } else if (op.type === "text") {
      ctx.save();
      // Its page has x up and y to the left: (0, 0) there is the corner at x = 72, y = 72
      if (op.usePageFrame) ctx.setTransform(0, S, -S, 0, SIZE, 0);
      ctx.font = op.font;
      ctx.translate(op.x, op.y);
      if (!op.usePageFrame) ctx.scale(1, -1);
      ctx.rotate(op.theta);
      if (op.stroke) ctx.strokeText(op.text, 0, 0);
      else ctx.fillText(op.text, 0, 0);
      ctx.restore();
    }
    // Pictures and grids are field backgrounds: here the field is real
  }
}

/** Panels' `PanelsField`: its preset says how the code's own coordinates (Pedro Pathing's, say) lie on the field. */
export function drawPanels(ctx: CanvasRenderingContext2D, packet: PanelsPacket) {
  const { offsetX = 0, offsetY = 0, rotation = "DEG_0", flipX, flipY, reverseXY } = packet.preset ?? {};
  const turn = (Number(/\d+/.exec(rotation)?.[0] ?? 0) * Math.PI) / 180;
  ctx.setTransform(S, 0, 0, S, SIZE / 2, SIZE / 2);
  ctx.rotate(turn);
  ctx.transform(0, -1, 1, 0, 0, 0); // Its x is up and its y is to the right
  if (reverseXY) ctx.transform(0, 1, 1, 0, 0, 0);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.translate(offsetX, offsetY);

  for (const item of packet.items) {
    const { fill = "transparent", outlineFill = "black", outlineWidth = 0 } = item.style ?? {};
    const filled = fill !== "transparent" && fill !== "";
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = outlineFill;
    ctx.lineWidth = Math.max(THINNEST, outlineWidth);
    if (item.type !== "CIRCLE" && item.rotation) {
      const [x, y] = item.type === "LINE" ? [item.x1, item.y1] : [item.x, item.y];
      ctx.translate(x, y);
      ctx.rotate(item.rotation);
      ctx.translate(-x, -y);
    }
    ctx.beginPath();
    if (item.type === "CIRCLE") ctx.arc(item.x, item.y, item.r, 0, 2 * Math.PI);
    else if (item.type === "RECTANGLE") ctx.rect(item.x, item.y, item.w, item.h);
    else if (item.type === "LINE") {
      ctx.moveTo(item.x1, item.y1);
      ctx.lineTo(item.x2, item.y2);
    }
    if (filled && item.type !== "LINE") ctx.fill();
    if (outlineWidth > 0 || item.type === "LINE") ctx.stroke();
    ctx.restore();
  }
}
