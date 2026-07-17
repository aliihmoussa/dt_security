/**
 * Floor-mounted articulated arm built entirely from nested <group>s of
 * primitives (no rigged/skinned mesh — no external assets exist in this
 * repo, and this codebase's equipment types are deliberately primitives-
 * only, see Tank/Conveyor/Pump.tsx).
 *
 * SCOPE — v1 simplification, deliberate, not an oversight: useRotatingPart
 * only drives continuous single-axis (local Y) rotation, so this does not
 * attempt independent multi-joint IK or a real pick-and-place cycle. All of
 * shoulder → upper arm → elbow → forearm → wrist/gripper is one rigid
 * chain in a fixed "reaching" pose; the *entire* chain swivels together
 * about the shoulder pivot's Y axis, like a turret. That single rotating
 * joint (with the rest of the arm riding along as static children) is a
 * reasonable, honest "looks alive" proof for a research demo — matching
 * this project's established "right-sized, not overbuilt" philosophy (see
 * simulation/faultRules.ts's file-header comment for the same principle
 * applied elsewhere). runtimeState.value in [0, 1] gates swivel speed (0 =
 * arm motionless) — 0.5 is the placeholder default substituted by
 * EquipmentInstance.tsx until a later phase's SimulationDriver writes real
 * values; nothing here changes when that happens.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useRotatingPart } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const SWIVEL_SPEED = 0.5; // rad/s at value=1 — slow, deliberate sweep, not a frantic spin

// ── Base / pedestal — fixed, never rotates ──────────────────────────────
const BASE_RADIUS = 0.45;
const BASE_HEIGHT = 0.25;
const PEDESTAL_RADIUS = 0.22;
const PEDESTAL_HEIGHT = 0.55;
const SHOULDER_Y = BASE_HEIGHT + PEDESTAL_HEIGHT; // 0.8 — swivel pivot height
const SHOULDER_JOINT_RADIUS = 0.2;

// ── Upper arm (shoulder → elbow) ─────────────────────────────────────────
const UPPER_ARM_RADIUS = 0.12;
const UPPER_ARM_LENGTH = 0.9;
// Static tilt of the whole arm chain away from vertical, about local Z —
// baked into the resting pose (see SCOPE comment above), not animated.
const UPPER_ARM_TILT = -Math.PI / 6; // -30°

// ── Forearm (elbow → wrist) ──────────────────────────────────────────────
const ELBOW_JOINT_RADIUS = 0.15;
const FOREARM_RADIUS = 0.09;
const FOREARM_LENGTH = 0.75;
// Relative to the upper arm's already-tilted local frame (nested group), so
// the forearm's tilt from *vertical* is UPPER_ARM_TILT + ELBOW_TILT.
const ELBOW_TILT = -Math.PI / 6; // -30°
const CUMULATIVE_FOREARM_TILT = UPPER_ARM_TILT + ELBOW_TILT; // -60° from vertical

// ── Wrist / gripper ───────────────────────────────────────────────────────
const WRIST_JOINT_RADIUS = 0.1;
const GRIPPER_PALM_LENGTH = 0.11;
const GRIPPER_PALM_WIDTH = 0.16;
const GRIPPER_FINGER_LENGTH = 0.13;
const GRIPPER_FINGER_GAP = 0.09; // half-gap between the two fingers, from centerline
// Total wrist-to-fingertip reach, kept in sync with the palm+finger meshes
// below (both derived from this pair of constants) so the label-height
// math and the actual geometry can never drift apart.
const GRIPPER_TOTAL_LENGTH = GRIPPER_PALM_LENGTH + GRIPPER_FINGER_LENGTH;

// Rotating a vector about the world Y (vertical) axis never changes its Y
// component — so the swivel (the only animated DOF) doesn't affect how
// high any point on the arm reaches; only the static Z-axis tilts above
// do. That makes this exact, not an approximation, for any swivel angle:
// each segment's height contribution is its length * cos(its cumulative
// tilt from vertical).
const UPPER_ARM_HEIGHT_GAIN = UPPER_ARM_LENGTH * Math.cos(UPPER_ARM_TILT); // 0.9 * cos(30°) = 0.7794
const FOREARM_HEIGHT_GAIN = FOREARM_LENGTH * Math.cos(CUMULATIVE_FOREARM_TILT); // 0.75 * cos(60°) = 0.375
const GRIPPER_HEIGHT_GAIN = GRIPPER_TOTAL_LENGTH * Math.cos(CUMULATIVE_FOREARM_TILT); // 0.24 * cos(60°) = 0.12
const MAX_REACH_Y = SHOULDER_Y + UPPER_ARM_HEIGHT_GAIN + FOREARM_HEIGHT_GAIN + GRIPPER_HEIGHT_GAIN; // ≈ 2.074

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette — simulated equipment must never be visually
// confusable with real device status.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.08;
// Side-mounted on the pedestal — the one part of this assembly that never
// rotates (the shoulder group above it swivels; mounting the indicator
// there would spin its readability with the arm for no reason). Radial
// clearance follows Pump.tsx's INDICATOR_X discipline: the sphere's
// *surface*, not center, must clear the pedestal's surface.
// PEDESTAL_RADIUS(0.22) + INDICATOR_RADIUS(0.08) + 0.05 = 0.35 puts the
// near edge at 0.35 - 0.08 = 0.27, 0.05m outside the pedestal wall (0.22).
const INDICATOR_X = PEDESTAL_RADIUS + INDICATOR_RADIUS + 0.05;
// 0.5 sits inside the pedestal's vertical span [BASE_HEIGHT=0.25,
// SHOULDER_Y=0.8]: 0.25m clear of the base plate's top, and clear of the
// swiveling shoulder joint sphere's lowest reach (SHOULDER_Y -
// SHOULDER_JOINT_RADIUS = 0.8 - 0.2 = 0.6) by 0.1m — at y=0.5 the vertical
// distance to the sphere's center (0.8) is 0.3, which exceeds the sphere's
// own radius (0.2), so the sphere's surface never reaches down that far
// regardless of x/z.
const INDICATOR_Y = BASE_HEIGHT + 0.25;
// Comfortably above the highest point the fixed-pose arm ever reaches
// (swivel doesn't change height — see MAX_REACH_Y comment), plus headroom
// for the joint spheres' own radii poking past their center lines.
const LABEL_Y = MAX_REACH_Y + 0.35;

export default function RobotArm({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const shoulderRef = useRef<THREE.Group>(null);
  useRotatingPart(shoulderRef, SWIVEL_SPEED, runtimeState.value);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Base plate */}
      <mesh position={[0, BASE_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[BASE_RADIUS, BASE_RADIUS, BASE_HEIGHT, 20]} />
        <meshStandardMaterial color="#334155" roughness={0.7} metalness={0.3} />
      </mesh>

      {/* Pedestal — fixed column, anchors the indicator (see INDICATOR_X/Y above) */}
      <mesh position={[0, BASE_HEIGHT + PEDESTAL_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[PEDESTAL_RADIUS, PEDESTAL_RADIUS, PEDESTAL_HEIGHT, 16]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.4} />
      </mesh>

      {/* Arm chain — one rigid swiveling assembly, see SCOPE comment above */}
      <group ref={shoulderRef} position={[0, SHOULDER_Y, 0]}>
        <mesh castShadow>
          <sphereGeometry args={[SHOULDER_JOINT_RADIUS, 16, 16]} />
          <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
        </mesh>

        <group rotation={[0, 0, UPPER_ARM_TILT]}>
          <mesh position={[0, UPPER_ARM_LENGTH / 2, 0]} castShadow>
            <cylinderGeometry args={[UPPER_ARM_RADIUS, UPPER_ARM_RADIUS * 0.85, UPPER_ARM_LENGTH, 12]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.5} metalness={0.4} />
          </mesh>

          <group position={[0, UPPER_ARM_LENGTH, 0]} rotation={[0, 0, ELBOW_TILT]}>
            <mesh castShadow>
              <sphereGeometry args={[ELBOW_JOINT_RADIUS, 14, 14]} />
              <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
            </mesh>

            <mesh position={[0, FOREARM_LENGTH / 2, 0]} castShadow>
              <cylinderGeometry args={[FOREARM_RADIUS, FOREARM_RADIUS * 0.85, FOREARM_LENGTH, 12]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.5} metalness={0.4} />
            </mesh>

            <group position={[0, FOREARM_LENGTH, 0]}>
              <mesh castShadow>
                <sphereGeometry args={[WRIST_JOINT_RADIUS, 12, 12]} />
                <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
              </mesh>

              {/* Gripper — static open two-prong end effector, no independent actuation (v1 scope) */}
              <mesh position={[0, GRIPPER_PALM_LENGTH / 2, 0]} castShadow>
                <boxGeometry args={[GRIPPER_PALM_WIDTH, GRIPPER_PALM_LENGTH, GRIPPER_PALM_WIDTH * 0.8]} />
                <meshStandardMaterial color="#64748b" roughness={0.5} metalness={0.5} />
              </mesh>
              {[-GRIPPER_FINGER_GAP, GRIPPER_FINGER_GAP].map((x) => (
                <mesh
                  key={x}
                  position={[x, GRIPPER_PALM_LENGTH + GRIPPER_FINGER_LENGTH / 2, 0]}
                  castShadow
                >
                  <boxGeometry args={[0.035, GRIPPER_FINGER_LENGTH, 0.035]} />
                  <meshStandardMaterial color="#94a3b8" roughness={0.4} metalness={0.5} />
                </mesh>
              ))}
            </group>
          </group>
        </group>
      </group>

      <Select enabled>
        <mesh position={[INDICATOR_X, INDICATOR_Y, 0]}>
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
