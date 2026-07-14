/**
 * Facility zones and real-device placement — the data model for the
 * walkable facility, built before any 3D geometry exists (Phase 2).
 *
 * Real devices are never hand-placed: computeRealDevicePlacements() derives
 * a position for every live device purely from its category/device_name,
 * the same "computed, not hand-authored" precedent as Topology3D/layout.ts's
 * computeLayout(). This keeps the frontend from duplicating the roster data
 * that already lives in config/device_roster.json / Ditto — the live
 * Device[] from useDevices() (already carrying device_name/category, see
 * Phase 1) is the only input.
 */
import { Device, DeviceCategory } from "../../../types";

export type ZoneKind = "production" | "utility" | "control" | "loading_dock" | "perimeter";

export interface Bounds {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Zone {
  id: string;
  label: string;
  kind: ZoneKind;
  bounds: Bounds;
  floorY: number;
}

export type Position = [number, number, number];

export interface RealDevicePlacement {
  deviceId: string;
  deviceName: string | null;
  category: DeviceCategory;
  zoneId: string;
  position: Position;
  rotationY: number;
}

// ── Facility footprint & rooms ──────────────────────────────────────────────
// A 36m x 28m building. Rooms are separate rectangles with corridor gaps
// between them (not a forced tiling) — Phase 3 renders walls/floor from
// these bounds, Phase 7 fills control/loading_dock with equipment.
export const FACILITY_FOOTPRINT: Bounds = { x0: -18, z0: -14, x1: 18, z1: 14 };

export const ZONES: Zone[] = [
  { id: "utility",      label: "Utility Room",    kind: "utility",      bounds: { x0: -18, z0: -13, x1: -8, z1: -3 }, floorY: 0 },
  { id: "control",      label: "Control Room",    kind: "control",      bounds: { x0: -18, z0: 3,   x1: -8, z1: 13 }, floorY: 0 },
  { id: "loading_dock", label: "Loading Dock",    kind: "loading_dock", bounds: { x0: 8,   z0: -13, x1: 18, z1: -3 }, floorY: 0 },
  { id: "production",   label: "Production Floor", kind: "production",  bounds: { x0: -6,  z0: -3,  x1: 18,  z1: 13 }, floorY: 0 },
  // Not a room — the outer building boundary. Camera placements walk this
  // perimeter rather than filling an interior, so its bounds deliberately
  // span the whole footprint (not a placement conflict with the rooms
  // above: nothing else is ever assigned zone kind "perimeter").
  { id: "perimeter",    label: "Perimeter",       kind: "perimeter",   bounds: FACILITY_FOOTPRINT, floorY: 0 },
];

function findZone(kind: ZoneKind): Zone {
  const zone = ZONES.find((z) => z.kind === kind);
  if (!zone) throw new Error(`No zone defined for kind "${kind}"`);
  return zone;
}

// ── Real-device -> zone resolution ──────────────────────────────────────────
const CATEGORY_TO_ZONE_KIND: Record<DeviceCategory, ZoneKind> = {
  camera:               "perimeter",
  network_infra:        "utility",
  environmental_sensor: "production",
  smart_plug:           "production", // fallback only — see resolvePlugZoneKind
  unidentified:         "utility",
};

// Smart plugs are named after what they power (e.g. "plug-flame" powers the
// flame-sensor) — co-locate with that device's zone instead of dumping every
// plug in one place. Order matters: more specific keywords first.
const PLUG_KEYWORD_TO_ZONE_KIND: Array<[string, ZoneKind]> = [
  ["camera", "perimeter"],
  ["mqtt",   "utility"],
  ["edge1",  "utility"],
  ["rpb",    "utility"],
  ["flame",       "production"],
  ["vibration",   "production"],
  ["motion",      "production"],
  ["rfid",        "production"],
  ["proximity",   "production"],
  ["sensors",     "production"],
];

function resolvePlugZoneKind(deviceName: string): ZoneKind {
  const lower = deviceName.toLowerCase();
  for (const [keyword, kind] of PLUG_KEYWORD_TO_ZONE_KIND) {
    if (lower.includes(keyword)) return kind;
  }
  return "production"; // no keyword match — generic plug, default to the main floor
}

function resolveZoneKind(device: Device): ZoneKind {
  if (device.category === "smart_plug" && device.device_name) {
    return resolvePlugZoneKind(device.device_name);
  }
  return CATEGORY_TO_ZONE_KIND[device.category];
}

const MOUNT_HEIGHT: Record<DeviceCategory, number> = {
  camera:               2.4,
  network_infra:        1.8,
  smart_plug:           0.5,
  environmental_sensor: 1.4,
  unidentified:         1.4,
};

const WALL_INSET = 0.6; // pull mounted devices in slightly from the literal wall line

/** Walk clockwise around a rectangle's inner perimeter, evenly spaced. */
function positionAlongPerimeter(bounds: Bounds, index: number, count: number, inset: number): [number, number] {
  const w = bounds.x1 - bounds.x0 - inset * 2;
  const d = bounds.z1 - bounds.z0 - inset * 2;
  const perimeter = 2 * (w + d);
  const t = ((index + 0.5) / count) * perimeter; // +0.5 avoids stacking the first item exactly on a corner

  if (t < w) return [bounds.x0 + inset + t, bounds.z0 + inset];
  if (t < w + d) return [bounds.x1 - inset, bounds.z0 + inset + (t - w)];
  if (t < 2 * w + d) return [bounds.x1 - inset - (t - w - d), bounds.z1 - inset];
  return [bounds.x0 + inset, bounds.z1 - inset - (t - 2 * w - d)];
}

/** Approximate "face toward room center" heading, in three.js Y-rotation radians. */
function angleTowardCenter(pos: [number, number], bounds: Bounds): number {
  const cx = (bounds.x0 + bounds.x1) / 2;
  const cz = (bounds.z0 + bounds.z1) / 2;
  return Math.atan2(cx - pos[0], cz - pos[1]);
}

/**
 * Derives a placement for every live device, purely from its id/category/
 * device_name — no hand-authored per-device positions. Sorted by id first
 * so placement order (and therefore position) is stable across re-renders
 * regardless of the order the API returns devices in.
 */
export function computeRealDevicePlacements(devices: Device[]): RealDevicePlacement[] {
  const sorted = [...devices].sort((a, b) => a.id.localeCompare(b.id));

  const byZoneKind = new Map<ZoneKind, Device[]>();
  for (const device of sorted) {
    const kind = resolveZoneKind(device);
    if (!byZoneKind.has(kind)) byZoneKind.set(kind, []);
    byZoneKind.get(kind)!.push(device);
  }

  const placements: RealDevicePlacement[] = [];
  for (const [kind, group] of byZoneKind) {
    const zone = findZone(kind);
    group.forEach((device, i) => {
      const [x, z] = positionAlongPerimeter(zone.bounds, i, group.length, WALL_INSET);
      const y = MOUNT_HEIGHT[device.category];
      placements.push({
        deviceId: device.id,
        deviceName: device.device_name,
        category: device.category,
        zoneId: zone.id,
        position: [x, y, z],
        rotationY: angleTowardCenter([x, z], zone.bounds),
      });
    });
  }
  return placements;
}

// ── Simulated equipment scaffolding (Phase 4+) ──────────────────────────────
// Types defined now so the data model is complete; the instance list stays
// empty until Phase 4 starts adding equipment components.
export type EquipmentType =
  | "pump" | "motor" | "tank" | "conveyor" | "valve" | "pipe"
  | "electrical_panel" | "robot_arm" | "boiler" | "heat_exchanger"
  | "silo" | "packaging_machine" | "storage_tank" | "mixing_tank";

export interface EquipmentInstanceDef {
  id: string;
  type: EquipmentType;
  zoneId: string;
  position: Position;
  rotationY?: number;
  params?: Record<string, number>;
  /** ids of downstream equipment instances this one feeds — drives Phase 5's cascade */
  feedsInto?: string[];
}

export const EQUIPMENT_INSTANCES: EquipmentInstanceDef[] = [];

/**
 * feedsInto references can't be constrained at the TS type level (they're
 * cross-references within the same array literal) — this is the runtime
 * equivalent, meant to be called once at layout load / in a test.
 */
export function validateFeedsInto(instances: EquipmentInstanceDef[]): string[] {
  const ids = new Set(instances.map((i) => i.id));
  const errors: string[] = [];
  for (const instance of instances) {
    for (const target of instance.feedsInto ?? []) {
      if (!ids.has(target)) errors.push(`${instance.id} feedsInto unknown id "${target}"`);
    }
  }
  return errors;
}
