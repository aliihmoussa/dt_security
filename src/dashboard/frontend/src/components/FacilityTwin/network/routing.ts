/**
 * Pure cable-routing math for the network topology layer (Phase 6): an
 * orthogonal "cable tray" polyline between two points, plus the arc-length
 * sampling primitives flowAnimation.ts uses to walk a FlowDot along it at a
 * constant speed. Zero React/three import — even stricter than
 * camera/collision.ts's existing "Vector3 *type* only" precedent in this
 * codebase, this file operates purely on plain number tuples so it stays
 * trivially unit-testable without a WebGL context.
 *
 * The math here (waypoint dedup, segment lookup, wrap direction) was traced
 * by hand against real device placements before being trusted — see this
 * phase's verification notes for the actual traced numbers.
 */
import { Position } from "../data/facilityLayout";

// Between scene/Room.tsx's INTERIOR_HEIGHT (2.5) and PERIMETER_HEIGHT (3) —
// clears interior partition walls, stays under the perimeter shell. There's
// no roof mesh in this scene, so there's no clipping risk from above.
export const CABLE_TRAY_Y = 2.7;

function positionsEqual(a: Position, b: Position): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/**
 * Waypoints for a device -> hub link routed through the overhead cable tray:
 * rise straight up from `from` to tray height, run horizontally (first
 * along X, then along Z) to above `to`, then drop straight down to `to`.
 * Consecutive duplicate points are stripped — e.g. when `from`/`to` already
 * share an X or Z, one of the two horizontal legs collapses to zero length
 * and must not survive as a degenerate segment (drei's Line/arc-length math
 * can choke on/waste time on a zero-length segment).
 */
export function orthogonalTrayPath(from: Position, to: Position, trayY = CABLE_TRAY_Y): Position[] {
  const raw: Position[] = [
    from,
    [from[0], trayY, from[2]],
    [to[0], trayY, from[2]],
    [to[0], trayY, to[2]],
    to,
  ];

  const deduped: Position[] = [];
  for (const point of raw) {
    const last = deduped[deduped.length - 1];
    if (!last || !positionsEqual(last, point)) deduped.push(point);
  }
  return deduped;
}

function distance(a: Position, b: Position): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export interface ArcLengthPath {
  waypoints: Position[];
  /** cumulative[i] is the total distance from waypoints[0] through waypoints[i]. */
  cumulative: number[];
  totalLength: number;
}

/** Precomputes cumulative Euclidean distance per waypoint — the sampling table pointAtDistance walks. */
export function buildArcLengthPath(waypoints: Position[]): ArcLengthPath {
  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) {
    total += distance(waypoints[i - 1], waypoints[i]);
    cumulative.push(total);
  }
  return { waypoints, cumulative, totalLength: total };
}

/**
 * The point on `path` at arc-length `distance` from the start, wrapping
 * modulo the path's total length (negative distances wrap backward from the
 * end, matching JS's `%` sign but folded into [0, totalLength) — see
 * flowAnimation.ts, which feeds this a monotonically increasing
 * `clock.elapsedTime * speed` and relies on the wrap to loop the flow
 * seamlessly). A single-waypoint or zero-length path degenerates to
 * returning that one point rather than dividing by zero.
 */
export function pointAtDistance(path: ArcLengthPath, distance: number): Position {
  const { waypoints, cumulative, totalLength } = path;
  if (waypoints.length === 0) return [0, 0, 0];
  if (waypoints.length === 1 || totalLength <= 0) return waypoints[0];

  let d = distance % totalLength;
  if (d < 0) d += totalLength;

  let i = 0;
  while (i < cumulative.length - 2 && cumulative[i + 1] < d) i++;

  const segStart = cumulative[i];
  const segEnd = cumulative[i + 1];
  const segLen = segEnd - segStart;
  const t = segLen > 0 ? (d - segStart) / segLen : 0;

  const [x0, y0, z0] = waypoints[i];
  const [x1, y1, z1] = waypoints[i + 1];
  return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t];
}
