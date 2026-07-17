export type DeviceCategory = "camera" | "network_infra" | "smart_plug" | "environmental_sensor" | "unidentified";

export interface Device {
  id: string;
  thing_id: string;
  status: "active" | "blocked" | "rate_limited" | "lock_mqtt" | "quarantine";
  attack_type: string | null;
  confidence: number | null;
  criticality: "standard" | "critical";
  // Real DataSense device identity recovered from the raw dataset (see
  // scripts/build_device_roster.py) — null for the 2 of 40 devices with no
  // recovered identity, not a fabricated value.
  device_name: string | null;
  category: DeviceCategory;
}

export interface Alert {
  time: string;
  device_id: string;
  attack_type: string;
  action: string;
  confidence: number;
  mse: number;
  total_ms: number;
}

export interface ShapEntry {
  rank:        number;
  feature:     string;
  human_label: string;
  direction:   "positive" | "negative";
  attack_type: string;
  shap_abs:    number;
  shap_pct:    number;   // signed  e.g. +71.0 or -42.2
  shap_abspct: number;   // unsigned bar width
  confidence:  number;
}

export interface SimulatorConfig {
  mode: "benign" | "attack" | "mixed";
  attack_type: string;
  rows: number;
  speed: number;
  device: string;
}
