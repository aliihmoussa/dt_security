/**
 * Procedural room geometry for the walkable facility — floor, perimeter
 * walls, and interior partition walls for the three enclosed rooms
 * (utility, control, loading_dock). Everything here is generated from
 * FACILITY_FOOTPRINT / ZONES (data/facilityLayout.ts) rather than hand
 * modeled, so it stays in sync if that data ever changes.
 *
 * WALL_SEGMENTS is the single source of truth for what's actually rendered
 * below (the JSX maps directly over it, nothing is duplicated by hand) —
 * the walk-mode camera/collision system (camera/collision.ts, built in
 * parallel) imports this exact array to match the visuals, so every solid
 * wall run has exactly one entry and every doorway gap is a break between
 * two entries rather than one continuous segment spanning the gap.
 */
import { Billboard, Text } from "@react-three/drei";
import { FACILITY_FOOTPRINT, ZONES } from "../data/facilityLayout";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

export interface WallSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
  thickness: number;
}

const PERIMETER_HEIGHT = 3;
const PERIMETER_THICKNESS = 0.3;
const INTERIOR_HEIGHT = 2.5;
const INTERIOR_THICKNESS = 0.2;

/**
 * Doorway gaps (not segments — the deliberate breaks below):
 *  - perimeter south wall: one ~3m main-entrance gap centered on x=0,
 *    opening straight onto the open x∈(-8,8) corridor (and from there into
 *    Production) rather than directly into Loading Dock's own solid south
 *    wall a meter further in. Still "near" Loading Dock — its west wall
 *    starts only 8m to the east — without funneling entrants into what
 *    would otherwise be a dead-end alcove against a solid wall.
 *  - utility / control / loading_dock: one ~1.5m doorway each, placed in
 *    the wall segment facing the open production-floor / corridor space
 *    (utility & control: their shared east wall at x=-8; loading_dock: its
 *    north wall at z=-3, the edge it shares with Production).
 *
 * The wall each interior room shares with the building's own perimeter
 * (utility & control's west wall at x=-18; loading_dock's east wall at
 * x=18) is deliberately NOT duplicated as its own segment — the perimeter
 * segment already occupies that exact centerline, and stacking a second,
 * thinner wall on top of it would only z-fight against it with no gameplay
 * or visual benefit.
 */
export const WALL_SEGMENTS: WallSegment[] = [
  // ── perimeter (outer building shell) ────────────────────────────────────
  { x0: -18, z0: 14, x1: 18, z1: 14, height: PERIMETER_HEIGHT, thickness: PERIMETER_THICKNESS }, // north
  { x0: -18, z0: -14, x1: -18, z1: 14, height: PERIMETER_HEIGHT, thickness: PERIMETER_THICKNESS }, // west
  { x0: 18, z0: -14, x1: 18, z1: 14, height: PERIMETER_HEIGHT, thickness: PERIMETER_THICKNESS }, // east
  { x0: -18, z0: -14, x1: -1.5, z1: -14, height: PERIMETER_HEIGHT, thickness: PERIMETER_THICKNESS }, // south, west of main entrance
  { x0: 1.5, z0: -14, x1: 18, z1: -14, height: PERIMETER_HEIGHT, thickness: PERIMETER_THICKNESS }, // south, east of main entrance

  // ── utility room (its west wall is shared with the perimeter, skipped) ──
  { x0: -18, z0: -3, x1: -8, z1: -3, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // north
  { x0: -18, z0: -13, x1: -8, z1: -13, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // south
  { x0: -8, z0: -13, x1: -8, z1: -8.75, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // east, south of doorway
  { x0: -8, z0: -7.25, x1: -8, z1: -3, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // east, north of doorway

  // ── control room (its west wall is shared with the perimeter, skipped) ──
  { x0: -18, z0: 13, x1: -8, z1: 13, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // north
  { x0: -18, z0: 3, x1: -8, z1: 3, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // south
  { x0: -8, z0: 3, x1: -8, z1: 7.25, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // east, south of doorway
  { x0: -8, z0: 8.75, x1: -8, z1: 13, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // east, north of doorway

  // ── loading dock (its east wall is shared with the perimeter, skipped) ──
  { x0: 8, z0: -13, x1: 8, z1: -3, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // west
  { x0: 8, z0: -13, x1: 18, z1: -13, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // south
  { x0: 8, z0: -3, x1: 12.25, z1: -3, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // north, west of doorway
  { x0: 13.75, z0: -3, x1: 18, z1: -3, height: INTERIOR_HEIGHT, thickness: INTERIOR_THICKNESS }, // north, east of doorway
];

function Wall({ seg }: { seg: WallSegment }) {
  const alongX = seg.z0 === seg.z1;
  const length = alongX ? Math.abs(seg.x1 - seg.x0) : Math.abs(seg.z1 - seg.z0);
  const width = alongX ? length : seg.thickness;
  const depth = alongX ? seg.thickness : length;
  const cx = (seg.x0 + seg.x1) / 2;
  const cz = (seg.z0 + seg.z1) / 2;
  // Perimeter (thicker) walls read as slightly darker exterior shell;
  // interior partitions a touch lighter so the two read as distinct.
  const color = seg.thickness >= PERIMETER_THICKNESS ? "#1b2637" : "#243244";
  return (
    <mesh position={[cx, seg.height / 2, cz]} castShadow receiveShadow>
      <boxGeometry args={[width, seg.height, depth]} />
      <meshStandardMaterial color={color} roughness={0.92} metalness={0.06} />
    </mesh>
  );
}

function Floor() {
  const width = FACILITY_FOOTPRINT.x1 - FACILITY_FOOTPRINT.x0;
  const depth = FACILITY_FOOTPRINT.z1 - FACILITY_FOOTPRINT.z0;
  const cx = (FACILITY_FOOTPRINT.x0 + FACILITY_FOOTPRINT.x1) / 2;
  const cz = (FACILITY_FOOTPRINT.z0 + FACILITY_FOOTPRINT.z1) / 2;
  return (
    <group>
      <mesh position={[cx, 0, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color="#0b1220" roughness={0.96} metalness={0.04} />
      </mesh>
      {/* Subtle floor grid, squashed on Z to exactly match the non-square
          footprint — same dark, low-contrast aesthetic as Topology3D's
          gridHelper, just clipped to the building's real extents. */}
      <gridHelper
        args={[width, width, "#1e293b", "#16202e"]}
        position={[cx, 0.01, cz]}
        scale={[1, 1, depth / width]}
      />
    </group>
  );
}

interface RoomLabelProps {
  text: string;
  position: [number, number, number];
}

function RoomLabel({ text, position }: RoomLabelProps) {
  return (
    <Billboard position={position}>
      <Text font={LABEL_FONT} fontSize={0.42} color="#64748b" anchorX="center" anchorY="middle">
        {text}
      </Text>
    </Billboard>
  );
}

// Hand-picked per zone (not derived from Zone.bounds automatically) so each
// label floats just outside its room's doorway at head height, rather than
// at a room's geometric center or clipping through a wall. "perimeter"
// isn't a real room (see facilityLayout.ts) so it's intentionally absent —
// no label for it.
const ROOM_LABEL_POSITIONS: Record<string, [number, number, number]> = {
  utility: [-7.2, 2.1, -8],
  control: [-7.2, 2.1, 8],
  loading_dock: [13, 2.1, -2.1],
  production: [-4, 2.1, 5],
};

export default function Room(): JSX.Element {
  return (
    <group>
      <Floor />
      {WALL_SEGMENTS.map((seg, i) => (
        <Wall key={i} seg={seg} />
      ))}
      {ZONES.filter((zone) => zone.kind !== "perimeter").map((zone) => {
        const position = ROOM_LABEL_POSITIONS[zone.id];
        if (!position) return null;
        return <RoomLabel key={zone.id} text={zone.label} position={position} />;
      })}
    </group>
  );
}
