/**
 * Static graph derivation over EQUIPMENT_INSTANCES' `feedsInto` edges.
 * Both exports here are meant to be called ONCE (at module load, not
 * per-tick) — the instance list is hand-authored layout data, so the
 * graph it describes never changes at runtime. tick.ts calls
 * buildUpstreamMap() per invocation too (cheap at this scale: a handful of
 * nodes/edges), but SimulationDriver.tsx computes buildTickOrder() exactly
 * once and reuses the same order every tick thereafter.
 */
import { EquipmentInstanceDef } from "../data/facilityLayout";

/**
 * Topological sort (Kahn's algorithm) over the feedsInto edges: returns
 * instance ids ordered so every instance appears after every instance that
 * feeds into it. Walking this order lets tick.ts guarantee each instance's
 * upstream state is already computed for the *current* tick before that
 * instance is processed — no one-frame lag on a cascading fault.
 *
 * Generic over an arbitrary instances/edges list even though the current
 * data is a single short chain (pump-1 -> conveyor-1, pump-1 -> tank-1) —
 * Phase 6 adds ~11 more equipment types and more edges, and this must keep
 * working unmodified.
 *
 * Throws if the graph contains a cycle: that's a data-authoring bug (an
 * instance transitively feeding itself), not a case to silently paper over
 * with an arbitrary order or an infinite loop.
 */
export function buildTickOrder(instances: EquipmentInstanceDef[]): string[] {
  const ids = instances.map((i) => i.id);
  const idSet = new Set(ids);
  const inDegree = new Map<string, number>(ids.map((id) => [id, 0]));
  const downstream = new Map<string, string[]>(ids.map((id) => [id, []]));

  for (const instance of instances) {
    for (const target of instance.feedsInto ?? []) {
      if (!idSet.has(target)) continue; // unknown-id case is reported by validateFeedsInto(), not here
      downstream.get(instance.id)!.push(target);
      inDegree.set(target, (inDegree.get(target) ?? 0) + 1);
    }
  }

  const queue = ids.filter((id) => inDegree.get(id) === 0);
  const order: string[] = [];

  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of downstream.get(id) ?? []) {
      const remaining = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  if (order.length !== instances.length) {
    const cyclic = ids.filter((id) => !order.includes(id));
    throw new Error(
      `EQUIPMENT_INSTANCES feedsInto graph has a cycle — cannot compute a tick order. ` +
        `Instances involved (directly or transitively): ${cyclic.join(", ")}`,
    );
  }

  return order;
}

/**
 * Inverse of feedsInto: instance id -> ids of the instances that feed it.
 * tick.ts uses this each tick to gather an instance's upstream runtime
 * state(s). An instance absent from any feedsInto list (e.g. pump-1, the
 * source) or that no other instance targets (e.g. tank-2, deliberately
 * standalone — see faultRules.ts) maps to an empty array, never undefined.
 */
export function buildUpstreamMap(instances: EquipmentInstanceDef[]): Map<string, string[]> {
  const idSet = new Set(instances.map((i) => i.id));
  const upstream = new Map<string, string[]>(instances.map((i) => [i.id, []]));
  for (const instance of instances) {
    for (const target of instance.feedsInto ?? []) {
      if (!idSet.has(target)) continue;
      upstream.get(target)!.push(instance.id);
    }
  }
  return upstream;
}
