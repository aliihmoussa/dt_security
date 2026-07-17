/**
 * Per-frame flow-dot animation (Phase 6) — mirrors equipment/animationHooks
 * .ts's useConveyorScroll exactly: a ref into the scene graph, a single
 * useFrame callback driven purely by clock.elapsedTime (never React state/
 * props), so this never causes a React re-render on every frame. Matches
 * the imperative-animation discipline DeviceNode.tsx / RealDeviceMount.tsx /
 * equipment/animationHooks.ts all follow throughout this codebase.
 */
import { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ArcLengthPath, pointAtDistance } from "./routing";

/** Walks `ref`'s position continuously along `path` at `speed` units/sec, offset by `phase` (radians-of-time, i.e. seconds) so parallel dots don't visually clump. */
export function useFlowAlongPath<T extends THREE.Object3D>(
  ref: RefObject<T>,
  path: ArcLengthPath,
  speed: number,
  phase = 0
): void {
  useFrame(({ clock }) => {
    const obj = ref.current;
    if (!obj || path.totalLength <= 0) return;
    const [x, y, z] = pointAtDistance(path, clock.elapsedTime * speed + phase);
    obj.position.set(x, y, z);
  });
}
