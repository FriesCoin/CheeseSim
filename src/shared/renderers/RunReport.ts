// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The card a Drive Sim match ends with: what to work on, the numbers behind it, where every shot was taken from, and how
 * the points compare with your last matches. Styles: www/run-report.css.
 */

import { Alliance, BIOBUZZ } from "../physics/GamePresets";
import type { ShotRecord } from "../physics/robotsim/RobotSim";
import { Finding, MatchEnd, RunSummary, findings } from "../physics/robotsim/RunStats";

export type ReportInput = {
  me: Alliance;
  /** Null: one OpMode was run, not a match. */
  points: number | null;
  summary: RunSummary;
  /** Points of the matches before this one, oldest first. */
  before: number[];
  newBest: boolean;
  /** What your robot had at the end of a full match. */
  end: MatchEnd | null;
};

const SVG = "http://www.w3.org/2000/svg";
/** Half the field (m), and a little room around it. */
const HALF = 1.8288;
const EDGE = 0.05;
const TRENDED = 9;
/** Nobody works on more than this at once. */
const MOST_FINDINGS = 4;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className !== "") element.className = className;
  if (text !== "") element.textContent = text;
  return element;
}

function svg(tag: string, attributes: Record<string, string | number>, text = ""): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  if (text !== "") element.textContent = text;
  return element;
}

const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");

/** One plain sentence per shot: also what the hover says. */
function shotText(shot: ShotRecord, me: Alliance, start: number): string {
  const how =
    shot.result === me
      ? "Scored"
      : shot.result === "flower"
      ? "Into a FLOWER"
      : shot.result === "floor" || shot.result === "out"
      ? "Missed"
      : shot.result === "air"
      ? "Still in the air"
      : "Into the other HIVE";
  return how + " at " + clock(Math.max(0, shot.t - start)) + ", " + shot.speed.toFixed(1) + " m/s";
}

/** The field from above, as the audience sees it: red wall left, blue wall right. */
function shotMap(run: RunSummary, me: Alliance): SVGElement {
  const size = HALF + EDGE;
  const map = svg("svg", { viewBox: [-size, -size, 2 * size, 2 * size].join(" "), role: "img", class: "shot-map" });
  map.setAttribute(
    "aria-label",
    "Shot map: " +
      run.made +
      " scored, " +
      run.missed +
      " missed" +
      (run.gifted > 0 ? ", " + run.gifted + " into the other HIVE" : "")
  );
  map.appendChild(svg("rect", { x: -HALF, y: -HALF, width: 2 * HALF, height: 2 * HALF, rx: 0.04, class: "floor" }));
  for (let i = -2; i <= 2; i++) {
    const at = (i * HALF) / 3;
    map.appendChild(svg("path", { d: `M${at} ${-HALF}V${HALF}M${-HALF} ${at}H${HALF}`, class: "seam" }));
  }
  map.appendChild(svg("path", { d: `M${-HALF} ${-HALF}V${HALF}`, class: "wall red" }));
  map.appendChild(svg("path", { d: `M${HALF} ${-HALF}V${HALF}`, class: "wall blue" }));
  // Sim frame: +y is away from the audience, which is up here
  for (const o of BIOBUZZ.obstacles)
    map.appendChild(
      svg("rect", { x: o.minX, y: -o.maxY, width: o.maxX - o.minX, height: o.maxY - o.minY, class: "solid" })
    );
  // Log frame -> this map: right = +y, down = +x
  const track = run.track
    .map((piece) => piece.map(([x, y], i) => (i === 0 ? "M" : "L") + y.toFixed(3) + " " + x.toFixed(3)).join(""))
    .join("");
  map.appendChild(svg("path", { d: track, class: "track" }));

  const spots = new Map<string, number>();
  for (const shot of run.shots) {
    // A volley from one spot fans out, so every ball can be seen
    const spot = shot.from.map((v) => v.toFixed(1)).join();
    const n = spots.get(spot) ?? 0;
    spots.set(spot, n + 1);
    const spread = n === 0 ? 0 : 0.045 * Math.sqrt(n);
    const x = shot.from[1] + spread * Math.cos(n * 2.4);
    const y = shot.from[0] + spread * Math.sin(n * 2.4);
    const good = shot.result === me || shot.result === "flower";
    const mark = svg("g", {
      transform: `translate(${x.toFixed(3)} ${y.toFixed(3)})`,
      class: "shot " + (good ? "made" : "missed")
    });
    if (good) mark.appendChild(svg("circle", { r: 0.036 }));
    else mark.appendChild(svg("path", { d: "M-.03 -.03L.03 .03M.03 -.03L-.03 .03" }));
    mark.appendChild(svg("circle", { r: 0.08, class: "hit-area" }));
    mark.appendChild(svg("title", {}, shotText(shot, me, run.start)));
    map.appendChild(mark);
  }
  return map;
}

/** Your points in the last matches; this one is the filled bar. */
function trend(before: number[], points: number): HTMLElement {
  const all = [...before.slice(-(TRENDED - 1)), points];
  const top = Math.max(1, ...all);
  const row = el("div", "trend");
  row.setAttribute("role", "img");
  row.setAttribute("aria-label", "Points in your last matches: " + all.join(", "));
  all.forEach((value, i) => {
    const column = el("div", i === all.length - 1 ? "column now" : "column");
    column.title = (i === all.length - 1 ? "This match: " : "Earlier match: ") + value + " points";
    const number = el("span", "", String(value));
    const bar = el("i");
    bar.style.height = Math.max(2, (value / top) * 44) + "px";
    column.append(number, bar);
    row.appendChild(column);
  });
  return row;
}

function numbers(run: RunSummary): [label: string, value: string, note: string][] {
  const landed = run.made + run.missed + run.gifted;
  const percent = (s: number) => (run.seconds > 0 ? Math.round((100 * s) / run.seconds) : 0) + "%";
  return [
    [
      "Shots in",
      run.accuracy === null ? "None" : run.made + " of " + landed,
      run.accuracy === null ? "" : Math.round(run.accuracy * 100) + "%"
    ],
    ["HIVE tips", String(run.tips), run.tipTimes.length > 0 ? "first at " + clock(run.tipTimes[0]) : ""],
    [
      "Time between volleys",
      run.cycle === null ? "None" : run.cycle.toFixed(1) + " s",
      run.volley === null ? "" : run.volley.toFixed(1) + " balls each"
    ],
    ["Driven", run.distance.toFixed(0) + " m", "top speed " + run.topSpeed.toFixed(1) + " m/s"],
    ["Standing still", percent(run.still), run.slipping > 0.5 ? "wheels slipped " + percent(run.slipping) : ""],
    ["Lowest battery", run.lowestVolts.toFixed(1) + " V", "peak " + run.peakAmps.toFixed(0) + " A"]
  ];
}

const toWorkOn = ({ summary, me, end }: ReportInput) => findings(summary, me, end).slice(0, MOST_FINDINGS);
/** "+12": about what it could bring. */
const worth = ({ points }: Finding) => (points === null || points < 1 ? "" : "+" + points);

/** The report as Markdown, to paste into a notebook or a chat. */
export function reportText(input: ReportInput): string {
  const { me, points, summary, newBest } = input;
  return [
    points === null
      ? "## Drive Sim run, " + me + " alliance"
      : "## Drive Sim match, " + me + " alliance: " + points + " points" + (newBest ? " (new best)" : ""),
    "",
    ...toWorkOn(input).map((f) => "- " + (worth(f) === "" ? "" : "About " + worth(f) + " points: ") + f.text),
    "",
    "| | | |",
    "|---|---|---|",
    ...numbers(summary).map((row) => "| " + row.join(" | ") + " |"),
    ...(summary.stalls.length > 0
      ? ["", "Stalled motors: " + summary.stalls.map(([name, s]) => name + " " + s.toFixed(1) + " s").join(", ")]
      : []),
    ""
  ].join("\n");
}

/** Builds the card. `actions` are its buttons; closing is the caller's to do. */
export function buildRunReport(
  input: ReportInput,
  actions: { replay: (() => void) | null; again: (() => void) | null; againText: string; close: () => void }
): HTMLElement {
  const { me, points, summary, before, newBest } = input;
  const card = el("section", "run-report");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Match report");

  const head = el("header");
  const title = el("div");
  title.append(
    el("h2", "", points === null ? "Run report" : points + (points === 1 ? " point" : " points")),
    el(
      "p",
      "",
      newBest ? "Your best match yet" : points === null ? clock(summary.seconds) + " of driving" : "Match report"
    )
  );
  if (newBest) title.classList.add("best");
  head.append(title);
  if (before.length > 0 && points !== null) head.append(trend(before, points));

  const body = el("div", "body");
  const left = el("div", "words");
  const list = el("ul");
  const todo = toWorkOn(input);
  for (const finding of todo) {
    const item = el("li");
    const gain = el("b", "", worth(finding));
    if (worth(finding) !== "") gain.title = "About how many points this could bring in a match";
    item.append(gain, el("span", "", finding.text));
    list.appendChild(item);
  }
  if (todo.length > 0) {
    left.append(el("h3", "", "Work on this next"), list);
    if (todo.some((finding) => worth(finding) !== ""))
      list.after(el("p", "hint", "+ is about how many points it could bring in a match."));
  }
  const table = el("dl");
  for (const [label, value, note] of numbers(summary)) {
    const row = el("div");
    const dd = el("dd", "", value);
    if (note !== "") dd.appendChild(el("small", "", note));
    row.append(el("dt", "", label), dd);
    table.appendChild(row);
  }

  const right = el("figure");
  right.appendChild(shotMap(summary, me));
  const key = el("figcaption");
  key.append(
    el("span", "made", summary.made + " scored"),
    el("span", "missed", summary.missed + summary.gifted + " missed"),
    el("span", "track", "your path")
  );
  right.appendChild(key);
  body.append(left, right, table);

  const foot = el("footer");
  const button = (text: string, className: string, action: () => void) => {
    const b = el("button", className, text);
    b.type = "button";
    b.addEventListener("click", action);
    foot.appendChild(b);
    return b;
  };
  if (actions.again !== null) button(actions.againText, "primary", actions.again);
  if (actions.replay !== null) button("Watch the replay", "", actions.replay);
  const copy = button("Copy report", "", async () => {
    try {
      await navigator.clipboard.writeText(reportText(input));
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Couldn't copy";
    }
    setTimeout(() => (copy.textContent = "Copy report"), 2000);
  });
  button("Close", "quiet", actions.close);
  card.append(head, body, foot);
  card.addEventListener("keydown", (event) => {
    if (event.key === "Escape") actions.close();
  });
  return card;
}
