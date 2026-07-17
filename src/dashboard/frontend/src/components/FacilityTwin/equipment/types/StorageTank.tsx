/**
 * Big, wide, mostly-opaque bulk liquid storage tank — the plainest of the
 * vessel family. Deliberately minimal: no vent, no hopper, no tube bundle,
 * just a wide shell + fill + status indicator + label, matching Tank.tsx's
 * structure exactly but with different proportions and a more opaque,
 * utilitarian material finish (the visual variety across
 * Tank/Boiler/Silo/StorageTank comes from proportions and material, not
 * from making every type equally ornate). runtimeState.value in [0, 1] is
 * the liquid fill fraction — same contract as Tank.tsx. 0.5/false is the
 * placeholder EquipmentInstance.tsx substitutes for every instance until a
 * later phase's SimulationDriver writes real values; nothing here changes
 * when that happens.
 */
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import { useFillLevel } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const SHELL_RADIUS = 1.6; // much wider footprint than Tank.tsx's SHELL_RADIUS (0.9)
const SHELL_HEIGHT = 2.0; // shorter than Tank.tsx's SHELL_HEIGHT (2.4) — reads as a flat wide drum, not a tall process vessel
const LIQUID_RADIUS = 1.45;
// Same 0.15m absolute wall clearance and 0.4m absolute headspace as
// Tank.tsx (1.6 - 1.45 = 0.15; 2.0 - 1.6 = 0.4) — a full tank still shows
// headspace above the liquid line, never filling flush to the rim.
const LIQUID_MAX_HEIGHT = 1.6;

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette — see Tank.tsx for the full rationale.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.09;
// Identical arithmetic to Tank.tsx: shell top (SHELL_HEIGHT = 2.0) + 0.25
// puts the indicator center at 2.25; its lowest point (center minus its
// own radius) is 2.25 - 0.09 = 2.16, 0.16m clear of the shell top — same
// headroom Tank.tsx documents.
const INDICATOR_Y = SHELL_HEIGHT + 0.25;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function StorageTank({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const { height, positionY } = useFillLevel(runtimeState.value, LIQUID_MAX_HEIGHT);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Shell — mostly opaque, plain utilitarian finish (lower metalness,
          higher opacity than Tank.tsx's process-vessel look) */}
      <mesh position={[0, SHELL_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[SHELL_RADIUS, SHELL_RADIUS, SHELL_HEIGHT, 28]} />
        <meshStandardMaterial color="#3f4a5b" roughness={0.65} metalness={0.2} transparent opacity={0.8} />
      </mesh>

      {/* Liquid level — bottom-anchored, height/position driven by useFillLevel */}
      <mesh position={[0, positionY, 0]}>
        <cylinderGeometry args={[LIQUID_RADIUS, LIQUID_RADIUS, height, 24]} />
        <meshStandardMaterial color="#0ea5e9" roughness={0.2} metalness={0.1} transparent opacity={0.85} />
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
