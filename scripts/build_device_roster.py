"""
Derive the real 40-device roster for sensor_device_01..40 from the raw
DataSense CSVs and write it to config/device_roster.json.

Why this exists: config/settings.py's DATASENSE_DEVICES is a synthetic
f"sensor_device_{i:02d}" list with no link back to the dataset's actual
device identities. The raw CSVs carry a real (device_name, device_mac)
roster — 38 distinct IoT/camera/network devices (e.g. "flame-sensor",
"wisenet-camera", "mqtt-broker") — that gets discarded by every downstream
step (setup_ditto_things.py, the simulator, the dashboard). This script
recovers it with a documented, deterministic mapping (sorted by MAC address,
zipped onto sensor_device_01..38) so the dashboard can show real device
identities instead of a generic numbered list. Only 38 real identities exist
for 40 Ditto device slots — sensor_device_39/40 are left as explicit
"unidentified" placeholders rather than silently invented.

Usage:
    python scripts/build_device_roster.py
"""

import sys
import json
from pathlib import Path
import pandas as pd
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent))

from config.settings import ATTACK_CSV, BENIGN_CSV, DATASENSE_DEVICES, ROOT_DIR

ROSTER_PATH = ROOT_DIR / "config" / "device_roster.json"

# Exact device_name -> category, covering all 38 real identities in the
# dataset. A fixed lookup rather than pattern-matching: the set of names is
# small and finite, and precision matters more than cleverness here.
CATEGORY_BY_DEVICE_NAME: dict[str, str] = {
    # Cameras
    "wisenet-camera": "camera",
    "blurams-camera": "camera",
    "myq-camera":     "camera",
    "dekco-camera":   "camera",
    "yi-camera":      "camera",
    "geeni-camera":   "camera",
    # Network infrastructure
    "router":      "network_infra",
    "ap":          "network_infra",
    "edge1":       "network_infra",
    "mqtt-broker": "network_infra",
    "switch":      "network_infra",
    # Smart plugs (power a specific other device — see plug-* naming)
    "plug-cameras-geeni":         "smart_plug",
    "plug-cameras-yi":            "smart_plug",
    "plug-cameras-dekco-blurams": "smart_plug",
    "plug-all-rpb":               "smart_plug",
    "plug-all-cameras":           "smart_plug",
    "plug-motion":                "smart_plug",
    "plug-rfid":                  "smart_plug",
    "plug-mqtt":                  "smart_plug",
    "plug-proximity":             "smart_plug",
    "plug-flame":                 "smart_plug",
    "plug-edge1":                 "smart_plug",
    "plug-vibration":             "smart_plug",
    "plug-all-sensors":           "smart_plug",
    # Environmental / process sensors
    "steam-sensor":               "environmental_sensor",
    "weather-sensor":             "environmental_sensor",
    "motion-sensor":               "environmental_sensor",
    "vibration-sensor":            "environmental_sensor",
    "rfid-sensor":                  "environmental_sensor",
    "accelerometer-sensor":         "environmental_sensor",
    "ultrasonic-sensor":            "environmental_sensor",
    "flame-sensor":                 "environmental_sensor",
    "proximity-collision-sensor":   "environmental_sensor",
    "gas-sensor":                   "environmental_sensor",
    "water-sensor":                 "environmental_sensor",
    "light-sensor":                 "environmental_sensor",
    "soil-sensor":                  "environmental_sensor",
    "sound-sensor":                 "environmental_sensor",
}


def load_real_roster() -> pd.DataFrame:
    cols = ["device_name", "device_mac"]
    attack = pd.read_csv(ATTACK_CSV, usecols=cols)
    benign = pd.read_csv(BENIGN_CSV, usecols=cols)
    roster = pd.concat([attack, benign]).drop_duplicates().sort_values("device_mac")
    return roster.reset_index(drop=True)


def build_roster() -> list[dict]:
    real = load_real_roster()

    unknown = sorted(set(real["device_name"]) - set(CATEGORY_BY_DEVICE_NAME))
    if unknown:
        logger.warning(f"No category mapping for: {unknown} — will be tagged 'unknown'")

    entries = []
    for device_id, row in zip(DATASENSE_DEVICES, real.itertuples(index=False)):
        entries.append({
            "device_id":   device_id,
            "device_name": row.device_name,
            "device_mac":  row.device_mac,
            "category":    CATEGORY_BY_DEVICE_NAME.get(row.device_name, "unknown"),
        })

    # Fewer real identities (38) than Ditto device slots (40) — explicit
    # placeholders for the remainder, never a fabricated name.
    for device_id in DATASENSE_DEVICES[len(entries):]:
        entries.append({
            "device_id":   device_id,
            "device_name": None,
            "device_mac":  None,
            "category":    "unidentified",
        })

    return entries


def run() -> None:
    entries = build_roster()
    ROSTER_PATH.parent.mkdir(parents=True, exist_ok=True)
    ROSTER_PATH.write_text(json.dumps(entries, indent=2) + "\n")

    identified = sum(1 for e in entries if e["device_name"])
    logger.success(
        f"Wrote {len(entries)} entries to {ROSTER_PATH} "
        f"({identified} identified, {len(entries) - identified} unidentified)"
    )


if __name__ == "__main__":
    run()
