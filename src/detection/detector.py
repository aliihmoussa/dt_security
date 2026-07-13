"""
Core detection pipeline — MQTT-driven, InfluxDB-backed.

On every MQTT message from the simulator:
  Δt1  receive MQTT
  Δt2  query InfluxDB for last 30 scaled-feature rows for this device
  Δt3  LSTM MSE inference → threshold check
       (if anomaly window count < CONSECUTIVE_WINDOWS: wait for next message)
  Δt4  XGBoost 8-class inference + confidence
  Δt5  Graduated response → Ditto REST API
  Δt6  Write alert to InfluxDB
  Δt7  SHAP explanation (async, non-blocking)

Usage:
    python -m src.detection.detector
    python -m src.detection.detector --log-level DEBUG
"""

import sys
import json
import time
import threading
from pathlib import Path
from collections import defaultdict
from datetime import datetime, timezone
from typing import Optional
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from config.settings import (
    MQTT_BROKER, MQTT_PORT, MQTT_TOPIC_PREFIX,
    INFLUX_URL, INFLUX_TOKEN, INFLUX_ORG, INFLUX_BUCKET,
    INFLUX_MEASUREMENT_FEATURES, INFLUX_MEASUREMENT_ALERTS,
    INFLUX_WINDOW_LOOKBACK,
    LSTM_MODEL_PATH, THRESHOLD_PATH, XGB_FUSED_PATH,
    SCALER_PATH, LABEL_ENCODER_PATH, FEATURE_AUDIT_PATH,
    WINDOW_SIZE, CONSECUTIVE_WINDOWS, CONFIDENCE_THRESHOLD,
    ALERT_COOLDOWN_SECONDS,
    DITTO_NAMESPACE, DITTO_URL, DITTO_USER, DITTO_PASSWORD, DITTO_TIMEOUT,
    LOG_LEVEL,
)
from src.detection.response    import ResponseEngine
from src.detection.explainer   import AsyncExplainer
from src.detection.model_loader import load_lstm_ae
from src.monitoring.metrics    import PipelineSpan, LatencyAccumulator

import numpy as np
import joblib
import paho.mqtt.client as mqtt
import requests
from influxdb_client import InfluxDBClient, Point, WritePrecision
from influxdb_client.client.write_api import SYNCHRONOUS


# ── Startup checks ─────────────────────────────────────────────────────────────

def _check_required_files() -> bool:
    required = {
        "LSTM model":     LSTM_MODEL_PATH,
        "threshold":      THRESHOLD_PATH,
        "XGBoost model":  XGB_FUSED_PATH,
        "scaler":         SCALER_PATH,
        "label encoder":  LABEL_ENCODER_PATH,
        "feature audit":  FEATURE_AUDIT_PATH,
    }
    ok = True
    for name, path in required.items():
        if path.exists():
            logger.info(f"  ✓ {name}: {path}")
        else:
            logger.error(f"  ✗ {name} MISSING: {path}")
            ok = False
    return ok


# ── InfluxDB window query ──────────────────────────────────────────────────────

_INFLUX_QUERY_TEMPLATE = """
from(bucket: "{bucket}")
  |> range(start: {lookback})
  |> filter(fn: (r) => r._measurement == "{measurement}" and r.device_id == "{device_id}")
  |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
  |> group()
  |> sort(columns: ["_time"], desc: false)
  |> tail(n: {n})
"""


def _query_window(
    query_api,
    device_id: str,
    feature_names: list[str],
    n: int = WINDOW_SIZE,
) -> Optional[np.ndarray]:
    """
    Return numpy array of shape (n, 83) or None if < n rows available.
    """
    flux = _INFLUX_QUERY_TEMPLATE.format(
        bucket=INFLUX_BUCKET,
        lookback=INFLUX_WINDOW_LOOKBACK,
        measurement=INFLUX_MEASUREMENT_FEATURES,
        device_id=device_id,
        n=n,
    )
    try:
        tables = query_api.query(flux, org=INFLUX_ORG)
        rows = []
        for table in tables:
            for record in table.records:
                row = [record.values.get(f, 0.0) or 0.0 for f in feature_names]
                rows.append(row)
        if len(rows) < n:
            return None
        return np.array(rows[-n:], dtype="float32")
    except Exception as e:
        logger.debug(f"InfluxDB query error ({device_id}): {e}")
        return None


# ── LSTM MSE ───────────────────────────────────────────────────────────────────

def _compute_mse(model, window: np.ndarray) -> float:
    inp  = window.reshape(1, WINDOW_SIZE, -1).astype("float32")
    rec  = model.predict(inp, verbose=0)
    return float(np.mean((inp - rec) ** 2))


# ── Alert writer ───────────────────────────────────────────────────────────────

def _write_alert(
    write_api,
    device_id: str,
    attack_type: str,
    confidence: float,
    mse: float,
    action: str,
    tier: str,
    score: float,
    span: PipelineSpan,
    ts: datetime,
) -> None:
    d = span.to_dict()
    try:
        p = (
            Point(INFLUX_MEASUREMENT_ALERTS)
            .tag("device_id",   device_id)
            .tag("attack_type", attack_type)
            .tag("action",      action)
            .tag("tier",        tier)
            .field("confidence",    round(confidence, 4))
            .field("mse",           round(mse, 6))
            .field("topsis_score",  round(score, 4))
            .field("total_ms",    d.get("total_ms") or 0.0)
            .field("delta_t2_ms", d.get("delta_t2_ms") or 0.0)
            .field("delta_t3_ms", d.get("delta_t3_ms") or 0.0)
            .field("delta_t4_ms", d.get("delta_t4_ms") or 0.0)
            .field("delta_t5_ms", d.get("delta_t5_ms") or 0.0)
            .time(ts, WritePrecision.NS)
        )
        write_api.write(bucket=INFLUX_BUCKET, org=INFLUX_ORG, record=p)
    except Exception as e:
        logger.warning(f"Alert write failed: {e}")


# ── Device criticality ─────────────────────────────────────────────────────────

def _get_criticality(device_id: str) -> str:
    thing_id = f"{DITTO_NAMESPACE}:{device_id}"
    url      = f"{DITTO_URL}/api/2/things/{thing_id}/attributes/criticality"
    try:
        r = requests.get(url, auth=(DITTO_USER, DITTO_PASSWORD), timeout=DITTO_TIMEOUT)
        if r.status_code == 200:
            return r.text.strip('"')
    except requests.RequestException:
        pass
    return "standard"


# ── Detector ───────────────────────────────────────────────────────────────────

class Detector:

    def __init__(self) -> None:
        logger.info("Loading models …")
        if not _check_required_files():
            logger.error(
                "One or more required files are missing. "
                "Transfer model artifacts from training machine:\n"
                "  scp user@other-machine:/path/to/models/* ./models/\n"
                "  scp user@other-machine:/path/to/data/feature_audit.json ./data/"
            )
            sys.exit(1)

        self._lstm      = load_lstm_ae(str(LSTM_MODEL_PATH))
        self._threshold = float(np.load(THRESHOLD_PATH))
        self._xgb       = joblib.load(XGB_FUSED_PATH)
        self._le        = joblib.load(LABEL_ENCODER_PATH)
        self._audit     = json.loads(FEATURE_AUDIT_PATH.read_text())
        self._features  = self._audit["all_features_ordered"]

        # InfluxDB
        self._influx   = InfluxDBClient(url=INFLUX_URL, token=INFLUX_TOKEN, org=INFLUX_ORG)
        self._query_api = self._influx.query_api()
        self._write_api = self._influx.write_api(write_options=SYNCHRONOUS)

        # Detection state per device
        self._consecutive: defaultdict[str, int] = defaultdict(int)
        self._last_alert: dict[str, datetime] = {}

        # Response + SHAP
        self._response  = ResponseEngine()
        self._explainer = AsyncExplainer(self._xgb, self._features, self._write_api)
        self._accumulator = LatencyAccumulator()

        logger.success(
            f"Loaded models. threshold={self._threshold:.4f}  "
            f"features={len(self._features)}  "
            "Waiting for messages."
        )

    def on_message(self, client, userdata, msg) -> None:
        span = PipelineSpan().start()
        span.mark("t1_mqtt")

        try:
            payload   = json.loads(msg.payload.decode())
            device_id = payload.get("device_id", msg.topic.split("/")[-1])
        except (json.JSONDecodeError, AttributeError) as e:
            logger.debug(f"Bad payload: {e}")
            return

        # Δt2: query InfluxDB for 30-row scaled window
        window = _query_window(self._query_api, device_id, self._features)
        span.mark("t2_influx_query")

        if window is None:
            logger.info(f"[{device_id}] Buffer filling ({WINDOW_SIZE} rows needed)")
            return

        # Δt3: LSTM MSE
        mse = _compute_mse(self._lstm, window)
        span.mark("t3_lstm")

        if mse < self._threshold:
            self._consecutive[device_id] = 0
            logger.info(f"[{device_id}] MSE={mse:.4f} < threshold — benign")
            return

        self._consecutive[device_id] += 1
        logger.warning(
            f"[{device_id}] MSE={mse:.4f} > threshold — "
            f"anomaly window {self._consecutive[device_id]}/{CONSECUTIVE_WINDOWS}"
        )

        if self._consecutive[device_id] < CONSECUTIVE_WINDOWS:
            return

        # ── ANOMALY CONFIRMED ──────────────────────────────────────────────────
        self._consecutive[device_id] = 0
        ts_now = datetime.now(timezone.utc)
        last_alert = self._last_alert.get(device_id)
        if last_alert is not None and (ts_now - last_alert).total_seconds() < ALERT_COOLDOWN_SECONDS:
            logger.debug(f"[{device_id}] alert suppressed (cooldown {ALERT_COOLDOWN_SECONDS}s)")
            return
        self._last_alert[device_id] = ts_now

        row       = window[-1:].reshape(1, -1)           # most recent row (1, 83)
        proba     = self._xgb.predict_proba(row)[0]
        pred_idx  = int(proba.argmax())
        attack_type = str(self._le.inverse_transform([pred_idx])[0])
        confidence  = float(proba[pred_idx])
        span.mark("t4_xgboost")

        logger.warning(
            f"ANOMALY CONFIRMED [{device_id}] "
            f"attack={attack_type}  conf={confidence:.3f}  mse={mse:.4f}"
        )

        # Δt5: graduated response → Ditto (TOPSIS-scored, see src/decision/engine.py)
        criticality = _get_criticality(device_id)
        result      = self._response.decide(
            device_id, attack_type, confidence, criticality, mse, self._threshold,
        )
        span.mark("t5_ditto")

        # Δt6: write alert to InfluxDB
        _write_alert(
            self._write_api, device_id, attack_type,
            confidence, mse, result.action, result.tier, result.score,
            span, ts_now,
        )
        span.mark("t6_alert_write")

        # Δt7: SHAP (async, non-blocking)
        self._explainer.explain_async(row, device_id, attack_type, confidence, ts_now)

        span.log()
        self._accumulator.add(span)

    def run(self) -> None:
        topic = f"{MQTT_TOPIC_PREFIX}/#"

        def on_connect(client, userdata, flags, rc):
            if rc == 0:
                client.subscribe(topic, qos=1)
                logger.debug(f"MQTT connected — subscribed to {topic}")
            else:
                logger.error(f"MQTT connect failed rc={rc}")

        def on_disconnect(client, userdata, rc):
            if rc != 0:
                logger.debug(f"MQTT unexpected disconnect rc={rc} — reconnecting")

        client = mqtt.Client(client_id="dt-security-detector")
        client.on_connect    = on_connect
        client.on_disconnect = on_disconnect
        client.on_message    = self.on_message
        client.reconnect_delay_set(min_delay=1, max_delay=30)
        client.connect(MQTT_BROKER, MQTT_PORT, keepalive=60)

        try:
            client.loop_forever()
        except KeyboardInterrupt:
            logger.info("Detector stopped by user.")
            self._accumulator.print_report()
        finally:
            client.disconnect()
            self._influx.close()


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--log-level", default=LOG_LEVEL)
    args = parser.parse_args()
    logger.remove()
    logger.add(sys.stderr, level=args.log_level)
    Detector().run()
