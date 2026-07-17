/**
 * Long low frame with a scrolling belt surface, oriented along its local X
 * (long) axis — instance.rotationY (data-authored) orients the whole
 * assembly in world space. runtimeState.value in [0, 1] gates belt speed
 * (0 = stopped) — 0.5 is the placeholder default substituted by
 * EquipmentInstance.tsx until a later phase's SimulationDriver writes real
 * values; nothing here changes when that happens.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useConveyorScroll } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const FRAME_LENGTH = 4.0; // local X — the conveyor's long axis
const FRAME_WIDTH = 0.8; // local Z — belt width
const FRAME_HEIGHT = 0.9; // leg height; belt bed sits on top of this
const BED_THICKNESS = 0.08;
const SEGMENT_COUNT = 10;
const SEGMENT_SPACING = FRAME_LENGTH / SEGMENT_COUNT;
const SEGMENT_SIZE: [number, number, number] = [0.12, 0.02, FRAME_WIDTH - 0.1];

const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.08;
// Belt bed top sits at FRAME_HEIGHT + BED_THICKNESS/2 (0.94), which is also
// clear of the legs (max height FRAME_HEIGHT = 0.9). The indicator's
// *lowest point* — center minus its own radius, not just the center offset
// below — must clear that: (0.94 + 0.31) - INDICATOR_RADIUS(0.08) = 1.17,
// 0.23m above the bed top. Matches RealDeviceMount.tsx's "clear the
// tallest extent with headroom" discipline, here against the belt bed
// instead of a per-category housing table.
const INDICATOR_Y = FRAME_HEIGHT + BED_THICKNESS / 2 + 0.31;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function Conveyor({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const segmentsRef = useRef<THREE.Group>(null);
  useConveyorScroll(segmentsRef, 1.2, runtimeState.value, SEGMENT_SPACING);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  const legX = FRAME_LENGTH / 2 - 0.25;

  return (
    <group>
      {/* Legs */}
      {[-legX, legX].map((x) => (
        <mesh key={x} position={[x, FRAME_HEIGHT / 2, 0]} castShadow>
          <boxGeometry args={[0.15, FRAME_HEIGHT, FRAME_WIDTH - 0.1]} />
          <meshStandardMaterial color="#334155" roughness={0.7} metalness={0.3} />
        </mesh>
      ))}

      {/* Belt bed */}
      <mesh position={[0, FRAME_HEIGHT, 0]} castShadow>
        <boxGeometry args={[FRAME_LENGTH, BED_THICKNESS, FRAME_WIDTH]} />
        <meshStandardMaterial color="#1e293b" roughness={0.8} metalness={0.2} />
      </mesh>

      {/* Tread segments — faked belt scroll, see useConveyorScroll */}
      <group ref={segmentsRef} position={[0, FRAME_HEIGHT + BED_THICKNESS / 2 + 0.011, 0]}>
        {Array.from({ length: SEGMENT_COUNT }, (_, i) => (
          <mesh key={i} position={[i * SEGMENT_SPACING - FRAME_LENGTH / 2, 0, 0]}>
            <boxGeometry args={SEGMENT_SIZE} />
            <meshStandardMaterial color="#475569" roughness={0.6} metalness={0.2} />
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
