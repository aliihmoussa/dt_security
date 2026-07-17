import { Line } from "@react-three/drei";
import { Device } from "../../types";
import { Position } from "./layout";
import { deriveDisplayStatus, colorFor, DisplayStatus } from "./statusColor";

const GATEWAY_POSITION: Position = [0, 0, 0];

const WIDTH: Record<DisplayStatus, number> = {
  active: 1,
  flagged: 2,
  throttled: 2.5,
  isolated: 3.5,
};

const OPACITY: Record<DisplayStatus, number> = {
  active: 0.2,
  flagged: 0.55,
  throttled: 0.65,
  isolated: 0.85,
};

interface Props {
  devices: Device[];
  layout: Record<string, Position>;
  recentAlertDeviceIds: Set<string>;
}

/**
 * Hub-and-spoke links from each device to the central gateway node. This is
 * a deliberate simplification, not a literal network topology: Ditto has no
 * device-to-device link data, only per-device status. A hub model stays
 * honest to the real architecture (every device reports through one MQTT
 * broker/Ditto backend) rather than implying peer-to-peer links that were
 * never observed.
 */
export default function Edges({ devices, layout, recentAlertDeviceIds }: Props) {
  return (
    <>
      {devices.map((d) => {
        const position = layout[d.id];
        if (!position) return null;
        const status = deriveDisplayStatus(d, recentAlertDeviceIds.has(d.id));
        return (
          <Line
            key={d.id}
            points={[position, GATEWAY_POSITION]}
            color={colorFor(status)}
            lineWidth={WIDTH[status]}
            transparent
            opacity={OPACITY[status]}
          />
        );
      })}
    </>
  );
}
