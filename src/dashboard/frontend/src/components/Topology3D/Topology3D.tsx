import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { EffectComposer, Selection, SelectiveBloom } from "@react-three/postprocessing";
import { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { useDevices } from "../../hooks/useDevices";
import { Alert } from "../../types";
import socket from "../../socket";
import { computeLayout } from "./layout";
import DeviceNode from "./DeviceNode";
import GatewayNode from "./GatewayNode";
import Edges from "./Edges";
import HUD from "./HUD";
import { colorFor, labelFor, DisplayStatus } from "./statusColor";

const RECENT_ALERT_WINDOW_MS = 30_000;
const FLASH_DURATION_MS = 2_000;
const IDLE_ROTATE_DELAY_MS = 7_000;
const LEGEND_STATUSES: DisplayStatus[] = ["active", "flagged", "throttled", "isolated"];
const GATEWAY_POSITION: [number, number, number] = [0, 0, 0];
// Matches the ring layout's max radius (BASE_RADIUS=4 + 2*RING_SPACING=3.2 -> 10.4
// at 40 devices) with headroom, so fog stays a subtle depth cue rather than
// hiding nodes even fully zoomed out (OrbitControls maxDistance=40 below).
const FOG_NEAR = 16;
const FOG_FAR = 48;

interface Props {
  onSelectDevice: (id: string) => void;
}

export default function Topology3D({ onSelectDevice }: Props) {
  const { devices, lastUpdated } = useDevices();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [flashing, setFlashing] = useState<Record<string, number>>({});
  const [idle, setIdle] = useState(false);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>();
  // Non-null assertion: SelectiveBloom's `lights` prop expects a ref whose
  // `.current` is always an Object3D (never null) — always true here by the
  // time it's read, since the ref is attached in the same commit.
  const spotLightRef = useRef<THREE.SpotLight>(null!);

  // Initial alert history load (for "anomaly flagged" recency on first render)
  useEffect(() => {
    fetch("/api/alerts")
      .then((r) => r.json())
      .then((data) => setAlerts(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  // Live push — flash the affected node immediately rather than waiting for
  // the next /api/devices poll (up to 2s away).
  useEffect(() => {
    const handler = (alert: Alert) => {
      setAlerts((prev) => [alert, ...prev].slice(0, 50));
      setFlashing((prev) => ({ ...prev, [alert.device_id]: Date.now() + FLASH_DURATION_MS }));
    };
    socket.on("alert", handler);
    return () => { socket.off("alert", handler); };
  }, []);

  // Sweep expired flashes so nodes stop pulsing after FLASH_DURATION_MS
  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setFlashing((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [id, expiry] of Object.entries(prev)) {
          if (expiry > now) next[id] = expiry;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 500);
    return () => clearInterval(t);
  }, []);

  // Idle-triggered auto-rotate: starts a few seconds after the last drag
  // ends, and is stopped the instant a new drag starts. The imperative
  // `controlsRef.current.autoRotate = false` on start matters — React's
  // `autoRotate={idle}` prop update lands one render behind the synchronous
  // pointerdown, which would otherwise let one frame of rotation fight the
  // very start of a drag.
  const armIdleTimer = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setIdle(true), IDLE_ROTATE_DELAY_MS);
  };
  const handleControlsStart = () => {
    if (controlsRef.current) controlsRef.current.autoRotate = false;
    setIdle(false);
    armIdleTimer();
  };
  const handleControlsEnd = () => armIdleTimer();

  useEffect(() => {
    armIdleTimer();
    return () => { if (idleTimer.current) clearTimeout(idleTimer.current); };
  }, []);

  const layout = computeLayout(devices.map((d) => d.id));
  const now = Date.now();
  const recentAlertDeviceIds = new Set(
    alerts
      .filter((a) => now - new Date(a.time).getTime() < RECENT_ALERT_WINDOW_MS)
      .map((a) => a.device_id)
  );

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden flex flex-col">
      <div className="relative" style={{ height: "65vh" }}>
        <Canvas shadows camera={{ position: [0, 14, 16], fov: 50 }}>
          <color attach="background" args={["#0f172a"]} />
          <fog attach="fog" args={["#0f172a", FOG_NEAR, FOG_FAR]} />
          <ambientLight intensity={0.32} />
          <spotLight
            ref={spotLightRef}
            position={[0, 18, 4]}
            angle={0.6}
            penumbra={0.4}
            intensity={1.2}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0005}
          />

          <Suspense fallback={<LoadingLabel />}>
            <Selection>
              <EffectComposer multisampling={4} autoClear={false}>
                <SelectiveBloom
                  lights={[spotLightRef]}
                  luminanceThreshold={0.15}
                  luminanceSmoothing={0.9}
                  intensity={2.2}
                  mipmapBlur
                />
              </EffectComposer>

              <GatewayNode position={GATEWAY_POSITION} />
              <Edges devices={devices} layout={layout} recentAlertDeviceIds={recentAlertDeviceIds} />

              {devices.map((d) => (
                <DeviceNode
                  key={d.id}
                  device={d}
                  position={layout[d.id] ?? [0, 0, 0]}
                  hasRecentAlert={recentAlertDeviceIds.has(d.id)}
                  flashing={!!flashing[d.id]}
                  onSelect={onSelectDevice}
                />
              ))}
            </Selection>

            {/* Shadow-catcher only — transparent everywhere shadows aren't cast, so it
                doesn't visually compete with the background or the grid below. */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
              <planeGeometry args={[60, 60]} />
              <shadowMaterial opacity={0.35} />
            </mesh>
          </Suspense>

          <gridHelper args={[26, 26, "#1e293b", "#1e293b"]} />
          <OrbitControls
            ref={controlsRef}
            enablePan
            minDistance={6}
            maxDistance={40}
            autoRotate={idle}
            autoRotateSpeed={0.5}
            onStart={handleControlsStart}
            onEnd={handleControlsEnd}
          />
        </Canvas>

        <HUD deviceCount={devices.length} alerts={alerts} lastUpdated={lastUpdated} />

        <div className="absolute bottom-3 left-3 z-10 flex flex-wrap gap-4 items-center bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg px-4 py-2 text-[10px] text-slate-500">
          {LEGEND_STATUSES.map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span
                className="inline-block w-2 h-2 rounded-full"
                style={{ backgroundColor: colorFor(s) }}
              />
              {labelFor(s)}
            </span>
          ))}
        </div>
      </div>

      <div className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-800 flex items-center">
        Drag to orbit · scroll to zoom · click a node for details · rotates automatically when idle
      </div>
    </div>
  );
}

// Suspense fallback for the device-node labels' first-time font fetch — plain
// DOM overlay via drei's Html, so it doesn't itself depend on the resource
// that's still loading.
function LoadingLabel() {
  return (
    <Html center>
      <p className="text-slate-500 text-xs whitespace-nowrap">Loading 3D scene…</p>
    </Html>
  );
}
