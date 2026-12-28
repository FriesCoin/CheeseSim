// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A small event to play: 12 teams, five qualification matches each, ranking points, alliance selection, semifinals and a final.
 * You play your matches on the field, with the other teams' robots (Bots.ts). Everybody else's results are drawn at random, about
 * what those robots reach on the field. Rules: manual sections 10.5 (ranking points) and 13.6 to 13.8. Real playoffs are double
 * elimination; here one loss ends it, so an event fits in an evening.
 */

import { POINTS, POLLINATOR_TIPS, SWARM_POINTS } from "../FieldScore";
import type { Alliance } from "../GamePresets";
import type { BotPlayer, BotSkill } from "./Bots";

/** Your team in the lists. */
export const YOU = "You";
export type EventLevel = "easy" | "medium" | "hard";
export interface EventTeam {
  name: string;
  skill: BotSkill;
}
export interface SideResult {
  points: number;
  tips: number;
  leavePark: number;
}
export type MatchResult = Record<Alliance, SideResult>;
export interface EventMatch {
  red: string[];
  blue: string[];
  result: MatchResult | null;
}
export interface Ranked {
  name: string;
  played: number;
  /** Average ranking points, points and TIPs in a match. */
  score: number;
  points: number;
  tips: number;
}
/** quals = qualification, pick = you choose your partner, semi and final = playoffs, over = the event has ended. */
export type EventStage = "quals" | "pick" | "semi" | "final" | "over";
/** How it ended: not picked for the playoffs, out in the semifinal, second, or won. */
export type EventEnd = "unpicked" | "semifinalist" | "finalist" | "winner";
export interface EventState {
  level: EventLevel;
  teams: EventTeam[];
  stage: EventStage;
  /** Qualification, a round at a time: everybody plays once in each. */
  rounds: EventMatch[][];
  /** Playoff alliances by seed, lead first. */
  alliances: string[][];
  semis: EventMatch[];
  final: EventMatch | null;
  end: EventEnd | null;
}

export const QUAL_MATCHES = 5;
const ALLIANCES = 4;
const NAMES = [
  "Brie Mode",
  "Gouda Grief",
  "Feta Late",
  "Swiss Precision",
  "Cheddar Later",
  "Mozza Motors",
  "Parm Reduction",
  "Havarti Party",
  "Muenster Truck",
  "Ricotta Win",
  "Halloumi Crew"
];
/** How many of the 11 other teams play like a first event, a good team, a final. */
const FIELD: Record<EventLevel, Record<BotSkill, number>> = {
  easy: { easy: 7, medium: 3, hard: 1 },
  medium: { easy: 3, medium: 6, hard: 2 },
  hard: { easy: 1, medium: 4, hard: 6 }
};
/**
 * What a robot adds to its alliance: TIPs, points from balls, and how often each of its two PARKs (end of AUTO, end of the match)
 * works. From full matches of the bots in pairs (Bots.ts): two easy ones made 2 TIPs, two medium ones 4 to 5, two hard ones 8 to 9.
 */
const ADDS: Record<BotSkill, { tips: number; balls: number; parks: number }> = {
  easy: { tips: 1.1, balls: 4, parks: 0.65 },
  medium: { tips: 2.4, balls: 18, parks: 0.8 },
  hard: { tips: 4.2, balls: 17, parks: 0.85 }
};
const STRENGTH: Record<BotSkill, number> = { easy: 0, medium: 1, hard: 2 };

type Roll = () => number;

function shuffled<T>(list: T[], roll: Roll): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(roll() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

/** Ranking points of one alliance (Table 10-2): 3 for a win, 1 for a tie, 1 each for LEAVE + PARK points and for TIPs reached. */
export function rankingPoints(result: MatchResult, alliance: Alliance): number {
  const mine = result[alliance];
  const theirs = result[alliance === "red" ? "blue" : "red"];
  return (
    (mine.points > theirs.points ? 3 : mine.points === theirs.points ? 1 : 0) +
    (mine.leavePark >= SWARM_POINTS ? 1 : 0) +
    POLLINATOR_TIPS.filter((tips) => mine.tips >= tips).length
  );
}

/** Everybody plays once in a round. Of many random schedules, the one with the fewest repeated partners and opponents. */
function schedule(teams: string[], roll: Roll): EventMatch[][] {
  let best: EventMatch[][] = [];
  let least = Infinity;
  for (let attempt = 0; attempt < 600; attempt++) {
    const rounds: EventMatch[][] = [];
    const met = new Map<string, number>();
    let cost = 0;
    const meet = (a: string, b: string, weight: number) => {
      const key = [a, b].sort().join("|");
      const before = met.get(key) ?? 0;
      // Your own matches matter most: five different partners
      cost += before * weight * (a === YOU || b === YOU ? 12 : 1);
      met.set(key, before + weight);
    };
    for (let round = 0; round < QUAL_MATCHES; round++) {
      const order = shuffled(teams, roll);
      const matches: EventMatch[] = [];
      for (let i = 0; i + 3 < order.length; i += 4) {
        const [a, b, c, d] = order.slice(i, i + 4);
        meet(a, b, 3);
        meet(c, d, 3);
        for (const x of [a, b]) for (const y of [c, d]) meet(x, y, 1);
        matches.push({ red: [a, b], blue: [c, d], result: null });
      }
      rounds.push(matches);
    }
    if (cost < least) [least, best] = [cost, rounds];
  }
  // You play on both sides, two or three times each
  const sides = shuffled([true, true, false, false, roll() < 0.5], roll);
  return best.map((round, i) =>
    round.map((m) => (plays(m, YOU) && m.red.includes(YOU) !== sides[i] ? { ...m, red: m.blue, blue: m.red } : m))
  );
}

export default class TeamEvent {
  constructor(
    readonly state: EventState,
    private roll: Roll = Math.random
  ) {}

  static begin(level: EventLevel, roll: Roll = Math.random): TeamEvent {
    const { easy, medium, hard } = FIELD[level];
    const skills: BotSkill[] = [
      ...Array<BotSkill>(easy).fill("easy"),
      ...Array<BotSkill>(medium).fill("medium"),
      ...Array<BotSkill>(hard).fill("hard")
    ];
    const teams = shuffled(NAMES, roll).map((name, i) => ({ name, skill: skills[i] }));
    const names = [YOU, ...teams.map((t) => t.name)];
    return new TeamEvent(
      {
        level,
        teams,
        stage: "quals",
        rounds: schedule(names, roll),
        alliances: [],
        semis: [],
        final: null,
        end: null
      },
      roll
    );
  }

  /** The match you play next (null = none: you choose a partner, or the event is over). */
  next(): EventMatch | null {
    const { stage, rounds, semis, final } = this.state;
    if (stage === "quals") return rounds.flat().find((m) => m.result === null && plays(m, YOU)) ?? null;
    if (stage === "semi") return semis.find((m) => plays(m, YOU)) ?? null;
    return stage === "final" ? final : null;
  }

  /** Which side you are on in your next match. */
  side(): Alliance {
    return this.next()?.red.includes(YOU) ? "red" : "blue";
  }

  /** The other robots in your next match. */
  crew(): BotPlayer[] {
    const match = this.next();
    if (match === null) return [];
    return (["red", "blue"] as const).flatMap((alliance) =>
      match[alliance].filter((name) => name !== YOU).map((name) => ({ name, alliance, skill: this.skillOf(name) }))
    );
  }

  /** You count as a good team: only for matches you are in but don't play, and there are none. */
  private skillOf(name: string): BotSkill {
    return this.state.teams.find((t) => t.name === name)?.skill ?? "medium";
  }

  /** "Qualification 2 of 5", "Semifinal", "Final". */
  title(): string {
    const { stage, rounds } = this.state;
    if (stage === "semi") return "Semifinal";
    if (stage === "final") return "Final";
    const played = rounds.flat().filter((m) => m.result !== null && plays(m, YOU)).length;
    return stage === "quals" ? "Qualification " + (played + 1) + " of " + QUAL_MATCHES : "";
  }

  /** Your match was played to the end: everybody else's of that round are played too, and the event goes on. */
  record(result: MatchResult) {
    const { state } = this;
    const match = this.next();
    if (match === null) return;
    // Nobody goes out on a tie: it is played again (section 13.7)
    if (state.stage !== "quals" && result.red.points === result.blue.points) return;
    match.result = result;
    if (state.stage === "quals") {
      const round = state.rounds.find((r) => r.includes(match))!;
      for (const other of round) other.result ??= this.play(other);
      if (state.rounds.every((r) => r.every((m) => m.result !== null))) this.select();
    } else if (state.stage === "semi") {
      for (const other of state.semis) while (other.result === null) other.result = this.decided(other);
      const [first, second] = state.semis.map(winner);
      state.final = { red: first, blue: second, result: null };
      if (plays(state.final, YOU)) state.stage = "final";
      else {
        state.final.result = this.decided(state.final);
        this.finish("semifinalist");
      }
    } else this.finish(winner(match).includes(YOU) ? "winner" : "finalist");
  }

  /** Best first (Table 13-1). */
  ranking(): Ranked[] {
    const played = this.state.rounds.flat().filter((m) => m.result !== null);
    const names = [YOU, ...this.state.teams.map((t) => t.name)];
    const average = (values: number[]) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);
    return names
      .map((name) => {
        const mine = played.filter((m) => plays(m, name));
        const side = (m: EventMatch): Alliance => (m.red.includes(name) ? "red" : "blue");
        return {
          name,
          played: mine.length,
          score: average(mine.map((m) => rankingPoints(m.result!, side(m)))),
          points: average(mine.map((m) => m.result![side(m)].points)),
          tips: average(mine.map((m) => m.result![side(m)].tips))
        };
      })
      .sort((a, b) => b.score - a.score || b.points - a.points || b.tips - a.tips);
  }

  rank(name = YOU): number {
    return this.ranking().findIndex((r) => r.name === name) + 1;
  }

  /** Who you may invite, best first. */
  free(): Ranked[] {
    const taken = this.state.alliances.flat();
    return this.ranking().filter((r) => !taken.includes(r.name));
  }

  /** You invite a partner; they always say yes. */
  invite(name: string) {
    const { state } = this;
    const mine = state.alliances.find((a) => a[0] === YOU);
    if (state.stage !== "pick" || mine === undefined || !this.free().some((r) => r.name === name)) return;
    mine.push(name);
    this.select();
  }

  private finish(end: EventEnd) {
    this.state.stage = "over";
    this.state.end = end;
  }

  /** The best teams left lead an alliance and each invites one more, seed by seed. Stops where it is your turn. */
  private select() {
    const { state } = this;
    while (state.alliances.length < ALLIANCES || state.alliances[ALLIANCES - 1].length < 2) {
      const last = state.alliances.at(-1);
      if (last === undefined || last.length === 2) {
        state.alliances.push([this.free()[0].name]);
        continue;
      }
      if (last[0] === YOU) {
        state.stage = "pick";
        return;
      }
      // Scouts look at how a team plays, not only at its rank
      const value = (r: Ranked) => {
        const team = state.teams.find((t) => t.name === r.name);
        return r.score * 6 + r.points * 0.35 + (team === undefined ? 0 : STRENGTH[team.skill] * 6) + this.roll() * 6;
      };
      const best = this.free()
        .map((r) => ({ name: r.name, value: value(r) }))
        .sort((a, b) => b.value - a.value)[0];
      last.push(best.name);
    }
    const [first, second, third, fourth] = state.alliances;
    // The higher seed is red
    state.semis = [
      { red: first, blue: fourth, result: null },
      { red: second, blue: third, result: null }
    ];
    if (state.alliances.some((a) => a.includes(YOU))) state.stage = "semi";
    else {
      for (const match of state.semis) match.result = this.decided(match);
      state.final = { red: winner(state.semis[0]), blue: winner(state.semis[1]), result: null };
      state.final.result = this.decided(state.final);
      this.finish("unpicked");
    }
  }

  /** A match nobody watches. */
  private play(match: EventMatch): MatchResult {
    const side = (names: string[]): SideResult => {
      let tips = 0;
      let balls = 0;
      let leavePark = 0;
      for (const name of names) {
        const adds = ADDS[this.skillOf(name)];
        tips += adds.tips + (this.roll() + this.roll() - 1) * 1.3;
        balls += adds.balls * (0.5 + this.roll());
        leavePark += POINTS.leave;
        for (let k = 0; k < 2; k++) if (this.roll() < adds.parks) leavePark += POINTS.park;
      }
      const whole = Math.max(0, Math.round(tips));
      return { tips: whole, leavePark, points: whole * POINTS.tip + leavePark + Math.round(balls) };
    };
    return { red: side(match.red), blue: side(match.blue) };
  }

  /** The same, until somebody wins. */
  private decided(match: EventMatch): MatchResult {
    for (;;) {
      const result = this.play(match);
      if (result.red.points !== result.blue.points) return result;
    }
  }
}

const plays = (match: EventMatch, name: string) => match.red.includes(name) || match.blue.includes(name);

export function winner(match: EventMatch): string[] {
  return match.result !== null && match.result.blue.points > match.result.red.points ? match.blue : match.red;
}

/** An event saved earlier, if it is whole. */
export function savedEvent(saved: unknown): TeamEvent | null {
  const state = saved as EventState | null;
  const whole =
    typeof state === "object" &&
    state !== null &&
    Array.isArray(state.teams) &&
    state.teams.length === NAMES.length &&
    Array.isArray(state.rounds) &&
    state.rounds.length === QUAL_MATCHES &&
    Array.isArray(state.alliances) &&
    Array.isArray(state.semis) &&
    ["quals", "pick", "semi", "final", "over"].includes(state.stage);
  return whole ? new TeamEvent(state) : null;
}
