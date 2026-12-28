// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The scoreboard over the 3D field: a low bar at the bottom center, red | clock | blue, that leaves the field in view.
 *
 *  - Matches and sim logs (the command has a liveScore): scores, period and clock. Click the clock for the breakdown.
 *  - Practice (HIVEs but no score): how many balls each raised CELL holds.
 *  - Both: how many more POLLEN tip each HIVE, status pills above the bar, and a callout with confetti when one tips.
 *
 * Drag it to move it; double-click to put it back. Styles: www/match-hud.css.
 */

import type { BoardSide, LiveScore } from "../../hub/liveScore";
import { TEAM } from "../team";
import type { Field3dRendererCommand } from "./Field3dRenderer";
import { HiveLoad, getHiveLoads } from "./hiveLoad";

type Alliance = "red" | "blue";
type Side = { big: number; note: string; ready: boolean; names: string[]; me: boolean };
type HudModel = {
  period: string;
  clock: string;
  urgent: boolean;
  winner: Alliance | "tie" | null;
  red: Side;
  blue: Side;
  pills: { text: string; tone: "plain" | "special" | Alliance }[];
  breakdown: { red: BoardSide; blue: BoardSide } | null;
  /** Which end of each HIVE is up (null without HIVEs). */
  raised: { red: number; blue: number } | null;
};

/** How long the "HIVE tipped" callout stays (ms), and its confetti pieces. */
const TIP_CALLOUT_MS = 2800;
const CONFETTI = 36;
const HIDDEN_KEY = "solversScoreboardHidden";
/** MatchBoard titles as they read on the bar. */
const PERIODS: Record<string, string> = {
  "Waiting for players": "Pre-match",
  "AUTO Complete": "Transition",
  "Match Complete": "Final"
};
const ROWS: [keyof BoardSide, string][] = [
  ["leavePark", "LEAVE + PARK"],
  ["hive", "HIVE"],
  ["flower", "FLOWER"],
  ["garden", "GARDEN"],
  ["foul", "FOUL"]
];
const NO_POINTS: BoardSide = { leavePark: 0, hive: 0, flower: 0, garden: 0, foul: 0, total: 0 };

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );
}

function tipNote(load: HiveLoad | undefined): string {
  if (load === undefined) return "";
  return load.toTip === 0 ? "Tipping" : load.toTip + " more to tip";
}

function formatClock(seconds: number): string {
  const whole = Math.ceil(Math.max(0, seconds) - 1e-9);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

/** Everything the bar shows for this frame, or null when there is nothing to show. */
export function getHudModel(command: Field3dRendererCommand): HudModel | null {
  const score: LiveScore | null = command.liveScore ?? null;
  const loads = getHiveLoads(command);
  const raised = loads === null ? null : { red: loads.red.raised, blue: loads.blue.raised };
  if (score === null) {
    if (loads === null) return null;
    const side = (load: HiveLoad): Side => ({
      big: load.pollen + load.nectar,
      note: tipNote(load),
      ready: load.toTip === 0,
      names: [],
      me: false
    });
    return {
      period: "Balls in CELL",
      clock: "Practice",
      urgent: false,
      winner: null,
      red: side(loads.red),
      blue: side(loads.blue),
      pills: [],
      breakdown: null,
      raised
    };
  }

  const board = score.board;
  // One robot in a sim log: its alliance carries the points
  const ours: BoardSide = {
    ...NO_POINTS,
    leavePark: (score.leave ? 3 : 0) + (score.park ? 5 : 0),
    hive: score.tipPoints,
    total: score.total
  };
  const points = {
    red: board !== undefined ? board.red : score.alliance === "red" ? ours : NO_POINTS,
    blue: board !== undefined ? board.blue : score.alliance === "blue" ? ours : NO_POINTS
  };
  const final = board !== undefined ? board.final : score.final;
  const seconds = board !== undefined ? board.clockSeconds : Math.min(30, 30 - score.elapsed);
  const title = board !== undefined ? board.title : score.final ? "AUTO Complete" : "AUTO";
  const period = PERIODS[title] ?? title.toUpperCase();
  const teleop = period === "TELEOP";

  const pills: HudModel["pills"] = [];
  const winner = !final
    ? null
    : points.red.total === points.blue.total
    ? "tie"
    : points.red.total > points.blue.total
    ? "red"
    : "blue";
  if (board !== undefined && winner !== null) {
    pills.push(
      winner === "tie"
        ? { text: "Tie", tone: "special" }
        : { text: (winner === "red" ? "Red" : "Blue") + " wins", tone: winner }
    );
  } else if (!final && !teleop && loads !== null) {
    // Balls in a CELL (the staged NECTAR included) only count once TELEOP starts
    const load = loads[score.alliance];
    if (load.nectar > 0) pills.push({ text: "Nectar locked", tone: "plain" });
    if (load.pollen + load.nectar > 0)
      pills.push({ text: "+" + (load.pollen + load.nectar) + " pending", tone: "plain" });
  } else if (teleop && seconds <= 30) {
    pills.push({ text: "Endgame", tone: "special" });
  }

  const side = (alliance: Alliance): Side => ({
    big: points[alliance].total,
    note: final ? "" : tipNote(loads?.[alliance]),
    ready: !final && loads?.[alliance].toTip === 0,
    names: board?.teams[alliance] ?? (score.alliance === alliance ? [TEAM.number] : []),
    me: score.alliance === alliance
  });
  return {
    period,
    clock: formatClock(seconds),
    urgent: !final && period !== "Pre-match" && seconds <= 10,
    winner,
    red: side("red"),
    blue: side("blue"),
    pills,
    breakdown: points,
    raised
  };
}

function sideHtml(alliance: Alliance, side: Side, winner: HudModel["winner"]): string {
  const state = (side.me ? " me" : "") + (winner === alliance ? " won" : "") + (side.ready ? " ready" : "");
  return (
    `<div class="side ${alliance}${state}">` +
    (side.me ? `<span class="you">You</span>` : "") +
    `<span class="big">${side.big}</span>` +
    `<span class="note">${escapeHtml(side.note || side.names.join(" + "))}</span></div>`
  );
}

function hudHtml(hud: HudModel, open: boolean): string {
  const { breakdown } = hud;
  const table =
    !open || breakdown === null
      ? ""
      : `<div class="detail"><div class="names"><span>${escapeHtml(hud.red.names.join(" + "))}</span>` +
        `<span>${escapeHtml(hud.blue.names.join(" + "))}</span></div>` +
        ROWS.map(
          ([key, label]) =>
            `<div class="line"><b>${breakdown.red[key]}</b><span>${label}</span><b>${breakdown.blue[key]}</b></div>`
        ).join("") +
        "</div>";
  return (
    `<div class="pills">${hud.pills
      .map((pill) => `<span class="pill ${pill.tone}">${escapeHtml(pill.text)}</span>`)
      .join("")}</div>` +
    table +
    `<div class="bar">${sideHtml("red", hud.red, hud.winner)}` +
    `<div class="mid${hud.urgent ? " urgent" : ""}"${
      breakdown === null ? "" : ' title="Click for the score breakdown"'
    }>` +
    `<span class="period">${escapeHtml(hud.period)}</span><span class="clock">${hud.clock}</span></div>` +
    `${sideHtml("blue", hud.blue, hud.winner)}</div>`
  );
}

/** Paper scraps that burst up from one alliance's end of the bar. */
function confettiHtml(alliance: Alliance): string {
  const colors = [alliance === "red" ? "#ff8379" : "#7fb0ff", TEAM.green, TEAM.purple, "#fff"];
  return Array.from({ length: CONFETTI }, (_, i) => {
    const x = (Math.random() - 0.5) * 420;
    const y = -120 - Math.random() * 260;
    return (
      `<i style="--x:${x.toFixed(0)};--y:${y.toFixed(0)};--r:${(Math.random() * 1440 - 720).toFixed(0)}deg;` +
      `background:${colors[i % colors.length]};animation-delay:${(Math.random() * 0.12).toFixed(2)}s"></i>`
    );
  }).join("");
}

export default class MatchHud {
  /** Only one scoreboard shows at a time (Multi Field panes, extra tabs): the first view to draw it keeps it. */
  private static owner: { hud: MatchHud; lastSeen: number } | null = null;
  private static hidden: boolean | null = null;

  private root: HTMLElement | null = null;
  private content = document.createElement("div");
  private toggle: HTMLButtonElement | null = null;
  private lastHtml = "";
  private open = false;
  private lastUpdate = 0;
  private lastRaised: HudModel["raised"] = null;
  private tippedAt = { red: -Infinity, blue: -Infinity };

  constructor(private container: HTMLElement) {}

  update(command: Field3dRendererCommand) {
    const model = getHudModel(command);
    const now = performance.now();
    const owner = MatchHud.owner;
    const taken = owner !== null && owner.hud !== this && now - owner.lastSeen < 750;
    if (model === null || taken) {
      if (this.root !== null) this.root.hidden = true;
      if (this.toggle !== null) this.toggle.hidden = true;
      return;
    }
    MatchHud.owner = { hud: this, lastSeen: now };
    const { root, toggle } = this.build();
    toggle.hidden = false;
    toggle.textContent = MatchHud.hidden ? "Show scoreboard" : "Hide scoreboard";
    toggle.classList.toggle("needs-show", MatchHud.hidden === true);
    root.hidden = MatchHud.hidden === true;
    this.watchTips(model, now);
    const html = hudHtml(model, this.open);
    if (html === this.lastHtml) return;
    this.lastHtml = html;
    this.content.innerHTML = html;
  }

  /** Calls out a HIVE that has just tipped. A jump on the timeline is not a tip, only a change between frames. */
  private watchTips(model: HudModel, now: number) {
    const last = this.lastRaised;
    const live = now - this.lastUpdate < 500;
    this.lastRaised = model.raised;
    this.lastUpdate = now;
    for (const alliance of ["red", "blue"] as const) {
      if (live && last !== null && model.raised !== null && last[alliance] !== model.raised[alliance]) {
        this.tippedAt[alliance] = now;
        const burst = document.createElement("div");
        burst.className = "burst " + alliance;
        burst.innerHTML = confettiHtml(alliance);
        this.root?.append(burst);
        setTimeout(() => burst.remove(), TIP_CALLOUT_MS);
      }
      if (now - this.tippedAt[alliance] < TIP_CALLOUT_MS) {
        model.pills.unshift({ text: (alliance === "red" ? "Red" : "Blue") + " HIVE tipped!", tone: alliance });
      }
    }
  }

  private build(): { root: HTMLElement; toggle: HTMLButtonElement } {
    if (MatchHud.hidden === null) {
      try {
        MatchHud.hidden = localStorage.getItem(HIDDEN_KEY) === "1";
      } catch {
        MatchHud.hidden = false;
      }
    }
    if (this.root !== null && this.toggle !== null) return { root: this.root, toggle: this.toggle };
    const root = document.createElement("div");
    root.className = "match-hud";
    this.content.className = "content";
    root.append(this.content);
    this.enablePointer(root);
    const toggle = document.createElement("button");
    toggle.className = "match-hud-toggle";
    toggle.addEventListener("click", () => {
      MatchHud.hidden = !MatchHud.hidden;
      try {
        localStorage.setItem(HIDDEN_KEY, MatchHud.hidden ? "1" : "0");
      } catch {}
      toggle.blur(); // Keep the driving keys off the button
    });
    this.container.append(root, toggle);
    this.root = root;
    this.toggle = toggle;
    return { root, toggle };
  }

  /** Drag to move (kept inside the view), click the clock for the breakdown, double-click to reset. */
  private enablePointer(root: HTMLElement) {
    let drag: { x: number; y: number; left: number; top: number; moved: boolean; onClock: boolean } | null = null;
    root.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const box = root.getBoundingClientRect();
      const view = this.container.getBoundingClientRect();
      drag = {
        x: event.clientX,
        y: event.clientY,
        left: box.left - view.left,
        top: box.top - view.top,
        moved: false,
        onClock: (event.target as HTMLElement).closest(".mid") !== null
      };
      root.setPointerCapture(event.pointerId);
      event.stopPropagation();
    });
    root.addEventListener("pointermove", (event) => {
      if (drag === null) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      root.classList.add("moved");
      root.style.left = Math.max(0, Math.min(this.container.clientWidth - root.offsetWidth, drag.left + dx)) + "px";
      root.style.top = Math.max(0, Math.min(this.container.clientHeight - root.offsetHeight, drag.top + dy)) + "px";
    });
    root.addEventListener("pointerup", () => {
      if (drag !== null && !drag.moved && drag.onClock) this.open = !this.open;
      drag = null;
    });
    root.addEventListener("pointercancel", () => (drag = null));
    root.addEventListener("dblclick", () => {
      root.classList.remove("moved");
      root.style.left = root.style.top = "";
    });
    // Keep the canvas from also orbiting or zooming under the bar
    for (const type of ["mousedown", "wheel", "contextmenu"]) {
      root.addEventListener(type, (event) => event.stopPropagation());
    }
  }
}
