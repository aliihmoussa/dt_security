/**
 * WASD ground-plane movement for walk mode. Mouse-look itself is handled by
 * drei's <PointerLockControls> (rendered by the sibling WalkMode.tsx
 * wrapper) — this hook only owns translation: it reads key state, proposes
 * a next XZ position each frame from the camera's current facing, and
 * hands that proposal to resolveWalkPosition() before ever touching
 * camera.position, so the walker can never clip through scene/Room.tsx's
 * walls.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useFacilityStore } from "../store/facilityStore";
import { resolveWalkPosition, positionCollides } from "./collision";

/** Eye height while walking, in meters. */
export const WALK_EYE_HEIGHT = 1.7;
/** Casual walking pace, in meters/second. */
const WALK_SPEED = 4;
/** Half-width of the walker's collision capsule, in meters. */
const PLAYER_RADIUS = 0.35;
/** How far ahead of the walker the derived "look at" pose target sits. */
const LOOK_AHEAD_DISTANCE = 5;
/**
 * Per-frame delta cap, in seconds. Collision here is discrete (destination-
 * point-only, no swept path) — an unclamped delta after a tab-backgrounded
 * spike or GC pause could produce a step bigger than an interior wall's
 * 0.2m thickness, tunneling straight through. Capping the effective delta
 * bounds a single step to WALK_SPEED * MAX_DELTA = 0.2m, comfortably inside
 * the wall's full collision capsule width, making tunneling impractical
 * without needing full swept collision.
 */
const MAX_DELTA = 0.05;
/** Open, wall-clear fallback spawn point (inside the production floor) used when there's no resumable pose. */
const DEFAULT_SPAWN: [number, number, number] = [0, WALK_EYE_HEIGHT, 5];

const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

interface KeyState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
}

function useKeyState(): MutableRefObject<KeyState> {
  const keys = useRef<KeyState>({ forward: false, backward: false, left: false, right: false });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!MOVE_KEYS.has(e.code)) return;
      e.preventDefault();
      switch (e.code) {
        case "KeyW": case "ArrowUp": keys.current.forward = true; break;
        case "KeyS": case "ArrowDown": keys.current.backward = true; break;
        case "KeyA": case "ArrowLeft": keys.current.left = true; break;
        case "KeyD": case "ArrowRight": keys.current.right = true; break;
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (!MOVE_KEYS.has(e.code)) return;
      switch (e.code) {
        case "KeyW": case "ArrowUp": keys.current.forward = false; break;
        case "KeyS": case "ArrowDown": keys.current.backward = false; break;
        case "KeyA": case "ArrowLeft": keys.current.left = false; break;
        case "KeyD": case "ArrowRight": keys.current.right = false; break;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, []);

  return keys;
}

/**
 * Drives WASD translation for the active camera. `targetRef` is the shared
 * "current look-at point" ref CameraRig.tsx uses to capture `lastPose` on
 * mode switch — this hook keeps it updated every frame so switching away
 * from walk mode resumes sensibly.
 */
export function useWalkControls(targetRef: MutableRefObject<THREE.Vector3>): void {
  const { camera } = useThree();
  const keys = useKeyState();
  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());
  const up = useRef(new THREE.Vector3(0, 1, 0));

  // One-time resume-or-spawn on entering walk mode. Read non-reactively —
  // this should run once per mount, not re-run on unrelated store writes.
  // A resumed pose can come from Orbit (unconstrained free camera) or Focus
  // (a fixed offset from a device that may sit right against a wall for
  // perimeter-mounted devices) — validate it before ever applying it, or a
  // walker can spawn stuck inside geometry with every outward move also
  // colliding on that axis.
  useEffect(() => {
    const lastPose = useFacilityStore.getState().lastPose;
    const resumed = lastPose?.position;
    const spawn = resumed && !positionCollides(resumed[0], resumed[2], PLAYER_RADIUS)
      ? resumed
      : DEFAULT_SPAWN;
    camera.position.set(spawn[0], WALK_EYE_HEIGHT, spawn[2]);
  }, [camera]);

  useFrame((_state, rawDelta) => {
    const delta = Math.min(rawDelta, MAX_DELTA);
    // Flatten the camera's facing to the ground plane so pitch doesn't
    // slow/speed horizontal movement or let the walker fly.
    camera.getWorldDirection(forward.current);
    forward.current.y = 0;
    if (forward.current.lengthSq() > 0) forward.current.normalize();
    right.current.crossVectors(forward.current, up.current).normalize();

    const k = keys.current;
    const moveX = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    const moveZ = (k.forward ? 1 : 0) - (k.backward ? 1 : 0);
    if (moveX === 0 && moveZ === 0) {
      // Still keep the look-at target fresh even when standing still, so a
      // pure look-around-then-switch-mode still captures a sensible pose.
      targetRef.current.copy(camera.position).addScaledVector(forward.current, LOOK_AHEAD_DISTANCE);
      return;
    }

    const inputLen = Math.hypot(moveX, moveZ) || 1;
    const step = (WALK_SPEED * delta) / inputLen;

    const proposedX = camera.position.x + (forward.current.x * moveZ + right.current.x * moveX) * step;
    const proposedZ = camera.position.z + (forward.current.z * moveZ + right.current.z * moveX) * step;

    const [x, y, z] = resolveWalkPosition(
      camera.position,
      [proposedX, WALK_EYE_HEIGHT, proposedZ],
      PLAYER_RADIUS,
    );
    camera.position.set(x, y, z);

    targetRef.current.copy(camera.position).addScaledVector(forward.current, LOOK_AHEAD_DISTANCE);
  });
}
