/**
 * Squat electric-motor casing with a rotating shaft/coupling stub
 * protruding from one end. Deliberately NOT a multi-finned impeller like
 * Pump.tsx's rotating disc — a motor's output shaft is a simple coupling,
 * so this reads as a visually distinct rotating element (plain cylinder +
 * disc + one small bolt marker, not four radial fins) even though it
 * reuses the same useRotatingPart hook.
 *
 * useRotatingPart only ever spins its ref'd object about *local* Y. To make
 * that read as "spinning about the shaft's own (world-X) axis" without
 * fighting Euler composition, the shaft assembly is split into two nested
 * groups: a static outer group carries a *fixed* rotation.z = -90° (which,
 * for a Z-rotation, maps local +Y -> world +X — verified via the standard
 * rotation-about-Z mapping (x,y) -> (x cosθ - y sinθ, x sinθ + y cosθ)
 * applied to the Y basis vector), and an inner group (shaftRef, no static
 * rotation of its own) is what useRotatingPart drives. Because the inner
 * group inherits the outer's orientation with no additional twist of its
 * own, setting inner.rotation.y each frame spins it about an axis that, in
 * world space, points along the outer's fixed +X direction — i.e. exactly
 * down the shaft's own length, like a real output shaft turning in place.
 * (Building the shaft meshes directly along local Y also means their
 * default cylinderGeometry orientation needs no per-mesh rotation at all.)
 *
 * A plain cylinder + disc is radially symmetric, so spinning it about its
 * own axis would be visually indistinguishable frame to frame — the same
 * reason Pump.tsx's impeller disc needs radial fins for its rotation to
 * read at all (see that file's "Radial fins give the disc visible
 * asymmetry" comment). Here a single small off-center bolt marker on the
 * coupling face serves the same purpose while staying visually distinct
 * from Pump's 4-fin impeller.
 *
 * runtimeState.value in [0, 1] gates spin speed (0 = shaft stopped) — 0.5
 * is the placeholder default substituted by EquipmentInstance.tsx until a
 * later phase's SimulationDriver writes real values; nothing here changes
 * when that happens.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useRotatingPart } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const CASING_RADIUS = 0.42;
const CASING_LENGTH = 0.9; // local X — the motor's long axis, lying on its side
const CASING_HALF_LENGTH = CASING_LENGTH / 2;

const SHAFT_RADIUS = 0.1;
const SHAFT_LENGTH = 0.28;
const COUPLING_RADIUS = 0.16;
const COUPLING_THICKNESS = 0.06;
const BOLT_RADIUS = 0.03;
const BOLT_HEIGHT = 0.025;

// The shaft-mount group is anchored flush with the casing's +X face
// (CASING_HALF_LENGTH = 0.45) so there's no gap and no overlap with the
// casing body.
const SHAFT_BASE_X = CASING_HALF_LENGTH;
// Within the shaft-mount group's own (post-rotation) local Y, the shaft
// spans [0, SHAFT_LENGTH] and the coupling disc sits immediately beyond it.
const COUPLING_CENTER_Y = SHAFT_LENGTH + COUPLING_THICKNESS / 2;
const COUPLING_FRONT_Y = SHAFT_LENGTH + COUPLING_THICKNESS;

// Cooling fins: thin ridges ringing the casing's mid-section, evenly spaced
// along X, each a short box wrapped tangent to the casing's curved surface
// via 4 rotated segments per ring (cheaper than a true ring geometry,
// matches this codebase's "small self-contained group of primitives"
// restrained-detail style — see deviceMeshByCategory.ts's header comment).
const FIN_COUNT = 4;
const FIN_X_SPAN = CASING_LENGTH - 0.2;
const FIN_XS = Array.from(
  { length: FIN_COUNT },
  (_, i) => -FIN_X_SPAN / 2 + (i * FIN_X_SPAN) / (FIN_COUNT - 1)
);
const FIN_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
// Fin ridges sit just proud of the casing radius so they read as raised
// ribs rather than z-fighting the casing surface.
const FIN_RADIUS = CASING_RADIUS + 0.015;

const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.07;
// Top-mounted, directly above the casing's highest point. The casing is a
// cylinder centered on the origin, so its curved surface peaks at local
// y = CASING_RADIUS (0.42). The indicator must clear that at its *own*
// nearest surface, not just its center — same discipline Pump.tsx/
// Conveyor.tsx use: INDICATOR_Y - INDICATOR_RADIUS must exceed
// CASING_RADIUS. 0.42 + 0.07 + 0.08 = 0.57; the sphere's lowest point is
// 0.57 - 0.07 = 0.50, which is 0.08m clear of the casing surface (0.42). A
// version that placed the center at only CASING_RADIUS + 0.05 (0.47) would
// put the sphere's low point at 0.40 — 0.02m *inside* the casing, the same
// buried-indicator bug Pump.tsx's own comment warns about. The shaft/
// coupling assembly extends along +X, not +Y, so it doesn't factor into
// this vertical clearance check at all.
const INDICATOR_Y = CASING_RADIUS + INDICATOR_RADIUS + 0.08;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function Motor({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const shaftRef = useRef<THREE.Group>(null);
  useRotatingPart(shaftRef, 6, runtimeState.value);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Casing — lying on its side, axis along local X */}
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[CASING_RADIUS, CASING_RADIUS, CASING_LENGTH, 20]} />
        <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.5} />
      </mesh>

      {/* Cooling fins — ridges ringing the casing at 4 points along its length */}
      {FIN_XS.map((x) =>
        FIN_ANGLES.map((angle) => (
          <mesh
            key={`${x}-${angle}`}
            position={[x, Math.cos(angle) * FIN_RADIUS, Math.sin(angle) * FIN_RADIUS]}
            rotation={[0, 0, angle]}
          >
            <boxGeometry args={[0.05, 0.03, 0.05]} />
            <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.4} />
          </mesh>
        ))
      )}

      {/* Static outer mount: fixes the shaft assembly's local +Y to world +X
          (see header comment for the rotation-about-Z derivation), flush
          with the casing's +X face. */}
      <group position={[SHAFT_BASE_X, 0, 0]} rotation={[0, 0, -Math.PI / 2]}>
        {/* Animated inner group — useRotatingPart spins this about its own
            local Y, which (thanks to the outer's fixed tilt) is the
            shaft's own length axis in world space. */}
        <group ref={shaftRef}>
          <mesh position={[0, SHAFT_LENGTH / 2, 0]} castShadow>
            <cylinderGeometry args={[SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 16]} />
            <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.7} />
          </mesh>
          <mesh position={[0, COUPLING_CENTER_Y, 0]} castShadow>
            <cylinderGeometry args={[COUPLING_RADIUS, COUPLING_RADIUS, COUPLING_THICKNESS, 16]} />
            <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.5} />
          </mesh>
          {/* Off-center bolt marker — the coupling disc's only asymmetric
              feature, giving the rotation something to visibly read
              against (see header comment). */}
          <mesh position={[COUPLING_RADIUS * 0.65, COUPLING_FRONT_Y + BOLT_HEIGHT / 2, 0]}>
            <cylinderGeometry args={[BOLT_RADIUS, BOLT_RADIUS, BOLT_HEIGHT, 10]} />
            <meshStandardMaterial color="#64748b" roughness={0.4} metalness={0.6} />
          </mesh>
        </group>
      </group>

      <Select enabled>
        <mesh position={[0, INDICATOR_Y, 0]}>
          <sphereGeometry args={[INDICATOR_RADIUS, 12, 12]} />
          <meshStandardMaterial
            color={statusColor}
            emissive={statusColor}
            emissiveIntensity={0.7}
            toneMapped={false}
          />
        </mesh>
      </Select>

      <Billboard position={[0, LABEL_Y, 0]}>
        <Text font={LABEL_FONT} fontSize={0.2} color="#94a3b8" anchorX="center" anchorY="middle">
          {instance.id}
        </Text>
      </Billboard>
    </group>
  );
}
