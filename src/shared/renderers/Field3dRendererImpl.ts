// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import CameraControls from "camera-controls";
import * as THREE from "three";
import WorkerManager from "../../hub/WorkerManager";
import { CheeseSimAssets, Config3dField, DRAWN_FIELD } from "../CheeseSimAssets";
import type { GraphicsMode } from "../Preferences";
import { rotation3dToQuaternion, rotationSequenceToQuaternion } from "../geometry";
import { totalPoints } from "../physics/FieldScore";
import { checkArrayType, clampValue } from "../util";
import { Field3dCommand, Field3dObject, Field3dRobot } from "./Field3dRenderer";
import { makeBiobuzzField, makeBiobuzzPieces, makeHiveBar } from "./field3d/BiobuzzField";
import FollowCamera, { isFollowCamera } from "./field3d/FollowCamera";
import { applyFtcFieldDetail } from "./field3d/FtcFieldDetail";
import MenuCamera from "./field3d/MenuCamera";
import MenuStage from "./field3d/MenuStage";
import ObjectManager from "./field3d/ObjectManager";
import disposeObject from "./field3d/disposeObject";
import { FINE } from "./field3d/layers";
import { LEVELS, chooseLevels } from "./field3d/levels";
import ChipTimer from "./field3d/look/ChipTimer";
import Pace from "./field3d/look/Pace";
import Picture from "./field3d/look/Picture";
import Shadows from "./field3d/look/Shadows";
import Tiles from "./field3d/look/Tiles";
import { loadFilm } from "./field3d/look/film";
import { addLights, aimSun } from "./field3d/look/lights";
import BotManager from "./field3d/objectManagers/BotManager";
import GamePieceManager from "./field3d/objectManagers/GamePieceManager";
import GhostManager from "./field3d/objectManagers/GhostManager";
import HiveManager from "./field3d/objectManagers/HiveManager";
import RobotManager from "./field3d/objectManagers/RobotManager";
import TrajectoryManager from "./field3d/objectManagers/TrajectoryManager";
import { dressSurfaces, takeSurroundings, turnSurroundings } from "./field3d/surfaces";
import type { PackedField } from "./field3d/workers/loadField";
import { PackedMesh, unpackMesh } from "./field3d/workers/pack";
import World from "./field3d/world/World";
import { HAZE } from "./field3d/world/heaven";

const IN = 0.0254;
const GRID_COLOR = "#888";

/** A view at least this much wider than it is high shows the camera's own angle. */
const WIDE_VIEW = 1.4;

/** The world moves a little even when nothing happens (steam, stars): this often a second, and this long after the last change. */
const IDLE_FPS = 30;
const IDLE_FPS_STRUGGLING = 12;
/** Where the browser keeps how much this computer can draw (Pace.ts), for each quality. */
const PACE_KEY = "cheesescope.pace2.";
const IDLE_FOR_MS = 90000;
const FADE_SECONDS = 1.5;
/** A frame that had to wait less than this for something to draw came right after the one before (ms). */
const IN_A_ROW_MS = 8;
/** Robot code can draw on the floor in every loop. Handing the picture to the graphics card takes a while: this often is enough (ms). */
const FLOOR_MS = 60;

type PictureLook = {
  /** Samples for smooth edges, and directions and steps to look for corners in (Picture.ts). */
  samples: number;
  corners: [number, number];
  /** On a sharper screen than this the picture is drawn smaller, and enlarged (million dots). */
  most: number;
  /** The same on a Retina screen: dots across for each point of the window. It has 2, four times the work, and nobody sees them all. */
  fine: number;
  /** No more dots than this for each point of the window, after enlarging. The screen fills in the rest. */
  sharpest: number;
};
/** Low power has none: it draws straight on the canvas. */
const PICTURE: Record<Exclude<GraphicsMode, "low-power">, PictureLook> = {
  standard: { samples: 4, corners: [2, 5], most: 2.8, fine: 1.35, sharpest: 1.6 },
  cinematic: { samples: 4, corners: [3, 8], most: 5.5, fine: 1.65, sharpest: 2 }
};

export default class Field3dRendererImpl {
  private MAX_ORBIT_FOV = 160;
  private MIN_ORBIT_FOV = 10;
  /** Lowest the orbit camera and its target may go (meters above the floor): no looking from under the ground. */
  private MIN_CAMERA_HEIGHT = 0.05;
  private GROUND_BOUNDARY = new THREE.Box3(
    new THREE.Vector3(-1e5, this.MIN_CAMERA_HEIGHT, -1e5),
    new THREE.Vector3(1e5, 1e5, 1e5)
  );
  /** Low enough to see the planet over the field. */
  private ORBIT_FIELD_TARGET = new THREE.Vector3(0, 0.85, 0);
  private ORBIT_FIELD_POSITION = new THREE.Vector3(0, 1.85, -4.55);
  private ORBIT_ROBOT_TARGET = new THREE.Vector3(0, 0.25, 0);
  private ORBIT_ROBOT_POSITION = new THREE.Vector3(1, 0.5, 0.5);
  private MIN_DISTANCE = 0.5;
  /** Farther than this from what it looks at, there is nothing to see (m). */
  private MAX_DISTANCE = 26;
  private WPILIB_ROTATION = rotationSequenceToQuaternion([
    {
      axis: "x",
      degrees: -90
    },
    {
      axis: "y",
      degrees: 180
    }
  ]);
  private CAMERA_ROTATION = rotationSequenceToQuaternion([
    {
      axis: "z",
      degrees: -90
    },
    {
      axis: "y",
      degrees: -90
    }
  ]);

  private shouldResetCamera = true;
  private mode: GraphicsMode;
  private canvas: HTMLCanvasElement;
  private canvasContainer: HTMLElement;
  private alert: HTMLElement;
  private spinner: HTMLElement;

  private clock = new THREE.Clock();
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  private controls: CameraControls;
  /** Z up, like the field and robot models. */
  readonly wpilibCoordinateGroup: THREE.Group;
  /** The frame poses are given in (FTC's traditional one). */
  private wpilibFieldCoordinateGroup: THREE.Group;
  private field: THREE.Object3D | null = null;
  private fieldStagedPieces: THREE.Object3D | null = null;
  private fieldPieces: { [key: string]: THREE.Mesh[] } = {};
  /** The HIVEs that came with the field's model, level, by alliance. */
  private fieldHives: { [alliance: string]: THREE.Object3D } = {};
  private primaryRobotGroup: THREE.Group;
  private fixedCameraObj: THREE.Object3D;
  private grid: THREE.GridHelper | null = null;

  private objectManagers: {
    type: Field3dObject["type"];
    manager: ObjectManager<Field3dObject>;
    active: boolean;
  }[] = [];

  /** Something drawn on the floor (the robot code's own drawing), and which version of it. */
  private floor: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | null = null;
  private floorVersion = -1;
  private floorAt = 0;

  private shouldRender = false;
  private cameraIndex: CameraIndex = CameraIndexEnum.OrbitField;
  private orbitFov = 50;
  private primaryRobotModel = "";
  private resolutionVector = new THREE.Vector2();
  private robotLoadingCount = 0;
  private shouldLoadNewField = false;
  private isFieldLoading = false;
  private lastCameraIndex = -1;
  private lastFrameTime = 0;
  private followCamera = new FollowCamera();
  private followTime = 0;
  /** The main menu's own scene, and its camera. Null until it is needed. */
  private stage: MenuStage | null = null;
  private menuCamera = new MenuCamera();
  private menuTime = 0;
  /** What it shows, and whether there was a picture of that yet. Then where on the page that was, and how sharp. */
  private shown: "field" | "stage" | null = null;
  private isDrawn = false;
  private shownAt = new DOMRect();
  private lastShare = 1;
  private pace: Pace;
  /** How much there is of the air and the dark corners: 0 to 1. */
  private airNow = 0;
  private cornersNow = 0;
  private fadedAt = 0;
  /** Since when it had nothing to draw (ms, null = it didn't have to wait since the last frame). */
  private idleSince: number | null = null;
  private lastChange = 0;
  /** The moon of cheese the field is on, its sky, and the lamps around the field. */
  private world: World;
  private worldIsReady = false;
  private stopped = false;
  private sun: THREE.DirectionalLight;
  private tiles: Tiles;
  /** Takes the picture (null in Low power, which has no shadows either). */
  private picture: Picture | null = null;
  private shadows: Shadows | null = null;
  /** What metal and clear plastic reflect. */
  private surroundings: THREE.WebGLRenderTarget | null = null;
  private lastCanvasSize = "";
  private dots = 0;
  private timer: ChipTimer;
  private chip: string;
  private lastPeriod = "";
  /** Fields or robots changed since the last frame drawn (a frame can be skipped before it gets to them). */
  private newFieldAssets = false;
  private newRobotAssets = false;
  private lastWidth: number | null = 0;
  private lastHeight: number | null = 0;
  private lastDevicePixelRatio: number | null = null;
  private lastIsDark: boolean | null = null;
  private lastCommand: Field3dCommand | null = null;
  private lastAssets: CheeseSimAssets | null = null;
  lastFieldId: string = "";
  private keysPressed: Set<string> = new Set();

  static {
    CameraControls.install({ THREE: THREE });
  }

  constructor(
    mode: GraphicsMode,
    canvas: HTMLCanvasElement,
    canvasContainer: HTMLElement,
    alert: HTMLElement,
    spinner: HTMLElement
  ) {
    this.mode = mode;
    const kept = PACE_KEY + mode;
    this.pace = new Pace(Number(localStorage.getItem(kept)), (step) => localStorage.setItem(kept, String(step)));
    this.canvas = canvas;
    this.canvasContainer = canvasContainer;
    this.alert = alert;
    this.alert.innerText = "The robot isn't on the field yet.";
    this.spinner = spinner;
    loadFilm(mode); // Before anything is drawn
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      powerPreference: mode === "cinematic" ? "high-performance" : mode === "low-power" ? "low-power" : "default",
      // Picture.ts does both for the others, on a picture of its own
      antialias: mode === "low-power",
      depth: mode === "low-power",
      stencil: false
    });
    this.timer = new ChipTimer(this.renderer.getContext() as WebGL2RenderingContext);
    this.chip = chipName(this.renderer.getContext());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.CustomToneMapping; // Our own film
    this.renderer.shadowMap.enabled = mode !== "low-power";
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // Shadows.ts says when
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(HAZE, 14, 150);
    this.scene.matrixWorldAutoUpdate = false; // Once a frame is enough (render)

    // Change camera menu
    let startPx: [number, number] | null = null;
    canvas.addEventListener("mousedown", (event) => {
      if (event.button === 2) {
        // Right-click
        startPx = [event.clientX, event.clientY];
      }
    });
    canvas.addEventListener("mouseup", (event) => {
      if (startPx && event.clientX === startPx[0] && event.clientY === startPx[1]) {
        let robotConfig = window.assets?.robots.find((robotData) => robotData.name === this.primaryRobotModel);
        let cameraList = robotConfig === undefined ? [] : robotConfig.cameras.map((camera) => camera.name);
        window.host.send("camera-menu", {
          cameras: cameraList,
          position: [event.clientX, event.clientY],
          selected: this.cameraIndex >= cameraList.length ? CameraIndexEnum.OrbitField : this.cameraIndex,
          fov: this.orbitFov
        });
      }
      startPx = null;
    });

    // Create coordinate groups
    this.wpilibCoordinateGroup = new THREE.Group();
    this.scene.add(this.wpilibCoordinateGroup);
    this.wpilibCoordinateGroup.rotation.setFromQuaternion(this.WPILIB_ROTATION);
    this.wpilibFieldCoordinateGroup = new THREE.Group();
    this.wpilibCoordinateGroup.add(this.wpilibFieldCoordinateGroup);
    this.wpilibFieldCoordinateGroup.setRotationFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
    this.world = new World(this.renderer, mode);
    this.wpilibCoordinateGroup.add(this.world.group);
    this.sun = addLights(this.scene, this.wpilibCoordinateGroup, mode);
    if (mode !== "low-power") {
      this.shadows = new Shadows(this.renderer, this.world.backdrop);
      this.picture = new Picture(this.renderer, { ...PICTURE[mode], exposure: 1 });
    }
    this.tiles = new Tiles(this.renderer, mode, mode === "low-power" ? null : this.world.uniforms);
    void this.world.ready.then(async () => {
      if (this.stopped) return;
      if (mode !== "low-power") {
        this.surroundings = takeSurroundings(this.renderer, this.world);
        this.scene.environment = this.surroundings.texture;
      }
      await this.prepare(this.scene);
      this.worldIsReady = true;
      this.shouldRender = true;
    });

    // Create camera
    {
      const aspect = 2;
      const near = 0.15;
      const far = 1000;
      this.camera = new THREE.PerspectiveCamera(this.orbitFov, aspect, near, far);
      this.camera.layers.enable(FINE);
    }
    void this.prepare(this.world.backdrop); // While the world's pictures are on their way

    // Create controls
    {
      this.controls = new CameraControls(this.camera, canvas);
      this.controls.minDistance = this.MIN_DISTANCE;
      this.controls.maxDistance = this.MAX_DISTANCE;
      this.controls.smoothTime = 0.1;
      this.controls.draggingSmoothTime = 0.1;
      this.controls.infinityDolly = true;
      this.controls.dollyToCursor = true;
      this.controls.dollySpeed = 0.25;
      // Never under the ground: the camera stays above its target (just short of level) and the target stays above
      // the floor (world Y up; both orbit modes keep the floor at Y = 0)
      // (applied in the orbit modes only: FollowCamera places the others itself, see `orbitalCamera`)
      this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
      this.controls.setBoundary(this.GROUND_BOUNDARY);
    }

    // Create fixed camera objects
    {
      this.fixedCameraObj = new THREE.Object3D();
      this.primaryRobotGroup = new THREE.Group().add(this.fixedCameraObj);
      this.primaryRobotGroup.visible = false;
      this.wpilibFieldCoordinateGroup.add(this.primaryRobotGroup);
    }

    // Create key bindings
    window.addEventListener("keydown", (event) => {
      if (window.host.platform === "darwin" ? event.metaKey : event.ctrlKey) return;
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      ) {
        return;
      }
      if (canvasContainer.clientHeight === 0 || this.shown === "stage") return;
      this.keysPressed.add(event.code);
    });
    window.addEventListener("keyup", (event) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      ) {
        return;
      }
      this.keysPressed.delete(event.code);
    });
  }

  saveState(): unknown {
    const view = { cameraIndex: this.cameraIndex, orbitFov: this.orbitFov };
    // Closed before the first picture: the camera isn't anywhere yet
    if (this.shouldResetCamera) return view;
    let position = this.controls.getPosition(new THREE.Vector3());
    let target = this.controls.getTarget(new THREE.Vector3());
    return {
      ...view,
      cameraPosition: [position.x, position.y, position.z],
      cameraTarget: [target.x, target.y, target.z]
    };
  }

  restoreState(state: unknown) {
    if (state === null || typeof state !== "object") return;
    if ("cameraIndex" in state && typeof state.cameraIndex === "number") {
      this.cameraIndex = state.cameraIndex;
    }
    if ("orbitFov" in state && typeof state.orbitFov === "number") {
      this.orbitFov = state.orbitFov;
    }
    if (
      "cameraPosition" in state &&
      checkArrayType(state.cameraPosition, "number") &&
      (state.cameraPosition as number[]).length === 3 &&
      !(state.cameraPosition as number[]).every((x) => x === 0) &&
      "cameraTarget" in state &&
      checkArrayType(state.cameraTarget, "number") &&
      (state.cameraTarget as number[]).length === 3 &&
      !(state.cameraTarget as number[]).every((x) => x === 0)
    ) {
      this.controls.setLookAt(
        ...(state.cameraPosition as [number, number, number]),
        ...(state.cameraTarget as [number, number, number])
      );
      this.shouldResetCamera = false;
    } else {
      this.shouldResetCamera = true;
    }
    this.lastCameraIndex = this.cameraIndex; // Don't reset camera position
    this.shouldRender = true;
  }

  /** How many frames a second it draws (null = nothing moves, so it needn't), and what draws how much. */
  speed(): { fps: number | null; how: string; chipMs: number | null } {
    return {
      fps: this.pace.fps(performance.now()),
      how: this.chip + ", " + (this.dots / 1e6).toFixed(1) + " million dots, step " + this.pace.now,
      chipMs: this.timer.ms
    };
  }

  /** While a match is on, the picture stays as it is (Pace.ts). */
  hold(on: boolean) {
    this.pace.hold(on);
  }

  /** How many pictures a second the screen shows (0 = nobody knows). */
  setScreen(hertz: number) {
    this.pace.setGoal(hertz);
  }

  /** Switches the selected camera. */
  setCamera(index: number) {
    this.cameraIndex = index;
    this.shouldRender = true;
  }

  getCamera(): number {
    return this.cameraIndex;
  }

  /** There is a picture of what it shows, with the robot in it. */
  isReady(): boolean {
    return this.isDrawn && this.robotLoadingCount === 0;
  }

  /** Lays a picture of the whole field, 144 in square, on the floor (null = none). `version` changes when the picture does. */
  setFloor(canvas: HTMLCanvasElement | null, version: number) {
    if (canvas === null) {
      if (this.floor?.visible) this.shouldRender = true;
      if (this.floor !== null) this.floor.visible = false;
      return;
    }
    if (this.floor === null) {
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.floor = new THREE.Mesh(
        new THREE.PlaneGeometry(144 * 0.0254, 144 * 0.0254),
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          toneMapped: this.picture !== null // Its own colors, where the film isn't developed later
        })
      );
      this.floor.position.z = 0.012; // Clear of the tape lines
      this.floor.renderOrder = 1;
      this.wpilibFieldCoordinateGroup.add(this.floor);
    }
    if (this.floor.visible && (version === this.floorVersion || performance.now() - this.floorAt < FLOOR_MS)) return;
    this.floorAt = performance.now();
    this.floor.visible = true;
    this.floorVersion = version;
    this.floor.material.map!.needsUpdate = true;
    this.shouldRender = true;
  }

  /** Updates the orbit FOV. */
  setFov(fov: number) {
    this.orbitFov = clampValue(fov, this.MIN_ORBIT_FOV, this.MAX_ORBIT_FOV);
    this.shouldRender = true;
  }

  /** Gets the shaders of something that was just loaded ready, so the first picture with it in it doesn't take a second. */
  private async prepare(thing: THREE.Object3D) {
    await (this.picture?.prepare(thing, this.camera, this.scene) ??
      this.renderer.compileAsync(thing, this.camera, this.scene));
  }

  /** Frees the graphics card: a new engine is about to take over. */
  stop() {
    this.stopped = true;
    this.world.dispose();
    this.tiles.dispose();
    this.shadows?.dispose();
    this.surroundings?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Puts the camera where this view starts. */
  private resetCamera(field: Config3dField, animate = true) {
    animate = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const look = (from: THREE.Vector3, at: THREE.Vector3) =>
      this.controls.setLookAt(from.x, from.y, from.z, at.x, at.y, at.z, animate);
    if (this.cameraIndex === CameraIndexEnum.OrbitField) {
      look(this.ORBIT_FIELD_POSITION, this.ORBIT_FIELD_TARGET);
    } else if (this.cameraIndex === CameraIndexEnum.OrbitRobot) {
      look(this.ORBIT_ROBOT_POSITION, this.ORBIT_ROBOT_TARGET);
    }
  }

  private getField(id: string): Config3dField | null {
    if (id === DRAWN_FIELD.id) return DRAWN_FIELD;
    return window.assets?.field3ds.find((field) => field.id === id) ?? null;
  }

  private makeObjectManager(type: Field3dObject["type"]): ObjectManager<Field3dObject> {
    const args = [this.wpilibFieldCoordinateGroup, this.mode, () => (this.shouldRender = true)] as const;
    let manager: ObjectManager<Field3dObject>;
    switch (type) {
      case "robot":
        manager = new RobotManager(
          ...args,
          () => this.robotLoadingCount++,
          () => this.robotLoadingCount--
        );
        break;
      case "gamePiece":
        manager = new GamePieceManager(...args, this.fieldPieces);
        break;
      case "trajectory":
        manager = new TrajectoryManager(...args);
        break;
      case "ghost":
        manager = new GhostManager(...args);
        break;
      case "hive":
        manager = new HiveManager(...args, (alliance) => {
          if (this.lastFieldId !== DRAWN_FIELD.id) return this.fieldHives[alliance] ?? null;
          return makeHiveBar(alliance, this.mode);
        });
        break;
      case "bot":
        manager = new BotManager(...args, () => this.fieldPieces);
        break;
    }
    manager.setResolution(this.resolutionVector);
    return manager;
  }

  render(command: Field3dCommand): void {
    const stage = command.stage ?? null;
    if (this.worldIsReady && (stage !== null) !== (this.shown === "stage")) this.changeScene(stage !== null);

    // Update controls
    let delta = this.clock.getDelta();
    let controlsUpdated = false;
    if (this.keysPressed.has("KeyW")) {
      if (this.controls.distance <= this.controls.minDistance) {
        this.controls.dollyInFixed(5 * delta, false);
      } else {
        this.controls.dolly(5 * delta, false);
      }
      this.controls.update(0);
      controlsUpdated = true;
    }
    if (this.keysPressed.has("KeyS")) {
      this.controls.dolly(-5 * delta, false);
      this.controls.update(0);
      controlsUpdated = true;
    }
    if (this.keysPressed.has("KeyA")) {
      this.controls.truck(-5 * delta, 0, false);
      this.controls.update(0);
      controlsUpdated = true;
    }
    if (this.keysPressed.has("KeyD")) {
      this.controls.truck(5 * delta, 0, false);
      this.controls.update(0);
      controlsUpdated = true;
    }
    if (this.keysPressed.has("KeyQ")) {
      this.controls.elevate(-5 * delta, false);
      this.controls.update(0);
      controlsUpdated = true;
    }
    if (this.keysPressed.has("KeyE")) {
      this.controls.elevate(5 * delta, false);
      this.controls.update(0);
      controlsUpdated = true;
    }
    let rotate = (x: number, y: number) => {
      let reference = new THREE.Object3D();
      this.scene.add(reference);
      reference.position.copy(this.camera.position);
      reference.rotation.copy(this.camera.rotation);
      reference.rotateY(x);
      if (
        this.controls.polarAngle + y > this.controls.minPolarAngle + 0.2 &&
        this.controls.polarAngle + y < this.controls.maxPolarAngle - 0.2
      ) {
        reference.rotateX(y);
      }
      reference.translateZ(-this.controls.distance);
      this.controls.setTarget(reference.position.x, reference.position.y, reference.position.z, false);
      this.scene.remove(reference);
      this.controls.update(0);
      controlsUpdated = true;
    };
    if (this.keysPressed.has("KeyI")) {
      rotate(0, 2.5 * delta);
    }
    if (this.keysPressed.has("KeyK")) {
      rotate(0, -2.5 * delta);
    }
    if (this.keysPressed.has("KeyJ")) {
      rotate(2.5 * delta, 0);
    }
    if (this.keysPressed.has("KeyL")) {
      rotate(-2.5 * delta, 0);
    }
    controlsUpdated = this.controls.update(delta) || controlsUpdated;
    if (this.controls.enabled) {
      // Backstop for moves the limits above don't cover (dolly to cursor, keyboard rotate)
      const eye = this.controls.getPosition(new THREE.Vector3());
      if (eye.y < this.MIN_CAMERA_HEIGHT) {
        this.controls.setPosition(eye.x, this.MIN_CAMERA_HEIGHT, eye.z, false);
        this.controls.update(0);
        controlsUpdated = true;
      }
    }

    // Check for new parameters
    let isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    // The page replaces the command and the assets when they change, so it is enough to see whether they are the same objects
    const newAssets = window.assets !== this.lastAssets;
    const changed = (key: keyof CheeseSimAssets) =>
      newAssets && JSON.stringify(window.assets?.[key]) !== JSON.stringify(this.lastAssets?.[key]);
    if (changed("field3ds")) this.newFieldAssets = true;
    if (changed("robots")) this.newRobotAssets = true;

    if (
      this.renderer.domElement.clientWidth !== this.lastWidth ||
      this.renderer.domElement.clientHeight !== this.lastHeight ||
      window.devicePixelRatio !== this.lastDevicePixelRatio ||
      isDark !== this.lastIsDark ||
      command.field !== this.lastFieldId ||
      command !== this.lastCommand ||
      newAssets ||
      controlsUpdated
    ) {
      this.lastWidth = this.renderer.domElement.clientWidth;
      this.lastHeight = this.renderer.domElement.clientHeight;
      this.lastDevicePixelRatio = window.devicePixelRatio;
      this.lastIsDark = isDark;
      this.lastCommand = command;
      this.lastAssets = window.assets;
      this.shouldRender = true;
    }

    // Exit if not visible
    if (this.canvas.getBoundingClientRect().width === 0) {
      return; // Continue trying to render
    }

    let now = performance.now();
    if (now - this.lastFrameTime < this.pace.shortestMs) return;
    if (this.shouldRender) this.lastChange = now;
    else if (this.isIdling(now)) this.shouldRender = true;

    // Check if rendering should continue
    if (!this.shouldRender || !this.worldIsReady) {
      this.idleSince ??= now;
      return;
    }
    const still = now !== this.lastChange;
    this.lastFrameTime = now;
    this.shouldRender = false;
    const { newFieldAssets, newRobotAssets } = this;
    this.newFieldAssets = this.newRobotAssets = false;

    const fieldId = command.field;
    const fieldConfig = this.getField(fieldId);
    if (fieldConfig === null) return;

    // Reset camera on first render
    if (this.shouldResetCamera) {
      this.resetCamera(fieldConfig);
      this.shouldResetCamera = false;
    }

    // Update field
    if (fieldId !== this.lastFieldId || newFieldAssets) {
      this.shouldLoadNewField = true;
      this.lastFieldId = fieldId;
      if (this.cameraIndex < CameraIndexEnum.OrbitRobot) this.resetCamera(fieldConfig);
      if (this.grid !== null) {
        this.wpilibCoordinateGroup.remove(this.grid);
        this.grid.dispose();
        this.grid = null;
      }
      if (fieldConfig.useGrid) {
        // One square per tile
        this.grid = new THREE.GridHelper(fieldConfig.widthInches * IN, 6, GRID_COLOR, GRID_COLOR);
        (this.grid.material as THREE.Material).toneMapped = true;
        this.grid.rotateX(Math.PI / 2);
        this.wpilibCoordinateGroup.add(this.grid);
      }
    }
    if (this.shouldLoadNewField && !this.isFieldLoading) {
      this.shouldLoadNewField = false;

      // Remove old field
      if (this.field) {
        this.wpilibCoordinateGroup.remove(this.field);
        disposeObject(this.field);
      }
      if (this.fieldStagedPieces) {
        this.wpilibCoordinateGroup.remove(this.fieldStagedPieces);
        disposeObject(this.fieldStagedPieces);
      }

      // Insert new field
      let newFieldPieces: typeof this.fieldPieces = {};
      let newHives: typeof this.fieldHives = {};
      let newFieldReady = () => {
        // Add new field
        if (this.field) {
          this.wpilibCoordinateGroup.add(this.field);
          if (this.fieldStagedPieces !== null) this.wpilibCoordinateGroup.add(this.fieldStagedPieces);
        }

        // Reset game piece objects
        this.objectManagers.filter((entry) => entry.type === "gamePiece").forEach((entry) => entry.manager.dispose());
        this.objectManagers = this.objectManagers.filter((entry) => entry.type !== "gamePiece");
        Object.values(this.fieldPieces)
          .flat()
          .forEach((mesh) => disposeObject(mesh));
        this.fieldPieces = newFieldPieces;

        // The HIVEs are this field's own now
        this.objectManagers.filter((entry) => entry.type === "hive").forEach((entry) => entry.manager.dispose());
        this.objectManagers = this.objectManagers.filter((entry) => entry.type !== "hive");
        Object.values(this.fieldHives).forEach((hive) => disposeObject(hive));
        this.fieldHives = newHives;

        // Render new frame
        this.shouldRender = true;
      };

      // Load new field
      const detail = (root: THREE.Object3D) => {
        applyFtcFieldDetail(root, this.renderer.capabilities.getMaxAnisotropy(), this.mode);
        root.traverse((mesh) => {
          if (mesh instanceof THREE.Mesh && mesh.name === "carpet") this.tiles.dress(mesh);
        });
      };
      if (fieldId === DRAWN_FIELD.id) {
        this.field = makeBiobuzzField(this.mode);
        detail(this.field);
        newFieldPieces = makeBiobuzzPieces(this.mode);
        this.fieldStagedPieces = new THREE.Object3D();
        newFieldReady();
      } else {
        this.isFieldLoading = true;
        WorkerManager.request("../bundles/loadField.js", { fieldConfig: fieldConfig, mode: this.mode }).then(
          async (packed: PackedField) => {
            const unpack = (meshes: PackedMesh[], what: "field" | "ball" = "field") => {
              const group = new THREE.Group();
              if (meshes.length > 0) group.add(...meshes.map(unpackMesh));
              dressSurfaces(group, this.mode, what);
              detail(group);
              return group;
            };
            this.field = unpack(packed.field);
            this.fieldStagedPieces = unpack(packed.stagedPieces);
            for (const [name, meshes] of Object.entries(packed.pieces))
              newFieldPieces[name] = unpack(meshes, "ball").children as THREE.Mesh[];
            for (const [alliance, meshes] of Object.entries(packed.hives)) newHives[alliance] = unpack(meshes);
            await this.prepare(this.field);
            newFieldReady();
            this.isFieldLoading = false;
          }
        );
      }
    }

    // Update primary robot
    const robot = command.objects.find((object): object is Field3dRobot => object.type === "robot");
    this.primaryRobotGroup.visible = robot !== undefined;
    if (robot !== undefined) {
      this.primaryRobotModel = robot.model;
      this.primaryRobotGroup.position.set(...robot.pose.translation);
      this.primaryRobotGroup.rotation.setFromQuaternion(rotation3dToQuaternion(robot.pose.rotation));
    }

    // The lamps celebrate the winner
    const period = command.score?.period ?? "";
    if (command.score !== null && period === "FINAL" && this.lastPeriod === "TELEOP") {
      const [red, blue] = [totalPoints(command.score.red.made), totalPoints(command.score.blue.made)];
      this.world.matchOver(red === blue ? ["red", "blue"] : [red > blue ? "red" : "blue"]);
    }
    this.lastPeriod = period;

    // Update staged game pieces
    if (this.fieldStagedPieces !== null) {
      this.fieldStagedPieces.visible = stage === null && command.objects.every((object) => object.type !== "gamePiece");
    }
    if (this.field !== null) this.field.visible = stage === null;
    if (this.grid !== null) this.grid.visible = stage === null;

    // Update object managers
    this.objectManagers.forEach((entry) => (entry.active = false));
    command.objects.forEach((object) => {
      let entry = this.objectManagers.find(
        (entry) =>
          !entry.active &&
          entry.type === object.type &&
          (object.type !== "robot" || object.model === (entry.manager as RobotManager).getModel())
      );
      if (entry === undefined) {
        entry = this.objectManagers.find((entry) => !entry.active && entry.type === object.type);
      }
      if (entry === undefined) {
        entry = {
          type: object.type,
          manager: this.makeObjectManager(object.type),
          active: true
        };
        this.objectManagers.push(entry);
      } else {
        entry.active = true;
      }
      if (newRobotAssets && entry.type === "robot") {
        (entry.manager as RobotManager).newAssets();
      }
      entry.manager.setObjectData(object);
    });
    this.objectManagers
      .filter((entry) => !entry.active)
      .forEach((entry) => {
        entry.manager.dispose();
      });
    this.objectManagers = this.objectManagers.filter((entry) => entry.active);

    // The main menu's scene has a camera of its own
    if (stage !== null) {
      const seconds = clampValue((now - this.menuTime) / 1000, 0, 0.1);
      this.menuTime = now;
      this.stage!.update(now / 1000, stage.turn);
      this.camera.aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      if (this.menuCamera.update(this.camera, stage, seconds)) this.shouldRender = true;
      if (!this.alert.hidden) this.alert.hidden = true;
    }
    // Set camera for fixed views
    else {
      // Reset camera index if invalid
      let robotConfig = window.assets?.robots.find((robotData) => robotData.name === this.primaryRobotModel);
      if (robotConfig !== undefined && this.cameraIndex >= robotConfig.cameras.length)
        this.cameraIndex = CameraIndexEnum.OrbitField;

      // Update camera controls
      let orbitalCamera =
        this.cameraIndex === CameraIndexEnum.OrbitField || this.cameraIndex === CameraIndexEnum.OrbitRobot;
      const followCamera = isFollowCamera(this.cameraIndex);
      if (orbitalCamera !== this.controls.enabled) {
        this.controls.enabled = orbitalCamera;
        this.controls.setBoundary(orbitalCamera ? this.GROUND_BOUNDARY : undefined);
      }

      // Update container and camera based on mode
      let fov = this.orbitFov;
      if (!followCamera) this.followCamera.leave();
      if (orbitalCamera || followCamera) {
        if (this.canvas.classList.contains("fixed")) {
          this.canvas.classList.remove("fixed");
          this.canvasContainer.classList.remove("fixed");
          this.canvas.style.width = this.canvas.style.height = "";
        }

        // Record camera position in current coordinate frame
        let cameraRefPosition = new THREE.Object3D();
        let cameraRefTarget = new THREE.Object3D();
        if (this.cameraIndex !== this.lastCameraIndex) {
          this.wpilibCoordinateGroup.add(cameraRefPosition, cameraRefTarget);
          cameraRefPosition.position.copy(
            this.wpilibCoordinateGroup.worldToLocal(this.controls.getPosition(new THREE.Vector3()))
          );
          cameraRefTarget.position.copy(
            this.wpilibCoordinateGroup.worldToLocal(this.controls.getTarget(new THREE.Vector3()))
          );
        }

        // Reset location
        if (this.cameraIndex === CameraIndexEnum.OrbitField || followCamera) {
          // Reset to default origin
          this.wpilibCoordinateGroup.position.set(0, 0, 0);
          this.wpilibCoordinateGroup.rotation.setFromQuaternion(this.WPILIB_ROTATION);
        } else if (this.primaryRobotGroup.visible) {
          // Shift based on robot location
          this.wpilibCoordinateGroup.position.set(0, 0, 0);
          this.wpilibCoordinateGroup.rotation.setFromQuaternion(new THREE.Quaternion());
          let position = this.primaryRobotGroup.getWorldPosition(new THREE.Vector3());
          let rotation = this.primaryRobotGroup
            .getWorldQuaternion(new THREE.Quaternion())
            .multiply(this.WPILIB_ROTATION);
          position.negate();
          rotation.invert();
          this.wpilibCoordinateGroup.position.copy(position.clone().applyQuaternion(rotation));
          this.wpilibCoordinateGroup.rotation.setFromQuaternion(rotation);
        }

        // Switch camera position to new coordinate frame without animation
        if (this.cameraIndex !== this.lastCameraIndex) {
          let newPosition = cameraRefPosition.getWorldPosition(new THREE.Vector3());
          let newTarget = cameraRefTarget.getWorldPosition(new THREE.Vector3());
          this.controls.setLookAt(newPosition.x, newPosition.y, newPosition.z, newTarget.x, newTarget.y, newTarget.z);
          this.controls.update(0);
        }

        // Reset coordinate frame with animation
        if (this.cameraIndex !== this.lastCameraIndex) this.resetCamera(fieldConfig, this.lastCameraIndex < 0);

        if (followCamera) {
          const seconds = (now - this.followTime) / 1000;
          this.followTime = now;
          this.scene.updateMatrixWorld();
          const follow = this.primaryRobotGroup.visible ? this.primaryRobotGroup : null;
          if (this.followCamera.update(this.camera, this.cameraIndex, follow, seconds)) this.shouldRender = true;
        }
      } else {
        this.canvas.classList.add("fixed");
        this.canvasContainer.classList.add("fixed");

        // Get fixed aspect ratio and FOV
        let cameraConfig = robotConfig?.cameras[this.cameraIndex];
        let aspectRatio = cameraConfig === undefined ? 4 / 3 : cameraConfig.resolution[0] / cameraConfig.resolution[1];
        if (cameraConfig !== undefined) fov = cameraConfig.fov / aspectRatio;
        let parentAspectRatio = this.canvas.parentElement
          ? this.canvas.parentElement.clientWidth / this.canvas.parentElement.clientHeight
          : aspectRatio;
        if (aspectRatio > parentAspectRatio) {
          this.canvas.style.width = "100%";
          this.canvas.style.height = ((parentAspectRatio / aspectRatio) * 100).toString() + "%";
        } else {
          this.canvas.style.width = ((aspectRatio / parentAspectRatio) * 100).toString() + "%";
          this.canvas.style.height = "100%";
        }

        // Update camera position
        let referenceObj: THREE.Object3D | null = null;
        if (this.primaryRobotGroup.visible && cameraConfig !== undefined) {
          this.fixedCameraObj.position.set(...cameraConfig.position);
          this.fixedCameraObj.rotation.setFromQuaternion(
            rotationSequenceToQuaternion(cameraConfig.rotations).multiply(this.CAMERA_ROTATION)
          );
          referenceObj = this.fixedCameraObj;
        }
        if (referenceObj) {
          this.camera.position.copy(referenceObj.getWorldPosition(new THREE.Vector3()));
          this.camera.quaternion.copy(referenceObj.getWorldQuaternion(new THREE.Quaternion()));
        }
      }

      // Update camera alert (writing to the page is slow, even what is there already)
      const isFine = this.cameraIndex === CameraIndexEnum.OrbitField || followCamera || this.primaryRobotGroup.visible;
      if (this.alert.hidden !== isFine) this.alert.hidden = isFine;

      // Beside a dashboard the view is narrow: look wider, so the field still fits
      if (orbitalCamera || followCamera) {
        const narrow = clampValue((WIDE_VIEW * this.canvas.clientHeight) / (this.canvas.clientWidth || 1), 1, 1.8);
        fov = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * narrow) * (180 / Math.PI);
      }

      // Update camera FOV
      if (fov !== this.camera.fov) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }

      this.lastCameraIndex = this.cameraIndex;
    }

    // Update spinner
    if (this.robotLoadingCount > 0 || this.isFieldLoading) {
      this.spinner.classList.add("visible");
      this.spinner.classList.add("animating");
    } else if (this.spinner.classList.contains("visible")) {
      this.spinner.classList.remove("visible");
      window.setTimeout(() => this.spinner.classList.remove("animating"), 250);
    }

    // Render new frame
    this.pace.drew(now, this.idleSince === null || now - this.idleSince < IN_A_ROW_MS);
    this.idleSince = null;
    const { clientWidth, clientHeight } = this.canvas;
    this.pace.setFine(window.devicePixelRatio > 1.6 && this.picture !== null);
    // Sizing the canvas throws its memory away, even to the size it has: only when something changed
    const pixelRatio =
      this.picture === null
        ? Math.min(window.devicePixelRatio, 1.25) * this.pace.share
        : Math.min(window.devicePixelRatio, PICTURE[this.mode as keyof typeof PICTURE].sharpest);
    const size = [clientWidth, clientHeight, pixelRatio].join();
    if (size !== this.lastCanvasSize) {
      this.lastCanvasSize = size;
      this.shownAt = this.canvas.getBoundingClientRect();
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(clientWidth, clientHeight, false);
      this.camera.aspect = clientWidth / clientHeight;
      this.camera.updateProjectionMatrix();
      this.resolutionVector.set(clientWidth, clientHeight);
      this.objectManagers.forEach((entry) => {
        entry.manager.setResolution(this.resolutionVector);
      });
    }
    const dots = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    let share = this.pace.share;
    if (this.mode !== "low-power") {
      const { most, fine } = PICTURE[this.mode];
      share *= Math.min(1, Math.sqrt((most * 1e6) / Math.max(1, dots.x * dots.y)), fine / pixelRatio);
    }
    this.lastShare = share;
    this.dots = dots.x * dots.y * (this.picture === null ? 1 : share * share);
    turnSurroundings(this.scene, this.wpilibCoordinateGroup);
    // The lamps are placed around an FTC field
    if (this.world.lamps !== null) this.world.lamps.group.visible = stage === null && fieldId.startsWith("FTC:");
    const height = dots.y * (this.picture === null ? 1 : share);
    // What the pace gives up or takes back fades out and in
    const seconds = clampValue((now - this.fadedAt) / 1000, 0, 0.1);
    this.fadedAt = now;
    const fade = (from: number, to: boolean) => clampValue(from + (to ? seconds : -seconds) / FADE_SECONDS, 0, 1);
    this.airNow = fade(this.airNow, this.pace.air);
    this.cornersNow = fade(this.cornersNow, this.pace.corners);
    this.world.update(now / 1000, this.camera, height, this.sun, this.airNow);
    // Everything is where it is now, for every pass of this frame
    this.scene.updateMatrixWorld();
    const seen = {
      eye: this.camera.getWorldPosition(new THREE.Vector3()),
      dot: (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / Math.max(1, height)
    };
    if (this.field !== null) chooseLevels(this.field.children, LEVELS[this.mode], seen);
    for (const { manager } of this.objectManagers) manager.look(seen);
    this.timer.begin();
    // Nothing on the field moves while the world idles: its shadows are still good
    if (!still) this.shadows?.draw();
    this.draw();
    this.timer.end();
    this.shown = stage === null ? "field" : "stage";
    this.isDrawn = true;
  }

  private draw() {
    if (this.picture === null) this.renderer.render(this.scene, this.camera);
    else this.picture.render(this.scene, this.camera, this.lastShare, this.cornersNow, this.pace.samples);
  }

  /** From the field to the main menu's own scene, or back: the old picture stays over the new one and fades. */
  private changeScene(toStage: boolean) {
    if (this.isDrawn) this.fadeLast();
    if (toStage && this.stage === null) {
      this.stage = new MenuStage(this.mode);
      this.wpilibCoordinateGroup.add(this.stage.group);
    }
    if (this.stage !== null) this.stage.group.visible = toStage;
    this.world.leave(toStage);
    aimSun(this.sun, toStage ? "stage" : "field");
    if (toStage) {
      // Whatever your camera did with the world and the canvas. It does so again when you come back
      this.wpilibCoordinateGroup.position.set(0, 0, 0);
      this.wpilibCoordinateGroup.rotation.setFromQuaternion(this.WPILIB_ROTATION);
      this.canvas.classList.remove("fixed");
      this.canvasContainer.classList.remove("fixed");
      this.canvas.style.width = this.canvas.style.height = "";
    }
    this.shown = toStage ? "stage" : "field";
    this.isDrawn = false;
    this.shouldRender = true;
  }

  /** Draws the last picture once more (the browser only lets it be copied right after that) and lets it fade. */
  private fadeLast() {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    this.draw();
    const last = document.createElement("canvas");
    last.className = "last-picture";
    last.width = this.canvas.width;
    last.height = this.canvas.height;
    last.getContext("2d")!.drawImage(this.canvas, 0, 0);
    const { left, top, width, height } = this.shownAt;
    last.style.cssText = `left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
    document.body.append(last);
    last.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 650, easing: "ease-in-out" }).onfinish = () =>
      last.remove();
  }

  /** Is it time to draw a frame just because the world is alive? */
  private isIdling(now: number): boolean {
    return (
      this.mode !== "low-power" &&
      now - this.lastFrameTime > 1000 / (this.pace.isStruggling ? IDLE_FPS_STRUGGLING : IDLE_FPS) - 5 &&
      now - this.lastChange < IDLE_FOR_MS &&
      document.hasFocus() &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }
}

/** The graphics chip's own name, out of something like "ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)". */
function chipName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const all = String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  if (/swiftshader|software|llvmpipe|basic render/i.test(all)) return "no graphics chip";
  const name = /Renderer: ([^,)]+)/.exec(all)?.[1] ?? /ANGLE \([^,]+, ([^,]+)/.exec(all)?.[1] ?? all;
  const by = /Metal|OpenGL|Vulkan|D3D11/.exec(all)?.[0] ?? "";
  return (name.replace(/\s*(\(0x|Direct3D|OpenGL|\().*$/, "").trim() + " " + by).trim();
}

type CameraIndex = number | CameraIndexEnum;
enum CameraIndexEnum {
  OrbitField = -1,
  OrbitRobot = -2
}
