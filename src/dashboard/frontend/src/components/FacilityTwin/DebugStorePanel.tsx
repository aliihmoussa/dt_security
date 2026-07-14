import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useFacilityStore } from "./store/facilityStore";
import { computeRealDevicePlacements, EQUIPMENT_INSTANCES, validateFeedsInto, ZONES } from "./data/facilityLayout";

/**
 * Phase 2 verification only — dumps store + layout-derived state so the
 * store/bridge-hook/placement wiring can be checked against live data
 * before any real geometry exists. Remove once Phase 3 lands real UI.
 */
export default function DebugStorePanel() {
  const { devices, alertFlash } = useFacilityStore(
    useShallow((s) => ({ devices: s.devices, alertFlash: s.alertFlash }))
  );

  const deviceList = useMemo(() => Object.values(devices), [devices]);
  const placements = useMemo(() => computeRealDevicePlacements(deviceList), [deviceList]);
  const feedsIntoErrors = useMemo(() => validateFeedsInto(EQUIPMENT_INSTANCES), []);
  const sample = placements[0];

  const countByZone = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of placements) counts[p.zoneId] = (counts[p.zoneId] ?? 0) + 1;
    return counts;
  }, [placements]);

  return (
    <div className="absolute top-3 left-3 z-10 bg-slate-900/90 backdrop-blur border border-slate-700 rounded-lg px-4 py-3 text-[11px] font-mono text-slate-300 space-y-1 max-w-xs">
      <p className="text-slate-500 uppercase tracking-wide text-[9px]">Phase 2 debug — store wiring</p>
      <p>devices in store: <span className="text-emerald-400">{deviceList.length}</span></p>
      <p>active alert flashes: <span className="text-amber-400">{Object.keys(alertFlash).length}</span></p>
      <p>placements computed: <span className="text-emerald-400">{placements.length}</span></p>
      <p>zones defined: <span className="text-emerald-400">{ZONES.length}</span></p>
      <p>equipment instances: <span className="text-slate-400">{EQUIPMENT_INSTANCES.length}</span></p>
      <p>feedsInto errors: <span className={feedsIntoErrors.length ? "text-red-400" : "text-emerald-400"}>{feedsIntoErrors.length}</span></p>
      {Object.entries(countByZone).map(([zoneId, count]) => (
        <p key={zoneId} className="text-slate-500">{zoneId}: {count}</p>
      ))}
      {sample && (
        <p className="pt-1 border-t border-slate-800 text-slate-500">
          sample: {sample.deviceId} → {sample.deviceName ?? "unidentified"} @ [{sample.position.map((n) => n.toFixed(1)).join(", ")}]
        </p>
      )}
    </div>
  );
}
