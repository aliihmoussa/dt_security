/**
 * Runs the equipment simulation's tick loop. Mounts once inside
 * FacilityTwin.tsx's <Canvas>, renders nothing (returns null) — same
 * "imperative driver, zero subscriptions, read the store via getState()
 * inside useFrame rather than a hook" discipline camera/CameraRig.tsx's
 * useFrame sections already follow in this codebase, so this component
 * itself never re-renders. This is the sole writer of the *computed*
 * `equipment` record (see facilityStore.ts's house-rule comment) via the
 * internal `_setEquipmentState` action; `paused`/`activeFaults` are
 * ordinary user-triggered state this component only reads.
 *
 * Fixed-step accumulator: `useFrame` fires once per rendered frame at a
 * variable delta (framerate-dependent), but the simulation must advance in
 * constant, reproducible steps regardless of framerate — otherwise a slow
 * frame would make a tank fill "faster" in wall-clock time than a fast
 * frame, and this phase's hand-traced verification numbers would stop
 * matching what actually renders. TICK_INTERVAL = 1/8s (8Hz) sits in the
 * plan's specified 5-10Hz band: fast enough that fault injection reads as
 * near-instant, slow enough that walking 4 (later ~15) instances per tick
 * is trivially cheap even on a slow frame.
 */
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useFacilityStore } from "../store/facilityStore";
import { EQUIPMENT_INSTANCES } from "../data/facilityLayout";
import { buildTickOrder } from "./dependencyGraph";
import { tick } from "./tick";

const TICK_INTERVAL = 1 / 8; // seconds — see file doc for the 8Hz rationale

// A stall cap on the accumulator: if the tab was backgrounded/minimized
// and `delta` on resume is huge, don't synchronously replay hundreds of
// catch-up ticks in one frame (classic fixed-step "spiral of death"). 8
// ticks (1 full second of simulated time) is plenty to resume smoothly
// without a freeze.
const MAX_CATCHUP_TICKS = 8;

// Computed once at module load (not per-tick, not per-frame) — the
// instances list is static layout data, so the topological order never
// changes at runtime. See dependencyGraph.ts.
const TICK_ORDER = buildTickOrder(EQUIPMENT_INSTANCES);

export default function SimulationDriver(): null {
  const accumulatorRef = useRef(0);
  const elapsedSimTimeRef = useRef(0);

  useFrame((_, delta) => {
    const { paused, activeFaults, equipment, _setEquipmentState } = useFacilityStore.getState();
    if (paused) return; // freeze at current values — don't advance, don't reset the accumulator

    accumulatorRef.current = Math.min(accumulatorRef.current + delta, TICK_INTERVAL * MAX_CATCHUP_TICKS);
    if (accumulatorRef.current < TICK_INTERVAL) return;

    // Drain the accumulator in fixed-size steps (rather than one
    // variable-size catch-up step) so every individual tick's `dt` passed
    // to tick() is identical — that's what makes the simulation's output a
    // reproducible function of elapsed simulated time, not of framerate.
    let next = equipment;
    while (accumulatorRef.current >= TICK_INTERVAL) {
      accumulatorRef.current -= TICK_INTERVAL;
      elapsedSimTimeRef.current += TICK_INTERVAL;
      next = tick(EQUIPMENT_INSTANCES, TICK_ORDER, next, activeFaults, TICK_INTERVAL, elapsedSimTimeRef.current);
    }
    _setEquipmentState(next);
  });

  return null;
}
