// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The app: one window that runs the Drive Sim, its menus and its settings. */

import {
  BrowserWindow,
  Menu,
  MenuItemConstructorOptions,
  app,
  dialog,
  ipcMain,
  nativeTheme,
  screen,
  session,
  shell
} from "electron";
import fs from "fs";
import path from "path";
import { version as VERSION } from "../../../package.json";
import type Preferences from "../../shared/Preferences";
import type { Envelope, ToMain } from "../../shared/WindowMessages";
import { APP_ROOT, RESOURCES, WINDOW_FILENAME, WINDOW_ICON } from "./ElectronConstants";
import { getUserAssetsPath, loadAssets } from "./assetLoader";
import { importFieldCad } from "./fieldCad";
import { addMatchSound, readMatchSounds, showMatchSounds } from "./matchSounds";
import { importRobotCad } from "./robotCad";
import { handleSimMessage, stopSim } from "./robotSim";
import { changePreferences, getPreferences } from "./settings";
import { send } from "./windowMessages";

const SOURCE_CODE = "https://github.com/FriesCoin/SolversScope";
const CREDITS =
  "Made by FTC Team 11997 Chopped Cheese in Space. Based on SolversScope by FTC Team 23511 Seattle Solvers, " +
  "which is based on AdvantageScope by Littleton Robotics.";
/** The title bar, before the page paints it (--cs-window in www/tokens.css). */
const WINDOW_COLORS = { dark: "#1a1228", light: "#e7dcf5" };
const MAC = process.platform === "darwin";

// A computer with two graphics chips starts apps on the weak one unless they ask for the other. (An Apple chip is only one)
if (getPreferences().graphics !== "low-power" && !(MAC && process.arch === "arm64"))
  app.commandLine.appendSwitch("force_high_performance_gpu");
// Chromium draws without the graphics card if it isn't sure about its driver. That is slower than any driver
app.commandLine.appendSwitch("ignore-gpu-blocklist");
// A Mac draws with Metal. (Chromium does that by itself, unless something talked it out of it)
if (MAC && !app.commandLine.hasSwitch("use-angle")) app.commandLine.appendSwitch("use-angle", "metal");

let main: BrowserWindow | null = null;
let guide: BrowserWindow | null = null;
/** The main menu fills the window. It is dark in both themes. */
let atMenu = false;

// ------------------------------------------------------------------------------------------------ The window

function windowColor(): string {
  return WINDOW_COLORS[getPreferences().theme];
}

type Bounds = { x?: number; y?: number; width: number; height: number; maximized?: boolean };

/** Where the window was last time, if that is still on a screen. */
function lastBounds(): Bounds {
  try {
    const saved: Bounds = JSON.parse(fs.readFileSync(WINDOW_FILENAME, "utf-8"));
    const { x, y } = saved;
    const visible = screen.getAllDisplays().some(({ workArea: a }) => {
      return x! + 80 > a.x && x! < a.x + a.width - 80 && y! >= a.y - 10 && y! < a.y + a.height - 40;
    });
    if (visible && saved.width >= 600 && saved.height >= 400) return saved;
  } catch {
    // First start
  }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(1440, width), height: Math.min(900, height) };
}

/** Chromium's spell checker downloads dictionaries as soon as it starts, even if no window uses it (Windows and Linux). */
function noDictionaries() {
  session.defaultSession.setSpellCheckerEnabled(false);
  session.defaultSession.setSpellCheckerLanguages([]);
}

function createWindow() {
  const { maximized, ...bounds } = lastBounds();
  const window = new BrowserWindow({
    ...bounds,
    title: "CheeseSim",
    minWidth: 820,
    minHeight: 520,
    show: false,
    icon: WINDOW_ICON,
    backgroundColor: windowColor(),
    titleBarStyle: MAC ? "hiddenInset" : process.platform === "win32" ? "hidden" : "default",
    trafficLightPosition: { x: 14, y: 14 },
    titleBarOverlay: process.platform === "win32" ? overlay() : false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      // The robot keeps running (and drawing) while you look at another window
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  main = window;
  if (maximized) window.maximize();
  window.once("ready-to-show", () => window.show());
  window.on("close", () => {
    const state: Bounds = { ...window.getNormalBounds(), maximized: window.isMaximized() };
    fs.writeFileSync(WINDOW_FILENAME, JSON.stringify(state));
  });
  window.once("closed", () => {
    stopSim();
    main = null;
    guide?.close();
  });
  for (const event of ["minimize", "hide"] as const) window.on(event as "hide", () => send(window, "hidden", true));
  for (const event of ["restore", "show"] as const) window.on(event as "show", () => send(window, "hidden", false));
  window.on("moved", sendScreen);
  window.on("enter-full-screen", () => send(window, "fullscreen", true));
  window.on("leave-full-screen", () => send(window, "fullscreen", false));
  // A reload starts over: the page builds its robot again
  window.webContents.on("did-start-navigation", (event) => {
    if (event.isMainFrame && !event.isSameDocument) stopSim();
  });
  openLinksInBrowser(window);
  window.loadFile(path.join(APP_ROOT, "www", "hub.html"));
}

/** How many pictures a second the screen shows that the window is on. */
function sendScreen() {
  if (main !== null) send(main, "screen", screen.getDisplayMatching(main.getBounds()).displayFrequency);
}

/** An Intel version on an Apple chip is translated while it runs: many times slower, and nothing else says so. */
function tellIntelVersion() {
  dialog.showMessageBox({
    type: "warning",
    message: "CheeseSim runs slowly: this is the version for Intel Macs",
    detail: app.isPackaged
      ? "Your Mac has an Apple chip (M1 or newer). Get the version for Apple chips, and it will be much faster."
      : "Your Mac has an Apple chip (M1 or newer), but its Node.js is for Intel. Install Node.js for Apple chips from " +
        "nodejs.org, delete the node_modules folder, and run npm install again."
  });
}

function overlay(): Electron.TitleBarOverlay {
  const dark = atMenu || getPreferences().theme === "dark";
  return { color: "#00000000", symbolColor: dark ? "#f4eefc" : "#2a1b45", height: 44 };
}

function openLinksInBrowser(window: BrowserWindow) {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

function openGuide() {
  if (guide !== null) {
    guide.focus();
    return;
  }
  guide = new BrowserWindow({
    title: "How to use CheeseSim",
    width: 860,
    height: 820,
    minWidth: 480,
    icon: WINDOW_ICON,
    backgroundColor: windowColor(),
    autoHideMenuBar: true
  });
  guide.once("closed", () => (guide = null));
  openLinksInBrowser(guide);
  guide.loadFile(path.join(APP_ROOT, "www", "guide", "index.html"));
}

// ------------------------------------------------------------------------------------------------ Messages from the page

ipcMain.on("ready", (event) => {
  if (main === null || event.sender !== main.webContents) return;
  send(main, "version", VERSION);
  send(main, "preferences", getPreferences());
  send(main, "assets", loadAssets());
  send(main, "match-sounds", readMatchSounds());
  send(main, "fullscreen", main.isFullScreen());
  sendScreen();
});

ipcMain.on("to-main", (event, message: Envelope<ToMain>) => {
  if (main === null || event.sender !== main.webContents) return;
  const window = main;
  switch (message.name) {
    case "sim":
      handleSimMessage(window, message.data, () => send(window, "assets", loadAssets()));
      break;
    case "import-cad":
      importCad(message.data);
      break;
    case "import-field":
      importField(message.data);
      break;
    case "open-code":
      if (/\.(java|kt)$/.test(message.data) && fs.existsSync(message.data)) shell.openPath(message.data);
      break;
    case "add-match-sound":
      if (addMatchSound(message.data.path, message.data.name)) send(window, "match-sounds", readMatchSounds());
      break;
    case "guide":
      openGuide();
      break;
    case "set-preferences":
      setPreferences(message.data);
      break;
    case "full-screen":
      window.setFullScreen(message.data);
      break;
    case "at-menu":
      atMenu = message.data;
      if (process.platform === "win32") window.setTitleBarOverlay(overlay());
      break;
    case "quit":
      app.quit();
      break;
    case "settings-menu":
      Menu.buildFromTemplate(settingsMenu()).popup({ window, ...message.data });
      break;
    case "camera-menu":
      Menu.buildFromTemplate(cameraMenu(window, message.data)).popup({
        window,
        x: Math.round(message.data.position[0]),
        y: Math.round(message.data.position[1])
      });
      break;
    case "alert":
      dialog.showMessageBox(window, { type: "info", message: message.data.title, detail: message.data.text });
      break;
  }
});

async function importField(files: string[] | null) {
  if (main === null) return;
  const window = main;
  if (await importFieldCad(window, files)) send(window, "assets", loadAssets());
}

async function importCad(file: string | null) {
  if (main === null) return;
  const window = main;
  const name = await importRobotCad(window, file);
  if (name === null) return;
  send(window, "assets", loadAssets());
  send(window, "sim-cad", name);
}

// ------------------------------------------------------------------------------------------------ Menus

function setPreferences(change: Partial<Preferences>) {
  const preferences = changePreferences(change);
  nativeTheme.themeSource = preferences.theme;
  if (main !== null) {
    send(main, "preferences", preferences);
    main.setBackgroundColor(windowColor());
    if (process.platform === "win32") main.setTitleBarOverlay(overlay());
  }
  buildMenu();
}

function choices<K extends "theme" | "graphics">(key: K, options: [Preferences[K], string][]) {
  return options.map(
    ([value, label]): MenuItemConstructorOptions => ({
      label,
      type: "radio",
      checked: getPreferences()[key] === value,
      click: () => setPreferences({ [key]: value } as Partial<Preferences>)
    })
  );
}

const themeItem = (): MenuItemConstructorOptions => ({
  label: "Theme",
  submenu: choices("theme", [
    ["dark", "Dark"],
    ["light", "Light"]
  ])
});
const graphicsItem = (): MenuItemConstructorOptions => ({
  label: "Graphics",
  submenu: [
    ...choices("graphics", [
      ["low-power", "Low power"],
      ["standard", "Standard"],
      ["cinematic", "Cinematic (needs a good graphics card)"]
    ]),
    { type: "separator" },
    { label: "Show or Hide Frame Rate", click: () => main !== null && send(main, "frame-rate", null) }
  ]
});
const cadItems = (): MenuItemConstructorOptions[] => [
  { label: "Import Robot CAD…", click: () => importCad(null) },
  { label: "Import Field CAD…", click: () => importField(null) },
  {
    label: "Reload Robot CAD",
    click: () => {
      if (main !== null) send(main, "assets", loadAssets());
    }
  },
  {
    label: "Show Robot CAD Folder",
    click: () => {
      fs.mkdirSync(getUserAssetsPath(), { recursive: true });
      shell.openPath(getUserAssetsPath());
    }
  }
];
const soundsItem = (): MenuItemConstructorOptions => ({
  label: "Match Sounds Folder",
  click: () => {
    showMatchSounds();
    main?.once("focus", () => {
      if (main !== null) send(main, "match-sounds", readMatchSounds());
    });
  }
});
const guideItem = (): MenuItemConstructorOptions => ({
  label: "How to Use CheeseSim",
  accelerator: "F1",
  click: openGuide
});
const aboutItem = (): MenuItemConstructorOptions => ({ label: "About CheeseSim", click: showAbout });

/** The gear in the top bar. */
function settingsMenu(): MenuItemConstructorOptions[] {
  return [
    themeItem(),
    graphicsItem(),
    { type: "separator" },
    ...cadItems(),
    soundsItem(),
    { type: "separator" },
    guideItem(),
    aboutItem()
  ];
}

function buildMenu() {
  const template: MenuItemConstructorOptions[] = [
    ...(MAC
      ? [
          {
            role: "appMenu" as const,
            submenu: [
              aboutItem(),
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const }
            ]
          }
        ]
      : []),
    { label: "File", submenu: [...cadItems(), soundsItem(), { type: "separator" }, { role: MAC ? "close" : "quit" }] },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        themeItem(),
        graphicsItem(),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" }
      ]
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        guideItem(),
        { label: "Source Code", click: () => shell.openExternal(SOURCE_CODE) },
        { label: "Report a Problem", click: () => shell.openExternal(SOURCE_CODE + "/issues") },
        { label: "Licenses", click: () => shell.openPath(path.join(RESOURCES, "ThirdPartyLicenses.txt")) },
        ...(MAC ? [] : [aboutItem()])
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function cameraMenu(
  window: BrowserWindow,
  { cameras, selected, fov }: ToMain["camera-menu"]
): MenuItemConstructorOptions[] {
  const view = (index: number, label: string): MenuItemConstructorOptions => ({
    label,
    type: "checkbox",
    checked: index === selected,
    click: () => send(window, "camera", index)
  });
  // The numbers are Field3dRendererImpl's CameraIndex
  return [
    view(-1, "Around the field"),
    view(-2, "Around the robot"),
    // These three: FollowCamera.ts
    view(-11, "Behind the robot"),
    view(-12, "From above"),
    view(-13, "TV camera"),
    {
      label: "Driver's view",
      submenu: [
        view(-14, "Blue"),
        view(-15, "Red"),
        view(-4, "Blue left"),
        view(-5, "Blue right"),
        view(-6, "Red left"),
        view(-7, "Red right")
      ]
    },
    ...cameras.map((name, i) => view(i, name)),
    { type: "separator" },
    {
      label: "Zoom",
      submenu: [30, 40, 50, 65, 80, 100].map((angle) => ({
        label: angle + "°" + (angle === 50 ? " (normal)" : ""),
        type: "checkbox" as const,
        checked: Math.round(fov) === angle,
        click: () => send(window, "fov", angle)
      }))
    }
  ];
}

function showAbout() {
  dialog.showMessageBox({
    type: "info",
    title: "About",
    message: "CheeseSim " + VERSION,
    detail:
      CREDITS +
      "\n\nElectron " +
      process.versions.electron +
      " on " +
      process.platform +
      " " +
      process.arch +
      (app.isPackaged ? "" : ", run from source"),
    icon: WINDOW_ICON
  });
}

// ------------------------------------------------------------------------------------------------ Start

app.setName("CheeseSim");
// The simulated robot's web servers can only be open once
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (main?.isMinimized()) main.restore();
    main?.focus();
  });
  app.whenReady().then(() => {
    // Run from source, the Dock would show Electron's own icon
    if (MAC && !app.isPackaged) app.dock?.setIcon(path.join(APP_ROOT, "icons/dock-icon.png"));
    nativeTheme.themeSource = getPreferences().theme;
    noDictionaries();
    buildMenu();
    createWindow();
    if (MAC && app.runningUnderARM64Translation) tellIntelVersion();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", (event) => {
    // The robot's process has a moment to end what it started. Else Gradle would go on building
    const ending = stopSim();
    if (ending === null) return;
    event.preventDefault();
    void ending.then(() => app.quit());
  });
}
