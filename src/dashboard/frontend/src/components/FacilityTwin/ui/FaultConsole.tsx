/**
 * DOM overlay panel (not inside the Canvas) — one row per
 * EQUIPMENT_INSTANCES entry (19 as of Phase 7's full equipment library)
 * showing its live value/faulted state and a toggle to inject/clear a
 * fault, plus a pause/resume for the whole tick loop
 * (simulation/SimulationDriver.tsx). Absolutely positioned by the parent
 * (see FacilityTwin.tsx), same convention as CameraModeSwitcher.tsx, whose
 * dark-panel visual language this matches.
 *
 * The row list scrolls internally (max-h + overflow-y-auto) rather than
 * growing the panel's own height — at 19 rows an unbounded panel reaches
 * ~950px tall, well past the 65vh canvas and the outer container's own
 * overflow-hidden clip, which silently hid the bottom several rows AND
 * visually collided with CameraModeSwitcher's bottom-left position (a real
 * bug found and fixed alongside this one).
 *
 * This panel is illustrative fault-injection UI for simulated equipment
 * only — it has ZERO connection to the real network-intrusion-detection
 * pipeline. SimulatorPanel.tsx (a completely different, pre-existing
 * component) replays real CIC-IIoT attack traffic for that pipeline; this
 * file must never be confused with it, which is exactly what the
 * "SIMULATED" badge below exists to prevent — see EquipmentInstance.tsx /
 * equipment/types/*.tsx for the same cyan/red-vs-real-device-palette
 * precedent in this codebase.
 *
 * Per-row narrow selectors (`s => s.equipment[id]`), not one broad
 * selector for the whole map, so one instance's value ticking doesn't
 * re-render every other row — the zustand-v5 house rule facilityStore.ts
 * documents.
 */
import { EQUIPMENT_INSTANCES } from "../data/facilityLayout";
import { useFacilityStore } from "../store/facilityStore";

export default function FaultConsole() {
  const paused = useFacilityStore((s) => s.paused);
  const setPaused = useFacilityStore((s) => s.setPaused);

  return (
    <div className="bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg p-2 w-60 text-[11px]">
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-mono uppercase tracking-wide text-slate-400">Fault Console</span>
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          className={
            "px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wide border transition-colors " +
            (paused
              ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
              : "text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800")
          }
        >
          {paused ? "Resume" : "Pause"}
        </button>
      </div>

      <div className="mb-2 px-1.5 py-1 rounded bg-red-500/10 border border-red-500/30 text-red-300 text-[9px] font-mono uppercase tracking-wide text-center">
        Simulated — illustrative only, not real telemetry
      </div>

      <div className="flex flex-col gap-1 max-h-[45vh] overflow-y-auto pr-0.5">
        {EQUIPMENT_INSTANCES.map((instance) => (
          <FaultRow key={instance.id} id={instance.id} />
        ))}
      </div>
    </div>
  );
}

function FaultRow({ id }: { id: string }) {
  const runtimeState = useFacilityStore((s) => s.equipment[id]);
  const injectFault = useFacilityStore((s) => s.injectFault);
  const clearFault = useFacilityStore((s) => s.clearFault);
  const faulted = runtimeState?.faulted ?? false;
  const value = runtimeState?.value;

  return (
    <div className="flex items-center justify-between gap-2 px-1.5 py-1 rounded bg-slate-800/60">
      <div className="min-w-0">
        <div className="font-mono text-slate-300 truncate">{id}</div>
        <div className="text-slate-500 tabular-nums">{value !== undefined ? value.toFixed(2) : "—"}</div>
      </div>
      <button
        type="button"
        onClick={() => (faulted ? clearFault(id) : injectFault(id))}
        className={
          "px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wide border shrink-0 transition-colors " +
          (faulted
            ? "bg-red-500/20 text-red-300 border-red-500/40"
            : "text-slate-400 border-transparent hover:text-slate-200 hover:bg-slate-800")
        }
      >
        {faulted ? "Faulted" : "Fault"}
      </button>
    </div>
  );
}
