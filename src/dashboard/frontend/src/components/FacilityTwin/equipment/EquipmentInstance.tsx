import { ThreeEvent } from "@react-three/fiber";
import { EquipmentInstanceDef } from "../data/facilityLayout";
import { useFacilityStore, EquipmentRuntimeState } from "../store/facilityStore";
import { EQUIPMENT_REGISTRY } from "./registry";
import Readout from "../interaction/Readout";

// store.equipment stays {} until a later phase's SimulationDriver starts
// writing it (see facilityStore.ts's house-rule comment: "simulationSlice
// only by simulation/SimulationDriver.tsx"). This is the one place that
// substitutes a static placeholder so every concrete equipment component
// always receives a defined runtimeState, never undefined. value 0.5 (not
// 0) is deliberate: it makes tanks show a half-full liquid level, pumps/
// conveyors visibly running, right now — proving the pattern's motion
// works before any live simulation data exists. Swapping this for real
// values later requires zero changes to the concrete components; only this
// default stops applying, per-instance, once the driver populates that id.
const PLACEHOLDER_RUNTIME_STATE: EquipmentRuntimeState = { value: 0.5, faulted: false };

interface Props {
  instance: EquipmentInstanceDef;
}

/**
 * The only place that resolves an EquipmentInstanceDef to a rendered
 * component: looks up EQUIPMENT_REGISTRY by type, subscribes to this one
 * instance's runtime state (narrow single-field selector, per this store's
 * documented zustand-v5 house rule), and positions/rotates the result.
 * Phase 9 adds this file's interaction: click-to-select (mirrors
 * RealDeviceMount.tsx's onClick/stopPropagation idiom, wired to the
 * store's selectEquipment — which already enforces "only one thing
 * selected at a time" against selectedRealDeviceId, so no extra logic is
 * needed here) and a proximity-triggered Readout, shown when this
 * instance's id is a member of the store's nearbyIds Set (written by
 * interaction/ProximityManager.tsx).
 */
export default function EquipmentInstance({ instance }: Props): JSX.Element | null {
  const runtimeState = useFacilityStore((s) => s.equipment[instance.id]) ?? PLACEHOLDER_RUNTIME_STATE;
  const selectEquipment = useFacilityStore((s) => s.selectEquipment);
  // Narrow boolean selector (returns a primitive, not the Set itself) — per
  // this store's documented zustand-v5 house rule: selecting the whole
  // nearbyIds Set here would re-render every equipment instance on every
  // proximity tick, not just the one(s) whose own membership changed.
  const nearby = useFacilityStore((s) => s.nearbyIds.has(instance.id));
  const Component = EQUIPMENT_REGISTRY[instance.type];
  if (!Component) return null; // type not yet built — see registry.ts

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    selectEquipment(instance.id);
  };

  return (
    <group position={instance.position} rotation={[0, instance.rotationY ?? 0, 0]} onClick={handleClick}>
      <Component instance={instance} runtimeState={runtimeState} />
      {nearby && <Readout instance={instance} runtimeState={runtimeState} />}
    </group>
  );
}
