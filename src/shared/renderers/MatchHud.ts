// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The scoreboard over the 3D field: a low bar at the bottom center, red | period and clock | blue.
 *
 *  - The big numbers are the points made. Under them, how many more POLLEN tip that alliance's HIVE.
 *  - The pills above it are about your alliance: the NECTAR your drive team may bring in, and the points still pending.
 *  - Click the clock for the breakdown.
 *
 * What the points are is worked out elsewhere (LiveScore in FieldScore.ts); this only draws them.
 * Drag it to move it; double-click to put it back. Styles: www/match-hud.css.
 */

import { LiveScore, Points, ScoreSide, totalPoints } from "../physics/FieldScore";
import type { Alliance } from "../physics/GamePresets";

type Pill = { text: string; tone: "plain" | "lit" | "special" | Alliance; title?: string };

const HIDDEN_KEY = "solversScoreboardHidden";
/** NECTAR each drive team starts with, and how much is left on the clock when it may bring in all of it (G426). */
const NECTAR = 5;
const NECTAR_OPEN_SECONDS = 60;
const ENDGAME_PILL_SECONDS = 30;
const URGENT_SECONDS = 10;
const ROWS: [keyof Points, string][] = [
  ["leavePark", "LEAVE + PARK"],
  ["hive", "HIVE"],
  ["flower", "FLOWER"],
  ["garden", "GARDEN"],
  ["foul", "FOUL"]
];

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );
}

function formatClock({ clock }: LiveScore): string {
  // A countdown shows 0:30 until that second is used up
  const seconds = Math.ceil(clock - 1e-9);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function timed(score: LiveScore): boolean {
  return score.period === "AUTONOMOUS" || score.period === "TELEOP";
}

function winnerOf(score: LiveScore): Alliance | "tie" | null {
  // Alone on the field nobody wins
  if (score.period !== "FINAL" || score.red.names.length === 0 || score.blue.names.length === 0) return null;
  const lead = totalPoints(score.red.made) - totalPoints(score.blue.made);
  return lead === 0 ? "tie" : lead > 0 ? "red" : "blue";
}

export function getPills(score: LiveScore): Pill[] {
  const winner = winnerOf(score);
  if (winner !== null) {
    return [winner === "tie" ? { text: "Tie", tone: "special" } : { text: winner + " wins", tone: winner }];
  }
  if (score.period === "FINAL" || score.period === "PRE-MATCH") return [];
  const mine = score[score.me];
  const pills: Pill[] = [];
  const allNectar = score.period === "TELEOP" && score.clock <= NECTAR_OPEN_SECONDS;
  const title = "Each HIVE TIP lets your drive team bring in 1 NECTAR. In the last minute they may bring in all of it.";
  if (allNectar) pills.push({ text: "Nectar unlocked", tone: "lit", title });
  else if (mine.tips > 0) pills.push({ text: Math.min(mine.tips, NECTAR) + " nectar unlocked", tone: "lit", title });
  else pills.push({ text: "Nectar locked", tone: "plain", title });
  const pending = totalPoints(mine.pending);
  if (pending > 0) {
    pills.push({
      text: "+" + pending + " pending",
      tone: "plain",
      title: "What your alliance would add if it ended now: balls in your CELL, GARDEN and FLOWERs, LEAVE and PARK."
    });
  }
  if (score.period === "TELEOP" && score.clock <= ENDGAME_PILL_SECONDS)
    pills.push({ text: "Endgame", tone: "special" });
  return pills;
}

function noteOf(score: LiveScore, side: ScoreSide): string {
  if (score.period === "FINAL") return side.tips === 1 ? "1 TIP" : side.tips + " TIPS";
  return side.toTip === 0 ? "TIPPING" : side.toTip + " MORE TO TIP";
}

function sideHtml(score: LiveScore, alliance: Alliance): string {
  const side = score[alliance];
  const points = totalPoints(side.made);
  const state = (score.me === alliance ? " me" : "") + (winnerOf(score) === alliance ? " won" : "");
  return (
    `<div class="side ${alliance}${state}">` +
    (score.me === alliance ? `<span class="you">YOU</span>` : "") +
    `<span class="big${points > 99 ? " long" : ""}">${points}</span>` +
    `<span class="to-tip">${noteOf(score, side)}</span></div>`
  );
}

function detailHtml({ red, blue }: LiveScore): string {
  const names = (side: ScoreSide) => `<span>${escapeHtml(side.names.join(" + "))}</span>`;
  const pending = (side: ScoreSide, row: keyof Points) => (side.pending[row] > 0 ? `<i>+${side.pending[row]}</i>` : "");
  return (
    `<div class="detail"><div class="names">${names(red)}${names(blue)}</div>` +
    ROWS.map(
      ([row, label]) =>
        `<div class="line"><b>${red.made[row]}${pending(red, row)}</b><span>${label}</span>` +
        `<b>${pending(blue, row)}${blue.made[row]}</b></div>`
    ).join("") +
    "</div>"
  );
}

function hudHtml(score: LiveScore, pills: Pill[], open: boolean): string {
  const urgent = timed(score) && score.clock > 0 && score.clock <= URGENT_SECONDS;
  return (
    `<div class="pills">${pills
      .map(
        ({ text, tone, title }) =>
          `<span class="pill ${tone}"${title === undefined ? "" : ` title="${escapeHtml(title)}"`}>` +
          `${escapeHtml(text)}</span>`
      )
      .join("")}</div>` +
    (open ? detailHtml(score) : "") +
    `<div class="bar">${sideHtml(score, "red")}` +
    `<div class="mid${urgent ? " urgent" : ""}" title="Click for the score breakdown">` +
    `<span class="period">${score.period}</span><span class="clock">${formatClock(score)}</span></div>` +
    `${sideHtml(score, "blue")}</div>`
  );
}

export default class MatchHud {
  private root = document.createElement("div");
  private content = document.createElement("div");
  private toggle = document.createElement("button");
  private hidden = false;
  private lastState = "";
  private lastHtml = "";
  private open = false;

  constructor(private container: HTMLElement) {
    try {
      this.hidden = localStorage.getItem(HIDDEN_KEY) === "1";
    } catch {}
    this.root.className = "match-hud";
    this.root.hidden = true;
    this.content.className = "content";
    this.root.append(this.content);
    this.enablePointer(this.root);
    this.toggle.className = "match-hud-toggle";
    this.toggle.hidden = true;
    this.toggle.addEventListener("click", () => {
      this.hidden = !this.hidden;
      try {
        localStorage.setItem(HIDDEN_KEY, this.hidden ? "1" : "0");
      } catch {}
      this.toggle.blur(); // Keep the driving keys off the button
    });
    container.append(this.root, this.toggle);
  }

  update(score: LiveScore | null) {
    // Every write makes the browser lay out and paint again, even of what is there already: only when something changed
    const state = [score === null, this.hidden].join();
    if (state !== this.lastState) {
      this.lastState = state;
      this.toggle.hidden = score === null;
      this.root.hidden = score === null || this.hidden;
      this.toggle.textContent = this.hidden ? "Show scoreboard" : "Hide scoreboard";
      this.toggle.classList.toggle("needs-show", this.hidden);
    }
    if (score === null || this.hidden) return;
    const html = hudHtml(score, getPills(score), this.open);
    if (html === this.lastHtml) return;
    this.lastHtml = html;
    this.content.innerHTML = html;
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
