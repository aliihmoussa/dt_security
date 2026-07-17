/**
 * Fly mode: free 6DOF flight via drei's FlyControls, no collision. The
 * facility is only ~36m x 28m, so FlyControls' commonly-used demo defaults
 * (movementSpeed in the tens, rollSpeed ~0.5-1) would cross the whole
 * building in under a second and make fine framing impossible — both are
 * dialed down for this scale. There's no built-in "target" concept here
 * (FlyControls just re-orients the camera in place), so a look-ahead point
 * is derived each frame the same way WalkMode does, for lastPose capture.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { FlyControls } from "@react-three/drei";
import * as THREE from "three";
import { useFacilityStore } from "../store/facilityStore";

/** Meters/second — a gentle glide, faster than walking but still controllable at this scale. */
const FLY_MOVEMENT_SPEED = 4;
/** Radians-ish turn rate factor consumed by three-stdlib's FlyControls; kept low so the camera doesn't tumble. */
const FLY_ROLL_SPEED = 0.35;
const LOOK_AHEAD_DISTANCE = 8;
// Well above the tallest wall (perimeter walls are 3m) so a fresh entry
// into fly mode never spawns embedded in scene/Room.tsx geometry.
const DEFAULT_SPAWN: [number, number, number] = [0, 10, 0];
// Facility center (FACILITY_FOOTPRINT is centered on the origin) — the
// look target for a fresh DEFAULT_SPAWN entry.
const DEFAULT_LOOK_TARGET: [number, number, number] = [0, 0, 0];

interface Props {
  targetRef: MutableRefObject<THREE.Vector3>;
}

export default function FlyMode({ targetRef }: Props) {
  const { camera } = useThree();
  const forward = useRef(new THREE.Vector3());

  useEffect(() => {
    const lastPose = useFacilityStore.getState().lastPose;
    const spawn = lastPose?.position ?? DEFAULT_SPAWN;
    const lookTarget = lastPose?.target ?? DEFAULT_LOOK_TARGET;
    camera.position.set(spawn[0], spawn[1], spawn[2]);
    // FlyControls only ever re-orients the camera relative to its current
    // rotation — without an explicit lookAt, a fresh DEFAULT_SPAWN entry
    // keeps whatever rotation the previous mode left behind, which at
    // position [0,10,0] can easily point out into empty sky above the
    // building instead of down at it.
    camera.lookAt(lookTarget[0], lookTarget[1], lookTarget[2]);
  }, [camera]);

  useFrame(() => {
    camera.getWorldDirection(forward.current);
    targetRef.current.copy(camera.position).addScaledVector(forward.current, LOOK_AHEAD_DISTANCE);
  });

  return (
    <FlyControls
      makeDefault
      movementSpeed={FLY_MOVEMENT_SPEED}
      rollSpeed={FLY_ROLL_SPEED}
      dragToLook={false}
    />
  );
}
