/**
 * Vertical pressure-vessel boiler — larger and sturdier-looking than
 * Tank.tsx. "Sturdier" is read entirely through material (higher
 * metalness, much lower transparency than Tank's semi-transparent shell),
 * never through literally thicker wall geometry — SHELL_RADIUS/
 * CONTENT_RADIUS keep the exact same 0.15m absolute wall clearance
 * Tank.tsx uses (0.9 - 0.75 = 0.15; here 1.1 - 0.95 = 0.15), and the fill
 * headspace matches Tank.tsx's exact 0.4m absolute headspace too
 * (2.4 - 2.0 = 0.4; here 3.0 - 2.6 = 0.4). runtimeState.value in [0, 1] is
 * the water/steam fill fraction, same contract as Tank.tsx.
 * runtimeState.faulted additionally drives a useFlashBeacon pressure-alarm
 * light mounted on the roof vent stub — this is a second, independent
 * early consumer of useFlashBeacon alongside a parallel batch's electrical
 * panel; both are legitimate uses of the same hook, not a conflict.
 * 0.5/false is the placeholder EquipmentInstance.tsx substitutes for every
 * instance until a later phase's SimulationDriver writes real values;
 * nothing here changes when that happens.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useFillLevel, useFlashBeacon } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const SHELL_RADIUS = 1.1;
const SHELL_HEIGHT = 3.0;
const CONTENT_RADIUS = 0.95;
// Same 0.4m absolute headspace as Tank.tsx's LIQUID_MAX_HEIGHT
// (2.4 - 2.0 = 0.4) — a full boiler still shows headspace above the
// water/steam line, never filling flush to the roof.
const CONTENT_MAX_HEIGHT = 2.6;

const VENT_RADIUS = 0.15;
const VENT_HEIGHT = 0.4;
// Vent stub sits centered on the shell's flat roof (local y = SHELL_HEIGHT)
// and rises straight up from it, spanning y=[3.0, 3.4].
const VENT_Y = SHELL_HEIGHT + VENT_HEIGHT / 2;

const BEACON_RADIUS = 0.09;
// Pressure-alarm light is mounted on top of the vent stub (not floating
// beside it), so it reads as a fixture on the pipe. Vent top sits at
// SHELL_HEIGHT + VENT_HEIGHT = 3.4. The beacon's *lowest point* (center
// minus its own radius) must clear that — same "clear the tallest extent,
// not just its center" discipline as Tank.tsx/Conveyor.tsx:
// 3.4 + BEACON_RADIUS(0.09) + 0.1 margin = 3.59; lowest point =
// 3.59 - 0.09 = 3.5, a full 0.1m above the vent top.
const BEACON_Y = SHELL_HEIGHT + VENT_HEIGHT + BEACON_RADIUS + 0.1;

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette (emerald/yellow/amber/red) — simulated equipment
// must never be visually confusable with real device status.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const WARNING_COLOR = "#f59e0b";
const INDICATOR_RADIUS = 0.1;
// Side-mounted at mid-height — a genuine radial case like Pump.tsx's
// INDICATOR_X, since the roof here is already occupied by the vent +
// beacon and can't double as Tank.tsx's top-mounted spot. The sphere's
// *surface*, not its center, must clear the shell's curved surface:
// INDICATOR_X - INDICATOR_RADIUS must exceed SHELL_RADIUS.
// 1.1 + 0.1 + 0.05 = 1.25 puts the near edge at 1.15, 0.05m outside the
// shell wall (1.1) — same margin Pump.tsx's INDICATOR_X uses.
const INDICATOR_X = SHELL_RADIUS + INDICATOR_RADIUS + 0.05;
// Mid-height (1.5) sits inside the shell's own vertical extent (0 to 3.0),
// clear of both the roof fixtures above and the floor below.
const INDICATOR_Y = SHELL_HEIGHT / 2;
const LABEL_Y = BEACON_Y + 0.3;

export default function Boiler({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const { height, positionY } = useFillLevel(runtimeState.value, CONTENT_MAX_HEIGHT);
  const beaconRef = useRef<THREE.Mesh>(null);
  useFlashBeacon(beaconRef, runtimeState.faulted, 0.15);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Shell — sturdier than Tank.tsx: higher metalness, much lower
          transparency, identical wall-clearance proportions */}
      <mesh position={[0, SHELL_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[SHELL_RADIUS, SHELL_RADIUS, SHELL_HEIGHT, 24]} />
        <meshStandardMaterial color="#475569" roughness={0.35} metalness={0.6} transparent opacity={0.85} />
      </mesh>

      {/* Water/steam content — bottom-anchored, height/position driven by useFillLevel */}
      <mesh position={[0, positionY, 0]}>
        <cylinderGeometry args={[CONTENT_RADIUS, CONTENT_RADIUS, height, 20]} />
        <meshStandardMaterial color="#7dd3fc" roughness={0.2} metalness={0.1} transparent opacity={0.8} />
      </mesh>

      {/* Roof vent/pipe stub */}
      <mesh position={[0, VENT_Y, 0]} castShadow>
        <cylinderGeometry args={[VENT_RADIUS, VENT_RADIUS, VENT_HEIGHT, 14]} />
        <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.6} />
      </mesh>

      {/* Pressure-alarm beacon — useFlashBeacon pulses this when faulted,
          holds a dim steady pilot glow otherwise (baseIntensity 0.15) */}
      <mesh ref={beaconRef} position={[0, BEACON_Y, 0]}>
        <sphereGeometry args={[BEACON_RADIUS, 12, 12]} />
        <meshStandardMaterial
          color={WARNING_COLOR}
          emissive={WARNING_COLOR}
          emissiveIntensity={0.15}
          toneMapped={false}
        />
      </mesh>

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
        <Text font={LABEL_FONT} fontSize={0.22} color="#94a3b8" anchorX="center" anchorY="middle">
          {instance.id}
        </Text>
      </Billboard>
    </group>
  );
}
