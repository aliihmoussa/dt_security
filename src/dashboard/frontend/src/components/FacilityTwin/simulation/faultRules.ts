/**
 * Per-equipment-type simulation rules — a small explicit table, not a
 * generic constraint solver, per this codebase's established "right-sized
 * for a research demo" philosophy (see RealDeviceMount.tsx / EquipmentInstance
 * .tsx for the same reasoning applied elsewhere). Only the 3 types that
 * currently have a component (tank/conveyor/pump — see equipment/registry.ts)
 * get real rules; the other ~11 EquipmentType union members are later-phase
 * work and fall through to computeNextState()'s defensive default below.
 *
 * `value` semantics match the existing equipment components exactly
 * (Tank.tsx/Conveyor.tsx/Pump.tsx already document this for their
 * placeholder 0.5): 0 = stopped/empty, 1 = full speed/full capacity.
 */
import { EquipmentInstanceDef } from "../data/facilityLayout";
import { EquipmentRuntimeState } from "../store/facilityStore";

// Tank fill/drain rates, in fraction-of-capacity per second.
// TANK_FILL_RATE: at full (value=1) upstream flow, a tank goes from empty
// to full in 1/0.05 = 20s — fast enough to watch fill during a demo
// session, slow enough to look like a real vessel rather than an instant
// toggle.
const TANK_FILL_RATE = 0.05;
// TANK_DRAIN_RATE is deliberately slower than fill (20s full-fill vs ~33s
// full-drain) — draining reads as "the system is coasting to a stop", not
// "something violently reversed", which is the more legible failure mode
// for a fault-injection demo.
const TANK_DRAIN_RATE = 0.03;

// Standalone-tank (no upstream feeder, e.g. tank-2) idle oscillation: a
// gentle sine fill/drain cycle in [CENTER - AMPLITUDE, CENTER + AMPLITUDE],
// driven purely by elapsedSimTime (not accumulated module state) so this
// stays a pure function of its inputs. This exists specifically so a
// standalone tank visibly demonstrates "this is live simulation output,
// just not driven by the pump" — freezing it at a constant would look
// identical to the old static 0.5 placeholder and prove nothing changed.
const TANK_OSC_PERIOD_SEC = 20;
const TANK_OSC_AMPLITUDE = 0.3;
const TANK_OSC_CENTER = 0.5;

/**
 * Combines however many upstream instances feed a given instance into one
 * flow value in [0, 1]. Sum-and-clamp (not average): multiple feeders
 * should represent combined flow capacity arriving at the downstream
 * instance, not a dilution of it — e.g. two pumps feeding one conveyor at
 * full tilt should saturate that conveyor at value=1, not average down to
 * the same 1.0 a single pump alone would produce anyway. With the current
 * data's single-feeder case (pump-1 -> conveyor-1) this reduces to exactly
 * the upstream's own value, so it's a superset of the "one feeder" case,
 * not a special-cased assumption about there being exactly one.
 */
function aggregateUpstreamFlow(upstream: EquipmentRuntimeState[]): number {
  const sum = upstream.reduce((acc, u) => acc + (u ? u.value : 0), 0);
  return Math.min(1, Math.max(0, sum));
}

function computePump(faulted: boolean): EquipmentRuntimeState {
  // Source — no upstream feeds a pump in the current data. Binary on/off:
  // a pump is either running at full flow or fully stopped, no partial
  // states modeled.
  return { value: faulted ? 0 : 1, faulted };
}

function computeConveyor(upstream: EquipmentRuntimeState[], faulted: boolean): EquipmentRuntimeState {
  if (faulted) return { value: 0, faulted };
  return { value: aggregateUpstreamFlow(upstream), faulted };
}

function computeTank(
  prev: EquipmentRuntimeState | undefined,
  upstream: EquipmentRuntimeState[],
  faulted: boolean,
  dt: number,
  elapsedSimTime: number,
): EquipmentRuntimeState {
  const prevValue = prev?.value ?? 0;

  if (upstream.length === 0) {
    // Standalone tank (tank-2 in the current data): nothing feeds it, so
    // there is no "upstream flow" to integrate against. A direct fault
    // still overrides the idle cycle and drains it — otherwise injecting a
    // fault on a standalone tank would have no visible effect at all,
    // which would make the fault console's toggle look broken for that row.
    if (faulted) {
      return { value: Math.max(0, prevValue - TANK_DRAIN_RATE * dt), faulted };
    }
    const phase = (2 * Math.PI * elapsedSimTime) / TANK_OSC_PERIOD_SEC;
    return { value: TANK_OSC_CENTER + TANK_OSC_AMPLITUDE * Math.sin(phase), faulted };
  }

  const upstreamFlow = aggregateUpstreamFlow(upstream);

  // Faulted OR starved of inflow -> drain. Faulted drains even if upstream
  // is still flowing (models damage to the vessel itself — a leak/rupture
  // — not just a feed interruption). Zero upstream flow with no fault also
  // drains rather than holding at a frozen value: holding is arguably more
  // "physically correct" for a pump that simply stopped, but it would be
  // visually indistinguishable from a paused simulation to anyone watching
  // — draining is the deliberate, documented choice here specifically for
  // demo legibility (confirms the driver is still ticking even when
  // nothing is filling).
  if (faulted || upstreamFlow <= 0) {
    return { value: Math.max(0, prevValue - TANK_DRAIN_RATE * dt), faulted };
  }

  const value = Math.min(1, prevValue + TANK_FILL_RATE * upstreamFlow * dt);
  return { value, faulted };
}

/**
 * Dispatches to the per-type rule above based on `instance.type`. Called
 * once per instance per tick, in topological order, by tick.ts.
 *
 * `elapsedSimTime` (total simulated seconds since SimulationDriver started,
 * frozen while paused) is only consumed by the standalone-tank oscillation
 * case above, but is threaded through every call for a uniform signature.
 */
export function computeNextState(
  instance: EquipmentInstanceDef,
  prev: EquipmentRuntimeState | undefined,
  upstream: EquipmentRuntimeState[],
  faulted: boolean,
  dt: number,
  elapsedSimTime: number,
): EquipmentRuntimeState {
  switch (instance.type) {
    case "pump":
      return computePump(faulted);
    case "conveyor":
      return computeConveyor(upstream, faulted);
    case "tank":
      return computeTank(prev, upstream, faulted, dt, elapsedSimTime);
    default:
      // No rule yet for this type — the other ~11 EquipmentType members
      // have no component or simulation behavior until a later phase.
      // Hold whatever value already existed (or 0 for a never-before-seen
      // instance) rather than guessing at behavior this phase was
      // explicitly told not to model.
      return prev ?? { value: 0, faulted };
  }
}
