// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The Drive Sim's Hardware page: what is plugged in, which motor turns what through which gears, encoders, sensors, the balls'
 * way through the robot, weight and battery (RobotSetup.ts). It says how the robot is built, never what it does.
 */

import { FEED } from "../shared/physics/RobotConstants";
import { ENCODERS, MOTORS, MotorSpec, ODOMETRY_PODS, SERVOS, ServoSpec } from "../shared/physics/robotsim/MotorCatalog";
import {
  DEVICE_TAGS,
  DevicePort,
  EncoderWire,
  MECHANISM_KINDS,
  Mechanism,
  MechanismDrive,
  MechanismKind,
  RobotSetup,
  Sensor,
  SensorKind,
  deviceClass,
  makeDevice,
  makeDrive,
  makeEncoderWire,
  makeMechanism,
  makeSensor,
  motorSpec,
  podTicksPerInch,
  sensorKindFor,
  servoSpec,
  setupProblems
} from "../shared/physics/robotsim/RobotSetup";
import type { RobotSimView } from "../shared/physics/robotsim/RobotSim";
import { addSensors, removeMissing, setupQuestions, unusedDevices } from "../shared/physics/robotsim/setupQuestions";

type Option = [value: string | number | boolean, label: string];

const SENSOR_LABELS: Record<SensorKind, string> = {
  absoluteEncoder: "Absolute encoder (analog)",
  limit: "Limit / magnetic switch",
  beam: "Beam break on the ball path",
  distance: "Distance sensor",
  color: "Color sensor on the ball path",
  imu: "IMU",
  odometry: "Odometry computer (Pinpoint, OctoQuad)",
  otos: "SparkFun OTOS",
  camera: "Camera"
};

/** ...in a few words, for the closed row. */
const SENSOR_NAMES: Record<SensorKind, string> = {
  absoluteEncoder: "absolute encoder",
  limit: "switch",
  beam: "beam break",
  distance: "distance sensor",
  color: "color sensor",
  imu: "IMU",
  odometry: "odometry",
  otos: "odometry (OTOS)",
  camera: "camera"
};

const AXES: Option[] = [
  ["x", "x (forward)"],
  ["y", "y (left)"],
  ["z", "z (up)"]
];
/** Makers list torque in kg·cm. */
const KGCM = 0.0980665;
const RADPS_PER_RPM = (2 * Math.PI) / 60;

const FACES: Option[] = ["UP", "DOWN", "FORWARD", "BACKWARD", "LEFT", "RIGHT"].map((f) => [f, f.toLowerCase()]);

export interface HardwareHost {
  setup(): RobotSetup;
  /** Another robot takes this one's place. */
  use(setup: RobotSetup): void;
  /** A value changed (saved, and sent to the sim a moment later). */
  changed(): void;
  jog(device: string, value: number | null): void;
  /** Moving parts of the chosen CAD, by component number. */
  parts(): string[];
  editParts(): void;
}

/** Mechanisms to choose from: one that is gone has only its id left, which says nothing. */
type PartOptions = Option[] & { ofParts?: true };
type GroupOptions = {
  note?: string;
  /** What the closed row says beside or under the name. */
  detail?: string | (() => string);
  /** It is still to be filled in. */
  todo?: boolean;
  /** More words it is found by. */
  words?: string;
};

/** The way back after "Remove". */
const UNDO = "undo";
/** A press that lasts longer than this isn't waited for (ms). */
const LONGEST_PRESS = 2000;

export default class RobotHardwarePanel {
  /** Groups left open, so a rebuild doesn't close what you're working on. */
  private open = new Set<string>();
  private readouts: { element: HTMLElement; read: (v: RobotSimView) => string }[] = [];
  /** Lines worked out from the numbers on the page. */
  private results: (() => void)[] = [];

  /** The page that scrolls, its search field, and what is under it. Only what is in the last two is built anew. */
  private page: HTMLElement;
  private finder: HTMLInputElement;
  private nothing = document.createElement("div");
  private problems = document.createElement("div");
  private form = document.createElement("div");

  /** Every device, part... has a name of its own here, whatever it is called on the page. */
  private ids = new WeakMap<object, string>();
  private lastId = 0;
  private keys = new Set<string>();
  /** What to go to once the page is built (a control's key), and what was used last. */
  private goTo = "";
  private used = "";

  /** The robot the page is about, and the one whose place it took. */
  private shown: RobotSetup | null = null;
  private before: RobotSetup | null = null;
  private removed: { list: unknown[]; item: unknown; at: number; name: string } | null = null;

  /** What the mouse is pressed on. */
  private pressed: EventTarget | null = null;
  private due: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private root: HTMLElement,
    private host: HardwareHost
  ) {
    this.page = root.closest<HTMLElement>(".page")!;
    this.finder = this.page.querySelector<HTMLInputElement>('[data-el="finder"]')!;
    this.nothing.className = "note";
    this.problems.className = "problems";
    this.form.className = "setup-form";
    root.append(this.problems, this.nothing, this.form);

    this.finder.addEventListener("input", () => this.search());
    this.finder.addEventListener("keydown", (event) => {
      if (event.key === "Enter") this.openFirst();
      else if (event.key === "Escape" && this.finder.value !== "") {
        this.finder.value = "";
        this.search();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    });
    this.form.addEventListener("focusin", (event) => (this.used = (event.target as HTMLElement).dataset.key ?? ""));
    window.addEventListener("pointerdown", (event) => (this.pressed = event.target), true);
    for (const type of ["pointerup", "pointercancel"])
      window.addEventListener(type, () => setTimeout(() => (this.pressed = null)), true);
  }

  /** Live positions, speeds and currents beside each part. */
  update(view: RobotSimView) {
    for (const { element, read } of this.readouts) {
      const text = read(view);
      if (element.textContent !== text) element.textContent = text;
    }
  }

  private changed(rebuild = false) {
    this.host.changed();
    this.before = null;
    if (rebuild) return this.buildSoon(Date.now());
    this.keepPlace(() => {
      this.showProblems();
      for (const show of this.results) show();
    });
  }

  /** Builds the page anew once the key or the click that ended your typing has reached what it was meant for. */
  private buildSoon(since: number) {
    if (this.due !== null) clearTimeout(this.due);
    this.due = setTimeout(
      () => {
        this.due = null;
        const held = this.pressed !== null && !(this.pressed instanceof HTMLSelectElement);
        if (held && Date.now() - since < LONGEST_PRESS) this.buildSoon(since);
        else this.build();
      },
      Math.min(30, Date.now() - since)
    );
  }

  private showProblems() {
    const setup = this.host.setup();
    const list = setupProblems(setup, true);
    const { turnedBy, models, sensors } = setupQuestions(setup);
    const count = list.length + turnedBy.length + models.length + sensors.length;
    const box = this.problems;
    box.replaceChildren();
    const title = document.createElement("b");
    title.textContent = count === 0 ? "✓ Everything is connected" : "Still to do (" + count + ")";
    box.appendChild(title);
    box.classList.toggle("ok", count === 0);
    let asked = 0;
    /** A list to choose an answer from. */
    const ask = (label: string, options: Option[], help: string, answered: (answer: string) => void) => {
      const on = { answer: "" };
      const input = this.select(box, label, on, "answer", [["", "choose…"], ...options], help);
      input.dataset.key = "ask" + asked++; // The next question takes this one's place
      input.addEventListener("change", () => {
        if (on.answer === "") return;
        answered(on.answer);
        this.changed(true);
      });
    };

    if (this.before !== null) {
      const old = this.before;
      this.note(box, "This robot took the place of the one you had.");
      this.buttons(box, [
        "Bring the old one back",
        "With everything that was set up on it",
        () => {
          this.host.use(old);
          this.before = null;
          this.showProblems();
        }
      ]);
    }
    if (turnedBy.length > 0) {
      this.note(box, "What turns these on your robot?");
      const free = unusedDevices(setup).map((d) => [d.name, d.name] as Option);
      for (const { label, drive } of turnedBy) {
        ask(label, free, "It was " + drive.device + " before", (name) => (drive.device = name));
      }
      this.buttons(box, [
        "My robot doesn't have " + (turnedBy.length > 1 ? "these" : "this"),
        "Removes what is in this list from the robot",
        () => {
          removeMissing(setup);
          this.changed(true);
        }
      ]);
    }
    if (models.length > 0) {
      this.note(box, "Which model are these? They don't turn until you say.");
      for (const { label, kind, devices } of models) {
        const specs: (MotorSpec | ServoSpec)[] = kind === "motor" ? MOTORS : SERVOS;
        ask(
          label,
          specs.map((m) => [m.id, m.name]),
          devices.map((d) => d.name).join(", "),
          (model) => devices.forEach((d) => Object.assign(d, { model, spec: null }))
        );
      }
    }
    if (sensors.length > 0) {
      this.note(box, "Your code can't read these yet: " + sensors.map((d) => d.name).join(", ") + ".");
      this.buttons(box, [
        "Set " + (sensors.length > 1 ? "them" : "it") + " up",
        "Gives them the usual settings. Check where they are on your robot under Sensors",
        () => {
          addSensors(setup);
          this.open.add("sensors");
          this.changed(true);
        }
      ]);
    }
    for (const text of list) {
      const line = document.createElement("div");
      line.className = "problem";
      const words = document.createElement("span");
      words.textContent = text;
      const show = document.createElement("button");
      show.type = "button";
      show.className = "quiet";
      show.textContent = "Show";
      show.title = "Go to where you can change it";
      show.addEventListener("click", () => {
        const groups = this.about(text, setup);
        groups.forEach((key) => this.open.add(key));
        this.finder.value = "";
        this.goTo = groups[groups.length - 1];
        this.build();
      });
      line.append(words, show);
      box.appendChild(line);
    }
  }

  /** The groups to open for something that is still to do. */
  private about(problem: string, setup: RobotSetup): string[] {
    const names = [...problem.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const wire = setup.encoders.find((e) => problem.includes("under Encoders") && names.includes(e.port));
    if (wire !== undefined) return ["encoders", this.idOf(wire)];
    const part = setup.mechanisms.find((m) => m.name === names[0]);
    if (part !== undefined) return ["mechanisms", this.idOf(part)];
    const device = setup.devices.find((d) => d.name === names[0]);
    if (device !== undefined) return ["devices", this.idOf(device)];
    if (problem.startsWith("Ball path")) return ["balls", "ballsOut"];
    return [setup.devices.length === 0 ? "devices" : "mechanisms"];
  }

  // ------------------------------------------------------------------------------------------------ Staying in place

  private idOf(item: object): string {
    let id = this.ids.get(item);
    if (id === undefined) this.ids.set(item, (id = "#" + ++this.lastId));
    return id;
  }

  /** Names a control after its group and label, so that it is found again after the page was built anew. */
  private keyed(control: HTMLElement, parent: HTMLElement, label: string) {
    const base = (parent.closest<HTMLElement>("details")?.dataset.key ?? "") + "/" + label;
    let key = base;
    for (let n = 2; this.keys.has(key); n++) key = base + n;
    this.keys.add(key);
    control.dataset.key = key;
  }

  private byKey(key: string): HTMLElement | null {
    for (const element of this.root.querySelectorAll<HTMLElement>("summary, input, select, button"))
      if (element.dataset.key === key) return element;
    return null;
  }

  /** The first control you can see under the names that stay at the top. */
  private firstInView(): HTMLElement | null {
    const top = this.page.getBoundingClientRect().top + 100;
    for (const element of this.form.querySelectorAll<HTMLElement>(
      "input, select, button, details:not([open]) > summary"
    ))
      if (element.checkVisibility() && element.getBoundingClientRect().top >= top) return element;
    return null;
  }

  /** Changes the page, and leaves what you are working on where it is on the screen, with the cursor in it. */
  private keepPlace(change: () => void) {
    if (this.page.hidden) return change();
    const active = document.activeElement as HTMLElement | null;
    const focused = active !== null && active.dataset.key !== undefined && this.root.contains(active);
    const anchor = focused ? active : this.firstInView();
    const key = anchor?.dataset.key;
    const from = anchor?.getBoundingClientRect().top ?? 0;
    change();
    const now = key === undefined ? null : this.byKey(key);
    if (now === null || !now.checkVisibility()) return;
    if (focused && now !== document.activeElement) this.focus(now);
    this.page.scrollTop += now.getBoundingClientRect().top - from;
  }

  private focus(control: HTMLElement) {
    control.focus({ preventScroll: true });
    // As if you had come there with Tab
    if (control instanceof HTMLInputElement && ["text", "number"].includes(control.type)) control.select();
  }

  // ------------------------------------------------------------------------------------------------ Search

  private words(): string[] {
    return this.finder.value.toLowerCase().split(/\s+/).filter(Boolean);
  }

  private search() {
    const on = this.words().length > 0;
    if (on && !this.page.classList.contains("finding")) this.used = "";
    // Afterwards you are at what you changed while searching
    const last = on ? null : this.byKey(this.used);
    for (let box = last?.closest("details"); box; box = box.parentElement!.closest("details"))
      if (box !== last?.parentElement) this.open.add(box.dataset.key!);
    this.showFound();
    if (last === null) this.page.scrollTop = 0;
    else last.scrollIntoView({ block: "center" });
  }

  /** Shows only what the search is about: whole devices and parts, or single settings in them. */
  private showFound() {
    const words = this.words();
    const on = words.length > 0;
    this.page.classList.toggle("finding", on);
    const says = (row: HTMLElement): string => {
      const values = [...row.querySelectorAll<HTMLInputElement | HTMLSelectElement>("select, input[type=text]")].map(
        (c) => (c instanceof HTMLSelectElement ? c.selectedOptions[0]?.text ?? "" : c.value)
      );
      return [row.dataset.row, ...values].join(" ").toLowerCase();
    };
    /** Whether anything in it is shown. `left` are the words that no name around it has. */
    const look = (parent: HTMLElement, left: string[]): boolean => {
      let any = false;
      for (const child of [...parent.children] as HTMLElement[]) {
        if (child.localName === "summary") continue;
        let shown = left.length === 0;
        if (child instanceof HTMLDetailsElement) {
          const name = child.dataset.words ?? "";
          const still = left.filter((word) => !name.includes(word));
          const inside = look(child, still);
          shown = still.length === 0 || inside;
          const key = child.dataset.key!;
          child.open = this.open.has(key) || (on && (still.length > 0 ? inside : child.parentElement === this.form));
        } else if (child.classList.contains("list")) shown = look(child, left);
        else if (left.length > 0 && child.dataset.row !== undefined) {
          const text = says(child);
          shown = left.every((word) => text.includes(word));
        }
        child.classList.toggle("out", !shown);
        any ||= shown;
      }
      return any;
    };
    const found = look(this.form, words);
    this.nothing.textContent = found ? "" : 'Nothing here is called "' + this.finder.value.trim() + '".';
    this.nothing.hidden = found;
  }

  /** Enter in the search field: on to the first thing it found. */
  private openFirst() {
    const first = [...this.form.querySelectorAll<HTMLElement>("summary, input, select")].find(
      (e) => e.checkVisibility() && e.parentElement?.parentElement !== this.form
    );
    if (first === undefined) return;
    if (first.localName === "summary" && !(first.parentElement as HTMLDetailsElement).open) first.click();
    this.focus(first);
    first.scrollIntoView({ block: "nearest" });
  }

  // ------------------------------------------------------------------------------------------------ Form pieces

  private group(parent: HTMLElement, key: string, title: string, options: GroupOptions = {}): HTMLElement {
    const details = document.createElement("details");
    details.dataset.key = key;
    details.open = this.open.has(key);
    const summary = document.createElement("summary");
    summary.dataset.key = key;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = title;
    const detail = document.createElement("span");
    detail.className = "detail";
    detail.classList.toggle("todo", options.todo === true);
    summary.append(name, detail);
    const show = () => {
      detail.textContent = typeof options.detail === "function" ? options.detail() : options.detail ?? "";
      detail.title = detail.textContent;
      // What a whole part of the page has in it is found there, not by its name
      const inside = parent === this.form ? "" : detail.textContent;
      details.dataset.words = [title, options.words ?? "", inside].join(" ").toLowerCase();
    };
    show();
    if (typeof options.detail === "function") this.results.push(show);
    summary.addEventListener("click", (event) => {
      event.preventDefault();
      const from = summary.getBoundingClientRect().top;
      details.open = !details.open;
      if (details.open) this.open.add(key);
      else this.open.delete(key);
      // A long group is closed from its name at the top of the page: that stays under the pointer
      this.page.scrollTop += summary.getBoundingClientRect().top - from;
    });
    details.appendChild(summary);
    if (options.note !== undefined) this.note(details, options.note);
    parent.appendChild(details);
    return details;
  }

  private note(parent: HTMLElement, text: string) {
    const note = document.createElement("div");
    note.className = "note";
    note.textContent = text;
    parent.appendChild(note);
  }

  private row(parent: HTMLElement, label: string, input: HTMLElement, unit: string | null, help: string, kind = "") {
    const row = document.createElement("label");
    row.className = "form-row " + kind;
    row.dataset.row = label;
    row.title = help;
    this.keyed(input, parent, label);
    const text = document.createElement("span");
    text.textContent = label;
    if (kind === "checkbox") row.append(input, text);
    else row.append(text, input);
    if (unit !== null) {
      const u = document.createElement("span");
      u.className = "unit";
      u.textContent = unit;
      row.appendChild(u);
    }
    parent.appendChild(row);
  }

  /** A field for one number. */
  private numberInput(on: any, key: string | number, least: number, most = Infinity): HTMLInputElement {
    const input = document.createElement("input");
    input.type = "number";
    input.step = "any";
    const show = () => (input.value = (Math.round(on[key] * 1e5) / 1e5).toString());
    show();
    input.addEventListener("change", () => {
      const value = Number(input.value);
      const typed = input.value.trim() !== "" && isFinite(value);
      if (typed && value >= least && value <= most) {
        on[key] = value;
        this.changed();
        return;
      }
      show();
      const why = !typed
        ? "Type a number."
        : least > 0 && least < 0.001
        ? "Has to be more than 0."
        : value > most
        ? `At most ${most}.`
        : `At least ${least}.`;
      this.refuse(input, why + " It stays " + input.value + ".");
    });
    return input;
  }

  /** Says under a row why what was typed there isn't used. */
  private refuse(input: HTMLElement, text: string) {
    const row = input.closest<HTMLElement>(".form-row")!;
    if (row.nextElementSibling?.className === "refused") row.nextElementSibling.remove();
    const line = document.createElement("div");
    line.className = "refused";
    line.setAttribute("role", "status");
    line.textContent = text;
    row.after(line);
    input.addEventListener("input", () => line.remove(), { once: true });
  }

  private num(
    parent: HTMLElement,
    label: string,
    on: any,
    key: string | number,
    unit = "",
    help = "",
    least = -Infinity,
    most = Infinity
  ): HTMLInputElement {
    const input = this.numberInput(on, key, least, most);
    this.row(parent, label, input, unit, help);
    return input;
  }

  /** Numbers that belong together on one line each, with a name over every column. */
  private grid(
    parent: HTMLElement,
    columns: string[],
    unit: string,
    rows: { label: string; on: any; keys: (string | number)[]; help?: string }[]
  ) {
    const box = document.createElement("div");
    box.className = "number-grid";
    box.dataset.row = [...rows.map((r) => r.label), ...columns].join(" ");
    box.classList.add("of-" + columns.length);
    const head = document.createElement("div");
    head.className = "form-row head";
    head.append(
      document.createElement("span"),
      ...columns.map((name) => Object.assign(document.createElement("span"), { textContent: name }))
    );
    box.appendChild(head);
    parent.appendChild(box);
    for (const { label, on, keys, help } of rows) {
      const row = document.createElement("div");
      row.className = "form-row";
      row.title = help ?? "";
      const name = document.createElement("span");
      name.textContent = label;
      row.appendChild(name);
      keys.forEach((key, i) => {
        const input = this.numberInput(on, key, -Infinity);
        input.setAttribute("aria-label", label + ", " + columns[i]);
        this.keyed(input, parent, label + " " + columns[i]);
        row.appendChild(input);
      });
      const u = document.createElement("span");
      u.className = "unit";
      u.textContent = unit;
      row.appendChild(u);
      box.appendChild(row);
    }
  }

  private text(
    parent: HTMLElement,
    label: string,
    on: any,
    key: string,
    help = "",
    after?: (old: string, now: string) => void
  ) {
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.value = on[key];
    input.addEventListener("change", () => {
      const old = on[key];
      const now = input.value.trim();
      if (now === "" || now === old) return void (input.value = old);
      on[key] = now;
      after?.(old, now);
      this.changed(true);
    });
    this.row(parent, label, input, null, help, "select");
  }

  private select(
    parent: HTMLElement,
    label: string,
    on: any,
    key: string,
    options: PartOptions,
    help = "",
    rebuild = false
  ): HTMLSelectElement {
    const input = document.createElement("select");
    const current = on[key];
    const known = options.some(([value]) => value === current);
    const part = this.host.setup().mechanisms.find((m) => m.id === current)?.name ?? "a part you removed";
    const missing: Option = [current, options.ofParts ? part : current + " (missing)"];
    for (const [value, name] of known ? options : [missing, ...options]) {
      const option = document.createElement("option");
      option.value = String(value);
      option.textContent = name;
      option.selected = value === current;
      input.appendChild(option);
    }
    input.addEventListener("change", () => {
      const picked = options.find(([value]) => String(value) === input.value);
      if (picked === undefined) return;
      on[key] = picked[0];
      this.changed(rebuild);
    });
    this.row(parent, label, input, null, help, "select");
    return input;
  }

  private check(parent: HTMLElement, label: string, on: any, key: string, help = "", rebuild = false) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = on[key];
    input.addEventListener("change", () => {
      on[key] = input.checked;
      this.changed(rebuild);
    });
    this.row(parent, label, input, null, help, "checkbox");
  }

  private buttons(parent: HTMLElement, ...items: [label: string, title: string, click: () => void, kind?: string][]) {
    const row = document.createElement("div");
    row.className = "buttons";
    row.dataset.row = "";
    for (const [label, title, click, kind] of items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = kind ?? "";
      button.textContent = label;
      button.title = title;
      this.keyed(button, parent, label);
      button.addEventListener("click", click);
      row.appendChild(button);
    }
    parent.appendChild(row);
  }

  /** @param name What it is called, for the line that brings it back. */
  private remove(parent: HTMLElement, what: string, list: unknown[], item: unknown, name: string) {
    this.buttons(parent, [
      "Remove " + what,
      "You can bring it back until you remove something else",
      () => {
        const at = list.indexOf(item);
        list.splice(at, 1);
        this.removed = { list, item, at, name };
        this.goTo = UNDO;
        this.changed(true);
      },
      "quiet"
    ]);
  }

  /** Everything in a list, and in the place of what was just removed the way back. */
  private each<T>(
    list: T[],
    where: (item: T) => HTMLElement,
    draw: (item: T, parent: HTMLElement, at: number) => void
  ) {
    for (let at = 0; at <= list.length; at++) {
      if (this.removed?.list === list && this.removed.at === at) this.undoRow(where(this.removed.item as T));
      if (at < list.length) draw(list[at], where(list[at]), at);
    }
  }

  private undoRow(parent: HTMLElement) {
    const { list, item, at, name } = this.removed!;
    const row = document.createElement("div");
    row.className = "removed";
    const text = document.createElement("span");
    text.textContent = name + " is removed.";
    const undo = document.createElement("button");
    undo.type = "button";
    undo.textContent = "Undo";
    undo.dataset.key = UNDO;
    undo.addEventListener("click", () => {
      list.splice(at, 0, item);
      this.removed = null;
      this.goTo = this.idOf(item as object);
      this.changed(true);
    });
    row.append(text, undo);
    parent.appendChild(row);
  }

  /** A line worked out from the setup, kept up to date as numbers change. */
  private result(parent: HTMLElement, text: () => string) {
    const element = document.createElement("div");
    element.className = "result";
    parent.appendChild(element);
    const show = () => {
      element.textContent = text();
      element.hidden = element.textContent === "";
    };
    show();
    this.results.push(show);
  }

  private readout(parent: HTMLElement, read: (v: RobotSimView) => string) {
    const element = document.createElement("div");
    element.className = "live-values";
    parent.appendChild(element);
    this.readouts.push({ element, read });
  }

  // ------------------------------------------------------------------------------------------------ The page

  build() {
    const setup = this.host.setup();
    if (this.shown !== null && this.shown !== setup) {
      this.before = this.shown;
      this.removed = null;
      this.page.scrollTop = 0;
    }
    this.shown = setup;
    this.keepPlace(() => {
      this.readouts = [];
      this.results = [];
      this.keys.clear();
      this.showProblems();
      this.form.replaceChildren();
      this.devices(setup);
      this.mechanisms(setup);
      this.encoders(setup);
      this.sensors(setup);
      this.balls(setup);
      this.body(setup);
      this.showFound();
    });
    if (this.goTo === "") return;
    const target = this.byKey(this.goTo);
    this.goTo = "";
    if (target === null || this.page.hidden) return;
    this.focus(target);
    (target.closest("details") ?? target).scrollIntoView({ block: "nearest" });
    target.scrollIntoView({ block: "nearest" });
  }

  private names(cls: string): Option[] {
    return this.host
      .setup()
      .devices.filter((d) => deviceClass(d.tag) === cls)
      .map((d) => [d.name, d.name]);
  }

  private mechanismOptions(none: string, kinds?: MechanismKind[]): PartOptions {
    const parts = this.host.setup().mechanisms.filter((m) => kinds === undefined || kinds.includes(m.kind));
    const options: PartOptions = [["", none], ...parts.map((m) => [m.id, m.name] as Option)];
    options.ofParts = true;
    return options;
  }

  /** A device's new name follows it everywhere it is used. */
  private renamed(old: string, now: string) {
    const setup = this.host.setup();
    for (const m of setup.mechanisms) for (const d of m.drives) if (d.device === old) d.device = now;
    for (const s of setup.sensors) if (s.device === old) s.device = now;
    for (const e of setup.encoders) {
      if (e.port === old) e.port = now;
      if (e.source === "motor:" + old) e.source = "motor:" + now;
    }
  }

  private devices(setup: RobotSetup) {
    const count = setup.devices.length;
    const section = this.group(this.form, "devices", "1 · Ports", {
      note: "What is plugged in where. Names must match your code's hardwareMap names. Import your robot's configuration file to fill this in, then say which motor or servo each one is: the file doesn't.",
      detail:
        (count === 1 ? "1 device" : count + " devices") +
        (setup.hubs.length === 1 ? " on 1 hub" : " on " + setup.hubs.length + " hubs")
    });
    const list = () => {
      const box = document.createElement("div");
      box.className = "list";
      section.appendChild(box);
      return box;
    };
    const lists = new Map<number, HTMLElement>();
    for (const hub of setup.hubs) {
      this.hub(section, setup, hub);
      lists.set(hub.address, list());
    }
    const elsewhere = list();
    if (setup.devices.some((d) => !lists.has(d.hub))) {
      const head = document.createElement("div");
      head.className = "subhead";
      head.textContent = "Not on a hub";
      elsewhere.appendChild(head);
    }
    const hubs: Option[] = setup.hubs.map((h) => [h.address, h.name]);
    this.each(
      setup.devices,
      (d) => lists.get(d.hub) ?? elsewhere,
      (device, parent) => this.device(parent, setup, device, hubs)
    );
    this.buttons(
      section,
      ["+ Motor", "", () => this.addDevice("goBILDA5202SeriesMotor", "motor")],
      ["+ Servo", "", () => this.addDevice("Servo", "servo")],
      ["+ Sensor", "", () => this.addDevice("DigitalDevice", "sensor")],
      [
        "+ Expansion Hub",
        "",
        () => {
          const free = [2, 3, 4, 5, 6].find((a) => !setup.hubs.some((h) => h.address === a)) ?? 7;
          const hub = { name: "Expansion Hub " + free, address: free };
          setup.hubs.push(hub);
          this.goTo = this.idOf(hub);
          this.changed(true);
        }
      ]
    );
  }

  private hub(section: HTMLElement, setup: RobotSetup, hub: RobotSetup["hubs"][number]) {
    const box = this.group(section, this.idOf(hub), hub.name, { detail: "address " + hub.address, words: "hub" });
    box.classList.add("hub");
    this.text(box, "Name", hub, "name");
    const holder = { address: hub.address };
    const addresses = [
      [173, "173 (Control Hub)"] as Option,
      ...Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)] as Option)
    ].filter(([a]) => a === hub.address || !setup.hubs.some((h) => h.address === a));
    this.select(box, "Address", holder, "address", addresses).addEventListener("change", () => {
      if (holder.address === hub.address) return;
      for (const d of setup.devices) if (d.hub === hub.address) d.hub = holder.address;
      hub.address = holder.address;
      this.changed(true);
    });
    if (setup.hubs.length > 1) this.remove(box, "hub", setup.hubs, hub, hub.name);
  }

  private addDevice(tag: string, base: string) {
    const setup = this.host.setup();
    let n = 1;
    while (setup.devices.some((d) => d.name === base + n)) n++;
    const cls = deviceClass(tag);
    const ports = cls === "servo" ? 6 : cls === "digital" ? 8 : 4;
    let hub = setup.hubs[0]?.address ?? 173;
    let port = 0;
    search: for (const h of setup.hubs) {
      for (let p = 0; p < ports; p++) {
        if (!setup.devices.some((d) => d.hub === h.address && d.port === p && deviceClass(d.tag) === cls)) {
          hub = h.address;
          port = p;
          break search;
        }
      }
    }
    const device = makeDevice({ name: base + n, tag, hub, port });
    setup.devices.push(device);
    this.openNew(device);
  }

  /** Something was added: it is open, with the cursor in its first field. */
  private openNew(item: object) {
    const id = this.idOf(item);
    this.open.add(id);
    this.finder.value = "";
    this.before = null;
    this.host.changed();
    this.build();
    const box = this.byKey(id)?.parentElement;
    const first = box?.querySelector<HTMLElement>("input, select");
    if (!box || !first) return;
    this.focus(first);
    box.scrollIntoView({ block: "nearest" });
    first.scrollIntoView({ block: "nearest" });
  }

  private device(parent: HTMLElement, setup: RobotSetup, device: DevicePort, hubs: Option[]) {
    const cls = deviceClass(device.tag);
    const port = cls === "i2c" ? "I2C " + device.bus : (cls === "other" ? "port" : cls) + " " + device.port;
    const [model, known] = this.summary(device);
    const box = this.group(parent, this.idOf(device), device.name, {
      detail: [...(device.hub < 0 ? [] : [port]), ...(model === "" ? [] : [model])].join(" · "),
      todo: !known,
      words: DEVICE_TAGS.find((d) => d.tag === device.tag)?.label ?? device.tag
    });
    this.text(box, "Name in code", device, "name", "", (old, now) => this.renamed(old, now));
    const tags: Option[] = DEVICE_TAGS.map((d) => [d.tag, d.label]);
    if (!tags.some(([t]) => t === device.tag)) tags.unshift([device.tag, device.tag]);
    this.select(box, "Type", device, "tag", tags, "The type chosen in the robot configuration", true);
    if (cls === "motor") this.motorSpecs(box, setup, device);
    else if (cls === "servo") this.servoSpecs(box, device);
    else this.model(box, device);
    if (device.hub >= 0) {
      this.select(box, "Hub", device, "hub", hubs, "", true);
      if (cls === "i2c")
        this.select(
          box,
          "I2C bus",
          device,
          "bus",
          [0, 1, 2, 3].map((p) => [p, String(p)]),
          "",
          true
        );
      else {
        const count = cls === "servo" ? 6 : cls === "digital" ? 8 : 4;
        this.select(
          box,
          "Port",
          device,
          "port",
          Array.from({ length: count }, (_, p) => [p, String(p)] as Option),
          "",
          true
        );
      }
    }
    if (cls === "motor" || cls === "servo") this.tester(box, device.name, cls);
    this.remove(box, "device", setup.devices, device, device.name);
  }

  /** What it is, for the closed row: "312 RPM", or that it still has to be chosen. */
  private summary(device: DevicePort): [text: string, known: boolean] {
    const cls = deviceClass(device.tag);
    if (cls === "motor") {
      const spec = motorSpec(device);
      return spec === null ? ["which motor?", false] : [Math.round(spec.freeRpm) + " RPM", true];
    }
    if (cls === "servo") {
      const spec = servoSpec(device);
      return spec === null ? ["which servo?", false] : [spec.name, true];
    }
    return [device.model, true];
  }

  /** The product name, for sensors: the type above decides how it works. */
  private model(parent: HTMLElement, on: { model: string }) {
    const input = document.createElement("input");
    input.type = "text";
    input.spellcheck = false;
    input.placeholder = "brand and part number";
    input.value = on.model;
    input.addEventListener("change", () => {
      on.model = input.value.trim();
      this.changed(true);
    });
    this.row(parent, "Model", input, null, "Just a note for your team: the Type decides how it works", "select");
  }

  /** The dropdown that fills in the boxes below it. */
  private modelSelect(box: HTMLElement, label: string, device: DevicePort, list: (MotorSpec | ServoSpec)[]) {
    const choice = { model: device.model };
    const options: Option[] = [
      ...(device.model === "" ? [["", "choose…"] as Option] : []),
      ...list.map((m) => [m.id, m.name] as Option),
      ["custom", "Custom (type its numbers)"]
    ];
    this.select(box, label, choice, "model", options, "Fills in the numbers below").addEventListener("change", () => {
      if (choice.model === device.model) return;
      if (choice.model === "custom") this.customize(device, list, true);
      else {
        device.model = choice.model;
        device.spec = null;
      }
      this.changed(true);
    });
  }

  /** Gives a device its own copy of the numbers, so changing one doesn't change the others. */
  private customize(device: DevicePort, list: (MotorSpec | ServoSpec)[], picked = false) {
    if (device.model === "custom" && device.spec !== null) return;
    const from = list.find((m) => m.id === device.model);
    const base = from ?? list.find((m) => m.id === "gobilda-312") ?? list[0];
    device.spec = { ...base, id: "custom", name: from === undefined || picked ? "Custom" : from.name + " (changed)" };
    device.model = "custom";
  }

  /** One number of a motor or servo. `per` = what one of the shown unit is in the stored one. */
  private specNum(
    box: HTMLElement,
    device: DevicePort,
    list: (MotorSpec | ServoSpec)[],
    label: string,
    key: string,
    unit: string,
    help: string,
    least: number,
    show = (v: number) => v,
    store = (v: number) => v
  ) {
    const spec = (list.find((m) => m.id === device.model) ?? device.spec) as any;
    const holder = { value: show(spec[key]) };
    this.num(box, label, holder, "value", unit, help, least).addEventListener("change", () => {
      if (holder.value === show(spec[key])) return;
      this.customize(device, list);
      (device.spec as any)[key] = store(holder.value);
      this.changed(true);
    });
  }

  private specName(box: HTMLElement, device: DevicePort) {
    if (device.model === "custom" && device.spec !== null)
      this.text(box, "Model name", device.spec, "name", "Brand and part number");
  }

  private motorSpecs(box: HTMLElement, setup: RobotSetup, device: DevicePort) {
    this.modelSelect(box, "Motor model", device, MOTORS);
    if (motorSpec(device) === null) {
      this.note(
        box,
        "Pick the RPM printed on the motor. The configuration file doesn't say, and it won't turn until you do."
      );
      return;
    }
    this.specName(box, device);
    const kgcm: [(v: number) => number, (v: number) => number] = [(v) => v / KGCM, (v) => v * KGCM];
    const add = this.specNum.bind(this, box, device, MOTORS);
    add("Speed", "freeRpm", "RPM", "Output shaft at 12 V with nothing on it: the RPM printed on the motor", 1);
    add(
      "Gearbox",
      "gearing",
      ": 1",
      "The gearbox built into the motor (1 = none). Gears and belts you added go under part 2.",
      0.1
    );
    add("Encoder", "ticksPerRev", "per turn", "Encoder counts per turn of the output shaft", 1);
    add("Stall torque", "stallNm", "kg·cm", "At 12 V, held still", 0.01, ...kgcm);
    add("Stall current", "stallAmps", "A", "At 12 V, held still", 0.3);
    add("Free current", "freeAmps", "A", "At 12 V with nothing on it", 0);
    const spec = motorSpec(device)!;
    const turn = { ccw: spec.ccw };
    this.select(
      box,
      "Positive power",
      turn,
      "ccw",
      [
        [true, "turns the shaft counter-clockwise"],
        [false, "turns the shaft clockwise"]
      ],
      "Looking at the shaft, with the red wire on +"
    ).addEventListener("change", () => {
      this.customize(device, MOTORS);
      (device.spec as MotorSpec).ccw = turn.ccw;
      this.changed(true);
    });
    const wheels = setup.mechanisms.filter((m) => m.kind === "wheel").flatMap((m) => m.drives.map((d) => d.device));
    const others = setup.devices.filter(
      (d) => d !== device && wheels.includes(d.name) && deviceClass(d.tag) === "motor"
    );
    if (wheels.includes(device.name) && others.length > 0) {
      this.buttons(box, [
        "Use this motor for every drive wheel",
        "Copies these numbers to " + others.map((d) => d.name).join(", "),
        () => {
          for (const d of others) {
            d.model = device.model;
            d.spec = device.spec === null ? null : { ...device.spec };
          }
          this.changed(true);
        }
      ]);
    }
  }

  private servoSpecs(box: HTMLElement, device: DevicePort) {
    this.modelSelect(box, "Servo model", device, SERVOS);
    if (servoSpec(device) === null) {
      this.note(box, "Pick the servo's model. The configuration file doesn't say, and it won't turn until you do.");
      return;
    }
    this.specName(box, device);
    const add = this.specNum.bind(this, box, device, SERVOS);
    const flip = (v: number) => 60 / v;
    add("Speed", "degPerSec", "s / 60°", "Seconds for 60 degrees at 6 V, as makers list it", 0.001, flip, flip);
    add(
      "Stall torque",
      "stallNm",
      "kg·cm",
      "At 6 V",
      0.01,
      (v) => v / KGCM,
      (v) => v * KGCM
    );
    add("Stall current", "stallAmps", "A", "At 6 V", 0);
    add("Travel", "travelDeg", "deg", "How far it turns from a 500 to a 2500 µs pulse", 1);
  }

  /** How fast a part ends up going, so a wrong motor or gear ratio is easy to spot. */
  private speedText(setup: RobotSetup, m: Mechanism): string {
    let rpm = Infinity;
    let torque = 0;
    for (const drive of m.drives) {
      const device = setup.devices.find((d) => d.name === drive.device);
      if (device === undefined || !(drive.ratio > 0)) continue;
      const servo = deviceClass(device.tag) === "servo";
      const spec = servo ? servoSpec(device) : motorSpec(device);
      if (spec === null) return "Speed: say which motor " + device.name + " is, under Ports";
      const free = servo ? ((spec as ServoSpec).degPerSec / 6) * (setup.servoVolts / 6) : (spec as MotorSpec).freeRpm;
      rpm = Math.min(rpm, free / drive.ratio);
      torque += spec.stallNm * drive.ratio * (servo ? setup.servoVolts / 6 : 1);
    }
    if (rpm === Infinity) return "";
    const rim = (rpm * RADPS_PER_RPM * m.diameterIn) / 2;
    const push = " · " + (torque / KGCM).toFixed(1) + " kg·cm";
    if (m.kind === "slide") return "Top speed: " + rim.toFixed(1) + " in/s";
    if (m.kind === "wheel")
      return (
        "Top speed: " +
        Math.round(rpm) +
        " RPM = " +
        rim.toFixed(1) +
        " in/s driving (a little less in practice)" +
        push
      );
    if (m.kind === "roller" || m.kind === "flywheel")
      return "Top speed: " + Math.round(rpm) + " RPM = " + rim.toFixed(0) + " in/s at its surface" + push;
    return "Top speed: " + Math.round(rpm * 6) + " deg/s" + push;
  }

  /** Runs one motor or servo by hand, like the Robot Controller's own hardware test. */
  private tester(parent: HTMLElement, name: string, cls: "motor" | "servo") {
    const row = document.createElement("div");
    row.className = "test-row";
    const slider = document.createElement("input");
    slider.type = "range";
    const motor = cls === "motor";
    slider.min = motor ? "-100" : "500";
    slider.max = motor ? "100" : "2500";
    slider.step = motor ? "5" : "10";
    slider.value = motor ? "0" : "1500";
    slider.title = motor
      ? "Hold and drag to run it. It stops when you let go."
      : "Drag to move it. Press Off to let go of it.";
    const label = document.createElement("span");
    const show = (text: string) => (label.textContent = text);
    show(motor ? "0%" : "off");
    slider.addEventListener("input", () => {
      const value = Number(slider.value);
      this.host.jog(name, motor ? value / 100 : value);
      show(motor ? value + "%" : value + " µs");
    });
    const off = () => {
      this.host.jog(name, null);
      slider.value = motor ? "0" : "1500";
      show(motor ? "0%" : "off");
    };
    row.append("Test", slider, label);
    if (motor) for (const event of ["change", "pointerup", "blur"]) slider.addEventListener(event, off);
    else {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Off";
      button.addEventListener("click", off);
      row.appendChild(button);
    }
    parent.appendChild(row);
    this.readout(parent, (v) => {
      if (motor) {
        const m = v.motors[name];
        return m === undefined
          ? ""
          : Math.round(m[0] * 100) + "% · " + m[1].toFixed(1) + " A · " + Math.round(m[2]) + " RPM";
      }
      const pulse = v.servos[name];
      return pulse === undefined ? "" : pulse < 0 ? "no signal" : Math.round(pulse) + " µs";
    });
  }

  private mechanisms(setup: RobotSetup) {
    const section = this.group(this.form, "mechanisms", "2 · Motors, gears and moving parts", {
      note: "Each thing a motor or servo turns, its gearing and its limits. Lengths are measured from the middle of the drive wheels: ahead, to the left and up.",
      detail: () => this.partsText(setup)
    });
    const names = this.host.parts();
    this.buttons(section, [
      "Choose moving parts in the CAD…",
      "Click the pieces of your CAD that move, so they turn with their motors",
      () => this.host.editParts()
    ]);
    if (names.length === 0) this.note(section, "This CAD has no moving parts yet: it will be drawn in one piece.");
    this.each(
      setup.mechanisms,
      () => section,
      (m) => this.mechanism(section, setup, m, names)
    );
    const select = document.createElement("select");
    select.append(new Option("+ Add a part…", ""));
    for (const [kind, { label }] of Object.entries(MECHANISM_KINDS)) select.append(new Option(label, kind));
    select.addEventListener("change", () => {
      if (select.value === "") return;
      const kind = select.value as MechanismKind;
      const m = makeMechanism(kind, MECHANISM_KINDS[kind].label);
      setup.mechanisms.push(m);
      this.openNew(m);
    });
    select.className = "wide";
    select.setAttribute("aria-label", "Add a part");
    this.keyed(select, section, "Add a part");
    section.appendChild(select);
  }

  /** "4 drive wheels, Turret, Hood, Flywheel" */
  private partsText({ mechanisms }: RobotSetup): string {
    const wheels = mechanisms.filter((m) => m.kind === "wheel").length;
    const others = mechanisms.filter((m) => m.kind !== "wheel").map((m) => m.name);
    if (mechanisms.length === 0) return "none yet";
    return [...(wheels > 0 ? [wheels + (wheels === 1 ? " drive wheel" : " drive wheels")] : []), ...others].join(", ");
  }

  private mechanism(parent: HTMLElement, setup: RobotSetup, m: Mechanism, parts: string[]) {
    const info = MECHANISM_KINDS[m.kind];
    const unit = info.unit;
    const drivers = m.drives.map((d) => d.device).filter(Boolean);
    const box = this.group(parent, this.idOf(m), m.name, {
      detail: drivers.join(" + ") || "nothing turns it",
      todo: drivers.length === 0,
      words: info.label
    });
    this.readout(box, (v) => {
      const at = v.mech[m.id];
      if (at === undefined) return "";
      const spins = m.min === null || m.max === null;
      return spins ? Math.round(at[1]) + " RPM" : at[0].toFixed(1) + " " + unit;
    });
    this.result(box, () => this.speedText(setup, m));
    this.text(box, "Name", m, "name");
    this.select(
      box,
      "What it is",
      m,
      "kind",
      Object.entries(MECHANISM_KINDS).map(([k, i]) => [k, i.label]),
      "",
      true
    );
    const hood = m.kind === "hood";
    if (hood)
      this.note(
        box,
        "At 0° the hood is flat and the ball goes straight up. At 25° it leaves at 65° toward the " +
          (setup.balls.shooter.back ? "back, at -25° toward the front." : "front, at -25° toward the back.")
      );
    const devices: Option[] = [["", "choose…"], ...this.names("motor"), ...this.names("servo")];
    const driven = (drive: MechanismDrive) => {
      const part = this.group(box, this.idOf(drive), "Driven by " + (drive.device || "…"), {
        detail: () => drive.ratio + " : 1"
      });
      this.select(part, "Motor or servo", drive, "device", devices, "", true);
      this.num(
        part,
        "Gear ratio",
        drive,
        "ratio",
        ": 1",
        "Turns of the motor for one turn of the part. 3 = geared down 3:1, 0.5 = geared up.",
        1e-6
      );
      this.select(
        part,
        "Direction",
        drive,
        "flip",
        [
          [false, "counter-clockwise shaft " + info.positive],
          [true, "clockwise shaft " + info.positive]
        ],
        "Looking straight at the motor's shaft"
      );
      const device = setup.devices.find((d) => d.name === drive.device);
      if (device !== undefined && deviceClass(device.tag) === "servo") {
        this.num(
          part,
          "At pulse",
          drive,
          "atUs",
          "µs",
          "setPosition(0.5) is 1500 µs on a normal servo (600 to 2400 µs)"
        );
        this.num(
          part,
          "the part is at",
          drive,
          "atPos",
          unit,
          hood ? "The hood's tilt at that pulse (0 = flat)" : "Where the servo's horn was put on"
        );
      }
      this.remove(part, "motor", m.drives, drive, drive.device || "This motor");
    };
    this.each(m.drives, () => box, driven);
    this.buttons(box, [
      "+ Motor or servo",
      "Two motors on one part push together (or fight, if one is backwards)",
      () => {
        const drive = makeDrive();
        m.drives.push(drive);
        this.openNew(drive);
      }
    ]);
    if (["wheel", "roller", "flywheel", "slide"].includes(m.kind)) {
      this.num(box, m.kind === "slide" ? "Spool diameter" : "Diameter", m, "diameterIn", "in", "", 0.1);
    }
    if (m.kind === "wheel") {
      this.select(box, "Wheel", m, "wheelType", [
        ["mecanum", "Mecanum"],
        ["omni", "Omni"],
        ["traction", "Traction"]
      ]);
      if (m.wheels.length > 0)
        this.grid(
          box,
          ["ahead", "left"],
          "in",
          m.wheels.map((w, i) => ({
            label: m.wheels.length === 1 ? "Position" : "Wheel " + (i + 1),
            on: w,
            keys: ["x", "y"],
            help: "Right side wheels are negative"
          }))
        );
      this.buttons(
        box,
        [
          "+ Wheel",
          "Another wheel on the same axle or chain (tank drives)",
          () => (m.wheels.push({ x: 0, y: m.wheels[0]?.y ?? 6 }), this.changed(true))
        ],
        ["− Wheel", "Takes the last one away", () => (m.wheels.pop(), this.changed(true))]
      );
      this.num(box, "Grip on tiles", m, "grip", "", "Friction of the tread on foam tiles (about 1)", 0.05);
      this.select(
        box,
        "Steered by",
        m,
        "steeredBy",
        this.mechanismOptions("nothing", ["turret", "other"]),
        "Swerve: the part that turns this wheel"
      );
    }
    if (m.kind !== "slide")
      this.num(
        box,
        "Inertia",
        m,
        "inertiaKgCm2",
        "kg·cm²",
        "How hard it is to spin up. CAD programs can measure it.",
        0
      );
    this.num(box, "Friction", m, "frictionNm", "N·m", "Torque needed to keep it turning", 0);
    const limited = { on: m.min !== null };
    this.check(box, "Has hard stops", limited, "on", "", true);
    box.addEventListener("change", () => {
      if (limited.on === (m.min !== null)) return;
      m.min = limited.on ? 0 : null;
      m.max = limited.on ? 90 : null;
      this.changed(true);
    });
    if (m.min !== null) {
      this.num(box, "Lowest", m, "min", unit);
      this.num(box, "Highest", m, "max", unit);
      this.num(box, "At power on", m, "start", unit, "Where it sits before INIT");
    }
    if (["arm", "hood", "slide"].includes(m.kind)) {
      this.num(box, "Weight it lifts", m, "loadLb", "lb", "", 0);
      if (m.kind !== "slide")
        this.num(box, "Weight's distance", m, "loadArmIn", "in", "From the pivot to the middle of the weight");
      this.num(
        box,
        m.kind === "slide" ? "Slope" : "Weight's angle at 0",
        m,
        "loadAngleDeg",
        "deg",
        "Above level (90 = straight up)"
      );
    }
    const cad = this.group(box, "cad" + this.idOf(m), "In the CAD", {
      detail: m.cad.part < 0 ? "not connected" : parts[m.cad.part] ?? "not connected"
    });
    this.select(
      cad,
      "Moving part",
      m.cad,
      "part",
      [[-1, "none"], ...parts.map((name, i) => [i, name] as Option)],
      "The piece of the CAD this turns",
      true
    );
    this.grid(cad, ["ahead", "left", "up"], "in", [
      { label: "Pivot", on: m.cad.pivot, keys: [0, 1, 2], help: "A point on the axle it turns about" }
    ]);
    this.select(cad, "Turns about", m.cad, "axis", AXES, m.kind === "slide" ? "The way it slides" : "");
    this.check(cad, "Turns the other way on screen", m.cad, "reverse");
    this.num(
      cad,
      hood ? "The CAD shows it at" : "Turn at position 0",
      m.cad,
      "restDeg",
      "deg",
      hood
        ? "The hood's tilt in the CAD file (0 = flat)"
        : "If the CAD shows the part somewhere else than at position 0"
    );
    this.select(
      cad,
      "Rides on",
      m.cad,
      "on",
      this.mechanismOptions("the frame").filter(([id]) => id !== m.id),
      "A hood rides on its turret"
    );
    this.remove(box, "part", setup.mechanisms, m, m.name);
  }

  private encoders(setup: RobotSetup) {
    const count = setup.encoders.length;
    const section = this.group(this.form, "encoders", "3 · Encoders", {
      note: "Every motor's own encoder is plugged into its own port. List only the ports wired to something else, or to nothing.",
      detail:
        count === 0 ? "each motor uses its own" : count + (count === 1 ? " port" : " ports") + " wired differently"
    });
    const sources: Option[] = [
      ["", "nothing plugged in"],
      ...this.names("motor").map(([n]) => ["motor:" + n, n + "'s own encoder"] as Option),
      ...setup.mechanisms.map((m) => ["mech:" + m.id, "an encoder on " + m.name] as Option)
    ];
    const wired = (wire: EncoderWire) => {
      const box = this.group(section, this.idOf(wire), "Port of " + wire.port, {
        detail: sources.find(([value]) => value === wire.source)?.[1].replace(/^an encoder on /, "") ?? "missing"
      });
      this.select(box, "Encoder port of", wire, "port", this.names("motor"), "", true);
      this.select(box, "Reads", wire, "source", sources, "", true);
      if (wire.source !== "") {
        if (wire.source.startsWith("mech:")) {
          const choice = { model: wire.model };
          this.select(box, "Encoder model", choice, "model", [
            ...(wire.model === "" ? [["", "choose…"] as Option] : []),
            ...ENCODERS.map((e) => [e.id, e.name] as Option),
            ["custom", "Custom (type its counts)"]
          ]).addEventListener("change", () => {
            wire.model = choice.model;
            wire.ticksPerRev = ENCODERS.find((e) => e.id === wire.model)?.ticksPerRev ?? (wire.ticksPerRev || 8192);
            this.changed(true);
          });
          if (wire.model !== "") {
            const counts = { value: wire.ticksPerRev };
            const help = "All four edges: 4 × the PPR on the box";
            this.num(box, "Counts per turn", counts, "value", "", help, 1).addEventListener("change", () => {
              if (counts.value === wire.ticksPerRev) return;
              wire.ticksPerRev = counts.value;
              wire.model = "custom";
              this.changed(true);
            });
          }
          this.num(box, "Encoder turns per part turn", wire, "ratio", ": 1");
        } else this.note(box, "Its counts per turn are set on that motor, under Ports.");
        this.check(box, "Counts backwards", wire, "flip");
      }
      this.remove(box, "encoder", setup.encoders, wire, "Port of " + wire.port);
    };
    this.each(setup.encoders, () => section, wired);
    const first = this.names("motor")[0]?.[0] as string | undefined;
    if (first === undefined) return;
    this.buttons(section, [
      "+ Rewired port",
      "An encoder port with something else plugged into it than its own motor's encoder",
      () => {
        const wire = makeEncoderWire({ port: first });
        setup.encoders.push(wire);
        this.openNew(wire);
      }
    ]);
  }

  private sensors(setup: RobotSetup) {
    const section = this.group(this.form, "sensors", "4 · Sensors", {
      note: "Where each sensor is and what it watches.",
      detail: setup.sensors.map((s) => s.device).join(", ") || "none yet"
    });
    this.each(
      setup.sensors,
      () => section,
      (sensor) => this.sensor(section, setup, sensor)
    );
    const waiting = setup.devices.filter(
      (d) => sensorKindFor(d.tag) !== null && !setup.sensors.some((s) => s.device === d.name)
    );
    this.buttons(
      section,
      ...waiting.map(
        (d) =>
          [
            "Set up " + d.name,
            "Your code reads nothing from it until then",
            () => {
              const sensor = makeSensor(sensorKindFor(d.tag)!, d.name);
              setup.sensors.push(sensor);
              this.openNew(sensor);
            }
          ] as [string, string, () => void]
      )
    );
  }

  /** What the odometry pods are: their wheels and encoders. */
  private pods(box: HTMLElement, s: Sensor) {
    const choice = { model: s.podModel };
    this.select(box, "Pod model", choice, "model", [
      ...ODOMETRY_PODS.map((p) => [p.id, p.name] as Option),
      ["custom", "Custom (type its numbers)"]
    ]).addEventListener("change", () => {
      const pod = ODOMETRY_PODS.find((p) => p.id === choice.model);
      s.podModel = choice.model;
      if (pod !== undefined) {
        s.wheelMm = pod.wheelMm;
        s.countsPerTurn = pod.countsPerTurn;
      }
      s.ticksPerInch = podTicksPerInch(s.wheelMm, s.countsPerTurn);
      this.changed(true);
    });
    const numbers = { wheelMm: s.wheelMm, countsPerTurn: s.countsPerTurn };
    const edited = () => {
      if (numbers.wheelMm === s.wheelMm && numbers.countsPerTurn === s.countsPerTurn) return;
      Object.assign(s, numbers, {
        podModel: "custom",
        ticksPerInch: podTicksPerInch(numbers.wheelMm, numbers.countsPerTurn)
      });
      this.changed(true);
    };
    this.num(box, "Pod wheel", numbers, "wheelMm", "mm", "Diameter", 1).addEventListener("change", edited);
    const help = "Encoder counts per turn of the pod's wheel";
    this.num(box, "Pod encoder", numbers, "countsPerTurn", "per turn", help, 1).addEventListener("change", edited);
    this.result(
      box,
      () => "= " + s.ticksPerInch.toFixed(1) + " counts per inch (" + (s.ticksPerInch / 25.4).toFixed(3) + " per mm)"
    );
  }

  private sensor(parent: HTMLElement, setup: RobotSetup, s: Sensor) {
    const box = this.group(parent, this.idOf(s), s.device, {
      detail: SENSOR_NAMES[s.kind],
      words: SENSOR_LABELS[s.kind]
    });
    const cls = deviceClass(setup.devices.find((d) => d.name === s.device)?.tag ?? "");
    if (cls === "digital") {
      this.select(
        box,
        "It is a",
        s,
        "kind",
        [
          ["limit", SENSOR_LABELS.limit],
          ["beam", SENSOR_LABELS.beam]
        ],
        "",
        true
      );
      this.check(
        box,
        "Reads false when it sees something",
        s,
        "activeLow",
        "REV touch sensors and most beam breaks do"
      );
    }
    const mount = () => {
      this.grid(box, ["ahead", "left", "up"], "in", [{ label: "Position", on: s, keys: ["x", "y", "z"] }]);
      this.num(box, "Faces", s, "yawDeg", "deg", "0 = forward, 90 = left");
      this.num(box, "Tilt", s, "pitchDeg", "deg", "+ looks up");
    };
    switch (s.kind) {
      case "absoluteEncoder":
        this.select(box, "Watches", s, "mechanism", this.mechanismOptions("choose…"));
        this.num(box, "Encoder turns per part turn", s, "ratio", ": 1");
        this.num(box, "Volts at a full turn", s, "fullVolts", "V", "3.3 for most analog encoders on a hub", 0.1);
        this.num(box, "Reading at position 0", s, "zero", "turns", "0 to 1 (its volts / the volts at a full turn)");
        this.num(box, "Jitter", s, "noise", "V", "How much the reading wanders (one standard deviation)", 0);
        this.check(box, "Counts backwards", s, "flip");
        break;
      case "limit":
        this.select(box, "Watches", s, "mechanism", this.mechanismOptions("choose…"));
        this.num(box, "Trips at", s, "zero", "deg / in");
        this.num(box, "Within", s, "within", "deg / in", "", 0);
        break;
      case "beam":
      case "color":
        this.num(box, "Along the ball path", s, "along", "in", "From the intake (see Balls)");
        break;
      case "distance":
        mount();
        this.num(box, "Jitter", s, "noise", "mm", "How much the reading wanders (one standard deviation)", 0);
        break;
      case "imu":
        this.select(box, "Hub logo faces", s, "logo", FACES);
        this.select(box, "USB port faces", s, "usb", FACES);
        this.num(box, "Gyro scale", s, "gyroScale", "", "Degrees it reads for each real degree");
        this.num(box, "Jitter", s, "noise", "deg", "How much the reading wanders (one standard deviation)", 0);
        break;
      case "odometry":
        this.num(box, "Forward pod, left", s, "podLeft", "in", "How far left of the robot's middle");
        this.num(box, "Sideways pod, ahead", s, "podAhead", "in", "How far ahead of the robot's middle");
        this.pods(box, s);
        if (setup.devices.find((d) => d.name === s.device)?.tag === "OctoQuadFTC") {
          const ports = Array.from({ length: 8 }, (_, i) => [i, String(i)] as Option);
          this.select(box, "Forward pod port", s, "xPort", ports);
          this.select(box, "Sideways pod port", s, "yPort", ports);
        }
        this.check(box, "Forward pod counts backwards", s, "xFlip");
        this.check(box, "Sideways pod counts backwards", s, "yFlip");
        this.num(box, "Gyro scale", s, "gyroScale", "", "Degrees it reads for each real degree");
        break;
      case "otos":
        this.grid(box, ["ahead", "left"], "in", [{ label: "Position", on: s, keys: ["x", "y"] }]);
        this.num(box, "Turned", s, "yawDeg", "deg");
        break;
      case "camera":
        mount();
        this.select(
          box,
          "Rides on",
          s,
          "mechanism",
          [
            ["", "the robot itself"],
            ...setup.mechanisms.filter((m) => m.kind === "turret").map((m): Option => [m.id, m.name])
          ],
          "On a turret, the numbers above are for the turret at 0"
        );
        this.note(
          box,
          "A Limelight finds the AprilTags under the HIVEs: tx, ty, ta and each tag's pose. It has no botpose, because those tags tip with the HIVEs. A webcam has no picture."
        );
        break;
    }
    this.remove(box, "sensor", setup.sensors, s, s.device);
  }

  private balls(setup: RobotSetup) {
    const b = setup.balls;
    const section = this.group(this.form, "balls", "5 · Balls", {
      note: "How balls get in, through and out of the robot.",
      detail: () => (b.enabled ? this.ballsText(setup) : "this robot doesn't handle balls"),
      words: "pollen nectar"
    });
    this.check(section, "This robot handles balls", b, "enabled", "", true);
    if (!b.enabled) return;
    this.check(
      section,
      "It takes NECTAR too (3.6 in)",
      b,
      "nectar",
      "Your human player then brings yours in: one for each TIP, and the rest in the last minute."
    );
    const rollers = this.mechanismOptions("choose…", ["roller", "flywheel", "other"]);
    this.num(section, "Preloaded", b, "preload", "balls", "", 0);
    const pace =
      "How fast your robot empties itself with the rollers at full speed. An estimate: film your robot shooting and count";
    this.num(
      section,
      "Shoots up to",
      b,
      "pace",
      "balls a second",
      pace,
      0.5,
      Math.floor(1 / FEED.leastBetweenShotsSec)
    );
    const intake = this.group(section, "ballsIn", "Intake");
    this.select(intake, "Roller", b, "intakeRoller", rollers, "What pulls balls in");
    this.num(intake, "Reaches from", b, "intakeFrom", "in ahead");
    this.num(intake, "to", b, "intakeTo", "in ahead");
    this.num(intake, "Width", b, "intakeWidth", "in", "", 0);
    const path = this.group(section, "ballsPath", "Path through the robot", {
      note: "Points a ball passes, from the intake to the shooter."
    });
    this.grid(
      path,
      ["ahead", "up"],
      "in",
      b.points.map((p, i) => ({ label: "Point " + (i + 1), on: p, keys: [0, 1] }))
    );
    this.buttons(
      path,
      [
        "+ Point",
        "Another one after the last",
        () => (b.points.push([...b.points[b.points.length - 1]]), this.changed(true))
      ],
      ["− Point", "Takes the last one away", () => (b.points.length > 2 && b.points.pop(), this.changed(true))]
    );
    const mechanism = (id: string) => setup.mechanisms.find((m) => m.id === id)?.name ?? "nothing yet";
    const feed = (r: (typeof b.rollers)[number], parent: HTMLElement, i: number) => {
      const box = this.group(parent, this.idOf(r), "Roller " + (i + 1), { detail: mechanism(r.mechanism) });
      this.select(box, "Turned by", r, "mechanism", rollers);
      this.num(box, "From", r, "from", "in along");
      this.num(box, "To", r, "to", "in along");
      this.num(
        box,
        "Ball speed",
        r,
        "grip",
        "× roller",
        "1 = as fast as the roller's surface (a ball between two rollers), 0.5 = rolling along a plate. A fast roller slips: " +
          "“Shoots up to” is the limit",
        0,
        1
      );
      this.remove(box, "roller", b.rollers, r, "Roller " + (i + 1));
    };
    this.each(b.rollers, () => path, feed);
    const gate = (g: (typeof b.gates)[number], parent: HTMLElement, i: number) => {
      const box = this.group(parent, this.idOf(g), "Stopper " + (i + 1), { detail: mechanism(g.mechanism) });
      this.select(box, "Moved by", g, "mechanism", this.mechanismOptions("choose…"));
      this.num(box, "Blocks at", g, "at", "in along");
      this.num(box, "Open from", g, "openFrom", "deg / in");
      this.num(box, "Open to", g, "openTo", "deg / in");
      this.remove(box, "stopper", b.gates, g, "Stopper " + (i + 1));
    };
    this.each(b.gates, () => path, gate);
    this.buttons(
      path,
      [
        "+ Roller",
        "Something that pushes balls along this path",
        () => {
          const roller = { mechanism: b.intakeRoller, from: 0, to: 10, grip: 0.5 };
          b.rollers.push(roller);
          this.openNew(roller);
        }
      ],
      [
        "+ Stopper",
        "Something that holds balls back until it opens",
        () => {
          const stopper = { mechanism: "", at: 8, openFrom: -5, openTo: 5 };
          b.gates.push(stopper);
          this.openNew(stopper);
        }
      ]
    );
    const s = b.shooter;
    const shooter = this.group(section, "ballsOut", "Shooter");
    this.select(shooter, "Flywheel", s, "flywheel", this.mechanismOptions("none", ["flywheel"]));
    this.select(shooter, "Turret", s, "turret", this.mechanismOptions("none (fixed)", ["turret"]), "", true);
    this.select(shooter, "Hood", s, "hood", this.mechanismOptions("none (fixed)", ["hood"]), "", true);
    if (s.turret !== "") this.num(shooter, "Turret axis, ahead", s, "turretX", "in");
    this.num(
      shooter,
      "Flywheel, ahead",
      s,
      "axleAhead",
      "in",
      "From the turret's axis (or the robot's middle without one)"
    );
    this.num(shooter, "Flywheel, up", s, "axleHeight", "in");
    if (s.hood === "") this.num(shooter, "Launch angle", s, "fixedDeg", "deg", "Above level (90 = straight up)");
    else this.note(shooter, "The launch angle comes from the hood: 90° minus its tilt.");
    this.select(
      shooter,
      s.hood === "" ? "Shoots toward" : "At a positive tilt, toward",
      s,
      "back",
      [
        [false, "the robot's front"],
        [true, "the robot's back"]
      ],
      s.turret === "" ? "" : "With the turret at 0"
    );
    this.select(shooter, "Ball passes", s, "passes", [
      ["front", "under or in front of the wheel (topspin)"],
      ["over", "over the wheel (backspin)"]
    ]);
    this.num(
      shooter,
      "Grip",
      s,
      "efficiency",
      "",
      "Exit speed as a share of half the wheel's surface speed. Fit it to a filmed shot.",
      0.05
    );
    const flower = this.group(section, "ballsFlower", "FLOWER arm");
    this.select(flower, "Arm", b.flower, "mechanism", this.mechanismOptions("none"));
    this.num(flower, "Tip, ahead", b.flower, "tipAhead", "in");
    this.num(flower, "Down at or below", b.flower, "downBelow", "deg");
    this.num(flower, "Time per ball", b.flower, "secondsPerBall", "s", "", 0.02);
  }

  /** "Holds 4 at the start, shoots with Flywheel" */
  private ballsText({ balls, mechanisms }: RobotSetup): string {
    const wheel = mechanisms.find((m) => m.id === balls.shooter.flywheel);
    return (
      "starts with " +
      balls.preload +
      (wheel === undefined ? ", no shooter" : ", shoots with " + wheel.name.toLowerCase())
    );
  }

  private body(setup: RobotSetup) {
    const section = this.group(this.form, "body", "6 · Weight and power", {
      detail: () => {
        const { massLb, lengthIn, widthIn } = setup.body;
        return `${massLb} lb, ${lengthIn.toFixed(1)} × ${widthIn.toFixed(1)} in, ${setup.battery.volts} V battery`;
      }
    });
    this.num(section, "Robot weight", setup.body, "massLb", "lb", "With the battery. FTC's limit is 42 lb.", 1);
    this.num(section, "Length", setup.body, "lengthIn", "in", "", 1);
    this.num(section, "Width", setup.body, "widthIn", "in", "", 1);
    this.num(section, "Frame's middle, ahead", setup.body, "aheadIn", "in", "Ahead of the middle of the drive wheels");
    this.num(section, "Balance point, ahead", setup.body, "comAheadIn", "in");
    this.num(section, "Balance point, up", setup.body, "comHeightIn", "in", "", 0);
    this.num(section, "Battery at rest", setup.battery, "volts", "V", "", 1);
    this.num(section, "Battery resistance", setup.battery, "ohms", "Ω", "About 0.08 fresh, more when old", 0.0001);
    this.num(section, "Battery size", setup.battery, "ampHours", "Ah", "", 0.1);
    this.num(
      section,
      "Servo voltage",
      setup,
      "servoVolts",
      "V",
      "5 from the hub, 6 to 7.4 from a servo power module",
      1
    );
  }
}
