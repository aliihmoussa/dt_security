"""
Latency benchmarking: Δt1–Δt7 across 10,000 samples × 4 window sizes.

Runs the full detection pipeline offline (no MQTT, no Ditto) using saved
numpy arrays to isolate and measure each stage precisely. Δt5 uses the real
TOPSIS decision engine (ResponseEngine.resolve() — pure scoring, no network
I/O), so this large run's numbers include genuine decision-engine overhead
rather than a hardcoded sleep.

A second, separate, opt-in measurement (--with-ditto-io) exercises the real
Δt5 path against live Eclipse Ditto (criticality GET + ResponseEngine.decide()
PUT) for a small, capped sample count, gated behind a health check — this is
reported as its own number, not folded into the main run, since Ditto I/O
latency is an infrastructure characteristic, not a property of the decision
engine itself. Deliberately capped and health-gated because Ditto's
gateway/connectivity/things-search services are memory-constrained under
sustained load (see project notes) — this must never hammer a fragile cluster
with thousands of real requests.

Results are printed as a table (min/median/P95/P99/max per Δt per window
size) and saved to results/evaluation/latency_benchmark.json.

Usage:
    python scripts/benchmark_latency.py
    python scripts/benchmark_latency.py --samples 1000 --window-sizes 1 10
    python scripts/benchmark_latency.py --with-ditto-io --ditto-samples 200
"""

import sys
import json
import time
import argparse
import numpy as np
import requests
from pathlib import Path
from datetime import datetime, timezone
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent))

from config.settings import (
    DATA_PROCESSED, MODELS_DIR, RESULTS_DIR,
    LSTM_MODEL_PATH, THRESHOLD_PATH, XGB_FUSED_PATH,
    LABEL_ENCODER_PATH, FEATURE_AUDIT_PATH,
    SCALER_PATH, INFLUX_BUCKET, INFLUX_ORG,
    INFLUX_MEASUREMENT_ALERTS, INFLUX_URL, INFLUX_TOKEN,
    WINDOW_SIZE, DATASENSE_DEVICES,
    DITTO_URL, DITTO_USER, DITTO_PASSWORD,
)
from src.monitoring.metrics import PipelineSpan, LatencyAccumulator
from src.detection.response import ResponseEngine
from src.detection.detector import _get_criticality

import joblib


# Assumed seconds to collect one WINDOW_SIZE-row detection window at different
# replay speeds. The LSTM always consumes exactly WINDOW_SIZE rows (its
# architecture is fixed — Input(30,83) + RepeatVector(30), see
# src/detection/model_loader.py) — these labels only scale the simulated
# Influx query latency (Δt2), modeling that a slower replay speed means the
# same WINDOW_SIZE rows are spread over a wider wall-clock range to query.
_WINDOW_SIZES = [1, 3, 5, 10]
_BASE_QUERY_LATENCY_MS = 5.0    # calibrated from actual InfluxDB on localhost, at 1s replay


def _load_artifacts():
    logger.info("Loading model artifacts …")
    from src.detection.model_loader import load_lstm_ae
    lstm      = load_lstm_ae(str(LSTM_MODEL_PATH))
    threshold = float(np.load(THRESHOLD_PATH))
    xgb       = joblib.load(XGB_FUSED_PATH)
    le        = joblib.load(LABEL_ENCODER_PATH)
    audit     = json.loads(FEATURE_AUDIT_PATH.read_text())
    features  = audit["all_features_ordered"]
    logger.info(f"  threshold={threshold:.4f}  features={len(features)}")
    return lstm, threshold, xgb, le, features


def _simulate_influx_query(
    X: np.ndarray,
    start: int,
    window_size: int,
    mock_latency_ms: float = 5.0,
) -> np.ndarray:
    """
    Simulate InfluxDB query by slicing from numpy array.
    Adds a synthetic latency to model the network + query overhead
    (calibrated from actual InfluxDB on localhost: ~5ms median).
    """
    time.sleep(mock_latency_ms / 1000.0)
    end = start + window_size
    return X[start:end]


def _simulate_influx_write(mock_latency_ms: float = 2.0) -> None:
    """Simulate InfluxDB alert write latency."""
    time.sleep(mock_latency_ms / 1000.0)


def _ditto_health_ok() -> bool:
    """Same pattern as DittoRepository.health_check() — cheap, short-timeout probe."""
    try:
        r = requests.get(
            f"{DITTO_URL}/api/2/things",
            params={"limit": 1},
            auth=(DITTO_USER, DITTO_PASSWORD),
            timeout=3,
        )
        return r.status_code == 200
    except requests.RequestException:
        return False


def benchmark_window(
    collection_seconds: int,
    X_attack: np.ndarray,
    lstm,
    threshold: float,
    xgb,
    le,
    n_samples: int,
    response: ResponseEngine,
) -> LatencyAccumulator:
    """
    Run n_samples detection cycles, each feeding the model a fixed WINDOW_SIZE-row
    window. `collection_seconds` doesn't change the model input — it only scales
    the simulated Influx query latency, standing in for a replay speed at which
    WINDOW_SIZE rows take that many seconds of wall-clock time to accumulate.

    Δt5 calls ResponseEngine.resolve() — the real TOPSIS decision engine, pure
    scoring with no network I/O — so this measures genuine decision-engine
    overhead, not a simulated placeholder. Real Ditto I/O is measured
    separately by benchmark_ditto_io(), never here (safe to run at full
    n_samples scale).

    Returns LatencyAccumulator with all spans recorded.
    """
    acc = LatencyAccumulator()
    max_start = len(X_attack) - WINDOW_SIZE - 1
    if max_start <= 0:
        raise ValueError(f"Not enough attack rows ({len(X_attack)}) for WINDOW_SIZE={WINDOW_SIZE}")

    n_samples = min(n_samples, max_start)
    mock_latency_ms = _BASE_QUERY_LATENCY_MS * collection_seconds

    for i in range(n_samples):
        span = PipelineSpan().start()
        span.mark("t1_mqtt")              # Δt1 ~ 0 (MQTT is not simulated here)

        # Δt2: simulated InfluxDB query
        start  = i % max_start
        window = _simulate_influx_query(X_attack, start, WINDOW_SIZE, mock_latency_ms)
        span.mark("t2_influx_query")

        if len(window) < WINDOW_SIZE:
            continue

        # Δt3: LSTM MSE
        inp = window.reshape(1, WINDOW_SIZE, -1).astype("float32")
        rec = lstm.predict(inp, verbose=0)
        mse = float(np.mean((inp - rec) ** 2))
        span.mark("t3_lstm")

        # Δt4: XGBoost
        row         = window[-1:].reshape(1, -1).astype("float32")
        proba       = xgb.predict_proba(row)[0]
        pred_idx    = int(proba.argmax())
        attack_type = str(le.inverse_transform([pred_idx])[0])
        confidence  = float(proba[pred_idx])
        span.mark("t4_xgboost")

        # Δt5: real TOPSIS decision engine (no I/O) — cycle criticality like
        # evaluate_decision.py does, since both values matter for the score.
        criticality = "critical" if i % 2 == 0 else "standard"
        response.resolve(
            f"benchmark_device_{i % 40:02d}", attack_type, confidence,
            criticality, mse, threshold,
        )
        span.mark("t5_ditto")

        # Δt6: simulated InfluxDB alert write
        _simulate_influx_write()
        span.mark("t6_alert_write")

        acc.add(span)

        if (i + 1) % 500 == 0:
            logger.info(f"    {i+1}/{n_samples} samples done")

    return acc


def benchmark_ditto_io(n_samples: int, device_id: str, response: ResponseEngine) -> LatencyAccumulator:
    """
    Isolated measurement of the real Δt5 path against live Eclipse Ditto:
    _get_criticality() (real GET) followed by ResponseEngine.decide() (real
    TOPSIS scoring + real Ditto PUT) — exactly what detector.py does live.

    Uses a single fixed representative attack profile: this benchmarks I/O
    latency, not scoring behavior (already covered by the no-I/O run above),
    so the specific attack_type/confidence/mse values are illustrative, not
    swept. Deliberately capped at a small n_samples — never call this with a
    large count against a live cluster.
    """
    acc = LatencyAccumulator()
    attack_type = "recon"
    confidence  = 0.85
    mse         = 1.2
    threshold   = 1.0

    for i in range(n_samples):
        span = PipelineSpan().start()
        span.mark("t4_xgboost")   # baseline mark aligned with detector.py's Δt5 window
        criticality = _get_criticality(device_id)
        response.decide(device_id, attack_type, confidence, criticality, mse, threshold)
        span.mark("t5_ditto")
        acc.add(span)

        if (i + 1) % 50 == 0:
            logger.info(f"    ditto-io {i+1}/{n_samples} samples done")

    return acc


def run(
    n_samples: int = 10_000,
    window_sizes: list[int] = _WINDOW_SIZES,
    with_ditto_io: bool = False,
    ditto_samples: int = 200,
    ditto_device: str = DATASENSE_DEVICES[0],
) -> None:
    lstm, threshold, xgb, le, features = _load_artifacts()
    response = ResponseEngine()

    X_test    = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_test = np.load(DATA_PROCESSED / "y_mc_test.npy", allow_pickle=True)
    X_attack  = X_test[y_mc_test != "benign"].astype("float32")
    logger.info(f"Attack test rows available: {len(X_attack)}")

    all_results: dict = {}

    for ws in window_sizes:
        logger.info(f"\n── Replay speed: {ws}s to collect {WINDOW_SIZE} rows ─────────────────")
        acc = benchmark_window(ws, X_attack, lstm, threshold, xgb, le, n_samples, response)
        acc.print_report()
        all_results[f"{ws}s"] = acc.report()

    ditto_io_results: dict | None = None
    if with_ditto_io:
        logger.info(f"\n── Ditto I/O check (n={ditto_samples}, device={ditto_device}) ──────────")
        if not _ditto_health_ok():
            logger.warning(
                "Ditto health check failed (unreachable or unhealthy) — "
                "skipping live Ditto I/O measurement rather than risking "
                "further load on a possibly memory-constrained cluster."
            )
        else:
            ditto_acc = benchmark_ditto_io(ditto_samples, ditto_device, response)
            ditto_acc.print_report()
            ditto_io_results = ditto_acc.report()

    # Save JSON report
    out_dir  = RESULTS_DIR / "evaluation"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "latency_benchmark.json"
    out_path.write_text(json.dumps({
        "timestamp":    datetime.now(timezone.utc).isoformat(),
        "n_samples":    n_samples,
        "window_sizes": window_sizes,
        "results":      all_results,
        "ditto_io": {
            "requested":    with_ditto_io,
            "n_samples":    ditto_samples,
            "device":       ditto_device,
            "results":      ditto_io_results,
        },
    }, indent=2))
    logger.success(f"Results saved → {out_path}")

    # Summary table for the paper (Table 3)
    logger.info("\n── Table 3: pipeline latency (ms), no I/O — 1s window ──────────")
    header = f"{'Metric':<18} {'Avg(median)':>12} {'P95':>9} {'P99':>9}"
    logger.info(header)
    logger.info("─" * len(header))
    r = all_results.get("1s", {})
    for label, key in [
        ("Total (pipeline)", "total_ms"),
        ("LSTM", "delta_t3_ms"),
        ("XGBoost", "delta_t4_ms"),
        ("TOPSIS (no I/O)", "delta_t5_ms"),
    ]:
        s = r.get(key, {})
        if s:
            logger.info(f"{label:<18} {s['median']:>12.1f} {s['p95']:>9.1f} {s['p99']:>9.1f}")
    if ditto_io_results:
        d = ditto_io_results.get("delta_t5_ms", {})
        if d:
            logger.info(f"{'Ditto I/O (live)':<18} {d['median']:>12.1f} {d['p95']:>9.1f} {d['p99']:>9.1f}")
            pipeline_p95 = r.get("total_ms", {}).get("p95")
            pipeline_p99 = r.get("total_ms", {}).get("p99")
            if pipeline_p95 is not None:
                logger.info(
                    f"\nCombined estimate (approximate — percentiles from independently-"
                    f"sampled runs don't strictly add): "
                    f"P95≈{pipeline_p95 + d['p95']:.1f}ms  P99≈{pipeline_p99 + d['p99']:.1f}ms"
                )
    else:
        logger.info("\n(Ditto I/O not measured this run — pass --with-ditto-io to include it.)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--samples",       type=int, default=10_000)
    parser.add_argument("--window-sizes",  type=int, nargs="+", default=_WINDOW_SIZES)
    parser.add_argument("--with-ditto-io", action="store_true",
                        help="Also measure real Ditto I/O latency (health-gated, capped sample count)")
    parser.add_argument("--ditto-samples", type=int, default=200)
    parser.add_argument("--ditto-device",  type=str, default=DATASENSE_DEVICES[0])
    args = parser.parse_args()
    run(
        n_samples=args.samples,
        window_sizes=args.window_sizes,
        with_ditto_io=args.with_ditto_io,
        ditto_samples=args.ditto_samples,
        ditto_device=args.ditto_device,
    )
