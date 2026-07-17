/**
 * Equipment detail panel — visually matches components/DeviceDrawer.tsx's
 * structure (backdrop, right-side slide-in via translate-x-full /
 * translate-x-0, w-80 panel, header with close button, Row-style body) so
 * the two "click something, see a detail panel" surfaces in this app read
 * as one consistent system.
 *
 * Deliberately NOT built by extracting a shared shell out of
 * DeviceDrawer.tsx. DeviceDrawer.tsx is working, tested, production code
 * that has served real device data since early in this project; touching
 * it to carve out a shared component risks regressing something that
 * already works, for zero necessary gain — this file is small enough that
 * copying its Tailwind classes/structure costs nothing, while an
 * extraction would mean touching shipped, already-verified code. This is
 * an independent sibling file: it does not import from, or share code
 * with, DeviceDrawer.tsx.
 *
 * Reads selectedEquipmentId from facilityStore — not App-level React state
 * like DeviceDrawer's `selectedDevice` prop. See FacilityTwin.tsx's header
 * comment for why: selectedEquipmentId only exists/matters while the
 * Digital Twin tab is mounted, so (unlike DeviceDrawer, mounted once at
 * App.tsx) this component is mounted inside FacilityTwin.tsx itself.
 *
 * Shows only fields actually backed by real state: id, type, value,
 * faulted. There's no real "history"/"alarm limits"/"calibration date"
 * data for simulated equipment, and this project's whole discipline is
 * about not inventing fake specificity — padding the panel with invented
 * fields to look more complete would violate that discipline, so this
 * stays deliberately small.
 */
import { useRef } from "react";
import { EQUIPMENT_INSTANCES } from "../data/facilityLayout";
import { useFacilityStore } from "../store/facilityStore";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between py-1.5 border-b border-slate-800 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-200 font-mono text-right ml-4 break-all">{value ?? "—"}</span>
    </div>
  );
}

export default function EquipmentInspector() {
  const selectedEquipmentId = useFacilityStore((s) => s.selectedEquipmentId);
  const selectEquipment = useFacilityStore((s) => s.selectEquipment);
  const runtimeState = useFacilityStore((s) =>
    s.selectedEquipmentId ? s.equipment[s.selectedEquipmentId] : undefined
  );

  // Same "hold the last id across the close animation" trick as
  // DeviceDrawer.tsx: selectedEquipmentId goes null synchronously on
  // close, well before the CSS transition finishes sliding the panel out.
  // Computed during render (not an effect) so it's already correct on the
  // very first open, not one frame late.
  const prevIdRef = useRef<string | null>(null);
  if (selectedEquipmentId) prevIdRef.current = selectedEquipmentId;
  const displayId = selectedEquipmentId ?? prevIdRef.current;
  const isOpen = !!selectedEquipmentId;

  const instance = displayId ? EQUIPMENT_INSTANCES.find((i) => i.id === displayId) : undefined;
  const onClose = () => selectEquipment(null);

  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/50 z-40 transition-opacity duration-300 ${
          isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        onClick={onClose}
      />

      {/* Panel */}
      <div
        className={`fixed right-0 top-0 h-full w-80 bg-slate-900 border-l border-slate-700 z-50 flex flex-col shadow-2xl transition-transform duration-300 ease-out ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-700">
          <div>
            <h2 className="font-semibold text-slate-100 text-sm">{displayId}</h2>
            <p className="text-[10px] text-slate-500 font-mono mt-0.5">
              equipment:{displayId}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-500 hover:text-slate-200 text-xl leading-none"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Same badge styling as ui/FaultConsole.tsx's own "SIMULATED"
              badge — the two illustrative-equipment UI surfaces intentionally
              share this exact visual so neither is ever mistaken for real
              device/telemetry data. */}
          <div className="mb-3 px-1.5 py-1 rounded bg-red-500/10 border border-red-500/30 text-red-300 text-[9px] font-mono uppercase tracking-wide text-center">
            Simulated — illustrative only, not real telemetry
          </div>

          {instance && (
            <>
              <Row label="ID" value={instance.id} />
              <Row label="Type" value={instance.type.replace(/_/g, " ")} />
              <Row
                label="Value"
                value={runtimeState ? `${Math.round(runtimeState.value * 100)}%` : undefined}
              />
              <Row
                label="Status"
                value={
                  runtimeState ? (
                    <span className={runtimeState.faulted ? "text-red-400 font-bold" : "text-emerald-400 font-bold"}>
                      {runtimeState.faulted ? "FAULTED" : "NOMINAL"}
                    </span>
                  ) : undefined
                }
              />
            </>
          )}
        </div>
      </div>
    </>
  );
}
