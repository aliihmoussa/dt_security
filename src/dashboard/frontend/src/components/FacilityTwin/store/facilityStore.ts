/**
 * Facility Twin store. One store, sliced internally — cross-slice reads
 * (e.g. "is the camera near faulted equipment") shouldn't need
 * store-composition ceremony.
 *
 * House rules:
 *  - Exactly one writer per slice, with one deliberate refinement for
 *    simulationSlice: realDevicesSlice is written only by
 *    devices/useSyncRealDevicesToStore.ts; simulationSlice's *computed*
 *    `equipment` record is written only by simulation/SimulationDriver.tsx
 *    (Phase 5), via the internal `_setEquipmentState` action — but
 *    `activeFaults`/`paused` are ordinary user-triggered toggles, set
 *    directly by the fault console UI (ui/FaultConsole.tsx) via
 *    `injectFault`/`clearFault`/`setPaused`. SimulationDriver then *reads*
 *    activeFaults/paused each tick to decide what to compute — it never
 *    writes them. This split (user intent vs. computed output) is what
 *    keeps "SimulationDriver is the sole writer of computed equipment
 *    state" true while still letting a button click toggle a fault. This
 *    is the actual mechanism that keeps real security data and
 *    illustrative simulation data structurally separate — not just a
 *    visual convention.
 *  - zustand v5 dropped the implicit shallow-equality fallback v4 had:
 *    any selector returning a new object/array (`s => ({a: s.a, b: s.b})`)
 *    re-renders on every store write unless wrapped in `useShallow` from
 *    "zustand/react/shallow". Select the narrowest single field you can.
 */
import { create } from "zustand";
import { Device, Alert } from "../../../types";

export type CameraMode = "orbit" | "walk" | "fly" | "focus";

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

interface CameraSlice {
  cameraMode: CameraMode;
  focusTargetId: string | null;
  lastPose: CameraPose | null;
  setCameraMode: (mode: CameraMode) => void;
  setFocusTarget: (id: string | null) => void;
  setLastPose: (pose: CameraPose) => void;
}

interface SelectionSlice {
  selectedRealDeviceId: string | null;
  selectedEquipmentId: string | null;
  selectRealDevice: (id: string | null) => void;
  selectEquipment: (id: string | null) => void;
}

interface RealDevicesSlice {
  devices: Record<string, Device>;
  /** deviceId -> flash-until timestamp (ms), mirrors Topology3D.tsx's flashing pattern */
  alertFlash: Record<string, number>;
  /**
   * Newest-first, capped to 50 — mirrors Topology3D.tsx's `alerts` state
   * exactly (same /api/alerts initial load + socket "alert" append pattern).
   * Consumers derive their own 30s "recently flagged" window from this via
   * deriveDisplayStatus(device, hasRecentAlert) — the store stays dumb/
   * data-only rather than becoming time-aware itself.
   */
  alerts: Alert[];
  _setRealDevices: (devices: Device[]) => void;
  _flashAlert: (deviceId: string, until: number) => void;
  _sweepExpiredFlashes: (now: number) => void;
  _setAlerts: (alerts: Alert[]) => void;
  _pushAlert: (alert: Alert) => void;
}

export interface EquipmentRuntimeState {
  value: number;
  faulted: boolean;
}

interface SimulationSlice {
  equipment: Record<string, EquipmentRuntimeState>;
  paused: boolean;
  activeFaults: Set<string>;
  /** Written only by simulation/SimulationDriver.tsx — see this file's house-rule comment above. */
  _setEquipmentState: (next: Record<string, EquipmentRuntimeState>) => void;
  injectFault: (id: string) => void;
  clearFault: (id: string) => void;
  setPaused: (paused: boolean) => void;
}

interface InteractionSlice {
  nearbyIds: Set<string>;
  hoveredId: string | null;
  setNearbyIds: (ids: Set<string>) => void;
  setHoveredId: (id: string | null) => void;
}

interface UiSlice {
  legendExpanded: boolean;
  toggleLegend: () => void;
}

export type FacilityStore =
  CameraSlice & SelectionSlice & RealDevicesSlice & SimulationSlice & InteractionSlice & UiSlice;

export const useFacilityStore = create<FacilityStore>()((set) => ({
  // ── camera ─────────────────────────────────────────────────────────────
  cameraMode: "orbit",
  focusTargetId: null,
  lastPose: null,
  setCameraMode: (mode) => set({ cameraMode: mode }),
  setFocusTarget: (id) => set({ focusTargetId: id }),
  setLastPose: (pose) => set({ lastPose: pose }),

  // ── selection ──────────────────────────────────────────────────────────
  selectedRealDeviceId: null,
  selectedEquipmentId: null,
  selectRealDevice: (id) => set({ selectedRealDeviceId: id, selectedEquipmentId: null }),
  selectEquipment: (id) => set({ selectedEquipmentId: id, selectedRealDeviceId: null }),

  // ── real devices — written only by useSyncRealDevicesToStore ─────────────
  devices: {},
  alertFlash: {},
  alerts: [],
  _setRealDevices: (deviceList) => set(() => {
    const devices: Record<string, Device> = {};
    for (const d of deviceList) devices[d.id] = d;
    return { devices };
  }),
  _flashAlert: (deviceId, until) => set((state) => ({
    alertFlash: { ...state.alertFlash, [deviceId]: until },
  })),
  _sweepExpiredFlashes: (now) => set((state) => {
    let changed = false;
    const next: Record<string, number> = {};
    for (const [id, until] of Object.entries(state.alertFlash)) {
      if (until > now) next[id] = until;
      else changed = true;
    }
    return changed ? { alertFlash: next } : state;
  }),
  _setAlerts: (alerts) => set({ alerts }),
  _pushAlert: (alert) => set((state) => ({ alerts: [alert, ...state.alerts].slice(0, 50) })),

  // ── simulation — equipment written only by SimulationDriver via
  // _setEquipmentState; activeFaults/paused are ordinary user-triggered
  // toggles set directly by the fault console UI (ui/FaultConsole.tsx) ────
  equipment: {},
  paused: false,
  activeFaults: new Set(),
  _setEquipmentState: (next) => set({ equipment: next }),
  injectFault: (id) => set((state) => {
    const next = new Set(state.activeFaults);
    next.add(id);
    return { activeFaults: next };
  }),
  clearFault: (id) => set((state) => {
    const next = new Set(state.activeFaults);
    next.delete(id);
    return { activeFaults: next };
  }),
  setPaused: (paused) => set({ paused }),

  // ── interaction ────────────────────────────────────────────────────────
  nearbyIds: new Set(),
  hoveredId: null,
  setNearbyIds: (ids) => set({ nearbyIds: ids }),
  setHoveredId: (id) => set({ hoveredId: id }),

  // ── ui ─────────────────────────────────────────────────────────────────
  legendExpanded: true,
  toggleLegend: () => set((state) => ({ legendExpanded: !state.legendExpanded })),
}));
