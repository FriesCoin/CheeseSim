// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Runs the Drive Sim: builds the team's robot project with its own Gradle, starts its compiled code in a Java process
 * (simRuntime/, the real FTC SDK on emulated hubs), and steps the simulated robot (RobotSim) in real time between the two.
 * Plain Node, no Electron: robotSimProcess.ts runs it inside the app and test/robotsim runs it from the command line.
 */

import { ChildProcess, spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import readline from "readline";
import { CodeLine, crashLine } from "../../shared/codeErrors";
import type { FromSim, ToSim } from "../../shared/physics/robotsim/messages";
import { RobotSetup, mergeSetup, writeRobotConfig } from "../../shared/physics/robotsim/RobotSetup";
import { HubOutput, RobotSim, RobotSimView } from "../../shared/physics/robotsim/RobotSim";
import BuildCache, { fingerprint } from "./buildCache";

/** A folder with a JDK's java and javac: Android Studio's own first (every FTC team has it), then JAVA_HOME, then the usual places. */
export function findJava(): string | null {
  const home = os.homedir();
  const { ProgramFiles, LOCALAPPDATA, JAVA_HOME } = process.env;
  const studios: string[] = [];
  const others = children(path.join(home, ".jdks")); // What Android Studio downloads by itself
  if (process.platform === "darwin") {
    const toolbox = path.join(home, "Library", "Application Support", "JetBrains", "Toolbox", "apps", "AndroidStudio");
    for (const apps of ["/Applications", path.join(home, "Applications"), ...toolboxVersions(toolbox)])
      studios.push(...androidStudios(apps).map((app) => path.join(app, "Contents", "jbr", "Contents", "Home")));
    others.push(...children("/Library/Java/JavaVirtualMachines"));
    others.push(...others.map((jdk) => path.join(jdk, "Contents", "Home")));
  } else if (process.platform === "win32") {
    for (const base of [ProgramFiles, LOCALAPPDATA && path.join(LOCALAPPDATA, "Programs")]) {
      if (!base) continue;
      for (const folder of [path.join(base, "Android"), base]) studios.push(...androidStudios(folder));
      for (const vendor of ["Java", "Eclipse Adoptium", "Microsoft"]) others.push(...children(path.join(base, vendor)));
    }
    if (LOCALAPPDATA)
      studios.push(...toolboxVersions(path.join(LOCALAPPDATA, "JetBrains", "Toolbox", "apps", "AndroidStudio")));
    studios.forEach((studio, i) => (studios[i] = path.join(studio, "jbr")));
  } else {
    for (const folder of ["/opt", "/usr/local", home])
      studios.push(...androidStudios(folder).map((studio) => path.join(studio, "jbr")));
    studios.push("/snap/android-studio/current/jbr");
    others.push(...children("/usr/lib/jvm"));
  }
  return (
    [...studios, ...(JAVA_HOME ? [JAVA_HOME] : []), ...others].find(
      (dir) => fs.existsSync(tool(dir, "javac")) && javaVersion(dir) >= 17
    ) ?? null
  );
}

/** Every Android Studio in a folder: the plain one first, then "Android Studio Preview", "Android Studio 2", ... */
export function androidStudios(folder: string): string[] {
  return children(folder)
    .filter((app) => /^android[ -]studio/i.test(path.basename(app)))
    .sort((a, b) => a.length - b.length || (a < b ? 1 : -1));
}

/** Where JetBrains Toolbox puts it: a folder for each channel, and in it one for each version. */
function toolboxVersions(folder: string): string[] {
  return children(folder).flatMap(children).reverse();
}

function children(dir: string): string[] {
  try {
    return fs.readdirSync(dir).map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

function tool(java: string, name: string): string {
  return path.join(java, "bin", process.platform === "win32" ? name + ".exe" : name);
}

function javaVersion(java: string): number {
  try {
    const release = fs.readFileSync(path.join(java, "release"), "utf-8");
    return Number(/JAVA_VERSION="(\d+)/.exec(release)?.[1] ?? 0);
  } catch {
    return 0;
  }
}

/** Exit code of the Java side: FTC Dashboard couldn't start (Runner.startWithoutDashboard). */
const NO_DASHBOARD = 5;

const movedText = (folder: string) => "Your robot project isn't in " + folder + " anymore. Choose where it is now.";

/** Finds the FTC project at (or just above) a folder, its app module and the robot configurations in it. */
export function readProject(folder: string): {
  root: string;
  module: string;
  configs: { name: string; path: string }[];
} {
  if (!fs.existsSync(folder)) throw new Error(movedText(folder));
  let root = folder;
  while (!fs.existsSync(path.join(root, "gradlew"))) {
    const up = path.dirname(root);
    if (up === root)
      throw new Error(
        "That folder isn't an FTC robot project (there is no gradlew file in it). Pick the folder you open in Android Studio."
      );
    root = up;
  }
  const isApp = (name: string) => {
    for (const file of ["build.gradle", "build.gradle.kts"]) {
      const at = path.join(root, name, file);
      if (!fs.existsSync(at)) continue;
      const text = fs.readFileSync(at, "utf-8");
      return /com\.android\.application|build\.common\.gradle/.test(text);
    }
    return false;
  };
  const modules = ["TeamCode", ...fs.readdirSync(root).filter((name) => name !== "TeamCode")].filter(isApp);
  if (modules.length === 0) throw new Error("Couldn't find the TeamCode module in " + path.basename(root) + ".");
  const xml = path.join(root, modules[0], "src", "main", "res", "xml");
  const configs = children(xml)
    .filter((file) => file.endsWith(".xml") && /<Robot[\s>]/.test(fs.readFileSync(file, "utf-8")))
    .map((file) => ({ name: path.basename(file, ".xml"), path: file }));
  return { root, module: modules[0], configs };
}

const PAD_EFFECTS = new Set(["rumble", "led"]);
/** Saves closer together than this are one (ms). */
const SAVE_PAUSE_MS = 700;

export class RobotSimHost {
  private sim: RobotSim | null = null;
  private setup: RobotSetup = mergeSetup(null);
  private start = { x: 0, y: 0, headingDeg: 0 };
  private others: Extract<ToSim, { t: "others" }> | null = null;
  private project: ReturnType<typeof readProject> | null = null;
  private classpath: string[] = [];
  private runtime: string | null = null;
  private java: ChildProcess | null = null;
  private busy: ChildProcess | null = null;
  /** Goes up whenever a build or run is replaced, so an old one's late messages are dropped. */
  private run = 0;
  private clock: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private lastSensors = 0;
  private lastView = 0;
  private outputs: HubOutput[] | null = null;
  private opMode: { cls: string; name: string } | null = null;
  private stuck = false;
  private watcher: fs.FSWatcher | null = null;
  private cache: BuildCache | null = null;

  /**
   * @param runtimeDir the simRuntime folder (real files: javac reads them)
   * @param cacheDir a folder of our own for compiled classes and the simulated robot's storage
   * @param javaHome the folder of its Java (the tests bring their own)
   */
  constructor(
    private runtimeDir: string,
    private cacheDir: string,
    private send: (message: FromSim) => void,
    private javaHome: () => string | null = findJava
  ) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  handle(m: ToSim) {
    switch (m.t) {
      case "project":
        this.openProject(m.folder);
        break;
      case "readConfig":
        try {
          this.send({ t: "config", name: path.basename(m.path, ".xml"), xml: fs.readFileSync(m.path, "utf-8") });
        } catch (error) {
          this.status("error", "Couldn't read that configuration", String(error));
        }
        break;
      case "setup":
        this.applySetup(mergeSetup(m.setup), m.start);
        break;
      case "build":
        this.build();
        break;
      case "init":
        this.opMode = { cls: m.cls, name: m.name };
        this.toJava({ t: "init", cls: m.cls, name: m.name });
        break;
      case "start":
      case "stop":
        this.toJava({ t: m.t });
        break;
      case "pad":
        this.toJava(m);
        break;
      case "jog":
        this.sim?.jog(m.device, m.value);
        break;
      case "others":
        this.others = m;
        this.sim?.setOthers(m.me, m.plan);
        break;
      case "phase":
        this.sim?.setPhase(m.phase, m.left);
        break;
      case "used":
        this.sim?.setBatteryUsed(m.share);
        break;
      case "nectar":
        this.sim?.world.enterNectar(m.alliance, m.spot);
        break;
      case "newMatch":
        this.sim?.newMatch(m.played);
        break;
      case "refill":
        this.sim?.refill();
        break;
      case "place":
        this.start = m.start;
        this.sim?.placeRobot(m.start);
        break;
      case "run":
        if (m.on) this.startClock();
        else this.stopClock();
        break;
    }
  }

  /** Says when the project's code is saved, once a burst of saves is over (editors write a file more than once). */
  private watchCode(folder: string) {
    this.watcher?.close();
    this.watcher = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      this.watcher = fs.watch(folder, { recursive: true }, (_, file) => {
        if (file === null || !/\.(java|kt|xml)$/.test(String(file))) return;
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => this.send({ t: "saved" }), SAVE_PAUSE_MS);
      });
      this.watcher.on("error", () => this.watcher?.close());
    } catch {
      // Can't be watched (a network drive, say): Build still works
    }
  }

  dispose() {
    this.watcher?.close();
    this.stopClock();
    this.stopJava();
    this.stopBuild();
  }

  private stopBuild() {
    const child = this.busy;
    this.busy = null;
    if (child === null) return;
    // On Windows the child is a shell: end what it started too
    if (process.platform === "win32" && child.pid !== undefined) {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on(
        "error",
        () => child.kill()
      );
    } else child.kill();
  }

  private status(s: Extract<FromSim, { t: "status" }>["s"], text: string, detail?: string) {
    this.send({ t: "status", s, text, detail });
  }

  // ------------------------------------------------------------------------------------------ Project and build

  private openProject(folder: string) {
    try {
      this.project = readProject(folder);
    } catch (error) {
      this.project = null;
      this.status("error", error instanceof Error ? error.message : String(error));
      return;
    }
    this.classpath = [];
    this.watchCode(path.join(this.project.root, this.project.module, "src"));
    this.send({
      t: "project",
      folder: this.project.root,
      name: path.basename(this.project.root),
      configs: this.project.configs
    });
  }

  /** Builds the project, compiles the simulator's Java side against its SDK if needed, and loads the code. */
  async build() {
    if (this.project === null) {
      this.status("error", "Choose your robot project first");
      return;
    }
    if (!fs.existsSync(this.project.root)) {
      this.status("error", movedText(this.project.root));
      return;
    }
    const java = this.javaHome();
    if (java === null) {
      this.status(
        "error",
        "Android Studio wasn't found. The Drive Sim uses the Java that comes with it to build and run your code: install Android Studio and try again."
      );
      return;
    }
    this.stopJava();
    this.stopBuild();
    const run = ++this.run;
    const init = path.join(this.runtimeDir, "cheesesim.init.gradle");
    const cache = (this.cache = new BuildCache(this.cacheDir, this.project.root));
    try {
      this.status("building", "Building your robot code…");
      // Taken before the build: code saved while it runs is built again
      const key = fingerprint(this.project.root, init);
      const same = cache.get(key);
      if (same !== null) {
        this.classpath = same;
        this.runtime = await this.compileRuntime(java, run);
        if (run === this.run && this.runtime !== null) this.launch(java);
        return;
      }
      const windows = process.platform === "win32";
      const script = path.join(this.project.root, windows ? "gradlew.bat" : "gradlew");
      const args = [
        "--init-script",
        init,
        "--console=plain",
        "--no-configuration-cache",
        "-Dorg.gradle.daemon.idletimeout=600000",
        ":" + this.project.module + ":cheeseSimClasspath"
      ];
      // .bat files need a shell; quote anything it could trip over (spaces, "&" or "(" in a folder name)
      const quoted = windows ? args.map((a) => (/^[\w:.=-]+$/.test(a) ? a : '"' + a + '"')) : args;
      const gradle = await this.exec(
        windows ? '"' + script + '"' : "/bin/sh",
        windows ? quoted : [script, ...args],
        this.project.root,
        { ...process.env, JAVA_HOME: java },
        windows,
        (line) => {
          const text = buildStep(line);
          if (text !== null && run === this.run) this.status("building", text);
        }
      );
      if (run !== this.run) return;
      if (gradle.code !== 0 || !gradle.out.includes("SSCP DONE")) {
        this.status(
          "error",
          "Your robot code didn't build. Fix the error below (Android Studio shows the same one) and press Build again.",
          buildError(gradle.err + "\n" + gradle.out)
        );
        return;
      }
      this.classpath = gradle.out
        .split(/\r?\n/)
        // Windows can put other text in front of the first line
        .map((line) => line.slice(Math.max(0, line.indexOf("SSCP "))))
        .filter((line) => line.startsWith("SSCP ") && line !== "SSCP DONE")
        .map((line) => decodeURIComponent(line.slice(5).replace(/\+/g, " ")));
      cache.set(key, this.classpath);
      this.runtime = await this.compileRuntime(java, run);
      if (run !== this.run || this.runtime === null) return;
      this.launch(java);
    } catch (error) {
      if (run === this.run) this.status("error", "Couldn't build the robot code", String(error));
    }
  }

  private exec(
    command: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv,
    shell = false,
    onLine: (line: string) => void = () => {}
  ) {
    return new Promise<{ code: number; out: string; err: string }>((resolve, reject) => {
      const child = spawn(command, args, { cwd, env, shell, windowsHide: true });
      this.busy = child;
      let out = "";
      let err = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      readline.createInterface({ input: child.stdout }).on("line", onLine);
      child.on("error", reject);
      child.on("close", (code) => {
        if (this.busy === child) this.busy = null;
        resolve({ code: code ?? -1, out, err });
      });
    });
  }

  private paths(...keys: string[]): string[] {
    return keys.flatMap((key) =>
      this.classpath.filter((line) => line.startsWith(key + " ")).map((line) => line.slice(key.length + 1))
    );
  }

  /** The emulated hubs, compiled against the project's own FTC SDK (kept until either changes). */
  private async compileRuntime(java: string, run: number): Promise<string | null> {
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(path.join(dir, entry.name));
        else if (entry.name.endsWith(".java")) sources.push(path.join(dir, entry.name));
      }
    };
    walk(path.join(this.runtimeDir, "java"));
    sources.sort();
    // The real org.json has to come before android.jar's empty one
    const classpath = this.paths("EXTRA", "JAR", "BOOT");
    const hash = crypto.createHash("sha256");
    for (const file of sources) hash.update(fs.readFileSync(file));
    hash.update(classpath.join("\n") + javaVersion(java));
    const out = path.join(this.cacheDir, "runtime-" + hash.digest("hex").slice(0, 16));
    if (fs.existsSync(path.join(out, "done"))) return out;

    this.status("building", "Setting up the simulated hubs for your FTC SDK (first time only)…");
    for (const old of children(this.cacheDir)) {
      if (path.basename(old).startsWith("runtime-")) fs.rmSync(old, { recursive: true, force: true });
    }
    fs.mkdirSync(out, { recursive: true });
    // In a file: Windows command lines are too short for this
    const quote = (s: string) => '"' + s.replace(/\\/g, "/") + '"';
    const argsFile = path.join(this.cacheDir, "javac.args");
    fs.writeFileSync(
      argsFile,
      [
        "-nowarn",
        "-proc:none",
        "-encoding",
        "UTF-8",
        "-d",
        quote(out),
        "-cp",
        quote(classpath.join(path.delimiter)),
        ...sources.map(quote)
      ].join("\n")
    );
    const result = await this.exec(
      tool(java, "javac"),
      ["-J-Dfile.encoding=UTF-8", "@" + argsFile],
      this.cacheDir,
      process.env
    );
    if (run !== this.run) return null;
    if (result.code !== 0) {
      fs.rmSync(out, { recursive: true, force: true });
      this.status(
        "error",
        "The Drive Sim doesn't work with this project's FTC SDK version.",
        result.err.slice(0, 4000)
      );
      return null;
    }
    fs.writeFileSync(path.join(out, "done"), "");
    return out;
  }

  // ------------------------------------------------------------------------------------------ The robot code's process

  private launch(java: string, dashboard = true) {
    const run = this.run;
    this.status("starting", "Starting your robot code…");
    if (this.sim === null) this.applySetup(this.setup, this.start);
    const storage = path.join(this.cacheDir, "robot-storage");
    fs.mkdirSync(storage, { recursive: true });
    const config = path.join(this.cacheDir, "robot-config.xml");
    fs.writeFileSync(config, writeRobotConfig(this.setup));
    const options = path.join(this.cacheDir, "options.json");
    const imuMount: Record<string, { logo: string; usb: string }> = {};
    for (const s of this.setup.sensors) if (s.kind === "imu") imuMount[s.device] = { logo: s.logo, usb: s.usb };
    fs.writeFileSync(options, JSON.stringify({ hubs: this.setup.hubs.map((h) => h.address), imuMount }));
    const args = path.join(this.cacheDir, "run.args");
    fs.writeFileSync(
      args,
      [
        ...this.classpath,
        "RT " + this.runtime + path.sep,
        "STORAGE " + storage,
        "CONFIG " + config,
        "OPTIONS " + options,
        ...(dashboard ? [] : ["NO_DASHBOARD 1"])
      ].join("\n") + "\n"
    );
    const asm = this.paths("EXTRA").find((file) => path.basename(file).startsWith("asm-")) ?? "";
    // The simple garbage collector and compiler: robot code is small, and the others keep several cores busy while it starts
    const flags = ["-Djava.awt.headless=true", "-Xmx1g", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1"];
    if (javaVersion(java) >= 23) flags.push("--sun-misc-unsafe-memory-access=allow");
    const child = spawn(
      tool(java, "java"),
      [...flags, "-cp", [this.runtime, asm].join(path.delimiter), "org.cheesesim.sim.boot.Boot", args],
      { cwd: storage, windowsHide: true }
    );
    this.java = child;
    let errors = "";
    /** Why it ended itself. */
    let fatal: string | null = null;
    child.stdin!.on("error", () => {});
    child.stderr!.on("data", (d) => (errors = (errors + d).slice(-4000)));
    child.on("error", (error) => this.status("error", "Couldn't start Java", String(error)));
    readline.createInterface({ input: child.stdout! }).on("line", (line) => {
      if (run !== this.run || this.java !== child) return;
      if (line === "k") return this.tick(); // Only to wake us up (WireClock.java)
      let m: any;
      try {
        m = JSON.parse(line);
      } catch {
        return;
      }
      if (m.t === "out") {
        this.outputs = m.h;
        this.sim?.setOutputs(m.h);
      } else if (m.t === "hello") {
        this.toJava(this.sim!.sensors());
      } else if (m.t === "ready") {
        this.send({ t: "ready", ops: m.ops, devices: m.devices });
        this.status("ready", "Robot code loaded");
      } else if (m.t === "fatal") {
        fatal = m.s as string;
        this.stuck = child.exitCode === 3 || m.stack === undefined;
        this.status("error", m.s, m.stack);
        this.cache?.forget();
      } else if (m.t === "state" && m.stack !== undefined) {
        this.send({ ...m, at: this.crashedAt(m.stack) });
      } else if (m.t === "state" || m.t === "tel" || m.t === "log" || m.t === "dash" || PAD_EFFECTS.has(m.t)) {
        this.send(m);
      }
    });
    child.on("exit", (code) => {
      if (this.java !== child) return;
      this.java = null;
      this.outputs = null;
      this.sim?.setOutputs(null);
      this.send({ t: "dash", list: [] });
      if (code === NO_DASHBOARD) return this.launch(java, false);
      // A stuck OpMode's reason goes with it: the code is loaded again right away, and that is all the status would say
      const err = this.stuck && fatal !== null ? fatal : undefined;
      this.send({ t: "state", s: "stopped", name: this.opMode?.name ?? "", err });
      if (fatal === null) this.status("error", "The robot code's process stopped (code " + code + ").", errors);
      else if (this.stuck) {
        // What the Robot Controller app does after a stuck OpMode: it restarts
        this.stuck = false;
        const again = this.run;
        setTimeout(() => {
          if (again === this.run && this.java === null) this.launch(java);
        }, 1500);
      }
    });
    this.startClock();
  }

  /** Where the team's code crashed, with the file's whole path if it is in the project. */
  private crashedAt(stack: string): CodeLine | undefined {
    const line = crashLine(stack);
    if (line === null || this.project === null) return undefined;
    const src = path.join(this.project.root, this.project.module, "src");
    try {
      const found = fs
        .readdirSync(src, { recursive: true, encoding: "utf-8" })
        .find((f) => path.basename(f) === line.file);
      return found === undefined ? line : { file: path.join(src, found), line: line.line };
    } catch {
      return line; // The project was moved since the code was loaded
    }
  }

  private toJava(m: object) {
    if (this.java?.stdin?.writable) this.java.stdin.write(JSON.stringify(m) + "\n");
  }

  private stopJava() {
    const child = this.java;
    this.run++;
    this.java = null;
    this.outputs = null;
    this.sim?.setOutputs(null);
    if (child === null) return;
    this.send({ t: "dash", list: [] });
    child.stdin?.end();
    setTimeout(() => child.kill(), 1000);
  }

  // ------------------------------------------------------------------------------------------ The clock

  private applySetup(setup: RobotSetup, start: { x: number; y: number; headingDeg: number }) {
    this.setup = setup;
    this.start = start;
    this.sim = new RobotSim(setup, start, Date.now() & 0x7fffffff);
    this.sim.setOutputs(this.outputs);
    if (this.others !== null) this.sim.setOthers(this.others.me, this.others.plan);
  }

  private startClock() {
    if (this.clock !== null) return;
    this.last = performance.now();
    this.clock = setInterval(() => this.tick(), 2);
  }

  private stopClock() {
    if (this.clock !== null) clearInterval(this.clock);
    this.clock = null;
  }

  private tick() {
    const sim = this.sim;
    if (sim === null) return;
    const now = performance.now();
    // Real time. After a stall (computer asleep, heavy load) the robot waits rather than jumping ahead
    const step = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    sim.advance(step);
    const burst = sim.burstNote();
    if (burst !== null) this.send({ t: "log", lv: 4, tag: "Shooter", s: burst });
    if (this.java !== null && now - this.lastSensors >= 3.5) {
      this.lastSensors = now;
      this.toJava(sim.sensors());
      const limelight = sim.limelightAnswer();
      if (limelight !== null) this.toJava({ t: "ll", r: limelight });
    }
    if (now - this.lastView >= 15) {
      this.lastView = now;
      const view: RobotSimView = sim.view();
      this.send({ t: "view", v: view });
    }
  }
}

/** What a line of Gradle's means for someone waiting (null = nothing). */
function buildStep(line: string): string | null {
  if (/^Downloading |^Download https?:/.test(line)) return "Downloading what your project needs (first time only)…";
  if (/^> Task .*compile\w*(Java|Kotlin)/.test(line)) return "Compiling your robot code…";
  if (/^> (Task|Configure)/.test(line)) return "Building your robot code…";
  return null;
}

/** The useful part of a failed Gradle build: javac's errors, or Gradle's "What went wrong". */
function buildError(text: string): string {
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((line) => /error:|^e: /.test(line));
  if (first >= 0) return lines.slice(first, first + 40).join("\n");
  const wrong = lines.findIndex((line) => line.includes("What went wrong"));
  return lines.slice(Math.max(0, wrong), Math.max(0, wrong) + 40).join("\n");
}
