/**
 * DOM overlay (not inside the Canvas) with 4 buttons that flip
 * facilityStore's cameraMode — the only way to actually reach Walk/Fly/
 * Focus in the running app. Meant to be absolutely positioned by the
 * parent inside the same `relative` container that wraps the Canvas (see
 * FacilityTwin.tsx), so it's a plain block here rather than self-
 * positioning — this way it composes cleanly with the parent's own layout.
 */
import { useFacilityStore } from "../store/facilityStore";
import type { CameraMode } from "../store/facilityStore";

const MODES: Array<{ id: CameraMode; label: string }> = [
  { id: "orbit", label: "Orbit" },
  { id: "walk", label: "Walk" },
  { id: "fly", label: "Fly" },
  { id: "focus", label: "Focus" },
];

export default function CameraModeSwitcher() {
  const cameraMode = useFacilityStore((s) => s.cameraMode);
  const setCameraMode = useFacilityStore((s) => s.setCameraMode);
  const setFocusTarget = useFacilityStore((s) => s.setFocusTarget);

  const handleSelect = (mode: CameraMode) => {
    if (mode === "focus") {
      // Frame whatever's currently selected (if anything) the moment focus
      // mode is entered, so click-a-device-then-hit-Focus works.
      setFocusTarget(useFacilityStore.getState().selectedRealDeviceId);
    }
    setCameraMode(mode);
  };

  return (
    <div className="flex gap-1 bg-slate-900/80 backdrop-blur border border-slate-700 rounded-lg p-1">
      {MODES.map((m) => {
        const active = cameraMode === m.id;
        return (
          <button
            key={m.id}
            type="button"
            onClick={() => handleSelect(m.id)}
            className={
              "px-3 py-1.5 rounded-md text-[11px] font-mono uppercase tracking-wide transition-colors " +
              (active
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "text-slate-400 border border-transparent hover:text-slate-200 hover:bg-slate-800")
            }
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
