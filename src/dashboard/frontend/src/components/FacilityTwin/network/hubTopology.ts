/**
 * Network topology derivation (Phase 6) — every hub-and-spoke link between
 * the real 40-device roster and the 5 real network_infra hub devices, plus
 * the classification (local/backbone/wireless) that drives NetworkLinkLine's
 * styling. Pure — no React/three import — so it's trivially testable and
 * mirrors data/facilityLayout.ts's own "computed, not hand-authored"
 * precedent: every link is derived from computeRealDevicePlacements() output,
 * never hand-listed.
 *
 * Hub model (matches Topology3D/Edges.tsx's honesty comment — Ditto has no
 * device-to-device link data, only per-device status, so this hub-and-spoke
 * shape is a deliberate simplification of the real architecture, not a
 * literal observed topology):
 *  - mqtt-broker is the root. It has no outbound link of its own — nothing
 *    in this graph routes "from" it.
 *  - ap is the aggregation target for every zoneId === "perimeter" device
 *    (the 6 cameras plus their 4 camera-power smart_plugs).
 *  - router / edge1 / switch map 1:1 to loading_dock / control / production
 *    respectively, as an explicit, illustrative simplification: Ditto has no
 *    real device-to-device topology data, so "which hub a production-floor
 *    sensor reports through" is invented for visualization purposes, not
 *    observed. (production -> switch, control -> edge1, loading_dock ->
 *    router — see ROOM_HUB_MAP below.)
 *  - Any device already in zone "utility" — including the 4 non-broker hub
 *    devices themselves (router/ap/edge1/switch) — links directly to
 *    mqtt-broker. This is what makes a hub's own device->broker spoke *be*
 *    the backbone link for that hub: there is no separate/duplicate line
 *    drawn from e.g. "switch" to itself.
 */
import { Device, DeviceCategory } from "../../../types";
import { computeRealDevicePlacements, Position, RealDevicePlacement, ZoneKind } from "../data/facilityLayout";

export type LinkKind = "local" | "backbone" | "wireless";

export interface NetworkLink {
  id: string;
  from: RealDevicePlacement;
  toPosition: Position;
  /** Device name of the hub this link terminates at (e.g. "mqtt-broker", "ap", "switch"). */
  toLabel: string;
  kind: LinkKind;
}

const BROKER_DEVICE_NAME = "mqtt-broker";
const AP_DEVICE_NAME = "ap";

/**
 * production/control/loading_dock -> illustrative hub device name. Keyed by
 * zoneId (which is identical to ZoneKind for every zone in ZONES today —
 * see facilityLayout.ts) rather than ZoneKind directly, since
 * RealDevicePlacement only carries zoneId.
 */
const ROOM_HUB_MAP: Partial<Record<ZoneKind, string>> = {
  production: "switch",
  control: "edge1",
  loading_dock: "router",
};

/** camera -> wireless; any other network_infra (i.e. not mqtt-broker itself) -> backbone; else -> local. */
export function classifyLink(placement: RealDevicePlacement): LinkKind {
  const category: DeviceCategory = placement.category;
  if (category === "camera") return "wireless";
  if (category === "network_infra" && placement.deviceName !== BROKER_DEVICE_NAME) return "backbone";
  return "local";
}

/**
 * Decision 2's routing table: utility zone -> mqtt-broker directly;
 * perimeter zone -> ap; everything else -> ROOM_HUB_MAP[zoneId], falling
 * back to mqtt-broker if a zoneId isn't in that map rather than silently
 * dropping the link (today that fallback path is unreachable — ZONES only
 * ever produces the 5 zoneIds this function already handles — but it keeps
 * a future new zone from producing a device with no rendered link at all).
 */
export function resolveHubTarget(
  placement: RealDevicePlacement,
  byDeviceName: Map<string, RealDevicePlacement>
): { toPosition: Position; toLabel: string } {
  let hubName: string;
  if (placement.zoneId === "utility") {
    hubName = BROKER_DEVICE_NAME;
  } else if (placement.zoneId === "perimeter") {
    hubName = AP_DEVICE_NAME;
  } else {
    hubName = ROOM_HUB_MAP[placement.zoneId as ZoneKind] ?? BROKER_DEVICE_NAME;
  }

  const hub = byDeviceName.get(hubName);
  if (hub) return { toPosition: hub.position, toLabel: hubName };

  // Defensive fallback only — the 5 real network_infra devices (including
  // mqtt-broker) are always present in the live 40-device roster, so this
  // branch is not expected to run against real data.
  const broker = byDeviceName.get(BROKER_DEVICE_NAME);
  return broker
    ? { toPosition: broker.position, toLabel: BROKER_DEVICE_NAME }
    : { toPosition: [0, 0, 0], toLabel: hubName };
}

/**
 * Every device's link to its hub, derived fresh from the live roster.
 * mqtt-broker itself is skipped (root, no outbound link) — the 40-device
 * roster therefore always produces 39 links.
 */
export function deriveNetworkLinks(devices: Device[]): NetworkLink[] {
  const placements = computeRealDevicePlacements(devices);

  const byDeviceName = new Map<string, RealDevicePlacement>();
  for (const placement of placements) {
    if (placement.deviceName) byDeviceName.set(placement.deviceName, placement);
  }

  const links: NetworkLink[] = [];
  for (const placement of placements) {
    if (placement.deviceName === BROKER_DEVICE_NAME) continue;
    const kind = classifyLink(placement);
    const { toPosition, toLabel } = resolveHubTarget(placement, byDeviceName);
    links.push({ id: placement.deviceId, from: placement, toPosition, toLabel, kind });
  }
  return links;
}

/** Straight up from the broker's own position — the cloud uplink beam's top anchor. */
export const CLOUD_BEAM_TOP_Y = 6.5; // comfortably above scene/Room.tsx's PERIMETER_HEIGHT (3), clear of the shell

export function deriveCloudAnchor(brokerPlacement: RealDevicePlacement): Position {
  const [bx, , bz] = brokerPlacement.position;
  return [bx, CLOUD_BEAM_TOP_Y, bz];
}
