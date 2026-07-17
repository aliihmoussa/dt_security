/**
 * Cylindrical vessel (Tank.tsx's shell + useFillLevel-driven contents,
 * identical constants for a directly comparable silhouette) plus a
 * top-mounted motor driving a shaft and impeller blade down the vessel's
 * own central axis — the first type in this codebase to combine
 * useFillLevel and useRotatingPart in one component. Unlike Pump.tsx
 * (impeller mounted on top of a separate housing, spinning in open air),
 * here the blade descends down INTO the fill volume and must stay clear of
 * the vessel's own shell wall at every rotation angle — see BLADE_SWEEP_
 * RADIUS below for that check. runtimeState.value in [0, 1] is both the
 * fill fraction (useFillLevel) and the blade-speed gate (useRotatingPart,
 * 0 = blade stationary) — 0.5 is the placeholder default substituted by
 * EquipmentInstance.tsx until a later phase's SimulationDriver writes real
 * values; nothing here changes when that happens.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useFillLevel, useRotatingPart } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const BLADE_SPEED = 3.0; // rad/s at value=1

// ── Vessel shell + contents — identical to Tank.tsx so the two types share
// a directly comparable silhouette; LIQUID_RADIUS (0.75) is the usable
// interior radius (SHELL_RADIUS(0.9) minus wall thickness), and is what the
// blade below must stay clear of, not the outer shell.
const SHELL_RADIUS = 0.9;
const SHELL_HEIGHT = 2.4;
const LIQUID_RADIUS = 0.75;
const LIQUID_MAX_HEIGHT = 2.0;

// ── Motor housing — sits on top of the vessel's lid line ────────────────
const MOTOR_HOUSING_RADIUS = 0.28;
const MOTOR_HOUSING_HEIGHT = 0.4;
const MOTOR_Y_CENTER = SHELL_HEIGHT + MOTOR_HOUSING_HEIGHT / 2; // 2.6
const MOTOR_TOP = MOTOR_Y_CENTER + MOTOR_HOUSING_HEIGHT / 2; // 2.8

// ── Shaft + impeller blade — rotates about the vessel's own Y axis, no
// tilt needed (unlike RobotArm/Pump, the vessel's axis already *is*
// vertical), so this is the one type where useRotatingPart's fixed Y-axis
// rotation is exactly the real machine's own axis, not a stand-in for it.
const SHAFT_RADIUS = 0.05;
const BLADE_Y = 0.5; // impeller height above the vessel floor — low, so it's
// submerged whenever the tank holds a realistic working level (at the
// placeholder value=0.5, fill height = 0.5 * LIQUID_MAX_HEIGHT = 1.0, well
// above 0.5) — an near-empty tank leaving the blade dry is physically
// correct, not a bug.
// Shaft spans from the blade's height up to the vessel's lid line
// (SHELL_HEIGHT), where it continues into the motor housing above with no
// gap — the shaft *is* meant to penetrate the lid (real plumbing), unlike
// the blade below which must NOT penetrate the side wall.
const SHAFT_LENGTH = SHELL_HEIGHT - BLADE_Y; // 1.9
const SHAFT_LOCAL_Y = SHAFT_LENGTH / 2; // 0.95, shaft mesh position within the blade group

const BLADE_HUB_RADIUS = 0.08;
const BLADE_HUB_THICKNESS = 0.06;
const PADDLE_COUNT = 3; // marine-style 3-paddle impeller — a deliberate variant
// of Pump.tsx's 4-fin disc idiom (fewer, longer paddles reads as a mixing
// impeller rather than a pump disc), same underlying trick: radial pieces
// at evenly spaced angles so Y rotation is visibly asymmetric.
const PADDLE_ANGLES = Array.from({ length: PADDLE_COUNT }, (_, i) => (i * 2 * Math.PI) / PADDLE_COUNT);
const PADDLE_LENGTH = 0.5;
const PADDLE_WIDTH = 0.14;
const PADDLE_THICKNESS = 0.04;
const PADDLE_INNER_OFFSET = BLADE_HUB_RADIUS + 0.02; // paddle starts just outside the hub
const PADDLE_CENTER_RADIUS = PADDLE_INNER_OFFSET + PADDLE_LENGTH / 2; // 0.35
const PADDLE_OUTER_RADIUS = PADDLE_INNER_OFFSET + PADDLE_LENGTH; // 0.60
// The blade's true swept radius (max distance from the rotation axis to
// any point on a paddle) is the outer *corner* of each paddle box, not
// just its tip centerline — the box's width (tangential, local X after
// rotation) contributes too: sqrt(PADDLE_OUTER_RADIUS^2 + (PADDLE_WIDTH/2)^2)
// = sqrt(0.60^2 + 0.07^2) = sqrt(0.3649) ≈ 0.6041. Because this is a
// circular sweep (useRotatingPart varies rotation.y continuously through
// every angle), checking this single max-radius value against the wall
// covers every rotation angle, not just the 3 modeled paddle positions.
const BLADE_SWEEP_RADIUS = Math.sqrt(PADDLE_OUTER_RADIUS ** 2 + (PADDLE_WIDTH / 2) ** 2); // ≈ 0.6041
// Clearance vs. the vessel's usable interior wall (LIQUID_RADIUS, 0.75):
// 0.75 - 0.6041 ≈ 0.146m clear at every angle — comfortable margin, same
// order as this codebase's other indicator/housing clearances (0.05-0.25m).

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette — simulated equipment must never be visually
// confusable with real device status.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.09;
// Top-mounted above the motor housing (the vessel's new tallest feature,
// replacing Tank.tsx's bare shell top), same "+0.25 above the tallest
// point, sphere radius leaves headroom" discipline as Tank.tsx's own
// INDICATOR_Y: MOTOR_TOP(2.8) + 0.25 = 3.05; lowest point = 3.05 - 0.09 =
// 2.96, 0.16m clear of the motor housing top — identical headroom to
// Tank.tsx's own 0.16m.
const INDICATOR_Y = MOTOR_TOP + 0.25;
const LABEL_Y = INDICATOR_Y + 0.25;

// Dev-time guard for the clearance math documented above BLADE_SWEEP_RADIUS:
// a live check (not just a comment that can silently go stale if the paddle
// constants are ever tweaked) that the blade's swept radius stays inside the
// vessel's usable interior radius at every rotation angle.
if (import.meta.env.DEV && BLADE_SWEEP_RADIUS >= LIQUID_RADIUS) {
  console.warn(
    `MixingTank: blade sweep radius (${BLADE_SWEEP_RADIUS.toFixed(3)}) reaches or exceeds the vessel's ` +
      `usable interior radius (${LIQUID_RADIUS}) — paddles would clip the shell wall.`
  );
}

export default function MixingTank({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const bladeRef = useRef<THREE.Group>(null);
  useRotatingPart(bladeRef, BLADE_SPEED, runtimeState.value);
  const { height, positionY } = useFillLevel(runtimeState.value, LIQUID_MAX_HEIGHT);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Shell — semi-transparent so the fill level and the descending shaft stay legible */}
      <mesh position={[0, SHELL_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[SHELL_RADIUS, SHELL_RADIUS, SHELL_HEIGHT, 24]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.3} transparent opacity={0.55} />
      </mesh>

      {/* Liquid level — bottom-anchored, height/position driven by useFillLevel */}
      <mesh position={[0, positionY, 0]}>
        <cylinderGeometry args={[LIQUID_RADIUS, LIQUID_RADIUS, height, 20]} />
        <meshStandardMaterial color="#0ea5e9" roughness={0.2} metalness={0.1} transparent opacity={0.85} />
      </mesh>

      {/* Motor housing — fixed, sits on the vessel's lid line */}
      <mesh position={[0, MOTOR_Y_CENTER, 0]} castShadow>
        <cylinderGeometry args={[MOTOR_HOUSING_RADIUS, MOTOR_HOUSING_RADIUS, MOTOR_HOUSING_HEIGHT, 16]} />
        <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.4} />
      </mesh>

      {/* Shaft + impeller blade — rotates about the vessel's own vertical axis, driven by useRotatingPart */}
      <group ref={bladeRef} position={[0, BLADE_Y, 0]}>
        <mesh position={[0, SHAFT_LOCAL_Y, 0]} castShadow>
          <cylinderGeometry args={[SHAFT_RADIUS, SHAFT_RADIUS, SHAFT_LENGTH, 10]} />
          <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
        </mesh>

        <mesh castShadow>
          <cylinderGeometry args={[BLADE_HUB_RADIUS, BLADE_HUB_RADIUS, BLADE_HUB_THICKNESS, 12]} />
          <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
        </mesh>

        {/* Paddles — see BLADE_SWEEP_RADIUS above for the shell-wall clearance check */}
        {PADDLE_ANGLES.map((angle) => (
          <mesh
            key={angle}
            position={[Math.sin(angle) * PADDLE_CENTER_RADIUS, 0, Math.cos(angle) * PADDLE_CENTER_RADIUS]}
            rotation={[0, angle, 0]}
            castShadow
          >
            <boxGeometry args={[PADDLE_WIDTH, PADDLE_THICKNESS, PADDLE_LENGTH]} />
            <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.4} />
          </mesh>
        ))}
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
        <Text font={LABEL_FONT} fontSize={0.22} color="#94a3b8" anchorX="center" anchorY="middle">
          {instance.id}
        </Text>
      </Billboard>
    </group>
  );
}
