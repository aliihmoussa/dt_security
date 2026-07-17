import { lazy, Suspense, useEffect, useState } from "react";
import DeviceGrid from "./components/DeviceGrid";
import SimulatorPanel from "./components/SimulatorPanel";
import AlertsTable from "./components/AlertsTable";
import TerminalLog from "./components/TerminalLog";
import ShapPanel from "./components/ShapPanel";
import HealthBar from "./components/HealthBar";
import DeviceDrawer from "./components/DeviceDrawer";
import ScriptsPanel from "./components/ScriptsPanel";
import GrafanaEmbed from "./components/GrafanaEmbed";
import socket from "./socket";
// Plain zustand module (no three.js/@react-three deps of its own — see
// FacilityTwin/store/facilityStore.ts), safe to import eagerly here even
// though FacilityTwin itself stays lazy-loaded below.
import { useFacilityStore } from "./components/FacilityTwin/store/facilityStore";

// Lazy-loaded so three.js/@react-three/fiber/@react-three/drei (~150-250KB
// gzipped) only load for users who actually open the 3D View tab.
const Topology3D = lazy(() => import("./components/Topology3D/Topology3D"));
const FacilityTwin = lazy(() => import("./components/FacilityTwin/FacilityTwin"));

type Tab = "overview" | "monitoring" | "topology" | "facility" | "scripts";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview",   label: "Overview" },
  { id: "monitoring", label: "Monitoring" },
  { id: "topology",   label: "3D View" },
  { id: "facility",   label: "Digital Twin" },
  { id: "scripts",    label: "Scripts" },
];

export default function App() {
  const [activeTab, setActiveTab]         = useState<Tab>("overview");
  const [detectorRunning, setDetectorRunning] = useState(false);
  const [connected, setConnected]         = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<{ device_id: string; time: string } | null>(null);

  useEffect(() => {
    fetch("/api/detect/status")
      .then((r) => r.json())
      .then((d) => setDetectorRunning(d.running))
      .catch(() => {});
  }, []);

  useEffect(() => {
    socket.on("connect",    () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    setConnected(socket.connected);
    return () => {
      socket.off("connect");
      socket.off("disconnect");
    };
  }, []);

  const startDetector = async () => {
    const res = await fetch("/api/detect/start", { method: "POST" });
    if (res.ok) setDetectorRunning(true);
  };

  const stopDetector = async () => {
    await fetch("/api/detect/stop", { method: "POST" });
    setDetectorRunning(false);
  };

  // DeviceDrawer.tsx is mounted once here, outside any tab's subtree, so it
  // can't reach facilityStore's mode/focus state through props alone —
  // reaching into the store directly (zustand, not React context) plus
  // switching this component's own activeTab is what "jump to this real
  // device in the 3D facility" actually requires.
  const handleViewInFacility = (deviceId: string) => {
    setActiveTab("facility");
    useFacilityStore.getState().setFocusTarget(deviceId);
    useFacilityStore.getState().setCameraMode("focus");
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-0">
        <div className="flex items-center gap-4 max-w-[1600px] mx-auto">
          {/* Title */}
          <div className="py-3 mr-2">
            <h1 className="text-lg font-bold text-white tracking-tight leading-tight">
              IIoT Digital Twin IDS
            </h1>
            <p className="text-xs text-slate-500">
              CIC IIoT 2025 DataSense · LSTM AE + XGBoost · Eclipse Ditto
            </p>
          </div>

          {/* Tab navigation */}
          <nav className="flex items-end gap-0 h-full self-stretch">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                  activeTab === tab.id
                    ? "border-orange-500 text-orange-400"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Right: health + socket status */}
          <div className="ml-auto flex items-center gap-6">
            <HealthBar />
            <div className="flex items-center gap-2 text-xs border-l border-slate-700 pl-6">
              <div className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-400" : "bg-red-500"}`} />
              <span className="text-slate-400">{connected ? "Live" : "Disconnected"}</span>
            </div>
          </div>
        </div>
      </header>

      <main className="p-4 max-w-[1600px] mx-auto">

        {/* ── Overview ─────────────────────────────────────────────────────── */}
        {/* Always mounted (hidden via CSS, not unmounted) so AlertsTable's,
            TerminalLog's, and ShapPanel's SocketIO listeners and local state
            survive switching to another tab and back. Det/sim logs have no
            REST backing — events received while unmounted are lost forever. */}
        <div className={`space-y-4 ${activeTab === "overview" ? "" : "hidden"}`}>
          <DeviceGrid onDeviceClick={setSelectedDevice} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <SimulatorPanel
              detectorRunning={detectorRunning}
              onDetectorStart={startDetector}
              onDetectorStop={stopDetector}
            />
            <div className="lg:col-span-2">
              <AlertsTable selectedAlert={selectedAlert} onSelectAlert={setSelectedAlert} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <TerminalLog title="Detector log" eventName="det_log" />
            <TerminalLog title="Simulator log" eventName="sim_log" />
            <ShapPanel pinned={selectedAlert} onUnpin={() => setSelectedAlert(null)} />
          </div>
        </div>

        {/* ── Monitoring ───────────────────────────────────────────────────── */}
        {activeTab === "monitoring" && <GrafanaEmbed />}

        {/* ── 3D View ──────────────────────────────────────────────────────── */}
        {activeTab === "topology" && (
          <Suspense fallback={<p className="text-slate-500 text-sm p-4">Loading 3D view…</p>}>
            <Topology3D onSelectDevice={setSelectedDevice} />
          </Suspense>
        )}

        {/* ── Digital Twin ─────────────────────────────────────────────────── */}
        {activeTab === "facility" && (
          <Suspense fallback={<p className="text-slate-500 text-sm p-4">Loading facility…</p>}>
            <FacilityTwin onSelectDevice={setSelectedDevice} />
          </Suspense>
        )}

        {/* ── Scripts ──────────────────────────────────────────────────────── */}
        {activeTab === "scripts" && (
          <div className="space-y-2 pt-2">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-100">Script Runner</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Run project scripts and stream their output here. No terminal required.
              </p>
            </div>
            <ScriptsPanel />
          </div>
        )}
      </main>

      {/* Device detail drawer (available on all tabs) */}
      <DeviceDrawer
        deviceId={selectedDevice}
        onClose={() => setSelectedDevice(null)}
        onViewInFacility={handleViewInFacility}
      />
    </div>
  );
}
