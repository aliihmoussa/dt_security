/**
 * Pump housing with a visibly rotating impeller disc mounted on top. The
 * disc spins about local Y (useRotatingPart is fixed to Y-axis rotation)
 * which is deliberately chosen here over a horizontal shaft: this scene's
 * default camera looks down at a steep angle (see FacilityTwin.tsx's
 * camera={{position:[0,20,24]}}), so a Y-axis-spinning disc reads clearly
 * from that vantage while a shaft spinning about its own horizontal axis
 * would look nearly static from above. runtimeState.value in [0, 1] gates
 * rotation speed (0 = shaft stopped) — 0.5 is the placeholder default
 * substituted by EquipmentInstance.tsx until a later phase's
 * SimulationDriver writes real values; nothing here changes when that
 * happens.
 */
import { useRef } from "react";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { useRotatingPart } from "../animationHooks";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const HOUSING_RADIUS = 0.5;
const HOUSING_HEIGHT = 0.8;
// Base plate must fully contain the housing's circular footprint
// (diameter 2 * HOUSING_RADIUS = 1.0) with a small mounting lip on every
// side, not just along X — an earlier version used BASE_DEPTH 0.8 (half-
// depth 0.4), which is narrower than the housing radius (0.5) and let the
// cylinder overhang the plate by 0.1m along Z.
const BASE_WIDTH = 2 * HOUSING_RADIUS + 0.1;
const BASE_DEPTH = 2 * HOUSING_RADIUS + 0.1;
const BASE_HEIGHT = 0.2;
const IMPELLER_RADIUS = 0.38;
const IMPELLER_THICKNESS = 0.08;
// Housing top sits at BASE_HEIGHT + HOUSING_HEIGHT (1.0). The impeller
// disc's bottom face sits 0.04m clear of that (disc center offset by
// thickness/2 + 0.04), so it never z-fights the housing while still
// visually reading as "mounted directly on top of it".
const IMPELLER_Y = BASE_HEIGHT + HOUSING_HEIGHT + IMPELLER_THICKNESS / 2 + 0.04;

const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.07;
// Side-mounted at the housing's mid-height (y=0.6), which sits inside the
// housing's own vertical extent (0.2 to 1.0) — so unlike Tank/Conveyor
// (whose indicators clear their housing purely vertically), this one needs
// a genuine radial check: it's placed next to a cylinder, not above it.
// The sphere's *surface*, not its center, must clear the cylinder's
// surface: INDICATOR_X - INDICATOR_RADIUS must exceed HOUSING_RADIUS.
// 0.5 + 0.07 + 0.05 = 0.62 puts the sphere's near edge at 0.55, 0.05m
// outside the housing wall (0.5) — an earlier version of this constant
// (HOUSING_RADIUS + 0.05, i.e. only offsetting the *center*) put the near
// edge at 0.48, 0.02m *inside* the housing, invisibly buried in the
// geometry exactly like the bug RealDeviceMount.tsx's INDICATOR_Y comment
// warns about. Vertically it's also clear of the impeller's swept volume
// (impeller bottom face at y=1.04; indicator at y=0.6 is 0.44m below that).
const INDICATOR_X = HOUSING_RADIUS + INDICATOR_RADIUS + 0.05;
const INDICATOR_Y = BASE_HEIGHT + HOUSING_HEIGHT / 2;
const LABEL_Y = BASE_HEIGHT + HOUSING_HEIGHT + 0.5;

const FIN_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

export default function Pump({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const impellerRef = useRef<THREE.Group>(null);
  useRotatingPart(impellerRef, 4.5, runtimeState.value);
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;

  return (
    <group>
      <mesh position={[0, BASE_HEIGHT / 2, 0]} castShadow>
        <boxGeometry args={[BASE_WIDTH, BASE_HEIGHT, BASE_DEPTH]} />
        <meshStandardMaterial color="#334155" roughness={0.7} metalness={0.3} />
      </mesh>

      <mesh position={[0, BASE_HEIGHT + HOUSING_HEIGHT / 2, 0]} castShadow>
        <cylinderGeometry args={[HOUSING_RADIUS, HOUSING_RADIUS, HOUSING_HEIGHT, 20]} />
        <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.5} />
      </mesh>

      {/* Impeller — housing-mounted rotating element, driven by useRotatingPart */}
      <group ref={impellerRef} position={[0, IMPELLER_Y, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[IMPELLER_RADIUS, IMPELLER_RADIUS, IMPELLER_THICKNESS, 16]} />
          <meshStandardMaterial color="#1e293b" roughness={0.4} metalness={0.6} />
        </mesh>
        {/* Radial fins give the disc visible asymmetry so rotation actually reads */}
        {FIN_ANGLES.map((angle) => (
          <mesh
            key={angle}
            position={[Math.sin(angle) * IMPELLER_RADIUS * 0.7, 0, Math.cos(angle) * IMPELLER_RADIUS * 0.7]}
            rotation={[0, angle, 0]}
          >
            <boxGeometry args={[0.06, 0.05, 0.22]} />
            <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.4} />
          </mesh>
        ))}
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
