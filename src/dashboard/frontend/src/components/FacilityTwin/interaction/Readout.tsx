/**
 * Small floating readout for equipment the camera has walked up close to.
 * interaction/ProximityManager.tsx writes the store's nearbyIds Set;
 * equipment/EquipmentInstance.tsx renders this component when its own
 * instance id is a member. Mirrors devices/RealDeviceMount.tsx's
 * hover-tooltip Html props exactly (`center occlude={false}
 * style={{pointerEvents:"none"}}`) — same floating-label idiom, just keyed
 * on proximity instead of pointer hover.
 *
 * Rendered as a child of EquipmentInstance.tsx's own positioned <group>
 * (which sits at instance.position), so this component's own position is
 * instance-local, not world space.
 */
import { Billboard, Html } from "@react-three/drei";
import { EquipmentInstanceDef } from "../data/facilityLayout";
import { EquipmentRuntimeState } from "../store/facilityStore";

// Generic clearance above the instance's own origin (every
// EQUIPMENT_INSTANCES entry sits at floor level, y=0). The 15 equipment
// types range from low/wide silhouettes (valve, pipe) to tall ones (silo,
// boiler — see each type's own SHELL_HEIGHT/etc. constants in
// equipment/types/*.tsx), so no single offset clears every type's
// geometry precisely. That precision isn't needed here, though: unlike
// those types' own indicator spheres (3D meshes that must avoid clipping
// solid geometry), this is a DOM overlay that only needs to float
// approximately above the object. +1.5m reads reasonably across most of
// the 15 types without per-type tuning.
const READOUT_Y_OFFSET = 1.5;

interface Props {
  instance: EquipmentInstanceDef;
  runtimeState: EquipmentRuntimeState;
}

export default function Readout({ instance, runtimeState }: Props): JSX.Element {
  const { value, faulted } = runtimeState;
  const pct = `${Math.round(value * 100)}%`;

  return (
    <Billboard position={[0, READOUT_Y_OFFSET, 0]}>
      <Html center occlude={false} style={{ pointerEvents: "none" }}>
        <div className="px-2.5 py-1.5 rounded bg-slate-900/95 border border-slate-700 text-[11px] whitespace-nowrap shadow-lg">
          <div className="font-mono text-slate-100">{instance.id}</div>
          <div className="text-slate-400 tabular-nums">{pct}</div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span
              className="inline-block w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: faulted ? "#f87171" : "#34d399" }}
            />
            <span className={faulted ? "text-red-300" : "text-slate-400"}>
              {faulted ? "Faulted" : "Nominal"}
            </span>
          </div>
        </div>
      </Html>
    </Billboard>
  );
}
