"""
DataSense CSV replay simulator — dual-write architecture.

For each row:
  Path A: raw sensor values → MQTT → Mosquitto → Eclipse Ditto Thing update
  Path B: 83 scaled features → InfluxDB (measurement: iiot_features)

Before every publish, checks Ditto device status; skips if "blocked".

Modes:
  benign   — replay only benign rows
  attack   — replay only attack rows (filterable by --attack-type)
  mixed    — 80% benign, 20% attack (random interleave)

Usage:
    python -m src.simulation.simulator benign --rows 200
    python -m src.simulation.simulator attack --attack-type ddos --rows 50
    python -m src.simulation.simulator mixed --rows 500 --speed 1.0
    python -m src.simulation.simulator benign --device sensor_device_03
"""

import sys
import json
import time
import random
import argparse
import numpy as np
import pandas as pd
from pathlib import Path
from datetime import datetime, timezone
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from config.settings import (
    ATTACK_CSV, BENIGN_CSV, SCALER_PATH, FEATURE_AUDIT_PATH,
    MQTT_BROKER, MQTT_PORT, MQTT_TOPIC_PREFIX, MQTT_QOS_TELEMETRY,
    INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET,
    INFLUX_MEASUREMENT_FEATURES,
    DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_NAMESPACE, DITTO_TIMEOUT,
    REPLAY_SPEEDS, DATASENSE_DEVICES, LOG_LEVEL,
)
from src.preprocessing.features import engineer_all

import joblib
import paho.mqtt.client as mqtt
import requests
from influxdb_client import InfluxDBClient, Point, WritePrecision
from influxdb_client.client.write_api import SYNCHRONOUS

# ── Constants ──────────────────────────────────────────────────────────────────
_RAW_SENSOR_COLS = [
    "log_data-ranges_avg",
    "log_data-ranges_max",
    "log_data-ranges_min",
    "log_data-ranges_std_deviation",
    "log_data-types_count",
    "log_interval-messages",
    "log_messages_count",
]

_DITTO_AUTH    = (DITTO_USER, DITTO_PASSWORD)
_DITTO_HEADERS = {"Content-Type": "application/json"}


# ── Ditto helpers ──────────────────────────────────────────────────────────────

def _get_network_props(device_id: str) -> dict:
    """Return the full network feature properties dict from Ditto.

    Used to read both `status` (block check) and `mqtt_qos` (dynamic QoS
    adaptation) in a single HTTP call per row instead of two separate calls.
    """
    thing_id = f"{DITTO_NAMESPACE}:{device_id}"
    url      = f"{DITTO_URL}/api/2/things/{thing_id}/features/network/properties"
    try:
        r = requests.get(url, auth=_DITTO_AUTH, timeout=DITTO_TIMEOUT)
        if r.status_code == 200:
            return r.json()
    except requests.RequestException:
        pass
    return {"status": "active", "mqtt_qos": MQTT_QOS_TELEMETRY}


def _update_ditto_sensors(device_id: str, row: pd.Series) -> None:
    thing_id = f"{DITTO_NAMESPACE}:{device_id}"
    url      = f"{DITTO_URL}/api/2/things/{thing_id}/features/sensors/properties"
    props    = {
        col.replace("log_data-ranges_", "ranges_")
           .replace("log_data-types_", "types_")
           .replace("log_interval-", "interval_")
           .replace("log_messages_count", "messages_count"): (
            float(row[col]) if pd.notna(row[col]) else None
        )
        for col in _RAW_SENSOR_COLS if col in row.index
    }
    try:
        requests.put(
            url, auth=_DITTO_AUTH, headers=_DITTO_HEADERS,
            json=props, timeout=DITTO_TIMEOUT,
        )
    except requests.RequestException as e:
        logger.debug(f"Ditto sensor update failed ({device_id}): {e}")


# ── MQTT ───────────────────────────────────────────────────────────────────────

def _build_mqtt_payload(row: pd.Series) -> str:
    payload = {col: (float(row[col]) if pd.notna(row[col]) else None)
               for col in _RAW_SENSOR_COLS if col in row.index}
    payload["device_id"] = row.get("device_name", "unknown")
    payload["ts"]        = datetime.now(timezone.utc).isoformat()
    return json.dumps(payload)


def _connect_mqtt() -> mqtt.Client:
    client = mqtt.Client(client_id="dt-security-simulator")
    client.connect(MQTT_BROKER, MQTT_PORT, keepalive=60)
    client.loop_start()
    return client


# ── InfluxDB ───────────────────────────────────────────────────────────────────

def _build_influx_point(
    device_id: str,
    scaled_row: np.ndarray,
    feature_names: list[str],
    ts: datetime,
    label: str,
) -> Point:
    p = (
        Point(INFLUX_MEASUREMENT_FEATURES)
        .tag("device_id", device_id)
        .tag("label", label)
        .time(ts, WritePrecision.NS)
    )
    for name, val in zip(feature_names, scaled_row):
        p = p.field(name, float(val))
    return p


# ── Data loading ───────────────────────────────────────────────────────────────

def _load_data(mode: str, attack_type: str | None) -> pd.DataFrame:
    dfs = []
    if mode in ("benign", "mixed"):
        assert BENIGN_CSV.exists(), f"Missing {BENIGN_CSV}"
        dfs.append(pd.read_csv(BENIGN_CSV, low_memory=False))
    if mode in ("attack", "mixed"):
        assert ATTACK_CSV.exists(), f"Missing {ATTACK_CSV}"
        df_a = pd.read_csv(ATTACK_CSV, low_memory=False)
        if attack_type:
            df_a = df_a[df_a["label2"].str.lower() == attack_type.lower()]
            if df_a.empty:
                raise ValueError(
                    f"No rows found for attack_type='{attack_type}'. "
                    f"Available: {pd.read_csv(ATTACK_CSV)['label2'].unique().tolist()}"
                )
        dfs.append(df_a)

    df = pd.concat(dfs, ignore_index=True)
    if mode == "mixed":
        benign_mask = df["label1"] == "benign"
        n_attack    = int(len(df) * 0.20)
        n_benign    = len(df) - n_attack
        df = pd.concat([
            df[benign_mask].sample(n=min(n_benign, benign_mask.sum()), random_state=42),
            df[~benign_mask].sample(n=min(n_attack, (~benign_mask).sum()), random_state=42),
        ]).sample(frac=1, random_state=42).reset_index(drop=True)

    return df


# ── Main replay loop ───────────────────────────────────────────────────────────

def run(
    mode: str,
    attack_type: str | None = None,
    rows: int | None = None,
    speed: float = REPLAY_SPEEDS["1s"],
    device: str | None = None,
) -> None:
    logger.info(f"Starting simulator | mode={mode} attack_type={attack_type} rows={rows} speed={speed}")

    # Load and check required files
    assert SCALER_PATH.exists(),        f"Missing {SCALER_PATH} — transfer from training machine"
    assert FEATURE_AUDIT_PATH.exists(), f"Missing {FEATURE_AUDIT_PATH}"

    scaler        = joblib.load(SCALER_PATH)
    audit         = json.loads(FEATURE_AUDIT_PATH.read_text())
    feature_names = audit["all_features_ordered"]   # 83 names in correct order

    df = _load_data(mode, attack_type)
    if rows:
        df = df.head(rows)
    if device:
        df = df.assign(device_name=device)
    elif "device_name" not in df.columns:
        df["device_name"] = "sensor_device_01"

    logger.info(f"Loaded {len(df)} rows")

    # Engineer features for Path B
    df_eng = engineer_all(df.copy())

    # Build scaled feature matrix (Path B)
    X_raw = df_eng[feature_names].replace([np.inf, -np.inf], np.nan)
    X_raw = X_raw.fillna(X_raw.median(numeric_only=True))
    X_scaled = scaler.transform(X_raw.values.astype("float32"))

    # Connect services
    mqtt_client = _connect_mqtt()
    influx = InfluxDBClient(url=INFLUX_URL, token=INFLUX_TOKEN, org=INFLUX_ORG)
    write_api = influx.write_api(write_options=SYNCHRONOUS)

    published = 0
    skipped   = 0

    for idx, (_, row) in enumerate(df.iterrows()):
        device_id = str(row.get("device_name", "sensor_device_01")).strip().lower().replace(" ", "_")
        label     = str(row.get("label2", "benign"))

        # Pre-publish: read status + adapted QoS from Ditto (single call)
        net    = _get_network_props(device_id)
        status = net.get("status", "active")
        if status == "blocked":
            logger.info(f"[{device_id}] status=blocked — skipping publish")
            skipped += 1
            time.sleep(speed)
            continue

        # Dynamic QoS: response engine writes mqtt_qos=2 for active attacks
        qos = int(net.get("mqtt_qos", MQTT_QOS_TELEMETRY))

        ts = datetime.now(timezone.utc)

        # Path A: raw sensor values → MQTT (QoS adapts to threat level)
        mqtt_payload = _build_mqtt_payload(row)
        topic        = f"{MQTT_TOPIC_PREFIX}/{device_id}"
        mqtt_client.publish(topic, mqtt_payload, qos=qos)

        # Path A: update Ditto Thing sensors feature
        _update_ditto_sensors(device_id, row)

        # Path B: scaled 83 features → InfluxDB
        scaled_row = X_scaled[idx]
        point      = _build_influx_point(device_id, scaled_row, feature_names, ts, label)
        write_api.write(bucket=INFLUX_BUCKET, org=INFLUX_ORG, record=point)

        published += 1
        if published % 10 == 0:
            logger.info(f"  Published {published} rows (skipped={skipped})")

        time.sleep(speed)

    logger.success(f"Simulation complete: published={published} skipped={skipped}")
    mqtt_client.loop_stop()
    mqtt_client.disconnect()
    influx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="DataSense replay simulator")
    parser.add_argument("mode", choices=["benign", "attack", "mixed"])
    parser.add_argument("--attack-type", type=str, default=None,
                        help="e.g. ddos, dos, mitm, malware, recon, web, bruteforce")
    parser.add_argument("--rows",   type=int,   default=None)
    parser.add_argument("--speed",  type=float, default=REPLAY_SPEEDS["1s"])
    parser.add_argument("--device", type=str,   default=None,
                        help="Override device_name for all rows")
    args = parser.parse_args()
    run(
        mode=args.mode,
        attack_type=args.attack_type,
        rows=args.rows,
        speed=args.speed,
        device=args.device,
    )
