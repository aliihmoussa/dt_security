/**
 * Shared per-frame animation hooks for simulated equipment (Phase 4+).
 * Mirrors Topology3D/DeviceNode.tsx's imperative useFrame idiom: a ref into
 * the scene graph, a single useFrame callback driven by clock.elapsedTime
 * (never component state/props), so none of this ever causes a React
 * re-render on every frame.
 *
 * IMPORTANT — the "value: 0.5" default mentioned throughout this file's
 * callers: store.equipment stays {} until a later phase's SimulationDriver
 * (simulation/SimulationDriver.tsx) starts writing it. Until then,
 * EquipmentInstance.tsx substitutes a static placeholder runtime state
 * ({ value: 0.5, faulted: false }) for every instance so these hooks have
 * something to animate against right now — proving the pattern's motion
 * actually shows (shafts spinning, belts moving, tanks half-full) instead
 * of sitting dead at value 0. Once the driver exists, real per-instance
 * values flow into these exact same hooks with zero changes here: value is
 * just a number the caller passes in, these hooks don't know or care where
 * it came from.
 */
import { RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Continuous rotation around local Y, speed in radians/sec, scaled by a
 * runtime `value` in [0, 1] — value 0 means "stopped" (e.g. pump off, shaft
 * stationary), not "spinning at some baseline rate". Uses an absolute
 * clock.elapsedTime product rather than delta-accumulation so rotation
 * never drifts and value changes take effect immediately without a jump,
 * matching DeviceNode.tsx's pure-function-of-time style.
 */
export function useRotatingPart<T extends THREE.Object3D>(
  ref: RefObject<T>,
  speed: number,
  value: number
): void {
  useFrame(({ clock }) => {
    const obj = ref.current;
    if (!obj) return;
    obj.rotation.y = clock.elapsedTime * speed * value;
  });
}

/**
 * Derived (not per-frame animated) fill geometry for a tank-style liquid
 * mesh: a bottom-anchored cylinder/box that grows from the vessel floor up
 * to `value * maxHeight`. Plain computation, not a useFrame subscription —
 * fill level only changes when the store's runtime `value` changes (an
 * ordinary React re-render), not every frame, so there is nothing to
 * animate imperatively here. The caller applies the result directly to a
 * mesh's geometry height / position.
 */
export function useFillLevel(value: number, maxHeight: number): { height: number; positionY: number } {
  const clamped = Math.min(1, Math.max(0, value));
  // Never literally zero — a zero-height cylinder is degenerate geometry.
  // value 0 renders as a barely-there sliver, not a crash.
  const height = Math.max(0.001, clamped * maxHeight);
  return { height, positionY: height / 2 };
}

/**
 * Fakes belt movement without a texture (no external assets exist in this
 * repo to UV-scroll): walks a group of evenly-spaced "tread" child meshes
 * along local X, wrapping each back to the start once it exits the belt's
 * length, so the pattern reads as continuous motion. Belt length is derived
 * from however many children are actually mounted under `ref` (times
 * `segmentSpacing`), so the caller doesn't have to keep two numbers in
 * sync. value 0 freezes the pattern in its static, evenly-spaced resting
 * layout — not a crash, not motion.
 */
export function useConveyorScroll<T extends THREE.Object3D>(
  ref: RefObject<T>,
  speed: number,
  value: number,
  segmentSpacing = 0.4
): void {
  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group) return;
    const count = group.children.length;
    if (count === 0) return;
    const beltLength = count * segmentSpacing;
    const travel = clock.elapsedTime * speed * value;
    for (let i = 0; i < count; i++) {
      const base = i * segmentSpacing + travel;
      group.children[i].position.x = THREE.MathUtils.euclideanModulo(base, beltLength) - beltLength / 2;
    }
  });
}

/**
 * Sine-pulse emissive intensity for alarm/warning beacons — same
 * Math.sin(t * 10)-style sharp flash DeviceNode.tsx / RealDeviceMount.tsx
 * use for post-alert flashing, just driving a material's emissiveIntensity
 * instead of mesh scale. `active: false` holds a steady baseIntensity (no
 * pulse, no crash). Not used by Tank/Conveyor/Pump yet — built now so later
 * equipment types (boiler, electrical_panel) that DO need alarm beacons
 * have an established hook to reach for instead of reinventing this
 * per-type.
 */
export function useFlashBeacon<T extends THREE.Mesh>(
  ref: RefObject<T>,
  active: boolean,
  baseIntensity = 0.6
): void {
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!material || typeof material.emissiveIntensity !== "number") return;
    material.emissiveIntensity = active
      ? baseIntensity + Math.max(0, Math.sin(clock.elapsedTime * 10)) * 0.6
      : baseIntensity;
  });
}
