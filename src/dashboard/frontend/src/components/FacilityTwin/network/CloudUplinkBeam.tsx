/**
 * The mqtt-broker -> "cloud" uplink: a vertical beam from the broker's real
 * position up through the roofline, a glowing primitive "cloud" cluster at
 * the top (no external assets exist in this repo — primitives + emissive
 * material only, matching equipment/types/*.tsx's established visual
 * style), an honest protocol label, and one FlowDot traveling the beam.
 *
 * "MQTT -> Ditto (REST)" is a description of what actually happens, not a
 * fabricated protocol name (decision 1): the broker relays to the Ditto/
 * Flask backend this whole dashboard already consumes via /api/devices etc.
 * — there is no real "cloud," just the same backend, but the beam reads as
 * "this facility's data leaves the building" which is the honest shape of
 * the real architecture.
 */
import { useMemo } from "react";
import { Line } from "@react-three/drei";
import { Select } from "@react-three/postprocessing";
import { RealDevicePlacement } from "../data/facilityLayout";
import { deriveCloudAnchor } from "./hubTopology";
import { buildArcLengthPath } from "./routing";
import { CLOUD_BEAM_COLOR } from "./linkStyle";
import ProtocolLabel from "./ProtocolLabel";
import FlowDot from "./FlowDot";

const CLOUD_LABEL = "MQTT → Ditto (REST)";
const CLOUD_SHAPE_RADIUS = 0.4;
const BEAM_WIDTH = 3;

interface Props {
  brokerPlacement: RealDevicePlacement;
}

export default function CloudUplinkBeam({ brokerPlacement }: Props): JSX.Element {
  const cloudAnchor = useMemo(() => deriveCloudAnchor(brokerPlacement), [brokerPlacement]);
  const path = useMemo(
    () => buildArcLengthPath([brokerPlacement.position, cloudAnchor]),
    [brokerPlacement, cloudAnchor]
  );

  const [bx, by, bz] = brokerPlacement.position;
  const [cx, cy, cz] = cloudAnchor;
  const labelPosition: [number, number, number] = [(bx + cx) / 2, (by + cy) / 2, (bz + cz) / 2];

  return (
    <group>
      <Line points={[brokerPlacement.position, cloudAnchor]} color={CLOUD_BEAM_COLOR} lineWidth={BEAM_WIDTH} transparent opacity={0.75} />

      <Select enabled>
        <group position={cloudAnchor}>
          {/* A small cluster of overlapping icosahedra reads as a "cloud" puff
              without any external asset — same "primitives + emissive
              material" idiom as equipment/types/*.tsx. */}
          <mesh>
            <icosahedronGeometry args={[CLOUD_SHAPE_RADIUS, 1]} />
            <meshStandardMaterial
              color={CLOUD_BEAM_COLOR}
              emissive={CLOUD_BEAM_COLOR}
              emissiveIntensity={1.0}
              toneMapped={false}
              transparent
              opacity={0.85}
            />
          </mesh>
          <mesh position={[0.32, 0.08, 0.05]}>
            <icosahedronGeometry args={[CLOUD_SHAPE_RADIUS * 0.65, 1]} />
            <meshStandardMaterial
              color={CLOUD_BEAM_COLOR}
              emissive={CLOUD_BEAM_COLOR}
              emissiveIntensity={1.0}
              toneMapped={false}
              transparent
              opacity={0.85}
            />
          </mesh>
          <mesh position={[-0.3, -0.05, -0.08]}>
            <icosahedronGeometry args={[CLOUD_SHAPE_RADIUS * 0.55, 1]} />
            <meshStandardMaterial
              color={CLOUD_BEAM_COLOR}
              emissive={CLOUD_BEAM_COLOR}
              emissiveIntensity={1.0}
              toneMapped={false}
              transparent
              opacity={0.85}
            />
          </mesh>
        </group>
      </Select>

      <ProtocolLabel position={labelPosition} text={CLOUD_LABEL} />

      <FlowDot path={path} color={CLOUD_BEAM_COLOR} speed={1.6} radius={0.07} />
    </group>
  );
}
