/**
 * Pipe-junction-style gate/ball valve: a short horizontal body with flanged
 * ends, a bonnet + stem rising from the top, and a lever handle mounted on
 * the stem. Unlike Motor/Pump/Conveyor's continuously-driven parts, a
 * valve's handle sits at a *fixed* angle proportional to runtimeState.value
 * — it doesn't spin, it points. That's a deliberate "changes on re-render,
 * not per-frame" case, the same category useFillLevel (animationHooks.ts)
 * already establishes for Tank's liquid level: no useFrame subscription is
 * added here, the angle is just a plain computed JSX rotation prop that
 * React re-applies whenever runtimeState.value changes. Standard ball-valve
 * convention: handle perpendicular to the pipe run reads as closed
 * (value=0), handle parallel to the pipe run reads as open (value=1) — a
 * 90° sweep around the stem's own (vertical, local Y) axis, so this uses
 * rotation.y rather than rotation.z (the valve body's long/flow axis here
 * is local X, and it's a rotation about the *vertical* stem that swings the
 * handle from "across" to "along" that axis).
 *
 * The handle is a single elongated bar rather than a symmetric wheel:
 * exactly like Pump.tsx's radial fins or Motor.tsx's bolt marker, a
 * rotation (even a static one) needs visible asymmetry to read at all — a
 * plain torus/wheel from most camera angles wouldn't visibly convey which
 * way it's pointing, so a bar is used instead.
 */
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import { EquipmentProps } from "../registry";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

const BODY_RADIUS = 0.28;
const BODY_LENGTH = 0.7; // local X — the valve's flow axis
const FLANGE_RADIUS = 0.32;
const FLANGE_THICKNESS = 0.05;
const BONNET_RADIUS = 0.14;
const BONNET_HEIGHT = 0.22;
const STEM_RADIUS = 0.035;
const STEM_HEIGHT = 0.18;
const HANDLE_LENGTH = 0.5;
const HANDLE_HEIGHT = 0.04; // box Y-thickness
const HANDLE_DEPTH = 0.06; // box Z-thickness

// Body sits on the ground plane like every other equipment type (base at
// y=0), so its center is one radius up.
const BODY_Y = BODY_RADIUS;
const BODY_TOP_Y = 2 * BODY_RADIUS;
const BONNET_Y = BODY_TOP_Y + BONNET_HEIGHT / 2;
const BONNET_TOP_Y = BODY_TOP_Y + BONNET_HEIGHT;
const STEM_Y = BONNET_TOP_Y + STEM_HEIGHT / 2;
const STEM_TOP_Y = BONNET_TOP_Y + STEM_HEIGHT;
// Handle center sits 0.01m clear of the stem's top face — flush-mounted,
// not embedded.
const HANDLE_Y = STEM_TOP_Y + HANDLE_HEIGHT / 2 + 0.01;
const HANDLE_TOP_Y = HANDLE_Y + HANDLE_HEIGHT / 2;

const STATUS_COLOR = { normal: "#22d3ee", faulted: "#f87171" };
const INDICATOR_RADIUS = 0.07;
// The handle pivots about the stem's own vertical axis (local x=0, z=0), so
// regardless of its rotation angle its highest point is always
// HANDLE_TOP_Y directly above that same axis — a handle bar rotating in a
// horizontal plane never changes its own Y extent. Placing the indicator
// on that same axis means the clearance check only needs to consider Y,
// not the handle's full horizontal sweep: INDICATOR_Y - INDICATOR_RADIUS
// must exceed HANDLE_TOP_Y. HANDLE_TOP_Y = 0.99 + 0.02 = 1.01;
// INDICATOR_Y = 1.01 + 0.07 + 0.05 = 1.13, so the sphere's lowest point is
// 1.13 - 0.07 = 1.06, 0.05m clear of the handle top (1.01) at every
// rotation angle — same "clear the tallest extent with headroom, checked
// against the sphere's own surface" discipline as every other type here.
const INDICATOR_Y = HANDLE_TOP_Y + INDICATOR_RADIUS + 0.05;
const LABEL_Y = INDICATOR_Y + 0.25;

export default function Valve({ instance, runtimeState }: EquipmentProps): JSX.Element {
  const statusColor = runtimeState.faulted ? STATUS_COLOR.faulted : STATUS_COLOR.normal;
  const clampedValue = Math.min(1, Math.max(0, runtimeState.value));
  // 0 -> handle across the flow axis (closed), 1 -> handle along the flow
  // axis (open). Plain re-render-driven rotation, see header comment.
  const handleAngle = clampedValue * (Math.PI / 2);

  return (
    <group>
      {/* Body — short horizontal cylinder, the pipe-junction itself */}
      <mesh position={[0, BODY_Y, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[BODY_RADIUS, BODY_RADIUS, BODY_LENGTH, 20]} />
        <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.5} />
      </mesh>

      {/* Flanges — mounting discs at each end, reading as pipe connections */}
      {[-BODY_LENGTH / 2, BODY_LENGTH / 2].map((x) => (
        <mesh key={x} position={[x, BODY_Y, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[FLANGE_RADIUS, FLANGE_RADIUS, FLANGE_THICKNESS, 20]} />
          <meshStandardMaterial color="#334155" roughness={0.6} metalness={0.4} />
        </mesh>
      ))}

      {/* Bonnet — housing where the stem exits the body */}
      <mesh position={[0, BONNET_Y, 0]} castShadow>
        <cylinderGeometry args={[BONNET_RADIUS, BONNET_RADIUS, BONNET_HEIGHT, 16]} />
        <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.4} />
      </mesh>

      {/* Stem — fixed, does not rotate itself; only the handle atop it does */}
      <mesh position={[0, STEM_Y, 0]} castShadow>
        <cylinderGeometry args={[STEM_RADIUS, STEM_RADIUS, STEM_HEIGHT, 12]} />
        <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.6} />
      </mesh>

      {/* Handle — fixed angle proportional to runtimeState.value, see header comment */}
      <group position={[0, HANDLE_Y, 0]} rotation={[0, handleAngle, 0]}>
        <mesh castShadow>
          <boxGeometry args={[HANDLE_LENGTH, HANDLE_HEIGHT, HANDLE_DEPTH]} />
          <meshStandardMaterial color="#dc2626" roughness={0.5} metalness={0.3} />
        </mesh>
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
