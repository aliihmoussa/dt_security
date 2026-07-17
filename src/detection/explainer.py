"""
Async SHAP explainability module.

- Runs shap.TreeExplainer in a background thread; never blocks the response path.
- Budget: SHAP_TIMEOUT_MS (100ms). If exceeded, falls back to XGBoost gain-based
  feature importance.
- Writes 3 separate InfluxDB Points per alert (one per rank) using a tall schema:
    Tags : device_id, attack_type, rank ("1"/"2"/"3"), feature_name, direction
    Fields: shap_val (signed), shap_absval, shap_pct (signed %), shap_abspct (unsigned %),
            confidence
  This schema lets Grafana build a bar gauge with per-bar direction coloring
  from a single Flux query (no pivot/merge hacks).

Usage (from detector.py):
    explainer = AsyncExplainer(xgb_model, feature_names, influx_writer)
    explainer.explain_async(row_1x83, device_id, attack_type, confidence, alert_timestamp)
"""

import time
import threading
import numpy as np
from typing import Optional
from datetime import datetime, timezone
from loguru import logger

from config.settings import (
    SHAP_TIMEOUT_MS, INFLUX_MEASUREMENT_SHAP, FEATURE_AUDIT_PATH,
    INFLUX_BUCKET, INFLUX_ORG,
)

# ── Human-readable feature labels ─────────────────────────────────────────────

_FEATURE_LABELS: dict[str, str] = {
    # Network volume
    "network_packets_all_count":        "Total packet volume",
    "network_packets_src_count":        "Source packet volume",
    "network_packets_dst_count":        "Destination packet volume",
    "network_bytes_all_count":          "Total data volume (bytes)",
    "network_bytes_src_count":          "Source data volume (bytes)",
    "network_bytes_dst_count":          "Destination data volume (bytes)",
    # Flow metrics
    "network_flows_all_count":          "Active flow count",
    "network_flows_src_count":          "Outbound flow count",
    "network_flows_dst_count":          "Inbound flow count",
    # TCP / flag behaviour
    "network_tcp-flags_std_deviation":  "TCP flag variability",
    "network_tcp-flags_count":          "TCP flag count",
    # Unique endpoints
    "network_ips_all_count":            "Unique IP addresses",
    "network_ips_src_count":            "Unique source IPs",
    "network_ips_dst_count":            "Unique destination IPs",
    # Port indicators
    "feat_port_mqtt_1883":              "MQTT port (1883) active",
    "feat_port_http_80":                "HTTP port (80) active",
    "feat_port_https_443":              "HTTPS port (443) active",
    "feat_port_ssh_22":                 "SSH port (22) active",
    "feat_port_telnet_23":              "Telnet port (23) active",
    # Protocol indicators
    "feat_proto_tcp":                   "TCP protocol present",
    "feat_proto_icmp":                  "ICMP protocol present",
    "feat_proto_mqtt":                  "MQTT protocol present",
    "feat_proto_arp":                   "ARP protocol present",
    # Sensor log metrics
    "log_data-ranges_std_deviation":    "Sensor reading variability",
    "log_data-ranges_avg":              "Average sensor reading",
    "log_data-ranges_max":              "Peak sensor reading",
    "log_data-ranges_min":              "Min sensor reading",
    "log_messages_count":               "Log message count",
    "log_data-types_count":             "Data type diversity",
    "log_interval-messages":            "Message inter-arrival",
    # Sensor type
    "feat_sensor_numeric":              "Numeric sensor active",
    "feat_sensor_array":                "Array sensor active",
    "feat_sensor_string":               "String sensor active",
}


def _human_label(feature_name: str) -> str:
    if feature_name in _FEATURE_LABELS:
        return _FEATURE_LABELS[feature_name]
    return feature_name.replace("_", " ").replace("-", " ").title()


# ── Main explainer ─────────────────────────────────────────────────────────────

class AsyncExplainer:

    def __init__(self, xgb_model, feature_names: list[str], influx_write_api) -> None:
        self._model          = xgb_model
        self._features       = feature_names
        self._influx         = influx_write_api
        self._shap_explainer = None   # lazy init — first call builds it

    def _get_shap_explainer(self):
        if self._shap_explainer is None:
            import shap
            try:
                self._shap_explainer = shap.TreeExplainer(
                    self._model,
                    feature_perturbation="interventional",
                )
            except Exception as e:
                logger.warning(f"SHAP TreeExplainer init failed: {e}. Using gain fallback always.")
        return self._shap_explainer

    def _shap_top3(self, row: np.ndarray) -> Optional[list[tuple[str, float]]]:
        """
        Compute SHAP values for a single row (1, F).
        Returns top-3 [(feature_name, signed_shap_value), ...] or None on timeout/error.
        """
        explainer = self._get_shap_explainer()
        if explainer is None:
            return None

        result: list = []
        error: list  = []

        def _worker():
            try:
                import shap
                vals = explainer.shap_values(row)
                # SHAP's multi-class output shape varies by version: list of
                # (1,F) arrays (one per class, older convention), a single
                # (1,F) array (binary/regression), or a single (1,F,C) array
                # (newer convention — this is what this shap version actually
                # returns for this 8-class model). All three must be reduced
                # to a single (1,F) array before ranking features, selecting
                # the class with the largest total |SHAP| as a proxy for "the
                # predicted class" (matches the original list-based heuristic).
                if isinstance(vals, list):
                    vals = vals[int(np.argmax([np.abs(v).sum() for v in vals]))]
                elif vals.ndim == 3:
                    class_idx = int(np.argmax(np.abs(vals[0]).sum(axis=0)))
                    vals = vals[:, :, class_idx]
                flat = np.abs(vals[0]) if vals.ndim == 2 else np.abs(vals)
                top3_idx = flat.argsort()[::-1][:3]
                result.extend([
                    (self._features[int(i)], float(vals[0, i] if vals.ndim == 2 else vals[i]))
                    for i in top3_idx
                ])
            except Exception as e:
                error.append(str(e))

        t = threading.Thread(target=_worker, daemon=True)
        t.start()
        t.join(timeout=SHAP_TIMEOUT_MS / 1000.0)

        if t.is_alive():
            logger.debug("SHAP timed out — using gain fallback")
            return None
        if error:
            logger.debug(f"SHAP error: {error[0]} — using gain fallback")
            return None
        return result if result else None

    def _gain_top3(self) -> list[tuple[str, float]]:
        """Fallback: XGBoost gain-based feature importance, top 3 (all positive)."""
        try:
            scores = self._model.get_booster().get_score(importance_type="gain")
            sorted_feats = sorted(scores.items(), key=lambda x: x[1], reverse=True)[:3]
            result = []
            for fname, score in sorted_feats:
                if fname.startswith("f") and fname[1:].isdigit():
                    idx = int(fname[1:])
                    real_name = self._features[idx] if idx < len(self._features) else fname
                else:
                    real_name = fname
                result.append((real_name, float(score)))
            return result
        except Exception as e:
            logger.warning(f"Gain fallback also failed: {e}")
            return []

    def _write_to_influx(
        self,
        top3: list[tuple[str, float]],
        device_id: str,
        attack_type: str,
        confidence: float,
        ts: datetime,
    ) -> None:
        """
        Write 3 InfluxDB Points (one per rank) with the new tall schema.

        Tags : device_id, attack_type, rank, feature_name, direction
        Fields: shap_val, shap_absval, shap_pct (signed), shap_abspct (unsigned), confidence

        Grafana can query shap_pct (signed) with threshold coloring:
          > 0 → green (feature pushes TOWARD predicted class)
          < 0 → red   (feature pushes AWAY from predicted class)
        """
        from influxdb_client import Point

        total_absval = sum(abs(v) for _, v in top3) or 1.0

        points = []
        for rank, (feat_name, shap_val) in enumerate(top3, 1):
            absval    = abs(shap_val)
            pct_signed   = round(shap_val  / total_absval * 100, 1)   # signed  e.g. +71.0 / -42.2
            pct_unsigned = round(absval    / total_absval * 100, 1)   # always positive
            direction = "positive" if shap_val >= 0 else "negative"

            p = (
                Point(INFLUX_MEASUREMENT_SHAP)
                .tag("device_id",    device_id)
                .tag("attack_type",  attack_type)
                .tag("rank",         str(rank))
                .tag("feature_name", feat_name)
                .tag("direction",    direction)
                .field("shap_val",    round(shap_val, 4))
                .field("shap_absval", round(absval, 4))
                .field("shap_pct",    pct_signed)      # signed % for Grafana threshold coloring
                .field("shap_abspct", pct_unsigned)    # unsigned % for bar magnitude
                .field("confidence",  round(confidence, 4))
                .time(ts)
            )
            points.append(p)

            logger.debug(
                f"  rank={rank} {feat_name} shap={shap_val:+.3f} "
                f"({pct_signed:+.1f}%) direction={direction}"
            )

        try:
            self._influx.write(bucket=INFLUX_BUCKET, org=INFLUX_ORG, record=points)
        except Exception as e:
            logger.warning(f"SHAP InfluxDB write failed: {e}")

    def explain_async(
        self,
        row: np.ndarray,
        device_id: str,
        attack_type: str,
        confidence: float = 0.0,
        alert_ts: Optional[datetime] = None,
    ) -> None:
        """
        Launch SHAP explanation in background thread.
        Returns immediately; InfluxDB write happens asynchronously.
        """
        ts = alert_ts or datetime.now(timezone.utc)

        def _task():
            t0         = time.perf_counter()
            top3       = self._shap_top3(row)
            elapsed_ms = (time.perf_counter() - t0) * 1000

            if top3 is None:
                top3 = self._gain_top3()
                logger.debug(f"SHAP fallback used ({elapsed_ms:.1f}ms)")
            else:
                logger.debug(f"SHAP completed in {elapsed_ms:.1f}ms")

            if top3:
                self._write_to_influx(top3, device_id, attack_type, confidence, ts)

        threading.Thread(target=_task, daemon=True).start()
