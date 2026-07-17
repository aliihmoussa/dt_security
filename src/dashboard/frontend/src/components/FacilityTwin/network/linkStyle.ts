/**
 * Visual styling for network links (Phase 6), keyed by LinkKind. Deliberately
 * distinct from Topology3D/statusColor.ts's real-device-status palette
 * (emerald/yellow/amber/red) — this palette means "network link type," not
 * "device security status," and must never be confused with or substitute
 * for the real one. Do not import colors from statusColor.ts here.
 */
import { LinkKind } from "./hubTopology";

export interface LinkVisualStyle {
  color: string;
  width: number;
  opacity: number;
  dashed: boolean;
  dashSize?: number;
  gapSize?: number;
}

export const LINK_STYLE: Record<LinkKind, LinkVisualStyle> = {
  // Thin cyan — the ~29 ordinary device -> hub spokes (production/perimeter
  // local traffic, utility-zone non-hub devices).
  local: { color: "#22d3ee", width: 1, opacity: 0.45, dashed: false },
  // Thick amber — the 4 hub -> mqtt-broker backbone links (router/ap/edge1/switch).
  backbone: { color: "#f59e0b", width: 2.5, opacity: 0.8, dashed: false },
  // Dashed fuchsia — the 6 camera -> ap wireless links (decision 3's exact dash params).
  wireless: { color: "#e879f9", width: 1.4, opacity: 0.65, dashed: true, dashSize: 0.35, gapSize: 0.2 },
};

/** Standalone cloud uplink beam color — not keyed by LinkKind, it's not a device-to-hub link. */
export const CLOUD_BEAM_COLOR = "#3b82f6";
