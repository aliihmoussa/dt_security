/**
 * Fixed 3D positions for the device topology — a deterministic layout, no
 * physics/force-simulation needed. Devices are arranged in concentric rings
 * (a "factory floor" grouped view reads more like a plant layout than a
 * single flat grid once there are 40+ nodes).
 */
export type Position = [number, number, number];

const RING_CAPACITY = 12; // devices per ring before starting a new, larger radius
const RING_SPACING = 3.2;
const BASE_RADIUS = 4;

export function computeLayout(deviceIds: string[]): Record<string, Position> {
  const sorted = [...deviceIds].sort();
  const layout: Record<string, Position> = {};

  let ring = 0;
  let indexInRing = 0;

  for (const id of sorted) {
    const radius = BASE_RADIUS + ring * RING_SPACING;
    const capacityThisRing = RING_CAPACITY + ring * 4; // outer rings hold more nodes
    const angle = (indexInRing / capacityThisRing) * Math.PI * 2;

    layout[id] = [
      radius * Math.cos(angle),
      0,
      radius * Math.sin(angle),
    ];

    indexInRing += 1;
    if (indexInRing >= capacityThisRing) {
      indexInRing = 0;
      ring += 1;
    }
  }

  return layout;
}
