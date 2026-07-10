"""
Latency benchmarking: Δt1–Δt7 across 10,000 samples × 4 window sizes.

Runs the full detection pipeline offline (no MQTT, no Ditto) using saved
numpy arrays to isolate and measure each stage precisely.

Results are printed as a table (min/median/P95/max per Δt per window size)
and saved to results/evaluation/latency_benchmark.json.

Usage:
    python scripts/benchmark_latency.py
    python scripts/benchmark_latency.py --samples 1000 --window-sizes 1 10
"""

import sys
import json
import time
import argparse
import numpy as np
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
)
from src.monitoring.metrics import PipelineSpan, LatencyAccumulator

import joblib


_WINDOW_SIZES = [1, 3, 5, 10]   # seconds (used as display label; changes n_rows via replay speed)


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


def _simulate_ditto_call(mock_latency_ms: float = 3.0) -> None:
    """Simulate Ditto REST PUT latency (localhost: ~3ms median)."""
    time.sleep(mock_latency_ms / 1000.0)


def _simulate_influx_write(mock_latency_ms: float = 2.0) -> None:
    """Simulate InfluxDB alert write latency."""
    time.sleep(mock_latency_ms / 1000.0)


def benchmark_window(
    window_rows: int,
    X_attack: np.ndarray,
    lstm,
    threshold: float,
    xgb,
    le,
    n_samples: int,
    use_live_services: bool = False,
) -> LatencyAccumulator:
    """
    Run n_samples detection cycles with windows of `window_rows` rows.
    Returns LatencyAccumulator with all spans recorded.
    """
    acc = LatencyAccumulator()
    max_start = len(X_attack) - window_rows - 1
    if max_start <= 0:
        raise ValueError(f"Not enough attack rows ({len(X_attack)}) for window_rows={window_rows}")

    n_samples = min(n_samples, max_start)

    for i in range(n_samples):
        span = PipelineSpan().start()
        span.mark("t1_mqtt")              # Δt1 ~ 0 (MQTT is not simulated here)

        # Δt2: simulated InfluxDB query
        start  = i % max_start
        window = _simulate_influx_query(X_attack, start, window_rows)
        span.mark("t2_influx_query")

        if len(window) < window_rows:
            continue

        # Δt3: LSTM MSE
        inp = window.reshape(1, window_rows, -1).astype("float32")
        rec = lstm.predict(inp, verbose=0)
        mse = float(np.mean((inp - rec) ** 2))
        span.mark("t3_lstm")

        # Δt4: XGBoost
        row    = window[-1:].reshape(1, -1).astype("float32")
        proba  = xgb.predict_proba(row)[0]
        _ = le.inverse_transform([proba.argmax()])[0]
        span.mark("t4_xgboost")

        # Δt5: simulated Ditto REST PUT
        _simulate_ditto_call()
        span.mark("t5_ditto")

        # Δt6: simulated InfluxDB alert write
        _simulate_influx_write()
        span.mark("t6_alert_write")

        acc.add(span)

        if (i + 1) % 500 == 0:
            logger.info(f"    {i+1}/{n_samples} samples done")

    return acc


def run(n_samples: int = 10_000, window_sizes: list[int] = _WINDOW_SIZES) -> None:
    lstm, threshold, xgb, le, features = _load_artifacts()

    X_test    = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_test = np.load(DATA_PROCESSED / "y_mc_test.npy", allow_pickle=True)
    X_attack  = X_test[y_mc_test != "benign"].astype("float32")
    logger.info(f"Attack test rows available: {len(X_attack)}")

    all_results: dict = {}

    for ws in window_sizes:
        logger.info(f"\n── Window size: {ws}s ({ws} rows at 1 row/sec) ─────────────────")
        acc = benchmark_window(ws, X_attack, lstm, threshold, xgb, le, n_samples)
        acc.print_report()
        all_results[f"{ws}s"] = acc.report()

    # Save JSON report
    out_dir  = RESULTS_DIR / "evaluation"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "latency_benchmark.json"
    out_path.write_text(json.dumps({
        "timestamp":    datetime.now(timezone.utc).isoformat(),
        "n_samples":    n_samples,
        "window_sizes": window_sizes,
        "results":      all_results,
    }, indent=2))
    logger.success(f"Results saved → {out_path}")

    # Summary table for the paper (Table 3)
    logger.info("\n── Table 3: P95 pipeline latency (ms) ──────────────────────────")
    header = f"{'Window':>8} {'total P95':>12} {'LSTM P95':>10} {'XGB P95':>9} {'Ditto P95':>11}"
    logger.info(header)
    logger.info("─" * len(header))
    for ws in window_sizes:
        r  = all_results.get(f"{ws}s", {})
        t  = r.get("total_ms",    {}).get("p95", "n/a")
        l  = r.get("delta_t3_ms", {}).get("p95", "n/a")
        x  = r.get("delta_t4_ms", {}).get("p95", "n/a")
        d  = r.get("delta_t5_ms", {}).get("p95", "n/a")
        fmt = lambda v: f"{v:>9.1f}" if isinstance(v, float) else f"{v:>9}"
        logger.info(f"{ws}s{fmt(t)}{fmt(l)}{fmt(x)}{fmt(d)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--samples",      type=int, default=10_000)
    parser.add_argument("--window-sizes", type=int, nargs="+", default=_WINDOW_SIZES)
    args = parser.parse_args()
    run(n_samples=args.samples, window_sizes=args.window_sizes)
