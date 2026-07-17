/**
 * Horizontal shell-and-tube heat exchanger — unlike Tank/Boiler/Silo/
 * StorageTank (all vertical), this one lies on its side, axis along local
 * X, mounted on two saddle supports. A small repeated array of thin
 * parallel tubes runs the length of the shell, visible through its
 * semi-transparent wall — the same general "small repeated primitive
 * array for surface detail" idiom already used elsewhere (Conveyor.tsx's
 * tread segments, Room.tsx's WALL_SEGMENTS array), just applied to tubes
 * instead of treads/walls. There is no useFillLevel here — a heat
 * exchanger isn't a fill-level vessel. Instead runtimeState.value in
 * [0, 1] drives the tube bundle's own emissive color/intensity: cool and
 * dim toward 0 (or when faulted, which forces it fully cold regardless of
 * value), bright orange-hot toward 1 — a plain per-render computation, not
 * a new animation hook, in the same spirit as useFillLevel itself being
 * plain computation rather than a useFrame subscription. 0.5/false is the
 * placeholder EquipmentInstance.tsx substitutes for every instance until a
 * later phase's SimulationDriver writes real values; nothing here changes
 * when that happens.
 */
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const SHELL_RADIUS = 0.55;
const SHELL_LENGTH = 2.6; // local X — the shell's long axis
const SUPPORT_HEIGHT = 0.5;
// Shell center sits one radius above the top of the saddle supports, so
// its underside just rests on them.
const SHELL_Y = SUPPORT_HEIGHT + SHELL_RADIUS; // 1.05, spans y=[0.5, 1.6]
const SHELL_TOP_Y = SHELL_Y + SHELL_RADIUS; // 1.6

const SUPPORT_X = SHELL_LENGTH / 2 - 0.3; // matches Conveyor.tsx's legX derivation
const SUPPORT_SIZE: [number, number, number] = [0.15, SUPPORT_HEIGHT, SHELL_RADIUS * 1.6];

const TUBE_RADIUS = 0.05;
// Shorter than the shell so tube ends stay concealed inside the shell's
// own capped ends rather than poking through them.
const TUBE_LENGTH = SHELL_LENGTH - 0.2;
// Tube bundle arranged as a ring of 6 plus 1 center tube (a classic
// shell-and-tube cross-section). Ring radius (0.32) plus tube radius
// (0.05) reaches 0.37 at most — 0.18m inside SHELL_RADIUS (0.55), so the
// bundle never touches the shell wall.
const TUBE_RING_RADIUS = 0.32;
const TUBE_RING_ANGLES = [0, 1, 2, 3, 4, 5].map((i) => (i * Math.PI) / 3);
const TUBE_OFFSETS: Array<[number, number]> = [
  [0, 0],
  ...TUBE_RING_ANGLES.map((angle): [number, number] => [
    Math.sin(angle) * TUBE_RING_RADIUS,
    Math.cos(angle) * TUBE_RING_RADIUS,
  ]),
];

const COLD_COLOR = new THREE.Color("#1d4ed8");
const HOT_COLOR = new THREE.Color("#f97316");

// Deliberately cyan/red, distinct from Topology3D/statusColor.ts's real
// security-device palette — see Tank.tsx for the full rationale.
const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.08;
// Top-mounted, purely vertical clearance case (like Tank.tsx/Conveyor.tsx)
// despite the shell being horizontal — directly above the topmost point of
// the curved shell (SHELL_TOP_Y = 1.6) is still just a single Y
// coordinate, no radial check needed since nothing else occupies that
// spot. 1.6 + 0.08 + 0.1 margin = 1.78; lowest point = 1.78 - 0.08 = 1.70,
// 0.1m clear of the shell top.
const INDICATOR_Y = SHELL_TOP_Y + INDICATOR_RADIUS + 0.1;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function HeatExchanger({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const clampedValue = Math.min(1, Math.max(0, runtimeState.value));
  const heatFactor = runtimeState.faulted ? 0 : clampedValue;
  const tubeColor = COLD_COLOR.clone().lerp(HOT_COLOR, heatFactor);
  const tubeEmissiveIntensity = 0.1 + heatFactor * 0.9;
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Saddle supports */}
      {[-SUPPORT_X, SUPPORT_X].map((x) => (
        <mesh key={x} position={[x, SUPPORT_HEIGHT / 2, 0]} castShadow>
          <boxGeometry args={SUPPORT_SIZE} />
          <meshStandardMaterial color="#334155" roughness={0.7} metalness={0.3} />
        </mesh>
      ))}

      {/* Shell — horizontal (rotated onto local X), semi-transparent so the tube bundle inside stays legible */}
      <mesh position={[0, SHELL_Y, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[SHELL_RADIUS, SHELL_RADIUS, SHELL_LENGTH, 24]} />
        <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.4} transparent opacity={0.5} />
      </mesh>

      {/* Tube bundle — value/faulted-driven emissive color+intensity, plain computation, no useFrame needed */}
      <group position={[0, SHELL_Y, 0]}>
        {TUBE_OFFSETS.map(([dy, dz], i) => (
          <mesh key={i} position={[0, dy, dz]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[TUBE_RADIUS, TUBE_RADIUS, TUBE_LENGTH, 10]} />
            <meshStandardMaterial
              color={tubeColor}
              emissive={tubeColor}
              emissiveIntensity={tubeEmissiveIntensity}
              toneMapped={false}
              roughness={0.4}
              metalness={0.5}
            />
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
        <Text font={LABEL_FONT} fontSize={0.2} color="#94a3b8" anchorX="center" anchorY="middle">
          {instance.id}
        </Text>
      </Billboard>
    </group>
  );
}
