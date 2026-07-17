/**
 * Cylindrical tank with an animated liquid-fill level and a status
 * indicator. runtimeState.value in [0, 1] is the fill fraction — 0.5
 * (half-full) is the placeholder default substituted by EquipmentInstance
 * .tsx until a later phase's SimulationDriver writes real values; nothing
 * here changes when that happens.
 */
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import { useFillLevel } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const SHELL_RADIUS = 0.9;
const SHELL_HEIGHT = 2.4;
const LIQUID_RADIUS = 0.75;
// Interior clearance below the shell's true top so a 100%-full tank still
// shows headspace, like a real vessel — never fills flush to the rim.
const LIQUID_MAX_HEIGHT = 2.0;

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette (emerald/yellow/amber/red) — simulated equipment
// must never be visually confusable with real device status.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.09;
// Shell top is at local y = SHELL_HEIGHT (2.4). The indicator center sits
// 0.25m above that, and its own radius (0.09) means its lowest point is
// still 0.16m clear of the shell top — same "clear the tallest housing
// extent with headroom" discipline as RealDeviceMount.tsx's INDICATOR_Y.
const INDICATOR_Y = SHELL_HEIGHT + 0.25;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function Tank({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const { height, positionY } = useFillLevel(runtimeState.value, LIQUID_MAX_HEIGHT);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Shell — semi-transparent so the liquid level inside stays legible */}
      <mesh position={[0, SHELL_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[SHELL_RADIUS, SHELL_RADIUS, SHELL_HEIGHT, 24]} />
        <meshStandardMaterial color="#475569" roughness={0.5} metalness={0.3} transparent opacity={0.55} />
      </mesh>

      {/* Liquid level — bottom-anchored, height/position driven by useFillLevel */}
      <mesh position={[0, positionY, 0]}>
        <cylinderGeometry args={[LIQUID_RADIUS, LIQUID_RADIUS, height, 20]} />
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
