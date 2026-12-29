// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import CameraControls from "camera-controls";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import WorkerManager from "../../hub/WorkerManager";
import { CheeseScopeAssets, Config3dField, DRAWN_FIELD } from "../CheeseScopeAssets";
import type { GraphicsMode } from "../Preferences";
import { rotation3dToQuaternion, rotationSequenceToQuaternion } from "../geometry";
import { themeColor } from "../themeColors";
import { checkArrayType, clampValue } from "../util";
import { Field3dCommand, Field3dObject, Field3dRobot } from "./Field3dRenderer";
import { makeBiobuzzField, makeBiobuzzPieces, makeHiveBar } from "./field3d/BiobuzzField";
import FollowCamera, { isFollowCamera } from "./field3d/FollowCamera";
import { applyFtcFieldDetail } from "./field3d/FtcFieldDetail";
import MoonArena from "./field3d/MoonArena";
import ObjectManager from "./field3d/ObjectManager";
import Sharpness from "./field3d/Sharpness";
import disposeObject from "./field3d/disposeObject";
import BotManager from "./field3d/objectManagers/BotManager";
import GamePieceManager from "./field3d/objectManagers/GamePieceManager";
import GhostManager from "./field3d/objectManagers/GhostManager";
import HiveManager from "./field3d/objectManagers/HiveManager";
import RobotManager from "./field3d/objectManagers/RobotManager";
import TrajectoryManager from "./field3d/objectManagers/TrajectoryManager";
import { dressSurfaces, takeSurroundings } from "./field3d/surfaces";

const IN = 0.0254;
const GRID_COLOR = "#888";

/** A view at least this much wider than it is high shows the camera's own angle. */
const WIDE_VIEW = 1.4;

export default class Field3dRendererImpl {
  private LOWER_POWER_MAX_FPS = 30;
  private MAX_ORBIT_FOV = 160;
  private MIN_ORBIT_FOV = 10;
  /** Lowest the orbit camera and its target may go (meters above the floor): no looking from under the ground. */
  private MIN_CAMERA_HEIGHT = 0.05;
  private GROUND_BOUNDARY = new THREE.Box3(
    new THREE.Vector3(-1e5, this.MIN_CAMERA_HEIGHT, -1e5),
    new THREE.Vector3(1e5, 1e5, 1e5)
  );
  private ORBIT_FIELD_TARGET = new THREE.Vector3(0, 0.2, 0);
  private ORBIT_FIELD_POSITION = new THREE.Vector3(0, 2, -4);
  private ORBIT_ROBOT_TARGET = new THREE.Vector3(0, 0.25, 0);
  private ORBIT_ROBOT_POSITION = new THREE.Vector3(1, 0.5, 0.5);
  private MIN_DISTANCE = 0.5;
  private MATERIAL_SPECULAR: THREE.Color = new THREE.Color(0x888888); // Overridden if not cinematic
  private MATERIAL_SHININESS: number = 120; // Overridden if not cinematic
  private SPOT_LIGHTS = [
    [0, 0, 4, 0, 0, 0],
    [2, -1.5, 4, 0, 1, 0],
    [-2, 1.5, 4, 0, -1, 0]
  ] as const;
  private SPOT_LIGHT_INTENSITY = 20;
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
  private fieldPieces: { [key: string]: THREE.Mesh } = {};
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
  private sharpness = new Sharpness();
  private lastCanvasSize = "";
  /** Fields or robots changed since the last frame drawn (a frame can be skipped before it gets to them). */
  private newFieldAssets = false;
  private newRobotAssets = false;
  private lastWidth: number | null = 0;
  private lastHeight: number | null = 0;
  private lastDevicePixelRatio: number | null = null;
  private lastIsDark: boolean | null = null;
  private lastBackground: string | null = null;
  /** CheeseScope backdrop: the night sky with the planet, the cheese moon and the fog. */
  private arena = new MoonArena();
  /** What metal and clear plastic reflect (null = they are drawn plain). */
  private surroundings: THREE.Texture | null = null;
  private lastCommand: Field3dCommand | null = null;
  private lastAssets: CheeseScopeAssets | null = null;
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
    this.canvas = canvas;
    this.canvasContainer = canvasContainer;
    this.alert = alert;
    this.spinner = spinner;
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      powerPreference: mode === "cinematic" ? "high-performance" : mode === "low-power" ? "low-power" : "default",
      antialias: mode !== "low-power"
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = mode === "cinematic";
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (mode === "cinematic") {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.65;
    }
    this.scene = new THREE.Scene();
    if (mode !== "low-power") this.surroundings = takeSurroundings(this.renderer);
    if (mode === "cinematic") {
      // Image-based lighting: a studio/arena environment gives metal, plastic and clear coat real
      // reflections instead of flat shading. Only used for reflections + ambient fill (the background
      // stays the arena).
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const room = new RoomEnvironment();
        this.scene.environment = pmrem.fromScene(room, 0.03).texture;
        this.scene.environmentIntensity = 0.25;
        room.dispose();
        pmrem.dispose();
      } catch (error) {
        console.warn("Could not create the cinematic environment map", error);
      }
    }
    if (mode !== "cinematic") {
      this.MATERIAL_SPECULAR = new THREE.Color(0x000000);
      this.MATERIAL_SHININESS = 0;
    }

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
    this.wpilibCoordinateGroup.add(this.arena.group);
    this.scene.fog = this.arena.getFog();

    // Create camera
    {
      const aspect = 2;
      const near = 0.15;
      const far = 1000;
      this.camera = new THREE.PerspectiveCamera(this.orbitFov, aspect, near, far);
    }

    // Create controls
    {
      this.controls = new CameraControls(this.camera, canvas);
      this.controls.minDistance = this.MIN_DISTANCE;
      this.controls.maxDistance = Infinity;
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

    // Add lights
    {
      // From below in Cinematic: what the gray tiles throw back up
      const light =
        mode === "cinematic"
          ? new THREE.HemisphereLight(0xffffff, 0xd8d0dc, 0.55)
          : new THREE.HemisphereLight(0xffffff, 0x444444, 2);
      this.scene.add(light);
    }
    if (mode !== "cinematic") {
      const light = new THREE.PointLight(0xffffff, 0.5);
      light.position.set(0, 0, 10);
      this.wpilibCoordinateGroup.add(light);
    } else {
      this.SPOT_LIGHTS.forEach(([x, y, z, targetX, targetY, targetZ]) => {
        const light = new THREE.SpotLight(0xffffff, this.SPOT_LIGHT_INTENSITY, 0, 50 * (Math.PI / 180), 0.2, 2);
        light.position.set(x, y, z);
        light.target.position.set(targetX, targetY, targetZ);
        light.castShadow = true;
        light.shadow.mapSize.width = 4096;
        light.shadow.mapSize.height = 4096;
        light.shadow.bias = -0.00005;
        light.shadow.normalBias = 0.015;
        light.shadow.radius = 3;
        light.shadow.blurSamples = 16;
        this.wpilibCoordinateGroup.add(light, light.target);
      });
      {
        const light = new THREE.PointLight(0xff0000, 35);
        light.position.set(-4.5, 0, 5);
        this.wpilibCoordinateGroup.add(light);
      }
      {
        const light = new THREE.PointLight(0x0000ff, 35);
        light.position.set(4.5, 0, 5);
        this.wpilibCoordinateGroup.add(light);
      }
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
      if (canvasContainer.clientHeight === 0) return;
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
    let position = this.controls.getPosition(new THREE.Vector3());
    let target = this.controls.getTarget(new THREE.Vector3());
    return {
      cameraIndex: this.cameraIndex,
      orbitFov: this.orbitFov,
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

  /** Switches the selected camera. */
  setCamera(index: number) {
    this.cameraIndex = index;
    this.shouldRender = true;
  }

  getCamera(): number {
    return this.cameraIndex;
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
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })
      );
      this.floor.position.z = 0.012; // Clear of the tape lines
      this.floor.renderOrder = 1;
      this.wpilibFieldCoordinateGroup.add(this.floor);
    }
    if (this.floor.visible && version === this.floorVersion) return;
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

  /** Frees the graphics card: a new engine is about to take over. */
  stop() {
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
    const args = [
      this.wpilibFieldCoordinateGroup,
      this.MATERIAL_SPECULAR,
      this.MATERIAL_SHININESS,
      this.mode,
      () => (this.shouldRender = true)
    ] as const;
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
          const bar = makeHiveBar(alliance, this.mode);
          dressSurfaces(bar, this.surroundings, this.mode);
          return bar;
        });
        break;
      case "bot":
        manager = new BotManager(...args);
        break;
    }
    manager.setResolution(this.resolutionVector);
    return manager;
  }

  render(command: Field3dCommand): void {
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
    const changed = (key: keyof CheeseScopeAssets) =>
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

    // Limit FPS in low power mode
    let now = new Date().getTime();
    if (this.mode === "low-power" && now - this.lastFrameTime < 1000 / this.LOWER_POWER_MAX_FPS) {
      return; // Continue trying to render
    }

    // Check if rendering should continue
    if (!this.shouldRender) {
      return;
    }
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
        Object.values(this.fieldPieces).forEach((mesh) => {
          disposeObject(mesh);
        });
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
      if (fieldId === DRAWN_FIELD.id) {
        this.field = makeBiobuzzField(this.mode);
        applyFtcFieldDetail(this.field, this.renderer.capabilities.getMaxAnisotropy(), this.mode);
        dressSurfaces(this.field, this.surroundings, this.mode);
        newFieldPieces = makeBiobuzzPieces(this.mode);
        this.fieldStagedPieces = new THREE.Object3D();
        newFieldReady();
      } else {
        this.isFieldLoading = true;
        WorkerManager.request("../bundles/loadField.js", {
          fieldConfig: fieldConfig,
          mode: this.mode,
          materialSpecular: this.MATERIAL_SPECULAR.toArray(),
          materialShininess: this.MATERIAL_SHININESS
        }).then((result) => {
          const loader = new THREE.ObjectLoader();
          this.field = loader.parse(result.field);
          // The sign and the AprilTags are used in every mode; the tile floor detail is cinematic only
          applyFtcFieldDetail(this.field, this.renderer.capabilities.getMaxAnisotropy(), this.mode);
          dressSurfaces(this.field, this.surroundings, this.mode);
          this.fieldStagedPieces = loader.parse(result.fieldStagedPieces);
          Object.entries(result.fieldPieces).forEach(([name, meshData]) => {
            newFieldPieces[name] = loader.parse(meshData) as THREE.Mesh;
          });
          Object.entries(result.hives).forEach(([alliance, data]) => {
            const hive = loader.parse(data);
            applyFtcFieldDetail(hive, this.renderer.capabilities.getMaxAnisotropy(), this.mode);
            dressSurfaces(hive, this.surroundings, this.mode);
            newHives[alliance] = hive;
          });
          newFieldReady();
          this.isFieldLoading = false;
        });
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

    // Update staged game pieces
    if (this.fieldStagedPieces !== null) {
      this.fieldStagedPieces.visible = command.objects.every((object) => object.type !== "gamePiece");
    }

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

    // Set camera for fixed views
    {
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
        this.canvas.classList.remove("fixed");
        this.canvasContainer.classList.remove("fixed");
        this.canvas.style.width = "";
        this.canvas.style.height = "";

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

      // Update camera alert
      this.alert.hidden =
        this.cameraIndex === CameraIndexEnum.OrbitField || followCamera || this.primaryRobotGroup.visible;
      this.alert.innerText = "The robot isn't on the field yet.";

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
    // Sizing the canvas throws its memory away, even to the size it has: only when something changed
    const pixelRatio = window.devicePixelRatio * (this.mode === "low-power" ? 0.75 : 1) * this.sharpness.get(now);
    const { clientWidth, clientHeight } = this.canvas;
    const size = [clientWidth, clientHeight, pixelRatio].join();
    if (size !== this.lastCanvasSize) {
      this.lastCanvasSize = size;
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(clientWidth, clientHeight, false);
      this.camera.aspect = clientWidth / clientHeight;
      this.camera.updateProjectionMatrix();
      this.resolutionVector.set(clientWidth, clientHeight);
      this.objectManagers.forEach((entry) => {
        entry.manager.setResolution(this.resolutionVector);
      });
    }
    const background = themeColor("--cs-bg", isDark ? "#222222" : "#ffffff");
    if (background !== this.lastBackground) {
      this.lastBackground = background;
      this.scene.background = new THREE.Color(background);
    }
    this.renderer.render(this.scene, this.camera);
  }
}

type CameraIndex = number | CameraIndexEnum;
enum CameraIndexEnum {
  OrbitField = -1,
  OrbitRobot = -2
}
