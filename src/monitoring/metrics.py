"""
Δt instrumentation for end-to-end pipeline latency measurement.

Δt1  MQTT receive → on_message fired
Δt2  InfluxDB window query complete
Δt3  LSTM inference complete
Δt4  XGBoost inference complete
Δt5  Ditto REST API call complete
Δt6  Alert written to InfluxDB
Δt7  SHAP values written to InfluxDB (async, may arrive after Δt6)
Δt8  Grafana panel refresh (1s fixed; config-only, not measured here)

Usage:
    span = PipelineSpan()
    span.mark("t1_mqtt")
    ...
    span.mark("t5_ditto")
    row = span.to_dict()         # all Δt values in milliseconds
    span.log()                   # pretty-print to loguru
"""

import time
from dataclasses import dataclass, field
from typing import Optional
from loguru import logger


_CHECKPOINTS = [
    "t0_start",
    "t1_mqtt",
    "t2_influx_query",
    "t3_lstm",
    "t4_xgboost",
    "t5_ditto",
    "t6_alert_write",
    "t7_shap_write",
]

_DELTA_LABELS = {
    "delta_t1_ms": ("t0_start",       "t1_mqtt"),
    "delta_t2_ms": ("t1_mqtt",        "t2_influx_query"),
    "delta_t3_ms": ("t2_influx_query","t3_lstm"),
    "delta_t4_ms": ("t3_lstm",        "t4_xgboost"),
    "delta_t5_ms": ("t4_xgboost",     "t5_ditto"),
    "delta_t6_ms": ("t5_ditto",       "t6_alert_write"),
    "delta_t7_ms": ("t6_alert_write", "t7_shap_write"),
    "total_ms":    ("t0_start",       "t5_ditto"),      # detection decision latency (t0→t5)
}


@dataclass
class PipelineSpan:
    _times: dict = field(default_factory=dict)

    def start(self) -> "PipelineSpan":
        self._times["t0_start"] = time.perf_counter()
        return self

    def mark(self, checkpoint: str) -> None:
        self._times[checkpoint] = time.perf_counter()

    def _ms(self, a: str, b: str) -> Optional[float]:
        ta = self._times.get(a)
        tb = self._times.get(b)
        if ta is None or tb is None:
            return None
        return (tb - ta) * 1000.0

    def to_dict(self) -> dict:
        return {
            label: self._ms(a, b)
            for label, (a, b) in _DELTA_LABELS.items()
        }

    def log(self) -> None:
        d = self.to_dict()
        logger.debug(
            "Pipeline latency  "
            + "  ".join(
                f"{k}={v:.1f}ms" for k, v in d.items() if v is not None
            )
        )


class LatencyAccumulator:
    """
    Collect PipelineSpan results across many samples; report statistics.
    Used by benchmark_latency.py.
    """

    def __init__(self) -> None:
        self._rows: list[dict] = []

    def add(self, span: PipelineSpan) -> None:
        self._rows.append(span.to_dict())

    def report(self) -> dict:
        import numpy as np

        if not self._rows:
            return {}

        keys = [k for k in self._rows[0] if self._rows[0][k] is not None]
        stats = {}
        for k in keys:
            vals = [r[k] for r in self._rows if r.get(k) is not None]
            if not vals:
                continue
            arr = np.array(vals)
            stats[k] = {
                "n":      len(arr),
                "min":    float(arr.min()),
                "median": float(np.median(arr)),
                "p95":    float(np.percentile(arr, 95)),
                "p99":    float(np.percentile(arr, 99)),
                "max":    float(arr.max()),
            }
        return stats

    def print_report(self) -> None:
        stats = self.report()
        header = f"{'metric':<18} {'n':>6} {'min':>8} {'median':>8} {'P95':>8} {'P99':>8} {'max':>8}"
        logger.info(header)
        logger.info("─" * len(header))
        for k, s in stats.items():
            logger.info(
                f"{k:<18} {s['n']:>6} {s['min']:>8.1f} "
                f"{s['median']:>8.1f} {s['p95']:>8.1f} {s['p99']:>8.1f} {s['max']:>8.1f}"
            )
        p95_total = stats.get("total_ms", {}).get("p95")
        p99_total = stats.get("total_ms", {}).get("p99")
        if p95_total is not None:
            status = "✓ PASS" if p95_total < 1000 else "✗ FAIL"
            logger.info(
                f"\nTotal pipeline P95 = {p95_total:.1f}ms  P99 = {p99_total:.1f}ms  "
                f"{status} (target <1000ms)"
            )
