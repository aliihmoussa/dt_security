import { useMemo, useRef, useState } from "react";
import { useFrame, ThreeEvent } from "@react-three/fiber";
import { Billboard, Html, Text } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { Device } from "../../../types";
import { computeRealDevicePlacements, RealDevicePlacement } from "../data/facilityLayout";
import { deriveDisplayStatus, colorFor, labelFor } from "../../Topology3D/statusColor";
import { geometryForCategory } from "./deviceMeshByCategory";
import { useFacilityStore } from "../store/facilityStore";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";
const RECENT_ALERT_WINDOW_MS = 30_000;
const INDICATOR_RADIUS = 0.045;
// Tallest housing (network_infra, deviceMeshByCategory.ts) tops out at
// local y=0.12. The indicator must clear that even at the flash animation's
// peak scale (~1.31x), so it's placed well above every housing rather than
// at a fixed offset that happened to clear only the camera housing's
// forward-facing (not upward-facing) detail geometry.
const INDICATOR_Y = 0.20;
const LABEL_Y = 0.33;
const HTML_Y = 0.43;

interface MountedDeviceProps {
  placement: RealDevicePlacement;
  device: Device;
  hasRecentAlert: boolean;
  flashing: boolean;
  onSelect: (id: string) => void;
}

/**
 * One mounted real device: category-shaped housing (deviceMeshByCategory)
 * plus a separate status-colored indicator, animated/bloomed/labeled the
 * same way Topology3D/DeviceNode.tsx does its single sphere. Factored out
 * so RealDeviceMount's 40 instances aren't 40 copy-pasted mesh blocks.
 */
function MountedDevice({ placement, device, hasRecentAlert, flashing, onSelect }: MountedDeviceProps) {
  const indicatorRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const status = deriveDisplayStatus(device, hasRecentAlert);
  const color = colorFor(status);
  const label = placement.deviceName ?? placement.deviceId;

  useFrame(({ clock }) => {
    if (!indicatorRef.current) return;
    const t = clock.elapsedTime;
    // Same composition as DeviceNode.tsx: a slow non-active "breathing"
    // pulse with the sharp post-alert flash layered on top, mismatched
    // frequencies so they don't beat against each other visually.
    const breathe = status !== "active" ? Math.sin(t * 1.5) * 0.06 : 0;
    const flash = flashing ? Math.sin(t * 10) * 0.25 : 0;
    indicatorRef.current.scale.setScalar(1 + breathe + flash);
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
    <group
      position={placement.position}
      rotation={[0, placement.rotationY, 0]}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onSelect(placement.deviceId);
      }}
    >
      {geometryForCategory(placement.category)}

      {/* Status indicator — raised above every category's tallest housing
          extent (network_infra tops out at y=0.12), including headroom for
          the flash animation's peak scale, not just a fixed offset tuned
          against one category. */}
      <Select enabled>
        <mesh ref={indicatorRef} position={[0, INDICATOR_Y, 0]}>
          <sphereGeometry args={[INDICATOR_RADIUS, 12, 12]} />
          <meshStandardMaterial
            color={color}
            emissive={color}
            emissiveIntensity={status === "isolated" ? 1.1 : 0.6}
            toneMapped={false}
          />
        </mesh>
      </Select>

      <Billboard position={[0, LABEL_Y, 0]}>
        <Text font={LABEL_FONT} fontSize={0.09} color="#94a3b8" anchorX="center" anchorY="middle" maxWidth={1.2}>
          {label}
        </Text>
      </Billboard>

      {hovered && (
        <Html position={[0, HTML_Y, 0]} center occlude={false} style={{ pointerEvents: "none" }}>
          <div className="px-2.5 py-1.5 rounded bg-slate-900/95 border border-slate-700 text-[11px] whitespace-nowrap shadow-lg">
            <div className="font-mono text-slate-100">{label}</div>
            <div className="text-slate-400">{placement.category.replace(/_/g, " ")}</div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="inline-block w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
              <span className="text-slate-400">{labelFor(status)}</span>
              {device.criticality === "critical" && <span className="text-yellow-400 ml-1">· critical</span>}
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

interface Props {
  onSelectDevice: (id: string) => void;
}

/**
 * Renders every live real device at its computed facility placement.
 * Devices/alerts are read from facilityStore (written only by
 * useSyncRealDevicesToStore.ts); placements are derived fresh from the
 * current device roster, mirroring computeRealDevicePlacements' own
 * "computed, not hand-authored" precedent.
 */
export default function RealDeviceMount({ onSelectDevice }: Props): JSX.Element {
  const devices = useFacilityStore((s) => s.devices);
  const alertFlash = useFacilityStore((s) => s.alertFlash);
  const alerts = useFacilityStore((s) => s.alerts);

  const placements = useMemo(() => computeRealDevicePlacements(Object.values(devices)), [devices]);

  const now = Date.now();

  return (
    <>
      {placements.map((placement) => {
        const device = devices[placement.deviceId];
        if (!device) return null;
        const hasRecentAlert = alerts.some(
          (a) => a.device_id === placement.deviceId && now - new Date(a.time).getTime() < RECENT_ALERT_WINDOW_MS
        );
        const flashUntil = alertFlash[placement.deviceId];
        const flashing = !!flashUntil && flashUntil > now;
        return (
          <MountedDevice
            key={placement.deviceId}
            placement={placement}
            device={device}
            hasRecentAlert={hasRecentAlert}
            flashing={flashing}
            onSelect={onSelectDevice}
          />
        );
      })}
    </>
  );
}
