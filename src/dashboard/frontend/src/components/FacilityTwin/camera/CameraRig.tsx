/**
 * Top-level camera controller. Mounts inside FacilityTwin.tsx's existing
 * <Canvas> and renders exactly one active control scheme for the store's
 * `cameraMode`. A single shared `targetRef` (the current mode's "look at"
 * point) is threaded through every mode so this component can capture a
 * `lastPose` (position + target) into the store the instant the mode is
 * about to change — that's what lets switching back into a mode later
 * resume instead of resetting to a default.
 *
 * Orbit and Focus are simple enough (thin wraps of drei's OrbitControls /
 * CameraControls) to live inline here; Walk and Fly have enough of their
 * own logic (collision, custom key handling, speed tuning) to warrant
 * their own files — see WalkMode.tsx / FlyMode.tsx.
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { useThree } from "@react-three/fiber";
import { CameraControls, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { useFacilityStore } from "../store/facilityStore";
import { computeRealDevicePlacements } from "../data/facilityLayout";
import WalkMode from "./WalkMode";
import FlyMode from "./FlyMode";

// The facility is 36m x 28m (FACILITY_FOOTPRINT) — [0,4,8] (tuned for
// Topology3D's much smaller ~20m-diameter scene) put the default view a
// few meters from a wall. This frames the whole building from an elevated
// 3/4 angle instead.
const DEFAULT_ORBIT_POSITION: [number, number, number] = [0, 20, 24];
const DEFAULT_ORBIT_TARGET: [number, number, number] = [0, 0, 0];
/** Offset from a focused device's position the camera settles at, in meters. */
const FOCUS_OFFSET = new THREE.Vector3(2.5, 1.8, 2.5);

export default function CameraRig(): JSX.Element {
  const cameraMode = useFacilityStore((s) => s.cameraMode);
  const setLastPose = useFacilityStore((s) => s.setLastPose);
  const { camera } = useThree();
  // Shared across every mode: each mode keeps this updated with its own
  // notion of "what the camera is looking at" every frame/interaction.
  const targetRef = useRef(new THREE.Vector3(...DEFAULT_ORBIT_TARGET));

  // Capture the outgoing pose whenever `cameraMode` is about to change (the
  // cleanup for the *previous* mode's render runs before the next mode
  // mounts). targetRef always holds the previous mode's last-known value
  // at that point since it's a plain ref mutated synchronously by whatever
  // mode was active, not something that gets cleared on unmount.
  useEffect(() => {
    return () => {
      setLastPose({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [targetRef.current.x, targetRef.current.y, targetRef.current.z],
      });
    };
  }, [cameraMode, camera, setLastPose]);

  switch (cameraMode) {
    case "walk":
      return <WalkMode targetRef={targetRef} />;
    case "fly":
      return <FlyMode targetRef={targetRef} />;
    case "focus":
      return <FocusMode targetRef={targetRef} />;
    default:
      return <OrbitMode targetRef={targetRef} />;
  }
}

interface ModeProps {
  targetRef: MutableRefObject<THREE.Vector3>;
}

function OrbitMode({ targetRef }: ModeProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();

  // One-time resume-or-default on entering orbit mode.
  useEffect(() => {
    const lastPose = useFacilityStore.getState().lastPose;
    const position = lastPose?.position ?? DEFAULT_ORBIT_POSITION;
    const target = lastPose?.target ?? DEFAULT_ORBIT_TARGET;
    camera.position.set(position[0], position[1], position[2]);
    targetRef.current.set(target[0], target[1], target[2]);
    controlsRef.current?.target.set(target[0], target[1], target[2]);
    controlsRef.current?.update();
  }, [camera, targetRef]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan
      minDistance={3}
      maxDistance={55}
      onChange={() => {
        if (controlsRef.current) targetRef.current.copy(controlsRef.current.target);
      }}
    />
  );
}

function FocusMode({ targetRef }: ModeProps) {
  const controlsRef = useRef<CameraControls>(null);
  const focusTargetId = useFacilityStore((s) => s.focusTargetId);
  const devices = useFacilityStore((s) => s.devices);
  const placements = useMemo(() => computeRealDevicePlacements(Object.values(devices)), [devices]);

  // Tracks the focusTargetId (or null, for "nothing selected") this mode
  // has already snapped the camera for. useDevices() (hooks/useDevices.ts)
  // starts with an empty device list and fetches /api/devices
  // asynchronously — so entering Focus mode on a device the instant this
  // component mounts (e.g. DeviceDrawer's "View in 3D facility" link,
  // clicked from a tab where FacilityTwin wasn't mounted yet) can hit this
  // effect before real placements exist. Without retrying, that first
  // failed lookup was terminal: the effect only re-runs when focusTargetId
  // itself changes, so once devices/placements populated a moment later
  // nothing ever told the camera to try again, leaving it stuck on the
  // generic default view. Depending on `placements` lets a later poll
  // retry; comparing against `resolvedForRef` stops it from re-snapping on
  // every subsequent poll once it has actually succeeded (the original bug
  // the old placementsRef-based version of this effect was written to
  // avoid) — undefined as the initial sentinel (vs. null) guarantees the
  // very first run always attempts a resolve, even when focusTargetId
  // starts out null.
  const resolvedForRef = useRef<string | null | undefined>(undefined);

  // Frame the focused device (animated) whenever the target changes, or —
  // if focus mode was entered with nothing selected — just resume the last
  // pose (no snap) so it behaves like a plain free orbit until something
  // is picked.
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (resolvedForRef.current === focusTargetId) return;

    if (focusTargetId) {
      const placement = placements.find((p) => p.deviceId === focusTargetId);
      if (!placement) return; // not resolvable yet — retry on the next placements update
      const [tx, ty, tz] = placement.position;
      void controls.setLookAt(
        tx + FOCUS_OFFSET.x, ty + FOCUS_OFFSET.y, tz + FOCUS_OFFSET.z,
        tx, ty, tz,
        true,
      );
      resolvedForRef.current = focusTargetId;
      return;
    }

    resolvedForRef.current = focusTargetId; // null — settle once, don't re-run every poll
    const lastPose = useFacilityStore.getState().lastPose;
    if (lastPose) {
      void controls.setLookAt(
        lastPose.position[0], lastPose.position[1], lastPose.position[2],
        lastPose.target[0], lastPose.target[1], lastPose.target[2],
        false,
      );
      return;
    }

    // No target and no resumable pose (only reachable if a future change
    // ever lets a mode other than orbit mount first) — fall back to the
    // same default orbit uses rather than leaving CameraControls at
    // whatever pose it happened to construct with.
    void controls.setLookAt(
      DEFAULT_ORBIT_POSITION[0], DEFAULT_ORBIT_POSITION[1], DEFAULT_ORBIT_POSITION[2],
      DEFAULT_ORBIT_TARGET[0], DEFAULT_ORBIT_TARGET[1], DEFAULT_ORBIT_TARGET[2],
      false,
    );
  }, [focusTargetId, placements]);

  return (
    <CameraControls
      ref={controlsRef}
      makeDefault
      onChange={() => {
        if (controlsRef.current) controlsRef.current.getTarget(targetRef.current);
      }}
    />
  );
}
