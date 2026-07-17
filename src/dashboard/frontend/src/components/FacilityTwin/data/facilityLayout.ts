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

// ── Real-device -> equipment mounting (Phase 8) ─────────────────────────────
// A handful of real sensor devices monitor a specific piece of simulated
// equipment in real industrial practice (e.g. a vibration sensor bolted to a
// motor's bearing housing). This is purely a POSITION computation, nothing
// more — it does NOT create any coupling between the real-device render tree
// (devices/RealDeviceMount.tsx) and the simulated-equipment render tree
// (equipment/EquipmentField.tsx). Those remain two fully independent
// component trees reading two independent store slices, exactly as this
// project's hard real/simulated separation rule requires (see
// store/facilityStore.ts's house-rule comment and equipment/types/*.tsx's
// repeated "must never be visually confusable with real device status"
// comments) — a mapped device is still rendered exclusively by
// RealDeviceMount.tsx, which has zero knowledge this map exists; it just
// happens to receive a `position` that sits near a piece of equipment
// because *this* function computed it that way. RealDeviceMount.tsx and
// EquipmentField.tsx are never imported into one another and no real device
// is ever a React child of an equipment component or vice versa.
//
// Offsets are hand-picked per host, referenced against that equipment type's
// own real dimensions (the radius/height constants documented near the top
// of each equipment/types/*.tsx file) so the computed position clears the
// host's solid volume with a comfortable margin. Sensors are tiny
// (~0.05-0.15m) and equipment surfaces are large convex volumes, so a
// 0.25-0.35m clearance from the host's own surface (not just its center) is
// ample — each entry's comment below cites the exact host radius/height used
// and the resulting clearance.
//
// zoneId for a mapped device is set to the *host equipment's* zoneId, not
// resolveZoneKind()'s generic category-based result — see
// network/hubTopology.ts's header comment: hub routing is keyed off
// placement.zoneId, so a sensor that now visually sits in (say) the loading
// dock must route through the loading dock's hub (router), not whatever hub
// its old generic "environmental_sensor -> production" placement pointed to.
const SENSOR_HOST_MAP: Record<string, { equipmentId: string; offset: Position }> = {
  // motor-1 (Motor.tsx: CASING_RADIUS 0.42) — mounted on top of the casing,
  // near the drive end, the standard real-world spot for a bearing-vibration
  // sensor. 0.72 - 0.42 = 0.30m clear above the casing's curved top surface.
  "vibration-sensor": { equipmentId: "motor-1", offset: [0.2, 0.72, 0] },

  // pump-1 (Pump.tsx: HOUSING_RADIUS 0.5) — mounted on the housing's +Z
  // face at mid-height, deliberately offset in Z (not X) so it doesn't sit
  // on top of Pump's own status-indicator sphere (INDICATOR_X = 0.62 on the
  // +X side). 0.85 - 0.5 = 0.35m clear of the housing wall.
  "accelerometer-sensor": { equipmentId: "pump-1", offset: [0, 0.6, 0.85] },

  // tank-1 (Tank.tsx: SHELL_RADIUS 0.9, SHELL_HEIGHT 2.4, LIQUID_MAX_HEIGHT
  // 2.0) — mounted above the shell's roof line facing down at the vessel,
  // the standard placement for an ultrasonic level sensor. Well clear of
  // even a 100%-full fill line (2.0), let alone the liquid itself: 2.65 -
  // 2.4 = 0.25m clear above the shell top, offset laterally so it doesn't
  // coincide with Tank's own top-mounted indicator (at x=0,z=0).
  "ultrasonic-sensor": { equipmentId: "tank-1", offset: [0.3, 2.65, 0.3] },

  // robot-arm-1 (RobotArm.tsx: PEDESTAL_RADIUS 0.22) — mounted on the fixed
  // pedestal column (the one part of the assembly that never swivels; this
  // placement is a static offset, so it can't track the swiveling arm chain
  // itself), on the +Z face, radially clear of RobotArm's own indicator
  // (which sits on the +X face). 0.57 - 0.22 = 0.35m clear of the pedestal.
  "proximity-collision-sensor": { equipmentId: "robot-arm-1", offset: [0, 0.5, 0.57] },

  // boiler-1 (Boiler.tsx: SHELL_RADIUS 1.1) — mounted low, near the
  // burner/base area a real flame sensor watches. 1.45 - 1.1 = 0.35m clear
  // of the shell wall.
  "flame-sensor": { equipmentId: "boiler-1", offset: [1.45, 0.3, 0] },

  // boiler-1 again, deliberately a different offset than flame-sensor so
  // the two never overlap: roof-level, near the vent (Boiler.tsx:
  // SHELL_HEIGHT 3.0, vent top at 3.4) rather than base-level. 3.15 is
  // 0.15m above the flat roof deck, offset 0.4m sideways from the
  // vent/pressure-beacon column (x=0,z=0) so it doesn't collide with those.
  "steam-sensor": { equipmentId: "boiler-1", offset: [0.4, 3.15, 0] },

  // heat-exchanger-1 (HeatExchanger.tsx: horizontal shell, SHELL_LENGTH 2.6
  // i.e. half-length 1.3) — mounted just past the shell's +X end, low,
  // general-area gas-leak coverage near the thermal equipment. 1.65 - 1.3 =
  // 0.35m clear of the shell's end.
  "gas-sensor": { equipmentId: "heat-exchanger-1", offset: [1.65, 0.4, 0] },

  // packaging-machine-1 (PackagingMachine.tsx: HOUSING_DEPTH 1.1, i.e. half
  // 0.55) — mounted on the housing's +Z face at mid-height for acoustic
  // monitoring of the mechanical assembly. 0.9 - 0.55 = 0.35m clear of the
  // housing wall.
  "sound-sensor": { equipmentId: "packaging-machine-1", offset: [0, 0.75, 0.9] },

  // storage-tank-1 (StorageTank.tsx: SHELL_RADIUS 1.6) — mounted low, near
  // floor level just outside the tank's footprint: a real leak-detection
  // sensor watches for liquid pooling at the base, not the fill line up
  // top. 1.95 - 1.6 = 0.35m clear of the shell wall.
  "water-sensor": { equipmentId: "storage-tank-1", offset: [1.95, 0.05, 0] },
};

/**
 * Derives a placement for every live device, purely from its id/category/
 * device_name — no hand-authored per-device positions. Sorted by id first
 * so placement order (and therefore position) is stable across re-renders
 * regardless of the order the API returns devices in.
 *
 * Devices are partitioned up front: any device whose device_name is a key
 * in SENSOR_HOST_MAP is resolved directly against its host's
 * EQUIPMENT_INSTANCES entry (see that map's header comment) and takes no
 * further part in the perimeter-placement logic below. Everything else
 * (including all 5 environmental_sensor devices with no defensible
 * equipment association — weather/soil/light/motion/rfid, see this phase's
 * mapping table) runs through the existing, unmodified zone-grouping /
 * positionAlongPerimeter logic, exactly as before this phase. This ordering
 * matters: a mounted sensor must never appear in a zone's `group` array, or
 * it would inflate that zone's group.length and skew the index-based
 * spacing (`i`/`group.length` in positionAlongPerimeter) of the other
 * devices still generically placed there.
 */
export function computeRealDevicePlacements(devices: Device[]): RealDevicePlacement[] {
  const sorted = [...devices].sort((a, b) => a.id.localeCompare(b.id));

  const mounted: RealDevicePlacement[] = [];
  const generic: Device[] = [];

  for (const device of sorted) {
    const hostMapping = device.device_name ? SENSOR_HOST_MAP[device.device_name] : undefined;
    const host = hostMapping ? EQUIPMENT_INSTANCES.find((e) => e.id === hostMapping.equipmentId) : undefined;
    if (hostMapping && host) {
      const [hx, hy, hz] = host.position;
      const [ox, oy, oz] = hostMapping.offset;
      const position: Position = [hx + ox, hy + oy, hz + oz];
      mounted.push({
        deviceId: device.id,
        deviceName: device.device_name,
        category: device.category,
        zoneId: host.zoneId,
        position,
        // Faces back toward the host equipment's own center rather than the
        // room's center (angleTowardCenter's target below) — a device
        // physically mounted on a machine reads more naturally facing the
        // machine it's monitoring than facing the room at large.
        rotationY: Math.atan2(hx - position[0], hz - position[2]),
      });
    } else {
      generic.push(device);
    }
  }

  const byZoneKind = new Map<ZoneKind, Device[]>();
  for (const device of generic) {
    const kind = resolveZoneKind(device);
    if (!byZoneKind.has(kind)) byZoneKind.set(kind, []);
    byZoneKind.get(kind)!.push(device);
  }

  const placements: RealDevicePlacement[] = [...mounted];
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

// Phase 4: 4 hand-placed instances proving the pattern (2x tank, 1
// conveyor, 1 pump — the repeated "tank" type demonstrates a 4th instance
// is just a data entry, no new code). All sit mid-floor in the production
// zone's open area (bounds x:[-6,18] z:[-3,13]) at z=4, well clear of:
//  - every WALL_SEGMENTS entry (scene/Room.tsx) — the nearest is the
//    loading-dock north wall at z≈-3, 7m south of these; the perimeter
//    east wall at x≈18 is 8.5m+ east of the furthest instance (pump-1, x=9)
//  - real-device placements, which run along the production zone's own
//    perimeter inset by WALL_INSET (0.6) — i.e. the lines x=-5.4, x=17.4,
//    z=-2.4, z=12.4 — all 3.4m+ clear of every instance below
// Spacing between instances (tank-1/tank-2 3m apart, tank-2/conveyor-1 4m,
// conveyor-1/pump-1 4m) leaves >1m gaps between each footprint (tank
// diameter 1.8m, conveyor length 4m, pump base 1.1m square).
// Phase 5: pump-1 is the only source (no feedsInto points at it) and feeds
// both conveyor-1 (the belt it drives) and tank-1 (the vessel it fills) —
// a fault on pump-1 cascades to both in the same tick (see
// simulation/dependencyGraph.ts's topological tick order). tank-2
// deliberately has no feedsInto edge pointing at it from anywhere: it's
// the control case proving the dependency graph only propagates through
// real edges, not "everything simulated reacts to everything else" — see
// simulation/faultRules.ts for its standalone (independently oscillating)
// behavior.
// Phase 7: one instance of each of the remaining 11 EquipmentType members,
// completing the full type library. Placement strategy: control and
// loading_dock currently hold zero real devices (see network/hubTopology.ts's
// header comment / Phase 6's verified zone-count table) — genuinely empty
// rooms, so populating them here has zero collision risk with real-device
// perimeter placements and doubles as a head start on Phase 8's "full
// facility density" goal. The remaining 3 types extend the production
// floor's existing z=4 equipment row at a second z=8 row, kept 4m clear of
// it (matching the z=4 row's own inter-instance spacing) and 4.4m+ clear of
// the production zone's real-device perimeter lines (x=-5.4/17.4,
// z=-2.4/12.4 — WALL_INSET=0.6 inset from the zone bounds).
//
// control room (bounds x:[-18,-8] z:[3,13], interior walls per
// scene/Room.tsx's WALL_SEGMENTS): all 4 instances sit at x in [-16,-11],
// 2m+ inside both the west perimeter wall (x=-18) and the east partition
// wall (x=-8, including its doorway gap at z=[7.25,8.75], which none of
// these x-positions are anywhere near regardless of z) — and at z in
// [6,10], 2.6m+ inside both the north (z=13) and south (z=3) partition
// walls.
//
// loading_dock (bounds x:[8,18] z:[-13,-3], doorway gap on the north wall
// at x=[12.25,13.75]): all 4 instances sit at x in [11,15] (clear of the
// doorway's x-range) and z in [-10,-6], 3.6m+ south of the north wall
// (z=-3) so nothing sits near the doorway threshold, and 3m+ north of the
// south wall (z=-13).
export const EQUIPMENT_INSTANCES: EquipmentInstanceDef[] = [
  { id: "tank-1", type: "tank", zoneId: "production", position: [-2, 0, 4] },
  { id: "tank-2", type: "tank", zoneId: "production", position: [1, 0, 4] },
  { id: "conveyor-1", type: "conveyor", zoneId: "production", position: [5, 0, 4] },
  { id: "pump-1", type: "pump", zoneId: "production", position: [9, 0, 4], feedsInto: ["conveyor-1", "tank-1"] },

  // Production floor, second row (z=8) — the 3 most complex/largest new types.
  { id: "robot-arm-1", type: "robot_arm", zoneId: "production", position: [13, 0, 4] },
  { id: "packaging-machine-1", type: "packaging_machine", zoneId: "production", position: [-2, 0, 8] },
  { id: "mixing-tank-1", type: "mixing_tank", zoneId: "production", position: [13, 0, 8] },

  // Control room — was completely empty before this phase.
  { id: "motor-1", type: "motor", zoneId: "control", position: [-14, 0, 6] },
  { id: "valve-1", type: "valve", zoneId: "control", position: [-11, 0, 6] },
  { id: "pipe-1", type: "pipe", zoneId: "control", position: [-12.5, 0, 10] },
  { id: "electrical-panel-1", type: "electrical_panel", zoneId: "control", position: [-16, 0, 10] },

  // Loading dock — was completely empty before this phase.
  { id: "boiler-1", type: "boiler", zoneId: "loading_dock", position: [11, 0, -6] },
  { id: "heat-exchanger-1", type: "heat_exchanger", zoneId: "loading_dock", position: [15, 0, -6] },
  { id: "silo-1", type: "silo", zoneId: "loading_dock", position: [11, 0, -10] },
  { id: "storage-tank-1", type: "storage_tank", zoneId: "loading_dock", position: [15, 0, -10] },

  // Phase 8: 2 pipe/valve connector pairs — a modest density increase read
  // as more interconnected plumbing, not just more equipment (this
  // project's established "right-sized for a research demo" philosophy).
  // Neither pair sits literally on the straight line between its two named
  // endpoints — in both cases that line is too tight/crowded (see each
  // comment below) — but each pair occupies open floor space near that run
  // and reads as the connecting plumbing between the two vessels.
  //
  // boiler-1 (x=11,z=-6, SHELL_RADIUS 1.1) <-> heat-exchanger-1 (x=15,z=-6,
  // half-length 1.3): their own surfaces are only 1.6m apart (12.1 to
  // 13.7), too tight for a 2.4m pipe + a ~0.8m valve. Routed instead along
  // z=-8, the open band between that row and the silo-1/storage-tank-1 row
  // at z=-10:
  //  - valve-2 (12,-8): 2.24m from boiler-1's center (1.14m clear of its
  //    1.1 radius) and 2.24m from silo-1's center (1.64m clear of its 0.6
  //    radius).
  //  - pipe-2 (14.5,-8), half-length 1.2 (spans x=[13.3,15.7]): its south
  //    face (z=-7.78) is 1.23m clear of heat-exchanger-1's footprint (z
  //    reaches -6.55); its east end (15.7) is 0.52m clear of
  //    storage-tank-1's 1.6 radius (nearest point at (15.7,-8), 2.12m from
  //    (15,-10)); its west end (13.3) is 0.9m clear of valve-2's east edge
  //    (12.4).
  //  - Also clear of this phase's flame-sensor/steam-sensor mounts (both
  //    near boiler-1 at z=-6, 2m north of this z=-8 row) and gas-sensor
  //    (near heat-exchanger-1, also z=-6) — see SENSOR_HOST_MAP above.
  //  - valve-2 feedsInto pipe-2 (boiler -> valve -> pipe -> heat-exchanger,
  //    in spirit) — deliberately not wired to/from boiler-1 or
  //    heat-exchanger-1 themselves, since neither has a simulation rule in
  //    simulation/faultRules.ts (an edge into either would just fall
  //    through to computeNextState's "hold prior value" default — harmless,
  //    but not asserting behavior that isn't actually modeled).
  { id: "valve-2", type: "valve", zoneId: "loading_dock", position: [12, 0, -8], feedsInto: ["pipe-2"] },
  { id: "pipe-2", type: "pipe", zoneId: "loading_dock", position: [14.5, 0, -8] },

  // tank-1 (x=-2,z=4) <-> mixing-tank-1 (x=13,z=8): a feed line from a
  // storage vessel into the mixer. The straight line between them crosses
  // the entire z=4 equipment row (tank-2/conveyor-1/pump-1/robot-arm-1) and
  // packaging-machine-1 at z=8, so instead this pair uses the wide-open
  // runway at z=8 between packaging-machine-1's footprint (right edge
  // x=-0.6) and mixing-tank-1's footprint (left edge x=12.1) — 12.7m of
  // completely empty floor:
  //  - valve-3 (4,8): nearest existing instance is conveyor-1 (5,4), 4.12m
  //    away center-to-center; subtracting conveyor-1's own half-diagonal
  //    footprint (sqrt(2^2+0.4^2)=2.04m) and valve-3's own half-extent
  //    (0.4m) leaves 1.68m of clear surface-to-surface margin.
  //    packaging-machine-1's right edge is 4.6m west.
  //  - pipe-3 (8,8), half-length 1.2 (spans x=[6.8,9.2]): nearest existing
  //    instance is pump-1 (9,4), 4.12m away center-to-center (2.15m clear
  //    after subtracting pump-1's ~0.78m half-diagonal base and pipe-3's
  //    own 1.2m half-length); mixing-tank-1's left edge (12.1) is 2.9m east
  //    of pipe-3's own east edge (9.2).
  //  - Both are 4m+ clear of the production zone's real-device perimeter
  //    line at z=12.4 (WALL_INSET-inset from the zone bound, see the
  //    comment above the Phase 4 block).
  //  - valve-3 feedsInto pipe-3 (tank-1 -> valve -> pipe -> mixing-tank-1,
  //    in spirit) — same reasoning as valve-2/pipe-2 above for not wiring
  //    the edge to/from tank-1 or mixing-tank-1 directly: tank-1 already has
  //    a real upstream feeder (pump-1) and a real faultRules.ts rule, and
  //    adding a second, unrelated feeder into it here isn't something this
  //    phase was asked to model; mixing_tank has no faultRules.ts rule at
  //    all yet, so an edge into it would be pure decoration, not simulated
  //    behavior.
  { id: "valve-3", type: "valve", zoneId: "production", position: [4, 0, 8], feedsInto: ["pipe-3"] },
  { id: "pipe-3", type: "pipe", zoneId: "production", position: [8, 0, 8] },
];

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
