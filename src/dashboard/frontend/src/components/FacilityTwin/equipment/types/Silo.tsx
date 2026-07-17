/**
 * Tall, narrow bulk-storage silo — taller and narrower than Tank.tsx
 * (grain/powder proportions rather than a squat process vessel), with a
 * conical hopper transitioning the cylindrical body down to a narrow
 * discharge outlet. runtimeState.value in [0, 1] is the bulk-solid fill
 * fraction inside the cylindrical body only (the hopper is a pass-through,
 * not a storage volume, matching how a real silo empties) — same contract
 * as Tank.tsx's useFillLevel otherwise. 0.5/false is the placeholder
 * EquipmentInstance.tsx substitutes for every instance until a later
 * phase's SimulationDriver writes real values; nothing here changes when
 * that happens.
 */
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import { useFillLevel } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const BODY_RADIUS = 0.6; // narrower than Tank.tsx's SHELL_RADIUS (0.9)
const BODY_HEIGHT = 3.0; // taller than Tank.tsx's SHELL_HEIGHT (2.4)
const CONTENT_RADIUS = 0.45;
// Same 0.15m absolute wall clearance as Tank.tsx (0.9 - 0.75 = 0.15; here
// 0.6 - 0.45 = 0.15) and the same 0.4m absolute headspace as Tank.tsx's
// LIQUID_MAX_HEIGHT (2.4 - 2.0 = 0.4; here 3.0 - 2.6 = 0.4) — a full silo
// still shows headspace, never filling flush to the body's top rim.
const CONTENT_MAX_HEIGHT = 2.6;

const HOPPER_RADIUS = BODY_RADIUS; // matches body radius exactly — seamless transition, no lip or gap
const HOPPER_HEIGHT = 1.0;
const OUTLET_RADIUS = 0.1;
const OUTLET_HEIGHT = 0.3;

// Bottom-up local layout: outlet pipe, then hopper cone, then the
// cylindrical body on top.
const OUTLET_Y = OUTLET_HEIGHT / 2; // spans y=[0, 0.3]
// three.js ConeGeometry is CylinderGeometry(radiusTop=0, radiusBottom=
// radius, height) — apex at +Y, wide base at -Y by default. We need the
// opposite (narrow apex feeding the outlet pipe at the BOTTOM, wide base
// meeting the body at the TOP), so the cone mesh below is rotated 180
// degrees about X, which is a safe flip for a solid of revolution
// symmetric about its own axis.
const HOPPER_Y = OUTLET_HEIGHT + HOPPER_HEIGHT / 2; // spans y=[0.3, 1.3]
const BODY_BASE_Y = OUTLET_HEIGHT + HOPPER_HEIGHT; // 1.3 — body sits on top of the hopper
const BODY_Y = BODY_BASE_Y + BODY_HEIGHT / 2; // spans y=[1.3, 4.3]
const BODY_TOP_Y = BODY_BASE_Y + BODY_HEIGHT; // 4.3

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette — see Tank.tsx for the full rationale.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.09;
// Identical offset/radius/margin arithmetic to Tank.tsx's INDICATOR_Y: body
// top (4.3) + 0.25 puts the indicator center at 4.55; its lowest point
// (center minus its own radius) is 4.55 - 0.09 = 4.46, 0.16m clear of the
// body top — same headroom Tank.tsx documents.
const INDICATOR_Y = BODY_TOP_Y + 0.25;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function Silo({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const { height, positionY } = useFillLevel(runtimeState.value, CONTENT_MAX_HEIGHT);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Outlet pipe — discharge stub below the hopper apex */}
      <mesh position={[0, OUTLET_Y, 0]} castShadow>
        <cylinderGeometry args={[OUTLET_RADIUS, OUTLET_RADIUS, OUTLET_HEIGHT, 12]} />
        <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.5} />
      </mesh>

      {/* Hopper — conical transition from the outlet up to the body's full radius */}
      <mesh position={[0, HOPPER_Y, 0]} rotation={[Math.PI, 0, 0]} castShadow>
        <coneGeometry args={[HOPPER_RADIUS, HOPPER_HEIGHT, 24]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.45} />
      </mesh>

      {/* Body — semi-transparent shell so the bulk-solid fill stays legible, same idiom as Tank.tsx */}
      <mesh position={[0, BODY_Y, 0]} castShadow>
        <cylinderGeometry args={[BODY_RADIUS, BODY_RADIUS, BODY_HEIGHT, 24]} />
        <meshStandardMaterial color="#64748b" roughness={0.55} metalness={0.35} transparent opacity={0.5} />
      </mesh>

      {/* Bulk-solid content — opaque/matte (not the transparent-liquid look
          Tank.tsx uses), bottom-anchored to the body's own floor
          (BODY_BASE_Y), height/position driven by useFillLevel */}
      <mesh position={[0, BODY_BASE_Y + positionY, 0]}>
        <cylinderGeometry args={[CONTENT_RADIUS, CONTENT_RADIUS, height, 20]} />
        <meshStandardMaterial color="#d6b477" roughness={0.95} metalness={0} />
      </mesh>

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
