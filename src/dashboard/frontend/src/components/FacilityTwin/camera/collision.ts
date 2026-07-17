/**
 * Pure XZ collision math for walk-mode navigation. No React/Three runtime
 * dependency beyond the Vector3 *type* (we only ever read .x/.y/.z off it,
 * never call a THREE method) — kept this way so it stays trivially unit
 * testable without a WebGL context.
 *
 * Walls come from scene/Room.tsx (built alongside this file by a parallel
 * agent) as thick line segments in the X/Z ground plane. Each segment is
 * treated as a capsule: the walker is rejected if its center comes within
 * `segment.thickness / 2 + radius` of the segment's closest point.
 */
import type { Vector3 } from "three";
import { WALL_SEGMENTS, type WallSegment } from "../scene/Room";

type XZ = [number, number];

function toXZ(v: Vector3 | [number, number, number]): XZ {
  return Array.isArray(v) ? [v[0], v[2]] : [v.x, v.z];
}

/** Closest point on segment (x0,z0)-(x1,z1) to point (px,pz), clamped to the segment. */
function closestPointOnSegment(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): XZ {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return [x0, z0];
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (pz - z0) * dz) / lenSq));
  return [x0 + t * dx, z0 + t * dz];
}

function collidesWithWall(x: number, z: number, radius: number, wall: WallSegment): boolean {
  const [cx, cz] = closestPointOnSegment(x, z, wall.x0, wall.z0, wall.x1, wall.z1);
  const dx = x - cx;
  const dz = z - cz;
  const minDist = wall.thickness / 2 + radius;
  return dx * dx + dz * dz < minDist * minDist;
}

/** Exported so callers can validate a position (e.g. a resumed spawn point) before ever applying it. */
export function positionCollides(x: number, z: number, radius: number): boolean {
  return WALL_SEGMENTS.some((wall) => collidesWithWall(x, z, radius, wall));
}

/**
 * Given the walker's current XZ position and a proposed next XZ position
 * (from a frame's WASD input), returns the position that should actually
 * be applied: the full move if it's clear, otherwise an axis-separated
 * "slide" — X and Z are tested independently against the *current*
 * position, each allowed through only if that single-axis move doesn't
 * penetrate a wall. This is what lets the walker slide along a wall
 * instead of stopping dead the instant any wall contact happens.
 *
 * Y is passed through from `proposed` unchanged — walking stays at a
 * fixed eye height, there's no vertical collision here.
 */
export function resolveWalkPosition(
  current: Vector3 | [number, number, number],
  proposed: [number, number, number],
  radius: number,
): [number, number, number] {
  const [cx, cz] = toXZ(current);
  const [px, py, pz] = proposed;

  let x = cx;
  let z = cz;

  if (!positionCollides(px, cz, radius)) {
    x = px;
  }
  if (!positionCollides(cx, pz, radius)) {
    z = pz;
  }

  return [x, py, z];
}
