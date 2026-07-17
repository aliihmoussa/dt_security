/**
 * A small emissive sphere animated along an ArcLengthPath (flowAnimation.ts)
 * to read as a packet/data flow traveling a network link. Wrapped in
 * <Select enabled> — this is the one thing on the network topology layer
 * that should visually pop via SelectiveBloom (FacilityTwin.tsx). Color is
 * always the caller's link color (LINK_STYLE / CLOUD_BEAM_COLOR) — never a
 * device security-status color; see linkStyle.ts's header comment for why
 * that split is a hard requirement, not a style suggestion.
 *
 * toneMapped={false} is required for bloom to actually trigger — ACES tone
 * mapping suppresses emissive brightness below the bloom luminance threshold
 * otherwise. Same gotcha equipment/types/*.tsx's indicator spheres already
 * work around.
 */
import { useRef } from "react";
import { Select } from "@react-three/postprocessing";
import * as THREE from "three";
import { ArcLengthPath } from "./routing";
import { useFlowAlongPath } from "./flowAnimation";

interface Props {
  path: ArcLengthPath;
  color: string;
  speed?: number;
  phase?: number;
  radius?: number;
}

export default function FlowDot({ path, color, speed = 2.2, phase = 0, radius = 0.055 }: Props): JSX.Element {
  const ref = useRef<THREE.Mesh>(null);
  useFlowAlongPath(ref, path, speed, phase);

  return (
    <Select enabled>
      <mesh ref={ref}>
        <sphereGeometry args={[radius, 10, 10]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.3} toneMapped={false} />
      </mesh>
    </Select>
  );
}
