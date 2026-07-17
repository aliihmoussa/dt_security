/**
 * Physical housing geometry per device category — shape only, deliberately
 * NOT status-colored (RealDeviceMount.tsx's caller applies
 * colorFor(deriveDisplayStatus(...)) to a separate status indicator, same
 * split DeviceNode.tsx makes between its main mesh and its criticality
 * ring). Written with React.createElement instead of JSX so this stays a
 * plain .ts module (TypeScript rejects JSX syntax in .ts files). Each shape
 * is a small self-contained group of primitives kept under ~0.3m so it
 * reads as a wall-mounted fixture, not a room-scale prop.
 */
import { createElement } from "react";
import { DeviceCategory } from "../../../types";

const HOUSING = "#334155"; // slate-700 — main casing
const HOUSING_DARK = "#1b2432"; // near slate-800 — recessed/trim parts
const ACCENT = "#0b1220"; // near-black — lens/glass/socket faces
const UNIDENTIFIED_OUTLINE = "#64748b"; // slate-500 wireframe

// Small dome/angled housing with a protruding lens — reads as a wall/
// ceiling-mounted security camera.
function cameraHousing() {
  return createElement(
    "group",
    null,
    createElement(
      "mesh",
      { castShadow: true },
      createElement("boxGeometry", { args: [0.12, 0.08, 0.08] }),
      createElement("meshStandardMaterial", { color: HOUSING, roughness: 0.5, metalness: 0.4 })
    ),
    createElement(
      "mesh",
      { position: [0, 0.02, 0.05], rotation: [Math.PI / 2, 0, 0] },
      createElement("sphereGeometry", { args: [0.07, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2] }),
      createElement("meshStandardMaterial", { color: HOUSING_DARK, roughness: 0.3, metalness: 0.5 })
    ),
    createElement(
      "mesh",
      { position: [0, 0.02, 0.11], rotation: [Math.PI / 2, 0, 0] },
      createElement("cylinderGeometry", { args: [0.03, 0.035, 0.03, 16] }),
      createElement("meshStandardMaterial", { color: ACCENT, roughness: 0.1, metalness: 0.8 })
    )
  );
}

// Small rack/box unit with horizontal port slits — reads as a router/
// switch/broker enclosure.
function networkInfraHousing() {
  return createElement(
    "group",
    null,
    createElement(
      "mesh",
      { castShadow: true },
      createElement("boxGeometry", { args: [0.18, 0.24, 0.1] }),
      createElement("meshStandardMaterial", { color: HOUSING_DARK, roughness: 0.6, metalness: 0.3 })
    ),
    ...[0.07, 0, -0.07].map((y) =>
      createElement(
        "mesh",
        { key: y, position: [0, y, 0.051] },
        createElement("boxGeometry", { args: [0.14, 0.02, 0.005] }),
        createElement("meshStandardMaterial", { color: HOUSING, roughness: 0.4, metalness: 0.5 })
      )
    )
  );
}

// Small flat wall-mounted box with a recessed face — reads as a smart plug.
function smartPlugHousing() {
  return createElement(
    "group",
    null,
    createElement(
      "mesh",
      { castShadow: true },
      createElement("boxGeometry", { args: [0.1, 0.14, 0.045] }),
      createElement("meshStandardMaterial", { color: HOUSING, roughness: 0.5, metalness: 0.2 })
    ),
    createElement(
      "mesh",
      { position: [0, 0, 0.026] },
      createElement("boxGeometry", { args: [0.06, 0.08, 0.006] }),
      createElement("meshStandardMaterial", { color: HOUSING_DARK, roughness: 0.5, metalness: 0.2 })
    )
  );
}

// Short disc/puck with a small inset grille — reads as a wall-mounted
// environmental sensor.
function environmentalSensorHousing() {
  return createElement(
    "group",
    null,
    createElement(
      "mesh",
      { castShadow: true, rotation: [Math.PI / 2, 0, 0] },
      createElement("cylinderGeometry", { args: [0.08, 0.08, 0.035, 20] }),
      createElement("meshStandardMaterial", { color: HOUSING, roughness: 0.6, metalness: 0.15 })
    ),
    createElement(
      "mesh",
      { position: [0, 0, 0.02], rotation: [Math.PI / 2, 0, 0] },
      createElement("cylinderGeometry", { args: [0.03, 0.03, 0.006, 16] }),
      createElement("meshStandardMaterial", { color: HOUSING_DARK, roughness: 0.3, metalness: 0.4 })
    )
  );
}

// Plain semi-transparent box with a wireframe outline — deliberately reads
// as "unclassified" rather than resembling any real category's housing.
function unidentifiedHousing() {
  return createElement(
    "group",
    null,
    createElement(
      "mesh",
      null,
      createElement("boxGeometry", { args: [0.1, 0.1, 0.1] }),
      createElement("meshStandardMaterial", {
        color: HOUSING_DARK,
        roughness: 0.8,
        metalness: 0.1,
        transparent: true,
        opacity: 0.35,
      })
    ),
    createElement(
      "mesh",
      null,
      createElement("boxGeometry", { args: [0.104, 0.104, 0.104] }),
      createElement("meshBasicMaterial", { color: UNIDENTIFIED_OUTLINE, wireframe: true, toneMapped: false })
    )
  );
}

const HOUSING_BUILDERS: Record<DeviceCategory, () => JSX.Element> = {
  camera: cameraHousing,
  network_infra: networkInfraHousing,
  smart_plug: smartPlugHousing,
  environmental_sensor: environmentalSensorHousing,
  unidentified: unidentifiedHousing,
};

/** Fresh housing element tree for one device category — call once per mount. */
export function geometryForCategory(category: DeviceCategory): JSX.Element {
  return HOUSING_BUILDERS[category]();
}
