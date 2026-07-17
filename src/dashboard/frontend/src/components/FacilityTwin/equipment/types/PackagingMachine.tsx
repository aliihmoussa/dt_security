/**
 * Boxy housing with an infeed hopper and a pair of infeed/outfeed roller
 * stubs — a conveyor-frame-scale footprint (bigger than Pump.tsx, closer to
 * Conveyor.tsx), primitives only. runtimeState.value in [0, 1] gates roller
 * spin speed (0 = rollers stopped) — 0.5 is the placeholder default
 * substituted by EquipmentInstance.tsx until a later phase's
 * SimulationDriver writes real values; nothing here changes when that
 * happens.
 *
 * Rollers spin about local Y (useRotatingPart is fixed to that axis), same
 * deliberate choice Pump.tsx documents for its impeller disc: this scene's
 * default camera looks down at a steep angle, so upright, Y-spinning
 * rollers read clearly from that vantage the way a horizontal roller shaft
 * would not. Each roller gets a single radial seam stripe (mirroring
 * Pump.tsx's FIN_ANGLES trick) because a plain smooth cylinder spinning
 * about its own axis is rotationally symmetric and shows no visible motion
 * on its own.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useRotatingPart } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const ROLLER_SPEED = 3.5; // rad/s at value=1

// ── Main housing ──────────────────────────────────────────────────────────
const HOUSING_WIDTH = 1.8; // local X — infeed/outfeed axis
const HOUSING_HEIGHT = 1.5;
const HOUSING_DEPTH = 1.1; // local Z

// ── Hopper — angled infeed chute mounted on top, near the -X (infeed) end ──
const HOPPER_WIDTH = 0.6;
const HOPPER_HEIGHT = 0.55;
const HOPPER_DEPTH = 0.7;
const HOPPER_TILT = Math.PI / 7; // ~25.7°, about local Z — leans in toward the housing
const HOPPER_X = -HOUSING_WIDTH / 2 + 0.35; // inset from the -X edge
const HOPPER_Y = HOUSING_HEIGHT + 0.3;

// ── Infeed / outfeed nubs — low conveyor-like stubs protruding from each end ──
const NUB_LENGTH = 0.5; // local X protrusion
const NUB_WIDTH = 0.6; // local Z, narrower than the housing depth, centered
const NUB_HEIGHT = 0.15;
const NUB_Y = 0.6; // pass-through height
const NUB_X = HOUSING_WIDTH / 2 + NUB_LENGTH / 2;

// ── Rollers — upright cylinders sitting on top of each nub ──────────────────
const ROLLER_RADIUS = 0.09;
const ROLLER_HEIGHT = 0.22;
const ROLLER_Y = NUB_Y + NUB_HEIGHT / 2 + ROLLER_HEIGHT / 2;
const ROLLER_X = NUB_X;
const SEAM_STRIPE_SIZE: [number, number, number] = [0.02, ROLLER_HEIGHT * 0.8, 0.03];
const SEAM_STRIPE_OFFSET = ROLLER_RADIUS * 0.85; // radial offset so the stripe rides the roller's outer surface

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette — simulated equipment must never be visually
// confusable with real device status.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.09;
// Mounted on the housing's flat top, offset toward the outfeed (+X) end —
// deliberately laterally clear of the taller hopper (which occupies the
// infeed/-X end) rather than trying to clear the hopper's own height. The
// hopper's true top (accounting for its Z-axis tilt: half-extents
// hw=HOPPER_WIDTH/2=0.3, hh=HOPPER_HEIGHT/2=0.275, rotated by HOPPER_TILT,
// max Y half-extent = hh*cos(tilt) + hw*sin(tilt) = 0.275*0.901 +
// 0.3*0.434 = 0.378) spans x in roughly [-0.94, -0.16] (hopper center
// x=-0.55, max X half-extent = hw*cos(tilt) + hh*sin(tilt) = 0.270+0.119 =
// 0.390). INDICATOR_X below (+0.6) is 0.76m clear of that range, so no
// hopper collision regardless of the hopper's extra height.
const INDICATOR_X = 0.6;
// Same top-mount discipline as Tank/Conveyor: sphere's *lowest point*, not
// center, must clear the housing top. HOUSING_HEIGHT(1.5) + 0.15 (headroom)
// + INDICATOR_RADIUS(0.09) = 1.74; lowest point = 1.74 - 0.09 = 1.65, 0.15m
// clear of the housing top (1.5). Also clear of the outfeed roller
// assembly (center x=1.15, top y≈0.895) by 0.55m in X and far more in Y.
const INDICATOR_Y = HOUSING_HEIGHT + INDICATOR_RADIUS + 0.15;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function PackagingMachine({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const infeedRollerRef = useRef<THREE.Group>(null);
  const outfeedRollerRef = useRef<THREE.Group>(null);
  useRotatingPart(infeedRollerRef, ROLLER_SPEED, runtimeState.value);
  useRotatingPart(outfeedRollerRef, ROLLER_SPEED, runtimeState.value);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Main housing */}
      <mesh position={[0, HOUSING_HEIGHT / 2, 0]} castShadow>
        <boxGeometry args={[HOUSING_WIDTH, HOUSING_HEIGHT, HOUSING_DEPTH]} />
        <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.3} />
      </mesh>

      {/* Hopper — angled infeed panel */}
      <mesh position={[HOPPER_X, HOPPER_Y, 0]} rotation={[0, 0, HOPPER_TILT]} castShadow>
        <boxGeometry args={[HOPPER_WIDTH, HOPPER_HEIGHT, HOPPER_DEPTH]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.4} />
      </mesh>

      {/* Infeed / outfeed nubs */}
      {[-NUB_X, NUB_X].map((x) => (
        <mesh key={x} position={[x, NUB_Y, 0]} castShadow>
          <boxGeometry args={[NUB_LENGTH, NUB_HEIGHT, NUB_WIDTH]} />
          <meshStandardMaterial color="#1e293b" roughness={0.7} metalness={0.2} />
        </mesh>
      ))}

      {/* Infeed roller — rotating, driven by useRotatingPart */}
      <group ref={infeedRollerRef} position={[-ROLLER_X, ROLLER_Y, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[ROLLER_RADIUS, ROLLER_RADIUS, ROLLER_HEIGHT, 16]} />
          <meshStandardMaterial color="#64748b" roughness={0.4} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0, SEAM_STRIPE_OFFSET]}>
          <boxGeometry args={SEAM_STRIPE_SIZE} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.4} />
        </mesh>
      </group>

      {/* Outfeed roller — rotating, driven by useRotatingPart */}
      <group ref={outfeedRollerRef} position={[ROLLER_X, ROLLER_Y, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[ROLLER_RADIUS, ROLLER_RADIUS, ROLLER_HEIGHT, 16]} />
          <meshStandardMaterial color="#64748b" roughness={0.4} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0, SEAM_STRIPE_OFFSET]}>
          <boxGeometry args={SEAM_STRIPE_SIZE} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.4} />
        </mesh>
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
