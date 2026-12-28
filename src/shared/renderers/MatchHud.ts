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
 *  - Click the clock for the breakdown. A HIVE that tips gets a callout with confetti.
 *
 * What the points are is worked out elsewhere (LiveScore in FieldScore.ts); this only draws them.
 * Drag it to move it; double-click to put it back. Styles: www/match-hud.css.
 */

import { LiveScore, Points, ScoreSide, totalPoints } from "../physics/FieldScore";
import type { Alliance } from "../physics/GamePresets";
import { TEAM } from "../team";

type Pill = { text: string; tone: "plain" | "lit" | "special" | Alliance; title?: string };

const ALLIANCES = ["red", "blue"] as const;
/** How long the "HIVE tipped" callout stays (ms), and its confetti pieces. */
const TIP_CALLOUT_MS = 2800;
const CONFETTI = 36;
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

function formatClock({ clock, period }: LiveScore): string {
  // A countdown shows 0:30 until that second is used up; practice counts up
  const seconds = period === "PRACTICE" ? Math.floor(clock) : Math.ceil(clock - 1e-9);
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
      title: "What your alliance would add if it ended now: balls in your CELL and GARDEN, LEAVE and PARK."
    });
  }
  if (score.period === "TELEOP" && score.clock <= ENDGAME_PILL_SECONDS)
    pills.push({ text: "Endgame", tone: "special" });
  return pills;
}

function noteOf(score: LiveScore, side: ScoreSide): string {
  if (score.period === "FINAL") return side.tips === 1 ? "1 TIP" : side.tips + " TIPS";
  if (side.toTip === null) return "";
  return side.toTip === 0 ? "TIPPING" : side.toTip + " MORE TO TIP";
}

function sideHtml(score: LiveScore, alliance: Alliance): string {
  const side = score[alliance];
  const points = totalPoints(side.made);
  const state =
    (score.me === alliance ? " me" : "") +
    (winnerOf(score) === alliance ? " won" : "") +
    (side.toTip === 0 && score.period !== "FINAL" ? " ready" : "");
  return (
    `<div class="side ${alliance}${state}">` +
    (score.me === alliance ? `<span class="you">YOU</span>` : "") +
    `<span class="big${points > 99 ? " long" : ""}">${points}</span>` +
    `<span class="note">${noteOf(score, side)}</span></div>`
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

/** Paper scraps that burst up from one alliance's end of the bar. */
function confettiHtml(alliance: Alliance): string {
  const colors = [alliance === "red" ? "#ff8379" : "#7fb0ff", TEAM.green, TEAM.purple, "#fff"];
  return Array.from({ length: CONFETTI }, (_, i) => {
    const x = (Math.random() - 0.5) * 310;
    const y = -90 - Math.random() * 190;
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
  /** The score drawn last, and when: how a new TIP shows up. */
  private last: { score: LiveScore; at: number } | null = null;
  private tippedAt = { red: -Infinity, blue: -Infinity };

  constructor(private container: HTMLElement) {}

  update(score: LiveScore | null) {
    const now = performance.now();
    const owner = MatchHud.owner;
    const taken = owner !== null && owner.hud !== this && now - owner.lastSeen < 750;
    if (score === null || taken) {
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
    const html = hudHtml(score, [...this.tipCallouts(score, now), ...getPills(score)], this.open);
    if (html === this.lastHtml) return;
    this.lastHtml = html;
    this.content.innerHTML = html;
  }

  /** Calls out a TIP as its points come in. A jump on the timeline is not a TIP, only a change between two frames. */
  private tipCallouts(score: LiveScore, now: number): Pill[] {
    const last = this.last;
    this.last = { score, at: now };
    const live = last !== null && now - last.at < 500 && Math.abs(score.clock - last.score.clock) < 1;
    return ALLIANCES.flatMap((alliance) => {
      if (live && score[alliance].tips > last.score[alliance].tips) {
        this.tippedAt[alliance] = now;
        const burst = document.createElement("div");
        burst.className = "burst " + alliance;
        burst.innerHTML = confettiHtml(alliance);
        this.root?.append(burst);
        setTimeout(() => burst.remove(), TIP_CALLOUT_MS);
      }
      const showing = now - this.tippedAt[alliance] < TIP_CALLOUT_MS;
      return showing ? [{ text: alliance + " HIVE tipped!", tone: alliance }] : [];
    });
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
