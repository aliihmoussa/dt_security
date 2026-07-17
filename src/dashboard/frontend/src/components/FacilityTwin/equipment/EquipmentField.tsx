import { EQUIPMENT_INSTANCES } from "../data/facilityLayout";
import EquipmentInstance from "./EquipmentInstance";

/**
 * Renders every simulated-equipment instance from the static layout data.
 * Zero props — mirrors RealDeviceMount.tsx reading its own data source (the
 * store) rather than taking it via props; this reads EQUIPMENT_INSTANCES
 * itself since equipment instances are hand-authored layout data, not
 * derived from a live device roster the way real-device placements are.
 */
export default function EquipmentField(): JSX.Element {
  return (
    <>
      {EQUIPMENT_INSTANCES.map((instance) => (
        <EquipmentInstance key={instance.id} instance={instance} />
      ))}
    </>
  );
}
