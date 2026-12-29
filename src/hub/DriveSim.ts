// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Your robot, driven by your own compiled code. The robot project is built and its OpModes run unchanged in a Java process
 * (src/main/robotSim) whose Control Hub is emulated; its motors, servos and sensors are those set up on the Hardware page, in
 * physics (src/shared/physics/robotsim). Nothing about the robot's behavior is in here: a button does only what the code maps
 * it to. The Driver Station runs one OpMode at a time, or a full match: an autonomous and a TeleOp on the match clock.
 */

import type { Config3dRobot } from "../shared/CheeseSimAssets";
import type { HostRequest, ToMain } from "../shared/WindowMessages";
import { CodeLine, buildLine, fileName, missingDevice, shortBuild, shortError } from "../shared/codeErrors";
import { LiveScore, TELEOP_SECONDS, countBalls, inLoadingZone, touchingWall } from "../shared/physics/FieldScore";
import { Alliance, BIOBUZZ } from "../shared/physics/GamePresets";
import { TEAM_CAD, TEAM_PARTS } from "../shared/physics/RobotModelParts";
import { BOT_HALF, BotCount, BotPhase, BotPlan, BotSkill, NO_BOTS } from "../shared/physics/robotsim/Bots";
import HumanPlayer from "../shared/physics/robotsim/HumanPlayer";
import MatchRunner, { MatchFrom } from "../shared/physics/robotsim/MatchRunner";
import Referee from "../shared/physics/robotsim/Referee";
import RepeatTest from "../shared/physics/robotsim/RepeatTest";
import {
  Mechanism,
  RobotSetup,
  emptySetup,
  mergeSetup,
  readRobotConfig,
  writeRobotConfig
} from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import RunScore from "../shared/physics/robotsim/RunScore";
import SmoothView from "../shared/physics/robotsim/SmoothView";
import { teamRobot } from "../shared/physics/robotsim/TeamRobot";
import { fieldNow } from "../shared/physics/robotsim/fieldNow";
import { hoodReader, readHoodCad } from "../shared/physics/robotsim/hoodAngles";
import type { FromSim, OpModeInfo, StartPose, ToSim } from "../shared/physics/robotsim/messages";
import { linkWheels } from "../shared/physics/robotsim/wheelNames";
import FieldView, { Hud } from "./FieldView";
import RunExtras from "./RunExtras";
import AnglesPanel from "./anglesPanel";
import { openCadPartPicker } from "./cadPartPicker";
import EventPanel from "./eventPanel";
import Gamepads, { NEUTRAL, Pad } from "./gamepads";
import LogPage from "./logPage";
import { showNotes } from "./refereeNotes";
import RepeatPanel from "./repeatPanel";
import RobotHardwarePanel from "./robotHardware";
import ShotPanel from "./shotPanel";
import { robotChoices, robotModel } from "./simField";
import SpotsPanel from "./spotsPanel";

/** Your robot, start spot and project are kept here. (The name is from the app's first version: people's robots are in it.) */
const SAVED_KEY = "solversscope.robotSimSetup";
/** Refilling by itself waits this long, so that the last shot is over (s). */
const REFILL_AFTER = 0.5;
/** How often the controllers are read (ms), and the longest their state goes without being sent again. */
const PAD_PERIOD_MS = 10;
const PAD_REPEAT_MS = 40;
/** How often the numbers on the Hardware page and the log are redrawn (ms). */
const SLOW_MS = 200;

type StartChoice = "blue" | "red" | "custom";
type Config = {
  setup: RobotSetup;
  robotModel: string;
  startAt: StartChoice;
  start: StartPose;
  project: string;
  /** The Hardware page was filled in, or left as it is on purpose. */
  ownHardware: boolean;
  /** The project whose code last loaded. */
  loaded: string;
  /** Build by itself when the project's code is saved, and when the app opens. */
  autoBuild: boolean;
  /** New POLLEN whenever the robot is empty. */
  autoRefill: boolean;
  /** Other robots on the field. */
  others: BotPlan;
  /** The Driver Station plays full matches, one OpMode at a time, or an event's matches. */
  playing: "match" | "single" | "event";
  /** The OpModes picked, by class name: for one at a time, and the match's autonomous and TeleOp. */
  opMode: string;
  matchAuto: string;
  matchTeleOp: string;
  /** The autonomous last picked on each side. */
  autos: Record<Alliance, string>;
  /** Where a match begins. */
  from: MatchFrom;
  /** Which CAD the mechanisms' part links are for, and the links made for other CADs (by CAD name, then mechanism). */
  riggedFor: string;
  rigs: Record<string, Record<string, Mechanism["cad"]>>;
  /** How many moving parts the app's own CAD had then. */
  partsThen: number;
};

/** ...for a robot saved before that was kept. */
const PARTS_BEFORE = 7;

function newConfig(): Config {
  return {
    setup: teamRobot(),
    robotModel: "",
    startAt: "blue",
    start: { x: -1.2, y: -1.2, headingDeg: 0 },
    project: "",
    ownHardware: false,
    loaded: "",
    autoBuild: true,
    autoRefill: false,
    others: { ...NO_BOTS },
    playing: "match",
    opMode: "",
    matchAuto: "",
    matchTeleOp: "",
    autos: { red: "", blue: "" },
    from: "auto",
    riggedFor: TEAM_CAD,
    rigs: {},
    partsThen: TEAM_PARTS.length
  };
}

/** Whether these are the devices the app starts with. */
function isReadyMade(setup: RobotSetup): boolean {
  const names = (s: RobotSetup) =>
    s.devices
      .map((d) => d.name)
      .sort()
      .join();
  return names(setup) === names(teamRobot());
}

/** The part links for other CADs. A hood's are read like the rest of the robot they were saved with. */
function mergeRigs(saved: any): Config["rigs"] {
  if (typeof saved.rigs !== "object" || saved.rigs === null) return {};
  const parts: any[] = Array.isArray(saved.setup?.mechanisms) ? saved.setup.mechanisms : [];
  const read = (id: string, link: Mechanism["cad"]): Mechanism["cad"] => {
    const hood = parts.find((m) => m?.id === id && m.kind === "hood");
    const reader = hood === undefined ? null : hoodReader(saved.setup, hood);
    return reader === null ? link : { ...link, ...readHoodCad(link, saved.setup, reader) };
  };
  return Object.fromEntries(
    Object.entries<Config["rigs"][string]>(saved.rigs).map(([cad, rig]) => [
      cad,
      Object.fromEntries(Object.entries(rig).map(([id, link]) => [id, read(id, link)]))
    ])
  );
}

function mergeConfig(saved: any): Config {
  const base = newConfig();
  if (typeof saved !== "object" || saved === null) return base;
  return {
    setup: saved.setup !== undefined ? mergeSetup(saved.setup) : base.setup,
    robotModel: typeof saved.robotModel === "string" ? saved.robotModel : base.robotModel,
    startAt: saved.startAt === "red" || saved.startAt === "custom" ? saved.startAt : "blue",
    start: { ...base.start, ...saved.start },
    project: typeof saved.project === "string" ? saved.project : "",
    ownHardware: saved.ownHardware === true || !isReadyMade(mergeSetup(saved.setup)),
    loaded: typeof saved.loaded === "string" ? saved.loaded : "",
    autoBuild: saved.autoBuild !== false,
    autoRefill: saved.autoRefill === true,
    others: {
      count: ["partner", "opponents", "all"].includes(saved.others?.count) ? saved.others.count : "none",
      skill: ["easy", "hard"].includes(saved.others?.skill) ? saved.others.skill : "medium"
    },
    playing: saved.playing === "single" || saved.playing === "event" ? saved.playing : "match",
    opMode: typeof saved.opMode === "string" ? saved.opMode : "",
    matchAuto: typeof saved.matchAuto === "string" ? saved.matchAuto : "",
    matchTeleOp: typeof saved.matchTeleOp === "string" ? saved.matchTeleOp : "",
    autos: {
      red: typeof saved.autos?.red === "string" ? saved.autos.red : "",
      blue: typeof saved.autos?.blue === "string" ? saved.autos.blue : ""
    },
    from: saved.from === "teleop" || saved.from === "minute" ? saved.from : "auto",
    riggedFor: typeof saved.riggedFor === "string" ? saved.riggedFor : TEAM_CAD,
    rigs: mergeRigs(saved),
    partsThen: typeof saved.partsThen === "number" ? saved.partsThen : PARTS_BEFORE
  };
}

/** What moves which part of the CAD that comes with the app, for a robot whose mechanisms are called what the ready-made one's are. */
function linksForTeamCad(mechanisms: Mechanism[]): Config["rigs"][string] {
  const ready = teamRobot().mechanisms;
  const idOf = (id: string) => mechanisms.find((m) => m.name === ready.find((r) => r.id === id)?.name)?.id ?? "";
  return Object.fromEntries(
    mechanisms.flatMap((m) => {
      const like = ready.find((r) => r.name === m.name && r.kind === m.kind && r.cad.part >= 0);
      return like === undefined ? [] : [[m.id, { ...like.cad, on: idOf(like.cad.on) }]];
    })
  );
}

function loadSaved(): Config {
  try {
    const text = window.localStorage.getItem(SAVED_KEY);
    return text === null ? newConfig() : mergeConfig(JSON.parse(text));
  } catch {
    return newConfig();
  }
}

/** The other robots' frame, and where one stands on the field (see fieldNow). */
const BOT_FRAME = { length: 2 * BOT_HALF, width: 2 * BOT_HALF, ahead: 0 };
const botStance = ({ pose }: { pose: [number, number, number] }) => ({
  x: pose[1],
  y: -pose[0],
  heading: pose[2] - Math.PI / 2
});

const COLORS_OF = { ready: "ok", error: "warn", building: "busy", starting: "busy", off: "" } as const;

export default class DriveSim {
  private config = loadSaved();
  private el: Record<string, HTMLElement> = {};
  private hardware: RobotHardwarePanel;
  private gamepads = new Gamepads();
  private page: "drive" | "hardware" | "angles" | "log" = "drive";

  private status: Extract<FromSim, { t: "status" }> = { t: "status", s: "off", text: "Robot code not loaded" };
  /** The app was just opened. */
  private starting = true;
  /** When building began (ms). */
  private busySince = 0;
  private projectName = "";
  private configs: { name: string; path: string }[] = [];
  private ops: OpModeInfo[] = [];
  /** The hardware the loaded code was given (the code finds its devices when it loads). */
  private loadedHardware = "";
  private opState: { name: string; state: "init" | "running" | "stopped"; error?: string; at?: CodeLine } | null = null;
  private runStart: number | null = null;
  private log: LogPage;
  private view: RobotSimView | null = null;
  /** What is drawn: the robot a moment ago, so it moves evenly. */
  private smooth = new SmoothView();
  private runScore = new RunScore();
  private referee = new Referee(this.config.setup);
  private humans = (["red", "blue"] as const).map(
    (alliance) => new HumanPlayer(alliance, (spot) => this.post({ t: "nectar", alliance, spot }))
  );
  private match = new MatchRunner({
    init: (auto) => {
      this.runScore.init(auto);
      this.initOpMode(auto ? this.config.matchAuto : this.config.matchTeleOp);
    },
    start: (auto, seconds) => {
      this.runScore.start(auto, seconds);
      this.post({ t: "start" });
      this.refreshSide();
    },
    stop: () => {
      this.runScore.stop();
      this.sendStop();
      this.refreshSide();
    }
  });

  /** Your robot is in its LOADING ZONE. */
  private parked = false;
  /** What the other robots were last told the match is at (null = they have to hear it again). */
  private othersPhase: BotPhase | null = "idle";
  /** The code was saved while an OpMode ran: build when it ends. */
  private buildDue = false;
  private repeat = new RepeatTest({
    place: (start, used) => {
      this.resetField();
      this.post({ t: "used", share: used });
      this.post({ t: "place", start });
    },
    init: () => this.initOpMode(this.config.matchAuto),
    start: () => this.post({ t: "start" }),
    stop: () => this.sendStop()
  });
  private repeatPanel: RepeatPanel;
  private eventPanel: EventPanel;
  private spotsPanel: SpotsPanel;
  private angles: AnglesPanel;
  /** The match being played counts for the event. */
  private eventMatch = false;
  /** The clock is at 0:00, and the last balls and HIVEs are still moving: what they score counts too. */
  private settling = false;
  private atMenu = false;
  /** START follows on INIT by itself. */
  private goOn = false;

  private pads: Pad[] = [];
  private lastPad = "";
  private lastPadMs = 0;
  /** The sim's clock starts over with each new robot; this one doesn't. */
  private clock = 0;
  private lastViewT = 0;
  /** Since when the robot holds no ball (null = it holds one, or it was just refilled). */
  private emptySince: number | null = null;
  private lastSlowMs = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The next robot was sent before what is on began: it doesn't end that. */
  private newRobot = false;

  /** Sound, replay, ghost, match report and camera buttons. */
  private extras: RunExtras;

  constructor(
    private side: HTMLElement,
    private field: FieldView
  ) {
    const playAgain = () => {
      if (this.config.playing === "event" && this.eventPanel.hasNext()) this.eventPanel.goOn();
      else if (!(this.el.play as HTMLButtonElement).disabled) this.el.play.click();
    };
    this.extras = new RunExtras(
      document.getElementById("run-tools")!,
      document.getElementById("field")!,
      field,
      playAgain,
      () => (this.config.playing === "event" ? "Go on" : "Play again")
    );
    this.buildSide();
    this.log = new LogPage(this.el.log, this.el.copyLog as HTMLButtonElement);
    window.addEventListener("keydown", (event) => this.onKey(event));
    this.hardware = new RobotHardwarePanel(this.el.hardwareForm, {
      setup: () => this.config.setup,
      use: (setup) => this.useSetup(setup),
      changed: () => this.edited(),
      jog: (device, value) => this.post({ t: "jog", device, value }),
      parts: () => this.partNames(),
      editParts: () => this.editParts()
    });
    this.hardware.build();
    new ShotPanel(this.el.shots, () => this.config.setup);
    const test = (count: number) => {
      this.sendEdits();
      this.repeat.begin(count, this.startPose());
      this.sendOthers();
      this.refreshSide();
    };
    this.repeatPanel = new RepeatPanel(this.el.repeat, this.repeat, test, () => this.stopOpMode());
    this.angles = new AnglesPanel(this.el.angles, () => {
      const { shooter } = this.config.setup.balls;
      shooter.back = !shooter.back;
      this.edited();
      this.hardware.build();
    });
    this.spotsPanel = new SpotsPanel(this.el.spots, ({ x, y, headingDeg }) => {
      this.post({ t: "place", start: { x, y, headingDeg } });
      this.field.focus();
    });
    this.eventPanel = new EventPanel(this.el.event, () => this.nextEventMatch());
    if (this.config.playing === "event") this.faceSide();
    this.sendSetup();
    this.sendOthers();
    this.post({ t: "run", on: true });
    if (this.config.project !== "") this.post({ t: "project", folder: this.config.project });
    else this.post({ t: "findProject" });
    this.refreshSide();
    setInterval(() => this.readPads(), PAD_PERIOD_MS);
  }

  // -------------------------------------------------------------------------------------------- Simulator process

  private post(message: ToSim | HostRequest) {
    window.host.send("sim", message);
  }

  chooseProject() {
    this.post({ t: "pickProject" });
  }

  // -------------------------------------------------------------------------------------------- Main menu

  /** The main menu was opened or closed. */
  setMenu(open: boolean) {
    this.atMenu = open;
    this.gamepads.pause(open);
    this.extras.setMenu(open);
  }

  isBusy(): boolean {
    return this.busy();
  }

  hasProject(): boolean {
    return this.projectName !== "";
  }

  /** The OpMode picked for One OpMode: INIT, then START. */
  startNow() {
    this.sendEdits();
    this.initOpMode(this.config.opMode, true);
  }

  /** A project's folder was dropped on the window. */
  openProject(folder: string) {
    this.stopOpMode();
    this.post({ t: "project", folder });
  }

  /** A setup file was opened. */
  openSetup(saved: unknown) {
    this.useSetup(mergeSetup(saved));
    // It may be older than the CAD
    this.config.partsThen = PARTS_BEFORE;
    this.newAssets();
  }

  /** The team's own recordings of the match sounds. */
  useSounds(files: Record<string, Uint8Array>) {
    this.extras.useSounds(files);
  }

  /** A robot CAD was added. */
  useCad(name: string) {
    this.config.robotModel = name;
    this.save();
    this.newAssets();
  }

  receive(m: FromSim) {
    switch (m.t) {
      case "view":
        this.onView(m.v);
        return;
      case "project":
        this.projectName = m.name;
        this.configs = m.configs;
        this.config.project = m.folder;
        this.save();
        // Code that ran the last time is loaded by itself when the app opens
        if (this.starting && this.config.autoBuild && this.config.loaded === m.folder) this.build();
        this.starting = false;
        break;
      case "config": {
        const read = readRobotConfig(m.xml, this.config.setup);
        if (read.devices.length === 0) {
          this.log.add("No devices found in " + m.name + ".xml", true);
          break;
        }
        const setup = { ...this.config.setup, ...read };
        const wheels = linkWheels(setup);
        // The sensors of the robot it was before
        setup.sensors = setup.sensors.filter((s) => read.devices.some((d) => d.name === s.device));
        this.useSetup(setup);
        this.log.add(["Read " + read.devices.length + " devices from " + m.name + ".xml", ...wheels].join("\n"), false);
        this.opState = null;
        this.page = "hardware"; // What is still to do is at the top there
        break;
      }
      case "status":
        if (COLORS_OF[m.s] === "busy" && COLORS_OF[this.status.s] !== "busy") this.busySince = Date.now();
        this.status = m;
        if (m.s === "building" || m.s === "error" || m.s === "off") {
          this.endMatch();
          this.ops = [];
        }
        if (m.s === "error") {
          this.opState = null;
          this.log.add(m.text + (m.detail ? "\n" + m.detail : ""), true);
        }
        this.buildIfDue(); // Saved again while it was built
        break;
      case "ready":
        this.ops = m.ops;
        this.config.loaded = this.config.project;
        this.save();
        break;
      case "state":
        // In a full match the clock runs on whatever the OpMode does; otherwise it starts and stops with it
        if (this.match.isOn()) this.match.onOpMode(m.s, this.isAuto(m.name));
        else if (this.opState?.state !== m.s) this.followOpMode(m.s, m.name);
        this.repeat.onOpMode(m.s, m.err ?? null);
        if (this.opState?.state !== "running" && m.s === "running") this.runStart = this.clock;
        if (m.s === "stopped") this.gamepads.stopEffects();
        if (m.s === "init") {
          this.el.telemetry.textContent = "";
          this.runStart = null;
          // Started from a dashboard: show what is running here too
          const op = this.ops.find((o) => o.name === m.name);
          if (op !== undefined) this.config.opMode = op.cls;
        }
        if (m.name !== "" || this.opState !== null) {
          const at = m.at === undefined ? "" : " (" + fileName(m.at) + ", line " + m.at.line + ")";
          this.opState = { name: m.name || this.opState?.name || "", state: m.s };
          if (m.err !== undefined) this.opState = { ...this.opState, error: shortError(m.err) + at, at: m.at };
        }
        if (m.err) this.log.add(m.err + (m.stack ? "\n" + m.stack : ""), true);
        if (m.s === "init" && this.goOn) this.post({ t: "start" });
        this.goOn = false;
        this.buildIfDue();
        break;
      case "saved":
        this.buildDue = this.config.autoBuild;
        this.buildIfDue();
        break;
      case "rumble":
        this.gamepads.rumble(m.user, m.steps);
        return;
      case "led":
        this.gamepads.light(m.user, m.steps);
        return;
      case "tel":
        this.el.telemetry.textContent = m.lines.join("\n");
        return;
      case "log":
        this.log.add(m.s, m.lv >= 6, m.tag);
        return;
    }
    this.refreshSide();
  }

  private isAuto(name: string): boolean {
    return this.ops.find((o) => o.name === name)?.auto ?? false;
  }

  /** The scoreboard follows the OpMode: its period starts and stops with it. */
  private followOpMode(state: "init" | "running" | "stopped", name: string) {
    const auto = this.isAuto(name);
    if (state === "init") this.runScore.init(auto);
    else if (state === "running") this.runScore.start(auto);
    else this.runScore.stop();
  }

  /** Whose robot it is: the alliance it starts on. */
  private alliance(): Alliance {
    if (this.config.startAt !== "custom") return this.config.startAt;
    return this.config.start.x < 0 ? "red" : "blue";
  }

  private startPose(): StartPose {
    return this.config.startAt === "custom" ? this.config.start : BIOBUZZ.starts[this.config.startAt];
  }

  private sendSetup() {
    this.post({ t: "setup", setup: this.config.setup, start: this.startPose() });
  }

  private hardwareKey(): string {
    const { sensors, hubs } = this.config.setup;
    const imus = sensors.filter((s) => s.kind === "imu").map((s) => [s.device, s.logo, s.usb]);
    return writeRobotConfig(this.config.setup) + JSON.stringify([hubs, imus]);
  }

  private useSetup(setup: RobotSetup) {
    this.config.setup = setup;
    this.hardware.build();
    this.edited();
  }

  /** The robot changed: save it, and send it once typing pauses. */
  private edited() {
    this.config.ownHardware = true;
    this.sendSoon();
  }

  private sendSoon() {
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      // In the middle of a match a new robot would end it
      if (this.busy()) this.sendSoon();
      else this.sendEdits();
    }, 300);
  }

  /** What was typed a moment ago counts for what starts now. */
  private sendEdits() {
    if (this.saveTimer === null) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.save();
    this.sendSetup();
    this.newRobot = true;
    this.refreshSide();
  }

  private save() {
    try {
      window.localStorage.setItem(SAVED_KEY, JSON.stringify(this.config));
    } catch {
      // Storage is full or blocked: it still works until the window closes
    }
  }

  // -------------------------------------------------------------------------------------------- Controllers

  private readPads() {
    const { states, pads } = this.gamepads.read();
    const plugged = pads.map((p) => p.user + p.status.name).join();
    if (plugged !== this.pads.map((p) => p.user + p.status.name).join()) this.refreshSide();
    this.pads = pads;
    if (this.ops.length === 0) return;
    const key = states.join("|");
    const now = Date.now();
    if (key === this.lastPad && now - this.lastPadMs < PAD_REPEAT_MS) return;
    this.lastPad = key;
    this.lastPadMs = now;
    this.post({ t: "pad", a: states[0], b: states[1] });
  }

  private opActive(): boolean {
    return this.opState !== null && this.opState.state !== "stopped";
  }

  /** @param goOn START as soon as it has had its INIT. */
  private initOpMode(cls: string, goOn = false) {
    const op = this.ops.find((o) => o.cls === cls);
    this.goOn = goOn && op !== undefined;
    if (op !== undefined) this.post({ t: "init", cls: op.cls, name: op.name });
  }

  /** Ends the match being played, if any (its clock and points stay as they are), or the repeat test. */
  private endMatch() {
    if (this.repeat.isOn()) {
      this.repeat.cancel();
      this.sendOthers();
    }
    if (!this.match.isOn()) return;
    this.eventMatch = false; // stopped early: it is played again
    this.match.cancel();
    this.runScore.stop();
  }

  /** Ends the OpMode, and with it the match. */
  private stopOpMode() {
    this.endMatch();
    this.sendStop();
    this.refreshSide(); // The code says nothing if its OpMode had ended already
  }

  /** Also if nothing seems to run: it may not have answered INIT yet. */
  private sendStop() {
    this.goOn = false;
    this.post({ t: "pad", a: NEUTRAL, b: NEUTRAL });
    this.post({ t: "stop" });
  }

  // -------------------------------------------------------------------------------------------- What the robot does

  private onView(v: RobotSimView) {
    this.clock += v.t >= this.lastViewT ? v.t - this.lastViewT : 0.015;
    // A new robot (its clock starts over) comes with a new field
    if (v.t < this.lastViewT) {
      if (this.match.isOn() && !this.newRobot) this.stopOpMode();
      this.newRobot = false;
      this.runScore.newMatch();
      this.referee = new Referee(this.config.setup);
      this.humans.forEach((human) => human.newMatch());
    }
    const swung = this.view?.hives.some((h, i) => Math.abs(h.quaternion[2] - v.hives[i].quaternion[2]) > 1e-5) ?? false;
    this.lastViewT = v.t;
    this.view = v;
    this.smooth.add(v, performance.now() / 1000);
    this.updateScore(v);
    this.match.update(this.clock);
    const score = this.runScore.toLiveScore(null);
    const settling = score?.period === "TELEOP" && score.clock === 0;
    this.recordEvent();
    if (settling !== this.settling) {
      this.settling = settling;
      this.refreshSide();
    }
    this.keepLoaded(v);
    if (this.repeat.isOn()) {
      const still = Math.hypot(v.speed[0], v.speed[1]) < 0.02 && Math.abs(v.speed[2]) < 2;
      const resting = still && !swung && v.shots.every((shot) => shot.result !== "air");
      this.repeat.update(this.clock, this.runScore.toLiveScore(null), v, resting);
      if (!this.repeat.isOn()) {
        this.sendOthers();
        this.refreshSide();
      }
    }
    this.extras.onView(v, {
      clock: this.clock,
      me: this.alliance(),
      match: { step: this.match.getStep(), left: this.match.secondsLeft() },
      practice: this.match.isPractice(),
      running: this.opState?.state === "running",
      score: this.runScore.toLiveScore(null),
      end: this.runScore.matchEnd()
    });
    this.buildIfDue();
  }

  /** Loading the robot by hand is for tuning: a match and a test of an autonomous are played with what is on the field. */
  private canRefill(): boolean {
    return this.config.setup.balls.enabled && !this.match.isOn() && !this.repeat.isOn();
  }

  private keepLoaded(v: RobotSimView) {
    if (v.holding > 0 || !this.config.autoRefill || !this.canRefill()) this.emptySince = null;
    else if (this.emptySince === null || v.t < this.emptySince) this.emptySince = v.t;
    else if (v.t - this.emptySince > REFILL_AFTER) {
      this.post({ t: "refill" });
      this.emptySince = null;
    }
  }

  private updateScore(v: RobotSimView) {
    const me = this.alliance();
    const now = fieldNow(v, this.config.setup, me);
    const { robot, frame } = now;
    this.parked = inLoadingZone(robot, frame, me);
    this.runScore.update({
      time: this.clock,
      me,
      tips: { red: v.tips[0], blue: v.tips[1] },
      balls: countBalls({ red: v.hives[0], blue: v.hives[1] }, v.pollen, { red: v.nectarRed, blue: v.nectarBlue }),
      offWall: !touchingWall(robot, frame),
      parked: this.parked,
      moving: v.moving > 0,
      still: Math.hypot(v.speed[0], v.speed[1]) < 0.02 && Math.abs(v.speed[2]) < 2,
      others: v.others.map(({ name, alliance, pose }) => {
        const at = botStance({ pose });
        return {
          name,
          alliance,
          offWall: !touchingWall(at, BOT_FRAME),
          parked: inLoadingZone(at, BOT_FRAME, alliance)
        };
      })
    });
    const score = this.runScore.toLiveScore(null);
    const period = score?.period ?? "PRE-MATCH";
    this.tellOthers(score);
    const touched = this.pads.some((pad) => pad.status.active);
    this.referee.update(this.clock, period, now, v, touched, score?.clock);
    this.callHumans(score, me, v.others);
  }

  /** Each alliance's human player brings NECTAR in, if one of its robots can use it and none is in the way. */
  private callHumans(score: LiveScore | null, me: Alliance, others: RobotSimView["others"]) {
    if (score === null || this.repeat.isOn()) return;
    const { balls } = this.config.setup;
    for (const human of this.humans) {
      const helpers = others.filter((o) => o.alliance === human.alliance);
      const mine = human.alliance === me;
      if (helpers.length === 0 && !(mine && balls.enabled && balls.nectar)) continue;
      const blocked = helpers.some((o) => inLoadingZone(botStance(o), BOT_FRAME, o.alliance));
      human.update(this.clock, score, blocked || (mine && this.parked));
    }
  }

  /** The other robots play by the same clock: they move while your OpMode's period is on. */
  private tellOthers(score: LiveScore | null) {
    const playing = this.match.isOn() || this.opState?.state === "running";
    const phase: BotPhase =
      !playing || this.repeat.isOn() || score === null
        ? "idle"
        : score.period === "AUTONOMOUS"
        ? "auto"
        : score.period === "TELEOP"
        ? "teleop"
        : "idle";
    if (phase === this.othersPhase) return;
    this.othersPhase = phase;
    this.post({ t: "phase", phase, left: score?.clock ?? 0 });
  }

  /** Who else is on the field. A repeated autonomous has it to itself. */
  private sendOthers() {
    const event = this.config.playing === "event";
    const usual = event ? { ...this.config.others, crew: this.eventPanel.crew() } : this.config.others;
    const plan = this.repeat.isOn() ? NO_BOTS : usual;
    this.othersPhase = "idle";
    this.post({ t: "others", me: this.alliance(), plan });
  }

  private model(): Config3dRobot | undefined {
    return robotModel(this.config.robotModel);
  }

  private partNames(): string[] {
    const robot = this.model();
    if (robot === undefined) return [];
    if (robot.split !== undefined) return robot.split.names;
    return robot.components.map((_, i) => (robot.name === TEAM_CAD ? TEAM_PARTS[i] : undefined) ?? "Part " + (i + 1));
  }

  // -------------------------------------------------------------------------------------------- Side panel

  /** Connects the panel in hub.html: every [data-el] in it is `this.el[name]`. */
  private buildSide() {
    this.side.querySelectorAll<HTMLElement>("[data-el]").forEach((e) => (this.el[e.dataset.el!] = e));
    // Scrolling on with the pointer over the number you just typed would change it
    this.side.addEventListener(
      "wheel",
      ({ target }) => target instanceof HTMLInputElement && target.type === "number" && target.blur(),
      { passive: true }
    );
    this.side.querySelectorAll<HTMLElement>("[data-page]").forEach((b) =>
      b.addEventListener("click", () => {
        this.page = b.dataset.page as typeof this.page;
        this.refreshSide();
      })
    );
    const click = (name: string, action: () => void) => this.el[name].addEventListener("click", action);
    click("pick", () => this.chooseProject());
    click("build", () => this.build());
    click("openCode", () => window.host.send("open-code", this.el.openCode.dataset.file!));
    const autoRefill = this.el.autoRefill as HTMLInputElement;
    autoRefill.checked = this.config.autoRefill;
    autoRefill.addEventListener("change", () => {
      this.config.autoRefill = autoRefill.checked;
      this.save();
    });
    const autoBuild = this.el.autoBuild as HTMLInputElement;
    autoBuild.checked = this.config.autoBuild;
    autoBuild.addEventListener("change", () => {
      this.config.autoBuild = autoBuild.checked;
      this.buildDue = false;
      this.save();
      this.refreshSide();
    });
    this.side.querySelectorAll<HTMLElement>("[data-playing]").forEach((b) =>
      b.addEventListener("click", () => {
        const before = this.config.playing;
        this.config.playing = b.dataset.playing as Config["playing"];
        if (this.config.playing !== before && (this.config.playing === "event" || before === "event"))
          this.nextEventMatch();
        this.save();
        this.refreshSide();
      })
    );
    click("play", () => {
      this.sendEdits();
      if (this.blocked() !== null) return;
      this.eventMatch = this.config.playing === "event";
      const from = this.eventMatch ? "auto" : this.config.from;
      this.resetField(from);
      this.match.play(from);
      this.refreshSide();
      this.field.focus();
    });
    click("init", () => {
      this.sendEdits();
      if (this.blocked() !== null) return;
      this.initOpMode(this.config.opMode);
      this.field.focus();
    });
    click("start", () => {
      this.post({ t: "start" });
      this.field.focus();
    });
    click("stop", () => this.stopOpMode());
    click("match", () => {
      this.resetField(this.config.playing === "match" ? this.config.from : "auto");
      this.field.focus();
    });
    click("place", () => {
      this.placeRobot();
      this.field.focus();
    });
    click("refill", () => {
      this.post({ t: "refill" });
      this.field.focus();
    });
    click("importCad", () => window.host.send("import-cad", null));
    click("importField", () => window.host.send("import-field", null));
    click("saveXml", () =>
      this.post({ t: "saveFile", name: "robot.xml", text: writeRobotConfig(this.config.setup), kind: "xml" })
    );
    click("saveSetup", () =>
      this.post({
        t: "saveFile",
        name: "robot-setup.json",
        text: JSON.stringify(this.config.setup, null, 2),
        kind: "json"
      })
    );
    const pick = (name: string, action: (value: string) => void) =>
      this.el[name].addEventListener("change", () => {
        action((this.el[name] as HTMLSelectElement).value);
        this.save();
        this.refreshSide();
      });
    pick("ops", (value) => (this.config.opMode = value));
    pick("matchAuto", (value) => {
      this.config.matchAuto = value;
      if (value !== "") this.config.autos[this.alliance()] = value;
    });
    pick("beginAt", (value) => {
      this.config.from = value as MatchFrom;
      this.resetField(this.config.from);
    });
    pick("matchTeleOp", (value) => (this.config.matchTeleOp = value));
    pick("cad", (value) => {
      this.config.robotModel = value;
      this.newAssets();
    });
    pick("from", (value) => this.startFrom(value));
    pick("othersCount", (value) => {
      this.config.others.count = value as BotCount;
      this.sendOthers();
    });
    pick("othersSkill", (value) => {
      this.config.others.skill = value as BotSkill;
      this.sendOthers();
    });
    this.side.querySelectorAll<HTMLElement>("[data-start]").forEach((b) =>
      b.addEventListener("click", () => {
        const before = this.alliance();
        this.config.startAt = b.dataset.start as StartChoice;
        if (this.alliance() !== before) {
          this.useSidesAuto();
          this.runScore.newMatch();
          this.sendOthers();
        }
        this.placeRobot();
        this.save();
        this.refreshSide();
      })
    );
    this.el.custom.querySelectorAll("input").forEach((input) =>
      input.addEventListener("change", () => {
        const value = Number(input.value);
        const before = this.alliance();
        if (input.value.trim() !== "" && isFinite(value)) this.config.start[input.name as keyof StartPose] = value;
        if (this.alliance() !== before) {
          this.useSidesAuto();
          this.sendOthers();
        }
        this.placeRobot();
        this.save();
        this.refreshSide();
      })
    );
  }

  /** The code was saved: build it, unless an OpMode is running. Building restocks the field, so a match's last points come first. */
  private buildIfDue() {
    if (!this.buildDue || this.busy() || this.status.s === "building") return;
    if (this.settling) return;
    this.build();
  }

  /** An OpMode, a match or a repeat test is going on. */
  private busy(): boolean {
    return this.opActive() || this.match.isOn() || this.repeat.isOn();
  }

  /** Escape is STOP, F5 is whatever comes next: Play match, or INIT and then START. */
  private onKey(event: KeyboardEvent) {
    const press = (...names: string[]) => {
      const button = names.map((name) => this.el[name] as HTMLButtonElement).find((b) => !b.disabled && !b.hidden);
      if (button === undefined) return;
      event.preventDefault();
      button.click();
    };
    if (event.repeat || this.atMenu) return;
    if (event.key === "Escape" && this.busy()) press("stop");
    const typing = (event.target as HTMLElement | null)?.closest?.("input, select, textarea") != null;
    if (event.code === "KeyM" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) this.spotsPanel.add();
    if (event.key === "F5") {
      (document.activeElement as HTMLElement | null)?.blur(); // A number still being typed counts
      press("play", "start", "init");
    }
  }

  private build() {
    this.buildDue = false;
    this.stopOpMode();
    this.loadedHardware = this.hardwareKey();
    this.sendSetup();
    this.post({ t: "build" });
  }

  // -------------------------------------------------------------------------------------------- Event

  /** The event's match was played to the end, and the last HIVE stopped swinging. */
  private recordEvent() {
    const score = this.runScore.toLiveScore(null);
    if (!this.eventMatch || score?.period !== "FINAL") return;
    this.eventMatch = false;
    this.eventPanel.record(score);
    this.refreshSide();
  }

  /** Sets the field up for the event's next match, or for whatever is played instead of an event. */
  private nextEventMatch() {
    this.extras.closeReport();
    if (this.config.playing === "event") this.faceSide();
    this.sendOthers();
    this.resetField();
    this.save();
    this.refreshSide();
  }

  /** Puts the start spot on the side the event wants you on. Your own spot turns with it: the field looks the same from there. */
  private faceSide() {
    const side = this.eventPanel.side();
    if (side === null || side === this.alliance()) return;
    if (this.config.startAt === "custom") {
      const { x, y, headingDeg } = this.config.start;
      this.config.start = { x: -x, y: -y, headingDeg: headingDeg > 0 ? headingDeg - 180 : headingDeg + 180 };
    } else this.config.startAt = side;
    this.useSidesAuto();
  }

  /** You changed sides: back to the autonomous you last picked on this one, or the one named like it ("Auto Red", "Auto Blue"). */
  private useSidesAuto() {
    const side = this.alliance();
    const other = side === "red" ? "blue" : "red";
    const last = this.config.autos[side];
    if (last !== "") {
      this.config.matchAuto = last;
      return;
    }
    const autos = this.ops.filter((o) => o.auto);
    const now = autos.find((o) => o.cls === this.config.matchAuto);
    if (now === undefined) return;
    this.config.autos[other] = now.cls;
    const same = (name: string) => name.toLowerCase().replaceAll(side, "?").replaceAll(other, "?");
    const twin = autos.find((o) => o !== now && o.name.toLowerCase().includes(side) && same(o.name) === same(now.name));
    if (twin !== undefined) this.config.matchAuto = twin.cls;
  }

  /** Restocks the field and puts the robot, reloaded, on its start spot. */
  private resetField(from: MatchFrom = "auto") {
    this.runScore.newMatch();
    this.referee.newMatch();
    this.humans.forEach((human) => human.newMatch());
    this.othersPhase = null; // Their clock starts over too, if your OpMode runs on
    const share = { auto: 0, teleop: 0.3, minute: 0.8 }[from];
    this.post({ t: "newMatch", played: share > 0 ? { share, seed: Math.floor(Math.random() * 1e6) } : undefined });
    this.placeRobot();
  }

  private placeRobot() {
    this.post({ t: "place", start: this.startPose() });
  }

  /** The Hardware page's "Start from" list: where to copy the robot's settings from. */
  private startFrom(value: string) {
    (this.el.from as HTMLSelectElement).value = "";
    if (value === "team") {
      this.config.riggedFor = TEAM_CAD;
      this.useSetup(teamRobot());
      this.newAssets(); // links its parts to the CAD in use
    } else if (value === "empty") this.useSetup(emptySetup());
    else if (value === "xml") this.post({ t: "pickConfig" });
    else if (value === "setup") this.post({ t: "openSetup" });
    else if (value !== "") this.post({ t: "readConfig", path: value });
  }

  /** Remembers the mechanisms' part links for the CAD they were made for. */
  private stashRig() {
    this.config.rigs[this.config.riggedFor] = Object.fromEntries(
      this.config.setup.mechanisms.map((m) => [
        m.id,
        { ...m.cad, pivot: [...m.cad.pivot] as Mechanism["cad"]["pivot"] }
      ])
    );
  }

  /** Another CAD was chosen: its own part links, or none. Part numbers mean nothing in a different CAD. */
  private relink() {
    const name = this.model()?.name;
    if (name === undefined) return;
    const { mechanisms } = this.config.setup;
    const ready = name === TEAM_CAD ? linksForTeamCad(mechanisms) : {};
    const linked = mechanisms.some((m) => m.cad.part >= 0);
    if (name === this.config.riggedFor && (linked || Object.keys(ready).length === 0)) {
      if (name === TEAM_CAD) this.linkNewParts(ready);
      return;
    }
    this.stashRig();
    const rig = this.config.rigs[name] ?? {};
    const own = Object.values(rig).some((link) => link.part >= 0);
    for (const m of mechanisms) {
      const link = (own ? rig : ready)[m.id];
      if (link !== undefined) m.cad = { ...link, pivot: [...link.pivot] };
      else m.cad.part = -1;
    }
    this.config.riggedFor = name;
    if (name === TEAM_CAD) this.linkNewParts(ready);
    this.edited();
  }

  /** The app's own CAD got more moving parts since this robot was saved: what moves them is connected to them, once. */
  private linkNewParts(ready: Config["rigs"][string]) {
    const { setup, partsThen, ownHardware } = this.config;
    this.config.partsThen = TEAM_PARTS.length;
    const added = setup.mechanisms.filter((m) => {
      const part = ready[m.id]?.part ?? -1;
      return m.cad.part < 0 && part >= partsThen && setup.mechanisms.every((other) => other.cad.part !== part);
    });
    if (added.length === 0) return;
    for (const m of added) m.cad = ready[m.id];
    this.edited();
    this.config.ownHardware = ownHardware; // Nobody filled in anything
  }

  private alert(data: ToMain["alert"]) {
    window.host.send("alert", data);
  }

  private editParts() {
    const robot = this.model();
    if (robot === undefined) return;
    if (robot.split === undefined && robot.components.length > 0) {
      // Its files are already one model per part: cutting model.glb again would throw those away
      this.alert({
        title: "Moving parts",
        text:
          robot.name +
          " already has its moving parts: " +
          this.partNames().join(", ") +
          '. Connect them under each part\'s "In the CAD".'
      });
      return;
    }
    const original = window.assets?.robots.find((r) => r.name === robot.split?.from);
    const start =
      original === undefined ? [] : robot.split!.names.map((name, i) => ({ name, nodes: robot.split!.nodes[i] }));
    const source = original ?? robot;
    openCadPartPicker(source, start, (parts, middles) => {
      // Mechanisms keep their part by name; a part of the same name as a mechanism is connected to it
      const old = this.partNames();
      if (original === undefined) this.stashRig();
      const setup = this.config.setup;
      for (const m of setup.mechanisms) {
        const before = old[m.cad.part];
        const k = parts.findIndex((p) => p.name === before || p.name.toLowerCase() === m.name.toLowerCase());
        const same = original !== undefined && before !== undefined && parts[k]?.name === before;
        m.cad.part = k;
        if (k >= 0 && !same) m.cad.pivot = [...middles[k]];
      }
      // These links are for the new CAD, which comes back in receiveCad
      this.config.riggedFor = source.name + " (moving parts)";
      this.post({ t: "splitCad", robot: source.name, path: source.path, parts });
      this.useSetup(setup);
    });
  }

  private fillSelect(name: string, groups: [label: string, options: [string, string][]][], value: string) {
    const select = this.el[name] as HTMLSelectElement;
    const key = JSON.stringify(groups);
    if (select.dataset.key !== key) {
      select.dataset.key = key;
      select.replaceChildren();
      for (const [label, options] of groups) {
        let parent: HTMLElement = select;
        if (label !== "" && options.length > 0) {
          parent = document.createElement("optgroup");
          (parent as HTMLOptGroupElement).label = label;
          select.appendChild(parent);
        }
        for (const [v, text] of options) parent.appendChild(new Option(text, v));
      }
    }
    select.value = value;
  }

  /** What to do before any OpMode can run (null = nothing). */
  private notReady(): string | null {
    if (this.projectName === "") return "Choose your robot project first.";
    if (this.status.s === "building" || this.status.s === "starting") return "Loading your code…";
    if (this.ops.length === 0) return "Press Build to load your code.";
    if (this.loadedHardware !== this.hardwareKey())
      return "The ports changed. Press Build so your code sees the new configuration.";
    return null;
  }

  /** What to do before INIT or Play match can be pressed (null = nothing). */
  private blocked(): string | null {
    const first = this.notReady();
    if (first !== null) return first;
    if (this.config.playing === "single") return this.config.opMode === "" ? "Choose an OpMode." : null;
    for (const [auto, picked, kind] of [
      [true, this.config.matchAuto, "an autonomous"],
      [false, this.config.matchTeleOp, "a TeleOp"]
    ] as const) {
      if (auto && this.skipsAuto()) continue;
      if (!this.ops.some((o) => o.auto === auto))
        return "A match needs " + kind + " OpMode, and your code has none. Use One OpMode instead.";
      if (picked === "") return "Choose " + kind + " OpMode.";
    }
    return null;
  }

  /** The match picked begins after AUTO. */
  private skipsAuto(): boolean {
    return this.config.playing === "match" && this.config.from !== "auto";
  }

  /** What the match is doing, in the driver's words ("" = no match). */
  private matchNote(): string {
    const left = Math.ceil((this.match.secondsLeft() ?? 0) - 1e-9);
    const first = this.match.isPractice() ? "TeleOp" : "autonomous";
    switch (this.match.getStep()) {
      case "init":
        return "Getting your " + first + " ready…";
      case "countdown":
        return "Your " + first + " starts in " + left + "…";
      case "auto":
        return this.opActive()
          ? "Autonomous is running. Your TeleOp comes next by itself."
          : "Your autonomous has ended. Waiting for the clock.";
      case "transition":
        return "Get ready to drive: TeleOp starts in " + left + "…";
      case "teleop":
        return this.opActive()
          ? "TeleOp is running: drive!"
          : "Your TeleOp has ended. The clock runs on; press STOP to end the match.";
      case "over":
        if (this.settling) return "Match over. The last balls come to rest…";
        return this.opActive() || this.config.playing === "event" ? "" : "Match over. Play match starts a new one.";
      default:
        return "";
    }
  }

  private refreshSide() {
    const side = this.el;
    const toggle = (key: string, value: string) =>
      this.side.querySelectorAll<HTMLElement>("[data-" + key + "]").forEach((b) => {
        b.classList.toggle("active", b.dataset[key] === value);
        b.setAttribute("aria-pressed", String(b.dataset[key] === value));
      });
    toggle("page", this.page);
    toggle("start", this.config.startAt);
    toggle("playing", this.config.playing);
    this.side.querySelectorAll<HTMLElement>("[data-body]").forEach((b) => (b.hidden = b.dataset.body !== this.page));
    side.project.textContent = this.projectName === "" ? "No project chosen" : this.projectName;
    side.project.title = this.config.project;
    const crash = this.crash();
    side.status.textContent = this.statusText();
    side.status.className = "status " + (crash === null ? COLORS_OF[this.status.s] : "warn");
    const detail = crash ?? shortBuild(this.status.detail ?? "");
    side.detail.textContent = detail;
    side.detail.hidden = detail === "";
    this.showOffer();
    const broken =
      crash !== null
        ? this.opState?.at ?? null
        : this.status.s === "error"
        ? buildLine(this.status.detail ?? "")
        : null;
    side.openCode.hidden = broken === null;
    if (broken !== null) {
      side.openCode.dataset.file = broken.file;
      side.openCode.textContent = "Open " + fileName(broken) + " (line " + broken.line + ")";
    }

    if (this.ops.length > 0) {
      // An OpMode that is gone from the code can't stay picked
      for (const key of ["opMode", "matchAuto", "matchTeleOp"] as const)
        if (!this.ops.some((o) => o.cls === this.config[key])) this.config[key] = "";
    }
    const list = (auto: boolean) =>
      this.ops
        .filter((o) => o.auto === auto)
        .sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))
        .map((o) => [o.cls, o.name] as [string, string]);
    this.fillSelect(
      "ops",
      [
        ["", [["", "Choose an OpMode…"]]],
        ["TeleOp", list(false)],
        ["Autonomous", list(true)]
      ],
      this.config.opMode
    );
    this.fillSelect("matchAuto", [["", [["", "Choose…"], ...list(true)]]], this.config.matchAuto);
    this.fillSelect("matchTeleOp", [["", [["", "Choose…"], ...list(false)]]], this.config.matchTeleOp);
    const single = this.config.playing === "single";
    const event = this.config.playing === "event";
    side.event.hidden = !event;
    side.matchOps.hidden = side.play.hidden = single || (event && !this.eventPanel.isReady());
    side.ops.hidden = side.init.hidden = side.start.hidden = !single;
    const match = this.match.isOn() || this.repeat.isOn();
    const active = this.busy();
    this.side.querySelectorAll<HTMLButtonElement>("[data-playing]").forEach((b) => (b.disabled = active));
    this.side.querySelectorAll<HTMLButtonElement>("[data-start]").forEach((b) => (b.disabled = match));
    const beginAt = side.beginAt as HTMLSelectElement;
    beginAt.value = this.config.from;
    beginAt.disabled = active;
    side.beginRow.hidden = event;
    side.autoRow.hidden = this.skipsAuto();
    this.eventPanel.refresh(active);
    side.stop.hidden = side.play.hidden && event && !active;
    side.startRow.hidden = event;
    side.custom.hidden = event || this.config.startAt !== "custom";
    side.othersRow.hidden = event;
    const why = event && !this.eventPanel.isReady() ? "" : this.blocked();
    const set = (name: string, on: boolean) => ((side[name] as HTMLButtonElement).disabled = !on);
    set("play", why === null && !active && !this.settling && (!event || this.eventPanel.isReady()));
    set("init", why === null && !active);
    set("start", this.opState?.state === "init");
    set("stop", active);
    set("build", this.projectName !== "" && this.status.s !== "building");
    set("refill", this.canRefill());
    side.refill.hidden = side.autoRefillRow.hidden = event || !this.config.setup.balls.enabled;
    set("match", !match && !(event && this.eventPanel.hasNext()));
    // Green is what to press next
    const next = (name: string, on: boolean) => side[name].classList.toggle("primary", on);
    next("pick", this.projectName === "");
    next("build", this.projectName !== "" && this.notReady() !== null);
    next("init", why === null && !active);
    next("start", this.opState?.state === "init");
    for (const name of ["ops", "matchAuto", "matchTeleOp"]) (side[name] as HTMLSelectElement).disabled = active;
    for (const [name, value] of [
      ["othersCount", this.config.others.count],
      ["othersSkill", this.config.others.skill]
    ]) {
      const select = side[name] as HTMLSelectElement;
      select.value = value;
      select.disabled = active;
    }
    side.skillRow.hidden = event || this.config.others.count === "none";
    (side.cad as HTMLSelectElement).disabled = match;
    this.showWhy(active ? "" : why ?? "");
    (side.fieldset as HTMLFieldSetElement).disabled = active;
    side.locked.hidden = !active;

    this.fillSelect(
      "from",
      [
        ["", [["", "Copy settings…"]]],
        ["Ready-made", [["team", "A robot with a shooter (by FTC 23511)"]]],
        ["Configurations in your project", this.configs.map((c) => [c.path, c.name] as [string, string])],
        [
          "Files",
          [
            ["xml", "A configuration file (.xml)…"],
            ["setup", "A saved setup (.json)…"]
          ]
        ],
        ["Blank", [["empty", "An empty robot"]]]
      ],
      ""
    );
    side.custom.querySelectorAll("input").forEach((input) => {
      if (document.activeElement !== input) input.value = String(this.config.start[input.name as keyof StartPose]);
    });
    const look = (name: string) => name.replace(/^Robot_/, "").replaceAll("_", " ");
    const robots = robotChoices().map(({ name }) => [name, look(name)] as [string, string]);
    this.fillSelect("cad", [["", robots]], this.model()?.name ?? "");
  }

  /** Under the Driver Station's buttons: what to do first, or how the match is going. */
  private showWhy(first: string) {
    const text = first || (this.config.playing === "single" ? "" : this.matchNote());
    if (this.el.why.textContent === text) return;
    this.el.why.textContent = text;
    this.el.why.hidden = text === "";
  }

  /** The robot on the Hardware page isn't the one the code is for: take it over from the project. */
  private showOffer() {
    const missing = missingDevice(this.crash() ?? "");
    const files = this.configs.slice(0, 3);
    const box = this.el.offer;
    // (First things first: a mistake in the code, or the match)
    const later = this.busy() || this.status.s === "error" || this.crash() !== null;
    const hidden = missing === null && (this.config.ownHardware || files.length === 0 || later);
    const key = [missing, hidden, ...files.map((c) => c.path)].join();
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.hidden = hidden;
    const button = (text: string, action: () => void, kind = "") => {
      const element = document.createElement("button");
      element.type = "button";
      element.className = kind;
      element.textContent = text;
      element.addEventListener("click", action);
      return element;
    };
    const text = document.createElement("div");
    text.textContent =
      (missing === null
        ? "The Hardware page has a ready-made robot. Is yours in your project's configuration?"
        : 'Your code asks for "' + missing + "\", which isn't on the Hardware page.") +
      (missing !== null && files.length > 0
        ? " Take the ports from your project's configuration, or add it there."
        : "");
    const row = document.createElement("div");
    row.className = "buttons";
    row.append(
      ...files.map((c) => button("Use " + c.name, () => this.post({ t: "readConfig", path: c.path }))),
      missing === null
        ? button(
            "Keep this one",
            () => {
              this.config.ownHardware = true;
              this.save();
              this.refreshSide();
            },
            "quiet"
          )
        : button("Open the Hardware page", () => {
            this.page = "hardware";
            this.refreshSide();
          })
    );
    box.replaceChildren(text, row);
  }

  /** What an OpMode ended with, until another one starts or the code is built again (null = it went well). */
  private crash(): string | null {
    return this.status.s === "ready" ? this.opState?.error ?? null : null;
  }

  private statusText(): string {
    if (this.buildDue && this.busy()) return "Your code changed. It builds when this OpMode ends.";
    if (this.crash() !== null) return this.opState!.name + " stopped with an error";
    if (COLORS_OF[this.status.s] !== "busy") return this.status.text;
    const seconds = Math.floor((Date.now() - this.busySince) / 1000);
    return this.status.text + (seconds < 3 ? "" : " " + seconds + " s");
  }

  /** The models on this computer changed, or another robot was chosen. */
  newAssets() {
    this.relink();
    this.hardware.build();
    this.refreshSide();
  }

  // -------------------------------------------------------------------------------------------- Every frame

  /** @param time When this frame is (the page's clock, ms). */
  render(time: number) {
    const now = Date.now();
    if (this.page === "angles") this.angles.update(this.config.setup, this.view, this.busy());
    if (now - this.lastSlowMs > SLOW_MS) {
      this.lastSlowMs = now;
      if (this.view !== null && this.page === "hardware") this.hardware.update(this.view);
      if (this.page === "log") this.log.draw();
      if (this.view !== null)
        this.spotsPanel.update(
          fieldNow(this.view, this.config.setup, this.alliance()).robot,
          this.alliance(),
          !this.busy()
        );
      this.field.showSpots(this.spotsPanel.spots());
      if (this.match.isOn()) this.showWhy("");
      if (COLORS_OF[this.status.s] === "busy") this.el.status.textContent = this.statusText();
      showNotes(this.el.referee, this.referee.getNotes());
      const unready = this.notReady() ?? (this.config.matchAuto === "" ? "Choose an autonomous under Match." : "");
      this.repeatPanel.refresh(this.busy() && !this.repeat.isOn() ? "Stop the OpMode first." : unready);
      this.extras.refresh();
    }
    const next = this.config.playing === "single" ? this.ops.find((o) => o.cls === this.config.opMode) : undefined;
    const waiting = this.skipsAuto() ? { auto: null, teleop: TELEOP_SECONDS, minute: 60 }[this.config.from] : null;
    const score = this.runScore.toLiveScore(next?.auto ?? null, this.match.secondsLeft() ?? waiting);
    const shown = this.extras.shown(this.smooth.at(time / 1000));
    const ghost = this.extras.ghostNow(this.clock);
    this.field.hold(this.busy() || this.atMenu); // (The menu's scene says nothing about how fast the field is)
    this.field.render(
      shown,
      this.model(),
      this.config.setup,
      this.extras.isReplaying() ? null : score,
      this.hud(),
      ghost
    );
  }

  /** The readouts over the field. */
  private hud(): Hud {
    const v = this.view;
    if (this.extras.isReplaying()) return { pads: [], opMode: null, chips: ["Replay"], warnings: [], telemetry: "" };
    const chips: string[] = [];
    const warnings: string[] = [];
    if (v !== null) {
      chips.push(Math.hypot(v.speed[0], v.speed[1]).toFixed(2) + " m/s");
      chips.push(v.volts.toFixed(1) + " V, " + v.amps.toFixed(0) + " A");
      if (this.config.setup.balls.enabled) {
        chips.push("Holding " + v.holding);
        chips.push("Scored " + v.scored + " of " + v.fired);
        if (v.exitSpeed > 0) chips.push("Last shot " + v.exitSpeed.toFixed(1) + " m/s");
      }
      if (v.tags !== null)
        chips.push(v.tags.length === 0 ? "Limelight sees no tag" : "Limelight sees " + v.tags.join(", "));
      if (v.brownout) warnings.push("Brownout: the battery dropped too low and the hub cut its motors.");
      const stalled = Object.entries(v.motors).filter(
        ([, m]) => Math.abs(m[0]) > 0.25 && Math.abs(m[2]) < 3 && m[1] > 2
      );
      if (stalled.length > 0) warnings.push("Stalled: " + stalled.map(([name]) => name).join(", "));
    }
    if (this.opState?.error) warnings.push("Your code stopped: " + this.opState.error);
    const seconds = this.runStart === null ? 0 : this.clock - this.runStart;
    if (this.config.playing === "single" && this.opState?.state === "running" && seconds > TELEOP_SECONDS)
      warnings.push("A match's TeleOp would be over (2:00).");
    const call = this.referee.latest(this.clock);
    if (call !== null) warnings.push("Referee, " + call.rule + ": " + call.text);
    return {
      pads: this.pads,
      opMode: this.opState === null ? null : { name: this.opState.name, state: this.opState.state, seconds },
      chips,
      warnings,
      // The panel shows it too, unless it is folded away
      telemetry: document.body.classList.contains("no-panel") ? this.el.telemetry.textContent ?? "" : ""
    };
  }
}
