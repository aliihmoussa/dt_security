/**
 * Flat wall-cabinet-style electrical panel: a shallow box body, a slightly
 * smaller "door" face plate, a 2x3 grid of small indicator lights on that
 * door, and a side handle. This is animationHooks.ts's first real consumer
 * of useFlashBeacon — one grid light (top-right, amber) is the panel's
 * alarm beacon and pulses via useFlashBeacon(ref, runtimeState.faulted)
 * exactly when the panel is faulted; the other 5 grid lights are static
 * decorative detail (a real panel's other breaker/status LEDs, which this
 * codebase has no per-light state to drive individually). The panel's main
 * STATUS_COLOR indicator sphere above the cabinet is unrelated to the
 * alarm beacon and follows the same Select/clearance-math convention as
 * every other equipment type — the beacon is an additional type-specific
 * detail, not a replacement for it.
 *
 * The door and its grid lights are mounted flush-proud of their parent
 * surface (each layer's back face exactly meets the previous layer's front
 * face, e.g. door center z = PANEL_DEPTH/2 + DOOR_DEPTH/2) rather than
 * partially embedded — the same "flush, not buried" stacking discipline
 * Pump.tsx/Tank.tsx use between their own base/housing layers, extended
 * here to a 3-layer stack (panel -> door -> lights) instead of 2.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useFlashBeacon } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const PANEL_WIDTH = 0.8; // local X
const PANEL_HEIGHT = 1.0; // local Y — panel stands on the floor, base at y=0
const PANEL_DEPTH = 0.15; // local Z — shallow, cabinet-like

const DOOR_WIDTH = PANEL_WIDTH - 0.08;
const DOOR_HEIGHT = PANEL_HEIGHT - 0.08;
const DOOR_DEPTH = 0.02;
// Flush-mounted on the panel's front face (PANEL_DEPTH/2 = 0.075): the
// door's own back face sits exactly there, so its center is offset by half
// its own depth beyond it.
const DOOR_FRONT_Z = PANEL_DEPTH / 2 + DOOR_DEPTH;
const DOOR_CENTER_Z = PANEL_DEPTH / 2 + DOOR_DEPTH / 2;

const DOT_RADIUS = 0.025;
// Grid lights sit flush-proud of the door face the same way: each dot's
// back half meets the door's front face exactly, center offset by its own
// radius beyond DOOR_FRONT_Z — never embedded into the door geometry.
const DOT_Z = DOOR_FRONT_Z + DOT_RADIUS;
const LIGHT_COLS = [-0.22, 0, 0.22];
const LIGHT_ROWS = [0.78, 0.62]; // local Y, upper half of the panel (0.04-0.96 is the door's own extent)
// Top-right grid position is the alarm beacon; the other 5 are static.
const ALARM_POSITION: [number, number] = [LIGHT_COLS[2], LIGHT_ROWS[0]];
const STATIC_LIGHT_POSITIONS: [number, number][] = [
  [LIGHT_COLS[0], LIGHT_ROWS[0]],
  [LIGHT_COLS[1], LIGHT_ROWS[0]],
  [LIGHT_COLS[0], LIGHT_ROWS[1]],
  [LIGHT_COLS[1], LIGHT_ROWS[1]],
  [LIGHT_COLS[2], LIGHT_ROWS[1]],
];

const HANDLE_WIDTH = 0.03;
const HANDLE_HEIGHT = 0.18;
const HANDLE_DEPTH = 0.03;
const HANDLE_X = PANEL_WIDTH / 2 - 0.08;
const HANDLE_Y = PANEL_HEIGHT * 0.3;
const HANDLE_Z = DOOR_FRONT_Z + HANDLE_DEPTH / 2;

const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.07;
// Panel top sits at PANEL_HEIGHT (1.0). Same discipline as every other
// type: the indicator's own surface, not its center, must clear that.
// INDICATOR_Y = 1.0 + 0.07 + 0.08 = 1.15; the sphere's lowest point is
// 1.15 - 0.07 = 1.08, 0.08m clear of the panel top (1.0). A version that
// only offset the center by INDICATOR_RADIUS + 0.05 above the panel top
// (1.0 + 0.12 = 1.12) would put the sphere's low point at 1.05, still
// 0.05m clear here (this panel's flat top makes the margin more forgiving
// than a curved-housing case like Pump.tsx's), but this file keeps the same
// explicit 0.08m margin as Motor.tsx/Pipe.tsx for consistency rather than
// trimming it down just because this particular shape allows it.
const INDICATOR_Y = PANEL_HEIGHT + INDICATOR_RADIUS + 0.08;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function ElectricalPanel({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const alarmRef = useRef<THREE.Mesh>(null);
  useFlashBeacon(alarmRef, runtimeState.faulted, 0.5);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Cabinet body */}
      <mesh position={[0, PANEL_HEIGHT / 2, 0]} castShadow>
        <boxGeometry args={[PANEL_WIDTH, PANEL_HEIGHT, PANEL_DEPTH]} />
        <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.4} />
      </mesh>

      {/* Door face plate — flush-proud of the cabinet front, see header comment */}
      <mesh position={[0, PANEL_HEIGHT / 2, DOOR_CENTER_Z]} castShadow>
        <boxGeometry args={[DOOR_WIDTH, DOOR_HEIGHT, DOOR_DEPTH]} />
        <meshStandardMaterial color="#1e293b" roughness={0.5} metalness={0.3} />
      </mesh>

      {/* Handle */}
      <mesh position={[HANDLE_X, HANDLE_Y, HANDLE_Z]} castShadow>
        <boxGeometry args={[HANDLE_WIDTH, HANDLE_HEIGHT, HANDLE_DEPTH]} />
        <meshStandardMaterial color="#64748b" roughness={0.4} metalness={0.6} />
      </mesh>

      {/* Static indicator lights — decorative, not animated */}
      {STATIC_LIGHT_POSITIONS.map(([x, y]) => (
        <mesh key={`${x}-${y}`} position={[x, y, DOT_Z]}>
          <sphereGeometry args={[DOT_RADIUS, 10, 10]} />
          <meshStandardMaterial color="#22c55e" emissive="#22c55e" emissiveIntensity={0.5} toneMapped={false} />
        </mesh>
      ))}

      {/* Alarm beacon — the grid's one animated light, first real consumer
          of useFlashBeacon */}
      <mesh ref={alarmRef} position={[ALARM_POSITION[0], ALARM_POSITION[1], DOT_Z]}>
        <sphereGeometry args={[DOT_RADIUS, 10, 10]} />
        <meshStandardMaterial color="#f59e0b" emissive="#f59e0b" emissiveIntensity={0.5} toneMapped={false} />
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
        <Text font={LABEL_FONT} fontSize={0.2} color="#94a3b8" anchorX="center" anchorY="middle">
          {instance.id}
        </Text>
      </Billboard>
    </group>
  );
}
