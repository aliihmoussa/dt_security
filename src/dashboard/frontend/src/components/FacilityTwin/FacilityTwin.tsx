import { Suspense, useEffect, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { EffectComposer, Selection, SelectiveBloom } from "@react-three/postprocessing";
import * as THREE from "three";
import { useSyncRealDevicesToStore } from "./devices/useSyncRealDevicesToStore";
import Room from "./scene/Room";
import RealDeviceMount from "./devices/RealDeviceMount";
import EquipmentField from "./equipment/EquipmentField";
import NetworkTopologyLayer from "./network/NetworkTopologyLayer";
import CameraRig from "./camera/CameraRig";
import SimulationDriver from "./simulation/SimulationDriver";
import ProximityManager from "./interaction/ProximityManager";
import CameraModeSwitcher from "./ui/CameraModeSwitcher";
import FaultConsole from "./ui/FaultConsole";
import EquipmentInspector from "./ui/EquipmentInspector";
import Legend from "./ui/Legend";
import { useFacilityStore } from "./store/facilityStore";

interface Props {
  onSelectDevice: (id: string | null) => void;
}

/**
 * Phase 3-4: a walkable room with all 40 real devices mounted at their
 * computed placements, four camera modes (Orbit/Walk/Fly/Focus) to explore
 * it, and a first proof-of-pattern set of simulated equipment (tanks/
 * conveyor/pump — illustrative only, structurally separate from real
 * device data; see EquipmentInstance.tsx). Mounts/unmounts on tab switch
 * (like Topology3D, not the always-mounted Overview tab) since a live
 * WebGL context + WASD/pointer-lock listeners have real cost and nothing
 * here is un-refetchable — camera/selection state lives in the store,
 * which survives unmount.
 */
export default function FacilityTwin({ onSelectDevice }: Props) {
  useSyncRealDevicesToStore();
  const spotLightRef = useRef<THREE.SpotLight>(null!);
  const selectRealDevice = useFacilityStore((s) => s.selectRealDevice);
  const selectedEquipmentId = useFacilityStore((s) => s.selectedEquipmentId);

  // RealDeviceMount's click only needs to open the real drawer (App.tsx's
  // onSelectDevice) — but Focus mode's target comes from the store's
  // selectedRealDeviceId, which nothing else writes. Both happen here so a
  // device click both opens its detail panel and becomes focusable.
  const handleSelectDevice = (id: string) => {
    selectRealDevice(id);
    onSelectDevice(id);
  };

  // Selecting equipment (equipment/EquipmentInstance.tsx, via the store's
  // selectEquipment) already clears the store's OWN selectedRealDeviceId as
  // part of that same action — but App.tsx's selectedDevice is a *separate*
  // state container that drives components/DeviceDrawer.tsx (mounted once
  // at the App level, not inside this component), and nothing clears that
  // one. Without this, clicking equipment while the real-device drawer is
  // already open would leave both panels "logically open" at once — they
  // share the exact same fixed right-side slide-in position (see
  // EquipmentInspector.tsx's header comment on why it deliberately mirrors
  // DeviceDrawer.tsx's positioning), so they'd render stacked on top of
  // each other. Clearing the App-level selection here keeps "exactly one
  // detail panel open at a time" true across both state containers, not
  // just within the facility store's own selectionSlice.
  useEffect(() => {
    if (selectedEquipmentId) onSelectDevice(null);
  }, [selectedEquipmentId, onSelectDevice]);

  return (
    <div className="bg-slate-900 rounded-xl border border-slate-700 overflow-hidden flex flex-col">
      <div className="relative" style={{ height: "65vh" }}>
        <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0, 20, 24], fov: 55 }}>
          <color attach="background" args={["#0f172a"]} />
          <fog attach="fog" args={["#0f172a", 35, 75]} />
          <ambientLight intensity={0.35} />
          <spotLight
            ref={spotLightRef}
            position={[0, 16, 0]}
            angle={0.9}
            penumbra={0.5}
            intensity={1.4}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0005}
          />
          <directionalLight position={[-10, 12, -6]} intensity={0.3} />

          <Suspense fallback={<LoadingLabel />}>
            <Selection>
              <EffectComposer multisampling={4} autoClear={false}>
                <SelectiveBloom
                  lights={[spotLightRef]}
                  luminanceThreshold={0.15}
                  luminanceSmoothing={0.9}
                  intensity={2.0}
                  mipmapBlur
                />
              </EffectComposer>

              <Room />
              <RealDeviceMount onSelectDevice={handleSelectDevice} />
              <NetworkTopologyLayer />
              <EquipmentField />
            </Selection>

            <CameraRig />
            <SimulationDriver />
            <ProximityManager />
          </Suspense>
        </Canvas>

        {/* CameraModeSwitcher.tsx expects its parent to position it (see
            that file's header comment) — without this wrapper it rendered
            as a normal-flow block just below the canvas's bottom edge
            instead of floating over it, where FaultConsole's tall
            equipment list (top-left, but long enough to reach this far
            down) covered it. Bottom-left mirrors the bottom-right hint
            box below and stays clear of both FaultConsole and
            EquipmentInspector's fixed right-side panel. */}
        <div className="absolute bottom-3 left-3 z-10">
          <CameraModeSwitcher />
        </div>

        <div className="absolute top-3 left-3 z-10">
          <FaultConsole />
        </div>

        <div className="absolute top-3 right-3 z-10">
          <Legend />
        </div>

        <div className="absolute bottom-3 right-3 z-10 bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg px-3 py-2 text-[10px] text-slate-500 max-w-xs">
          Walk: WASD + click to look (Esc to release) · Fly: free 6DOF · Focus: select a device, then hit Focus
        </div>

        {/* Fixed/viewport-positioned (not `absolute`-in-this-container),
            deliberately matching DeviceDrawer.tsx's exact right-side
            slide-in positioning rather than a small corner box — a corner
            box would undercut the whole point of EquipmentInspector.tsx
            visually mirroring DeviceDrawer.tsx (see that file's header
            comment), and a full-height panel has room for the field list
            without feeling cramped inside the canvas's 65vh container. */}
        <EquipmentInspector />
      </div>

      <div className="px-4 py-2 text-[10px] text-slate-500 border-t border-slate-800 flex items-center">
        Digital Twin facility — 40 real devices mounted in their real zones, click any device for details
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
