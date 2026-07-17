/**
 * Non-visual driver that computes which equipment instances the camera is
 * currently standing near, for the proximity-triggered floating readouts
 * this phase adds (see equipment/EquipmentInstance.tsx / interaction/
 * Readout.tsx). Mounted once inside FacilityTwin.tsx's <Suspense>, same
 * tier as CameraRig/SimulationDriver — imperative, getState()-driven,
 * renders nothing, never itself re-renders.
 *
 * Fixed-step accumulator, same shape as simulation/SimulationDriver.tsx
 * (TICK_INTERVAL, accumulatorRef, catch-up cap, drain-in-a-while-loop) —
 * but a separate, independent instance; nothing here imports from that
 * file. ~8Hz matches SimulationDriver's cadence class (fast enough that
 * walking up to a machine feels responsive, slow enough that a per-
 * instance distance sweep every rendered frame would be wasteful), but
 * there's no reason these two ticks need to be the literal same event, so
 * they aren't coupled.
 *
 * One deliberate divergence from SimulationDriver's literal shape: its
 * tick() is stateful — each drained step advances the simulation from the
 * *previous* step's output, so a catch-up burst must call it once per
 * elapsed interval to stay reproducible. Proximity is a stateless snapshot
 * check against the camera's position at the moment this callback runs;
 * within one JS callback that position doesn't change between drained
 * steps, so recomputing it once per catch-up step would just repeat
 * identical work for no benefit. The while-loop below still drains the
 * accumulator in fixed steps (preserving the "throttle to a fixed
 * cadence" semantics and the structural parity with SimulationDriver) —
 * it just runs the actual distance sweep once after draining, not once
 * per step.
 *
 * Scope: equipment only, not real devices. Real devices already have a
 * working hover-triggered tooltip (devices/RealDeviceMount.tsx, Phase 3)
 * and click-to-drawer — this phase fills the actual interaction gap
 * (equipment currently has zero), not a parallel proximity system for
 * something that already works.
 */
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useFacilityStore } from "../store/facilityStore";
import { EQUIPMENT_INSTANCES } from "../data/facilityLayout";

const TICK_INTERVAL = 1 / 8; // seconds — see file doc for the 8Hz rationale

// Stall cap, same rationale as SimulationDriver.tsx: if the tab was
// backgrounded and `delta` on resume is huge, don't synchronously replay
// hundreds of catch-up ticks in one frame.
const MAX_CATCHUP_TICKS = 8;

// "Walked up close" radius, in meters, measured as full 3D distance from
// the camera to an instance's origin (not just horizontal). Equipment
// footprints are ~1-3m across and neighboring instances sit roughly 3-4m+
// apart (see data/facilityLayout.ts's placement comments), so this needs
// to read as "standing next to this specific machine" without blanketing
// its neighbors. Walk mode's eye height is fixed at 1.7m (WALK_EYE_HEIGHT,
// camera/useWalkControls.ts) and every instance origin sits at floor level
// (y=0), so part of any straight-line distance is unavoidably vertical:
// sqrt(3.5^2 - 1.7^2) ≈ 3.06m of horizontal clearance remains once that's
// subtracted, which reads as "walked up close" given the 1-3m footprints
// above. 3.5 (rather than the wider end of the plan's suggested 3-4m
// band) is chosen specifically to keep that horizontal number under ~3m.
const NEARBY_DISTANCE = 3.5;
const NEARBY_DISTANCE_SQ = NEARBY_DISTANCE * NEARBY_DISTANCE;

/** Set content equality — size first (cheap short-circuit), then membership. */
function nearbySetsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

export default function ProximityManager(): null {
  const accumulatorRef = useRef(0);

  useFrame((state, delta) => {
    accumulatorRef.current = Math.min(accumulatorRef.current + delta, TICK_INTERVAL * MAX_CATCHUP_TICKS);
    if (accumulatorRef.current < TICK_INTERVAL) return;

    let ticked = false;
    while (accumulatorRef.current >= TICK_INTERVAL) {
      accumulatorRef.current -= TICK_INTERVAL;
      ticked = true;
    }
    if (!ticked) return;

    const camera = state.camera;
    const next = new Set<string>();
    for (const instance of EQUIPMENT_INSTANCES) {
      const [ix, iy, iz] = instance.position;
      const dx = camera.position.x - ix;
      const dy = camera.position.y - iy;
      const dz = camera.position.z - iz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq <= NEARBY_DISTANCE_SQ) next.add(instance.id);
    }

    // Don't write the store (and therefore re-render every subscribed
    // EquipmentInstance) unless the *contents* actually changed — same
    // "don't write if nothing changed" discipline facilityStore.ts's
    // _sweepExpiredFlashes already follows for alertFlash. This tick runs
    // continuously for as long as the tab is open, so a naive
    // always-call-setNearbyIds would mean a store write (and cascading
    // re-renders) on every ~8Hz tick even when nobody moved near anything.
    const prevNearbyIds = useFacilityStore.getState().nearbyIds;
    if (!nearbySetsEqual(prevNearbyIds, next)) {
      useFacilityStore.getState().setNearbyIds(next);
    }
  });

  return null;
}
