import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Text } from "@react-three/drei";
import * as THREE from "three";
import { Device } from "../../types";
import { Position } from "./layout";
import { deriveDisplayStatus, colorFor } from "./statusColor";

interface Props {
  device: Device;
  position: Position;
  hasRecentAlert: boolean;
  flashing: boolean;
  onSelect: (id: string) => void;
}

export default function DeviceNode({ device, position, hasRecentAlert, flashing, onSelect }: Props) {
  const meshRef = useRef<THREE.Mesh>(null);
  const status = deriveDisplayStatus(device, hasRecentAlert);
  const color = colorFor(status);
  const shortLabel = device.id.replace("sensor_device_", "");

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    meshRef.current.scale.setScalar(
      flashing ? 1 + Math.sin(clock.elapsedTime * 10) * 0.25 : 1
    );
  });

  return (
    <group position={position}>
      <mesh ref={meshRef} onClick={(e) => { e.stopPropagation(); onSelect(device.id); }}>
        <sphereGeometry args={[0.45, 16, 16]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={status === "isolated" ? 0.65 : 0.3}
        />
      </mesh>

      {device.criticality === "critical" && (
        <mesh position={[0, 0.85, 0]}>
          <coneGeometry args={[0.16, 0.28, 4]} />
          <meshStandardMaterial color="#e2e8f0" />
        </mesh>
      )}

      <Text
        position={[0, -0.7, 0]}
        fontSize={0.32}
        color="#94a3b8"
        anchorX="center"
        anchorY="middle"
      >
        {shortLabel}
      </Text>
    </group>
  );
}
