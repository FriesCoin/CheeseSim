// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Reads the config.json of a field or robot model. Anything missing or malformed falls back to its default. */

import { CheeseScopeAssets, Config3dField, Config3dRobot, Config3d_Rotation } from "../shared/CheeseScopeAssets";

type Raw = Record<string, unknown>;

const asObject = (value: unknown): Raw => (typeof value === "object" && value !== null ? (value as Raw) : {});
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asText = (value: unknown): string => (typeof value === "string" ? value : "");
const asNumber = (value: unknown, other: number): number => (typeof value === "number" ? value : other);

function asNumbers<T extends number[]>(value: unknown, other: T): T {
  const ok = Array.isArray(value) && value.length === other.length && value.every((v) => typeof v === "number");
  return (ok ? value : other) as T;
}

function asRotations(value: unknown): Config3d_Rotation[] {
  const list = asList(value).map(asObject);
  const ok = list.every((r) => ["x", "y", "z"].includes(r.axis as string) && typeof r.degrees === "number");
  return ok ? (list as unknown as Config3d_Rotation[]) : [];
}

/** Null for anything that isn't an FTC field. */
export function parseField(value: unknown): Config3dField | null {
  const raw = asObject(value);
  const name = asText(raw.name);
  const widthInches = asNumber(raw.widthInches, 0);
  const heightInches = asNumber(raw.heightInches, 0);
  if (raw.isFTC !== true || name === "" || widthInches <= 0 || heightInches <= 0) return null;
  return {
    name,
    path: "",
    id: "FTC:" + name,
    useGrid: raw.useGrid !== false,
    rotations: asRotations(raw.rotations),
    position: asNumbers(raw.position, [0, 0, 0]),
    widthInches,
    heightInches,
    gamePieces: asList(raw.gamePieces)
      .map(asObject)
      .map((piece) => ({
        name: asText(piece.name),
        rotations: asRotations(piece.rotations),
        position: asNumbers(piece.position, [0, 0, 0]),
        stagedObjects: asList(piece.stagedObjects).map(String)
      }))
  };
}

/** Null for an FRC robot, or one without a name. */
export function parseRobot(value: unknown): Config3dRobot | null {
  const raw = asObject(value);
  const name = asText(raw.name);
  if (raw.isFTC === false || name === "") return null;
  const robot: Config3dRobot = {
    name,
    path: "",
    disableSimplification: raw.disableSimplification === true,
    rotations: asRotations(raw.rotations),
    position: asNumbers(raw.position, [0, 0, 0]),
    cameras: asList(raw.cameras)
      .map(asObject)
      .map((camera) => ({
        name: asText(camera.name) || "Camera",
        rotations: asRotations(camera.rotations),
        position: asNumbers(camera.position, [0, 0, 0]),
        resolution: asNumbers(camera.resolution, [200, 100]),
        fov: asNumber(camera.fov, 90)
      })),
    components: asList(raw.components)
      .map(asObject)
      .map((component) => ({
        zeroedRotations: asRotations(component.zeroedRotations),
        zeroedPosition: asNumbers(component.zeroedPosition, [0, 0, 0]),
        ...(typeof component.on === "number" ? { on: component.on } : {})
      }))
  };
  if (typeof raw.splitFrom === "string" && Array.isArray(raw.partNames) && Array.isArray(raw.partNodes)) {
    robot.split = { from: raw.splitFrom, names: raw.partNames.map(String), nodes: raw.partNodes };
  }
  return robot;
}

/** One of each (the first found wins), newest field first, robots by name. */
export function sortAssets({ field3ds, robots }: CheeseScopeAssets): CheeseScopeAssets {
  const unique = <T>(list: T[], key: (item: T) => string) => [
    ...new Map([...list].reverse().map((item) => [key(item), item])).values()
  ];
  return {
    field3ds: unique(field3ds, (field) => field.id).sort((a, b) => b.name.localeCompare(a.name)),
    robots: unique(robots, (robot) => robot.name).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    )
  };
}

/**
 * Which of these files is which part of a field model. Names may have something in front ("1a2b-model_0.glb").
 * @returns The files by the name they need, or what is wrong.
 */
export function sortFieldFiles(
  names: string[],
  config: string | null
): { name: string; files: Record<string, string> } | string {
  if (config === null) return "Choose the field's config.json too, together with its .glb files.";
  let field: Config3dField | null = null;
  try {
    field = parseField(JSON.parse(config));
  } catch {
    // Said below
  }
  if (field === null) return "This config.json isn't an FTC field's.";
  const files: Record<string, string> = {};
  for (const name of names) {
    const part = /(?:^|-)(config\.json|model(?:_\d+)?\.glb)$/i.exec(name)?.[1].toLowerCase();
    if (part !== undefined) files[part] = name;
  }
  const missing = ["model.glb", ...field.gamePieces.map((_, i) => "model_" + i + ".glb")].filter((f) => !(f in files));
  if (missing.length > 0) return "Choose these files too: " + missing.join(", ") + ".";
  return { name: field.name, files };
}
