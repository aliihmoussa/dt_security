import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Billboard, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { Position } from "./layout";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";
// Deliberately outside the active/flagged/throttled/isolated palette (statusColor.ts)
// so the hub is never mistaken for a device status.
const GATEWAY_COLOR = "#38bdf8";

interface Props {
  position: Position;
}

/**
 * The central hub every device's edge (see Edges.tsx) connects to. Not a
 * Device — it has no Ditto-backed id/detail, so it's excluded from
 * computeLayout()/the devices array and only ever rendered as this one
 * extra scene node.
 */
export default function GatewayNode({ position }: Props) {
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame((_, delta) => {
    if (meshRef.current) meshRef.current.rotation.y += delta * 0.2;
  });

  return (
    <group position={position}>
      <Select enabled>
        <mesh ref={meshRef} castShadow>
          <icosahedronGeometry args={[0.65, 0]} />
          <meshStandardMaterial
            color={GATEWAY_COLOR}
            emissive={GATEWAY_COLOR}
            emissiveIntensity={0.9}
            toneMapped={false}
          />
        </mesh>
      </Select>

      <Billboard position={[0, -1.05, 0]}>
        <Text font={LABEL_FONT} fontSize={0.28} color="#7dd3fc" anchorX="center" anchorY="middle">
          GATEWAY
        </Text>
      </Billboard>
    </group>
  );
}
