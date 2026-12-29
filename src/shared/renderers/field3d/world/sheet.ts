// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Every sign, menu, label and shelf at the store and in the pit, painted on one sheet: one picture for the graphics card. */

import * as THREE from "three";
import { TEAM } from "../../../team";
import { uiFont } from "../../../themeColors";
import { Cell, PLAIN, SHEET } from "./Parts";
import { makeRandom } from "./layout";

export const DISPLAY = '"Bagel Fat One", ' + uiFont(10).split("px ")[1];

export const CELLS = {
  sign: [0, 0, 1536, 224],
  ice: [1568, 8, 216, 162],
  street: [1792, 8, 248, 62],
  avenue: [1792, 78, 248, 62],
  manager: [1792, 148, 248, 72],
  shelves: [0, 232, 1024, 512],
  fridge: [1032, 232, 504, 400],
  menu: [1544, 232, 496, 400],
  laptop: [1032, 640, 200, 104],
  number: [1240, 640, 296, 104],
  label: [1544, 640, 104, 104],
  prices: [1656, 640, 384, 104],
  wall: [0, 752, 640, 268],
  /** (On its side: its top is to the right.) */
  board: [648, 752, 416, 256]
} as const satisfies Record<string, Cell>;

type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

const center = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: string, color: string) => {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.fillText(text, x, y);
};

/** The sandwich, about 200 wide around the middle: flat, like a sign painter does it. */
function sandwich(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  const blob = (color: string, trace: () => void) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    trace();
    ctx.fill();
  };
  blob("#d98a34", () => ctx.roundRect(-96, 34, 192, 34, [6, 6, 18, 18]));
  blob("#7a3f22", () => {
    for (let i = 0; i < 9; i++) ctx.arc(-84 + i * 21, 27, 14, 0, 7);
  });
  blob(TEAM.green, () => {
    for (let i = 0; i < 11; i++) ctx.arc(-95 + i * 19, 11, 11, 0, 7);
  });
  blob("#ffd348", () => {
    ctx.moveTo(-100, -8);
    ctx.lineTo(100, -8);
    ctx.lineTo(72, 14);
    ctx.lineTo(52, 2);
    ctx.lineTo(16, 30);
    ctx.lineTo(-20, 2);
    ctx.lineTo(-50, 22);
    ctx.lineTo(-76, 2);
  });
  blob("#e79a3e", () => ctx.roundRect(-98, -66, 196, 60, [58, 58, 8, 8]));
  blob("#fbe6bd", () => {
    for (const [sx, sy] of [
      [-56, -34],
      [-26, -50],
      [6, -36],
      [36, -50],
      [62, -30],
      [-4, -57]
    ]) {
      ctx.moveTo(sx + 7, sy);
      ctx.ellipse(sx, sy, 7, 3.6, sx * 0.05, 0, 7);
    }
  });
  ctx.restore();
}

const shelves: Paint = (ctx, w, h) => {
  const own = makeRandom(31);
  const glow = ctx.createLinearGradient(0, 0, 0, h);
  glow.addColorStop(0, "#fff3d6");
  glow.addColorStop(1, "#b98d58");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  const colors = [
    "#e2362c",
    "#ffb71c",
    "#2f7de0",
    "#6cc24a",
    "#8a4fd0",
    "#f4f0e6",
    "#ff7a1f",
    "#1f9e93",
    "#f06aa6",
    "#30303a"
  ];
  const rows = 6;
  for (let row = 0; row < rows; row++) {
    const [top, bottom] = [(row * h) / rows + 12, ((row + 1) * h) / rows - 9];
    ctx.fillStyle = "rgba(40,20,10,0.35)";
    ctx.fillRect(0, top - 12, w, 20);
    for (let x = 4; x < w; ) {
      // A few of the same next to each other
      const width = 13 + own() * 22;
      const tall = (bottom - top) * (0.55 + 0.42 * own());
      const [body, label] = [colors[Math.floor(own() * 10)], colors[Math.floor(own() * 10)]];
      for (let k = 0; k < 2 + own() * 4 && x < w; k++, x += width + 1.5) {
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.roundRect(x, bottom - tall, width, tall, 3);
        ctx.fill();
        ctx.fillStyle = label;
        ctx.fillRect(x + 1.5, bottom - tall * 0.66, width - 3, tall * 0.3);
        ctx.fillStyle = "rgba(255,255,255,0.28)";
        ctx.fillRect(x + 2, bottom - tall + 2, 3, tall - 4);
      }
      x += own() * 6;
    }
    ctx.fillStyle = "#6d4a2c";
    ctx.fillRect(0, bottom, w, 9);
    ctx.fillStyle = "#ffe9b8";
    for (let x = 10; x < w; x += 46) ctx.fillRect(x, bottom + 2, 18, 5);
  }
};

/** Three glass doors with cold light behind them. */
const fridge: Paint = (ctx, w, h) => {
  const own = makeRandom(77);
  ctx.fillStyle = "#39414c";
  ctx.fillRect(0, 0, w, h);
  const bottles = ["#e2362c", "#ff9a1f", "#5cb8ff", "#7ed56f", "#a874f0", "#ffe05a", "#ffffff", "#3c2a22"];
  for (let door = 0; door < 3; door++) {
    const [left, wide] = [10 + (door * (w - 10)) / 3, (w - 10) / 3 - 10];
    const cold = ctx.createLinearGradient(0, 26, 0, h);
    cold.addColorStop(0, "#f2fbff");
    cold.addColorStop(1, "#86b4cf");
    ctx.fillStyle = cold;
    ctx.fillRect(left, 26, wide, h - 40);
    for (let row = 0; row < 5; row++) {
      const floor = 26 + ((row + 1) * (h - 40)) / 5 - 5;
      const color = bottles[Math.floor(own() * bottles.length)];
      const other = bottles[Math.floor(own() * bottles.length)];
      for (let x = left + 5, i = 0; x < left + wide - 12; x += 15.4, i++) {
        const tall = 50 + 6 * own();
        ctx.fillStyle = i < 5 ? color : other;
        ctx.beginPath();
        ctx.roundRect(x, floor - tall * 0.74, 13, tall * 0.74, 3);
        ctx.roundRect(x + 3.5, floor - tall, 6, tall * 0.3, 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.fillRect(x + 1.5, floor - tall * 0.5, 10, tall * 0.2);
      }
      ctx.fillStyle = "#5f7687";
      ctx.fillRect(left, floor, wide, 4);
    }
    ctx.fillStyle = "rgba(255,255,255,0.20)";
    ctx.beginPath();
    ctx.moveTo(left + wide * 0.55, 26);
    ctx.lineTo(left + wide * 0.85, 26);
    ctx.lineTo(left + wide * 0.35, h - 14);
    ctx.lineTo(left + wide * 0.05, h - 14);
    ctx.fill();
    ctx.fillStyle = "#1d232b";
    ctx.fillRect(left + wide - 9, h * 0.42, 5, 90);
  }
};

const menu: Paint = (ctx, w, h) => {
  ctx.fillStyle = "#17211d";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#a9713c";
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);
  ctx.textBaseline = "middle";
  center(ctx, "Menu", w / 2, 54, "58px " + DISPLAY, "#ffd348");
  const rows: [string, string, string][] = [
    ["Chopped cheese", "8", "#ffffff"],
    ["With extra cheese", "9", "#ffffff"],
    ["Extra extra cheese", "10", TEAM.green],
    ["Crater fries", "4", "#ffffff"],
    ["Comet cola", "2", "#ffffff"],
    ["A pat for the cat", "0", "#ffb3d1"]
  ];
  rows.forEach(([what, price, color], i) => {
    const y = 112 + i * 47;
    ctx.font = uiFont(30, 600);
    ctx.fillStyle = color;
    ctx.textAlign = "left";
    ctx.fillText(what, 34, y);
    const from = 44 + ctx.measureText(what).width;
    ctx.textAlign = "right";
    ctx.fillText(price, w - 34, y);
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    for (let x = from; x < w - 80; x += 14) ctx.fillRect(x, y + 7, 4, 4);
  });
};

/** Painted by hand on boards, for the side that you see from the field. */
const wall: Paint = (ctx, w, h) => {
  const own = makeRandom(9);
  ctx.fillStyle = "#f1dfb6";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(134, 142);
  for (let i = 0; i < 20; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#f7b93c" : "#f1dfb6";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 420, (i / 20) * Math.PI * 2, ((i + 1) / 20) * Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = "#f1dfb6";
  ctx.fillRect(262, 0, w, h);
  sandwich(ctx, 134, 140, 1.12);
  ctx.textBaseline = "middle";
  center(ctx, "Hot off", 446, 70, "74px " + DISPLAY, "#c33a25");
  center(ctx, "the grill", 446, 142, "74px " + DISPLAY, "#c33a25");
  center(ctx, "Best deli on this moon", 446, 212, uiFont(30, 700), TEAM.ink);
  ctx.lineWidth = 12;
  ctx.strokeStyle = "#1f4a34";
  ctx.strokeRect(6, 6, w - 12, h - 12);
  // Boards, weather and a little dirt
  ctx.fillStyle = "rgba(60,30,10,0.28)";
  for (const y of [66, 133, 200]) ctx.fillRect(0, y, w, 2.5);
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = own() < 0.6 ? "rgba(90,50,20,0.13)" : "rgba(255,250,235,0.16)";
    ctx.fillRect(own() * w, own() * h, 1 + own() * 26, 1 + own() * 2);
  }
};

const board: Paint = (ctx, w) => {
  ctx.fillStyle = "#1d2623";
  ctx.fillRect(0, 0, w, 416);
  const line = (text: string, y: number, size: number, color: string) =>
    center(ctx, text, w / 2, y, size + "px " + DISPLAY, color);
  line("Today", 62, 46, "#ffffff");
  line("Chopped", 128, 50, "#ffd348");
  line("cheese", 176, 50, "#ffd348");
  line("Tomorrow", 262, 42, "#ffffff");
  line("Chopped", 326, 50, TEAM.green);
  line("cheese", 374, 50, TEAM.green);
};

const sign: Paint = (ctx, w, h) => {
  ctx.fillStyle = TEAM.ink;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = TEAM.green;
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.textBaseline = "middle";
  center(ctx, "Chopped Cheese", w * 0.5, h * 0.55, "112px " + DISPLAY, "#ffd348");
  center(ctx, TEAM.number, w * 0.115, h * 0.37, uiFont(46, 800), "#ffffff");
  center(ctx, "in Space", w * 0.885, h * 0.37, uiFont(46, 800), "#ffffff");
  center(ctx, "Deli & grocery", w * 0.115, h * 0.66, uiFont(32, 700), TEAM.green);
  center(ctx, "Open 24 hours", w * 0.885, h * 0.66, uiFont(32, 700), TEAM.green);
};

const street =
  (name: string, color: string): Paint =>
  (ctx, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.textBaseline = "middle";
    center(ctx, name, w / 2, h * 0.53, uiFont(34, 700), "#ffffff");
  };

const PAINT: Record<keyof typeof CELLS, Paint> = {
  sign,
  shelves,
  fridge,
  menu,
  wall,
  board,
  street: street("Cheddar St", "#2f6b46"),
  avenue: street("Crater Av", "#5a3aa8"),
  ice: (ctx, w, h) => {
    ctx.fillStyle = "#1c62c9";
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = "middle";
    center(ctx, "Ice", w / 2, h * 0.56, "112px " + DISPLAY, "#ffffff");
  },
  manager: (ctx, w, h) => {
    ctx.fillStyle = "#fff8e4";
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = "middle";
    center(ctx, "Shh. The manager", w / 2, h * 0.32, uiFont(25, 700), "#2a2032");
    center(ctx, "is asleep", w / 2, h * 0.7, uiFont(25, 700), "#2a2032");
  },
  number: (ctx, w, h) => {
    ctx.fillStyle = TEAM.purple;
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = "middle";
    center(ctx, TEAM.number, w / 2, h * 0.55, "84px " + DISPLAY, "#ffffff");
  },
  label: (ctx, w) => {
    ctx.fillStyle = TEAM.green;
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = "#fff8e4";
    ctx.beginPath();
    ctx.arc(w / 2, w / 2, w * 0.44, 0, 7);
    ctx.fill();
    sandwich(ctx, w / 2, w / 2, 0.36);
  },
  prices: (ctx, w, h) => {
    ctx.fillStyle = "#fff4d2";
    ctx.fillRect(0, 0, w, h);
    ctx.textBaseline = "middle";
    ["Oranges", "Apples", "Lemons", "Limes", "Peaches", "Plums"].forEach((name, i) => {
      const [x, y] = [((i % 3) + 0.5) * (w / 3), (Math.floor(i / 3) + 0.5) * (h / 2)];
      center(ctx, name, x, y + 1, uiFont(25, 800), i % 2 === 0 ? "#b3301f" : "#1f4a34");
    });
  },
  laptop: (ctx, w, h) => {
    const own = makeRandom(12);
    ctx.fillStyle = "#1b1230";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#2b1d4a";
    ctx.fillRect(0, 0, 34, h);
    const colors = [TEAM.purple, TEAM.green, "#ffd348", "#f2eee4", "#7fb6ff"];
    for (let y = 10, deep = 0; y < h - 8; y += 9) {
      deep = Math.max(0, Math.min(3, deep + Math.floor(own() * 3) - 1));
      for (let x = 44 + deep * 12; x < 60 + own() * 110; ) {
        const wide = 8 + own() * 24;
        ctx.fillStyle = colors[Math.floor(own() * 5)];
        ctx.fillRect(x, y, wide, 4);
        x += wide + 5;
      }
    }
  }
};

/** The sheet, and when it is painted: as soon as the fonts are there. */
export function paintSheet(): { texture: THREE.Texture; ready: Promise<void> } {
  const canvas = document.createElement("canvas");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const paint = () => {
    [canvas.width, canvas.height] = [SHEET.width, SHEET.height];
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#3a2c2a";
    ctx.fillRect(0, 0, SHEET.width, SHEET.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(PLAIN[0] - 8, PLAIN[1] - 8, PLAIN[2] + 16, PLAIN[3] + 16);
    for (const name of Object.keys(CELLS) as (keyof typeof CELLS)[]) {
      const [x, y, width, height] = CELLS[name];
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, width, height);
      ctx.clip();
      if (name === "board") {
        ctx.translate(x + width, y);
        ctx.rotate(Math.PI / 2);
        PAINT[name](ctx, height, width);
      } else {
        ctx.translate(x, y);
        PAINT[name](ctx, width, height);
      }
      ctx.restore();
    }
    texture.needsUpdate = true;
  };
  letGo(texture, canvas);
  const ready = fontsReady().then(paint, paint);
  return { texture, ready };
}

/** Once the graphics card has a picture, nobody needs the canvas it was drawn on. */
export function letGo(texture: THREE.Texture, canvas: HTMLCanvasElement) {
  texture.onUpdate = () => (canvas.width = canvas.height = 1);
}

export const fontsReady = () =>
  Promise.all([document.fonts.load("40px " + DISPLAY), document.fonts.load(uiFont(40, 700))]);
