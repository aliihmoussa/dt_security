"""
Create all 40 Eclipse Ditto Things for the DataSense device fleet.

Each Thing follows this structure:
    factory:sensor_device_XX
      attributes:
        criticality:  "critical" | "standard"
        device_name:  real DataSense device identity (e.g. "flame-sensor"), or
                      null for the 2 devices with no recovered identity —
                      see scripts/build_device_roster.py / config/device_roster.json
        category:     "camera" | "network_infra" | "smart_plug" |
                       "environmental_sensor" | "unidentified"
      features:
        sensors:
          properties: { ranges_avg, ranges_max, ranges_min, ranges_std_deviation,
                        types_count, interval_messages, messages_count }
        network:
          properties: { status, attack_type, confidence, mse, last_updated }

Usage:
    python scripts/setup_ditto_things.py
    python scripts/setup_ditto_things.py --delete-first
    python scripts/setup_ditto_things.py --device sensor_device_03  (single device)
"""

import sys
import json
import time
import argparse
import requests
from pathlib import Path
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent))

from config.settings import (
    DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_NAMESPACE,
    DITTO_TIMEOUT, DATASENSE_DEVICES, CRITICAL_DEVICES, ROOT_DIR,
)

AUTH   = (DITTO_USER, DITTO_PASSWORD)
HEADERS = {"Content-Type": "application/json"}

ROSTER_PATH = ROOT_DIR / "config" / "device_roster.json"


def _load_roster() -> dict[str, dict]:
    """device_id -> {device_name, category} from build_device_roster.py's output.

    Missing file/entries degrade to device_name=None, category="unidentified"
    rather than erroring — the roster is an enrichment, not a hard dependency
    for Thing creation.
    """
    if not ROSTER_PATH.exists():
        logger.warning(f"{ROSTER_PATH} not found — run scripts/build_device_roster.py first. "
                        f"Things will be created without real device identities.")
        return {}
    entries = json.loads(ROSTER_PATH.read_text())
    return {e["device_id"]: e for e in entries}


def _thing_body(device_id: str, criticality: str, roster: dict[str, dict]) -> dict:
    entry = roster.get(device_id, {})
    return {
        "attributes": {
            "device_id":   device_id,
            "criticality": criticality,
            "dataset":     "CIC-IIoT-2025-DataSense",
            "device_name": entry.get("device_name"),
            "category":    entry.get("category", "unidentified"),
        },
        "features": {
            "sensors": {
                "properties": {
                    "ranges_avg":           None,
                    "ranges_max":           None,
                    "ranges_min":           None,
                    "ranges_std_deviation": None,
                    "types_count":          None,
                    "interval_messages":    None,
                    "messages_count":       None,
                }
            },
            "network": {
                "properties": {
                    "status":        "active",   # active | rate_limited | blocked | quarantine | lock_mqtt
                    "attack_type":   None,
                    "confidence":    None,
                    "mse":           None,
                    "last_updated":  None,
                    "max_pkt_per_sec": None,
                }
            },
        },
    }


def create_thing(device_id: str, criticality: str, roster: dict[str, dict]) -> bool:
    thing_id = f"{DITTO_NAMESPACE}:{device_id}"
    url      = f"{DITTO_URL}/api/2/things/{thing_id}"
    body     = _thing_body(device_id, criticality, roster)

    try:
        r = requests.put(url, auth=AUTH, headers=HEADERS,
                         json=body, timeout=DITTO_TIMEOUT)
        if r.status_code in (200, 201, 204):
            action = "created" if r.status_code == 201 else "updated"
            logger.info(f"  ✓ {thing_id} ({criticality}) — {action}")
            return True
        else:
            logger.error(f"  ✗ {thing_id}: HTTP {r.status_code} — {r.text[:200]}")
            return False
    except requests.RequestException as e:
        logger.error(f"  ✗ {thing_id}: {e}")
        return False


def delete_thing(device_id: str) -> None:
    thing_id = f"{DITTO_NAMESPACE}:{device_id}"
    url      = f"{DITTO_URL}/api/2/things/{thing_id}"
    try:
        r = requests.delete(url, auth=AUTH, timeout=DITTO_TIMEOUT)
        if r.status_code in (200, 204, 404):
            logger.info(f"  deleted {thing_id}")
    except requests.RequestException as e:
        logger.warning(f"  delete {thing_id}: {e}")


def get_thing(device_id: str) -> dict | None:
    thing_id = f"{DITTO_NAMESPACE}:{device_id}"
    url      = f"{DITTO_URL}/api/2/things/{thing_id}"
    try:
        r = requests.get(url, auth=AUTH, timeout=DITTO_TIMEOUT)
        return r.json() if r.status_code == 200 else None
    except requests.RequestException:
        return None


def wait_for_ditto(max_wait: int = 120) -> bool:
    url = f"{DITTO_URL}/api/2/things"
    logger.info(f"Waiting for Ditto at {url} …")
    for _ in range(max_wait // 3):
        try:
            r = requests.get(url, auth=AUTH, timeout=3)
            if r.status_code == 200:
                logger.success("Ditto is up.")
                return True
        except requests.RequestException:
            pass
        time.sleep(3)
    logger.error(f"Ditto did not respond within {max_wait}s")
    return False


def run(delete_first: bool = False, device: str | None = None) -> None:
    if not wait_for_ditto():
        sys.exit(1)

    devices = [device] if device else DATASENSE_DEVICES
    roster  = _load_roster()

    if delete_first:
        logger.info("Deleting existing Things …")
        for dev in devices:
            delete_thing(dev)
        time.sleep(1)

    logger.info(f"Creating {len(devices)} Things …")
    ok = 0
    for dev in devices:
        criticality = "critical" if dev in CRITICAL_DEVICES else "standard"
        if create_thing(dev, criticality, roster):
            ok += 1

    logger.info(f"Done: {ok}/{len(devices)} Things created/updated.")

    # Quick verification
    if device:
        thing = get_thing(device)
        logger.info(f"Verification:\n{json.dumps(thing, indent=2)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--delete-first", action="store_true")
    parser.add_argument("--device", type=str, default=None,
                        help="Create only this device (e.g. sensor_device_03)")
    args = parser.parse_args()
    run(delete_first=args.delete_first, device=args.device)
