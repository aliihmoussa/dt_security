/**
 * Small billboarded protocol annotation for a network link. Font is the
 * .ttf, NOT .woff2 — troika-three-text (drei's Text) cannot parse woff2,
 * which caused a real, already-fixed bug earlier in this project (see
 * devices/RealDeviceMount.tsx / scene/Room.tsx for the same reference).
 * fontSize is in RealDeviceMount.tsx's per-device-label range (0.09-ish) —
 * this is a minor annotation, not a room label (scene/Room.tsx's RoomLabel
 * uses a much larger 0.42).
 */
import { Billboard, Text } from "@react-three/drei";
import { Position } from "../data/facilityLayout";

const LABEL_FONT = "/fonts/JetBrainsMono-Regular.ttf";

interface Props {
  position: Position;
  text: string;
}

export default function ProtocolLabel({ position, text }: Props): JSX.Element {
  return (
    <Billboard position={position}>
      <Text font={LABEL_FONT} fontSize={0.1} color="#94a3b8" anchorX="center" anchorY="middle">
        {text}
      </Text>
    </Billboard>
  );
}
