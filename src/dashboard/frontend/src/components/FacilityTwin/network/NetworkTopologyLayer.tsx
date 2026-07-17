/**
 * Composition root for Phase 6's network topology visualization: glowing
 * hub-and-spoke lines between the real 40-device roster and the 5 real
 * network_infra hubs, protocol labels, flow-particle animation, and the
 * cloud uplink beam — entirely on top of REAL device data (not the
 * simulated equipment layer). Zero props, mounted directly in
 * FacilityTwin.tsx as a sibling of RealDeviceMount/EquipmentField.
 *
 * Reads `devices`/`alerts` from facilityStore with narrow single-field
 * selectors (this store's house rule — no object/array-returning selector
 * without useShallow), then derives placements/links **once** via useMemo
 * keyed on `devices`, and threads that same derived data down to every
 * child below. This is a deliberate, single exception to this codebase's
 * usual "each consumer independently re-derives from the store" precedent
 * (RealDeviceMount.tsx and camera/CameraRig.tsx's FocusMode each
 * independently call computeRealDevicePlacements() today) — that precedent
 * is about not coupling two unrelated pre-existing call sites, not a rule
 * against a single composition root computing once for its own tightly-
 * coupled new children.
 */
import { useMemo } from "react";
import { computeRealDevicePlacements } from "../data/facilityLayout";
import { useFacilityStore } from "../store/facilityStore";
import { deriveDisplayStatus } from "../../Topology3D/statusColor";
import { deriveNetworkLinks } from "./hubTopology";
import { orthogonalTrayPath, buildArcLengthPath, pointAtDistance, ArcLengthPath } from "./routing";
import { LINK_STYLE } from "./linkStyle";
import NetworkLinkLine from "./NetworkLinkLine";
import ProtocolLabel from "./ProtocolLabel";
import FlowDot from "./FlowDot";
import CloudUplinkBeam from "./CloudUplinkBeam";

// Mirrors RealDeviceMount.tsx's exact recency window/computation for
// "is this device's most recent alert recent enough to count" — same 30s
// threshold, same alerts-array scan, not a separately invented value.
const RECENT_ALERT_WINDOW_MS = 30_000;

const PROTOCOL_LABEL_TEXT = "MQTT";
// Small vertical lift above the cable-tray line itself so the label reads
// clearly instead of visually sitting on top of the line it annotates.
const LABEL_Y_OFFSET = 0.18;

function labelPositionFor(path: ArcLengthPath): [number, number, number] {
  const [x, y, z] = pointAtDistance(path, path.totalLength / 2);
  return [x, y + LABEL_Y_OFFSET, z];
}

export default function NetworkTopologyLayer(): JSX.Element {
  const devices = useFacilityStore((s) => s.devices);
  const alerts = useFacilityStore((s) => s.alerts);

  const deviceList = useMemo(() => Object.values(devices), [devices]);
  const placements = useMemo(() => computeRealDevicePlacements(deviceList), [deviceList]);
  const links = useMemo(() => deriveNetworkLinks(deviceList), [deviceList]);
  const brokerPlacement = useMemo(
    () => placements.find((p) => p.deviceName === "mqtt-broker"),
    [placements]
  );

  const now = Date.now();

  return (
    <>
      {links.map((link) => {
        const path = buildArcLengthPath(orthogonalTrayPath(link.from.position, link.toPosition));
        const device = devices[link.from.deviceId];

        // Perf scoping: the backbone spine is always animated. For the
        // other ~29 local/wireless links, only render a FlowDot when the
        // source device's display status is not "active" — deriveDisplayStatus
        // is used only to decide whether a dot *exists*, never to recolor
        // the line/dot (that always stays the link's own LINK_STYLE color).
        const hasRecentAlert = alerts.some(
          (a) => a.device_id === link.from.deviceId && now - new Date(a.time).getTime() < RECENT_ALERT_WINDOW_MS
        );
        const showFlowDot =
          link.kind === "backbone" || (device ? deriveDisplayStatus(device, hasRecentAlert) !== "active" : false);

        return (
          <group key={link.id}>
            <NetworkLinkLine link={link} />
            <ProtocolLabel position={labelPositionFor(path)} text={PROTOCOL_LABEL_TEXT} />
            {showFlowDot && <FlowDot path={path} color={LINK_STYLE[link.kind].color} />}
          </group>
        );
      })}

      {brokerPlacement && <CloudUplinkBeam brokerPlacement={brokerPlacement} />}
    </>
  );
}
