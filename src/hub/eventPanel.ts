// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** "Event" in the Driver Station: your next match, how the last one went, the ranking, and who to invite for the playoffs. */

import { LiveScore, ScoreSide, totalPoints } from "../shared/physics/FieldScore";
import type { Alliance } from "../shared/physics/GamePresets";
import type { BotPlayer } from "../shared/physics/robotsim/Bots";
import TeamEvent, {
  EventEnd,
  EventLevel,
  EventMatch,
  SideResult,
  YOU,
  rankingPoints,
  savedEvent,
  winner
} from "../shared/physics/robotsim/TeamEvent";

const SAVED_KEY = "cheesescope.event";
const LEVELS: [EventLevel, string][] = [
  ["easy", "First event"],
  ["medium", "Strong event"],
  ["hard", "Championship"]
];
const ENDS: Record<EventEnd, [string, string]> = {
  winner: ["You won the event!", "Out of 12 teams. Try the next bigger one."],
  finalist: ["Second place", "You lost the final. So close!"],
  semifinalist: ["Out in the semifinal", "You were one of the best eight."],
  unpicked: ["Not picked", "Nobody invited you for the playoffs. Ranking points and TIPs get you noticed."]
};
/** How many teams to choose a partner from. */
const OFFERED = 5;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export default class EventPanel {
  private event: TeamEvent | null = null;
  private level: EventLevel = "easy";
  /** How your last match went, until you go on to the next one. */
  private last: { won: boolean | null; words: string } | null = null;
  private tableOpen = false;
  private drawn = "";

  /** @param prepare Another match is next (or none): put the robots and your start spot where they belong. */
  constructor(
    private root: HTMLElement,
    private prepare: () => void
  ) {
    try {
      this.event = savedEvent(JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? "null"));
    } catch {
      this.event = null;
    }
    if (this.event !== null) this.level = this.event.state.level;
  }

  /** Your next match can be played now. */
  isReady(): boolean {
    return this.last === null && this.event !== null && this.event.next() !== null;
  }

  /** The last match's result is showing, and there is something after it. */
  hasNext(): boolean {
    return this.last !== null;
  }

  side(): Alliance | null {
    return this.event === null || this.event.next() === null ? null : this.event.side();
  }

  crew(): BotPlayer[] {
    return this.isReady() ? this.event!.crew() : [];
  }

  /** Your match was played to its end. */
  record(score: LiveScore) {
    if (this.event === null || !this.isReady()) return;
    const of = (side: ScoreSide): SideResult => ({
      points: totalPoints(side.made),
      tips: side.tips,
      leavePark: side.made.leavePark
    });
    const result = { red: of(score.red), blue: of(score.blue) };
    const quals = this.event.state.stage === "quals";
    const mine = result[score.me].points;
    const theirs = result[score.me === "red" ? "blue" : "red"].points;
    this.event.record(result);
    this.last = {
      won: mine === theirs ? null : mine > theirs,
      words:
        (mine === theirs ? "A tie at " + mine : (mine > theirs ? "Won " : "Lost ") + mine + " to " + theirs) +
        (quals
          ? ". " + this.rankingWords(rankingPoints(result, score.me))
          : mine === theirs
          ? ". It is played again."
          : ".")
    };
    this.save();
  }

  /** On to the next match (or to alliance selection, or the end). */
  goOn() {
    if (this.last === null) return;
    this.last = null;
    this.prepare();
  }

  private rankingWords(points: number): string {
    return points + (points === 1 ? " ranking point." : " ranking points.");
  }

  private save() {
    try {
      if (this.event === null) window.localStorage.removeItem(SAVED_KEY);
      else window.localStorage.setItem(SAVED_KEY, JSON.stringify(this.event.state));
    } catch {
      // No room or no storage: the event lasts until the app closes
    }
  }

  private begin() {
    this.event = TeamEvent.begin(this.level);
    this.last = null;
    this.save();
    this.prepare();
  }

  private leave() {
    this.event = null;
    this.last = null;
    this.save();
    this.prepare();
  }

  // -------------------------------------------------------------------------------------------- What it shows

  /** @param busy A match is on: nothing here can be pressed. */
  refresh(busy: boolean) {
    const key = JSON.stringify([busy, this.level, this.last, this.event?.state]);
    if (key === this.drawn) return;
    this.drawn = key;
    const parts = this.event === null ? this.invitation(busy) : this.progress(this.event, busy);
    this.root.replaceChildren(...parts);
  }

  private button(text: string, className: string, busy: boolean, action: () => void): HTMLButtonElement {
    const button = make("button", className, text);
    button.type = "button";
    button.disabled = busy;
    button.addEventListener("click", action);
    return button;
  }

  private row(...buttons: HTMLElement[]): HTMLElement {
    const row = make("div", "buttons");
    row.append(...buttons);
    return row;
  }

  private invitation(busy: boolean): HTMLElement[] {
    const levels = make("div", "segmented");
    levels.role = "group";
    levels.ariaLabel = "How good the other teams are";
    for (const [level, text] of LEVELS)
      levels.append(
        this.button(text, level === this.level ? "active" : "", busy, () => {
          this.level = level;
          this.refresh(busy);
        })
      );
    return [
      make(
        "div",
        "note",
        "Twelve teams. You play five qualification matches with different partners, then the best teams pick alliances for the playoffs."
      ),
      levels,
      this.row(this.button("Start the event", "primary", busy, () => this.begin()))
    ];
  }

  private progress(event: TeamEvent, busy: boolean): HTMLElement[] {
    const { stage, end, alliances } = event.state;
    const card = make("div", "event-card");
    const parts: HTMLElement[] = [card];
    const rank = event.state.rounds.some((r) => r.some((m) => m.result !== null))
      ? "You rank " + event.rank() + " of 12"
      : "Nobody has played yet";
    if (this.last !== null) {
      const { won, words } = this.last;
      card.append(
        make("div", "event-title", won === null ? "A tie" : won ? "You won!" : "You lost"),
        make("div", "", words),
        make("div", "dim", rank)
      );
      card.classList.toggle("won", won === true);
      parts.push(this.row(this.button("Go on", "primary", busy, () => this.goOn())));
    } else if (stage === "over") {
      const [title, words] = ENDS[end ?? "unpicked"];
      card.append(make("div", "event-title", title), make("div", "", words), make("div", "dim", rank));
      card.classList.toggle("won", end === "winner");
      parts.push(this.row(this.button("New event", "primary", busy, () => this.leave())));
    } else if (stage === "pick") {
      const seed = alliances.findIndex((a) => a[0] === YOU) + 1;
      card.append(
        make("div", "event-title", "You lead alliance " + seed),
        make("div", "", "Who do you invite for the playoffs?")
      );
      const list = make("div", "event-picks");
      for (const { name, score, points, tips } of event.free().slice(0, OFFERED)) {
        const pick = this.button("", "", busy, () => {
          event.invite(name);
          this.save();
          this.prepare();
        });
        pick.append(
          make("b", "", name),
          make("span", "", `${score.toFixed(1)} RP, ${points.toFixed(0)} points, ${tips.toFixed(1)} TIPs a match`)
        );
        list.append(pick);
      }
      parts.push(list);
    } else {
      const match = event.next()!;
      const mine = alliances.find((a) => a.includes(YOU));
      const invited = mine !== undefined && mine[0] !== YOU && stage === "semi" ? mine[0] + " picked you" : null;
      card.append(make("div", "event-title", event.title()), this.sides(match), make("div", "dim", invited ?? rank));
    }
    parts.push(this.tables(event, busy));
    return parts;
  }

  /** "You + Brie Mode" in red against the other two in blue. */
  private sides(match: EventMatch): HTMLElement {
    const line = make("div", "event-sides");
    for (const alliance of ["red", "blue"] as const) {
      const names = [...match[alliance]].sort((a, b) => Number(b === YOU) - Number(a === YOU));
      line.append(make("span", alliance, names.join(" + ")));
      if (match.result !== null) line.append(make("b", "", String(match.result[alliance].points)));
    }
    return line;
  }

  private tables(event: TeamEvent, busy: boolean): HTMLElement {
    const { semis, final } = event.state;
    const box = make("details", "event-tables");
    box.open = this.tableOpen;
    box.addEventListener("toggle", () => (this.tableOpen = box.open));
    box.append(make("summary", "", "Ranking and results"));

    // What hasn't been played stays a surprise, except who meets whom in the playoffs
    if (semis.length > 0) {
      const seen = this.last === null;
      for (const [title, matches] of [
        ["Semifinals", semis],
        ["Final", final === null || !seen ? [] : [final]]
      ] as const) {
        if (matches.length === 0) continue;
        box.append(make("div", "dim", title), ...matches.map((m) => this.sides(m)));
      }
      if (seen && final?.result) box.append(make("div", "", "Winners: " + winner(final).join(" + ")));
    }

    const table = make("table", "runs");
    const line = (tag: "td" | "th", ...cells: string[]) => {
      const row = make("tr");
      row.append(...cells.map((text) => make(tag, "", text)));
      table.append(row);
      return row;
    };
    line("th", "", "Team", "RP", "Points", "TIPs");
    event.ranking().forEach((r, i) => {
      const row = line("td", String(i + 1), r.name, r.score.toFixed(2), r.points.toFixed(0), r.tips.toFixed(1));
      if (r.name === YOU) row.className = "you";
    });
    box.append(table);
    const played = event.state.rounds.filter((round) => round.every((m) => m.result !== null)).at(-1);
    if (played !== undefined && semis.length === 0)
      box.append(make("div", "dim", "The last round"), ...played.map((m) => this.sides(m)));
    box.append(this.row(this.button("Leave this event", "quiet", busy, () => this.leave())));
    return box;
  }
}
