import { useRef, useState } from "react";
import { useFrame, ThreeEvent } from "@react-three/fiber";
import { Billboard, Html, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { Device } from "../../types";
import { Position } from "./layout";
import { deriveDisplayStatus, colorFor, labelFor } from "./statusColor";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

interface Props {
  device: Device;
  position: Position;
  hasRecentAlert: boolean;
  flashing: boolean;
  onSelect: (id: string) => void;
}

export default function DeviceNode({ device, position, hasRecentAlert, flashing, onSelect }: Props) {
  const meshRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const status = deriveDisplayStatus(device, hasRecentAlert);
  const color = colorFor(status);
  const shortLabel = device.id.replace("sensor_device_", "");

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.elapsedTime;
    // Slow, persistent "breathing" for any non-active status, with the
    // existing sharp 2s post-alert flash layered on top. Frequencies
    // (1.5 vs 10 rad/s) and amplitudes are deliberately mismatched so the
    // two don't produce a visible beat pattern against each other, and the
    // flash clearly dominates during its window before falling back to
    // just the breathing pulse once it expires.
    const breathe = status !== "active" ? Math.sin(t * 1.5) * 0.06 : 0;
    const flash = flashing ? Math.sin(t * 10) * 0.25 : 0;
    meshRef.current.scale.setScalar(1 + breathe + flash);
  });

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(true);
    document.body.style.cursor = "pointer";
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHovered(false);
    document.body.style.cursor = "auto";
  };

  return (
    <group position={position} onPointerOver={handlePointerOver} onPointerOut={handlePointerOut}>
      <Select enabled>
        <mesh
          ref={meshRef}
          castShadow
          onClick={(e) => { e.stopPropagation(); onSelect(device.id); }}
        >
          <sphereGeometry args={[0.45, 16, 16]} />
          <meshStandardMaterial
            color={color}
            emissive={color}
            emissiveIntensity={status === "isolated" ? 1.1 : 0.6}
            toneMapped={false}
          />
        </mesh>
      </Select>

      {device.criticality === "critical" && (
        <Select enabled>
          <mesh position={[0, -0.44, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.6, 0.72, 32]} />
            <meshBasicMaterial color="#fbbf24" toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        </Select>
      )}

      {/* Billboarded so the label stays legible while the camera orbits or auto-rotates */}
      <Billboard position={[0, -0.7, 0]}>
        <Text font={LABEL_FONT} fontSize={0.32} color="#94a3b8" anchorX="center" anchorY="middle">
          {shortLabel}
        </Text>
      </Billboard>

      {hovered && (
        <Html position={[0, 0.75, 0]} center occlude={false} style={{ pointerEvents: "none" }}>
          <div className="px-2.5 py-1.5 rounded bg-slate-900/95 border border-slate-700 text-[11px] whitespace-nowrap shadow-lg">
            <div className="font-mono text-slate-100">{shortLabel}</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
              <span className="text-slate-400">{labelFor(status)}</span>
              {device.criticality === "critical" && (
                <span className="text-yellow-400 ml-1">· critical</span>
              )}
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}
