// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What the Drive Sim does around the driving: sound, replay, the ghost of your best match, the match report, and the camera
 * buttons. DriveSim.ts tells it what the robot and the match are doing; it never touches either.
 */

import { AUTO_SECONDS, LiveScore, TELEOP_SECONDS, totalPoints } from "../shared/physics/FieldScore";
import type { Alliance } from "../shared/physics/GamePresets";
import BallCues from "../shared/physics/robotsim/BallCues";
import MatchCues from "../shared/physics/robotsim/MatchCues";
import { MatchStep, TRANSITION_SECONDS } from "../shared/physics/robotsim/MatchRunner";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import RunRecorder, { GhostTrack, GhostWriter, ghostPose } from "../shared/physics/robotsim/RunRecorder";
import RunStats, { MatchEnd, RunSummary } from "../shared/physics/robotsim/RunStats";
import ReplayBar, { ReplayMark } from "../shared/renderers/ReplayBar";
import { buildRunReport } from "../shared/renderers/RunReport";
import { BEHIND_ROBOT, BROADCAST, DRIVER, FROM_ABOVE } from "../shared/renderers/field3d/FollowCamera";
import type FieldView from "./FieldView";
import { bestGhost, pastRuns, rememberRun } from "./runHistory";
import Sounds from "./sounds";

const SOUND_KEY = "cheesescope.sound";
const GHOST_KEY = "cheesescope.showGhost";
const MATCH_SECONDS = AUTO_SECONDS + TRANSITION_SECONDS + TELEOP_SECONDS;
/** A replay that isn't of a whole run shows this much (s). */
const INSTANT_REPLAY = 20;
/** A run shorter than this has nothing to report (s). */
const SHORTEST_RUN = 5;

export type RunNow = {
  clock: number;
  me: Alliance;
  /** The match being played, if any. */
  match: { step: MatchStep; left: number | null };
  /** That match is only practice, from TELEOP on: no ghost, no best score, no report by itself. */
  practice: boolean;
  /** An OpMode was started and hasn't ended. */
  running: boolean;
  score: LiveScore | null;
  /** What your robot had when the match ended, once it has. */
  end: MatchEnd | null;
};

function remembered(key: string, usual: string): string {
  try {
    return window.localStorage.getItem(key) ?? usual;
  } catch {
    return usual;
  }
}

function remember(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage is off: back to usual next time
  }
}

export default class RunExtras {
  private sound = new Sounds();
  /** What muting took the volume from. */
  private volumeBefore = "60";
  private clockCues = new MatchCues();
  private ballCues = new BallCues();

  private recorder = new RunRecorder(MATCH_SECONDS + 30);
  private replay = new ReplayBar(() => this.closeReplay());
  /** This page's clock minus the robot's own. */
  private offset = 0;
  private stats: RunStats | null = null;
  private runStarted = 0;
  private running = false;
  private lastRun: { summary: RunSummary; from: number; to: number; me: Alliance; offset: number } | null = null;

  /** A full match: when its autonomous started, and whether its report is still to come. */
  private matchStarted: number | null = null;
  private reportDue = false;
  private writer: GhostWriter | null = null;
  private ghost: GhostTrack | null = null;
  /** The ghost driving in the last match played, and when that match started. */
  private raced: { ghost: GhostTrack; from: number } | null = null;
  private ghostFor: Alliance | null = null;
  private showGhost = remembered(GHOST_KEY, "on") === "on";
  private card: HTMLElement | null = null;
  /** The main menu is open: nothing is heard. */
  private quiet = false;

  constructor(
    private tools: HTMLElement,
    private stage: HTMLElement,
    private field: FieldView,
    private playAgain: () => void,
    private againText: () => string
  ) {
    stage.appendChild(this.replay.element);
    const volume = this.tool<HTMLInputElement>("volume");
    const sound = remembered(SOUND_KEY, "60");
    volume.value = String(Number(sound) || 0);
    const setVolume = () => {
      this.sound.setVolume(Number(volume.value) / 100);
      volume.parentElement!.classList.toggle("off", volume.value === "0");
    };
    setVolume();
    volume.addEventListener("input", () => {
      setVolume();
      remember(SOUND_KEY, volume.value);
    });
    // With the slider still in hand, the keys wouldn't drive
    volume.addEventListener("pointerup", () => this.field.focus());
    this.tool("mute").addEventListener("click", () => {
      const off = volume.value === "0";
      if (!off) this.volumeBefore = volume.value;
      volume.value = off ? this.volumeBefore : "0";
      setVolume();
      remember(SOUND_KEY, volume.value);
    });
    // Esc closes what lies over the field, wherever you clicked last. (That one doesn't open the main menu too)
    window.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (this.card === null && !this.replay.isOpen()) return;
      event.preventDefault();
      this.closeReport();
      this.closeReplay();
      this.field.focus();
    });
    // Browsers only allow sound after a click or a key
    for (const type of ["pointerdown", "keydown"]) window.addEventListener(type, () => this.sound.wake(), true);

    tools.querySelectorAll<HTMLElement>("[data-camera]").forEach((b) =>
      b.addEventListener("click", () => {
        this.field.setCamera(this.cameraIndex(b.dataset.camera!));
        this.field.focus();
      })
    );
    this.tool("replay").addEventListener("click", () =>
      this.replay.isOpen() ? this.closeReplay() : this.openReplay()
    );
    this.tool("report").addEventListener("click", () => this.showReport());
    this.tool("ghost").addEventListener("click", () => {
      this.showGhost = !this.showGhost;
      remember(GHOST_KEY, this.showGhost ? "on" : "off");
    });
  }

  /** The main menu was opened or closed. */
  setMenu(open: boolean) {
    this.quiet = open;
    this.closeReport();
    if (open) this.closeReplay();
  }

  useSounds(files: Record<string, Uint8Array>) {
    void this.sound.setRecordings(files);
  }

  private tool<T extends HTMLElement = HTMLButtonElement>(name: string): T {
    return this.tools.querySelector<T>('[data-tool="' + name + '"]')!;
  }

  private cameraIndex(name: string): number {
    return (
      { field: -1, driver: DRIVER[this.cuesFor], behind: BEHIND_ROBOT, above: FROM_ABOVE, tv: BROADCAST }[name] ?? -1
    );
  }

  private cuesFor: Alliance = "blue";

  // -------------------------------------------------------------------------------------------- What the robot does

  onView(v: RobotSimView, now: RunNow) {
    if (now.me !== this.cuesFor) {
      // Your drivers walk around to the other side with you
      if (this.field.getCamera() === DRIVER[this.cuesFor]) this.field.setCamera(DRIVER[now.me]);
      this.cuesFor = now.me;
    }
    const cues = [...this.clockCues.update(now.match.step, now.match.left), ...this.ballCues.update(v)];
    // A replay is watched in silence: what you hear isn't what you see
    if (!this.replay.isOpen() && !this.quiet) for (const cue of cues) this.sound.play(cue);

    this.offset = now.clock - v.t;
    this.recorder.add(now.clock, v);
    this.followRun(v, now);
  }

  private followRun(v: RobotSimView, now: RunNow) {
    const inMatch = ["auto", "transition", "teleop"].includes(now.match.step);
    // A match is one run from its autonomous to the end, though two OpModes play it
    const running = inMatch || (now.running && now.match.step !== "over");
    if (running && !this.running) {
      this.stats = new RunStats(now.me);
      this.runStarted = now.clock;
      this.closeReplay();
      this.closeReport();
    }
    if (inMatch && !now.practice && this.matchStarted === null) {
      this.matchStarted = now.clock;
      this.writer = new GhostWriter();
      this.loadGhost(now.me);
      this.raced = this.ghost === null ? null : { ghost: this.ghost, from: now.clock };
    }
    // Between AUTO and TELEOP nobody may drive
    const active = inMatch ? now.match.step === "auto" || now.match.step === "teleop" : running;
    if (running || this.reportDue) this.stats?.update(v, active);
    if (this.running && !running) this.endRun(now);
    this.running = running;

    if (this.matchStarted !== null) {
      if (inMatch) this.writer?.add(now.clock - this.matchStarted, v.pose);
      else {
        this.matchStarted = null;
        this.reportDue = now.match.step === "over";
      }
    }
    // The points are final once the last HIVE has stopped swinging
    if (this.reportDue && now.score?.period === "FINAL") {
      this.reportDue = false;
      this.endRun(now);
      this.finishMatch(now);
    }
    if (now.match.step === "init" || now.match.step === "countdown") this.reportDue = false;
  }

  private endRun(now: RunNow) {
    if (this.stats === null || this.stats.getSeconds() < SHORTEST_RUN) return;
    const { runStarted: from, offset } = this;
    this.lastRun = { summary: this.stats.summary(), from, to: now.clock, me: now.me, offset };
    this.matchPoints = null; // Those of a match before
  }

  private finishMatch(now: RunNow) {
    if (this.lastRun === null || now.score === null) return;
    const points = totalPoints(now.score[now.me].made);
    const { summary } = this.lastRun;
    const before = pastRuns()
      .filter((run) => run.me === now.me)
      .map((run) => run.points);
    const newBest = rememberRun(
      { at: Date.now(), me: now.me, points, tips: summary.tips, accuracy: summary.accuracy },
      this.writer?.finish(points, new Date().toLocaleDateString()) ?? { score: points, made: "", xyh: [] }
    );
    this.writer = null;
    this.ghostFor = null;
    this.matchPoints = { points, before, newBest, end: now.end };
    this.showReport();
  }

  private matchPoints: { points: number; before: number[]; newBest: boolean; end: MatchEnd | null } | null = null;

  private loadGhost(me: Alliance) {
    this.ghostFor = me;
    this.ghost = bestGhost(me);
  }

  // -------------------------------------------------------------------------------------------- Report and replay

  private showReport() {
    this.closeReport();
    if (this.lastRun === null) return;
    const { summary, me, from } = this.lastRun;
    const match = this.matchPoints;
    const close = () => {
      this.closeReport();
      this.field.focus();
    };
    this.card = buildRunReport(
      {
        me,
        points: match?.points ?? null,
        summary,
        before: match?.before ?? [],
        newBest: match?.newBest ?? false,
        end: match?.end ?? null
      },
      {
        again:
          match === null
            ? null
            : () => {
                close();
                this.playAgain();
              },
        againText: this.againText(),
        replay: this.recorder.end() > from ? () => this.openReplay() : null,
        close
      }
    );
    this.stage.appendChild(this.card);
    this.card.querySelector("button")?.focus();
  }

  closeReport() {
    this.card?.remove();
    this.card = null;
  }

  /** Plays the last run, or the last moments of the one going on. */
  private openReplay() {
    this.closeReport();
    if (this.recorder.isEmpty()) return;
    const run = this.running ? null : this.lastRun;
    const end = run === null ? this.recorder.end() : Math.min(this.recorder.end(), run.to + 1);
    const start = Math.max(this.recorder.start(), run === null ? end - INSTANT_REPLAY : run.from);
    const summary = run?.summary ?? this.stats?.summary();
    const offset = run?.offset ?? this.offset; // A new robot since then has a new clock
    const marks: ReplayMark[] = [];
    for (const shot of summary?.shots ?? []) {
      const made = shot.result === (run?.me ?? this.cuesFor) || shot.result === "flower";
      marks.push({ t: shot.t + offset, kind: made ? "made" : "missed", text: made ? "Scored" : "Missed" });
    }
    if (summary !== undefined)
      for (const t of summary.tipTimes) marks.push({ t: summary.start + t + offset, kind: "tip", text: "HIVE tipped" });
    this.replay.open(start, end, marks);
  }

  private closeReplay() {
    if (!this.replay.isOpen()) return;
    this.replay.close();
    this.field.focus();
  }

  // -------------------------------------------------------------------------------------------- Every frame

  /** What to draw: the robot now, or the moment the replay is at. */
  shown(live: RobotSimView | null): RobotSimView | null {
    if (live === null || !this.replay.isOpen()) return live;
    const moment = this.recorder.at(this.replay.time());
    return moment === null ? live : { ...live, ...moment };
  }

  /** Where your best match was at this point (null = no ghost to show). */
  ghostNow(clock: number): [number, number, number] | null {
    if (!this.showGhost || this.raced === null) return null;
    if (this.replay.isOpen()) return ghostPose(this.raced.ghost, this.replay.time() - this.raced.from);
    return this.matchStarted === null ? null : ghostPose(this.raced.ghost, clock - this.raced.from);
  }

  isReplaying(): boolean {
    return this.replay.isOpen();
  }

  /** Lights the buttons. A few times a second is enough. */
  refresh() {
    const camera = this.field.getCamera();
    this.tools
      .querySelectorAll<HTMLElement>("[data-camera]")
      .forEach((b) => b.classList.toggle("active", this.cameraIndex(b.dataset.camera!) === camera));
    if (this.ghostFor !== this.cuesFor) this.loadGhost(this.cuesFor);
    const replay = this.tool("replay");
    replay.disabled = this.recorder.end() - this.recorder.start() < 1;
    replay.classList.toggle("active", this.replay.isOpen());
    this.tool("report").disabled = this.lastRun === null;
    const ghost = this.tool("ghost");
    ghost.disabled = this.ghost === null;
    ghost.classList.toggle("active", this.showGhost && this.ghost !== null);
    ghost.title =
      this.ghost === null
        ? "Finish a full match first: then your best one drives along"
        : "Your best match (" + this.ghost.score + " points) drives along, see-through";
  }
}
