import { Device } from "../../types";

export type DisplayStatus = "active" | "flagged" | "throttled" | "isolated";

const COLOR: Record<DisplayStatus, string> = {
  active:    "#34d399", // emerald-400 — benign / active
  flagged:   "#facc15", // yellow-400  — anomaly flagged (active status, but a recent alert)
  throttled: "#fbbf24", // amber-400   — rate_limited
  isolated:  "#f87171", // red-400     — blocked / quarantine / lock_mqtt
};

const LABEL: Record<DisplayStatus, string> = {
  active: "Active",
  flagged: "Anomaly flagged",
  throttled: "Throttled",
  isolated: "Isolated / blocked",
};

/**
 * Ditto's `status` field has no persisted "flagged" state distinct from
 * "active" (only active | rate_limited | blocked | quarantine | lock_mqtt),
 * and a Ditto write that omits `status` silently resets display to "active"
 * (see src/detection/response.py's _put_network_properties PUT-not-PATCH
 * note). So "flagged" is derived client-side from alert recency layered
 * over the Ditto status, rather than trusting Ditto status alone.
 */
export function deriveDisplayStatus(device: Device, hasRecentAlert: boolean): DisplayStatus {
  if (device.status === "rate_limited") return "throttled";
  if (device.status === "blocked" || device.status === "quarantine" || device.status === "lock_mqtt") {
    return "isolated";
  }
  if (hasRecentAlert) return "flagged";
  return "active";
}

export function colorFor(status: DisplayStatus): string {
  return COLOR[status];
}

export function labelFor(status: DisplayStatus): string {
  return LABEL[status];
}
