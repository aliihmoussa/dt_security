/**
 * Walk mode: mouse-look via drei's PointerLockControls (click the canvas to
 * lock the pointer, Esc to release) + WASD ground translation via
 * useWalkControls, which is what actually enforces wall collision.
 */
import type { MutableRefObject } from "react";
import { PointerLockControls } from "@react-three/drei";
import * as THREE from "three";
import { useWalkControls } from "./useWalkControls";

interface Props {
  targetRef: MutableRefObject<THREE.Vector3>;
}

export default function WalkMode({ targetRef }: Props) {
  useWalkControls(targetRef);
  return <PointerLockControls makeDefault />;
}
