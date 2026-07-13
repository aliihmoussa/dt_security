import { Suspense, useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { useDevices } from "../../hooks/useDevices";
import { Alert } from "../../types";
import socket from "../../socket";
import { computeLayout } from "./layout";
import DeviceNode from "./DeviceNode";
import { colorFor, labelFor, DisplayStatus } from "./statusColor";

const RECENT_ALERT_WINDOW_MS = 30_000;
const FLASH_DURATION_MS = 2_000;
const LEGEND_STATUSES: DisplayStatus[] = ["active", "flagged", "throttled", "isolated"];

interface Props {
  onSelectDevice: (id: string) => void;
}

export default function Topology3D({ onSelectDevice }: Props) {
  const { devices } = useDevices();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [flashing, setFlashing] = useState<Record<string, number>>({});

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

  const layout = computeLayout(devices.map((d) => d.id));
  const now = Date.now();
  const recentAlertDeviceIds = new Set(
    alerts
      .filter((a) => now - new Date(a.time).getTime() < RECENT_ALERT_WINDOW_MS)
      .map((a) => a.device_id)
  );

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden flex flex-col">
      <div style={{ height: "65vh" }}>
        <Canvas camera={{ position: [0, 14, 16], fov: 50 }}>
          <color attach="background" args={["#0f172a"]} />
          <ambientLight intensity={0.6} />
          <directionalLight position={[10, 12, 8]} intensity={0.8} />
          <Suspense fallback={<LoadingLabel />}>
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
          </Suspense>
          <gridHelper args={[26, 26, "#1e293b", "#1e293b"]} />
          <OrbitControls enablePan minDistance={6} maxDistance={40} />
        </Canvas>
      </div>

      <div className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-800 flex flex-wrap gap-4 items-center">
        {LEGEND_STATUSES.map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span
              className="inline-block w-2 h-2 rounded-full"
              style={{ backgroundColor: colorFor(s) }}
            />
            {labelFor(s)}
          </span>
        ))}
        <span className="ml-auto">Drag to orbit · scroll to zoom · click a node for details</span>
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
