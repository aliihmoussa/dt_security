import { Suspense } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { useSyncRealDevicesToStore } from "./devices/useSyncRealDevicesToStore";
import DebugStorePanel from "./DebugStorePanel";

interface Props {
  onSelectDevice: (id: string) => void;
}

/**
 * Phase 0-2 scaffold: proves the tab/lazy-load/build plumbing works, then
 * the store/layout data model, before any real scene content exists.
 * Mounts/unmounts on tab switch (like Topology3D, not like the
 * always-mounted Overview tab) since a live WebGL context has real cost and
 * nothing here is un-refetchable — camera/selection/sim state live in the
 * store, which survives unmount.
 */
export default function FacilityTwin({ onSelectDevice }: Props) {
  void onSelectDevice; // wired up from Phase 3 onward
  useSyncRealDevicesToStore();

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden flex flex-col">
      <div className="relative" style={{ height: "65vh" }}>
        <Canvas dpr={[1, 1.5]} camera={{ position: [0, 4, 8], fov: 55 }}>
          <color attach="background" args={["#0f172a"]} />
          <ambientLight intensity={0.5} />
          <directionalLight position={[6, 8, 4]} intensity={0.8} />

          <Suspense fallback={<LoadingLabel />}>
            <gridHelper args={[40, 40, "#1e293b", "#1e293b"]} />
          </Suspense>

          <OrbitControls enablePan minDistance={3} maxDistance={40} />
        </Canvas>

        <DebugStorePanel />
      </div>

      <div className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-800 flex items-center">
        Digital Twin facility — under construction (Phase 2 scaffold: store + layout data wired, no room/equipment yet)
      </div>
    </div>
  );
}

function LoadingLabel() {
  return (
    <Html center>
      <p className="text-slate-500 text-xs whitespace-nowrap">Loading facility…</p>
    </Html>
  );
}
