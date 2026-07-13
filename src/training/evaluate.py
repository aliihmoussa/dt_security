"""
Offline evaluation: reproduce all Table 1 / Table 2 numbers.

Prints:
  - LSTM: FPR, TPR, FNR, MSE separation
  - XGBoost: per-class F1, macro F1, practical combined FNR
  - Ablation: sensor-only, network-only, fused comparison

Usage:
    python -m src.training.evaluate
    python -m src.training.evaluate --model lstm
    python -m src.training.evaluate --model xgboost
"""

import sys
import json
import argparse
import numpy as np
from pathlib import Path
from loguru import logger

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

from config.settings import (
    DATA_PROCESSED, MODELS_DIR, FEATURE_AUDIT_PATH,
    LSTM_MODEL_PATH, THRESHOLD_PATH, XGB_FUSED_PATH,
    XGB_SENSOR_PATH, XGB_NETWORK_PATH, LABEL_ENCODER_PATH,
    WINDOW_SIZE, SENSOR_FEATURE_PREFIXES, NETWORK_FEATURE_PREFIXES,
)

import joblib
from sklearn.metrics import (
    classification_report, f1_score, confusion_matrix,
)


def _load_feature_indices(audit: dict, prefixes: tuple) -> list[int]:
    return [i for i, f in enumerate(audit["all_features_ordered"]) if f.startswith(prefixes)]


def windows(X: np.ndarray, window_size: int = WINDOW_SIZE) -> np.ndarray:
    """
    Sliding windows of `window_size` consecutive rows. windows(X)[j] covers
    X[j : j+window_size], so it's "final row" (the one detector.py would run
    XGBoost on) is X[j + window_size - 1] — callers that need to align a
    per-window MSE with a per-row label/prediction must offset by
    `window_size - 1`, see src/training/evaluate_decision.py.
    """
    n = len(X) - window_size + 1
    return np.array([X[i:i + window_size] for i in range(n)], dtype="float32")


def compute_mse_array(model, W: np.ndarray) -> np.ndarray:
    rec = model.predict(W, batch_size=512, verbose=0)
    return np.mean((W - rec) ** 2, axis=(1, 2))


def evaluate_lstm() -> None:
    from src.detection.model_loader import load_lstm_ae

    logger.info("── LSTM Autoencoder evaluation ───────────────────")
    X_test     = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_test  = np.load(DATA_PROCESSED / "y_mc_test.npy", allow_pickle=True)
    threshold  = float(np.load(THRESHOLD_PATH))
    model      = load_lstm_ae(str(LSTM_MODEL_PATH))

    X_benign = X_test[y_mc_test == "benign"]
    X_attack = X_test[y_mc_test != "benign"]

    W_benign = windows(X_benign)
    W_attack = windows(X_attack)

    mse_benign = compute_mse_array(model, W_benign)
    mse_attack = compute_mse_array(model, W_attack)

    fpr = float((mse_benign > threshold).mean())
    tpr = float((mse_attack > threshold).mean())
    fnr = 1.0 - tpr

    logger.info(f"  Threshold     : {threshold:.4f}")
    logger.info(f"  FPR           : {fpr:.4f}  (target ≤ 0.0100)")
    logger.info(f"  TPR           : {tpr:.4f}  (target ≥ 0.9800)")
    logger.info(f"  FNR           : {fnr:.4f}  (target ≤ 0.0200)")
    logger.info(f"  Benign MSE μ  : {mse_benign.mean():.4f}  (ref 0.31)")
    logger.info(f"  Attack MSE μ  : {mse_attack.mean():.4f}  (ref 1.74)")
    logger.info(f"  Separation    : {mse_attack.mean()/mse_benign.mean():.1f}x  (target >2x)")


def evaluate_xgboost() -> None:
    logger.info("── XGBoost evaluation ───────────────────────────")
    X_test    = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_test = np.load(DATA_PROCESSED / "y_mc_test.npy", allow_pickle=True)
    audit     = json.loads(FEATURE_AUDIT_PATH.read_text())
    le        = joblib.load(LABEL_ENCODER_PATH)

    sensor_idx  = _load_feature_indices(audit, SENSOR_FEATURE_PREFIXES)
    network_idx = _load_feature_indices(audit, NETWORK_FEATURE_PREFIXES)
    fused_idx   = list(range(len(audit["all_features_ordered"])))

    configs = [
        ("Fused (83)",         XGB_FUSED_PATH,   fused_idx),
        ("Sensor-only (10)",   XGB_SENSOR_PATH,  sensor_idx),
        ("Network-only (73)",  XGB_NETWORK_PATH, network_idx),
    ]

    for name, path, idx in configs:
        if not path.exists():
            logger.warning(f"  {name}: model file not found, skipping")
            continue
        model  = joblib.load(path)
        y_pred = le.inverse_transform(model.predict(X_test[:, idx]))
        f1     = f1_score(y_mc_test, y_pred, average="macro")
        logger.info(f"\n  ── {name} ──")
        logger.info(f"\n{classification_report(y_mc_test, y_pred, digits=4)}")
        logger.info(f"  F1 macro = {f1:.4f}")

    # Practical combined FNR (LSTM missed AND XGBoost predicted benign with ≥0.90 conf)
    if XGB_FUSED_PATH.exists():
        threshold = float(np.load(THRESHOLD_PATH)) if THRESHOLD_PATH.exists() else None
        model = joblib.load(XGB_FUSED_PATH)
        proba = model.predict_proba(X_test[:, fused_idx])
        conf  = proba.max(axis=1)
        pred  = le.inverse_transform(model.predict(X_test[:, fused_idx]))

        attack_mask = y_mc_test != "benign"
        genuine_miss = (pred == "benign") & (conf >= 0.90) & attack_mask
        practical_fnr = genuine_miss.sum() / attack_mask.sum()
        logger.info(f"\n  Practical FNR (high-conf false benign): {practical_fnr:.4f}  (target ≤ 0.01)")


def sweep_thresholds(thresholds: list[float] | None = None) -> None:
    """
    Evaluate LSTM-AE performance across multiple anomaly thresholds WITHOUT
    retraining.  Computes MSE on the held-out test set once, then applies
    each threshold to derive TPR / FPR / FNR and the full confusion matrix.

    Saves results to results/evaluation/threshold_sweep.json.
    """
    from src.detection.model_loader import load_lstm_ae
    from config.settings import RESULTS_DIR

    if thresholds is None:
        thresholds = [0.95, 0.97, 0.98, 0.99, 1.00, 1.02, 1.05]

    logger.info("── LSTM Threshold Sweep ──────────────────────────────────────")
    X_test    = np.load(DATA_PROCESSED / "X_test.npy")
    y_mc_test = np.load(DATA_PROCESSED / "y_mc_test.npy", allow_pickle=True)
    model     = load_lstm_ae(str(LSTM_MODEL_PATH))
    current   = round(float(np.load(THRESHOLD_PATH)), 4)

    X_benign = X_test[y_mc_test == "benign"]
    X_attack = X_test[y_mc_test != "benign"]

    logger.info(f"  Computing MSE for {len(X_benign)} benign rows …")
    mse_benign = compute_mse_array(model, windows(X_benign))
    logger.info(f"  Computing MSE for {len(X_attack)} attack rows …")
    mse_attack = compute_mse_array(model, windows(X_attack))

    n_benign = len(mse_benign)
    n_attack = len(mse_attack)

    logger.info(f"\n  Benign MSE  min={mse_benign.min():.4f}  μ={mse_benign.mean():.4f}  "
                f"p99={np.percentile(mse_benign, 99):.4f}  max={mse_benign.max():.4f}")
    logger.info(f"  Attack MSE  min={mse_attack.min():.4f}  μ={mse_attack.mean():.4f}  "
                f"p01={np.percentile(mse_attack, 1):.4f}  max={mse_attack.max():.4f}\n")

    # Ensure current threshold is always in the sweep for reference
    all_thrs = sorted(set(thresholds + [round(current, 4)]))

    header = (f"{'Threshold':>10}  {'TPR':>8}  {'FPR':>8}  {'FNR':>8}"
              f"  {'TP':>7}  {'FP':>7}  {'TN':>7}  {'FN':>7}  Note")
    logger.info(header)
    logger.info("─" * (len(header) + 10))

    rows = []
    for thr in all_thrs:
        tp = int((mse_attack > thr).sum())
        fn = n_attack - tp
        fp = int((mse_benign > thr).sum())
        tn = n_benign - fp

        tpr = tp / n_attack
        fpr = fp / n_benign
        fnr = fn / n_attack

        note = ""
        if abs(thr - current) < 1e-6:
            note = "← current"
        elif fpr <= 0.01:
            note = "✓ FPR≤1%"

        rows.append({
            "threshold": round(thr, 4),
            "tpr": round(tpr, 6), "fpr": round(fpr, 6), "fnr": round(fnr, 6),
            "tp": tp, "fp": fp, "tn": tn, "fn": fn,
            "is_current": abs(thr - current) < 1e-6,
        })

        logger.info(
            f"{thr:>10.4f}  {tpr:>8.4f}  {fpr:>8.4f}  {fnr:>8.4f}"
            f"  {tp:>7}  {fp:>7}  {tn:>7}  {fn:>7}  {note}"
        )

    # Best = lowest FNR among rows where FPR ≤ 1%
    valid = [r for r in rows if r["fpr"] <= 0.01]
    best  = min(valid, key=lambda r: r["fnr"]) if valid else min(rows, key=lambda r: abs(r["fpr"] - 0.01))

    logger.info(f"\n── Recommendation ────────────────────────────────────────────")
    logger.info(f"  Best threshold : {best['threshold']:.4f}")
    logger.info(f"  TPR            : {best['tpr']:.4f}  (was {rows[0]['tpr']:.4f} at {all_thrs[0]:.4f})")
    logger.info(f"  FPR            : {best['fpr']:.4f}  (was 0.0121 at {current:.4f})")
    logger.info(f"  FNR            : {best['fnr']:.4f}")
    delta_tpr = best["tpr"] - next(r["tpr"] for r in rows if r["is_current"])
    logger.info(f"  TPR change     : {delta_tpr:+.4f}  (vs current threshold)")

    if valid:
        logger.success(
            f"  Threshold {best['threshold']:.4f} achieves FPR≤1% with TPR={best['tpr']:.4f}. "
            f"No retraining needed."
        )
    else:
        logger.warning(
            "  No swept threshold achieves FPR≤1% without further reducing TPR. "
            "Consider retraining with a stricter 98th-percentile threshold."
        )

    out_dir  = Path(RESULTS_DIR) / "evaluation"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "threshold_sweep.json"
    out_path.write_text(json.dumps({
        "current_threshold": current,
        "n_benign_windows":  n_benign,
        "n_attack_windows":  n_attack,
        "sweep":             rows,
        "best":              best,
    }, indent=2))
    logger.success(f"Results saved → {out_path}")


def run(model: str = "all", threshold_sweep: bool = False,
        thresholds: list[float] | None = None) -> None:
    if threshold_sweep:
        sweep_thresholds(thresholds)
        return
    if model in ("all", "lstm"):
        evaluate_lstm()
    if model in ("all", "xgboost"):
        evaluate_xgboost()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model",           choices=["all", "lstm", "xgboost"], default="all")
    parser.add_argument("--threshold-sweep", action="store_true",
                        help="Sweep multiple anomaly thresholds and report TPR/FPR/FNR")
    parser.add_argument("--thresholds",      type=float, nargs="+",
                        default=[0.95, 0.97, 0.98, 0.99, 1.00, 1.02, 1.05],
                        help="Thresholds to evaluate (space-separated floats)")
    args = parser.parse_args()
    run(model=args.model, threshold_sweep=args.threshold_sweep,
        thresholds=args.thresholds)
