/**
 * Pure simulation step: current equipment state -> next equipment state,
 * advanced by one fixed timestep. No React/Three/zustand import here at
 * all — this file never reads or writes facilityStore directly, mirroring
 * camera/collision.ts's existing "pure logic, no React/store dependency"
 * precedent in this codebase. SimulationDriver.tsx is the only caller and
 * the only place that touches the store or `useFrame`; that split is what
 * keeps this file trivially unit-testable (same inputs always produce the
 * same outputs, no hidden module-level mutable state).
 */
import { EquipmentInstanceDef } from "../data/facilityLayout";
import { EquipmentRuntimeState } from "../store/facilityStore";
import { buildUpstreamMap } from "./dependencyGraph";
import { computeNextState } from "./faultRules";

/**
 * `instances` and `tickOrder` are taken as explicit parameters (rather
 * than this file importing EQUIPMENT_INSTANCES / computing the order
 * itself) so the function is a plain function of its inputs — callable
 * from a test with a synthetic instance list, no store or Canvas required.
 * SimulationDriver.tsx computes `tickOrder` once via
 * dependencyGraph.ts's buildTickOrder() and reuses it every call.
 *
 * `elapsedSimTime` (total simulated seconds since the driver started,
 * frozen while paused) is a deliberate addition beyond the plan's minimal
 * (instances, tickOrder, currentState, activeFaults, dt) signature — see
 * faultRules.ts's standalone-tank comment for why: it's what lets a
 * standalone tank (tank-2) run a genuine time-based oscillation as a pure
 * function of an explicit input, instead of needing hidden accumulated
 * state that would break this function's purity/testability.
 */
export function tick(
  instances: EquipmentInstanceDef[],
  tickOrder: string[],
  currentEquipment: Record<string, EquipmentRuntimeState>,
  activeFaults: Set<string>,
  dt: number,
  elapsedSimTime: number,
): Record<string, EquipmentRuntimeState> {
  const byId = new Map(instances.map((i) => [i.id, i]));
  const upstreamMap = buildUpstreamMap(instances);
  const next: Record<string, EquipmentRuntimeState> = {};

  for (const id of tickOrder) {
    const instance = byId.get(id);
    if (!instance) continue; // tickOrder is always derived from `instances`; defensive only

    // Upstream lookups prefer `next` (already computed earlier THIS tick,
    // guaranteed by topological order) and fall back to `currentEquipment`
    // only for an upstream instance not yet present in either map (e.g.
    // the very first tick, before any instance has ever been computed).
    // This is what gives cascading faults zero one-frame lag.
    const upstreamIds = upstreamMap.get(id) ?? [];
    const upstream = upstreamIds
      .map((upId) => next[upId] ?? currentEquipment[upId])
      .filter((state): state is EquipmentRuntimeState => state !== undefined);

    const faulted = activeFaults.has(id);
    next[id] = computeNextState(instance, currentEquipment[id], upstream, faulted, dt, elapsedSimTime);
  }

  return next;
}
