/**
 * One glowing polyline per NetworkLink, routed through the overhead cable
 * tray (routing.ts) and styled by link kind (linkStyle.ts). No castShadow/
 * receiveShadow — lines aren't shadow-casting mesh geometry, those props
 * don't apply to drei's Line. Not wrapped in <Select enabled> — already
 * high-contrast/emissive via material color, per this phase's perf-scoping
 * decision (bloom is reserved for FlowDot/CloudUplinkBeam, the things meant
 * to visually pop).
 */
import { Line } from "@react-three/drei";
import { NetworkLink } from "./hubTopology";
import { orthogonalTrayPath } from "./routing";
import { LINK_STYLE } from "./linkStyle";

interface Props {
  link: NetworkLink;
}

export default function NetworkLinkLine({ link }: Props): JSX.Element {
  const style = LINK_STYLE[link.kind];
  const points = orthogonalTrayPath(link.from.position, link.toPosition);

  return (
    <Line
      points={points}
      color={style.color}
      lineWidth={style.width}
      transparent
      opacity={style.opacity}
      dashed={style.dashed}
      dashSize={style.dashSize}
      gapSize={style.gapSize}
    />
  );
}
