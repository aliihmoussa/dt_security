/**
 * Straight cylindrical pipe segment, mounted on two support legs like a
 * rack-run above the floor, with a scrolling flow-indicator band pattern
 * along its length. runtimeState.value in [0, 1] gates flow speed (0 = no
 * visible motion) — 0.5 is the placeholder default substituted by
 * EquipmentInstance.tsx until a later phase's SimulationDriver writes real
 * values; nothing here changes when that happens.
 *
 * Flow-indicator technique: network/flowAnimation.ts's useFlowAlongPath was
 * considered (its signature — ref, ArcLengthPath, speed, phase — has no
 * literal network-specific types), but using it here would mean building an
 * ArcLengthPath (network/routing.ts's waypoint + cumulative-distance
 * structure, designed for multi-segment orthogonal cable runs) just to
 * represent a single straight 2-point line, plus reaching across from the
 * equipment/ subsystem into the network/ subsystem for something equipment/
 * animationHooks.ts already covers. Instead this reuses
 * useConveyorScroll — its actual mechanics ("walk N evenly-spaced child
 * meshes along local X, wrap each back to the start once it exits the
 * total span") are exactly what a scrolling flow-band pattern along a
 * straight pipe needs; the fact that Conveyor.tsx uses it for belt treads
 * is incidental, not a belt-specific coupling. This also honors this
 * batch's "reuse these, don't reinvent equivalent per-frame logic"
 * instruction more directly than a cross-subsystem import would.
 *
 * Like every other equipment type here, the pipe's own geometry is never
 * status-colored (only the separate indicator sphere is) — matching
 * deviceMeshByCategory.ts's "shape only, deliberately NOT status-colored"
 * split.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useConveyorScroll } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const PIPE_RADIUS = 0.22;
const PIPE_LENGTH = 2.4; // local X — within the "2-3m" reference range
const PIPE_Y = 0.6; // centerline height above the floor, carried by legs

const LEG_HEIGHT = PIPE_Y - PIPE_RADIUS; // ground (y=0) up to the pipe's underside
const LEG_WIDTH = 0.12;
const LEG_DEPTH = 0.12;
const LEG_X = PIPE_LENGTH / 2 - 0.2; // inset from the very ends, like Conveyor.tsx's legX

const FLOW_BAND_COUNT = 6;
const FLOW_BAND_SPACING = PIPE_LENGTH / FLOW_BAND_COUNT;
const FLOW_BAND_THICKNESS = 0.06; // along X
// Proud of the pipe's own surface by the same 0.015m margin Motor.tsx's
// cooling fins use to avoid z-fighting a curved housing surface.
const FLOW_BAND_RADIUS = PIPE_RADIUS + 0.015;

const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.07;
// Pipe centerline is at PIPE_Y (0.6); its curved surface peaks at
// PIPE_Y + PIPE_RADIUS = 0.6 + 0.22 = 0.82. Same discipline as every other
// type: the indicator's own *surface*, not its center, must clear that.
// INDICATOR_Y = 0.82 + 0.07 + 0.08 = 0.97; the sphere's lowest point is
// 0.97 - 0.07 = 0.90, 0.08m clear of the pipe's top surface (0.82) — an
// offset that only accounted for the center (e.g. PIPE_RADIUS + 0.05 above
// the centerline) would put the sphere's low point at 0.6+0.22+0.05-0.07 =
// 0.80, 0.02m *inside* the pipe, the same buried-indicator bug Pump.tsx's
// comment warns against.
const INDICATOR_Y = PIPE_Y + PIPE_RADIUS + INDICATOR_RADIUS + 0.08;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function Pipe({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const flowRef = useRef<THREE.Group>(null);
  useConveyorScroll(flowRef, 1.5, runtimeState.value, FLOW_BAND_SPACING);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      {/* Support legs */}
      {[-LEG_X, LEG_X].map((x) => (
        <mesh key={x} position={[x, LEG_HEIGHT / 2, 0]} castShadow>
          <boxGeometry args={[LEG_WIDTH, LEG_HEIGHT, LEG_DEPTH]} />
          <meshStandardMaterial color="#334155" roughness={0.7} metalness={0.3} />
        </mesh>
      ))}

      {/* Pipe body */}
      <mesh position={[0, PIPE_Y, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[PIPE_RADIUS, PIPE_RADIUS, PIPE_LENGTH, 20]} />
        <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.5} />
      </mesh>

      {/* Flow-indicator bands — faked scrolling motion via useConveyorScroll,
          see header comment */}
      <group ref={flowRef} position={[0, PIPE_Y, 0]}>
        {Array.from({ length: FLOW_BAND_COUNT }, (_, i) => (
          <mesh key={i} position={[i * FLOW_BAND_SPACING - PIPE_LENGTH / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[FLOW_BAND_RADIUS, FLOW_BAND_RADIUS, FLOW_BAND_THICKNESS, 20]} />
            <meshStandardMaterial
              color="#0ea5e9"
              emissive="#0ea5e9"
              emissiveIntensity={0.5}
              toneMapped={false}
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
